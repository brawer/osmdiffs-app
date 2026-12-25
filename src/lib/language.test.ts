// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import { appDirection, appLanguage, countryName, formatNumber, parseLanguage, pickLanguage, setAppLanguage, textDirection } from './language.ts';

describe('parseLanguage', () => {
  it('canonicalizes BCP 47 tags', () => {
    expect(parseLanguage('de-ch')).toBe('de-CH');
    expect(parseLanguage('ZH-hant-tw')).toBe('zh-Hant-TW');
    expect(parseLanguage('iw')).toBe('he');
    expect(parseLanguage('ar')).toBe('ar');
  });

  it('ignores what is not a language tag', () => {
    expect(parseLanguage(null)).toBeUndefined();
    expect(parseLanguage('')).toBeUndefined();
    expect(parseLanguage('not a tag')).toBeUndefined();
    expect(parseLanguage('en_US')).toBeUndefined();
  });
});

describe('textDirection', () => {
  it('runs right-to-left for languages in right-to-left scripts', () => {
    for (const tag of ['ar', 'ar-EG', 'he', 'fa', 'ur', 'ps', 'ckb', 'dv', 'yi', 'syr', 'nqo', 'ff-Adlm', 'pa-Arab']) {
      expect(textDirection(tag), tag).toBe('rtl');
    }
  });

  it('runs left-to-right for everything else', () => {
    for (const tag of ['en', 'de-CH', 'zh-Hant-TW', 'ja', 'ru', 'hi', 'pa', 'az', 'ku', 'ff', 'tr', 'und', 'xx']) {
      expect(textDirection(tag), tag).toBe('ltr');
    }
  });
});

describe('pickLanguage', () => {
  it('takes the closest name', () => {
    const names = { de: 'Gemeinde Köniz', en: 'Municipality of Köniz', 'fr-CH': 'Commune de Köniz' };
    expect(pickLanguage(names, 'de-CH')).toBe('Gemeinde Köniz');
    expect(pickLanguage(names, 'en-GB')).toBe('Municipality of Köniz');
    expect(pickLanguage(names, 'fr')).toBe('Commune de Köniz');
    expect(pickLanguage({ 'de-ch': 'a', de: 'b' }, 'de-CH')).toBe('a');
  });

  it('keeps scripts apart', () => {
    const names = { en: 'Post', 'zh-Hans': '邮政', 'zh-Hant': '郵政' };
    expect(pickLanguage(names, 'zh-TW')).toBe('郵政');
    expect(pickLanguage(names, 'zh-CN')).toBe('邮政');
    expect(pickLanguage({ en: 'Post', 'zh-TW': '郵政' }, 'zh-Hans')).toBe('Post');
  });

  it('falls back to English, then to the first by tag', () => {
    expect(pickLanguage({ de: 'Stadt', en: 'City' }, 'ja')).toBe('City');
    expect(pickLanguage({ de: 'Stadt', 'en-GB': 'City' }, 'ja')).toBe('City');
    expect(pickLanguage({ it: 'Città', de: 'Stadt' }, 'ja')).toBe('Stadt');
    expect(pickLanguage({}, 'ja')).toBeUndefined();
  });
});

describe('setAppLanguage', () => {
  afterEach(() => setAppLanguage(undefined, undefined));

  it('is English without a language', () => {
    setAppLanguage(undefined, undefined);
    expect(appLanguage()).toBe('en');
    expect(appDirection()).toBe('ltr');
  });

  it('marks up the page with the language and its direction', () => {
    const root = { lang: '', dir: '' } as HTMLElement;
    setAppLanguage('ar', root);
    expect(appLanguage()).toBe('ar');
    expect(appDirection()).toBe('rtl');
    expect(root).toEqual({ lang: 'ar', dir: 'rtl' });
    setAppLanguage(undefined, root);
    expect(root).toEqual({ lang: 'en', dir: 'ltr' });
  });
});

describe('formatNumber', () => {
  afterEach(() => setAppLanguage(undefined));

  it('writes numbers the way the interface language does', () => {
    expect(formatNumber(16183)).toBe('16,183');
    setAppLanguage('de-CH');
    expect(formatNumber(16183)).toBe("16'183");
    setAppLanguage('de');
    expect(formatNumber(16183)).toBe('16.183');
  });

  it('keeps numbers in order on right-to-left pages', () => {
    // Unlike the apostrophe of a Swiss browser, the comma separates
    // digits in either direction (Unicode bidi rule W4).
    setAppLanguage('he');
    expect(formatNumber(16183)).toBe('16,183');
  });
});

describe('countryName', () => {
  afterEach(() => setAppLanguage(undefined));

  it('names a country in the interface language', () => {
    expect(countryName('CH')).toBe('Switzerland');
    setAppLanguage('de-CH');
    expect(countryName('CH')).toBe('Schweiz');
    setAppLanguage('he');
    expect(countryName('CH')).toBe('שווייץ');
  });

  it('uses the short name', () => {
    expect(countryName('HK')).toBe('Hong Kong');
    expect(countryName('US')).toBe('US');
  });

  it('leaves a value that is no country code as it is', () => {
    for (const value of ['', 'ch', 'UK', 'XX', 'ZZ', 'CHE', '756', 'Schweiz', 'CH;LI']) {
      expect(countryName(value)).toBe(value);
    }
  });
});
