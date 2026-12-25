import { describe, expect, it } from 'vitest';
import { RAISED, toScreen, viewOf, type Pose } from './camera';
import type { Vec3 } from './math';
import { besideRange, bestAngle, againstSky, canSee, visiblePoint, type Relief } from './sight';

const extent = { x: 1, y: 1 };
const [w, h] = [200, 200];
const cone = (x: number, y: number, [px, py, height]: Vec3) => Math.max(0, height - Math.hypot(x - px, y - py) * 1.6);

/** A small peak with a big one just in front of it, as seen from the south. */
const small: Vec3 = [0, 0.2, 0.2];
const big: Vec3 = [0, -0.2, 0.5];
const heights = new Float32Array(w * h).map((_, i) => {
  const [x, y] = [(((i % w) + 0.5) / w) * 2 - 1, ((Math.floor(i / w) + 0.5) / h) * 2 - 1];
  return Math.max(cone(x, y, small), cone(x, y, big));
});
const relief: Relief = { heights, w, h, extent, scale: 1 };
const south: Pose = { ...RAISED, x: 0, y: 0.2, z: 0.1, distance: 1.6, pitch: 14, yaw: 0 };

describe('sight', () => {
  it('knows a peak behind a bigger one is hidden', () => {
    const { position } = viewOf(south);
    expect(canSee(relief, position, big)).toBe(true);
    expect(canSee(relief, position, small)).toBe(false);
  });

  it('tells sky from land behind a point', () => {
    const { position } = viewOf(south);
    expect(againstSky(relief, position, [0, -0.2, 0.55])).toBe(true);
    expect(againstSky(relief, position, [0, -0.6, 0.1])).toBe(false);
  });

  it('ends a hidden peak’s line on the ridge that hides it', () => {
    const { position } = viewOf(south);
    expect(visiblePoint(relief, position, big)).toBe(big);
    const point = visiblePoint(relief, position, small);
    expect(point[2]).toBeGreaterThan(small[2]);
    expect(canSee(relief, position, point)).toBe(true);
  });

  it('turns the camera until the hidden peak shows', () => {
    const turned = { ...south, ...bestAngle(relief, south, [small], 1.6) };
    expect(canSee(relief, viewOf(turned).position, small)).toBe(true);
  });

  it('flies the birds next to the range, in clear sky', () => {
    const peaks: Vec3[] = [big];
    const at = besideRange(relief, south, peaks, 1.6);
    expect(againstSky(relief, viewOf(south).position, at)).toBe(true);
    expect(Math.min(...peaks.map((p) => Math.abs(at[0] - p[0])))).toBeLessThan(0.6);
    // Below the names, which stand above the highest peak.
    const height = (p: Vec3) => toScreen(viewOf(south), p, 1.6, 1)[1];
    expect(height(at)).toBeGreaterThan(height(peaks[0]));
  });
});
