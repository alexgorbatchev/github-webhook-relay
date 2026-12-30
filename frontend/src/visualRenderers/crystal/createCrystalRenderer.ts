import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { FOG, FOG_DENSITY, INSTANCES, MAX_CANVAS_PIXELS, MAX_PIXEL_RATIO, REFLECTION_SCALE, TAU } from "./constants";
import type { ICrystalBed } from "./createCrystalBed";
import { createCrystalMaterial } from "./createCrystalMaterial";
import type { ICrystalSparkles } from "./createCrystalSparkles";
import type { ICrystalWaves } from "./createCrystalWaves";
import { createFrameGeometry } from "./createFrameGeometry";
import { createStudioEnvironment } from "./createStudioEnvironment";
import { clamp01 } from "./easing";
import { CRYSTAL_SHADERS } from "./shaders";

export interface ICrystalRenderer {
  /** Sizes the canvas, the mirror pass and the camera for the container's CSS size and pixel ratio. */
  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): void;
  /** Uploads this frame's simulation state, moves the camera to the clock's time and draws the scene. */
  render(now: number): void;
  /** Disposes every geometry, material, render target and texture, and loses the context. */
  dispose(): void;
}

export interface ICrystalRendererOptions {
  bed: ICrystalBed;
  waves: ICrystalWaves;
  sparkles: ICrystalSparkles;
  /** Camera speed; reduced motion slows it. */
  motion: number;
  /** Strength of the release light, the scene's one large flash; reduced motion softens it. */
  flash: number;
}

/** What the scene must free on disposal. */
type GpuResource = THREE.BufferGeometry | THREE.Material | THREE.WebGLRenderTarget;

const SPRITE_LAYER = 1;

function dynamic(array: Float32Array, size: number): THREE.BufferAttribute {
  return new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage);
}

function dynamicInstanced(array: Float32Array, size: number): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage);
}

/** Marks the first `count` items of an attribute for upload. */
function upload(attribute: THREE.BufferAttribute, count: number): void {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

/**
 * The crystal bed's three.js scene: an obsidian mirror floor under a dark sky, the terrace pool as one instanced
 * mesh of thin-film bismuth lit by a studio environment built in code, key and rim lights, a release light, and
 * glints and motes as additive point sprites. The camera orbits the bed's centre once every five minutes at a raised
 * angle, so the specimens fill the frame and their hollow tops show; its gaze leans toward a recent release.
 */
export function createCrystalRenderer(
  canvas: HTMLCanvasElement,
  { bed, waves, sparkles, motion, flash }: ICrystalRendererOptions,
): ICrystalRenderer {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  const disposables: GpuResource[] = [];
  const track = <T extends GpuResource>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const scene = new THREE.Scene();
  const floorGeometry = track(new THREE.PlaneGeometry(90, 90));
  let floor: Reflector | null = null;
  let terraces: THREE.InstancedMesh | null = null;

  function dispose(): void {
    if (floor) scene.remove(floor);
    floor?.dispose();
    terraces?.dispose();
    for (const item of disposables) item.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  try {
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.45;
    renderer.setClearColor(0x000000, 1);
    scene.fog = new THREE.FogExp2(new THREE.Color(FOG[0], FOG[1], FOG[2]), FOG_DENSITY);
    scene.environment = track(createStudioEnvironment(renderer)).texture;
    scene.environmentIntensity = 1;
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 320);

    const sky = new THREE.Mesh(
      track(new THREE.SphereGeometry(150, 32, 16)),
      track(
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          fog: false,
          uniforms: { uHorizon: { value: new THREE.Vector3(FOG[0], FOG[1], FOG[2]) } },
          vertexShader: CRYSTAL_SHADERS.directionVertex,
          fragmentShader: CRYSTAL_SHADERS.skyFragment,
        }),
      ),
    );
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    scene.add(sky);

    // ---- Obsidian floor ----

    const mirror = new Reflector(floorGeometry, {
      shader: {
        name: "ObsidianFloor",
        uniforms: {
          color: { value: null },
          tDiffuse: { value: null },
          textureMatrix: { value: null },
          uWaveA: { value: waves.a },
          uWaveB: { value: waves.b },
          uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
          uFog: { value: new THREE.Vector3(FOG[0], FOG[1], FOG[2]) },
          uFogDensity: { value: FOG_DENSITY },
          uLight: { value: new THREE.Vector4(0, 2, 0, 0) },
          uLightColor: { value: new THREE.Color(1, 0.8, 0.5) },
        },
        vertexShader: CRYSTAL_SHADERS.floorVertex,
        fragmentShader: CRYSTAL_SHADERS.floorFragment,
      },
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.002,
      multisample: 0,
      color: new THREE.Color(0.9, 0.88, 0.96),
    });
    floor = mirror;
    mirror.rotation.x = -Math.PI / 2;
    const floorMaterial = mirror.material;
    if (!(floorMaterial instanceof THREE.ShaderMaterial)) throw new Error("crystal: the floor has no shader material");
    // The Reflector clones its uniforms; point them back at the objects this scene updates.
    const texel = new THREE.Vector2(1 / 512, 1 / 512);
    const poolLight = new THREE.Vector4(0, 2, 0, 0);
    const poolColour = new THREE.Color(1, 0.8, 0.5);
    floorMaterial.uniforms.uWaveA.value = waves.a;
    floorMaterial.uniforms.uWaveB.value = waves.b;
    floorMaterial.uniforms.uTexel.value = texel;
    floorMaterial.uniforms.uLight.value = poolLight;
    floorMaterial.uniforms.uLightColor.value = poolColour;
    const reflection = mirror.getRenderTarget();
    reflection.texture.generateMipmaps = true;
    reflection.texture.minFilter = THREE.LinearMipmapLinearFilter;
    scene.add(mirror);

    // ---- Crystal terraces ----

    const frameGeometry = track(createFrameGeometry());
    const shapeAttribute = dynamicInstanced(bed.shapes, 4);
    const glowAttribute = dynamicInstanced(bed.glows, 4);
    const surfaceAttribute = dynamicInstanced(bed.surfaces, 4);
    frameGeometry.setAttribute("aShape", shapeAttribute);
    frameGeometry.setAttribute("aGlow", glowAttribute);
    frameGeometry.setAttribute("aSurface", surfaceAttribute);
    const pixelAngle: THREE.IUniform<number> = { value: 0.0015 };
    const crystalMaterial = track(createCrystalMaterial(waves, pixelAngle));
    const pool = new THREE.InstancedMesh(frameGeometry, crystalMaterial, INSTANCES);
    terraces = pool;
    pool.instanceMatrix = dynamicInstanced(bed.matrices, 16);
    pool.frustumCulled = false;
    pool.count = 0;
    scene.add(pool);

    // ---- Lights ----

    // Sharp direct lights: on flat mirror faces they flash a whole face at once as the angle comes round.
    const keyLight = new THREE.DirectionalLight(0xfff2e2, 2.6);
    keyLight.position.set(-6, 9, 5);
    const rimLight = new THREE.DirectionalLight(0xbcdcff, 1.6);
    rimLight.position.set(7, 4, -8);
    const releaseLight = new THREE.PointLight(0xffd6a0, 0, 18, 2);
    releaseLight.position.set(0, 2, 0);
    scene.add(keyLight, rimLight, releaseLight);

    // ---- Glints (stars, releases, sparks) and sublimation motes ----

    const glintGeometry = track(new THREE.BufferGeometry());
    const glintPosition = dynamic(sparkles.glintPositions, 3);
    const glintSprite = dynamic(sparkles.glintSprites, 4);
    glintGeometry.setAttribute("position", glintPosition);
    glintGeometry.setAttribute("aSprite", glintSprite);
    const glintUniforms = { uScale: { value: 400 } };
    const glints = new THREE.Points(
      glintGeometry,
      track(
        new THREE.ShaderMaterial({
          uniforms: glintUniforms,
          transparent: true,
          depthWrite: false,
          // sparks read like lens glints: crystal walls must not swallow them
          depthTest: false,
          blending: THREE.AdditiveBlending,
          vertexShader: CRYSTAL_SHADERS.spriteVertex,
          fragmentShader: CRYSTAL_SHADERS.glintFragment,
        }),
      ),
    );
    glints.frustumCulled = false;
    scene.add(glints);

    const moteGeometry = track(new THREE.BufferGeometry());
    const motePosition = dynamic(sparkles.motePositions, 3);
    const moteSprite = dynamic(sparkles.moteSprites, 4);
    moteGeometry.setAttribute("position", motePosition);
    moteGeometry.setAttribute("aSprite", moteSprite);
    const moteUniforms = { uScale: { value: 400 } };
    const motes = new THREE.Points(
      moteGeometry,
      track(
        new THREE.ShaderMaterial({
          uniforms: moteUniforms,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          vertexShader: CRYSTAL_SHADERS.spriteVertex,
          fragmentShader: CRYSTAL_SHADERS.moteFragment,
        }),
      ),
    );
    motes.frustumCulled = false;
    // Seen by the main camera only: pixel-sized motes alias badly in the reflection.
    motes.layers.set(SPRITE_LAYER);
    camera.layers.enable(SPRITE_LAYER);
    scene.add(motes);
    // Sprites are sized in screen pixels; the reflection renders at reduced resolution.
    let spriteScale = 400;
    const sizeSprites = (target: THREE.WebGLRenderer) => {
      const scale = target.getRenderTarget() !== null ? spriteScale * REFLECTION_SCALE : spriteScale;
      glintUniforms.uScale.value = scale;
      moteUniforms.uScale.value = scale;
    };
    glints.onBeforeRender = sizeSprites;
    motes.onBeforeRender = sizeSprites;

    // ---- Camera ----

    let width = 1;
    let height = 1;
    const target = new THREE.Vector3();

    function updateCamera(now: number): void {
      const aspect = width / height;
      const portrait = clamp01((1.05 - aspect) / 0.6);
      const hfov = THREE.MathUtils.lerp(50, 44, portrait);
      const vfov = Math.max(29, (2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(hfov / 2)) / aspect) * 180) / Math.PI);
      if (Math.abs(camera.fov - vfov) > 0.01 || Math.abs(camera.aspect - aspect) > 1e-4) {
        camera.fov = vfov;
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        spriteScale = (height * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(vfov / 2)));
        pixelAngle.value = 1 / spriteScale;
      }
      const focus = bed.focus;
      const orbit = 0.4 + now * (TAU / 300) * motion;
      // Orbit the bed's centre at a raised angle so the specimens fill the frame and their hollow tops show; only
      // the gaze turns toward a release, so the camera never walks into crystals.
      const distance = THREE.MathUtils.lerp(12.4, 5.6, portrait) + 0.7 * Math.sin(now * 0.029 * motion);
      const lift = THREE.MathUtils.lerp(6.4, 8.6, portrait) + 0.45 * Math.sin(now * 0.041 * motion + 1);
      camera.position.set(Math.cos(orbit) * distance, lift, Math.sin(orbit) * distance);
      // a steep enough pitch that the far clusters, not empty horizon, reach the top of the frame
      const beyond = THREE.MathUtils.lerp(-0.6, 1.1, portrait);
      target.set(
        focus.x * focus.weight - Math.cos(orbit) * beyond,
        THREE.MathUtils.lerp(0.2, 0.0, portrait),
        focus.z * focus.weight - Math.sin(orbit) * beyond,
      );
      camera.lookAt(target);
    }

    const resize = (cssWidth: number, cssHeight: number, devicePixelRatio: number) => {
      width = Math.max(1, cssWidth);
      height = Math.max(1, cssHeight);
      let ratio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO);
      if (width * height * ratio * ratio > MAX_CANVAS_PIXELS) ratio = Math.sqrt(MAX_CANVAS_PIXELS / (width * height));
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      const reflectionWidth = Math.max(64, Math.round(width * ratio * REFLECTION_SCALE));
      const reflectionHeight = Math.max(64, Math.round(height * ratio * REFLECTION_SCALE));
      reflection.setSize(reflectionWidth, reflectionHeight);
      texel.set(1 / reflectionWidth, 1 / reflectionHeight);
      // force the projection refresh
      camera.aspect = 0;
    };

    const render = (now: number) => {
      const count = bed.instanceCount();
      pool.count = count;
      upload(pool.instanceMatrix, count);
      upload(shapeAttribute, count);
      upload(glowAttribute, count);
      upload(surfaceAttribute, count);
      for (const attribute of [glintPosition, glintSprite, motePosition, moteSprite]) attribute.needsUpdate = true;
      const light = bed.releaseLight;
      releaseLight.color.setRGB(light.red, light.green, light.blue);
      releaseLight.intensity = light.intensity * flash * 11;
      releaseLight.position.set(light.x, 2.4, light.z);
      poolLight.set(light.x, 2.4, light.z, light.intensity * flash * 5);
      poolColour.copy(releaseLight.color);
      updateCamera(now);
      renderer.render(scene, camera);
    };

    resize(1, 1, 1);
    updateCamera(0);
    // Compile every program now, so a browser that cannot build them fails the mount rather than a frame.
    renderer.compile(scene, camera);
    return { resize, render, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
