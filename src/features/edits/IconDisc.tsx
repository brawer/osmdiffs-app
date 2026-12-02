// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import type { CSSProperties } from 'react';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import { cssVar } from '../../lib/theme.ts';
import { classToken } from './classes.ts';
import SpriteIcon from './SpriteIcon.tsx';

// The icon of an edit in a 40 px disc, as on the map's selected dot:
// on a filled disc for a change, inside a ring for a new place.
export default function IconDisc({ record }: { record: Pick<EditRecord, 'action' | 'class'> & { icon?: string | undefined } }) {
  const create = record.action === 'create';
  // Canvas needs real colours, not CSS variables.
  const ink = create ? cssVar(`--class-${record.class}`) || '#9aa0a6' : cssVar('--edit-paper') || '#ffffff';
  return (
    <span
      className={`edit-disc ${create ? 'edit-disc--ring' : ''}`}
      style={{ '--disc': classToken(record.class) } as CSSProperties}
      aria-hidden="true"
    >
      {record.icon && <SpriteIcon icon={record.icon} color={ink} size={30} />}
    </span>
  );
}

