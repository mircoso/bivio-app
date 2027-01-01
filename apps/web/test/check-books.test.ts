// @vitest-environment node
/** What has been decided of the books, against those of the build about to be published. */
import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { check, compare, type Row } from '../scripts/check-books';
import type { BookIndex } from '../src/books/shared';
import { draftOf, indexOf } from './worker/index-of';

const index = indexOf({ story: true }, draftOf('draft'), draftOf('rough', false));
const answered = (...rows: Row[]) => JSON.stringify([{ results: rows, success: true }]);

describe('before publishing', () => {
  it('there is nothing to say of books as their folders have them', () => {
    expect(
      compare(index, [
        { id: 'story', state: 'public' },
        { id: 'draft', state: 'waiting' },
        { id: 'rough', state: 'waiting' },
      ]),
    ).toEqual({ problems: [], notices: [] });
  });

  it.each<[string, Row, RegExp]>([
    ['published and still a draft', { id: 'draft', state: 'public' }, /still in drafts\//],
    ['withdrawn and still a story', { id: 'story', state: 'waiting' }, /still in stories\//],
    ['withdrawn and gone', { id: 'gone', state: 'waiting' }, /in no folder/],
  ])('a book %s is told of', (_case, row, said) => {
    const { problems, notices } = compare(index, [row]);

    expect(problems).toEqual([]);
    expect(notices).toEqual([expect.stringMatching(said)]);
  });

  it('a published draft that no longer passes its checks stops it', async () => {
    const { problems } = await check(index, async () => answered({ id: 'rough', state: 'public' }));

    expect(problems).toEqual([expect.stringMatching(/"rough".*no longer passes/)]);
  });

  it('a published book that is not in the build stops it', async () => {
    const { problems, notices } = await check(index, async () =>
      answered({ id: 'gone', state: 'public' }),
    );

    expect(problems).toEqual([expect.stringMatching(/"gone" is published[^]*withdraw it/)]);
    expect(notices).toEqual([]);
  });

  describe('a folder that cannot be read as a book', () => {
    const why = 'Invalid story\n  titleKey: Required';
    const having = (draft: boolean, id: string | undefined = 'torn', folder = 'torn') => ({
      ...index,
      broken: [{ folder, ...(id !== '' && { id }), why, draft }],
    });

    it.each<[string, ReturnType<typeof having>, Row[]]>([
      ['of a published draft', having(true), [{ id: 'torn', state: 'public' }]],
      ['with another name', having(true, 'torn', 'folder'), [{ id: 'torn', state: 'public' }]],
      ['that says no id', having(true, ''), [{ id: 'torn', state: 'public' }]],
      ['of stories/, which nobody has decided of', having(false), []],
      ['of stories/, published again', having(false), [{ id: 'torn', state: 'public' }]],
    ])('%s stops it, and it says why', (_case, books, rows) => {
      const { problems, notices } = compare(books, rows);

      expect(problems).toEqual([expect.stringContaining(why)]);
      expect(problems[0]).toMatch(/cannot be read as a book/);
      expect(problems[0]).not.toMatch(/no folder|not in this build/);
      expect(notices).toEqual([]);
    });

    // What the author can do about it depends on whether the page of the site knows the book.
    it('of a book published from the page says to correct it or withdraw it', () => {
      const { problems } = compare(having(true), [{ id: 'torn', state: 'public' }]);

      expect(problems[0]).toMatch(/Correct the folder, or withdraw the book/);
      expect(problems[0]).not.toMatch(/move it away|never/);
    });

    it('of stories/ that may never have been on the site says it can be moved away', () => {
      const { problems } = compare(having(false), []);

      expect(problems[0]).toMatch(/If its book is already on the site[^]*withdraw/);
      expect(problems[0]).toMatch(/never on the site[^.]*correct the folder or move it away/);
    });

    it.each<[string, BookIndex, Row[]]>([
      // A copy left behind: withdrawing would take the good one from the readers.
      ['a book of stories/', having(true, 'story', 'copy'), [{ id: 'story', state: 'public' }]],
      ['a published draft', having(true, 'draft', 'copy'), [{ id: 'draft', state: 'public' }]],
      ['a book nobody has decided of', having(false, 'story', 'copy'), []],
      ['a book, in a folder that says no id', having(false, '', 'story'), []],
      [
        'another folder that cannot be read',
        {
          ...index,
          broken: [
            { folder: 'torn', id: 'torn', why, draft: false },
            { folder: 'copy', id: 'torn', why, draft: true },
          ],
        },
        [{ id: 'torn', state: 'public' }],
      ],
    ])('with the id of %s never says to withdraw it', (_case, books, rows) => {
      const { problems } = compare(books, rows);

      expect(problems.length).toBeGreaterThan(0);
      for (const problem of problems) {
        expect(problem).toMatch(/same id[^]*Correct the folder or move it away/);
        expect(problem).not.toMatch(/withdraw/i);
      }
    });

    it.each<[string, ReturnType<typeof having>, Row[]]>([
      ['never published', having(true), []],
      ['withdrawn', having(true), [{ id: 'torn', state: 'waiting' }]],
      ['withdrawn from stories/', having(false), [{ id: 'torn', state: 'waiting' }]],
    ])('%s is only told of, with the reason', (_case, books, rows) => {
      const { problems, notices } = compare(books, rows);

      expect(problems).toEqual([]);
      expect(notices).toEqual([expect.stringContaining(why)]);
      expect(notices[0]).toMatch(/cannot be read as a book/);
    });
  });

  it('a database without the table stops it, and it says what to do', async () => {
    const { problems } = await check(index, () =>
      Promise.reject(Object.assign(new Error('failed'), { stdout: 'no such table: books' })),
    );

    expect(problems).toEqual([expect.stringMatching(/migrations apply bivio --remote/)]);
  });

  it('a database that cannot be asked stops it', async () => {
    const { problems } = await check(index, () => Promise.reject(new Error('no network')));

    expect(problems).toEqual([expect.stringMatching(/could not be read[^]*no network/)]);
  });

  it('is done on the build with the drafts, after it and before the publication', () => {
    expect(pkg.scripts.deploy).toBe(
      'node scripts/check-deploy.ts && node scripts/build-site.ts && ' +
        'node scripts/check-books.ts && wrangler deploy',
    );
    // What goes to any hosting has none.
    expect(pkg.scripts.build).toBe('vite build');
  });
});
