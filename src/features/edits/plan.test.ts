// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import type { TagChange } from '../../lib/data/editsTiles.ts';
import { applyPlan, decide, lineState, planOf, sourceValue, suggestion, valueAfter, type Decisions } from './plan.ts';
import { sheetRows } from './sheetRows.ts';
import { tagRows } from './tagDiff.ts';

const changes: TagChange[] = [
  { key: 'opening_hours', old: 'Mo-Sa 09:00-24:00', new: 'Mo-Su 09:00-23:00', reason: 'over_60_min' },
  { key: 'phone', old: null, new: '+41 44 211 06 60', reason: 'missing_in_osm' },
  { key: 'opening_hours:covid19', old: 'off', new: null, reason: 'differs' },
  { key: 'website', old: 'http://a.ch', new: 'http://a.ch', reason: 'needs_review', atp: 'https://a.ch/zh' },
  { key: 'email', old: 'a@a.ch', new: 'b@a.ch', reason: 'differs', approved: false },
  { key: 'fax', old: '1', new: '2', reason: 'differs' },
  { key: 'contact:email', old: null, new: 'c@a.ch', reason: 'missing_in_osm' },
];

const live = {
  name: 'Burger King',
  'addr:street': 'Bahnhofplatz',
  check_date: '2023-04-11',
  opening_hours: 'Mo-Sa 09:00-24:00',
  'opening_hours:covid19': 'off',
  website: 'http://a.ch',
  email: 'a@a.ch',
  // Changed on OpenStreetMap since the run.
  fax: '3',
  // Already as suggested.
  'contact:email': 'c@a.ch',
};

const atp = {
  name: 'Burger King',
  'addr:street': 'Bahnhofpl.',
  opening_hours: 'Mo-Su 09:00-23:00',
  phone: '044 211 06 60',
  website: 'https://a.ch/zh',
  email: 'b@a.ch',
};

const rows = sheetRows(tagRows(changes, live), live, atp);
const row = (key: string) => rows.find((r) => r.key === key)!;

describe('sourceValue', () => {
  it('takes the value the edit writes for a key it touches', () => {
    // The pipeline formats the phone number; AllThePlaces' raw one isn't shown.
    expect(sourceValue(row('phone'))).toBe('+41 44 211 06 60');
    expect(sourceValue(row('opening_hours:covid19'))).toBeUndefined();
    expect(sourceValue(row('website'))).toBe('https://a.ch/zh');
    expect(sourceValue(row('contact:email'))).toBe('c@a.ch');
  });

  it('takes AllThePlaces’ value for other keys', () => {
    expect(sourceValue(row('addr:street'))).toBe('Bahnhofpl.');
    expect(sourceValue(row('check_date'))).toBeUndefined();
  });

  it('has none without a source column', () => {
    const inside = sheetRows(tagRows([], live), live, undefined);
    expect(inside.map(sourceValue).every((v) => v === undefined)).toBe(true);
  });
});

describe('suggestion', () => {
  it('pre-approves additions, changes and removals', () => {
    expect(suggestion(row('opening_hours'))).toBe('Mo-Su 09:00-23:00');
    expect(suggestion(row('phone'))).toBe('+41 44 211 06 60');
    expect(suggestion(row('opening_hours:covid19'))).toBeNull();
  });

  it('pre-approves no review, no change the pipeline holds back, no conflict and nothing done', () => {
    for (const key of ['website', 'email', 'fax', 'contact:email', 'name', 'addr:street']) {
      expect(suggestion(row(key)), key).toBeUndefined();
    }
  });
});

describe('lineState', () => {
  it('starts pre-approved changes as edited', () => {
    expect(lineState(row('opening_hours'), undefined)).toBe('edited');
    expect(lineState(row('phone'), undefined)).toBe('edited');
    expect(lineState(row('opening_hours:covid19'), undefined)).toBe('edited');
  });

  it('marks differing strings as different, and nothing else', () => {
    expect(lineState(row('addr:street'), undefined)).toBe('different');
    expect(lineState(row('website'), undefined)).toBe('different');
    expect(lineState(row('email'), undefined)).toBe('different');
    expect(lineState(row('fax'), undefined)).toBe('different');
    expect(lineState(row('name'), undefined)).toBe('same');
    expect(lineState(row('contact:email'), undefined)).toBe('same');
    // Only OpenStreetMap has the key: the source just doesn't know it.
    expect(lineState(row('check_date'), undefined)).toBe('same');
  });

  it('counts a key that only the source has as different', () => {
    const only = sheetRows([], { name: 'Burger King' }, { name: 'Burger King', operator: 'Dripfaff GmbH' });
    expect(only.map((r) => lineState(r, undefined))).toEqual(['same', 'different']);
  });

  it('follows the mapper’s decision', () => {
    expect(lineState(row('opening_hours'), { kind: 'drop' })).toBe('different');
    expect(lineState(row('addr:street'), { kind: 'set', value: 'Bahnhofpl.' })).toBe('edited');
    expect(lineState(row('addr:street'), { kind: 'set', value: 'Bahnhofplatz' })).toBe('different');
    expect(lineState(row('name'), { kind: 'set', value: 'Burger King' })).toBe('same');
    expect(lineState(row('check_date'), { kind: 'remove' })).toBe('edited');
    expect(lineState(row('phone'), { kind: 'remove' })).toBe('different');
  });
});

describe('decide', () => {
  it('leaves no trace for the default value', () => {
    expect(decide(row('opening_hours'), 'Mo-Su 09:00-23:00')).toBeUndefined();
    expect(decide(row('name'), 'Burger King')).toBeUndefined();
    expect(decide(row('phone'), '+41 44 211 06 60')).toBeUndefined();
  });

  it('drops a pre-approved change when OpenStreetMap’s value is picked', () => {
    expect(decide(row('opening_hours'), 'Mo-Sa 09:00-24:00')).toEqual({ kind: 'drop' });
    expect(decide(row('phone'), null)).toEqual({ kind: 'drop' });
    expect(decide(row('opening_hours:covid19'), 'off')).toEqual({ kind: 'drop' });
  });

  it('keeps the mapper’s own values and removals', () => {
    expect(decide(row('opening_hours'), 'Mo-Su 09:00-23:00; PH off')).toEqual({ kind: 'set', value: 'Mo-Su 09:00-23:00; PH off' });
    expect(decide(row('opening_hours:covid19'), 'on')).toEqual({ kind: 'set', value: 'on' });
    expect(decide(row('check_date'), null)).toEqual({ kind: 'remove' });
  });

  it('round-trips through valueAfter', () => {
    for (const r of rows) {
      for (const value of [null, r.osm ?? null, sourceValue(r) ?? null, 'x']) {
        expect(valueAfter(r, decide(r, value)), `${r.key}=${value}`).toBe(value);
      }
    }
  });
});

describe('planOf', () => {
  it('lists the pre-approved changes by default', () => {
    expect(planOf(rows, {})).toEqual([
      { key: 'opening_hours', from: 'Mo-Sa 09:00-24:00', to: 'Mo-Su 09:00-23:00', whose: 'pipeline' },
      { key: 'opening_hours:covid19', from: 'off', to: null, whose: 'pipeline' },
      { key: 'phone', from: null, to: '+41 44 211 06 60', whose: 'pipeline' },
    ]);
  });

  it('leaves dropped changes out, and lists the mapper’s own', () => {
    const decisions: Decisions = {
      'opening_hours:covid19': { kind: 'drop' },
      opening_hours: { kind: 'set', value: 'Mo-Su 09:00-23:00; PH off' },
      'addr:street': { kind: 'set', value: 'Bahnhofplatz' },
      check_date: { kind: 'remove' },
      email: { kind: 'set', value: 'b@a.ch' },
    };
    expect(planOf(rows, decisions)).toEqual([
      { key: 'check_date', from: '2023-04-11', to: null, whose: 'mapper' },
      { key: 'email', from: 'a@a.ch', to: 'b@a.ch', whose: 'mapper' },
      { key: 'opening_hours', from: 'Mo-Sa 09:00-24:00', to: 'Mo-Su 09:00-23:00; PH off', whose: 'mapper' },
      { key: 'phone', from: null, to: '+41 44 211 06 60', whose: 'pipeline' },
    ]);
  });

  it('is empty when everything is dropped or set back', () => {
    const decisions: Decisions = {
      opening_hours: { kind: 'drop' },
      phone: { kind: 'drop' },
      'opening_hours:covid19': { kind: 'set', value: 'off' },
    };
    expect(planOf(rows, decisions)).toEqual([]);
  });

  it('works on a place with no edit', () => {
    const plain = sheetRows([], live, atp);
    expect(planOf(plain, {})).toEqual([]);
    expect(planOf(plain, { 'addr:street': { kind: 'set', value: 'Bahnhofpl.' } })).toEqual([
      { key: 'addr:street', from: 'Bahnhofplatz', to: 'Bahnhofpl.', whose: 'mapper' },
    ]);
  });
});

describe('applyPlan', () => {
  it('adds, changes and removes tags', () => {
    const after = applyPlan(live, planOf(rows, {}));
    expect(after.opening_hours).toBe('Mo-Su 09:00-23:00');
    expect(after.phone).toBe('+41 44 211 06 60');
    expect('opening_hours:covid19' in after).toBe(false);
    expect(after.name).toBe('Burger King');
  });
});
