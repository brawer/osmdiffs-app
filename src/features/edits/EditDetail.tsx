// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The detail panel for a suggested edit (osmdiffs-app#52), top to bottom:
// the icon and name with the action and topics; the store page as the
// evidence; the OpenStreetMap element, or the place a new one goes into;
// the status box with the warnings and what a live check found; for a
// modify, the tag sheet: the element's tags beside the AllThePlaces
// place's, with what the edit does on each row's edge (EditSheet), or
// for a new place its tags; and where the edit comes from. The footer with the editor links is rendered by the side
// panel, pinned to its bottom (EditActions).

import { Fragment } from 'react';
import Link from '../../components/Link.tsx';
import { toSpider } from '../../components/linkTo.ts';
import type { KeyIndex } from '../../lib/data/editsByKey.ts';
import type { ConflatedTiles } from '../../lib/data/conflatedTiles.ts';
import type { EditRecord, EditSource } from '../../lib/data/editsTiles.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { relationLabel } from '../conflation/relations.ts';
import { CLASS_LABELS } from './classes.ts';
import { formatMeters, splitUrl } from './format.ts';
import IconDisc from './IconDisc.tsx';
import KeyEditsLink from './KeyEditsLink.tsx';
import BreakableKey from '../../components/BreakableKey.tsx';
import EditSheet from './EditSheet.tsx';
import { atpFromChanges, osmFromChanges, sheetRows } from './sheetRows.ts';
import { OsmVersion, type SourceHead } from './SourceLabel.tsx';
import { atpMapUrl, osmLink, osmUrl } from './sourceLinks.ts';
import { TagValue, type LabelOf } from './TagDiff.tsx';
import { qidsIn, tagRows, tagsAfter, type TagRow } from './tagDiff.ts';
import { samePlaceSource, useEditAtp } from './useEditAtp.ts';
import type { EditDetailState } from './useEditDetail.ts';
import StatusBox from './StatusBox.tsx';
import { editStatus } from './status.ts';
import { useWikidataLabels } from './useWikidataLabels.ts';
import { plain, warningText } from './words.ts';

// The live tags, if the element has been fetched.
function liveTags(osm: OsmElementState): Record<string, string> | undefined {
  return osm.status === 'found' ? osm.tags : undefined;
}

// What to call the place: its name after the edit, or its brand, or what
// kind of place it is.
function title(record: EditRecord, after: Record<string, string>): string {
  return after.name ?? after.brand ?? after.operator ?? CLASS_LABELS[record.class];
}

function Evidence({ sources }: { sources: EditSource[] }) {
  const urls = [...new Set(sources.flatMap((s) => (s.sourceUrl ? [s.sourceUrl] : [])))];
  return (
    <>
      {urls.map((url) => {
        const { domain, rest } = splitUrl(url);
        return (
          <a key={url} className="evidence" href={url} target="_blank" rel="noreferrer">
            <span className="evidence__icon" aria-hidden="true">
              ↗
            </span>
            <span className="evidence__text">
              <b>Store page on {domain}</b>
              <span>{rest}</span>
            </span>
            <span className="evidence__open">Open</span>
          </a>
        );
      })}
    </>
  );
}

// The brand, operator and network of the place after the edit, each a
// link to all of its edits when it has any (osmdiffs-app#54).
const KEY_ROLES = [
  ['brand', 'Brand'],
  ['operator', 'Operator'],
  ['network', 'Network'],
] as const;

function KeyRows({ after, keyIndex, labelOf }: { after: Record<string, string>; keyIndex: KeyIndex | undefined; labelOf: LabelOf }) {
  if (!keyIndex) return null;
  return (
    <>
      {KEY_ROLES.flatMap(([role, title]) =>
        qidsIn(after[`${role}:wikidata`])
          .filter((qid) => keyIndex.wikidata[qid])
          .map((qid) => (
            <Fragment key={`${role}/${qid}`}>
              <dt>{title}</dt>
              <dd>
                {keyIndex.wikidata[qid]!.name ?? labelOf(qid) ?? after[role] ?? qid} ·{' '}
                <KeyEditsLink kind="wikidata" keyId={qid} index={keyIndex} short />
              </dd>
            </Fragment>
          )),
      )}
    </>
  );
}

interface FactsProps {
  record: EditRecord;
  after: Record<string, string>;
  keyIndex: KeyIndex | undefined;
  labelOf: LabelOf;
}

// The element itself is named in the head of the tag sheet.
function Facts({ record, after, keyIndex, labelOf }: FactsProps) {
  return (
    <dl className="edit__facts">
      <KeyRows after={after} keyIndex={keyIndex} labelOf={labelOf} />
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

// The tags of a new place, each marked as added.
function NewTags({ rows, labelOf }: { rows: TagRow[]; labelOf: LabelOf }) {
  return (
    <dl className="tag-list tag-list--added">
      {rows.map((row) => (
        <div key={row.key} className="tag-list__row">
          <dt><BreakableKey text={row.key} /></dt>
          <dd>
            <TagValue value={row.proposed ?? row.atp ?? ''} labelOf={labelOf} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Sources({ sources, keyIndex }: { sources: EditSource[]; keyIndex: KeyIndex | undefined }) {
  if (sources.length === 0) return null;
  return (
    <section className="edit__section">
      <h3 className="edit__section-title">
        <span>{sources.length === 1 ? 'Source' : 'Sources'}</span>
      </h3>
      {sources.map((s, i) => (
        <dl key={i} className="edit__source">
          <dt>Spider</dt>
          <dd>
            <Link to={toSpider(s.spider)}>{s.spider}</Link>
            {s.fetched && <>, fetched {s.fetched}</>}
            {keyIndex?.spider[s.spider] && (
              <>
                {' · '}
                <KeyEditsLink kind="spider" keyId={s.spider} index={keyIndex} short />
              </>
            )}
          </dd>
          {(s.relation || s.distanceM !== undefined) && (
            <>
              <dt>Match</dt>
              <dd>
                {[
                  s.relation && relationLabel(s.relation),
                  s.distanceM !== undefined && `${formatMeters(s.distanceM)} apart`,
                  s.rule && `by ${plain(s.rule)}`,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </dd>
            </>
          )}
          {s.atpRef && (
            <>
              <dt>Ref</dt>
              <dd>{s.atpRef}</dd>
            </>
          )}
          {s.sourceUrl && (
            <>
              <dt>Page</dt>
              <dd>
                <a href={s.sourceUrl} target="_blank" rel="noreferrer">
                  {splitUrl(s.sourceUrl).rest}
                </a>
              </dd>
            </>
          )}
        </dl>
      ))}
    </section>
  );
}

interface EditDetailProps {
  detail: EditDetailState;
  // The element as it is now, for a modify.
  osm: OsmElementState;
  wide: boolean;
  // The index of edits-by-key.zip, for links to more edits of the same
  // brand or spider.
  keyIndex?: KeyIndex | undefined;
  // conflated.pmtiles, for all AllThePlaces tags of the edit's place.
  conflated?: ConflatedTiles | null | undefined;
}

// The head of the AllThePlaces column: a link to the AllThePlaces map
// where the place is, and how far it is from the element, or how many
// places there are when several sources make the edit.
function atpHead(record: EditRecord, source: EditSource): SourceHead {
  const same = record.sources.filter((s) => s.relation !== 'located_in');
  const note =
    same.length > 1
      ? `${same.length} places`
      : source.distanceM !== undefined && source.distanceM >= 1
        ? `${formatMeters(source.distanceM)} away`
        : 'At the same spot';
  return {
    href: atpMapUrl(record.atpPosition ?? record.position),
    title: 'This spot on the AllThePlaces map',
    note,
  };
}

export default function EditDetail({ detail, osm, wide, keyIndex, conflated }: EditDetailProps) {
  const record = detail.status === 'ready' ? detail.record : undefined;
  const atp = useEditAtp(conflated ?? null, record);
  const atpTags = atp.status === 'done' ? atp.row?.atpTags : undefined;
  const live = liveTags(osm);
  const rows = record ? tagRows(record.changes, record.action === 'create' ? undefined : live) : [];
  const qids = record
    ? [
        ...record.changes.flatMap((c) => [...qidsIn(c.old), ...qidsIn(c.new), ...qidsIn(c.atp)]),
        ...Object.values(live ?? {}).flatMap((v) => qidsIn(v)),
        ...Object.values(atpTags ?? {}).flatMap((v) => qidsIn(v)),
      ]
    : [];
  const labelOf = useWikidataLabels(qids, keyIndex);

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
  const after = tagsAfter(rows, create ? undefined : live);
  const source = create ? undefined : samePlaceSource(record);
  const rowsOfSheet =
    !create && record.osm
      ? sheetRows(rows, live ?? osmFromChanges(record.changes), source ? (atpTags ?? atpFromChanges(record.changes)) : undefined)
      : [];
  const warned = new Set(record.warnings.flatMap((code) => warningText(code, undefined).key ?? []));
  return (
    <article className="edit">
      <header className="edit__head">
        <IconDisc record={record} />
        <h2 className="edit__title">{title(record, after)}</h2>
      </header>
      <StatusBox lines={editStatus(record, osm)} />
      <Evidence sources={record.sources} />
      <Facts record={record} after={after} keyIndex={keyIndex} labelOf={labelOf} />
      {record.osm && osm.status === 'loading' && <p className="edit__status">Checking OpenStreetMap…</p>}
      {create && (
        <section className="edit__section">
          <h3 className="edit__section-title">
            <span>Tags for the new node</span>
            <span>
              {rows.length} {rows.length === 1 ? 'tag' : 'tags'}
            </span>
          </h3>
          <NewTags rows={rows} labelOf={labelOf} />
        </section>
      )}
      {!create && record.osm && osm.status !== 'deleted' && (
        <section className="edit__section">
          <EditSheet
            rows={rowsOfSheet}
            mark={record}
            osmHead={{
              ...osmLink(record.osm),
              note: record.osm.version !== undefined && <OsmVersion version={record.osm.version} live={osm} />,
            }}
            atpHead={source ? atpHead(record, source) : undefined}
            version={record.osm.version}
            labelOf={labelOf}
            warnedKeys={warned}
            wide={wide}
          />
        </section>
      )}
      <Sources sources={record.sources} keyIndex={keyIndex} />
    </article>
  );
}
