import { build } from "esbuild";

// One file each for the server and the admin tool, so a release is a folder
// you can copy: no node_modules on the box that runs it.
for (const [entry, out] of [["server/main.ts", "dist/server.mjs"], ["server/admin.ts", "dist/admin.mjs"]]) {
  await build({
    entryPoints: [entry], outfile: out, bundle: true, platform: "node", format: "esm", target: "node22",
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    logLevel: "warning",
  });
}
console.log("built dist/server.mjs and dist/admin.mjs");
