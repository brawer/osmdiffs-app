// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// In a disputed area, what the address editor shows under the country
// (osmdiffs-app#189): the countries that claim it, each with its tag and
// boundaries in OpenStreetMap. We take no position: the texts are about
// what OpenStreetMap records, not about whose the area is, and they link
// there. No value can be picked. The countries' names stand on their own,
// not in a sentence, since many languages would have to inflect them, and
// Intl.DisplayNames can't.

import { useEffect, useRef } from 'react';
import type { AddressClaim } from '../../lib/data/editsTiles.ts';
import { countryName } from '../../lib/language.ts';
import { t } from '../../lib/messages.ts';
import { unitName } from './addressForm.ts';
import { osmUrl } from './sourceLinks.ts';

const WIKI_URL = 'https://wiki.openstreetmap.org/wiki/Disputed_territories';

export default function AddressClaims({ claims, ownTag }: { claims: readonly AddressClaim[]; ownTag: string | undefined }) {
  // Opens below the field, where there may be no room left.
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.scrollIntoView?.({ block: 'nearest' }), []);
  return (
    <div ref={ref} className="addr__claims">
      {ownTag && (
        <p className="addr__own-tag">
          <span>{t('addresseditor.claims.owntag')}</span>
          <code dir="ltr">addr:country={ownTag}</code>
        </p>
      )}
      <p>{t('addresseditor.claims.intro')}</p>
      <ul>
        {claims.map(({ country, state, boundaries }) => {
          const stateName = state && unitName(state.names);
          // Of several boundaries, any may be the state's, so they go by
          // their ids.
          const linkName = boundaries.length === 1 ? stateName : undefined;
          return (
            <li key={country}>
              <span className="addr__claim">
                <b>{countryName(country)}</b>
                {stateName && !linkName && <bdi>{stateName}</bdi>}
                {boundaries.map((boundary) => (
                  <a key={osmUrl(boundary)} href={osmUrl(boundary)} target="_blank" rel="noreferrer">
                    <bdi>{linkName ?? `${boundary.type}/${boundary.id}`}</bdi> <span aria-hidden="true">↗</span>
                  </a>
                ))}
              </span>
              <code dir="ltr">claimed_by={country}</code>
            </li>
          );
        })}
      </ul>
      <p>{t('addresseditor.claims.policy')}</p>
      <p>
        <a href={WIKI_URL} target="_blank" rel="noreferrer">
          {t('addresseditor.claims.wiki')} <span aria-hidden="true">↗</span>
        </a>
      </p>
    </div>
  );
}
