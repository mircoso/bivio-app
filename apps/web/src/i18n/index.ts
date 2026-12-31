/**
 * The texts of the interface. Each file in `locales` is one language: adding a file adds it.
 */
import { isLanguageTag } from '@bivio/engine';
import { createInstance, type i18n as I18n } from 'i18next';
import { adProvider } from '../support/adRules';
import { adTexts } from '../support/adTexts';

const files = import.meta.glob<Record<string, unknown>>('../locales/*.json', {
  eager: true,
  import: 'default',
});

const isTexts = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The languages among the files of `locales`. A file that is not named with a language tag, or
 * holds no texts, is left out and named: the platform cannot name or format such a language.
 */
export function readUiLanguages(modules: Readonly<Record<string, unknown>>) {
  const resources: Record<string, { translation: Record<string, unknown> }> = {};
  const skipped: string[] = [];
  for (const [path, texts] of Object.entries(modules)) {
    const language = path.slice(path.lastIndexOf('/') + 1, -'.json'.length);
    if (isLanguageTag(language) && isTexts(texts)) {
      resources[language] = { translation: texts };
    } else {
      const file = `src/locales/${language}.json`;
      console.error(`${file} is left out: it is not a language of the interface`);
      skipped.push(file);
    }
  }
  return { resources, skipped: skipped.sort() };
}

const { resources, skipped } = readUiLanguages(files);

export const uiLanguages = Object.keys(resources).sort();
export const skippedUiFiles = skipped;

/** Used where the chosen language has no text: for one only a book is written in. */
export const FALLBACK_LANGUAGE = 'en';

export function createI18n(language: string): I18n {
  const instance = createInstance();
  void instance.init({
    resources,
    lng: language,
    fallbackLng: FALLBACK_LANGUAGE,
    // React escapes what it renders.
    interpolation: { escapeValue: false },
    // The resources are here: nothing to wait for.
    initAsync: false,
  });
  // With adverts on, no text may go on saying there are none.
  if (__WITH_ADS__ && adProvider() === 'house') {
    for (const [language, { without }] of Object.entries(adTexts())) {
      instance.addResourceBundle(language, 'translation', without, true, true);
    }
  }
  return instance;
}

/** The name of a language, written in that language; what is not a language keeps its own. */
export function languageName(code: string): string {
  if (!isLanguageTag(code)) {
    return code;
  }
  const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
  return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
}
