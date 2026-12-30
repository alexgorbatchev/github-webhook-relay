import * as THREE from "three";

/** Four vertices, each x, y, z and 1 when it sits on the inner rim. */
type Quad = readonly [THREE.Vector4Tuple, THREE.Vector4Tuple, THREE.Vector4Tuple, THREE.Vector4Tuple];

interface IFrameSide {
  corners: readonly [THREE.Vector2Tuple, THREE.Vector2Tuple];
  normal: THREE.Vector3Tuple;
}

const SIDES: readonly IFrameSide[] = [
  {
    corners: [
      [1, -1],
      [1, 1],
    ],
    normal: [1, 0, 0],
  },
  {
    corners: [
      [-1, 1],
      [-1, -1],
    ],
    normal: [-1, 0, 0],
  },
  {
    corners: [
      [1, 1],
      [-1, 1],
    ],
    normal: [0, 0, 1],
  },
  {
    corners: [
      [-1, -1],
      [1, -1],
    ],
    normal: [0, 0, -1],
  },
];

/** A vertex with its inner rim pulled in to half size, to judge which way a quad faces. */
const atHalfInner = (vertex: THREE.Vector4Tuple): THREE.Vector3Tuple =>
  vertex[3] ? [vertex[0] * 0.5, vertex[1], vertex[2] * 0.5] : [vertex[0], vertex[1], vertex[2]];

/**
 * A square frame: outer half-size 1, height 1, with an inner half-size set per instance through `aShape.x`.
 * Vertices on the inner rim carry `aInner = 1` so the vertex shader can pull them inward.
 */
export function createFrameGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const inner: number[] = [];
  const indices: number[] = [];

  function quad(vertices: Quad, normal: THREE.Vector3Tuple): void {
    const base = positions.length / 3;
    for (const [x, y, z, isInner] of vertices) {
      positions.push(x, y, z);
      normals.push(normal[0], normal[1], normal[2]);
      inner.push(isInner);
    }
    // Pick the winding that faces along the normal, judged with the inner rim at half size.
    const a = atHalfInner(vertices[0]);
    const b = atHalfInner(vertices[1]);
    const c = atHalfInner(vertices[2]);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cross = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const facing = cross[0] * normal[0] + cross[1] * normal[1] + cross[2] * normal[2];
    if (facing >= 0) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  for (const { corners, normal } of SIDES) {
    const [[ax, az], [bx, bz]] = corners;
    quad(
      [
        [ax, 1, az, 0],
        [bx, 1, bz, 0],
        [bx, 1, bz, 1],
        [ax, 1, az, 1],
      ],
      [0, 1, 0],
    );
    quad(
      [
        [ax, 0, az, 0],
        [bx, 0, bz, 0],
        [bx, 0, bz, 1],
        [ax, 0, az, 1],
      ],
      [0, -1, 0],
    );
    quad(
      [
        [ax, 0, az, 0],
        [bx, 0, bz, 0],
        [bx, 1, bz, 0],
        [ax, 1, az, 0],
      ],
      normal,
    );
    quad(
      [
        [ax, 0, az, 1],
        [bx, 0, bz, 1],
        [bx, 1, bz, 1],
        [ax, 1, az, 1],
      ],
      [-normal[0], -normal[1], -normal[2]],
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("aInner", new THREE.Float32BufferAttribute(inner, 1));
  geometry.setIndex(indices);
  return geometry;
}
