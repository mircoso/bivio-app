/** The invented town of the end-to-end tests, for the tests of the geographic map. */
import { loadCatalogue, type WholeCatalogue } from '../books/catalogue';

const inStories = (modules: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(modules).map(([path, content]) => [
      path.replace('../../e2e/books/', '/stories/'),
      content,
    ]),
  );

export function townCatalogue(): WholeCatalogue {
  return loadCatalogue(
    inStories(
      import.meta.glob('../../e2e/books/town-walk/story.json', { eager: true, import: 'default' }),
    ),
    inStories(
      import.meta.glob('../../e2e/books/town-walk/locales/*.json', {
        eager: true,
        import: 'default',
      }),
    ),
    { '/stories/town-walk/images/town.svg': 'assets/img/town.svg' },
  );
}
