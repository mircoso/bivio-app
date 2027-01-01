/** The `story-check` command: reads book folders and prints what `checkStory` finds. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  MOST_STATES,
  audienceFindings,
  duplicateKeyFindings,
  reviewStory,
  type CheckFinding,
  type CheckOptions,
  type Coverage,
  type Lengths,
  type Multiplier,
  type PictureSize,
  type Review,
  type Thing,
} from '@bivio/engine/check';
import { describeFinding } from './messages';
import { pictureSize } from './pictures';

const USAGE = `Usage: npm run story-check -- <story folder>... [options]
A folder without story.json is read as a folder of stories, each in its own subfolder.
  --max-states N    how many states the exploration may look at before it stops: for a book in
                    chapters, in each of them (1000000; no more than ${MOST_STATES})
  --stats           say what each stat can be worth on every page where it still matters
  --random-games N  play N games at random (1000 when the exploration stops, else none)
  --seed N          which games are played at random (1)
  --strict          fail when the exploration of a book, or of a chapter, is incomplete
  --min-coverage N  with --strict, accept such a book if the walkthroughs and random games went
                    through N% (1 to 100) of its sections, choices and endings; for a book in
                    chapters, of those of each chapter not known whole: not explored whole, or
                    leading to one that is not`;

const OPTIONS: Record<string, { name: keyof CheckOptions; least: number }> = {
  '--max-states': { name: 'maxStates', least: 1 },
  '--random-games': { name: 'randomGames', least: 0 },
  '--seed': { name: 'seed', least: Number.MIN_SAFE_INTEGER },
};

interface Command {
  folders: string[];
  options: CheckOptions;
  /** A book not explored whole fails the command, unless enough of it was played. */
  strict: boolean;
  /** Say what the stats can be worth, page by page. */
  stats: boolean;
  /** The share of a book, in percent, that playing it must go through to be enough. */
  minCoverage?: number;
}

/** The folders and the options of a command line, or why it cannot be understood. */
function read(args: readonly string[]): Command | string {
  const command: Command = { folders: [], options: {}, strict: false, stats: false };
  for (let i = 0; i < args.length; i += 1) {
    const argument = args[i] as string;
    if (!argument.startsWith('--')) {
      command.folders.push(argument);
      continue;
    }
    if (argument === '--strict') {
      command.strict = true;
      continue;
    }
    if (argument === '--stats') {
      command.stats = true;
      continue;
    }
    const value = Number(args[(i += 1)] ?? Number.NaN);
    if (!Number.isSafeInteger(value)) {
      return USAGE;
    }
    if (argument === '--min-coverage') {
      // Not 0: that would accept a book of which nothing has been played.
      if (value < 1 || value > 100) {
        return USAGE;
      }
      command.minCoverage = value;
      continue;
    }
    const option = Object.hasOwn(OPTIONS, argument) ? OPTIONS[argument] : undefined;
    if (!option || value < option.least) {
      return USAGE;
    }
    if (option.name === 'maxStates' && value > MOST_STATES) {
      return (
        `--max-states can be at most ${MOST_STATES}: the search has no room for more states. ` +
        'Cut the book into chapters, each of which has as many, or make fewer of them: ' +
        'see "Keeping the number of states small" in docs/authoring.md'
      );
    }
    command.options[option.name] = value;
  }
  const understood = command.minCoverage === undefined || command.strict;
  return understood && command.folders.length > 0 ? command : USAGE;
}

/** Whether playing went through at least the asked share of every part of the book. */
function playedEnough(coverage: Coverage | null, percent: number | undefined): boolean {
  return (
    percent !== undefined &&
    coverage !== null &&
    Object.values(coverage).every(({ done, total }) => done * 100 >= percent * total)
  );
}

interface Report {
  lines: string[];
  errors: number;
  warnings: number;
  /** The parts some states of which were not looked at: the chapters, or the whole of the book. */
  incomplete?: Part[];
}

interface Part {
  /** The name of a chapter; none for the whole book. */
  chapter?: string;
  /** All its states were looked at: only its dead ends may be missing. */
  seen: boolean;
  coverage: Coverage | null;
}

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

const sharesOf = ({ sections, choices, endings }: Coverage) =>
  `played: sections ${sections.done} of ${sections.total}, choices ${choices.done} of ` +
  `${choices.total}, endings ${endings.done} of ${endings.total}`;

function thingOf({ kind, name }: Thing): string {
  switch (kind) {
    case 'calendar':
      return 'the time';
    case 'memory':
      return 'what earlier games found';
    case 'section':
      return `the visit to "${name}"`;
    default:
      return `the ${kind} "${name}"`;
  }
}

const joined = (words: string[]) =>
  [words.slice(0, -1).join(', '), ...words.slice(-1)].filter(Boolean).join(' and ');

/** What makes the entries many, and what varies too but adds next to nothing to the rest. */
function multipliedBy(multiplied: readonly Multiplier[]): string[] {
  const rounded = multiplied.map(({ things, times }) => ({
    what: joined(things.map(thingOf)) + (things.length > 1 ? ' together' : ''),
    times: Number(times.toFixed(1)),
  }));
  const some = rounded.filter(({ times }) => times > 1);
  const none = rounded.filter(({ times }) => times <= 1).map(({ what }) => what);
  return [
    ...(some.length > 0
      ? [`multiplied by ${some.map(({ what, times }) => `${what} (×${times})`).join(', ')}`]
      : []),
    ...(none.length > 0 ? [`next to nothing more by itself: ${none.join(', ')}`] : []),
  ];
}

/** How many states there are, and how many they would be with the stats in them, if more. */
const statesOf = ({ states, counted }: { states: number; counted: number }, room = '') =>
  `${count(states, 'state')}${room}` +
  (counted > states ? ` (${counted} with every value of the stats)` : '');

/** How long the games played at random are, and how much of it is read again. */
function lengthOf({ games, words, minutes, again }: Lengths): string {
  const { share, texts } = again;
  const named = texts.map(
    ({ key, games: times }) => `"${key}" (in ${Math.round((100 * times) / games)}% of the games)`,
  );
  return (
    `length: ${words.least < words.most ? `${words.least} to ` : ''}${count(words.most, 'word')} in ` +
    `${count(games, 'game')} played at random, ` +
    (words.least < words.most ? `${words.middle} in the middle, ` : '') +
    `about ${count(minutes, 'minute')}` +
    (share.most > 0
      ? `; read again in the same game: ${share.middle}% in the middle, ${share.most}% at most, ` +
        `above all ${named.join(', ')}`
      : '')
  );
}

/** What the stats can be worth, a line for each page where some still matter. */
function worthOf({ report }: Review): string[] {
  return Object.entries(report?.stats ?? {}).map(([section, stats]) => {
    const spans = Object.entries(stats).map(
      ([name, { least, most, orMore }]) =>
        `${name} ${least === most ? least : `${least} to ${most}`}${orMore ? ' or more' : ''}`,
    );
    return `stats on "${section}": ${spans.join(', ')}`;
  });
}

/** What each chapter came to: how many states lead into it, and what makes them many. */
function chaptersOf({ chapters, lengths }: NonNullable<Review['report']>): string[] {
  return (chapters ?? []).map((chapter, i) => {
    const { id, entries, allEntries, seen, complete, multiplied, apart, coverage } = chapter;
    const length = lengths?.chapters?.find((one) => one.id === id);
    const known = complete
      ? 'all of them'
      : seen
        ? 'all seen, DEAD ENDS NOT ALL KNOWN (a chapter it leads to is INCOMPLETE)'
        : 'INCOMPLETE';
    return [
      `chapter "${id}": ${i === 0 ? 'started' : 'entered'} in ` +
        `${allEntries ? '' : 'at least '}${count(entries, 'state')}, ` +
        `${statesOf(chapter)}: ${known}`,
      ...multipliedBy(multiplied),
      ...(apart.length > 0 ? [`carried without adding states: ${apart.join(', ')}`] : []),
      ...(length ? [`about ${length.words.middle} words, ${count(length.minutes, 'minute')}`] : []),
      ...(!complete && coverage ? [sharesOf(coverage)] : []),
    ].join('; ');
  });
}

/** What was done to find the findings, one line each. */
function workOf({ report }: Review): string[] {
  if (!report) {
    return [];
  }
  const { maxStates, complete, walkthroughs, random, coverage, reading, chapters } = report;
  const { lengths, texts } = report;
  const room = chapters
    ? ` in ${count(chapters.length, 'chapter')}, of at most ${maxStates} in each`
    : ` of at most ${maxStates}`;
  const lines = [
    `explored ${statesOf(report, room)}: ${complete ? 'all of them' : 'INCOMPLETE'}`,
    ...chaptersOf(report),
  ];
  if (walkthroughs) {
    lines.push(`walkthroughs: ${walkthroughs.passed} of ${walkthroughs.total} passed`);
  }
  if (reading) {
    lines.push(
      `reading: about ${count(reading.minutes, 'minute')} on the walkthroughs, ` +
        `${reading.words} words at ${reading.wordsPerMinute} a minute`,
    );
  }
  if (lengths) {
    lines.push(lengthOf(lengths));
  }
  if (texts.unknown > 0) {
    lines.push(
      `texts shown only at times: ${texts.unknown} of ${texts.total} were read in no game, and ` +
        'whether any game can show them is not known',
    );
  }
  if (random) {
    lines.push(`random play: ${count(random.games, 'game')}, seed ${random.seed}`);
  }
  if (coverage) {
    lines.push(`${sharesOf(coverage)} (having played a part does not prove it has no fault)`);
  }
  return lines;
}

function subfolders(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** The size of every file in the images folder of a book, by path from the book. */
function imageFiles(folder: string): Record<string, number> {
  const images = join(folder, 'images');
  // By its listed name: where the file system ignores case, `Images` would answer to it too, and
  // the build would not find it elsewhere.
  if (!readdirSync(folder).includes('images') || !statSync(images).isDirectory()) {
    return {};
  }
  const names = readdirSync(images, { recursive: true, encoding: 'utf8' }).sort();
  return Object.fromEntries(
    names.flatMap((name) => {
      const file = statSync(join(images, name));
      return file.isFile() ? [[`images/${name.replaceAll('\\', '/')}`, file.size]] : [];
    }),
  );
}

/** How much the pictures weigh together: all of them are brought to the device with the book. */
function weightOf(files: Readonly<Record<string, number>>): string[] {
  const pictures = Object.entries(files).filter(([file]) => !file.toLowerCase().endsWith('.md'));
  const bytes = pictures.reduce((sum, [, size]) => sum + size, 0);
  return pictures.length === 0
    ? []
    : [`pictures: ${count(pictures.length, 'file')}, ${Math.ceil(bytes / 1000)} KB in all`];
}

/** The measures of the pictures that are there: the others are reported as they are. */
function sizesOf(
  folder: string,
  files: Readonly<Record<string, number>>,
): Record<string, PictureSize | null> {
  return Object.fromEntries(
    Object.entries(files).flatMap(([file, size]) =>
      size > 0 && !file.toLowerCase().endsWith('.md')
        ? [[file, pictureSize(file, readFileSync(join(folder, file)))]]
        : [],
    ),
  );
}

function checkBook(folder: string, { options, stats }: Command): Report & { work: string[] } {
  const unreadable: string[] = [];
  const duplicates: CheckFinding[] = [];
  const readDocument = (file: string, language?: string): unknown => {
    try {
      const text = readFileSync(join(folder, file), 'utf8');
      const data: unknown = JSON.parse(text);
      duplicates.push(...duplicateKeyFindings(text, language));
      return data;
    } catch (error) {
      unreadable.push(`error unreadable-file ${file}: ${(error as Error).message}`);
      return undefined;
    }
  };

  const story = readDocument('story.json');
  const localeFolder = join(folder, 'locales');
  const files = existsSync(localeFolder) ? readdirSync(localeFolder).sort() : [];
  const locales = Object.fromEntries(
    files
      .filter((file) => file.endsWith('.json'))
      .map((file) => {
        const language = file.slice(0, -'.json'.length);
        return [language, readDocument(`locales/${file}`, language)];
      }),
  );
  const walkthroughs = existsSync(join(folder, 'walkthroughs.json'))
    ? readDocument('walkthroughs.json')
    : undefined;
  // A file that cannot be read would only produce misleading findings.
  if (unreadable.length > 0) {
    return { lines: unreadable, work: [], errors: unreadable.length, warnings: 0 };
  }

  const images = imageFiles(folder);
  const review = reviewStory(
    { story, locales, files: images, pictureSizes: sizesOf(folder, images), walkthroughs },
    options,
  );
  const findings = [...duplicates, ...audienceFindings(story), ...review.findings];
  const errors = findings.filter((found) => found.level === 'error').length;
  return {
    lines: findings.map(describeFinding),
    work: [...workOf(review), ...(stats ? worthOf(review) : []), ...weightOf(images)],
    errors,
    warnings: findings.length - errors,
    incomplete: unexploredOf(review),
  };
}

/** The number a book asks for on its shelf, when its story gives one that can be read. */
function orderOf(folder: string): number | undefined {
  try {
    const data: unknown = JSON.parse(readFileSync(join(folder, 'story.json'), 'utf8'));
    const order = (data as { order?: unknown } | null)?.order;
    return typeof order === 'number' ? order : undefined;
  } catch {
    // Already reported with the book.
    return undefined;
  }
}

/**
 * No two books of a shelf, which is the folder that holds them, may ask for the same place. Says
 * each one that does, and whether there is any.
 */
function sharedOrders(
  books: readonly string[],
  cwd: string,
  print: (line: string) => void,
): boolean {
  const taken = new Map<string, string>();
  let shared = false;
  for (const book of books) {
    const folder = resolve(cwd, book);
    const order = orderOf(folder);
    if (order === undefined) {
      continue;
    }
    const place = `${dirname(folder)}\n${order}`;
    const first = taken.get(place);
    if (first === undefined) {
      taken.set(place, book);
    } else if (resolve(cwd, first) !== folder) {
      print(
        `${book}: error duplicate-order story.json order: ${order} is also the order of ${first}`,
      );
      shared = true;
    }
  }
  return shared;
}

function unexploredOf({ report }: Review): Part[] {
  if (!report || report.complete) {
    return [];
  }
  const { chapters, coverage } = report;
  return chapters
    ? chapters.flatMap((chapter) =>
        chapter.complete
          ? []
          : [{ chapter: chapter.id, seen: chapter.seen, coverage: chapter.coverage }],
      )
    : [{ seen: false, coverage }];
}

/** Why parts of a book are not accepted. */
function lackOf(lacking: readonly Part[], minCoverage: number | undefined): string {
  const say = (what: string, parts: readonly Part[]) => {
    const names = parts.flatMap(({ chapter }) => (chapter ? [`"${chapter}"`] : []));
    const where = ` of the chapter${names.length === 1 ? '' : 's'} ${names.join(', ')}`;
    return parts.length === 0 ? [] : [what + (names.length > 0 ? where : '')];
  };
  return (
    minCoverage === undefined
      ? [
          ...say(
            'not every state was explored',
            lacking.filter(({ seen }) => !seen),
          ),
          ...say(
            'not every dead end is known',
            lacking.filter(({ seen }) => seen),
          ),
        ]
      : say(`less than ${minCoverage}% was played`, lacking)
  ).join('; ');
}

/**
 * Returns the exit code: 0 without errors, 1 with errors or a book that `--strict` does not accept,
 * 2 when called wrongly.
 */
export function run(args: readonly string[], cwd: string, print: (line: string) => void): number {
  const command = read(args);
  if (typeof command === 'string') {
    print(command);
    return 2;
  }

  let failed = false;
  const checked: string[] = [];
  for (const argument of command.folders) {
    const folder = resolve(cwd, argument);
    if (existsSync(folder) && !statSync(folder).isDirectory()) {
      print(`${argument}: not a folder`);
      failed = true;
      continue;
    }
    const isBook = existsSync(join(folder, 'story.json'));
    const found = !isBook && existsSync(folder) ? subfolders(folder) : [];
    // A folder with locales but no story.json is a broken book, not a folder of books.
    const books =
      isBook || found.includes('locales') ? [argument] : found.map((name) => join(argument, name));
    if (books.length === 0) {
      print(`${argument}: no book found`);
      failed = true;
    }
    for (const book of books) {
      checked.push(book);
      const {
        lines,
        work,
        errors,
        warnings,
        incomplete = [],
      } = checkBook(resolve(cwd, book), command);
      lines.forEach((line) => print(`  ${line}`));
      work.forEach((line) => print(`${book}: ${line}`));
      const unchecked = incomplete.length > 0 ? ', NOT ALL CHECKED' : '';
      print(`${book}: ${count(errors, 'error')}, ${count(warnings, 'warning')}${unchecked}`);
      failed ||= errors > 0;
      if (command.strict && incomplete.length > 0) {
        const { minCoverage } = command;
        const lacking = incomplete.filter(({ coverage }) => !playedEnough(coverage, minCoverage));
        if (lacking.length === 0) {
          print(`${book}: accepted by --strict: at least ${minCoverage}% was played`);
        } else {
          print(`${book}: failed by --strict: ${lackOf(lacking, minCoverage)}`);
          failed = true;
        }
      }
    }
  }
  const shared = sharedOrders(checked, cwd, print);
  return failed || shared ? 1 : 0;
}
