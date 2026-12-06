// Building walking loops that prefer footpaths, tracks and parks over roads.
// Uses BRouter's hiking profile (free, no key), with a plain foot router as backup.

import { distKm, bearing, offset, pathKm } from './geo.js';

const OFFROAD = /highway=(footway|path|track|bridleway|steps|pedestrian)\b/;

async function brouter(points, profile = 'hiking-mountain') {
  const lonlats = points.map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join('|');
  const res = await fetch(`https://brouter.de/brouter?lonlats=${lonlats}&profile=${profile}&alternativeidx=0&format=geojson`);
  if (!res.ok) throw new Error('route');
  const f = (await res.json()).features[0];
  const p = f.properties;
  let total = 0, off = 0;
  for (const m of (p.messages || []).slice(1)) {
    const d = Number(m[3]) || 0;
    total += d;
    if (OFFROAD.test(m[9] || '')) off += d;
  }
  return {
    coords: f.geometry.coordinates.map((c) => [c[1], c[0]]),
    km: Number(p['track-length']) / 1000,
    ascent: Number(p['filtered ascend']) || 0,
    pathPct: total ? Math.round((off / total) * 100) : null,
  };
}

async function osrmFoot(points) {
  const pts = points.map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const res = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${pts}?overview=full&geometries=geojson`);
  if (!res.ok) throw new Error('route');
  const r = (await res.json()).routes[0];
  return { coords: r.geometry.coordinates.map((c) => [c[1], c[0]]), km: r.distance / 1000, ascent: 0, pathPct: null };
}

// Remove dead-end "spurs" where the route walks up a path and straight back
// down it again (that happens when a planning point lands at a dead end).
// `keep` is a point (a café) whose little detour must stay in.
function stripSpurs(coords, keep = null) {
  const near = (a, b) => distKm({ lat: a[0], lon: a[1] }, { lat: b[0], lon: b[1] }) < 0.006;
  const kept = (c) => keep && distKm({ lat: c[0], lon: c[1] }, keep) < 0.06;
  const out = [];
  for (const c of coords) {
    if (out.length >= 2 && near(c, out[out.length - 2]) && !kept(out[out.length - 1])) { out.pop(); continue; }
    if (out.length && near(c, out[out.length - 1])) continue;
    out.push(c);
  }
  return out;
}
export function trimSpurs(coords) {
  const out = stripSpurs(coords);
  return out.length > 10 ? out : coords;
}

// Tidy a route and measure how much of it is a real loop (1 = all loop,
// 0 = you walk out and come straight back the same way).
function tidy(r, keep = null) {
  const raw = stripSpurs(r.coords, keep);
  const loopKm = raw.length > 1 ? pathKm(raw) : 0;
  const loopiness = r.km ? Math.min(1, loopKm / r.km) : 0;
  if (raw.length <= 10) return { ...r, loopiness };
  return { ...r, coords: raw, ascent: r.ascent * (loopKm / r.km), km: loopKm, loopiness };
}
const shapeOf = (r) => (r.loopiness < 0.35 ? 'there-and-back' : 'loop');

export async function routeThrough(points) {
  try { return await brouter(points); } catch { /* try the backup */ }
  return osrmFoot(points);
}

// Slot a stop (a café or pub) into a list of planning points where it adds
// the least extra walking.
function insertVia(pts, via) {
  if (!via) return pts;
  let best = 1, cost = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const c = distKm(pts[i - 1], via) + distKm(via, pts[i]) - distKm(pts[i - 1], pts[i]);
    if (c < cost) { cost = c; best = i; }
  }
  return [...pts.slice(0, best), via, ...pts.slice(best)];
}

// A loop of about `km` from `start`. If there's a `target` (a wood, a park…)
// the loop heads into it; `turn` gives a different variation each time.
// `via` is a café or pub the walk should pass.
export async function buildLoop({ start, target = null, targetRadiusKm = 0.2, km, turn = 0, via = null }) {
  const d = target ? distKm(start, target) : 0;
  const swing = turn ? (turn % 2 ? 1 : -1) * 40 * Math.ceil(turn / 2) : 0;
  const baseTheta = target && d > 0.08 ? bearing(start, target) : 0;

  const circle = (theta, R) => {
    const C = offset(start, theta, R);
    return [start, offset(C, theta - 90, R), offset(C, theta, R), offset(C, theta + 90, R), start];
  };

  // Target too far for a simple circle: walk there, loop round it, walk back.
  if (target && d > 1.6 * (km / (2 * Math.PI * 1.15))) {
    const spare = km - 2 * d * 1.25;
    const theta = baseTheta + swing;
    if (spare < 0.6) {
      const r = await routeThrough(insertVia([start, target, start], via));
      return { ...r, shape: 'there-and-back' };
    }
    const rs = Math.max(0.12, Math.min(Math.max(targetRadiusKm * 0.7, 0.2), spare / (2 * Math.PI * 1.1)));
    const pts = [start, offset(target, theta - 110, rs), offset(target, theta, rs), offset(target, theta + 110, rs), start];
    const r = tidy(await routeThrough(insertVia(pts, via)), via);
    return { ...r, shape: shapeOf(r) };
  }

  // Otherwise a circle that heads towards the target (or tries a few directions).
  let R = km / (2 * Math.PI * 1.15);
  let best = null;
  const thetas = target ? [baseTheta + swing, baseTheta + swing + 60, baseTheta + swing - 60] : [0, 90, 180, 270].map((t) => t + turn * 45);
  for (const theta of thetas) {
    if (target && best && best.loopiness >= 0.5) break; // heading for the target worked: keep it
    let r = tidy(await routeThrough(insertVia(circle(theta, R), via)), via);
    if (Math.abs(r.km - km) / km > 0.25) {
      const R2 = R * Math.min(2, Math.max(0.5, km / r.km));
      r = tidy(await routeThrough(insertVia(circle(theta, R2), via)), via);
    }
    // Prefer the version with the most path, as long as it's roughly the right length.
    // Real loops, lots of path, and about the right length all count.
    const fit = (r.pathPct ?? 30) * 0.4 + r.loopiness * 50 - (Math.abs(r.km - km) / km) * 60;
    if (!best || fit > best.fit) best = { ...r, fit };
  }
  return { ...best, shape: shapeOf(best) };
}

export function pathWords(pct) {
  if (pct == null) return 'Mixed paths and pavements';
  if (pct >= 60) return 'Mostly paths and tracks';
  if (pct >= 30) return 'Mix of paths and pavements';
  return 'Mostly pavements and quiet roads';
}
