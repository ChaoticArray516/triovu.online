import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');

const KB = 1024;
const LIMITS = {
  shellJs: 30 * KB,
  viewerJs: 320 * KB,
  initialJs: 350 * KB,
  css: 25 * KB,
  sample: 300 * KB,
  firstScreen: 750 * KB,
};

const FIRST_SCREEN_ASSETS = ['brand/triovu-logo-horizontal.png', 'favicon-32.png'];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

function size(buffer) {
  return { raw: buffer.byteLength, gzip: gzipSync(buffer, { level: 9 }).byteLength };
}

function add(target, value) {
  target.raw += value.raw;
  target.gzip += value.gzip;
}

function kb(bytes) {
  return `${(bytes / KB).toFixed(2)} KB`;
}

function row(label, entry, limit, detail = '') {
  const status =
    limit === null
      ? 'INFO'
      : entry.gzip > limit
        ? 'FAIL'
        : entry.pending
          ? 'PENDING'
          : 'PASS';
  const budget = limit === null ? '         ' : `${kb(limit).padStart(9)}`;
  process.stdout.write(
    `${label.padEnd(22)} ${entry.files.toString().padStart(3)} file(s)  ${kb(entry.raw).padStart(10)} raw  ${kb(entry.gzip).padStart(10)} gzip  ${budget}  ${status}${detail ? `  ${detail}` : ''}\n`,
  );
  return status;
}

if (!existsSync(DIST)) {
  process.stdout.write('FAIL  dist/ not found. Run `npm run build` first.\n');
  process.exit(1);
}

const files = walk(DIST);
const htmlFiles = files.filter((file) => extname(file) === '.html');
const htmlText = new Map(htmlFiles.map((file) => [file, readFileSync(file, 'utf8')]));

const referencedScripts = new Set();
const referencedStyles = new Set();
for (const [, html] of htmlText) {
  for (const match of html.matchAll(/<script[^>]*\ssrc="([^"]*)"/g)) {
    referencedScripts.add(match[1]);
  }
  for (const match of html.matchAll(/<link rel="stylesheet"[^>]*href="([^"]*)"/g)) {
    referencedStyles.add(match[1]);
  }
}

const buckets = {
  html: { files: 0, raw: 0, gzip: 0 },
  css: { files: 0, raw: 0, gzip: 0 },
  shellJs: { files: 0, raw: 0, gzip: 0 },
  viewerJs: { files: 0, raw: 0, gzip: 0 },
  sample: { files: 0, raw: 0, gzip: 0 },
  other: { files: 0, raw: 0, gzip: 0 },
};

const viewerChunkNames = [];
const otherNames = [];

for (const file of files) {
  const rel = relative(DIST, file).split('\\').join('/');
  const ext = extname(file);
  const contents = readFileSync(file);
  const measured = size(contents);

  if (ext === '.html') {
    buckets.html.files += 1;
    add(buckets.html, measured);
    continue;
  }
  if (ext === '.css') {
    buckets.css.files += 1;
    add(buckets.css, measured);
    continue;
  }
  if (ext === '.js') {
    if (referencedScripts.has(rel) || referencedScripts.has(`/${rel}`)) {
      buckets.shellJs.files += 1;
      add(buckets.shellJs, measured);
    } else {
      buckets.viewerJs.files += 1;
      add(buckets.viewerJs, measured);
      viewerChunkNames.push(rel);
    }
    continue;
  }
  if (rel.startsWith('samples/')) {
    buckets.sample.files += 1;
    add(buckets.sample, measured);
    continue;
  }
  buckets.other.files += 1;
  add(buckets.other, measured);
  otherNames.push(`${rel} (${kb(measured.raw)})`);
}

const homeHtml = join(DIST, 'index.html');
const homeMeasured = existsSync(homeHtml) ? size(readFileSync(homeHtml)) : { raw: 0, gzip: 0 };
const homeCss = [...referencedStyles].filter((href) => href.endsWith('.css')).length;

const firstScreenAssets = { files: 0, raw: 0, gzip: 0, pending: false };
for (const rel of FIRST_SCREEN_ASSETS) {
  const full = join(DIST, rel);
  if (!existsSync(full)) {
    firstScreenAssets.pending = true;
    continue;
  }
  const measured = size(readFileSync(full));
  firstScreenAssets.files += 1;
  firstScreenAssets.raw += measured.raw;
  firstScreenAssets.gzip += measured.gzip;
}

const firstScreen = {
  files:
    1 +
    homeCss +
    buckets.shellJs.files +
    buckets.viewerJs.files +
    buckets.sample.files +
    firstScreenAssets.files,
  raw:
    homeMeasured.raw +
    buckets.css.raw +
    buckets.shellJs.raw +
    buckets.viewerJs.raw +
    buckets.sample.raw +
    firstScreenAssets.raw,
  gzip:
    homeMeasured.gzip +
    buckets.css.gzip +
    buckets.shellJs.gzip +
    buckets.viewerJs.gzip +
    buckets.sample.gzip +
    firstScreenAssets.gzip,
  pending: buckets.sample.files === 0 || buckets.viewerJs.files === 0 || firstScreenAssets.pending,
};

process.stdout.write('Triovu 3a static budget (gzip unless noted)\n');
process.stdout.write('dist: ' + DIST + '\n\n');
process.stdout.write('class                   files        raw size       gzip size     budget  status\n');
process.stdout.write('-'.repeat(110) + '\n');

const statuses = [];
statuses.push(row('HTML', buckets.html, null));
statuses.push(row('CSS', buckets.css, LIMITS.css));
statuses.push(row('shell JS', buckets.shellJs, LIMITS.shellJs));

buckets.viewerJs.pending = buckets.viewerJs.files === 0;
buckets.viewerJs.pendingReason = 'no viewer/worker artifacts in this build yet';
statuses.push(
  row(
    'viewer + worker JS',
    buckets.viewerJs,
    LIMITS.viewerJs,
    buckets.viewerJs.pending ? `(${buckets.viewerJs.pendingReason})` : '',
  ),
);

const initialJs = {
  files: buckets.shellJs.files + buckets.viewerJs.files,
  raw: buckets.shellJs.raw + buckets.viewerJs.raw,
  gzip: buckets.shellJs.gzip + buckets.viewerJs.gzip,
  pending: buckets.viewerJs.files === 0,
};
statuses.push(row('initial JS total', initialJs, LIMITS.initialJs, initialJs.pending ? '(shell only so far)' : ''));

buckets.sample.pending = buckets.sample.files === 0;
statuses.push(
  row(
    'auto sample',
    buckets.sample,
    LIMITS.sample,
    buckets.sample.pending ? '(no sample asset in this build yet)' : '',
  ),
);
statuses.push(row('first-screen brand', firstScreenAssets, null, '(logo + favicon-32)'));
statuses.push(
  row(
    'first-screen total',
    firstScreen,
    LIMITS.firstScreen,
    firstScreen.pending ? '(asset pending)' : '(includes logo + favicon-32)',
  ),
);
statuses.push(row('other static assets', buckets.other, null));
process.stdout.write('-'.repeat(110) + '\n');

process.stdout.write('\npages:\n');
for (const [file, html] of htmlText) {
  const rel = relative(DIST, file).split('\\').join('/');
  const measured = size(Buffer.from(html, 'utf8'));
  process.stdout.write(`  ${rel.padEnd(34)} ${kb(measured.raw).padStart(10)} raw  ${kb(measured.gzip).padStart(10)} gzip\n`);
}

process.stdout.write(
  '\nfirst-screen brand assets: logo + favicon-32 included in total; og.png, apple-touch-icon, icon-192/512 and brand mark excluded.\n',
);

process.stdout.write('\nreferenced stylesheets:\n');
if (referencedStyles.size === 0) process.stdout.write('  (none)\n');
for (const href of referencedStyles) process.stdout.write(`  ${href}\n`);

process.stdout.write('\nreferenced scripts (initial HTML):\n');
if (referencedScripts.size === 0) process.stdout.write('  (none)\n');
for (const src of referencedScripts) process.stdout.write(`  ${src}\n`);

process.stdout.write('\nviewer/worker chunks (not referenced by HTML):\n');
if (viewerChunkNames.length === 0) process.stdout.write('  (none yet — Batch 3a viewer slice has not landed)\n');
for (const name of viewerChunkNames) process.stdout.write(`  ${name} (${basename(name)})\n`);

process.stdout.write('\nthird-party checks:\n');
let thirdParty = 0;
for (const [file, html] of htmlText) {
  const hits = ['fonts.googleapis', 'fonts.gstatic', 'adsbygoogle', 'googlesyndication', 'doubleclick'].filter(
    (needle) => html.includes(needle),
  );
  thirdParty += hits.length;
  if (hits.length > 0) {
    process.stdout.write(`  FAIL ${relative(DIST, file)}: ${hits.join(', ')}\n`);
  }
}
process.stdout.write(`  third-party font/ad references: ${thirdParty} (target 0)\n`);
process.stdout.write(`  OCCT/LAZ/Draco/Meshopt chunks: 0 by definition in this build (no such dependency installed)\n`);

const failed = statuses.filter((status) => status === 'FAIL').length;
const pending = statuses.filter((status) => status === 'PENDING').length;

process.stdout.write('\n');
if (failed > 0 || thirdParty > 0) {
  process.stdout.write(`BUDGET FAILED: ${failed} class(es) over budget, ${thirdParty} third-party reference(s)\n`);
  process.exit(1);
}
if (pending > 0) {
  process.stdout.write(
    `BUDGET PASS for built classes; ${pending} class(es) PENDING until the viewer/worker and sample assets exist. ` +
      'No viewer size is reported because no viewer artifact exists yet.\n',
  );
} else {
  process.stdout.write('BUDGET PASS: every measured class is inside its internal limit.\n');
}
