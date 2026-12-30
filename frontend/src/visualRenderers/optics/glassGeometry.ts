import { OUTLINE_SAMPLES, TAU } from "./constants";
import type { IDisc, IGlassGeometry, IPlane } from "./types";

/** Distance from (`ox`, `oy`) along the unit direction (`ux`, `uy`) to where it leaves a convex CSG shape. */
function exitDistance(
  discs: readonly IDisc[],
  planes: readonly IPlane[],
  ox: number,
  oy: number,
  ux: number,
  uy: number,
): number {
  let distance = Infinity;
  for (const disc of discs) {
    const lx = ox - disc.centerX;
    const ly = oy - disc.centerY;
    const b = lx * ux + ly * uy;
    const h = b * b - (lx * lx + ly * ly - disc.radius * disc.radius);
    if (h >= 0) distance = Math.min(distance, -b + Math.sqrt(h));
  }
  for (const plane of planes) {
    const dn = plane.normalX * ux + plane.normalY * uy;
    if (dn > 1e-9) distance = Math.min(distance, (plane.offset - (plane.normalX * ox + plane.normalY * oy)) / dn);
  }
  return distance;
}

/** A lens: its boundary sampled radially from the centre makes its rim. */
function lens(discs: readonly IDisc[], planes: readonly IPlane[], radius: number): IGlassGeometry {
  const outline = new Float32Array(OUTLINE_SAMPLES * 2);
  for (let index = 0; index < OUTLINE_SAMPLES; index++) {
    const angle = (index / OUTLINE_SAMPLES) * TAU;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const distance = exitDistance(discs, planes, 0, 0, ux, uy);
    outline[index * 2] = ux * distance;
    outline[index * 2 + 1] = uy * distance;
  }
  return { discs, planes, cornerCount: 0, radius, outline };
}

/** A convex polygon from its corners as x, y pairs in counter-clockwise order. */
function polygon(corners: readonly number[]): IGlassGeometry {
  const cornerCount = corners.length / 2;
  const planes: IPlane[] = [];
  let radius = 0;
  for (let index = 0; index < cornerCount; index++) {
    const next = (index + 1) % cornerCount;
    const x = corners[index * 2] ?? 0;
    const y = corners[index * 2 + 1] ?? 0;
    const ex = (corners[next * 2] ?? 0) - x;
    const ey = (corners[next * 2 + 1] ?? 0) - y;
    const length = Math.hypot(ex, ey);
    const normalX = ey / length;
    const normalY = -ex / length;
    planes.push({ normalX, normalY, offset: normalX * x + normalY * y });
    radius = Math.max(radius, Math.hypot(x, y));
  }
  return { discs: [], planes, cornerCount, radius, outline: new Float32Array(corners) };
}

/** A regular polygon with `sides` corners on a circle of `radius`, the first at angle `start`. */
export function regular(sides: number, radius: number, start = 0): IGlassGeometry {
  return polygon(
    Array.from({ length: sides }, (_, index) => {
      const angle = start + (index * TAU) / sides;
      return [radius * Math.cos(angle), radius * Math.sin(angle)];
    }).flat(),
  );
}

/** A rhombus `radius` long and `radius * squash` wide. */
export function rhombus(radius: number, squash: number): IGlassGeometry {
  return polygon([radius, 0, 0, radius * squash, -radius, 0, 0, -radius * squash]);
}

/** A right-angled prism with legs of `leg`, centred on its centroid. */
export function rightPrism(leg: number): IGlassGeometry {
  const third = leg / 3;
  return polygon([-third, -third, 2 * third, -third, -third, 2 * third]);
}

/** A rectangular block of glass. */
export function slab(width: number, height: number): IGlassGeometry {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  return polygon([-halfWidth, -halfHeight, halfWidth, -halfHeight, halfWidth, halfHeight, -halfWidth, halfHeight]);
}

/** A lens bounded by two spherical surfaces of radius `curvature`, `thickness` thick at its centre. */
export function biconvex(curvature: number, thickness: number): IGlassGeometry {
  const offset = curvature - thickness / 2;
  const aperture = Math.sqrt(curvature * curvature - offset * offset);
  return lens(
    [
      { centerX: offset, centerY: 0, radius: curvature },
      { centerX: -offset, centerY: 0, radius: curvature },
    ],
    [],
    Math.max(thickness / 2, aperture),
  );
}

/** A lens with one spherical and one flat surface. */
export function planoConvex(curvature: number, thickness: number): IGlassGeometry {
  const aperture = Math.sqrt(curvature * curvature - (curvature - thickness) * (curvature - thickness));
  return lens(
    [{ centerX: thickness / 2 - curvature, centerY: 0, radius: curvature }],
    [{ normalX: -1, normalY: 0, offset: thickness / 2 }],
    Math.hypot(thickness / 2, aperture),
  );
}

/** A glass sphere. */
export function ball(radius: number): IGlassGeometry {
  return lens([{ centerX: 0, centerY: 0, radius }], [], radius);
}
