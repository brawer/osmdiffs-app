// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import { setAppLanguage } from '../../lib/language.ts';
import { sourceName, spiderLabel } from './sourceLinks.ts';

afterEach(() => setAppLanguage(undefined, undefined));

describe('spiderLabel', () => {
  it('is the name for readers of any language', () => {
    const source = { spider: 'opentransportdata_swiss', spiderName: 'OpenTransportData.swiss' };
    expect(spiderLabel(source)).toBe('OpenTransportData.swiss');
    setAppLanguage('ja', undefined);
    expect(spiderLabel(source)).toBe('OpenTransportData.swiss');
  });

  it('is the name in the interface language, or else in English', () => {
    const source = { spider: 'stadt_zuerich_ch', spiderName: { de: 'Stadt Zürich', en: 'City of Zurich' } };
    expect(spiderLabel(source, { stadt_zuerich_ch: { name: 'Index' } })).toBe('City of Zurich');
    setAppLanguage('de-CH', undefined);
    expect(spiderLabel(source)).toBe('Stadt Zürich');
    setAppLanguage('ja', undefined);
    expect(spiderLabel(source)).toBe('City of Zurich');
  });

  it('is the ID of a spider without a name', () => {
    expect(spiderLabel({ spider: 'a_ch' })).toBe('a_ch');
    expect(spiderLabel({ spider: 'a_ch', spiderName: {} })).toBe('a_ch');
    expect(spiderLabel({ spider: 'a_ch' }, { a_ch: { name: 'A' } })).toBe('A');
  });
});

describe('sourceName', () => {
  const a = { spider: 'a_ch' };
  const b = { spider: 'b_ch' };

  it('is the brand, whether or not the spider has a name', () => {
    expect(sourceName('Lidl', [{ spider: 'lidl_ch' }], undefined)).toBe('Lidl');
    expect(sourceName('Lidl', [{ spider: 'lidl_ch', spiderName: 'Lidl Schweiz' }], undefined)).toBe('Lidl');
  });

  it('falls back to the spiders, each name once', () => {
    expect(sourceName(undefined, [a, b, a], undefined)).toBe('a_ch · b_ch');
    expect(sourceName(undefined, [{ ...a, spiderName: 'A' }, b], undefined)).toBe('A · b_ch');
    expect(sourceName(undefined, [a, b], { a_ch: { name: 'A' } })).toBe('A · b_ch');
  });

  it('is undefined without a brand and spiders', () => {
    expect(sourceName(undefined, [], undefined)).toBeUndefined();
  });
});
