// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'vitest';
import { noEditReason, reasonText, topicLabel, warningText } from './words.ts';

describe('words', () => {
  it('names topics, and unknown codes plainly', () => {
    expect(topicLabel('opening_hours')).toBe('Opening hours');
    expect(topicLabel('fountain')).toBe('Fountain');
    expect(topicLabel('some_new_topic')).toBe('some new topic');
  });

  it('says why a tag changes', () => {
    expect(reasonText('missing_in_osm', 'contact:phone')).toBe('OpenStreetMap has no phone number for this place.');
    expect(reasonText('brand_new_reason', 'x')).toBe('Brand new reason.');
  });

  it('words warnings, with the tag they concern', () => {
    expect(warningText({ code: 'sources_disagree', params: ['email'] }, undefined)).toEqual({
      text: 'Sources gave different email values, so email isn’t changed. Check the store page.',
      key: 'email',
    });
    expect(warningText({ code: 'hours_outside_host', params: [] }, 'Sihlcity').text).toContain('when Sihlcity is closed');
    expect(warningText({ code: 'needs_street_level_verification', params: [] }, undefined).key).toBeUndefined();
    expect(warningText({ code: 'needs_street_level_verification', params: [] }, undefined).text).toContain('street-level photos');
    expect(warningText({ code: 'odd_thing', params: [] }, undefined).text).toBe('Odd thing.');
  });

  it('quotes a phone number that isn’t valid', () => {
    expect(warningText({ code: 'invalid_phone', params: ['phone', '0800 FLOWERS'] }, undefined)).toEqual({
      text: 'The store’s phone number, “0800 FLOWERS”, isn’t valid, so we don’t suggest it.',
      key: 'phone',
    });
    expect(warningText({ code: 'phone_without_country', params: ['fax', '030 4508 1234', 'DE'] }, undefined)).toEqual({
      text: 'The store’s fax number, “030 4508 1234”, lacks its country code, so we don’t suggest it. It would be valid in DE.',
      key: 'fax',
    });
  });

  it('puts warnings about the side of town on the street', () => {
    const conflict = warningText({ code: 'side_conflict', params: ['SE'] }, undefined);
    expect(conflict.key).toBe('addr:street');
    expect(conflict.text).toContain('address says SE,');
    expect(warningText({ code: 'direction_differs', params: ['N'] }, undefined).text).toContain('address says N,');
    expect(warningText({ code: 'direction_differs', params: [] }, undefined).text).toContain('gives none');
    const nearby = warningText({ code: 'side_nearby', params: ['way/82546462'] }, undefined);
    expect(nearby.key).toBe('addr:street');
    expect(nearby.elements).toEqual([{ type: 'way', id: 82546462 }]);
    expect(warningText({ code: 'side_nearby', params: [] }, undefined)).not.toHaveProperty('elements');
  });
});

describe('noEditReason', () => {
  it('blames the coordinates of the brand, not the spider that passes them on', () => {
    expect(noEditReason('spider_position', 'HEMA')).toBe('HEMA’s coordinates aren’t precise enough to place a new node.');
    expect(noEditReason('spider_country_position')).toBe(
      'Its coordinates aren’t precise enough in this country to place a new node.',
    );
    expect(noEditReason('shared_position', 'HEMA')).toBe('Several HEMA places share these coordinates.');
  });
});
