import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = 8765;
const origin = `http://127.0.0.1:${port}`;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const evidence = path.join(root, 'tests/evidence');
fs.mkdirSync(evidence, { recursive: true });
const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}

const server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], {
  cwd: path.join(root, 'dist'),
  stdio: ['ignore', 'pipe', 'pipe']
});
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-chrome-'));
const browser = spawn(chrome, [
  '--headless=new',
  '--disable-gpu',
  '--no-first-run',
  '--disable-extensions',
  `--remote-debugging-port=9223`,
  '--remote-allow-origins=*',
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

const requests = [];
const logs = [];
let client;

async function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
async function waitFor(fn, label, ms = 8000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try { if (await fn()) return; } catch (err) { last = err; }
    await sleep(40);
  }
  throw new Error(`Timed out: ${label}${last ? ' (' + last.message + ')' : ''}`);
}

function cdp(ws) {
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Network.requestWillBeSent') requests.push(msg.params.request.url);
    if (msg.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text));
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') logs.push('console: ' + msg.params.args.map((a) => a.value || a.description).join(' '));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result || {});
    }
  });
  return {
    send(method, params = {}) {
      const msgId = ++id;
      ws.send(JSON.stringify({ id: msgId, method, params }));
      return new Promise((resolve, reject) => pending.set(msgId, { resolve, reject }));
    }
  };
}

async function evaluate(expression) {
  const result = await client.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'evaluate failed');
  }
  return result.result?.value;
}

async function shot(name) {
  const { data } = await client.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(evidence, name), Buffer.from(data, 'base64'));
}

async function open(url) {
  requests.length = 0;
  logs.length = 0;
  await client.send('Page.navigate', { url });
  await waitFor(async () => (await evaluate('document.readyState')) === 'complete', url);
  await sleep(50);
}

async function drop(name, bytes, type = '') {
  const payload = Buffer.from(bytes).toString('base64');
  await evaluate(`
    (async () => {
      const bin = Uint8Array.from(atob(${JSON.stringify(payload)}), c => c.charCodeAt(0));
      const file = new File([bin], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} });
      const input = document.getElementById('file-input');
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 30));
    })()
  `);
}

function cleanup() {
  try { browser.kill('SIGKILL'); } catch {}
  try { server.kill('SIGKILL'); } catch {}
}

try {
  await waitFor(async () => {
    const res = await fetch(origin + '/');
    return res.ok;
  }, 'local server', 10000);
  await waitFor(async () => {
    const res = await fetch('http://127.0.0.1:9223/json/version');
    return res.ok;
  }, 'chrome', 10000);
  const targets = await (await fetch('http://127.0.0.1:9223/json/list')).json();
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
  client = cdp(ws);
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Network.enable');
  await client.send('Emulation.setCPUThrottlingRate', { rate: 4 });

  for (const pathName of ['/', '/csv-to-kml/', '/csv-to-gpx/', '/csv-to-geojson/', '/privacy/', '/terms/', '/robots.txt', '/sitemap.xml', '/samples/sample-locations.csv', '/samples/sample-locations.xlsx', '/samples/sample-points.kml', '/samples/sample-points.gpx', '/samples/sample-points.geojson']) {
    const res = await fetch(origin + pathName);
    record('route ' + pathName, res.ok, String(res.status));
  }

  await open(origin + '/');
  await evaluate(`document.getElementById('hero-sample').click()`);
  const stats = await evaluate(`({
    total: document.getElementById('total-count').textContent,
    ready: document.getElementById('ready-count').textContent,
    review: document.getElementById('review-count').textContent,
    bad: document.getElementById('invalid-count').textContent,
    points: document.querySelectorAll('.map-svg-point').length
  })`);
  record('sample stats', stats.total === '10' && stats.ready === '6' && stats.review === '2' && stats.bad === '2' && stats.points === 8, JSON.stringify(stats));
  await shot('01-sample-desktop.png');

  await evaluate(`document.getElementById('search').value='north'; document.getElementById('search').dispatchEvent(new Event('input',{bubbles:true}))`);
  const searched = await evaluate(`document.getElementById('pagination-info').textContent`);
  record('search', searched.startsWith('1–2 of 2'), searched);
  await evaluate(`document.getElementById('search').value=''; document.getElementById('search').dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('status-filter').value='Missing'; document.getElementById('status-filter').dispatchEvent(new Event('change',{bubbles:true}))`);
  const missing = await evaluate(`document.querySelector('#table-body .status-badge').textContent`);
  record('filter missing', missing === 'Missing', missing);
  await evaluate(`document.getElementById('status-filter').value='All'; document.getElementById('status-filter').dispatchEvent(new Event('change',{bubbles:true}))`);

  const wide = Array.from({ length: 13 }, (_, i) => `P${i},Addr ${i},${40 + i / 100},${-74 - i / 100}`).join('\n');
  await drop('wide.csv', `name,address,latitude,longitude\n${wide}`, 'text/csv');
  await waitFor(async () => (await evaluate(`document.getElementById('total-count').textContent`)) === '13', '13 rows');
  await evaluate(`document.getElementById('next-page').click()`);
  const pageLabel = await evaluate(`document.getElementById('page-number').textContent`);
  record('pagination', pageLabel === '2 / 2', pageLabel);
  await evaluate(`document.getElementById('prev-page').click()`);

  await evaluate(`document.getElementById('hero-sample').click()`);
  await evaluate(`document.querySelector('.map-svg-point').dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  const selected = await evaluate(`document.querySelector('#table-body tr.selected') !== null`);
  record('map selects row', selected === true, String(selected));
  await evaluate(`document.getElementById('zoom-in').click(); document.getElementById('zoom-out').click(); document.getElementById('fit-map').click()`);
  record('map zoom and fit', (await evaluate(`document.querySelectorAll('.map-svg-point').length`)) === 8, '');

  await evaluate(`document.querySelector('#table-body .row-action').click()`);
  const dialogOpen = await evaluate(`document.getElementById('edit-dialog').open === true`);
  await evaluate(`document.getElementById('edit-name').value='Edited Market'; document.getElementById('edit-form').requestSubmit()`);
  const edited = await evaluate(`document.body.textContent.includes('Edited Market')`);
  record('edit row', dialogOpen === true && edited === true, '');

  await evaluate(`Array.from(document.querySelectorAll('#table-body .row-action')).find(b => b.textContent==='Exclude').click()`);
  const excluded = await evaluate(`document.getElementById('excluded-note').textContent`);
  record('exclude', excluded === '1 excluded', excluded);
  await evaluate(`document.getElementById('status-filter').value='Excluded'; document.getElementById('status-filter').dispatchEvent(new Event('change',{bubbles:true})); Array.from(document.querySelectorAll('#table-body .row-action')).find(b => b.textContent==='Restore').click()`);
  record('restore', (await evaluate(`document.getElementById('excluded-note').textContent`)) === '', '');
  await evaluate(`document.getElementById('status-filter').value='All'; document.getElementById('status-filter').dispatchEvent(new Event('change',{bubbles:true}))`);

  await evaluate(`document.getElementById('reset-map').click()`);
  const clearedMap = await evaluate(`['name','address','latitude','longitude'].every(k => document.getElementById('map-'+k).value==='')`);
  record('reset mapping', clearedMap === true, '');
  await evaluate(`document.getElementById('auto-map').click()`);
  const remapped = await evaluate(`document.getElementById('map-latitude').value==='Latitude'`);
  record('auto map', remapped === true, '');
  const unmapped = await evaluate(`document.getElementById('unmapped').textContent`);
  record('unmapped column', unmapped.includes('Visit frequency'), unmapped);

  await evaluate(`
    window.__blobs=[];
    const orig=URL.createObjectURL;
    URL.createObjectURL=function(b){window.__blobs.push(b);return orig.call(this,b);};
  `);
  async function exportFormat(format) {
    await evaluate(`document.getElementById('hero-sample').click(); document.getElementById('export-format').value=${JSON.stringify(format)}; document.getElementById('export-format').dispatchEvent(new Event('change',{bubbles:true})); document.getElementById('include-invalid').checked=false; document.getElementById('export-button').click()`);
    const info = await evaluate(`({count:window.__blobs.length, text:document.getElementById('export-message').textContent, disabled:document.getElementById('export-button').disabled})`);
    return info;
  }
  for (const format of ['csv', 'xlsx', 'geojson', 'kml', 'gpx']) {
    const info = await exportFormat(format);
    record('export ' + format, info.text.includes('8 record') && !info.disabled, info.text);
  }
  const round = await evaluate(`
    (async () => {
      const out={};
      const blobs=window.__blobs.slice(-5);
      const names=['out.csv','out.xlsx','out.geojson','out.kml','out.gpx'];
      for (let i=0;i<blobs.length;i++) {
        const file=new File([blobs[i]], names[i]);
        const input=document.getElementById('file-input');
        const dt=new DataTransfer(); dt.items.add(file); input.files=dt.files;
        input.dispatchEvent(new Event('change',{bubbles:true}));
        const start=Date.now();
        while(Date.now()-start<5000 && !document.getElementById('file-info').textContent.includes(names[i])) await new Promise(r=>setTimeout(r, 30));
        out[names[i]]=document.getElementById('total-count').textContent+'|'+document.getElementById('import-message').textContent;
      }
      return out;
    })()
  `);
  const counts = Object.fromEntries(Object.entries(round).map(([k, v]) => [k, String(v).split('|')[0]]));
  record('reimport exports', counts['out.csv']==='8' && counts['out.xlsx']==='8' && counts['out.geojson']==='8' && counts['out.kml']==='8' && counts['out.gpx']==='8', JSON.stringify(round));

  await evaluate(`document.getElementById('hero-sample').click(); window.confirm=()=>true; document.getElementById('status-filter').value='Review'; document.getElementById('status-filter').dispatchEvent(new Event('change',{bubbles:true})); document.getElementById('exclude-filtered').click()`);
  record('exclude shown confirms count', (await evaluate(`document.getElementById('excluded-note').textContent`)) === '2 excluded', await evaluate(`document.getElementById('excluded-note').textContent`));

  let xlsxNote = '';
  const samples = [
    ['sample-locations.csv', '10'],
    ['sample-locations.xlsx', '3'],
    ['sample-points.kml', '2'],
    ['sample-points.gpx', '2'],
    ['sample-points.geojson', '2']
  ];
  for (const [name, count] of samples) {
    const res = await fetch(origin + '/samples/' + name);
    await drop(name, Buffer.from(await res.arrayBuffer()));
    await waitFor(async () => (await evaluate(`document.getElementById('file-info').textContent.includes(${JSON.stringify(name)})`)) === true, name);
    const got = await evaluate(`document.getElementById('total-count').textContent`);
    const note = await evaluate(`document.getElementById('import-message').textContent`);
    if (name.endsWith('xlsx')) xlsxNote = note;
    record('import ' + name, got === count, got + ' ' + note);
  }
  record('xlsx multisheet notice', /first worksheet/i.test(xlsxNote), xlsxNote);

  await drop('empty.csv', '');
  await waitFor(async () => /empty|no records|header/i.test(await evaluate(`document.getElementById('import-message').textContent`)), 'empty');
  record('empty file', /empty|no records|header/i.test(await evaluate(`document.getElementById('import-message').textContent`)), await evaluate(`document.getElementById('import-message').textContent`));
  await drop('bad.geojson', '{');
  await waitFor(async () => /json/i.test(await evaluate(`document.getElementById('import-message').textContent`)), 'bad json');
  record('bad geojson', /json/i.test(await evaluate(`document.getElementById('import-message').textContent`)), await evaluate(`document.getElementById('import-message').textContent`));
  await drop('notes.xls', 'not really xls');
  record('unsupported', /unsupported/i.test(await evaluate(`document.getElementById('import-message').textContent`)), await evaluate(`document.getElementById('import-message').textContent`));
  await evaluate(`
    (async () => {
      const file=new File([new Uint8Array(26*1024*1024)], 'big.csv');
      const input=document.getElementById('file-input');
      const dt=new DataTransfer(); dt.items.add(file); input.files=dt.files;
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await new Promise(r=>setTimeout(r, 50));
    })()
  `);
  await waitFor(async () => /25 MB/i.test(await evaluate(`document.getElementById('import-message').textContent`)), 'oversize');
  record('oversize file', /25 MB/i.test(await evaluate(`document.getElementById('import-message').textContent`)), await evaluate(`document.getElementById('import-message').textContent`));

  await evaluate(`document.getElementById('reset').click()`);
  record('clear workspace', (await evaluate(`document.getElementById('total-count').textContent`)) === '—', '');

  const events = await evaluate(`sessionStorage.getItem('routeready-events')`);
  record('events stay local and omit file contents', events.includes('"name":"import"') && !events.includes('Main Street') && !events.includes('sample-locations') && !events.includes('-74'), 'length ' + events.length);
  const outside = requests.filter((url) => { try { return new URL(url).hostname !== '127.0.0.1'; } catch { return true; } });
  record('no remote requests from workspace', outside.length === 0, outside.slice(0, 5).join(', ') || 'local only');
  record('no console errors on home', logs.length === 0, logs.join(' | ') || 'clean');

  await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await open(origin + '/');
  await evaluate(`document.getElementById('hero-sample').click()`);
  const layout = await evaluate(`({scroll:document.documentElement.scrollWidth, client:document.documentElement.clientWidth, links:document.querySelector('.site-links').getBoundingClientRect().height})`);
  record('mobile layout', layout.scroll <= layout.client + 1 && layout.links > 0, JSON.stringify(layout));
  await shot('02-sample-mobile.png');
  record('no console errors on mobile', logs.length === 0, logs.join(' | ') || 'clean');

  await client.send('Emulation.clearDeviceMetricsOverride');
  await open(origin + '/csv-to-kml/');
  record('kml page preset', (await evaluate(`document.getElementById('export-format').value`)) === 'kml', '');
  await open(origin + '/csv-to-gpx/');
  record('gpx page preset', (await evaluate(`document.getElementById('export-format').value`)) === 'gpx', '');
  await open(origin + '/csv-to-geojson/');
  record('geojson page preset', (await evaluate(`document.getElementById('export-format').value`)) === 'geojson', '');
  await open(origin + '/privacy/');
  const privacy = await evaluate(`document.body.innerText`);
  record('privacy has no invented inbox', privacy.includes('does not publish an email address') && !privacy.includes('@'), '');
  await open(origin + '/terms/');
  record('terms say not for sale', (await evaluate(`document.body.innerText.includes('not for sale')`)) === true, '');
  await shot('03-terms.png');

  await client.send('Emulation.setCPUThrottlingRate', { rate: 1 });
} catch (err) {
  record('runner', false, err.stack || err.message);
  try { await shot('failure.png'); } catch {}
} finally {
  fs.writeFileSync(path.join(evidence, 'e2e-result.json'), JSON.stringify({ results, logs, requests: requests.slice(0, 40) }, null, 2));
  cleanup();
}

const failed = results.filter((r) => !r.ok);
process.exit(failed.length ? 1 : 0);
