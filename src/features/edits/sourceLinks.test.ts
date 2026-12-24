// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { sourceName } from './sourceLinks.ts';

describe('sourceName', () => {
  it('is the brand, whether or not the index is loaded', () => {
    const lidl = [{ spider: 'lidl_ch', spiderName: 'Lidl Schweiz' }];
    expect(sourceName('Lidl', lidl, undefined)).toBe('Lidl');
    expect(sourceName('Lidl', lidl, { lidl_ch: { name: 'Lidl Schweiz' } })).toBe('Lidl');
  });

  it('falls back to the spiders, each once', () => {
    const spiders = ['a_ch', 'b_ch', 'a_ch'].map((spider) => ({ spider }));
    expect(sourceName(undefined, spiders, undefined)).toBe('a_ch · b_ch');
    expect(sourceName(undefined, spiders, { a_ch: { name: 'A' } })).toBe('A · b_ch');
  });

  it('names the spiders as details.zip does, else as the index does', () => {
    const spiders = [
      { spider: 'opentransportdata_swiss', spiderName: 'OpenTransportData.swiss' },
      { spider: 'b_ch', spiderName: undefined },
    ];
    const index = { opentransportdata_swiss: { name: 'Other' }, b_ch: { name: 'B' } };
    expect(sourceName(undefined, spiders, undefined)).toBe('OpenTransportData.swiss · b_ch');
    expect(sourceName(undefined, spiders, index)).toBe('OpenTransportData.swiss · B');
  });

  it('is undefined without a brand and spiders', () => {
    expect(sourceName(undefined, [], undefined)).toBeUndefined();
  });
});
