import { readFileSync } from 'node:fs';
import { ryanair, travelpayouts } from './providers.js';
import { airports, canLeave, combine, exits, leaveAfter, plan as planTrips, useAirports, wanted } from './trips.js';
export { addDays, airports, combine, exits, InputError } from './trips.js';

useAirports(JSON.parse(readFileSync(new URL('../data/airports.json', import.meta.url))));
export const ideas = JSON.parse(readFileSync(new URL('../data/ideas.json', import.meta.url)));
export const visited = JSON.parse(readFileSync(new URL('../data/visited.json', import.meta.url)));

export const plan = (q) => ({
  ...planTrips(q),
  token: typeof q.token === 'string' && /^[\w-]{10,100}$/.test(q.token.trim()) ? q.token.trim() : process.env.TRAVELPAYOUTS_TOKEN,
});

export async function search(p, onProgress = () => {}, signal) {
  const opts = { fresh: p.fresh, signal };
  const outDates = [...new Set(p.dates.map((d) => d.out))], backDates = [...new Set(p.dates.map((d) => d.back))];
  const months = [...new Set(backDates.map((d) => d.slice(0, 7)))];
  const stats = { ryanair: { ok: 0, failed: 0, error: null }, aviasales: { ok: 0, failed: 0, error: null, enabled: !!p.token } };
  let done = 0, total = 0;
  const run = (source, jobs) => {
    total += jobs.length;
    return Promise.all(jobs.map(async (job) => {
      try { const r = await job(); stats[source].ok++; return r; }
      catch (e) {
        if (signal?.aborted) throw e;
        stats[source].failed++;
        stats[source].error ||= e.cause?.code || e.message;
        return [];
      } finally { onProgress(++done, total); }
    })).then((r) => r.flat());
  };

  const viaRyanair = async () => {
    // null: the route list could not be read. An empty list means Ryanair does not fly there.
    const routes = new Map(await Promise.all([...new Set([...p.from, ...p.home])]
      .map(async (h) => [h, await ryanair.routes(h, opts).catch((e) => (e.status === 404 ? [] : null))])));
    const outs = await run('ryanair', p.from.filter((h) => routes.get(h)?.length !== 0)
      .flatMap((h) => outDates.filter((d) => canLeave(p, h, d)).map((d) => () => ryanair.outbound(h, d, p.currency, leaveAfter(p, d), opts))));
    const landings = new Set(outs.map((f) => f.to));
    const reachable = new Set([...landings].flatMap((a) => exits(a, p.maxKm).filter((b) => wanted(p.to, a, b))));
    const homeward = p.home.flatMap((h) => (routes.get(h) || [...reachable])
      .filter((b) => reachable.has(b)).map((b) => [b, h]));
    const backs = await run('ryanair', homeward.flatMap(([b, h]) => months.map((m) => () => ryanair.month(b, h, m, p.currency, opts))));
    // The month view only lists each day's cheapest flight. Where that one leaves too early, ask for a later one.
    const early = new Set(backs.filter((f) => f.dep.slice(11) < p.backAfter && backDates.includes(f.dep.slice(0, 10)))
      .map((f) => `${f.from} ${f.dep.slice(0, 10)}`));
    const later = await run('ryanair', [...early].map((k) => k.split(' ')).map(([b, d]) => () => ryanair.outbound(b, d, p.currency, p.backAfter, opts)));
    return [outs, [...backs, ...later.filter((f) => p.home.includes(f.to))]];
  };
  const viaAviasales = async () => {
    if (!p.token) return [[], []];
    const day = (extra) => () => travelpayouts.day({ ...extra, currency: p.currency, token: p.token }, opts);
    return Promise.all([
      run('aviasales', p.from.flatMap((h) => outDates.filter((d) => canLeave(p, h, d)).map((date) => day({ origin: h, date })))),
      run('aviasales', p.home.flatMap((h) => backDates.map((date) => day({ destination: h, date })))),
    ]);
  };
  const [[ro, rb], [ao, ab]] = await Promise.all([viaRyanair(), viaAviasales()]);
  // Ryanair's own live price beats a cached copy of the same airline's fare.
  const others = (list) => list.filter((f) => !['FR', 'RK'].includes(f.airline));
  const trips = combine(p, [...ro, ...others(ao)], [...rb, ...others(ab)]);
  return { trips: trips.slice(0, 1500), found: trips.length, stats, currency: p.currency };
}
