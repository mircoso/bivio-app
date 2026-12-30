/**
 * Choosing the language: a list that opens under its control, each language named in itself with a
 * flag beside it. The focus stays on the control, as in any list of choices: the arrows move over
 * the options, Enter or Space chooses, Escape leaves things as they were.
 */
import { useId, useLayoutEffect, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { languageName } from '../i18n';
import { flagOf } from '../i18n/flags';
import { matchLanguage } from '../i18n/match';

export interface LanguageProps {
  language: string;
  languages: readonly string[];
  onLanguage: (language: string) => void;
}

/** Beside a name and saying nothing by itself. */
function Mark({ code }: { code: string }) {
  const flag = flagOf(code);
  if (!flag) {
    return (
      <span className="flag code" aria-hidden>
        {(code.split('-')[0] as string).toUpperCase()}
      </span>
    );
  }
  return (
    <svg className="flag" viewBox={flag.viewBox} aria-hidden>
      {flag.shapes.map((shape, index) => (
        <path key={index} {...shape} />
      ))}
    </svg>
  );
}

export function LanguageSelect({ language, languages, onLanguage }: LanguageProps) {
  const { t } = useTranslation();
  const id = useId();
  const chosen = matchLanguage(language, languages);
  // A language picked for another book stays listed, so the choice is not lost.
  const options = chosen === undefined ? [...languages, language] : languages;
  const value = chosen ?? language;
  /** The option the keyboard is on; null while the list is closed. */
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null;
  const optionId = (index: number) => `${id}-option-${index}`;

  useLayoutEffect(() => {
    if (active !== null) {
      document.getElementById(`${id}-option-${active}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [active, id]);

  const current = options.indexOf(value);
  const choose = (index: number) => {
    setActive(null);
    const code = options[index];
    if (code !== undefined && code !== value) {
      onLanguage(code);
    }
  };

  /** The next language whose name begins with the letter, after the one the keyboard is on. */
  const startingWith = (letter: string) => {
    const from = active ?? current;
    for (let step = 1; step <= options.length; step += 1) {
      const index = (from + step) % options.length;
      const name = languageName(options[index] as string);
      if (name.toLocaleLowerCase().startsWith(letter.toLocaleLowerCase())) {
        return index;
      }
    }
    return null;
  };

  /** Where a key takes the keyboard; undefined for a key the control leaves alone. */
  const move = ({ key, altKey }: KeyboardEvent): number | null | undefined => {
    const last = options.length - 1;
    if (key === 'Home') {
      return 0;
    }
    if (key === 'End') {
      return last;
    }
    if (active === null) {
      return ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(key) ? current : undefined;
    }
    switch (key) {
      case 'Escape':
        return null;
      case 'ArrowDown':
        return Math.min(active + 1, last);
      case 'ArrowUp':
        if (!altKey) {
          return Math.max(active - 1, 0);
        }
        choose(active);
        return null;
      case 'Enter':
      case ' ':
        choose(active);
        return null;
      default:
        return undefined;
    }
  };

  const press = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey) {
      return;
    }
    if (event.key === 'Tab') {
      if (active !== null) {
        choose(active);
      }
      return;
    }
    const printable = event.key.length === 1 && event.key !== ' ' && !event.altKey;
    const next = printable ? (startingWith(event.key) ?? undefined) : move(event);
    if (next !== undefined) {
      event.preventDefault();
      setActive(next);
    }
  };

  return (
    <div className="language">
      <span id={`${id}-label`}>{t('language.label')}</span>
      <div className="choice">
        <button
          type="button"
          role="combobox"
          aria-labelledby={`${id}-label`}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-activedescendant={open ? optionId(active) : undefined}
          onClick={(event) => {
            // Not every browser gives the focus to a button that is clicked.
            event.currentTarget.focus();
            setActive(open ? null : current);
          }}
          onKeyDown={press}
          // Space would press the button again as it is let go.
          onKeyUp={(event) => event.preventDefault()}
          onBlur={() => setActive(null)}
        >
          <Mark code={value} />
          <span lang={value}>{languageName(value)}</span>
        </button>
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-labelledby={`${id}-label`}
          hidden={!open}
          // The focus stays on the control, wherever on the list the pointer is pressed.
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((code, index) => (
            <li
              key={code}
              id={optionId(index)}
              role="option"
              lang={code}
              aria-selected={code === value}
              data-active={index === active}
              onClick={() => choose(index)}
            >
              <Mark code={code} />
              {languageName(code)}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
