// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { line, releaseAt, sparkline, stack, ticks, timeLabels, versionMarks, WIDTH, xOf } from './scale.ts';

// `n` weekly releases.
const weeks = (n: number) =>
  Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 11, 30 + 7 * i)).toISOString().slice(0, 10));

describe('the time axis', () => {
  it('leaves room to grow while there are few releases, then fills the width', () => {
    expect(xOf(0, 1)).toBeLessThan(WIDTH / 10);
    expect(xOf(25, 26)).toBe(WIDTH);
  });

  it('finds the release at a position', () => {
    for (const n of [1, 2, 5, 6, 26]) {
      for (let i = 0; i < n; i++) expect(releaseAt(xOf(i, n) / WIDTH, n)).toBe(i);
      expect(releaseAt(1, n)).toBe(n - 1);
      expect(releaseAt(0, n)).toBe(0);
    }
  });

  it('labels each of a few releases, then the months, with room between them', () => {
    expect(timeLabels(weeks(2)).map((l) => l.text)).toEqual(['30 Dec', '6 Jan']);
    for (const n of [6, 26, 60, 300]) {
      const labels = timeLabels(weeks(n));
      expect(labels[0]!.start).toBe(true);
      expect(labels.length).toBeLessThanOrEqual(10);
      for (let i = 1; i < labels.length; i++) expect(labels[i]!.x - labels[i - 1]!.x).toBeGreaterThanOrEqual(90);
    }
  });

  it('marks every new pipeline version, but labels only those with room', () => {
    expect(versionMarks(['1', '1', '1'])).toEqual([]);
    const marks = versionMarks(weeks(52));
    expect(marks).toHaveLength(51);
    const labels = marks.flatMap((m) => (m.label ? [m.label.x] : []));
    expect(labels.length).toBeGreaterThan(3);
    expect(labels.length).toBeLessThan(15);
  });
});

describe('ticks', () => {
  it('has a few round steps', () => {
    expect(ticks(6.4e6)).toEqual([0, 2e6, 4e6, 6e6]);
    expect(ticks(0)).toEqual([0]);
    for (const max of [1, 7, 42, 99, 1234, 98765]) expect(ticks(max).length).toBeLessThanOrEqual(5);
  });
});

describe('stack', () => {
  it('draws columns for a few releases, and areas for more', () => {
    expect(stack([[1]], 1, false).paths[0]).toContain('H');
    expect(stack([[1, 1, 1, 1, 1, 1]], 6, false).paths[0]).not.toContain('H');
  });

  it('fills the height with shares, also where there is nothing', () => {
    const { paths, max } = stack([[1, 0, 1, 1, 1, 1], [3, 0, 3, 3, 3, 3]], 6, true);
    expect(max).toBe(1);
    expect(paths[1]!.startsWith('M0.0 0.00')).toBe(true);
    expect(paths.join()).not.toContain('NaN');
  });
});

describe('line', () => {
  it('has a gap where there is no value', () => {
    expect(line([1, 1, null, 1, 1, 1], 1).match(/M/g)).toHaveLength(2);
  });
});

describe('sparkline', () => {
  it('needs two values, and keeps noise flat', () => {
    expect(sparkline([0.5])).toBe('');
    expect(sparkline([null, 0.5])).toBe('');
    const heights = [...sparkline([0.5, 0.501]).matchAll(/ ([\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.abs(heights[0]! - heights[1]!)).toBeLessThan(5);
  });
});
