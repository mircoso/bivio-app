/**
 * What search engines are told. The app draws itself in the browser, so the build writes what they
 * need as static files: a head for the home page, one page for each published book and language,
 * the privacy page (`privacy.ts`), `sitemap.xml` and `robots.txt`.
 *
 * The page of a book is the app's own `index.html` with another head, beside it: every relative
 * address keeps working. Opened, it is the app at that book.
 */
import type { Plugin } from 'vite';
import type { BookCard } from '../src/books/library.ts';
import { bookPageTitle } from '../src/books/page-title.ts';
import { privacyPath } from '../src/support/privacyPath.ts';
import { bookReader, makeLibrary } from './library.ts';
import { privacyEntries, privacyHtml, type PrivacyOptions, type PrivacyTexts } from './privacy.ts';

export interface SeoBook {
  id: string;
  baseLanguage: string;
  languages: readonly string[];
  /** The title and the blurb, by language. */
  texts: Readonly<Record<string, { title: string; description?: string }>>;
  /** The address of the cover, from the folder of the app. */
  cover?: string;
  minAge?: number;
  published?: string;
}

export interface BookPage {
  book: SeoBook;
  language: string;
  /** The file of the build. */
  file: string;
  /** Its public address from the root of the site: the hosting serves it without `.html`. */
  path: string;
}

const NAME = 'Bivio';
/** The picture of a page with none of its own: social networks take no vector pictures. */
const ICON = 'icons/icon-512.png';
const HOME = {
  title: `${NAME} — libri gioco digitali da leggere nel browser`,
  description:
    'Libri gioco digitali da leggere gratis nel browser, anche senza rete: scegli tu come va avanti la storia. Per bambini, ragazzi e adulti.',
};
const EN = {
  locale: 'en_GB',
  needs: 'Reading the book needs JavaScript.',
  all: 'All the books',
};
const WORDS: Record<string, typeof EN> = {
  it: {
    locale: 'it_IT',
    needs: 'Per leggere il libro serve JavaScript.',
    all: 'Tutti i libri',
  },
  en: EN,
};
const words = (language: string) => WORDS[language.split('-')[0] as string] ?? EN;
/** The privacy page is in the languages of the interface: a book in another one gets the English. */
const privacyLink = (language: string) => {
  const own = language.split('-')[0] as string;
  return `      <p><a href="./${privacyPath(own in WORDS ? own : 'en')}">Privacy</a></p>`;
};
/** Search engines show no more of a description. */
const LONGEST = 300;

const escaped = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

function shortened(text: string): string {
  const plain = text.replace(/\s+/g, ' ').trim();
  if (plain.length <= LONGEST) {
    return plain;
  }
  const cut = plain.slice(0, LONGEST);
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

const address = (host: string, path = '') => `https://${host}/${path}`;

export function seoBooks(cards: readonly BookCard[]): SeoBook[] {
  return cards.map((card) => {
    const minAge = card.audience?.minAge;
    return {
      id: card.id,
      baseLanguage: card.baseLanguage,
      languages: card.languages,
      texts: Object.fromEntries(
        card.languages.map((language) => {
          const texts = card.texts[language] as Record<string, string>;
          const description = card.descriptionKey && texts[card.descriptionKey];
          return [
            language,
            { title: texts[card.titleKey] as string, ...(description && { description }) },
          ];
        }),
      ),
      ...(card.coverAddress !== undefined && { cover: card.coverAddress }),
      ...(minAge !== undefined && { minAge }),
      ...(card.published !== undefined && { published: card.published }),
    };
  });
}

/** Every language a book names has its texts. */
const textsOf = (book: SeoBook, language: string) =>
  book.texts[language] as SeoBook['texts'][string];

/** The page of a book in a language; in its own language it bears the name of the book alone. */
const pathOf = (book: SeoBook, language: string) =>
  `libro-${book.id}${language === book.baseLanguage ? '' : `-${language}`}`;

const languagesOf = (book: SeoBook) => [
  book.baseLanguage,
  ...book.languages.filter((language) => language !== book.baseLanguage),
];

export function bookPages(books: readonly SeoBook[]): BookPage[] {
  const pages = books.flatMap((book) =>
    languagesOf(book).map((language) => {
      const path = pathOf(book, language);
      return { book, language, path, file: `${path}.html` };
    }),
  );
  const twice = pages.find((page, at) => pages.findIndex(({ path }) => path === page.path) !== at);
  if (twice) {
    throw new Error(`Two books would have the page "${twice.path}": change the id of one`);
  }
  return pages;
}

/** The languages a page is in, for a book in more than one; the last is for every other reader. */
const alternates = (host: string, book: SeoBook) =>
  book.languages.length < 2
    ? []
    : [
        ...languagesOf(book).map((language) => [language, address(host, pathOf(book, language))]),
        ['x-default', address(host, pathOf(book, book.baseLanguage))],
      ];

interface Head {
  language: string;
  title: string;
  description: string;
  /** Absent where there is no official address: nothing absolute can be said. */
  links?: { url: string; image: string; alternates: string[][] };
  more?: string;
  /** What is read without JavaScript. */
  body: string;
  /** The language the app starts in, where the reader has chosen none. */
  appLanguage?: string;
}

function swapped(html: string, from: string, to: string): string {
  if (!html.includes(from)) {
    throw new Error(`The built index.html has no "${from}" to write the head of the pages over`);
  }
  // A function, so that a `$` in a blurb stays a `$`.
  return html.replace(from, () => to);
}

function write(template: string, head: Head): string {
  const { language, title, description, links } = head;
  const meta = (key: 'name' | 'property', name: string, content: string) =>
    `<meta ${key}="${name}" content="${escaped(content)}">`;
  const tags = [
    `<title>${escaped(title)}</title>`,
    meta('name', 'description', description),
    ...(links
      ? [
          `<link rel="canonical" href="${links.url}">`,
          ...links.alternates.map(
            ([of, url]) => `<link rel="alternate" hreflang="${of}" href="${url}">`,
          ),
          meta('property', 'og:type', 'website'),
          meta('property', 'og:site_name', NAME),
          meta('property', 'og:locale', words(language).locale),
          meta('property', 'og:title', title),
          meta('property', 'og:description', description),
          meta('property', 'og:url', links.url),
          meta('property', 'og:image', links.image),
          meta('name', 'twitter:card', 'summary'),
        ]
      : []),
    ...(head.more ? [head.more] : []),
  ];
  const appLanguage = head.appLanguage ? ` data-page-lang="${head.appLanguage}"` : '';
  let html = swapped(template, '<html lang="en">', `<html lang="${language}"${appLanguage}>`);
  html = swapped(html, `<title>${NAME}</title>`, tags.join('\n    '));
  return swapped(
    html,
    '<div id="root"></div>',
    // Apart from `#root`, which `index.html` looks at to tell whether the app is there.
    `<div id="root"></div>\n    <noscript>\n${head.body}\n    </noscript>`,
  );
}

export function homeHtml(
  template: string,
  host: string | undefined,
  books: readonly SeoBook[],
): string {
  const links = bookPages(books).map(
    ({ book, language, path }) =>
      `        <li lang="${language}"><a href="./${path}">${escaped(textsOf(book, language).title)}</a></li>`,
  );
  return write(template, {
    language: 'it',
    ...HOME,
    ...(host && {
      links: { url: address(host), image: address(host, ICON), alternates: [] },
    }),
    body: [
      `      <h1>${NAME}</h1>`,
      `      <p>${escaped(HOME.description)}</p>`,
      '      <ul>',
      ...links,
      '      </ul>',
      privacyLink('it'),
    ].join('\n'),
  });
}

export function bookHtml(template: string, host: string | undefined, page: BookPage): string {
  const { book, language, path } = page;
  const { title, description } = textsOf(book, language);
  const { needs, all } = words(language);
  // An SVG is not shown by those who show a link.
  const raster = book.cover && !book.cover.endsWith('.svg') ? book.cover : undefined;
  const data = host && {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: title,
    ...(description && { description }),
    inLanguage: language,
    url: address(host, path),
    image: address(host, book.cover ?? ICON),
    bookFormat: 'https://schema.org/EBook',
    isAccessibleForFree: true,
    ...(book.minAge !== undefined && { typicalAgeRange: `${book.minAge}-` }),
    ...(book.published && { datePublished: book.published }),
  };
  const head = write(template, {
    language,
    appLanguage: language,
    title: bookPageTitle(title, language),
    description: shortened(description ?? bookPageTitle(title, language)),
    ...(host && {
      links: {
        url: address(host, path),
        image: address(host, raster ?? ICON),
        alternates: alternates(host, book),
      },
      // Nothing in it can close the element it is in.
      more: `<script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>`,
    }),
    body: [
      `      <h1>${escaped(title)}</h1>`,
      ...(book.cover ? [`      <img src="./${book.cover}" alt="" width="240">`] : []),
      ...(description ? [`      <p>${escaped(description)}</p>`] : []),
      `      <p>${needs}</p>`,
      `      <p><a href="./">${all}</a></p>`,
      privacyLink(language),
    ].join('\n'),
  });
  // The app takes the book from after the `#`: the path, which is what is indexed, stays.
  const open = `if (!location.hash) history.replaceState(history.state, '', location.pathname + location.search + '#/book/${encodeURIComponent(book.id).replaceAll("'", '%27')}');`;
  return swapped(head, '</head>', `  <script>\n      ${open}\n    </script>\n  </head>`);
}

export function sitemap(
  host: string,
  books: readonly SeoBook[],
  others: readonly { path: string; alternates: string[][] }[] = [],
): string {
  const url = (path: string, links: string[][] = []) =>
    [
      '  <url>',
      `    <loc>${address(host, path)}</loc>`,
      ...links.map(
        ([language, href]) =>
          `    <xhtml:link rel="alternate" hreflang="${language}" href="${href}"/>`,
      ),
      '  </url>',
    ].join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    url(''),
    ...bookPages(books).map(({ book, path }) => url(path, alternates(host, book))),
    ...others.map((page) => url(page.path, page.alternates)),
    '</urlset>',
    '',
  ].join('\n');
}

export function robots(host: string | undefined): string {
  return [
    'User-agent: *',
    // What is for the server: submissions, the books that wait and the moderation page.
    ...['/api/', '/new-books/', '/moderazione', '/moderation'].map((path) => `Disallow: ${path}`),
    ...(host ? ['', `Sitemap: ${address(host, 'sitemap.xml')}`] : []),
    '',
  ].join('\n');
}

/**
 * `folders` hold the published books, and those alone: drafts and books that wait are never told of.
 * `host` is the official one; without it the pages name no address.
 */
export function seoPlugin(
  folders: readonly string[],
  host: string | undefined,
  privacy?: { texts: PrivacyTexts } & Pick<PrivacyOptions, 'withGoogle' | 'withOpinions'>,
): Plugin {
  return {
    name: 'bivio-seo',
    apply: 'build',
    generateBundle: {
      // After the page has its scripts and styles, and before the service worker lists the files.
      order: 'post',
      async handler(_options, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset') {
          throw new Error('The build has no index.html to write the pages of the books from');
        }
        const template = String(index.source);
        const books = seoBooks(makeLibrary(folders, await bookReader()).data.books);
        const emit = (fileName: string, source: string) =>
          this.emitFile({ type: 'asset', fileName, source });
        index.source = homeHtml(template, host, books);
        for (const page of bookPages(books)) {
          emit(page.file, bookHtml(template, host, page));
        }
        const languages = Object.keys(privacy?.texts ?? {});
        if (privacy) {
          // The page looks like the app: it takes the style sheets of the app.
          const styles = template.match(/<link rel="stylesheet"[^>]*>/g)?.join('\n    ');
          if (!styles) {
            throw new Error('The built index.html has no style sheet for the privacy page');
          }
          for (const language of languages) {
            emit(
              `${privacyPath(language)}.html`,
              privacyHtml(privacy.texts, language, { ...privacy, host, styles }),
            );
          }
        }
        emit('robots.txt', robots(host));
        if (host) {
          emit('sitemap.xml', sitemap(host, books, privacyEntries(host, languages)));
        }
      },
    },
  };
}
