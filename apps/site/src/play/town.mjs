// @ts-check
/**
 * The town the game is ridden through: the sky, hills far away, houses, and the wires the messages go by.
 *
 * It is painted with a brush that knows a few shapes, and there are two of them. One paints on the game's canvas
 * (`scene.mjs`); the other writes the same shapes down as SVG while the site is built. So what stands on the page
 * before anybody plays is the game's own first picture, by day and by night, and nothing is fetched for it.
 *
 * Units are the rules' own: the road is the line at nought, and up is negative.
 *
 * @typedef {'high' | 'low' | 'light' | 'star' | 'hills' | 'wisp' | 'wallA' | 'wallB' | 'wallC' | 'wallD' | 'lit' | 'unlit' | 'pole' | 'ground' | 'edge' | 'mark'} Colour
 * @typedef {Readonly<Record<Colour, string>>} Paint
 *
 * @typedef {object} Brush
 * @property {(colour: string, seen?: number) => void} dip  What comes next is this colour, and this much of it is seen.
 * @property {(x: number, y: number, w: number, h: number, r?: number) => void} box  With round corners, or without.
 * @property {(x: number, y: number, r: number, ry?: number) => void} dot
 * @property {(points: ReadonlyArray<readonly [number, number]>) => void} shape
 * @property {(x: number, y: number, length: number, sag: number) => void} wire
 *
 * @typedef {{ length: number, tall: number, pace: number, paint: (brush: Brush, paint: Paint, night: boolean) => void }} Strip  A length of scenery that comes again after itself: how high it reaches, and how much slower than the road it goes by.
 */

/** What the sky turns, low over the town, while the day goes and while it comes. */
export const DUSK = '#f59a72';
/** The site's own pastels (`styles/custom.css`), by day and by night. @type {Paint} */
export const DAY = {
  high: '#e4dcfa', low: '#fbf5ee', light: '#f6b8a2', star: '#e4dcfa', hills: '#dbd1f5', wisp: '#fffdfa',
  wallA: '#cdc0f1', wallB: '#f6d0c1', wallC: '#c4e6d8', wallD: '#f7cbd8', lit: '#fffaf3', unlit: '#fffaf3',
  pole: '#b4a8d8', ground: '#f0e8dd', edge: '#d3c6b6', mark: '#dfd3c3',
};
/** @type {Paint} */
export const NIGHT = {
  high: '#100f18', low: '#2f2a48', light: '#f5ecd6', star: '#f5ecd6', hills: '#232035', wisp: '#2b2841',
  wallA: '#322d4c', wallB: '#42323f', wallC: '#2b3f3d', wallD: '#432f3f', lit: '#f2c27b', unlit: '#1d1b2a',
  pole: '#4d4669', ground: '#292639', edge: '#4d4865', mark: '#3e3a54',
};
/** @type {readonly Colour[]} */
const WALLS = ['wallA', 'wallB', 'wallC', 'wallD'];

/** How much road and sky the smallest screen shows, and the road's own depth under the line it is ridden on. */
export const WIDE = 540;
export const TALL = 350;
export const DEEP = 62;
/** The sky goes from its low colour to its high one over this much height. */
export const SKY = 430;
/** The sun by day and the moon by night, from the right edge and over the road. */
export const LIGHT = { x: 128, y: -232, r: 27 };
/** The dashes along the road: one every so many units, the first of them here. */
export const MARKS = { first: 60, apart: 130 };

/** Numbers that look thrown and are the same each time: the town stands as it stood. */
function thrown() {
  let seed = 5;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/** Far away: the stars at night, a few clouds, round hills. @type {Strip} */
export const HILLS = {
  length: 1500,
  tall: 500,
  pace: 0.12,
  paint(brush, paint, night) {
    const toss = thrown();
    if (night) {
      for (let i = 0; i < 64; i++) {
        brush.dip(paint.star, 0.25 + toss() * 0.6);
        brush.dot(toss() * HILLS.length, -120 - toss() * 360, 0.8 + toss() * 1.1);
      }
    }
    brush.dip(paint.wisp);
    for (const [x, y, size] of /** @type {Array<[number, number, number]>} */ ([[214, -226, 0.8], [486, -232, 0.62], [900, -222, 0.9], [1290, -230, 0.7], [380, -372, 1.1], [1060, -346, 0.95]])) {
      // Four rounds on one flat foot, which runs from the middle of the first to the middle of the last.
      for (const [dx, r] of /** @type {Array<[number, number]>} */ ([[-34, 17], [-10, 25], [20, 21], [42, 13]])) brush.dot(x + dx * size, y - r * size, r * size);
      brush.box(x - 34 * size, y - 20 * size, 76 * size, 20 * size);
    }
    brush.dip(paint.hills);
    for (let i = -1; i <= 5; i++) brush.dot(i * 300 + 60, 8, 210, 74 + ((i + 6) % 3) * 22);
  },
};

/** A house, its windows lit or not. @param {Brush} brush @param {Paint} paint @param {{ x: number, w: number, h: number, wall: string, roof: number }} house @param {() => number} toss */
function paintHouse(brush, paint, { x, w, h, wall, roof }, toss) {
  brush.dip(wall);
  if (roof === 0) brush.shape([[x - 7, -h + 3], [x + w / 2, -h - 32], [x + w + 7, -h + 3]]);
  if (roof === 1) {
    // An antenna: somebody in there is waiting for a message.
    const mast = x + Math.round(w * 0.7);
    brush.box(mast, -h - 34, 4, 36);
    brush.box(mast - 11, -h - 32, 26, 4);
    brush.box(mast - 7, -h - 22, 18, 4);
  }
  brush.box(x, -h, w, h + 14, 9);
  const across = Math.max(2, Math.round(w / 34));
  const gap = w / across;
  for (let row = 0; row * 36 < h - 46; row++) {
    for (let col = 0; col < across; col++) {
      brush.dip(toss() < 0.42 ? paint.lit : paint.unlit);
      brush.box(x + gap * (col + 0.5) - 8, -h + 18 + row * 36, 16, 19, 4);
    }
  }
}

/** The town: houses and round trees, side by side to the strip's end and no further. @type {Strip} */
export const TOWN = {
  length: 1900,
  tall: 210,
  pace: 0.38,
  paint(brush, paint) {
    const toss = thrown();
    let x = 6;
    for (let i = 0; ; i++) {
      const w = 74 + Math.round(toss() * 62);
      if (x + w + 60 > TOWN.length) break;
      const wall = paint[/** @type {Colour} */ (WALLS[i % WALLS.length])];
      paintHouse(brush, paint, { x, w, h: 72 + Math.round(toss() * 96), wall, roof: Math.floor(toss() * 3) }, toss);
      x += w + 10;
      if (toss() < 0.45) {
        brush.dip(paint.pole);
        brush.box(x + 19, -34, 6, 40);
        brush.dip(paint.wallC);
        brush.dot(x + 22, -48, 24);
        x += 54;
      }
    }
  },
};

/** The line the messages travel by: poles, and wires that hang from one to the next. @type {Strip} */
export const POLES = {
  length: 840,
  tall: 220,
  pace: 0.7,
  paint(brush, paint) {
    brush.dip(paint.pole);
    for (const x of [0, 420, 840]) {
      brush.box(x - 4, -212, 8, 220);
      brush.box(x - 27, -200, 54, 6);
      for (const end of [-24, 24]) brush.wire(x + end, -201, 420, 46);
    }
  },
};

/** The brush for a canvas. @param {CanvasRenderingContext2D} pen @returns {Brush} */
export function canvasBrush(pen) {
  return {
    dip(colour, seen = 1) {
      pen.fillStyle = colour;
      pen.strokeStyle = colour;
      pen.globalAlpha = seen;
    },
    box(x, y, w, h, r = 0) {
      if (!r) {
        pen.fillRect(x, y, w, h);
        return;
      }
      pen.beginPath();
      pen.moveTo(x + r, y);
      pen.arcTo(x + w, y, x + w, y + h, r);
      pen.arcTo(x + w, y + h, x, y + h, r);
      pen.arcTo(x, y + h, x, y, r);
      pen.arcTo(x, y, x + w, y, r);
      pen.fill();
    },
    dot(x, y, r, ry = r) {
      pen.beginPath();
      pen.ellipse(x, y, r, ry, 0, 0, Math.PI * 2);
      pen.fill();
    },
    shape(points) {
      pen.beginPath();
      for (const [x, y] of points) pen.lineTo(x, y);
      pen.fill();
    },
    wire(x, y, length, sag) {
      pen.lineWidth = 2;
      pen.beginPath();
      pen.moveTo(x, y);
      pen.quadraticCurveTo(x + length / 2, y + sag, x + length, y);
      pen.stroke();
    },
  };
}

/** A number as short as it can be said. @param {number} value */
const short = (value) => String(Math.round(value * 10) / 10);

/** The brush that writes: what was painted is in `lines`, but for what lies wholly beyond `end`, which nobody sees. @param {number} end @returns {{ brush: Brush, lines: string[] }} */
export function svgBrush(end) {
  /** @type {string[]} */
  const lines = [];
  let fill = '';
  let ink = '';
  /** @param {number} left @param {string} line */
  const put = (left, line) => {
    if (left < end) lines.push(line);
  };
  return {
    lines,
    brush: {
      dip(colour, seen = 1) {
        ink = colour;
        fill = `fill="${colour}"${seen < 1 ? ` opacity="${short(seen)}"` : ''}`;
      },
      box: (x, y, w, h, r = 0) => put(x, `<rect x="${short(x)}" y="${short(y)}" width="${short(w)}" height="${short(h)}"${r ? ` rx="${short(r)}"` : ''} ${fill}/>`),
      dot: (x, y, r, ry = r) => put(x - r, `<ellipse cx="${short(x)}" cy="${short(y)}" rx="${short(r)}" ry="${short(ry)}" ${fill}/>`),
      shape: (points) => put(Math.min(...points.map(([x]) => x)), `<path d="M${points.map((point) => point.map(short).join(' ')).join('L')}z" ${fill}/>`),
      wire: (x, y, length, sag) => put(x, `<path d="M${short(x)} ${short(y)}q${short(length / 2)} ${short(sag)} ${short(length)} 0" fill="none" stroke="${ink}" stroke-width="2"/>`),
    },
  };
}
