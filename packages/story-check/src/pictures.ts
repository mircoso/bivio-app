/**
 * The measures of a picture, from the bytes of its file. Only what a map needs: its proportions.
 */
import type { PictureSize } from '@bivio/engine/check';

/** A measure in user units or pixels: anything relative says nothing of the proportions. */
const length = (value: string | undefined) => {
  const match = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(?:px)?\s*$/.exec(value ?? '');
  return match ? Number(match[1]) : Number.NaN;
};

const sized = (width: number, height: number): PictureSize | null =>
  width > 0 && height > 0 ? { width, height } : null;

/** The `viewBox` of the root element, or its `width` and `height`. */
function svgSize(source: string): PictureSize | null {
  const root = /<svg\b([^>]*)>/.exec(source.replace(/<!--[\s\S]*?-->/g, ''))?.[1];
  if (root === undefined) {
    return null;
  }
  const attribute = (name: string) =>
    new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
      .exec(root)
      ?.slice(1)
      .find((value) => value !== undefined);
  const viewBox = attribute('viewBox');
  if (viewBox !== undefined) {
    const [, , width = Number.NaN, height = Number.NaN] = viewBox
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    return sized(width, height);
  }
  return sized(length(attribute('width')), length(attribute('height')));
}

function pngSize(data: Buffer): PictureSize | null {
  return data.length >= 24 && data.toString('latin1', 12, 16) === 'IHDR'
    ? sized(data.readUInt32BE(16), data.readUInt32BE(20))
    : null;
}

/** The first frame header among the segments of the file. */
function jpegSize(data: Buffer): PictureSize | null {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) {
    return null;
  }
  let at = 2;
  while (at + 9 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1] as number;
    // Start of frame, of any coding; the other markers of that range are tables.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return sized(data.readUInt16BE(at + 7), data.readUInt16BE(at + 5));
    }
    // A marker may be padded with more 0xff bytes.
    at += marker === 0xff ? 1 : 2 + data.readUInt16BE(at + 2);
  }
  return null;
}

function webpSize(data: Buffer): PictureSize | null {
  if (data.length < 25 || data.toString('latin1', 8, 12) !== 'WEBP') {
    return null;
  }
  const kind = data.toString('latin1', 12, 16);
  // The shortest header is that of a lossless picture.
  if (kind !== 'VP8L' && data.length < 30) {
    return null;
  }
  switch (kind) {
    case 'VP8 ':
      return sized(data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff);
    case 'VP8L': {
      const bits = data.readUInt32LE(21);
      return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    case 'VP8X':
      return sized(data.readUIntLE(24, 3) + 1, data.readUIntLE(27, 3) + 1);
    default:
      return null;
  }
}

/** Null when the measures cannot be told. */
export function pictureSize(file: string, data: Buffer): PictureSize | null {
  switch (file.slice(file.lastIndexOf('.') + 1)) {
    case 'svg':
      return svgSize(data.toString('utf8'));
    case 'png':
      return pngSize(data);
    case 'jpg':
    case 'jpeg':
      return jpegSize(data);
    case 'webp':
      return webpSize(data);
    default:
      return null;
  }
}
