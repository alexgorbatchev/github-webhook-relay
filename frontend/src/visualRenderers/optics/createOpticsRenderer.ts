import {
  BOUNCES,
  MASK_FILL_FLOATS,
  MASK_FLOATS,
  MAX_LIGHT_SIDE,
  MAX_PIXEL_RATIO,
  MAX_SOURCES,
  OPTICS_SHADERS,
  RAY_HEIGHT,
  RAY_WIDTH,
  SPECTRUM_SAMPLES,
} from "./constants";
import type { IGlassFrame } from "./createOpticsBench";

/** What one frame draws. */
export interface IOpticsFrame {
  /** Seconds since the last frame; the light fades on real time. */
  seconds: number;
  /** The source table and how many of its rows are lit. */
  sources: Float32Array;
  sourceCount: number;
  glass: IGlassFrame;
}

export interface IOpticsSize {
  /** The light buffers' size, where the bench lives. */
  lightWidth: number;
  lightHeight: number;
}

export interface IOpticsRenderer {
  /** Sizes the canvas for its CSS size and pixel ratio and returns the light buffers' size. */
  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): IOpticsSize;
  render(frame: IOpticsFrame): void;
  /** Deletes every GL object and loses the context. */
  dispose(): void;
}

interface ITarget {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

interface ITargets {
  /** This frame's light, splatted bounce by bounce. */
  frame: ITarget;
  /** The light field: an exponential moving average of the frames. */
  accumulation: ITarget;
  half: ITarget;
  quarterA: ITarget;
  quarterB: ITarget;
  eighth: ITarget;
  sixteenthA: ITarget;
  sixteenthB: ITarget;
  /** The glass: fills in red, rims in green, fresh crystals' rims in blue; mipmapped for the composite. */
  mask: ITarget;
}

const RAY_COUNT = RAY_WIDTH * RAY_HEIGHT;

/**
 * The optical bench's WebGL2 passes, after Tantalum's 2D spectral light transport. Each frame emits a fixed budget
 * of rays from the source table, each with one wavelength; traces them through the glass for eight bounces with
 * Fresnel reflection and Cauchy dispersion, splatting every segment as an additive line into a float buffer; blends
 * that into a light field that fades on real time; blurs it into two glow levels; draws the glass mask; and
 * composites the anodised table, the light, its glow and the glass, tone-mapped. Throws when the browser cannot
 * render to float textures.
 */
export function createOpticsRenderer(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  spectrum: Float32Array,
  random: typeof Math.random,
  isReduced: boolean,
): IOpticsRenderer {
  if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("EXT_color_buffer_float is not available");

  const shaders: WebGLShader[] = [];
  const programs: WebGLProgram[] = [];
  const textures: WebGLTexture[] = [];
  const framebuffers: WebGLFramebuffer[] = [];

  function compile(type: GLenum, source: string): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("optics: cannot create a shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`optics shader: ${log}`);
    }
    shaders.push(shader);
    return shader;
  }

  function link(vertex: string, fragment: string): WebGLProgram {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    programs.push(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(`optics link: ${gl.getProgramInfoLog(program)}`);
    return program;
  }

  const locate = (program: WebGLProgram, name: string) => gl.getUniformLocation(program, name);

  function texture(
    width: number,
    height: number,
    internalFormat: GLenum,
    format: GLenum,
    type: GLenum,
    filter: GLenum,
    data: ArrayBufferView | null,
  ): WebGLTexture {
    const created = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, created);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.LINEAR_MIPMAP_LINEAR ? gl.LINEAR : filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    textures.push(created);
    return created;
  }

  function framebuffer(...attachments: WebGLTexture[]): WebGLFramebuffer {
    const created = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, created);
    attachments.forEach((attachment, index) =>
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + index, gl.TEXTURE_2D, attachment, 0),
    );
    gl.drawBuffers(attachments.map((_, index) => gl.COLOR_ATTACHMENT0 + index));
    framebuffers.push(created);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error("optics: float framebuffer incomplete");
    return created;
  }

  function target(width: number, height: number, filter: GLenum = gl.LINEAR): ITarget {
    const created = texture(width, height, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, filter, null);
    return { texture: created, framebuffer: framebuffer(created), width, height };
  }

  function forget<T>(list: T[], item: T): void {
    const index = list.indexOf(item);
    if (index >= 0) list.splice(index, 1);
  }

  function deleteTarget(item: ITarget): void {
    gl.deleteFramebuffer(item.framebuffer);
    gl.deleteTexture(item.texture);
    forget(framebuffers, item.framebuffer);
    forget(textures, item.texture);
  }

  const emitProgram = link(OPTICS_SHADERS.fullscreenVertex, OPTICS_SHADERS.emit);
  const emit = {
    sources: locate(emitProgram, "uSrc"),
    sourceCount: locate(emitProgram, "uSrcCount"),
    rayWidth: locate(emitProgram, "uRayW"),
    rayCount: locate(emitProgram, "uRayCount"),
    offset: locate(emitProgram, "uOffset"),
    frame: locate(emitProgram, "uFrame"),
  };
  const traceProgram = link(OPTICS_SHADERS.fullscreenVertex, OPTICS_SHADERS.trace);
  const trace = {
    positions: locate(traceProgram, "uPos"),
    auxiliary: locate(traceProgram, "uAux"),
    discs: locate(traceProgram, "uDisc"),
    planes: locate(traceProgram, "uPlane"),
    materials: locate(traceProgram, "uMat"),
    shapes: locate(traceProgram, "uShapes"),
    bounds: locate(traceProgram, "uBounds"),
    frame: locate(traceProgram, "uFrame"),
    bounce: locate(traceProgram, "uBounce"),
    rayWidth: locate(traceProgram, "uRayW"),
  };
  const lineProgram = link(OPTICS_SHADERS.lineVertex, OPTICS_SHADERS.lineFragment);
  const line = {
    previous: locate(lineProgram, "uPrev"),
    next: locate(lineProgram, "uNext"),
    auxiliary: locate(lineProgram, "uAux"),
    spectrum: locate(lineProgram, "uSpec"),
    rayWidth: locate(lineProgram, "uRayW"),
    resolution: locate(lineProgram, "uRes"),
  };
  const mergeProgram = link(OPTICS_SHADERS.fullscreenVertex, OPTICS_SHADERS.merge);
  const merge = { frame: locate(mergeProgram, "uFrame"), gain: locate(mergeProgram, "uGain") };
  const downProgram = link(OPTICS_SHADERS.fullscreenVertex, OPTICS_SHADERS.downsample);
  const down = { texture: locate(downProgram, "uTex"), texel: locate(downProgram, "uTexel") };
  const blurProgram = link(OPTICS_SHADERS.fullscreenVertex, OPTICS_SHADERS.blur);
  const blur = { texture: locate(blurProgram, "uTex"), step: locate(blurProgram, "uStep") };
  const maskProgram = link(OPTICS_SHADERS.maskVertex, OPTICS_SHADERS.maskFragment);
  const mask = { resolution: locate(maskProgram, "uRes"), channel: locate(maskProgram, "uChan") };
  const compositeProgram = link(OPTICS_SHADERS.fullscreenVertex, OPTICS_SHADERS.composite);
  const composite = {
    accumulation: locate(compositeProgram, "uAccum"),
    bloom1: locate(compositeProgram, "uBloom1"),
    bloom2: locate(compositeProgram, "uBloom2"),
    mask: locate(compositeProgram, "uMask"),
    canvas: locate(compositeProgram, "uCanvas"),
    maskTexel: locate(compositeProgram, "uMaskTexel"),
    pitch: locate(compositeProgram, "uPitch"),
    exposure: locate(compositeProgram, "uExposure"),
    rail: locate(compositeProgram, "uRail"),
    seed: locate(compositeProgram, "uSeed"),
  };

  const emptyVao = gl.createVertexArray();
  const maskVao = gl.createVertexArray();
  const maskBuffer = gl.createBuffer();
  gl.bindVertexArray(maskVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, maskBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, MASK_FLOATS * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  gl.bindVertexArray(null);

  const spectrumTexture = texture(SPECTRUM_SAMPLES, 1, gl.RGBA16F, gl.RGBA, gl.FLOAT, gl.LINEAR, spectrum);
  const sourceTexture = texture(4, MAX_SOURCES, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST, null);
  const rayPositions = [0, 1].map(() =>
    texture(RAY_WIDTH, RAY_HEIGHT, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST, null),
  );
  const rayAuxiliary = texture(RAY_WIDTH, RAY_HEIGHT, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST, null);
  const [firstPositions, secondPositions] = rayPositions;
  if (!firstPositions || !secondPositions) throw new Error("optics: cannot create the ray buffers");
  const emitFramebuffer = framebuffer(firstPositions, rayAuxiliary);
  const positionFramebuffers = [framebuffer(firstPositions), framebuffer(secondPositions)];

  let canvasWidth = 1;
  let canvasHeight = 1;
  let lightWidth = 1;
  let lightHeight = 1;
  let targets: ITargets | null = null;
  let frameIndex = 0;

  function freeTargets(): void {
    if (!targets) return;
    for (const item of Object.values(targets)) deleteTarget(item);
    targets = null;
  }

  function buildTargets(): ITargets {
    /** A glow target at 1 / `divisor` of the light buffers' resolution. */
    const scaled = (divisor: number) =>
      target(Math.max(1, Math.ceil(lightWidth / divisor)), Math.max(1, Math.ceil(lightHeight / divisor)));
    const maskTexture = texture(
      lightWidth,
      lightHeight,
      gl.RGBA8,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      gl.LINEAR_MIPMAP_LINEAR,
      null,
    );
    gl.generateMipmap(gl.TEXTURE_2D);
    const built: ITargets = {
      frame: target(lightWidth, lightHeight, gl.NEAREST),
      accumulation: target(lightWidth, lightHeight),
      half: scaled(2),
      quarterA: scaled(4),
      quarterB: scaled(4),
      eighth: scaled(8),
      sixteenthA: scaled(16),
      sixteenthB: scaled(16),
      mask: { texture: maskTexture, framebuffer: framebuffer(maskTexture), width: lightWidth, height: lightHeight },
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, built.accumulation.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return built;
  }

  function resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): IOpticsSize {
    const ratio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const width = Math.max(2, Math.round(cssWidth * ratio));
    const height = Math.max(2, Math.round(cssHeight * ratio));
    if (targets && width === canvasWidth && height === canvasHeight) return { lightWidth, lightHeight };
    canvasWidth = width;
    canvasHeight = height;
    canvas.width = width;
    canvas.height = height;
    const scale = Math.min(1, MAX_LIGHT_SIDE / Math.max(width, height));
    lightWidth = Math.max(2, Math.round(width * scale));
    lightHeight = Math.max(2, Math.round(height * scale));
    freeTargets();
    targets = buildTargets();
    return { lightWidth, lightHeight };
  }

  function bind(unit: number, bound: WebGLTexture, location: WebGLUniformLocation | null): void {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, bound);
    gl.uniform1i(location, unit);
  }

  function fullscreen(): void {
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function downsample(from: ITarget, into: ITarget): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer);
    gl.viewport(0, 0, into.width, into.height);
    gl.useProgram(downProgram);
    bind(0, from.texture, down.texture);
    gl.uniform2f(down.texel, 1 / from.width, 1 / from.height);
    fullscreen();
  }

  function blurPass(from: ITarget, into: ITarget, x: number, y: number): void {
    gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer);
    gl.viewport(0, 0, into.width, into.height);
    gl.useProgram(blurProgram);
    bind(0, from.texture, blur.texture);
    gl.uniform2f(blur.step, x / into.width, y / into.height);
    fullscreen();
  }

  function render(frame: IOpticsFrame): void {
    const built = targets;
    if (!built) return;
    const glass = frame.glass;
    frameIndex = (frameIndex + 1) >>> 0;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);

    gl.bindTexture(gl.TEXTURE_2D, sourceTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, MAX_SOURCES, gl.RGBA, gl.FLOAT, frame.sources);

    // Emit.
    gl.bindFramebuffer(gl.FRAMEBUFFER, emitFramebuffer);
    gl.viewport(0, 0, RAY_WIDTH, RAY_HEIGHT);
    gl.useProgram(emitProgram);
    bind(0, sourceTexture, emit.sources);
    gl.uniform1i(emit.sourceCount, frame.sourceCount);
    gl.uniform1i(emit.rayWidth, RAY_WIDTH);
    gl.uniform1f(emit.rayCount, RAY_COUNT);
    gl.uniform2f(emit.offset, random(), random());
    gl.uniform1ui(emit.frame, frameIndex);
    fullscreen();

    gl.bindFramebuffer(gl.FRAMEBUFFER, built.frame.framebuffer);
    gl.viewport(0, 0, lightWidth, lightHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(traceProgram);
    gl.uniform4fv(trace.discs, glass.discs);
    gl.uniform4fv(trace.planes, glass.planes);
    gl.uniform4fv(trace.materials, glass.materials);
    gl.uniform1i(trace.shapes, glass.shapeCount);
    gl.uniform2f(trace.bounds, lightWidth, lightHeight);
    gl.uniform1ui(trace.frame, frameIndex);
    gl.uniform1i(trace.rayWidth, RAY_WIDTH);
    gl.useProgram(lineProgram);
    gl.uniform1i(line.rayWidth, RAY_WIDTH);
    gl.uniform2f(line.resolution, lightWidth, lightHeight);

    // Trace and splat, bounce by bounce, ping-ponging the ray positions.
    let current = 0;
    for (let bounce = 0; bounce < BOUNCES; bounce++) {
      const next = 1 - current;
      const from = rayPositions[current];
      const into = rayPositions[next];
      const intoFramebuffer = positionFramebuffers[next];
      if (!from || !into || !intoFramebuffer) return;
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, intoFramebuffer);
      gl.viewport(0, 0, RAY_WIDTH, RAY_HEIGHT);
      gl.useProgram(traceProgram);
      bind(0, from, trace.positions);
      bind(1, rayAuxiliary, trace.auxiliary);
      gl.uniform1i(trace.bounce, bounce);
      fullscreen();

      gl.bindFramebuffer(gl.FRAMEBUFFER, built.frame.framebuffer);
      gl.viewport(0, 0, lightWidth, lightHeight);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(lineProgram);
      bind(0, from, line.previous);
      bind(1, into, line.next);
      bind(2, rayAuxiliary, line.auxiliary);
      bind(3, spectrumTexture, line.spectrum);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.LINES, 0, RAY_COUNT * 2);
      current = next;
    }

    // Exponential moving average: light energy fades continuously.
    const decay = Math.exp(-frame.seconds / (isReduced ? 0.55 : 0.3));
    gl.bindFramebuffer(gl.FRAMEBUFFER, built.accumulation.framebuffer);
    gl.viewport(0, 0, lightWidth, lightHeight);
    gl.enable(gl.BLEND);
    gl.blendColor(0, 0, 0, decay);
    gl.blendFunc(gl.ONE, gl.CONSTANT_ALPHA);
    gl.useProgram(mergeProgram);
    bind(0, built.frame.texture, merge.frame);
    gl.uniform1f(merge.gain, 1 - decay);
    fullscreen();
    gl.disable(gl.BLEND);

    // Bloom chain.
    downsample(built.accumulation, built.half);
    downsample(built.half, built.quarterA);
    blurPass(built.quarterA, built.quarterB, 1, 0);
    blurPass(built.quarterB, built.quarterA, 0, 1);
    downsample(built.quarterA, built.eighth);
    downsample(built.eighth, built.sixteenthA);
    blurPass(built.sixteenthA, built.sixteenthB, 1, 0);
    blurPass(built.sixteenthB, built.sixteenthA, 0, 1);

    // Glass mask: fills in red, rims in green, fresh crystals' rims again in blue.
    gl.bindFramebuffer(gl.FRAMEBUFFER, built.mask.framebuffer);
    gl.viewport(0, 0, lightWidth, lightHeight);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(maskProgram);
    gl.uniform2f(mask.resolution, lightWidth, lightHeight);
    gl.bindVertexArray(maskVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, maskBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, glass.mask);
    const firstLine = MASK_FILL_FLOATS / 3;
    gl.uniform4f(mask.channel, 1, 0, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, glass.fillVertices);
    gl.uniform4f(mask.channel, 0, 1, 0, 0);
    gl.drawArrays(gl.LINES, firstLine, glass.lineVertices);
    if (glass.sparkleFirst >= 0) {
      gl.uniform4f(mask.channel, 0, 0, 1, 0);
      gl.drawArrays(gl.LINES, firstLine + glass.sparkleFirst, glass.lineVertices - glass.sparkleFirst);
    }
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, built.mask.texture);
    gl.generateMipmap(gl.TEXTURE_2D);

    // Composite.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvasWidth, canvasHeight);
    gl.useProgram(compositeProgram);
    bind(0, built.accumulation.texture, composite.accumulation);
    bind(1, built.quarterA.texture, composite.bloom1);
    bind(2, built.sixteenthA.texture, composite.bloom2);
    bind(3, built.mask.texture, composite.mask);
    const shortSide = Math.min(canvasWidth, canvasHeight);
    gl.uniform2f(composite.canvas, canvasWidth, canvasHeight);
    gl.uniform2f(composite.maskTexel, 1 / lightWidth, 1 / lightHeight);
    gl.uniform1f(composite.pitch, Math.max(14, shortSide / 26));
    gl.uniform1f(composite.exposure, 1.0);
    gl.uniform4f(composite.rail, shortSide * 0.03, shortSide * 0.02, 0, 0);
    gl.uniform1f(composite.seed, (frameIndex % 64) * 17.0);
    fullscreen();
    gl.bindVertexArray(null);
  }

  return {
    resize,
    render,
    dispose() {
      freeTargets();
      for (const item of framebuffers) gl.deleteFramebuffer(item);
      for (const item of textures) gl.deleteTexture(item);
      for (const program of programs) gl.deleteProgram(program);
      for (const shader of shaders) gl.deleteShader(shader);
      gl.deleteBuffer(maskBuffer);
      gl.deleteVertexArray(emptyVao);
      gl.deleteVertexArray(maskVao);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
