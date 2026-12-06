# Stretch Ya Legs 👟🌿

**Fresh air, made easy.** A little mobile web app that gets normal people outside for a 30–60 minute walk. It's for couples, families and dog walkers, not hardcore hikers.

**Live app:** https://meglajon.github.io/StretchYaLegs/

## What it does

- **Should I go now?** Gives the weather for your spot for the next 3 hours in plain English, picks the best hour, and warns you about rain, wind and when it gets dark.
- **What to take.** A short, tickable list based on the weather, the season and who's coming (partner, kids, the dog). Every item says why you need it, e.g. water and a bowl for the dog, sun cream, a flask, a torch.
- **Make it more fun.** Ideas that change with the season and the moment: the Merlin bird song app, binoculars, a Sunday roast, conker hunts, catching the sunset, blackberry picking, geocaching for kids.
- **Places to stop.** Cafés, pubs, cheap bites (bakeries, takeaways), parks and viewpoints within half your walk time, with walking directions.
- **Today's little adventure.** A suggested route, e.g. "walk to the park, stop for a hot chocolate, wander home".
- **Walk timer.** Tells you when to turn back, then celebrates when you're home and tracks your week.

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
| `js/app.js` | Wires everything together: screens, settings, walk timer |
| `js/weather.js` | Gets the weather and turns it into plain English |
| `js/advice.js` | Seasons, the packing list, fun ideas, suggested route |
| `js/places.js` | Town search and nearby cafés/pubs/parks |
| `sw.js`, `manifest.webmanifest` | Lets it install on a phone and open offline |
| `BRAND.md` | Brand guide: name, voice, logo, colours, fonts |

**Free data sources (no API keys):**
- Weather: [Open-Meteo](https://open-meteo.com/)
- Town search: Open-Meteo Geocoding
- Place names and nearby stops: [OpenStreetMap](https://www.openstreetmap.org/copyright) via Nominatim, Overpass and Photon

## Run it on your computer

```powershell
python -m http.server 5173
```

Then open http://localhost:5173.

## Updating the live app

Push to `main` and GitHub Pages republishes in a minute or two. If you change app files, bump `VERSION` in `sw.js` so installed copies pick up the update.
