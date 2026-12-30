/** The sample book with a cover and two scenes, as a build would find it. */
import { english, italian, modules, story } from './book';

const picture = (file: string, altKey: string) => ({ src: `images/${file}`, altKey });

export const illustrated = {
  ...story,
  cover: picture('cover.svg', 'alt.cover'),
  sections: {
    ...story.sections,
    hall: { ...story.sections.hall, image: picture('hall.svg', 'alt.hall') },
    dog: { ...story.sections.dog, image: picture('dog.svg', 'alt.dog') },
  },
};

const alts = {
  it: {
    'alt.cover': 'Una copertina verde',
    'alt.hall': 'Un atrio buio',
    'alt.dog': 'Un cane che ringhia',
  },
  en: { 'alt.cover': 'A green cover', 'alt.hall': 'A dark hall', 'alt.dog': 'A growling dog' },
};

/** The address the build gives each file says nothing about what it shows. */
export function illustratedModules() {
  const found = modules('sample', illustrated, {
    it: { ...italian, ...alts.it },
    en: { ...english, ...alts.en },
  });
  const address = (name: string) => `../../../stories/sample/images/${name}`;
  return {
    ...found,
    images: {
      [address('cover.svg')]: '/assets/img/c0ver.svg',
      [address('hall.svg')]: '/assets/img/ha11.svg',
      [address('dog.svg')]: '/assets/img/d0g.svg',
    },
  };
}
