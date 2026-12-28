// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The rows of the edit panel's tag sheet: every tag of the element and of
// the AllThePlaces place, key by key, as in the panel of a place with no
// edit, and on the rows the edit touches, what it does (a TagRow from
// tagDiff.ts). The columns only ever hold what the two sources say; what
// the edit does is drawn on the row's edge.

import type { PlaceDetail, TagChange } from '../../lib/data/editsTiles.ts';
import { keyOrder, type TagAgreement } from '../conflation/compareTags.ts';
import type { TagRow } from './tagDiff.ts';

export interface SheetRow {
  key: string;
  // OpenStreetMap's value now: the live tag if known, else the one the
  // edit was made for.
  osm?: string;
  // AllThePlaces' value under the same key, when the sheet has an
  // AllThePlaces column.
  atp?: string;
  // How the two values compare; `none` without an AllThePlaces column.
  agreement: TagAgreement | 'none';
  // What the edit does with the tag, if anything.
  plan?: TagRow;
  // Whether the value the edit writes is AllThePlaces' value as it
  // stands, so that it is shown there, rather than on its own line under
  // OpenStreetMap's value.
  inAtp: boolean;
}

// The states whose value goes into OpenStreetMap.
const WRITES = new Set(['add', 'change', 'conflict']);

// The AllThePlaces side of a new place: the tags the edit gives it.
export function atpFromChanges(changes: readonly TagChange[]): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const c of changes) {
    const value = c.atp ?? (c.reason === 'needs_review' ? undefined : (c.new ?? undefined));
    if (value !== undefined) tags[c.key] = value;
  }
  return tags;
}

const STATE_KEYS = ['addr:state', 'addr:province'];

// The source's tags as they are compared with the element's, with the
// country and state the pipeline found in place of AllThePlaces'.
//
// AllThePlaces nearly always gives a country, but OpenStreetMap needs one
// only near a border and can tell it from the position elsewhere. So
// away from a border, a country that the element lacks is left out, and
// one that differs from the element's isn't brought up.
//
// AllThePlaces always calls a state `addr:state`, but the key and the
// spelling in OpenStreetMap depend on the place, and many countries don't
// use either. So a state is brought up, the way OpenStreetMap writes it,
// only where its addresses usually have one, and only if AllThePlaces
// gives one and the element has none under either key.
export function withLocation(
  atp: Readonly<Record<string, string>> | undefined,
  osm: Readonly<Record<string, string>>,
  { country, stateTag }: Pick<PlaceDetail, 'country' | 'stateTag'>,
): Record<string, string> | undefined {
  if (!atp) return undefined;
  const tags = { ...atp };
  delete tags['addr:country'];
  if (country && (country.nearBorder || osm['addr:country'] === country.code)) tags['addr:country'] = country.code;
  for (const key of STATE_KEYS) delete tags[key];
  if (stateTag) {
    const { key, value, expected } = stateTag;
    const missing = STATE_KEYS.every((k) => osm[k] === undefined) && STATE_KEYS.some((k) => atp[k] !== undefined);
    if (osm[key] === value || (expected && missing)) tags[key] = value;
  }
  return tags;
}

// `osm`: the element's tags, live or else as the pipeline saw them; `atp`:
// the AllThePlaces tags of the same place, or undefined when no source
// is the same place (only places inside it, such as an ATM in a shop),
// so the sheet has no AllThePlaces column.
export function sheetRows(
  plans: readonly TagRow[],
  osm: Record<string, string>,
  atp: Record<string, string> | undefined,
): SheetRow[] {
  const byKey = new Map(plans.map((p) => [p.key, p]));
  const keys = [...new Set([...Object.keys(osm), ...Object.keys(atp ?? {}), ...byKey.keys()])].sort(keyOrder);
  return keys.map((key) => {
    const plan = byKey.get(key);
    const o = plan ? (plan.osm ?? undefined) : osm[key];
    const a = atp?.[key];
    const row: SheetRow = {
      key,
      agreement: !atp
        ? 'none'
        : a === undefined
          ? 'osm-only'
          : o === undefined
            ? 'atp-only'
            : a === o
              ? 'same'
              : 'differ',
      inAtp: !!plan && WRITES.has(plan.state) && plan.proposed != null && a === plan.proposed,
    };
    if (o !== undefined) row.osm = o;
    if (a !== undefined) row.atp = a;
    if (plan) row.plan = plan;
    return row;
  });
}
