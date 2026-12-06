# RouteReady 1.0

Browser tool that checks a place list and exports CSV, Excel, GeoJSON, KML, or GPX. Files stay on the device. There is no account and no checkout.

Public site: https://1997zql.github.io/route-ready/

## Build and preview

```bash
node build.mjs
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8765/`. The same files are copied to `docs/` for GitHub Pages. No runtime packages are shipped in the page.

`@xmldom/xmldom` 0.9.12 (MIT) is a dev dependency used only by Node tests, because Node has no `DOMParser`. The browser uses its own parser.

## What it does

- Import CSV/TSV (quotes, BOM, comma, tab, semicolon), XLSX first worksheet, GeoJSON Point and MultiPoint, KML placemark points, and GPX waypoints.
- Map name, address, latitude, and longitude. Other columns can be kept in CSV and Excel.
- Mark Ready, Review, Missing, Invalid, and Excluded. Duplicates are flagged, not deleted.
- Edit, exclude, and restore rows. Exclude-shown asks for confirmation and reports the count.
- Draw valid coordinates on a local latitude/longitude grid. No map tiles are requested.
- Export CSV, a real XLSX workbook (locations sheet plus an optional validation report), GeoJSON, KML, and GPX.

Limits: 25 MB, 50,000 data rows, 250 columns. Sample files in `samples/` are fictional.

## Pages

- `/` location data cleaner
- `/csv-to-kml/`
- `/csv-to-gpx/`
- `/csv-to-geojson/`
- `/privacy/` and `/terms/`

No contact email is published, because none was supplied for this release. Paid features are labeled as not for sale.

## Test

```bash
npm test
node tests/e2e.mjs
```

See `TESTING.md`.
