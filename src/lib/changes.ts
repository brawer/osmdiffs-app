// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// How spiders changed since the spider-stats.parquet published before
// the current one (brawer/osmdiffs#1004), usually a week earlier. A
// spider whose features halve, or whose match rate drops, most likely
// broke at its source or in its conversion.

import type { PreviousRef, SpiderStats, SpiderStatsFile } from './data/spiderStats.ts';

// What a spider is compared against: undefined where there is nothing to
// compare with (an older file, or the previous one not loaded), null
// for a spider that is new since the previous file.
export type Previous = SpiderStats | null | undefined;

// The previous file's spiders by name, and those that are gone.
export interface Comparison {
  ref: PreviousRef;
  byName: Map<string, SpiderStats>;
  // Spiders in the previous file but not in the current one, by name.
  removed: SpiderStats[];
  // Whether the previous file has the `creates` column; flags about new
  // places compare with it only then.
  previousHasCreates: boolean;
}

export function compare(current: SpiderStatsFile, previous: SpiderStatsFile): Comparison | null {
  if (!current.previous) return null;
  const byName = new Map(previous.spiders.map((s) => [s.spider, s]));
  const now = new Set(current.spiders.map((s) => s.spider));
  const removed = previous.spiders.filter((s) => !now.has(s.spider)).sort((a, b) => a.spider.localeCompare(b.spider));
  return { ref: current.previous, byName, removed, previousHasCreates: previous.hasCreates };
}

// The spider of this name in the previous file, if there is one to
// compare with.
export function previousOf(comparison: Comparison | null, spider: string): Previous {
  if (!comparison) return undefined;
  return comparison.byName.get(spider) ?? null;
}

// (same + located_in) / rows, or null without rows.
export function matchRate(s: SpiderStats): number | null {
  return s.rows > 0 ? (s.same + s.locatedIn) / s.rows : null;
}

// Features in the spider's file of the dump, or what AllThePlaces says
// it wrote if there is no file.
export function featureCount(s: SpiderStats): number {
  return s.dumpFeatures ?? s.atpFeatures ?? 0;
}

// now - then, or null if either is unknown.
export function difference(now: number | null, then: number | null): number | null {
  return now === null || then === null ? null : now - then;
}

// The change of the match rate in percentage points, rounded.
export function matchRatePoints(s: SpiderStats, previous: SpiderStats): number | null {
  const now = matchRate(s);
  const then = matchRate(previous);
  return now === null || then === null ? null : Math.round(100 * now) - Math.round(100 * then);
}

// Thresholds for the `dropped` flag (osmdiffs-app#40), tuned on the first
// pair of files with `osmdiffs:previous`: spider-stats-20261202 (AllThePlaces
// run of 2026-11-28; 5,904 spiders, 4,787 with rows) against
// spider-stats-20261123 (5,856 spiders). 5,852 spiders are in both, 52 are
// new and 4 are gone. Week-to-week churn is small: of the 5,060 spiders
// with at least 20 features, 5,015 kept 90% or more of them, and only 29
// kept between 10% and 90%. Of the 3,624 with at least 50 rows both weeks,
// 21 moved their match rate by 5 points or more, and 6 of them down.
//
// Features. 36 spiders fell to zero. Those with 20 or more features last
// time, 13, all broke: AllThePlaces had already dropped them from the
// run before, so that file showed an older run, and this week they
// returned nothing. Six of them have no errors, so `broken` doesn't catch
// them (deichmann 2,828 → 0, gadisa_es, rexel_gb). Between 0 and half,
// nine more, mostly breakages too (cvs_us 2,922 → 399, jersey_mikes_us,
// the Calgary and Edmonton tree datasets, dr_cafe_sa exactly halved); the one false alarm is spirit_halloween
// (1,586 → 44), which is seasonal. Just above half, big spiders lost
// 30–50% to failing requests, their errors up or already high
// (exxon_mobil 12,687 → 6,379 with 166 errors, manpower_fr with 650,
// coach_us, farmers_home_furniture_us). So a second, softer rule for
// spiders with at least 100 features: lost 30% or more. Small spiders in
// that band (extreme_intimo 30 → 17) wobble. Above 70%, churn starts, with
// a few rising error counts (huntington_bank_us 784 → 590), and the bulk
// is at 90% and up. Together: 31 spiders, about 0.6% of those with rows;
// 24 of them not `broken`. Only spirit_halloween is not a breakage.
//
// Match rate. At 20 points, it flagged czech_post_cz, fastned and
// osprey_gb (100% → 21%), and genie_point_gb fell 86 points on 40 rows.
// None broke: osmdiffs gained matchers for their kinds, so features that
// had no matcher got rows, most of them missing in OpenStreetMap, while
// last week's rows were only the kinds it could match. So the rule now
// skips a spider whose rows grew by more than a tenth from features that
// had no matcher last time. Then nothing falls 20 points; the largest
// falls are 10 (dollar_tree_ca, already flagged for features, and
// swarovski, whose new features aren't mapped yet) and 8. 20 stays, as
// a real coordinate change wrecks matching by far more; retune once one
// is seen.
export const DROP_MIN_FEATURES = 20;
// Features at or below this share of last time's count.
export const DROP_MAX_FEATURE_SHARE = 0.5;
// The softer rule for large spiders.
export const DROP_LARGE_MIN_FEATURES = 100;
export const DROP_LARGE_MAX_FEATURE_SHARE = 0.7;
export const DROP_MIN_ROWS = 50;
// A match rate down by at least this many percentage points.
export const DROP_MIN_POINTS = 20;
// Rows from features that had no matcher last time, as a share of this
// time's rows, above which the match rate isn't comparable.
export const DROP_MAX_NEWLY_MATCHED_SHARE = 0.1;

export function featuresDropped(s: SpiderStats, previous: SpiderStats): boolean {
  const then = featureCount(previous);
  const now = featureCount(s);
  return (
    (then >= DROP_MIN_FEATURES && now <= DROP_MAX_FEATURE_SHARE * then) ||
    (then >= DROP_LARGE_MIN_FEATURES && now <= DROP_LARGE_MAX_FEATURE_SHARE * then)
  );
}

// Features that had no matcher last time and have one now.
function newlyMatched(s: SpiderStats, previous: SpiderStats): number {
  return Math.max(0, (previous.noMatcher ?? 0) - (s.noMatcher ?? 0));
}

export function matchRateDropped(s: SpiderStats, previous: SpiderStats): boolean {
  if (s.rows < DROP_MIN_ROWS || previous.rows < DROP_MIN_ROWS) return false;
  if (newlyMatched(s, previous) > DROP_MAX_NEWLY_MATCHED_SHARE * s.rows) return false;
  const points = matchRatePoints(s, previous);
  return points !== null && points <= -DROP_MIN_POINTS;
}

// How steeply a spider fell, for sorting: the larger of the share of
// features lost and the match rate's drop, weighted like the list's
// default order so that a large spider that broke comes before a tiny
// one. Zero for a spider that didn't fall, or has nothing to compare.
export function dropScore(s: SpiderStats, previous: Previous): number {
  if (!previous) return 0;
  const then = featureCount(previous);
  const lost = then > 0 ? Math.max(0, then - featureCount(s)) / then : 0;
  const points = matchRatePoints(s, previous) ?? 0;
  return Math.max(lost, -points / 100) * Math.log2(2 + then);
}
