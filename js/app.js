import { fetchWeather, summarise, describe, fmtTemp, fmtWind } from './weather.js';
import { searchPlaces, nameForSpot, getPosition, nearbyStops, directionsLink, KINDS } from './places.js';
import { context, packList, funIdeas, suggestRoute, SEASON_TEXT } from './advice.js';

// ---------- tiny helpers ----------
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
}

function defaultUnits() {
  const lang = (navigator.language || 'en-GB').toLowerCase();
  if (lang === 'en-us') return { temp: 'f', wind: 'mph' };
  if (lang === 'en-gb' || lang === 'en-ie') return { temp: 'c', wind: 'mph' };
  return { temp: 'c', wind: 'kmh' };
}

// ---------- state ----------
const state = {
  settings: load('syl.settings', { units: defaultUnits(), party: { partner: false, kids: false, dog: false }, length: 45, place: null }),
  weather: null,
  sum: null,
  ctx: null,
  stops: null,
  stopsError: false,
  filter: 'all',
  stopsShown: 8,
  ideaOffset: 0,
  fetchedAt: 0,
};
const S = state.settings;
const saveSettings = () => save('syl.settings', S);

// ---------- location ----------
async function useMyLocation(btn) {
  const original = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = 'Finding you…';
  try {
    const pos = await getPosition();
    const name = await nameForSpot(pos.lat, pos.lon);
    setPlace({ ...pos, name, gps: true });
  } catch (e) {
    toast(e && e.code === 1
      ? 'Location is switched off for this site — type your town instead.'
      : "Couldn't find you just now — try typing your town instead.");
  } finally {
    btn.disabled = false; btn.innerHTML = original;
  }
}

function setPlace(p) {
  S.place = { lat: p.lat, lon: p.lon, name: p.name, gps: !!p.gps };
  saveSettings();
  closeSheets();
  state.stops = null; state.stopsShown = 8;
  showPlan();
  window.scrollTo(0, 0);
  refresh();
}

async function runSearch(input, list) {
  const q = input.value.trim();
  if (q.length < 2) return;
  list.innerHTML = '<li class="muted small">Searching…</li>';
  try {
    const results = await searchPlaces(q);
    if (!results.length) { list.innerHTML = '<li class="muted small">No luck — try a nearby town or city.</li>'; return; }
    list.innerHTML = results.map((r, i) => `<li><button data-i="${i}">${esc(r.name)}<small>${esc(r.detail)}</small></button></li>`).join('');
    list.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const r = results[b.dataset.i]; setPlace(r); input.value = ''; list.innerHTML = '';
    }));
  } catch {
    list.innerHTML = '<li class="muted small">Search isn\'t working right now — check your signal.</li>';
  }
}

// Friendly round numbers for "walk this far, then turn back".
const halfWalk = () => ({ 30: 15, 45: 20, 60: 30 }[S.length] || Math.round(S.length / 2));

// ---------- views ----------
function showWelcome() { $('#welcome').hidden = false; $('#plan').hidden = true; $('#placeBtn').hidden = true; }
function showPlan() {
  $('#welcome').hidden = true; $('#plan').hidden = false;
  $('#placeBtn').hidden = false; $('#placeName').textContent = S.place.name;
}

async function refresh() {
  if (!S.place) return;
  $('#verdict').className = 'card verdict';
  $('#verdict').innerHTML = '<div class="skeleton">Checking the sky…</div>';
  try {
    state.weather = await fetchWeather(S.place.lat, S.place.lon);
    state.fetchedAt = Date.now();
  } catch {
    $('#verdict').innerHTML = `<div class="skeleton">Couldn't get the weather just now.<br><button class="btn btn-ghost" id="retryBtn" style="margin-top:.8rem">Try again</button></div>`;
    $('#retryBtn').addEventListener('click', refresh);
    return;
  }
  renderAll();
  loadStops();
}

async function loadStops() {
  state.stopsError = false;
  if (!state.stops) renderStops();
  try {
    state.stops = await nearbyStops(S.place.lat, S.place.lon);
  } catch {
    state.stops = [];
    state.stopsError = true;
  }
  renderStops();
  renderAdventure();
}

function renderAll() {
  if (!state.weather) return;
  state.sum = summarise(state.weather, S.length);
  state.ctx = context(state.weather, state.sum, S.party, S.length, S.units);
  renderVerdict();
  renderHours();
  renderSetup();
  renderAdventure();
  renderPack();
  renderIdeas();
  renderStops();
  renderWeek();
}

function renderVerdict() {
  const w = state.weather, s = state.sum, now = w.hours[0];
  const d = describe(now.code, now.isDay);
  const season = SEASON_TEXT[state.ctx.season];
  const n = walksThisWeek().length;
  const streak = n === 0 ? '' : `<p class="v-streak">👟 ${n} walk${n > 1 ? 's' : ''} this week — keep it going!</p>`;
  const el = $('#verdict');
  el.className = `card verdict ${s.mood}`;
  el.innerHTML = `
    <div class="v-top">
      <div class="v-emoji" aria-hidden="true">${d.emoji}</div>
      <div>
        <div class="v-temp">${fmtTemp(now.temp, S.units)}</div>
        <div class="v-feels muted">Feels like ${fmtTemp(now.feels, S.units)} · ${esc(d.text)}</div>
      </div>
    </div>
    <h1 class="v-headline">${esc(s.headline)}</h1>
    ${s.lines.map((l) => `<p class="v-line">${esc(l)}</p>`).join('')}
    <p class="v-line small">${season.emoji} ${season.name} in ${esc(S.place.name)}</p>
    ${streak}`;
}

function renderHours() {
  const w = state.weather, best = state.sum.best;
  $('#hours').innerHTML = w.hours.map((h, i) => {
    const d = describe(h.code, h.isDay);
    const rain = h.rainChance >= 10 ? `<div class="h-rain">💧 ${h.rainChance}%</div>` : '<div class="h-rain dry">Dry</div>';
    return `<div class="hour ${i === best ? 'best' : ''}" aria-label="${esc(h.label)}: ${esc(d.text)}, ${fmtTemp(h.temp, S.units)}, ${h.rainChance}% chance of rain, ${h.rating.word}">
      <div class="h-time">${esc(h.label)}</div>
      <div class="h-icon" aria-hidden="true">${d.emoji}</div>
      <div class="h-temp">${fmtTemp(h.temp, S.units)}</div>
      ${rain}
      <div class="h-wind">💨 ${fmtWind(h.wind, S.units)}</div>
      <span class="h-score ${h.rating.cls}">${h.rating.word}</span>
    </div>`;
  }).join('');
}

function renderSetup() {
  $$('#partyChips .chip').forEach((c) => c.setAttribute('aria-pressed', String(!!S.party[c.dataset.party])));
  $$('#lengthSeg button').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.len) === S.length)));
}

function renderAdventure() {
  if (!state.ctx) return;
  const body = $('#advBody');
  const half = halfWalk();
  let route = null;
  if (state.stops && state.stops.length) route = suggestRoute(state.ctx, state.stops);

  if (route) {
    body.innerHTML = `<div class="adv-route">${route.map((st) => `
      <div class="adv-step">
        <div class="adv-dot" aria-hidden="true">${st.emoji}</div>
        <div><p><strong>${esc(st.text)}</strong>${st.sub ? `<small>${esc(st.sub)}</small>` : ''}
        ${st.place ? `<small><a href="${directionsLink(st.place)}" target="_blank" rel="noopener">Directions</a></small>` : ''}</p></div>
      </div>`).join('')}</div>`;
  } else if (state.stops === null) {
    body.innerHTML = `<p class="muted">Looking for somewhere nice nearby…</p>`;
  } else {
    body.innerHTML = `<div class="adv-route">
      <div class="adv-step"><div class="adv-dot" aria-hidden="true">🏠</div><div><p><strong>Head out in any direction for ${half} minutes</strong><small>Pick the greenest-looking way</small></p></div></div>
      <div class="adv-step"><div class="adv-dot" aria-hidden="true">🔄</div><div><p><strong>Turn around and come back a different way</strong><small>Simple as that</small></p></div></div>
    </div>`;
  }
  const turn = new Date(Date.now() + half * 60000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('#turnBackNote').textContent = `Leave now and turn back around ${turn}.`;
}

function packedKey() { return `syl.packed.${new Date().toISOString().slice(0, 10)}`; }

function renderPack() {
  const groups = packList(state.ctx);
  const packed = new Set(load(packedKey(), []));
  const all = groups.flatMap((g) => g.items);
  const essentials = groups.slice(0, 2).flatMap((g) => g.items);
  const done = essentials.filter((i) => packed.has(i.id)).length;
  $('#packCount').textContent = done === essentials.length ? 'All set ✓' : `${done} of ${essentials.length}`;
  $('#packIntro').textContent = 'Nothing fancy — just the bits that make it nicer. Tap to tick off.';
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
    renderPack();
    if (essentials.every((i) => set.has(i.id)) && !essentials.every((i) => packed.has(i.id))) toast("All packed. Off you pop! 👟");
  }));
  void all;
}

function renderIdeas() {
  const ideas = funIdeas(state.ctx);
  const count = 4;
  const start = state.ideaOffset % ideas.length;
  const pick = [];
  for (let i = 0; i < Math.min(count, ideas.length); i++) pick.push(ideas[(start + i) % ideas.length]);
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

function renderStops() {
  const list = $('#stopList');
  const half = S.length / 2;
  $('#stopsIntro').textContent = `Within about ${halfWalk()} minutes' walk, so you can get there and back.`;
  $$('#stopFilters .chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.filter === state.filter)));

  if (state.stops === null) { list.innerHTML = '<li class="empty">Finding cafés, pubs and parks near you…</li>'; $('#moreStopsBtn').hidden = true; return; }
  const p = S.place;
  const mapSearch = (what) => `https://www.google.com/maps/search/${encodeURIComponent(what)}/@${p.lat},${p.lon},15z`;
  if (state.stopsError) {
    list.innerHTML = `<li class="empty">The map of nearby places is busy right now.<br><button class="btn btn-ghost" id="retryStops" style="margin:.6rem 0">Try again</button><br><a href="${mapSearch('cafe')}" target="_blank" rel="noopener">Search cafés on the map ↗</a> · <a href="${mapSearch('pub')}" target="_blank" rel="noopener">pubs ↗</a></li>`;
    $('#moreStopsBtn').hidden = true;
    $('#retryStops').addEventListener('click', () => { state.stops = null; loadStops(); });
    return;
  }
  const match = (s) => state.filter === 'all' || s.kind === state.filter
    || (state.filter === 'bite' && s.kind === 'icecream') || (state.filter === 'green' && s.kind === 'view');
  let items = state.stops.filter((s) => s.mins <= half + 2 && match(s));
  if (S.party.dog) items = [...items].sort((a, b) => (b.dog - a.dog) || (a.dist - b.dist));
  if (!items.length) {
    const what = { coffee: 'cafe', pub: 'pub', bite: 'bakery', green: 'park' }[state.filter] || 'cafe';
    list.innerHTML = `<li class="empty">Nothing like that within ${halfWalk()} minutes on our map.<br><a href="${mapSearch(what)}" target="_blank" rel="noopener">Check the map instead ↗</a></li>`;
    $('#moreStopsBtn').hidden = true;
    return;
  }
  list.innerHTML = items.slice(0, state.stopsShown).map((s) => `
    <li class="stop">
      <div class="stop-emoji" aria-hidden="true">${KINDS[s.kind].emoji}</div>
      <div>
        <span class="stop-name">${esc(s.name)}</span>
        <span class="stop-meta">${esc(s.label)} · ${s.mins} min walk${s.dog ? '<span class="stop-badge">🐕 Dogs welcome</span>' : ''}${s.outdoor ? '<span class="stop-badge">Outdoor seats</span>' : ''}</span>
      </div>
      <a class="stop-go" href="${directionsLink(s)}" target="_blank" rel="noopener" aria-label="Directions to ${esc(s.name)}">Go ›</a>
    </li>`).join('');
  $('#moreStopsBtn').hidden = items.length <= state.stopsShown;
}

// ---------- walks & week ----------
function weekStart() {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d;
}
function walksThisWeek() {
  const ws = weekStart().getTime();
  return load('syl.walks', []).filter((w) => w.start >= ws);
}
function renderWeek() {
  const walks = walksThisWeek();
  const ws = weekStart();
  const todayIdx = (new Date().getDay() + 6) % 7;
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
  $('#weekDots').innerHTML = days.map((d, i) => {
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

// ---------- walk timer ----------
const TIPS = [
  'Look up — what\'s in the trees?',
  'Shoulders down, deep breath in…',
  'Spot three things you\'ve never noticed before.',
  'Hear a bird? Merlin can tell you who it is.',
  'Say hello to a dog (ask first!).',
  'Slow down. There\'s no prize for finishing first.',
  'Find the best view and stop for a minute.',
];
let walkTimer = null;
const RING = 2 * Math.PI * 88;

function startWalk() {
  save('syl.activeWalk', { start: Date.now(), length: S.length, buzzed: false });
  openWalk();
}

function openWalk() {
  const a = load('syl.activeWalk', null);
  if (!a) return;
  $('#walk').hidden = false;
  document.body.style.overflow = 'hidden';
  $('#walkSub').textContent = `of ${a.length} min`;
  $('#walkTurn').textContent = new Date(a.start + a.length * 30000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const fg = $('#ringFg');
  fg.style.strokeDasharray = RING;
  tickWalk();
  clearInterval(walkTimer);
  walkTimer = setInterval(tickWalk, 1000);
}

function tickWalk() {
  const a = load('syl.activeWalk', null);
  if (!a) return;
  const secs = Math.floor((Date.now() - a.start) / 1000);
  const total = a.length * 60;
  const m = Math.floor(secs / 60), s = secs % 60;
  $('#walkTime').textContent = `${m}:${String(s).padStart(2, '0')}`;
  $('#ringFg').style.strokeDashoffset = RING * (1 - Math.min(1, secs / total));
  const tipIdx = Math.floor(secs / 25) % TIPS.length;
  if (secs >= total) {
    $('#walkKicker').textContent = 'You did it! 🎉';
    $('.walk-msg').textContent = 'Head home whenever you\'re ready';
    $('#walkTip').textContent = 'Every extra minute is a bonus.';
  } else if (secs >= total / 2) {
    $('#walkKicker').textContent = 'Halfway! 🔄';
    $('.walk-msg').innerHTML = 'Time to turn back';
    $('#walkTip').textContent = TIPS[tipIdx];
    if (!a.buzzed) { a.buzzed = true; save('syl.activeWalk', a); navigator.vibrate?.([200, 100, 200]); }
  } else {
    $('#walkKicker').textContent = secs < 60 ? 'Off you go!' : 'Enjoy it 🌿';
    $('.walk-msg').innerHTML = `Turn back at <span id="walkTurn">${new Date(a.start + a.length * 30000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>`;
    $('#walkTip').textContent = TIPS[tipIdx];
  }
}

function endWalk(record) {
  const a = load('syl.activeWalk', null);
  clearInterval(walkTimer);
  localStorage.removeItem('syl.activeWalk');
  $('#walk').hidden = true;
  document.body.style.overflow = '';
  if (!a || !record) return;
  const mins = Math.round((Date.now() - a.start) / 60000);
  if (mins < 3) { toast('That was a quick one! Walks over 3 minutes get counted.'); return; }
  const walks = load('syl.walks', []);
  walks.push({ start: a.start, mins });
  save('syl.walks', walks.slice(-200));
  const n = walksThisWeek().length;
  const cheers = ['Your legs thank you.', 'Fresh air: 1, sofa: 0.', 'That\'s the good stuff.', 'Brain: refreshed.'];
  $('#doneText').textContent = `${mins} minutes of fresh air. That's ${n} walk${n > 1 ? 's' : ''} this week. ${cheers[n % cheers.length]}`;
  $('#done').hidden = false;
  renderWeek();
  if (state.weather) renderVerdict();
}

// ---------- sheets ----------
function openSheet(id) { $(id).hidden = false; document.body.style.overflow = 'hidden'; }
function closeSheets() { $$('.sheet').forEach((s) => { s.hidden = true; }); document.body.style.overflow = ''; }

function renderSettings() {
  $$('#tempSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.temp === S.units.temp)));
  $$('#windSeg button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.wind === S.units.wind)));
}

// ---------- wire up ----------
function bind() {
  $('#useLocationBtn').addEventListener('click', (e) => useMyLocation(e.currentTarget));
  $('#sheetLocationBtn').addEventListener('click', (e) => useMyLocation(e.currentTarget));
  $('#welcomeSearch').addEventListener('submit', (e) => { e.preventDefault(); runSearch($('#welcomeSearchInput'), $('#welcomeResults')); });
  $('#sheetSearch').addEventListener('submit', (e) => { e.preventDefault(); runSearch($('#sheetSearchInput'), $('#sheetResults')); });

  $('#placeBtn').addEventListener('click', () => openSheet('#placeSheet'));
  $('#settingsBtn').addEventListener('click', () => { renderSettings(); openSheet('#settingsSheet'); });
  $$('.sheet').forEach((s) => s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('[data-close]')) closeSheets(); }));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheets(); });

  $$('#partyChips .chip').forEach((c) => c.addEventListener('click', () => {
    S.party[c.dataset.party] = !S.party[c.dataset.party];
    saveSettings(); renderAll();
  }));
  $$('#lengthSeg button').forEach((b) => b.addEventListener('click', () => {
    S.length = Number(b.dataset.len); state.stopsShown = 8;
    saveSettings(); renderAll();
  }));
  $$('#stopFilters .chip').forEach((c) => c.addEventListener('click', () => {
    state.filter = c.dataset.filter; state.stopsShown = 8; renderStops();
  }));
  $('#moreStopsBtn').addEventListener('click', () => { state.stopsShown += 8; renderStops(); });
  $('#moreIdeasBtn').addEventListener('click', () => { state.ideaOffset += 4; renderIdeas(); });

  $$('#tempSeg button').forEach((b) => b.addEventListener('click', () => { S.units.temp = b.dataset.temp; saveSettings(); renderSettings(); renderAll(); }));
  $$('#windSeg button').forEach((b) => b.addEventListener('click', () => { S.units.wind = b.dataset.wind; saveSettings(); renderSettings(); renderAll(); }));
  $('#resetBtn').addEventListener('click', () => {
    if (!confirm('Clear your place, settings and walk history from this phone?')) return;
    Object.keys(localStorage).filter((k) => k.startsWith('syl.')).forEach((k) => localStorage.removeItem(k));
    location.reload();
  });

  $('#startWalkBtn').addEventListener('click', startWalk);
  $('#finishWalkBtn').addEventListener('click', () => endWalk(true));
  $('#cancelWalkBtn').addEventListener('click', () => { if (confirm('Cancel this walk? It won\'t be counted.')) endWalk(false); });
  $('#doneBtn').addEventListener('click', () => { $('#done').hidden = true; });

  // Coming back to the app after a while? Get fresh weather.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.place && Date.now() - state.fetchedAt > 15 * 60 * 1000) refresh();
  });
}

function init() {
  bind();
  if (S.place) { showPlan(); refresh(); } else showWelcome();
  if (load('syl.activeWalk', null)) openWalk();
}

init();
