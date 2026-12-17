// SPDX-FileCopyrightText: 2026 Sascha Brawer <sascha@brawer.ch>
// SPDX-License-Identifier: MIT

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { trackVisualViewport } from './lib/keyboard.ts';
import { installPressFeedback } from './lib/press.ts';
import './theme.css';
import './app.css';

installPressFeedback();
trackVisualViewport();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
