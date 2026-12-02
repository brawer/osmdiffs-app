// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The bars of a spider's "New places" section (brawer/osmdiffs#1041).

import type { Bar } from '../../components/charts/charts.tsx';
import type { Creates } from '../../lib/data/spiderStats.ts';

const CANDIDATE = 'var(--rel-missing)';
const CREATED = 'var(--add)';
const SKIPPED = 'var(--rel-other)';

// The reasons in `creates.skipped`, in plain words, with the table in
// SPIDER_STATS.md as the title.
export const SKIP_REASONS: Record<string, { label: string; title: string }> = {
  kind: {
    label: 'Not mapped alone',
    title:
      'Of a kind that OpenStreetMap doesn’t map on its own, such as an ATM or a post partner counter, or from a spider that we leave out',
  },
  similar_nearby: {
    label: 'Similar place nearby',
    title: 'OpenStreetMap has a similar feature nearby',
  },
  spider_position: {
    label: 'Rough positions',
    title: 'The spider’s positions aren’t good enough: its matches lie too far from OpenStreetMap',
  },
  spider_country_position: {
    label: 'Rough in its country',
    title:
      'The spider’s positions aren’t good enough in the feature’s country: fewer than 80% of at least 20 matches there lie within 50 m, or it is mainland China with fewer than 20 matches',
  },
  shared_position: {
    label: 'Shared position',
    title: 'At exactly the same point as another feature of the spider, as when a spider puts every store at the center of its town',
  },
  matched_site: {
    label: 'By a matched site',
    title: 'Next to a matched feature of the spider of another kind, such as the shop of a fuel station',
  },
  moved: {
    label: 'Likely moved',
    title: 'A deletion candidate of its brand is nearby, so the place most likely moved',
  },
  twin: {
    label: 'Listed twice',
    title: 'A feature of the same spider and kind is within 10 m: the spider lists the place twice',
  },
  host_far: {
    label: 'Far from its host',
    title: 'A tenant too far from the place it is located in',
  },
  coarse_position: {
    label: 'Rounded position',
    title: 'Coordinates rounded to about 100 m or worse',
  },
  incomplete: {
    label: 'Kind unclear',
    title: 'No main kind, or kinds that disagree',
  },
  unnamed: {
    label: 'No name',
    title: 'No name, brand or operator',
  },
};

export function newPlacesBars(c: Creates): Bar[] {
  const skipped = [...c.skipped].filter((k) => k.rows > 0).sort((a, b) => b.rows - a.rows);
  return [
    {
      label: 'Candidates',
      value: c.candidates,
      color: CANDIDATE,
      title: 'Features that OpenStreetMap lacks, or that lie in another but can be a place of their own',
    },
    { label: 'New places', value: c.creates, color: CREATED, depth: 1, title: 'Proposed as new places in the edits' },
    ...skipped.map((k) => ({
      label: SKIP_REASONS[k.reason]?.label ?? k.reason,
      value: k.rows,
      color: SKIPPED,
      depth: 1,
      title: `Left out: ${SKIP_REASONS[k.reason]?.title ?? k.reason}`,
    })),
  ];
}

