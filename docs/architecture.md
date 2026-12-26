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

The [explicit alpha build](../alpha.config.ts) enables [local eye and chin suggestions](models.md#alpha-editor) for the ordinary file picker. Keep the manual build, demo and isolated evaluation fixture separate. Neither editor sends a crop for automated quality or extra-face checks.

## Phone originals and color

Use [`photoAccept`](../src/core/photo.ts) on file pickers. This is a hint only: a phone can supply a compatible JPEG with a different name or media type. `readPhoto` checks the bytes and keeps a nameless copy, not a reference to a file on disk. `decodePhoto` must also succeed before accepting a replacement.

For [HEVC stills in HEIF](../src/core/heif.ts), check the container, image dimensions and primary item’s properties before native decoding. A grid can describe several small tiles before the full image. Use the browser’s primary still and `from-image` rotation, check the upright dimensions against `ispe` and `irot`, and never rotate again from EXIF. Reject sequences, video tracks and incompatible files. No bundled codec or converter.

Support sRGB and Display P3 matrix ICC display profiles (v2 or v4) with sRGB transfer curves. Limit PNG profiles to 64 KiB inflated and JPEG profiles to one segment. Without ICC, check JPEG EXIF: reject unsupported color spaces and DCF `R03` (Adobe RGB), not an uncalibrated value alone. Treat untagged JPEG/PNG as ordinary SDR.

For HEIF NCLX, accept only the tested full-range matrix 6 with sRGB (1/13), Display P3 (12/13) or unspecified SDR (2/2) primaries and transfer. An incompatible matrix can produce a black frame even when the browser reports success. Reject unsupported profiles, conflicting tags and HDR transfer functions rather than guessing a tone map.

A successful decode does not prove color management. For P3, [check four reference colors](../src/core/color.ts) through the same container, profile signaling, bitmap decoder and sRGB canvas before each read. Draw the still with its profile intact into an 8-bit SDR sRGB surface, combining any PNG rotation with that draw. The export encoder only sees the converted pixels. If the check fails, ask for a high-quality sRGB JPEG made on the device.

## Photo session

The [importer](../src/core/photo.ts) checks JPEG and still PNG bytes and dimensions before decoding. The [import limits](../README.md#run-locally) bound memory while accommodating common phone images. Some browsers return blank pixels on corrupt input, so reject empty JPEG scans and [check PNG](../src/core/png.ts) critical checksums, decompressed row lengths and filters, including interlaced passes.

Keep the original encoded bytes in memory without the filename. The same decode path provides upright preview and full-size reads. JPEG uses `createImageBitmap` with `from-image` on the primary still only, excluding any appended gain map from the decoder input. PNG orientation support varies across browsers, so read the primary EXIF orientation, omit that chunk only from the temporary decoder input and [apply the pixel transform](../src/core/orientation.ts) once. Do not apply another orientation transform.

Use [PhotoSession](../src/session/PhotoSession.ts) for one age group. `select(file)` opens or replaces a single photo. `add(files, limit)` reserves slots in picker order, counting loading photos toward the limit. `snapshot().items` holds loading slots and ready photos by session-local ID. Use `remove(id)` to release an item or cancel its import, `open(id)` to revisit it and `open()` to return to the gallery. `skip()` drops approval and advances without discarding marks or framing.

`snapshot().photo` is the open photo, with `id`, `revision`, upright source `width` and `height` and a borrowed preview canvas (long edge at most 1,280 pixels). Map each axis independently to account for rounding. Use `place()` to change marks, `adjust()` to reset framing, `adjust(changes)` for manual framing and `edit(age)` to change guidance for the whole batch. Inspection is local UI state. Keep the original revision with asynchronous work and check `isCurrent(version)` before applying it to the open photo.

The alpha’s [AssistedSession](../src/vision/AssistedSession.ts) extends this session. Queue only the latest open, untouched photo behind any outstanding job. Match both a fresh request identity and the current revision, so even leaving and reopening the same photo cannot admit an old result. Beginning a manual placement, including aiming while a replacement loads, takes precedence. Cancelling or failing a replacement must preserve that choice. Remember the initial suggestion or manual decision by preview identity for Reset points and revisits. Starting over invalidates pending work and discards those decisions. The demo uses a separate manual session.

`withOriginal(version, use)` serializes fresh full-size reads and closes the borrowed upright bitmap after the callback. Return derived results, never the bitmap itself. For both imports and original reads, `decodePhoto` checks that the work is still needed after the color probe and again before orientation or conversion. Native decoding cannot be interrupted, so close a late bitmap immediately. Obsolete reads resolve to `undefined`; handle current decode failures instead of falling back to preview pixels. Only a successful replacement releases the prior photo. `cancel()` abandons pending selection, while `reset()` releases the session, including on page exit. Import and editing do not create photo URLs.

## Print geometry

[Geometry](../src/core/geometry.ts) uses continuous pixel coordinates from the top-left edge `(0, 0)` to the bottom-right edge `(width, height)`, with eyes named as pictured. Call `fitCrop({ source, marks, age })` with upright dimensions and source marks, not preview coordinates. It fits a frame automatically. Pass a `Frame` as the second argument to check an adjustment without silently moving it. The frame stores the source point at tile center, clockwise rotation in degrees and uniform scale in tile pixels per source pixel.

Only `ok: true` provides a crop. Use `forward` directly as a canvas transform from upright source to tile and `mapPoint(inverse, point)` for the reverse direction. `output` contains the transformed marks. Measurements are in tile pixels except for clockwise `rollDegrees` and `sourceWidth` in source pixels; a positive horizontal offset is to the right. Findings use the [photo rules](photo-rules.md). Geometric coverage does not prove opacity: rendering must still check the pixels.

At each rotation the [fitter](../src/core/fit.ts) solves simultaneous limits on scale and center from the four source edges and all marks. It prioritizes the official head range, then margins and source resolution. Within each set of limits it starts with level eyes and reduces correction toward zero. When seeking full resolution it samples the first 3° of residual tilt in 1/32° steps for every age, so competing limits can fit between whole degrees. Otherwise it uses 1° steps and always tries zero correction before relaxing the limits. This is a bounded search, not a continuous optimum.

Pixel comparisons allow the same billionth of a pixel for floating-point error in the fitter and findings. Measurements stay unrounded. Unsuitable framing can trigger warnings; a missing corner or mark blocks the crop.

## Print rendering

For each correction, pass the current `fitCrop` result to `await session.withOriginal(photo, image => renderTile(image, crop))`. Downsampling can skip transparent pixels, so the [renderer](../src/core/render.ts) first checks the original in 64-row bands at native size. Only source pixels overlapping the rotated crop count, including partial pixels. It then applies `forward` once to the upright original on a transparent sRGB surface and checks every output alpha byte before any white background is added. Invalid geometry, incomplete coverage and nonopaque pixels block rendering. Discard stale results (`undefined`), handle errors without falling back to a preview and keep the returned `ImageData` with its revision.

Use `putImageData` to display the clean 600 × 600 tile. Keep overlays separate. `renderSheet(tile)` copies the same pixels twice; `renderSheet(left, right)` places distinct tiles without resampling. Both tile and sheet are opaque 8-bit sRGB `ImageData`. Recheck the revision before passing either raster to the encoder.

Only the sheet renderer draws the [print guides](photo-rules.md#output). The 300-pixel scale occupies `x=750…1049` on rows 1050 and 1051. Use local system type below it and draw the [mark](../src/ui/mark.svg) as canvas paths in the top-right margin, without loading a font or an image during editing. The [pixel checks](../tests/render.spec.ts) compare the artwork against the SVG and the caption against the same engine’s text rendering.

## Review and approval

`confirmMarks()` starts [review](../src/session/Review.ts) from the automatic fit. Apply pan in tile pixels, zoom as a percentage and rotation in degrees relative to that fit. Recheck each adjustment against the source points. Changing guidance preserves the framing but reruns checks. A point edit requires fresh confirmation. Any of these changes discards the displayed tile and approval, even if the next edit restores the same framing.

While a crop is pending or blocked, project the requested frame and marks even if a corner or point falls outside. Keep the optional eye band fixed in the square. Its color and live label compare the projected eye midpoint against the same unrounded limits as the eye-height tip, independently of crop validity. Draw the upright preview on a separate transparent canvas with stripes behind it so the user can see and reverse the edit. This draft is not evidence of coverage or opacity. Replace it only with the current checked tile from the original; neither the draft nor the guides enter approval or export.

In fitted adjustment, drag or pinch anywhere on the mat. Measure from the displayed square in tile axes, independent of rotation. Scale around the moving midpoint using the same zoom and position steps and limits as the sliders. When a finger joins or leaves, continue from the displayed framing. `adjust(changes, "preview")` revokes approval and updates geometry without decoding the original. On final release or interruption, `finishAdjustment()` checks the last displayed position if still current. Scrolling at 100% is inspection only.

`session.approve(photo, "use")` requires confirmed points, valid geometry, rendered pixels and no warnings. `"override"` is only for an informed choice about suitability warnings. Read `session.snapshot().photo?.review?.approval` for the open photo or `session.approvals()` for all current selections in import order, excluding skipped photos. Treat each approved `tile` as borrowed, read-only `ImageData`. Recheck `session.isApproved(approval)` after every asynchronous step and immediately before saving. It checks identity, revision, guidance and pending replacements even when another photo is open. Approval never replaces independent verification of the encoded output.

Neither editor supplies a crop analyzer. Only the [drawing fixture](../tests/landmarks/fixture.tsx) supplies a crop check. It borrows the rendered tile after structural checks, not the preview or original. Publish its findings and pixels together, only for the same open review. Until then neither approval action works. A failed check is unavailable, not a pass or a file error. [`reviewWarnings`](../src/session/Review.ts) supplies the same combined list to the button and the approval decision. Inspection and revisiting an unchanged selection never start another check.

## Verified PNGs

Pass a tile or sheet to [`await encodePng(pixels)`](../src/core/exportPng.ts). It snapshots the opaque sRGB pixels, writes fresh RGB8 scanlines with browser-native deflate and never copies source chunks. This avoids depending on canvas encoders that may add profiles or density tags. Only the signature, one `IHDR`, one `IDAT` and an empty `IEND` are allowed.

Before returning a `VerifiedPng` (an `image/png` Blob), the encoder rereads the final bytes, checks the structure, dimensions, checksums and compressed rows, then independently decodes that Blob with `createImageBitmap` and compares every RGBA byte to the snapshot. A `PngError` blocks saving; there is no unverified fallback. Recheck the revision and approval after awaiting the result and before saving. Preview and save the same Blob, not a re-encoding.

The [browser tests](../tests/png.spec.ts) use a separate [Node PNG reader](../tests/readPrintPng.ts) to check colors, both copies and the one-inch line. They also substitute malformed files and incorrect decoder results before verification.

## Verified JPEGs

[`await encodeJpeg(pixels)`](../src/core/exportJpeg.ts) snapshots the same opaque sRGB tile or sheet. A canvas quality setting cannot guarantee full chroma resolution across browsers. The [local baseline encoder](../src/core/jpeg.ts) instead uses one interleaved 8-bit YCbCr scan with 4:4:4 sampling, unit quantization and fixed Huffman tables. It supports only whole 8 × 8 blocks, yields between groups of rows and never takes a source file, preview or previously encoded tile. This preserves fine color detail at the expense of potentially larger files.

Write only SOI, DQT, SOF0, DHT, SOS, the byte-stuffed scan and EOI. No APP or COM segment is copied or generated, even for density, profiles or thumbnails. Reread the final `image/jpeg` Blob and require the exact marker order, lengths, tables, dimensions, component settings and complete original entropy stream. Within that stream `FF 00` is data, not a marker. Reject any other marker, trailing bytes or altered scan, even if the browser can decode it.

Decode the file into a transparent sRGB surface and recheck dimensions and every alpha. Allow up to six levels of absolute error per 8-bit RGB channel at a pixel and at most two levels of mean absolute error per channel in each 8 × 8 block. These limits accommodate YCbCr and transform rounding but catch isolated errors and local shifts even on a mostly white sheet. PNG remains byte-exact. Only a `VerifiedJpeg` can be previewed or saved as `.jpg`; `JpegError` blocks saving without switching formats.

## Saving print files

The [print queue](../src/session/PrintQueue.ts) records one range per approval in import order. `session.setCopies(approval, count)` changes the range without changing the approved crop. Use 1–99 copies per photo. Resolve just the two slots of the requested sheet against these ranges, repeating the last tile only to fill an odd slot. Individual files use the approval list directly.

[Save](../src/ui/Save.tsx) decodes the verified Blob directly into a preview canvas. `session.setFormat("JPEG")` changes the session preference without changing approvals. Reset restores PNG. [File preparation](../src/ui/usePrintFile.ts) keeps only the current sheet. In Individual mode it reuses verified tiles for the same queue and format, at most one file per approved photo. **Save all** prepares them serially and verifies the whole set before requesting any downloads. Only a save action creates local download URLs. Browsers can silently block multiple downloads, so offer separate buttons and ask people to check their downloads rather than reporting success.

Each preview owns an abort signal, its canvas contents and its download URLs. Changing page, queue, output or format, starting a replacement or leaving Save aborts the work, clears the canvas and revokes those URLs. After asynchronous work and before each download, check the signal, the exact session snapshot and every approval: a changed copy count can leave every approval valid but produce different sheets.

## Adding documents

Start with one profile: `us/passport/print`. Age changes guidance, not U.S. print geometry. Keep measurements in their original units and support width and height independently.

A future visa or Indian OCI application may have different rules by filing country, mission and submission channel. Verify those instructions before enabling a profile. Record the source, review date, permitted transformations, landmarks, dimensions, file limits and required copies. A route requiring an original must not inherit a crop or export workflow. Pin the profile version to the session.

## Privacy boundary

1. Load the app, rules and models from the same origin before opening a photo. If loading fails, offer manual alignment without a network fallback. No analytics or remote dependencies.
2. From photo selection through cleanup, make no automatic network requests. Enforce and [test](testing.md) this in both the page and its workers. Never place user data in URLs, logs or persistent storage.
3. Cache only an explicit list of versioned static assets. Enable offline use once cached. Activate a complete [release](testing.md#release-process) only between sessions. If an update fails, keep the previous working version. Never force a reload while editing. Release images, object URLs, canvases and per-photo worker state on reset.
4. Save only on request, after [export checks](photo-rules.md). Explain that hosting logs, cloud file providers and tools observing the browser are outside the app's control.

The [production build](../vite.config.ts) uses cumulative Content Security Policies in the document, without requiring custom hosting headers. The development server is not the privacy boundary.

1. Allow same-origin scripts, styles, images, manifest and worker registration to start the app. Narrow the manifest and worker paths as soon as the built script knows its mount. Block page connections, forms and other resources. Request no speculative DNS lookups for links. The [privacy checks](testing.md#privacy-checks) enforce the exact startup files at both mounts.
2. After page load and logo decoding, settle [offline preparation](#offline-reopening), then [block further resource loads](../src/startup.ts) except for local `blob:` workers and the browser’s install manifest. A Blob worker inherits the policies in effect at creation, including the ban on connections and even same-origin script imports. The alpha permits WASM compilation for the local landmark worker, then disables it on the page before starting the bundled [PNG compressor](../src/core/compress.ts). No JS evaluation.
3. Wait for readiness or stop the worker on failure or after three seconds. Revoke the script URL and block new workers before enabling selection. The restrictions remain through reset. They do not block explicit navigation such as following the GitHub link.

Only the checked raster goes to the compressor, not the original file or name. Each job returns compressed rows without retaining session state. The page keeps its own pixel snapshot and performs all [output checks](#verified-pngs). If the worker is unavailable, busy or fails, the same compression code runs on the page for a current file only. Leaving or replacing a preview aborts its job, terminating a busy worker rather than retrying discarded pixels. Page exit also terminates an idle worker. Subsequent exports use the page without restarting the worker or relaxing policy.

Use standalone models rather than the full MediaPipe SDK. The web SDK tested (1.4.0) attempted to send usage metrics even with local assets. Blocking telemetry is not a substitute for removing it. Verify the exact runtime and model files on every upgrade.

## Offline reopening

The [manifest](../public/manifest.webmanifest), worker registration and launch address are relative to `/` or `/picproper/`. Omit `id` so the resolved start URL identifies the installation. An explicit `id` of `./` resolves against the origin, colliding with a root installation. No install prompt is required. The [build](../vite.config.ts) pins a list of final bytes (editor and guide pages, script, CSS, mark, manifest and two PNG icons) with SHA-256 digests in `sw.js`. Cache names include the mount and the SHA-256 digest of `{ profile, model, assets }`. The script is managed by the browser’s service worker registration, not stored as another response in Cache Storage.

The [service worker](../tools/offline-worker.js) does not inherit the page CSP. It has no imports, background sync or periodic work. Its only download helper accepts entries from that list, never an incoming request or a message URL. Fetch canonical files without credentials, referrers, redirects or HTTP cache reuse. Guard ordinary network globals against accidental runtime use. These code restrictions are not a sandbox against modified code or a compromised host.

Only [page startup](../src/offline.ts) asks the worker to prepare a cache. First wait up to 3.5 seconds for the scoped worker to activate and control the page. Registration time must not consume the download budget: three seconds for the manual app or twelve seconds for the larger model builds. Send one preparation request to that controller and allow a further half second beyond its deadline for the response. A late registration cannot start preparation after fallback.

Require the scoped page’s script, profile ID, revision and model set to match the worker before reporting readiness. The manual build rejects any model other than `null` at installation. The alpha and [separate drawing fixture](models.md#isolated-landmark-integration) each pin their own model and runtime with the rules and put all their files in the same verified list. A successful model preparation response identifies the active cache. Never borrow assets from another cache or load them on first use.

Verify every download before writing any, store only canonical keys, bytes and content types, then read back and hash every entry. A failed or partial write is not ready. Keep the startup result separate from permission to edit: manual mode also works without offline reopening. Opening **Privacy** rechecks the active registration and bytes without downloading or repairing anything. No photo, age choice, filename, review revision or export is part of this protocol.

Serve only exact known GETs from verified bytes; never populate the cache from runtime requests. A missing install icon invalidates readiness, not the editor. Bound subresource cache misses through the last byte to one second for optional files and three seconds for the editor script and stylesheet. Cancel non-200 bodies immediately: receiving error headers does not mean a transfer has stopped. Abort unfinished preparation downloads and wait for them to settle before reporting failure. On a missing or damaged set, a new navigation can load the app online and try preparation again.

If the editor is incomplete and the server is unreachable but the worker remains, show reconnection guidance. The HTML itself includes retry instructions until the editor mounts, in case the server delivers the document but not the script. Evicting the registration as well leaves the browser’s own offline page. If online fallback loads a newer script after eviction, allow update discovery but don’t report readiness for a different build.

### Updates and rollback

On a return visit, the controlling worker checks for a replacement during preparation only if no other controlled window is open and no update is already waiting. Concurrent starts share the preparation. The browser may also check `sw.js` on its own schedule. A script check is browser-managed and cannot be cancelled by the app. Discovering a change does not authorize any asset requests: the installing worker needs a message from the controller with the original startup deadline. A late check can’t start a download during editing.

WebKit can resolve `update()` before exposing the installer. If the check succeeds without one, listen for `updatefound` for up to 250 ms within the original budget. Do not retry. Once the startup window closes, leave later discoveries for a future visit.

Stage each different set under its own cache name. Reject installation on a failed download, digest mismatch or incomplete write without replacing the active worker. Use the browser’s normal waiting period, never `skipWaiting()` or a forced reload. All controlled tabs keep using the same build until the last one leaves.

Activation cannot restore the old worker. To preserve its app, keep the active build’s static manifest in its own cache as `active-build.json`, hashed by the version in the cache name. This is a local copy of the build declaration, not another network download. A waiting set has no such entry. Recheck all files and write and verify the manifest before removing obsolete caches for this mount. If the waiting set was damaged, the new worker can still serve the previous verified set as a unit, including after worker restart. Repair only at startup and switch on a subsequent navigation without other clients. If the browser removes both sets, offline reopening is unavailable.

Check for other controlled windows before a cache miss can use the network. If another editor is open, show local retry advice instead of downloading a new document. Some browsers don’t identify the window a reload replaces. In that case start the response locally so the previous document can leave, then allow recovery only if the new document is the sole window. Even if the fallback editor also disappears, request only the controlling worker’s own document and select its assets for that online start. Never navigate a tab on its owner’s behalf.

Restoring an earlier release on the host follows exactly the same path. The first connected visit can still be on the old copy; close all tabs after saving, then reopen to use the verified replacement. Neither an upgrade nor a rollback can recall an offline copy.

## Publishing

The planned address is `picproper.amantalks.com`. GitHub Pages on a dedicated project subdomain is a candidate, not an approved deployment. See the [host comparison and live gates](hosting.md). Keep paths relative for `/picproper/` compatibility, but never use a shared origin for production.

Assume no configurable response headers on Pages. If the host blocks workers, keep manual editing and in-page compression. If the worker boundaries cannot be demonstrated, ship without workers (`worker-src 'none'` from startup) or use a static host that can enforce the required headers and repeat the checks there. Do not deploy if the page boundary fails. Repeat the service worker restrictions, cache and update traffic checks on the actual host before release. Likewise, settle any future local model and runtime assets before disabling resource loads; do not fetch them on first use.

Publish only approved build output. The [page generator](../tools/staticPages.tsx) renders the [editor guidance](../src/ui/Help.tsx) as `help.html`, `privacy.html` and `about.html` using relative links, the built stylesheet and icon. The pages need no script, model or editor session. The alpha labels all four HTML pages and requests `noindex`; that is not access control. Opening the Help dialog after selection only renders bundled content. Separate pages and external sites, including `amantalks.com`, are explicit navigations without referrers. Keep contributor docs in the repository.

About embeds the project license and shipped notices in the standalone page and an inert template in the editor HTML. This keeps them readable even if offline setup failed and the worker cannot recover a missing page while an editor is open. Both versions of About use the build checkout’s commit. Manual builds show an exact `v` tag or “Development build”. The alpha displays its intended version independently of any tag; verify the tag separately before publishing. A modified checkout identifies its base rather than claiming an exact match; source archives without Git metadata link to the project without a revision. For release builds verify the checkout is clean and the expected version and source link are shown.

Link each release to its complete corresponding source, including build and model conversion scripts. Retain applicable third-party licenses, copyright and attribution notices. Identify converted models, their original sources and the changes made.
