// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The edit panel's words for the codes in edits.pmtiles: actions, topics,
// the reasons of a tag change, and warnings. The codes are listed in
// brawer/osmdiffs' docs/outputs/EDITS_PARQUET.md. A code the app doesn't
// know yet is shown with its underscores as spaces.

import type { TagState } from './tagDiff.ts';

export function plain(code: string): string {
  return code.replaceAll('_', ' ');
}

export const ACTION_LABELS: Record<string, string> = {
  modify: 'Change to OpenStreetMap',
  create: 'New in OpenStreetMap',
  delete: 'Remove from OpenStreetMap',
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? plain(action);
}

const TOPIC_LABELS: Record<string, string> = {
  contact: 'Contact',
  wikidata: 'Wikidata',
  opening_hours: 'Opening hours',
  post_partner: 'Post partner',
  new_poi: 'New place',
};

export function topicLabel(topic: string): string {
  return TOPIC_LABELS[topic] ?? plain(topic);
}

// What kind of value a key holds, for the sentences below.
function valueKind(key: string): string {
  if (key === 'phone' || key.endsWith(':phone')) return 'phone number';
  if (key === 'email' || key.endsWith(':email')) return 'email address';
  if (key === 'website' || key.endsWith(':website') || key === 'url') return 'website';
  if (key === 'opening_hours') return 'opening hours';
  if (key.endsWith('wikidata')) return 'Wikidata ID';
  return key.replaceAll('_', ' ');
}

// One short sentence under a tag card, saying why it changes.
export function reasonText(reason: string, key: string): string {
  switch (reason) {
    case 'missing_in_osm':
      return `OpenStreetMap has no ${valueKind(key)} for this place.`;
    case 'differs':
      return 'OpenStreetMap’s value differs from the store’s.';
    case 'generic_value':
      return `OpenStreetMap has the brand’s ${valueKind(key)}, which says nothing about this place.`;
    case 'added_value':
      return 'Adds the store’s value to OpenStreetMap’s list.';
    case 'misaligned':
      return 'Lines up the IDs with the names, in the same order; none of OpenStreetMap’s IDs is dropped.';
    case 'wikidata_only':
      return 'Only Wikidata IDs change; the map looks the same.';
    case 'small':
      return 'Open on the same days; the times differ by an hour or less.';
    case 'over_60_min':
      return 'Open on the same days, but on some day the times differ by more than an hour.';
    case 'other_days':
      return 'Open on a day when the other says closed.';
    case 'public_holidays':
      return 'Same week; the store has other hours on public holidays.';
    case 'needs_review':
      return 'OpenStreetMap’s hours have rules we don’t rewrite by machine. Nothing changes unless a person decides.';
    case '':
      return '';
    default:
      return `${plain(reason).replace(/^./, (c) => c.toUpperCase())}.`;
  }
}

// What a live check found for a tag, said under its card instead of the
// reason.
export function stateNote(state: TagState): string | undefined {
  switch (state) {
    case 'done':
      return 'Someone already made this change on OpenStreetMap.';
    case 'conflict':
      return 'Someone changed this tag after our run. Compare the two before applying.';
    default:
      return undefined;
  }
}

export const STATE_LABELS: Record<TagState, { glyph: string; label: string }> = {
  add: { glyph: '+', label: 'Add' },
  change: { glyph: '~', label: 'Change' },
  remove: { glyph: '−', label: 'Remove' },
  review: { glyph: '?', label: 'Needs a person' },
  done: { glyph: '✓', label: 'Already in OSM' },
  conflict: { glyph: '!', label: 'OSM changed since' },
};

export interface Warning {
  // Bold words that start the paragraph, if any.
  lead?: string;
  text: string;
  // The tag the warning is about, which gets a hint under its card.
  key?: string;
}

// A warning code, such as "replaces_email" or "sources_disagree:email",
// in plain words.
export function warningText(code: string, hostName: string | undefined): Warning {
  const [name, arg] = code.split(':', 2) as [string, string | undefined];
  switch (name) {
    case 'sources_disagree': {
      const family = arg ? plain(arg) : 'some';
      const w: Warning = {
        text: `Sources gave different ${family} values, so ${family} isn’t changed. Check the store page.`,
      };
      if (arg) w.key = arg;
      return w;
    }
    case 'replaces_email':
      return {
        lead: 'Look before applying.',
        text: 'This replaces an email address that isn’t generic. Both may be right, such as a store’s own address and its chain’s.',
        key: 'email',
      };
    case 'personal_email':
      return {
        text: 'The new email address looks like a person’s. The store published it, but look before it goes into OpenStreetMap.',
        key: 'email',
      };
    case 'wikidata_unmatched':
      return { text: 'Lining up the Wikidata IDs would drop one of OpenStreetMap’s, so they aren’t changed.' };
    case 'cash_differs':
      return {
        text: 'This changes whether the ATM takes or pays out cash. Spiders often give one value for the whole brand, while a mapper on site may know better.',
      };
    case 'former_brand':
      return {
        text: 'This replaces a brand that the new one took over. The place may still carry the old signs; check recent street-level imagery.',
        key: 'brand',
      };
    case 'hours_outside_host':
      return {
        lead: 'Hours outside its host.',
        text: `This place would be open when ${hostName ?? 'the place it is in'} is closed according to OpenStreetMap. One of the two may be wrong.`,
        key: 'opening_hours',
      };
    default:
      return { text: `${plain(code).replace(/^./, (c) => c.toUpperCase())}.` };
  }
}

// Short hints under a card that a warning concerns.
export const WARNING_HINT = 'See the warning above.';
