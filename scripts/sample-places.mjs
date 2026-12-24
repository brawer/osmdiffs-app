// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Made-up places for the screenshots that translators see (screenshots.mjs):
// some messages, such as a warning about a store's coordinates, show only
// for a place with that problem, and the point of OSMDiffs is that such
// places go away. So these are never missing from the live data; they
// come in a small edits.pmtiles and details.zip of their own, and with
// their own answers from the OpenStreetMap API.
//
// To show one more warning, add a place that has it.
// sample-places.test.mjs checks that every warning.* message of en.yaml
// has one.

import { deflateRawSync } from 'node:zlib';
import Point from '@mapbox/point-geometry';
import { fromVectorTileJs } from '@maplibre/vt-pbf';
import { zxyToTileId } from 'pmtiles';

// Each place is a store that is `osm` on OpenStreetMap, at `position`
// ([lng, lat]), with an edit that adds a phone number and has `warnings`.
// Its name says what the screen is for, and is part of the screenshot's
// name on Weblate, so keep it.
export const SAMPLE_PLACES = [
  {
    name: 'Position copied from Google Maps',
    id: 'sample0000000001',
    position: [8.5417, 47.3769],
    osm: { type: 'node', id: 1, version: 3, tags: { shop: 'books', name: 'Sample Bookstore' } },
    phone: '+41 44 000 00 00',
    warnings: [{ code: 'position_corrected', params: ['google_camera', '0.0022'] }],
  },
  {
    name: 'Position in a Chinese coordinate system',
    id: 'sample0000000002',
    position: [116.4074, 39.9042],
    osm: { type: 'node', id: 2, version: 3, tags: { shop: 'books', name: 'Sample Bookstore' } },
    phone: '+86 10 0000 0000',
    warnings: [{ code: 'datum_converted', params: ['gcj02'] }],
  },
];

const EXTENT = 4096;
const MAX_ZOOM = 14;

// The places' records in details.zip: one block, without the ZIP around
// it, which the app never reads.
function detailRow({ id, osm, phone, warnings }, fid) {
  return {
    fid,
    match: { relation: 'same', distance_m: 0 },
    atp: { spider: 'sample_store', fetched: '2026-12-01', tags: { ...osm.tags, phone } },
    osm,
    warnings,
    edit: {
      id,
      action: 'modify',
      sources: [fid],
      proposed: [{ key: 'phone', value: phone, approved: true, reason: 'missing_in_osm' }],
    },
  };
}

export function sampleDetails(places = SAMPLE_PLACES) {
  return deflateRawSync(places.map((p, i) => `${JSON.stringify(detailRow(p, i))}\n`).join(''));
}

// The properties of a place's edit, as in the detail tiles of
// edits.pmtiles.
function editProperties({ id }, detailLength) {
  return {
    id,
    action: 'modify',
    class: 'shopping',
    icon: 'maki-shop',
    importance: 1,
    detail_offset: 0,
    detail_length: detailLength,
  };
}

// Where a position is in the grid of tiles of a zoom, in tiles.
function project([lng, lat], z) {
  const rad = (lat * Math.PI) / 180;
  return [((lng + 180) / 360) * 2 ** z, ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z];
}

// A vector tile with the edits of `places`.
function encodeTile(places, detailLength, z, x, y) {
  const feature = (i) => {
    const [px, py] = project(places[i].position, z);
    const point = new Point(Math.round((px - x) * EXTENT), Math.round((py - y) * EXTENT));
    return { type: 1, properties: editProperties(places[i], detailLength), id: undefined, extent: EXTENT, loadGeometry: () => [[point]] };
  };
  return fromVectorTileJs({
    layers: { edits: { version: 2, name: 'edits', extent: EXTENT, length: places.length, feature } },
  });
}

function varint(value) {
  const bytes = [];
  for (; value >= 0x80; value = Math.floor(value / 0x80)) bytes.push((value % 0x80) | 0x80);
  return [...bytes, value];
}

/**
 * An edits.pmtiles with the edits of `places`, at every zoom: a header,
 * one directory, empty metadata and the tiles, none of it compressed. See
 * https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md.
 */
export function samplePmtiles(places = SAMPLE_PLACES) {
  const tiles = [];
  const detailLength = sampleDetails(places).length;
  for (let z = 0; z <= MAX_ZOOM; z++) {
    const byTile = Map.groupBy(places, (p) => project(p.position, z).map(Math.floor).join('/'));
    for (const [key, group] of byTile) {
      const [x, y] = key.split('/').map(Number);
      tiles.push({ id: zxyToTileId(z, x, y), data: Buffer.from(encodeTile(group, detailLength, z, x, y)) });
    }
  }
  tiles.sort((a, b) => a.id - b.id);
  const directory = Buffer.from([
    ...varint(tiles.length),
    ...tiles.flatMap((t, i) => varint(t.id - (i > 0 ? tiles[i - 1].id : 0))),
    ...tiles.flatMap(() => varint(1)), // run lengths
    ...tiles.flatMap((t) => varint(t.data.length)),
    ...tiles.flatMap((_, i) => varint(i > 0 ? 0 : 1)), // offsets: each right after the last
  ]);
  const metadata = Buffer.from('{}');
  const data = Buffer.concat(tiles.map((t) => t.data));

  const header = Buffer.alloc(127);
  header.write('PMTiles', 0);
  header.writeUInt8(3, 7);
  const metadataOffset = header.length + directory.length;
  const dataOffset = metadataOffset + metadata.length;
  [
    ...[header.length, directory.length],
    ...[metadataOffset, metadata.length],
    ...[dataOffset, 0], // no leaf directories
    ...[dataOffset, data.length],
    ...[tiles.length, tiles.length, tiles.length],
  ].forEach((value, i) => header.writeBigUInt64LE(BigInt(value), 8 + 8 * i));
  // Clustered; directories and tiles uncompressed; vector tiles; zooms.
  [1, 1, 1, 1, 0, MAX_ZOOM].forEach((value, i) => header.writeUInt8(value, 96 + i));
  [-180, -85, 180, 85].forEach((degrees, i) => header.writeInt32LE(degrees * 1e7, 102 + 4 * i));
  return Buffer.concat([header, directory, metadata, data]);
}

// The app's URL for a place, selected and in the middle of the map.
export function samplePath({ id, position: [lng, lat] }) {
  return `/16/${lat}/${lng}?sel=edit/${id}/${lat}/${lng}`;
}

/**
 * Makes a Playwright page see the sample places: answers its requests for
 * edits.pmtiles and details.zip, and for the places' elements on the OpenStreetMap API.
 */
export async function serveSamplePlaces(page) {
  const serve = (file) => (route) => {
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(route.request().headers().range ?? '') ?? [];
    if (first === undefined) return route.fulfill({ body: file });
    const body = file.subarray(Number(first), Number(last) + 1);
    const range = `bytes ${first}-${Number(first) + body.length - 1}/${file.length}`;
    return route.fulfill({ status: 206, headers: { 'Content-Range': range }, body });
  };
  await page.route(/\/data\/edits-[^/]*\.pmtiles$/, serve(samplePmtiles()));
  await page.route(/\/data\/details-[^/]*\.zip$/, serve(sampleDetails()));
  await page.route('https://api.openstreetmap.org/api/0.6/**', (route) => {
    const url = route.request().url();
    const place = SAMPLE_PLACES.find(({ osm }) => url.endsWith(`/${osm.type}/${osm.id}.json`));
    if (!place) return route.fulfill({ status: 404 });
    const [lon, lat] = place.position;
    return route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { elements: [{ ...place.osm, lon, lat }] },
    });
  });
}
