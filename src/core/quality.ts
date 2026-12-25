import { printTile } from "../profiles/usPassportPrint";
import { checkRaster, RenderError } from "./render";

type Pixels = ImageData["data"];

function luma(data: Pixels, i: number) {
  return (54 * (data[i] ?? 0) + 183 * (data[i + 1] ?? 0) + 19 * (data[i + 2] ?? 0)) / 256;
}

// Look for a dark feature between lighter rows, including a closed lid.
// Compare the steepest short step to local contrast, not to a skin color.
function detail(data: Pixels, left: number) {
  const stride = 4 * printTile.width;
  const row = (i: number) => (luma(data, i - 4) + luma(data, i) + luma(data, i + 4)) / 3;
  let step = 0;
  let contrast = 0;
  for (let x = left; x < left + 72; x += 2) {
    for (let y = 198; y < 310; y++) {
      const i = y * stride + 4 * x;
      const center = row(i);
      step = Math.max(step, Math.abs(row(i - 4 * stride) - center));
      contrast = Math.max(contrast, Math.min(row(i - 22 * stride), row(i + 22 * stride)) - center);
    }
  }
  return contrast >= 3 ? step / contrast : undefined;
}

function lighting(data: Pixels) {
  let endpoints = 0;
  let samples = 0;
  const differences = [];
  for (let top = 180; top < 330; top += 30) {
    let left = 0;
    let right = 0;
    for (let y = top; y < top + 30; y++) {
      for (let x = 220; x < 380; x++) {
        const i = 4 * (printTile.width * y + x);
        const r = data[i] ?? 0;
        const g = data[i + 1] ?? 0;
        const b = data[i + 2] ?? 0;
        if (Math.min(r, g, b) >= 251 || Math.max(r, g, b) <= 4) endpoints++;
        samples++;
        if (x < 300) left += luma(data, i);
        else right += luma(data, i);
      }
    }
    differences.push((left - right) / Math.max(left, right, 1));
  }
  return { clipped: endpoints / samples, differences };
}

function background(data: Pixels, left: number) {
  const channels: [number[], number[], number[]] = [[], [], []];
  const distances = [];
  for (let y = 30; y < 360; y += 5) {
    for (let x = left; x < left + 60; x += 5) {
      const i = 4 * (printTile.width * y + x);
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      channels[0].push(r);
      channels[1].push(g);
      channels[2].push(b);
      distances.push(255 - Math.min(r, g, b));
    }
  }
  const spread = channels.map((channel) => {
    channel.sort((a, b) => a - b);
    const trim = Math.floor(channel.length / 10);
    return (channel[channel.length - 1 - trim] ?? 0) - (channel[trim] ?? 0);
  });
  distances.sort((a, b) => a - b);
  return { distance: distances[distances.length / 2] ?? 0, spread: Math.max(...spread) };
}

/** Experimental measurements for a centered, rendered 600 × 600 tile only. */
export function measureQuality(tile?: ImageData) {
  if (!tile) return;
  try {
    checkRaster(tile, printTile);
  } catch (error) {
    if (error instanceof RenderError) return;
    throw error;
  }
  const { data } = tile;
  // A blank raster is no evidence, even if every channel is at an endpoint.
  if (!data.some((value, i) => value !== data[i % 4])) return;
  return {
    detail: [detail(data, 208), detail(data, 320)] as const,
    ...lighting(data),
    background: [background(data, 20), background(data, 520)],
  };
}
