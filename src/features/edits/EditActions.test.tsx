// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import EditActions from './EditActions.tsx';
import type { PlannedChange } from './plan.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const record: EditRecord = {
  id: 'e1',
  action: 'modify',
  topics: [],
  class: 'food',
  importance: 0,
  position: [8.5, 47.25],
  osm: { type: 'node', id: 42 },
  changes: [{ key: 'phone', old: null, new: '+41 44 000 00 00', reason: 'missing_in_osm' }],
  warnings: [],
  sources: [],
};

const plan: PlannedChange[] = [
  { key: 'opening_hours', from: 'Mo-Sa 09:00-24:00', to: 'Mo-Su 09:00-23:00; PH off', whose: 'mapper' },
  { key: 'check_date', from: '2023-04-11', to: null, whose: 'mapper' },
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

  it('has nothing to copy when every change is dropped', () => {
    act(() => root.render(<EditActions record={record} osm={{ status: 'idle' }} plan={[]} />));
    openMenu();
    expect(menuItem('Copy changes').disabled).toBe(true);
  });

  it('waits while a line of the sheet is open', () => {
    act(() => root.render(<EditActions record={record} osm={{ status: 'idle' }} plan={plan} disabled />));
    const footer = container.querySelector('.edit-actions')!;
    expect(footer.classList).toContain('edit-actions--disabled');
    expect(footer.hasAttribute('inert')).toBe(true);
  });
});
