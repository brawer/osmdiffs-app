// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A place's tag sheet (osmdiffs-app#110): the element's tags beside the
// source's, key by key, in the edit panel and in the panel of a place
// with no edit. Each line is in one of three states (plan.ts):
//
// - same: quiet, with = between two equal values;
// - different: the two values differ as strings, with ≠ in white on
//   dark grey, and nothing is edited;
// - edited: a raised card in darker paper, OpenStreetMap's value lightly
//   struck through, and the new value under it after a →.
//
// The columns only ever hold what the two sources say; the new value
// has its own line, so a mapper's own value reads the same as one the
// pipeline pre-approved.

import type { ReactNode } from 'react';
import BreakableKey from '../../components/BreakableKey.tsx';
import { lineState, sourceValue, valueAfter, type Decisions, type LineState } from './plan.ts';
import type { SheetRow } from './sheetRows.ts';
import { SourceHeadCell, type Mark, type SourceHead } from './SourceLabel.tsx';
import { DiffSide, TagValue, type LabelOf } from './TagDiff.tsx';
import { concerns } from './tagDiff.ts';
import { lineNote } from './words.ts';

function Key({ row, warned }: { row: SheetRow; warned: boolean }) {
  return (
    <>
      <BreakableKey text={row.key} />
      {warned && (
        <span className="sheet__warned" aria-hidden="true">
          {' '}
          ⚠
        </span>
      )}
    </>
  );
}

// The = or ≠ between two values, when both sources have the key.
function AgreementMark({ osm, source }: { osm: string | undefined; source: string | undefined }) {
  if (osm === undefined || source === undefined) return null;
  const same = osm === source;
  const label = same ? 'Same in both' : 'Differs';
  return (
    <span className={`sheet__mark sheet__mark--${same ? 'same' : 'different'}`} title={label}>
      <span aria-hidden="true">{same ? '=' : '≠'}</span>
      <span className="visually-hidden">{label}</span>
    </span>
  );
}

// For a tag that someone changed on OpenStreetMap since the run: the
// value the run saw.
function Then({ row, version }: { row: SheetRow; version: number | undefined }) {
  if (row.plan?.state !== 'conflict') return null;
  const then = row.plan.then;
  return (
    <span className="sheet__then">
      {then == null ? 'no tag' : then} in {version !== undefined ? `v${version}` : 'our run'}
    </span>
  );
}

interface LineProps {
  row: SheetRow;
  state: LineState;
  compare: boolean;
  after: string | null;
  source: string | undefined;
  warned: boolean;
  version: number | undefined;
  labelOf: LabelOf;
  extra: ReactNode;
}

// A line that is the same in both, or different, and edits nothing.
function PlainLine({ row, state, compare, source, warned, version, labelOf, extra }: LineProps) {
  const note = lineNote(row.plan, row.key, warned);
  return (
    <tr className={`sheet__line sheet__line--${state}`} title={note || undefined}>
      <th scope="row">
        <Key row={row} warned={warned} />
      </th>
      <td>
        {row.osm !== undefined && <TagValue value={row.osm} labelOf={labelOf} />}
        <Then row={row} version={version} />
        {extra && <span className="sheet__key-edits"> · {extra}</span>}
      </td>
      {compare && (
        <>
          <td className="sheet__mark-cell">
            <AgreementMark osm={row.osm} source={source} />
          </td>
          <td>{source !== undefined && <TagValue value={source} labelOf={labelOf} />}</td>
        </>
      )}
    </tr>
  );
}

// An edited line: a card with both values, and the new one under them.
function EditedLine({ row, compare, after, source, warned, version, labelOf, extra }: LineProps) {
  const osm = row.osm;
  // When the new value is the source's, what differs is marked on both.
  const fromSource = after !== null && after === source;
  const note = lineNote(row.plan, row.key, warned);
  return (
    <tr className="sheet__line sheet__line--edited" title={note || undefined}>
      <td colSpan={compare ? 4 : 2}>
        <div className={`sheet__card ${compare ? '' : 'sheet__card--osm-only'}`}>
          <span className="sheet__card-key">
            <Key row={row} warned={warned} />
          </span>
          <span className="sheet__card-osm">
            {osm === undefined ? (
              <span className="sheet__none">no tag</span>
            ) : fromSource ? (
              <DiffSide before={osm} after={after} side="before" labelOf={labelOf} />
            ) : (
              <del>
                <TagValue value={osm} labelOf={labelOf} />
              </del>
            )}
            <Then row={row} version={version} />
            {extra && <span className="sheet__key-edits"> · {extra}</span>}
          </span>
          {compare && (
            <>
              <span className="sheet__mark-cell" />
              <span className="sheet__card-source">
                {source === undefined ? null : fromSource ? (
                  osm !== undefined ? (
                    <DiffSide before={osm} after={source} side="after" labelOf={labelOf} />
                  ) : (
                    <ins>
                      <TagValue value={source} labelOf={labelOf} />
                    </ins>
                  )
                ) : (
                  <TagValue value={source} labelOf={labelOf} />
                )}
              </span>
            </>
          )}
          <span className="sheet__card-arrow" aria-hidden="true">
            →
          </span>
          <span className="sheet__card-new">
            <span className="visually-hidden">New value: </span>
            {after === null ? (
              <span className="sheet__removed">Tag will be removed</span>
            ) : (
              <TagValue value={after} labelOf={labelOf} />
            )}
          </span>
        </div>
      </td>
    </tr>
  );
}

interface EditSheetProps {
  rows: readonly SheetRow[];
  // What the mapper decided, by key.
  decisions: Decisions;
  mark: Mark;
  osmHead: SourceHead;
  // Undefined when no source is the same place, so there's no source
  // column.
  atpHead: SourceHead | undefined;
  // The element's version the edit was made for, for a conflict.
  version: number | undefined;
  labelOf: LabelOf;
  // The keys that a warning concerns.
  warnedKeys: ReadonlySet<string>;
  // Shown after OpenStreetMap's value of a key, such as a link to all
  // edits of a brand.
  extras?: Readonly<Record<string, ReactNode>> | undefined;
}

export default function EditSheet({ rows, decisions, mark, osmHead, atpHead, version, labelOf, warnedKeys, extras }: EditSheetProps) {
  const compare = atpHead !== undefined;
  return (
    <table className={`detail__tags detail__tags--compare sheet ${compare ? '' : 'sheet--osm-only'}`}>
      <thead>
        <tr>
          <th scope="col">
            <span className="visually-hidden">Key</span>
          </th>
          <th scope="col">
            <SourceHeadCell mark={mark} atp={false} head={osmHead} />
          </th>
          {compare && (
            <>
              <th scope="col" className="sheet__mark-cell">
                <span className="visually-hidden">Agreement</span>
              </th>
              <th scope="col">
                <SourceHeadCell mark={mark} atp head={atpHead} />
              </th>
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const decision = decisions[row.key];
          const props: LineProps = {
            row,
            state: lineState(row, decision),
            compare,
            after: valueAfter(row, decision),
            source: sourceValue(row),
            warned: !!row.plan && concerns(warnedKeys, row.key),
            version,
            labelOf,
            extra: extras?.[row.key],
          };
          return props.state === 'edited' ? (
            <EditedLine key={row.key} {...props} />
          ) : (
            <PlainLine key={row.key} {...props} />
          );
        })}
      </tbody>
    </table>
  );
}
