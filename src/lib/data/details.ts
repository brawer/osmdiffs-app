// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Everything the app knows about the format of details.zip
// (osmdiffs-app#157), as described in
// https://github.com/brawer/osmdiffs/blob/main/docs/outputs/DETAILS.md:
// what the panel shows after a click on a place, as one JSON object per
// row of conflated.parquet, in deflated blocks of about 32 neighbouring
// rows. The points of edits.pmtiles, from z13 on, and the features of a
// GeoJSON key of edits-by-key.zip say where their block is, so a click
// takes one range request, and a click on a neighbour often none.

import type { Geometry, Position } from 'geojson';
import { inflate, range } from './editsByKey.ts';
import {
  classKey,
  CONTEXT_LAYER,
  distanceMeters,
  EDITS_LAYER,
  iconOf,
  NEAREST_LIMIT_METERS,
  parseOsmRef,
  warnedShiftDeg,
  type AddressContext,
  type AddressUnit,
  type ClassKey,
  type ContextHint,
  type ContextRecord,
  type EditRecord,
  type EditSource,
  type EditsTiles,
  type EditWarning,
  type NoEdit,
  type OsmMatch,
  type PlaceCountry,
  type StateTag,
  type OsmRef,
  type OsmType,
  type OverviewHint,
  type PlaceDetail,
  type Properties,
  type SpiderName,
  type TagChange,
  type TileFeature,
} from './editsTiles.ts';
import { shapeOf } from './osmShape.ts';

type Tags = Record<string, string>;

// The one-line address that AllThePlaces gave. `unparsed` says which
// parts of it the pipeline didn't understand; see addressRuns().
export interface AddressLine {
  text: string;
  unparsed: number[];
}

interface UnitOfRow {
  names?: Record<string, string>;
  osm_tag?: { key: string; value?: string };
  wikidata_id?: string;
}

// One line of a block. Fields the app doesn't use are left out here.
export interface DetailRow {
  fid: number;
  match: { relation: string; rule?: string; distance_m?: number };
  atp?: {
    spider: string;
    spider_name?: SpiderName;
    fetched?: string;
    tags: Tags;
    address_line?: AddressLine;
    // For a match that led to no edit, where AllThePlaces put the place,
    // if 5 m or more away. Older releases have this in the `context`
    // layer of edits.pmtiles instead.
    position?: [number, number];
  };
  // For `located_in`, the place it is inside.
  osm?: { type: OsmType; id: number; version: number; tags: Tags; shape?: Geometry };
  address?: {
    // The `addr:*` tags that the pipeline split from AllThePlaces' address.
    // Missing in older releases.
    tags?: Tags;
    context?: {
      country?: { code: string; near_border: boolean };
      state?: { names?: Record<string, string>; osm_tag?: StateTag; wikidata_id?: string };
      city?: UnitOfRow;
      neighbourhood?: UnitOfRow;
      postcode?: { osm_tag?: { value?: string } };
      claims?: { country: { code: string }; state?: UnitOfRow; boundaries?: string[] }[];
    };
  };
  warnings?: EditWarning[];
  // On the row of the edit's first source; `sources` are the fids of all
  // of them, which are in the same block.
  edit?: {
    id: string;
    action: string;
    sources: number[];
    proposed: { key: string; value: string | null; approved: boolean; reason: string }[];
    warnings?: EditWarning[];
  };
  // On a row that led to no edit, why, in the shape of a warning.
  no_edit?: { code: string; params?: string[] };
}

// Reads a block. A JSON string may hold other Unicode line breaks, such
// as U+2028, so only "\n" ends a line.
export function parseBlock(text: string): DetailRow[] {
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as DetailRow);
}

// What a point of the map says about its place: which record is its own,
// and what only the map has.
export interface DetailPoint {
  layer: 'edits' | 'context';
  // An edit's id, or a context point's fid.
  id?: string;
  fid?: number;
  // Where its block is in details.zip.
  offset: number;
  length: number;
  position: Position;
  class: ClassKey;
  icon?: string;
  importance: number;
  // For a context point: "matched" or "unmatched".
  kind: string;
  // Where AllThePlaces put the place, if 5 m or more away: the far end of
  // its link line in the tiles. For a place that led to no edit, newer
  // releases have it in details.zip.
  atpPosition?: Position;
  // Whether that has been looked for.
  linkKnown: boolean;
}

// The point of a map feature, or undefined for one without a block, such
// as a point of the overview.
export function detailPoint(
  layer: DetailPoint['layer'],
  props: Properties,
  position: Position,
): DetailPoint | undefined {
  const { id, fid, detail_offset: offset, detail_length: length } = props;
  if (props.part !== undefined || typeof offset !== 'number' || typeof length !== 'number') return undefined;
  if (layer === 'edits' ? typeof id !== 'string' : typeof fid !== 'number') return undefined;
  const point: DetailPoint = {
    layer,
    offset,
    length,
    position,
    class: classKey(props.class),
    importance: typeof props.importance === 'number' ? props.importance : 0,
    kind: String(props.kind ?? ''),
    linkKnown: false,
  };
  if (layer === 'edits') point.id = id as string;
  else point.fid = fid as number;
  const icon = iconOf(props);
  if (icon) point.icon = icon;
  // The context points of edits-by-key.zip have an icon since the release
  // that says in details.zip where AllThePlaces put them; there is no link
  // line to look for then.
  if (layer === 'context' && props.icon !== undefined) point.linkKnown = true;
  return point;
}

// Where AllThePlaces put a place, from its link lines: the end farthest
// from the point. A tile cuts lines off at its edge, so with several
// tiles, one has more of the line than another.
export function linkEnd(position: Position, lines: readonly Geometry[]): Position | undefined {
  let far: Position | undefined;
  for (const line of lines) {
    if (line.type !== 'LineString') continue;
    for (const end of line.coordinates) {
      if (!far || distanceMeters(position, end) > distanceMeters(position, far)) far = end;
    }
  }
  return far;
}

function withLink(point: DetailPoint, atpPosition: Position | undefined): DetailPoint {
  return { ...point, linkKnown: true, ...(atpPosition && { atpPosition }) };
}

// The point's record in its block.
export function findRow(rows: readonly DetailRow[], point: Pick<DetailPoint, 'id' | 'fid'>): DetailRow | undefined {
  return rows.find((r) => (point.id === undefined ? r.fid === point.fid : r.edit?.id === point.id));
}

// The warnings of the rows that go with their edit, as in edits.parquet:
// those about the position always, and those about the street only if the
// edit changes it. Others, such as `unit_guessed`, are about the row alone.
const POSITION_WARNINGS = new Set(['position_corrected', 'datum_converted']);
const STREET_WARNINGS = new Set(['direction_differs', 'side_conflict', 'side_nearby']);
const STREET_KEYS = /^(addr|object):(street|housenumber)$/;

function editWarnings(edit: NonNullable<DetailRow['edit']>, sources: readonly DetailRow[]): EditWarning[] {
  const street = edit.proposed.some((c) => STREET_KEYS.test(c.key));
  const ofRows = sources
    .flatMap((r) => r.warnings ?? [])
    .filter((w) => POSITION_WARNINGS.has(w.code) || (street && STREET_WARNINGS.has(w.code)));
  const seen = new Set<string>();
  return [...(edit.warnings ?? []), ...ofRows].filter((w) => {
    const key = JSON.stringify([w.code, w.params]);
    return !seen.has(key) && seen.add(key);
  });
}

function sourceOf(row: DetailRow): EditSource[] {
  if (!row.atp) return [];
  const { spider, spider_name: spiderName, fetched, tags } = row.atp;
  const source: EditSource = { spider, fid: row.fid, relation: row.match.relation };
  if (spiderName) source.spiderName = spiderName;
  if (fetched) source.fetched = fetched;
  if (tags.ref) source.atpRef = tags.ref;
  const url = tags.website ?? tags['contact:website'];
  if (url) source.sourceUrl = url;
  if (row.match.rule) source.rule = row.match.rule;
  if (row.match.distance_m !== undefined) source.distanceM = row.match.distance_m;
  return [source];
}

function hostOf(row: DetailRow): (OsmRef & { name?: string }) | undefined {
  if (!row.osm || row.match.relation !== 'located_in') return undefined;
  const { type, id, tags } = row.osm;
  return { type, id, ...(tags.name && { name: tags.name }) };
}

function countryOfRow(row: DetailRow): PlaceCountry | undefined {
  const country = row.address?.context?.country;
  return country && { code: country.code, nearBorder: country.near_border };
}

// The `addr:*` tags of the parsed address, or undefined without any.
function parsedAddressOfRow(row: DetailRow): Tags | undefined {
  const tags = Object.entries(row.address?.tags ?? {}).filter(([key]) => key.startsWith('addr:'));
  return tags.length > 0 ? Object.fromEntries(tags) : undefined;
}

// The state's tag, only with the fields the app uses.
function stateTagOfRow(row: DetailRow): StateTag | undefined {
  const tag = row.address?.context?.state?.osm_tag;
  return tag && { key: tag.key, value: tag.value, expected: tag.expected };
}

function unitOf(unit: UnitOfRow): AddressUnit {
  const tag = unit.osm_tag;
  return {
    names: unit.names ?? {},
    ...(tag && { tag: { key: tag.key, ...(tag.value !== undefined && { value: tag.value }) } }),
    ...(unit.wikidata_id !== undefined && { wikidata: unit.wikidata_id }),
  };
}

// The state, city, neighbourhood, postcode and claims, or undefined without
// any of them.
function addressContextOfRow(row: DetailRow): AddressContext | undefined {
  const { state, city, neighbourhood, postcode, claims } = row.address?.context ?? {};
  const context: AddressContext = {};
  if (state?.names || state?.osm_tag || state?.wikidata_id) context.state = { ...unitOf(state), expected: state.osm_tag?.expected ?? false };
  if (city) context.city = unitOf(city);
  if (neighbourhood) context.neighbourhood = unitOf(neighbourhood);
  if (postcode?.osm_tag?.value !== undefined) context.postcode = postcode.osm_tag.value;
  if (claims?.length) {
    context.claims = claims.map(({ country, state, boundaries = [] }) => ({
      country: country.code,
      ...(state && { state: unitOf(state) }),
      boundaries: boundaries.flatMap((b) => parseOsmRef(b) ?? []),
    }));
  }
  return Object.keys(context).length > 0 ? context : undefined;
}

// An edit from its point and its block; undefined if the block doesn't
// have it.
export function editRecord(point: DetailPoint, rows: readonly DetailRow[]): EditRecord | undefined {
  const row = findRow(rows, point);
  const edit = row?.edit;
  if (!row || !edit) return undefined;
  const sources = edit.sources.flatMap((fid) => rows.find((r) => r.fid === fid) ?? []);
  const same = sources.filter((r) => r.match.relation !== 'located_in');
  const create = edit.action === 'create';
  // For a new place, `osm` is where it goes into.
  const osmTags = create ? {} : (row.osm?.tags ?? {});
  const changes = edit.proposed.map(({ key, value, approved, reason }): TagChange => {
    const change: TagChange = { key, old: osmTags[key] ?? null, new: value, reason, approved };
    if (reason === 'needs_review') {
      const atp = [...same, ...sources].find((r) => r.atp?.tags[key] !== undefined)?.atp?.tags[key];
      if (atp !== undefined) change.atp = atp;
    }
    return change;
  });
  const detail: PlaceDetail = { osmTags, linkKnown: point.linkKnown };
  const record: EditRecord = {
    id: edit.id,
    action: edit.action,
    class: point.class,
    importance: point.importance,
    position: point.position,
    changes,
    warnings: editWarnings(edit, sources),
    sources: sources.flatMap(sourceOf),
    detail,
  };
  if (point.icon) record.icon = point.icon;
  if (point.atpPosition) record.atpPosition = point.atpPosition;
  if (same.length === 1) {
    const shift = warnedShiftDeg(record.warnings);
    if (shift !== undefined) record.positionShiftDeg = shift;
  }
  if (!create && row.osm) record.osm = { type: row.osm.type, id: row.osm.id, version: row.osm.version };
  const host = create ? hostOf(row) : undefined;
  if (host) record.host = host;
  if (row.osm?.shape) detail.shape = shapeOf(row.osm.shape);
  const placeRow = same[0] ?? (create ? row : undefined);
  const country = placeRow && countryOfRow(placeRow);
  if (country) detail.country = country;
  const stateTag = placeRow && stateTagOfRow(placeRow);
  if (stateTag) detail.stateTag = stateTag;
  const addressContext = placeRow && addressContextOfRow(placeRow);
  if (addressContext) detail.addressContext = addressContext;
  const place = placeRow?.atp;
  if (place) {
    detail.atpTags = place.tags;
    if (place.address_line) detail.addressLine = place.address_line;
    const parsed = parsedAddressOfRow(placeRow);
    if (parsed) detail.parsedAddress = parsed;
  }
  return record;
}

// Why a row led to no edit. The block often has the row of a similar
// element too, since that is nearby, and with it the element's name.
function noEditOf({ no_edit: why }: DetailRow, rows: readonly DetailRow[]): NoEdit | undefined {
  if (!why) return undefined;
  const refs = why.code === 'similar_nearby' ? new Set(why.params) : [];
  const similar = [...refs].flatMap((param) => {
    const ref = parseOsmRef(param);
    if (!ref) return [];
    const name = rows.find((r) => r.osm?.type === ref.type && r.osm.id === ref.id)?.osm?.tags.name;
    return [{ ...ref, ...(name && { name }) }];
  });
  return { code: why.code, similar };
}

// A place that led to no edit, from its point and its block.
export function contextRecord(point: DetailPoint, rows: readonly DetailRow[]): ContextRecord | undefined {
  const row = findRow(rows, point);
  if (!row?.atp) return undefined;
  const { atp, match, osm } = row;
  const detail: PlaceDetail = { atpTags: atp.tags, linkKnown: point.linkKnown };
  const record: ContextRecord = {
    fid: row.fid,
    kind: point.kind,
    class: point.class,
    position: point.position,
    spider: atp.spider,
    relation: match.relation,
    detail,
  };
  if (point.icon) record.icon = point.icon;
  if (atp.spider_name) record.spiderName = atp.spider_name;
  if (atp.fetched) record.fetched = atp.fetched;
  if (match.rule) record.rule = match.rule;
  if (match.distance_m !== undefined) record.distanceM = match.distance_m;
  if (atp.tags.name) record.name = atp.tags.name;
  if (atp.tags.brand) record.brand = atp.tags.brand;
  const atpPosition = point.atpPosition ?? atp.position;
  if (atpPosition) record.atpPosition = atpPosition;
  // A matched ATM or postal partner is `located_in` its host too, but the
  // host's element is the one that has its tags.
  const host = point.kind === 'matched' ? undefined : hostOf(row);
  if (host) record.host = host;
  else if (osm) {
    record.osm = { type: osm.type, id: osm.id, version: osm.version };
    detail.osmTags = osm.tags;
  }
  if (osm?.shape) detail.shape = shapeOf(osm.shape);
  if (atp.address_line) detail.addressLine = atp.address_line;
  const parsed = parsedAddressOfRow(row);
  if (parsed) detail.parsedAddress = parsed;
  const country = countryOfRow(row);
  if (country) detail.country = country;
  const stateTag = stateTagOfRow(row);
  if (stateTag) detail.stateTag = stateTag;
  const addressContext = addressContextOfRow(row);
  if (addressContext) detail.addressContext = addressContext;
  const noEdit = noEditOf(row, rows);
  if (noEdit) detail.noEdit = noEdit;
  const shift = warnedShiftDeg(row.warnings ?? []);
  if (shift !== undefined) detail.positionShiftDeg = shift;
  const likely = warnedShiftDeg(row.warnings ?? [], 'position_suspect');
  if (likely !== undefined) detail.likelyShiftDeg = likely;
  return record;
}

type Fetch = typeof fetch;

// About 6 KB each deflated, and up to 64 KB of JSON.
const MAX_CACHED_BLOCKS = 64;
const MAX_POINTS = 500;
// How many blocks a search reads at most, and how many at a time, when
// only the records can tell which of the points around a spot is meant.
export const MAX_SEARCHED_BLOCKS = 16;
const SEARCH_BATCH = 4;

function matchesHint(props: Properties, hint: Omit<OverviewHint & ContextHint, 'spider' | 'fid'>): boolean {
  return (['action', 'class', 'icon', 'kind'] as const).every((key) => hint[key] === undefined || props[key] === hint[key]);
}

// Finds the features around a spot: those of edits.pmtiles, or of one key
// of edits-by-key.zip.
export type FeatureSearch = Pick<EditsTiles, 'search'>;

// One release's details.zip, with the edits.pmtiles whose points lead to
// it. For a point the map has at hand, which open() and remember() take,
// a lookup needs only its block; otherwise, as for a shared link or a dot
// of the overview, the point is first looked for in the tiles. A place
// that led to no edit is only on its spider's map, in edits-by-key.zip,
// where `spiderPlaces` looks; older releases have it in the tiles too.
export class DetailsLookup {
  private readonly blocks = new Map<number, Promise<DetailRow[]>>();
  // Points already found, by "edit/<id>" or "row/<fid>".
  private readonly points = new Map<string, DetailPoint>();

  constructor(
    readonly url: string,
    private readonly tiles: FeatureSearch,
    private readonly fetchFn: Fetch = (...args) => fetch(...args),
    private readonly spiderPlaces?: (spider: string) => Promise<FeatureSearch | undefined>,
  ) {}

  // A block of neighbouring rows, by where it is. Recently used blocks
  // are kept; one that failed to load is asked for again.
  block({ offset, length }: Pick<DetailPoint, 'offset' | 'length'>): Promise<DetailRow[]> {
    let block = this.blocks.get(offset);
    if (block) {
      this.blocks.delete(offset);
    } else {
      block = range(this.url, offset, length, this.fetchFn).then(inflate).then(parseBlock);
      const loading = block;
      block.catch(() => {
        if (this.blocks.get(offset) === loading) this.blocks.delete(offset);
      });
    }
    this.blocks.set(offset, block);
    if (this.blocks.size > MAX_CACHED_BLOCKS) this.blocks.delete(this.blocks.keys().next().value!);
    return block;
  }

  private key(point: { id?: string | undefined; fid?: number | undefined }): string {
    return point.id !== undefined ? `edit/${point.id}` : `row/${point.fid}`;
  }

  // Keeps a clicked point, so that looking it up needs no tile.
  remember(point: DetailPoint): void {
    const key = this.key(point);
    this.points.delete(key);
    this.points.set(key, point);
    if (this.points.size > MAX_POINTS) this.points.delete(this.points.keys().next().value!);
  }

  async edit(point: DetailPoint): Promise<EditRecord | undefined> {
    this.remember(point);
    return editRecord(point, await this.block(point));
  }

  async context(point: DetailPoint): Promise<ContextRecord | undefined> {
    this.remember(point);
    return contextRecord(point, await this.block(point));
  }

  // The points of the detail tiles that `wanted` takes, nearest first.
  private near(
    features: readonly TileFeature[],
    near: Position,
    wanted: (layer: DetailPoint['layer'], props: Properties) => boolean,
  ): DetailPoint[] {
    const found: { point: DetailPoint; distance: number }[] = [];
    // A place near a tile's edge is in both tiles.
    const seen = new Set<string>();
    for (const f of features) {
      const layer = f.layer === EDITS_LAYER ? 'edits' : f.layer === CONTEXT_LAYER ? 'context' : undefined;
      if (!layer || f.properties.part !== undefined || !wanted(layer, f.properties)) continue;
      const geometry = f.geometry();
      const point = geometry.type === 'Point' ? detailPoint(layer, f.properties, geometry.coordinates) : undefined;
      if (!point || seen.has(this.key(point))) continue;
      seen.add(this.key(point));
      found.push({ point, distance: distanceMeters(near, point.position) });
    }
    return found.sort((a, b) => a.distance - b.distance).map((f) => f.point);
  }

  private linked(point: DetailPoint, features: readonly TileFeature[]): DetailPoint {
    const lines = features.filter(
      ({ layer, properties: p }) =>
        p.part === 'link' && (point.layer === 'edits' ? layer === EDITS_LAYER && p.id === point.id : layer === CONTEXT_LAYER && p.fid === point.fid),
    );
    return withLink(point, linkEnd(point.position, lines.map((f) => f.geometry())));
  }

  // The first of `points` whose record `test` takes, reading the blocks
  // of the nearest points until there is one.
  private async firstMatch(
    points: readonly DetailPoint[],
    test: (row: DetailRow, point: DetailPoint, rows: readonly DetailRow[]) => boolean,
  ): Promise<DetailPoint | undefined> {
    const read = new Map<number, DetailRow[]>();
    for (const [i, point] of points.entries()) {
      if (!read.has(point.offset)) {
        const room = Math.min(SEARCH_BATCH, MAX_SEARCHED_BLOCKS - read.size);
        if (room <= 0) return undefined;
        const next = new Map<number, DetailPoint>();
        for (const p of points.slice(i)) {
          if (next.size >= room) break;
          if (!read.has(p.offset)) next.set(p.offset, p);
        }
        await Promise.all([...next.values()].map(async (p) => read.set(p.offset, await this.block(p))));
      }
      const rows = read.get(point.offset)!;
      const row = findRow(rows, point);
      if (row && test(row, point, rows)) return point;
    }
    return undefined;
  }

  // An edit by its id, or else the nearest that agrees with the hint;
  // undefined if there is none, as for a link from an older week.
  async lookup(near: Position, { id, hint }: { id?: string; hint?: OverviewHint } = {}): Promise<EditRecord | undefined> {
    const known = id === undefined ? undefined : this.points.get(this.key({ id }));
    if (known) return this.edit(known);
    const spider = hint?.spider;
    const point = await this.tiles.search(near, async (features) => {
      let points = this.near(
        features,
        near,
        (layer, p) => layer === 'edits' && (id !== undefined ? p.id === id : matchesHint(p, hint ?? {})),
      );
      if (id === undefined) points = points.filter((p) => distanceMeters(near, p.position) <= NEAREST_LIMIT_METERS);
      const found =
        id !== undefined || spider === undefined
          ? points[0]
          : await this.firstMatch(points, (row, _point, rows) =>
              (row.edit?.sources ?? []).some((fid) => rows.find((r) => r.fid === fid)?.atp?.spider === spider),
            );
      return found && this.linked(found, features);
    });
    return point && this.edit(point);
  }

  // The nearest place that led to no edit and agrees with the hint.
  async lookupContext(near: Position, { fid, spider, ...hint }: ContextHint = {}): Promise<ContextRecord | undefined> {
    const known = fid === undefined ? undefined : this.points.get(this.key({ fid }));
    if (known) return this.context(known);
    // A deletion candidate has no AllThePlaces side.
    const nearest = (features: readonly TileFeature[]) =>
      this.near(
        features,
        near,
        (layer, p) =>
          layer === 'context' &&
          p.kind !== 'deletion_candidate' &&
          (fid !== undefined ? p.fid === fid : matchesHint(p, hint)),
      ).filter((p) => distanceMeters(near, p.position) <= NEAREST_LIMIT_METERS);
    const places = spider === undefined ? undefined : await this.spiderPlaces?.(spider);
    const own = await places?.search(near, (features) => nearest(features)[0]);
    if (own) return this.context(own);
    const point = await this.tiles.search(near, async (features) => {
      const points = nearest(features);
      const found =
        fid !== undefined || spider === undefined
          ? points[0]
          : await this.firstMatch(points, (row) => row.atp?.spider === spider);
      return found && this.linked(found, features);
    });
    return point && this.context(point);
  }

  // The edit or matched place of an OpenStreetMap element, for an old
  // link, from the blocks of the points around `near`. A place inside the
  // element doesn't count: many can share one.
  async lookupOsm(near: Position, ref: OsmRef): Promise<OsmMatch | undefined> {
    const point = await this.tiles.search(near, async (features) => {
      const points = this.near(features, near, (layer, p) =>
        layer === 'edits' ? p.action !== 'create' : p.kind === 'matched',
      );
      const found = await this.firstMatch(points, ({ osm }) => osm?.type === ref.type && osm.id === ref.id);
      return found && this.linked(found, features);
    });
    if (point?.layer === 'edits') {
      const record = await this.edit(point);
      return record && { kind: 'edit', record };
    }
    const record = point && (await this.context(point));
    return record && { kind: 'context', record };
  }

  // Looks for where AllThePlaces put a place in the tiles, for a point
  // of a GeoJSON key, which comes without its link line. The panel doesn't
  // wait for this. Undefined if that is known already.
  async addLink<T extends EditRecord | ContextRecord>(record: T): Promise<T | undefined> {
    if (record.detail.linkKnown) return undefined;
    const key = 'id' in record ? { id: record.id } : { fid: record.fid };
    const known = this.points.get(this.key(key));
    if (!known) return undefined;
    const point =
      (await this.tiles.search(record.position, (features) =>
        features.some((f) => f.properties.part === undefined && (known.id !== undefined ? f.properties.id === known.id : f.properties.fid === known.fid))
          ? this.linked(known, features)
          : undefined,
      )) ?? withLink(known, undefined);
    this.remember(point);
    return {
      ...record,
      detail: { ...record.detail, linkKnown: true },
      ...(point.atpPosition && { atpPosition: point.atpPosition }),
    };
  }
}
