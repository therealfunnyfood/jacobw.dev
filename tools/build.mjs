#!/usr/bin/env node
// Renders data/profile.json into the site's static HTML, sitemap and robots.txt.
// No dependencies. Usage:
//   node tools/build.mjs          write the generated files
//   node tools/build.mjs --check  exit 1 if any committed file differs from a fresh build
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = JSON.parse(readFileSync(join(root, "data", "profile.json"), "utf8"));
const { site, person } = data;

// ---------- helpers ----------
const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Inline text: escape, then `code` → <code>.
const inline = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const month = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};
const dateLong = (d) => {
  const [y, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}, ${y}`;
};
const range = (start, end) =>
  `<time datetime="${start}">${month(start)}</time>&#8202;–&#8202;${
    end ? `<time datetime="${end}">${month(end)}</time>` : "present"
  }`;

const isExternal = (href) => /^https?:\/\//.test(href);
const link = (href, text, cls = "") =>
  `<a${cls ? ` class="${cls}"` : ""} href="${esc(href)}"${isExternal(href) ? ' rel="noopener"' : ""}>${text}</a>`;

// Link whose address is printed after it on paper (see @media print in site.css).
const shortUrl = (href) => (isExternal(href) ? href : site.url + href).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const plink = (href, text, label) =>
  `<a href="${esc(href)}"${label ? ` aria-label="${esc(label)}"` : ""} data-url="${esc(shortUrl(href))}"${isExternal(href) ? ' rel="noopener"' : ""}>${text}</a>`;

const projectUrl = (p) => `/projects/${p.slug}/`;

// ---------- markdown (notes) ----------
// Small renderer for the subset the notes use: # headings, paragraphs, bullet
// and numbered lists, fenced code, **bold**, *italic*, `code` and [links](url).
// All text is escaped first; only the tags built here reach the output.
const LIST_ITEM = /^\s*([-*]|\d+\.)\s+/;

function mdInline(src) {
  const spans = [];
  const stash = (html) => `\u0000${spans.push(html) - 1}\u0000`;
  let t = esc(src).replace(/\u0000/g, "");
  t = t.replace(/`([^`]+)`/g, (_, c) => stash(`<code>${c}</code>`));
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, href) =>
    /^(https?:\/\/|\/|#|mailto:)/.test(href) ? stash(link(href.replace(/&amp;/g, "&"), text)) : m
  );
  t = t.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, "$1<em>$2</em>");
  // A stashed span can contain another placeholder (code inside a link), so swap until none remain.
  const slot = /\u0000(\d+)\u0000/g;
  while (slot.test(t)) t = t.replace(slot, (_, i) => spans[Number(i)]);
  return t;
}

function markdown(src, baseLevel = 1) {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if (/^```/.test(line)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
    } else if ((m = line.match(/^(#{1,6})\s+(.*)$/))) {
      const n = Math.min(6, m[1].length - 1 + baseLevel);
      out.push(`<h${n}>${mdInline(m[2])}</h${n}>`);
      i++;
    } else if (LIST_ITEM.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && LIST_ITEM.test(lines[i]) && /^\s*\d+\./.test(lines[i]) === ordered) {
        let item = lines[i++].replace(LIST_ITEM, "");
        while (i < lines.length && /^\s+\S/.test(lines[i]) && !LIST_ITEM.test(lines[i])) item += " " + lines[i++].trim();
        items.push(`<li>${mdInline(item)}</li>`);
      }
      const tag = ordered ? "ol" : "ul";
      out.push(`<${tag}>\n${items.join("\n")}\n</${tag}>`);
    } else {
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```)/.test(lines[i]) && !LIST_ITEM.test(lines[i])) buf.push(lines[i++].trim());
      out.push(`<p>${mdInline(buf.join(" "))}</p>`);
    }
  }
  return out.join("\n");
}

// Notes: content/notes/<slug>.md, first line "# Title". The index summary is the
// first sentence of the first paragraph; all notes share one publication date.
const NOTES_DATE = "2026-12-02";
const notesDir = join(root, "content", "notes");
const notes = (existsSync(notesDir) ? readdirSync(notesDir).filter((f) => f.endsWith(".md")).sort() : []).map((f) => {
  const src = readFileSync(join(notesDir, f), "utf8").replace(/\r\n/g, "\n");
  if (/<!--/.test(src)) throw new Error(`${f}: HTML comments must not ship`);
  const [, title, rest] = src.match(/^# (.+)\n([\s\S]*)$/);
  const first = rest.trim().split(/\n\n/)[0].replace(/\s*\n\s*/g, " ");
  const summary = (first.match(/^.*?[.!?](?=\s|$)/) || [first])[0];
  const plain = (x) => x.replace(/\*\*|`/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  return { slug: f.replace(/\.md$/, ""), title, summary, plainSummary: plain(summary), body: rest.trim() };
});
const noteBySlug = (slug) => notes.find((n) => n.slug === slug);
const noteUrl = (n) => `/notes/${n.slug}/`;

// ---------- layout ----------
function page({ path, title, description, body, jsonLd, ogType = "website" }) {
  const url = site.url + path;
  const ld = jsonLd ? `\n<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#f6f5f1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#141413" media="(prefers-color-scheme: dark)">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/plex-sans-var.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/site.css">
<meta property="og:type" content="${ogType}">
<meta property="og:site_name" content="${esc(person.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${site.url}/assets/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(person.name)}: ${esc(person.tagline)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${site.url}/assets/og.png">${ld}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${siteNav(path)}
${body}
${footer()}
</body>
</html>
`;
}

function siteNav(path) {
  const cur = (here, section) => (path === here ? ' aria-current="page"' : section && path.startsWith(section) ? ' aria-current="true"' : "");
  return `<nav class="site-nav wrap no-print" aria-label="Site">
  <a href="/"${cur("/", null)}>${esc(person.name)}</a>
  <ul>
    <li><a href="/projects/"${cur("/projects/", "/projects/")}>Projects</a></li>
    <li><a href="/notes/"${cur("/notes/", "/notes/")}>Notes</a></li>
  </ul>
</nav>`;
}

function footer() {
  return `<footer class="site-footer wrap no-print">
  <p>${esc(person.name)}, ${esc(person.location)}</p>
  <p>${link(`mailto:${person.email}`, esc(person.email))} · ${link(person.github.url, "GitHub")} · ${link(person.linkedin.url, "LinkedIn")} · ${link(
    "https://github.com/therealfunnyfood/jacobw.dev",
    "Site source"
  )}</p>
</footer>`;
}

const contactLinks = () => `<ul class="actions" aria-label="Contact and résumé">
    <li>${link(`mailto:${person.email}`, esc(person.email))}</li>
    <li>${plink(person.github.url, "GitHub")}</li>
    <li>${plink(person.linkedin.url, "LinkedIn")}</li>
    <li class="no-print">${link(person.resume.href, `${esc(person.resume.label)} <span class="note">(${esc(person.resume.note)})</span>`)}</li>
    <li class="print-only">${esc(shortUrl("/"))}</li>
  </ul>`;

// ---------- home ----------
function home() {
  const exp = data.experience
    .map(
      (e) => `<article class="entry">
        <header class="entry-head">
          <h3>${esc(e.org)}</h3>
          <p class="meta">${range(e.start, e.end)}</p>
        </header>
        <p class="sub">${esc(e.role)} · ${esc(e.location)}</p>${e.note ? `
        <p>${esc(e.note)}</p>` : ""}
        <ul class="points">
          ${e.points.map((p) => `<li>${inline(p)}</li>`).join("\n          ")}
        </ul>
      </article>`
    )
    .join("\n      ");

  const edu = data.education
    .map(
      (e) => `<article class="entry">
        <header class="entry-head">
          <h3>${esc(e.school)}</h3>
          <p class="meta">${esc(e.location)}</p>
        </header>
        <p class="sub">${esc(e.credential)}</p>
        <p>${esc(e.note)}</p>${e.coursework ? `
        <p class="meta">Coursework: ${e.coursework.map(esc).join(", ")}</p>` : ""}
      </article>`
    )
    .join("\n      ");

  const projects = data.projects
    .map((p) => {
      const title = p.page ? plink(projectUrl(p), esc(p.name)) : p.repo ? plink(p.repo, esc(p.name)) : esc(p.name);
      const more = [];
      if (p.page) more.push(link(projectUrl(p), "Read the case study →"));
      if (p.repo) more.push(link(p.repo, "Source on GitHub"));
      return `<article class="entry">
        <header class="entry-head">
          <h3>${title}</h3>
          <p class="meta">${esc(p.year)}</p>
        </header>
        <p class="sub">${esc(p.kind)}</p>
        ${p.summary.map((x) => `<p>${inline(x)}</p>`).join("\n        ")}
        <p class="meta">${p.tech.map(esc).join(", ")}</p>${
          more.length ? `\n        <ul class="actions small no-print">${more.map((m) => `<li>${m}</li>`).join("")}</ul>` : ""
        }
      </article>`;
    })
    .join("\n      ");

  const smaller = data.smallerProjects
    .map(
      (s) => `<li>${plink(s.href, esc(s.name))} <span class="meta">${esc(s.tech)}</span>${s.summary ? `<br>${esc(s.summary)}` : ""}</li>`
    )
    .join("\n          ");

  const inDev = data.inDevelopment
    ? `      <article class="entry">
        <p><strong>${esc(data.inDevelopment.label)}:</strong> ${esc(data.inDevelopment.text)}</p>
      </article>`
    : "";

  const competitions = data.competitions
    .map((c) => `<div><dt>${esc(c.label)}</dt><dd>${esc(c.text)}</dd></div>`)
    .join("\n        ");

  const skills = data.skills
    .map((g) => `<div><dt>${esc(g.label)}</dt><dd>${g.items.map(esc).join(", ")}</dd></div>`)
    .join("\n        ");

  const body = `<main id="main" class="wrap">
  <header class="intro">
    <h1>${esc(person.name)}</h1>
    <p class="tagline">${esc(person.tagline)}</p>
    ${person.intro.map((p) => `<p>${inline(p)}</p>`).join("\n    ")}
    ${contactLinks()}
  </header>

  <section class="block" aria-labelledby="experience">
    <h2 id="experience">Experience</h2>
    <div class="block-body">
      ${exp}
    </div>
  </section>

  <section class="block" aria-labelledby="projects">
    <h2 id="projects">Projects</h2>
    <div class="block-body">
      ${projects}
      <article class="entry">
        <h3 class="minor">Other projects on GitHub</h3>
        <ul class="plain">
          ${smaller}
        </ul>
      </article>
${inDev}
      <p class="all-projects no-print">${link("/projects/", "Projects page →")}</p>
    </div>
  </section>

  <section class="block" aria-labelledby="education">
    <h2 id="education">Education</h2>
    <div class="block-body">
      ${edu}
    </div>
  </section>

  <section class="block" aria-labelledby="competitions">
    <h2 id="competitions">Competitions</h2>
    <div class="block-body">
      <dl class="skills">
        ${competitions}
      </dl>
    </div>
  </section>

  <section class="block" aria-labelledby="skills">
    <h2 id="skills">Skills</h2>
    <div class="block-body">
      <dl class="skills">
        ${skills}
      </dl>
    </div>
  </section>

  <section class="block no-print" aria-labelledby="contact">
    <h2 id="contact">Contact</h2>
    <div class="block-body">
      <p>${esc(data.contact.text)}</p>
      ${contactLinks()}
    </div>
  </section>
</main>`;

  const current = data.experience.find((e) => !e.end);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: person.name,
    url: site.url + "/",
    email: `mailto:${person.email}`,
    image: `${site.url}/assets/og.png`,
    jobTitle: current ? current.role : undefined,
    worksFor: current ? { "@type": "Organization", name: current.org } : undefined,
    affiliation: data.education.filter((e) => e.current).map((e) => ({ "@type": "CollegeOrUniversity", name: e.school })),
    address: { "@type": "PostalAddress", addressLocality: "Orlando", addressRegion: "FL", addressCountry: "US" },
    knowsAbout: data.skills.flatMap((g) => g.items),
    sameAs: [person.github.url, person.linkedin.url],
  };

  return page({
    path: "/",
    title: `${person.name}, computer science student in Orlando`,
    description: site.description,
    body,
    jsonLd,
    ogType: "profile",
  });
}

// ---------- project pages ----------
function projectPage(p) {
  const pg = p.page;
  const facts = pg.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${inline(v)}</dd></div>`).join("\n        ");
  // A section has paragraphs, a bullet list of [name, text] items, or both.
  const items = (list) =>
    list && list.length
      ? `\n      <ul class="points features">\n        ${list
          .map(([name, text]) => `<li><strong>${esc(name)}:</strong> ${inline(text)}</li>`)
          .join("\n        ")}\n      </ul>`
      : "";
  const section = (s) => `<section class="block">
    <h2>${esc(s.heading)}</h2>
    <div class="block-body prose">${(s.paragraphs || []).map((x) => `\n      <p>${inline(x)}</p>`).join("")}${items(s.items)}
    </div>
  </section>`;
  const sections = pg.sections.map(section).join("\n\n  ");
  const links = pg.links.length
    ? `
    <ul class="actions">${pg.links.map((l) => `<li>${plink(l.href, esc(l.label))}</li>`).join("")}</ul>`
    : "";
  // Screenshots: the hero sits under the intro; the gallery follows Features.
  const shot = (im, cls, lazy) =>
    `<figure class="${cls}"><img src="${esc(im.src)}" alt="${esc(im.alt)}" width="${im.width}" height="${im.height}"${
      lazy ? ' loading="lazy"' : ""
    } decoding="async"><figcaption>${inline(im.caption)}</figcaption></figure>`;
  const hero = pg.hero ? `
    ${shot(pg.hero, "shot hero", false)}` : "";
  const gallery = pg.gallery
    ? `

  <section class="block no-print" aria-labelledby="screenshots">
    <h2 id="screenshots">${esc(pg.gallery.heading)}</h2>
    <div class="block-body">${pg.gallery.note ? `
      <p class="meta">${inline(pg.gallery.note)}</p>` : ""}
      ${pg.gallery.images.map((im) => shot(im, "shot", true)).join("\n      ")}
    </div>
  </section>`
    : "";
  // Pages with a feature list show the facts after it, under their own heading.
  const factsList = `<dl class="facts">
        ${facts}
    </dl>`;
  const details = pg.features ? `

  <section class="block" aria-labelledby="details">
    <h2 id="details">Details</h2>
    <div class="block-body">
      ${factsList}
    </div>
  </section>` : "";
  const features = pg.features ? `

  ${section(pg.features)}` : "";
  const diagram = pg.diagram ? `

  ${diagramBlock(pg.diagram)}` : "";
  // Closing call to action: the page's links again, drawn as buttons.
  const cta = pg.cta
    ? `

  <section class="block no-print" aria-labelledby="get-it">
    <h2 id="get-it">${esc(pg.cta.heading)}</h2>
    <div class="block-body">
      <p>${inline(pg.cta.text)}</p>
      <ul class="actions buttons">${pg.links.map((l) => `<li>${plink(l.href, esc(l.label))}</li>`).join("")}</ul>
    </div>
  </section>`
    : "";
  const body = `<main id="main" class="wrap">
  <header class="intro">
    <p class="meta no-print">${link("/projects/", "← All projects")}</p>
    <h1>${esc(pg.title)}</h1>
    <p class="tagline">${inline(pg.lede)}</p>${pg.features ? "" : `
    ${factsList}`}${hero}${links}
  </header>${features}${gallery}${details}${diagram}

  ${sections}${cta}${projectNotes(pg)}

  <section class="block no-print">
    <h2>More</h2>
    <div class="block-body">
      <p>${link("/projects/", "All projects")} · ${link("/", `About ${esc(person.name)}`)}</p>
    </div>
  </section>
</main>`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareSourceCode",
    name: p.name,
    description: pg.description,
    codeRepository: p.repo || undefined,
    author: { "@type": "Person", name: person.name, url: site.url + "/" },
  };
  return page({ path: projectUrl(p), title: `${pg.title}, a project by ${person.name}`, description: pg.description, body, jsonLd, ogType: "article" });
}

function projectNotes(pg) {
  const list = (pg.notes || []).map(noteBySlug).filter(Boolean);
  if (!list.length) return "";
  return `

  <section class="block no-print" aria-labelledby="notes">
    <h2 id="notes">Notes</h2>
    <div class="block-body">
      <ul class="plain">
        ${list.map((n) => `<li>${link(noteUrl(n), esc(n.title))}<br><span class="meta">${esc(n.plainSummary)}</span></li>`).join("\n        ")}
      </ul>
    </div>
  </section>`;
}

function projectsIndex() {
  const entries = data.projects
    .map((p) => {
      const href = p.page ? projectUrl(p) : null;
      const go = href
        ? `<li class="no-print">${plink(href, "Read the case study →")}</li>${p.repo ? `<li>${plink(p.repo, "Source on GitHub", `${p.name} source on GitHub`)}</li>` : ""}`
        : "";
      return `<article class="entry">
        <header class="entry-head">
          <h3>${href ? plink(href, esc(p.name)) : p.repo ? plink(p.repo, esc(p.name)) : esc(p.name)}</h3>
          <p class="meta">${esc(p.year)}</p>
        </header>
        <p class="sub">${esc(p.kind)}</p>
        ${p.summary.map((x) => `<p>${inline(x)}</p>`).join("\n        ")}
        <p class="meta">${p.tech.map(esc).join(", ")}</p>${go ? `\n        <ul class="actions small">${go}</ul>` : ""}
      </article>`;
    })
    .join("\n      ");
  const smaller = data.smallerProjects
    .map((s) => `<li>${plink(s.href, esc(s.name))} <span class="meta">${esc(s.tech)}</span></li>`)
    .join("\n          ");
  const inDev = data.inDevelopment
    ? `
      <article class="entry">
        <p><strong>${esc(data.inDevelopment.label)}:</strong> ${esc(data.inDevelopment.text)}</p>
      </article>`
    : "";
  const body = `<main id="main" class="wrap">
  <header class="intro">
    <h1>Projects</h1>
    <p class="tagline">Orchestrator, Atlas, this site and smaller work on GitHub.</p>
  </header>

  <section class="block" aria-labelledby="all-projects">
    <h2 id="all-projects">All projects</h2>
    <div class="block-body">
      ${entries}
      <article class="entry">
        <h3 class="minor">Other projects on GitHub</h3>
        <ul class="plain">
          ${smaller}
        </ul>
      </article>${inDev}
    </div>
  </section>
</main>`;
  return page({
    path: "/projects/",
    title: `Projects · ${person.name}`,
    description: `Projects by ${person.name}: Orchestrator, Atlas, this site and smaller work on GitHub.`,
    body,
  });
}

function notesIndex() {
  const entries = notes
    .map(
      (n) => `<article class="entry">
        <header class="entry-head">
          <h3>${link(noteUrl(n), esc(n.title))}</h3>
          <p class="meta"><time datetime="${NOTES_DATE}">${dateLong(NOTES_DATE)}</time></p>
        </header>
        <p>${mdInline(n.summary)}</p>
      </article>`
    )
    .join("\n      ");
  const body = `<main id="main" class="wrap">
  <header class="intro">
    <h1>Notes</h1>
    <p class="tagline">How I built two of my projects, written down.</p>
  </header>

  <section class="block" aria-labelledby="all-notes">
    <h2 id="all-notes">All notes</h2>
    <div class="block-body">
      ${entries}
    </div>
  </section>
</main>`;
  return page({
    path: "/notes/",
    title: `Notes · ${person.name}`,
    description: "Design notes on Orchestrator and Atlas, two AI-assisted projects.",
    body,
  });
}

function notePage(n) {
  const owner = data.projects.find((p) => p.page && (p.page.notes || []).includes(n.slug));
  const body = `<main id="main" class="wrap">
  <article class="note">
    <header class="note-head">
      <p class="meta"><a href="/notes/">Notes</a> · <time datetime="${NOTES_DATE}">${dateLong(NOTES_DATE)}</time></p>
      <h1>${mdInline(n.title)}</h1>
    </header>
    <div class="note-body">
${markdown(n.body)}
    </div>
  </article>
  <p class="note-more no-print">${owner ? `${link(projectUrl(owner), `About ${esc(owner.name)}`)} · ` : ""}${link("/notes/", "All notes")}</p>
</main>`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: n.title,
    description: n.plainSummary,
    datePublished: NOTES_DATE,
    author: { "@type": "Person", name: person.name, url: site.url + "/" },
  };
  return page({ path: noteUrl(n), title: `${n.title} · ${person.name}`, description: n.plainSummary, body, jsonLd, ogType: "article" });
}

// Architecture diagram as semantic HTML: an ordered list of tiers, top to bottom.
// A tier is either a row of components or a labelled connection to the next tier.
function diagramBlock(d) {
  const rows = d.rows
    .map((r) => {
      if (r.via) return `<li class="dia-via dia-${r.dir || "down"}"><p>${inline(r.via)}</p></li>`;
      const nodes = r.nodes
        .map(([name, detail]) => `<li><p class="dia-name">${esc(name)}</p>${detail ? `<p class="dia-detail">${inline(detail)}</p>` : ""}</li>`)
        .join("");
      return `<li class="dia-tier"><p class="dia-place">${esc(r.place)}</p><ul class="dia-nodes">${nodes}</ul></li>`;
    })
    .join("\n        ");
  return `<section class="block" aria-labelledby="architecture">
    <h2 id="architecture">Architecture</h2>
    <div class="block-body">
      <figure class="diagram">
        <ol class="dia" aria-describedby="dia-caption">
        ${rows}
        </ol>
        <figcaption id="dia-caption">${inline(d.caption)}</figcaption>
      </figure>
    </div>
  </section>`;
}

function notFound() {
  const body = `<main id="main" class="wrap">
  <header class="intro">
    <h1>Page not found</h1>
    <p class="tagline">Nothing lives at this address.</p>
    <ul class="actions"><li>${link("/", "Go to the home page")}</li><li>${link(person.resume.href, `${esc(person.resume.label)} <span class="note">(${esc(person.resume.note)})</span>`)}</li></ul>
  </header>
</main>`;
  return page({ path: "/404", title: `Page not found · ${person.name}`, description: site.description, body }).replace(
    `<link rel="canonical" href="${site.url}/404">\n`,
    `<meta name="robots" content="noindex">\n`
  ).replace(`<meta property="og:url" content="${site.url}/404">\n`, "");
}

// ---------- outputs ----------
const pages = data.projects.filter((p) => p.page);
const outputs = new Map();
outputs.set("index.html", home());
outputs.set("404.html", notFound());
for (const p of pages) outputs.set(`projects/${p.slug}/index.html`, projectPage(p));

outputs.set("projects/index.html", projectsIndex());
outputs.set("notes/index.html", notesIndex());
for (const n of notes) outputs.set(`notes/${n.slug}/index.html`, notePage(n));

const urls = ["/", "/projects/", ...pages.map(projectUrl), "/notes/", ...notes.map(noteUrl)];
outputs.set(
  "sitemap.xml",
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${site.url}${u}</loc><lastmod>${data.updated}</lastmod></url>`).join("\n")}
</urlset>
`
);
outputs.set("robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${site.url}/sitemap.xml\n`);

const check = process.argv.includes("--check");
let stale = 0;
for (const [rel, content] of outputs) {
  const file = join(root, rel);
  if (check) {
    const current = existsSync(file) ? readFileSync(file, "utf8").replace(/\r\n/g, "\n") : null;
    if (current !== content) {
      console.error(`out of date: ${rel}`);
      stale++;
    }
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    console.log(`wrote ${rel}`);
  }
}
if (check) {
  if (stale) {
    console.error(`${stale} file(s) differ from data/profile.json. Run: node tools/build.mjs`);
    process.exit(1);
  }
  console.log(`ok: ${outputs.size} generated files match data/profile.json`);
}
