import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { chromium } from "playwright-core";

const browserPath = process.env.TEST_CHROMIUM_PATH;
const esbuildPath = process.env.TEST_ESBUILD_DIR;
test("event dates fit both languages without overflow and respond to fonts and width", {
  skip: !browserPath || !esbuildPath, timeout: 60000,
}, async () => {
  const esbuild = createRequire(import.meta.url)(esbuildPath);
  const { outputFiles } = await esbuild.build({
    bundle: true, write: false, loader: { ".js": "jsx" }, jsx: "automatic",
    stdin: {
      resolveDir: process.cwd(), loader: "jsx",
      contents: `
        import {createRoot} from "react-dom/client";
        import InvitationRenderer from "./components/invitation/invitation-renderer";
        const root = createRoot(document.querySelector("#box"));
        window.render = (date = "2027-12-25", time = "23:30", padding = 0, hidden = false, messageWidth = 200, eventKind = "wedding", fields = {}) =>
          root.render(<InvitationRenderer invitation={{eventKind,date,time,message:"같은 너비를 유지하는 본문",venue:"디어데이",...fields}}
            eventTypeConfig={{fields:{schedule:{state:hidden?"none":"optional"}}}}
            templateConfig={{safeArea:{sections:{date:{enabled:true,left:padding,right:padding},invitation:{enabled:true,messageWidth}}}}} />);
      `,
    },
  });
  const css = await readFile("app/globals.css", "utf8");
  const browser = await chromium.launch({ executablePath: browserPath });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const name = new URL(route.request().url()).pathname;
      if (name === "/") return route.fulfill({ contentType: "text/html", body:
        '<meta charset="utf-8"><link rel="stylesheet" href="/app.css"><div class="public-invitation full-invitation-renderer"><div id="box"></div></div>' });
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
      .classic-001 .classic-date-summary { font: 400 16px/1.6 FitTest, monospace; letter-spacing: .4px }
    ` });
    await page.addScriptTag({ content: outputFiles[0].text });
    await page.evaluate(() => window.render("2027-09-29", "11:30"));
    const summary = page.locator("[data-event-date-summary]");
    const check = async (predicate) => page.waitForFunction(predicate, undefined, { timeout: 5000 });
    await check(() => Number(document.querySelector("[data-event-date-summary]")?.style.getPropertyValue("--dd-event-date-scale")) > 0);
    await page.evaluate(() => document.fonts.ready);
    const liveLines = summary.locator(":scope > .dd-event-date-line");
    assert.match(await liveLines.nth(1).innerText(), /Wednesday, September 29, 2027 \| 11:30 AM/);
    const sizes = await liveLines.locator(".dd-event-date-text").evaluateAll(nodes =>
      nodes.map(node => parseFloat(getComputedStyle(node).fontSize)));
    assert.ok(Math.abs(sizes[1] / sizes[0] - 0.875) < 0.001);
    const metrics = () => liveLines.evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      const text = node.querySelector(".dd-event-date-text");
      const range = document.createRange();
      range.selectNodeContents(text);
      const rects = Array.from(range.getClientRects()).filter(rect => rect.width > 0);
      return {
        width: box.width,
        fits: rects.length > 0 && rects.every(rect => rect.left >= box.left - 0.1 && rect.right <= box.right + 0.1),
        oneLine: Math.max(...rects.map(rect => rect.top)) < Math.min(...rects.map(rect => rect.bottom)),
      };
    }));
    const beforePadding = await metrics();
    const calendar = page.locator(".classic-calendar");
    const initialCalendarWidth = (await calendar.boundingBox()).width;
    for (const padding of [25, 60, 85, 120]) {
      await page.evaluate(padding => window.render("2027-09-29", "11:30", padding), padding);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const actual = await metrics();
      assert.deepEqual(actual, beforePadding);
    }
    assert.ok((await calendar.boundingBox()).width < initialCalendarWidth);
    await page.evaluate(() => window.render("2027-09-29", "11:30"));
    await page.locator("#box").evaluate(el => { el.style.width = "100px"; });
    await check(() => parseFloat(document.querySelector("[data-event-date-summary]").style.getPropertyValue("--dd-event-date-width")) < 60);
    const narrow = await metrics();
    assert.ok(narrow.every(line => line.fits && line.oneLine), JSON.stringify(narrow));
    assert.ok(await summary.evaluate(el => Number(el.style.getPropertyValue("--dd-event-date-scale")) < 0.5));
    await page.locator("#box").evaluate(el => { el.style.width = "340px"; el.style.fontFamily = "Arial"; });
    await page.evaluate(() => window.render("2026-12-12", ""));
    await check(() => document.querySelector("[data-event-date-summary]").style.getPropertyValue("--dd-event-date-scale") === "1");
    assert.doesNotMatch(await liveLines.allInnerTexts().then(lines => lines.join(" ")), /\|/);
    for (const width of [200, 270, 280, 340]) {
      await page.evaluate(width => window.render("2027-10-31", "14:00", 55, false, width), width);
      const message = page.locator(".classic-message blockquote");
      await page.waitForFunction(expected => {
        const node = document.querySelector(".classic-message blockquote");
        return node && getComputedStyle(node).getPropertyValue("--dd-message-max-width").trim() === expected;
      }, `${width}px`, { timeout: 5000 });
      assert.ok((await message.boundingBox()).width <= width + 1);
      assert.ok((await metrics()).every(line => line.fits && line.oneLine));
    }
    await page.evaluate(() => window.render("2027-10-31", "14:00", 55, true));
    await summary.waitFor({ state: "detached" });
    const countdownTitle = page.locator(".classic-countdown-title");
    const checkCountdown = async (eventKind, fields, expected) => {
      await page.evaluate(({eventKind, fields}) => window.render("2027-10-31", "14:00", 0, false, 200, eventKind, fields), {eventKind, fields});
      await page.waitForFunction(kind => document.querySelector(".invitation-template")?.classList.contains(`dd-event-${kind}`), eventKind);
      if (expected) {
        await page.waitForFunction(text => document.querySelector(".classic-countdown-title")?.textContent === text, expected);
        assert.equal(await countdownTitle.innerText(), expected);
      } else {
        await countdownTitle.waitFor({state:"detached"});
      }
    };
    const titleStyle = () => countdownTitle.evaluate(el => {
      const style = getComputedStyle(el);
      return [style.fontSize, style.marginBottom, getComputedStyle(el, "::before").backgroundImage];
    });
    await checkCountdown("first_birthday", {childName:"아이"}, "돌잔치까지");
    const firstBirthdayStyle = await titleStyle();
    await checkCountdown("gathering", {eventTitle:"송년 모임"}, "행사까지");
    assert.deepEqual(await titleStyle(), firstBirthdayStyle);
    await checkCountdown("gathering", {eventTitle:""}, "행사까지");
    await checkCountdown("gathering", {eventTitle:"",bodyStyleOverrides:{calendarColor:"#ff0000"}}, "행사까지");
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".classic-countdown-circle")).backgroundColor === "rgb(255, 0, 0)");
    const redTitle = await titleStyle();
    assert.deepEqual(redTitle.slice(0,2), firstBirthdayStyle.slice(0,2));
    assert.match(redTitle[2], /color\(srgb 1 0 0 \/ 0\.35\)/);
    await checkCountdown("wedding", {groom:"정우",bride:"수지"}, "정우 ♡ 수지의 결혼식까지");
    await checkCountdown("wedding", {}, "");
    await checkCountdown("birthday", {eventTitle:"생일 파티"}, "생일 파티까지");
    await checkCountdown("milestone_birthday", {eventTitle:"칠순 잔치"}, "칠순 잔치까지");
    await checkCountdown("opening", {eventTitle:"오픈 행사"}, "오픈 행사까지");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
