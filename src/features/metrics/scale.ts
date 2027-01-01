// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The geometry of the dashboard's charts, in a box 1000 wide and 100
// high, which the page stretches. With only a few releases, each is a
// column or dot on an axis with room for more; from MIN_LINE on, they are
// areas and lines from edge to edge.

import type { Values } from '../../lib/data/metricsHistory.ts';
import { formatMonth, formatShortDay, formatYear } from './format.ts';

export const WIDTH = 1000;
const MIN_LINE = 6;
// How many releases the axis has room for while there are few.
const MIN_SLOTS = 13;
const COLUMN = 44;

// Where release `i` of `n` is.
export function xOf(i: number, n: number): number {
  return n >= MIN_LINE ? (WIDTH * i) / (n - 1) : (WIDTH * (i + 0.5)) / MIN_SLOTS;
}

// The release at a fraction of the chart's width.
export function releaseAt(fraction: number, n: number): number {
  const i = n >= MIN_LINE ? Math.round(fraction * (n - 1)) : Math.floor(fraction * MIN_SLOTS);
  return Math.max(0, Math.min(n - 1, i));
}

// Round steps for an axis up to `max`, at most four.
export function ticks(max: number): number[] {
  if (!(max > 0)) return [0];
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [0.1, 0.2, 0.25, 0.5, 1, 2, 5].map((k) => k * power).find((s) => max / s <= 4.2) ?? power;
  return Array.from({ length: Math.floor(max / step + 1e-9) + 1 }, (_, i) => i * step);
}

const px = (x: number) => x.toFixed(1);
const yOf = (v: number, max: number) => (100 - (100 * v) / max).toFixed(2);

// Stacked areas, the first at the bottom, and the top of the axis: the
// largest total with a little room, or 1 for the share of the total.
export function stack(layers: readonly Values[], n: number, share: boolean): { paths: string[]; max: number } {
  const totals = Array.from({ length: n }, (_, i) => layers.reduce((sum, l) => sum + (l[i] ?? 0), 0));
  const max = share ? 1 : Math.max(1, ...totals) * 1.04;
  const height = (v: number, i: number) => (share ? v / Math.max(1, totals[i]!) : v);
  let below = new Array<number>(n).fill(0);
  const paths = layers.map((layer) => {
    const from = below;
    const to = from.map((v, i) => v + height(layer[i] ?? 0, i));
    below = to;
    if (n < MIN_LINE) {
      return to
        .map((v, i) => {
          const x = xOf(i, n);
          return `M${px(x - COLUMN / 2)} ${yOf(from[i]!, max)}H${px(x + COLUMN / 2)}V${yOf(v, max)}H${px(x - COLUMN / 2)}Z`;
        })
        .join('');
    }
    const edge = (values: number[]) => values.map((v, i) => `${px(xOf(i, n))} ${yOf(v, max)}`);
    return `M${edge(to).join('L')}L${edge(from).reverse().join('L')}Z`;
  });
  return { paths, max };
}

// A line from `min` to `max`, with a gap where there is no value.
export function line(values: Values, max: number, min = 0, x = (i: number) => xOf(i, values.length)): string {
  let path = '';
  let drawing = false;
  values.forEach((v, i) => {
    if (v === null) {
      drawing = false;
      return;
    }
    path += `${drawing ? 'L' : 'M'}${px(x(i))} ${yOf(v - min, max - min)}`;
    drawing = true;
  });
  return path;
}

// A line in a table, over its own range but at least four percentage
// points, so that noise doesn't look like a trend; '' without two values.
export function sparkline(values: Values): string {
  const known = values.filter((v) => v !== null);
  if (known.length < 2) return '';
  const low = Math.min(...known);
  const high = Math.max(...known);
  const range = Math.max(0.04, high - low);
  const middle = (low + high) / 2;
  return line(values, middle + 0.6 * range, middle - 0.6 * range, (i) => (WIDTH * i) / (values.length - 1));
}

export interface AxisLabel {
  x: number;
  text: string;
  // Starts at x, rather than being centered there.
  start?: boolean;
  // Left out where the chart is narrow.
  wideOnly?: boolean;
}

// The labels of the time axis: every release while there are few, then
// the first release and the months, or every few months.
export function timeLabels(dates: readonly string[]): AxisLabel[] {
  const n = dates.length;
  if (n < MIN_LINE) return dates.map((d, i) => ({ x: xOf(i, n), text: formatShortDay(d), wideOnly: i % 2 === 1 }));
  const labels: AxisLabel[] = [{ x: 0, text: formatShortDay(dates[0]!), start: true }];
  const starts = dates.flatMap((d, i) => (i > 0 && d.slice(0, 7) !== dates[i - 1]!.slice(0, 7) ? [i] : []));
  const every = Math.ceil(starts.length / 8);
  let last = 0;
  let shown = 0;
  starts.forEach((i, k) => {
    const x = xOf(i, n);
    if (k % every !== 0 || x - last < 90 || x > WIDTH - 30) return;
    last = x;
    const january = dates[i]!.slice(5, 7) === '01';
    labels.push({ x, text: january ? formatYear(dates[i]!) : formatMonth(dates[i]!), wideOnly: shown++ % 2 === 1 });
  });
  return labels;
}

// The releases whose pipeline version differs from the one before, which
// moves the numbers as much as OpenStreetMap does. Where they are close,
// only some have a label.
export function versionMarks(versions: readonly string[]): { x: number; label?: AxisLabel }[] {
  const n = versions.length;
  let last = -Infinity;
  let lastWide = -Infinity;
  return versions.flatMap((version, i) => {
    if (i === 0 || version === versions[i - 1]) return [];
    const x = xOf(i, n);
    if (x - lastWide < 75) return [{ x }];
    lastWide = x;
    const wideOnly = x - last < 180;
    if (!wideOnly) last = x;
    return [{ x, label: { x, text: version, wideOnly } }];
  });
}
