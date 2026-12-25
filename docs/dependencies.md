# Application dependencies

## Shipped in `dist/`

React and React DOM render the interface and update the selected guidance in memory. React DOM brings Scheduler for coordinating rendering. All three use the MIT license (copyright Meta Platforms, Inc. and affiliates), compatible with GPL-3.0-only. Vite writes their full copyright and license notices to `THIRD-PARTY-NOTICES.md` in the build. Keep that file with the bundle.

The single script needs no module-preload polyfill. Rolldown still emits a small [CommonJS loader](https://github.com/rolldown/rolldown/blob/v1.5.1/crates/rolldown/src/runtime/runtime-base.js) (`__commonJSMin`) for the packages above. Vite's generated notices omit virtual modules, so the build also copies [Rolldown's MIT notice](../public/ROLLDOWN-NOTICE.txt) from `public/`. Check it against `node_modules/rolldown/LICENSE` when updating the bundler.

The logo, icons and synthetic portraits are original project artwork. The [install manifest](../public/manifest.webmanifest) uses 192 and 512 pixel PNGs rendered from [the project mark](../src/ui/mark.svg) on square browser canvases. Text uses system fonts. All [startup and offline assets](architecture.md#offline-reopening) are local; following the GitHub link is a user-initiated navigation. There are no remote assets, model files or telemetry services.

The [local landmark models](models.md) have a separate asset and rights inventory. They are not part of `npm ci`, `npm run build` or the manual workflow.

### Practice portraits

The three Adult, three Child and three Baby drawings in [Portrait.tsx](../src/ui/Portrait.tsx) are original project artwork under [GPL-3.0-only](../LICENSE), adapted from the project's [welcome portraits](https://github.com/amansinghoriginal/picproper/blob/b385daf8599b1b980cfb94957735d504c82340c3/src/ui/Portrait.tsx). Changes include eye placement and highlights, hair, skin and clothing variations, wider framing and off-center examples. No external photos, traced likenesses, fonts or datasets are involved. Use, modify and redistribute under that license; keep the license and notices, identify changes and supply corresponding source with distributed builds.

To reproduce a set, pick an age and choose **Try 3 samples**. The same paths used for the welcome illustration are drawn with `Path2D` on a 400-unit square, scaled to 1000 × 1000 pixels. The head centers are at 50%, 44% and 55% of the width. The browser generates the PNGs locally; antialiasing and compressed bytes can vary. These are placement exercises, not evidence of photo suitability or detection accuracy.

Only this bounded drawing canvas uses `toDataURL`, because idle-scheduled `toBlob` can stall for several seconds in Chromium. Decode the string directly into PNG bytes in memory, never pass it to a URL consumer and never put personal pixels on this canvas. The ordinary import and verified print paths handle the resulting Blobs.

## Alpha-only additions

`dist-alpha/` adds two translated Google MediaPipe models (Apache-2.0), the plain SIMD ONNX Runtime Web 1.31.1 WASM and `landmarks.js`, which bundles the verified WASM-only module and its transformed loader. Preserve the [actual component notices and corresponding source](runtime-sources.md#public-alpha-preparation), not just Microsoft's MIT license. The build embeds the alpha notice block with the existing notices for offline use. No CDN, npm runtime dependency, reference interpreter, source archive or generated model checkout belongs on the site.

The [source preparation tools](../tools/models/alpha.py) use Python's standard library, the existing Vite worker recipe and public upstream sources checked against pins. GitHub CLI can supply the previously verified build inventories; no repository access is needed in the editor. The [internal review ZIP](runtime-sources.md#internal-candidate-source-kit) is not the model source supplement. Verify the complete release and its source availability before distribution.

## Build and verification only

The [manifest](../package.json) pins the Node.js and npm pair and all direct packages. The [lockfile](../package-lock.json) records exact versions, SHA-512 archive integrity and licenses, including optional platform binaries. Registry URLs are omitted so a contributor's registry mirror does not become a build requirement. [npm configuration](../.npmrc) disables dependency install scripts.

| Tool | Purpose and dependency review |
| --- | --- |
| Node.js and npm | Run the build and install the locked tree. Node.js is MIT with [bundled notices](https://github.com/nodejs/node/blob/v24.24.0/LICENSE); npm CLI is Artistic-2.0. |
| TypeScript | Strict type checking (Apache-2.0, including native binaries). Node, React and React DOM declarations, `csstype` and `undici-types` supply API types (MIT). |
| Vite | Local development, production bundling, notices and preview. Vite, Rolldown and its bindings, Oxc types, file matching and watching, PostCSS and Nano ID are MIT. Lightning CSS and bindings are MPL-2.0; `detect-libc` is Apache-2.0, `picocolors` ISC and `source-map-js` BSD-3-Clause. |
| Biome | One formatter and linter including platform binaries (MIT or Apache-2.0). |
| Playwright Test | Test runner, browser automation and local server lifecycle (Playwright and its core: Apache-2.0). The pinned package selects test browser revisions; install them separately, not in the app. |
| `@axe-core/playwright` | Runs axe-core accessibility checks on the rendered page (both MPL-2.0). |
| `jpeg-js` | An independent Node decoder for synthetic JPEG downloads, not shipped in the app. Version 0.4.4 has no dependencies or install scripts. The package and unused encoder carry BSD-3-Clause notices; the decoder carries Apache-2.0. Both licenses are compatible with GPL-3.0-only. `decode` parses in-memory bytes directly, not the internal legacy XHR loader. Tests disable tolerant decoding and cap memory and dimensions. |
| GitHub Actions | [Checkout and Node setup](../.github/workflows/checks.yml) use full upstream commit IDs, including their bundled dependencies (MIT actions, copyright GitHub, Inc. and contributors). They read the PR and provision Node without retaining checkout credentials or sharing a dependency cache. |
| Manual Pages deployment | [Upload Pages artifact](https://github.com/actions/upload-pages-artifact/tree/184611a949513b20f61dfa428290541c8711cfdf) packages the verified site with its [pinned artifact uploader](https://github.com/actions/upload-artifact/tree/043fb46d1a93c77aae656e7c1c64a875d1fc6a0a). [Deploy Pages](https://github.com/actions/deploy-pages/tree/368f82528645a54fb793d4d04e342629a3f51346) uses GitHub’s deployment API and short-lived OIDC identity without a stored deployment key. These MIT actions (GitHub, Inc. and contributors) run only in the [manual workflow](../.github/workflows/pages.yml), not in the app. The runner’s GitHub CLI reads repository metadata; Python’s standard library downloads public assets and checks the pins. |

Setup downloads packages and test browsers. The PR job also installs system libraries. None of these tools or browser installations are redistributed as part of the app. Follow the [maintenance and release requirements](maintenance.md) before updates or publication.
