// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Reads edits-by-key.zip (osmdiffs-app#54), as described in the
// `edits-by-key.zip` section of brawer/osmdiffs' docs/outputs/EDITS_TILES.md:
// every edit of one AllThePlaces spider, or of one Wikidata ID as brand,
// operator or network, as a small GeoJSON file, for a map filtered to
// that key.
//
// No ZIP library is needed. `index.json` is the first entry, so its local
// header is at offset 0: the 4 bytes at offset 18 are the length of its
// deflated data, which starts at 30 + the two 2-byte lengths at offsets
// 26 and 28 (little endian). The index then gives each key's `offset`
// and `length`, which point at its deflated data itself. One range
// request gets the start of the file, maybe a second the rest of the
// index, and one more per key.

import type { Bbox } from './bbox.ts';

export type KeyKind = 'spider' | 'wikidata';

export interface KeyEntry {
  offset: number;
  length: number;
  // How many edits the key has.
  edits: number;
  // For a Wikidata ID, a name to show for it, such as "Migros".
  name?: string;
}

export interface KeyIndex {
  spider: Record<string, KeyEntry>;
  wikidata: Record<string, KeyEntry>;
}

// One edit of a key, as in the detail of edits.pmtiles.
export interface KeyFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: {
    id: string;
    action: string;
    topics: string;
    icon: string;
    class: string;
    importance: number;
  };
}

export interface KeyCollection {
  type: 'FeatureCollection';
  // [west, south, east, north]; west > east across the antimeridian.
  bbox?: [number, number, number, number];
  features: KeyFeature[];
}

// The first request: enough for the index of the 2026-11-23 planet
// (200 KB deflated) in one go.
export const FIRST_RANGE_BYTES = 256 * 1024;

type Fetch = typeof fetch;

async function range(url: string, start: number, length: number, fetchFn: Fetch): Promise<Uint8Array> {
  const res = await fetchFn(url, {
    headers: { Range: `bytes=${start}-${start + length - 1}` },
  });
  if (!res.ok) throw new Error(`GET ${url} (${start}+${length}): ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // A server that ignores Range answers 200 with the whole file.
  return res.status === 200 && bytes.length > length ? bytes.subarray(start, start + length) : bytes;
}

export async function inflate(deflated: Uint8Array): Promise<string> {
  const stream = new Blob([deflated as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

function u16(b: Uint8Array, at: number): number {
  return b[at]! | (b[at + 1]! << 8);
}

function u32(b: Uint8Array, at: number): number {
  return (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;
}

function isEntry(value: unknown): value is KeyEntry {
  const e = value as Partial<KeyEntry> | null;
  return typeof e?.offset === 'number' && typeof e.length === 'number' && typeof e.edits === 'number';
}

export function parseIndex(json: unknown): KeyIndex {
  const index: KeyIndex = { spider: {}, wikidata: {} };
  const root = json as Partial<Record<KeyKind, Record<string, unknown>>> | null;
  for (const kind of ['spider', 'wikidata'] as const) {
    for (const [key, value] of Object.entries(root?.[kind] ?? {})) {
      if (!isEntry(value)) continue;
      const entry: KeyEntry = {
        offset: value.offset,
        length: value.length,
        edits: value.edits,
      };
      if (typeof value.name === 'string' && value.name !== '') entry.name = value.name;
      index[kind][key] = entry;
    }
  }
  return index;
}

export async function readIndex(url: string, fetchFn: Fetch = fetch): Promise<KeyIndex> {
  const head = await range(url, 0, FIRST_RANGE_BYTES, fetchFn);
  if (head.length < 30 || u32(head, 0) !== 0x04034b50) throw new Error(`${url}: not a ZIP file`);
  const length = u32(head, 18);
  const start = 30 + u16(head, 26) + u16(head, 28);
  const data =
    start + length <= head.length ? head.subarray(start, start + length) : await range(url, start, length, fetchFn);
  return parseIndex(JSON.parse(await inflate(data)));
}

export async function readKey(url: string, entry: KeyEntry, fetchFn: Fetch = fetch): Promise<KeyCollection> {
  const json = JSON.parse(await inflate(await range(url, entry.offset, entry.length, fetchFn))) as KeyCollection;
  return {
    ...json,
    features: Array.isArray(json.features) ? json.features : [],
  };
}

// The box to fit the map to: the key's `bbox` from the pipeline, which
// handles the antimeridian. Runs before brawer/osmdiffs#1117 stretched it
// to the equator, leaving a south or north of exactly 0; for such a box,
// the latitudes are taken from the features and its longitudes kept.
// Once no published release has the bug, the fallback can go
// (osmdiffs-app#69).
export function collectionBbox(collection: KeyCollection): Bbox | undefined {
  const features = collection.features;
  if (features.length === 0) return undefined;
  const b = collection.bbox;
  if (b && b[1] !== 0 && b[3] !== 0) return { xmin: b[0], ymin: b[1], xmax: b[2], ymax: b[3] };
  let ymin = Infinity;
  let ymax = -Infinity;
  let xmin = Infinity;
  let xmax = -Infinity;
  for (const f of features) {
    const [x, y] = f.geometry.coordinates;
    ymin = Math.min(ymin, y);
    ymax = Math.max(ymax, y);
    xmin = Math.min(xmin, x);
    xmax = Math.max(xmax, x);
  }
  return b ? { xmin: b[0], ymin, xmax: b[2], ymax } : { xmin, ymin, xmax, ymax };
}

// How many of a key's edits there are of each value of a property, such
// as each class, or each topic (an edit with two topics counts for both).
export function countBy(collection: KeyCollection, property: 'class' | 'topics' | 'action'): Map<string, number> {
  const counts = new Map<string, number>();
  for (const f of collection.features) {
    const value = String(f.properties[property] ?? '');
    for (const v of property === 'topics' ? value.split(';').filter(Boolean) : [value]) {
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
  }
  return counts;
}

// ---- Search ----

export interface KeyHit {
  kind: KeyKind;
  key: string;
  // What to show: a Wikidata ID's name, or the spider's own name.
  label: string;
  edits: number;
}

// Lower case, without accents, for matching "zurich" to "Zürich".
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

// The keys whose name, ID or spider name has a word that starts with
// each word of the query: Wikidata names first (what most people look
// for), then spiders, each by their number of edits. A pasted Q-ID or
// spider name that is a key comes first of all.
export function searchKeys(index: KeyIndex, query: string, limit = 8): { wikidata: KeyHit[]; spider: KeyHit[] } {
  const words = fold(query)
    .split(/[\s_]+/)
    .filter(Boolean);
  if (words.length === 0) return { wikidata: [], spider: [] };
  const exact = query.trim();
  const search = (kind: KeyKind): KeyHit[] => {
    const hits: (KeyHit & { exact: boolean })[] = [];
    for (const [key, entry] of Object.entries(index[kind])) {
      const label = kind === 'wikidata' ? (entry.name ?? key) : key;
      const haystack = fold(`${label} ${key}`).split(/[^\p{L}\p{N}]+/u);
      const isExact = key.toLowerCase() === exact.toLowerCase();
      if (isExact || words.every((w) => haystack.some((h) => h.startsWith(w)))) {
        hits.push({ kind, key, label, edits: entry.edits, exact: isExact });
      }
    }
    hits.sort((a, b) => Number(b.exact) - Number(a.exact) || b.edits - a.edits || (a.label < b.label ? -1 : 1));
    return hits.slice(0, limit).map(({ exact: _exact, ...hit }) => hit);
  };
  return { wikidata: search('wikidata'), spider: search('spider') };
}
