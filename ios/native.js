// Runs the page inside the iPhone app. The app passes /ryanair, /travelpayouts and /serpapi requests on to the real sites.
globalThis.process = { env: { RYANAIR_BASE: `${location.origin}/ryanair`, TRAVELPAYOUTS_BASE: `${location.origin}/travelpayouts`, SERPAPI_BASE: `${location.origin}/serpapi` } };
const { InputError, useAirports } = await import('./trips.js');
const { check, plan, search } = await import('./live.js');
const [airports, ideas, visited] = await Promise.all(['airports', 'ideas', 'visited'].map(async (f) => (await fetch(`/${f}.json`)).json()));
useAirports(airports, Object.keys(ideas.places));

const real = window.fetch.bind(window);
window.fetch = async (url, o = {}) => {
  if (url === '/api/places') return Response.json({
    airports, visited, places: ideas.places,
    routes: ideas.routes.map(([a, b, title, text]) => ({ a, b, title, text, km: airports[a].near[b] })),
  });
  if (url === '/api/check') {
    try { return Response.json(await check(JSON.parse(o.body), o.signal)); }
    catch (e) { return Response.json({ error: e instanceof InputError ? e.message : 'Live prices could not be read. Try again.' }, { status: 400 }); }
  }
  if (url !== '/api/search') return real(url, o);
  let p;
  try { p = plan(JSON.parse(o.body)); }
  catch (e) { if (e instanceof InputError) return Response.json({ error: e.message }, { status: 400 }); throw e; }
  const text = new TextEncoder();
  return new Response(new ReadableStream({
    async start(out) {
      const line = (x) => { if (!o.signal?.aborted) out.enqueue(text.encode(JSON.stringify(x) + '\n')); };
      try { line({ result: await search(p, (done, total) => line({ done, total }), o.signal) }); out.close(); }
      catch (e) { out.error(e); }
    },
  }));
};
await import('./app.js');
