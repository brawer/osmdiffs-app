// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { addressLines, addressRuns, captionOf, cardGroups, groupOf, meaningOf, pendingReview, reviewOf, shownValue } from './cardLines.ts';
import { sheetRows } from './sheetRows.ts';
import type { TagRow } from './tagDiff.ts';

const plans: TagRow[] = [
  { key: 'opening_hours', state: 'change', osm: 'Mo-Fr 08:00-18:00', proposed: 'Mo-Fr 08:00-19:00', reason: 'over_60_min' },
  { key: 'opening_hours:covid19', state: 'remove', osm: 'off', proposed: null, reason: 'differs' },
];
const osm = {
  name: 'Starbucks',
  amenity: 'cafe',
  'addr:street': 'Rennweg',
  'addr:housenumber': '48',
  'addr:city': 'Zürich',
  opening_hours: 'Mo-Fr 08:00-18:00',
  'opening_hours:covid19': 'off',
  phone: '+41 44 211 00 41',
};
const atp = {
  name: 'Starbucks',
  amenity: 'cafe',
  'addr:street_address': 'Rennweg 48',
  'addr:city': 'Zurich',
  opening_hours: 'Mo-Fr 08:00-19:00',
  phone: '+41 44 211 00 41',
  email: 'rennweg@example.com',
};
const rows = sheetRows(plans, osm, atp);
const row = (key: string) => rows.find((r) => r.key === key)!;

describe('groupOf', () => {
  it('sorts keys into groups', () => {
    expect(groupOf('brand:wikidata')).toBe('name');
    expect(groupOf('addr:city')).toBe('address');
    expect(groupOf('website')).toBe('address');
    expect(groupOf('contact:instagram')).toBe('contact');
    expect(groupOf('fax')).toBe('contact');
    expect(groupOf('opening_hours:kitchen')).toBe('times');
    expect(groupOf('collection_times')).toBe('times');
    expect(groupOf('cuisine')).toBe('other');
  });
});

describe('captionOf', () => {
  it('leaves out what the icon says, and names the rest', () => {
    expect(captionOf('phone')).toBeUndefined();
    expect(captionOf('brand')).toBe('Brand');
    expect(captionOf('contact:phone')).toBe('contact:phone');
  });

  it('calls a state what it is called in the country, else what its key says', () => {
    expect(captionOf('addr:province', 'JP')).toBe('Prefecture');
    expect(captionOf('addr:state', 'CH')).toBe('Canton');
    expect(captionOf('addr:state', 'CA')).toBe('Province');
    expect(captionOf('addr:state', 'FR')).toBe('State');
    expect(captionOf('addr:province', 'IT')).toBe('Province');
    expect(captionOf('addr:province')).toBe('Province');
    expect(captionOf('addr:city', 'CH')).toBe('City');
  });
});

describe('cardGroups', () => {
  it('orders groups and leaves out empty ones', () => {
    expect(cardGroups(rows).map((g) => g.id)).toEqual(['name', 'address', 'contact', 'times', 'other']);
    expect(cardGroups([row('amenity')]).map((g) => g.id)).toEqual(['other']);
  });

  it('puts phone numbers before email', () => {
    const contact = cardGroups(rows).find((g) => g.id === 'contact')!;
    expect(contact.rows.map((r) => r.key)).toEqual(['phone', 'email']);
  });

  it('puts the address in the order of a form', () => {
    const address = cardGroups(rows).find((g) => g.id === 'address')!;
    expect(address.rows.map((r) => r.key)).toEqual(['addr:street', 'addr:housenumber', 'addr:street_address', 'addr:city']);
  });
});

describe('reviewOf', () => {
  it('asks about differing, new and removed values only', () => {
    expect(reviewOf(row('name'))).toBeUndefined();
    expect(reviewOf(row('addr:housenumber'))).toBeUndefined();
    expect(reviewOf(row('addr:city'))).toBe('differs');
    expect(reviewOf(row('addr:street_address'))).toBe('new');
    expect(reviewOf(row('email'))).toBe('new');
    expect(reviewOf(row('opening_hours'))).toBe('differs');
    expect(reviewOf(row('opening_hours:covid19'))).toBe('remove');
  });

  it('stops asking once decided or reviewed', () => {
    expect(pendingReview(row('addr:city'), {}, new Set())).toBe('differs');
    expect(pendingReview(row('addr:city'), {}, new Set(['addr:city']))).toBeUndefined();
    expect(pendingReview(row('addr:city'), { 'addr:city': { kind: 'set', value: 'Zurich' } }, new Set())).toBeUndefined();
  });
});

describe('shownValue', () => {
  it('shows the value after, or a new value waiting for review', () => {
    expect(shownValue(row('addr:city'), undefined, 'differs')).toBe('Zürich');
    expect(shownValue(row('opening_hours'), undefined, 'differs')).toBe('Mo-Fr 08:00-19:00');
    expect(shownValue(row('email'), undefined, 'new')).toBe('rennweg@example.com');
    expect(shownValue(row('email'), undefined, undefined)).toBeNull();
  });
});

describe('meaningOf', () => {
  it('names the country of a code', () => {
    expect(meaningOf('addr:country', 'LI')).toBe('Liechtenstein');
    expect(meaningOf('addr:country', 'Schweiz')).toBeUndefined();
    expect(meaningOf('addr:country', null)).toBeUndefined();
    expect(meaningOf('addr:state', 'CH')).toBeUndefined();
  });
});

describe('addressLines', () => {
  it('formats street, number, postcode and city', () => {
    expect(
      addressLines({ 'addr:street': 'Rennweg', 'addr:housenumber': '48', 'addr:postcode': '8001', 'addr:city': 'Zürich' }),
    ).toEqual(['Rennweg 48', '8001 Zürich']);
  });

  it('falls back on a full street address', () => {
    expect(addressLines({ 'addr:street_address': 'Rennweg 48', 'addr:city': 'Zurich', 'addr:country': 'CH' })).toEqual([
      'Rennweg 48',
      'Zurich',
      'Switzerland',
    ]);
    expect(addressLines({})).toEqual([]);
  });
});

describe('addressRuns', () => {
  const runs = (text: string, unparsed: number[]) =>
    addressRuns({ text, unparsed }).map((r) => (r.unparsed ? `[${r.text}]` : r.text));

  it('cuts the line where the pipeline didn’t understand it', () => {
    expect(runs('Cnr Easton Rd & Golden Hwy, Shop 22, Evaton Mall', [37])).toEqual([
      'Cnr Easton Rd & Golden Hwy, Shop 22, ',
      '[Evaton Mall]',
    ]);
    expect(runs('abcdefghijklm', [4, 2])).toEqual(['abcd', '[ef]', 'ghijklm']);
    expect(runs('abcdefghijklm', [4, 2, 5])).toEqual(['abcd', '[ef]', 'ghijk', '[lm]']);
  });

  it('takes no runs as all understood, and 0 as nothing', () => {
    expect(runs('Hohlstrasse 68', [])).toEqual(['Hohlstrasse 68']);
    expect(runs('Hohlstrasse 68', [0])).toEqual(['[Hohlstrasse 68]']);
  });

  it('counts code points', () => {
    expect(runs('𠮷野家 5F', [3])).toEqual(['𠮷野家', '[ 5F]']);
  });
});
