/** The `story-check` command: reads book folders and prints what `checkStory` finds. */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  duplicateKeyFindings,
  reviewStory,
  type CheckFinding,
  type CheckOptions,
  type PictureSize,
  type Review,
} from '@bivio/engine/check';
import { describeFinding } from './messages';
import { pictureSize } from './pictures';

const USAGE = `Usage: npm run story-check -- <story folder>... [options]
A folder without story.json is read as a folder of stories, each in its own subfolder.
  --max-states N    how many states the exploration may look at before it stops
  --random-games N  play N games at random (1000 when the exploration stops, else none)
  --seed N          which games are played at random (1)
  --strict          fail when the exploration of a book is incomplete
  --min-coverage N  with --strict, accept such a book if the walkthroughs and random games went
                    through N% (1 to 100) of its sections, choices and endings`;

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
  /** The share of a book, in percent, that playing it must go through to be enough. */
  minCoverage?: number;
}

/** The folders and the options of a command line, or null when it cannot be understood. */
function read(args: readonly string[]): Command | null {
  const command: Command = { folders: [], options: {}, strict: false };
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
    const value = Number(args[(i += 1)] ?? Number.NaN);
    if (!Number.isSafeInteger(value)) {
      return null;
    }
    if (argument === '--min-coverage') {
      // Not 0: that would accept a book of which nothing has been played.
      if (value < 1 || value > 100) {
        return null;
      }
      command.minCoverage = value;
      continue;
    }
    const option = Object.hasOwn(OPTIONS, argument) ? OPTIONS[argument] : undefined;
    if (!option || value < option.least) {
      return null;
    }
    command.options[option.name] = value;
  }
  const understood = command.minCoverage === undefined || command.strict;
  return understood && command.folders.length > 0 ? command : null;
}

/** Whether playing went through at least the asked share of every part of the book. */
function playedEnough(coverage: Coverage, percent: number | undefined): boolean {
  return (
    percent !== undefined &&
    coverage !== null &&
    Object.values(coverage).every(({ done, total }) => done * 100 >= percent * total)
  );
}

type Coverage = NonNullable<Review['report']>['coverage'];

interface Report {
  lines: string[];
  errors: number;
  warnings: number;
  /** Some states were not looked at. */
  incomplete?: boolean;
  coverage?: Coverage;
}

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`;

/** What was done to find the findings, one line each. */
function workOf({ report }: Review): string[] {
  if (!report) {
    return [];
  }
  const { states, maxStates, complete, walkthroughs, random, coverage, reading } = report;
  const lines = [
    `explored ${count(states, 'state')} of at most ${maxStates}: ` +
      (complete ? 'all of them' : 'INCOMPLETE'),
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
  if (random) {
    lines.push(`random play: ${count(random.games, 'game')}, seed ${random.seed}`);
  }
  if (coverage) {
    const { sections, choices, endings } = coverage;
    lines.push(
      `played: sections ${sections.done} of ${sections.total}, choices ${choices.done} of ` +
        `${choices.total}, endings ${endings.done} of ${endings.total} ` +
        '(having played a part does not prove it has no fault)',
    );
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

function checkBook(folder: string, options: CheckOptions): Report & { work: string[] } {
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
  const findings = [...duplicates, ...review.findings];
  const errors = findings.filter((found) => found.level === 'error').length;
  return {
    lines: findings.map(describeFinding),
    work: [...workOf(review), ...weightOf(images)],
    errors,
    warnings: findings.length - errors,
    incomplete: review.report?.complete === false,
    coverage: review.report?.coverage ?? null,
  };
}

/**
 * Returns the exit code: 0 without errors, 1 with errors or a book that `--strict` does not accept,
 * 2 when called wrongly.
 */
export function run(args: readonly string[], cwd: string, print: (line: string) => void): number {
  const command = read(args);
  if (!command) {
    print(USAGE);
    return 2;
  }

  let failed = false;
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
      const { lines, work, errors, warnings, incomplete, coverage } = checkBook(
        resolve(cwd, book),
        command.options,
      );
      lines.forEach((line) => print(`  ${line}`));
      work.forEach((line) => print(`${book}: ${line}`));
      const unchecked = incomplete ? ', NOT ALL CHECKED' : '';
      print(`${book}: ${count(errors, 'error')}, ${count(warnings, 'warning')}${unchecked}`);
      failed ||= errors > 0;
      if (command.strict && incomplete) {
        const { minCoverage } = command;
        if (playedEnough(coverage ?? null, minCoverage)) {
          print(`${book}: accepted by --strict: at least ${minCoverage}% was played`);
        } else {
          const why =
            minCoverage === undefined
              ? 'not every state was explored'
              : `less than ${minCoverage}% was played`;
          print(`${book}: failed by --strict: ${why}`);
          failed = true;
        }
      }
    }
  }
  return failed ? 1 : 0;
}
