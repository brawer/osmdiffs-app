// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { formatShortDate } from '../features/sources/format.ts';
import { versionDate } from '../lib/data/bom.ts';
import type { View } from '../lib/route.ts';
import Link from './Link.tsx';
import { toView } from './linkTo.ts';

interface DrawerProps {
  open: boolean;
  onClose: () => void;
  // The data build's version (its release date), once known.
  buildVersion: string | undefined;
  view: View;
  // Whether this release has metrics for the dashboard.
  hasMetrics: boolean;
}

const NAV: { label: string; view: View; active: (v: View) => boolean }[] = [
  { label: 'Map', view: { kind: 'map' }, active: (v) => v.kind === 'map' },
  {
    label: 'Spiders',
    view: { kind: 'spiders' },
    active: (v) => v.kind === 'spiders' || v.kind === 'spider' || v.kind === 'wikidata',
  },
  { label: 'Metrics', view: { kind: 'metrics', by: 'places' }, active: (v) => v.kind === 'metrics' },
  { label: 'Sources', view: { kind: 'sources' }, active: (v) => v.kind === 'sources' },
  { label: 'About OSMDiffs', view: { kind: 'about' }, active: (v) => v.kind === 'about' },
];

export default function Drawer({ open, onClose, buildVersion, view, hasMetrics }: DrawerProps) {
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
          {NAV.filter((item) => hasMetrics || item.view.kind !== 'metrics').map((item) => (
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
                {item.view.kind === 'metrics' && (
                  <small className="drawer__nav-note">How much is in OpenStreetMap, week by week</small>
                )}
                {item.view.kind === 'about' && (
                  <small className="drawer__nav-note">What it is, code, downloads</small>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
