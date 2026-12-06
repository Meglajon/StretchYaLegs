// "I'm heading out" mode: timer, the route on a map with your live position,
// and (optionally) recording where you went so you can save it.

import { load, save, logWalk, walksThisWeek } from './store.js';
import { makeMap, drawRoute, fit, youAreHere } from './map.js';
import { pathKm, thin, distKm } from './geo.js';

const $ = (s) => document.querySelector(s);
const timeStr = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const TIPS = [
  "Look up. What's in the trees?",
  'Shoulders down, deep breath in…',
  "Spot three things you've never noticed before.",
  'Hear a bird? Merlin can tell you who it is.',
  'Say hello to a dog (ask first!).',
  "Slow down. There's no prize for finishing first.",
  'Find the best view and stop for a minute.',
];

let timer = null, watchId = null, map = null, here = null, follow = true;
let hooks = { toast: () => {}, onSaveTrack: () => {}, onFinished: () => {}, fmtDist: (km) => `${km.toFixed(1)} km` };
export const setWalkHooks = (h) => { hooks = { ...hooks, ...h }; };

export function startWalk({ length, route = null, name = 'My walk', loop = true }) {
  save('syl.activeWalk', { start: Date.now(), length, route: route ? thin(route, 1500) : null, loop, name, track: [], buzzed: false });
  open();
}

export function resumeWalk() {
  if (load('syl.activeWalk', null)) open();
}

function open() {
  const a = load('syl.activeWalk', null);
  if (!a) return;
  $('#walk').hidden = false;
  document.body.style.overflow = 'hidden';
  $('#walkSub').textContent = `of ${a.length} min`;
  const hasRoute = !!a.route;
  $('#walkMap').hidden = false;
  $('#walkNoRoute').hidden = true;
  follow = true;

  requestAnimationFrame(() => {
    if (map) { map.remove(); map = null; }
    const first = a.route ? { lat: a.route[0][0], lon: a.route[0][1] } : (a.track[0] ? { lat: a.track[0][0], lon: a.track[0][1] } : { lat: 54, lon: -2 });
    map = makeMap($('#walkMap'), first, 15);
    if (hasRoute) {
      drawRoute(map, a.route);
      fit(map, a.route, 24);
      setTimeout(() => { map?.invalidateSize(); fit(map, a.route, 24); }, 300); // after the screen settles
    }
    here = youAreHere(map);
    map.on('dragstart', () => { follow = false; });
    if (!hasRoute && !a.track.length) { $('#walkMap').hidden = true; $('#walkNoRoute').hidden = false; }
  });

  startGPS();
  tick();
  clearInterval(timer);
  timer = setInterval(tick, 1000);
}

function startGPS() {
  if (!navigator.geolocation) { $('#walkGps').textContent = 'No GPS on this device. The timer still works.'; return; }
  $('#walkGps').textContent = 'Finding you on the map…';
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = navigator.geolocation.watchPosition((pos) => {
    const { latitude: lat, longitude: lon, accuracy } = pos.coords;
    const a = load('syl.activeWalk', null);
    if (!a) return;
    if ($('#walkMap').hidden) { $('#walkMap').hidden = false; $('#walkNoRoute').hidden = true; map?.invalidateSize(); map?.setView([lat, lon], 16); }
    here?.move(lat, lon, follow);
    $('#walkGps').textContent = 'Keep this screen open to track your route. Tap here to re-centre.';
    if (accuracy <= 40) {
      const last = a.track[a.track.length - 1];
      if (!last || distKm({ lat: last[0], lon: last[1] }, { lat, lon }) * 1000 >= 10) {
        a.track.push([+lat.toFixed(6), +lon.toFixed(6)]);
        if (a.track.length > 4000) a.track = thin(a.track, 2000);
        save('syl.activeWalk', a);
      }
    }
  }, (err) => {
    $('#walkGps').textContent = err.code === 1 ? "Location is off, so we can't show you on the map. The timer still works." : 'Waiting for GPS…';
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}

function tick() {
  const a = load('syl.activeWalk', null);
  if (!a) return;
  const secs = Math.floor((Date.now() - a.start) / 1000);
  const total = a.length * 60;
  $('#walkTime').textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  $('#walkBar').style.width = `${Math.min(100, (secs / total) * 100)}%`;
  const halfAt = timeStr(a.start + a.length * 30000);
  const msg = $('#walkMsg');
  if (secs >= total) {
    msg.textContent = "That's your time! Head back whenever you're ready.";
  } else if (secs >= total / 2) {
    msg.textContent = a.route && a.loop ? "You're about halfway round 🔄" : 'Halfway! Time to turn back 🔄';
    if (!a.buzzed) { a.buzzed = true; save('syl.activeWalk', a); try { navigator.vibrate?.([200, 100, 200]); } catch { /* ignore */ } }
  } else if (a.route) {
    msg.textContent = `Follow the green line · halfway at ${halfAt}`;
  } else {
    msg.textContent = `Turn back at ${halfAt}`;
  }
  $('#walkTip').textContent = TIPS[Math.floor(secs / 25) % TIPS.length];
}

function stop() {
  clearInterval(timer);
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  $('#walk').hidden = true;
  document.body.style.overflow = '';
}

export function finishWalk(record) {
  const a = load('syl.activeWalk', null);
  stop();
  localStorage.removeItem('syl.activeWalk');
  if (!a || !record) return;
  const mins = Math.round((Date.now() - a.start) / 60000);
  if (mins < 3) { hooks.toast('That was a quick one! Walks over 3 minutes get counted.'); return; }
  const trackKm = a.track.length > 1 ? pathKm(a.track) : 0;
  logWalk({ start: a.start, mins, km: +trackKm.toFixed(2) });
  const n = walksThisWeek().length;
  const cheers = ['Your legs thank you.', 'Fresh air: 1, sofa: 0.', "That's the good stuff.", 'Brain: refreshed.'];
  const dist = trackKm >= 0.3 ? ` and about ${hooks.fmtDist(trackKm)}` : '';
  $('#doneText').textContent = `${mins} minutes of fresh air${dist}. That's ${n} walk${n > 1 ? 's' : ''} this week. ${cheers[n % cheers.length]}`;
  const canSave = !a.route && trackKm >= 0.3;
  $('#saveRecordedBtn').hidden = !canSave;
  $('#saveRecordedBtn').onclick = () => { $('#done').hidden = true; hooks.onSaveTrack({ coords: thin(a.track), km: trackKm, name: a.name }); };
  $('#done').hidden = false;
  hooks.onFinished();
}

export function bindWalkMode() {
  $('#finishWalkBtn').addEventListener('click', () => finishWalk(true));
  $('#cancelWalkBtn').addEventListener('click', () => { if (confirm("Cancel this walk? It won't be counted.")) finishWalk(false); });
  $('#doneBtn').addEventListener('click', () => { $('#done').hidden = true; });
  $('#walkGps').addEventListener('click', () => { follow = true; });
}
