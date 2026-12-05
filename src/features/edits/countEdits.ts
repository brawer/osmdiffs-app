// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// How many edits of each class the edits map currently draws, for the
// legend. It counts what is rendered, not what exists: at low zoom, the
// tiles hold only the most important edits, so the legend says "in view".

import type * as maplibregl from 'maplibre-gl';
import { useEffect, useState } from 'react';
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

// The counts of the edits in view, whenever the map has finished drawing.
export function useEditCounts(map: maplibregl.Map | null): Record<string, number> {
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!map) return;
    // 'idle' fires once the map has finished drawing after a move or a
    // style change, which is when the count can change.
    const update = () => setCounts(countEdits(map));
    map.on('idle', update);
    return () => {
      map.off('idle', update);
    };
  }, [map]);
  return counts;
}
