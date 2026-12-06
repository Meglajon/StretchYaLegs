import { fetchWeather, summarise, describe, fmtTemp, fmtWind } from './weather.js';
import { searchPlaces, nameForSpot, getPosition, findWalks, findParking, nearbyStops, sizeWord, driveKmFor, driveMinsFor, driveLink, walkLink, KINDS } from './discover.js';
import { buildLoop, pathWords } from './routing.js';
import { context, packList, funIdeas, SEASON_TEXT } from './advice.js';
import { distKm, kmForMins, minsForKm, pathKm, thin, parseGPX, toGPX, download } from './geo.js';
import { makeMap, pin, drawRoute, fit } from './map.js';
import { settings as S, saveSettings, load, save, myWalks, getWalk, addWalk, removeWalk, myPlaces, getPlace, addPlace, removePlace, walksThisWeek, weekStart } from './store.js';
import { startWalk, resumeWalk, bindWalkMode, setWalkHooks } from './walkmode.js';

// ---------- helpers ----------
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDist = (km) => (S.units.dist === 'km' ? `${km < 10 ? km.toFixed(1) : Math.round(km)} km` : `${(km / 1.609).toFixed(1)} miles`);

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
}

// ---------- state ----------
const state = {
  home: { weather: null, at: 0, key: '' },
  cands: new Map(),
  resultsKey: '',
  results: null,
  resultsError: false,
  view: null,        // the walk being looked at
  ideaOffset: 0,
};
try { JSON.parse(sessionStorage.getItem('syl.cands') || '[]').forEach(([k, v]) => state.cands.set(k, v)); } catch { /* ignore */ }
const rememberCands = (list) => {
  list.forEach((c) => state.cands.set(c.id, c));
  try { sessionStorage.setItem('syl.cands', JSON.stringify([...state.cands].slice(-80))); } catch { /* ignore */ }
};

// ---------- moving between screens ----------
const VIEWS = ['welcome', 'findView', 'walkView', 'mineView'];
let lastList = '#/';
function show(view) {
  VIEWS.forEach((v) => { $(`#${v}`).hidden = v !== view; });
  $('#tabbar').hidden = view === 'welcome';
  $('#credits').hidden = view === 'welcome';
  $$('#tabbar a').forEach((a) => a.classList.toggle('on', (a.dataset.tab === 'mine') === (view === 'mineView')));
}

function route() {
  if (!S.start) { show('welcome'); return; }
  const h = location.hash || '#/';
  if (h.startsWith('#/walk/')) { $('#backLink').href = lastList; openWalk(decodeURIComponent(h.slice(7))); }
  else if (h === '#/mine') { lastList = '#/mine'; show('mineView'); renderMine(); window.scrollTo(0, 0); }
  else { lastList = '#/'; show('findView'); renderFind(); }
}

// ---------- location ----------
async function useMyLocation(btn) {
  const original = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = 'Finding you…';
  try {
    const pos = await getPosition();
    const name = await nameForSpot(pos.lat, pos.lon);
    setStart({ ...pos, name });
  } catch (e) {
    toast(e && e.code === 1 ? 'Location is switched off for this site. Type your town instead.' : "Couldn't find you just now. Try typing your town instead.");
  } finally {
    btn.disabled = false; btn.innerHTML = original;
  }
}

function setStart(p) {
  S.start = { lat: p.lat, lon: p.lon, name: p.name };
  saveSettings();
  closeSheets();
  state.resultsKey = '';
  if (location.hash && location.hash !== '#/') location.hash = '#/';
  else route();
  window.scrollTo(0, 0);
}

async function runSearch(input, list, onPick) {
  const q = input.value.trim();
  if (q.length < 2) return;
  list.innerHTML = '<li class="muted small">Searching…</li>';
  try {
    const results = await searchPlaces(q);
    if (!results.length) { list.innerHTML = '<li class="muted small">No luck. Try a nearby town or city.</li>'; return; }
    list.innerHTML = results.map((r, i) => `<li><button type="button" data-i="${i}">${esc(r.name)}<small>${esc(r.detail)}</small></button></li>`).join('');
    list.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      onPick(results[b.dataset.i]); input.value = ''; list.innerHTML = '';
    }));
  } catch {
    list.innerHTML = '<li class="muted small">Search isn\'t working right now. Check your signal.</li>';
  }
}

// ---------- weather (the supporting act) ----------
async function homeWeather() {
  const key = `${S.start.lat.toFixed(2)},${S.start.lon.toFixed(2)}`;
  if (state.home.weather && state.home.key === key && Date.now() - state.home.at < 15 * 60 * 1000) return state.home.weather;
  const w = await fetchWeather(S.start.lat, S.start.lon);
  state.home = { weather: w, at: Date.now(), key };
  return w;
}

function hoursHTML(w, best) {
  return w.hours.map((h, i) => {
    const d = describe(h.code, h.isDay);
    const rain = h.rainChance >= 10 ? `<div class="h-rain">💧 ${h.rainChance}%</div>` : '<div class="h-rain dry">Dry</div>';
    return `<div class="hour ${i === best ? 'best' : ''}" aria-label="${esc(h.label)}: ${esc(d.text)}, ${fmtTemp(h.temp, S.units)}, ${h.rainChance}% chance of rain">
      <div class="h-time">${esc(h.label)}</div>
      <div class="h-icon" aria-hidden="true">${d.emoji}</div>
      <div class="h-temp">${fmtTemp(h.temp, S.units)}</div>
      ${rain}
      <div class="h-wind">${fmtWind(h.wind, S.units)}</div>
    </div>`;
  }).join('');
}

async function renderWeatherStrip() {
  try {
    const w = await homeWeather();
    const s = summarise(w, S.length);
    const now = w.hours[0];
    const d = describe(now.code, now.isDay);
    $('#wsIcon').textContent = d.emoji;
    $('#wsMain').textContent = `${fmtTemp(now.temp, S.units)} and ${d.text.toLowerCase()}. ${s.headline}`;
    $('#wsSub').textContent = s.lines.join(' ');
    $('#hours').innerHTML = hoursHTML(w, s.best);
  } catch {
    $('#wsMain').textContent = "Couldn't get the weather just now";
    $('#wsSub').textContent = 'Tap to try again';
    state.home.at = 0;
  }
}

// ---------- FIND ----------
function renderQuestions() {
  $('#startName').textContent = S.start.name;
  $$('#modeSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === S.mode)));
  $$('#driveSeg button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.drive) === S.drive)));
  $$('#lengthSeg button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.len) === S.length)));
  $$('#partyChips .chip').forEach((c) => c.setAttribute('aria-pressed', String(!!S.party[c.dataset.party])));
  $('#driveQ').hidden = S.mode !== 'drive';
}

function renderFind() {
  renderQuestions();
  renderWeatherStrip();
  renderWeek();
  loadResults();
}

const doorCand = () => ({
  id: 'door', kind: 'door', mode: 'walk', name: 'Loop from your door', emoji: '🔁', type: 'loop',
  label: 'Paths and quiet streets nearby', lat: S.start.lat, lon: S.start.lon,
});

async function loadResults() {
  const key = [S.start.lat.toFixed(3), S.start.lon.toFixed(3), S.mode, S.mode === 'drive' ? S.drive : S.length].join('|');
  if (key === state.resultsKey && (state.results || state.resultsError)) { renderResults(); return; }
  state.resultsKey = key;
  state.results = null; state.resultsError = false;
  renderResults();
  try {
    const list = await findWalks({ start: S.start, mode: S.mode, driveMins: S.drive, walkMins: S.length });
    if (key !== state.resultsKey) return; // the answers changed while we were looking
    rememberCands(list);
    state.results = list;
  } catch {
    if (key !== state.resultsKey) return;
    state.resultsError = true;
  }
  if (!$('#findView').hidden) renderResults();
}

function cardHTML(c) {
  let meta = [c.label];
  if (c.kind === 'area' && sizeWord(c.areaKm2)) meta.push(sizeWord(c.areaKm2));
  if (c.tag) meta = [c.tag, ...meta];
  let where = '';
  if (c.driveMins != null) where = c.distKm != null && c.distKm < 2 ? `🚶 Walkable, or ${c.driveMins} min drive` : `🚗 ${c.driveMins} min drive`;
  else if (c.walkToMins != null) where = c.walkToMins <= 2 ? '🚶 Right on your doorstep' : `🚶 ${c.walkToMins} min walk to get there`;
  else if (c.kind === 'door') where = '🚶 Starts and ends at your door';
  if (c.km) where += `${where ? ' · ' : ''}${fmtDist(c.km)}`;
  return `<li><a class="walk-card" href="#/walk/${encodeURIComponent(c.id)}">
    <span class="wc-emoji" aria-hidden="true">${c.emoji}</span>
    <span class="wc-body">
      <span class="wc-name">${esc(c.name)}</span>
      <span class="wc-meta">${esc(meta.join(' · '))}</span>
      ${where ? `<span class="wc-where">${esc(where)}</span>` : ''}
    </span>
    <span class="wc-go" aria-hidden="true">›</span>
  </a></li>`;
}

// Your own saved walks and places that fit today's answers.
function mineNearby() {
  const reachKm = S.mode === 'drive' ? driveKmFor(S.drive) * 1.2 : Math.max(1.2, kmForMins(S.length) * 0.45);
  const places = myPlaces().map((p) => ({ p, d: distKm(S.start, p) })).filter((x) => x.d <= reachKm).map(({ p, d }) => ({
    id: p.id, kind: 'place', name: p.name, emoji: '⭐', tag: 'Your place', label: p.note || 'Saved spot',
    driveMins: S.mode === 'drive' && d > 1 ? driveMinsFor(d) : null,
    walkToMins: S.mode === 'walk' || d <= 1 ? Math.round((d * 1.3) / 0.08) : null,
  }));
  const walks = myWalks().filter((w) => w.coords?.length).map((w) => ({ w, d: distKm(S.start, { lat: w.coords[0][0], lon: w.coords[0][1] }) }))
    .filter((x) => x.d <= reachKm).map(({ w, d }) => ({
      id: w.id, kind: 'saved', name: w.name, emoji: w.emoji || '⭐', tag: 'Your walk', label: w.label || 'Saved route', km: w.km,
      driveMins: d > 1.5 ? driveMinsFor(d) : null, walkToMins: d <= 1.5 ? Math.round((d * 1.3) / 0.08) : null,
    }));
  return [...walks, ...places];
}

function renderResults() {
  const list = $('#walkList');
  const mine = mineNearby();
  $('#resultsTitle').textContent = S.mode === 'drive' ? `Walks within a ${S.drive} min drive` : 'Walks from your door';
  if (state.results === null && !state.resultsError) {
    $('#resultsNote').textContent = '';
    list.innerHTML = mine.map(cardHTML).join('') + `<li class="loading"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span> ${S.mode === 'drive' ? 'Looking for woods, reserves, country parks and reservoirs…' : 'Looking for parks, woods and green bits nearby…'}</li>`;
    return;
  }
  const found = state.results || [];
  const extra = S.mode === 'walk' ? [doorCand()] : [];
  rememberCands(extra);
  const all = [...mine, ...extra, ...found];
  $('#resultsNote').textContent = all.length ? `${all.length} idea${all.length > 1 ? 's' : ''}` : '';
  let html = all.map(cardHTML).join('');
  if (state.resultsError || !found.length) {
    html += `<li class="empty">${state.resultsError ? 'The map service is busy right now.' : (S.mode === 'drive' ? "We couldn't find much within that drive. Try a longer drive?" : 'Not much green nearby on the map. Try "Happy to drive"?')}
      <br><button class="btn btn-ghost" id="retryResults" style="margin-top:.6rem">Try again</button></li>`;
  }
  list.innerHTML = html;
  $('#retryResults')?.addEventListener('click', () => { state.resultsKey = ''; loadResults(); });
}

// ---------- ONE WALK ----------
let wvMap = null, wvLayers = [];

function resolveWalk(id) {
  if (id === 'door') return doorCand();
  if (/^w[a-z0-9]+$/.test(id) && getWalk(id)) {
    const w = getWalk(id);
    return { ...w, kind: 'saved', emoji: w.emoji || '⭐', label: w.label || ({ gpx: 'Imported walk', recorded: 'Recorded walk' }[w.source] || 'Saved walk') };
  }
  if (/^p[a-z0-9]+$/.test(id) && getPlace(id)) {
    return { ...getPlace(id), kind: 'place', emoji: '⭐', label: 'Your place' };
  }
  return state.cands.get(id) || null;
}

async function openWalk(id, turn = 0) {
  const walk = resolveWalk(id);
  if (!walk) { location.hash = '#/'; return; }
  show('walkView');
  if (!turn) window.scrollTo(0, 0);
  const v = state.view = { id, walk, turn, route: null, start: null, parking: null, drive: false };
  state.ideaOffset = 0;

  $('#wvTag').textContent = `${walk.emoji} ${walk.label}`;
  $('#wvTitle').textContent = walk.kind === 'area' ? `${walk.name} walk` : walk.name;
  $('#wvFacts').innerHTML = '';
  $('#wvActions').innerHTML = '';
  $('#wvParking').hidden = true;
  $('#wvMapMsg').hidden = false;
  $('#wvMapMsg').textContent = walk.kind === 'saved' ? 'Loading your route…' : (walk.mode === 'drive' ? 'Finding the car park and a route on paths…' : 'Planning a route on paths…');
  if (!turn) {
    $('#wvWeatherLine').textContent = 'Checking…'; $('#wvHours').innerHTML = '';
    $('#packList').innerHTML = ''; $('#packCount').textContent = ''; $('#ideas').innerHTML = ''; $('#stopList').innerHTML = '';
  }

  // Map
  const center = walk.lat != null ? walk : (walk.coords ? { lat: walk.coords[0][0], lon: walk.coords[0][1] } : S.start);
  if (!wvMap) wvMap = makeMap($('#wvMap'), center, 14);
  wvMap.invalidateSize();
  wvLayers.forEach((l) => l.remove()); wvLayers = [];
  wvMap.setView([center.lat, center.lon], 14);

  const km = kmForMins(S.length);
  try {
    if (walk.kind === 'saved') {
      v.route = { coords: walk.coords, km: walk.km || pathKm(walk.coords), pathPct: walk.pathPct ?? null, ascent: walk.ascent || 0, shape: walk.loop === false ? 'line' : 'loop' };
      v.start = { lat: walk.coords[0][0], lon: walk.coords[0][1] };
      v.parking = walk.parking || null;
      v.drive = distKm(S.start, v.start) > 1.5;
    } else if (walk.kind === 'place') {
      v.start = { lat: walk.lat, lon: walk.lon };
      v.parking = { name: walk.name, lat: walk.lat, lon: walk.lon, mine: true, note: walk.note };
      v.drive = distKm(S.start, v.start) > 1.5;
      v.route = await buildLoop({ start: v.start, km, turn });
    } else if (walk.kind === 'door') {
      v.start = { lat: S.start.lat, lon: S.start.lon };
      v.route = await buildLoop({ start: v.start, km, turn });
    } else if (walk.mode === 'drive') {
      v.drive = true;
      v.parking = await findParking(walk, walk.radiusKm);
      if (state.view !== v) return;
      v.start = v.parking ? { lat: v.parking.lat, lon: v.parking.lon } : { lat: walk.lat, lon: walk.lon };
      const target = v.parking && distKm(v.parking, walk) > 0.08 ? walk : null;
      v.route = await buildLoop({ start: v.start, target, targetRadiusKm: walk.radiusKm, km, turn });
    } else {
      v.start = { lat: S.start.lat, lon: S.start.lon };
      v.route = await buildLoop({ start: v.start, target: walk, targetRadiusKm: walk.radiusKm, km, turn });
    }
  } catch {
    if (state.view !== v) return;
    $('#wvMapMsg').textContent = "Couldn't plan a route just now. Check your signal and try again.";
    renderWalkActions(v);
    renderWalkExtras(v);
    return;
  }
  if (state.view !== v) return;
  // With no car park, send people to where the route actually begins (it's on a path).
  if (v.drive && !v.parking && v.route?.coords?.length) v.start = { lat: v.route.coords[0][0], lon: v.route.coords[0][1] };
  renderWalkMap(v);
  renderWalkFacts(v);
  renderWalkActions(v);
  renderParking(v);
  if (!turn) renderWalkExtras(v);
}

function renderWalkMap(v) {
  $('#wvMapMsg').hidden = true;
  wvLayers.forEach((l) => l.remove()); wvLayers = [];
  wvMap.invalidateSize();
  const c = v.route.coords;
  wvLayers.push(drawRoute(wvMap, c));
  const startEmoji = v.parking ? '🅿️' : (v.walk.kind === 'door' || (!v.drive && v.walk.kind === 'area') ? '🏠' : '🚩');
  wvLayers.push(pin(c[0][0], c[0][1], startEmoji, 'start').addTo(wvMap));
  if (v.walk.kind === 'area') wvLayers.push(pin(v.walk.lat, v.walk.lon, v.walk.emoji, 'target').addTo(wvMap));
  fit(wvMap, c);
  setTimeout(() => { if (state.view === v) { wvMap.invalidateSize(); fit(wvMap, c); } }, 300);
}

function renderWalkFacts(v) {
  const r = v.route;
  const mins = minsForKm(r.km, r.ascent);
  const shape = r.shape === 'there-and-back' ? 'there and back' : (r.shape === 'line' ? 'route' : 'loop');
  const facts = [`🥾 ${fmtDist(r.km)} ${shape}`, `⏱️ About ${mins} min`];
  if (r.pathPct != null || v.walk.kind !== 'saved') facts.push(`🌿 ${pathWords(r.pathPct)}`);
  if (r.ascent >= 40) facts.push(`⛰️ ${Math.round(r.ascent)} m of climbing`);
  if (v.drive) facts.push(`🚗 About ${driveMinsFor(distKm(S.start, v.start))} min drive`);
  let html = facts.map((f) => `<span>${esc(f)}</span>`).join('');
  const off = mins - S.length;
  if (v.walk.kind !== 'saved' && Math.abs(off) > Math.max(10, S.length * 0.3)) {
    html += `<p class="small muted fact-note">${off > 0 ? 'A bit longer than you asked for. The paths here go the long way round.' : 'A bit shorter than you asked for. Add an extra lap if you fancy.'}</p>`;
  }
  $('#wvFacts').innerHTML = html;
}

function renderWalkActions(v) {
  const top = [];
  if (v.drive && v.start) top.push(`<a class="btn btn-ghost" href="${driveLink(v.start)}" target="_blank" rel="noopener">🚗 Directions to the ${v.parking ? 'car park' : 'start'}</a>`);
  if (v.route) top.push('<button class="btn btn-primary" data-act="go">👟 Start this walk</button>');
  const row = [];
  if (v.walk.kind !== 'saved') row.push('<button class="btn btn-ghost small-btn" data-act="turn">↻ Different route</button>');
  if (v.route && v.walk.kind !== 'saved') row.push('<button class="btn btn-ghost small-btn" data-act="save">⭐ Save</button>');
  if (v.route) row.push('<button class="btn btn-ghost small-btn" data-act="gpx">⬇️ GPX</button>');
  if (v.walk.kind === 'saved') row.push('<button class="btn btn-ghost small-btn" data-act="delete">🗑️ Delete</button>');
  $('#wvActions').innerHTML = `${top.join('')}<div class="btn-row">${row.join('')}</div>`;
  $$('#wvActions [data-act]').forEach((el) => el.addEventListener('click', () => walkAction(el.dataset.act, v)));
}

function walkAction(act, v) {
  const name = v.walk.kind === 'area' ? `${v.walk.name} loop` : v.walk.name;
  if (act === 'go') {
    startWalk({ length: v.walk.kind === 'saved' ? minsForKm(v.route.km, v.route.ascent) : S.length, route: v.route.coords, name, loop: v.route.shape !== 'line' });
  } else if (act === 'turn') {
    openWalk(v.id, v.turn + 1);
  } else if (act === 'save') {
    openNameSheet(name, (n, note) => {
      const w = addWalk({
        name: n, note, source: 'saved', emoji: v.walk.emoji, label: v.walk.label,
        coords: thin(v.route.coords), km: +v.route.km.toFixed(2), pathPct: v.route.pathPct, ascent: v.route.ascent,
        parking: v.parking ? { name: v.parking.name, lat: v.parking.lat, lon: v.parking.lon } : null,
      });
      toast('Saved to My walks ⭐');
      location.hash = `#/walk/${w.id}`;
    });
  } else if (act === 'gpx') {
    download(`${name.replace(/[^\w\- ]+/g, '').trim() || 'walk'}.gpx`, toGPX(name, v.route.coords));
  } else if (act === 'delete') {
    if (!confirm(`Delete "${v.walk.name}" from My walks?`)) return;
    removeWalk(v.walk.id);
    toast('Walk deleted');
    location.hash = '#/mine';
  }
}

function renderParking(v) {
  const box = $('#wvParking');
  if (v.walk.kind === 'saved' && v.walk.note) {
    box.hidden = false;
    box.innerHTML = `<h2>Your notes</h2><p>${esc(v.walk.note)}</p>${v.parking ? `<p class="small muted">🅿️ ${esc(v.parking.name)}</p>` : ''}`;
    return;
  }
  if (!v.drive) { box.hidden = true; return; }
  box.hidden = false;
  if (v.parking?.mine) {
    box.innerHTML = `<h2>🅿️ Park at your place</h2><p><strong>${esc(v.parking.name)}</strong></p>${v.parking.note ? `<p class="muted">${esc(v.parking.note)}</p>` : ''}`;
  } else if (v.parking) {
    box.innerHTML = `<h2>🅿️ Where to park</h2>
      <p><strong>${esc(v.parking.name)}</strong></p>
      <p class="small muted">From map data. Check the signs for charges and closing times.</p>`;
  } else {
    box.innerHTML = "<h2>🅿️ Parking</h2><p>No car park on the map right by here. Look for safe roadside parking near the start, and don't block gates.</p>";
  }
}

async function renderWalkExtras(v) {
  const start = v.start || S.start;
  let w;
  try {
    w = distKm(S.start, start) > 5 ? await fetchWeather(start.lat, start.lon) : await homeWeather();
  } catch { w = null; }
  if (state.view !== v) return;
  if (w) {
    const s = summarise(w, S.length);
    $('#wvWeatherLine').textContent = `${s.headline}. ${s.lines.join(' ')}`;
    $('#wvHours').innerHTML = hoursHTML(w, s.best);
    v.ctx = context(w, s, S.party, S.length, S.units, { drive: v.drive, pathPct: v.route?.pathPct });
    $('#wvWeatherTitle').textContent = `Weather there ${SEASON_TEXT[v.ctx.season].emoji}`;
    renderPack(v);
    renderIdeas(v);
  } else {
    $('#wvWeatherLine').textContent = "Couldn't get the weather just now.";
  }
  renderStops(v, start);
}

const packedKey = () => `syl.packed.${new Date().toISOString().slice(0, 10)}`;

function renderPack(v) {
  const groups = packList(v.ctx);
  const packed = new Set(load(packedKey(), []));
  const essentials = groups.slice(0, 2).flatMap((g) => g.items);
  const done = essentials.filter((i) => packed.has(i.id)).length;
  $('#packCount').textContent = done === essentials.length ? 'All set ✓' : `${done} of ${essentials.length}`;
  $('#packList').innerHTML = groups.filter((g) => g.items.length).map((g) => `
    <div class="pack-group">
      <h3>${esc(g.title)}</h3>
      ${g.items.map((i) => `
        <button class="pack-item" data-id="${i.id}" aria-pressed="${packed.has(i.id)}">
          <span class="pi-emoji" aria-hidden="true">${i.emoji}</span>
          <span><span class="pi-name">${esc(i.name)}</span><span class="pi-why">${esc(i.why)}</span></span>
          <span class="pi-tick" aria-hidden="true">✓</span>
        </button>`).join('')}
    </div>`).join('');
  $$('#packList .pack-item').forEach((b) => b.addEventListener('click', () => {
    const set = new Set(load(packedKey(), []));
    set.has(b.dataset.id) ? set.delete(b.dataset.id) : set.add(b.dataset.id);
    save(packedKey(), [...set]);
    renderPack(v);
    if (essentials.every((i) => set.has(i.id)) && !essentials.every((i) => packed.has(i.id))) toast('All packed. Off you pop! 👟');
  }));
}

function renderIdeas(v) {
  const ideas = funIdeas(v.ctx);
  const start = state.ideaOffset % ideas.length;
  const pick = [];
  for (let i = 0; i < Math.min(4, ideas.length); i++) pick.push(ideas[(start + i) % ideas.length]);
  $('#ideas').innerHTML = pick.map((i) => `
    <article class="idea">
      <div class="idea-emoji" aria-hidden="true">${i.emoji}</div>
      <div>
        ${i.tag ? `<span class="tag">${esc(i.tag)}</span>` : ''}
        <h3>${esc(i.title)}</h3>
        <p>${esc(i.text)}</p>
        ${i.link ? `<a href="${i.link}" target="_blank" rel="noopener">${esc(i.linkText)} ↗</a>` : ''}
      </div>
    </article>`).join('');
}

async function renderStops(v, start) {
  const list = $('#stopList');
  $('#stopsIntro').textContent = v.drive ? 'Near the car park. Handy for before or after.' : 'Near the start. Handy for before or after.';
  list.innerHTML = '<li class="empty">Looking for cafés and pubs…</li>';
  let items = [];
  try { items = await nearbyStops(start, v.drive ? 2.5 : 1.2); } catch { items = []; }
  if (state.view !== v) return;
  if (!items.length) {
    list.innerHTML = `<li class="empty">Nothing on our map close by. <a href="https://www.google.com/maps/search/cafe/@${start.lat},${start.lon},14z" target="_blank" rel="noopener">Check the map ↗</a></li>`;
    return;
  }
  list.innerHTML = items.slice(0, 8).map((s) => `
    <li class="stop">
      <div class="stop-emoji" aria-hidden="true">${KINDS[s.kind].emoji}</div>
      <div>
        <span class="stop-name">${esc(s.name)}</span>
        <span class="stop-meta">${esc(s.label)} · ${s.mins <= 25 ? `${s.mins} min walk` : `${fmtDist(s.distKm)} away`}</span>
      </div>
      <a class="stop-go" href="${s.mins <= 25 ? walkLink(s) : driveLink(s)}" target="_blank" rel="noopener" aria-label="Directions to ${esc(s.name)}">Go ›</a>
    </li>`).join('');
}

// ---------- MY WALKS ----------
function renderMine() {
  const walks = myWalks();
  const src = { gpx: 'Imported', recorded: 'Recorded', saved: 'Saved' };
  $('#myWalkList').innerHTML = walks.length ? walks.map((w) => `
    <li><a class="walk-card" href="#/walk/${w.id}">
      <span class="wc-emoji" aria-hidden="true">${w.emoji || '⭐'}</span>
      <span class="wc-body"><span class="wc-name">${esc(w.name)}</span>
      <span class="wc-meta">${fmtDist(w.km || pathKm(w.coords))} · ${src[w.source] || 'Saved'} ${new Date(w.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}</span></span>
      <span class="wc-go" aria-hidden="true">›</span></a></li>`).join('')
    : '<li class="empty">No walks yet. Save one you like, import a GPX file, or record your next walk.</li>';

  const places = myPlaces();
  $('#myPlaceList').innerHTML = places.length ? places.map((p) => `
    <li class="place-row">
      <span class="wc-emoji" aria-hidden="true">🅿️</span>
      <span class="wc-body"><span class="wc-name">${esc(p.name)}</span>${p.note ? `<span class="wc-meta">${esc(p.note)}</span>` : ''}
        <span class="place-acts">
          <a href="#/walk/${p.id}">🥾 Walk from here</a>
          <a href="${driveLink(p)}" target="_blank" rel="noopener">🚗 Directions</a>
          <button class="link-btn" data-del="${p.id}">Remove</button>
        </span>
      </span>
    </li>`).join('')
    : '<li class="empty">No places yet. Add your favourite car parks and starting spots.</li>';
  $$('#myPlaceList [data-del]').forEach((b) => b.addEventListener('click', () => {
    const p = getPlace(b.dataset.del);
    if (p && confirm(`Remove "${p.name}"?`)) { removePlace(p.id); renderMine(); }
  }));
}

async function importGPX(file) {
  try {
    const g = parseGPX(await file.text());
    const coords = thin(g.coords);
    const km = pathKm(g.coords);
    const first = { lat: coords[0][0], lon: coords[0][1] }, last = { lat: coords.at(-1)[0], lon: coords.at(-1)[1] };
    const w = addWalk({ name: g.name || file.name.replace(/\.gpx$/i, ''), source: 'gpx', emoji: '📂', label: 'Imported walk', coords, km: +km.toFixed(2), loop: distKm(first, last) < 0.4 });
    toast(`Imported "${w.name}" (${fmtDist(km)})`);
    location.hash = `#/walk/${w.id}`;
  } catch (e) {
    toast(e.message === 'full' ? "Your phone's storage for walks is full. Delete an old one first." : "Couldn't read that file. Is it a GPX file?");
  }
}

// ---------- sheets ----------
function openSheet(id) { $(id).hidden = false; document.body.style.overflow = 'hidden'; }
function closeSheets() { $$('.sheet').forEach((s) => { s.hidden = true; }); document.body.style.overflow = ''; }

let nameCb = null;
function openNameSheet(name, cb) {
  nameCb = cb;
  $('#walkName').value = name;
  $('#walkNote').value = '';
  openSheet('#nameSheet');
  setTimeout(() => $('#walkName').select(), 50);
}

function openStartSheet() {
  const places = myPlaces();
  $('#sheetPlaces').innerHTML = places.length ? `<h3>Your places</h3><ul class="search-results">${places.map((p) => `<li><button type="button" data-pid="${p.id}">⭐ ${esc(p.name)}${p.note ? `<small>${esc(p.note)}</small>` : ''}</button></li>`).join('')}</ul>` : '';
  $$('#sheetPlaces [data-pid]').forEach((b) => b.addEventListener('click', () => setStart(getPlace(b.dataset.pid))));
  openSheet('#startSheet');
}

let placeMap = null, placePin = null, placePos = null;
function openPlaceSheet() {
  $('#placeName').value = ''; $('#placeNote').value = '';
  openSheet('#placeSheet');
  if (!placeMap) {
    placeMap = makeMap($('#placeMap'), S.start, 13);
    placeMap.on('click', (e) => setPlacePin(e.latlng.lat, e.latlng.lng));
  }
  placeMap.invalidateSize();
  placeMap.setView([S.start.lat, S.start.lon], 13);
  if (placePin) { placePin.remove(); placePin = null; placePos = null; }
}
function setPlacePin(lat, lon) {
  placePos = { lat, lon };
  if (placePin) placePin.setLatLng([lat, lon]);
  else placePin = pin(lat, lon, '🅿️', 'start').addTo(placeMap);
}

function renderSettings() {
  $$('#distSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.dist === S.units.dist)));
  $$('#tempSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.temp === S.units.temp)));
  $$('#windSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.wind === S.units.wind)));
}

// ---------- week ----------
function renderWeek() {
  const walks = walksThisWeek();
  const ws = weekStart();
  const todayIdx = (new Date().getDay() + 6) % 7;
  $('#weekDots').innerHTML = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => {
    const from = ws.getTime() + i * 86400000, to = from + 86400000;
    const on = walks.some((w) => w.start >= from && w.start < to);
    return `<div class="wd ${on ? 'on' : ''} ${i === todayIdx ? 'today' : ''}"><div class="wd-dot">${on ? '🌿' : ''}</div>${d}</div>`;
  }).join('');
  const mins = walks.reduce((a, w) => a + w.mins, 0);
  const n = walks.length;
  $('#weekNote').textContent = n === 0
    ? "No walks logged yet this week. Today's a great day to start."
    : `${n} walk${n > 1 ? 's' : ''} and ${mins} minutes of fresh air this week. ${n >= 5 ? "You're smashing it." : n >= 3 ? 'Brilliant going.' : 'Nice start!'}`;
}

// ---------- wire up ----------
function bind() {
  $('#useLocationBtn').addEventListener('click', (e) => useMyLocation(e.currentTarget));
  $('#sheetLocationBtn').addEventListener('click', (e) => useMyLocation(e.currentTarget));
  $('#welcomeSearch').addEventListener('submit', (e) => { e.preventDefault(); runSearch($('#welcomeSearchInput'), $('#welcomeResults'), setStart); });
  $('#sheetSearch').addEventListener('submit', (e) => { e.preventDefault(); runSearch($('#sheetSearchInput'), $('#sheetResults'), setStart); });

  $('#startBtn').addEventListener('click', openStartSheet);
  $('#settingsBtn').addEventListener('click', () => { renderSettings(); openSheet('#settingsSheet'); });
  $$('.sheet').forEach((s) => s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('[data-close]')) closeSheets(); }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheets(); });

  const answer = () => { saveSettings(); renderQuestions(); loadResults(); renderWeatherStrip(); };
  $$('#modeSeg button').forEach((b) => b.addEventListener('click', () => { S.mode = b.dataset.mode; answer(); }));
  $$('#driveSeg button').forEach((b) => b.addEventListener('click', () => { S.drive = Number(b.dataset.drive); answer(); }));
  $$('#lengthSeg button').forEach((b) => b.addEventListener('click', () => { S.length = Number(b.dataset.len); answer(); }));
  $$('#partyChips .chip').forEach((c) => c.addEventListener('click', () => { S.party[c.dataset.party] = !S.party[c.dataset.party]; saveSettings(); renderQuestions(); }));

  $('#weatherStrip').addEventListener('click', () => {
    if (!state.home.weather) { renderWeatherStrip(); return; }
    const open = $('#hours').hidden;
    $('#hours').hidden = !open;
    $('#weatherStrip').setAttribute('aria-expanded', String(open));
  });
  $('#moreIdeasBtn').addEventListener('click', () => { if (state.view?.ctx) { state.ideaOffset += 4; renderIdeas(state.view); } });

  // My walks & places
  $('#gpxInput').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) importGPX(f); e.target.value = ''; });
  $('label[for="gpxInput"]').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#gpxInput').click(); } });
  $('#recordBtn').addEventListener('click', () => startWalk({ length: S.length, route: null, name: 'My recorded walk' }));
  $('#addPlaceBtn').addEventListener('click', openPlaceSheet);
  $('#placeHereBtn').addEventListener('click', async (e) => {
    const btn = e.currentTarget; const orig = btn.innerHTML; btn.innerHTML = 'Finding you…';
    try { const p = await getPosition(true); setPlacePin(p.lat, p.lon); placeMap.setView([p.lat, p.lon], 16); } catch { toast("Couldn't get your location. Tap the map instead."); }
    btn.innerHTML = orig;
  });
  $('#placeSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch($('#placeSearchInput'), $('#placeResults'), (r) => placeMap.setView([r.lat, r.lon], 14));
  });
  $('#savePlaceBtn').addEventListener('click', () => {
    if (!placePos) { toast('Tap the map to drop a pin first.'); return; }
    addPlace({ name: $('#placeName').value.trim() || 'My place', note: $('#placeNote').value.trim(), lat: placePos.lat, lon: placePos.lon });
    closeSheets();
    toast('Place saved ⭐');
    renderMine();
  });
  $('#saveWalkBtn').addEventListener('click', () => {
    const n = $('#walkName').value.trim() || 'My walk';
    closeSheets();
    try { nameCb?.(n, $('#walkNote').value.trim()); } catch (e) { toast(e.message === 'full' ? "Your phone's storage for walks is full." : "Couldn't save that walk."); }
  });

  // Settings
  $$('#distSeg button').forEach((b) => b.addEventListener('click', () => { S.units.dist = b.dataset.dist; saveSettings(); renderSettings(); route(); }));
  $$('#tempSeg button').forEach((b) => b.addEventListener('click', () => { S.units.temp = b.dataset.temp; saveSettings(); renderSettings(); route(); }));
  $$('#windSeg button').forEach((b) => b.addEventListener('click', () => { S.units.wind = b.dataset.wind; saveSettings(); renderSettings(); route(); }));
  $('#resetBtn').addEventListener('click', () => {
    if (!confirm('Clear your places, walks, settings and history from this phone?')) return;
    Object.keys(localStorage).filter((k) => k.startsWith('syl.')).forEach((k) => localStorage.removeItem(k));
    location.hash = '';
    location.reload();
  });

  bindWalkMode();
  setWalkHooks({
    toast,
    fmtDist,
    onFinished: () => { if (!$('#findView').hidden) renderWeek(); },
    onSaveTrack: (t) => openNameSheet('My walk', (n, note) => {
      const first = { lat: t.coords[0][0], lon: t.coords[0][1] }, last = { lat: t.coords.at(-1)[0], lon: t.coords.at(-1)[1] };
      const w = addWalk({ name: n, note, source: 'recorded', emoji: '⏺️', label: 'Recorded walk', coords: t.coords, km: +t.km.toFixed(2), loop: distKm(first, last) < 0.4 });
      toast('Saved to My walks ⭐');
      location.hash = `#/walk/${w.id}`;
    }),
  });

  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.start && !$('#findView').hidden && Date.now() - state.home.at > 15 * 60 * 1000) renderWeatherStrip();
  });
}

bind();
route();
resumeWalk();
