// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { TagChange } from '../../lib/data/editsTiles.ts';
import { concerns, countRows, diffValues, qidsIn, tagRows, tagsAfter, tagsAsText, tokenize, unchangedTags } from './tagDiff.ts';

const changes: TagChange[] = [
  { key: 'phone', old: null, new: '+41 44 211 22 33', reason: 'missing_in_osm' },
  { key: 'opening_hours', old: 'Mo-Fr 09:00-18:00', new: 'Mo-Fr 08:30-18:00', reason: 'small' },
  { key: 'fax', old: '+41 44 211 22 34', new: null, reason: 'differs' },
  { key: 'website', old: 'https://example.ch/', new: 'https://example.ch/zuerich', reason: 'generic_value' },
  { key: 'email', old: 'info@example.ch', new: 'hello@example.ch', reason: 'differs' },
];
const review: TagChange = {
  key: 'opening_hours',
  old: 'Apr-Oct Mo-Su 10:00-18:00',
  new: 'Apr-Oct Mo-Su 10:00-18:00',
  reason: 'needs_review',
  atp: 'Mo-Su 10:00-18:00',
};

describe('tagRows', () => {
  it('takes the archived values without a live element', () => {
    expect(tagRows(changes, undefined).map((r) => [r.key, r.state, r.osm, r.proposed])).toEqual([
      ['phone', 'add', null, '+41 44 211 22 33'],
      ['opening_hours', 'change', 'Mo-Fr 09:00-18:00', 'Mo-Fr 08:30-18:00'],
      ['fax', 'remove', '+41 44 211 22 34', null],
      ['website', 'change', 'https://example.ch/', 'https://example.ch/zuerich'],
      ['email', 'change', 'info@example.ch', 'hello@example.ch'],
    ]);
  });

  it('checks each change against the live tags', () => {
    const live = {
      opening_hours: 'Mo-Fr 09:00-18:00',
      fax: '+41 44 211 22 34',
      website: 'https://example.ch/zuerich',
      email: 'zuerich@example.ch',
    };
    const rows = tagRows(changes, live);
    expect(rows.map((r) => r.state)).toEqual(['add', 'change', 'remove', 'done', 'conflict']);
    expect(rows[4]).toMatchObject({ osm: 'zuerich@example.ch', then: 'info@example.ch', proposed: 'hello@example.ch' });
    expect(countRows(rows)).toEqual({ open: 3, done: 1, review: 0, conflict: 1 });
  });

  it('counts a removed tag that is gone as done, and a tag added meanwhile as a conflict', () => {
    const rows = tagRows(changes, { website: 'https://example.ch/', phone: '+41 44 000 00 00' });
    expect(rows.find((r) => r.key === 'fax')?.state).toBe('done');
    expect(rows.find((r) => r.key === 'phone')?.state).toBe('conflict');
  });

  it('suggests nothing for a review, and shows AllThePlaces’ value', () => {
    const [row] = tagRows([review], { opening_hours: review.old! });
    expect(row).toEqual({
      key: 'opening_hours',
      state: 'review',
      osm: review.old,
      atp: 'Mo-Su 10:00-18:00',
      reason: 'needs_review',
    });
  });
});

describe('tagsAfter', () => {
  it('applies the open suggestions to the live tags', () => {
    const live = { name: 'Example', fax: '+41 44 211 22 34', email: 'zuerich@example.ch', opening_hours: review.old! };
    const rows = tagRows([...changes, review], live);
    const after = tagsAfter(rows, live);
    expect(after).toMatchObject({ name: 'Example', phone: '+41 44 211 22 33', email: 'zuerich@example.ch' });
    expect(after.fax).toBeUndefined();
    expect(after.opening_hours).toBe(review.old);
    expect(tagsAsText({ a: '1', b: '2' })).toBe('a=1\nb=2');
  });
});

describe('unchangedTags', () => {
  it('lists the live tags no change touches, by key', () => {
    expect(unchangedTags(changes, { name: 'X', amenity: 'cafe', phone: '1' })).toEqual([
      ['amenity', 'cafe'],
      ['name', 'X'],
    ]);
  });
});

describe('diffValues', () => {
  const marked = (segments: { text: string; changed: boolean }[]) =>
    segments.filter((s) => s.changed).map((s) => s.text);

  it('splits into digits, letters and the rest', () => {
    expect(tokenize('Mo-Fr 08:00-18:30')).toEqual(['Mo', '-', 'Fr', ' ', '08', ':', '00', '-', '18', ':', '30']);
    expect(tokenize('Zürich')).toEqual(['Zürich']);
  });

  it('marks only what differs, even in several places', () => {
    const d = diffValues('Mo-Fr 08:00-18:30; Sa 09:00-17:00', 'Mo-Fr 08:00-19:00; Sa 08:00-17:00');
    expect(marked(d.before)).toEqual(['18', '30', '09']);
    expect(marked(d.after)).toEqual(['19', '00', '08']);
    expect(d.before.map((s) => s.text).join('')).toBe('Mo-Fr 08:00-18:30; Sa 09:00-17:00');
  });

  it('marks an insertion on one side only', () => {
    const d = diffValues('https://www.amavita.ch/', 'https://www.amavita.ch/de/apotheke/');
    expect(marked(d.before)).toEqual([]);
    expect(marked(d.after)).toEqual(['de/apotheke/']);
  });
});

describe('Wikidata IDs and warnings', () => {
  it('finds the IDs in a value', () => {
    expect(qidsIn('Q1;Q22; q3;Q0')).toEqual(['Q1', 'Q22']);
    expect(qidsIn(null)).toEqual([]);
  });

  it('matches a warning about a key to its contact: form', () => {
    expect(concerns(new Set(['email']), 'contact:email')).toBe(true);
    expect(concerns(new Set(['email']), 'email')).toBe(true);
    expect(concerns(new Set(['email']), 'phone')).toBe(false);
  });
});
