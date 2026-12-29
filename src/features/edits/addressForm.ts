// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The model of the address editor (AddressEditor): which parts of an
// address have a field in the country a place is in, and in which order;
// what the place's location says about a part that has no tag; and the
// parts of the source's one-line address that the pipeline didn't
// understand, which a person sorts into the fields or leaves out.

import type { AddressLine } from '../../lib/data/details.ts';
import type { AddressContext } from '../../lib/data/editsTiles.ts';
import { countryName, nameIn } from '../../lib/language.ts';
import { t, type MessageId } from '../../lib/messages.ts';
import { NUMBER_FIRST, type AddressPlace } from './addressLines.ts';

// Parts that have a name of their own, by tag, with other words that
// people may look for them by. In the order in which the search offers
// them, the ones that a form most often lacks first.
const PARTS: Readonly<Record<string, readonly [MessageId, string?]>> = {
  'addr:entrance': ['address.part.entrance', 'vchod portal stairwell podjezd подъезд'],
  'addr:staircase': ['address.part.staircase', 'escalera stiege klatka'],
  'addr:door': ['address.part.door', 'puerta apartment'],
  'addr:suburb': ['address.part.suburb', 'ward barrio 区'],
  'addr:neighbourhood': ['address.part.neighbourhood', 'colonia barangay mahalle bairro 町名 丁目'],
  'addr:milestone': ['address.part.milestone', 'kilometer km'],
  'addr:street:corner': ['address.part.corner', 'intersection esquina'],
  'addr:district': ['address.part.district'],
  'addr:quarter': ['address.part.quarter', '大字'],
  'addr:county': ['address.part.county', '郡'],
  'addr:hamlet': ['address.part.hamlet', 'lieu-dit locality'],
  'addr:place': ['address.part.place', 'village'],
  'addr:conscriptionnumber': ['address.part.conscriptionnumber', 'číslo popisné súpisné konskriptionsnummer'],
  'addr:streetnumber': ['address.part.streetnumber', 'číslo orientační orientačné'],
  'addr:provisionalnumber': ['address.part.provisionalnumber', 'číslo evidenční'],
  'addr:block_number': ['address.part.block', '街区 番'],
  'addr:street': ['address.part.street'],
  'addr:housenumber': ['address.part.number'],
  'addr:housename': ['address.part.building', 'mall'],
  'addr:floor': ['address.part.floor', 'level'],
  'addr:unit': ['address.part.unit', 'suite shop apartment local'],
  'addr:postcode': ['address.part.postcode', 'zip'],
  'addr:city': ['address.part.city', 'town'],
  'addr:country': ['address.part.country'],
  'addr:street_address': ['address.part.streetaddress'],
  'addr:full': ['address.part.full'],
};

// What to call a part of an address, or undefined if it has no name but
// its tag's. For states, see stateCaption() in cardLines.ts.
export function partName(key: string): string | undefined {
  const id = PARTS[key]?.[0];
  return id && t(id);
}

// A row of fields, and how wide they are.
export type FormRow = readonly (readonly [key: string, width: number])[];

const STATE_KEYS = ['addr:state', 'addr:province'] as const;

// Where the city, state and postcode share a line, in this order.
const CITY_STATE_POSTCODE = new Set(['AU', 'CA', 'PR', 'US']);
// Where houses have a number in the village and one in the street.
const TWO_NUMBERS = new Set(['CZ', 'SK']);

// The key of the state in OpenStreetMap: the one that the place has, else
// the one that addresses there use.
export function stateKey(has: (key: string) => boolean, context: AddressContext = {}): string {
  return STATE_KEYS.find(has) ?? context.state?.tag?.key ?? 'addr:state';
}

// The rows of the form for a place in `country`. Every part that `has`
// a value gets a field, in a row of its own if the form has none for it.
// A state or country has one only if `has` or `located` says what it is.
export function formRows(
  country: string | undefined,
  context: AddressContext | undefined,
  has: (key: string) => boolean,
  located: (key: string) => boolean,
): FormRow[] {
  const state = stateKey(has, context);
  const known = ([key]: readonly [string, number]) => has(key) || located(key);
  const inside: FormRow = [
    ['addr:housename', 2],
    ['addr:floor', 1],
    ['addr:unit', 1],
  ];
  const nation: FormRow = [['addr:country', 1]];
  let rows: FormRow[];
  if (country === 'JP') {
    rows = [
      [['addr:postcode', 1], [state, 1], ['addr:city', 1]],
      [['addr:neighbourhood', 2], ['addr:block_number', 1], ['addr:housenumber', 1]],
      inside,
      nation.filter(known),
    ];
  } else {
    const street = !has('addr:street') && has('addr:place') ? 'addr:place' : 'addr:street';
    const area = context?.neighbourhood && (context.neighbourhood.tag?.key ?? 'addr:neighbourhood');
    const joined = country !== undefined && CITY_STATE_POSTCODE.has(country);
    rows = [
      ...(TWO_NUMBERS.has(country ?? '')
        ? ([[[street, 1]], [['addr:housenumber', 1], ['addr:conscriptionnumber', 1.6], ['addr:streetnumber', 1.2]]] satisfies FormRow[])
        : NUMBER_FIRST.has(country ?? '')
          ? ([[['addr:housenumber', 1], [street, 2]]] satisfies FormRow[])
          : ([[[street, 2], ['addr:housenumber', 1]]] satisfies FormRow[])),
      inside,
      ...(area ? ([[[area, 1]]] satisfies FormRow[]) : []),
      ...(joined
        ? ([[['addr:city', 2], [state, 1], ['addr:postcode', 1.3]], nation.filter(known)] satisfies FormRow[])
        : ([
            [['addr:postcode', 1], ['addr:city', 2]],
            ([[state, 2], ['addr:country', 1]] satisfies FormRow).filter(known),
          ] satisfies FormRow[])),
    ];
  }
  return rows.filter((row) => row.length > 0);
}

// What the location says about a part that OpenStreetMap has no tag for.
export interface Located {
  // As people read it.
  text: string;
  // The tag's value, if OpenStreetMap's addresses there usually have the
  // tag; else it needs none.
  value?: string;
}

// What to call a unit: by its name in the reader's language, else its own.
export const unitName = (names: Readonly<Record<string, string>>): string | undefined =>
  nameIn(names) ?? names.und ?? Object.values(names)[0];

export function locatedPart(key: string, { country, context = {} }: AddressPlace): Located | undefined {
  const { state, city, neighbourhood, postcode } = context;
  const name = unitName;
  const tagged = (value: string | undefined): Located | undefined => (value === undefined ? undefined : { text: value, value });
  const shown = (text: string | undefined): Located | undefined => (text === undefined ? undefined : { text });
  if (key === 'addr:country' && context.claims?.length) return shown(t('addresseditor.claims.count', { count: context.claims.length }));
  if (key === 'addr:country') return shown(country && countryName(country));
  if (key === 'addr:postcode') return tagged(postcode);
  if (key === 'addr:city') return city && (tagged(city.tag?.value) ?? shown(name(city.names)));
  if (state && (key === state.tag?.key || (!state.tag && key === 'addr:state'))) {
    return (state.expected ? tagged(state.tag?.value) : undefined) ?? shown(name(state.names) ?? state.tag?.value);
  }
  if (neighbourhood && key === (neighbourhood.tag?.key ?? 'addr:neighbourhood')) {
    return tagged(neighbourhood.tag?.value) ?? shown(name(neighbourhood.names));
  }
  return undefined;
}

let countryCodes: Map<string, string> | undefined;
let countryCodesFor: string | undefined;

const folded = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();

// What a field shows for a tag's value: for a country, its name.
export function fieldText(key: string, value: string): string {
  return key === 'addr:country' ? countryName(value) : value;
}

// The tag's value for what a field says: for a country, the code of the
// name, or what was typed if it is no country's name.
export function tagText(key: string, text: string): string {
  if (key !== 'addr:country') return text;
  const sample = countryName('CH');
  if (!countryCodes || countryCodesFor !== sample) {
    countryCodes = new Map();
    countryCodesFor = sample;
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    for (const code of letters.flatMap((a) => letters.map((b) => a + b))) {
      const name = countryName(code);
      if (name === code) continue;
      countryCodes.set(folded(name), code);
      countryCodes.set(folded(code), code);
    }
  }
  return countryCodes.get(folded(text)) ?? text;
}

// The one-line address of the source, cut where the pipeline understood it
// or didn't. `unparsed` has run lengths in code points, understood text
// first, and leaves out the last run: [4, 2] marks code points 4 to 5, and
// [0] all of the text.
export function addressRuns({ text, unparsed }: AddressLine): { text: string; unparsed: boolean }[] {
  const chars = Array.from(text);
  const runs: { text: string; unparsed: boolean }[] = [];
  let at = 0;
  for (const [i, length] of [...unparsed, chars.length].entries()) {
    const run = chars.slice(at, at + length).join('');
    if (run) runs.push({ text: run, unparsed: i % 2 === 1 });
    at += length;
  }
  return runs;
}

// A part of the source's line that a person sorts into a field.
export interface UnclearPart {
  // Which run of addressRuns() it is.
  run: number;
  text: string;
}

const alike = (text: string) => folded(text).replace(/[^\p{L}\p{N}]+/gu, '');

// The parts of the source's line to ask about. None if the pipeline
// understood nothing of it, as that would ask about a whole address, and
// none that the place has as a tag already.
export function unclearParts(line: AddressLine | undefined, tags: Readonly<Record<string, string | null | undefined>>): UnclearPart[] {
  if (!line) return [];
  const runs = addressRuns(line);
  if (!runs.some((r) => !r.unparsed && /[\p{L}\p{N}]/u.test(r.text))) return [];
  const known = new Set(Object.entries(tags).flatMap(([key, value]) => (key.startsWith('addr:') && value ? [alike(value)] : [])));
  return runs.flatMap((r, run) => (r.unparsed && !known.has(alike(r.text)) ? [{ run, text: r.text.trim() }] : []));
}

// The pseudo-key under which a settled part of the line is among the
// draft's reviewed lines. Not a tag, so it is never written.
export function unclearKey(part: UnclearPart): string {
  return `address_line:${part.run}`;
}

// The parts of an address that `text` most likely is: those with a number
// are mostly inside a building.
export function likelyParts(text: string, has: (key: string) => boolean): string[] {
  const order = /^(vchod|vstup|entrance|portal|подъезд)\b/iu.test(text)
    ? ['addr:entrance', 'addr:housename']
    : /\p{N}/u.test(text)
      ? ['addr:unit', 'addr:floor', 'addr:housename']
      : ['addr:housename', 'addr:unit', 'addr:suburb'];
  return order.filter((key) => !has(key)).slice(0, 2);
}

// The parts to offer for a search: by name, by tag, or by another word for
// them; or the tag itself, if someone types one that has no name here.
export function searchParts(query: string, skip: (key: string) => boolean): string[] {
  const q = folded(query);
  const found = Object.entries(PARTS)
    .filter(([key, [id, words = '']]) => !skip(key) && folded(`${t(id)} ${key} ${words}`).includes(q))
    .map(([key]) => key)
    .slice(0, 6);
  if (/^addr:[a-z][a-z_:]*$/.test(q) && !PARTS[q] && !skip(q)) found.push(q);
  return found;
}
