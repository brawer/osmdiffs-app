// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The edit panel's tag sheet: the element's tags beside the AllThePlaces
// place's, key by key, as in the panel of a place with no edit, with what
// the edit does drawn on the edge of each row it touches. The columns
// only say what the two sources have; the coloured rule and glyph on the
// row's edge say what changes, and in the row the value that goes away
// is struck out and the value that comes in is highlighted. When that is
// AllThePlaces' value as it stands, it is highlighted there; otherwise
// it gets its own "→" line under OpenStreetMap's value. Tapping a row the
// edit touches shows why.

import { Fragment, useState, type ReactNode } from 'react';
import BreakableKey from '../../components/BreakableKey.tsx';
import type { SheetRow } from './sheetRows.ts';
import { SourceHeadCell, type Mark, type SourceHead } from './SourceLabel.tsx';
import { DiffSide, TagValue, type LabelOf } from './TagDiff.tsx';
import { concerns } from './tagDiff.ts';
import { reasonText, STATE_LABELS, stateNote, WARNING_HINT } from './words.ts';

const MARKS = {
  same: { mark: '=', label: 'Same in both' },
  differ: { mark: '≠', label: 'Differs' },
  'atp-only': { mark: '', label: 'Only in AllThePlaces' },
  'osm-only': { mark: '', label: 'Only in OpenStreetMap' },
  none: { mark: '', label: '' },
} as const;

function OsmCell({ row, version, labelOf }: { row: SheetRow; version: number | undefined; labelOf: LabelOf }) {
  const { plan, osm, inAtp } = row;
  const value = (v: string) => <TagValue value={v} labelOf={labelOf} />;
  if (!plan || plan.state === 'review' || plan.state === 'done') return osm !== undefined ? value(osm) : null;
  const proposed = plan.proposed;
  const parts: ReactNode[] = [];
  if (plan.state === 'conflict') {
    parts.push(
      <span key="then" className="sheet__then">
        {plan.then == null ? 'no tag' : plan.then} in {version !== undefined ? `v${version}` : 'our run'}
      </span>,
    );
  }
  if (osm !== undefined) {
    if (proposed === null || proposed === undefined) parts.push(<del key="osm">{value(osm)}</del>);
    else parts.push(<DiffSide key="osm" before={osm} after={proposed} side="before" labelOf={labelOf} />);
  }
  if (proposed != null && !inAtp) {
    parts.push(
      <span key="to" className="sheet__to">
        {osm !== undefined ? <DiffSide before={osm} after={proposed} side="after" labelOf={labelOf} /> : <ins>{value(proposed)}</ins>}
      </span>,
    );
  }
  return <>{parts}</>;
}

function AtpCell({ row, labelOf }: { row: SheetRow; labelOf: LabelOf }) {
  if (row.atp === undefined) return null;
  if (!row.inAtp) return <TagValue value={row.atp} labelOf={labelOf} />;
  return row.osm !== undefined ? (
    <DiffSide before={row.osm} after={row.atp} side="after" labelOf={labelOf} />
  ) : (
    <ins>
      <TagValue value={row.atp} labelOf={labelOf} />
    </ins>
  );
}

interface EditSheetProps {
  rows: readonly SheetRow[];
  mark: Mark;
  osmHead: SourceHead;
  // Undefined when no source is the same place, so there's no
  // AllThePlaces column.
  atpHead: SourceHead | undefined;
  // The element's version the edit was made for, for a conflict.
  version: number | undefined;
  labelOf: LabelOf;
  // The keys that a warning concerns.
  warnedKeys: ReadonlySet<string>;
  // On a narrow screen, the tags both sources agree on fold into one
  // line at the end.
  wide: boolean;
  // Shown after OpenStreetMap's value of a key, such as a link to all
  // edits of a brand.
  extras?: Readonly<Record<string, ReactNode>> | undefined;
}

export default function EditSheet({ rows, mark, osmHead, atpHead, version, labelOf, warnedKeys, wide, extras }: EditSheetProps) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [unfolded, setUnfolded] = useState(wide);
  const compare = atpHead !== undefined;
  const folds = (r: SheetRow) => !unfolded && !r.plan && r.agreement === 'same';
  const folded = rows.filter(folds).length;
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const columns = compare ? 5 : 3;
  return (
    <table className={`detail__tags detail__tags--compare sheet ${compare ? '' : 'sheet--osm-only'}`}>
      <thead>
        <tr>
          <th scope="col" className="sheet__edge">
            <span className="visually-hidden">Change</span>
          </th>
          <th scope="col">
            <span className="visually-hidden">Key</span>
          </th>
          <th scope="col">
            <SourceHeadCell mark={mark} atp={false} head={osmHead} />
          </th>
          {compare && (
            <>
              <th scope="col" className="detail__mark">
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
          if (folds(row)) return null;
          const { plan } = row;
          const state = plan ? STATE_LABELS[plan.state] : undefined;
          const warned = !!plan && concerns(warnedKeys, row.key);
          const note = plan ? (stateNote(plan.state) ?? reasonText(plan.reason, row.key)) : '';
          const why = [note, warned ? WARNING_HINT : ''].filter(Boolean).join(' ');
          const expanded = open.has(row.key);
          const m = MARKS[row.agreement];
          return (
            <Fragment key={row.key}>
              <tr
                className={`detail__tag detail__tag--${row.agreement} ${plan ? `sheet__row sheet__row--${plan.state}` : ''} ${expanded ? 'sheet__row--open' : ''}`}
                onClick={why ? () => toggle(row.key) : undefined}
              >
                <td className="sheet__edge">
                  {state && (
                    <button
                      type="button"
                      className="sheet__glyph"
                      title={[state.label, why].filter(Boolean).join(': ')}
                      aria-expanded={why ? expanded : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (why) toggle(row.key);
                      }}
                    >
                      <span aria-hidden="true">{state.glyph}</span>
                      <span className="visually-hidden">{state.label}</span>
                    </button>
                  )}
                </td>
                <th scope="row">
                  <BreakableKey text={row.key} />
                  {warned && (
                    <span className="sheet__warned" aria-hidden="true">
                      {' '}
                      ⚠
                    </span>
                  )}
                </th>
                <td>
                  <OsmCell row={row} version={version} labelOf={labelOf} />
                  {extras?.[row.key] && <span className="sheet__key-edits"> · {extras[row.key]}</span>}
                </td>
                {compare && (
                  <>
                    <td className="detail__mark" title={m.label}>
                      {m.mark}
                      {m.label && <span className="visually-hidden">{m.label}</span>}
                    </td>
                    <td>
                      <AtpCell row={row} labelOf={labelOf} />
                    </td>
                  </>
                )}
              </tr>
              {expanded && why && (
                <tr className={`sheet__why sheet__row sheet__row--${plan!.state}`}>
                  <td className="sheet__edge" />
                  <td colSpan={columns - 1}>{why}</td>
                </tr>
              )}
            </Fragment>
          );
        })}
        {folded > 0 && (
          <tr className="sheet__more">
            <td colSpan={columns}>
              <button type="button" className="edit__more" onClick={() => setUnfolded(true)}>
                Show {folded} {folded === 1 ? 'tag' : 'tags'} that agree
              </button>
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
