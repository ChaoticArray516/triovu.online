import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const SRC = join(ROOT, 'src');

const SITE = 'https://triovu.online';
const LAST_UPDATED = '2026-12-11';

let passed = 0;
const failures = [];
let current = '';

function section(label) {
  current = label;
  process.stdout.write(`\n[${label}]\n`);
}

function check(label, fn) {
  let result;
  try {
    result = fn();
  } catch (error) {
    failures.push(`${current}: ${label} -> threw ${error && error.message ? error.message : error}`);
    process.stdout.write(`FAIL  ${label}\n`);
    return;
  }
  if (result === true || result === undefined) {
    passed += 1;
    process.stdout.write(`PASS  ${label}\n`);
    return;
  }
  const detail = typeof result === 'string' ? result : 'mismatch';
  failures.push(`${current}: ${label} -> ${detail}`);
  process.stdout.write(`FAIL  ${label}\n      ${detail}\n`);
}

function eq(label, actual, expected) {
  check(label, () => (actual === expected ? true : `expected ${JSON.stringify(expected)} got ${JSON.stringify(actual)}`));
}

function truthy(label, value, detail = 'not satisfied') {
  check(label, () => (value ? true : detail));
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const ENTITY_MAP = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '\u2014',
  ndash: '\u2013',
  times: '\u00d7',
  copy: '\u00a9',
  hellip: '\u2026',
  rsquo: '\u2019',
  lsquo: '\u2018',
  ldquo: '\u201c',
  rdquo: '\u201d',
};

function decode(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => (name in ENTITY_MAP ? ENTITY_MAP[name] : match));
}

function stripTags(html) {
  return decode(
    html
      .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  );
}

function norm(text) {
  return decode(text).replace(/\s+/g, ' ').trim();
}

function textOf(html) {
  return norm(stripTags(html));
}

function countWords(text) {
  const words = text.split(/\s+/).filter((word) => /[a-z0-9\u0394]/i.test(word));
  return words.length;
}

function matchOne(html, re) {
  const match = html.match(re);
  return match ? match[1] : null;
}

function matchAll(html, re) {
  return [...html.matchAll(re)];
}

function tagWith(html, attribute) {
  const match = html.match(new RegExp(`<[a-z][a-z0-9-]*[^>]*\\b${attribute}\\b[^>]*>`, 'i'));
  return match ? match[0] : '';
}

function hasLink(html, rel, href, type, sizes) {
  return matchAll(html, /<link\b[^>]*>/g).some(([tag]) => {
    if (!tag.includes(`rel="${rel}"`) || !tag.includes(`href="${href}"`)) return false;
    if (type && !tag.includes(`type="${type}"`)) return false;
    if (sizes && !tag.includes(`sizes="${sizes}"`)) return false;
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* Oracle: verbatim values from the approved copy (3a_copy_final.md).  */
/* ------------------------------------------------------------------ */

const PAGES = [
  {
    file: 'index.html',
    route: '/',
    title: 'STL Viewer \u2014 Free 3D Viewer With Measurement',
    description:
      'Open STL files in your browser without uploading them. No signup, no watermark. Measure distance, bounding box, surface area and volume, then export a labeled PNG.',
    h1: 'View and Measure STL Files in Your Browser',
    lead: 'Drop an STL file to view it \u2014 nothing leaves your device.',
    h2: [
      'Supported formats',
      'Measure in the same window',
      'Your file never leaves the browser',
      'Questions about STL files',
    ],
    canonical: `${SITE}/`,
    faqCount: 4,
    faqAnswerRange: [35, 65],
    bodyWordRange: [500, 700],
    linkText: 'measure distance and volume',
    linkHref: '/stl-measurement/',
    entityCount: 4,
    disclaimer: false,
    graphTypes: ['WebSite', 'SoftwareApplication', 'WebPage', 'FAQPage'],
  },
  {
    file: 'stl-measurement/index.html',
    route: '/stl-measurement/',
    title: 'STL Measurement Tool \u2014 Measure a 3D Model Online',
    description:
      'Measure an STL model in your browser: point-to-point distance, \u0394X/\u0394Y/Z, bounding box, surface area and volume. Files stay on your device.',
    h1: 'Measure an STL Model Without Uploading It',
    lead: 'Take measurements on a 3D model right here \u2014 no upload, no account.',
    h2: [
      'What you can measure',
      'Units and the STL unit problem',
      'Export a labeled screenshot',
      'Measurement questions',
    ],
    canonical: `${SITE}/stl-measurement/`,
    faqCount: 5,
    faqAnswerRange: [40, 70],
    bodyWordRange: [600, 800],
    linkText: 'back to the STL viewer',
    linkHref: '/',
    entityCount: 2,
    disclaimer: true,
    graphTypes: ['WebPage', 'FAQPage'],
  },
];

const FORBIDDEN_ROUTE_STRINGS = [
  '/stl-file-viewer/',
  '/gltf-viewer/',
  '/3mf-viewer/',
  '/fbx-viewer/',
  '/step-viewer/',
  '/glb-viewer/',
  'coming soon',
  'Coming soon',
];

const FORBIDDEN_SCHEMA_KEYS = [
  'aggregateRating',
  'review',
  'ratingValue',
  'HowTo',
  'SearchAction',
  'potentialAction',
];

const DISCLAIMER =
  'Measurements are visual estimates for reference only and not for engineering or manufacturing certification.';

const OG_IMAGE_URL = `${SITE}/og.png`;
const OG_IMAGE_ALT = 'Triovu STL measurement share image';

/* ------------------------------------------------------------------ */

if (!existsSync(DIST)) {
  process.stdout.write('FAIL  dist/ not found. Run `npm run build` first.\n');
  process.exit(1);
}

const distFiles = walk(DIST);
const htmlFiles = distFiles.filter((file) => extname(file) === '.html');
const htmlByRel = new Map(
  htmlFiles.map((file) => [relative(DIST, file).split('\\').join('/'), readFileSync(file, 'utf8')]),
);

section('build output');
check('dist/index.html exists', () => htmlByRel.has('index.html'));
check('dist/stl-measurement/index.html exists', () => htmlByRel.has('stl-measurement/index.html'));
check('dist/404.html exists', () => htmlByRel.has('404.html'));
check('dist/sitemap.xml exists', () => existsSync(join(DIST, 'sitemap.xml')));
check('dist/robots.txt exists', () => existsSync(join(DIST, 'robots.txt')));

const actualHtml = [...htmlByRel.keys()].sort();
const expectedHtml = ['404.html', 'index.html', 'stl-measurement/index.html'];
eq('route isolation: only the 3a HTML pages are emitted', actualHtml.join(', '), expectedHtml.join(', '));

section('forbidden routes and capabilities');
const textArtifacts = distFiles.filter((file) =>
  ['.html', '.xml', '.txt', '.js', '.css', '.json', '.svg'].includes(extname(file)),
);
for (const needle of FORBIDDEN_ROUTE_STRINGS) {
  const hits = textArtifacts.filter((file) => readFileSync(file, 'utf8').includes(needle));
  check(`no "${needle}" in dist`, () =>
    hits.length === 0 ? true : `found in ${hits.map((hit) => relative(DIST, hit)).join(', ')}`,
  );
}

section('per-page SEO');
for (const page of PAGES) {
  const html = htmlByRel.get(page.file);
  if (!html) {
    check(`${page.file} present`, () => 'missing HTML');
    continue;
  }
  const label = page.route;
  eq(`${label} html lang`, matchOne(html, /<html[^>]*lang="([^"]*)"/), 'en-US');
  eq(`${label} title verbatim`, norm(matchOne(html, /<title>([\s\S]*?)<\/title>/) ?? ''), page.title);
  eq(
    `${label} meta description verbatim`,
    norm(matchOne(html, /<meta name="description" content="([^"]*)"/) ?? ''),
    page.description,
  );
  eq(`${label} canonical`, matchOne(html, /<link rel="canonical" href="([^"]*)"/), page.canonical);
  eq(`${label} robots index,follow`, matchOne(html, /<meta name="robots" content="([^"]*)"/), 'index,follow');
  eq(`${label} og:title = title`, norm(matchOne(html, /<meta property="og:title" content="([^"]*)"/) ?? ''), page.title);
  eq(
    `${label} og:description = description`,
    norm(matchOne(html, /<meta property="og:description" content="([^"]*)"/) ?? ''),
    page.description,
  );
  eq(`${label} og:url = canonical`, matchOne(html, /<meta property="og:url" content="([^"]*)"/), page.canonical);
  eq(`${label} og:type website`, matchOne(html, /<meta property="og:type" content="([^"]*)"/), 'website');
  eq(`${label} og:locale en_US`, matchOne(html, /<meta property="og:locale" content="([^"]*)"/), 'en_US');
  eq(`${label} og:image = site image`, matchOne(html, /<meta property="og:image" content="([^"]*)"/), OG_IMAGE_URL);
  eq(`${label} og:image:width`, matchOne(html, /<meta property="og:image:width" content="([^"]*)"/), '1200');
  eq(`${label} og:image:height`, matchOne(html, /<meta property="og:image:height" content="([^"]*)"/), '630');
  eq(`${label} og:image:alt`, matchOne(html, /<meta property="og:image:alt" content="([^"]*)"/), OG_IMAGE_ALT);
  eq(`${label} twitter summary_large_image`, matchOne(html, /<meta name="twitter:card" content="([^"]*)"/), 'summary_large_image');
  eq(`${label} exactly one og:image`, String(matchAll(html, /<meta property="og:image"/g).length), '1');
  truthy(`${label} no hreflang output`, !html.includes('hreflang='));

  const h1s = matchAll(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/g).map((match) => textOf(match[1]));
  eq(`${label} exactly one h1`, String(h1s.length), '1');
  eq(`${label} h1 verbatim`, h1s[0] ?? '', page.h1);

  const h2s = matchAll(html, /<h2\b[^>]*>([\s\S]*?)<\/h2>/g).map((match) => textOf(match[1]));
  eq(`${label} h2 order verbatim`, JSON.stringify(h2s), JSON.stringify(page.h2));

  const lead = matchOne(html, /<p class="tool__lead">([\s\S]*?)<\/p>/);
  eq(`${label} first-screen lead verbatim`, norm(lead ?? ''), page.lead);

  const lastUpdated = matchOne(html, /<p class="tool__meta">([\s\S]*?)<\/p>/);
  eq(`${label} visible Last updated`, textOf(lastUpdated ?? ''), `Last updated: ${LAST_UPDATED}`);

  const navLinks = matchAll(html, /<nav aria-label="Primary">[\s\S]*?<\/nav>/g);
  eq(`${label} single primary nav`, String(navLinks.length), '1');
  const navAnchors = matchAll(navLinks[0] ? navLinks[0][0] : '', /<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g).map((match) => ({
    href: match[1],
    text: textOf(match[2]),
  }));
  eq(
    `${label} nav has exactly the two live routes`,
    JSON.stringify(navAnchors),
    JSON.stringify([
      { href: '/', text: 'STL Viewer' },
      { href: '/stl-measurement/', text: 'STL Measurement' },
    ]),
  );

  const prose = matchOne(html, /<div class="prose" data-prose>([\s\S]*?)<\/div>/);
  truthy(`${label} prose block present`, Boolean(prose));
  const proseHtml = prose ?? '';
  const proseText = textOf(proseHtml);

  const anchorPattern = new RegExp(
    `<a\\b[^>]*href="${page.linkHref}"[^>]*>${page.linkText}</a>`,
    'g',
  );
  const anchorCount = matchAll(proseHtml, anchorPattern).length;
  eq(`${label} exactly one in-body internal link`, String(anchorCount), '1');

  const wordCount = countWords(proseText);
  const headingWords = countWords(h2s.slice(0, Math.max(0, page.h2.length - 1)).join(' '));
  const [minWords, maxWords] = page.bodyWordRange;
  process.stdout.write(
    `      ${label} prose words: ${wordCount} (paragraph text only: ${wordCount - headingWords}; target ${minWords}-${maxWords})\n`,
  );
  check(`${label} prose word count in range`, () =>
    wordCount >= minWords && wordCount <= maxWords ? true : `${wordCount} outside ${minWords}-${maxWords}`,
  );

  const disclaimerInProse = proseText.split(DISCLAIMER).length - 1;
  if (page.disclaimer) {
    eq(`${label} disclaimer appears exactly once in prose`, String(disclaimerInProse), '1');
  } else {
    eq(`${label} no disclaimer outside its page`, String(disclaimerInProse), '0');
  }

  const faqItems = matchAll(
    html,
    /<details class="faq__item" data-faq-item>\s*<summary>([\s\S]*?)<\/summary>\s*<p>([\s\S]*?)<\/p>/g,
  ).map((match) => ({ question: textOf(match[1]), answer: textOf(match[2]) }));
  eq(`${label} visible FAQ count`, String(faqItems.length), String(page.faqCount));

  const jsonLdBlocks = matchAll(html, /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g);
  eq(`${label} exactly one JSON-LD block`, String(jsonLdBlocks.length), '1');
  let graph = [];
  let graphOk = false;
  try {
    const parsed = JSON.parse(jsonLdBlocks[0][1]);
    graph = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [];
    graphOk = parsed['@context'] === 'https://schema.org';
  } catch (error) {
    check(`${label} JSON-LD parses`, () => `JSON.parse failed: ${error.message}`);
  }
  truthy(`${label} JSON-LD parses with schema.org context`, graphOk);
  eq(`${label} @graph entity count`, String(graph.length), String(page.entityCount));
  eq(
    `${label} @graph types in order`,
    JSON.stringify(graph.map((node) => node['@type'])),
    JSON.stringify(page.graphTypes),
  );

  const webPage = graph.find((node) => node['@type'] === 'WebPage');
  if (!webPage) {
    check(`${label} WebPage entity present`, () => 'missing');
  } else {
    eq(`${label} WebPage url = canonical`, webPage.url, page.canonical);
    eq(`${label} WebPage @id`, webPage['@id'], `${page.canonical}#webpage`);
    eq(`${label} WebPage name = title`, webPage.name, page.title);
    eq(`${label} WebPage inLanguage`, webPage.inLanguage, 'en-US');
    eq(`${label} WebPage dateModified = content date`, webPage.dateModified, LAST_UPDATED);
    eq(`${label} WebPage isPartOf #website`, JSON.stringify(webPage.isPartOf), JSON.stringify({ '@id': `${SITE}/#website` }));
    eq(`${label} WebPage mainEntity #app`, JSON.stringify(webPage.mainEntity), JSON.stringify({ '@id': `${SITE}/#app` }));
  }

  const faqPage = graph.find((node) => node['@type'] === 'FAQPage');
  if (!faqPage) {
    check(`${label} FAQPage entity present`, () => 'missing');
  } else {
    eq(`${label} FAQPage @id`, faqPage['@id'], `${page.canonical}#faq`);
    const schemaFaq = (faqPage.mainEntity || []).map((entry) => ({
      question: entry.name,
      answer: entry.acceptedAnswer && entry.acceptedAnswer.text,
    }));
    eq(`${label} FAQ schema count = visible count`, String(schemaFaq.length), String(faqItems.length));
    eq(`${label} FAQ question/answer verbatim and same order`, JSON.stringify(schemaFaq), JSON.stringify(faqItems));
    const [minAnswer, maxAnswer] = page.faqAnswerRange;
    for (const [index, entry] of schemaFaq.entries()) {
      const words = countWords(entry.answer || '');
      check(`${label} FAQ #${index + 1} answer words ${minAnswer}-${maxAnswer}`, () =>
        words >= minAnswer && words <= maxAnswer ? true : `${words} words`,
      );
    }
  }

  truthy(`${label} no aggregateRating/review/ratingValue/HowTo/SearchAction`, () => {
    const hits = FORBIDDEN_SCHEMA_KEYS.filter((key) =>
      new RegExp(`"${key}"\\s*:`).test(jsonLdBlocks[0] ? jsonLdBlocks[0][1] : ''),
    );
    return hits.length === 0 ? true : `forbidden schema keys: ${hits.join(', ')}`;
  });

  const scriptSrcs = matchAll(html, /<script[^>]*\ssrc="([^"]*)"/g).map((match) => match[1]);
  truthy(`${label} initial scripts are same-origin and stay inside the shell budget`, () => {
    for (const src of scriptSrcs) {
      if (!src.startsWith('/')) return `external script: ${src}`;
      if (/(three|worker|bvh)/i.test(src)) return `heavy library chunk in the initial HTML: ${src}`;
      const file = join(DIST, src.replace(/^\//, ''));
      if (!existsSync(file)) return `script not found in dist: ${src}`;
      const gzipBytes = gzipSync(readFileSync(file), { level: 9 }).byteLength;
      if (gzipBytes > 30 * 1024) return `${src} is ${(gzipBytes / 1024).toFixed(1)} KB gzip (>30 KB shell limit)`;
    }
    return true;
  });

  const cssLinks = matchAll(html, /<link rel="stylesheet"[^>]*href="([^"]*)"/g).map((match) => match[1]);
  truthy(`${label} every stylesheet is same-origin`, () => {
    const hits = cssLinks.filter((href) => !href.startsWith('/'));
    return hits.length === 0 ? true : `external stylesheets: ${hits.join(', ')}`;
  });
  truthy(`${label} no third-party font or ad script`, () => {
    const hits = ['fonts.googleapis', 'fonts.gstatic', 'adsbygoogle', 'googlesyndication', 'doubleclick'].filter(
      (needle) => html.includes(needle),
    );
    return hits.length === 0 ? true : `found ${hits.join(', ')}`;
  });

  const adSlots = matchAll(html, /data-ad-slot="([^"]*)"/g).map((match) => match[1]);
  eq(`${label} two ad placeholders in the approved positions`, JSON.stringify(adSlots), JSON.stringify(['below-canvas', 'faq-gap']));

  const h1Target = /<main id="main" tabindex="-1"/.test(html);
  truthy(`${label} main landmark is the skip-link target`, h1Target);
  eq(`${label} one main landmark`, String(matchAll(html, /<main\b/g).length), '1');
  eq(`${label} one header landmark`, String(matchAll(html, /<header\b/g).length), '1');
  eq(`${label} one footer landmark`, String(matchAll(html, /<footer\b/g).length), '1');

  const fileInput = matchOne(html, /(<input[^>]*type="file"[^>]*>)/);
  truthy(`${label} file input present`, Boolean(fileInput));
  truthy(`${label} file input accepts STL`, Boolean(fileInput && /accept="\.stl,model\/stl"/.test(fileInput)));
  truthy(`${label} file input has an associated visible label`, /<label class="button button--primary" for="stl-file-input">Choose an STL file<\/label>/.test(html));
  truthy(`${label} status region is a polite live region`, () => {
    const tag = tagWith(html, 'data-status');
    if (!/^<p\b/i.test(tag)) return `status element not found: ${tag}`;
    const ok = /role="status"/.test(tag) && /aria-live="polite"/.test(tag) && /aria-atomic="true"/.test(tag);
    return ok ? true : `status element is missing role/aria-live/aria-atomic: ${tag}`;
  });
  truthy(`${label} native progress element with an associated label`, () => {
    const tag = tagWith(html, 'data-progress');
    if (!/^<progress\b/i.test(tag)) return `progress element not found: ${tag}`;
    if (!/id="viewer-progress"/.test(tag)) return `progress element has no stable id: ${tag}`;
    return html.includes('for="viewer-progress">Loading progress</label>')
      ? true
      : 'progress element has no associated label';
  });
  truthy(`${label} no-JS notice present`, html.includes('This viewer needs JavaScript. Your file is opened on your device and is never uploaded.'));
}

section('brand assets and metadata');
const brandHomeHtml = htmlByRel.get('index.html') ?? '';
const brandMeasurementHtml = htmlByRel.get('stl-measurement/index.html') ?? '';
for (const [file, html] of [
  ['index.html', brandHomeHtml],
  ['stl-measurement/index.html', brandMeasurementHtml],
]) {
  const label = file;
  truthy(`${label} favicon.ico linked`, hasLink(html, 'icon', '/favicon.ico'));
  truthy(`${label} favicon-16 linked`, hasLink(html, 'icon', '/favicon-16.png', 'image/png', '16x16'));
  truthy(`${label} favicon-32 linked`, hasLink(html, 'icon', '/favicon-32.png', 'image/png', '32x32'));
  truthy(
    `${label} apple-touch-icon linked`,
    hasLink(html, 'apple-touch-icon', '/apple-touch-icon.png', undefined, '180x180'),
  );
  truthy(`${label} manifest linked`, hasLink(html, 'manifest', '/site.webmanifest'));
  eq(`${label} theme-color`, matchOne(html, /<meta name="theme-color" content="([^"]*)"/), '#0f172a');
  eq(`${label} color-scheme light`, matchOne(html, /<meta name="color-scheme" content="([^"]*)"/), 'light');
  truthy(`${label} no favicon.svg reference`, !html.includes('favicon.svg'));
}

const logoTags = matchAll(brandHomeHtml, /<img\b[^>]*\bsrc="\/brand\/triovu-logo-horizontal\.png"[^>]*>/g);
eq('home header has one horizontal logo', String(logoTags.length), '1');
const logoTag = logoTags[0]?.[0] ?? '';
truthy('home logo alt is Triovu', /\balt="Triovu"/.test(logoTag));
truthy('home logo width is 600', /\bwidth="600"/.test(logoTag));
truthy('home logo height is 150', /\bheight="150"/.test(logoTag));
truthy('home logo is not lazy-loaded', !/\bloading="lazy"/.test(logoTag));
truthy(
  'home logo link returns to /',
  /<a class="brand" href="\/">[\s\S]*?triovu-logo-horizontal\.png/.test(brandHomeHtml),
);
truthy('404 has no favicon.svg reference', !(htmlByRel.get('404.html') ?? '').includes('favicon.svg'));

const BRAND_FILES = [
  'brand/triovu-logo-horizontal.png',
  'favicon.ico',
  'favicon-16.png',
  'favicon-32.png',
  'favicon-48.png',
  'apple-touch-icon.png',
  'icon-192.png',
  'icon-512.png',
  'og.png',
  'site.webmanifest',
];
for (const rel of BRAND_FILES) {
  check(`dist/${rel} exists`, () => existsSync(join(DIST, rel)));
}

let manifest = null;
check('site.webmanifest parses as JSON', () => {
  try {
    manifest = JSON.parse(readFileSync(join(DIST, 'site.webmanifest'), 'utf8'));
    return true;
  } catch (error) {
    return `JSON.parse failed: ${error.message}`;
  }
});
if (manifest) {
  eq('manifest name', manifest.name, 'Triovu');
  eq('manifest start_url', manifest.start_url, '/');
  eq('manifest display', manifest.display, 'standalone');
  eq('manifest background_color', manifest.background_color, '#f8fafc');
  eq('manifest theme_color', manifest.theme_color, '#0f172a');
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  eq('manifest icon count', String(icons.length), '2');
  const icon192 = icons.find((icon) => icon.sizes === '192x192');
  const icon512 = icons.find((icon) => icon.sizes === '512x512');
  eq('manifest 192 icon src', icon192?.src, '/icon-192.png');
  eq('manifest 192 icon type', icon192?.type, 'image/png');
  eq('manifest 192 icon purpose', icon192?.purpose, 'any');
  eq('manifest 512 icon src', icon512?.src, '/icon-512.png');
  eq('manifest 512 icon type', icon512?.type, 'image/png');
  eq('manifest 512 icon purpose', icon512?.purpose, 'any');
  truthy('manifest has no maskable claim', !JSON.stringify(icons).includes('maskable'));
}

section('schema graph across the site');
const declaredIds = new Set();
const referencedIds = new Map();
for (const page of PAGES) {
  const html = htmlByRel.get(page.file);
  if (!html) continue;
  const block = matchOne(html, /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
  if (!block) continue;
  let parsed;
  try {
    parsed = JSON.parse(block);
  } catch {
    continue;
  }
  const graph = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [];
  for (const node of graph) {
    if (typeof node['@id'] === 'string') declaredIds.add(node['@id']);
  }
  const visit = (value, holder) => {
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, holder));
      return;
    }
    if (value && typeof value === 'object') {
      const keys = Object.keys(value);
      if (keys.length === 1 && keys[0] === '@id' && typeof value['@id'] === 'string') {
        referencedIds.set(value['@id'], holder);
        return;
      }
      for (const item of Object.values(value)) visit(item, holder);
    }
  };
  visit(graph, page.route);
}
check('every @id reference resolves to a declared entity', () => {
  const dangling = [...referencedIds.entries()].filter(([id]) => !declaredIds.has(id));
  return dangling.length === 0 ? true : `dangling: ${dangling.map(([id, holder]) => `${id} (from ${holder})`).join(', ')}`;
});
check('@id values are unique per entity', () => {
  const counts = new Map();
  for (const page of PAGES) {
    const html = htmlByRel.get(page.file);
    if (!html) continue;
    const block = matchOne(html, /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
    if (!block) continue;
    let parsed;
    try {
      parsed = JSON.parse(block);
    } catch {
      continue;
    }
    for (const node of parsed['@graph'] || []) {
      const id = node['@id'];
      if (typeof id !== 'string') continue;
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  const dupes = [...counts.entries()].filter(([, count]) => count > 1);
  return dupes.length === 0 ? true : `duplicate @id: ${dupes.map(([id]) => id).join(', ')}`;
});
const homeHtml = htmlByRel.get('index.html') ?? '';
check('home declares #website and #app', () => {
  const website = homeHtml.includes(`"@id":"${SITE}/#website"`) || homeHtml.includes(`"@id": "${SITE}/#website"`);
  const app = homeHtml.includes(`"@id":"${SITE}/#app"`) || homeHtml.includes(`"@id": "${SITE}/#app"`);
  return website && app ? true : 'missing #website or #app';
});
check('offers.price is numeric 0 with USD', () => {
  const block = matchOne(homeHtml, /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
  const parsed = JSON.parse(block);
  const app = (parsed['@graph'] || []).find((node) => node['@type'] === 'SoftwareApplication');
  if (!app) return 'missing SoftwareApplication';
  if (!app.offers) return 'missing offers';
  if (app.offers.price !== 0) return `price is ${JSON.stringify(app.offers.price)}`;
  if (app.offers.priceCurrency !== 'USD') return `currency is ${JSON.stringify(app.offers.priceCurrency)}`;
  return true;
});

section('sitemap and robots');
const sitemap = readFileSync(join(DIST, 'sitemap.xml'), 'utf8');
const locs = matchAll(sitemap, /<loc>([^<]*)<\/loc>/g).map((match) => match[1]);
eq('sitemap has exactly two URLs', JSON.stringify(locs), JSON.stringify([`${SITE}/`, `${SITE}/stl-measurement/`]));
const lastmods = matchAll(sitemap, /<lastmod>([^<]*)<\/lastmod>/g).map((match) => match[1]);
eq('sitemap lastmod matches the content date', JSON.stringify(lastmods), JSON.stringify([LAST_UPDATED, LAST_UPDATED]));
truthy('sitemap has no duplicate URL', () => new Set(locs).size === locs.length || 'duplicate <loc>');
truthy('sitemap declares the sitemap namespace', sitemap.includes('http://www.sitemaps.org/schemas/sitemap/0.9'));
truthy('sitemap has no 404 entry', !sitemap.includes('/404'));

const robots = readFileSync(join(DIST, 'robots.txt'), 'utf8');
eq('robots allows crawling', /User-agent: \*\nAllow: \//.test(robots), true);
eq('robots declares exactly one sitemap', matchAll(robots, /^Sitemap:/gm).length, 1);
eq('robots sitemap URL', matchOne(robots, /^Sitemap: (.*)$/m), `${SITE}/sitemap.xml`);
truthy('robots has no Disallow', !robots.includes('Disallow'));

section('404');
const notFound = htmlByRel.get('404.html') ?? '';
truthy('404 is noindex,follow', notFound.includes('noindex,follow'));
truthy('404 loads no viewer', !notFound.includes('data-viewer-shell') && !notFound.includes('data-canvas-host'));
truthy('404 loads no scripts', !/<script[^>]*\ssrc="/.test(notFound) && !notFound.includes('application/ld+json'));
truthy('404 has no ad placeholder', !notFound.includes('data-ad-slot'));
eq('404 has exactly one h1', String(matchAll(notFound, /<h1\b/g).length), '1');

section('source hygiene');
const srcFiles = walk(SRC).filter((file) => ['.astro', '.ts', '.json', '.css'].includes(extname(file)));
const readSrc = (file) => readFileSync(file, 'utf8');
const isSeoSurface = (file) =>
  /[\\/]pages[\\/]/.test(file) ||
  /[\\/]components[\\/]seo[\\/]/.test(file) ||
  /[\\/]content[\\/]/.test(file);

check('no innerHTML writes in content, pages or SEO components', () => {
  const hits = srcFiles.filter((file) => isSeoSurface(file) && readSrc(file).includes('innerHTML'));
  return hits.length === 0 ? true : hits.map((file) => relative(ROOT, file)).join(', ');
});
check('SEO surfaces never write text through textContent', () => {
  const hits = srcFiles.filter((file) => isSeoSurface(file) && /textContent\s*=/.test(readSrc(file)));
  return hits.length === 0 ? true : hits.map((file) => relative(ROOT, file)).join(', ');
});
check('no build-time date generation in content, data, pages or components', () => {
  const hits = srcFiles
    .filter((file) => /[\\/](content|data|pages|components)[\\/]/.test(file))
    .filter((file) => /new Date\(|Date\.now\(/.test(readSrc(file)));
  return hits.length === 0 ? true : hits.map((file) => relative(ROOT, file)).join(', ');
});
check('origin is declared only in src/data/site.ts', () => {
  const hits = srcFiles
    .filter((file) => !file.endsWith(join('data', 'site.ts')))
    .filter((file) => readSrc(file).includes('triovu.online'));
  return hits.length === 0 ? true : hits.map((file) => relative(ROOT, file)).join(', ');
});

/* ------------------------------------------------------------------ */

process.stdout.write('\n');
if (failures.length > 0) {
  process.stdout.write(`FAILED  ${failures.length} of ${passed + failures.length} checks\n`);
  for (const failure of failures) process.stdout.write(`  - ${failure}\n`);
  process.exit(1);
}
process.stdout.write(`ALL PASS  ${passed} static checks\n`);
