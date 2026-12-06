# RouteReady 1.0 test record

Date: 6 December 2026. Environment: Node 24.12.0, Python 3 with openpyxl 3.1.5, Google Chrome headless, and a Cursor browser check of the built pages.

## Unit and format tests

`npm test` — 19 passed, 0 failed.

Covered:

- CSV quotes, commas inside quotes, line breaks, UTF-8 BOM, duplicate headers, empty fields, semicolon delimiter.
- Chinese column aliases and a saved-places style file with no coordinates. Those rows are Missing. No coordinates are invented.
- Decimal, comma-decimal, N/S/E/W, and DMS coordinates, including out-of-range values.
- Duplicate coordinates and addresses, edit, exclude, and restore.
- GeoJSON Point, MultiPoint, and rejected non-point geometry.
- KML and GPX export then re-read. Tracks, routes, and non-point placemarks are reported and not treated as ordinary points.
- CSV formula-prefixing, XML escaping, Unicode, and stripped control characters.
- Real XLSX read of `samples/sample-locations.xlsx` (inline strings, numbers, empty path, second worksheet ignored with a notice).
- Real XLSX read of an openpyxl workbook using shared strings, numbers, blank cells, and a second sheet.
- XLSX export opened with openpyxl: sheet names `Locations` and `Validation report`, numeric latitude/longitude, negative longitude, Chinese text, `=1+1` stored as text rather than a formula, unmapped column kept, excluded row omitted.
- US-looking addresses are selected only when a row is Missing. A Census note with valid coordinates stays in Review.
- Checkout price is $4.99, the batch cap is 500, and the address fingerprint does not change when the same rows arrive in another order or with a numeric id written as text.
- A Census CSV fixture returns coordinates only for `Match`. `Tie` and `No_Match` do not.
- An unpaid order, a fingerprint mismatch, and a request from another origin do not call the Census geocoder and do not return coordinates. A completed PayPal order can be submitted again without a second capture.
- One live Census request for `4600 Silver Hill Rd, Washington, DC 20233` returned a Match inside the Washington, DC area.

LibreOffice is not installed (the `soffice` command points at a missing app), so that specific program was not used. openpyxl and Chrome both opened the generated workbook.

## Browser end-to-end

`node tests/e2e.mjs` against `dist/` in headless Chrome. CPU throttling was set to 4 during the workspace run. All checks passed, with no console errors and no requests to a host other than 127.0.0.1. The same run was repeated after the paid lookup was added. The free path still makes no remote request, because the PayPal script loads only after the purchase dialog continues.

- Sample load: 10 rows, 6 ready, 2 review, 2 invalid or missing, 8 map points.
- Search, status filter, pagination, map click, zoom, and fit.
- Edit, exclude, restore, reset mapping, auto-map, and the unmapped-column note.
- Export CSV, XLSX, GeoJSON, KML, and GPX (8 records) and import each file back.
- Exclude shown asked for confirmation and excluded the 2 review rows.
- Imported every file in `samples/`. The XLSX notice names the skipped worksheet. The KML notice names the skipped line.
- Empty file, broken GeoJSON, unsupported `.xls`, and a 26 MB file each show an error and leave the page usable.
- Clear workspace returns the counts to an empty state.
- Session notes contain event names, formats, and counts. They do not contain the sample address, file name, or coordinates.
- Phone width 390: no horizontal page overflow. Converter pages default to KML, GPX, and GeoJSON. Privacy does not invent an email. Terms say the planned features are not for sale.

Screenshots from that run: `tests/evidence/01-sample-desktop.png`, `02-sample-mobile.png`, `03-terms.png`. The JSON log is `tests/evidence/e2e-result.json`.

A separate desktop and phone pass in the Cursor browser confirmed the built homepage, sample statistics (10 / 6 / 2 / 2), the coordinate grid, zoom, the CSV-to-KML page with KML preselected, and the privacy page.

## Not done

- Google Search Console is not connected.
- No custom domain was purchased.
- The Worker is in the repository. PayPal sandbox and live secrets were not present in this environment, so a live card charge was not made. The published page does not start a payment until `GEOCODE_API` points at a Worker that has those secrets.
- No public contact email, because none was provided.
