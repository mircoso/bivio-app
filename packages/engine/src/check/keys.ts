/**
 * The states of a search, written as short strings: a name is one character, by its place in the
 * story, and fields end with a zero. What is written is all that tells two states apart, so the
 * state can be read from it again; only what no rule asks about is lost, and is as in a new game.
 */
import { emptyMemory } from '../memory';
import type { Story } from '../schema';
import type { GameState } from '../state';
import { timeTriggersOf } from '../time';

/** Names as characters, and back. */
function letters(names: readonly string[]) {
  const places = new Map(names.map((name, i) => [name, String.fromCharCode(i + 1)]));
  return {
    write: (some: readonly string[]) => some.map((name) => places.get(name) as string).join(''),
    read: (text: string) =>
      Array.from({ length: text.length }, (_, i) => names[text.charCodeAt(i) - 1] as string),
  };
}

const numbersIn = (text: string) => (text === '' ? [] : text.split(',').map(Number));

export interface Writing {
  /** What tells a state from the others, which is already without what does not. */
  write(state: GameState): string;
  /** The state again. */
  read(key: string): GameState;
}

export function writing(story: Story): Writing {
  const stats = Object.keys(story.stats);
  const section = letters(Object.keys(story.sections));
  const item = letters(Object.keys(story.items));
  const keyword = letters(story.keywords);
  const ending = letters(Object.keys(story.endings));
  const secret = letters(Object.keys(story.secrets));
  const trigger = letters(timeTriggersOf(story).map(({ id }) => id));
  const nothing = emptyMemory(story.id);

  /** Where a threshold takes the reader away from, the game is not over, be it an ending. */
  const ends = (name: string) => story.sections[name]?.type === 'ending';

  const write = (state: GameState) => {
    const { inventory, calendar, arrival, memory } = state;
    return [
      section.write([state.sectionId]),
      Object.values(state.stats).join(),
      item.write(Object.keys(inventory)),
      Object.values(inventory).join(),
      keyword.write(state.keywords),
      section.write(state.visited),
      calendar ? `${calendar.day},${calendar.slot}` : '',
      arrival ? `${Number(arrival.firstInRun)}${Number(arrival.firstEver)}` : '',
      state.enemyHealth ?? '',
      section.write(state.redirects),
      trigger.write(state.servedTriggers ?? []),
      ending.write(memory.endings),
      secret.write(memory.secrets),
      section.write(memory.visited),
    ].join('\0');
  };

  const read = (key: string): GameState => {
    const fields = key.split('\0');
    const field = (place: number) => fields[place] as string;
    const sectionId = section.read(field(0))[0] as string;
    const quantities = numbersIn(field(3));
    const [day, slot] = numbersIn(field(6));
    const redirects = section.read(field(9));
    const served = trigger.read(field(10));
    return {
      storyId: story.id,
      seed: 0,
      rng: 0,
      status: redirects.length === 0 && ends(sectionId) ? 'ended' : 'playing',
      sectionId,
      visited: section.read(field(5)),
      ...(field(7) && {
        arrival: { firstInRun: field(7)[0] === '1', firstEver: field(7)[1] === '1' },
      }),
      passages: [],
      run: 1,
      stats: Object.fromEntries(numbersIn(field(1)).map((value, i) => [stats[i] as string, value])),
      inventory: Object.fromEntries(
        item.read(field(2)).map((name, i) => [name, quantities[i] as number]),
      ),
      keywords: keyword.read(field(4)),
      variables: {},
      calendar: day === undefined || slot === undefined ? null : { day, slot },
      enemyHealth: field(8) === '' ? null : Number(field(8)),
      pendingSectionId: redirects.at(-1) ?? null,
      redirects,
      ...(served.length > 0 && { servedTriggers: served }),
      lastRoll: null,
      memory: {
        ...nothing,
        endings: ending.read(field(11)),
        secrets: secret.read(field(12)),
        visited: section.read(field(13)),
      },
    };
  };

  return { write, read };
}
