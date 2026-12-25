import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import type { Mark, Point } from "../core/geometry";
import { usPassportPrint } from "../profiles/usPassportPrint";
import type { Photo, PhotoSession } from "../session/PhotoSession";
import type { AssistedSession } from "../vision/AssistedSession";
import { keepFocusVisible, watchWorkspace } from "./focus";
import { PointTips } from "./Help";
import { Pan } from "./Pan";
import { fitView, inspect, maxZoom, PhotoBoard } from "./PhotoBoard";
import "./align.css";

const { marks: order } = usPassportPrint;
const finding = "Finding eyes and chin… Or mark the left eye center as pictured.";
const labels = { leftEye: "Left eye", rightEye: "Right eye", crown: "Crown", chin: "Chin" };
const instructions = {
  leftEye: "Left eye center, as pictured.",
  rightEye: "Right eye center, as pictured.",
  crown: "Top of the skull, not the hair.",
  chin: "Bottom of the chin, not the beard.",
};

export function Align({
  photo,
  session,
  assistant,
  pending,
  onReview,
  onSkip,
}: {
  photo: Photo;
  session: PhotoSession;
  assistant?: AssistedSession;
  pending: boolean;
  onReview: () => void;
  onSkip?: () => void;
}) {
  const { alignment, width, height } = photo;
  const { marks, state } = alignment;
  const count = order.filter((name) => marks[name]).length;
  const [choice, setSelected] = useState<Mark>();
  const selected =
    choice ?? order.find((name) => !marks[name]) ?? photo.previous?.selected ?? order[0];
  const status = assistant?.status;
  const checking = status === "checking";
  const unavailable = `No suggestions. Mark all four points. ${instructions[selected]}`;
  const startingManually = status === "manual" && !count;
  const manual = () => assistant?.manual();
  const takeover = {
    onPointerDownCapture: manual,
    onClickCapture: manual,
    onKeyDownCapture: (event: KeyboardEvent) => {
      if (event.key.startsWith("Arrow") || event.key === "Enter" || event.key === " ") manual();
    },
  };
  const [cursor, setCursor] = useState<Point>();
  const [view, setView] = useState(fitView);
  const board = useRef<HTMLButtonElement>(null);
  const position = marks[selected] ??
    cursor ?? {
      x: ((0.5 - view.x) * width) / view.zoom,
      y: ((0.5 - view.y) * height) / view.zoom,
    };

  useLayoutEffect(() => {
    window.scrollTo(0, 0);
    board.current?.focus();
    board.current?.scrollIntoView({ block: "nearest" });
  }, []);

  function pan(dx: number, dy: number) {
    const limit = (offset: number) => Math.max(1 - view.zoom, Math.min(0, offset));
    setCursor(undefined);
    setView({ ...view, x: limit(view.x - dx / 2), y: limit(view.y - dy / 2) });
  }

  function zoom(scale: number) {
    const next = inspect(photo, position, scale);
    setView(next);
    if (next.zoom === 1 || next.zoom === maxZoom) board.current?.focus();
  }

  function select(name: Mark, point?: Point) {
    setSelected(name);
    setCursor(undefined);
    if (point) setView(inspect(photo, point, view.zoom));
    board.current?.focus();
  }

  function place(name: Mark, point: Point) {
    session.place(name, point);
    const next = order.find((other) => other !== name && !marks[other]);
    setSelected(!marks[name] && next ? next : name);
    setCursor(undefined);
  }

  function move(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
    const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
    if (!dx && !dy) return;
    event.preventDefault();
    const step = event.shiftKey ? Math.max(1, Math.round(Math.min(width, height) / 20)) : 1;
    const point = {
      x: Math.max(0, Math.min(width, position.x + dx * step)),
      y: Math.max(0, Math.min(height, position.y + dy * step)),
    };
    if (marks[selected]) session.place(selected, point);
    else setCursor(point);
    setView(inspect(photo, point, view.zoom));
  }

  return (
    <>
      <div className="prompt">
        <h1>Align your photo</h1>
        <p
          id="instruction"
          aria-live="polite"
          data-reserve={checking ? unavailable : startingManually ? finding : undefined}
        >
          <span>
            {checking
              ? finding
              : startingManually
                ? unavailable
                : status === "suggested" && selected === "crown" && !marks.crown
                  ? "Check the suggested eyes and chin. Mark the crown at the top of the skull, not the hair."
                  : instructions[selected]}
          </span>
        </p>
      </div>
      <div className="workspace" ref={watchWorkspace} {...takeover}>
        <PhotoBoard
          photo={photo}
          selected={selected}
          view={view}
          onView={setView}
          onPlace={place}
          cursor={position}
          ref={board}
          label={`Place ${labels[selected].toLowerCase()}`}
          onKeyDown={move}
        />
        <div className="tools">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={view.zoom === 1}
            onClick={() => zoom(view.zoom / 1.5)}
          >
            −
          </button>
          <button
            type="button"
            aria-label="Fit photo"
            disabled={view.zoom === 1}
            onClick={() => {
              setView(fitView);
              board.current?.focus();
            }}
          >
            Fit
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={view.zoom === maxZoom}
            onClick={() => zoom(view.zoom * 1.5)}
          >
            +
          </button>
          <button
            type="button"
            disabled={!photo.previous}
            onClick={() => {
              const name = session.undo();
              if (name) select(name, photo.previous?.marks[name]);
            }}
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Reset points"
            disabled={!count}
            onClick={() => {
              session.resetMarks(selected);
              setView(fitView);
              const restored = session.snapshot().photo?.alignment.marks;
              select(order.find((name) => !restored?.[name]) ?? order[0]);
            }}
          >
            Reset
          </button>
        </div>
        {view.zoom > 1 && (
          <Pan x={-view.x / (view.zoom - 1)} y={-view.y / (view.zoom - 1)} onPan={pan} />
        )}
      </div>
      <div className="placement">
        <fieldset {...takeover}>
          <legend className="visually-hidden">Select a point</legend>
          <div className="points">
            {order.map((name, i) => (
              <button
                key={name}
                type="button"
                aria-pressed={name === selected}
                onFocus={keepFocusVisible}
                onClick={() => select(name, marks[name])}
              >
                <span aria-hidden="true">{marks[name] ? "✓" : i + 1}</span>
                {labels[name]}
                <span className="visually-hidden">{marks[name] ? "placed" : "not placed"}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <p role="status" aria-atomic="true" className={`progress ${state}`}>
          <span className="visually-hidden">
            {labels[selected]} selected, {marks[selected] ? "placed" : "not placed"}.{" "}
            {Math.round(position.x)} across, {Math.round(position.y)} down.{" "}
            {Math.round(view.zoom * 100)}% zoom. {count} of 4 placed.{" "}
          </span>
          {state === "placing" && "Tap the photo or use arrows and Enter."}
          {state === "order" &&
            "Check the eyes are left to right as pictured, with the crown above their line and the chin below."}
          {state === "coverage" &&
            "A square can’t fit around these points. Check the marks or choose a photo with more space."}
          {state === "ready" && "Select a point to move it."}
          {state === "confirmed" && "Four points confirmed. Moving a point clears confirmation."}
        </p>
        <button
          type="button"
          className="choose"
          disabled={pending || (state !== "ready" && state !== "confirmed")}
          onClick={() => {
            session.confirmMarks();
            onReview();
          }}
        >
          {state === "confirmed" ? "Back to review" : "Confirm four points"}
        </button>
        {onSkip && (
          <button type="button" className="secondary" onClick={onSkip}>
            Skip photo
          </button>
        )}
        <details>
          <summary>Where to mark and how to adjust</summary>
          <PointTips alpha={!!assistant} />
        </details>
      </div>
    </>
  );
}
