// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The edits map's legend, at rest: the kinds of place with how many edits
// of each are in view, each row switching its edits on or off as on the
// matches map; the two shapes, for a change and a new place; and a
// switch for the places from AllThePlaces that led to no edit.

import type { CSSProperties } from 'react';
import { CLASS_KEYS, CONTEXT_MIN_ZOOM, type ClassKey } from '../../lib/data/editsTiles.ts';
import { CLASS_LABELS, classToken } from './classes.ts';

interface EditsLegendProps {
  // Undefined until the map has data.
  counts: Record<string, number> | undefined;
  hidden: ReadonlySet<ClassKey>;
  onToggle: (key: ClassKey) => void;
  // Whether the map shows the places that led to no edit.
  showContext: boolean;
  // Undefined where they can't be switched: on a map filtered to one
  // key, a spider's are always shown, at every zoom, and a Wikidata ID
  // has none.
  onToggleContext?: (() => void) | undefined;
  // Only these classes get a row, as on a map filtered to one key.
  only?: ReadonlySet<ClassKey> | undefined;
}

const numberFormat = new Intl.NumberFormat();

export default function EditsLegend({ counts, hidden, onToggle, showContext, onToggleContext, only }: EditsLegendProps) {
  // Trees and edits of no known class only get a row once there are some,
  // or once the row has been used to hide them.
  const rows = CLASS_KEYS.filter((key) =>
    only
      ? only.has(key) || hidden.has(key)
      : (key !== 'tree' && key !== 'other') || (counts?.[key] ?? 0) > 0 || hidden.has(key),
  );
  const total = Object.entries(counts ?? {})
    .filter(([key]) => !hidden.has(key as ClassKey))
    .reduce((sum, [, n]) => sum + n, 0);
  return (
    <section className="legend-card">
      <h2 className="legend-card__title legend-card__title--split">
        <span>Edits in view</span>
        {counts && <span className="legend-card__total">{numberFormat.format(total)}</span>}
      </h2>
      <ul className="legend-card__rows">
        {rows.map((key) => {
          const shown = !hidden.has(key);
          return (
            <li key={key}>
              <button
                type="button"
                className={`legend-card__row ${shown ? '' : 'legend-card__row--hidden'}`}
                aria-pressed={shown}
                onClick={() => onToggle(key)}
              >
                <span
                  className="legend-card__swatch"
                  style={{ '--swatch': classToken(key) } as CSSProperties}
                  aria-hidden="true"
                />
                <span className="legend-card__label">{CLASS_LABELS[key]}</span>
                <span className="legend-card__count">
                  {!shown ? 'hidden' : counts ? numberFormat.format(counts[key] ?? 0) : '…'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <h2 className="legend-card__title legend-card__title--section">Shape</h2>
      <ul className="legend-card__rows">
        <li>
          <span className="legend-card__row legend-card__row--static">
            <span
              className="legend-card__swatch"
              style={{ '--swatch': 'var(--ink-soft)' } as CSSProperties}
              aria-hidden="true"
            />
            <span className="legend-card__label">Change to OpenStreetMap</span>
          </span>
        </li>
        <li>
          <span className="legend-card__row legend-card__row--static">
            <span
              className="legend-card__swatch swatch--ring"
              style={{ '--swatch': 'var(--ink-soft)' } as CSSProperties}
              aria-hidden="true"
            />
            <span className="legend-card__label">New in OpenStreetMap</span>
          </span>
        </li>
      </ul>
      {(onToggleContext || showContext) && (
        <>
          {onToggleContext ? (
            <>
              <h2 className="legend-card__title legend-card__title--section">Also show</h2>
              <label className="legend-card__row legend-card__check">
                <input type="checkbox" checked={showContext} onChange={onToggleContext} />
                <span className="legend-card__label">Places from AllThePlaces with no edit</span>
              </label>
            </>
          ) : (
            <h2 className="legend-card__title legend-card__title--section">Places with no edit</h2>
          )}
          {showContext && (
            <ul className="legend-card__rows legend-card__context">
              <li>
                <span className="legend-card__row legend-card__row--static">
                  <span
                    className="legend-card__swatch legend-card__swatch--small"
                    style={{ '--swatch': 'var(--ink-faint)' } as CSSProperties}
                    aria-hidden="true"
                  />
                  <span className="legend-card__label">In OpenStreetMap, nothing to change</span>
                </span>
              </li>
              <li>
                <span className="legend-card__row legend-card__row--static">
                  <span
                    className="legend-card__swatch legend-card__swatch--small swatch--ring-thin"
                    style={{ '--swatch': 'var(--ink-faint)' } as CSSProperties}
                    aria-hidden="true"
                  />
                  <span className="legend-card__label">Not in OpenStreetMap, no new place</span>
                </span>
              </li>
              {onToggleContext && <li className="legend-card__note">Shown from zoom level {CONTEXT_MIN_ZOOM} on.</li>}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
