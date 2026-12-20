# BahriConnect — Morocco edition

A responsive, data-driven website for fishermen on Morocco's Atlantic coast: catch listings, live sea conditions, market prices with trends, and local registration/catch persistence. Prices are in Moroccan dirhams (DH).

## Files

- `index.html` — page structure (content containers, no hardcoded data)
- `data.js` — **the data layer**: Moroccan species catalogue, 7-day DH price history, Atlantic ports, fishermen, seed landings, testimonials, steps
- `script.js` — rendering + interactions + live data fetching + localStorage persistence
- `styles.css` — responsive ocean-themed design

## Run it

Open `public/index.html` in any browser. No build step or dependencies.

Optional local server (from this folder):

```powershell
python -m http.server 8000 --directory public
```

Then visit `http://localhost:8000`.

## Moroccan data

- **Ports (7)**: Casablanca, Agadir, Essaouira, Tangier, Safi, Dakhla, Larache — each with real coordinates and Casablanca timezone for weather.
- **Species (9)**: Atlantic sardine, chub mackerel, European anchovy, European hake, yellowfin tuna, albacore, common octopus, rose shrimp, common sole — with scientific names and indicative DH/kg rates.
- **Fishermen**: Moroccan names and ports, with real ISO landing timestamps.
- **Currency**: DH (MAD). Today's rate = latest value in the 7-day series; trend = change from the previous day.
- **Live conditions**: wind, wave height, swell, visibility, temperature and a 4-day forecast fetched from the free [Open-Meteo](https://open-meteo.com/) weather + marine APIs. If unavailable, `data.js` fallback values are used and an "Offline sample data" badge appears.
- **Your data**: logging a catch and joining save to `localStorage` (keys are versioned `*.ma.v2` so old demo data is ignored). "Reset saved data" in the footer clears both.

## Change the data

Edit `data.js`:

- Add a species → add an object to `species` and a 7-value array to `priceHistory`.
- Add a port → add an object with `lat`/`lon` and a `fallback` conditions object.
- Add seed landings or testimonials → add entries to `catches` / `testimonials`.

`fishermanId` in a landing must match an `id` in `fishermen`. To change currency, update `currencySymbol`, `currency` and `locale` in `data.js`.

## Note

Prices are indicative sample rates, not a live commodity feed. To use a real price source, replace `priceOf()` in `script.js` with an API call and keep `data.js` as the fallback.

