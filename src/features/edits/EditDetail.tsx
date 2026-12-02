// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The detail panel for a suggested edit (osmdiffs-app#52), top to bottom:
// the icon and name with the action and topics; the store page as the
// evidence; the OpenStreetMap element, or the place a new one goes into;
// the warnings; what a live check of the element found, if anything
// happened since the run; one card per suggested change, or for a new
// place its tags; the tags the edit doesn't touch; and where the edit
// comes from. The footer with the editor links is rendered by the side
// panel, pinned to its bottom (EditActions).

import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import Link from '../../components/Link.tsx';
import { toSpider } from '../../components/linkTo.ts';
import type { KeyIndex } from '../../lib/data/editsByKey.ts';
import type { EditRecord, EditSource } from '../../lib/data/editsTiles.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { relationLabel } from '../conflation/relations.ts';
import { CLASS_LABELS, classToken } from './classes.ts';
import { formatMeters, splitUrl } from './format.ts';
import IconDisc from './IconDisc.tsx';
import KeyEditsLink from './KeyEditsLink.tsx';
import BreakableKey from '../../components/BreakableKey.tsx';
import TagDiff, { TagValue, type LabelOf } from './TagDiff.tsx';
import { countRows, qidsIn, tagRows, tagsAfter, unchangedTags, type TagRow } from './tagDiff.ts';
import type { EditDetailState } from './useEditDetail.ts';
import { useWikidataLabels } from './useWikidataLabels.ts';
import { actionLabel, plain, topicLabel, warningText } from './words.ts';

function osmUrl(osm: { type: string; id: number }): string {
  return `https://www.openstreetmap.org/${osm.type}/${osm.id}`;
}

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
  osm: OsmElementState;
  after: Record<string, string>;
  keyIndex: KeyIndex | undefined;
  labelOf: LabelOf;
}

function Facts({ record, osm, after, keyIndex, labelOf }: FactsProps) {
  const current = record.osm && osm.status === 'found' && osm.version === record.osm.version;
  return (
    <dl className="edit__facts">
      <KeyRows after={after} keyIndex={keyIndex} labelOf={labelOf} />
      {record.osm && (
        <>
          <dt>OpenStreetMap</dt>
          <dd>
            <a href={osmUrl(record.osm)} target="_blank" rel="noreferrer">
              {record.osm.type}/{record.osm.id}
            </a>
            {record.osm.version !== undefined && <> · version {record.osm.version}</>}
            {current && <span className="edit__current"> ✓&nbsp;current</span>}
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

function Warnings({ record }: { record: EditRecord }) {
  if (record.warnings.length === 0) return null;
  const n = record.warnings.length;
  return (
    <section className="edit__warnings" aria-label="Warnings">
      <h3 className="edit__warnings-title">
        {n} warning{n === 1 ? '' : 's'}
      </h3>
      {record.warnings.map((code) => {
        const w = warningText(code, record.host?.name);
        return (
          <p key={code}>
            {w.lead && <strong>{w.lead} </strong>}
            {w.text}
          </p>
        );
      })}
    </section>
  );
}

// Said only when something happened: the element changed or went away
// since the run, or couldn't be fetched.
function LiveCheck({ record, osm }: { record: EditRecord; osm: OsmElementState }) {
  if (!record.osm) return null;
  let icon = '!';
  let text: ReactNode;
  switch (osm.status) {
    case 'found':
      if (record.osm.version === undefined || osm.version === record.osm.version) return null;
      text = (
        <>
          <b>Edited on OpenStreetMap since this run</b> (version {record.osm.version} then, {osm.version} now). Each
          change below is checked against the current tags.
        </>
      );
      break;
    case 'deleted':
      text = (
        <>
          <b>Deleted from OpenStreetMap since this run.</b> There is nothing left to change.
        </>
      );
      break;
    case 'error':
      icon = '?';
      text = 'Couldn’t load the element from OpenStreetMap, so the values below are from this run.';
      break;
    case 'loading':
      return <p className="edit__status">Checking OpenStreetMap…</p>;
    default:
      return null;
  }
  return (
    <p className={`live-check live-check--${osm.status}`}>
      <span className="live-check__icon" aria-hidden="true">
        {icon}
      </span>
      <span>{text}</span>
    </p>
  );
}

function changesSummary(rows: TagRow[], liveCount: number | undefined, edited: boolean): string {
  const c = countRows(rows);
  if (edited) {
    const parts = [`${c.open} open`];
    if (c.done) parts.push(`${c.done} done`);
    if (c.conflict) parts.push(`${c.conflict} changed since`);
    if (c.review) parts.push(`${c.review} for a person`);
    return parts.join(' · ');
  }
  if (liveCount !== undefined) return `${rows.length} of ${liveCount} tags`;
  return `${rows.length} ${rows.length === 1 ? 'tag' : 'tags'}`;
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

function Unchanged({ tags, labelOf, wide }: { tags: [string, string][]; labelOf: LabelOf; wide: boolean }) {
  const [open, setOpen] = useState(wide);
  if (tags.length === 0) return null;
  return (
    <section className="edit__section">
      <h3 className="edit__section-title">
        <span>Unchanged</span>
        <span>{tags.length} tags</span>
      </h3>
      {open ? (
        <dl className="tag-list">
          {tags.map(([key, value]) => (
            <div key={key} className="tag-list__row">
              <dt><BreakableKey text={key} /></dt>
              <dd>
                <TagValue value={value} labelOf={labelOf} />
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <button type="button" className="edit__more" onClick={() => setOpen(true)}>
          Show {tags.length} unchanged tags
        </button>
      )}
    </section>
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
}

export default function EditDetail({ detail, osm, wide, keyIndex }: EditDetailProps) {
  const record = detail.status === 'ready' ? detail.record : undefined;
  const live = liveTags(osm);
  const rows = record ? tagRows(record.changes, record.action === 'create' ? undefined : live) : [];
  const qids = record
    ? [...record.changes.flatMap((c) => [...qidsIn(c.old), ...qidsIn(c.new), ...qidsIn(c.atp)]), ...Object.values(live ?? {}).flatMap((v) => qidsIn(v))]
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
  const edited = !create && record.osm?.version !== undefined && osm.status === 'found' && osm.version !== record.osm.version;
  const warned = new Set(record.warnings.flatMap((code) => warningText(code, undefined).key ?? []));
  return (
    <article className="edit">
      <header className="edit__head">
        <IconDisc record={record} />
        <h2 className="edit__title">{title(record, after)}</h2>
      </header>
      <div className="edit__chips">
        <span className="relation-chip">
          <span
            className={`relation-chip__swatch ${create ? 'swatch--ring' : ''}`}
            style={{ '--swatch': classToken(record.class) } as CSSProperties}
            aria-hidden="true"
          />
          {actionLabel(record.action)}
        </span>
        {record.topics.map((t) => (
          <span key={t} className="topic-chip">
            {topicLabel(t)}
          </span>
        ))}
      </div>
      <Evidence sources={record.sources} />
      <Facts record={record} osm={osm} after={after} keyIndex={keyIndex} labelOf={labelOf} />
      <Warnings record={record} />
      <LiveCheck record={record} osm={osm} />
      {osm.status !== 'deleted' && (
        <section className="edit__section">
          <h3 className="edit__section-title">
            <span>{create ? 'Tags for the new node' : 'Suggested changes'}</span>
            <span>{changesSummary(rows, live && !create ? Object.keys(after).length : undefined, edited)}</span>
          </h3>
          {create ? (
            <NewTags rows={rows} labelOf={labelOf} />
          ) : (
            <TagDiff rows={rows} version={record.osm?.version} labelOf={labelOf} warnedKeys={warned} />
          )}
        </section>
      )}
      {!create && live && <Unchanged tags={unchangedTags(record.changes, live)} labelOf={labelOf} wide={wide} />}
      <Sources sources={record.sources} keyIndex={keyIndex} />
    </article>
  );
}
