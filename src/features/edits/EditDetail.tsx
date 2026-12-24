// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The detail panel for a suggested edit (osmdiffs-app#52), top to bottom:
// the icon and name; the OpenStreetMap element, or the place a new one goes into;
// the status box with the warnings and what a live check found; the
// place's tags as a contact card (ContactCard), with what OpenStreetMap
// and the source say and what the edit does, or for a new place the tags
// it gets; and where the edit comes from. The footer with the editor
// links is rendered by the side panel, pinned to its bottom
// (EditActions).

import { useEffect } from 'react';
import Link from '../../components/Link.tsx';
import { toSpider } from '../../components/linkTo.ts';
import type { KeyIndex } from '../../lib/data/editsByKey.ts';
import type { ConflatedTiles } from '../../lib/data/conflatedTiles.ts';
import type { EditRecord, EditSource } from '../../lib/data/editsTiles.ts';
import { knownTags, type OsmElementState } from '../conflation/useOsmElement.ts';
import { publishedPosition } from '../conflation/cameraCorrection.ts';
import { relationLabel } from '../conflation/relations.ts';
import { classLabel } from './classes.ts';
import { formatDay, formatMeters } from './format.ts';
import IconDisc from './IconDisc.tsx';
import ContactCard from './ContactCard.tsx';
import type { SheetDraft } from './useSheetDraft.ts';
import { applyPlan, planOf, type Decisions } from './plan.ts';
import { atpFromChanges, osmFromChanges, sheetRows } from './sheetRows.ts';
import { OsmVersion, type SourceHead } from './SourceLabel.tsx';
import { atpMapUrl, osmLink, osmUrl, sourceName, spiderLabel } from './sourceLinks.ts';
import { qidsIn, tagRows } from './tagDiff.ts';
import { samePlaceSource, useEditAtp } from './useEditAtp.ts';
import type { EditDetailState } from './useEditDetail.ts';
import StatusBox from './StatusBox.tsx';
import { editStatus } from './status.ts';
import { useWikidataLabels } from './useWikidataLabels.ts';
import { plain, warningText } from './words.ts';

const NO_DECISIONS: Decisions = {};

// What to call the place: its name after the edit, or its brand, or what
// kind of place it is.
// The panel's title. In releases without details.zip, OpenStreetMap's tags
// come from its API a moment after the panel opens, so until then the
// title falls back on the name in the tiles, then on AllThePlaces' brand or name (its names are often
// a branch label, so the brand goes first), then on the changed tags.
function title(record: EditRecord, after: Record<string, string>, atp: Record<string, string> | undefined): string {
  return (
    after.name ??
    record.name ??
    atp?.brand ??
    atp?.name ??
    after.brand ??
    after.operator ??
    atp?.operator ??
    classLabel(record.class)
  );
}

interface FactsProps {
  record: EditRecord;
}

// The place a new one goes into.
function Facts({ record }: FactsProps) {
  return (
    <dl className="edit__facts">
      {record.host && (
        <>
          <dt>Inside</dt>
          <dd>
            <a href={osmUrl(record.host)} target="_blank" rel="noreferrer">
              {record.host.name ?? `${record.host.type}/${record.host.id}`}
            </a>
            {record.host.name && (
              <span className="edit__faint">
                {' '}
                ({record.host.type}/{record.host.id})
              </span>
            )}
          </dd>
        </>
      )}
    </dl>
  );
}

// Where the edit comes from, one line per source; the spider's ID and
// how it matched are the line's tooltip.
function Sources({ sources, keyIndex }: { sources: EditSource[]; keyIndex: KeyIndex | undefined }) {
  if (sources.length === 0) return null;
  return (
    <div className="edit__sources">
      {sources.map((s, i) => (
        <p
          key={i}
          title={
            [
              s.spider,
              s.relation && relationLabel(s.relation),
              s.distanceM !== undefined && `${formatMeters(s.distanceM)} apart`,
              s.rule && `by ${plain(s.rule)}`,
              s.atpRef && `ref ${s.atpRef}`,
            ]
              .filter(Boolean)
              .join(', ') || undefined
          }
        >
          From <Link to={toSpider(s.spider)}>
            <bdi>{spiderLabel(s, keyIndex?.spider)}</bdi>
          </Link>
          {s.fetched && <>, {formatDay(s.fetched)}</>}
        </p>
      ))}
    </div>
  );
}

interface EditDetailProps {
  detail: EditDetailState;
  // The element as it is now, or as the pipeline saw it, for a modify.
  osm: OsmElementState;
  // The index of edits-by-key.zip, for the names of spiders and brands.
  keyIndex?: KeyIndex | undefined;
  // conflated.pmtiles, for all AllThePlaces tags of the edit's place, in
  // releases without details.zip.
  conflated?: ConflatedTiles | null | undefined;
  // The mapper's decisions on the tag sheet; without them, it can't be
  // edited.
  draft?: SheetDraft | undefined;
}

// AllThePlaces' own pin on its map, before any correction of ours.
function atpHref(record: EditRecord): string {
  const at = record.atpPosition ?? record.position;
  return atpMapUrl(record.positionShiftDeg === undefined ? at : publishedPosition(at, record.positionShiftDeg));
}

// The head of the AllThePlaces column: a link to the AllThePlaces map
// where the place is, and how far it is from the element, or how many
// places there are when several sources make the edit. `brand` is the
// place's brand in AllThePlaces.
function atpHead(
  record: EditRecord,
  source: EditSource,
  brand: string | undefined,
  keyIndex: KeyIndex | undefined,
): SourceHead {
  const same = record.sources.filter((s) => s.relation !== 'located_in');
  const note =
    same.length > 1
      ? `${same.length} places`
      : source.distanceM !== undefined && source.distanceM >= 1
        ? `${formatMeters(source.distanceM)} away`
        : 'At the same spot';
  return {
    href: atpHref(record),
    title: 'This spot on the AllThePlaces map',
    name: sourceName(
      brand,
      same,
      keyIndex?.spider,
    ),
    note,
  };
}

// For a new place, the head of the source's side: a link to the
// AllThePlaces map where the place is, and the spiders that found it.
function createHead(record: EditRecord, keyIndex: KeyIndex | undefined): SourceHead {
  const same = record.sources.filter((s) => s.relation !== 'located_in');
  return {
    href: atpHref(record),
    title: 'This spot on the AllThePlaces map',
    name: sourceName(
      atpFromChanges(record.changes).brand,
      same.length > 0 ? same : record.sources,
      keyIndex?.spider,
    ),
  };
}

// The head of the OpenStreetMap column: a link to the element, and its
// version, checked against the live one.
function osmHead(element: NonNullable<EditRecord['osm']>, live: OsmElementState): SourceHead {
  return {
    ...osmLink(element),
    note: element.version !== undefined && <OsmVersion version={element.version} live={live} />,
  };
}

export default function EditDetail({ detail, osm, keyIndex, conflated, draft }: EditDetailProps) {
  const record = detail.status === 'ready' ? detail.record : undefined;
  const atp = useEditAtp(conflated ?? null, record);
  // A new place's tags are those of the edit.
  const atpTags =
    record?.detail && record.action !== 'create'
      ? record.detail.atpTags
      : atp.status === 'done'
        ? atp.row?.atpTags
        : undefined;
  const live = knownTags(osm);
  const rows = record ? tagRows(record.changes, record.action === 'create' ? undefined : live) : [];
  const qids = record
    ? [
        ...record.changes.flatMap((c) => [...qidsIn(c.old), ...qidsIn(c.new), ...qidsIn(c.atp)]),
        ...Object.values(live ?? {}).flatMap((v) => qidsIn(v)),
        ...Object.values(atpTags ?? {}).flatMap((v) => qidsIn(v)),
      ]
    : [];
  const labelOf = useWikidataLabels(qids, keyIndex);
  const source = record && record.action !== 'create' ? samePlaceSource(record) : undefined;
  // A new place's lines have no OpenStreetMap side, and the source's
  // side holds the tags the edit gives it.
  const rowsOfSheet = !record
    ? undefined
    : record.action === 'create'
      ? sheetRows(rows, {}, atpFromChanges(record.changes))
      : record.osm
        ? sheetRows(rows, live ?? osmFromChanges(record.changes), source ? (atpTags ?? atpFromChanges(record.changes)) : undefined)
        : undefined;
  const decisions = draft?.decisions ?? NO_DECISIONS;
  // The footer plans from the same lines.
  const setRows = draft?.setRows;
  const signature = JSON.stringify(rowsOfSheet ?? null);
  useEffect(() => {
    setRows?.(JSON.parse(signature) ?? undefined);
  }, [setRows, signature]);

  if (!record) {
    return (
      <article className="edit">
        {detail.status === 'loading' && <p className="edit__status">Loading the edit…</p>}
        {detail.status === 'unavailable' && (
          <p className="edit__status">This edit is gone from this week’s data. Its place may have been fixed already.</p>
        )}
        {detail.status === 'error' && <p className="edit__status">Couldn’t load the edit. Try again later.</p>}
      </article>
    );
  }

  const create = record.action === 'create';
  const before = create ? {} : (live ?? osmFromChanges(record.changes));
  const after = applyPlan(before, planOf(rowsOfSheet ?? [], decisions));
  const sourceHead = create ? createHead(record, keyIndex) : source ? atpHead(record, source, atpTags?.brand, keyIndex) : undefined;
  const warned = new Set(record.warnings.flatMap((w) => warningText(w, undefined).key ?? []));
  return (
    <article className="edit">
      <header className="edit__head">
        <IconDisc record={record} />
        <h2 className="edit__title">{title(record, after, atpTags)}</h2>
      </header>
      <StatusBox lines={editStatus(record, osm)} />
      <Facts record={record} />
      {record.osm && osm.status === 'loading' && <p className="edit__status">Checking OpenStreetMap…</p>}
      {rowsOfSheet && (create || (record.osm && osm.status !== 'deleted')) && (
        <section className="edit__section">
          <ContactCard
            rows={rowsOfSheet}
            decisions={decisions}
            reviewed={draft?.reviewed}
            open={draft?.open}
            onOpen={draft?.setOpen}
            onDecide={draft?.decide}
            onReview={draft?.review}
            create={create}
            mark={record}
            osmHead={record.osm && osmHead(record.osm, osm)}
            atpHead={sourceHead}
            labelOf={labelOf}
            warnedKeys={warned}
            addressLine={record.detail?.addressLine}
          />
        </section>
      )}
      <Sources sources={record.sources} keyIndex={keyIndex} />
    </article>
  );
}
