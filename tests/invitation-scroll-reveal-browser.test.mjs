import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { chromium } from "playwright-core";

const chrome = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const source = readFileSync(new URL("../components/invitation/template-config-effects.js", import.meta.url), "utf8");
const styles = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8")
  .split("\n").filter((line) => line.includes(".dd-reveal-")).join("\n");
const effect = source
  .replace(/^import .* from "react";$/m, "")
  .replace("export default function", "function")
  .replace(/^  return <span .*$/m, "");

test("invitation sections reveal in editor and published layouts", { skip: !existsSync(chrome) }, async () => {
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    for (const [mode, reducedMotion] of [["fade-up", "no-preference"], ["fade", "no-preference"], ["none", "no-preference"], ["fade-up", "reduce"]]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 700 }, reducedMotion });
      const animated = mode !== "none" && reducedMotion === "no-preference";
      await page.setContent(`<style>${styles}
        .scroller{height:500px;overflow:auto}.spacer{height:850px} section{height:150px}
        .invitation-template{--dd-reveal-duration:.55s}
      </style><div class="scroller">
        <div class="invitation-template ${mode === "none" ? "" : `dd-reveal-initial dd-reveal-${mode}`}">
          <span id="marker"></span><div class="spacer"></div>
          <section id="parents" class="dd-parents-intro"></section>
          <section class="dd-extended-event-info"></section>
          <div class="invitation-template-sections"><div class="public-invitation-sections">
            <section class="dd-growth-timeline"><span class="timeline-clipart"></span></section>
            <footer class="dearday-brand-footer"></footer>
          </div><section class="invitation-gallery"></section></div><div class="spacer"></div>
        </div>
      </div>`);
      const parents = page.locator("#parents");
      const growth = page.locator(".dd-growth-timeline");
      const extended = page.locator(".dd-extended-event-info");
      const gallery = page.locator(".invitation-gallery");
      const read = (target, property) => target.evaluate((element, key) => getComputedStyle(element)[key], property);
      for (const target of [parents, growth, extended, gallery]) {
        assert.equal(await read(target, "opacity"), animated ? "0" : "1");
        assert.equal(await read(target, "transform"), animated && mode === "fade-up" ? "matrix(1, 0, 0, 1, 0, 18)" : "none");
      }
      await page.addScriptTag({ content: `
        const useRef = () => ({ current: document.querySelector("#marker") });
        const useLayoutEffect = (run) => { window.cleanupReveal = run(); };
        ${effect}
        TemplateConfigEffects({ mode: ${JSON.stringify(mode)} });
      ` });
      await page.evaluate(() => {
        const timeline = document.querySelector(".dd-growth-timeline");
        timeline.remove();
        document.querySelector(".invitation-template").insertBefore(timeline, document.querySelector(".invitation-template-sections"));
      });
      await page.evaluate(() => {
        const initial = document.querySelector(".dd-parents-intro");
        const added = initial.cloneNode();
        added.id = "added";
        initial.after(added);
      });
      const added = page.locator("#added");
      for (const target of [parents, added, growth, extended, gallery]) {
        assert.equal(await read(target, "opacity"), animated ? "0" : "1");
      }
      for (const target of [parents, added, growth, extended, gallery]) {
        await target.evaluate((element) => {
          const root = element.closest(".scroller");
          root.scrollTop += element.getBoundingClientRect().top - root.getBoundingClientRect().top - 30;
        });
        if (animated) {
          await target.waitFor({ state: "visible" });
          await page.waitForFunction((selector) => getComputedStyle(document.querySelector(selector)).opacity === "1", await target.evaluate((element) => element.id ? "#" + element.id : "." + element.classList[0]));
          assert.equal(await read(target, "transitionDuration"), "0.55s, 0.55s");
        }
        assert.equal(await read(target, "opacity"), "1");
        assert.equal(await read(target, "transform"), "none");
      }
      assert.equal(await page.locator(".timeline-clipart.dd-reveal-target,.dearday-brand-footer.dd-reveal-target").count(), 0);
      await page.evaluate(() => window.cleanupReveal?.());
      assert.equal(await page.locator(".dd-reveal-target").count(), 0);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
