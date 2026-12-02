// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { Fragment } from 'react';

// A tag key such as "operator:wikidata", allowed to wrap after its colons
// rather than mid-word.
export default function BreakableKey({ text }: { text: string }) {
  const parts = text.split(':');
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <>
              :<wbr />
            </>
          )}
        </Fragment>
      ))}
    </>
  );
}
