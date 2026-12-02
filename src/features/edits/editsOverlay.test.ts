// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import { basemapStyle } from '../../map/basemapStyle.ts';
import { fallbackMapColors } from '../../map/mapColors.ts';
import { overlaySprite } from '../../map/overlay.ts';
import { classFilter, editsOverlay, ICON_LAYER_ID, INTERACTIVE_LAYER_IDS, SPRITE_ID } from './editsOverlay.ts';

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
