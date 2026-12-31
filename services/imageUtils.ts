import { ColorStats, ImageProfile } from '../types';

export const loadImage = (src: string): Promise<HTMLImageElement> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the selected image file.'));
    img.src = src;
  });
};

const srgbToLinear = (c: number): number => {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

const clamp = (v: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, v));

const sampleImageData = (
  img: HTMLImageElement | HTMLCanvasElement,
  targetLongEdge = 160
): ImageData => {
  const srcW =
    img instanceof HTMLImageElement ? img.naturalWidth || img.width : img.width;
  const srcH =
    img instanceof HTMLImageElement ? img.naturalHeight || img.height : img.height;

  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const scale = targetLongEdge / Math.max(safeW, safeH);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(safeW * scale));
  canvas.height = Math.max(1, Math.round(safeH * scale));

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not initialize 2D analysis canvas.');

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
};

/**
 * Calculates Mean and Standard Deviation for R, G, B channels in linear light
 * so statistical matching aligns directly with the linear WebGL shader.
 */
export const computeColorStats = (
  img: HTMLImageElement | HTMLCanvasElement
): ColorStats => {
  const { data } = sampleImageData(img, 140);
  const pixelCount = data.length / 4;

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;

  const linR = new Float32Array(pixelCount);
  const linG = new Float32Array(pixelCount);
  const linB = new Float32Array(pixelCount);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const r = srgbToLinear(data[i] / 255);
    const g = srgbToLinear(data[i + 1] / 255);
    const b = srgbToLinear(data[i + 2] / 255);
    linR[p] = r;
    linG[p] = g;
    linB[p] = b;
    rSum += r;
    gSum += g;
    bSum += b;
  }

  const mean: [number, number, number] = [
    rSum / pixelCount,
    gSum / pixelCount,
    bSum / pixelCount,
  ];

  let rVar = 0;
  let gVar = 0;
  let bVar = 0;

  for (let p = 0; p < pixelCount; p++) {
    const dr = linR[p] - mean[0];
    const dg = linG[p] - mean[1];
    const db = linB[p] - mean[2];
    rVar += dr * dr;
    gVar += dg * dg;
    bVar += db * db;
  }

  const std: [number, number, number] = [
    Math.sqrt(rVar / pixelCount),
    Math.sqrt(gVar / pixelCount),
    Math.sqrt(bVar / pixelCount),
  ];

  return { mean, std };
};

/**
 * Local frame analyzer: computes display-luma percentiles (p10, p50, p90),
 * clipping ratios, average color cast, and conservative auto-trim settings.
 */
export const computeImageProfile = (
  img: HTMLImageElement | HTMLCanvasElement
): ImageProfile => {
  const { data } = sampleImageData(img, 180);
  const pixelCount = data.length / 4;

  const histogram = new Uint32Array(256);
  let shadowClip = 0;
  let highlightClip = 0;
  let warmthSum = 0;
  let tintSum = 0;
  let satSum = 0;
  let satCount = 0;
  let shadowWarmthSum = 0;
  let shadowTintSum = 0;
  let shadowCount = 0;
  let highlightWarmthSum = 0;
  let highlightTintSum = 0;
  let highlightCount = 0;
  let skinCount = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;

    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const bin = Math.min(255, Math.max(0, Math.round(luma * 255)));
    histogram[bin]++;

    if (luma <= 0.025) shadowClip++;
    if (luma >= 0.975) highlightClip++;

    // Weight color cast softly toward midtones so clipped white/black don't skew WB
    const midWeight = luma > 0.08 && luma < 0.92 ? 1.0 : 0.25;
    warmthSum += (r - b) * midWeight;
    tintSum += (g - (r + b) * 0.5) * midWeight;

    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    if (luma > 0.08 && luma < 0.92) {
      satSum += mx > 0 ? (mx - mn) / mx : 0;
      satCount++;
    }
    if (luma >= 0.03 && luma < 0.30) {
      shadowWarmthSum += r - b;
      shadowTintSum += g - (r + b) * 0.5;
      shadowCount++;
    }
    if (luma > 0.65 && luma <= 0.97) {
      highlightWarmthSum += r - b;
      highlightTintSum += g - (r + b) * 0.5;
      highlightCount++;
    }
    // Same tight skin test the grading shader uses (display space)
    const sat = mx > 0 ? (mx - mn) / mx : 0;
    if (
      r - g > 0.04 && g - b > 0.02 && r - b < 0.36 &&
      sat > 0.12 && sat < 0.65 && mx > 0.22 && mx < 0.96
    ) {
      skinCount++;
    }
  }

  const percentile = (q: number): number => {
    const target = pixelCount * q;
    let cumulative = 0;
    for (let i = 0; i < 256; i++) {
      cumulative += histogram[i];
      if (cumulative >= target) {
        return i / 255;
      }
    }
    return 1;
  };

  const p10 = percentile(0.1);
  const p50 = percentile(0.5);
  const p90 = percentile(0.9);
  const dynamicSpread = p90 - p10;

  const shadowClipRatio = shadowClip / pixelCount;
  const highlightClipRatio = highlightClip / pixelCount;
  const warmthCast = clamp(warmthSum / pixelCount, -1, 1);
  const tintCast = clamp(tintSum / pixelCount, -1, 1);

  // Conservative EV trim targeting comfortable median (~0.44) while respecting highlights
  let recommendedExposure = 0;
  if (p50 < 0.36 && highlightClipRatio < 0.06) {
    recommendedExposure = (0.42 - p50) * 1.45;
  } else if (p50 > 0.58 || highlightClipRatio > 0.12) {
    recommendedExposure = (0.50 - p50) * 1.15;
    if (highlightClipRatio > 0.12) {
      recommendedExposure -= Math.min(0.22, (highlightClipRatio - 0.12) * 0.8);
    }
  }
  recommendedExposure = clamp(
    Math.round(recommendedExposure * 100) / 100,
    -0.45,
    0.55
  );

  // Conservative look strength (0.65 - 0.90):
  // Flat/log-like footage handles stronger looks; high-contrast or clipped frames dial back.
  let recommendedStrength = 0.80;
  if (dynamicSpread < 0.42) {
    recommendedStrength += 0.08; // Flat log frame benefits from richer grade
  } else if (dynamicSpread > 0.72) {
    recommendedStrength -= 0.08; // Already punchy
  }
  if (shadowClipRatio > 0.08 || highlightClipRatio > 0.08) {
    recommendedStrength -= 0.07;
  }
  if (Math.abs(warmthCast) > 0.14) {
    recommendedStrength -= 0.03; // Already strongly tinted
  }
  recommendedStrength = clamp(
    Math.round(recommendedStrength * 100) / 100,
    0.65,
    0.90
  );

  // Plain-language frame summary
  const toneNote =
    p50 < 0.34
      ? 'Low-key frame'
      : p50 > 0.60
      ? 'High-key frame'
      : 'Balanced midtones';

  const contrastNote =
    dynamicSpread < 0.42
      ? 'flat contrast'
      : dynamicSpread > 0.72
      ? 'wide contrast'
      : 'even contrast';

  const castNote =
    warmthCast > 0.06
      ? 'warm cast'
      : warmthCast < -0.06
      ? 'cool cast'
      : tintCast > 0.05
      ? 'green bias'
      : tintCast < -0.05
      ? 'magenta bias'
      : 'neutral color';

  const clipWarning =
    highlightClipRatio > 0.10
      ? ' · brights near clip'
      : shadowClipRatio > 0.12
      ? ' · deep shadow clip'
      : '';

  return {
    p10,
    p50,
    p90,
    shadowClipRatio,
    highlightClipRatio,
    warmthCast,
    tintCast,
    recommendedExposure,
    recommendedStrength,
    summary: `${toneNote} with ${contrastNote} and ${castNote}${clipWarning}.`,
    meanSaturation: satCount ? clamp(satSum / satCount, 0, 1) : 0,
    shadowWarmth: shadowCount ? clamp(shadowWarmthSum / shadowCount, -1, 1) : 0,
    shadowTintCast: shadowCount ? clamp(shadowTintSum / shadowCount, -1, 1) : 0,
    highlightWarmth: highlightCount ? clamp(highlightWarmthSum / highlightCount, -1, 1) : 0,
    highlightTintCast: highlightCount ? clamp(highlightTintSum / highlightCount, -1, 1) : 0,
    skinRatio: clamp(skinCount / pixelCount, 0, 1),
  };
};

/**
 * Downscales an HTMLImageElement to a compact JPEG base64 string (no data URL prefix)
 * sized to max 1024-1280px (default 1152px) at quality 0.85 for fast, high-fidelity
 * AI image grading requests.
 */
export const downscaleImageToBase64 = (
  img: HTMLImageElement,
  maxLongEdge = 1152,
  quality = 0.85
): string => {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const scale = Math.min(1, maxLongEdge / Math.max(safeW, safeH));

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(safeW * scale));
  canvas.height = Math.max(1, Math.round(safeH * scale));

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create canvas context for image downscaling.');

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return dataUrl.split(',')[1] || '';
};

/**
 * Fast FNV-1a string hash for cache keys (e.g. hash(sourceImage) + presetId).
 */
export const computeStringHash = (input: string): string => {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
};