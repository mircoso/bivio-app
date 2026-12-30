/**
 * The icons of the installed app, drawn at build time from two vector files: the favicon, and the
 * same drawing filling the whole square for systems that cut icons to their own shape.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import type { Plugin } from 'vite';

const ICONS = [
  ['icons/icon-192.png', 'public/favicon.svg', 192],
  ['icons/icon-512.png', 'public/favicon.svg', 512],
  ['icons/maskable-192.png', 'icons/maskable.svg', 192],
  ['icons/maskable-512.png', 'icons/maskable.svg', 512],
  // iOS rounds the corners itself and shows black where the icon is transparent.
  ['icons/apple-touch-icon.png', 'icons/maskable.svg', 180],
] as const;

export interface Icon {
  fileName: string;
  size: number;
  png: Buffer;
  /** Red, green, blue and opacity of every pixel, row after row. */
  pixels: Buffer;
}

export function renderIcons(): Icon[] {
  return ICONS.map(([fileName, source, size]) => {
    const svg = readFileSync(fileURLToPath(new URL(`../${source}`, import.meta.url)), 'utf8');
    const image = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render();
    return { fileName, size, png: image.asPng(), pixels: image.pixels };
  });
}

export function appIcons(): Plugin {
  return {
    name: 'bivio-icons',
    apply: 'build',
    generateBundle() {
      for (const { fileName, png } of renderIcons()) {
        this.emitFile({ type: 'asset', fileName, source: png });
      }
    },
  };
}
