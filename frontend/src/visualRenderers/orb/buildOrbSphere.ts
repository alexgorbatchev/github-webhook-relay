import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from "three";
import { SITES } from "./constants";

/** Cube faces: the outward normal and the two in-face axes. */
const FACES = [
  { n: [1, 0, 0], a: [0, 0, -1], b: [0, 1, 0] },
  { n: [-1, 0, 0], a: [0, 0, 1], b: [0, 1, 0] },
  { n: [0, 1, 0], a: [1, 0, 0], b: [0, 0, -1] },
  { n: [0, -1, 0], a: [1, 0, 0], b: [0, 0, 1] },
  { n: [0, 0, 1], a: [1, 0, 0], b: [0, 1, 0] },
  { n: [0, 0, -1], a: [-1, 0, 0], b: [0, 1, 0] },
];

/**
 * An equal-angle cube sphere with `segments` quads along each face edge. The vertex nearest each spike site is moved
 * onto the site, so every spike apex is a real vertex and tips stay sharp at any mesh density. The vertex shader
 * displaces it, so its bounding sphere is set to cover the tallest spikes.
 */
export function buildOrbSphere(segments: number, siteDirs: Float32Array): BufferGeometry {
  const row = segments + 1;
  const perFace = row * row;
  const positions = new Float32Array(perFace * 6 * 3);
  const tangent = (k: number) =>
    k === 0 ? -1 : k === segments ? 1 : Math.tan((-1 + (2 * k) / segments) * (Math.PI / 4));
  FACES.forEach((face, faceIndex) => {
    for (let j = 0; j <= segments; j++) {
      const b = tangent(j);
      for (let i = 0; i <= segments; i++) {
        const a = tangent(i);
        const x = face.n[0] + a * face.a[0] + b * face.b[0];
        const y = face.n[1] + a * face.a[1] + b * face.b[1];
        const z = face.n[2] + a * face.a[2] + b * face.b[2];
        const length = Math.hypot(x, y, z);
        const offset = (faceIndex * perFace + j * row + i) * 3;
        positions[offset] = x / length;
        positions[offset + 1] = y / length;
        positions[offset + 2] = z / length;
      }
    }
  });
  for (let site = 0; site < SITES; site++) {
    const qx = siteDirs[site * 3];
    const qy = siteDirs[site * 3 + 1];
    const qz = siteDirs[site * 3 + 2];
    let best = 0;
    let bestDot = -2;
    FACES.forEach((face, faceIndex) => {
      const d = qx * face.n[0] + qy * face.n[1] + qz * face.n[2];
      if (d > bestDot) {
        bestDot = d;
        best = faceIndex;
      }
    });
    const face = FACES[best];
    const a = (qx * face.a[0] + qy * face.a[1] + qz * face.a[2]) / bestDot;
    const b = (qx * face.b[0] + qy * face.b[1] + qz * face.b[2]) / bestDot;
    const i = Math.round(((Math.atan(a) / (Math.PI / 4) + 1) / 2) * segments);
    const j = Math.round(((Math.atan(b) / (Math.PI / 4) + 1) / 2) * segments);
    // Vertices on shared face edges stay put.
    if (i <= 0 || i >= segments || j <= 0 || j >= segments) continue;
    const offset = (best * perFace + j * row + i) * 3;
    positions[offset] = qx;
    positions[offset + 1] = qy;
    positions[offset + 2] = qz;
  }
  const indices = new Uint32Array(segments * segments * 6 * 6);
  let n = 0;
  for (let faceIndex = 0; faceIndex < 6; faceIndex++) {
    for (let j = 0; j < segments; j++) {
      for (let i = 0; i < segments; i++) {
        const v00 = faceIndex * perFace + j * row + i;
        const v10 = v00 + 1;
        const v01 = v00 + row;
        const v11 = v01 + 1;
        indices[n++] = v00;
        indices[n++] = v10;
        indices[n++] = v11;
        indices[n++] = v00;
        indices[n++] = v11;
        indices[n++] = v01;
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.boundingSphere = new Sphere(new Vector3(), 1.8);
  return geometry;
}
