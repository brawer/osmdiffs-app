// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { PMTiles } from 'pmtiles';
import { describe, expect, it } from 'vitest';
import { basemapStyle } from '../../map/basemapStyle.ts';
import { fallbackMapColors } from '../../map/mapColors.ts';
import { overlaySprite } from '../../map/overlay.ts';
import {
  classFilter,
  CONTEXT_LAYER_IDS,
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
  showContext: false,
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
  it('is a valid MapLibre style, with and without hidden classes and context', () => {
    expect(validateStyleMin(fullStyle())).toEqual([]);
    const other = editsOverlay({ ...options, hidden: new Set(['food', 'other'] as const), showContext: true });
    expect(validateStyleMin(fullStyle(other))).toEqual([]);
  });

  it('refers to icons in its own sprite', () => {
    const overlay = editsOverlay(options);
    expect(overlay.sprites).toEqual([{ id: SPRITE_ID, url: options.spriteUrl }]);
    const icons = overlay.layers(fallbackMapColors()).find((l) => l.id === ICON_LAYER_ID);
    expect(icons?.type === 'symbol' && icons.layout?.['icon-image']).toEqual(['concat', 'edits:', ['get', 'icon']]);
  });

  it('only lets the context be clicked while it is shown', () => {
    expect(editsOverlay(options).interactiveLayerIds).toEqual(INTERACTIVE_LAYER_IDS);
    expect(editsOverlay({ ...options, showContext: true }).interactiveLayerIds.length).toBeGreaterThan(
      INTERACTIVE_LAYER_IDS.length,
    );
  });

  it('draws a selected edit, with a line from where AllThePlaces put it', () => {
    const selected = { position: [8.54, 47.37], atpPosition: [8.541, 47.371], action: 'create', class: 'food', icon: 'maki-cafe' };
    const overlay = editsOverlay({ ...options, selected });
    expect(validateStyleMin(fullStyle(overlay))).toEqual([]);
    const data = (overlay.sources['edit-selection'] as { data: GeoJSON.FeatureCollection }).data;
    expect(data.features.map((f) => f.geometry.type)).toEqual(['LineString', 'Point', 'Point']);
  });

  const collection = {
    type: 'FeatureCollection' as const,
    features: [
      {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [8.5, 47.4] as [number, number] },
        properties: { id: 'a', action: 'modify', topics: 'contact', icon: 'maki-shop', class: 'shopping', importance: 1 },
      },
    ],
    context: [
      {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [8.6, 47.3] as [number, number] },
        properties: { fid: 7, kind: 'unmatched', reason: 'too_far', class: 'shopping', importance: 0.5 },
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
      // Beneath the edits, at every zoom.
      const context = layers.filter((l) => 'source' in l && l.source === KEY_CONTEXT_SOURCE_ID);
      expect(context.map((l) => l.id)).toEqual(CONTEXT_LAYER_IDS);
      expect(context.every((l) => l.minzoom === undefined && l.layout?.visibility === 'visible')).toBe(true);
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
      [CONTEXT_LAYER_IDS[0], 'context', undefined],
      [CONTEXT_LAYER_IDS[1], 'context', undefined],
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
