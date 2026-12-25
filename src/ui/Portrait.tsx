import type { Age } from "../profiles/usPassportPrint";

export function Portrait({ age }: { age: Age }) {
  const child = age === "Child";
  const baby = age === "Baby";
  const skin = { Adult: "#b76745", Child: "#f4b881", Baby: "#dd9167" }[age];

  return (
    <div className="portrait" aria-hidden="true">
      <svg className="print" viewBox="0 0 320 320" role="presentation">
        <rect width="320" height="320" fill="#f2f5ff" />
        {child && (
          <g fill="#5f372d">
            <circle cx="79" cy="78" r="40" />
            <circle cx="241" cy="78" r="40" />
            <path d="M72 154C51 13 269 13 248 154Z" />
          </g>
        )}
        {age === "Adult" && (
          <path
            fill="#23243c"
            d="M57 180Q67 157 59 116T81 56Q84 32 121 30Q150 5 186 26Q215 20 232 48Q269 57 262 120Q257 163 267 191Q281 253 209 261H99Q26 248 57 180"
          />
        )}
        <path
          fill={child ? "#f19740" : baby ? "#48a69d" : "#3658eb"}
          d="M28 320Q37 270 73 258L126 239H194L247 258Q283 270 292 320Z"
        />
        <path fill={skin} d="M126 205V239L111 245Q116 275 160 275T209 245L194 239V205" />
        <path fill="#602b26" opacity=".3" d="M126 209V239Q148 254 194 231V211Z" />
        <path
          fill="none"
          stroke="#fff"
          opacity=".55"
          strokeWidth="5"
          d="M103 249Q113 284 160 284T217 249"
        />
        <g fill={skin}>
          <ellipse cx="84" cy="155" rx="18" ry="23" />
          <ellipse cx="236" cy="155" rx="18" ry="23" />
          <path
            d={
              baby
                ? "M79 144C70 6 250 6 241 144C262 269 58 269 79 144"
                : "M82 133Q82 47 160 47T238 133L233 164C229 208 187 232 160 232S91 208 87 164Z"
            }
          />
        </g>
        {baby ? (
          <path
            d="M135 68Q166 65 161 41Q157 28 149 35T160 48"
            stroke="#57362b"
            strokeWidth="7"
            fill="none"
            strokeLinecap="round"
          />
        ) : (
          <path
            fill={child ? "#5f372d" : "#23243c"}
            d={
              child
                ? "M79 137Q65 42 160 42T241 137Q226 116 218 94L211 108L175 108L159 84L162 108L102 108L99 93Z"
                : "M79 143Q65 40 160 40T241 143Q235 107 192 74Q165 111 93 112Z"
            }
          />
        )}
        <g strokeLinecap="round" fill="none">
          <path
            stroke="#47282b"
            strokeWidth={baby ? 3 : 5}
            d="M107 130Q118 123 133 128M187 128Q202 123 213 130"
          />
          {baby ? (
            <path stroke="#342534" strokeWidth="4" d="M110 150q11 11 22 0m56 0q11 11 22 0" />
          ) : (
            <g fill="#1f192d">
              <ellipse cx="122" cy="150" rx="6" ry="8" />
              <ellipse cx="198" cy="150" rx="6" ry="8" />
            </g>
          )}
          <path stroke="#823e33" strokeWidth="4" opacity=".65" d="M159 154l-5 18 9 1" />
          <path stroke="#682831" strokeWidth="4" d="M143 192Q160 200 177 192" />
          <path stroke="#db5647" strokeWidth="14" opacity=".35" d="M108 173h17m70 0h17" />
        </g>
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
