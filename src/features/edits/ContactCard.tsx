// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A place's tags as a contact card, as in an address book, so that
// people who don't know OpenStreetMap's tags can review an edit. The
// lines come in groups (cardLines.ts), each with a dimmed icon and, where
// the icon doesn't say it, a few words; one value per line, in a large
// size. A web address is plain text, so that a click on it opens the
// line rather than the page. A line where OpenStreetMap and the source
// disagree, or where only the source has a value, or where the edit
// would remove a tag, has a yellow outline until a person settles it. A
// half-dot on its outer edge marks a line whose value isn't what
// OpenStreetMap has now, whether added, changed or removed, much as
// macOS marks a document with unsaved changes; the reason in words is
// only in the tooltip and for screen readers. For a new place, every tag is new
// and waits for review, so that mappers confirm each one rather than
// accept the edit blindly, and none has a dot, since all would; a card
// that can't be edited, such as AllThePlaces' tags of a place without an
// edit, marks none.
//
// Clicking a line opens it in place: a field with its value, and under
// it a menu with OpenStreetMap's value and the source's. Picking one, or
// Enter in the field, settles the line; Esc or a tap outside leaves it
// as it was. The address is one line, formatted, which is yellow also if
// the pipeline didn't understand a part of the source's address; clicking
// it opens an editor of its own (AddressEditor.tsx), or, on a card that
// can't be edited, shows its parts and the source's address.
//
// On a phone, the open line leaves the panel and docks to the bottom of
// the screen, just above the on-screen keyboard, with Cancel and Done,
// and Back cancels too; the panel hides until it closes, so the map
// stays in view above it.
//
// Payment methods are a grid of logos, with an editor of their own
// (payments/PaymentGroup.tsx).
//
// What the mapper decides goes into the place's plan (plan.ts), which
// the footer's editor links and Copy read.

import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { AddressLine } from '../../lib/data/details.ts';
import type { AddressContext } from '../../lib/data/editsTiles.ts';
import { useCloseOnBack } from '../../lib/closeOnBack.ts';
import { t } from '../../lib/messages.ts';
import { onTapOutside } from '../../lib/press.ts';
import {
  captionOf,
  cardGroups,
  GROUP_TITLES,
  iconOf,
  isAddressKey,
  LOCATION_KEYS,
  meaningOf,
  pendingReview,
  REVIEW_LABELS,
  shownValue,
  type CardGroup,
  type Icon,
  type Review,
} from './cardLines.ts';
import AddressEditor, { AddressText } from './AddressEditor.tsx';
import { addressRuns, unclearKey, unclearParts } from './addressForm.ts';
import { formatAddress } from './addressLines.ts';
import ChangeDot from './ChangeDot.tsx';
import { classAccent } from './classes.ts';
import PaymentGroup from './payments/PaymentGroup.tsx';
import { countryOf, isFuelStation, isPaymentKey } from './payments/paymentModel.ts';
import { decide, emptyRow, fieldValue, sourceValue, valueAfter, type Decisions, type LineDecision } from './plan.ts';
import type { SheetRow } from './sheetRows.ts';
import type { SocialNetwork } from './socialNetworks.ts';
import { SourceHeadCell, type Mark, type SourceHead } from './SourceLabel.tsx';
import { TagValue, type LabelOf } from './TagDiff.tsx';
import { concerns } from './tagDiff.ts';
import { lineNote } from './words.ts';

const PATHS: Readonly<Record<Icon, ReactNode>> = {
  tag: (
    <>
      <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" />
      <circle cx="8" cy="8" r="1.5" />
    </>
  ),
  pin: (
    <>
      <path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
    </>
  ),
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  fax: (
    <>
      <path d="M7 9V3h10v6M7 17H4v-8h16v8h-3" />
      <path d="M7 14h10v7H7z" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
};

function LineIcon({ icon }: { icon: Icon | SocialNetwork | undefined }) {
  if (typeof icon === 'object') {
    return (
      <svg className="card__icon card__icon--logo" viewBox="0 0 24 24" aria-hidden="true">
        <path d={icon.path} />
      </svg>
    );
  }
  return (
    <svg className="card__icon" viewBox="0 0 24 24" aria-hidden="true">
      {icon && PATHS[icon]}
    </svg>
  );
}

// A click on a line opens it, unless it was on a link or button in it.
function lineClick(onOpen: (() => void) | undefined) {
  if (!onOpen) return undefined;
  return (e: MouseEvent) => {
    if ((e.target as Element).closest('a, button')) return;
    onOpen();
  };
}

// The line's control at its end: a pencil that shows on hover. Why the
// line waits for review, or that it was edited, is in its tooltip.
function LineButton({
  review,
  label = review ? REVIEW_LABELS[review] : undefined,
  count,
  warned,
  edited,
  name,
  onOpen,
}: {
  review: Review | undefined;
  // What to say of a line that waits for review.
  label?: string | undefined;
  // How much of the line waits for review, to show if there is any.
  count?: string | undefined;
  warned: boolean;
  edited: boolean;
  name: string;
  onOpen: (() => void) | undefined;
}) {
  const badge = review ? label : edited ? 'Edited' : '';
  if (!onOpen) return badge ? <span className="visually-hidden">{badge}</span> : null;
  return (
    <button
      type="button"
      className={`card__badge ${review ? 'card__badge--review' : ''}`}
      title={`${badge ? `${badge}. ` : ''}Edit ${name}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      {warned && <span aria-hidden="true">⚠ </span>}
      {count}
      {!count && (
        <span className="card__pencil" aria-hidden="true">
          {' '}
          ✎
        </span>
      )}
      <span className="visually-hidden">
        {badge && !count && `${badge}. `}Edit {name}
      </span>
    </button>
  );
}

// What a value stands for, beside it: "LI Liechtenstein".
function Meaning({ of, value }: { of: string; value: string | null }) {
  const meaning = meaningOf(of, value);
  return meaning === undefined ? null : (
    <>
      {' '}
      <bdi className="card__meaning">{meaning}</bdi>
    </>
  );
}

interface Option {
  // Who says so: OpenStreetMap, the source, or both.
  who: string;
  value: string | null;
}

// The values to offer for a line: OpenStreetMap's and the source's, as
// one when they agree.
// For a new place: the source's value, or none.
function optionsOf(row: SheetRow, sourceName: string | undefined, create: boolean): Option[] {
  if (create) {
    return [
      { who: sourceName ?? 'AllThePlaces', value: sourceValue(row) ?? null },
      { who: 'Leave out', value: null },
    ];
  }
  const osm = row.osm ?? null;
  const options: Option[] = [{ who: 'OpenStreetMap', value: osm }];
  // The country and state aren't the source's, but the ones that the
  // pipeline found for the place's position (withLocation() in
  // sheetRows.ts).
  if (LOCATION_KEYS.has(row.key)) {
    const found = sourceValue(row);
    if (found !== undefined && found !== osm) options.push({ who: 'Based on location', value: found });
    return options;
  }
  if (row.agreement !== 'none') {
    const source = sourceValue(row) ?? null;
    const who = sourceName ?? 'AllThePlaces';
    if (source === osm) options[0] = { who: `OpenStreetMap · ${who}`, value: osm };
    else options.push({ who, value: source });
  }
  return options;
}

// An open line: a field, and under it the values to pick from.
function OpenLine({
  row,
  decision,
  icon,
  caption,
  sourceName,
  create,
  note,
  onPick,
  onCancel,
}: {
  row: SheetRow;
  decision: LineDecision | undefined;
  icon: Icon | SocialNetwork | undefined;
  caption: string | undefined;
  sourceName: string | undefined;
  create: boolean;
  note: string;
  onPick: (value: string | null) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(() => valueAfter(row, decision) ?? '');
  const [touched, setTouched] = useState(false);
  const lineRef = useRef<HTMLLIElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const current = fieldValue(text);
  const options = optionsOf(row, sourceName, create);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [text]);

  useEffect(() => {
    const field = fieldRef.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
    lineRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  // On a phone, Back closes the docked line, as Cancel does.
  useCloseOnBack(true, onCancel);

  // Esc closes the line rather than the panel; so does a tap outside,
  // until the mapper has typed.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onCancel();
    };
    const stopTaps = onTapOutside(
      document,
      () => lineRef.current,
      () => {
        if (!touched) onCancel();
      },
    );
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stopTaps();
    };
  }, [touched, onCancel]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onPick(current);
    }
  };

  return (
    <li ref={lineRef} className="card__line card__line--open" role="group" aria-label={`Edit ${row.key}`}>
      <LineIcon icon={icon} />
      <div className="card__edit">
        {caption && <span className="card__caption">{caption}</span>}
        <textarea
          ref={fieldRef}
          className="card__field"
          rows={1}
          value={text}
          placeholder="No value"
          aria-label={`Value of ${row.key}`}
          enterKeyHint="done"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => {
            setText(e.target.value);
            setTouched(true);
          }}
          onKeyDown={onKeyDown}
        />
        {note && <p className="card__note">{note}</p>}
        <div className="card__menu" role="listbox" aria-label={`Values for ${row.key}`}>
          {options.map((option) => (
            <button
              key={option.who}
              type="button"
              role="option"
              aria-selected={current === option.value}
              className={`card__option ${current === option.value ? 'card__option--current' : ''}`}
              onClick={() => onPick(option.value)}
            >
              <span className="card__option-who">{option.who}</span>
              <span className={`card__option-value ${option.value === null ? 'card__none' : ''}`}>
                {option.value ?? 'No value'}
                <Meaning of={row.key} value={option.value} />
              </span>
            </button>
          ))}
          <div className="card__menu-foot">
            <span>Enter keeps what you typed · Esc cancels</span>
          </div>
        </div>
        <div className="card__bar-buttons">
          <button type="button" className="card__bar-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="card__bar-button card__bar-button--done" onClick={() => onPick(current)}>
            Done
          </button>
        </div>
      </div>
    </li>
  );
}

interface LineProps {
  row: SheetRow;
  decision: LineDecision | undefined;
  review: Review | undefined;
  icon: Icon | SocialNetwork | undefined;
  caption: string | undefined;
  warned: boolean;
  labelOf: LabelOf;
  // Whether the line is a tag of a new place, which is edited only once
  // the mapper changes it.
  create: boolean;
  // Whether to mark a value that isn't OpenStreetMap's.
  markChange: boolean;
  onOpen: (() => void) | undefined;
}

function Line({ row, decision, review, icon, caption, warned, labelOf, create, markChange, onOpen }: LineProps) {
  // A new place's tag shows the source's value, as a new one does.
  const value = shownValue(row, decision, create ? 'new' : review);
  const edited = create ? decision !== undefined : valueAfter(row, decision) !== (row.osm ?? null);
  return (
    <li
      className={`card__line ${review ? 'card__line--review' : ''}`}
      onClick={lineClick(onOpen)}
      data-pressable={onOpen ? '' : undefined}
    >
      {markChange && value !== (row.osm ?? null) && <ChangeDot />}
      <LineIcon icon={icon} />
      <div className="card__value">
        {caption && <span className="card__caption">{caption}</span>}
        {value === null ? (
          <span className="card__none">{row.osm !== undefined ? <s>{row.osm}</s> : 'No value'}</span>
        ) : (
          <span>
            {/^https?:\/\//.test(value) ? value : <TagValue value={value} labelOf={labelOf} />}
            <Meaning of={row.key} value={value} />
          </span>
        )}
      </div>
      <LineButton review={review} warned={warned} edited={edited} name={row.key} onOpen={onOpen} />
    </li>
  );
}

// The address as the source has it, in one line, with a dotted underline
// where the pipeline didn't understand it. Only to read.
function SourceAddress({ line }: { line: AddressLine }) {
  const runs = addressRuns(line);
  return (
    <li className="card__line">
      <LineIcon icon={undefined} />
      <div className="card__value">
        <span className="card__caption">
          {runs.some((r) => r.unparsed) ? 'As AllThePlaces has it, unclear parts underlined' : 'As AllThePlaces has it'}
        </span>
        <span>
          {runs.map((run, i) =>
            run.unparsed ? (
              <mark key={i} className="card__unparsed">
                {run.text}
              </mark>
            ) : (
              run.text
            ),
          )}
        </span>
      </div>
    </li>
  );
}

export interface ContactCardProps {
  rows: readonly SheetRow[];
  decisions: Decisions;
  mark: Mark;
  // The head of the OpenStreetMap side; none for a new place.
  osmHead: SourceHead | undefined;
  atpHead: SourceHead | undefined;
  labelOf: LabelOf;
  warnedKeys: ReadonlySet<string>;
  // The lines the mapper has settled; see SheetDraft.
  reviewed?: ReadonlySet<string> | undefined;
  open?: string | undefined;
  onOpen?: ((key: string | undefined) => void) | undefined;
  onDecide?: ((key: string, decision: LineDecision | undefined) => void) | undefined;
  onReview?: ((key: string, done?: boolean) => void) | undefined;
  // A new place: every line is a tag it gets, and all are shown.
  create?: boolean | undefined;
  // The one-line address that the source gave, if any.
  addressLine?: AddressLine | undefined;
  // The country the place is in, for how addresses are written and what a
  // state is called there, and for its payment methods if its tags don't
  // say.
  country?: string | undefined;
  // What the formatted address takes from the place's location where its
  // tags lack it.
  addressContext?: AddressContext | undefined;
}

const NO_KEYS: ReadonlySet<string> = new Set();

// The value of `open` while the address's editor is open.
export const ADDRESS_OPEN = 'addr:*';

// The value of `open` while the Payment group's editor is open.
export const PAYMENT_OPEN = 'payment:*';

// The kinds of place where people pay, whose card offers a Payment
// group even before it has any payment tags.
const PAYABLE = new Set(['shopping', 'services', 'food', 'lodging', 'health', 'leisure']);

export default function ContactCard({
  rows,
  decisions,
  mark,
  osmHead,
  atpHead,
  labelOf,
  warnedKeys,
  reviewed = NO_KEYS,
  open,
  onOpen,
  onDecide,
  onReview,
  create = false,
  addressLine,
  country,
  addressContext,
}: ContactCardProps) {
  const [addressOpen, setAddressOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const editable = !!onOpen && !!onDecide;
  const closeLine = useCallback(() => onOpen?.(undefined), [onOpen]);
  const focus = editable && open !== undefined && (open === PAYMENT_OPEN || open === ADDRESS_OPEN || rows.some((r) => r.key === open));
  // Without a way to settle them, lines ask for nothing.
  const reviews = new Map(rows.map((r) => [r.key, editable ? pendingReview(r, decisions, reviewed) : undefined]));
  // A tag that the mapper has added to the address has no line of its own.
  const lineKeys = new Set(rows.map((r) => r.key));
  const addressRows = [
    ...rows.filter((r) => isAddressKey(r.key)),
    ...Object.keys(decisions).filter((k) => isAddressKey(k) && !lineKeys.has(k)).sort().map(emptyRow),
  ];
  const addressTags: Record<string, string> = {};
  for (const row of addressRows) {
    const value = shownValue(row, decisions[row.key], create ? 'new' : reviews.get(row.key));
    if (value !== null) addressTags[row.key] = value;
  }
  const unclear = editable ? unclearParts(addressLine, addressTags).filter((p) => !reviewed.has(unclearKey(p))) : [];
  const toReview = [...reviews.values()].filter(Boolean).length + unclear.length;
  const sourceName = atpHead?.name;
  // With both keys, their lines are told apart by the keys' own names.
  const captionCountry = ['addr:state', 'addr:province'].every((key) => rows.some((r) => r.key === key)) ? undefined : country;

  const line = (row: SheetRow, icon: Icon | SocialNetwork | undefined, caption: string | undefined) => {
    const decision = decisions[row.key];
    // Also on a line the edit leaves alone: a warning may say why it does.
    const warned = concerns(warnedKeys, row.key);
    if (focus && row.key === open) {
      return (
        <OpenLine
          key={row.key}
          row={row}
          decision={decision}
          icon={icon}
          caption={caption}
          sourceName={sourceName}
          create={create}
          note={create ? '' : lineNote(row.plan, row.key, warned)}
          onPick={(value) => {
            onDecide!(row.key, decide(row, value));
            onReview?.(row.key);
            onOpen!(undefined);
          }}
          onCancel={() => onOpen!(undefined)}
        />
      );
    }
    return (
      <Line
        key={row.key}
        row={row}
        decision={decision}
        review={reviews.get(row.key)}
        icon={icon}
        caption={caption}
        warned={warned}
        labelOf={labelOf}
        create={create}
        markChange={editable && !create}
        onOpen={editable && !focus ? () => onOpen!(row.key) : undefined}
      />
    );
  };

  // The address, formatted; open, its editor, or if it can't be edited, its
  // parts.
  const address = () => {
    const place = { country, context: addressContext };
    if (focus && (open === ADDRESS_OPEN || isAddressKey(open!))) {
      return (
        <AddressEditor
          key="addr"
          rows={addressRows}
          decisions={decisions}
          reviews={reviews}
          reviewed={reviewed}
          place={place}
          addressLine={addressLine}
          sourceName={sourceName ?? 'AllThePlaces'}
          warnedKeys={warnedKeys}
          create={create}
          onDecide={onDecide!}
          onReview={(key, done) => onReview?.(key, done)}
          onClose={closeLine}
        />
      );
    }
    const formatted = formatAddress(addressTags, { ...place, known: new Set(addressRows.map((r) => r.key)) });
    const pending = addressRows.filter((r) => reviews.get(r.key)).length + unclear.length;
    const warned = addressRows.some((r) => concerns(warnedKeys, r.key));
    const edited = addressRows.some((r) =>
      create ? decisions[r.key] !== undefined : valueAfter(r, decisions[r.key]) !== (r.osm ?? null),
    );
    const changed = editable && !create && addressRows.some((r) => (addressTags[r.key] ?? null) !== (r.osm ?? null));
    const expanded = !editable && addressOpen;
    const toggle = editable ? (focus ? undefined : () => onOpen!(ADDRESS_OPEN)) : () => setAddressOpen((o) => !o);
    return (
      <li key="addr" className="card__address">
        <div className={`card__line ${pending ? 'card__line--review' : ''}`} onClick={lineClick(toggle)} data-pressable={toggle ? '' : undefined}>
          {changed && <ChangeDot />}
          <LineIcon icon="pin" />
          <div className="card__value">
            {formatted.lines.length > 0 ? (
              <AddressText {...formatted} />
            ) : (
              <span className={addressLine ? '' : 'card__none'}>{addressLine?.text ?? t('addresseditor.none')}</span>
            )}
          </div>
          {editable ? (
            <LineButton
              review={pending ? 'new' : undefined}
              label={pending === 1 ? '1 to review' : `${pending} to review`}
              count={pending > 1 ? `${pending} to review` : undefined}
              warned={warned}
              edited={edited}
              name="address"
              onOpen={toggle}
            />
          ) : (
            <button type="button" className="card__badge" aria-expanded={expanded} onClick={toggle}>
              {warned && !expanded && <span aria-hidden="true">⚠ </span>}
              <span className={`card__chevron ${expanded ? 'card__chevron--open' : ''}`} aria-hidden="true">
                ›
              </span>
              <span className="visually-hidden">{expanded ? 'Hide the address’s parts' : 'Show the address’s parts'}</span>
            </button>
          )}
        </div>
        {expanded && (
          <ul className="card__parts">
            {addressRows.map((row) => line(row, undefined, captionOf(row.key, captionCountry)))}
            {addressLine && <SourceAddress line={addressLine} />}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className={`card ${focus ? 'card--focus' : ''}`} style={classAccent(mark.class) as CSSProperties}>
      <div className="card__summary">
        <span className={`card__count ${toReview ? 'card__count--review' : ''}`}>
          {create && !editable
            ? `${rows.length} ${rows.length === 1 ? 'tag' : 'tags'}`
            : toReview === 0
              ? 'Nothing to review'
              : `${toReview} to review`}
        </span>
        <span className="card__heads">
          {osmHead && (
            <span className="card__head">
              <SourceHeadCell mark={mark} atp={false} head={osmHead} />
            </span>
          )}
          {atpHead && (
            <span className="card__head">
              <SourceHeadCell mark={mark} atp head={atpHead} />
            </span>
          )}
        </span>
      </div>
      {withPayment(withAddress(cardGroups(rows), !!addressLine), rows, decisions, editable && !create && PAYABLE.has(mark.class)).map((group) => {
        if (group.id === 'payment') {
          const values: Record<string, string | null> = {};
          for (const row of group.rows) {
            values[row.key] = create ? shownValue(row, decisions[row.key], 'new') : valueAfter(row, decisions[row.key]);
          }
          const tags = [
            Object.fromEntries(rows.map((r) => [r.key, r.osm])),
            Object.fromEntries(rows.map((r) => [r.key, r.atp])),
          ];
          const feeRow = rows.find((r) => r.key === 'fee') ?? emptyRow('fee');
          return (
            <PaymentGroup
              key="payment"
              rows={group.rows}
              values={values}
              reviews={reviews}
              edited={group.rows.some((r) => decisions[r.key])}
              changed={!create && group.rows.some((r) => shownValue(r, decisions[r.key], reviews.get(r.key)) !== (r.osm ?? null))}
              country={countryOf(tags) ?? country}
              fuel={isFuelStation(tags)}
              feeRow={feeRow}
              feeValue={valueAfter(feeRow, decisions.fee)}
              sourceName={sourceName ?? 'AllThePlaces'}
              open={open === PAYMENT_OPEN}
              onOpen={editable && (!focus || open === PAYMENT_OPEN) ? (o) => onOpen!(o ? PAYMENT_OPEN : undefined) : undefined}
              onDecide={(key, decision) => onDecide?.(key, decision)}
              onReview={(key) => onReview?.(key)}
            />
          );
        }
        let shown = group.rows;
        let hidden = 0;
        if (group.id === 'other' && !moreOpen && !create) {
          // A settled change stays in view, with its dot.
          shown = group.rows.filter(
            (r) => reviews.get(r.key) || r.key === open || decisions[r.key] || (editable && valueAfter(r, undefined) !== (r.osm ?? null)),
          );
          hidden = group.rows.length - shown.length;
        }
        const hasAddress = group.id === 'address' && (addressRows.length > 0 || !!addressLine);
        return (
          <section key={group.id} className="card__group">
            <h3 className="card__group-title">{GROUP_TITLES[group.id]}</h3>
            {(shown.length > 0 || group.id === 'address') && (
              <ul className="card__box">
                {hasAddress && address()}
                {shown
                  .filter((r) => !isAddressKey(r.key))
                  .map((row) => line(row, iconOf(row.key), group.id === 'other' ? row.key : captionOf(row.key, captionCountry)))}
              </ul>
            )}
            {group.id === 'other' && (hidden > 0 || moreOpen) && (
              <button type="button" className="card__more" onClick={() => setMoreOpen((o) => !o)}>
                {moreOpen ? 'Show fewer tags' : `Show ${hidden} more ${hidden === 1 ? 'tag' : 'tags'}`}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

// The card's groups with an Address group, even if no tag is in it, when
// `always`.
function withAddress(groups: CardGroup[], always: boolean): CardGroup[] {
  if (!always || groups.some((g) => g.id === 'address')) return groups;
  const at = groups[0]?.id === 'name' ? 1 : 0;
  return [...groups.slice(0, at), { id: 'address', rows: [] }, ...groups.slice(at)];
}

// The card's groups with the Payment group, which also holds the payment
// keys that the mapper has added, and which, when `always`, shows even
// before the place has any payment tags.
function withPayment(
  groups: CardGroup[],
  rows: readonly SheetRow[],
  decisions: Decisions,
  always: boolean,
): CardGroup[] {
  const lines = new Set(rows.map((r) => r.key));
  const added = Object.keys(decisions)
    .filter((key) => isPaymentKey(key) && !lines.has(key))
    .sort()
    .map(emptyRow);
  const payment = groups.find((g) => g.id === 'payment');
  if (!payment && added.length === 0 && !always) return groups;
  const group: CardGroup = { id: 'payment', rows: [...(payment?.rows ?? []), ...added] };
  const rest = groups.filter((g) => g.id !== 'payment');
  const at = rest.findIndex((g) => g.id === 'other');
  return at < 0 ? [...rest, group] : [...rest.slice(0, at), group, ...rest.slice(at)];
}
