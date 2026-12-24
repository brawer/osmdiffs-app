// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { ContextRecord, PlaceDetail } from '../../lib/data/editsTiles.ts';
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

describe('cameraCorrection', () => {
  it('goes back to where AllThePlaces put a moved place', () => {
    const c = cameraCorrection(record('same', { positionShiftDeg: 0.0022 }));
    expect(c?.kind).toBe('moved');
    expect(c?.corrected).toEqual([7.5905, 47.5555]);
    expect(c?.published[0]).toBeCloseTo(7.5883, 6);
    expect(c?.published[1]).toBe(47.5555);
  });

  it('guesses where a place with a suspect position may be', () => {
    const c = cameraCorrection(record('missing_in_osm', { likelyShiftDeg: 0.0022 }));
    expect(c?.kind).toBe('guessed');
    expect(c?.published).toEqual([7.5905, 47.5555]);
    expect(c?.corrected[0]).toBeCloseTo(7.5927, 6);
    expect(c?.shiftDeg).toBe(0.0022);
  });

  it('leaves everything else alone', () => {
    expect(cameraCorrection(record('same'))).toBeUndefined();
    expect(cameraCorrection(record('missing_in_osm'))).toBeUndefined();
    expect(cameraCorrection(undefined)).toBeUndefined();
  });
});
