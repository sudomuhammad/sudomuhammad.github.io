// A thin layer over WebGL 2: programs, float render targets and full-screen passes.
// Anything that fails throws, so the page can fall back to its still version.
import { QUAD } from './shaders';

export interface Program {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation>;
}

export interface Target {
  t: WebGLTexture;
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}

/** Two targets that swap roles: read from `a`, write to `b`, flip. */
export class Pair {
  constructor(
    public a: Target,
    public b: Target,
  ) {}
  flip(): void {
    [this.a, this.b] = [this.b, this.a];
  }
}

const HEADER = '#version 300 es\nprecision highp float;precision highp int;\n';

export class Gl {
  readonly gl: WebGL2RenderingContext;
  /** Full-screen passes need a vertex array bound, but no attributes. */
  readonly empty: WebGLVertexArrayObject;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 is not available');
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float'))
      throw new Error('Float render targets are not available');
    this.gl = gl;
    this.empty = gl.createVertexArray();
  }

  program(vertex: string, fragment: string): Program {
    const { gl } = this;
    const p = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, HEADER + source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(p, shader);
    }
    gl.bindAttribLocation(p, 1, 'aB');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Program: ${gl.getProgramInfoLog(p)}`);
    const u: Program['u'] = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(p, i)!;
      u[name.replace('[0]', '')] = gl.getUniformLocation(p, name)!;
    }
    return { p, u };
  }

  /** A full-screen program. */
  screen = (fragment: string): Program => this.program(QUAD, fragment);

  target(w: number, h: number): Target {
    const { gl } = this;
    const t = this.texture(w, h, gl.RGBA16F, gl.HALF_FLOAT);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Cannot draw to a float target');
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, fb, w, h };
  }

  pair = (w: number, h: number) => new Pair(this.target(w, h), this.target(w, h));

  texture(w: number, h: number, format: number, type: number): WebGLTexture {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, gl.RGBA, type, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  }

  free(...items: (Target | Pair | undefined)[]): void {
    for (const item of items) {
      if (!item) continue;
      for (const x of item instanceof Pair ? [item.a, item.b] : [item]) {
        this.gl.deleteTexture(x.t);
        this.gl.deleteFramebuffer(x.fb);
      }
    }
  }

  bind(unit: number, texture: WebGLTexture, location: WebGLUniformLocation): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(location, unit);
  }

  /** Point drawing at a target, or at the screen. */
  into(out: Target | null, w = out?.w ?? 0, h = out?.h ?? 0): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, out?.fb ?? null);
    this.gl.viewport(0, 0, w, h);
  }

  triangle(): void {
    this.gl.bindVertexArray(this.empty);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }
}
