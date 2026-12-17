// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The open line of a tag sheet (osmdiffs-app#110): a card in front of
// the dimmed sheet, with the place category's colour as its accent. It
// shows why the line is as it is (the reason of the edit's change, or a
// warning), OpenStreetMap's and the source's values as read-only cards
// with a ↓ under each (a click on either copies the value into the
// field; for "no tag" it empties it, which removes the tag), and a field
// with Cancel and Done. Enter is Done, Esc is
// Cancel; both restore nothing else. Until the mapper touches it, a tap
// outside the card closes it as Cancel would.

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import BreakableKey from '../../components/BreakableKey.tsx';
import { onTapOutside, useFlash } from '../../lib/press.ts';
import { useWideScreen } from '../../lib/useWideScreen.ts';
import { classAccent } from './classes.ts';
import { fieldValue, initialText, sourceValue, type LineDecision, type LineState } from './plan.ts';
import type { SheetRow } from './sheetRows.ts';
import { SourceLabel, type Mark } from './SourceLabel.tsx';

// Marks the history entry of a line open as a full-screen dialog.
const SHEET_LINE_STATE = 'osmdiffsSheetLine';

interface EditBoxProps {
  row: SheetRow;
  decision: LineDecision | undefined;
  state: LineState;
  // Whether the sheet has a source column.
  compare: boolean;
  mark: Mark;
  // What the source column is called, such as a spider's name.
  sourceName: string | undefined;
  // Why the line is as it is, if anything needs saying.
  note: string;
  warned: boolean;
  onDone: (value: string | null) => void;
  onCancel: () => void;
}

// One source's value: a card in darker paper that can only be read,
// with a round ↓ under it, joined to it by a short stem; a click on
// either copies the value into the field. When the field already holds
// it, the ↓ turns into a dark =, and the stem runs on down to the field;
// OpenStreetMap's and the source's can both do so at once, when they
// agree.
function Pick({
  value,
  same,
  onPick,
  label,
  column,
}: {
  value: string | undefined;
  same: boolean;
  onPick: () => void;
  label: string;
  column: 'osm' | 'src';
}) {
  // The card is the control; the round ↓ or = under it is a larger
  // target for the same click, so it stays out of the accessibility tree.
  return (
    <>
      <button
        type="button"
        className={`sheet__value sheet__value--${column} ${same ? 'sheet__value--same' : ''} ${value === undefined ? 'sheet__value--none' : ''}`}
        aria-pressed={same}
        aria-label={`Use ${label}’s value: ${value ?? 'no tag'}`}
        title={same ? `The field has ${label}’s value` : `Use ${label}’s value`}
        onClick={onPick}
      >
        {value ?? 'no tag'}
      </button>
      <span
        className={`sheet__take sheet__take--${column} ${same ? 'sheet__take--same' : ''}`}
        aria-hidden="true"
        onClick={onPick}
      >
        <span className="sheet__disc">{same ? '=' : '↓'}</span>
      </span>
    </>
  );
}

export default function EditBox({ row, decision, state, compare, mark, sourceName, note, warned, onDone, onCancel }: EditBoxProps) {
  const [text, setText] = useState(() => initialText(row, decision, state));
  const [touched, setTouched] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const doneButton = useRef<HTMLButtonElement>(null);
  const flash = useFlash();
  const source = sourceValue(row);

  // The field grows with its value.
  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    cardRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  // On a phone the open line is a full-screen dialog, so the system's Back
  // (Android's back button or gesture) should close it as Cancel does,
  // rather than leave the place. While it is open, it has a history entry
  // of its own with the same URL; Back pops that, and any other way of
  // closing it takes the entry away again. The entry is pushed a tick
  // late, so that React's development double mount pushes only one.
  const wide = useWideScreen();
  const cancelRef = useRef(onCancel);
  useEffect(() => {
    cancelRef.current = onCancel;
  });
  useEffect(() => {
    if (wide) return;
    let pushed = false;
    let popped = false;
    const onPop = () => {
      popped = true;
      cancelRef.current();
    };
    const timer = window.setTimeout(() => {
      window.history.pushState({ ...(window.history.state ?? {}), [SHEET_LINE_STATE]: true }, '');
      window.addEventListener('popstate', onPop);
      pushed = true;
    });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', onPop);
      if (pushed && !popped && window.history.state?.[SHEET_LINE_STATE]) window.history.back();
    };
  }, [wide]);

  // Esc cancels wherever the focus is, showing Cancel pressed first;
  // until the mapper touches the card, so does a tap outside it, when
  // let go.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!e.repeat) flash(cancelButton.current, onCancel);
      }
    };
    const stopTaps = onTapOutside(
      document,
      () => cardRef.current,
      () => {
        if (!touched) onCancel();
      },
    );
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stopTaps();
    };
  }, [touched, onCancel, flash]);

  const set = (value: string) => {
    setText(value);
    setTouched(true);
    fieldRef.current?.focus({ preventScroll: true });
  };
  const current = fieldValue(text);
  const done = () => onDone(current);
  const accent = classAccent(mark.class) as CSSProperties;
  return (
    <div
      ref={cardRef}
      className={`sheet__card sheet__card--open ${compare ? '' : 'sheet__card--osm-only'}`}
      style={accent}
      role="group"
      aria-label={`Edit ${row.key}`}
    >
      <span className="sheet__card-key">
        <BreakableKey text={row.key} />
        {warned && (
          <span className="sheet__warned" aria-hidden="true">
            {' '}
            ⚠
          </span>
        )}
      </span>
      {note && <p className="sheet__note">{note}</p>}
      <div className="sheet__picks">
        <span className="sheet__pick-head sheet__pick-head--osm">
          <SourceLabel mark={mark} atp={false} />
        </span>
        {compare && (
          <span className="sheet__pick-head sheet__pick-head--src">
            <SourceLabel mark={mark} atp name={sourceName} />
          </span>
        )}
        <Pick
          value={row.osm}
          same={current === (row.osm ?? null)}
          onPick={() => set(row.osm ?? '')}
          label="OpenStreetMap"
          column="osm"
        />
        {compare && (
          <Pick
            value={source}
            same={current === (source ?? null)}
            onPick={() => set(source ?? '')}
            label={sourceName ?? 'AllThePlaces'}
            column="src"
          />
        )}
      </div>
      <span className="sheet__card-arrow" aria-hidden="true">
        →
      </span>
      <div className="sheet__edit">
        <textarea
          ref={fieldRef}
          className="sheet__field"
          rows={1}
          value={text}
          placeholder="Tag will be removed"
          aria-label={`New value of ${row.key}`}
          enterKeyHint="done"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => {
            setText(e.target.value);
            setTouched(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (!e.repeat) flash(doneButton.current, done);
            }
          }}
        />
        <div className="sheet__buttons">
          <button ref={cancelButton} type="button" className="sheet__button" onClick={onCancel}>
            Cancel
          </button>
          <button ref={doneButton} type="button" className="sheet__button sheet__button--done" onClick={done}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
