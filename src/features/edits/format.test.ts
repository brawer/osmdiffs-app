// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import { setAppLanguage } from '../../lib/language.ts';
import { formatDay, formatMeters } from './format.ts';

afterEach(() => setAppLanguage(undefined, undefined));

// Languages differ in which space goes before the unit, if any.
const meters = (m: number, language?: string) => formatMeters(m, language).replace(/\s/g, ' ');

describe('formatMeters', () => {
  it('switches to kilometers', () => {
    expect([0, 157.4, 999.4, 999.6, 1540, 9940, 12400].map((m) => meters(m))).toEqual([
      '0 m',
      '157 m',
      '999 m',
      '1.0 km',
      '1.5 km',
      '9.9 km',
      '12 km',
    ]);
  });

  it('writes the number and the unit as the language does', () => {
    expect(meters(1540, 'de')).toBe('1,5 km');
    expect(meters(1540, 'et')).toBe('1,5 km');
    expect(meters(157, 'he')).toContain('מ׳');
    expect(meters(157, 'ja')).toBe('157 m');
  });

  it('is in English by default, whatever the interface language', () => {
    setAppLanguage('he', undefined);
    expect(meters(157)).toBe('157 m');
  });
});

describe('formatDay', () => {
  it('is in the interface language', () => {
    expect(formatDay('2026-12-01')).toBe('Dec 1');
    setAppLanguage('de', undefined);
    expect(formatDay('2026-12-01')).toBe('1. Dez.');
  });

  it('leaves what is not a date alone', () => {
    expect(formatDay('soon')).toBe('soon');
  });
});
