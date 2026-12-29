// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the status box at the top of a panel says. Red when OpenStreetMap
// changed after the pipeline ran, so this run's verdict may be stale;
// yellow for warnings; grey for why a place led to no edit; green when
// a matched place needs none.

import { distanceMeters, type ContextRecord, type EditRecord } from '../../lib/data/editsTiles.ts';
import type { CameraCorrection } from '../conflation/cameraCorrection.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { t, type MessageId } from '../../lib/messages.ts';
import { formatMeters } from './format.ts';
import { osmUrl } from './sourceLinks.ts';
import { streetLevelPages } from './verify.ts';
import { warningText } from './words.ts';

export type StatusLevel = 'ok' | 'info' | 'warning' | 'error';

export interface StatusLine {
  level: StatusLevel;
  // Bold words that start the line, if any.
  title?: string;
  text?: string;
  // Links after the text, if any.
  links?: { href: string; label: string }[];
}

// The live check of the element an edit or a matched place is for.
function liveStatus(then: number | undefined, osm: OsmElementState, tagsNote: string): StatusLine | undefined {
  if (osm.status === 'deleted') {
    return { level: 'error', title: 'Deleted from OpenStreetMap since this run.', text: 'There is nothing left to change.' };
  }
  if (osm.status === 'found' && then !== undefined && osm.version !== then) {
    return {
      level: 'error',
      title: 'Edited on OpenStreetMap since this run.',
      text: `Version ${then} then, ${osm.version} now. ${tagsNote}`,
    };
  }
  return undefined;
}

// When the check before an edit failed, which otherwise tells whether
// someone changed the element since the run.
function uncheckedStatus(osm: OsmElementState): StatusLine | undefined {
  if (osm.status !== 'recorded' || !osm.unchecked) return undefined;
  return {
    level: 'warning',
    text: 'Couldn’t check OpenStreetMap for newer changes, so the values below are from this run.',
  };
}

export function editStatus(record: EditRecord, osm: OsmElementState): StatusLine[] {
  const lines: StatusLine[] = [];
  if (record.osm) {
    const live = liveStatus(record.osm.version, osm, 'Each change below is checked against the current tags.');
    if (live) lines.push(live);
  }
  const unchecked = uncheckedStatus(osm);
  if (unchecked) lines.push(unchecked);
  for (const warning of record.warnings) {
    const w = warningText(warning, record.host?.name, record.atpPosition ?? record.position);
    const line: StatusLine = { level: 'warning', text: w.text };
    if (w.lead) line.title = w.lead;
    if (w.elements) line.links = w.elements.map((e) => ({ href: osmUrl(e), label: `${e.type}/${e.id}` }));
    lines.push(line);
  }
  return lines;
}

// A place from a source whose coordinates often look copied from Google
// Maps (brawer/osmdiffs#973) that matched nothing: it may lie east of
// where AllThePlaces put it. OpenStreetMap doesn't have it there either,
// or it would have matched, so the links are to street-level photos of
// that spot. A place the pipeline already matched at the corrected
// position gets no line, since it is drawn where it is. `brand` names
// the source, which a spider only passes on.
export function cameraStatus(correction: CameraCorrection | undefined, brand?: string): StatusLine | undefined {
  if (correction?.kind !== 'guessed') return undefined;
  const { published, corrected, shiftDeg } = correction;
  const direction = shiftDeg < 0 ? 'west' : 'east';
  const whose = brand ? `${brand}’s coordinates` : 'The coordinates';
  return {
    level: 'warning',
    title: 'Position may be off.',
    text:
      `${whose} often look copied from Google Maps. If this one is too, the place is ` +
      `actually ${formatMeters(distanceMeters(published, corrected))} ${direction} of where they put it. Photos there:`,
    links: streetLevelPages(corrected).map((page) => ({ href: page.url, label: page.site })),
  };
}

// Why a place led to no edit, by the codes of DETAILS.md in
// brawer/osmdiffs. Several share a line, to keep the panel short
// (osmdiffs-app#171). Places that OpenStreetMap agrees with, and codes we
// don't know, have none here.
const NO_EDIT_REASONS: ReadonlyMap<string, MessageId> = new Map<string, MessageId>([
  ['similar_nearby', 'noedit.similar'],
  ['matched_site', 'noedit.similar'],
  ['moved', 'noedit.similar'],
  ['kind', 'noedit.kind'],
  ['charging_station', 'noedit.kind'],
  ['spider_position', 'noedit.position'],
  ['spider_country_position', 'noedit.position'],
  ['shared_position', 'noedit.position'],
  ['coarse_position', 'noedit.position'],
  ['host_far', 'noedit.position'],
  ['no_position', 'noedit.position'],
  ['unhealthy_spider', 'noedit.source'],
  ['no_kind', 'noedit.source'],
  ['incomplete', 'noedit.source'],
  ['unnamed', 'noedit.source'],
  ['twin', 'noedit.source'],
]);

export function contextStatus(
  record: ContextRecord,
  osm: OsmElementState,
  correction?: CameraCorrection | undefined,
  brand?: string,
): StatusLine[] {
  const lines: StatusLine[] = [];
  if (record.osm) {
    const live = liveStatus(record.osm.version, osm, 'Some differences may already be fixed.');
    if (live) lines.push(live);
  }
  const unchecked = uncheckedStatus(osm);
  if (unchecked) lines.push(unchecked);
  const matched = record.kind === 'matched';
  const camera = cameraStatus(correction, brand);
  const why = record.detail.noEdit;
  const reason = why && NO_EDIT_REASONS.get(why.code);
  if (reason) {
    // The warning about the position says more than the reason, and
    // nothing matters for an element that is gone.
    const said = (reason === 'noedit.position' && camera) || osm.status === 'deleted';
    if (!said) {
      const line: StatusLine = { level: 'info', title: t(reason) };
      if (why.similar.length > 0) {
        line.links = why.similar.map((e) => ({ href: osmUrl(e), label: e.name ?? t('noedit.similar.unnamed') }));
      }
      lines.push(line);
    }
  } else if (!matched) lines.push({ level: 'info', title: t('noedit.unknown') });
  // This doesn't claim that OpenStreetMap agrees: the differences may be
  // ones we don't suggest edits for, or the release may not say why.
  else if (lines.length === 0) lines.push({ level: 'ok', title: t('noedit.nochange') });
  if (camera) lines.push(camera);
  return lines;
}
