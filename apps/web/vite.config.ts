import { execSync } from "node:child_process";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/*
 * What Settings > Help shows as the version: SELFNOTE_VERSION when the build
 * sets it, else the commit it was built from, else the build date (an image
 * built without its .git still says when it was made).
 */
function buildVersion(): string {
  if (process.env.SELFNOTE_VERSION) return process.env.SELFNOTE_VERSION;
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion()),
  },
  build: {
    // The app, plus the component showcase at /showcase.html.
    rollupOptions: {
      input: {
        main: resolve(__dirname, "index.html"),
        showcase: resolve(__dirname, "showcase.html"),
      },
    },
  },
  server: {
    port: 5173,
    // Mirror the production nginx layout (apps/web/nginx.conf): /api/* → the
    // API with the prefix stripped, /ws → the sync websocket. Lets a dev
    // browser use http://localhost:5173 as the "server" during onboarding.
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4445",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
      // The /ws/<doc> path is preserved, matching nginx.
      "/ws": {
        target: "ws://127.0.0.1:4444",
        ws: true,
      },
    },
  },
});
