// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import { setAppLanguage } from '../language.ts';
import { entitiesUrl, fetchLabels, knownLabel, knownName, parseLabels, parseNames, preferredLanguages } from './wikidata.ts';

afterEach(() => setAppLanguage(undefined));

describe('wikidata', () => {
  it('asks for labels only, from any origin', () => {
    const url = new URL(entitiesUrl(['Q680727', 'Q1'], ['de', 'en']));
    expect(url.searchParams.get('ids')).toBe('Q680727|Q1');
    expect(url.searchParams.get('props')).toBe('labels');
    expect(url.searchParams.get('languages')).toBe('de|en');
    expect(url.searchParams.get('origin')).toBe('*');
  });

  it('takes the first language that has a label', () => {
    const body = {
      entities: {
        Q680727: { labels: { en: { value: 'Migros' }, de: { value: 'Migros AG' } } },
        Q1: { labels: { fr: { value: 'Univers' } } },
        Q2: { missing: '' },
      },
    };
    const labels = parseLabels(body, ['de', 'en']);
    expect(labels.get('Q680727')).toBe('Migros AG');
    expect(labels.get('Q1')).toBe('Univers');
    expect(labels.get('Q2')).toBeNull();
  });

  it('prefers the browser’s languages, then English', () => {
    expect(preferredLanguages(['de-CH', 'fr'])).toEqual(['de-ch', 'de', 'fr', 'en']);
  });

  it('fetches each ID once, and keeps the labels', async () => {
    const calls: string[] = [];
    const fetchFn = (async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({ entities: { Q42: { labels: { en: { value: 'Douglas Adams' } } } } }));
    }) as unknown as typeof fetch;
    await fetchLabels(['Q42', 'Q42'], fetchFn);
    await fetchLabels(['Q42'], fetchFn);
    expect(calls).toHaveLength(1);
    expect(knownLabel('Q42')).toBe('Douglas Adams');
  });

  it('takes names only in the language asked for, or for most languages', () => {
    const names = (language: string, labels: Record<string, { language: string; value: string }>) =>
      parseNames({ entities: { Q1: { labels } } }, language).get('Q1');
    const en = { language: 'en', value: 'Geneva' };
    expect(names('de-CH', { 'de-ch': { language: 'de', value: 'Genf' }, en })).toBe('Genf');
    expect(names('de-CH', { 'de-ch': en, de: en, en })).toBeNull();
    expect(names('en', { en: { language: 'mul', value: 'Genève' } })).toBe('Genève');
    expect(names('en', {})).toBeNull();
  });

  it('asks for the interface language too, and again after it changes', async () => {
    const asked: string[] = [];
    const fetchFn = (async (url: string) => {
      asked.push(new URL(url).searchParams.get('languages')!);
      return new Response(JSON.stringify({ entities: { Q71: { labels: { de: { language: 'de', value: 'Genf' } } } } }));
    }) as unknown as typeof fetch;
    await fetchLabels(['Q71'], fetchFn);
    expect(knownName('Q71')).toBeUndefined();
    setAppLanguage('de');
    await fetchLabels(['Q71'], fetchFn);
    await fetchLabels(['Q71'], fetchFn);
    expect(asked).toHaveLength(2);
    expect(asked[1]!.split('|')).toContain('de');
    expect(knownName('Q71')).toBe('Genf');
  });
});
