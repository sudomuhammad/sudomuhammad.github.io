// The camera's journey: one shot per step of the story. Everything here is in the land's
// own units; where the text sits decides how far the picture moves aside for it.
import type { Step } from '../../data/story';
import { FLAT, RAISED, type Pose, type Shot } from '../land/camera';
import type { Point, Vec3 } from '../land/math';
import type { Rect } from '../land/painter';
import { besideRange, bestAngle, type Relief } from '../land/sight';

export interface Lie {
  /** Portrait screen: text sits under the picture instead of beside it. */
  tall: boolean;
  aspect: number;
  /** World scale (terrain.ts). */
  scale: number;
  centre: (theme: number) => Point;
  /** Summits of a section's named peaks; empty until the land has settled. */
  peaks: (theme: number) => Vec3[];
  relief: Relief | null;
  visitor: Point;
  /** The finished print, and the smaller sheet the artist is working on. */
  sheet: Rect;
  easel: Rect;
}

/** Which side each range is seen from, unless another side shows more of its peaks (sight.ts). */
const YAW: Record<string, number> = { agents: 24, nlp: 30, context: 28, data: -14, eng: -22 };

const flyAt = ([birdX, birdY, birdZ]: Vec3) => ({ birdX, birdY, birdZ });

const shot = (from: Pose, change: Partial<Pose> = {}): Shot => ({ from, to: { ...from, ...change } });

/** The whole land beside (or, on a phone, above) a column of text. */
export function aside({ tall, scale }: Lie): Pose {
  return tall
    ? { ...RAISED, x: 0, y: 0.36, z: 0.1, distance: 2.35, pitch: 22, yaw: -4, right: 0, up: 0.5, birds: 0 }
    : { ...RAISED, x: 0.45, y: 0.05, z: 0.1 * scale, distance: 2.95, pitch: 21, yaw: -5, right: 0.34, up: 0, ...flyAt([0.45, 0.05, 0.5]) };
}

/** Where the finished print is looked at from: straight above, framed by its sheet. */
function printed({ tall, aspect, sheet }: Lie): Pose {
  const zoom = tall ? 0.51 / sheet[2] : Math.max(1.32 / sheet[2], 1.02 / sheet[3]);
  return {
    ...FLAT,
    x: tall ? 0 : 0.45,
    y: tall ? 0.4 : 0.1,
    distance: FLAT.distance * zoom,
    right: sheet[0] / aspect,
    up: sheet[1],
    print: 1,
    ...onSheet(sheet),
  };
}

const onSheet = ([sheetX, sheetY, sheetW, sheetH]: Rect) => ({ sheetX, sheetY, sheetW, sheetH });

export function shotFor(step: Step, lie: Lie): Shot {
  const { tall, scale: u, centre, visitor, relief } = lie;
  const back = tall ? 1.35 : 1;
  switch (step.kind) {
    case 'intro':
      return shot(FLAT);

    case 'chapter': {
      const [x, y] = tall ? [0, 0.35] : [0.45, 0.05];
      const k = tall ? 0.85 : 1;
      const pose = { ...RAISED, x, y, z: 0.1, distance: 2.45 * k, pitch: 19, yaw: -6, right: 0, up: 0.18, ...flyAt([x, y, 0.5 * u]) };
      return shot(pose, { y: y + 0.05, distance: 2.25 * k, pitch: 17, yaw: -2 });
    }

    case 'section': {
      const [x, y] = centre(step.theme.id);
      const start = { ...RAISED, x, y, z: 0.12 * u, distance: 1.7 * u * back, pitch: 14, yaw: YAW[step.theme.key] ?? 0, right: 0, up: tall ? 0.1 : -0.05 };
      const peaks = lie.peaks(step.theme.id);
      if (!relief || !peaks.length) return shot({ ...start, birds: 0 });
      const middle = (k: 0 | 1) => peaks.reduce((n, p) => n + p[k], 0) / peaks.length;
      const near = { ...start, x: middle(0), y: middle(1) };
      const pose = { ...near, ...bestAngle(relief, near, peaks, lie.aspect) };
      // Phones give the sky to the peaks' names, so the birds sit these out.
      const flock = flyAt(besideRange(relief, pose, peaks, lie.aspect));
      return shot({ ...pose, ...flock, birds: tall ? 0 : 1 }, { distance: pose.distance * 0.95, yaw: pose.yaw - Math.sign(pose.yaw) * 2 });
    }

    case 'approach':
    case 'experience':
      return shot(aside(lie), { yaw: 1, distance: aside(lie).distance * 0.97 });

    // Half-way back to a drawing: the contour lines and the mountains they make, together.
    case 'method':
      return shot({ ...aside(lie), pitch: 50, rise: 0.62, ink: 0.3, mist: 0, birds: 0 }, { pitch: 44 });

    case 'yours': {
      const [x, y] = visitor;
      return shot(
        { ...RAISED, x, y, z: 0.11 * u, distance: 1.45 * u * back, pitch: 16, yaw: -10, right: 0, up: 0.08, ...flyAt([x - 0.14 * u, y, 0.36 * u]) },
        { z: 0.12 * u, distance: 1.22 * u * back, pitch: 14, yaw: -3 },
      );
    }

    // Step back, and the mountains are ink on a sheet of paper with someone working at it.
    case 'painter': {
      const [x, y] = visitor;
      const [cx, cy, w] = lie.easel;
      const pose = {
        ...RAISED, x, y, z: 0.1 * u, distance: ((tall ? 1.9 : 3.3) * u) / w, pitch: 17, yaw: -4,
        right: cx / lie.aspect, up: cy + (tall ? 0.03 : 0.1), birds: 0, print: 1, floor: 1, ...onSheet(lie.easel),
      }; // prettier-ignore
      return shot(pose, { distance: pose.distance * 1.04 });
    }

    case 'contact':
      return shot(printed(lie));
  }
}
