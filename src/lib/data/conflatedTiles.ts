// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Everything the app knows about the format of conflated.pmtiles, as
// described in https://github.com/brawer/osmdiffs/blob/main/docs/outputs/CONFLATED_TILES.md.
// The pipeline calls the file a debugging aid whose shape may change
// without notice, so its layer names, property names and join rules all
// live here: a format change should touch this file and no other.
//
// Since osmdiffs-app#61, the app no longer draws the archive as a map. It
// only looks up rows by their `fid`, in releases without details.zip
// (details.ts), for a place of the edits map's
// `context` layer, which carries only a few of its AllThePlaces tags
// (brawer/osmdiffs#1115 slims the archive to what that needs).
//
// In short: three layers of rows, `matched`, `unmatched` and
// `deletion_candidate`. In the detail, from z13 to the archive's max zoom,
// a row splits into up to three features that share a per-run `fid`: the
// AllThePlaces point (`part: "atp"`), the OSM shape (`part: "osm"`, or
// `"host"` for located_in rows) and a connector line (`part: "link"`).
// The AllThePlaces point carries the full `atp:*` tags. The OSM shape
// carries `osm:type`/`osm:id`/`osm:version` and of its tags only
// `osm:name` and the keys saying what kind of place it is; the app
// fetches an object's other tags from the OpenStreetMap API
// (osmdiffs-app#45). The connector line carries no tags.

import { VectorTile } from '@mapbox/vector-tile';
import type { Geometry, Position } from 'geojson';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import type { OsmType } from '../route.ts';
import { legacyShiftDeg, parseWarnings, warnedShiftDeg } from './editsTiles.ts';

export const MATCHED_LAYER = 'matched';
export const UNMATCHED_LAYER = 'unmatched';
export const DELETION_LAYER = 'deletion_candidate';
export const SOURCE_LAYERS = [MATCHED_LAYER, UNMATCHED_LAYER, DELETION_LAYER] as const;

// The first zoom of the detail.
export const DETAIL_ZOOM = 13;

// The relations the app has words for. The pipeline may add more.
export const KNOWN_RELATIONS = ['same', 'missing_in_osm', 'located_in', 'deletion_candidate'] as const;
export type KnownRelation = (typeof KNOWN_RELATIONS)[number];

export function isKnownRelation(relation: string): relation is KnownRelation {
  return (KNOWN_RELATIONS as readonly string[]).includes(relation);
}

export type Properties = Record<string, string | number | boolean>;

// One conflated.parquet row, put back together from its detail features.
export interface ConflatedRecord {
  // The per-run ID its detail features share.
  fid?: number;
  relation: string;
  spider: string;
  // Tags without their "atp:" or "osm:" prefix.
  atpTags: Record<string, string>;
  osmTags: Record<string, string>;
  // Where the AllThePlaces side is drawn, as [lng, lat]. Usually where
  // AllThePlaces puts the place, but see positionShiftDeg.
  atpPosition?: Position;
  // For a feature whose position looks copied from a Google Maps URL
  // and that matched better moved east (brawer/osmdiffs#973): how far,
  // in degrees of longitude. atpPosition is then the moved position;
  // subtract this to get the one AllThePlaces gave.
  positionShiftDeg?: number;
  // For a place missing from OpenStreetMap whose position looks copied
  // from a Google Maps URL: how far east it likely is of atpPosition, in
  // degrees of longitude. Only from details.zip releases; for others, see
  // CameraStats.
  likelyShiftDeg?: number;
  osm?: { type: OsmType; id: number };
  // The OpenStreetMap object's version when the pipeline ran. Present
  // whenever `osm` is, once the OSM shape is among the features found.
  osmVersion?: number;
  // The connector line's length; undefined when there is no line, which
  // the pipeline omits for offsets under 5 m.
  offsetMeters?: number;
  // For a deletion candidate: why it was flagged, and for the wikidata
  // and name rules, the share of OpenStreetMap features of that brand
  // nearby that AllThePlaces matched.
  rule?: string;
  localShare?: number;
}

const OSM_TYPES: readonly string[] = ['node', 'way', 'relation'];

function osmRef(props: Properties): { type: OsmType; id: number } | undefined {
  const type = props['osm:type'];
  const id = props['osm:id'];
  if (typeof type !== 'string' || !OSM_TYPES.includes(type) || typeof id !== 'number') return undefined;
  return { type: type as OsmType, id };
}

// A decoded detail-tile feature.
export interface TileFeature {
  layer: string;
  properties: Properties;
  // Decodes the geometry into longitude and latitude; only called for
  // the few features a lookup is interested in.
  geometry: () => Geometry;
}

export function decodeTile(data: ArrayBuffer | Uint8Array, x: number, y: number, z: number): TileFeature[] {
  const tile = new VectorTile(new PbfReader(data instanceof Uint8Array ? data : new Uint8Array(data)));
  const features: TileFeature[] = [];
  for (const name of SOURCE_LAYERS) {
    const layer = tile.layers[name];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      features.push({ layer: name, properties: feature.properties, geometry: () => feature.toGeoJSON(x, y, z).geometry });
    }
  }
  return features;
}

// The tile at `zoom` that contains a position.
export function tileFor(lng: number, lat: number, zoom: number): [number, number] {
  const n = 2 ** zoom;
  const x = Math.floor(((lng + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  const clamp = (v: number) => Math.min(n - 1, Math.max(0, v));
  return [clamp(x), clamp(y)];
}

// The 3×3 block of tiles at `zoom` (by default, the first detail zoom)
// around a position. A matched shape can be large enough (a retail park,
// say) for its AllThePlaces point to sit in a neighbouring tile. Wraps
// around the antimeridian; drops rows past the poles.
export function detailBlock(lng: number, lat: number, zoom: number = DETAIL_ZOOM): [number, number, number][] {
  const n = 2 ** zoom;
  const [cx, cy] = tileFor(lng, lat, zoom);
  const tiles: [number, number, number][] = [];
  for (let dy = -1; dy <= 1; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= n) continue;
    for (let dx = -1; dx <= 1; dx++) {
      tiles.push([zoom, (((cx + dx) % n) + n) % n, y]);
    }
  }
  return tiles;
}

// Great-circle distance in meters.
export function distanceMeters(a: Position, b: Position): number {
  const R = 6371008.8;
  const rad = Math.PI / 180;
  const dLat = (b[1]! - a[1]!) * rad;
  const dLng = (b[0]! - a[0]!) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1]! * rad) * Math.cos(b[1]! * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function lineLength(geometry: Geometry): number | undefined {
  if (geometry.type !== 'LineString') return undefined;
  let total = 0;
  for (let i = 1; i < geometry.coordinates.length; i++) {
    total += distanceMeters(geometry.coordinates[i - 1]!, geometry.coordinates[i]!);
  }
  return total;
}

// Properties that say which OpenStreetMap object a feature is, not tags.
const OSM_REF_KEYS: readonly string[] = ['osm:type', 'osm:id', 'osm:version'];

function prefixed(props: Properties, prefix: string): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith(prefix) && !OSM_REF_KEYS.includes(key)) {
      tags[key.slice(prefix.length)] = String(value);
    }
  }
  return tags;
}

// Builds one record from the detail features that share a fid.
function assemble(parts: TileFeature[]): ConflatedRecord {
  const first = parts[0]!.properties;
  const record: ConflatedRecord = {
    relation: String(first.relation ?? ''),
    spider: String(first.spider ?? ''),
    atpTags: {},
    osmTags: {},
  };
  if (typeof first.fid === 'number') record.fid = first.fid;
  if (typeof first.rule === 'string') record.rule = first.rule;
  if (typeof first.local_share === 'number') record.localShare = first.local_share;
  for (const part of parts) {
    const props = part.properties;
    switch (props.part) {
      case 'atp': {
        record.atpTags = prefixed(props, 'atp:');
        const geometry = part.geometry();
        if (geometry.type === 'Point') record.atpPosition = geometry.coordinates;
        const shift = warnedShiftDeg(parseWarnings(props.warnings)) ?? legacyShiftDeg(props);
        if (shift !== undefined) record.positionShiftDeg = shift;
        break;
      }
      case 'osm':
      case 'host': {
        record.osmTags = prefixed(props, 'osm:');
        const osm = osmRef(props);
        if (osm) record.osm = osm;
        if (typeof props['osm:version'] === 'number') record.osmVersion = props['osm:version'];
        break;
      }
      case 'link': {
        const length = lineLength(part.geometry());
        if (length !== undefined) record.offsetMeters = length;
        break;
      }
    }
  }
  return record;
}

// The same feature shows up in every tile whose buffer it overlaps, so
// group by fid and keep one feature per part.
function groupByFid(features: TileFeature[], fids: Set<number>): TileFeature[][] {
  const groups = new Map<number, Map<string, TileFeature>>();
  for (const f of features) {
    const fid = f.properties.fid;
    if (typeof fid !== 'number' || !fids.has(fid)) continue;
    let parts = groups.get(fid);
    if (!parts) groups.set(fid, (parts = new Map()));
    const part = String(f.properties.part);
    if (!parts.has(part)) parts.set(part, f);
  }
  return [...fids].flatMap((fid) => {
    const parts = groups.get(fid);
    return parts ? [[...parts.values()]] : [];
  });
}

// The record of the row with the given fid among the features of some
// tiles, if any of its parts are there.
export function recordByFid(features: TileFeature[], fid: number): ConflatedRecord | undefined {
  return groupByFid(features, new Set([fid])).map(assemble)[0];
}

// One opened conflated.pmtiles archive, for looking up rows by fid.
export class ConflatedTiles {
  readonly archive: PMTiles;
  private readonly decoded = new Map<string, Promise<TileFeature[]>>();

  constructor(url: string) {
    this.archive = new PMTiles(url);
  }

  private tile(z: number, x: number, y: number): Promise<TileFeature[]> {
    const key = `${z}/${x}/${y}`;
    let tile = this.decoded.get(key);
    if (!tile) {
      tile = this.archive
        .getZxy(z, x, y)
        .then((res) => (res ? decodeTile(res.data, x, y, z) : []))
        .catch((err: unknown) => {
          this.decoded.delete(key);
          throw err;
        });
      this.decoded.set(key, tile);
      // Keep the last few blocks' worth; a z13 tile can decode to a few
      // thousand features.
      if (this.decoded.size > 36) this.decoded.delete(this.decoded.keys().next().value!);
    }
    return tile;
  }

  // The record of one row, by its fid, from the deepest tiles around
  // `near`: the one under it, then the 3×3 block. The edits map uses it
  // for a place from AllThePlaces that led to no edit (edits.pmtiles'
  // `context` layer), whose tags and position are only here.
  async lookupFid(fid: number, near: Position): Promise<ConflatedRecord | undefined> {
    const [lng, lat] = near as [number, number];
    const { maxZoom } = await this.archive.getHeader();
    const center = tileFor(lng, lat, maxZoom).join('/');
    const block = detailBlock(lng, lat, maxZoom);
    const stages = [block.filter(([, x, y]) => `${x}/${y}` === center), block.filter(([, x, y]) => `${x}/${y}` !== center)];
    const searched: TileFeature[] = [];
    let record: ConflatedRecord | undefined;
    for (const stage of stages) {
      for (const features of await Promise.all(stage.map(([z, x, y]) => this.tile(z, x, y)))) searched.push(...features);
      record = recordByFid(searched, fid);
      if (record?.atpPosition) return record;
    }
    return record;
  }

}
