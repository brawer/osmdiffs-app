// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Why a place from AllThePlaces led to no edit (osmdiffs-app#171), as one
// sentence under the status box. It is not a line of the box, since there
// is nothing in it for the mapper to check.

import type { ContextRecord, NoEdit } from '../../lib/data/editsTiles.ts';
import { t, tSplit } from '../../lib/messages.ts';
import { osmLink, spiderDisplayName } from './sourceLinks.ts';
import { noEditText } from './words.ts';

// The sentence for "similar_nearby", with a link to each similar element
// where the message has {$links}.
function SimilarNearby({ similar }: { similar: NoEdit['similar'] }) {
  const { before, after, locale } = tSplit('no_edit.similar_nearby.links', 'links');
  // Elements without a known name are "this place", then "that place".
  const firstUnnamed = similar.findIndex((osm) => !osm.name);
  const labels = similar.map(
    (osm, i) => osm.name ?? t(i === firstUnnamed ? 'no_edit.similar_nearby.this' : 'no_edit.similar_nearby.that'),
  );
  // "A", "A or B", or "A, B, or C", the way the language writes it.
  let next = 0;
  const parts = new Intl.ListFormat(locale, { type: 'disjunction' }).formatToParts(labels).map((part) => {
    if (part.type === 'literal') return part.value;
    const osm = similar[next++]!;
    return (
      <a key={`${osm.type}/${osm.id}`} {...osmLink(osm)} target="_blank" rel="noreferrer">
        <bdi>{part.value}</bdi>
      </a>
    );
  });
  return (
    <p className="edit__why">
      {before}
      {parts}
      {after}
    </p>
  );
}

interface NoEditReasonProps {
  record: ContextRecord;
  // Whether OpenStreetMap has changed the matched element since the run,
  // so that "nothing to update" may no longer hold.
  stale?: boolean;
}

export default function NoEditReason({ record, stale = false }: NoEditReasonProps) {
  const noEdit = record.detail?.noEdit;
  if (!noEdit || (stale && noEdit.code === 'no_change')) return null;
  if (noEdit.code === 'similar_nearby' && noEdit.similar.length > 0) return <SimilarNearby similar={noEdit.similar} />;
  const text = noEditText(noEdit.code, spiderDisplayName(record.spiderName) ?? record.brand);
  return text ? <p className="edit__why">{text}</p> : null;
}
