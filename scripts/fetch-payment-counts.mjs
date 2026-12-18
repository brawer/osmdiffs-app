#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Refreshes src/features/edits/payments/osm-taginfo-counts.json: how
// many objects in OpenStreetMap have each payment:<id> key, from
// taginfo. The editor orders methods by these counts where the config
// gives no priority, and the checks in payments.mjs use them to keep
// abstract methods to ids that nobody tags. Run it by hand now and then
// and commit the result; the app itself never asks taginfo.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR } from './payments.mjs';

const API = 'https://taginfo.openstreetmap.org/api/4/keys/all';
const PAGE = 500;

const counts = {};
for (let page = 1; ; page++) {
  const url = `${API}?query=payment:&sortname=count_all&sortorder=desc&rp=${PAGE}&page=${page}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'osmdiffs-app scripts/fetch-payment-counts.mjs' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const { data } = await res.json();
  for (const { key, count_all: count } of data) {
    const id = key.startsWith('payment:') ? key.slice('payment:'.length) : undefined;
    // Only keys that could be a method's: no modifiers such as
    // payment:cash:denominations, nor typos such as payment:5000.
    if (id && /^[a-z][a-z0-9_-]*$/.test(id)) counts[id] = count;
  }
  if (data.length < PAGE) break;
}

const sorted = Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
const out = {
  source: `${API}?query=payment:`,
  date: new Date().toISOString().slice(0, 10),
  note: 'How many OpenStreetMap objects have each payment:<id> key, for ordering methods by use; written by scripts/fetch-payment-counts.mjs.',
  counts: sorted,
};
writeFileSync(join(DIR, 'osm-taginfo-counts.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`payments: ${Object.keys(sorted).length} keys → osm-taginfo-counts.json`);
