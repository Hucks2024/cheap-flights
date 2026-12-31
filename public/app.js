const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const { airports, places, routes, visited } = await (await fetch('/api/places')).json();
const city = (c) => airports[c]?.city || c;
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const local = (s) => new Date(s.length === 10 ? `${s}T12:00` : s);
const day = (s) => local(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const GROUPS = {
  'All London': ['STN', 'LTN', 'LGW', 'LHR', 'LCY', 'SEN'], 'North England': ['MAN', 'LPL', 'LBA', 'NCL'],
  Midlands: ['BHX', 'EMA'], Scotland: ['EDI', 'GLA', 'PIK'], Ireland: ['DUB', 'ORK', 'SNN'],
};

// ---- remembered settings; dates default to the next February and March
const now = new Date();
const year = now.getMonth() > 2 ? now.getFullYear() + 1 : now.getFullYear();
const first = new Date(year, 1, 1);
const base = {
  from: ['STN', 'LTN', 'LGW', 'LHR', 'LCY', 'SEN', 'BHX'], home: ['BHX'], to: [], mode: 'weekends', start: iso(first > now ? first : now), end: iso(new Date(year, 2, 31)), days: [3, 4, 5], office: true, backDays: [0], backAfter: '12:00', workAfter: '19:00',
  minNights: 2, maxNights: 5, maxKm: 200, openJaw: true, after: '00:00', currency: 'GBP', sameHome: false, flex: false, token: '', serp: '', rules: 2, been: visited, order: 'new',
};
let s = { ...base };
try {
  const old = JSON.parse(localStorage.getItem('trip-search-2') || localStorage.getItem('trip-search') || '{}');   // earlier version: keep only the countries and key
  const kept = JSON.parse(localStorage.getItem('trip-search-3') || '{}');
  if (kept.days && !kept.rules) kept.days = kept.days.filter((d) => d !== 2);   // Tuesdays were on by default before; drop them once
  if (kept.days && !kept.days.length) delete kept.days;
  s = { ...base, been: old.been || visited, token: old.token || '', ...kept, rules: 2 };
} catch { /* start fresh */ }
if (s.start < iso(now) || s.end <= s.start) { s.start = base.start; s.end = base.end; }
s.from = s.from.filter((c) => airports[c]); s.to = s.to.filter((c) => airports[c]); s.home = s.home.filter((c) => airports[c]);
const save = () => { try { localStorage.setItem('trip-search-3', JSON.stringify(s)); } catch { /* private window */ } };
save();

// ---- airport pickers
function picker(id, key) {
  const input = $(id), list = $(`${id}List`), chips = $(`${id}Chips`);
  let hits = [], at = 0;
  const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const draw = () => {
    chips.innerHTML = s[key].map((c) => `<button type="button" class="chip" data-c="${c}" aria-label="Remove ${esc(city(c))}">${esc(city(c))}</button>`).join('');
    input.placeholder = s[key].length ? 'Add another' : key === 'to' ? 'Anywhere' : key === 'home' ? 'Same as fly from' : 'City or airport';
  };
  const menu = () => {
    const q = plain(input.value.trim());
    hits = q ? Object.keys(airports).filter((c) => !s[key].includes(c)).map((c) => {
      const a = airports[c], name = plain(a.city);
      return [c, c.toLowerCase() === q ? 0 : name.startsWith(q) ? 1 : name.includes(q) ? 2 : plain(a.name).includes(q) ? 3 : 9];
    }).filter((h) => h[1] < 9).sort((x, y) => x[1] - y[1] || city(x[0]).localeCompare(city(y[0]))).slice(0, 8).map((h) => h[0]) : [];
    at = Math.min(at, Math.max(0, hits.length - 1));
    list.innerHTML = hits.map((c, i) => `<li role="option" id="${id}-${c}" data-c="${c}" aria-selected="${i === at}">${esc(city(c))} <small>${c}, ${esc(airports[c].name)}</small></li>`).join('')
      || (q ? '<li>No airport found</li>' : '');
    list.hidden = !q; input.setAttribute('aria-expanded', String(!!q));
    if (hits[at]) input.setAttribute('aria-activedescendant', `${id}-${hits[at]}`); else input.removeAttribute('aria-activedescendant');
  };
  const add = (c) => { if (c && !s[key].includes(c)) s[key].push(c); input.value = ''; menu(); draw(); save(); drawIdeas(); describe(); };
  input.oninput = () => { at = 0; menu(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)); menu(); }
    else if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); add(hits[at]); }
    else if (e.key === 'Escape') { input.value = ''; menu(); }
    else if (e.key === 'Backspace' && !input.value) { s[key].pop(); draw(); save(); describe(); }
  };
  input.onblur = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); };
  list.onpointerdown = (e) => { e.preventDefault(); add(e.target.closest('li')?.dataset.c); };
  chips.onclick = (e) => { const c = e.target.dataset.c; if (c) { s[key] = s[key].filter((x) => x !== c); draw(); save(); drawIdeas(); describe(); input.focus(); } };
  draw();
  return draw;
}
const drawFrom = picker('from', 'from'), drawTo = picker('to', 'to'), drawHome = picker('home', 'home');
$('quick').innerHTML = Object.keys(GROUPS).map((g) => `<button type="button">${g}</button>`).join('');
$('quick').onclick = (e) => { const g = GROUPS[e.target.textContent]; if (g) { s.from = g.filter((c) => airports[c]); drawFrom(); save(); drawIdeas(); describe(); } };

const HOMES = { Birmingham: () => ['BHX'], 'Birmingham or London': () => ['BHX', ...GROUPS['All London']], 'Same as fly from': () => [] };
$('homeQuick').innerHTML = Object.keys(HOMES).map((g) => `<button type="button">${g}</button>`).join('');
$('homeQuick').onclick = (e) => { const g = HOMES[e.target.textContent]; if (g) { s.home = g(); drawHome(); save(); describe(); } };

// ---- countries already visited
const names = new Intl.DisplayNames('en', { type: 'region' });
const country = (c) => names.of(c);
const allCountries = [...new Set([...Object.values(airports).map((a) => a.country), ...visited])].sort((a, b) => country(a).localeCompare(country(b)));
/** Countries on this trip that would be a first visit. */
const newOn = (a, b) => [...new Set([airports[a].country, airports[b].country])]
  .filter((c) => !s.been.includes(c) && ![...s.from, ...s.home].some((h) => airports[h].country === c));
function drawBeen() {
  $('beenCount').textContent = s.been.length;
  $('been').innerHTML = [...s.been].sort((a, b) => country(a).localeCompare(country(b)))
    .map((c) => `<button type="button" class="chip" data-c="${c}" aria-label="Remove ${esc(country(c))}">${esc(country(c))}</button>`).join('');
  $('addBeen').innerHTML = '<option value="">Choose…</option>' + allCountries.filter((c) => !s.been.includes(c)).map((c) => `<option value="${c}">${esc(country(c))}</option>`).join('');
}
const beenChanged = () => { save(); drawBeen(); drawIdeas(); if (result && !running) draw(); };
$('been').onclick = (e) => { const c = e.target.dataset.c; if (c) { s.been = s.been.filter((x) => x !== c); beenChanged(); } };
$('addBeen').onchange = (e) => { if (e.target.value) { s.been = [...s.been, e.target.value]; beenChanged(); } };

// ---- other fields
$('days').innerHTML = $('backDays').innerHTML = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']]
  .map(([n, t]) => `<button type="button" data-d="${n}">${t}</button>`).join('');
$('minNights').innerHTML = $('maxNights').innerHTML = Array.from({ length: 10 }, (_, i) => `<option>${i + 1}</option>`).join('');
for (const id of ['start', 'end', 'after', 'backAfter', 'workAfter', 'currency', 'minNights', 'maxNights', 'token', 'serp', 'maxKm']) {
  $(id).value = s[id];
  $(id).addEventListener('input', () => {
    s[id] = ['minNights', 'maxNights', 'maxKm'].includes(id) ? Number($(id).value) : $(id).value;
    if (id === 'minNights' && s.maxNights < s.minNights) s.maxNights = s.minNights;
    if (id === 'maxNights' && s.minNights > s.maxNights) s.minNights = s.maxNights;
    show(); save();
  });
}
for (const id of ['openJaw', 'sameHome', 'flex', 'office']) {
  $(id).checked = s[id]; $(id).onchange = () => { s[id] = $(id).checked; show(); save(); };
}
for (const id of ['days', 'backDays']) $(id).onclick = (e) => {
  const d = e.target.dataset.d; if (d === undefined) return;
  s[id] = s[id].includes(+d) ? s[id].filter((x) => x !== +d) : [...s[id], +d]; show(); save();
};
document.querySelectorAll('[name=mode]').forEach((r) => {
  r.checked = r.value === s.mode; r.onchange = () => { s.mode = r.value; show(); save(); };
});
function show() {
  const exact = s.mode === 'exact';
  document.querySelectorAll('.weekends').forEach((e) => { e.hidden = exact; });
  document.querySelectorAll('.exact').forEach((e) => { e.hidden = !exact; });
  $('startLabel').textContent = exact ? 'Fly out' : 'Earliest'; $('endLabel').textContent = exact ? 'Fly back' : 'Latest';
  $('minNights').value = s.minNights; $('maxNights').value = s.maxNights;
  for (const id of ['days', 'backDays']) for (const b of $(id).children) b.setAttribute('aria-pressed', String(s[id].includes(+b.dataset.d)));
  $('kmOut').textContent = `${s.maxKm} km`; $('maxKm').disabled = !s.openJaw;
  document.querySelector('.range').classList.toggle('off', !s.openJaw);
  describe();
  $('keyState').textContent = s.serp.trim() && s.token.trim() ? 'on' : s.serp.trim() ? 'live checks on' : s.token.trim() ? 'in the list, live checks off' : 'off, tap to set up';
  $('kmHint').textContent = s.openJaw
    ? `Straight line between the two airports. The furthest is roughly ${ride(s.maxKm * 1.25)} by bus; allow longer to hitchhike.`
    : 'Only showing trips that fly in and out of the same airport.';
}
/** The usual rules as one plain sentence. */
function describe() {
  const list = (a) => new Intl.ListFormat('en-GB').format(a);
  const spots = (codes) => { const all = GROUPS['All London'], whole = all.every((c) => codes.includes(c)); return list([...(whole ? ['London'] : []), ...codes.filter((c) => !whole || !all.includes(c)).map(city)]); };
  const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], order = (d) => [...d].sort((x, y) => (x || 7) - (y || 7)).map((d) => NAMES[d]);
  const others = s.from.filter((c) => c !== 'BHX'), split = s.office && others.length && s.from.includes('BHX');
  const early = s.days.filter((d) => d === 1 || d === 2), rest = s.days.filter((d) => d !== 1 && d !== 2);
  const home = spots(s.home.length ? s.home : s.from) || '(choose an airport)';
  let out;
  if (!s.from.length) out = 'Choose where you fly from';
  else if (s.mode === 'exact') out = `From ${split ? `${spots(others)}, or Birmingham on a Mon or Tue` : spots(s.from)}`;
  else if (split) out = `From ${[rest.length && `${spots(others)} on ${list(order(rest))}`, early.length && `Birmingham on ${list(order(early))}`].filter(Boolean).join(', or ')}`;
  else out = `From ${spots(s.from)} on ${list(order(s.days))}`;
  $('plan').textContent = `${out}. Home to ${home}${s.mode === 'exact' ? '' : ` on ${list(order(s.backDays))}, ${s.minNights === s.maxNights ? s.minNights : `${s.minNights} to ${s.maxNights}`} nights`}.`;
}
function ride(km) { const h = Math.max(0.5, Math.round((km / 65) * 2) / 2); return h === 0.5 ? '30 min' : `${h} h`; }
show();

// ---- search
let result = null, running = null, shown = 20, kind = 'all', vibe = 'any', land = '', lastQuery = null;
async function search(query) {
  running?.abort();
  const mine = running = new AbortController();
  lastQuery = query;
  $('formError').hidden = true; $('go').disabled = true; $('results').hidden = false; $('tools').hidden = true;
  $('trips').innerHTML = ''; $('moreTrips').hidden = true;
  $('status').innerHTML = '<h2>Checking prices…</h2><progress id="bar"></progress><p class="hint" id="count"></p>';
  try {
    const res = await fetch('/api/search', { method: 'POST', body: JSON.stringify(query), signal: mine.signal });
    if (!res.ok) throw Object.assign(new Error((await res.json()).error), { form: res.status === 400 });
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = '', got = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (rest + value).split('\n'); rest = lines.pop();
      for (const line of lines) {
        const m = JSON.parse(line);
        if (m.error) throw new Error(m.error);
        if (m.result) got = m.result;
        else { $('bar').max = m.total; $('bar').value = m.done; $('count').textContent = `${m.done} of ${m.total} price checks done`; }
      }
    }
    if (!got) throw new Error('The connection closed before the search finished. Try again.');
    result = got; shown = 20; live.clear(); draw();
  } catch (e) {
    if (mine.signal.aborted) return;
    result = null;
    const msg = e instanceof TypeError ? 'Cannot reach the app. Check that it is still running, then try again.' : e.message;
    if (e.form) { $('more').open = true; $('results').hidden = true; $('formError').textContent = msg; $('formError').hidden = false; }
    else $('status').innerHTML = `<p class="warn">${esc(msg)}</p>`;
  } finally { if (running === mine) { running = null; $('go').disabled = false; } }
}
const query = (extra) => ({ ...s, fresh: $('fresh').checked, ...extra });
const jump = () => $('results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
$('form').onsubmit = (e) => { e.preventDefault(); const p = search(query()); if (s.from.length) jump(); return p; };

// Changing the range updates the current results. Fares already fetched are reused, so it is quick.
let timer;
const again = () => { clearTimeout(timer); if (lastQuery) timer = setTimeout(() => search({ ...lastQuery, fresh: false, maxKm: s.maxKm, openJaw: s.openJaw }), 350); };
$('maxKm').addEventListener('input', again); $('openJaw').addEventListener('change', again);

// ---- results
const money = (n) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: result.currency }).format(n);
const ryanairUrl = (o, back) => `https://www.ryanair.com/gb/en/trip/flights/select?${new URLSearchParams({
  adults: 1, teens: 0, children: 0, infants: 0, dateOut: o.dep.slice(0, 10), dateIn: back ? back.dep.slice(0, 10) : '',
  isConnectedFlight: false, isReturn: !!back, discount: 0, promoCode: '', originIata: o.from, destinationIata: o.to })}`;
const google = (f) => `https://www.google.com/travel/flights?${new URLSearchParams({ q: `One way flights from ${f.from} to ${f.to} on ${f.dep.slice(0, 10)}`, curr: result.currency })}`;
const skyscanner = (f) => `https://www.skyscanner.net/transport/flights/${f.from}/${f.to}/${f.dep.slice(2, 10).replaceAll('-', '')}/`.toLowerCase();
const link = (url, text) => `<a href="${esc(url)}" target="_blank" rel="noreferrer">${esc(text)}</a>`;
const book = (f) => (f.source === 'ryanair' ? ryanairUrl(f) : f.link || google(f));
const clock = (f) => f.dep.slice(11) + (f.arr ? ` to ${f.arr.slice(11)}` : f.minutes ? `, ${Math.floor(f.minutes / 60)} h ${f.minutes % 60} min` : '');
const AIRLINES = { U2: 'easyJet', EC: 'easyJet', DS: 'easyJet', W6: 'Wizz Air', W9: 'Wizz Air', W4: 'Wizz Air', BA: 'British Airways', VY: 'Vueling', LS: 'Jet2',
  BY: 'TUI', PC: 'Pegasus', EI: 'Aer Lingus', KL: 'KLM', AF: 'Air France', LH: 'Lufthansa', EW: 'Eurowings', SK: 'SAS', DY: 'Norwegian', D8: 'Norwegian',
  TP: 'TAP', IB: 'Iberia', LX: 'Swiss', LO: 'LOT', TK: 'Turkish Airlines', AT: 'Royal Air Maroc', '3O': 'Air Arabia', QS: 'Smartwings', AY: 'Finnair', BT: 'airBaltic', HV: 'Transavia', TO: 'Transavia' };
const airline = (f) => AIRLINES[f.airline] || f.airline;
const late = (f) => f.arr && (f.arr.slice(11) >= '22:30' || f.arr.slice(0, 10) > f.dep.slice(0, 10));
const tags = (c) => places[c]?.[0] || '';

function card(t) {
  const o = t.options[0], two = t.a !== t.b;

  const single = two && result.trips.find((x) => x.a === t.a && x.b === t.a);
  const save = single ? single.total - t.total : 0;
  const fresh = newOn(t.a, t.b);
  const temp = places[t.a]?.[1];
  const sameBooking = !two && o.out.source === 'ryanair' && o.back.source === 'ryanair' && o.out.from === o.back.to;
  const leg = (f, label) => `<div class="leg"><b>${label} ${esc(day(f.dep))}</b>${esc(city(f.from))} to ${esc(city(f.to))}<span>${esc(clock(f))}${late(f) ? ' (lands late)' : ''}, ${esc(airline(f))}, ${esc(money(f.price))}</span></div>`;
  return `<li class="trip"><div class="price">${esc(money(t.total))}<small>${o.nights} night${o.nights > 1 ? 's' : ''}, both flights</small></div>
  <div><h3>${esc(two ? `${city(t.a)}, then home from ${city(t.b)}` : city(t.a))}</h3>
  ${fresh.length ? `<span class="new">New: ${esc(fresh.map(country).join(' and '))}</span>` : ''}
  <p class="hint">${[temp !== undefined && `Around ${temp}°C${two && places[t.b] ? `, then ${places[t.b][1]}°C` : ''}`, save >= 1 && `${money(save)} less than the best return to ${city(t.a)}, before the bus fare`].filter(Boolean).map(esc).join(' · ')}</p>
  <div class="legs ${two ? '' : 'two'}">${leg(o.out, 'Out')}${two ? `<div class="leg road"><b>Bus or hitchhike</b>about ${Math.round(t.km[1] * 1.2 / 10) * 10} km by road<span>roughly ${ride(t.km[1] * 1.2)} on a bus</span></div>` : ''}${leg(o.back, 'Back')}</div>
  <div class="links">${sameBooking ? link(ryanairUrl(o.out, o.back), 'Book on Ryanair') : link(book(o.out), 'Book flight out') + link(book(o.back), 'Book flight back')}
  ${two ? link(`https://www.rome2rio.com/map/${encodeURIComponent(city(t.a))}/${encodeURIComponent(city(t.b))}`, 'Find a bus') : ''}</div>
  <div class="live" data-a="${t.a}" data-b="${t.b}">${liveBox(t)}</div>
  <details><summary>${t.options.length > 1 ? 'Other dates and websites' : 'Other websites'}</summary>
  <div class="links">${link(google(o.out), 'Google Flights out')}${link(google(o.back), 'Google Flights back')}</div>
  <div class="links">${link(skyscanner(o.out), 'Skyscanner out')}${link(skyscanner(o.back), 'Skyscanner back')}</div>
  ${t.options.length > 1 ? `<table>${t.options.slice(1).map((x) => `<tr><td><b>${esc(money(x.total))}</b></td><td>${esc(day(x.out.dep))} to ${esc(day(x.back.dep))}</td><td>${link(book(x.out), 'Out')} ${link(book(x.back), 'Back')}</td></tr>`).join('')}</table>` : ''}
  </details></div></li>`;
}
// ---- live prices on all airlines, for one trip at a time
const live = new Map();
const liveKey = (t) => [t.a, t.b, t.options[0].out.dep, t.options[0].back.dep].join();
function liveBox(t) {
  const v = live.get(liveKey(t));
  const button = (text) => `<button type="button" class="check-live">${text}</button>`;
  if (!v) return button('Check live prices');
  if (v.busy) return '<p class="hint" role="status">Checking every airline…</p>';
  if (v.error) return `<p class="warn" role="alert">${esc(v.error)}</p>${button('Try again')}`;
  const row = (f, label) => (f ? `<li><b>${label}</b> ${esc(city(f.from))} to ${esc(city(f.to))}, ${esc(clock(f))}, ${esc(f.airline)}, ${esc(money(f.price))} ${link(google(f), 'Book')}</li>`
    : `<li><b>${label}</b> No direct flights found at the times you can travel</li>`);
  const gap = v.total === null ? 0 : v.total - t.total;
  const say = v.total === null ? 'No full trip found live' : `${money(v.total)} live, ${Math.abs(gap) < 2 ? 'about the same as above' : `${money(Math.abs(gap))} ${gap < 0 ? 'cheaper' : 'more'} than above`}`;
  return `<p role="status"><b>${esc(say)}</b></p><ul>${row(v.out, 'Out')}${row(v.back, 'Back')}</ul>
  <p class="hint">Google Flights at ${esc(v.at)}, to the nearest pound or euro.${v.left === null ? '' : ` ${v.left} searches left this month.`}</p>`;
}
$('trips').onclick = async (e) => {
  if (!e.target.closest('.check-live')) return;
  const box = e.target.closest('.live'), t = result.trips.find((x) => x.a === box.dataset.a && x.b === box.dataset.b), key = liveKey(t);
  const put = (v) => {
    live.set(key, v);
    const now = [...document.querySelectorAll('.live')].find((b) => b.dataset.a === t.a && b.dataset.b === t.b);
    if (now && result.trips.includes(t)) now.innerHTML = liveBox(t);
  };
  if (!s.serp.trim()) {
    $('keys').open = true; $('serp').focus(); $('serp').scrollIntoView({ block: 'center' });
    return;
  }
  put({ busy: true });
  try {
    const o = t.options[0];
    const res = await fetch('/api/check', { method: 'POST', body: JSON.stringify({ query: { ...lastQuery, serp: s.serp }, a: t.a, b: t.b, out: o.out.dep.slice(0, 10), back: o.back.dep.slice(0, 10) }) });
    const v = await res.json();
    if (!res.ok) throw new Error(v.error);
    put({ ...v, at: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) });
  } catch (err) { put({ error: err instanceof TypeError ? 'Could not connect. Try again.' : err.message }); }
};
const fits = (t) => vibe === 'any' || tags(t.a).includes(vibe) || tags(t.b).includes(vibe);
function draw() {
  const { trips, stats, found } = result;
  // Show each pair of cities once, in its cheaper direction.
  const seen = new Set();
  const pairs = trips.filter((t) => { const k = [t.a, t.b].sort().join(); return !seen.has(k) && seen.add(k); });
  // Cheapest trip that includes each new country; pairs are already cheapest first.
  const lands = new Map();
  for (const t of pairs) for (const c of newOn(t.a, t.b)) if (!lands.has(c)) lands.set(c, t.total);
  if (!lands.has(land)) land = '';
  $('lands').innerHTML = lands.size ? `<p>New countries, from the cheapest</p><div>${[...lands].map(([c, v]) => `<button type="button" data-c="${c}" aria-pressed="${c === land}">${esc(country(c))} <b>${esc(money(v))}</b></button>`).join('')}</div>` : '';
  const list = pairs.filter((t) => (!land || newOn(t.a, t.b).includes(land)) && (s.order !== 'only' || newOn(t.a, t.b).length) && (kind === 'all' || (kind === 'two') === (t.a !== t.b)) && fits(t));
  if (s.order === 'new') list.sort((x, y) => !!newOn(y.a, y.b).length - !!newOn(x.a, x.b).length || x.total - y.total);
  const top = list[0] || pairs[0];
  const r = stats.ryanair, a = stats.aviasales;
  const bad = [r.failed && `${r.failed} of ${r.ok + r.failed} Ryanair checks failed (${r.error})`, a.failed && `${a.failed} of ${a.ok + a.failed} Aviasales checks failed (${a.error})`].filter(Boolean);
  const dead = !r.ok && !a.ok;
  $('status').innerHTML = dead
    ? '<h2>No prices could be loaded</h2>'
    : `<h2>${pairs.length ? `Cheapest ${s.order !== 'price' && newOn(top.a, top.b).length ? 'new country' : 'trip'} is ${esc(money(top.total))}: ${esc(top.a === top.b ? city(top.a) : `${city(top.a)} and ${city(top.b)}`)}` : 'No trips found'}</h2><p class="hint">${pairs.length
      ? `${pairs.length} trips${found > trips.length ? ' (the cheapest of many)' : ''}. Prices are for one adult. ${a.enabled ? 'Ryanair is live; other airlines are from the last few days and some are missing. Tap “Check live prices” on a trip you like.' : 'This list is Ryanair, live. Tap “Check live prices” on a trip to try other airlines.'}`
      : 'Try a wider range, more nights, more home airports or different days.'}</p>`;
  if (bad.length) $('status').innerHTML += `<p class="warn">${esc(bad.join('. '))}. ${dead ? 'Check your internet connection, or turn off a VPN, and try again.' : 'Some cheaper trips may be missing.'}</p>`;
  $('tools').hidden = !pairs.length;
  const btn = (now, items) => items.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${v === now}">${t}</button>`).join('');
  $('fresher').innerHTML = btn(s.order, [['new', 'New countries first'], ['only', 'New countries only'], ['price', 'Cheapest first']]);
  $('kind').innerHTML = btn(kind, [['all', 'All trips'], ['two', 'Two cities'], ['one', 'One place']]);
  $('vibe').innerHTML = btn(vibe, [['any', 'Anywhere'], ['warm', 'Warm'], ['coast', 'Coast'], ['city', 'City'], ['mountains', 'Mountains']]);
  $('trips').innerHTML = list.slice(0, shown).map(card).join('') || (pairs.length ? '<li class="trip">Nothing matches these filters.</li>' : '');
  $('moreTrips').hidden = list.length <= shown;
}
$('lands').onclick = (e) => { const c = e.target.closest('button')?.dataset.c; if (c) { land = land === c ? '' : c; shown = 20; draw(); } };
$('fresher').onclick = (e) => { if (e.target.dataset.v) { s.order = e.target.dataset.v; shown = 20; save(); draw(); } };
$('kind').onclick = (e) => { if (e.target.dataset.v) { kind = e.target.dataset.v; shown = 20; draw(); } };
$('vibe').onclick = (e) => { if (e.target.dataset.v) { vibe = e.target.dataset.v; shown = 20; draw(); } };
$('moreTrips').onclick = () => { shown += 20; draw(); };

// ---- ideas
let allIdeas = false;
$('moreIdeas').onclick = () => { allIdeas = true; drawIdeas(); };
function drawIdeas() {
  $('moreIdeas').hidden = allIdeas;
  $('ideaList').innerHTML = routes.map((r, i) => [r, i, newOn(r.a, r.b)]).sort((x, y) => !!y[2].length - !!x[2].length).slice(0, allIdeas ? undefined : 5).map(([r, i, fresh]) => `<li><button type="button" data-i="${i}"><b>${esc(city(r.a))} to ${esc(city(r.b))}</b>
  <span>${esc(r.text)}</span><small>${r.km[0]} km apart, ${places[r.a][1]}°C and ${places[r.b][1]}°C</small>${fresh.length ? `<em class="new">New: ${esc(fresh.map(country).join(' and '))}</em>` : ''}</button></li>`).join('');
}
drawBeen(); drawIdeas();
$('ideaList').onclick = (e) => {
  const r = routes[e.target.closest('button')?.dataset.i]; if (!r) return;
  if (!s.from.length) { $('formError').textContent = 'First choose where you fly from.'; $('formError').hidden = false; $('more').open = true; $('from').focus(); return; }
  s.to = [r.a, r.b]; s.openJaw = true; s.maxKm = Math.max(s.maxKm, Math.ceil(r.km[0] / 25) * 25);
  $('openJaw').checked = true; $('maxKm').value = s.maxKm; kind = 'all'; vibe = 'any';
  drawTo(); show(); save(); search(query()); jump();
};
