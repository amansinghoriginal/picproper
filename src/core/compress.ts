interface Raster {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

// Keep both functions self-contained: the same bundled code runs in the Blob
// worker and, if workers are unavailable, on the page. No imports or loader.
async function compress({ width, height, rgba }: Raster, signal?: AbortSignal) {
  const rows = new Uint8Array(height * (1 + width * 3));
  let offset = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (i % (width * 4) === 0) offset++; // Filter 0 at the start of each row.
    rows[offset++] = Number(rgba[i]);
    rows[offset++] = Number(rgba[i + 1]);
    rows[offset++] = Number(rgba[i + 2]);
  }
  // WebKit may read a worker's Blob stream through a new blob: request.
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(rows);
      controller.close();
    },
  }).pipeThrough(new CompressionStream("deflate"), { signal });
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function serve(pack: typeof compress) {
  self.onmessage = async ({ data }) => {
    try {
      const bytes = await pack(data);
      self.postMessage(bytes, { transfer: [bytes.buffer] });
    } catch {
      self.postMessage(null);
    }
  };
  self.postMessage(typeof CompressionStream === "function" ? "ready" : null);
}

let worker: Worker | undefined;
let pending: ((result: unknown) => void) | undefined;
const cancelled = Symbol();

function stop(reason: null | typeof cancelled = null) {
  worker?.terminate();
  worker = undefined;
  pending?.(reason);
}

function cancel() {
  stop(cancelled);
}

function receive(timeout: number, signal?: AbortSignal) {
  return new Promise<unknown>((resolve) => {
    const timer = window.setTimeout(stop, timeout);
    signal?.addEventListener("abort", cancel);
    pending = (result) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      pending = undefined;
      resolve(result);
    };
  });
}

export async function prepareCompressor() {
  let url: string | undefined;
  try {
    const script = new Blob([`(${serve})(${compress})`], { type: "text/javascript" });
    url = URL.createObjectURL(script);
    worker = new Worker(url);
    worker.onerror = (event) => {
      event.preventDefault();
      stop();
    };
    worker.onmessageerror = () => stop();
    worker.onmessage = ({ data }) => pending?.(data);
    window.addEventListener("pagehide", cancel, { once: true });
    if ((await receive(3000)) !== "ready") stop();
  } catch {
    stop();
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
}

export async function compressRows(raster: Raster, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!worker || pending) return compress(raster, signal);
  const reply = receive(15_000, signal);
  try {
    // Keep the original snapshot on the page for independent pixel comparison.
    worker.postMessage(raster);
  } catch {
    stop();
  }
  const result = await reply;
  if (result === cancelled) throw new DOMException("Sheet discarded", "AbortError");
  signal?.throwIfAborted();
  if (result instanceof Uint8Array) return result;
  stop();
  return compress(raster, signal);
}
