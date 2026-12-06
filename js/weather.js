// Weather: fetch from Open-Meteo (free, no key) and turn it into plain English.

const CODES = {
  0: ['Clear sky', '☀️', '🌙'],
  1: ['Mostly sunny', '🌤️', '🌙'],
  2: ['Sunny spells', '⛅', '☁️'],
  3: ['Cloudy', '☁️', '☁️'],
  45: ['Foggy', '🌫️'], 48: ['Icy fog', '🌫️'],
  51: ['Light drizzle', '🌦️', '🌧️'], 53: ['Drizzle', '🌦️', '🌧️'], 55: ['Heavy drizzle', '🌧️'],
  56: ['Freezing drizzle', '🌧️'], 57: ['Freezing drizzle', '🌧️'],
  61: ['Light rain', '🌦️', '🌧️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'],
  66: ['Freezing rain', '🌧️'], 67: ['Freezing rain', '🌧️'],
  71: ['Light snow', '🌨️'], 73: ['Snow', '🌨️'], 75: ['Heavy snow', '❄️'], 77: ['Snow grains', '🌨️'],
  80: ['Light showers', '🌦️', '🌧️'], 81: ['Showers', '🌧️'], 82: ['Heavy showers', '⛈️'],
  85: ['Snow showers', '🌨️'], 86: ['Heavy snow showers', '❄️'],
  95: ['Thunderstorms', '⛈️'], 96: ['Thunderstorms with hail', '⛈️'], 99: ['Thunderstorms with hail', '⛈️'],
};

export function describe(code, isDay = true) {
  const c = CODES[code] || ['Mixed weather', '🌥️'];
  return { text: c[0], emoji: (!isDay && c[2]) ? c[2] : c[1] };
}

export const isSnow = (code) => [71, 73, 75, 77, 85, 86].includes(code);
export const isStorm = (code) => [95, 96, 99].includes(code);

export async function fetchWeather(lat, lon) {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,is_day,precipitation',
    hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,uv_index,is_day',
    daily: 'sunrise,sunset',
    timezone: 'auto',
    past_days: '1',
    forecast_days: '2',
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!res.ok) throw new Error('weather');
  return shape(await res.json());
}

// Times from Open-Meteo are local to the place ("2026-12-06T14:00"), so we
// keep everything as those local strings / minutes and never mix in the
// phone's own clock. That way it works even if you look up somewhere else.
const toMin = (iso) => {
  const [d, t] = iso.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm] = t.split(':').map(Number);
  return Date.UTC(y, m - 1, day, hh, mm) / 60000;
};

export function clock(iso) {
  const [hh, mm] = iso.split('T')[1].split(':').map(Number);
  const h12 = ((hh + 11) % 12) + 1;
  const ap = hh < 12 ? 'am' : 'pm';
  return mm ? `${h12}:${String(mm).padStart(2, '0')}${ap}` : `${h12}${ap}`;
}

export function clockFromMin(min) {
  const d = new Date(min * 60000);
  return clock(d.toISOString().slice(0, 16));
}

function shape(j) {
  const H = j.hourly;
  const nowIso = j.current.time;
  const nowKey = nowIso.slice(0, 13);
  let idx = H.time.findIndex((t) => t.slice(0, 13) === nowKey);
  if (idx < 0) idx = 0;

  const hours = [];
  for (let i = 0; i < 4 && idx + i < H.time.length; i++) {
    const k = idx + i;
    hours.push({
      iso: H.time[k],
      label: i === 0 ? 'Now' : clock(H.time[k]),
      temp: i === 0 ? j.current.temperature_2m : H.temperature_2m[k],
      feels: i === 0 ? j.current.apparent_temperature : H.apparent_temperature[k],
      rainChance: H.precipitation_probability[k] ?? 0,
      rainMm: H.precipitation[k] ?? 0,
      code: i === 0 ? j.current.weather_code : H.weather_code[k],
      wind: H.wind_speed_10m[k],
      gust: H.wind_gusts_10m[k],
      uv: H.uv_index[k] ?? 0,
      isDay: !!(i === 0 ? j.current.is_day : H.is_day[k]),
    });
  }
  hours.forEach((h) => { h.score = scoreHour(h); h.rating = rate(h.score); });

  let recentRain = 0;
  for (let k = Math.max(0, idx - 12); k < idx; k++) recentRain += H.precipitation[k] || 0;

  const nowMin = toMin(nowIso);
  const suns = j.daily.time.map((d, i) => ({
    rise: j.daily.sunrise[i], set: j.daily.sunset[i],
    riseMin: toMin(j.daily.sunrise[i]), setMin: toMin(j.daily.sunset[i]),
  }));
  const today = suns.find((s) => s.rise.slice(0, 10) === nowIso.slice(0, 10)) || suns[1] || suns[0];
  const nextRise = suns.find((s) => s.riseMin > nowMin);

  return {
    nowIso, nowMin,
    month: Number(nowIso.slice(5, 7)) - 1,
    weekday: new Date(Date.UTC(...nowIso.slice(0, 10).split('-').map((n, i) => (i === 1 ? n - 1 : +n)))).getUTCDay(),
    hourOfDay: Number(nowIso.slice(11, 13)),
    lat: j.latitude,
    hours,
    recentRain,
    sunset: today.set, sunsetMin: today.setMin,
    sunrise: today.rise, sunriseMin: today.riseMin,
    nextSunrise: nextRise ? nextRise.rise : null,
    isDark: !j.current.is_day,
  };
}

function scoreHour(h) {
  let s = 100;
  s -= h.rainChance * 0.45;
  if (h.rainMm >= 2) s -= 30; else if (h.rainMm >= 0.5) s -= 14; else if (h.rainMm >= 0.1) s -= 5;
  if (h.gust >= 70) s -= 45; else if (h.wind >= 40 || h.gust >= 55) s -= 22; else if (h.wind >= 25) s -= 8;
  if (h.feels < -6) s -= 30; else if (h.feels < 1) s -= 12; else if (h.feels < 5) s -= 5;
  if (h.feels > 31) s -= 32; else if (h.feels > 27) s -= 14;
  if (!h.isDay) s -= 22;
  if (isStorm(h.code)) s -= 50;
  return Math.max(0, Math.min(100, Math.round(s)));
}

function rate(score) {
  if (score >= 80) return { word: 'Lovely', cls: 's-lovely' };
  if (score >= 62) return { word: 'Good', cls: 's-good' };
  if (score >= 42) return { word: 'Doable', cls: 's-ok' };
  return { word: 'Not great', cls: 's-meh' };
}

export function summarise(w, walkMins) {
  const hrs = w.hours;
  // Pick the best hour, with a nudge towards "now" — the best walk is the one you actually go on.
  let best = 0;
  hrs.forEach((h, i) => { if (h.score > hrs[best].score + (best === 0 ? 4 : 0)) best = i; });
  const now = hrs[0];
  const bestH = hrs[best];

  const maxRain = Math.max(...hrs.map((h) => h.rainChance));
  const firstWet = hrs.findIndex((h) => h.rainChance >= 50 || h.rainMm >= 0.5);
  const windy = Math.max(...hrs.map((h) => h.gust));
  const minutesToDark = w.sunsetMin - w.nowMin;

  let headline, mood;
  if (w.isDark) {
    mood = 'dark';
    headline = bestH.score >= 40
      ? 'Dark out — but a short evening stroll still counts'
      : 'Dark and grim — maybe a quick lap of the block';
  } else if (best === 0 && now.score >= 80) {
    mood = 'good';
    if (firstWet > 0) headline = 'Go now — before the rain';
    else if (now.code <= 1) headline = 'Lovely out. Get going!';
    else if (windy < 35) headline = 'Dry and calm — perfect walking weather';
    else headline = 'Dry out — good time to go';
  } else if (best === 0 && now.score >= 62) {
    mood = 'good'; headline = firstWet > 0 ? 'Good time to go — before the rain' : 'Good time to go now';
  } else if (best === 0 && now.score >= 42) {
    mood = 'ok'; headline = 'Fine for a walk with the right kit';
  } else if (best > 0 && bestH.score - now.score >= 8) {
    mood = bestH.score >= 62 ? 'good' : 'ok';
    headline = `Best time to go: around ${bestH.label}`;
  } else if (now.score >= 42) {
    mood = 'ok'; headline = 'Fine for a walk with the right kit';
  } else {
    mood = 'meh'; headline = "Not the nicest — but 30 minutes still beats none";
  }

  const lines = [];
  // Rain
  if (maxRain < 20 && firstWet < 0) lines.push('Dry for the next 3 hours.');
  else if (firstWet === 0) {
    const dryLater = hrs.findIndex((h, i) => i > 0 && h.rainChance < 30 && h.rainMm < 0.2);
    lines.push(dryLater > 0 ? `Wet right now, drying up around ${hrs[dryLater].label}.` : 'Wet now and staying damp — waterproof time.');
  } else if (firstWet > 0) lines.push(`Rain likely from around ${hrs[firstWet].label} — best to go before then.`);
  else lines.push(`Small chance of a shower (${maxRain}%) — probably fine.`);

  // Wind
  if (windy >= 70) lines.push('Very windy — avoid woods and the coast today.');
  else if (windy >= 50) lines.push('Gusty out there — hold onto your hat.');
  else if (windy >= 35) lines.push('A bit breezy.');

  // Daylight
  if (!w.isDark && minutesToDark > 0 && minutesToDark <= walkMins + 60) {
    lines.push(`Gets dark at ${clock(w.sunset)} — head out soon.`);
  } else if (w.isDark && w.nextSunrise) {
    lines.push(`Light again at ${clock(w.nextSunrise)}. Stick to lit paths tonight.`);
  }

  return { best, headline, mood, lines, maxRain, firstWet, windy, minutesToDark };
}

// ----- units -----
export function fmtTemp(c, units) {
  return units.temp === 'f' ? `${Math.round(c * 9 / 5 + 32)}°` : `${Math.round(c)}°`;
}
export function fmtWind(kmh, units) {
  return units.wind === 'mph' ? `${Math.round(kmh / 1.609)} mph` : `${Math.round(kmh)} km/h`;
}
