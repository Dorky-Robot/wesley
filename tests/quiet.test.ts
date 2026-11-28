import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// A headless browser still plays through the machine's speakers. Only
// scripts/browser.mjs may launch one, because it is the one that mutes.

it("no script opens a browser except through the muting launcher", () => {
  const offenders: string[] = [];
  for (const dir of ["scripts", "tests", "server", "client", "shared"]) {
    const walk = (d: string) => {
      for (const name of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, name.name);
        if (name.isDirectory()) walk(p);
        else if (/\.(mjs|ts|js)$/.test(name.name) && p !== join("scripts", "browser.mjs") && p !== join("tests", "quiet.test.ts")) {
          const src = readFileSync(p, "utf8");
          if (/from ["']playwright|require\(["']playwright|\.launch\(\{|(chromium|webkit|firefox)\.launch/.test(src)) offenders.push(p);
        }
      }
    };
    walk(dir);
  }
  expect(offenders).toEqual([]);
  expect(readFileSync("scripts/browser.mjs", "utf8")).toContain("--mute-audio");
});
