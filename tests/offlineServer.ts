import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { staticFiles } from "./staticFiles";

// A real, stoppable host. Serve only the build files, with HTTP caching disabled.
export async function serveBuild(base: string) {
  const files = new Map(staticFiles);
  files.set("sw.js", "text/javascript");
  const control = {
    corrupt: "",
    unavailable: "",
    failures: 0,
    stall: "",
    stallStatus: 0,
    stalled: 0,
    pending: 0,
    worker: readFileSync("dist/sw.js", "utf8"),
    requests: 0,
    scriptChecks: 0,
  };
  const server = createServer((request, response) => {
    control.requests++;
    const url = request.url ?? "";
    const path = url === base ? "index.html" : url.slice(base.length);
    const type = files.get(path);
    if (request.method !== "GET" || !url.startsWith(base) || !type) {
      response.writeHead(404).end();
      return;
    }
    if (path === "sw.js" && request.headers["service-worker"] === "script") control.scriptChecks++;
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
    const file = path === "sw.js" ? control.worker : readFileSync(`dist/${path}`);
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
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
  return { url: `http://127.0.0.1:${port}${base}`, start, stop, control };
}
