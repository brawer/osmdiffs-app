// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// How many edits of each class the edits map currently draws, for the
// legend. Like the matches map's legend, it counts what is rendered: at
// low zoom, the tiles hold only the most important edits.

import type * as maplibregl from 'maplibre-gl';
import { classKey } from '../../lib/data/editsTiles.ts';
import { DOT_LAYER_ID } from './editsOverlay.ts';

// One key per edit: a point near a tile edge shows up in each tile that
// buffers it. The overview has no ids, so there it is the point itself.
function editKey(feature: maplibregl.MapGeoJSONFeature): string {
  const p = feature.properties;
  if (typeof p.id === 'string') return p.id;
  const g = feature.geometry;
  const at = g.type === 'Point' ? `${g.coordinates[0]!.toFixed(6)},${g.coordinates[1]!.toFixed(6)}` : '';
  return `${p.class}|${p.action}|${p.importance}|${at}`;
}

export function countEdits(map: maplibregl.Map): Record<string, number> {
  if (!map.getLayer(DOT_LAYER_ID)) return {};
  const seen = new Set<string>();
  const counts: Record<string, number> = {};
  for (const feature of map.queryRenderedFeatures({ layers: [DOT_LAYER_ID] })) {
    const key = editKey(feature);
    if (seen.has(key)) continue;
    seen.add(key);
    const c = classKey(feature.properties.class);
    counts[c] = (counts[c] ?? 0) + 1;
  }
  return counts;
}
