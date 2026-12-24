// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Where the edit panel's footer opens an edit in an editor.

import type { ContextRecord, EditRecord } from '../../lib/data/editsTiles.ts';
import type { PlannedChange } from './plan.ts';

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

// The `addtags` value for the changes the mapper chose on the tag sheet
// (planOf in plan.ts): what to add or change, and for a removal, the
// key with an empty value, which JOSM removes once the mapper ticks it.
// JOSM splits tags at "|", so a key or value with one can't be passed.
export function josmAddTags(plan: readonly PlannedChange[]): { addtags: string; skipped: string[] } {
  const tags: string[] = [];
  const skipped: string[] = [];
  for (const change of plan) {
    const value = change.to ?? '';
    // JOSM trims values, and treats an empty one as a removal.
    if (/[|=]/.test(change.key) || value.includes('|') || (change.to !== null && value.trim() !== value)) {
      skipped.push(change.key);
      continue;
    }
    tags.push(`${change.key}=${value}`);
  }
  return { addtags: tags.join('|'), skipped };
}

// The changes as "key=value" lines, as JOSM and iD's text view take
// them; a removal as "key=", which both read as removing the tag.
export function changesAsText(plan: readonly PlannedChange[]): string {
  return plan.map((c) => `${c.key}=${c.to ?? ''}`).join('\n');
}

// A matched place that led to no edit, as an edit with no changes, so
// that the footer can open it in an editor too (osmdiffs-app#110).
// Undefined for a place that OpenStreetMap lacks.
export function contextAsEdit(record: ContextRecord): EditRecord | undefined {
  if (record.kind !== 'matched' || !record.osm) return undefined;
  const edit: EditRecord = {
    id: `context/${record.osm.type}/${record.osm.id}`,
    action: 'modify',
    class: record.class,
    importance: 0,
    position: record.position,
    osm: record.osm,
    changes: [],
    warnings: [],
    sources: record.spider ? [{ spider: record.spider }] : [],
    detail: record.detail,
  };
  if (record.icon) edit.icon = record.icon;
  return edit;
}

// For a modify, load the element with the chosen changes, which JOSM
// shows in a dialog for the mapper to review before it applies any;
// then set the changeset tags, which only load_and_zoom and zoom take,
// and which need the data layer the first request makes. For a new
// place, load the area around it; its tags are for the mapper to add.
export function josmRequests(record: EditRecord, plan: readonly PlannedChange[]): JosmRequests {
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
  const { addtags, skipped } = josmAddTags(plan);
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
