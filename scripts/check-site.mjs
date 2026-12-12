import { readFileSync, readdirSync, statSync } from 'node:fs';
import { ELEMENT_NODE, parse, walkSync } from 'ultrahtml';

const origin = 'https://fellowvector.com';
const paths = new Set(readdirSync('dist', { recursive: true })
  .filter(path => statSync('dist/' + path).isFile())
  .map(path => '/' + path.replaceAll('\\', '/')));
const pages = new Map();
const links = [];
const errors = [];

for (const path of paths) {
  if (!path.endsWith('.html')) continue;
  const ids = new Set();
  pages.set(path, ids);
  const base = new URL(path.replace(/index\.html$/, ''), origin);
  const html = readFileSync('dist' + path, 'utf8');
  walkSync(parse(html), node => {
    if (node.type !== ELEMENT_NODE) return;
    const { id, href, src } = node.attributes;
    if (id) ids.add(id);
    const target = node.name === 'a' || node.name === 'link' ? href : src;
    if (!target) return;
    const url = new URL(target, base);
    if (url.origin === origin) links.push({ path, url });
  });
}

if (!pages.has('/index.html')) throw new Error('Missing homepage. Run npm run build first.');
for (const { path, url } of links) {
  const target = decodeURIComponent(url.pathname);
  const page = pages.has(target) ? target : target.replace(/\/$/, '') + '/index.html';
  if (!pages.has(page) && !paths.has(target)) {
    errors.push(`${path} links to missing ${target}`);
  } else if (pages.has(page) && url.hash && !pages.get(page).has(decodeURIComponent(url.hash.slice(1)))) {
    errors.push(`${path} links to missing ${target}${url.hash}`);
  }
}

// Budget the emitted files, including CSS textures and every responsive variant.
const budgetsKiB = {
  'clay-details-receipt': 96,
  'clay-header-faceplate': 20,
  'clay-wheel-texture': 56,
  'floppy-label-flat-corner': 40,
};
let images = 0;
for (const path of paths) {
  if (!/\.(avif|webp|png|jpe?g|gif|svg|ico)$/i.test(path)) continue;
  const name = path.split('/').pop().split('.')[0];
  const limit = budgetsKiB[name] ?? 200;
  const bytes = statSync('dist' + path).size;
  if (bytes > limit * 1024) errors.push(`${path} exceeds ${limit} KiB (${bytes} bytes)`);
  images++;
}

console.log(`Checked ${pages.size} pages, ${links.length} local links and ${images} images.`);
if (errors.length) {
  console.error([...new Set(errors)].join('\n'));
  process.exitCode = 1;
}
