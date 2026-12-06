import { PRICE, fail } from './batch.js';

export function paypalBase(env) {
  return env.PAYPAL_ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
}

function requirePayPal(env) {
  if (!env?.PAYPAL_CLIENT_ID || !env?.PAYPAL_CLIENT_SECRET) throw fail('Payments are not configured.', 503);
}

async function accessToken(env, fetchImpl) {
  requirePayPal(env);
  const auth = btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`);
  const response = await fetchImpl(`${paypalBase(env)}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials'
  });
  if (!response.ok) throw fail('PayPal authentication failed.', 502);
  const data = await response.json();
  if (!data.access_token) throw fail('PayPal authentication failed.', 502);
  return data.access_token;
}

function amountOf(order) {
  const unit = order?.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  return {
    value: unit?.amount?.value || capture?.amount?.value || '',
    currency: unit?.amount?.currency_code || capture?.amount?.currency_code || '',
    customId: unit?.custom_id || capture?.custom_id || ''
  };
}

export function assertPaidOrder(order, expectedFingerprint) {
  const amount = amountOf(order);
  if (amount.value !== PRICE || amount.currency !== 'USD' || amount.customId !== expectedFingerprint) {
    throw fail('Payment does not match this address batch.', 402);
  }
  if (order.status !== 'COMPLETED' && order.status !== 'APPROVED') throw fail('Payment is not complete.', 402);
}

export async function createPayPalOrder(env, batchFingerprint, fetchImpl) {
  const token = await accessToken(env, fetchImpl);
  const response = await fetchImpl(`${paypalBase(env)}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'PayPal-Request-Id': crypto.randomUUID()
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [{
        amount: { currency_code: 'USD', value: PRICE },
        custom_id: batchFingerprint,
        description: 'RouteReady US address lookup'
      }]
    })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.id) throw fail('PayPal could not start the payment.', 502);
  return { id: data.id };
}

export async function completePayPalOrder(env, orderId, batchFingerprint, fetchImpl) {
  if (!/^[A-Z0-9]+$/i.test(orderId)) throw fail('Unknown payment.', 400);
  const token = await accessToken(env, fetchImpl);
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const existing = await fetchImpl(`${paypalBase(env)}/v2/checkout/orders/${orderId}`, { headers });
  const order = await existing.json().catch(() => ({}));
  if (!existing.ok) throw fail('PayPal could not verify the payment.', 502);
  assertPaidOrder(order, batchFingerprint);
  if (order.status === 'COMPLETED') return order;
  const captured = await fetchImpl(`${paypalBase(env)}/v2/checkout/orders/${orderId}/capture`, {
    method: 'POST',
    headers: { ...headers, 'PayPal-Request-Id': orderId }
  });
  const data = await captured.json().catch(() => ({}));
  if (!captured.ok || data.status !== 'COMPLETED') throw fail('PayPal could not capture the payment.', 502);
  const amount = amountOf(data);
  if ((amount.value && amount.value !== PRICE) || (amount.currency && amount.currency !== 'USD') || (amount.customId && amount.customId !== batchFingerprint)) {
    throw fail('Payment does not match this address batch.', 402);
  }
  return data;
}
