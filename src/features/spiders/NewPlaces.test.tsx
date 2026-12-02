// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT
// @vitest-environment jsdom

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FLAGS, type RaisedFlag } from '../../lib/flags.ts';
import { FlagList } from './FlagChips.tsx';
import { newPlacesBars } from './newPlaces.ts';

describe('newPlacesBars', () => {
  it('shows the new places, then the reasons, the most common first, in plain words', () => {
    const bars = newPlacesBars({
      candidates: 4582,
      creates: 1328,
      merged: 26,
      similarName30m: 73,
      ownNames: false,
      skipped: [
        { reason: 'similar_nearby', rows: 2065 },
        { reason: 'shared_position', rows: 185 },
        { reason: 'twin', rows: 22 },
        { reason: 'matched_site', rows: 982 },
        { reason: 'something_new', rows: 1 },
        { reason: 'moved', rows: 0 },
      ],
    });
    expect(bars.map((b) => [b.label, b.value])).toEqual([
      ['Candidates', 4582],
      ['New places', 1328],
      ['Similar place nearby', 2065],
      ['By a matched site', 982],
      ['Shared position', 185],
      ['Listed twice', 22],
      // A reason this build doesn't know shows as it is.
      ['something_new', 1],
    ]);
  });
});

describe('FlagList', () => {
  const flag = FLAGS.find((f) => f.id === 'foreign-brand')!;

  it('links the parts of a reason, and adds links it doesn’t contain', () => {
    const raised: RaisedFlag = {
      flag,
      reason: 'Brand Q1 (Shop): 30 features in KE',
      links: [
        { text: 'Q1', target: { kind: 'wikidata', qid: 'Q1' } },
        { text: 'Show them', target: { kind: 'spider-edits', spider: 'shop' } },
      ],
    };
    const html = renderToStaticMarkup(<FlagList flags={[raised]} />);
    expect(html).toContain(
      '<span class="flag-list__reason">Brand <a href="/wikidata/Q1">Q1</a> (Shop): 30 features in KE. <a href="/edits/spiders/shop">Show them</a></span>',
    );
  });
});
