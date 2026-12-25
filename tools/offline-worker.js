// Vite prepends the version and the exact static files for this build.
const scope = self.registration.scope;
const name = `picproper:${new URL(scope).pathname}:${build.version}`;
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

async function verified(file, response) {
  if (response?.status !== 200) return;
  const bytes = await response.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  if (btoa(String.fromCharCode(...new Uint8Array(digest))) !== file.hash) return;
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

async function prepare(deadline) {
  if (await complete()) return true;
  const cache = await caches.open(name);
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
    await Promise.all(files.map(({ file, response }) => cache.put(file.url, response)));
    return await complete();
  } finally {
    controller.abort();
    clearTimeout(timeout);
    // One failure rejects Promise.all before its siblings have settled.
    await Promise.allSettled(downloads);
  }
}

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("message", (event) => {
  const [port] = event.ports;
  if (!port || ![scope, documentFile.url].includes(event.source?.url)) return;
  if (!assets.some((file) => file.type === "text/javascript" && file.url === event.data?.script))
    return;
  const result = event.data.action === "prepare" ? prepare(event.data.deadline) : complete();
  event.waitUntil(result.catch(() => false).then((ready) => port.postMessage(ready)));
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
