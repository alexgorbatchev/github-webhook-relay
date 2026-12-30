import dedent from "@alexgorbatchev/dedent-string";
import type { Band, IGlass, IKind, ILamp, KindName } from "./types";

export const TAU = Math.PI * 2;

/** Rows of the source texture: the ambient sheet, two lamps and the event lasers. */
export const MAX_SOURCES = 64;
/** Event lasers lit at once; the sheet and the two lamps take the first rows. */
export const MAX_EVENT_SOURCES = MAX_SOURCES - 3;
/** Pieces of glass the tracer intersects. */
export const MAX_SHAPES = 16;
/** Temporary prisms (stars, merges, releases) on the table at once. */
export const MAX_TEMPORARY = 6;
/** The ray budget is fixed, RAY_WIDTH by RAY_HEIGHT rays a frame: trace and splat cost do not grow with traffic. */
export const RAY_WIDTH = 256;
export const RAY_HEIGHT = 64;
export const BOUNCES = 8;
export const SPECTRUM_SAMPLES = 256;
/** The spectrum texture's range in nanometres. */
export const SPECTRUM_LOW = 380;
export const SPECTRUM_HIGH = 720;
/** Samples of a lens's rim. */
export const OUTLINE_SAMPLES = 56;
/** Floats of the glass mask's vertex buffer: a triangle fan per shape, then the rims as line segments. */
export const MASK_FILL_FLOATS = MAX_SHAPES * OUTLINE_SAMPLES * 3 * 3;
export const MASK_FLOATS = MASK_FILL_FLOATS + MAX_SHAPES * OUTLINE_SAMPLES * 2 * 3;
/** Routine CI events kept waiting at most; older ones are dropped. */
export const ROUTINE_BACKLOG = 64;
/** Other events kept waiting at most; past it only releases and failures get in, by evicting another event. */
export const PRIORITY_CAPACITY = 512;
/** Soft ceiling for the total power of the event lasers. */
export const POWER_CEILING = 34;
/** Share of the ambient rays the sheet takes. */
export const SHEET_SHARE = 0.36;
/** The longest side of the light buffers, in pixels; larger canvases trace at a reduced resolution. */
export const MAX_LIGHT_SIDE = 1400;
/** Highest device pixel ratio the canvas renders at. */
export const MAX_PIXEL_RATIO = 1.5;

const pulse = (
  band: Band,
  halfWidth: number,
  power: number,
  divergence: number,
  attack: number,
  decay: number,
  priority: number,
): IKind => ({
  band,
  secondBand: null,
  mix: 0,
  halfWidth,
  power,
  divergence,
  envelope: "pulse",
  attack,
  decay,
  priority,
  spawn: null,
});

/** How each class of event lights the table. */
export const KINDS: Readonly<Record<KindName, IKind>> = {
  tick: pulse([484, 512], 1.1, 0.45, 0.0015, 0.03, 0.14, 0),
  ci: pulse([490, 545], 1.6, 1.15, 0.0015, 0.04, 0.3, 0),
  suite: pulse([505, 552], 2.0, 1.6, 0.0015, 0.05, 0.42, 0),
  cancel: pulse([420, 690], 1.3, 0.6, 0.002, 0.05, 0.25, 0),
  fail: { ...pulse([588, 680], 3.2, 9.5, 0.006, 0, 0, 3), envelope: "strobe" },
  push: pulse([400, 700], 2.4, 4.2, 0.0015, 0.07, 0.55, 1),
  pr: pulse([428, 470], 2.2, 3.6, 0.0015, 0.07, 0.5, 1),
  review: pulse([448, 488], 2.0, 3.0, 0.0015, 0.07, 0.45, 1),
  talk: { ...pulse([404, 440], 2.0, 3.0, 0.002, 0.08, 0.5, 1), secondBand: [612, 662], mix: 0.5 },
  branch: pulse([410, 690], 1.4, 1.4, 0.002, 0.05, 0.35, 1),
  fork: pulse([400, 700], 1.8, 2.6, 0.02, 0.06, 0.45, 1),
  star: { ...pulse([400, 700], 3, 7, 0.0015, 0.45, 1.2, 2), spawn: "star" },
  merge: { ...pulse([400, 700], 3.2, 7.5, 0.0015, 0.45, 1.2, 2), spawn: "merge" },
  release: { ...pulse([400, 700], 7, 34, 0.0008, 0, 0, 4), envelope: "release", spawn: "release" },
};

/** Routine CI: the texture of the table, queued apart from everything else and dropped first. */
export const ROUTINE_KINDS: ReadonlySet<KindName> = new Set(["tick", "ci", "suite", "cancel"]);

/*
 * Glasses as Cauchy coefficients. Prism dispersion is exaggerated on purpose, with a low base index so violet still
 * clears total internal reflection.
 */
export const FLINT: IGlass = { base: 1.44, dispersion: 0.05 };
export const CROWN: IGlass = { base: 1.5, dispersion: 0.009 };
export const DENSE: IGlass = { base: 1.46, dispersion: 0.042 };
export const CRYSTAL: IGlass = { base: 1.42, dispersion: 0.06 };
export const SHARD: IGlass = { base: 1.45, dispersion: 0.055 };

/** Ambient white lamps, each tracking one of the permanent prisms (by index) so a dispersion fan is always lit. */
export const LAMPS: readonly ILamp[] = [
  { target: 0, start: 0, period: 260, wobble: 0.45, wanderX: 47, wanderY: 61, halfWidth: 8, peak: 0.4, share: 0.4 },
  {
    target: 5,
    start: 0.55,
    period: -330,
    wobble: 0.45,
    wanderX: 37,
    wanderY: 53,
    halfWidth: 5,
    peak: 0.32,
    share: 0.24,
  },
];

/** The ambient sheet's warm-white band, and the lamps' and the release sweep's full white. */
export const SHEET_BAND: Band = [420, 700];
export const WHITE_BAND: Band = [400, 700];

const HEADER = dedent(`
  #version 300 es
  precision highp float;
  precision highp int;
  precision highp sampler2D;
`);

/** A GLSL ES 3.00 source: `#version` must be its very first line. */
function glsl(...parts: string[]): string {
  return [HEADER, ...parts.map((part) => dedent(part))].join("\n");
}

const FULLSCREEN_VERTEX = glsl(`
  out vec2 vUv;
  void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
    vUv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }
`);

/** PCG hash and a uniform random number from a running seed. */
const RANDOM = dedent(`
  uint pcg(uint v) {
    uint s = v * 747796405u + 2891336453u;
    uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
    return (w >> 22u) ^ w;
  }
  float rnd(inout uint s) {
    s = pcg(s);
    return float(s >> 8u) * (1.0 / 16777216.0);
  }
`);

/*
 * Emits one ray per texel. Rays are partitioned among sources by a stratified CDF, so every ray carries a
 * source-specific energy and ray counts per source are deterministic.
 */
const EMIT = glsl(
  `
    uniform sampler2D uSrc;
    uniform int uSrcCount;
    uniform int uRayW;
    uniform float uRayCount;
    uniform vec2 uOffset;
    uniform uint uFrame;
    layout(location = 0) out vec4 oPos;
    layout(location = 1) out vec4 oAux;
  `,
  RANDOM,
  `
    void main() {
      ivec2 c = ivec2(gl_FragCoord.xy);
      int i = c.y * uRayW + c.x;
      if (uSrcCount == 0) { oPos = vec4(0.0); oAux = vec4(0.0); return; }
      float u = fract((float(i) + 0.5) / uRayCount + uOffset.x);
      int lo = 0;
      int hi = uSrcCount - 1;
      for (int it = 0; it < 8; it++) {
        if (lo >= hi) break;
        int mid = (lo + hi) >> 1;
        if (texelFetch(uSrc, ivec2(2, mid), 0).z < u) lo = mid + 1; else hi = mid;
      }
      vec4 A = texelFetch(uSrc, ivec2(0, lo), 0);
      vec4 B = texelFetch(uSrc, ivec2(1, lo), 0);
      vec4 C = texelFetch(uSrc, ivec2(2, lo), 0);
      vec4 D = texelFetch(uSrc, ivec2(3, lo), 0);
      float span = max(C.z - C.y, 1e-9);
      float n = max(span * uRayCount, 1.0);
      float j = clamp((u - C.y) / span, 0.0, 0.999999);
      float k = floor(j * n);
      uint seed = pcg(uint(i) * 1973u + uFrame * 9277u + 7u);
      float s1 = clamp((k + rnd(seed)) / n, 0.0015, 0.9985);
      float s2 = fract(k * 0.61803398875 + uOffset.y);
      float off = D.w > 0.5 ? (2.0 * s1 - 1.0) : log(s1 / (1.0 - s1)) * 0.42;
      vec2 d = A.zw;
      vec2 p = A.xy + vec2(-d.y, d.x) * off * B.x;
      float a = (rnd(seed) - 0.5) * B.y;
      float ca = cos(a);
      float sa = sin(a);
      vec2 dir = vec2(d.x * ca - d.y * sa, d.x * sa + d.y * ca);
      float lambda = (D.z > 0.0 && s2 < D.z) ? mix(D.x, D.y, s2 / D.z) : mix(B.z, B.w, (s2 - D.z) / (1.0 - D.z));
      oPos = vec4(p, C.x > 0.0 ? dir : vec2(0.0));
      oAux = vec4(lambda, C.x, 0.0, 0.0);
    }
  `,
);

/*
 * One bounce: the nearest analytic hit among convex CSG shapes (discs and half-planes), then Fresnel-weighted
 * stochastic reflection or refraction with a wavelength-dependent index.
 */
const TRACE = glsl(
  `
    #define MAX_SHAPES ${MAX_SHAPES}
    uniform sampler2D uPos;
    uniform sampler2D uAux;
    uniform vec4 uDisc[MAX_SHAPES * 2];
    uniform vec4 uPlane[MAX_SHAPES * 6];
    uniform vec4 uMat[MAX_SHAPES];
    uniform int uShapes;
    uniform vec2 uBounds;
    uniform uint uFrame;
    uniform int uBounce;
    uniform int uRayW;
    out vec4 oPos;
  `,
  RANDOM,
  `
    void main() {
      ivec2 c = ivec2(gl_FragCoord.xy);
      vec4 r = texelFetch(uPos, c, 0);
      vec2 d = r.zw;
      vec2 p = r.xy;
      if (dot(d, d) < 0.25) { oPos = vec4(p, 0.0, 0.0); return; }
      const float EPS = 0.01;
      float best = 1e9;
      vec2 bestN = vec2(0.0);
      int bestS = -1;
      bool bestEnter = false;
      for (int s = 0; s < MAX_SHAPES; s++) {
        if (s >= uShapes) break;
        float tIn = -1e9;
        float tOut = 1e9;
        vec2 nIn = vec2(0.0);
        vec2 nOut = vec2(0.0);
        bool miss = false;
        for (int k = 0; k < 2; k++) {
          vec4 dc = uDisc[s * 2 + k];
          if (dc.z <= 0.0) continue;
          vec2 oc = p - dc.xy;
          float b = dot(oc, d);
          float h = b * b - (dot(oc, oc) - dc.z * dc.z);
          if (h < 0.0) { miss = true; break; }
          h = sqrt(h);
          float t0 = -b - h;
          float t1 = -b + h;
          if (t0 > tIn) { tIn = t0; nIn = (oc + d * t0) / dc.z; }
          if (t1 < tOut) { tOut = t1; nOut = (oc + d * t1) / dc.z; }
        }
        if (miss) continue;
        for (int k = 0; k < 6; k++) {
          vec4 pl = uPlane[s * 6 + k];
          if (pl.w <= 0.0) continue;
          float dn = dot(pl.xy, d);
          float pn = dot(pl.xy, p) - pl.z;
          if (abs(dn) < 1e-7) { if (pn > 0.0) { miss = true; break; } continue; }
          float t = -pn / dn;
          if (dn < 0.0) { if (t > tIn) { tIn = t; nIn = pl.xy; } }
          else if (t < tOut) { tOut = t; nOut = pl.xy; }
        }
        if (miss || tIn >= tOut) continue;
        if (tIn > EPS) {
          if (tIn < best) { best = tIn; bestN = nIn; bestS = s; bestEnter = true; }
        } else if (tOut > EPS && tOut < best) {
          best = tOut; bestN = nOut; bestS = s; bestEnter = false;
        }
      }
      vec2 sd = vec2(abs(d.x) < 1e-6 ? 1e-6 : d.x, abs(d.y) < 1e-6 ? 1e-6 : d.y);
      vec2 t0 = (vec2(-2.0) - p) / sd;
      vec2 t1 = (uBounds + 2.0 - p) / sd;
      vec2 tFarV = max(t0, t1);
      float tFar = min(tFarV.x, tFarV.y);
      if (bestS < 0 || best >= tFar) {
        oPos = vec4(tFar > 0.0 ? p + d * tFar : p, 0.0, 0.0);
        return;
      }
      vec2 hit = p + d * best;
      vec4 m = uMat[bestS];
      float um = texelFetch(uAux, c, 0).x * 0.001;
      float ior = 1.0 + m.w * (m.y - 1.0 + m.z / (um * um));
      float eta = bestEnter ? 1.0 / ior : ior;
      vec2 n = bestEnter ? bestN : -bestN;
      float cosi = clamp(-dot(d, n), 0.0, 1.0);
      float sint2 = eta * eta * (1.0 - cosi * cosi);
      vec2 nd;
      if (sint2 >= 1.0) {
        nd = reflect(d, n);
      } else {
        float cost = sqrt(1.0 - sint2);
        float rs = (eta * cosi - cost) / (eta * cosi + cost);
        float rp = (cosi - eta * cost) / (cosi + eta * cost);
        float fr = 0.5 * (rs * rs + rp * rp);
        uint seed = pcg(uint(c.y * uRayW + c.x) * 7919u + uFrame * 104729u + uint(uBounce) * 15485863u);
        nd = rnd(seed) < fr ? reflect(d, n) : eta * d + (eta * cosi - cost) * n;
      }
      oPos = vec4(hit, normalize(nd));
    }
  `,
);

/** Splats each ray segment of a bounce as an additive line in its wavelength's colour. */
const LINE_VERTEX = glsl(`
  uniform sampler2D uPrev;
  uniform sampler2D uNext;
  uniform sampler2D uAux;
  uniform sampler2D uSpec;
  uniform int uRayW;
  uniform vec2 uRes;
  out vec3 vColor;
  void main() {
    int id = gl_VertexID >> 1;
    ivec2 c = ivec2(id % uRayW, id / uRayW);
    vec4 a = texelFetch(uPrev, c, 0);
    if (dot(a.zw, a.zw) < 0.25) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vColor = vec3(0.0); return; }
    vec2 pos = (gl_VertexID & 1) == 0 ? a.xy : texelFetch(uNext, c, 0).xy;
    vec4 aux = texelFetch(uAux, c, 0);
    // A 1 px line covers max(|dx|, |dy|) pixels: compensate so energy per unit length is isotropic.
    float comp = 1.0 / max(abs(a.z), abs(a.w));
    vec2 spectrumUv = vec2((aux.x - ${SPECTRUM_LOW}.0) / ${SPECTRUM_HIGH - SPECTRUM_LOW}.0, 0.5);
    vColor = textureLod(uSpec, spectrumUv, 0.0).rgb * aux.y * comp;
    gl_Position = vec4(pos / uRes * 2.0 - 1.0, 0.0, 1.0);
  }
`);

const LINE_FRAGMENT = glsl(`
  in vec3 vColor;
  out vec4 o;
  void main() { o = vec4(vColor, 1.0); }
`);

/** Scales this frame's light into the accumulation buffer, which the blend fades by the decay factor. */
const MERGE = glsl(`
  uniform sampler2D uFrame;
  uniform float uGain;
  out vec4 o;
  void main() { o = vec4(texelFetch(uFrame, ivec2(gl_FragCoord.xy), 0).rgb * uGain, 1.0); }
`);

const DOWNSAMPLE = glsl(`
  uniform sampler2D uTex;
  uniform vec2 uTexel;
  in vec2 vUv;
  out vec4 o;
  void main() {
    vec3 s = texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture(uTex, vUv + uTexel * vec2(1.0, -1.0)).rgb
           + texture(uTex, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture(uTex, vUv + uTexel * vec2(1.0, 1.0)).rgb;
    o = vec4(s * 0.25, 1.0);
  }
`);

const BLUR = glsl(`
  uniform sampler2D uTex;
  uniform vec2 uStep;
  in vec2 vUv;
  out vec4 o;
  void main() {
    vec3 s = texture(uTex, vUv).rgb * 0.227027;
    s += (texture(uTex, vUv + uStep * 1.3846153).rgb + texture(uTex, vUv - uStep * 1.3846153).rgb) * 0.3162162;
    s += (texture(uTex, vUv + uStep * 3.2307692).rgb + texture(uTex, vUv - uStep * 3.2307692).rgb) * 0.0702703;
    o = vec4(s, 1.0);
  }
`);

const MASK_VERTEX = glsl(`
  layout(location = 0) in vec3 aP;
  uniform vec2 uRes;
  out float vA;
  void main() {
    vA = aP.z;
    gl_Position = vec4(aP.xy / uRes * 2.0 - 1.0, 0.0, 1.0);
  }
`);

const MASK_FRAGMENT = glsl(`
  uniform vec4 uChan;
  in float vA;
  out vec4 o;
  void main() { o = uChan * vA; }
`);

/** The optical table, the light field, its glow and the glass, tone-mapped onto the canvas. */
const COMPOSITE = glsl(`
  uniform sampler2D uAccum;
  uniform sampler2D uBloom1;
  uniform sampler2D uBloom2;
  uniform sampler2D uMask;
  uniform vec2 uCanvas;
  uniform vec2 uMaskTexel;
  uniform float uPitch;
  uniform float uExposure;
  uniform vec4 uRail; // inset, corner radius (canvas px)
  uniform float uSeed;
  in vec2 vUv;
  out vec4 o;
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float bottom = mix(hash12(i), hash12(i + vec2(1, 0)), f.x);
    float top = mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x);
    return mix(bottom, top, f.y);
  }
  void main() {
    vec2 px = vUv * uCanvas;
    vec3 L = texture(uAccum, vUv).rgb;
    vec3 b1 = texture(uBloom1, vUv).rgb;
    vec3 b2 = texture(uBloom2, vUv).rgb;
    vec4 mk = texture(uMask, vUv);
    // Glass bends the view of the table near its edges.
    vec2 e = uMaskTexel * 3.0;
    float mL = textureLod(uMask, vUv - vec2(e.x, 0.0), 2.5).r;
    float mR = textureLod(uMask, vUv + vec2(e.x, 0.0), 2.5).r;
    float mD = textureLod(uMask, vUv - vec2(0.0, e.y), 2.5).r;
    float mU = textureLod(uMask, vUv + vec2(0.0, e.y), 2.5).r;
    vec2 grad = vec2(mR - mL, mU - mD);
    vec2 tp = px - grad * uPitch * 0.9;

    // Optical table: dark anodised plate with a tapped-hole grid.
    vec2 cell = tp / uPitch;
    vec2 f = fract(cell) - 0.5;
    float r = length(f) * uPitch;
    float hr = uPitch * 0.15;
    float hole = 1.0 - smoothstep(hr - 0.8, hr + 0.8, r);
    float lip = smoothstep(hr + 1.8, hr + 0.4, r) * (1.0 - hole) * clamp(0.5 - f.y * 3.0 - f.x * 1.5, 0.0, 1.0);
    float grain = noise(tp * vec2(0.04, 0.9)) * 0.5 + noise(tp * 0.011) * 0.5;
    vec3 albedo = vec3(0.024, 0.026, 0.033) * (0.8 + 0.35 * grain);
    albedo *= 1.0 - 0.85 * hole;
    albedo += vec3(0.026) * lip;
    vec2 q = vUv - 0.5;
    float vig = clamp(1.0 - dot(q * vec2(1.15, 1.0), q) * 1.6, 0.0, 1.0);
    vec3 irr = vec3(0.04 + 0.09 * vig) + b2 * 5.0 + b1 * 2.0;
    vec3 col = albedo * irr;

    // Emitter rail along the table edge.
    vec2 hs = uCanvas * 0.5 - uRail.x;
    vec2 dq = abs(px - uCanvas * 0.5) - hs + uRail.y;
    float rail = length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0) - uRail.y;
    float railLine = 1.0 - smoothstep(0.4, 1.6, abs(rail));
    col += railLine * (vec3(0.008, 0.009, 0.011) + b1 * 1.2);

    // Light field, slightly swallowed by the holes it grazes, plus a soft glow.
    col += L * (1.0 - 0.22 * hole);
    col += b1 * 0.12 + b2 * 0.06;

    // Glass: faint body and etched rims that catch nearby light.
    float lum1 = dot(b1, vec3(0.2126, 0.7152, 0.0722));
    col += mk.r * (vec3(0.0026, 0.0034, 0.0046) + b1 * 0.25);
    col += clamp(mk.g, 0.0, 1.0) * (vec3(0.013, 0.015, 0.019) + vec3(lum1) * 0.9 + b1 * 0.4);
    // Freshly materialised crystals (stars, merges, releases): a cool sparkle on the rim and a soft halo.
    float halo = textureLod(uMask, vUv, 3.0).b;
    col += clamp(mk.b, 0.0, 1.0) * vec3(0.16, 0.2, 0.26) + halo * vec3(0.03, 0.042, 0.06);

    // Exposure, soft shoulder with white-hot cores, and a toe steeper than plain gamma so
    // low-level scattered light stays dark and the beams stay contrasty.
    vec3 x = col * uExposure;
    float l = dot(x, vec3(0.2126, 0.7152, 0.0722));
    x += vec3(max(l - 0.9, 0.0) * 0.22);
    vec3 mapped = 1.0 - exp(-x * 1.25);
    mapped = pow(mapped, vec3(0.62));
    mapped += (hash12(px + uSeed) - 0.5) / 255.0;
    o = vec4(mapped, 1.0);
  }
`);

/** GLSL ES 3.00 sources of the optical bench's passes. */
export const OPTICS_SHADERS = {
  fullscreenVertex: FULLSCREEN_VERTEX,
  emit: EMIT,
  trace: TRACE,
  lineVertex: LINE_VERTEX,
  lineFragment: LINE_FRAGMENT,
  merge: MERGE,
  downsample: DOWNSAMPLE,
  blur: BLUR,
  maskVertex: MASK_VERTEX,
  maskFragment: MASK_FRAGMENT,
  composite: COMPOSITE,
};
