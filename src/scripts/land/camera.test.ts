import { describe, expect, it } from 'vitest';
import { FLAT, poseAt, RAISED, toScreen, viewOf, type Pose } from './camera';

const range = (x: number): Pose => ({ ...RAISED, x, y: 0, z: 0.1, distance: 1.5, pitch: 14, yaw: 0, right: 0, up: 0 });
const shots = [FLAT, range(-1), range(1)].map((pose) => ({ from: pose, to: pose }));

describe('poseAt', () => {
  it('shows each step its own shot', () => {
    expect(poseAt(shots, 0.5, 1)).toEqual(FLAT);
    expect(poseAt(shots, 2.5, 1).x).toBe(-1);
    expect(poseAt(shots, 5, 1).x).toBe(1);
  });

  it('arrives without a jump at either end of a move', () => {
    expect(poseAt(shots, 1.0001, 1).distance).toBeCloseTo(FLAT.distance, 3);
    expect(poseAt(shots, 3.9999, 1).x).toBeCloseTo(1, 3);
  });

  it('grows a sheet from its own place, not from the open page before it', () => {
    const sheet: Pose = { ...range(0), print: 1, sheetX: 0.6, sheetW: 0.5, floor: 1 };
    const moving = [range(0), sheet].map((pose) => ({ from: pose, to: pose }));
    const pose = poseAt(moving, 1.3, 1);
    expect([pose.sheetX, pose.sheetW, pose.floor]).toEqual([0.6, 0.5, 1]);
  });

  it('climbs over the land between two ranges', () => {
    expect(poseAt(shots, 3.5, 1).distance).toBeGreaterThan(1.5);
  });
});

describe('toScreen', () => {
  it('matches the page when looking straight down: the land is 2 units high on screen', () => {
    const [x, y] = toScreen(viewOf(FLAT), [0, 1, 0], 1600, 800);
    expect(x).toBeCloseTo(800);
    expect(y).toBeCloseTo(0);
  });

  it('puts the point looked at in the middle, moved by the offset', () => {
    const [x, y] = toScreen(viewOf({ ...range(0.4), right: 0.5 }), [0.4, 0, 0.1], 1000, 800);
    expect(x).toBeCloseTo(750);
    expect(y).toBeCloseTo(400);
  });
});
