// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The panel for a place from AllThePlaces that led to no edit, from the
// edits map's `context` layer (osmdiffs-app#52): why there is no edit,
// the OpenStreetMap element it matched or the place it would be in, its
// AllThePlaces tags from conflated.pmtiles, and where it comes from.

import type { CSSProperties } from 'react';
import BreakableKey from '../../components/BreakableKey.tsx';
import Link from '../../components/Link.tsx';
import { toSpider } from '../../components/linkTo.ts';
import type { KeyIndex } from '../../lib/data/editsByKey.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { relationLabel } from '../conflation/relations.ts';
import { CLASS_LABELS, classToken } from './classes.ts';
import { formatMeters } from './format.ts';
import IconDisc from './IconDisc.tsx';
import KeyEditsLink from './KeyEditsLink.tsx';
import { TagValue } from './TagDiff.tsx';
import { qidsIn } from './tagDiff.ts';
import type { ContextDetailState } from './useContextDetail.ts';
import { useWikidataLabels } from './useWikidataLabels.ts';
import { CONTEXT_KIND_LABELS, noEditReason, plain } from './words.ts';

function osmUrl(osm: { type: string; id: number }): string {
  return `https://www.openstreetmap.org/${osm.type}/${osm.id}`;
}

interface ContextDetailProps {
  detail: ContextDetailState;
  osm: OsmElementState;
  keyIndex?: KeyIndex | undefined;
}

export default function ContextDetail({ detail, osm, keyIndex }: ContextDetailProps) {
  const record = detail.status === 'ready' ? detail.record : undefined;
  const row = detail.status === 'ready' ? detail.row : undefined;
  const atpTags = Object.entries(row?.atpTags ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const labelOf = useWikidataLabels(
    atpTags.flatMap(([, v]) => qidsIn(v)),
    keyIndex,
  );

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
  const name = record.name ?? record.brand ?? row?.atpTags.name ?? row?.atpTags.brand ?? CLASS_LABELS[record.class];
  const changed = record.osm?.version !== undefined && osm.status === 'found' && osm.version !== record.osm.version;
  return (
    <article className="edit">
      <header className="edit__head">
        <IconDisc record={{ action: matched ? 'modify' : 'create', class: record.class, icon: record.icon }} />
        <h2 className="edit__title">{name}</h2>
      </header>
      <div className="edit__chips">
        <span className="relation-chip">
          <span
            className={`relation-chip__swatch ${matched ? '' : 'swatch--ring'}`}
            style={{ '--swatch': classToken(record.class) } as CSSProperties}
            aria-hidden="true"
          />
          {CONTEXT_KIND_LABELS[record.kind] ?? plain(record.kind)}
        </span>
      </div>
      <dl className="edit__facts">
        {record.reason && (
          <>
            <dt>No edit</dt>
            <dd>{noEditReason(record.reason)}</dd>
          </>
        )}
        {record.osm && (
          <>
            <dt>OpenStreetMap</dt>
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
        {row?.offsetMeters !== undefined && matched && (
          <>
            <dt>Distance</dt>
            <dd>AllThePlaces puts it {formatMeters(row.offsetMeters)} away</dd>
          </>
        )}
      </dl>
      <section className="edit__section">
        <h3 className="edit__section-title">
          <span>AllThePlaces</span>
          {atpTags.length > 0 && <span>{atpTags.length} tags</span>}
        </h3>
        {atpTags.length > 0 ? (
          <dl className="tag-list">
            {atpTags.map(([key, value]) => (
              <div key={key} className="tag-list__row">
                <dt>
                  <BreakableKey text={key} />
                </dt>
                <dd>
                  <TagValue value={value} labelOf={labelOf} />
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="edit__status">
            {detail.status === 'ready' && detail.rowStatus === 'loading'
              ? 'Loading its tags…'
              : 'Its tags aren’t available here.'}
          </p>
        )}
      </section>
      {record.spider && (
        <section className="edit__section">
          <h3 className="edit__section-title">
            <span>Source</span>
          </h3>
          <dl className="edit__source">
            <dt>Spider</dt>
            <dd>
              <Link to={toSpider(record.spider)}>{record.spider}</Link>
              {record.fetched && <>, fetched {record.fetched}</>}
              {keyIndex?.spider[record.spider] && (
                <>
                  {' · '}
                  <KeyEditsLink kind="spider" keyId={record.spider} index={keyIndex} short />
                </>
              )}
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
