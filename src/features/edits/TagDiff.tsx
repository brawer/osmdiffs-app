// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// Tag values in the detail panels: Wikidata IDs as links with their
// labels, and web addresses as links.

import { Fragment, type ReactNode } from 'react';
import { QID, URL_LIKE } from './tagDiff.ts';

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

function linkPart(part: string, labelOf: LabelOf): ReactNode {
  const trimmed = part.trim();
  if (QID.test(trimmed)) return qidLink(trimmed, labelOf);
  if (URL_LIKE.test(trimmed)) {
    return (
      <>
        {part.slice(0, part.indexOf(trimmed))}
        <a className="tag-url" href={trimmed} target="_blank" rel="noreferrer">
          {trimmed}
        </a>
      </>
    );
  }
  return part;
}

// A value that holds Wikidata IDs or web addresses, such as "Q1;Q2":
// each one a link, Wikidata IDs with their label once known.
function hasLinks(value: string): boolean {
  return value.split(';').some((part) => QID.test(part.trim()) || URL_LIKE.test(part.trim()));
}

function LinkedValue({ value, labelOf }: { value: string; labelOf: LabelOf }) {
  const parts = value.split(';');
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {linkPart(part, labelOf)}
          {i < parts.length - 1 && ';'}
        </Fragment>
      ))}
    </>
  );
}

// A plain value, for the unchanged tags and the tags of a new place.
export function TagValue({ value, labelOf }: { value: string; labelOf: LabelOf }) {
  return hasLinks(value) ? <LinkedValue value={value} labelOf={labelOf} /> : <>{value}</>;
}
