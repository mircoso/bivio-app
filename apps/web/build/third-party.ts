/**
 * Builds the app and lists what of others' work ends up in it: the modules of the bundle, those of
 * the service worker and the fonts. `npm run notices` writes the list into the repository;
 * `--out <file>` writes it elsewhere and leaves the repository alone; `--keep <folder>` leaves the
 * build there, so that whoever checks what is published needs no second one.
 */
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin } from 'vite';
import { packageFolder, problems, renderNotices, type Notice } from './notices.ts';

const app = fileURLToPath(new URL('..', import.meta.url));
const repository = resolve(app, '../..');

/** Where an installed package is, for what names it without saying. */
function installed(name: string): string {
  const folder = [app, repository]
    .map((from) => join(from, 'node_modules', name))
    .find((candidate) => existsSync(join(candidate, 'package.json')));
  if (!folder) {
    throw new Error(`The package ${name} is in the build and not installed`);
  }
  return folder;
}

/** Collects the folders of the packages that have something in the bundle. */
function recorder(folders: Set<string>): Plugin {
  const add = (module: string) => {
    // Code that the tools add by themselves has a name and no file.
    const [, tool] = /^\0(vite|rolldown)\//.exec(module) ?? [];
    const folder = tool ? installed(tool) : packageFolder(resolve(app, module));
    if (folder) {
      folders.add(resolve(folder));
    }
  };
  return {
    name: 'bivio-third-party',
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type === 'asset') {
          output.originalFileNames.forEach(add);
        } else {
          Object.entries(output.modules)
            .filter(([, module]) => module.renderedLength > 0)
            .forEach(([id]) => add(id));
        }
      }
    },
  };
}

/** The packages the service worker is made of, as its source maps name them. */
async function ofTheWorker(output: string): Promise<string[]> {
  const maps = (await readdir(output)).filter((file) => file.endsWith('.js.map'));
  const names = new Set<string>();
  for (const map of maps) {
    const { sources } = JSON.parse(await readFile(join(output, map), 'utf8')) as {
      sources: string[];
    };
    for (const source of sources) {
      const [, name] = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(source) ?? [];
      if (name) {
        names.add(name);
      }
    }
  }
  if (names.size === 0) {
    throw new Error('The source maps of the service worker name no package');
  }
  return [...names].map(installed);
}

const clean = (text: string) =>
  text
    .replaceAll('\r\n', '\n')
    .replace(/[ \t]+$/gm, '')
    .trim();

async function licenseText(folder: string): Promise<string> {
  const file = (await readdir(folder)).find((name) =>
    /^(licen[cs]e|copying|ofl)(\.|$)/i.test(name),
  );
  if (!file) {
    return '';
  }
  const text = await readFile(join(folder, file), 'utf8');
  // Vite adds the licences of what its own programs carry, none of which reaches the app.
  return clean(text.split(/^# Licenses of bundled dependencies$/m)[0] ?? '');
}

async function noticeOf(folder: string): Promise<Notice> {
  const manifest = JSON.parse(await readFile(join(folder, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    license?: string;
    homepage?: string;
    repository?: string | { url?: string };
  };
  const { name, version, license = '', homepage, repository: kept } = manifest;
  const address = typeof kept === 'string' ? kept : kept?.url;
  const source = address
    ? address
        .replace(/^git\+/, '')
        .replace(/^(git|ssh):\/\/(git@)?/, 'https://')
        .replace(/^github:/, '')
        .replace(/^(?!https?:)/, 'https://github.com/')
        .replace(/\.git$/, '')
    : (homepage ?? `https://www.npmjs.com/package/${name}`);
  return { name, version, license, source, text: await licenseText(folder) };
}

function argument(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
}

async function collect(): Promise<Notice[]> {
  const keep = argument('--keep');
  const output = keep ?? (await mkdtemp(join(tmpdir(), 'bivio-notices-')));
  const folders = new Set<string>();
  // What the reader gets: a production build, with the source maps of the worker to read.
  process.env.NODE_ENV = 'production';
  process.env.BIVIO_NOTICES = '1';
  try {
    await build({
      root: app,
      configFile: join(app, 'vite.config.ts'),
      logLevel: 'error',
      build: { outDir: output, emptyOutDir: true },
      plugins: [recorder(folders)],
    });
    for (const folder of await ofTheWorker(output)) {
      folders.add(resolve(folder));
    }
    const notices = await Promise.all([...folders].map(noticeOf));
    return notices.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  } finally {
    if (!keep) {
      await rm(output, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}

const written = (notices: Notice[]) => `${JSON.stringify(notices, null, 2)}\n`;

const notices = await collect();
const out = argument('--out');
if (out !== undefined) {
  await writeFile(out, written(notices));
} else {
  await writeFile(join(app, 'src/about/third-party.json'), written(notices));
  await writeFile(join(repository, 'THIRD-PARTY-NOTICES.md'), renderNotices(notices));
  const refused = problems(notices, notices);
  if (refused.length > 0) {
    console.error(refused.join('\n'));
    process.exitCode = 1;
  }
}
