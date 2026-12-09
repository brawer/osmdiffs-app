// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What a mapper makes of a place's tag sheet (osmdiffs-app#110). Each
// line of the sheet holds facts that never change while the panel is
// open: OpenStreetMap's value, the source's value, and whether the
// pipeline pre-approves writing the source's value. On top of these,
// the mapper may decide something for a line (a LineDecision), and
// planOf() turns the lines and decisions into the list of changes that
// the footer's editor links, Copy changes and, later, the upload read,
// so that they can't disagree.
//
// A line is in one of three states, named the same in code, docs and
// the user interface:
//
// - edited: the line writes a value that differs from OpenStreetMap's,
//   or removes the tag, because the pipeline pre-approved the change and
//   the mapper kept it, or because the mapper said so;
// - different: nothing is edited, but OpenStreetMap's value and the
//   source's differ as strings, or only the source has the key;
// - same: everything else, including a value set back to OpenStreetMap's.

import type { SheetRow } from './sheetRows.ts';

// What the mapper decided for one key; no decision means the default,
// which is the pipeline's pre-approved change if there is one, and else
// OpenStreetMap's value.
export type LineDecision =
  // A pre-approved change, dropped.
  | { kind: 'drop' }
  // The mapper's own value.
  | { kind: 'set'; value: string }
  // The mapper's own removal.
  | { kind: 'remove' };

export type Decisions = Readonly<Record<string, LineDecision>>;

export type LineState = 'same' | 'different' | 'edited';

export interface PlannedChange {
  key: string;
  // OpenStreetMap's value now; null when it has no such tag.
  from: string | null;
  // The new value; null removes the tag.
  to: string | null;
  // Whether the change is the pipeline's, kept by the mapper, or the
  // mapper's own.
  whose: 'pipeline' | 'mapper';
}

// The states of a change in tagDiff.ts that write a value. A change
// that someone made on OpenStreetMap since the run (a conflict) isn't
// pre-approved: the line starts as different, with the change's note.
const WRITES = new Set(['add', 'change', 'remove']);

// The value of a line in the source column, undefined for no tag. For a
// key the edit touches, it is the value the edit writes, which the
// pipeline has made ready for OpenStreetMap; for other keys, the
// source's value as it stands. Undefined for a sheet without a source
// column.
export function sourceValue(row: SheetRow): string | undefined {
  if (row.agreement === 'none') return undefined;
  const plan = row.plan;
  if (!plan) return row.atp;
  if (plan.state === 'review') return plan.atp ?? row.atp;
  return plan.proposed === undefined ? row.atp : (plan.proposed ?? undefined);
}

// The value that the pipeline pre-approves for the line: a string, or
// null to remove the tag; undefined when it pre-approves nothing.
export function suggestion(row: SheetRow): string | null | undefined {
  const plan = row.plan;
  if (!plan || !WRITES.has(plan.state) || plan.approved === false) return undefined;
  return plan.proposed;
}

// The line's value once the mapper's decision is applied: a string, or
// null for no tag.
export function valueAfter(row: SheetRow, decision: LineDecision | undefined): string | null {
  const osm = row.osm ?? null;
  switch (decision?.kind) {
    case 'set':
      return decision.value;
    case 'remove':
      return null;
    case 'drop':
      return osm;
    case undefined: {
      const s = suggestion(row);
      return s === undefined ? osm : s;
    }
  }
}

export function lineState(row: SheetRow, decision: LineDecision | undefined): LineState {
  if (valueAfter(row, decision) !== (row.osm ?? null)) return 'edited';
  // A key that only the source has differs too; one that only
  // OpenStreetMap has doesn't, since the source just doesn't know it.
  const source = sourceValue(row);
  return source !== undefined && source !== row.osm ? 'different' : 'same';
}

// The decision that gives a line `value` (null for no tag), or undefined
// when that is what the line has by default, so that a value set back
// to the default leaves no trace.
export function decide(row: SheetRow, value: string | null): LineDecision | undefined {
  if (value === valueAfter(row, undefined)) return undefined;
  if (value === (row.osm ?? null)) return { kind: 'drop' };
  return value === null ? { kind: 'remove' } : { kind: 'set', value };
}

// Every change the sheet makes, in the order of its lines.
export function planOf(rows: readonly SheetRow[], decisions: Decisions): PlannedChange[] {
  const changes: PlannedChange[] = [];
  for (const row of rows) {
    const decision = decisions[row.key];
    const from = row.osm ?? null;
    const to = valueAfter(row, decision);
    if (to === from) continue;
    changes.push({ key: row.key, from, to, whose: decision ? 'mapper' : 'pipeline' });
  }
  return changes;
}

// The tags with the changes applied.
export function applyPlan(tags: Readonly<Record<string, string>>, plan: readonly PlannedChange[]): Record<string, string> {
  const after: Record<string, string> = { ...tags };
  for (const change of plan) {
    if (change.to === null) delete after[change.key];
    else after[change.key] = change.to;
  }
  return after;
}

// The value the field starts with: for a different line, the source's,
// so that Done takes it; otherwise the line's value as it stands. Empty
// for no tag.
export function initialText(row: SheetRow, decision: LineDecision | undefined, state: LineState): string {
  const value = state === 'different' ? (sourceValue(row) ?? null) : valueAfter(row, decision);
  return value ?? '';
}

// What the field says, as a tag value: null for no tag. Values in
// OpenStreetMap have no line breaks, nor spaces at either end.
export function fieldValue(text: string): string | null {
  const value = text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  return value === '' ? null : value;
}
