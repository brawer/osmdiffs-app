// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { countCells, countDots } from './countEdits.ts';

const point = (lon: number, lat: number, properties: Record<string, unknown>) => ({
  properties,
  geometry: { type: 'Point' as const, coordinates: [lon, lat] },
});

describe('countCells', () => {
  it('adds up the classes of every cell, once per cell', () => {
    const cells = [
      point(8.54, 47.37, { food: 3, shopping: 12, z: 7 }),
      point(6.14, 46.2, { shopping: 1, other: 2, z: 7 }),
      // The same cell again, from a neighbouring tile's buffer.
      point(8.54, 47.37, { food: 3, shopping: 12, z: 7 }),
    ];
    expect(countCells(cells, 7)).toEqual({ food: 3, shopping: 13, other: 2 });
  });

  it('counts only the zoom of the tiles in view', () => {
    const cells = [
      point(8.54, 47.37, { food: 3, z: 7 }),
      point(8.55, 47.38, { food: 2, z: 8 }),
      point(8.53, 47.36, { food: 1, z: 8 }),
    ];
    expect(countCells(cells, 7)).toEqual({ food: 3 });
    // Without cells of that zoom, the zoom with the most cells.
    expect(countCells(cells, 6)).toEqual({ food: 3 });
  });

  it('counts an unknown class as other', () => {
    expect(countCells([point(0, 0, { spaceport: 4, z: 0 })], 0)).toEqual({ other: 4 });
  });

  it('gives nothing without cells, so that the dots are counted instead', () => {
    expect(countCells([], 5)).toBeUndefined();
  });
});

describe('countDots', () => {
  it('counts each edit once, by id or else by its point', () => {
    const dots = [
      point(8.54, 47.37, { id: 'm-1', class: 'food' }),
      point(8.54, 47.37, { id: 'm-1', class: 'food' }),
      point(8.5, 47.3, { class: 'shopping', action: 'modify', importance: 0.5 }),
      point(8.5, 47.3, { class: 'shopping', action: 'modify', importance: 0.5 }),
      point(8.6, 47.3, { class: '', action: 'create', importance: 0.1 }),
    ];
    expect(countDots(dots)).toEqual({ food: 1, shopping: 1, other: 1 });
  });
});
