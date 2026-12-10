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
//
// Clicking a line, or its mark, opens it for editing (EditBox): the rest
// of the sheet dims, and only Done or Cancel close it. The mark is the
// line's one control, and turns into a pencil on hover.

import { useState, type MouseEvent, type ReactNode } from 'react';
import BreakableKey from '../../components/BreakableKey.tsx';
import EditBox from './EditBox.tsx';
import { decide, lineState, sourceValue, valueAfter, type Decisions, type LineDecision, type LineState } from './plan.ts';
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

// The = or ≠ between two values, where the source has the key, as a
// button that opens the line; a pencil on hover.
function EditMark({ row, mark, onEdit }: { row: SheetRow; mark: '=' | '≠' | ''; onEdit: (() => void) | undefined }) {
  const label = mark === '=' ? 'Same in both' : mark === '≠' ? 'Differs' : '';
  const glyph = mark && (
    <span className={`sheet__mark sheet__mark--${mark === '=' ? 'same' : 'different'}`} aria-hidden="true">
      {mark}
    </span>
  );
  if (!onEdit) {
    return (
      <span title={label || undefined}>
        {glyph}
        {label && <span className="visually-hidden">{label}</span>}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="sheet__edit-button"
      title={label ? `${label}. Edit ${row.key}` : `Edit ${row.key}`}
      onClick={(e) => {
        e.stopPropagation();
        onEdit();
      }}
    >
      {glyph}
      <span className="sheet__pencil" aria-hidden="true">
        ✎
      </span>
      <span className="visually-hidden">
        {label && `${label}. `}Edit {row.key}
      </span>
    </button>
  );
}

// A key that only the source has differs too.
function markOf(row: SheetRow, source: string | undefined): '=' | '≠' | '' {
  if (source === undefined) return '';
  return row.osm === source ? '=' : '≠';
}

// A click on a line opens it, unless it was on a link or button in it.
function lineClick(onEdit: (() => void) | undefined) {
  if (!onEdit) return undefined;
  return (e: MouseEvent) => {
    if ((e.target as Element).closest('a, button')) return;
    onEdit();
  };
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
  // Opens the line, unless another line is open.
  onEdit: (() => void) | undefined;
}

// A line that is the same in both, or different, and edits nothing.
function PlainLine({ row, state, compare, source, warned, version, labelOf, extra, onEdit }: LineProps) {
  return (
    <tr
      className={`sheet__line sheet__line--${state}`}
      onClick={lineClick(onEdit)}
      data-pressable={onEdit ? '' : undefined}
    >
      <th scope="row">
        <Key row={row} warned={warned} />
      </th>
      <td>
        {row.osm !== undefined && <TagValue value={row.osm} labelOf={labelOf} />}
        <Then row={row} version={version} />
        {extra && <span className="sheet__key-edits"> · {extra}</span>}
      </td>
      <td className="sheet__mark-cell">
        <EditMark row={row} mark={markOf(row, source)} onEdit={onEdit} />
      </td>
      {compare && <td>{source !== undefined && <TagValue value={source} labelOf={labelOf} />}</td>}
    </tr>
  );
}

// An edited line: a card with both values, and the new one under them.
function EditedLine({ row, compare, after, source, warned, version, labelOf, extra, onEdit }: LineProps) {
  const osm = row.osm;
  // When the new value is the source's, what differs is marked on both.
  const fromSource = after !== null && after === source;
  return (
    <tr className="sheet__line sheet__line--edited" onClick={lineClick(onEdit)} data-pressable={onEdit ? '' : undefined}>
      <td colSpan={compare ? 4 : 3}>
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
          <span className="sheet__mark-cell">
            <EditMark row={row} mark="" onEdit={onEdit} />
          </span>
          {compare && (
            <>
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
  // The key of the open line, and what to do when one opens or closes,
  // or the mapper decides; without these, the sheet can't be edited.
  open?: string | undefined;
  onOpen?: ((key: string | undefined) => void) | undefined;
  onDecide?: ((key: string, decision: LineDecision | undefined) => void) | undefined;
}

const HINT_KEY = 'osmdiffs.hint.tapLine.v1';

// On a touch screen, the first sheet says once that a tap edits a line.
function useTouchHint(): [boolean, () => void] {
  const [shown, setShown] = useState(() => {
    try {
      return window.matchMedia?.('(hover: none)').matches === true && localStorage.getItem(HINT_KEY) === null;
    } catch {
      return false;
    }
  });
  const dismiss = () => {
    setShown(false);
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // Private browsing: the hint comes back next time.
    }
  };
  return [shown, dismiss];
}

export default function EditSheet({
  rows,
  decisions,
  mark,
  osmHead,
  atpHead,
  version,
  labelOf,
  warnedKeys,
  extras,
  open,
  onOpen,
  onDecide,
}: EditSheetProps) {
  const compare = atpHead !== undefined;
  const editable = !!onOpen && !!onDecide;
  const [hint, dismissHint] = useTouchHint();
  const columns = compare ? 4 : 3;
  const focus = editable && open !== undefined && rows.some((r) => r.key === open);
  return (
    <table className={`detail__tags detail__tags--compare sheet ${compare ? '' : 'sheet--osm-only'} ${focus ? 'sheet--focus' : ''}`}>
      <thead>
        <tr>
          <th scope="col">
            <span className="visually-hidden">Key</span>
          </th>
          <th scope="col">
            <SourceHeadCell mark={mark} atp={false} head={osmHead} />
          </th>
          <th scope="col" className="sheet__mark-cell">
            <span className="visually-hidden">{compare ? 'Agreement' : 'Edit'}</span>
          </th>
          {compare && (
            <th scope="col">
              <SourceHeadCell mark={mark} atp head={atpHead} />
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {editable && hint && (
          <tr className="sheet__hint">
            <td colSpan={columns}>
              <span>Tap a line to edit it.</span>
              <button type="button" className="sheet__hint-close" aria-label="Got it" onClick={dismissHint}>
                ×
              </button>
            </td>
          </tr>
        )}
        {rows.map((row) => {
          const decision = decisions[row.key];
          const state = lineState(row, decision);
          const warned = !!row.plan && concerns(warnedKeys, row.key);
          if (focus && row.key === open) {
            return (
              <tr key={row.key} className="sheet__line sheet__line--open">
                <td colSpan={columns}>
                  <EditBox
                    row={row}
                    decision={decision}
                    state={state}
                    compare={compare}
                    mark={mark}
                    sourceName={atpHead?.name}
                    note={lineNote(row.plan, row.key, warned)}
                    warned={warned}
                    onDone={(value) => {
                      onDecide!(row.key, decide(row, value));
                      onOpen!(undefined);
                    }}
                    onCancel={() => onOpen!(undefined)}
                  />
                </td>
              </tr>
            );
          }
          const props: LineProps = {
            row,
            state,
            compare,
            after: valueAfter(row, decision),
            source: sourceValue(row),
            warned,
            version,
            labelOf,
            extra: extras?.[row.key],
            onEdit:
              editable && !focus
                ? () => {
                    if (hint) dismissHint();
                    onOpen!(row.key);
                  }
                : undefined,
          };
          return state === 'edited' ? <EditedLine key={row.key} {...props} /> : <PlainLine key={row.key} {...props} />;
        })}
      </tbody>
    </table>
  );
}
