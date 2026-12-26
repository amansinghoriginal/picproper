import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { marker, phoneChart } from "./charts.ts";
import { readPrintPng } from "./readPrintPng.ts";
import { checkMargins } from "./sheet.ts";

export function readMatchingSheet(file: Buffer) {
  assert(!file.includes(marker), "Source tag found");
  const rgb = readPrintPng(file, 1800, 1200);
  let nonwhite = false;
  for (let y = 300; y < 900; y++) {
    const start = (y * 1800 + 150) * 3;
    const left = rgb.subarray(start, start + 600 * 3);
    const right = rgb.subarray(start + 900 * 3, start + 1500 * 3);
    assert(left.equals(right), "Tiles differ");
    nonwhite ||= left.some((byte) => byte !== 255);
  }
  assert(nonwhite, "Blank tiles");
  checkMargins(rgb);
  return rgb;
}

if (import.meta.main) {
  const file = process.argv[2];
  if (file) {
    readMatchingSheet(readFileSync(file));
    console.log("OK: RGB8 1800 × 1200, no optional metadata, matching tiles and sheet margins");
  } else {
    writeFileSync("phone-chart.png", phoneChart().buffer, { flag: "wx" });
    console.log("Created phone-chart.png");
  }
}
