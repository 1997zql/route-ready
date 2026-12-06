import { fail } from './batch.js';

const CENSUS_URL = 'https://geocoding.geo.census.gov/geocoder/locations/addressbatch';

function csvField(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export function censusCsv(rows) {
  return rows.map((row) => [row.id, row.address, row.city, row.state, row.zip].map(csvField).join(',')).join('\n') + '\n';
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === ',') { row.push(field); field = ''; continue; }
    if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
      continue;
    }
    field += char;
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.some((value) => value !== '')) rows.push(row);
  }
  return rows;
}

export function parseCensus(text) {
  const results = [];
  for (const row of parseCsv(text)) {
    if (!/^(Match|Tie|No_Match)$/.test(row[2] || '')) continue;
    let status = row[2];
    let latitude = null;
    let longitude = null;
    const coord = row[5] || '';
    if (status === 'Match') {
      const [lon, lat] = coord.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        latitude = lat;
        longitude = lon;
      } else status = 'No_Match';
    }
    results.push({ id: row[0], status, matchedAddress: row[4] || '', latitude, longitude });
  }
  return results;
}

export async function geocodeBatch(rows, fetchImpl) {
  const form = new FormData();
  form.set('benchmark', 'Public_AR_Current');
  form.set('addressFile', new Blob([censusCsv(rows)], { type: 'text/csv' }), 'addresses.csv');
  let response;
  try {
    response = await fetchImpl(CENSUS_URL, { method: 'POST', body: form });
  } catch {
    throw fail('The US Census geocoder did not respond. Retry this paid order without paying again.', 502);
  }
  const text = await response.text();
  if (!response.ok || !/Match|No_Match|Tie/.test(text)) {
    throw fail('The US Census geocoder did not return a result. Retry this paid order without paying again.', 502);
  }
  return parseCensus(text);
}
