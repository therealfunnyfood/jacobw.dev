#!/usr/bin/env node
// Renders data/profile.json into the site's static HTML, sitemap and robots.txt.
// No dependencies. Usage:
//   node tools/build.mjs          write the generated files
//   node tools/build.mjs --check  exit 1 if any committed file differs from a fresh build
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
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
const range = (start, end) =>
  `<time datetime="${start}">${month(start)}</time>&#8202;–&#8202;${
    end ? `<time datetime="${end}">${month(end)}</time>` : "present"
  }`;

const isExternal = (href) => /^https?:\/\//.test(href);
const link = (href, text, cls = "") =>
  `<a${cls ? ` class="${cls}"` : ""} href="${esc(href)}"${isExternal(href) ? ' rel="noopener"' : ""}>${text}</a>`;

// Link whose address is printed after it on paper (see @media print in site.css).
const shortUrl = (href) => (isExternal(href) ? href : site.url + href).replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const plink = (href, text) =>
  `<a href="${esc(href)}" data-url="${esc(shortUrl(href))}"${isExternal(href) ? ' rel="noopener"' : ""}>${text}</a>`;

const projectUrl = (p) => `/projects/${p.slug}/`;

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
${body}
${footer()}
</body>
</html>
`;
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
  const sections = pg.sections
    .map(
      (s) => `<section class="block">
    <h2>${esc(s.heading)}</h2>
    <div class="block-body prose">
      ${s.paragraphs.map((x) => `<p>${inline(x)}</p>`).join("\n      ")}
    </div>
  </section>`
    )
    .join("\n\n  ");
  const links = pg.links.length
    ? `
    <ul class="actions">${pg.links.map((l) => `<li>${plink(l.href, esc(l.label))}</li>`).join("")}</ul>`
    : "";
  const diagram = pg.diagram ? `

  ${diagramBlock(pg.diagram)}` : "";
  const body = `<nav class="crumbs wrap no-print" aria-label="Breadcrumb">${link("/", esc(person.name))}</nav>
<main id="main" class="wrap">
  <header class="intro">
    <h1>${esc(pg.title)}</h1>
    <p class="tagline">${inline(pg.lede)}</p>
    <dl class="facts">
        ${facts}
    </dl>${links}
  </header>${diagram}

  ${sections}

  <section class="block no-print">
    <h2>More</h2>
    <div class="block-body">
      <p>${link("/#projects", "Other projects")} · ${link("/", `About ${esc(person.name)}`)}</p>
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

const urls = ["/", ...pages.map(projectUrl)];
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
