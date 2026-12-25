// Draws the land for a pose: the mesh into a buffer of ink amounts, that buffer onto
// paper, then the birds.
import { scaleFor } from './terrain';
import type { Pose, View } from './camera';
import type { Gl, Program, Target } from './gl';
import { mix, type Point } from './math';
import { BIRD_INK, BIRD_VERTEX, LAND_INK, landVertex, PAINT } from './shaders';

/** A box in screen units: centre and half-size, where the screen is 2 high and y points up. */
export type Rect = [cx: number, cy: number, halfWidth: number, halfHeight: number];

export interface Picture {
  pose: Pose;
  view: View;
  /** Seconds, for mist, light and birds. */
  time: number;
  /** 1 while the page is a tray of water, 0 once it is dry paper. */
  wet: number;
  /** Text to keep clear of ink, and how strongly. */
  clear: Rect;
  clearing: number;
  /** An opened mountain: the clearing's centre, its radius now, and how far the visit has got. */
  opening: Point;
  openRadius: number;
  focus: number;
  /** How far to fade whatever isn't lit. */
  dim: number;
  /** Peaks are picked out by a question or a card, so the birds leave. */
  picked: number;
}

const BIRDS = { wide: 520, small: 260 };
const MESH = { wide: [680, 480], small: [380, 270] };

/** The flock clears the sky for names and for an opened mountain. */
const birdsShown = ({ pose, focus, picked }: Picture) => pose.birds * (1 - focus) * (1 - picked);

export class Painter {
  private readonly land: Program;
  private readonly paint: Program;
  private readonly birds: Program;
  private readonly mesh: WebGLVertexArrayObject;
  private readonly flock: WebGLVertexArrayObject;
  private readonly triangles: number;
  private readonly birdCount: number;
  private buffer?: { fb: WebGLFramebuffer; ink: WebGLTexture; extra: WebGLTexture; depth: WebGLRenderbuffer };
  private width = 0;
  private height = 0;

  constructor(
    private readonly g: Gl,
    small: boolean,
  ) {
    const { gl } = g;
    const [gx, gy] = small ? MESH.small : MESH.wide;
    this.birdCount = small ? BIRDS.small : BIRDS.wide;
    this.land = g.program(landVertex(gx, gy), LAND_INK);
    this.paint = g.screen(PAINT);
    this.birds = g.program(BIRD_VERTEX, BIRD_INK);

    this.triangles = (gx - 1) * (gy - 1) * 6;
    const index = new Uint32Array(this.triangles);
    let k = 0;
    for (let y = 0; y < gy - 1; y++)
      for (let x = 0; x < gx - 1; x++) {
        const a = y * gx + x;
        index.set([a, a + 1, a + gx, a + 1, a + gx + 1, a + gx], k);
        k += 6;
      }
    this.mesh = gl.createVertexArray();
    gl.bindVertexArray(this.mesh);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);

    this.flock = gl.createVertexArray();
    gl.bindVertexArray(this.flock);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.birdCount * 4).map(() => Math.random()), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  resize(width: number, height: number): void {
    const { g, buffer } = this;
    const { gl } = g;
    this.width = width;
    this.height = height;
    if (buffer) {
      gl.deleteTexture(buffer.ink);
      gl.deleteTexture(buffer.extra);
      gl.deleteRenderbuffer(buffer.depth);
      gl.deleteFramebuffer(buffer.fb);
    }
    const ink = g.texture(width, height, gl.RGBA16F, gl.HALF_FLOAT);
    const extra = g.texture(width, height, gl.RGBA8, gl.UNSIGNED_BYTE);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ink, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, extra, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Cannot draw the land to a buffer');
    this.buffer = { fb, ink, extra, depth };
  }

  draw(picture: Picture, field: Target, trail: Target, surface: Target): void {
    this.drawLand(picture, field, trail);
    this.drawPaper(picture, surface);
    if (birdsShown(picture) > 0.01) this.drawBirds(picture);
  }

  private get aspect(): number {
    return this.width / this.height;
  }

  private get tall(): boolean {
    return this.aspect < 1;
  }

  private setView(u: Program['u'], view: View): void {
    const { gl } = this.g;
    gl.uniform3f(u.uPos, ...view.position);
    gl.uniform3f(u.uR, ...view.right);
    gl.uniform3f(u.uUp, ...view.up);
    gl.uniform3f(u.uF, ...view.forward);
    gl.uniform2f(u.uOff, ...view.offset);
    gl.uniform1f(u.uAsp, this.aspect);
  }

  private drawLand({ pose, view, time, focus, dim }: Picture, field: Target, trail: Target): void {
    const { g } = this;
    const { gl } = g;
    const { p, u } = this.land;
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer!.fb);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearBufferfv(gl.COLOR, 0, [0, 60, 0, 0]); // empty paper reads as very far away
    gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(p);
    gl.bindVertexArray(this.mesh);
    g.bind(0, field.t, u.uH);
    g.bind(1, trail.t, u.uTr);
    this.setView(u, view);
    gl.uniform1f(u.uRise, pose.rise);
    gl.uniform1f(u.uT, time);
    gl.uniform1f(u.uU, scaleFor(this.tall));
    gl.uniform1f(u.uNear, 1 - 0.72 * focus);
    gl.uniform1f(u.uMist, pose.mist * (1 - 0.5 * focus));
    gl.uniform1f(u.uDim, dim);
    gl.uniform2f(u.uRes, this.width, this.height);
    gl.drawElements(gl.TRIANGLES, this.triangles, gl.UNSIGNED_INT, 0);
    gl.disable(gl.DEPTH_TEST);
  }

  private drawPaper({ pose, time, wet, clear, clearing, opening, openRadius }: Picture, surface: Target): void {
    const { g } = this;
    const { gl } = g;
    const { p, u } = this.paint;
    g.into(null, this.width, this.height);
    gl.useProgram(p);
    g.bind(0, this.buffer!.ink, u.uG);
    g.bind(1, this.buffer!.extra, u.uG2);
    g.bind(2, surface.t, u.uSf);
    gl.uniform1f(u.uWet, wet);
    gl.uniform2f(u.uRes, this.width, this.height);
    gl.uniform1f(u.uT, time);
    gl.uniform1f(u.uInk, pose.ink);
    gl.uniform1f(u.uPr, pose.print);
    // Air thickens with distance, but a camera that stands further back still sees as clearly.
    gl.uniform1f(u.uFar, (this.tall ? 0.42 : 0.85) * Math.min(1, 1.6 / Math.max(1, pose.distance - 0.75)));
    gl.uniform1f(u.uU, scaleFor(this.tall));
    gl.uniform3f(u.uOpen, ...opening, openRadius);
    gl.uniform4f(u.uBox, ...clear);
    gl.uniform1f(u.uBoxOn, clearing);
    gl.uniform1f(u.uFloor, pose.floor);
    // The sheet starts larger than the screen and closes in to its place.
    const k = pose.print;
    gl.uniform4f(u.uSh, mix(0, pose.sheetX, k), mix(0, pose.sheetY, k), mix(this.aspect + 0.4, pose.sheetW, k), mix(1.4, pose.sheetH, k));
    g.triangle();
  }

  private drawBirds(picture: Picture): void {
    const { pose, view, time } = picture;
    const { gl } = this.g;
    const { p, u } = this.birds;
    gl.useProgram(p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.flock);
    this.setView(u, view);
    gl.uniform1f(u.uT, time);
    gl.uniform1f(u.uU, scaleFor(this.tall));
    gl.uniform1f(u.uAl, birdsShown(picture));
    gl.uniform3f(u.uFl, pose.birdX, pose.birdY, pose.birdZ);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.birdCount);
    gl.disable(gl.BLEND);
  }
}
