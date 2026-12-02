// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  collectionBbox,
  countBy,
  fold,
  parseIndex,
  readIndex,
  readKey,
  searchKeys,
  type KeyCollection,
  type KeyFeature,
} from './editsByKey.ts';

function feature(x: number, y: number, cls: string, topics: string, action = 'modify'): KeyFeature {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [x, y] },
    properties: {
      id: `${x},${y}`,
      action,
      topics,
      icon: 'maki-shop',
      class: cls,
      importance: 1,
    },
  };
}

// A ZIP file laid out as the pipeline writes it: index.json first, then
// one deflated GeoJSON per key, which keys may share. Only the local
// header of index.json matters to the reader.
// `padding` adds that many random bytes to the index, which the reader
// ignores, to make it longer than the first request.
function buildZip(
  keys: Record<'spider' | 'wikidata', Record<string, { name?: string; file: string }>>,
  files: Record<string, KeyCollection>,
  padding = 0,
) {
  const junk = randomBytes(padding).toString('base64');
  const blobs = Object.entries(files).map(([name, c]) => ({
    name,
    data: deflateRawSync(JSON.stringify(c)),
  }));
  // The offsets depend on the index's length, and that on the offsets,
  // so the index gets room to spare, with zeros after it.
  let room = 0;
  let indexData = Buffer.alloc(0);
  while (indexData.length === 0 || indexData.length > room) {
    room = Math.max(room, indexData.length) + 16;
    let at = 30 + 'index.json'.length + room;
    const where: Record<string, { offset: number; length: number; edits: number }> = {};
    for (const b of blobs) {
      where[b.name] = {
        offset: at,
        length: b.data.length,
        edits: files[b.name]!.features.length,
      };
      at += b.data.length;
    }
    const index: Record<string, Record<string, unknown> | string> = {
      spider: {},
      wikidata: {},
      junk,
    };
    for (const kind of ['spider', 'wikidata'] as const) {
      for (const [key, k] of Object.entries(keys[kind]))
        (index[kind] as Record<string, unknown>)[key] = {
          ...where[k.file],
          ...(k.name ? { name: k.name } : {}),
        };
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
  bbox: [5.9, 0, 10.5, 47.8],
  features: [
    feature(8.5, 47.4, 'shopping', 'opening_hours;contact'),
    feature(6.1, 46.2, 'shopping', 'contact'),
    feature(7.4, 46.9, 'food', 'wikidata', 'create'),
  ],
};

const fiji: KeyCollection = {
  type: 'FeatureCollection',
  bbox: [177.2, 0, -179.9, -16.1],
  features: [feature(177.4, -17.8, 'services', 'contact'), feature(-179.9, -16.2, 'services', 'contact')],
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
    const { fetchFn, calls } = server(buildZip(keys, { a: migros, b: fiji }, 300 * 1024));
    const index = await readIndex('x.zip', fetchFn);
    expect(calls).toHaveLength(2);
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

describe('collectionBbox', () => {
  it('takes the bbox from the file', () => {
    const bbox: [number, number, number, number] = [5.9, 45.8, 10.5, 47.8];
    expect(collectionBbox({ ...migros, bbox })).toEqual({ xmin: 5.9, ymin: 45.8, xmax: 10.5, ymax: 47.8 });
  });

  it('takes the latitudes from the features for a bbox stretched to the equator', () => {
    expect(collectionBbox(migros)).toEqual({ xmin: 5.9, ymin: 46.2, xmax: 10.5, ymax: 47.4 });
  });

  it('takes the box from the features without a bbox', () => {
    expect(collectionBbox({ type: 'FeatureCollection', features: migros.features })).toEqual({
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
    expect(collectionBbox({ type: 'FeatureCollection', features: [] })).toBeUndefined();
  });
});

describe('countBy', () => {
  it('counts classes, and each topic of an edit', () => {
    expect(Object.fromEntries(countBy(migros, 'class'))).toEqual({
      shopping: 2,
      food: 1,
    });
    expect(Object.fromEntries(countBy(migros, 'topics'))).toEqual({
      opening_hours: 1,
      contact: 2,
      wikidata: 1,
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
});
