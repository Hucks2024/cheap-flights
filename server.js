import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { airports, ideas, InputError, plan, search, visited } from './lib/search.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const FILES = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };

const places = JSON.stringify({
  airports: Object.fromEntries(Object.entries(airports).map(([c, a]) => [c, { city: a.city, name: a.name, country: a.country }])),
  places: ideas.places, visited,
  routes: ideas.routes.map(([a, b, title, text]) => ({ a, b, title, text, km: airports[a].near[b] })),
});

export const server = createServer(async (req, res) => {
  const send = (status, body, type = 'application/json') => {
    res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache' }); res.end(body);
  };
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (req.method === 'GET' && FILES[path]) {
      const [file, type] = FILES[path];
      return send(200, await readFile(new URL(`./public/${file}`, import.meta.url)), type);
    }
    if (req.method === 'GET' && path === '/api/places') return send(200, places);
    if (req.method === 'POST' && path === '/api/search') {
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 1e4) return send(413, '{"error":"Request too large."}'); }
      let query;
      try { query = JSON.parse(body); } catch { throw new InputError('That request could not be read.'); }
      const p = plan(query || {});
      // One JSON object per line: progress updates, then the result.
      const stop = new AbortController();
      res.on('close', () => stop.abort());
      res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
      const line = (o) => { if (!res.destroyed) res.write(JSON.stringify(o) + '\n'); };
      try { line({ result: await search(p, (done, total) => line({ done, total }), stop.signal) }); }
      catch (e) { if (!stop.signal.aborted) { console.error(e); line({ error: 'The search stopped unexpectedly. Try again.' }); } }
      return res.end();
    }
    send(404, '{"error":"Not found"}');
  } catch (e) {
    if (e instanceof InputError) return send(400, JSON.stringify({ error: e.message }));
    console.error(e); send(500, '{"error":"Something went wrong."}');
  }
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Try: PORT=${PORT + 1} npm start` : e);
  process.exit(1);
});
server.listen(PORT, HOST, () => console.log(`Cheap flights is running. Open http://localhost:${server.address().port}`));
