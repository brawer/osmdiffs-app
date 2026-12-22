// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import { isVerified, markVerified, preferredEditor, setPreferredEditor, verifyPages } from './verify.ts';

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('verify', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeStorage());
    vi.stubGlobal('sessionStorage', fakeStorage());
  });

  it('opens iD until JOSM is picked', () => {
    expect(preferredEditor()).toBe('id');
    setPreferredEditor('josm');
    expect(preferredEditor()).toBe('josm');
  });

  it('remembers verified edits', () => {
    expect(isVerified('a')).toBe(false);
    markVerified('a');
    markVerified('b');
    markVerified('a');
    expect(isVerified('a')).toBe(true);
    expect(isVerified('b')).toBe(true);
    expect(isVerified('c')).toBe(false);
  });

  it('works without storage', () => {
    vi.stubGlobal('localStorage', undefined);
    vi.stubGlobal('sessionStorage', undefined);
    markVerified('a');
    expect(isVerified('a')).toBe(false);
    expect(preferredEditor()).toBe('id');
  });
});

describe('verifyPages', () => {
  it('lists store pages, then tag URLs, each page once', () => {
    const record = {
      sources: [
        { spider: 'toyota_ch', sourceUrl: 'https://www.toyota.ch/haendler/zuerich' },
        { spider: 'honda_ch' },
        { spider: 'hyundai_ch', sourceUrl: 'https://hyundai.ch/d/42' },
        { spider: 'toyota_ch_2', sourceUrl: 'https://www.toyota.ch/haendler/zuerich' },
      ],
      warnings: [],
      changes: [
        { key: 'website', old: null, new: 'https://example.ch/', reason: 'x', atp: 'https://example.ch/' },
        { key: 'opening_hours', old: null, new: 'Mo-Fr 08:00-18:00', reason: 'x' },
      ],
    } as unknown as EditRecord;
    const live = {
      'heritage:website': 'https://denkmal.example.org/7',
      'contact:website': 'http://example.ch',
      'website:en': 'https://example.ch/en; https://hyundai.ch/d/42/',
      name: 'Garage',
    };
    expect(verifyPages(record, live).map((p) => [p.site, p.via])).toEqual([
      ['toyota.ch', 'toyota_ch'],
      ['hyundai.ch', 'hyundai_ch'],
      ['example.ch', 'website'],
      ['denkmal.example.org', 'heritage:website'],
      ['example.ch', 'website:en'],
    ]);
  });
});

describe('verifyPages for street-level checks', () => {
  it('offers photos nearby first', () => {
    const record = {
      position: [8.5538435, 47.3705417],
      warnings: [{ code: 'needs_street_level_verification', params: [] }],
      sources: [{ spider: 'stadt_zuerich_ch', sourceUrl: 'https://www.stadt-zuerich.ch/brunnen/322' }],
      changes: [],
    } as unknown as EditRecord;
    expect(verifyPages(record).map((p) => p.url)).toEqual([
      'https://www.mapillary.com/app/?lat=47.3705417&lng=8.5538435&z=19',
      'https://api.panoramax.xyz/#focus=map&map=19/47.3705417/8.5538435',
      'https://www.stadt-zuerich.ch/brunnen/322',
    ]);
  });
});
