// Places: search for a town, name a spot, and find nearby stops (all free, no keys).

export async function searchPlaces(q) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: q, count: '6', language: 'en', format: 'json' })}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('search');
  const j = await res.json();
  return (j.results || []).map((r) => ({
    name: r.name,
    detail: [r.admin1, r.country].filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

export async function nameForSpot(lat, lon) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?${new URLSearchParams({ format: 'jsonv2', lat, lon, zoom: '14', 'accept-language': 'en' })}`;
    const res = await fetch(url);
    if (!res.ok) throw 0;
    const a = (await res.json()).address || {};
    return a.suburb || a.village || a.town || a.neighbourhood || a.city_district || a.city || a.hamlet || a.county || 'Near you';
  } catch {
    return 'Near you';
  }
}

export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('unsupported'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => reject(e),
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60 * 1000 },
    );
  });
}

// ---------- Nearby stops via OpenStreetMap (Overpass) ----------
const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

async function overpass(server, query, timeout) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(server, { method: 'POST', body: new URLSearchParams({ data: query }), signal: ctrl.signal });
    if (!res.ok) throw new Error('busy');
    const j = await res.json(); // a broken mirror sends HTML, which throws here
    if (!Array.isArray(j.elements)) throw new Error('bad');
    return j.elements;
  } finally {
    clearTimeout(t);
  }
}

const PHOTON_TAGS = ['amenity:cafe', 'amenity:pub', 'amenity:fast_food', 'amenity:ice_cream', 'shop:bakery',
  'leisure:park', 'leisure:nature_reserve', 'tourism:viewpoint'];

async function photon(lat, lon, radius) {
  // Two at a time — Photon politely refuses if we ask for everything at once.
  const one = async (tag) => {
    try {
      const url = `https://photon.komoot.io/reverse?${new URLSearchParams({ lat, lon, osm_tag: tag, limit: '20', radius: String(radius / 1000), lang: 'en' })}`;
      const res = await fetch(url);
      if (!res.ok) return [];
      return (await res.json()).features || [];
    } catch { return []; }
  };
  const lists = [];
  for (let i = 0; i < PHOTON_TAGS.length; i += 2) {
    lists.push(...await Promise.all(PHOTON_TAGS.slice(i, i + 2).map(one)));
  }
  const feats = lists.flat();
  if (!feats.length) return null;
  // Reshape into the same form as Overpass results.
  return feats.filter((f) => f.properties?.name).map((f) => ({
    type: f.properties.osm_type === 'N' ? 'node' : 'way',
    lat: f.geometry.coordinates[1],
    lon: f.geometry.coordinates[0],
    tags: { name: f.properties.name, [f.properties.osm_key]: f.properties.osm_value },
  }));
}

export const KINDS = {
  coffee: { emoji: '☕', label: 'Café' },
  pub: { emoji: '🍺', label: 'Pub' },
  bite: { emoji: '🥪', label: 'Cheap bite' },
  icecream: { emoji: '🍦', label: 'Ice cream' },
  green: { emoji: '🌳', label: 'Green space' },
  view: { emoji: '🏞️', label: 'Viewpoint' },
};

function classify(t) {
  if (t.amenity === 'cafe') return ['coffee', 'Café'];
  if (t.amenity === 'pub') return ['pub', 'Pub'];
  if (t.amenity === 'bar') return ['pub', 'Bar'];
  if (t.amenity === 'ice_cream') return ['icecream', 'Ice cream'];
  if (t.shop === 'bakery') return ['bite', 'Bakery'];
  if (t.amenity === 'fast_food') return ['bite', t.cuisine ? `Takeaway · ${t.cuisine.split(';')[0].replace(/_/g, ' ')}` : 'Takeaway'];
  if (t.leisure === 'park') return ['green', 'Park'];
  if (t.leisure === 'nature_reserve') return ['green', 'Nature reserve'];
  if (t.leisure === 'garden') return ['green', 'Garden'];
  if (t.landuse === 'forest' || t.natural === 'wood') return ['green', 'Woods'];
  if (t.tourism === 'viewpoint') return ['view', 'Viewpoint'];
  if (t.tourism === 'picnic_site') return ['view', 'Picnic spot'];
  return null;
}

export function distanceM(aLat, aLon, bLat, bLon) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

// Straight-line distance × 1.3 for real paths, at an easy 4.8 km/h (80 m a minute).
export const walkMinutes = (m) => Math.max(1, Math.round((m * 1.3) / 80));

export async function nearbyStops(lat, lon, radius = 2200) {
  const key = `syl.stops.${lat.toFixed(3)},${lon.toFixed(3)}`;
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (cached && Date.now() - cached.at < 6 * 3600 * 1000) return cached.items;
  } catch { /* ignore */ }

  const a = `(around:${radius},${lat},${lon})`;
  const query = `[out:json][timeout:20];(
    nwr["amenity"~"^(cafe|pub|bar|fast_food|ice_cream)$"]["name"]${a};
    nwr["shop"="bakery"]["name"]${a};
    nwr["leisure"~"^(park|nature_reserve|garden)$"]["name"]${a};
    nwr["natural"="wood"]["name"]${a};
    nwr["tourism"~"^(viewpoint|picnic_site)$"]${a};
  );out center tags 250;`;

  // Free map servers get busy. Ask the detailed one (Overpass) first; if it's
  // slow, fall back to Photon, which is quicker but has a little less detail.
  let elements;
  try {
    elements = await Promise.any(SERVERS.map((s) => overpass(s, query, 9000)));
  } catch {
    elements = await photon(lat, lon, radius);
  }
  if (!elements) throw new Error('stops');

  const seen = new Set();
  const items = [];
  for (const el of elements) {
    const t = el.tags || {};
    const c = classify(t);
    if (!c) continue;
    if (t.garden_type === 'private' || t.access === 'private') continue;
    const pLat = el.lat ?? el.center?.lat, pLon = el.lon ?? el.center?.lon;
    if (pLat == null) continue;
    const name = t.name || c[1];
    const dedupe = `${c[0]}:${name}`;
    if (t.name && seen.has(dedupe)) continue;
    seen.add(dedupe);
    const dist = distanceM(lat, lon, pLat, pLon);
    items.push({
      kind: c[0],
      label: c[1],
      name,
      lat: pLat,
      lon: pLon,
      dist,
      mins: walkMinutes(dist),
      dog: ['yes', 'leashed', 'outside'].includes(t.dog),
      outdoor: t.outdoor_seating === 'yes',
      chain: !!t.brand,
      big: el.type !== 'node' && c[0] === 'green',
    });
  }
  items.sort((x, y) => x.dist - y.dist);
  try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), items })); } catch { /* full */ }
  return items;
}

export function directionsLink(p) {
  return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}&travelmode=walking`;
}
