import { useState } from "react";
import { type Age, ages, photoTips } from "../profiles/usPassportPrint";
import mark from "./mark.svg";
import { Portrait } from "./Portrait";

export function Welcome() {
  const [age, setAge] = useState<Age>("Adult");

  return (
    <>
      <header>
        <div className="brand">
          <img src={mark} alt="" width="40" height="40" />
          PicProper
        </div>
        <span className="document">
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <rect x="4" y="2.5" width="16" height="19" rx="2" />
            <circle cx="12" cy="10" r="4" />
            <path d="M8 10h8m-4-4a7 7 0 0 1 0 8 7 7 0 0 1 0-8ZM9 17.5h6" />
          </svg>
          U.S. passport for print
        </span>
      </header>

      <main>
        <div className="intro">
          <h1>
            Passport photos, <span>made simple.</span>
          </h1>
          <p>Use a photo from the last six months with a plain white or off-white background.</p>
        </div>

        <Portrait age={age} />

        <div className="guidance">
          <fieldset>
            <legend>Who’s in the photo?</legend>
            <div className="choices">
              {ages.map((option) => (
                <label key={option}>
                  <input
                    type="radio"
                    name="age"
                    value={option}
                    checked={age === option}
                    onChange={() => setAge(option)}
                  />
                  <span>
                    <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
                      <path d="m5 12 5 5L20 7" />
                    </svg>
                    {option}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="tip" role="status" aria-atomic="true">
            <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
              <path d="M9 17c0-3-4-4-4-9a7 7 0 1 1 14 0c0 5-4 6-4 9Zm1 4h4" />
            </svg>
            {photoTips[age]}
          </p>
        </div>
      </main>

      <footer>
        <span>
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M12 2 4 5v6q0 7 8 11 8-4 8-11V5Zm-3.5 9.5L11 14l5-5" />
          </svg>
          Your choice stays in this tab
        </span>
        <a href="https://github.com/amansinghoriginal/picproper" rel="noreferrer">
          GitHub
          <svg className="icon" aria-hidden="true" viewBox="0 0 24 24">
            <path d="M6 18 18 6M7 6h11v11" />
          </svg>
        </a>
      </footer>
    </>
  );
}
