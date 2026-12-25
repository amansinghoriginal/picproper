import { type CropResult, fitCrop, type Mark, type Point, type Size } from "../core/geometry";
import { decodePhoto, makePreview, PhotoError, type PhotoSource, readPhoto } from "../core/photo";
import { RenderError, renderTile } from "../core/render";
import { type Age, usPassportPrint } from "../profiles/usPassportPrint";
import { maxCopies } from "./PrintQueue";
import {
  type Approval,
  automatic,
  type CropChecks,
  display,
  type Framing,
  type Review,
  reviewWarnings,
  startReview,
} from "./Review";

type SavedMarks = { readonly [K in Mark]: Readonly<Point> };
type Alignment = Readonly<
  | { state: "placing" | "order" | "coverage"; marks: Partial<SavedMarks> }
  | { state: "ready" | "confirmed"; marks: SavedMarks; crop: Extract<CropResult, { ok: true }> }
>;

function align(source: Size, age: Age, marks: Partial<SavedMarks>): Alignment {
  const crop = fitCrop({ source, age, marks });
  if (crop.ok) return { state: "ready", marks: marks as SavedMarks, crop };
  const code = crop.findings[0]?.code;
  if (code === "missing-mark") return { state: "placing", marks };
  return { state: code === "invalid-order" ? "order" : "coverage", marks };
}

export interface Revision {
  readonly id: number;
  readonly revision: number;
}

export interface Photo extends Revision {
  readonly loading?: false;
  readonly skipped: boolean;
  readonly copies: number;
  readonly width: number;
  readonly height: number;
  readonly preview: HTMLCanvasElement;
  readonly alignment: Alignment;
  readonly previous?: Readonly<{ marks: Partial<SavedMarks>; selected: Mark }>;
  readonly review?: Review;
}

export type Item = Photo | { readonly id: number; readonly loading: true };
export type PrintFormat = "PNG" | "JPEG";

interface State {
  readonly age: Age;
  readonly format: PrintFormat;
  readonly items: readonly Item[];
  readonly photo?: Photo;
  readonly pending: boolean;
  readonly error?: string;
  readonly notices: readonly string[];
}

type Update = Partial<State> & { previewOnly?: boolean };

const empty: State = Object.freeze({
  age: "Adult",
  format: "PNG",
  items: Object.freeze([]),
  pending: false,
  notices: Object.freeze([]),
});

function revised(
  photo: Photo,
  age: Age,
  marks: Partial<SavedMarks>,
  previous?: Photo["previous"],
): Photo {
  return {
    ...photo,
    revision: photo.revision + 1,
    alignment: align(photo, age, marks),
    previous,
    review: undefined,
  };
}

function changeGuidance(item: Item, age: Age): Item {
  if (item.loading) return item;
  const next = revised(item, age, item.alignment.marks, item.previous);
  if (!item.review || next.alignment.state !== "ready") return next;
  const confirmed: Photo = { ...next, alignment: { ...next.alignment, state: "confirmed" } };
  return { ...confirmed, review: startReview(confirmed, age, item.review.framing) };
}

function freezeItem(item: Item) {
  if (Object.isFrozen(item)) return;
  if (!item.loading) {
    Object.freeze(item.alignment.marks);
    Object.freeze(item.alignment);
    if (item.previous) Object.freeze(item.previous);
    if (item.review) Object.freeze(item.review);
  }
  Object.freeze(item);
}

export class PhotoSession {
  #checkCrop?: (tile: ImageData) => Promise<CropChecks>;
  #state = empty;
  #listeners = new Set<() => void>();
  #sources = new Map<number, PhotoSource>();
  #imports = new Map<number, Blob>();
  #rendering = new WeakSet<Review>();
  #replacement?: number;
  #active?: { id: number; image: ImageBitmap };
  #selection = 0;
  #idle = Promise.resolve();

  constructor(checkCrop?: (tile: ImageData) => Promise<CropChecks>) {
    this.#checkCrop = checkCrop;
  }

  snapshot = () => this.#state;

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #releaseObsolete(items: readonly Item[]) {
    for (const old of this.#state.items) {
      const next = items.find((item) => item.id === old.id);
      if (old === next) continue;
      if (!next) {
        this.#imports.delete(old.id);
        this.#sources.delete(old.id);
        if (this.#active?.id === old.id) this.#active.image.close();
        if (!old.loading) old.preview.width = old.preview.height = 0;
      }
      const canvas = !old.loading && old.review?.pixels?.canvas;
      if (canvas && (next?.loading || next?.review?.pixels?.canvas !== canvas)) {
        canvas.width = canvas.height = 0;
      }
    }
  }

  #update({ previewOnly, ...changes }: Update) {
    const state = { ...this.#state, ...changes };
    if (changes.items) {
      this.#releaseObsolete(state.items);
      state.items.forEach(freezeItem);
      Object.freeze(state.items);
      state.photo = state.items.find(
        (item): item is Photo => !item.loading && item.id === state.photo?.id,
      );
    }
    Object.freeze(state.notices);
    const changed = state.photo?.review !== this.#state.photo?.review;
    this.#state = Object.freeze(state);
    // Guidance can invalidate a whole batch. Only render the open crop.
    if (changed && !previewOnly) this.finishAdjustment();
    for (const listener of this.#listeners) listener();
  }

  #replace(photo: Photo, changes?: Pick<Update, "photo" | "previewOnly">) {
    const items = this.#state.items.map((item) => (item.id === photo.id ? photo : item));
    this.#update({ items, ...changes });
  }

  isCurrent({ id, revision }: Revision) {
    return this.#state.photo?.id === id && this.#state.photo.revision === revision;
  }

  open(id?: number) {
    if (this.#state.pending) return;
    const item = this.#state.items.find((entry) => entry.id === id);
    if (item?.loading || (id !== undefined && !item)) return;
    if (item?.skipped) {
      const photo = { ...item, skipped: false };
      this.#replace(photo, { photo });
    } else {
      this.#update({ photo: item, error: undefined });
    }
  }

  next() {
    const { items, photo } = this.#state;
    const index = photo ? items.indexOf(photo) : -1;
    const candidates = photo ? [...items.slice(index + 1), ...items.slice(0, index)] : items;
    return candidates.find(
      (item): item is Photo => !item.loading && !item.skipped && !item.review?.approval,
    );
  }

  skip() {
    const { photo, pending } = this.#state;
    if (!photo || pending) return;
    this.#replace(
      {
        ...photo,
        revision: photo.revision + 1,
        skipped: true,
        review: photo.review && { ...photo.review, approval: undefined },
      },
      { photo: this.next() },
    );
  }

  remove(id: number) {
    const items = this.#state.items.filter((item) => item.id !== id);
    if (items.length === this.#state.items.length) return;
    if (!items.length) this.reset();
    else this.#update({ items });
  }

  edit(age?: Age) {
    const { photo, items } = this.#state;
    if (age === this.#state.age) return;
    if (age) this.#update({ age, items: items.map((item) => changeGuidance(item, age)) });
    else if (photo)
      this.#replace(revised(photo, this.#state.age, photo.alignment.marks, photo.previous));
  }

  place(mark: Mark, { x, y }: Point) {
    const { photo, age } = this.#state;
    if (!photo) return;
    const { marks } = photo.alignment;
    const last = marks[mark];
    if (last?.x === x && last.y === y) return;
    const point = Object.freeze({ x, y });
    this.#replace(revised(photo, age, { ...marks, [mark]: point }, { marks, selected: mark }));
  }

  undo() {
    const { photo, age } = this.#state;
    if (!photo?.previous) return;
    this.#replace(revised(photo, age, photo.previous.marks));
    return photo.previous.selected;
  }

  protected replaceMarks(marks: Partial<SavedMarks>, selected?: Mark) {
    const { photo, age } = this.#state;
    if (!photo) return;
    const previous = selected && { marks: photo.alignment.marks, selected };
    this.#replace(revised(photo, age, marks, previous));
  }

  resetMarks(selected: Mark) {
    this.replaceMarks({}, selected);
  }

  confirmMarks() {
    const { photo, pending } = this.#state;
    if (!photo || pending || photo.alignment.state !== "ready") return;
    this.#review(
      { ...photo, alignment: { ...photo.alignment, state: "confirmed" } },
      this.#state.age,
      automatic,
    );
  }

  adjust(changes?: Partial<Framing>, mode: "preview" | "check" = "check") {
    const { photo, age } = this.#state;
    if (!photo?.review || photo.alignment.state !== "confirmed") return;
    const current = photo.review.framing;
    const framing = changes ? Object.freeze({ ...current, ...changes }) : automatic;
    if (
      !photo.review.error &&
      (Object.keys(automatic) as (keyof Framing)[]).every((key) => framing[key] === current[key])
    )
      return;
    this.#review({ ...photo, revision: photo.revision + 1 }, age, framing, mode === "preview");
  }

  #review(photo: Photo, age: Age, framing: Framing, previewOnly = false) {
    this.#replace({ ...photo, review: startReview(photo, age, framing) }, { previewOnly });
  }

  finishAdjustment() {
    const { photo } = this.#state;
    const review = photo?.review;
    if (photo && review?.crop.ok && !review.pixels && !review.error) {
      void this.#render(photo, review);
    }
  }

  async #render(photo: Photo, review: Review) {
    // Navigation preserves the review object; edits and retries replace it.
    if (this.#rendering.has(review)) return;
    this.#rendering.add(review);
    let result: Review;
    try {
      const tile = await this.withOriginal(photo, (image) => renderTile(image, review.crop));
      if (!tile || this.#state.photo?.review !== review) return;
      // Publish pixels and findings together. A pending check cannot be approved.
      let checks: CropChecks | undefined;
      if (this.#checkCrop) {
        try {
          const { warnings, unavailable } = await this.#checkCrop(tile);
          checks = Object.freeze({
            warnings: Object.freeze([...warnings]),
            unavailable: Object.freeze([...unavailable]),
          });
        } catch {
          checks = { warnings: [], unavailable: ["optional photo checks"] };
        }
        if (this.#state.photo?.review !== review) return;
      }
      result = { ...review, pixels: display(tile), checks };
    } catch (error) {
      if (this.#state.photo?.review !== review) return;
      result = {
        ...review,
        error:
          error instanceof RenderError || error instanceof PhotoError
            ? error.message
            : "Couldn’t show the crop. Try again or choose another photo.",
      };
    } finally {
      this.#rendering.delete(review);
    }
    this.#replace({ ...photo, review: result });
  }

  approve(version: Revision, decision: "use" | "override") {
    const { photo, pending, age } = this.#state;
    const review = photo?.review;
    if (
      !photo ||
      pending ||
      photo.skipped ||
      !this.isCurrent(version) ||
      photo.alignment.state !== "confirmed" ||
      !review?.crop.ok ||
      !review.pixels ||
      review.approval
    )
      return;
    const override = reviewWarnings(review).length > 0;
    if (override !== (decision === "override")) return;
    const approval = Object.freeze({
      id: photo.id,
      revision: photo.revision,
      age,
      override,
      tile: review.pixels.tile,
    });
    this.#replace({ ...photo, review: { ...review, approval } });
    return approval;
  }

  isApproved(approval: Approval) {
    const { pending, items, age } = this.#state;
    return (
      !pending &&
      approval.age === age &&
      items.some(
        (item) =>
          !item.loading &&
          !item.skipped &&
          item.review?.approval === approval &&
          item.id === approval.id &&
          item.revision === approval.revision,
      )
    );
  }

  approvals() {
    return this.#state.items.flatMap((item) => {
      const approval = !item.loading && item.review?.approval;
      return approval && this.isApproved(approval) ? [approval] : [];
    });
  }

  setFormat(format: PrintFormat) {
    if (format !== this.#state.format) this.#update({ format });
  }

  setCopies(approval: Approval, copies: number) {
    if (!Number.isInteger(copies) || copies < 1 || copies > maxCopies || !this.isApproved(approval))
      return;
    const item = this.#state.items.find((item) => item.id === approval.id);
    if (item && !item.loading && item.copies !== copies) this.#replace({ ...item, copies });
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
    if (this.#state.items.length > 1 || this.#state.items[0]?.loading) return;
    if (this.#replacement) this.#imports.delete(this.#replacement);
    const id = this.#reserve(file);
    this.#replacement = id;
    this.#update({ pending: true, error: undefined, notices: [] });
    return this.#load(id);
  }

  add(files: readonly Blob[], limit: 6 | 12) {
    if (!files.length) return;
    if (this.#state.pending) this.cancel();
    const { items } = this.#state;
    const room = Math.max(0, limit - items.length);
    const additions = files.slice(0, room).map((file) => ({
      id: this.#reserve(file),
      loading: true as const,
    }));
    const notices =
      files.length > room
        ? [
            room
              ? `Only the first ${room} of ${files.length} files fit the ${limit}-photo limit. The rest weren’t added.`
              : `No files added. The ${limit}-photo limit was already reached.`,
          ]
        : [];
    this.#update({ items: [...items, ...additions], photo: undefined, notices, error: undefined });
    return Promise.all(additions.map(({ id }, index) => this.#load(id, index + 1)));
  }

  #reserve(file: Blob) {
    const id = ++this.#selection;
    // Queued jobs hold IDs, not filenames or references to removed files.
    this.#imports.set(id, file.slice(0, file.size, file.type));
    return id;
  }

  #load(id: number, position?: number) {
    return this.#run(async () => {
      const file = this.#imports.get(id);
      if (!file) return;
      const current = () => this.#imports.has(id);
      try {
        const source = await readPhoto(file);
        if (!current()) return;
        const image = await decodePhoto(source, current);
        if (!image) return;
        try {
          if (!current()) return;
          const photo: Photo = {
            id,
            revision: 0,
            skipped: false,
            copies: usPassportPrint.requirements.copies,
            width: image.width,
            height: image.height,
            preview: makePreview(image),
            alignment: { state: "placing", marks: {} },
          };
          this.#sources.set(id, source);
          if (position) this.#replace(photo);
          else this.#update({ items: [photo], photo, pending: false });
        } finally {
          image.close();
        }
      } catch (error) {
        if (!current()) return;
        const message =
          error instanceof PhotoError
            ? error.message
            : "Can’t show that photo. Try a smaller copy.";
        if (position) {
          this.#update({
            items: this.#state.items.filter((item) => item.id !== id),
            notices: [...this.#state.notices, `File ${position}: ${message}`],
          });
        } else this.#update({ pending: false, error: message });
      } finally {
        this.#imports.delete(id);
        if (id === this.#replacement) this.#replacement = undefined;
      }
    });
  }

  withOriginal<T>(version: Revision, use: (image: ImageBitmap) => T) {
    return this.#run(async () => {
      const source = this.#sources.get(version.id);
      const current = () => this.isCurrent(version);
      if (!source || !current()) return;
      try {
        const image = await decodePhoto(source, current);
        if (!image) return;
        this.#active = { id: version.id, image };
        if (!current()) return;
        const result = await use(image);
        if (current()) return result;
      } catch (error) {
        if (current()) throw error;
      } finally {
        this.#active?.image.close();
        this.#active = undefined;
      }
    });
  }

  cancel() {
    if (this.#replacement) this.#imports.delete(this.#replacement);
    this.#replacement = undefined;
    this.#update({ pending: false, error: undefined });
  }

  reset() {
    this.#imports.clear();
    this.#replacement = undefined;
    this.#update({ ...empty, photo: undefined, error: undefined });
  }
}
