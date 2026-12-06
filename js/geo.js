// Small geography helpers: distances, directions, route lengths, GPX files.

const R = 6371; // km
const rad = Math.PI / 180;

export function distKm(a, b) {
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function bearing(a, b) {
  const y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}

export function offset(p, brgDeg, km) {
  const d = km / R, b = brgDeg * rad, la = p.lat * rad, lo = p.lon * rad;
  const lat2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lon2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat2));
  return { lat: lat2 / rad, lon: ((lon2 / rad + 540) % 360) - 180 };
}

// coords are [[lat, lon], ...] throughout the app
export function pathKm(coords) {
  let km = 0;
  for (let i = 1; i < coords.length; i++) {
    km += distKm({ lat: coords[i - 1][0], lon: coords[i - 1][1] }, { lat: coords[i][0], lon: coords[i][1] });
  }
  return km;
}

// Thin out a track so it's light to store: keep points at least `stepM` apart.
export function thin(coords, max = 900) {
  if (coords.length <= max) return coords;
  let step = 10;
  let out = coords;
  while (out.length > max) {
    step *= 1.5;
    out = [coords[0]];
    let last = coords[0];
    for (const c of coords) {
      if (distKm({ lat: last[0], lon: last[1] }, { lat: c[0], lon: c[1] }) * 1000 >= step) { out.push(c); last = c; }
    }
    out.push(coords[coords.length - 1]);
  }
  return out;
}

// Easy walking pace: 4.5 km/h, plus a minute for every 10 m of climb.
export const kmForMins = (mins) => (mins / 60) * 4.5;
export const minsForKm = (km, ascentM = 0) => Math.round((km / 4.5) * 60 + ascentM / 10);

export const fmtKm = (km) => (km < 10 ? km.toFixed(1) : Math.round(km)) + ' km';
export const fmtMiles = (km) => (km / 1.609).toFixed(1) + ' miles';

export function parseGPX(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Not a GPX file');
  let pts = [...doc.getElementsByTagName('trkpt')];
  if (!pts.length) pts = [...doc.getElementsByTagName('rtept')];
  if (!pts.length) pts = [...doc.getElementsByTagName('wpt')];
  const coords = pts
    .map((p) => [Number(p.getAttribute('lat')), Number(p.getAttribute('lon'))])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
  if (coords.length < 2) throw new Error('No route in this file');
  const nameEl = doc.querySelector('trk > name, rte > name, metadata > name');
  return { name: nameEl ? nameEl.textContent.trim() : '', coords };
}

export function toGPX(name, coords) {
  const esc = (s) => String(s).replace(/[<&>"]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));
  const pts = coords.map(([la, lo]) => `      <trkpt lat="${la.toFixed(6)}" lon="${lo.toFixed(6)}"></trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Stretch Ya Legs" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${esc(name)}</name></metadata>
  <trk>
    <name>${esc(name)}</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>
</gpx>
`;
}

export function download(filename, text, type = 'application/gpx+xml') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
