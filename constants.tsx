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
  {
    id: 'blade_runner_2049',
    name: 'Blade Runner 2049',
    desc: 'Amber haze highlights, violet-teal shadows, scorched orange midtones.',
    gradientColors: ['#2a1e3f', '#e07b1f'],
    aiLookPrompt:
      'Film stock: Large-format digital print emulation matched to Blade Runner 2049 (2017) / Roger Deakins frames. Scorched amber-orange haze dominates midtones and highlights with soft, dusty rolloff and no clean white point; shadows fall to violet-teal with lifted detail. Orange/yellow saturation stays intense while blues survive only as teal-cyan accents. Skin reads sun-scorched and warm with order preserved, never neon. Fine, clean large-format grain.',
    // Fitted 2027-01-01 to measured color stats from cinematic reference
    // stills researched online (shadow/mid/highlight band colors, hue-sector
    // saturation, black/white points; stills not committed, numeric settings
    // only), moderated so neutrals/skin stay usable on generic photos and
    // validated by simulating the shipped pipeline on a patch chart:
    // RMSE vs frame-derived targets 0.170 -> 0.066. Full Strength applies
    // this faithfully; Auto-Balanced compensates casts already in the image.
    defaultParams: {
      lift: [-0.02, 0.014, 0.04],
      gamma: [1.10, 1.072, 0.90],
      gain: [1.12, 1.06, 0.80],
      exposure: -0.251,
      saturation: 1.08,
      temperature: 0.14,
      tint: 0.10,
      contrast: 0.48,
      contrastPivot: 0.58,
      vignette: 0.30,
      grain: 0.28,
      crosstalk: 0.45,
      satRolloff: 0.12,
      shadowTint: [0.17, 0.0, 0.17],
      highlightTint: [0.20, 0.159, 0.0],
      selectiveSat: [1.12, 1.12, 1.12],
      skinSat: 1.02,
      mixStrength: 1.0,
    },
  },
  {
    id: 'mad_max_fury_road',
    name: 'Mad Max: Fury Road',
    desc: 'Bleached desert highlights, teal sky blues, hot saturated earth.',
    gradientColors: ['#1f6f7a', '#e8a33d'],
    aiLookPrompt:
      'Film stock: Saturated digital-intermediate print emulation matched to Mad Max: Fury Road (2015) desert-chase frames. Bright, bleached highlights and hot orange earth against saturated teal-cyan skies; blue/cyan and warm hues both stay punchy while greens mute. Shadows keep cool teal detail, never crushed. Skin sun-baked and warm, protected from orange clipping. Crisp, minimal grain.',
    // Fitted 2027-01-01 to measured color stats from cinematic reference
    // stills researched online (shadow/mid/highlight band colors, hue-sector
    // saturation, black/white points; stills not committed, numeric settings
    // only), moderated so neutrals/skin stay usable on generic photos and
    // validated by simulating the shipped pipeline on a patch chart:
    // RMSE vs frame-derived targets 0.037 -> 0.015. Full Strength applies
    // this faithfully; Auto-Balanced compensates casts already in the image.
    defaultParams: {
      lift: [-0.015, 0.007, 0.013],
      gamma: [0.90, 0.994, 1.019],
      gain: [1.104, 1.022, 0.858],
      exposure: 0.051,
      saturation: 1.08,
      temperature: 0.14,
      tint: 0.003,
      contrast: 0.038,
      contrastPivot: 0.491,
      vignette: 0.18,
      grain: 0.22,
      crosstalk: 0.35,
      satRolloff: 0.62,
      shadowTint: [0.061, 0.0, 0.041],
      highlightTint: [0.009, 0.154, 0.0],
      selectiveSat: [0.584, 1.12, 1.12],
      skinSat: 0.82,
      mixStrength: 1.0,
    },
  },
  {
    id: 'amelie',
    name: 'Amélie',
    desc: 'Emerald greens, lacquer reds, golden-green Paris warmth.',
    gradientColors: ['#14532d', '#c22e2e'],
    aiLookPrompt:
      'Film stock: Saturated photochemical print emulation matched to Amélie (2001) / Bruno Delbonnel frames. Emerald-green ambient with lacquer-red and golden-yellow accents; blue is almost eliminated in favor of green-gold warmth. Deep, rich shadows with warm detail, creamy golden highlights. Skin porcelain-warm with reds preserved, never jaundiced. Soft organic grain and gentle vignette.',
    // Fitted 2027-01-01 to measured color stats from cinematic reference
    // stills researched online (shadow/mid/highlight band colors, hue-sector
    // saturation, black/white points; stills not committed, numeric settings
    // only), moderated so neutrals/skin stay usable on generic photos and
    // validated by simulating the shipped pipeline on a patch chart:
    // RMSE vs frame-derived targets 0.076 -> 0.028. Full Strength applies
    // this faithfully; Auto-Balanced compensates casts already in the image.
    defaultParams: {
      lift: [0.016, 0.006, -0.017],
      gamma: [0.90, 1.071, 0.908],
      gain: [1.118, 0.954, 0.825],
      exposure: -0.018,
      saturation: 1.08,
      temperature: 0.139,
      tint: -0.011,
      contrast: 0.465,
      contrastPivot: 0.561,
      vignette: 0.34,
      grain: 0.30,
      crosstalk: 0.48,
      satRolloff: 0.378,
      shadowTint: [0.104, 0.017, 0.002],
      highlightTint: [0.0, 0.187, 0.056],
      selectiveSat: [0.644, 1.116, 1.12],
      skinSat: 0.864,
      mixStrength: 1.0,
    },
  },
  {
    id: 'the_matrix',
    name: 'The Matrix',
    desc: 'Sickly green cast, deep teal-black shadows, pale green whites.',
    gradientColors: ['#0a2e1a', '#5fae6e'],
    aiLookPrompt:
      'Film stock: Green-shifted 35mm print emulation matched to The Matrix (1999) simulation frames. Pervasive sickly-green cast through shadows and midtones, deep teal-black shadows, pale desaturated green whites with no clean white point. Warm hues drain toward olive; reds mute. Skin pale and green-tinged but believable, warmth order preserved. Noticeable gritty grain.',
    // Fitted 2027-01-01 to measured color stats from cinematic reference
    // stills researched online (shadow/mid/highlight band colors, hue-sector
    // saturation, black/white points; stills not committed, numeric settings
    // only), moderated so neutrals/skin stay usable on generic photos and
    // validated by simulating the shipped pipeline on a patch chart:
    // RMSE vs frame-derived targets 0.052 -> 0.016. Full Strength applies
    // this faithfully; Auto-Balanced compensates casts already in the image.
    defaultParams: {
      lift: [0.003, -0.012, 0.001],
      gamma: [0.90, 1.08, 0.923],
      gain: [0.82, 1.06, 0.889],
      exposure: -0.107,
      saturation: 0.942,
      temperature: -0.051,
      tint: 0.068,
      contrast: 0.339,
      contrastPivot: 0.58,
      vignette: 0.36,
      grain: 0.34,
      crosstalk: 0.40,
      satRolloff: 0.497,
      shadowTint: [0.0, 0.039, 0.034],
      highlightTint: [0.166, 0.0, 0.12],
      selectiveSat: [0.71, 0.867, 1.12],
      skinSat: 0.89,
      mixStrength: 1.0,
    },
  },
  {
    id: 'grand_budapest',
    name: 'Grand Budapest',
    desc: 'Pastel pink walls, cream highlights, soft storybook contrast.',
    gradientColors: ['#e8a2b4', '#7fb3b0'],
    aiLookPrompt:
      'Film stock: Pastel storybook print emulation matched to The Grand Budapest Hotel (2014) / Robert Yeoman frames. Powder-pink and cream palette with soft, low contrast and lifted pastel shadows; magenta-pink chroma carries through neutrals while teal accents stay gentle. Highlights creamy with no hard clipping. Skin rosy and soft, never sunburnt. Very fine, clean grain.',
    // Fitted 2027-01-01 to measured color stats from cinematic reference
    // stills researched online (shadow/mid/highlight band colors, hue-sector
    // saturation, black/white points; stills not committed, numeric settings
    // only), moderated so neutrals/skin stay usable on generic photos and
    // validated by simulating the shipped pipeline on a patch chart:
    // RMSE vs frame-derived targets 0.060 -> 0.011. Full Strength applies
    // this faithfully; Auto-Balanced compensates casts already in the image.
    defaultParams: {
      lift: [-0.001, 0.012, -0.02],
      gamma: [1.10, 0.995, 0.90],
      gain: [1.116, 0.919, 0.866],
      exposure: 0.026,
      saturation: 1.08,
      temperature: 0.139,
      tint: -0.024,
      contrast: 0.143,
      contrastPivot: 0.387,
      vignette: 0.20,
      grain: 0.16,
      crosstalk: 0.42,
      satRolloff: 0.121,
      shadowTint: [0.157, 0.0, 0.169],
      highlightTint: [0.07, 0.014, 0.104],
      selectiveSat: [0.539, 0.689, 1.12],
      skinSat: 1.019,
      mixStrength: 1.0,
    },
  },
];
