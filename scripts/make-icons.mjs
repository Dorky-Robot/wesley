import { readFileSync, writeFileSync } from "node:fs";
import { launch } from "./browser.mjs";

// The app icons are drawn once from public/icon.svg and committed.
const svg = readFileSync("public/icon.svg", "utf8");
const browser = await launch();
try {
  for (const size of [180, 192, 512]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<body style="margin:0">${svg.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body>`);
    writeFileSync(`public/icon-${size}.png`, await page.screenshot({ type: "png" }));
    await page.close();
  }
} finally {
  await browser.close();
}
console.log("wrote public/icon-180.png, icon-192.png, icon-512.png");
