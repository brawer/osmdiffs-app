// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The address on the contact card. At rest, it is one line, formatted as
// people in the country write it. A click opens the editor in its place:
// the formatted address, which follows what one types; the address as the
// company's website has it, where parts that the pipeline didn't
// understand are yellow, and one after the other asks what it is; and a
// form with the parts of an address that are usual in the country. A part
// that only follows from the place's location is grey, and needs no tag
// unless OpenStreetMap's addresses there usually have it. In a disputed
// area, the country says how many claims OpenStreetMap has, and a click
// shows them (AddressClaims.tsx).
//
// Nothing is decided until Done. That accepts all values that are in the
// form, also those that only the source has, as they are plain to see. A
// part where OpenStreetMap and the source disagree waits until someone
// picks a value or types one.
//
// Japanese addresses have readings over the prefecture and city, for
// people who can't read them, and for screen readers: hiragana for a
// reader of Japanese, and Latin letters too for others.

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { AddressLine } from '../../lib/data/details.ts';
import { useCloseOnBack } from '../../lib/closeOnBack.ts';
import { appLanguage } from '../../lib/language.ts';
import { t } from '../../lib/messages.ts';
import { onTapOutside } from '../../lib/press.ts';
import {
  addressRuns,
  fieldText,
  formRows,
  likelyParts,
  locatedPart,
  searchParts,
  tagText,
  unclearKey,
  unclearParts,
} from './addressForm.ts';
import AddressClaims from './AddressClaims.tsx';
import { formatAddress, layoutCountry, type AddressPlace, type Segment } from './addressLines.ts';
import { captionOf, LOCATION_KEYS, shownValue, type Review } from './cardLines.ts';
import { decide, emptyRow, fieldValue, isChanged, sourceValue, valueAfter, type Decisions, type LineDecision } from './plan.ts';
import type { SheetRow } from './sheetRows.ts';
import { concerns } from './tagDiff.ts';
import { lineNote } from './words.ts';

function Reading({ text, reading }: Segment) {
  if (!reading) return text;
  const { hira, latn } = reading;
  const furigana = (
    <ruby>
      {text}
      <rt lang="ja-Hira">{hira}</rt>
    </ruby>
  );
  if (!latn || appLanguage().split('-')[0] === 'ja') return furigana;
  return (
    <ruby className="addr__latn">
      {furigana}
      <rt lang="ja-Latn">{latn}</rt>
    </ruby>
  );
}

// An address as formatAddress() has it, a line each.
export function AddressText({ lines, lang }: { lines: readonly (readonly Segment[])[]; lang?: string | undefined }) {
  return lines.map((line, i) => (
    <span key={i} lang={lang}>
      {line.map((segment, j) => (
        <Reading key={j} {...segment} />
      ))}
    </span>
  ));
}

interface Option {
  value: string;
  who: string;
}

export interface AddressEditorProps {
  // The lines of the address's tags.
  rows: readonly SheetRow[];
  decisions: Decisions;
  // What the lines still ask, by key.
  reviews: ReadonlyMap<string, Review | undefined>;
  reviewed: ReadonlySet<string>;
  place: AddressPlace;
  addressLine: AddressLine | undefined;
  sourceName: string;
  warnedKeys: ReadonlySet<string>;
  // A new place's tags are all in the edit, so none has a note.
  create: boolean;
  onDecide: (key: string, decision: LineDecision | undefined) => void;
  onReview: (key: string, done?: boolean) => void;
  onClose: () => void;
}

export default function AddressEditor({
  rows,
  decisions,
  reviews,
  reviewed,
  place,
  addressLine,
  sourceName,
  warnedKeys,
  create,
  onDecide,
  onReview,
  onClose,
}: AddressEditorProps) {
  // What the mapper typed or picked, as the fields show it, by key.
  const [texts, setTexts] = useState<Readonly<Record<string, string>>>({});
  // The keys that a person added a field for.
  const [added, setAdded] = useState<readonly string[]>([]);
  const [active, setActive] = useState<string | undefined>();
  // Whether the list of all parts is open, to add one or to say what an
  // unclear part is.
  const [picking, setPicking] = useState<'add' | 'unclear' | undefined>();
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLLIElement>(null);

  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]);
  const rowOf = (key: string) => byKey.get(key) ?? emptyRow(key);
  // The tags as the editor opened, as the card shows them.
  const initial = (key: string): string | null => shownValue(rowOf(key), decisions[key], reviews.get(key));
  const [parts] = useState(() => unclearParts(addressLine, Object.fromEntries(rows.map((r) => [r.key, initial(r.key)]))));
  // Where each unclear part went: into a field, '' for left out, or
  // undefined as long as nobody has said.
  const [went, setWent] = useState<Readonly<Record<number, string | undefined>>>(() =>
    Object.fromEntries(parts.filter((p) => reviewed.has(unclearKey(p))).map((p) => [p.run, ''])),
  );
  const [askedRun, setAskedRun] = useState<number | undefined>();

  // What a field shows, and whether only the location says so.
  const located = (key: string) =>
    texts[key] === undefined && initial(key) === null && rowOf(key).osm === undefined && !decisions[key]
      ? locatedPart(key, place)
      : undefined;
  const written = (key: string) => {
    const value = initial(key);
    return texts[key] ?? (value === null ? '' : fieldText(key, value));
  };
  const shown = (key: string) => located(key)?.text ?? written(key);
  const pendingOf = (key: string) => (texts[key] === undefined ? reviews.get(key) : undefined);
  // The tag's value for what the field says, or null for no tag. What the
  // location says anyway is no edit, even if someone types it.
  const valueOf = (key: string): string | null => {
    const text = fieldValue(written(key));
    if (text === null) return null;
    const known = rowOf(key).osm === undefined ? locatedPart(key, place) : undefined;
    if (known && known.value === undefined && known.text === text) return null;
    return tagText(key, text);
  };
  const has = (key: string) => written(key) !== '' || (byKey.get(key)?.osm !== undefined && initial(key) !== null);

  const changed = Object.keys(texts).length > 0 || parts.some((p) => (went[p.run] === undefined) === reviewed.has(unclearKey(p)));

  const put = (key: string, text: string) => setTexts((all) => ({ ...all, [key]: text }));
  const pickOption = (key: string, value: string) => {
    put(key, fieldText(key, value));
    setActive(undefined);
  };
  const closeList = () => {
    setPicking(undefined);
    setQuery('');
  };
  const addField = (key: string) => setAdded((all) => (all.includes(key) ? all : [...all, key]));

  const left = parts.filter((p) => went[p.run] === undefined);
  const asked = left.find((p) => p.run === askedRun) ?? left[0];
  const answer = (key: string) => {
    if (!asked) return;
    if (key) {
      put(key, asked.text);
      addField(key);
    }
    setWent((all) => ({ ...all, [asked.run]: key }));
    setAskedRun(undefined);
    closeList();
  };
  // A click on an unclear part asks about it next; on a settled one, takes
  // it back out of its field.
  const ask = (run: number) => {
    const key = went[run];
    const part = parts.find((p) => p.run === run);
    if (key && texts[key] === part?.text) {
      setTexts((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key)));
    }
    setWent((all) => ({ ...all, [run]: undefined }));
    setAskedRun(run);
    closeList();
  };

  // The fields stay where they are while one types: they follow from the
  // tags as the editor opened and from the fields added since.
  const grid = useMemo(() => {
    const filled = (key: string) => initial(key) !== null || byKey.get(key)?.osm !== undefined;
    const form = formRows(layoutCountry(place), place.context, filled, (key) => locatedPart(key, place) !== undefined);
    const inForm = new Set(form.flatMap((row) => row.map(([key]) => key)));
    const others = [...rows.map((r) => r.key).filter(filled), ...added];
    return [...form, ...[...new Set(others)].filter((key) => !inForm.has(key)).map((key) => [[key, 1]] as const)];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fixed while the editor is open
  }, [added]);
  const fields = grid.flatMap((row) => row.map(([key]) => key));

  const done = () => {
    for (const key of new Set([...fields, ...Object.keys(texts)])) {
      const row = rowOf(key);
      const accepted = reviews.get(key) === 'new';
      if (texts[key] === undefined && !accepted) continue;
      const value = valueOf(key);
      if (value !== valueAfter(row, decisions[key])) onDecide(key, decide(row, value));
      onReview(key);
    }
    for (const part of parts) {
      const settled = went[part.run] !== undefined;
      if (settled !== reviewed.has(unclearKey(part))) onReview(unclearKey(part), settled);
    }
    onClose();
  };

  useCloseOnBack(true, onClose);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  // Esc closes the list of parts, or else the editor without changing
  // anything; so does a tap outside, until the mapper has changed
  // something.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      if (picking) closeList();
      else onClose();
    };
    const stopTaps = onTapOutside(
      document,
      () => ref.current,
      () => {
        if (!changed) onClose();
      },
    );
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stopTaps();
    };
  }, [picking, changed, onClose]);

  // The values to pick from under the field that has the focus.
  const optionsOf = (key: string): Option[] => {
    const row = rowOf(key);
    const pending = pendingOf(key);
    if (pending) {
      const source = pending === 'remove' ? '' : (sourceValue(row) ?? '');
      const who = LOCATION_KEYS.has(key) ? t('addresseditor.located') : t('addresseditor.website', { name: sourceName });
      const osm = { value: row.osm ?? '', who: 'OpenStreetMap' };
      return pending === 'remove' ? [osm, { value: source, who }] : [{ value: source, who }, osm];
    }
    const value = located(key)?.value;
    return value === undefined ? [] : [{ value, who: t('addresseditor.located.add') }];
  };
  const claims = place.context?.claims ?? [];
  const hasClaims = (key: string) => key === 'addr:country' && claims.length > 0;
  const noteOf = (key: string): string => {
    if (hasClaims(key)) return '';
    const place = located(key);
    if (place) return place.value === undefined ? t('addresseditor.located.known') : '';
    return create ? '' : lineNote(byKey.get(key)?.plan, key, concerns(warnedKeys, key));
  };

  const tags: Record<string, string> = {};
  for (const key of fields) {
    const value = located(key) ? null : valueOf(key);
    if (value !== null) tags[key] = value;
  }
  const emptied = new Set(fields.filter((key) => !located(key)));
  const formatted = formatAddress(tags, { ...place, known: emptied });
  const captionCountry = fields.includes('addr:state') && fields.includes('addr:province') ? undefined : place.country;
  const caption = (key: string) => captionOf(key, captionCountry) ?? key;

  const skip = (key: string) => (picking === 'unclear' ? has(key) : fields.includes(key));

  return (
    <li ref={ref} className="card__line--open addr" role="group" aria-label={t('addresseditor.edit')} tabIndex={-1}>
      <div className="addr__text">
        {formatted.lines.length > 0 ? <AddressText {...formatted} /> : <span className="card__none">{t('addresseditor.none')}</span>}
      </div>

      {addressLine && (
        <div className={`addr__source ${left.length > 0 ? 'addr__source--review' : ''}`}>
          <span className="addr__small">{t('addresseditor.source', { name: sourceName })}</span>
          <span className="addr__line" lang={formatted.lang}>
            {addressRuns(addressLine).map((run, i) => {
              if (!run.unparsed) return <Fragment key={i}>{run.text}</Fragment>;
              if (!parts.some((p) => p.run === i)) {
                return (
                  <mark key={i} className="card__unparsed">
                    {run.text}
                  </mark>
                );
              }
              const state = asked?.run === i ? 'asked' : went[i] === undefined ? 'open' : 'settled';
              return (
                <button key={i} type="button" className={`addr__unclear addr__unclear--${state}`} onClick={() => ask(i)}>
                  {run.text}
                </button>
              );
            })}
          </span>
          {asked && picking === undefined && (
            <>
              <span className="addr__question">
                <span>{t('addresseditor.unclear.question', { text: asked.text })}</span>
                {parts.length > 1 && (
                  <span className="addr__count">
                    {t('addresseditor.unclear.count', { number: String(parts.length - left.length + 1), total: String(parts.length) })}
                  </span>
                )}
              </span>
              <span className="addr__choices">
                {likelyParts(asked.text, has).map((key) => (
                  <button key={key} type="button" className="addr__pill" onClick={() => answer(key)}>
                    {caption(key)}
                  </button>
                ))}
                <button type="button" className="addr__pill" onClick={() => setPicking('unclear')}>
                  {t('addresseditor.unclear.other')}
                </button>
                <button type="button" className="addr__pill addr__pill--quiet" onClick={() => answer('')}>
                  {t('addresseditor.unclear.skip')}
                </button>
              </span>
            </>
          )}
        </div>
      )}

      {picking ? (
        <div className="addr__list">
          <label>
            {picking === 'unclear' && asked ? t('addresseditor.unclear.question', { text: asked.text }) : t('addresseditor.add')}
            <input
              type="text"
              autoFocus
              value={query}
              placeholder={t('addresseditor.search')}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {searchParts(query, skip).map((key) => (
            <button
              key={key}
              type="button"
              className="addr__part"
              onClick={() => {
                if (picking === 'unclear') return answer(key);
                addField(key);
                setActive(key);
                closeList();
              }}
            >
              <span>{caption(key)}</span>
              <span className="addr__small">{key}</span>
            </button>
          ))}
        </div>
      ) : (
        grid.map((row) => {
          const open = row.map(([key]) => key).find((key) => key === active);
          const options = open ? optionsOf(open) : [];
          const note = open ? noteOf(open) : '';
          return (
            <Fragment key={row[0]![0]}>
              <div className="addr__row" style={{ gridTemplateColumns: row.map(([, width]) => `minmax(0, ${width}fr)`).join(' ') }}>
                {row.map(([key]) => {
                  const pending = pendingOf(key);
                  // Whether the field changes OpenStreetMap's value, once
                  // the mapper has typed or picked something for it.
                  const edited =
                    texts[key] !== undefined ? valueOf(key) !== (rowOf(key).osm ?? null) : isChanged(rowOf(key), decisions[key]);
                  // The claims are no value that one could edit.
                  if (hasClaims(key) && located(key)) {
                    return (
                      <button
                        key={key}
                        type="button"
                        className="addr__field addr__field--claims"
                        aria-expanded={open === key}
                        onClick={() => setActive(open === key ? undefined : key)}
                      >
                        <span className="addr__label">{caption(key)}</span>
                        <span className="addr__claims-count">{shown(key)}</span>
                        <span className={`card__chevron ${open === key ? 'card__chevron--open' : ''}`} aria-hidden="true">
                          ›
                        </span>
                      </button>
                    );
                  }
                  return (
                    <label
                      key={key}
                      className={`addr__field ${pending ? 'addr__field--review' : ''} ${located(key) ? 'addr__field--located' : ''}`}
                      title={located(key) ? t('addresseditor.located') : undefined}
                    >
                      <span className="addr__label">
                        <span>{caption(key)}</span>
                        {edited && <span className="addr__dot" aria-hidden="true" />}
                      </span>
                      <input
                        type="text"
                        value={shown(key)}
                        autoFocus={added.includes(key) && key === active}
                        autoComplete="off"
                        autoCapitalize="off"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="done"
                        onFocus={() => setActive(key)}
                        onChange={(e) => put(key, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                          e.preventDefault();
                          if (pending) put(key, shown(key));
                          setActive(undefined);
                          e.currentTarget.blur();
                        }}
                      />
                    </label>
                  );
                })}
              </div>
              {open && hasClaims(open) && <AddressClaims claims={claims} ownTag={rowOf(open).osm} />}
              {open && (options.length > 0 || note) && (
                <div className="addr__options">
                  {options.map((option) => (
                    <button key={option.who} type="button" className="addr__option" onClick={() => pickOption(open, option.value)}>
                      <span className={option.value ? '' : 'card__none'}>
                        {option.value ? fieldText(open, option.value) : t('addresseditor.novalue')}
                      </span>
                      <span className="addr__small">{option.who}</span>
                    </button>
                  ))}
                  {note && <p className="addr__small">{note}</p>}
                </div>
              )}
            </Fragment>
          );
        })
      )}

      <div className="addr__foot">
        <button type="button" className="addr__more" onClick={() => (picking ? closeList() : setPicking('add'))}>
          {picking ? t('addresseditor.back') : `+ ${t('addresseditor.add')}`}
        </button>
        <button type="button" className="addr__cancel" onClick={onClose}>
          {t('addresseditor.cancel')}
        </button>
        <button type="button" className="addr__done" onClick={done}>
          {t('addresseditor.done')}
        </button>
      </div>
    </li>
  );
}
