import { ALLOWED_ORIGIN, fingerprint, validateRows } from './batch.js';
import { geocodeBatch } from './census.js';
import { completePayPalOrder, createPayPalOrder } from './paypal.js';

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
      'Cache-Control': 'no-store'
    }
  });
}

export async function handle(request, env, fetchImpl = fetch) {
  const origin = request.headers.get('Origin') || '';
  const allowed = origin === ALLOWED_ORIGIN;
  if (request.method === 'OPTIONS') {
    return json({ ok: true }, allowed ? 204 : 403, allowed ? origin : 'null');
  }
  if (!allowed) return json({ error: 'Origin not allowed.' }, 403, 'null');
  const url = new URL(request.url);
  try {
    if (request.method === 'GET' && url.pathname === '/config') {
      if (!env?.PAYPAL_CLIENT_ID || !env?.PAYPAL_CLIENT_SECRET) return json({ error: 'Payments are not configured.' }, 503, origin);
      return json({ clientId: env.PAYPAL_CLIENT_ID, currency: 'USD', price: '4.99', limit: 500, mode: env.PAYPAL_ENV === 'live' ? 'live' : 'sandbox' }, 200, origin);
    }
    if (request.method === 'POST' && url.pathname === '/orders') {
      const body = await request.json();
      const rows = validateRows(body.rows);
      const batchFingerprint = await fingerprint(rows);
      const order = await createPayPalOrder(env, batchFingerprint, fetchImpl);
      return json({ id: order.id }, 200, origin);
    }
    const match = url.pathname.match(/^\/orders\/([A-Za-z0-9]+)\/complete$/);
    if (request.method === 'POST' && match) {
      const body = await request.json();
      const rows = validateRows(body.rows);
      const batchFingerprint = await fingerprint(rows);
      await completePayPalOrder(env, match[1], batchFingerprint, fetchImpl);
      const results = await geocodeBatch(rows, fetchImpl);
      return json({ results }, 200, origin);
    }
    return json({ error: 'Not found.' }, 404, origin);
  } catch (error) {
    return json({ error: error.message || 'Request failed.' }, error.status || 400, origin);
  }
}

export default {
  fetch(request, env) {
    return handle(request, env, fetch);
  }
};
