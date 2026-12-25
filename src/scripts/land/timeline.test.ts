import { describe, expect, it } from 'vitest';
import { heldTime, storyTime } from './timeline';

// Two steps of different lengths, a screen (800) of travel between them.
const spans = [
  { top: 0, hold: 400 },
  { top: 1200, hold: 200 },
];

describe('storyTime', () => {
  it('holds a step while its text is pinned and travels between steps', () => {
    expect(storyTime(0, spans)).toBe(0);
    expect(storyTime(200, spans)).toBe(0.5);
    expect(storyTime(400, spans)).toBe(1);
    expect(storyTime(800, spans)).toBe(1.5);
    expect(storyTime(1200, spans)).toBe(2);
    expect(storyTime(1300, spans)).toBe(2.5);
  });

  it('stays on the first and last pictures past either end', () => {
    expect(storyTime(-50, spans)).toBe(0);
    expect(storyTime(9999, spans)).toBe(3);
  });

  it('never runs backwards as the page scrolls down', () => {
    let last = -1;
    for (let y = 0; y <= 1500; y += 25) {
      const t = storyTime(y, spans);
      expect(t).toBeGreaterThanOrEqual(last);
      last = t;
    }
  });
});

describe('heldTime', () => {
  it('cuts to the nearer step instead of travelling', () => {
    expect(heldTime(2.3)).toBe(2.5);
    expect(heldTime(1.2)).toBe(0.5);
    expect(heldTime(1.8)).toBe(2.5);
  });
});
