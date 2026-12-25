import { checkProfile, UnsupportedColor } from "./color";
import type { ColorChart } from "./colorCharts";

function code(view: DataView, offset: number) {
  if (offset + 4 > view.byteLength) throw new Error();
  return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
}

interface Box {
  name: string;
  data: DataView;
}

// Walk only the expected BMFF levels. Keep every read inside its parent;
// even small phone files can use the extended 64-bit mdat size.
function boxes(parent: DataView, offset = 0) {
  const result: Box[] = [];
  while (offset < parent.byteLength) {
    let size = parent.getUint32(offset);
    const header = size === 1 ? 16 : 8;
    if (size === 1) size = Number(parent.getBigUint64(offset + 8));
    if (size === 0) size = parent.byteLength - offset;
    if (size < header || offset + size > parent.byteLength || result.length >= 4096)
      throw new Error();
    result.push({
      name: code(parent, offset + 4),
      data: new DataView(parent.buffer, parent.byteOffset + offset + header, size - header),
    });
    offset += size;
  }
  return result;
}

function required(list: Box[], name: string) {
  const matches = list.filter((box) => box.name === name);
  if (matches.length !== 1 || !matches[0]?.data.byteLength) throw new Error();
  return matches[0].data;
}

// One-based item property indices. A grid can list tile and thumbnail
// dimensions before the actual primary image's dimensions.
function primaryProperties(meta: Box[], properties: Box[], associations: DataView) {
  const pitm = required(meta, "pitm");
  if (pitm.getUint8(0) > 1 || associations.getUint8(0) > 1) throw new Error();
  const primary = pitm.getUint8(0) ? pitm.getUint32(4) : pitm.getUint16(4);
  const wideId = associations.getUint8(0) === 1;
  const wideIndex = (associations.getUint8(3) & 1) === 1;
  const entries = associations.getUint32(4);
  let offset = 8;
  let result: Box[] | undefined;
  for (let i = 0; i < entries; i++) {
    const id = wideId ? associations.getUint32(offset) : associations.getUint16(offset);
    offset += wideId ? 4 : 2;
    const count = associations.getUint8(offset++);
    if (id !== primary) {
      offset += count * (wideIndex ? 2 : 1);
      continue;
    }
    if (result) throw new Error();
    result = [];
    for (let j = 0; j < count; j++) {
      const index = wideIndex
        ? associations.getUint16(offset) & 0x7fff
        : associations.getUint8(offset) & 0x7f;
      offset += wideIndex ? 2 : 1;
      const property = properties[index - 1];
      if (!property) throw new Error();
      result.push(property);
    }
  }
  if (!result || offset !== associations.byteLength) throw new Error();
  return result;
}

function colorChart(color: DataView): ColorChart | undefined {
  const kind = code(color, 0);
  if (kind === "prof" || kind === "rICC") {
    const profile = new DataView(color.buffer, color.byteOffset + 4, color.byteLength - 4);
    return checkProfile(profile) === "p3" ? "heic" : undefined;
  }
  if (kind === "nclx" && color.byteLength === 11) {
    const primaries = color.getUint16(4);
    const transfer = color.getUint16(6);
    // The reference uses full-range YCbCr matrix 6. An incompatible matrix
    // can decode to an opaque black frame without any native error.
    if (color.getUint16(8) !== 6 || color.getUint8(10) !== 0x80) throw new UnsupportedColor();
    if (primaries === 12 && transfer === 13) return "nclx";
    if ((primaries === 1 && transfer === 13) || (primaries === 2 && transfer === 2))
      return undefined;
  }
  throw new UnsupportedColor();
}

export function checkHeif(data: DataView, checkSize: (width: number, height: number) => void) {
  const file = boxes(data);
  const type = required(file, "ftyp");
  if (type.byteLength < 8 || type.byteLength > 1024 || type.byteLength % 4) throw new Error();
  const brands = new Set<string>();
  for (let i = 0; i < type.byteLength; i += 4) {
    if (i !== 4) brands.add(code(type, i));
  }
  if (
    !["heic", "heix", "mif1"].some((brand) => brands.has(brand)) ||
    ["avif", "avis", "msf1", "hevc", "hevx"].some((brand) => brands.has(brand)) ||
    file.some(({ name }) => name === "moov")
  )
    throw new Error();
  required(file, "mdat");
  const meta = boxes(required(file, "meta"), 4);
  required(meta, "iloc");
  required(meta, "iinf");
  const iprp = boxes(required(meta, "iprp"));
  const properties = boxes(required(iprp, "ipco"));
  if (!properties.some(({ name }) => name === "hvcC")) throw new Error();
  for (const { name, data } of properties) {
    if (name === "ispe") checkSize(data.getUint32(4), data.getUint32(8));
  }
  const primary = primaryProperties(meta, properties, required(iprp, "ipma"));
  const size = required(primary, "ispe");
  let width = size.getUint32(4);
  let height = size.getUint32(8);
  if (primary.some(({ name }) => name === "irot")) {
    const rotation = required(primary, "irot").getUint8(0);
    if (rotation > 3) throw new Error();
    // The native decoder applies irot. Expect upright dimensions, never
    // rotate a second time using an accompanying EXIF orientation.
    if (rotation % 2) [width, height] = [height, width];
  }
  const chart = colorChart(required(primary, "colr"));
  return { width, height, chart };
}
