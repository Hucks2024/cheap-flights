// Lets the normal page run from saved fares: answers its /api requests here instead of on a server.
import { combine, InputError, plan, useAirports } from './trips.js';

const load = async (f) => { const r = await fetch(f); if (!r.ok) throw new Error(`${f} did not load`); return r.json(); };
const [airports, ideas, visited, info, rows] = await Promise.all(['airports.json', 'ideas.json', 'visited.json', 'info.json', 'fares.json'].map(load));
useAirports(airports);
const fares = rows.map(([from, to, dep, arr, price]) => ({ from, to, dep, arr, price, airline: 'Ryanair', flight: '', source: 'ryanair' }));
const when = new Date(info.at).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
document.getElementById('savedAt').textContent = when;

function search(q) {
  const p = plan({ ...q, currency: 'GBP' });
  const other = [...p.from, ...p.home].find((c) => !info.homes.includes(c));
  if (other) throw new InputError(`This page has fares for London and Birmingham only. Remove ${airports[other].city}.`);
  if (p.dates.some((d) => d.out < info.start || d.back > info.end)) throw new InputError('This page has fares for February and March 2027 only. Change the dates.');
  const trips = combine(p, fares, fares);
  return { trips: trips.slice(0, 1500), found: trips.length, currency: 'GBP',
    stats: { ryanair: { ok: 1, failed: 0 }, aviasales: { ok: 0, failed: 0, enabled: false } } };
}
const real = window.fetch.bind(window);
window.fetch = async (url, o) => {
  if (url === '/api/places') return Response.json({
    airports, visited, places: ideas.places,
    routes: ideas.routes.map(([a, b, title, text]) => ({ a, b, title, text, km: airports[a].near[b] })),
  });
  if (url === '/api/search') {
    try { return new Response(JSON.stringify({ result: search(JSON.parse(o.body)) }) + '\n'); }
    catch (e) { if (e instanceof InputError) return Response.json({ error: e.message }, { status: 400 }); throw e; }
  }
  return real(url, o);
};
document.body.classList.add('saved');
await import('./app.js');
for (const b of document.querySelectorAll('#quick button')) b.hidden = b.textContent !== 'All London';
for (const id of ['start', 'end']) Object.assign(document.getElementById(id), { min: info.start, max: info.end });
