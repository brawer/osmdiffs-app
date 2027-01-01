// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Everything the app knows about the format of edits.pmtiles, as
// described in https://github.com/brawer/osmdiffs/blob/main/docs/outputs/EDITS_TILES.md.
// The pipeline calls it a visualization aid whose shape may change
// without notice, so its layer and property names live here and in
// details.ts, which reads the points' details.
//
// In short: a layer `edits` with one point per suggested edit. At z0–12
// ("overview") a point has only `icon`, `class`, `action` and
// `importance`, and the coarsest zooms keep only the most important
// edits. At z13–14 ("detail") it also has the edit's `id`, and where its
// details are in details.zip (details.ts). Where AllThePlaces put the
// place 5 m or more away, a `part: "link"` line runs from there to the
// point.
//
// In releases from before osmdiffs#1341, a second layer, `context`, from z10 on,
// has the AllThePlaces features that led to no edit: `kind: "matched"` at
// the OpenStreetMap feature, and `kind: "unmatched"` at the AllThePlaces
// position. From z13 on, a point also has its `fid`, and where its details
// are. Newer releases have them only on the maps of one spider or Wikidata
// ID, in edits-by-key.zip (editsByKey.ts).
//
// The records that details.ts makes of an edit or place are here too.

import { VectorTile } from '@mapbox/vector-tile';
import type { Geometry, Position } from 'geojson';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';
import type { AddressLine } from './details.ts';
import type { OsmShape } from './osmShape.ts';

export const EDITS_LAYER = 'edits';
export const CONTEXT_LAYER = 'context';
// How many edits of each class there are in each cell of a 16 × 16 grid
// on every tile, from z0 to z12, for counting the edits in view where the
// overview leaves edits out. Each point has its zoom as `z` and a count
// for each class that the cell has edits of, `other` for those without a
// class. Not in archives from before osmdiffs#1156.
export const EDIT_COUNT_CELLS_LAYER = 'edit_count_cells';
export const SOURCE_LAYERS = [CONTEXT_LAYER, EDITS_LAYER] as const;

// The first zoom with every property; below it, the overview.
export const DETAIL_ZOOM = 13;
// The first zoom of the context layer.
export const CONTEXT_MIN_ZOOM = 10;

// The broad kinds of place that the dots are coloured by, as
// edits.pmtiles names them, most common first. An empty or unknown
// `class` is drawn as "other".
export const EDIT_CLASSES = [
  'shopping',
  'services',
  'food',
  'infrastructure',
  'health',
  'leisure',
  'lodging',
  'tree',
] as const;
export type EditClass = (typeof EDIT_CLASSES)[number];
export type ClassKey = EditClass | 'other';
export const CLASS_KEYS: readonly ClassKey[] = [...EDIT_CLASSES, 'other'];

export function classKey(value: unknown): ClassKey {
  return typeof value === 'string' && (EDIT_CLASSES as readonly string[]).includes(value)
    ? (value as EditClass)
    : 'other';
}

export type Properties = Record<string, string | number | boolean>;

// A decoded tile feature.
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

// The `icon` of an edit, a Maki or Temaki name such as `maki-cafe`, or
// undefined for none.
export function iconOf(props: Properties): string | undefined {
  const icon = props.icon;
  return typeof icon === 'string' && icon !== '' ? icon : undefined;
}

export type OsmType = 'node' | 'way' | 'relation';
const OSM_TYPES: readonly string[] = ['node', 'way', 'relation'];

// One entry of an edit's `changes`. `old: null` means that OpenStreetMap
// has no such tag, `new: null` that the edit removes it. For
// `reason: "needs_review"`, `new` equals `old`, and `atp` is AllThePlaces'
// value, for a person to judge.
export interface TagChange {
  key: string;
  old: string | null;
  new: string | null;
  reason: string;
  atp?: string;
  // Whether the pipeline pre-approves the change, so that it starts as
  // edited in the tag sheet (brawer/osmdiffs#1175); if missing, it does.
  approved?: boolean;
}

// A name to show for a spider: a string for readers of any language, or
// one for each of several languages, by BCP 47 tag.
export type SpiderName = string | Readonly<Record<string, string>>;

// One entry of an edit's `sources`: the AllThePlaces feature it rests on.
export interface EditSource {
  spider: string;
  // Only for spiders that have one, since brawer/osmdiffs#1336.
  spiderName?: SpiderName;
  // The source's row in conflated.parquet.
  fid?: number;
  // The date the spider ran, such as "2026-11-20".
  fetched?: string;
  relation?: string;
  atpRef?: string;
  sourceUrl?: string;
  rule?: string;
  distanceM?: number;
}

// One entry of an edit's `warnings`: what a reviewer should check. What
// the params mean depends on the code; both are listed in
// https://github.com/brawer/osmdiffs/blob/main/docs/outputs/CONFLATED_PARQUET.md#warnings.
export interface EditWarning {
  code: string;
  params: string[];
}

// How far east, in degrees of longitude, a position was moved, as a
// warning `position_corrected` with params such as
// ["google_camera", "0.0022116"] says; or likely is off, as
// `position_suspect` says of a place that was left where it is.
type ShiftCode = 'position_corrected' | 'position_suspect';

function shiftDeg({ code, params }: EditWarning, wanted: ShiftCode): number | undefined {
  if (code !== wanted) return undefined;
  const shift = Number.parseFloat(params[1] ?? '');
  return Number.isFinite(shift) ? shift : undefined;
}

export function correctedShiftDeg(warning: EditWarning): number | undefined {
  return shiftDeg(warning, 'position_corrected');
}

export function warnedShiftDeg(
  warnings: readonly EditWarning[],
  code: ShiftCode = 'position_corrected',
): number | undefined {
  return warnings.map((w) => shiftDeg(w, code)).find((shift) => shift !== undefined);
}

export interface OsmRef {
  type: OsmType;
  id: number;
}

// The country a place is in, as the pipeline found it from
// OpenStreetMap's borders.
export interface PlaceCountry {
  // ISO 3166-1, such as "CH".
  code: string;
  // Within about 200 m of a border, or in a disputed area.
  nearBorder: boolean;
}

// How OpenStreetMap tags the state or province a place is in, as the
// pipeline knows it for some countries: `addr:state=CA` in the United
// States, but `addr:province=東京都` in Japan.
export interface StateTag {
  key: string;
  value: string;
  // Whether addresses in OpenStreetMap usually have the tag.
  expected: boolean;
}

// A city or neighbourhood that a place is in, as the pipeline found it.
export interface AddressUnit {
  // By BCP 47 language tag; `und` where OpenStreetMap doesn't say which
  // language its name is in.
  names: Record<string, string>;
  // How OpenStreetMap's addresses there tag it, where the pipeline has
  // learned it, such as `addr:suburb` for a neighbourhood in Brazil.
  tag?: { key: string; value?: string };
  // Such as `Q72`.
  wikidata?: string;
}

// What the pipeline found for a place's address from its location alone.
export interface AddressContext {
  // With whether addresses in OpenStreetMap usually have its tag. Older
  // releases have no names.
  state?: AddressUnit & { expected: boolean };
  city?: AddressUnit;
  // Only in countries whose addresses name one.
  neighbourhood?: AddressUnit;
  postcode?: string;
  // Where OpenStreetMap records claims by several countries, one for each
  // (osmdiffs-app#189). The place then has no country and state.
  claims?: AddressClaim[];
}

// A country's claim to where a place is, from the `claimed_by` tag of
// boundaries in OpenStreetMap.
export interface AddressClaim {
  // ISO 3166-1, such as "UY".
  country: string;
  // What the state would be under this claim.
  state?: AddressUnit;
  // The boundaries that the country claims.
  boundaries: OsmRef[];
}

// Why a place led to no edit: a code such as "twin", and for
// "similar_nearby", the elements that look like the same place, nearest
// first, with the names of those that have a row nearby in details.zip.
export interface NoEdit {
  code: string;
  similar: (OsmRef & { name?: string })[];
}

// What the panel shows of a place besides the edit, as of the pipeline's
// run.
export interface PlaceDetail {
  // All tags of the AllThePlaces place; for an edit, of its first source
  // that is the same place. Undefined if there is none.
  atpTags?: Record<string, string>;
  // The element's tags, for a modify or a matched place.
  osmTags?: Record<string, string>;
  // The shape of the element, or of the place it lies inside. Missing for
  // nodes, and for the few shapes that are too large.
  shape?: OsmShape;
  addressLine?: AddressLine;
  // AllThePlaces' address as the pipeline understood it, in `addr:*` tags
  // with the street spelled as in OpenStreetMap. Undefined if it didn't.
  parsedAddress?: Record<string, string>;
  country?: PlaceCountry;
  stateTag?: StateTag;
  addressContext?: AddressContext;
  // For a place that led to no edit: as EditRecord's; and how far east it
  // likely is, for one that OpenStreetMap lacks.
  positionShiftDeg?: number;
  likelyShiftDeg?: number;
  // Missing in releases from before brawer/osmdiffs#1340.
  noEdit?: NoEdit;
  // Whether it has been looked up where AllThePlaces put the place, so
  // that a missing `atpPosition` means right here.
  linkKnown: boolean;
}

// One suggested edit, from its point and details.zip.
export interface EditRecord {
  id: string;
  action: string;
  class: ClassKey;
  icon?: string;
  importance: number;
  // Where the edit is drawn, as [lng, lat].
  position: Position;
  // Where AllThePlaces put the place, if 5 m or more from `position`.
  atpPosition?: Position;
  // If its one source looks copied from a Google Maps URL and matched
  // better moved east (brawer/osmdiffs#973): how far, in degrees of
  // longitude. Subtract it from atpPosition to get the position that
  // AllThePlaces gave. Not set for an edit of several sources, whose
  // atpPosition isn't that of any one of them.
  positionShiftDeg?: number;
  // For a modify: the element, and its version the edit was made for.
  osm?: OsmRef & { version?: number };
  changes: TagChange[];
  warnings: EditWarning[];
  sources: EditSource[];
  // For a create inside another place: that place.
  host?: OsmRef & { name?: string };
  detail: PlaceDetail;
}

// An element as a warning's params name it, such as "way/123".
export function parseOsmRef(value: string): OsmRef | undefined {
  const [, type, id] = /^([a-z]+)\/([1-9][0-9]*)$/.exec(value) ?? [];
  return type !== undefined && OSM_TYPES.includes(type) ? { type: type as OsmType, id: Number(id) } : undefined;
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

// The 3×3 block of tiles at `zoom` around a position, wrapping around
// the antimeridian.
export function tileBlock(lng: number, lat: number, zoom: number): [number, number, number][] {
  const n = 2 ** zoom;
  const [cx, cy] = tileFor(lng, lat, zoom);
  const tiles: [number, number, number][] = [];
  for (let dy = -1; dy <= 1; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= n) continue;
    for (let dx = -1; dx <= 1; dx++) tiles.push([zoom, (((cx + dx) % n) + n) % n, y]);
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

// What a clicked overview point says about its edit, to tell it from
// its neighbours in the detail tiles.
export interface OverviewHint {
  action?: string | undefined;
  class?: string | undefined;
  icon?: string | undefined;
  // On a map filtered to one spider, an edit with it among its sources.
  spider?: string | undefined;
}

// A place from AllThePlaces that led to no edit, from its point in the
// `context` layer and details.zip.
export interface ContextRecord {
  // The row in conflated.parquet.
  fid?: number;
  // "matched": OpenStreetMap has it, and nothing changes; "unmatched":
  // OpenStreetMap lacks it, and it became no create.
  kind: string;
  class: ClassKey;
  icon?: string;
  // Where the point is: at the OpenStreetMap feature for a matched place,
  // at AllThePlaces' position otherwise.
  position: Position;
  spider?: string;
  // As EditSource's.
  spiderName?: SpiderName;
  fetched?: string;
  relation?: string;
  rule?: string;
  distanceM?: number;
  osm?: OsmRef & { version?: number };
  host?: OsmRef & { name?: string };
  name?: string;
  brand?: string;
  detail: PlaceDetail;
  // Where AllThePlaces put the place, if 5 m or more from `position`.
  atpPosition?: Position;
}

// What a clicked context point says about itself, to find it again.
export interface ContextHint {
  kind?: string | undefined;
  class?: string | undefined;
  spider?: string | undefined;
  // The row in conflated.parquet, from a spider's file in
  // edits-by-key.zip.
  fid?: number | undefined;
}

// The edit of an OpenStreetMap element, or else its matched place that
// led to no edit. For an old link
// of the matches map, which selected places by their element
// (osmdiffs-app#61). A place inside the element, which has it as its
// host, doesn't count: many can share one.
export type OsmMatch = { kind: 'edit'; record: EditRecord } | { kind: 'context'; record: ContextRecord };

// How far, in meters, a click on an overview point may be from its edit:
// below z13, the overview snaps points to a coarse grid.
export const NEAREST_LIMIT_METERS = 2000;

// One opened edits.pmtiles archive, shared by the map's `pmtiles://`
// source and the lookups of details.ts; or the archive of one key of
// edits-by-key.zip, to search it.
export class EditsTiles {
  readonly archive: PMTiles;
  private readonly decoded = new Map<string, Promise<TileFeature[]>>();

  constructor(archive: string | PMTiles) {
    this.archive = typeof archive === 'string' ? new PMTiles(archive) : archive;
  }

  get sourceUrl(): string {
    return `pmtiles://${this.archive.source.getKey()}`;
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
      if (this.decoded.size > 36) this.decoded.delete(this.decoded.keys().next().value!);
    }
    return tile;
  }

  // The features of the deepest tiles around `near`, the one under it
  // first, until `find` finds something.
  async search<T>(
    near: Position,
    find: (features: TileFeature[]) => T | undefined | Promise<T | undefined>,
  ): Promise<T | undefined> {
    const [lng, lat] = near as [number, number];
    const { maxZoom } = await this.archive.getHeader();
    const center = [maxZoom, ...tileFor(lng, lat, maxZoom)].join('/');
    const block = tileBlock(lng, lat, maxZoom);
    const stages = [block.filter((t) => t.join('/') === center), block.filter((t) => t.join('/') !== center)];
    const searched: TileFeature[] = [];
    for (const stage of stages) {
      for (const features of await Promise.all(stage.map(([z, x, y]) => this.tile(z, x, y)))) searched.push(...features);
      const found = await find(searched);
      if (found !== undefined) return found;
    }
    return undefined;
  }
}
