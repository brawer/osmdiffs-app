// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import { classLabel } from '../features/edits/classes.ts';
import { setAppLanguage } from './language.ts';
import { formatMessage, splitMessage, t, taggedIds, tagMessage, type Catalogs } from './messages.ts';

const CATALOGS: Catalogs = {
  en: { hello: 'Hello', count: '{$count :number} edits', only_en: 'Only English' },
  de: { hello: 'Hallo', count: '{$count :number} Änderungen' },
  'de-CH': { hello: 'Grüezi' },
  'zh-Hant': { hello: '你好' },
};

describe('formatMessage', () => {
  it('finds the translation for the language, or a more general one', () => {
    expect(formatMessage(CATALOGS, 'de-CH', 'hello')).toBe('Grüezi');
    expect(formatMessage(CATALOGS, 'de-AT', 'hello')).toBe('Hallo');
    expect(formatMessage(CATALOGS, 'zh-TW', 'hello')).toBe('你好');
  });

  it('falls back to English, then to the id', () => {
    expect(formatMessage(CATALOGS, 'de-CH', 'only_en')).toBe('Only English');
    expect(formatMessage(CATALOGS, 'fr', 'hello')).toBe('Hello');
    expect(formatMessage(CATALOGS, 'fr', 'missing')).toBe('missing');
  });

  it('gives a value that is a function the language of the text it goes into', () => {
    const catalogs: Catalogs = { en: { a: '{$x} away', b: '{$x} away' }, de: { a: '{$x} entfernt' } };
    const x = (language: string) => (language.startsWith('de') ? '1,5 km' : '1.5 km');
    const format = (id: string) => formatMessage(catalogs, 'de-CH', id, { x }).replace(/[\u2066-\u2069]/g, '');
    expect(format('a')).toBe('1,5 km entfernt');
    expect(format('b')).toBe('1.5 km away');
  });

  it('formats for the reader’s language, but English as English', () => {
    // The Swiss thousands separator is ’ or ', depending on the ICU version.
    const swiss = new Intl.NumberFormat('de-CH').format(12345);
    expect(swiss).not.toBe('12.345');
    expect(formatMessage(CATALOGS, 'de-CH', 'count', { count: 12345 })).toBe(`${swiss} Änderungen`);
    expect(formatMessage(CATALOGS, 'de-DE', 'count', { count: 12345 })).toBe('12.345 Änderungen');
    expect(formatMessage(CATALOGS, 'fr', 'count', { count: 12345 })).toBe('12,345 edits');
  });
});

describe('splitMessage', () => {
  const catalogs: Catalogs = { en: { a: 'See {$links}, or not.' }, de: { a: '{$links} ansehen.' }, et: { a: 'Vaata.' } };
  const split = (language: string) => {
    const { before, after, locale } = splitMessage(catalogs, language, 'a', 'links');
    return [before, after].map((s) => s.replace(/[\u2066-\u2069]/g, '')).concat(locale);
  };

  it('gives the text around a variable, wherever the translation has it', () => {
    expect(split('en')).toEqual(['See ', ', or not.', 'en']);
    expect(split('de-CH')).toEqual(['', ' ansehen.', 'de-CH']);
    expect(split('fr')).toEqual(['See ', ', or not.', 'en']);
  });

  it('has all text before a variable that the translation lacks', () => {
    expect(split('et')).toEqual(['Vaata.', '', 'et']);
  });
});

describe('t', () => {
  afterEach(() => setAppLanguage(undefined, undefined));

  it('formats the app’s own messages in the interface language', () => {
    expect(t('class.food')).toBe('Food & drink');
    setAppLanguage('xx', undefined);
    expect(classLabel('shopping')).toBe('Shopping');
  });
});

describe('tagMessage', () => {
  it('hides the id in invisible characters that taggedIds() finds again', () => {
    const tagged = tagMessage('class.food', 'Food & drink');
    expect(tagged.startsWith('Food & drink')).toBe(true);
    expect([...tagged.slice('Food & drink'.length)].every((c) => c.codePointAt(0)! >= 0xe0000)).toBe(true);
    expect(taggedIds(`${tagged} and ${tagMessage('class.tree', 'Trees')}`)).toEqual(['class.food', 'class.tree']);
    expect(taggedIds('Food & drink')).toEqual([]);
  });

  it('leaves messages alone unless the page asks for ids', () => {
    expect(t('class.food')).toBe('Food & drink');
  });
});
