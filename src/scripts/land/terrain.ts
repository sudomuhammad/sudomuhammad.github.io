// The land itself. Every CV passage on the map is a seed at its map position; the shader
// grows the seeds into one height field. The visitor's drops are seeds like any other.
import type { MappedPassage } from '../../data/map';
import type { Gl, Program, Target } from './gl';
import type { Relief } from './sight';
import { approach, clamp, mix, type Point, type Vec3 } from './math';
import { BAKE, EXTENT, MAX_SEEDS } from './shaders';

interface Seed {
  x: number;
  y: number;
  strength: number;
  radius: number;
  /** When it starts to spread, on the stage's clock. */
  born: number;
}

/** Open ground near the middle of the map, kept for the visitor. */
const OPEN_GROUND: Point = [0.5, 0.62];
const MAX_DROPS = 8;
const DROP_RADIUS = 0.21;
const LIGHT_RATE = 6; // per second

/** World scale: portrait screens hold a smaller land. */
export const scaleFor = (tall: boolean) => (tall ? 0.52 : 1);

/** Map position (unit square) to the land. */
export const place = (x: number, y: number, tall: boolean): Point =>
  tall ? [mix(0.32, -0.32, x), mix(0.78, 0.02, y)] : [mix(1.34, -0.34, x), mix(0.7, -0.62, y)];

/** A stable 0..1 number per passage, so peaks differ but never change between visits. */
const variety = (id: number) => (((Math.sin(id * 12.9898) * 43758.5453) % 1) + 1) % 1;

/** The top nearest the middle of a square of heights, weighing height against distance: a slope of the peak next door is no summit. */
function summitIn(near: Float32Array, side: number): number {
  const middle = (side - 1) / 2;
  const height = (x: number, y: number) => near[(y * side + x) * 4];
  let best = middle * side + middle;
  let most = -Infinity;
  for (let y = 2; y < side - 2; y++)
    for (let x = 2; x < side - 2; x++) {
      const z = height(x, y);
      let top = true;
      for (let dy = -2; dy <= 2 && top; dy++) for (let dx = -2; dx <= 2; dx++) if (height(x + dx, y + dy) > z) top = false;
      const score = z * (1 - 0.35 * (Math.hypot(x - middle, y - middle) / middle) ** 2);
      if (top && score > most) [best, most] = [y * side + x, score];
    }
  return best;
}

export class Terrain {
  readonly field: Target;
  /** Summit of each passage, in the order given, then of each drop. Null until measured. */
  summits: Vec3[] | null = null;
  /** The settled land's heights, for working out what can be seen. Null until measured. */
  relief: Relief | null = null;
  /** How many drops the visitor has added. */
  added = 0;
  /** The same land, small enough to read back at once. */
  private readonly coarse: Target;
  private readonly program: Program;
  private seeds: Seed[] = [];
  private drops: Seed[] = [];
  private tall = false;
  private aspect = 1;
  private readonly light = new Float32Array(MAX_SEEDS);
  private readonly lightTarget = new Float32Array(MAX_SEEDS);

  constructor(
    private readonly g: Gl,
    private readonly passages: MappedPassage[],
    private readonly small: boolean,
    private readonly still: boolean,
  ) {
    if (passages.length + MAX_DROPS > MAX_SEEDS) throw new Error(`The land holds ${MAX_SEEDS - MAX_DROPS} passages`);
    this.program = g.screen(BAKE);
    this.field = small ? g.target(920, 640) : g.target(1472, 1024);
    this.coarse = g.target(552, 384);
  }

  /** Lay the land out for a new screen shape. The visitor's own drops come along; ground kept for them is kept again. */
  plant(aspect: number, tall: boolean, now: number): void {
    const u = scaleFor(tall);
    const wider = aspect / this.aspect;
    this.drops = this.added ? this.drops.map((d) => ({ ...d, x: d.x * wider, radius: DROP_RADIUS * u })) : [];
    this.aspect = aspect;
    this.tall = tall;
    this.seeds = this.passages.map((p, i) => {
      const [x, y] = place(p.x, p.y, tall);
      const k = variety(p.id);
      return { x, y, strength: 0.62 + 0.38 * k, radius: (0.185 + 0.07 * k) * u, born: now + 0.2 + i * 0.11 };
    });
    this.summits = this.relief = null;
  }

  /** The middle of a section's peaks. */
  centre(theme: number): Point {
    const own = this.seeds.filter((_, i) => this.passages[i].theme === theme);
    return [own.reduce((n, s) => n + s.x, 0) / own.length, own.reduce((n, s) => n + s.y, 0) / own.length];
  }

  /** The visitor's hill, or the ground kept for it. */
  get visitor(): Point {
    const last = this.drops.length ? this.summits?.at(-1) : undefined;
    return last ? [last[0], last[1]] : place(...OPEN_GROUND, this.tall);
  }

  addDrop(x: number, y: number, now: number): void {
    if (!this.added) this.drops = [];
    this.drops.push({ x, y, strength: 0.8, radius: DROP_RADIUS * scaleFor(this.tall), born: now });
    if (this.drops.length > MAX_DROPS) this.drops.shift();
    this.added++;
    this.summits = this.relief = null;
  }

  /** Light these passages (by index); null lights none in particular. */
  setLit(indices: number[] | null): void {
    this.lightTarget.fill(0);
    indices?.forEach((i) => (this.lightTarget[i] = 1));
  }

  /** Move the light towards its target. True while it is still changing, when the field needs baking again. */
  stepLight(seconds: number): boolean {
    let moving = false;
    const k = this.still ? 1 : approach(LIGHT_RATE, seconds);
    for (let i = 0; i < MAX_SEEDS; i++) {
      const gap = this.lightTarget[i] - this.light[i];
      if (!gap) continue;
      this.light[i] = Math.abs(gap) < 0.01 ? this.lightTarget[i] : this.light[i] + gap * k;
      moving = true;
    }
    return moving;
  }

  bake(warp: Target, now: number, into = this.field): void {
    const { g } = this;
    const { gl } = g;
    const { p, u } = this.program;
    const all = [...this.seeds, ...this.drops];
    const data = new Float32Array(MAX_SEEDS * 4);
    all.forEach((s, i) => data.set([s.x, s.y, s.strength * this.grown(now - s.born), s.radius], i * 4));
    gl.useProgram(p);
    g.into(into);
    g.bind(0, warp.t, u.uW);
    gl.uniform4fv(u.uS, data);
    gl.uniform1fv(u.uL, this.light);
    gl.uniform1i(u.uN, all.length);
    gl.uniform1i(u.uV, this.seeds.length);
    gl.uniform1f(u.uAsp, this.aspect);
    gl.uniform1f(u.uU, scaleFor(this.tall));
    gl.uniform2f(u.uRes, into.w, into.h);
    g.triangle();
  }

  /** Full height, with a hill on the open ground if the visitor added none. Then find every summit. */
  settle(warp: Target, now: number): void {
    if (!this.drops.length) {
      const [x, y] = place(...OPEN_GROUND, this.tall);
      this.drops.push({ x, y, strength: 0.78, radius: DROP_RADIUS * scaleFor(this.tall), born: now });
    }
    for (const s of [...this.seeds, ...this.drops]) s.born = Math.min(s.born, now - 8);
    this.bake(warp, now);
    this.measure(warp);
    this.bake(warp, now, this.coarse);
    this.relief = this.readRelief();
  }

  /** Back on the water: the ground kept for the visitor is open again until they use it. */
  unsettle(): void {
    if (!this.added) this.drops = [];
    this.summits = this.relief = null;
  }

  private readRelief(): Relief {
    const { gl } = this.g;
    const { w, h } = this.coarse;
    const all = new Float32Array(w * h * 4);
    this.g.into(this.coarse);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, all);
    const heights = new Float32Array(w * h).map((_, i) => all[i * 4]);
    return { heights, w, h, extent: EXTENT, scale: scaleFor(this.tall) };
  }

  private grown(age: number): number {
    if (this.still) return 1;
    return age > 0 ? 1 - Math.exp(-age * 1.5) : 0;
  }

  /** Stirring moves the peaks, so read back where each one ended up. */
  private measure(warp: Target): void {
    const { gl } = this.g;
    const moved = new Float32Array(warp.w * warp.h * 4);
    this.g.into(warp);
    gl.readPixels(0, 0, warp.w, warp.h, gl.RGBA, gl.FLOAT, moved);
    const shift = (x: number, y: number): Point => {
      const row = Math.round(clamp(y * 0.5 + 0.5) * (warp.h - 1));
      const k = (row * warp.w + Math.round(clamp((x / this.aspect) * 0.5 + 0.5) * (warp.w - 1))) * 4;
      return [moved[k] || 0, moved[k + 1] || 0];
    };
    const { field } = this;
    const reach = this.small ? 14 : 24;
    const side = reach * 2 + 1;
    const near = new Float32Array(side * side * 4);
    this.g.into(field);
    this.summits = [...this.seeds, ...this.drops].map((s) => {
      let [x, y] = [s.x, s.y];
      for (let k = 0; k < 4; k++) {
        const [dx, dy] = shift(x, y);
        [x, y] = [s.x - dx, s.y - dy];
      }
      const px = Math.round(((x / EXTENT.x) * 0.5 + 0.5) * field.w) - reach;
      const py = Math.round(((y / EXTENT.y) * 0.5 + 0.5) * field.h) - reach;
      gl.readPixels(px, py, side, side, gl.RGBA, gl.FLOAT, near);
      const best = summitIn(near, side);
      return [
        (((px + (best % side) + 0.5) / field.w) * 2 - 1) * EXTENT.x,
        (((py + Math.floor(best / side) + 0.5) / field.h) * 2 - 1) * EXTENT.y,
        near[best * 4],
      ];
    });
  }
}
