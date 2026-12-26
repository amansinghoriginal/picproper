import { type Frame, fitCrop, type Size } from "../src/core/geometry";

export { encodeJpeg, JpegError } from "../src/core/exportJpeg";
export { encodePng, PngError } from "../src/core/exportPng";
export { RenderError, renderSheet, renderTile } from "../src/core/render";
export { assessQuality } from "../src/profiles/usPassportQuality";
export { PhotoSession } from "../src/session/PhotoSession";
export { sheetRegion } from "./sheet";
export { fitCrop };

export function crop(source: Size, adjustment: Partial<Frame> = {}) {
  const x = source.width / 2;
  const y = source.height / 2;
  const marks = {
    leftEye: { x: x - 80, y: y - 60 },
    rightEye: { x: x + 80, y: y - 60 },
    crown: { x, y: y - 200 },
    chin: { x, y: y + 160 },
  };
  return fitCrop(
    { source, age: "Adult", marks },
    { center: { x, y }, rotation: 0, scale: 1, ...adjustment },
  );
}
