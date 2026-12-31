export interface Preset {
  id: string;
  name: string;
  desc: string;
  gradientColors: [string, string];
  /** Detailed DI colorist look brief used for Gemini AI Image Grade mode */
  aiLookPrompt: string;
  defaultParams?: Partial<GradeParams>;
}

export interface ProcessingState {
  isProcessing: boolean;
  stage: string;
  progress: number; // 0 to 100
}

export interface ColorStats {
  mean: [number, number, number];
  std: [number, number, number];
}

export interface ImageProfile {
  /** 10th percentile luminance (0 to 1, sRGB display scale) */
  p10: number;
  /** Median luminance (0 to 1, sRGB display scale) */
  p50: number;
  /** 90th percentile luminance (0 to 1, sRGB display scale) */
  p90: number;
  /** Fraction of pixels near pure black (luma <= 0.025) */
  shadowClipRatio: number;
  /** Fraction of pixels near pure white (luma >= 0.975) */
  highlightClipRatio: number;
  /** Average red-blue balance (-1 cool to +1 warm) */
  warmthCast: number;
  /** Average green-magenta balance (-1 magenta to +1 green) */
  tintCast: number;
  /** Conservative EV exposure trim recommendation (-0.45 to +0.55) */
  recommendedExposure: number;
  /** Conservative look/LUT blend strength (0.65 to 0.90) */
  recommendedStrength: number;
  /** Short human-readable summary of the source frame */
  summary: string;
  /** Mean HSV-style saturation of midtone pixels (0 to 1) */
  meanSaturation: number;
  /** Red-blue balance in shadow pixels (-1 cool to +1 warm) */
  shadowWarmth: number;
  /** Green-magenta balance in shadow pixels (-1 magenta to +1 green) */
  shadowTintCast: number;
  /** Red-blue balance in highlight pixels (-1 cool to +1 warm) */
  highlightWarmth: number;
  /** Green-magenta balance in highlight pixels (-1 magenta to +1 green) */
  highlightTintCast: number;
  /** Fraction of pixels detected as skin tone (0 to 1) */
  skinRatio: number;
}

export interface CubeLut {
  id: string;
  title: string;
  fileName: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Packed RGB float values, length = size^3 * 3, R fastest then G then B */
  data: Float32Array;
}

export type BalanceMode = 'auto' | 'full';

export type KeyTestStatus =
  | 'idle'
  | 'testing'
  | 'connected'
  | 'invalid'
  | 'quota'
  | 'error';

export interface GradeParams {
  // Primary CDL (applied in linear space)
  lift: [number, number, number];
  gamma: [number, number, number];
  gain: [number, number, number];

  // Basic
  exposure: number; // EV stops
  saturation: number;
  temperature: number; // -0.25 cool to +0.25 warm
  tint: number; // -0.25 magenta to +0.25 green

  // Cinematic / Filmic Ops
  contrast: number; // Log-pivot contrast intensity
  vignette: number; // Subtle lens falloff
  grain: number; // Deterministic film grain amount
  crosstalk: number; // Tight film dye coupling (0.0 to 1.0)
  satRolloff: number; // Highlight desaturation (0.0 to 1.0)

  // Split Toning (display-referred chroma added by luminance mask)
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];

  // Hue-selective saturation multipliers: [warm red/orange, green, blue/cyan]
  selectiveSat: [number, number, number];
  // Saturation applied to detected skin tones (1 = unchanged)
  skinSat: number;
  // Display-space contrast S-curve pivot (0.35 to 0.55)
  contrastPivot: number;

  // Statistical Match
  targetStats?: ColorStats | null;
  sourceStats?: ColorStats | null;
  mix: number; // Statistical transfer strength (0 to 1)

  // Overall look/LUT blend & deterministic grain seed
  mixStrength: number; // 0 to 1 (Auto-Balanced 0.65-0.90 vs Full 1.0)
  grainSeed: number;

  // Optional 3D LUT (.cube)
  lut?: CubeLut | null;
}

export type AiGradeTarget =
  | {
      kind: 'preset';
      preset: Preset;
    }
  | {
      kind: 'reference';
      refBase64: string;
    };