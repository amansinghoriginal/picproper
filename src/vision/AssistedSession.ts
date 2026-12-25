import type { Mark } from "../core/geometry";
import { type Photo, PhotoSession } from "../session/PhotoSession";
import type { CropChecks } from "../session/Review";
import type { LandmarkWorker } from "./client";
import type { Suggestion } from "./landmarks";

export class AssistedSession extends PhotoSession {
  #worker: LandmarkWorker;
  #pending?: Photo;
  // The preview survives point edits, but not removal or replacement.
  #initial = new WeakMap<HTMLCanvasElement, Suggestion | null>();

  constructor(
    worker: LandmarkWorker,
    changed: () => void,
    checkCrop: (tile: ImageData) => Promise<CropChecks>,
  ) {
    super(checkCrop);
    this.#worker = worker;
    this.subscribe(() => {
      const { photo, pending } = this.snapshot();
      if (this.#pending && (this.#pending !== photo || pending)) this.manual();
      if (!photo || pending || photo.revision || this.#initial.has(photo.preview)) return;
      this.#initial.set(photo.preview, null);
      if (!worker.available) return;
      this.#pending = photo;
      void worker.suggest(photo).then((marks) => {
        if (this.#pending !== photo || !this.isCurrent(photo)) return;
        this.#pending = undefined;
        if (marks) {
          this.#initial.set(photo.preview, marks);
          this.replaceMarks(marks);
        }
        changed();
      });
    });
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
    if (!this.#pending) return;
    this.#pending = undefined;
    this.#worker.stop();
  }

  override resetMarks(selected: Mark) {
    const { photo } = this.snapshot();
    if (photo) this.replaceMarks(this.#initial.get(photo.preview) ?? {}, selected);
  }

  override reset() {
    this.#worker.stop();
    this.#initial = new WeakMap();
    super.reset();
  }
}
