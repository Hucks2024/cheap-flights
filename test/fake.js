// Stand-in for the fare sites so tests run offline. The prices are invented.
import { createServer } from 'node:http';
export const ROUTES = ['OPO', 'SCQ', 'SVQ', 'AGP', 'BLQ', 'PSA', 'KRK', 'KTW', 'BRI', 'TIA', 'DUB'];
export function fake({ down = false } = {}) {
  const seen = [];
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), q = u.searchParams; seen.push(req.url);
    const json = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (down) return json({}, 403);
    const cur = q.get('currency')?.toUpperCase();
    const ap = (c) => ({ iataCode: c, name: c, countryName: 'X' });
    let m;
    if ((m = u.pathname.match(/oneWayFares\/(\w+)\/(\w+)\/cheapestPerDay/))) {
      const month = q.get('outboundMonthOfDate').slice(0, 7);
      return json({ outbound: { fares: Array.from({ length: 28 }, (_, i) => {
        const d = `${month}-${String(i + 1).padStart(2, '0')}`;
        return i === 4 ? { day: d, price: null, departureDate: null, arrivalDate: null, soldOut: false, unavailable: true }
          : { day: d, departureDate: `${d}T18:00:00`, arrivalDate: `${d}T20:00:00`, soldOut: false, unavailable: false,
            price: { value: 20 + ROUTES.indexOf(m[1]) + i % 7, currencyCode: cur } };
      }) } });
    }
    if (u.pathname.endsWith('/oneWayFares')) {
      const d = q.get('outboundDepartureDateFrom'), at = q.get('departureAirportIataCode');
      if (ROUTES.includes(at)) return json({ fares: ['STN', 'BHX'].map((c) => ({ outbound: { departureAirport: ap(at), arrivalAirport: ap(c),
        departureDate: `${d}T21:00:00`, arrivalDate: `${d}T23:00:00`, flightNumber: 'FR2', price: { value: 50, currencyCode: cur } } })) });
      return json({ fares: ROUTES.filter((c) => c !== 'SCQ').map((c, i) => ({ outbound: { departureAirport: ap(q.get('departureAirportIataCode')), arrivalAirport: ap(c),
        departureDate: `${d}T07:00:00`, arrivalDate: `${d}T10:00:00`, flightNumber: 'FR1', price: { value: 15 + i, currencyCode: cur } } })) });
    }
    if (u.pathname.includes('/routes/')) return json(ROUTES.map((c) => ({ arrivalAirport: { code: c }, connectingAirport: null })));
    if (u.pathname.includes('prices_for_dates')) {
      const o = q.get('origin'), d = q.get('destination'), month = q.get('departure_at');
      const price = { 'LON>SVQ': [5, 'U2'], 'SVQ>LON': [6, 'U2'], 'LON>KRK': [1, 'FR'] }[`${o}>${d}`];
      const at = (c) => (c === 'LON' ? 'STN' : c);
      return json({ success: true, currency: cur.toLowerCase(), data: price ? Array.from({ length: 28 }, (_, i) => ({ origin_airport: at(o), destination_airport: at(d),
        price: price[0], airline: price[1], flight_number: '9', duration_to: 100, departure_at: `${month}-${String(i + 1).padStart(2, '0')}T12:00:00+01:00`, link: '/x' })) : [] });
    }
    if (u.pathname === '/account.json') return json({ total_searches_left: 248 });
    if (u.pathname === '/search.json') {
      if (q.get('api_key').startsWith('bad')) return json({ error: 'Invalid API key.' }, 401);
      if (q.get('api_key').startsWith('used')) return json({ error: 'Your account has run out of searches.' }, 429);
      if (q.get('arrival_id') === 'TIA') return json({ error: "Google Flights hasn't returned any results for this query." });
      const f = (time, price, airline, more = []) => ({ price, flights: [{ departure_airport: { id: q.get('departure_id').split(',')[0], time: `${q.get('outbound_date')} ${time}` },
        arrival_airport: { id: q.get('arrival_id').split(',')[0], time: `${q.get('outbound_date')} 23:50` }, airline, flight_number: 'X 1' }, ...more] });
      return json({ best_flights: [f('20:10', 40, 'Wizz Air')], other_flights: [f('6:30', 5, 'Early Air'), f('21:00', 30, 'easyJet'), f('21:00', 9, 'Changes Air', [{}]), { flights: [], price: 1 }] });
    }
    json({}, 404);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, seen, url: `http://127.0.0.1:${server.address().port}` })));
}
