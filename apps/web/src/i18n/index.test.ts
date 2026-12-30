import { isLanguageTag } from '@bivio/engine';
import { describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import { createI18n, languageName, readUiLanguages, skippedUiFiles, uiLanguages } from './index';

const keys = (document: object, prefix = ''): string[] =>
  Object.entries(document).flatMap(([name, value]) =>
    typeof value === 'object' ? keys(value, `${prefix}${name}.`) : [prefix + name],
  );

// Read from the folder itself: a language added there is tested without changing this file.
const files = Object.entries(
  import.meta.glob<object>('../locales/*.json', { eager: true, import: 'default' }),
).map(([path, texts]) => ({ name: path.slice('../locales/'.length, -'.json'.length), texts }));

describe('the languages of the interface', () => {
  it('are those of the files present', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(uiLanguages).toEqual(files.map(({ name }) => name).sort());
  });

  it('are all in files named with a language tag', () => {
    expect(files.filter(({ name }) => !isLanguageTag(name))).toEqual([]);
    expect(skippedUiFiles).toEqual([]);
  });

  it('leave out and report a file that is not a language, or holds no texts', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const texts = { language: { label: 'Lingua' } };

    const read = readUiLanguages({
      '../locales/it.json': texts,
      '../locales/pt_BR.json': texts,
      '../locales/pt-BR.json': texts,
      '../locales/fr.json': 'not texts',
      '../locales/de.json': [],
    });

    expect(Object.keys(read.resources).sort()).toEqual(['it', 'pt-BR']);
    expect(read.skipped).toEqual([
      'src/locales/de.json',
      'src/locales/fr.json',
      'src/locales/pt_BR.json',
    ]);
    expect(errors).toHaveBeenCalledTimes(3);
  });

  it('have the same texts, none of them empty', () => {
    const expected = keys(en).sort();
    for (const { name, texts } of files) {
      expect(keys(texts).sort(), name).toEqual(expected);
      expect(JSON.stringify(texts).includes('""'), name).toBe(false);
    }
  });

  it('can be switched, falling back to English for one that is not there', async () => {
    const i18n = createI18n('it');
    expect(i18n.t('language.label')).toBe('Lingua');

    // A tag kept for private use: no file of the interface will ever bear it.
    await i18n.changeLanguage('qaa');

    expect(i18n.t('language.label')).toBe('Language');
  });

  it('never fail to be named, whatever they are called', () => {
    expect(['pt_BR', '', 'not a tag'].map(languageName)).toEqual(['pt_BR', '', 'not a tag']);
  });

  it('are accepted by the check only when the browser accepts them too', () => {
    const parts = ['a', 'it', 'ita', 'Hant', 'BR', '12', '419', '1901', 'rozaj', 'abcdefghi', ''];
    const tags = parts.flatMap((first) =>
      parts.flatMap((second) =>
        parts.flatMap((third) => [first, `${first}-${second}`, `${first}-${second}-${third}`]),
      ),
    );

    const refused = tags.filter((tag) => {
      try {
        return isLanguageTag(tag) && Intl.getCanonicalLocales(tag).length === 0;
      } catch {
        return true;
      }
    });

    expect(refused.filter(isLanguageTag)).toEqual([]);
    expect(tags.filter(isLanguageTag).length).toBeGreaterThan(20);
  });

  it('are named each in its own language', () => {
    expect(['en', 'it', 'fr'].map(languageName)).toEqual(['English', 'Italiano', 'Français']);
  });
});
