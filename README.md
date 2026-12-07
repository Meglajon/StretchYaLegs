# Stretch Ya Legs 👟🌿

**Fresh air, made easy.** A little mobile web app that gets normal people outside for a 30–60 minute walk. It's for couples, families and dog walkers, not hardcore hikers.

**Live app:** https://meglajon.github.io/StretchYaLegs/

## What it does

**The walk comes first.** You answer a few quick questions:

1. **Starting from:** home, where you are, a town, or one of your saved places (save your home once and it's one tap after that)
2. **Getting there:** from your door, or happy to drive (10, 20, 30 or 45 minutes)
3. **How long a walk:** 30 min, 45 min, 1 hour or 1½ hours
4. **Fancy a stop on the way:** no, a café, a pub, or either
5. **Who's coming:** partner/friend, kids, the dog

Then you get:

- **Walks for you.** Real places nearby: woods, nature reserves, country parks, reservoirs, beaches and parks, with drive or walk times. Your own saved walks and places come first.
- **A proper route on paths.** Each walk gets a loop planned on footpaths, tracks and parks, not along the road. It shows on a map with arrows and says how much of it is off-road, how long it is, and how much climbing there is. "Different route" gives you another version.
- **Your café or pub stop.** If you want one, the route goes past it. You get its name, its website (or a search link if it hasn't got one), whether it should be open when you get there, and whether dogs are welcome. Pubs go near the end of the walk. "Different café/pub" swaps it.
- **Parking.** If you're driving, it finds the nearest car park and links to driving directions.
- **Walk mode.** The route on a map with you on it, a timer, and a halfway nudge.
- **Mark my own route.** Tap the map, or press "Save where I am" at points along a walk, and the app joins the points up along the paths. It only saves the points you add: phones pause websites when the screen is off, so the app doesn't pretend to record the whole walk.
- **My walks and places.** Save any walk, import GPX files (from OS Maps, AllTrails, Komoot, Strava), mark out your own, and save favourite car parks and starting spots. You can also export any route as GPX.
- **Share.** The share button at the top shows a QR code for a friend to scan, or shares the link.
- **Start again.** Clears today's answers and goes back to the first screen. Your walks, places and home are kept.
- **Suggest a change.** At the bottom of each screen and in Settings. It sends the suggestion by message (WhatsApp, text or email) and keeps a copy on the phone.
- **Supporting info.** The weather at the walk for the next 3 hours, what to take (seasonal and depending on who's coming, e.g. water for the dog, parking coins, a flask), fun ideas (Merlin bird app, binoculars, a pub on the way home), and cafés and pubs near the start.

The app works on any phone browser and can be added to the home screen like a normal app. It saves everything on the phone only: there are no accounts and no tracking.

## Install on your phone

- **iPhone (Safari):** open the link → Share → **Add to Home Screen**
- **Android (Chrome):** open the link → ⋮ menu → **Add to Home screen / Install app**

## How it's built

It's plain HTML, CSS and JavaScript, with no build step, so it can be hosted straight from GitHub Pages.

| File | What's in it |
|---|---|
| `index.html` | The page layout |
| `css/styles.css` | All the styling (brand colours at the top) |
| `js/app.js` | Wires everything together: the screens, questions, walk page, My walks |
| `js/discover.js` | Finds walk areas, car parks, cafés and pubs; town search |
| `js/routing.js` | Plans loops on footpaths (BRouter) and tidies them |
| `js/walkmode.js` | Walk mode: live map and timer |
| `js/mark.js` | Mark my own route: points joined up along paths |
| `js/map.js` | Map drawing (Leaflet) |
| `js/geo.js` | Distances, GPX import/export |
| `js/store.js` | Saves settings, walks and places on the phone |
| `js/weather.js` | Gets the weather and turns it into plain English |
| `js/advice.js` | Seasons, the packing list, fun ideas |
| `js/hours.js` | Turns opening hours into "open when you get there" |
| `sw.js`, `manifest.webmanifest` | Lets it install on a phone and open offline |
| `BRAND.md` | Brand guide: name, voice, logo, colours, fonts |

**Free data sources (no API keys):**
- Weather: [Open-Meteo](https://open-meteo.com/)
- Town search: Open-Meteo Geocoding
- Walk areas, car parks, cafés and pubs: [OpenStreetMap](https://www.openstreetmap.org/copyright) via [Photon](https://photon.komoot.io/)
- Café and pub websites, opening hours, dog rules: the OpenStreetMap API
- Walking routes on paths: [BRouter](https://brouter.de/) (hiking profile), with the OSM foot router as a backup
- Map: OpenStreetMap tiles via [Leaflet](https://leafletjs.com/)

## Run it on your computer

```powershell
python .claude/serve.py 5174
```

Then open http://localhost:5174.

## Updating the live app

Push to `main` and GitHub Pages republishes in a minute or two. If you change app files, bump `VERSION` in `sw.js` so installed copies pick up the update.
