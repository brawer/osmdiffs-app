// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What a mapper makes of a place's tags on its contact card
// (osmdiffs-app#110, ContactCard). Each line holds facts that never
// change while the panel is open: OpenStreetMap's value, the source's
// value, and whether the pipeline pre-approves writing the source's
// value. On top of these, the mapper may decide something for a line (a
// LineDecision), and planOf() turns the lines and decisions into the
// list of changes that the footer's editor links, Copy and, later, the
// upload read, so that they can't disagree.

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
// pre-approved: the line waits for review, with the change's note.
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

// The decision that gives a line `value` (null for no tag), or undefined
// when that is what the line has by default, so that a value set back
// to the default leaves no trace.
export function decide(row: SheetRow, value: string | null): LineDecision | undefined {
  if (value === valueAfter(row, undefined)) return undefined;
  if (value === (row.osm ?? null)) return { kind: 'drop' };
  return value === null ? { kind: 'remove' } : { kind: 'set', value };
}

// A line for a key that neither source has, such as a payment method
// that the mapper adds (PaymentGroup), so that it can be decided and
// planned like any other.
export function emptyRow(key: string): SheetRow {
  return { key, agreement: 'none', inAtp: false };
}

// Every change the sheet makes, in the order of its lines, and then the
// tags that the mapper adds under keys the sheet has no line for, by key.
export function planOf(rows: readonly SheetRow[], decisions: Decisions): PlannedChange[] {
  const changes: PlannedChange[] = [];
  for (const row of rows) {
    const decision = decisions[row.key];
    const from = row.osm ?? null;
    const to = valueAfter(row, decision);
    if (to === from) continue;
    changes.push({ key: row.key, from, to, whose: decision ? 'mapper' : 'pipeline' });
  }
  const lines = new Set(rows.map((r) => r.key));
  for (const key of Object.keys(decisions).sort()) {
    const decision = decisions[key];
    if (lines.has(key) || decision?.kind !== 'set') continue;
    changes.push({ key, from: null, to: decision.value, whose: 'mapper' });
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

// What the field says, as a tag value: null for no tag. Values in
// OpenStreetMap have no line breaks, nor spaces at either end.
export function fieldValue(text: string): string | null {
  const value = text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
  return value === '' ? null : value;
}
