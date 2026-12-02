# jacobw.dev

Personal site of Jacob Wynhof. Static HTML and CSS with no framework and no client-side JavaScript, deployed on Vercel.

## The HTML is generated, so edit `data/profile.json`

All content (intro, experience, projects, project pages, education, skills, contact) lives in **`data/profile.json`**. These files are generated from it and are committed so that Vercel serves them as-is:

- `index.html`
- `projects/<slug>/index.html`, one per project that has a `page` object
- `notes/index.html` and `notes/<slug>/index.html`, one per `content/notes/<slug>.md`
- `404.html`
- `sitemap.xml`, `robots.txt`

Don't edit the generated files by hand. Change the JSON or the templates in `tools/build.mjs`, then run:

```sh
node tools/build.mjs           # regenerate
node tools/build.mjs --check   # exit 1 if any committed file differs from a fresh build
```

Run `--check` before committing (or in CI) so that the data and the HTML can't drift apart. The script needs Node 18 or newer and has no dependencies, so there's nothing to install.

To add a note, put `content/notes/<slug>.md` (first line `# Title`, no HTML comments) in place and list the slug in a project page's `notes` array to link it from there. The index summary is the note's first sentence.

To add a project page, give the project a `page` object (see `orchestrator` in the JSON). The build creates `/projects/<slug>/`, links the project title to it and adds it to the sitemap. A `diagram` object in the page adds an Architecture section: `rows` alternate between tiers (`place` plus `nodes` as `[name, detail]` pairs) and connectors (`via` text, `dir` of `down` or `both`).

## Print

`css/site.css` ends with a print stylesheet: printing a page (or saving it as PDF) gives a black-on-white résumé layout on Letter paper, without the site chrome. Links built with `plink()` in `tools/build.mjs` carry a `data-url`, and print shows that address after the link text. Keep the home page to one printed page: check with headless Chrome's print-to-PDF after content changes.

Text in the JSON is plain text. The only markup is `` `code` ``, which renders as `<code>`.

## Layout

```
data/profile.json      content (single source of truth)
tools/build.mjs        generator, plus --check
tools/serve.mjs        local preview server: node tools/serve.mjs [port]
tools/og.html          source for assets/og.png (1200x630)
tools/icon.html        source for assets/apple-touch-icon.png (180x180)
css/site.css           all styles; colours, type scale and contrast notes at the top
assets/                favicon, OG image, touch icon, fonts/
Jacob_Wynhof_Resume.pdf
vercel.json            security headers, caching, clean URLs
```

## Preview locally

```sh
node tools/serve.mjs 8080   # http://127.0.0.1:8080/
```

## Images

`assets/og.png` and `assets/apple-touch-icon.png` are screenshots of the HTML sources in `tools/`, taken with headless Chrome:

```sh
chrome --headless=new --hide-scrollbars --allow-file-access-from-files --window-size=1200,630 --screenshot=assets/og.png tools/og.html
chrome --headless=new --hide-scrollbars --allow-file-access-from-files --window-size=180,180 --screenshot=assets/apple-touch-icon.png tools/icon.html
```

Re-render the OG image whenever the tagline changes.

## Fonts

IBM Plex Sans (variable, Latin subset), self-hosted in `assets/fonts/`, licensed under the SIL Open Font License 1.1. Fonts are served with a one-year immutable cache, so **give a changed font file a new name** instead of overwriting it.

## Deploy

Vercel deploys from git: a push to `main` publishes https://jacobw.dev. There's no build command. Vercel serves the repo root as static files, and `.vercelignore` leaves `tools/`, the README and local folders out of the deployment.

- Push to another branch to get a preview URL, and check it before merging to `main`.
- `vercel.json` sets a strict CSP (no scripts, same-origin styles, fonts and images), HSTS, `nosniff`, frame denial, a referrer policy and a permissions policy. If you ever add a script, analytics or an external font, update `script-src`, `connect-src` and `font-src` in the CSP, or the browser will block it.
- Caching: fonts are immutable for a year; images get a day plus stale-while-revalidate; HTML, CSS and the résumé PDF revalidate on every request, so a deploy shows up at once.
- To update the résumé, replace `Jacob_Wynhof_Resume.pdf` and keep the same file name.

Static personal site (`index.html` and pages) plus the public résumé PDF.

## Rebuild the public résumé PDF

```
python tools/resume/build_public_resume.py C:\Users\jacob\job-search\profile\resume-2026-12.md [--profile data/profile.json]
```

Writes `Jacob_Wynhof_Resume.pdf` at the repo root. The .md is the source of truth and is only read.

- Strips the phone number (any format, or a bare 10-digit run) and ZIP, so the contact line reads `Orlando, FL | me@jacobw.dev`.
- Renders with `tools/resume/build_resume.py` (a copy of job-search's renderer, unmodified), then headless Edge (`--headless`, below-normal priority, no window). Literal "•" bullets.
- Guard (fails the build, writes nothing): more than one page, a phone-number pattern (including a bare 10-digit run), a 5-digit ZIP, or no "•". Page count and text come from the PDF; the text check needs `pdftotext` (Poppler) on PATH and the build fails closed if it is missing. `--out` must be inside the repo or the temp dir.
- Drift check (warning only): checks `data/profile.json` (the default for `--profile`; skipped if absent) and lists experience employer/title/dates and education school/credential that are missing from the .md.

Needs Python 3 (stdlib only) and Edge. Nothing to install.
