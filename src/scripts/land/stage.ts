// The land behind the story. Owns the frame loop and everything drawn over the canvas that
// has to follow it: names of peaks, the opened mountain, the answer to a question.
import { modelFor, shortName } from '../../data/land';
import type { MappedPassage } from '../../data/map';
import type { Step } from '../../data/story';
import { aside, shotFor, type Lie } from '../story/scenes';
import { blend, FLAT, poseAt, toScreen, viewOf, type Pose, type Shot, type View } from './camera';
import { ARTIST, paintArtist } from './artist';
import { Gl } from './gl';
import { arrange, leader } from './labels';
import { approach, clamp, mix, smooth, type Point, type Vec3 } from './math';
import { openModel, type Tick } from './models';
import { visiblePoint } from './sight';
import { Painter, type Rect } from './painter';
import { scaleFor, Terrain } from './terrain';
import { heldTime, storyTime, type Span } from './timeline';
import { Water } from './water';

/** A step of the story and the elements it is made of. */
export interface StepView {
  step: Step;
  el: HTMLElement;
  panel: HTMLElement;
  /** Buttons that name this step's peaks, with the passage each belongs to. */
  peaks: { button: HTMLButtonElement; passage: number }[];
}

interface Options {
  canvas: HTMLCanvasElement;
  passages: MappedPassage[];
  steps: StepView[];
  /** The layer over the canvas (LandOverlay.astro). */
  overlay: HTMLElement;
  topbar: HTMLElement;
  /** The visitor added a drop: how many so far. */
  onDrops: (count: number) => void;
  /** Drawing failed or is too slow to be worth it: show the still version instead. */
  onGiveUp: (reason: string) => void;
}

// Sharpness steps down, in this order, on screens that can't keep up. Device pixels per css pixel.
const SHARPNESS = { wide: [1.6, 1.25, 1, 0.8], small: [1.4, 1.1, 0.9, 0.7] };
const MAX_PIXELS = 3.6e6;
const SLOW_FRAME = 1 / 42; // seconds, averaged over a stretch
const HOPELESS_FRAME = 1 / 14;
const STRETCH = 50; // frames
const SCROLL_CLOSES = 60; // px of scrolling that closes an opened mountain
// The artist's height on screen, as a share of the screen's.
const ARTIST_HEIGHT = { wide: 0.62, tall: 0.3 };
const MODEL_VIEW = 0.94; // the sketch's square, as a share of the clearing it sits in

export class LandStage {
  private readonly g: Gl;
  private readonly water: Water;
  private readonly terrain: Terrain;
  private readonly painter: Painter;
  private readonly small = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
  private readonly reduce = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly still = this.reduce.matches;
  private readonly indexOf: Map<number, number>;

  private width = 1;
  private height = 1;
  private aspect = 0;
  private sharpness = 0;
  private frames: number[] = [];
  /** Seconds a frame took before sharpness was first lowered, and whether lowering it proved pointless. */
  private before = 0;
  private capped = false;
  private spans: Span[] = [];
  private shots: Shot[] = [];
  private sheet: Rect = [0, 0, 1, 1];
  private easel: Rect = [0, 0, 1, 1];
  private opening: Point = [0, 0];
  private openRadius = 0.7;

  private clock = 10;
  private last = 0;
  private time = 0;
  private stopped = false;
  /** Aborted when the stage stops, which takes every listener with it. */
  private readonly listening = new AbortController();
  private pose: Pose = FLAT;
  private view: View = viewOf(FLAT);

  /** The opened peak, as an index into the passages, and how far the camera has gone in. */
  private open: number | null = null;
  private closing = false;
  private focus = 0;
  private openedAt = 0;
  private opener: HTMLButtonElement | null = null;
  /** Focus is going back to the opener, which the visitor may have scrolled away from: leave the page where it is. */
  private handingBack = false;
  private tick: Tick | null = null;
  private cardBox: Rect = [0, 0, 0, 0];

  private lit: number[] | null = null;
  private dim = 0;
  /** How far the other ranges stand back while one is being read. */
  private recede = 0;
  /** The ask panel is open, and how far the picture has moved over for it. */
  private asking = false;
  private aside = 0;
  private question: { matches: number[]; from: Point; since: number } | null = null;

  private readonly pointer = { x: 0.5, y: 0.5, dx: 0, dy: 0 };
  private readonly ui: Record<'card' | 'title' | 'source' | 'text' | 'controls' | 'note' | 'status' | 'back' | 'names' | 'seal', HTMLElement>;
  private readonly inside: SVGSVGElement;
  private readonly artist: HTMLCanvasElement;
  /** What the artist's canvas shows now, so it is only repainted when that changes. */
  private artistDrawn = '';
  private readonly leaders: SVGPathElement;
  private readonly links: SVGPathElement;
  private readonly drop: SVGCircleElement;
  private readonly ripple: SVGCircleElement;
  private readonly names = new Map<number, HTMLElement>();

  constructor(private readonly options: Options) {
    const { canvas, overlay, passages } = options;
    this.g = new Gl(canvas);
    this.water = new Water(this.g, this.small);
    this.terrain = new Terrain(this.g, passages, this.small, this.still);
    this.painter = new Painter(this.g, this.small);
    this.indexOf = new Map(passages.map((p, i) => [p.id, i]));

    const part = <T extends Element = HTMLElement>(name: string) => overlay.querySelector<T>(`[data-${name}]`)!;
    this.ui = {
      card: part('card'), title: part('title'), source: part('source'), text: part('text'), controls: part('controls'),
      note: part('note'), status: part('status'), back: part('back'), names: part('names'), seal: part('seal'),
    }; // prettier-ignore
    this.inside = part<SVGSVGElement>('inside');
    this.artist = part<HTMLCanvasElement>('artist');
    this.leaders = part<SVGPathElement>('leaders');
    this.links = part<SVGPathElement>('links');
    this.drop = part<SVGCircleElement>('drop');
    this.ripple = part<SVGCircleElement>('ripple');

    this.fit();
    this.listen();
    // Tells the page the land has started, even in a background tab, where no frame is drawn yet.
    document.documentElement.dataset.tone = 'light';
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------------ public API

  light(ids: number[] | null): void {
    this.lit = ids && this.indices(ids);
    this.relight();
  }

  /** Show a question as a drop that falls beside its matches; null clears it. */
  ask(ids: number[] | null, from: { x: number; y: number } = { x: this.width / 2, y: this.height }): void {
    const matches = ids ? this.indices(ids) : [];
    this.question = matches.length ? { matches, from: [from.x, from.y], since: this.clock } : null;
    this.relight();
  }

  /** Light a question's matches, whatever a card points at, or the range being read. */
  private relight(): void {
    const own = this.options.steps[this.reading.index].peaks.map((p) => this.indexOf.get(p.passage)!);
    this.terrain.setLit(this.question?.matches ?? this.lit ?? (own.length ? own : null));
  }

  /** Make room for the ask panel, wherever in the story the visitor is. */
  setAsking(open: boolean): void {
    this.asking = open;
    if (open) this.close();
    else this.ask(null);
  }

  /** The finished print as a PNG, stamped with initials. */
  async print(initials: string): Promise<Blob> {
    const pose = this.shots.at(-1)!.to;
    this.paint({ ...pose, print: 1 }, 0);
    const [cx, cy, w, h] = this.sheet;
    const unit = this.options.canvas.height / 2;
    const source = { x: (cx - w + this.aspect) * unit + 3, y: (1 - cy - h) * unit + 3, w: w * 2 * unit - 6, h: h * 2 * unit - 6 };
    const scale = Math.max(1, 2000 / Math.max(source.w, source.h));
    const sheet = Object.assign(document.createElement('canvas'), { width: source.w * scale, height: source.h * scale });
    const ctx = sheet.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.options.canvas, source.x, source.y, source.w, source.h, 0, 0, sheet.width, sheet.height);

    const z = Math.min(sheet.width, sheet.height) * 0.12;
    const css = getComputedStyle(document.documentElement);
    ctx.translate(z * 0.5, sheet.height - z * 1.5);
    ctx.rotate(-0.05);
    ctx.fillStyle = css.getPropertyValue('--shu').trim();
    ctx.beginPath();
    ctx.roundRect(0, 0, z, z, z * 0.08);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = css.getPropertyValue('--on-shu').trim();
    ctx.lineWidth = z * 0.025;
    ctx.beginPath();
    ctx.roundRect(z * 0.08, z * 0.08, z * 0.84, z * 0.84, z * 0.05);
    ctx.stroke();
    ctx.font = `700 ${z * 0.42}px ${css.getPropertyValue('--sans')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, z / 2, z * 0.53);
    return new Promise((resolve, reject) => sheet.toBlob((b) => (b ? resolve(b) : reject(new Error('No image'))), 'image/png'));
  }

  // ------------------------------------------------------------------ opening a mountain

  openPeak(passage: MappedPassage, opener: HTMLButtonElement): void {
    const { ui } = this;
    this.open = this.indexOf.get(passage.id)!;
    this.closing = false;
    this.opener = opener;
    this.openedAt = scrollY;
    ui.title.textContent = passage.title;
    ui.source.textContent = passage.source === passage.title ? '' : passage.source;
    ui.text.textContent = passage.text;
    ui.status.textContent = '';
    ui.controls.replaceChildren();
    const model = modelFor(passage.title);
    this.inside.setAttribute('aria-label', `A sketch of how this works: ${passage.title}`);
    this.tick = model ? openModel(model, { svg: this.inside, controls: ui.controls, now: () => performance.now() / 1000, still: this.still }) : null;
    this.inside.style.display = model ? '' : 'none';
    ui.note.hidden = !model;
    ui.card.hidden = false;
    ui.card.dataset.open = 'true';
    this.cardBox = this.rectOf(ui.card, true);
    ui.back.focus({ preventScroll: true });
  }

  private close(): void {
    if (this.open === null || this.closing) return;
    this.closing = true;
    this.ui.card.dataset.open = 'false';
    if (!this.ui.card.contains(document.activeElement)) return;
    this.handingBack = true;
    this.opener?.focus({ preventScroll: true });
    this.handingBack = false;
  }

  private closed(): void {
    this.open = null;
    this.closing = false;
    this.focus = 0;
    this.tick = null;
    this.ui.card.hidden = true;
  }

  // ------------------------------------------------------------------ layout

  private get tall(): boolean {
    return this.aspect < 1;
  }

  private resize = (): void => this.attempt(() => this.fit());

  /** Anything that fails while drawing ends in the still version, never in a broken picture. */
  private attempt(work: () => void): void {
    if (this.stopped) return;
    try {
      work();
    } catch (error) {
      this.giveUp(String(error));
    }
  }

  private fit(): void {
    const { canvas, steps } = this.options;
    const before = this.aspect;
    // A hidden or collapsing window can have no size for a moment; there is nothing to fit to until it is back.
    if (before && !(innerWidth && canvas.clientHeight)) return;
    this.width = Math.max(1, innerWidth);
    // The canvas is as tall as the screen gets, so a phone's address bar sliding away changes nothing.
    this.height = Math.max(1, canvas.clientHeight);
    this.aspect = this.width / this.height;
    const wanted = (this.small ? SHARPNESS.small : SHARPNESS.wide)[this.sharpness];
    const density = Math.min(devicePixelRatio || 1, wanted, Math.sqrt(MAX_PIXELS / (this.width * this.height)));
    const [w, h] = [Math.round(this.width * density), Math.round(this.height * density)];
    if (canvas.width !== w || canvas.height !== h || !before) {
      canvas.width = w;
      canvas.height = h;
      this.painter.resize(w, h);
    }
    if (Math.abs(before - this.aspect) > 0.01) {
      this.water.resize(this.aspect);
      this.terrain.plant(this.aspect, this.tall, this.clock);
    }
    const { aspect, tall } = this;
    this.sheet = tall ? [0, 0.4, Math.min(aspect * 0.8, 0.4), 0.43] : [aspect * 0.4, 0, Math.min(aspect * 0.5, 0.86), 0.7];
    this.easel = tall ? [0, 0.46, Math.min(aspect * 0.86, 0.44), 0.33] : [aspect * 0.38, 0.12, Math.min(aspect * 0.46, 0.8), 0.6];
    this.opening = tall ? [0, 0.44] : [-Math.min(0.44, aspect * 0.27), -0.13];
    this.openRadius = tall ? Math.min(aspect * 0.93, 0.43) : 0.7;
    this.spans = steps.map(({ el, panel }) => ({
      top: el.getBoundingClientRect().top + scrollY,
      hold: Math.max(0, el.offsetHeight - (panel.parentElement as HTMLElement).offsetHeight),
    }));
    if (this.open !== null && !this.closing) this.cardBox = this.rectOf(this.ui.card, true);
    this.placeSeal();
    this.frameShots();
  }

  private frameShots(): void {
    const { terrain, tall, aspect, sheet, easel } = this;
    const lie: Lie = { tall, aspect, scale: scaleFor(tall), centre: (t) => terrain.centre(t), visitor: terrain.visitor, sheet, easel, relief: terrain.relief, peaks: (t) => this.summitsOf(t) };
    this.lie = lie;
    this.shots = this.options.steps.map(({ step }) => shotFor(step, lie));
  }
  private lie!: Lie;

  /** Summits of a section's named peaks. */
  private summitsOf(theme: number): Vec3[] {
    const { summits } = this.terrain;
    const own = this.options.steps.find(({ step }) => step.kind === 'section' && step.theme.id === theme);
    return summits && own ? own.peaks.map((p) => summits[this.indexOf.get(p.passage)!]) : [];
  }

  private placeSeal(): void {
    const [cx, cy, w, h] = this.sheet;
    // Bottom left, where the map leaves the paper empty.
    const { seal } = this.ui;
    const size = seal.offsetWidth;
    seal.style.left = `${((cx - w + this.aspect) * this.height) / 2 + size * 0.2}px`;
    seal.style.top = `${((1 - cy + h) * this.height) / 2 - size * 1.2}px`;
    const root = document.documentElement.style;
    root.setProperty('--sheet-left', `${((cx - w + this.aspect) * this.height) / 2}px`);
    root.setProperty('--sheet-bottom', `${((1 - cy + h) * this.height) / 2}px`);
  }

  /** An element's box in the painter's units. `settled` ignores the card's slide-in. */
  private rectOf(el: HTMLElement, settled = false): Rect {
    const r = el.getBoundingClientRect();
    const [w, h] = [this.width, this.height];
    const top = settled ? (this.tall ? innerHeight - 18 - r.height : (innerHeight - r.height) / 2) : r.top;
    return [((r.left + r.width / 2) * 2 - w) / h, 1 - ((top + r.height / 2) / h) * 2, r.width / h, r.height / h];
  }

  private indices = (ids: number[]) => ids.map((id) => this.indexOf.get(id)).filter((i) => i !== undefined);

  // ------------------------------------------------------------------ the loop

  private frame = (now: number): void => {
    this.attempt(() => this.draw(now));
    if (!this.stopped) requestAnimationFrame(this.frame);
  };

  private draw(now: number): void {
    const raw = this.last ? Math.min(0.4, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    this.keepPace(raw);
    if (this.stopped) return;
    const seconds = clamp(raw, 0.001, 0.033);
    // Reduced motion holds the mist, the light and the birds still.
    if (!this.still) this.clock += seconds;

    const wanted = storyTime(scrollY, this.spans);
    if (this.still) this.time = heldTime(wanted);
    else this.time += (wanted - this.time) * approach(4, raw);
    this.aside = this.ease(this.aside, this.asking ? 1 : 0, 2.6, raw);
    this.focus = this.ease(this.focus, this.open !== null && !this.closing ? 1 : 0, 3.2, raw);
    if (this.closing && this.focus < 0.01) this.closed();
    const picking = this.question ?? (this.lit && !this.asking);
    this.dim = this.ease(this.dim, picking ? 1 : 0, 5, raw);

    const range = !picking && !this.asking && this.options.steps[this.reading.index].peaks.length;
    this.recede = this.ease(this.recede, range ? 1 : 0, 2.5, raw);

    this.shape(seconds);
    this.pose = this.currentPose();
    this.paint(this.pose);
    this.showSteps();
    this.showNames();
    this.showQuestion();
    this.showInside();
    document.documentElement.dataset.tone = this.pose.print > 0.5 && this.pose.floor < 0.5 ? 'dark' : 'light';
  }

  private ease(value: number, target: number, rate: number, seconds: number): number {
    return this.still || Math.abs(target - value) < 0.001 ? target : value + (target - value) * approach(rate, seconds);
  }

  /** Is the visitor still on the water, where the rings can be stirred? */
  private get afloat(): boolean {
    return this.time < 1.02 && this.aside < 0.02;
  }

  /** The water dries to paper as the land begins to rise. */
  private get wet(): number {
    return (1 - smooth(1.02, 1.5, this.time)) * (1 - smooth(0, 0.6, this.aside));
  }

  private shape(seconds: number): void {
    const { water, terrain, pointer, clock } = this;
    const speed = Math.hypot(pointer.dx * this.aspect, pointer.dy);
    const relit = terrain.stepLight(seconds);
    if (this.afloat) {
      if (terrain.summits) terrain.unsettle();
      if (speed > 0.0004) {
        const k = Math.min(1, 0.12 / speed) * 2.4;
        water.push(pointer.x, pointer.y, 0.06, pointer.dx * this.aspect * k, pointer.dy * k);
      }
      water.step(seconds, clock);
      if (!this.still) this.stirSurface(speed, seconds);
      terrain.bake(water.warp, clock);
    } else if (!terrain.summits) {
      terrain.settle(water.warp, clock);
      this.frameShots();
    } else if (relit) terrain.bake(water.warp, clock);
    water.brush(pointer.x, pointer.y, this.afloat ? 0 : Math.min(0.8, speed * 14), this.still ? 0.016 : seconds);
    pointer.dx = pointer.dy = 0;
  }

  /** Ripples follow the cursor, and now and then a drop falls by itself, so the water is never quite still. */
  private stirSurface(speed: number, seconds: number): void {
    const { water, pointer } = this;
    if (speed > 0.0008) water.touch(pointer.x, pointer.y, 0.022, Math.min(0.06, speed * 1.6));
    if (this.clock > this.nextDrip) {
      if (this.nextDrip) water.touch(0.1 + Math.random() * 0.8, 0.25 + Math.random() * 0.65, 0.022, 0.4);
      this.nextDrip = this.clock + 2.5 + Math.random() * 3.5;
    }
    water.ripple(seconds);
  }
  private nextDrip = 0;

  private currentPose(): Pose {
    let pose = poseAt(this.shots, this.time, scaleFor(this.tall));
    if (this.aside > 0) pose = blend(pose, aside(this.lie), smooth(0, 1, this.aside));
    const summit = this.open === null ? null : this.terrain.summits?.[this.open];
    if (summit && this.focus > 0.001) {
      const { tall } = this;
      const near = this.tick
        ? { z: summit[2], distance: 0.66 * (tall ? 1.7 : 1), right: this.opening[0] / this.aspect, up: this.opening[1] + this.openRadius * 1.02 }
        : { z: summit[2] * 0.72, distance: 0.8 * (tall ? 1.5 : 1), right: tall ? 0 : -0.3, up: tall ? 0.42 : 0.05 };
      const close = { ...pose, ...near, distance: near.distance * scaleFor(tall), x: summit[0], y: summit[1], pitch: 13 };
      pose = blend(pose, close, smooth(0, 1, this.focus));
    }
    return pose;
  }

  private paint(pose: Pose, focus = this.focus): void {
    this.view = viewOf(pose, this.still ? 0 : Math.sin(this.clock * 0.11) * 1.2);
    const reading = this.reading;
    const card = focus > 0.25;
    const clearing = card ? 1.045 * smooth(0.25, 0.85, focus) : reading.shown * (reading.index === 0 ? 1 : 0.9) * (1 - smooth(0, 0.25, focus)) * (1 - pose.print);
    this.painter.draw(
      {
        pose,
        view: this.view,
        time: this.clock,
        wet: this.wet * (1 - pose.print),
        clear: card ? this.cardBox : reading.box,
        clearing,
        opening: this.opening,
        openRadius: this.tick && focus ? this.openRadius * smooth(0.45, 0.96, focus) : 0,
        focus,
        dim: Math.max(this.dim, this.recede * 0.9 * (1 - focus)),
        picked: this.dim,
      },
      this.terrain.field,
      this.water.trail,
      this.water.surface,
    );
  }

  /** Draw less finely when frames run long; give up only if even the coarsest is hopeless. */
  private keepPace(seconds: number): void {
    // Long gaps are a hidden tab or a busy moment, not the cost of drawing.
    if (seconds > 0.25 || document.hidden) return;
    this.frames.push(seconds);
    if (this.frames.length < STRETCH) return;
    const mean = this.frames.reduce((a, b) => a + b) / this.frames.length;
    this.frames = [];
    if (mean < (this.capped ? HOPELESS_FRAME : SLOW_FRAME)) return;
    this.capped = false;
    if (this.sharpness < SHARPNESS.wide.length - 1) {
      if (!this.sharpness) this.before = mean;
      this.sharpness++;
      this.resize();
    } else if (mean > HOPELESS_FRAME) this.giveUp('too slow');
    else if (mean > this.before * 0.85) {
      // Coarser was no faster, so the screen itself is limited (a phone saving power runs at 30 a second).
      this.capped = true;
      this.sharpness = 0;
      this.resize();
    }
  }

  private giveUp(reason: string): void {
    if (this.stopped) return;
    this.stopped = true;
    this.listening.abort();
    this.options.topbar.removeAttribute('data-away');
    this.options.onGiveUp(reason);
  }

  // ------------------------------------------------------------------ what sits over the canvas

  /** The step whose text shows most, and the box to keep clear of ink behind it. */
  private reading: { index: number; shown: number; box: Rect } = { index: 0, shown: 0, box: [0, 0, 0, 0] };

  private showSteps(): void {
    const hide = (1 - smooth(0, 0.35, this.focus)) * (1 - smooth(0, 0.5, this.aside));
    let index = 0;
    let most = -1;
    this.options.steps.forEach(({ el }, i) => {
      // How far the pinned text is from its place, in screens: positive while it is on its way in.
      const { top, hold } = this.spans[i];
      const off = scrollY < top ? (top - scrollY) / this.height : Math.min(0, (top + hold - scrollY) / this.height);
      const shown = off > 0 ? 1 - smooth(0.06, 0.42, off) : 1 - smooth(0.02, 0.32, -off);
      const opacity = shown * hide;
      // Names wait for the camera, which follows a little behind the scroll.
      const arrived = 1 - smooth(0.12, 0.45, Math.abs(this.time - (2 * i + 0.5)) - 0.5);
      el.style.setProperty('--shown', opacity.toFixed(3));
      el.style.setProperty('--named', (opacity * arrived).toFixed(3));
      el.toggleAttribute('data-live', opacity > 0.5);
      if (shown > most) [index, most] = [i, shown];
    });
    const moved = index !== this.reading.index;
    this.reading = { index, shown: most * hide, box: this.rectOf(this.options.steps[index].panel) };
    if (moved) this.relight();
    const last = this.options.steps.length - 1;
    const arrived = smooth(2 * last - 0.25, 2 * last, this.time) * hide;
    const { seal } = this.ui;
    seal.style.opacity = String(arrived);
    seal.style.visibility = arrived > 0.05 ? 'visible' : 'hidden';
    seal.style.transform = `rotate(-3deg) scale(${this.still ? 1 : mix(1.7, 1, arrived)})`;
    this.showArtist(2 * (last - 1));
  }

  /** The artist is painted in as the camera steps back at story time `start`, brush on the visitor's red hill. */
  private showArtist(start: number): void {
    const { artist } = this;
    const hill = this.terrain.summits?.at(-1);
    const painted = smooth(start - 0.3, start + 0.6, this.time);
    const shown = (1 - smooth(start + 1, start + 1.35, this.time)) * (1 - smooth(0, 0.3, this.aside));
    const visible = hill && painted > 0 && shown > 0;
    artist.style.visibility = visible ? 'visible' : 'hidden';
    if (!visible) return;
    const scale = (this.height * (this.tall ? ARTIST_HEIGHT.tall : ARTIST_HEIGHT.wide)) / ARTIST.height;
    const density = scale * Math.min(devicePixelRatio || 1, 2);
    const drawn = `${painted.toFixed(3)} ${density.toFixed(3)}`;
    if (drawn !== this.artistDrawn) {
      this.artistDrawn = drawn;
      const [w, h] = [Math.round(ARTIST.width * density), Math.round(ARTIST.height * density)];
      if (artist.width !== w || artist.height !== h) Object.assign(artist, { width: w, height: h });
      paintArtist(artist.getContext('2d')!, painted, density);
    }
    const [x, y] = toScreen(this.view, [hill[0], hill[1], hill[2] * 0.72], this.width, this.height);
    artist.style.width = `${ARTIST.width * scale}px`;
    artist.style.opacity = String(shown);
    artist.style.transform = `translate(${x - ARTIST.tip[0] * scale}px, ${y - ARTIST.tip[1] * scale}px)`;
  }

  private bounds(besidePanel: boolean) {
    const { tall } = this;
    const edge = tall ? 10 : 28;
    const panel = besidePanel && !tall ? this.options.steps[this.reading.index].panel.getBoundingClientRect().right : 0;
    const left = besidePanel && !tall ? Math.max(panel, this.asking ? this.width * 0.4 : 0) + edge : edge;
    return { left, right: this.width - edge, top: this.options.topbar.offsetHeight + (tall ? 2 : 6), gap: tall ? 6 : 20, rowHeight: tall ? 34 : 40 };
  }

  /** Name peaks: a range's own buttons while it is being read, or whatever has been lit. */
  private showNames(): void {
    const { summits, relief } = this.terrain;
    const { peaks } = this.options.steps[this.reading.index];
    const picked = this.question?.matches ?? (this.asking ? [] : (this.lit ?? []));
    const shown: { el: HTMLElement; at: number }[] = [];
    if (summits && picked.length) for (const at of picked) shown.push({ el: this.nameOf(at), at });
    else if (summits && this.pose.rise > 0.9) for (const p of peaks) shown.push({ el: p.button, at: this.indexOf.get(p.passage)! });

    for (const [at, el] of this.names) el.hidden = !picked.includes(at);
    this.ui.names.style.opacity = String(this.dim);
    if (!shown.length || !summits) return void this.leaders.setAttribute('d', '');

    const bounds = this.bounds(picked.length > 0);
    const names = shown.map(({ el, at }) => {
      const point = relief ? visiblePoint(relief, this.view.position, summits[at]) : summits[at];
      return { peak: toScreen(this.view, point, this.width, this.height), width: el.offsetWidth };
    });
    const xs = names.map((n) => n.peak[0]);
    const nearby = summits
      .map((s) => toScreen(this.view, s, this.width, this.height))
      .filter(([x]) => x > Math.min(...xs) - 90 && x < Math.max(...xs) + 90);
    const { at } = arrange(names, { ...bounds, skyline: Math.min(...nearby.map((p) => p[1])) });
    let lines = '';
    shown.forEach(({ el }, i) => {
      el.style.transform = `translate(${at[i][0].toFixed(1)}px, ${at[i][1].toFixed(1)}px)`;
      lines += leader([at[i][0] + names[i].width / 2, at[i][1] + el.offsetHeight - 5], names[i].peak);
    });
    this.leaders.setAttribute('d', lines);
    this.leaders.style.opacity = String(0.55 * (picked.length ? this.dim : this.reading.shown));
  }

  private nameOf(at: number): HTMLElement {
    let el = this.names.get(at);
    if (!el) {
      el = Object.assign(document.createElement('span'), { className: 'name', textContent: shortName(this.options.passages[at].title) });
      this.ui.names.append(el);
      this.names.set(at, el);
    }
    return el;
  }

  /** The question falls from the ask panel into the mist below its matches, and reaches up to each. */
  private showQuestion(): void {
    const { question, drop, ripple, links } = this;
    const { summits } = this.terrain;
    const on = question && summits;
    drop.style.display = ripple.style.display = links.style.display = on ? '' : 'none';
    if (!on) return;
    const peaks = question.matches.map((i) => toScreen(this.view, summits[i], this.width, this.height));
    const to: Point = [peaks.reduce((n, p) => n + p[0], 0) / peaks.length, Math.max(...peaks.map((p) => p[1])) + this.height * 0.11];
    const age = this.still ? 9 : this.clock - question.since;
    const t = smooth(0, 1, age);
    const x = mix(question.from[0], to[0], t);
    const y = mix(question.from[1], to[1], t) - Math.sin(Math.PI * t) * this.height * 0.12;
    drop.setAttribute('cx', x.toFixed(1));
    drop.setAttribute('cy', y.toFixed(1));
    const spread = clamp((age - 0.9) / 1.4);
    ripple.setAttribute('cx', x.toFixed(1));
    ripple.setAttribute('cy', y.toFixed(1));
    ripple.setAttribute('r', (8 + spread * 46).toFixed(1));
    ripple.style.opacity = String(spread > 0 && spread < 1 ? (1 - spread) * 0.8 : 0);
    const reach = smooth(0.9, 1.7, age);
    links.setAttribute('d', peaks.map(([px, py]) => `M${x.toFixed(1)} ${y.toFixed(1)}L${mix(x, px, reach).toFixed(1)} ${mix(y, py, reach).toFixed(1)}`).join(''));
  }

  private showInside(): void {
    const shown = this.tick ? smooth(0.86, 0.985, this.focus) : 0;
    this.inside.style.opacity = String(shown);
    // An opened mountain fills the screen, menu and all.
    this.options.topbar.toggleAttribute('data-away', this.open !== null && !this.closing);
    if (!shown || !this.tick) return;
    const size = this.openRadius * this.height * MODEL_VIEW;
    this.inside.style.width = this.inside.style.height = `${size}px`;
    this.inside.style.left = `${((this.opening[0] + this.aspect) * this.height - size) / 2}px`;
    this.inside.style.top = `${((1 - this.opening[1]) * this.height - size) / 2}px`;
    const words = this.tick();
    if (words && this.ui.status.textContent !== words) this.ui.status.textContent = words;
  }

  // ------------------------------------------------------------------ input

  private listen(): void {
    const { canvas, steps, passages } = this.options;
    const { signal } = this.listening;
    const byId = new Map(passages.map((p) => [p.id, p]));
    addEventListener('resize', this.resize, { signal });
    // Fonts, opened details and anything else that moves the steps.
    const moved = new ResizeObserver(this.resize);
    moved.observe(document.querySelector('main')!);
    signal.addEventListener('abort', () => moved.disconnect());
    canvas.addEventListener('webglcontextlost', () => this.giveUp('context lost'), { signal });

    addEventListener('pointermove', (e) => {
      const { pointer } = this;
      const [x, y] = [e.clientX / this.width, 1 - e.clientY / this.height];
      pointer.dx += x - pointer.x;
      pointer.dy += y - pointer.y;
      Object.assign(pointer, { x, y });
    }, { signal }); // prettier-ignore

    // Tabbing to something in a step that isn't up yet brings that step up.
    document.querySelector('main')!.addEventListener('focusin', (e) => {
      const i = steps.findIndex(({ el }) => el.contains(e.target as Node));
      if (i < 0 || this.handingBack) return;
      const { top, hold } = this.spans[i];
      if (scrollY < top - 1 || scrollY > top + hold + 1) scrollTo({ top, behavior: 'instant' });
    }, { signal }); // prettier-ignore

    addEventListener('click', (e) => {
      if ((e.target as Element).closest('a, button, input, summary, [data-card], [data-ask]')) return;
      if (this.open !== null) return this.close();
      if (!this.afloat) return;
      const x = ((e.clientX / this.width) * 2 - 1) * this.aspect;
      const y = 1 - (e.clientY / this.height) * 2;
      this.terrain.addDrop(x, y, this.clock);
      this.water.push((x / this.aspect) * 0.5 + 0.5, y * 0.5 + 0.5, 0.1, 0, 0, 0.12);
      if (!this.still) this.water.touch((x / this.aspect) * 0.5 + 0.5, y * 0.5 + 0.5, 0.034, 1);
      this.options.onDrops(this.terrain.added);
    }, { signal }); // prettier-ignore

    for (const { peaks } of steps)
      for (const { button, passage } of peaks) button.addEventListener('click', () => this.openPeak(byId.get(passage)!, button), { signal });
    this.ui.back.addEventListener('click', () => this.close(), { signal });
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented) this.close();
    }, { signal }); // prettier-ignore
    addEventListener('scroll', () => {
      if (this.open !== null && Math.abs(scrollY - this.openedAt) > SCROLL_CLOSES) this.close();
    }, { passive: true, signal }); // prettier-ignore
  }
}
