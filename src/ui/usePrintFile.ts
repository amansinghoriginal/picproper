import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { encodeJpeg, JpegError, type VerifiedJpeg } from "../core/exportJpeg";
import { encodePng, PngError, type VerifiedPng } from "../core/exportPng";
import { printSheet, renderSheet } from "../core/render";
import { printTile } from "../profiles/usPassportPrint";
import type { PrintFormat } from "../session/PhotoSession";
import type { PrintQueue } from "../session/PrintQueue";

type File = { blob: VerifiedPng | VerifiedJpeg; name: string; photo?: number };

function output(queue: PrintQueue, individual: boolean, format: PrintFormat) {
  const [encode, extension] =
    format === "JPEG" ? ([encodeJpeg, "jpg"] as const) : ([encodePng, "png"] as const);
  // Reuse verified individual files for Save all. Never cache sheets by copy count.
  const tiles = new Map<number, File>();
  return async (index: number, signal: AbortSignal): Promise<File> => {
    if (individual) {
      const photo = queue.photos[index];
      if (!photo) throw new Error("Missing photo");
      const previous = tiles.get(index);
      if (previous) return previous;
      const blob = await encode(photo.approval.tile, signal);
      const file = {
        blob,
        name: `picproper-2x2-${photo.number}.${extension}`,
        photo: photo.number,
      };
      if (!signal.aborted && queue.current()) tiles.set(index, file);
      return file;
    }
    const { left, right } = queue.sheet(index);
    const blob = await encode(renderSheet(left.approval.tile, right.approval.tile), signal);
    const suffix = queue.sheets === 1 ? "" : `-${index + 1}`;
    return { blob, name: `picproper-4x6${suffix}.${extension}` };
  };
}

export function usePrintFile(
  queue: PrintQueue,
  individual: boolean,
  index: number,
  format: PrintFormat,
) {
  const preview = useRef<HTMLCanvasElement>(null);
  const prepare = useMemo(() => output(queue, individual, format), [queue, individual, format]);
  const [ready, setReady] = useState<{
    file: File;
    current: () => boolean;
    signal: AbortSignal;
    urls: Map<File, string>;
  }>();
  const [error, setError] = useState<string>();
  const [requested, setRequested] = useState<{ id: number; count: number; photo?: number }>();
  const [separate, setSeparate] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<() => void>();
  const size = individual ? printTile : printSheet;

  useLayoutEffect(() => {
    const canvas = preview.current;
    if (!canvas) return;
    const controller = new AbortController();
    const { signal } = controller;
    const urls = new Map<File, string>();
    const current = () => !signal.aborted && queue.current();
    setReady(undefined);
    setRetry(undefined);
    setError(undefined);
    setBusy(false);
    setRequested(undefined);
    setSeparate([]);

    async function show(canvas: HTMLCanvasElement) {
      try {
        if (!current()) return;
        const file = await prepare(index, signal);
        if (!current()) return;
        const image = await createImageBitmap(file.blob);
        try {
          if (!current()) return;
          if (image.width !== size.width || image.height !== size.height) {
            throw new Error("Unexpected preview size");
          }
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Missing canvas");
          context.drawImage(image, 0, 0);
          setReady({ file, current, signal, urls });
        } finally {
          image.close();
        }
      } catch (failure) {
        if (current()) {
          setError(
            failure instanceof PngError || failure instanceof JpegError
              ? failure.message
              : "Couldn’t preview the file. Try again.",
          );
          setRetry(() => () => {
            setRetry(undefined);
            setError(undefined);
            void show(canvas);
          });
        }
      }
    }
    void show(canvas);
    return () => {
      controller.abort();
      canvas.width = canvas.height = 0;
      for (const url of urls.values()) URL.revokeObjectURL(url);
    };
  }, [queue, prepare, index, size]);

  function request(files: File[]) {
    if (!ready?.current()) return;
    try {
      for (const file of files) {
        if (!ready.current()) return;
        const link = document.createElement("a");
        // The browser can read the URL after click(); keep it until the preview changes.
        const url = ready.urls.get(file) ?? URL.createObjectURL(file.blob);
        ready.urls.set(file, url);
        link.download = file.name;
        link.href = url;
        if (!ready.current()) return;
        link.click();
      }
      setError(undefined);
      setRequested((previous) => ({
        id: (previous?.id ?? 0) + 1,
        count: files.length,
        photo: files.length === 1 ? files[0]?.photo : undefined,
      }));
    } catch {
      setError("Couldn’t start the download. Try saving again.");
    }
  }

  async function saveAll() {
    if (!ready?.current() || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const files: File[] = [];
      for (const position of queue.photos.keys()) {
        const file = await prepare(position, ready.signal);
        if (!ready.current()) return;
        files.push(file);
      }
      setSeparate(files);
      request(files);
    } catch {
      if (ready.current())
        setError("Couldn’t verify all photos. Try again or save each photo separately.");
    } finally {
      if (ready.current()) setBusy(false);
    }
  }

  return {
    preview,
    ready: !!ready,
    error,
    retry,
    busy,
    requested,
    size,
    save: () => ready && request([ready.file]),
    saveAll,
    separate: separate.map((file) => () => request([file])),
  };
}
