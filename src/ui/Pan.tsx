const directions = [
  ["left", "←", -1, 0],
  ["up", "↑", 0, -1],
  ["down", "↓", 0, 1],
  ["right", "→", 1, 0],
] as const;

export function Pan({
  x,
  y,
  onPan,
}: {
  x: number;
  y: number;
  onPan: (dx: number, dy: number) => void;
}) {
  return (
    <fieldset className="pan">
      <legend className="visually-hidden">Pan view</legend>
      <span className="visually-hidden" aria-live="polite" aria-atomic="true">
        View {Math.round(x * 100)}% across, {Math.round(y * 100)}% down.
      </span>
      {directions.map(([direction, arrow, dx, dy]) => {
        const disabled = dx ? (dx < 0 ? x <= 0 : x >= 1) : dy < 0 ? y <= 0 : y >= 1;
        return (
          <button
            key={direction}
            type="button"
            aria-label={`Pan ${direction}`}
            aria-disabled={disabled}
            onClick={() => !disabled && onPan(dx, dy)}
          >
            {arrow}
          </button>
        );
      })}
    </fieldset>
  );
}
