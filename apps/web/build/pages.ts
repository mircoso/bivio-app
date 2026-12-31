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

/** Named in `src/main.tsx` and in `index.html` too. */
export const UPDATING = 'updating.html';

/**
 * Where the app goes while a new version is brought in, when the browser holds it back: see
 * `src/pwa/updates.ts`. It stands alone, as whatever it asked for could hold the version back again.
 * After the `#` come how many times it has been tried, and the rest of the address to go back to: it
 * always does, to the older version at worst. What it adds to the address says that it has been here,
 * and `index.html` takes it off: a page that could not be read would otherwise come here for ever.
 */
export const renderUpdating = () => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <meta name="color-scheme" content="light dark">
    <link rel="icon" href="data:,">
    <title>bivio</title>
    <style>
      body { margin: 0; padding: 1.25rem; font: 1.125rem/1.5 sans-serif;
        background: ${PAGE_COLOURS.light}; }
      @media (prefers-color-scheme: dark) { body { background: ${PAGE_COLOURS.dark}; } }
    </style>
  </head>
  <body>
    <h1><a href="./">bivio</a></h1>
    <script>
      (async () => {
        const [, tried, rest] = /^#(\\d)((?:[?#].*)?)$/.exec(location.hash) || [, '0', ''];
        const [, search, place] = /^([^#]*)(.*)$/.exec(rest);
        const back = './' + (search ? search + '&' : '?') + 'updated' + place;
        document.querySelector('a').href = back;
        try {
          const registration = await navigator.serviceWorker.getRegistration();
          const wait = async () => {
            const end = Date.now() + 2000;
            while (registration.waiting && Date.now() < end) {
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
          };
          await wait();
          if (registration.waiting && tried < 2) {
            history.replaceState(null, '', '#' + (Number(tried) + 1) + rest);
            location.reload();
            // Still here when the worker was stopped with the request in its hands.
            await wait();
          }
        } catch {
          // With no worker there is nothing to wait for.
        }
        location.replace(back);
      })();
    </script>
  </body>
</html>
`;

export function updatingPage(): Plugin {
  return {
    name: 'bivio-updating',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: UPDATING, source: renderUpdating() });
    },
  };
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
