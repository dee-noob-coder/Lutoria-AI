import { Preset } from './types';

// Cinematic presets recalibrated 2026-12-31 (v2) for the corrected display-referred
// grading pipeline: hue-selective saturation + luminance-masked split toning carry the
// movie character, CDL/WB stay moderate so neutrals and skin remain believable, and
// near-full mixStrength keeps Auto-Balanced from diluting the look.
// Each preset also includes a detailed DI colorist brief for AI Image Grade mode.
export const PRESETS: Preset[] = [
  {
    id: 'dune_arrakis',
    name: 'Dune (Arrakis)',
    desc: 'Muted ochre sand, creamy dusty highlights, slate-teal cloak shadows.',
    gradientColors: ['#b58f58', '#42565e'],
    aiLookPrompt:
      'Film stock: Kodak Vision3 50D / large-format print emulation matched to Dune (2021/2024) Arrakis frames. Muted ochre and dusty-gold palette: warm sand midtones and creamy desaturated highlights with soft rolloff and no clean white point. Shadow tint: slate-teal cloak shadows with lifted detail (no crushed blacks), while neutrals stay believable rather than orange. Greens and blues desaturate toward olive and slate (ignore VFX-blue eyes). Skin-tone protection: faces natural, sun-warmed and slightly desaturated, never yellow or muddy. Fine organic large-format grain.',
    // Fitted 2026-12-31 to measured color stats from four Dune reference
    // frames supplied by Zain (shadow/mid/highlight band colors, hue-sector
    // saturation, black/white points), validated by simulating the shipped
    // pipeline on a patch chart: RMSE vs frame-derived targets 0.058 -> 0.034.
    // Full Strength applies this faithfully; Auto-Balanced compensates warmth
    // already in the image so ochre does not double up.
    defaultParams: {
      lift: [-0.013, 0.006, 0.024],
      gamma: [1.06, 1.01, 0.93],
      gain: [1.11, 0.96, 0.86],
      exposure: -0.11,
      saturation: 0.86,
      temperature: 0.145,
      tint: 0.01,
      contrast: 0.16,
      contrastPivot: 0.44,
      vignette: 0.28,
      grain: 0.30,
      crosstalk: 0.50,
      satRolloff: 0.50,
      shadowTint: [0.0, 0.07, 0.13],
      highlightTint: [0.17, 0.105, 0.0],
      selectiveSat: [0.80, 0.50, 0.64],
      skinSat: 0.97,
      mixStrength: 1.0,
    },
  },
  {
    id: 'nolan_classic',
    name: 'Tenet',
    desc: 'Clean steel shadows, restrained amber warmth, crisp 35mm contrast.',
    gradientColors: ['#13404c', '#d8823c'],
    aiLookPrompt:
      'Film stock: Kodak Vision3 500T printed onto Kodak 2383 theatrical print stock, inspired by Tenet / Hoyte van Hoytema IMAX cinematography. Crisp S-curve 35mm contrast with anchored dark neutrals and rich midtone separation. Shadow tint: clean, disciplined steel-teal / cool blue shadows with preserved shadow texture. Highlight rolloff: natural filmic shoulder with restrained warm tungsten/amber highlights (never clipped white or neon orange). Skin-tone protection: keep skin tones clean, luminous, and true-to-life, shielded from teal shadow contamination. Tight, subtle 65mm/35mm grain.',
    defaultParams: {
      lift: [-0.012, -0.002, 0.01],
      gamma: [0.99, 1.0, 1.01],
      gain: [1.04, 1.01, 0.95],
      exposure: 0,
      saturation: 1.06,
      temperature: 0.02,
      tint: 0.0,
      contrast: 0.38,
      contrastPivot: 0.46,
      vignette: 0.20,
      grain: 0.20,
      crosstalk: 0.22,
      satRolloff: 0.35,
      shadowTint: [0.0, 0.06, 0.11],
      highlightTint: [0.10, 0.06, 0.0],
      selectiveSat: [1.0, 0.80, 1.0],
      skinSat: 1.0,
      mixStrength: 1.0,
    },
  },
  {
    id: 'joker_2019',
    name: 'Joker',
    desc: 'Teal-green shadows, mustard tungsten warmth, gritty lifted blacks.',
    gradientColors: ['#1d3a34', '#c98a2d'],
    aiLookPrompt:
      'Film stock: Push-processed Kodak Vision3 500T photochemical print emulation matched to Joker (2019) bathroom/hallway frames. Deep but lifted teal-green blacks with visible shadow detail (never crushed), green-leaning midtones and pale cool-green whites, no clean white point. Warm hues stay rich: mustard/ochre and tungsten practicals keep strong saturation against the teal ambient. Blues desaturate toward petrol cyan. Skin and white makeup stay pale and believable with warmth preserved under the green cast—never neon green or jaundiced. Pronounced organic celluloid grain.',
    // Fitted 2026-12-31 to measured color stats from four Joker (2019) reference
    // frames supplied by Zain (shadow/mid/highlight band colors, hue-sector
    // saturation, black/white points), validated by simulating the shipped
    // pipeline on a patch chart: RMSE vs frame-derived targets 0.080 -> 0.027.
    // Full Strength applies this faithfully; Auto-Balanced compensates casts
    // already in the image so green does not double up.
    defaultParams: {
      lift: [-0.006, 0.016, 0.014],
      gamma: [0.92, 1.02, 1.04],
      gain: [0.89, 1.00, 0.82],
      exposure: -0.28,
      saturation: 0.96,
      temperature: 0.06,
      tint: 0.08,
      contrast: 0.26,
      contrastPivot: 0.50,
      vignette: 0.36,
      grain: 0.55,
      crosstalk: 0.42,
      satRolloff: 0.44,
      shadowTint: [0.0, 0.07, 0.045],
      highlightTint: [0.01, 0.10, 0.055],
      selectiveSat: [0.92, 0.85, 0.58],
      skinSat: 0.90,
      mixStrength: 1.0,
    },
  },
  {
    id: 'the_batman',
    name: 'The Batman',
    desc: 'Moody gothic noir with open charcoal blacks and subdued crimson highs.',
    gradientColors: ['#14161a', '#7c2424'],
    aiLookPrompt:
      'Film stock: Desaturated silver-retention / bleach-bypass 35mm print emulation inspired by The Batman (2022) / Greig Fraser cinematography. Deep, dramatic noir contrast while keeping dark charcoal blacks open with legible texture. Shadow tint: cool charcoal-navy shadows with gentle dark-room vignette. Highlight rolloff: subdued, slightly moody amber-crimson / rust-tinted specular highlights with compressed shoulder (no stark digital clipping). Skin-tone protection: keep faces realistic and slightly subdued in saturation with natural warmth rather than chalky gray or harsh red. Pronounced, authentic dark-scene film grain.',
    defaultParams: {
      lift: [0.012, 0.01, 0.02],
      gamma: [0.96, 0.95, 0.97],
      gain: [1.06, 0.95, 0.93],
      exposure: -0.10,
      saturation: 0.62,
      temperature: -0.01,
      tint: -0.02,
      contrast: 0.44,
      contrastPivot: 0.44,
      vignette: 0.40,
      grain: 0.52,
      crosstalk: 0.25,
      satRolloff: 0.65,
      shadowTint: [0.0, 0.025, 0.08],
      highlightTint: [0.11, 0.02, 0.0],
      selectiveSat: [1.05, 0.50, 0.70],
      skinSat: 0.90,
      mixStrength: 1.0,
    },
  },
  {
    id: 'golden_hour',
    name: 'Golden Hour',
    desc: 'Soft late-afternoon warmth, natural skin tones, smooth sunlit rolloff.',
    gradientColors: ['#7f3b19', '#e6b85c'],
    aiLookPrompt:
      'Film stock: Kodak Portra 400 / Vision3 250D daylight emulation bathed in late-afternoon golden sunlight. Low-to-moderate dreamy contrast with luminous open midtones. Shadow tint: gentle warm espresso-amber shadows (avoid muddy orange). Highlight rolloff: ultra-smooth, silky sunlit peach-gold specular rolloff with preserved highlight texture and zero clipping. Skin-tone protection: flattering, healthy, glowing golden skin tones with accurate natural undertones and zero red clipping. Very fine, clean organic grain.',
    defaultParams: {
      lift: [0.008, 0.002, -0.006],
      gamma: [1.03, 1.01, 0.97],
      gain: [1.05, 1.02, 0.94],
      exposure: 0.05,
      saturation: 1.04,
      temperature: 0.06,
      tint: -0.01,
      contrast: 0.10,
      contrastPivot: 0.50,
      vignette: 0.20,
      grain: 0.16,
      crosstalk: 0.28,
      satRolloff: 0.60,
      shadowTint: [0.03, 0.015, 0.0],
      highlightTint: [0.08, 0.045, 0.0],
      selectiveSat: [1.0, 0.85, 0.70],
      skinSat: 0.98,
      mixStrength: 1.0,
    },
  },
];