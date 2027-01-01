// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { buildHistory, serve } from '../../features/metrics/testHistory.ts';
import {
  alignSeries,
  parseDirectory,
  parseMetricsIndex,
  readDirectory,
  readMetricsIndex,
  readPlace,
  readSlices,
  sumCounts,
} from './metricsHistory.ts';

const RELEASES = ['2026-12-16', '2026-12-23', '2026-12-30'].map((date) => ({ date, pipelineVersion: '1' }));
const URL = 'https://example.org/metrics-history.zip';

describe('alignSeries', () => {
  it('has 0 where a release has no row, and null where it didn’t count this', () => {
    const counts = alignSeries({ dates: ['2026-12-16', '2026-12-30'], rows: [5, 7], fine: [null, 3] }, RELEASES);
    expect(counts.rows).toEqual([5, 0, 7]);
    expect(counts.fine).toEqual([null, 0, 3]);
    // A counter that the file doesn't have at all.
    expect(counts.held_back).toEqual([null, 0, null]);
  });
});

describe('sumCounts', () => {
  it('adds up, and doesn’t know a sum with an unknown part', () => {
    const dates = RELEASES.map((r) => r.date);
    const a = alignSeries({ dates, rows: [1, 2, 3], fine: [null, 1, 1] }, RELEASES);
    const b = alignSeries({ dates, rows: [10, 20, 30], fine: [5, 5, 5] }, RELEASES);
    expect(sumCounts([a, b], 3).rows).toEqual([11, 22, 33]);
    expect(sumCounts([a, b], 3).fine).toEqual([null, 6, 6]);
    expect(sumCounts([], 3).rows).toEqual([0, 0, 0]);
  });
});

describe('parsing', () => {
  it('rejects an index without releases', () => {
    expect(() => parseMetricsIndex({}, URL)).toThrow('no releases');
  });

  it('has no trend for keys from before located_in was in it', () => {
    const entry = { offset: 0, length: 1, latest: { date: '2026-12-30', rows: 1, same: 1, located_in: 0 } };
    const directory = parseDirectory({ old: { ...entry, sparkline: { rows: [1], same: [1] } }, broken: {} });
    expect([...directory.keys()]).toEqual(['old']);
    expect(directory.get('old')!.sparkline).toBeUndefined();
  });
});

describe('reading the archive', () => {
  const fetchFn = serve(buildHistory());

  it('reads the index, a directory, and the series and places it points to', async () => {
    const index = await readMetricsIndex(URL, fetchFn);
    expect(index.releases.map((r) => r.pipelineVersion)).toEqual(['0.10.0', '0.11.0', '0.11.0']);
    expect(index.world.same).toEqual([40, 46, 52]);
    expect(index.regions.get('150')).toEqual(['CH', 'FR']);

    const brands = await readDirectory(index, 'wikidata', fetchFn);
    expect(brands.get('Q379911')).toMatchObject({ name: 'Denner', latest: { rows: 60, same: 42, locatedIn: 0 } });

    const spiders = await readDirectory(index, 'spider', fetchFn);
    const slices = await readSlices(index, 'spider', spiders.get('denner_ch')!, fetchFn);
    expect(slices.map((s) => [s.place, s.class, s.with])).toEqual([
      ['CH', 'shopping', ''],
      ['CH', 'shopping', 'Q379911'],
      ['FR', 'food', ''],
    ]);

    expect((await readPlace(index, 'CH', fetchFn))?.spiders.get('denner_ch')?.rows).toBe(60);
    expect((await readPlace(index, '150', fetchFn))?.spiders.get('denner_ch')?.rows).toBe(100);
    expect(await readPlace(index, 'XX', fetchFn)).toBeUndefined();
  });
});
