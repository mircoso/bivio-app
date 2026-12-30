import { describe, expect, it } from 'vitest';
import { migrateDocument, type Migration } from './migrate';

const rename: Migration = (document) => ({ ...document, hero: document.name });
const count: Migration = (document) => ({ ...document, note: `${String(document.hero)}!` });

const migrate = (document: unknown, migrations: Record<number, Migration>) =>
  migrateDocument(document, { versionKey: 'v', currentVersion: 3, migrations });

describe('migrateDocument', () => {
  it('upgrades an older document one version at a time', () => {
    expect(migrate({ v: 1, name: 'Ada' }, { 1: rename, 2: count })).toEqual({
      v: 3,
      name: 'Ada',
      hero: 'Ada',
      note: 'Ada!',
    });
  });

  it('leaves a current document as it is', () => {
    expect(migrate({ v: 3, name: 'Ada' }, { 1: rename })).toEqual({ v: 3, name: 'Ada' });
  });

  it('reports a step that fails on a malformed document as an invalid save', () => {
    const failing: Migration = (document) => ({ ...(document.hero as { name: string }).name.trim });

    expect(() => migrate({ v: 2 }, { 2: failing })).toThrowError(
      expect.objectContaining({ name: 'SaveError', code: 'invalid-save' }),
    );
  });

  it.each([
    ['a step is missing', { v: 1 }, 'unsupported-save-version'],
    ['the version is newer', { v: 4 }, 'newer-save-version'],
    ['there is no version', { name: 'Ada' }, 'invalid-save'],
    ['the version is not a number', { v: '3' }, 'invalid-save'],
    ['it is not an object', [3], 'invalid-save'],
    ['it is nothing', null, 'invalid-save'],
  ])('rejects a document when %s', (_label, document, code) => {
    expect(() => migrate(document, { 1: rename })).toThrowError(
      expect.objectContaining({ name: 'SaveError', code }),
    );
  });
});
