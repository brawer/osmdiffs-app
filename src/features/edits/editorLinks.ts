// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Where the edit panel's footer opens an edit in an editor.

import type { EditRecord } from '../../lib/data/editsTiles.ts';
import type { TagRow } from './tagDiff.ts';

const JOSM = 'http://127.0.0.1:8111';

// What JOSM puts on the changeset (osmdiffs-app#105). JOSM keeps one
// set of changeset tags per layer, and each link replaces them, so a
// mapper who fixes several places before uploading gets the values of
// the last one: they say what all OSMDiffs edits have in common, not
// what this one edit does. The mapper can change them before uploading.
export const JOSM_CHANGESET = {
  comment: 'Update places from AllThePlaces, checked with OSMDiffs',
  source: 'AllThePlaces',
  hashtags: '#osmdiffs',
} as const;

export function idUrl(record: EditRecord): string {
  if (record.osm) return `https://www.openstreetmap.org/edit?editor=id&${record.osm.type}=${record.osm.id}`;
  const [lng, lat] = record.position as [number, number];
  return `https://www.openstreetmap.org/edit?editor=id#map=20/${lat.toFixed(6)}/${lng.toFixed(6)}`;
}

// The requests that open an edit in JOSM's remote control, to be sent
// one after the other, each once the one before has been answered.
export interface JosmRequests {
  urls: string[];
  // Keys of suggestions that JOSM can't take in a link, which the mapper
  // has to add by hand (Copy tags has them).
  skipped: string[];
}

function query(params: [string, string][]): string {
  return params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

// The `addtags` value for an edit's open suggestions: what to add or
// change, and for a removal, the key with an empty value, which JOSM
// removes once the mapper ticks it. Reviews suggest nothing, and done or
// conflicting tags are left as they are, as in tagsAfter. JOSM splits
// tags at "|", so a key or value with one can't be passed.
export function josmAddTags(rows: readonly TagRow[]): { addtags: string; skipped: string[] } {
  const tags: string[] = [];
  const skipped: string[] = [];
  for (const row of rows) {
    if (row.state !== 'add' && row.state !== 'change' && row.state !== 'remove') continue;
    if (row.proposed === undefined) continue;
    const value = row.proposed ?? '';
    // JOSM trims values, and treats an empty one as a removal.
    if (/[|=]/.test(row.key) || value.includes('|') || (row.proposed !== null && value.trim() !== value)) {
      skipped.push(row.key);
      continue;
    }
    tags.push(`${row.key}=${value}`);
  }
  return { addtags: tags.join('|'), skipped };
}

// For a modify, load the element with the suggested tags, which JOSM
// shows in a dialog for the mapper to review before it applies any;
// then set the changeset tags, which only load_and_zoom and zoom take,
// and which need the data layer the first request makes. For a new
// place, load the area around it; its tags are for the mapper to add.
export function josmRequests(record: EditRecord, rows: readonly TagRow[]): JosmRequests {
  const [lng, lat] = record.position as [number, number];
  const d = 0.0005;
  const bbox: [string, string][] = [
    ['left', String(lng - d)],
    ['right', String(lng + d)],
    ['bottom', String(lat - d)],
    ['top', String(lat + d)],
  ];
  const changeset: [string, string][] = [
    ['changeset_comment', JOSM_CHANGESET.comment],
    ['changeset_source', JOSM_CHANGESET.source],
    ['changeset_hashtags', JOSM_CHANGESET.hashtags],
  ];
  if (!record.osm) {
    return { urls: [`${JOSM}/load_and_zoom?${query([...bbox, ...changeset])}`], skipped: [] };
  }
  const object = `${record.osm.type[0]}${record.osm.id}`;
  const { addtags, skipped } = josmAddTags(rows);
  const load: [string, string][] = [
    ['new_layer', 'false'],
    ['objects', object],
  ];
  if (addtags) load.push(['addtags', addtags]);
  return {
    urls: [
      `${JOSM}/load_object?${query(load)}`,
      `${JOSM}/zoom?${query([...bbox, ['select', `${record.osm.type}${record.osm.id}`], ...changeset])}`,
    ],
    skipped,
  };
}
