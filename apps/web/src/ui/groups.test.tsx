import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';
import { memoryStore } from '../saves/store';
import { modules } from '../testing/book';
import { App } from './App';

const lamp = { type: 'item', item: 'lamp' };

/** Groups declared in an order that is neither that of the choices nor of the alphabet. */
const story = {
  formatVersion: 1,
  id: 'grouped',
  baseLanguage: 'it',
  titleKey: 'title',
  start: 'start',
  items: { lamp: { nameKey: 'item.lamp' } },
  groups: [
    { id: 'here', titleKey: 'group.here' },
    { id: 'go', titleKey: 'group.go' },
    { id: 'never', titleKey: 'group.never' },
  ],
  endings: { home: { titleKey: 'ending.home' } },
  sections: {
    start: {
      type: 'choices',
      textKey: 'start.text',
      choices: [
        { id: 'leave', textKey: 'leave', to: 'home', group: 'go' },
        { id: 'look', textKey: 'look', to: 'start', group: 'here' },
        { id: 'wait', textKey: 'wait', to: 'start' },
        { id: 'pry', textKey: 'pry', to: 'home', group: 'here', when: lamp },
        { id: 'dive', textKey: 'dive', to: 'home', group: 'never', when: lamp, ifLocked: 'hide' },
      ],
    },
    home: { type: 'ending', textKey: 'home.text', ending: 'home' },
  },
};

const italian = {
  title: 'Il libro a gruppi',
  'item.lamp': 'Lampada',
  'group.here': 'Qui',
  'group.go': 'Vai a…',
  'group.never': 'Sotto il pozzo',
  'ending.home': 'A casa',
  'start.text': 'Sei nell’atrio.',
  leave: 'Esci di casa',
  look: 'Guarda intorno',
  wait: 'Aspetta',
  pry: 'Forza la botola',
  dive: 'Tuffati',
  'home.text': 'Sei fuori.',
};

async function open(definition: unknown = story) {
  const user = userEvent.setup();
  const found = modules('grouped', definition, { it: italian });
  render(
    <App
      catalogue={loadCatalogue(found.stories, found.locales)}
      openStore={async () => memoryStore()}
      newSeed={() => 1}
      preferredLanguages={['it-IT']}
    />,
  );
  window.location.hash = '#/book/grouped';
  await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  return { user };
}

const choices = () => screen.getByRole('navigation', { name: 'Che cosa puoi fare' });
const listed = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((item) => item.textContent);

describe('a page whose choices are grouped', () => {
  it('shows the groups under their headings, in the order the story declares', async () => {
    await open();

    const headings = within(choices()).getAllByRole('heading');

    expect(headings.map((heading) => heading.textContent)).toEqual(['Qui', 'Vai a…']);
  });

  it('puts the choices in no group first, in a list of their own', async () => {
    await open();

    const [ungrouped] = within(choices()).getAllByRole('list');

    expect(listed(ungrouped as HTMLElement)).toEqual(['Aspetta']);
  });

  it('gives each group a list named by its heading, locked choices included', async () => {
    await open();

    const here = within(choices()).getByRole('list', { name: 'Qui' });
    const go = within(choices()).getByRole('list', { name: 'Vai a…' });

    expect(listed(here)).toEqual([
      'Guarda intorno',
      expect.stringContaining('Chiusa: Forza la botola'),
    ]);
    expect(listed(go)).toEqual(['Esci di casa']);
  });

  it('shows nothing of a group whose choices are all hidden', async () => {
    await open();

    expect(document.body.textContent).not.toContain('Sotto il pozzo');
    expect(document.body.textContent).not.toContain('Tuffati');
  });

  it('goes through the choices with the keyboard in the order they are shown', async () => {
    const { user } = await open();
    const order: (string | null | undefined)[] = [];
    within(choices()).getByRole('button', { name: 'Aspetta' }).focus();

    order.push(document.activeElement?.textContent);
    for (let press = 0; press < 2; press += 1) {
      await user.tab();
      order.push(document.activeElement?.textContent);
    }

    expect(order).toEqual(['Aspetta', 'Guarda intorno', 'Esci di casa']);
  });

  it('takes a choice of a group like any other', async () => {
    const { user } = await open();

    await user.click(screen.getByRole('button', { name: 'Esci di casa' }));

    expect(screen.getByRole('article').textContent).toBe('Sei fuori.');
  });

  it('looks as ever when no choice it shows is in a group', async () => {
    const plain = structuredClone(story);
    for (const choice of plain.sections.start.choices) {
      delete (choice as { group?: string }).group;
    }

    await open(plain);

    expect(within(choices()).queryByRole('heading')).toBeNull();
    const lists = within(choices()).getAllByRole('list');
    expect(lists).toHaveLength(1);
    expect(listed(lists[0] as HTMLElement).slice(0, 3)).toEqual([
      'Esci di casa',
      'Guarda intorno',
      'Aspetta',
    ]);
  });
});
