// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the dashboard shows for a page: whose metrics, and the rows of the
// table that breaks them down. Without React, so that it can be tested.

import { toMetrics } from '../../components/linkTo.ts';
import { fold } from '../../lib/data/editsByKey.ts';
import { classKey, type ClassKey } from '../../lib/data/editsTiles.ts';
import {
  sumCounts,
  type Counter,
  type Counts,
  type Directory,
  type Latest,
  type MetricsIndex,
  type Slice,
  type Values,
} from '../../lib/data/metricsHistory.ts';
import { countryName } from '../../lib/language.ts';
import type { MetricsView, Route } from '../../lib/route.ts';
import { classLabel } from '../edits/classes.ts';
import { t, type MetricsMessageId } from './messages.ts';

// How many releases the trend and the change in the tables span; as many
// as the sparklines in metrics-history.zip.
export const TREND_RELEASES = 13;

// Which of the chart's layers are drawn; kept from page to page.
export interface ChartSettings {
  hidden: ReadonlySet<Counter>;
  share: boolean;
}

export const DEFAULT_SETTINGS: ChartSettings = { hidden: new Set(['not_for_osm']), share: false };

const REGION_NAMES: Record<string, MetricsMessageId> = {
  '002': 'region.africa',
  '009': 'region.oceania',
  '021': 'region.northamerica',
  '142': 'region.asia',
  '150': 'region.europe',
  '419': 'region.latinamerica',
};

// A region by its UN M49 code. Browsers don't all know these, so the
// names are messages.
export const regionName = (code: string): string => (REGION_NAMES[code] ? t(REGION_NAMES[code]) : code);

export const placeName = (code: string): string => {
  if (code === '') return t('none.country');
  return /^\d/.test(code) ? regionName(code) : countryName(code);
};

export const className = (key: string): string => (key === '' ? t('none.class') : classLabel(classKey(key)));

// The region a country is in.
export function regionOf(index: MetricsIndex, country: string): string | undefined {
  for (const [code, countries] of index.regions) if (countries.includes(country)) return code;
  return undefined;
}

// The places in OpenStreetMap, of those checked, in each release: null
// where there are none, or the release didn't count them.
export function shares({ rows, same, locatedIn }: { rows: Values; same: Values; locatedIn: Values }): Values {
  return rows.map((n, i) => {
    const a = same[i] ?? null;
    const b = locatedIn[i] ?? null;
    return n === null || n === 0 || a === null || b === null ? null : (a + b) / n;
  });
}

export const sharesOf = (counts: Counts): Values =>
  shares({ rows: counts.rows, same: counts.same, locatedIn: counts.located_in });

// The change from the first value to the last, if that is known; null
// without two values.
export function change(values: Values): { delta: number; from: number } | null {
  const last = values.at(-1) ?? null;
  const from = values.findIndex((v) => v !== null);
  if (last === null || from === values.length - 1) return null;
  return { delta: last - values[from]!, from };
}

export const last = (values: Values): number => values.at(-1) ?? 0;

// ---- The table ----

export interface Row {
  id: string;
  name: string;
  rows: number;
  share: number | null;
  // Undefined where the history has only the latest numbers.
  trend?: Values;
  // For a class: its color, in the table and the mosaic.
  class?: ClassKey;
  to?: (current: Route) => Route;
  // The countries of a region; `more` of them are left out.
  children?: Row[];
  more?: number;
}

export function countsRow(id: string, name: string, counts: Counts, extra: Partial<Row> = {}): Row {
  const share = sharesOf(counts);
  return { id, name, rows: last(counts.rows), share: share.at(-1) ?? null, trend: share.slice(-TREND_RELEASES), ...extra };
}

const bySize = (a: Row, b: Row) => b.rows - a.rows || (a.name < b.name ? -1 : 1);

// Rows without places in the latest release are left out.
const sorted = (rows: Row[]) => rows.filter((r) => r.rows > 0).sort(bySize);

// How many countries an open region shows, before the link to all.
const REGION_COUNTRIES = 8;

// Countries by region. `to` links a place, if it is more than a label.
export function regionRows(
  index: MetricsIndex,
  countries: ReadonlyMap<string, Counts>,
  to: (code: string) => (current: Route) => Route,
): Row[] {
  const n = index.releases.length;
  const placed = new Set<string>();
  const regions = [...index.regions].map(([code, all]) => {
    const members = all.filter((c) => countries.has(c));
    members.forEach((c) => placed.add(c));
    const children = sorted(members.map((c) => countsRow(c, placeName(c), countries.get(c)!, { to: to(c) })));
    const row = countsRow(code, regionName(code), sumCounts(members.map((c) => countries.get(c)!), n), { to: to(code) });
    row.children = children.slice(0, REGION_COUNTRIES);
    row.more = children.length - row.children.length;
    return row;
  });
  const others = [...countries]
    .filter(([c]) => !placed.has(c))
    .map(([c, counts]) => countsRow(c || '-', placeName(c), counts, c ? { to: to(c) } : {}));
  return sorted([...regions, ...others]);
}

export function countryRows(index: MetricsIndex, region: string): Row[] {
  return sorted(
    (index.regions.get(region) ?? []).flatMap((c) => {
      const counts = index.countries.get(c);
      return counts ? [countsRow(c, placeName(c), counts, { to: toMetrics({ by: 'places', key: c }) })] : [];
    }),
  );
}

export function classRows(
  classes: ReadonlyMap<string, Counts>,
  to?: (key: string) => (current: Route) => Route,
): Row[] {
  return sorted(
    [...classes].map(([key, counts]) =>
      countsRow(key || '-', className(key), counts, { class: classKey(key), ...(to && key ? { to: to(key) } : {}) }),
    ),
  );
}

// What to call a spider or Wikidata ID. Spiders go by the name that
// AllThePlaces gives them everywhere in the app.
export const keyName = (by: 'spiders' | 'brands', key: string, directory: Directory | undefined): string =>
  by === 'brands' ? (directory?.get(key)?.name ?? key) : key;

// Every spider or Wikidata ID that is in the latest release.
export function directoryRows(by: 'spiders' | 'brands', directory: Directory, release: string): Row[] {
  return sorted(
    [...directory]
      .filter(([, { latest }]) => latest.date === release)
      .map(([key, { latest, sparkline }]) => ({
        id: key,
        name: keyName(by, key, directory),
        rows: latest.rows,
        share: latest.rows > 0 ? (latest.same + latest.locatedIn) / latest.rows : null,
        ...(sparkline && { trend: shares(sparkline) }),
        to: toMetrics({ by, key }),
      })),
  );
}

// The spiders or Wikidata IDs in a country or region.
export function latestRows(
  by: 'spiders' | 'brands',
  latest: ReadonlyMap<string, Latest>,
  directory: Directory | undefined,
  release: string,
): Row[] {
  return sorted(
    [...latest]
      .filter(([, l]) => l.date === release)
      .map(([key, l]) => ({
        id: key,
        name: keyName(by, key, directory),
        rows: l.rows,
        share: l.rows > 0 ? (l.same + l.locatedIn) / l.rows : null,
        to: toMetrics({ by, key }),
      })),
  );
}

// ---- Inside a spider or brand ----

export type Filter = Pick<MetricsView, 'place' | 'class' | 'with'>;

// The combinations that pass the filter. Within a spider, the ones
// without a Wikidata ID add up to all of its features, and the others
// come on top, so the latter only count when filtering by an ID.
export function filterSlices(
  index: MetricsIndex,
  by: 'spiders' | 'brands',
  slices: readonly Slice[],
  filter: Filter,
): Slice[] {
  const places = filter.place === undefined ? undefined : (index.regions.get(filter.place) ?? [filter.place]);
  return slices.filter(
    (s) =>
      (places === undefined || places.includes(s.place)) &&
      (filter.class === undefined || s.class === filter.class) &&
      (filter.with === undefined ? by === 'brands' || s.with === '' : s.with === filter.with),
  );
}

// Slices added up by one dimension.
export function groupSlices(
  index: MetricsIndex,
  slices: readonly Slice[],
  dimension: 'place' | 'class' | 'with',
): Map<string, Counts> {
  const groups = new Map<string, Counts[]>();
  for (const s of slices) {
    const group = groups.get(s[dimension]);
    if (group) group.push(s.counts);
    else groups.set(s[dimension], [s.counts]);
  }
  return new Map([...groups].map(([key, list]) => [key, sumCounts(list, index.releases.length)]));
}

// The brands of a spider, or the spiders of a brand, that pass the rest
// of the filter.
export function otherRows(
  index: MetricsIndex,
  by: 'spiders' | 'brands',
  slices: readonly Slice[],
  filter: Filter,
  directory: Directory | undefined,
  to: (key: string) => (current: Route) => Route,
): Row[] {
  const { with: only, ...rest } = filter;
  const passing = filterSlices(index, 'brands', slices, rest).filter(
    (s) => s.with !== '' && (only === undefined || s.with === only),
  );
  const other = by === 'spiders' ? 'brands' : 'spiders';
  return sorted(
    [...groupSlices(index, passing, 'with')].map(([key, counts]) =>
      countsRow(key, keyName(other, key, directory), counts, { to: to(key) }),
    ),
  );
}

// ---- Search ----

export interface Hit {
  id: string;
  name: string;
  // Beside the name, such as a Q-ID.
  detail?: string;
  rows: number;
  // Countries under their region.
  indent?: boolean;
  to: (current: Route) => Route;
}

// Whether all words of the query are in the text, each at the start of a
// word, as in the map's search field.
function matcher(query: string): (text: string) => boolean {
  const words = fold(query).split(/[\s_]+/).filter(Boolean);
  return (text) => {
    const haystack = fold(text).split(/[^\p{L}\p{N}]+/u);
    return words.every((w) => haystack.some((h) => h.startsWith(w)));
  };
}

// Regions and countries; a region comes with the countries that match.
export function findPlaces(index: MetricsIndex, query: string, limit: number): Hit[] {
  const matches = matcher(query);
  const hits: Hit[] = [];
  const hit = (code: string, rows: number, indent: boolean): Hit => ({
    id: code,
    name: placeName(code),
    rows,
    indent,
    to: toMetrics({ by: 'places', key: code }),
  });
  const rowsOf = (c: string) => last(index.countries.get(c)?.rows ?? []);
  const regions = [...index.regions]
    .map(([code, countries]) => ({ code, countries, rows: countries.reduce((n, c) => n + rowsOf(c), 0) }))
    .sort((a, b) => b.rows - a.rows);
  for (const { code, countries, rows } of regions) {
    const found = query.trim() === '' ? [] : countries.filter((c) => matches(`${placeName(c)} ${c}`));
    if (found.length === 0 && !matches(regionName(code))) continue;
    hits.push(hit(code, rows, false));
    hits.push(...found.map((c) => hit(c, rowsOf(c), true)).sort((a, b) => b.rows - a.rows));
  }
  return hits.slice(0, limit);
}

export function findClasses(index: MetricsIndex, query: string): Hit[] {
  const matches = matcher(query);
  return [...index.classes]
    .filter(([key]) => key !== '' && matches(`${className(key)} ${key}`))
    .map(([key, counts]) => ({
      id: key,
      name: className(key),
      rows: last(counts.rows),
      to: toMetrics({ by: 'classes', key }),
    }))
    .sort((a, b) => b.rows - a.rows);
}

// Also finds those that are gone from the latest release, after the rest.
export function findKeys(
  by: 'spiders' | 'brands',
  directory: Directory,
  release: string,
  query: string,
  limit: number,
): Hit[] {
  const matches = matcher(query);
  const exact = query.trim().toLowerCase();
  return [...directory]
    .filter(([key, { name }]) => matches(`${name ?? ''} ${key}`))
    .map(([key, { name, latest }]) => ({
      id: key,
      name: keyName(by, key, directory),
      ...(name && { detail: by === 'brands' ? key : name }),
      rows: latest.date === release ? latest.rows : 0,
      to: toMetrics({ by, key }),
    }))
    .sort(
      (a, b) =>
        Number(b.id.toLowerCase() === exact) - Number(a.id.toLowerCase() === exact) ||
        b.rows - a.rows ||
        (a.name < b.name ? -1 : 1),
    )
    .slice(0, limit);
}
