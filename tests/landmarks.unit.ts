import assert from "node:assert/strict";
import { test } from "node:test";
import { extract, extraFaces, input, oneFace, square } from "../src/vision/landmarks.ts";

test("letterbox a portrait without stretching or mixing channels", () => {
  const data = new Uint8ClampedArray(64 * 128 * 4);
  for (let i = 0; i < data.length; i += 4) data[i] = 255;
  const image = { data, width: 64, height: 128, colorSpace: "srgb" } as ImageData;
  const rgb = input(image, square(image), 128);
  assert.deepEqual([...rgb.slice(31 * 3, 33 * 3)], [-1, -1, -1, 1, -1, -1]);
  assert.deepEqual([...rgb.slice(95 * 3, 97 * 3)], [1, -1, -1, -1, -1, -1]);
});

test("separate ambiguous candidates veto a single face, duplicates do not", () => {
  const scores = new Float32Array(896).fill(-10);
  const boxes = new Float32Array(896 * 16);
  const detect = () => oneFace({ width: 640, height: 480 }, scores, boxes);
  assert.equal(detect(), null);
  // Anchor 512 starts the second grid at (8, 8).
  scores[512] = 0.4;
  boxes.set([56, 56, 36, 36, 46, 53, 66, 53], 512 * 16);
  assert.equal(detect(), null);
  scores[512] = 2;
  const region = { x: 320, y: 240, side: 270, angle: 0 };
  assert.deepEqual(detect(), region);
  scores[0] = 1;
  boxes.set([61, 60, 36, 36, 50, 57, 70, 57]);
  assert.deepEqual(detect(), region);
  boxes[0] = 12;
  assert.equal(detect(), null);
  scores[0] = -0.25;
  assert.equal(detect(), null);
  scores[0] = -5;
  boxes[512 * 16 + 1] = 20;
  assert.equal(detect(), null);
});

test("unrotate corner means and chin into original pixels without guessing a crown", () => {
  const region = { x: 200, y: 300, side: 256, angle: Math.atan2(3, 4) };
  const mesh = new Float32Array(478 * 3);
  mesh.set([68, 128], 33 * 3);
  mesh.set([88, 128], 133 * 3);
  mesh.set([168, 128], 362 * 3);
  mesh.set([188, 128], 263 * 3);
  mesh.set([128, 228], 152 * 3);
  const project = (score: number) =>
    extract({ width: 400, height: 600 }, { width: 800, height: 1200 }, region, mesh, score);
  assert.deepEqual(project(3), {
    leftEye: { x: 320, y: 540 },
    rightEye: { x: 480, y: 660 },
    chin: { x: 280, y: 760 },
  });

  assert.equal(project(0), null);
  for (const y of [NaN, 0, 800]) {
    mesh[152 * 3 + 1] = y;
    assert.equal(project(3), null);
  }
});

test("a weak, clipped or duplicate detection is not an extra-face warning", () => {
  const scores = new Float32Array(896).fill(-10);
  const boxes = new Float32Array(896 * 16);
  const decide = () => extraFaces({ width: 600, height: 600 }, scores, boxes);
  assert.equal(decide(), "uncertain");
  scores.set([3, 2]);
  boxes.set([28, 60, 40, 40, 20, 52, 36, 52]);
  boxes.set([29, 61, 40, 40, 21, 53, 37, 53], 16);
  assert.equal(decide(), "single");
  boxes.set([92, 60, 40, 40, 84, 52, 100, 52], 16);
  assert.equal(decide(), "multiple");
  scores[1] = 0.49;
  assert.equal(decide(), "uncertain");
  scores[1] = 2;
  boxes[16] = 108;
  assert.equal(decide(), "uncertain");
  scores[1] = NaN;
  assert.equal(decide(), "uncertain");
});
