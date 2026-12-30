/** Every colour a page can be read in, of every book and of the app itself, keeps AA contrast. */
import { readFileSync } from 'node:fs';
import { contrast, MIN_CONTRAST, TEXT_PAIRS, type Palette } from '@bivio/engine';
import { describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';

// Read as a file: the tests do not process style sheets.
const styles = readFileSync('src/styles.css', 'utf8').replaceAll('\r', '');

/** The colours of the app itself, which a mood without a theme keeps. */
function ofTheApp(): [string, Palette][] {
  const blocks = [...styles.matchAll(/:root \{([^}]*--paper: #[^}]*)\}/g)];
  return blocks.map(([, body], i) => [
    `app, ${i === 0 ? 'light' : 'dark'}`,
    Object.fromEntries(
      [...(body ?? '').matchAll(/--([a-z]+): (#[0-9a-f]{6});/g)].map(([, name, colour]) => [
        name,
        colour,
      ]),
    ) as Palette,
  ]);
}

const books = loadCatalogue(
  import.meta.glob('../../../../stories/*/story.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../stories/*/locales/*.json', { eager: true, import: 'default' }),
).books;

const ofTheBooks = books.flatMap((book) =>
  Object.entries(book.story.themes).flatMap(([mood, theme]) =>
    (['light', 'dark'] as const).map((scheme): [string, Palette] => [
      `${book.id}, ${mood}, ${scheme}`,
      theme[scheme],
    ]),
  ),
);

const hard = (palettes: [string, Palette][]) =>
  palettes.flatMap(([name, palette]) =>
    TEXT_PAIRS.filter(
      ([text, ground]) => !(contrast(palette[text], palette[ground]) >= MIN_CONTRAST),
    ).map(([text, ground]) => `${name}: ${text} on ${ground}`),
  );

describe('colours', () => {
  it('of the app are easy to read by day and by night', () => {
    const palettes = ofTheApp();

    expect(palettes.map(([name]) => name)).toEqual(['app, light', 'app, dark']);
    expect(hard(palettes)).toEqual([]);
  });

  it('of every mood of every book are easy to read by day and by night', () => {
    expect(ofTheBooks.length).toBeGreaterThan(0);
    expect(hard(ofTheBooks)).toEqual([]);
  });
});
