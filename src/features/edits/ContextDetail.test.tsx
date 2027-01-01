// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ContextRecord } from '../../lib/data/editsTiles.ts';
import ContextDetail from './ContextDetail.tsx';

describe('ContextDetail', () => {
  it('shows the country of a place that OpenStreetMap lacks only near a border', () => {
    const address = (nearBorder: boolean) => {
      const record: ContextRecord = {
        fid: 1,
        kind: 'unmatched',
        class: 'food',
        position: [9.5, 47.2],
        spider: 'beck',
        relation: 'missing_in_osm',
        detail: {
          atpTags: { name: 'Beck', 'addr:street': 'Landstrasse', 'addr:housenumber': '5', 'addr:country': 'CH' },
          country: { code: 'LI', nearBorder },
          linkKnown: true,
        },
      };
      const host = document.createElement('div');
      host.innerHTML = renderToStaticMarkup(
        <ContextDetail detail={{ status: 'ready', record }} osm={{ status: 'idle' }} />,
      );
      return [...host.querySelectorAll('.card__address .card__value > span')].map((e) => e.textContent);
    };
    expect(address(false)).toEqual(['Landstrasse 5']);
    expect(address(true)).toEqual(['Landstrasse 5', 'Liechtenstein']);
  });

  it('offers the parsed address of a matched place without an edit', () => {
    const record: ContextRecord = {
      fid: 1,
      kind: 'matched',
      class: 'food',
      position: [2.35, 48.85],
      spider: 'beck',
      relation: 'same',
      osm: { type: 'node', id: 1, version: 1 },
      detail: {
        atpTags: { name: 'Beck', 'addr:street_address': 'R. de Lyon 12, Cour B' },
        osmTags: { name: 'Beck' },
        addressLine: { text: 'R. de Lyon 12, Cour B', unparsed: [15] },
        parsedAddress: { 'addr:street': 'Rua de Lyon', 'addr:housenumber': '12' },
        country: { code: 'PT', nearBorder: false },
        linkKnown: true,
      },
    };
    const draft = { decisions: {}, reviewed: new Set<string>(), open: undefined, setOpen() {}, decide() {}, review() {}, setRows() {} };
    const host = document.createElement('div');
    host.innerHTML = renderToStaticMarkup(
      <ContextDetail
        detail={{ status: 'ready', record }}
        osm={{ status: 'found', version: 1, tags: { name: 'Beck' } } as never}
        draft={draft as never}
      />,
    );
    expect(host.querySelector('.card__address .card__value')?.textContent).toBe('Rua de Lyon 12');
    // Street, number, and the part of the line that went into no tag.
    expect(host.querySelector('.card__count')?.textContent).toBe('3 to review');
  });
});
