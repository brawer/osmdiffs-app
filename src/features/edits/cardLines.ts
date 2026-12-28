// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The model of the contact card (ContactCard): a place's tag lines in
// groups that someone who doesn't know
// OpenStreetMap's tags can read, as in an address book: names, the
// address and website, phone and email, opening times, and the rest.
// Each line shows one value, and a line where OpenStreetMap and the
// source disagree waits for a person to review it. The lines, decisions
// and plan are in sheetRows.ts and plan.ts.

import { sourceValue, suggestion, valueAfter, type Decisions, type LineDecision } from './plan.ts';
import { isPaymentKey } from './payments/paymentModel.ts';
import { countryName } from '../../lib/language.ts';
import { t, type MessageId } from '../../lib/messages.ts';
import type { AddressLine } from '../../lib/data/details.ts';
import type { SheetRow } from './sheetRows.ts';

export type GroupId = 'name' | 'address' | 'contact' | 'times' | 'payment' | 'other';

export const GROUP_TITLES: Readonly<Record<GroupId, string>> = {
  name: 'Name',
  address: 'Address',
  contact: 'Contact',
  times: 'Times',
  payment: 'Payment',
  other: 'More',
};

const GROUP_ORDER: readonly GroupId[] = ['name', 'address', 'contact', 'times', 'payment', 'other'];

export type Icon = 'tag' | 'pin' | 'globe' | 'link' | 'phone' | 'fax' | 'mail' | 'clock';

// Why a line needs a person: the sources' values differ, only the source
// has one, or the pipeline would remove OpenStreetMap's.
export type Review = 'differs' | 'new' | 'remove';

export const REVIEW_LABELS: Readonly<Record<Review, string>> = {
  differs: 'Differs',
  new: 'New',
  remove: 'Remove',
};

const NAME_KEYS = new Set([
  'name',
  'official_name',
  'alt_name',
  'short_name',
  'branch',
  'brand',
  'brand:wikidata',
  'operator',
  'operator:wikidata',
  'network',
  'network:wikidata',
]);
const WEB_KEYS = new Set(['website', 'contact:website', 'url']);
const PHONE_KEYS = new Set(['phone', 'contact:phone', 'mobile', 'contact:mobile']);
const FAX_KEYS = new Set(['fax', 'contact:fax']);
const MAIL_KEYS = new Set(['email', 'contact:email']);
const TIMES = /^(opening_hours|collection_times|service_times|happy_hours)(:|$)/;

export function isAddressKey(key: string): boolean {
  return key.startsWith('addr:');
}

export function groupOf(key: string): GroupId {
  if (NAME_KEYS.has(key)) return 'name';
  if (isAddressKey(key) || WEB_KEYS.has(key)) return 'address';
  if (PHONE_KEYS.has(key) || FAX_KEYS.has(key) || MAIL_KEYS.has(key) || key.startsWith('contact:')) return 'contact';
  if (TIMES.test(key)) return 'times';
  // Payment methods, as logos (PaymentGroup).
  if (isPaymentKey(key)) return 'payment';
  return 'other';
}

export function iconOf(key: string): Icon | undefined {
  if (NAME_KEYS.has(key)) return 'tag';
  if (isAddressKey(key)) return 'pin';
  if (WEB_KEYS.has(key)) return 'globe';
  if (PHONE_KEYS.has(key)) return 'phone';
  if (FAX_KEYS.has(key)) return 'fax';
  if (MAIL_KEYS.has(key)) return 'mail';
  if (key.startsWith('contact:')) return 'link';
  if (TIMES.test(key)) return 'clock';
  return undefined;
}

// Keys whose icon says it all.
const PLAIN = new Set(['name', 'website', 'phone', 'email', 'opening_hours']);

const CAPTIONS: Readonly<Record<string, string>> = {
  official_name: 'Official name',
  alt_name: 'Other name',
  short_name: 'Short name',
  branch: 'Branch',
  brand: 'Brand',
  'brand:wikidata': 'Brand in Wikidata',
  operator: 'Operator',
  'operator:wikidata': 'Operator in Wikidata',
  network: 'Network',
  'network:wikidata': 'Network in Wikidata',
  url: 'Web address',
  mobile: 'Mobile',
  fax: 'Fax',
  collection_times: 'Collection times',
  service_times: 'Service times',
  happy_hours: 'Happy hours',
  'contact:facebook': 'Facebook',
  'contact:instagram': 'Instagram',
  'contact:twitter': 'X (Twitter)',
  'contact:linkedin': 'LinkedIn',
  'contact:youtube': 'YouTube',
  'contact:tiktok': 'TikTok',
  'addr:street': 'Street',
  'addr:housenumber': 'Number',
  'addr:street_address': 'Street and number',
  'addr:housename': 'Building',
  'addr:unit': 'Unit',
  'addr:floor': 'Floor',
  'addr:postcode': 'Postcode',
  'addr:city': 'City',
  'addr:place': 'Place',
  'addr:suburb': 'Suburb',
  'addr:district': 'District',
  'addr:country': 'Country',
  'addr:full': 'Full address',
};

// What the state-level part of an address is called, by country. The tag
// doesn't tell: Japan's prefectures are `addr:province`. One word for a
// whole country is enough for a label, although Canada also has
// territories.
const STATE_CAPTIONS: Readonly<Record<string, MessageId>> = {
  AT: 'address.land',
  AU: 'address.state',
  CA: 'address.province',
  CH: 'address.canton',
  DE: 'address.land',
  IN: 'address.state',
  JP: 'address.prefecture',
  KR: 'address.province',
  PH: 'address.province',
  US: 'address.state',
  UY: 'address.department',
  ZA: 'address.province',
};

// The label of `addr:state` or `addr:province` in `country`; elsewhere, as
// the key says. Undefined for other keys.
function stateCaption(key: string, country: string | undefined): string | undefined {
  if (key !== 'addr:state' && key !== 'addr:province') return undefined;
  const byCountry = country === undefined ? undefined : STATE_CAPTIONS[country];
  return t(byCountry ?? (key === 'addr:state' ? 'address.state' : 'address.province'));
}

// A few words that say what a line is, where its icon doesn't: in
// plain words for the keys people meet most, otherwise the key itself,
// so that keys that say the same thing twice, such as phone and
// contact:phone, can be told apart. `country` is where the place is, by
// its ISO 3166-1 code, if known.
export function captionOf(key: string, country?: string): string | undefined {
  if (PLAIN.has(key)) return undefined;
  return stateCaption(key, country) ?? CAPTIONS[key] ?? key;
}

// What a value stands for, to show beside it, where people may not know:
// a country's name in the interface language for its code. Undefined
// for other keys, and for a value that is no country code.
export function meaningOf(key: string, value: string | null): string | undefined {
  if (key !== 'addr:country' || value === null) return undefined;
  const name = countryName(value);
  return name === value ? undefined : name;
}

// What a line asks of a person, from the two sources and the edit alone.
export function reviewOf(row: SheetRow): Review | undefined {
  if (suggestion(row) === null && row.osm !== undefined) return 'remove';
  const source = sourceValue(row);
  if (source === undefined || source === row.osm) return undefined;
  return row.osm === undefined ? 'new' : 'differs';
}

// What a line still asks: nothing, once the mapper has decided it or
// looked at it and kept its value.
export function pendingReview(
  row: SheetRow,
  decisions: Decisions,
  reviewed: ReadonlySet<string>,
): Review | undefined {
  if (decisions[row.key] || reviewed.has(row.key)) return undefined;
  return reviewOf(row);
}

// The one value a line shows: the value it will have, or, for a new
// value that waits for review, the source's, so that there is something
// to look at. Null for no tag.
export function shownValue(row: SheetRow, decision: LineDecision | undefined, pending: Review | undefined): string | null {
  const after = valueAfter(row, decision);
  if (after === null && pending === 'new') return sourceValue(row) ?? null;
  return after;
}

// The parts of an address in the order of a form.
const ADDRESS_ORDER = [
  'addr:housename',
  'addr:street',
  'addr:place',
  'addr:housenumber',
  'addr:street_address',
  'addr:unit',
  'addr:floor',
  'addr:postcode',
  'addr:city',
  'addr:suburb',
  'addr:district',
  'addr:state',
  'addr:province',
  'addr:country',
  'addr:full',
];

// Contact details as in an address book: phone numbers first.
const CONTACT_ORDER = [
  'phone',
  'contact:phone',
  'mobile',
  'contact:mobile',
  'fax',
  'contact:fax',
  'email',
  'contact:email',
];

// The address's website after the address itself.
const ORDERS: Readonly<Partial<Record<GroupId, readonly string[]>>> = {
  name: [...NAME_KEYS],
  address: [...ADDRESS_ORDER, 'website', 'contact:website', 'url'],
  contact: CONTACT_ORDER,
  times: ['opening_hours'],
};

// Where a key goes in its group: by the group's order, and any other key
// after those, in the sheet's order.
function rank(order: readonly string[], key: string): number {
  const i = order.indexOf(key);
  return i < 0 ? order.length : i;
}

export interface CardGroup {
  id: GroupId;
  rows: SheetRow[];
}

// The sheet's lines in their groups, in the card's order; empty groups
// are left out. Within a group the lines come in the group's own order
// (ORDERS), such as names first and an address's parts as in a form, and
// otherwise in the sheet's.
export function cardGroups(rows: readonly SheetRow[]): CardGroup[] {
  const byGroup = new Map<GroupId, SheetRow[]>();
  for (const row of rows) {
    const id = groupOf(row.key);
    byGroup.set(id, [...(byGroup.get(id) ?? []), row]);
  }
  for (const [id, rows] of byGroup) {
    const order = ORDERS[id];
    if (order) rows.sort((a, b) => rank(order, a.key) - rank(order, b.key));
  }
  return GROUP_ORDER.flatMap((id) => {
    const group = byGroup.get(id);
    return group ? [{ id, rows: group }] : [];
  });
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

// An address as lines of text, from addr:* tags, as on an envelope in
// much of Europe: building, street and number, postcode and city, then
// the region and the country's name in the interface language. A full
// street address from the source stands in for street and number only
// where those are missing.
export function addressLines(tags: Readonly<Record<string, string>>): string[] {
  const t = (key: string) => tags[`addr:${key}`];
  const join = (parts: (string | undefined)[], sep = ' ') => parts.filter((p) => p !== undefined && p !== '').join(sep);
  const street = t('street') ?? t('place');
  const country = t('country');
  const lines = [
    t('housename'),
    street !== undefined ? join([street, t('housenumber')]) : (t('street_address') ?? t('housenumber')),
    join([t('unit'), t('floor') !== undefined ? `floor ${t('floor')}` : undefined], ', '),
    join([t('postcode'), t('city')]),
    join(
      [
        t('suburb') !== t('city') ? t('suburb') : undefined,
        t('district'),
        t('state') ?? t('province'),
        country !== undefined ? countryName(country) : undefined,
      ],
      ', ',
    ),
  ];
  const out = lines.filter((l): l is string => l !== undefined && l !== '');
  return out.length > 0 ? out : t('full') !== undefined ? [t('full')!] : [];
}
