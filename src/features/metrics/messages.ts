// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

// The metrics dashboard's messages. They have a catalog of their own,
// src/locales/metrics/, which loads with the dashboard only, and isn't on
// Weblate yet; see docs/localization.md.

import catalogs from '../../locales/metrics/messages.gen.json';
import { translator } from '../../lib/messages.ts';

export type MetricsMessageId = keyof (typeof catalogs)['en'];

export const t = translator<MetricsMessageId>(catalogs);
