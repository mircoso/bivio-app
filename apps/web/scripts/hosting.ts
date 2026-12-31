/**
 * The configuration of the hosting (`wrangler.jsonc`) for a local run over another build: the same
 * in everything but the folder of files, so that tests run what is published.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';

export interface Hosting {
  name: string;
  compatibility_date: string;
  main: string;
  assets: {
    directory: string;
    binding: string;
    run_worker_first: string[];
    not_found_handling: '404-page';
  };
  d1_databases: {
    binding: string;
    database_name: string;
    database_id: string;
    migrations_dir: string;
  }[];
  observability: { enabled: boolean };
  vars?: Record<string, string>;
}

/** `app` is the folder of the web app; every path of the result is absolute. */
export function hostingOf(app: string, files?: string): Hosting {
  const path = resolve(app, 'wrangler.jsonc');
  const { config } = ts.parseConfigFileTextToJson(path, readFileSync(path, 'utf8')) as {
    config: Hosting & { $schema?: string };
  };
  delete config.$schema;
  return {
    ...config,
    main: resolve(app, config.main),
    assets: { ...config.assets, directory: resolve(app, files ?? config.assets.directory) },
    d1_databases: config.d1_databases.map((database) => ({
      ...database,
      migrations_dir: resolve(app, database.migrations_dir),
    })),
  };
}
