import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { chromium } from "playwright-core";
import { EVENT_KIND_OPTIONS } from "../lib/event-config.js";

test("message decoration preference affects only the message layer in full and inline renders", {
  skip: !process.env.TEST_CHROMIUM_PATH || !process.env.TEST_ESBUILD_DIR,
  timeout: 60000,
}, async () => {
  const esbuild = createRequire(import.meta.url)(process.env.TEST_ESBUILD_DIR);
  const { outputFiles } = await esbuild.build({
    bundle: true, write: false, loader: { ".js": "jsx" }, jsx: "automatic",
    stdin: {
      resolveDir: process.cwd(), loader: "jsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { flushSync } from "react-dom";
        import InvitationRenderer, { TEMPLATE_IDS } from "./components/invitation/invitation-renderer";
        import InvitationMessagePreview from "./components/invitation/invitation-message-preview";
        const root = createRoot(document.querySelector("#box"));
        const decorations = ["section", "hero", "background"].map((slot, index) => ({
          slot, assetId: "10000000-0000-4000-8000-00000000000" + (index + 1),
          visible: true, xPercent: 0, yPercent: 0, widthPercent: 50, rotationDeg: 0, opacity: 0.5, zIndex: 0,
        }));
        const templateAssets = Object.fromEntries(decorations.map(({ assetId }) => [assetId, "/decoration.png"]));
        window.render = ({ eventKind, family, enabled, inline, withDecoration = true }) => {
          const Component = inline ? InvitationMessagePreview : InvitationRenderer;
          flushSync(() => root.render(<Component inline={inline} eventKind={eventKind} templateId={TEMPLATE_IDS[family]}
            invitation={JSON.parse(JSON.stringify({ eventKind, message: "테스트 초대글", messageDecorationEnabled: enabled }))}
            templateConfig={{ decorations: withDecoration ? decorations : decorations.slice(1) }} templateAssets={templateAssets} />));
          const message = document.querySelector("." + family + "-message");
          return {
            message: message.querySelector("blockquote").textContent,
            visible: getComputedStyle(message).display !== "none",
            decoration: Boolean(message.querySelector(".dd-template-decoration-layer-section")),
            otherLayers: [...document.querySelectorAll(".dd-template-decoration-layer:not(.dd-template-decoration-layer-section)")].map(node => node.className),
          };
        };
      `,
    },
  });
  const css = await readFile("app/globals.css", "utf8");
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await page.route("**/*", route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/") return route.fulfill({
        contentType: "text/html",
        body: '<meta charset="utf-8"><link rel="stylesheet" href="/app.css"><div id="box"></div>',
      });
      if (pathname === "/app.css") return route.fulfill({ contentType: "text/css", body: css });
      return route.abort();
    });
    await page.goto("http://localhost");
    await page.addScriptTag({ content: outputFiles[0].text });
    for (const [eventKind] of EVENT_KIND_OPTIONS) {
      for (const family of ["classic", "modern", "romantic"]) {
        for (const inline of [false, true]) {
          const props = { eventKind, family, inline };
          const defaults = await page.evaluate(props => window.render(props), props);
          assert.equal(defaults.message, "테스트 초대글");
          assert.equal(defaults.visible, true);
          assert.equal(defaults.decoration, true);
          assert.ok(defaults.otherLayers.length > 0);
          for (const variant of [{ enabled: false }, { enabled: false, withDecoration: false }, { enabled: true }]) {
            const result = await page.evaluate(props => window.render(props), { ...props, ...variant });
            assert.deepEqual(result, { ...defaults, decoration: variant.enabled });
          }
        }
      }
    }
  } finally {
    await browser.close();
  }
});
