import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "startup-policy",
      apply: "build",
      transformIndexHtml() {
        return [
          {
            tag: "meta",
            injectTo: "head-prepend",
            attrs: {
              "http-equiv": "Content-Security-Policy",
              content:
                "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'",
            },
          },
          {
            tag: "meta",
            injectTo: "head-prepend",
            attrs: { "http-equiv": "x-dns-prefetch-control", content: "off" },
          },
        ];
      },
    },
  ],
  build: {
    // Startup CSP permits local files, not data URLs. Keep that true regardless
    // of whether Vite processes the favicon or its matching UI import first.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    license: { fileName: "THIRD-PARTY-NOTICES.md" },
  },
});
