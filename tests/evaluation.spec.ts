import { expect, test } from "@playwright/test";
import { cases } from "./evaluation/cases";

test("offline evaluation drawings preserve marks and isolate controlled changes", async ({
  page,
  context,
}) => {
  await context.setOffline(true);
  const contrast = new Map<string, number[]>();
  const samples = [...cases()];
  for (const sample of samples) {
    const { split, age, variant, svg, suggestion } = sample;
    const source = `${split} ${age}`;
    const label = `${source} ${variant}`;
    const original = samples.find(
      (s) => s.split === split && s.age === age && s.variant === "original",
    );
    const evidence = await page.evaluate(
      async ({ svg, marks }) => {
        const image = new Image();
        image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const ctx = canvas.getContext("2d");
        if (!ctx || canvas.width !== 600 || canvas.height !== 600)
          throw new Error("Bad fixture size");
        ctx.drawImage(image, 0, 0);
        const red = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data[0] ?? 0;
        const eyes =
          marks &&
          [marks.leftEye, marks.rightEye].map(({ x, y }) => {
            const patch = ctx.getImageData(x - 7, y - 7, 15, 15).data;
            return red(x + 30, y) - Math.min(...patch.filter((_, i) => i % 4 === 0));
          });
        return {
          eyes,
          chin:
            marks &&
            Math.abs(red(marks.chin.x, marks.chin.y - 6) - red(marks.chin.x, marks.chin.y + 6)),
          background: red(30, 100),
          cheek: red(260, 310),
          row: [red(30, 300), red(150, 300), red(450, 300)],
        };
      },
      { svg, marks: suggestion ?? original?.suggestion },
    );
    if (suggestion) {
      expect(
        evidence.eyes?.every((contrast) => contrast > 40),
        label,
      ).toBe(true);
      expect(evidence.chin, label).toBeGreaterThan(10);
    }
    if (variant === "original" && evidence.eyes) contrast.set(source, evidence.eyes);
    if (variant === "partial") {
      expect(evidence.row[0], label).toBeLessThan(250);
      expect(evidence.row[2], label).toBe(255);
    }
    if (variant === "pair")
      expect(
        evidence.row.slice(1).every((red) => red < 250),
        label,
      ).toBe(true);
    if (variant === "blur") {
      const originalContrast = contrast.get(source);
      expect(
        evidence.eyes?.every((c, i) => c < (originalContrast?.[i] ?? 0) / 2),
        label,
      ).toBe(true);
    }
    if (variant === "soft-background") {
      expect(evidence.eyes, label).toEqual(contrast.get(source));
      expect(evidence.background, label).toBeGreaterThan(240);
    }
    if (variant === "shadow") expect(evidence.cheek, label).toBeLessThan(90);
    if (variant === "clipping") expect(evidence.cheek, label).toBe(255);
    if (variant === "color") expect(evidence.background, label).toBe(67);
    if (variant === "pattern") expect(evidence.background, label).toBe(57);
  }
});
