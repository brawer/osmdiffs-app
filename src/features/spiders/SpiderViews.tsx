// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The panel content for the spider list, a spider page and a Wikidata
// page, once the statistics are there. A spider's or a Wikidata ID's page
// filters the map to its edits (osmdiffs-app#61): `summary` says what is
// on the map, right below the page's title, even while the statistics
// load.

import type { ReactNode } from 'react';
import { compare, previousOf, type Comparison } from '../../lib/changes.ts';
import type { Bbox } from '../../lib/data/bbox.ts';
import type { SpiderStatsFile } from '../../lib/data/spiderStats.ts';
import type { KeyIndex } from '../../lib/data/editsByKey.ts';
import type { View } from '../../lib/route.ts';
import KeyEditsLink from '../edits/KeyEditsLink.tsx';
import SpiderList from './SpiderList.tsx';
import SpiderPage from './SpiderPage.tsx';
import StatsStatus from './StatsStatus.tsx';
import type { PreviousState, SpiderStatsState } from './useSpiderStats.ts';
import WikidataPage from './WikidataPage.tsx';

interface SpiderViewsProps {
  view: Exclude<View, { kind: 'map' } | { kind: 'sources' } | { kind: 'about' } | { kind: 'metrics' }>;
  state: SpiderStatsState;
  conflatedUrl: string | undefined;
  onZoomTo: (bbox: Bbox) => void;
  // For links to the edits of a key, once loaded.
  keyIndex?: KeyIndex | undefined;
  // On a spider's or a Wikidata ID's page, its edits on the map.
  summary?: ReactNode;
  // On the same pages, a chart of its metrics over time.
  trend?: ReactNode;
}

// One comparison per pair of files, kept while both are.
const comparisons = new WeakMap<SpiderStatsFile, WeakMap<SpiderStatsFile, Comparison | null>>();

function comparisonOf(file: SpiderStatsFile, previous: PreviousState): Comparison | null {
  if (previous.status !== 'ready') return null;
  let byPrevious = comparisons.get(file);
  if (!byPrevious) comparisons.set(file, (byPrevious = new WeakMap()));
  if (!byPrevious.has(previous.file)) byPrevious.set(previous.file, compare(file, previous.file));
  return byPrevious.get(previous.file) ?? null;
}

export default function SpiderViews({ view, state, conflatedUrl, onZoomTo, keyIndex, summary, trend }: SpiderViewsProps) {
  if (state.status !== 'ready') {
    return (
      <div className="stats">
        <h2 className="detail__title">{view.kind === 'spider' ? view.spider : view.kind === 'wikidata' ? view.qid : 'Spiders'}</h2>
        {summary}
        <StatsStatus state={state} />
      </div>
    );
  }
  const { file, previous } = state;
  const comparison = comparisonOf(file, previous);
  switch (view.kind) {
    case 'spiders':
      return <SpiderList file={file} previous={previous} comparison={comparison} keyIndex={keyIndex} />;
    case 'spider': {
      const stats = file.spiders.find((s) => s.spider === view.spider);
      if (!stats) {
        return (
          <div className="stats">
            <h2 className="detail__title">{view.spider}</h2>
            {summary}
            <p className="stats__note">This build has no statistics for a spider of that name.</p>
          </div>
        );
      }
      return (
        <SpiderPage
          key={stats.spider}
          stats={stats}
          bins={file.distanceBinsM}
          since={file.previous}
          previousState={previous}
          previous={previousOf(comparison, stats.spider)}
          previousHasCreates={comparison?.previousHasCreates ?? false}
          conflatedUrl={conflatedUrl}
          onZoomTo={onZoomTo}
          trend={trend}
          editsLink={summary ?? <KeyEditsLink kind="spider" keyId={stats.spider} index={keyIndex} className="stats__edits" />}
        />
      );
    }
    case 'wikidata':
      return (
        <WikidataPage
          file={file}
          qid={view.qid}
          trend={trend}
          editsLink={summary ?? <KeyEditsLink kind="wikidata" keyId={view.qid} index={keyIndex} className="stats__edits" />}
        />
      );
  }
}
