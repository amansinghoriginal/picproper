# Testing and releases

Test the [user journey](product.md) and [privacy boundary](architecture.md), not implementation details. These are planned checks. Do not claim a check passes until it runs against the relevant build.

See [evaluating suggestions and photo checks](evaluation.md) for the small synthetic PR suite, its reference drawings and the separate process for measuring real changes.

For any change to model tools, weights, runtime or suggestions, also [rebuild, verify and exercise the candidate](models.md) separately. The normal checks need no model downloads. They run the [drawing fixture](models.md#isolated-landmark-integration) with deterministic tensors, including point editing, manual fallback, cancellation, cache updates and byte comparison, and check that the production build stays manual.

## Every pull request

Keep the [automated checks](../.github/workflows/checks.yml) and extend them as each feature lands. `npm test` runs the [synthetic geometry tests](../tests/geometry.unit.ts) with Node’s built-in test runner (`npm run test:core`) before the browser suite.

The [welcome checks](../tests/welcome.spec.ts) exercise the production build at both mount points, including responsive layout, keyboard and touch choices, automated accessibility checks, offline interaction and reload. Expand Help and Privacy, scroll to the end and check the fixed Close target, dismissal, focus return and reopening at the top. At 320 CSS pixels, hold the Privacy recheck until Close (125% text) or the first disclosure (200% text) is focused. Require the focused control and Close to stay fully visible when the result wraps. The [privacy suite](../tests/privacy.spec.ts) covers startup through shutdown.

After building, run `npx playwright test tests/accessibility.spec.ts tests/alignment.spec.ts tests/review.spec.ts tests/save.spec.ts tests/help.spec.ts tests/gallery.spec.ts tests/queue.spec.ts`. The [accessibility journey](../tests/accessibility.spec.ts) uses Tab (Option-Tab in macOS WebKit), arrows and Enter from file choice through a decoded download. Playwright supplies synthetic files to the picker. Check tap alternatives, mixed import and review decisions, dialogs, retry focus, status text, 44-pixel targets and axe findings. At 320 CSS pixels, double the root font and apply WCAG text spacing: 1.5 line height, 2em paragraph spacing, .12em letter spacing and .16em word spacing. At 768 × 620 and 320 × 480 with 200% text, check each zoom and pan Tab stop and require both focused eye labels to be fully visible. Delay a failing gallery import and **Save all** verification to check focus during reflow, removal and retry. Emulate forced colors in Chromium.

These checks do not establish WCAG conformance, actual speech or browser zoom behavior. Repeat with native 200% zoom and a desktop screen reader, and run the [manual phone check](#manual-phone-check) with VoiceOver and TalkBack. Check focus and announcements after a bad import, each mark, selection or skip, warning, sheet change and download. Record device, browser, input, build and pass/fail or not run. Distinguish operating controls from visually judging the marks, likeness and print preview.

The [guide checks](../tests/help.spec.ts) follow the script-free links at both mounts with JavaScript disabled, allow only local page, style and icon requests, compare the guidance and notices to their sources and check keyboard access at 320 CSS pixels. They also exercise the Help dialog during an offline edit and run automated accessibility checks on expanded standalone pages with the host stopped. Fail cache preparation with a missing icon, restore the host and read the full notices by keyboard after import without a new tab or request. The [hosting checks](../tests/hosting.spec.ts) open printing help during a connected edit without request interception. These do not verify live link availability or screen readers.

The [offline checks](../tests/offline.spec.ts) serve `dist/` without HTTP caching at both mounts. Check the active worker scope, manifest link and optional prompt dismissal (simulated), plus Chromium’s resolved installation ID, scope, start URL and installability diagnostics. Close the first tab, stop the loopback server, confirm it is unreachable, open a new tab in the same context and complete a manual batch. Decode both downloaded PNGs independently and compare every pixel, orientation and filename.

Exercise disabled storage, a bad digest during setup, corruption after setup, eviction, recovery online and history restoration. Stall an evicted logo before headers and during an HTTP 200 body. Leave HTTP 503 bodies open for the logo and the stylesheet. Require zero pending downloads at selection and after import, and no new requests during editing. Return HTTP 200 for HTML but 503 for an evicted script and check for visible retry guidance until a successful reload. Native installation, OS eviction and browser restarts still need device checks.

The [five-screen checks](../tests/flow.spec.ts) run with network and storage observation. At 320 × 640 and 1280 × 800, import a PNG, a small mirrored JPEG, a broken PNG and a rotated PNG offline. Revisit the first selection and open **Adjust crop**. Accept the low-resolution warning on the second and review the third. Decode both downloaded PNG sheets and all three individual JPEGs independently, checking order, spare and pixel agreement. Also try the three age groups in the demo, mark the illustrations by touch, open help offline and interrupt a sample decode before choosing another photo. Run `npx playwright test tests/flow.spec.ts` after building.

The [gallery checks](../tests/gallery.spec.ts) cover the six- and twelve-photo limits at 919 and 920 CSS pixels, a full batch narrowed to phone width, interrupted and failed imports, and the journey from one photo to several selections. They exercise skipping, auto-advance, undo and guidance changes under the privacy harness. An offline batch includes a compatible JPEG and a malformed phone original, cancels stalled compression by returning to the gallery, then retries and independently checks the downloaded sheet.

The [review checks](../tests/review.spec.ts) clear a synthetic preview before confirmation to verify the original supplies the crop. Tap **View full size**, pan and tap the same coordinates to return. Check the fitted view, scroll offsets and selection on phones and desktop. Repeat with the crop partly above the viewport and check the page stays put. At 320 × 480 with 200% text and guides on, keep the pan arrows and return button in view together. Check that blocked and pending drafts are described as editing previews, not output pixels.

Also check keyboard scrolling and focus, optional guides and measurements, age-specific human checks, an advisory eye position, a single override for multiple warnings, framing errors, unreadable originals and changes requiring a new decision. [Session checks](../tests/session.spec.ts) also exercise late renders and checks, failed optional analysis, a transparent source pixel and the identity of the approved tile.

In Chromium, use browser-protocol touch input at 390 × 740 and 1280 × 800 to drag and pinch from the margins, expose an edge, recover and keep panning with one finger. Stall the original decode through release and independently compare the downloaded PNG pixels with keyboard adjustments. Also interrupt a pan by losing capture, resizing and leaving Review in all three engines. Repeat gestures on real phones; automation does not verify hardware.

The [eye-band checks](../tests/eye-band.spec.ts) drag a synthetic chart across both limits at phone and desktop widths. Check the fixed band and its live label during gaps, off-crop marks, zoom, rotation and delayed renders. Neither band color may allow a blocked or pending crop to be used.

Run `npx playwright test tests/review.spec.ts tests/session.spec.ts tests/landmarks.spec.ts` after building. The [isolated review controls](evaluation.md#final-crop-review-controls) reframe a pair to exclude and include the second face. Force a detector timeout, verify neither approval action is available until it settles and inject a late warning after saving. With missing or corrupt model assets, confirm a color warning still requires an override while the face check is unavailable. Independently decode both manual downloads. Never use personal images.

The [save checks](../tests/save.spec.ts) disconnect after startup, manually align a tagged chart and compare the actual downloads byte for byte with the PNGs decoded for sheet and individual previews. The independent reader checks the file structure and both copies. The checks also interrupt verification with a framing edit, force a failed decode and simulate a download that cannot start.

For single, mixed and odd PNG and JPEG sheets, [check the decoded margins](../tests/sheet.ts): every trim tick, both complete ruler rows, bounded caption and icon, and white space everywhere else. For a visual check, choose **Try 3 samples**, mark and use the drawings, then save a sheet. Inspect it at full size and scaled down. The line and caption should be easy to distinguish, with no marks inside either photo.

The [format checks](../tests/jpeg-save.spec.ts) save tagged synthetic charts in both formats offline. Compare the mixed sheet, including guides, to the exact PNG and compare individual files to known sRGB bytes: dark `(7,13,19)`, light `(246,240,235)` and a one-pixel red/cyan checkerboard. The [Node JPEG reader](../tests/readPrintJpeg.ts) checks every segment and decodes independently of the browser. Verify preview bytes, MIME type, filenames, repeated tiles, format changes during verification and **Save all**, URL cleanup and a new session starting in PNG. Switch rapidly between formats without page errors or unintended downloads, then independently decode the current PNG.

The [JPEG controls](../tests/jpeg.spec.ts) exercise stuffed scan bytes, seeded metadata, damaged and truncated scans, wrong parameters, failed decodes, transparency and both sides of the [pixel and block error limits](architecture.md#verified-jpegs). Run `npx playwright test tests/jpeg.spec.ts tests/jpeg-save.spec.ts` after building.

The [queue checks](../tests/queue.spec.ts) approve tagged charts out of order and skip one. Independently compare every downloaded tile pixel for mixed sheets, spares, explicit repeats and separate files. Check keyboard navigation, a Chromium touch swipe, copy changes during verification, cancellation during **Save all** and fallback buttons when only one download starts. The privacy harness watches both output types, including download URL cleanup on navigation, count changes and page exit.

The [photo checks](../tests/photo.spec.ts) exercise startup gating, deliberately blocked connection and image requests, all eight JPEG and PNG orientations, malformed inputs and cleanup. The [session checks](../tests/session.spec.ts) also build the session entry point in memory to exercise full-size reads, stale revisions and interrupted decodes in each browser without exposing a test API in the app. They simulate a decoder that ignores PNG EXIF and verify that an empty JPEG scan, bad PNG checksum or invalid row filter leaves the edited revision intact. See [local setup](../README.md#run-locally) and the [dependency inventory](dependencies.md).

- Automate formatting, lint, type checks, production build and the privacy checks below. Run a small landmark regression suite and report performance changes without hard timing cutoffs.
- Pin dependencies. Review changes to transitive code, model provenance, license compatibility, notices and network behavior.
- Use deterministic synthetic inputs for crop geometry, boundary values, all eight orientations and repeated adjustments. Compare the final render to a single transformation of the original. Check unrounded limits: a 412.5-pixel head height on a 600-pixel tile is in range; 412.51 triggers a warning.
- Exercise Chromium, WebKit and Firefox with Playwright. Cover single and batch imports, manual fallback, reset, skip, warning overrides, stale approvals, invalid files and downloads. Check keyboard and touch alternatives as well as automated accessibility results.
- Independently decode PNG and JPEG outputs. Verify [dimensions and guides](photo-rules.md), color, duplicate tiles and absence of optional metadata. Seed inputs with fake private tags. Do not use personal photos in tests, traces or reports.

## Phone originals

Run `npx playwright test tests/phone.spec.ts` after building. These checks measure native support independently, then require either an upright preview and a verified 600 × 600 sRGB PNG or local recovery. They also substitute a decoder that ignores color, simulate a missing HEIC codec offline and reject malformed, oversized, sequence and unknown-color inputs.

The [inline charts](../src/core/colorCharts.ts) and [test grid](../tests/gridChart.ts) are original synthetic data under the project license. Four flat Display P3 quadrants, in reading order, are `(200,100,50)`, `(120,200,80)`, `(60,100,200)` and `(225,190,85)`. Linearize with the sRGB transfer function, convert P3 through D65 XYZ to sRGB, then encode and round: `(215,93,31)`, `(89,203,56)`, `(45,101,207)`, `(232,188,60)`. Allow five levels per channel for lossy encoding and native rounding. A clockwise quarter turn puts the blue patch at top left.

To reproduce the references, expand the quadrants without interpolation to 192 × 128 or 1536 × 1024 for the grid. The original RGB matrix profile uses D50-adapted P3 colorants and ICC type 3 sRGB curves; it can be extracted from the chart’s JPEG `ICC_PROFILE` segment. PNG and JPEG were encoded with Pillow 13.0.0 (JPEG quality 98). For HEIC, set EXIF orientation 6 on the PNG and convert with macOS 27.3 `sips -s format heic -s formatOptions 96 chart.png --out chart.heic`. The NCLX variant replaces the ICC `colr` with full-range 12/13/6, adjusting container lengths and item offsets. No fixture-generation tools are required to build or test.

**Hardware check still required:** On an iPhone, use Safari and Chrome to pick the same non-personal, rotated Display P3 HEIC from both Photos and Files. Record iOS and browser versions, picker route, original versus compatible format supplied, upright corners, exported sRGB swatches and any recovery steps. Compare a malformed copy and an unsupported browser, retry a locally exported high-quality sRGB JPEG and verify the original is unchanged. Record only synthetic evidence. Desktop WebKit is not a substitute.

## Privacy checks

After [local setup](../README.md#run-locally), run `npm run build` and `npx playwright test tests/privacy.spec.ts tests/photo.spec.ts tests/offline.spec.ts tests/updates.spec.ts`. This serves `dist/`, not the development server. Use generated inputs only. Leave traces, screenshots and videos off. Never publish raw logs.

Also run the [static hosting rehearsal](hosting.md#reproduce-locally) without request interception. It covers cacheable responses at both mounts and distinguishes worker scope from origin isolation. A passing local run does not replace the [owner-only live checks](hosting.md#owner-only-live-gates).

The [harness](../tests/privacy.ts) watches a fresh browser context before navigation. Allow only startup GETs for the document, built script, stylesheet, logo, manifest, service worker and its [known static files](../tests/staticFiles.ts) at the selected mount. Check the exact build filenames and resource types, not just the origin or a filename pattern. WebKit also reports the local Blob worker as an XHR; match that one URL to the worker actually started. Require an active service worker controller, compressor readiness and script URL revocation before editing. Once selection is enabled, allow no requests. Observe failures, sockets, policy violations, navigation changes, page errors and console output. Only Firefox’s fixed microtask warning on `DecompressionStream` construction is allowed, matched in full including the local URL.

The [test-only observer](../tests/observePrivacy.ts) runs in the page and before the compressor’s first instruction. It signals connection attempts synchronously, including calls the browser denies before any request event. Check actual `securitypolicyviolation` events for a page connection, image, HTTP worker and late Blob worker; check a failed initialization connection and both `fetch` and `importScripts` in the running worker. The service worker has a separate boundary: for the idle journeys wrap both its captured fetch and its guarded runtime APIs, signal attempts to the page over a test-only channel and compare loopback request counts through exit. Verify the guards with blocked `fetch` and `importScripts` controls. The controls use synthetic loopback targets, never a production probe. Exercise a stricter host blocking workers, a silent worker and a compression error. Each must leave manual save usable without a retry over the network.

Run the same journey connected and separately disconnected after startup, at `/` and `/picproper/` in Chromium, Firefox and WebKit. Each isolated session selects a PNG with a synthetic filename and metadata marker, tries a corrupt replacement and separately forces the native decoder to reject after validation. Confirm four points, accept warnings, preview the sheet, return to inspect and reframe the crop, then preview and download the revised sheet. The 61-second idle windows overlap. Verify reset and simulated page exit release the tile, sheet and download URL. Select again and use `simulatePagehide()` to verify preview release while policy events are still observable. This clears the photo, so select a fresh one before the real navigation and check for retained state on reopening.

Use `openPrivate(context, url, offline)` in a fresh context, exercise each new screen on its `page`, call `check()` after each step and finish with `close()` before disposing the context. Require the startup acknowledgement and independently check exactly the scoped, versioned static cache, including its keys, headers and content hashes, before disconnecting. Check again offline. Exercise a controller still reporting `installing` (observed in Firefox) and cold registration taking longer than the download budget. Reject a negative acknowledgement even when the files are intact.

Require empty file inputs, local and session storage, IndexedDB and cookies. Between snapshots, also flag `setItem`, opening databases or caches, cache writes and accessing the origin-private file system. Report failure categories, never captured values. The controls must reject an unapproved lookalike asset, a policy-blocked fetch, an exit beacon, a photo-dependent `beforeunload` write, transient URL and storage changes, logging and saved state.

Require both sheet preparations to receive actual compressor results, the compressor to remain available during idle and termination on page exit. Separately stall compression, then reset or simulate page exit. Require termination without a worker reply, page retry or verification decode, followed by a successful new save.

The [update rehearsal](../tests/updates.spec.ts) builds a second production bundle with a distinct script and title, switches the loopback host between builds and stops it for offline launches. Check both inventories independently during a pending update and only the activated inventory after closing both tabs. Verify a synthetic download, rollback, recovery after eviction, an interrupted body, corrupt script, failed cache write and incompatible model declaration. At both mounts damage a waiting set before activation and require the previous build to reopen offline. Separately remove the active script during an edit and require a second tab to show local recovery without requesting files or disturbing the edit. Distinguish browser checks of `sw.js` from app requests by observing explicit `update()` and worker network calls as well as host traffic. The [isolated model journeys](../tests/landmarks/journeys.ts) also exercise missing and corrupt graphs, changed worker bytes and eviction of a waiting graph. These local tests do not verify live hosting.

Exercise WebKit’s `parsed` state and delayed `updatefound` separately. Expose the installer just after the check resolves and again in a separate run only after importing a photo. Only the startup case may stage assets. Also remove the fallback editor after losing a waiting release, reconnect and recover in the same window without clearing storage.

## Manual phone check

Use an actual iPhone with Safari and an Android phone with Chrome. The [touch rehearsal](../tests/save.spec.ts) is not device evidence.

1. Run `node tests/phone.ts` in the checkout to create `phone-chart.png`, a four-target chart with synthetic EXIF and comment tags. Copy it and the tested `dist/` unchanged by cable to local, non-synced storage. Set downloads to local storage too. Serve only `dist/` with a trusted on-device static server bound to `127.0.0.1`. Open its loopback URL in the named browser, not a file preview or embedded browser.
2. Once **Choose a photo** is enabled, stop the server, unplug and enable airplane mode with Wi-Fi off. Keep the tab open. Choose the chart from local files, not a photo library. Record picker or provider limitations separately from app errors.
3. Tap the center dots in order: left, right, top, bottom. Drag a point to check the magnifier, then select its name and re-tap to correct it. Try zoom and Fit. Check primary actions remain visible and reachable, and use VoiceOver or TalkBack to check names, focus and spoken progress.
4. **Confirm four points**, choose **View full size**, pan and tap the same spot for **Back to crop**. Choose **Use this photo** and **Save PNG**. Reopen the actual download offline. Look for all four targets in both copies, cutting guides, a labeled scale and a small icon at the top right, without editing overlays. Return to the tab, **Remove photo and start over**, then reselect the chart. Expect no marks, undo history, approval or sheet.
5. Copy the original download back by cable without re-encoding. Run `node tests/phone.ts picproper-4x6.png` with its actual path. Expect `OK`: the [independent reader](../tests/readPrintPng.ts) checks RGB8, 1800 × 1200 pixels, checksums, decoded rows and only IHDR/IDAT/IEND. The [script](../tests/phone.ts) checks for no source marker, identical nonblank 600 × 600 tiles and the sheet margins. Check the chart visually too; manual taps vary.

Record model, OS and browser versions, build commit, offline steps, accessibility and file results per device. Share only synthetic findings, not logs or personal files. Leave missing cases open. Link fixes and retest failures before independent review.

## Major releases and relevant changes

- Compare suggestions to human marks on licensed samples, aiming for 50 distinct photos per age group. Use eye spacing as the default scale for landmark error. Investigate regressions before release.
- Pair controlled defects with acceptable examples across skin tones, infant features, head coverings and off-white backgrounds. Track missed defects and false alarms separately per group. Prefer fewer reliable warnings.
- Check actual iPhone Safari and Chrome, Android Chrome and desktop browsers. Exercise HEIC, large photos, low memory, resizing, 200% zoom, VoiceOver and TalkBack. Browser emulation is not a device test.
- Only when a significant rendering change or reported scaling issue leaves uncertainty, run a maintainer-only physical print check. Measure the one-inch line and both tile edges. This is not a routine release requirement or a user feature.

## Versioning

Use [Semantic Versioning](https://semver.org/) for the application. Use `v0.x.y` during development and tags such as `v1.0.0-beta.1` for prereleases. From `v1.0.0`, bump the major version for incompatible workflow or output changes, minor for compatible features and patch for fixes. Version releases, not individual commits.

Show the app version in About. Record the exact rule revisions, model hashes and dependency versions for each build. Ship them together so a cached editor never mixes versions. For the alpha, the intended version `v0.1.0-alpha.1` and exact source commit identify even an untagged candidate. The label is not a tag, approval or claim of release.

## Release process

Automate the work, not the decision to release. A PR or merge never publishes. Use GitHub Releases as the changelog. The same [redistribution, dependency and owner checks](maintenance.md) apply to hosted, downloadable and offline builds, including public tests.

1. **Prepare.** Choose a clean reviewed commit on `main`. Build once, archive and test those bytes. Complete the [stable checks](#major-releases-and-relevant-changes), including [broader evaluation](https://github.com/amansinghoriginal/picproper/issues/22) and physical-device evidence, before stable promotion. The owner may separately approve an unannounced public alpha for Mac and phone testing **before** those results. Limit that exception to editable eye and chin suggestions, manual crown, confirmation and fallback. No automatic photo-quality or extra-face checks. Never waive privacy, export integrity or licensing.
2. **Draft.** Prepare GitHub release notes from merged changes. Include limitations, privacy and dependency changes, actual verification and omissions, checksums and [corresponding source](architecture.md#publishing). Recheck official guidance. Present the exact version, commit, evidence digest, notes, source access and proposed host to the owner. Do not tag without explicit approval.
3. **Approve.** Verify the real tag against the reviewed commit and archived evidence. Require explicit owner approval to publish. Mark alphas and betas as prereleases, not latest or stable. Supply complete source and notices at the same time. Never move a published tag or replace its files.
4. **Deploy.** Obtain separate deployment and any required host or DNS approval. Use the [dedicated host and live checks](hosting.md#owner-only-live-gates) for an approved hosted alpha or stable release. Deploy only the tested static archive, without rebuilding. The [manual Pages workflow](hosting.md#manual-pages-deployment) is for the sealed alpha only. Compare live bytes and repeat [privacy checks](#privacy-checks) with synthetic inputs. Record actual outcomes separately from local results.
5. **Recover.** Stop on a mismatch or serious regression. Withdraw a first deployment or restore the previous verified archive unchanged. Recheck live bytes, worker updates and previously cached clients. [Notify affected users](maintenance.md#notifying-users); offline copies cannot be recalled. Fix under a new version.

### Alpha rehearsal

Use Python 3.11+ and [local setup](../README.md#run-locally), including Playwright’s Chromium shell. PRs run `python3 -B -m unittest discover -s tools -p test_alpha.py` after `npm run build` and browser installation. This uses the manual bundle and synthetic editor, model and source fixtures; it does not establish that a real alpha is ready.

For [integrated verification](https://github.com/amansinghoriginal/picproper/issues/65) after the alpha editor and model packaging land, use a clean checkout and set `REV` to the independently reviewed full commit SHA, not a branch name. Run PR checks first. Follow the [model instructions](models.md) for the pinned runtime, notices and corresponding-source inputs, including the verified inventory fallback if the public run expires. Never use the private review kit. Then run the single alpha build and seal it before testing:

```sh
npm run models:prepare
# If not already included by models:prepare:
python3 -B tools/models/alpha.py prepare
gh run view 51770881517 --log -R amansinghoriginal/picproper | python3 -B tools/models/alpha.py sources
npm run build:alpha
python3 -B tools/alpha.py prepare "$REV"
```

The [local tool](../tools/alpha.py) checks `dist-alpha/`, calls the model packager and creates `.models/alpha-release/` once. Keep the whole directory privately for verification. Record the printed `evidence.json` SHA-256 independently as `DIGEST`; never take a replacement digest from the files under test. A failed or interrupted preparation is not a candidate. Preserve existing evidence and use a fresh checkout to start over.

- Only `picproper-v0.1.0-alpha.1.zip` contains the static site. Require four `noindex` HTML pages, the editor JS, CSS, SVG, manifest, two icons, both notice files, `sw.js`, `ort-wasm-simd-threaded.wasm`, `blazeface.onnx`, `mesh.onnx` and `landmarks.js`. Check pins, profile, model identity and versioned cache against the bytes. No links, extras, manual build, raw runtime module or checkout.
- Keep `evidence.json`, `npm.cdx.json`, `draft.md`, the separate PicProper source ZIP and `model-source.zip` **outside** the static root. Check both About views, the exact source link, full licenses, attribution, modifications and practical access to both source archives. Follow [release evidence requirements](maintenance.md#evidence-for-each-release); the npm inventory alone is not the final SBOM. Complete notes and record results separately without editing sealed files.

During preparation and verification an [offline Chromium probe](../tools/alpha-browser.mjs) parses each HTML head and checks the visible version and source link in both About views. It intercepts local assets without a server and substitutes a controller that records the editor’s startup script, profile and model, then declines cache preparation. This checks active identity, not successful caching or inference.

Run the editor and [host rehearsals](hosting.md) on that existing directory. Use synthetic inputs only. Verify suggestions, corrections, fallback, actual PNG and JPEG downloads, disconnected reopening, zero app requests during editing and no saved photo data. Then compare the tested directory, independent evidence pin and archive, and rehearse offline recovery:

```sh
npm run test:alpha
python3 -B tools/alpha.py verify "$REV" "$DIGEST"
python3 -B tools/alpha.py restore "$REV" "$DIGEST"
python3 -B tools/alpha.py withdraw
python3 -B tools/alpha.py restore "$REV" "$DIGEST"
```

`restore` stages and rechecks the pinned ZIP before renaming it to `.models/alpha-rehearsal/site/`. It needs neither the build directory nor a rebuild. If interrupted before the rename, retry with the same digest. Each attempt uses a fresh staging directory and never promotes an abandoned copy. `withdraw` renames only that local site to a separate `withdrawn-*` directory. No host or DNS operation is involved.

An untagged rehearsal stops here. Only after the owner approves the tag for this evidence and the real tag exists, confirm fresh `origin/main` and tag references against the public repository. Run `python3 -B tools/alpha.py check-tag "$REV" "$DIGEST" --owner-approved` in the same clean checkout. This read-only check requires the tag to resolve to that commit on `origin/main`, rechecks the model source, evidence and unchanged build, and never creates a tag. The flag acknowledges a decision; it cannot grant or authenticate approval. Stop on refusal or mismatch. Publication, infrastructure changes, deployment and live verification remain separate.
