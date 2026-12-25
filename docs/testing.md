# Testing and releases

Test the [user journey](product.md) and [privacy boundary](architecture.md), not implementation details. These are planned checks. Do not claim a check passes until it runs against the relevant build.

## Every pull request

Keep the [automated checks](../.github/workflows/checks.yml) and extend them as each feature lands. `npm test` runs the [synthetic geometry tests](../tests/geometry.unit.ts) with Node’s built-in test runner (`npm run test:core`) before the browser suite.

The [welcome checks](../tests/welcome.spec.ts) exercise the production build at both mount points, including responsive layout, keyboard and touch choices, automated accessibility checks, offline interaction and reload. The [privacy suite](../tests/privacy.spec.ts) covers startup through shutdown.

The [review checks](../tests/review.spec.ts) clear a synthetic preview before confirmation to verify the original supplies the crop. They cover full-size inspection, optional guides and measurements, an advisory eye position, a low-headroom override, framing errors, unreadable originals and changes requiring a new decision. Session checks also exercise a late render, a transparent source pixel and the identity of the approved tile.

The [save checks](../tests/save.spec.ts) disconnect after startup, manually align a tagged chart and compare the actual download byte for byte with the PNG decoded for the sheet preview. The independent reader checks the file structure, both copies and the one-inch line. The checks also interrupt verification with a framing edit, force a failed decode and simulate a download that cannot start.

The [photo checks](../tests/photo.spec.ts) exercise startup gating, deliberately blocked connection and image requests, all eight JPEG and PNG orientations, malformed inputs and cleanup. The [session checks](../tests/session.spec.ts) also build the session entry point in memory to exercise full-size reads, stale revisions and interrupted decodes in each browser without exposing a test API in the app. They simulate a decoder that ignores PNG EXIF and verify that an empty JPEG scan, bad PNG checksum or invalid row filter leaves the edited revision intact. See [local setup](../README.md#run-locally) and the [dependency inventory](dependencies.md).

- Automate formatting, lint, type checks, production build and the privacy checks below. Run a small landmark regression suite and report performance changes without hard timing cutoffs.
- Pin dependencies. Review changes to transitive code, model provenance, license compatibility, notices and network behavior.
- Use deterministic synthetic inputs for crop geometry, boundary values, all eight orientations and repeated adjustments. Compare the final render to a single transformation of the original. Check unrounded limits: a 412.5-pixel head height on a 600-pixel tile is in range; 412.51 triggers a warning.
- Exercise Chromium, WebKit and Firefox with Playwright. Cover single and batch imports, manual fallback, reset, skip, warning overrides, stale approvals, invalid files and downloads. Check keyboard and touch alternatives as well as automated accessibility results.
- Independently decode PNG and JPEG outputs. Verify [dimensions and guides](photo-rules.md), color, duplicate tiles and absence of optional metadata. Seed inputs with fake private tags. Do not use personal photos in tests, traces or reports.

## Privacy checks

After [local setup](../README.md#run-locally), run `npm run build` and `npx playwright test tests/privacy.spec.ts tests/photo.spec.ts`. This serves `dist/`, not the development server. Use generated inputs only. Leave traces, screenshots and videos off. Never publish raw logs.

The [harness](../tests/privacy.ts) watches a fresh browser context before navigation. Only GETs for the document, built script, stylesheet and logo at the selected mount are allowed over the network during startup. Check the exact build filenames and resource types, not just the origin or a filename pattern. WebKit also reports the local Blob worker as an XHR; match that one URL to the worker actually started. Require readiness and script URL revocation before editing. Once selection is enabled, allow no requests. Observe failures, sockets, policy violations, navigation changes, page errors and console output. Only Firefox’s fixed microtask warning on `DecompressionStream` construction is allowed, matched in full including the local URL.

The [test-only observer](../tests/observePrivacy.ts) runs in the page and before the worker’s first instruction. It signals connection attempts synchronously, including calls the browser denies before any request event. Check actual `securitypolicyviolation` events for a page connection, image, HTTP worker and late Blob worker; check a failed initialization connection and both `fetch` and `importScripts` in the running worker. The controls use synthetic loopback targets, never a production probe. Exercise a stricter host blocking workers, a silent worker and a compression error. Each must leave manual save usable without a retry over the network.

Run the same journey connected and separately disconnected after startup, at `/` and `/picproper/` in Chromium, Firefox and WebKit. Each isolated session selects a PNG with a synthetic filename and metadata marker, tries a corrupt replacement and separately forces the native decoder to reject after validation. Confirm four points, accept warnings, preview the sheet, return to inspect and reframe the crop, then preview and download the revised sheet. The 61-second idle windows overlap. Verify reset and simulated page exit release the tile, sheet and download URL. Select again and use `simulatePagehide()` to verify preview release while policy events are still observable. This clears the photo, so select a fresh one before the real navigation and check for retained state on reopening.

Use `openPrivate(context, url, offline)` in a fresh context, exercise each new screen on its `page`, call `check()` after each step and finish with `close()` before disposing the context. Require empty file inputs, local and session storage, Cache Storage, IndexedDB and cookies. Between snapshots, also flag `setItem`, opening databases or caches and accessing the origin-private file system. Report failure categories, never captured values. The controls must reject an unapproved lookalike asset, a policy-blocked fetch, an exit beacon, a photo-dependent `beforeunload` write, transient URL and storage changes, logging and saved state.

Require both sheet preparations to receive actual worker results, the worker to remain available during idle and termination on page exit. Separately stall compression, then reset or simulate page exit. Require termination without a worker reply, page retry or verification decode, followed by a successful new save. These local static-host tests do not verify live hosting or offline relaunch. Repeat them with the real service worker and model runtime when added, including interrupted updates and missing models. Never replace an active session.

## Major releases and relevant changes

- Compare suggestions to human marks on licensed samples, aiming for 50 distinct photos per age group. Use eye spacing as the default scale for landmark error. Investigate regressions before release.
- Pair controlled defects with acceptable examples across skin tones, infant features, head coverings and off-white backgrounds. Track missed defects and false alarms separately per group. Prefer fewer reliable warnings.
- Check actual iPhone Safari and Chrome, Android Chrome and desktop browsers. Exercise HEIC, large photos, low memory, resizing, 200% zoom, VoiceOver and TalkBack. Browser emulation is not a device test.
- Only when a significant rendering change or reported scaling issue leaves uncertainty, run a maintainer-only physical print check. Measure the one-inch line and both tile edges. This is not a routine release requirement or a user feature.

## Versioning

Use [Semantic Versioning](https://semver.org/) for the application. Use `v0.x.y` during development and tags such as `v1.0.0-beta.1` for prereleases. From `v1.0.0`, bump the major version for incompatible workflow or output changes, minor for compatible features and patch for fixes. Version releases, not individual commits.

Show the app version in About. Record the exact rule revisions, model hashes and dependency versions for each build. Ship them together so a cached editor never mixes versions.

## Release process

Automate the work, not the decision to release. Release when a meaningful change is ready, not on every merge. Follow the [dependency maintenance and release evidence requirements](maintenance.md).

1. **Prepare.** Tag a reviewed commit on `main` with a `v`-prefixed version. Build the release once. Run the automated checks against that build, complete relevant manual checks and archive the tested files with their checksums.
2. **Draft.** Generate GitHub release notes from merged pull requests. Include fixes, known limitations, privacy or dependency changes, verification results, checksums and [corresponding source](architecture.md#publishing). Use GitHub Releases as the changelog.
3. **Approve.** A maintainer reviews the notes and results and explicitly approves publication. Mark beta builds as prereleases; do not promote them to production.
4. **Deploy.** Publish the approved stable release and deploy the exact archived files without rebuilding. Compare deployed checksums with the archive and repeat the [privacy checks](#privacy-checks) using synthetic inputs. Publish reproducible results.
5. **Recover.** For a serious regression, restore the last known good build and verify it again. Deliver the fix under a new tag. Preserve previous releases; never move a published tag or replace its files.
