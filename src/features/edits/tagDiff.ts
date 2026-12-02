// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The row model behind the edit panel's tag cards (osmdiffs-app#52): one
// row per entry of an edit's `changes`, checked against the element as it
// is on OpenStreetMap now, when that is known. A later editor adds a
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
}

// The live tags, when the element was fetched from the OpenStreetMap API.
export function tagRows(changes: readonly TagChange[], live: Record<string, string> | undefined): TagRow[] {
  return changes.map((change) => {
    const { key, reason } = change;
    const then = change.old;
    const now = live ? (live[key] ?? null) : then;
    if (reason === 'needs_review') {
      const row: TagRow = { key, state: 'review', osm: now, reason };
      if (change.atp !== undefined) row.atp = change.atp;
      return row;
    }
    if (live && now === change.new) return { key, state: 'done', osm: now, reason };
    const base: TagState = then === null ? 'add' : change.new === null ? 'remove' : 'change';
    if (live && now !== then) return { key, state: 'conflict', osm: now, then, proposed: change.new, reason };
    return { key, state: base, osm: now, proposed: change.new, reason };
  });
}

// The tags the edit doesn't touch, from the live element.
export function unchangedTags(changes: readonly TagChange[], live: Record<string, string>): [string, string][] {
  const touched = new Set(changes.map((c) => c.key));
  return Object.entries(live)
    .filter(([key]) => !touched.has(key))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

// The element's tags once the edit is applied: the live tags (none for a
// create) with every suggestion that is still open. A review suggests
// nothing, and a tag changed since the run is left as it is now.
export function tagsAfter(rows: readonly TagRow[], live: Record<string, string> | undefined): Record<string, string> {
  const tags: Record<string, string> = { ...live };
  for (const row of rows) {
    if (row.state === 'review' || row.state === 'conflict' || row.state === 'done') continue;
    if (row.proposed === null) delete tags[row.key];
    else if (row.proposed !== undefined) tags[row.key] = row.proposed;
  }
  return tags;
}

// "amenity=pharmacy" lines, as JOSM and iD's text view take them.
export function tagsAsText(tags: Record<string, string>): string {
  return Object.entries(tags)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

export interface RowCounts {
  open: number;
  done: number;
  review: number;
  conflict: number;
}

export function countRows(rows: readonly TagRow[]): RowCounts {
  const counts: RowCounts = { open: 0, done: 0, review: 0, conflict: 0 };
  for (const row of rows) {
    if (row.state === 'done') counts.done++;
    else if (row.state === 'review') counts.review++;
    else if (row.state === 'conflict') counts.conflict++;
    else counts.open++;
  }
  return counts;
}

// ---- Inline diff ----

export interface Segment {
  text: string;
  // Whether this part differs from the other value.
  changed: boolean;
}

// Splits a value into runs of digits, of letters, and of anything else,
// so that "08:00-18:30" differs from "08:00-19:00" in "18" and "30" only.
export function tokenize(value: string): string[] {
  return value.match(/\d+|\p{L}+|[^\d\p{L}]+/gu) ?? [];
}

// Past this many tokens, the diff only trims the common start and end.
const MAX_LCS_TOKENS = 300;

function merge(tokens: { text: string; changed: boolean }[]): Segment[] {
  const out: Segment[] = [];
  for (const t of tokens) {
    const last = out.at(-1);
    if (last && last.changed === t.changed) last.text += t.text;
    else out.push({ ...t });
  }
  return out;
}

// Marks the parts of two values that differ, token by token, by their
// longest common subsequence.
export function diffValues(before: string, after: string): { before: Segment[]; after: Segment[] } {
  const a = tokenize(before);
  const b = tokenize(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const keepA = new Array<boolean>(midA.length).fill(false);
  const keepB = new Array<boolean>(midB.length).fill(false);
  if (midA.length > 0 && midB.length > 0 && midA.length * midB.length <= MAX_LCS_TOKENS * MAX_LCS_TOKENS) {
    // lcs[i][j]: the length of the LCS of midA[i:] and midB[j:].
    const lcs = Array.from({ length: midA.length + 1 }, () => new Array<number>(midB.length + 1).fill(0));
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        lcs[i]![j] = midA[i] === midB[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < midA.length && j < midB.length) {
      if (midA[i] === midB[j]) {
        keepA[i++] = true;
        keepB[j++] = true;
      } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) i++;
      else j++;
    }
  }
  const side = (all: string[], mid: string[], keep: boolean[], end: number) =>
    merge([
      ...all.slice(0, start).map((text) => ({ text, changed: false })),
      ...mid.map((text, i) => ({ text, changed: !keep[i] })),
      ...all.slice(end).map((text) => ({ text, changed: false })),
    ]);
  return { before: side(a, midA, keepA, endA), after: side(b, midB, keepB, endB) };
}

// ---- Wikidata IDs ----

export const QID = /^Q[1-9][0-9]*$/;

// The Wikidata IDs in a value, such as "Q1;Q2".
export function qidsIn(value: string | null | undefined): string[] {
  return value ? value.split(';').map((v) => v.trim()).filter((v) => QID.test(v)) : [];
}

// Whether a warning about `key`, such as "email", concerns a tag such as
// "contact:email".
export function concerns(warnedKeys: ReadonlySet<string>, tag: string): boolean {
  return warnedKeys.has(tag) || [...warnedKeys].some((k) => tag.endsWith(`:${k}`));
}
