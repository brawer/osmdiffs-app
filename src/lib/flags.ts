// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Flags: signs that conflation goes wrong for a spider, and whose fault
// it likely is. They are computed here in the browser from the counts in
// spider-stats.parquet, not in the pipeline, so that the thresholds can be
// tuned without waiting for a weekly run.
//
// The thresholds were tuned on the 2026-11-09 planet run (5,780 spiders,
// 4,103 with rows). The first ones, from osmdiffs-app#2, flagged 3,694
// spiders; most limits sat near the median. Now each flag asks for enough
// features to mean something, and fires on a few percent of spiders.

import {
  featureCount,
  featuresDropped,
  matchRate,
  matchRateDropped,
  type Previous,
} from './changes.ts';
import type { BrandCount, CameraStats, Creates, SpiderStats, ValueCount } from './data/spiderStats.ts';

export type LikelyCause = 'spider' | 'matcher' | 'source' | 'license';

// What flags about change compare against.
export interface FlagContext {
  // The spider in the previous file; see Previous.
  previous: Previous;
  // That file's date, such as 2026-11-09, if known.
  since: string | null;
  // Whether that file has the `creates` column; flags about new places
  // compare with it only then, and don't fire without it.
  previousHasCreates?: boolean;
}

const NO_PREVIOUS: FlagContext = { previous: undefined, since: null };

// A part of a flag's reason that links to another view of the app.
export type FlagLinkTarget =
  // A Wikidata ID's page.
  | { kind: 'wikidata'; qid: string }
  // The map, filtered to the spider: its page.
  | { kind: 'spider-edits'; spider: string };

export interface FlagLink {
  // Linked where it occurs in the reason, or added after it if it doesn't.
  text: string;
  target: FlagLinkTarget;
}

export interface Flag {
  id: string;
  label: string;
  likelyCause: LikelyCause;
  // Says who is likely at fault where CAUSE_LABELS is too broad.
  causeLabel?: string;
  // Whether the flag applies; `bins` are the distance histogram's bounds.
  test: (s: SpiderStats, bins: number[], context: FlagContext) => boolean;
  // A one-line reason, with the numbers.
  explain: (s: SpiderStats, bins: number[], context: FlagContext) => string;
  // Worth knowing, but not a problem to fix: not counted as a flag in
  // the spider list's order.
  info?: boolean;
  // Links for the spider page.
  links?: (s: SpiderStats, bins: number[], context: FlagContext) => FlagLink[];
}

const numberFormat = new Intl.NumberFormat('en');
const count = (n: number) => numberFormat.format(n);
const percent = (part: number, whole: number) => `${Math.round((100 * part) / whole)}%`;
const meters = (m: number) => `${Math.round(Math.abs(m))} m`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// The share of a histogram at or beyond `threshold` meters.
function shareAtLeast(hist: number[], bins: number[], threshold: number): { part: number; total: number } {
  // Bin i (i > 0) counts [bins[i-1], bins[i]); the last counts >= last bound.
  const first = bins.indexOf(threshold) + 1;
  const total = sum(hist);
  return { part: first > 0 ? sum(hist.slice(first)) : 0, total };
}

function offsetLength(east: number | null, north: number | null): number {
  return Math.hypot(east ?? 0, north ?? 0);
}

// "150 m west, 20 m north" for an offset, naming the larger part first.
export function describeOffset(east: number, north: number): string {
  const ew = `${meters(east)} ${east < 0 ? 'west' : 'east'}`;
  const ns = `${meters(north)} ${north < 0 ? 'south' : 'north'}`;
  return Math.abs(east) >= Math.abs(north) ? `${ew}, ${ns}` : `${ns}, ${ew}`;
}

const SHIFT_MIN_MATCHES = 20;
const SHIFT_MIN_METERS = 50;

// Brand and country rows whose matches are shifted, for spiders whose
// overall median hides a shift in one country.
export function shiftedBrands(s: SpiderStats): BrandCount[] {
  return s.brands.filter(
    (b) => b.same >= SHIFT_MIN_MATCHES && offsetLength(b.offsetEastM, b.offsetNorthM) > SHIFT_MIN_METERS,
  );
}

const LOW_COVERAGE_MIN = 20;

// Brand and country rows where OpenStreetMap has more than twice as many
// features as the spider. Only for the spider's own brands: at least 20
// of its features, and at least half of its rows. A spider that lists a
// brand in passing, such as a fuel card network listing Shell stations,
// isn't expected to have them all.
export function lowCoverageBrands(s: SpiderStats): BrandCount[] {
  return s.brands.filter(
    (b) =>
      b.wikidataId !== null &&
      b.osmFeatures !== null &&
      b.atpFeatures >= LOW_COVERAGE_MIN &&
      2 * b.atpFeatures >= s.rows &&
      b.osmFeatures > 2 * b.atpFeatures,
  );
}

// Positions copied from Google Maps place URLs (brawer/osmdiffs#973).
// The `@lat,lon` of such a URL is the map's camera center, about 0.0022°
// of longitude west of the place. The rule is the pipeline's own, which
// decides whether conflation tries the corrected position too: enough
// hits, well above the mirrored control window (dense data such as city
// trees has about as many of each), and at least a tenth of the probed
// features, so that a large spider with a few stores entered by hand
// isn't flagged.
export interface CameraCounts {
  exact: number;
  hits: number;
  control: number;
}

export function cameraCounts(s: CameraStats): CameraCounts | null {
  if (s.googleCameraCoordsHits === null) return null;
  return {
    exact: s.exactCoordsHits ?? 0,
    hits: s.googleCameraCoordsHits,
    control: s.googleCameraCoordsControl ?? 0,
  };
}

export function hasGoogleCameraCoords(s: CameraStats): boolean {
  const c = cameraCounts(s);
  return c !== null && c.hits >= 8 && c.hits >= 4 * (c.control + 1) && 10 * c.hits >= c.hits + c.exact;
}

const METERS_PER_DEGREE = 111_320;

// The latitude in the middle of a spider's features, if known; the file
// has no median, so this is the middle of its box.
function middleLatitude(s: SpiderStats): number | null {
  return s.bbox ? (s.bbox.ymin + s.bbox.ymax) / 2 : null;
}

// "0.0022°", and "0.0022° (165 m)" where the latitude is known.
export function describeLongitudeShift(deg: number, latitude: number | null): string {
  const degrees = `${Math.abs(deg).toFixed(4)}°`;
  if (latitude === null) return degrees;
  const m = Math.abs(deg) * METERS_PER_DEGREE * Math.cos((latitude * Math.PI) / 180);
  return `${degrees} (${Math.round(m)} m)`;
}

// Stacking among features of the same kind (brawer/osmdiffs#975), so that
// a car dealer's sales and service, or a bank's branch and ATM, don't
// count; older files only have the counts over all features.
const sharedPositions = (s: SpiderStats) => s.sharedPositionsSameKind ?? s.sharedPositions;
const sharedOsmFeatures = (s: SpiderStats) => s.sharedOsmFeaturesSameKind ?? s.sharedOsmFeatures;

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)';
const DAY_SELECTOR = `${DAY}(?:\\s*-\\s*${DAY})?(?:\\s*,\\s*${DAY}(?:\\s*-\\s*${DAY})?)*`;
const SPAN = '\\d{1,2}:\\d{2}\\s*-\\s*\\d{1,2}:\\d{2}';
// One day selector, if any, with its time spans; a comma may follow and
// start the next one, as in `Mo-Fr 00:00-24:00, Sa,Su 00:00-24:00`.
const SEGMENT = new RegExp(`\\s*(${DAY_SELECTOR})?\\s*(${SPAN}(?:\\s*,\\s*${SPAN})*)\\s*(?:,|$)`, 'y');

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return 60 * h! + m!;
};

// The weekdays (0 for Monday) of a selector such as `Mo-Fr,Su`; public
// and school holidays add none.
function weekdays(selector: string): number[] {
  const days: number[] = [];
  for (const part of selector.split(',')) {
    const [from, to] = part.split('-').map((d) => DAYS.indexOf(d.trim()));
    if (from === undefined || from < 0) continue;
    const end = to === undefined ? from : to;
    if (end < 0) continue;
    for (let d = from; ; d = (d + 1) % 7) {
      days.push(d);
      if (d === end) break;
    }
  }
  return days;
}

// Whether time spans such as `00:00-12:00,12:00-24:00` cover the day.
function wholeDay(spans: string): boolean {
  const ranges = spans
    .split(',')
    .map((span) => span.split('-').map((t) => minutes(t.trim())) as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let covered = 0;
  for (const [start, end] of ranges) {
    if (start > covered) return false;
    covered = Math.max(covered, end);
  }
  return covered >= 24 * 60;
}

// Whether an opening_hours value means open around the clock: `24/7`,
// but also `Mo-Su 00:00-24:00`, `00:00-24:00` or `Mo-Fr 00:00-24:00;
// Sa,Su 00:00-24:00`, where every rule covers whole days and together they
// cover the week. Anything this doesn't understand, such as `off` or
// month selectors, counts as not always open.
export function isAlwaysOpen(value: string): boolean {
  const covered = new Set<number>();
  for (const rule of value.split(/;|\|\|/)) {
    const text = rule.trim();
    if (text === '') continue;
    if (text === '24/7') {
      DAYS.forEach((_, d) => covered.add(d));
      continue;
    }
    SEGMENT.lastIndex = 0;
    while (SEGMENT.lastIndex < text.length) {
      const m = SEGMENT.exec(text);
      if (!m) return false;
      const [, selector, spans] = m;
      if (!wholeDay(spans!)) return false;
      (selector ? weekdays(selector) : DAYS.map((_, d) => d)).forEach((d) => covered.add(d));
    }
  }
  return covered.size === DAYS.length;
}

// Opening hours to quote in a reason, cut if long.
function quoteHours(value: string): string {
  const max = 60;
  return `“${value.length > max ? `${value.slice(0, max - 1)}…` : value}”`;
}

// Value quality (brawer/osmdiffs#1000): values the pipeline can't read,
// and one value given to many features. The thresholds are a first
// guess, to be tuned on the next planet run, as for osmdiffs-app#25.
export const VALUES_MIN_FEATURES = 20;
// Share of a key's values that can't be read, above which it is flagged.
export const UNPARSED_MAX_SHARE = 0.5;
// Share of the most common value, above which it is suspicious for keys
// whose value should differ from feature to feature. For name and brand,
// a high share is normal.
export const TOP_VALUE_MAX_SHARE = 0.5;
export const SHARED_VALUE_KEYS = new Set(['phone', 'email', 'opening_hours', 'addr:street']);
// The keys the shared-contact flag looks at; opening_hours has its own
// flag, and a shared street is only a hint.
const SHARED_CONTACT_KEYS = ['phone', 'email'];

export function unparsedShare(v: ValueCount): number | null {
  return v.unparsed === null || v.atp === 0 ? null : v.unparsed / v.atp;
}

export function topValueShare(v: ValueCount): number | null {
  return v.atp === 0 ? null : v.topValueAtp / v.atp;
}

export function hasManyUnparsed(v: ValueCount): boolean {
  return v.atp >= VALUES_MIN_FEATURES && (unparsedShare(v) ?? 0) > UNPARSED_MAX_SHARE;
}

export function hasSuspiciousTopValue(v: ValueCount): boolean {
  return SHARED_VALUE_KEYS.has(v.key) && v.atp >= VALUES_MIN_FEATURES && (topValueShare(v) ?? 0) > TOP_VALUE_MAX_SHARE;
}

// Keys with many values that can't be read, the worst first.
export function badValueKeys(s: SpiderStats): ValueCount[] {
  return s.values.filter(hasManyUnparsed).sort((a, b) => unparsedShare(b)! - unparsedShare(a)!);
}

// phone and email keys that most features share one value of, the way
// a spider may give its head office's number to every store.
export function sharedContactKeys(s: SpiderStats): ValueCount[] {
  return s.values
    .filter((v) => SHARED_CONTACT_KEYS.includes(v.key) && hasSuspiciousTopValue(v))
    .sort((a, b) => topValueShare(b)! - topValueShare(a)!);
}

// Features left out for missing or bad geometry (brawer/osmdiffs#1013),
// which point to a broken spider, unlike features without a kind or
// without a matcher, which mostly mean we don't handle that data yet.
// The thresholds are a first guess, to be tuned on the first planet run
// with these counts, as for osmdiffs-app#25.
export const GEOMETRY_MIN_FEATURES = 20;
export const GEOMETRY_MAX_SHARE = 0.25;

export function geometryLost(s: SpiderStats): number {
  return (s.noGeometry ?? 0) + (s.badGeometry ?? 0);
}

function hasManyWithoutGeometry(s: SpiderStats): boolean {
  const lost = geometryLost(s);
  const dump = s.dumpFeatures ?? 0;
  return lost >= GEOMETRY_MIN_FEATURES && dump > 0 && lost / dump > GEOMETRY_MAX_SHARE;
}

// New places (brawer/osmdiffs#1041). The pipeline runs the same checks
// and logs them; the thresholds are its own, from
// src/pipeline/spider_creates.rs, so that the app and the log agree.

// A brand ID that OpenStreetMap uses, but not in the countries where
// the spider's features with it are, as when standard_chartered_bank
// gave its branches in Kenya the ID of Standard Chartered Taiwan
// (alltheplaces/alltheplaces#20767).
export interface ForeignBrand {
  wikidataId: string;
  name: string | null;
  // The spider's features with the ID in countries where OpenStreetMap
  // has none with it, and those countries, most features first.
  atpFeatures: number;
  countries: string[];
  // OpenStreetMap features with the ID in the spider's other countries.
  osmFeatures: number;
}

// The pipeline's minimum, both of the spider's features in countries
// without the ID and of OSM's features with it elsewhere.
export const FOREIGN_MIN_FEATURES = 20;
// Not the pipeline's: the fewest features per country without the ID.
// A wrong ID concentrates in a few countries with many features each;
// a brand that OpenStreetMap simply lacks in many countries, such as a
// fashion label, spreads over many with a few each. On the 2026-11-23
// planet, the four wrong IDs had 18 to 2,157 features per country, the
// seven others 2 to 11.
export const FOREIGN_MIN_PER_COUNTRY = 15;

// Brands the spider likely gives another company's ID, the most
// features first.
export function foreignBrands(s: SpiderStats): ForeignBrand[] {
  const byId = new Map<string, BrandCount[]>();
  for (const b of s.brands) {
    if (b.wikidataId === null) continue;
    const rows = byId.get(b.wikidataId);
    if (rows) rows.push(b);
    else byId.set(b.wikidataId, [b]);
  }
  const found: ForeignBrand[] = [];
  for (const [wikidataId, rows] of byId) {
    const all = sum(rows.map((b) => b.atpFeatures));
    const osm = sum(rows.map((b) => b.osmFeatures ?? 0));
    const without = rows
      .filter((b) => b.country !== null && (b.osmFeatures ?? 0) === 0)
      .sort((a, b) => b.atpFeatures - a.atpFeatures);
    const atp = sum(without.map((b) => b.atpFeatures));
    if (
      osm >= FOREIGN_MIN_FEATURES &&
      atp >= FOREIGN_MIN_FEATURES &&
      2 * atp > all &&
      atp >= FOREIGN_MIN_PER_COUNTRY * without.length
    ) {
      found.push({
        wikidataId,
        name: rows.find((b) => b.name)?.name ?? null,
        atpFeatures: atp,
        countries: without.map((b) => b.country!),
        osmFeatures: osm,
      });
    }
  }
  return found.sort((a, b) => b.atpFeatures - a.atpFeatures);
}

// "IN, HK and PK", or "IN, HK, PK, MY, KE and 13 more countries"; never
// "1 more country", which takes as much room as its name.
export function listCountries(countries: string[], max = 5): string {
  if (countries.length <= 1) return countries.join('');
  if (countries.length <= max + 1) return `${countries.slice(0, -1).join(', ')} and ${countries.at(-1)}`;
  return `${countries.slice(0, max).join(', ')} and ${countries.length - max} more countries`;
}

export function skippedRows(c: Creates, reason: string): number {
  return sum(c.skipped.filter((k) => k.reason === reason).map((k) => k.rows));
}

export const TWINS_MIN = 20;
export const TWINS_MIN_SHARE = 0.05;

function hasTwins(s: SpiderStats): boolean {
  const c = s.creates;
  if (!c) return false;
  const twins = skippedRows(c, 'twin');
  return twins >= TWINS_MIN && twins >= TWINS_MIN_SHARE * c.candidates;
}

export const SIMILAR_NAME_MIN = 50;
export const SIMILAR_NAME_MIN_SHARE = 0.1;

function hasSimilarNamesNearby(s: SpiderStats): boolean {
  const c = s.creates;
  return !!c && c.similarName30m >= SIMILAR_NAME_MIN && c.similarName30m >= SIMILAR_NAME_MIN_SHARE * c.candidates;
}

export const JUMP_MIN_CREATES = 100;
export const JUMP_FACTOR = 2;

// The new places then and now, if they jumped; only against a previous
// file with the counts. A spider new since then, or without candidates
// then, counts from 0.
function createsJump(s: SpiderStats, { previous, previousHasCreates }: FlagContext): [number, number] | null {
  if (previous === undefined || !previousHasCreates) return null;
  const now = s.creates?.creates ?? 0;
  const then = previous?.creates?.creates ?? 0;
  return now >= JUMP_MIN_CREATES && now >= JUMP_FACTOR * Math.max(then, 1) ? [then, now] : null;
}

// Whether the spider's names started or stopped agreeing with
// OpenStreetMap's: its `own_names` now, if it changed.
function ownNamesChange(s: SpiderStats, { previous }: FlagContext): boolean | null {
  const now = s.creates?.ownNames;
  const then = previous?.creates?.ownNames;
  return now === undefined || now === null || then === undefined || then === null || now === then ? null : now;
}

const sinceText = (since: string | null) => (since ? `on ${since}` : 'last time');

// Minimum sizes, below which a share says little.
const MIN_MATCHES = 20;
const MIN_ROWS = 20;
const MIN_MISSING = 50;

export const FLAGS: Flag[] = [
  {
    id: 'broken',
    label: 'Spider broken',
    likelyCause: 'spider',
    test: (s) =>
      ((s.atpErrors ?? 0) > 0 && (s.dumpFeatures ?? 0) === 0) ||
      (s.atpFeatures !== null && s.dumpFeatures !== null && s.atpFeatures !== s.dumpFeatures),
    explain: (s) =>
      (s.dumpFeatures ?? 0) === 0
        ? `${s.atpErrors ?? 0} errors and no features in the dump`
        : `AllThePlaces reports ${s.atpFeatures ?? 0} features, the dump has ${s.dumpFeatures ?? 0}`,
  },
  {
    id: 'dropped',
    label: 'Dropped',
    likelyCause: 'spider',
    causeLabel: 'Likely the spider or its source',
    test: (s, _, { previous }) => !!previous && (featuresDropped(s, previous) || matchRateDropped(s, previous)),
    explain: (s, _, { previous, since }) => {
      const when = since ? `since ${since}` : 'since last time';
      const parts: string[] = [];
      if (featuresDropped(s, previous!)) {
        parts.push(`Features fell from ${featureCount(previous!)} to ${featureCount(s)} ${when}`);
      }
      if (matchRateDropped(s, previous!)) {
        const pct = (rate: number | null) => `${Math.round(100 * (rate ?? 0))}%`;
        parts.push(`${parts.length ? 'the' : 'The'} match rate fell from ${pct(matchRate(previous!))} to ${pct(matchRate(s))}${parts.length ? '' : ` ${when}`}`);
      }
      return parts.join('; ');
    },
  },
  {
    id: 'creates-jumped',
    label: 'New places jumped',
    likelyCause: 'spider',
    causeLabel: 'Likely a change in the spider',
    test: (s, _, context) => createsJump(s, context) !== null,
    explain: (s, _, context) => {
      const [then, now] = createsJump(s, context)!;
      return `${count(now)} new places, up from ${count(then)} ${sinceText(context.since)}: the spider may have gained features or changed its kinds or positions`;
    },
  },
  {
    id: 'names-changed',
    label: 'Names changed',
    likelyCause: 'spider',
    causeLabel: 'Likely a change in the spider',
    test: (s, _, context) => ownNamesChange(s, context) !== null,
    explain: (s, _, context) =>
      `Its names changed since ${context.since ?? 'last time'}: they ${ownNamesChange(s, context) ? 'no longer agree' : 'now agree'} with OpenStreetMap’s`,
  },
  {
    id: 'no-geometry',
    label: 'No geometry',
    likelyCause: 'spider',
    test: hasManyWithoutGeometry,
    explain: (s) => {
      const dump = s.dumpFeatures ?? 0;
      // A few among many would round to 0%.
      const share = (n: number) => (n / dump < 0.005 ? 'under 1%' : percent(n, dump));
      const parts = [
        ...(s.noGeometry ? [`${share(s.noGeometry)} %s no geometry`] : []),
        ...(s.badGeometry ? [`${share(s.badGeometry)} %s a geometry that can’t be used`] : []),
      ];
      // "of features have" only the first time.
      const text = parts.map((p, i) => p.replace('%s', i === 0 ? 'of features have' : 'have')).join('; ');
      return text.charAt(0).toUpperCase() + text.slice(1);
    },
  },
  {
    id: 'shifted',
    label: 'Shifted',
    likelyCause: 'spider',
    test: (s) =>
      (s.same >= SHIFT_MIN_MATCHES && offsetLength(s.offsetEastM, s.offsetNorthM) > SHIFT_MIN_METERS) ||
      shiftedBrands(s).length > 0,
    explain: (s) => {
      if (s.same >= SHIFT_MIN_MATCHES && offsetLength(s.offsetEastM, s.offsetNorthM) > SHIFT_MIN_METERS) {
        return `Matches lie a median ${describeOffset(s.offsetEastM ?? 0, s.offsetNorthM ?? 0)} of OpenStreetMap`;
      }
      const countries = [...new Set(shiftedBrands(s).map((b) => b.country ?? '?'))];
      return `Shifted in ${countries.join(', ')}`;
    },
  },
  {
    id: 'far',
    label: 'Far matches',
    likelyCause: 'spider',
    test: (s, bins) => {
      const { part, total } = shareAtLeast(s.distanceM, bins, 100);
      return total >= MIN_MATCHES && part / total > 1 / 3;
    },
    explain: (s, bins) => {
      const { part, total } = shareAtLeast(s.distanceM, bins, 100);
      return `${percent(part, total)} of matches are 100 m or more apart`;
    },
  },
  {
    id: 'stacked',
    label: 'Stacked',
    likelyCause: 'spider',
    // Car dealers and banks often list sales, service and an ATM at one
    // spot, which is right; 10% caught too many of them. Files from
    // brawer/osmdiffs#975 on leave those out, so this can come down once
    // retuned on a planet run with them.
    test: (s) => s.rows >= MIN_ROWS && sharedPositions(s) / s.rows > 0.25,
    explain: (s) =>
      `${percent(sharedPositions(s), s.rows)} of features share their position with another` +
      (s.sharedPositionsSameKind === null ? '' : ' of the same kind'),
  },
  {
    id: 'same-hours',
    label: 'Same hours everywhere',
    likelyCause: 'spider',
    // 24/7 convenience stores and fuel stations really do share their
    // hours. Files from brawer/osmdiffs#975 on say which hours, so those
    // are skipped; older ones need nearly all alike. The threshold can
    // likely come down once retuned on a planet run with them.
    test: (s) =>
      (s.openingHoursTopShare ?? 0) > 0.99 &&
      s.rows >= 50 &&
      (s.openingHoursTopValue === null || !isAlwaysOpen(s.openingHoursTopValue)),
    explain: (s) => {
      const share = `${Math.round((s.openingHoursTopShare ?? 0) * 100)}%`;
      return s.openingHoursTopValue === null
        ? `${share} of features have the same opening hours`
        : `${share} of features have ${quoteHours(s.openingHoursTopValue)}`;
    },
  },
  {
    id: 'bad-values',
    label: 'Unreadable values',
    likelyCause: 'spider',
    test: (s) => badValueKeys(s).length > 0,
    explain: (s) => {
      const keys = badValueKeys(s);
      const [worst] = keys;
      const more = keys.length > 1 ? `; also ${keys.slice(1).map((v) => `${v.key} (${percent(v.unparsed!, v.atp)})`).join(', ')}` : '';
      return `${percent(worst!.unparsed!, worst!.atp)} of ${worst!.key} values can’t be read${more}`;
    },
  },
  {
    id: 'shared-contact',
    label: 'Shared phone or email',
    likelyCause: 'spider',
    test: (s) => sharedContactKeys(s).length > 0,
    explain: (s) =>
      sharedContactKeys(s)
        .map((v) => `${percent(v.topValueAtp, v.atp)} of features with ${v.key} have the same one`)
        .join('; '),
  },
  {
    id: 'foreign-brand',
    label: 'Wrong brand ID',
    likelyCause: 'spider',
    test: (s) => foreignBrands(s).length > 0,
    explain: (s) => {
      const [b, ...more] = foreignBrands(s);
      const also = more.length > 0 ? `; also ${more.map((m) => m.wikidataId).join(', ')}` : '';
      return (
        `Brand ${b!.wikidataId}${b!.name ? ` (${b!.name})` : ''}: ${count(b!.atpFeatures)} features in ${listCountries(b!.countries)}, ` +
        `where OpenStreetMap has none with this ID, though it has ${count(b!.osmFeatures)} elsewhere. ` +
        `The spider may give these features another company’s ID${also}`
      );
    },
    links: (s) => foreignBrands(s).map((b) => ({ text: b.wikidataId, target: { kind: 'wikidata', qid: b.wikidataId } })),
  },
  {
    id: 'twins',
    label: 'Lists places twice',
    likelyCause: 'spider',
    test: hasTwins,
    explain: (s) =>
      `${count(skippedRows(s.creates!, 'twin'))} of ${count(s.creates!.candidates)} features that OpenStreetMap lacks ` +
      'have a twin of the same kind within 10 m: the spider likely lists some places twice',
  },
  {
    id: 'chance',
    label: 'Chance matches',
    likelyCause: 'matcher',
    test: (s) => s.chanceSampled >= 20 && s.chanceMatched / s.chanceSampled > 0.1,
    explain: (s) =>
      `${s.chanceMatched} of ${s.chanceSampled} features moved 2 km away still matched (${percent(s.chanceMatched, s.chanceSampled)})`,
  },
  {
    id: 'rejected-next-door',
    label: 'Rejected next door',
    likelyCause: 'matcher',
    test: (s, bins) => {
      const near = sum(s.rejectedDistanceM.slice(0, bins.indexOf(10) + 1));
      return s.missingInOsm >= MIN_MISSING && near / s.missingInOsm > 0.4;
    },
    explain: (s, bins) => {
      const near = sum(s.rejectedDistanceM.slice(0, bins.indexOf(10) + 1));
      return `${percent(near, s.missingInOsm)} of missing features have a rejected candidate within 10 m`;
    },
  },
  {
    id: 'similar-name-nearby',
    label: 'Likely missed matches',
    likelyCause: 'matcher',
    causeLabel: 'Likely our matcher, or the spider’s kinds',
    test: hasSimilarNamesNearby,
    explain: (s) =>
      `${count(s.creates!.similarName30m)} of ${count(s.creates!.candidates)} features that OpenStreetMap lacks have a ` +
      'similarly named OpenStreetMap feature within 30 m: the kinds may differ, so they don’t match',
    links: (s) => [{ text: 'Show them on the map', target: { kind: 'spider-edits', spider: s.spider } }],
  },
  {
    id: 'shared-osm',
    label: 'Shared OSM features',
    likelyCause: 'source',
    test: (s) => s.same >= MIN_MATCHES && sharedOsmFeatures(s) / s.same > 0.2,
    explain: (s) =>
      `${percent(sharedOsmFeatures(s), s.same)} of matches share their OpenStreetMap feature` +
      (s.sharedOsmFeaturesSameKind === null ? '' : ' with one of the same kind'),
  },
  {
    id: 'google-camera-coords',
    label: 'Positions copied from Google Maps',
    // The brand's own data, unless the spider reads positions from Google
    // Maps links with url_to_coords (alltheplaces/alltheplaces#20570).
    likelyCause: 'source',
    causeLabel: 'The brand’s data',
    test: hasGoogleCameraCoords,
    explain: (s) => {
      const { exact, hits } = cameraCounts(s)!;
      const offset = s.googleCameraCoordsOffsetDeg;
      const where =
        offset === null ? 'west' : `${describeLongitudeShift(offset, middleLatitude(s))} ${offset < 0 ? 'west' : 'east'}`;
      return (
        `${percent(hits, exact + hits)} of the features checked sit ${where} of an OpenStreetMap feature of the brand, ` +
        `as Google Maps camera centers do; ${s.sameGoogleCameraCoords} ${s.sameGoogleCameraCoords === 1 ? 'match' : 'matches'} used the corrected position`
      );
    },
  },
  {
    id: 'low-coverage',
    label: 'Low coverage',
    likelyCause: 'source',
    test: (s) => lowCoverageBrands(s).length > 0,
    explain: (s) => {
      const [b] = [...lowCoverageBrands(s)].sort((x, y) => (y.osmFeatures ?? 0) - (x.osmFeatures ?? 0));
      return `${b!.name ?? b!.wikidataId} in ${b!.country ?? '?'}: ${b!.osmFeatures} in OpenStreetMap, ${b!.atpFeatures} in AllThePlaces`;
    },
  },
  {
    id: 'own-names',
    label: 'Own names',
    likelyCause: 'spider',
    // 778 of 4,601 spiders with candidates on the 2026-11-23 planet, and
    // hotels with long official names are fine; so worth knowing, but
    // not a problem.
    test: (s) => s.creates?.ownNames === true,
    explain: () =>
      'Its names rarely agree with OpenStreetMap’s, so they are likely internal labels; new places are named after the brand instead',
    info: true,
  },
  {
    id: 'no-license',
    label: 'No license',
    likelyCause: 'license',
    test: (s) => (s.dumpFeatures ?? 0) > 0 && s.notForOsm === s.dumpFeatures,
    explain: (s) => `All ${s.dumpFeatures} features have a license that doesn't allow OpenStreetMap`,
    info: true,
  },
];

export interface RaisedFlag {
  flag: Flag;
  reason: string;
  links: FlagLink[];
}

// `context` is what flags about change compare against; without it they
// don't fire.
export function flagsFor(s: SpiderStats, bins: number[], context: FlagContext = NO_PREVIOUS): RaisedFlag[] {
  return FLAGS.filter((f) => f.test(s, bins, context)).map((flag) => ({
    flag,
    reason: flag.explain(s, bins, context),
    links: flag.links?.(s, bins, context) ?? [],
  }));
}

export const CAUSE_LABELS: Record<LikelyCause, string> = {
  spider: 'Likely the spider',
  matcher: 'Likely our matcher',
  source: 'Spider or OpenStreetMap',
  license: 'License',
};
