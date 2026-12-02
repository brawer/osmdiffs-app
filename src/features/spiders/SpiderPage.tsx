// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// One spider (/spiders/<spider>): its flags, what became of its
// features, how far its matches lie, how its tags agree, and its brands.
// The map beside it shows only this spider's features.

import { Fragment, type ReactNode } from 'react';
import { BarList, Compass, Histogram, StackedBar, type Bar, type Segment } from '../../components/charts/charts.tsx';
import { fmt } from '../../components/charts/format.ts';
import { DeletionCandidates } from './DeletionCandidates.tsx';
import Link from '../../components/Link.tsx';
import { toView } from '../../components/linkTo.ts';
import { difference, matchRate, matchRatePoints, type Previous } from '../../lib/changes.ts';
import type { Bbox } from '../../lib/data/bbox.ts';
import { hasSplitLeftOut, type BrandCount, type PreviousRef, type SpiderStats, type TagCount } from '../../lib/data/spiderStats.ts';
import {
  cameraCounts,
  describeOffset,
  flagsFor,
  hasGoogleCameraCoords,
  hasManyUnparsed,
  hasSuspiciousTopValue,
  shiftedBrands,
  topValueShare,
  unparsedShare,
} from '../../lib/flags.ts';
import { Change } from './Change.tsx';
import { FlagList } from './FlagChips.tsx';
import NewPlaces from './NewPlaces.tsx';
import type { PreviousState } from './useSpiderStats.ts';

interface SpiderPageProps {
  stats: SpiderStats;
  // A link to its suggested edits, if it has any.
  editsLink?: ReactNode;
  bins: number[];
  // The file the current one names as its predecessor, if any.
  since: PreviousRef | null;
  // Whether that file has loaded.
  previousState: PreviousState;
  // This spider in it; see Previous.
  previous: Previous;
  // Whether that file has the `creates` column.
  previousHasCreates?: boolean;
  // conflated.parquet's URL, for the DuckDB snippet.
  conflatedUrl: string | undefined;
  // Moves the map to a brand's features in one country.
  onZoomTo: (bbox: Bbox) => void;
}

const SAME = 'var(--rel-same)';
const LOCATED_IN = 'var(--rel-located-in)';
const MISSING = 'var(--rel-missing)';
const OTHER = 'var(--rel-other)';
// Lighter and darker shades, for parts of "agrees" and "differs".
const shade = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;
const darker = (color: string) => `color-mix(in srgb, ${color} 70%, var(--ink))`;

// How opening_hours values agree or differ (brawer/osmdiffs#1000), in
// the order they are drawn. `same_schedule` is part of `agreeing`; the
// others add up to `differing`.
interface KindStyle {
  label: string;
  title: string;
  color: string;
}

const SAME_SCHEDULE: KindStyle = {
  label: 'Same week',
  title: 'Different text, same weekly schedule, such as 24/7 and Mo-Su 00:00-24:00',
  color: shade(SAME, 50),
};

const DIFFERING_KINDS: Record<string, KindStyle> = {
  small: {
    label: 'Up to 60 min',
    title: 'Open on the same days, and at most 60 minutes differently on each day: usually fine to take from ATP',
    color: shade(LOCATED_IN, 50),
  },
  over_60_min: {
    label: 'Over 60 min',
    title: 'Open on the same days, but more than 60 minutes differently on some day',
    color: LOCATED_IN,
  },
  other_days: {
    label: 'Other days',
    title: 'Open on some day in one value and closed in the other',
    color: darker(LOCATED_IN),
  },
  unparsed: {
    label: 'Unparsed',
    title: 'One of the values uses syntax we don’t read, such as months or comments',
    color: shade(LOCATED_IN, 25),
  },
};

// The stacked bar's segments for a tag, with "agrees" and "differs" split
// by kind where the file tells kinds apart.
function tagSegments(t: TagCount): Segment[] {
  const rows = (kind: string) => t.kinds.find((k) => k.kind === kind)?.rows ?? 0;
  const sameSchedule = Math.min(rows('same_schedule'), t.agreeing);
  const segments: Segment[] = [{ label: 'Agrees', value: t.agreeing - sameSchedule, color: SAME }];
  if (sameSchedule > 0) segments.push({ label: SAME_SCHEDULE.label, value: sameSchedule, color: SAME_SCHEDULE.color });
  let split = 0;
  for (const [kind, style] of Object.entries(DIFFERING_KINDS)) {
    const value = rows(kind);
    if (value === 0) continue;
    segments.push({ label: `Differs: ${style.label.toLowerCase()}`, value, color: style.color });
    split += value;
  }
  if (t.differing > split) segments.push({ label: 'Differs', value: t.differing - split, color: LOCATED_IN });
  segments.push({ label: 'Missing in OSM', value: t.missingInOsm, color: OTHER });
  return segments;
}

// Under a bar split by kind: how many rows of each kind, so that one can
// tell "15 minutes later" from "closed on Sundays".
function TagKinds({ t }: { t: TagCount }) {
  const parts = [
    ...(t.kinds.some((k) => k.kind === 'same_schedule' && k.rows > 0) ? [['same_schedule', SAME_SCHEDULE] as const] : []),
    ...Object.entries(DIFFERING_KINDS),
  ]
    .map(([kind, style]) => ({ style, rows: t.kinds.find((k) => k.kind === kind)?.rows ?? 0 }))
    .filter((p) => p.rows > 0);
  if (parts.length === 0) return null;
  return (
    <li className="tag-bars__kinds">
      <span className="tag-bars__kinds-list">
        {parts.map(({ style, rows }) => (
          <span key={style.label} className="tag-bars__kind" title={style.title}>
            <span className="stats__swatch" style={{ background: style.color }} />
            {style.label} {fmt(rows)}
          </span>
        ))}
      </span>
    </li>
  );
}

const shareText = (share: number | null) => (share === null ? '–' : `${Math.round(100 * share)}%`);

function funnel(s: SpiderStats): Bar[] {
  const bars: Bar[] = [{ label: 'In the dump', value: s.dumpFeatures ?? 0, color: OTHER }];
  type Dropped = [label: string, value: number | null, title: string];
  // Files from before brawer/osmdiffs#1013 have one count for these,
  // which also took in kinds that no matcher handles.
  const leftOut: Dropped[] = hasSplitLeftOut(s)
    ? [
        ['No geometry', s.noGeometry, 'Left out: AllThePlaces gives no geometry'],
        ['Bad geometry', s.badGeometry, 'Left out: the geometry doesn’t parse, or its coordinates are out of range'],
        ['No kind', s.noKind, 'Left out: no tag says what kind of place this is'],
      ]
    : [['Invalid or unmatched', s.invalid, 'Left out: no usable geometry, no kind, or a kind no matcher handles']];
  const dropped: Dropped[] = [
    ['License not for OSM', s.notForOsm, 'Left out: the license doesn’t allow OpenStreetMap'],
    ...leftOut,
    ['No matcher', s.noMatcher, 'No matcher handles this kind of feature'],
  ];
  for (const [label, value, title] of dropped) {
    if (value) bars.push({ label, value, color: OTHER, depth: 1, title });
  }
  bars.push(
    { label: 'Conflated', value: s.rows, color: OTHER, depth: 1 },
    { label: 'Same', value: s.same, color: SAME, depth: 2 },
    { label: 'Located in', value: s.locatedIn, color: LOCATED_IN, depth: 2 },
    { label: 'Missing in OSM', value: s.missingInOsm, color: MISSING, depth: 2 },
  );
  if (s.missingInOsm > 0) {
    bars.push(
      {
        label: 'No candidate',
        value: s.missingNoCandidate,
        color: MISSING,
        depth: 3,
        title: 'OpenStreetMap has no feature of the same kind within the distance the matcher looks',
      },
      {
        label: 'Rejected',
        value: s.missingRejected,
        color: MISSING,
        depth: 3,
        title: 'There are such features, but no evidence that any is the same',
      },
      {
        label: 'Taken by sibling',
        value: s.missingTaken,
        color: MISSING,
        depth: 3,
        title: 'Another feature of the same spider took the candidates first',
      },
    );
  }
  return bars;
}

function brandLabel(b: BrandCount): string {
  return b.name ?? b.wikidataId ?? 'No Wikidata ID';
}

function offsetText(east: number | null, north: number | null): string {
  return east === null || north === null ? '–' : describeOffset(east, north);
}

function sourceSearchUrl(spider: string): string {
  // Spiders live in subfolders such as spiders/infrastructure/, so search
  // for the file rather than build its path.
  const q = `repo:alltheplaces/alltheplaces path:locations/spiders filename:${spider}.py`;
  return `https://github.com/search?type=code&q=${encodeURIComponent(q)}`;
}

// The Google Maps camera center probes, where the spider has any hits,
// so that one can see why a dense spider wasn't flagged: city trees can
// have as many features in the control window as in the probed one.
function CameraProbes({ s }: { s: SpiderStats }) {
  const counts = cameraCounts(s);
  if (!counts || counts.hits === 0) return null;
  return (
    <>
      <p className="stats__note">
        Each feature with a brand, operator or network ID was checked for an OpenStreetMap feature with the same ID
        nearby. A Google Maps camera center lies about 0.0022° of longitude west of its place, so a spider with such
        positions has many more features with one to the east than to the west.
      </p>
      <table className="stats-table">
        <thead>
          <tr>
            <th>OpenStreetMap feature of the brand</th>
            <th className="num">Features</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Within 30 m</td>
            <td className="num">{fmt(counts.exact)}</td>
          </tr>
          <tr>
            <td title="Less than 0.0003° north or south">0.0018–0.0030° east, and not within 30 m</td>
            <td className="num">{fmt(counts.hits)}</td>
          </tr>
          <tr>
            <td title="Less than 0.0003° north or south">0.0018–0.0030° west, for comparison</td>
            <td className="num">{fmt(counts.control)}</td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

const rateText = (rate: number | null) => (rate === null ? '–' : `${Math.round(100 * rate)}%`);
const countText = (n: number | null) => (n === null ? '–' : fmt(n));

// Last time's values beside this time's, for the counts that show a
// broken spider first.
function SinceLastTime({ s, since, state, previous }: { s: SpiderStats; since: PreviousRef; state: PreviousState; previous: Previous }) {
  const from = since.date ? `the file from ${since.date}` : 'the previous file';
  if (state.status === 'loading') return <p className="stats__note">Loading {from}…</p>;
  if (state.status === 'failed') return <p className="stats__note">Couldn’t load {from}.</p>;
  if (previous === undefined) return null;
  if (previous === null) return <p className="stats__note">New: {from} didn’t have this spider.</p>;
  const counts: [string, number | null, number | null, boolean, string?][] = [
    ['AllThePlaces features', previous.atpFeatures, s.atpFeatures, false, 'What AllThePlaces says the spider wrote'],
    ['In the dump', previous.dumpFeatures, s.dumpFeatures, false],
    ['Errors', previous.atpErrors, s.atpErrors, true, 'Errors that AllThePlaces logged for the spider'],
    ['Conflated', previous.rows, s.rows, false],
  ];
  return (
    <>
      <table className="stats-table">
        <thead>
          <tr>
            <th />
            <th className="num">{since.date ?? 'Then'}</th>
            <th className="num">Now</th>
            <th className="num">Change</th>
          </tr>
        </thead>
        <tbody>
          {counts.map(([label, then, now, riseIsBad, title]) => (
            <tr key={label}>
              <td title={title}>{label}</td>
              <td className="num">{countText(then)}</td>
              <td className="num">{countText(now)}</td>
              <td className="num">
                <Change delta={difference(now, then)} riseIsBad={riseIsBad} />
              </td>
            </tr>
          ))}
          <tr>
            <td title="Same and located in, of all conflated features">Match rate</td>
            <td className="num">{rateText(matchRate(previous))}</td>
            <td className="num">{rateText(matchRate(s))}</td>
            <td className="num">
              <Change delta={matchRatePoints(s, previous)} unit="pts" title="Percentage points" />
            </td>
          </tr>
        </tbody>
      </table>
      <p className="stats__note">
        Compared with {from}
        {since.date ? '' : ` (${since.name})`}, the one published before this. A spider whose features halve, or whose
        match rate drops, most likely broke at its source or in its conversion.
      </p>
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="stats__section">
      <h3 className="stats__heading">{title}</h3>
      {children}
    </section>
  );
}

// A country cell that moves the map there, where the file has a box.
function Country({ brand, onZoomTo }: { brand: BrandCount; onZoomTo: (bbox: Bbox) => void }) {
  const { country, bbox } = brand;
  if (!bbox) return <>{country ?? '–'}</>;
  return (
    <button
      type="button"
      className="stats__zoom"
      title={`Show on the map${country ? ` in ${country}` : ''}`}
      onClick={() => onZoomTo(bbox)}
    >
      {country ?? '–'}
    </button>
  );
}

export default function SpiderPage({
  stats: s,
  bins,
  since,
  previousState,
  previous,
  previousHasCreates = false,
  conflatedUrl,
  onZoomTo,
  editsLink,
}: SpiderPageProps) {
  const flags = flagsFor(s, bins, { previous, since: since?.date ?? null, previousHasCreates });
  const shifted = new Set(shiftedBrands(s));
  const withOffset = s.brands.filter((b) => b.offsetEastM !== null && b.offsetNorthM !== null);
  const brands = [...s.brands].sort((a, b) => b.atpFeatures - a.atpFeatures);
  const attributes = Object.entries(s.datasetAttributes ?? {}).filter(([k]) => k !== '@spider');
  const duckdb = conflatedUrl
    ? `SELECT *\nFROM '${conflatedUrl}'\nWHERE atp.fetched.spider = '${s.spider}';`
    : undefined;

  return (
    <div className="stats detail">
      <Link to={toView({ kind: 'spiders' })} className="stats__back">
        ← All spiders
      </Link>
      <h2 className="detail__title">{s.spider}</h2>
      <p className="stats__lede">
        {fmt(s.rows)} conflated features: {fmt(s.same)} matched, {fmt(s.locatedIn)} located in another,{' '}
        {fmt(s.missingInOsm)} missing in OpenStreetMap.
      </p>
      {editsLink}

      <Section title="Flags">
        <FlagList flags={flags} />
      </Section>

      {since && previousState.status !== 'none' && (
        <Section title={since.date ? `Since ${since.date}` : 'Since last time'}>
          <SinceLastTime s={s} since={since} state={previousState} previous={previous} />
        </Section>
      )}

      <Section title="What became of its features">
        <BarList bars={funnel(s)} />
        <p className="stats__note">
          AllThePlaces says the spider wrote {s.atpFeatures === null ? 'an unknown number of' : fmt(s.atpFeatures)}{' '}
          features and logged {s.atpErrors === null ? 'an unknown number of' : fmt(s.atpErrors)} errors.
          {s.inChina ? ` ${fmt(s.inChina)} are in mainland China, in the ${s.datum?.toUpperCase() ?? 'unknown'} datum.` : ''}
        </p>
      </Section>

      {s.creates && (
        <Section title="New places">
          <NewPlaces creates={s.creates} />
        </Section>
      )}

      <Section title="Distances">
        <div className="stats__pair">
          <Histogram title="Matches" counts={s.distanceM} bounds={bins} color={SAME} />
          <Histogram title="Nearest rejected" counts={s.rejectedDistanceM} bounds={bins} color={MISSING} />
        </div>
        <p className="stats__note">
          In meters. {s.chanceSampled > 0 && (
            <>
              Of {fmt(s.chanceSampled)} features moved 2 km away, {fmt(s.chanceMatched)} still matched.
            </>
          )}
        </p>
      </Section>

      <Section title="Offset from OpenStreetMap">
        <div className="stats__offset">
          <Compass east={s.offsetEastM ?? 0} north={s.offsetNorthM ?? 0} />
          <p>
            {s.offsetEastM === null || s.offsetNorthM === null
              ? 'No matches to measure.'
              : `Matches lie a median ${describeOffset(s.offsetEastM, s.offsetNorthM)} of their OpenStreetMap feature.`}
          </p>
        </div>
        {hasGoogleCameraCoords(s) && (
          <p className="stats__note">
            Its positions look copied from Google Maps, so conflation also tried each feature moved east to where the
            place would be. {fmt(s.sameGoogleCameraCoords)} of {fmt(s.same)} matches were found there, and are measured
            from the corrected position: the compass and the distances above show the spider after the correction, not
            as published.
          </p>
        )}
        <CameraProbes s={s} />
        {withOffset.length > 1 && (
          <table className="stats-table">
            <thead>
              <tr>
                <th>Country</th>
                <th>Brand</th>
                <th className="num">Matches</th>
                <th>Median offset</th>
              </tr>
            </thead>
            <tbody>
              {withOffset.map((b, i) => (
                <tr key={i} className={shifted.has(b) ? 'stats-table__row--flagged' : undefined}>
                  <td>
                    <Country brand={b} onZoomTo={onZoomTo} />
                  </td>
                  <td>{brandLabel(b)}</td>
                  <td className="num">{fmt(b.same)}</td>
                  <td>{offsetText(b.offsetEastM, b.offsetNorthM)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {s.tags.length > 0 && (
        <Section title="Tags of matched features">
          <ul className="tag-bars">
            {s.tags.map((t) => (
              <Fragment key={t.tag}>
                <li className="tag-bars__row">
                  <span className="tag-bars__tag">{t.tag}</span>
                  <StackedBar total={t.atp} segments={tagSegments(t)} />
                  <span className="tag-bars__value">{t.atp > 0 ? `${Math.round((100 * t.agreeing) / t.atp)}%` : '–'}</span>
                </li>
                <TagKinds t={t} />
              </Fragment>
            ))}
          </ul>
          <p className="stats__legend">
            <span className="stats__swatch" style={{ background: SAME }} /> agrees
            <span className="stats__swatch" style={{ background: LOCATED_IN }} /> differs
            <span className="stats__swatch" style={{ background: OTHER }} /> missing in OSM
          </p>
          {s.tags.some((t) => t.kinds.length > 0) && (
            <p className="stats__note">
              Opening hours are compared as weekly schedules. Lighter blue agrees in another notation; differences up to
              60 minutes a day are usually fine to take from AllThePlaces, while other days mean a shop is open in one
              and closed in the other.
            </p>
          )}
        </Section>
      )}

      {s.values.length > 0 && (
        <Section title="Values">
          <table className="stats-table">
            <thead>
              <tr>
                <th>Key</th>
                <th className="num">Features</th>
                <th className="num" title="Values that can’t be read, such as phone numbers not in international format">
                  Unparsed
                </th>
                <th className="num" title="Share of features with the most common value">
                  Top value
                </th>
              </tr>
            </thead>
            <tbody>
              {s.values.map((v) => (
                <tr key={v.key}>
                  <td>{v.key}</td>
                  <td className="num">{fmt(v.atp)}</td>
                  <td className={`num${hasManyUnparsed(v) ? ' stats-table__cell--flagged' : ''}`}>
                    {v.unparsed === null ? '–' : `${fmt(v.unparsed)} (${shareText(unparsedShare(v))})`}
                  </td>
                  <td className={`num${hasSuspiciousTopValue(v) ? ' stats-table__cell--flagged' : ''}`}>
                    {shareText(topValueShare(v))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="stats__note">
            Over all of the spider’s features, matched or not, by the key as written. Unparsed values are ones we can’t
            read, such as phone numbers not in international format or timestamps in start_date; a dash means we have
            no reader for the key. A high top value share is normal for name and brand, but for phone, email, opening
            hours or street it suggests the spider writes one value, such as its head office’s, for every feature.
          </p>
        </Section>
      )}

      {s.rules.length > 0 && (
        <Section title="Matching rules">
          <BarList bars={[...s.rules].sort((a, b) => b.rows - a.rows).map((r) => ({ label: r.rule, value: r.rows, color: SAME }))} />
        </Section>
      )}

      {brands.length > 0 && (
        <Section title="Brands">
          <table className="stats-table">
            <thead>
              <tr>
                <th>Brand</th>
                <th>Country</th>
                <th className="num">ATP</th>
                <th className="num">OSM</th>
                <th className="num">Matched</th>
                <th className="num" title="Deletion candidates: by Wikidata ID, then + those by name">Del.</th>
              </tr>
            </thead>
            <tbody>
              {brands.map((b, i) => (
                <tr key={i}>
                  <td>
                    {b.wikidataId ? (
                      <Link to={toView({ kind: 'wikidata', qid: b.wikidataId })}>{brandLabel(b)}</Link>
                    ) : (
                      brandLabel(b)
                    )}
                  </td>
                  <td>
                    <Country brand={b} onZoomTo={onZoomTo} />
                  </td>
                  <td className="num">{fmt(b.atpFeatures)}</td>
                  <td className="num">{b.osmFeatures === null ? '–' : fmt(b.osmFeatures)}</td>
                  <td className="num">{fmt(b.same + b.locatedIn)}</td>
                  <td className="num">
                    <DeletionCandidates brand={b} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="stats__note">
            Del. counts the deletion candidates with the brand’s Wikidata ID, then, after a plus, those without any ID
            whose brand, operator or network name the spider’s features also have: weaker evidence, and of any kind of
            feature.
          </p>
        </Section>
      )}

      {attributes.length > 0 && (
        <Section title="Dataset attributes">
          <dl className="detail__facts">
            {attributes.map(([k, v]) => (
              <Fragment key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </Fragment>
            ))}
          </dl>
        </Section>
      )}

      <Section title="Links">
        <ul className="stats__links">
          <li>
            <a href={sourceSearchUrl(s.spider)} target="_blank" rel="noreferrer">
              Spider source in alltheplaces/alltheplaces
            </a>
          </li>
        </ul>
        {duckdb && (
          <>
            <p className="stats__note">Its rows in conflated.parquet, with DuckDB:</p>
            <pre className="stats__code">{duckdb}</pre>
          </>
        )}
      </Section>
    </div>
  );
}
