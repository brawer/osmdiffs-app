// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import type { AddressContext, AddressUnit } from '../../lib/data/editsTiles.ts';
import { setAppLanguage } from '../../lib/language.ts';
import { addressLines } from './addressLines.ts';

const addr = (tags: Record<string, string>) => Object.fromEntries(Object.entries(tags).map(([k, v]) => [`addr:${k}`, v]));
const unit = (key: string, value: string, names: Record<string, string> = {}): AddressUnit => ({ names, tag: { key: `addr:${key}`, value } });
const lines = (country: string, tags: Record<string, string>, context: AddressContext = {}, known: string[] = []) =>
  addressLines(addr(tags), { country, context, known: new Set(known.map((k) => `addr:${k}`)) });

const biel: AddressContext = { city: unit('city', 'Biel/Bienne', { de: 'Biel', fr: 'Bienne' }), postcode: '2502' };
const chiba: AddressContext = { city: unit('city', '千葉市', { en: 'Chiba', ja: '千葉市' }) };

afterEach(() => setAppLanguage(undefined));

describe('addressLines', () => {
  it('formats street, number, postcode and city', () => {
    expect(addressLines(addr({ street: 'Rennweg', housenumber: '48', postcode: '8001', city: 'Zürich' }))).toEqual([
      'Rennweg 48',
      '8001 Zürich',
    ]);
  });

  it('falls back on a full street address, or a full address', () => {
    expect(addressLines(addr({ street_address: 'Rennweg 48', city: 'Zurich', country: 'CH' }))).toEqual([
      'Rennweg 48',
      'Zurich',
      'Switzerland',
    ]);
    expect(lines('CH', { full: 'Rue Centrale 1, Bienne' }, biel)).toEqual(['Rue Centrale 1, Bienne']);
  });

  it('has no address without any tag', () => {
    expect(addressLines({})).toEqual([]);
    expect(lines('CH', {}, biel)).toEqual([]);
  });

  it('takes the city and postcode from the location where the tags lack them', () => {
    expect(lines('CH', { street: 'Marktgasse', housenumber: '1' }, biel)).toEqual(['Marktgasse 1', '2502 Biel/Bienne']);
    expect(lines('CH', { street: 'Marktgasse', city: 'Nidau', postcode: '2560' }, biel)).toEqual(['Marktgasse', '2560 Nidau']);
  });

  it('names the city in the reader’s language, if it has a name in it', () => {
    const at = (language: string) => {
      setAppLanguage(language);
      return lines('CH', { street: 'Marktgasse' }, biel)[1];
    };
    expect(at('fr')).toBe('2502 Bienne');
    expect(at('de-CH')).toBe('2502 Biel');
    expect(at('ja')).toBe('2502 Biel/Bienne');
  });

  it('leaves out what the mapper has left out, and what the street line already says', () => {
    expect(lines('CH', { street: 'Marktgasse' }, biel, ['street', 'city'])).toEqual(['Marktgasse', '2502']);
    expect(lines('CH', { street_address: 'Marktgasse 1, 2502 Biel/Bienne' }, biel)).toEqual(['Marktgasse 1, 2502 Biel/Bienne']);
    expect(lines('US', { street: 'Washington Street' }, { city: unit('city', 'Washington') })).toEqual(['Washington Street', 'Washington']);
  });

  it('names no country or state in a disputed area', () => {
    const at = (tags: Record<string, string>, ...countries: string[]) =>
      addressLines(addr(tags), {
        context: { city: unit('city', 'Севастополь'), claims: countries.map((country) => ({ country, state: unit('state', 'x'), boundaries: [] })) },
      });
    const tags = { street: 'проспект Победы', housenumber: '44', country: 'RU', state: 'x' };
    expect(at(tags, 'RU', 'UA')).toEqual(['проспект Победы, 44', 'Севастополь']);
    // Written differently by those who claim it, so as in most countries,
    // whatever the place's own tag says.
    expect(at({ street: 'Main Street', housenumber: '1', country: 'US' }, 'CH', 'US')).toEqual(['Main Street 1', 'Севастополь']);
  });

  it('writes the address as people in the country do', () => {
    expect(
      lines('US', { housenumber: '7011', street: 'West 159th Street', state: 'IL' }, { city: unit('city', 'Tinley Park'), postcode: '60477' }),
    ).toEqual(['7011 West 159th Street', 'Tinley Park, IL 60477']);
    expect(lines('US', { street: 'Main Street', postcode: '60477', state: 'IL' })).toEqual(['Main Street', 'IL 60477']);
    expect(lines('FR', { housenumber: '12', street: 'Rue de Lyon' }, { city: unit('city', 'Paris'), postcode: '75012' })).toEqual([
      '12 Rue de Lyon',
      '75012 Paris',
    ]);
    expect(lines('GB', { housenumber: '1082', street: 'Warwick Road', postcode: 'B27 6BH' }, { city: unit('city', 'Birmingham') })).toEqual([
      '1082 Warwick Road',
      'Birmingham',
      'B27 6BH',
    ]);
    expect(
      lines('BR', { street: 'Rua Augusta', housenumber: '900', state: 'SP' }, {
        city: unit('city', 'São Paulo'),
        neighbourhood: unit('suburb', 'Consolação'),
        postcode: '01304-001',
      }),
    ).toEqual(['Rua Augusta, 900', 'Consolação', 'São Paulo - SP', '01304-001']);
  });

  it('puts a Turkish neighbourhood before the street, by its own name', () => {
    const izmir: AddressContext = {
      city: unit('city', 'İzmir', { tr: 'İzmir' }),
      neighbourhood: unit('neighbourhood', 'Halkapınar', { und: 'Halkapınar Mahallesi' }),
    };
    const tags = { street: 'Pakistan Bulvarı', housenumber: '19/11A', district: 'Konak' };
    expect(lines('TR', tags, izmir)).toEqual(['Halkapınar Mahallesi', 'Pakistan Bulvarı 19/11A', 'Konak/İzmir']);
    expect(lines('TR', { ...tags, neighbourhood: 'Alsancak' }, izmir)[0]).toBe('Alsancak');
    expect(lines('TR', tags, izmir, ['neighbourhood'])[0]).toBe('Pakistan Bulvarı 19/11A');
  });

  it('gives the district, block and house of a Japanese address', () => {
    const joetsu = { postcode: '942-0061', province: '新潟県', city: '上越市' };
    expect(lines('JP', { ...joetsu, neighbourhood: '新田1丁目', block_number: '6', housenumber: '2' })).toEqual([
      '〒942-0061',
      '新潟県上越市新田1丁目6-2',
    ]);
    expect(lines('JP', { city: '千葉市', suburb: '中央区', quarter: '本町', neighbourhood: '2丁目', block_number: '2' })).toEqual([
      '千葉市中央区本町2丁目2',
    ]);
    expect(lines('JP', { neighbourhood: '東寺山町', block_number: '820番', housenumber: '19号' })).toEqual(['東寺山町820番19号']);
    // A number in addr:neighbourhood, in a town of a county.
    expect(
      lines('JP', { province: '石川県', county: '鳳珠郡', city: '能登町', quarter: '小木', neighbourhood: '15', block_number: '13', housenumber: '1' }),
    ).toEqual(['石川県鳳珠郡能登町小木15-13-1']);
    expect(lines('JP', { postcode: '943-0804', city: '上越市', street: '新光町', housenumber: '2-1-7' })).toEqual([
      '〒943-0804',
      '上越市新光町2-1-7',
    ]);
    expect(lines('JP', { neighbourhood: 'Shinden 1-chome', block_number: '6', housenumber: '2', city: 'Joetsu' })).toEqual([
      '6-2 Shinden 1-chome',
      'Joetsu',
    ]);
    expect(lines('JP', { housenumber: '1-151-25', street: 'Onda-cho', city: 'Kariya' })).toEqual(['1-151-25 Onda-cho', 'Kariya']);
  });

  it('writes East Asian addresses in the order of their script', () => {
    expect(lines('JP', { postcode: '260-0013', province: '千葉県' }, chiba)).toEqual(['〒260-0013', '千葉県千葉市']);
    expect(lines('JP', { street: 'Chuo-dori', postcode: '260-0013' }, chiba)).toEqual(['Chuo-dori', 'Chiba', '260-0013']);
    expect(
      lines('KR', { street: '중앙로', housenumber: '5', province: '경상북도' }, {
        city: unit('city', '포항시', { en: 'Pohang-si' }),
        neighbourhood: unit('district', '남구', { en: 'Nam-gu' }),
      }),
    ).toEqual(['경상북도 포항시 남구', '중앙로 5']);
    expect(lines('CN', { street: '文苑南路', housenumber: '228' }, { city: { names: { en: 'Haining', zh: '海宁市' } } })).toEqual([
      '海宁市',
      '文苑南路 228',
    ]);
    setAppLanguage('ja');
    expect(lines('JP', { postcode: '260-0013' }, chiba)).toEqual(['〒260-0013', '千葉市']);
  });
});
