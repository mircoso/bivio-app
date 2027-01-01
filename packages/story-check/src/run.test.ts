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
  audience: { minAge: 12 },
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
        'one: length: 1 word in 300 games played at random, about 1 minute',
        'one: 0 errors, 0 warnings',
      ].join('\n'),
    });
  });

  it('warns of a book that does not say from what age it is', () => {
    const { audience, ...silent } = story;
    expect(audience).toBeDefined();
    book('one', silent);

    const { code, output } = check('one');

    expect(code).toBe(0);
    expect(output).toContain(
      'warning no-audience story.json audience.minAge: no age is declared: the opinions and the ' +
        'invitation to donate take the book for one for adults',
    );
    expect(output).toContain('one: 0 errors, 1 warning');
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

    expect(check('one', 'two').output.split('\n')).toHaveLength(6);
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

  it('says how long the games are, and what they read again', () => {
    const again = { id: 'again', textKey: 'go.text', to: 'start' };
    const { start, end } = road.sections;
    const sections = { start: { ...start, choices: [...start.choices, again] }, end };
    book('one', { ...road, sections }, roadTexts);

    // Three words the first time on the page, three each time more, and one at the end.
    expect(check('--random-games', '200', 'one').output).toMatch(
      /one: length: 4 to \d+ words in 200 games played at random, [47] in the middle, about 1 minute; read again in the same game: \d+% in the middle, \d+% at most, above all "start.text" \(in \d+% of the games\)/,
    );
    expect(check('--random-games', '0', 'one').output).not.toContain('length:');
  });

  it('warns of a text no game shows, and counts those it cannot tell of', () => {
    const { start, end } = road.sections;
    const never = { type: 'endingsReached', atLeast: 2 };
    const body = [{ textKey: 'start.text' }, { textKey: 'go.text', when: never }];
    const { textKey, ...rest } = start;
    expect(textKey).toBeDefined();
    book('one', { ...road, sections: { start: { ...rest, body }, end } }, roadTexts);

    expect(check('one').output).toContain(
      'warning text-never-read story.json sections.start.body.1: no game shows this text',
    );
    const { output } = check('--max-states', '1', 'one');
    expect(output).not.toContain('text-never-read');
    expect(output).toContain(
      'one: texts shown only at times: 1 of 1 were read in no game, and whether any game can ' +
        'show them is not known',
    );
  });

  it('says so when it stops for the values of the stats, before the states allowed', () => {
    const things = Array.from({ length: 13 }, (_, i) => `thing-${i}`);
    const go = (id: string, effect: object, when?: object) => ({
      id,
      textKey: 'go.text',
      to: 'start',
      effects: [effect],
      ...(when && { when }),
    });
    const more = (stat: string) => go(stat, { type: 'changeStat', stat, by: 1 });
    const rich = (stat: string) => ({
      id: `rich-${stat}`,
      textKey: 'go.text',
      to: 'end',
      when: { type: 'stat', stat, atLeast: 80 },
    });
    const { start, end } = road.sections;
    const choices = [
      ...start.choices,
      ...things.map((keyword) =>
        go(
          keyword,
          { type: 'addKeyword', keyword },
          { type: 'not', condition: { type: 'keyword', keyword } },
        ),
      ),
      more('coins'),
      more('debts'),
      rich('coins'),
      rich('debts'),
    ];
    const most = { nameKey: 'go.text', initial: 0, max: 89 };
    book(
      'one',
      {
        ...road,
        keywords: things,
        stats: { coins: most, debts: most },
        sections: { start: { ...start, choices }, end },
      },
      roadTexts,
    );

    const { code, output } = check(
      '--max-states',
      '9000',
      '--random-games',
      '0',
      '--strict',
      'one',
    );
    expect(code).toBe(1);
    expect(output).toMatch(
      /the search stopped at \d{4} states, before the number allowed, for the time it takes to follow up to 8100 combinations of values of the stats coins, debts in each \(give them a smaller `max`, or cut the book into chapters\), so sections/,
    );
    expect(output).toMatch(/one: explored \d{4} states of at most 9000 .*: INCOMPLETE/);
  }, 120_000);

  it('says in plain words how many states it has room for', () => {
    book('one', road, roadTexts);

    const { code, output } = check('--max-states', '8000001', 'one');

    expect(code).toBe(2);
    expect(output).toMatch(/^--max-states can be at most 8000000: the search has no room for more/);
    expect(check('--max-states', '8000000', 'one').code).toBe(0);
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

describe('story-check on the areas of a map', () => {
  it('words what is wrong with them', () => {
    const area = (id: string, x: number, sections: string[]) => ({
      id,
      shape: { x, y: 0, width: 400, height: 600 },
      sections,
    });
    const mapped = {
      ...story,
      map: {
        image: { src: 'images/coast.svg', altKey: 'map.alt', width: 800, height: 600 },
        points: [{ id: 'here', nameKey: 'point.here', x: 600, y: 100, sections: ['start'] }],
        ways: [],
        areas: [
          area('west', 0, ['start']),
          area('middle', 200, ['start']),
          area('far', 401, ['start']),
        ],
      },
    };
    book('one', mapped, { ...texts, 'map.alt': 'D', 'point.here': 'E' });
    write('one/images/coast.svg', '<svg viewBox="0 0 800 600"/>');

    const { code, output } = check('one');

    expect(code).toBe(1);
    for (const line of [
      'error area-outside-map story.json map.areas.2.shape: the area "far" reaches outside the picture, which is 800 by 600',
      'error section-in-two-areas story.json map.areas.1.sections.0: the section "start" already uncovers the area "west"',
      'warning areas-overlap story.json map.areas.1: "middle" covers 50% of "west", or the other way round',
      'error point-not-uncovered story.json map.points.0.sections.0: "start" uncovers no area that holds this place, which would stay hidden',
    ]) {
      expect(output).toContain(line);
    }
  });

  it('words what is wrong with places and ways', () => {
    const mapped = {
      ...story,
      map: {
        image: { src: 'images/coast.svg', altKey: 'map.alt', width: 800, height: 600 },
        points: [
          { id: 'here', nameKey: 'point.here', x: 100, y: 100, sections: ['start'] },
          { id: 'far', nameKey: 'point.here', x: 700, y: 100, sections: ['end'] },
        ],
        ways: [{ between: ['here', 'far'] }, { between: ['far', 'here'], via: [[900, 0]] }],
        areas: [
          { id: 'west', shape: { x: 0, y: 0, width: 200, height: 600 }, sections: ['start'] },
        ],
      },
      sections: {
        ...story.sections,
        end: { type: 'ending', textKey: 'start.text', ending: 'victory' },
      },
    };
    book('one', mapped, { ...texts, 'map.alt': 'D', 'point.here': 'E' });
    write('one/images/coast.svg', '<svg viewBox="0 0 800 600"/>');

    const { output } = check('one');

    for (const line of [
      'error point-outside-areas story.json map.points.1: the place at (700, 100) is in no area: it would never be shown',
      'warning way-leaves-areas story.json map.ways.0: the way from "here" to "far" is drawn across parts that neither place uncovers: they stay covered over it',
      'error way-outside-map story.json map.ways.1.via.0: the point (900, 0) is outside the picture, which is 800 by 600',
    ]) {
      expect(output).toContain(line);
    }
  });

  it('says which area no game uncovers', () => {
    const mapped = {
      ...story,
      map: {
        image: { src: 'images/coast.svg', altKey: 'map.alt', width: 800, height: 600 },
        points: [{ id: 'here', nameKey: 'point.here', x: 100, y: 100, sections: ['start'] }],
        areas: [
          { id: 'west', shape: { x: 0, y: 0, width: 200, height: 600 }, sections: ['start'] },
          { id: 'attic', shape: { x: 400, y: 0, width: 200, height: 600 }, sections: ['attic'] },
        ],
      },
      sections: {
        ...story.sections,
        attic: { type: 'ending', textKey: 'start.text', ending: 'victory' },
      },
    };
    book('one', mapped, { ...texts, 'map.alt': 'D', 'point.here': 'E' });
    write('one/images/coast.svg', '<svg viewBox="0 0 800 600"/>');

    expect(check('one').output).toContain(
      'error area-never-discovered story.json map.areas.1: no way of playing the book uncovers the area "attic"',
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

describe('story-check on a book in chapters', () => {
  const way = (id: string, to: string, extra: object = {}) => ({
    id,
    textKey: 'go.text',
    to,
    ...extra,
  });
  const owe = { effects: [{ type: 'changeStat', stat: 'debt', by: 1 }] };
  const page = (chapter: string, choices: object[]) => ({
    chapter,
    type: 'choices',
    textKey: 'start.text',
    choices,
  });
  /** The debt grows to 9 in the first chapter; the second knows it as it is told to carry it. */
  const chaptered = (carried: unknown, sections: object = {}) => ({
    ...story,
    stats: { debt: { nameKey: 'go.text', initial: 0, max: 9 } },
    chapters: [
      { id: 'dusk', titleKey: 'go.text', start: 'start' },
      { id: 'dawn', titleKey: 'go.text', start: 'gate', carries: { stats: [carried] } },
    ],
    sections: {
      start: page('dusk', [way('owe', 'start', owe), way('go', 'gate')]),
      gate: page('dawn', [
        way('on', 'end', { when: { type: 'stat', stat: 'debt', atLeast: 1 } }),
        way('off', 'end'),
      ]),
      end: { chapter: 'dawn', type: 'ending', textKey: 'start.text', ending: 'victory' },
      ...sections,
    },
  });
  /** The same with a threshold on each stat, never met, which keeps its values in the states. */
  const inStates = <T extends { stats: Record<string, object> }>(of: T): T => ({
    ...of,
    stats: Object.fromEntries(
      Object.entries(of.stats).map(([name, stat]) => [
        name,
        { ...stat, triggers: [{ atLeast: 99, to: 'end' }] },
      ]),
    ),
  });
  const walk = (actions: string[]) => ({
    walkthroughs: [{ name: 'a', actions, reach: { ending: 'victory' } }],
  });

  it('says what each chapter came to, and what multiplies the ways into it', () => {
    book('one', inStates(chaptered('debt')), roadTexts);
    book('two', inStates(chaptered({ stat: 'debt', steps: [1] })), roadTexts);

    expect(check('--random-games', '0', 'one').output.split('\n')).toEqual([
      'one: explored 21 states in 2 chapters, of at most 1000000 in each: all of them',
      'one: chapter "dusk": started in 1 state, 10 states: all of them',
      'one: chapter "dawn": entered in 10 states, 11 states: all of them; ' +
        'multiplied by the stat "debt" (×10)',
      'one: 0 errors, 0 warnings',
    ]);
    expect(check('two').output).toContain(
      'chapter "dawn": entered in 2 states, 3 states: all of them; ' +
        'multiplied by the stat "debt" (×2)',
    );
  });

  it('says which stats a chapter carries without more states for it', () => {
    book('one', chaptered('debt'), roadTexts);

    const { output } = check('--random-games', '1', '--stats', 'one');

    for (const line of [
      'one: explored 3 states in 2 chapters, of at most 1000000 in each (21 with every value of ' +
        'the stats): all of them',
      'one: chapter "dusk": started in 1 state, 1 state (10 with every value of the stats): all ' +
        'of them; about ',
      'one: chapter "dawn": entered in 1 state, 2 states (11 with every value of the stats): all ' +
        'of them; carried without adding states: debt; about 4 words, 1 minute',
      'one: stats on "start": debt 0 to 9',
    ]) {
      expect(output).toContain(line);
    }
  });

  it('says which chapter was not explored whole, and what of each was played', () => {
    book('one', inStates(chaptered('debt')), roadTexts);
    write('one/walkthroughs.json', walk(['go', 'off']));

    const { code, output } = check('--max-states', '10', '--random-games', '0', 'one');

    expect(code).toBe(0);
    expect(output).toContain(
      'warning exploration-incomplete story.json chapters.1: the result is incomplete: ' +
        'the search of the chapter "dawn" stopped at 10 states, all taken by the ways into it (it is entered in ' +
        '10 different states: make its `carries` narrower), so sections',
    );
    // What comes of its ways depends on the other: it is not known whole either.
    expect(output).toContain(
      'chapter "dusk": started in 1 state, 10 states: all seen, DEAD ENDS NOT ALL KNOWN ' +
        '(a chapter it leads to is INCOMPLETE); played: sections 1 of 1, choices 1 of 2, ' +
        'endings 0 of 0',
    );
    expect(output).toContain(
      'chapter "dawn": entered in 10 states, 10 states: INCOMPLETE; ' +
        'multiplied by the stat "debt" (×10); ' +
        'played: sections 2 of 2, choices 1 of 2, endings 1 of 1',
    );
    expect(output).toContain('one: 0 errors, 1 warning, NOT ALL CHECKED');
  });

  it('asks --min-coverage of the chapters that were not explored whole', () => {
    // Three choices of four are played in the first chapter, one of two in the other: more than
    // half of the book, but not of the chapter.
    const ways = [way('owe', 'start', owe), way('a', 'gate'), way('b', 'gate'), way('c', 'gate')];
    book('one', inStates(chaptered('debt', { start: page('dusk', ways) })), roadTexts);
    const games = ['a', 'b', 'c'].map((by) => ({
      name: by,
      actions: [by, 'off'],
      reach: { ending: 'victory' },
    }));
    write('one/walkthroughs.json', { walkthroughs: games });
    const cut = ['--max-states', '10', '--random-games', '0', '--strict', '--min-coverage'];

    expect(check(...cut, '50', 'one')).toMatchObject({ code: 0 });
    const { code, output } = check(...cut, '66', 'one');
    expect(code).toBe(1);
    expect(output).toContain('one: played: sections 3 of 3, choices 4 of 6, endings 1 of 1');
    expect(output).toContain(
      'one: failed by --strict: less than 66% was played of the chapter "dawn"',
    );
    // The first leads to the other, so its dead ends are not known: it is asked for as well.
    expect(check(...cut, '76', 'one').output).toContain(
      'one: failed by --strict: less than 76% was played of the chapters "dusk", "dawn"',
    );
    expect(check(...cut.slice(0, -1), 'one').output).toContain(
      'one: failed by --strict: not every state was explored of the chapter "dawn"; ' +
        'not every dead end is known of the chapter "dusk"',
    );
  });

  it('says that there are more ways into a chapter than it had room for', () => {
    const many = way('go', 'gate', { effects: [{ type: 'changeStat', stat: 'debt', by: 2 }] });
    const few = [way('no', 'gate'), way('one', 'gate', owe), many];
    book('two', inStates(chaptered('debt', { start: page('dusk', few) })), roadTexts);

    const { output } = check('--max-states', '2', '--random-games', '0', 'two');

    expect(output).toContain('it is entered in more than 2 different states: make its `carries`');
    expect(output).toContain('chapter "dawn": entered in at least 2 states, 2 states: INCOMPLETE');
  });

  it('names what multiplies the ways in, together where it goes together', () => {
    const both = chaptered('debt');
    const lend = {
      effects: ['debt', 'fame'].map((stat) => ({ type: 'changeStat', stat, by: 1 })),
    };
    const rich = { when: { type: 'stat', stat: 'fame', atLeast: 5 } };
    const story = {
      ...both,
      stats: { ...both.stats, fame: { nameKey: 'go.text', initial: 0, max: 9 } },
      keywords: ['high'],
      sections: {
        ...both.sections,
        start: page('dusk', [way('owe', 'start', lend), way('go', 'gate')]),
        gate: page('dawn', [way('on', 'end', rich), way('off', 'end')]),
      },
    };
    story.chapters[1] = { ...story.chapters[1], carries: { stats: ['debt', 'fame'] } } as never;
    (story.sections.gate as { choices: object[] }).choices.push(
      way('owing', 'end', { when: { type: 'stat', stat: 'debt', atLeast: 1 } }),
    );
    book('one', inStates(story), roadTexts);

    expect(check('one').output).toContain(
      'chapter "dawn": entered in 10 states, 11 states: all of them; ' +
        'multiplied by the stat "debt" and the stat "fame" together (×10)',
    );
  });

  it('plays random games into every chapter', () => {
    book('one', chaptered('debt'), roadTexts);

    const { output } = check('--random-games', '40', 'one');

    expect(output).toContain('random play: 40 games, seed 1');
    expect(output).toContain('played: sections 3 of 3, choices 4 of 4, endings 1 of 1');
  });

  it('says in words what chapters forbid', () => {
    const wrong = chaptered('debt', {
      start: page('dusk', [way('skip', 'end'), way('go', 'gate')]),
      gate: page('dawn', [way('off', 'end'), way('back', 'start')]),
      lost: { type: 'ending', textKey: 'start.text', ending: 'victory' },
    });
    wrong.chapters[0] = { ...wrong.chapters[0], carries: { stats: ['debt'] } } as never;
    book('one', wrong, roadTexts);

    const { output } = check('one');

    for (const line of [
      'chapter-side-entry story.json sections.start.choices.0.to: "end" is not the start of ' +
        'the chapter "dawn", which is entered through "gate" only',
      'chapter-way-back story.json sections.gate.choices.1.to: "start" is in the chapter ' +
        '"dusk", which has been left for good',
      'section-without-chapter story.json sections.lost: the book has chapters: name the one',
      'first-chapter-carries story.json chapters.0.carries: nothing comes before',
    ]) {
      expect(output).toContain(`error ${line}`);
    }
  });

  it('says in words what is asked about and was left behind', () => {
    const left = chaptered('debt');
    left.chapters[1] = { ...left.chapters[1], carries: {} } as never;
    book('one', left, roadTexts);

    const { code, output } = check('one');

    expect(code).toBe(1);
    expect(output).toContain(
      'error not-carried story.json sections.gate.choices.0.when: the stat "debt" does not ' +
        'reach the chapter "dawn", and nothing there has set it by then',
    );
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

describe('the order of the books of a shelf', () => {
  const at = (folder: string, order?: number) =>
    book(folder, { ...story, id: folder.replace('/', '-'), ...(order && { order }) });

  it('accepts books with numbers of their own, and books with none', () => {
    at('shelf/one', 1);
    at('shelf/two', 2);
    at('shelf/three');
    at('shelf/four');

    expect(check('shelf', '--strict').code).toBe(0);
  });

  it('refuses two books of a shelf with the same number', () => {
    at('shelf/one', 1);
    at('shelf/two', 1);

    const { code, output } = check('shelf');

    expect(code).toBe(1);
    expect(output.replaceAll('\\', '/')).toContain(
      'shelf/two: error duplicate-order story.json order: 1 is also the order of shelf/one',
    );
  });

  it('sees it in books given one by one', () => {
    at('shelf/one', 4);
    at('shelf/two', 4);

    expect(check('shelf/one', 'shelf/two').code).toBe(1);
  });

  it('keeps each shelf apart: a draft may take the number of a published book', () => {
    at('stories/one', 1);
    at('drafts/two', 1);

    expect(check('stories', 'drafts').code).toBe(0);
  });
});
