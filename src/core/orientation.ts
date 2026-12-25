// Read only the requested inline values, never the thumbnail directory.
function exif(tiff: DataView) {
  const order = tiff.getUint16(0);
  const little = order === 0x4949;
  if ((!little && order !== 0x4d4d) || tiff.getUint16(2, little) !== 42) {
    throw new Error("Invalid EXIF header");
  }
  function tag(directory: number, id: number, type: "short" | "long" | "ascii") {
    const count = tiff.getUint16(directory, little);
    for (let i = 0; i < count; i++) {
      const entry = directory + 2 + i * 12;
      if (tiff.getUint16(entry, little) !== id) continue;
      if (
        tiff.getUint16(entry + 2, little) !== { short: 3, long: 4, ascii: 2 }[type] ||
        tiff.getUint32(entry + 4, little) !== (type === "ascii" ? 4 : 1)
      )
        throw new Error("Invalid EXIF tag");
      if (type === "short") return tiff.getUint16(entry + 8, little);
      return tiff.getUint32(entry + 8, type === "long" && little);
    }
  }
  return { primary: tiff.getUint32(4, little), tag };
}

export function readOrientation(tiff: DataView) {
  const { primary, tag } = exif(tiff);
  const orientation = tag(primary, 0x0112, "short") ?? 1;
  if (orientation < 1 || orientation > 8) throw new Error("Invalid EXIF orientation");
  return orientation;
}

export function supportsExifColor(tiff: DataView) {
  const { primary, tag } = exif(tiff);
  const directory = tag(primary, 0x8769, "long");
  if (!directory) return true;
  const space = tag(directory, 0xa001, "short");
  if (space !== undefined && space !== 1 && space !== 0xffff) return false;
  // Uncalibrated (0xffff) alone doesn't identify Adobe RGB. DCF's R03 does.
  const interop = tag(directory, 0xa005, "long");
  return !interop || tag(interop, 1, "ascii") !== 0x52303300;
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
