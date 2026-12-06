// Turn OpenStreetMap opening hours ("Mo-Fr 08:00-17:00; Sa,Su 09:00-17:00")
// into plain words like "Open when you get there (closes 5pm)".
// Only the common, simple formats are understood; anything else returns null
// and the app shows the original text with "check before you go".

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

function expandDays(spec) {
  const out = new Set();
  for (const raw of spec.split(',')) {
    const part = raw.trim();
    if (part === 'PH' || part === 'SH') continue; // public/school holidays: ignore
    const m = part.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?$/);
    if (!m) return null;
    const a = DAYS.indexOf(m[1]), b = m[2] ? DAYS.indexOf(m[2]) : a;
    for (let i = a; ; i = (i + 1) % 7) { out.add(i); if (i === b) break; }
  }
  return out;
}

// Returns 7 days (Monday first) of [openMinute, closeMinute] spans, or null.
export function parseHours(str) {
  if (!str) return null;
  const s = str.trim();
  if (s === '24/7') return Array.from({ length: 7 }, () => [[0, 1440]]);
  const week = Array.from({ length: 7 }, () => []);
  for (const raw of s.split(';')) {
    const rule = raw.trim();
    if (!rule) continue;
    const m = rule.match(/^([A-Za-z, -]+?)\s+(off|closed|[\d:,+ -]+)$/) || rule.match(/^()([\d:,+ -]+)$/);
    if (!m) return null;
    const days = m[1] ? expandDays(m[1].replace(/\s+/g, '')) : new Set([0, 1, 2, 3, 4, 5, 6]);
    if (!days) return null;
    const spans = [];
    if (!/off|closed/.test(m[2])) {
      for (const r of m[2].split(',')) {
        const t = r.trim().match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})\+?$/);
        if (!t) return null;
        const o = +t[1] * 60 + +t[2];
        let c = +t[3] * 60 + +t[4];
        if (c <= o) c += 1440; // past midnight
        spans.push([o, c]);
      }
    }
    for (const d of days) week[d] = spans; // later rules win, as in OSM
  }
  return week;
}

export function clockMin(m) {
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  const h12 = ((h + 11) % 12) + 1, ap = h < 12 ? 'am' : 'pm';
  return mm ? `${h12}:${String(mm).padStart(2, '0')}${ap}` : `${h12}${ap}`;
}

export function statusAt(str, when) {
  const week = parseHours(str);
  if (!week) return null;
  const d = (when.getDay() + 6) % 7;
  const min = when.getHours() * 60 + when.getMinutes();
  for (const [, c] of week[(d + 6) % 7]) if (c > 1440 && min < c - 1440) return { open: true, closes: c - 1440, left: c - 1440 - min };
  for (const [o, c] of week[d]) if (min >= o && min < c) return { open: true, closes: c % 1440, left: c - min };
  const later = week[d].filter(([o]) => o > min).sort((a, b) => a[0] - b[0])[0];
  if (later) return { open: false, opens: later[0] };
  return { open: false };
}

// Plain-English verdict for when you'll arrive. ok=false means probably shut.
export function hoursWords(str, arrive) {
  const s = statusAt(str, arrive);
  if (!s) return null;
  if (s.open && s.left < 30) return { ok: true, warn: true, text: `Closes at ${clockMin(s.closes)}, so don't dawdle` };
  if (s.open) return { ok: true, text: `Open when you get there (closes ${clockMin(s.closes)})` };
  if (s.opens != null) return { ok: false, text: `Not open yet when you'd get there (opens ${clockMin(s.opens)})` };
  return { ok: false, text: "Looks closed by the time you'd get there" };
}
