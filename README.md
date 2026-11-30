# Winter Road Trip

A small static web app for the December 2026 road trip (Kochi → Himachal → Kochi): today's plan, the full itinerary with a route map, stays, cafés and coworking, budget, and packing lists. Works on phone and desktop.

## Data

The [trip Google Sheet](https://docs.google.com/spreadsheets/d/15oBoPDDxIkC_KZrhc41xMnh-H_vftaF08JLGlrgOCOc/edit) is the source of truth. The app reads each tab as CSV every time it opens, so edits to the sheet show up on the next load (or with **Refresh from sheet**). The sheet must stay shared as "anyone with the link can view".

- The last copy fetched is kept in the browser, so the app still works without signal.
- `data/*.csv` is a bundled snapshot, used only when the sheet can't be reached and nothing is saved yet.
- Tabs are read by their `gid` (see `TABS` and `PACKING` at the top of `app.js`). Renaming a tab is fine; a **new** tab needs adding there.
- Place coordinates in `PLACES` (app.js) are only used for the map and the weather forecast. A new stop that isn't listed there still shows everywhere else.

## Run locally

```bash
python3 -m http.server 8790
```

Then open http://localhost:8790.

## Deploy

Hosted on GitHub Pages from the `main` branch root. Pushing to `main` redeploys.
