// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import type { CSSProperties } from 'react';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import { cssVar } from '../../lib/theme.ts';
import { classToken } from './classes.ts';
import SpriteIcon from './SpriteIcon.tsx';

// The icon of an edit in a 40 px disc, as on the map's selected dot: on
// a filled disc, or inside a ring for a place from AllThePlaces that
// isn't in OpenStreetMap (`atp`), as on its map marker. A `small` disc
// is a legend mark for a source label: a plain dot or ring as tall as
// the text next to it, with no icon, which would be too small to see.
export default function IconDisc({
  record,
  atp = false,
  small = false,
}: {
  record: Pick<EditRecord, 'class'> & { icon?: string | undefined };
  atp?: boolean;
  small?: boolean;
}) {
  // Canvas needs real colours, not CSS variables.
  const ink = atp ? cssVar(`--class-${record.class}`) || '#9aa0a6' : cssVar('--edit-paper') || '#ffffff';
  return (
    <span
      className={`edit-disc ${atp ? 'edit-disc--ring' : ''} ${small ? 'edit-disc--small' : ''}`}
      style={{ '--disc': classToken(record.class) } as CSSProperties}
      aria-hidden="true"
    >
      {record.icon && !small && <SpriteIcon icon={record.icon} color={ink} size={30} />}
    </span>
  );
}

