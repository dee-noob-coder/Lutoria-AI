import { CubeLut } from '../types';

/**
 * Parses an Adobe/Iridas 3D .cube LUT file into a packed RGB Float32Array
 * ordered with Red varying fastest, then Green, then Blue.
 */
export function parseCubeLut(text: string, fileName: string): CubeLut {
  const lines = text.split(/\r?\n/);

  let title = fileName.replace(/\.cube$/i, '').trim() || 'Custom LUT';
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;

    // Strip inline comments
    const line = raw.split('#')[0].trim();
    if (!line) continue;

    if (line.toUpperCase().startsWith('TITLE')) {
      const match = line.match(/TITLE\s+"?([^"]*)"?/i);
      if (match && match[1].trim()) {
        title = match[1].trim();
      }
      continue;
    }

    if (line.toUpperCase().startsWith('LUT_1D_SIZE')) {
      throw new Error('1D .cube LUTs are not supported. Please upload a 3D LUT.');
    }

    if (line.toUpperCase().startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      const parsed = Number.parseInt(parts[1] ?? '', 10);
      if (!Number.isFinite(parsed) || parsed < 2 || parsed > 64) {
        throw new Error('Invalid LUT_3D_SIZE. Expected an integer between 2 and 64.');
      }
      size = parsed;
      continue;
    }

    if (line.toUpperCase().startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error('Invalid DOMAIN_MIN directive in .cube file.');
      }
      domainMin = [parts[0], parts[1], parts[2]];
      continue;
    }

    if (line.toUpperCase().startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error('Invalid DOMAIN_MAX directive in .cube file.');
      }
      domainMax = [parts[0], parts[1], parts[2]];
      continue;
    }

    // Ignore other optional metadata directives
    if (/^[A-Z_]/i.test(line)) {
      continue;
    }

    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = Number.parseFloat(parts[0]);
      const g = Number.parseFloat(parts[1]);
      const b = Number.parseFloat(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(r, g, b);
      } else {
        throw new Error(`Invalid RGB triplet on line ${i + 1}.`);
      }
    }
  }

  if (size === 0) {
    throw new Error('Missing LUT_3D_SIZE directive in .cube file.');
  }

  const expectedValues = size * size * size * 3;
  if (values.length !== expectedValues) {
    throw new Error(
      `Expected ${size * size * size} RGB entries for a ${size}³ LUT, found ${Math.floor(values.length / 3)}.`
    );
  }

  return {
    id: `lut_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    fileName,
    size,
    domainMin,
    domainMax,
    data: new Float32Array(values),
  };
}

/**
 * Packs RGB float LUT data into an RGBA8 Uint8Array compatible with hardware
 * trilinear filtering on all WebGL2/WebGL1 GPUs without requiring float extensions.
 */
export function packLutToRgba8(lut: CubeLut): Uint8Array {
  const count = lut.size * lut.size * lut.size;
  const rgba = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) {
    const src = i * 3;
    const dst = i * 4;
    rgba[dst] = Math.round(Math.min(1, Math.max(0, lut.data[src])) * 255);
    rgba[dst + 1] = Math.round(Math.min(1, Math.max(0, lut.data[src + 1])) * 255);
    rgba[dst + 2] = Math.round(Math.min(1, Math.max(0, lut.data[src + 2])) * 255);
    rgba[dst + 3] = 255;
  }
  return rgba;
}
