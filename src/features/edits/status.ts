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
import { noEditReason, warningText } from './words.ts';

export type StatusLevel = 'ok' | 'warning' | 'error';

export interface StatusLine {
  level: StatusLevel;
  // Bold words that start the line, if any.
  title?: string;
  text?: string;
  // A link after the text, if any.
  link?: { href: string; label: string };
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
  for (const code of record.warnings) {
    const w = warningText(code, record.host?.name);
    const line: StatusLine = { level: 'warning', text: w.text };
    if (w.lead) line.title = w.lead;
    lines.push(line);
  }
  return lines;
}

// A place of a spider whose positions often look copied from Google
// Maps (brawer/osmdiffs#973) that matched nothing: it may lie east of
// where AllThePlaces put it. A place the pipeline already matched at the
// corrected position gets no line, since it is drawn where it is.
export function cameraStatus(correction: CameraCorrection | undefined): StatusLine | undefined {
  if (correction?.kind !== 'guessed') return undefined;
  const { published, corrected, shiftDeg } = correction;
  const direction = shiftDeg < 0 ? 'west' : 'east';
  const [lng, lat] = corrected as [number, number];
  return {
    level: 'warning',
    title: 'Position may be off.',
    text:
      'Its spider’s positions often look copied from Google Maps. If this one is too, the place is ' +
      `${formatMeters(distanceMeters(published, corrected))} ${direction} of here.`,
    link: {
      href: `https://www.openstreetmap.org/#map=19/${lat.toFixed(6)}/${lng.toFixed(6)}`,
      label: 'Open that spot on OpenStreetMap',
    },
  };
}

export function contextStatus(
  record: ContextRecord,
  osm: OsmElementState,
  correction?: CameraCorrection | undefined,
): StatusLine[] {
  const lines: StatusLine[] = [];
  if (record.osm) {
    const live = liveStatus(record.osm.version, osm, 'Some differences may already be fixed.');
    if (live) lines.push(live);
  }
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
    if (record.reason) line.text = noEditReason(record.reason);
    lines.push(line);
  }
  const camera = cameraStatus(correction);
  if (camera) lines.push(camera);
  return lines;
}
