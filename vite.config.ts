import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";

const publicPwaFiles = [
  "/",
  "/index.html",
  "/offline.html",
  "/manifest.webmanifest",
  "/icons/emergency-sos-192.png",
  "/icons/emergency-sos-512.png",
  "/icons/emergency-sos.svg",
];

function offlinePwaPlugin(): Plugin {
  return {
    name: "emergency-sos-offline-pwa",
    apply: "build",
    generateBundle(_options, bundle) {
      const precacheUrls = new Set(publicPwaFiles);
      const digest = createHash("sha256");

      for (const output of Object.values(bundle)) {
        if (output.fileName.endsWith(".map")) continue;
        precacheUrls.add(`/${output.fileName}`);
        digest.update(output.fileName);
        digest.update(output.type === "chunk" ? output.code : output.source);
      }

      const workerPath = fileURLToPath(new URL("./pwa/service-worker.js", import.meta.url));
      const workerSource = readFileSync(workerPath, "utf8");
      digest.update(workerSource);
      for (const publicPath of publicPwaFiles.slice(2)) {
        const filePath = fileURLToPath(new URL(`./public${publicPath}`, import.meta.url));
        digest.update(readFileSync(filePath));
      }

      const cacheName = `emergency-sos-shell-${digest.digest("hex").slice(0, 12)}`;
      const source = workerSource
        .replace('"__CACHE_NAME__"', JSON.stringify(cacheName))
        .replace('"__PRECACHE_URLS__"', JSON.stringify([...precacheUrls]));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), offlinePwaPlugin()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
});
