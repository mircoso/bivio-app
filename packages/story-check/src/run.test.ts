import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { run } from './run';

const story = {
  formatVersion: 1,
  id: 'sample',
  baseLanguage: 'it',
  titleKey: 'story.title',
  start: 'start',
  endings: { victory: { titleKey: 'ending.victory' } },
  sections: { start: { type: 'ending', textKey: 'start.text', ending: 'victory' } },
};
const texts = { 'story.title': 'A', 'ending.victory': 'B', 'start.text': 'C' };

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'story-check-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(path: string, content: unknown): void {
  const file = join(root, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
}

function book(folder: string, document: unknown = story, it: unknown = texts): void {
  write(`${folder}/story.json`, document);
  write(`${folder}/locales/it.json`, it);
}

function check(...args: string[]): { code: number; output: string } {
  const lines: string[] = [];
  const code = run(args, root, (line) => lines.push(line));
  return { code, output: lines.join('\n') };
}

describe('story-check', () => {
  it('succeeds on a sound book and says so', () => {
    book('one');

    expect(check('one')).toEqual({
      code: 0,
      output: [
        'one: explored 1 state of at most 1000000: all of them',
        'one: 0 errors, 0 warnings',
      ].join('\n'),
    });
  });

  it('fails on a locale file whose name is not a language tag', () => {
    book('one');
    write('one/locales/pt_BR.json', texts);

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error invalid-language locales/pt_BR.json: "pt_BR" is not a language tag: ' +
        'name the file like it.json, en.json or pt-BR.json',
    );
  });

  it('fails on an unknown genre, a bad age and an unknown layout', () => {
    const wrong = { genres: ['western'], audience: { minAge: 1 }, layout: 'comic' };
    book('one', { ...story, ...wrong });

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain('error invalid-story story.json genres.0:');
    expect(output).toContain('error invalid-story story.json audience.minAge:');
    expect(output).toContain('error invalid-story story.json layout:');
  });

  it('says which pages of a picture book lack a picture or are long', () => {
    book('one', { ...story, layout: 'picture' }, { ...texts, 'start.text': 'a'.repeat(281) });

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error missing-picture story.json sections.start.image: the picture layout needs a ' +
        'picture on every section',
    );
    expect(output).toContain(
      'warning long-page locales/it.json sections.start: 281 characters, more than the 280 a ' +
        'beginning reader is asked to get through',
    );
  });

  it('says how much the pictures of a book weigh, notes about them left out', () => {
    const cover = { src: 'images/cover.webp', altKey: 'alt' };
    book('one', { ...story, cover }, { ...texts, alt: 'E' });
    write('one/images/cover.webp', 'x'.repeat(3000));
    write('one/images/README.md', 'y'.repeat(9000));

    const { code, output } = check('one');

    expect(code).toBe(0);
    expect(output).toContain('one: pictures: 1 file, 3 KB in all');
  });

  it('fails on a book with errors, printing each with its file and place', () => {
    book('one', story, { ...texts, 'old.text': 'D' });

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error unused-text-key locales/it.json old.text: no part of the story uses this text',
    );
    expect(output).toContain('one: 1 error, 0 warnings');
  });

  it('succeeds on a book with warnings only', () => {
    book('one', { ...story, keywords: ['warned'] });

    const { code, output } = check('one');

    expect(code).toBe(0);
    expect(output).toContain(
      'warning unused-declaration story.json keywords.warned: keyword "warned" is declared and never used',
    );
  });

  it('checks every book of a folder of books, and fails if one of them does', () => {
    book('all/good');
    book('all/bad', { ...story, start: 'nowhere' });

    const { code, output } = check('all');

    expect(code).toBe(1);
    expect(output).toContain('unknown section "nowhere"');
    expect(output).toContain(`${join('all', 'good')}: 0 errors, 0 warnings`);
  });

  it('accepts several folders', () => {
    book('one');
    book('two');

    expect(check('one', 'two').output.split('\n')).toHaveLength(4);
  });

  it.each([
    ['a missing story file', () => write('one/locales/it.json', texts), 'story.json'],
    ['a story that is not JSON', () => book('one', '{'), 'story.json'],
    ['a locale that is not JSON', () => book('one', story, '{'), 'locales/it.json'],
  ])('fails on %s', (_label, arrange, file) => {
    arrange();

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(`error unreadable-file ${file}`);
    expect(output).toContain('one: 1 error, 0 warnings');
  });

  it('reports a book with no locale at all', () => {
    write('one/story.json', story);

    expect(check('one').output).toContain('missing-base-locale');
  });

  it.each([['absent'], ['empty']])('fails on the folder %s, with no book in it', (folder) => {
    mkdirSync(join(root, 'empty'));

    const { code, output } = check(folder);

    expect(code).toBe(1);
    expect(output).toContain(`${folder}: no book found`);
  });

  it('says that a file is not a folder, without failing in an unexpected way', () => {
    book('one');

    const { code, output } = check('one/story.json');

    expect(code).toBe(1);
    expect(output).toContain('one/story.json: not a folder');
  });

  it('reports a section written twice, which reading the file would hide', () => {
    const text = JSON.stringify(story).replace(
      '"sections":{',
      '"sections":{"start":{"type":"ending","textKey":"start.text","ending":"victory"},',
    );
    book('one', text);

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error duplicate-key story.json sections.start: written more than once, only the last one counts',
    );
  });

  it('reports a text written twice in a language', () => {
    book('one', story, JSON.stringify(texts).replace('{', '{"start.text":"X",'));

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain('error duplicate-key locales/it.json start.text');
  });

  it('explains how to use it when given nothing', () => {
    const { code, output } = check();

    expect(code).toBe(2);
    expect(output).toContain('Usage: npm run story-check -- <story folder>');
  });
});

const road = {
  ...story,
  sections: {
    start: {
      type: 'choices',
      textKey: 'start.text',
      choices: [{ id: 'go', textKey: 'go.text', to: 'end' }],
    },
    end: { type: 'ending', textKey: 'start.text', ending: 'victory' },
  },
};
const roadTexts = { ...texts, 'go.text': 'D' };
const walks = (ending: string) => ({
  walkthroughs: [{ name: 'the road', actions: ['go'], reach: { ending } }],
});

describe('story-check on how much it has seen', () => {
  it('says that the exploration stopped, and never that all is well', () => {
    book('one', road, roadTexts);

    const { code, output } = check('--max-states', '1', 'one');

    expect(code).toBe(0);
    expect(output).toContain('one: explored 1 state of at most 1: INCOMPLETE');
    expect(output).toContain('one: random play: 1000 games, seed 1');
    expect(output).toContain(
      'one: played: sections 2 of 2, choices 1 of 1, endings 1 of 1 ' +
        '(having played a part does not prove it has no fault)',
    );
    expect(output).toContain('one: 0 errors, 1 warning, NOT ALL CHECKED');
  });

  it('plays the walkthroughs of the book', () => {
    book('one', road, roadTexts);
    write('one/walkthroughs.json', walks('victory'));

    const { code, output } = check('one');

    expect(code).toBe(0);
    expect(output).toContain('one: walkthroughs: 1 of 1 passed');
    expect(output).toContain('one: played: sections 2 of 2');
  });

  it('fails on a walkthrough that no longer arrives', () => {
    book(
      'one',
      { ...road, endings: { ...road.endings, other: { titleKey: 'story.title' } } },
      roadTexts,
    );
    write('one/walkthroughs.json', walks('other'));

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error walkthrough-failed walkthroughs.json walkthroughs.0: "the road" ends in the section "end", ' +
        'not where it says',
    );
    expect(output).toContain('one: walkthroughs: 0 of 1 passed');
  });

  it('says which step of a walkthrough cannot be taken', () => {
    book('one', road, roadTexts);
    write('one/walkthroughs.json', {
      walkthroughs: [{ name: 'lost', actions: ['swim'], reach: { ending: 'victory' } }],
    });

    expect(check('one').output).toContain(
      '"lost" cannot take step 1, "swim", in the section "start"',
    );
  });

  it('fails on walkthroughs that cannot be read', () => {
    book('one', road, roadTexts);
    write('one/walkthroughs.json', '{');

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain('error unreadable-file walkthroughs.json');
  });

  it('plays the games asked for, from the seed asked for', () => {
    book('one', road, roadTexts);

    expect(check('--random-games', '3', '--seed', '9', 'one').output).toContain(
      'one: random play: 3 games, seed 9',
    );
  });

  it.each([
    [['--max-states', '0', 'one']],
    [['--random-games', 'many', 'one']],
    [['--seed']],
    [['--deep', 'one']],
    [['--max-states', '5']],
  ])('explains itself when given %s', (args) => {
    book('one', road, roadTexts);

    const { code, output } = check(...args);

    expect(code).toBe(2);
    expect(output).toContain('Usage: ');
  });
});

describe('story-check on the pictures of a book', () => {
  const pictured = {
    ...story,
    cover: { src: 'images/cover.svg', altKey: 'cover.alt' },
  };
  const described = { ...texts, 'cover.alt': 'E' };

  it('accepts a declared picture that is there, and notes about it', () => {
    book('one', pictured, described);
    write('one/images/cover.svg', '<svg/>');
    write('one/images/README.md', 'Notes');

    expect(check('one').output).toContain('one: 0 errors, 0 warnings');
  });

  it('fails when a declared picture is not in the folder', () => {
    book('one', pictured, described);

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error missing-image story.json cover.src: "images/cover.svg" is not in the book',
    );
  });

  it('fails on a picture over the size limit', () => {
    book('one', pictured, described);
    write('one/images/cover.svg', 'x'.repeat(200 * 1024 + 1));

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error image-too-large story.json cover.src: "images/cover.svg" is 204801 bytes, ' +
        'more than the 204800 allowed',
    );
  });

  it('fails on a type browsers do not show', () => {
    book('one', { ...story, cover: { src: 'images/cover.bmp', altKey: 'cover.alt' } }, described);
    write('one/images/cover.bmp', 'BM');

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error unsupported-image-type story.json cover.src: "images/cover.bmp" is not an svg, ' +
        'png, jpg, jpeg or webp file (lower case)',
    );
  });

  it('fails on an empty picture', () => {
    book('one', pictured, described);
    write('one/images/cover.svg', '');

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain('error empty-image story.json cover.src: "images/cover.svg" is empty');
  });

  // A folder or a file whose name differs in case is found by some systems and not by others,
  // the ones that build the app among them.
  it.each(['one/Images/cover.svg', 'one/images/Cover.svg'])(
    'fails when the file differs in case from what the story says: %s',
    (file) => {
      book('one', pictured, described);
      write(file, '<svg/>');

      const { code, output } = check('one');

      expect(code).toBe(1);
      expect(output).toContain('error missing-image story.json cover.src');
    },
  );

  it('fails on an extension in upper case, and says that case counts', () => {
    book('one', { ...story, cover: { src: 'images/cover.SVG', altKey: 'cover.alt' } }, described);
    write('one/images/cover.SVG', '<svg/>');

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error unsupported-image-type story.json cover.src: "images/cover.SVG" is not an svg, ' +
        'png, jpg, jpeg or webp file (lower case)',
    );
  });

  it('warns about a file that nothing shows, in the folder or below it', () => {
    book('one');
    write('one/images/old.png', 'x');
    write('one/images/drafts/sketch.png', 'x');

    const { code, output } = check('one');

    expect(code).toBe(0);
    expect(output).toContain(
      'warning unused-image images/drafts/sketch.png: nothing in the story shows',
    );
    expect(output).toContain('warning unused-image images/old.png');
    expect(output).toContain('one: 0 errors, 2 warnings');
  });
  it('compares the measures of a map with those of its picture', () => {
    const mapped = {
      ...story,
      map: {
        image: { src: 'images/coast.svg', altKey: 'map.alt', width: 800, height: 600 },
        points: [{ id: 'here', nameKey: 'point.here', x: 10, y: 10, sections: ['start'] }],
        ways: [],
      },
    };
    book('one', mapped, { ...texts, 'map.alt': 'D', 'point.here': 'E' });
    write('one/images/coast.svg', '<svg viewBox="0 0 800 900"/>');

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error map-picture-proportions story.json map.image: the map is 800 by 600, ' +
        'the picture "images/coast.svg" 800 by 900: not the same proportions',
    );
  });
});

describe('story-check --strict', () => {
  /** Two ways from the start, each to an ending of its own. */
  const fork = {
    ...story,
    endings: { victory: { titleKey: 'ending.victory' }, other: { titleKey: 'ending.victory' } },
    sections: {
      start: {
        type: 'choices',
        textKey: 'start.text',
        choices: [
          { id: 'go', textKey: 'go.text', to: 'end' },
          { id: 'stay', textKey: 'go.text', to: 'still' },
        ],
      },
      end: { type: 'ending', textKey: 'start.text', ending: 'victory' },
      still: { type: 'ending', textKey: 'start.text', ending: 'other' },
    },
  };
  /** Stopped at once and with no random games: only the walkthrough, one way of two, is played. */
  const half = ['--max-states', '1', '--random-games', '0'];
  const forked = () => {
    book('one', fork, roadTexts);
    write('one/walkthroughs.json', walks('victory'));
  };

  it('fails on a book that was not explored whole, and says why', () => {
    book('one', road, roadTexts);

    const { code, output } = check('--max-states', '1', '--strict', 'one');

    expect(code).toBe(1);
    expect(output).toContain('one: 0 errors, 1 warning, NOT ALL CHECKED');
    expect(output).toContain('one: failed by --strict: not every state was explored');
  });

  it('succeeds on a book explored whole', () => {
    book('one', road, roadTexts);

    const { code, output } = check('--strict', 'one');

    expect(code).toBe(0);
    expect(output).not.toContain('--strict');
  });

  it('accepts a book not explored whole when enough of it was played', () => {
    forked();

    const { code, output } = check(...half, '--strict', '--min-coverage', '50', 'one');

    expect(code).toBe(0);
    expect(output).toContain('one: 0 errors, 1 warning, NOT ALL CHECKED');
    expect(output).toContain('one: accepted by --strict: at least 50% was played');
  });

  it('fails when less than that was played of the sections, the choices or the endings', () => {
    forked();

    // Sections 2 of 3, choices 1 of 2, endings 1 of 2.
    const { code, output } = check(...half, '--strict', '--min-coverage', '51', 'one');

    expect(code).toBe(1);
    expect(output).toContain('one: failed by --strict: less than 51% was played');
  });

  it.each([
    ['there are no walkthroughs', undefined],
    ['the list of walkthroughs is empty', { walkthroughs: [] }],
  ])('fails when nothing was played: %s', (_why, walkthroughs) => {
    book('one', road, roadTexts);
    if (walkthroughs) {
      write('one/walkthroughs.json', walkthroughs);
    }

    const { code, output } = check(...half, '--strict', '--min-coverage', '1', 'one');

    expect(code).toBe(1);
    expect(output).toContain('one: failed by --strict: less than 1% was played');
  });

  it.each([
    [['--min-coverage', '50', 'one']],
    [['--strict', '--min-coverage', '101', 'one']],
    // Accepting a book of which nothing needs to be played would accept it unseen.
    [['--strict', '--min-coverage', '0', 'one']],
    [['--strict', '--min-coverage', '-1', 'one']],
    [['--strict', '--min-coverage', 'one']],
  ])('is called wrongly with %j', (args) => {
    book('one');

    expect(check(...args).code).toBe(2);
  });
});

describe('the books of the end-to-end tests of the web app', () => {
  it('are sound, with no warning', () => {
    const lines: string[] = [];
    const root = new URL('../../..', import.meta.url);

    const code = run(['apps/web/e2e/books', '--strict'], fileURLToPath(root), (line) =>
      lines.push(line),
    );

    expect(lines.filter((line) => /[1-9]\d* (errors|warnings)/.test(line))).toEqual([]);
    expect(code).toBe(0);
  });
});
