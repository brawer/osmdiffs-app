// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The metrics dashboard (/metrics, osmdiffs-app#201): how much of
// AllThePlaces is in OpenStreetMap, and what became of the rest, in every
// release so far. It fills the page below the app bar, and loads apart
// from the rest of the app, with its own messages.

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from '../../components/Link.tsx';
import { toMetrics, toView } from '../../components/linkTo.ts';
import { sumCounts, type Counts, type Directory, type MetricsIndex, type Slice } from '../../lib/data/metricsHistory.ts';
import type { MetricsDimension, MetricsView } from '../../lib/route.ts';
import { getRoute, navigate } from '../../lib/useRoute.ts';
import { classToken } from '../edits/classes.ts';
import { classKey } from '../../lib/data/editsTiles.ts';
import Charts from './Charts.tsx';
import Finder from './Finder.tsx';
import { formatCount, formatDay, formatPoints, formatShare } from './format.ts';
import { t, type MetricsMessageId } from './messages.ts';
import MetricsTable from './MetricsTable.tsx';
import {
  change,
  className,
  classRows,
  countryRows,
  DEFAULT_SETTINGS,
  directoryRows,
  filterSlices,
  groupSlices,
  keyName,
  last,
  latestRows,
  otherRows,
  placeName,
  regionOf,
  regionRows,
  sharesOf,
  TREND_RELEASES,
  type Filter,
  type Row,
} from './model.ts';
import Mosaic from './Mosaic.tsx';
import { useDirectory, useMetricsIndex, usePlace, useSlices, type Loaded } from './useMetrics.ts';
import './metrics.css';

const TABS: { by: MetricsDimension; label: MetricsMessageId; all: MetricsMessageId }[] = [
  { by: 'places', label: 'by.countries', all: 'all.places' },
  { by: 'classes', label: 'by.classes', all: 'all.classes' },
  { by: 'spiders', label: 'by.spiders', all: 'all.spiders' },
  { by: 'brands', label: 'by.brands', all: 'all.brands' },
];

interface MetricsPageProps {
  view: MetricsView;
  // metrics-history.zip's URL; undefined while the release isn't known,
  // and null if it has none.
  url: string | undefined | null;
}

export default function MetricsPage({ view, url }: MetricsPageProps) {
  const index = useMetricsIndex(url ?? undefined);
  // A link further down, such as a country's, opens the top of its page.
  const main = useRef<HTMLElement>(null);
  const { by, key, place, class: cls, with: other } = view;
  useLayoutEffect(() => {
    main.current?.parentElement?.scrollTo?.({ top: 0 });
  }, [by, key, place, cls, other]);
  return (
    <main className="metrics" ref={main}>
      <div className="metrics__content">
        <div className="metrics__top">
          <div>
            <h1>{t('page.title')}</h1>
            <p>{t('page.intro')}</p>
          </div>
          <Link to={toView({ kind: 'map' })} className="metrics__close" label={t('page.close')}>
            ×
          </Link>
        </div>
        {url === null ? (
          <p className="metrics__note">{t('page.unavailable')}</p>
        ) : index.status === 'ready' ? (
          <Dashboard index={index.value} view={view} />
        ) : (
          <Status state={index} />
        )}
      </div>
    </main>
  );
}

function Status({ state }: { state: Loaded<unknown> }) {
  return (
    <p className="metrics__note" role="status">
      {t(state.status === 'error' ? 'page.error' : 'page.loading')}
    </p>
  );
}

// The kind of key that a tab's pages are about, if they have slices.
const sliced = (by: MetricsDimension) => (by === 'spiders' ? 'spider' : by === 'brands' ? 'wikidata' : undefined);

function Dashboard({ index, view }: { index: MetricsIndex; view: MetricsView }) {
  const { by, key } = view;
  const kind = sliced(by);
  const directory = useDirectory(index, kind);
  const loadedDirectory = directory.status === 'ready' ? directory.value : undefined;
  const slices = useSlices(index, key === undefined ? undefined : kind, key);
  const { place, class: cls, with: other } = view;
  const filter = useMemo(
    (): Filter => ({
      ...(place !== undefined && { place }),
      ...(cls !== undefined && { class: cls }),
      ...(other !== undefined && { with: other }),
    }),
    [place, cls, other],
  );

  // Undefined if the history has no such key, or hasn't loaded it.
  const loadedSlices = slices.status === 'ready' ? slices.value : undefined;
  const counts = useMemo((): Counts | undefined => {
    const n = index.releases.length;
    if (key === undefined) return index.world;
    if (by === 'places') {
      const members = index.regions.get(key);
      return members
        ? sumCounts(members.flatMap((c) => index.countries.get(c) ?? []), n)
        : index.countries.get(key);
    }
    if (by === 'classes') return index.classes.get(key);
    return loadedSlices && sumCounts(filterSlices(index, by, loadedSlices, filter).map((s) => s.counts), n);
  }, [index, by, key, loadedSlices, filter]);

  const tab = TABS.find((x) => x.by === by)!;
  const name =
    key === undefined
      ? t(tab.all)
      : by === 'places'
        ? placeName(key)
        : by === 'classes'
          ? className(key)
          : keyName(by, key, loadedDirectory);
  const region = by === 'places' && key !== undefined ? regionOf(index, key) : undefined;

  return (
    <>
      <nav className="metrics__tabs" aria-label={t('by.label')}>
        {TABS.map((x) => (
          <Link key={x.by} to={toMetrics({ by: x.by })} className={`metrics__tab${x.by === by ? ' metrics__tab--on' : ''}`} ariaCurrent={x.by === by}>
            {t(x.label)}
          </Link>
        ))}
      </nav>
      <div className="metrics__bar metrics__where">
        <div className="metrics__crumbs">
          {key !== undefined && <Link to={toMetrics({ by })}>{t(tab.all)}</Link>}
          {region && <Link to={toMetrics({ by, key: region })}>{placeName(region)}</Link>}
          <h2>
            {by === 'classes' && key !== undefined && (
              <span className="metrics-dot" style={{ background: classToken(classKey(key)) }} />
            )}
            {name}
          </h2>
        </div>
        <Finder key={by} by={by} index={index} directory={loadedDirectory} />
      </div>
      {counts ? (
        <Page key={`${by}/${key ?? ''}`} index={index} view={view} name={name} counts={counts} filter={filter} slices={loadedSlices} directory={directory} />
      ) : slices.status === 'loading' || slices.status === 'error' ? (
        <Status state={slices} />
      ) : (
        <p className="metrics__note">{t('page.unknown', { name })}</p>
      )}
    </>
  );
}

interface PageProps {
  index: MetricsIndex;
  view: MetricsView;
  name: string;
  counts: Counts;
  filter: Filter;
  // Of the spider or brand, if the page is about one.
  slices: Slice[] | undefined;
  // Of the tab, if it is for spiders or brands.
  directory: Loaded<Directory>;
}

// What the charts draw stays from page to page, for the session.
let rememberedSettings = DEFAULT_SETTINGS;

function Page({ index, view, name, counts, filter, slices, directory }: PageProps) {
  const [settings, setSettings] = useState(rememberedSettings);
  const { releases } = index;
  const first = releases[0]!.date;
  const latest = releases.at(-1)!.date;
  const overview = view.key === undefined;
  return (
    <>
      {slices && <Filters index={index} view={view} slices={slices} />}
      {view.by === 'brands' && <p className="metrics__note">{t('brands.note')}</p>}
      <Headline index={index} counts={counts} />
      {view.by === 'classes' && overview && (
        <section className="metrics__section">
          <h3>{t('mosaic.title')}</h3>
          <Mosaic rows={classRows(index.classes, (key) => toMetrics({ by: 'classes', key }))} />
        </section>
      )}
      <p className="metrics__range">
        {releases.length > 1
          ? t('range.many', { from: formatDay(first), to: formatDay(latest), count: releases.length })
          : t('range.one', { date: formatDay(latest) })}{' '}
        {releases.length < 6 && t('range.early')}{' '}
        {releases.some((r) => r.pipelineVersion !== releases[0]!.pipelineVersion) && t('range.versions')}
      </p>
      <Charts
        name={name}
        counts={counts}
        releases={releases}
        settings={settings}
        onSettings={(next) => {
          rememberedSettings = next;
          setSettings(next);
        }}
      />
      {overview ? (
        <Overview index={index} by={view.by} directory={directory} />
      ) : view.by === 'places' ? (
        <InsidePlace index={index} code={view.key!} name={name} />
      ) : (
        slices && <InsideKey index={index} view={view} name={name} slices={slices} filter={filter} />
      )}
      <p className="metrics__note metrics__footnote">{t('footnote')}</p>
    </>
  );
}

// The share in OpenStreetMap, and how many features got how far, in the
// latest release.
function Headline({ index, counts }: { index: MetricsIndex; counts: Counts }) {
  const shares = sharesOf(counts);
  const since = change(shares);
  const dump = last(counts.dump_features);
  const bars: [MetricsMessageId, number][] = [
    ['funnel.dump', dump],
    ['funnel.licence', dump - last(counts.not_for_osm)],
    ['funnel.checked', last(counts.rows)],
    ['funnel.found', last(counts.same) + last(counts.located_in)],
  ];
  return (
    <section className="metrics__headline">
      <div>
        <p className="metrics__share">{formatShare(shares.at(-1) ?? null)}</p>
        <p className="metrics__share-of">{t('headline.share')}</p>
        {(since || index.releases.length === 1) && (
          <p className="metrics__since">
            {since
              ? t('headline.change', {
                  points: formatPoints(since.delta),
                  date: formatDay(index.releases[since.from]!.date),
                })
              : t('headline.first')}
          </p>
        )}
      </div>
      <dl className="metrics__funnel" aria-label={t('funnel.label')}>
        {bars.map(([label, n]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd>
              <span className="metrics__funnel-bar">
                <span
                  className={label === 'funnel.found' ? 'metrics__funnel-found' : undefined}
                  style={{ width: `${dump > 0 ? Math.max(0.4, (100 * n) / dump) : 0}%` }}
                />
              </span>
              {formatCount(n)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ---- Filters ----

interface Option {
  value: string;
  label: string;
  nested?: boolean;
}

// A menu that filters; the browser's own, which works well on phones.
function FilterMenu({ view, name, label, all, options }: { view: MetricsView; name: 'place' | 'class' | 'with'; label: string; all: string; options: Option[] }) {
  const value = view[name] ?? '';
  if (options.length < 2 && value === '') return null;
  return (
    <select
      className={`metrics__filter${value ? ' metrics__filter--on' : ''}`}
      aria-label={label}
      value={value}
      onChange={(e) => {
        const next = { ...view };
        if (e.target.value) next[name] = e.target.value;
        else delete next[name];
        navigate({ ...getRoute(), view: next });
      }}
    >
      <option value="">{all}</option>
      {value && !options.some((o) => o.value === value) && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.nested ? `\u2003${o.label}` : o.label}
        </option>
      ))}
    </select>
  );
}

const byLabel = (a: Option, b: Option) => (a.label < b.label ? -1 : 1);

function Filters({ index, view, slices }: { index: MetricsIndex; view: MetricsView; slices: Slice[] }) {
  const bySpider = view.by === 'spiders';
  const values = (dimension: 'place' | 'class' | 'with') => [...new Set(slices.map((s) => s[dimension]))].filter(Boolean);
  const others = values('with');
  // For the names of a spider's brands.
  const brands = useDirectory(index, bySpider && others.length > 0 ? 'wikidata' : undefined);
  const places = values('place');
  const placeOptions = [...index.regions].flatMap(([code, countries]): Option[] => {
    const inside = places.filter((c) => countries.includes(c));
    if (inside.length === 0) return [];
    return [
      { value: code, label: placeName(code) },
      ...inside.map((c) => ({ value: c, label: placeName(c), nested: true })).sort(byLabel),
    ];
  });
  return (
    <div className="metrics__filters">
      {/* A region and its only country are no choice. */}
      <FilterMenu view={view} name="place" label={t('filter.country')} all={t('all.places')} options={places.length > 1 ? placeOptions : []} />
      <FilterMenu
        view={view}
        name="class"
        label={t('filter.class')}
        all={t('all.classes')}
        options={values('class').map((c) => ({ value: c, label: className(c) })).sort(byLabel)}
      />
      <FilterMenu
        view={view}
        name="with"
        label={t(bySpider ? 'filter.brand' : 'filter.spider')}
        all={t(bySpider ? 'all.brands' : 'all.spiders')}
        options={others
          .map((o) => ({
            value: o,
            label: bySpider ? keyName('brands', o, brands.status === 'ready' ? brands.value : undefined) : o,
          }))
          .sort(byLabel)}
      />
    </div>
  );
}

// ---- The table at the end of the page ----

interface Part {
  id: string;
  label: MetricsMessageId;
  content: ReactNode;
}

// The table's title, and a choice of what it breaks down by.
function Breakdown({ title, parts, part, onPart }: { title: string; parts: Part[]; part: string; onPart: (id: string) => void }) {
  const current = parts.find((p) => p.id === part) ?? parts[0];
  if (!current) return null;
  return (
    <section className="metrics__section">
      <div className="metrics__bar">
        <h3>{title}</h3>
        {parts.length > 1 && (
          <div className="metrics__choices" role="group" aria-label={t('by.label')}>
            {parts.map((p) => (
              <button key={p.id} type="button" className="metrics__choice" aria-pressed={p === current} onClick={() => onPart(p.id)}>
                {t(p.label)}
              </button>
            ))}
          </div>
        )}
      </div>
      {current.content}
    </section>
  );
}

const trendSpan = (index: MetricsIndex) => Math.min(TREND_RELEASES, index.releases.length);

function Overview({ index, by, directory }: { index: MetricsIndex; by: MetricsDimension; directory: Loaded<Directory> }) {
  const release = index.releases.at(-1)!.date;
  const rows = useMemo((): Row[] | undefined => {
    if (by === 'places') return regionRows(index, index.countries, (key) => toMetrics({ by: 'places', key }));
    if (by === 'classes') return classRows(index.classes, (key) => toMetrics({ by: 'classes', key }));
    return directory.status === 'ready' ? directoryRows(by, directory.value, release) : undefined;
  }, [index, by, directory, release]);
  return (
    <section className="metrics__section">
      <h3>{t(`table.${by}`)}</h3>
      {rows ? <MetricsTable rows={rows} releases={trendSpan(index)} /> : <Status state={directory} />}
    </section>
  );
}

function InsidePlace({ index, code, name }: { index: MetricsIndex; code: string; name: string }) {
  const isRegion = index.regions.has(code);
  const [part, setPart] = useState(isRegion ? 'places' : 'classes');
  const place = usePlace(index, part === 'places' ? undefined : code);
  // For the names of the brands.
  const brands = useDirectory(index, part === 'brands' ? 'wikidata' : undefined);
  const release = index.releases.at(-1)!.date;
  const releases = trendSpan(index);
  const detail = place.status === 'ready' ? place.value : undefined;

  const content = (): ReactNode => {
    if (part === 'places') return <MetricsTable rows={countryRows(index, code)} first={10} releases={releases} />;
    if (place.status !== 'ready') return <Status state={place} />;
    if (!detail) return <p className="metrics__note">{t('table.empty')}</p>;
    if (part === 'classes') {
      const rows = classRows(detail.classes);
      return (
        <>
          {rows.length > 0 && <Mosaic rows={rows} />}
          <MetricsTable rows={rows} releases={releases} />
        </>
      );
    }
    // Without their names, if those don't load.
    if (part === 'brands' && brands.status === 'loading') return <Status state={brands} />;
    const rows =
      part === 'brands'
        ? latestRows('brands', detail.wikidata, brands.status === 'ready' ? brands.value : undefined, release)
        : latestRows('spiders', detail.spiders, undefined, release);
    return <MetricsTable rows={rows} first={25} releases={releases} />;
  };

  const parts: Part[] = [
    ...(isRegion ? [{ id: 'places', label: 'by.countries' as const, content: null }] : []),
    { id: 'classes', label: 'by.classes', content: null },
    { id: 'spiders', label: 'by.spiders', content: null },
    { id: 'brands', label: 'by.brands', content: null },
  ];
  return (
    <Breakdown
      title={t('table.inside', { name })}
      parts={parts.map((p) => (p.id === part ? { ...p, content: <div key={part}>{content()}</div> } : p))}
      part={part}
      onPart={setPart}
    />
  );
}

function InsideKey({ index, view, name, slices, filter }: { index: MetricsIndex; view: MetricsView; name: string; slices: Slice[]; filter: Filter }) {
  const by = view.by === 'spiders' ? 'spiders' : 'brands';
  const [part, setPart] = useState('places');
  const others = slices.some((s) => s.with !== '');
  const brands = useDirectory(index, by === 'spiders' && others ? 'wikidata' : undefined);
  const names = brands.status === 'ready' ? brands.value : undefined;
  const releases = trendSpan(index);
  const parts = useMemo((): Part[] => {
    // A click on a row filters the page by it.
    const to = (more: Filter) => toMetrics({ by, key: view.key!, ...filter, ...more });
    const passing = filterSlices(index, by, slices, filter);
    const places = groupSlices(index, passing, 'place');
    const classes = groupSlices(index, passing, 'class');
    const other = otherRows(index, by, slices, filter, names, (key) => to({ with: key }));
    const table = (id: string, rows: Row[]) => <MetricsTable key={id} rows={rows} releases={releases} />;
    return [
      ...(places.size > 1
        ? [{ id: 'places', label: 'by.countries' as const, content: table('places', regionRows(index, places, (place) => to({ place }))) }]
        : []),
      ...(classes.size > 1
        ? [{ id: 'classes', label: 'by.classes' as const, content: table('classes', classRows(classes, (c) => to({ class: c }))) }]
        : []),
      ...(other.length > 0
        ? [{ id: 'with', label: by === 'spiders' ? ('by.brands' as const) : ('by.spiders' as const), content: table('with', other) }]
        : []),
    ];
  }, [index, by, view.key, slices, filter, names, releases]);
  return <Breakdown title={t('table.inside', { name })} parts={parts} part={part} onPart={setPart} />;
}
