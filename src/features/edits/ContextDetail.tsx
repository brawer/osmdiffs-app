// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The panel for a place from AllThePlaces that led to no edit, from the
// map's `context` layer (osmdiffs-app#52): why there is no edit, the
// OpenStreetMap element it matched or the place it would be in, its
// AllThePlaces tags, and where it comes from. For
// a matched place, the tags are side by side with those of the element
// as it is now on OpenStreetMap (osmdiffs-app#61), as on the matches map
// before. OpenStreetMap comes first there, and its name is the title,
// since the element on OpenStreetMap is what a reader looks at; a small
// legend mark before each source's name is drawn like its marker on the
// map, so a reader can tell which of the two markers is which. Each
// source's name at the top of the contact card links to the place
// there, with the element's version or the distance under it. Without
// OpenStreetMap's tags, the card lists AllThePlaces' alone.

import { useEffect } from 'react';
import Link from '../../components/Link.tsx';
import { toSpider } from '../../components/linkTo.ts';
import type { KeyIndex } from '../../lib/data/editsByKey.ts';
import type { CameraCorrection } from '../conflation/cameraCorrection.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { relationLabel } from '../conflation/relations.ts';
import { classLabel } from './classes.ts';
import { formatMeters } from './format.ts';
import IconDisc from './IconDisc.tsx';
import NoEditReason from './NoEditReason.tsx';
import { OsmVersion, SourceLabel, type SourceHead } from './SourceLabel.tsx';
import { atpMapUrl, osmLink, osmUrl, sourceName, spiderLabel } from './sourceLinks.ts';
import ContactCard from './ContactCard.tsx';
import type { SheetDraft } from './useSheetDraft.ts';
import { sheetRows } from './sheetRows.ts';
import { streetLevelPages } from './verify.ts';
import { qidsIn } from './tagDiff.ts';
import type { ContextDetailState } from './useContextDetail.ts';
import { useWikidataLabels } from './useWikidataLabels.ts';
import { contextStatus } from './status.ts';
import StatusBox from './StatusBox.tsx';
import { plain } from './words.ts';

const NO_DECISIONS = {};
const NO_KEYS: ReadonlySet<string> = new Set();

// The OpenStreetMap side of a matched place's tags, or why there is none.
function osmSide(osm: OsmElementState): { tags: Record<string, string> | undefined; note?: string } {
  switch (osm.status) {
    case 'found':
    case 'recorded':
      return { tags: osm.tags };
    case 'deleted':
      // The status box says so.
      return { tags: undefined };
    case 'loading':
      return { tags: undefined, note: 'Loading its tags from OpenStreetMap…' };
    case 'error':
      return { tags: undefined, note: 'Couldn’t load its tags from OpenStreetMap. Try again later.' };
    case 'idle':
      return { tags: undefined };
  }
}

interface ContextDetailProps {
  detail: ContextDetailState;
  osm: OsmElementState;
  keyIndex?: KeyIndex | undefined;
  // For a place whose position looks copied from Google Maps: a warning
  // if it may be off, and AllThePlaces's own pin if it was moved.
  correction?: CameraCorrection | undefined;
  // The mapper's decisions on the tag sheet; without them, it can't be
  // edited.
  draft?: SheetDraft | undefined;
}

export default function ContextDetail({ detail, osm, keyIndex, correction, draft }: ContextDetailProps) {
  const record = detail.status === 'ready' ? detail.record : undefined;
  const row = detail.status === 'ready' ? detail.row : undefined;
  const atpTags = row?.atpTags ?? {};
  const side = record?.kind === 'matched' && record.osm ? osmSide(osm) : undefined;
  const labelOf = useWikidataLabels(
    [...Object.values(atpTags), ...Object.values(side?.tags ?? {})].flatMap(qidsIn),
    keyIndex,
  );

  // A matched place's tags side by side, which the mapper can edit; the
  // footer plans from the same lines.
  const rowsOfSheet =
    record?.kind === 'matched' && record.osm && side?.tags && Object.keys(atpTags).length > 0
      ? sheetRows([], side.tags, atpTags)
      : undefined;
  const setRows = draft?.setRows;
  const signature = JSON.stringify(rowsOfSheet ?? null);
  useEffect(() => {
    setRows?.(JSON.parse(signature) ?? undefined);
  }, [setRows, signature]);

  if (!record) {
    return (
      <article className="edit">
        {detail.status === 'loading' && <p className="edit__status">Loading the place…</p>}
        {detail.status === 'unavailable' && <p className="edit__status">This place is gone from this week’s data.</p>}
        {detail.status === 'error' && <p className="edit__status">Couldn’t load the place. Try again later.</p>}
      </article>
    );
  }

  const matched = record.kind === 'matched';
  // OpenStreetMap's name first for a matched place: as it is now, else
  // as it was when the pipeline ran.
  const osmTags = side?.tags ?? row?.osmTags ?? {};
  const atpName = record.name ?? record.brand ?? row?.atpTags.name ?? row?.atpTags.brand;
  const name =
    (matched ? (osmTags.name ?? osmTags.brand ?? atpName) : (atpName ?? side?.tags?.name ?? side?.tags?.brand)) ??
    classLabel(record.class);
  const mark = { class: record.class, icon: record.icon };
  const source = record.spider ? { spider: record.spider, spiderName: record.spiderName } : undefined;
  const changed = record.osm?.version !== undefined && osm.status === 'found' && osm.version !== record.osm.version;
  // A matched place whose tags are compared names both sources in the
  // table's head, so the facts don't name them again.
  const compared = matched && record.osm !== undefined && side?.tags !== undefined;
  const atpHead: SourceHead = {
    name: sourceName(atpTags.brand ?? record.brand, source ? [source] : [], keyIndex?.spider),
    // AllThePlaces's own pin, before any camera correction.
    href: atpMapUrl(correction?.kind === 'moved' ? correction.published : (row?.atpPosition ?? record.position)),
    title: 'This spot on the AllThePlaces map',
    note: compared ? (row?.offsetMeters !== undefined ? `${formatMeters(row.offsetMeters)} away` : 'At the same spot') : undefined,
  };
  const osmHead: SourceHead | undefined =
    compared && record.osm
      ? {
          ...osmLink(record.osm),
          note: record.osm.version !== undefined && <OsmVersion version={record.osm.version} live={osm} />,
        }
      : undefined;
  return (
    <article className="edit">
      <header className="edit__head">
        <IconDisc record={{ class: record.class, icon: record.icon }} atp={!matched} />
        <h2 className="edit__title">{name}</h2>
      </header>
      <StatusBox lines={contextStatus(record, osm, correction, record.brand ?? row?.atpTags.brand ?? atpName)} />
      <NoEditReason record={record} stale={changed || osm.status === 'deleted'} />
      <dl className="edit__facts">
        {record.osm && !compared && (
          <>
            <dt>{matched ? <SourceLabel mark={mark} atp={false} /> : 'OpenStreetMap'}</dt>
            <dd>
              <a href={osmUrl(record.osm)} target="_blank" rel="noreferrer">
                {record.osm.type}/{record.osm.id}
              </a>
              {record.osm.version !== undefined && <> · version {record.osm.version}</>}
              {osm.status === 'found' && !changed && <span className="edit__current"> ✓&nbsp;current</span>}
              {changed && <span className="edit__faint"> (version {osm.version} now)</span>}
              {osm.status === 'deleted' && <span className="edit__faint"> (deleted since)</span>}
            </dd>
          </>
        )}
        {record.host && (
          <>
            <dt>Inside</dt>
            <dd>
              <a href={osmUrl(record.host)} target="_blank" rel="noreferrer">
                {record.host.name ?? `${record.host.type}/${record.host.id}`}
              </a>
            </dd>
          </>
        )}
        {matched && record.osm && !compared && (
          <>
            <dt>
              <SourceLabel mark={mark} atp />
            </dt>
            <dd>{row?.offsetMeters !== undefined ? `${formatMeters(row.offsetMeters)} away` : 'At the same spot'}</dd>
          </>
        )}
        {!matched && row?.atpPosition && correction?.kind !== 'guessed' && (
          <>
            {/* OpenStreetMap lacks the place here, or it would have
                matched; photos may show what is there. A place that may
                lie elsewhere has them in its warning, for that spot. */}
            <dt>Photos</dt>
            <dd>
              {streetLevelPages(row.atpPosition).map((page, i) => (
                <span key={page.url}>
                  {i > 0 && ' · '}
                  <a href={page.url} target="_blank" rel="noreferrer">
                    {page.site}
                  </a>
                </span>
              ))}
            </dd>
          </>
        )}
      </dl>
      <section className="edit__section">
        {side?.note && <p className="edit__status">{side.note}</p>}
        {rowsOfSheet && osmHead ? (
          <ContactCard
            rows={rowsOfSheet}
            decisions={draft?.decisions ?? NO_DECISIONS}
            reviewed={draft?.reviewed}
            open={draft?.open}
            onOpen={draft?.setOpen}
            onDecide={draft?.decide}
            onReview={draft?.review}
            mark={mark}
            osmHead={osmHead}
            atpHead={atpHead}
            labelOf={labelOf}
            warnedKeys={NO_KEYS}
            addressLine={record.detail?.addressLine}
          />
        ) : Object.keys(atpTags).length > 0 ? (
          // Without OpenStreetMap's tags to compare with: AllThePlaces'
          // tags, as for a new place, to read only.
          <ContactCard
            rows={sheetRows([], {}, atpTags)}
            decisions={NO_DECISIONS}
            create
            mark={mark}
            osmHead={undefined}
            atpHead={atpHead}
            labelOf={labelOf}
            warnedKeys={NO_KEYS}
            addressLine={record.detail?.addressLine}
          />
        ) : (
          <p className="edit__status">
            {detail.status === 'ready' && detail.rowStatus === 'loading'
              ? 'Loading its tags…'
              : 'Its tags aren’t available here.'}
          </p>
        )}
      </section>
      {source && (
        <section className="edit__section">
          <h3 className="edit__section-title">
            <span>Source</span>
          </h3>
          <dl className="edit__source">
            <dt>Spider</dt>
            <dd title={source.spider}>
              <Link to={toSpider(source.spider)}>
                <bdi>{spiderLabel(source, keyIndex?.spider)}</bdi>
              </Link>
              {record.fetched && <>, fetched {record.fetched}</>}
            </dd>
            {(record.relation || record.distanceM !== undefined || record.rule) && (
              <>
                <dt>Match</dt>
                <dd>
                  {[
                    record.relation && relationLabel(record.relation),
                    record.distanceM !== undefined && `${formatMeters(record.distanceM)} apart`,
                    record.rule && `by ${plain(record.rule)}`,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </dd>
              </>
            )}
          </dl>
        </section>
      )}
    </article>
  );
}
