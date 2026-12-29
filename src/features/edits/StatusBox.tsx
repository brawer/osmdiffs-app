// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import type { ReactNode } from 'react';
import type { StatusLevel, StatusLine } from './status.ts';

// Drawn like the contact card's icons, in the same column.
const ICONS: Readonly<Record<StatusLevel, ReactNode>> = {
  ok: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.7 2.7L16 9.5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.8v.01" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 4.5 2.9 17.3A2 2 0 0 0 4.6 20.3h14.8a2 2 0 0 0 1.7-3L13.7 4.5a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5v4M12 16.8v.01" />
    </>
  ),
  error: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5M12 16.2v.01" />
    </>
  ),
};

// A panel's verdict at a glance, above the contact card and in its style:
// a box with a line for each thing to know, whose icon is green, grey,
// amber or red.
export default function StatusBox({ lines }: { lines: StatusLine[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="status-box" role="status">
      {lines.map((line, i) => (
        <div key={i} className={`status-box__line status-box__line--${line.level}`}>
          <svg className="status-box__icon" viewBox="0 0 24 24" aria-hidden="true">
            {ICONS[line.level]}
          </svg>
          <div className="status-box__words">
            {line.title && <b>{line.title}</b>}
            {line.title && ' '}
            {(line.text || line.links) && (
              <p>
                {line.text}
                {line.links?.map((link, j) => (
                  <span key={link.href}>
                    {j === 0 ? ' ' : ' · '}
                    <a href={link.href} target="_blank" rel="noreferrer">
                      <bdi>{link.label}</bdi>
                    </a>
                  </span>
                ))}
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
