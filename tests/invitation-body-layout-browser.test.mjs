import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { chromium } from "playwright-core";
import { EVENT_KIND_OPTIONS } from "../lib/event-config.js";
import { INVITATION_PREVIEW_WIDTHS } from "../lib/invitation-preview-layout.mjs";

const require = createRequire(import.meta.url);
const chrome = process.env.TEST_CHROME_PATH || process.env.TEST_CHROMIUM_PATH;
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function browserModules() {
  const reactDomRequire = createRequire(require.resolve("react-dom"));
  const load = (pkg, file, resolve = require.resolve) => readFileSync(
    resolve(`${pkg}/package.json`).replace("package.json", `cjs/${file}.development.js`), "utf8",
  );
  const modules = {
    react: load("react", "react"),
    "react/jsx-runtime": load("react", "react-jsx-runtime"),
    "react-dom": load("react-dom", "react-dom"),
    "react-dom/client": load("react-dom", "react-dom-client"),
    scheduler: load("scheduler", "scheduler", reactDomRequire.resolve),
  };
  const { transformSync } = require("next/dist/build/swc");
  for (const [id, path] of Object.entries({
    canvas: "components/invitation/template-preview-canvas.js",
    date: "components/invitation/event-date-summary.js",
    effect: "components/invitation/template-screen-effect.js",
    "../../lib/invitation-preview-layout.mjs": "lib/invitation-preview-layout.mjs",
    "../../lib/screen-effect-catalog.mjs": "lib/screen-effect-catalog.mjs",
  })) {
    modules[id] = transformSync(read(path), {
      jsc: { parser: { syntax: "ecmascript", jsx: true }, transform: { react: { runtime: "automatic" } } },
      module: { type: "commonjs" },
    }).code;
  }
  const entries = Object.entries(modules).map(([id, source]) => `${JSON.stringify(id)}:function(require,module,exports){${source}\n}`);
  return `const process={env:{NODE_ENV:"development"}};
const modules={${entries.join(",")}},cache={};
function fixtureRequire(id){
  if (!cache[id]) {
    const module=cache[id]={exports:{}};
    modules[id](fixtureRequire,module,module.exports);
  }
  return cache[id].exports;
}`;
}

test("four invitation widths retain body text layout in scaled admin previews", { skip: !chrome }, async () => {
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 880 } });
    await page.route("http://invitation.test/**", async route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/") {
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="ko"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/fonts/gowunbatang/font.css"><style>${read("app/globals.css")}</style><div id="root"></div></html>`,
        });
      }
      if (/^\/(?:fonts\/gowunbatang|program-clipart|screen-effects)\/[\w.-]+$/.test(pathname)) {
        return route.fulfill({ path: fileURLToPath(new URL(`../public${pathname}`, import.meta.url)) });
      }
      return route.abort();
    });
    await page.goto("http://invitation.test/");
    await page.addScriptTag({ content: browserModules() });
    await page.evaluate(() => {
      const h = fixtureRequire("react").createElement;
      const root = fixtureRequire("react-dom/client").createRoot(document.getElementById("root"));
      const Canvas = fixtureRequire("canvas").default;
      const EventDateSummary = fixtureRequire("date").default;
      const Effect = fixtureRequire("effect").default;
      window.renderInvitationFixture = ({ kind, theme, width, mode, safeArea, motion = "float" }) => {
        const longText = "건강한 몸과 마음, 활기찬 일상의 시작. 건강한 변화를 만들어가는 즐거움 속에서";
        const article = h("article", {
          className: `invitation-template ${theme}-001 dd-template-typography ${safeArea ? "dd-template-section-safe-area dd-safe-enabled-invitation" : ""}`,
          style: {
            "--dd-body-font": '"Gowun Batang", serif', "--dd-body-size": "16px", "--dd-body-weight": 400,
            "--dd-body-line-height": 1.7, "--dd-body-letter-spacing": "0.2px", "--dd-body-align": "center",
            "--dd-message-max-width": safeArea ? "280px" : "340px",
            "--dd-section-invitation-left": "18px", "--dd-section-invitation-right": "22px",
          },
        },
        h(Effect, { config: { effects: { screenEffect: { ornament: "lucky-doljabi", motion, count: 24 } } } }),
        h("div", { "data-share-hero": "", style: { order: 0, height: 180 } }, "HERO"),
        h("section", { className: `${theme}-section ${theme}-message` },
          h("blockquote", { "data-body": "message" }, `${longText}\n소중한 분들을 초대합니다.`)),
        h("section", { className: `${theme}-section classic-date` },
          h(EventDateSummary, { className: "classic-date-summary", date: {
            koreanDate: "2090년 3월 1일 수요일", koreanTime: "오후 7시 30분",
            englishDate: "Wednesday, March 1, 2090", englishTime: "7:30 PM",
          } })),
        h("section", { className: `${theme}-section ${theme}-information` }, h("p", { "data-body": "location" }, longText)),
        h("div", { className: "dd-extended-event-info" }, h("p", { "data-body": "info" }, longText)),
        h("div", { className: "dd-wedding-contacts" }, h("p", { "data-body": "contact" }, longText)),
        h("section", { className: "invitation-gallery" }, h("h2", { "data-body": "gallery" }, longText)),
        h("section", { className: "public-accounts" }, h("h2", { "data-body": "account" }, longText)));
        const program = h("div", { className: "invitation-bottom-sheet--program", style: { width } },
          h("div", { className: "invitation-program" }, h("p", { className: "invitation-program-title", "data-body": "program" }, longText)));
        const previewClass = {
          editor: "preview-content full-invitation-renderer",
          admin: "admin-draft-preview-scroll",
          "admin-full": "admin-draft-full-preview",
        }[mode];
        root.render(h("div", { "data-fixture": `${kind}-${width}-${mode}-${Number(safeArea)}-${motion}` },
          mode === "public"
            ? h("div", { className: "full-invitation-renderer", style: { width } }, article)
            : h("div", { className: previewClass, style: { position: "relative", width: 300, boxSizing: "border-box", maxHeight: 420, overflow: "auto" } },
              h(Canvas, { renderWidth: width, stageClassName: "dd-admin-preview-stage", canvasClassName: mode === "admin-full" ? "admin-draft-full-preview-device" : "admin-draft-preview-device" }, article)),
          program));
      };
    });

    async function measure(input) {
      await page.evaluate(input => window.renderInvitationFixture(input), input);
      await page.waitForFunction(({ kind, width, mode, safeArea, motion }) => {
        const root = document.querySelector("[data-fixture]");
        const canvas = root?.querySelector(".dd-template-preview-canvas");
        return root?.dataset.fixture === `${kind}-${width}-${mode}-${Number(safeArea)}-${motion || "float"}` &&
          (!canvas || (canvas.offsetWidth === width && getComputedStyle(canvas).visibility === "visible" && canvas.getBoundingClientRect().width < width));
      }, input);
      await page.waitForFunction(() => {
        const date = document.querySelector("[data-event-date-summary]");
        return !!date?.style.getPropertyValue("--dd-event-date-scale");
      });
      return page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
        const loadedFont = [...document.fonts].some(font => font.family.includes("Gowun Batang") && font.status === "loaded");
        const dateFits = [...document.querySelectorAll("[data-event-date-summary] > .dd-event-date-line")].every(row => {
          const bounds = row.getBoundingClientRect();
          const text = row.firstElementChild.getBoundingClientRect();
          return text.left >= bounds.left - 1 && text.right <= bounds.right + 1;
        });
        return {
          loadedFont,
          dateFits,
          sections: [...document.querySelectorAll("[data-body]")].map(element => {
            const node = element.firstChild;
            const lines = new Map();
            const range = new Range();
            for (let index = 0; index < node.length; index++) {
              if (node.data[index] === "\n") continue;
              range.setStart(node, index);
              range.setEnd(node, index + 1);
              const top = range.getBoundingClientRect().top;
              lines.set(top, (lines.get(top) || "") + node.data[index]);
            }
            const css = getComputedStyle(element);
            return [element.dataset.body, element.clientWidth, [...lines.values()].map(line => line.trim()),
              css.fontFamily, css.fontSize, css.letterSpacing, css.lineHeight, css.wordBreak, css.whiteSpace, css.overflowWrap];
          }),
        };
      });
    }
    const themes = ["classic", "modern", "romantic"];
    for (const [index, [kind]] of EVENT_KIND_OPTIONS.entries()) {
      for (const width of INVITATION_PREVIEW_WIDTHS) {
        const input = { kind, theme: themes[index % themes.length], width, safeArea: index >= themes.length };
        await page.setViewportSize({ width, height: 880 });
        const mobile = await measure({ ...input, mode: "public" });
        assert.ok(mobile.loadedFont);
        assert.ok(mobile.dateFits);
        await page.setViewportSize({ width: 1280, height: 880 });
        for (const mode of ["admin", "admin-full", "editor"]) {
          assert.deepEqual(await measure({ ...input, mode }), mobile, `${kind} ${width}px ${mode}`);
        }
      }
    }

    for (const motion of ["fall", "flutter", "rise", "float"]) {
      await measure({ kind: "gathering", theme: "classic", width: 540, safeArea: true, mode: "admin", motion });
      const layer = page.locator(".dd-template-screen-effect");
      assert.equal(await layer.locator("img").count(), 24);
      await page.waitForFunction(() => {
        const effect = document.querySelector(".dd-template-screen-effect");
        const hero = document.querySelector("[data-share-hero]");
        const box = effect.getBoundingClientRect();
        const expected = (hero.getBoundingClientRect().bottom - box.top) / (box.width / effect.offsetWidth);
        return Math.abs(parseFloat(getComputedStyle(effect).clipPath.slice(6)) - expected) < 1;
      });
      assert.equal(await layer.evaluate(element => getComputedStyle(element).pointerEvents), "none");
      await page.locator(".admin-draft-preview-scroll").evaluate(element => { element.scrollTop = 90; });
      await page.waitForFunction(() => {
        const effect = document.querySelector(".dd-template-screen-effect");
        const hero = document.querySelector("[data-share-hero]");
        const viewport = document.querySelector(".admin-draft-preview-scroll");
        const box = effect.getBoundingClientRect();
        const expected = Math.max(0, (hero.getBoundingClientRect().bottom - box.top) / (box.width / effect.offsetWidth));
        return viewport.scrollTop > 0 && expected < 180 &&
          Math.abs(parseFloat(getComputedStyle(effect).clipPath.slice(6)) - expected) < 1;
      });
      await page.locator(".admin-draft-preview-scroll").evaluate(element => { element.scrollTop = 0; });
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await page.locator(".dd-template-screen-effect").evaluate(element => getComputedStyle(element).display), "none");
  } finally {
    await browser.close();
  }
});
