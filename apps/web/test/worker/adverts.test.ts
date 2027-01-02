// @vitest-environment node
/** The switch of the adverts: what the server says of it, and the command that turns it. */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readArguments, report } from '../../scripts/adverts';
import { d1 } from '../../scripts/moderate';
import type { Env } from '../../worker/env';
import { createWorker } from '../../worker/index';
import { turnSql } from '../../worker/adverts';
import { memoryDatabase } from './database';

describe('what the server says', () => {
  let database: ReturnType<typeof memoryDatabase>;
  let env: Env;
  const ask = (init?: RequestInit, path = '/api/adverts') =>
    createWorker().fetch(new Request(`https://bivio.test${path}`, init), env);

  beforeEach(() => {
    database = memoryDatabase();
    env = {
      DB: database.DB,
      ASSETS: { fetch: async () => new Response('no page', { status: 404 }) },
    };
  });

  it('is that they are on, once the tables are there, and is not to be kept', async () => {
    const response = await ask();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.json()).toEqual({ adverts: 'on' });
  });

  it('follows the switch at the next request', async () => {
    database.sqlite.exec(turnSql('off'));
    expect(await (await ask()).json()).toEqual({ adverts: 'off' });
    database.sqlite.exec(turnSql('on'));
    expect(await (await ask()).json()).toEqual({ adverts: 'on' });
  });

  it('is never that they are on when it does not know', async () => {
    database.sqlite.exec('DELETE FROM adverts');
    expect(await (await ask()).json()).toEqual({ adverts: 'off' });

    database.sqlite.exec('DROP TABLE adverts');
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await ask();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'failed' });
    expect(said).toHaveBeenCalled();
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('cannot be changed by a %s', async (method) => {
    const response = await ask({
      method,
      headers: { 'content-type': 'application/json', origin: 'https://bivio.test' },
      ...(method !== 'DELETE' && { body: JSON.stringify({ adverts: 'off' }) }),
    });
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
    expect(await (await ask()).json()).toEqual({ adverts: 'on' });
  });

  it('has no other address', async () => {
    for (const path of ['/api/adverts/', '/api/adverts/off', '/api/moderation/adverts']) {
      expect((await ask(undefined, path)).status).toBe(404);
    }
  });
});

describe('what is asked of the command', () => {
  it('is for the local database, unless the remote one is named', () => {
    expect(readArguments(['status'])).toEqual({ command: 'status', remote: false });
    expect(readArguments(['off', '--local'])).toEqual({ command: 'off', remote: false });
    expect(readArguments(['off', '--remote'])).toEqual({ command: 'off', remote: true });
    expect(readArguments(['on', '--persist-to', 'a-folder'])).toEqual({
      command: 'on',
      remote: false,
      state: 'a-folder',
    });
  });

  it.each([
    [[]],
    [['toggle']],
    [['off', 'now']],
    [['off', '--remot']],
    [['off', '--persist-to']],
    [['off', '--remote', '--local']],
    [['off', '--remote', '--persist-to', 'a-folder']],
  ])('is nothing when it cannot be understood: %j', (args) => {
    expect(readArguments(args)).toBeNull();
  });
});

describe('what the command answers', () => {
  const row = { state: 'off', changed_at: '2027-01-02T10:20:30.000Z' } as const;
  const LOCAL = /^LOCAL TEST DATABASE/;

  it.each(['off', 'on'] as const)(
    'to a local %s is that the live site is as it was, and how to turn that one',
    (command) => {
      const said = report({ command, remote: false }, { ...row, state: command });
      expect(said).toMatch(LOCAL);
      expect(said).toContain('the live site has NOT changed');
      expect(said).toContain(`npm run ads:${command} -- --remote`);
      // Nothing in it, read alone and in a hurry, is taken for the site.
      expect(said).not.toContain('The adverts are');
    },
  );

  it('to a local status is that it is not of the live site', () => {
    for (const found of [row, undefined]) {
      const said = report({ command: 'status', remote: false }, found);
      expect(said).toMatch(LOCAL);
      expect(said).toContain('NOT the live site');
      expect(said).toContain('npm run ads:status -- --remote');
      expect(said).not.toContain('The adverts are');
    }
  });

  it.each(['status', 'off', 'on'] as const)('to a remote %s is of the live site', (command) => {
    const said = report({ command, remote: true }, row);
    expect(said).toMatch(/^LIVE SITE/);
    expect(said).toContain('The adverts are off, since 2027-01-02 10:20 UTC.');
    expect(said).not.toMatch(/local/i);
    expect(report({ command, remote: true }, undefined)).toMatch(
      /^LIVE SITE.*\nThe adverts are off/,
    );
  });
});

describe('the command, on a local database', () => {
  const script = fileURLToPath(new URL('../../scripts/adverts.ts', import.meta.url));
  let state: string;
  const run = (args: string[], env = {}) =>
    promisify(execFile)(process.execPath, [script, ...args, '--persist-to', state], {
      env: { ...process.env, npm_config_remote: '', ...env },
    });
  const adverts = (...args: string[]) =>
    run(args).then(
      ({ stdout }) => stdout,
      ({ stderr }: { stderr: string }) => stderr,
    );

  beforeAll(async () => {
    state = await mkdtemp(join(tmpdir(), 'bivio-adverts-'));
  });
  afterAll(() => rm(state, { recursive: true, force: true, maxRetries: 5 }));

  it('says what is missing, then turns it and says how it is', async () => {
    const missing = await adverts('status');
    expect(missing).toMatch(/^LOCAL TEST DATABASE/);
    expect(missing).toContain('d1 migrations apply bivio --local');
    await d1(['migrations', 'apply'], { remote: false, state });
    expect(await adverts('status')).toMatch(
      /^LOCAL TEST DATABASE.*\n.*adverts are on, since \d{4}-/,
    );
    expect(await adverts('off')).toContain('adverts are off, since ');
    expect(await adverts('off')).toContain('adverts are off, since ');
    expect(await adverts('status')).toContain('adverts are off, since ');
    expect(await adverts('on')).toContain('adverts are on, since ');

    // As from `npm run ads:off --remote`, without the two dashes between.
    const held = await run(['off'], { npm_config_remote: 'true' }).catch((error: unknown) => error);
    expect(held).toMatchObject({ code: 2, stdout: '' });
    const { stderr } = held as { stderr: string };
    expect(stderr).toMatch(/^NOTHING HAS BEEN DONE/);
    expect(stderr).toContain('npm run ads:off -- --remote');
    expect(await adverts('status')).toContain('adverts are on, since ');
  }, 120_000);
});
