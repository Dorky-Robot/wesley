import { defineConfig } from "vite";

const api = `http://127.0.0.1:${process.env.WESLEY_PORT ?? 3440}`;

export default defineConfig({
  root: "client",
  publicDir: "../public",
  // two pages: the game that is live, and Rustwater, which is being built beside it
  build: { outDir: "../dist/web", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 1500, rollupOptions: { input: { main: "client/index.html", rustwater: "client/rustwater/index.html", yard: "client/rustwater/yard/index.html", drawn: "client/rustwater/drawn/index.html", reach: "client/rustwater/reach/index.html", tiles: "client/rustwater/tiles/index.html" } } },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WESLEY_DEV_PORT ?? 3441),
    proxy: { "/api": api, "/ws": { target: api, ws: true } },
  },
  test: { root: ".", include: ["tests/**/*.test.ts"] },
} as never);
