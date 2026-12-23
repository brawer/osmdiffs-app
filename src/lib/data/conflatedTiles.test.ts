// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import Point from '@mapbox/point-geometry';
import { fromVectorTileJs, type VectorTileFeatureLike } from '@maplibre/vt-pbf';
import { describe, expect, it } from 'vitest';
import {
  ConflatedTiles,
  DETAIL_ZOOM,
  decodeTile,
  detailBlock,
  distanceMeters,
  recordByFid,
  tileFor,
  type Properties,
} from './conflatedTiles.ts';

const EXTENT = 4096;
const Z = DETAIL_ZOOM;
// Zürich main station's z13 tile.
const [X, Y] = tileFor(8.54, 47.378, Z);

type TileId = [number, number, number];

// Where a position falls in a test tile, in tile coordinates.
function toTile(lng: number, lat: number, [z, tx, ty]: TileId = [Z, X, Y]): Point {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return new Point(Math.round((x - tx) * EXTENT), Math.round((y - ty) * EXTENT));
}

type Fixture = { properties: Properties } & (
  | { point: [number, number] }
  | { line: [number, number][] }
  | { polygon: [number, number][] }
);

function feature(f: Fixture, at?: TileId): VectorTileFeatureLike {
  const t = (p: [number, number]) => toTile(p[0], p[1], at);
  const [type, rings] =
    'point' in f
      ? [1 as const, [[t(f.point)]]]
      : 'line' in f
        ? [2 as const, [f.line.map(t)]]
        : [3 as const, [f.polygon.map(t)]];
  return { type, properties: f.properties, id: undefined, extent: EXTENT, loadGeometry: () => rings };
}

function encode(layers: Record<string, Fixture[]>, at?: TileId): Uint8Array {
  return fromVectorTileJs({
    layers: Object.fromEntries(
      Object.entries(layers).map(([name, features]) => [
        name,
        { version: 2, name, extent: EXTENT, length: features.length, feature: (i: number) => feature(features[i]!, at) },
      ]),
    ),
  });
}

const KIOSK_ATP: [number, number] = [8.5402, 47.3775];
const KIOSK_OSM: [number, number] = [8.5404, 47.3777];

const tile = encode({
  matched: [
    {
      point: KIOSK_ATP,
      properties: { fid: 7, part: 'atp', relation: 'same', spider: 'valora', 'atp:name': 'k kiosk HB', 'atp:shop': 'convenience' },
    },
    {
      point: KIOSK_OSM,
      properties: {
        fid: 7,
        part: 'osm',
        relation: 'same',
        spider: 'valora',
        'osm:type': 'node',
        'osm:id': 4424939151,
        'osm:version': 6,
        'osm:name': 'k kiosk',
        'osm:shop': 'newsagent',
      },
    },
    // A connector line that only its fid ties to its two ends.
    { line: [KIOSK_ATP, KIOSK_OSM], properties: { fid: 7, part: 'link', relation: 'same', spider: 'valora' } },
  ],
  unmatched: [
    {
      point: [8.539, 47.376],
      properties: { fid: 8, part: 'atp', relation: 'missing_in_osm', spider: 'coop_pronto_ch', 'atp:name': 'Near' },
    },
    {
      point: [8.545, 47.379],
      properties: { fid: 9, part: 'atp', relation: 'missing_in_osm', spider: 'coop_pronto_ch', 'atp:name': 'Far' },
    },
    {
      point: [8.5391, 47.3761],
      properties: { fid: 10, part: 'atp', relation: 'missing_in_osm', spider: 'other_spider', 'atp:name': 'Nearest' },
    },
    {
      point: [8.5412, 47.3768],
      properties: { fid: 11, part: 'atp', relation: 'located_in', spider: 'sushi_daily', 'atp:name': 'Sushi' },
    },
    {
      polygon: [
        [8.541, 47.3765],
        [8.5415, 47.3765],
        [8.5415, 47.377],
        [8.541, 47.377],
        [8.541, 47.3765],
      ],
      properties: {
        fid: 11,
        part: 'host',
        relation: 'located_in',
        spider: 'sushi_daily',
        'osm:type': 'way',
        'osm:id': 99,
        'osm:version': 12,
        'osm:name': 'Coop',
        'osm:shop': 'supermarket',
      },
    },
  ],
});

const features = decodeTile(tile, X, Y, Z);

const DENNER: [number, number] = [8.5395, 47.3772];

const withCandidate = decodeTile(
  encode({
    deletion_candidate: [
      {
        point: DENNER,
        properties: {
          fid: 12,
          part: 'osm',
          relation: 'deletion_candidate',
          rule: 'wikidata',
          local_share: 0.5,
          'osm:type': 'node',
          'osm:id': 13426824598,
          'osm:version': 2,
          'osm:name': 'Denner',
          'osm:shop': 'supermarket',
        },
      },
    ],
  }),
  X,
  Y,
  Z,
);

describe('decodeTile and recordByFid', () => {
  it('reassembles a matched row from its three parts', () => {
    const record = recordByFid(features, 7);
    expect(record).toMatchObject({
      relation: 'same',
      spider: 'valora',
      atpTags: { name: 'k kiosk HB', shop: 'convenience' },
      osmTags: { name: 'k kiosk', shop: 'newsagent' },
      osm: { type: 'node', id: 4424939151 },
      osmVersion: 6,
    });
    // The link's length, about 27 m, within tile-coordinate rounding.
    expect(record!.offsetMeters).toBeGreaterThan(24);
    expect(record!.offsetMeters).toBeLessThan(30);
    expect(record!.atpPosition![0]).toBeCloseTo(KIOSK_ATP[0], 4);
    expect(record!.atpPosition![1]).toBeCloseTo(KIOSK_ATP[1], 4);
  });

  it.each([
    ['the warning', { warnings: '[{"code":"position_corrected","params":["google_camera","0.0022"]}]' }],
    ['the properties of older releases', { position: 'google_camera_coords', position_shift_deg: 0.0022 }],
    [
      'the warning first',
      {
        warnings: '[{"code":"side_nearby","params":[]},{"code":"position_corrected","params":["google_camera","0.0022"]}]',
        position: 'google_camera_coords',
        position_shift_deg: 0.0099,
      },
    ],
  ])('reads a position moved east from a Google Maps camera center from %s', (_, how) => {
    const shift = 0.0022;
    const moved = encode({
      matched: [
        {
          point: [8.5402, 47.3775],
          properties: {
            fid: 3,
            part: 'atp',
            relation: 'same',
            spider: 'c_and_a',
            ...how,
          },
        },
      ],
    });
    expect(recordByFid(decodeTile(moved, X, Y, Z), 3)?.positionShiftDeg).toBeCloseTo(shift, 6);
    // Rows that weren't moved say nothing.
    expect(recordByFid(features, 7)?.positionShiftDeg).toBeUndefined();
  });

  it('keeps a located_in host apart from the place itself', () => {
    const record = recordByFid(features, 11);
    expect(record).toMatchObject({
      relation: 'located_in',
      atpTags: { name: 'Sushi' },
      osmTags: { name: 'Coop', shop: 'supermarket' },
      osm: { type: 'way', id: 99 },
      osmVersion: 12,
    });
    expect(record!.offsetMeters).toBeUndefined();
  });

  it('finds nothing for an unknown fid', () => {
    expect(recordByFid(features, 404)).toBeUndefined();
  });

  it('reads a deletion candidate, which has only an OpenStreetMap side', () => {
    expect(recordByFid(withCandidate, 12)).toEqual({
      fid: 12,
      relation: 'deletion_candidate',
      spider: '',
      atpTags: {},
      osmTags: { name: 'Denner', shop: 'supermarket' },
      osm: { type: 'node', id: 13426824598 },
      osmVersion: 2,
      rule: 'wikidata',
      localShare: 0.5,
    });
  });

  it('counts a feature repeated in a neighbouring tile once', () => {
    const twice = [...features, ...features];
    expect(recordByFid(twice, 7)).toEqual(recordByFid(features, 7));
  });
});

describe('tiles', () => {
  it('finds the tile under a position', () => {
    expect(tileFor(0, 0, 1)).toEqual([1, 1]);
    expect(tileFor(-180, 85, 2)).toEqual([0, 0]);
    expect(tileFor(180, -89.9, 2)).toEqual([3, 3]);
  });

  it('takes the 3×3 block around a position, wrapping at the antimeridian', () => {
    const block = detailBlock(-179.99, 0);
    expect(block).toHaveLength(9);
    const n = 2 ** DETAIL_ZOOM;
    expect(block.map(([, x]) => x)).toContain(n - 1);
    expect(block.every(([z]) => z === DETAIL_ZOOM)).toBe(true);
  });

  it('drops rows past the pole', () => {
    expect(detailBlock(0, 85.05)).toHaveLength(6);
  });

  it('measures distances', () => {
    // One degree of latitude is about 111 km.
    expect(distanceMeters([0, 0], [0, 1])).toBeCloseTo(111195, -2);
  });
});

describe('ConflatedTiles.lookupFid', () => {
  // A place whose AllThePlaces point lies in the tile east of the one
  // under its context point, as for a large shape.
  const NEAR: [number, number] = [8.5358526, 47.3727251];
  const [x16, y16] = tileFor(...NEAR, 16);
  const AT: [number, number] = [8.5358526 + (360 / 2 ** 16) * 1.2, 47.3727251];
  const archive = {
    getHeader: async () => ({ maxZoom: 16 }),
    getZxy: async (z: number, x: number, y: number) => {
      if (z === 16 && x === x16 + 1 && y === y16) {
        return {
          data: encode(
            {
              unmatched: [
                {
                  point: AT,
                  properties: { fid: 5, part: 'atp', relation: 'missing_in_osm', spider: 'joe', 'atp:addr:full': 'Sihlstrasse 37' },
                },
              ],
            },
            [16, x, y],
          ),
        };
      }
      return undefined;
    },
  };
  const tiles = new ConflatedTiles('https://example.org/conflated.pmtiles');
  Object.assign(tiles, { archive });

  it('finds a row in a neighbouring tile', async () => {
    const record = await tiles.lookupFid(5, NEAR);
    expect(record?.atpTags['addr:full']).toBe('Sihlstrasse 37');
  });

  it('finds nothing for an unknown fid', async () => {
    expect(await tiles.lookupFid(6, NEAR)).toBeUndefined();
  });
});
