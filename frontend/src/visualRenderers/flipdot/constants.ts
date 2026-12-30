import dedent from "@alexgorbatchev/dedent-string";
import type { Direction, Finish, Rgb } from "./types";

/** Discs per module across and down; the wall is a grid of modules with a seam between them. */
export const MODULE_W = 14;
export const MODULE_H = 7;
/** Width of the seam between modules, in disc pitches. */
export const SEAM = 0.34;
/** Disc radius and thickness, in disc pitches. */
export const DISC_R = 0.44;
export const DISC_T = 0.05;
/** Axle to backboard, in disc pitches. */
export const DEPTH = 0.52;

/** Seconds from a flip's start until the disc has settled, at normal motion. */
export const SETTLE = 0.5;

/** Vertical field of view, in degrees. */
export const FOV = 34;
/** The wall's resting tilt and how far it drifts from it, in radians. */
export const TILT_X = -0.1;
export const TILT_Y = -0.3;
export const DRIFT_X = 0.022;
export const DRIFT_Y = 0.032;

/** Palette slots: the finishes of a disc's lit face. */
export const GOLD = 1;
export const BRASS = 2;
export const VERMILION = 3;
export const NICKEL = 4;
export const TEAL = 5;
export const COPPER = 6;
export const CHAMPAGNE = 7;
export const PLATINUM = 8;
export const STEEL = 9;
export const SUNGOLD = 10;

/** Base colour of each slot: linear RGB, and the reflectance at normal incidence for metals. */
export const PALETTE_BASE: readonly Rgb[] = [
  [0.3, 0.3, 0.3],
  [1.0, 0.6, 0.17],
  [0.55, 0.4, 0.18],
  [0.86, 0.05, 0.018],
  [0.56, 0.57, 0.6],
  [0.1, 0.6, 0.56],
  [0.96, 0.5, 0.32],
  [0.98, 0.87, 0.66],
  [1.0, 0.97, 0.92],
  [0.36, 0.38, 0.41],
  [1.0, 0.72, 0.26],
];

/** Finish of each slot: metalness, roughness along and across the brushing, and glow. */
export const PALETTE_FINISH: readonly Finish[] = [
  [1, 0.2, 0.4, 0],
  [1, 0.05, 0.3, 0],
  [1, 0.14, 0.46, 0],
  [0, 0.16, 0.16, 0.6],
  [1, 0.07, 0.32, 0],
  [1, 0.07, 0.34, 0.02],
  [1, 0.07, 0.36, 0],
  [1, 0.05, 0.28, 0.04],
  [1, 0.05, 0.22, 0.5],
  [1, 0.16, 0.42, 0],
  [1, 0.05, 0.26, 0.1],
];

/** Discs per glyph across and down in the lettering font, and the gap after each glyph and line. */
export const GLYPH_W = 3;
export const GLYPH_H = 5;
export const GLYPH_GAP = 1;

/**
 * A 3x5 dot-matrix font, the smallest that still spells legibly on a flip-dot sign: each glyph is its five rows, top
 * to bottom, of three discs, "#" lit. Letters have one case, as on most signs; anything missing draws as a space.
 */
export const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  a: [".#.", "#.#", "###", "#.#", "#.#"],
  b: ["##.", "#.#", "##.", "#.#", "##."],
  c: [".##", "#..", "#..", "#..", ".##"],
  d: ["##.", "#.#", "#.#", "#.#", "##."],
  e: ["###", "#..", "##.", "#..", "###"],
  f: ["###", "#..", "##.", "#..", "#.."],
  g: [".##", "#..", "#.#", "#.#", ".##"],
  h: ["#.#", "#.#", "###", "#.#", "#.#"],
  i: ["###", ".#.", ".#.", ".#.", "###"],
  j: ["..#", "..#", "..#", "#.#", ".#."],
  k: ["#.#", "#.#", "##.", "#.#", "#.#"],
  l: ["#..", "#..", "#..", "#..", "###"],
  m: ["#.#", "###", "###", "#.#", "#.#"],
  n: ["##.", "#.#", "#.#", "#.#", "#.#"],
  o: [".#.", "#.#", "#.#", "#.#", ".#."],
  p: ["##.", "#.#", "##.", "#..", "#.."],
  q: [".#.", "#.#", "#.#", "##.", ".##"],
  r: ["##.", "#.#", "##.", "#.#", "#.#"],
  s: [".##", "#..", ".#.", "..#", "##."],
  t: ["###", ".#.", ".#.", ".#.", ".#."],
  u: ["#.#", "#.#", "#.#", "#.#", "###"],
  v: ["#.#", "#.#", "#.#", "#.#", ".#."],
  w: ["#.#", "#.#", "###", "###", "#.#"],
  x: ["#.#", "#.#", ".#.", "#.#", "#.#"],
  y: ["#.#", "#.#", ".#.", ".#.", ".#."],
  z: ["###", "..#", ".#.", "#..", "###"],
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": [".#.", "##.", ".#.", ".#.", "###"],
  "2": ["##.", "..#", ".#.", "#..", "###"],
  "3": ["##.", "..#", ".#.", "..#", "##."],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "##.", "..#", "##."],
  "6": [".##", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", ".#.", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "##."],
  "-": ["...", "...", "###", "...", "..."],
  _: ["...", "...", "...", "...", "###"],
  ".": ["...", "...", "...", "...", ".#."],
  "/": ["..#", "..#", ".#.", "#..", "#.."],
};

/** The eight compass directions, as column and row steps. */
export const DIRECTIONS: readonly Direction[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

/** Joins shader fragments, each dedented, into one source. */
function shader(...parts: string[]): string {
  return parts.map((part) => dedent(part)).join("\n");
}

/** Grid layout and hashing every pass shares. */
const COMMON = `
  precision highp sampler2D;
  #define PI 3.14159265
  #define MW ${MODULE_W.toFixed(1)}
  #define MH ${MODULE_H.toFixed(1)}
  #define SEAM ${SEAM.toFixed(3)}
  #define DISC_R ${DISC_R.toFixed(3)}
  #define DEPTH ${DEPTH.toFixed(3)}
  uniform vec2 uOff;
  uniform int uCols;
  uniform int uRows;
  uint hu(uint x) {
    x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u;
    return x;
  }
  float h01(int id, uint salt) {
    return float(hu(uint(id) * 0x9E3779B9u + salt * 0x85ebca6bu) >> 8u) / 16777216.0;
  }
  vec2 cellCentre(int col, int row) {
    float c = float(col);
    float r = float(row);
    return vec2(c + floor(c / MW) * SEAM - uOff.x, uOff.y - (r + floor(r / MH) * SEAM));
  }
`;

/** The studio lighting: a softbox key, a cool fill, a coded environment and anisotropic brushed-metal highlights. */
const LIGHT = `
  uniform vec3 uKeyDir;
  uniform vec3 uBoxDir;
  uniform vec3 uKeyColor;
  uniform vec3 uFillDir;
  uniform vec3 uFillColor;
  uniform vec2 uResolution;
  uniform vec2 uFocus;
  uniform float uSpan;
  float sat(float x) { return clamp(x, 0.0, 1.0); }
  float rise(float a, float b, float x) { return smoothstep(a, b, x); }
  float fall(float a, float b, float x) { return 1.0 - smoothstep(a, b, x); }
  vec3 envRadiance(vec3 R, float rough) {
    float s = 0.03 + rough * 0.8;
    float norm = pow(0.25 / (0.25 + s), 1.5);
    vec3 c = vec3(0.012, 0.013, 0.017);
    c += vec3(0.16, 0.15, 0.14) * rise(-0.1, 0.95, R.z);
    vec3 box = uBoxDir;
    float d = dot(R, box);
    c += vec3(2.1, 2.0, 1.75) * rise(cos(0.42 + s), cos(max(0.42 - s, 0.0)), d) * norm;
    float strip = rise(0.6 - s, 0.64, R.y) * fall(0.8, 0.84 + s, R.y) * rise(-0.1, 0.3, R.z) * fall(0.6, 0.9 + s, abs(R.x + 0.15));
    c += vec3(1.5, 1.55, 1.7) * strip * norm;
    float side = rise(0.62 - s, 0.68, R.x) * fall(0.25, 0.3 + s, abs(R.y + 0.05)) * rise(0.0, 0.3, R.z);
    c += vec3(0.5, 0.62, 0.9) * side * norm;
    c += vec3(0.05, 0.034, 0.02) * rise(0.0, 0.7, -R.y);
    return c;
  }
  float keyFalloff(vec2 wall) {
    vec2 d = (wall - uFocus) / uSpan;
    return 0.3 + 1.1 * exp(-dot(d, d));
  }
  float vignette() {
    vec2 uv = gl_FragCoord.xy / uResolution - 0.5;
    uv.x *= uResolution.x / uResolution.y;
    return mix(0.5, 1.0, fall(0.35, 1.05, length(uv)));
  }
  float D_aniso(float NoH, float ToH, float BoH, float at, float ab) {
    float a2 = at * ab;
    vec3 d = vec3(ab * ToH, at * BoH, a2 * NoH);
    float d2 = dot(d, d);
    float b2 = a2 / d2;
    return a2 * b2 * b2 / PI;
  }
  vec3 shade(vec3 N, vec3 V, vec3 T, vec3 base, float metal, float f0, float at, float ab, float shadow, float ao, vec2 wall) {
    vec3 L = uKeyDir;
    vec3 H = normalize(L + V);
    vec3 B = normalize(cross(N, T));
    T = cross(B, N);
    float NoL = sat(dot(N, L));
    float NoV = max(dot(N, V), 1e-3);
    float NoH = sat(dot(N, H));
    float LoH = sat(dot(L, H));
    vec3 F0 = mix(vec3(f0), base, metal);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - LoH, 5.0);
    float D = D_aniso(NoH, dot(T, H), dot(B, H), at, ab);
    float Vis = 0.25 / max(LoH * LoH, 0.15);
    float key = NoL * shadow * keyFalloff(wall);
    vec3 spec = min(D * Vis, 60.0) * F * key * uKeyColor;
    vec3 diff = base * (1.0 - metal) * key * uKeyColor / PI;
    diff += base * metal * 0.16 * key * uKeyColor;
    float NoF = sat(dot(N, uFillDir));
    diff += base * (1.0 - metal) * NoF * uFillColor + base * metal * 0.3 * NoF * uFillColor;
    float rough = sqrt(at * ab);
    vec3 R = reflect(-V, N);
    vec3 Fenv = F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(1.0 - NoV, 5.0);
    vec3 env = envRadiance(R, rough) * Fenv * ao;
    vec3 amb = base * (1.0 - metal) * 0.05 * ao * (0.6 + 0.4 * N.z);
    return spec + diff + env + amb;
  }
`;

const POSE_VERTEX = shader(`
  void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`);

/**
 * One texel per disc: decodes the disc's packed flip command into its current angle and face colour. A flip
 * accelerates over its first part, slams into the stop and rings out as a damped oscillation; a neighbour's slam
 * makes the disc shiver for a moment.
 */
const POSE_FRAGMENT = shader(
  COMMON,
  `
    uniform sampler2D uState;
    uniform float uTime;
    uniform float uSwing;
    float flipCurve(float x, float T, float zeta, float wd) {
      if (x <= 0.0) return 0.0;
      if (x < T) { float s = x / T; return s * s; }
      float u = x - T;
      float sigma = zeta * wd / sqrt(1.0 - zeta * zeta);
      return 1.0 + (2.0 / (T * wd)) * exp(-sigma * u) * sin(wd * u);
    }
    void main() {
      ivec2 p = ivec2(gl_FragCoord.xy);
      vec4 s = texelFetch(uState, p, 0);
      int id = p.y * uCols + p.x;
      float T = (0.12 + 0.07 * h01(id, 1u)) * uSwing;
      float zeta = 0.38 + 0.16 * h01(id, 2u);
      float wd = (58.0 + 24.0 * h01(id, 3u)) / uSwing;
      int b = int(s.z + 0.5);
      int a0 = b % 2;
      int dOn = (b / 2) % 5 - 2;
      int dTrain = (b / 10) % 2;
      int dOff = (b / 20) % 2;
      int n = (b / 40) % 4 + 1;
      float P = float((b / 160) % 64) * 0.05;
      float H = float((b / 10240) % 64) * 0.05;
      float ang = float(a0);
      for (int k = 0; k < 4; k++) {
        if (k >= n) break;
        float t0 = s.x + float(k) * P;
        ang += float(dOn) * flipCurve(uTime - t0, T, zeta, wd);
        if (dTrain == 1) ang -= flipCurve(uTime - t0 - H, T, zeta, wd);
      }
      if (dOff == 1) ang -= flipCurve(uTime - s.y, T, zeta, wd);
      int c = int(s.w + 0.5);
      float colour = float(uTime >= s.x + 0.72 * T ? c / 16 : c % 16);
      float shiver = 0.0;
      for (int k = 0; k < 4; k++) {
        ivec2 q = p + (k == 0 ? ivec2(1, 0) : k == 1 ? ivec2(-1, 0) : k == 2 ? ivec2(0, 1) : ivec2(0, -1));
        if (q.x < 0 || q.y < 0 || q.x >= uCols || q.y >= uRows) continue;
        vec4 ns = texelFetch(uState, q, 0);
        float d1 = uTime - ns.x - 0.15 * uSwing;
        float d2 = uTime - ns.y - 0.15 * uSwing;
        if (d1 > 0.0 && d1 < 0.7) shiver += exp(-d1 * 9.0) * sin(d1 * 52.0 / uSwing);
        if (d2 > 0.0 && d2 < 0.7) shiver += exp(-d2 * 9.0) * sin(d2 * 52.0 / uSwing);
      }
      gl_FragColor = vec4(mod(ang * PI + shiver * (0.03 + 0.03 * h01(id, 4u)), 2.0 * PI), colour, 0.0, 1.0);
    }
  `,
);

/** Places and turns each disc instance by its pose, with a little per-disc wobble in angle and yaw. */
const DISC_VERTEX = shader(
  COMMON,
  `
    uniform sampler2D uPose;
    attribute float aFace;
    varying vec3 vWorld;
    varying vec3 vN;
    varying vec3 vT;
    varying vec2 vWall;
    flat varying float vFace;
    flat varying float vColour;
    flat varying float vSeed;
    vec3 rotX(vec3 v, float c, float s) { return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
    vec3 rotY(vec3 v, float c, float s) { return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
    void main() {
      int id = gl_InstanceID;
      int col = id % uCols;
      int row = id / uCols;
      vec4 pose = texelFetch(uPose, ivec2(col, row), 0);
      float a = pose.x + (h01(id, 11u) - 0.5) * 0.15;
      float ca = cos(a), sa = sin(a);
      float yj = (h01(id, 12u) - 0.5) * 0.08;
      float cy = cos(yj), sy = sin(yj);
      vec3 p = rotY(rotX(position, ca, sa), cy, sy);
      vec3 n = rotY(rotX(normal, ca, sa), cy, sy);
      vec3 t = rotY(rotX(vec3(-position.y, position.x, 0.0), ca, sa), cy, sy);
      vec2 cc = cellCentre(col, row);
      vec4 world = modelMatrix * vec4(cc + p.xy, p.z, 1.0);
      vWorld = world.xyz;
      vN = mat3(modelMatrix) * n;
      vT = mat3(modelMatrix) * t;
      vWall = cc;
      vFace = aFace;
      vColour = pose.y;
      vSeed = h01(id, 13u);
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
);

/** The matte black resting face, the lit face in its palette finish, and the bare metal rim. */
const DISC_FRAGMENT = shader(
  COMMON,
  LIGHT,
  `
    uniform vec3 uPalette[11];
    uniform vec4 uFinish[11];
    varying vec3 vWorld;
    varying vec3 vN;
    varying vec3 vT;
    varying vec2 vWall;
    flat varying float vFace;
    flat varying float vColour;
    flat varying float vSeed;
    void main() {
      vec3 N = normalize(vN);
      vec3 V = normalize(cameraPosition - vWorld);
      vec3 T = vT - N * dot(vT, N);
      float tl = length(T);
      T = tl > 1e-5 ? T / tl : normalize(cross(N, vec3(0.0, 1.0, 0.0)) + vec3(1e-4));
      vec3 c;
      if (vFace < 0.5) {
        vec3 base = vec3(0.007, 0.007, 0.008) * (0.75 + 0.5 * vSeed);
        c = shade(N, V, T, base, 0.0, 0.011, 0.32, 0.32, 1.0, 1.0, vWall);
      } else if (vFace < 1.5) {
        int ci = int(vColour + 0.5);
        vec3 base = uPalette[ci];
        vec4 fin = uFinish[ci];
        c = shade(N, V, T, base, fin.x, 0.05, fin.y, fin.z, 1.0, 1.0, vWall);
        c += base * fin.w;
      } else {
        c = shade(N, V, T, vec3(0.42, 0.42, 0.44), 1.0, 0.04, 0.12, 0.3, 1.0, 0.8, vWall);
      }
      gl_FragColor = vec4(c * vignette(), 1.0);
    }
  `,
);

/** Axle stubs and bearing posts; only each module's first column keeps its left post. */
const AXLE_VERTEX = shader(
  COMMON,
  `
    attribute float aSide;
    varying vec3 vWorld;
    varying vec3 vN;
    varying vec2 vWall;
    varying float vDepth;
    void main() {
      int id = gl_InstanceID;
      int col = id % uCols;
      int row = id / uCols;
      vec3 p = position;
      if (aSide < -0.5 && (col % int(MW)) != 0) p = vec3(0.0);
      vec2 cc = cellCentre(col, row);
      vec4 world = modelMatrix * vec4(cc + p.xy, p.z, 1.0);
      vWorld = world.xyz;
      vN = mat3(modelMatrix) * normal;
      vWall = cc;
      vDepth = (p.z + DEPTH) / DEPTH;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
);

const AXLE_FRAGMENT = shader(
  COMMON,
  LIGHT,
  `
    varying vec3 vWorld;
    varying vec3 vN;
    varying vec2 vWall;
    varying float vDepth;
    void main() {
      vec3 N = normalize(vN);
      vec3 V = normalize(cameraPosition - vWorld);
      vec3 T = normalize(cross(N, vec3(0.0, 0.0, 1.0)) + vec3(1e-4));
      float ao = mix(0.25, 1.0, sat(vDepth));
      vec3 c = shade(N, V, T, vec3(0.13, 0.13, 0.14), 1.0, 0.04, 0.35, 0.5, ao, ao, vWall);
      gl_FragColor = vec4(c * vignette(), 1.0);
    }
  `,
);

const BOARD_VERTEX = shader(`
  varying vec3 vLocal;
  varying vec3 vWorld;
  void main() {
    vLocal = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`);

/**
 * The backboard: grained matte paint with shallow cell pockets and module seams, shadowed by the discs and axles in
 * front of it. Each pixel finds its cell and traces the key light to the nine discs around it.
 */
const BOARD_FRAGMENT = shader(
  COMMON,
  LIGHT,
  `
    uniform sampler2D uPose;
    uniform vec3 uLightLocal;
    uniform mat3 uWallBasis;
    varying vec3 vLocal;
    varying vec3 vWorld;
    void locate(vec2 q, out ivec2 cr, out vec2 f, out vec2 seam) {
      float X = q.x + uOff.x + 0.5;
      float mx = floor(X / (MW + SEAM));
      float wx = X - mx * (MW + SEAM);
      float Y = uOff.y - q.y + 0.5;
      float my = floor(Y / (MH + SEAM));
      float wy = Y - my * (MH + SEAM);
      seam = vec2(wx >= MW ? (wx - MW) / SEAM : -1.0, wy >= MH ? (wy - MH) / SEAM : -1.0);
      float cx = min(floor(wx), MW - 1.0);
      float cy = min(floor(wy), MH - 1.0);
      cr = ivec2(int(mx * MW + cx), int(my * MH + cy));
      f = vec2(wx - cx - 0.5, wy - cy - 0.5);
    }
    float grain(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = float(hu(uint(int(i.x) + 4096) * 7919u + uint(int(i.y) + 4096) * 104729u) >> 8u) / 16777216.0;
      float b = float(hu(uint(int(i.x) + 4097) * 7919u + uint(int(i.y) + 4096) * 104729u) >> 8u) / 16777216.0;
      float c = float(hu(uint(int(i.x) + 4096) * 7919u + uint(int(i.y) + 4097) * 104729u) >> 8u) / 16777216.0;
      float d = float(hu(uint(int(i.x) + 4097) * 7919u + uint(int(i.y) + 4097) * 104729u) >> 8u) / 16777216.0;
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    float discShadow(vec3 q, vec3 L) {
      vec2 o = L.xy * (DEPTH / L.z);
      ivec2 cr; vec2 f; vec2 sm;
      locate(q.xy + o, cr, f, sm);
      float sh = 0.0;
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          ivec2 c = cr + ivec2(i, j);
          if (c.x < 0 || c.y < 0 || c.x >= uCols || c.y >= uRows) continue;
          float th = texelFetch(uPose, c, 0).x;
          vec3 C = vec3(cellCentre(c.x, c.y), 0.0);
          vec3 n = vec3(0.0, -sin(th), cos(th));
          float den = dot(L, n);
          if (abs(den) < 1e-3) continue;
          float s = dot(C - q, n) / den;
          if (s <= 0.0) continue;
          vec3 d = q + s * L - C;
          float r = length(vec2(d.x, dot(d, vec3(0.0, cos(th), sin(th)))));
          float pen = 0.025 + 0.05 * s;
          sh = max(sh, 1.0 - smoothstep(DISC_R - pen, DISC_R + pen, r));
          vec3 a = q + (DEPTH / L.z) * L - C;
          sh = max(sh, 0.8 * fall(0.02, 0.05, abs(a.y)) * fall(0.48, 0.52, abs(a.x)));
        }
      }
      return sh;
    }
    void main() {
      vec3 q = vLocal;
      ivec2 cr; vec2 f; vec2 seam;
      locate(q.xy, cr, f, seam);
      vec3 n = vec3(0.0, 0.0, 1.0);
      float albedo = 0.03 * (0.7 + 0.6 * grain(q.xy * 9.0));
      float ao = 1.0;
      bool inSeam = seam.x >= 0.0 || seam.y >= 0.0;
      if (inSeam) {
        albedo *= 0.55;
        if (seam.x >= 0.0) n.x += seam.x < 0.5 ? 0.55 : -0.55;
        if (seam.y >= 0.0) n.y += seam.y < 0.5 ? -0.55 : 0.55;
        float centre = max(seam.x >= 0.0 ? fall(0.25, 0.5, abs(seam.x - 0.5)) : 0.0, seam.y >= 0.0 ? fall(0.25, 0.5, abs(seam.y - 0.5)) : 0.0);
        ao = mix(1.0, 0.35, centre);
      } else {
        vec2 e = abs(f);
        float web = rise(0.43, 0.5, max(e.x, e.y));
        if (e.x > e.y) n.x -= sign(f.x) * web * 0.45; else n.y += sign(f.y) * web * 0.45;
        albedo *= 1.0 + web * 0.8;
        ao = mix(0.55, 1.0, rise(0.12, 0.46, length(f)));
      }
      n = normalize(n);
      float shadow = 1.0 - 0.94 * discShadow(q, uLightLocal);
      vec3 N = normalize(uWallBasis * n);
      vec3 V = normalize(cameraPosition - vWorld);
      vec3 T = normalize(uWallBasis * vec3(1.0, 0.0, 0.0));
      vec3 c = shade(N, V, T, vec3(albedo), 0.0, 0.03, 0.5, 0.6, shadow, ao * mix(0.6, 1.0, shadow), q.xy);
      gl_FragColor = vec4(c * vignette(), 1.0);
    }
  `,
);

const FOCUS_VERTEX = shader(`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`);

/** Shallow focus: the receding left side of the wall goes soft, the near right edge slightly. */
const FOCUS_FRAGMENT = shader(`
  uniform sampler2D tDiffuse;
  uniform vec2 uTexel;
  uniform float uScale;
  varying vec2 vUv;
  void main() {
    vec4 base = texture2D(tDiffuse, vUv);
    float far = 1.0 - smoothstep(0.0, 0.5, vUv.x);
    float near = smoothstep(0.82, 1.0, vUv.x);
    float radius = (far * far * 3.0 + near * 1.2) * uScale;
    if (radius < 0.3) {
      gl_FragColor = base;
      return;
    }
    vec3 sum = base.rgb;
    for (int k = 0; k < 16; k++) {
      float angle = float(k) * 2.39996;
      float reach = sqrt((float(k) + 0.5) / 16.0) * radius;
      sum += texture2D(tDiffuse, vUv + vec2(cos(angle), sin(angle)) * reach * uTexel).rgb;
    }
    gl_FragColor = vec4(sum / 17.0, base.a);
  }
`);

/** GLSL sources of the wall's materials and passes, in three.js `ShaderMaterial` dialect. */
export const FLIPDOT_SHADERS = {
  poseVertex: POSE_VERTEX,
  poseFragment: POSE_FRAGMENT,
  discVertex: DISC_VERTEX,
  discFragment: DISC_FRAGMENT,
  axleVertex: AXLE_VERTEX,
  axleFragment: AXLE_FRAGMENT,
  boardVertex: BOARD_VERTEX,
  boardFragment: BOARD_FRAGMENT,
  focusVertex: FOCUS_VERTEX,
  focusFragment: FOCUS_FRAGMENT,
};
