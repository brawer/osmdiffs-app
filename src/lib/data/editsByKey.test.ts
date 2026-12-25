// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import Point from '@mapbox/point-geometry';
import { fromVectorTileJs } from '@maplibre/vt-pbf';
import { zxyToTileId } from 'pmtiles';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tileFor, type TileFeature } from './editsTiles.ts';
import type { BrandCount, SpiderStatsFile } from './spiderStats.ts';
import {
  FIRST_RANGE_BYTES,
  collectionBbox,
  countBy,
  fold,
  openKeyTiles,
  parseIndex,
  readIndex,
  readKey,
  searchPlaces,
  keysFromStats,
  searchKeys,
  tilesBbox,
  type KeyCollection,
  type KeyContextFeature,
  type KeyFeature,
} from './editsByKey.ts';

function feature(x: number, y: number, cls: string, action = 'modify'): KeyFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [x, y] },
    properties: {
      id: `${x},${y}`,
      action,
      icon: 'maki-shop',
      class: cls,
      importance: 1,
    },
  };
}

function context(x: number, y: number, fid: number, kind = 'matched'): KeyContextFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [x, y] },
    properties: { fid, kind, class: 'shopping', importance: 0.5 },
  };
}

// A key's file as the pipeline writes it: the edits, then the context
// points.
function geojson(c: KeyCollection): Buffer {
  const { context: points, ...rest } = c;
  return Buffer.from(JSON.stringify({ ...rest, features: [...c.features, ...points] }));
}

// A PMTiles key: its archive, stored as it is.
interface Tiles {
  pmtiles: Uint8Array;
  edits: number;
  context: number;
}

// A ZIP file laid out as the pipeline writes it: index.json first, then
// one deflated GeoJSON per key, or a stored PMTiles archive, which keys
// may share. Only the local header of index.json matters to the reader.
// `padding` adds that many random bytes to the index, which the reader
// ignores, to make it longer than the first request. `legacy` leaves out
// `format` and `context`, as before brawer/osmdiffs#1129.
function buildZip(
  keys: Record<'spider' | 'wikidata', Record<string, { name?: string; file: string }>>,
  files: Record<string, KeyCollection | Tiles>,
  { padding = 0, legacy = false } = {},
) {
  const junk = randomBytes(padding).toString('base64');
  const blobs = Object.entries(files).map(([name, c]) =>
    'pmtiles' in c
      ? { name, format: 'pmtiles', data: Buffer.from(c.pmtiles), edits: c.edits, context: c.context }
      : { name, format: 'geojson', data: deflateRawSync(geojson(c)), edits: c.features.length, context: c.context.length },
  );
  // The offsets depend on the index's length, and that on the offsets,
  // so the index gets room to spare, with zeros after it.
  let room = 0;
  let indexData = Buffer.alloc(0);
  while (indexData.length === 0 || indexData.length > room) {
    room = Math.max(room, indexData.length) + 16;
    let at = 30 + 'index.json'.length + room;
    const where: Record<string, Record<string, unknown>> = {};
    for (const b of blobs) {
      where[b.name] = {
        offset: at,
        length: b.data.length,
        edits: b.edits,
        ...(legacy ? {} : { format: b.format }),
      };
      at += b.data.length;
    }
    const index: Record<string, Record<string, unknown> | string> = {
      spider: {},
      wikidata: {},
      junk,
    };
    for (const kind of ['spider', 'wikidata'] as const) {
      for (const [key, k] of Object.entries(keys[kind])) {
        const blob = blobs.find((b) => b.name === k.file)!;
        (index[kind] as Record<string, unknown>)[key] = {
          ...where[k.file],
          ...(kind === 'spider' && !legacy ? { context: blob.context } : {}),
          ...(k.name ? { name: k.name } : {}),
        };
      }
    }
    indexData = deflateRawSync(JSON.stringify(index));
  }
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt32LE(indexData.length, 18);
  header.writeUInt16LE('index.json'.length, 26);
  header.writeUInt16LE(0, 28);
  return new Uint8Array(
    Buffer.concat([
      header,
      Buffer.from('index.json'),
      indexData,
      Buffer.alloc(room - indexData.length),
      ...blobs.map((b) => b.data),
    ]),
  );
}

// A PMTiles archive (spec version 3) with these tiles, uncompressed, and
// a root directory only.
function buildPmtiles(tiles: { z: number; x: number; y: number; data: Uint8Array }[], bounds: number[]): Uint8Array {
  const sorted = tiles.map((t) => ({ ...t, id: zxyToTileId(t.z, t.x, t.y) })).sort((a, b) => a.id - b.id);
  const varints: number[] = [];
  const varint = (n: number) => {
    while (n >= 0x80) {
      varints.push((n & 0x7f) | 0x80);
      n = Math.floor(n / 128);
    }
    varints.push(n);
  };
  varint(sorted.length);
  let last = 0;
  for (const t of sorted) {
    varint(t.id - last);
    last = t.id;
  }
  sorted.forEach(() => varint(1));
  for (const t of sorted) varint(t.data.length);
  // Offset + 1 for the first tile, 0 for each that follows the one before.
  sorted.forEach((_t, i) => varint(i === 0 ? 1 : 0));
  const root = Buffer.from(varints);
  const data = Buffer.concat(sorted.map((t) => Buffer.from(t.data)));
  const h = Buffer.alloc(127);
  h.write('PMTiles', 0, 'latin1');
  h.writeUInt8(3, 7);
  const u64 = (at: number, n: number) => h.writeBigUInt64LE(BigInt(n), at);
  u64(8, 127);
  u64(16, root.length);
  u64(24, 127 + root.length);
  u64(32, 0);
  u64(56, 127 + root.length);
  u64(64, data.length);
  u64(72, sorted.length);
  u64(80, sorted.length);
  u64(88, sorted.length);
  h.writeUInt8(1, 96); // clustered
  h.writeUInt8(1, 97); // no internal compression
  h.writeUInt8(1, 98); // no tile compression
  h.writeUInt8(1, 99); // MVT
  h.writeUInt8(Math.min(...sorted.map((t) => t.z)), 100);
  h.writeUInt8(Math.max(...sorted.map((t) => t.z)), 101);
  bounds.forEach((v, i) => h.writeInt32LE(Math.round(v * 1e7), 102 + 4 * i));
  return new Uint8Array(Buffer.concat([h, root, data]));
}

// A fetch that serves `bytes` with range requests, counting them.
function server(bytes: Uint8Array, honourRange = true) {
  const calls: string[] = [];
  const fetchFn = (async (_url: string, init?: RequestInit) => {
    const range = new Headers(init?.headers).get('Range') ?? '';
    calls.push(range);
    const m = /^bytes=(\d+)-(\d+)$/.exec(range);
    if (!honourRange || !m) return new Response(bytes.slice(), { status: 200 });
    return new Response(bytes.slice(Number(m[1]), Number(m[2]) + 1), {
      status: 206,
    });
  }) as typeof fetch;
  return { fetchFn, calls };
}

const migros: KeyCollection = {
  type: 'FeatureCollection',
  bbox: [5.9, 45.8, 10.5, 47.8],
  features: [
    feature(8.5, 47.4, 'shopping'),
    feature(6.1, 46.2, 'shopping'),
    feature(7.4, 46.9, 'food', 'create'),
  ],
  context: [],
};

const fiji: KeyCollection = {
  type: 'FeatureCollection',
  bbox: [177.2, -17.8, -179.9, -16.2],
  features: [feature(177.4, -17.8, 'services'), feature(-179.9, -16.2, 'services')],
  context: [],
};

const keys = {
  spider: { migros_ch: { file: 'a' }, fiji_post: { file: 'b' } },
  wikidata: { Q680727: { name: 'Migros', file: 'a' }, Q7777: { file: 'b' } },
};

describe('readIndex', () => {
  it('reads the index in one request when it fits', async () => {
    const { fetchFn, calls } = server(buildZip(keys, { a: migros, b: fiji }));
    const index = await readIndex('x.zip', fetchFn);
    expect(calls).toHaveLength(1);
    expect(Object.keys(index.spider).sort()).toEqual(['fiji_post', 'migros_ch']);
    expect(index.wikidata.Q680727).toMatchObject({ name: 'Migros', edits: 3 });
    expect(index.wikidata.Q7777?.name).toBeUndefined();
  });

  it('fetches the rest of a long index with a second request', async () => {
    const { fetchFn, calls } = server(buildZip(keys, { a: migros, b: fiji }, { padding: 300 * 1024 }));
    const index = await readIndex('x.zip', fetchFn);
    expect(calls).toHaveLength(2);
    // It starts where the first one ended.
    expect(calls[0]).toBe(`bytes=0-${FIRST_RANGE_BYTES - 1}`);
    expect(calls[1]).toMatch(new RegExp(`^bytes=${FIRST_RANGE_BYTES}-`));
    expect(index.spider.migros_ch?.edits).toBe(3);
  });

  it('copes with a server that ignores Range', async () => {
    const { fetchFn } = server(buildZip(keys, { a: migros, b: fiji }), false);
    const index = await readIndex('x.zip', fetchFn);
    expect(await readKey('x.zip', index.spider.fiji_post!, fetchFn)).toEqual(fiji);
  });

  it('refuses a file that is not a ZIP', async () => {
    const { fetchFn } = server(new TextEncoder().encode('<html>not found</html>'.repeat(4)));
    await expect(readIndex('x.zip', fetchFn)).rejects.toThrow('not a ZIP');
  });

  it('skips malformed entries', () => {
    const index = parseIndex({
      spider: { a: { offset: 1, length: 2, edits: 3 }, b: { offset: 'x' } },
      wikidata: null,
    });
    expect(Object.keys(index.spider)).toEqual(['a']);
    expect(index.wikidata).toEqual({});
  });
});

describe('readKey', () => {
  it('reads a key, which a spider and a Wikidata ID may share', async () => {
    const { fetchFn } = server(buildZip(keys, { a: migros, b: fiji }));
    const index = await readIndex('x.zip', fetchFn);
    expect(index.spider.migros_ch).toMatchObject({
      offset: index.wikidata.Q680727!.offset,
    });
    expect(await readKey('x.zip', index.wikidata.Q680727!, fetchFn)).toEqual(migros);
  });
});

describe('context points and tiles (osmdiffs-app#74)', () => {
  const denner: KeyCollection = {
    type: 'FeatureCollection',
    bbox: [8.5, 47.3, 8.6, 47.4],
    features: [feature(8.5, 47.4, 'shopping')],
    context: [context(8.55, 47.35, 11), context(8.6, 47.3, 12, 'unmatched')],
  };
  const tile = new Uint8Array([1, 2, 3, 4, 5]);
  const tiles: Tiles = {
    pmtiles: buildPmtiles(
      [
        { z: 0, x: 0, y: 0, data: new Uint8Array([9]) },
        { z: 12, x: 2145, y: 1434, data: tile },
      ],
      [5.9, 45.8, 10.5, 47.8],
    ),
    edits: 60_000,
    context: 52_000,
  };
  const withTiles = {
    spider: { denner_ch: { file: 'd' }, gbfs: { file: 't' }, also_gbfs: { file: 't' } },
    wikidata: { Q7777: { file: 'b' } },
  };

  afterEach(() => vi.unstubAllGlobals());

  it('reads each key’s format, and a spider’s number of context points', async () => {
    const { fetchFn } = server(buildZip(withTiles, { d: denner, t: tiles, b: fiji }));
    const index = await readIndex('x.zip', fetchFn);
    expect(index.spider.denner_ch).toMatchObject({ format: 'geojson', edits: 1, context: 2 });
    expect(index.spider.gbfs).toMatchObject({ format: 'pmtiles', edits: 60_000, context: 52_000 });
    expect(index.spider.also_gbfs?.offset).toBe(index.spider.gbfs?.offset);
    expect(index.wikidata.Q7777).toMatchObject({ format: 'geojson', context: 0 });
  });

  it('takes a key without a format as GeoJSON without context points', async () => {
    const { fetchFn } = server(buildZip(keys, { a: migros, b: fiji }, { legacy: true }));
    const index = await readIndex('x.zip', fetchFn);
    expect(index.spider.migros_ch).toMatchObject({ format: 'geojson', context: 0 });
    expect(await readKey('x.zip', index.spider.migros_ch!, fetchFn)).toEqual(migros);
  });

  it('separates a spider’s context points from its edits', async () => {
    const { fetchFn } = server(buildZip(withTiles, { d: denner, t: tiles, b: fiji }));
    const index = await readIndex('x.zip', fetchFn);
    const collection = await readKey('x.zip', index.spider.denner_ch!, fetchFn);
    expect(collection).toEqual(denner);
    expect(Object.fromEntries(countBy(collection, 'action'))).toEqual({ modify: 1 });
  });

  it('won’t inflate a PMTiles key', async () => {
    const { fetchFn } = server(buildZip(withTiles, { d: denner, t: tiles, b: fiji }));
    const index = await readIndex('x.zip', fetchFn);
    await expect(readKey('x.zip', index.spider.gbfs!, fetchFn)).rejects.toThrow('pmtiles');
  });

  it('reads a PMTiles key’s tiles with range requests at its offset', async () => {
    const zip = buildZip(withTiles, { d: denner, t: tiles, b: fiji });
    const { fetchFn, calls } = server(zip);
    const index = await readIndex('x.zip', fetchFn);
    const entry = index.spider.gbfs!;
    calls.length = 0;
    vi.stubGlobal('fetch', fetchFn);
    const archive = openKeyTiles('https://example.org/x.zip', entry);
    expect(archive.source.getKey()).toBe(`https://example.org/x.zip@${entry.offset}`);
    expect(await tilesBbox(archive)).toEqual({ xmin: 5.9, ymin: 45.8, xmax: 10.5, ymax: 47.8 });
    expect(new Uint8Array((await archive.getZxy(12, 2145, 1434))!.data)).toEqual(tile);
    expect(await archive.getZxy(12, 0, 0)).toBeUndefined();
    // The header's 16 KB stop at the end of the key's data.
    expect(calls[0]).toBe(`bytes=${entry.offset}-${entry.offset + entry.length - 1}`);
    for (const range of calls) {
      const [start, end] = range.slice('bytes='.length).split('-').map(Number) as [number, number];
      expect(start).toBeGreaterThanOrEqual(entry.offset);
      expect(end).toBeLessThan(entry.offset + entry.length);
    }
  });

  it('searches a key’s places, in GeoJSON or in its z12 tiles', async () => {
    const fids = (features: TileFeature[]) =>
      features.filter((f) => f.layer === 'context').map((f) => [f.properties.fid, f.properties.detail_offset]);
    expect(await searchPlaces({ format: 'geojson', collection: denner }).search([8.55, 47.35], fids)).toEqual([
      [11, undefined],
      [12, undefined],
    ]);

    const data = fromVectorTileJs({
      layers: {
        context: {
          version: 2,
          name: 'context',
          extent: 4096,
          length: 1,
          feature: () => ({
            id: undefined,
            type: 1,
            extent: 4096,
            properties: { fid: 11, kind: 'matched', detail_offset: 5e9, detail_length: 700 },
            loadGeometry: () => [[new Point(2048, 2048)]],
          }),
        },
      },
    } as unknown as Parameters<typeof fromVectorTileJs>[0]);
    const [x, y] = tileFor(8.55, 47.35, 12);
    const zip = buildZip(
      { spider: { gbfs: { file: 't' } }, wikidata: {} },
      { t: { pmtiles: buildPmtiles([{ z: 12, x, y, data }], [5.9, 45.8, 10.5, 47.8]), edits: 0, context: 1 } },
    );
    const { fetchFn } = server(zip);
    const index = await readIndex('x.zip', fetchFn);
    vi.stubGlobal('fetch', fetchFn);
    const archive = openKeyTiles('https://example.org/y.zip', index.spider.gbfs!);
    const found = await searchPlaces({ format: 'pmtiles', archive, sourceUrl: '', bbox: undefined }).search([8.55, 47.35], fids);
    expect(found).toEqual([[11, 5e9]]);
  });
});

describe('collectionBbox', () => {
  it('takes the bbox from the file, not from the features', () => {
    expect(collectionBbox(migros)).toEqual({ xmin: 5.9, ymin: 45.8, xmax: 10.5, ymax: 47.8 });
  });

  it('takes a bbox that touches the equator as is', () => {
    const bbox: [number, number, number, number] = [-0.5, 0, 0.5, 5.6];
    expect(collectionBbox({ ...migros, bbox })).toEqual({ xmin: -0.5, ymin: 0, xmax: 0.5, ymax: 5.6 });
  });

  it('takes the box from the features without a bbox', () => {
    expect(collectionBbox({ type: 'FeatureCollection', features: migros.features, context: [] })).toEqual({
      xmin: 6.1,
      ymin: 46.2,
      xmax: 8.5,
      ymax: 47.4,
    });
  });

  it('keeps a box across the antimeridian', () => {
    expect(collectionBbox(fiji)).toEqual({
      xmin: 177.2,
      ymin: -17.8,
      xmax: -179.9,
      ymax: -16.2,
    });
  });

  it('has no box for no features', () => {
    expect(collectionBbox({ type: 'FeatureCollection', features: [], context: [] })).toBeUndefined();
  });

  it('counts context points, for a spider with no edits', () => {
    expect(collectionBbox({ type: 'FeatureCollection', features: [], context: [context(8.5, 47.4, 1)] })).toEqual({
      xmin: 8.5,
      ymin: 47.4,
      xmax: 8.5,
      ymax: 47.4,
    });
  });
});

describe('countBy', () => {
  it('counts classes and actions', () => {
    expect(Object.fromEntries(countBy(migros, 'class'))).toEqual({
      shopping: 2,
      food: 1,
    });
    expect(Object.fromEntries(countBy(migros, 'action'))).toEqual({
      modify: 2,
      create: 1,
    });
  });
});

describe('searchKeys', () => {
  const index = parseIndex({
    spider: {
      migros_ch: { offset: 0, length: 1, edits: 30 },
      migrolino_ch: { offset: 0, length: 1, edits: 5 },
      zurich_kb: { offset: 0, length: 1, edits: 2 },
    },
    wikidata: {
      Q680727: { offset: 0, length: 1, edits: 30, name: 'Migros' },
      Q1: { offset: 0, length: 1, edits: 900, name: 'Migros Bank' },
      Q2: { offset: 0, length: 1, edits: 4, name: 'Zürcher Kantonalbank' },
    },
  });

  it('folds accents and case', () => {
    expect(fold('Zürich')).toBe('zurich');
  });

  it('finds names by word prefixes, most edits first', () => {
    const hits = searchKeys(index, 'migr');
    expect(hits.wikidata.map((h) => h.label)).toEqual(['Migros Bank', 'Migros']);
    expect(hits.spider.map((h) => h.key)).toEqual(['migros_ch', 'migrolino_ch']);
    expect(searchKeys(index, 'zurcher kant').wikidata.map((h) => h.key)).toEqual(['Q2']);
  });

  it('puts a pasted key first', () => {
    expect(searchKeys(index, 'Q680727').wikidata[0]?.key).toBe('Q680727');
    expect(searchKeys(index, 'migros_ch').spider[0]?.key).toBe('migros_ch');
  });

  it('finds nothing for an empty query', () => {
    expect(searchKeys(index, '  ')).toEqual({ wikidata: [], spider: [] });
  });

  // osmdiffs-app#67.
  describe('keys without edits', () => {
    // Since brawer/osmdiffs#1129, a spider whose places all led to no
    // edit is in the index with 0 edits.
    const withContext = parseIndex({
      spider: {
        migros_ch: { offset: 0, length: 1, edits: 30, context: 400 },
        migros_de: { offset: 9, length: 1, edits: 0, context: 12, format: 'geojson' },
      },
      wikidata: { Q680727: { offset: 0, length: 1, edits: 30, name: 'Migros' } },
    });
    const extra = {
      spider: ['migros_ch', 'migros_de', 'migros_fr'],
      wikidata: new Map<string, string | undefined>([
        ['Q680727', 'Migros'],
        ['Q3', 'Migros Gastronomie'],
        ['Q4', undefined],
      ]),
    };

    it('lists them after the keys with edits', () => {
      const hits = searchKeys(withContext, 'migros', 8, extra);
      expect(hits.spider.map((h) => [h.key, h.edits])).toEqual([
        ['migros_ch', 30],
        ['migros_de', 0],
        ['migros_fr', 0],
      ]);
      expect(hits.wikidata.map((h) => [h.label, h.edits])).toEqual([
        ['Migros', 30],
        ['Migros Gastronomie', 0],
      ]);
    });

    it('finds a pasted ID without a name', () => {
      expect(searchKeys(withContext, 'q4', 8, extra).wikidata).toEqual([
        { kind: 'wikidata', key: 'Q4', label: 'Q4', edits: 0 },
      ]);
    });

    it('puts an exact key without edits before others with edits', () => {
      expect(searchKeys(withContext, 'migros_fr', 8, extra).spider[0]).toEqual({
        kind: 'spider',
        key: 'migros_fr',
        label: 'migros_fr',
        edits: 0,
      });
    });

    it('takes every spider and named Wikidata ID from the statistics', () => {
      const brand = (wikidataId: string | null, name: string | null) => ({ wikidataId, name }) as BrandCount;
      const file = {
        spiders: [
          { spider: 'migros_ch', brands: [brand('Q680727', null), brand(null, null)] },
          { spider: 'migros_fr', brands: [brand('Q680727', 'Migros'), brand('Q3', 'Migros Gastronomie')] },
        ],
      } as unknown as SpiderStatsFile;
      const keys = keysFromStats(file);
      expect(keys.spider).toEqual(['migros_ch', 'migros_fr']);
      expect([...keys.wikidata]).toEqual([
        ['Q680727', 'Migros'],
        ['Q3', 'Migros Gastronomie'],
      ]);
    });
  });
});
