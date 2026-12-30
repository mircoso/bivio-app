/**
 * The colours a story gives a mood, on the whole page while the mood lasts. Both schemes are set:
 * the style sheet takes the one the reader's device asks for.
 */
import type { Theme } from '@bivio/engine';
import { useLayoutEffect } from 'react';

export function useMoodTheme(mood: string | undefined, theme: Theme | undefined): void {
  useLayoutEffect(() => {
    if (mood === undefined || !theme) {
      return;
    }
    const root = document.documentElement;
    const properties = (['light', 'dark'] as const).flatMap((scheme) =>
      Object.entries(theme[scheme]).map(([token, value]) => [`--${scheme}-${token}`, value]),
    );
    properties.forEach(([property = '', value = '']) => root.style.setProperty(property, value));
    root.dataset.moodTheme = mood;
    if (theme.type === 'sans') {
      root.dataset.type = theme.type;
    }
    return () => {
      properties.forEach(([property = '']) => root.style.removeProperty(property));
      delete root.dataset.moodTheme;
      delete root.dataset.type;
    };
  }, [mood, theme]);
}
