// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { compareTags } from './compareTags.ts';

describe('compareTags', () => {
  it('lines up both sides, the most telling keys first', () => {
    expect(
      compareTags(
        { name: 'k kiosk HB', shop: 'convenience', 'addr:city': 'Zürich', brand: 'k kiosk' },
        { name: 'k kiosk', shop: 'convenience', operator: 'Valora' },
      ),
    ).toEqual([
      { key: 'name', atp: 'k kiosk HB', osm: 'k kiosk', agreement: 'differ' },
      { key: 'brand', atp: 'k kiosk', agreement: 'atp-only' },
      { key: 'operator', osm: 'Valora', agreement: 'osm-only' },
      { key: 'shop', atp: 'convenience', osm: 'convenience', agreement: 'same' },
      { key: 'addr:city', atp: 'Zürich', agreement: 'atp-only' },
    ]);
  });
});
