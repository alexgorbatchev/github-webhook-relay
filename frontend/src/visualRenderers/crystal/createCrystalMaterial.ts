import * as THREE from "three";
import type { ICrystalWaves } from "./createCrystalWaves";
import { CRYSTAL_SHADERS } from "./shaders";

function patch(source: string, chunks: Record<string, string>): string {
  let patched = source;
  for (const [include, chunk] of Object.entries(chunks)) {
    if (!patched.includes(include)) throw new Error(`crystal shader: ${include} is missing`);
    patched = patched.replace(include, chunk);
  }
  return patched;
}

/**
 * Bismuth: a mirror metal whose Fresnel reflectance is the oxide film's interference spectrum, with bevelled edges
 * that catch the softboxes. Per-terrace instance attributes (`aShape`, `aGlow`, `aSurface`) carry the film
 * thickness, oxidation, glow, fault lines, lustre and exposed edges; the bloom waves sweep the film's colour as they
 * pass. `pixelAngle` is the world size of one pixel per unit of view depth, so bevels stay a few pixels wide.
 */
export function createCrystalMaterial(waves: ICrystalWaves, pixelAngle: THREE.IUniform<number>): THREE.Material {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 1,
    roughness: 0.08,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWaveA = { value: waves.a };
    shader.uniforms.uWaveB = { value: waves.b };
    shader.uniforms.uPixelAngle = pixelAngle;
    shader.vertexShader = patch(shader.vertexShader, CRYSTAL_SHADERS.crystalVertex);
    shader.fragmentShader = patch(shader.fragmentShader, CRYSTAL_SHADERS.crystalFragment);
  };
  material.customProgramCacheKey = () => "crystal-bed-thin-film-v2";
  return material;
}
