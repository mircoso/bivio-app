// @vitest-environment node
/** What is taken of what a reader sends. */
import { describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/opinions/contract';
import { readSubmission } from '../../worker/validation';

const review = {
  kind: 'review',
  stars: 4,
  text: 'Bello.',
  name: 'Ada',
  language: 'it',
  spoiler: false,
};
const post = { kind: 'post', text: 'Chi ha trovato il segreto?', name: 'Ada', language: 'it' };
const reply = { ...post, kind: 'reply', parent: 3 };

const taken = (value: unknown) => {
  const read = readSubmission(value);
  expect(read).not.toBeNull();
  return read as NonNullable<typeof read>;
};

describe('a submission', () => {
  it('may say that its writer is of age, as a yes or a no and nothing else', () => {
    expect(taken({ ...post, adult: true })).toMatchObject({ adult: true });
    expect(taken({ ...post, adult: false })).toMatchObject({ adult: false });
    for (const adult of ['yes', 1, null]) {
      expect(readSubmission({ ...post, adult })).toBeNull();
    }
  });

  it('is a review with its stars, a post, or a reply to one', () => {
    expect(taken(review)).toEqual(review);
    expect(taken(post)).toEqual({ ...post, spoiler: false });
    expect(taken(reply)).toEqual({ ...reply, spoiler: false });
    expect(taken({ ...post, extra: '' })).toEqual({ ...post, spoiler: false });
  });

  it.each<[string, unknown]>([
    ['nothing', null],
    ['a list', [review]],
    ['a text', 'review'],
    ['another kind', { ...review, kind: 'note' }],
    ['a review with no stars', { ...post, kind: 'review' }],
    ['no star', { ...review, stars: 0 }],
    ['six stars', { ...review, stars: 6 }],
    ['half a star', { ...review, stars: 2.5 }],
    ['stars as a text', { ...review, stars: '4' }],
    ['stars on a post', { ...post, stars: 4 }],
    ['a reply to nothing', { ...post, kind: 'reply' }],
    ['a reply to a text', { ...reply, parent: '3' }],
    ['a reply to a negative number', { ...reply, parent: -1 }],
    ['a reply to more than a number holds', { ...reply, parent: 2 ** 53 }],
    ['a post with a parent', { ...post, parent: 3 }],
    ['no text', { ...post, text: undefined }],
    ['a blank text', { ...post, text: '  \n\t ' }],
    ['a text of nothing to see', { ...post, text: '\u200b\u200b\u0007' }],
    ['no name', { ...post, name: '' }],
    ['a name with no letter nor number', { ...post, name: '\u200b ...' }],
    ['no language', { ...post, language: undefined }],
    ['a language that is none', { ...post, language: 'it"><script>' }],
    ['a spoiler said otherwise', { ...post, spoiler: 'yes' }],
    ['a field of its own', { ...post, status: 'approved' }],
    ['a time of its own', { ...post, created_at: '2020-01-01' }],
    ['an address', { ...post, email: 'ada@example.org' }],
  ])('is refused when it is %s', (_case, value) => {
    expect(readSubmission(value)).toBeNull();
  });

  it('may be as long as the form lets it be, and no longer', () => {
    const longest = { ...post, text: 'a'.repeat(LIMITS.text), name: 'b'.repeat(LIMITS.name) };
    expect(taken(longest).text).toHaveLength(LIMITS.text);

    expect(readSubmission({ ...post, text: 'a'.repeat(LIMITS.text + 1) })).toBeNull();
    expect(readSubmission({ ...post, name: 'b'.repeat(LIMITS.name + 1) })).toBeNull();
    // Spaces around are not what counts.
    expect(taken({ ...post, name: `  ${'b'.repeat(LIMITS.name)}  ` }).name).toHaveLength(40);
  });

  it('keeps marks and markup as the text they are', () => {
    const text =
      "<script>alert(1)</script> **grassetto** [qui](http://example.org) '; DROP TABLE x;";

    expect(taken({ ...post, text }).text).toBe(text);
  });

  it('loses in a text what would upset a page or a terminal', () => {
    const read = taken({
      ...post,
      text: ' uno\r\ndue\u0000\u001b[31m\n\n\n\n\ntre\u202e\u2067 ',
      name: '  Ada\n\t  Lovelace ',
    });

    expect(read.text).toBe('uno\ndue[31m\n\ntre');
    expect(read.name).toBe('Ada Lovelace');
  });

  it('keeps emoji and every script whole', () => {
    const text = 'Sehr schön 👨‍👩‍👧 – جميل';

    expect(taken({ ...post, text, name: 'Zoë 2' })).toMatchObject({ text, name: 'Zoë 2' });
  });
});

describe('what cannot be seen', () => {
  const written = (text: string) => readSubmission({ ...post, text })?.text ?? null;

  it('becomes a new line in a text where it separates lines', () => {
    expect(written('uno\u2028due\u2029tre')).toBe('uno\ndue\ntre');
  });

  it('keeps in a text what emojis and some writings are made with', () => {
    const family = 'Bello 👨\u200d👩\u200d👧';
    const persian = 'می\u200cخوانم';

    expect(written(family)).toBe(family);
    expect(written(persian)).toBe(persian);
    expect(written('a\u200bb\u2060c\u3164d')).toBe('abcd');
  });

  it('does not let accents pile up over the rest of the page', () => {
    const piled = `x${'\u0301'.repeat(30)}y`;

    expect(written(piled)).toBe(`x${'\u0301'.repeat(4)}y`);
  });

  it('is left in a name, to be refused', () => {
    const name = 'Mir\u200bco';

    expect(readSubmission({ ...post, name })?.name).toBe(name);
  });

  it('is not the space of a name, which is made plain', () => {
    const named = (name: string) => readSubmission({ ...post, name })?.name;

    expect(named(' Ada \t\n  Bo\u00a0')).toBe('Ada Bo');
    expect(named('\uff21da')).toBe('Ada');
  });
});
