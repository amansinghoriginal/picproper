# Testing and releases

Test the [user journey](product.md) and [privacy boundary](architecture.md), not implementation details. These are planned checks. Do not claim a check passes until it runs against the relevant build.

## Every pull request

Keep the [automated checks](../.github/workflows/checks.yml) and extend them as each feature lands. `npm test` runs the [synthetic geometry tests](../tests/geometry.unit.ts) with Node’s built-in test runner (`npm run test:core`) before the browser suite.

The [welcome checks](../tests/welcome.spec.ts) exercise the production build at both mount points, including responsive layout, keyboard and touch choices, automated accessibility checks, offline interaction, reload and network observation. They track attempted requests, policy violations and console output from startup through selection, failed replacement, 61 seconds idle, reset and exit, and inspect storage, caches, cookies and URLs. The one allowed runtime warning is Firefox’s fixed microtask diagnostic on `DecompressionStream` construction, matched in full including the local URL.

The [photo checks](../tests/photo.spec.ts) exercise startup gating, deliberately blocked connection and image requests, all eight JPEG and PNG orientations, malformed inputs and cleanup. The [session checks](../tests/session.spec.ts) also build the session entry point in memory to exercise full-size reads, stale revisions and interrupted decodes in each browser without exposing a test API in the app. They simulate a decoder that ignores PNG EXIF and verify that an empty JPEG scan, bad PNG checksum or invalid row filter leaves the edited revision intact. See [local setup](../README.md#run-locally) and the [dependency inventory](dependencies.md).

- Automate formatting, lint, type checks, production build and the privacy checks below. Run a small landmark regression suite and report performance changes without hard timing cutoffs.
- Pin dependencies. Review changes to transitive code, model provenance, license compatibility, notices and network behavior.
- Use deterministic synthetic inputs for crop geometry, boundary values, all eight orientations and repeated adjustments. Compare the final render to a single transformation of the original. Check unrounded limits: a 412.5-pixel head height on a 600-pixel tile is in range; 412.51 triggers a warning.
- Exercise Chromium, WebKit and Firefox with Playwright. Cover single and batch imports, manual fallback, reset, skip, warning overrides, stale approvals, invalid files and downloads. Check keyboard and touch alternatives as well as automated accessibility results.
- Independently decode PNG and JPEG outputs. Verify [dimensions and guides](photo-rules.md), color, duplicate tiles and absence of optional metadata. Seed inputs with fake private tags. Do not use personal photos in tests, traces or reports.

## Privacy checks

1. Observe page and worker traffic during startup, editing, idle, failure, export, reset and shutdown. Allow only approved startup assets. Fail on unexpected attempts, even blocked ones. Wait beyond one minute to catch delayed reporting.
2. Separately disconnect after initialization and complete the workflow. Test offline relaunch after caching, interrupted updates and missing models. Never replace an active session.
3. Inspect storage, caches, URLs and logs for test data. Confirm reset and reopening do not restore photos or edits.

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
