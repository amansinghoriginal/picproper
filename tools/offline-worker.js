// Vite prepends the version and the exact static files for this build.
const scope = self.registration.scope;
const prefix = `picproper:${new URL(scope).pathname}:`;
const name = prefix + build.version;
const assets = build.assets.map((file) => ({ ...file, url: new URL(file.path, scope).href }));
const documentFile = assets.find((file) => file.path === "index.html");
const editor = assets.filter((file) => file.type === "text/javascript" || file.type === "text/css");

// The document's CSP does not apply here. Keep one narrow path to the network,
// never forwarding a client Request, headers, credentials or a supplied URL.
const download = ((get) => async (file, controller) => {
  if (!assets.includes(file)) throw new Error("Not a build asset");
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
  const response = await caches.match(file.url, { cacheName: name });
  return verified(file, response);
}

async function complete(files = assets) {
  return (await Promise.all(files.map(read))).every(Boolean);
}

async function stage(deadline) {
  // A delayed registration or message must not start work after the page's startup gate.
  const remaining = deadline - Date.now();
  if (!(remaining > 0 && remaining <= 3000)) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), remaining);
  const downloads = assets.map(async (file) => {
    const response = await verified(file, await download(file, controller));
    if (!response) throw new Error("Incomplete build");
    return { file, response };
  });
  try {
    const files = await Promise.all(downloads);
    const cache = await caches.open(name);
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
async function install() {
  const grant = new Promise((resolve) => {
    authorize = resolve;
    setTimeout(() => resolve(), 3500);
  });
  const { version, ...manifest } = build;
  if (
    manifest.model !== null ||
    (await hash(new TextEncoder().encode(JSON.stringify(manifest)))) !== version
  )
    throw new Error("Incompatible build");
  if (!self.registration.active || (await complete())) return;
  const permission = await grant;
  if (!permission || permission.version === version) throw new Error("No update window");
  if (!(await stage(permission.deadline).catch(() => false))) {
    await caches.delete(name);
    throw new Error("Unverified update");
  }
}

async function activate() {
  await self.clients.claim();
  // Normal activation waits for every previous controlled tab to leave.
  if (!(await complete())) return;
  for (const key of await caches.keys()) {
    if (key !== name && key.startsWith(prefix) && /^[\w+/]{43}=$/.test(key.slice(prefix.length)))
      await caches.delete(key);
  }
}

async function checkForUpdate(deadline) {
  const registration = self.registration;
  const remaining = deadline - Date.now();
  if (registration.waiting || !(remaining > 0 && remaining <= 3000)) return;
  if (!registration.installing) {
    // Firefox can queue update() behind an automatic check that's already
    // installing. Authorize that worker rather than waiting on our own job.
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        registration.removeEventListener("updatefound", done);
        resolve();
      };
      const timer = setTimeout(done, remaining);
      registration.addEventListener("updatefound", done);
      registration.update().then(done, done);
    });
  }
  const candidate = registration.installing;
  if (candidate && Date.now() < deadline) {
    candidate.postMessage({ action: "stage", deadline, version: build.version });
    while (candidate.state === "installing") {
      await new Promise((resolve) =>
        candidate.addEventListener("statechange", resolve, { once: true }),
      );
    }
  }
}

async function prepare(client, { deadline, update }, matches) {
  const ready = await complete();
  if (ready && !matches) return false;
  if ((await self.clients.matchAll()).some((other) => other.id !== client.id)) return ready;
  // With an evicted editor, the online fallback may already be running the
  // next script. Permit discovery, but never acknowledge it as this build.
  if (update) await checkForUpdate(deadline);
  return matches && (ready || (!self.registration.waiting && (await stage(deadline))));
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
  if (!port || ![scope, documentFile.url].includes(event.source?.url)) return;
  const data = event.data;
  const matches =
    data?.profile?.id === build.profile.id &&
    data.profile.revision === build.profile.revision &&
    data.model === build.model &&
    assets.some((file) => file.type === "text/javascript" && file.url === data.script);
  if (data?.action === "prepare") {
    preparing ??= prepare(event.source, data, matches).finally(() => {
      preparing = undefined;
    });
  }
  const result = data?.action === "prepare" ? preparing : complete();
  event.waitUntil(result.catch(() => false).then((ready) => port.postMessage(matches && ready)));
});

async function serve(file) {
  const document = file === documentFile;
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
  try {
    const controller = new AbortController();
    if (document) return await download(file, controller);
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
    if (!document) return Response.error();
    return new Response(
      '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>PicProper</title><h1>PicProper isn’t available offline</h1><p>Reconnect and reload to restore the app. No photos are saved here.</p>',
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
}

self.addEventListener("fetch", (event) => {
  const { method, url, headers } = event.request;
  if (method !== "GET" || headers.has("range")) return;
  const file = url === scope ? documentFile : assets.find((entry) => entry.url === url);
  if (file) event.respondWith(serve(file));
});
