import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
process.env.APP_PASSWORD = 'right horse';
process.env.PORT = '0';
const { server } = await import('../server.js');
if (!server.listening) await new Promise((r) => server.once('listening', r));
after(() => server.close());
const url = `http://127.0.0.1:${server.address().port}`;
const login = (password) => fetch(`${url}/login`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password }) });

test('nothing useful is served without the password', async () => {
  assert.match(await (await fetch(url)).text(), /name="password"/);
  for (const p of ['/app.js', '/api/places']) assert.equal((await fetch(url + p)).status, 401);
  assert.equal((await fetch(`${url}/api/search`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(`${url}/api/places`, { headers: { cookie: `trips=99999999999999.${'0'.repeat(64)}` } })).status, 401);
  assert.equal((await fetch(`${url}/health`)).status, 200);
});
test('the right password opens the app; repeated wrong ones are blocked', async () => {
  const ok = await login('right horse');
  assert.equal(ok.status, 303);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${url}/api/places`, { headers: { cookie } })).status, 200);
  assert.equal((await login('wrong')).status, 401);
  for (let i = 0; i < 20; i++) await login('wrong');
  assert.equal((await login('right horse')).status, 429);
  assert.equal((await fetch(`${url}/api/places`, { headers: { cookie } })).status, 200);
});
test('refuses to start on a public address without a password', () => {
  const r = spawnSync(process.execPath, ['server.js'], { env: { ...process.env, HOST: '0.0.0.0', APP_PASSWORD: '' }, timeout: 5000 });
  assert.equal(r.status, 1);
});
