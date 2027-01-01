/** A book from the content of its file. */
import { readAbout } from '@bivio/engine';
import { readBook, type Book } from './catalogue';
import type { BookPackage } from './library';
import { withoutNeeds } from './needs';
import { withPlan } from './plan';

/** Throws when the content is not the file of the book asked for. */
export function bookFromPackage(content: unknown, id: string): Book {
  const { story, about, plan, locales, pictures } = content as BookPackage;
  const images = Object.fromEntries(
    Object.entries(pictures).map(([src, address]) => [`/stories/${id}/${src}`, address]),
  );
  const whole = { ...(withPlan(withoutNeeds(story), plan) as object), ...readAbout(about) };
  const book = readBook(id, whole, new Map(Object.entries(locales)), images);
  if (book.id !== id) {
    throw new Error(`The file of "${id}" holds the book "${book.id}"`);
  }
  return book;
}
