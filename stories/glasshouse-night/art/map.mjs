/**
 * Paints the plan of the glasshouse, the map of the book, into `images/map.webp`.
 *
 *   node stories/glasshouse-night/art/map.mjs
 *
 * The plan is seen from above, north at the top, in the measures the story gives its places in:
 * 900 by 1200. It is an SVG made here, with grain, light and shadows, drawn into a WebP by the
 * browser installed for the end-to-end tests. The same seed gives the same plan.
 *
 * It is covered and uncovered by areas, so each room is painted within its own walls, and it says
 * nothing in words: no label, and nothing the story has not told where it stands.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const WIDTH = 900;
const HEIGHT = 1200;
/** Pixels of the picture for each unit of the plan. */
const SCALE = 1.25;
const QUALITY = 0.8;
/** The most a picture of a book may weigh, as `story-check` says. */
const MOST_BYTES = 200 * 1024;

// The colours of the pictures of the book, and a few between them.
const C = {
  night: '#0d1719',
  deep: '#111b1d',
  dusk: '#1a2729',
  slate: '#3a4c4e',
  stone: '#46585b',
  iron: '#1d5f74',
  ironLit: '#3f8599',
  frost: '#a8bbb6',
  snow: '#edf0ea',
  ice: '#8ecfdf',
  lamp: '#ebbb66',
  clay: '#9a4a2d',
  clayLit: '#bd6a42',
  leaf: '#2f6b4f',
  leafLit: '#4e8f6a',
  leafPale: '#7fb08a',
  wood: '#7a5a3a',
  woodDark: '#4e3a28',
  brick: '#7d4534',
  soil: '#3b2b22',
  flag: '#8d8a78',
  flagWarm: '#a5987b',
};

let seed = 21;
/** From 0 to 1, the same at every run. */
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const between = (from, to) => from + (to - from) * random();
const pick = (list) => list[Math.floor(random() * list.length)];
const n = (value) => Math.round(value * 10) / 10;
const list = (times, one) => Array.from({ length: times }, (_, i) => one(i)).join('');

const attributes = (all) =>
  Object.entries(all)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => ` ${name}="${value}"`)
    .join('');
const tag = (name, all, inner) =>
  inner === undefined
    ? `<${name}${attributes(all)}/>`
    : `<${name}${attributes(all)}>${inner}</${name}>`;

const rect = (x, y, width, height, fill, more = {}) =>
  tag('rect', { x: n(x), y: n(y), width: n(width), height: n(height), fill, ...more });
const circle = (cx, cy, r, fill, more = {}) =>
  tag('circle', { cx: n(cx), cy: n(cy), r: n(r), fill, ...more });
const ellipse = (cx, cy, rx, ry, angle, fill, more = {}) =>
  tag('ellipse', {
    cx: n(cx),
    cy: n(cy),
    rx: n(rx),
    ry: n(ry),
    transform: `rotate(${n(angle)} ${n(cx)} ${n(cy)})`,
    fill,
    ...more,
  });
const path = (d, fill, more = {}) => tag('path', { d, fill, ...more });
const stroke = (d, colour, width, more = {}) =>
  path(d, 'none', { stroke: colour, 'stroke-width': width, 'stroke-linecap': 'round', ...more });
const group = (inner, more = {}) => tag('g', more, inner);
const polygon = (points) => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;

/** A shadow cast on the floor: the light comes from the north west. */
const shadow = (inner, dx = 6, dy = 8, opacity = 0.45) =>
  group(inner, { transform: `translate(${dx} ${dy})`, opacity, filter: 'url(#blur)' });

/** Painted stones laid in rows, each a little out of true. */
function flags(x, y, width, height, size, colours, gap = C.stone) {
  let stones = rect(x, y, width, height, gap);
  for (let row = y; row < y + height; row += size) {
    let at = x - between(0, size);
    while (at < x + width) {
      const length = between(size * 0.9, size * 1.7);
      const left = Math.max(at + 1.5, x);
      const right = Math.min(at + length - 1.5, x + width);
      const bottom = Math.min(row + size - 1.5, y + height);
      if (right > left && bottom > row) {
        stones += rect(left, row + 1.5, right - left, bottom - row - 1.5, pick(colours), {
          rx: 4,
          opacity: n(between(0.8, 1)),
        });
      }
      at += length;
    }
  }
  return stones;
}

/** A leaf of two curves, from its stalk towards an angle. */
function leaf(x, y, angle, length, width, fill) {
  const at = (along, across) => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return `${n(x + cos * along - sin * across)} ${n(y + sin * along + cos * across)}`;
  };
  return (
    path(
      `M${at(0, 0)}Q${at(length * 0.5, width)} ${at(length, 0)}Q${at(length * 0.5, -width)} ${at(0, 0)}Z`,
      fill,
    ) + stroke(`M${at(0, 0)}L${at(length * 0.8, 0)}`, C.dusk, 0.8, { opacity: 0.5 })
  );
}

const greens = [C.leaf, C.leaf, C.leafLit, C.leafLit, C.leafPale, '#255641'];

/** A tuft of leaves round a centre. */
function bush(x, y, size, colours = greens) {
  const leaves = 7 + Math.floor(random() * 6);
  return (
    shadow(circle(x, y, size * 0.8, C.night), 5, 7, 0.5) +
    list(leaves, (i) =>
      leaf(
        x,
        y,
        (i / leaves) * Math.PI * 2 + between(-0.3, 0.3),
        size * between(0.7, 1.2),
        size * 0.34,
        pick(colours),
      ),
    ) +
    circle(x, y, size * 0.18, C.leafPale)
  );
}

/** A fern frond: a stem with leaflets that shorten towards the tip. */
function frond(x, y, angle, length, colour) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const bend = between(-0.35, 0.35);
  let stem = `M${n(x)} ${n(y)}`;
  let leaflets = '';
  for (let step = 1; step <= 8; step += 1) {
    const part = step / 8;
    const turn = angle + bend * part;
    const px = x + Math.cos(turn) * length * part;
    const py = y + Math.sin(turn) * length * part;
    stem += `L${n(px)} ${n(py)}`;
    const reach = length * 0.22 * (1 - part * 0.75);
    leaflets += leaf(px, py, turn + 1.25, reach, reach * 0.36, colour);
    leaflets += leaf(px, py, turn - 1.25, reach, reach * 0.36, colour);
  }
  return (
    leaflets +
    stroke(stem, C.leafPale, 1.4, { opacity: 0.8 }) +
    stroke(`M${n(x)} ${n(y)}l${n(cos)} ${n(sin)}`, C.leaf, 2)
  );
}

/** A terracotta pot seen from above, with soil and, when asked, a plant. */
function pot(x, y, r, plant = 0) {
  return (
    shadow(circle(x, y, r, C.night), 4, 6, 0.55) +
    circle(x, y, r, C.clay) +
    circle(x - r * 0.08, y - r * 0.1, r * 0.92, C.clayLit, { opacity: 0.55 }) +
    circle(x, y, r * 0.72, C.soil) +
    (plant > 0
      ? list(5, (i) =>
          leaf(
            x,
            y,
            (i / 5) * Math.PI * 2 + between(-0.4, 0.4),
            plant * between(0.8, 1.2),
            plant * 0.34,
            pick(greens),
          ),
        )
      : '')
  );
}

/** A wall of iron and glass along a line: the frame, the panes and their posts. */
function glassWall(points, closed = true) {
  const d = `M${points.map(([x, y]) => `${x} ${y}`).join('L')}${closed ? 'Z' : ''}`;
  let posts = '';
  const ring = closed ? [...points, points[0]] : points;
  for (let i = 0; i + 1 < ring.length; i += 1) {
    const [[x1, y1], [x2, y2]] = [ring[i], ring[i + 1]];
    const length = Math.hypot(x2 - x1, y2 - y1);
    const count = Math.max(1, Math.round(length / 46));
    posts += list(count + 1, (j) => {
      const [x, y] = [x1 + ((x2 - x1) * j) / count, y1 + ((y2 - y1) * j) / count];
      return rect(x - 5, y - 5, 10, 10, C.iron, { rx: 2 }) + rect(x - 3, y - 3, 4, 4, C.ironLit);
    });
  }
  return (
    shadow(stroke(d, C.night, 14, { fill: 'none' }), 7, 10, 0.55) +
    stroke(d, C.iron, 11, { 'stroke-linejoin': 'round' }) +
    stroke(d, C.ice, 3.5, { opacity: 0.75, 'stroke-linejoin': 'round' }) +
    posts
  );
}

/** A wall of bricks along a straight line. */
function brickWall(x1, y1, x2, y2, thick = 14) {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  let bricks = rect(x1, y1 - thick / 2, length, thick, C.soil);
  for (let at = 0; at < length; at += 18) {
    bricks += rect(
      x1 + at + 1,
      y1 - thick / 2 + 1,
      Math.min(16, length - at - 1),
      thick - 2,
      pick([C.brick, C.clay, '#6b3a2c']),
      { rx: 1.5 },
    );
  }
  return group(bricks, { transform: `rotate(${n(angle)} ${x1} ${y1})` });
}

/** A gap in a wall, with its threshold and the leaf of a door standing open. */
function door(x, y, length, upright, swing = 1) {
  const [w, h] = upright ? [16, length] : [length, 16];
  const threshold = rect(
    x - (upright ? 8 : length / 2),
    y - (upright ? length / 2 : 8),
    w,
    h,
    C.flagWarm,
    { rx: 2 },
  );
  const hinge = upright ? [x, y - length / 2] : [x - length / 2, y];
  const open = upright
    ? [x + swing * length * 0.72, y - length / 2 + length * 0.24]
    : [x - length / 2 + length * 0.24, y + swing * length * 0.72];
  return (
    threshold +
    stroke(`M${hinge[0]} ${hinge[1]}L${n(open[0])} ${n(open[1])}`, C.woodDark, 6) +
    stroke(`M${hinge[0]} ${hinge[1]}L${n(open[0])} ${n(open[1])}`, C.wood, 3) +
    circle(hinge[0], hinge[1], 4, C.iron)
  );
}

/** A warm light lying on a floor. */
const glow = (x, y, r, opacity = 0.55, colour = 'url(#lamp)') =>
  circle(x, y, r, colour, { opacity });

/** A table or a bench of planks. */
function bench(x, y, width, height, colour = C.wood) {
  const upright = height > width;
  const planks = list(Math.floor((upright ? width : height) / 12), (i) =>
    upright
      ? rect(x + i * 12 + 1, y, 10, height, colour, { rx: 2, opacity: n(between(0.82, 1)) })
      : rect(x, y + i * 12 + 1, width, 10, colour, { rx: 2, opacity: n(between(0.82, 1)) }),
  );
  return (
    shadow(rect(x, y, width, height, C.night)) +
    rect(x - 2, y - 2, width + 4, height + 4, C.woodDark, { rx: 3 }) +
    planks
  );
}

// The garden at night around everything.
function garden() {
  let drawn = rect(0, 0, WIDTH, HEIGHT, C.deep);
  drawn += list(900, () =>
    ellipse(
      between(0, WIDTH),
      between(0, HEIGHT),
      between(2, 9),
      between(1.5, 4),
      between(0, 180),
      pick(['#17292a', '#1c3330', '#132322', '#1f3a37']),
      { opacity: 0.8 },
    ),
  );
  // Gravel round the glasshouse and up from the gate.
  const gravel = (x, y, width, height) =>
    rect(x, y, width, height, '#39423f', { rx: 18, opacity: 0.85 }) +
    list(Math.round((width * height) / 120), () =>
      circle(
        between(x + 4, x + width - 4),
        between(y + 4, y + height - 4),
        between(1, 2.6),
        pick([C.stone, '#55635f', '#6d7a74', C.slate]),
        { opacity: 0.9 },
      ),
    );
  drawn += gravel(405, 1150, 90, 60);
  // Trees and shrubs at the edges, away from the rooms.
  const trees = [
    [40, 40, 42],
    [130, 24, 30],
    [230, 56, 36],
    [24, 380, 34],
    [22, 690, 30],
    [876, 30, 44],
    [790, 60, 28],
    [878, 1060, 40],
    [800, 1120, 46],
    [700, 1160, 32],
    [44, 1100, 44],
    [140, 1150, 34],
    [220, 1110, 26],
    [884, 620, 26],
    [730, 40, 24],
    [34, 470, 24],
    [870, 1180, 30],
    [150, 482, 34],
    [84, 590, 44],
    [176, 612, 22],
    [112, 704, 30],
    [206, 410, 20],
    [204, 706, 18],
  ];
  drawn += trees
    .map(
      ([x, y, r]) =>
        bush(x, y, r, ['#17302a', '#1c3b30']) +
        circle(x, y, r * 0.62, '#1c3b30', { opacity: 0.9 }) +
        bush(x - 3, y - 4, r * 0.68, ['#234a39', '#2a5642']) +
        list(5, () =>
          ellipse(
            x + between(-r, r) * 0.5,
            y + between(-r, r) * 0.5,
            6,
            3,
            between(0, 180),
            '#2f5f4a',
          ),
        ),
    )
    .join('');
  // Frost on the grass, catching the moon.
  drawn += list(520, () => {
    const [x, y] = [between(0, WIDTH), between(0, HEIGHT)];
    return circle(x, y, between(0.6, 1.5), pick([C.frost, C.snow, C.ice]), {
      opacity: n(between(0.2, 0.7)),
    });
  });
  return drawn;
}

// The gate, the path and the porch roof with the thermometer and the shift book.
function porch() {
  let drawn = flags(256, 962, 388, 214, 30, [C.flag, '#7f8274', '#6f766e'], C.slate);
  drawn += glow(420, 1010, 150, 0.45);
  // The garden wall, with the iron gate shut in it.
  drawn += brickWall(250, 1180, 400, 1180, 18) + brickWall(500, 1180, 650, 1180, 18);
  drawn += shadow(rect(398, 1172, 104, 14, C.night));
  drawn += list(2, (side) => {
    const x = side === 0 ? 400 : 450;
    return (
      rect(x, 1176, 50, 7, C.iron) +
      list(6, (i) => circle(x + 5 + i * 8, 1179.5, 3, C.ironLit)) +
      circle(side === 0 ? 400 : 500, 1180, 9, C.iron)
    );
  });
  // Low walls of the sides of the porch.
  drawn += brickWall(650, 962, 650, 1180, 12);
  // The porch roof: its beams over the door, the slates half seen.
  drawn += shadow(rect(330, 966, 240, 92, C.night), 10, 14, 0.4);
  drawn += rect(330, 962, 240, 92, C.stone, { opacity: 0.38, rx: 3 });
  drawn += list(9, (i) => rect(334 + i * 26, 962, 8, 92, C.woodDark, { opacity: 0.85 }));
  drawn += rect(328, 1046, 244, 10, C.wood, { rx: 2 });
  drawn += circle(336, 1051, 8, C.woodDark) + circle(564, 1051, 8, C.woodDark);
  // The shift book open on its stand.
  drawn += shadow(rect(352, 1066, 56, 42, C.night));
  drawn += rect(350, 1062, 60, 44, C.woodDark, { rx: 3 });
  drawn += path('M355 1067l24 3v32l-24 -3z', C.snow) + path('M405 1067l-24 3v32l24 -3z', '#f7f3e6');
  drawn += list(5, (i) =>
    stroke(`M359 ${1074 + i * 5}l16 2M385 ${1076 + i * 5}l16 -2`, C.stone, 1, { opacity: 0.7 }),
  );
  drawn += stroke('M386 1092l17 -18', C.lamp, 3);
  // The thermometer by the door.
  drawn += shadow(rect(524, 974, 20, 58, C.night), 4, 6);
  drawn += rect(522, 970, 22, 60, C.snow, { rx: 10 }) + rect(531, 977, 4, 40, C.frost);
  drawn += rect(531, 1008, 4, 10, C.clay) + circle(533, 1020, 6, C.clay);
  drawn += list(5, (i) => stroke(`M524 ${982 + i * 7}h5`, C.stone, 1.2));
  drawn += bush(282, 1140, 20) + bush(622, 1136, 24);
  return drawn;
}

// The office, a lean-to room of boards against the glass.
function office() {
  let drawn = rect(62, 762, 188, 276, C.woodDark);
  drawn += list(11, (i) =>
    rect(64 + i * 17, 764, 15.5, 272, pick(['#6b4f35', '#75573a', '#634a33']), { opacity: 0.95 }),
  );
  drawn +=
    brickWall(60, 760, 250, 760) + brickWall(60, 760, 60, 1040) + brickWall(60, 1040, 250, 1040);
  // The window, with frost at its corners, and the small frame beside it.
  drawn += rect(53, 850, 14, 70, C.ice, { rx: 2 }) + stroke('M60 850v70', C.snow, 2);
  drawn += shadow(rect(68, 932, 8, 36, C.night), 3, 4);
  drawn += rect(68, 930, 9, 38, C.woodDark) + rect(70.5, 933, 4, 32, '#2a3a3e');
  // A rug, then the desk with its chair.
  drawn +=
    rect(96, 846, 118, 128, C.clay, { rx: 6, opacity: 0.55 }) +
    rect(106, 856, 98, 108, 'none', { stroke: C.lamp, 'stroke-width': 3, opacity: 0.45 });
  drawn += glow(140, 840, 120, 0.7);
  drawn += bench(84, 788, 122, 62);
  // The note held by a stone, the logbook, the cup of old coffee.
  drawn +=
    rect(96, 800, 34, 26, C.snow, { transform: 'rotate(-9 113 813)' }) +
    ellipse(118, 815, 8, 6, 20, C.frost) +
    ellipse(116, 813, 4, 3, 20, C.snow);
  drawn +=
    rect(140, 796, 46, 34, C.iron, { rx: 3, transform: 'rotate(6 163 813)' }) +
    rect(143, 799, 40, 28, '#f1ead5', { transform: 'rotate(6 163 813)' });
  drawn +=
    stroke('M163 800l-3 28', C.stone, 1.2) +
    list(4, (i) =>
      stroke(`M148 ${806 + i * 5}h11M167 ${808 + i * 5}h11`, C.stone, 1, { opacity: 0.6 }),
    );
  drawn += circle(194, 838, 8, C.snow) + circle(194, 838, 5, C.woodDark);
  drawn += circle(98, 838, 9, C.iron) + circle(98, 838, 5, C.lamp);
  drawn +=
    shadow(rect(128, 858, 38, 36, C.night)) +
    rect(128, 858, 38, 34, C.woodDark, { rx: 4 }) +
    rect(132, 861, 30, 28, C.wood, { rx: 3 });
  drawn +=
    rect(126, 892, 42, 9, C.woodDark, { rx: 4 }) +
    list(2, (i) => rect(130 + i * 30, 884, 4, 10, C.woodDark));
  // Shelves of seed boxes and the pot beside the door.
  drawn += bench(70, 988, 100, 36, C.woodDark);
  drawn += list(5, (i) =>
    rect(76 + i * 19, 994, 15, 22, pick([C.clay, C.iron, C.leaf, C.stone]), { rx: 2 }),
  );
  drawn += pot(228, 962, 15);
  return drawn;
}

// The great hall: flags, brick paths, benches of plants, pipes and the stone basin.
function hall() {
  let drawn = flags(250, 300, 400, 660, 36, [C.flag, C.flagWarm, '#837f6d', '#948a72'], '#5a5c50');
  // The paths of bricks to the doors.
  const brickPath = (x, y, width, height) =>
    rect(x, y, width, height, C.soil) +
    list(Math.ceil(height / 12), (row) =>
      list(Math.ceil(width / 22) + 1, (i) => {
        const left = x + i * 22 - (row % 2) * 11;
        const [from, to] = [Math.max(x, left + 1), Math.min(x + width, left + 21)];
        return to > from
          ? rect(
              from,
              y + row * 12 + 1,
              to - from,
              Math.min(10, height - row * 12 - 1),
              pick([C.brick, '#8a4f39', '#74402f']),
              { rx: 1.5, opacity: 0.92 },
            )
          : '';
      }),
    );
  drawn += brickPath(424, 690, 52, 268) + brickPath(406, 302, 52, 270);
  drawn +=
    brickPath(252, 544, 120, 52) + brickPath(252, 352, 154, 40) + brickPath(530, 628, 118, 44);
  drawn += brickPath(560, 302, 56, 150);
  drawn += glow(450, 640, 230, 0.8) + glow(330, 420, 110, 0.35) + glow(560, 840, 130, 0.35);
  // Frozen pipes along the walls.
  const pipe = (d) =>
    shadow(stroke(d, C.night, 12), 4, 6) +
    stroke(d, C.stone, 11, { 'stroke-linecap': 'butt' }) +
    stroke(d, C.frost, 3, { 'stroke-linecap': 'butt', opacity: 0.8 });
  drawn +=
    pipe('M268 420V506') +
    pipe('M268 636V944H400') +
    pipe('M632 692V944H500') +
    pipe('M632 612V470');
  drawn += list(40, () =>
    circle(pick([268, 632]) + between(-6, 6), between(700, 940), between(1, 2.4), C.ice, {
      opacity: 0.8,
    }),
  );
  // Benches with their pots, down the two sides of the way in.
  const staging = (x, y, width, height) => {
    let pots = bench(x, y, width, height);
    for (let row = y + 18; row < y + height - 8; row += 30) {
      pots +=
        pot(x + 18 + between(-3, 3), row, 11, 15) +
        pot(x + width - 18 + between(-3, 3), row + between(-4, 4), 10, 13);
    }
    return pots;
  };
  drawn += staging(300, 700, 82, 210) + staging(518, 706, 82, 210);
  // Lemon trees in tubs at the corners.
  const tub = (x, y) =>
    shadow(rect(x - 24, y - 24, 48, 48, C.night)) +
    rect(x - 24, y - 24, 48, 48, C.woodDark, { rx: 6 }) +
    circle(x, y, 18, C.soil) +
    bush(x, y, 30) +
    list(5, () => circle(x + between(-18, 18), y + between(-18, 18), 3.5, C.lamp));
  drawn += tub(610, 350) + tub(286, 926) + tub(612, 926);
  drawn += bush(622, 590, 20) + bush(300, 318 + 16, 18);
  // The stone basin, its water, and the lantern plant with the closed bud.
  drawn += shadow(circle(450, 620, 86, C.night), 9, 13, 0.55);
  drawn += circle(450, 620, 86, C.frost) + circle(447, 617, 82, '#c3cfc9', { opacity: 0.7 });
  drawn += list(16, (i) => {
    const angle = (i / 16) * Math.PI * 2;
    return stroke(
      `M${n(450 + Math.cos(angle) * 68)} ${n(620 + Math.sin(angle) * 68)}L${n(450 + Math.cos(angle) * 85)} ${n(620 + Math.sin(angle) * 85)}`,
      C.stone,
      2,
      { opacity: 0.7 },
    );
  });
  drawn += circle(450, 620, 66, C.stone) + circle(450, 620, 60, C.soil);
  drawn += list(70, () => {
    const [angle, far] = [between(0, Math.PI * 2), between(8, 57)];
    return circle(
      450 + Math.cos(angle) * far,
      620 + Math.sin(angle) * far,
      between(1, 3),
      pick(['#4a372b', '#2c2019', '#5a4434']),
    );
  });
  drawn += shadow(circle(450, 620, 40, C.night), 8, 10, 0.5);
  drawn += list(9, (i) =>
    leaf(
      450,
      620,
      (i / 9) * Math.PI * 2 + between(-0.2, 0.2),
      between(56, 76),
      19,
      pick([C.leaf, C.leafLit, '#3c7b5b']),
    ),
  );
  drawn += glow(450, 620, 46, 0.45);
  // The bud, closed, on its stalk among the leaves.
  drawn += shadow(ellipse(450, 620, 11, 17, 35, C.night), 5, 7, 0.6);
  drawn += stroke('M436 640L448 624', C.leafPale, 5);
  drawn += path('M462 604C468 618 458 634 445 630C436 618 448 604 462 604Z', C.snow);
  drawn += stroke('M460 607C455 615 451 622 447 628', C.frost, 1.6);
  drawn += leaf(444, 631, -1.75, 20, 6, C.leafLit) + leaf(444, 631, -0.15, 20, 6, C.leafLit);
  // The ladder, leaning from the floor up to the roof.
  drawn += shadow(stroke('M516 548L566 470M540 563L590 485', C.night, 7), 16, 20, 0.45);
  drawn += list(7, (i) => {
    const part = (i + 0.5) / 7;
    return stroke(`M${n(516 + 50 * part)} ${n(548 - 78 * part)}l24 15`, C.wood, 5);
  });
  drawn +=
    stroke('M516 548L566 470M540 563L590 485', C.woodDark, 8) +
    stroke('M516 548L566 470M540 563L590 485', C.wood, 4);
  drawn += stroke('M566 470q4 -10 12 -4M590 485q4 -10 12 -4', C.iron, 4, { fill: 'none' });
  // Sacks at its foot.
  drawn +=
    shadow(ellipse(598, 560, 26, 18, 30, C.night)) +
    ellipse(598, 560, 26, 18, 30, '#8d7a55') +
    ellipse(586, 576, 22, 15, -20, '#9c8961') +
    stroke('M590 552l16 14', C.woodDark, 1.5);
  return drawn;
}

/** The ribs of the roof, seen through: faint arches of iron over the hall and the north wing. */
function ribs(x1, x2, y1, y2, every) {
  const middle = (x1 + x2) / 2;
  let lines = stroke(`M${middle} ${y1}V${y2}`, C.ironLit, 3);
  for (let y = y1 + every; y < y2; y += every) {
    lines += stroke(`M${x1} ${y}Q${middle} ${y - every * 0.45} ${x2} ${y}`, C.ice, 1.6);
  }
  lines += stroke(
    `M${n(x1 + (x2 - x1) * 0.25)} ${y1}V${y2}M${n(x1 + (x2 - x1) * 0.75)} ${y1}V${y2}`,
    C.ice,
    1,
  );
  return group(lines, { opacity: 0.3 });
}

// The ferns, in two beds edged with brick along the west wall of the great glasshouse, with the
// empty pot on the bricks between them.
function ferns() {
  const bed = (x, y, width, height) =>
    rect(x, y, width, height, C.soil, { rx: 8 }) +
    list(Math.round((width * height) / 90), () =>
      ellipse(
        between(x + 6, x + width - 6),
        between(y + 6, y + height - 6),
        between(2, 6),
        between(1.5, 4),
        between(0, 180),
        pick(['#4a372b', '#2c2019', C.leaf, '#31503c']),
        { opacity: 0.85 },
      ),
    ) +
    rect(x, y, width, height, 'none', { stroke: C.brick, 'stroke-width': 7, rx: 8 }) +
    rect(x, y, width, height, 'none', {
      stroke: C.soil,
      'stroke-width': 7,
      'stroke-dasharray': '2 16',
      rx: 8,
    });
  const clump = ([x, y, length]) =>
    shadow(circle(x, y, length * 0.55, C.night), 6, 8, 0.4) +
    list(9, (i) =>
      frond(
        x,
        y,
        (i / 9) * Math.PI * 2 + between(-0.3, 0.3),
        length * between(0.75, 1.05),
        pick(greens),
      ),
    );
  return (
    bed(258, 404, 92, 132) +
    bed(258, 604, 92, 88) +
    [
      [284, 434, 38],
      [324, 452, 36],
      [290, 496, 42],
      [326, 512, 28],
      [286, 634, 36],
      [324, 656, 36],
      [290, 672, 26],
    ]
      .map(clump)
      .join('') +
    pot(294, 570, 17)
  );
}

// The north wing, with the rows of little pots against the glass.
function north() {
  const outline = polygon([
    [270, 300],
    [270, 148],
    [308, 100],
    [384, 76],
    [524, 76],
    [620, 100],
    [660, 148],
    [660, 300],
  ]);
  let drawn = group(flags(270, 76, 390, 224, 30, ['#7d8274', C.flag, '#72786c'], C.slate), {
    'clip-path': 'url(#wing)',
  });
  drawn += tag('clipPath', { id: 'wing' }, path(outline, C.night));
  // Frost creeping in from the panes.
  drawn += list(150, () =>
    circle(between(286, 640), between(82, 124), between(1, 3), pick([C.snow, C.ice]), {
      opacity: n(between(0.3, 0.75)),
    }),
  );
  drawn += bench(306, 104, 266, 38) + bench(284, 150, 36, 130);
  drawn += list(11, (i) => pot(320 + i * 23.4, 123, 9, 9));
  drawn += list(5, (i) => pot(302, 164 + i * 25, 9, 9));
  // The shelf in the middle.
  drawn += bench(352, 186, 46, 66) + bench(480, 186, 100, 44);
  drawn += list(
    2,
    (i) =>
      rect(357, 192 + i * 30, 36, 24, C.woodDark, { rx: 2 }) +
      rect(360, 195 + i * 30, 30, 18, C.soil) +
      list(8, (j) =>
        circle(365 + (j % 4) * 7, 200 + i * 30 + Math.floor(j / 4) * 8, 2.4, C.leafPale),
      ),
  );
  drawn += list(4, (i) => pot(496 + i * 23, 208, 9, 10));
  drawn += bench(614, 150, 34, 100) + list(4, (i) => pot(631, 164 + i * 24, 9, 9));
  drawn += glow(430, 230, 120, 0.5);
  drawn +=
    rect(398, 252, 64, 48, C.flagWarm, { rx: 3, opacity: 0.75 }) +
    bush(300, 282, 15) +
    bush(580, 270, 18);
  return drawn;
}

// The steps from the north wing, and the old channel under the ground.
function channel() {
  // The ground cut open: dark earth with stones.
  let drawn = path(
    polygon([
      [668, 152],
      [846, 152],
      [846, 556],
      [694, 556],
      [694, 300],
      [668, 300],
    ]),
    '#2a1f19',
  );
  drawn += list(320, () =>
    ellipse(
      between(700, 842),
      between(158, 550),
      between(1.5, 6),
      between(1, 4),
      between(0, 180),
      pick(['#3b2b22', '#453329', '#1f1712', C.slate]),
      { opacity: 0.9 },
    ),
  );
  const course = 'M722 218H770V506';
  drawn += stroke(course, C.brick, 70, { 'stroke-linecap': 'butt', 'stroke-linejoin': 'round' });
  drawn += stroke(course, '#a0614a', 62, {
    'stroke-linecap': 'butt',
    'stroke-linejoin': 'round',
    'stroke-dasharray': '14 3',
  });
  drawn += stroke(course, C.soil, 44, { 'stroke-linecap': 'butt', 'stroke-linejoin': 'round' });
  drawn += stroke(course, '#2b5a63', 26, { 'stroke-linejoin': 'round' });
  drawn += stroke(course, C.ice, 3, {
    opacity: 0.55,
    'stroke-dasharray': '18 22',
    'stroke-linejoin': 'round',
  });
  drawn += glow(770, 470, 90, 0.6);
  // The hatch lifted and the steps under it, seen where the ground is cut open. Nothing of them is
  // drawn on the floor of the north wing: the story does not show the trapdoor to who is there.
  drawn += rect(672, 188, 50, 60, C.night, { rx: 4 });
  drawn += list(5, (i) => rect(675 + i * 9, 192, 7, 52, C.stone, { opacity: n(0.95 - i * 0.14) }));
  drawn += rect(670, 186, 54, 64, 'none', { stroke: C.woodDark, 'stroke-width': 5, rx: 4 });
  drawn +=
    shadow(rect(672, 158, 50, 24, C.night)) +
    bench(672, 158, 50, 22, C.wood) +
    circle(697, 169, 5, 'none', { stroke: C.lamp, 'stroke-width': 3 });
  // The brass tap and its pipe towards the basin.
  drawn +=
    stroke('M742 500H700', C.stone, 9, { 'stroke-linecap': 'butt' }) +
    stroke('M742 498H700', C.frost, 2);
  drawn +=
    circle(744, 500, 12, C.lamp) +
    circle(744, 500, 6, '#8a6420') +
    stroke('M744 486v28M730 500h28', C.lamp, 5);
  drawn += stroke(
    polygon([
      [668, 152],
      [846, 152],
      [846, 556],
      [694, 556],
      [694, 300],
      [668, 300],
    ]),
    C.frost,
    2.5,
    { 'stroke-dasharray': '10 8', opacity: 0.55 },
  );
  return drawn;
}

// The tool shed and the path to it.
function shed() {
  let drawn = path(
    polygon([
      [172, 318],
      [216, 318],
      [222, 344],
      [250, 348],
      [250, 394],
      [198, 394],
      [174, 362],
    ]),
    '#4b544d',
  );
  drawn += list(90, () =>
    circle(
      between(178, 244),
      between(322, 390),
      between(1.2, 3),
      pick([C.stone, C.flag, '#6d7a74']),
    ),
  );
  drawn +=
    rect(62, 122, 156, 196, C.woodDark) +
    list(9, (i) => rect(64 + i * 17, 124, 15.5, 192, pick(['#5d4a36', '#685240', '#554230'])));
  const boards = (d) =>
    shadow(stroke(d, C.night, 14), 6, 9) +
    stroke(d, C.wood, 12, { 'stroke-linecap': 'square' }) +
    stroke(d, C.woodDark, 2);
  drawn += boards('M62 122H218V318M196 318H218M62 122V318H150');
  drawn += door(173, 320, 46, false, 1);
  // The stove, not lit until the reader lights it, with its flue.
  drawn += glow(130, 220, 90, 0.3);
  drawn += shadow(rect(78, 144, 48, 48, C.night), 7, 9, 0.6);
  drawn += rect(76, 140, 50, 48, C.dusk, { rx: 6 }) + rect(80, 144, 42, 34, C.slate, { rx: 4 });
  drawn += circle(101, 160, 11, C.dusk) + circle(101, 160, 6, C.slate);
  drawn += circle(88, 148, 6, C.night) + circle(88, 148, 3, C.stone);
  drawn +=
    rect(86, 179, 30, 12, C.night, { rx: 2 }) +
    list(3, (i) => rect(92 + i * 8, 181, 3, 8, C.slate)) +
    circle(111, 185, 2, C.frost);
  // The shelf with jars and the oil can; matches on the low one.
  drawn += bench(174, 140, 34, 132, C.woodDark);
  drawn += list(
    4,
    (i) =>
      circle(191, 156 + i * 21, 9, pick([C.frost, C.ice, C.leafPale, C.clayLit]), {
        opacity: 0.9,
      }) + circle(191, 156 + i * 21, 4, C.stone),
  );
  drawn += rect(180, 238, 18, 24, C.iron, { rx: 3 }) + stroke('M196 242l14 -12', C.lamp, 3);
  drawn += rect(150, 250, 20, 13, C.clay, { rx: 2 }) + rect(153, 253, 14, 7, C.lamp);
  // The blanket hanging from its nail.
  drawn += shadow(rect(70, 224, 16, 66, C.night), 5, 7);
  drawn +=
    rect(68, 222, 18, 68, C.clay, { rx: 5 }) +
    list(3, (i) => stroke(`M70 ${240 + i * 16}h14`, C.lamp, 3, { opacity: 0.8 })) +
    circle(72, 220, 4, C.frost);
  // Tools and crates.
  drawn +=
    stroke('M108 296l52 -40M118 304l52 -36', C.wood, 4) +
    path('M156 252l12 -8l8 10l-12 8z', C.stone);
  drawn += bench(84, 258, 34, 34, C.wood) + pot(130, 226, 12) + pot(150, 214, 9);
  return drawn;
}

// The boiler room, down a flight of eighteen steps.
function boiler() {
  let drawn = flags(652, 590, 196, 368, 28, ['#55524b', '#4a4842', '#5e5a50'], C.night);
  drawn +=
    brickWall(664, 590, 850, 590, 16) +
    brickWall(850, 590, 850, 960, 16) +
    brickWall(664, 960, 850, 960, 16);
  drawn += brickWall(656, 590, 656, 622, 14) + brickWall(656, 680, 656, 960, 14);
  // Eighteen steps down from the door.
  drawn += rect(664, 626, 48, 54, C.flag);
  drawn += list(18, (i) => {
    const y = 680 + i * 9.5;
    return (
      rect(664, y, 48, 8, C.flagWarm, { opacity: n(1 - i * 0.033) }) +
      rect(664, y + 8, 48, 1.5, C.night)
    );
  });
  drawn +=
    stroke('M716 628V852', C.iron, 4) +
    circle(716, 628, 5, C.ironLit) +
    circle(716, 852, 5, C.ironLit);
  drawn += glow(780, 760, 130, 0.14);
  // The boiler, cast iron, its door open on the coal.
  drawn += shadow(rect(744, 634, 84, 128, C.night), 10, 12, 0.55);
  drawn +=
    rect(744, 630, 84, 130, C.slate, { rx: 34 }) + rect(752, 638, 68, 114, C.stone, { rx: 28 });
  drawn +=
    list(3, (i) => rect(744, 658 + i * 34, 84, 8, C.dusk, { opacity: 0.9 })) +
    circle(786, 650, 14, C.dusk) +
    circle(786, 650, 7, C.slate);
  drawn +=
    rect(764, 752, 44, 30, C.night, { rx: 4 }) +
    list(26, () =>
      circle(
        between(768, 804),
        between(757, 778),
        between(2, 5),
        pick(['#22282a', '#33393b', C.night, '#4a2e22']),
      ),
    );
  drawn += stroke('M758 754l-16 24', C.dusk, 7);
  // Pipes to the wheel and the valves.
  const pipe = (d, colour = C.stone) =>
    shadow(stroke(d, C.night, 13), 5, 7) +
    stroke(d, colour, 11, { 'stroke-linecap': 'butt', 'stroke-linejoin': 'round' }) +
    stroke(d, C.frost, 2.5, { opacity: 0.6, 'stroke-linejoin': 'round' });
  drawn += pipe('M828 700H838V912H730') + pipe('M748 730H732V876H770');
  // The wheel, as big as the helm of a ship.
  drawn += shadow(circle(776, 866, 34, 'none', { stroke: C.night, 'stroke-width': 9 }), 6, 8);
  drawn += list(8, (i) => {
    const angle = (i / 8) * Math.PI * 2 + 0.2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return (
      stroke(`M776 866L${n(776 + cos * 43)} ${n(866 + sin * 43)}`, '#8a4a2c', 5) +
      circle(776 + cos * 43, 866 + sin * 43, 4.5, C.clayLit)
    );
  });
  drawn +=
    circle(776, 866, 33, 'none', { stroke: '#8a4a2c', 'stroke-width': 8 }) +
    circle(776, 866, 34, 'none', {
      stroke: C.clayLit,
      'stroke-width': 2,
      'stroke-dasharray': '5 9',
    }) +
    circle(776, 866, 10, C.clay) +
    circle(776, 866, 4, C.lamp);
  // The two valves, one blue and one red.
  const valve = (x, y, colour) =>
    shadow(circle(x, y, 16, C.night), 4, 5) +
    circle(x, y, 16, colour) +
    circle(x, y, 9, C.dusk) +
    stroke(`M${x - 14} ${y}H${x + 14}M${x} ${y - 14}V${y + 14}`, colour, 4) +
    circle(x, y, 4, C.snow);
  drawn += valve(756, 918, '#3f7fc4') + valve(808, 918, '#c04a3a');
  // A heap of coal and its shovel.
  drawn += list(46, () =>
    circle(
      between(792, 838),
      between(808, 846) - 4,
      between(3, 7),
      pick([C.night, '#1c2224', '#2b3133']),
    ),
  );
  drawn += stroke('M796 838l-22 -18', C.wood, 4) + path('M766 812l14 -2l2 14l-12 4z', C.stone);
  // The clock above the door.
  drawn += circle(690, 606, 11, C.snow) + stroke('M690 606v-7M690 606h6', C.night, 2);
  return drawn;
}

/** The walls of the glasshouse, its doors and the roof over them. */
function walls() {
  let drawn = glassWall([
    [250, 300],
    [650, 300],
    [650, 960],
    [250, 960],
  ]);
  drawn += glassWall(
    [
      [270, 300],
      [270, 148],
      [308, 100],
      [384, 76],
      [524, 76],
      [620, 100],
      [660, 148],
      [660, 300],
    ],
    false,
  );
  // The ways through them.
  drawn += door(450, 960, 66, false, 1);
  drawn += door(250, 371, 44, true, 1);
  drawn += door(430, 300, 76, false, 1);
  drawn += door(618, 300, 48, false, -1);
  drawn += door(650, 650, 50, true, -1);
  drawn += door(250, 918, 46, true, -1) + door(250, 1000, 46, true, -1);
  return drawn;
}

const defs = `
<defs>
  <radialGradient id="lamp">
    <stop offset="0" stop-color="#ffd58a" stop-opacity="0.75"/>
    <stop offset="0.45" stop-color="#ebbb66" stop-opacity="0.32"/>
    <stop offset="1" stop-color="#ebbb66" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="moon" cx="0.45" cy="0.42" r="0.72">
    <stop offset="0.55" stop-color="#081012" stop-opacity="0"/>
    <stop offset="1" stop-color="#081012" stop-opacity="0.55"/>
  </radialGradient>
  <filter id="blur" x="-40%" y="-40%" width="180%" height="180%">
    <feGaussianBlur stdDeviation="3.2"/>
  </filter>
  <!-- The hand of a painter: edges that wander a little. -->
  <filter id="brush" x="-2%" y="-2%" width="104%" height="104%">
    <feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="7" result="wander"/>
    <feDisplacementMap in="SourceGraphic" in2="wander" scale="4.5" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <!-- Washes of colour, broad and uneven, and the grain of the paper. -->
  <filter id="wash" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.016" numOctaves="3" seed="3"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0.04  0 0 0 0 0.08  0 0 0 0 0.09  2.2 0 0 0 -0.95"/>
  </filter>
  <filter id="light" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.022" numOctaves="3" seed="11"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0.95  0 0 0 0 0.9  0 0 0 0 0.75  0 1.5 0 0 -0.72"/>
  </filter>
  <filter id="grain" x="0" y="0" width="100%" height="100%">
    <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="2" seed="5"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.9 0 0 0 -0.36"/>
  </filter>
</defs>`;

function plan() {
  seed = 21;
  const painted =
    garden() +
    porch() +
    office() +
    hall() +
    ferns() +
    ribs(256, 644, 306, 954, 92) +
    north() +
    ribs(276, 596, 82, 294, 62) +
    channel() +
    shed() +
    boiler() +
    walls();
  const whole = { x: 0, y: 0, width: WIDTH, height: HEIGHT };
  return tag(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      width: WIDTH * SCALE,
      height: HEIGHT * SCALE,
    },
    defs +
      group(painted, { filter: 'url(#brush)' }) +
      tag('rect', { ...whole, filter: 'url(#wash)', opacity: 0.55 }) +
      tag('rect', { ...whole, filter: 'url(#light)', opacity: 0.16 }) +
      tag('rect', { ...whole, filter: 'url(#grain)', opacity: 0.3 }) +
      tag('rect', { ...whole, fill: 'url(#moon)' }),
  );
}

async function paint() {
  const browser = await chromium.launch(process.env.CI ? {} : { channel: 'msedge' });
  try {
    const page = await browser.newPage();
    const address = await page.evaluate(
      async ({ svg, width, height, quality, night }) => {
        const image = new globalThis.Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        await image.decode();
        const canvas = Object.assign(globalThis.document.createElement('canvas'), {
          width,
          height,
        });
        const context = canvas.getContext('2d');
        context.fillStyle = night;
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        return canvas.toDataURL('image/webp', quality);
      },
      {
        svg: plan(),
        width: WIDTH * SCALE,
        height: HEIGHT * SCALE,
        quality: QUALITY,
        night: C.night,
      },
    );
    return Buffer.from(address.slice(address.indexOf(',') + 1), 'base64');
  } finally {
    await browser.close();
  }
}

const picture = await paint();
if (picture.length > MOST_BYTES) {
  throw new Error(
    `The plan weighs ${picture.length} bytes, more than ${MOST_BYTES}: lower QUALITY`,
  );
}
const folder = new URL('../images/', import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL('map.webp', folder), picture);
console.log(`${fileURLToPath(new URL('map.webp', folder))}: ${picture.length} bytes`);
