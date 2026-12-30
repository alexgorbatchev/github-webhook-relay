import dedent from "@alexgorbatchev/dedent-string";

/** Particle tracks alive at once; launches fail quietly when the pool is empty. */
export const MAX_TRACKS = 2048;
/** Droplets deposited per frame at most. */
export const MAX_DROPS = 49152;
/** Floats per droplet: x, y, sigma, energy, r, g, b, freshness. */
export const DROP_FLOATS = 8;
/** Collision-vertex flashes composited at once. */
export const FLASHES = 4;

const VERSION = "#version 300 es";

const NOISE = dedent(`
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy) * 2.0 - 1.0;
  }
  // Gradient noise in about [-0.7, 0.7]: no axis-aligned blockiness at low frequencies.
  float gnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = dot(hash22(i), f);
    float b = dot(hash22(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
    float c = dot(hash22(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
    float d = dot(hash22(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
`);

/** A GLSL ES 3.00 source: `#version` must be its very first line. */
function glsl(...parts: string[]): string {
  return [VERSION, ...parts.map((part) => dedent(part))].join("\n");
}

/** One triangle covering the viewport, generated from gl_VertexID. */
const FULLSCREEN_VERTEX = glsl(`
  out vec2 vUv;
  void main() {
    vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
    vUv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  }
`);

/** Advects the vapour with a slowly swirling curl-noise flow, diffuses it and lets it evaporate. */
const SIMULATION = glsl(
  `
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uPrev;
    uniform vec2 uRes;
    uniform float uUnit;
    uniform float uDt;
    uniform float uFlowDt;
    uniform float uTime;
    out vec4 outColor;
  `,
  NOISE,
  `
    float psi(vec2 q) {
      return vnoise(q * 2.1 + vec2(uTime * 0.021, -uTime * 0.013))
           + 0.5 * vnoise(q * 4.7 + vec2(-uTime * 0.034, uTime * 0.027) + 17.0);
    }
    vec2 flow(vec2 px) {
      vec2 q = px / uUnit;
      const float e = 0.012;
      float p0 = psi(q);
      float px1 = psi(q + vec2(e, 0.0));
      float py1 = psi(q + vec2(0.0, e));
      vec2 curl = vec2(py1 - p0, p0 - px1) / e;
      return (curl * 0.009 + vec2(0.005, 0.0015)) * uUnit;
    }
    vec4 tap(vec2 uv) {
      return textureLod(uPrev, uv, 0.0);
    }
    // 9-tap Catmull-Rom: advection without the smearing of repeated bilinear resampling.
    vec4 catmullRom(vec2 uv) {
      vec2 position = uv * uRes;
      vec2 p1 = floor(position - 0.5) + 0.5;
      vec2 f = position - p1;
      vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
      vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
      vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
      vec2 w3 = f * f * (-0.5 + 0.5 * f);
      vec2 w12 = w1 + w2;
      vec2 p0 = (p1 - 1.0) / uRes;
      vec2 p3 = (p1 + 2.0) / uRes;
      vec2 p12 = (p1 + w2 / w12) / uRes;
      vec4 r = tap(vec2(p0.x, p0.y)) * w0.x * w0.y + tap(vec2(p12.x, p0.y)) * w12.x * w0.y
        + tap(vec2(p3.x, p0.y)) * w3.x * w0.y + tap(vec2(p0.x, p12.y)) * w0.x * w12.y
        + tap(vec2(p12.x, p12.y)) * w12.x * w12.y + tap(vec2(p3.x, p12.y)) * w3.x * w12.y
        + tap(vec2(p0.x, p3.y)) * w0.x * w3.y + tap(vec2(p12.x, p3.y)) * w12.x * w3.y
        + tap(vec2(p3.x, p3.y)) * w3.x * w3.y;
      return max(r, 0.0);
    }
    void main() {
      vec2 px = vUv * uRes;
      vec4 here = textureLod(uPrev, vUv, 0.0);
      float lum = dot(here.rgb, vec3(0.3, 0.5, 0.2));
      float fresh = clamp(here.a / (lum + 0.002), 0.0, 1.0);
      float mobile = 1.0 - fresh;
      mobile *= mobile;
      vec2 src = px - flow(px) * uFlowDt * mobile;
      vec2 uv = src / uRes;
      vec2 t = 1.0 / uRes;
      vec4 c = catmullRom(uv);
      vec4 n = tap(uv + vec2(t.x, 0.0)) + tap(uv - vec2(t.x, 0.0)) + tap(uv + vec2(0.0, t.y)) + tap(uv - vec2(0.0, t.y));
      float k = clamp(uDt * 1.4 * mobile, 0.0, 0.8);
      c = mix(c, n * 0.25, k);
      vec2 edge = min(src, uRes - src);
      c *= clamp(min(edge.x, edge.y) * 0.5, 0.0, 1.0);
      c.rgb = max(c.rgb * exp(-uDt * 0.5) - uDt * 0.003, 0.0);
      c.a = max(c.a * exp(-uDt * 1.8) - uDt * 0.003, 0.0);
      outColor = c;
    }
  `,
);

/** Droplets: gaussian point sprites, deposited additively. */
const DROP_VERTEX = glsl(`
  layout(location = 0) in vec4 aA;
  layout(location = 1) in vec4 aB;
  uniform vec2 uRes;
  out vec4 vColor;
  out float vSigma;
  out float vDiameter;
  void main() {
    gl_Position = vec4(aA.xy / uRes * 2.0 - 1.0, 0.0, 1.0);
    float diameter = ceil(aA.z * 6.0) + 1.0;
    gl_PointSize = diameter;
    vDiameter = diameter;
    vSigma = aA.z;
    vColor = vec4(aB.rgb * aA.w, aB.a * aA.w);
  }
`);

const DROP_FRAGMENT = glsl(`
  precision highp float;
  in vec4 vColor;
  in float vSigma;
  in float vDiameter;
  out vec4 outColor;
  void main() {
    vec2 r = (gl_PointCoord - 0.5) * vDiameter;
    outColor = vColor * exp(-dot(r, r) / (2.0 * vSigma * vSigma));
  }
`);

/** Dual-Kawase bloom pyramid over the accumulation buffer: the downsampling half. */
const BLOOM_DOWN = glsl(`
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uSrc;
  uniform vec2 uTexel;
  out vec4 outColor;
  void main() {
    vec2 h = uTexel;
    outColor = (texture(uSrc, vUv) * 4.0 + texture(uSrc, vUv - h) + texture(uSrc, vUv + h)
      + texture(uSrc, vUv + vec2(h.x, -h.y)) + texture(uSrc, vUv - vec2(h.x, -h.y))) / 8.0;
  }
`);

/** The upsampling half of the bloom pyramid, added level by level. */
const BLOOM_UP = glsl(`
  precision highp float;
  in vec2 vUv;
  uniform sampler2D uSrc;
  uniform vec2 uTexel;
  uniform float uGain;
  out vec4 outColor;
  void main() {
    vec2 h = uTexel * 0.5;
    vec4 sum = texture(uSrc, vUv + vec2(-h.x * 2.0, 0.0)) + texture(uSrc, vUv + vec2(h.x * 2.0, 0.0))
      + texture(uSrc, vUv + vec2(0.0, h.y * 2.0)) + texture(uSrc, vUv + vec2(0.0, -h.y * 2.0))
      + (texture(uSrc, vUv + vec2(-h.x, h.y)) + texture(uSrc, vUv + vec2(h.x, h.y))
      + texture(uSrc, vUv + vec2(h.x, -h.y)) + texture(uSrc, vUv + vec2(-h.x, -h.y))) * 2.0;
    outColor = sum / 12.0 * uGain;
  }
`);

/** Swirling vapour at a third of the canvas resolution (it is all low frequency): r = body, g = thin bright wisps. */
const FOG = glsl(
  `
    precision highp float;
    in vec2 vUv;
    uniform vec2 uAspect;
    uniform float uTime;
    out vec4 outColor;
  `,
  NOISE,
  `
    const mat2 ROT = mat2(1.6, 1.2, -1.2, 1.6);
    float fbm2(vec2 p) {
      return gnoise(p) + 0.5 * gnoise(ROT * p + 7.3);
    }
    float fbm4(vec2 p) {
      float s = 0.0;
      float a = 1.0;
      for (int i = 0; i < 4; i++) {
        s += a * gnoise(p);
        p = ROT * p + vec2(3.1, 1.7);
        a *= 0.5;
      }
      return s;
    }
    void main() {
      vec2 q = vUv * uAspect * 1.25;
      float t = uTime;
      vec2 warp = vec2(
        fbm2(q * 0.55 + vec2(t * 0.010, -t * 0.006)),
        fbm2(q * 0.55 + vec2(5.2, 1.3) + vec2(-t * 0.008, t * 0.011)));
      float body = fbm4(q + warp * 1.9 + vec2(-t * 0.013, t * 0.004));
      body = smoothstep(-0.45, 0.75, body);
      float ridge = 1.0 - abs(fbm4(q * 1.9 + warp * 2.6 + vec2(3.7, 8.1) + vec2(t * 0.009, t * 0.017)) * 1.5);
      float wisp = pow(clamp(ridge, 0.0, 1.0), 7.0) * body;
      outColor = vec4(body, wisp, 0.0, 1.0);
    }
  `,
);

/** Side-lit vapour, condensation tracks with their glow, collision flashes, vignette, tone map and dither. */
const COMPOSITE = glsl(
  `
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uSim;
    uniform sampler2D uFog;
    uniform sampler2D uBloom;
    uniform vec2 uRes;
    uniform float uSeed;
    uniform float uExposure;
    uniform float uHaze;
    uniform vec4 uFlash[4];
    out vec4 outColor;
  `,
  NOISE,
  `
    void main() {
      vec2 uv = vUv;
      float m = min(uRes.x, uRes.y);

      // Side light: the beam enters from the left edge.
      float beam = exp(-uv.x * 1.8);
      float light = 0.40 + 1.0 * beam;

      // Swirling vapour, lit by the beam.
      vec2 fog = texture(uFog, uv).rg;
      vec3 col = vec3(0.0005, 0.0008, 0.0016);
      col += vec3(0.0035, 0.0068, 0.0130) * fog.x * fog.x * (0.35 + 1.6 * beam) * (1.0 + uHaze);
      col += vec3(0.0060, 0.0100, 0.0160) * fog.y * (0.25 + 1.8 * beam) * (1.0 + uHaze);

      // Condensation tracks.
      vec4 s = texture(uSim, uv);
      vec4 g = texture(uBloom, uv);
      // Colour belongs to fresh condensation; ageing vapour fades back to cold white.
      const vec3 COLD = vec3(0.86, 0.93, 1.0) / 0.923;
      float lum = dot(s.rgb, vec3(0.3, 0.5, 0.2));
      float freshness = clamp(s.a / (lum + 1e-3), 0.0, 1.0);
      vec3 trail = mix(COLD * lum, s.rgb, 0.6 + 0.4 * freshness);
      vec3 hue = mix(COLD, s.rgb / max(lum, 1e-4), smoothstep(0.0, 0.03, lum));
      float glum = dot(g.rgb, vec3(0.3, 0.5, 0.2));
      float gfresh = clamp(g.a / (glum + 1e-3), 0.0, 1.0);
      vec3 halo = mix(COLD * glum, g.rgb, 0.6 + 0.4 * gfresh);
      vec3 ghue = mix(COLD, g.rgb / max(glum, 1e-4), smoothstep(0.0, 0.03, glum));
      vec3 tracks = trail * 0.85 + s.a * hue * 1.25 + halo * 0.38 + g.a * ghue * 0.3;
      col += tracks * light;

      // Collision-vertex flashes (small, local).
      for (int i = 0; i < 4; i++) {
        vec4 f = uFlash[i];
        if (f.w <= 0.0) continue;
        float r = length((uv - f.xy) * uRes / m) / f.z;
        col += vec3(1.0, 0.86, 0.66) * f.w * (exp(-r * r * 3.0) + 0.12 * exp(-r * 1.1));
      }

      vec2 vd = (uv - vec2(0.46, 0.5)) * vec2(1.0, 1.08);
      col *= 1.0 - 0.72 * smoothstep(0.2, 0.78, length(vd));

      col = 1.0 - exp(-col * uExposure);
      col = pow(col, vec3(1.0 / 2.2));
      col += (hash12(gl_FragCoord.xy + uSeed) - 0.5) * 0.018;
      outColor = vec4(col, 1.0);
    }
  `,
);

/** GLSL ES 3.00 sources of the chamber's passes. */
export const CHAMBER_SHADERS = {
  fullscreenVertex: FULLSCREEN_VERTEX,
  simulation: SIMULATION,
  dropVertex: DROP_VERTEX,
  dropFragment: DROP_FRAGMENT,
  bloomDown: BLOOM_DOWN,
  bloomUp: BLOOM_UP,
  fog: FOG,
  composite: COMPOSITE,
};
