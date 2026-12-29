// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Made-up places for the screenshots that translators see (screenshots.mjs):
// some messages, such as a warning about a store's coordinates, show only
// for a place with that problem, and the point of OSMDiffs is that such
// places go away. So these are never missing from the live data; they
// come in a small edits.pmtiles and details.zip of their own, and with
// their own answers from the OpenStreetMap API.
//
// Others show only in some countries and after a click, such as what the
// state in an address is called there.
//
// To show one more of these messages, add a place that has it.
// sample-places.test.mjs checks that every warning.* and address.*
// message of en.yaml has one.

import { deflateRawSync } from 'node:zlib';
import Point from '@mapbox/point-geometry';
import { fromVectorTileJs } from '@maplibre/vt-pbf';
import { zxyToTileId } from 'pmtiles';

// What the pipeline finds in a disputed area: no country, but the claims
// that OpenStreetMap records.
const DISPUTED = {
  claims: [
    { country: { code: 'BR', near_border: false }, state: { names: { pt: 'Rio Grande do Sul' } }, boundaries: ['relation/1'] },
    { country: { code: 'UY', near_border: false }, state: { names: { es: 'Artigas' } }, boundaries: ['relation/2'] },
  ],
};

// Each place is a store that is `osm` on OpenStreetMap, at `position`
// ([lng, lat]), with an edit that adds a phone number and has `warnings`.
// `country` is the ISO 3166-1 code of the country it is in, where that
// matters. With `openAddress`, the screenshots show the parts of its
// address, which the app shows after a click. `context` is what the
// pipeline found for the address from the location, and `addressLine` the
// address on the store's website. A place without `country` can still have
// a `context`, as in a disputed area. `openField` finds a field of the
// address to click next, for what shows only under it.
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
  {
    name: 'Address in the United States',
    id: 'sample0000000003',
    position: [-122.4194, 37.7749],
    country: 'US',
    osm: {
      type: 'node',
      id: 3,
      version: 3,
      tags: { shop: 'books', name: 'Sample Bookstore', 'addr:street': 'Market Street', 'addr:housenumber': '1', 'addr:postcode': '94103', 'addr:city': 'San Francisco', 'addr:state': 'CA' },
    },
    phone: '+1 415 555 0100',
    warnings: [],
    openAddress: true,
  },
  {
    name: 'Address in Canada',
    id: 'sample0000000004',
    position: [-79.3832, 43.6532],
    country: 'CA',
    osm: {
      type: 'node',
      id: 4,
      version: 3,
      tags: { shop: 'books', name: 'Sample Bookstore', 'addr:street': 'Queen Street West', 'addr:housenumber': '1', 'addr:postcode': 'M5H 2N2', 'addr:city': 'Toronto', 'addr:province': 'ON' },
    },
    phone: '+1 416 555 0100',
    warnings: [],
    openAddress: true,
  },
  {
    name: 'Address in Japan',
    id: 'sample0000000005',
    position: [139.7671, 35.6812],
    country: 'JP',
    osm: {
      type: 'node',
      id: 5,
      version: 3,
      tags: { shop: 'books', name: 'Sample Bookstore', 'addr:postcode': '100-0005', 'addr:city': '千代田区', 'addr:province': '東京都' },
    },
    phone: '+81 3 0000 0000',
    warnings: [],
    openAddress: true,
  },
  {
    name: 'Address in Switzerland',
    id: 'sample0000000006',
    position: [8.5417, 47.3769],
    country: 'CH',
    osm: {
      type: 'node',
      id: 6,
      version: 3,
      tags: { shop: 'books', name: 'Sample Bookstore', 'addr:street': 'Bahnhofstrasse', 'addr:housenumber': '1', 'addr:postcode': '8001', 'addr:city': 'Zürich', 'addr:state': 'ZH' },
    },
    phone: '+41 44 000 00 00',
    warnings: [],
    openAddress: true,
  },
  {
    name: 'Address in Austria',
    id: 'sample0000000007',
    position: [11.4041, 47.2692],
    country: 'AT',
    osm: {
      type: 'node',
      id: 7,
      version: 3,
      tags: { shop: 'books', name: 'Sample Bookstore', 'addr:street': 'Maria-Theresien-Straße', 'addr:housenumber': '1', 'addr:postcode': '6020', 'addr:city': 'Innsbruck', 'addr:state': 'Tirol' },
    },
    phone: '+43 512 000000',
    warnings: [],
    openAddress: true,
  },
  {
    name: 'Address in Uruguay',
    id: 'sample0000000008',
    position: [-56.1645, -34.9011],
    country: 'UY',
    osm: {
      type: 'node',
      id: 8,
      version: 3,
      tags: { shop: 'books', name: 'Sample Bookstore', 'addr:street': 'Avenida 18 de Julio', 'addr:housenumber': '1', 'addr:postcode': '11200', 'addr:city': 'Montevideo', 'addr:state': 'Montevideo' },
    },
    phone: '+598 2000 0000',
    warnings: [],
    openAddress: true,
  },
  {
    name: 'Address with all its parts',
    id: 'sample0000000009',
    position: [14.4208, 50.088],
    country: 'CZ',
    osm: {
      type: 'node',
      id: 9,
      version: 3,
      tags: {
        shop: 'books',
        name: 'Sample Bookstore',
        'addr:street': 'Dlouhá',
        'addr:street:corner': 'Rybná',
        'addr:street_address': 'Dlouhá 730/35',
        'addr:housenumber': '730/35',
        'addr:conscriptionnumber': '730',
        'addr:streetnumber': '35',
        'addr:provisionalnumber': '7',
        'addr:block_number': '6',
        'addr:housename': 'Sample House',
        'addr:entrance': 'B',
        'addr:staircase': '2',
        'addr:floor': '1',
        'addr:door': '3',
        'addr:unit': '12',
        'addr:postcode': '110 00',
        'addr:city': 'Praha',
        'addr:suburb': 'Staré Město',
        'addr:quarter': 'Josefov',
        'addr:neighbourhood': 'Haštal',
        'addr:district': 'Praha 1',
        'addr:county': 'Praha',
        'addr:hamlet': 'Sample Hamlet',
        'addr:place': 'Sample Place',
        'addr:milestone': '1',
        'addr:country': 'CZ',
        'addr:full': 'Dlouhá 730/35, 110 00 Praha',
      },
    },
    phone: '+420 000 000 000',
    warnings: [],
    openAddress: true,
  },
  {
    name: 'Address with unclear parts',
    id: 'sample0000000010',
    position: [-3.7038, 40.4168],
    country: 'ES',
    context: {
      state: { names: { en: 'Community of Madrid', es: 'Comunidad de Madrid' } },
      postcode: { osm_tag: { key: 'addr:postcode', value: '28013', expected: true } },
    },
    osm: {
      type: 'node',
      id: 10,
      version: 3,
      tags: { shop: 'books', name: 'Sample Bookstore', 'addr:street': 'Calle Mayor', 'addr:housenumber': '5', 'addr:city': 'Madrid' },
    },
    phone: '+34 910 000 000',
    warnings: [],
    // As in `atp` of details.zip; Galería Real and Local 3 are unclear.
    addressLine: { text: 'Calle Mayor 5, Galería Real, Local 3', unparsed: [15, 12, 2] },
    openAddress: true,
  },
  // Brazil and Uruguay both claim this area, in good friendship. The
  // boundaries' ids are made up.
  {
    name: 'Address in a disputed area',
    id: 'sample0000000011',
    position: [-55.95, -31.02],
    context: DISPUTED,
    osm: { type: 'node', id: 11, version: 3, tags: { shop: 'books', name: 'Sample Bookstore', 'addr:street': 'Rua Principal', 'addr:housenumber': '1' } },
    phone: '+55 55 0000 0000',
    warnings: [],
    openAddress: true,
    openField: '.addr__field--claims',
  },
  {
    name: 'Address with a country in a disputed area',
    id: 'sample0000000012',
    position: [-55.95, -31.02],
    context: DISPUTED,
    osm: {
      type: 'node',
      id: 12,
      version: 3,
      tags: { shop: 'books', name: 'Sample Bookstore', 'addr:street': 'Rua Principal', 'addr:housenumber': '1', 'addr:country': 'BR' },
    },
    phone: '+55 55 0000 0000',
    warnings: [],
    openAddress: true,
    openField: '.addr__field:has-text("Country") input',
  },
];

const EXTENT = 4096;
const MAX_ZOOM = 14;

// The places' records in details.zip: one block, without the ZIP around
// it, which the app never reads.
function detailRow({ id, osm, phone, warnings, country, context, addressLine }, fid) {
  return {
    fid,
    match: { relation: 'same', distance_m: 0 },
    atp: { spider: 'sample_store', fetched: '2026-12-01', tags: { ...osm.tags, phone }, ...(addressLine && { address_line: addressLine }) },
    osm,
    ...((country || context) && { address: { context: { ...(country && { country: { code: country, near_border: false } }), ...context } } }),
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
