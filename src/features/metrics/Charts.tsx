// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The dashboard's three charts: what became of the places we looked for
// in OpenStreetMap, why others were left out before that, and how good
// their addresses are. Two charts rather than one funnel, because most of
// what is left out is a few large spiders whose license rules out
// OpenStreetMap, next to which everything else would be a thin line.

import { useState, type ReactNode } from 'react';
import type { Counter, Counts, Release } from '../../lib/data/metricsHistory.ts';
import { formatShare, formatTick } from './format.ts';
import { t, type MetricsMessageId } from './messages.ts';
import type { ChartSettings } from './model.ts';
import { Legend, Plot, type LegendRow } from './Plot.tsx';
import { line, stack, ticks } from './scale.ts';

interface Layer {
  counter: Counter;
  label: MetricsMessageId;
  color: string;
}

const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, var(--paper))`;
const MISSING = 'var(--rel-missing)';
const OUT = 'var(--rel-other)';

const MISSING_LAYERS: Layer[] = [
  { counter: 'missing_no_candidate', label: 'checked.nocandidate', color: MISSING },
  { counter: 'missing_rejected', label: 'checked.rejected', color: tint(MISSING, 66) },
  { counter: 'missing_taken', label: 'checked.taken', color: tint(MISSING, 36) },
];

const CHECKED: Layer[] = [
  { counter: 'same', label: 'checked.same', color: 'var(--rel-same)' },
  { counter: 'located_in', label: 'checked.located', color: 'var(--rel-located-in)' },
  ...MISSING_LAYERS,
];

const LEFT_OUT: Layer[] = [
  { counter: 'no_matcher', label: 'left.nomatcher', color: OUT },
  { counter: 'no_kind', label: 'left.nokind', color: tint(OUT, 72) },
  { counter: 'held_back', label: 'left.heldback', color: tint(OUT, 50) },
  { counter: 'no_geometry', label: 'left.nogeometry', color: tint(OUT, 33) },
  { counter: 'bad_geometry', label: 'left.badgeometry', color: tint(OUT, 22) },
  { counter: 'not_for_osm', label: 'left.licence', color: tint(OUT, 13) },
];

const ADDRESSES: (Layer & { part?: boolean })[] = [
  { counter: 'fine', label: 'address.detailed', color: 'var(--address-fine)' },
  { counter: 'partly_parsed', label: 'address.partly', color: 'var(--address-fine)', part: true },
  { counter: 'fine_unparsed', label: 'address.unparsed', color: 'var(--address-unparsed)' },
  { counter: 'coarse', label: 'address.coarse', color: 'var(--address-coarse)' },
  { counter: 'no_address', label: 'address.none', color: 'var(--address-none)' },
];

interface ChartsProps {
  // What the charts are about, such as "Latin America".
  name: string;
  counts: Counts;
  releases: readonly Release[];
  settings: ChartSettings;
  onSettings: (settings: ChartSettings) => void;
}

const ratio = (part: number | null, whole: number | null) => (part === null || !whole ? null : part / whole);

// A sum that is unknown if any part is.
const sum = (values: (number | null)[]) =>
  values.reduce<number | null>((a, b) => (a === null || b === null ? null : a + b), 0);

function Section({ title, lede, action, children }: { title: string; lede: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <section className="metrics__section">
      <div className="metrics__bar">
        <h3>{title}</h3>
        {action}
      </div>
      <p className="metrics__lede">{lede}</p>
      {children && <div className="metrics__chart">{children}</div>}
    </section>
  );
}

export default function Charts({ name, counts, releases, settings, onSettings }: ChartsProps) {
  const [hover, setHover] = useState<number | null>(null);
  const { hidden, share } = settings;
  const n = releases.length;
  const at = hover ?? n - 1;
  const date = releases[at]!.date;
  const value = (counter: Counter) => counts[counter][at] ?? null;
  const shown = (l: Layer) => !hidden.has(l.counter);
  const toggle = (counters: Counter[], show: boolean) => {
    const next = new Set(hidden);
    for (const c of counters) {
      if (show) next.delete(c);
      else next.add(c);
    }
    onSettings({ hidden: next, share });
  };
  const row = (l: Layer, whole: number | null, extra: Partial<LegendRow> = {}): LegendRow => ({
    id: l.counter,
    label: t(l.label),
    color: l.color,
    value: value(l.counter),
    share: ratio(value(l.counter), whole),
    shown: shown(l),
    onToggle: () => toggle([l.counter], !shown(l)),
    ...extra,
  });
  const stacked = (layers: Layer[], asShare: boolean) => {
    const visible = layers.filter(shown);
    const { paths, max } = stack(visible.map((l) => counts[l.counter]), n, asShare);
    return {
      areas: visible.map((l, i) => ({ id: l.counter, path: paths[i]!, fill: l.color })),
      axis: (asShare ? [0, 0.25, 0.5, 0.75, 1] : ticks(max)).map((v) => ({
        at: v / max,
        label: asShare ? formatShare(v, 0) : formatTick(v),
      })),
    };
  };
  const plot = (title: MetricsMessageId) => ({
    releases,
    hover,
    onHover: setHover,
    label: t('chart.keys', { chart: t(title), name }),
  });

  const rows = value('rows');
  const someMissing = MISSING_LAYERS.some(shown);
  const checkedRows = CHECKED.map((l) => row(l, rows, MISSING_LAYERS.includes(l) ? { nested: true } : {}));
  checkedRows.splice(2, 0, {
    id: 'missing_in_osm',
    label: t('checked.missing'),
    color: MISSING,
    value: value('missing_in_osm'),
    share: ratio(value('missing_in_osm'), rows),
    shown: someMissing,
    onToggle: () =>
      toggle(
        MISSING_LAYERS.map((l) => l.counter),
        !someMissing,
      ),
  });

  const leftOut = sum(LEFT_OUT.map((l) => value(l.counter)));
  const nothingLeftOut = LEFT_OUT.every((l) => counts[l.counter].every((v) => v === 0));
  // Worth a word if what isn't drawn is most of it.
  const licenceHidden = hidden.has('not_for_osm') && (value('not_for_osm') ?? 0) > 0.25 * (leftOut ?? 0);

  const addresses = ADDRESSES.filter(shown).map((l) => ({
    ...l,
    shares: counts[l.counter].map((v, i) => ratio(v, counts.rows[i] ?? null)),
  }));
  const addressMax = Math.max(0.1, ...addresses.flatMap((l) => l.shares.map((s) => s ?? 0))) * 1.06;

  const unit = (label: MetricsMessageId, name: MetricsMessageId, asShare: boolean) => (
    <button
      type="button"
      className="metrics__choice"
      aria-pressed={share === asShare}
      aria-label={t(name)}
      onClick={() => onSettings({ hidden, share: asShare })}
    >
      {t(label)}
    </button>
  );

  return (
    <>
      <Section
        title={t('checked.title')}
        lede={t('checked.lede')}
        action={
          <div className="metrics__choices" role="group" aria-label={t('chart.unit')}>
            {unit('chart.places', 'chart.places', false)}
            {unit('chart.percent', 'chart.percent.label', true)}
          </div>
        }
      >
        <Plot {...plot('checked.title')} {...stacked(CHECKED, share)} height={260} />
        <Legend date={date} rows={checkedRows} total={{ label: t('chart.total'), value: rows }} />
      </Section>
      {nothingLeftOut ? (
        <Section title={t('left.title')} lede={t('left.nothing')} />
      ) : (
        <Section title={t('left.title')} lede={t(licenceHidden ? 'left.lede.licence' : 'left.lede')}>
          <Plot {...plot('left.title')} {...stacked(LEFT_OUT, false)} height={170} />
          <Legend
            date={date}
            rows={LEFT_OUT.map((l) => row(l, value('dump_features')))}
            total={{ label: t('left.total'), value: leftOut }}
          />
        </Section>
      )}
      <Section title={t('address.title')} lede={t('address.lede')}>
        <Plot
          {...plot('address.title')}
          height={200}
          axis={ticks(100 * addressMax).map((v) => ({ at: v / (100 * addressMax), label: formatShare(v / 100, v % 1 ? 1 : 0) }))}
          lines={addresses.map((l) => ({
            id: l.counter,
            path: line(l.shares, addressMax),
            stroke: l.color,
            dashed: l.part ?? false,
          }))}
          dots={addresses.flatMap((l) =>
            l.part
              ? []
              : (n < 6 ? releases.map((_, i) => i) : [at]).flatMap((i) => {
                  const s = l.shares[i] ?? null;
                  return s === null ? [] : [{ id: `${l.counter}/${i}`, release: i, at: s / addressMax, fill: l.color }];
                }),
          )}
        />
        <Legend
          date={date}
          rows={ADDRESSES.map((l) => row(l, rows, l.part ? { nested: true, dashed: true } : {}))}
          total={{ label: t('chart.total'), value: rows }}
        />
      </Section>
    </>
  );
}
