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
