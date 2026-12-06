// Everything is saved on this phone only (localStorage). No accounts, no servers.

export const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const save = (k, v) => {
  try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; }
};
export const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function defaultUnits() {
  const lang = (navigator.language || 'en-GB').toLowerCase();
  if (lang === 'en-us') return { temp: 'f', wind: 'mph', dist: 'mi' };
  if (lang === 'en-gb' || lang === 'en-ie') return { temp: 'c', wind: 'mph', dist: 'mi' };
  return { temp: 'c', wind: 'kmh', dist: 'km' };
}

const DEFAULTS = {
  units: defaultUnits(),
  party: { partner: false, kids: false, dog: false },
  length: 45,
  mode: 'walk',     // 'walk' = from the door, 'drive' = happy to drive
  drive: 20,        // minutes
  start: null,      // { lat, lon, name, kind: 'home' | 'here' | 'town' | 'place' }
  home: null,       // { lat, lon, name }
  stop: 'none',     // 'none' | 'coffee' | 'pub' | 'either'
  homeAsked: false, // we've offered to save home once
};

// Older versions stored the start as `place`.
const raw = load('syl.settings', {});
if (raw.place && !raw.start) raw.start = raw.place;
export const settings = { ...DEFAULTS, ...raw, units: { ...DEFAULTS.units, ...(raw.units || {}) }, party: { ...DEFAULTS.party, ...(raw.party || {}) } };
delete settings.place;
export const saveSettings = () => save('syl.settings', settings);

// ---- My walks ----
export const myWalks = () => load('syl.myWalks', []);
export const getWalk = (id) => myWalks().find((w) => w.id === id);
export function addWalk(w) {
  const all = myWalks();
  const walk = { id: uid('w'), createdAt: Date.now(), ...w };
  all.unshift(walk);
  if (!save('syl.myWalks', all)) throw new Error('full');
  return walk;
}
export function updateWalk(id, patch) {
  save('syl.myWalks', myWalks().map((w) => (w.id === id ? { ...w, ...patch } : w)));
}
export const removeWalk = (id) => save('syl.myWalks', myWalks().filter((w) => w.id !== id));

// ---- My places (car parks, favourite starting spots) ----
export const myPlaces = () => load('syl.myPlaces', []);
export const getPlace = (id) => myPlaces().find((p) => p.id === id);
export function addPlace(p) {
  const all = myPlaces();
  const place = { id: uid('p'), createdAt: Date.now(), ...p };
  all.unshift(place);
  save('syl.myPlaces', all);
  return place;
}
export const removePlace = (id) => save('syl.myPlaces', myPlaces().filter((p) => p.id !== id));

// ---- Walk log for "your week" ----
export const walkLog = () => load('syl.walks', []);
export function logWalk(entry) {
  const all = walkLog();
  all.push(entry);
  save('syl.walks', all.slice(-300));
}
export function weekStart() {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
export const walksThisWeek = () => walkLog().filter((w) => w.start >= weekStart().getTime());
