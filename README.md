# shd101wyy.github.io

Personal website of Yiyi Wang: [shd101wyy.github.io](https://shd101wyy.github.io/).

The homepage is plain HTML, CSS and JavaScript, with no framework. The blog is
written in Markdown and rendered by a small build script into `_site/`, which
is what GitHub Pages serves.

## Edit

| Path | What it is |
| --- | --- |
| `index.html` | The homepage, English and Chinese side by side |
| `assets/css/style.css` | All styling (dark theme, mobile first) |
| `assets/js/main.js` | Language toggle, mobile menu, live star counts, blog tag filter |
| `assets/img/`, `assets/fonts/` | Images and self-hosted fonts |
| `posts/` | Blog posts in Markdown |
| `build.js`, `build/` | The build script, the code colour theme and grammars |
| `_site/` | Build output, not committed |

**Languages.** Every piece of text exists twice, as `<span class="l-en">` /
`<span class="l-zh">` (or the same classes on a block). Edit both when you
change copy. Attributes such as `alt` and `aria-label` carry their translation
in `data-en` / `data-zh`.

**Shared parts.** The header, footer and `<head>` assets are copied from
`index.html` into the blog pages by `build.js`. They sit between
`<!-- @shared-... -->` markers, so edit them there.

**Star counts.** The numbers in the HTML are fallbacks; `main.js` refreshes
them from the GitHub API on load.

**Hero strip.** The three figures under the hero (Yo since 2023, installs, year
joined) are plain text and are not refreshed automatically. The stars figure
is the two Markdown Preview Enhanced repositories combined.

**Share image.** `assets/img/og.jpg` is rendered from `og-template.html`:
open it at a 1200×630 viewport in a browser and screenshot it.

## Write a post

Add a folder to `posts/`, named after the post, with one Markdown file per
language:

```
posts/
  my-post/
    en.md
    zh.md          optional
    photo.png      images sit beside the text
```

Start each file with a short header:

```yaml
---
title: My Post
date: 2026-03-25
updated: 2026-04-09          optional
tags: [story, languages]
description: One sentence, for the post list and for search results.
draft: true                   optional: left out of the site until removed
---
```

- Each file needs a `title`. The date, tags and the other fields are read from
  `en.md`, or from `zh.md` when there is no English version. The text can
  start with `# Title` instead of a `title` field.
- Tags are ids. Their English and Chinese names live in `posts/tags.json`.
- Images are written as `![Alt](photo.png)` and kept next to the Markdown
  file. The build publishes them beside the page and adds their size.
- Markdown: CommonMark plus tables, footnotes (`Text^[note]`), task lists
  (`- [x]`), definition lists, `==mark==`, `++insert++`, `x^2^`, `H~2~O`,
  bare links and raw HTML.
- Code blocks name their language after the fence (` ```yo `). Shiki colours
  about 360 languages at build time, Yo among them (its grammar is the one the
  VS Code extension uses). A language without a grammar is shown plain.
- No em dashes. The build prints a warning when a post contains one.

The result: `/blog/` lists every post with the tag filter. A post lives at
`/blog/<folder>/` and `/blog/zh/<folder>/`. The feeds are `/blog/feed.xml`
and `/blog/zh/feed.xml`. The three newest posts also appear in the Writing
section of the homepage.

### Comments

Each post takes comments as a GitHub Discussion of this repository, shown by
[giscus](https://giscus.app). Both language versions of a post share one
discussion, and readers sign in with GitHub to write. The widget loads only
once a reader gets near the comments, so nobody talks to a third party before
that.

It is switched off until the two ids in `COMMENTS` at the top of `build.js`
are complete. To switch it on:

1. In the repository settings (General, Features), tick **Discussions**.
2. Install the [giscus app](https://github.com/apps/giscus) for this repository.
3. At [giscus.app](https://giscus.app) enter the repository and copy the
   category id into `COMMENTS.categoryId`.

The default `Announcements` category is used, because of its kind only the
giscus app can start a discussion there. A category of your own works too:
change `category` and `categoryId` together.

## Build and preview

```sh
npm install        # once
npm run build      # writes _site/
npm run watch      # rebuild whenever a post, index.html or assets/ changes
python3 -m http.server 8000 --directory _site
# open http://localhost:8000
```

(Opening `index.html` straight from disk also works, but the post list stays
empty and the blog links do not resolve. Preview from `_site/` instead.)

**Deploy.** Pushing to `master` runs `.github/workflows/deploy.yml`: it
installs the dependencies, runs `npm run build` and publishes `_site/` with
GitHub Pages. A new file at the top level is published with the site, except
the ones the build leaves out (`AGENTS.md`, `CLAUDE.md`, `package*.json`,
`build.js`, `README.md`, `og-template.html`).

## Agents

`AGENTS.md` holds the rules for coding agents working here (`CLAUDE.md`
points to it). It is not published with the site.
