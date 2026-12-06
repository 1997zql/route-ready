import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, 'src');
const dist = path.join(root, 'dist');
const docs = path.join(root, 'docs');
const SITE = (process.env.SITE_URL || 'https://1997zql.github.io/route-ready').replace(/\/$/, '');
const BASE = new URL(SITE).pathname.replace(/\/$/, '');

const [template, style, extra, core, app] = await Promise.all(
  ['index.template.html', 'style.css', 'extra.css', 'core.js', 'app.js'].map((f) => fs.readFile(path.join(src, f), 'utf8'))
);
const css = `${style}\n${extra}`;
const geocodeApi = process.env.GEOCODE_API || '';

const limits = `<ul>
<li>Maximum file size 25 MB and 50,000 data rows. More than 250 columns is rejected.</li>
<li>CSV and TSV use the first row as headers. Quoted commas, tabs, semicolons, and line breaks inside fields are kept.</li>
<li>Excel reads the first worksheet only, including shared strings, inline strings, and numbers. Other worksheets are reported and skipped. Legacy .xls is not supported. Dates and formulas are not calculated.</li>
<li>GeoJSON imports Point and MultiPoint. Other geometry is skipped and named in a message, not turned into a fake point.</li>
<li>KML imports Placemark points. Longitude is read before latitude, as the KML coordinate order requires.</li>
<li>GPX imports waypoints only. Tracks and routes are counted and left out.</li>
<li>Rows without coordinates stay Missing. RouteReady does not invent coordinates or geocode addresses.</li>
</ul>`;

function faqItem(q, a) {
  return `<details><summary>${q}</summary><p>${a}</p></details>`;
}
const sharedFaq = [
  faqItem('Does RouteReady upload my file?', 'Import, review, and export run in this browser tab and do not upload the file. The paid US address lookup is different: after you agree and pay, only the addresses in that batch are sent to RouteReady’s payment service and then to the US Census Bureau. File names and the rest of the file are not sent.'),
  faqItem('Can it turn an address into coordinates?', 'A missing US address can be looked up for $4.99 per batch of up to 500. The US Census Bureau may not match every address, and matches are marked for review. Addresses outside the United States are not looked up.'),
  faqItem('Which rows are exported?', 'GeoJSON, KML, and GPX include records with a valid coordinate pair that you have not excluded. CSV and Excel can also include problem rows, a status column, and columns you did not map. Excluded rows are never exported. The file you opened is not modified.'),
  faqItem('Is the preview a street map?', 'No. Valid coordinates are drawn on a local latitude and longitude grid. The page does not request map tiles, and it does not send your points to a map provider.'),
  faqItem('Are duplicates deleted?', 'No. Matching coordinates or addresses are marked Review. You choose whether to edit or exclude each record.'),
  faqItem('Is there a paid plan?', 'The only paid action is a $4.99 lookup for up to 500 US addresses. Higher limits, saved rules, multi-file batches, and geocoding outside the United States are not for sale.')
].join('');

const pages = [
  {
    file: 'index.html',
    slug: '',
    title: 'RouteReady — Location Data Cleaner and Map Converter',
    description: 'Clean location spreadsheets and convert CSV, Excel, KML, GPX, and GeoJSON in your browser. Check coordinates, mark duplicates, and export map-ready files without uploading them.',
    preset: 'csv',
    eyebrow: 'LOCATION DATA CLEANER',
    h1: 'Messy lists.<br><span>Map-ready data.</span>',
    hero: 'Turn a place list into data you can check, correct, and open in a map or GPS tool. The work happens on this device.',
    briefTitle: 'What you can do here',
    briefLead: 'Import a point file, map the name, address, latitude, and longitude columns, fix the rows that need it, and export a clean file. The built-in sample has 10 fictional rows: 6 ready, 2 possible duplicates, 1 missing coordinate pair, and 1 out-of-range latitude.',
    extraFaq: faqItem('Which formats can I use?', 'Import CSV, TSV, XLSX, point GeoJSON, KML placemarks, and GPX waypoints. Export CSV, a real XLSX workbook, GeoJSON, KML, or GPX.')
  },
  {
    file: 'csv-to-kml/index.html',
    slug: 'csv-to-kml/',
    title: 'CSV to KML Converter — RouteReady',
    description: 'Convert a CSV of place names and coordinates to KML for Google Earth. Review invalid coordinates in the browser, then download KML. Files are not uploaded.',
    preset: 'kml',
    eyebrow: 'CSV TO KML',
    h1: 'CSV to KML,<br><span>after a data check.</span>',
    hero: 'This page opens the same RouteReady workspace with KML selected as the export. Longitude is written before latitude, which is the order KML expects.',
    briefTitle: 'Convert a spreadsheet to KML',
    briefLead: 'Use a header row with a place name, address, latitude, and longitude. Load the sample or your own CSV, confirm the mapping, and download KML. Points without a usable coordinate are left out of the KML unless you edit them first.',
    extraFaq: faqItem('What does the KML file contain?', 'One Placemark point per exported record. The name and address are escaped as XML text. Lines and polygons are not created.')
  },
  {
    file: 'csv-to-gpx/index.html',
    slug: 'csv-to-gpx/',
    title: 'CSV to GPX Converter — RouteReady',
    description: 'Convert a CSV of coordinates to GPX waypoints. Check latitude and longitude locally, then download a GPX file. Tracks and routes are not created.',
    preset: 'gpx',
    eyebrow: 'CSV TO GPX',
    h1: 'CSV to GPX<br><span>waypoints.</span>',
    hero: 'This page opens the same workspace with GPX selected. Each exported place becomes a waypoint with lat and lon attributes. RouteReady does not build a track or a route.',
    briefTitle: 'Convert a spreadsheet to GPX waypoints',
    briefLead: 'GPX export keeps valid, non-excluded points only. If you import a GPX file, waypoints are read and tracks or routes are reported instead of being treated as ordinary points.',
    extraFaq: faqItem('Why are there no tracks?', 'A track implies an ordered path. This tool checks place lists. It exports waypoints and leaves route building to your GPS app.')
  },
  {
    file: 'csv-to-geojson/index.html',
    slug: 'csv-to-geojson/',
    title: 'CSV to GeoJSON Converter — RouteReady',
    description: 'Convert a CSV of places to GeoJSON Point features. Check coordinates in the browser and download GeoJSON with longitude first. Files stay on your device.',
    preset: 'geojson',
    eyebrow: 'CSV TO GEOJSON',
    h1: 'CSV to GeoJSON<br><span>point features.</span>',
    hero: 'This page opens the same workspace with GeoJSON selected. Each exported place becomes a Point feature. Coordinates are longitude, then latitude.',
    briefTitle: 'Convert a spreadsheet to GeoJSON',
    briefLead: 'Map columns, review Missing and Invalid rows, then download a FeatureCollection. MultiPoint input is split into separate records. Lines, polygons, and other geometry are skipped with a visible count.',
    extraFaq: faqItem('Which GeoJSON geometry is exported?', 'Point only. Properties include the name, address, and, unless you turn it off, the review status and issue text.')
  }
];

function fill(html, values) {
  let out = html;
  for (let pass = 0; pass < 2; pass++) {
    for (const [key, value] of Object.entries(values)) out = out.replaceAll(`%%${key}%%`, value);
  }
  if (out.includes('%%')) throw new Error('Unresolved template token in ' + values.CANONICAL);
  return out;
}

function pageHtml(page) {
  const canonical = `${SITE}/${page.slug}`;
  const brief = `<section class="page-brief" aria-labelledby="brief-title"><h2 id="brief-title">${page.briefTitle}</h2><p>${page.briefLead}</p><p>Format limits for this tool:</p>${limits}</section>`;
  return fill(template, {
    TITLE: page.title,
    DESCRIPTION: page.description,
    CANONICAL: canonical,
    PRESET: page.preset,
    BASE,
    EYEBROW: page.eyebrow,
    H1: page.h1,
    HERO: page.hero,
    BRIEF: brief,
    FAQ: page.extraFaq + sharedFaq
  }).replace('/*STYLE*/', () => css).replace('/*CORE*/', () => core.replace(/<\/script/gi, '<\\/script')).replace('/*APP*/', () => app.replaceAll('%%GEOCODE_API%%', () => geocodeApi).replace(/<\/script/gi, '<\\/script'));
}

const brand = `<a class="brand" href="${BASE}/"><span class="brand-mark"><svg viewBox="0 0 32 32" fill="none" aria-hidden="true" width="31" height="31"><path d="M5 23 16 6l11 17-11-5-11 5Z" fill="currentColor"/></svg></span><span>Route<span class="brand-accent">Ready</span></span></a>`;

function legalHtml({ slug, title, description, body }) {
  const canonical = `${SITE}/${slug}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="robots" content="index,follow">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${canonical}">
<link rel="stylesheet" href="${BASE}/assets/style.css">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='15' fill='%23134e43'/%3E%3Cpath d='M17 43l15-23 15 23-15-7z' fill='white'/%3E%3C/svg%3E">
</head>
<body>
<header class="topbar"><div class="shell nav">${brand}<nav><a href="${BASE}/">Home</a><a href="${BASE}/privacy/">Privacy</a><a href="${BASE}/terms/">Terms</a></nav></div></header>
<main class="shell legal">
<p class="section-kicker">ROUTEREADY</p>
${body}
</main>
<footer class="footer"><div class="shell"><a href="${BASE}/">Home</a><a href="${BASE}/privacy/">Privacy</a><a href="${BASE}/terms/">Terms</a><span>Free check stays on this device. v1.0</span></div></footer>
</body>
</html>`;
}

const privacy = legalHtml({
  slug: 'privacy/',
  title: 'Privacy Policy — RouteReady',
  description: 'RouteReady processes location files in your browser. This policy explains what stays on your device and what the static host may log.',
  body: `<h1>Privacy Policy</h1>
<p>Last updated 6 December 2026.</p>
<h2>Where your file goes</h2>
<p>RouteReady reads CSV, Excel, KML, GPX, and GeoJSON files in your browser. The file contents, place names, addresses, and coordinates stay in memory for the current tab. They are not uploaded by this application, and they are not written into the event notes described below. Closing or refreshing the page clears the workspace.</p>
<h2>Notes stored on this device</h2>
<p>The app keeps a short session note in your browser storage. Each note is an event name, a format such as csv or kml, a row count, and a time. It does not include the file name, addresses, coordinates, or file contents. These notes are not sent to RouteReady. There is no account and no analytics service.</p>
<h2>Hosting</h2>
<p>The website itself is static. The host that serves these pages can record ordinary request logs, such as an IP address and the page address, as part of operating the site. That log is separate from your location file, which this app does not transmit.</p>
<h2>Paid US address lookup</h2>
<p>If you choose the $4.99 lookup and continue to payment, the addresses in that batch leave your device. They go to the RouteReady payment service, which checks the PayPal payment, and then to the US Census Bureau geocoder. The payment service does not write those addresses into its logs. PayPal receives the $4.99 charge and a fingerprint of the batch, not the address text. A completed order can be retried for the same batch without a second charge. The coordinate preview still does not request map tiles.</p>
<h2>Contact</h2>
<p>This release does not publish an email address or a contact form. No support inbox is monitored from this website.</p>`
});

const terms = legalHtml({
  slug: 'terms/',
  title: 'Terms of Use — RouteReady',
  description: 'Terms for RouteReady. Checking and export are free. A paid US address lookup costs $4.99 per batch.',
  body: `<h1>Terms of Use</h1>
<p>Last updated 6 December 2026.</p>
<h2>The tool</h2>
<p>RouteReady reviews point locations and exports CSV, XLSX, GeoJSON, KML, and GPX. Checking and export are free and run in your browser. A separate paid lookup can ask the US Census Bureau for coordinates for up to 500 US addresses at $4.99 per batch. It is a data-preparation aid, not a navigation system, a survey product, or a guarantee that every address matches.</p>
<h2>Your files</h2>
<p>You are responsible for having the right to use the data you open. Check every export before you load it into another system. The original file you select is not changed by this site.</p>
<h2>Payment</h2>
<p>The $4.99 charge pays for the lookup attempt. Rows that the Census Bureau does not match stay missing, and that result is not by itself a refund. If the lookup fails after payment, retry the same batch without paying again. Higher limits, saved cleaning rules, multi-file batches, and geocoding outside the United States are not for sale. Do not send money for those.</p>
<h2>No warranty</h2>
<p>The tool is provided as available. Coordinate parsing, duplicate hints, and file conversion can be wrong for unusual files. Confirm the output in the program that will use it.</p>`
});

await fs.rm(dist, { recursive: true, force: true });
await fs.mkdir(dist, { recursive: true });
for (const page of pages) {
  const target = path.join(dist, page.file);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, pageHtml(page));
  console.log('Built ' + target);
}
await fs.mkdir(path.join(dist, 'privacy'), { recursive: true });
await fs.mkdir(path.join(dist, 'terms'), { recursive: true });
await fs.mkdir(path.join(dist, 'assets'), { recursive: true });
await fs.writeFile(path.join(dist, 'privacy/index.html'), privacy);
await fs.writeFile(path.join(dist, 'terms/index.html'), terms);
await fs.writeFile(path.join(dist, 'assets/style.css'), css);
await fs.cp(path.join(root, 'samples'), path.join(dist, 'samples'), { recursive: true });
const urls = ['', 'csv-to-kml/', 'csv-to-gpx/', 'csv-to-geojson/', 'privacy/', 'terms/'];
await fs.writeFile(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
await fs.writeFile(path.join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}/${u}</loc></url>`).join('\n')}\n</urlset>\n`);
await fs.rm(docs, { recursive: true, force: true });
await fs.cp(dist, docs, { recursive: true });
console.log('Mirrored dist to docs for static hosting');
