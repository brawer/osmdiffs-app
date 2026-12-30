// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import EditActions, { type CheckResult } from './EditActions.tsx';
import type { PlannedChange } from './plan.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const record: EditRecord = {
  id: 'e1',
  action: 'modify',
  class: 'food',
  importance: 0,
  position: [8.5, 47.25],
  osm: { type: 'node', id: 42 },
  changes: [{ key: 'phone', old: null, new: '+41 44 000 00 00', reason: 'missing_in_osm' }],
  warnings: [],
  sources: [],
  detail: { linkKnown: true },
};

const plan: PlannedChange[] = [
  { key: 'opening_hours', from: 'Mo-Sa 09:00-24:00', to: 'Mo-Su 09:00-23:00; PH off' },
  { key: 'check_date', from: '2023-04-11', to: null },
];

describe('EditActions', () => {
  let container: HTMLDivElement;
  let root: Root;
  let copied: string[];

  beforeEach(() => {
    copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => (copied.push(text), Promise.resolve()) },
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const menuItem = (text: string) =>
    [...container.querySelectorAll<HTMLButtonElement>('.edit-actions__item')].find((b) => b.textContent?.startsWith(text))!;
  const openMenu = () => act(() => container.querySelector<HTMLButtonElement>('[aria-label="More ways to edit"]')!.click());

  it('copies the changes chosen on the sheet, not the pipeline’s', async () => {
    act(() => root.render(<EditActions record={record} osm={{ status: 'idle' }} plan={plan} />));
    openMenu();
    expect(menuItem('Edit in JOSM').textContent).toContain('With these 2 changes');
    expect(menuItem('Copy changes').textContent).toContain('2 changes, as key=value lines');
    await act(async () => menuItem('Copy changes').click());
    expect(copied).toEqual(['opening_hours=Mo-Su 09:00-23:00; PH off\ncheck_date=']);
  });

  it('copies only the confirmed tags of a new place', async () => {
    const create = { ...record, action: 'create' } as EditRecord;
    delete (create as Partial<EditRecord>).osm;
    act(() => root.render(<EditActions record={create} osm={{ status: 'idle' }} plan={[]} />));
    openMenu();
    expect(menuItem('Copy tags').disabled).toBe(true);
    expect(menuItem('Copy tags').textContent).toContain('Nothing to copy');
    act(() => root.render(<EditActions record={create} osm={{ status: 'idle' }} plan={[{ key: 'name', from: null, to: 'Migros' }]} />));
    expect(menuItem('Copy tags').textContent).toContain('1 tag, as a key=value line');
    await act(async () => menuItem('Copy tags').click());
    expect(copied).toEqual(['name=Migros']);
  });

  it('has nothing to copy when the mapper changed nothing', () => {
    act(() => root.render(<EditActions record={record} osm={{ status: 'idle' }} plan={[]} />));
    openMenu();
    expect(menuItem('Copy changes').disabled).toBe(true);
  });

  describe('with an element that wasn’t checked yet', () => {
    const recorded = { status: 'recorded', version: 3, tags: {} } as const;
    const asked: string[] = [];
    const click = async (result: CheckResult) => {
      asked.length = 0;
      vi.stubGlobal('fetch', async (url: string) => (asked.push(url), new Response()));
      act(() => root.render(<EditActions record={record} osm={recorded} plan={plan} onCheck={async () => result} />));
      openMenu();
      await act(async () => menuItem('Edit in JOSM').click());
    };
    afterEach(() => {
      vi.unstubAllGlobals();
      localStorage.clear();
    });

    it('sends the changes to JOSM if it is the same, or can’t be checked', async () => {
      await click('same');
      expect(asked[0]).toContain('load_object');
      await click('failed');
      expect(asked[0]).toContain('load_object');
    });

    it('asks to look again if it has changed', async () => {
      await click('changed');
      expect(asked).toEqual([]);
      expect(container.querySelector('[role="status"]')?.textContent).toContain('has changed on OpenStreetMap');
    });
  });

  it('waits while a line of the sheet is open', () => {
    act(() => root.render(<EditActions record={record} osm={{ status: 'idle' }} plan={plan} disabled />));
    const footer = container.querySelector('.edit-actions')!;
    expect(footer.classList).toContain('edit-actions--disabled');
    expect(footer.hasAttribute('inert')).toBe(true);
  });
});
