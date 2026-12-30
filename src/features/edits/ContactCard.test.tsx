// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { TagChange } from '../../lib/data/editsTiles.ts';
import ContactCard from './ContactCard.tsx';
import type { Decisions } from './plan.ts';
import { sheetRows } from './sheetRows.ts';
import { tagRows } from './tagDiff.ts';

const changes: TagChange[] = [
  { key: 'opening_hours', old: 'Mo-Sa 09:00-24:00', new: 'Mo-Su 09:00-23:00', reason: 'over_60_min' },
  { key: 'phone', old: null, new: '+41 44 211 06 60', reason: 'missing_in_osm' },
];
const live = {
  name: 'Burger King',
  'addr:street': 'Bahnhofplatz',
  'addr:housenumber': '1',
  check_date: '2023-04-11',
  opening_hours: 'Mo-Sa 09:00-24:00',
};
const atp = { name: 'Burger King', 'addr:street': 'Bahnhofpl.', 'addr:housenumber': '1', opening_hours: 'Mo-Su 09:00-23:00', phone: '044 211 06 60' };

function render(decisions: Decisions, reviewed: ReadonlySet<string> = new Set(), open?: string, create = false, warnedKeys: ReadonlySet<string> = new Set()): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(
    <ContactCard
      rows={create ? sheetRows(tagRows(newPlace, undefined), {}, { name: 'Burger King', amenity: 'fast_food' }) : sheetRows(tagRows(changes, live), live, atp)}
      create={create}
      decisions={decisions}
      reviewed={reviewed}
      open={open}
      onOpen={() => {}}
      onDecide={() => {}}
      mark={{ class: 'food' }}
      osmHead={{ href: 'https://www.openstreetmap.org/node/1' }}
      atpHead={{ href: 'https://alltheplaces.xyz/', name: 'Burger King' }}
      labelOf={() => undefined}
      warnedKeys={warnedKeys}
    />,
  );
  return host;
}

const newPlace: TagChange[] = [
  { key: 'name', old: null, new: 'Burger King', reason: 'missing_in_osm' },
  { key: 'amenity', old: null, new: 'fast_food', reason: 'missing_in_osm' },
];

const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();

describe('ContactCard', () => {
  it('groups the lines and counts what waits for review', () => {
    const host = render({});
    // A restaurant's card offers payment methods even without any tags.
    expect([...host.querySelectorAll('.card__group-title')].map(text)).toEqual([
      'Name',
      'Address',
      'Contact',
      'Times',
      'Payment',
      'More',
    ]);
    expect(text(host.querySelector('.card__count'))).toBe('3 to review');
    expect(text(host.querySelector('.card__address .card__value'))).toBe('Bahnhofplatz 1');
    expect(host.querySelector('.card__address .card__line--review')).not.toBeNull();
  });

  it('shows the source’s one-line address, even without any address tags', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(
      <ContactCard
        rows={sheetRows([], {}, { name: 'Burger King', amenity: 'fast_food' })}
        create
        decisions={{}}
        mark={{ class: 'food' }}
        osmHead={undefined}
        atpHead={undefined}
        labelOf={() => undefined}
        warnedKeys={new Set()}
        addressLine={{ text: 'Main St 5, Evaton Mall', unparsed: [11] }}
      />,
    );
    expect([...host.querySelectorAll('.card__group-title')].map(text)).toEqual(['Name', 'Address', 'More']);
    expect(host.textContent).toContain('Main St 5, Evaton Mall');
  });

  it('completes the address from the location, but adds no line for it', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(
      <ContactCard
        rows={sheetRows([], live, atp)}
        decisions={{}}
        mark={{ class: 'food' }}
        osmHead={undefined}
        atpHead={undefined}
        labelOf={() => undefined}
        warnedKeys={new Set()}
        country="CH"
        addressContext={{ city: { names: {}, tag: { key: 'addr:city', value: 'Zürich' } }, postcode: '8001' }}
      />,
    );
    expect([...host.querySelectorAll('.card__address .card__value > span')].map(text)).toEqual(['Bahnhofplatz 1', '8001 Zürich']);
    expect(host.querySelectorAll('.card__address .card__line')).toHaveLength(1);
  });

  it('marks the lines that a warning concerns, also ones the edit leaves alone', () => {
    const marked = (key: string) =>
      [...render({}, undefined, undefined, false, new Set([key])).querySelectorAll('.card__line')]
        .filter((li) => li.textContent?.includes('⚠'))
        .map((li) => text(li.querySelector('.card__value')));
    expect(marked('addr:street')).toEqual(['Bahnhofplatz 1']);
    expect(marked('name')).toEqual(['Burger King']);
    expect(marked('no_such_tag')).toEqual([]);
  });

  it('shows one value per line: a pre-approved change first, while it waits for review', () => {
    const times = (host: HTMLElement) => [...host.querySelectorAll('.card__line')].find((li) => li.textContent?.includes('Mo-'))!;
    const host = render({});
    expect(text(times(host).querySelector('.card__value'))).toBe('Mo-Su 09:00-23:00');
    expect(text(times(host).querySelector('.card__badge'))).toContain('Differs');
    // Reviewed and kept, it shows OpenStreetMap's.
    expect(text(times(render({}, new Set(['opening_hours']))).querySelector('.card__value'))).toBe('Mo-Sa 09:00-24:00');
  });

  it('shows OpenStreetMap’s value first where the change isn’t pre-approved', () => {
    const host = document.createElement('div');
    const held: TagChange[] = [{ ...changes[0]!, approved: false }];
    host.innerHTML = renderToStaticMarkup(
      <ContactCard
        rows={sheetRows(tagRows(held, live), live, atp)}
        decisions={{}}
        onOpen={() => {}}
        onDecide={() => {}}
        mark={{ class: 'food' }}
        osmHead={undefined}
        atpHead={undefined}
        labelOf={() => undefined}
        warnedKeys={new Set()}
      />,
    );
    const times = [...host.querySelectorAll('.card__line')].find((li) => li.textContent?.includes('Mo-'))!;
    expect(text(times.querySelector('.card__value'))).toBe('Mo-Sa 09:00-24:00');
    expect(times.classList.contains('card__line--review')).toBe(true);
  });

  it('marks what isn’t as on OpenStreetMap with a dot, not in words', () => {
    const marked = (host: HTMLElement) =>
      [...host.querySelectorAll('.card__line')].filter((li) => li.querySelector('.change-dot')).map((li) => text(li.querySelector('.card__value')));
    // None on open, whatever the pipeline suggests.
    expect(marked(render({}))).toEqual([]);
    const opening = { opening_hours: { kind: 'set', value: 'Mo-Su 09:00-23:00' } } as const;
    const host = render(opening, new Set(['opening_hours']));
    expect(marked(host)).toEqual(['Mo-Su 09:00-23:00']);
    for (const badge of host.querySelectorAll('.card__badge')) {
      for (const hidden of badge.querySelectorAll('.visually-hidden, .card__pencil')) hidden.remove();
      expect(text(badge)).toBe('');
    }
    // Not if OpenStreetMap's value is kept.
    expect(marked(render({}, new Set(['phone', 'opening_hours'])))).toEqual([]);
    expect(marked(render({ name: { kind: 'remove' } }))[0]).toBe('Burger King');
    // A new place's tag gets one once confirmed, as any other.
    expect(marked(render({}, undefined, undefined, true))).toEqual([]);
    expect(marked(render({ name: { kind: 'set', value: 'Burger King' } }, new Set(['name']), undefined, true))).toEqual(['Burger King']);
  });

  it('leaves a new place’s tag out once the mapper leaves it out', () => {
    const host = render({}, new Set(['amenity']), undefined, true);
    expect([...host.querySelectorAll('.card__value')].map(text)).toEqual(['Burger King', 'amenityNo value']);
  });

  it('stops asking about reviewed lines', () => {
    const host = render({}, new Set(['phone', 'opening_hours', 'addr:street']));
    expect(text(host.querySelector('.card__count'))).toBe('Nothing to review');
  });

  it('hides tags without anything to review under More', () => {
    expect(text(render({}).querySelector('.card__more'))).toBe('Show 1 more tag');
  });

  it('offers both values on an open line', () => {
    const host = render({}, new Set(), 'opening_hours');
    const options = [...host.querySelectorAll('.card__option')].map(text);
    expect(options).toEqual(['OpenStreetMapMo-Sa 09:00-24:00', 'Burger KingMo-Su 09:00-23:00']);
  });

  it('asks to review every tag of a new place', () => {
    const host = render({}, new Set(), undefined, true);
    expect(text(host.querySelector('.card__count'))).toBe('2 to review');
    expect(host.querySelectorAll('.card__line--review')).toHaveLength(2);
    expect(text(render({}, new Set(['name', 'amenity']), undefined, true).querySelector('.card__count'))).toBe('Nothing to review');
    expect(text(host.querySelector('.card__more'))).toBeUndefined();
    expect([...host.querySelectorAll('.card__value')].map(text)).toEqual(['Burger King', 'amenityfast_food']);
  });

  it('shows the source’s tags where there is no edit', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(
      <ContactCard
        rows={sheetRows([], {}, { name: 'Burger King' })}
        decisions={{}}
        create
        mark={{ class: 'food' }}
        osmHead={undefined}
        atpHead={{ href: 'https://alltheplaces.xyz/', name: 'Burger King' }}
        labelOf={() => undefined}
        warnedKeys={new Set()}
      />,
    );
    expect(text(host.querySelector('.card__value'))).toBe('Burger King');
    expect(text(host.querySelector('.card__count'))).toBe('1 tag');
    expect(host.querySelector('.card__line--review')).toBeNull();
  });

  it('offers a new place’s value, or none', () => {
    const host = render({}, new Set(), 'amenity', true);
    expect([...host.querySelectorAll('.card__option')].map(text)).toEqual(['Burger Kingfast_food', 'Leave outNo value']);
  });
});
