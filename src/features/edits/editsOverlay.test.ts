// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { PMTiles } from 'pmtiles';
import { describe, expect, it } from 'vitest';
import { basemapStyle } from '../../map/basemapStyle.ts';
import { fallbackMapColors } from '../../map/mapColors.ts';
import { overlaySprite } from '../../map/overlay.ts';
import {
  ATP_ICON_ZOOM,
  ATP_STREET_ICON_ZOOM,
  classFilter,
  COUNT_CELLS_LAYER_ID,
  CONTEXT_ICON_LAYER_IDS,
  CONTEXT_LAYER_IDS,
  DOT_LAYER_ID,
  editsOverlay,
  ICON_LAYER_ID,
  ICON_MIN_ZOOM,
  INTERACTIVE_LAYER_IDS,
  KEY_CONTEXT_SOURCE_ID,
  KEY_SOURCE_ID,
  SOURCE_ID,
  SPRITE_ID,
} from './editsOverlay.ts';

const options = {
  sourceUrl: 'pmtiles://https://example.org/edits.pmtiles',
  spriteUrl: 'https://example.org/sprites/edits',
  hidden: new Set<never>(),
};

function fullStyle(overlay = editsOverlay(options)) {
  const style = basemapStyle();
  return {
    ...style,
    sprite: overlaySprite(overlay)!,
    sources: { ...style.sources, ...overlay.sources },
    layers: [...style.layers, ...overlay.layers(fallbackMapColors())],
  };
}

describe('editsOverlay', () => {
  it('is a valid MapLibre style, with and without hidden classes', () => {
    expect(validateStyleMin(fullStyle())).toEqual([]);
    const other = editsOverlay({ ...options, hidden: new Set(['food', 'other'] as const) });
    expect(validateStyleMin(fullStyle(other))).toEqual([]);
  });

  it('draws the edit count cells invisibly beneath everything, for counting below the detail', () => {
    const layers = editsOverlay(options).layers(fallbackMapColors());
    const cells = layers.find((l) => l.id === COUNT_CELLS_LAYER_ID);
    expect(cells).toMatchObject({ source: SOURCE_ID, 'source-layer': 'edit_count_cells', type: 'circle', maxzoom: 13 });
    expect(cells && 'paint' in cells && cells.paint).toMatchObject({ 'circle-opacity': 0 });
    expect(layers.findIndex((l) => l.id === COUNT_CELLS_LAYER_ID)).toBeLessThan(
      layers.findIndex((l) => l.id === DOT_LAYER_ID),
    );
    expect(editsOverlay(options).interactiveLayerIds).not.toContain(COUNT_CELLS_LAYER_ID);
    // A key that comes as GeoJSON has every one of its edits at every zoom.
    const filtered = editsOverlay({ ...options, filter: { data: undefined } }).layers(fallbackMapColors());
    expect(filtered.map((l) => l.id)).not.toContain(COUNT_CELLS_LAYER_ID);
  });

  it('counts a key that comes as tiles from its own edit count cells', () => {
    const data = {
      format: 'pmtiles' as const,
      archive: new PMTiles('https://example.org/edits-by-key.zip'),
      sourceUrl: 'pmtiles://https://example.org/edits-by-key.zip@1234',
      bbox: undefined,
    };
    const layers = editsOverlay({ ...options, filter: { data } }).layers(fallbackMapColors());
    expect(layers.find((l) => l.id === COUNT_CELLS_LAYER_ID)).toMatchObject({
      source: KEY_SOURCE_ID,
      'source-layer': 'edit_count_cells',
      maxzoom: 13,
    });
  });

  it('refers to icons in its own sprite', () => {
    const overlay = editsOverlay(options);
    expect(overlay.sprites).toEqual([{ id: SPRITE_ID, url: options.spriteUrl }]);
    const icons = overlay.layers(fallbackMapColors()).find((l) => l.id === ICON_LAYER_ID);
    expect(icons?.type === 'symbol' && icons.layout?.['icon-image']).toEqual(['concat', 'edits:', ['get', 'icon']]);
  });

  it('leaves the places with no edit out, unless it is filtered', () => {
    const all = editsOverlay(options);
    expect(all.interactiveLayerIds).toEqual(INTERACTIVE_LAYER_IDS);
    const ids = all.layers(fallbackMapColors()).map((l) => l.id);
    for (const id of [...CONTEXT_LAYER_IDS, ...CONTEXT_ICON_LAYER_IDS]) expect(ids).not.toContain(id);
  });

  it('draws a create like a modify, and no lines to AllThePlaces until something is selected', () => {
    const layers = editsOverlay(options).layers(fallbackMapColors());
    const dot = layers.find((l) => l.id === DOT_LAYER_ID);
    expect(JSON.stringify(dot?.paint)).not.toContain('action');
    const icon = layers.find((l) => l.id === ICON_LAYER_ID);
    expect(JSON.stringify(icon?.paint)).not.toContain('action');
    expect(layers.filter((l) => l.type === 'line' && 'source' in l && l.source !== 'edit-selection')).toEqual([]);
  });

  it('draws a place that is not in OpenStreetMap as a dot, and as a marker once there is room', () => {
    const layers = editsOverlay({ ...options, filter: { data: undefined } }).layers(fallbackMapColors());
    const unmatched = layers.find((l) => l.id === CONTEXT_LAYER_IDS[1]);
    const stroke = unmatched?.type === 'circle' ? unmatched.paint?.['circle-stroke-width'] : undefined;
    expect(stroke).toEqual(['step', ['zoom'], 0, ATP_ICON_ZOOM, ['case', expect.anything(), 0, 1.5], ATP_STREET_ICON_ZOOM, 1.5]);
    expect(layers.find((l) => l.id === CONTEXT_ICON_LAYER_IDS[0])?.minzoom).toBe(ATP_STREET_ICON_ZOOM);
    expect(layers.find((l) => l.id === CONTEXT_ICON_LAYER_IDS[1])?.minzoom).toBe(ATP_ICON_ZOOM);
  });

  it('draws a selected place that is not in OpenStreetMap as an AllThePlaces marker', () => {
    const selected = { position: [8.54, 47.37], action: 'create', class: 'food', icon: 'maki-cafe', atpOnly: true };
    const overlay = editsOverlay({ ...options, selected });
    expect(validateStyleMin(fullStyle(overlay))).toEqual([]);
    const data = (overlay.sources['edit-selection'] as { data: GeoJSON.FeatureCollection }).data;
    expect(data.features.map((f) => f.properties?.atpOnly)).toEqual([true]);
  });

  it('draws a selected edit, with a line from where AllThePlaces put it', () => {
    const selected = { position: [8.54, 47.37], atpPosition: [8.541, 47.371], action: 'create', class: 'food', icon: 'maki-cafe' };
    const overlay = editsOverlay({ ...options, selected });
    expect(validateStyleMin(fullStyle(overlay))).toEqual([]);
    const data = (overlay.sources['edit-selection'] as { data: GeoJSON.FeatureCollection }).data;
    expect(data.features.map((f) => f.geometry.type)).toEqual(['LineString', 'Point', 'Point']);
  });

  it('draws a faint marker where a place missing from OpenStreetMap likely is', () => {
    const selected = { position: [8.54, 47.37], likelyPosition: [8.5422, 47.37], action: 'create', atpOnly: true };
    const overlay = editsOverlay({ ...options, selected });
    expect(validateStyleMin(fullStyle(overlay))).toEqual([]);
    const data = (overlay.sources['edit-selection'] as { data: GeoJSON.FeatureCollection }).data;
    expect(data.features.map((f) => [f.geometry.type, f.properties?.part, f.properties?.likely])).toEqual([
      ['LineString', 'link', undefined],
      ['Point', 'atp', true],
      ['Point', undefined, undefined],
    ]);
  });

  const collection = {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [8.5, 47.4] as [number, number] },
        properties: { id: 'a', action: 'modify', icon: 'maki-shop', class: 'shopping', importance: 1 },
      },
    ],
    context: [
      {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [8.6, 47.3] as [number, number] },
        properties: { fid: 7, kind: 'unmatched', class: 'shopping', importance: 0.5 },
      },
    ],
  };

  it('draws one key from its GeoJSON, edits over context places, without the tiles', () => {
    for (const data of [{ format: 'geojson' as const, collection }, undefined]) {
      const overlay = editsOverlay({ ...options, filter: { data } });
      expect(validateStyleMin(fullStyle(overlay))).toEqual([]);
      expect(Object.keys(overlay.sources)).not.toContain(SOURCE_ID);
      expect(overlay.interactiveLayerIds).toEqual([...INTERACTIVE_LAYER_IDS, ...CONTEXT_LAYER_IDS]);
      const layers = overlay.layers(fallbackMapColors());
      expect(layers.filter((l) => 'source' in l && l.source === SOURCE_ID)).toEqual([]);
      expect(layers.filter((l) => 'source' in l && l.source === KEY_SOURCE_ID).map((l) => l.id)).toEqual(
        INTERACTIVE_LAYER_IDS,
      );
      // Beneath the edits, at every zoom; their icons once there's room.
      const context = layers.filter((l) => 'source' in l && l.source === KEY_CONTEXT_SOURCE_ID);
      expect(context.map((l) => l.id)).toEqual([...CONTEXT_LAYER_IDS, ...CONTEXT_ICON_LAYER_IDS]);
      expect(context.filter((l) => l.type === 'circle').every((l) => l.minzoom === undefined)).toBe(true);
      expect(layers.findIndex((l) => l.id === CONTEXT_LAYER_IDS[1])).toBeLessThan(
        layers.findIndex((l) => l.id === INTERACTIVE_LAYER_IDS[0]),
      );
    }
    const overlay = editsOverlay({ ...options, filter: { data: { format: 'geojson', collection } } });
    const data = (id: string) => (overlay.sources[id] as { data: GeoJSON.FeatureCollection }).data;
    expect(data(KEY_SOURCE_ID).features).toEqual(collection.features);
    expect(data(KEY_CONTEXT_SOURCE_ID).features).toEqual(collection.context);
  });

  it('draws one key from its tiles, both layers from one source', () => {
    const data = {
      format: 'pmtiles' as const,
      archive: new PMTiles('https://example.org/edits-by-key.zip'),
      sourceUrl: 'pmtiles://https://example.org/edits-by-key.zip@1234',
      bbox: undefined,
    };
    const overlay = editsOverlay({ ...options, filter: { data } });
    expect(validateStyleMin(fullStyle(overlay))).toEqual([]);
    expect(overlay.sources[KEY_SOURCE_ID]).toEqual({ type: 'vector', url: data.sourceUrl });
    expect(Object.keys(overlay.sources)).not.toContain(KEY_CONTEXT_SOURCE_ID);
    const layers = overlay.layers(fallbackMapColors()).filter((l) => 'source' in l && l.source === KEY_SOURCE_ID);
    expect(layers.map((l) => [l.id, 'source-layer' in l ? l['source-layer'] : undefined, l.minzoom])).toEqual([
      [COUNT_CELLS_LAYER_ID, 'edit_count_cells', undefined],
      [CONTEXT_LAYER_IDS[0], 'context', undefined],
      [CONTEXT_LAYER_IDS[1], 'context', undefined],
      [CONTEXT_ICON_LAYER_IDS[0], 'context', ATP_STREET_ICON_ZOOM],
      [CONTEXT_ICON_LAYER_IDS[1], 'context', ATP_ICON_ZOOM],
      [INTERACTIVE_LAYER_IDS[0], 'edits', undefined],
      [INTERACTIVE_LAYER_IDS[1], 'edits', ICON_MIN_ZOOM],
    ]);
  });
});

describe('classFilter', () => {
  it('lets everything through when nothing is hidden', () => {
    expect(classFilter(new Set())).toEqual(['all', true]);
  });

  it('hides known classes by name, and "other" as anything unknown', () => {
    const filter = classFilter(new Set(['food', 'other'] as const));
    expect(filter).toContainEqual(['!', ['in', ['get', 'class'], ['literal', ['food']]]]);
    expect(JSON.stringify(filter)).toContain('"in",["get","class"],["literal",["shopping"');
  });
});
