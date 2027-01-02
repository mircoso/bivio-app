// @vitest-environment node
/** What the build does for the adverts: the policy of the pages, and what it refuses. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AD_POLICY, adPolicyPlugin, checkedUnit, withAdPolicy } from '../build/ads';

const committed = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
const LINE = `  Content-Security-Policy: ${AD_POLICY}`;

describe('the policy of a build with adverts of Google', () => {
  it('is not in what is committed, nor is any other', () => {
    expect(committed).not.toMatch(/content-security-policy/i);
  });

  it('is given to the pages that are the app, and changes nothing else', () => {
    const lines = withAdPolicy(committed).split('\n');
    const pages = lines.flatMap((line, at) =>
      line === LINE ? [lines.slice(0, at).findLast((one) => /^\S/.test(one))] : [],
    );
    expect(pages).toEqual(['/', '/index.html', '/libro-*']);
    expect(lines.filter((line) => line !== LINE && line !== '/libro-*').join('\n')).toBe(committed);
  });

  it('lets in scripts, pictures and frames over https, and refuses the rest', () => {
    const rules = Object.fromEntries(
      AD_POLICY.split('; ').map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1)]),
    );
    for (const name of ['script-src', 'style-src', 'img-src', 'connect-src', 'frame-src']) {
      expect(rules[name], name).toContain('https:');
    }
    expect(rules).toMatchObject({
      'default-src': ["'none'"],
      'object-src': ["'none'"],
      'base-uri': ["'none'"],
      'worker-src': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'self'"],
    });
    expect(AD_POLICY).not.toMatch(/http:|\*/);
  });

  it('is not written over a file it does not know', () => {
    expect(() => withAdPolicy('/other\n  Cache-Control: no-cache\n')).toThrow('"/"');
  });
});

describe('the page that carries the policy', () => {
  type Html = { filename: string; path: string };
  const tags = (policy: string, filename = 'C:/app/index.html') => {
    const { transformIndexHtml } = adPolicyPlugin('', policy);
    return (transformIndexHtml as (html: string, context: Html) => unknown)('', {
      filename,
      path: '/index.html',
    });
  };

  // Or the worker that keeps the page would keep the old policy with it.
  it('is another one when the policy is, and the same when it is the same', () => {
    expect(tags(AD_POLICY)).toEqual(tags(AD_POLICY));
    expect(tags(AD_POLICY)).not.toEqual(tags(`${AD_POLICY}; media-src https:`));
    expect(tags(AD_POLICY)).toEqual([
      {
        tag: 'meta',
        attrs: { name: 'bivio-policy', content: expect.stringMatching(/^[\w-]{12}$/) },
        injectTo: 'head',
      },
    ]);
  });

  it('is the app alone', () => {
    expect(tags(AD_POLICY, 'C:/app/moderation.html')).toEqual([]);
  });
});

describe('the number of the advert unit', () => {
  it('stops the build when it is wrong', async () => {
    const { default: configuration } = await import('../vite.config');
    const { ADS } = await import('../src/support/ads');
    const { slot } = ADS.adsense;
    ADS.provider = 'adsense';
    ADS.adsense.slot = '12 34';
    try {
      const build = () =>
        (configuration as (of: object) => unknown)({ mode: 'production', command: 'build' });
      expect(build).toThrow('AD_SLOT');
    } finally {
      ADS.adsense.slot = slot;
    }
  });

  it('is digits alone', () => {
    expect(checkedUnit('6271261119')).toBe('6271261119');
    for (const wrong of ['ca-pub-5549664777890806', ' 6271261119', '12 34', 'on']) {
      expect(() => checkedUnit(wrong), wrong).toThrow('AD_SLOT');
    }
  });
});
