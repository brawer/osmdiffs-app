// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// What the status box at the top of a panel says. Red when OpenStreetMap
// changed after the pipeline ran, so this run's verdict may be stale;
// yellow for warnings, and for why a place led to no edit; green when a
// matched place already agrees with OpenStreetMap.

import { distanceMeters, type ContextRecord, type EditRecord } from '../../lib/data/editsTiles.ts';
import type { CameraCorrection } from '../conflation/cameraCorrection.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { formatMeters } from './format.ts';
import { osmUrl } from './sourceLinks.ts';
import { streetLevelPages } from './verify.ts';
import { noEditReason, warningText } from './words.ts';

export type StatusLevel = 'ok' | 'warning' | 'error';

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
    if (osm.status === 'error') {
      lines.push({
        level: 'warning',
        text: 'Couldn’t load the element from OpenStreetMap, so the values below are from this run.',
      });
    }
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
  if (matched && (record.reason === 'no_change' || record.reason === '')) {
    if (lines.length === 0) {
      lines.push({
        level: 'ok',
        title: 'No significant changes.',
        text: 'OpenStreetMap already agrees, or the differences are ones we don’t suggest edits for.',
      });
    }
  } else {
    const line: StatusLine = { level: 'warning', title: matched ? 'No edit.' : 'Not suggested as a new place.' };
    if (record.reason) line.text = noEditReason(record.reason, brand);
    lines.push(line);
  }
  const camera = cameraStatus(correction, brand);
  if (camera) lines.push(camera);
  return lines;
}
