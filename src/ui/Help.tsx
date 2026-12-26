import type { ReactNode } from "react";
import {
  ages,
  headRange,
  photoAdvice,
  photoTips,
  printScope,
  printTile,
  usPassportPrint,
  warningText,
} from "../profiles/usPassportPrint.ts";

const { checkedOn, sources, requirements, preferences, onlineRenewal } = usPassportPrint;
export const repository = "https://github.com/amansinghoriginal/picproper";

function Link({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}

export function PhotoTips({ showScope = true }: { showScope?: boolean }) {
  return (
    <>
      {photoAdvice.map((tip) => (
        <p key={tip}>{tip}</p>
      ))}
      {showScope && <p>{printScope}</p>}
    </>
  );
}

export function FileTips() {
  return (
    <p>
      Choose a JPEG, still PNG or supported HEIC/HEIF. If needed, export a high-quality sRGB JPEG
      copy on your device, without filters. Keep the original.
    </p>
  );
}

export function PointTips({ alpha = false }: { alpha?: boolean }) {
  return (
    <>
      {alpha && (
        <p>
          The alpha tries to mark both eyes and the chin on your device, only for the photo you
          open. These suggestions can be wrong. Check and correct them, then mark the crown
          yourself. Reset restores the suggestions, if any. If you start marking first or no
          suggestions appear, place all four points yourself. Samples are always manual.
        </p>
      )}
      <p>
        Mark the eye centers from left to right as pictured, then the crown and chin. For a baby
        with closed eyes, mark the middle of each closed eyelid. Estimate the top of the skull
        beneath hair or headwear. Mark the bottom of the chin, not the beard.
      </p>
      <p>
        Drag a point for a closer look, or select its name and tap again. Pinch to zoom and move the
        view, or use the zoom buttons and pan arrows. Fit shows the whole photo.
      </p>
      <p>
        On the photo, use arrows to aim and Enter to place. On a placed point, arrows move it one
        pixel. Hold Shift for larger steps.
      </p>
      <p>
        The controls report point positions, not what’s in the picture. You may need sighted help to
        place the marks and check the photo and print preview.
      </p>
    </>
  );
}

export function PrintingTips() {
  return (
    <>
      <p>
        Order a standard 4 × 6 inch color print on matte or glossy photo paper. Turn off cropping,
        scaling and automatic enhancements.
      </p>
      <p>
        Measure the black line below the photos on the print. It should be exactly{" "}
        <strong>one inch (25.4 mm)</strong>. If not, check the print size and reprint without
        scaling.
      </p>
      <p>
        Cut along the guides. Each square should measure {requirements.width} ×{" "}
        {requirements.height} inches.
      </p>
    </>
  );
}

export function Help({ alpha = false }: { alpha?: boolean }) {
  return (
    <>
      <p>{printScope}</p>
      <p>
        Renewing online? Use the original, unedited digital photo, not a PicProper download. Crop in
        the online application instead.
      </p>
      <details>
        <summary>1. Choose a photo</summary>
        <FileTips />
        <p>Choose one age group per batch. For several photos, open a thumbnail to begin.</p>
        {ages.map((age) => (
          <p key={age}>
            <strong>{age}:</strong> {photoTips[age]}
          </p>
        ))}
        <PhotoTips showScope={false} />
        <p>
          For a religious head covering, include a signed statement with your application that it’s
          religious attire worn daily in public. For a medical covering, include a signed statement
          from your doctor explaining its medical use.
        </p>
      </details>
      <details>
        <summary>2. Place four points</summary>
        <PointTips alpha={alpha} />
        <p>
          Choose <strong>Confirm four points</strong> to see the crop. You can still edit the
          points.
        </p>
      </details>
      <details>
        <summary>3. Check the crop</summary>
        <p>
          Center the full face. The required head height is <strong>{headRange}</strong> from chin
          to crown. PicProper checks framing from your marks, not whether you placed them correctly.
          Check sharpness, lighting, expression, background and other people yourself.
        </p>
        <p>
          Open <strong>Measurements and checks</strong> for details. Limits for space above the
          head, centering, tilt and source resolution are PicProper guidance. The eye band is a visa
          template tip, not a passport rule.
        </p>
        <p>
          <strong>View full size</strong> previews the {printTile.width} × {printTile.height} output
          pixels, not the physical print size. Scroll to check details, then choose{" "}
          <strong>Back to crop</strong>. Neither changes the crop.
        </p>
        <p>
          Try <strong>Adjust crop</strong> to fix warnings:
        </p>
        <ul>
          {Object.values(warningText).map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
        <p>
          <strong>Use this photo</strong> selects the crop. <strong>Use anyway</strong> accepts all
          warnings for this photo despite the risk of rejection. Changing points, framing or age
          guidance means reviewing again.
        </p>
        <p>
          Errors block saving. Check all four points and fill the square with no gaps or
          transparency. If a file can’t be read or the download can’t be verified, try another
          original.
        </p>
      </details>
      <details>
        <summary>4. Save your files</summary>
        <p>
          <strong>Print sheets</strong> pairs your selections, repeating the last photo to fill a
          spare spot. Check each preview and choose <strong>Save PNG</strong> for each sheet. If
          your printer needs JPEG, change <strong>File format</strong> first.
        </p>
        <p>
          <strong>Individual</strong> saves a {printTile.width} × {printTile.height} pixel photo
          without guides.
          <strong> Save all</strong> gives one per selection. Check your downloads and save missing
          files separately.
        </p>
      </details>
      <details>
        <summary>5. Print and trim</summary>
        <PrintingTips />
      </details>
      <details>
        <summary>Official sources</summary>
        <p>
          Guidance checked <time dateTime={checkedOn}>{checkedOn}</time>. Check for updates before
          applying. Links open in a new tab and need a connection.
        </p>
        <ul>
          <li>
            <Link href={sources[0]}>State Department passport photos</Link>
          </li>
          <li>
            <Link href={sources[1]}>Foreign Affairs Manual · 8 FAM 402.1</Link>
          </li>
          <li>
            <Link href={onlineRenewal}>Online renewal · original digital photos</Link>
          </li>
          <li>
            <Link href={preferences.eyeHeightFromBottom.source}>Visa template · eye band only</Link>
          </li>
        </ul>
      </details>
    </>
  );
}

export function Privacy({ children, alpha = false }: { children?: ReactNode; alpha?: boolean }) {
  return (
    <>
      <p>
        No uploads or accounts needed. PicProper edits photos in your browser’s memory. It doesn’t
        track you. Start over or leave the page to clear photos and edits, not your downloads.
      </p>
      <p>
        Once the editor loads, you can finish and save offline. PicProper caches only app files for
        reopening, never photos.
      </p>
      {alpha && (
        <p>
          App files include the models for eye and chin suggestions. They load before you choose a
          photo. Your photo and points stay in memory, not in the cache.
        </p>
      )}
      {children ?? <p>In the editor, check the Privacy shield for “Ready to reopen offline”.</p>}
      <details>
        <summary>Who can see my photos?</summary>
        <p>
          Use a browser on a device you trust. A remote browser processes photos on another
          computer. Screen sharing, recording tools and browser extensions may see your work.
        </p>
        <p>
          A file provider may fetch an original from the cloud. Your browser or device may sync
          saved files. A print service sees files you send it. These are outside PicProper’s
          control.
        </p>
      </details>
      <details>
        <summary>What connects to the internet?</summary>
        <p>
          Opening the site or updating it can request app files from the host, which may log your IP
          address, browser, time and requested paths. PicProper doesn’t send photo information.
        </p>
        <p>
          Editing, using the editor’s Help dialog and saving need no app requests. Your browser can
          still check for service worker updates on its own. Opening a separate page may request
          files. External links take you to other sites.
        </p>
      </details>
      <details>
        <summary>Reopen offline or update</summary>
        <p>
          Installation is optional. Use Install or Add to Home Screen if offered. Check offline
          readiness in the browser or installed app you’ll use. Return to the same address for a
          fresh session.
        </p>
        <p>
          Clearing site data, private browsing or low storage can remove offline access. Reopen
          online with site storage enabled to restore it.
        </p>
        <p>
          To get fixes, save first, close all PicProper tabs and windows and open the editor online.
          That visit may still use the old version. Close and reopen again after the update.
        </p>
      </details>
    </>
  );
}

export type BuildSource = { commit?: string; changed?: boolean; tag?: string; alpha?: string };

export function About({ source, children }: { source: BuildSource; children: ReactNode }) {
  const { commit, changed, tag } = source;
  return (
    <>
      <p>
        PicProper · {source.alpha ?? tag ?? "Development build"} · U.S. print profile{" "}
        {usPassportPrint.version}
      </p>
      <p>{printScope}</p>
      <p>
        PicProper code and practice drawings: GPL-3.0-only. React, React DOM, Scheduler and the
        Rolldown loader: MIT.
      </p>
      {children}
      <p>External links open in a new tab and need a connection.</p>
      <ul>
        <li>
          {commit ? (
            <Link href={`${repository}/tree/${commit}`}>
              {`${changed ? "Base source (local changes) " : "Source code · "}${commit.slice(0, 12)}`}
            </Link>
          ) : (
            <Link href={repository}>Source repository (revision unknown)</Link>
          )}
        </li>
        <li>
          <Link href="https://amantalks.com/">amantalks.com</Link>
        </li>
      </ul>
    </>
  );
}
