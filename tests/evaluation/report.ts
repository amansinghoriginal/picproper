import { cases } from "./cases.ts";
import { measure } from "./measure.ts";

// A fixed test vector, not a detector. Intentionally omit the pattern result.
const { counts, errors } = await measure(cases(), async () => ({
  suggestion: {
    leftEye: { x: 240, y: 240 },
    rightEye: { x: 360, y: 240 },
    chin: { x: 300, y: 432 },
  },
  quality: { blur: false, clipping: false, shadow: true, color: false },
}));
console.log("Fixed test vector only; not model results.");
console.table(counts);
console.table(errors);
