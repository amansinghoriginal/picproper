export function sheetRegion(x: number, y: number) {
  const u = x % 900;
  if (u >= 150 && u < 750 && y >= 300 && y < 900) return "photo";
  const vertical = u === 149 || u === 150 || u === 749 || u === 750;
  const horizontal = y === 299 || y === 300 || y === 899 || y === 900;
  if (vertical && ((y >= 252 && y < 288) || (y >= 912 && y < 948))) return "black";
  if (horizontal && ((u >= 102 && u < 138) || (u >= 762 && u < 798))) return "black";
  if (x >= 750 && x < 1050 && (y === 1050 || y === 1051)) return "black";
  if (x >= 1624 && x < 1704 && y >= 96 && y < 176) return "icon";
  if (x >= 600 && x < 1200 && y >= 1060 && y < 1120) return "caption";
  return "white";
}

// Inspect the decoded download, not the preview. Callers check the two photos separately.
export function checkMargins(rgb: Buffer, tolerance = 0) {
  let blue = 0;
  let dark = 0;
  let left = 1800;
  let right = 0;
  let top = 1200;
  let bottom = 0;
  for (let y = 0; y < 1200; y++) {
    const limit = y === 1050 || y === 1051 ? 0 : tolerance;
    for (let x = 0; x < 1800; x++) {
      const region = sheetRegion(x, y);
      if (region === "photo") continue;
      const i = (y * 1800 + x) * 3;
      const r = rgb.readUInt8(i);
      const g = rgb.readUInt8(i + 1);
      const b = rgb.readUInt8(i + 2);
      if (region === "icon") {
        if (r < 64 && g < 96 && b > 220) blue++;
      } else if (region === "caption") {
        if (Math.max(r, g, b) < 128) {
          dark++;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      } else {
        const error = region === "black" ? Math.max(r, g, b) : 255 - Math.min(r, g, b);
        if (error > limit) throw new Error(`Expected ${region} at (${x}, ${y})`);
      }
    }
  }
  if (blue < 4200 || blue > 5000) throw new Error("Unexpected PicProper icon");
  if (dark < 1800 || right - left < 340 || bottom - top < 26 || Math.abs(left + right - 1799) > 10)
    throw new Error("Missing, undersized or off-center scale caption");
}
