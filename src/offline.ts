// Only startup may register or prepare files. Opening Privacy is a read-only recheck.
export async function offlineReady(action: "prepare" | "check"): Promise<boolean> {
  if (typeof MessageChannel === "undefined") return false;
  const deadline = Date.now() + 3000;
  const { port1, port2 } = new MessageChannel();
  let timer: number | undefined;
  try {
    const workers = navigator.serviceWorker;
    if (!workers || !window.caches) return false;
    const scope = new URL("./", location.href).href;
    const script = new URL("sw.js", scope).href;
    async function ask() {
      let registration = await workers.getRegistration(scope);
      if (registration?.scope !== scope) {
        if (action !== "prepare" || Date.now() >= deadline) return false;
        registration = await workers.register(script, { scope });
      }
      if (!registration.active && action === "prepare") registration = await workers.ready;
      const worker = registration.active;
      if (registration.scope !== scope || worker?.scriptURL !== script) return false;
      // A queued statechange need not be the one that finishes activation.
      while (worker.state === "activating") {
        await new Promise<void>((resolve) =>
          worker.addEventListener("statechange", () => resolve(), { once: true }),
        );
      }
      if (worker.state !== "activated" || Date.now() >= deadline) return false;
      return new Promise<boolean>((resolve) => {
        port1.onmessage = ({ data }) => resolve(data === true);
        worker.postMessage({ action, deadline, script: import.meta.url }, [port2]);
      });
    }
    const timeout = new Promise<false>((resolve) => {
      timer = window.setTimeout(() => resolve(false), 3500);
    });
    return await Promise.race([ask(), timeout]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
  }
}
