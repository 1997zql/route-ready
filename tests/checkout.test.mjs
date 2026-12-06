import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATCH_LIMIT, PRICE, fingerprint, validateRows } from '../worker/src/batch.js';
import { parseCensus } from '../worker/src/census.js';
import { geocodeBatch } from '../worker/src/census.js';
import { handle } from '../worker/src/index.js';

const origin = 'https://1997zql.github.io';
const rows = [{ id: 0, address: '4600 Silver Hill Rd, Washington, DC 20233', city: 'Washington', state: 'DC', zip: '20233' }];

function jsonResponse(body, status = 200, type = 'application/json') {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': type } });
}

test('batch price, cap, and stable fingerprint', async () => {
  assert.equal(PRICE, '4.99');
  assert.equal(BATCH_LIMIT, 500);
  assert.throws(() => validateRows([]));
  assert.throws(() => validateRows(Array.from({ length: 501 }, (_, id) => ({ id, address: `${id} Main St, Austin, TX 78701` }))));
  const validated = validateRows(rows);
  assert.equal(validated[0].address.includes('\n'), false);
  const first = await fingerprint(validated);
  const second = await fingerprint(validateRows([{ ...rows[0], id: '0' }]));
  const swapped = await fingerprint(validateRows([
    { id: 2, address: '2 Oak St, Austin, TX 78702', city: 'Austin', state: 'TX', zip: '78702' },
    { id: 1, address: '1 Oak St, Austin, TX 78701', city: 'Austin', state: 'TX', zip: '78701' }
  ]));
  const ordered = await fingerprint(validateRows([
    { id: 1, address: '1 Oak St, Austin, TX 78701', city: 'Austin', state: 'TX', zip: '78701' },
    { id: 2, address: '2 Oak St, Austin, TX 78702', city: 'Austin', state: 'TX', zip: '78702' }
  ]));
  assert.equal(first, second);
  assert.equal(swapped, ordered);
  assert.equal(first.length, 64);
});

test('Census response keeps only a real Match coordinate', () => {
  const parsed = parseCensus('"1","input","Match","Exact","4600 SILVER HILL RD, WASHINGTON, DC, 20233","-76.92744,38.84598","1","L"\n"2","input","No_Match","Unknown","","","","","",""\n"3","input","Tie","Tie","somewhere","","","",""\n');
  assert.equal(parsed[0].latitude, 38.84598);
  assert.equal(parsed[0].longitude, -76.92744);
  assert.equal(parsed[1].latitude, null);
  assert.equal(parsed[2].status, 'Tie');
  assert.equal(parsed[2].latitude, null);
});

test('unpaid, mismatched, and foreign requests do not return coordinates', async () => {
  const env = { PAYPAL_CLIENT_ID: 'public-client', PAYPAL_CLIENT_SECRET: 'secret', PAYPAL_ENV: 'sandbox' };
  const batchFingerprint = await fingerprint(validateRows(rows));
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(String(url));
    const body = options.body && typeof options.body === 'string' ? options.body : '';
    if (String(url).includes('/oauth2/token')) return jsonResponse({ access_token: 'token' });
    if (String(url).endsWith('/v2/checkout/orders') && options.method === 'POST') {
      assert.equal(body.includes('4600 Silver Hill'), false);
      assert.match(body, /"value":"4.99"/);
      assert.match(body, new RegExp(batchFingerprint));
      return jsonResponse({ id: 'ORDER1' });
    }
    if (String(url).includes('/orders/ORDER1') && options.method !== 'POST') {
      return jsonResponse({ status: 'CREATED', purchase_units: [{ custom_id: batchFingerprint, amount: { currency_code: 'USD', value: '4.99' } }] });
    }
    if (String(url).includes('/orders/PAID') && options.method !== 'POST') {
      return jsonResponse({ status: 'APPROVED', purchase_units: [{ custom_id: 'different-fingerprint', amount: { currency_code: 'USD', value: '4.99' } }] });
    }
    if (String(url).includes('census.gov')) return jsonResponse('should-not-run', 500, 'text/plain');
    return jsonResponse({ error: 'unexpected' }, 500);
  };
  const created = await handle(new Request('https://worker.test/orders', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) }), env, fetchImpl);
  assert.equal(created.status, 200);
  assert.equal((await created.json()).id, 'ORDER1');
  const unpaid = await handle(new Request('https://worker.test/orders/ORDER1/complete', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) }), env, fetchImpl);
  assert.equal(unpaid.status, 402);
  assert.equal(JSON.stringify(await unpaid.json()).includes('latitude'), false);
  const mismatch = await handle(new Request('https://worker.test/orders/PAID/complete', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) }), env, fetchImpl);
  assert.equal(mismatch.status, 402);
  const blocked = await handle(new Request('https://worker.test/orders', { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) }), env, fetchImpl);
  assert.equal(blocked.status, 403);
  assert.equal(calls.some((url) => url.includes('census.gov')), false);
  const config = await handle(new Request('https://worker.test/config', { headers: { Origin: origin } }), env, fetchImpl);
  const configBody = await config.json();
  assert.equal(configBody.clientId, 'public-client');
  assert.equal(JSON.stringify(configBody).includes('secret'), false);
});

test('a captured order is geocoded once and can be retried without another capture', async () => {
  const env = { PAYPAL_CLIENT_ID: 'public-client', PAYPAL_CLIENT_SECRET: 'secret' };
  const batchFingerprint = await fingerprint(validateRows(rows));
  let captures = 0;
  const fetchImpl = async (url, options = {}) => {
    const target = String(url);
    if (target.includes('/oauth2/token')) return jsonResponse({ access_token: 'token' });
    if (target.includes('/orders/PAID2') && options.method === 'POST') {
      captures += 1;
      return jsonResponse({ status: 'COMPLETED', purchase_units: [{ custom_id: batchFingerprint, amount: { currency_code: 'USD', value: '4.99' } }] });
    }
    if (target.includes('/orders/PAID2')) {
      return jsonResponse({ status: captures ? 'COMPLETED' : 'APPROVED', purchase_units: [{ custom_id: batchFingerprint, amount: { currency_code: 'USD', value: '4.99' } }] });
    }
    if (target.includes('census.gov')) {
      return jsonResponse('"0","input","Match","Exact","4600 SILVER HILL RD, WASHINGTON, DC, 20233","-76.92744,38.84598","1","L"\n', 200, 'text/csv');
    }
    return jsonResponse({}, 500);
  };
  const request = () => handle(new Request('https://worker.test/orders/PAID2/complete', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) }), env, fetchImpl);
  const first = await (await request()).json();
  const second = await (await request()).json();
  assert.equal(first.results[0].latitude, 38.84598);
  assert.equal(second.results[0].longitude, -76.92744);
  assert.equal(captures, 1);
});

test('Census geocodes the published sample address', { timeout: 30000 }, async () => {
  const results = await geocodeBatch(validateRows(rows), fetch);
  const match = results.find((item) => item.status === 'Match');
  assert.ok(match, JSON.stringify(results));
  assert.ok(match.latitude > 38 && match.latitude < 40);
  assert.ok(match.longitude < -76 && match.longitude > -78);
});
