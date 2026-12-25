import { type ColorChart, colorCharts } from "./colorCharts";

export class UnsupportedColor extends Error {}

function closeTo(actual: number[], expected: number[]) {
  return actual.every((value, i) => Math.abs(value - Number(expected[i])) < 0.002);
}

// ICC matrix profiles use D50-adapted XYZ colorants. The description is
// neither standardized nor authoritative, and the matrix alone misses HDR.
export function checkProfile(profile: DataView) {
  // Browsers can silently ignore even a familiar matrix if, for example,
  // the profile advertises a printer class or an unsupported ICC version.
  if (
    profile.byteLength < 132 ||
    profile.byteLength !== profile.getUint32(0) ||
    ![2, 4].includes(profile.getUint8(8)) ||
    profile.getUint8(9) > 0x4f ||
    profile.getUint16(10) !== 0 ||
    profile.getUint32(12) !== 0x6d6e7472 || // mntr
    profile.getUint32(36) !== 0x61637370 || // acsp
    profile.getUint32(16) !== 0x52474220 || // RGB
    profile.getUint32(20) !== 0x58595a20 || // XYZ
    profile.getUint32(64) > 3 ||
    !closeTo(
      [68, 72, 76].map((i) => profile.getInt32(i) / 65536),
      [0.9642, 1, 0.8249],
    )
  )
    throw new UnsupportedColor();
  const tags = new Map<string, DataView>();
  const count = profile.getUint32(128);
  if (count > 128 || 132 + count * 12 > profile.byteLength) throw new UnsupportedColor();
  for (let i = 0; i < count; i++) {
    const offset = 132 + i * 12;
    const name = String.fromCharCode(
      ...new Uint8Array(profile.buffer, profile.byteOffset + offset, 4),
    );
    const start = profile.getUint32(offset + 4);
    const size = profile.getUint32(offset + 8);
    if (
      start < 132 + count * 12 ||
      start % 4 ||
      size < 8 ||
      start + size > profile.byteLength ||
      tags.has(name) ||
      /^(A2B|D2B)/.test(name)
    )
      throw new UnsupportedColor();
    tags.set(name, new DataView(profile.buffer, profile.byteOffset + start, size));
  }
  const matrix: number[] = [];
  for (const channel of ["r", "g", "b"]) {
    const xyz = tags.get(`${channel}XYZ`);
    const curve = tags.get(`${channel}TRC`);
    if (xyz?.getUint32(0) !== 0x58595a20 || !curve) throw new UnsupportedColor();
    for (const offset of [8, 12, 16]) matrix.push(xyz.getInt32(offset) / 65536);
    checkTransfer(curve);
  }
  if (closeTo(matrix, [0.436, 0.2225, 0.0139, 0.3851, 0.7169, 0.0971, 0.1431, 0.0606, 0.7142]))
    return "srgb";
  if (closeTo(matrix, [0.5151, 0.2412, -0.001, 0.292, 0.6922, 0.0419, 0.1572, 0.0666, 0.7844]))
    return "p3";
  throw new UnsupportedColor();
}

function checkTransfer(curve: DataView) {
  if (curve.getUint32(0) === 0x70617261) {
    // ICC parametric functions 3 and 4, with zero offsets in the latter.
    const type = curve.getUint16(8);
    if (type !== 3 && type !== 4) throw new UnsupportedColor();
    const parameters = Array.from(
      { length: type === 3 ? 5 : 7 },
      (_, i) => curve.getInt32(12 + 4 * i) / 65536,
    );
    if (closeTo(parameters, [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045, 0, 0])) return;
  }
  if (curve.getUint32(0) === 0x63757276) {
    const samples = curve.getUint32(8);
    if (samples < 32 || samples > 65536) throw new UnsupportedColor();
    for (let i = 0; i < samples; i++) {
      const x = i / (samples - 1);
      const linear = x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      if (Math.abs(curve.getUint16(12 + 2 * i) / 65535 - linear) > 0.002)
        throw new UnsupportedColor();
    }
    return;
  }
  throw new UnsupportedColor();
}

export async function pngProfile(chunk: Uint8Array<ArrayBuffer>) {
  const end = chunk.indexOf(0);
  if (end < 1 || end > 79 || chunk[end + 1] !== 0) throw new UnsupportedColor();
  const stream = new Blob([chunk.subarray(end + 2)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  const profile = new Uint8Array(64 * 1024);
  let size = 0;
  for await (const block of stream) {
    if (size + block.length > profile.length) throw new UnsupportedColor();
    profile.set(block, size);
    size += block.length;
  }
  return checkProfile(new DataView(profile.buffer, 0, size));
}

export const decodeOptions = {
  imageOrientation: "from-image",
  colorSpaceConversion: "default",
} as const;

// A decoder can return an apparently valid bitmap but ignore the profile.
// Test the same container and native path, not a CSS color-space feature.
export async function verifyColor(chart: ColorChart) {
  const bytes = Uint8Array.from(atob(colorCharts[chart]), (c) => c.charCodeAt(0));
  const heic = chart === "heic" || chart === "nclx";
  const source = new Blob([bytes], { type: `image/${heic ? "heic" : chart}` });
  const bitmap = await createImageBitmap(source, decodeOptions);
  try {
    const { width, height } = bitmap;
    if (width !== (heic ? 128 : 192) || height !== (heic ? 192 : 128)) throw new UnsupportedColor();
    const context = new OffscreenCanvas(width, height).getContext("2d", { colorSpace: "srgb" });
    if (!context) throw new UnsupportedColor();
    context.drawImage(bitmap, 0, 0);
    // Display P3 -> linear light -> sRGB, with allowance for chroma rounding.
    const colors = [
      [215, 93, 31],
      [89, 203, 56],
      [45, 101, 207],
      [232, 188, 60],
    ];
    for (const [i, index] of (heic ? [2, 0, 3, 1] : [0, 1, 2, 3]).entries()) {
      const x = (i % 2 ? 0.75 : 0.25) * width;
      const y = (i < 2 ? 0.25 : 0.75) * height;
      const { data } = context.getImageData(x, y, 1, 1);
      if (data[3] !== 255 || colors[index]?.some((n, c) => Math.abs(n - Number(data[c])) > 5))
        throw new UnsupportedColor();
    }
  } finally {
    bitmap.close();
  }
}
