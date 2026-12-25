// Where the camera is and how the land is drawn from there. Pure numbers, so the journey
// can be described and tested without a screen.
import { clamp, glide, mix, smooth, type Point, type Vec3 } from './math';

/** Tangent of half the vertical field of view; also written into the shaders. */
const LENS = 0.364;
/** Straight above, at the height where the land's units match the screen's. */
export const OVERHEAD = 1 / LENS;

/** One complete picture: what the camera looks at, from where, and how far the land has become mountains. */
export interface Pose {
  /** The point looked at. */
  x: number;
  y: number;
  z: number;
  distance: number;
  /** Degrees down from the horizon; 90 is straight above. */
  pitch: number;
  /** Degrees round to the right. */
  yaw: number;
  /** Moves the picture on screen, -1..1, to leave room for text. */
  right: number;
  up: number;
  /** 0 flat, 1 full height. */
  rise: number;
  /** 0 contour rings, 1 brushwork. */
  ink: number;
  mist: number;
  /** 0 the open page, 1 a finished sheet on a dark tray. */
  print: number;
  birds: number;
  /** Where on the land they fly. */
  birdX: number;
  birdY: number;
  birdZ: number;
  /** What the finished sheet lies on: 0 a dark tray, 1 pale paper. */
  floor: number;
  /** The sheet: centre and half-size, in screen units (painter.ts, Rect). Only matters with `print`. */
  sheetX: number;
  sheetY: number;
  sheetW: number;
  sheetH: number;
}

/** Each step holds between two poses, so the picture never quite stops while its text is up. */
export interface Shot {
  from: Pose;
  to: Pose;
}

export const FLAT: Pose = {
  x: 0, y: 0, z: 0, distance: OVERHEAD, pitch: 90, yaw: 0, right: 0, up: 0, rise: 0, ink: 0, mist: 0, print: 0, birds: 0, birdX: 0, birdY: 0, birdZ: 0.4, floor: 0, sheetX: 0, sheetY: 0, sheetW: 1, sheetH: 1,
}; // prettier-ignore

const SHEET = ['floor', 'sheetX', 'sheetY', 'sheetW', 'sheetH'] as const;
const FLOCK = ['birdX', 'birdY', 'birdZ'] as const;
const CAMERA = ['x', 'y', 'z', 'distance', 'pitch', 'yaw', 'right', 'up', ...FLOCK, ...SHEET] as const;

export const RAISED = { ...FLAT, rise: 1, ink: 1, mist: 1, print: 0, birds: 1 };

/** A picture without a sheet, or without birds, has no place for them to move from, so it borrows the other's. */
function sharePlaces(a: Pose, b: Pose): [Pose, Pose] {
  const lend = (keys: readonly (keyof Pose)[], to: Pose, from: Pose) => ({ ...to, ...Object.fromEntries(keys.map((k) => [k, from[k]])) });
  for (const [has, keys] of [['print', SHEET], ['birds', FLOCK]] as const) {
    if (!a[has] && b[has]) a = lend(keys, a, b);
    else if (a[has] && !b[has]) b = lend(keys, b, a);
  }
  return [a, b];
}

// When, within a move, each part of the picture changes: the rings lift before they turn to
// ink, and the mist comes last. Going back to paper, the mist clears first.
const WHEN: Record<'rise' | 'ink' | 'mist' | 'print' | 'birds', { more: Point; less: Point }> = {
  rise: { more: [0.1, 0.94], less: [0.15, 0.9] },
  ink: { more: [0.2, 0.84], less: [0.3, 0.9] },
  mist: { more: [0.32, 0.91], less: [0, 0.52] },
  print: { more: [0.37, 1], less: [0, 0.6] },
  birds: { more: [0.47, 0.81], less: [0, 0.45] },
};

/** `t` of the way from one pose to another. The camera glides; everything else has its moment. */
export function between(from: Pose, to: Pose, t: number): Pose {
  const [a, b] = sharePlaces(from, to);
  const e = glide(clamp(t));
  const pose = { ...a };
  for (const k of CAMERA) pose[k] = mix(a[k], b[k], e);
  for (const k of Object.keys(WHEN) as (keyof typeof WHEN)[]) {
    const [start, end] = b[k] > a[k] ? WHEN[k].more : WHEN[k].less;
    pose[k] = mix(a[k], b[k], smooth(start, end, t));
  }
  return pose;
}

/** Everything eased together, for blends that aren't part of the journey. */
export function blend(from: Pose, to: Pose, t: number): Pose {
  const [a, b] = sharePlaces(from, to);
  const pose = { ...a };
  for (const k of Object.keys(a) as (keyof Pose)[]) pose[k] = mix(a[k], b[k], t);
  return pose;
}

/** The picture at a story time (see timeline.ts): even spans hold a shot, odd spans travel. */
export function poseAt(shots: Shot[], time: number, scale: number): Pose {
  const span = clamp(Math.floor(time), 0, shots.length * 2 - 1);
  const t = clamp(time - span);
  const shot = shots[span >> 1];
  if (span % 2 === 0) return blend(shot.from, shot.to, t);
  const next = shots[(span >> 1) + 1];
  if (!next) return shot.to;
  const pose = between(shot.to, next.from, t);
  // Crossing from one range to another, climb a little over what lies between.
  const crossing = Math.min(shot.to.rise, next.from.rise) * Math.sin(Math.PI * t);
  if (shot.to.rise === 1 && next.from.rise === 1) {
    pose.distance += 0.42 * scale * crossing;
    pose.pitch += 7 * crossing;
  }
  return pose;
}

export interface View {
  position: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
  offset: Point;
}

const RADIANS = Math.PI / 180;

/** `sway` turns the camera a few degrees, so it breathes. */
export function viewOf(pose: Pose, sway = 0): View {
  const pitch = pose.pitch * RADIANS;
  const yaw = (pose.yaw + sway * (1 - pose.pitch / 90)) * RADIANS;
  const [cp, sp, cy, sy] = [Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)];
  const forward: Vec3 = [sy * cp, cy * cp, -sp];
  return {
    position: [
      pose.x - forward[0] * pose.distance,
      pose.y - forward[1] * pose.distance,
      pose.z - forward[2] * pose.distance,
    ],
    forward,
    right: [cy, -sy, 0],
    up: [sy * sp, cy * sp, cp],
    offset: [pose.right, pose.up],
  };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A point on the land to css pixels. */
export function toScreen(view: View, point: Vec3, width: number, height: number): Point {
  const d: Vec3 = [point[0] - view.position[0], point[1] - view.position[1], point[2] - view.position[2]];
  const z = dot(d, view.forward) * LENS;
  return [
    ((dot(d, view.right) / ((width / height) * z) + view.offset[0]) * 0.5 + 0.5) * width,
    (0.5 - (dot(d, view.up) / z + view.offset[1]) * 0.5) * height,
  ];
}
