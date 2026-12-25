import type { Marks, Point, Size } from "../core/geometry.ts";

export type Suggestion = Omit<Marks, "crown">;
export type Region = Point & { side: number; angle: number };
type Box = Region & { score: number; eyes: [Point, Point] };

export function square({ width, height }: Size): Region {
  return { x: width / 2, y: height / 2, side: Math.max(width, height), angle: 0 };
}

function project(region: Region, size: number) {
  const c = (Math.cos(region.angle) * region.side) / size;
  const s = (Math.sin(region.angle) * region.side) / size;
  return (x: number, y: number) => ({
    x: region.x + c * (x - size / 2) - s * (y - size / 2),
    y: region.y + s * (x - size / 2) + c * (y - size / 2),
  });
}

// Both graphs see a square, never a stretched portrait. Sample RGB at pixel
// centers in the upright preview, with black padding beyond the image.
export function input(image: ImageData, region: Region, size: 128 | 256) {
  const at = project(region, size);
  const { width, height, data } = image;
  const rgb = new Float32Array(size * size * 3);
  let offset = 0;
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const { x, y } = at(col + 0.5, row + 0.5);
      const px = Math.max(0, Math.min(width - 1, x - 0.5));
      const py = Math.max(0, Math.min(height - 1, y - 0.5));
      const u = Math.floor(px);
      const v = Math.floor(py);
      const dx = px - u;
      const dy = py - v;
      const pixel = (i: number, j: number, channel: number) =>
        data[4 * (j * width + i) + channel] ?? 0;
      for (let channel = 0; channel < 3; channel++) {
        const line = (j: number) => (1 - dx) * pixel(u, j, channel) + dx * pixel(u + 1, j, channel);
        const value =
          x < 0 || x >= width || y < 0 || y >= height ? 0 : (1 - dy) * line(v) + dy * line(v + 1);
        rgb[offset++] = size === 128 ? value / 127.5 - 1 : value / 255;
      }
    }
  }
  return rgb;
}

function overlap(a: Box, b: Box) {
  const shared = (d: number) => Math.max(0, Math.min(a.side, b.side, (a.side + b.side) / 2 - d));
  const area = shared(Math.abs(a.x - b.x)) * shared(Math.abs(a.y - b.y));
  return area / (a.side ** 2 + b.side ** 2 - area);
}

// Short-range BlazeFace: 16×16 cells with two anchors, then 8×8 with six.
// Scores are logits. Keep weak candidates for ambiguity checks.
function detections(image: Size, scores: Float32Array, boxes: Float32Array) {
  if (scores.length !== 896 || boxes.length !== 896 * 16) throw new Error("Detector shape");
  const at = project(square(image), 128);
  const candidates: Box[] = [];
  for (const [i, score] of scores.entries()) {
    if (!Number.isFinite(score)) return null;
    if (score < -0.5) continue;
    const stride = i < 512 ? 8 : 16;
    const cell = i < 512 ? Math.floor(i / 2) : Math.floor((i - 512) / 6);
    const x = ((cell % (128 / stride)) + 0.5) * stride;
    const y = (Math.floor(cell / (128 / stride)) + 0.5) * stride;
    const raw = boxes.subarray(i * 16, i * 16 + 8);
    if (!raw.every(Number.isFinite) || !(Number(raw[2]) > 0 && Number(raw[3]) > 0)) return null;
    const point = (j: number) => at(x + Number(raw[j]), y + Number(raw[j + 1]));
    const a = point(4);
    const b = point(6);
    candidates.push({
      ...point(0),
      side: (Math.max(Number(raw[2]), Number(raw[3])) * square(image).side) / 128,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      eyes: [a, b],
      score,
    });
  }
  return candidates.sort((a, b) => b.score - a.score);
}

function usable(image: Size, box: Box) {
  const {
    x,
    y,
    side,
    eyes: [a, b],
  } = box;
  return (
    box.score >= 0.5 &&
    x >= side / 2 &&
    x <= image.width - side / 2 &&
    y >= side / 2 &&
    y <= image.height - side / 2 &&
    b.x > a.x &&
    Math.hypot(a.x - b.x, a.y - b.y) >= side * 0.1
  );
}

export function oneFace(image: Size, scores: Float32Array, boxes: Float32Array) {
  const candidates = detections(image, scores, boxes);
  const first = candidates?.[0];
  if (!first || !usable(image, first) || candidates?.some((box) => overlap(first, box) < 0.3))
    return null;
  const { x, y, side, angle } = first;
  return { x, y, side: 1.5 * side, angle };
}

// A veto on a suggestion isn't evidence of a second person. On the final
// tile require two strong, complete detections at least one box width apart.
export function extraFaces(image: Size, scores: Float32Array, boxes: Float32Array) {
  const candidates = detections(image, scores, boxes);
  const first = candidates?.[0];
  if (!candidates || !first || !usable(image, first)) return "uncertain";
  const others = candidates.filter((box) => overlap(first, box) < 0.3);
  for (const box of others) {
    const distance = Math.hypot(first.x - box.x, first.y - box.y);
    if (usable(image, box) && distance >= Math.max(first.side, box.side)) return "multiple";
  }
  return others.length ? "uncertain" : "single";
}

export function valid({ width, height }: Size, { leftEye: a, rightEye: b, chin }: Suggestion) {
  return (
    [a, b, chin].every(
      (p) =>
        p &&
        Number.isFinite(p.x) &&
        Number.isFinite(p.y) &&
        p.x > 0 &&
        p.x < width &&
        p.y > 0 &&
        p.y < height,
    ) &&
    a.x < b.x &&
    (b.x - a.x) * (chin.y - a.y) > (chin.x - a.x) * (b.y - a.y)
  );
}

export function extract(
  preview: Size,
  original: Size,
  region: Region,
  mesh: Float32Array,
  presence: number,
): Suggestion | null {
  if (mesh.length !== 478 * 3) throw new Error("Mesh shape");
  if (!Number.isFinite(presence) || presence < 1 || !mesh.every(Number.isFinite)) return null;
  const at = project(region, 256);
  function point(i: number, j = i) {
    const mean = (offset: number) =>
      (Number(mesh[3 * i + offset]) + Number(mesh[3 * j + offset])) / 2;
    const { x, y } = at(mean(0), mean(1));
    return {
      x: Math.round((x * original.width) / preview.width),
      y: Math.round((y * original.height) / preview.height),
    };
  }
  // Eye corners, not iris positions: the centers also work as manual
  // correction targets on drawings of closed lids.
  const result = { leftEye: point(33, 133), rightEye: point(362, 263), chin: point(152) };
  return valid(original, result) ? result : null;
}
