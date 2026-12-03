// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseIndex, type ExtraKeys } from '../../lib/data/editsByKey.ts';
import { getRoute } from '../../lib/useRoute.ts';
import KeyEditsLink from './KeyEditsLink.tsx';
import KeySearch from './KeySearch.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// An index in the format of brawer/osmdiffs#1129: migros_de has only
// places that led to no edit.
const index = parseIndex({
  spider: {
    migros_ch: { offset: 0, length: 1, edits: 30, context: 400 },
    migros_de: { offset: 9, length: 1, edits: 0, context: 12, format: 'geojson' },
  },
  wikidata: { Q680727: { offset: 0, length: 1, edits: 30, name: 'Migros' } },
});

const extra: ExtraKeys = {
  spider: ['migros_ch', 'migros_de', 'migros_fr'],
  wikidata: new Map([
    ['Q680727', 'Migros'],
    ['Q3', 'Migros Gastronomie'],
  ]),
};

describe('KeySearch (osmdiffs-app#67)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function type(text: string, withExtra: ExtraKeys | undefined, map: 'edits' | 'matches' = 'edits') {
    await act(async () => {
      root.render(<KeySearch index={{ status: 'ready', index }} onWanted={() => {}} map={map} extra={withExtra} />);
    });
    const input = container.querySelector('input')!;
    await act(async () => {
      input.focus();
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setValue.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return input;
  }

  const options = () =>
    [...container.querySelectorAll('[role="option"]')].map((o) => [
      o.getAttribute('aria-label'),
      o.classList.contains('key-search__option--none'),
    ]);

  it('greys out keys without edits, after those with edits', async () => {
    await type('migros', extra);
    expect(options()).toEqual([
      ['Migros, Q680727, 30 suggested edits', false],
      ['Migros Gastronomie, Q3, no suggested edits this week', true],
      ['migros_ch, 30 suggested edits', false],
      ['migros_de, no suggested edits this week', true],
      ['migros_fr, no suggested edits this week', true],
    ]);
  });

  it('lists 0-edit spiders of the index before the statistics have loaded', async () => {
    await type('migros', undefined);
    expect(options().map(([label]) => label)).toEqual([
      'Migros, Q680727, 30 suggested edits',
      'migros_ch, 30 suggested edits',
      'migros_de, no suggested edits this week',
    ]);
  });

  it('opens the statistics page of a key without edits, from the edits map', async () => {
    const input = await type('migros_de', extra);
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(getRoute()).toEqual({ view: { kind: 'spider', spider: 'migros_de' } });
  });

  it('opens a brand without edits with ↓ and Enter', async () => {
    const input = await type('gastro', extra);
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(getRoute()).toEqual({ view: { kind: 'wikidata', qid: 'Q3' } });
  });

  it('still filters the edits map to a key with edits', async () => {
    const input = await type('migros_ch', extra);
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(getRoute()).toEqual({ map: 'edits', view: { kind: 'spider', spider: 'migros_ch' } });
  });
});

describe('KeyEditsLink without edits (osmdiffs-app#67)', () => {
  const html = (keyId: string, kind: 'spider' | 'wikidata' = 'spider', short = false) =>
    renderToStaticMarkup(<KeyEditsLink kind={kind} keyId={keyId} index={index} short={short} />);

  it('links a spider with only places that led to no edit to them', () => {
    expect(html('migros_de')).toContain('No suggested edits this week. <a');
    expect(html('migros_de')).toContain('See its 12 places on the map →');
    expect(html('migros_de')).toContain('href="/edits/spiders/migros_de"');
    expect(html('migros_de', 'spider', true)).toContain('its 12 places');
  });

  it('says so for a key that isn’t in the index', () => {
    expect(html('Q3', 'wikidata')).toBe('<p class="key-edits--none">No suggested edits this week.</p>');
    expect(html('Q3', 'wikidata', true)).toBe('');
  });

  it('shows nothing before the index has loaded', () => {
    expect(renderToStaticMarkup(<KeyEditsLink kind="spider" keyId="migros_de" index={undefined} />)).toBe('');
  });
});
