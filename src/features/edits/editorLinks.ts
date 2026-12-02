// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Where the edit panel's footer opens an edit in an editor.

import type { EditRecord } from '../../lib/data/editsTiles.ts';

const JOSM = 'http://127.0.0.1:8111';

export function idUrl(record: EditRecord): string {
  if (record.osm) return `https://www.openstreetmap.org/edit?editor=id&${record.osm.type}=${record.osm.id}`;
  const [lng, lat] = record.position as [number, number];
  return `https://www.openstreetmap.org/edit?editor=id#map=20/${lat.toFixed(6)}/${lng.toFixed(6)}`;
}

// JOSM's remote control: load the element, or for a new place, the area
// around it.
export function josmUrl(record: EditRecord): string {
  if (record.osm) return `${JOSM}/load_object?new_layer=false&objects=${record.osm.type[0]}${record.osm.id}`;
  const [lng, lat] = record.position as [number, number];
  const d = 0.0005;
  return `${JOSM}/load_and_zoom?left=${lng - d}&right=${lng + d}&bottom=${lat - d}&top=${lat + d}`;
}
