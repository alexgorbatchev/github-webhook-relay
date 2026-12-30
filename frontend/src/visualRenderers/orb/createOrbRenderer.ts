import {
  AdditiveBlending,
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  Euler,
  FloatType,
  Group,
  HalfFloatType,
  LinearFilter,
  MathUtils,
  Mesh,
  NearestFilter,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import type { BufferGeometry } from "three";
import { buildOrbSphere } from "./buildOrbSphere";
import {
  FLOOR_Y,
  LIGHTS,
  MOUND_H,
  MOUND_W,
  ORB_SHADERS,
  SITE_H,
  SITE_W,
  SPIKE_HEIGHT,
  SPIKE_PROFILE,
  SPIKE_RADIUS,
  TAU,
} from "./constants";
import type { IOrbField } from "./createOrbField";
import type { IOrbLattice } from "./createOrbLattice";

export interface IOrbRenderer {
  /** Sizes the drawing buffer to the container and frames the camera for its aspect. */
  resize(): void;
  /** Turns the orb, updates the shader inputs from the field and draws a frame. */
  render(seconds: number, time: number, failMood: number): void;
  /** Sheds pixels, then mesh density, while frames run long; regains pixels while they are fast. */
  adapt(rawSeconds: number): void;
  /** Frees every geometry, material and texture and loses the context. */
  dispose(): void;
}

/** Stage aspects between which the camera moves from the landscape framing to the prototype's tall-phone one. */
const TALL_FROM = 0.62 / 0.8;
const TALL_AT = 0.46;
/** Drawing-buffer pixels per CSS pixel before the adaptive loop sheds any. */
const MAX_PIXEL_RATIO = 1.5;

/** Softbox uniforms: direction and half-width; right axis and half-height; up axis and corner radius; colour and edge. */
function softboxUniforms() {
  const c = new Float32Array(16);
  const r = new Float32Array(16);
  const u = new Float32Array(16);
  const k = new Float32Array(16);
  LIGHTS.forEach((light, index) => {
    const dir = new Vector3().fromArray(light.dir).normalize();
    const up = new Vector3().fromArray(light.up);
    up.addScaledVector(dir, -up.dot(dir)).normalize();
    const right = new Vector3().crossVectors(up, dir).normalize();
    c.set([dir.x, dir.y, dir.z, light.ext[0]], index * 4);
    r.set([right.x, right.y, right.z, light.ext[1]], index * 4);
    u.set([up.x, up.y, up.z, light.radius], index * 4);
    k.set(
      [light.color[0] * light.power, light.color[1] * light.power, light.color[2] * light.power, light.soft],
      index * 4,
    );
  });
  return { c, r, u, k };
}

/**
 * Draws the ferrofluid orb with three.js: a dense cube sphere displaced in the vertex shader by the field's spike
 * sites, mound texture, swells and shockwaves, shaded per pixel against analytic studio softboxes; a coarser mirrored
 * copy under the floor plane for the reflection; a backdrop gradient; and an additive pool of floor light. The
 * drawing buffer runs at 1.5 pixels per CSS pixel, and long frames shed resolution and then mesh density.
 */
export function createOrbRenderer(
  container: HTMLElement,
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  lattice: IOrbLattice,
  field: IOrbField,
  motion: number,
): IOrbRenderer {
  const renderer = new WebGLRenderer({ canvas, context, antialias: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x020203, 1);
  const isFloatLinear = renderer.extensions.has("OES_texture_float_linear");

  const siteTexture = new DataTexture(field.siteData, SITE_W, SITE_H, RGBAFormat, FloatType);
  siteTexture.minFilter = NearestFilter;
  siteTexture.magFilter = NearestFilter;
  siteTexture.generateMipmaps = false;
  siteTexture.needsUpdate = true;

  // Without linear filtering of float textures the mound goes up as half floats.
  const moundHalf = isFloatLinear ? null : new Uint16Array(MOUND_W * MOUND_H * 4);
  const moundTexture = new DataTexture(
    moundHalf ?? field.moundData,
    MOUND_W,
    MOUND_H,
    RGBAFormat,
    moundHalf ? HalfFloatType : FloatType,
  );
  moundTexture.wrapS = RepeatWrapping;
  moundTexture.wrapT = ClampToEdgeWrapping;
  moundTexture.minFilter = LinearFilter;
  moundTexture.magFilter = LinearFilter;
  moundTexture.generateMipmaps = false;
  moundTexture.needsUpdate = true;

  const lights = softboxUniforms();
  const resolution = new Vector2(1, 1);
  const shared = {
    uSites: { value: siteTexture },
    uMound: { value: moundTexture },
    uShockA: { value: field.shockA },
    uShockB: { value: field.shockB },
    uSwellA: { value: field.swellA },
    uSwellB: { value: field.swellB },
    uSwellC: { value: field.swellC },
    uSpikeR: { value: SPIKE_RADIUS },
    uSpikeH: { value: SPIKE_HEIGHT },
    uProfile: { value: SPIKE_PROFILE },
    uLC: { value: lights.c },
    uLR: { value: lights.r },
    uLU: { value: lights.u },
    uLK: { value: lights.k },
    uResolution: { value: resolution },
    uLightGain: { value: 1 },
    uIrid: { value: 0.3 },
    uF0: { value: 0.05 },
    uFloorY: { value: FLOOR_Y },
  };
  const orbMaterial = new ShaderMaterial({
    uniforms: { ...shared, uMirror: { value: 0 } },
    vertexShader: ORB_SHADERS.orbVertex,
    fragmentShader: ORB_SHADERS.orbFragment,
  });
  const mirrorMaterial = new ShaderMaterial({
    uniforms: { ...shared, uMirror: { value: 1 } },
    vertexShader: ORB_SHADERS.orbVertex,
    fragmentShader: ORB_SHADERS.orbFragment,
  });
  const backdropMaterial = new ShaderMaterial({
    uniforms: { uResolution: shared.uResolution },
    vertexShader: ORB_SHADERS.backdropVertex,
    fragmentShader: ORB_SHADERS.backdropFragment,
    depthTest: false,
    depthWrite: false,
  });
  const shadow = new Vector3(0.5, -0.55, 0.9);
  const floorMaterial = new ShaderMaterial({
    uniforms: { uResolution: shared.uResolution, uLightGain: shared.uLightGain, uShadow: { value: shadow } },
    vertexShader: ORB_SHADERS.floorVertex,
    fragmentShader: ORB_SHADERS.floorFragment,
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });

  // Mesh levels: tips are snapped to vertices, so the coarser level stays sharp and only the spike flanks get
  // slightly more faceted. The adaptive loop drops to it if frames run long.
  const isSmall = Math.min(container.clientWidth, container.clientHeight) < 560;
  const meshLevels = isSmall ? [144, 112] : [168, 120];
  let meshLevel = 0;
  let orbGeometry: BufferGeometry = buildOrbSphere(meshLevels[0], lattice.siteDirs);
  const mirrorGeometry = buildOrbSphere(96, lattice.siteDirs);
  const backdropGeometry = new PlaneGeometry(2, 2);
  const floorGeometry = new PlaneGeometry(40, 40);

  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.1, 100);
  const backdropMesh = new Mesh(backdropGeometry, backdropMaterial);
  backdropMesh.frustumCulled = false;
  backdropMesh.renderOrder = -10;
  const orb = new Mesh(orbGeometry, orbMaterial);
  orb.frustumCulled = false;
  orb.renderOrder = 10;
  const mirrorGroup = new Group();
  mirrorGroup.position.y = 2 * FLOOR_Y;
  mirrorGroup.scale.y = -1;
  const mirrorOrb = new Mesh(mirrorGeometry, mirrorMaterial);
  mirrorOrb.frustumCulled = false;
  mirrorOrb.renderOrder = 0;
  mirrorGroup.add(mirrorOrb);
  const floor = new Mesh(floorGeometry, floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  floor.renderOrder = 20;
  scene.add(backdropMesh, mirrorGroup, floor, orb);

  const spinAxis = new Vector3(0.22, 1, 0.12).normalize();
  orb.quaternion.setFromEuler(new Euler(1.1, 0.4, -0.3));
  const spinStep = new Quaternion();

  // The prototype's cap. The dashboard's stage is far smaller than the full viewport the prototype budgeted for, so
  // standard-density screens render at the cap too: the extra samples smooth the spike flanks along the silhouette.
  const basePixelRatio = MAX_PIXEL_RATIO;
  let pixelRatio = basePixelRatio;
  let ceiling = basePixelRatio;
  let frameAverage = 1 / 60;
  let slowFor = 0;
  let fastFor = 0;

  function resize(): void {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    renderer.getDrawingBufferSize(resolution);
    const aspect = width / height;
    camera.aspect = aspect;
    const tanV = Math.tan(MathUtils.degToRad(camera.fov / 2));
    const radius = 1.3;
    // The orb fills a fixed share of the height until the stage gets too narrow for that, then of the width. Below
    // that aspect the view tilts down towards the prototype's tall-phone framing, with the reflection underneath;
    // a square phone stage keeps the landscape framing.
    const distance = radius / (tanV * Math.min(0.62, aspect * 0.8));
    const tall = Math.min(1, Math.max(0, (TALL_FROM - aspect) / (TALL_FROM - TALL_AT)));
    const elevation = MathUtils.degToRad(8 + 2 * tall);
    camera.position.set(0, Math.sin(elevation) * distance, Math.cos(elevation) * distance);
    camera.lookAt(0, -0.42 - 0.48 * tall, 0);
    camera.updateProjectionMatrix();
  }
  resize();

  return {
    resize,
    render(seconds, time, failMood) {
      siteTexture.needsUpdate = true;
      if (moundHalf) {
        for (let index = 0; index < moundHalf.length; index++)
          moundHalf[index] = DataUtils.toHalfFloat(field.moundData[index]);
      }
      moundTexture.needsUpdate = true;
      shared.uLightGain.value = field.lightGain();
      shared.uIrid.value = field.iridescence();
      // Kicker and rim lights shift toward crimson under failure pressure.
      for (let index = 2; index <= 3; index++) {
        const light = LIGHTS[index];
        const mix = failMood * 0.8;
        lights.k[index * 4] = light.power * (light.color[0] * (1 - mix) + 1.0 * mix);
        lights.k[index * 4 + 1] = light.power * (light.color[1] * (1 - mix) + 0.025 * mix);
        lights.k[index * 4 + 2] = light.power * (light.color[2] * (1 - mix) + 0.04 * mix);
      }

      const spin = (TAU / 95 + field.spinKick()) * motion;
      spinStep.setFromAxisAngle(spinAxis, spin * seconds);
      orb.quaternion.premultiply(spinStep).normalize();
      orb.position.y = 0.045 * Math.sin(time * 0.55 * motion);
      mirrorOrb.position.copy(orb.position);
      mirrorOrb.quaternion.copy(orb.quaternion);
      shadow.set(0.5, -0.55, 0.9 + 0.2 * orb.position.y);
      renderer.render(scene, camera);
    },
    adapt(rawSeconds) {
      frameAverage += (Math.min(rawSeconds, 0.25) - frameAverage) * 0.05;
      slowFor = frameAverage > 1 / 45 ? slowFor + rawSeconds : 0;
      fastFor = frameAverage < 1 / 57 ? fastFor + rawSeconds : 0;
      if (slowFor > 2.5) {
        slowFor = 0;
        // Shed pixels first, then vertices, then pixels again down to the floor.
        if (pixelRatio > Math.max(0.75, basePixelRatio * 0.75) || (meshLevel > 0 && pixelRatio > 0.6)) {
          ceiling = Math.min(ceiling, pixelRatio * 0.95);
          pixelRatio = Math.max(0.6, pixelRatio * 0.85);
          resize();
        } else if (meshLevel === 0) {
          meshLevel = 1;
          const coarse = buildOrbSphere(meshLevels[1], lattice.siteDirs);
          orb.geometry = coarse;
          orbGeometry.dispose();
          orbGeometry = coarse;
        }
      } else if (fastFor > 10 && pixelRatio < ceiling) {
        pixelRatio = Math.min(ceiling, pixelRatio * 1.08);
        fastFor = 0;
        resize();
      }
    },
    dispose() {
      for (const geometry of [orbGeometry, mirrorGeometry, backdropGeometry, floorGeometry]) geometry.dispose();
      for (const material of [orbMaterial, mirrorMaterial, backdropMaterial, floorMaterial]) material.dispose();
      siteTexture.dispose();
      moundTexture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
