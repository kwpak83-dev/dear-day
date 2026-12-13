import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { chromium } from "playwright-core";

const browserPath = process.env.TEST_CHROMIUM_PATH;
const esbuildPath = process.env.TEST_ESBUILD_DIR;
test("event dates fit both languages without overflow and respond to fonts and width", {
  skip: !browserPath || !esbuildPath, timeout: 30000,
}, async () => {
  const esbuild = createRequire(import.meta.url)(esbuildPath);
  const { outputFiles } = await esbuild.build({
    bundle: true, write: false, loader: { ".js": "jsx" }, jsx: "automatic",
    stdin: {
      resolveDir: process.cwd(), loader: "jsx",
      contents: `
        import {createRoot} from "react-dom/client";
        import EventDateSummary from "./components/invitation/event-date-summary";
        import {invitationEventDate} from "./lib/invitation-event-date.mjs";
        const root = createRoot(document.querySelector("#box"));
        window.render = (date = "2027-12-25", time = "23:30") =>
          root.render(<EventDateSummary className="classic-date-summary" date={invitationEventDate(date, time)} />);
      `,
    },
  });
  const css = await readFile("app/globals.css", "utf8");
  const browser = await chromium.launch({ executablePath: browserPath });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const name = new URL(route.request().url()).pathname;
      if (name === "/") return route.fulfill({ contentType: "text/html", body:
        '<meta charset="utf-8"><link rel="stylesheet" href="/app.css"><div class="classic-001"><div id="box"></div></div>' });
      if (name === "/app.css") return route.fulfill({ contentType: "text/css", body: css });
      if (name === "/font.woff2") {
        await new Promise(resolve => setTimeout(resolve, 500));
        return route.fulfill({ path: "public/fonts/thenautigal/e28e905625c01bbd.woff2" });
      }
      return route.abort();
    });
    await page.goto("http://fixture.local/");
    await page.addStyleTag({ content: `
      @font-face { font-family: FitTest; src: url(/font.woff2); font-display: swap }
      #box { width: 238px; font-family: FitTest, monospace; }
      .classic-001 .classic-date-summary { font-size: 16px; letter-spacing: 0 }
    ` });
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate(() => window.render("2027-09-29", "11:30"));
    const summary = page.locator("[data-event-date-summary]");
    const check = async (predicate) => page.waitForFunction(predicate);
    await check(() => document.fonts.status === "loading");
    const before = Number(await summary.evaluate(el => el.style.getPropertyValue("--dd-event-date-scale")));
    assert.ok(before > 0 && before <= 1);
    await page.evaluate(() => document.fonts.ready);
    await check(() => document.querySelector("[data-event-date-summary]")?.hasAttribute("data-date-single-line"));
    const liveLines = summary.locator(":scope > .dd-event-date-line");
    assert.match(await liveLines.nth(1).innerText(), /Wednesday, September 29, 2027 \| 11:30 AM/);
    const sizes = await liveLines.locator(".dd-event-date-text").evaluateAll(nodes =>
      nodes.map(node => parseFloat(getComputedStyle(node).fontSize)));
    assert.ok(Math.abs(sizes[1] / sizes[0] - 0.875) < 0.001);
    assert.ok(sizes[0] >= 12 && sizes[1] >= 11);
    const overflow = () => liveLines.evaluateAll(nodes => nodes.some(node => node.scrollWidth > node.clientWidth));
    assert.equal(await overflow(), false);
    await page.locator("#box").evaluate(el => { el.style.width = "110px"; });
    await check(() => !document.querySelector("[data-event-date-summary]").hasAttribute("data-date-single-line"));
    assert.equal(await overflow(), false);
    await page.locator("#box").evaluate(el => { el.style.width = "340px"; el.style.fontFamily = "Arial"; });
    await page.evaluate(() => window.render("2026-12-12", ""));
    await check(() => document.querySelector("[data-event-date-summary]").style.getPropertyValue("--dd-event-date-scale") === "1");
    assert.doesNotMatch(await liveLines.allInnerTexts().then(lines => lines.join(" ")), /\|/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
