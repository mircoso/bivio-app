/**
 * The privacy page, one file for each language of the interface, read with no script by people and
 * search engines alike. What it says is the texts of the app (`src/locales` and, once the adverts of
 * Google are on, `src/support/ads.<language>.json`): there is no second copy of them to fall behind.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ADULT } from '../src/books/audience.ts';
import { GOOGLE_SETTINGS, HOW_GOOGLE_USES_DATA } from '../src/support/adLinks.ts';
import { CONTACT_EMAIL, SOURCE_URL } from '../src/support/links.ts';
import { PRIVACY_LANGUAGE, privacyPath } from '../src/support/privacyPath.ts';
import { readInterfaceTexts } from './manifest.ts';

const GARANTE = 'https://www.garanteprivacy.it';
/** What the services of the official site say of privacy. */
const GOATCOUNTER_PRIVACY = 'https://www.goatcounter.com/help/privacy';
const CLOUDFLARE_PRIVACY = 'https://www.cloudflare.com/privacypolicy/';
const KOFI_PRIVACY = 'https://more.ko-fi.com/privacy';
const PAYPAL_PRIVACY = 'https://www.paypal.com/it/legalhub/paypal/privacy-full';
/** PayPal's own statement for Italy, asked for in another language. */
const paypalPrivacy = (language: string) =>
  language === PRIVACY_LANGUAGE ? PAYPAL_PRIVACY : `${PAYPAL_PRIVACY}?locale.x=en_IT`;

type Texts = Record<string, string>;

export type PrivacyTexts = Record<
  string,
  {
    ui: Record<'about' | 'visits' | 'opinions' | 'privacy', Texts>;
    ads: { privacy: Texts };
  }
>;

export interface PrivacyOptions {
  /** The official host; without it the page names no address. */
  host: string | undefined;
  /** The tags of the style sheets of the app, as the build wrote them in its page. */
  styles: string;
  /** Whether this build has the adverts of Google. */
  withGoogle: boolean;
  /** Whether this build lets the readers write their opinions. */
  withOpinions: boolean;
}

export function readPrivacyTexts(locales: string, support: string): PrivacyTexts {
  return Object.fromEntries(
    Object.entries(readInterfaceTexts(locales)).map(([language, ui]) => {
      const file = join(support, `ads.${language}.json`);
      const ads = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as unknown) : {};
      return [language, { ui, ads } as unknown as PrivacyTexts[string]];
    }),
  );
}

const escaped = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** The first language first. */
const ordered = (languages: readonly string[]) =>
  [...languages].sort(
    (one, other) =>
      Number(other === PRIVACY_LANGUAGE) - Number(one === PRIVACY_LANGUAGE) ||
      one.localeCompare(other),
  );

const alternates = (host: string, languages: readonly string[]) => [
  ...ordered(languages).map((language) => [language, `https://${host}/${privacyPath(language)}`]),
  ['x-default', `https://${host}/${privacyPath(PRIVACY_LANGUAGE)}`],
];

/** What the sitemap says of the page. */
export const privacyEntries = (host: string, languages: readonly string[]) =>
  ordered(languages).map((language) => ({
    path: privacyPath(language),
    alternates: alternates(host, languages),
  }));

const nameOf = (language: string) => {
  const name = new Intl.DisplayNames([language], { type: 'language' }).of(language) ?? language;
  return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
};

/** A link to another site opens apart and learns nothing of this page. */
const outside = (href: string, text: string) =>
  `<a href="${href}" target="_blank" rel="noopener noreferrer">${escaped(text)}</a>`;

const paragraph = (text: string) => `<p>${escaped(text)}</p>`;
const heading = (text: string) => `<h2>${escaped(text)}</h2>`;

export function privacyHtml(
  texts: PrivacyTexts,
  language: string,
  { host, styles, withGoogle, withOpinions }: PrivacyOptions,
): string {
  const { ui, ads } = texts[language] as PrivacyTexts[string];
  const { about, visits, opinions, privacy } = ui;
  const filled = (text: string, values: Texts) =>
    text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name] as string);
  const languages = Object.keys(texts);
  const title = `${privacy.title} | Bivio`;
  const head = [
    '<meta charset="UTF-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${escaped(title)}</title>`,
    `<meta name="description" content="${escaped(privacy.description as string)}">`,
    ...(host
      ? [
          `<link rel="canonical" href="https://${host}/${privacyPath(language)}">`,
          ...alternates(host, languages).map(
            ([of, url]) => `<link rel="alternate" hreflang="${of}" href="${url}">`,
          ),
        ]
      : []),
    '<link rel="icon" type="image/png" href="./icons/icon-192.png">',
    styles,
  ];
  const others = ordered(languages)
    .filter((other) => other !== language)
    .map(
      (other) =>
        `<a href="./${privacyPath(other)}" lang="${other}" hreflang="${other}">${escaped(nameOf(other))}</a>`,
    );
  const advertising = ads.privacy;
  /** The text of a key of the page. */
  const own = (key: string) => paragraph(privacy[key] as string);
  const titled = (key: string) => heading(privacy[key] as string);
  const mail = `<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>`;
  /** What is said only where the readers can write their opinions, which the server keeps. */
  const ofOpinions = (...parts: string[]) => (withOpinions ? parts : []);
  /** What is said only once the adverts of Google are on. */
  const ofAdverts = (...parts: string[]) => (withGoogle ? parts : []);
  const advert = (key: string, values: Texts = {}) => filled(advertising[key] as string, values);
  const item = (href: string, text: string) => `<li>${outside(href, text)}</li>`;
  const body = [
    `<h1>${escaped(privacy.title as string)}</h1>`,
    own('scope'),
    own('updated'),

    titled('whoTitle'),
    `<p>${escaped(privacy.who as string)} ${mail}</p>`,

    titled('deviceTitle'),
    own('device'),
    own('deviceKept'),

    heading(visits.title as string),
    paragraph(visits.what as string),
    own('signal'),
    paragraph(
      filled(privacy.exclude as string, {
        about: about.title as string,
        exclude: visits.exclude as string,
      }),
    ),
    own('countBasis'),

    // The server that limits the requests is the one of the opinions.
    ...ofOpinions(titled('limitTitle'), own('limit'), own('moderation'), own('limitBasis')),

    ...ofOpinions(
      heading(opinions.title as string),
      paragraph(opinions.adults as string),
      own('form'),
      paragraph(opinions.notice as string),
      own('opinionsBasis'),
      own('retention'),
      `<p>${escaped(opinions.removal as string)} ${mail} ${escaped(opinions.removalPublic as string)} ${outside(`${SOURCE_URL}/issues`, opinions.takeDown as string)}</p>`,
    ),

    titled('donateTitle'),
    own('donate'),

    ...ofAdverts(
      heading(advert('title')),
      paragraph(advert('where', { review: advertising.review as string })),
      paragraph(advert('what')),
      paragraph(advert('signal')),
      paragraph(advert('consent')),
      paragraph(
        advert('choice', {
          review: advertising.review as string,
          about: about.title as string,
        }),
      ),
      paragraph(advert('basis')),
      '<ul>',
      item(HOW_GOOGLE_USES_DATA, advert('google')),
      item(GOOGLE_SETTINGS, advert('settings')),
      '</ul>',
    ),

    titled('othersTitle'),
    own('host'),
    ...ofAdverts(paragraph(advert('processor'))),
    '<ul>',
    item(CLOUDFLARE_PRIVACY, privacy.cloudflare as string),
    item(GOATCOUNTER_PRIVACY, privacy.goatcounter as string),
    item(KOFI_PRIVACY, privacy.kofi as string),
    item(paypalPrivacy(language), privacy.paypal as string),
    '</ul>',
    own('abroad'),

    titled('childrenTitle'),
    own('children'),
    ...ofOpinions(own('childrenOpinions')),
    ...ofAdverts(paragraph(advert('children', { age: String(ADULT) }))),

    titled('rightsTitle'),
    own('rights'),
    ...ofOpinions(
      paragraph(filled(privacy.rightsOpinions as string, { opinions: opinions.title as string })),
    ),
    own('complaint'),
    `<p>${outside(GARANTE, privacy.garante as string)}</p>`,
    own('changes'),
  ];
  const lines = (parts: string[], indent: string) => parts.map((part) => indent + part).join('\n');
  return `<!doctype html>
<html lang="${language}">
  <head>
${lines(head, '    ')}
  </head>
  <body>
    <div class="screen about">
      <header class="bar">
        <a href="./">${escaped(privacy.back as string)}</a>
${lines(others, '        ')}
      </header>
      <main>
${lines(body, '        ')}
      </main>
    </div>
  </body>
</html>
`;
}
