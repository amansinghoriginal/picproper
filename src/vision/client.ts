import type { Size } from "../core/geometry";
import type { Photo } from "../session/PhotoSession";
import { type Suggestion, valid } from "./landmarks";

export type Inventory = Record<
  "worker" | "wasm" | "detector" | "mesh",
  { path: string; hash: string }
>;

async function read(cacheName: string, { path, hash }: Inventory["worker"]) {
  const response = await caches.match(path, { cacheName });
  if (response?.status !== 200) throw new Error("Missing asset");
  const bytes = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  if (btoa(String.fromCharCode(...new Uint8Array(digest))) !== hash)
    throw new Error("Unverified asset");
  return bytes;
}

export class LandmarkWorker {
  #worker?: Worker;
  #pending?: (reply: unknown) => void;
  #id = 0;

  get available() {
    return !!this.#worker;
  }

  stop = () => {
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#pending?.(undefined);
  };

  #wait() {
    return new Promise<unknown>((resolve) => {
      const deadline = window.setTimeout(this.stop, 3000);
      this.#pending = (reply) => {
        clearTimeout(deadline);
        this.#pending = undefined;
        resolve(reply);
      };
    });
  }

  async start(cacheName: string, files: Inventory) {
    const waiting = this.#wait();
    window.addEventListener("pagehide", this.stop, { once: true });
    let url: string | undefined;
    try {
      const assets = Promise.all([
        read(cacheName, files.worker),
        read(cacheName, files.wasm),
        read(cacheName, files.detector),
        read(cacheName, files.mesh),
      ]);
      const bytes = await Promise.race([assets, waiting.then(() => undefined)]);
      if (!bytes || !this.#pending) return;
      const [script, wasm, detector, mesh] = bytes;
      url = URL.createObjectURL(new Blob([script], { type: "text/javascript" }));
      const worker = new Worker(url, { type: "module", name: "landmarks" });
      this.#worker = worker;
      worker.onerror = (event) => {
        event.preventDefault();
        this.stop();
      };
      worker.onmessageerror = this.stop;
      worker.onmessage = ({ data }) => this.#pending?.(data);
      worker.postMessage({ wasm, detector, mesh }, [wasm, detector, mesh]);
      if ((await waiting) !== "ready") this.stop();
    } catch {
      this.stop();
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }

  async #request(image: ImageData, original?: Size) {
    if (!this.#worker || this.#pending) return;
    const id = ++this.#id;
    const waiting = this.#wait();
    this.#worker.postMessage(original ? { id, image, original } : { id, image }, [
      image.data.buffer,
    ]);
    const reply = await waiting;
    if (
      !reply ||
      typeof reply !== "object" ||
      !("id" in reply) ||
      reply.id !== id ||
      !("result" in reply)
    )
      throw new Error("Invalid reply");
    return reply.result;
  }

  async checkFaces(tile: ImageData) {
    if (!this.#worker || this.#pending) return;
    try {
      // Transfer only a copy. The exact original tile remains available for printing.
      const result = await this.#request(new ImageData(tile.data.slice(), tile.width, tile.height));
      if (result === "single" || result === "multiple" || result === "uncertain") return result;
      throw new Error("Invalid face check");
    } catch {
      this.stop();
    }
  }

  async suggest(photo: Photo): Promise<Suggestion | null | undefined> {
    if (!this.#worker || this.#pending) return;
    try {
      const { preview, width, height } = photo;
      const image = preview.getContext("2d")?.getImageData(0, 0, preview.width, preview.height);
      if (!image) return;
      const reply = await this.#request(image, { width, height });
      if (reply === null) return null;
      // Never accept a fourth point, an opaque payload or mutable references.
      if (!reply || typeof reply !== "object" || Object.keys(reply).length !== 3)
        throw new Error("Invalid suggestion");
      const { leftEye, rightEye, chin } = reply as Suggestion;
      const copy = ({ x, y }: Suggestion["chin"]) => Object.freeze({ x, y });
      const result = { leftEye: copy(leftEye), rightEye: copy(rightEye), chin: copy(chin) };
      if (!valid(photo, result)) throw new Error("Invalid suggestion");
      return Object.freeze(result);
    } catch {
      this.stop();
    }
  }
}
