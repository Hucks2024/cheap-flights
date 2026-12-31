// Small polite JSON client: limited concurrency per host, retries, 30-minute cache.
const TTL = 30 * 60e3;
const PARALLEL = 6;
const cache = new Map();
const queues = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function slot(host) {
  if (!queues.has(host)) queues.set(host, { busy: 0, waiting: [] });
  const q = queues.get(host);
  if (q.busy < PARALLEL) { q.busy++; return Promise.resolve(q); }
  return new Promise((r) => q.waiting.push(() => r(q)));
}
function release(q) {
  const next = q.waiting.shift();
  if (next) next(); else q.busy--;
}

export async function getJSON(url, { headers = {}, fresh = false, signal, wait = 15000, tries = 3 } = {}) {
  const key = url + JSON.stringify(headers);
  const hit = cache.get(key);
  if (hit && !fresh && Date.now() - hit.at < TTL) return hit.data;
  const q = await slot(new URL(url).host);
  try {
    for (let attempt = 0; ; attempt++) {
      signal?.throwIfAborted();
      let error, pause = 600 * 2 ** attempt + Math.random() * 300;
      try {
        const timeout = AbortSignal.timeout(wait);
        const res = await fetch(url, {
          headers: { accept: 'application/json', ...headers },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (res.ok) {
          const data = await res.json();
          if (cache.size > 5000) cache.clear();
          cache.set(key, { at: Date.now(), data });
          return data;
        }
        error = Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
        // Over the per-minute limit: wait until it resets.
        if (res.status === 429) pause = 1000 * Math.min(60, Number(res.headers.get('x-rate-limit-reset')) || 20) + Math.random() * 2000;
        // Other 4xx answers will not change on a retry.
        if (res.status < 500 && res.status !== 429) throw Object.assign(error, { final: true });
      } catch (e) {
        if (e.final || signal?.aborted) throw e;
        error = e;
      }
      if (attempt >= tries - 1) throw error;
      await sleep(pause);
    }
  } finally { release(q); }
}
