import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { type BrowserContext, expect } from "@playwright/test";
import { observePrivacy } from "./observePrivacy";
import { current } from "./staticFiles";

export function connectionAttempts(context: BrowserContext) {
  const attempts: string[] = [];
  context.on("console", (message) => {
    if (message.text() === "Connection attempt") attempts.push(message.text());
  });
  return attempts;
}

export async function checkHostedFile(url: string, dir: string, path: string, type: string) {
  const response = await fetch(url + path, { redirect: "error", credentials: "omit" });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")?.split(";")[0], `MIME: ${path}`).toBe(
    type.split(";")[0],
  );
  expect(response.headers.get("cache-control"), `cache: ${path}`).toBe("max-age=600");
  expect(response.headers.has("content-security-policy")).toBe(false);
  expect(response.headers.has("service-worker-allowed")).toBe(false);
  expect(response.headers.has("set-cookie")).toBe(false);
  const bytes = readFileSync(`${dir}/${path || "index.html"}`);
  expect(bytes.equals(new Uint8Array(await response.arrayBuffer())), `bytes: ${path}`).toBe(true);
}

// A real, stoppable host. Serve only the build files, uncached unless testing HTTP caching.
export async function serveBuild(base: string, observeIn?: BrowserContext) {
  let release = current;
  // Firefox and WebKit do not expose every service worker request. Watch
  // both its captured fetch and its blocked runtime APIs in privacy tests.
  const observe = observeIn ? `(${observePrivacy})("");` : "";
  await observeIn?.addInitScript(() => {
    if (location.protocol === "about:") return;
    const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
    navigator.serviceWorker.register = (...args) => {
      if (window.workerAudit?.ready) console.error("Connection attempt");
      return register(...args);
    };
    const signals = new BroadcastChannel("worker-privacy");
    signals.onmessage = ({ data }) => {
      // A waiting worker's startup signals can arrive after selection opens.
      if (data.at >= window.workerAudit?.readyAt) console.error(data.category);
    };
  });
  // Only fixture categories are safe to include in assertion failures.
  const traffic: string[] = [];
  const control = {
    cacheControl: "no-store",
    contentTypes: new Map<string, string>(),
    credentials: false,
    withdrawn: false,
    corrupt: "",
    corruptions: 0,
    unavailable: "",
    failures: 0,
    stall: "",
    stallStatus: 0,
    stalled: 0,
    pending: 0,
    worker: "",
    get requests() {
      return traffic.length;
    },
    scriptChecks: 0,
    traffic,
  };
  function publish(build: typeof current) {
    release = build;
    const worker = readFileSync(`${build.dir}/sw.js`, "utf8");
    control.worker = observe ? `${observe}\n${worker}\n${observe}` : worker;
  }
  publish(current);
  const server = createServer((request, response) => {
    if (request.headers.authorization || request.headers.cookie) control.credentials = true;
    if (control.withdrawn) {
      traffic.push("withdrawn");
      response.writeHead(410, { "Cache-Control": "no-store", "Content-Type": "text/plain" }).end();
      return;
    }
    const url = request.url ?? "";
    const path = url === base ? "index.html" : url.slice(base.length);
    const expected = path === "sw.js" ? "text/javascript" : release.staticFiles.get(path);
    if (request.method !== "GET" || !url.startsWith(base) || !expected) {
      traffic.push(url === `${base}privacy-control` ? "privacy control" : "unexpected");
      response.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
      return;
    }
    const type = control.contentTypes.get(path) ?? expected;
    if (path === "sw.js" && request.headers["service-worker"] === "script") {
      control.scriptChecks++;
      traffic.push("worker check");
    } else traffic.push(path === "sw.js" ? "worker resource" : "build asset");
    if (control.unavailable === path) {
      control.failures++;
      response.writeHead(503).end();
      return;
    }
    if (control.stall === path) {
      control.stalled++;
      control.pending++;
      response.on("close", () => control.pending--);
      // A deadline must cover the whole body, not just receipt of headers.
      if (control.stallStatus) {
        response.writeHead(control.stallStatus, { "Content-Type": type });
        response.flushHeaders();
      }
      return;
    }
    const file = path === "sw.js" ? control.worker : readFileSync(`${release.dir}/${path}`);
    response.writeHead(200, { "Content-Type": type, "Cache-Control": control.cacheControl });
    if (control.corrupt === path) control.corruptions++;
    response.end(control.corrupt === path ? "not a build asset" : file);
  });
  let port = 0;
  async function start() {
    server.listen(port, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing loopback port");
    port = address.port;
  }
  async function stop() {
    if (!server.listening) return;
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
  await start();
  return { url: `http://127.0.0.1:${port}${base}`, start, stop, publish, control };
}
