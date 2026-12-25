import { usPassportPrint } from "./profiles/usPassportPrint";

async function activeWorker(prepare: boolean, signal: AbortSignal) {
  const workers = navigator.serviceWorker;
  if (!workers || !window.caches) return;
  const scope = new URL("./", location.href).href;
  const script = new URL("sw.js", scope).href;
  let registration = await workers.getRegistration(scope);
  if (registration?.scope !== scope) {
    if (!prepare || signal.aborted) return;
    registration = await workers.register(script, { scope });
  }
  if (registration.scope !== scope || signal.aborted) return;

  // A registration can have an active worker before it controls this page.
  if (prepare && workers.controller?.scriptURL !== script) {
    await new Promise<void>((resolve) =>
      workers.addEventListener("controllerchange", () => resolve(), { once: true, signal }),
    );
  }
  const worker = workers.controller;
  if (worker?.scriptURL !== script) return;
  // Firefox can expose the controller while its state still says "installing".
  while (!signal.aborted && worker.state !== "activated" && worker.state !== "redundant") {
    await new Promise<void>((resolve) =>
      worker.addEventListener("statechange", () => resolve(), { once: true, signal }),
    );
  }
  if (worker.state === "activated" && worker === workers.controller) return worker;
}

// Only startup may register or prepare files. Opening Privacy is a read-only recheck.
export async function offlineReady(action: "prepare" | "check"): Promise<boolean> {
  return (await offlineCache(action, null)) === true;
}

export async function offlineCache(action: "prepare" | "check", model: string | null) {
  if (typeof MessageChannel === "undefined") return false;
  const { port1, port2 } = new MessageChannel();
  const controller = new AbortController();
  const timeout = new Promise<false>((resolve) =>
    controller.signal.addEventListener("abort", () => resolve(false), { once: true }),
  );
  let timer = window.setTimeout(() => controller.abort(), 3500);
  try {
    const update = action === "prepare" && !!navigator.serviceWorker?.controller;
    const worker = await Promise.race([
      activeWorker(action === "prepare", controller.signal),
      timeout,
    ]);
    if (!worker) return false;
    // Give the worker its own download budget only after registration and
    // activation have finished. A late registration cannot start a transfer.
    clearTimeout(timer);
    timer = window.setTimeout(() => controller.abort(), 3500);
    const reply = new Promise<string | boolean>((resolve) => {
      port1.onmessage = ({ data }) => resolve(typeof data === "string" ? data : data === true);
    });
    const { id, version: revision } = usPassportPrint;
    worker.postMessage(
      {
        action,
        update,
        deadline: Date.now() + 3000,
        script: import.meta.url,
        profile: { id, revision },
        model,
      },
      [port2],
    );
    return await Promise.race([reply, timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    controller.abort();
    port1.close();
    port2.close();
  }
}
