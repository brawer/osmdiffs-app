// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The contact card's Payment group: a place's payment:* tags as logos
// rather than a list of keys (osmdiffs-app#132). The design and its
// reasons are in docs/payments.md.
//
// At rest, a grid of the methods the place has a value for: a logo for
// each method it accepts, a greyed, struck-through one for each it
// doesn't, one "···" for all tags that the config doesn't know, and
// "Nothing else" for payment:others=no. If any of its tags waits for
// review, the whole grid is yellow; the editor shows which. A
// half-dot on its edge says that a value isn't what OpenStreetMap has now.
//
// A click opens the editor in place: for each kind of method, a grid of
// the country's most-used ones and all that the place has a value for.
// A tap cycles a method through accepted, not accepted and unknown (no
// tag). A long press, right click or Enter opens a menu under the cell,
// with the tag it writes; on a yellow cell, it also offers
// OpenStreetMap's and the source's values. Search at the bottom finds
// any method by name or key, in any language, and offers the kinds that
// aren't shown; someone who knows OpenStreetMap's keys can add any
// well-formed payment:* key. Nothing changes until Done; Cancel, Esc or,
// on a phone, Back leaves everything as it was.

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { useCloseOnBack } from '../../../lib/closeOnBack.ts';
import { onTapOutside } from '../../../lib/press.ts';
import { REVIEW_LABELS, type Review } from '../cardLines.ts';
import ChangeDot from '../ChangeDot.tsx';
import { decide, emptyRow, sourceValue, type LineDecision } from '../plan.ts';
import type { SheetRow } from '../sheetRows.ts';
import {
  bilingualName,
  CATEGORIES,
  OTHERS,
  fold,
  hasLogo,
  methodOfKey,
  nameIn,
  nameOfKey,
  rawKey,
  searchMethods,
  type Method,
} from './methods.ts';
import { appDirection } from '../../../lib/language.ts';
import PaymentLogo from './PaymentLogo.tsx';
import {
  NONE_KEY,
  OTHERS_KEY,
  hiddenKinds,
  nextState,
  restCells,
  sections,
  stateOf,
  valueOfState,
  withoutOnly,
  type Cell,
  type State,
  type Values,
} from './paymentModel.ts';

export interface PaymentGroupProps {
  // The place's payment lines, with a line for every key that the
  // mapper has decided but the sheet has no line for.
  rows: readonly SheetRow[];
  // Each line's value as the card shows it, null for no tag.
  values: Values;
  // What each line still asks of a person, if anything.
  reviews: ReadonlyMap<string, Review | undefined>;
  // Whether any of the lines has the mapper's own decision.
  edited: boolean;
  // Whether any of them has another value than OpenStreetMap.
  changed: boolean;
  country: string | undefined;
  fuel: boolean;
  // The fee line, for replacing the deprecated payment:none.
  feeRow: SheetRow;
  feeValue: string | null;
  // What to call the source, for its values on yellow cells.
  sourceName: string;
  open: boolean;
  // Undefined when the card can't be edited.
  onOpen: ((open: boolean) => void) | undefined;
  onDecide: (key: string, decision: LineDecision | undefined) => void;
  onReview: (key: string) => void;
}

const MARK: Readonly<Record<State, string>> = { yes: '✓', no: '✕', unknown: '–' };
const STATE_WORDS: Readonly<Record<State, string>> = {
  yes: 'Accepted',
  no: 'Not accepted',
  unknown: 'Unknown, no tag',
};

function kindName(id: string): string {
  if (id === OTHERS) return 'Others';
  const category = CATEGORIES.find((c) => c.id === id);
  return category ? nameIn(category.name) : id;
}

// What a cell says to a screen reader and on hover.
// With the country, the local name too: "Mir · Мир: accepted".
function cellLabel(key: string, state: State, country: string | undefined): string {
  return `${nameOfKey(key, undefined, country)}: ${STATE_WORDS[state].toLowerCase()}`;
}

// ---------------------------------------------------------------------
// At rest.

function RestGrid({ values, country }: { values: Values; country: string | undefined }) {
  const cells = restCells(values, country);
  const filler = cells.length % 5 === 0 || cells[0]?.kind === 'empty' ? 0 : 5 - (cells.length % 5);
  return (
    <>
      {cells.map((cell) => {
        switch (cell.kind) {
          case 'method':
            return (
              <span
                key={cell.key}
                className={`pay-rest__cell ${cell.state === 'no' ? 'pay-rest__cell--no' : ''}`}
                title={cellLabel(cell.key, cell.state, country)}
              >
                <span className="pay-rest__logo">
                  <PaymentLogo method={cell.method} tagKey={cell.key} />
                </span>
                <span className="visually-hidden">{cellLabel(cell.key, cell.state, country)}</span>
              </span>
            );
          case 'unknown': {
            const names = cell.keys.map((k) => nameOfKey(k)).join(', ');
            return (
              <span key="unknown" className="pay-rest__cell pay-rest__cell--dots" title={names}>
                <span aria-hidden="true">···</span>
                <span className="visually-hidden">Also: {names}</span>
              </span>
            );
          }
          case 'nothing-else':
            return (
              <span key="nothing-else" className="pay-rest__cell pay-rest__cell--note">
                Nothing else
              </span>
            );
          case 'none':
            return (
              <span key="none" className="pay-rest__cell" title={NONE_KEY}>
                <span className="pay-logo pay-logo--mark">No payment</span>
              </span>
            );
          case 'empty':
            return (
              <span key="empty" className="pay-rest__cell pay-rest__cell--dots pay-rest__cell--wide">
                <span aria-hidden="true">···</span>
                <span className="visually-hidden">No payment methods known</span>
              </span>
            );
        }
        return null;
      })}
      {Array.from({ length: filler }, (_, i) => (
        <span key={`filler-${i}`} className="pay-rest__cell pay-rest__cell--filler" aria-hidden="true" />
      ))}
    </>
  );
}

export default function PaymentGroup(props: PaymentGroupProps) {
  const { rows, values, reviews, edited, changed, country, open, onOpen } = props;
  const pending = rows.map((r) => reviews.get(r.key)).filter((r): r is Review => r !== undefined);
  const label = pending.length
    ? REVIEW_LABELS[pending.every((r) => r === 'new') ? 'new' : 'differs']
    : edited
      ? 'Edited'
      : '';
  if (open && onOpen) return <PaymentEditor {...props} onClose={() => onOpen(false)} />;
  const editable = !!onOpen;
  return (
    <section className="card__group pay">
      <h3 className="card__group-title">
        Payment
        {label && <span className="visually-hidden"> {label}</span>}
      </h3>
      <div className="pay-rest__box">
        <div
          className={`pay-rest ${pending.length ? 'pay-rest--review' : ''}`}
          role={editable ? 'button' : 'group'}
          tabIndex={editable ? 0 : undefined}
          aria-label={editable ? 'Payment methods. Edit' : 'Payment methods'}
          data-pressable={editable ? '' : undefined}
          onClick={editable ? () => onOpen(true) : undefined}
          onKeyDown={
            editable
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpen(true);
                  }
                }
              : undefined
          }
        >
          <RestGrid values={values} country={country} />
        </div>
        {editable && changed && <ChangeDot />}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------
// The editor.

interface MenuState {
  key: string;
  // Where the menu goes, in the editor's coordinates.
  top: number;
  left: number;
  arrow: number;
}

interface Option {
  value: string | null;
  // The state's mark and words, or who says so.
  label: ReactNode;
  hint?: string;
  shortcut?: string;
}

const MENU_WIDTH = 240;
const LONG_PRESS_MS = 450;

function PaymentEditor({
  rows,
  values,
  reviews,
  country,
  fuel,
  feeRow,
  feeValue,
  sourceName,
  onDecide,
  onReview,
  onClose,
}: PaymentGroupProps & { onClose: () => void }) {
  const rowOf = (key: string) => rows.find((r) => r.key === key) ?? (key === feeRow.key ? feeRow : emptyRow(key));
  // The values as the editor opened, with `only` spelt out.
  const initial = useMemo(() => withoutOnly({ ...values, [feeRow.key]: feeValue }), [values, feeRow.key, feeValue]);
  // The mapper's changes since, by key.
  const [draft, setDraft] = useState<Record<string, string | null>>({});
  // Yellow cells that the mapper has settled in the editor.
  const [resolved, setResolved] = useState<ReadonlySet<string>>(new Set());
  // Kinds and keys added from search, in order.
  const [kinds, setKinds] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [menu, setMenu] = useState<MenuState | undefined>();
  const editorRef = useRef<HTMLDivElement>(null);
  const valueOf = (key: string): string | null => (key in draft ? (draft[key] ?? null) : (initial[key] ?? null));
  const set = (key: string, value: string | null) =>
    setDraft((d) => {
      const next = { ...d, [key]: value };
      if (value === (initial[key] ?? null)) delete next[key];
      return next;
    });

  // Present keys are fixed as the editor opens, plus those added since,
  // so that cells stay where they are as they change.
  const present = useMemo(
    () => [...Object.keys(initial).filter((k) => initial[k] !== null), ...added],
    [initial, added],
  );
  const shown = useMemo(() => sections({ country, fuel, present, kinds }), [country, fuel, present, kinds]);
  const pendingOf = (key: string) => (resolved.has(key) ? undefined : reviews.get(key));
  const toReview = rows.filter((r) => pendingOf(r.key)).length;
  const thatsAll = valueOf(OTHERS_KEY) === 'no';
  const noneValue = valueOf(NONE_KEY);

  const done = () => {
    for (const key of new Set([...Object.keys(initial), ...Object.keys(draft)])) {
      const before = key === feeRow.key ? feeValue : (values[key] ?? null);
      const value = valueOf(key);
      if (value !== before) onDecide(key, decide(rowOf(key), value));
    }
    for (const key of resolved) onReview(key);
    onClose();
  };
  const changed = Object.keys(draft).length > 0 || resolved.size > 0;

  // Esc cancels, unless a menu or the search list is open, which close
  // first; a tap outside cancels too, until the mapper has changed
  // something.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    const stopTaps = onTapOutside(
      document,
      () => editorRef.current,
      () => {
        if (!changed) onClose();
      },
    );
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stopTaps();
    };
  }, [changed, onClose]);

  // On a phone, Back cancels, as Cancel does.
  useCloseOnBack(true, onClose);

  useEffect(() => {
    editorRef.current?.scrollIntoView?.({ block: 'nearest' });
    editorRef.current?.querySelector<HTMLElement>('.pay-cell')?.focus({ preventScroll: true });
  }, []);

  const openMenu = (key: string, cell: HTMLElement) => {
    const editor = editorRef.current;
    if (!editor) return;
    const e = editor.getBoundingClientRect();
    const c = cell.getBoundingClientRect();
    const center = c.left + c.width / 2 - e.left;
    const left = Math.max(8, Math.min(e.width - MENU_WIDTH - 8, center - MENU_WIDTH / 2));
    setMenu({ key, top: c.bottom - e.top + 9, left, arrow: center - left - 6 });
  };

  const focusCell = (key: string) =>
    requestAnimationFrame(() =>
      editorRef.current?.querySelector<HTMLElement>(`.pay-cell[data-key="${CSS.escape(key)}"]`)?.focus(),
    );

  // Picking a value from the menu or a key settles a yellow cell.
  const pick = (key: string, value: string | null) => {
    set(key, value);
    if (reviews.get(key)) setResolved((r) => new Set(r).add(key));
  };

  const addFromSearch = (key: string, method: Method | undefined) => {
    if (method && !shown.some((s) => s.id === method.category)) setKinds((k) => [...k, method.category]);
    if (!present.includes(key)) setAdded((a) => [...a, key]);
    if (valueOf(key) === null) set(key, 'yes');
    focusCell(key);
  };

  const onGridKey = (e: KeyboardEvent<HTMLButtonElement>, key: string) => {
    const shortcut = { y: 'yes', n: 'no', Delete: null, Backspace: null } as Record<string, string | null>;
    if (e.key in shortcut && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      pick(key, shortcut[e.key] ?? null);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      openMenu(key, e.currentTarget);
      return;
    }
    // In a right-to-left layout, the grid runs from the right.
    const ahead = appDirection() === 'rtl' ? -1 : 1;
    const step = { ArrowLeft: [-ahead, 0], ArrowRight: [ahead, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const cells = [...(editorRef.current?.querySelectorAll<HTMLElement>('.pay-cell') ?? [])];
    const i = cells.indexOf(e.currentTarget);
    if (step[0]) {
      cells[i + step[0]!]?.focus();
      return;
    }
    // Up and down: the nearest cell in the next row that way.
    const from = e.currentTarget.getBoundingClientRect();
    const x = from.left + from.width / 2;
    let best: HTMLElement | undefined;
    let bestScore = Infinity;
    for (const cell of cells) {
      const r = cell.getBoundingClientRect();
      const dy = (r.top - from.top) * step[1]!;
      if (dy <= 1) continue;
      const score = dy * 1000 + Math.abs(r.left + r.width / 2 - x);
      if (score < bestScore) {
        bestScore = score;
        best = cell;
      }
    }
    best?.focus();
  };

  const cell = (c: Cell) => {
    const value = valueOf(c.key);
    const state = stateOf(value);
    const review = pendingOf(c.key);
    const source = review ? stateOf(sourceValue(rowOf(c.key)) ?? null) : undefined;
    const changedHere = c.key in draft;
    const implied = state === 'unknown' && thatsAll;
    const nolabel = c.method?.label === false || !hasLogo(c.method);
    return (
      <CellButton
        key={c.key}
        tagKey={c.key}
        className={[
          'pay-cell',
          `pay-cell--${state}`,
          review ? 'pay-cell--review' : '',
          changedHere ? 'pay-cell--changed' : '',
          implied ? 'pay-cell--implied' : '',
          nolabel ? 'pay-cell--nolabel' : '',
        ].join(' ')}
        title={`${cellLabel(c.key, state, country)} · ${c.key}${review ? ` · ${sourceName}: ${STATE_WORDS[source!].toLowerCase()}` : ''}`}
        onTap={() => (review ? undefined : set(c.key, valueOfState(nextState(state))))}
        onMenu={(el) => openMenu(c.key, el)}
        // A yellow cell opens its menu on a tap, to show both values.
        menuOnTap={!!review}
        onKeyDown={(e) => onGridKey(e, c.key)}
      >
        <span className="pay-cell__logo">
          <PaymentLogo method={c.method} tagKey={c.key} />
        </span>
        {!nolabel && <span className="pay-cell__name">{nameOfKey(c.key)}</span>}
        {review && (
          <span className="pay-cell__source" aria-hidden="true">
            {MARK[source!]}
          </span>
        )}
        <span className="visually-hidden">{cellLabel(c.key, state, country)}</span>
      </CellButton>
    );
  };

  const grid = (cells: readonly Cell[]) => {
    const filler = cells.length % 5 === 0 ? 0 : 5 - (cells.length % 5);
    return (
      <div className="pay-grid">
        {cells.map(cell)}
        {Array.from({ length: filler }, (_, i) => (
          <span key={`filler-${i}`} className="pay-cell pay-cell--filler" aria-hidden="true" />
        ))}
      </div>
    );
  };

  const menuRow = menu ? rowOf(menu.key) : undefined;
  const menuOptions = (): Option[] => {
    if (!menu || !menuRow) return [];
    const options: Option[] = [];
    if (reviews.get(menu.key)) {
      const osm = menuRow.osm ?? null;
      const source = sourceValue(menuRow) ?? null;
      options.push(
        { value: osm, label: <StateMark state={stateOf(osm)} />, hint: 'OpenStreetMap' },
        { value: source, label: <StateMark state={stateOf(source)} />, hint: sourceName },
      );
    }
    options.push(
      { value: 'yes', label: <StateMark state="yes" />, shortcut: 'Y' },
      { value: 'no', label: <StateMark state="no" />, shortcut: 'N' },
      { value: null, label: <StateMark state="unknown" />, shortcut: 'Del' },
    );
    return options;
  };

  return (
    <section className="card__group pay pay--open">
      <div
        ref={editorRef}
        className="pay-editor"
        role="group"
        aria-label="Edit payment methods"
      >
        <div className="pay-editor__head">
          <h3>Payment</h3>
          {toReview > 0 && <span className="pay-editor__review">{toReview} to review</span>}
        </div>
        {noneValue !== null && noneValue !== 'no' && (
          <div className="pay-editor__warn">
            <p>
              <code>payment:none</code> is deprecated. For a place where nothing costs anything, OpenStreetMap uses{' '}
              <code>fee=no</code>.
            </p>
            <div className="pay-editor__warn-actions">
              <button
                type="button"
                onClick={() => {
                  set(NONE_KEY, null);
                  set(feeRow.key, 'no');
                }}
              >
                Replace with fee=no
              </button>
              <button type="button" onClick={() => set(NONE_KEY, null)}>
                Just remove
              </button>
            </div>
          </div>
        )}
        {shown.map((section) => (
          <div key={section.id} className="pay-editor__section" data-kind={section.id}>
            <h4 className="pay-editor__kind">{kindName(section.id)}</h4>
            {grid(section.cells)}
          </div>
        ))}
        <PaymentSearch
          country={country}
          present={present}
          shown={shown}
          onAddKind={(id) => {
            setKinds((k) => [...k, id]);
            requestAnimationFrame(() =>
              editorRef.current?.querySelector(`[data-kind="${CSS.escape(id)}"]`)?.scrollIntoView?.({ block: 'nearest' }),
            );
          }}
          onAddKey={addFromSearch}
        />
        <label className="pay-editor__all">
          <input
            type="checkbox"
            checked={thatsAll}
            onChange={(e) => set(OTHERS_KEY, e.target.checked ? 'no' : initial[OTHERS_KEY] === 'no' ? null : (initial[OTHERS_KEY] ?? null))}
          />
          <span>
            <b>That’s all</b>
            <span>No other payment method is accepted</span>
          </span>
        </label>
        <div className="pay-editor__foot">
          <button type="button" className="pay-editor__cancel" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pay-editor__done" onClick={done}>
            Done
          </button>
        </div>
        {menu && (
          <CellMenu
            menu={menu}
            title={nameOfKey(menu.key, undefined, country)}
            tag={`${menu.key}=${valueOf(menu.key) ?? ''}`}
            current={valueOf(menu.key)}
            options={menuOptions()}
            onPick={(value) => {
              pick(menu.key, value);
              setMenu(undefined);
              focusCell(menu.key);
            }}
            onClose={() => {
              setMenu(undefined);
              focusCell(menu.key);
            }}
          />
        )}
      </div>
    </section>
  );
}

function StateMark({ state }: { state: State }) {
  return (
    <>
      <span className={`pay-menu__mark pay-menu__mark--${state}`} aria-hidden="true">
        {MARK[state]}
      </span>
      {STATE_WORDS[state]}
    </>
  );
}

// A cell: a tap cycles its state, a long press or right click opens its
// menu.
function CellButton({
  tagKey,
  className,
  title,
  onTap,
  onMenu,
  menuOnTap,
  onKeyDown,
  children,
}: {
  tagKey: string;
  className: string;
  title: string;
  onTap: () => void;
  onMenu: (cell: HTMLElement) => void;
  menuOnTap: boolean;
  onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  const timer = useRef<number | undefined>(undefined);
  const longPressed = useRef(false);
  const clear = () => {
    if (timer.current !== undefined) window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => clear, []);
  return (
    <button
      type="button"
      className={className}
      data-key={tagKey}
      title={title}
      onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
        if (e.button !== 0) return;
        longPressed.current = false;
        const el = e.currentTarget;
        clear();
        timer.current = window.setTimeout(() => {
          longPressed.current = true;
          onMenu(el);
        }, LONG_PRESS_MS);
      }}
      onPointerUp={clear}
      onPointerLeave={clear}
      onPointerCancel={clear}
      onContextMenu={(e) => {
        e.preventDefault();
        clear();
        if (!longPressed.current) onMenu(e.currentTarget);
      }}
      onClick={(e) => {
        if (longPressed.current) {
          longPressed.current = false;
          return;
        }
        if (menuOnTap) onMenu(e.currentTarget);
        else onTap();
      }}
      onKeyDown={onKeyDown}
    >
      {children}
    </button>
  );
}

function CellMenu({
  menu,
  title,
  tag,
  current,
  options,
  onPick,
  onClose,
}: {
  menu: MenuState;
  title: string;
  tag: string;
  current: string | null;
  options: Option[];
  onPick: (value: string | null) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const currentIndex = Math.max(
    0,
    options.findIndex((o) => o.shortcut && o.value === current),
  );
  useLayoutEffect(() => {
    ref.current?.querySelectorAll<HTMLElement>('.pay-menu__option')[currentIndex]?.focus({ preventScroll: true });
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [currentIndex]);
  useEffect(() => onTapOutside(document, () => ref.current, onClose), [onClose]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('.pay-menu__option') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      // Only the menu, not the editor.
      e.preventDefault();
      e.nativeEvent.stopImmediatePropagation();
      onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    } else if (e.key === 'y' || e.key === 'n' || e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onPick(e.key === 'y' ? 'yes' : e.key === 'n' ? 'no' : null);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      onClose();
    }
  };
  return (
    <div
      ref={ref}
      className="pay-menu"
      role="menu"
      aria-label={title}
      style={{ top: menu.top, left: menu.left, '--arrow': `${menu.arrow}px` } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      <div className="pay-menu__head">
        <b>{title}</b>
        <code>{tag}</code>
      </div>
      {options.map((option, i) => (
        <button
          key={i}
          type="button"
          role="menuitemradio"
          aria-checked={!!option.shortcut && option.value === current}
          className={`pay-menu__option ${option.hint ? 'pay-menu__option--source' : ''} ${
            option.shortcut && option.value === current ? 'pay-menu__option--current' : ''
          }`}
          onClick={() => onPick(option.value)}
        >
          {option.hint && <span className="pay-menu__who">{option.hint}</span>}
          <span className="pay-menu__label">{option.label}</span>
          {option.shortcut && <kbd>{option.shortcut}</kbd>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
// Search.

type Result =
  | { kind: 'kind'; id: string; examples: Method[] }
  | { kind: 'method'; method: Method; key: string }
  | { kind: 'raw'; key: string };

function PaymentSearch({
  country,
  present,
  shown,
  onAddKind,
  onAddKey,
}: {
  country: string | undefined;
  present: readonly string[];
  shown: ReturnType<typeof sections>;
  onAddKind: (id: string) => void;
  onAddKey: (key: string, method: Method | undefined) => void;
}) {
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const listId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo((): Result[] => {
    if (fold(query) === '') return hiddenKinds(shown, country).map((k) => ({ kind: 'kind', ...k }));
    const presentIds = new Set(present.map((k) => methodOfKey(k)?.id).filter((id): id is string => !!id));
    const keyFor = (m: Method) => present.find((k) => methodOfKey(k)?.id === m.id) ?? `payment:${m.id}`;
    const out: Result[] = searchMethods(query, country, presentIds).map((m) => ({ kind: 'method', method: m, key: keyFor(m) }));
    const raw = rawKey(query);
    if (raw) {
      const method = methodOfKey(raw);
      if (method && !out.some((r) => r.kind === 'method' && r.method.id === method.id)) {
        out.unshift({ kind: 'method', method, key: raw });
      } else if (!method) out.push({ kind: 'raw', key: raw });
    }
    return out;
  }, [query, shown, country, present]);
  const listOpen = focused && results.length > 0;

  useEffect(() => {
    if (!focused) return;
    return onTapOutside(document, () => boxRef.current, () => setFocused(false));
  }, [focused]);

  const choose = (r: Result) => {
    if (r.kind === 'kind') onAddKind(r.id);
    else onAddKey(r.key, r.kind === 'method' ? r.method : undefined);
    setQuery('');
    if (r.kind !== 'kind') setFocused(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setFocused(true);
      const n = results.length;
      if (n) setHighlight((h) => (h + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const r = results[highlight];
      if (r && listOpen) choose(r);
    } else if (e.key === 'Escape' && (listOpen || query)) {
      // Closes the list, not the editor.
      e.preventDefault();
      e.nativeEvent.stopImmediatePropagation();
      setQuery('');
      setFocused(false);
    }
  };

  return (
    <div ref={boxRef} className={`pay-search ${listOpen ? 'pay-search--open' : ''}`}>
      <div className="pay-search__box">
        <svg className="pay-search__lens" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.5 15.5 5 5" />
        </svg>
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder="Find a payment method"
          aria-label="Find a payment method"
          role="combobox"
          aria-expanded={listOpen}
          aria-controls={listId}
          aria-activedescendant={listOpen ? `${listId}-${highlight}` : undefined}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          onChange={(e) => {
            setQuery(e.target.value);
            setHighlight(0);
            setFocused(true);
          }}
          onFocus={() => {
            setFocused(true);
            // On a phone, the field goes to the top of the sheet, so that
            // the list has room above the keyboard.
            if (window.matchMedia?.('(max-width: 899px)').matches) {
              inputRef.current?.closest('.pay-search')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
            }
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {listOpen && (
        <ul className="pay-search__list" id={listId} role="listbox" aria-label="Payment methods">
          {results.map((r, i) => (
            <li
              key={r.kind === 'kind' ? `kind:${r.id}` : r.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === highlight}
              className={`pay-search__item ${i === highlight ? 'pay-search__item--hl' : ''}`}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => choose(r)}
              onPointerEnter={() => setHighlight(i)}
            >
              {r.kind === 'kind' ? (
                <>
                  <svg className="pay-search__icon pay-search__icon--kind" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 12V4h8l9 9-8 8z" />
                    <circle cx="7.5" cy="8" r="1.3" />
                  </svg>
                  <span className="pay-search__text">
                    <span>{kindName(r.id)}</span>
                    <span className="pay-search__sub">{r.examples.map((m) => nameIn(m.name)).join(', ')}</span>
                  </span>
                  <span className="pay-search__chevron" aria-hidden="true">
                    ›
                  </span>
                </>
              ) : r.kind === 'method' ? (
                <>
                  <span className="pay-search__icon">
                    <PaymentLogo method={r.method} tagKey={r.key} />
                  </span>
                  <span className="pay-search__text">
                    <span>{bilingualName(r.method.name, country)}</span>
                    <span className="pay-search__sub">
                      {kindName(r.method.category)} · <code>{r.key}</code>
                    </span>
                  </span>
                </>
              ) : (
                <>
                  <svg className="pay-search__icon pay-search__icon--kind" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span className="pay-search__text">
                    <span>
                      Add <code>{r.key}</code>
                    </span>
                    <span className="pay-search__sub">{kindName(OTHERS)}</span>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

