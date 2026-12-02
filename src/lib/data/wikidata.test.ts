// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { entitiesUrl, fetchLabels, knownLabel, parseLabels, preferredLanguages } from './wikidata.ts';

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
});
