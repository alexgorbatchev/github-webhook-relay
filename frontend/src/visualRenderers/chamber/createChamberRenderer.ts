import { CHAMBER_SHADERS, DROP_FLOATS, MAX_DROPS } from "./constants";

/** What one frame draws: the droplets of this frame and the state of the vapour and flashes. */
export interface IChamberFrame {
  /** Real seconds since the last frame; evaporation runs on real time. */
  seconds: number;
  /** Seconds of motion this frame; reduced motion slows it. */
  flowSeconds: number;
  /** Clock of the vapour's swirl. */
  time: number;
  frame: number;
  haze: number;
  drops: Float32Array;
  dropCount: number;
  flashes: Float32Array;
}

export interface IChamberSize {
  simWidth: number;
  simHeight: number;
}

export interface IChamberRenderer {
  /** Sizes the canvas for its CSS size and pixel ratio and returns the simulation size the tracks live in. */
  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): IChamberSize;
  render(frame: IChamberFrame): void;
  /** Deletes every GL object and loses the context. */
  dispose(): void;
}

interface ITarget {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

const BLOOM_LEVELS = 5;
/** Canvas pixels at most (1440p-class budget), and the longest side of the simulation. */
const MAX_CANVAS_PIXELS = 2560 * 1600;
const MAX_SIM_SIDE = 1600;

/**
 * The cloud chamber's WebGL2 passes. A persistent RGBA16F accumulation buffer holds the condensed vapour (rgb: the
 * droplets' coloured energy, which decays, diffuses and drifts once it ages; a: fresh condensation, which decays fast
 * and keeps the pixel sharp and still while it dominates). Each frame advects the buffer, deposits the droplets as
 * gaussian point sprites, rebuilds the bloom pyramid, refreshes the low-resolution vapour every other frame and
 * composites everything with the side light, flashes and vignette. Throws when the browser cannot render to float
 * textures.
 */
export function createChamberRenderer(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext): IChamberRenderer {
  if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("EXT_color_buffer_float is not available");

  const shaders: WebGLShader[] = [];
  const programs: WebGLProgram[] = [];

  function compile(type: GLenum, source: string): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("chamber: cannot create a shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`chamber shader: ${log}`);
    }
    shaders.push(shader);
    return shader;
  }

  function link(vertex: string, fragment: string): WebGLProgram {
    const program = gl.createProgram();
    if (!program) throw new Error("chamber: cannot create a program");
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(`chamber link: ${gl.getProgramInfoLog(program)}`);
    programs.push(program);
    return program;
  }

  const locate = (program: WebGLProgram, name: string) => gl.getUniformLocation(program, name);

  const simProgram = link(CHAMBER_SHADERS.fullscreenVertex, CHAMBER_SHADERS.simulation);
  const sim = {
    prev: locate(simProgram, "uPrev"),
    res: locate(simProgram, "uRes"),
    unit: locate(simProgram, "uUnit"),
    dt: locate(simProgram, "uDt"),
    flowDt: locate(simProgram, "uFlowDt"),
    time: locate(simProgram, "uTime"),
  };
  const dropProgram = link(CHAMBER_SHADERS.dropVertex, CHAMBER_SHADERS.dropFragment);
  const dropRes = locate(dropProgram, "uRes");
  const fogProgram = link(CHAMBER_SHADERS.fullscreenVertex, CHAMBER_SHADERS.fog);
  const fog = { aspect: locate(fogProgram, "uAspect"), time: locate(fogProgram, "uTime") };
  const downProgram = link(CHAMBER_SHADERS.fullscreenVertex, CHAMBER_SHADERS.bloomDown);
  const down = { src: locate(downProgram, "uSrc"), texel: locate(downProgram, "uTexel") };
  const upProgram = link(CHAMBER_SHADERS.fullscreenVertex, CHAMBER_SHADERS.bloomUp);
  const up = { src: locate(upProgram, "uSrc"), texel: locate(upProgram, "uTexel"), gain: locate(upProgram, "uGain") };
  const compositeProgram = link(CHAMBER_SHADERS.fullscreenVertex, CHAMBER_SHADERS.composite);
  const composite = {
    sim: locate(compositeProgram, "uSim"),
    fog: locate(compositeProgram, "uFog"),
    bloom: locate(compositeProgram, "uBloom"),
    res: locate(compositeProgram, "uRes"),
    seed: locate(compositeProgram, "uSeed"),
    exposure: locate(compositeProgram, "uExposure"),
    haze: locate(compositeProgram, "uHaze"),
    flash: locate(compositeProgram, "uFlash"),
  };

  const emptyVao = gl.createVertexArray();
  const dropVao = gl.createVertexArray();
  const dropBuffer = gl.createBuffer();
  gl.bindVertexArray(dropVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, dropBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, MAX_DROPS * DROP_FLOATS * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, DROP_FLOATS * 4, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, DROP_FLOATS * 4, 16);
  gl.bindVertexArray(null);

  function makeTarget(width: number, height: number): ITarget {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error("chamber: float framebuffer incomplete");
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { texture, framebuffer, width, height };
  }

  function deleteTarget(target: ITarget): void {
    gl.deleteFramebuffer(target.framebuffer);
    gl.deleteTexture(target.texture);
  }

  /** The accumulation buffer, ping-ponged: `current` is the one holding the last frame. */
  let targets: ITarget[] = [];
  let current = 0;
  let bloom: ITarget[] = [];
  let fogTarget: ITarget | null = null;
  let isFogStale = true;
  let canvasWidth = 0;
  let canvasHeight = 0;
  let simWidth = 0;
  let simHeight = 0;

  function freeTargets(): void {
    for (const target of [...targets, ...bloom]) deleteTarget(target);
    targets = [];
    bloom = [];
  }

  function resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): IChamberSize {
    const ratio = Math.min(1.5, devicePixelRatio || 1);
    let width = Math.round(Math.max(1, cssWidth) * ratio);
    let height = Math.round(Math.max(1, cssHeight) * ratio);
    if (width * height > MAX_CANVAS_PIXELS) {
      const shrink = Math.sqrt(MAX_CANVAS_PIXELS / (width * height));
      width = Math.round(width * shrink);
      height = Math.round(height * shrink);
    }
    canvasWidth = width;
    canvasHeight = height;
    canvas.width = width;
    canvas.height = height;
    const simScale = Math.min(1, MAX_SIM_SIDE / Math.max(width, height));
    const nextWidth = Math.max(64, Math.round(width * simScale));
    const nextHeight = Math.max(64, Math.round(height * simScale));
    if (nextWidth !== simWidth || nextHeight !== simHeight) {
      simWidth = nextWidth;
      simHeight = nextHeight;
      freeTargets();
      targets = [makeTarget(simWidth, simHeight), makeTarget(simWidth, simHeight)];
      for (let level = 1; level <= BLOOM_LEVELS; level++)
        bloom.push(
          makeTarget(Math.max(1, Math.ceil(simWidth / 2 ** level)), Math.max(1, Math.ceil(simHeight / 2 ** level))),
        );
      current = 0;
    }
    const fogWidth = Math.max(16, Math.ceil(width / 3));
    const fogHeight = Math.max(16, Math.ceil(height / 3));
    if (fogTarget === null || fogTarget.width !== fogWidth || fogTarget.height !== fogHeight) {
      if (fogTarget) deleteTarget(fogTarget);
      fogTarget = makeTarget(fogWidth, fogHeight);
      isFogStale = true;
    }
    return { simWidth, simHeight };
  }

  function render(frame: IChamberFrame): void {
    const read = targets[current];
    const write = targets[1 - current];
    const fogBuffer = fogTarget;
    const glow = bloom[0];
    if (!read || !write || !fogBuffer || !glow) return;

    // Advect, diffuse and evaporate last frame's vapour.
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.framebuffer);
    gl.viewport(0, 0, simWidth, simHeight);
    gl.disable(gl.BLEND);
    gl.useProgram(simProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, read.texture);
    gl.uniform1i(sim.prev, 0);
    gl.uniform2f(sim.res, simWidth, simHeight);
    gl.uniform1f(sim.unit, Math.min(simWidth, simHeight));
    gl.uniform1f(sim.dt, frame.seconds);
    gl.uniform1f(sim.flowDt, frame.flowSeconds);
    gl.uniform1f(sim.time, frame.time);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Condense this frame's droplets onto it.
    if (frame.dropCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(dropProgram);
      gl.uniform2f(dropRes, simWidth, simHeight);
      gl.bindVertexArray(dropVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, dropBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, frame.drops, 0, frame.dropCount * DROP_FLOATS);
      gl.drawArrays(gl.POINTS, 0, frame.dropCount);
      gl.disable(gl.BLEND);
    }

    // The vapour moves slowly: refresh it every other frame.
    if (frame.frame % 2 === 0 || isFogStale) {
      isFogStale = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fogBuffer.framebuffer);
      gl.viewport(0, 0, fogBuffer.width, fogBuffer.height);
      gl.useProgram(fogProgram);
      const shortSide = Math.min(canvasWidth, canvasHeight);
      gl.uniform2f(fog.aspect, canvasWidth / shortSide, canvasHeight / shortSide);
      gl.uniform1f(fog.time, frame.time);
      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Bloom: downsample the accumulation buffer five times, then add the levels back up.
    gl.bindVertexArray(emptyVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(downProgram);
    gl.uniform1i(down.src, 0);
    let source = write;
    for (const target of bloom) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.viewport(0, 0, target.width, target.height);
      gl.bindTexture(gl.TEXTURE_2D, source.texture);
      gl.uniform2f(down.texel, 1 / source.width, 1 / source.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      source = target;
    }
    gl.useProgram(upProgram);
    gl.uniform1i(up.src, 0);
    gl.uniform1f(up.gain, 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let level = bloom.length - 1; level > 0; level--) {
      const from = bloom[level];
      const into = bloom[level - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, into.framebuffer);
      gl.viewport(0, 0, into.width, into.height);
      gl.bindTexture(gl.TEXTURE_2D, from.texture);
      gl.uniform2f(up.texel, 1 / from.width, 1 / from.height);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);

    // Composite onto the canvas.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, write.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, fogBuffer.texture);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, glow.texture);
    gl.viewport(0, 0, canvasWidth, canvasHeight);
    gl.useProgram(compositeProgram);
    gl.uniform1i(composite.sim, 0);
    gl.uniform1i(composite.fog, 1);
    gl.uniform1i(composite.bloom, 2);
    gl.uniform2f(composite.res, canvasWidth, canvasHeight);
    gl.uniform1f(composite.seed, (frame.frame % 97) * 13.7);
    gl.uniform1f(composite.exposure, 1.15);
    gl.uniform1f(composite.haze, frame.haze);
    gl.uniform4fv(composite.flash, frame.flashes);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    current = 1 - current;
  }

  return {
    resize,
    render,
    dispose() {
      freeTargets();
      if (fogTarget) deleteTarget(fogTarget);
      fogTarget = null;
      for (const program of programs) gl.deleteProgram(program);
      for (const shader of shaders) gl.deleteShader(shader);
      gl.deleteBuffer(dropBuffer);
      gl.deleteVertexArray(emptyVao);
      gl.deleteVertexArray(dropVao);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
