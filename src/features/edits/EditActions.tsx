// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The edit panel's footer (osmdiffs-app#52): Verify, then Edit. Verify
// opens the store page the edit rests on; until someone has done so for
// this edit, it carries the accent colour, and after that Edit does,
// since a mapper should check a claim before editing. Edit opens the
// place in the editor picked last (iD unless JOSM was picked); its menu
// picks the other editor, which opens it and becomes the default, or
// copies the tags after the edit. Nothing here edits OpenStreetMap; a
// mapper does that in the editor.
//
// The two buttons start at the tag sheet's OpenStreetMap column and end
// at its right edge, so they sit on the sheet's grid (see app.css).

import { useEffect, useRef, useState } from 'react';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import type { OsmElementState } from '../conflation/useOsmElement.ts';
import { idUrl, josmUrl } from './editorLinks.ts';
import { tagRows, tagsAfter, tagsAsText } from './tagDiff.ts';
import { isVerified, markVerified, preferredEditor, setPreferredEditor, type Editor } from './verify.ts';

type Status = '' | 'copied' | 'josm-failed' | 'copy-failed';

const EDITOR_NAMES: Record<Editor, string> = { id: 'iD', josm: 'JOSM' };

export default function EditActions({ record, osm }: { record: EditRecord; osm: OsmElementState }) {
  const [status, setStatus] = useState<Status>('');
  const [editor, setEditor] = useState<Editor>(preferredEditor);
  const [verified, setVerified] = useState(() => isVerified(record.id));
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const page = record.sources.find((s) => s.sourceUrl)?.sourceUrl;
  const live = record.action === 'create' || osm.status !== 'found' ? undefined : osm.tags;

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [menuOpen]);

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
  const open = (e: Editor) => {
    if (e === 'id') window.open(idUrl(record), '_blank', 'noopener');
    else josm();
  };
  const pick = (e: Editor) => {
    setEditor(e);
    setPreferredEditor(e);
    setMenuOpen(false);
    open(e);
  };
  const verify = () => {
    markVerified(record.id);
    setVerified(true);
  };
  // Without a store page, there's nothing to verify, and Edit leads.
  const editLeads = verified || !page;
  return (
    <div className="edit-actions">
      <span className="edit-actions__spacer" aria-hidden="true" />
      {page && (
        <a
          className={`edit-actions__button ${editLeads ? '' : 'edit-actions__button--lead'}`}
          href={page}
          target="_blank"
          rel="noreferrer"
          onClick={verify}
          title={page}
        >
          {verified ? (
            <>
              <span className="edit-actions__check" aria-hidden="true">
                ✓
              </span>{' '}
              Verified
            </>
          ) : (
            <>
              Verify <span aria-hidden="true">↗</span>
            </>
          )}
        </a>
      )}
      <div className={`edit-actions__split ${page ? '' : 'edit-actions__split--alone'}`} ref={menuRef}>
        {editor === 'id' ? (
          <a
            className={`edit-actions__button edit-actions__main ${editLeads ? 'edit-actions__button--lead' : ''}`}
            href={idUrl(record)}
            target="_blank"
            rel="noreferrer"
          >
            Edit <small>iD</small>
          </a>
        ) : (
          <button
            type="button"
            className={`edit-actions__button edit-actions__main ${editLeads ? 'edit-actions__button--lead' : ''}`}
            onClick={josm}
          >
            Edit <small>JOSM</small>
          </button>
        )}
        <button
          type="button"
          className={`edit-actions__button edit-actions__more ${editLeads ? 'edit-actions__button--lead' : ''}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="More ways to edit"
          onClick={() => setMenuOpen((o) => !o)}
        >
          <span aria-hidden="true">▾</span>
        </button>
        {menuOpen && (
          <div className="edit-actions__menu" role="menu">
            {(['id', 'josm'] as const).map((e) => (
              <button
                key={e}
                type="button"
                role="menuitemradio"
                aria-checked={editor === e}
                className="edit-actions__item"
                onClick={() => pick(e)}
              >
                Edit in {EDITOR_NAMES[e]}
              </button>
            ))}
            <hr />
            <button
              type="button"
              role="menuitem"
              className="edit-actions__item"
              onClick={() => {
                setMenuOpen(false);
                copy();
              }}
            >
              Copy tags
            </button>
          </div>
        )}
      </div>
      {status === 'copied' && (
        <p className="edit-actions__note" role="status">
          Copied the tags after the edit.
        </p>
      )}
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
