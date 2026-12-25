import {
  type CropResult,
  fitCrop,
  type Mark,
  type Marks,
  type Point,
  type Size,
} from "../core/geometry";
import { decodePhoto, makePreview, PhotoError, type PhotoSource, readPhoto } from "../core/photo";
import type { Age } from "../profiles/usPassportPrint";

type Alignment =
  | { state: "placing" | "order" | "coverage"; marks: Partial<Marks> }
  | { state: "ready" | "confirmed"; marks: Marks; crop: Extract<CropResult, { ok: true }> };

function align(source: Size, age: Age, marks: Partial<Marks>): Alignment {
  const crop = fitCrop({ source, age, marks });
  if (crop.ok) return { state: "ready", marks: marks as Marks, crop };
  const code = crop.findings[0]?.code;
  if (code === "missing-mark") return { state: "placing", marks };
  return { state: code === "invalid-order" ? "order" : "coverage", marks };
}

export interface Revision {
  readonly id: number;
  readonly revision: number;
}

export interface Photo extends Revision {
  readonly width: number;
  readonly height: number;
  readonly preview: HTMLCanvasElement;
  readonly alignment: Alignment;
  readonly previous?: { marks: Partial<Marks>; selected: Mark };
}

interface State {
  readonly age: Age;
  readonly photo?: Photo;
  readonly pending: boolean;
  readonly error?: string;
}

export class PhotoSession {
  #state: State = { age: "Adult", pending: false };
  #listeners = new Set<() => void>();
  #source?: PhotoSource;
  #active?: ImageBitmap;
  #selection = 0;
  #idle = Promise.resolve();

  snapshot = () => this.#state;

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #update(state: State) {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }

  isCurrent({ id, revision }: Revision) {
    return this.#state.photo?.id === id && this.#state.photo.revision === revision;
  }

  #revise(age: Age, marks: Partial<Marks>, previous?: Photo["previous"]) {
    const { photo } = this.#state;
    this.#update({
      ...this.#state,
      age,
      photo: photo && {
        ...photo,
        revision: photo.revision + 1,
        alignment: align(photo, age, marks),
        previous,
      },
    });
  }

  edit(age = this.#state.age) {
    const { photo } = this.#state;
    this.#revise(age, photo?.alignment.marks ?? {}, photo?.previous);
  }

  place(mark: Mark, point: Point) {
    const { photo, age } = this.#state;
    if (!photo) return;
    const { marks } = photo.alignment;
    const last = marks[mark];
    if (last?.x === point.x && last.y === point.y) return;
    this.#revise(age, { ...marks, [mark]: point }, { marks, selected: mark });
  }

  undo() {
    const { photo, age } = this.#state;
    if (!photo?.previous) return;
    this.#revise(age, photo.previous.marks);
    return photo.previous.selected;
  }

  resetMarks(selected: Mark) {
    const { photo, age } = this.#state;
    if (!photo) return;
    this.#revise(age, {}, { marks: photo.alignment.marks, selected });
  }

  confirmMarks() {
    const { photo, pending } = this.#state;
    if (!photo || pending || photo.alignment.state !== "ready") return;
    this.#update({
      ...this.#state,
      photo: { ...photo, alignment: { ...photo.alignment, state: "confirmed" } },
    });
  }

  // Serialize full-size decodes, including replacements, even after a failed operation.
  #run<T>(operation: () => Promise<T>) {
    const result = this.#idle.then(operation);
    this.#idle = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  select(file: Blob) {
    const id = ++this.#selection;
    this.#update({ ...this.#state, pending: true, error: undefined });
    return this.#run(async () => {
      if (id !== this.#selection) return;
      try {
        const source = await readPhoto(file);
        if (id !== this.#selection) return;
        const image = await decodePhoto(source);
        try {
          if (id !== this.#selection) return;
          const preview = makePreview(image);
          this.#clear();
          this.#source = source;
          this.#update({
            age: this.#state.age,
            photo: {
              id,
              revision: 0,
              width: image.width,
              height: image.height,
              preview,
              alignment: { state: "placing", marks: {} },
            },
            pending: false,
          });
        } finally {
          image.close();
        }
      } catch (error) {
        if (id !== this.#selection) return;
        this.#update({
          ...this.#state,
          pending: false,
          error:
            error instanceof PhotoError
              ? error.message
              : "Can’t show that photo. Try a smaller copy.",
        });
      }
    });
  }

  withOriginal<T>(version: Revision, use: (image: ImageBitmap) => T) {
    return this.#run(async () => {
      if (!this.#source || !this.isCurrent(version)) return;
      try {
        this.#active = await decodePhoto(this.#source);
        if (!this.isCurrent(version)) return;
        const result = await use(this.#active);
        if (this.isCurrent(version)) return result;
      } catch (error) {
        if (this.isCurrent(version)) throw error;
      } finally {
        this.#active?.close();
        this.#active = undefined;
      }
    });
  }

  cancel() {
    this.#selection++;
    this.#update({ ...this.#state, pending: false, error: undefined });
  }

  #clear() {
    this.#source = undefined;
    this.#active?.close();
    this.#active = undefined;
    const canvas = this.#state.photo?.preview;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  reset() {
    this.#selection++;
    this.#clear();
    this.#update({ age: "Adult", pending: false });
  }
}
