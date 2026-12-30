import dedent from "@alexgorbatchev/dedent-string";

export const TAU = Math.PI * 2;
export const PHI = (1 + Math.sqrt(5)) / 2;

/** Field poles: repositories hash to one of them, and each is a damped spring fed by events. */
export const POLES = 128;
/** Spike sites on a spherical Fibonacci lattice, and the float texture that carries them to the shaders. */
export const SITES = 1000;
export const SITE_W = 64;
export const SITE_H = Math.ceil(SITES / SITE_W);
/** The smooth body field, as an equirectangular texture. */
export const MOUND_W = 96;
export const MOUND_H = 48;
/** Failure shockwaves, drop oscillation modes and always-on wandering magnets alive at once. */
export const SHOCKS = 10;
export const SWELLS = 6;
export const AMBIENTS = 3;
/** Extra wandering magnets that fade in as traffic falls below the prototype's design rate. */
export const IDLE_MAGNETS = 3;
/** Bounded intake rings, and how many of each the frame loop applies per frame at most. */
export const ROUTINE_CAPACITY = 4096;
export const NOTABLE_CAPACITY = 1024;
export const ROUTINE_PER_FRAME = 96;
export const NOTABLE_PER_FRAME = 256;

export const SPIKE_HEIGHT = 0.38;
/** In chord units: about 0.68 of the lattice spacing. */
export const SPIKE_RADIUS = 0.072;
export const SPIKE_PROFILE = 2.1;
export const MOUND_SCALE = 0.075;
export const FLOOR_Y = -1.56;

/** Event classes; routine CI is everything up to and including `CI_CANCEL`. */
export const KIND = {
  CI: 0,
  CI_OK: 1,
  CI_CANCEL: 2,
  FAIL: 3,
  PUSH: 4,
  PR: 5,
  MERGE: 6,
  REVIEW: 7,
  ISSUE: 8,
  COMMENT: 9,
  STAR: 10,
  FORK: 11,
  REF: 12,
  RELEASE: 13,
  OTHER: 14,
};
/** Field energy each event class injects into its pole, before the rate-adaptive gain. */
export const ENERGY = Float32Array.of(0.1, 0.14, 0.07, 1.2, 0.9, 0.55, 1.0, 0.45, 0.45, 0.32, 0.5, 0.5, 0.35, 2.0, 0.3);
/** Velocity kick each event class gives the spike springs near its pole: the visible twitch. */
export const KICK = Float32Array.of(0.55, 0.7, 0.4, 2.2, 1.2, 0.9, 1.3, 0.8, 0.8, 0.6, 0.8, 0.9, 0.7, 2.0, 0.6);

export const TEAL = [0.28, 0.95, 0.86];
export const GOLD = [1.0, 0.68, 0.26];
export const VIOLET = [0.6, 0.5, 1.0];
export const ICE = [0.66, 0.86, 1.0];

/** Studio softboxes at infinity, reflected in the liquid. */
export const LIGHTS = [
  // Large overhead key, slightly to the left and in front.
  {
    dir: [-0.32, 1, 0.38],
    up: [0, 0, -1],
    ext: [0.52, 0.36],
    radius: 0.1,
    color: [1, 0.96, 0.9],
    power: 14,
    soft: 0.02,
  },
  // Tall strip on the left.
  {
    dir: [-1, 0.22, 0.12],
    up: [0, 1, 0],
    ext: [0.075, 0.78],
    radius: 0.06,
    color: [0.9, 0.95, 1],
    power: 11,
    soft: 0.01,
  },
  // Tall strip right and behind: kicker lines on the spike flanks.
  {
    dir: [1, 0.15, -0.3],
    up: [0, 1, 0],
    ext: [0.06, 0.85],
    radius: 0.05,
    color: [0.82, 0.92, 1],
    power: 10,
    soft: 0.01,
  },
  // Wide rim strip high behind the orb.
  { dir: [0.1, 0.5, -1], up: [0, 1, 0], ext: [0.9, 0.11], radius: 0.08, color: [1, 0.94, 0.88], power: 6, soft: 0.015 },
];

/** three.js prepends its own version line and compatibility defines; each part is dedented on its own. */
function shader(...parts: string[]): string {
  return parts.map((part) => dedent(part)).join("\n");
}

const COMMON = dedent(`
  #define PI 3.141592653589793
  #define TAU 6.283185307179586
  #define PHI 1.618033988749895
  #define NSITES ${SITES}.0
  #define SITE_W ${SITE_W}
  #define NSHOCK ${SHOCKS}
  #define NSWELL ${SWELLS}

  uniform highp sampler2D uSites;
  uniform highp sampler2D uMound;
  uniform vec4 uShockA[NSHOCK];
  uniform vec4 uShockB[NSHOCK];
  uniform vec4 uSwellA[NSWELL];
  uniform vec4 uSwellB[NSWELL];
  uniform vec4 uSwellC[NSWELL];
  uniform float uSpikeR;
  uniform float uSpikeH;
  uniform float uProfile;

  vec3 sitePos(float i) {
    float z = 1.0 - (2.0 * i + 1.0) / NSITES;
    float ph = TAU * fract(i * PHI);
    float s = sqrt(max(0.0, 1.0 - z * z));
    return vec3(cos(ph) * s, sin(ph) * s, z);
  }

  // Inverse spherical Fibonacci mapping (Keinert et al. 2015): the four lattice points around p.
  vec4 siteCandidates(vec3 p) {
    float m = 1.0 - 1.0 / NSITES;
    float phi = min(atan(p.y, p.x), PI);
    float z = p.z;
    float k = max(2.0, floor(log(NSITES * PI * sqrt(5.0) * max(1.0 - z * z, 1e-6)) / log(PHI * PHI)));
    float fk = pow(PHI, k) / sqrt(5.0);
    vec2 F = vec2(round(fk), round(fk * PHI));
    vec2 ka = 2.0 * F / NSITES;
    vec2 kb = TAU * (fract((F + 1.0) * PHI) - (PHI - 1.0));
    mat2 inv = mat2(ka.y, -ka.x, kb.y, -kb.x) / (ka.y * kb.x - ka.x * kb.y);
    vec2 c = floor(inv * vec2(phi, z - m));
    return vec4(dot(F, c), dot(F, c + vec2(1.0, 0.0)), dot(F, c + vec2(0.0, 1.0)), dot(F, c + vec2(1.0, 1.0)));
  }

  // Tallest spike over p, its tangential gradient and the winning site's data.
  void spikeField(vec3 p, out float h, out vec3 grad, out vec4 data) {
    h = 0.0;
    grad = vec3(0.0);
    data = vec4(0.0);
    vec4 cand = siteCandidates(p);
    for (int k = 0; k < 4; k++) {
      float i = cand[k];
      if (i < 0.0 || i > NSITES - 1.0) continue;
      vec3 q = sitePos(i);
      vec3 dv = p - q;
      float d = length(dv);
      if (d >= uSpikeR) continue;
      int ii = int(i + 0.5);
      vec4 s = texelFetch(uSites, ivec2(ii % SITE_W, ii / SITE_W), 0);
      float H = s.r;
      if (H <= 1e-4) continue;
      float R = uSpikeR * (0.84 + 0.16 * clamp(H / uSpikeH, 0.0, 1.0));
      float t = d / R;
      if (t >= 1.0) continue;
      float a = pow(1.0 - t, uProfile - 1.0);
      float v = H * a * (1.0 - t);
      if (v > h) {
        h = v;
        vec3 away = dv - p * dot(dv, p);
        grad = (-H * uProfile * a / R) * away / max(d, 1e-6);
        data = s;
      }
    }
  }

  vec2 equirect(vec3 p) {
    return vec2(atan(p.y, p.x) * (1.0 / TAU) + 0.5, asin(clamp(p.z, -1.0, 1.0)) * (1.0 / PI) + 0.5);
  }
`);

const BACKDROP = dedent(`
  uniform vec2 uResolution;

  vec3 backdrop(vec2 fc) {
    vec2 uv = fc / uResolution;
    vec2 q = (uv - vec2(0.5, 0.6)) * vec2(uResolution.x / uResolution.y, 1.0);
    float r = length(q);
    vec3 c = mix(vec3(0.016, 0.018, 0.025), vec3(0.0016, 0.0019, 0.003), smoothstep(0.0, 0.95, r));
    return c;
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 finish(vec3 c, vec2 fc) {
    c = max(c, 0.0);
    c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
    c = pow(c, vec3(1.0 / 2.2));
    return c + (hash12(fc) - 0.5) / 255.0;
  }
`);

const ORB_VERTEX = shader(
  COMMON,
  `
    varying vec3 vDir;
    varying vec3 vGrad;
    varying float vRadius;
    varying vec3 vWorld;

    vec4 bspline(float v) {
      vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
      vec4 s = n * n * n;
      float x = s.x;
      float y = s.y - 4.0 * s.x;
      float z = s.z - 4.0 * s.y + 6.0 * s.x;
      float w = 6.0 - x - y - z;
      return vec4(x, y, z, w) * (1.0 / 6.0);
    }

    // Cubic B-spline sample from four bilinear taps, so the mound's mirror reflections stay smooth.
    float mound(vec3 p) {
      vec2 size = vec2(textureSize(uMound, 0));
      vec2 st = equirect(p) * size - 0.5;
      vec2 f = fract(st);
      st -= f;
      vec4 xc = bspline(f.x);
      vec4 yc = bspline(f.y);
      vec4 c = st.xxyy + vec2(-0.5, 1.5).xyxy;
      vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
      vec4 o = (c + vec4(xc.yw, yc.yw) / s) / size.xxyy;
      float s0 = textureLod(uMound, o.xz, 0.0).r;
      float s1 = textureLod(uMound, o.yz, 0.0).r;
      float s2 = textureLod(uMound, o.xw, 0.0).r;
      float s3 = textureLod(uMound, o.yw, 0.0).r;
      float sx = s.x / (s.x + s.y);
      float sy = s.z / (s.z + s.w);
      return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
    }

    void main() {
      vec3 p = normalize(position);
      vec3 t1 = normalize(cross(p, abs(p.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)));
      vec3 t2 = cross(p, t1);
      const float e = 0.025;
      float m0 = mound(p);
      float m1 = mound(normalize(p + t1 * e));
      float m2 = mound(normalize(p + t2 * e));
      float disp = m0;
      vec3 grad = ((m1 - m0) * t1 + (m2 - m0) * t2) / e;

      // Whole-drop oscillation modes: zonal Legendre harmonics about each swell axis.
      for (int s = 0; s < NSWELL; s++) {
        float amp = uSwellB[s].x;
        if (amp == 0.0) continue;
        vec3 ax = uSwellA[s].xyz;
        int l = int(uSwellA[s].w + 0.5);
        float c = dot(p, ax);
        float p0 = 1.0;
        float p1 = c;
        float d0 = 0.0;
        float d1 = 1.0;
        for (int n = 1; n < 7; n++) {
          if (n >= l) break;
          float fn = float(n);
          float p2 = ((2.0 * fn + 1.0) * c * p1 - fn * p0) / (fn + 1.0);
          float d2 = d0 + (2.0 * fn + 1.0) * p1;
          p0 = p1;
          p1 = p2;
          d0 = d1;
          d1 = d2;
        }
        disp += amp * p1;
        grad += amp * d1 * (ax - c * p);
      }

      // Failure shockwaves: a travelling ring lifts the surface as it passes.
      for (int s = 0; s < NSHOCK; s++) {
        float amp = uShockB[s].z;
        if (amp == 0.0) continue;
        vec3 ax = uShockA[s].xyz;
        float c = clamp(dot(p, ax), -1.0, 1.0);
        float th = acos(c);
        float w = uShockB[s].y;
        float x = (th - uShockA[s].w) / w;
        float b = exp(-x * x);
        disp += amp * b;
        float sn = max(sqrt(1.0 - c * c), 1e-3);
        grad += amp * b * (2.0 * x / w) * (ax - c * p) / sn;
      }

      float h;
      vec3 sg;
      vec4 sd;
      spikeField(p, h, sg, sd);
      float r = 1.0 + disp + h;
      vec4 world = modelMatrix * vec4(p * r, 1.0);
      vDir = p;
      vGrad = grad;
      vRadius = r;
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
);

const ORB_FRAGMENT = shader(
  COMMON,
  BACKDROP,
  `
    uniform mat4 modelMatrix;
    uniform vec4 uLC[4];
    uniform vec4 uLR[4];
    uniform vec4 uLU[4];
    uniform vec4 uLK[4];
    uniform float uLightGain;
    uniform float uIrid;
    uniform float uF0;
    uniform float uMirror;
    uniform float uFloorY;
    varying vec3 vDir;
    varying vec3 vGrad;
    varying float vRadius;
    varying vec3 vWorld;

    const vec3 TEAL = vec3(${TEAL.join(", ")});
    const vec3 CRIMSON = vec3(1.0, 0.012, 0.035);

    // Studio built in code: a dim room, a floor, and rounded-rectangle softboxes at infinity.
    vec3 environment(vec3 d, float blur) {
      float y = d.y;
      vec3 c = vec3(0.006, 0.0068, 0.009) * (0.5 + 0.5 * smoothstep(-0.1, 0.9, y));
      float below = smoothstep(0.015 + blur, -0.05 - blur, y);
      c = mix(c, vec3(0.022, 0.024, 0.028), below);
      c += vec3(0.05, 0.056, 0.068) * exp(-abs(y + 0.02) * (14.0 / (1.0 + blur * 8.0))) * 0.5;
      for (int i = 0; i < 4; i++) {
        float z = dot(d, uLC[i].xyz);
        if (z <= 0.05) continue;
        vec2 q = vec2(dot(d, uLR[i].xyz), dot(d, uLU[i].xyz)) / z;
        vec2 ext = vec2(uLC[i].w, uLR[i].w);
        float rad = uLU[i].w;
        vec2 e = abs(q) - ext + rad;
        float sdf = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - rad;
        float w = uLK[i].w + blur * 1.4 / z;
        float m = smoothstep(w, -w, sdf);
        vec2 qn = q / ext;
        float inner = 1.0 - 0.22 * clamp(dot(qn, qn), 0.0, 1.0);
        c += uLK[i].rgb * m * inner;
      }
      return c;
    }

    vec3 thinFilm(float nv) {
      float s2 = 1.0 - nv * nv;
      float path = 2.6 * sqrt(max(1.0 - s2 / 2.0, 0.0));
      vec3 phase = TAU * path * vec3(1.0, 1.16, 1.38);
      return 0.62 + 0.5 * cos(phase + vec3(0.0, 0.7, 1.4));
    }

    void main() {
      vec3 p = normalize(vDir);
      float h;
      vec3 sg;
      vec4 sd;
      spikeField(p, h, sg, sd);
      vec3 G = vGrad + sg;
      G -= p * dot(G, p);
      vec3 nObj = normalize(p - G / vRadius);
      vec3 N = normalize(mat3(modelMatrix) * nObj);
      vec3 V = normalize(cameraPosition - vWorld);
      float nv = dot(N, V);
      if (nv < 0.02) {
        N = normalize(N + V * (0.02 - nv));
        nv = dot(N, V);
      }
      nv = clamp(nv, 0.0, 1.0);
      vec3 R = reflect(-V, N);
      float fres = uF0 + (1.0 - uF0) * pow(1.0 - nv, 5.0);
      float blur = 0.004 + 0.8 * length(fwidth(R));
      // The floor image is a mirrored orb seen by the real camera, so it must see a mirrored studio.
      if (uMirror > 0.5) R.y = -R.y;
      vec3 env = environment(R, blur) * uLightGain;
      float edge = pow(1.0 - nv, 1.5);
      vec3 film = thinFilm(nv);
      vec3 col = env * fres * mix(vec3(1.0), film, clamp(uIrid * (0.25 + 0.75 * edge), 0.0, 1.0));

      // Event colour: per-spike data, the smooth pole field, failure rings and swell fronts.
      vec4 sm = texture(uMound, equirect(p));
      float hf = clamp(h / uSpikeH, 0.0, 1.0);
      float teal = sm.g * 0.35 + sd.g * (0.2 + 0.8 * hf);
      float crim = sm.b * 0.45 + sd.b * (0.25 + 0.75 * hf);
      float ring = 0.0;
      for (int s = 0; s < NSHOCK; s++) {
        float amp = uShockB[s].x;
        if (amp == 0.0) continue;
        float th = acos(clamp(dot(p, uShockA[s].xyz), -1.0, 1.0));
        float x = (th - uShockA[s].w) / uShockB[s].y;
        float band = exp(-x * x);
        crim += amp * band;
        ring += amp * (0.25 * band + exp(-x * x * 7.0));
      }
      vec3 tint = TEAL * teal + CRIMSON * crim;
      float amount = teal + crim;
      for (int s = 0; s < NSWELL; s++) {
        float strength = uSwellB[s].y;
        if (strength <= 0.0) continue;
        float th = acos(clamp(dot(p, uSwellA[s].xyz), -1.0, 1.0));
        float front = uSwellB[s].z;
        float w = uSwellB[s].w;
        float f = strength * smoothstep(front + w, front - w, th);
        tint += uSwellC[s].rgb * f;
        amount += f;
      }
      vec3 hue = tint / max(amount, 1e-4);
      float m = clamp(amount * 1.3, 0.0, 1.0);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, lum * hue * 1.6, m);
      col += tint * (0.006 + 0.08 * fres + 0.09 * hf * hf);
      col += CRIMSON * ring * (0.09 + 0.5 * fres);

      if (uMirror > 0.5) {
        float depth = max(uFloorY - vWorld.y, 0.0);
        col = col * 0.34 * exp(-depth * 1.5) + backdrop(gl_FragCoord.xy);
      }
      gl_FragColor = vec4(finish(col, gl_FragCoord.xy), 1.0);
    }
  `,
);

const BACKDROP_VERTEX = shader(`
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`);

const BACKDROP_FRAGMENT = shader(
  BACKDROP,
  `
    void main() {
      gl_FragColor = vec4(finish(backdrop(gl_FragCoord.xy), gl_FragCoord.xy), 1.0);
    }
  `,
);

const FLOOR_VERTEX = shader(`
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`);

const FLOOR_FRAGMENT = shader(
  BACKDROP,
  `
    uniform float uLightGain;
    uniform vec3 uShadow;
    varying vec3 vWorld;
    void main() {
      vec2 q = vWorld.xz - vec2(-0.2, -0.25);
      float r2 = dot(q, q);
      float pool = exp(-r2 * 0.32) * 0.02 + exp(-r2 * 0.05) * 0.006;
      vec2 sq = vWorld.xz - uShadow.xy;
      pool *= 1.0 - 0.8 * exp(-dot(sq, sq) / uShadow.z);
      vec3 bg = backdrop(gl_FragCoord.xy);
      vec3 lit = vec3(0.8, 0.86, 1.0) * pool * uLightGain;
      vec3 d = finish(bg + lit, gl_FragCoord.xy) - finish(bg, gl_FragCoord.xy);
      gl_FragColor = vec4(max(d, 0.0), 1.0);
    }
  `,
);

/** GLSL sources for three.js `ShaderMaterial`s: the orb and its floor mirror, the backdrop and the floor light. */
export const ORB_SHADERS = {
  orbVertex: ORB_VERTEX,
  orbFragment: ORB_FRAGMENT,
  backdropVertex: BACKDROP_VERTEX,
  backdropFragment: BACKDROP_FRAGMENT,
  floorVertex: FLOOR_VERTEX,
  floorFragment: FLOOR_FRAGMENT,
};
