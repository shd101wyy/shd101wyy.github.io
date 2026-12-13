# shd101wyy.github.io

Personal website of Yiyi Wang: [shd101wyy.github.io](https://shd101wyy.github.io/).

Plain HTML, CSS and JavaScript. No build step, no dependencies: the files in
this directory are the site.

## Edit

| Path | What it is |
| --- | --- |
| `index.html` | The whole page, English and Chinese side by side |
| `assets/css/style.css` | All styling (dark theme, mobile first) |
| `assets/js/main.js` | Language toggle, mobile menu, live star counts |
| `assets/img/`, `assets/fonts/` | Images and self-hosted fonts |

**Languages.** Every piece of text exists twice, as `<span class="l-en">` /
`<span class="l-zh">` (or the same classes on a `<div>` for blocks). Edit both
when you change copy. Attributes such as `alt` and `aria-label` carry their
translation in `data-en` / `data-zh`.

**Star counts.** The numbers in the HTML are fallbacks; `main.js` refreshes
them from the GitHub API on load.

**Hero strip.** The three figures under the hero (Yo since 2023, installs, year
joined) are plain text and are not refreshed automatically. The stars figure
is the two Markdown Preview Enhanced repositories combined.

**Share image.** `assets/img/og.jpg` is rendered from `og-template.html`:
open it at a 1200×630 viewport in a browser and screenshot it.

**Deploy.** Pushing to `master` runs `.github/workflows/deploy.yml`, which
publishes the site with GitHub Pages. If you add a top-level file, add it to
the `Collect site files` step.

## Preview locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

(Opening `index.html` straight from disk also works.)
