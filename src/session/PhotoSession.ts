import { decodePhoto, makePreview, PhotoError, type PhotoSource, readPhoto } from "../core/photo";
import type { Age } from "../profiles/usPassportPrint";

export interface Revision {
  readonly id: number;
  readonly revision: number;
}

export interface Photo extends Revision {
  readonly width: number;
  readonly height: number;
  readonly preview: HTMLCanvasElement;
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

  edit(age = this.#state.age) {
    const { photo } = this.#state;
    this.#update({
      ...this.#state,
      age,
      photo: photo && { ...photo, revision: photo.revision + 1 },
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
            photo: { id, revision: 0, width: image.width, height: image.height, preview },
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
