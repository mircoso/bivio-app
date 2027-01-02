// @vitest-environment node
/** What search engines are told: the head of each page, the sitemap and `robots.txt`. */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  bookHtml,
  bookPages,
  homeHtml,
  robots,
  seoPlugin,
  sitemap,
  type BookPage,
  type SeoBook,
} from '../build/seo';

const HOST = 'books.example';
const TEMPLATE =
  '<!doctype html>\n<html lang="en">\n<head>\n<title>Bivio</title>\n</head>\n<body>\n<div id="root"></div>\n</body>\n</html>\n';

const one: SeoBook = {
  id: 'one',
  baseLanguage: 'it',
  languages: ['it'],
  texts: { it: { title: 'Il "primo" <libro>', description: 'Una storia & basta.' } },
  cover: 'assets/covers/abc.webp',
  minAge: 6,
  published: '2026-01-02',
};
const two: SeoBook = {
  id: 'two',
  baseLanguage: 'it',
  languages: ['en', 'it'],
  texts: {
    it: { title: 'La serra', description: 'Una notte.' },
    en: { title: 'The glasshouse', description: 'One night.' },
  },
  cover: 'assets/covers/def.svg',
};
const books = [one, two];
const first = (of: SeoBook[]) => bookPages(of)[0] as BookPage;
const page = (file: string) => {
  const found = bookPages(books).find((candidate) => candidate.file === file);
  return bookHtml(TEMPLATE, HOST, found as BookPage);
};
const jsonLd = (html: string) =>
  JSON.parse(
    /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1] as string,
  ) as Record<string, unknown>;

describe('the pages of the books', () => {
  it('are one for each book and language, beside the home page', () => {
    expect(bookPages(books).map(({ file, path }) => [file, path])).toEqual([
      ['libro-one.html', 'libro-one'],
      ['libro-two.html', 'libro-two'],
      ['libro-two-en.html', 'libro-two-en'],
    ]);
  });

  it('cannot have the same name twice', () => {
    expect(() => bookPages([{ ...one, id: 'two-en' }, two])).toThrow(/libro-two-en/);
  });

  it('say what the book says of itself, escaped', () => {
    const html = page('libro-one.html');

    expect(html).toContain('<html lang="it" data-page-lang="it">');
    expect(html).toContain(
      '<title>Il &quot;primo&quot; &lt;libro&gt; — libro gioco | Bivio</title>',
    );
    expect(html).toContain('<meta name="description" content="Una storia &amp; basta.">');
    expect(html).toContain('<link rel="canonical" href="https://books.example/libro-one">');
    expect(html).toContain(
      '<meta property="og:image" content="https://books.example/assets/covers/abc.webp">',
    );
    expect(html).toContain('<meta name="twitter:card" content="summary">');
    expect(html).not.toContain('hreflang');
    expect(jsonLd(html)).toMatchObject({
      '@type': 'Book',
      name: 'Il "primo" <libro>',
      inLanguage: 'it',
      url: 'https://books.example/libro-one',
      typicalAgeRange: '6-',
      datePublished: '2026-01-02',
    });
    expect(html).not.toContain('"<libro>"');
  });

  it('open the book in the app, and can be read without it', () => {
    const html = page('libro-one.html');

    expect(html).toContain("'#/book/one'");
    expect(html).toMatch(/<div id="root"><\/div>\s*<noscript>[\s\S]*<h1>Il/);
  });

  it('lead without JavaScript to the privacy page of their language', () => {
    expect(page('libro-one.html')).toContain('<a href="./privacy">');
    expect(page('libro-two-en.html')).toContain('<a href="./privacy-en">');
  });

  it('name each other where the book has two languages, and show an icon for a vector cover', () => {
    const html = page('libro-two-en.html');

    expect(html).toContain('<title>The glasshouse — gamebook | Bivio</title>');
    expect(html).toContain('<link rel="canonical" href="https://books.example/libro-two-en">');
    for (const [language, path] of [
      ['it', 'libro-two'],
      ['en', 'libro-two-en'],
      ['x-default', 'libro-two'],
    ]) {
      expect(html).toContain(
        `<link rel="alternate" hreflang="${language}" href="https://books.example/${path}">`,
      );
    }
    expect(html).toContain('content="https://books.example/icons/icon-512.png"');
  });

  it('keep a long description short in the head', () => {
    const long = { ...one, texts: { it: { title: 'T', description: 'parola '.repeat(100) } } };

    const html = bookHtml(TEMPLATE, HOST, first([long]));

    const description = /<meta name="description" content="([^"]*)">/.exec(html)?.[1] as string;
    expect(description.length).toBeLessThanOrEqual(300);
    expect(description).toMatch(/parola…$/);
  });
});

describe('the home page', () => {
  it('has its title, description, canonical and links to every book', () => {
    const html = homeHtml(TEMPLATE, HOST, books);

    expect(html).toContain('<html lang="it">');
    expect(html).toContain('<title>Bivio — libri gioco digitali da leggere nel browser</title>');
    expect(html).toMatch(/<meta name="description" content="[^"]{50,200}">/);
    expect(html).toContain('<link rel="canonical" href="https://books.example/">');
    expect(html).toContain('<meta property="og:url" content="https://books.example/">');
    expect(html).toContain('href="./libro-one"');
    expect(html).toContain('href="./libro-two-en"');
  });

  it('names no address where there is no official one', () => {
    const html = homeHtml(TEMPLATE, undefined, books);

    expect(html).toContain('<meta name="description"');
    expect(html).not.toMatch(/canonical|og:|https:/);
  });

  it('fails loudly over a page it does not know', () => {
    expect(() => homeHtml('<html></html>', HOST, books)).toThrow(/index\.html/);
  });
});

describe('the sitemap and robots.txt', () => {
  it('list the home page and the books, with their languages', () => {
    const xml = sitemap(HOST, books);

    expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(([, url]) => url)).toEqual([
      'https://books.example/',
      'https://books.example/libro-one',
      'https://books.example/libro-two',
      'https://books.example/libro-two-en',
    ]);
    expect(xml).toContain(
      '<xhtml:link rel="alternate" hreflang="en" href="https://books.example/libro-two-en"/>',
    );
    expect(xml).not.toMatch(/new-books|moderazione|\/api/);
  });

  it('keep crawlers out of what is not for them, and point to the sitemap', () => {
    const text = robots(HOST);

    for (const path of ['/api/', '/new-books/', '/moderazione', '/moderation']) {
      expect(text).toContain(`Disallow: ${path}\n`);
    }
    expect(text).toContain('Sitemap: https://books.example/sitemap.xml\n');
    expect(robots(undefined)).not.toContain('Sitemap');
  });
});

describe('the build', () => {
  const emitted = async (folders: string[]) => {
    const files = new Map<string, string>();
    const index = { type: 'asset', source: TEMPLATE };
    const { handler } = seoPlugin(folders, HOST).generateBundle as unknown as {
      handler: (this: object, options: object, bundle: object) => Promise<void>;
    };
    await handler.call(
      {
        emitFile: (file: { fileName: string; source: string }) =>
          files.set(file.fileName, file.source),
      },
      {},
      { 'index.html': index },
    );
    return { files, home: index.source };
  };

  it('writes a page for each language of each published book', async () => {
    const stories = fileURLToPath(new URL('../../../stories', import.meta.url));

    const { files, home } = await emitted([stories]);

    expect(files.get('libro-glasshouse-night.html')).toContain('hreflang="en"');
    expect(files.has('libro-glasshouse-night-en.html')).toBe(true);
    expect(files.get('sitemap.xml')).toContain('/libro-glasshouse-night');
    expect(files.get('robots.txt')).toContain('Sitemap:');
    expect(home).toContain('./libro-glasshouse-night');
  }, 60_000);

  it('has only the home page where there is no book', async () => {
    const { files } = await emitted([]);

    expect([...files.keys()].sort()).toEqual(['robots.txt', 'sitemap.xml']);
  });
});
