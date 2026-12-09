// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TagChange } from '../../lib/data/editsTiles.ts';
import EditSheet from './EditSheet.tsx';
import type { Decisions } from './plan.ts';
import { sheetRows } from './sheetRows.ts';
import { tagRows } from './tagDiff.ts';

const changes: TagChange[] = [
  { key: 'opening_hours', old: 'Mo-Sa 09:00-24:00', new: 'Mo-Su 09:00-23:00', reason: 'over_60_min' },
  { key: 'phone', old: null, new: '+41 44 211 06 60', reason: 'missing_in_osm' },
  { key: 'opening_hours:covid19', old: 'off', new: null, reason: 'differs' },
];
const live = {
  name: 'Burger King',
  'addr:street': 'Bahnhofplatz',
  check_date: '2023-04-11',
  opening_hours: 'Mo-Sa 09:00-24:00',
  'opening_hours:covid19': 'off',
};
const atp = { name: 'Burger King', 'addr:street': 'Bahnhofpl.', opening_hours: 'Mo-Su 09:00-23:00', phone: '044 211 06 60', operator: 'Dripfaff GmbH' };

function render(decisions: Decisions, source = true): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(
    <EditSheet
      rows={sheetRows(tagRows(changes, live), live, source ? atp : undefined)}
      decisions={decisions}
      mark={{ class: 'food' }}
      osmHead={{ href: 'https://www.openstreetmap.org/node/1' }}
      atpHead={source ? { href: 'https://alltheplaces.xyz/', name: 'Burger King' } : undefined}
      version={14}
      labelOf={() => undefined}
      warnedKeys={new Set()}
    />,
  );
  return host;
}

// Each line's key and state, in order.
function states(host: HTMLElement): string[] {
  return [...host.querySelectorAll('tbody tr')].map((tr) => {
    const key = tr.querySelector('th, .sheet__card-key')!.textContent!.trim();
    const state = [...tr.classList].find((c) => c.startsWith('sheet__line--'))!.slice('sheet__line--'.length);
    return `${key}: ${state}`;
  });
}

describe('EditSheet', () => {
  it('draws each line in its state', () => {
    expect(states(render({}))).toEqual([
      'name: same',
      'operator: different',
      'addr:street: different',
      'check_date: same',
      'opening_hours: edited',
      'opening_hours:covid19: edited',
      'phone: edited',
    ]);
  });

  it('follows the mapper’s decisions', () => {
    const host = render({
      opening_hours: { kind: 'drop' },
      'addr:street': { kind: 'set', value: 'Bahnhofpl.' },
      check_date: { kind: 'remove' },
    });
    expect(states(host)).toEqual([
      'name: same',
      'operator: different',
      'addr:street: edited',
      'check_date: edited',
      'opening_hours: different',
      'opening_hours:covid19: edited',
      'phone: edited',
    ]);
  });

  it('marks = and ≠ where the source has the key', () => {
    const marks = [...render({}).querySelectorAll('tbody tr')].map((tr) => tr.querySelector('.sheet__mark')?.textContent ?? '');
    expect(marks).toEqual(['=', '≠', '≠', '', '', '', '']);
  });

  it('writes the new value under OpenStreetMap’s, or says the tag goes', () => {
    const host = render({});
    const newValues = [...host.querySelectorAll('.sheet__card-new')].map((e) => e.textContent);
    expect(newValues).toEqual([
      'New value: Mo-Su 09:00-23:00',
      'New value: Tag will be removed',
      'New value: +41 44 211 06 60',
    ]);
    expect(host.querySelector('.sheet__line--edited .sheet__none')?.textContent).toBe('no tag');
  });

  it('names the spiders in the source column’s head', () => {
    expect(render({}).querySelector('thead')?.textContent).toContain('Burger King');
  });

  it('has no source column for a place inside the element', () => {
    const host = render({}, false);
    // Key, OpenStreetMap, and the column of the lines' edit buttons.
    expect(host.querySelectorAll('thead th')).toHaveLength(3);
    expect(host.querySelectorAll('.sheet__mark')).toHaveLength(0);
  });
});
