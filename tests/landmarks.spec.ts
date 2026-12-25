import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { journeys } from "./landmarks/journeys";
import { current } from "./staticFiles";

test("the production build has no detector, quality remedies or WebAssembly permission", () => {
  const files = readdirSync("dist", { recursive: true, encoding: "utf8" });
  expect(files.filter((name) => /landmark|\.onnx|\.wasm|\.mjs/.test(name))).toEqual([]);
  const script = readFileSync(`dist/${current.script}`, "utf8");
  expect(script).not.toMatch(
    /blazeface|InferenceSession|onnxruntime|landmarks\.js|Suggestions available|Another face may be visible|Retake against|Retake in soft|Retake with even|Retake in front|Retake with the camera/,
  );
  expect(readFileSync("dist/index.html", "utf8")).not.toContain("unsafe-eval");
  expect(readFileSync("dist/sw.js", "utf8")).toContain('"model":null');
});

journeys(false);
