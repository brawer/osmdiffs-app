// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { AddressContext } from '../../lib/data/editsTiles.ts';
import { addressRuns, fieldText, formRows, likelyParts, locatedPart, searchParts, tagText, unclearParts } from './addressForm.ts';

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

const japan: AddressContext = {
  state: { names: { ja: '静岡県', en: 'Shizuoka Prefecture' }, tag: { key: 'addr:province', value: '静岡県' }, expected: true },
  city: { names: { ja: '袋井市' }, tag: { key: 'addr:city', value: '袋井市' } },
  postcode: '437-0061',
};
const spain: AddressContext = { state: { names: { es: 'Comunidad de Madrid', en: 'Community of Madrid' }, expected: false } };

describe('formRows', () => {
  const rows = (country: string, tags: string[] = [], context: AddressContext = {}) =>
    formRows(country, context, (k) => tags.includes(k), (k) => locatedPart(k, { country, context }) !== undefined).map((row) =>
      row.map(([key]) => key.slice('addr:'.length)).join(' '),
    );

  it('follows the order of the country', () => {
    expect(rows('ES', [], spain)).toEqual(['street housenumber', 'housename floor unit', 'postcode city', 'state country']);
    expect(rows('US', ['addr:state'])).toEqual(['housenumber street', 'housename floor unit', 'city state postcode', 'country']);
    expect(rows('CZ')).toEqual(['street', 'housenumber conscriptionnumber streetnumber', 'housename floor unit', 'postcode city', 'country']);
    expect(rows('JP', [], japan)).toEqual(['postcode province city', 'neighbourhood block_number housenumber', 'housename floor unit', 'country']);
  });

  it('has the place instead of the street, and the neighbourhood where addresses name one', () => {
    const context = { neighbourhood: { names: {}, tag: { key: 'addr:suburb', value: 'Centro' } } };
    expect(rows('BR', ['addr:place'], context).slice(0, 3)).toEqual(['place housenumber', 'housename floor unit', 'suburb']);
  });
});

describe('locatedPart', () => {
  it('has a value only for tags that OpenStreetMap expects', () => {
    expect(locatedPart('addr:province', { country: 'JP', context: japan })).toEqual({ text: '静岡県', value: '静岡県' });
    expect(locatedPart('addr:postcode', { country: 'JP', context: japan })).toEqual({ text: '437-0061', value: '437-0061' });
    expect(locatedPart('addr:state', { country: 'ES', context: spain })).toEqual({ text: 'Community of Madrid' });
    expect(locatedPart('addr:country', { country: 'ES' })).toEqual({ text: 'Spain' });
    expect(locatedPart('addr:street', { country: 'JP', context: japan })).toBeUndefined();
    expect(locatedPart('addr:state', { country: 'JP', context: japan })).toBeUndefined();
  });
});

describe('fieldText and tagText', () => {
  it('show a country by name and write its code', () => {
    expect(fieldText('addr:country', 'CH')).toBe('Switzerland');
    expect(tagText('addr:country', 'switzerland')).toBe('CH');
    expect(tagText('addr:country', 'li')).toBe('LI');
    expect(tagText('addr:country', 'Atlantis')).toBe('Atlantis');
    expect(tagText('addr:city', 'Switzerland')).toBe('Switzerland');
  });
});

describe('unclearParts', () => {
  const line = { text: 'Calle Mayor 5, Galería Real, Local 3', unparsed: [15, 12, 2] };

  it('has the parts that no tag has yet', () => {
    expect(unclearParts(line, {}).map((p) => p.text)).toEqual(['Galería Real', 'Local 3']);
    expect(unclearParts(line, { 'addr:housename': 'galeria real', name: 'Local 3' }).map((p) => p.text)).toEqual(['Local 3']);
  });

  it('asks nothing about a line that wasn’t understood at all', () => {
    expect(unclearParts({ text: 'Calle Mayor 5', unparsed: [0] }, {})).toEqual([]);
    expect(unclearParts(undefined, {})).toEqual([]);
  });
});

describe('likelyParts and searchParts', () => {
  it('offers free fields that fit the text', () => {
    const none = () => false;
    expect(likelyParts('vchod B', none)).toEqual(['addr:entrance', 'addr:housename']);
    expect(likelyParts('Local 3', none)).toEqual(['addr:unit', 'addr:floor']);
    expect(likelyParts('Galería Real', (k) => k === 'addr:housename')).toEqual(['addr:unit', 'addr:suburb']);
  });

  it('finds parts by name, tag or another word, and takes unknown tags', () => {
    const none = () => false;
    expect(searchParts('conscr', none)).toEqual(['addr:conscriptionnumber']);
    expect(searchParts('evidencni', none)).toEqual(['addr:provisionalnumber']);
    expect(searchParts('addr:parcel', none)).toEqual(['addr:parcel']);
    expect(searchParts('door', (k) => k === 'addr:door')).toEqual([]);
  });
});
