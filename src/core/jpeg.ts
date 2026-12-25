import type { Size } from "./geometry";

// Baseline JPEG (T.81), one interleaved scan. Both print sizes are multiples
// of eight. No edge padding, chroma subsampling or optional segments.
const cosine = Float64Array.from({ length: 64 }, (_, i) => {
  const frequency = i >> 3;
  return frequency === 0
    ? 1 / Math.sqrt(8)
    : Math.cos(((2 * (i % 8) + 1) * frequency * Math.PI) / 16) / 2;
});

// Transform rows and transpose. Two passes give the orthonormal 8×8 DCT.
function transform(input: Float64Array, output: Float64Array) {
  for (let row = 0; row < 8; row++) {
    for (let frequency = 0; frequency < 8; frequency++) {
      let sum = 0;
      for (let x = 0; x < 8; x++) {
        sum += Number(input[row * 8 + x]) * Number(cosine[frequency * 8 + x]);
      }
      output[frequency * 8 + row] = sum;
    }
  }
}

const zigzag = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

// A fixed prefix code keeps the encoder single-pass. Four bits cover every
// DC size and the common AC symbols (end, size without zeros, 16 zeros).
// The other 150 AC run/size pairs start at binary 1100000000.
const short = Array.from({ length: 12 }, (_, i) => i);
const runs = Array.from({ length: 150 }, (_, i) => 16 * (1 + Math.floor(i / 10)) + 1 + (i % 10));
const dcCounts = [0, 0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const acCounts = [0, 0, 0, 12, 0, 0, 0, 0, 0, 150, 0, 0, 0, 0, 0, 0];
const dc = [0, ...dcCounts, ...short];
const ac = [16, ...acCounts, ...short.slice(0, 11), 240, ...runs];
export const huffman = Uint8Array.of(...dc, ...ac);

export async function jpegScan(
  { width, height }: Size,
  rgba: Uint8ClampedArray,
  signal?: AbortSignal,
) {
  if (width % 8 || height % 8) throw new Error("Incomplete JPEG block");
  let bytes = new Uint8Array(65536);
  let length = 0;
  let pending = 0;
  let bits = 0;
  function write(value: number, count: number) {
    pending = (pending << count) | value;
    bits += count;
    while (bits >= 8) {
      if (length + 2 > bytes.length) {
        const larger = new Uint8Array(bytes.length * 2);
        larger.set(bytes);
        bytes = larger;
      }
      bits -= 8;
      const byte = (pending >>> bits) & 255;
      bytes[length++] = byte;
      if (byte === 255) bytes[length++] = 0;
    }
  }

  const temp = new Float64Array(64);
  const previous = [0, 0, 0];
  function block(samples: Float64Array, channel: number) {
    transform(samples, temp);
    transform(temp, samples);
    let zeros = 0;
    for (const index of zigzag) {
      let value = Math.round(Number(samples[index]));
      if (index === 0) {
        const dc = value;
        value -= Number(previous[channel]);
        previous[channel] = dc;
      } else if (!value) {
        zeros++;
        continue;
      }
      while (zeros >= 16) {
        write(11, 4);
        zeros -= 16;
      }
      const size = 32 - Math.clz32(Math.abs(value));
      if (size > (index ? 10 : 11)) throw new Error("JPEG coefficient out of range");
      if (zeros) write(768 + (zeros - 1) * 10 + size - 1, 10);
      else write(size, 4);
      write(value < 0 ? value + (1 << size) - 1 : value, size);
      zeros = 0;
    }
    if (zeros) write(0, 4);
  }

  const luma = new Float64Array(64);
  const blue = new Float64Array(64);
  const red = new Float64Array(64);
  let start = performance.now();
  for (let top = 0; top < height; top += 8) {
    if (performance.now() - start >= 16) {
      await new Promise((resume) => setTimeout(resume, 0));
      signal?.throwIfAborted();
      start = performance.now();
    }
    for (let left = 0; left < width; left += 8) {
      for (let i = 0; i < 64; i++) {
        const p = ((top + (i >> 3)) * width + left + (i % 8)) * 4;
        const r = Number(rgba[p]);
        const g = Number(rgba[p + 1]);
        const b = Number(rgba[p + 2]);
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        luma[i] = y - 128;
        blue[i] = (b - y) / 1.772;
        red[i] = (r - y) / 1.402;
      }
      block(luma, 0);
      block(blue, 1);
      block(red, 2);
    }
  }
  if (bits) write((1 << (8 - bits)) - 1, 8 - bits);
  return bytes.subarray(0, length);
}

export function jpegBytes({ width, height }: Size, scan: Uint8Array) {
  const quantization = [255, 219, 0, 67, 0, ...new Uint8Array(64).fill(1)];
  const components = [3, 1, 17, 0, 2, 17, 0, 3, 17, 0];
  const frame = [255, 192, 0, 17, 8, height >> 8, height, width >> 8, width, ...components];
  const codes = [255, 196, 0, huffman.length + 2, ...huffman];
  const start = [255, 218, 0, 12, 3, 1, 0, 2, 0, 3, 0, 0, 63, 0];
  const header = Uint8Array.of(255, 216, ...quantization, ...frame, ...codes, ...start);
  // Firefox can fail to decode a Blob assembled from separate marker parts.
  const bytes = new Uint8Array(header.length + scan.length + 2);
  bytes.set(header);
  bytes.set(scan, header.length);
  bytes.set([255, 217], bytes.length - 2);
  return bytes;
}
