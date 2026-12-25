import {
  type KeyboardEventHandler,
  type PointerEvent,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Mark, Point, Size } from "../core/geometry";
import { usPassportPrint } from "../profiles/usPassportPrint";
import type { Photo } from "../session/PhotoSession";

const { marks: order } = usPassportPrint;
export const maxZoom = 6;
export const fitView = { zoom: 1, x: 0, y: 0 };
type View = typeof fitView;
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));

// View offsets are fractions of the visible board; marks stay in upright source pixels.
export function inspect(size: Size, point: Point, scale: number, at = { x: 0.5, y: 0.5 }) {
  const zoom = clamp(scale, 1, maxZoom);
  return {
    zoom,
    x: clamp(at.x - (point.x / size.width) * zoom, 1 - zoom, 0),
    y: clamp(at.y - (point.y / size.height) * zoom, 1 - zoom, 0),
  };
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

type Draft = { name: Mark; point: Point; at: Point; scale: number };

function Loupe({ photo, draft }: { photo: Photo; draft: Draft }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { point, at, scale } = draft;
  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node) return;
    node.width = node.height = 112;
    return () => {
      node.width = node.height = 0;
    };
  }, []);
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const zoom = scale * 2.5;
    ctx.clearRect(0, 0, 112, 112);
    ctx.drawImage(
      photo.preview,
      56 - point.x * zoom,
      56 - point.y * zoom,
      photo.width * zoom,
      photo.height * zoom,
    );
  }, [photo, point, scale]);
  return (
    <span
      className="loupe"
      aria-hidden="true"
      style={{
        left: `clamp(50px, ${at.x}px, 100% - 50px)`,
        top: at.y < 154 ? at.y + 94 : at.y - 94,
      }}
    >
      <canvas ref={canvas} />
    </span>
  );
}

type Props = {
  photo: Photo;
  selected: Mark;
  cursor: Point;
  view: View;
  onPlace: (name: Mark, point: Point) => void;
  onView: (view: View) => void;
  ref: Ref<HTMLButtonElement>;
  label: string;
  onKeyDown: KeyboardEventHandler;
};

export function PhotoBoard({
  photo,
  selected,
  cursor,
  view,
  onPlace,
  onView,
  ref,
  label,
  onKeyDown,
}: Props) {
  const { width, height, preview, alignment } = photo;
  const { marks } = alignment;
  const image = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    image.current?.replaceChildren(preview);
    return () => preview.remove();
  }, [preview]);

  const [draft, setDraft] = useState<Draft>();
  const pointers = useRef(new Map<number, Point>()).current;
  const gesture = useRef<{ start: Point; drag?: Mark } | null>(null);
  const pinch = useRef<{ anchor: Point; scale: number } | null>(null);

  useLayoutEffect(() => {
    // The second finger can land in the margin outside the captured board.
    function cancelPlacement(event: globalThis.PointerEvent) {
      if (event.pointerType === "touch" && !event.isPrimary) {
        gesture.current = null;
        setDraft(undefined);
      }
    }
    document.addEventListener("pointerdown", cancelPlacement, true);
    return () => document.removeEventListener("pointerdown", cancelPlacement, true);
  }, []);

  function pointer(event: PointerEvent<HTMLButtonElement>) {
    const { currentTarget, pointerId, type } = event;
    const rect = currentTarget.getBoundingClientRect();
    const at = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const relative = (p: Point) => ({ x: p.x / rect.width, y: p.y / rect.height });
    const source = (p: Point) => ({
      x: clamp(((p.x - view.x) * width) / view.zoom, 0, width),
      y: clamp(((p.y - view.y) * height) / view.zoom, 0, height),
    });
    if (type === "pointerdown") {
      if (event.button !== 0) return;
      currentTarget.setPointerCapture(pointerId);
      gesture.current = pointers.size === 0 && event.isPrimary ? { start: at } : null;
    } else if (!pointers.has(pointerId)) return;
    pointers.set(pointerId, at);

    if (type === "pointermove" || type === "pointerdown") {
      const [a, b] = pointers.values();
      if (a && b) {
        // Once a second finger joins, no release can place a point.
        setDraft(undefined);
        const mid = relative({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        const span = Math.max(1, distance(a, b));
        pinch.current ??= { anchor: source(mid), scale: view.zoom / span };
        onView(inspect(photo, pinch.current.anchor, pinch.current.scale * span, mid));
        return;
      }
    } else {
      pointers.delete(pointerId);
      pinch.current = null;
      setDraft(undefined);
      if (type !== "pointerup") {
        gesture.current = null;
        return;
      }
    }
    const active = gesture.current;
    if (!active) return;
    const scale = (rect.width * view.zoom) / width;
    // Returning to the starting point for a fine correction is still a drag.
    if (!active.drag && distance(at, active.start) > 4) {
      active.drag = selected;
      const down = source(relative(active.start));
      let nearest = 22;
      for (const candidate of order) {
        const mark = marks[candidate];
        if (!mark) continue;
        const gap = distance(mark, down) * scale;
        if (gap < nearest) {
          nearest = gap;
          active.drag = candidate;
        }
      }
    }
    const name = active.drag ?? selected;
    const point = source(relative(at));
    if (type === "pointerup") {
      gesture.current = null;
      onPlace(name, point);
    } else setDraft({ name, point, at, scale });
  }

  return (
    <div className="mat">
      <div
        className="board"
        style={{
          aspectRatio: `${width} / ${height}`,
          width: `min(100%, calc(var(--board-height) * ${width / height}))`,
        }}
      >
        <div className="window">
          <div
            className="inspection"
            style={{
              left: `${view.x * 100}%`,
              top: `${view.y * 100}%`,
              width: `${view.zoom * 100}%`,
              height: `${view.zoom * 100}%`,
            }}
          >
            <span ref={image} role="img" aria-label="Selected photo" />
            {order.map((name, index) => {
              const active = name === (draft?.name ?? selected);
              const point =
                name === draft?.name ? draft.point : (marks[name] ?? (active && cursor));
              if (!point) return null;
              return (
                <span
                  key={name}
                  aria-hidden="true"
                  className={`pin${active ? " active" : ""}${!marks[name] && !draft ? " aim" : ""}`}
                  style={{
                    left: `${(point.x / width) * 100}%`,
                    top: `${(point.y / height) * 100}%`,
                  }}
                >
                  <span>{index + 1}</span>
                </span>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          ref={ref}
          aria-label={label}
          aria-describedby="instruction keyboard"
          onPointerDown={pointer}
          onPointerMove={pointer}
          onPointerUp={pointer}
          onPointerCancel={pointer}
          onLostPointerCapture={pointer}
          onKeyDown={onKeyDown}
          onClick={(event) => {
            if (event.detail === 0) onPlace(selected, cursor);
          }}
        />
        <span id="keyboard" className="visually-hidden">
          Arrow keys to aim or nudge. Shift for larger steps. Enter to place.
        </span>
        {draft && <Loupe photo={photo} draft={draft} />}
      </div>
    </div>
  );
}
