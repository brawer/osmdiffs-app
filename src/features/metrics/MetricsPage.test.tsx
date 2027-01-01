// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { Blob as NodeBlob } from 'node:buffer';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MetricsView } from '../../lib/route.ts';
import { getRoute } from '../../lib/useRoute.ts';
import MetricsPage from './MetricsPage.tsx';
import MetricsTrend from './MetricsTrend.tsx';
import { buildHistory, serve } from './testHistory.ts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL = 'https://example.org/metrics-history.zip';
const zip = buildHistory();

// Lets React render between the attempts, which it doesn't within act().
async function until(check: () => void) {
  for (let attempt = 0; ; attempt++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    try {
      return check();
    } catch (err) {
      if (attempt === 100) throw err;
    }
  }
}

describe('the metrics dashboard (osmdiffs-app#201)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('fetch', serve(zip));
    // jsdom's own can't be streamed, which reading the archive takes.
    vi.stubGlobal('Blob', NodeBlob);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  // Without the characters that isolate variables in messages.
  const text = (selector: string) =>
    [...container.querySelectorAll(selector)].map((e) => e.textContent!.replace(/[\u2066-\u2069]/g, ''));

  async function open(view: Omit<MetricsView, 'kind'>, ready = '.metrics__share') {
    await act(async () => root.render(<MetricsPage view={{ kind: 'metrics', ...view }} url={URL} />));
    await until(() => expect(container.querySelector(ready)).not.toBeNull());
  }

  // The last one, as the tabs at the top have the same names.
  const click = (label: string) =>
    act(async () =>
      [...container.querySelectorAll<HTMLElement>('button, a')].reverse().find((e) => e.textContent === label)!.click(),
    );

  it('shows the world, by region', async () => {
    await open({ by: 'places' });
    expect(text('h2')).toEqual(['World']);
    expect(text('.metrics__share')).toEqual(['52.0%']);
    expect(text('.metrics__since')).toEqual(['+12.0 points since 16 Dec 2026']);
    expect(text('.metrics__funnel dd')).toEqual(['200', '100', '100', '52']);
    expect(text('.metrics__section:last-of-type tbody .metrics-table__name')).toEqual(['›Europe']);
    await act(async () => container.querySelector<HTMLElement>('.metrics-table__toggle')!.click());
    expect(text('.metrics__section:last-of-type tbody .metrics-table__name')).toEqual(['›Europe', 'Switzerland', 'France']);
  });

  it('leads from a country to its region and the world', async () => {
    await open({ by: 'places', key: 'CH' });
    expect(text('.metrics__crumbs a')).toEqual(['World', 'Europe']);
    expect(text('.metrics__share')).toEqual(['70.0%']);
    await click('Brands');
    await until(() => expect(text('.metrics-table tbody .metrics-table__name')).toEqual(['Denner']));
  });

  it('draws the classes', async () => {
    await open({ by: 'classes' });
    expect(container.querySelectorAll('.mosaic__column')).toHaveLength(2);
    expect(container.querySelector('.mosaic a')?.getAttribute('href')).toBe('/metrics/classes/shopping');
  });

  it('filters a spider, by a menu and by a row', async () => {
    await open({ by: 'spiders', key: 'denner_ch' });
    expect(text('.metrics__share')).toEqual(['52.0%']);
    const menu = container.querySelector<HTMLSelectElement>('select[aria-label="Country"]')!;
    expect([...menu.options].map((o) => o.text.trim())).toEqual(['World', 'Europe', 'France', 'Switzerland']);
    await act(async () => {
      menu.value = 'CH';
      menu.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(getRoute().view).toEqual({ kind: 'metrics', by: 'spiders', key: 'denner_ch', place: 'CH' });
    await open({ by: 'spiders', key: 'denner_ch', place: 'CH' });
    expect(text('.metrics__share')).toEqual(['70.0%']);
    await open({ by: 'spiders', key: 'denner_ch' });
    await click('Classes');
    await click('Food & drink');
    expect(getRoute().view).toEqual({ kind: 'metrics', by: 'spiders', key: 'denner_ch', class: 'food' });
  });

  it('says so if there is no such spider, no data, or no connection', async () => {
    await open({ by: 'spiders', key: 'nope' }, '.metrics__crumbs ~ *');
    await until(() => expect(text('.metrics__note').join()).toContain('nope'));
    await act(async () => root.render(<MetricsPage view={{ kind: 'metrics', by: 'places' }} url={null} />));
    expect(text('.metrics__note')).toEqual(['This week’s data has no metrics yet.']);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () =>
      root.render(<MetricsPage view={{ kind: 'metrics', by: 'places' }} url="https://example.org/other.zip" />),
    );
    await until(() => expect(text('[role=status]').join()).toMatch(/load/));
    expect(container.querySelector('.metrics__share')).toBeNull();
  });

  it('draws a small chart for a spider’s page, or nothing for an unknown one', async () => {
    const show = (key: string) =>
      act(async () => root.render(<MetricsTrend url={URL} kind="spider" keyId={key} name={key} />));
    await show('denner_ch');
    await until(() => expect(container.querySelector('.metrics-trend')).not.toBeNull());
    expect(text('.metrics-trend p')[0]).toBe('52.0% in OpenStreetMap, +12.0 points since 16 Dec 2026');
    expect(container.querySelector('.metrics-trend a')?.getAttribute('href')).toBe('/metrics/spiders/denner_ch');
    await show('nope');
    await act(async () => {});
    expect(container.querySelector('.metrics-trend')).toBeNull();
  });
});
