// Planning and pairing trips. No network or file access, so the phone page runs it in the browser.
export let airports = {};
export let popular = [];   // places worth checking on airlines other than Ryanair
export const useAirports = (a, places = []) => { airports = a; popular = places; };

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
  const home = codes(q.home).length ? codes(q.home) : from;
  need(from.length, 'Choose at least one airport to fly from.');
  need(from.length <= 8 && home.length <= 8, 'Choose 8 home airports or fewer.');
  need([...from, ...home, ...to].every((c) => airports[c]), 'One of those airports is not in the list.');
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
    const backDays = (Array.isArray(q.backDays) ? q.backDays : []).map(Number);   // empty: any day
    const min = Number(q.minNights), max = Number(q.maxNights);
    need(days.length, 'Choose at least one day to leave on.');
    need(min >= 1 && max >= min && max <= 14, 'Nights must be between 1 and 14.');
    need(Date.parse(q.end) - Date.parse(q.start) <= 100 * DAY, 'Search 100 days or fewer at a time.');
    for (let d = q.start; d < q.end; d = addDays(d, 1)) {
      if (!days.includes(weekday(d))) continue;
      for (let n = min; n <= max; n++) {
        const back = addDays(d, n);
        if (back <= q.end && (!backDays.length || backDays.includes(weekday(back)))) dates.push({ out: d, back });
      }
    }
    need(dates.length, 'No trips fit between those dates. Change the days, the number of nights or the dates.');
  }
  dates = dates.map((d) => ({ ...d, nights: Math.round((Date.parse(d.back) - Date.parse(d.out)) / DAY) }));
  const maxKm = q.openJaw === false ? 0 : Math.min(400, Math.max(0, Number(q.maxKm) || 0));
  const time = (t) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : '00:00');
  return {
    from, home, to, dates, maxKm,
    currency: q.currency === 'EUR' ? 'EUR' : 'GBP',
    after: time(q.after), workAfter: time(q.workAfter), office: !!q.office, backAfter: time(q.backAfter),
    sameHome: !!q.sameHome && home === from, fresh: !!q.fresh,
  };
}

/** Earliest departure on a date: Monday to Thursday can have a later limit, for leaving after work. */
export const leaveAfter = (p, date) => ([1, 2, 3, 4].includes(weekday(date)) && p.workAfter > p.after ? p.workAfter : p.after);

/** With the office option on, Monday and Tuesday departures are from Birmingham, and every other day from the other airports chosen. */
export const canLeave = (p, home, date) => !p.office
  || ([1, 2].includes(weekday(date)) ? home === 'BHX' : home !== 'BHX' || p.from.every((h) => h === 'BHX'));

/** Airports you can fly home from after landing at `code`: itself plus those within maxKm by land. */
export const exits = (code, maxKm) => [code, ...Object.entries(airports[code]?.near || {})
  .filter(([, [direct]]) => direct <= maxKm).map(([c]) => c)];

// One place: the trip must touch it. Several: the trip must stay within them.
export const wanted = (to, a, b) => !to.length || (to.length === 1 ? a === to[0] || b === to[0] : to.includes(a) && to.includes(b));

/** Pairs flights out with flights home and returns the cheapest trip per pair of places. */
export function combine(p, outs, backs) {
  const best = new Map();
  const keep = (f, cheapest, after) => {
    if (f.dep.slice(11) < after) return;
    if (!airports[f.from] || !airports[f.to] || !(f.price > 0)) return;
    const k = `${f.from}>${f.to}>${f.dep.slice(0, 10)}`, old = cheapest.get(k);
    if (!old || f.price < old.price) cheapest.set(k, f);
  };
  const outBy = new Map(), backBy = new Map();
  outs.filter((f) => canLeave(p, f.from, f.dep.slice(0, 10))).forEach((f) => keep(f, outBy, leaveAfter(p, f.dep.slice(0, 10)))); backs.forEach((f) => keep(f, backBy, p.backAfter));
  const nightsFor = new Map();
  for (const d of p.dates) nightsFor.set(d.out, [...(nightsFor.get(d.out) || []), d]);

  for (const o of outBy.values()) {
    for (const b of exits(o.to, p.maxKm)) {
      if (p.from.includes(b) || p.home.includes(b) || !wanted(p.to, o.to, b)) continue;
      for (const { back, nights } of nightsFor.get(o.dep.slice(0, 10)) || []) {
        for (const home of p.sameHome ? [o.from] : p.home) {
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
