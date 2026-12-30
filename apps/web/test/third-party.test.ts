// @vitest-environment node
// What the app carries of others' work is listed, with a licence that goes with the AGPL.
import { describe, expect, it } from 'vitest';
import { packageFolder, problems, type Notice } from '../build/notices';

const notice = (name: string, license = 'MIT', version = '1.0.0'): Notice => ({
  name,
  version,
  license,
  source: `https://example.org/${name}`,
  text: 'Permission is hereby granted.',
});

describe('checking the notices', () => {
  it('accepts what is listed with a compatible licence', () => {
    const all = [notice('a'), notice('b', 'ISC'), notice('@fontsource/a-font', 'OFL-1.1')];

    expect(problems(all, all)).toEqual([]);
  });

  it('reports what is shipped and not listed, or listed and no longer shipped', () => {
    expect(problems([notice('a'), notice('b')], [notice('a'), notice('c')])).toEqual([
      'b 1.0.0 is shipped but not listed',
      'c 1.0.0 is listed but not shipped',
    ]);
    expect(problems([notice('a', 'MIT', '2.0.0')], [notice('a')])).toEqual([
      'a 2.0.0 is shipped but not listed',
      'a 1.0.0 is listed but not shipped',
    ]);
  });

  it('reports a licence that does not go with the AGPL', () => {
    const shipped = [notice('a', 'GPL-2.0-only'), notice('b', 'OFL-1.1'), notice('c', '')];

    expect(problems(shipped, shipped)).toEqual([
      'a 1.0.0 has a licence that is not allowed: GPL-2.0-only',
      'b 1.0.0 has a licence that is not allowed: OFL-1.1',
      'c 1.0.0 has a licence that is not allowed: none',
    ]);
  });

  it('knows the folder of the package a file comes from', () => {
    expect(packageFolder('C:\\w\\node_modules\\react\\cjs\\react.js')).toBe(
      'C:/w/node_modules/react',
    );
    expect(packageFolder('/w/node_modules/a/node_modules/@s/b/i.js')).toBe(
      '/w/node_modules/a/node_modules/@s/b',
    );
    expect(packageFolder('/w/packages/engine/src/index.ts')).toBeNull();
  });
});
