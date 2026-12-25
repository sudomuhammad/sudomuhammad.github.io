// The water the visitor touches: a small fluid simulation whose only lasting effect is
// `warp`, how far each point has been carried. Over it runs the surface: ripples from the
// cursor and from each drop, which bend the light and pass. The land is grown through that warp, so
// stirring the rings moves the mountains they become.
import type { Gl, Pair, Program, Target } from './gl';
import { ADVECT, DIVERGENCE, FORCES, PRESSURE, PROJECT, SPLAT, TRAIL, WARP, WAVE } from './shaders';

const ROWS = { wide: 192, small: 128 };
const PRESSURE_STEPS = { wide: 20, small: 12 };
const WARP_ROWS = 192;
const TRAIL_ROWS = 96;
const SURFACE_ROWS = { wide: 300, small: 200 };
const WAVE_STEP = 1 / 120; // seconds
const MAX_WAVE_STEPS = 4; // per frame

export class Water {
  private readonly programs: Record<'advect' | 'warp' | 'splat' | 'forces' | 'divergence' | 'pressure' | 'project' | 'trail' | 'wave', Program>;
  private flow!: Pair;
  private pressure!: Pair;
  private divergence!: Target;
  private moved!: Pair;
  private brushed!: Pair;
  private waves!: Pair;
  private waveTime = 0;
  /** The simulation can carry ink; this water carries none. */
  private readonly noInk: Target;
  private aspect = 1;
  private seconds = 0;

  constructor(
    private readonly g: Gl,
    private readonly small: boolean,
  ) {
    this.noInk = g.target(2, 2);
    this.programs = {
      advect: g.screen(ADVECT),
      warp: g.screen(WARP),
      splat: g.screen(SPLAT),
      forces: g.screen(FORCES),
      divergence: g.screen(DIVERGENCE),
      pressure: g.screen(PRESSURE),
      project: g.screen(PROJECT),
      trail: g.screen(TRAIL),
      wave: g.screen(WAVE),
    };
  }

  get warp(): Target {
    return this.moved.a;
  }

  /** Ripples on the surface. */
  get surface(): Target {
    return this.waves.a;
  }

  /** Where the mist has been brushed aside. */
  get trail(): Target {
    return this.brushed.a;
  }

  resize(aspect: number): void {
    const { g } = this;
    this.aspect = aspect;
    g.free(this.flow, this.pressure, this.divergence, this.moved, this.brushed, this.waves);
    const rows = this.small ? ROWS.small : ROWS.wide;
    const size = (h: number): [number, number] => [Math.max(2, Math.round(h * aspect)), h];
    this.flow = g.pair(...size(rows));
    this.pressure = g.pair(...size(rows));
    this.divergence = g.target(...size(rows));
    this.moved = g.pair(...size(WARP_ROWS));
    this.brushed = g.pair(...size(TRAIL_ROWS));
    this.waves = g.pair(...size(this.small ? SURFACE_ROWS.small : SURFACE_ROWS.wide));
  }

  /** Push the water at (x, y), 0..1 from the bottom left. `spread` makes it open outwards, as a drop does. */
  push(x: number, y: number, radius: number, dx: number, dy: number, spread = 0): void {
    const { gl } = this.g;
    this.pass(this.programs.splat, this.flow.b, this.flow.a, null, (u) => {
      gl.uniform2f(u.uPt, x, y);
      gl.uniform1f(u.uR, radius);
      gl.uniform1f(u.uRad, spread);
      gl.uniform4f(u.uC, dx, dy, 0, 0);
    });
    this.flow.flip();
  }

  /** Press the surface down at (x, y), so rings run out from it. */
  touch(x: number, y: number, radius: number, depth: number): void {
    const { gl } = this.g;
    this.pass(this.programs.splat, this.waves.b, this.waves.a, null, (u) => {
      gl.uniform2f(u.uPt, x, y);
      gl.uniform1f(u.uR, radius);
      gl.uniform1f(u.uRad, 0);
      gl.uniform4f(u.uC, -depth, -depth, 0, 0);
    });
    this.waves.flip();
  }

  /** Let the ripples run. Steps are a fixed length, so they travel at one speed on any screen. */
  ripple(seconds: number): void {
    this.waveTime = Math.min(this.waveTime + seconds, WAVE_STEP * MAX_WAVE_STEPS);
    for (; this.waveTime >= WAVE_STEP; this.waveTime -= WAVE_STEP) {
      this.pass(this.programs.wave, this.waves.b, this.waves.a, null);
      this.waves.flip();
    }
  }

  /** Brush the mist aside at (x, y); the path closes again over a few seconds. */
  brush(x: number, y: number, amount: number, seconds: number): void {
    const { gl } = this.g;
    this.pass(this.programs.trail, this.brushed.b, this.brushed.a, null, (u) => {
      gl.uniform2f(u.uPt, x, y);
      gl.uniform1f(u.uAmt, amount);
      gl.uniform1f(u.uFade, Math.exp(-seconds * 0.24));
    });
    this.brushed.flip();
  }

  step(seconds: number, time: number): void {
    const { gl } = this.g;
    const p = this.programs;
    this.seconds = seconds;
    this.pass(p.forces, this.flow.b, this.flow.a, this.noInk, (u) => {
      gl.uniform1f(u.uT, time);
      gl.uniform1f(u.uCalm, 1);
    });
    this.flow.flip();
    this.pass(p.divergence, this.divergence, this.flow.a, null);
    for (let i = 0; i < (this.small ? PRESSURE_STEPS.small : PRESSURE_STEPS.wide); i++) {
      this.pass(p.pressure, this.pressure.b, this.pressure.a, this.divergence);
      this.pressure.flip();
    }
    this.pass(p.project, this.flow.b, this.flow.a, this.pressure.a);
    this.flow.flip();
    this.pass(p.advect, this.flow.b, this.flow.a, this.flow.a, (u) => gl.uniform1f(u.uFade, 1));
    this.flow.flip();
    this.pass(p.warp, this.moved.b, this.moved.a, this.flow.a);
    this.moved.flip();
  }

  private pass(prog: Program, out: Target, a: Target, d: Target | null, set?: (u: Program['u']) => void): void {
    const { g } = this;
    const { gl } = g;
    const { u } = prog;
    gl.useProgram(prog.p);
    g.into(out);
    g.bind(0, a.t, u.uA);
    if (d) g.bind(1, d.t, u.uD);
    gl.uniform2f(u.uPx, 1 / out.w, 1 / out.h);
    gl.uniform1f(u.uAsp, this.aspect);
    gl.uniform1f(u.uDt, this.seconds);
    set?.(u);
    g.triangle();
  }
}
