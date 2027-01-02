// @vitest-environment node
/** The privacy page: a file of its own for each language, made from the texts of the app. */
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  privacyEntries,
  privacyHtml,
  readPrivacyTexts,
  type PrivacyOptions,
  type PrivacyTexts,
} from '../build/privacy';
import { seoPlugin } from '../build/seo';
import { ADULT } from '../src/books/audience';
import { privacyPath } from '../src/support/privacyPath';

const HOST = 'books.example';
const folder = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const texts = readPrivacyTexts(folder('../src/locales'), folder('../src/support'));
const STYLE = '<link rel="stylesheet" crossorigin href="./assets/index-abc.css">';
const options: PrivacyOptions = {
  host: HOST,
  styles: STYLE,
  withGoogle: false,
  withOpinions: true,
};
const page = (language: string, more: Partial<PrivacyOptions> = {}) =>
  privacyHtml(texts, language, { ...options, ...more });
const escaped = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const ofApp = (language: string, section: keyof PrivacyTexts[string]['ui'], key: string) =>
  texts[language]?.ui[section][key] as string;
const ofAds = (language: string, key: string) => texts[language]?.ads.privacy[key] as string;

describe('the address of the privacy page', () => {
  it('is bare in Italian and bears the language otherwise', () => {
    expect(privacyPath('it')).toBe('privacy');
    expect(privacyPath('en')).toBe('privacy-en');
  });
});

describe('the privacy page', () => {
  it.each(['it', 'en'])('says in %s what the app says, and needs no script', (language) => {
    const html = page(language);

    expect(html).toContain(`<html lang="${language}">`);
    for (const said of [
      ofApp(language, 'visits', 'title'),
      ofApp(language, 'visits', 'what'),
      ofApp(language, 'privacy', 'scope'),
      ofApp(language, 'privacy', 'updated'),
      ofApp(language, 'privacy', 'whoTitle'),
      ofApp(language, 'privacy', 'who'),
      ofApp(language, 'privacy', 'device'),
      ofApp(language, 'privacy', 'deviceKept'),
      ofApp(language, 'privacy', 'signal'),
      ofApp(language, 'privacy', 'countBasis'),
      ofApp(language, 'privacy', 'limitTitle'),
      ofApp(language, 'privacy', 'limit'),
      ofApp(language, 'privacy', 'moderation'),
      ofApp(language, 'privacy', 'limitBasis'),
      ofApp(language, 'privacy', 'form'),
      ofApp(language, 'privacy', 'opinionsBasis'),
      ofApp(language, 'privacy', 'retention'),
      ofApp(language, 'privacy', 'othersTitle'),
      ofApp(language, 'privacy', 'host'),
      ofApp(language, 'privacy', 'abroad'),
      ofApp(language, 'privacy', 'donateTitle'),
      ofApp(language, 'privacy', 'donate'),
      ofApp(language, 'privacy', 'childrenTitle'),
      ofApp(language, 'privacy', 'children'),
      ofApp(language, 'privacy', 'childrenOpinions'),
      ofApp(language, 'privacy', 'rightsTitle'),
      ofApp(language, 'privacy', 'rights'),
      ofApp(language, 'privacy', 'rightsOpinions').replace(
        '{{opinions}}',
        ofApp(language, 'opinions', 'title'),
      ),
      ofApp(language, 'privacy', 'complaint'),
      ofApp(language, 'privacy', 'changes'),
      ofApp(language, 'opinions', 'notice'),
      ofApp(language, 'opinions', 'adults'),
      ofApp(language, 'opinions', 'removal'),
      ofApp(language, 'opinions', 'takeDown'),
    ]) {
      expect(html).toContain(escaped(said));
    }
    expect(html).toContain(escaped(ofApp(language, 'visits', 'exclude')));
    expect(html).toContain(escaped(ofApp(language, 'opinions', 'title')));
    expect(html).toContain('href="mailto:mircoso@mircoso.com"');
    expect(html).toContain('href="./"');
    expect(html).toContain(STYLE);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('{{');
    expect(html.match(/<h1>/g)).toHaveLength(1);
  });

  it.each(['it', 'en'])('links in %s what the services it names say of privacy', (language) => {
    const html = page(language);

    for (const address of [
      'https://www.goatcounter.com/help/privacy',
      'https://www.cloudflare.com/privacypolicy/',
      'https://more.ko-fi.com/privacy',
      'https://www.paypal.com/it/legalhub/paypal/privacy-full',
      'https://www.garanteprivacy.it',
    ]) {
      expect(html).toContain(`href="${address}`);
    }
    expect(html).toContain('href="https://github.com/mircoso/bivio-app/issues"');
    expect(html).toContain(`<h2>${escaped(ofApp(language, 'privacy', 'whoTitle'))}</h2>`);
  });

  it.each(['it', 'en'])(
    'says in %s that donations go through Ko-fi, and who sees what',
    (language) => {
      const said = ofApp(language, 'privacy', 'donate');

      for (const name of [
        'Ko-fi',
        'PayPal',
        language === 'it' ? 'indirizzo email' : 'email address',
      ]) {
        expect(said).toContain(name);
      }
      expect(said).not.toContain('Stripe');
      expect(page(language)).toContain(escaped(said));
    },
  );

  // The words of the notice change only with the notice: never with the day of the build.
  it('says when it was last changed, in its own words', () => {
    expect(page('it')).toContain('Ultimo aggiornamento: 2 gennaio 2027.');
    expect(page('en')).toContain('Last updated: 2 January 2027.');
  });

  it.each(['it', 'en'])('asks nobody in %s for a donation', (language) => {
    expect(page(language)).not.toMatch(/caffè|coffee/i);
  });

  it('writes what the texts say as text, whatever signs are in it', () => {
    const odd = structuredClone(texts);
    (odd.it as PrivacyTexts[string]).ui.privacy.device = 'a <b> & "c"';

    const html = privacyHtml(odd, 'it', options);

    expect(html).toContain('<p>a &lt;b&gt; &amp; &quot;c&quot;</p>');
    expect(html).not.toContain('<b>');
  });

  it('names itself and the other language', () => {
    const html = page('en');

    expect(html).toContain(`<title>${ofApp('en', 'privacy', 'title')} | Bivio</title>`);
    expect(html).toContain(
      `<meta name="description" content="${escaped(ofApp('en', 'privacy', 'description'))}">`,
    );
    expect(html).toContain('<link rel="canonical" href="https://books.example/privacy-en">');
    for (const [language, path] of [
      ['it', 'privacy'],
      ['en', 'privacy-en'],
      ['x-default', 'privacy'],
    ]) {
      expect(html).toContain(
        `<link rel="alternate" hreflang="${language}" href="https://books.example/${path}">`,
      );
    }
    expect(html).toContain('<a href="./privacy" lang="it" hreflang="it">Italiano</a>');
  });

  it('names no address where there is no official one', () => {
    expect(page('it', { host: undefined })).not.toMatch(/canonical|hreflang="x-default"/);
  });

  it('leaves the opinions out of a copy that has none', () => {
    const html = page('it', { withOpinions: false });

    for (const key of [
      'limit',
      'moderation',
      'form',
      'retention',
      'childrenOpinions',
      'rightsOpinions',
    ]) {
      expect(html).not.toContain(escaped(ofApp('it', 'privacy', key)));
    }
    expect(html).not.toContain(escaped(ofApp('it', 'opinions', 'notice')));
    expect(html).not.toContain(escaped(ofApp('it', 'opinions', 'adults')));
  });

  it.each(['it', 'en'])('says nothing of adverts in %s while they are off', (language) => {
    const html = page(language);

    expect(html).not.toMatch(/google(?!counter)|adsense|pubblicit|advert/i);
    for (const key of ['where', 'basis', 'processor', 'children']) {
      expect(html, key).not.toContain(escaped(ofAds(language, key)));
    }
  });

  it.each(['it', 'en'])('says in %s what the app says of adverts once they are on', (language) => {
    const html = page(language, { withGoogle: true });

    const review = ofAds(language, 'review');
    expect(html).toContain(escaped(ofAds(language, 'where').replace('{{review}}', review)));
    // The page has no button: nothing in it may point to one of its own.
    expect(html).not.toMatch(/qui sotto|below/i);
    expect(html).not.toContain('<button');
    expect(html).not.toContain('{{');
    for (const key of [
      'title',
      'what',
      'signal',
      'consent',
      'basis',
      'processor',
      'google',
      'settings',
    ]) {
      expect(html, key).toContain(escaped(ofAds(language, key)));
    }
    // The age is that of the rule of the adverts, whatever it becomes.
    expect(html).toContain(escaped(ofAds(language, 'children').replace('{{age}}', String(ADULT))));
    // The button is in the app, which this page says.
    expect(html).toContain(escaped(ofAds(language, 'review')));
    expect(html).toContain('href="https://policies.google.com/technologies/partner-sites"');
    expect(html).toContain('href="https://myadcenter.google.com/"');
    // What the app says only to a browser that refuses is not for a page that cannot tell.
    expect(html).not.toContain(escaped(ofAds(language, 'refused')));
  });
});

describe('the sitemap entries of the privacy page', () => {
  it('are one for each language, each naming the others', () => {
    const entries = privacyEntries(HOST, Object.keys(texts));

    expect(entries.map(({ path }) => path)).toEqual(['privacy', 'privacy-en']);
    expect(entries[1]?.alternates).toContainEqual(['x-default', 'https://books.example/privacy']);
  });
});

describe('the build', () => {
  const emitted = async (host: string | undefined) => {
    const files = new Map<string, string>();
    const index = {
      type: 'asset',
      source: `<!doctype html>\n<html lang="en">\n<head>\n<title>Bivio</title>\n${STYLE}\n</head>\n<body>\n<div id="root"></div>\n</body>\n</html>\n`,
    };
    const { handler } = seoPlugin([], host, { texts, withGoogle: false, withOpinions: false })
      .generateBundle as unknown as {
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

  it('writes the pages, lists them in the sitemap and links them from the home page', async () => {
    const { files, home } = await emitted(HOST);

    expect(files.get('privacy.html')).toContain(STYLE);
    expect(files.get('privacy-en.html')).toContain('<html lang="en">');
    expect(files.get('sitemap.xml')).toContain('<loc>https://books.example/privacy</loc>');
    expect(files.get('sitemap.xml')).toContain('<loc>https://books.example/privacy-en</loc>');
    expect(home).toContain('<a href="./privacy">');
  });

  it('writes them for a copy with no address of its own too', async () => {
    const { files } = await emitted(undefined);

    expect(files.has('privacy.html')).toBe(true);
    expect(files.has('sitemap.xml')).toBe(false);
  });
});
