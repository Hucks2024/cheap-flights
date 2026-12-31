import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { fake } from './fake.js';

const api = await fake();
process.env.RYANAIR_BASE = process.env.TRAVELPAYOUTS_BASE = api.url;
process.env.PORT = '0';
delete process.env.TRAVELPAYOUTS_TOKEN;
const { plan, search, exits, combine, addDays, airports } = await import('../lib/search.js');
const { server } = await import('../server.js');
after(() => { api.server.close(); server.close(); });

const year = new Date().getUTCFullYear() + 1;
const ask = (o = {}) => ({ from: ['STN'], to: [], mode: 'weekends', start: `${year}-02-01`, end: `${year}-02-28`, days: [5], minNights: 2, maxNights: 3, maxKm: 200, ...o });

test('plans only the chosen weekdays and nights, inside the window', () => {
  const { dates } = plan(ask());
  assert.ok(dates.length);
  for (const d of dates) {
    assert.equal(new Date(d.out).getUTCDay(), 5);
    assert.ok([2, 3].includes(d.nights) && d.back <= `${year}-02-28` && addDays(d.out, d.nights) === d.back);
  }
});
test('exact dates, with and without a day either side', () => {
  const q = ask({ mode: 'exact', start: `${year}-02-05`, end: `${year}-02-08` });
  assert.deepEqual(plan(q).dates, [{ out: `${year}-02-05`, back: `${year}-02-08`, nights: 3 }]);
  assert.equal(plan({ ...q, flex: true }).dates.length, 9);
});
test('rejects bad input', () => {
  for (const o of [{ from: [] }, { from: ['ZZZ'] }, { start: 'x' }, { start: `${year}-02-30` }, { end: `${year}-01-01` }, { start: '2020-01-01' }, { days: [] }, { minNights: 'a' }])
    assert.throws(() => plan(ask(o)), { name: 'Error' }, JSON.stringify(o));
});
test('exits respect the range and never cross the sea', () => {
  assert.ok(exits('OPO', 200).includes('SCQ'));
  assert.ok(!exits('OPO', 150).includes('SCQ'));
  assert.deepEqual(exits('OPO', 0), ['OPO']);
  assert.ok(!exits('BRI', 400).includes('TIA') && !exits('BCN', 400).includes('PMI'));
  for (const [c, a] of Object.entries(airports)) for (const b in a.near) assert.ok(airports[b].near[c], `${c}-${b} is one-way`);
});
test('finds a cheaper home airport that has no outbound flight', async () => {
  const r = await search(plan(ask()));
  const t = r.trips.find((x) => x.a === 'OPO' && x.b === 'SCQ');
  assert.ok(t && t.total === t.options[0].out.price + t.options[0].back.price);
  assert.ok(!r.trips.some((x) => x.a === 'BRI' && x.b === 'TIA'));
  assert.deepEqual(r.trips.map((x) => x.total), r.trips.map((x) => x.total).sort((a, b) => a - b));
  for (const x of r.trips) for (const o of x.options) assert.equal(addDays(o.out.dep.slice(0, 10), o.nights), o.back.dep.slice(0, 10));
  assert.equal(r.stats.ryanair.failed, 0);
});
test('destination filter: one place must be touched, two must both be used', async () => {
  const one = await search(plan(ask({ to: ['SCQ'] })));
  assert.ok(one.trips.length && one.trips.every((t) => t.a === 'SCQ' || t.b === 'SCQ'));
  const two = await search(plan(ask({ to: ['OPO', 'SCQ'] })));
  assert.ok(two.trips.every((t) => ['OPO', 'SCQ'].includes(t.a) && ['OPO', 'SCQ'].includes(t.b)));
});
test('switching off a different city home gives plain returns', async () => {
  const r = await search(plan(ask({ openJaw: false })));
  assert.ok(r.trips.length && r.trips.every((t) => t.a === t.b));
});
test('flies home to a different airport, on the chosen day', async () => {
  const p = plan(ask({ days: [4, 5], backDays: [0], home: ['BHX'] }));
  assert.ok(p.dates.length && p.dates.every((d) => new Date(d.back).getUTCDay() === 0));
  const r = await search(p);
  assert.ok(r.trips.length);
  for (const t of r.trips) for (const o of t.options) assert.deepEqual([o.out.from, o.back.to], ['STN', 'BHX']);
});
test('when the cheapest flight home is too early, a later one is used', async () => {
  const r = await search(plan(ask({ backAfter: '19:00' })));
  assert.ok(r.trips.length);
  for (const t of r.trips) for (const o of t.options) { assert.equal(o.back.dep.slice(11), '21:00'); assert.equal(o.back.price, 50); }
});
test('an after-work limit applies Monday to Thursday only', () => {
  const p = plan(ask({ days: [4, 5], backDays: [0], workAfter: '19:00' }));
  const f = (from, to, d, t) => ({ from, to, dep: `${d}T${t}`, price: 9, airline: 'X' });
  const thu = p.dates.find((d) => d.nights === 3), fri = p.dates.find((d) => d.nights === 2);
  const trips = (d, t) => combine(p, [f('STN', 'OPO', d.out, t)], [f('OPO', 'STN', d.back, '18:00')]).length;
  assert.deepEqual([trips(thu, '13:00'), trips(thu, '19:30'), trips(fri, '06:00')], [0, 1, 1]);
});
test('office option: Monday and Tuesday from Birmingham, other days never from there', async () => {
  const r = await search(plan(ask({ from: ['STN', 'BHX'], home: ['BHX'], days: [2, 3], backDays: [0], minNights: 4, maxNights: 5, office: true })));
  const outs = r.trips.flatMap((t) => t.options.map((o) => o.out));
  const tue = outs.filter((f) => new Date(f.dep.slice(0, 10)).getUTCDay() === 2);
  assert.ok(tue.length && tue.every((f) => f.from === 'BHX'));
  const wed = outs.filter((f) => new Date(f.dep.slice(0, 10)).getUTCDay() === 3);
  assert.ok(wed.length && wed.every((f) => f.from === 'STN'));
  const only = await search(plan(ask({ from: ['BHX'], home: ['BHX'], days: [3], backDays: [0], minNights: 4, maxNights: 4, office: true })));
  assert.ok(only.trips.length, 'choosing only Birmingham still works on other days');
});
test('same home airport option', () => {
  const p = plan(ask({ from: ['STN', 'LTN'], sameHome: true })), { out, back } = p.dates[0];
  const f = (from, to, d) => ({ from, to, dep: `${d}T10:00`, price: 9, airline: 'X' });
  assert.equal(combine(p, [f('STN', 'OPO', out)], [f('OPO', 'LTN', back)]).length, 0);
  assert.equal(combine({ ...p, sameHome: false }, [f('STN', 'OPO', out)], [f('OPO', 'LTN', back)]).length, 1);
});
test('other airlines are added with a token, but not old copies of Ryanair fares', async () => {
  const r = await search(plan(ask({ token: 'abcdefghijkl' })));
  assert.equal(r.trips[0].total, 11);
  assert.equal(r.trips[0].options[0].out.airline, 'U2');
  assert.equal(r.trips.find((t) => t.a === 'KRK').options[0].out.price, 20);
});
test('web server: page, bad input, and a streamed search', async () => {
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(url)).status, 200);
  assert.equal((await fetch(`${url}/../server.js`)).status, 404);
  const post = (b) => fetch(`${url}/api/search`, { method: 'POST', body: b });
  assert.equal((await post('nope')).status, 400);
  assert.match((await (await post('{}')).json()).error, /airport/);
  const lines = (await (await post(JSON.stringify(ask()))).text()).trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(lines[0].total && lines.at(-1).result.trips.length);
});
