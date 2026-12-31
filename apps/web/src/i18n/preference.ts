/** The language the reader has chosen, kept in the browser. */
import { isLanguageTag } from '@bivio/engine';
import { browserKeyValueStore } from '../platform/storage';

const PREFERENCE = 'bivio.language';

/** Where the browser keeps nothing, the choice lasts as long as the page. */
export function readPreference(): string | null {
  try {
    const storage = browserKeyValueStore();
    const saved = storage?.getItem(PREFERENCE) ?? null;
    if (saved !== null && !isLanguageTag(saved)) {
      console.warn(`The saved language "${saved}" is not one: it is forgotten`);
      storage?.removeItem(PREFERENCE);
      return null;
    }
    return saved;
  } catch {
    return null;
  }
}

export function writePreference(language: string): void {
  try {
    browserKeyValueStore()?.setItem(PREFERENCE, language);
  } catch {
    // Nothing to do: the language is still the chosen one for this visit.
  }
}
