// What can be seen from where. Peaks stand in front of one another, so the camera looks for
// the side of a range that shows its own, and a name's line stops where its peak goes out of sight.
import { toScreen, viewOf, type Pose } from './camera';
import { clamp, type Point, type Vec3 } from './math';

/** Heights on a grid over the land, `w` by `h`, covering -extent..extent. */
export interface Relief {
  heights: Float32Array;
  w: number;
  h: number;
  extent: { x: number; y: number };
  /** World scale (terrain.ts). */
  scale: number;
}

const STEP = 0.011;
/** Skip the peak's own rock, and forgive the grid for being coarser than the drawing. */
const START = 0.045;
const SLACK = 0.012;

export function heightAt({ heights, w, h, extent }: Relief, x: number, y: number): number {
  const gx = clamp((x / extent.x) * 0.5 + 0.5) * w - 0.5;
  const gy = clamp((y / extent.y) * 0.5 + 0.5) * h - 0.5;
  const [ix, iy] = [clamp(Math.floor(gx), 0, w - 2), clamp(Math.floor(gy), 0, h - 2)];
  const [fx, fy] = [clamp(gx - ix), clamp(gy - iy)];
  const k = iy * w + ix;
  return (heights[k] * (1 - fx) + heights[k + 1] * fx) * (1 - fy) + (heights[k + w] * (1 - fx) + heights[k + w + 1] * fx) * fy;
}

/** Does anything stand between the camera and this point? */
export function canSee(relief: Relief, from: Vec3, to: Vec3): boolean {
  const { scale } = relief;
  const [dx, dy, dz] = [from[0] - to[0], from[1] - to[1], from[2] - to[2]];
  const length = Math.hypot(dx, dy, dz);
  const top = 0.72 * scale; // nothing on the land is higher
  for (let d = START * scale; d < length; d += STEP * scale) {
    const t = d / length;
    const z = to[2] + dz * t;
    if (z > top) return true;
    if (heightAt(relief, to[0] + dx * t, to[1] + dy * t) > z + SLACK * scale) return false;
  }
  return true;
}

/** Is there only sky behind this point, all the way to the far edge of the land? */
export function againstSky(relief: Relief, from: Vec3, at: Vec3): boolean {
  const { scale, extent } = relief;
  const away: Vec3 = [at[0] - from[0], at[1] - from[1], at[2] - from[2]];
  const length = Math.hypot(...away);
  const across = 2 * Math.hypot(extent.x, extent.y);
  for (let d = START * scale; d < across; d += STEP * 1.5 * scale) {
    const t = d / length;
    const [x, y, z] = [at[0] + away[0] * t, at[1] + away[1] * t, at[2] + away[2] * t];
    if (Math.abs(x) > extent.x || Math.abs(y) > extent.y || z < 0) return true;
    if (heightAt(relief, x, y) > z) return false;
  }
  return true;
}

/** The peak itself, or the point on the ridge in front of it where it goes out of sight. */
export function visiblePoint(relief: Relief, from: Vec3, peak: Vec3): Vec3 {
  if (canSee(relief, from, peak)) return peak;
  const step = 0.006 * relief.scale;
  for (let z = peak[2] + step; z < peak[2] + relief.scale; z += step) {
    const point: Vec3 = [peak[0], peak[1], z];
    if (canSee(relief, from, point)) return point;
  }
  return peak;
}

/**
 * How well a pose shows these peaks: seen, inside the frame, side by side, and standing against
 * the sky. Looking is slow, so a pose that couldn't beat `atLeast` even with a clear view isn't looked at.
 */
export function showing(relief: Relief, pose: Pose, peaks: Vec3[], aspect: number, atLeast = -Infinity): number {
  const view = viewOf(pose);
  const on = peaks.map((p) => toScreen(view, p, aspect, 1));
  // Names need width: peaks spread across the frame keep their lines short.
  const xs = on.map((p) => p[0]);
  const spread = 0.6 * clamp((Math.max(...xs) - Math.min(...xs)) / Math.max(0.9, peaks.length * 0.19));
  // Names take the sky: one row on a wide screen, up to three on a phone.
  const sky = aspect < 1 ? 0.29 : 0.17;
  const apart = on.map(([x, y], i) => {
    const framed = x > 0.07 * aspect && x < 0.93 * aspect && y > sky && y < 0.6;
    return framed ? 0.5 * clamp(Math.min(1, ...xs.filter((_, j) => j !== i).map((other) => Math.abs(other - x))) / 0.1) : null;
  });
  let score = spread + apart.reduce((n: number, a) => n + (a === null ? 0 : 1.5 + a), 0) / peaks.length;
  for (let i = 0; i < peaks.length && score > atLeast; i++) {
    const [x, y, z] = peaks[i];
    const a = apart[i];
    if (a === null) continue;
    if (!canSee(relief, view.position, peaks[i])) score -= (1.5 + a) / peaks.length;
    else if (!againstSky(relief, view.position, [x, y, z + 0.02 * relief.scale])) score -= 0.5 / peaks.length;
  }
  return score;
}

const TURNS = Array.from({ length: 45 }, (_, i) => -132 + i * 6);
const TILTS = [14, 18, 22, 26];
const NEARER = [1, 0.88, 0.77, 0.67];

/** Turn, tilt and close in until the most of its peaks show, staying near where it started when it can. */
export function bestAngle(relief: Relief, from: Pose, peaks: Vec3[], aspect: number): Pick<Pose, 'yaw' | 'pitch' | 'distance'> {
  let best = { yaw: from.yaw, pitch: from.pitch, distance: from.distance };
  let most = -Infinity;
  for (const pitch of TILTS)
    for (const yaw of TURNS)
      for (const near of NEARER) {
        const angle = { yaw, pitch, distance: from.distance * near };
        const cost = Math.abs(yaw - from.yaw) * 0.0025 + (pitch - TILTS[0]) * 0.012 + (1 - near) * 0.3;
        const score = showing(relief, { ...from, ...angle }, peaks, aspect, most + cost) - cost;
        if (score > most) [best, most] = [angle, score];
      }
  return best;
}

/** Open air beside a range, lower than the names above its peaks: where its birds fly. */
export function besideRange(relief: Relief, pose: Pose, peaks: Vec3[], aspect: number): Vec3 {
  const { scale } = relief;
  const view = viewOf(pose);
  const screen = (p: Vec3): Point => {
    const [x, y] = toScreen(view, p, aspect, 1);
    return [x / aspect, y];
  };
  const on = peaks.map(screen);
  const highest = Math.min(...on.map((p) => p[1]));
  const xs = on.map((p) => p[0]);
  const move = ([x, y, z]: Vec3, out: number, up: number): Vec3 => [x + view.right[0] * out, y + view.right[1] * out, z + up];
  let best = peaks[0];
  let most = -Infinity;
  for (const side of [-1, 1]) {
    const edge = peaks[xs.indexOf(side < 0 ? Math.min(...xs) : Math.max(...xs))];
    for (const out of [0.26, 0.34, 0.42, 0.52])
      for (const up of [-0.08, -0.02, 0.04, 0.1, 0.16]) {
        const at = move(edge, side * out * scale, up * scale);
        const flock = [-0.2, -0.1, 0, 0.1, 0.2].map((x) => move(at, x * scale, 0));
        const [, y] = screen(at);
        const ends = [-0.24, 0.24].map((x) => screen(move(at, x * scale, 0))[0]);
        const clear = flock.filter((p) => againstSky(relief, view.position, p) && canSee(relief, view.position, p)).length / flock.length;
        const score = clear - out * 0.7 - (y < highest + 0.07 ? 1 : 0) - (y > 0.52 ? 1 : 0) - (ends[0] < 0.03 || ends[1] > 0.97 ? 1 : 0);
        if (score > most) [best, most] = [at, score];
      }
  }
  return best;
}
