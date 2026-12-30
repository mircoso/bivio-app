/** What the page itself says about the installed app, in the head of \`index.html\`. */
import type { HtmlTagDescriptor, Plugin } from 'vite';
import { PAGE_COLOURS } from './colours.ts';

/** The name shown under the icon on iOS, which does not read it from the manifest. */
export function appHead(name: string): Plugin {
  const meta = (attributes: Record<string, string>): HtmlTagDescriptor => ({
    tag: 'meta',
    attrs: attributes,
    injectTo: 'head',
  });
  return {
    name: 'bivio-head',
    transformIndexHtml: () => [
      ...(['light', 'dark'] as const).map((scheme) =>
        meta({
          name: 'theme-color',
          media: `(prefers-color-scheme: ${scheme})`,
          content: PAGE_COLOURS[scheme],
        }),
      ),
      meta({ name: 'apple-mobile-web-app-title', content: name }),
      {
        tag: 'link',
        attrs: { rel: 'apple-touch-icon', href: './icons/apple-touch-icon.png' },
        injectTo: 'head',
      },
    ],
  };
}

interface NotFoundTexts {
  notFound: { message: string; home: string };
}

const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * The page a server shows for an address it has nothing at. It stands alone, and says it in every
 * language of the interface: without the app it cannot tell which the reader has.
 */
export function renderNotFound(texts: Readonly<Record<string, NotFoundTexts>>): string {
  const languages = Object.keys(texts).sort(
    (one, other) => Number(other === 'en') - Number(one === 'en') || one.localeCompare(other),
  );
  const paragraphs = languages.map((language) => {
    const { message, home } = (texts[language] as NotFoundTexts).notFound;
    return `    <p lang="${language}">${escaped(message)} <a href="/">${escaped(home)}</a></p>`;
  });
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <meta name="color-scheme" content="light dark">
    <title>404</title>
    <style>
      body { max-width: 34rem; margin: 0 auto; padding: 1.25rem; font: 1.125rem/1.5 sans-serif;
        background: ${PAGE_COLOURS.light}; }
      @media (prefers-color-scheme: dark) { body { background: ${PAGE_COLOURS.dark}; } }
    </style>
  </head>
  <body>
    <h1>404</h1>
${paragraphs.join('\n')}
  </body>
</html>
`;
}

export function notFoundPage(texts: Readonly<Record<string, NotFoundTexts>>): Plugin {
  return {
    name: 'bivio-not-found',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '404.html', source: renderNotFound(texts) });
    },
  };
}
