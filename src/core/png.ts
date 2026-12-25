const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

export function chunkCrc(data: DataView, start: number, end: number) {
  let crc = 0xffffffff;
  for (let i = start + 4; i < end - 4; i++) {
    const index = (crc ^ data.getUint8(i)) & 0xff;
    crc = (crc >>> 8) ^ Number(crcTable[index]);
  }
  return ~crc >>> 0;
}

export function checkChunkCrc(data: DataView, start: number, end: number) {
  if (chunkCrc(data, start, end) !== data.getUint32(end - 4))
    throw new Error("Invalid PNG checksum");
}

// Each Adam7 pass has its own byte-aligned rows, including a filter byte per row.
const adam7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

function* rowSizes(header: DataView) {
  const width = header.getUint32(16);
  const height = header.getUint32(20);
  const depth = header.getUint8(24);
  const color = header.getUint8(25);
  const channels = [1, 0, 3, 1, 2, 0, 4][color];
  const interlace = header.getUint8(28);
  if (
    !channels ||
    ![1, 2, 4, 8, 16].includes(depth) ||
    interlace > 1 ||
    (color === 3 && depth === 16) ||
    (channels > 1 && depth < 8)
  ) {
    throw new Error("Invalid PNG header");
  }
  const passes = interlace ? adam7 : ([[0, 0, 1, 1]] as const);
  for (const [x, y, dx, dy] of passes) {
    if (x >= width) continue;
    const columns = Math.ceil((width - x) / dx);
    const size = 1 + Math.ceil((columns * channels * depth) / 8);
    for (let row = y; row < height; row += dy) yield size;
  }
}

// Native decoders can synthesize blank pixels on malformed input. Check the
// compressed stream without retaining a second full-size pixel buffer.
export async function checkPngRows(header: DataView, parts: BlobPart[], signal?: AbortSignal) {
  const rows = rowSizes(header);
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream("deflate"));
  let filter = 0;
  for await (const block of stream) {
    // Aborting pipeThrough directly can surface an uncaught AbortError in Firefox.
    // Exiting the loop cancels the reader at the next in-memory block instead.
    signal?.throwIfAborted();
    while (filter < block.length) {
      const row = rows.next();
      if (row.done || Number(block[filter]) > 4) throw new Error("Invalid PNG row");
      filter += row.value;
    }
    filter -= block.length;
  }
  if (filter || !rows.next().done) throw new Error("Missing PNG data");
}
