// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Reads metrics-history.zip (osmdiffs-app#201), as described in
// https://github.com/brawer/osmdiffs/blob/main/docs/outputs/METRICS_HISTORY.md:
// what became of the AllThePlaces features in every release so far. Like
// edits-by-key.zip, it is a ZIP whose first entry, index.json, says where
// the others are, so that a page of the dashboard takes a few small range
// requests.
//
// Every series here is aligned to the releases of the index: one number
// for each release, 0 where the file has no row, and null where that
// release didn't count this yet.

import { inflate, range, readFirstEntry } from './editsByKey.ts';

export const COUNTERS = [
  'dump_features',
  'not_for_osm',
  'held_back',
  'no_geometry',
  'bad_geometry',
  'no_kind',
  'no_matcher',
  'rows',
  'same',
  'located_in',
  'missing_in_osm',
  'missing_no_candidate',
  'missing_rejected',
  'missing_taken',
  'no_address',
  'coarse',
  'fine_unparsed',
  'fine',
  'partly_parsed',
] as const;
export type Counter = (typeof COUNTERS)[number];

export type Values = readonly (number | null)[];
export type Counts = Readonly<Record<Counter, Values>>;

export interface Release {
  // The release date, such as 2026-12-30.
  date: string;
  pipelineVersion: string;
}

interface Span {
  offset: number;
  length: number;
}

export interface MetricsIndex {
  url: string;
  // Oldest first.
  releases: readonly Release[];
  world: Counts;
  // By ISO 3166-1 code; '' for features outside any country.
  countries: ReadonlyMap<string, Counts>;
  // By class; '' for features without one.
  classes: ReadonlyMap<string, Counts>;
  // The countries of each region, by its UN M49 code.
  regions: ReadonlyMap<string, readonly string[]>;
  files: ReadonlyMap<string, Span>;
}

// The numbers of a key's latest release.
export interface Latest {
  date: string;
  rows: number;
  same: number;
  locatedIn: number;
}

// A spider, or a brand, operator or network, in its directory.
export interface DirectoryEntry extends Span {
  name?: string;
  latest: Latest;
  // Over the last few releases. Undefined in files from before
  // brawer/osmdiffs added located_in to it, without which the share of
  // places in OpenStreetMap isn't known.
  sparkline?: { rows: Values; same: Values; locatedIn: Values };
}

export type Directory = ReadonlyMap<string, DirectoryEntry>;
export type DirectoryKind = 'spider' | 'wikidata';

// One combination of the other dimensions within a spider or Wikidata ID;
// '' where the features have none.
export interface Slice {
  place: string;
  class: string;
  // The Wikidata ID within a spider, or the spider within a Wikidata ID.
  with: string;
  counts: Counts;
}

// What is inside a country or region.
export interface PlaceDetail {
  classes: ReadonlyMap<string, Counts>;
  spiders: ReadonlyMap<string, Latest>;
  wikidata: ReadonlyMap<string, Latest>;
}

type Fetch = typeof fetch;
type Raw = Record<string, unknown>;

const object = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const number = (value: unknown): number | null => (typeof value === 'number' ? value : null);

// A series of the file, aligned to `releases`.
export function alignSeries(raw: unknown, releases: readonly Release[]): Counts {
  const series = object(raw);
  const at = new Map(list(series.dates).map((date, i) => [date, i]));
  return Object.fromEntries<Values>(
    COUNTERS.map((name): [Counter, Values] => {
      const values = Array.isArray(series[name]) ? (series[name] as unknown[]) : undefined;
      return [
        name,
        releases.map(({ date }) => {
          const i = at.get(date);
          return i === undefined ? 0 : number(values?.[i]);
        }),
      ];
    }),
  ) as Counts;
}

function seriesMap(raw: unknown, releases: readonly Release[]): Map<string, Counts> {
  return new Map(Object.entries(object(raw)).map(([key, series]) => [key, alignSeries(series, releases)]));
}

// Adds up series; a release counts as null if any of them does.
export function sumCounts(series: Iterable<Counts>, releases: number): Counts {
  const sums = Object.fromEntries(COUNTERS.map((name) => [name, new Array<number | null>(releases).fill(0)])) as Record<
    Counter,
    (number | null)[]
  >;
  for (const counts of series) {
    for (const name of COUNTERS) {
      const sum = sums[name];
      for (let i = 0; i < releases; i++) {
        const a = sum[i]!;
        const b = counts[name][i]!;
        sum[i] = a === null || b === null ? null : a + b;
      }
    }
  }
  return sums;
}

function span(raw: unknown): Span | undefined {
  const { offset, length } = object(raw);
  return typeof offset === 'number' && typeof length === 'number' ? { offset, length } : undefined;
}

export function parseMetricsIndex(json: unknown, url: string): MetricsIndex {
  const root = object(json);
  const releases = list(root.releases)
    .map(object)
    .filter((r) => typeof r.date === 'string')
    .map((r): Release => ({ date: text(r.date), pipelineVersion: text(r.pipeline_version) }));
  if (releases.length === 0) throw new Error(`${url}: no releases`);
  const files = new Map<string, Span>();
  for (const [name, value] of Object.entries(object(root.files))) {
    const at = span(value);
    if (at) files.set(name, at);
  }
  return {
    url,
    releases,
    world: alignSeries(root.world, releases),
    countries: seriesMap(root.countries, releases),
    classes: seriesMap(root.classes, releases),
    regions: new Map(Object.entries(object(root.regions)).map(([code, countries]) => [code, list(countries).map(text)])),
    files,
  };
}

function parseLatest(raw: unknown): Latest {
  const latest = object(raw);
  return {
    date: text(latest.date),
    rows: number(latest.rows) ?? 0,
    same: number(latest.same) ?? 0,
    locatedIn: number(latest.located_in) ?? 0,
  };
}

export function parseDirectory(json: unknown): Directory {
  const directory = new Map<string, DirectoryEntry>();
  for (const [key, value] of Object.entries(object(json))) {
    const raw = object(value);
    const at = span(raw);
    if (!at) continue;
    const entry: DirectoryEntry = { ...at, latest: parseLatest(raw.latest) };
    if (typeof raw.name === 'string' && raw.name !== '') entry.name = raw.name;
    const sparkline = object(raw.sparkline);
    if (Array.isArray(sparkline.located_in)) {
      entry.sparkline = {
        rows: list(sparkline.rows).map(number),
        same: list(sparkline.same).map(number),
        locatedIn: list(sparkline.located_in).map(number),
      };
    }
    directory.set(key, entry);
  }
  return directory;
}

export function parseSlices(json: unknown, kind: DirectoryKind, releases: readonly Release[]): Slice[] {
  return list(object(json).series).map((value) => {
    const raw = object(value);
    return {
      place: text(raw.country),
      class: text(raw.class),
      with: text(kind === 'spider' ? raw.wikidata : raw.spider),
      counts: alignSeries(raw, releases),
    };
  });
}

export function parsePlace(json: unknown, releases: readonly Release[]): PlaceDetail {
  const root = object(json);
  const latest = (raw: unknown) =>
    new Map(Object.entries(object(raw)).map(([key, value]) => [key, parseLatest(object(value).latest)]));
  return {
    classes: seriesMap(root.classes, releases),
    spiders: latest(root.spiders),
    wikidata: latest(root.wikidata),
  };
}

// ---- Loading ----

export async function readMetricsIndex(url: string, fetchFn: Fetch = fetch): Promise<MetricsIndex> {
  return parseMetricsIndex(await readFirstEntry(url, fetchFn), url);
}

async function readEntry(url: string, at: Span, fetchFn: Fetch): Promise<unknown> {
  return JSON.parse(await inflate(await range(url, at.offset, at.length, fetchFn))) as unknown;
}

export async function readDirectory(index: MetricsIndex, kind: DirectoryKind, fetchFn: Fetch = fetch): Promise<Directory> {
  const at = index.files.get(`${kind}.json`);
  return at ? parseDirectory(await readEntry(index.url, at, fetchFn)) : new Map();
}

// The series of a spider or Wikidata ID, from its entry in the directory.
export async function readSlices(
  index: MetricsIndex,
  kind: DirectoryKind,
  entry: DirectoryEntry,
  fetchFn: Fetch = fetch,
): Promise<Slice[]> {
  return parseSlices(await readEntry(index.url, entry, fetchFn), kind, index.releases);
}

// What is inside a country or region, by its code; undefined if the
// history doesn't have it.
export async function readPlace(
  index: MetricsIndex,
  code: string,
  fetchFn: Fetch = fetch,
): Promise<PlaceDetail | undefined> {
  const at = index.files.get(`${index.regions.has(code) ? 'region' : 'country'}/${code}.json`);
  return at && parsePlace(await readEntry(index.url, at, fetchFn), index.releases);
}
