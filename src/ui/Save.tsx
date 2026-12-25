import { useLayoutEffect, useRef, useState } from "react";
import { encodePng, PngError, type VerifiedPng } from "../core/exportPng";
import { printSheet, renderSheet } from "../core/render";
import type { PhotoSession } from "../session/PhotoSession";
import type { Approval } from "../session/Review";
import "./save.css";

export function Save({
  approval,
  session,
  pending,
  onReview,
}: {
  approval: Approval;
  session: PhotoSession;
  pending: boolean;
  onReview: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const url = useRef<string | null>(null);
  const [file, setFile] = useState<VerifiedPng>();
  const [error, setError] = useState<string>();
  const [requested, setRequested] = useState(false);
  const retry = !file && !!error;

  useLayoutEffect(() => {
    heading.current?.focus();
    window.scrollTo(0, 0);
  }, []);

  useLayoutEffect(() => {
    const canvas = preview.current;
    if (!canvas || retry) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && session.isApproved(approval);
    setFile(undefined);
    setError(undefined);
    setRequested(false);

    async function prepare(canvas: HTMLCanvasElement) {
      try {
        if (!current()) return;
        const png = await encodePng(renderSheet(approval.tile), controller.signal);
        if (!current()) return;
        // Decode the verified bytes directly, without enabling image URLs during editing.
        const image = await createImageBitmap(png);
        try {
          if (!current()) return;
          if (image.width !== printSheet.width || image.height !== printSheet.height) {
            throw new Error("Unexpected sheet size");
          }
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Missing canvas");
          context.drawImage(image, 0, 0);
          setFile(png);
        } finally {
          image.close();
        }
      } catch (failure) {
        if (!current()) return;
        setError(
          failure instanceof PngError ? failure.message : "Couldn’t preview the sheet. Try again.",
        );
      }
    }
    if (!pending) void prepare(canvas);
    return () => {
      controller.abort();
      canvas.width = canvas.height = 0;
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = null;
    };
  }, [approval, session, pending, retry]);

  function download() {
    if (!file || !session.isApproved(approval)) return;
    try {
      // Keep this URL alive until leaving the sheet: browsers may read it after click().
      url.current ??= URL.createObjectURL(file);
      const link = document.createElement("a");
      link.download = "picproper-4x6.png";
      link.href = url.current;
      if (!session.isApproved(approval)) return;
      link.click();
      setError(undefined);
      setRequested(true);
    } catch {
      setError("Couldn’t start the download. Try saving again.");
    }
  }

  return (
    <>
      <div className="prompt">
        <h1 ref={heading} tabIndex={-1}>
          Save your sheet
        </h1>
        <p>Two 2 × 2 inch photos on one 4 × 6 print.</p>
      </div>
      <div className="workspace sheet-mat">
        <canvas
          ref={preview}
          role="img"
          aria-label="Print sheet with two matching photos, cutting guides and a one-inch line"
          hidden={!file}
        />
        {!file && <p>{error ? "Preview unavailable" : "Preparing preview…"}</p>}
      </div>
      <div className="placement decision">
        {error && <p role="alert">{error}</p>}
        {retry ? (
          <button
            type="button"
            className="choose"
            disabled={pending}
            onClick={() => setError(undefined)}
          >
            Try again
          </button>
        ) : (
          <button type="button" className="choose" disabled={!file || pending} onClick={download}>
            <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
              <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
            </svg>
            Save PNG
          </button>
        )}
        <p className="file-note" role="status">
          {!error &&
            (requested
              ? "Check your downloads. If the file is missing, try saving again."
              : file
                ? `Ready to save · ${printSheet.width} × ${printSheet.height} pixels`
                : "Checking the print file…")}
        </p>
        <button type="button" className="secondary" onClick={onReview}>
          Back to review
        </button>
        <details>
          <summary>Printing tips</summary>
          <p>
            Order a standard 4 × 6 inch color print on matte or glossy photo paper. Turn off
            cropping, scaling and automatic enhancements.
          </p>
          <p>
            Measure the black line below the photos on the print. It should be exactly{" "}
            <strong>one inch</strong>. If not, check the print size and reprint without scaling.
          </p>
          <p>Cut along the guides. Each square should measure 2 × 2 inches.</p>
        </details>
      </div>
    </>
  );
}
