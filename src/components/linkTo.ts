// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Route builders for <Link to={...}>.

import type { Route } from '../lib/route.ts';

// Route builders for the common destinations. Each keeps the camera and
// drops the selection, since a new view starts with nothing selected.
// The plain map stays the map that is shown; every other view is a page
// over the matches map.
export const toView =
  (view: Route['view']) =>
  (current: Route): Route => {
    const next: Route = view.kind === 'map' && current.map === 'edits' ? { map: 'edits', view } : { view };
    if (current.camera) next.camera = current.camera;
    return next;
  };

// To a spider's page, without the camera, so that the map moves to show
// the spider's features.
export const toSpider =
  (spider: string) =>
  (): Route => ({ view: { kind: 'spider', spider } });

// To a Wikidata ID's page, without the camera.
export const toWikidata =
  (qid: string) =>
  (): Route => ({ view: { kind: 'wikidata', qid } });

// To the edits map filtered to one spider or Wikidata ID, without the
// camera, so that the map fits the key's edits (osmdiffs-app#54).
export const toKeyEdits =
  (kind: 'spider' | 'wikidata', key: string) =>
  (): Route => ({
    map: 'edits',
    view: kind === 'spider' ? { kind: 'spider', spider: key } : { kind: 'wikidata', qid: key },
  });

// Back from a filtered map to all edits, where the camera is now.
export const toAllEdits = (current: Route): Route => {
  const next: Route = { map: 'edits', view: { kind: 'map' } };
  if (current.camera) next.camera = current.camera;
  return next;
};
