// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Everything the app knows about the format of edits.pmtiles, as
// described in https://github.com/brawer/osmdiffs/blob/main/docs/outputs/EDITS_TILES.md.
// Like conflated.pmtiles, the pipeline calls it a visualization aid whose
// shape may change without notice, so its layer and property names live
// here: a format change should touch this file and no other.
//
// In short: a layer `edits` with one point per suggested edit. At z0–12
// ("overview") a point has only `icon`, `class`, `action` and
// `importance`, and the coarsest zooms keep only the most important
// edits. At z13–14 ("detail") it also has the edit's `id`, and where its
// details are in details.zip (details.ts). Releases from before
// details.zip have them here instead: `changes`, `sources` and, for a
// modify, `osm:type`/`osm:id`/`osm:version`. Where AllThePlaces put the place 5 m or more away, a
// `part: "link"` line runs from there to the point.
//
// In releases up to 2026-12-23, a second layer, `context`, from z10 on,
// has the AllThePlaces features that led to no edit: `kind: "matched"` at
// the OpenStreetMap feature, and `kind: "unmatched"` at the AllThePlaces
// position. Newer ones have them only on the maps of one spider, in
// edits-by-key.zip (editsByKey.ts).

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
  // edited in the tag sheet (brawer/osmdiffs#1175). Missing in older
  // files, where every change counts as approved.
  approved?: boolean;
}

// A name to show for a spider: a string for readers of any language, or
// one for each of several languages, by BCP 47 tag.
export type SpiderName = string | Readonly<Record<string, string>>;

// One entry of an edit's `sources`: the AllThePlaces feature it rests on.
export interface EditSource {
  spider: string;
  // Only from details.zip, since brawer/osmdiffs#1336, and only for
  // spiders that have one.
  spiderName?: SpiderName;
  // The source's row in conflated.parquet, under which conflated.pmtiles
  // has all of its AllThePlaces tags (brawer/osmdiffs#1138). Missing in
  // files from before that.
  fid?: number;
  // The date the spider ran, such as "2026-11-20".
  fetched?: string;
  relation?: string;
  atpRef?: string;
  sourceUrl?: string;
  rule?: string;
  distanceM?: number;
  // As EditRecord's, but for this source; only in files that still have
  // it next to the warning `position_corrected`, or from before that.
  positionShiftDeg?: number;
}

// One entry of an edit's `warnings`: what a reviewer should check. What
// the params mean depends on the code; both are listed in
// https://github.com/brawer/osmdiffs/blob/main/docs/outputs/CONFLATED_PARQUET.md#warnings.
export interface EditWarning {
  code: string;
  params: string[];
}

// The `position` of a source that matched at a corrected position, with
// `position_shift_deg` saying how far east that is. The warning
// `position_corrected` says the same, and will replace the two
// (brawer/osmdiffs#1323).
const GOOGLE_CAMERA_COORDS = 'google_camera_coords';

// The `position_shift_deg` of an edit's source, or of an AllThePlaces
// point of conflated.pmtiles, if its position was corrected.
export function legacyShiftDeg(props: Record<string, unknown>): number | undefined {
  return props.position === GOOGLE_CAMERA_COORDS && typeof props.position_shift_deg === 'number'
    ? props.position_shift_deg
    : undefined;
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

// What only details.zip has about a place, as of the pipeline's run.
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
  // For a place that led to no edit: as EditRecord's; and how far east it
  // likely is, for one that OpenStreetMap lacks.
  positionShiftDeg?: number;
  likelyShiftDeg?: number;
  // Whether it has been looked up where AllThePlaces put the place, so
  // that a missing `atpPosition` means right here.
  linkKnown: boolean;
}

// One suggested edit, from details.zip, or else its detail feature
// (z13–14).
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
  // What to call the place after the edit, such as its name or brand, so
  // the panel needs no OpenStreetMap fetch for its title. Not in tiles
  // before brawer/osmdiffs#1148.
  name?: string;
  // Only from details.zip.
  detail?: PlaceDetail;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function list(value: unknown): string[] {
  return typeof value === 'string' && value !== '' ? value.split(';') : [];
}

function parseJsonArray(value: unknown): Record<string, unknown>[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((e): e is Record<string, unknown> => typeof e === 'object' && e !== null) : [];
  } catch {
    return [];
  }
}

function nullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function parseChanges(value: unknown): TagChange[] {
  return parseJsonArray(value).flatMap((c) => {
    if (typeof c.key !== 'string') return [];
    const change: TagChange = {
      key: c.key,
      old: nullableString(c.old),
      new: nullableString(c.new),
      reason: typeof c.reason === 'string' ? c.reason : '',
    };
    if (typeof c.atp === 'string') change.atp = c.atp;
    if (typeof c.approved === 'boolean') change.approved = c.approved;
    return [change];
  });
}

export function parseSources(value: unknown): EditSource[] {
  return parseJsonArray(value).flatMap((s) => {
    if (typeof s.spider !== 'string') return [];
    const source: EditSource = { spider: s.spider };
    if (typeof s.fid === 'number') source.fid = s.fid;
    if (typeof s.fetched === 'string') source.fetched = s.fetched;
    if (typeof s.relation === 'string') source.relation = s.relation;
    if (typeof s.atp_ref === 'string') source.atpRef = s.atp_ref;
    if (typeof s.source_url === 'string') source.sourceUrl = s.source_url;
    if (typeof s.rule === 'string') source.rule = s.rule;
    if (typeof s.distance_m === 'number') source.distanceM = s.distance_m;
    const shift = legacyShiftDeg(s);
    if (shift !== undefined) source.positionShiftDeg = shift;
    return [source];
  });
}

// Files from before brawer/osmdiffs#1302 have a `;`-joined list with the
// params after a colon, such as "sources_disagree:email;replaces_email",
// instead of JSON.
export function parseWarnings(value: unknown): EditWarning[] {
  if (typeof value === 'string' && !value.trimStart().startsWith('[')) {
    return list(value).flatMap((w) => {
      const colon = w.indexOf(':');
      const code = colon < 0 ? w : w.slice(0, colon);
      const params = colon < 0 ? [] : w.slice(colon + 1).split(',').filter(Boolean);
      return code ? [{ code, params }] : [];
    });
  }
  return parseJsonArray(value).flatMap(({ code, params }) => {
    if (typeof code !== 'string' || code === '') return [];
    return [{ code, params: Array.isArray(params) ? params.filter((p): p is string => typeof p === 'string') : [] }];
  });
}

// An element as a warning's params name it, such as "way/123".
export function parseOsmRef(value: string): OsmRef | undefined {
  const [, type, id] = /^([a-z]+)\/([1-9][0-9]*)$/.exec(value) ?? [];
  return osmRef(type, Number(id));
}

function osmRef(type: unknown, id: unknown): OsmRef | undefined {
  if (typeof type !== 'string' || !OSM_TYPES.includes(type) || typeof id !== 'number') return undefined;
  return { type: type as OsmType, id };
}

// An edit from its detail point's properties and position.
export function parseEdit(props: Properties, position: Position): EditRecord | undefined {
  const id = str(props.id);
  if (!id || props.part !== undefined) return undefined;
  const record: EditRecord = {
    id,
    action: String(props.action ?? ''),
    class: classKey(props.class),
    importance: typeof props.importance === 'number' ? props.importance : 0,
    position,
    changes: parseChanges(props.changes),
    warnings: parseWarnings(props.warnings),
    sources: parseSources(props.sources),
  };
  const same = record.sources.filter((s) => s.relation !== 'located_in');
  if (same.length === 1) {
    const shift = warnedShiftDeg(record.warnings) ?? same[0]!.positionShiftDeg;
    if (shift !== undefined) record.positionShiftDeg = shift;
  }
  const icon = iconOf(props);
  if (icon) record.icon = icon;
  const name = str(props.name);
  if (name) record.name = name;
  const osm = osmRef(props['osm:type'], props['osm:id']);
  if (osm) {
    record.osm = osm;
    if (typeof props['osm:version'] === 'number') record.osm.version = props['osm:version'];
  }
  const host = osmRef(props['host:type'], props['host:id']);
  if (host) {
    record.host = host;
    const name = str(props['host:name']);
    if (name) record.host.name = name;
  }
  return record;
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

function matchesHint(props: Properties, hint: OverviewHint | undefined): boolean {
  if (!hint) return true;
  return (
    (hint.action === undefined || props.action === hint.action) &&
    (hint.class === undefined || props.class === hint.class) &&
    (hint.icon === undefined || props.icon === hint.icon) &&
    (hint.spider === undefined || parseSources(props.sources).some((s) => s.spider === hint.spider))
  );
}

// Finds an edit among the features of the detail tiles: by `id`, or else
// the point nearest to `near` that agrees with the hint. Also picks up its
// link line, whose far end is where AllThePlaces put the place.
export function findEdit(
  features: TileFeature[],
  near: Position,
  { id, hint }: { id?: string; hint?: OverviewHint } = {},
): EditRecord | undefined {
  let best: { feature: TileFeature; position: Position; distance: number } | undefined;
  for (const f of features) {
    const p = f.properties;
    if (f.layer !== EDITS_LAYER || p.part !== undefined || typeof p.id !== 'string') continue;
    if (id !== undefined ? p.id !== id : !matchesHint(p, hint)) continue;
    const geometry = f.geometry();
    if (geometry.type !== 'Point') continue;
    const distance = distanceMeters(near, geometry.coordinates);
    if (!best || distance < best.distance) best = { feature: f, position: geometry.coordinates, distance };
  }
  if (!best) return undefined;
  const record = parseEdit(best.feature.properties, best.position);
  if (!record) return undefined;
  const link = features.find((f) => f.layer === EDITS_LAYER && f.properties.part === 'link' && f.properties.id === record.id);
  if (link) {
    const g = link.geometry();
    if (g.type === 'LineString' && g.coordinates.length >= 2) {
      // The line runs from AllThePlaces' position to the point.
      const [first, last] = [g.coordinates[0]!, g.coordinates.at(-1)!];
      record.atpPosition = distanceMeters(first, best.position) > distanceMeters(last, best.position) ? first : last;
    }
  }
  return record;
}

// A place from AllThePlaces that led to no edit, from the detail of the
// `context` layer.
export interface ContextRecord {
  // The row in conflated.parquet, as in conflated.pmtiles.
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
  // Only from details.zip; without it, conflated.pmtiles has more.
  detail?: PlaceDetail;
  // Where AllThePlaces put the place, if 5 m or more from `position`.
  atpPosition?: Position;
}

export function parseContext(props: Properties, position: Position): ContextRecord {
  const record: ContextRecord = {
    kind: String(props.kind ?? ''),
    class: classKey(props.class),
    position,
  };
  if (typeof props.fid === 'number') record.fid = props.fid;
  const icon = iconOf(props);
  if (icon) record.icon = icon;
  for (const [key, prop] of [
    ['spider', 'spider'],
    ['fetched', 'fetched'],
    ['relation', 'relation'],
    ['rule', 'rule'],
    ['name', 'atp:name'],
    ['brand', 'atp:brand'],
  ] as const) {
    const value = str(props[prop]);
    if (value) record[key] = value;
  }
  if (typeof props.distance_m === 'number') record.distanceM = props.distance_m;
  const osm = osmRef(props['osm:type'], props['osm:id']);
  if (osm) {
    record.osm = osm;
    if (typeof props['osm:version'] === 'number') record.osm.version = props['osm:version'];
  }
  const host = osmRef(props['host:type'], props['host:id']);
  if (host) {
    record.host = host;
    const name = str(props['host:name']);
    if (name) record.host.name = name;
  }
  return record;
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

// The context point nearest to `near` that agrees with the hint.
export function findContext(features: TileFeature[], near: Position, hint: ContextHint = {}): ContextRecord | undefined {
  let best: { props: Properties; position: Position; distance: number } | undefined;
  for (const f of features) {
    const p = f.properties;
    if (f.layer !== CONTEXT_LAYER || typeof p.fid !== 'number') continue;
    if (hint.kind !== undefined && p.kind !== hint.kind) continue;
    if (hint.class !== undefined && p.class !== hint.class) continue;
    if (hint.spider !== undefined && p.spider !== hint.spider) continue;
    if (hint.fid !== undefined && p.fid !== hint.fid) continue;
    const geometry = f.geometry();
    if (geometry.type !== 'Point') continue;
    const distance = distanceMeters(near, geometry.coordinates);
    if (!best || distance < best.distance) best = { props: p, position: geometry.coordinates, distance };
  }
  return best && parseContext(best.props, best.position);
}

// The edit of an OpenStreetMap element, or else its matched place that
// led to no edit, among the features of the detail tiles. For an old link
// of the matches map, which selected places by their element
// (osmdiffs-app#61). A place inside the element, which has it as its
// host, doesn't count: many can share one.
export type OsmMatch = { kind: 'edit'; record: EditRecord } | { kind: 'context'; record: ContextRecord };

export function findByOsm(features: TileFeature[], ref: OsmRef): OsmMatch | undefined {
  let context: ContextRecord | undefined;
  for (const f of features) {
    const p = f.properties;
    if (p.part !== undefined || p['osm:type'] !== ref.type || p['osm:id'] !== ref.id) continue;
    const geometry = f.geometry();
    if (geometry.type !== 'Point') continue;
    if (f.layer === EDITS_LAYER && typeof p.id === 'string') {
      const record = findEdit(features, geometry.coordinates, { id: p.id });
      if (record) return { kind: 'edit', record };
    } else if (f.layer === CONTEXT_LAYER && !context && typeof p.fid === 'number') {
      context = parseContext(p, geometry.coordinates);
    }
  }
  return context && { kind: 'context', record: context };
}

// How far, in meters, a click on an overview point may be from its edit:
// below z13, the overview snaps points to a coarse grid.
export const NEAREST_LIMIT_METERS = 2000;

// How the app finds the edits and places it shows: from the tiles
// (EditsTiles), or from details.zip (DetailsLookup).
export interface PlaceLookup {
  // An edit by its id, or else the nearest that agrees with the hint;
  // undefined if there is none, as for a link from an older week.
  lookup(near: Position, options?: { id?: string; hint?: OverviewHint }): Promise<EditRecord | undefined>;
  // The nearest place that led to no edit and agrees with the hint.
  lookupContext(near: Position, hint?: ContextHint): Promise<ContextRecord | undefined>;
  // The edit, or else the matched place, of an OpenStreetMap element.
  lookupOsm(near: Position, ref: OsmRef): Promise<OsmMatch | undefined>;
  // Completes a record with where AllThePlaces put the place, if that
  // takes another request; undefined if there is nothing to add.
  addLink?<T extends EditRecord | ContextRecord>(record: T): Promise<T | undefined>;
}

// One opened edits.pmtiles archive, shared by the map's `pmtiles://`
// source and the lookups of a clicked edit; or the archive of one key of
// edits-by-key.zip, to search it.
export class EditsTiles implements PlaceLookup {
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

  // Looks up the edit, or else the matched place, of an OpenStreetMap
  // element in the deepest tiles around `near`.
  lookupOsm(near: Position, ref: OsmRef): Promise<OsmMatch | undefined> {
    return this.search(near, (features) => findByOsm(features, ref));
  }

  // Looks up the place from AllThePlaces nearest to `near` that led to
  // no edit, and that agrees with the hint.
  lookupContext(near: Position, hint: ContextHint = {}): Promise<ContextRecord | undefined> {
    return this.search(near, (features) => {
      const found = findContext(features, near, hint);
      return found && distanceMeters(near, found.position) <= NEAREST_LIMIT_METERS ? found : undefined;
    });
  }

  // Looks an edit up in the deepest tiles around `near`: first the one
  // tile under it, then the 3×3 block, for a point near a tile's edge or
  // a click on a coarse overview dot. Returns undefined if no edit is
  // found, as for a link from an older week.
  lookup(near: Position, options: { id?: string; hint?: OverviewHint } = {}): Promise<EditRecord | undefined> {
    return this.search(near, (features) => {
      const found = findEdit(features, near, options);
      return found && (options.id !== undefined || distanceMeters(near, found.position) <= NEAREST_LIMIT_METERS)
        ? found
        : undefined;
    });
  }
}
