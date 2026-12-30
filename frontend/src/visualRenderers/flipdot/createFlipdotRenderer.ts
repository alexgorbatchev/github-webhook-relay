import {
  DataTexture,
  Euler,
  FloatType,
  Group,
  HalfFloatType,
  MathUtils,
  Matrix3,
  Mesh,
  NearestFilter,
  NeutralToneMapping,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import type { IUniform, Texture } from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import {
  DEPTH,
  DRIFT_X,
  DRIFT_Y,
  FLIPDOT_SHADERS,
  FOV,
  MODULE_H,
  MODULE_W,
  PALETTE_BASE,
  PALETTE_FINISH,
  SEAM,
  TILT_X,
  TILT_Y,
} from "./constants";
import { createAxleGeometry } from "./createAxleGeometry";
import { createDiscGeometry } from "./createDiscGeometry";
import type { IFlipdotGrid, IFlipdotMotion } from "./types";

export interface IFlipdotFrame {
  /** The scene clock the flip commands are timed on, in seconds. */
  time: number;
  /** Seconds since the scene opened, never rebased: the wall's drift and the key light's wander follow it. */
  elapsed: number;
  /** Seconds since the last frame. */
  seconds: number;
  /** Whether the flip commands changed since the last frame and must be uploaded. */
  isChanged: boolean;
}

export interface IFlipdotRenderer {
  /**
   * Sizes the canvas and camera for a container of `width` by `height` CSS pixels and returns the disc grid that
   * covers the view at any drift, with its visible part. After the grid's size changes, hand the renderer the new
   * commands with `setCommands`.
   */
  layout(width: number, height: number): IFlipdotGrid;
  /** The board's flip commands, four floats per disc of the current grid, as the pose pass's input. */
  setCommands(commands: Float32Array<ArrayBuffer>): void;
  render(frame: IFlipdotFrame): void;
  /** Frees every geometry, material, texture, render target and pass, and loses the context. */
  dispose(): void;
}

/** Device pixel ratio at most. */
const MAX_PIXEL_RATIO = 1.5;
/** Disc pitch in CSS pixels: a fortieth of the container's short side, within these bounds. */
const MIN_PITCH = 11;
const MAX_PITCH = 34;
/** Discs kept clear of the view's edges when choosing where events land. */
const EDGE_INSET = 2.5;

const toOdd = (count: number) => count + 1 - (count % 2);

/**
 * The wall's three.js scene: instanced discs and axles in front of a shadow-traced backboard, lit by a wandering
 * softbox key, then bloom, a shallow-focus pass and neutral tone mapping. A one-texel-per-disc pose pass turns the
 * flip commands into every disc's angle and face colour each frame; the disc, axle and board shaders read it.
 */
export function createFlipdotRenderer(
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  motion: IFlipdotMotion,
): IFlipdotRenderer {
  const pixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const renderer = new WebGLRenderer({ canvas, context, antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(pixelRatio);
  renderer.setClearColor(0x040507, 1);
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 1, 1000);
  const wall = new Group();
  scene.add(wall);

  const composer = new EffectComposer(renderer, new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 }));
  composer.setPixelRatio(pixelRatio);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new Vector2(4, 4), 0.34, 0.3, 1.7);
  const focusTexel = new Vector2(1, 1);
  const focus = new ShaderPass(
    new ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uTexel: { value: focusTexel }, uScale: { value: pixelRatio } },
      vertexShader: FLIPDOT_SHADERS.focusVertex,
      fragmentShader: FLIPDOT_SHADERS.focusFragment,
    }),
  );
  const output = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(focus);
  composer.addPass(output);

  // Shared uniforms: the materials hold the same uniform objects, so one write updates every pass.
  const keyWorld = new Vector3(-0.62, 0.5, 0.6).normalize();
  const boxWorld = new Vector3(-0.5, 0.52, 0.69).normalize();
  const lightLocal = new Vector3();
  const wallBasis = new Matrix3();
  const wallInverse = new Quaternion();
  const offset = new Vector2();
  const resolution = new Vector2(1, 1);
  const focusPoint = new Vector2();
  const colsUniform: IUniform<number> = { value: 1 };
  const rowsUniform: IUniform<number> = { value: 1 };
  const spanUniform: IUniform<number> = { value: 40 };
  const poseUniform: IUniform<Texture | null> = { value: null };
  const stateUniform: IUniform<Texture | null> = { value: null };
  const timeUniform: IUniform<number> = { value: 0 };
  const common = {
    uOff: { value: offset },
    uCols: colsUniform,
    uRows: rowsUniform,
    uKeyDir: { value: keyWorld },
    uBoxDir: { value: boxWorld },
    uKeyColor: { value: new Vector3(3.1, 2.9, 2.6) },
    uFillDir: { value: new Vector3(0.7, -0.35, 0.62).normalize() },
    uFillColor: { value: new Vector3(0.1, 0.13, 0.2) },
    uResolution: { value: resolution },
    uFocus: { value: focusPoint },
    uSpan: spanUniform,
    uPose: poseUniform,
  };

  const discMaterial = new ShaderMaterial({
    vertexShader: FLIPDOT_SHADERS.discVertex,
    fragmentShader: FLIPDOT_SHADERS.discFragment,
    uniforms: {
      ...common,
      uPalette: { value: PALETTE_BASE.map(([red, green, blue]) => new Vector3(red, green, blue)) },
      uFinish: {
        value: PALETTE_FINISH.map(([metal, along, across, glow]) => new Vector4(metal, along, across, glow)),
      },
    },
  });
  const axleMaterial = new ShaderMaterial({
    vertexShader: FLIPDOT_SHADERS.axleVertex,
    fragmentShader: FLIPDOT_SHADERS.axleFragment,
    uniforms: { ...common },
  });
  const boardMaterial = new ShaderMaterial({
    vertexShader: FLIPDOT_SHADERS.boardVertex,
    fragmentShader: FLIPDOT_SHADERS.boardFragment,
    uniforms: { ...common, uLightLocal: { value: lightLocal }, uWallBasis: { value: wallBasis } },
  });

  const discGeometry = createDiscGeometry(24);
  const axleGeometry = createAxleGeometry();
  const discs = new Mesh(discGeometry, discMaterial);
  const axles = new Mesh(axleGeometry, axleMaterial);
  discs.frustumCulled = false;
  discs.renderOrder = 0;
  axles.frustumCulled = false;
  axles.renderOrder = 1;
  wall.add(discs, axles);
  let board: Mesh | null = null;

  // The pose pass: one texel per disc.
  const poseMaterial = new ShaderMaterial({
    vertexShader: FLIPDOT_SHADERS.poseVertex,
    fragmentShader: FLIPDOT_SHADERS.poseFragment,
    uniforms: {
      uOff: common.uOff,
      uCols: colsUniform,
      uRows: rowsUniform,
      uState: stateUniform,
      uTime: timeUniform,
      uSwing: { value: motion.swing },
    },
    depthTest: false,
    depthWrite: false,
  });
  const poseQuad = new Mesh(new PlaneGeometry(2, 2), poseMaterial);
  poseQuad.frustumCulled = false;
  const poseScene = new Scene();
  poseScene.add(poseQuad);
  const poseCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let poseTarget: WebGLRenderTarget | null = null;
  let stateTexture: DataTexture | null = null;

  let cols = 0;
  let rows = 0;
  let offsetX = 0;
  let offsetY = 0;
  const euler = new Euler();
  const quaternion = new Quaternion();
  const inverse = new Quaternion();
  const normal = new Vector3();
  const ray = new Vector3();
  const hit = new Vector3();
  const corners = [new Vector2(-1, -1), new Vector2(1, -1), new Vector2(1, 1), new Vector2(-1, 1)];

  /** Where the view's corners meet the wall plane when the wall is turned by `rx` and `ry`, in wall coordinates. */
  function wallPoints(rx: number, ry: number): Vector2[] {
    euler.set(rx, ry, 0);
    quaternion.setFromEuler(euler);
    normal.set(0, 0, 1).applyQuaternion(quaternion);
    inverse.copy(quaternion).invert();
    return corners.map((corner) => {
      ray.set(corner.x, corner.y, 0.5).unproject(camera).sub(camera.position).normalize();
      const distance = -camera.position.dot(normal) / ray.dot(normal);
      hit.copy(camera.position).addScaledVector(ray, distance).applyQuaternion(inverse);
      return new Vector2(hit.x, hit.y);
    });
  }

  function colAt(x: number): number {
    const position = x + offsetX + 0.5;
    const module = Math.floor(position / (MODULE_W + SEAM));
    const within = Math.min(MODULE_W - 1, Math.floor(position - module * (MODULE_W + SEAM)));
    return module * MODULE_W + within;
  }

  function rowAt(y: number): number {
    const position = offsetY - y + 0.5;
    const module = Math.floor(position / (MODULE_H + SEAM));
    const within = Math.min(MODULE_H - 1, Math.floor(position - module * (MODULE_H + SEAM)));
    return module * MODULE_H + within;
  }

  function rebuildGrid(nextCols: number, nextRows: number): void {
    cols = nextCols;
    rows = nextRows;
    colsUniform.value = cols;
    rowsUniform.value = rows;
    discGeometry.instanceCount = cols * rows;
    axleGeometry.instanceCount = cols * rows;
    poseTarget?.dispose();
    poseTarget = new WebGLRenderTarget(cols, rows, {
      type: HalfFloatType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    poseUniform.value = poseTarget.texture;
    if (board) {
      wall.remove(board);
      board.geometry.dispose();
    }
    const boardGeometry = new PlaneGeometry(2 * offsetX + 4, 2 * offsetY + 4);
    boardGeometry.translate(0, 0, -DEPTH);
    board = new Mesh(boardGeometry, boardMaterial);
    board.frustumCulled = false;
    board.renderOrder = 2;
    wall.add(board);
  }

  return {
    layout(cssWidth, cssHeight) {
      const width = Math.max(1, cssWidth);
      const height = Math.max(1, cssHeight);
      renderer.setSize(width, height, false);
      composer.setSize(width, height);
      focusTexel.set(1 / (width * pixelRatio), 1 / (height * pixelRatio));
      resolution.set(width * pixelRatio, height * pixelRatio);
      const pitch = Math.max(MIN_PITCH, Math.min(MAX_PITCH, Math.min(width, height) / 40));
      const distance = height / pitch / (2 * Math.tan(MathUtils.degToRad(FOV / 2)));
      camera.aspect = width / height;
      camera.near = distance * 0.4;
      camera.far = distance * 2.5;
      camera.position.set(0, 0, distance);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();

      // Size the grid to cover the view at every extreme of the drift.
      let maxX = 0;
      let maxY = 0;
      for (const signX of [-1, 1]) {
        for (const signY of [-1, 1]) {
          for (const point of wallPoints(TILT_X + signX * DRIFT_X, TILT_Y + signY * DRIFT_Y)) {
            maxX = Math.max(maxX, Math.abs(point.x));
            maxY = Math.max(maxY, Math.abs(point.y));
          }
        }
      }
      // Odd module counts centre a module, not a seam, in the view: the camera faces the centre head-on and keeps it
      // in focus, so a seam there would read as a crack down the middle of the wall.
      const modulesX = toOdd(Math.ceil((2 * (maxX + 1.5) + SEAM) / (MODULE_W + SEAM)));
      const modulesY = toOdd(Math.ceil((2 * (maxY + 1.5) + SEAM) / (MODULE_H + SEAM)));
      offsetX = (modulesX * MODULE_W - 1 + (modulesX - 1) * SEAM) / 2;
      offsetY = (modulesY * MODULE_H - 1 + (modulesY - 1) * SEAM) / 2;
      offset.set(offsetX, offsetY);
      const [bottomLeft, bottomRight, topRight, topLeft] = wallPoints(TILT_X, TILT_Y);
      const left = Math.max(bottomLeft.x, topLeft.x) + EDGE_INSET;
      const right = Math.min(bottomRight.x, topRight.x) - EDGE_INSET;
      const bottom = Math.max(bottomLeft.y, bottomRight.y) + EDGE_INSET;
      const top = Math.min(topRight.y, topLeft.y) - EDGE_INSET;
      focusPoint.set(left * 0.55, top * 0.75);
      spanUniform.value = Math.max(right - left, top - bottom) * 0.72;
      if (modulesX * MODULE_W !== cols || modulesY * MODULE_H !== rows) {
        rebuildGrid(modulesX * MODULE_W, modulesY * MODULE_H);
      }
      return {
        cols,
        rows,
        firstCol: Math.max(0, colAt(left)),
        lastCol: Math.min(cols - 1, colAt(right)),
        firstRow: Math.max(0, rowAt(top)),
        lastRow: Math.min(rows - 1, rowAt(bottom)),
      };
    },
    setCommands(commands) {
      stateTexture?.dispose();
      stateTexture = new DataTexture(commands, cols, rows, RGBAFormat, FloatType);
      stateTexture.minFilter = NearestFilter;
      stateTexture.magFilter = NearestFilter;
      stateTexture.needsUpdate = true;
      stateUniform.value = stateTexture;
    },
    render(frame) {
      if (!poseTarget || !stateTexture) return;
      if (frame.isChanged) stateTexture.needsUpdate = true;
      const drift = frame.elapsed * motion.drift;
      wall.rotation.set(
        TILT_X + DRIFT_X * Math.sin((drift * Math.PI * 2) / 83),
        TILT_Y + DRIFT_Y * Math.sin((drift * Math.PI * 2) / 127 + 1.3),
        0,
      );
      wall.updateMatrixWorld();
      wallBasis.setFromMatrix4(wall.matrixWorld);
      // The key light wanders slowly, so the sheen on the resting discs drifts across the wall.
      const sway = Math.sin((drift * Math.PI * 2) / 170);
      const lift = Math.sin((drift * Math.PI * 2) / 233 + 0.7);
      keyWorld.set(-0.62 + 0.16 * sway, 0.5 + 0.08 * lift, 0.6).normalize();
      boxWorld.set(-0.5 + 0.16 * sway, 0.52 + 0.08 * lift, 0.69).normalize();
      lightLocal.copy(keyWorld).applyQuaternion(wallInverse.copy(wall.quaternion).invert());
      timeUniform.value = frame.time;
      renderer.setRenderTarget(poseTarget);
      renderer.render(poseScene, poseCamera);
      renderer.setRenderTarget(null);
      composer.render(frame.seconds);
    },
    dispose() {
      discGeometry.dispose();
      axleGeometry.dispose();
      board?.geometry.dispose();
      poseQuad.geometry.dispose();
      for (const material of [discMaterial, axleMaterial, boardMaterial, poseMaterial]) material.dispose();
      stateTexture?.dispose();
      poseTarget?.dispose();
      renderPass.dispose();
      bloom.dispose();
      focus.dispose();
      output.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
