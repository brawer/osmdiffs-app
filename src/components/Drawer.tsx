// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { formatShortDate } from '../features/sources/format.ts';
import { versionDate } from '../lib/data/bom.ts';
import { githubIconDataUri } from '../lib/icons.ts';
import type { View } from '../lib/route.ts';
import Link from './Link.tsx';
import { toView } from './linkTo.ts';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  // The data build's version (its release date), once known.
  buildVersion: string | undefined;
  view: View;
}

const NAV: { label: string; view: View; active: (v: View) => boolean }[] = [
  { label: 'Map', view: { kind: 'map' }, active: (v) => v.kind === 'map' },
  {
    label: 'Spiders',
    view: { kind: 'spiders' },
    active: (v) => v.kind === 'spiders' || v.kind === 'spider' || v.kind === 'wikidata',
  },
  { label: 'Sources', view: { kind: 'sources' }, active: (v) => v.kind === 'sources' },
];

export default function Drawer({ open, onClose, buildVersion, view }: DrawerProps) {
  const build = versionDate(buildVersion ?? '');
  return (
    <>
      <div
        className={`drawer-backdrop ${open ? 'drawer-backdrop--open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <nav className={`drawer ${open ? 'drawer--open' : ''}`} aria-label="Menu" inert={!open}>
        <button type="button" className="drawer__close" onClick={onClose} aria-label="Close menu">
          ×
        </button>

        <ul className="drawer__nav">
          {NAV.map((item) => (
            <li key={item.label}>
              <Link
                to={toView(item.view)}
                onNavigate={onClose}
                className={`drawer__nav-link ${item.active(view) ? 'drawer__nav-link--active' : ''}`}
              >
                {item.label}
                {item.view.kind === 'sources' && (
                  <small className="drawer__nav-note">
                    {build ? `Data from ${formatShortDate(build)}, licences, credits` : 'Licences and credits'}
                  </small>
                )}
              </Link>
            </li>
          ))}
        </ul>

        <section className="drawer__section">
          <h3>About</h3>
          <p>
            OSMDiffs compares the shops, restaurants, transit stops and other places that AllThePlaces collects from
            official websites with OpenStreetMap, to find places that OpenStreetMap is missing or has out of date.
          </p>
          <a href="https://github.com/brawer/osmdiffs" target="_blank" rel="noreferrer" className="drawer__icon-link">
            <img src={githubIconDataUri()} alt="" width="16" height="16" />
            brawer/osmdiffs
          </a>
          <a
            href="https://github.com/brawer/osmdiffs-app"
            target="_blank"
            rel="noreferrer"
            className="drawer__icon-link"
          >
            <img src={githubIconDataUri()} alt="" width="16" height="16" />
            brawer/osmdiffs-app
          </a>
        </section>

        <section className="drawer__section">
          <h3>Download</h3>
          <p>The weekly output files, what is in them, and how to read them.</p>
          <a href="https://github.com/brawer/osmdiffs/tree/main/docs/outputs" target="_blank" rel="noreferrer">
            Output files &amp; download docs
          </a>
        </section>

        <section className="drawer__section">
          <h3>Author</h3>
          <p className="drawer__author">
            <a href="https://brawer.ch/" target="_blank" rel="noreferrer">
              Sascha Brawer
            </a>
            <span aria-hidden="true"> · </span>
            sascha@brawer.ch
          </p>
        </section>
      </nav>
    </>
  );
}
