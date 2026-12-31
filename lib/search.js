// Loads the data files and exposes the search to the server.
import { readFileSync } from 'node:fs';
import { useAirports } from './trips.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
export const ideas = read('ideas');
useAirports(read('airports'), Object.keys(ideas.places));
export const visited = read('visited');
export { addDays, airports, combine, exits, InputError } from './trips.js';
export { check, plan, search } from './live.js';
