import { describe, expect, it } from 'vitest';
import { arrange, leader } from './labels';

const bounds = { left: 10, right: 390, top: 60, gap: 10, rowHeight: 30 };
const names = [300, 80, 95, 110, 200, 205].map((x, i) => ({ peak: [x, 200 + i] as [number, number], width: 90 }));

describe('arrange', () => {
  const { at, rows } = arrange(names, bounds);

  it('never overlaps two names', () => {
    expect(rows).toBe(2);
    for (let i = 0; i < at.length; i++)
      for (let j = i + 1; j < at.length; j++)
        if (at[i][1] === at[j][1]) expect(Math.abs(at[i][0] - at[j][0])).toBeGreaterThanOrEqual(90);
  });

  it('keeps every name inside the bounds', () => {
    for (const [x, y] of at) {
      expect(x).toBeGreaterThanOrEqual(bounds.left);
      expect(x + 90).toBeLessThanOrEqual(bounds.right + 0.001);
      expect(y).toBeGreaterThanOrEqual(bounds.top);
    }
  });

  it('puts a lone name over its peak', () => {
    expect(arrange([{ peak: [200, 300], width: 100 }], bounds).at[0][0]).toBe(150);
  });

  it('copes with nothing to name', () => {
    expect(arrange([], bounds)).toEqual({ at: [], rows: 0 });
  });
});

describe('leader', () => {
  it('draws nothing when the name already reaches the peak', () => {
    expect(leader([10, 100], [10, 90])).toBe('');
  });

  it('keeps every name on screen when long and short names would share rows unevenly', () => {
    const widths = [150, 70, 130, 140, 110, 120, 160];
    const many = widths.map((width, i) => ({ peak: [40 + i * 45, 300] as [number, number], width }));
    const { at } = arrange(many, { left: 10, right: 365, top: 80, gap: 6, rowHeight: 34 });
    at.forEach(([x], i) => {
      expect(x).toBeGreaterThanOrEqual(10 - 0.01);
      expect(x + widths[i]).toBeLessThanOrEqual(365.01);
    });
  });
});
