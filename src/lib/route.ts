// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The app's state that belongs in the URL, so that any view can be shared
// as a link and survives a reload: which view is open, which item on the
// map is selected, and where the map is looking.
//
//   /                                   the map, default camera
//   /12/47.37/8.54                      the map at zoom 12 over Zurich
//   /spiders                            the spider list
//   /spiders/denner_ch                  one spider
//   /wikidata/Q379911                   one brand, operator or network
//   /sources                            where the data comes from
//   /spiders/denner_ch/14/47.37/8.54    any view, plus a camera
//   ...?sel=way/608979139               any of the above, plus a selection
//   ...?sel=atp/denner_ch/47.37011/8.54012
//   /edits                              the map of suggested edits
//   /edits/12/47.37/8.54                the same, plus a camera
//   /edits?sel=edit/80285b256d962caf/47.3700412/8.5401123
//   /edits/spiders/denner_ch            the edits of one spider
//   /edits/wikidata/Q379911/12/47.37/8.54
//                                       the edits of one Wikidata ID
//
// The app has two maps: the matches between AllThePlaces and
// OpenStreetMap (conflated.pmtiles), which is the default, and the
// suggested edits (edits.pmtiles), whose paths start with /edits. Which
// map is shown is independent of the camera, so switching keeps it. On
// the edits map, a spider or a Wikidata ID filters the map to its edits
// (osmdiffs-app#54); on the matches map, it opens its statistics page.
//
// Path-based like osmviews-app's /<zoom>/<lat>/<lng>, not a #-fragment.
// Deep links rely on the CDN's 404 -> index.html fallback
// (brawer/production#39), which is set up for osmdiffs.brawer.ch.

export type View =
  | { kind: 'map' }
  | { kind: 'spiders' }
  | { kind: 'spider'; spider: string }
  | { kind: 'wikidata'; qid: string }
  | { kind: 'sources' };

export interface Camera {
  zoom: number;
  lat: number;
  lng: number;
}

export type OsmType = 'node' | 'way' | 'relation';

// A selected item on the map. Anything with an OpenStreetMap side (a
// matched place, the host of a located_in place, a deletion candidate) is
// selected by its OSM ID. A place that only AllThePlaces has carries no
// stable ID (see docs/outputs/CONFLATED_TILES.md in brawer/osmdiffs), so it
// is selected by its spider and position, and found again as the nearest
// feature of that spider.
//
// On the edits map, an edit is selected by its ID in edits.parquet and
// its position, which says which detail tile of edits.pmtiles to look
// it up in. A place from AllThePlaces that led to no edit (the `context`
// layer) is selected like an AllThePlaces place on the matches map, by
// its spider and the position of its dot.
export type Selection =
  | { kind: 'osm'; type: OsmType; id: number }
  | { kind: 'atp'; spider: string; lat: number; lng: number }
  | { kind: 'edit'; id: string; lat: number; lng: number };

// Which of the two maps is shown. A route without one shows the matches.
export type MapKind = 'matches' | 'edits';

// The views the edits map has: all edits, or those of one spider or
// Wikidata ID. The others are pages over the matches map.
export function isEditsView(view: View): boolean {
  return view.kind === 'map' || view.kind === 'spider' || view.kind === 'wikidata';
}

export interface Route {
  // Undefined for the matches map, so that its routes stay as they were.
  map?: MapKind;
  view: View;
  camera?: Camera;
  selection?: Selection;
}

export const DEFAULT_CAMERA: Camera = { zoom: 2, lat: 20, lng: 0 };

// AllThePlaces spider names, such as "denner_ch" or "c_and_a".
const SPIDER = '[A-Za-z0-9_][A-Za-z0-9_.-]*';
const QID = 'Q[1-9][0-9]*';
const NUM = '-?\\d+(?:\\.\\d+)?';
const CAMERA = `(?:/(${NUM})/(${NUM})/(${NUM}))?`;

const VIEW_PATTERNS: [RegExp, (m: RegExpMatchArray) => View][] = [
  [new RegExp(`^${CAMERA}/?$`), () => ({ kind: 'map' })],
  [new RegExp(`^/spiders${CAMERA}/?$`), () => ({ kind: 'spiders' })],
  [new RegExp(`^/spiders/(${SPIDER})${CAMERA}/?$`), (m) => ({ kind: 'spider', spider: m[1]! })],
  [new RegExp(`^/wikidata/(${QID})${CAMERA}/?$`), (m) => ({ kind: 'wikidata', qid: m[1]! })],
  [new RegExp(`^/sources${CAMERA}/?$`), () => ({ kind: 'sources' })],
];

function parseCamera(zoom?: string, lat?: string, lng?: string): Camera | undefined {
  if (zoom === undefined || lat === undefined || lng === undefined) return undefined;
  const camera = { zoom: Number(zoom), lat: Number(lat), lng: Number(lng) };
  if (camera.zoom < 0 || camera.zoom > 24 || Math.abs(camera.lat) > 90 || Math.abs(camera.lng) > 180) {
    return undefined;
  }
  return camera;
}

const OSM_SELECTION = /^(node|way|relation)\/([1-9][0-9]*)$/;
const ATP_SELECTION = new RegExp(`^atp/(${SPIDER})/(${NUM})/(${NUM})$`);
const EDIT_SELECTION = new RegExp(`^edit/([0-9A-Za-z_-]+)/(${NUM})/(${NUM})$`);

function position(lat: string, lng: string): { lat: number; lng: number } | undefined {
  const at = { lat: Number(lat), lng: Number(lng) };
  return Math.abs(at.lat) > 90 || Math.abs(at.lng) > 180 ? undefined : at;
}

export function parseSelection(value: string | null): Selection | undefined {
  if (!value) return undefined;
  const osm = value.match(OSM_SELECTION);
  if (osm) {
    const id = Number(osm[2]);
    if (!Number.isSafeInteger(id)) return undefined;
    return { kind: 'osm', type: osm[1] as OsmType, id };
  }
  const atp = value.match(ATP_SELECTION);
  if (atp) {
    const at = position(atp[2]!, atp[3]!);
    return at && { kind: 'atp', spider: atp[1]!, ...at };
  }
  const edit = value.match(EDIT_SELECTION);
  if (edit) {
    const at = position(edit[2]!, edit[3]!);
    return at && { kind: 'edit', id: edit[1]!, ...at };
  }
  return undefined;
}

export function selectionToString(selection: Selection): string {
  switch (selection.kind) {
    case 'osm':
      return `${selection.type}/${selection.id}`;
    case 'atp':
      return `atp/${selection.spider}/${round(selection.lat, 7)}/${round(selection.lng, 7)}`;
    case 'edit':
      return `edit/${selection.id}/${round(selection.lat, 7)}/${round(selection.lng, 7)}`;
  }
}

const EDITS_PREFIX = /^\/edits(?=\/|$)/;

// Parses a URL's path and query into a Route. A path the app doesn't know
// opens the plain map, rather than an error page.
export function parseRoute(pathname: string, search = ''): Route {
  const edits = EDITS_PREFIX.test(pathname);
  const path = edits ? pathname.replace(EDITS_PREFIX, '') : pathname;
  let route: Route = { view: { kind: 'map' } };
  for (const [pattern, toView] of VIEW_PATTERNS) {
    const m = path.match(pattern);
    if (!m) continue;
    // The camera's three groups are always the last three.
    const camera = parseCamera(m.at(-3), m.at(-2), m.at(-1));
    route = { view: toView(m) };
    if (camera) route.camera = camera;
    break;
  }
  if (edits && !isEditsView(route.view)) {
    // A page the edits map doesn't have opens the edits map itself.
    route.view = { kind: 'map' };
  }
  // Each map has its own kinds of item. On the edits map, an
  // AllThePlaces place is one that led to no edit.
  const selection = parseSelection(new URLSearchParams(search).get('sel'));
  if (selection && (edits ? selection.kind !== 'osm' : selection.kind !== 'edit')) route.selection = selection;
  return edits ? { map: 'edits', ...route } : route;
}

function viewToPath(view: View): string {
  switch (view.kind) {
    case 'map':
      return '';
    case 'spiders':
      return '/spiders';
    case 'spider':
      return `/spiders/${view.spider}`;
    case 'wikidata':
      return `/wikidata/${view.qid}`;
    case 'sources':
      return '/sources';
  }
}

export function routeToUrl(route: Route): string {
  let path = (route.map === 'edits' ? '/edits' : '') + viewToPath(route.view);
  if (route.camera) {
    const { zoom, lat, lng } = route.camera;
    path += `/${round(zoom, 2)}/${round(lat, 5)}/${round(lng, 5)}`;
  }
  if (path === '') path = '/';
  // Not URLSearchParams.toString(), which would escape the slashes.
  return route.selection ? `${path}?sel=${selectionToString(route.selection)}` : path;
}

// The route that shows `map` instead of the current one: the same view,
// if that map has it, and the same camera. The selection is dropped,
// since an edit and a matched place are different items.
export function switchMap(route: Route, map: MapKind): Route {
  const view: View = map === 'edits' && !isEditsView(route.view) ? { kind: 'map' } : route.view;
  const next: Route = map === 'edits' ? { map, view } : { view };
  if (route.camera) next.camera = route.camera;
  return next;
}

function round(n: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(n * factor) / factor;
}
