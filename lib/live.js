// Live search. Uses only fetch, so it runs in Node and inside the iPhone app.
import { cityCode, googleFlights, ryanair, travelpayouts } from './providers.js';
import { airports, canLeave, combine, exits, InputError, leaveAfter, plan as planTrips, popular, wanted } from './trips.js';

export const plan = (q) => ({
  ...planTrips(q),
  token: typeof q.token === 'string' && /^[\w-]{10,100}$/.test(q.token.trim()) ? q.token.trim() : globalThis.process?.env?.TRAVELPAYOUTS_TOKEN,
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
    if (p.token) for (const a of [...popular, ...p.to]) landings.add(a);   // another airline may fly out there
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
  const viaAviasales = async (ryanairBacks) => {
    if (!p.token) return [[], []];
    const month = (from, to, m) => () => travelpayouts.month(from, to, m, p.currency, p.token, opts);
    const cities = (list) => [...new Set(list.map(cityCode))];
    const places = [...new Set([...popular, ...p.to])].filter((c) => !p.from.includes(c) && !p.home.includes(c));
    const usable = places.filter((a) => exits(a, p.maxKm).some((b) => wanted(p.to, a, b) || wanted(p.to, b, a)));
    const back = (await run('aviasales', usable.flatMap((b) => cities(p.home).flatMap((h) => months.map((m) => month(b, h, m))))))
      .filter((f) => p.home.includes(f.to) && backDates.includes(f.dep.slice(0, 10)));
    // Only look for flights out to places there is a way home from.
    const homeFrom = new Set([...ryanairBacks, ...back].filter((f) => backDates.includes(f.dep.slice(0, 10))).map((f) => f.from));
    const outMonths = [...new Set(outDates.map((d) => d.slice(0, 7)))];
    const out = (await run('aviasales', usable.filter((a) => exits(a, p.maxKm).some((b) => homeFrom.has(b) && wanted(p.to, a, b)))
      .flatMap((a) => cities(p.from).flatMap((h) => outMonths.map((m) => month(h, a, m))))))
      .filter((f) => p.from.includes(f.from) && outDates.includes(f.dep.slice(0, 10)));
    return [out, back];
  };
  const [ro, rb] = await viaRyanair();
  const [ao, ab] = await viaAviasales(rb);
  // Ryanair's own live price beats a cached copy of the same airline's fare.
  const others = (list) => list.filter((f) => !['FR', 'RK'].includes(f.airline));
  const trips = combine(p, [...ro, ...others(ao)], [...rb, ...others(ab)]);
  return { trips: trips.slice(0, 1500), found: trips.length, stats, currency: p.currency };
}

/** Today's price on every airline for one trip: out to a, home from b, keeping to the same day and time rules as the search. */
export async function check(q, signal) {
  const p = planTrips(q.query || {});
  const key = [q.query?.serp, globalThis.process?.env?.SERPAPI_KEY].map((k) => String(k || '').trim()).find((k) => /^[\w-]{20,100}$/.test(k));
  if (!key) throw new InputError('Add your SerpApi key under “Prices from other airlines” to check live prices.');
  if (![q.a, q.b].every((c) => Object.hasOwn(airports, c)) || ![q.out, q.back].every((d) => /^\d{4}-\d\d-\d\d$/.test(d))) throw new InputError('That trip could not be read.');
  const from = p.from.filter((h) => canLeave(p, h, q.out));
  try {
    const [outs, backs] = await Promise.all([
      googleFlights.day(from, [q.a], q.out, p.currency, key, { signal }),
      googleFlights.day([q.b], p.home, q.back, p.currency, key, { signal }),
    ]);
    const cheapest = (list) => list.sort((x, y) => x.price - y.price);
    const out = cheapest(outs.filter((f) => from.includes(f.from) && f.dep.slice(11) >= leaveAfter(p, q.out)));
    const back = cheapest(backs.filter((f) => p.home.includes(f.to) && f.dep.slice(11) >= p.backAfter));
    const pairs = p.sameHome ? out.flatMap((o) => back.filter((b) => b.to === o.from).map((b) => [o, b])) : out[0] && back[0] ? [[out[0], back[0]]] : [];
    const best = pairs.sort((x, y) => x[0].price + x[1].price - y[0].price - y[1].price)[0];
    return { out: best?.[0] || out[0] || null, back: best?.[1] || back[0] || null, total: best ? best[0].price + best[1].price : null, left: await googleFlights.left(key, { signal }) };
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw new InputError('SerpApi did not accept that key. Copy it again under “Prices from other airlines”.');
    if (e.status === 429) throw new InputError('Your SerpApi searches have run out for now. The free plan allows 50 an hour and 250 a month.');
    if (e.name === 'TimeoutError') throw new InputError('Google Flights took too long to answer. Try again.');
    throw e;
  }
}
