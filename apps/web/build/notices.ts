/** What the app carries of others' work: the list of it, and whether it may be carried. */

export interface Notice {
  name: string;
  version: string;
  /** As the package declares it, an SPDX identifier. */
  license: string;
  source: string;
  /** The text of the licence, with its copyright lines. */
  text: string;
}

/** The licences of code that may be distributed as part of a work under the AGPL-3.0. */
const ALLOWED = new Set(['0BSD', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MIT']);

/** The licence of fonts: they travel beside the program, as data, and only they may have it. */
const FONT_LICENSE = 'OFL-1.1';
const isFont = (name: string) => /^@fontsource(-variable)?\//.test(name);

const mayShip = ({ name, license }: Notice) =>
  ALLOWED.has(license) || (license === FONT_LICENSE && isFont(name));

const label = ({ name, version }: Notice) => `${name} ${version}`;

/** What is wrong with a list, given what the build really carries; nothing when all is well. */
export function problems(shipped: readonly Notice[], listed: readonly Notice[]): string[] {
  const inList = new Set(listed.map(label));
  const inBuild = new Set(shipped.map(label));
  return [
    ...shipped
      .filter((one) => !inList.has(label(one)))
      .map((one) => `${label(one)} is shipped but not listed`),
    ...listed
      .filter((one) => !inBuild.has(label(one)))
      .map((one) => `${label(one)} is listed but not shipped`),
    ...shipped
      .filter((one) => !mayShip(one))
      .map((one) => `${label(one)} has a licence that is not allowed: ${one.license || 'none'}`),
  ];
}

/** The folder of the package a module belongs to; null for a module of this repository. */
export function packageFolder(module: string): string | null {
  const [, folder] =
    /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(module.replaceAll('\\', '/')) ?? [];
  return folder ?? null;
}

export function renderNotices(notices: readonly Notice[]): string {
  const rows = notices.map(
    ({ name, version, license, source }) => `| ${name} | ${version} | ${license} | ${source} |`,
  );
  const texts = notices.map(
    (one) => `## ${label(one)}\n\nLicense: ${one.license}\n\n~~~text\n${one.text}\n~~~\n`,
  );
  return `# Third-party notices

The production build of Bivio carries the libraries and fonts listed here. They keep their own
licenses, which allow them to be distributed with a program under the AGPL-3.0; the fonts, under the
SIL Open Font License, travel beside the program as data.

This file is written by \`npm run notices\` from what the build contains: do not edit it by hand.

| Name | Version | License | Source |
| --- | --- | --- | --- |
${rows.join('\n')}

${texts.join('\n')}`;
}
