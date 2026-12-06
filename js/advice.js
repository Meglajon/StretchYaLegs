// Advice: season, what to take, fun ideas and a suggested little route.
// Rule of thumb for all wording: say it like a friend would, no jargon.

import { clock, isSnow, fmtTemp } from './weather.js';

export function seasonFor(month, lat) {
  const m = lat < 0 ? (month + 6) % 12 : month; // flip for the southern hemisphere
  if (m >= 2 && m <= 4) return 'spring';
  if (m >= 5 && m <= 7) return 'summer';
  if (m >= 8 && m <= 10) return 'autumn';
  return 'winter';
}

export const SEASON_TEXT = {
  spring: { emoji: '🌱', name: 'Spring' },
  summer: { emoji: '🌻', name: 'Summer' },
  autumn: { emoji: '🍂', name: 'Autumn' },
  winter: { emoji: '❄️', name: 'Winter' },
};

function uvWord(uv) {
  if (uv >= 8) return 'very high';
  if (uv >= 6) return 'high';
  return 'moderate';
}

// Build everything the pack list and ideas need from the weather + choices.
export function context(w, sum, party, length, units) {
  const win = w.hours.slice(0, Math.max(1, Math.ceil(length / 60) + 1)); // hours you'll actually be out
  const all = w.hours;
  const ctx = {
    w, sum, party, length, units,
    season: seasonFor(w.month, w.lat),
    minFeels: Math.min(...win.map((h) => h.feels)),
    maxFeels: Math.max(...win.map((h) => h.feels)),
    maxRain: Math.max(...all.map((h) => h.rainChance)),
    wetNow: win.some((h) => h.rainChance >= 45 || h.rainMm >= 0.3),
    rainAhead: sum.firstWet >= 0,
    maxWind: Math.max(...win.map((h) => h.wind)),
    maxUv: Math.max(...win.map((h) => h.uv)),
    muddy: w.recentRain >= 1.5,
    snow: all.some((h) => isSnow(h.code)),
    clear: [0, 1].includes(all[0].code),
    dark: w.isDark,
    darkSoon: !w.isDark && sum.minutesToDark > 0 && sum.minutesToDark <= length + 30,
    weekend: w.weekday === 0 || w.weekday === 6,
    sunday: w.weekday === 0,
    hour: w.hourOfDay,
  };
  ctx.cold = ctx.minFeels <= 4;
  ctx.chilly = ctx.minFeels <= 11;
  ctx.warm = ctx.maxFeels >= 20;
  ctx.hot = ctx.maxFeels >= 25;
  ctx.dry = !ctx.wetNow && ctx.maxRain < 35;
  return ctx;
}

export function packList(c) {
  const T = (v) => fmtTemp(v, c.units);
  const kids = c.party.kids, dog = c.party.dog;
  const wear = [], take = [], extra = [];

  // --- Wear ---
  if (c.minFeels <= 4) {
    wear.push({ id: 'coat', emoji: '🧥', name: 'Your warm coat', why: `Feels like ${T(c.minFeels)} out there.` });
    wear.push({ id: 'hat', emoji: '🧤', name: 'Hat, gloves and a scarf', why: 'Cold hands and ears spoil a walk fast.' });
  } else if (c.minFeels <= 11) {
    wear.push({ id: 'jacket', emoji: '🧥', name: 'A proper jacket', why: "It's chilly — you can always take it off once you warm up." });
  } else if (c.minFeels <= 17) {
    wear.push({ id: 'layer', emoji: '👕', name: 'A jumper or light layer', why: 'Fresh when you start, nice once you get going.' });
  } else if (c.hot) {
    wear.push({ id: 'cool', emoji: '👕', name: 'Light, loose clothes', why: "It's warm — dress for the shade, not the sun." });
  } else {
    wear.push({ id: 'tee', emoji: '👕', name: 'T-shirt weather', why: 'Maybe tie a light layer round your waist.' });
  }

  if (c.wetNow || c.maxRain >= 45) {
    const brolly = c.maxWind < 25 ? ' (or a brolly — not too windy today)' : '';
    const when = c.sum.firstWet > 0 ? `Rain's likely around ${c.w.hours[c.sum.firstWet].label}.` : 'Rain about today.';
    wear.push({ id: 'waterproof', emoji: '☔', name: `Waterproof jacket${brolly}`, why: when });
  }

  if (c.snow) {
    wear.push({ id: 'grip', emoji: '🥾', name: 'Boots with good grip', why: 'Snow and ice are slippy — take it slow.' });
  } else if (c.muddy || c.wetNow || c.season === 'winter' || c.season === 'autumn') {
    wear.push({ id: 'boots', emoji: '🥾', name: "Shoes you don't mind getting muddy", why: c.muddy ? "It's rained recently — paths could be squelchy." : 'Fields and park paths get muddy this time of year.' });
  } else {
    wear.push({ id: 'shoes', emoji: '👟', name: 'Comfy shoes', why: 'Trainers are perfect. No need for hiking boots.' });
  }
  if (kids && (c.wetNow || c.muddy)) wear.push({ id: 'wellies', emoji: '🌧️', name: 'Wellies for the kids', why: 'Puddles are the best bit. Embrace it.' });

  if (c.maxUv >= 3 && !c.dark) {
    wear.push({ id: 'shades', emoji: '🕶️', name: 'Sunglasses', why: `Sun's strong today (UV ${uvWord(c.maxUv)}).` });
  }
  if ((c.maxUv >= 5 || c.hot) && !c.dark) {
    wear.push({ id: 'cap', emoji: '🧢', name: 'A cap or sun hat', why: kids ? 'Especially for the little ones.' : 'Keeps the sun off your head and eyes.' });
  }
  if (c.dark || c.darkSoon) {
    wear.push({ id: 'bright', emoji: '🦺', name: 'Something bright or reflective', why: (kids || dog) ? 'So cars can see you — and the kids/dog too.' : 'So cars can see you once the light goes.' });
  }

  // --- Pop in your pocket or bag ---
  take.push({ id: 'phone', emoji: '📱', name: 'Phone (charged)', why: 'For photos, maps and the bird song app below.' });

  if (c.hot || c.maxFeels >= 17 || c.length >= 60 || kids) {
    take.push({ id: 'water', emoji: '💧', name: 'A bottle of water', why: c.hot ? "It's warm — sip little and often." : 'Handy to have, even on a short one.' });
  }
  if (dog) {
    take.push({ id: 'dogwater', emoji: '🐕', name: 'Water and a bowl for the dog', why: c.warm ? 'Dogs overheat fast. Check pavements aren’t too hot for paws.' : 'Dogs get thirstier than we do.' });
    take.push({ id: 'poobags', emoji: '🛍️', name: 'Poo bags', why: 'Always one more than you think.' });
    take.push({ id: 'treats', emoji: '🦴', name: 'Lead and a few treats', why: 'Livestock or busy roads? Lead on.' });
    if (c.wetNow || c.muddy) take.push({ id: 'towel', emoji: '🧺', name: 'Old towel by the door', why: 'For muddy paws when you get back.' });
  }
  if (kids) {
    take.push({ id: 'kidsnacks', emoji: '🍎', name: 'Snacks for the kids', why: 'A snack stop keeps little legs going. Bribery works.' });
    take.push({ id: 'wipes', emoji: '🧻', name: 'Wipes or tissues', why: 'Sticky fingers, muddy knees, runny noses…' });
  } else if (c.length >= 60) {
    take.push({ id: 'snack', emoji: '🍫', name: 'A little snack', why: 'An apple, cereal bar or a bit of chocolate.' });
  }
  if (c.cold && (kids || c.length >= 45)) {
    take.push({ id: 'flask', emoji: '☕', name: 'A flask of something hot', why: 'Hot chocolate halfway round = instant hero.' });
  }
  if (c.maxUv >= 3 && !c.dark) {
    take.push({ id: 'suncream', emoji: '🧴', name: 'Sun cream', why: `UV is ${uvWord(c.maxUv)} — even if it feels cool.` });
  }
  if (c.dark || c.darkSoon) {
    take.push({ id: 'torch', emoji: '🔦', name: 'A torch (or phone torch)', why: c.dark ? "It's dark — stick to lit paths." : `It gets dark at ${clock(c.w.sunset)}.` });
  }
  take.push({ id: 'money', emoji: '💳', name: 'Card or a bit of cash', why: 'For a coffee, an ice cream or a cheeky pub stop.' });
  if (c.season === 'spring' || c.season === 'summer') {
    take.push({ id: 'hayfever', emoji: '🤧', name: 'Hay fever tablets (if you need them)', why: 'Pollen can be high this time of year.' });
  }

  // --- Nice extras ---
  if (!c.dark) extra.push({ id: 'binos', emoji: '🔭', name: 'Binoculars', why: c.season === 'spring' || c.season === 'autumn' ? 'Birds are busy this time of year — great for spotting.' : 'Birds, boats, views — all better up close.' });
  if (kids && c.season === 'autumn') extra.push({ id: 'treasure', emoji: '🌰', name: 'A small bag for treasures', why: 'Conkers, pine cones, the perfect leaf…' });
  if (c.warm && c.dry && c.length >= 45) extra.push({ id: 'blanket', emoji: '🧺', name: 'A blanket to sit on', why: 'Perfect for a sit down halfway.' });
  if (c.cold && !kids) extra.push({ id: 'handwarm', emoji: '🔥', name: 'Hand warmers', why: 'Small, cheap, very cosy.' });

  return [
    { title: 'Wear', items: wear },
    { title: 'Pop in your pocket or bag', items: take },
    { title: 'Nice extras', items: extra },
  ];
}

// ---------- Fun ideas ----------
// weight: higher = more relevant right now. Things tied to this exact moment win.
export function funIdeas(c) {
  const kids = c.party.kids, dog = c.party.dog;
  const m = c.w.lat < 0 ? (c.w.month + 6) % 12 : c.w.month;
  const ideas = [];
  const add = (weight, idea) => ideas.push({ weight, ...idea });

  add(c.dark ? 2 : c.season === 'spring' ? 9 : 6, {
    id: 'merlin', emoji: '🐦', tag: c.season === 'spring' ? 'Peak birdsong' : 'Try this',
    title: 'Find out which birds are singing',
    text: 'The free Merlin Bird ID app listens through your phone and tells you who\'s singing. Weirdly addictive.',
    link: 'https://merlin.allaboutbirds.org/', linkText: 'Get Merlin (free)',
  });
  if (!c.dark) add(5, { id: 'binos', emoji: '🔭', title: 'Bring the binoculars', text: 'Pick a tree or a pond, stand still for two minutes, and see who turns up.' });

  if (c.cold) add(7, { id: 'hotchoc', emoji: '☕', title: 'Walk to a hot chocolate', text: 'Pick a café 15 minutes away, warm up, then wander back. Walk done, treat earned.' });
  else add(6, { id: 'coffee', emoji: '☕', title: 'Walk to a coffee', text: 'Pick a café 15 minutes away, grab a drink, wander back. That\'s your walk done.' });

  if (c.hour >= 11 && c.hour <= 14) add(7, { id: 'lunch', emoji: '🥪', title: 'Lunch on a bench', text: 'Grab a sandwich or pasty from a bakery and eat it somewhere with a view. Cheaper than a café, and way nicer than your desk.' });
  if (c.sunday && c.hour >= 11 && c.hour <= 16) add(8, { id: 'roast', emoji: '🍖', tag: "It's Sunday", title: 'Walk off (or walk to) a Sunday roast', text: 'Lots of pubs do a roast. Walk there, or walk after — either way you\'ve earned it.' });
  else if (c.hour >= 16 || c.weekend) add(5, { id: 'pub', emoji: '🍺', title: 'Finish at the pub', text: 'A walk that ends at a pub is still a walk. Plenty welcome dogs and muddy boots.' });

  if (c.warm && c.dry) add(7, { id: 'icecream', emoji: '🍦', title: 'Ice cream stop', text: 'Is it even a summer walk without one?' });
  if (c.warm && c.dry && c.length >= 45) add(6, { id: 'picnic', emoji: '🧺', title: 'Mini picnic', text: 'Pack a few bits, find a patch of grass, sit down for ten minutes. Touch grass, literally.' });

  const toDark = c.sum.minutesToDark;
  if (!c.dark && toDark > 20 && toDark <= 150) add(9, { id: 'sunset', emoji: '🌅', tag: 'Today', title: 'Catch the sunset', text: `Sunset's at ${clock(c.w.sunset)}. Time your walk so you're somewhere with a view.` });
  if (c.dark && c.clear) add(9, { id: 'stars', emoji: '✨', tag: 'Clear tonight', title: 'Look up', text: 'Find a spot away from streetlights, give your eyes 10 minutes, and the stars come out.' });

  if (kids && (c.wetNow || c.muddy)) add(8, { id: 'puddles', emoji: '💦', title: 'Puddle jumping contest', text: 'Biggest splash wins. Wellies on, dignity off.' });
  if (c.snow) add(10, { id: 'snow', emoji: '⛄', tag: 'Snow!', title: 'Snow walk', text: 'Snow angels, a mini snowman, or just the crunch underfoot. It won\'t last — go!' });
  if (c.wetNow && !kids) add(4, { id: 'rain', emoji: '🌧️', title: 'Embrace the drizzle', text: 'Woods are lovely and sheltered in the rain, and you\'ll have the paths to yourself.' });

  if (c.season === 'autumn') add(8, { id: 'leaves', emoji: '🍂', tag: 'Autumn', title: kids ? 'Leaf & conker hunt' : 'Kick through the leaves', text: kids ? 'Who can find the reddest leaf, the shiniest conker, the biggest pine cone?' : 'Find the crunchiest pile. Nobody\'s watching.' });
  if (c.season === 'spring') add(8, { id: 'spring', emoji: '🌸', tag: 'Spring', title: 'Spot the signs of spring', text: 'Blossom, ducklings, bluebells, lambs, buds on the trees — how many can you tick off?' });
  if (c.season === 'winter' && c.minFeels <= 2 && !c.dark) add(8, { id: 'frost', emoji: '🕸️', tag: 'Frosty', title: 'Hunt for frosty spider webs', text: 'On cold mornings they look like lace. Crunchy frozen puddles are a bonus.' });
  if (c.season === 'winter') add(c.dark || c.darkSoon ? 9 : 3, { id: 'lights', emoji: '💡', title: 'Twinkly lights walk', text: 'Wrap up and wander round the streets after dark spotting the best lights and decorations.' });
  if (m === 7 || m === 8) add(8, { id: 'berries', emoji: '🫐', tag: 'Late summer', title: 'Blackberry picking', text: 'Hedgerows are full of them. Pick higher up (above dog height!) and wash before eating.' });
  if (c.season === 'summer' || c.season === 'spring') add(6, { id: 'seek', emoji: '🌼', title: 'Name that flower', text: 'The free Seek app (by iNaturalist) identifies plants and bugs just by pointing your camera.', link: 'https://www.inaturalist.org/pages/seek_app', linkText: 'Get Seek (free)' });

  if (kids && !c.dark) add(6, { id: 'geocache', emoji: '🗺️', title: 'Real treasure hunt', text: 'Geocaching is a free app showing little hidden boxes near you. Kids love finding them.', link: 'https://www.geocaching.com/play', linkText: 'How geocaching works' });
  if (kids && !c.dark) add(5, { id: 'iSpy', emoji: '👀', title: 'Nature I-spy', text: 'A squirrel, a feather, something red, a bird\'s nest, a funny-shaped cloud…' });
  if (dog) add(5, { id: 'dogpick', emoji: '🐾', title: 'Let the dog choose', text: 'At each corner, let them pick the way (within reason). New smells for them, new streets for you.' });
  if (c.party.partner) add(4, { id: 'talk', emoji: '💬', title: 'Phones in pockets', text: 'Walking side by side is the best place for a proper chat. Save the scrolling for later.' });

  if (!c.dark) add(4, { id: 'photo', emoji: '📸', title: 'Five-colour photo challenge', text: 'Snap something red, yellow, green, blue and white before you get home.' });
  if (c.dark) add(6, { id: 'nightwalk', emoji: '🌙', title: 'Night-time senses walk', text: 'Things sound different after dark. Listen for owls, smell the chimneys, spot lit-up windows.' });
  add(3, { id: 'newway', emoji: '🔀', title: 'Turn left for once', text: 'Take a street or path you\'ve never been down. Getting a little bit lost (safely) is half the fun.' });
  add(3, { id: 'listen', emoji: '👂', title: 'Two quiet minutes', text: 'Stop somewhere, close your eyes, and count how many different sounds you can hear.' });

  // Shuffle a little each day so it doesn't always feel the same.
  const seed = Number(c.w.nowIso.slice(0, 10).replace(/-/g, ''));
  const jitter = (s) => { let h = seed; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 1000; return h / 1000; };
  return ideas.sort((a, b) => (b.weight + jitter(b.id)) - (a.weight + jitter(a.id)));
}

// ---------- A simple suggested route ----------
export function suggestRoute(c, stops) {
  const half = c.length / 2;
  const inReach = stops.filter((s) => s.mins <= half);
  const greens = inReach.filter((s) => (s.kind === 'green' || s.kind === 'view') && s.mins >= half * 0.3);

  const wantPub = c.hour >= 16 || (c.sunday && c.hour >= 11);
  const wantIce = c.warm && c.dry;
  const wantLunch = c.hour >= 11 && c.hour <= 14;
  const treatKinds = wantIce ? ['icecream', 'coffee'] : wantPub ? ['pub', 'coffee'] : wantLunch ? ['bite', 'coffee'] : ['coffee', 'bite'];
  const treats = inReach.filter((s) => treatKinds.includes(s.kind));
  const treatWord = (s) => ({ coffee: c.cold ? 'hot chocolate' : 'coffee', pub: 'drink', bite: 'bite to eat', icecream: 'ice cream' }[s.kind] || 'treat');

  // Prefer a green space roughly 40% of the walk away, with a treat stop near it.
  if (greens.length) {
    const target = half * 0.8;
    const g = [...greens].sort((a, b) => Math.abs(a.mins - target) - Math.abs(b.mins - target) || (b.big - a.big))[0];
    let t = null;
    if (treats.length) {
      t = [...treats].sort((a, b) => (a.dist + dist(a, g)) - (b.dist + dist(b, g)))[0];
      if (walk(t, g) > half * 0.7) t = null;
    }
    const steps = [{ emoji: '🏠', text: 'Start from here' }];
    steps.push({ emoji: '🌳', text: `Walk to ${g.name}`, sub: `About ${g.mins} min · have a wander round` , place: g });
    if (t) steps.push({ emoji: treatEmoji(t), text: `Stop at ${t.name} for a ${treatWord(t)}`, sub: `${t.label} · ${walk(t, g)} min from ${short(g.name)}`, place: t });
    steps.push({ emoji: '🏁', text: 'Wander home', sub: `Roughly ${c.length} minutes all in` });
    return steps;
  }
  if (treats.length) {
    const target = half * 0.7;
    const t = [...treats].sort((a, b) => Math.abs(a.mins - target) - Math.abs(b.mins - target))[0];
    return [
      { emoji: '🏠', text: 'Start from here' },
      { emoji: treatEmoji(t), text: `Walk to ${t.name} for a ${treatWord(t)}`, sub: `${t.label} · about ${t.mins} min away`, place: t },
      { emoji: '🏁', text: 'Take a different way home', sub: `Roughly ${c.length} minutes all in` },
    ];
  }
  return null;
}

const treatEmoji = (s) => ({ coffee: '☕', pub: '🍺', bite: '🥪', icecream: '🍦' }[s.kind] || '☕');
const dist = (a, b) => Math.hypot((a.lat - b.lat) * 111000, (a.lon - b.lon) * 111000 * Math.cos(a.lat * Math.PI / 180));
const walk = (a, b) => Math.max(1, Math.round(dist(a, b) * 1.3 / 80));
const short = (n) => (n.length > 22 ? 'there' : n);
