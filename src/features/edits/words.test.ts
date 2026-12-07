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
    expect(warningText('sources_disagree:email', undefined)).toEqual({
      text: 'Sources gave different email values, so email isn’t changed. Check the store page.',
      key: 'email',
    });
    expect(warningText('hours_outside_host', 'Sihlcity').text).toContain('when Sihlcity is closed');
    expect(warningText('needs_street_level_verification', undefined).key).toBeUndefined();
    expect(warningText('needs_street_level_verification', undefined).text).toContain('street-level photos');
    expect(warningText('odd_thing', undefined).text).toBe('Odd thing.');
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
