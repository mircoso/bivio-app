/**
 * The texts of the moderation page: one file for each language of the interface. They are apart from
 * those of the app, so that no reader is sent what only the author sees.
 */
import type { i18n as I18n } from 'i18next';
import { createI18n } from '../i18n';

const files = import.meta.glob<Record<string, unknown>>('./locales/*.json', {
  eager: true,
  import: 'default',
});

export const moderationTexts = Object.fromEntries(
  Object.entries(files).map(([path, texts]) => [
    path.slice('./locales/'.length, -'.json'.length),
    texts,
  ]),
);

export function createModerationI18n(language: string): I18n {
  const instance = createI18n(language);
  for (const [code, texts] of Object.entries(moderationTexts)) {
    instance.addResourceBundle(code, 'translation', texts, true, true);
  }
  return instance;
}
