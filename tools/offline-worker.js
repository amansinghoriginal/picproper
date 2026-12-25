// Vite prepends the version and the exact static files for this build.
const scope = self.registration.scope;
const prefix = `picproper:${new URL(scope).pathname}:`;
const record = new URL("active-build.json", scope).href;
const documentUrl = new URL("index.html", scope).href;

function release(manifest) {
  const cacheName = prefix + manifest.version;
  const assets = manifest.assets.map((file) => ({
    ...file,
    cacheName,
    url: new URL(file.path, scope).href,
  }));
  const editor = assets.filter(
    (file) => file.type === "text/javascript" || file.type === "text/css",
  );
  return { ...manifest, cacheName, assets, editor };
}
const target = release(build);
const preparationMs = supportedModel ? 12000 : 3000;

// The document's CSP does not apply here. Keep one narrow path to the network,
// never forwarding a client Request, headers, credentials or a supplied URL.
const download = ((get) => async (file, controller) => {
  if (!target.assets.includes(file)) throw new Error("Not a build asset");
  const response = await get(file.url, {
    mode: "same-origin",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: controller.signal,
  });
  // Fetch resolves at headers. Never discard or forward a streaming error body.
  if (response.status !== 200) {
    const cancelled = response.body?.cancel();
    controller.abort();
    await cancelled;
    throw new Error("Unavailable build asset");
  }
  return response;
})(self.fetch.bind(self));

function denied() {
  throw new Error("No runtime connections");
}
for (const api of ["fetch", "importScripts", "WebSocket", "EventSource", "WebTransport"]) {
  Object.defineProperty(self, api, { value: denied });
}

async function hash(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

async function verified(file, response) {
  if (response?.status !== 200) return;
  const bytes = await response.arrayBuffer();
  if ((await hash(bytes)) !== file.hash) return;
  // No host-specific metadata in storage or in the reconstructed response.
  return new Response(bytes, { headers: { "Content-Type": file.type } });
}

async function read(file) {
  const response = await caches.match(file.url, { cacheName: file.cacheName });
  return verified(file, response);
}

async function complete(files = target.assets) {
  return (await Promise.all(files.map(read))).every(Boolean);
}

async function stage(deadline) {
  // A delayed registration or message must not start work after the page's startup gate.
  const remaining = deadline - Date.now();
  if (!(remaining > 0 && remaining <= preparationMs)) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), remaining);
  const downloads = target.assets.map(async (file) => {
    const response = await verified(file, await download(file, controller));
    if (!response) throw new Error("Incomplete build");
    return { file, response };
  });
  try {
    const files = await Promise.all(downloads);
    const cache = await caches.open(target.cacheName);
    const writes = await Promise.allSettled(
      files.map(({ file, response }) => cache.put(file.url, response)),
    );
    return writes.every((write) => write.status === "fulfilled") && (await complete());
  } finally {
    controller.abort();
    clearTimeout(timeout);
    // One failure rejects Promise.all before its siblings have settled.
    await Promise.allSettled(downloads);
  }
}

// A browser may discover a worker at any time. Only the active controller
// can authorize downloads, and only inside a page's startup budget.
let authorize;
const grant = new Promise((resolve) => {
  authorize = resolve;
});

async function install() {
  const { version, ...manifest } = build;
  if (
    manifest.model !== supportedModel ||
    (await hash(new TextEncoder().encode(JSON.stringify(manifest)))) !== version
  )
    throw new Error("Incompatible build");
  if (!self.registration.active || (await complete())) return;
  const permission = await Promise.race([
    grant,
    new Promise((resolve) => setTimeout(resolve, 3500)),
  ]);
  if (!permission || permission.version === version) throw new Error("No update window");
  if (!(await stage(permission.deadline).catch(() => false))) {
    await caches.delete(target.cacheName);
    throw new Error("Unverified update");
  }
}

function ours(key) {
  return key.startsWith(prefix) && /^[\w+/]{43}=$/.test(key.slice(prefix.length));
}

async function activeManifest(cacheName) {
  return verified(
    { hash: cacheName.slice(prefix.length), type: "application/json" },
    await caches.match(record, { cacheName }),
  );
}

// Activation cannot put the previous worker back. Only a previously active
// set has this static manifest; a waiting cache is never a fallback.
async function previous() {
  if (await activeManifest(target.cacheName)) return target;
  for (const key of await caches.keys()) {
    if (!ours(key) || key === target.cacheName) continue;
    const response = await activeManifest(key);
    if (!response) continue;
    const manifest = await response.json();
    // A model build can recover a different model revision only with
    // its matching old editor. Manual builds still reject every model.
    if (supportedModel === null ? manifest.model !== null : typeof manifest.model !== "string")
      continue;
    const prior = release({ ...manifest, version: key.slice(prefix.length) });
    if (await complete(prior.assets)) return prior;
  }
  return target;
}

let selected;
async function active() {
  selected ??= await previous().catch(() => target);
  return selected;
}

async function commit() {
  const { version, ...manifest } = build;
  try {
    const cache = await caches.open(target.cacheName);
    await cache.put(
      record,
      new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/json" } }),
    );
    if (!(await activeManifest(target.cacheName))) return false;
  } catch {
    return false;
  }
  selected = target;
  for (const key of await caches.keys()) {
    if (ours(key) && key !== prefix + version) await caches.delete(key);
  }
  return true;
}

async function activate() {
  await self.clients.claim();
  if ((await complete()) && (await commit())) return;
  if ((await active()) !== target) await caches.delete(target.cacheName);
}

async function checkForUpdate(deadline) {
  const registration = self.registration;
  const remaining = deadline - Date.now();
  if (registration.waiting || !(remaining > 0 && remaining <= preparationMs)) return;
  if (!registration.installing) {
    // Firefox can queue update() behind an automatic check that's already
    // installing. Authorize that worker rather than waiting on our own job.
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        timer = undefined;
        registration.removeEventListener("updatefound", done);
        resolve();
      };
      let timer = setTimeout(done, remaining);
      registration.addEventListener("updatefound", done);
      registration.update().then(() => {
        if (timer === undefined) return;
        if (registration.installing) return done();
        // WebKit can resolve update() just before publishing the installer.
        // Keep listening briefly without another check or a longer deadline.
        clearTimeout(timer);
        timer = setTimeout(done, Math.min(250, deadline - Date.now()));
      }, done);
    });
  }
  const candidate = registration.installing;
  if (candidate && Date.now() < deadline) {
    candidate.postMessage({ action: "stage", deadline, version: build.version });
    // WebKit can expose registration.installing while its state is still
    // "parsed". Keep selection gated until installation succeeds or fails.
    while (["parsed", "installing"].includes(candidate.state)) {
      await new Promise((resolve) =>
        candidate.addEventListener("statechange", resolve, { once: true }),
      );
    }
  }
}

async function anotherWindow(id) {
  return (await self.clients.matchAll()).some((other) => other.id !== id);
}

async function prepare(client, { deadline, update }, matches, current) {
  const ready = await complete(current.assets);
  if (ready && !matches) return false;
  if (await anotherWindow(client.id)) return ready;
  // With an evicted editor, the online fallback may already be running the
  // next script. Permit discovery, but never acknowledge it as this build.
  if (update) await checkForUpdate(deadline);
  if (!matches || self.registration.waiting) return ready;
  if (current !== target) {
    // Repair a damaged replacement for a later navigation, not this session.
    if (!(await complete())) await stage(deadline).catch(() => false);
    return ready;
  }
  if (ready && (await activeManifest(target.cacheName))) return true;
  if (!ready && !(await stage(deadline))) return false;
  return commit();
}

let preparing;
self.addEventListener("install", (event) => event.waitUntil(install()));
self.addEventListener("activate", (event) => event.waitUntil(activate()));
self.addEventListener("message", (event) => {
  if (event.data?.action === "stage" && event.source?.scriptURL === self.location.href) {
    authorize?.(event.data);
    return;
  }
  const [port] = event.ports;
  if (!port || ![scope, documentUrl].includes(event.source?.url)) return;
  if (!["prepare", "check"].includes(event.data?.action)) return;
  event.waitUntil(
    respond(event)
      .catch(() => false)
      .then((ready) => port.postMessage(ready)),
  );
});

async function respond(event) {
  const current = await active();
  const data = event.data;
  const matches =
    data?.profile?.id === current.profile.id &&
    data.profile.revision === current.profile.revision &&
    data.model === current.model &&
    current.assets.some((file) => file.type === "text/javascript" && file.url === data.script);
  if (data?.action === "prepare") {
    preparing ??= prepare(event.source, data, matches, current).finally(() => {
      preparing = undefined;
    });
    return (await preparing) && matches && (current.model === null || current.cacheName);
  }
  return matches && complete(current.assets);
}

async function serve(event, url) {
  const document = url === documentUrl;
  const id = document ? event.replacesClientId : event.clientId;
  let current = await active();
  if (document && current !== target && !(await anotherWindow(id)) && (await complete())) {
    if (await commit()) current = target;
  }
  const { assets, editor } = current;
  const file = assets.find((entry) => entry.url === url);
  if (!file) return Response.error();
  try {
    // Don't serve a blank shell without JS or CSS. Missing install icons
    // invalidate readiness but must not prevent editing with the files left.
    if (!document || (await complete(editor))) {
      const hit = await read(file);
      if (hit) return hit;
    }
  } catch {
    // Storage may have been disabled or evicted since the previous visit.
  }
  if (document && !id && event.resultingClientId && (await anotherWindow(id))) {
    // Firefox and WebKit don't identify the outgoing window during reload.
    // Start a local document so the old one can leave, then require the new
    // window to be the only client. No redirect or second navigation.
    const stream = new ReadableStream({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode("<!-- PicProper -->"));
        let response = unavailable();
        for (const delay of [20, 80, 200, 500]) {
          await new Promise((resolve) => setTimeout(resolve, delay));
          const windows = await self.clients.matchAll();
          if (!windows.some((client) => client.id === event.resultingClientId)) continue;
          if (windows.length === 1)
            response = await recover(file, document, editor, event.resultingClientId);
          break;
        }
        controller.enqueue(new Uint8Array(await response.arrayBuffer()));
        controller.close();
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  return recover(file, document, editor, id);
}

async function recover(file, document, editor, id) {
  try {
    if (await anotherWindow(id)) throw new Error("Another editor is open");
    const controller = new AbortController();
    if (document) {
      // A previous release is cache-only. If its editor was also lost, a
      // sole window can start over from the controlling worker's own build.
      const html = target.assets.find((entry) => entry.url === documentUrl);
      const response = await download(html, controller);
      selected = target;
      return response;
    }
    // A stalled subresource can hold up page load before preparation starts.
    // Consume the body under the same deadline as the headers.
    const timeout = setTimeout(() => controller.abort(), editor.includes(file) ? 3000 : 1000);
    try {
      const response = await download(file, controller);
      return (await verified(file, response)) ?? Response.error();
    } finally {
      controller.abort();
      clearTimeout(timeout);
    }
  } catch {
    return document ? unavailable() : Response.error();
  }
}

function unavailable() {
  return new Response(
    '<!doctype html><html lang="en"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><title>PicProper</title><h1>PicProper isn’t available offline</h1><p>Save your work and close other PicProper tabs. Reconnect and reload to restore the app. No photos are saved here.</p>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

self.addEventListener("fetch", (event) => {
  const { method, url, headers } = event.request;
  if (method !== "GET" || headers.has("range")) return;
  if (url === scope || (selected ?? target).assets.some((entry) => entry.url === url)) {
    event.respondWith(serve(event, url === scope ? documentUrl : url));
  }
});
