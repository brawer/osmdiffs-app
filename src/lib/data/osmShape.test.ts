// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearElementCache } from './osmApi.ts';
import { clearShapeCache, fetchFull, fullUrl, lookupShape, MAX_RELATION_MEMBERS, parseFull, shapeOf } from './osmShape.ts';

const WAY = {
  elements: [
    { type: 'node', id: 1, lat: 47.0, lon: 8.0 },
    { type: 'node', id: 2, lat: 47.0, lon: 8.1 },
    { type: 'node', id: 3, lat: 47.1, lon: 8.1 },
    { type: 'way', id: 10, version: 2, nodes: [1, 2, 3, 1] },
  ],
};

const RELATION = {
  elements: [
    ...WAY.elements,
    { type: 'node', id: 4, lat: 47.2, lon: 8.2 },
    {
      type: 'relation',
      id: 20,
      version: 1,
      members: [
        { type: 'way', ref: 10, role: 'outer' },
        { type: 'node', ref: 4, role: 'label' },
        { type: 'relation', ref: 99, role: 'subarea' },
      ],
    },
  ],
};

function respond(...bodies: [number, unknown][]): typeof fetch {
  const queue = [...bodies];
  return vi.fn(async () => {
    const [status, body] = queue.shift() ?? [500, {}];
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  clearElementCache();
  clearShapeCache();
});

describe('the shape of an OpenStreetMap object', () => {
  it('asks for a way or relation with its members', () => {
    expect(fullUrl('way', 10)).toBe('https://api.openstreetmap.org/api/0.6/way/10/full.json');
  });

  it('reads a way as a line', () => {
    expect(parseFull(WAY, 'way', 10).features.map((f) => f.geometry)).toEqual([
      {
        type: 'LineString',
        coordinates: [
          [8.0, 47.0],
          [8.1, 47.0],
          [8.1, 47.1],
          [8.0, 47.0],
        ],
      },
    ]);
  });

  it('reads a relation as its member ways and nodes, leaving out sub-relations', () => {
    expect(parseFull(RELATION, 'relation', 20).features.map((f) => f.geometry.type)).toEqual(['LineString', 'Point']);
  });

  it('fails on a response for another object', () => {
    expect(() => parseFull(WAY, 'way', 11)).toThrow('No way/11');
  });

  it('has nothing to outline for a deleted object', async () => {
    expect(await fetchFull('way', 10, respond([410, {}]))).toBeUndefined();
  });

  it('rings a node at its live position', async () => {
    const fetchFn = respond([200, { elements: [{ type: 'node', id: 4, version: 1, lat: 47.2, lon: 8.2 }] }]);
    const shape = await lookupShape('node', 4, fetchFn);
    expect(shape?.features.map((f) => f.geometry)).toEqual([{ type: 'Point', coordinates: [8.2, 47.2] }]);
  });

  it('fetches a small relation in full, once', async () => {
    const fetchFn = respond([200, { elements: [RELATION.elements.at(-1)] }], [200, RELATION]);
    expect((await lookupShape('relation', 20, fetchFn))?.features).toHaveLength(2);
    await lookupShape('relation', 20, fetchFn);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('skips a large relation', async () => {
    const members = Array.from({ length: MAX_RELATION_MEMBERS + 1 }, (_, i) => ({ type: 'way', ref: i, role: '' }));
    const fetchFn = respond([200, { elements: [{ type: 'relation', id: 21, version: 1, members }] }]);
    expect(await lookupShape('relation', 21, fetchFn)).toBeUndefined();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('takes the shape of details.zip, with a relation’s loose members apart', () => {
    const outer = { type: 'LineString' as const, coordinates: [[8, 47], [8.1, 47]] };
    const at = { type: 'Point' as const, coordinates: [8.2, 47.2] };
    expect(shapeOf(outer).features).toEqual([{ type: 'Feature', properties: {}, geometry: outer }]);
    expect(shapeOf({ type: 'GeometryCollection', geometries: [outer, at] }).features).toEqual([
      { type: 'Feature', properties: {}, geometry: outer },
      { type: 'Feature', properties: { member: true }, geometry: at },
    ]);
  });
});
