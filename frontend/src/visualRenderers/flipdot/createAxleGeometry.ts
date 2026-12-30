import { BoxGeometry, CylinderGeometry, Float32BufferAttribute, InstancedBufferGeometry } from "three";
import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { DEPTH } from "./constants";

/** Side tags in the `aSide` attribute: the shader drops left posts except on a module's first column. */
const STUB = 0;
const RIGHT_POST = 1;
const LEFT_POST = -1;

function tagged(geometry: BufferGeometry, side: number): BufferGeometry {
  geometry.deleteAttribute("uv");
  geometry.setAttribute(
    "aSide",
    new Float32BufferAttribute(new Float32Array(geometry.getAttribute("position").count).fill(side), 1),
  );
  return geometry;
}

function stub(x: number): BufferGeometry {
  const geometry = new CylinderGeometry(0.022, 0.022, 0.16, 8, 1, true);
  geometry.rotateZ(Math.PI / 2);
  geometry.translate(x, 0, 0);
  return geometry;
}

function post(x: number): BufferGeometry {
  const geometry = new BoxGeometry(0.07, 0.12, DEPTH + 0.04);
  geometry.translate(x, 0, -DEPTH / 2 + 0.02);
  return geometry;
}

/**
 * Each cell's axle hardware, instanced once per cell: two axle stubs from the disc rim to the bearing posts (the disc
 * hides the rest of the axle) and the two posts down to the backboard.
 */
export function createAxleGeometry(): InstancedBufferGeometry {
  const parts = [
    tagged(stub(0.42), STUB),
    tagged(stub(-0.42), STUB),
    tagged(post(0.5), RIGHT_POST),
    tagged(post(-0.5), LEFT_POST),
  ];
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  const geometry = new InstancedBufferGeometry();
  for (const name of ["position", "normal", "aSide"]) geometry.setAttribute(name, merged.getAttribute(name));
  geometry.setIndex(merged.getIndex());
  merged.dispose();
  return geometry;
}
