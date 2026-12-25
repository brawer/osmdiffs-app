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
});
