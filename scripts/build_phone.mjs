// Saves every Ryanair fare for a period and writes a page that works without the server.
//   node scripts/build_phone.mjs 2027-02-01 2027-03-31 [folder]
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ryanair } from '../lib/providers.js';
import { addDays } from '../lib/search.js';

const [start, end, folder = 'phone-page'] = process.argv.slice(2);
const HOMES = ['STN', 'LTN', 'LGW', 'LHR', 'LCY', 'SEN', 'BHX'];
const weekday = (d) => new Date(d).getUTCDay();
const days = []; for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
const months = [...new Set(days.map((d) => d.slice(0, 7)))];
let asked = 0; const failed = [];
const run = async (jobs) => (await Promise.all(jobs.map(async (j) => { asked++; try { return await j(); } catch (e) { failed.push(e.message); return []; } }))).flat();

const routes = new Map(await Promise.all(HOMES.map(async (h) => [h, await ryanair.routes(h).catch((e) => { if (e.status === 404) return []; throw e; })])));
const flown = HOMES.filter((h) => routes.get(h).length);
const outs = await run(flown.flatMap((h) => days.flatMap((d) => [
  () => ryanair.outbound(h, d, 'GBP', '00:00'),
  // The cheapest flight can be during work, so also ask for the cheapest evening one.
  ...([1, 2, 3, 4].includes(weekday(d)) ? [() => ryanair.outbound(h, d, 'GBP', '19:00')] : []),
])));
const backs = await run(flown.flatMap((h) => routes.get(h).flatMap((b) => months.map((m) => () => ryanair.month(b, h, m, 'GBP')))));
// Likewise for Sunday mornings: find the cheapest flight home from midday.
const early = [...new Set(backs.filter((f) => weekday(f.dep.slice(0, 10)) === 0 && f.dep.slice(11) < '12:00').map((f) => `${f.from} ${f.dep.slice(0, 10)}`))];
const later = (await run(early.map((k) => k.split(' ')).map(([b, d]) => () => ryanair.outbound(b, d, 'GBP', '12:00')))).filter((f) => HOMES.includes(f.to));

const rows = [...new Set([...outs, ...backs, ...later].filter((f) => f.dep.slice(0, 10) >= start && f.dep.slice(0, 10) <= end)
  .map((f) => JSON.stringify([f.from, f.to, f.dep, f.arr, f.price])))].sort();
console.log(`${asked} price checks, ${failed.length} failed ${[...new Set(failed)]}, ${rows.length} fares`);
if (failed.length > asked / 50 || !rows.length) { console.error('Too many failures; nothing written.'); process.exit(1); }

const root = new URL('../', import.meta.url).pathname;
mkdirSync(folder, { recursive: true });
writeFileSync(`${folder}/fares.json`, `[\n${rows.join(',\n')}\n]\n`);
writeFileSync(`${folder}/info.json`, JSON.stringify({ at: new Date().toISOString(), start, end, homes: HOMES }));
for (const [from, to] of [['data/airports.json'], ['data/ideas.json'], ['data/visited.json'], ['public/app.js'], ['public/style.css'], ['lib/trips.js'], ['phone/saved.js']].map(([f]) => [f, f.split('/').pop()])) copyFileSync(root + from, `${folder}/${to}`);
let html = readFileSync(`${root}public/index.html`, 'utf8');
const swap = (a, b) => { if (!html.includes(a)) throw new Error(`index.html changed: ${a}`); html = html.replace(a, b); };
swap('<title>Cheap weekend flights</title>', `<title>Cheap weekend flights</title>
<meta name="claude:search" content="A flight finder for cheap weekend trips. Choose airports, days and nights, and set how far apart two cities can be to fly into one and home from another. Lists trips by price, new countries first, with booking links. Blue road-sign style header with a search form. Similar to a fare finder or Skyscanner Everywhere search.">`);
swap('href="/style.css"', 'href="style.css"');
swap('<script src="/app.js" type="module"></script>', '<script src="saved.js" type="module"></script>');
swap('<header class="band">', '<div class="band saved"><p>Ryanair prices saved <span id="savedAt">…</span>. Check the price before you book.</p></div>\n<header class="band">');
swap('</head>', '<style>#currency,label[for=currency],.token,label:has(#fresh),#tips dt:last-of-type,#tips dd:last-of-type{display:none}</style>\n</head>');
writeFileSync(`${folder}/index.html`, html);
