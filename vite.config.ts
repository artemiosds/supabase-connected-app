// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const revision = process.env["CF_PAGES_COMMIT_SHA"] ?? "";

export default defineConfig({
  vite: {
    define: {
      __PRIMUS_REVISION__: JSON.stringify(/^[a-f0-9]{40}$/i.test(revision) ? revision : ""),
    },
  },
  // Pages needs the full SSR worker bundle, not only the Vite client assets.
  ...(process.env["CF_PAGES"] === "1"
    ? {
        nitro: {
          preset: "cloudflare-pages",
          output: { dir: "dist", publicDir: "dist", serverDir: "dist/_worker.js" },
        },
      }
    : process.env["VERCEL"]
      ? { nitro: { preset: "vercel" } }
      : {}),
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
