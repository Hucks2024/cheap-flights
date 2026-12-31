import { readFileSync } from 'node:fs';
import { ryanair, travelpayouts } from './providers.js';

export const airports = JSON.parse(readFileSync(new URL('../data/airports.json', import.meta.url)));
export const ideas = JSON.parse(readFileSync(new URL('../data/ideas.json', import.meta.url)));
export const visited = JSON.parse(readFileSync(new URL('../data/visited.json', import.meta.url)));

const DAY = 864e5;
export const addDays = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const weekday = (d) => new Date(d).getUTCDay();
const isDate = (d) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && addDays(d, 0) === d;

export class InputError extends Error {}

/** Checks the request and turns it into [{ out, back, nights }] plus settings. */
export function plan(q) {
  const need = (ok, msg) => { if (!ok) throw new InputError(msg); };
  const codes = (v) => [...new Set((Array.isArray(v) ? v : []).map((c) => String(c).toUpperCase()))];
  const from = codes(q.from), to = codes(q.to);
  need(from.length, 'Choose at least one airport to fly from.');
  need(from.length <= 8, 'Choose 8 departure airports or fewer.');
  need([...from, ...to].every((c) => airports[c]), 'One of those airports is not in the list.');
  need(isDate(q.start) && isDate(q.end), 'Enter both dates.');
  need(q.end > q.start, 'The second date must be after the first.');
  const today = new Date(Date.now() - DAY / 2).toISOString().slice(0, 10);   // lenient across time zones
  need(q.start >= today, 'The first date is in the past.');

  let dates = [];
  if (q.mode === 'exact') {
    const flex = q.flex ? 1 : 0;
    for (let a = -flex; a <= flex; a++) for (let b = -flex; b <= flex; b++) {
      const out = addDays(q.start, a), back = addDays(q.end, b);
      if (back > out && out >= today) dates.push({ out, back });
    }
  } else {
    const days = (Array.isArray(q.days) ? q.days : []).map(Number);
    const min = Number(q.minNights), max = Number(q.maxNights);
    need(days.length, 'Choose at least one day to leave on.');
    need(min >= 1 && max >= min && max <= 14, 'Nights must be between 1 and 14.');
    need(Date.parse(q.end) - Date.parse(q.start) <= 100 * DAY, 'Search 100 days or fewer at a time.');
    for (let d = q.start; d < q.end; d = addDays(d, 1)) {
      if (!days.includes(weekday(d))) continue;
      for (let n = min; n <= max; n++) if (addDays(d, n) <= q.end) dates.push({ out: d, back: addDays(d, n) });
    }
    need(dates.length, 'No trips fit between those dates. Widen the dates or change the days.');
  }
  dates = dates.map((d) => ({ ...d, nights: Math.round((Date.parse(d.back) - Date.parse(d.out)) / DAY) }));
  const maxKm = q.openJaw === false ? 0 : Math.min(400, Math.max(0, Number(q.maxKm) || 0));
  return {
    from, to, dates, maxKm,
    currency: q.currency === 'EUR' ? 'EUR' : 'GBP',
    after: /^([01]\d|2[0-3]):[0-5]\d$/.test(q.after) ? q.after : '00:00',
    sameHome: !!q.sameHome, fresh: !!q.fresh,
    token: typeof q.token === 'string' && /^[\w-]{10,100}$/.test(q.token.trim()) ? q.token.trim() : process.env.TRAVELPAYOUTS_TOKEN,
  };
}

/** Airports you can fly home from after landing at `code`: itself plus those within maxKm by land. */
export const exits = (code, maxKm) => [code, ...Object.entries(airports[code]?.near || {})
  .filter(([, [direct]]) => direct <= maxKm).map(([c]) => c)];

// One place: the trip must touch it. Several: the trip must stay within them.
const wanted = (to, a, b) => !to.length || (to.length === 1 ? a === to[0] || b === to[0] : to.includes(a) && to.includes(b));

/** Pairs flights out with flights home and returns the cheapest trip per pair of places. */
export function combine(p, outs, backs) {
  const best = new Map();
  const keep = (f, cheapest) => {
    if (!airports[f.from] || !airports[f.to] || !(f.price > 0)) return;
    const k = `${f.from}>${f.to}>${f.dep.slice(0, 10)}`, old = cheapest.get(k);
    if (!old || f.price < old.price) cheapest.set(k, f);
  };
  const outBy = new Map(), backBy = new Map();
  outs.forEach((f) => keep(f, outBy)); backs.forEach((f) => keep(f, backBy));
  const nightsFor = new Map();
  for (const d of p.dates) nightsFor.set(d.out, [...(nightsFor.get(d.out) || []), d]);

  for (const o of outBy.values()) {
    if (o.dep.slice(11) < p.after) continue;
    for (const b of exits(o.to, p.maxKm)) {
      if (p.from.includes(b) || !wanted(p.to, o.to, b)) continue;
      for (const { back, nights } of nightsFor.get(o.dep.slice(0, 10)) || []) {
        for (const home of p.sameHome ? [o.from] : p.from) {
          const i = backBy.get(`${b}>${home}>${back}`);
          if (!i) continue;
          const total = Math.round((o.price + i.price) * 100) / 100;
          const key = `${o.to}>${b}`;
          if (!best.has(key)) best.set(key, []);
          best.get(key).push({ out: o, back: i, nights, total });
        }
      }
    }
  }
  const trips = [...best.values()].map((list) => {
    list.sort((x, y) => x.total - y.total || x.out.dep.localeCompare(y.out.dep));
    const { to: a } = list[0].out, { from: b } = list[0].back;
    // One option per pair of dates, so "other dates" is not the same weekend repeated.
    const seen = new Set();
    const options = list.filter((t) => {
      const k = t.out.dep.slice(0, 10) + t.back.dep.slice(0, 10);
      return !seen.has(k) && seen.add(k);
    }).slice(0, 6);
    return { a, b, km: a === b ? null : airports[a].near[b], options, total: list[0].total };
  });
  return trips.sort((x, y) => x.total - y.total);
}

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
    const [outs, routes] = await Promise.all([
      run('ryanair', p.from.flatMap((h) => outDates.map((d) => () => ryanair.outbound(h, d, p.currency, p.after, opts)))),
      Promise.all(p.from.map((h) => ryanair.routes(h, opts).catch(() => []))),
    ]);
    // If the route list is unavailable, assume routes run both ways.
    const landings = new Set(outs.map((f) => f.to));
    const reachable = new Set([...landings].flatMap((a) => exits(a, p.maxKm).filter((b) => wanted(p.to, a, b))));
    const homeward = p.from.flatMap((h, n) => [...new Set([...routes[n], ...outs.filter((f) => f.from === h).map((f) => f.to)])]
      .filter((b) => reachable.has(b)).map((b) => [b, h]));
    const backs = await run('ryanair', homeward.flatMap(([b, h]) => months.map((m) => () => ryanair.month(b, h, m, p.currency, opts))));
    return [outs, backs];
  };
  const viaAviasales = async () => {
    if (!p.token) return [[], []];
    const day = (extra) => () => travelpayouts.day({ ...extra, currency: p.currency, token: p.token }, opts);
    return Promise.all([
      run('aviasales', p.from.flatMap((h) => outDates.map((date) => day({ origin: h, date })))),
      run('aviasales', p.from.flatMap((h) => backDates.map((date) => day({ destination: h, date })))),
    ]);
  };
  const [[ro, rb], [ao, ab]] = await Promise.all([viaRyanair(), viaAviasales()]);
  // Ryanair's own live price beats a cached copy of the same airline's fare.
  const others = (list) => list.filter((f) => !['FR', 'RK'].includes(f.airline));
  const trips = combine(p, [...ro, ...others(ao)], [...rb, ...others(ab)]);
  return { trips: trips.slice(0, 1500), found: trips.length, stats, currency: p.currency };
}
