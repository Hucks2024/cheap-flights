// Collects the page and search code the iPhone app carries inside it, in ios/web.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url).pathname, out = `${root}ios/web`;
mkdirSync(out, { recursive: true });
for (const f of ['public/app.js', 'public/style.css', 'lib/trips.js', 'lib/live.js', 'lib/providers.js', 'lib/http.js',
  'data/airports.json', 'data/ideas.json', 'data/visited.json', 'ios/native.js']) copyFileSync(root + f, `${out}/${f.split('/').pop()}`);
const html = readFileSync(`${root}public/index.html`, 'utf8'), page = html.replace('src="/app.js"', 'src="/native.js"');
if (page === html) throw new Error('index.html changed: script tag not found');
writeFileSync(`${out}/index.html`, page);
