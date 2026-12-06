// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Tag values in the detail panels: Wikidata IDs as links with their
// labels, and the two sides of a changed value with what differs marked.

import { Fragment, type ReactNode } from 'react';
import { diffValues, QID, type Segment } from './tagDiff.ts';

export type LabelOf = (qid: string) => string | undefined;

function qidLink(qid: string, labelOf: LabelOf): ReactNode {
  const label = labelOf(qid);
  return (
    <>
      <a href={`https://www.wikidata.org/wiki/${qid}`} target="_blank" rel="noreferrer">
        {qid}
      </a>
      {label && <span className="tag-card__label"> {label}</span>}
    </>
  );
}

// A value that holds Wikidata IDs, such as "Q1;Q2": each one a link,
// with its label once known.
function hasQids(value: string): boolean {
  return value.split(';').some((part) => QID.test(part.trim()));
}

function QidValue({ value, labelOf }: { value: string; labelOf: LabelOf }) {
  const parts = value.split(';');
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {QID.test(part.trim()) ? qidLink(part.trim(), labelOf) : part}
          {i < parts.length - 1 && ';'}
        </Fragment>
      ))}
    </>
  );
}

// A plain value, for the unchanged tags and the tags of a new place.
export function TagValue({ value, labelOf }: { value: string; labelOf: LabelOf }) {
  return hasQids(value) ? <QidValue value={value} labelOf={labelOf} /> : <>{value}</>;
}

function Marked({ segments, mark }: { segments: Segment[]; mark: 'del' | 'ins' }) {
  const Tag = mark;
  return (
    <>
      {segments.map((s, i) => (s.changed ? <Tag key={i}>{s.text}</Tag> : <Fragment key={i}>{s.text}</Fragment>))}
    </>
  );
}

// One side of a changed value: OpenStreetMap's (`before`), with what goes
// away marked, or the new one (`after`), with what comes in marked.
// Wikidata IDs are marked as a whole.
export function DiffSide({
  before,
  after,
  side,
  labelOf,
}: {
  before: string;
  after: string;
  side: 'before' | 'after';
  labelOf: LabelOf;
}) {
  if (hasQids(before) || hasQids(after)) {
    return side === 'before' ? (
      <del>
        <QidValue value={before} labelOf={labelOf} />
      </del>
    ) : (
      <ins>
        <QidValue value={after} labelOf={labelOf} />
      </ins>
    );
  }
  const diff = diffValues(before, after);
  return side === 'before' ? <Marked segments={diff.before} mark="del" /> : <Marked segments={diff.after} mark="ins" />;
}
