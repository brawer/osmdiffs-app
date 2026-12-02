// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The edit panel's footer (osmdiffs-app#52): open the place in iD or
// JOSM, or copy its tags after the edit. Nothing here edits
// OpenStreetMap; a mapper does that in the editor.

import { useState } from 'react';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { idUrl, josmUrl } from './editorLinks.ts';
import { tagRows, tagsAfter, tagsAsText } from './tagDiff.ts';

type Status = '' | 'copied' | 'josm-failed' | 'copy-failed';

export default function EditActions({ record, osm }: { record: EditRecord; osm: OsmElementState }) {
  const [status, setStatus] = useState<Status>('');
  const live = record.action === 'create' || osm.status !== 'found' ? undefined : osm.tags;
  const copy = () => {
    const text = tagsAsText(tagsAfter(tagRows(record.changes, live), live));
    navigator.clipboard.writeText(text).then(
      () => setStatus('copied'),
      () => setStatus('copy-failed'),
    );
  };
  const josm = () => {
    // JOSM answers without CORS headers, so the answer can't be read;
    // a refused connection means it isn't running.
    fetch(josmUrl(record), { mode: 'no-cors' }).then(
      () => setStatus(''),
      () => setStatus('josm-failed'),
    );
  };
  return (
    <div className="edit-actions">
      <a className="edit-actions__button" href={idUrl(record)} target="_blank" rel="noreferrer">
        Open in iD <span aria-hidden="true">↗</span>
      </a>
      <button type="button" className="edit-actions__button" onClick={josm}>
        Open in JOSM
      </button>
      <button type="button" className="edit-actions__link" onClick={copy}>
        {status === 'copied' ? 'Copied' : 'Copy tags'}
      </button>
      {status === 'josm-failed' && (
        <p className="edit-actions__note" role="status">
          JOSM didn’t answer. Is it running, with remote control on?
        </p>
      )}
      {status === 'copy-failed' && (
        <p className="edit-actions__note" role="status">
          Couldn’t copy the tags.
        </p>
      )}
    </div>
  );
}
