// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Draws edits.pmtiles (osmdiffs-app#52, #53): one dot per suggested edit,
// coloured by the kind of place (`class`). A modify is a filled dot with
// a halo, a create a ring around a paper-coloured centre. Dots grow with
// zoom, and the more important edits a little more; street furniture
// (`infrastructure`) is a little smaller, so that it recedes.
//
// From ICON_MIN_ZOOM on, the dots are large enough to carry the edit's
// icon from the Maki/Temaki sprite (scripts/sprite.mjs): paper-coloured on
// a filled dot, in the class colour inside a ring. Icons don't overlap:
// where two collide, MapLibre keeps the more important edit's, and the
// other dot stays, without an icon.
//
// From z13 on, a dashed line runs from where AllThePlaces put a place to
// its edit, where the two are 5 m or more apart. Beneath the edits, and
// only when asked for, the `context` layer shows the AllThePlaces places
// that led to no edit, as small faint dots (matched) and rings (not in
// OpenStreetMap).
//
// Filtered to one spider or Wikidata ID (osmdiffs-app#54), the dots come
// from that key's GeoJSON in edits-by-key.zip instead, which has every
// one of its edits at every zoom, while edits.pmtiles thins them out
// below z13. A spider's map also shows its context places, at every zoom
// (osmdiffs-app#74). The largest keys come as tiles instead, from z0 to
// z12, overzoomed beyond. The filtered map has no links.
//
// The selected item's OpenStreetMap element is outlined with its live
// shape from the OpenStreetMap API (osmdiffs-app#60): a way as a line, a
// relation as its member ways, and a node as a ring around the dot. A
// create inside another place outlines that place instead, dashed.

import type { FeatureCollection, Position } from 'geojson';
import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  SourceSpecification,
} from 'maplibre-gl';
import {
  CONTEXT_LAYER,
  CONTEXT_MIN_ZOOM,
  DETAIL_ZOOM,
  EDIT_CLASSES,
  EDITS_LAYER,
  type ClassKey,
} from '../../lib/data/editsTiles.ts';
import type { KeyData } from '../../lib/data/editsByKey.ts';
import type { MapColors } from '../../map/mapColors.ts';
import type { Overlay } from '../../map/overlay.ts';

export const SOURCE_ID = 'edits';
export const KEY_SOURCE_ID = 'edits-key';
// A GeoJSON key's context points; a PMTiles key has them in the
// `context` layer of KEY_SOURCE_ID.
export const KEY_CONTEXT_SOURCE_ID = 'edits-key-context';
const SELECTION_SOURCE_ID = 'edit-selection';
export const SPRITE_ID = 'edits';

// The zoom from which dots carry icons.
export const ICON_MIN_ZOOM = 13;

export const DOT_LAYER_ID = 'edits-dot';
export const ICON_LAYER_ID = 'edits-icon';
export const LINK_LAYER_ID = 'edits-link';
export const CONTEXT_LAYER_IDS = ['context-matched', 'context-unmatched'];
export const INTERACTIVE_LAYER_IDS = [DOT_LAYER_ID, ICON_LAYER_ID];

export interface EditsOptions {
  // The `pmtiles://` URL of the archive.
  sourceUrl: string;
  // Where the app serves the sprite, without .json or .png.
  spriteUrl: string;
  // Classes the legend has switched off.
  hidden: ReadonlySet<ClassKey>;
  // Whether to draw the places from AllThePlaces that led to no edit.
  showContext: boolean;
  // The selected edit, drawn on top of the others, which fade.
  selected?: SelectedEdit | undefined;
  // Set when the map is filtered to one key: its data, or undefined
  // while it loads.
  filter?: { data: KeyData | undefined } | undefined;
}

export interface SelectedEdit {
  position: Position;
  // Where AllThePlaces put the place, if it is 5 m or more away.
  atpPosition?: Position | undefined;
  // Known once the edit is; until then, a plain dot.
  action?: string | undefined;
  class?: string | undefined;
  icon?: string | undefined;
  // The live shape of the element it is about, or of the place it lies
  // inside (`host`).
  outline?: { shape: FeatureCollection; host: boolean } | undefined;
}

function selectionFeatures(selected: SelectedEdit | undefined): GeoJSON.Feature[] {
  if (!selected) return [];
  const properties = {
    action: selected.action ?? 'modify',
    class: selected.class ?? '',
    icon: selected.icon ?? '',
  };
  const features: GeoJSON.Feature[] = [];
  for (const feature of selected.outline?.shape.features ?? []) {
    features.push({
      ...feature,
      properties: { ...feature.properties, ...properties, part: 'outline', host: selected.outline!.host },
    });
  }
  if (selected.atpPosition) {
    features.push({
      type: 'Feature',
      properties: { ...properties, part: 'link' },
      geometry: { type: 'LineString', coordinates: [selected.atpPosition, selected.position] },
    });
    features.push({
      type: 'Feature',
      properties: { ...properties, part: 'atp' },
      geometry: { type: 'Point', coordinates: selected.atpPosition },
    });
  }
  features.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: selected.position } });
  return features;
}

// The dot's colour for its `class`.
export function classColor(colors: Record<ClassKey, string>): ExpressionSpecification {
  return [
    'match',
    ['get', 'class'],
    ...EDIT_CLASSES.flatMap((c) => [c, colors[c]]),
    colors.other,
  ] as unknown as ExpressionSpecification;
}

const isCreate: ExpressionSpecification = ['==', ['get', 'action'], 'create'];
const isPoint: ExpressionSpecification = ['==', ['geometry-type'], 'Point'];
const isLink: ExpressionSpecification = ['==', ['get', 'part'], 'link'];
const isOutline: ExpressionSpecification = ['==', ['get', 'part'], 'outline'];
const importance: ExpressionSpecification = ['to-number', ['get', 'importance'], 0];

// Leaves out the classes the legend has switched off; "other" is any
// class the app has no colour for.
export function classFilter(hidden: ReadonlySet<ClassKey>): ExpressionSpecification {
  const known = EDIT_CLASSES.filter((c) => hidden.has(c));
  const conditions: ExpressionSpecification[] = [];
  if (known.length > 0) conditions.push(['!', ['in', ['get', 'class'], ['literal', known]]]);
  if (hidden.has('other')) conditions.push(['in', ['get', 'class'], ['literal', [...EDIT_CLASSES]]]);
  return ['all', true, ...conditions] as ExpressionSpecification;
}

// A dot's radius by zoom: [zoom, radius at importance 0, extra at 1].
// The jump to ICON_MIN_ZOOM makes room for an icon inside.
export const DOT_RADIUS_STOPS = [
  [0, 1.2, 1.3],
  [6, 1.8, 1.5],
  [10, 2.6, 1.6],
  [ICON_MIN_ZOOM - 1, 3.2, 1.6],
  [ICON_MIN_ZOOM, 6.5, 0.5],
  [16, 9, 0.5],
] as const;

// Street furniture recedes.
const INFRASTRUCTURE_SCALE = 0.8;

function dotRadius(): ExpressionSpecification {
  const scale: ExpressionSpecification = ['match', ['get', 'class'], 'infrastructure', INFRASTRUCTURE_SCALE, 1];
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...DOT_RADIUS_STOPS.flatMap(([zoom, base, extra]) => [
      zoom,
      ['*', scale, ['+', base, ['*', extra, importance]]] as ExpressionSpecification,
    ]),
  ] as ExpressionSpecification;
}

// A Maki icon is 15 px at icon-size 1. It fits inside the dot.
const ICON_SIZE_STOPS = [
  [ICON_MIN_ZOOM, 0.6],
  [16, 0.8],
] as const;

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

// The sources of a map filtered to one key: a GeoJSON key's edits and
// context points, or a PMTiles key's tiles.
function keySources(data: KeyData | undefined): Record<string, SourceSpecification> {
  if (data?.format === 'pmtiles') return { [KEY_SOURCE_ID]: { type: 'vector', url: data.sourceUrl } };
  const collection = data?.collection;
  const points = (features: GeoJSON.Feature[] | undefined): SourceSpecification => ({
    type: 'geojson',
    data: features ? { type: 'FeatureCollection', features } : EMPTY,
  });
  return {
    [KEY_SOURCE_ID]: points(collection?.features),
    [KEY_CONTEXT_SOURCE_ID]: points(collection?.context),
  };
}

export function editsOverlay(options: EditsOptions): Overlay {
  const show = classFilter(options.hidden);
  const filter = options.filter;
  const showContext = options.showContext && !filter;
  // On a filtered map, a key's context places are always there; only a
  // spider has any.
  const context = showContext || filter ? 'visible' : 'none';
  const tiledKey = filter?.data?.format === 'pmtiles';
  const sources: Record<string, SourceSpecification> = {
    ...(filter ? keySources(filter.data) : { [SOURCE_ID]: { type: 'vector', url: options.sourceUrl } }),
    [SELECTION_SOURCE_ID]: {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: selectionFeatures(options.selected) },
    },
  };
  return {
    sources,
    sprites: [{ id: SPRITE_ID, url: options.spriteUrl }],
    interactiveLayerIds:
      showContext || filter ? [...INTERACTIVE_LAYER_IDS, ...CONTEXT_LAYER_IDS] : INTERACTIVE_LAYER_IDS,
    layers: (colors: MapColors): LayerSpecification[] => {
      const full = classColor(colors.editClass);
      // While an edit is selected, the others fade into the land.
      const color = options.selected ? classColor(colors.dimmed.editClass) : full;
      const link = options.selected ? colors.dimmed.link : colors.link;
      const paper = colors.editPaper;
      const selection = { source: SELECTION_SOURCE_ID } as const;
      const isSelectedPoint: FilterSpecification = ['all', isPoint, ['!', ['has', 'part']]] as FilterSpecification;
      const base = !filter
        ? ({ source: SOURCE_ID, 'source-layer': EDITS_LAYER } as const)
        : tiledKey
          ? ({ source: KEY_SOURCE_ID, 'source-layer': EDITS_LAYER } as const)
          : { source: KEY_SOURCE_ID };
      const contextBase = !filter
        ? ({ source: SOURCE_ID, 'source-layer': CONTEXT_LAYER, minzoom: CONTEXT_MIN_ZOOM } as const)
        : tiledKey
          ? ({ source: KEY_SOURCE_ID, 'source-layer': CONTEXT_LAYER } as const)
          : { source: KEY_CONTEXT_SOURCE_ID };
      // Below CONTEXT_MIN_ZOOM, only on a filtered map.
      const contextRadius: ExpressionSpecification = [
        'interpolate',
        ['linear'],
        ['zoom'],
        0,
        1,
        6,
        1.3,
        CONTEXT_MIN_ZOOM,
        1.6,
        DETAIL_ZOOM,
        2.5,
        16,
        3.5,
      ];
      const contextLayers: LayerSpecification[] = [
        {
          ...contextBase,
          id: CONTEXT_LAYER_IDS[0]!,
          type: 'circle',
          layout: { visibility: context },
          filter: ['all', show, ['==', ['get', 'kind'], 'matched']] as FilterSpecification,
          paint: { 'circle-color': color, 'circle-opacity': 0.6, 'circle-radius': contextRadius },
        },
        {
          ...contextBase,
          id: CONTEXT_LAYER_IDS[1]!,
          type: 'circle',
          layout: { visibility: context },
          filter: ['all', show, ['==', ['get', 'kind'], 'unmatched']] as FilterSpecification,
          paint: {
            'circle-color': 'rgba(0, 0, 0, 0)',
            'circle-radius': contextRadius,
            'circle-stroke-color': color,
            'circle-stroke-width': 1,
            'circle-stroke-opacity': 0.8,
          },
        },
      ];
      const linkLayers: LayerSpecification[] = [
        {
          ...base,
          id: LINK_LAYER_ID,
          type: 'line',
          minzoom: DETAIL_ZOOM,
          filter: ['all', show, isLink] as FilterSpecification,
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': link, 'line-width': 1.2, 'line-dasharray': [2, 2] },
        },
      ];
      return [
        ...contextLayers,
        ...(filter ? [] : linkLayers),
        {
          ...base,
          id: DOT_LAYER_ID,
          type: 'circle',
          filter: ['all', show, isPoint, ['!', ['has', 'part']]] as FilterSpecification,
          // The more important edits on top.
          layout: { 'circle-sort-key': importance },
          paint: {
            'circle-color': ['case', isCreate, paper, color],
            'circle-radius': dotRadius(),
            'circle-stroke-color': ['case', isCreate, color, paper],
            'circle-stroke-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              0,
              ['case', isCreate, 0.8, 0.5],
              ICON_MIN_ZOOM,
              ['case', isCreate, 2, 1.2],
            ],
          },
        },
        {
          ...base,
          id: ICON_LAYER_ID,
          type: 'symbol',
          minzoom: ICON_MIN_ZOOM,
          filter: ['all', show, isPoint, ['!', ['has', 'part']], ['has', 'icon'], ['!=', ['get', 'icon'], '']] as FilterSpecification,
          layout: {
            'icon-image': ['concat', `${SPRITE_ID}:`, ['get', 'icon']],
            'icon-size': ['interpolate', ['linear'], ['zoom'], ...ICON_SIZE_STOPS.flat()],
            'icon-allow-overlap': false,
            'icon-padding': 1,
            // MapLibre places the lowest key first, so the most important
            // edit's icon wins a collision.
            'symbol-sort-key': ['-', 0, importance],
          },
          paint: { 'icon-color': ['case', isCreate, color, paper] },
        },
        // The outline of the selected item's element, beneath its dot: a
        // line on a paper-coloured casing, so that it reads on any
        // ground, dashed for the place a create lies inside, and a ring
        // around a node.
        {
          ...selection,
          id: 'edit-selection-outline-casing',
          type: 'line',
          filter: ['all', isOutline, ['!', isPoint]] as FilterSpecification,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': paper, 'line-width': 5, 'line-opacity': 0.8 },
        },
        {
          ...selection,
          id: 'edit-selection-outline',
          type: 'line',
          filter: ['all', isOutline, ['!', isPoint]] as FilterSpecification,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': full,
            'line-width': 2.5,
            'line-dasharray': ['case', ['get', 'host'], ['literal', [2, 1.5]], ['literal', [1, 0]]],
          },
        },
        {
          ...selection,
          id: 'edit-selection-ring',
          type: 'circle',
          filter: ['all', isOutline, isPoint] as FilterSpecification,
          paint: {
            'circle-color': 'rgba(0, 0, 0, 0)',
            // A relation's member node gets a small ring; a selected node
            // one around its dot.
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              0,
              ['case', ['has', 'member'], 2, 11],
              ICON_MIN_ZOOM,
              ['case', ['has', 'member'], 4, 17],
              16,
              ['case', ['has', 'member'], 5, 19],
            ],
            'circle-stroke-color': full,
            'circle-stroke-width': ['case', ['has', 'member'], 2, 2.5],
          },
        },
        // The selected edit: a line from where AllThePlaces put it, a
        // small ring there, and a larger dot with its icon, as in the
        // panel's title.
        {
          ...selection,
          id: 'edit-selection-link',
          type: 'line',
          filter: ['==', ['get', 'part'], 'link'],
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': colors.link, 'line-width': 2, 'line-dasharray': [1, 2] },
        },
        {
          ...selection,
          id: 'edit-selection-atp',
          type: 'circle',
          filter: ['==', ['get', 'part'], 'atp'],
          paint: {
            'circle-color': 'rgba(0, 0, 0, 0)',
            'circle-radius': 4,
            'circle-stroke-color': full,
            'circle-stroke-width': 2,
          },
        },
        {
          ...selection,
          id: 'edit-selection-dot',
          type: 'circle',
          filter: isSelectedPoint,
          paint: {
            'circle-color': ['case', isCreate, paper, full],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 7, ICON_MIN_ZOOM, 12, 16, 14],
            'circle-stroke-color': ['case', isCreate, full, paper],
            'circle-stroke-width': ['case', isCreate, 3, 2.5],
          },
        },
        {
          ...selection,
          id: 'edit-selection-icon',
          type: 'symbol',
          filter: ['all', isSelectedPoint, ['!=', ['get', 'icon'], '']] as FilterSpecification,
          layout: {
            'icon-image': ['concat', `${SPRITE_ID}:`, ['get', 'icon']],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 0, 0.6, ICON_MIN_ZOOM, 1, 16, 1.15],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: { 'icon-color': ['case', isCreate, full, paper] },
        },
      ];
    },
  };
}
