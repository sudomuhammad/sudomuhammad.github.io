export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smoothstep: 0 below `from`, 1 above `to`, eased between. */
export const smooth = (from: number, to: number, v: number) => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Ease-in-out with no jolt at either end; used for camera moves. */
export const glide = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** The share of a gap to close this frame, so easing looks the same at any frame rate. */
export const approach = (rate: number, seconds: number) => 1 - Math.exp(-seconds * rate);

export type Point = [x: number, y: number];
export type Vec3 = [x: number, y: number, z: number];
