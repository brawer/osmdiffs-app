// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// A payment method's logo: a Simple Icons path in the brand's colour, one
// of our drawings, or, for a method without a logo or a key that the
// config doesn't know, its name set as a small word mark.

import { createElement, Fragment, type CSSProperties, type ReactNode } from 'react';
import { logoOf, nameIn, titleOfKey, type DrawnNode, type Method } from './methods.ts';

// SVG's attribute names as React's: stroke-width is strokeWidth.
function camel(attrs: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), v]));
}

function drawn(nodes: readonly DrawnNode[]): ReactNode[] {
  return nodes.map(([tag, attrs, children], i) =>
    createElement(tag, { key: i, ...camel(attrs) }, typeof children === 'string' ? children : drawn(children)),
  );
}

export default function PaymentLogo({ method, tagKey }: { method: Method | undefined; tagKey: string }) {
  const logo = logoOf(method);
  if (!method || !logo) {
    const text = method ? (method.short ?? nameIn(method.name)) : titleOfKey(tagKey);
    // A word in camel case may break where its next part starts:
    // Post-Finance, Pay-Pal.
    const parts = text.split(/(?<=\p{Ll})(?=\p{Lu})/u);
    const longest = Math.max(...parts.flatMap((p) => p.split(/\s+/)).map((w) => w.length));
    return (
      <span className={`pay-logo pay-logo--mark ${longest > 8 ? 'pay-logo--long' : ''}`} aria-hidden="true">
        {parts.map((part, i) => (
          <Fragment key={i}>
            {i > 0 && <wbr />}
            {part}
          </Fragment>
        ))}
      </span>
    );
  }
  const dark = `pay-logo--dark-${method.dark ?? 'none'}`;
  if ('d' in logo) {
    return (
      <svg
        className={`pay-logo pay-logo--brand ${dark}`}
        viewBox={logo.viewBox}
        style={{ '--pay-brand': logo.color } as CSSProperties}
        aria-hidden="true"
      >
        <path d={logo.d} />
      </svg>
    );
  }
  const square = logo.viewBox.split(' ').slice(2).join(' ') === '24 24';
  return (
    <svg
      className={`pay-logo ${square ? 'pay-logo--icon' : 'pay-logo--badge'} ${dark}`}
      viewBox={logo.viewBox}
      aria-hidden="true"
      {...camel(logo.attrs)}
    >
      {drawn(logo.children)}
    </svg>
  );
}
