import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { About, type BuildSource, Help, Privacy } from "../src/ui/Help.tsx";

export function identifySource(): BuildSource {
  function git(...args: string[]) {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  }
  try {
    if (git("rev-parse", "--show-prefix")) return {};
    const commit = git("rev-parse", "--verify", "HEAD");
    if (git("status", "--porcelain")) return { commit, changed: true };
    const tag = git("tag", "--points-at", commit)
      .split("\n")
      .find((name) => /^v\d+\.\d+\.\d+(-[\w.-]+)?$/.test(name));
    return { commit, tag };
  } catch {
    // A source archive may have no Git metadata. Never guess a revision.
    return {};
  }
}

export function writePages(
  dir: string,
  source: BuildSource,
  style: string,
  mark: string,
  alpha = false,
) {
  const notices = (
    <>
      <details>
        <summary>GNU General Public License · version 3</summary>
        <pre>{readFileSync("LICENSE", "utf8")}</pre>
      </details>
      <details>
        <summary>Third-party notices</summary>
        <pre>{readFileSync(join(dir, "THIRD-PARTY-NOTICES.md"), "utf8")}</pre>
        <h2>Rolldown</h2>
        <pre>{readFileSync(join(dir, "ROLLDOWN-NOTICE.txt"), "utf8")}</pre>
      </details>
    </>
  );
  // Vite's notices are available only after bundling. Embed them before the worker
  // hashes index.html so reading them never depends on a successful cache fill.
  const index = join(dir, "index.html");
  const editor = readFileSync(index, "utf8");
  if (!editor.includes("</body>")) throw new Error("Missing editor body");
  const template = renderToStaticMarkup(<template id="notices">{notices}</template>);
  writeFileSync(
    index,
    editor.replace("</body>", () => `${template}</body>`),
  );

  const pages = {
    Help: <Help alpha={alpha} />,
    Privacy: <Privacy alpha={alpha} />,
    About: <About source={source}>{notices}</About>,
  };
  const files: Record<string, string> = {};
  for (const [title, content] of Object.entries(pages)) {
    const page = renderToStaticMarkup(
      <html lang="en">
        <head>
          <meta charSet="utf-8" />
          <meta
            httpEquiv="Content-Security-Policy"
            content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'"
          />
          <meta httpEquiv="x-dns-prefetch-control" content="off" />
          <meta name="referrer" content="no-referrer" />
          {alpha && <meta name="robots" content="noindex" />}
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{`${title} · PicProper`}</title>
          <link rel="stylesheet" href={`./${style}`} />
          <link rel="icon" type="image/svg+xml" href={`./${mark}`} />
        </head>
        <body className="reader">
          <header>
            <div className="brand">PicProper{alpha && <span className="alpha">Alpha</span>}</div>
            <nav>
              {Object.keys(pages).map((name) => (
                <a
                  key={name}
                  href={`./${name.toLowerCase()}.html`}
                  aria-current={title === name ? "page" : undefined}
                >
                  {name}
                </a>
              ))}
            </nav>
          </header>
          <main className="guide">
            <h1>{title}</h1>
            {content}
          </main>
          <footer>
            <a href="./">Open the editor (requires JavaScript)</a>
          </footer>
        </body>
      </html>,
    );
    const path = `${title.toLowerCase()}.html`;
    writeFileSync(join(dir, path), `<!doctype html>${page}`);
    files[path] = "text/html; charset=utf-8";
  }
  return files;
}
