// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The search field in the app bar (osmdiffs-app#54): finds a brand,
// operator or network by its name or Q-ID, or a spider by its name, in
// the index of edits-by-key.zip, without asking Wikidata. On the edits
// map, a pick filters the map to that key's edits; on the matches map,
// it opens the key's statistics page. While a filter is on, the field is
// a chip with the key's name, and ✕ goes back to all edits.
//
// A brand or spider with no edits this week is listed too, greyed out
// after those with edits, and opens its statistics page (osmdiffs-app#67).
// Spiders whose places all led to no edit are in the index with 0 edits;
// the other spiders and Wikidata IDs come from spider-stats.parquet,
// which is loaded after the index, so its keys join the list later.
//
// The index is loaded when the field is first focused. "/" focuses the
// field from anywhere on the page.

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { toAllEdits, toKeyEdits, toSpider, toWikidata } from '../../components/linkTo.ts';
import { searchKeys, type ExtraKeys, type KeyHit, type KeyKind } from '../../lib/data/editsByKey.ts';
import type { MapKind } from '../../lib/route.ts';
import { getRoute, navigate } from '../../lib/useRoute.ts';
import type { KeyIndexState } from './useEditsByKey.ts';

const numberFormat = new Intl.NumberFormat();

const GROUPS: { kind: KeyKind; title: string }[] = [
  { kind: 'wikidata', title: 'Brands, operators and networks' },
  { kind: 'spider', title: 'Spiders' },
];

interface KeySearchProps {
  index: KeyIndexState;
  // Asks for the index, once the field is used.
  onWanted: () => void;
  map: MapKind;
  // The key the edits map is filtered to, if any.
  filter?: { kind: KeyKind; key: string; label: string } | undefined;
  // Every spider and Wikidata ID of spider-stats.parquet, once loaded.
  extra?: ExtraKeys | undefined;
}

// What a screen reader says for a row: its name, ID and edits.
function optionLabel(hit: KeyHit): string {
  const id = hit.kind === 'wikidata' && hit.label !== hit.key ? `, ${hit.key}` : '';
  const edits =
    hit.edits === 0
      ? 'no suggested edits this week'
      : `${numberFormat.format(hit.edits)} suggested ${hit.edits === 1 ? 'edit' : 'edits'}`;
  return `${hit.label}${id}, ${edits}`;
}

export default function KeySearch({ index, onWanted, map, filter, extra }: KeySearchProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const hits = useMemo(() => {
    if (index.status !== 'ready') return [];
    const found = searchKeys(index.index, query, 8, extra);
    return [...found.wikidata, ...found.spider];
  }, [index, query, extra]);

  // "/" focuses the field, unless one is typing elsewhere.
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      e.preventDefault();
      setEditing(true);
      // After the chip has turned into the field.
      requestAnimationFrame(() => input.current?.focus());
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const close = () => {
    setOpen(false);
    setEditing(false);
    setQuery('');
    input.current?.blur();
  };

  // A key without edits opens its statistics page, from either map.
  const pick = (hit: KeyHit) => {
    const to =
      map === 'edits' && hit.edits > 0
        ? toKeyEdits(hit.kind, hit.key)
        : hit.kind === 'spider'
          ? toSpider(hit.key)
          : toWikidata(hit.key);
    navigate(to());
    close();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setOpen(true);
        setActive((a) => Math.min(a + 1, hits.length - 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((a) => Math.max(a - 1, 0));
        break;
      case 'Enter': {
        const hit = hits[active];
        if (hit) {
          e.preventDefault();
          pick(hit);
        }
        break;
      }
      case 'Escape':
        // Closes the list, not the panel underneath.
        e.stopPropagation();
        close();
        break;
    }
  };

  if (filter && !editing) {
    return (
      <div className="key-search key-search--chip">
        <button
          type="button"
          className="key-search__chip"
          onClick={() => {
            onWanted();
            setEditing(true);
            requestAnimationFrame(() => input.current?.focus());
          }}
          title="Search for another brand or spider"
        >
          <span className="key-search__chip-label">{filter.label}</span>
          <span className="key-search__chip-kind">{filter.kind === 'spider' ? 'spider' : 'brand'}</span>
        </button>
        <button
          type="button"
          className="key-search__clear"
          aria-label="Show all edits"
          onClick={() => navigate(toAllEdits(getRoute()))}
        >
          ✕
        </button>
      </div>
    );
  }

  const showList = open && query.trim() !== '';
  let row = -1;
  return (
    <div className="key-search">
      <input
        ref={input}
        type="search"
        className="key-search__input"
        placeholder="Search brand, spider or Q-ID"
        aria-label="Search brand, spider or Q-ID"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && hits[active] ? `${listId}-${active}` : undefined}
        value={query}
        onFocus={() => {
          onWanted();
          setOpen(true);
        }}
        onBlur={() => {
          // After a click on a row has picked it.
          setTimeout(() => {
            setOpen(false);
            if (!input.current?.value) setEditing(false);
          }, 150);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {showList && (
        <div className="key-search__list" id={listId} role="listbox" aria-label="Results">
          {index.status === 'loading' && <p className="key-search__status">Loading names…</p>}
          {index.status === 'error' && <p className="key-search__status">Couldn’t load the names. Try again later.</p>}
          {index.status === 'ready' && hits.length === 0 && (
            <p className="key-search__status">
              {extra ? 'No brand or spider matches.' : 'No brand or spider with suggested edits matches.'}
            </p>
          )}
          {GROUPS.map(({ kind, title }) => {
            const group = hits.filter((h) => h.kind === kind);
            if (group.length === 0) return null;
            return (
              <div key={kind} role="group" aria-label={title}>
                <p className="key-search__group">{title}</p>
                {group.map((hit) => {
                  row++;
                  const i = row;
                  const none = hit.edits === 0;
                  return (
                    <div
                      key={hit.key}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={i === active}
                      aria-label={optionLabel(hit)}
                      title={none ? 'No suggested edits this week: opens its statistics' : undefined}
                      className={`key-search__option${i === active ? ' key-search__option--active' : ''}${none ? ' key-search__option--none' : ''}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(hit)}
                    >
                      <span className="key-search__label">{hit.label}</span>
                      {kind === 'wikidata' && hit.label !== hit.key && (
                        <span className="key-search__id">{hit.key}</span>
                      )}
                      <span className="key-search__count">{none ? 'no edits' : numberFormat.format(hit.edits)}</span>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
