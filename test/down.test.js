import test from 'node:test';
import assert from 'node:assert/strict';
import { fake } from './fake.js';
test('a blocked fare site is reported, not shown as "no flights"', async () => {
  const api = await fake({ down: true });
  process.env.RYANAIR_BASE = api.url;
  const { plan, search } = await import('../lib/search.js');
  const year = new Date().getUTCFullYear() + 1;
  const r = await search(plan({ from: ['STN'], mode: 'exact', start: `${year}-02-05`, end: `${year}-02-07`, maxKm: 200 }));
  assert.equal(r.trips.length, 0); assert.equal(r.stats.ryanair.ok, 0); assert.match(r.stats.ryanair.error, /403/);
  api.server.close();
});
