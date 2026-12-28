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
