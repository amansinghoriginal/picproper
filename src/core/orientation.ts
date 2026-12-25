// Read only the primary TIFF directory. Thumbnail orientation is unrelated.
export function readOrientation(tiff: DataView) {
  const order = tiff.getUint16(0);
  const little = order === 0x4949;
  if ((!little && order !== 0x4d4d) || tiff.getUint16(2, little) !== 42) {
    throw new Error("Invalid EXIF header");
  }
  const directory = tiff.getUint32(4, little);
  const count = tiff.getUint16(directory, little);
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    if (tiff.getUint16(entry, little) !== 0x0112) continue;
    const orientation = tiff.getUint16(entry + 8, little);
    if (
      tiff.getUint16(entry + 2, little) !== 3 ||
      tiff.getUint32(entry + 4, little) !== 1 ||
      orientation < 1 ||
      orientation > 8
    )
      throw new Error("Invalid EXIF orientation");
    return orientation;
  }
  return 1;
}

export function orientBitmap(image: ImageBitmap, orientation: number, convertToSrgb = false) {
  if (orientation === 1 && !convertToSrgb) return image;
  const { width: w, height: h } = image;
  // EXIF 1–8: exact pixel permutations, never fractional resampling.
  const transforms: [number, number, number, number, number, number][] = [
    [1, 0, 0, 1, 0, 0],
    [-1, 0, 0, 1, w, 0],
    [-1, 0, 0, -1, w, h],
    [1, 0, 0, -1, 0, h],
    [0, 1, 1, 0, 0, 0],
    [0, 1, -1, 0, h, 0],
    [0, -1, -1, 0, h, w],
    [0, -1, 1, 0, 0, w],
  ];
  try {
    const transform = transforms[orientation - 1];
    const surface = new OffscreenCanvas(orientation < 5 ? w : h, orientation < 5 ? h : w);
    const context = surface.getContext("2d", { colorSpace: "srgb" });
    if (!context || !transform) throw new Error("Cannot orient photo");
    context.setTransform(...transform);
    context.drawImage(image, 0, 0);
    return surface.transferToImageBitmap();
  } finally {
    image.close();
  }
}
