// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the edit does with each tag, for the edit panel's tag sheet
// (osmdiffs-app#52, sheetRows.ts): one row per entry of an edit's
// `changes`, checked against the element as it is on OpenStreetMap now,
// when that is known. A later editor adds a
// decision and an editable value to each row, without changing this.

import type { TagChange } from '../../lib/data/editsTiles.ts';

export type TagState =
  // OpenStreetMap has no such tag; the edit adds it.
  | 'add'
  // The edit replaces OpenStreetMap's value.
  | 'change'
  // The edit removes the tag.
  | 'remove'
  // AllThePlaces disagrees, but only a person can decide.
  | 'review'
  // OpenStreetMap has the suggested value already.
  | 'done'
  // Someone changed the tag on OpenStreetMap since the run.
  | 'conflict';

export interface TagRow {
  key: string;
  state: TagState;
  // OpenStreetMap's value now: the live tag if known, else the one the
  // edit was made for. Null for no tag.
  osm: string | null;
  // For a conflict: the value the edit was made for, which is gone.
  then?: string | null;
  // The suggested value; null removes the tag. Undefined for a review,
  // which suggests nothing.
  proposed?: string | null;
  // For a review: AllThePlaces' value.
  atp?: string;
  reason: string;
  // False when the pipeline doesn't pre-approve the change
  // (brawer/osmdiffs#1175); see plan.ts.
  approved?: false;
}

// The live tags, when the element was fetched from the OpenStreetMap API.
export function tagRows(changes: readonly TagChange[], live: Record<string, string> | undefined): TagRow[] {
  return changes.map((change) => {
    const { key, reason } = change;
    const then = change.old;
    const now = live ? (live[key] ?? null) : then;
    const row = ((): TagRow => {
      if (reason === 'needs_review') {
        const row: TagRow = { key, state: 'review', osm: now, reason };
        if (change.atp !== undefined) row.atp = change.atp;
        return row;
      }
      if (live && now === change.new) return { key, state: 'done', osm: now, proposed: change.new, reason };
      const base: TagState = then === null ? 'add' : change.new === null ? 'remove' : 'change';
      if (live && now !== then) return { key, state: 'conflict', osm: now, then, proposed: change.new, reason };
      return { key, state: base, osm: now, proposed: change.new, reason };
    })();
    if (change.approved === false) row.approved = false;
    return row;
  });
}

// "amenity=pharmacy" lines, as JOSM and iD's text view take them.
export function tagsAsText(tags: Record<string, string>): string {
  return Object.entries(tags)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

// ---- Wikidata IDs ----

export const QID = /^Q[1-9][0-9]*$/;

// A value, or one part of a ;-list, that is a web address.
export const URL_LIKE = /^https?:\/\/[^\s/]+\.[^\s]*$/i;

// The Wikidata IDs in a value, such as "Q1;Q2".
export function qidsIn(value: string | null | undefined): string[] {
  return value ? value.split(';').map((v) => v.trim()).filter((v) => QID.test(v)) : [];
}

// Whether a warning about a key, such as "email", concerns a tag, which
// may be its "contact:email" form.
export function concerns(warnedKeys: ReadonlySet<string>, tag: string): boolean {
  const bare = (key: string) => key.replace(/^contact:/, '');
  return [...warnedKeys].some((k) => bare(k) === bare(tag));
}
