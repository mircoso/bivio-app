/*
 * Bivio - digital gamebooks in your browser.
 * Copyright (C) 2026 Mirco Solato
 * Licensed under the GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later). See LICENSE.
 */
/**
 * The moderation page: a page of its own, not a screen of the app. It counts no visit, registers no
 * worker and is not kept on the device; nothing of the app leads to it.
 */
import '@fontsource-variable/literata';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/700.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import library from 'virtual:bivio/library';
import { listingOf } from '../books/library';
import { bookText } from '../books/listing';
import { FALLBACK_LANGUAGE, uiLanguages } from '../i18n';
import { preferredLanguage } from '../i18n/match';
import { readPreference } from '../i18n/preference';
import '../styles.css';
import { createModerationService } from './client';
import './moderation.css';
import { Moderation } from './Moderation';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing #root element');
}

/** As the app chooses it, among the languages this page is written in. */
const saved = readPreference();
const language = preferredLanguage(
  saved === null ? navigator.languages : [saved, ...navigator.languages],
  uiLanguages,
  FALLBACK_LANGUAGE,
);

const service = createModerationService({
  base: new URL('api/moderation/', document.baseURI),
  fetcher: (url, init) => fetch(url, init),
});
const books = new Map(library.books.map((card) => [card.id, card]));

createRoot(container).render(
  <StrictMode>
    <Moderation
      service={service}
      titleOf={(id) => {
        const card = books.get(id);
        if (!card) {
          return null;
        }
        const text = bookText(listingOf(card), language);
        return { title: text(card.titleKey), language: text.language };
      }}
      language={language}
    />
  </StrictMode>,
);
