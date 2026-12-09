// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The heads of the two source columns in the detail panels' tag tables:
// a legend mark drawn like the source's marker on the map, the source's
// name as a link to the place there, and a short line under it.

import type { ReactNode } from 'react';
import type { ClassKey } from '../../lib/data/editsTiles.ts';
import IconDisc from './IconDisc.tsx';

export type Mark = { class: ClassKey; icon?: string | undefined };

// A source's name after its legend mark: a filled dot for
// OpenStreetMap, a ring for AllThePlaces, as their markers on the map.
// With `href`, the name links to the place there. `name` replaces the
// source's, such as the names of the spiders that found a place.
export function SourceLabel({
  mark,
  atp,
  href,
  name: given,
}: {
  mark: Mark;
  atp: boolean;
  href?: string | undefined;
  name?: string | undefined;
}) {
  const name = given ?? (atp ? 'AllThePlaces' : 'OpenStreetMap');
  return (
    <span className="source-label">
      <IconDisc record={mark} atp={atp} small />
      {href ? (
        <a className="source-label__link" href={href} target="_blank" rel="noreferrer">
          {name}
        </a>
      ) : (
        name
      )}
    </span>
  );
}

// What the head of a source's column says: where its name links to, and
// a short line under it.
export interface SourceHead {
  href: string;
  // What to call the source, if not by its own name.
  name?: string | undefined;
  title?: string | undefined;
  note?: ReactNode;
}

export function SourceHeadCell({ mark, atp, head }: { mark: Mark; atp: boolean; head: SourceHead | undefined }) {
  return (
    <>
      <span title={head?.title}>
        <SourceLabel mark={mark} atp={atp} href={head?.href} name={head?.name} />
      </span>
      {head?.note && <span className="detail__source-note">{head.note}</span>}
    </>
  );
}

// The element's version under OpenStreetMap's name: the one the data is
// for, and whether it is still current.
export function OsmVersion({
  version,
  live,
}: {
  version: number;
  live: { status: string; version?: number | undefined };
}) {
  if (live.status === 'found' && live.version !== version) {
    return (
      <>
        v{version} then, v{live.version} now
      </>
    );
  }
  return (
    <>
      v{version}
      {live.status === 'found' && <span className="edit__current"> ✓&nbsp;current</span>}
    </>
  );
}
