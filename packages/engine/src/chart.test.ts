/** What the geographic map of a book may show of a game. */
import { describe, expect, it } from 'vitest';
import { chartOf, type Chart } from './chart';
import { createEngine } from './engine';
import { emptyMemory, rememberRun } from './memory';
import { parseStory } from './parse';
import type { GameMemory, GameState } from './state';
import { chartImage, point, town } from './testing/chart';
import { choice, choices, ending, rawStory } from './testing/story';

function game(document: Record<string, unknown>, moves: string, memory?: GameMemory) {
  const story = parseStory(document);
  const engine = createEngine(story);
  let state = engine.start(memory ? { seed: 1, memory } : { seed: 1 });
  for (const move of moves.split(' ').filter(Boolean)) {
    state = engine.reduce(
      state,
      move === 'continue' ? { type: 'continue' } : { type: 'choose', choice: move },
    );
  }
  return { story, state, chart: chartOf(story, state) as Chart };
}

/** The points by name, and the ways as pairs of names. */
const names = (chart: Chart) => chart.points.map(({ nameKey }) => nameKey.slice('point.'.length));
const ways = (chart: Chart) =>
  chart.ways.map(({ ends, walked, closed }) => {
    const [a, b] = ends.map((end) => names(chart)[end] as string).sort();
    return `${a}-${b}${walked ? ` ${walked}` : ''}${closed ? ' closed' : ''}`;
  });
const here = (chart: Chart) =>
  chart.points.flatMap(({ here: at }, index) => (at ? [`${at} ${names(chart)[index]}`] : []));

describe('the chart of a game', () => {
  it('is nothing for a book without a map', () => {
    const story = parseStory(rawStory({ start: ending('victory') }));

    expect(chartOf(story, createEngine(story).start({ seed: 1 }))).toBeNull();
  });

  it('starts with the one place the reader is in, and the picture', () => {
    const { chart } = game(town(), '');

    expect(chart.image).toEqual(chartImage);
    expect(chart.points).toEqual([
      { nameKey: 'point.square', x: 400, y: 300, thisRun: true, here: 'at' },
    ]);
    expect(chart.ways).toEqual([]);
  });

  it('adds each place reached and the way gone to it', () => {
    const { chart } = game(town(), 'mill back cellar');

    expect(names(chart)).toEqual(['square', 'mill', 'cellar']);
    expect(ways(chart)).toEqual(['mill-square now', 'cellar-square now']);
    expect(here(chart)).toEqual(['at cellar']);
  });

  it('counts a way that goes through a page between two places', () => {
    const { chart } = game(town(), 'bridge on');

    expect(names(chart)).toEqual(['square', 'tower']);
    expect(ways(chart)).toEqual(['square-tower now']);
  });

  it('marks where the reader set out from while they are between two places', () => {
    const { chart } = game(town(), 'bridge');

    expect(names(chart)).toEqual(['square']);
    expect(here(chart)).toEqual(['from square']);
    expect(ways(chart)).toEqual([]);
  });

  it('says a way is closed only once the reader has been on a page that shows it', () => {
    expect(ways(game(town(), 'bridge on back').chart)).toEqual(['square-tower now']);
    expect(ways(game(town(), 'bridge on back wash back').chart)).toEqual([
      'square-tower now closed',
    ]);
  });

  it('keeps a closed way unsaid while one of its ends is unknown', () => {
    const { chart } = game(town(), 'wash');

    expect(names(chart)).toEqual(['square']);
    expect(chart.ways).toEqual([]);
  });

  it('opens a way again when the condition of the closure no longer holds', () => {
    const map = town().map as { ways: object[] };
    const drained = town({
      keywords: ['drained'],
      sections: {
        ...(town().sections as object),
        cellar: choices([
          choice('out', 'start', { effects: [{ type: 'addKeyword', keyword: 'drained' }] }),
        ]),
      },
      map: {
        ...map,
        ways: [
          {
            between: ['square', 'tower'],
            closed: {
              seenIn: ['washed'],
              while: { type: 'not', condition: { type: 'keyword', keyword: 'drained' } },
            },
          },
        ],
      },
    });

    expect(ways(game(drained, 'bridge on back wash back').chart)).toEqual([
      'square-tower now closed',
    ]);
    expect(ways(game(drained, 'bridge on back wash back cellar out').chart)).toEqual([
      'square-tower now',
    ]);
  });

  it('shows the places and ways of earlier games apart, and not their closures', () => {
    const first = game(town(), 'mill back bridge on back wash');
    const memory = rememberRun(emptyMemory('sample'), first.state);

    const { chart } = game(town(), 'cellar', memory);

    expect(names(chart)).toEqual(['square', 'cellar', 'mill', 'tower']);
    expect(chart.points.map(({ thisRun }) => thisRun)).toEqual([true, true, false, false]);
    expect(ways(chart)).toEqual([
      'cellar-square now',
      'mill-square earlier',
      'square-tower earlier',
    ]);
  });

  it('does not take a redirect for a way walked', () => {
    const redirected = town({
      stats: {
        health: {
          nameKey: 'stat.health',
          initial: 1,
          triggers: [{ atMost: 0, to: 'cellar' }],
        },
      },
      sections: {
        ...(town().sections as object),
        bridge: choices([choice('on', 'tower')], {
          onEnter: [{ type: 'changeStat', stat: 'health', by: -1 }],
        }),
        cellar: choices([choice('out', 'start')], {
          onEnter: [{ type: 'setStat', stat: 'health', value: 1 }],
        }),
      },
    });

    const { chart } = game(redirected, 'bridge continue');

    expect(names(chart)).toEqual(['square', 'cellar']);
    expect(chart.ways).toEqual([]);
  });

  /** A page between places shared by several ways. */
  const shared = () =>
    rawStory(
      {
        start: choices([choice('over', 'ford'), choice('mill', 'mill')]),
        mill: choices([choice('over', 'ford')]),
        ford: choices([choice('tower', 'tower'), choice('cellar', 'cellar')]),
        tower: ending('victory'),
        cellar: ending('victory'),
      },
      {
        map: {
          image: chartImage,
          points: [
            point('square', 400, 300, ['start']),
            point('mill', 100, 100),
            point('tower', 700, 100),
            point('cellar', 400, 550),
          ],
          ways: [
            { between: ['square', 'tower'] },
            { between: ['mill', 'cellar'] },
            { between: ['square', 'cellar'] },
            { between: ['mill', 'tower'] },
          ],
        },
      },
    );

  it('claims no way when a shared page leaves it in doubt which was walked', () => {
    const first = game(shared(), 'over tower');
    expect(ways(first.chart)).toEqual(['square-tower now']);
    const memory = rememberRun(emptyMemory('sample'), first.state);

    // Then from the mill to the cellar: the pages gone through in the two games are the same as
    // for the square to the cellar and the mill to the tower.
    expect(ways(game(shared(), 'mill over cellar', memory).chart)).toEqual(['cellar-mill now']);
  });

  it('claims no way through the page the game begins on, when it belongs to no place', () => {
    const fromNowhere = rawStory(
      {
        start: choices([choice('in', 'square')]),
        square: choices([choice('cellar', 'cellar')]),
        cellar: choices([choice('mill', 'mill')]),
        mill: choices([choice('home', 'start')]),
      },
      {
        map: {
          image: chartImage,
          points: [point('square', 400, 300), point('mill', 100, 100), point('cellar', 400, 550)],
          ways: [
            { between: ['square', 'cellar'] },
            { between: ['cellar', 'mill'] },
            { between: ['mill', 'square'] },
          ],
        },
      },
    );

    const { chart } = game(fromNowhere, 'in cellar mill home');

    expect(ways(chart)).toEqual(['cellar-square now', 'cellar-mill now']);
  });

  // The square and the mill: turning back on the ford from each looks like crossing it.
  const ford = (overrides: Record<string, unknown> = {}) =>
    rawStory(
      {
        start: choices([choice('in', 'ford'), choice('inn', 'inn')]),
        inn: choices([choice('mill', 'mill'), choice('square', 'start')]),
        mill: choices([choice('in', 'ford'), choice('inn', 'inn')]),
        ford: choices([choice('square', 'start'), choice('mill', 'mill')]),
        ...overrides,
      },
      {
        map: {
          image: chartImage,
          points: [
            point('square', 400, 300, ['start']),
            point('inn', 100, 100),
            point('mill', 700, 100),
          ],
          ways: [
            { between: ['square', 'inn'] },
            { between: ['inn', 'mill'] },
            { between: ['square', 'mill'] },
          ],
        },
      },
    );

  it('claims no way while the reader is still on a page entered from two places', () => {
    // Back and forth from the mill, then from the square onto the ford, and no further.
    const { chart } = game(ford(), 'inn mill in mill inn square in');

    expect(ways(chart)).toEqual(['inn-square now', 'inn-mill now']);
  });

  it('marks no place to have set out from on a page a threshold has also led to', () => {
    const jumped = rawStory(
      {
        start: choices([choice('over', 'ford'), choice('mill', 'mill')]),
        ford: choices([choice('tower', 'tower')], {
          onEnter: [{ type: 'setStat', stat: 'health', value: 1 }],
        }),
        tower: choices([choice('back', 'start')]),
        mill: choices([
          choice('rest', 'mill', {
            effects: [{ type: 'changeStat', stat: 'health', by: -1 }],
          }),
        ]),
      },
      {
        stats: {
          health: { nameKey: 'stat.health', initial: 1, triggers: [{ atMost: 0, to: 'ford' }] },
        },
        map: {
          image: chartImage,
          points: [
            point('square', 400, 300, ['start']),
            point('mill', 100, 100),
            point('tower', 700, 100),
          ],
          ways: [{ between: ['square', 'tower'] }],
        },
      },
    );

    expect(here(game(jumped, 'over').chart)).toEqual(['from square']);
    expect(here(game(jumped, 'over tower back mill rest continue').chart)).toEqual([]);
  });

  // Whatever is asked of the chart, nothing of a place not reached is in it.
  it('holds nothing about places not reached, at any point of any game', () => {
    const document = town();
    const story = parseStory(document);
    const engine = createEngine(story);
    const points = story.map?.points ?? [];
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);

    for (let run = 0; run < 200; run += 1) {
      let state: GameState = engine.start({ seed: run });
      for (let step = 0; step < 12 && state.status === 'playing'; step += 1) {
        const actions = engine.actions(state);
        state = engine.reduce(state, actions[next() % actions.length] as never);
        const text = JSON.stringify(chartOf(story, state));
        for (const one of points) {
          if (!one.sections.some((section) => state.visited.includes(section))) {
            expect(text).not.toContain(one.nameKey);
            expect(text).not.toContain(`"x":${one.x},"y":${one.y}`);
          }
        }
        for (const id of Object.keys(story.sections)) {
          expect(text).not.toContain(`"${id}"`);
        }
      }
    }
  });
});
