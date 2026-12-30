/** The checker and the conditions on a first visit. */
import { describe, expect, it } from 'vitest';
import { choice, choices, ending, rawStory } from '../testing/story';
import { checkStory, reviewStory } from './index';

type Json = Record<string, unknown>;

const first = { type: 'firstVisit' };
const ever = { type: 'firstVisitEver' };
const not = (condition: unknown) => ({ type: 'not', condition });

/** A hall with nothing else to it: only another game finds it seen already. */
const bare = (choicesOfHall: unknown[]) => ({
  start: choices([choice('in', 'hall')]),
  hall: choices(choicesOfHall),
  won: ending('victory'),
  lost: ending('defeat'),
});

const story = (sections: Json) => rawStory(sections, { stats: {}, items: {}, secrets: {} });

const findings = (sections: Json) =>
  checkStory({ story: story(sections), locales: {} })
    .filter(({ code }) => !['missing-base-locale', 'unused-declaration'].includes(code))
    .map(({ code, location }) => `${code} ${location.path}`);

/** A hall with a side room that leads back to it. */
const hall = (choicesOfHall: unknown[]) => ({
  start: choices([choice('in', 'hall')]),
  hall: choices(choicesOfHall),
  side: choices([choice('back', 'hall')]),
  won: ending('victory'),
  lost: ending('defeat'),
});

describe('exploring a story that asks about first visits', () => {
  it('knows that a return opens what a first visit does not', () => {
    const sections = hall([
      choice('side', 'side'),
      choice('knock', 'won', { when: not(first) }),
      choice('leave', 'lost'),
    ]);

    expect(findings(sections)).toEqual([]);
  });

  it('knows what only an entry effect asks', () => {
    const sections = {
      start: choices([choice('in', 'room')]),
      room: choices(
        [
          choice('again', 'room'),
          choice('door', 'won', { when: { type: 'keyword', keyword: 'warned' } }),
        ],
        {
          onEnter: [{ type: 'addKeyword', keyword: 'warned', when: not(first) }],
        },
      ),
      won: ending('victory'),
    };

    expect(findings(sections)).toEqual([]);
  });

  it('knows that only a later game finds a place already seen', () => {
    const sections = bare([
      choice('remember', 'won', { when: not(ever) }),
      choice('leave', 'lost'),
    ]);

    expect(findings(sections)).toEqual([]);
  });

  it('sees that what is open only on a first visit can close every way', () => {
    const sections = hall([
      choice('side', 'side', { when: first }),
      choice('leave', 'lost', { when: first }),
    ]);

    expect(findings(sections)).toEqual(
      expect.arrayContaining(['no-open-choice sections.hall', 'soft-lock sections.hall']),
    );
  });

  it('does not report a section always open one way or the other', () => {
    const sections = hall([
      choice('side', 'side', { when: first }),
      choice('leave', 'lost', { when: not(ever) }),
    ]);

    expect(findings(sections)).not.toContain('no-open-choice sections.hall');
  });

  it('takes from a walkthrough the places earlier games have been to', () => {
    const sections = bare([
      choice('remember', 'won', { when: not(ever) }),
      choice('leave', 'lost'),
    ]);
    const walk = (visited: string[]) => ({
      walkthroughs: [
        { name: 'again', visited, actions: ['in', 'remember'], reach: { ending: 'victory' } },
      ],
    });
    const review = (visited: string[]) =>
      reviewStory({ story: story(sections), locales: {}, walkthroughs: walk(visited) }).report
        ?.walkthroughs;

    expect(review(['hall'])).toEqual({ passed: 1, total: 1 });
    expect(review([])).toEqual({ passed: 0, total: 1 });
  });

  it('refuses a walkthrough that names a place the story does not have', () => {
    const found = checkStory({
      story: story(hall([choice('leave', 'lost')])),
      locales: {},
      walkthroughs: {
        walkthroughs: [{ name: 'x', visited: ['attic'], actions: [], reach: { section: 'start' } }],
      },
    });

    expect(found.find(({ code }) => code === 'walkthrough-failed')?.details).toMatchObject({
      problem: 'unknown-name',
    });
  });
});
