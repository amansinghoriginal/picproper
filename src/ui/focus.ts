export function keepFocusVisible() {
  const control = document.activeElement;
  if (control?.matches("main :focus-visible, footer :focus-visible")) {
    control.scrollIntoView({ block: "nearest" });
  }
}

// A sticky workspace taller than the viewport can trap its toolbar below the fold.
export function watchWorkspace(panel: HTMLDivElement | null) {
  if (!panel) return;
  const measure = () => {
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    panel.toggleAttribute("data-fits", panel.offsetHeight + 2 * rem <= window.innerHeight);
    if (panel.contains(document.activeElement)) keepFocusVisible();
  };
  const observer = new ResizeObserver(measure);
  observer.observe(panel);
  window.addEventListener("resize", measure);
  return () => {
    observer.disconnect();
    window.removeEventListener("resize", measure);
  };
}
