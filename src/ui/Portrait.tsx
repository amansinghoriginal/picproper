import type { Age } from "../profiles/usPassportPrint";

const styles = [
  {
    skin: { Adult: "#b76745", Child: "#f4b881", Baby: "#dd9167" },
    hair: "#23243c",
    shirt: "#3658eb",
    offset: 0,
  },
  {
    skin: { Adult: "#f1bc93", Child: "#aa6046", Baby: "#8e503c" },
    hair: "#542c29",
    shirt: "#157b75",
    offset: -24,
  },
  {
    skin: { Adult: "#8e503c", Child: "#d58c65", Baby: "#edb892" },
    hair: "#352436",
    shirt: "#b8444d",
    offset: 20,
  },
] as const;

type Layer = { d: string; fill: string; stroke?: string; strokeWidth?: number; opacity: number };

// Draw the same paths in the welcome SVG and directly onto a canvas. No image URLs or SVG decoder.
function portrait(age: Age, style: (typeof styles)[number]): Layer[] {
  const baby = age === "Baby";
  const first = style === styles[0];
  const hair = age === "Child" && first ? "#5f372d" : style.hair;
  const skin = style.skin[age];
  const layers: Layer[] = [];
  function fill(color: string, d: string, opacity = 1) {
    layers.push({ d, fill: color, opacity });
  }
  function stroke(color: string, strokeWidth: number, d: string, opacity = 1) {
    layers.push({ d, fill: "none", stroke: color, strokeWidth, opacity });
  }
  function ellipse(color: string, x: number, y: number, a: number, b: number) {
    fill(color, `M${x - a} ${y}a${a} ${b} 0 1 0 ${2 * a} 0a${a} ${b} 0 1 0 ${-2 * a} 0`);
  }
  if (first && age === "Child") {
    ellipse(hair, 79, 78, 40, 40);
    ellipse(hair, 241, 78, 40, 40);
    fill(hair, "M72 154C51 13 269 13 248 154Z");
  } else if (first && age === "Adult") {
    fill(
      hair,
      "M57 180Q67 157 59 116T81 56Q84 32 121 30Q150 5 186 26Q215 20 232 48Q269 57 262 120Q257 163 267 191Q281 253 209 261H99Q26 248 57 180",
    );
  } else if (!baby && style === styles[2]) {
    fill(
      hair,
      "M65 163Q34 153 50 119Q34 90 62 76Q59 44 92 46Q108 15 137 30Q161 6 182 30Q219 17 225 47Q263 39 261 76Q290 91 272 126Q289 154 252 174Z",
    );
  }
  fill(
    first && baby ? "#48a69d" : first && age === "Child" ? "#f19740" : style.shirt,
    "M18 375Q25 273 73 258L126 239H194L247 258Q295 273 302 375Z",
  );
  fill(skin, "M126 205V239L111 245Q116 275 160 275T209 245L194 239V205");
  fill("#602b26", "M126 209V239Q148 254 194 231V211Z", 0.35);
  stroke("#fff", 5, "M103 249Q113 284 160 284T217 249", 0.55);
  ellipse(skin, 84, 155, 18, 23);
  ellipse(skin, 236, 155, 18, 23);
  fill(
    skin,
    baby
      ? "M79 144C70 6 250 6 241 144C262 269 58 269 79 144"
      : "M82 133Q82 47 160 47T238 133L233 164C229 208 187 232 160 232S91 208 87 164Z",
  );
  if (baby) {
    stroke(
      hair,
      7,
      first
        ? "M135 68Q166 65 161 41Q157 28 149 35T160 48"
        : "M134 57Q163 66 167 35M167 57Q185 54 187 43",
    );
  } else if (!first) {
    fill(
      hair,
      style === styles[1]
        ? "M80 147Q60 115 73 75L63 58Q98 67 143 41Q180 18 223 51Q260 65 241 147L221 83Q165 116 99 94Z"
        : "M75 145Q54 42 160 43T244 144L223 96Q200 104 194 80Q166 101 144 80Q117 109 98 91Z",
    );
  } else {
    fill(
      hair,
      age === "Child"
        ? "M79 137Q65 42 160 42T241 137Q226 116 218 94L211 108L175 108L159 84L162 108L102 108L99 93Z"
        : "M79 143Q65 40 160 40T241 143Q235 107 192 74Q165 111 93 112Z",
    );
  }
  stroke("#47282b", baby ? 3 : 5, "M107 126Q118 119 133 124M187 124Q202 119 213 126");
  if (baby && style !== styles[2]) {
    stroke("#342534", 4, "M110 141q11 11 22 0m56 0q11 11 22 0");
  } else {
    for (const x of [122, 198]) {
      ellipse("#1f192d", x, 144, 7, 9);
      ellipse("#fff", x + 2, 141, 2, 2);
    }
  }
  stroke("#602b26", 4, "M159 154l-5 18 9 1", 0.65);
  stroke("#572131", 4, "M143 192Q160 200 177 192");
  stroke("#db5647", 14, "M108 173h17m70 0h17", 0.35);
  return layers;
}

export function Portrait({ age }: { age: Age }) {
  return (
    <div className="portrait" aria-hidden="true">
      <svg className="print" viewBox="0 0 320 320" role="presentation" strokeLinecap="round">
        <rect width="320" height="320" fill="#f2f5ff" />
        {portrait(age, styles[0]).map((layer) => (
          <path key={layer.d} {...layer} />
        ))}
      </svg>
      <svg className="rays" viewBox="0 0 64 64" role="presentation">
        <path
          d="m6 27 8-22m9 32 24-23M34 54l25-6"
          fill="none"
          stroke="#eda431"
          strokeWidth="7"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

export function samples(age: Age) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1000;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.lineCap = "round";
    return styles.map((style) => {
      context.setTransform(2.5, 0, 0, 2.5, 0, 0);
      context.globalAlpha = 1;
      context.fillStyle = "#fafaf7";
      context.fillRect(0, 0, 400, 400);
      context.translate(40 + style.offset, 40);
      for (const layer of portrait(age, style)) {
        const path = new Path2D(layer.d);
        context.globalAlpha = layer.opacity;
        if (layer.stroke && layer.strokeWidth) {
          context.strokeStyle = layer.stroke;
          context.lineWidth = layer.strokeWidth;
          context.stroke(path);
        } else {
          context.fillStyle = layer.fill;
          context.fill(path);
        }
      }
      // Idle-scheduled toBlob can stall for seconds. Only encode these fixed
      // drawings synchronously; the string is never used as a resource URL.
      const png = canvas.toDataURL();
      const prefix = "data:image/png;base64,";
      if (!png.startsWith(prefix)) throw new Error("Sample unavailable");
      const bytes = Uint8Array.from(atob(png.slice(prefix.length)), (c) => c.charCodeAt(0));
      return new Blob([bytes], { type: "image/png" });
    });
  } finally {
    canvas.width = canvas.height = 0;
  }
}
