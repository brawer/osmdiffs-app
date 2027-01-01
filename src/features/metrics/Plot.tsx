// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A chart over time, with its legend beside it: a table with the numbers
// of one release, the latest or the one under the pointer, whose rows
// show and hide what the chart draws.

import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { Release } from '../../lib/data/metricsHistory.ts';
import { formatCount, formatDay, formatPercent } from './format.ts';
import { t } from './messages.ts';
import { releaseAt, timeLabels, versionMarks, WIDTH, xOf, type AxisLabel } from './scale.ts';

const across = (x: number) => `${(100 * x) / WIDTH}%`;

interface PlotProps {
  releases: readonly Release[];
  height: number;
  label: string;
  // Where the axis has a line, as a fraction of the height from the
  // bottom.
  axis: { at: number; label: string }[];
  areas?: { id: string; path: string; fill: string }[];
  lines?: { id: string; path: string; stroke: string; dashed?: boolean }[];
  dots?: { id: string; release: number; at: number; fill: string }[];
  // The release under the pointer, marked by a line. Without onHover,
  // the chart is only a picture.
  hover?: number | null;
  onHover?: (release: number | null) => void;
}

function Label({ className, label, children }: { className: string; label: AxisLabel; children: ReactNode }) {
  const classes = [className, label.start && `${className}--start`, label.wideOnly && 'metrics-wide'];
  return (
    <span className={classes.filter(Boolean).join(' ')} style={{ left: across(label.x) }}>
      {children}
    </span>
  );
}

export function Plot({ releases, height, label, axis, areas = [], lines = [], dots = [], hover = null, onHover }: PlotProps) {
  const n = releases.length;
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) onHover?.(releaseAt((e.clientX - box.left) / box.width, n));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    onHover?.(Math.max(0, Math.min(n - 1, (hover ?? n - 1) + step)));
  };
  const leave = () => onHover?.(null);
  return (
    // Time runs left to right in every language.
    <div className="plot" dir="ltr">
      <div
        className="plot__box"
        style={{ height }}
        role="img"
        aria-label={label}
        {...(onHover && {
          tabIndex: 0,
          onPointerMove: move,
          onPointerDown: move,
          onPointerLeave: leave,
          onKeyDown,
          onBlur: leave,
        })}
      >
        {axis.map((a) => (
          <div key={a.at} className="plot__tick" style={{ bottom: `${100 * a.at}%` }}>
            <span>{a.label}</span>
          </div>
        ))}
        <svg viewBox={`0 0 ${WIDTH} 100`} preserveAspectRatio="none" aria-hidden="true">
          {areas.map((a) => (
            <path key={a.id} d={a.path} className="plot__area" style={{ fill: a.fill }} />
          ))}
          {lines.map((l) => (
            <path key={l.id} d={l.path} className={`plot__line${l.dashed ? ' plot__line--dashed' : ''}`} style={{ stroke: l.stroke }} />
          ))}
        </svg>
        {versionMarks(releases.map((r) => r.pipelineVersion)).map((mark) => (
          <div key={mark.x}>
            <div className="plot__version" style={{ left: across(mark.x) }} />
            {mark.label && (
              <Label className="plot__version-label" label={mark.label}>
                {mark.label.text}
              </Label>
            )}
          </div>
        ))}
        {hover !== null && <div className="plot__cross" style={{ left: across(xOf(hover, n)) }} />}
        {dots.map((d) => (
          <span
            key={d.id}
            className="plot__dot"
            style={{ left: across(xOf(d.release, n)), bottom: `${100 * d.at}%`, background: d.fill }}
          />
        ))}
        {timeLabels(releases.map((r) => r.date)).map((l) => (
          <Label key={l.x} className="plot__time" label={l}>
            {l.text}
          </Label>
        ))}
      </div>
    </div>
  );
}

export interface LegendRow {
  id: string;
  label: string;
  color: string;
  value: number | null;
  // Of the whole, from 0 to 1.
  share: number | null;
  shown: boolean;
  onToggle: () => void;
  // Part of the row above.
  nested?: boolean;
  dashed?: boolean;
}

interface LegendProps {
  date: string;
  rows: LegendRow[];
  total: { label: string; value: number | null };
}

const count = (n: number | null) => (n === null ? '–' : formatCount(n));

export function Legend({ date, rows, total }: LegendProps) {
  return (
    <table className="metrics-legend">
      <thead>
        <tr>
          <th scope="col">{formatDay(date)}</th>
          <th scope="col" className="num">
            {t('chart.places')}
          </th>
          <th scope="col" className="num">
            {t('chart.percent')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className={r.shown ? undefined : 'metrics-legend__row--hidden'}>
            <th scope="row">
              <button
                type="button"
                className={`metrics-legend__toggle${r.nested ? ' metrics-legend__toggle--nested' : ''}`}
                aria-pressed={r.shown}
                onClick={r.onToggle}
              >
                <span
                  className={`metrics-legend__swatch${r.dashed ? ' metrics-legend__swatch--dashed' : ''}`}
                  style={{ '--swatch': r.color } as CSSProperties}
                />
                {r.label}
              </button>
            </th>
            <td className="num">{count(r.value)}</td>
            <td className="num metrics-legend__share">{formatPercent(r.share)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <th scope="row">{total.label}</th>
          <td className="num">{count(total.value)}</td>
          <td />
        </tr>
      </tfoot>
    </table>
  );
}
