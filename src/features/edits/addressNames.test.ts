// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import type { AddressContext } from '../../lib/data/editsTiles.ts';
import { setAppLanguage } from '../../lib/language.ts';
import { locatedPart } from './addressForm.ts';
import { addressLines } from './addressLines.ts';
import { idsToName, withWikidataNames } from './addressNames.ts';

afterEach(() => setAppLanguage(undefined));

const madrid: AddressContext = {
  state: { names: { es: 'Comunidad de Madrid' }, expected: false, wikidata: 'Q5756' },
  city: { names: { es: 'Madrid', en: 'Madrid' }, wikidata: 'Q2807' },
  postcode: '28013',
};

describe('addressNames', () => {
  it('looks up only what has no name in the interface language', () => {
    expect(idsToName(madrid, 'ES')).toEqual(['Q5756']);
    setAppLanguage('es');
    expect(idsToName(madrid, 'ES')).toEqual([]);
    expect(idsToName(undefined, 'ES')).toEqual([]);
  });

  it('keeps local names where people write the interface language', () => {
    const city = { names: {}, tag: { key: 'addr:city', value: 'New York' }, wikidata: 'Q60' };
    expect(idsToName({ city }, 'US')).toEqual([]);
    setAppLanguage('ja');
    expect(idsToName({ city }, 'US')).toEqual(['Q60']);
  });

  it('looks up a state that has only a code', () => {
    const state = { names: {}, tag: { key: 'addr:state', value: 'WLS' }, expected: false, wikidata: 'Q25' };
    expect(idsToName({ state }, 'GB')).toEqual(['Q25']);
  });

  it('shows the local name until Wikidata has answered', () => {
    const state = (nameOf: (qid: string) => string | undefined) =>
      locatedPart('addr:state', { country: 'ES', context: withWikidataNames(madrid, 'ES', nameOf) });
    expect(state(() => undefined)).toEqual({ text: 'Comunidad de Madrid' });
    expect(state(() => 'Community of Madrid')).toEqual({ text: 'Community of Madrid' });
  });

  it('names the states of all claims to a disputed area', () => {
    const state = (name: string, wikidata: string) => ({ names: { ru: name }, wikidata });
    const claims = [
      { country: 'RU', state: state('Севастополь', 'Q17436425'), boundaries: [] },
      { country: 'UA', state: state('Севастополь', 'Q2659239'), boundaries: [] },
    ];
    expect(idsToName({ claims }, undefined)).toEqual(['Q17436425', 'Q2659239']);
    const named = withWikidataNames({ claims }, undefined, (qid) => `Name of ${qid}`);
    expect(named?.claims?.map((c) => c.state?.names.en)).toEqual(['Name of Q17436425', 'Name of Q2659239']);
  });

  it('leaves an address in Japanese script as it is', () => {
    const city = { names: { ja: '袋井市' }, tag: { key: 'addr:city', value: '袋井市' }, wikidata: 'Q696021' };
    const context = withWikidataNames({ city }, 'JP', () => 'Fukuroi');
    expect(addressLines({ 'addr:neighbourhood': '上山梨四丁目' }, { country: 'JP', context })).toEqual(['袋井市上山梨四丁目']);
    expect(addressLines({ 'addr:neighbourhood': 'Kamiyamanashi' }, { country: 'JP', context })).toEqual(['Kamiyamanashi', 'Fukuroi']);
  });
});
