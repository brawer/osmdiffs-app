// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// On the page of a spider or brand beside the map: a small chart of what
// became of its places in every release so far, with a link to its page
// on the metrics dashboard. Draws nothing if the history doesn't have it.

import { useMemo } from 'react';
import Link from '../../components/Link.tsx';
import { toMetrics } from '../../components/linkTo.ts';
import { sumCounts, type Counter } from '../../lib/data/metricsHistory.ts';
import { formatDay, formatPoints, formatShare, formatTick } from './format.ts';
import { t, type MetricsMessageId } from './messages.ts';
import { change, filterSlices, sharesOf } from './model.ts';
import { Plot } from './Plot.tsx';
import { stack, ticks } from './scale.ts';
import { useMetricsIndex, useSlices } from './useMetrics.ts';
import './metrics.css';

const LAYERS: { counter: Counter; label: MetricsMessageId; color: string }[] = [
  { counter: 'same', label: 'checked.same', color: 'var(--rel-same)' },
  { counter: 'located_in', label: 'checked.located', color: 'var(--rel-located-in)' },
  { counter: 'missing_in_osm', label: 'checked.missing', color: 'var(--rel-missing)' },
];

interface MetricsTrendProps {
  url: string;
  kind: 'spider' | 'wikidata';
  keyId: string;
  // What to call it in the link.
  name: string;
}

export default function MetricsTrend({ url, kind, keyId, name }: MetricsTrendProps) {
  const loaded = useMetricsIndex(url);
  const index = loaded.status === 'ready' ? loaded.value : undefined;
  const slices = useSlices(index, kind, keyId);
  const value = slices.status === 'ready' ? slices.value : undefined;
  const by = kind === 'spider' ? 'spiders' : 'brands';
  const counts = useMemo(
    () =>
      index && value && sumCounts(filterSlices(index, by, value, {}).map((s) => s.counts), index.releases.length),
    [index, by, value],
  );
  if (!index || !counts || counts.rows.every((n) => !n)) return null;
  const shares = sharesOf(counts);
  const since = change(shares);
  const share = formatShare(shares.at(-1) ?? null);
  const { paths, max } = stack(LAYERS.map((l) => counts[l.counter]), index.releases.length, false);
  const axis = ticks(max);
  return (
    <section className="stats__section metrics-trend">
      <h3 className="stats__heading">{t('trend.title')}</h3>
      <p>
        {since
          ? t('trend.change', { share, points: formatPoints(since.delta), date: formatDay(index.releases[since.from]!.date) })
          : t('trend.share', { share })}
      </p>
      <Plot
        releases={index.releases}
        height={110}
        label={t('trend.title')}
        axis={[0, axis.at(-1)!].filter((v, i) => i === 0 || v > 0).map((v) => ({ at: v / max, label: formatTick(v) }))}
        areas={LAYERS.map((l, i) => ({ id: l.counter, path: paths[i]!, fill: l.color }))}
      />
      <p className="stats__legend">
        {LAYERS.map((l) => (
          <span key={l.counter}>
            <span className="stats__swatch" style={{ background: l.color }} /> {t(l.label)}
          </span>
        ))}
      </p>
      <p>
        <Link to={toMetrics({ by, key: keyId })}>{t('trend.all', { name })}</Link>
      </p>
    </section>
  );
}
