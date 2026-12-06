export const PRICE = '4.99';
export const BATCH_LIMIT = 500;
export const ALLOWED_ORIGIN = 'https://1997zql.github.io';

function clean(value, max) {
  return String(value ?? '').replace(/[\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export function validateRows(rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > BATCH_LIMIT) {
    throw fail(`Send 1 to ${BATCH_LIMIT} addresses.`);
  }
  return rows.map((row) => {
    const address = clean(row?.address, 300);
    const city = clean(row?.city, 80);
    const state = clean(row?.state, 40);
    const zip = clean(row?.zip, 20);
    const id = String(row?.id ?? '');
    if (!/^\d{1,7}$/.test(id) || !address) throw fail('A row in this batch is missing an id or address.');
    return { id, address, city, state, zip };
  });
}

export async function fingerprint(rows) {
  const canonical = [...rows]
    .sort((a, b) => Number(a.id) - Number(b.id))
    .map((row) => [row.id, row.address, row.city, row.state, row.zip]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
