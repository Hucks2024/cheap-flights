// Optional password for hosted copies. Set APP_PASSWORD to turn it on.
import { createHmac, timingSafeEqual } from 'node:crypto';

const YEAR = 365 * 864e5;
const sign = (password, text) => createHmac('sha256', password).update(text).digest('hex');
const same = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
let wrong = [];   // times of recent wrong passwords, from anyone

export function signedIn(req, password) {
  if (!password) return true;
  const [, until, mark] = (req.headers.cookie || '').match(/(?:^|;\s*)trips=(\d+)\.([0-9a-f]{64})(?:;|$)/) || [];
  return !!until && Number(until) > Date.now() && same(mark, sign(password, `trips ${until}`));
}

/** Returns a cookie for the right password, otherwise null; "wait" after too many wrong tries. */
export function signIn(attempt, password, secure) {
  wrong = wrong.filter((t) => Date.now() - t < 10 * 60e3);
  if (wrong.length >= 20) return 'wait';
  if (!same(sign(password, `try ${attempt}`), sign(password, `try ${password}`))) { wrong.push(Date.now()); return null; }
  const until = Date.now() + YEAR;
  return `trips=${until}.${sign(password, `trips ${until}`)}; Path=/; Max-Age=${YEAR / 1000}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export const loginPage = (message = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Cheap weekend flights</title><link rel="stylesheet" href="/style.css"></head>
<body><header class="band" style="min-height:100vh"><h1>Cheap weekend flights</h1>
<form method="post" action="/login" style="max-width:420px;grid-template-columns:minmax(0,1fr)">
<div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus></div>
${message ? `<p class="error" role="alert">${message}</p>` : ''}<button id="go">Open</button></form></header></body></html>`;
