// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Draws edits.pmtiles (osmdiffs-app#52, #53): one dot per suggested edit,
// coloured by the kind of place (`class`). A modify and a create look the
// same, a filled dot with a halo, since a reviewer does the same for both:
// open it and check what we suggest. Dots grow with zoom, and the more
// important edits a little more; street furniture (`infrastructure`) is
// a little smaller, so that it recedes.
//
// From ICON_MIN_ZOOM on, the dots are large enough to carry the edit's
// icon from the Maki/Temaki sprite (scripts/sprite.mjs), paper-coloured.
// Icons don't overlap: where two collide, MapLibre keeps the more
// important edit's, and the other dot stays, without an icon.
//
// Beneath the edits, the `context` layer shows the AllThePlaces places
// that led to no edit; on the map of all edits, only in releases from
// before osmdiffs#1341. A matched one is a small dot in its class colour.
// One that isn't in OpenStreetMap is a smaller, translucent dot until
// ATP_ICON_ZOOM (street furniture until ATP_STREET_ICON_ZOOM), and from
// then on an AllThePlaces marker: a paper disc with a ring and an icon
// in the class colour, a little smaller than an edit's. There are about
// three times as many of these as edits, so they wait until there is
// room for them.
//
// The dashed line from where AllThePlaces put a place to its OpenStreetMap
// feature is only drawn for the selected item, ending in an AllThePlaces
// marker.
//
// Filtered to one spider or Wikidata ID (osmdiffs-app#54), the dots come
// from that key's GeoJSON in edits-by-key.zip instead, which has every
// one of its edits at every zoom, while edits.pmtiles thins them out
// below z13. A spider's map also shows its context places, at every zoom
// (osmdiffs-app#74). The largest keys come as tiles instead, from z0 to
// z12, overzoomed beyond.
//
// The selected item's OpenStreetMap element is outlined with its live
// shape from the OpenStreetMap API (osmdiffs-app#60): a way as a line, a
// relation as its member ways, with a small ring on each member node. A
// selected node gets no ring of its own: its larger dot, with the other
// edits faded, already marks it. A create inside another place outlines
// that place instead, dashed.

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
  EDIT_COUNT_CELLS_LAYER,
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
// The zoom from which the places that aren't in OpenStreetMap and led to
// no edit become AllThePlaces markers with icons; street furniture two
// zooms later.
export const ATP_ICON_ZOOM = 16;
export const ATP_STREET_ICON_ZOOM = 18;

export const DOT_LAYER_ID = 'edits-dot';
// The edit count cells, drawn invisibly so that the legend can count every edit
// in view below DETAIL_ZOOM, where the dots are only some of them; see
// countEdits.ts.
export const COUNT_CELLS_LAYER_ID = 'edits-count-cells';
export const ICON_LAYER_ID = 'edits-icon';
export const CONTEXT_LAYER_IDS = ['context-matched', 'context-unmatched'];
// The icons on the AllThePlaces markers; a click goes to the marker
// beneath.
export const CONTEXT_ICON_LAYER_IDS = ['context-unmatched-icon-street', 'context-unmatched-icon'];
export const INTERACTIVE_LAYER_IDS = [DOT_LAYER_ID, ICON_LAYER_ID];

export interface EditsOptions {
  // The `pmtiles://` URL of the archive.
  sourceUrl: string;
  // Where the app serves the sprite, without .json or .png.
  spriteUrl: string;
  // Classes the legend has switched off.
  hidden: ReadonlySet<ClassKey>;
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
  // A place from AllThePlaces that isn't in OpenStreetMap and led to no
  // edit: drawn as an AllThePlaces marker rather than an edit's dot.
  atpOnly?: boolean | undefined;
  // Where such a place likely is, if its spider's positions often look
  // copied from Google Maps (brawer/osmdiffs#973): drawn as a faint
  // marker at the end of a dashed line.
  likelyPosition?: Position | undefined;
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
    atpOnly: selected.atpOnly ?? false,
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
  if (selected.likelyPosition) {
    features.push({
      type: 'Feature',
      properties: { ...properties, part: 'link' },
      geometry: { type: 'LineString', coordinates: [selected.position, selected.likelyPosition] },
    });
    features.push({
      type: 'Feature',
      properties: { ...properties, part: 'atp', likely: true },
      geometry: { type: 'Point', coordinates: selected.likelyPosition },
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

const isAtpOnly: ExpressionSpecification = ['==', ['get', 'atpOnly'], true];
const isStreet: ExpressionSpecification = ['==', ['get', 'class'], 'infrastructure'];
const isPoint: ExpressionSpecification = ['==', ['geometry-type'], 'Point'];
const isOutline: ExpressionSpecification = ['==', ['get', 'part'], 'outline'];
// A guess, drawn faint: its outline and icon, on an opaque fill that
// covers the end of the dashed line.
const likelyOpacity: ExpressionSpecification = ['case', ['==', ['get', 'likely'], true], 0.5, 1];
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
    // The places from AllThePlaces that led to no edit are always drawn,
    // and can be clicked like the edits.
    interactiveLayerIds: [...INTERACTIVE_LAYER_IDS, ...CONTEXT_LAYER_IDS],
    layers: (colors: MapColors): LayerSpecification[] => {
      const full = classColor(colors.editClass);
      // While an edit is selected, the others fade into the land.
      const color = options.selected ? classColor(colors.dimmed.editClass) : full;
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
      // An AllThePlaces marker's icon, from `zoom` on.
      const atpIcon = (id: string, zoom: number, street: boolean): LayerSpecification => ({
        ...contextBase,
        id,
        type: 'symbol',
        minzoom: zoom,
        filter: [
          'all',
          show,
          ['==', ['get', 'kind'], 'unmatched'],
          street ? isStreet : ['!', isStreet],
          ['has', 'icon'],
          ['!=', ['get', 'icon'], ''],
        ] as FilterSpecification,
        layout: {
          'icon-image': ['concat', `${SPRITE_ID}:`, ['get', 'icon']],
          'icon-size': ['interpolate', ['linear'], ['zoom'], zoom, 0.5, zoom + 1.5, 0.62],
          'icon-allow-overlap': false,
          'icon-padding': 1,
          'symbol-sort-key': ['-', 0, importance],
        },
        paint: { 'icon-color': color },
      });
      // Whether an unmatched place is a marker yet, rather than a dot.
      const marker = (dot: unknown, disc: unknown): ExpressionSpecification =>
        [
          'step',
          ['zoom'],
          dot,
          ATP_ICON_ZOOM,
          ['case', isStreet, dot, disc],
          ATP_STREET_ICON_ZOOM,
          disc,
        ] as unknown as ExpressionSpecification;
      const contextLayers: LayerSpecification[] = [
        // In OpenStreetMap, nothing to change.
        {
          ...contextBase,
          id: CONTEXT_LAYER_IDS[0]!,
          type: 'circle',
          filter: ['all', show, ['==', ['get', 'kind'], 'matched']] as FilterSpecification,
          paint: {
            'circle-color': color,
            'circle-radius': contextRadius,
            'circle-stroke-color': paper,
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], CONTEXT_MIN_ZOOM, 0.3, 16, 0.8],
          },
        },
        // Not in OpenStreetMap, no new place.
        {
          ...contextBase,
          id: CONTEXT_LAYER_IDS[1]!,
          type: 'circle',
          filter: ['all', show, ['==', ['get', 'kind'], 'unmatched']] as FilterSpecification,
          paint: {
            'circle-color': marker(color, paper),
            'circle-opacity': marker(0.45, 1),
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              0,
              0.6,
              CONTEXT_MIN_ZOOM,
              0.8,
              14,
              1,
              ATP_ICON_ZOOM - 0.01,
              1.4,
              ATP_ICON_ZOOM,
              ['case', isStreet, 1.4, 5.6],
              ATP_STREET_ICON_ZOOM - 0.01,
              ['case', isStreet, 2, 6.4],
              ATP_STREET_ICON_ZOOM,
              6.4,
            ],
            'circle-stroke-color': color,
            'circle-stroke-width': marker(0, 1.5),
          },
        },
        atpIcon(CONTEXT_ICON_LAYER_IDS[0]!, ATP_STREET_ICON_ZOOM, true),
        atpIcon(CONTEXT_ICON_LAYER_IDS[1]!, ATP_ICON_ZOOM, false),
      ];
      // On the whole map, and on a map filtered to a key large enough to
      // come as tiles, which thin out its edits too (osmdiffs#1157). A key
      // that comes as GeoJSON has all of its edits at every zoom.
      const cellSource = !filter
        ? SOURCE_ID
        : tiledKey
          ? KEY_SOURCE_ID
          : undefined;
      const cellLayers: LayerSpecification[] = cellSource
        ? [
            {
              id: COUNT_CELLS_LAYER_ID,
              source: cellSource,
              'source-layer': EDIT_COUNT_CELLS_LAYER,
              type: 'circle',
              maxzoom: DETAIL_ZOOM,
              paint: { 'circle-radius': 1, 'circle-opacity': 0, 'circle-stroke-width': 0 },
            },
          ]
        : [];
      return [
        ...cellLayers,
        ...contextLayers,
        {
          ...base,
          id: DOT_LAYER_ID,
          type: 'circle',
          filter: ['all', show, isPoint, ['!', ['has', 'part']]] as FilterSpecification,
          // The more important edits on top.
          layout: { 'circle-sort-key': importance },
          paint: {
            'circle-color': color,
            'circle-radius': dotRadius(),
            'circle-stroke-color': paper,
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 0, 0.5, ICON_MIN_ZOOM, 1.2],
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
          paint: { 'icon-color': paper },
        },
        // The outline of the selected item's element, beneath its dot: a
        // line on a paper-coloured casing, so that it reads on any
        // ground, dashed for the place a create lies inside, and a small
        // ring on a relation's member node.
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
          filter: ['all', isOutline, isPoint, ['has', 'member']] as FilterSpecification,
          paint: {
            'circle-color': 'rgba(0, 0, 0, 0)',
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 2, ICON_MIN_ZOOM, 4, 16, 5],
            'circle-stroke-color': full,
            'circle-stroke-width': 2,
          },
        },
        // The selected item: a dashed line from where AllThePlaces put
        // it, an AllThePlaces marker there, and a larger dot with its
        // icon, as in the panel's title. A place that isn't in
        // OpenStreetMap is itself a larger AllThePlaces marker, with a
        // faint one where it likely is, if its position may be a Google
        // Maps camera center.
        {
          ...selection,
          id: 'edit-selection-link',
          type: 'line',
          filter: ['==', ['get', 'part'], 'link'],
          layout: { 'line-cap': 'round' },
          paint: { 'line-color': colors.link, 'line-width': 1.5, 'line-dasharray': [2, 2] },
        },
        {
          ...selection,
          id: 'edit-selection-atp',
          type: 'circle',
          filter: ['==', ['get', 'part'], 'atp'],
          paint: {
            'circle-color': paper,
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 5, ICON_MIN_ZOOM, 9, 16, 10.5],
            'circle-stroke-color': full,
            'circle-stroke-width': 2,
            'circle-stroke-opacity': likelyOpacity,
          },
        },
        {
          ...selection,
          id: 'edit-selection-atp-icon',
          type: 'symbol',
          filter: ['all', ['==', ['get', 'part'], 'atp'], ['!=', ['get', 'icon'], '']] as FilterSpecification,
          layout: {
            'icon-image': ['concat', `${SPRITE_ID}:`, ['get', 'icon']],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 0, 0.5, ICON_MIN_ZOOM, 0.75, 16, 0.85],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          },
          paint: { 'icon-color': full, 'icon-opacity': likelyOpacity },
        },
        {
          ...selection,
          id: 'edit-selection-dot',
          type: 'circle',
          filter: isSelectedPoint,
          paint: {
            'circle-color': ['case', isAtpOnly, paper, full],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 0, 7, ICON_MIN_ZOOM, 12, 16, 14],
            'circle-stroke-color': ['case', isAtpOnly, full, paper],
            'circle-stroke-width': ['case', isAtpOnly, 3, 2.5],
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
          paint: { 'icon-color': ['case', isAtpOnly, full, paper] },
        },
      ];
    },
  };
}
