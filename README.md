# RouteReady 1.0

Browser tool that checks a place list and exports CSV, Excel, GeoJSON, KML, or GPX. Checking and export stay on the device. The only paid action is a $4.99 lookup of up to 500 US addresses.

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
- After an explicit purchase, look up missing US addresses with the US Census Bureau geocoder. The price is $4.99 for one batch of at most 500 addresses. Matches are written as edits and marked Review. Unmatched rows stay Missing. Higher limits, saved rules, multi-file batches, and geocoding outside the United States are not for sale.

Limits: 25 MB, 50,000 data rows, 250 columns. Sample files in `samples/` are fictional.

## Pages

- `/` location data cleaner
- `/csv-to-kml/`
- `/csv-to-gpx/`
- `/csv-to-geojson/`
- `/privacy/` and `/terms/`

No contact email is published, because none was supplied for this release.

## Paid US lookup

`worker/` is a Cloudflare Worker. It creates a PayPal order for $4.99, captures it only after the amount and address fingerprint match, then sends the addresses to the Census batch geocoder. Addresses are not written to Worker logs and are not sent to PayPal. Set `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, and `PAYPAL_ENV` (`sandbox` or `live`) as Worker secrets. Rebuild the site with `GEOCODE_API` set to the Worker origin, for example `GEOCODE_API=https://route-ready-geocode.<account>.workers.dev node build.mjs`. An empty `GEOCODE_API` leaves the button visible but does not start a payment.

## Test

```bash
npm test
node tests/e2e.mjs
```

See `TESTING.md`.
