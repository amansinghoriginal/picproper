declare global {
  interface Window {
    workerAudit: { ready: boolean; replies: number; stopped: boolean; revoked: boolean };
  }
}

// Run before the production page and prepend the same listeners to the worker.
// Playwright's document init scripts don't run in workers, and attaching after
// the worker event can miss attempts during initialization.
export function observePrivacy(workerSetup: string) {
  if (location.protocol === "about:") return;
  function observe() {
    const report = console.error.bind(console);
    self.addEventListener("securitypolicyviolation", () => report("Blocked by CSP"));
    // Report synchronously: navigation or termination can drop later CSP events.
    function watch(owner: object, key: string, category = "Connection attempt") {
      const method = Reflect.get(owner, key);
      if (typeof method !== "function") return;
      Reflect.set(
        owner,
        key,
        new Proxy(method, {
          apply(target, receiver, args) {
            report(category);
            return Reflect.apply(target, receiver, args);
          },
          construct(target, args, newTarget) {
            report(category);
            return Reflect.construct(target, args, newTarget);
          },
        }),
      );
    }
    for (const key of ["fetch", "WebSocket", "EventSource", "WebTransport", "importScripts"]) {
      watch(self, key);
    }
    watch(XMLHttpRequest.prototype, "open");
    watch(navigator, "sendBeacon");
    if (typeof Storage !== "undefined") watch(Storage.prototype, "setItem", "Storage operation");
    watch(IDBFactory.prototype, "open", "Storage operation");
    watch(CacheStorage.prototype, "open", "Storage operation");
    watch(StorageManager.prototype, "getDirectory", "Storage operation");
  }
  observe();

  const state = { ready: false, replies: 0, stopped: false, revoked: false };
  window.workerAudit = state;
  let scriptUrl: string | undefined;
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = (asset) => {
    if (!(asset instanceof Blob && asset.type === "text/javascript")) return createObjectURL(asset);
    const script = new Blob([`(${observe})();\n`, workerSetup, "\n", asset], { type: asset.type });
    scriptUrl = createObjectURL(script);
    return scriptUrl;
  };
  URL.revokeObjectURL = (url) => {
    if (url === scriptUrl) state.revoked = true;
    revokeObjectURL(url);
  };
  window.Worker = new Proxy(Worker, {
    construct(target, args) {
      if (args[0] !== scriptUrl) console.error("Unexpected worker");
      const worker = Reflect.construct(target, args) as Worker;
      worker.addEventListener("message", ({ data }) => {
        if (data === "ready") state.ready = true;
        if (data instanceof Uint8Array) state.replies++;
      });
      const terminate = worker.terminate.bind(worker);
      worker.terminate = () => {
        state.stopped = true;
        terminate();
      };
      return worker;
    },
  });
}
