// Finding walks, car parks and places to stop — all from OpenStreetMap via
// Photon (free, no key). Requests go one at a time because Photon is shared
// by lots of people and politely refuses if we ask for too much at once.

import { distKm, kmForMins } from './geo.js';

const PHOTON = 'https://photon.komoot.io';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let queue = Promise.resolve();
function photon(path, pairs) {
  const run = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`${PHOTON}${path}?${new URLSearchParams(pairs)}`);
        if (res.ok) return (await res.json()).features || [];
      } catch { /* busy — wait and retry */ }
      await sleep(700 * (attempt + 1));
    }
    return [];
  };
  const p = queue.then(run);
  queue = p.catch(() => {});
  return p;
}

const nearest = (pt, tags, radiusKm, limit = 40) =>
  photon('/reverse', [['lat', pt.lat], ['lon', pt.lon], ['radius', radiusKm.toFixed(2)], ['limit', limit], ['lang', 'en'], ...tags.map((t) => ['osm_tag', t])]);

const named = (q, pt, radiusKm, tags, limit = 20) => {
  const dLat = radiusKm / 111, dLon = radiusKm / (111 * Math.cos((pt.lat * Math.PI) / 180));
  const bbox = [pt.lon - dLon, pt.lat - dLat, pt.lon + dLon, pt.lat + dLat].map((n) => n.toFixed(4)).join(',');
  return photon('/api/', [['q', q], ['bbox', bbox], ['limit', limit], ['lang', 'en'], ...tags.map((t) => ['osm_tag', t])]);
};

// ---------- town search & naming ----------
export async function searchPlaces(q) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: q, count: '6', language: 'en', format: 'json' })}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('search');
  const j = await res.json();
  return (j.results || []).map((r) => ({
    name: r.name, detail: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude,
  }));
}

export async function nameForSpot(lat, lon) {
  const f = await photon('/reverse', [['lat', lat], ['lon', lon], ['limit', 1], ['lang', 'en']]);
  const p = f[0]?.properties || {};
  return p.district || p.city || p.locality || p.county || p.name || 'Near you';
}

export function getPosition(highAccuracy = false) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('unsupported'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      reject,
      { enableHighAccuracy: highAccuracy, timeout: 12000, maximumAge: 5 * 60 * 1000 },
    );
  });
}

// ---------- walk areas ----------
function toArea(f) {
  const p = f.properties || {};
  const [lon, lat] = f.geometry.coordinates;
  let areaKm2 = 0.002, radiusKm = 0.05;
  if (p.extent) {
    const [minLon, maxLat, maxLon, minLat] = p.extent;
    const w = (maxLon - minLon) * 111.32 * Math.cos((lat * Math.PI) / 180);
    const h = (maxLat - minLat) * 111.32;
    areaKm2 = w * h * 0.6; // shapes aren't rectangles
    radiusKm = Math.max(w, h) / 2;
  }
  return { name: p.name, key: p.osm_key, value: p.osm_value, lat, lon, areaKm2, radiusKm, osm: `${p.osm_type}${p.osm_id}` };
}

export function areaType(a) {
  const n = (a.name || '').toLowerCase();
  if (a.value === 'nature_reserve' || /nature reserve|\bsssi\b/.test(n)) return { type: 'reserve', emoji: '🦆', label: 'Nature reserve' };
  if (/country park/.test(n)) return { type: 'country', emoji: '🏞️', label: 'Country park' };
  if (a.value === 'beach') return { type: 'beach', emoji: '🏖️', label: 'Beach' };
  if (a.key === 'water' || a.value === 'water' || a.value === 'reservoir' || /reservoir|lake|\bmere\b|loch|\bdam\b/.test(n)) {
    return { type: 'water', emoji: '💧', label: /reservoir|\bdam\b/.test(n) ? 'Reservoir' : 'Lakeside' };
  }
  if (a.value === 'forest' || a.value === 'wood' || a.key === 'boundary' || /\b(wood|woods|woodland|forest|plantation|copse)\b/.test(n)) return { type: 'wood', emoji: '🌲', label: 'Woodland' };
  if (a.value === 'common' || /\b(common|moor|heath)\b/.test(n)) return { type: 'common', emoji: '🌾', label: 'Common & moor' };
  if (a.key !== 'leisure' && /gorge|valley|dale|glen/.test(n)) return { type: 'valley', emoji: '⛰️', label: 'Valley' };
  return { type: 'park', emoji: '🌳', label: a.value === 'garden' ? 'Gardens' : 'Park' };
}

const TYPE_BONUS = { country: 3, beach: 3, reserve: 2.6, water: 2.5, valley: 2.4, wood: 2.2, common: 2, park: 1 };

// How far you'll drive in a given time (straight line), allowing for twisty roads.
export const driveKmFor = (mins) => mins * 0.62;
export const driveMinsFor = (km) => Math.round((km * 1.35) / 45 * 60 + 4);

export async function findWalks({ start, mode, driveMins, walkMins }) {
  const km = kmForMins(walkMins);
  const results = [];
  const keep = (fs) => results.push(...fs.filter((f) => f.properties?.name).map(toArea));

  let minKm, maxKm;
  if (mode === 'walk') {
    minKm = 0; maxKm = Math.max(0.7, km * 0.4);
    const r = maxKm + 0.3;
    keep(await nearest(start, ['leisure:nature_reserve', 'landuse:forest', 'natural:wood'], r, 40));
    keep(await nearest(start, ['leisure:park', 'leisure:common'], r, 40));
    keep(await nearest(start, ['natural:water', 'water:reservoir', 'natural:beach'], r, 20));
  } else {
    minKm = 1.2; maxKm = driveKmFor(driveMins);
    keep(await nearest(start, ['leisure:nature_reserve'], maxKm, 50));
    keep(await named('country park', start, maxKm, ['leisure:park', 'boundary:protected_area']));
    keep(await named('reservoir', start, maxKm, ['water:reservoir', 'natural:water', 'landuse:reservoir']));
    keep(await named('woods', start, maxKm, ['natural:wood', 'landuse:forest']));
    keep(await nearest(start, ['landuse:forest', 'natural:wood'], maxKm, 50));
    keep(await named('nature reserve', start, maxKm, ['leisure:nature_reserve']));
    keep(await named('beach', start, maxKm, ['natural:beach']));
    keep(await nearest(start, ['leisure:park'], maxKm, 50));
  }

  const seen = new Map();
  for (const a of results) {
    a.distKm = distKm(start, a);
    if (a.distKm < minKm || a.distKm > maxKm + (mode === 'walk' ? a.radiusKm : 0)) continue;
    if (a.areaKm2 > 400) continue; // national-park sized: too vague to start from
    Object.assign(a, areaType(a));
    const minArea = mode === 'walk' ? 0.004 : (['reserve', 'country', 'water', 'beach', 'valley'].includes(a.type) ? 0.04 : 0.2);
    if (a.areaKm2 < minArea) continue;
    const size = Math.log10(a.areaKm2 * 1000 + 1);
    a.score = TYPE_BONUS[a.type] + size - (a.distKm / maxKm) * (mode === 'walk' ? 1.5 : 1);
    const key = a.name.toLowerCase().replace(/\s*\(.*?\)\s*/g, ' ').trim();
    const prev = seen.get(key);
    if (!prev || a.areaKm2 > prev.areaKm2) seen.set(key, a);
  }
  // Drop near-duplicates (a wood inside a reserve, two halves of one park).
  const picked = [];
  for (const a of [...seen.values()].sort((x, y) => y.score - x.score)) {
    if (picked.some((p) => distKm(p, a) < Math.max(0.35, Math.min(p.radiusKm, 1.5)))) continue;
    picked.push(a);
    if (picked.length >= (mode === 'walk' ? 6 : 10)) break;
  }
  return picked.map((a) => ({
    id: `c${a.osm}`,
    kind: 'area',
    mode,
    name: a.name, type: a.type, emoji: a.emoji, label: a.label,
    lat: a.lat, lon: a.lon, radiusKm: a.radiusKm, areaKm2: a.areaKm2,
    distKm: a.distKm,
    driveMins: mode === 'drive' ? driveMinsFor(a.distKm) : null,
    walkToMins: mode === 'walk' ? Math.round((a.distKm * 1.3) / 0.08) : null,
  }));
}

export function sizeWord(areaKm2) {
  if (areaKm2 >= 5) return 'Huge';
  if (areaKm2 >= 1) return 'Big';
  if (areaKm2 >= 0.2) return 'Good-sized';
  return '';
}

// ---------- car parks ----------
export async function findParking(target, radiusKm = 0.3) {
  const r = Math.min(2.5, Math.max(0.7, radiusKm + 0.5));
  const fs = await nearest(target, ['amenity:parking'], r, 30);
  const options = fs.map((f) => {
    const [lon, lat] = f.geometry.coordinates;
    const p = f.properties || {};
    const d = distKm(target, { lat, lon });
    const named = !!p.name;
    return { name: p.name || 'Car park', lat, lon, d, rank: d - (named ? 0.25 : 0) };
  }).sort((a, b) => a.rank - b.rank);
  return options[0] || null;
}

// ---------- places to stop ----------
export const KINDS = {
  coffee: { emoji: '☕', label: 'Café' },
  pub: { emoji: '🍺', label: 'Pub' },
  bite: { emoji: '🥪', label: 'Cheap bite' },
  icecream: { emoji: '🍦', label: 'Ice cream' },
};

function classify(key, value) {
  if (value === 'cafe') return ['coffee', 'Café'];
  if (value === 'pub') return ['pub', 'Pub'];
  if (value === 'ice_cream') return ['icecream', 'Ice cream'];
  if (value === 'bakery') return ['bite', 'Bakery'];
  if (value === 'fast_food') return ['bite', 'Takeaway'];
  return null;
}

export async function nearbyStops(pt, radiusKm = 1.5) {
  const key = `syl.stops.${pt.lat.toFixed(3)},${pt.lon.toFixed(3)},${radiusKm}`;
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (cached && Date.now() - cached.at < 6 * 3600 * 1000) return cached.items;
  } catch { /* ignore */ }

  const feats = [
    ...await nearest(pt, ['amenity:cafe', 'amenity:pub'], radiusKm, 30),
    ...await nearest(pt, ['amenity:fast_food', 'shop:bakery', 'amenity:ice_cream'], radiusKm, 20),
  ];
  const seen = new Set();
  const items = [];
  for (const f of feats) {
    const p = f.properties || {};
    const c = classify(p.osm_key, p.osm_value);
    if (!c || !p.name || seen.has(c[0] + p.name)) continue;
    seen.add(c[0] + p.name);
    const [lon, lat] = f.geometry.coordinates;
    const d = distKm(pt, { lat, lon });
    items.push({ kind: c[0], label: c[1], name: p.name, lat, lon, distKm: d, mins: Math.max(1, Math.round((d * 1.3) / 0.08)), osmType: p.osm_type, osmId: p.osm_id, area: p.district || p.city || p.locality || '' });
  }
  items.sort((a, b) => a.distKm - b.distKm);
  if (items.length) try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), items })); } catch { /* full */ }
  return items;
}

// Website, opening hours and dog rules straight from OpenStreetMap.
export async function stopDetails(s) {
  const type = { N: 'node', W: 'way', R: 'relation' }[s.osmType];
  if (!type || !s.osmId) return {};
  const key = `syl.osm.${s.osmType}${s.osmId}`;
  try { const c = JSON.parse(sessionStorage.getItem(key) || 'null'); if (c) return c; } catch { /* ignore */ }
  try {
    const res = await fetch(`https://api.openstreetmap.org/api/0.6/${type}/${s.osmId}.json`);
    if (!res.ok) return {};
    const t = (await res.json()).elements?.[0]?.tags || {};
    let website = t.website || t['contact:website'] || t.url || '';
    if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
    if (website && !/^https?:\/\/[^\s]+$/i.test(website)) website = '';
    const out = {
      website,
      hours: t.opening_hours || '',
      dog: t.dog || '',
      outdoor: t.outdoor_seating || '',
      food: t.food || (t.cuisine ? 'yes' : ''),
    };
    try { sessionStorage.setItem(key, JSON.stringify(out)); } catch { /* full */ }
    return out;
  } catch { return {}; }
}

export const driveLink = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=driving`;
export const walkLink = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=walking`;
