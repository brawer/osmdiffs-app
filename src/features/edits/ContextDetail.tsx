// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The panel for a place from AllThePlaces that led to no edit, from the
// map's `context` layer (osmdiffs-app#52): why there is no edit, the
// OpenStreetMap element it matched or the place it would be in, its
// AllThePlaces tags from conflated.pmtiles, and where it comes from. For
// a matched place, the tags are side by side with those of the element
// as it is now on OpenStreetMap (osmdiffs-app#61), as on the matches map
// before. OpenStreetMap comes first there, and its name is the title,
// since the element on OpenStreetMap is what a reader looks at; a small
// legend mark before each source's name is drawn like its marker on the
// map, so a reader can tell which of the two markers is which.

import type { CSSProperties } from 'react';
import BreakableKey from '../../components/BreakableKey.tsx';
import Link from '../../components/Link.tsx';
import { toSpider } from '../../components/linkTo.ts';
import type { KeyIndex } from '../../lib/data/editsByKey.ts';
import type { ContextRecord } from '../../lib/data/editsTiles.ts';
import type { CameraCorrection } from '../conflation/cameraCorrection.ts';
import { compareTags, type TagAgreement } from '../conflation/compareTags.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { relationLabel } from '../conflation/relations.ts';
import { CLASS_LABELS, classToken } from './classes.ts';
import { distanceMeters } from '../../lib/data/editsTiles.ts';
import { formatMeters } from './format.ts';
import IconDisc from './IconDisc.tsx';
import KeyEditsLink from './KeyEditsLink.tsx';
import { TagValue, type LabelOf } from './TagDiff.tsx';
import { qidsIn } from './tagDiff.ts';
import type { ContextDetailState } from './useContextDetail.ts';
import { useWikidataLabels } from './useWikidataLabels.ts';
import { CONTEXT_KIND_LABELS, noEditReason, plain } from './words.ts';

function osmUrl(osm: { type: string; id: number }): string {
  return `https://www.openstreetmap.org/${osm.type}/${osm.id}`;
}

function spotUrl(position: number[]): string {
  return `https://www.openstreetmap.org/#map=19/${position[1]!.toFixed(6)}/${position[0]!.toFixed(6)}`;
}

const AGREEMENT_MARKS: Record<TagAgreement, { mark: string; label: string }> = {
  same: { mark: '=', label: 'Same in both' },
  differ: { mark: '≠', label: 'Differs' },
  'atp-only': { mark: '', label: 'Only in AllThePlaces' },
  'osm-only': { mark: '', label: 'Only in OpenStreetMap' },
};

type Mark = Pick<ContextRecord, 'class'> & { icon?: string | undefined };

// A source's name after its legend mark: a filled disc for
// OpenStreetMap, a ring for AllThePlaces, as their markers on the map.
function SourceLabel({ mark, atp }: { mark: Mark; atp: boolean }) {
  return (
    <span className="source-label">
      <IconDisc record={mark} atp={atp} small />
      {atp ? 'AllThePlaces' : 'OpenStreetMap'}
    </span>
  );
}

// The AllThePlaces tags, and for a matched place, the OpenStreetMap
// element's before them, key by key.
function TagTable({
  atp,
  osm,
  mark,
  labelOf,
}: {
  atp: Record<string, string>;
  osm: Record<string, string> | undefined;
  mark: Mark;
  labelOf: LabelOf;
}) {
  const rows = compareTags(atp, osm ?? {});
  const compare = osm !== undefined;
  return (
    <table className="detail__tags">
      <thead>
        <tr>
          <th scope="col">Key</th>
          {compare && (
            <>
              <th scope="col">
                <SourceLabel mark={mark} atp={false} />
              </th>
              <th scope="col" className="detail__mark">
                <span className="visually-hidden">Agreement</span>
              </th>
            </>
          )}
          <th scope="col">{compare ? <SourceLabel mark={mark} atp /> : 'AllThePlaces'}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className={`detail__tag detail__tag--${row.agreement}`}>
            <th scope="row">
              <BreakableKey text={row.key} />
            </th>
            {compare && (
              <>
                <td>{row.osm !== undefined && <TagValue value={row.osm} labelOf={labelOf} />}</td>
                <td className="detail__mark" title={AGREEMENT_MARKS[row.agreement].label}>
                  {AGREEMENT_MARKS[row.agreement].mark}
                  <span className="visually-hidden">{AGREEMENT_MARKS[row.agreement].label}</span>
                </td>
              </>
            )}
            <td>{row.atp !== undefined && <TagValue value={row.atp} labelOf={labelOf} />}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// A place whose position looks copied from a Google Maps URL, the map's
// camera center west of the place (brawer/osmdiffs#973).
function CorrectedPosition({ correction }: { correction: CameraCorrection }) {
  const { kind, published, corrected, shiftDeg } = correction;
  const amount = `${Math.abs(shiftDeg).toFixed(4)}° (${formatMeters(distanceMeters(published, corrected))})`;
  const direction = shiftDeg < 0 ? 'west' : 'east';
  return (
    <>
      <dt>Position</dt>
      {kind === 'moved' ? (
        <dd>
          Moved {amount} {direction} from where AllThePlaces put it, which looks like a Google Maps camera center.{' '}
          <a href={spotUrl(published)} target="_blank" rel="noreferrer">
            Open the original spot on OpenStreetMap
          </a>
        </dd>
      ) : (
        <dd>
          Its spider’s positions often look copied from Google Maps. If this one is too, the place is {amount}{' '}
          {direction} of where AllThePlaces put it.{' '}
          <a href={spotUrl(corrected)} target="_blank" rel="noreferrer">
            Open that spot on OpenStreetMap
          </a>
        </dd>
      )}
    </>
  );
}

// The OpenStreetMap side of a matched place's tags, or why there is none.
function osmSide(osm: OsmElementState): { tags: Record<string, string> | undefined; note?: string } {
  switch (osm.status) {
    case 'found':
      return { tags: osm.tags };
    case 'deleted':
      return { tags: undefined, note: 'Someone deleted it from OpenStreetMap after this run.' };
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
  // For a place whose position looks copied from Google Maps.
  correction?: CameraCorrection | undefined;
}

export default function ContextDetail({ detail, osm, keyIndex, correction }: ContextDetailProps) {
  const record = detail.status === 'ready' ? detail.record : undefined;
  const row = detail.status === 'ready' ? detail.row : undefined;
  const atpTags = row?.atpTags ?? {};
  const side = record?.kind === 'matched' && record.osm ? osmSide(osm) : undefined;
  const labelOf = useWikidataLabels(
    [...Object.values(atpTags), ...Object.values(side?.tags ?? {})].flatMap(qidsIn),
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
  // OpenStreetMap's name first for a matched place: as it is now, else
  // as it was when the pipeline ran.
  const osmTags = side?.tags ?? row?.osmTags ?? {};
  const atpName = record.name ?? record.brand ?? row?.atpTags.name ?? row?.atpTags.brand;
  const name =
    (matched ? (osmTags.name ?? osmTags.brand ?? atpName) : (atpName ?? side?.tags?.name ?? side?.tags?.brand)) ??
    CLASS_LABELS[record.class];
  const mark = { class: record.class, icon: record.icon };
  // For a matched place, the chip says this already.
  const reason = matched && record.reason === 'no_change' ? undefined : record.reason;
  const changed = record.osm?.version !== undefined && osm.status === 'found' && osm.version !== record.osm.version;
  return (
    <article className="edit">
      <header className="edit__head">
        <IconDisc record={{ class: record.class, icon: record.icon }} atp={!matched} />
        <h2 className="edit__title">{name}</h2>
      </header>
      <div className="edit__chips">
        <span className="relation-chip" title={record.reason ? noEditReason(record.reason) : undefined}>
          <span
            className={`relation-chip__swatch ${matched ? '' : 'swatch--ring'}`}
            style={{ '--swatch': classToken(record.class) } as CSSProperties}
            aria-hidden="true"
          />
          {CONTEXT_KIND_LABELS[record.kind] ?? plain(record.kind)}
        </span>
      </div>
      <dl className="edit__facts">
        {reason && (
          <>
            <dt>No edit</dt>
            <dd>{noEditReason(reason)}</dd>
          </>
        )}
        {record.osm && (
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
        {matched && record.osm && (
          <>
            <dt>
              <SourceLabel mark={mark} atp />
            </dt>
            <dd>{row?.offsetMeters !== undefined ? `${formatMeters(row.offsetMeters)} away` : 'At the same spot'}</dd>
          </>
        )}
        {!matched && row?.atpPosition && (
          <>
            <dt>Location</dt>
            <dd>
              <a href={spotUrl(row.atpPosition)} target="_blank" rel="noreferrer">
                Open this spot on OpenStreetMap
              </a>
            </dd>
          </>
        )}
        {correction && <CorrectedPosition correction={correction} />}
      </dl>
      <section className="edit__section">
        <h3 className="edit__section-title">
          <span>{side ? 'Tags' : 'AllThePlaces'}</span>
          {!side && Object.keys(atpTags).length > 0 && <span>{Object.keys(atpTags).length} from AllThePlaces</span>}
        </h3>
        {side?.note && <p className="edit__status">{side.note}</p>}
        {changed && (
          <p className="edit__status">
            Someone edited it on OpenStreetMap after this run, so some differences may already be fixed.
          </p>
        )}
        {Object.keys(atpTags).length > 0 ? (
          <TagTable atp={atpTags} osm={side?.tags} mark={mark} labelOf={labelOf} />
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
