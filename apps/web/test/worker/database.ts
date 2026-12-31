/**
 * The database of the opinions, in memory, made by the migrations and spoken to as D1 is: the
 * queries are run for real.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Database, Statement } from '../../worker/env';

const migrations = new URL('../../migrations/', import.meta.url);

type Value = string | number | null;

export function memoryDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync(migrations).sort()) {
    sqlite.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  // As a round trip to D1 does, each statement lets other requests go on first: what is counted in
  // one statement and written in another can then be overtaken, as it can in production.
  const later = <Result>(run: () => Result) =>
    new Promise<void>((resolve) => setImmediate(resolve)).then(run);
  const statement = (sql: string, values: Value[]): Statement => ({
    bind: (...bound) => statement(sql, bound as Value[]),
    all: <Row>() => later(() => ({ results: sqlite.prepare(sql).all(...values) as Row[] })),
    first: <Row>() => later(() => (sqlite.prepare(sql).get(...values) as Row | undefined) ?? null),
    run: () =>
      later(() => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } })),
  });
  const DB: Database = { prepare: (sql) => statement(sql, []) };
  return { sqlite, DB };
}
