// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Route builders for <Link to={...}>.

import type { MetricsView, Route } from '../lib/route.ts';

// Route builders for the common destinations. Each keeps the camera and
// drops the selection, since a new view starts with nothing selected.
export const toView =
  (view: Route['view']) =>
  (current: Route): Route => {
    const next: Route = { view };
    if (current.camera) next.camera = current.camera;
    return next;
  };

// To a spider's page, without the camera, so that the map, filtered to
// the spider, fits its edits and places (osmdiffs-app#54).
export const toSpider =
  (spider: string) =>
  (): Route => ({ view: { kind: 'spider', spider } });

// To a Wikidata ID's page, without the camera.
export const toWikidata =
  (qid: string) =>
  (): Route => ({ view: { kind: 'wikidata', qid } });

// To the map filtered to one spider or Wikidata ID: its page.
export const toKeyEdits = (kind: 'spider' | 'wikidata', key: string): (() => Route) =>
  kind === 'spider' ? toSpider(key) : toWikidata(key);

// Back from a filtered map to all edits, where the camera is now.
export const toAllEdits = (current: Route): Route => toView({ kind: 'map' })(current);

// To a page of the metrics dashboard. Keeps the camera, which the page's
// URL doesn't show, so that the map is where it was on the way back.
export const toMetrics = (view: Omit<MetricsView, 'kind'>): ((current: Route) => Route) => toView({ kind: 'metrics', ...view });
