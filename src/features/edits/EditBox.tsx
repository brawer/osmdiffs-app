// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The open line of a tag sheet (osmdiffs-app#110): a card in front of
// the dimmed sheet, with the place category's colour as its accent. It
// shows why the line is as it is (the reason of the edit's change, or a
// warning), OpenStreetMap's and the source's values as tiles (tapping
// one copies it into the field, and "no tag" empties it, which removes
// the tag), and a field with Cancel and Done. Enter is Done, Esc is
// Cancel; both restore nothing else. Until the mapper touches it, a tap
// outside the card closes it as Cancel would.

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import BreakableKey from '../../components/BreakableKey.tsx';
import { classToken } from './classes.ts';
import { fieldValue, initialText, sourceValue, type LineDecision, type LineState } from './plan.ts';
import type { SheetRow } from './sheetRows.ts';
import { SourceLabel, type Mark } from './SourceLabel.tsx';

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

function Tile({
  value,
  on,
  onPick,
  label,
}: {
  value: string | undefined;
  on: boolean;
  onPick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className={`sheet__tile ${on ? 'sheet__tile--on' : ''} ${value === undefined ? 'sheet__tile--none' : ''}`}
      aria-pressed={on}
      aria-label={`Use ${label}’s value: ${value ?? 'no tag'}`}
      onClick={onPick}
    >
      {value ?? 'no tag'}
    </button>
  );
}

export default function EditBox({ row, decision, state, compare, mark, sourceName, note, warned, onDone, onCancel }: EditBoxProps) {
  const [text, setText] = useState(() => initialText(row, decision, state));
  const [touched, setTouched] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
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

  // Esc cancels wherever the focus is; until the mapper touches the
  // card, so does a tap outside it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (!touched && !cardRef.current?.contains(e.target as Node)) onCancel();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [touched, onCancel]);

  const set = (value: string) => {
    setText(value);
    setTouched(true);
    fieldRef.current?.focus({ preventScroll: true });
  };
  const current = fieldValue(text);
  const done = () => onDone(current);
  const accent = { '--line-accent': classToken(mark.class) } as CSSProperties;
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
        <span className="sheet__pick-head">
          <SourceLabel mark={mark} atp={false} />
        </span>
        {compare && (
          <span className="sheet__pick-head">
            <SourceLabel mark={mark} atp name={sourceName} />
          </span>
        )}
        <Tile value={row.osm} on={current === (row.osm ?? null)} onPick={() => set(row.osm ?? '')} label="OpenStreetMap" />
        {compare && (
          <Tile
            value={source}
            on={current === (source ?? null) && (source !== row.osm || current === null)}
            onPick={() => set(source ?? '')}
            label={sourceName ?? 'AllThePlaces'}
          />
        )}
        <span className="sheet__pick-hint" id={hintId}>
          <span aria-hidden="true">↑ </span>Tap a value to use it, or type a new one<span aria-hidden="true"> ↓</span>
        </span>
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
          aria-describedby={hintId}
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
              done();
            }
          }}
        />
        <div className="sheet__buttons">
          <button type="button" className="sheet__button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="sheet__button sheet__button--done" onClick={done}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
