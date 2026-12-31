// Every provider returns fares shaped as:
// { from, to, dep, arr, price, airline, flight, source, link? }   dep/arr: local "YYYY-MM-DDTHH:MM"
import { getJSON } from './http.js';

const RYANAIR = process.env.RYANAIR_BASE || 'https://www.ryanair.com/api';
const TRAVELPAYOUTS = process.env.TRAVELPAYOUTS_BASE || 'https://api.travelpayouts.com';
const SERPAPI = process.env.SERPAPI_BASE || 'https://serpapi.com';
const minute = (s) => (s ? s.slice(0, 16) : null);

// Ryanair's own fare finder. Not officially documented; needs no key.
export const ryanair = {
  /** Cheapest fare to every destination on one day. */
  async outbound(from, date, currency, after, opts) {
    const q = new URLSearchParams({
      departureAirportIataCode: from,
      outboundDepartureDateFrom: date, outboundDepartureDateTo: date,
      outboundDepartureTimeFrom: after, outboundDepartureTimeTo: '23:59',
      currency,
    });
    const data = await getJSON(`${RYANAIR}/farfnd/v4/oneWayFares?${q}`, opts);
    return (data.fares || []).map(({ outbound: f }) => f)
      .filter((f) => f?.price?.currencyCode === currency)
      .map((f) => ({
        from: f.departureAirport.iataCode, to: f.arrivalAirport.iataCode,
        dep: minute(f.departureDate), arr: minute(f.arrivalDate),
        price: f.price.value, airline: 'Ryanair', flight: f.flightNumber || '', source: 'ryanair',
      }));
  },

  /** Cheapest fare on each day of a month ("YYYY-MM") for one route. */
  async month(from, to, month, currency, opts) {
    const url = `${RYANAIR}/farfnd/v4/oneWayFares/${from}/${to}/cheapestPerDay?outboundMonthOfDate=${month}-01&currency=${currency}`;
    let data;
    try { data = await getJSON(url, opts); }
    catch (e) { if (e.status === 404) return []; throw e; }
    return (data.outbound?.fares || [])
      .filter((f) => f.price && f.departureDate && !f.soldOut && !f.unavailable && f.price.currencyCode === currency)
      .map((f) => ({
        from, to, dep: minute(f.departureDate), arr: minute(f.arrivalDate),
        price: f.price.value, airline: 'Ryanair', flight: '', source: 'ryanair',
      }));
  },

  /** Airports with a direct route from here. */
  async routes(from, opts) {
    const data = await getJSON(`${RYANAIR}/views/locate/searchWidget/routes/en/airport/${from}`, opts);
    return data.filter((r) => !r.connectingAirport).map((r) => r.arrivalAirport?.code).filter(Boolean);
  },
};

// Aviasales prices seen by its users in the last few days, across many airlines. Needs a free token.
// It returns very little for "anywhere" searches, so ask for one route and month at a time.
const LONDON = ['STN', 'LTN', 'LGW', 'LHR', 'LCY', 'SEN'];
/** The code to search by: the London airports share one, which saves requests. */
export const cityCode = (c) => (LONDON.includes(c) ? 'LON' : c);

export const travelpayouts = {
  async month(from, to, month, currency, token, opts) {
    const q = new URLSearchParams({
      origin: from, destination: to, departure_at: month, one_way: 'true', direct: 'true', unique: 'false',
      sorting: 'price', limit: '1000', currency: currency.toLowerCase(),
    });
    const data = await getJSON(`${TRAVELPAYOUTS}/aviasales/v3/prices_for_dates?${q}`,
      { ...opts, headers: { 'x-access-token': token } });
    if (data.success === false) throw new Error(data.error || 'request refused');
    if (data.currency && data.currency.toUpperCase() !== currency) throw new Error('unexpected currency');
    return (data.data || []).map((f) => ({
      from: f.origin_airport || f.origin, to: f.destination_airport || f.destination,
      dep: minute(f.departure_at), arr: null, minutes: f.duration_to || f.duration || null, price: f.price, airline: f.airline,
      flight: `${f.airline}${f.flight_number ?? ''}`, source: 'aviasales',
      link: f.link ? `https://www.aviasales.com${f.link}` : undefined,
    })).filter((f) => f.dep);
  },
};

// Google Flights as it is right now, read through SerpApi. Needs a key; each call uses one of its monthly searches.
export const googleFlights = {
  /** Direct flights on one day. Several airports can be given at each end. */
  async day(from, to, date, currency, key, opts) {
    const q = new URLSearchParams({
      engine: 'google_flights', type: '2', stops: '1', sort_by: '2', show_hidden: 'true', gl: 'uk', hl: 'en',
      departure_id: from.join(), arrival_id: to.join(), outbound_date: date, currency, api_key: key,
    });
    // One try only: a repeat could use up another search.
    const data = await getJSON(`${SERPAPI}/search.json?${q}`, { ...opts, wait: 50000, tries: 1 });
    if (data.error && !/any results/i.test(data.error)) throw new Error('Google Flights could not be read');
    const at = (t) => t.replace(/^(\S+) (\d):/, '$1 0$2:').replace(' ', 'T').slice(0, 16);
    return [...(data.best_flights || []), ...(data.other_flights || [])]
      .filter((f) => f.flights?.length === 1 && typeof f.price === 'number')
      .map(({ flights: [f], price }) => ({
        from: f.departure_airport.id, to: f.arrival_airport.id, dep: at(f.departure_airport.time), arr: at(f.arrival_airport.time),
        price, airline: f.airline, flight: f.flight_number || '', source: 'google',
      }));
  },
  /** Searches left this month, or null if that cannot be read. Free to ask. */
  async left(key, opts) {
    const n = (await getJSON(`${SERPAPI}/account.json?api_key=${key}`, { ...opts, fresh: true, tries: 1 }).catch(() => ({}))).total_searches_left;
    return typeof n === 'number' ? n : null;
  },
};
