/**
 * What a name to show may be made of, and which are kept for the author. Only the letters allowed
 * are taken: what looks like them in another writing need not be told apart, it is refused. A
 * language written otherwise would need these rules thought again.
 *
 * It imports nothing, so that Node can run it as it is for the moderation command.
 */

/**
 * Latin letters, accented too, from the blocks that names are written with (the capital and small
 * letters only: no modifier letters, clicks or phonetic alphabets), the small schwa (U+0259, whose
 * capital is in those blocks), ASCII digits, space, apostrophe, hyphen and full stop.
 */
const ALLOWED =
  /^(?:(?=[\p{Lu}\p{Ll}\p{Lt}])[A-Za-z\u00c0-\u024f\u0259\u1e00-\u1eff]|[0-9 '\u2019.-])*$/u;

export const latinName = (name: string) => ALLOWED.test(name.normalize('NFKC'));

/**
 * A name as it is compared: no accents, no capitals, and as one the signs that cannot be told
 * apart in many fonts (`i`, `l`, `1`, `|` and the dotless i; `o` and `0`).
 */
const skeleton = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[l1|\u0131]/g, 'i')
    .replace(/0/g, 'o');

/** The words of a name, with nothing but their letters. */
const wordsOf = (name: string) =>
  skeleton(name)
    .split(/[^\p{L}]+/u)
    .filter(Boolean);

/** The author's names: wherever they are in a name, and worth a look when one is close to them. */
const AUTHOR_NAMES = ['mircoso', 'mircosolato'];
/** The site's: kept aside too, but words like it are ordinary names ("Livio"). */
const SITE_NAMES = ['bivio'];
/** The author's roles, as words of their own ("cantautore" is a singer), or close to one. */
const AUTHOR_ROLES = ['autore', 'lautore', 'author', 'theauthor'];
/** Who would seem to speak for the site: kept aside as words, and no more ("Admir" is a name). */
const SITE_ROLES = [
  'admin',
  'amministratore',
  'redazione',
  'moderatore',
  'moderator',
  'staff',
  'editore',
];

const letters = (name: string) => wordsOf(name).join('');

/**
 * What is kept aside, and what of it a close name is told of; `more` are names of the
 * configuration, with commas.
 */
function keptAside(more: string) {
  const own = [...AUTHOR_NAMES, ...more.split(',')].map(letters).filter(Boolean);
  const roles = AUTHOR_ROLES.map(letters);
  return {
    names: [...own, ...SITE_NAMES.map(letters)],
    roles: [...roles, ...SITE_ROLES.map(letters)],
    watched: { names: own, roles },
  };
}

/** Every piece of a given length. */
const pieces = (text: string, length: number) =>
  Array.from({ length: Math.max(0, text.length - length + 1) }, (_, start) =>
    text.slice(start, start + length),
  );

/**
 * Whether letters are those of a name kept aside. A letter still not one of a to z once the accents
 * are gone and the folds made (`ø`, `ɩ`) may stand for any: so no single letter of that kind makes
 * another name of a reserved one, whichever it is, and no table of them is needed.
 */
const stands = (found: string, reserved: string) =>
  found.length === reserved.length &&
  Array.from(found).every((letter, at) => letter === reserved[at] || !/[a-z]/.test(letter));

/** Whether a name is one kept aside. */
export function reservedName(name: string, more = ''): boolean {
  const words = wordsOf(name);
  const whole = words.join('');
  const { names, roles } = keptAside(more);
  return (
    names.some((reserved) =>
      pieces(whole, reserved.length).some((found) => stands(found, reserved)),
    ) || roles.some((reserved) => [...words, whole].some((found) => stands(found, reserved)))
  );
}

/** Whether one letter added, taken out or changed makes the two the same, if anything must. */
function oneAway(one: string, other: string): boolean {
  if (Math.abs(one.length - other.length) > 1) {
    return false;
  }
  let start = 0;
  while (start < one.length && start < other.length && one[start] === other[start]) {
    start += 1;
  }
  const rest = (word: string, skip: number) => word.slice(start + skip);
  return (
    rest(one, 1) === rest(other, 1) ||
    rest(one, 1) === rest(other, 0) ||
    rest(one, 0) === rest(other, 1)
  );
}

function likeReserved(name: string, more: string): boolean {
  const words = wordsOf(name);
  const whole = words.join('');
  const { names, roles } = keptAside(more).watched;
  return (
    names.some((reserved) =>
      [-1, 0, 1].some((extra) =>
        [...words, ...pieces(whole, reserved.length + extra)].some((found) =>
          oneAway(found, reserved),
        ),
      ),
    ) || roles.some((reserved) => [...words, whole].some((found) => oneAway(found, reserved)))
  );
}

const code = (character: string) =>
  `U+${(character.codePointAt(0) as number).toString(16).toUpperCase().padStart(4, '0')}`;

/** What who moderates should know of a name before approving it. */
export function nameWarnings(name: string, more = '') {
  // eslint-disable-next-line no-control-regex
  const unusual = [...new Set(name.match(/[^\u0000-\u007f]/gu) ?? [])].map(code).join(' ');
  return {
    /** The codes of whatever is not plain ASCII. */
    ...(unusual !== '' && { unusual }),
    /** Whether it is close to a name of the author. */
    likeAuthor: likeReserved(name, more),
  };
}

/** The same, in the words of the command line. */
export function nameNotes(name: string, more = ''): string[] {
  const { unusual, likeAuthor } = nameWarnings(name, more);
  return [
    ...(unusual === undefined ? [] : [unusual]),
    ...(likeAuthor ? ['simile a un nome riservato'] : []),
  ];
}
