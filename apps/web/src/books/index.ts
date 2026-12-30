/** Every book under `stories/` when the app is built: adding a folder there adds a book. */
import { loadCatalogue } from './catalogue';

export const catalogue = loadCatalogue(
  import.meta.glob('../../../../stories/*/story.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../../stories/*/locales/*.json', { eager: true, import: 'default' }),
  // Addresses only: each picture is a file of its own, fetched when a page shows it.
  import.meta.glob('../../../../stories/*/images/*.{svg,png,jpg,jpeg,webp}', {
    eager: true,
    query: '?url',
    import: 'default',
  }),
);
