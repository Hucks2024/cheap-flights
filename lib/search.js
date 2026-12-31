// Loads the data files and exposes the search to the server.
import { readFileSync } from 'node:fs';
import { useAirports } from './trips.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
useAirports(read('airports'));
export const ideas = read('ideas');
export const visited = read('visited');
export { addDays, airports, combine, exits, InputError } from './trips.js';
export { plan, search } from './live.js';
