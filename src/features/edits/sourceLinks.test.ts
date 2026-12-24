// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { sourceName } from './sourceLinks.ts';

describe('sourceName', () => {
  it('is the brand, whether or not the index is loaded', () => {
    expect(sourceName('Lidl', ['lidl_ch'], undefined)).toBe('Lidl');
    expect(sourceName('Lidl', ['lidl_ch'], { lidl_ch: { name: 'Lidl Schweiz' } })).toBe('Lidl');
  });

  it('falls back to the spiders, each once', () => {
    expect(sourceName(undefined, ['a_ch', 'b_ch', 'a_ch'], undefined)).toBe('a_ch · b_ch');
    expect(sourceName(undefined, ['a_ch', 'b_ch'], { a_ch: { name: 'A' } })).toBe('A · b_ch');
  });

  it('is undefined without a brand and spiders', () => {
    expect(sourceName(undefined, [], undefined)).toBeUndefined();
  });
});
