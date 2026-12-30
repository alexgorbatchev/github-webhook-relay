import dedent from "@alexgorbatchev/dedent-string";
import { BISMUTH, FILM_N, WAVES } from "./constants";

/** Fresnel reflection coefficient of the film-to-bismuth interface, as a complex number. */
const R12 = (() => {
  const numerator = [FILM_N - BISMUTH[0], -BISMUTH[1]];
  const denominator = [FILM_N + BISMUTH[0], BISMUTH[1]];
  const size = denominator[0] * denominator[0] + denominator[1] * denominator[1];
  return [
    (numerator[0] * denominator[0] + numerator[1] * denominator[1]) / size,
    (numerator[1] * denominator[0] - numerator[0] * denominator[1]) / size,
  ];
})();

/** The oxide colour sequence as a GLSL function: gold, magenta, violet, blue, green, back to gold. */
const PALETTE_GLSL = dedent(`
  vec3 bismuthOxide(float t) {
    float x = fract(t) * 6.0;
    float f = smoothstep(0.0, 1.0, fract(x));
    int i = int(x);
    vec3 c0 = vec3(1.0, 0.6, 0.12), c1 = vec3(0.84, 0.22, 0.68), c2 = vec3(0.3, 0.22, 1.0), c3 = vec3(0.05, 0.62, 1.0), c4 = vec3(0.2, 0.95, 0.5), c5 = vec3(1.0, 0.86, 0.22);
    vec3 a = i == 0 ? c0 : i == 1 ? c1 : i == 2 ? c2 : i == 3 ? c3 : i == 4 ? c4 : c5;
    vec3 b = i == 0 ? c1 : i == 1 ? c2 : i == 2 ? c3 : i == 3 ? c4 : i == 4 ? c5 : c0;
    return mix(a, b, f);
  }
`);

/**
 * Reflectance of one oxide film over absorbing bismuth (Airy summation), averaged over s and p polarisation and two
 * wavelengths per channel. It replaces the Fresnel F0 of a mirror metal.
 */
const THIN_FILM_GLSL = dedent(`
  vec2 filmMul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
  float filmAiry(float r01, float phase) {
    vec2 t = filmMul(vec2(${R12[0].toFixed(5)}, ${R12[1].toFixed(5)}), vec2(cos(phase), sin(phase)));
    vec2 num = vec2(r01, 0.0) + t;
    vec2 den = vec2(1.0, 0.0) + r01 * t;
    return dot(num, num) / dot(den, den);
  }
  float filmChannel(float rs, float rp, float k, float lambdaA, float lambdaB) {
    return 0.25 * (filmAiry(rs, k / lambdaA) + filmAiry(rp, k / lambdaA) + filmAiry(rs, k / lambdaB) + filmAiry(rp, k / lambdaB));
  }
  vec3 thinFilm(float thickness, float cos0) {
    const float n = ${FILM_N.toFixed(3)};
    float cos1 = sqrt(max(0.0, 1.0 - (1.0 - cos0 * cos0) / (n * n)));
    float rs = (cos0 - n * cos1) / (cos0 + n * cos1);
    float rp = (cos1 - n * cos0) / (cos1 + n * cos0);
    float k = 4.0 * PI * n * thickness * cos1;
    return vec3(filmChannel(rs, rp, k, 640.0, 600.0), filmChannel(rs, rp, k, 555.0, 520.0), filmChannel(rs, rp, k, 470.0, 440.0));
  }
`);

const join = (...parts: string[]) => parts.join("\n");

/** A direction-only vertex shader for the room and sky spheres. */
const DIRECTION_VERTEX = dedent(`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`);

/** A dim studio, not a void: unlit faces still show their film colour, just darker. */
const ROOM_FRAGMENT = dedent(`
  varying vec3 vDir;
  void main() {
    vec3 c = mix(vec3(0.06, 0.058, 0.066), vec3(0.24, 0.23, 0.26), smoothstep(-0.3, 0.9, vDir.y));
    // a bounce band below the horizon, broken into panels, for the walls to pick up
    float low = smoothstep(-0.75, -0.35, vDir.y) * (1.0 - smoothstep(-0.2, 0.0, vDir.y));
    float gaps = smoothstep(0.2, 0.7, sin(atan(vDir.z, vDir.x) * 4.0 + 0.6));
    c += vec3(0.34, 0.33, 0.36) * low * gaps;
    gl_FragColor = vec4(c, 1.0);
  }
`);

const SKY_FRAGMENT = dedent(`
  uniform vec3 uHorizon;
  varying vec3 vDir;
  void main() {
    float y = vDir.y;
    vec3 c = mix(uHorizon, vec3(0.002, 0.002, 0.004), smoothstep(0.0, 0.4, y));
    c += vec3(0.02, 0.01, 0.03) * exp(-abs(y) * 16.0);
    gl_FragColor = vec4(c, 1.0);
  }
`);

const FLOOR_VERTEX = dedent(`
  uniform mat4 textureMatrix;
  varying vec4 vUv;
  varying vec3 vWorld;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main() {
    vUv = textureMatrix * vec4(position, 1.0);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
    #include <logdepthbuf_vertex>
  }
`);

const FLOOR_FRAGMENT = join(
  dedent(`
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform vec3 uFog;
    uniform float uFogDensity;
    uniform vec4 uLight;
    uniform vec3 uLightColor;
    uniform vec4 uWaveA[${WAVES}];
    uniform vec4 uWaveB[${WAVES}];
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <logdepthbuf_pars_fragment>
  `),
  PALETTE_GLSL,
  dedent(`
    float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    void main() {
      #include <logdepthbuf_fragment>
      vec3 viewDir = normalize(cameraPosition - vWorld);
      float fresnel = 0.05 + 0.95 * pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 4.0);
      vec2 p = vWorld.xz;
      float n1 = noise(p * 0.42) + 0.5 * noise(p * 1.35 + 3.1);
      float n2 = noise(p * 0.42 + 11.7) + 0.5 * noise(p * 1.35 + 7.9);
      vec4 uv = vUv;
      uv.xy += (vec2(n1, n2) - 0.75) * 0.01 * uv.w;
      // Soft reflection: a small disc of taps on the mipmapped reflection, biased blurrier.
      vec3 reflection = texture2DProj(tDiffuse, uv, 2.0).rgb * 0.2;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 0.7854 + 0.3;
        vec2 o = vec2(cos(a), sin(a)) * 2.4 * uTexel * uv.w;
        reflection += texture2DProj(tDiffuse, uv + vec4(o, 0.0, 0.0), 2.0).rgb * 0.1;
      }
      vec3 base = vec3(0.006, 0.0055, 0.009) * (0.55 + 0.6 * n1);
      vec3 toLight = uLight.xyz - vWorld;
      vec3 pool = uLightColor * uLight.w * 0.05 / (1.0 + dot(toLight, toLight));
      // Every bloom also runs across the obsidian as a thin ring: iridescent, or magenta for a failure.
      vec3 ripple = vec3(0.0);
      for (int i = 0; i < ${WAVES}; i++) {
        vec4 a = uWaveA[i];
        if (a.w <= 0.0) continue;
        vec4 b = uWaveB[i];
        float front = a.z * b.x;
        float d = length(p - a.xy);
        float fade = 1.0 - clamp(front / b.y, 0.0, 1.0);
        float ring = exp(-pow((d - front) / (b.z * 0.28), 2.0)) * a.w * fade * fade;
        ripple += (b.w < 0.0 ? vec3(1.0, 0.03, 0.36) * 3.2 : bismuthOxide(b.w + d * 0.06)) * ring;
      }
      vec3 outgoing = base + pool + ripple * 0.085 + reflection * mix(0.25, 0.9, fresnel) * color;
      gl_FragColor = vec4(outgoing, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      float viewDistance = length(cameraPosition - vWorld);
      float fog = 1.0 - exp(-uFogDensity * uFogDensity * viewDistance * viewDistance);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, uFog, fog);
    }
  `),
);

/** Point sprites sized in screen pixels; `aSprite` is size, alpha, rotation and hue. */
const SPRITE_VERTEX = dedent(`
  attribute vec4 aSprite;
  uniform float uScale;
  varying vec4 vSprite;
  void main() {
    vSprite = aSprite;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = aSprite.y > 0.0 ? min(aSprite.x * uScale / max(0.1, -view.z), 220.0) : 0.0;
  }
`);

const GLINT_FRAGMENT = join(
  "varying vec4 vSprite;",
  PALETTE_GLSL,
  dedent(`
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float c = cos(vSprite.z), s = sin(vSprite.z);
      p = mat2(c, -s, s, c) * p;
      float r = length(p);
      float core = exp(-r * r * 26.0);
      float rays = exp(-abs(p.x) * 34.0) * exp(-abs(p.y) * 2.6) + exp(-abs(p.y) * 34.0) * exp(-abs(p.x) * 2.6);
      float diagonal = (exp(-abs(p.x + p.y) * 26.0) + exp(-abs(p.x - p.y) * 26.0)) * exp(-r * 4.0) * 0.3;
      float a = (core * 1.4 + rays * 0.75 + diagonal) * vSprite.y * (1.0 - smoothstep(0.8, 1.0, r));
      // a negative hue marks a failure spark: magenta through and through
      vec3 colour = vSprite.w < 0.0 ? vec3(1.0, 0.16, 0.6) : mix(vec3(1.0, 0.97, 0.92), bismuthOxide(vSprite.w), 0.45 * smoothstep(0.0, 0.6, r));
      gl_FragColor = vec4(colour * a, 1.0);
    }
  `),
);

const MOTE_FRAGMENT = join(
  "varying vec4 vSprite;",
  PALETTE_GLSL,
  dedent(`
    void main() {
      vec2 p = gl_PointCoord * 2.0 - 1.0;
      float a = exp(-dot(p, p) * 5.0) * vSprite.y * (1.0 - smoothstep(0.7, 1.0, length(p)));
      gl_FragColor = vec4(mix(vec3(0.9), bismuthOxide(vSprite.w), 0.7) * a, 1.0);
    }
  `),
);

/** Declarations added to the crystal material's vertex shader. */
const CRYSTAL_VERTEX_COMMON = join(
  dedent(`
    #include <common>
    attribute float aInner;
    attribute vec4 aShape;
    attribute vec4 aGlow;
    attribute vec4 aSurface;
    uniform vec4 uWaveA[${WAVES}];
    uniform vec4 uWaveB[${WAVES}];
    varying float vThickness;
    varying float vOxide;
    varying vec3 vGlow;
    varying vec3 vLocal;
    varying vec3 vLocalNormal;
    varying vec3 vScale;
    varying vec3 vAxisX;
    varying vec3 vAxisY;
    varying vec3 vAxisZ;
    varying float vOcclusion;
    varying float vFault;
    varying float vLustre;
    varying float vRoughness;
    varying float vEdgeFlags;
    varying float vRim;
  `),
  PALETTE_GLSL,
);

/** Pulls the inner rim of each frame inward and hands the terrace's surface state to the fragment shader. */
const CRYSTAL_BEGIN_VERTEX = dedent(`
  #include <begin_vertex>
  transformed.xz *= mix(1.0, aShape.x, aInner);
  vLocal = transformed;
  vLocalNormal = objectNormal;
  vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), aShape.x);
  vAxisX = normalize(mat3(modelViewMatrix) * instanceMatrix[0].xyz + 1e-9);
  vAxisY = normalize(mat3(modelViewMatrix) * instanceMatrix[1].xyz + 1e-9);
  vAxisZ = normalize(mat3(modelViewMatrix) * instanceMatrix[2].xyz + 1e-9);
  vFault = aSurface.x;
  vLustre = aSurface.y;
  vRoughness = aSurface.z;
  vEdgeFlags = aSurface.w;
  vRim = (1.0 - abs(objectNormal.y)) * (1.0 - aInner); // 1 on the outer walls only
`);

/** Passing bloom waves thicken each terrace's film and tint it; failure waves light its fault lines. */
const CRYSTAL_PROJECT_VERTEX = dedent(`
  #include <project_vertex>
  {
    vec3 instanceCentre = (modelMatrix * instanceMatrix * vec4(0.0, 0.5, 0.0, 1.0)).xyz;
    float bloom = 0.0;
    vec3 bloomColour = vec3(0.0);
    for (int i = 0; i < ${WAVES}; i++) {
      vec4 a = uWaveA[i];
      if (a.w <= 0.0) continue;
      vec4 b = uWaveB[i];
      float front = a.z * b.x;
      float d = length(instanceCentre.xz - a.xy);
      float fade = 1.0 - clamp(front / b.y, 0.0, 1.0);
      float band = exp(-pow((d - front) / b.z, 2.0)) * a.w * fade * fade;
      if (b.w < 0.0) {
        vFault += band * 0.8; // a failure wave lights the rims of the clusters it crosses
        continue;
      }
      bloom += band;
      bloomColour += bismuthOxide(b.w + d * 0.06 + instanceCentre.y * 0.25) * band;
    }
    // A passing bloom thickens the film for a moment (its colours sweep through the sequence)
    // and adds only a little light of its own.
    vThickness = aShape.y + bloom * 110.0 + aShape.w * 70.0;
    vOxide = aShape.z;
    vGlow = aGlow.rgb + bloomColour * 0.18 + bismuthOxide(aShape.y * 0.004) * aShape.w * 0.12;
    // Terraces deep inside a hopper sit under the rim: their faces see little of the room.
    vOcclusion = mix(1.0 - (1.0 - aGlow.w) * 0.45, aGlow.w, aInner);
  }
`);

const CRYSTAL_FRAGMENT_COMMON = join(
  dedent(`
    #include <common>
    varying float vThickness;
    varying float vOxide;
    varying vec3 vGlow;
    varying vec3 vLocal;
    varying vec3 vLocalNormal;
    varying vec3 vScale;
    varying vec3 vAxisX;
    varying vec3 vAxisY;
    varying vec3 vAxisZ;
    varying float vOcclusion;
    varying float vFault;
    varying float vLustre;
    varying float vRoughness;
    varying float vEdgeFlags;
    varying float vRim;
    uniform float uPixelAngle; // world size of one pixel per unit of view depth
  `),
  THIN_FILM_GLSL,
  dedent(`
    float bevelWidth;
    // A flat chamfer: one bent normal across the whole band, so its highlight is a continuous line
    // a few pixels wide rather than a sub-pixel sliver that only some pixel centres hit.
    float bevelWeight(float d) {
      return 1.0 - smoothstep(0.6, 1.0, d / bevelWidth);
    }
  `),
);

/** The floor's mirror pass clips crystals at the floor, opening their bases: show the inside as dark. */
const CRYSTAL_CLIPPING = dedent(`
  #include <clipping_planes_fragment>
  if (!gl_FrontFacing) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
`);

const CRYSTAL_COLOR = dedent(`
  #include <color_fragment>
  diffuseColor.rgb = mix(vec3(0.5), vec3(0.2, 0.03, 0.12), vOxide);
`);

const CRYSTAL_ROUGHNESS = dedent(`
  #include <roughnessmap_fragment>
  roughnessFactor = mix(vRoughness, 0.48, vOxide);
`);

const CRYSTAL_METALNESS = dedent(`
  #include <metalnessmap_fragment>
  metalnessFactor = mix(1.0, 0.5, vOxide);
`);

/**
 * A thin bevel on every convex edge: the normal rolls over toward the neighbouring face, so edges catch the
 * softboxes as crisp highlights. Distances are measured in world units.
 */
const CRYSTAL_NORMAL = dedent(`
  #include <normal_fragment_begin>
  float crystalEdge = 0.0;
  {
    // At least ~2.5 pixels wide at this depth, so the highlight is a smooth line, not stair-stepped dots.
    bevelWidth = max(0.018, 2.5 * vViewPosition.z * uPixelAngle);
    vec3 p = vLocal;
    vec3 ln = vLocalNormal;
    float sx = vScale.x;
    float sy = vScale.y;
    float inner = vScale.z;
    float cap = step(0.5, abs(ln.y));
    float alongX = step(abs(p.z), abs(p.x));
    float m = mix(abs(p.z), abs(p.x), alongX);
    vec3 capAxis = mix(vAxisZ * sign(p.z), vAxisX * sign(p.x), alongX);
    float wallX = step(0.5, abs(ln.x));
    float lateral = mix(abs(p.x), abs(p.z), wallX);
    vec3 lateralAxis = mix(vAxisX * sign(p.x), vAxisZ * sign(p.z), wallX);
    float outerWall = step(0.0, dot(ln.xz, p.xz));
    // Only exposed edges get a bevel: an outer top edge tucked under a wider terrace is a
    // concave corner, while the overhang's lower edge is convex.
    float topCap = step(0.5, ln.y);
    float bottomCap = step(0.5, -ln.y);
    float topOpen = mod(vEdgeFlags, 2.0);
    float bottomOpen = step(1.5, vEdgeFlags);
    float eOuter = bevelWeight((1.0 - m) * sx) * (topCap * topOpen + bottomCap * bottomOpen);
    float eInner = bevelWeight(max(0.0, m - inner) * sx) * step(0.02, inner) * topCap;
    float eTop = bevelWeight((1.0 - p.y) * sy) * mix(1.0, topOpen, outerWall);
    float eBottom = bevelWeight(p.y * sy) * outerWall * bottomOpen;
    float eCorner = bevelWeight((1.0 - lateral) * sx) * outerWall;
    vec3 bend = cap * (capAxis * (eOuter - eInner))
      + (1.0 - cap) * (vAxisY * (eTop - eBottom) + lateralAxis * eCorner);
    crystalEdge = clamp(cap * max(eOuter, eInner) + (1.0 - cap) * max(max(eTop, eBottom), eCorner), 0.0, 1.0);
    normal = normalize(normal + bend * 0.6);
  }
`);

/** The oxide is uneven: it thickens toward edges and drifts across each face in bands, so one face can run gold to magenta to blue. */
const CRYSTAL_LIGHTS = dedent(`
  #include <lights_physical_fragment>
  {
    float cos0 = clamp(dot(normal, normalize(vViewPosition)), 0.03, 1.0);
    float band = 34.0 * (vLocal.x * 0.8 - vLocal.z * 0.6) + 26.0 * vLocal.y;
    vec3 film = thinFilm(max(8.0, vThickness + band + crystalEdge * 18.0), cos0);
    vec3 tarnish = vec3(0.14, 0.035, 0.1);
    material.specularColor = mix(film, tarnish, vOxide);
    material.specularF90 = mix(max(film.r, max(film.g, film.b)), 0.35, vOxide);
    // the rounded bevel spreads its highlight instead of sparkling pixel by pixel
    material.roughness = max(material.roughness, crystalEdge * 0.3);
  }
`);

/** Failure glow traces the chamfered edges as magenta fault lines, with a fainter wash on the walls. */
const CRYSTAL_EMISSIVE = dedent(`
  #include <emissivemap_fragment>
  totalEmissiveRadiance += vGlow;
  totalEmissiveRadiance += vec3(1.0, 0.03, 0.36) * vFault * (0.03 + 0.1 * vRim + 1.1 * crystalEdge);
`);

const CRYSTAL_LIGHTS_END = dedent(`
  #include <lights_fragment_end>
  reflectedLight.indirectSpecular *= mix(vOcclusion, 1.0, crystalEdge * 0.6) * vLustre;
  reflectedLight.indirectDiffuse *= vOcclusion * vLustre;
  reflectedLight.directSpecular *= mix(1.0, vOcclusion, 0.6) * vLustre;
`);

/** Every GLSL source of the crystal bed. The `CRYSTAL_*` chunks replace the named three.js includes. */
export const CRYSTAL_SHADERS = {
  directionVertex: DIRECTION_VERTEX,
  roomFragment: ROOM_FRAGMENT,
  skyFragment: SKY_FRAGMENT,
  floorVertex: FLOOR_VERTEX,
  floorFragment: FLOOR_FRAGMENT,
  spriteVertex: SPRITE_VERTEX,
  glintFragment: GLINT_FRAGMENT,
  moteFragment: MOTE_FRAGMENT,
  crystalVertex: {
    "#include <common>": CRYSTAL_VERTEX_COMMON,
    "#include <begin_vertex>": CRYSTAL_BEGIN_VERTEX,
    "#include <project_vertex>": CRYSTAL_PROJECT_VERTEX,
  },
  crystalFragment: {
    "#include <common>": CRYSTAL_FRAGMENT_COMMON,
    "#include <clipping_planes_fragment>": CRYSTAL_CLIPPING,
    "#include <color_fragment>": CRYSTAL_COLOR,
    "#include <roughnessmap_fragment>": CRYSTAL_ROUGHNESS,
    "#include <metalnessmap_fragment>": CRYSTAL_METALNESS,
    "#include <normal_fragment_begin>": CRYSTAL_NORMAL,
    "#include <lights_physical_fragment>": CRYSTAL_LIGHTS,
    "#include <emissivemap_fragment>": CRYSTAL_EMISSIVE,
    "#include <lights_fragment_end>": CRYSTAL_LIGHTS_END,
  },
};
