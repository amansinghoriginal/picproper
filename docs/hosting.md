# Static hosting decision

**No deployment approved.** The proposed `v0.1.0-alpha.1` is a public, unannounced test, not a stable release. Require a robots `noindex` meta tag in the head of every alpha HTML page. This asks cooperating crawlers not to index it; anyone can still open, copy or share it.

Reject a shared `owner.github.io/picproper/` origin. Consider GitHub Pages at `https://picproper.amantalks.com/` only for the [documented app boundary](architecture.md#privacy-boundary), subject to the owner checks below. Stock Pages cannot supply a configurable browser-enforced network policy for `sw.js`. If that independent control is required, or any live check fails, do not use stock Pages.

## What the host can provide

| Question | GitHub Pages | Alternative: dedicated HTTPS static site on NGINX |
| --- | --- | --- |
| Who shares the origin? | A [project path](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) can share the account site’s origin. Set a [custom domain on the individual project](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages#using-a-custom-domain-across-multiple-repositories), not on the account site where other projects can inherit it. [Enforce HTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https). | Reserve one hostname and document root for the app. The owner is responsible for hosting costs, TLS, updates and availability. |
| Can we set headers or MIME types? | [Site settings](https://docs.github.com/en/rest/pages/pages#update-information-about-a-github-pages-site) offer no response-header controls; see also the [2023 GitHub Community reply](https://github.com/orgs/community/discussions/60087#discussioncomment-6367025). [MIME mappings](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site#mime-types-on-github-pages) come from `mime-db`, not per-repository overrides. Do not assume `_headers`, a custom CSP or cache purges. | Set [media types](https://nginx.org/en/docs/http/ngx_http_core_module.html#types) and [per-location headers](https://nginx.org/en/docs/http/ngx_http_headers_module.html). Revalidate HTML, manifest and `sw.js`. Test a separate worker CSP denying imports and restricting connections to the build’s same-origin asset URLs. Retain the app’s checks on method, URL and timing. |
| What gets logged? | GitHub [logs and stores visitor IPs](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) for security, even when signed out. A custom name doesn’t change that. | [Access logging](https://nginx.org/en/docs/http/ngx_http_log_module.html#access_log) defaults to combined logs. Disable or minimize them and review upstream logs and retention separately. |

Either host can see normal request metadata such as paths, times, user agents and any supplied referrers or cookies. Never put photo information in requests. Hosting is not anonymous. Require a dedicated [origin](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Same-origin_policy), with no unrelated content or prior workers. A different subdomain separates browser storage, not [parent-domain cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#domaindomain-value); exclude those too or choose a separate domain.

[GitHub Free requires a public repository](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site). [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) include a 1 GB published site, a 10-minute deployment timeout, 100 GB/month soft bandwidth and possible rate limiting. The 10 builds/hour soft limit excludes custom Actions builds. Recheck terms, artifact size and cold-download traffic including models. Serve static files only, never sensitive transactions.

The page applies cumulative CSP through HTML, including on offline launches. The Blob compressor [inherits CSP; the service worker does not](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy#csp_in_workers). Its [download allowlist, integrity checks and runtime guards](architecture.md#offline-reopening) are application controls, not a sandbox against modified code. Even on a configurable host, the worker reconstructs cached responses with only `Content-Type`; don’t rely on network-only HTML headers for cached pages. For example, [`frame-ancestors`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors) cannot be set in a meta tag. Review and retest any additional header requirements on both paths.

## Reproduce locally

After [local setup](../README.md#run-locally), run:

```sh
npm run build
npx playwright test -c tests --browser=all --workers=3 tests/hosting.spec.ts tests/alpha-hosting.spec.ts
npx playwright test tests/updates.spec.ts tests/offline.spec.ts tests/privacy.spec.ts
```

The [baseline hosting checks](../tests/hosting.spec.ts) use only loopback in Chromium, Firefox and WebKit. No routing, request blocking, injected policy or worker rewriting. `max-age=600` is a [reported example](https://github.com/orgs/community/discussions/11884), not a Pages guarantee. This is a controlled HTTP fixture, not a measurement of DNS, TLS, CDN behavior or production headers.

- At `/` and `/picproper/`, compare exact runtime bytes, direct 200s and MIME types. Require the mount’s own `sw.js`, [scope](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register) and versioned cache without a scope-widening header. With `text/plain` for the worker, editing stays available but offline readiness fails.
- On a worker-served visit, account for both `GET sw.js` checks with `Service-Worker: script` before selecting: the startup `update()` and the browser’s independent navigation check. [WebKit schedules a delayed check](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/workers/service/server/SWServerRegistration.cpp) even on a script-free document. Two checks are an observation for the pinned browsers, not a platform guarantee. Permit no other warm startup traffic at the server.
- On first and worker-served visits, require zero browser requests and server hits through synthetic import and PNG download, including no `sw.js` exceptions during that edit. Provoke actual CSP events for page fetch, image and worker creation and compressor fetch and script import, with no server hits. Playwright can directly probe the unmodified service worker’s guards only in Chromium.
- Separately, the [instrumented update test](../tests/updates.spec.ts) selects immediately on a warm visit, without waiting for the automatic check. Observe page and worker calls in all three engines: require no connection attempts, then deliberately call `update()` in the active worker and require detection, even though the request looks identical at the host.
- An unrelated path outside `/picproper/` has no controller but can see the registration and cached document. A different loopback port sees neither. A scope and a cache prefix are not storage isolation.
- The [update checks](../tests/updates.spec.ts) switch A → B → A. With cacheable responses, simulate a stale `sw.js` still advertising B after restoring A. B stays active until a connected startup sees and stages A and all tabs close. Confirm A reopens with the server stopped. Other cases disable HTTP caching to distinguish offline storage from browser cache hits.

## Alpha preflight

The [supplemental check](../tests/alpha-hosting.spec.ts) above copies the manual build into test output, adds `noindex` and pins four inert files in that copy’s worker inventory. It tests hosting, not suggestions. It rejects a wrong Wasm type and immutable `sw.js`, observes failed cache preparation with a corrupted graph and checks recovery. It withdraws the whole site, checks every fresh GET and demonstrates why an installed copy can still open offline.

For the [integrated rehearsal](https://github.com/amansinghoriginal/picproper/issues/65), keep `dist/` from the ordinary checks for the shared Playwright setup. Use the [artifact procedure](https://github.com/amansinghoriginal/picproper/issues/63) to prepare the one reviewed `dist-alpha/` and record the evidence digest. Run these checks between preparation and verification:

```sh
npm run test:alpha
PICPROPER_ALPHA_DIR=dist-alpha npx playwright test -c tests --browser=all --workers=3 tests/alpha-hosting.spec.ts
```

Require **existing candidate** in all three engines. The second command serves that directory unchanged on ephemeral loopback ports. It takes no live URL. For a restored copy substitute `.models/alpha-rehearsal/site` after checking the archive. Verify the artifact against the original evidence digest again after testing. Do not rebuild. The synthetic run, hosting checks and `noindex` do not establish model provenance, redistribution rights or approval.

The static root has exactly 17 regular files: `index.html`, `help.html`, `privacy.html`, `about.html`, the three generated JS/CSS/SVG files in `assets/`, `manifest.webmanifest`, `picproper-192.png`, `picproper-512.png`, `sw.js`, `THIRD-PARTY-NOTICES.md`, `ROLLDOWN-NOTICE.txt` and these four root files:

| File | HTTP media type |
| --- | --- |
| `ort-wasm-simd-threaded.wasm` | `application/wasm` |
| `blazeface.onnx`, `mesh.onnx` | `application/octet-stream` |
| `landmarks.js` | JavaScript, like `sw.js` and the editor module (`text/javascript` or `application/javascript`) |

The service worker stores the verified `landmarks.js` bytes as `application/octet-stream` for local Blob execution, not a direct worker URL. Check HTTP types separately: cache reconstruction can hide a host mistake. Expect `text/html`, `text/css`, `image/svg+xml`, `application/manifest+json`, `image/png` and plain text or Markdown for the notices. Never serve `.models/`, source archives, evidence, test data, raw runtime modules, credentials or a directory listing. No links into other trees.

## Owner-only live gates

1. **Before changes**, present the exact revision, proposed tag, notes, artifact digests, source, notices, host, DNS plan and recovery procedure. Follow [release approvals](testing.md#release-process). Obtain explicit permission for the tag, publication as a prerelease (not latest stable), hosting and DNS changes, and **separate deployment approval** for these bytes and this origin. Never deploy on merge. This alpha exception is not approval to promote other prereleases.
2. **Bind safely.** Check the owner controls the domain and target site, with no prior workers, shared cookies, authentication, unrelated content or automatic third-party requests. [Verify ownership and bind the project before pointing DNS](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site). On Pages use the project’s custom domain and a single `picproper` CNAME to the owner’s Pages hostname, without a path. Avoid wildcards and conflicting records. Confirm resolution, a valid certificate for the exact host, HTTPS enforcement and canonical redirects. No alias or shared path may serve a second runnable copy. A redirect cannot retire a worker.
3. **First deployment.** Confirm how to remove all app responses while retaining control of the name. If Pages cannot meet these conditions, use a dedicated NGINX virtual host with its own certificate, a read-only static root, file-only GET/HEAD, no directory listing or app fallback, and explicit types and headers. Repeat the checks there. Publish only the verified static archive contents at `/` in one switch, without templating, injected scripts or rebuilds. Keep deployment permissions away from PR jobs and the served tree.
4. **Verify before sharing.** Outside any service worker, compare fresh and warm GETs for `/` (same bytes as `index.html`) and every archived path. Require direct 200s, matching decoded SHA-256, the types and `noindex` above, no cookies, authentication, scope override or unexpected content. Record cache headers, validators and actual propagation. Reject long-lived immutable responses on reusable paths, stale or mixed versions and HTML fallbacks. Revalidate on a configurable host; do not assume a Pages purge or a ten-minute bound.
5. **Check clients.** With synthetic inputs only, observe real traffic without interception. Require cold and warm launch, only the root `sw.js` registration scoped to `/`, the exact verified static cache, offline reopening, suggestions and manual fallback. Check connected editing through idle, download and exit, and updates across tabs. Distinguish browser-managed worker checks from app requests. Keep deliberate failure probes local. Record the origin, revision, digests, browser versions and outcomes, not traces or raw logs.

## Manual Pages deployment

Only the owner can request the [workflow](../.github/workflows/pages.yml). A merge, tag or release does not start it. The workflow runs from `main`, **not** from the tag. The [verifier](../tools/pages.py) checks that `v0.1.0-alpha.1` still resolves to [3d624a8](https://github.com/amansinghoriginal/picproper/tree/3d624a81f8d0de9309d12bcce021ab60b69b1ced) on `main`, even after the workflow merges. It never rebuilds the editor.

1. Complete the [release process](testing.md#release-process) through publication and the first three [live gates](#owner-only-live-gates). Require a public prerelease with the original `evidence.json`, `picproper-v0.1.0-alpha.1.zip`, `picproper-v0.1.0-alpha.1-source.zip` and `model-source.zip`. All four must download anonymously and match the [independent rehearsal record](https://github.com/amansinghoriginal/picproper/issues/65#issuecomment-8074538033). Separately verify rights, complete corresponding source (including free access to matching React, React DOM and Scheduler sources), notices, release notes, SBOM and provenance. The two source ZIPs alone do not establish compliance.
2. Confirm Pages uses GitHub Actions on the verified custom domain with HTTPS enforced and the `github-pages` environment restricted to branch `main`. Freeze settings during the run. Only with **separate deployment approval** for these bytes and this origin, select **Actions → Deploy verified alpha to Pages → Run workflow**, choose `main` and change **Do not deploy** to **Deploy v0.1.0-alpha.1**. This is a deployment, not a dry run. Use a fresh approved dispatch, not a job rerun, to retry.
3. A read-only job checks the release, archive and Pages settings. Only the 17 verified static files pass to the deployment job. Record the run and pinned release separately: the workflow revision is not the editor revision. Complete live gates 4 and 5 before sharing. Stop on any mismatch.

For local checks use `python3 -B -m unittest discover -s tools -p test_pages.py` (synthetic, offline). To verify the [original sealed directory](testing.md#alpha-rehearsal), run `python3 -B tools/pages.py --offline .models/alpha-release` from the workflow checkout, substituting the actual directory if needed. This stages only the static files in a new `.models/pages-check/`, without networking, executing the archive or deploying.

## Stop and recover

On Pages, stop pending deployments. For first-deployment withdrawal, the owner uses **Settings → Pages → Your site is live at → … → [Unpublish site](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site)**. This removes the deployment, not the site settings. Do not delete the site, remove the custom domain or change DNS. Check the binding and HTTPS again. A new deployment can republish the site; require fresh approval.

Stop promotion on any mismatch. For a serious failure restore the previous verified archive unchanged. On first deployment there is no previous archive: withdraw the entire site, not just the home page. Keep TLS and the name under owner control. Return a non-runnable error for every path (the rehearsal uses empty `410` responses with `Cache-Control: no-store`). If unbinding is necessary, remove DNS first and wait for old records to expire before releasing the binding. Never leave a dangling alias.

Check fresh clients and each path again after propagation. Neither withdrawal nor rollback recalls a cached copy. Warn affected users to stop using it, save work and close every window. After restoration, test a previously cached client online, close all windows again, reopen and check About and offline use. A stale worker may delay recovery. If still affected, stop using that copy. Ship a fix under a new tag.
