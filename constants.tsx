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
    desc: 'Steel-teal shadows, pale overcast highlights, restrained amber warmth.',
    gradientColors: ['#13404c', '#d8823c'],
    aiLookPrompt:
      'Film stock: Kodak Vision3 500T printed onto Kodak 2383 theatrical print stock, matched to Tenet / Hoyte van Hoytema frames. Crisp S-curve contrast with anchored steel-teal shadows (green-leaning, never neon blue) and preserved shadow texture. Pale overcast highlights with soft rolloff and restrained amber warmth in practicals and yellows. Earthy backgrounds desaturate; greens/cyans carry the cast. Skin-tone protection: clean, true skin across light and dark tones, shielded from teal contamination. Tight, subtle 65mm/35mm grain.',
    // Fitted 2026-12-31 to measured color stats from four Tenet reference
    // frames supplied by Zain (title-text area excluded; shadow/mid/highlight
    // band colors, hue-sector saturation, black/white points), validated by
    // simulating the shipped pipeline on a patch chart: RMSE vs frame-derived
    // targets 0.064 -> 0.027. Full Strength applies this faithfully;
    // Auto-Balanced compensates casts already in the image.
    defaultParams: {
      lift: [-0.018, 0.006, 0.014],
      gamma: [0.98, 1.01, 1.04],
      gain: [1.00, 0.99, 0.94],
      exposure: -0.07,
      saturation: 0.86,
      temperature: 0.035,
      tint: 0.06,
      contrast: 0.36,
      contrastPivot: 0.44,
      vignette: 0.22,
      grain: 0.22,
      crosstalk: 0.36,
      satRolloff: 0.32,
      shadowTint: [0.0, 0.06, 0.055],
      highlightTint: [0.05, 0.09, 0.0],
      selectiveSat: [0.92, 0.88, 0.84],
      skinSat: 0.93,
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
    desc: 'Charcoal-teal noir, lifted open blacks, amber practical highlights.',
    gradientColors: ['#14161a', '#7c2424'],
    aiLookPrompt:
      'Film stock: Desaturated silver-retention / bleach-bypass 35mm print emulation matched to The Batman (2022) / Greig Fraser frames. Very dark noir exposure with lifted, open charcoal-teal blacks (detail legible, never crushed) and cyan-leaning shadows. Amber/crimson practicals stay rich against the teal ambient; highlights roll off softly with halation feel, no stark clipping. Skin pale and desaturated with warmth preserved, never chalky gray or harsh red. Heavy authentic dark-scene grain and vignette.',
    // Fitted 2026-12-31 to measured color stats from four The Batman reference
    // frames supplied by Zain (shadow/mid/highlight band colors, hue-sector
    // saturation, black/white points), validated by simulating the shipped
    // pipeline on a patch chart: RMSE vs frame-derived targets 0.079 -> 0.040.
    // Full Strength applies this faithfully; Auto-Balanced compensates casts
    // already in the image.
    defaultParams: {
      lift: [0.012, 0.036, 0.040],
      gamma: [0.92, 0.96, 1.00],
      gain: [0.96, 0.96, 0.94],
      exposure: -0.28,
      saturation: 0.74,
      temperature: 0.01,
      tint: 0.075,
      contrast: 0.40,
      contrastPivot: 0.45,
      vignette: 0.44,
      grain: 0.58,
      crosstalk: 0.42,
      satRolloff: 0.62,
      shadowTint: [0.0, 0.07, 0.08],
      highlightTint: [0.06, 0.08, 0.0],
      selectiveSat: [1.05, 0.72, 0.60],
      skinSat: 0.85,
      mixStrength: 1.0,
    },
  },
  {
    id: 'golden_hour',
    name: 'Golden Hour',
    desc: 'Peach-gold sunset glow, espresso shadows, warm-neutral whites.',
    gradientColors: ['#7f3b19', '#e6b85c'],
    aiLookPrompt:
      'Film stock: Kodak Portra 400 / Vision3 250D emulation matched to golden-hour sunset reference frames. Peach-gold/orange sky highlights with soft halation rolloff, warm espresso silhouette shadows with lifted detail, low dreamy contrast. White clothing stays warm gray, never yellow; skin glows golden with natural undertones and no red clipping. Greens/blues mute toward warm olive/slate. Very fine, clean organic grain.',
    // Fitted 2026-12-31 to measured color stats from four golden-hour sunset
    // reference frames supplied by Zain, moderated so neutrals/skin do not go
    // more yellow than the frames (white shirt reads warm gray); validated by
    // simulating the shipped pipeline on a patch chart: RMSE vs frame-derived
    // targets 0.079 -> 0.060. Full Strength applies this faithfully;
    // Auto-Balanced compensates warmth already in the image.
    defaultParams: {
      lift: [0.014, 0.016, 0.010],
      gamma: [1.06, 1.01, 0.96],
      gain: [1.10, 0.99, 0.90],
      exposure: -0.02,
      saturation: 0.95,
      temperature: 0.12,
      tint: 0.0,
      contrast: 0.04,
      contrastPivot: 0.50,
      vignette: 0.22,
      grain: 0.18,
      crosstalk: 0.42,
      satRolloff: 0.58,
      shadowTint: [0.03, 0.02, 0.0],
      highlightTint: [0.15, 0.085, 0.0],
      selectiveSat: [0.96, 0.78, 0.66],
      skinSat: 0.98,
      mixStrength: 1.0,
    },
  },
];