// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Everything the app knows about the format of edits.pmtiles, as
// described in https://github.com/brawer/osmdiffs/blob/main/docs/outputs/EDITS_TILES.md.
// Like conflated.pmtiles, the pipeline calls it a visualization aid whose
// shape may change without notice, so its layer and property names live
// here: a format change should touch this file and no other.
//
// In short: a layer `edits` with one point per suggested edit. At z0–12
// ("overview") a point has only `icon`, `class`, `action`, `topic` and
// `importance`, and the coarsest zooms keep only the most important
// edits. At z13–14 ("detail") it also has the edit's `id`, `topics`,
// `changes`, `sources` and, for a modify, `osm:type`/`osm:id`/
// `osm:version`; where AllThePlaces put the place 5 m or more away, a
// `part: "link"` line runs from there to the point.
//
// A second layer, `context`, from z10 on, has the AllThePlaces features
// that led to no edit: `kind: "matched"` at the OpenStreetMap feature,
// and `kind: "unmatched"` at the AllThePlaces position.

import { VectorTile } from '@mapbox/vector-tile';
import type { Geometry } from 'geojson';
import { PbfReader } from 'pbf';
import { PMTiles } from 'pmtiles';

export const EDITS_LAYER = 'edits';
export const CONTEXT_LAYER = 'context';
export const SOURCE_LAYERS = [CONTEXT_LAYER, EDITS_LAYER] as const;

// The first zoom with every property; below it, the overview.
export const DETAIL_ZOOM = 13;
// The first zoom of the context layer.
export const CONTEXT_MIN_ZOOM = 10;

// The broad kinds of place that the dots are coloured by, as
// edits.pmtiles names them, most common first. An empty or unknown
// `class` is drawn as "other".
export const EDIT_CLASSES = [
  'shopping',
  'services',
  'food',
  'infrastructure',
  'health',
  'leisure',
  'lodging',
  'tree',
] as const;
export type EditClass = (typeof EDIT_CLASSES)[number];
export type ClassKey = EditClass | 'other';
export const CLASS_KEYS: readonly ClassKey[] = [...EDIT_CLASSES, 'other'];

export function classKey(value: unknown): ClassKey {
  return typeof value === 'string' && (EDIT_CLASSES as readonly string[]).includes(value)
    ? (value as EditClass)
    : 'other';
}

export type Properties = Record<string, string | number | boolean>;

// A decoded tile feature.
export interface TileFeature {
  layer: string;
  properties: Properties;
  // Decodes the geometry into longitude and latitude; only called for
  // the few features a lookup is interested in.
  geometry: () => Geometry;
}

export function decodeTile(data: ArrayBuffer | Uint8Array, x: number, y: number, z: number): TileFeature[] {
  const tile = new VectorTile(new PbfReader(data instanceof Uint8Array ? data : new Uint8Array(data)));
  const features: TileFeature[] = [];
  for (const name of SOURCE_LAYERS) {
    const layer = tile.layers[name];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      features.push({ layer: name, properties: feature.properties, geometry: () => feature.toGeoJSON(x, y, z).geometry });
    }
  }
  return features;
}

// The `icon` of an edit, a Maki or Temaki name such as `maki-cafe`, or
// undefined for none.
export function iconOf(props: Properties): string | undefined {
  const icon = props.icon;
  return typeof icon === 'string' && icon !== '' ? icon : undefined;
}

// One opened edits.pmtiles archive, shared by the map's `pmtiles://`
// source and, later, the lookups of a clicked edit.
export class EditsTiles {
  readonly archive: PMTiles;

  constructor(url: string) {
    this.archive = new PMTiles(url);
  }

  get sourceUrl(): string {
    return `pmtiles://${this.archive.source.getKey()}`;
  }
}
