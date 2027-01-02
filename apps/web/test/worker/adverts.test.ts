// @vitest-environment node
/** The switch of the adverts: what the server says of it, and the command that turns it. */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readArguments } from '../../scripts/adverts';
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

describe('the command, on a local database', () => {
  const script = fileURLToPath(new URL('../../scripts/adverts.ts', import.meta.url));
  let state: string;
  const adverts = (...args: string[]) =>
    promisify(execFile)(process.execPath, [script, ...args, '--persist-to', state]).then(
      ({ stdout }) => stdout,
      ({ stderr }: { stderr: string }) => stderr,
    );

  beforeAll(async () => {
    state = await mkdtemp(join(tmpdir(), 'bivio-adverts-'));
  });
  afterAll(() => rm(state, { recursive: true, force: true, maxRetries: 5 }));

  it('says what is missing, then turns it and says how it is', async () => {
    expect(await adverts('status')).toContain('d1 migrations apply bivio --local');
    await d1(['migrations', 'apply'], { remote: false, state });
    expect(await adverts('status')).toMatch(/^Local database\.\nThe adverts are on, since \d{4}-/);
    expect(await adverts('off')).toContain('The adverts are off, since ');
    expect(await adverts('off')).toContain('The adverts are off, since ');
    expect(await adverts('status')).toContain('The adverts are off, since ');
    expect(await adverts('on')).toContain('The adverts are on, since ');
  }, 120_000);
});
