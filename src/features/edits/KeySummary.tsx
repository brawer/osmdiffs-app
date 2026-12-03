// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The panel at rest on a map filtered to one spider or Wikidata ID
// (osmdiffs-app#54): the key's name and number of edits, a bar per topic,
// and a link to its statistics page. The legend below it counts the
// key's edits in view by kind of place. A spider's map also shows its
// places that led to no edit (osmdiffs-app#74), counted here. A key
// stored as tiles has no topics to count: its tiles have one per edit,
// and only those in view.

import Link from '../../components/Link.tsx';
import { toSpider, toWikidata } from '../../components/linkTo.ts';
import { countBy, type KeyKind } from '../../lib/data/editsByKey.ts';
import type { KeyEditsState, KeyIndexState } from './useEditsByKey.ts';
import { actionCount, keyLabel } from './keyLabel.ts';
import { topicLabel } from './words.ts';

const numberFormat = new Intl.NumberFormat();

interface KeySummaryProps {
  kind: KeyKind;
  keyId: string;
  index: KeyIndexState;
  edits: KeyEditsState;
}

function StatsLink({ kind, keyId }: { kind: KeyKind; keyId: string }) {
  return (
    <Link to={kind === 'spider' ? toSpider(keyId) : toWikidata(keyId)} className="key-summary__stats">
      {kind === 'spider' ? 'Statistics of this spider' : 'Statistics of this Wikidata ID'} →
    </Link>
  );
}

export default function KeySummary({ kind, keyId, index, edits }: KeySummaryProps) {
  const entry = index.status === 'ready' ? index.index[kind][keyId] : undefined;
  const name = keyLabel(kind, keyId, entry);
  const collection = edits.status === 'ready' && edits.data.format === 'geojson' ? edits.data.collection : undefined;
  const context = collection?.context.length ?? entry?.context ?? 0;
  const total = collection?.features.length ?? entry?.edits;
  const topics = collection ? [...countBy(collection, 'topics')].sort((a, b) => b[1] - a[1]) : [];
  const actions = collection ? [...countBy(collection, 'action')].sort((a, b) => b[1] - a[1]) : [];
  const most = Math.max(1, ...topics.map(([, n]) => n));
  return (
    <section className="key-summary">
      <h2 className="detail__title">{name}</h2>
      <p className="key-summary__kind">
        {kind === 'spider' ? (
          'AllThePlaces spider'
        ) : (
          <>
            Brand, operator or network ·{' '}
            <a href={`https://www.wikidata.org/wiki/${keyId}`} target="_blank" rel="noreferrer">
              {keyId}
            </a>
          </>
        )}
      </p>
      {edits.status === 'missing' ? (
        <p className="key-summary__status">No suggested edits for {name} this week.</p>
      ) : edits.status === 'error' ? (
        <p className="key-summary__status">Couldn’t load the edits. Try again later.</p>
      ) : (
        <>
          <p className="key-summary__total">
            {total === undefined ? (
              'Loading the edits…'
            ) : (
              <>
                <b>{numberFormat.format(total)}</b> suggested {total === 1 ? 'edit' : 'edits'}
                {actions.length > 1 && (
                  <span className="key-summary__actions">
                    {actions.map(([action, n]) => actionCount(action, n)).join(' · ')}
                  </span>
                )}
                {context > 0 && (
                  <span className="key-summary__actions">
                    and {numberFormat.format(context)} {context === 1 ? 'place' : 'places'} from AllThePlaces with
                    no edit
                  </span>
                )}
              </>
            )}
          </p>
          {topics.length > 0 && (
            <ul className="key-summary__topics" aria-label="Edits by topic">
              {topics.map(([topic, n]) => (
                <li key={topic}>
                  <span className="key-summary__topic">{topicLabel(topic)}</span>
                  <span className="key-summary__bar" aria-hidden="true">
                    <span style={{ width: `${(100 * n) / most}%` }} />
                  </span>
                  <span className="key-summary__count">{numberFormat.format(n)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <StatsLink kind={kind} keyId={keyId} />
    </section>
  );
}
