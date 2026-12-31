import { CubeLut, GradeParams } from '../types';
import { packLutToRgba8 } from './lutParser';

/**
 * Deterministic numeric hash for seeding procedural grain per image + look
 * instead of shifting with saturation or animation timers.
 */
export function computeGrainSeed(width: number, height: number, lookId: string): number {
  let h = 2166136261;
  const key = `${width}x${height}:${lookId}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000 + 0.137;
}

const SHARED_COLOR_MATH = `
  const vec3 LUMA_COEFF = vec3(0.2126, 0.7152, 0.0722);

  float luminance(vec3 c) {
    return dot(c, LUMA_COEFF);
  }

  // Standard IEC 61966-2-1 sRGB -> Linear decode
  vec3 srgbToLinear(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    vec3 lo = c / 12.92;
    vec3 hi = pow(max((c + 0.055) / 1.055, vec3(0.00001)), vec3(2.4));
    return mix(hi, lo, step(c, vec3(0.04045)));
  }

  // Standard IEC 61966-2-1 Linear -> sRGB encode
  vec3 linearToSrgb(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    vec3 lo = c * 12.92;
    vec3 hi = 1.055 * pow(max(c, vec3(0.00001)), vec3(1.0 / 2.4)) - 0.055;
    return mix(hi, lo, step(c, vec3(0.0031308)));
  }

  // Deterministic high-frequency hash for grain
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  // Multiplicative white balance preserves pure blacks and behaves naturally in linear light.
  // Moderate scaling: temperature/tint stack with CDL gain and split toning, so
  // aggressive multipliers here are what used to clip reds and turn neutrals orange/teal.
  vec3 adjustWhiteBalance(vec3 color, float temp, float tint) {
    float rMul = clamp(1.0 + temp * 0.5, 0.78, 1.28);
    float bMul = clamp(1.0 - temp * 0.5, 0.78, 1.28);
    float gMul = clamp(1.0 + tint * 0.35, 0.82, 1.22);
    vec3 wb = vec3(rMul, gMul, bMul);
    float norm = dot(wb, LUMA_COEFF);
    return color * (wb / max(norm, 0.001));
  }

  // Tight skin-tone detection in display (sRGB) space. The previous linear-space
  // detector matched almost any warm pixel (sand, wood, warm highlights), which
  // shielded exactly the areas a desaturating preset needed to affect.
  float detectSkin(vec3 d) {
    float mx = max(d.r, max(d.g, d.b));
    float mn = min(d.r, min(d.g, d.b));
    float sat = mx > 0.0 ? (mx - mn) / max(mx, 0.001) : 0.0;
    float order = smoothstep(0.02, 0.10, d.r - d.g) * smoothstep(0.01, 0.08, d.g - d.b);
    float spread = 1.0 - smoothstep(0.28, 0.45, d.r - d.b);
    float satRange = smoothstep(0.08, 0.25, sat) * (1.0 - smoothstep(0.55, 0.75, sat));
    float lumRange = smoothstep(0.15, 0.30, mx) * (1.0 - smoothstep(0.92, 1.0, mx));
    return clamp(order * spread * satRange * lumRange, 0.0, 1.0);
  }

  // Display-referred split toning: luminance-masked chroma addition.
  // The old linear-space version multiplied shadows by up to 1.4x and added a
  // 0.34x linear offset, which turned neutral grays teal/green/orange and
  // exploded measured saturation on dark frames. Adding zero-luma chroma in
  // display space tints shadows/highlights without shifting exposure.
  vec3 applySplitToning(vec3 d, vec3 shadowTint, vec3 highlightTint, float skin) {
    float lum = luminance(d);
    float shadowMask = (1.0 - lum) * (1.0 - lum) * smoothstep(0.0, 0.07, lum);
    float highlightMask = lum * lum * (1.0 - smoothstep(0.90, 1.0, lum) * 0.6);

    vec3 shChroma = shadowTint - vec3(luminance(shadowTint));
    vec3 hiChroma = highlightTint - vec3(luminance(highlightTint));
    // Keep green/blue contamination off skin; warm chroma stays.
    float shield = 1.0 - skin * 0.6;
    if (shChroma.g > 0.0) shChroma.g *= shield;
    if (shChroma.b > 0.0) shChroma.b *= shield;
    if (hiChroma.g > 0.0) hiChroma.g *= shield;
    if (hiChroma.b > 0.0) hiChroma.b *= shield;

    return clamp(d + shChroma * shadowMask * 0.7 + hiChroma * highlightMask * 0.6, 0.0, 1.0);
  }

  float hueBand(float h, float center, float width) {
    float dist = min(abs(h - center), 1.0 - abs(h - center));
    return clamp(1.0 - dist / width, 0.0, 1.0);
  }

  // Normalized hue-sector weights: x = warm red/orange/yellow, y = green, z = blue/cyan.
  vec3 hueWeights(vec3 d) {
    float mx = max(d.r, max(d.g, d.b));
    float mn = min(d.r, min(d.g, d.b));
    float df = max(mx - mn, 0.00001);
    float h;
    if (mx == d.r) h = mod((d.g - d.b) / df, 6.0);
    else if (mx == d.g) h = (d.b - d.r) / df + 2.0;
    else h = (d.r - d.g) / df + 4.0;
    h /= 6.0;
    float warm = max(hueBand(h, 0.0, 0.14), hueBand(h, 0.09, 0.10) * 0.8);
    float green = hueBand(h, 0.33, 0.16);
    float blue = max(hueBand(h, 0.58, 0.16), hueBand(h, 0.75, 0.12) * 0.7);
    float total = max(warm + green + blue, 0.00001);
    return vec3(warm, green, blue) / total;
  }

  // Global + hue-selective saturation in display space, with highlight
  // desaturation (satRolloff) and a dedicated skin saturation target.
  // Saturating in linear light exaggerated chroma on dark pixels.
  vec3 applySaturation(vec3 d, float saturation, vec3 selectiveSat, float skinSat, float satRolloff, float skin) {
    float lum = luminance(d);
    vec3 w = hueWeights(d);
    float hueFactor = dot(w, selectiveSat);
    float satEff = saturation * hueFactor * (1.0 - smoothstep(0.65, 1.0, lum) * satRolloff * 0.45);
    satEff = mix(satEff, skinSat, skin * 0.8);
    return clamp(vec3(lum) + (d - vec3(lum)) * satEff, 0.0, 1.0);
  }

  // Display-space contrast S-curve around a pivot. Replaces the stacked
  // log-pivot contrast + filmic toe + ACES shoulder, which together crushed
  // shadows (up to 65% near-black on dark frames) and desaturated highlights.
  vec3 applyContrastCurve(vec3 d, float contrast, float pivot) {
    vec3 t = clamp(d - pivot + 0.5, 0.0, 1.0);
    vec3 curve = clamp(vec3(pivot - 0.5) + t * t * (3.0 - 2.0 * t), 0.0, 1.0);
    return mix(d, curve, clamp(contrast * 0.62, 0.0, 0.6));
  }

  // Gentle highlight shoulder so bright channels roll off instead of clipping.
  vec3 applyHighlightShoulder(vec3 d, float satRolloff) {
    float lum = luminance(d);
    return d - smoothstep(0.78, 1.0, lum) * max(d - 0.86, vec3(0.0)) * satRolloff * 0.5;
  }

  // Film dye crosstalk. Amount is applied once (the old code scaled by amount
  // twice, making the control nearly inert).
  vec3 applyCrosstalk(vec3 color, float amount) {
    float k = clamp(amount, 0.0, 1.0) * 0.06;
    vec3 mixed;
    mixed.r = color.r * (1.0 - k) + color.g * k * 0.7 + color.b * k * 0.3;
    mixed.g = color.g * (1.0 - k) + color.r * k * 0.5 + color.b * k * 0.5;
    mixed.b = color.b * (1.0 - k) + color.g * k * 0.6 + color.r * k * 0.4;
    return mix(color, mixed, clamp(amount, 0.0, 1.0));
  }
`;

// JS equivalents for Canvas 2D software fallback when WebGL is completely unavailable
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampRange = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const srgbToLin = (c: number): number => {
  const v = clamp01(c);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
const linToSrgb = (c: number): number => {
  const v = clamp01(c);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
};
const sampleLutCpu = (
  lut: CubeLut,
  rIn: number,
  gIn: number,
  bIn: number
): [number, number, number] => {
  const n = lut.size;
  const maxIdx = n - 1;
  const rn = clamp01((rIn - lut.domainMin[0]) / Math.max(lut.domainMax[0] - lut.domainMin[0], 1e-4)) * maxIdx;
  const gn = clamp01((gIn - lut.domainMin[1]) / Math.max(lut.domainMax[1] - lut.domainMin[1], 1e-4)) * maxIdx;
  const bn = clamp01((bIn - lut.domainMin[2]) / Math.max(lut.domainMax[2] - lut.domainMin[2], 1e-4)) * maxIdx;

  const r0 = Math.floor(rn);
  const g0 = Math.floor(gn);
  const b0 = Math.floor(bn);
  const r1 = Math.min(r0 + 1, maxIdx);
  const g1 = Math.min(g0 + 1, maxIdx);
  const b1 = Math.min(b0 + 1, maxIdx);
  const tr = rn - r0;
  const tg = gn - g0;
  const tb = bn - b0;

  const at = (r: number, g: number, b: number, c: number) =>
    lut.data[(b * n * n + g * n + r) * 3 + c];

  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const c000 = at(r0, g0, b0, c);
    const c100 = at(r1, g0, b0, c);
    const c010 = at(r0, g1, b0, c);
    const c110 = at(r1, g1, b0, c);
    const c001 = at(r0, g0, b1, c);
    const c101 = at(r1, g0, b1, c);
    const c011 = at(r0, g1, b1, c);
    const c111 = at(r1, g1, b1, c);
    const c00 = c000 + (c100 - c000) * tr;
    const c10 = c010 + (c110 - c010) * tr;
    const c01 = c001 + (c101 - c001) * tr;
    const c11 = c011 + (c111 - c011) * tr;
    const c0 = c00 + (c10 - c00) * tg;
    const c1 = c01 + (c11 - c01) * tg;
    out[c] = c0 + (c1 - c0) * tb;
  }
  return out;
};
const hash12Cpu = (px: number, py: number): number => {
  let x = (px * 0.1031) % 1;
  let y = (py * 0.1031) % 1;
  let z = (px * 0.1031) % 1;
  if (x < 0) x += 1;
  if (y < 0) y += 1;
  if (z < 0) z += 1;
  const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
  const f = ((x + d) + (y + d)) * (z + d);
  const res = f % 1;
  return res < 0 ? res + 1 : res;
};

type BackendMode = 'webgl2' | 'webgl1' | '2d';

export class WebGLRenderer {
  private outputCanvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private mode: BackendMode = '2d';
  private program: WebGLProgram | null = null;
  private imageTexture: WebGLTexture | null = null;
  private defaultLutTexture: WebGLTexture | null = null;
  private lutTexture: WebGLTexture | null = null;
  private loadedLutId: string | null = null;
  private width = 0;
  private height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.outputCanvas = canvas;

    // 1. Try WebGL2 (native TEXTURE_3D LUT support)
    if (this.tryInitWebGL('webgl2', canvas)) {
      this.mode = 'webgl2';
      return;
    }

    // 2. Try WebGL1 on a fresh canvas (avoids locked context state if WebGL2 failed shader link)
    const fallbackGlCanvas = document.createElement('canvas');
    if (this.tryInitWebGL('webgl', fallbackGlCanvas) || this.tryInitWebGL('experimental-webgl', fallbackGlCanvas)) {
      this.outputCanvas = fallbackGlCanvas;
      this.mode = 'webgl1';
      return;
    }

    // 3. Always-working Canvas 2D software fallback with identical linear-light math
    const fallback2dCanvas = document.createElement('canvas');
    const ctx = fallback2dCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize any graphics context.');
    }
    this.outputCanvas = fallback2dCanvas;
    this.ctx2d = ctx;
    this.mode = '2d';
  }

  public get backendName(): string {
    return this.mode === 'webgl2'
      ? 'WebGL2'
      : this.mode === 'webgl1'
      ? 'WebGL1'
      : 'Software 2D';
  }

  public toDataURL(type = 'image/jpeg', quality = 0.95): string {
    return this.outputCanvas.toDataURL(type, quality);
  }

  private tryInitWebGL(
    contextId: 'webgl2' | 'webgl' | 'experimental-webgl',
    canvas: HTMLCanvasElement
  ): boolean {
    let ctx: RenderingContext | null = null;
    try {
      ctx = canvas.getContext(contextId, {
        preserveDrawingBuffer: true,
        premultipliedAlpha: false,
      });
    } catch {
      return false;
    }

    if (!ctx) return false;
    const isWebGL2 = contextId === 'webgl2';
    this.gl = ctx as WebGLRenderingContext | WebGL2RenderingContext;
    this.outputCanvas = canvas;

    try {
      this.initShaders(isWebGL2);
      this.initDefaultLutTexture(isWebGL2);
      return true;
    } catch (err) {
      console.warn(`${contextId} shader setup failed, trying fallback:`, err);
      this.gl = null;
      this.program = null;
      return false;
    }
  }

  private initShaders(isWebGL2: boolean) {
    if (!this.gl) throw new Error('Missing GL context');

    // Note: #version 300 es MUST start at line 1, column 1 with zero leading whitespace.
    const vsSource = isWebGL2
      ? `#version 300 es
in vec2 position;
in vec2 texCoord;
out vec2 vTexCoord;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
  vTexCoord = texCoord;
}`
      : `attribute vec2 position;
attribute vec2 texCoord;
varying vec2 vTexCoord;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
  vTexCoord = texCoord;
}`;

    const lutSamplingHelper = isWebGL2
      ? `uniform sampler3D u_lut3d;
vec3 sampleLut(vec3 srgbColor, float lutSize, vec3 dMin, vec3 dMax) {
  vec3 norm = clamp((srgbColor - dMin) / max(dMax - dMin, vec3(0.0001)), 0.0, 1.0);
  vec3 coord = (norm * (lutSize - 1.0) + 0.5) / lutSize;
  return texture(u_lut3d, coord).rgb;
}`
      : `uniform sampler2D u_lut2d;
vec3 sampleLut(vec3 srgbColor, float lutSize, vec3 dMin, vec3 dMax) {
  vec3 norm = clamp((srgbColor - dMin) / max(dMax - dMin, vec3(0.0001)), 0.0, 1.0);
  float slice = norm.b * (lutSize - 1.0);
  float slice0 = floor(slice);
  float slice1 = min(slice0 + 1.0, lutSize - 1.0);
  float t = slice - slice0;

  float atlasWidth = lutSize * lutSize;
  float uBase = (norm.r * (lutSize - 1.0) + 0.5) / atlasWidth;
  float u0 = uBase + slice0 / lutSize;
  float u1 = uBase + slice1 / lutSize;
  float v = (norm.g * (lutSize - 1.0) + 0.5) / lutSize;

  vec3 c0 = texture2D(u_lut2d, vec2(u0, v)).rgb;
  vec3 c1 = texture2D(u_lut2d, vec2(u1, v)).rgb;
  return mix(c0, c1, t);
}`;

    const highpSupport = this.gl.getShaderPrecisionFormat(
      this.gl.FRAGMENT_SHADER,
      this.gl.HIGH_FLOAT
    );
    const floatPrec = highpSupport && highpSupport.precision > 0 ? 'highp' : 'mediump';

    const fsHeader = isWebGL2
      ? `#version 300 es
precision ${floatPrec} float;
precision lowp sampler3D;
in vec2 vTexCoord;
out vec4 outColor;
#define SAMPLE_TEX(tex, uv) texture(tex, uv)`
      : `precision ${floatPrec} float;
varying vec2 vTexCoord;
#define SAMPLE_TEX(tex, uv) texture2D(tex, uv)`;

    const fsOutput = isWebGL2
      ? `outColor = vec4(clamp(displayColor, 0.0, 1.0), texColor.a);`
      : `gl_FragColor = vec4(clamp(displayColor, 0.0, 1.0), texColor.a);`;

    // Starts directly with fsHeader so #version 300 es is on line 1, column 1
    const fsSource = `${fsHeader}

uniform sampler2D u_image;
uniform vec2 u_resolution;

uniform vec3 u_src_mean;
uniform vec3 u_src_std;
uniform vec3 u_tgt_mean;
uniform vec3 u_tgt_std;
uniform float u_mix_stats;

uniform vec3 u_lift;
uniform vec3 u_gamma;
uniform vec3 u_gain;
uniform float u_exposure;
uniform float u_saturation;
uniform float u_temperature;
uniform float u_tint;

uniform float u_contrast;
uniform float u_vignette;
uniform float u_grain;
uniform float u_grain_seed;
uniform float u_crosstalk;
uniform float u_sat_rolloff;

uniform vec3 u_shadow_tint;
uniform vec3 u_highlight_tint;
uniform vec3 u_selective_sat;
uniform float u_skin_sat;
uniform float u_contrast_pivot;

uniform float u_has_lut;
uniform float u_lut_size;
uniform vec3 u_lut_domain_min;
uniform vec3 u_lut_domain_max;

uniform float u_look_mix;

${SHARED_COLOR_MATH}
${lutSamplingHelper}

void main() {
  vec4 texColor = SAMPLE_TEX(u_image, vTexCoord);

  // 1. Decode sRGB -> Linear working space
  vec3 baseLinear = srgbToLinear(texColor.rgb);

  // 2. Apply auto-exposure trim to baseline so Auto-Balanced retains exposure correction
  vec3 exposedBase = max(baseLinear * exp2(u_exposure), vec3(0.0));
  vec3 color = exposedBase;

  // 3. Statistical reference match (linear domain, clamped ratios avoid clipping/noise)
  if (u_mix_stats > 0.001) {
    vec3 ratio = clamp(u_tgt_std / max(u_src_std, vec3(0.015)), vec3(0.45), vec3(2.15));
    vec3 statsColor = max((color - u_src_mean) * ratio + u_tgt_mean, vec3(0.0));
    color = mix(color, statsColor, clamp(u_mix_stats, 0.0, 1.0));
  }

  // 4. Tightened dye crosstalk (linear)
  if (u_crosstalk > 0.001) {
    color = applyCrosstalk(color, u_crosstalk);
  }

  // 5. Multiplicative white balance (linear)
  if (abs(u_temperature) > 0.0005 || abs(u_tint) > 0.0005) {
    color = adjustWhiteBalance(color, u_temperature, u_tint);
  }

  // 6. Calibrated CDL (Slope / Offset / Power in linear, shadow-weighted lift).
  // Lift is scaled gently: at the old 0.52 factor a -0.03 lift erased every
  // shadow below ~13% display brightness before contrast even ran.
  float preLum = luminance(color);
  float liftMask = 1.0 - smoothstep(0.0, 0.4, preLum);
  color = max(color * u_gain + u_lift * 0.10 * liftMask, vec3(0.00001));
  color = pow(color, 1.0 / clamp(u_gamma, vec3(0.45), vec3(2.2)));

  // 7. Encode to display space; split toning, saturation and contrast below
  // are display-referred so their strength matches what the eye sees.
  vec3 display = linearToSrgb(clamp(color, 0.0, 1.0));
  vec3 baseDisplay = linearToSrgb(clamp(exposedBase, 0.0, 1.0));

  if (u_has_lut > 0.5) {
    // 8a. Optional .cube 3D LUT controls the look in display sRGB domain.
    display = clamp(sampleLut(display, u_lut_size, u_lut_domain_min, u_lut_domain_max), 0.0, 1.0);
  } else {
    // 8b. Cinematic split toning + hue-selective saturation + contrast curve.
    float skin = detectSkin(display);
    display = applySplitToning(display, u_shadow_tint, u_highlight_tint, skin);
    display = applySaturation(display, u_saturation, u_selective_sat, u_skin_sat, u_sat_rolloff, skin);
    if (abs(u_contrast) > 0.001) {
      display = applyContrastCurve(display, u_contrast, u_contrast_pivot);
    }
    display = applyHighlightShoulder(display, u_sat_rolloff);
  }

  // 9. Blend full look against exposure-trimmed neutral base (display space)
  vec3 displayColor = mix(baseDisplay, display, clamp(u_look_mix, 0.0, 1.0));

  // 10. Subtle lens vignette in display space
  if (u_vignette > 0.001) {
    vec2 centered = (vTexCoord - 0.5) * 1.4142135;
    float dist2 = dot(centered, centered);
    float vig = 1.0 - clamp(dist2 * u_vignette * 0.35, 0.0, 0.45);
    displayColor *= mix(1.0, vig, clamp(u_look_mix, 0.35, 1.0));
  }

  // 11. Deterministic film grain, masked to midtones
  if (u_grain > 0.001) {
    float displayLum = luminance(displayColor);
    float grainMask = smoothstep(0.03, 0.24, displayLum) * (1.0 - smoothstep(0.76, 0.97, displayLum));
    vec2 grainCoord = floor(vTexCoord * u_resolution) + vec2(u_grain_seed * 173.1, u_grain_seed * 97.7);
    float g1 = hash12(grainCoord) - 0.5;
    float g2 = hash12(grainCoord * 0.5 + 19.3) - 0.5;
    float organicNoise = (g1 * 0.72 + g2 * 0.28) * 0.09;
    displayColor += vec3(organicNoise) * u_grain * grainMask * clamp(u_look_mix, 0.4, 1.0);
  }

  ${fsOutput}
}`;

    const vs = this.compileShader(this.gl.VERTEX_SHADER, vsSource);
    const fs = this.compileShader(this.gl.FRAGMENT_SHADER, fsSource);

    if (!vs || !fs) {
      throw new Error('Shader compilation failed.');
    }

    const program = this.gl.createProgram();
    if (!program) {
      throw new Error('Could not create WebGL program.');
    }

    this.gl.attachShader(program, vs);
    this.gl.attachShader(program, fs);
    this.gl.linkProgram(program);

    if (!this.gl.getProgramParameter(program, this.gl.LINK_STATUS)) {
      const log = this.gl.getProgramInfoLog(program);
      this.gl.deleteProgram(program);
      throw new Error(`Shader link failed: ${log}`);
    }

    this.program = program;
    this.gl.useProgram(this.program);
    this.setupBuffers();
  }

  private compileShader(type: number, source: string) {
    if (!this.gl) return null;
    const shader = this.gl.createShader(type);
    if (!shader) return null;
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      console.error('Shader compile failed:', this.gl.getShaderInfoLog(shader));
      this.gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private setupBuffers() {
    if (!this.gl || !this.program) return;

    const vertices = new Float32Array([
      -1.0, -1.0, 0.0, 1.0,
       1.0, -1.0, 1.0, 1.0,
      -1.0,  1.0, 0.0, 0.0,
       1.0,  1.0, 1.0, 0.0,
    ]);

    const vbuffer = this.gl.createBuffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, vbuffer);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, vertices, this.gl.STATIC_DRAW);

    const posLoc = this.gl.getAttribLocation(this.program, 'position');
    const texLoc = this.gl.getAttribLocation(this.program, 'texCoord');

    this.gl.vertexAttribPointer(posLoc, 2, this.gl.FLOAT, false, 4 * 4, 0);
    this.gl.enableVertexAttribArray(posLoc);

    this.gl.vertexAttribPointer(texLoc, 2, this.gl.FLOAT, false, 4 * 4, 2 * 4);
    this.gl.enableVertexAttribArray(texLoc);
  }

  private initDefaultLutTexture(isWebGL2: boolean) {
    if (!this.gl) return;
    const texture = this.gl.createTexture();
    if (!texture) return;

    // 2x2x2 identity LUT (8 RGBA pixels) so unit 1 always holds a valid, complete
    // TEXTURE_3D (WebGL2) or TEXTURE_2D (WebGL1) matching the shader's sampler type.
    const identity = new Uint8Array([
      0, 0, 0, 255,     255, 0, 0, 255,
      0, 255, 0, 255,   255, 255, 0, 255,
      0, 0, 255, 255,   255, 0, 255, 255,
      0, 255, 255, 255, 255, 255, 255, 255,
    ]);

    this.gl.pixelStorei(this.gl.UNPACK_ALIGNMENT, 1);
    this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, false);
    this.gl.activeTexture(this.gl.TEXTURE1);

    if (isWebGL2) {
      const gl2 = this.gl as WebGL2RenderingContext;
      gl2.bindTexture(gl2.TEXTURE_3D, texture);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_WRAP_R, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
      gl2.texImage3D(
        gl2.TEXTURE_3D,
        0,
        gl2.RGBA,
        2,
        2,
        2,
        0,
        gl2.RGBA,
        gl2.UNSIGNED_BYTE,
        identity
      );
    } else {
      // 4x2 2D strip atlas for 2^3 identity LUT
      const atlas = new Uint8Array([
        0, 0, 0, 255,   255, 0, 0, 255,   0, 0, 255, 255,   255, 0, 255, 255,
        0, 255, 0, 255, 255, 255, 0, 255, 0, 255, 255, 255, 255, 255, 255, 255,
      ]);
      this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
      this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
      this.gl.texImage2D(
        this.gl.TEXTURE_2D,
        0,
        this.gl.RGBA,
        4,
        2,
        0,
        this.gl.RGBA,
        this.gl.UNSIGNED_BYTE,
        atlas
      );
    }

    this.defaultLutTexture = texture;
  }

  private ensureLutTexture(lut: CubeLut) {
    if (!this.gl) return;
    if (this.lutTexture && this.loadedLutId === lut.id) return;

    if (this.lutTexture) {
      this.gl.deleteTexture(this.lutTexture);
      this.lutTexture = null;
    }

    const rgba = packLutToRgba8(lut);
    const texture = this.gl.createTexture();
    if (!texture) return;

    if (this.mode === 'webgl2') {
      const gl2 = this.gl as WebGL2RenderingContext;
      gl2.activeTexture(gl2.TEXTURE1);
      gl2.bindTexture(gl2.TEXTURE_3D, texture);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_WRAP_S, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_WRAP_T, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_WRAP_R, gl2.CLAMP_TO_EDGE);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_MIN_FILTER, gl2.LINEAR);
      gl2.texParameteri(gl2.TEXTURE_3D, gl2.TEXTURE_MAG_FILTER, gl2.LINEAR);
      gl2.texImage3D(
        gl2.TEXTURE_3D,
        0,
        gl2.RGBA,
        lut.size,
        lut.size,
        lut.size,
        0,
        gl2.RGBA,
        gl2.UNSIGNED_BYTE,
        rgba
      );
    } else {
      const n = lut.size;
      const atlasWidth = n * n;
      const atlas = new Uint8Array(atlasWidth * n * 4);
      for (let b = 0; b < n; b++) {
        for (let g = 0; g < n; g++) {
          for (let r = 0; r < n; r++) {
            const srcIdx = (b * n * n + g * n + r) * 4;
            const dstIdx = (g * atlasWidth + b * n + r) * 4;
            atlas[dstIdx] = rgba[srcIdx];
            atlas[dstIdx + 1] = rgba[srcIdx + 1];
            atlas[dstIdx + 2] = rgba[srcIdx + 2];
            atlas[dstIdx + 3] = 255;
          }
        }
      }

      const gl1 = this.gl;
      gl1.activeTexture(gl1.TEXTURE1);
      gl1.bindTexture(gl1.TEXTURE_2D, texture);
      gl1.texParameteri(gl1.TEXTURE_2D, gl1.TEXTURE_WRAP_S, gl1.CLAMP_TO_EDGE);
      gl1.texParameteri(gl1.TEXTURE_2D, gl1.TEXTURE_WRAP_T, gl1.CLAMP_TO_EDGE);
      gl1.texParameteri(gl1.TEXTURE_2D, gl1.TEXTURE_MIN_FILTER, gl1.LINEAR);
      gl1.texParameteri(gl1.TEXTURE_2D, gl1.TEXTURE_MAG_FILTER, gl1.LINEAR);
      gl1.texImage2D(
        gl1.TEXTURE_2D,
        0,
        gl1.RGBA,
        atlasWidth,
        n,
        0,
        gl1.RGBA,
        gl1.UNSIGNED_BYTE,
        atlas
      );
    }

    this.lutTexture = texture;
    this.loadedLutId = lut.id;
  }

  public render(image: HTMLImageElement, params: GradeParams) {
    const targetW = image.naturalWidth || image.width;
    const targetH = image.naturalHeight || image.height;
    if (targetW === 0 || targetH === 0) return;

    if (this.mode === '2d' || !this.gl || !this.program) {
      this.renderSoftware2D(image, targetW, targetH, params);
      return;
    }

    if (this.width !== targetW || this.height !== targetH) {
      this.width = targetW;
      this.height = targetH;
      this.outputCanvas.width = this.width;
      this.outputCanvas.height = this.height;
      this.gl.viewport(0, 0, this.width, this.height);
    }

    // Drain any prior GL error before drawing
    while (this.gl.getError() !== this.gl.NO_ERROR) {
      // clear queue
    }

    this.gl.useProgram(this.program);
    this.gl.pixelStorei(this.gl.UNPACK_ALIGNMENT, 1);
    this.gl.pixelStorei(this.gl.UNPACK_FLIP_Y_WEBGL, false);

    if (!this.imageTexture) {
      this.imageTexture = this.gl.createTexture();
    }
    this.gl.activeTexture(this.gl.TEXTURE0);
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.imageTexture);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
    this.gl.texImage2D(
      this.gl.TEXTURE_2D,
      0,
      this.gl.RGBA,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      image
    );

    const uLoc = (name: string) => this.gl!.getUniformLocation(this.program!, name);
    this.gl.uniform1i(uLoc('u_image'), 0);
    this.gl.uniform2f(uLoc('u_resolution'), this.width, this.height);

    // Always bind unit 1 to a valid LUT texture and explicitly assign its uniform
    // so sampler2D (unit 0) and sampler3D (unit 1) never collide in WebGL2.
    this.gl.activeTexture(this.gl.TEXTURE1);
    if (params.lut) {
      this.ensureLutTexture(params.lut);
      if (this.mode === 'webgl2') {
        const gl2 = this.gl as WebGL2RenderingContext;
        gl2.bindTexture(gl2.TEXTURE_3D, this.lutTexture);
        this.gl.uniform1i(uLoc('u_lut3d'), 1);
      } else {
        this.gl.bindTexture(this.gl.TEXTURE_2D, this.lutTexture);
        this.gl.uniform1i(uLoc('u_lut2d'), 1);
      }
      this.gl.uniform1f(uLoc('u_has_lut'), 1.0);
      this.gl.uniform1f(uLoc('u_lut_size'), params.lut.size);
      this.gl.uniform3fv(uLoc('u_lut_domain_min'), params.lut.domainMin);
      this.gl.uniform3fv(uLoc('u_lut_domain_max'), params.lut.domainMax);
    } else {
      if (this.mode === 'webgl2') {
        const gl2 = this.gl as WebGL2RenderingContext;
        gl2.bindTexture(gl2.TEXTURE_3D, this.defaultLutTexture);
        this.gl.uniform1i(uLoc('u_lut3d'), 1);
      } else {
        this.gl.bindTexture(this.gl.TEXTURE_2D, this.defaultLutTexture);
        this.gl.uniform1i(uLoc('u_lut2d'), 1);
      }
      this.gl.uniform1f(uLoc('u_has_lut'), 0.0);
      this.gl.uniform1f(uLoc('u_lut_size'), 2.0);
      this.gl.uniform3fv(uLoc('u_lut_domain_min'), [0, 0, 0]);
      this.gl.uniform3fv(uLoc('u_lut_domain_max'), [1, 1, 1]);
    }

    const srcMean = params.sourceStats?.mean || [0.214, 0.214, 0.214];
    const srcStd = params.sourceStats?.std || [0.18, 0.18, 0.18];
    const tgtMean = params.targetStats?.mean || srcMean;
    const tgtStd = params.targetStats?.std || srcStd;

    this.gl.uniform3fv(uLoc('u_src_mean'), srcMean);
    this.gl.uniform3fv(uLoc('u_src_std'), srcStd);
    this.gl.uniform3fv(uLoc('u_tgt_mean'), tgtMean);
    this.gl.uniform3fv(uLoc('u_tgt_std'), tgtStd);
    this.gl.uniform1f(uLoc('u_mix_stats'), params.mix);

    this.gl.uniform3fv(uLoc('u_lift'), params.lift);
    this.gl.uniform3fv(uLoc('u_gamma'), params.gamma);
    this.gl.uniform3fv(uLoc('u_gain'), params.gain);
    this.gl.uniform1f(uLoc('u_exposure'), params.exposure);
    this.gl.uniform1f(uLoc('u_saturation'), params.saturation);
    this.gl.uniform1f(uLoc('u_temperature'), params.temperature);
    this.gl.uniform1f(uLoc('u_tint'), params.tint);

    this.gl.uniform1f(uLoc('u_contrast'), params.contrast);
    this.gl.uniform1f(uLoc('u_vignette'), params.vignette);
    this.gl.uniform1f(uLoc('u_grain'), params.grain);
    this.gl.uniform1f(uLoc('u_grain_seed'), params.grainSeed);
    this.gl.uniform1f(uLoc('u_crosstalk'), params.crosstalk);
    this.gl.uniform1f(uLoc('u_sat_rolloff'), params.satRolloff);

    this.gl.uniform3fv(uLoc('u_shadow_tint'), params.shadowTint);
    this.gl.uniform3fv(uLoc('u_highlight_tint'), params.highlightTint);
    this.gl.uniform3fv(uLoc('u_selective_sat'), params.selectiveSat ?? [1, 1, 1]);
    this.gl.uniform1f(uLoc('u_skin_sat'), params.skinSat ?? 1);
    this.gl.uniform1f(uLoc('u_contrast_pivot'), params.contrastPivot ?? 0.5);
    this.gl.uniform1f(uLoc('u_look_mix'), params.mixStrength);

    this.gl.clearColor(0, 0, 0, 1);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4);

    // If a driver reports a GL error during draw, transparently switch to the 2D fallback
    const glErr = this.gl.getError();
    if (glErr !== this.gl.NO_ERROR) {
      console.warn('WebGL draw error, falling back to Canvas 2D:', glErr);
      const fallbackCanvas = document.createElement('canvas');
      const ctx = fallbackCanvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        this.outputCanvas = fallbackCanvas;
        this.ctx2d = ctx;
        this.mode = '2d';
        this.gl = null;
        this.renderSoftware2D(image, targetW, targetH, params);
      }
    }
  }

  private renderSoftware2D(
    image: HTMLImageElement,
    width: number,
    height: number,
    params: GradeParams
  ) {
    if (!this.ctx2d) {
      this.ctx2d = this.outputCanvas.getContext('2d', { willReadFrequently: true });
    }
    const ctx = this.ctx2d;
    if (!ctx) return;

    this.width = width;
    this.height = height;
    this.outputCanvas.width = width;
    this.outputCanvas.height = height;

    ctx.drawImage(image, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;

    const expMul = Math.pow(2, params.exposure);
    const srcMean = params.sourceStats?.mean || [0.214, 0.214, 0.214];
    const srcStd = params.sourceStats?.std || [0.18, 0.18, 0.18];
    const tgtMean = params.targetStats?.mean || srcMean;
    const tgtStd = params.targetStats?.std || srcStd;
    const ratioR = clampRange(tgtStd[0] / Math.max(srcStd[0], 0.015), 0.45, 2.15);
    const ratioG = clampRange(tgtStd[1] / Math.max(srcStd[1], 0.015), 0.45, 2.15);
    const ratioB = clampRange(tgtStd[2] / Math.max(srcStd[2], 0.015), 0.45, 2.15);
    const mixStats = clamp01(params.mix);
    const useStats = mixStats > 0.001;

    const kCross = clamp01(params.crosstalk) * 0.06;
    const crossAmt = clamp01(params.crosstalk);
    const rMul = clampRange(1 + params.temperature * 0.5, 0.78, 1.28);
    const bMul = clampRange(1 - params.temperature * 0.5, 0.78, 1.28);
    const gMul = clampRange(1 + params.tint * 0.35, 0.82, 1.22);
    const wbNorm = Math.max(0.2126 * rMul + 0.7152 * gMul + 0.0722 * bMul, 0.001);
    const wbR = rMul / wbNorm;
    const wbG = gMul / wbNorm;
    const wbB = bMul / wbNorm;
    const useWb = Math.abs(params.temperature) > 0.0005 || Math.abs(params.tint) > 0.0005;

    const shLuma = 0.2126 * params.shadowTint[0] + 0.7152 * params.shadowTint[1] + 0.0722 * params.shadowTint[2];
    const shCR = params.shadowTint[0] - shLuma;
    const shCG = params.shadowTint[1] - shLuma;
    const shCB = params.shadowTint[2] - shLuma;
    const hiLuma = 0.2126 * params.highlightTint[0] + 0.7152 * params.highlightTint[1] + 0.0722 * params.highlightTint[2];
    const hiCR = params.highlightTint[0] - hiLuma;
    const hiCG = params.highlightTint[1] - hiLuma;
    const hiCB = params.highlightTint[2] - hiLuma;
    const selSat = params.selectiveSat ?? [1, 1, 1];
    const skinSat = params.skinSat ?? 1;
    const contrastPivot = params.contrastPivot ?? 0.5;
    const contrastBlend = clampRange(params.contrast * 0.62, 0, 0.6);

    const invGR = 1 / clampRange(params.gamma[0], 0.45, 2.2);
    const invGG = 1 / clampRange(params.gamma[1], 0.45, 2.2);
    const invGB = 1 / clampRange(params.gamma[2], 0.45, 2.2);
    const useContrast = Math.abs(params.contrast) > 0.001;
    const lookMix = clamp01(params.mixStrength);
    const vigLookMix = clampRange(lookMix, 0.35, 1);
    const grainLookMix = clampRange(lookMix, 0.4, 1);
    const seedX = params.grainSeed * 173.1;
    const seedY = params.grainSeed * 97.7;

    for (let y = 0; y < height; y++) {
      const cy = (y / height - 0.5) * 1.4142135;
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const br = srgbToLin(data[idx] / 255);
        const bg = srgbToLin(data[idx + 1] / 255);
        const bb = srgbToLin(data[idx + 2] / 255);

        const er = Math.max(br * expMul, 0);
        const eg = Math.max(bg * expMul, 0);
        const eb = Math.max(bb * expMul, 0);

        let r = er;
        let g = eg;
        let b = eb;

        if (useStats) {
          const sr = Math.max((r - srcMean[0]) * ratioR + tgtMean[0], 0);
          const sg = Math.max((g - srcMean[1]) * ratioG + tgtMean[1], 0);
          const sb = Math.max((b - srcMean[2]) * ratioB + tgtMean[2], 0);
          r += (sr - r) * mixStats;
          g += (sg - g) * mixStats;
          b += (sb - b) * mixStats;
        }

        if (crossAmt > 0.001) {
          const mr = r * (1 - kCross) + g * kCross * 0.7 + b * kCross * 0.3;
          const mg = g * (1 - kCross) + r * kCross * 0.5 + b * kCross * 0.5;
          const mb = b * (1 - kCross) + g * kCross * 0.6 + r * kCross * 0.4;
          r += (mr - r) * crossAmt;
          g += (mg - g) * crossAmt;
          b += (mb - b) * crossAmt;
        }

        if (useWb) {
          r *= wbR;
          g *= wbG;
          b *= wbB;
        }

        const preLum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const liftMask = (1 - smoothstep(0.0, 0.4, preLum)) * 0.10;
        r = Math.pow(Math.max(r * params.gain[0] + params.lift[0] * liftMask, 1e-5), invGR);
        g = Math.pow(Math.max(g * params.gain[1] + params.lift[1] * liftMask, 1e-5), invGG);
        b = Math.pow(Math.max(b * params.gain[2] + params.lift[2] * liftMask, 1e-5), invGB);

        // Display-referred look ops (identical math to the GLSL shader)
        let dr = linToSrgb(r);
        let dg = linToSrgb(g);
        let db = linToSrgb(b);
        const baseDr = linToSrgb(er);
        const baseDg = linToSrgb(eg);
        const baseDb = linToSrgb(eb);

        if (params.lut) {
          const [lr, lg, lb] = sampleLutCpu(params.lut, dr, dg, db);
          dr = clamp01(lr);
          dg = clamp01(lg);
          db = clamp01(lb);
        } else {
          const mx = Math.max(dr, dg, db);
          const mn = Math.min(dr, dg, db);
          const sat0 = mx > 0 ? (mx - mn) / Math.max(mx, 0.001) : 0;
          const skin = clamp01(
            smoothstep(0.02, 0.10, dr - dg) *
              smoothstep(0.01, 0.08, dg - db) *
              (1 - smoothstep(0.28, 0.45, dr - db)) *
              smoothstep(0.08, 0.25, sat0) *
              (1 - smoothstep(0.55, 0.75, sat0)) *
              smoothstep(0.15, 0.30, mx) *
              (1 - smoothstep(0.92, 1.0, mx))
          );
          const shield = 1 - skin * 0.6;
          const lum0 = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
          const shMask = (1 - lum0) * (1 - lum0) * smoothstep(0, 0.07, lum0) * 0.7;
          const hiMask = lum0 * lum0 * (1 - smoothstep(0.9, 1.0, lum0) * 0.6) * 0.6;
          dr = clamp01(dr + shCR * shMask + hiCR * hiMask);
          dg = clamp01(dg + (shCG > 0 ? shCG * shield : shCG) * shMask + (hiCG > 0 ? hiCG * shield : hiCG) * hiMask);
          db = clamp01(db + (shCB > 0 ? shCB * shield : shCB) * shMask + (hiCB > 0 ? hiCB * shield : hiCB) * hiMask);

          const lum1 = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
          const mx1 = Math.max(dr, dg, db);
          const mn1 = Math.min(dr, dg, db);
          const df = Math.max(mx1 - mn1, 1e-5);
          let hue: number;
          if (mx1 === dr) hue = (((dg - db) / df) % 6 + 6) % 6;
          else if (mx1 === dg) hue = (db - dr) / df + 2;
          else hue = (dr - dg) / df + 4;
          hue /= 6;
          const band = (center: number, width: number) => {
            const dist = Math.min(Math.abs(hue - center), 1 - Math.abs(hue - center));
            return clamp01(1 - dist / width);
          };
          const wWarm = Math.max(band(0, 0.14), band(0.09, 0.10) * 0.8);
          const wGreen = band(0.33, 0.16);
          const wBlue = Math.max(band(0.58, 0.16), band(0.75, 0.12) * 0.7);
          const wTot = Math.max(wWarm + wGreen + wBlue, 1e-5);
          const hueFactor = (wWarm * selSat[0] + wGreen * selSat[1] + wBlue * selSat[2]) / wTot;
          let satEff =
            params.saturation * hueFactor *
            (1 - smoothstep(0.65, 1.0, lum1) * params.satRolloff * 0.45);
          satEff += (skinSat - satEff) * skin * 0.8;
          dr = clamp01(lum1 + (dr - lum1) * satEff);
          dg = clamp01(lum1 + (dg - lum1) * satEff);
          db = clamp01(lum1 + (db - lum1) * satEff);

          if (useContrast) {
            const curve = (v: number) => {
              const t = clamp01(v - contrastPivot + 0.5);
              return clamp01(contrastPivot - 0.5 + t * t * (3 - 2 * t));
            };
            dr += (curve(dr) - dr) * contrastBlend;
            dg += (curve(dg) - dg) * contrastBlend;
            db += (curve(db) - db) * contrastBlend;
          }

          const lum2 = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
          const shoulder = smoothstep(0.78, 1.0, lum2) * params.satRolloff * 0.5;
          dr -= shoulder * Math.max(dr - 0.86, 0);
          dg -= shoulder * Math.max(dg - 0.86, 0);
          db -= shoulder * Math.max(db - 0.86, 0);
        }

        dr = baseDr + (dr - baseDr) * lookMix;
        dg = baseDg + (dg - baseDg) * lookMix;
        db = baseDb + (db - baseDb) * lookMix;

        if (params.vignette > 0.001) {
          const cx = (x / width - 0.5) * 1.4142135;
          const dist2 = cx * cx + cy * cy;
          const vig = 1 - clampRange(dist2 * params.vignette * 0.35, 0, 0.45);
          const vMul = 1 + (vig - 1) * vigLookMix;
          dr *= vMul;
          dg *= vMul;
          db *= vMul;
        }

        if (params.grain > 0.001) {
          const dl = 0.2126 * dr + 0.7152 * dg + 0.0722 * db;
          const gm = smoothstep(0.03, 0.24, dl) * (1 - smoothstep(0.76, 0.97, dl));
          const gx = x + seedX;
          const gy = y + seedY;
          const g1 = hash12Cpu(gx, gy) - 0.5;
          const g2 = hash12Cpu(gx * 0.5 + 19.3, gy * 0.5 + 19.3) - 0.5;
          const n = (g1 * 0.72 + g2 * 0.28) * 0.09 * params.grain * gm * grainLookMix;
          dr += n;
          dg += n;
          db += n;
        }

        data[idx] = Math.round(clamp01(dr) * 255);
        data[idx + 1] = Math.round(clamp01(dg) * 255);
        data[idx + 2] = Math.round(clamp01(db) * 255);
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }
}