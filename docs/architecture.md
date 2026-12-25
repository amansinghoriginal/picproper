# Architecture and privacy

One responsive, static web app. React and TypeScript for the interface, Vite for the build. Installation as a progressive web app is optional. No account, backend or database.

## Boundaries

| Planned area | Responsibility |
| --- | --- |
| `src/ui/` | The [five screens](product.md), accessible controls and help. |
| `src/session/` | In-memory selections, points, undo, review revisions and print queue. |
| `src/profiles/` | Versioned requirements, allowed edits, outputs, guidance and official sources. |
| `src/core/` | Framework-independent geometry, image processing, validation, layout and export verification. |
| `src/vision/` | Replaceable landmark suggestions in a worker. Run BlazeFace and Face Mesh V2 locally with ONNX Runtime Web (WebAssembly). Manual editing must work without them. |

Decode JPEG, PNG and browser-supported HEIC/HEIF. Suggest local conversion for unsupported formats. Apply orientation once, keep points in upright source coordinates and render each crop directly from the original. Use small previews and decode full-size photos one at a time.

Bind suggestions, previews and approvals to the photo and edit revision. Ignore late results for changed photos. Never overwrite a manual correction. Recheck the current revision before export.

## Adding documents

Start with one profile: `us/passport/print`. Age changes guidance, not U.S. print geometry. Keep measurements in their original units and support width and height independently.

A future visa or Indian OCI application may have different rules by filing country, mission and submission channel. Verify those instructions before enabling a profile. Record the source, review date, permitted transformations, landmarks, dimensions, file limits and required copies. A route requiring an original must not inherit a crop or export workflow. Pin the profile version to the session.

## Privacy boundary

1. Load the app, rules and models from the same origin before opening a photo. If loading fails, offer manual alignment without a network fallback. No analytics or remote dependencies.
2. From photo selection through cleanup, make no automatic network requests. Enforce and [test](testing.md) this in both the page and its workers. Never place user data in URLs, logs or persistent storage.
3. Cache only an explicit list of versioned static assets. Enable offline use once cached. Activate a complete [release](testing.md#release-process) only between sessions. If an update fails, keep the previous working version. Never force a reload while editing. Release images, object URLs, canvases and worker state on reset.
4. Save only on request, after [export checks](photo-rules.md). Explain that hosting logs, cloud file providers and tools observing the browser are outside the app's control.

Use standalone models rather than the full MediaPipe SDK. The web SDK tested (1.4.0) attempted to send usage metrics even with local assets. Blocking telemetry is not a substitute for removing it. Verify the exact runtime and model files on every upgrade.

## Publishing

The planned address is `picproper.amantalks.com`. GitHub Pages with a custom subdomain is preferred, subject to verifying network isolation. DNS and deployment are deferred. Keep paths relative so the app also works under `/picproper/`.

Publish only the build output. Generate static Help and Privacy pages from the editor's guidance, readable without JavaScript or model downloads. Keep contributor docs in the repository. Link to `amantalks.com` from About without loading anything from it automatically.

Link each release to its complete corresponding source, including build and model conversion scripts. Retain applicable third-party licenses, copyright and attribution notices. Identify converted models, their original sources and the changes made.
