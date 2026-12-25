import { printTile, usPassportPrint } from "../profiles/usPassportPrint.ts";
import type { Frame, Marks, Point, Size } from "./geometry.ts";

const { preferences, requirements } = usPassportPrint;
const { width, height } = printTile;

// In axes aligned with the tile, (x, y) is its center in source pixels and
// r is source pixels per output pixel. Each bound is x*X + y*Y + r*R <= limit.
type Bound = { x: number; y: number; r: number; limit: number };

// A billionth of a pixel for intersections of nearly parallel boundaries.
export const edgeTolerance = 1e-9;

// Project the feasible region onto the remaining axes: every lower bound
// must be <= every upper bound. This also preserves edge-only solutions.
function eliminate(bounds: Bound[], axis: "x" | "y") {
  const result = bounds.filter((b) => b[axis] === 0);
  for (const lower of bounds.filter((b) => b[axis] < 0)) {
    for (const upper of bounds) {
      if (upper[axis] <= 0) continue;
      const combine = (key: keyof Bound) => lower[key] * upper[axis] - upper[key] * lower[axis];
      result.push({ x: combine("x"), y: combine("y"), r: combine("r"), limit: combine("limit") });
    }
  }
  return result;
}

function closest(bounds: Bound[], axis: "x" | "y" | "r", target: number, r = 0, x = 0) {
  let min = axis === "r" ? 0 : -Infinity;
  let max = Infinity;
  for (const b of bounds) {
    const remaining = b.limit - b.r * r - b.x * x;
    if (b[axis] > 0) max = Math.min(max, remaining / b[axis]);
    else if (b[axis] < 0) min = Math.max(min, remaining / b[axis]);
    else if (remaining < -edgeTolerance) return;
  }
  if (min > max + edgeTolerance) return;
  return Math.max(min, Math.min(target, max));
}

const priorities = [
  { headSize: true, margins: true, resolution: true },
  { headSize: true, margins: true, resolution: false },
  { headSize: true, margins: false, resolution: true },
  { headSize: true, margins: false, resolution: false },
  { headSize: false, margins: true, resolution: false },
  { headSize: false, margins: false, resolution: false },
];

function atRotation(
  source: Size,
  marks: Marks,
  rotation: number,
  priority: (typeof priorities)[number],
): Frame | undefined {
  const angle = (rotation * Math.PI) / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const rotate = (p: Point) => ({ x: c * p.x - s * p.y, y: s * p.x + c * p.y });
  const points = usPassportPrint.marks.map((name) => rotate(marks[name]));
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const eyeX = (rotate(marks.leftEye).x + rotate(marks.rightEye).x) / 2;
  const crownY = rotate(marks.crown).y;
  const head = rotate(marks.chin).y - crownY;
  if (head <= 0) return;

  // Project the whole rotated tile onto each original source axis. Checking
  // just the tile's width and height would leave empty triangles at the corners.
  const rx = (Math.abs(c) * width + Math.abs(s) * height) / 2;
  const ry = (Math.abs(s) * width + Math.abs(c) * height) / 2;
  const bounds: Bound[] = [
    { x: -c, y: -s, r: rx, limit: 0 },
    { x: c, y: s, r: rx, limit: source.width },
    { x: s, y: -c, r: ry, limit: 0 },
    { x: -s, y: c, r: ry, limit: source.height },
    { x: 1, y: 0, r: -width / 2, limit: Math.min(...xs) },
    { x: -1, y: 0, r: -width / 2, limit: -Math.max(...xs) },
    { x: 0, y: 1, r: -height / 2, limit: Math.min(...ys) },
    { x: 0, y: -1, r: -height / 2, limit: -Math.max(...ys) },
  ];
  if (priority.margins) {
    const offset = width * preferences.maxHorizontalOffset;
    bounds.push(
      { x: 1, y: 0, r: -offset, limit: eyeX },
      { x: -1, y: 0, r: -offset, limit: -eyeX },
      { x: 0, y: 1, r: -height * (0.5 - preferences.minHeadroom), limit: crownY },
    );
  }
  if (priority.headSize) {
    const headInches = head / preferences.pixelsPerInch;
    bounds.push(
      { x: 0, y: 0, r: -1, limit: -headInches / requirements.headHeight.max },
      { x: 0, y: 0, r: 1, limit: headInches / requirements.headHeight.min },
    );
  }
  if (priority.resolution) {
    bounds.push({ x: 0, y: 0, r: -1, limit: -preferences.minSourceWidth / width });
  }

  const horizontal = eliminate(bounds, "y");
  const r = closest(
    eliminate(horizontal, "x"),
    "r",
    head / (height * preferences.targetHeadHeight),
  );
  if (!r) return;
  const x = closest(horizontal, "x", eyeX, r);
  if (x === undefined) return;
  const y = closest(bounds, "y", crownY + height * (0.5 - preferences.targetHeadroom) * r, r, x);
  if (y === undefined) return;
  return { center: { x: c * x + s * y, y: -s * x + c * y }, rotation, scale: 1 / r };
}

export function fitFrame(source: Size, marks: Marks, roll: number) {
  for (const priority of priorities) {
    // Coverage and head size can leave a narrow interval at full resolution.
    // Bound fine sampling to the first 3° of residual roll for every age.
    for (let residual = 0; residual < Math.abs(roll); ) {
      const rotation = -Math.sign(roll) * (Math.abs(roll) - residual);
      const frame = atRotation(source, marks, rotation, priority);
      if (frame) return frame;
      residual += priority.resolution && residual < preferences.maxRollDegrees.Adult ? 1 / 32 : 1;
    }
    const unrotated = atRotation(source, marks, 0, priority);
    if (unrotated) return unrotated;
  }
}
