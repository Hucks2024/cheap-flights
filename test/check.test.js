import test from 'node:test';
import assert from 'node:assert/strict';
import { fake } from './fake.js';
const api = await fake();
process.env.SERPAPI_BASE = api.url; delete process.env.SERPAPI_KEY;
const { check } = await import('../lib/search.js');
test.after(() => api.server.close());
const year = new Date().getUTCFullYear() + 1;
const on = (weekday) => { const d = new Date(Date.UTC(year, 1, 8)); while (d.getUTCDay() !== weekday) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const next = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const ask = (out, more = {}, serp = 'k'.repeat(64)) => check({ a: 'KRK', b: 'KTW', out, back: next(out, 3), ...more,
  query: { from: ['STN', 'BHX'], home: ['BHX'], mode: 'weekends', start: `${year}-02-01`, end: `${year}-03-31`, days: [2, 4, 5], backDays: [0], minNights: 2, maxNights: 5, workAfter: '19:00', backAfter: '12:00', office: true, serp, ...more.query } });

test('live check takes the cheapest direct flight on any airline at a time that suits', async () => {
  const r = await ask(on(4));
  assert.equal(r.total, 60); assert.equal(r.out.airline, 'easyJet'); assert.equal(r.out.from, 'STN'); assert.equal(r.back.to, 'BHX'); assert.equal(r.left, 248);
  assert.equal(api.seen.filter((u) => u.startsWith('/search.json')).length, 2, 'two searches used');
});
test('early flights count when there is no work that day', async () => {
  const r = await ask(on(5));
  assert.equal(r.out.price, 5); assert.match(r.out.dep, /T06:30$/); assert.equal(r.back.price, 30);
});
test('on a Tuesday only Birmingham is checked for the way out', async () => {
  assert.equal((await ask(on(2))).out.from, 'BHX');
});
test('no flights is an answer, not an error', async () => {
  const r = await ask(on(4), { a: 'TIA', b: 'TIA' });
  assert.equal(r.out, null); assert.equal(r.total, null); assert.equal(r.back.price, 30);
});
test('key problems are explained, and nothing is retried', async () => {
  await assert.rejects(ask(on(4), {}, ''), /Add your SerpApi key/);
  await assert.rejects(ask(on(4), {}, 'bad'.repeat(20)), /did not accept that key/);
  const before = api.seen.length;
  await assert.rejects(ask(on(4), {}, 'used'.repeat(16)), /run out/);
  await new Promise((r) => setTimeout(r, 1200));   // long enough for a retry to show up
  assert.equal(api.seen.length - before, 2);
  await assert.rejects(ask(on(4), { a: 'constructor' }), /could not be read/);
});
