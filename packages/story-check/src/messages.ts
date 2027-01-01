/** The English wording of the findings. */
import { IMAGE_EXTENSIONS, type CheckCode, type CheckFinding } from '@bivio/engine/check';

const TYPES = `${IMAGE_EXTENSIONS.slice(0, -1).join(', ')} or ${IMAGE_EXTENSIONS.at(-1)}`;

type Details = CheckFinding['details'];

/** Something a chapter may carry, or a section it asks about. */
const thing = ({ kind, name }: Details) =>
  kind === 'calendar' ? 'the time' : `the ${kind} "${name}"`;

const MESSAGES: Record<CheckCode, (details: Details) => string> = {
  'invalid-story': ({ message }) => `${message}`,
  'unsupported-format-version': ({ version }) => `story format version ${version} is not supported`,
  'invalid-locale': ({ message }) => `${message}`,
  'invalid-language': ({ language }) =>
    `"${language}" is not a language tag: name the file like it.json, en.json or pt-BR.json`,
  'missing-base-locale': ({ language }) => `there is no locale for the base language "${language}"`,
  'broken-reference': ({ kind, name }) => `unknown ${kind} "${name}"`,
  'duplicate-name': ({ name }) => `duplicated name "${name}"`,
  'duplicate-key': () => 'written more than once, only the last one counts',
  'section-text': () => 'give either textKey or body',
  'missing-declaration': ({ kind }) => `the story declares no ${kind}`,
  'section-without-chapter': () => 'the book has chapters: name the one this section is in',
  'chapter-start': ({ chapter, start }) =>
    `"${start}" must be in the chapter "${chapter}" to be its start; the first chapter starts ` +
    'where the book does',
  'chapter-way-back': ({ to, chapter }) =>
    `"${to}" is in the chapter "${chapter}", which has been left for good`,
  'chapter-side-entry': ({ to, chapter, start }) =>
    `"${to}" is not the start of the chapter "${chapter}", which is entered through ` +
    `"${start}" only`,
  'visited-not-before': ({ section, chapter }) =>
    `"${section}" is not in a chapter before "${chapter}": there is no visit to it to carry there`,
  'visited-not-carried-through': ({ section, chapter, missing }) =>
    `the visit to "${section}" gets to the chapter "${chapter}" only if "${missing}", which comes ` +
    'before it, carries it too',
  'first-chapter-carries': () => 'nothing comes before the first chapter: it has nothing to carry',
  'impossible-step': ({ kind, name, step }) => `the ${kind} "${name}" can never be ${step}`,
  'not-carried': (details) =>
    details.kind === 'section'
      ? `${thing(details)} is in another chapter: here it counts as never visited, unless ` +
        'the chapter carries the visit (`visited`, of a section of a chapter before)'
      : `${thing(details)} does not reach the chapter "${details.chapter}", and nothing there has ` +
        'set it by then: it is as when a game starts. Carry it, also through the chapters in ' +
        'between, or set it in the chapter',
  'may-not-be-carried': (details) =>
    details.kind === 'section'
      ? `${thing(details)} counts as never visited from the chapter "${details.chapter}" on`
      : `${thing(details)} may not reach the chapter "${details.chapter}" as it was, and not every ` +
        'way there has set it by then: carry it, also through the chapters in between, or set it ' +
        'as the chapter begins',
  'unreachable-section': () => 'nothing leads to this section',
  'no-way-to-ending': () => 'no ending can be reached from this section',
  'no-open-choice': () => 'every choice can be locked at the same time',
  'open-choice-unverified': () => 'too many conditions to verify that a choice is always open',
  'chapter-never-entered': ({ chapter }) =>
    `no way of playing the book gets to the chapter "${chapter}"`,
  'section-never-entered': () => 'no way of playing the book gets here',
  'choice-never-available': () => 'no way of playing the book opens this choice',
  'text-never-read': ({ locked }) =>
    locked ? 'the choice is never locked: no game shows this text' : 'no game shows this text',
  'soft-lock': ({ actions, memory }) =>
    `no ending can be reached from here (${memory}: ${actions})`,
  'exploration-incomplete': ({ states, chapter, entries, moreEntries, stopped, ...of }) =>
    `the result is incomplete: the search ` +
    (chapter === undefined ? '' : `of the chapter "${chapter}" `) +
    `stopped at ${states} states` +
    (stopped === undefined
      ? ''
      : `, before the number allowed, for the ${stopped === 'work' ? 'time' : 'memory'} it takes` +
        (of.stats
          ? ` to follow up to ${of.combinations} combinations of values of the stats ${of.stats} in ` +
            'each (give them a smaller `max`, or cut the book into chapters)'
          : ' (cut the book into chapters)')) +
    (entries === undefined
      ? ''
      : `, all taken by the ways into it (it is entered in ${moreEntries ? 'more than ' : ''}` +
        `${entries} different states: make its \`carries\` narrower)`) +
    `, so sections and choices ` +
    'that are never open may go unreported, and so may places with no way to an ending',
  'invalid-walkthroughs': ({ message }) => `${message}`,
  'walkthrough-failed': ({ name, problem, step, action, section }) => {
    if (problem === 'unknown-name') {
      return `"${name}" names a section, ending or secret the story does not have`;
    }
    if (problem === 'wrong-end') {
      return `"${name}" ends in the section "${section}", not where it says`;
    }
    const why = problem === 'impossible' ? ': the dice cannot give that' : '';
    return `"${name}" cannot take step ${step}, "${action}", in the section "${section}"${why}`;
  },
  'missing-text-key': ({ usedAt }) => `missing text, used at ${usedAt}`,
  'unused-sound': ({ word }) => `no text of the book says "${word}"`,
  'unused-text-key': () => 'no part of the story uses this text',
  'blank-text': () => 'the text is empty',
  'key-set-mismatch': ({ presentIn }) => `missing here but present in: ${presentIn}`,
  'undeclared-placeholder': ({ name }) => `"{${name}}" matches no declared variable, nor a stat`,
  'placeholder-not-filled': ({ name, usedAt }) =>
    `"{${name}}" would be shown as it is written: nothing is put in the text of ${usedAt}`,
  'variable-never-set': ({ name }) => `no section asks for the variable "${name}"`,
  'impossible-quantity': ({ item, atLeast, max }) =>
    `asks for ${atLeast} of "${item}", of which no more than ${max} can be carried`,
  'low-contrast': ({ pair, ratio }) => `${pair} has a contrast of ${ratio}:1, less than 4.5:1`,
  'impossible-interval': ({ atLeast, atMost }) =>
    `atLeast ${atLeast} is greater than atMost ${atMost}`,
  'trigger-not-restoring': ({ stat, target, exits }) =>
    `"${target}" does not bring "${stat}" out of the range of the threshold, through ${exits}`,
  'trigger-to-combat': ({ stat, threshold, target }) => {
    const of =
      stat === undefined ? `the calendar threshold "${threshold}"` : `a threshold of "${stat}"`;
    return `${of} targets "${target}", which is a combat`;
  },
  'threshold-never-reached': ({ threshold, target }) =>
    `no way of playing the book lets the time of the threshold "${threshold}" to "${target}" come`,
  'unused-declaration': ({ kind, name }) => `${kind} "${name}" is declared and never used`,
  'point-outside-map': ({ x, y, width, height }) =>
    `the point (${x}, ${y}) is outside the picture, which is ${width} by ${height}`,
  'map-picture-proportions': ({ file, width, height, pictureWidth, pictureHeight }) =>
    `the map is ${width} by ${height}, the picture "${file}" ${pictureWidth} by ` +
    `${pictureHeight}: not the same proportions`,
  'map-picture-unmeasured': ({ file }) =>
    `the measures of "${file}" cannot be read: it cannot be compared with those of the map`,
  'section-in-two-points': ({ section, point }) =>
    `the section "${section}" is already part of the place "${point}"`,
  'way-to-itself': ({ point }) => `a way goes from "${point}" to itself`,
  'duplicate-way': ({ from, to }) => `there is already a way between "${from}" and "${to}"`,
  'first-visit-in-map': () => 'a first visit is about a page, not about a way of the map',
  'ambiguous-way': () =>
    'several places lead here and it leads to several: the map may not tell which way was gone, ' +
    'and then draws none, or takes turning back for going through and draws one never walked',
  'way-outside-map': ({ x, y, width, height }) =>
    `the point (${x}, ${y}) is outside the picture, which is ${width} by ${height}`,
  'way-leaves-areas': ({ from, to }) =>
    `the way from "${from}" to "${to}" is drawn across parts that neither place uncovers: ` +
    'they stay covered over it',
  'area-outside-map': ({ area, width, height }) =>
    `the area "${area}" reaches outside the picture, which is ${width} by ${height}`,
  'section-in-two-areas': ({ section, area }) =>
    `the section "${section}" already uncovers the area "${area}"`,
  'point-outside-areas': ({ x, y }) =>
    `the place at (${x}, ${y}) is in no area: it would never be shown`,
  'point-not-uncovered': ({ section }) =>
    `"${section}" uncovers no area that holds this place, which would stay hidden`,
  'area-never-discovered': ({ area }) => `no way of playing the book uncovers the area "${area}"`,
  'areas-overlap': ({ area, other, percent }) =>
    `"${area}" covers ${percent}% of "${other}", or the other way round`,
  'missing-picture': () => 'the picture layout needs a picture on every section',
  'no-audience': () =>
    'no age is declared: the opinions and the invitation to donate take the book for one for adults',
  'long-page': ({ length, max }) =>
    `${length} characters, more than the ${max} a beginning reader is asked to get through`,
  'long-word': ({ length, max }) =>
    `a word of ${length} letters, more than the ${max} a child spelling capitals is asked`,
  'long-line': ({ length, max }) =>
    `a line of ${length} characters, more than the ${max} of a book in capitals`,
  'reading-time': ({ declared, estimate, wordsPerMinute }) =>
    `${declared} minutes are declared, but the walkthroughs take about ${estimate} ` +
    `at ${wordsPerMinute} words a minute`,
  'heavy-pictures': ({ size, max }) =>
    `the pictures weigh ${size} bytes together, more than ${max}: all of them are brought with ` +
    'the book',
  'missing-image': ({ file }) => `"${file}" is not in the book`,
  'unsupported-image-type': ({ file }) => `"${file}" is not an ${TYPES} file (lower case)`,
  'empty-image': ({ file }) => `"${file}" is empty`,
  'image-too-large': ({ file, size, max }) =>
    `"${file}" is ${size} bytes, more than the ${max} allowed`,
  'unused-image': () => 'nothing in the story shows this file',
};

export function describeFinding({ code, level, location, details }: CheckFinding): string {
  const file =
    location.file ??
    (location.language === undefined ? 'story.json' : `locales/${location.language}.json`);
  let place = location.path === '' ? file : `${file} ${location.path}`;
  // This one is about a file of the book, not about a place in a document.
  if (code === 'unused-image') {
    place = location.path;
  }
  return `${level} ${code} ${place}: ${MESSAGES[code](details)}`;
}
