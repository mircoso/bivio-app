/** Choosing the language: by name, with a flag beside it that only adorns. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { createI18n, languageName } from '../i18n';
import { LanguageSelect } from './LanguageSelect';

// Given to the list by the test: which languages the app has is none of its business. The last is
// a tag kept for private use, so no flag will ever be drawn for it.
const languages = ['de', 'es', 'fr', 'qaa'];

function picker(start = 'es') {
  const user = userEvent.setup();
  const chosen = vi.fn();
  const i18n = createI18n('it');
  function Harness() {
    const [language, setLanguage] = useState(start);
    return (
      <I18nextProvider i18n={i18n}>
        <LanguageSelect
          language={language}
          languages={languages}
          onLanguage={(next) => {
            chosen(next);
            setLanguage(next);
          }}
        />
        <button type="button">after</button>
      </I18nextProvider>
    );
  }
  render(<Harness />);
  return { user, chosen };
}

const control = () => screen.getByRole('combobox', { name: 'Lingua' });
const list = () => screen.queryByRole('listbox', { name: 'Lingua' });
const option = (code: string) => screen.getByRole('option', { name: languageName(code) });
/** The option the keyboard is on. */
const active = () =>
  document.getElementById(control().getAttribute('aria-activedescendant') ?? '')?.lang;

describe('the list of languages', () => {
  it('names each language in itself, the chosen one shown and marked', async () => {
    const { user } = picker();
    expect(control().textContent).toContain(languageName('es'));
    expect(control().getAttribute('aria-expanded')).toBe('false');
    expect(list()).toBeNull();

    await user.click(control());

    expect(control().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getAllByRole('option')).toHaveLength(languages.length);
    for (const code of languages) {
      // By name alone: the flag, or the mark that stands for it, is not part of it.
      expect(option(code).lang).toBe(code);
      expect(option(code).getAttribute('aria-selected')).toBe(String(code === 'es'));
    }
  });

  it('draws a flag where one is known, and else shows the code, both only for the eyes', async () => {
    const { user } = picker();
    await user.click(control());

    const flag = option('fr').querySelector('svg');
    expect(flag?.getAttribute('aria-hidden')).toBe('true');
    const mark = within(option('qaa')).getByText('QAA');
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    expect(option('qaa').querySelector('svg')).toBeNull();
    expect(control().querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('is chosen from with the pointer, keeping the focus on the control', async () => {
    const { user, chosen } = picker();

    await user.click(control());
    await user.click(option('fr'));

    expect(chosen).toHaveBeenCalledWith('fr');
    expect(list()).toBeNull();
    expect(control().textContent).toContain(languageName('fr'));
    expect(document.activeElement).toBe(control());
  });

  it('stays open, and keeps the focus, when the edge of the list is clicked', async () => {
    const { user, chosen } = picker();
    await user.click(control());

    // The border, the padding or the scroll bar: none of the options.
    await user.click(screen.getByRole('listbox'));

    expect(list()).not.toBeNull();
    expect(document.activeElement).toBe(control());
    expect(chosen).not.toHaveBeenCalled();
  });

  it.each(['{Enter}', ' ', '{ArrowDown}', '{ArrowUp}', '{Alt>}{ArrowDown}{/Alt}'])(
    'opens on the chosen language with %s',
    async (key) => {
      const { user } = picker();
      await user.tab();

      await user.keyboard(key);

      expect(list()).not.toBeNull();
      expect(active()).toBe('es');
    },
  );

  it('is walked with the arrows, Home and End, and chosen with Enter or Space', async () => {
    const { user, chosen } = picker();
    await user.tab();
    await user.keyboard('{Enter}');

    await user.keyboard('{ArrowDown}');
    expect(active()).toBe('fr');
    await user.keyboard('{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}');
    expect(active()).toBe('de');
    await user.keyboard('{End}');
    expect(active()).toBe('qaa');
    await user.keyboard('{ArrowDown}');
    expect(active()).toBe('qaa');
    await user.keyboard('{Home}{ArrowDown}{ArrowDown}{Enter}');

    expect(chosen).toHaveBeenCalledWith('fr');
    expect(list()).toBeNull();
    await user.keyboard(' {Home} ');
    expect(chosen).toHaveBeenLastCalledWith('de');
    expect(document.activeElement).toBe(control());
  });

  it('finds a language by its first letter', async () => {
    const { user } = picker();
    await user.tab();

    await user.keyboard(languageName('fr').charAt(0).toLowerCase());

    expect(active()).toBe('fr');
  });

  it('closes with Escape, choosing nothing', async () => {
    const { user, chosen } = picker();
    await user.tab();

    await user.keyboard('{Enter}{ArrowDown}{Escape}');

    expect(list()).toBeNull();
    expect(chosen).not.toHaveBeenCalled();
    expect(control().getAttribute('aria-activedescendant')).toBeNull();
  });

  it('takes the language it is on when the reader tabs on', async () => {
    const { user, chosen } = picker();
    await user.tab();

    await user.keyboard('{Enter}{ArrowDown}');
    await user.tab();

    expect(chosen).toHaveBeenCalledWith('fr');
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'after' }));
  });

  it('closes, choosing nothing, when the reader turns to something else', async () => {
    const { user, chosen } = picker();
    await user.click(control());

    await user.click(screen.getByRole('button', { name: 'after' }));

    expect(list()).toBeNull();
    expect(chosen).not.toHaveBeenCalled();
  });

  it('keeps a language chosen elsewhere that it does not offer', async () => {
    const { user } = picker('ar');
    expect(control().textContent).toContain(languageName('ar'));

    await user.click(control());

    expect(option('ar').getAttribute('aria-selected')).toBe('true');
  });
});
