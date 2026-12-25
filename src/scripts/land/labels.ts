// Places the names of peaks in tidy rows above them, in the peaks' own order, so names
// never cover each other and the lines down to the peaks don't cross.
import { clamp, type Point } from './math';

export interface Named {
  /** The summit, in css pixels. */
  peak: Point;
  width: number;
}

export interface Bounds {
  left: number;
  right: number;
  top: number;
  gap: number;
  rowHeight: number;
  /** Top of the land on screen, if something unnamed stands higher than the named peaks. */
  skyline?: number;
}

export interface Placed {
  /** Top left of each name, in the order given. */
  at: Point[];
  rows: number;
}

/** Clear air between the lowest row of names and the highest summit. */
const AIR = 48;

export function arrange(names: Named[], { left, right, top, gap, rowHeight, skyline = Infinity }: Bounds): Placed {
  if (!names.length) return { at: [], rows: 0 };
  const order = names.map((_, i) => i).sort((a, b) => names[a].peak[0] - names[b].peak[0]);
  const inRow = (r: number, rows: number) => order.filter((_, i) => i % rows === r);
  const wide = (row: number[]) => row.reduce((n, i) => n + names[i].width + gap, -gap);
  // As few rows as hold every name: sharing them out in turn can leave one row longer than the rest.
  let rows = 1;
  while (rows < names.length && Array.from({ length: rows }, (_, r) => wide(inRow(r, rows))).some((w) => w > right - left)) rows++;
  const highest = Math.min(skyline, ...names.map((n) => n.peak[1]));
  const first = Math.max(top, highest - AIR - rowHeight * rows);
  const at: Point[] = names.map(() => [0, 0]);

  for (let r = 0; r < rows; r++) {
    const row = inRow(r, rows);
    // Start each name over its peak, then push neighbours apart from both ends.
    let x = left;
    for (const i of row) {
      at[i] = [Math.max(x, names[i].peak[0] - names[i].width / 2), first + r * rowHeight];
      x = at[i][0] + names[i].width + gap;
    }
    let end = right;
    for (const i of [...row].reverse()) {
      at[i][0] = Math.min(at[i][0], end - names[i].width);
      end = at[i][0] - gap;
    }
    // Centre the row over its peaks as far as the edges allow.
    const drift = row.reduce((n, i) => n + names[i].peak[0] - (at[i][0] + names[i].width / 2), 0) / row.length;
    const last = row[row.length - 1];
    const room: Point = [Math.min(0, left - at[row[0]][0]), Math.max(0, right - at[last][0] - names[last].width)];
    for (const i of row) at[i][0] += clamp(drift, ...room);
  }
  return { at, rows };
}

/** A curved line from under a name to its summit, through the sky and down from above so it crosses no other slope; nothing if the name already reaches it. */
export function leader([x, y]: Point, [px, py]: Point): string {
  if (py - 3 <= y) return '';
  const n = (v: number) => v.toFixed(1);
  return `M${n(x)} ${n(y)}Q${n(x + (px - x) * 0.85)} ${n(y + (py - 3 - y) * 0.16)} ${n(px)} ${n(py - 3)}`;
}
