import { Float32BufferAttribute, InstancedBufferGeometry } from "three";
import { DISC_R, DISC_T } from "./constants";

/** Face tags in the `aFace` attribute. */
const DARK_FACE = 0;
const LIT_FACE = 1;
const RIM = 2;

/**
 * One disc, instanced once per grid cell: the dark resting face toward the viewer at angle 0, the lit face behind it
 * and the rim between them, each vertex tagged with its face so the shader can finish it.
 */
export function createDiscGeometry(segments: number): InstancedBufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const faces: number[] = [];
  const index: number[] = [];
  const half = DISC_T / 2;

  function vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, face: number): number {
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    faces.push(face);
    return faces.length - 1;
  }

  function cap(z: number, nz: number, face: number): void {
    const centre = vertex(0, 0, z, 0, 0, nz, face);
    const around: number[] = [];
    for (let k = 0; k < segments; k++) {
      const angle = (k / segments) * Math.PI * 2;
      around.push(vertex(Math.cos(angle) * DISC_R, Math.sin(angle) * DISC_R, z, 0, 0, nz, face));
    }
    for (let k = 0; k < segments; k++) {
      const next = around[(k + 1) % segments];
      if (nz > 0) index.push(centre, around[k], next);
      else index.push(centre, next, around[k]);
    }
  }

  cap(half, 1, DARK_FACE);
  cap(-half, -1, LIT_FACE);
  const top: number[] = [];
  const bottom: number[] = [];
  for (let k = 0; k < segments; k++) {
    const angle = (k / segments) * Math.PI * 2;
    const x = Math.cos(angle);
    const y = Math.sin(angle);
    top.push(vertex(x * DISC_R, y * DISC_R, half, x, y, 0, RIM));
    bottom.push(vertex(x * DISC_R, y * DISC_R, -half, x, y, 0, RIM));
  }
  for (let k = 0; k < segments; k++) {
    const next = (k + 1) % segments;
    index.push(bottom[k], bottom[next], top[next], bottom[k], top[next], top[k]);
  }

  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("aFace", new Float32BufferAttribute(faces, 1));
  geometry.setIndex(index);
  return geometry;
}
