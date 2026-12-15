#!/usr/bin/env node
/*
 * Builds the whole site into _site/:
 *   - the hand-written pages and assets, copied as they are
 *   - the blog: Markdown in posts/ becomes /blog/, one page per language
 *   - the list of recent posts inside the homepage
 *
 *   node build.js            build once
 *   node build.js --watch    rebuild when a post, index.html, assets/ or build/ changes
 *   node build.js --drafts   also include posts marked `draft: true`
 */
import { createHighlighter } from 'shiki';
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import taskLists from 'markdown-it-task-lists';
import mdAnchor from 'markdown-it-anchor';
import deflist from 'markdown-it-deflist';
import mark from 'markdown-it-mark';
import ins from 'markdown-it-ins';
import sub from 'markdown-it-sub';
import sup from 'markdown-it-sup';
import { imageSize } from 'image-size';
import { Feed } from 'feed';
import * as yaml from 'js-yaml';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, '_site');
const POSTS_DIR = path.join(ROOT, 'posts');
const BUILD_DIR = path.join(ROOT, 'build');

const SITE_URL = 'https://shd101wyy.github.io';
const AUTHOR = 'Yiyi Wang';
const SHARE_IMAGE = '/assets/img/og.jpg';
const BLOG_INDEX = '/blog/';
const HOME_LIST_LENGTH = 3;
const THEME = 'yiyi-dark';

/* Comments under each post are a GitHub Discussion of this repository, shown
   by giscus (https://giscus.app). They need two things on the GitHub side:
   Discussions allowed for the repository, and the giscus app installed on it
   (https://github.com/apps/giscus). The ids come from https://giscus.app. If
   either id is empty, posts have no comments section and nothing is loaded
   from giscus. Announcements is used because of its kind only the giscus app
   can start a discussion there. */
const COMMENTS = {
  repo: 'shd101wyy/shd101wyy.github.io',
  repoId: 'MDEwOlJlcG9zaXRvcnk5ODQ2ODk2',
  category: 'Announcements',
  categoryId: 'DIC_kwDOAJZAcM4DNXtY',
};

const DRAFTS = process.argv.includes('--drafts');
const WATCH = process.argv.includes('--watch');

/* The order matters: the first language a post has carries the shared fields
   (date, tags, ...). */
const LANGS = [
  {
    code: 'en',
    htmlLang: 'en',
    locale: 'en-US',
    ogLocale: 'en_US',
    label: 'EN',
    postPath: (slug) => `/blog/${slug}/`,
    feedPath: '/blog/feed.xml',
  },
  {
    code: 'zh',
    htmlLang: 'zh-CN',
    locale: 'zh-CN',
    ogLocale: 'zh_CN',
    label: '中文',
    postPath: (slug) => `/blog/zh/${slug}/`,
    feedPath: '/blog/zh/feed.xml',
  },
];
const BY_CODE = Object.fromEntries(LANGS.map((lang) => [lang.code, lang]));

/* Wording of the blog pages, per language. */
const STRINGS = {
  en: {
    allPosts: 'All posts',
    readingTime: (n) => `${n} min read`,
    updated: (date) => `Updated ${date}`,
    contents: 'On this page',
    copyCode: 'Copy code',
    newer: 'Newer post',
    older: 'Older post',
    morePosts: 'More posts',
    comments: 'Comments',
    commentsNote: 'Comments live in a GitHub Discussion. Sign in with GitHub to join it.',
    onGitHub: 'View on GitHub',
    feedTitle: 'Yiyi Wang · Writing',
    feedDescription: 'Notes on languages and the tools Yiyi Wang builds.',
  },
  zh: {
    allPosts: '全部文章',
    readingTime: (n) => `约 ${n} 分钟读完`,
    updated: (date) => `更新于 ${date}`,
    contents: '目录',
    copyCode: '复制代码',
    newer: '较新的一篇',
    older: '较早的一篇',
    morePosts: '更多文章',
    comments: '评论',
    commentsNote: '评论托管在 GitHub Discussions，发言需要登录 GitHub。',
    onGitHub: '在 GitHub 上查看',
    feedTitle: 'Yiyi Wang · 文章',
    feedDescription: 'Yiyi Wang 写的关于编程语言和工具的文章。',
  },
};

/* Wording of /blog/, which shows both languages like the homepage does. */
const INDEX = {
  pageTitle: ['Writing · Yiyi Wang', '文章 · Yiyi Wang'],
  description: [
    'Notes on languages and the tools Yiyi Wang builds, newest first.',
    'Yiyi Wang 写的关于编程语言和工具的文章，最新在前。',
  ],
  eyebrow: ['Writing', '文章'],
  title: ['Everything I have written down.', '写下来的东西都在这里。'],
  sub: ['Newest first. Use the tags to narrow the list.', '最新在前，可以用标签筛选。'],
  all: ['All', '全部'],
  filterLabel: ['Filter posts by tag', '按标签筛选文章'],
  empty: ['No posts with this tag yet.', '还没有带这个标签的文章。'],
  none: ['Nothing published yet. The first post is on its way.', '还没有发布文章，第一篇在路上。'],
  rss: ['Subscribe by RSS', '通过 RSS 订阅'],
};

/* ---------- small helpers ---------- */

class BuildError extends Error {
  constructor(file, message) {
    super(`${path.relative(ROOT, file)}: ${message}`);
  }
}

const esc = (value) =>
  String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const formatDate = (() => {
  const make = (locale, month) =>
    new Intl.DateTimeFormat(locale, { timeZone: 'UTC', year: 'numeric', month, day: 'numeric' });
  const formats = {
    en: { long: make('en-US', 'long'), short: make('en-US', 'short') },
    zh: { long: make('zh-CN', 'long'), short: make('zh-CN', 'short') },
  };
  return (date, code, style = 'long') => formats[code][style].format(date);
})();

const isoDay = (date) => date.toISOString().slice(0, 10);

function toDate(value) {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string') {
    const text = value.trim();
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
      return Number.isNaN(date.getTime()) ? null : date;
    }
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

async function readOptional(file) {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function write(relative, content) {
  const file = path.join(OUT, relative);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

/* ---------- shared page parts ----------
   The header, footer and <head> assets come from index.html, between marker
   comments, so there is one copy to maintain. */

let shared = {};

function loadShared(homeHtml) {
  const fragment = (name) => {
    const match = homeHtml.match(new RegExp(`<!-- @${name} -->([\\s\\S]*?)<!-- /@${name} -->`));
    if (!match) throw new Error(`index.html has no <!-- @${name} --> ... <!-- /@${name} --> block`);
    return match[1].replace(/^\n/, '').trimEnd();
  };

  /* Blog pages live below the root, so relative addresses become root-relative
     and links to the homepage's sections point there. Other in-page links
     (the skip link, the table of contents) stay on the page. */
  const HOMEPAGE_SECTIONS = new Set(['top', 'about', 'work', 'projects', 'writing', 'contact']);
  const toRoot = (html) =>
    html
      .replace(/\b(href|src)="(?!\/|#|https?:|mailto:|data:)([^"]*)"/g, '$1="/$2"')
      .replace(/\bhref="#([^"]*)"/g, (link, id) => (HOMEPAGE_SECTIONS.has(id) ? (id === 'top' ? 'href="/"' : `href="/#${id}"`) : link));

  shared = {
    head: toRoot(fragment('shared-head')),
    chrome: toRoot(fragment('shared-chrome')),
    footer: toRoot(fragment('shared-footer')),
  };
}

function headBlock({ title, description, canonical, type = 'website', locale = 'en_US', published, modified, feed, hreflang = [], jsonLd, image }) {
  const card = image || SITE_URL + SHARE_IMAGE;
  /* only the site's own share picture has a known size */
  const imageMeta = [
    `<meta property="og:image" content="${esc(card)}">`,
    ...(image ? [] : ['<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">']),
    `<meta property="og:image:alt" content="${esc(title)}">`,
  ].join('\n  ');
  return `  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="dark">
  <meta name="theme-color" content="#090a08">
  <link rel="canonical" href="${esc(canonical)}">

  <meta property="og:type" content="${type}">
  <meta property="og:site_name" content="${AUTHOR}">
  <meta property="og:locale" content="${locale}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">
  ${imageMeta}
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${esc(card)}">
${published ? `  <meta property="article:published_time" content="${published}">\n` : ''}${modified ? `  <meta property="article:modified_time" content="${modified}">\n` : ''}${feed ? `  <link rel="alternate" type="application/rss+xml" title="${esc(feed.title)}" href="${esc(feed.href)}">\n` : ''}${hreflang.map((alt) => `  <link rel="alternate" hreflang="${alt.lang}" href="${esc(alt.href)}">\n`).join('')}${jsonLd ? `  <script type="application/ld+json">\n${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}\n  </script>\n` : ''}`;
}

function page({ htmlLang, fixed = false, title, titleZh = null, head, main, chrome }) {
  return `<!doctype html>
<html lang="${htmlLang}"${fixed ? ' data-fixed-lang' : ''} data-title-en="${esc(title)}" data-title-zh="${esc(titleZh ?? title)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${head}
${shared.head}
</head>

<body>
${chrome}

  <main id="main">
${main}
  </main>

${shared.footer}

  <script src="/assets/js/main.js" defer></script>
</body>
</html>
`;
}

/* ---------- posts ---------- */

function splitFrontMatter(file, source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new BuildError(file, 'must start with a header between two --- lines');

  let data;
  try {
    data = yaml.load(match[1]) || {};
  } catch (error) {
    throw new BuildError(file, `the header is not valid YAML (${error.reason}). A title with a colon needs quotes.`);
  }
  if (typeof data !== 'object' || Array.isArray(data)) throw new BuildError(file, 'the header must be a list of key: value lines');

  let body = source.slice(match[0].length).replace(/^\s*\n/, '');
  let title = typeof data.title === 'string' ? data.title.trim() : '';

  /* No title in the header: take the first line if it is an H1. */
  if (!title) {
    const heading = body.match(/^# (.+?)[ \t]*\r?\n/);
    if (heading) {
      title = heading[1].trim();
      body = body.slice(heading[0].length);
    }
  }

  const description = typeof data.description === 'string' ? data.description.trim() : '';
  return { data, body, title, description };
}

async function loadPost(slug) {
  const dir = path.join(POSTS_DIR, slug);
  const versions = [];
  for (const lang of LANGS) {
    const file = path.join(dir, `${lang.code}.md`);
    const source = await readOptional(file);
    if (source != null) versions.push({ lang: lang.code, file, ...splitFrontMatter(file, source) });
  }
  if (!versions.length) {
    console.warn(`warning: posts/${slug} has no en.md or zh.md, skipped`);
    return null;
  }

  for (const version of versions) {
    if (!version.title) {
      throw new BuildError(version.file, 'needs a title: set `title:` in the header, or start the text with one `# Title` line');
    }
  }

  /* The first language carries the shared fields. */
  const lead = versions[0];
  const date = toDate(lead.data.date);
  if (!date) throw new BuildError(lead.file, 'needs a date in the header, for example `date: 2026-03-25`');
  const updated = lead.data.updated ? toDate(lead.data.updated) : null;
  if (lead.data.updated && !updated) throw new BuildError(lead.file, 'cannot read `updated` as a date');

  let tags = lead.data.tags || [];
  if (typeof tags === 'string') tags = tags.split(',');
  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')) {
    throw new BuildError(lead.file, '`tags` must be a list, for example `tags: [story, languages]`');
  }
  tags = tags.map((tag) => tag.trim()).filter(Boolean);

  return {
    slug,
    dir,
    versions,
    byLang: Object.fromEntries(versions.map((version) => [version.lang, version])),
    date,
    updated,
    tags,
    draft: lead.data.draft === true,
    image: typeof lead.data.image === 'string' ? lead.data.image : null,
  };
}

function slugify(text) {
  return (
    text
      .trim()
      .toLowerCase()
      .replace(/<[^>]*>/g, '')
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'section'
  );
}

function createMarkdown(highlighter) {
  const md = new MarkdownIt({
    html: true, // the posts are written here, so raw HTML passes through
    linkify: true, // bare addresses become links
  });

  md.use(footnote)
    .use(taskLists)
    .use(mdAnchor, {
      level: [2, 3, 4],
      slugify,
      permalink: mdAnchor.permalink.headerLink({ style: 'visually-hidden' }),
    })
    .use(deflist)
    .use(mark)
    .use(ins)
    .use(sub)
    .use(sup);

  md.renderer.rules.table_open = () => '<div class="table-wrap"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';

  /* A code block: highlighted, with its language and a copy button on top. */
  md.renderer.rules.fence = (tokens, idx, options, env) => {
    const token = tokens[idx];
    const lang = token.info.trim().split(/\s+/)[0].toLowerCase();
    const id = `code-${++env.codeId}`;
    const label = esc(STRINGS[env.lang].copyCode);

    let pre;
    const code = token.content.replace(/\n$/, '');
    if (lang && highlighter.getLoadedLanguages().includes(lang)) {
      pre = highlighter.codeToHtml(code, { lang, theme: THEME }).replace('<code>', `<code id="${id}">`);
    } else {
      pre = `<pre class="code-plain" tabindex="0"><code id="${id}">${md.utils.escapeHtml(code)}</code></pre>`;
    }

    return `<figure class="code-block"><figcaption class="code-head"><span class="code-lang">${esc(lang)}</span><button class="copy-btn" type="button" data-copy-target="#${id}" aria-label="${label}"><svg class="icon i-copy" aria-hidden="true"><use href="#i-copy"/></svg><svg class="icon i-done" aria-hidden="true"><use href="#i-check"/></svg></button></figcaption>${pre}</figure>\n`;
  };

  return md;
}

function inlineText(md, children) {
  const text = (children || [])
    .filter((token) => token.type === 'text' || token.type === 'code_inline')
    .map((token) => token.content)
    .join('');
  return md.utils.unescapeAll(text).trim();
}

function readingMinutes(tokens) {
  let words = 0;
  let han = 0;
  for (const token of tokens) {
    if (token.type !== 'inline') continue;
    const text = token.content.replace(/!?\[[^\]]*\]\([^)]*\)/g, '');
    han += (text.match(/\p{Script=Han}/gu) || []).length;
    words += (text.match(/[\p{L}\p{N}_]+(?:['’-][\p{L}\p{N}_]+)*/gu) || []).length;
  }
  return Math.max(1, Math.round(words / 220 + han / 400));
}

/* A picture saved next to the post is published beside the page and gets its
   size, so the page does not jump while it loads. */
async function localizeImage(post, version, src, copied) {
  const [rawPath, ...suffix] = src.split(/(?=[?#])/);
  let relative;
  try {
    relative = decodeURIComponent(rawPath);
  } catch (error) {
    relative = rawPath;
  }
  const file = path.resolve(post.dir, relative);
  if (!file.startsWith(post.dir + path.sep)) throw new BuildError(version.file, `image is outside the post folder: ${src}`);
  if (!(await stat(file).catch(() => null))) throw new BuildError(version.file, `image not found: ${src}`);

  const key = `${version.lang}:${file}`;
  if (!copied.has(key)) {
    const target = `images/${path.relative(post.dir, file)}`;
    await mkdir(path.dirname(path.join(OUT, BY_CODE[version.lang].postPath(post.slug), target)), { recursive: true });
    await cp(file, path.join(OUT, BY_CODE[version.lang].postPath(post.slug), target));
    copied.set(key, BY_CODE[version.lang].postPath(post.slug) + target.split(path.sep).join('/'));
  }

  let size = null;
  try {
    size = imageSize(await readFile(file));
  } catch (error) {
    size = null;
  }
  return { url: copied.get(key) + suffix.join(''), size };
}

async function renderPost(md, post, version, tokens, copied) {
  const env = { codeId: 0, lang: version.lang, headings: [] };

  for (const token of tokens) {
    if (token.type !== 'inline' || !token.children) continue;
    for (const child of token.children) {
      if (child.type !== 'image') continue;
      const src = child.attrGet('src') || '';
      child.attrSet('alt', child.attrGet('alt') || '');
      child.attrSet('loading', 'lazy');
      child.attrSet('decoding', 'async');
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(src)) continue;
      const { url, size } = await localizeImage(post, version, src, copied);
      child.attrSet('src', url);
      if (size) {
        child.attrSet('width', String(size.width));
        child.attrSet('height', String(size.height));
      }
    }
  }

  tokens.forEach((token, index) => {
    if (token.type !== 'heading_open') return;
    const level = Number(token.tag.slice(1));
    if (level < 2 || level > 4) return;
    const text = inlineText(md, tokens[index + 1].children);
    if (text) env.headings.push({ level, id: token.attrGet('id'), text });
  });

  const html = md.renderer.render(tokens, md.options, env);
  const dashes = (version.body.match(/[\u2013\u2015]/g) || []).length;
  if (dashes) console.warn(`warning: ${path.relative(ROOT, version.file)} contains ${dashes} dashes (U+2013 to U+2015)`);

  return { html, headings: env.headings, minutes: readingMinutes(tokens) };
}

/* ---------- pages ---------- */

/* Text in both languages, the way the homepage does it. A post with one
   language gets one plain span. `tag` picks the element when the text needs
   a block of its own. */
function pair(en, zh, tag = 'span') {
  if (en != null && zh != null) {
    return `<${tag} class="l-en" lang="en">${en}</${tag}><${tag} class="l-zh" lang="zh-CN">${zh}</${tag}>`;
  }
  const [lang, html] = en != null ? ['en', en] : ['zh-CN', zh];
  return `<${tag} lang="${lang}">${html}</${tag}>`;
}

function tagLabel(tag, tags, lang) {
  const names = tags[tag];
  if (!names) return tag;
  if (lang) return names[lang] || names[Object.keys(names)[0]] || tag;
  return pair(esc(names.en || names.zh || tag), esc(names.zh || names.en || tag));
}

function tagLink(tag, label) {
  return `<a class="tag" href="${BLOG_INDEX}?tag=${encodeURIComponent(tag)}">${label}</a>`;
}

function toc(headings, strings) {
  const items = headings.map((heading) => `<li class="toc-l${heading.level}"><a href="#${esc(heading.id)}">${esc(heading.text)}</a></li>`);
  /* The title is there twice: as text for a reader without script, and as the
     button (main.js) that collapses the list for everyone else. CSS shows one. */
  const title = esc(strings.contents);
  return `<nav class="toc" aria-labelledby="toc-title">\n      <p class="toc-title" id="toc-title">${title}</p>\n      <button type="button" class="toc-title toc-toggle" aria-expanded="true" aria-controls="toc-list">${title}<svg class="icon" aria-hidden="true"><use href="#i-chevron"/></svg></button>\n      <ol id="toc-list">\n        ${items.join('\n        ')}\n      </ol>\n    </nav>`;
}

function postPage(post, version, rendered, newer, older, tags) {
  const lang = BY_CODE[version.lang];
  const strings = STRINGS[version.lang];
  const url = SITE_URL + lang.postPath(post.slug);
  const title = `${version.title} · ${AUTHOR}`;
  const hasToc = rendered.headings.length > 0;

  const meta = [
    `<time datetime="${isoDay(post.date)}">${esc(formatDate(post.date, version.lang))}</time>`,
    esc(strings.readingTime(rendered.minutes)),
  ];
  if (post.updated) meta.push(esc(strings.updated(formatDate(post.updated, version.lang))));
  const metaHtml = meta.map((item, index) => (index ? `<span class="meta-item"><span class="sep" aria-hidden="true">·</span>${item}</span>` : item)).join('');

  const tagsHtml = post.tags.length
    ? `<div class="post-tags">${post.tags.map((tag) => tagLink(tag, esc(tagLabel(tag, tags, version.lang)))).join('')}</div>`
    : '';

  const nav = [
    older && `<a class="post-nav-link" rel="prev" href="${lang.postPath(older.slug)}"><span class="post-nav-dir">${esc(strings.older)}</span><span class="post-nav-title">${esc(older.title)}</span></a>`,
    newer && `<a class="post-nav-link is-next" rel="next" href="${lang.postPath(newer.slug)}"><span class="post-nav-dir">${esc(strings.newer)}</span><span class="post-nav-title">${esc(newer.title)}</span></a>`,
  ].filter(Boolean).join('\n        ');

  const hreflang = post.versions.map((other) => ({ lang: BY_CODE[other.lang].htmlLang, href: SITE_URL + BY_CODE[other.lang].postPath(post.slug) }));
  const published = isoDay(post.date);
  const modified = post.updated ? isoDay(post.updated) : published;

  const head = headBlock({
    title,
    description: version.description,
    canonical: url,
    type: 'article',
    locale: lang.ogLocale,
    published,
    modified,
    feed: { title: strings.feedTitle, href: SITE_URL + lang.feedPath },
    hreflang,
    image: post.shareImage?.[version.lang] ? SITE_URL + post.shareImage[version.lang] : null,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: version.title,
      description: version.description,
      datePublished: published,
      dateModified: modified,
      url,
      mainEntityOfPage: url,
      inLanguage: lang.htmlLang,
      keywords: post.tags.join(', '),
      author: { '@type': 'Person', name: AUTHOR, url: SITE_URL + '/' },
    },
  });

  /* On a post the language switch links to the other language's page. */
  let chrome = shared.chrome;
  if (post.versions.length > 1) {
    const links = post.versions
      .map(
        (other) =>
          `<a lang="${BY_CODE[other.lang].htmlLang}" href="${BY_CODE[other.lang].postPath(post.slug)}" data-lang-link="${other.lang}"${other.lang === version.lang ? ' aria-current="true"' : ''}>${BY_CODE[other.lang].label}</a>`
      )
      .join('');
    chrome = chrome
      .replace(/\s*<button type="button" lang="[^"]*" data-lang="[a-z]+" aria-pressed="false">[^<]*<\/button>/g, '')
      .replace(/(<div class="lang-switch"[^>]*>)/, `$1${links}`);
  } else {
    chrome = chrome.replace(/\n\s*<div class="lang-switch"[\s\S]*?<\/div>/, '');
  }

  /* Both language versions of a post share one discussion, found by a term
     of their own. The closing slash keeps "blog/a/" from matching "blog/a-b/".
     main.js adds the widget once the comments come near the viewport. */
  const commentsOn = Boolean(COMMENTS.repoId && COMMENTS.categoryId);
  const term = `${BLOG_INDEX.slice(1)}${post.slug}/`;
  const comments = commentsOn
    ? `
      <section class="comments" aria-labelledby="comments-title" data-comments data-term="${esc(term)}" data-repo="${esc(COMMENTS.repo)}" data-repo-id="${esc(COMMENTS.repoId)}" data-category="${esc(COMMENTS.category)}" data-category-id="${esc(COMMENTS.categoryId)}">
        <h2 class="comments-title" id="comments-title">${esc(strings.comments)}<a class="comments-link" href="https://github.com/${esc(COMMENTS.repo)}/discussions?discussions_q=${encodeURIComponent(term)}">${esc(strings.onGitHub)}<svg class="icon" aria-hidden="true"><use href="#i-up-right"/></svg></a></h2>
        <p class="comments-note">${esc(strings.commentsNote)}</p>
      </section>`
    : '';

  const main = `    <article class="post container">
      <div class="post-layout${hasToc ? ' has-toc' : ''}">
${hasToc ? toc(rendered.headings, strings) + '\n' : ''}        <header class="post-header">
          <a class="post-back" href="${BLOG_INDEX}"><svg class="icon" aria-hidden="true"><use href="#i-left"/></svg>${esc(strings.allPosts)}</a>
          <h1 class="post-title">${esc(version.title)}</h1>
          <p class="post-meta">${metaHtml}</p>
          ${tagsHtml}
        </header>

        <div class="post-body">
${rendered.html}
        </div>
      </div>
${nav ? `\n      <nav class="post-nav" aria-label="${esc(strings.morePosts)}">\n        ${nav}\n      </nav>` : ''}
${comments}
    </article>`;

  return page({
    htmlLang: lang.htmlLang,
    fixed: true,
    title,
    head,
    main,
    chrome,
  });
}

function indexPage(posts, tags) {
  const counts = new Map();
  posts.forEach((post) => post.tags.forEach((tag) => counts.set(tag, (counts.get(tag) || 0) + 1)));

  /* with nothing published there is nothing to filter */
  const buttons = posts.length
    ? [
        `<button type="button" class="tag is-active" data-tag="" aria-pressed="true">${pair(INDEX.all[0], INDEX.all[1])}<span class="tag-n">${posts.length}</span></button>`,
        ...[...counts.keys()].sort().map(
          (tag) =>
            `<button type="button" class="tag" data-tag="${esc(tag)}" aria-pressed="false">${tagLabel(tag, tags)}<span class="tag-n">${counts.get(tag)}</span></button>`
        ),
      ].join('\n        ')
    : '';
  const filter = posts.length
    ? `\n      <div class="tag-filter" role="group" aria-label="${esc(INDEX.filterLabel[0])}" data-i18n-attr="aria-label" data-en="${esc(INDEX.filterLabel[0])}" data-zh="${esc(INDEX.filterLabel[1])}">
        ${buttons}
      </div>\n`
    : '';

  const cards = posts
    .map((post) => {
      const en = post.byLang.en;
      const zh = post.byLang.zh;
      /* every helper takes the version it describes and gives nothing for a
         language the post does not have */
      const link = (version) => (version ? `<a href="${BY_CODE[version.lang].postPath(post.slug)}">${esc(version.title)}</a>` : null);
      const meta = (version) =>
        version
          ? `<time datetime="${isoDay(post.date)}">${esc(formatDate(post.date, version.lang))}</time><span class="meta-item"><span class="sep" aria-hidden="true">·</span>${esc(STRINGS[version.lang].readingTime(version.rendered.minutes))}</span>`
          : null;
      const describe = (version) => (version ? esc(version.description) : null);
      const tagLinks = post.tags.length
        ? `<p class="post-card-tags">${post.tags.map((tag) => tagLink(tag, tagLabel(tag, tags))).join('')}</p>`
        : '';

      return `        <li class="post-card" data-tags="${esc(post.tags.join(' '))}">
          <p class="post-card-meta">${pair(meta(en), meta(zh))}</p>
          <h2 class="post-card-title">${pair(link(en), link(zh))}</h2>
          <div class="post-card-desc">${pair(describe(en), describe(zh), 'p')}</div>
          ${tagLinks}
        </li>`;
    })
    .join('\n');

  const [titleEn, titleZh] = INDEX.pageTitle;
  const head = `  <title>${esc(titleEn)}</title>
  <meta name="description" data-i18n-attr="content" data-en="${esc(INDEX.description[0])}" data-zh="${esc(INDEX.description[1])}">
  <meta name="color-scheme" content="dark">
  <meta name="theme-color" content="#090a08">
  <link rel="canonical" href="${SITE_URL}${BLOG_INDEX}">

  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${AUTHOR}">
  <meta property="og:title" content="${esc(titleEn)}">
  <meta property="og:description" content="${esc(INDEX.description[0])}">
  <meta property="og:url" content="${SITE_URL}${BLOG_INDEX}">
  <meta property="og:image" content="${SITE_URL}${SHARE_IMAGE}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${esc(titleEn)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(titleEn)}">
  <meta name="twitter:description" content="${esc(INDEX.description[0])}">
  <meta name="twitter:image" content="${SITE_URL}${SHARE_IMAGE}">
  <link rel="alternate" type="application/rss+xml" title="${esc(STRINGS.en.feedTitle)}" href="${SITE_URL}${BY_CODE.en.feedPath}">
  <link rel="alternate" type="application/rss+xml" title="${esc(STRINGS.zh.feedTitle)}" href="${SITE_URL}${BY_CODE.zh.feedPath}">
`;

  const main = `    <div class="container blog">
      <header class="blog-head">
        <p class="eyebrow">${pair(INDEX.eyebrow[0], INDEX.eyebrow[1])}</p>
        <h1 class="page-title">${pair(INDEX.title[0], INDEX.title[1])}</h1>
        <p class="section-sub">${pair(INDEX.sub[0], INDEX.sub[1])}</p>
      </header>
${filter}
      <ol class="post-list">
${cards}
      </ol>
      <p class="post-empty"${posts.length ? ' hidden' : ''}>${pair(...(posts.length ? INDEX.empty : INDEX.none))}</p>

      <p class="feed-link"><a href="${BY_CODE.en.feedPath}">${pair(INDEX.rss[0], INDEX.rss[1])}</a></p>
    </div>`;

  return page({ htmlLang: 'en', title: titleEn, titleZh, head, main, chrome: shared.chrome });
}

function feedHtml(html) {
  return html
    .replace(/<button\b[^>]*>[\s\S]*?<\/button>/g, '')
    .replace(/\b(href|src)="\/(?!\/)/g, '$1="' + SITE_URL + '/');
}

function writeFeeds(posts, tags) {
  /* The feeds carry the date of the newest change, so two builds of the same
     posts give the same file. */
  const newest = posts.reduce(
    (latest, post) => new Date(Math.max(latest.getTime(), (post.updated || post.date).getTime())),
    new Date(0)
  );
  return LANGS.map((lang) => {
    const strings = STRINGS[lang.code];
    const feed = new Feed({
      title: strings.feedTitle,
      description: strings.feedDescription,
      id: SITE_URL + BLOG_INDEX,
      link: SITE_URL + BLOG_INDEX,
      language: lang.htmlLang,
      image: SITE_URL + SHARE_IMAGE,
      feedLinks: { rss: SITE_URL + lang.feedPath },
      copyright: `© ${new Date().getUTCFullYear()} ${AUTHOR}`,
      author: { name: AUTHOR, link: SITE_URL + '/' },
      updated: newest,
    });
    for (const post of posts) {
      const version = post.byLang[lang.code];
      if (!version) continue;
      const url = SITE_URL + lang.postPath(post.slug);
      feed.addItem({
        title: version.title,
        id: url,
        link: url,
        description: version.description,
        date: post.date,
        content: feedHtml(version.rendered.html),
      });
    }
    return write(lang.feedPath.slice(1), feed.rss2());
  });
}

/* The recent posts, for the homepage's Writing section. */
function homeList(posts) {
  if (!posts.length) return `          <li class="writing-empty">${pair(INDEX.none[0], INDEX.none[1])}</li>`;
  return posts
    .slice(0, HOME_LIST_LENGTH)
    .map((post) => {
      const row = (version) => {
        if (!version) return null;
        const lang = BY_CODE[version.lang];
        const read = STRINGS[version.lang].readingTime(version.rendered.minutes);
        return `<a class="writing-link" href="${lang.postPath(post.slug)}"><time class="writing-date" datetime="${isoDay(post.date)}">${esc(formatDate(post.date, version.lang, 'short'))}</time><span class="writing-title">${esc(version.title)}</span><span class="writing-meta">${esc(read)}<svg class="icon" aria-hidden="true"><use href="#i-up-right"/></svg></span>${version.description ? `<span class="writing-desc">${esc(version.description)}</span>` : ''}</a>`;
      };
      return `          <li class="writing-item">
            ${pair(row(post.byLang.en), row(post.byLang.zh))}
          </li>`;
    })
    .join('\n');
}

/* ---------- the whole site ---------- */

/* files at the top level that are for working on the site, not part of it */
const ROOT_SKIP = new Set(['README.md', 'AGENTS.md', 'CLAUDE.md', 'og-template.html', 'package.json', 'package-lock.json', 'build.js', '.gitignore']);

async function copyStaticFiles() {
  for (const entry of await readdir(ROOT, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === '_site' || entry.name === 'index.html') continue;
    const from = path.join(ROOT, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'assets') await cp(from, path.join(OUT, entry.name), { recursive: true });
    } else if (!ROOT_SKIP.has(entry.name)) {
      await cp(from, path.join(OUT, entry.name));
    }
  }
}

async function build(highlighter) {
  const started = performance.now();

  if (path.basename(OUT) !== '_site' || path.dirname(OUT) !== ROOT) throw new Error('refusing to clear anything but _site/');
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const homeSource = await readFile(path.join(ROOT, 'index.html'), 'utf8');
  loadShared(homeSource);
  let tags = {};
  const tagsSource = await readOptional(path.join(POSTS_DIR, 'tags.json'));
  if (tagsSource != null) {
    try {
      tags = JSON.parse(tagsSource);
    } catch (error) {
      throw new BuildError(path.join(POSTS_DIR, 'tags.json'), `not valid JSON (${error.message})`);
    }
  }

  /* Read the posts, then load only the code languages they use. */
  const posts = [];
  for (const entry of (await readdir(POSTS_DIR, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const post = await loadPost(entry.name);
    if (!post) continue;
    if (post.draft && !DRAFTS) {
      console.log(`skipped draft posts/${post.slug} (build with --drafts to include it)`);
      continue;
    }
    posts.push(post);
  }
  posts.sort((a, b) => b.date - a.date || a.slug.localeCompare(b.slug));

  const md = createMarkdown(highlighter);
  const copied = new Map();
  const used = new Set();
  for (const post of posts) {
    for (const tag of post.tags) {
      if (!tags[tag]) console.warn(`warning: posts/tags.json has no entry for the tag "${tag}" (${post.slug})`);
    }
    for (const version of post.versions) {
      version.tokens = md.parse(version.body, { codeId: 0, lang: version.lang, headings: [] });
      for (const token of version.tokens) {
        if (token.type === 'fence' && token.info.trim()) used.add(token.info.trim().split(/\s+/)[0].toLowerCase());
      }
    }
  }
  const known = highlighter.getLoadedLanguages();
  for (const lang of used) {
    if (known.includes(lang)) continue;
    try {
      await highlighter.loadLanguage(lang);
    } catch (error) {
      console.warn(`warning: no grammar for the code language "${lang}", those blocks are shown plain`);
    }
  }

  for (const post of posts) {
    for (const version of post.versions) {
      version.rendered = await renderPost(md, post, version, version.tokens, copied);
      if (!version.description) {
        const plain = version.rendered.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        version.description = plain.length > 150 ? `${plain.slice(0, 149).trimEnd()}…` : plain;
      }
    }
    if (post.image) {
      post.shareImage = {};
      for (const version of post.versions) {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(post.image)) post.shareImage[version.lang] = post.image;
        else post.shareImage[version.lang] = (await localizeImage(post, version, post.image, copied)).url;
      }
    }
  }

  for (const post of posts) {
    const index = posts.indexOf(post);
    for (const version of post.versions) {
      /* the nearest post that also exists in this language */
      const neighbour = (list) => {
        const other = list.find((candidate) => candidate.byLang[version.lang]);
        return other ? { slug: other.slug, title: other.byLang[version.lang].title } : null;
      };
      const newer = neighbour(posts.slice(0, index).reverse());
      const older = neighbour(posts.slice(index + 1));
      await write(`${BY_CODE[version.lang].postPath(post.slug).slice(1)}index.html`, postPage(post, version, version.rendered, newer, older, tags));
    }
  }

  await write(`${BLOG_INDEX.slice(1)}index.html`, indexPage(posts, tags));
  await Promise.all(writeFeeds(posts, tags));

  const listStart = homeSource.indexOf('<!-- @writing-list -->');
  const listEnd = homeSource.indexOf('<!-- /@writing-list -->');
  if (listStart < 0 || listEnd < 0) throw new Error('index.html has no <!-- @writing-list --> ... <!-- /@writing-list --> block');
  const home = `${homeSource.slice(0, listStart)}<!-- @writing-list -->\n${homeList(posts)}\n          ${homeSource.slice(listEnd)}`;
  await write('index.html', home);
  await copyStaticFiles();

  console.log(
    `Built ${posts.length} post${posts.length === 1 ? '' : 's'} (${posts.reduce((n, post) => n + post.versions.length, 0)} pages) in ${Math.round(performance.now() - started)} ms`
  );
  if (posts.length && !COMMENTS.categoryId) {
    console.log('comments are off: fill in COMMENTS.categoryId in build.js (see the note there)');
  }
}

async function main() {
  const readGrammar = async (name) => JSON.parse(await readFile(path.join(BUILD_DIR, name), 'utf8'));
  const [theme, yo, io, austral] = await Promise.all(
    ['code-theme.json', 'yo.tmLanguage.json', 'io.tmLanguage.json', 'austral.tmLanguage.json'].map(readGrammar)
  );
  const highlighter = await createHighlighter({
    themes: [theme],
    langs: [{ ...yo, name: 'yo', displayName: 'Yo', aliases: ['Yo'], fileTypes: ['yo'] }, io, austral],
  });

  try {
    await build(highlighter);
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }

  if (!WATCH) return;

  let timer = null;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await build(highlighter);
      } catch (error) {
        console.error(`error: ${error.message}`);
      }
    }, 120);
  };
  /* Callback-style watchers: unlike the promise-based ones they keep the
     process alive for as long as they are watched. */
  for (const target of [POSTS_DIR, BUILD_DIR, path.join(ROOT, 'index.html'), path.join(ROOT, 'assets')]) {
    watch(target, { recursive: true }, rebuild).on('error', (error) => console.error(`watch: ${error.message}`));
  }
  console.log('Watching for changes. Press Ctrl+C to stop.');
}

await main();
