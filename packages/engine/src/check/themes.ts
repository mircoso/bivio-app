/** The themes of the moods must leave every text readable. */
import { contrast, MIN_CONTRAST, TEXT_PAIRS } from '../colour';
import type { Story } from '../schema';
import { finding, type CheckFinding } from './findings';

export function themeFindings(story: Story): CheckFinding[] {
  return Object.entries(story.themes).flatMap(([mood, theme]) =>
    (['light', 'dark'] as const).flatMap((scheme) =>
      TEXT_PAIRS.flatMap(([text, ground]) => {
        const ratio = contrast(theme[scheme][text], theme[scheme][ground]);
        return ratio < MIN_CONTRAST
          ? [
              finding('low-contrast', `themes.${mood}.${scheme}`, {
                pair: `${text} on ${ground}`,
                // Rounded down, so that a ratio just short never reads as enough.
                ratio: (Math.floor(ratio * 100) / 100).toFixed(2),
              }),
            ]
          : [];
      }),
    ),
  );
}
