// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The edit panel's tag cards (osmdiffs-app#52): one card per row of the
// row model in tagDiff.ts, with a coloured rule, the key, the state in
// words and a glyph (colour is never the only cue), then OpenStreetMap's
// value above the suggested one, with the differing parts marked. The
// values are stacked rather than side by side, so that long opening hours
// and URLs get the panel's whole width.

import { Fragment, type ReactNode } from 'react';
import BreakableKey from '../../components/BreakableKey.tsx';
import { concerns, diffValues, QID, type Segment, type TagRow } from './tagDiff.ts';
import { reasonText, STATE_LABELS, stateNote, WARNING_HINT } from './words.ts';

export type LabelOf = (qid: string) => string | undefined;

function qidLink(qid: string, labelOf: LabelOf): ReactNode {
  const label = labelOf(qid);
  return (
    <>
      <a href={`https://www.wikidata.org/wiki/${qid}`} target="_blank" rel="noreferrer">
        {qid}
      </a>
      {label && <span className="tag-card__label"> · {label}</span>}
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

// OpenStreetMap's value and the suggested one, with what differs marked.
// Wikidata IDs are marked as a whole.
function diffPair(before: string, after: string, labelOf: LabelOf): [ReactNode, ReactNode] {
  if (hasQids(before) || hasQids(after)) {
    return [
      <del>
        <QidValue value={before} labelOf={labelOf} />
      </del>,
      <ins>
        <QidValue value={after} labelOf={labelOf} />
      </ins>,
    ];
  }
  const diff = diffValues(before, after);
  return [<Marked segments={diff.before} mark="del" />, <Marked segments={diff.after} mark="ins" />];
}

const NO_TAG = <i className="tag-card__none">no tag</i>;

function Values({ row, version, labelOf }: { row: TagRow; version: number | undefined; labelOf: LabelOf }) {
  const value = (v: string) => <TagValue value={v} labelOf={labelOf} />;
  const rows: [string, ReactNode][] = [];
  switch (row.state) {
    case 'review':
      rows.push(['OSM now', row.osm === null ? NO_TAG : value(row.osm)]);
      if (row.atp !== undefined) rows.push(['AllThePlaces', value(row.atp)]);
      break;
    case 'done':
      rows.push(['OSM now', row.osm === null ? NO_TAG : value(row.osm)]);
      break;
    case 'add':
      rows.push(['OSM now', NO_TAG], ['Suggested', <ins>{value(row.proposed ?? '')}</ins>]);
      break;
    case 'remove':
      rows.push(
        ['OSM now', <del>{value(row.osm ?? '')}</del>],
        ['Suggested', <i className="tag-card__none">remove tag</i>],
      );
      break;
    case 'change': {
      const [before, after] = diffPair(row.osm ?? '', row.proposed ?? '', labelOf);
      rows.push(['OSM now', before], ['Suggested', after]);
      break;
    }
    case 'conflict': {
      rows.push([version !== undefined ? `OSM v${version}` : 'OSM then', row.then == null ? NO_TAG : <s>{row.then}</s>]);
      rows.push(['OSM now', row.osm === null ? NO_TAG : value(row.osm)]);
      if (row.proposed === null) rows.push(['Suggested', <i className="tag-card__none">remove tag</i>]);
      else if (row.osm === null) rows.push(['Suggested', <ins>{value(row.proposed ?? '')}</ins>]);
      else rows.push(['Suggested', diffPair(row.osm, row.proposed ?? '', labelOf)[1]]);
      break;
    }
  }
  return (
    <dl className="tag-card__values">
      {rows.map(([label, v]) => (
        <Fragment key={label}>
          <dt>{label}</dt>
          <dd>{v}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

interface TagCardProps {
  row: TagRow;
  // The element's version the edit was made for, for a conflict.
  version: number | undefined;
  labelOf: LabelOf;
  // Whether a warning above concerns this tag.
  warned: boolean;
}

export function TagCard({ row, version, labelOf, warned }: TagCardProps) {
  const { glyph, label } = STATE_LABELS[row.state];
  const note = stateNote(row.state) ?? reasonText(row.reason, row.key);
  return (
    <li className={`tag-card tag-card--${row.state}`}>
      <div className="tag-card__top">
        <span className="tag-card__key"><BreakableKey text={row.key} /></span>
        <span className="tag-card__state">
          <span aria-hidden="true">{glyph}</span> {label}
        </span>
      </div>
      <Values row={row} version={version} labelOf={labelOf} />
      {note && <p className="tag-card__why">{note}</p>}
      {warned && (
        <p className="tag-card__why tag-card__warned">
          <span aria-hidden="true">⚠</span> {WARNING_HINT}
        </p>
      )}
    </li>
  );
}

interface TagDiffProps {
  rows: readonly TagRow[];
  version: number | undefined;
  labelOf: LabelOf;
  // The keys that a warning concerns.
  warnedKeys: ReadonlySet<string>;
}

export default function TagDiff({ rows, version, labelOf, warnedKeys }: TagDiffProps) {
  return (
    <ul className="tag-diff">
      {rows.map((row) => (
        <TagCard
          key={row.key}
          row={row}
          version={version}
          labelOf={labelOf}
          warned={concerns(warnedKeys, row.key)}
        />
      ))}
    </ul>
  );
}
