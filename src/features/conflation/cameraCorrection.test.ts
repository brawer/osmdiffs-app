// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { ContextRecord, PlaceDetail } from '../../lib/data/editsTiles.ts';
import { toSpiderStats, type SpiderStats } from '../../lib/data/spiderStats.ts';
import { cameraCorrection } from './cameraCorrection.ts';

function record(relation: string, shifts: Partial<PlaceDetail> = {}): ContextRecord {
  return {
    kind: relation === 'same' ? 'matched' : 'unmatched',
    class: 'shopping',
    position: [7.5905, 47.5555],
    spider: 'c_and_a',
    relation,
    detail: { linkKnown: true, ...shifts },
  };
}

const flagged: SpiderStats = {
  ...toSpiderStats({ spider: 'c_and_a' }),
  exactCoordsHits: 0,
  googleCameraCoordsHits: 46,
  googleCameraCoordsControl: 0,
  googleCameraCoordsOffsetDeg: -0.0022,
};

describe('cameraCorrection', () => {
  it('goes back to where AllThePlaces put a moved place', () => {
    const c = cameraCorrection(record('same', { positionShiftDeg: 0.0022 }), undefined);
    expect(c?.kind).toBe('moved');
    expect(c?.corrected).toEqual([7.5905, 47.5555]);
    expect(c?.published[0]).toBeCloseTo(7.5883, 6);
    expect(c?.published[1]).toBe(47.5555);
  });

  it('guesses where an unmatched place of a flagged spider may be', () => {
    const c = cameraCorrection(record('missing_in_osm'), flagged);
    expect(c?.kind).toBe('guessed');
    expect(c?.published).toEqual([7.5905, 47.5555]);
    expect(c?.corrected[0]).toBeCloseTo(7.5927, 6);
    expect(c?.shiftDeg).toBeCloseTo(0.0022, 6);
  });

  it('takes the guess from the place’s point, where it has one', () => {
    const c = cameraCorrection(record('missing_in_osm', { likelyShiftDeg: 0.002 }), undefined);
    expect(c?.kind).toBe('guessed');
    expect(c?.corrected[0]).toBeCloseTo(7.5925, 6);
  });

  it('leaves everything else alone', () => {
    // A match at the published position.
    expect(cameraCorrection(record('same'), flagged)).toBeUndefined();
    // A spider that isn't flagged, or whose numbers aren't loaded.
    const unflagged = { ...flagged, googleCameraCoordsHits: 3 };
    expect(cameraCorrection(record('missing_in_osm'), unflagged)).toBeUndefined();
    expect(cameraCorrection(record('missing_in_osm'), undefined)).toBeUndefined();
    // Inside another place: its host matched where it is.
    expect(cameraCorrection(record('located_in'), flagged)).toBeUndefined();
    expect(cameraCorrection(undefined, flagged)).toBeUndefined();
  });
});
