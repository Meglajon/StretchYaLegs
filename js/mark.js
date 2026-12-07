// "Mark my own route": build a route from points you choose, either by tapping
// the map or by pressing "Save where I am" as you walk. It only ever saves the
// points you add. Nothing is recorded in between, so we say exactly that.
// The line between two points follows footpaths (or is a straight line if you
// switch that off). The draft is kept on the phone, so it survives the screen
// going off or the page reloading.

import { load, save } from './store.js';
import { makeMap, drawRoute, fit, youAreHere } from './map.js';
import { routeThrough } from './routing.js';
import { distKm, pathKm, minsForKm } from './geo.js';

const $ = (s) => document.querySelector(s);
const L = () => window.L;
const KEY = 'syl.marking';

let map = null, line = null, marks = [], here = null, watchId = null, busy = false;
let hooks = { toast: () => {}, fmtDist: (km) => `${km.toFixed(1)} km`, onSave: () => {}, center: () => ({ lat: 54, lon: -2 }) };
export const setMarkHooks = (h) => { hooks = { ...hooks, ...h }; };

const draft = () => load(KEY, null) || { points: [], segs: [], paths: true, open: false };
const store = (d) => save(KEY, d);
export const markDraft = () => { const d = load(KEY, null); return d && d.points.length ? d : null; };

export function openMark() {
  const d = draft();
  d.open = true;
  store(d);
  $('#mark').hidden = false;
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => {
    if (!map) {
      const c = d.points.at(-1) || hooks.center();
      map = makeMap($('#markMap'), c, 15);
      map.on('click', (e) => addPoint({ lat: e.latlng.lat, lon: e.latlng.lng, src: 'tap' }));
      here = youAreHere(map);
    }
    map.invalidateSize();
    render(true);
    setTimeout(() => { map.invalidateSize(); render(true); }, 300);
  });
  watchHere();
}

export function closeMark() {
  const d = draft();
  d.open = false;
  store(d);
  $('#mark').hidden = true;
  document.body.style.overflow = '';
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

// Reopen the screen if the phone reloaded the page while you were marking.
export function resumeMark() {
  if (load(KEY, null)?.open) openMark();
}

function watchHere() {
  if (!navigator.geolocation || watchId != null) return;
  watchId = navigator.geolocation.watchPosition(
    (p) => here?.move(p.coords.latitude, p.coords.longitude, false),
    () => {},
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 },
  );
}

// The line from point i to point i+1.
async function segment(a, b, paths) {
  if (!paths || distKm(a, b) < 0.03) return [[a.lat, a.lon], [b.lat, b.lon]];
  try {
    const r = await routeThrough([a, b]);
    // If the "path" is a silly detour (no path nearby), a straight line is more honest.
    if (r.km > distKm(a, b) * 3 + 0.3) return [[a.lat, a.lon], [b.lat, b.lon]];
    return [[a.lat, a.lon], ...r.coords, [b.lat, b.lon]];
  } catch {
    return [[a.lat, a.lon], [b.lat, b.lon]];
  }
}

// Work out any missing segments, one at a time.
async function joinUp() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      const d = draft();
      const i = d.segs.length;
      if (i >= d.points.length - 1) break;
      render();
      const seg = await segment(d.points[i], d.points[i + 1], d.paths);
      const now = draft();
      // Only keep it if nothing changed underneath us (undo, clear, paths switch).
      if (now.segs.length === i && now.points.length > i + 1 && now.points[i + 1].at === d.points[i + 1].at && now.paths === d.paths) {
        now.segs.push(seg);
        store(now);
      }
    }
  } finally {
    busy = false;
    render();
  }
}

function coordsOf(d) {
  const out = [];
  d.segs.forEach((s, i) => out.push(...(i ? s.slice(1) : s)));
  return out;
}

function addPoint(p) {
  const d = draft();
  d.points.push({ lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), src: p.src, at: Date.now() });
  store(d);
  render();
  joinUp();
}

async function addHere(btn) {
  if (!navigator.geolocation) { hooks.toast("This phone can't share its location."); return; }
  const orig = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = 'Finding you…';
  try {
    const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 }));
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    addPoint({ lat, lon, src: 'here' });
    map.panTo([lat, lon]);
    hooks.toast(accuracy > 50 ? `Point saved, but GPS is rough here (within about ${Math.round(accuracy)} m)` : 'Point saved 📍');
  } catch (e) {
    hooks.toast(e && e.code === 1 ? 'Location is switched off for this site. You can still tap the map.' : "Couldn't get a GPS fix. Try again, or tap the map.");
  } finally {
    btn.disabled = false; btn.innerHTML = orig;
  }
}

function render(refit = false) {
  if (!map) return;
  const d = draft();
  line?.remove(); line = null;
  marks.forEach((m) => m.remove()); marks = [];
  const coords = coordsOf(d);
  if (coords.length > 1) line = drawRoute(map, coords);
  d.points.forEach((p, i) => {
    const first = i === 0;
    if (!first && distKm(p, d.points[0]) < 0.01) return; // back at the start: the 🚩 shows it
    const html = first ? '🚩' : (p.src === 'here' ? '📍' : String(i + 1));
    marks.push(L().marker([p.lat, p.lon], {
      icon: L().divIcon({ className: `wp ${first ? 'wp-first' : ''} ${p.src === 'here' ? 'wp-here' : ''}`, html: `<span>${html}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
      keyboard: false, interactive: false,
    }).addTo(map));
  });
  if (refit && d.points.length > 1) fit(map, d.points.map((p) => [p.lat, p.lon]), 40);
  else if (refit && d.points.length === 1) map.setView([d.points[0].lat, d.points[0].lon], 16);

  const n = d.points.length;
  const waiting = d.segs.length < n - 1;
  const km = coords.length > 1 ? pathKm(coords) : 0;
  let sum;
  if (!n) sum = 'Tap the map to add your first point, or save where you are.';
  else if (n === 1) sum = '1 point. Add the next one.';
  else sum = `${n} points · ${hooks.fmtDist(km)} · about ${minsForKm(km, 0)} min${waiting ? ' · joining up…' : ''}`;
  $('#markSum').textContent = sum;
  $('#markUndoBtn').disabled = !n;
  $('#markClearBtn').disabled = !n;
  $('#markLoopBtn').disabled = n < 2 || distKm(d.points[0], d.points[n - 1]) < 0.03;
  $('#markSaveBtn').disabled = n < 2 || waiting;
  $('#markPathsBtn').setAttribute('aria-pressed', String(d.paths));
  $('#markPathsBtn').textContent = d.paths ? '🌿 Follow paths: on' : '📏 Straight lines';
}

export function bindMark() {
  $('#markCloseBtn').addEventListener('click', () => {
    closeMark();
    if (markDraft()) hooks.toast('Your route so far is kept. Carry on any time from My walks.');
  });
  $('#markHereBtn').addEventListener('click', (e) => addHere(e.currentTarget));
  $('#markUndoBtn').addEventListener('click', () => {
    const d = draft();
    d.points.pop();
    d.segs = d.segs.slice(0, Math.max(0, d.points.length - 1));
    store(d); render(); joinUp();
  });
  $('#markClearBtn').addEventListener('click', () => {
    if (!confirm('Clear all your points and start the route again?')) return;
    const d = draft();
    store({ ...d, points: [], segs: [] }); render();
  });
  $('#markLoopBtn').addEventListener('click', () => {
    const d = draft();
    if (d.points.length) addPoint({ ...d.points[0], src: 'tap' });
  });
  $('#markPathsBtn').addEventListener('click', () => {
    const d = draft();
    store({ ...d, paths: !d.paths, segs: [] }); render(); joinUp();
  });
  $('#markSaveBtn').addEventListener('click', () => {
    const d = draft();
    const coords = coordsOf(d);
    if (d.points.length < 2 || coords.length < 2) return;
    const first = d.points[0], last = d.points.at(-1);
    hooks.onSave({
      coords, km: pathKm(coords), loop: distKm(first, last) < 0.2,
      done: () => { store({ points: [], segs: [], paths: d.paths, open: false }); },
    });
  });
}
