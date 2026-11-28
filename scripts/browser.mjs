import { chromium, webkit } from "playwright";

// The one way any script in this repo opens a browser. A headless browser
// still plays through the machine's speakers, so silence is part of the
// launch (Felix, 11-13: "theres still that 800mhz tone or whatever coming
// from our boxes … can you stop it"). tests/quiet.test.ts fails if a script
// launches a browser any other way.

export async function launch(kind = "chromium") {
  if (kind === "webkit") {
    const browser = await webkit.launch();
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (opts) => {
      const ctx = await newContext(opts);
      await ctx.addInitScript(() => {
        const mute = (el) => {
          el.muted = true;
          el.volume = 0;
        };
        new MutationObserver(() => document.querySelectorAll("audio,video").forEach(mute)).observe(document, { childList: true, subtree: true });
        for (const name of ["AudioContext", "webkitAudioContext"]) {
          const AC = window[name];
          if (!AC) continue;
          window[name] = class extends AC {
            constructor(...a) {
              super(...a);
              const gain = this.createGain();
              gain.gain.value = 0;
              gain.connect(super.destination);
              Object.defineProperty(this, "destination", { get: () => gain });
            }
          };
        }
      });
      return ctx;
    };
    return browser;
  }
  return chromium.launch({
    args: [
      "--mute-audio",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      // Two headless browsers on one box: the box's firewall drops their calls to
      // each other on its LAN address, so let a call run over loopback.
      "--allow-loopback-in-peer-connection",
      "--disable-features=WebRtcHideLocalIpsWithMdns",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--use-angle=metal",
    ],
  });
}
