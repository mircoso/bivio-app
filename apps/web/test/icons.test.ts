// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { renderIcons, type Icon } from '../build/icons';

const icons = renderIcons();
const named = (file: string) => icons.find((icon) => icon.fileName === file) as Icon;

/** The width and height written in the header of a PNG file. */
const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

/** The colour of a pixel, as red, green, blue and opacity. */
const pixel = (icon: Icon, x: number, y: number) =>
  [...icon.pixels.subarray(4 * (y * icon.size + x), 4 * (y * icon.size + x) + 4)].join();

describe('the icons of the installed app', () => {
  it('are drawn in the sizes asked for', () => {
    expect(icons.map((icon) => [icon.fileName, ...size(icon.png)])).toEqual([
      ['icons/icon-192.png', 192, 192],
      ['icons/icon-512.png', 512, 512],
      ['icons/maskable-192.png', 192, 192],
      ['icons/maskable-512.png', 512, 512],
      ['icons/apple-touch-icon.png', 180, 180],
    ]);
    icons.forEach(({ png }) => expect(png.subarray(1, 4).toString()).toBe('PNG'));
  });

  it.each(['icons/maskable-192.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'])(
    'fill the whole square and keep the drawing where no mask cuts it: %s',
    (file) => {
      const icon = named(file);
      const background = pixel(icon, 0, 0);
      expect(background.endsWith(',255')).toBe(true);

      let drawn = 0;
      let outside = 0;
      for (let y = 0; y < icon.size; y += 1) {
        for (let x = 0; x < icon.size; x += 1) {
          if (pixel(icon, x, y) !== background) {
            drawn += 1;
            // A mask keeps at least the circle with a diameter of four fifths of the side.
            const distance = Math.hypot(x + 0.5 - icon.size / 2, y + 0.5 - icon.size / 2);
            outside += distance > 0.4 * icon.size ? 1 : 0;
          }
        }
      }
      expect(drawn).toBeGreaterThan(0);
      expect(outside).toBe(0);
    },
  );
});
