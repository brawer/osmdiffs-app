// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Reads edits-by-key.zip (osmdiffs-app#54), as described in the
// `edits-by-key.zip` section of brawer/osmdiffs' docs/outputs/EDITS_TILES.md:
// every edit of one AllThePlaces spider, or of one Wikidata ID as brand,
// operator or network, as a small GeoJSON file, for a map filtered to
// that key. A spider's file also has its context points, the features
// that led to no edit (osmdiffs-app#74), which the map of all edits
// leaves out.
//
// A key with more than 100,000 features is a PMTiles archive instead,
// from z0 to z12, with the layers `edits` and `context`. It is stored in
// the ZIP without compression, so the map reads its tiles with range
// requests at the key's `offset` plus the offsets inside the archive. At
// z12, its context points have all the properties of a GeoJSON key's;
// not in files from before osmdiffs#1341.
//
// No ZIP library is needed. `index.json` is the first entry, so its local
// header is at offset 0: the 4 bytes at offset 18 are the length of its
// deflated data, which starts at 30 + the two 2-byte lengths at offsets
// 26 and 28 (little endian). The index then gives each key's `offset`
// and `length`, which point at its deflated data itself. One range
// request gets the start of the file, maybe a second the rest of the
// index, and one more per key.

import { FetchSource, PMTiles, type RangeResponse, type Source } from 'pmtiles';
import type { Bbox } from './bbox.ts';
import type { FeatureSearch } from './details.ts';
import { CONTEXT_LAYER, EditsTiles, type TileFeature } from './editsTiles.ts';
import type { SpiderStatsFile } from './spiderStats.ts';

export type KeyKind = 'spider' | 'wikidata';

// How a key's data is stored: deflated GeoJSON, or a PMTiles archive.
export type KeyFormat = 'geojson' | 'pmtiles';

export interface KeyEntry {
  offset: number;
  length: number;
  // Files from before brawer/osmdiffs#1129 have no `format`, and only
  // GeoJSON.
  format: KeyFormat;
  // How many edits the key has.
  edits: number;
  // For a spider, how many of its features led to no edit; 0 in files
  // from before brawer/osmdiffs#1129.
  context: number;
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
    icon: string;
    class: string;
    importance: number;
    // Where its details are in details.zip.
    detail_offset?: number;
    detail_length?: number;
  };
}

// One feature of a spider that led to no edit.
export interface KeyContextFeature {
  type: 'Feature';
  geometry: { type: 'Point'; coordinates: [number, number] };
  properties: {
    fid: number;
    // "matched" or "unmatched".
    kind: string;
    // Not in files from before osmdiffs#1341.
    icon?: string;
    class: string;
    importance: number;
    detail_offset?: number;
    detail_length?: number;
  };
}

export interface KeyCollection {
  type: 'FeatureCollection';
  // [west, south, east, north]; west > east across the antimeridian.
  bbox?: [number, number, number, number];
  // The edits. In the file, the context points follow them; here they
  // are apart, in `context`.
  features: KeyFeature[];
  context: KeyContextFeature[];
}

// A key's data, as loaded: its features, or its tiles.
export type KeyData =
  | { format: 'geojson'; collection: KeyCollection }
  | {
      format: 'pmtiles';
      archive: PMTiles;
      // The `pmtiles://` URL of the archive, once added to the map's
      // protocol.
      sourceUrl: string;
      bbox: Bbox | undefined;
    };

// The first request: enough for the index of the 2026-11-23 planet
// (200 KB deflated) in one go.
export const FIRST_RANGE_BYTES = 256 * 1024;

type Fetch = typeof fetch;

export async function range(url: string, start: number, length: number, fetchFn: Fetch): Promise<Uint8Array> {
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
        format: value.format === 'pmtiles' ? 'pmtiles' : 'geojson',
        edits: value.edits,
        context: typeof value.context === 'number' ? value.context : 0,
      };
      if (typeof value.name === 'string' && value.name !== '') entry.name = value.name;
      index[kind][key] = entry;
    }
  }
  return index;
}

// The JSON in the first entry of a ZIP file, which is its index, here as
// in metrics-history.zip.
export async function readFirstEntry(url: string, fetchFn: Fetch = fetch): Promise<unknown> {
  const head = await range(url, 0, FIRST_RANGE_BYTES, fetchFn);
  if (head.length < 30 || u32(head, 0) !== 0x04034b50) throw new Error(`${url}: not a ZIP file`);
  const length = u32(head, 18);
  const start = 30 + u16(head, 26) + u16(head, 28);
  const end = start + length;
  let data = head.subarray(start, end);
  if (end > head.length) {
    // Only what the first request didn't get.
    const rest = await range(url, head.length, end - head.length, fetchFn);
    const whole = new Uint8Array(length);
    whole.set(data);
    whole.set(rest, data.length);
    data = whole;
  }
  return JSON.parse(await inflate(data)) as unknown;
}

export async function readIndex(url: string, fetchFn: Fetch = fetch): Promise<KeyIndex> {
  return parseIndex(await readFirstEntry(url, fetchFn));
}

// Whether a feature of a key's file is a context point: an edit has
// `action`, a context point `kind`.
function isContext(feature: KeyFeature | KeyContextFeature): feature is KeyContextFeature {
  const p = feature.properties as Partial<KeyContextFeature['properties'] & KeyFeature['properties']> | undefined;
  return p?.action === undefined && typeof p?.kind === 'string';
}

// Reads a GeoJSON key.
export async function readKey(url: string, entry: KeyEntry, fetchFn: Fetch = fetch): Promise<KeyCollection> {
  if (entry.format !== 'geojson') throw new Error(`${url}: key at ${entry.offset} is ${entry.format}, not geojson`);
  const json = JSON.parse(await inflate(await range(url, entry.offset, entry.length, fetchFn))) as {
    bbox?: KeyCollection['bbox'];
    features?: unknown;
  };
  const features: KeyFeature[] = [];
  const context: KeyContextFeature[] = [];
  for (const f of Array.isArray(json.features) ? (json.features as (KeyFeature | KeyContextFeature)[]) : []) {
    if (isContext(f)) context.push(f);
    else features.push(f);
  }
  return {
    type: 'FeatureCollection',
    ...(json.bbox ? { bbox: json.bbox } : {}),
    features,
    context,
  };
}

// The archive of a PMTiles key, inside edits-by-key.zip: every range
// request is shifted by the key's offset, and kept within its length.
// Its key, for the map's `pmtiles://` protocol and the library's caches,
// is the ZIP's URL with the offset, so keys that share data share it.
export class KeyTilesSource implements Source {
  private readonly inner: FetchSource;

  constructor(
    readonly url: string,
    readonly offset: number,
    readonly length: number,
  ) {
    this.inner = new FetchSource(url);
  }

  getKey(): string {
    return `${this.url}@${this.offset}`;
  }

  getBytes(offset: number, length: number, signal?: AbortSignal, etag?: string): Promise<RangeResponse> {
    // The header is read with the first 16 KB, which a small archive
    // may not fill.
    const n = Math.max(0, Math.min(length, this.length - offset));
    return this.inner.getBytes(this.offset + offset, n, signal, etag);
  }
}

export function openKeyTiles(url: string, entry: KeyEntry): PMTiles {
  return new PMTiles(new KeyTilesSource(url, entry.offset, entry.length));
}

// The context points of a key, for a lookup around a spot.
export function searchPlaces(data: KeyData): FeatureSearch {
  if (data.format === 'pmtiles') return new EditsTiles(data.archive);
  const features = data.collection.context.map(
    ({ geometry, properties }): TileFeature => ({ layer: CONTEXT_LAYER, properties, geometry: () => geometry }),
  );
  return { search: async (_near, find) => find(features) };
}

// The box of a PMTiles key, from its header; undefined if the header
// has none.
export async function tilesBbox(archive: PMTiles): Promise<Bbox | undefined> {
  const h = await archive.getHeader();
  if (!(h.minLon < h.maxLon && h.minLat < h.maxLat)) return undefined;
  return { xmin: h.minLon, ymin: h.minLat, xmax: h.maxLon, ymax: h.maxLat };
}

// The box to fit the map to: the key's `bbox` from the pipeline, which
// handles the antimeridian; or, for a key without one, the box of its
// features.
export function collectionBbox(collection: KeyCollection): Bbox | undefined {
  const features = [...collection.features, ...collection.context];
  if (features.length === 0) return undefined;
  const b = collection.bbox;
  if (b) return { xmin: b[0], ymin: b[1], xmax: b[2], ymax: b[3] };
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
  return { xmin, ymin, xmax, ymax };
}

// How many of a key's edits there are of each value of a property, such
// as each class.
export function countBy(collection: KeyCollection, property: 'class' | 'action'): Map<string, number> {
  const counts = new Map<string, number>();
  for (const f of collection.features) {
    const value = String(f.properties[property] ?? '');
    counts.set(value, (counts.get(value) ?? 0) + 1);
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

// Keys that may have no edits, to search beside the index
// (osmdiffs-app#67): every spider, and every Wikidata ID a spider
// produced, with a name for it where the file has one.
export interface ExtraKeys {
  spider: string[];
  wikidata: Map<string, string | undefined>;
}

// The spiders and Wikidata IDs of spider-stats.parquet. A key that is in
// the index has edits; one that isn't has none this week.
export function keysFromStats(file: SpiderStatsFile): ExtraKeys {
  const wikidata = new Map<string, string | undefined>();
  for (const s of file.spiders) {
    for (const b of s.brands) {
      if (!b.wikidataId) continue;
      if (!wikidata.has(b.wikidataId) || (b.name && !wikidata.get(b.wikidataId))) {
        wikidata.set(b.wikidataId, b.name ?? undefined);
      }
    }
  }
  return { spider: file.spiders.map((s) => s.spider), wikidata };
}

// The keys whose name, ID or spider name has a word that starts with
// each word of the query: Wikidata names first (what most people look
// for), then spiders, each by their number of edits. A pasted Q-ID or
// spider name that is a key comes first of all. Keys from `extra` that
// aren't in the index count as having no edits, and so come after those
// with edits, as do keys in the index with 0 edits: since
// brawer/osmdiffs#1129, a spider whose places all led to no edit.
export function searchKeys(
  index: KeyIndex,
  query: string,
  limit = 8,
  extra?: ExtraKeys,
): { wikidata: KeyHit[]; spider: KeyHit[] } {
  const words = fold(query)
    .split(/[\s_]+/)
    .filter(Boolean);
  if (words.length === 0) return { wikidata: [], spider: [] };
  const exact = query.trim().toLowerCase();
  const search = (kind: KeyKind): KeyHit[] => {
    const hits: (KeyHit & { exact: boolean })[] = [];
    const consider = (key: string, name: string | undefined, edits: number) => {
      const label = kind === 'wikidata' ? (name ?? key) : key;
      const haystack = fold(`${label} ${key}`).split(/[^\p{L}\p{N}]+/u);
      const isExact = key.toLowerCase() === exact;
      if (isExact || words.every((w) => haystack.some((h) => h.startsWith(w)))) {
        hits.push({ kind, key, label, edits, exact: isExact });
      }
    };
    for (const [key, entry] of Object.entries(index[kind])) consider(key, entry.name, entry.edits);
    const more: Iterable<[string, string | undefined]> =
      kind === 'wikidata' ? (extra?.wikidata ?? []) : (extra?.spider ?? []).map((k) => [k, undefined] as const);
    for (const [key, name] of more) {
      if (!Object.hasOwn(index[kind], key)) consider(key, name, 0);
    }
    hits.sort((a, b) => Number(b.exact) - Number(a.exact) || b.edits - a.edits || (a.label < b.label ? -1 : 1));
    return hits.slice(0, limit).map(({ exact: _exact, ...hit }) => hit);
  };
  return { wikidata: search('wikidata'), spider: search('spider') };
}
