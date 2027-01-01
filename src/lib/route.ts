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
//   /about                              what OSMDiffs is
//   /metrics                            the metrics dashboard: the world
//   /metrics/places/CH                  of a country, or a region such as 419
//   /metrics/classes                    by class, spider or brand
//   /metrics/spiders/migros_ch          of one of them
//   /metrics/brands/Q37158?place=CH&class=food&with=starbucks_eu
//                                       filtered by the other dimensions;
//                                       `with` is a brand of a spider, or
//                                       a spider of a brand
//   /spiders/denner_ch/14/47.37/8.54    any view, plus a camera
//   ...?sel=edit/80285b256d962caf/47.3700412/8.5401123
//                                       any of the above, plus a selection
//   ...?sel=atp/denner_ch/47.37011/8.54012
//   ...?lang=de-CH                      any of the above, in a language
//   ...?sel=edit/…&lang=ar              (see language.ts)
//
// The `lang` parameter is sticky: once in the URL, every link and
// navigation keeps it (withStickyParams), until the page is loaded
// without it.
//
// The map shows the suggested edits (edits.pmtiles). On a spider's or a
// Wikidata ID's page, it is filtered to that key's edits and places
// (osmdiffs-app#54).
//
// Links from before osmdiffs-app#61 keep working: the app then had a
// second map of matches, the default, and the edits map's paths started
// with /edits, which is now dropped. Such a link's `?sel=node/…`,
// `?sel=way/…` or `?sel=relation/…` selects the edit of that element, or
// else its place; see useLegacySelection.ts.
//
// Path-based like osmviews-app's /<zoom>/<lat>/<lng>, not a #-fragment.
// Deep links rely on the CDN's 404 -> index.html fallback
// (brawer/production#39), which is set up for osmdiffs.brawer.ch.

import { parseLanguage } from './language.ts';

export type View =
  | { kind: 'map' }
  | { kind: 'spiders' }
  | { kind: 'spider'; spider: string }
  | { kind: 'wikidata'; qid: string }
  | { kind: 'sources' }
  | { kind: 'about' }
  | MetricsView;

// What the dashboard breaks the metrics down by; a brand can be an
// operator or network, too.
export type MetricsDimension = 'places' | 'classes' | 'spiders' | 'brands';
const METRICS_DIMENSIONS: readonly string[] = ['places', 'classes', 'spiders', 'brands'];

// The metrics of the world, of everything in a dimension (the same
// numbers, but another breakdown), or of one place, class, spider or
// brand. It fills the page, so its URL has no camera or selection.
export interface MetricsView {
  kind: 'metrics';
  by: MetricsDimension;
  // An ISO 3166-1 country code or UN M49 region code, a class, a spider,
  // or a Wikidata ID.
  key?: string;
  // Within a spider or brand.
  place?: string;
  class?: string;
  with?: string;
}

export interface Camera {
  zoom: number;
  lat: number;
  lng: number;
}

export type OsmType = 'node' | 'way' | 'relation';

// A selected item on the map. An edit is selected by its ID in
// edits.parquet and its position, which says which detail tile of
// edits.pmtiles to look it up in. A place from AllThePlaces that led to
// no edit (the `context` layer) carries no stable ID, so it is selected
// by its spider and the position of its dot, and found again as the
// nearest point of that spider.
//
// An OpenStreetMap element only comes from an old link of the matches
// map, and is replaced by the edit or place it stands for.
export type Selection =
  | { kind: 'osm'; type: OsmType; id: number }
  | { kind: 'atp'; spider: string; lat: number; lng: number }
  | { kind: 'edit'; id: string; lat: number; lng: number };

export interface Route {
  view: View;
  camera?: Camera;
  selection?: Selection;
  // The interface language, a canonical BCP 47 tag; see language.ts.
  lang?: string;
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
  [new RegExp(`^/about${CAMERA}/?$`), () => ({ kind: 'about' })],
];

const PLACE = '[A-Z]{2}|[0-9]{3}';
const CLASS = '[a-z][a-z_]*';
const METRICS = /^\/metrics(?:\/([a-z]+)(?:\/([^/]+))?)?\/?$/;
const METRICS_KEYS: Record<MetricsDimension, RegExp> = {
  places: new RegExp(`^(?:${PLACE})$`),
  classes: new RegExp(`^${CLASS}$`),
  spiders: new RegExp(`^${SPIDER}$`),
  brands: new RegExp(`^${QID}$`),
};

// A page of the dashboard; a key that can't be one is dropped.
function parseMetrics(path: string, params: URLSearchParams): MetricsView | undefined {
  const m = path.match(METRICS);
  if (!m) return undefined;
  const by = (METRICS_DIMENSIONS.includes(m[1] ?? '') ? m[1] : 'places') as MetricsDimension;
  const view: MetricsView = { kind: 'metrics', by };
  if (m[2] === undefined || !METRICS_KEYS[by].test(m[2])) return view;
  view.key = m[2];
  if (by !== 'spiders' && by !== 'brands') return view;
  const filter = (name: 'place' | 'class' | 'with', of: MetricsDimension) => {
    const value = params.get(name);
    if (value !== null && METRICS_KEYS[of].test(value)) view[name] = value;
  };
  filter('place', 'places');
  filter('class', 'classes');
  filter('with', by === 'spiders' ? 'brands' : 'spiders');
  return view;
}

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

// The prefix of the edits map's paths before osmdiffs-app#61.
const EDITS_PREFIX = /^\/edits(?=\/|$)/;

// Parses a URL's path and query into a Route. A path the app doesn't know
// opens the plain map, rather than an error page.
export function parseRoute(pathname: string, search = ''): Route {
  const path = pathname.replace(EDITS_PREFIX, '');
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
  const params = new URLSearchParams(search);
  const metrics = parseMetrics(path, params);
  if (metrics) route = { view: metrics };
  const selection = metrics ? undefined : parseSelection(params.get('sel'));
  if (selection) route.selection = selection;
  const lang = parseLanguage(params.get('lang'));
  if (lang) route.lang = lang;
  return route;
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
    case 'about':
      return '/about';
    case 'metrics':
      if (view.key !== undefined) return `/metrics/${view.by}/${view.key}`;
      return view.by === 'places' ? '/metrics' : `/metrics/${view.by}`;
  }
}

export function routeToUrl(route: Route): string {
  let path = viewToPath(route.view);
  const metrics = route.view.kind === 'metrics' ? route.view : undefined;
  // The dashboard's route may hold the camera to go back to, but doesn't
  // show it.
  if (route.camera && !metrics) {
    const { zoom, lat, lng } = route.camera;
    path += `/${round(zoom, 2)}/${round(lat, 5)}/${round(lng, 5)}`;
  }
  if (path === '') path = '/';
  // Not URLSearchParams.toString(), which would escape the slashes.
  const params: string[] = [];
  for (const name of ['place', 'class', 'with'] as const) {
    if (metrics?.[name] !== undefined) params.push(`${name}=${metrics[name]}`);
  }
  if (route.selection && !metrics) params.push(`sel=${selectionToString(route.selection)}`);
  if (route.lang) params.push(`lang=${encodeURIComponent(route.lang)}`);
  return params.length ? `${path}?${params.join('&')}` : path;
}

// The route to go to next, with the parameters that stay from one page
// to the next: the language. Route builders, such as those in linkTo.ts,
// needn't know about them.
export function withStickyParams(next: Route, current: Route): Route {
  if (next.lang !== undefined || current.lang === undefined) return next;
  return { ...next, lang: current.lang };
}

function round(n: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(n * factor) / factor;
}
