import type { Mark } from "../core/geometry";
import { type Photo, PhotoSession } from "../session/PhotoSession";
import type { CropChecks } from "../session/Review";
import type { LandmarkWorker } from "./client";
import type { Suggestion } from "./landmarks";

export class AssistedSession extends PhotoSession {
  #worker: LandmarkWorker;
  #pending?: { photo: Photo };
  #running = false;
  #changed: () => void;
  // The preview survives point edits, but not removal or replacement.
  #initial = new WeakMap<HTMLCanvasElement, Suggestion | null>();

  constructor(
    worker: LandmarkWorker,
    changed: () => void,
    checkCrop?: (tile: ImageData) => Promise<CropChecks>,
  ) {
    super(checkCrop);
    this.#worker = worker;
    this.#changed = changed;
    this.subscribe(() => {
      const { photo, pending } = this.snapshot();
      if (pending || this.#pending?.photo !== photo) this.#pending = undefined;
      if (
        !photo ||
        pending ||
        this.#pending ||
        !worker.available ||
        this.#initial.has(photo.preview) ||
        Object.keys(photo.alignment.marks).length
      )
        return;
      this.#pending = { photo };
      if (!this.#running) void this.#suggest();
    });
  }

  // Drain the single worker's previous job, then run only the latest open photo.
  // A return to the same revision still gets a new request identity.
  async #suggest() {
    this.#running = true;
    while (this.#pending) {
      const task = this.#pending;
      const marks = await this.#worker.suggest(task.photo);
      if (this.#pending !== task) continue;
      this.#pending = undefined;
      if (!this.isCurrent(task.photo)) continue;
      this.#initial.set(task.photo.preview, marks ?? null);
      if (marks) this.replaceMarks(marks);
      this.#changed();
    }
    this.#running = false;
  }

  get status() {
    const { photo } = this.snapshot();
    if (this.#pending) return "checking";
    if (photo && this.#initial.get(photo.preview)) return "suggested";
    if (photo || !this.#worker.available) return "manual";
    return "available";
  }

  // Even aiming a point is a manual decision, before the first edit commits.
  manual() {
    // A replacement suspends inference but leaves the previous board editable.
    const { photo } = this.snapshot();
    if (!photo || this.#initial.has(photo.preview)) return;
    this.#initial.set(photo.preview, null);
    this.#pending = undefined;
    this.#changed();
  }

  override resetMarks(selected: Mark) {
    const { photo } = this.snapshot();
    if (photo) this.replaceMarks(this.#initial.get(photo.preview) ?? {}, selected);
  }

  override reset() {
    this.#pending = undefined;
    this.#initial = new WeakMap();
    super.reset();
  }
}
