// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import {
  countryOf,
  FUEL,
  hiddenKinds,
  isFuelStation,
  isPaymentKey,
  nextState,
  PER_SECTION,
  restCells,
  sections,
  stateOf,
  withoutOnly,
  type RestCell,
} from './paymentModel.ts';

const describeCell = (c: RestCell) =>
  c.kind === 'method' ? `${c.key}=${c.state}` : c.kind === 'unknown' ? `···(${c.keys.join(',')})` : c.kind;

describe('isPaymentKey', () => {
  it('takes methods and the keys about all of them', () => {
    expect(isPaymentKey('payment:visa')).toBe(true);
    expect(isPaymentKey('payment:others')).toBe(true);
    expect(isPaymentKey('payment:none')).toBe(true);
    expect(isPaymentKey('payment:cash:denominations')).toBe(false);
  });
});

describe('states', () => {
  it('reads values other than no as accepted', () => {
    expect(stateOf('yes')).toBe('yes');
    expect(stateOf('only')).toBe('yes');
    expect(stateOf('limited')).toBe('yes');
    expect(stateOf('no')).toBe('no');
    expect(stateOf(null)).toBe('unknown');
    expect(stateOf(undefined)).toBe('unknown');
  });

  it('cycles accepted, not accepted, unknown', () => {
    expect(nextState('unknown')).toBe('yes');
    expect(nextState('yes')).toBe('no');
    expect(nextState('no')).toBe('unknown');
  });
});

describe('countryOf and isFuelStation', () => {
  it('reads the address of either source', () => {
    expect(countryOf([{}, { 'addr:country': 'ch' }])).toBe('CH');
    expect(countryOf([{ 'addr:country': 'Schweiz' }])).toBeUndefined();
    expect(isFuelStation([{ shop: 'convenience' }, { amenity: 'fuel' }])).toBe(true);
    expect(isFuelStation([{ shop: 'convenience' }])).toBe(false);
  });
});

describe('withoutOnly', () => {
  it('spells out only as yes and nothing else', () => {
    expect(withoutOnly({ 'payment:cash': 'only' })).toEqual({ 'payment:cash': 'yes', 'payment:others': 'no' });
  });

  it('keeps what payment:others says', () => {
    expect(withoutOnly({ 'payment:cash': 'only', 'payment:others': 'yes' })).toEqual({
      'payment:cash': 'yes',
      'payment:others': 'yes',
    });
  });

  it('changes nothing else', () => {
    const values = { 'payment:cash': 'yes', 'payment:visa': null };
    expect(withoutOnly(values)).toEqual(values);
  });
});

describe('restCells', () => {
  it('shows methods with a value by kind, the country’s first', () => {
    const cells = restCells(
      {
        'payment:apple_pay': 'yes',
        'payment:twint': 'yes',
        'payment:american_express': 'no',
        'payment:visa': 'yes',
        'payment:cash': 'yes',
        'payment:jcb': null,
      },
      'CH',
    );
    expect(cells.map(describeCell)).toEqual([
      'payment:cash=yes',
      'payment:visa=yes',
      'payment:american_express=no',
      'payment:twint=yes',
      'payment:apple_pay=yes',
    ]);
  });

  it('collapses keys that the config doesn’t know into one cell, and ends with what holds for all', () => {
    const cells = restCells(
      {
        'payment:foo': 'yes',
        'payment:coop_supercard': 'no',
        'payment:cash': 'yes',
        'payment:others': 'no',
        'payment:cash:denominations': '5 10',
      },
      undefined,
    );
    expect(cells.map(describeCell)).toEqual(['payment:cash=yes', '···(payment:coop_supercard,payment:foo)', 'nothing-else']);
  });

  it('shows payment:none, and a row of dots for a place without payment tags', () => {
    expect(restCells({ 'payment:none': 'yes' }, undefined).map(describeCell)).toEqual(['none']);
    expect(restCells({}, undefined).map(describeCell)).toEqual(['empty']);
    expect(restCells({ 'payment:visa': null }, undefined).map(describeCell)).toEqual(['empty']);
  });
});

describe('sections', () => {
  const ids = (s: ReturnType<typeof sections>) => s.map((x) => x.id);
  const keys = (s: ReturnType<typeof sections>, id: string) => s.find((x) => x.id === id)?.cells.map((c) => c.key);

  it('shows the common kinds, one row each', () => {
    const s = sections({ country: 'CH', fuel: false, present: [], kinds: [] });
    expect(ids(s)).toEqual(['cash', 'generic_cards', 'card_network', 'mobile_wallet']);
    for (const section of s) expect(section.cells.length).toBeLessThanOrEqual(PER_SECTION);
    expect(keys(s, 'mobile_wallet')?.[0]).toBe('payment:twint');
  });

  it('adds fuel cards for fuel stations, and kinds from search', () => {
    expect(ids(sections({ country: 'DE', fuel: true, present: [], kinds: ['crypto'] }))).toEqual([
      'cash',
      'generic_cards',
      'card_network',
      'mobile_wallet',
      FUEL,
      'crypto',
    ]);
  });

  it('shows every method the place has, however rare, in the spelling it has', () => {
    const s = sections({
      country: 'CH',
      fuel: false,
      present: ['payment:visa_electron', 'payment:checks', 'payment:monero_xyz', 'payment:ep_ipass'],
      kinds: [],
    });
    expect(keys(s, 'card_network')).toContain('payment:visa_electron');
    expect(keys(s, 'cash')).toContain('payment:checks');
    expect(keys(s, 'cash')).not.toContain('payment:cheque');
    expect(keys(s, 'transit_ic')).toContain('payment:ep_ipass');
    expect(keys(s, 'others')).toEqual(['payment:monero_xyz']);
  });

  it('offers the other kinds to search, with examples', () => {
    const s = sections({ country: 'CH', fuel: false, present: [], kinds: [] });
    const hidden = hiddenKinds(s, 'CH');
    expect(hidden.map((k) => k.id)).not.toContain('cash');
    expect(hidden.map((k) => k.id)).toContain('crypto');
    for (const k of hidden) expect(k.examples.length).toBeGreaterThan(0);
  });
});
