import type { PhotoSession } from "./PhotoSession";

export const maxCopies = 99;

export function printQueue(session: PhotoSession, snapshot: ReturnType<PhotoSession["snapshot"]>) {
  // Store one range per approval, not an array of expanded copies or rendered sheets.
  let total = 0;
  const photos = session.approvals().map((approval) => {
    const index = snapshot.items.findIndex((item) => item.id === approval.id);
    const photo = snapshot.items[index];
    if (!photo || photo.loading) throw new Error("Missing selected photo");
    const start = total;
    total += photo.copies;
    return { approval, photo, number: index + 1, copies: photo.copies, start };
  });

  function at(slot: number) {
    const photo = photos.find(({ start, copies }) => slot >= start && slot < start + copies);
    if (!photo) throw new Error("Missing print slot");
    return photo;
  }

  return {
    photos,
    sheets: Math.ceil(total / 2),
    sheet(index: number) {
      const left = at(2 * index);
      const spare = 2 * index + 1 === total;
      return { left, right: spare ? left : at(2 * index + 1), spare };
    },
    current: () =>
      session.snapshot() === snapshot &&
      photos.every(({ approval }) => session.isApproved(approval)),
  };
}

export type PrintQueue = ReturnType<typeof printQueue>;
