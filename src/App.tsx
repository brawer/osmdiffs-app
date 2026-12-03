// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import type * as maplibregl from 'maplibre-gl';
import type { Position } from 'geojson';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppBar from './components/AppBar.tsx';
import Drawer from './components/Drawer.tsx';
import SidePanel, { APP_BAR_PX, PEEK_PX } from './components/SidePanel.tsx';
import { conflationOverlay, SOURCE_ID } from './features/conflation/conflationOverlay.ts';
import FeatureDetail from './features/conflation/FeatureDetail.tsx';
import LegendCard from './features/conflation/LegendCard.tsx';
import { cameraCorrection } from './features/conflation/cameraCorrection.ts';
import { openConflatedTiles, useConflatedDetail } from './features/conflation/useConflatedDetail.ts';
import { countRendered, useInViewCounts } from './features/conflation/useInViewCounts.ts';
import EditsLegend from './features/edits/EditsLegend.tsx';
import { countEdits } from './features/edits/countEdits.ts';
import {
  editsOverlay,
  KEY_CONTEXT_SOURCE_ID,
  KEY_SOURCE_ID,
  SOURCE_ID as EDITS_SOURCE_ID,
} from './features/edits/editsOverlay.ts';
import KeySearch from './features/edits/KeySearch.tsx';
import KeySummary from './features/edits/KeySummary.tsx';
import { keyLabel } from './features/edits/keyLabel.ts';
import { useKeyEdits, useKeyIndex } from './features/edits/useEditsByKey.ts';
import MapSwitch from './components/MapSwitch.tsx';
import { useOsmElement, useOsmObject } from './features/conflation/useOsmElement.ts';
import EditActions from './features/edits/EditActions.tsx';
import ContextDetail from './features/edits/ContextDetail.tsx';
import EditDetail from './features/edits/EditDetail.tsx';
import { rememberContextFid, useContextDetail } from './features/edits/useContextDetail.ts';
import { outlineTarget, useOsmShape } from './features/edits/useOsmShape.ts';
import { rememberEdit, useEditDetail } from './features/edits/useEditDetail.ts';
import DataAge from './features/sources/DataAge.tsx';
import SourcesPage from './features/sources/SourcesPage.tsx';
import { useBom } from './features/sources/useBom.ts';
import SpiderViews from './features/spiders/SpiderViews.tsx';
import { useSpiderStats } from './features/spiders/useSpiderStats.ts';
import {
  DETAIL_ZOOM,
  MATCHED_LAYER,
  overviewFacts,
  SPIDER_CELLS_LAYER,
  selectionFor,
  type KnownRelation,
  type OverviewFacts,
  type Properties,
} from './lib/data/conflatedTiles.ts';
import { bboxBounds, type Bbox } from './lib/data/bbox.ts';
import { getResource, watchDatapackage, type DataPackage } from './lib/data/datapackage.ts';
import { collectionBbox, keysFromStats, type KeyKind } from './lib/data/editsByKey.ts';
import { classKey, CONTEXT_LAYER, EditsTiles, type ClassKey } from './lib/data/editsTiles.ts';
import { selectionToString, type Camera, type Route, type Selection } from './lib/route.ts';
import { getRoute, navigate, useRoute } from './lib/useRoute.ts';
import { useWideScreen } from './lib/useWideScreen.ts';
import MapView from './map/MapView.tsx';
import { setPaddingInPlace, type Padding } from './map/padding.ts';
import { addArchive } from './map/pmtiles.ts';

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

// Back to the plain map, where the camera is now: on the edits map,
// from one key's edits to all edits.
function closeView() {
  const { camera, map } = getRoute();
  const next: Route = map === 'edits' ? { map, view: { kind: 'map' } } : { view: { kind: 'map' } };
  navigate(camera ? { ...next, camera } : next);
}

// Where a clicked feature is. Below z13 a dot's geometry is snapped to a
// coarse tile grid, so the click itself is closer. At z13 and up, a click
// on an OpenStreetMap shape or a link counts as a click on its row, whose
// AllThePlaces point is found by the shared fid.
function clickedPosition(
  map: maplibregl.Map,
  feature: maplibregl.MapGeoJSONFeature,
  lngLat: maplibregl.LngLat,
): Position {
  if (map.getZoom() < DETAIL_ZOOM) return lngLat.toArray();
  const fid = feature.properties.fid;
  if (feature.properties.part !== 'atp' && typeof fid === 'number' && feature.sourceLayer) {
    const [atp] = map.querySourceFeatures(SOURCE_ID, {
      sourceLayer: feature.sourceLayer,
      filter: ['all', ['==', ['get', 'fid'], fid], ['==', ['get', 'part'], 'atp']],
    });
    if (atp?.geometry.type === 'Point') return atp.geometry.coordinates;
  }
  return feature.geometry.type === 'Point' ? feature.geometry.coordinates : lngLat.toArray();
}

// A click on an edit's dot or icon. In the detail tiles, from z13 on, the
// dot carries the edit's id, as it does in a key's GeoJSON. An overview
// dot doesn't, nor does one from a key's tiles, so the edit is looked up
// as the nearest of its kind in the detail tiles; if there is none, the
// map zooms in instead. `spider` is the spider the map is filtered to.
function clickEdit(
  map: maplibregl.Map,
  feature: maplibregl.MapGeoJSONFeature,
  tiles: EditsTiles | null,
  spider: string | undefined,
) {
  const props = feature.properties;
  const at = feature.geometry.type === 'Point' ? (feature.geometry.coordinates as [number, number]) : undefined;
  if (!at) return;
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  // A place that led to no edit: in the detail, its dot has its spider;
  // in a spider's GeoJSON, its fid, which the panel looks up; in the
  // overview or a key's tiles, it is looked up like an edit.
  if (feature.sourceLayer === CONTEXT_LAYER || feature.source === KEY_CONTEXT_SOURCE_ID) {
    const ownSpider = str(props.spider) ?? (typeof props.fid === 'number' ? spider : undefined);
    if (ownSpider) {
      const selection: Selection = { kind: 'atp', spider: ownSpider, lng: at[0], lat: at[1] };
      if (typeof props.fid === 'number') rememberContextFid(selection, props.fid);
      select(selection);
      return;
    }
    tiles?.lookupContext(at, { kind: str(props.kind), class: str(props.class), spider }).then(
      (record) => {
        if (!record?.spider) {
          map.easeTo({ center: at, zoom: Math.max(map.getZoom() + 3, 13) });
          return;
        }
        const [lng, lat] = record.position as [number, number];
        select({ kind: 'atp', spider: record.spider, lng, lat });
      },
      (err: unknown) => console.error('Failed to look up the place:', err),
    );
    return;
  }
  if (typeof props.id === 'string') {
    select({ kind: 'edit', id: props.id, lng: at[0], lat: at[1] });
    return;
  }
  if (!tiles) return;
  const hint = { action: str(props.action), class: str(props.class), icon: str(props.icon), spider };
  tiles.lookup(at, { hint }).then(
    (record) => {
      if (!record) {
        map.easeTo({ center: at, zoom: Math.max(map.getZoom() + 3, 13) });
        return;
      }
      rememberEdit(tiles, record);
      const [lng, lat] = record.position as [number, number];
      select({ kind: 'edit', id: record.id, lng, lat });
    },
    (err: unknown) => console.error('Failed to look up the edit:', err),
  );
}

// Inside a filter, the pill above a selected edit that goes back to the
// key's edits, keeping the filter.
function BackToKey({ label, edits }: { label: string; edits: number | undefined }) {
  return (
    <button type="button" className="key-pill" onClick={() => select(undefined)}>
      ‹ {label}
      {edits !== undefined && ` · ${new Intl.NumberFormat().format(edits)} ${edits === 1 ? 'edit' : 'edits'}`}
    </button>
  );
}

// Where the page was opened: a shared link to a spider page with a camera
// keeps that camera instead of moving to the spider's features.
const initialRoute = getRoute();

interface Clicked {
  key: string;
  facts: OverviewFacts;
  position: Position;
}

export default function App() {
  const route = useRoute();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [datapackage, setDatapackage] = useState<DataPackage | null>(null);
  const [newVersion, setNewVersion] = useState(false);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<KnownRelation>>(new Set());
  const [hiddenClasses, setHiddenClasses] = useState<ReadonlySet<ClassKey>>(new Set());
  const [showContext, setShowContext] = useState(false);
  const [clicked, setClicked] = useState<Clicked | null>(null);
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

  const tilesUrl = datapackage ? getResource(datapackage, 'conflated-tiles')?.url : undefined;
  const tiles = useMemo(() => (tilesUrl ? openConflatedTiles(tilesUrl) : null), [tilesUrl]);
  const editsUrl = datapackage ? getResource(datapackage, 'edits-tiles')?.url : undefined;
  const editsTiles = useMemo(() => (editsUrl ? openEditsTiles(editsUrl) : null), [editsUrl]);
  // Which map is shown. The edits map needs edits.pmtiles, which older
  // releases don't have; until the release is known, it may.
  const editsAvailable = datapackage === null || editsUrl !== undefined;
  const onEdits = route.map === 'edits';

  // On the edits map, a spider or a Wikidata ID filters it to its edits,
  // from edits-by-key.zip (osmdiffs-app#54). Its index is loaded once
  // something needs it: the search field, a filter, or a link with a
  // count in a panel.
  const byKeyUrl = datapackage ? getResource(datapackage, 'edits-by-key')?.url : undefined;
  const filter: { kind: KeyKind; key: string } | undefined = !onEdits
    ? undefined
    : route.view.kind === 'spider'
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
      route.view.kind === 'wikidata' ||
      (onEdits && route.selection !== undefined),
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
  const click = clicked && clicked.key === selectionKey ? clicked : null;
  const onExact = useCallback(
    (exact: Selection) => {
      // The click that led here still describes the same place.
      setClicked((c) => (c && c.key === selectionKey ? { ...c, key: selectionToString(exact) } : c));
      select(exact, { replace: true });
    },
    [selectionKey],
  );
  // Each map looks up its own kind of item.
  const matchSelection = onEdits ? undefined : selection;
  const detail = useConflatedDetail(tiles, map, matchSelection, click?.position, onExact);
  const osmElement = useOsmElement(matchSelection);
  const editDetail = useEditDetail(editsTiles, onEdits ? selection : undefined);
  const editRecord = editDetail.status === 'ready' ? editDetail.record : undefined;
  // On the edits map, an AllThePlaces place is one that led to no edit.
  const contextDetail = useContextDetail(editsTiles, tiles, onEdits ? selection : undefined);
  const contextRecord = contextDetail.status === 'ready' ? contextDetail.record : undefined;
  const contextRow = contextDetail.status === 'ready' ? contextDetail.row : undefined;
  const editOsm = useOsmObject(editRecord?.osm ?? contextRecord?.osm);
  // The element the selected item is about, or the place it lies inside,
  // outlined with its live shape (osmdiffs-app#60).
  const outlined = outlineTarget(editRecord ?? contextRecord);
  const outlineShape = useOsmShape(outlined?.ref);
  const outlineHost = outlined?.host;
  const outline = useMemo(
    () => (outlineShape && outlineHost !== undefined ? { shape: outlineShape, host: outlineHost } : undefined),
    [outlineShape, outlineHost],
  );
  const counts = useInViewCounts(map, onEdits ? countEdits : countRendered);

  const firstRecord = detail.status === 'ready' ? detail.records[0] : undefined;

  const selectedPosition: Position | undefined =
    (selection && onEdits && selection.kind !== 'osm' ? [selection.lng, selection.lat] : undefined) ??
    firstRecord?.atpPosition ??
    click?.position ??
    (selection?.kind === 'atp' ? [selection.lng, selection.lat] : undefined);
  const [selLng, selLat] = selectedPosition ?? [];
  const selRelation = firstRecord?.relation ?? click?.facts.relation;
  const selFids = detail.status === 'ready' ? detail.records.flatMap((r) => (r.fid === undefined ? [] : [r.fid])) : [];
  const selFidsKey = selFids.join(',');
  const selImportance = click?.facts.importance;

  const view = route.view;
  // A spider page over the matches map; on the edits map, a spider is a
  // filter.
  const spider = !onEdits && view.kind === 'spider' ? view.spider : undefined;
  // Also for an unmatched place, which may be of a spider whose positions
  // look copied from Google Maps, and for the search field, which finds
  // spiders and brands without edits in it (osmdiffs-app#67).
  const stats = useSpiderStats(
    datapackage,
    (!onEdits && view.kind !== 'map' && view.kind !== 'sources') ||
      selRelation === 'missing_in_osm' ||
      (searchUsed && keyIndex.status !== 'idle' && keyIndex.status !== 'loading'),
    !onEdits && (view.kind === 'spiders' || view.kind === 'spider'),
  );
  const selStats =
    firstRecord && stats.status === 'ready'
      ? stats.file.spiders.find((s) => s.spider === firstRecord.spider)
      : undefined;
  const correction = cameraCorrection(firstRecord, selStats);
  const correctionKey = correction ? JSON.stringify(correction) : '';
  const statsFile = stats.status === 'ready' ? stats.file : undefined;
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
  // visible; later changes leave the map where it is on screen.
  const padLeft = wide && !collapsed ? PANEL_WIDTH_PX : 0;
  const padBottom = wide ? 0 : PEEK_PX;
  const paddedMap = useRef<maplibregl.Map | null>(null);
  useEffect(() => {
    if (!map) return;
    const padding: Padding = { top: 0, right: 0, bottom: padBottom, left: padLeft };
    if (paddedMap.current === map) {
      setPaddingInPlace(map, padding);
    } else {
      paddedMap.current = map;
      map.setPadding(padding);
    }
  }, [map, padLeft, padBottom]);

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

  // On a spider page, show the spider's features: fit the map to its box,
  // once the statistics are there. A shared link with a camera keeps it.
  const spiderBbox =
    spider && stats.status === 'ready' ? stats.file.spiders.find((s) => s.spider === spider)?.bbox : undefined;
  const fittedSpider = useRef(
    initialRoute.view.kind === 'spider' && initialRoute.camera ? initialRoute.view.spider : undefined,
  );
  useEffect(() => {
    if (!spider) fittedSpider.current = undefined;
    if (!spider || !spiderBbox || !map || fittedSpider.current === spider) return;
    fittedSpider.current = spider;
    zoomTo(spiderBbox);
  }, [map, spider, spiderBbox, zoomTo]);

  // On a map filtered to one key, show its features: fit the map to them
  // once they have loaded, unless the route came with a camera, as a
  // shared link or Back does.
  const [fitPending, setFitPending] = useState(filterId && !route.camera ? filterId : '');
  const [lastFilter, setLastFilter] = useState(filterId);
  if (lastFilter !== filterId) {
    setLastFilter(filterId);
    setFitPending(filterId && !route.camera ? filterId : '');
  }
  const fittedKey = useRef('');
  useEffect(() => {
    if (!filterId) fittedKey.current = '';
    if (!map || !keyData || fitPending !== filterId || fittedKey.current === filterId) return;
    fittedKey.current = filterId;
    const bbox = keyData.format === 'geojson' ? collectionBbox(keyData.collection) : keyData.bbox;
    if (bbox) zoomTo(bbox);
  }, [map, keyData, fitPending, filterId, zoomTo]);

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
  // map; and a panel shown again covers the left side. Otherwise the map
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

  const conflation = useMemo(
    () =>
      tiles
        ? conflationOverlay({
            sourceUrl: tiles.sourceUrl,
            hidden,
            selection: getRoute().selection,
            selectedPosition: selLng !== undefined && selLat !== undefined ? [selLng, selLat] : undefined,
            selectedRelation: selRelation,
            selectedFids: selFids,
            selectedImportance: selImportance,
            spider,
            correction,
          })
        : null,
    // The selection and its fids are compared by value, through keys.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tiles, hidden, selectionKey, selLng, selLat, selRelation, selFidsKey, selImportance, spider, correctionKey],
  );
  const edits = useMemo(
    () =>
      editsTiles
        ? editsOverlay({
            sourceUrl: editsTiles.sourceUrl,
            spriteUrl: `${window.location.origin}/sprites/edits`,
            hidden: hiddenClasses,
            showContext,
            filter: filterId ? { data: keyData } : undefined,
            selected:
              onEdits && selLng !== undefined && selLat !== undefined
                ? contextRecord
                  ? {
                      position: [selLng, selLat],
                      // A matched place's dot is at OpenStreetMap's feature.
                      atpPosition: contextRecord.kind === 'matched' ? contextRow?.atpPosition : undefined,
                      action: contextRecord.kind === 'matched' ? 'modify' : 'create',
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
      showContext,
      onEdits,
      selLng,
      selLat,
      editRecord,
      contextRecord,
      contextRow,
      filterId,
      keyData,
      outline,
    ],
  );
  const overlay = onEdits ? edits : conflation;

  const onCameraChange = useCallback((camera: Camera) => {
    navigate({ ...getRoute(), camera }, { replace: true });
  }, []);

  const onMapClick = useCallback(
    (feature: maplibregl.MapGeoJSONFeature | undefined, lngLat: maplibregl.LngLat) => {
      if (!feature || !map) {
        select(undefined);
        return;
      }
      if (feature.source === EDITS_SOURCE_ID || feature.source === KEY_SOURCE_ID || feature.source === KEY_CONTEXT_SOURCE_ID) {
        clickEdit(map, feature, editsTiles, filterSpider);
        return;
      }
      // A spider's cell stands for many places: zoom in until its places
      // part, which at three zooms deeper fill about the screen.
      if (feature.sourceLayer === SPIDER_CELLS_LAYER) {
        const z = typeof feature.properties.z === 'number' ? feature.properties.z : Math.floor(map.getZoom());
        const center = feature.geometry.type === 'Point' ? (feature.geometry.coordinates as [number, number]) : lngLat;
        map.easeTo({ center, zoom: Math.max(map.getZoom(), z + 3) });
        return;
      }
      const facts = overviewFacts(feature.properties as Properties);
      // A matched row's AllThePlaces point, at z13 and up, doesn't carry
      // the OpenStreetMap ID; its sibling features with the same fid do.
      const fid = feature.properties.fid;
      if (facts.relation === 'same' && !facts.osm && typeof fid === 'number') {
        const [sibling] = map.querySourceFeatures(SOURCE_ID, {
          sourceLayer: MATCHED_LAYER,
          filter: ['all', ['==', ['get', 'fid'], fid], ['has', 'osm:id']],
        });
        const osm = sibling && overviewFacts(sibling.properties as Properties).osm;
        if (osm) facts.osm = osm;
      }
      const position = clickedPosition(map, feature, lngLat);
      const next = selectionFor(facts, position);
      setClicked({ key: selectionToString(next), facts, position });
      select(next);
    },
    [map, editsTiles, filterSpider],
  );

  const toggleRelation = useCallback((relation: KnownRelation) => setHidden((h) => toggled(h, relation)), []);
  const toggleClass = useCallback((key: ClassKey) => setHiddenClasses((h) => toggled(h, key)), []);

  // Escape closes the drawer, or else the panel.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (drawerOpen) setDrawerOpen(false);
      else if (getRoute().selection) select(undefined);
      else if (getRoute().view.kind !== 'map') closeView();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  return (
    <div className={`app ${collapsed ? 'app--panel-collapsed' : ''}`}>
      <div className="app__map">
        <MapView
          initialCamera={route.camera}
          onCameraChange={onCameraChange}
          overlay={overlay}
          onClick={onMapClick}
          onMapReady={setMap}
        />
      </div>

      <SidePanel
        label={
          selection?.kind === 'edit'
            ? 'Edit details'
            : selection && onEdits
              ? 'Place details'
            : selection
              ? 'Place details'
            : filter
              ? `Edits of ${filterLabel}`
            : view.kind === 'map'
              ? 'Legend'
              : view.kind === 'sources'
                ? 'Sources'
                : 'Spider statistics'
        }
        // A filter is cleared from its chip in the search field.
        onClose={selection ? () => select(undefined) : view.kind === 'map' || filter ? undefined : closeView}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((c) => !c)}
        footer={selection?.kind === 'edit' && editRecord ? <EditActions record={editRecord} osm={editOsm} /> : undefined}
      >
        {selection?.kind === 'edit' ? (
          <>
            {filter && <BackToKey label={filterLabel} edits={keyCollection?.features.length ?? filterEntry?.edits} />}
            <EditDetail key={selection.id} detail={editDetail} osm={editOsm} wide={wide} keyIndex={loadedIndex} />
          </>
        ) : selection && onEdits ? (
          <ContextDetail detail={contextDetail} osm={editOsm} keyIndex={loadedIndex} />
        ) : selection ? (
          <FeatureDetail
            selection={selection}
            facts={click?.facts}
            detail={detail}
            correction={correction}
            osm={osmElement}
          />
        ) : view.kind === 'map' ? (
          <>
            {editsAvailable && <MapSwitch current={onEdits ? 'edits' : 'matches'} />}
            {!onEdits ? (
              <LegendCard counts={tiles ? counts : undefined} hidden={hidden} onToggle={toggleRelation} />
            ) : editsAvailable ? (
              <EditsLegend
                counts={editsTiles ? counts : undefined}
                hidden={hiddenClasses}
                onToggle={toggleClass}
                showContext={showContext}
                onToggleContext={() => setShowContext((s) => !s)}
              />
            ) : (
              <p className="detail__status">This week’s data has no map of suggested edits.</p>
            )}
            <DataAge bom={bom} buildVersion={datapackage?.version} />
          </>
        ) : filter ? (
          <>
            <MapSwitch current="edits" />
            <KeySummary kind={filter.kind} keyId={filter.key} index={keyIndex} edits={keyEdits} />
            {keyEdits.status !== 'missing' && keyEdits.status !== 'error' && (
              <EditsLegend
                counts={keyData ? counts : undefined}
                hidden={hiddenClasses}
                onToggle={toggleClass}
                showContext={(filterEntry?.context ?? 0) > 0}
                only={keyClasses}
              />
            )}
          </>
        ) : view.kind === 'sources' ? (
          <SourcesPage state={bom} buildVersion={datapackage?.version} />
        ) : (
          <SpiderViews view={view} state={stats} conflatedUrl={conflatedUrl} onZoomTo={zoomTo} keyIndex={loadedIndex} />
        )}
      </SidePanel>

      <AppBar
        onMenuClick={() => setDrawerOpen(true)}
        search={
          byKeyUrl && (
            <KeySearch
              index={keyIndex}
              onWanted={() => setSearchUsed(true)}
              map={onEdits ? 'edits' : 'matches'}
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
      />

      {newVersion && (
        <button type="button" className="update-banner" onClick={() => window.location.reload()}>
          New data available — tap to reload
        </button>
      )}
    </div>
  );
}
