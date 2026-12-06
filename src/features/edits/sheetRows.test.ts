// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { TagChange } from '../../lib/data/editsTiles.ts';
import { atpFromChanges, osmFromChanges, sheetRows } from './sheetRows.ts';
import { tagRows } from './tagDiff.ts';

const changes: TagChange[] = [
  { key: 'opening_hours', old: 'Mo-Fr 08:00-18:00', new: 'Mo-Fr 08:00-19:00', reason: 'small' },
  { key: 'phone', old: null, new: '+41 44 211 00 00', reason: 'missing_in_osm' },
  { key: 'check_date', old: '2026-04-19', new: null, reason: 'differs' },
  { key: 'website', old: 'http://a.ch', new: 'http://a.ch', reason: 'needs_review', atp: 'https://a.ch/zh' },
];

describe('sheetRows', () => {
  const live = { name: 'Backwerk', brand: 'BackWerk', opening_hours: 'Mo-Fr 08:00-18:00', check_date: '2026-04-19', website: 'http://a.ch' };
  const atp = { name: 'BW Sihlquai', brand: 'BackWerk', opening_hours: 'Mo-Fr 08:00-19:00', phone: '044 211 00 00', website: 'https://a.ch/zh' };
  const rows = sheetRows(tagRows(changes, live), live, atp);
  const row = (key: string) => rows.find((r) => r.key === key)!;

  it('lines up every key of both sources, the first keys first', () => {
    expect(rows.map((r) => r.key)).toEqual(['name', 'brand', 'check_date', 'opening_hours', 'phone', 'website']);
  });

  it('compares the sources, whatever the edit does', () => {
    expect(row('name')).toMatchObject({ agreement: 'differ', inAtp: false });
    expect(row('name').plan).toBeUndefined();
    expect(row('brand').agreement).toBe('same');
    expect(row('check_date').agreement).toBe('osm-only');
    expect(row('website')).toMatchObject({ agreement: 'differ', inAtp: false });
  });

  it('shows the new value where AllThePlaces has it, else on its own', () => {
    expect(row('opening_hours')).toMatchObject({ inAtp: true, plan: { state: 'change' } });
    // The edit writes the phone number in another notation.
    expect(row('phone')).toMatchObject({ agreement: 'atp-only', inAtp: false, plan: { state: 'add', proposed: '+41 44 211 00 00' } });
    expect(row('check_date')).toMatchObject({ inAtp: false, plan: { state: 'remove' } });
  });

  it('has no AllThePlaces column for a place inside the element', () => {
    const inside = sheetRows(tagRows([{ key: 'atm', old: null, new: 'yes', reason: 'missing_in_osm' }], live), live, undefined);
    expect(inside.every((r) => r.agreement === 'none' && r.atp === undefined)).toBe(true);
    expect(inside.find((r) => r.key === 'atm')).toMatchObject({ inAtp: false, plan: { state: 'add' } });
  });

  it('makes do with the changes in older files', () => {
    expect(atpFromChanges(changes)).toEqual({
      opening_hours: 'Mo-Fr 08:00-19:00',
      phone: '+41 44 211 00 00',
      website: 'https://a.ch/zh',
    });
    expect(osmFromChanges(changes)).toEqual({
      opening_hours: 'Mo-Fr 08:00-18:00',
      check_date: '2026-04-19',
      website: 'http://a.ch',
    });
  });
});
