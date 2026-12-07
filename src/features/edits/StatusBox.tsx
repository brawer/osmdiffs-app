// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import type { StatusLine } from './status.ts';

const ICONS = { ok: '✓', warning: '!', error: '!' } as const;

// A panel's verdict at a glance: one tinted box per line, green, yellow
// or red.
export default function StatusBox({ lines }: { lines: StatusLine[] }) {
  if (lines.length === 0) return null;
  return (
    <div className="status-box" role="status">
      {lines.map((line, i) => (
        <p key={i} className={`status-box__line status-box__line--${line.level}`}>
          <span className="status-box__icon" aria-hidden="true">
            {ICONS[line.level]}
          </span>
          <span>
            {line.title && <b>{line.title}</b>}
            {line.title && line.text && ' '}
            {line.text}
            {line.links?.map((link, j) => (
              <span key={link.href}>
                {j === 0 ? ' ' : ' · '}
                <a href={link.href} target="_blank" rel="noreferrer">
                  {link.label}
                </a>
              </span>
            ))}
          </span>
        </p>
      ))}
    </div>
  );
}
