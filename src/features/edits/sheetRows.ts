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

// The tags in which AllThePlaces gives the street and house number, one by
// one or in one line.
const RAW_ADDRESS_KEYS = ['addr:street', 'addr:housenumber', 'addr:street_address', 'addr:full'];

// Street furniture, as in the pipeline (src/pipeline/edits/address.rs in
// osmdiffs). Its address in AllThePlaces is that of a building nearby,
// which goes into `object:*` tags, and only these parts of it.
const FURNITURE = new Set([
  'atm',
  'bench',
  'bicycle_parking',
  'bicycle_rental',
  'charging_station',
  'drinking_water',
  'fountain',
  'letter_box',
  'parcel_locker',
  'post_box',
  'recycling',
  'telephone',
  'ticket_validator',
  'vending_machine',
  'waste_basket',
]);
const OBJECT_PARTS = ['conscriptionnumber', 'housenumber', 'place', 'street', 'streetnumber'];

type Tags = Readonly<Record<string, string>>;

function isFurniture(tags: Tags): boolean {
  return (
    FURNITURE.has(tags.amenity ?? '') || tags.highway === 'bus_stop' || tags.public_transport === 'platform'
  );
}

// Whether a house number stands for an unknown one, such as 0 or 99999.
const isPlaceholder = (number: string) => /^(0+|9{4,})$/.test(number.trim());

// Whether OpenStreetMap's house number, which may be several, such as
// "28;30", already says `number`, in any letter case.
const saysNumber = (osm: string, number: string) =>
  osm.split(';').some((n) => n.trim().toLowerCase() === number.toLowerCase());

// AllThePlaces' tags with the address as the pipeline parsed it, in every
// country (osmdiffs-app#202), in place of the tags it was parsed from. A
// part that the pipeline didn't recognise, such as a city, stays as
// AllThePlaces has it. Older releases have no parsed address.
function withParsedAddress(atp: Tags, osm: Tags, parsed: Tags | undefined): Record<string, string> {
  const tags = { ...atp };
  if (!parsed) return tags;
  const address = { ...parsed };
  if (isPlaceholder(address['addr:housenumber'] ?? '')) delete address['addr:housenumber'];
  // Japanese addresses have a block instead of a street.
  if (['addr:street', 'addr:place', 'addr:block_number'].some((key) => address[key] !== undefined)) {
    for (const key of RAW_ADDRESS_KEYS) delete tags[key];
  }
  // In Austria, a unit such as "Top 3" is parsed as a door.
  if (address['addr:door'] !== undefined && address['addr:unit'] === undefined) delete tags['addr:unit'];
  const furniture = isFurniture(osm) || isFurniture(atp);
  if (furniture) {
    for (const part of OBJECT_PARTS) {
      const value = address[`addr:${part}`];
      if (value !== undefined) tags[`object:${part}`] = value;
    }
  } else {
    Object.assign(tags, address);
  }
  const numberKey = furniture ? 'object:housenumber' : 'addr:housenumber';
  const [ours, theirs] = [osm[numberKey], tags[numberKey]];
  if (ours !== undefined && theirs !== undefined && saysNumber(ours, theirs)) tags[numberKey] = ours;
  return tags;
}

// The source's tags as they are compared with the element's, with the
// address the pipeline parsed, and the country and state it found, in
// place of AllThePlaces'.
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
  { country, stateTag, parsedAddress }: Pick<PlaceDetail, 'country' | 'stateTag' | 'parsedAddress'>,
): Record<string, string> | undefined {
  if (!atp) return undefined;
  const tags = withParsedAddress(atp, osm, parsedAddress);
  const hasState = STATE_KEYS.some((k) => tags[k] !== undefined);
  delete tags['addr:country'];
  if (country && (country.nearBorder || osm['addr:country'] === country.code)) tags['addr:country'] = country.code;
  for (const key of STATE_KEYS) delete tags[key];
  if (stateTag) {
    const { key, value, expected } = stateTag;
    const missing = hasState && STATE_KEYS.every((k) => osm[k] === undefined);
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
