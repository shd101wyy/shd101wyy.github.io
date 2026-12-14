---
mode: agent
---

You are working on Yiyi Wang's personal site, [shd101wyy.github.io](https://shd101wyy.github.io/).

`README.md` explains the layout, how to write a post and how to build. This file adds the rules that are easy to get wrong. Read it before changing anything.

## Commands

- `npm run build` writes `_site/`. That folder is the whole site that gets deployed.
- `npm run watch` rebuilds when a post, `index.html`, `assets/` or `build/` changes.
- Preview: `python3 -m http.server 8000 --directory _site`, then open `http://localhost:8000`. Add `--bind 0.0.0.0` when the site has to be reachable from a phone.

## Rules

- **Never edit `_site/`.** It is generated on every build and is not committed.
- **Two languages, always.** Each piece of homepage text exists twice, as `<span class="l-en">` and `<span class="l-zh">` (or those classes on a block). Whenever you change the English text, change the Chinese text that goes with it in the same edit; whenever you change the Chinese text, change the English text that goes with it. That holds even when a request quotes only one of the two: the other language is implied. Translated attributes use `data-i18n-attr` with `data-en` and `data-zh`. A blog post has `en.md` and `zh.md`, and the two say the same thing.
- **No em dashes.** Not `—`, not `——`, in anything that reaches the site, in either language: page text, meta tags, posts, alt text. Rewrite with a comma, colon, full stop or brackets. The build warns about a post that contains one. Code, URLs and hyphenated names are fine.
- **Shared parts have one copy.** The `<head>` assets, the skip link, the icon sheet, the header and the footer live in `index.html` between `<!-- @shared-... -->` markers. `build.js` copies them into the blog pages. Edit them there and nowhere else.
- **The blog pages are generated.** Change `build.js`, the sources in `posts/`, or `assets/`, then rebuild.
- **Plain HTML, CSS and JavaScript in the browser.** No framework, and no third-party script: the page has to read with JavaScript switched off, and script is enhancement. The comment widget is the one third-party load, and it loads only when a reader nears the comments.
- **Commit locally as you go.** Push only when asked: pushing `master` publishes the site.
- **Serve the built site for review before anything is pushed**, and wait for the go-ahead.

## Checking a change

Look at the result at phone width (390 px, and 320 px for the smallest) and at desktop width, in English and in Chinese. `api.github.com` is called for the star counts from an anonymous quota of 60 requests an hour per address, so block it in an automated browser. Block `giscus.app` there too, unless the comments are what you are testing: it is loaded once the comments come near, and it rate-limits.

## Facts to keep straight

- **Markdown Preview Enhanced is the author's own project.** It is not work for Runtime Verification. Never word a sentence so that it reads that way. Do not mention its AI translation: he had the feature entry and the mention in the description removed.
- **Projects under the `0xGG` organisation are no longer maintained.** Do not present them.
- **Tie each number to its project by name** when projects share a layout.
- **How to describe Yo:** the source is `plans/backlog/AGENT_ONLY_POSITION.md` in the Yo repository. The slogan is "Written by models. Checked by the compiler. Auditable by people." Yo has a verifier, but do not claim that every Yo program is proved, and do not change the slogan. Do not say that the emitted C is kept legible either: he said that is not a goal.
- **`build/yo.tmLanguage.json` is a copy** of the grammar from the Yo repository. Copy it again when that grammar changes.
- **Comments** are one GitHub Discussion per post, through giscus. They need Discussions allowed for the repository and the giscus app installed on it; an empty `COMMENTS.categoryId` in `build.js` takes them off the site. See `README.md`.
