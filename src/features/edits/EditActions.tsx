// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The edit panel's footer (osmdiffs-app#52): Verify, then Edit. Verify
// opens the store page the edit rests on; until someone has done so for
// this edit, it carries the accent colour, and after that Edit does,
// since a mapper should check a claim before editing. The accent is the
// colour of the kind of place (classToken), as in the rest of the panel,
// such as the tag sheet's open line (--line-accent), with dark text on
// it where white would be too faint (--line-accent-ink). Edit opens the
// place in the editor picked last (iD unless JOSM was picked, which also
// gets the changes to review, osmdiffs-app#105); its menu picks the
// other editor, which opens it and becomes the default, or copies the
// changes. The changes are the ones the mapper chose on the tag sheet
// (planOf in plan.ts, osmdiffs-app#110), so that the sheet, JOSM and
// the clipboard can't disagree: only the lines with a half-dot, and for
// a new place, only the tags the mapper confirmed (osmdiffs-app#197). Nothing here edits OpenStreetMap; a
// mapper does that in the editor.
//
// The panel shows the element as the pipeline saw it.
// Going on to edit it, or to copy the changes, checks whether it is still
// the same on OpenStreetMap (`onCheck`), and if not, the panel shows what
// is there now. JOSM would get the changes with the link, so if they may
// be out of date, the mapper is asked to look again first.
//
// When more than one page can help verify an edit (the store pages of
// its sources, and URLs in its tags such as website or contact:website),
// Verify becomes a split button too: its main part opens the first page,
// its menu lists them all by site, since no page need have every detail.
//
// The two buttons start at the tag sheet's OpenStreetMap column and end
// at its right edge, so they sit on the sheet's grid (see app.css).

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { EditRecord } from '../../lib/data/editsTiles.ts';
import { onTapOutside, useFlash } from '../../lib/press.ts';
import { knownTags, type OsmElementState } from '../conflation/useOsmElement.ts';
import { classAccent } from './classes.ts';
import { changesAsText, idUrl, josmRequests } from './editorLinks.ts';
import { applyPlan, type PlannedChange } from './plan.ts';
import { tagsAsText } from './tagDiff.ts';
import { isVerified, markVerified, preferredEditor, setPreferredEditor, verifyPages, type Editor } from './verify.ts';

// What the check before an edit found.
export type CheckResult = 'same' | 'changed' | 'failed';

type Status = '' | 'changed' | 'copied' | 'josm-failed' | 'josm-skipped' | 'copy-failed';

type Menu = '' | 'verify' | 'edit';

const EDITOR_NAMES: Record<Editor, string> = { id: 'iD', josm: 'JOSM' };

const NO_CHANGES: readonly PlannedChange[] = [];

function changes(n: number): string {
  return n === 1 ? '1 change' : `${n} changes`;
}

function tags(n: number): string {
  return n === 1 ? '1 tag' : `${n} tags`;
}

export default function EditActions({
  record,
  osm,
  plan = NO_CHANGES,
  disabled = false,
  onCheck,
}: {
  record: EditRecord;
  osm: OsmElementState;
  // The changes chosen on the tag sheet; for a new place, its tags.
  plan?: readonly PlannedChange[] | undefined;
  // While a line of the tag sheet is open, the footer waits for Done or
  // Cancel.
  disabled?: boolean;
  // Checks the element on OpenStreetMap; undefined once that is done, or
  // for a new place.
  onCheck?: (() => Promise<CheckResult>) | undefined;
}) {
  const [status, setStatus] = useState<Status>('');
  const [skipped, setSkipped] = useState<string[]>([]);
  const [editor, setEditor] = useState<Editor>(preferredEditor);
  const [verified, setVerified] = useState(() => isVerified(record.id));
  const [menu, setMenu] = useState<Menu>('');
  const flash = useFlash();
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const rootRef = useRef<HTMLDivElement>(null);
  const menuOpen = menu !== '';
  const create = record.action === 'create';
  const pages = verifyPages(record, knownTags(osm));
  const page = pages[0]?.url;

  useEffect(() => {
    if (!menuOpen) return;
    // Esc shows the button that opened the menu pressed, then closes it;
    // a tap elsewhere closes it when let go, and a drag, as of the map,
    // leaves it open.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Closes the menu, not the panel underneath.
      e.preventDefault();
      if (e.repeat) return;
      flash(rootRef.current?.querySelector<HTMLElement>('[aria-expanded="true"]'), () => setMenu(''));
    };
    const stopTaps = onTapOutside(document, () => rootRef.current, () => setMenu(''));
    document.addEventListener('keydown', onKey);
    return () => {
      stopTaps();
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, flash]);

  // For a new place, all of its tags as chosen on its card; otherwise
  // the chosen changes.
  const copy = () => {
    void onCheck?.();
    const text = create ? tagsAsText(applyPlan({}, plan)) : changesAsText(plan);
    navigator.clipboard.writeText(text).then(
      () => setStatus('copied'),
      () => setStatus('copy-failed'),
    );
  };
  const josm = async () => {
    // JOSM answers without CORS headers, so the answer can't be read;
    // a refused connection means it isn't running. Each request needs
    // the one before to have been handled, which JOSM does before it
    // answers.
    if ((await onCheck?.()) === 'changed') {
      setStatus('changed');
      return;
    }
    const { urls, skipped } = josmRequests(record, plan);
    try {
      for (const url of urls) await fetch(url, { mode: 'no-cors' });
    } catch {
      setStatus('josm-failed');
      return;
    }
    setSkipped(skipped);
    setStatus(skipped.length > 0 ? 'josm-skipped' : '');
  };
  const open = (e: Editor) => {
    if (e === 'id') {
      window.open(idUrl(record), '_blank', 'noopener');
      void onCheck?.();
    } else {
      void josm();
    }
  };
  const pick = (e: Editor) => {
    setEditor(e);
    setPreferredEditor(e);
    setMenu('');
    open(e);
  };
  const verify = (url: string) => {
    markVerified(record.id);
    setVerified(true);
    setOpened((o) => new Set(o).add(url));
    setMenu('');
  };
  const toggle = (m: Menu) => setMenu((cur) => (cur === m ? '' : m));
  // Without a store page, there's nothing to verify, and Edit leads.
  const editLeads = verified || !page;
  return (
    <div
      className={`edit-actions ${disabled ? 'edit-actions--disabled' : ''}`}
      style={classAccent(record.class) as CSSProperties}
      ref={rootRef}
      inert={disabled || undefined}
    >
      <span className="edit-actions__spacer" aria-hidden="true" />
      {page && (
        <div className="edit-actions__split">
          <a
            className={`edit-actions__button ${pages.length > 1 ? 'edit-actions__main' : ''} ${editLeads ? '' : 'edit-actions__button--lead'}`}
            href={page}
            target="_blank"
            rel="noreferrer"
            onClick={() => verify(page)}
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
          {pages.length > 1 && (
            <>
              <button
                type="button"
                className={`edit-actions__button edit-actions__more ${editLeads ? '' : 'edit-actions__button--lead'}`}
                aria-haspopup="menu"
                aria-expanded={menu === 'verify'}
                aria-label={`All ${pages.length} pages to verify with`}
                onClick={() => toggle('verify')}
              >
                <span aria-hidden="true">▾</span>
              </button>
              {menu === 'verify' && (
                <div className="edit-actions__menu edit-actions__menu--start" role="menu">
                  {pages.map((p) => (
                    <a
                      key={p.url}
                      role="menuitem"
                      className={`edit-actions__item ${opened.has(p.url) ? 'edit-actions__item--opened' : ''}`}
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      title={p.url}
                      onClick={() => verify(p.url)}
                    >
                      <span>
                        {p.site} <small>{p.via}</small>
                      </span>
                    </a>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
      <div className={`edit-actions__split ${page ? '' : 'edit-actions__split--alone'}`}>
        {editor === 'id' ? (
          <a
            className={`edit-actions__button edit-actions__main ${editLeads ? 'edit-actions__button--lead' : ''}`}
            href={idUrl(record)}
            target="_blank"
            rel="noreferrer"
            onClick={() => void onCheck?.()}
          >
            Edit <small>iD</small>
          </a>
        ) : (
          <button
            type="button"
            className={`edit-actions__button edit-actions__main ${editLeads ? 'edit-actions__button--lead' : ''}`}
            onClick={() => void josm()}
          >
            Edit <small>JOSM</small>
          </button>
        )}
        <button
          type="button"
          className={`edit-actions__button edit-actions__more ${editLeads ? 'edit-actions__button--lead' : ''}`}
          aria-haspopup="menu"
          aria-expanded={menu === 'edit'}
          aria-label="More ways to edit"
          onClick={() => toggle('edit')}
        >
          <span aria-hidden="true">▾</span>
        </button>
        {menu === 'edit' && (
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
                <span>
                  Edit in {EDITOR_NAMES[e]}
                  {!create && plan.length > 0 && (
                    <small className="edit-actions__sub">
                      {e === 'josm'
                        ? plan.length === 1
                          ? 'With this change'
                          : `With these ${changes(plan.length)}`
                        : plan.length === 1
                          ? 'Opens the element; type the change'
                          : `Opens the element; type the ${changes(plan.length)}`}
                    </small>
                  )}
                </span>
              </button>
            ))}
            <hr />
            <button
              type="button"
              role="menuitem"
              className="edit-actions__item"
              disabled={plan.length === 0}
              onClick={() => {
                setMenu('');
                copy();
              }}
            >
              <span>
                {create ? 'Copy tags' : 'Copy changes'}
                <small className="edit-actions__sub">
                  {plan.length === 0
                    ? 'Nothing to copy'
                    : `${create ? tags(plan.length) : changes(plan.length)}, as ${plan.length === 1 ? 'a key=value line' : 'key=value lines'}`}
                </small>
              </span>
            </button>
          </div>
        )}
      </div>
      {status === 'copied' && (
        <p className="edit-actions__note" role="status">
          {create ? `Copied ${tags(plan.length)} of the new place.` : `Copied ${changes(plan.length)}.`}
        </p>
      )}
      {status === 'changed' && (
        <p className="edit-actions__note" role="status">
          This place has changed on OpenStreetMap. Look at it again above, then press Edit once more.
        </p>
      )}
      {status === 'josm-failed' && (
        <p className="edit-actions__note" role="status">
          JOSM didn’t answer. Is it running, with remote control on?
        </p>
      )}
      {status === 'josm-skipped' && (
        <p className="edit-actions__note" role="status">
          JOSM can’t take {skipped.join(', ')} from a link. Copy changes has {skipped.length > 1 ? 'them' : 'it'}.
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
