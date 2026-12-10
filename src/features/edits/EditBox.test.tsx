// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TagChange } from '../../lib/data/editsTiles.ts';
import EditSheet from './EditSheet.tsx';
import { fieldValue, planOf, type Decisions, type LineDecision } from './plan.ts';
import { sheetRows } from './sheetRows.ts';
import { tagRows } from './tagDiff.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const changes: TagChange[] = [
  { key: 'opening_hours', old: 'Mo-Sa 09:00-24:00', new: 'Mo-Su 09:00-23:00', reason: 'over_60_min' },
  { key: 'phone', old: null, new: '+41 44 211 06 60', reason: 'missing_in_osm' },
];
const live = {
  name: 'Burger King',
  'addr:street': 'Bahnhofplatz',
  check_date: '2023-04-11',
  opening_hours: 'Mo-Sa 09:00-24:00',
};
const atp = { name: 'Burger King', 'addr:street': 'Bahnhofpl.', opening_hours: 'Mo-Su 09:00-23:00' };
const rows = sheetRows(tagRows(changes, live), live, atp);

// The last state of the sheet, as the app holds it.
let seen: { decisions: Decisions; open: string | undefined } = { decisions: {}, open: undefined };

function Harness() {
  const [decisions, setDecisions] = useState<Decisions>({});
  const [open, setOpen] = useState<string | undefined>();
  useEffect(() => {
    seen = { decisions, open };
  });
  return (
    <EditSheet
      rows={rows}
      decisions={decisions}
      mark={{ class: 'food' }}
      osmHead={{ href: 'https://www.openstreetmap.org/node/1' }}
      atpHead={{ href: 'https://alltheplaces.xyz/', name: 'Burger King' }}
      version={14}
      labelOf={() => undefined}
      warnedKeys={new Set()}
      open={open}
      onOpen={setOpen}
      onDecide={(key: string, decision: LineDecision | undefined) =>
        setDecisions((d) => {
          const next = { ...d };
          if (decision) next[key] = decision;
          else delete next[key];
          return next;
        })
      }
    />
  );
}

describe('editing a line of the tag sheet', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<Harness />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const line = (key: string) =>
    [...container.querySelectorAll<HTMLElement>('tbody tr')].find((tr) =>
      tr.querySelector('th, .sheet__card-key')?.textContent?.startsWith(key),
    )!;
  const field = () => container.querySelector<HTMLTextAreaElement>('.sheet__field')!;
  const button = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('.sheet__line--open button')].find((b) => b.textContent === name)!;
  // The card of a source's value that reads `text`, which picks it.
  const tile = (text: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('.sheet__value')].find((b) => b.textContent === text)!;
  // Whether the field holds OpenStreetMap's and the source's values.
  const sameness = () =>
    ['osm', 'src'].map((c) => container.querySelector(`.sheet__value--${c}`)!.getAttribute('aria-pressed') === 'true');
  const discs = () => [...container.querySelectorAll('.sheet__disc')].map((d) => d.textContent);
  const click = (el: Element) => act(() => (el as HTMLElement).click());
  const type = (text: string) =>
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(field(), text);
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
  const key = (k: string) =>
    act(() => {
      field().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    });

  it('opens a different line with the source’s value, and a quiet one with OpenStreetMap’s', () => {
    click(line('addr:street'));
    expect(seen.open).toBe('addr:street');
    expect(field().value).toBe('Bahnhofpl.');
    expect(container.querySelector('.sheet')!.classList).toContain('sheet--focus');
    click(button('Cancel'));
    click(line('check_date'));
    expect(field().value).toBe('2023-04-11');
  });

  it('opens an edited line with its new value', () => {
    click(line('phone'));
    expect(field().value).toBe('+41 44 211 06 60');
    expect(tile('no tag').getAttribute('aria-pressed')).toBe('false');
  });

  it('marks the values the field holds with =, both at once when the sources agree', () => {
    click(line('name'));
    expect(sameness()).toEqual([true, true]);
    expect(discs()).toEqual(['=', '=']);
    type('Burger King Bahnhofplatz');
    expect(sameness()).toEqual([false, false]);
    expect(discs()).toEqual(['↓', '↓']);
    click(button('Cancel'));
    click(line('opening_hours'));
    expect(sameness()).toEqual([false, true]);
    click(tile('Mo-Sa 09:00-24:00'));
    expect(sameness()).toEqual([true, false]);
    expect(discs()).toEqual(['=', '↓']);
    expect(document.activeElement).toBe(field());
  });

  it('picks a value with the ↓ under its card, too', () => {
    click(line('opening_hours'));
    click(container.querySelector('.sheet__take--osm')!);
    expect(field().value).toBe('Mo-Sa 09:00-24:00');
  });

  it('takes the source’s value of a different line with Done', () => {
    click(line('addr:street'));
    click(button('Done'));
    expect(seen.open).toBeUndefined();
    expect(seen.decisions).toEqual({ 'addr:street': { kind: 'set', value: 'Bahnhofpl.' } });
    expect(line('addr:street').classList).toContain('sheet__line--edited');
  });

  it('keeps a typed value with Enter', () => {
    click(line('opening_hours'));
    type('Mo-Su 09:00-23:00; PH off');
    key('Enter');
    expect(seen.decisions).toEqual({ opening_hours: { kind: 'set', value: 'Mo-Su 09:00-23:00; PH off' } });
    expect(planOf(rows, seen.decisions)).toContainEqual({
      key: 'opening_hours',
      from: 'Mo-Sa 09:00-24:00',
      to: 'Mo-Su 09:00-23:00; PH off',
      whose: 'mapper',
    });
  });

  it('undoes an edit when OpenStreetMap’s value is picked', () => {
    click(line('opening_hours'));
    click(tile('Mo-Sa 09:00-24:00'));
    expect(field().value).toBe('Mo-Sa 09:00-24:00');
    click(button('Done'));
    expect(seen.decisions).toEqual({ opening_hours: { kind: 'drop' } });
    expect(line('opening_hours').classList).toContain('sheet__line--different');
  });

  it('removes the tag when the field is emptied, and “no tag” empties it', () => {
    click(line('check_date'));
    click(tile('no tag'));
    expect(field().value).toBe('');
    click(button('Done'));
    expect(seen.decisions).toEqual({ check_date: { kind: 'remove' } });
    expect(line('check_date').textContent).toContain('Tag will be removed');
  });

  it('restores the line with Cancel or Esc', () => {
    click(line('opening_hours'));
    type('Mo-Fr 10:00-12:00');
    click(button('Cancel'));
    expect(seen).toEqual({ decisions: {}, open: undefined });
    click(line('opening_hours'));
    type('Mo-Fr 10:00-12:00');
    // The app closes the panel on an Esc that nothing took first.
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      field().dispatchEvent(esc);
    });
    expect(seen).toEqual({ decisions: {}, open: undefined });
    expect(esc.defaultPrevented).toBe(true);
  });

  describe('on a phone, where the open line is a full-screen dialog', () => {
    const wide = window.innerWidth;
    const tick = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    beforeEach(() => {
      window.innerWidth = 400;
    });
    afterEach(() => {
      window.innerWidth = wide;
      vi.restoreAllMocks();
    });

    it('closes it with Back, as Cancel does', async () => {
      click(line('opening_hours'));
      await tick();
      expect(window.history.state?.osmdiffsSheetLine).toBe(true);
      type('Mo-Fr 10:00-12:00');
      const back = vi.spyOn(window.history, 'back');
      act(() => {
        window.history.replaceState(null, '');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      expect(seen).toEqual({ decisions: {}, open: undefined });
      expect(back).not.toHaveBeenCalled();
    });

    it('takes its history entry away again when closed with Done', async () => {
      click(line('opening_hours'));
      await tick();
      const back = vi.spyOn(window.history, 'back').mockImplementation(() => {});
      click(button('Done'));
      expect(back).toHaveBeenCalledOnce();
      expect(seen.open).toBeUndefined();
    });
  });

  it('adds no history entry on a wide screen', async () => {
    const push = vi.spyOn(window.history, 'pushState');
    click(line('opening_hours'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it('opens no other line while one is open', () => {
    click(line('opening_hours'));
    click(line('addr:street'));
    expect(seen.open).toBe('opening_hours');
  });

  it('opens a line from its mark, for the keyboard', () => {
    const mark = line('addr:street').querySelector<HTMLButtonElement>('.sheet__edit-button')!;
    expect(mark.textContent).toContain('Edit addr:street');
    click(mark);
    expect(seen.open).toBe('addr:street');
  });
});

describe('fieldValue', () => {
  it('trims, joins lines, and reads an empty field as no tag', () => {
    expect(fieldValue('  Mo-Fr 09:00-18:00 ')).toBe('Mo-Fr 09:00-18:00');
    expect(fieldValue('a\n b')).toBe('a b');
    expect(fieldValue('   ')).toBeNull();
  });
});
