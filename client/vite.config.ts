import { defineConfig, loadEnv, type Plugin } from "vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import react from "@vitejs/plugin-react";

const appVersion = (JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string }).version;

/// After the build, list every built file inside sw.js so the whole app (lazy chunks too) works offline.
function pwaPrecachePlugin(): Plugin {
  let outDir = "dist";
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const full = join(dir, f);
      return statSync(full).isDirectory() ? walk(full) : [full];
    });
  return {
    name: "pwa-precache",
    apply: "build",
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = walk(outDir)
        .map((f) => "/" + relative(outDir, f).split("\\").join("/"))
        .filter((f) => f !== "/sw.js" && !f.endsWith(".map"))
        .sort();
      // Contents too: files in public/ keep their name when they change, and would otherwise stay cached forever.
      const hash = createHash("sha1");
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest("hex").slice(0, 10);
      const swPath = join(outDir, "sw.js");
      const sw = readFileSync(swPath, "utf8").replace("__SW_VERSION__", version).replace("self.__PRECACHE__ || []", JSON.stringify(files));
      writeFileSync(swPath, sw);
    },
  };
}

// Ports differ from the Monitoring System (5173/4000) so both can run together.
export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  plugins: [react(), pwaPrecachePlugin()],
  server: {
    port: 5174,
    strictPort: true,
    // Only this computer, unless VITE_PUBLIC_URL is set: that is for testing the QR receipt capture from a phone on the same Wi-Fi.
    host: loadEnv(mode, process.cwd(), "VITE_").VITE_PUBLIC_URL ? true : "localhost",
    proxy: {
      "/health": { target: "http://127.0.0.1:4100", changeOrigin: true },
      "/api": { target: "http://127.0.0.1:4100", changeOrigin: true },
    },
  },
}));
