// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// For tests: a small metrics-history.zip, and a fetch that serves it with
// Range requests. Three releases; the second has a new pipeline version,
// and the first didn't count partly parsed addresses yet.

import { deflateRawSync } from 'node:zlib';

const DATES = ['2026-12-16', '2026-12-23', '2026-12-30'];

// A series in which `found` of `rows` places are the same place.
function series(rows: number, found: number[], more: Record<string, unknown> = {}) {
  const all = (n: number) => DATES.map(() => n);
  return {
    dates: DATES,
    dump_features: all(2 * rows),
    not_for_osm: all(rows),
    rows: all(rows),
    same: found,
    located_in: all(0),
    missing_in_osm: found.map((n) => rows - n),
    missing_no_candidate: found.map((n) => rows - n),
    missing_rejected: all(0),
    missing_taken: all(0),
    held_back: all(0),
    no_geometry: all(0),
    bad_geometry: all(0),
    no_kind: all(0),
    no_matcher: all(0),
    no_address: all(0),
    coarse: all(0),
    fine_unparsed: all(0),
    fine: all(rows),
    partly_parsed: [null, 1, 1],
    ...more,
  };
}

const latest = (rows: number, same: number) => ({ latest: { date: DATES[2], rows, same, located_in: 0 } });

const FILES: Record<string, unknown> = {
  'spider/denner_ch.json': {
    // Those without a Wikidata ID are the totals; the other comes on top.
    series: [
      { country: 'CH', class: 'shopping', wikidata: null, ...series(60, [30, 36, 42]) },
      { country: 'CH', class: 'shopping', wikidata: 'Q379911', ...series(60, [30, 36, 42]) },
      { country: 'FR', class: 'food', wikidata: null, ...series(40, [10, 10, 10]) },
    ],
  },
  'wikidata/Q379911.json': {
    series: [{ country: 'CH', class: 'shopping', spider: 'denner_ch', ...series(60, [30, 36, 42]) }],
  },
  'country/CH.json': {
    classes: { shopping: series(60, [30, 36, 42]) },
    spiders: { denner_ch: latest(60, 42) },
    wikidata: { Q379911: latest(60, 42) },
  },
  'region/150.json': {
    classes: { shopping: series(60, [30, 36, 42]), food: series(40, [10, 10, 10]) },
    spiders: { denner_ch: latest(100, 52) },
    wikidata: { Q379911: latest(60, 42) },
  },
};

export function buildHistory(): Uint8Array {
  const blobs = new Map<string, Buffer>(Object.entries(FILES).map(([name, json]) => [name, deflateRawSync(JSON.stringify(json))]));
  // The index has a fixed size, so that the offsets don't depend on it.
  const room = 8192;
  let at = 30 + 'index.json'.length + room;
  const files: Record<string, { offset: number; length: number }> = {};
  const add = (name: string, data: Buffer) => {
    files[name] = { offset: at, length: data.length };
    blobs.set(name, data);
    at += data.length;
  };
  for (const [name, data] of [...blobs]) add(name, data);
  const sparkline = { rows: [60, 60, 60], same: [30, 36, 42], located_in: [0, 0, 0] };
  const spiders = { denner_ch: { ...files['spider/denner_ch.json'], ...latest(100, 52), sparkline } };
  const brands = { Q379911: { name: 'Denner', ...files['wikidata/Q379911.json'], ...latest(60, 42), sparkline } };
  add('spider.json', deflateRawSync(JSON.stringify(spiders)));
  add('wikidata.json', deflateRawSync(JSON.stringify(brands)));
  const index = deflateRawSync(
    JSON.stringify({
      releases: DATES.map((date, i) => ({ date, pipeline_version: i === 0 ? '0.10.0' : '0.11.0' })),
      world: series(100, [40, 46, 52]),
      countries: { CH: series(60, [30, 36, 42]), FR: series(40, [10, 10, 10]) },
      classes: { shopping: series(60, [30, 36, 42]), food: series(40, [10, 10, 10]) },
      regions: { '150': ['CH', 'FR'] },
      files,
    }),
  );
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt32LE(index.length, 18);
  header.writeUInt16LE('index.json'.length, 26);
  return new Uint8Array(
    Buffer.concat([header, Buffer.from('index.json'), index, Buffer.alloc(room - index.length), ...blobs.values()]),
  );
}

export const serve =
  (zip: Uint8Array): typeof fetch =>
  async (_url, init) => {
    const wanted = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get('range') ?? '');
    if (!wanted) return new Response(zip.slice(), { status: 200 });
    const start = Number(wanted[1]);
    const body = zip.slice(start, Number(wanted[2]) + 1);
    return new Response(body, {
      status: 206,
      headers: { 'content-range': `bytes ${start}-${start + body.length - 1}/${zip.length}` },
    });
  };
