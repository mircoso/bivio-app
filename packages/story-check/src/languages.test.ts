/** The languages of every book of the repository hold the same texts. */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { placeholderNames } from '../../engine/src/text';

type Texts = Record<string, string>;

const root = fileURLToPath(new URL('../../../', import.meta.url));

/** What the texts of two languages do not share: keys, and the placeholders of a key. */
function differences(base: Texts, other: Texts): string[] {
  const names = (texts: Texts, key: string) => placeholderNames(texts[key] ?? '').sort();
  return [...new Set([...Object.keys(base), ...Object.keys(other)])].sort().flatMap((key) => {
    if (!Object.hasOwn(other, key)) {
      return [`${key}: missing`];
    }
    if (!Object.hasOwn(base, key)) {
      return [`${key}: not in the base language`];
    }
    const [asked, given] = [names(base, key).join(), names(other, key).join()];
    return asked === given ? [] : [`${key}: placeholders "${given}" instead of "${asked}"`];
  });
}

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;

/** Each language beside the base one of its book, for the books written in more than one. */
const translations = ['stories', 'drafts']
  .map((parent) => join(root, parent))
  .filter((parent) => existsSync(parent))
  .flatMap((parent) => readdirSync(parent).map((book) => join(parent, book)))
  .filter((folder) => existsSync(join(folder, 'story.json')))
  .flatMap((folder) => {
    const base = String(json(join(folder, 'story.json')).baseLanguage);
    const texts = (language: string) => json(join(folder, 'locales', `${language}.json`)) as Texts;
    return readdirSync(join(folder, 'locales'))
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .filter((language) => language !== base)
      .map((language) => ({
        name: `${folder.slice(root.length)} in ${language}`,
        base: () => texts(base),
        other: () => texts(language),
      }));
  });

describe('the languages of a book', () => {
  it('are compared for the books there are', () => {
    expect(translations.length).toBeGreaterThan(0);
  });

  it.each(translations)('have the same keys and placeholders: $name', ({ base, other }) => {
    expect(differences(base(), other())).toEqual([]);
  });

  it.each<[string, Texts, string[]]>([
    ['a missing key', { a: 'Hello, {name}' }, ['b: missing']],
    ['a key too many', { a: '{name}', b: 'B', c: 'C' }, ['c: not in the base language']],
    ['a placeholder left out', { a: 'Hello', b: 'B' }, ['a: placeholders "" instead of "name"']],
    [
      'a placeholder translated',
      { a: 'Hello, {nome}', b: 'B' },
      ['a: placeholders "nome" instead of "name"'],
    ],
    [
      'a placeholder too many',
      { a: '{name}', b: 'B {name}' },
      ['b: placeholders "name" instead of ""'],
    ],
  ])('tells %s', (_, other, expected) => {
    expect(differences({ a: 'Ciao, {name}', b: 'B' }, other)).toEqual(expected);
  });
});
