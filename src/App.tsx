// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import type * as maplibregl from 'maplibre-gl';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppBar from './components/AppBar.tsx';
import Drawer from './components/Drawer.tsx';
import SidePanel, { APP_BAR_PX, PEEK_PX } from './components/SidePanel.tsx';
import { cameraCorrection } from './features/conflation/cameraCorrection.ts';
import EditsLegend from './features/edits/EditsLegend.tsx';
import { useEditCounts } from './features/edits/countEdits.ts';
import { editsOverlay, KEY_CONTEXT_SOURCE_ID } from './features/edits/editsOverlay.ts';
import KeySearch from './features/edits/KeySearch.tsx';
import KeySummary from './features/edits/KeySummary.tsx';
import { keyLabel } from './features/edits/keyLabel.ts';
import { spiderPlaces, useKeyEdits, useKeyIndex } from './features/edits/useEditsByKey.ts';
import { sinceRecorded, useOsmObject, type OsmElementState } from './features/conflation/useOsmElement.ts';
import EditActions, { type CheckResult } from './features/edits/EditActions.tsx';
import ContextDetail from './features/edits/ContextDetail.tsx';
import EditDetail from './features/edits/EditDetail.tsx';
import { rememberContextFid, useContextDetail } from './features/edits/useContextDetail.ts';
import { outlineTarget, useOsmShape } from './features/edits/useOsmShape.ts';
import { rememberEdit, useEditDetail } from './features/edits/useEditDetail.ts';
import { useSheetDraft } from './features/edits/useSheetDraft.ts';
import { contextAsEdit } from './features/edits/editorLinks.ts';
import { planOf } from './features/edits/plan.ts';
import { useLegacySelection, type LegacySelectionState } from './features/edits/useLegacySelection.ts';
import AboutPage from './features/about/AboutPage.tsx';
import DataAge from './features/sources/DataAge.tsx';
import SourcesPage from './features/sources/SourcesPage.tsx';
import { useBom } from './features/sources/useBom.ts';
import SpiderViews from './features/spiders/SpiderViews.tsx';
import { useSpiderStats } from './features/spiders/useSpiderStats.ts';
import { DetailsLookup, detailPoint, linkEnd, type DetailPoint } from './lib/data/details.ts';
import { bboxBounds, type Bbox } from './lib/data/bbox.ts';
import { getResource, watchDatapackage, type DataPackage } from './lib/data/datapackage.ts';
import { collectionBbox, keysFromStats, type KeyKind } from './lib/data/editsByKey.ts';
import {
  classKey,
  CONTEXT_LAYER,
  EditsTiles,
  type ClassKey,
  type EditRecord,
  type OsmMatch,
} from './lib/data/editsTiles.ts';
import { selectionToString, type Camera, type Route, type Selection } from './lib/route.ts';
import { appDirection, formatNumber } from './lib/language.ts';
import { lookupElement } from './lib/data/osmApi.ts';
import { flashThen } from './lib/press.ts';
import { getRoute, navigate, useRoute } from './lib/useRoute.ts';
import { useWideScreen } from './lib/useWideScreen.ts';
import MapView from './map/MapView.tsx';
import { setPaddingInPlace, type Padding } from './map/padding.ts';
import { addArchive } from './map/pmtiles.ts';

// The metrics dashboard loads when it is first opened. Without a
// connection, or once a new version of the app has replaced its files, the
// page says so, and the small chart on a spider's page stays away.
const MetricsPage = lazy(() =>
  import('./features/metrics/MetricsPage.tsx').catch((err: unknown) => {
    console.error('Failed to load the dashboard:', err);
    return { default: PageFailed };
  }),
);
const MetricsTrend = lazy(() =>
  import('./features/metrics/MetricsTrend.tsx').catch((err: unknown) => {
    console.error('Failed to load the trend chart:', err);
    return { default: () => null };
  }),
);

function PageFailed() {
  return (
    <p className="app__page-failed">
      Couldn’t load this page.{' '}
      <button type="button" onClick={() => window.location.reload()}>
        Reload
      </button>
    </p>
  );
}

// Opens edits.pmtiles and makes it available to MapLibre as `pmtiles://`.
function openEditsTiles(url: string): EditsTiles {
  const tiles = new EditsTiles(url);
  addArchive(tiles.archive);
  return tiles;
}

// Toggles one member of a set, for the legends' rows.
function toggled<T>(previous: ReadonlySet<T>, item: T): Set<T> {
  const next = new Set(previous);
  if (!next.delete(item)) next.add(item);
  return next;
}

// The side panel's width on wide screens; keep in sync with --panel-width
// in app.css.
const PANEL_WIDTH_PX = 400;

// Whether reloading the page would lose nothing the URL doesn't keep: no
// open view and no selection, so a reload just redraws the same map with
// the new week's data.
function isSafeToReload(route: Route): boolean {
  return route.view.kind === 'map' && route.selection === undefined;
}

// Selecting an item while another is open replaces it in the history, so
// that Back closes the panel rather than stepping through every item
// clicked (osmdiffs-app#54).
function select(selection: Selection | undefined, { replace = getRoute().selection !== undefined && selection !== undefined } = {}) {
  const { selection: _previous, ...rest } = getRoute();
  navigate(selection ? { ...rest, selection } : rest, { replace });
}

// Back to the plain map, where the camera is now: from one key's edits
// to all edits.
function closeView() {
  const { camera } = getRoute();
  const next: Route = { view: { kind: 'map' } };
  navigate(camera ? { ...next, camera } : next);
}

// Selects an edit found for another selection, in its place.
function selectEdit(details: DetailsLookup, record: EditRecord) {
  rememberEdit(details, record);
  const [lng, lat] = record.position as [number, number];
  select({ kind: 'edit', id: record.id, lng, lat }, { replace: true });
}

// How close an old link's element is shown: its link's camera, unless
// that is too far out to tell it from its neighbours.
const LEGACY_MIN_ZOOM = 13;
const LEGACY_ZOOM = 17;

// Selects what an old link's OpenStreetMap element stands for.
function selectOsmMatch(details: DetailsLookup, match: OsmMatch) {
  if (match.kind === 'edit') {
    selectEdit(details, match.record);
    return;
  }
  const { spider, position, fid } = match.record;
  if (!spider) return;
  const [lng, lat] = position as [number, number];
  const selection: Selection = { kind: 'atp', spider, lng, lat };
  if (fid !== undefined) rememberContextFid(selection, fid);
  select(selection, { replace: true });
}

// The detail point of a feature on the map, with where AllThePlaces put
// its place, from the link line in the tiles that the map has loaded. A
// key's GeoJSON has no such lines. Undefined for a dot of the overview.
function pointOf(map: maplibregl.Map, feature: maplibregl.MapGeoJSONFeature): DetailPoint | undefined {
  if (feature.geometry.type !== 'Point') return undefined;
  const context = feature.sourceLayer === CONTEXT_LAYER || feature.source === KEY_CONTEXT_SOURCE_ID;
  const point = detailPoint(context ? 'context' : 'edits', feature.properties, feature.geometry.coordinates);
  if (!point || !feature.sourceLayer) return point;
  const id = context ? 'fid' : 'id';
  const links = map.querySourceFeatures(feature.source, {
    sourceLayer: feature.sourceLayer,
    filter: ['all', ['==', ['get', 'part'], 'link'], ['==', ['get', id], feature.properties[id]]],
  });
  const atpPosition = linkEnd(point.position, links.map((f) => f.geometry));
  return { ...point, linkKnown: true, ...(atpPosition && { atpPosition }) };
}

// Counts clicks, so that a slow lookup doesn't replace what was clicked
// after it.
let clicks = 0;

// A click on a dot whose block of details.zip the map knows: an edit's
// panel opens at once, while the block loads, if the press before the
// click hasn't fetched it; the link to a place that led to no edit names
// its spider, which is in the block.
function clickPoint(details: DetailsLookup, point: DetailPoint) {
  const [lng, lat] = point.position as [number, number];
  if (point.layer === 'edits') {
    details.remember(point);
    select({ kind: 'edit', id: point.id!, lng, lat });
    return;
  }
  const click = clicks;
  details.context(point).then(
    (record) => {
      if (!record?.spider || click !== clicks) return;
      const selection: Selection = { kind: 'atp', spider: record.spider, lng, lat };
      rememberContextFid(selection, point.fid!);
      select(selection);
    },
    (err: unknown) => console.error('Failed to look up the place:', err),
  );
}

// A click on an edit's dot or icon. In the detail tiles, from z13 on, the
// dot carries the edit's id, as it does in a key's GeoJSON. An overview
// dot doesn't, nor does one from a key's tiles, so the edit is looked up
// as the nearest of its kind in the detail tiles; if there is none, the
// map zooms in instead. `spider` is the spider the map is filtered to.
function clickEdit(
  map: maplibregl.Map,
  feature: maplibregl.MapGeoJSONFeature,
  details: DetailsLookup | null,
  spider: string | undefined,
) {
  clicks++;
  if (!details) return;
  const point = pointOf(map, feature);
  if (point) {
    clickPoint(details, point);
    return;
  }
  const props = feature.properties;
  const at = feature.geometry.type === 'Point' ? (feature.geometry.coordinates as [number, number]) : undefined;
  if (!at) return;
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  // A place that led to no edit is looked up like an edit.
  if (feature.sourceLayer === CONTEXT_LAYER || feature.source === KEY_CONTEXT_SOURCE_ID) {
    details.lookupContext(at, { kind: str(props.kind), class: str(props.class), spider }).then(
      (record) => {
        if (!record?.spider) {
          map.easeTo({ center: at, zoom: Math.max(map.getZoom() + 3, 13) });
          return;
        }
        const [lng, lat] = record.position as [number, number];
        const selection: Selection = { kind: 'atp', spider: record.spider, lng, lat };
        if (record.fid !== undefined) rememberContextFid(selection, record.fid);
        select(selection);
      },
      (err: unknown) => console.error('Failed to look up the place:', err),
    );
    return;
  }
  const hint = { action: str(props.action), class: str(props.class), icon: str(props.icon), spider };
  details.lookup(at, { hint }).then(
    (record) => {
      if (!record) {
        map.easeTo({ center: at, zoom: Math.max(map.getZoom() + 3, 13) });
        return;
      }
      rememberEdit(details, record);
      const [lng, lat] = record.position as [number, number];
      select({ kind: 'edit', id: record.id, lng, lat });
    },
    (err: unknown) => console.error('Failed to look up the edit:', err),
  );
}

// Warms the caches for a press on an edit or place: its block of
// details.zip, so that the time until the release hides the round trip.
// For a dot of the overview, first the detail tiles under it, which
// clickEdit reads too. A press that turns into a drag of the map has
// fetched for nothing, but its block stays in the cache.
function prefetchEdit(details: DetailsLookup, feature: maplibregl.MapGeoJSONFeature, spider: string | undefined) {
  const { detail_offset: offset, detail_length: length } = feature.properties;
  if (typeof offset === 'number' && typeof length === 'number') {
    details.block({ offset, length }).catch(() => {});
    return;
  }
  if (feature.sourceLayer === CONTEXT_LAYER || feature.source === KEY_CONTEXT_SOURCE_ID) return;
  if (feature.geometry.type !== 'Point') return;
  const at = feature.geometry.coordinates as [number, number];
  const props = feature.properties;
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const hint = { action: str(props.action), class: str(props.class), icon: str(props.icon), spider };
  details.lookup(at, { hint }).catch(() => {});
}

// The panel for an old link's OpenStreetMap element, while it is looked
// up, or if this week's map has nothing for it.
function LegacyStatus({ state }: { state: LegacySelectionState }) {
  if (state.status === 'idle' || state.status === 'loading') {
    return <p className="detail__status">Looking for it on the map…</p>;
  }
  const url = `https://www.openstreetmap.org/${state.type}/${state.id}`;
  return (
    <article className="detail">
      <h2 className="detail__title">
        {state.type} {state.id}
      </h2>
      <p className="detail__status">
        {state.status === 'error'
          ? 'Couldn’t look it up. Try again later.'
          : 'This week’s map has no suggested edit for it.'}{' '}
        <a href={url} target="_blank" rel="noreferrer">
          Open it on OpenStreetMap
        </a>
      </p>
    </article>
  );
}

// Inside a filter, the pill above a selected edit that goes back to the
// key's edits, keeping the filter.
function BackToKey({ label, edits }: { label: string; edits: number | undefined }) {
  return (
    <button type="button" className="key-pill" onClick={() => select(undefined)}>
      ‹ {label}
      {edits !== undefined && ` · ${formatNumber(edits)} ${edits === 1 ? 'edit' : 'edits'}`}
    </button>
  );
}

export default function App() {
  const route = useRoute();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [datapackage, setDatapackage] = useState<DataPackage | null>(null);
  const [newVersion, setNewVersion] = useState(false);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [hiddenClasses, setHiddenClasses] = useState<ReadonlySet<ClassKey>>(new Set());
  const wide = useWideScreen();
  const [collapsedWide, setCollapsed] = useState(false);
  // Only a column can be tucked away; a bottom sheet always peeks.
  const collapsed = wide && collapsedWide;

  useEffect(
    () =>
      watchDatapackage(setDatapackage, () => {
        if (isSafeToReload(getRoute())) {
          window.location.reload();
        } else {
          setNewVersion(true);
        }
      }),
    [],
  );

  // What the panel shows for a click comes from details.zip
  // (osmdiffs-app#157), found by the points of edits.pmtiles.
  const editsUrl = datapackage ? getResource(datapackage, 'edits-tiles')?.url : undefined;
  const editsTiles = useMemo(() => (editsUrl ? openEditsTiles(editsUrl) : null), [editsUrl]);
  const detailsUrl = datapackage ? getResource(datapackage, 'details')?.url : undefined;
  const byKeyUrl = datapackage ? getResource(datapackage, 'edits-by-key')?.url : undefined;
  const details = useMemo(
    () =>
      editsTiles && detailsUrl
        ? new DetailsLookup(
            detailsUrl,
            editsTiles,
            undefined,
            byKeyUrl ? (spider) => spiderPlaces(byKeyUrl, spider) : undefined,
          )
        : null,
    [editsTiles, detailsUrl, byKeyUrl],
  );
  const metricsUrl = datapackage ? getResource(datapackage, 'metrics-history')?.url : undefined;
  // The map needs edits.pmtiles, which older releases don't have; until
  // the release is known, it may.
  const editsAvailable = datapackage === null || editsUrl !== undefined;

  // A spider's or a Wikidata ID's page filters the map to its edits,
  // from edits-by-key.zip (osmdiffs-app#54). Its index is loaded once
  // something needs it: the search field, a filter, or the list of
  // spiders. A selected place doesn't, so that a click takes one request.
  const filter: { kind: KeyKind; key: string } | undefined =
    route.view.kind === 'spider'
      ? { kind: 'spider', key: route.view.spider }
      : route.view.kind === 'wikidata'
        ? { kind: 'wikidata', key: route.view.qid }
        : undefined;
  const filterId = filter ? `${filter.kind}/${filter.key}` : '';
  const filterSpider = filter?.kind === 'spider' ? filter.key : undefined;
  const [searchUsed, setSearchUsed] = useState(false);
  const keyIndex = useKeyIndex(
    byKeyUrl,
    searchUsed ||
      route.view.kind === 'spiders' ||
      route.view.kind === 'spider' ||
      route.view.kind === 'wikidata',
  );
  const keyEdits = useKeyEdits(byKeyUrl, keyIndex, filter?.kind, filter?.key);
  const loadedIndex = keyIndex.status === 'ready' ? keyIndex.index : undefined;
  const keyData = keyEdits.status === 'ready' ? keyEdits.data : undefined;
  const keyCollection = keyData?.format === 'geojson' ? keyData.collection : undefined;
  // The legend's rows; for a key's tiles, every class.
  const keyClasses = useMemo(
    () =>
      keyCollection
        ? new Set([...keyCollection.features, ...keyCollection.context].map((f) => classKey(f.properties.class)))
        : undefined,
    [keyCollection],
  );
  const filterEntry = filter ? loadedIndex?.[filter.kind][filter.key] : undefined;
  const filterLabel = filter ? keyLabel(filter.kind, filter.key, filterEntry) : '';

  const selection = route.selection;
  const selectionKey = selection ? selectionToString(selection) : '';
  // An old link's OpenStreetMap element, replaced by its edit or place.
  // A link without a camera, or far out, then zooms in to it.
  const onOsmMatch = useCallback(
    (match: OsmMatch) => {
      if (!details) return;
      selectOsmMatch(details, match);
      const [lng, lat] = match.record.position as [number, number];
      if (map && map.getZoom() < LEGACY_MIN_ZOOM) map.jumpTo({ center: [lng, lat], zoom: LEGACY_ZOOM });
    },
    [details, map],
  );
  const legacy = useLegacySelection(details, selection, route.camera, onOsmMatch);
  const editDetail = useEditDetail(details, selection);
  const editRecord = editDetail.status === 'ready' ? editDetail.record : undefined;
  // An AllThePlaces place is one that led to no edit, unless an old link
  // pointed at a place that led to an edit.
  const onContextEdit = useCallback((edit: EditRecord) => details && selectEdit(details, edit), [details]);
  const contextDetail = useContextDetail(details, selection, onContextEdit);
  const contextRecord = contextDetail.status === 'ready' ? contextDetail.record : undefined;
  const osmRef = editRecord?.osm ?? contextRecord?.osm;
  const detail = (editRecord ?? contextRecord)?.detail;
  // The element as the pipeline saw it. The OpenStreetMap API is only
  // asked about it once someone goes on to edit it.
  const [checkedKey, setCheckedKey] = useState('');
  const liveOsm = useOsmObject(checkedKey === selectionKey ? osmRef : undefined);
  const editOsm: OsmElementState =
    detail?.osmTags && osmRef?.version !== undefined
      ? sinceRecorded({ status: 'recorded', version: osmRef.version, tags: detail.osmTags }, liveOsm)
      : { status: 'idle' };
  const checkOsm = async (): Promise<CheckResult> => {
    if (!osmRef) return 'same';
    setCheckedKey(selectionKey);
    try {
      const live = await lookupElement(osmRef.type, osmRef.id);
      return live.status === 'found' && live.version === osmRef.version ? 'same' : 'changed';
    } catch {
      return 'failed';
    }
  };
  // What the mapper decides on the selected place's tag sheet.
  const draft = useSheetDraft(selectionKey);
  const plan = useMemo(() => (draft.rows ? planOf(draft.rows, draft.decisions) : undefined), [draft.rows, draft.decisions]);
  // The footer opens an edit, or a matched place with no edit, in an
  // editor, with the changes chosen on its tag sheet.
  const footerRecord =
    selection?.kind === 'edit'
      ? editRecord
      : selection && selection.kind !== 'osm' && contextRecord
        ? contextAsEdit(contextRecord)
        : undefined;
  // The element the selected item is about, or the place it lies inside,
  // outlined with its shape (osmdiffs-app#60).
  const outlined = outlineTarget(editRecord ?? contextRecord);
  const outlineShape = useOsmShape(outlined?.ref, detail);
  const outlineHost = outlined?.host;
  const outline = useMemo(
    () => (outlineShape && outlineHost !== undefined ? { shape: outlineShape, host: outlineHost } : undefined),
    [outlineShape, outlineHost],
  );
  const counts = useEditCounts(map);

  const [selLng, selLat] = selection && selection.kind !== 'osm' ? [selection.lng, selection.lat] : [];

  const view = route.view;
  // For the spider pages, and for the search field, which finds spiders
  // and brands without edits in it (osmdiffs-app#67).
  const wantsStats =
    (view.kind !== 'map' && view.kind !== 'metrics' && view.kind !== 'sources' && view.kind !== 'about') ||
    (searchUsed && keyIndex.status !== 'idle' && keyIndex.status !== 'loading');
  const stats = useSpiderStats(
    datapackage,
    wantsStats,
    view.kind === 'spiders' || view.kind === 'spider',
  );
  const statsFile = stats.status === 'ready' ? stats.file : undefined;
  const correction = cameraCorrection(contextRecord);
  // Where an unmatched place likely is, drawn when it is selected.
  const [likelyLng, likelyLat] = correction?.kind === 'guessed' ? correction.corrected : [];
  const searchExtra = useMemo(() => (statsFile ? keysFromStats(statsFile) : undefined), [statsFile]);
  const bom = useBom(datapackage);
  const conflatedUrl = datapackage ? getResource(datapackage, 'conflated')?.url : undefined;

  // At rest, the panel shows the legend; otherwise a place or a view.
  const resting = selection === undefined && view.kind === 'map';
  const shownKey = selection
    ? `place:${selectionKey}`
    : view.kind === 'spider'
      ? `spider:${view.spider}`
      : view.kind === 'wikidata'
        ? `wikidata:${view.qid}`
        : view.kind;

  // Showing something new brings back a tucked-away panel.
  const [lastShown, setLastShown] = useState(shownKey);
  if (lastShown !== shownKey) {
    setLastShown(shownKey);
    if (shownKey !== 'map') setCollapsed(false);
  }

  // The map lies under the panel, and treats it as padding. A new map
  // takes it as is, so the camera from the URL is the centre of what is
  // visible; later changes leave the map where it is on screen. In a
  // right-to-left language, the panel is on the right.
  const padSide = wide && !collapsed ? PANEL_WIDTH_PX : 0;
  const padBottom = wide ? 0 : PEEK_PX;
  const paddedMap = useRef<maplibregl.Map | null>(null);
  useEffect(() => {
    if (!map) return;
    const rtl = appDirection() === 'rtl';
    const padding: Padding = { top: 0, right: rtl ? padSide : 0, bottom: padBottom, left: rtl ? 0 : padSide };
    if (paddedMap.current === map) {
      setPaddingInPlace(map, padding);
    } else {
      paddedMap.current = map;
      map.setPadding(padding);
    }
  }, [map, padSide, padBottom]);

  // Fits the map to a box from spider-stats.parquet: a spider's, or one
  // of its brands in one country.
  const zoomTo = useCallback(
    (bbox: Bbox) => {
      if (!map) return;
      // Beyond the map's own padding: on a phone, the sheet is open at
      // half height on a spider page.
      const sheet = wide ? 0 : map.getContainer().clientHeight * 0.5 - PEEK_PX;
      map.fitBounds(bboxBounds(bbox), {
        maxZoom: 14,
        padding: { top: APP_BAR_PX + 40, bottom: Math.max(40, sheet + 20), left: 40, right: 40 },
      });
    },
    [map, wide],
  );

  // On a map filtered to one key, show its features: fit the map to them
  // once they have loaded, unless the route came with a camera, as a
  // shared link or Back does. A spider without a file in edits-by-key.zip
  // is fitted to its box from spider-stats.parquet.
  const [fitPending, setFitPending] = useState(filterId && !route.camera ? filterId : '');
  const [lastFilter, setLastFilter] = useState(filterId);
  if (lastFilter !== filterId) {
    setLastFilter(filterId);
    setFitPending(filterId && !route.camera ? filterId : '');
  }
  const spiderBbox =
    filterSpider && keyEdits.status === 'missing'
      ? statsFile?.spiders.find((s) => s.spider === filterSpider)?.bbox
      : undefined;
  const fittedKey = useRef('');
  useEffect(() => {
    if (!filterId) fittedKey.current = '';
    if (!map || fitPending !== filterId || fittedKey.current === filterId) return;
    const bbox = keyData
      ? keyData.format === 'geojson'
        ? collectionBbox(keyData.collection)
        : keyData.bbox
      : spiderBbox;
    if (!keyData && !spiderBbox) return;
    fittedKey.current = filterId;
    if (bbox) zoomTo(bbox);
  }, [map, keyData, spiderBbox, fitPending, filterId, zoomTo]);

  // Back and Forward return to the camera of their history entry, such as
  // where the map was before a filter fitted it to a key.
  useEffect(() => {
    if (!map) return;
    const onPopState = () => {
      const camera = getRoute().camera;
      if (!camera) return;
      const center = map.getCenter();
      const moved =
        Math.abs(map.getZoom() - camera.zoom) > 0.01 ||
        Math.abs(center.lat - camera.lat) > 1e-5 ||
        Math.abs(center.lng - camera.lng) > 1e-5;
      if (moved) map.jumpTo({ center: [camera.lng, camera.lat], zoom: camera.zoom });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [map]);

  // Keep the selected place in sight. Following a shared link can put it
  // anywhere; on a phone, the opening sheet covers the lower half of the
  // map; and a panel shown again covers the left (or right) side. Otherwise the map
  // stays where it is.
  useEffect(() => {
    if (!map || selLng === undefined || selLat === undefined) return;
    // After the sheet has opened, and the padding has caught up.
    const timer = setTimeout(() => {
      const { clientWidth: w, clientHeight: h } = map.getContainer();
      const { left = 0, right = 0, bottom = 0 } = map.getPadding();
      // How much of the map the sheet covers, beyond the padding.
      const sheet = wide ? 0 : resting ? PEEK_PX : h * 0.5;
      const at = map.project([selLng, selLat]);
      if (at.x < left + 40 || at.x > w - right - 40 || at.y < APP_BAR_PX + 40 || at.y > h - Math.max(sheet, bottom) - 40) {
        map.easeTo({ center: [selLng, selLat], offset: [0, (APP_BAR_PX - Math.max(0, sheet - bottom)) / 2] });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [map, selLng, selLat, resting, wide, collapsed]);

  const edits = useMemo(
    () =>
      editsTiles
        ? editsOverlay({
            sourceUrl: editsTiles.sourceUrl,
            spriteUrl: `${window.location.origin}/sprites/edits`,
            hidden: hiddenClasses,
            filter: filterId ? { data: keyData } : undefined,
            selected:
              selLng !== undefined && selLat !== undefined
                ? contextRecord
                  ? {
                      position: [selLng, selLat],
                      // A matched place's dot is at OpenStreetMap's feature.
                      atpPosition: contextRecord.kind === 'matched' ? (contextRecord.atpPosition ?? contextRecord.position) : undefined,
                      action: contextRecord.kind === 'matched' ? 'modify' : 'create',
                      atpOnly: contextRecord.kind !== 'matched',
                      likelyPosition:
                        likelyLng !== undefined && likelyLat !== undefined ? [likelyLng, likelyLat] : undefined,
                      class: contextRecord.class,
                      icon: contextRecord.icon,
                      outline,
                    }
                  : {
                      position: [selLng, selLat],
                      atpPosition: editRecord?.atpPosition,
                      action: editRecord?.action,
                      class: editRecord?.class,
                      icon: editRecord?.icon,
                      outline,
                    }
                : undefined,
          })
        : null,
    [
      editsTiles,
      hiddenClasses,
      selLng,
      selLat,
      editRecord,
      contextRecord,
      filterId,
      keyData,
      outline,
      likelyLng,
      likelyLat,
    ],
  );

  const onCameraChange = useCallback((camera: Camera) => {
    navigate({ ...getRoute(), camera }, { replace: true });
  }, []);

  // Starts fetching what a click on an edit will need while the press is
  // still down, so the panel has it sooner when the click comes.
  const onMapPress = useCallback(
    (feature: maplibregl.MapGeoJSONFeature) => {
      if (details) prefetchEdit(details, feature, filterSpider);
    },
    [details, filterSpider],
  );

  const onMapClick = useCallback(
    (feature: maplibregl.MapGeoJSONFeature | undefined) => {
      if (!feature || !map) {
        clicks++;
        select(undefined);
        return;
      }
      clickEdit(map, feature, details, filterSpider);
    },
    [map, details, filterSpider],
  );

  const toggleClass = useCallback((key: ClassKey) => setHiddenClasses((h) => toggled(h, key)), []);

  // Escape closes the drawer, or else the panel; unless something inside
  // took it first, such as an open line of the tag sheet or a menu. It
  // shows the close button pressed first, as if it had been clicked.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat) return;
      const button = (selector: string) => document.querySelector<HTMLElement>(selector);
      if (drawerOpen) flashThen(button('.drawer__close'), () => setDrawerOpen(false));
      else if (getRoute().selection) flashThen(button('.side-panel__close'), () => select(undefined));
      else if (getRoute().view.kind !== 'map') flashThen(button('.side-panel__close, .metrics__close'), closeView);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  // The dashboard covers the map, which stays for the way back, but
  // isn't made for someone who came for the dashboard only.
  const covered = view.kind === 'metrics';
  const [mapWanted, setMapWanted] = useState(!covered);
  if (!covered && !mapWanted) setMapWanted(true);

  return (
    <div className={`app ${collapsed ? 'app--panel-collapsed' : ''}`}>
      <div className="app__map" inert={covered}>
        {mapWanted && <MapView
          initialCamera={route.camera}
          onCameraChange={onCameraChange}
          overlay={edits}
          onClick={onMapClick}
          onPress={onMapPress}
          onMapReady={setMap}
        />}
      </div>

      {view.kind === 'metrics' ? (
        <div className="app__page">
          <Suspense fallback={null}>
            <MetricsPage view={view} url={datapackage ? (metricsUrl ?? null) : undefined} />
          </Suspense>
        </div>
      ) : (
        <SidePanel
          label={
            selection?.kind === 'edit'
              ? 'Edit details'
              : selection
                ? 'Place details'
                : view.kind === 'map'
                  ? 'Legend'
                  : view.kind === 'sources'
                    ? 'Sources'
                    : view.kind === 'about'
                      ? 'About OSMDiffs'
                      : filter
                      ? `${filterLabel} on the map`
                      : 'Spider statistics'
          }
          onClose={selection ? () => select(undefined) : view.kind === 'map' ? undefined : closeView}
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed((c) => !c)}
          footer={
            footerRecord ? (
              <EditActions key={footerRecord.id} record={footerRecord} osm={editOsm} plan={plan} disabled={draft.open !== undefined} onCheck={editOsm.status === 'recorded' && !editOsm.unchecked ? checkOsm : undefined} />
            ) : undefined
          }
          openHeight={!selection && (view.kind === 'about' || view.kind === 'sources') ? 'full' : 'half'}
        >
          {selection?.kind === 'edit' ? (
            <>
              {filter && <BackToKey label={filterLabel} edits={keyCollection?.features.length ?? filterEntry?.edits} />}
              <EditDetail
                key={selection.id}
                detail={editDetail}
                osm={editOsm}
                keyIndex={loadedIndex}
                draft={draft}
              />
            </>
          ) : selection?.kind === 'osm' ? (
            <LegacyStatus state={legacy} />
          ) : selection ? (
            <>
              {filter && <BackToKey label={filterLabel} edits={keyCollection?.features.length ?? filterEntry?.edits} />}
              <ContextDetail
                detail={contextDetail}
                osm={editOsm}
                keyIndex={loadedIndex}
                correction={correction}
                draft={draft}
              />
            </>
          ) : view.kind === 'map' ? (
            <>
              {editsAvailable ? (
                <EditsLegend counts={editsTiles ? counts : undefined} hidden={hiddenClasses} onToggle={toggleClass} />
              ) : (
                <p className="detail__status">This week’s data has no map of suggested edits.</p>
              )}
              <DataAge bom={bom} buildVersion={datapackage?.version} />
            </>
          ) : view.kind === 'sources' ? (
            <SourcesPage state={bom} buildVersion={datapackage?.version} />
          ) : view.kind === 'about' ? (
            <AboutPage />
          ) : (
            <SpiderViews
              view={view}
              state={stats}
              conflatedUrl={conflatedUrl}
              onZoomTo={zoomTo}
              keyIndex={loadedIndex}
              trend={
                filter && metricsUrl && (
                  <Suspense fallback={null}>
                    <MetricsTrend url={metricsUrl} kind={filter.kind} keyId={filter.key} name={filterLabel} />
                  </Suspense>
                )
              }
              summary={
                filter && (
                  <>
                    <KeySummary kind={filter.kind} keyId={filter.key} index={keyIndex} edits={keyEdits} />
                    {keyEdits.status !== 'missing' && keyEdits.status !== 'error' && (
                      <EditsLegend
                        counts={keyData ? counts : undefined}
                        hidden={hiddenClasses}
                        onToggle={toggleClass}
                        only={keyClasses}
                      />
                    )}
                  </>
                )
              }
            />
          )}
        </SidePanel>
      )}

      <AppBar
        onMenuClick={() => setDrawerOpen(true)}
        search={
          byKeyUrl && !covered && (
            <KeySearch
              index={keyIndex}
              onWanted={() => setSearchUsed(true)}
              filter={filter && { ...filter, label: filterLabel }}
              extra={searchExtra}
            />
          )
        }
      />
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        buildVersion={datapackage?.version}
        view={view}
        hasMetrics={metricsUrl !== undefined}
      />

      {newVersion && (
        <button type="button" className="update-banner" onClick={() => window.location.reload()}>
          New data available — tap to reload
        </button>
      )}
    </div>
  );
}
