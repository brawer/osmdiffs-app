// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// How many edits of each class are in view, for the legend. Below
// DETAIL_ZOOM, the overview holds only some of the edits: the most
// important ones at z0–3, and fewer where tiles are dense. So there the
// legend adds up the edit count cells, which count every edit (osmdiffs#1156),
// as do those of a key that comes as tiles (osmdiffs#1157). From
// DETAIL_ZOOM on, and on a map filtered to a key that comes as GeoJSON,
// every edit is drawn, so it counts the dots.

import type * as maplibregl from 'maplibre-gl';
import { useEffect, useState } from 'react';
import { classKey, DETAIL_ZOOM } from '../../lib/data/editsTiles.ts';
import { COUNT_CELLS_LAYER_ID, DOT_LAYER_ID } from './editsOverlay.ts';

// What counting needs of a rendered feature.
type Feature = Pick<maplibregl.MapGeoJSONFeature, 'properties' | 'geometry'>;

function pointKey(g: GeoJSON.Geometry): string {
  return g.type === 'Point' ? `${g.coordinates[0]!.toFixed(6)},${g.coordinates[1]!.toFixed(6)}` : '';
}

// One key per edit: a point near a tile edge shows up in each tile that
// buffers it. The overview has no ids, so there it is the point itself.
function editKey(feature: Feature): string {
  const p = feature.properties;
  if (typeof p.id === 'string') return p.id;
  return `${p.class}|${p.action}|${p.importance}|${pointKey(feature.geometry)}`;
}

export function countDots(features: Iterable<Feature>): Record<string, number> {
  const seen = new Set<string>();
  const counts: Record<string, number> = {};
  for (const feature of features) {
    const key = editKey(feature);
    if (seen.has(key)) continue;
    seen.add(key);
    const c = classKey(feature.properties.class);
    counts[c] = (counts[c] ?? 0) + 1;
  }
  return counts;
}

// Adds up the edit count cells of the tiles at `tileZoom`. While the map
// changes zoom, it may still draw tiles of another zoom beside them,
// whose cells count the same edits again; so only one zoom counts, the
// one of the tiles in view, or else the one with the most cells. Returns
// undefined if there are no cells, as in an archive without them.
export function countCells(features: Iterable<Feature>, tileZoom: number): Record<string, number> | undefined {
  const byZoom = new Map<number, Map<string, Feature>>();
  for (const feature of features) {
    const z = feature.properties.z;
    if (typeof z !== 'number') continue;
    let cells = byZoom.get(z);
    if (!cells) byZoom.set(z, (cells = new Map()));
    // A cell near a tile edge shows up in each tile that buffers it.
    cells.set(pointKey(feature.geometry), feature);
  }
  let cells = byZoom.get(tileZoom);
  if (!cells) {
    for (const other of byZoom.values()) if (!cells || other.size > cells.size) cells = other;
  }
  if (!cells) return undefined;
  const counts: Record<string, number> = {};
  for (const cell of cells.values()) {
    for (const [key, value] of Object.entries(cell.properties)) {
      if (key === 'z' || typeof value !== 'number') continue;
      const c = classKey(key);
      counts[c] = (counts[c] ?? 0) + value;
    }
  }
  return counts;
}

export function countEdits(map: maplibregl.Map): Record<string, number> {
  if (!map.getLayer(DOT_LAYER_ID)) return {};
  const zoom = map.getZoom();
  if (zoom < DETAIL_ZOOM && map.getLayer(COUNT_CELLS_LAYER_ID)) {
    const cells = countCells(map.queryRenderedFeatures({ layers: [COUNT_CELLS_LAYER_ID] }), Math.floor(zoom));
    if (cells) return cells;
  }
  return countDots(map.queryRenderedFeatures({ layers: [DOT_LAYER_ID] }));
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
