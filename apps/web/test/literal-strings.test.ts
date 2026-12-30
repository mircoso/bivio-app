// @vitest-environment node
// Every text a reader sees comes from a language file: the lint refuses one written in a component.
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const eslint = new ESLint({ cwd: repositoryRoot });

async function refused(body: string): Promise<boolean> {
  const code = `declare const t: (key: string) => string;\nexport function Probe() {\n  return ${body};\n}\n`;
  const [result] = await eslint.lintText(code, { filePath: 'apps/web/src/ui/Probe.tsx' });
  return (result?.messages ?? []).some((message) => message.ruleId === 'i18next/no-literal-string');
}

// The first run loads ESLint and its configuration, which can take longer than the default timeout.
describe('texts written in components', { timeout: 60_000 }, () => {
  it.each([
    ['text between tags', '<p>Ready to go</p>'],
    ['a text in braces', "<p>{'Ready to go'}</p>"],
    ['an accessible name', '<nav aria-label="Choices" />'],
    ['a placeholder', '<input placeholder="Your name" />'],
    ['a title', '<p title="More">{t(\'key\')}</p>'],
    ['the alternative of an image', '<img src="a.png" alt="A lantern" />'],
  ])('are refused: %s', async (_label, body) => {
    expect(await refused(body)).toBe(true);
  });

  it.each([
    ['a translated text', "<p>{t('some.key')}</p>"],
    ['names for the machine', '<p className="notice" role="alert" id="x" lang="it" />'],
    ['a button type', '<button type="button">{t(\'key\')}</button>'],
  ])('leaves alone %s', async (_label, body) => {
    expect(await refused(body)).toBe(false);
  });
});
