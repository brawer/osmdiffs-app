// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The edit panel's words for the codes in edits.pmtiles: actions, topics,
// the reasons of a tag change, and warnings. The codes are listed in
// brawer/osmdiffs' docs/outputs/EDITS_PARQUET.md. A code the app doesn't
// know yet is shown with its underscores as spaces.

import type { Position } from 'geojson';
import { correctedShiftDeg, distanceMeters, parseOsmRef, type EditWarning, type OsmRef } from '../../lib/data/editsTiles.ts';
import { t } from '../../lib/messages.ts';
import { publishedPosition } from '../conflation/cameraCorrection.ts';
import { formatMeters } from './format.ts';
import type { TagRow, TagState } from './tagDiff.ts';

export function plain(code: string): string {
  return code.replaceAll('_', ' ');
}

const TOPIC_LABELS: Record<string, string> = {
  contact: 'Contact',
  wikidata: 'Wikidata',
  opening_hours: 'Opening hours',
  post_partner: 'Post partner',
  new_poi: 'New place',
  fountain: 'Fountain',
};

export function topicLabel(topic: string): string {
  return TOPIC_LABELS[topic] ?? plain(topic);
}

// What kind of value a key holds, for the sentences below.
function valueKind(key: string): string {
  if (key === 'phone' || key.endsWith(':phone')) return 'phone number';
  if (key === 'fax' || key.endsWith(':fax')) return 'fax number';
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

// Why a line of the tag sheet is as it is: what a live check found, or
// the reason of the edit's change, and a pointer to the warning that
// concerns it.
export function lineNote(plan: TagRow | undefined, key: string, warned: boolean): string {
  const note = plan ? (stateNote(plan.state) ?? reasonText(plan.reason, key)) : '';
  return [note, warned ? WARNING_HINT : ''].filter(Boolean).join(' ');
}

export interface Warning {
  // Bold words that start the paragraph, if any.
  lead?: string;
  text: string;
  // The tag the warning is about, which gets a hint under its card.
  key?: string;
  // OpenStreetMap elements to look at, linked after the text.
  elements?: OsmRef[];
}

// What people call the coordinate systems of `datum_converted`.
const DATUM_NAMES: Record<string, string> = { gcj02: 'GCJ-02', bd09: 'BD-09' };

function unknownWarning(code: string): Warning {
  return { text: `${plain(code).replace(/^./, (c) => c.toUpperCase())}.` };
}

// A warning, such as "replaces_email" or "sources_disagree" with the
// param "email", in plain words. `at` is where the place is, to tell
// degrees of longitude in meters.
export function warningText(warning: EditWarning, hostName: string | undefined, at?: Position): Warning {
  const { code, params } = warning;
  switch (code) {
    case 'position_corrected': {
      const shift = correctedShiftDeg(warning);
      // Another cause than Google Maps would need other words.
      if (params[0] !== 'google_camera' || shift === undefined || !at) return unknownWarning(code);
      const meters = distanceMeters(publishedPosition(at, shift), at);
      return {
        lead: t('warning.position.corrected.lead'),
        text: t('warning.position.corrected.text', {
          distance: (language: string) => formatMeters(meters, language),
        }),
      };
    }
    case 'datum_converted': {
      const datum = params[0];
      if (!datum) return unknownWarning(code);
      return {
        lead: t('warning.datum.converted.lead'),
        text: t('warning.datum.converted.text', { system: DATUM_NAMES[datum] ?? datum }),
      };
    }
    case 'sources_disagree': {
      const arg = params[0];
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
    case 'needs_street_level_verification':
      return {
        lead: 'Check on site first.',
        text: 'Aerial imagery doesn’t show these details, and few mappers have mapped them. Check on the ground or in street-level photos before applying; Verify opens the photos nearby.',
      };
    case 'hours_outside_host':
      return {
        lead: 'Hours outside its host.',
        text: `This place would be open when ${hostName ?? 'the place it is in'} is closed according to OpenStreetMap. One of the two may be wrong.`,
        key: 'opening_hours',
      };
    case 'invalid_phone':
    case 'phone_without_country': {
      const [key = 'phone', number, country] = params;
      const kind = valueKind(key);
      const quoted = number ? `, “${number}”,` : '';
      return {
        text:
          code === 'invalid_phone'
            ? `The store’s ${kind}${quoted} isn’t valid, so we don’t suggest it.`
            : `The store’s ${kind}${quoted} lacks its country code, so we don’t suggest it.` +
              (country ? ` It would be valid in ${country}.` : ''),
        key,
      };
    }
    case 'side_conflict':
      return {
        lead: 'Maybe the wrong side of town.',
        text: `The store’s address says ${params.join(', ') || 'another direction'}, but the street we found for it is on another side of town.`,
        key: 'addr:street',
      };
    case 'direction_differs':
      return {
        lead: 'Maybe another street.',
        text: params.length
          ? `The store’s address says ${params.join(', ')}, which doesn’t fit the name of the street we found for it.`
          : 'The street we found has a direction in its name, but the store’s address gives none.',
        key: 'addr:street',
      };
    case 'side_nearby': {
      const elements = params.flatMap((p) => parseOsmRef(p) ?? []);
      const w: Warning = {
        lead: 'Maybe another street.',
        text: `A street of the same name, but for the side of town, is nearby. Check which one the place is on${elements.length ? ':' : '.'}`,
        key: 'addr:street',
      };
      if (elements.length) w.elements = elements;
      return w;
    }
    default:
      return unknownWarning(code);
  }
}

// Short hints under a card that a warning concerns.
export const WARNING_HINT = 'See the warning above.';

// Why a place from AllThePlaces led to no edit (the `context` layer's
// `reason`), as one sentence. `brand` names the source of the place's
// coordinates, which a spider only passes on.
export function noEditReason(reason: string, brand?: string): string {
  const whose = brand ? `${brand}’s coordinates` : 'Its coordinates';
  switch (reason) {
    case 'no_change':
      return 'OpenStreetMap already agrees, or the differences are ones we don’t suggest edits for.';
    case 'unhealthy_spider':
      return 'The spider looked broken this week, so none of its places led to edits.';
    case 'charging_station':
      return 'Charging stations get no edits yet.';
    case 'no_kind':
      return 'It is of no kind of place that we know.';
    case 'no_position':
      return 'AllThePlaces has no position for it.';
    case 'kind':
      return 'We don’t add this kind of place, such as post boxes.';
    case 'similar_nearby':
      return 'OpenStreetMap has a similar place nearby, which may be this one.';
    case 'spider_position':
      return `${whose} aren’t precise enough to place a new node.`;
    case 'spider_country_position':
      return `${whose} aren’t precise enough in this country to place a new node.`;
    case 'shared_position':
      return brand ? `Several ${brand} places share these coordinates.` : 'Several places share these coordinates.';
    case 'twin':
      return 'The spider lists this place twice; the other one counts.';
    case 'moved':
      return 'A place of its brand nearby may be gone, so this one most likely moved there.';
    case 'matched_site':
      return 'It lies next to a matched place of its spider of another kind, such as a fuel station’s shop.';
    case 'host_far':
      return 'It is far from the place it is said to be in.';
    case 'coarse_position':
      return 'Its position is rounded to about 100 m or worse.';
    case 'incomplete':
      return 'It has no main kind, or kinds that disagree.';
    case 'unnamed':
      return 'It has no name, brand or operator.';
    case '':
      return '';
    default:
      return `${plain(reason).replace(/^./, (c) => c.toUpperCase())}.`;
  }
}
