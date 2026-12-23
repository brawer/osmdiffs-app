// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'vitest';
import { setAppLanguage } from '../../lib/language.ts';
import catalogs from '../../locales/messages.gen.json';
import { noEditReason, reasonText, topicLabel, warningText } from './words.ts';

afterEach(() => setAppLanguage(undefined, undefined));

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

describe('warnings about a position we moved', () => {
  // Values in a message are wrapped in invisible bidi isolates.
  const words = (code: string, params: string[], at?: [number, number]) => {
    const { lead, text } = warningText({ code, params }, undefined, at);
    return { lead, text: text.replace(/[\u2066-\u2069]/g, '') };
  };

  it('says how far a Google Maps camera position was moved', () => {
    const { lead, text } = words('position_corrected', ['google_camera', '0.0022'], [7.5905, 47.5555]);
    expect(lead).toBe('We moved this position.');
    expect(text).toContain('copied from Google Maps');
    expect(text).toContain('165 m further east');
  });

  it('names the Chinese coordinate system', () => {
    expect(words('datum_converted', ['gcj02']).lead).toBe('We converted this position.');
    expect(words('datum_converted', ['gcj02']).text).toContain('Chinese system GCJ-02,');
    expect(words('datum_converted', ['bd09']).text).toContain('Chinese system BD-09,');
    expect(words('datum_converted', ['new1']).text).toContain('Chinese system new1,');
  });

  it('falls back to the code for params it doesn’t understand', () => {
    const at: [number, number] = [7.5905, 47.5555];
    expect(words('position_corrected', ['other_cause', '0.0022'], at).text).toBe('Position corrected.');
    expect(words('position_corrected', ['google_camera', 'x'], at).text).toBe('Position corrected.');
    expect(words('position_corrected', [], at).text).toBe('Position corrected.');
    expect(words('datum_converted', []).text).toBe('Datum converted.');
  });

  it('has the words in every language, translated or in English', () => {
    for (const language of Object.keys(catalogs)) {
      setAppLanguage(language, undefined);
      const moved = words('position_corrected', ['google_camera', '0.0022'], [7.5905, 47.5555]);
      const converted = words('datum_converted', ['bd09']);
      expect(moved.lead, language).toBeTruthy();
      expect(moved.text, language).toContain('165 m');
      expect(converted.lead, language).toBeTruthy();
      expect(converted.text, language).toContain('BD-09');
    }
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
