// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the edits step did with a spider's candidates for new places
// (brawer/osmdiffs#1041): how many became new places, and why the others
// didn't, so that a spider author can see why none of theirs do.

import { BarList } from '../../components/charts/charts.tsx';
import { fmt } from '../../components/charts/format.ts';
import type { Creates } from '../../lib/data/spiderStats.ts';
import { newPlacesBars } from './newPlaces.ts';

export default function NewPlaces({ creates: c }: { creates: Creates }) {
  return (
    <>
      <BarList bars={newPlacesBars(c)} />
      <p className="stats__note">
        Of the features that OpenStreetMap lacks, these could have become new places; each that didn’t is counted under
        the first reason that applies.
        {c.merged > 0 && ` ${fmt(c.merged)} of the new places merge features of other spiders too.`}
        {c.similarName30m > 0 &&
          ` ${fmt(c.similarName30m)} candidates have a similarly named OpenStreetMap feature within 30 m, of any kind; most are likely missed matches.`}
        {c.ownNames && ' Its names rarely agree with OpenStreetMap’s, so new places are named after the brand.'}
      </p>
    </>
  );
}
