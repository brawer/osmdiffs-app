// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The live shape of one OpenStreetMap object, from the OpenStreetMap API,
// for outlining the selected element of the edits map (osmdiffs-app#60).
// edits.pmtiles has points only, so the shape comes from the API, one
// object per selection, as for the detail panel (see osmApi.ts).
//
// A node is its position, which the panel's lookup already has. A way
// or relation comes from `/{type}/{id}/full`, which has its nodes, and a
// relation's member ways with their nodes. A relation is first looked up
// on its own, which the panel does anyway, and its full shape fetched
// only if it has at most MAX_RELATION_MEMBERS members: a country or a
// long route would be megabytes for an outline nobody needs.

import type { Feature, FeatureCollection, Position } from 'geojson';
import type { OsmType } from '../route.ts';
import { lookupElement, OSM_API } from './osmApi.ts';

export const MAX_RELATION_MEMBERS = 200;

export type OsmShape = FeatureCollection;

export function fullUrl(type: 'way' | 'relation', id: number): string {
  return `${OSM_API}/${type}/${id}/full.json`;
}

type Element = Record<string, unknown>;

function key(type: unknown, id: unknown): string {
  return `${String(type)}/${String(id)}`;
}

function nodePosition(node: Element | undefined): Position | undefined {
  return node && typeof node.lon === 'number' && typeof node.lat === 'number' ? [node.lon, node.lat] : undefined;
}

// A way's line, leaving out nodes the response lacks.
function wayLine(way: Element, byKey: Map<string, Element>): Position[] {
  const refs = Array.isArray(way.nodes) ? (way.nodes as unknown[]) : [];
  return refs.flatMap((ref) => {
    const at = nodePosition(byKey.get(key('node', ref)));
    return at ? [at] : [];
  });
}

function line(coordinates: Position[]): Feature {
  return { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } };
}

// A relation's member nodes are marked, so that the map rings them
// smaller than a selected node.
function point(coordinates: Position, member = false): Feature {
  return { type: 'Feature', properties: member ? { member: true } : {}, geometry: { type: 'Point', coordinates } };
}

// Reads a `/full` response: a way's line, or a relation's member ways as
// lines and its member nodes as points. Members that are relations are
// left out, since `/full` doesn't include their members.
export function parseFull(body: unknown, type: 'way' | 'relation', id: number): OsmShape {
  const elements = (body as { elements?: unknown } | null)?.elements;
  const list = Array.isArray(elements) ? (elements as Element[]).filter((e) => e && typeof e === 'object') : [];
  const byKey = new Map(list.map((e) => [key(e.type, e.id), e]));
  const element = byKey.get(key(type, id));
  if (!element) throw new Error(`No ${type}/${id} in the API response`);
  const features: Feature[] = [];
  if (type === 'way') {
    const coordinates = wayLine(element, byKey);
    if (coordinates.length >= 2) features.push(line(coordinates));
  } else {
    const members = Array.isArray(element.members) ? (element.members as Element[]) : [];
    for (const member of members) {
      const target = byKey.get(key(member?.type, member?.ref));
      if (!target) continue;
      if (member.type === 'way') {
        const coordinates = wayLine(target, byKey);
        if (coordinates.length >= 2) features.push(line(coordinates));
      } else if (member.type === 'node') {
        const at = nodePosition(target);
        if (at) features.push(point(at, true));
      }
    }
  }
  return { type: 'FeatureCollection', features };
}

export async function fetchFull(
  type: 'way' | 'relation',
  id: number,
  fetchFn: typeof fetch = fetch,
): Promise<OsmShape | undefined> {
  const res = await fetchFn(fullUrl(type, id), { headers: { Accept: 'application/json' } });
  // Deleted since the pipeline ran: nothing to outline.
  if (res.status === 410) return undefined;
  if (!res.ok) throw new Error(`OpenStreetMap API: HTTP ${res.status} for ${type}/${id}/full`);
  return parseFull(await res.json(), type, id);
}

async function fetchShape(type: OsmType, id: number, fetchFn: typeof fetch): Promise<OsmShape | undefined> {
  if (type === 'way') return fetchFull(type, id, fetchFn);
  const element = await lookupElement(type, id, fetchFn);
  if (element.status !== 'found') return undefined;
  if (type === 'node') {
    return element.position ? { type: 'FeatureCollection', features: [point(element.position)] } : undefined;
  }
  if (element.members === undefined || element.members > MAX_RELATION_MEMBERS) return undefined;
  return fetchFull(type, id, fetchFn);
}

// Shapes fetched or under way, as in osmApi.ts: going back to an earlier
// selection doesn't ask again, and a failure is forgotten.
const MAX_CACHED = 50;
const cache = new Map<string, Promise<OsmShape | undefined>>();

export function lookupShape(type: OsmType, id: number, fetchFn: typeof fetch = fetch): Promise<OsmShape | undefined> {
  const k = `${type}/${id}`;
  let shape = cache.get(k);
  if (!shape) {
    shape = fetchShape(type, id, fetchFn).catch((err: unknown) => {
      cache.delete(k);
      throw err;
    });
    cache.set(k, shape);
    if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!);
  }
  return shape;
}

export function clearShapeCache() {
  cache.clear();
}
