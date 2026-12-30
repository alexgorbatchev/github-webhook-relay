import * as THREE from "three";
import { CRYSTAL_SHADERS } from "./shaders";

/** What the room is built from; all of it is freed once the environment is prefiltered. */
type RoomPart = THREE.BufferGeometry | THREE.Material;

/**
 * Tall strip lights with dark gaps between them, so vertical faces flash as the camera orbits: azimuth in degrees,
 * intensity, colour and width.
 */
const STRIPS = [
  [0, 4.5, 0xffffff, 1.1],
  [38, 3.0, 0xffe7c4, 0.8],
  [95, 5.0, 0xffffff, 1.3],
  [148, 3.2, 0xdcecff, 0.9],
  [196, 4.6, 0xffffff, 1.0],
  [250, 3.0, 0xffe2bd, 1.4],
  [305, 4.2, 0xe4f0ff, 0.9],
] as const;

/**
 * Bounce cards below the horizon, because from the raised camera vertical faces reflect downward directions:
 * azimuth in degrees, intensity and colour.
 */
const CARDS = [
  [15, 2.2, 0xffffff],
  [80, 1.6, 0xffe9cc],
  [140, 2.4, 0xe0eeff],
  [205, 1.8, 0xffffff],
  [265, 2.6, 0xfff0e0],
  [330, 1.7, 0xdfeaff],
] as const;

/**
 * A photographic studio built in code and prefiltered for image-based lighting: a near-black room with hard-edged
 * softboxes and strip lights, so mirror faces read as dark until they swing past a light and flash.
 */
export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new THREE.Scene();
  const disposables: RoomPart[] = [];
  const roomGeometry = new THREE.SphereGeometry(10, 48, 24);
  const roomMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: CRYSTAL_SHADERS.directionVertex,
    fragmentShader: CRYSTAL_SHADERS.roomFragment,
  });
  room.add(new THREE.Mesh(roomGeometry, roomMaterial));
  disposables.push(roomGeometry, roomMaterial);

  function panel(
    width: number,
    height: number,
    color: number,
    intensity: number,
    azimuth: number,
    elevation: number,
  ): void {
    const distance = 8.5;
    const geometry = new THREE.PlaneGeometry(width, height);
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    const a = THREE.MathUtils.degToRad(azimuth);
    const e = THREE.MathUtils.degToRad(elevation);
    mesh.position.set(
      Math.cos(a) * Math.cos(e) * distance,
      Math.sin(e) * distance,
      Math.sin(a) * Math.cos(e) * distance,
    );
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
    disposables.push(geometry, material);
  }

  // Overhead key and fill softboxes.
  panel(5.5, 3.2, 0xfff4e6, 4.2, 30, 62);
  panel(3.5, 2.2, 0xe8f2ff, 3.2, 210, 55);
  for (const [azimuth, intensity, color, width] of STRIPS) panel(width, 5.5, color, intensity, azimuth, 14);
  // Low horizontal bars that top faces catch at the camera's grazing angle.
  panel(7, 0.5, 0xffffff, 3.5, 70, 5);
  panel(6, 0.5, 0xfff0dc, 3.0, 225, 4);
  panel(5, 0.4, 0xffffff, 2.6, 330, 6);
  for (const [azimuth, intensity, color] of CARDS) panel(2.4, 1.6, color, intensity, azimuth, -22);
  try {
    return pmrem.fromScene(room, 0.012);
  } finally {
    pmrem.dispose();
    for (const item of disposables) item.dispose();
  }
}
