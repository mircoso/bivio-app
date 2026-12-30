/** The measures of a picture, read from the file itself. */
import { describe, expect, it } from 'vitest';
import { pictureSize } from './pictures';

const text = (content: string) => Buffer.from(content, 'utf8');

/** Big-endian and little-endian numbers, and words, one after the other. */
const bytes = (...parts: (string | number[])[]) =>
  Buffer.concat(parts.map((part) => (typeof part === 'string' ? text(part) : Buffer.from(part))));

const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [...be16(n >>> 16), ...be16(n & 0xffff)];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le24 = (n: number) => [...le16(n & 0xffff), (n >> 16) & 255];

describe('the measures of a picture', () => {
  it.each([
    ['a viewBox', '<svg viewBox="0 0 1200 900"></svg>'],
    ['a viewBox with commas', "<svg viewBox='0,0,1200,900'/>"],
    ['a viewBox over a width', '<svg width="10" height="10" viewBox="5 5 1200 900"/>'],
    ['width and height', '<svg width="1200" height="900px"/>'],
    [
      'a declaration and a comment before',
      '<?xml version="1.0"?>\n<!-- <svg viewBox="0 0 1 1"> -->\n<svg\n  viewBox="0 0 1200 900">',
    ],
  ])('is read from an SVG by %s', (_label, content) => {
    expect(pictureSize('images/a.svg', text(content))).toEqual({ width: 1200, height: 900 });
  });

  it.each([
    ['no measures', '<svg></svg>'],
    ['measures in another unit', '<svg width="100%" height="100%"/>'],
    ['an empty viewBox', '<svg viewBox="0 0 0 900"/>'],
    ['no picture', 'hello'],
  ])('is unknown for an SVG with %s', (_label, content) => {
    expect(pictureSize('images/a.svg', text(content))).toBeNull();
  });

  it('is read from a PNG', () => {
    const png = bytes(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      be32(13),
      'IHDR',
      be32(1200),
      be32(900),
    );

    expect(pictureSize('images/a.png', png)).toEqual({ width: 1200, height: 900 });
  });

  it('is read from a JPEG, past what comes before its frame', () => {
    const jpeg = bytes(
      [0xff, 0xd8],
      [0xff, 0xe0, ...be16(6), 1, 2, 3, 4],
      [0xff, 0xc2, ...be16(11), 8, ...be16(900), ...be16(1200), 1, 1, 0x11, 0],
    );

    expect(pictureSize('images/a.jpg', jpeg)).toEqual({ width: 1200, height: 900 });
    expect(pictureSize('images/a.jpeg', jpeg)).toEqual({ width: 1200, height: 900 });
  });

  const webp = (kind: string, data: number[]) =>
    bytes('RIFF', [0, 0, 0, 0], 'WEBP', kind, [data.length, 0, 0, 0], data);

  it.each([
    ['lossy', webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(1200), ...le16(900)])],
    [
      'lossless',
      webp('VP8L', [0x2f, ...le16((1199 & 0x3fff) | ((899 & 3) << 14)), ...le16(899 >> 2), 0, 0]),
    ],
    ['extended', webp('VP8X', [0, 0, 0, 0, ...le24(1199), ...le24(899)])],
  ])('is read from a %s WebP', (_label, content) => {
    expect(pictureSize('images/a.webp', content)).toEqual({ width: 1200, height: 900 });
  });

  it.each(['png', 'jpg', 'webp'])('is unknown for a %s cut short or of another kind', (kind) => {
    expect(pictureSize(`images/a.${kind}`, text('not a picture'))).toBeNull();
    expect(pictureSize(`images/a.${kind}`, Buffer.alloc(0))).toBeNull();
  });
});
