// The artist, seen from behind, painting the land. Drawn the way the land is: a few pale
// washes, then loaded brush strokes that run dry towards their ends. Strokes appear in
// the order a painter would lay them, so scrolling paints the figure.
import { clamp, type Point } from './math';

/** The drawing's own size, and where in it the brush touches the paper. */
export const ARTIST = { width: 600, height: 640, tip: [556, 84] as Point };

/** x, y and the brush's width there. */
type Dab = [x: number, y: number, width: number];

interface Stroke {
  path: Dab[];
  /** 0..1, how dark. */
  ink: number;
  /** 0 wet throughout, 1 breaks into bristles almost at once. */
  dry: number;
  /** A brush loaded on one side: -1 dark along its left, 1 along its right. */
  side?: number;
  red?: boolean;
}

const INK = '26, 26, 29';
const RED = '200, 55, 31';
const PAPER = '236, 231, 218';

/** The whole figure, so the picture behind doesn't show through. */
const BODY: Point[] = [
  [236, 150], [282, 156], [304, 190], [302, 228], [330, 262], [392, 226], [470, 158], [500, 150], [522, 168], [512, 206], [500, 262], [474, 332], [420, 372],
  [352, 392], [340, 452], [376, 506], [424, 580], [416, 608], [250, 610], [92, 608], [90, 580], [136, 506], [112, 486], [108, 450], [130, 372], [150, 312], [214, 266], [222, 236], [212, 196],
]; // prettier-ignore

/** The robe: wide, wet strokes of thin ink, each brush loaded darker on one side. */
const WASHES: Stroke[] = [
  { path: [[262, 280, 60], [260, 340, 84], [256, 400, 84], [252, 450, 76]], ink: 0.13, dry: 0.12 },
  { path: [[222, 276, 30], [184, 318, 56], [158, 386, 62], [138, 464, 50]], ink: 0.34, dry: 0.22, side: 1 },
  { path: [[304, 272, 36], [326, 326, 58], [330, 390, 56], [318, 448, 46]], ink: 0.36, dry: 0.2, side: -1 },
  { path: [[312, 290, 40], [390, 254, 62], [452, 208, 56], [492, 178, 26]], ink: 0.17, dry: 0.2 },
  { path: [[344, 352, 46], [410, 326, 72], [462, 272, 62], [496, 208, 26]], ink: 0.42, dry: 0.3, side: 1 },
  { path: [[250, 470, 110], [250, 530, 150], [252, 592, 150]], ink: 0.12, dry: 0.2 },
  { path: [[184, 474, 30], [150, 522, 56], [116, 574, 58], [128, 602, 22]], ink: 0.36, dry: 0.3, side: 1 },
  { path: [[318, 466, 36], [354, 514, 60], [390, 570, 58], [384, 602, 22]], ink: 0.4, dry: 0.3, side: -1 },
  { path: [[228, 480, 20], [214, 540, 40], [212, 594, 26]], ink: 0.24, dry: 0.55, side: 1 },
  { path: [[284, 480, 20], [304, 540, 40], [308, 594, 26]], ink: 0.24, dry: 0.55, side: -1 },
]; // prettier-ignore

const STROKES: Stroke[] = [
  // the head: hair gathered up to its knot, the cheek turned away
  { path: [[226, 206, 12], [224, 176, 30], [246, 156, 38], [274, 164, 34], [286, 186, 18]], ink: 0.95, dry: 0.15 },
  { path: [[244, 172, 30], [252, 192, 34], [254, 214, 24]], ink: 0.95, dry: 0 },
  { path: [[230, 192, 24], [238, 218, 32], [252, 236, 20], [258, 248, 7]], ink: 0.95, dry: 0.3 },
  { path: [[264, 176, 34], [262, 206, 38], [262, 232, 20], [260, 244, 6]], ink: 0.95, dry: 0.25 },
  { path: [[248, 150, 8], [246, 128, 15], [262, 114, 17], [286, 116, 11], [300, 124, 3]], ink: 0.95, dry: 0.2 },
  { path: [[288, 178, 3], [296, 194, 4], [294, 212, 5], [280, 232, 5], [272, 250, 3]], ink: 0.8, dry: 0.15 },
  { path: [[238, 240, 3], [236, 256, 5], [226, 268, 4]], ink: 0.8, dry: 0.1 },
  // collar
  { path: [[222, 266, 5], [250, 280, 11], [284, 276, 10], [304, 256, 4]], ink: 0.9, dry: 0.2 },
  // shoulders and back: the long confident ones
  { path: [[226, 266, 4], [182, 284, 16], [150, 330, 25], [124, 396, 24], [104, 462, 16], [118, 486, 6]], ink: 0.92, dry: 0.5 },
  { path: [[298, 266, 4], [340, 262, 13], [402, 220, 22], [452, 176, 14], [484, 152, 4]], ink: 0.92, dry: 0.5 },
  { path: [[266, 292, 3], [274, 346, 9], [268, 402, 7], [258, 440, 3]], ink: 0.65, dry: 0.75 },
  { path: [[196, 322, 4], [184, 372, 13], [178, 424, 14], [158, 470, 11], [122, 488, 4]], ink: 0.85, dry: 0.6 },
  // the hanging sleeve
  { path: [[504, 188, 4], [508, 236, 14], [490, 296, 26], [452, 348, 24], [402, 374, 12], [356, 384, 3]], ink: 0.92, dry: 0.55 },
  { path: [[336, 300, 4], [352, 340, 12], [350, 392, 10], [342, 446, 4]], ink: 0.9, dry: 0.4 },
  { path: [[470, 196, 3], [446, 254, 10], [402, 306, 9], [366, 330, 3]], ink: 0.6, dry: 0.8 },
  { path: [[488, 222, 2], [472, 274, 8], [434, 322, 6]], ink: 0.55, dry: 0.85 },
  { path: [[482, 156, 4], [492, 172, 6], [506, 190, 4]], ink: 0.85, dry: 0.1 },
  // sash
  { path: [[182, 448, 10], [226, 457, 24], [290, 457, 26], [342, 444, 14]], ink: 1, dry: 0.5 },
  { path: [[240, 440, 9], [252, 462, 24], [248, 490, 19], [238, 512, 5]], ink: 1, dry: 0.4 },
  // skirts
  { path: [[166, 474, 4], [134, 518, 17], [92, 570, 25], [84, 604, 21], [138, 614, 12], [214, 612, 3]], ink: 0.92, dry: 0.55 },
  { path: [[338, 456, 4], [370, 508, 17], [414, 566, 25], [428, 602, 21], [374, 614, 12], [300, 612, 3]], ink: 0.92, dry: 0.55 },
  { path: [[210, 482, 3], [178, 536, 11], [162, 592, 4]], ink: 0.6, dry: 0.8 },
  { path: [[300, 482, 3], [336, 536, 11], [350, 594, 4]], ink: 0.6, dry: 0.8 },
  { path: [[262, 516, 3], [258, 560, 10], [252, 604, 4]], ink: 0.5, dry: 0.85 },
  // soles of the feet
  { path: [[206, 604, 3], [218, 590, 6], [240, 592, 6], [248, 608, 3]], ink: 0.8, dry: 0.2 },
  { path: [[262, 608, 3], [274, 592, 6], [296, 592, 6], [304, 606, 3]], ink: 0.8, dry: 0.2 },
  // a dish of ink within reach
  { path: [[466, 602, 4], [496, 613, 8], [530, 602, 4], [498, 594, 3], [466, 602, 3]], ink: 0.85, dry: 0.15 },
  { path: [[482, 602, 6], [500, 604, 8], [516, 602, 5]], ink: 0.95, dry: 0 },
  // hand and brush, last
  { path: [[488, 158, 3], [506, 146, 5], [526, 148, 5], [532, 158, 5], [522, 168, 4], [506, 182, 3]], ink: 0.85, dry: 0.1 },
  { path: [[512, 156, 2], [524, 158, 4], [530, 166, 3]], ink: 0.7, dry: 0.1 },
  { path: [[506, 226, 5], [522, 178, 6], [538, 130, 6]], ink: 0.95, dry: 0.05 },
  { path: [[536, 134, 9], [545, 112, 15], [556, 84, 1]], ink: 1, dry: 0 },
  { path: [[549, 104, 9], [553, 94, 6], [556, 84, 1]], ink: 1, dry: 0, red: true },
]; // prettier-ignore

/** Repeatable noise, so the figure is the same figure every time it is drawn. */
const noise = (a: number, b: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const drift = (a: number, t: number) => {
  const i = Math.floor(t);
  const f = t - i;
  return noise(a, i) + (noise(a, i + 1) - noise(a, i)) * f * f * (3 - 2 * f);
};

/** A smooth path through the dabs, sampled every few units. */
function sample(path: Dab[]): Dab[] {
  const out: Dab[] = [];
  const at = (i: number) => path[clamp(i, 0, path.length - 1)];
  for (let i = 0; i < path.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const steps = Math.max(3, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 4));
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push([0, 1, 2].map((n) => {
        const v = 2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3;
        return v / 2;
      }) as Dab); // prettier-ignore
    }
  }
  out.push(path[path.length - 1]);
  return out;
}

/** One pass of the brush: many bristles side by side, each running out of ink in its own time. */
function brush(ctx: CanvasRenderingContext2D, { path, ink, dry, side = 0, red }: Stroke, seed: number, upTo: number): void {
  const points = sample(path);
  const last = Math.floor((points.length - 1) * upTo);
  const widest = Math.max(...path.map((p) => p[2]));
  const bristles = clamp(Math.round(widest * 1.3), 4, 72);
  ctx.lineCap = 'round';
  for (let j = 0; j < bristles; j++) {
    const across = bristles === 1 ? 0 : (j / (bristles - 1)) * 2 - 1;
    const load = noise(seed, j); // how much ink this bristle picked up
    ctx.strokeStyle = `rgba(${red ? RED : INK}, ${ink * (0.7 + 0.3 * load) * (1 + side * across * 0.75)})`;
    ctx.lineWidth = Math.max(0.9, (widest / bristles) * (1.9 + 0.6 * load));
    ctx.beginPath();
    let down = false;
    for (let i = 0; i <= last; i++) {
      const t = i / (points.length - 1);
      const [x, y, w] = points[i];
      const [ax, ay] = points[Math.max(0, i - 1)];
      const [bx, by] = points[Math.min(points.length - 1, i + 1)];
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const off = (across * w) / 2 + (drift(seed * 7 + j, i * 0.12) - 0.5) * 1.3;
      const spent = dry * (0.12 + 1.05 * t ** 1.4) * (0.75 + 0.5 * Math.abs(across));
      if (drift(seed * 3 + j * 1.7, i * 0.42) * 0.6 + load * 0.4 < spent * 0.85) {
        down = false;
        continue;
      }
      const [px, py] = [x - ((by - ay) / l) * off, y + ((bx - ax) / l) * off];
      if (down) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
      down = true;
    }
    ctx.stroke();
  }
}

/** A closed, rounded shape. */
function fill(ctx: CanvasRenderingContext2D, shape: Point[]): void {
  const at = (i: number) => shape[i % shape.length];
  const between = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  ctx.beginPath();
  ctx.moveTo(...between(at(0), at(1)));
  for (let i = 1; i <= shape.length; i++) ctx.quadraticCurveTo(...at(i), ...between(at(i), at(i + 1)));
  ctx.fill();
}

/** Paint the figure as far as `progress` (0..1). `scale` is canvas pixels per drawing unit. */
export function paintArtist(ctx: CanvasRenderingContext2D, progress: number, scale: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = `rgba(${PAPER}, ${clamp(progress * 6)})`;
  fill(ctx, BODY);
  // Thin ink first, wide and quick; the dark strokes go over it once it has settled.
  const settle = clamp(progress / 0.5) * (WASHES.length + 2);
  WASHES.forEach((wash, i) => {
    const upTo = clamp((settle - i) / 3);
    if (upTo > 0) brush(ctx, wash, 100 + i, upTo);
  });
  // Strokes share the rest of the time by their number, each overlapping the next a little.
  const pace = clamp((progress - 0.22) / 0.78) * (STROKES.length + 1);
  STROKES.forEach((stroke, i) => {
    const upTo = clamp((pace - i) / 2);
    if (upTo > 0) brush(ctx, stroke, i + 1, upTo);
  });
}
