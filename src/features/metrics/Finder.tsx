// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The dashboard's search field: finds a place, class, spider or brand,
// depending on the tab.

import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import type { Directory, MetricsIndex } from '../../lib/data/metricsHistory.ts';
import type { MetricsDimension } from '../../lib/route.ts';
import { getRoute, navigate } from '../../lib/useRoute.ts';
import { formatCount } from './format.ts';
import { t, type MetricsMessageId } from './messages.ts';
import { findClasses, findKeys, findPlaces, type Hit } from './model.ts';

const LIMIT = 14;

const LABELS: Record<MetricsDimension, MetricsMessageId> = {
  places: 'find.places',
  classes: 'find.classes',
  spiders: 'find.spiders',
  brands: 'find.brands',
};

interface FinderProps {
  by: MetricsDimension;
  index: MetricsIndex;
  // On the tabs of spiders and brands, once loaded.
  directory: Directory | undefined;
}

export default function Finder({ by, index, directory }: FinderProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const loading = (by === 'spiders' || by === 'brands') && !directory;

  const hits = useMemo((): Hit[] => {
    if (!open || (query.trim() === '' && by !== 'places' && by !== 'classes')) return [];
    if (by === 'places') return findPlaces(index, query, LIMIT);
    if (by === 'classes') return findClasses(index, query);
    return directory ? findKeys(by, directory, index.releases.at(-1)!.date, query, LIMIT) : [];
  }, [by, index, directory, query, open]);

  const showList = open && (hits.length > 0 || query.trim() !== '');

  const pick = (hit: Hit) => {
    setQuery('');
    setOpen(false);
    navigate(hit.to(getRoute()));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const hit = hits[active];
    if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, hits.length - 1));
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
    else if (e.key === 'Enter' && hit) pick(hit);
    else if (e.key === 'Escape' && showList) {
      // Closes the list, not the page.
      e.stopPropagation();
      setQuery('');
      setOpen(false);
      return;
    } else return;
    e.preventDefault();
  };

  return (
    <div className="finder">
      <input
        type="search"
        placeholder={t(LABELS[by])}
        aria-label={t(LABELS[by])}
        role="combobox"
        aria-expanded={showList}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={showList && hits[active] ? `${id}-${active}` : undefined}
        value={query}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {showList && (
        <div className="finder__list" id={id} role="listbox" aria-label={t(LABELS[by])}>
          {hits.length === 0 && <p>{t(loading ? 'page.loading' : 'find.nothing')}</p>}
          {hits.map((hit, i) => (
            <div
              key={hit.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`finder__option${hit.indent ? ' finder__option--nested' : ''}`}
              // Keeps the focus in the field until the click picks it.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(hit)}
            >
              <span className="finder__name">{hit.name}</span>
              {hit.detail && <span className="finder__detail">{hit.detail}</span>}
              <span className="finder__count">{formatCount(hit.rows)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
