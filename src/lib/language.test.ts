// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import { appDirection, appLanguage, formatNumber, parseLanguage, setAppLanguage, textDirection } from './language.ts';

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
