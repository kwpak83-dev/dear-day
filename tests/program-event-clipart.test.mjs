import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { LEGACY_PROGRAM_ICON_IDS, PROGRAM_DEFAULTS, PROGRAM_ICON_IDS, getProgramPresentation, normalizeProgram, validateProgram } from "../lib/invitation-program.js";
import { PROGRAM_EVENT_CLIPART, PROGRAM_EVENT_CLIPART_CATEGORIES } from "../lib/program-event-clipart.js";
import { mergeCompletedTemplateSamples, sampleContentToInvitation } from "../lib/completed-template-sample.js";

const item = (iconId, id = iconId || "none") => ({ id, title: id, description: "", time: "", iconId });
const program = (items, style = "card") => ({ enabled: true, title: "식순", displayMode: "number", style, items });
const categoryCounts = { kindergarten: 16, seminar: 14, "first-birthday": 8, birthday: 8, opening: 6, education: 11, church: 8, wellness: 8, beauty: 8, professional: 8, retail: 5 };
const openingIcon = PROGRAM_EVENT_CLIPART.find(icon => icon.id === "opening-ribbon-cutting");

test("100 transparent WebPs have distinct, registered paths alongside all legacy SVGs", async () => {
  const folder = new URL("../public/program-clipart/", import.meta.url);
  const files = await readdir(folder);
  assert.equal(LEGACY_PROGRAM_ICON_IDS.length, 80);
  assert.deepEqual(LEGACY_PROGRAM_ICON_IDS.map(id => id + ".svg").sort(), files.filter(name => name.endsWith(".svg")).sort());
  assert.equal(PROGRAM_EVENT_CLIPART.length, 100);
  assert.equal(new Set(PROGRAM_ICON_IDS).size, 180);
  assert.deepEqual(PROGRAM_EVENT_CLIPART_CATEGORIES.map(({ id }) => id), Object.keys(categoryCounts));
  for (const { id } of PROGRAM_EVENT_CLIPART_CATEGORIES) {
    assert.equal(PROGRAM_EVENT_CLIPART.filter(icon => icon.category === id).length, categoryCounts[id]);
  }
  const paths = PROGRAM_EVENT_CLIPART.map(({ id, src }) => {
    assert.equal(src, `/program-clipart/${id}.webp`);
    return src.split("/").at(-1);
  });
  assert.deepEqual(paths.sort(), files.filter(name => name.endsWith(".webp")).sort());
  for (const file of paths) {
    const image = sharp(await readFile(new URL(file, folder)));
    const { format, width, height, hasAlpha } = await image.metadata();
    assert.deepEqual({ format, width, height, hasAlpha }, { format: "webp", width: 256, height: 256, hasAlpha: true }, file);
    const { data } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const pixels = [];
    for (let i = 0; i < 256 * 256; i++) if (data[i * 4 + 3] > 0) pixels.push(i);
    assert.ok(pixels.length > 0 && pixels.length < 256 * 256, file);
  }
});

test("legacy and new selections round-trip through invitation JSON and sample inheritance", () => {
  for (const kind of Object.keys(PROGRAM_DEFAULTS)) {
    for (const style of ["card", "editorial"]) {
      for (const { id } of PROGRAM_EVENT_CLIPART) {
        const draft = program([item("cake"), item(id), item("")], style);
        assert.equal(validateProgram(draft), "");
        const saved = JSON.parse(JSON.stringify({ settings: { program: normalizeProgram(draft) } }));
        const editing = normalizeProgram(saved.settings.program);
        assert.deepEqual(editing, draft);
        const published = getProgramPresentation(editing, kind);
        assert.deepEqual(published.items, draft.items);
        assert.equal(published.style, style);
        const updated = normalizeProgram({ ...editing, items: [item(id), item("")] });
        assert.equal(validateProgram(updated), "");
        assert.deepEqual(getProgramPresentation(updated, kind).items, updated.items);
        const common = { program: draft };
        assert.deepEqual(sampleContentToInvitation(mergeCompletedTemplateSamples(common, {}), kind).program, draft);
        assert.deepEqual(sampleContentToInvitation(mergeCompletedTemplateSamples(common, { program: updated }), kind).program, updated);
      }
    }
    assert.equal(normalizeProgram(program([item("unknown")])).items[0].iconId, "");
    assert.equal(getProgramPresentation(program([item("unknown")]), kind).enabled, false);
    assert.equal(getProgramPresentation(undefined, kind).enabled, false);
  }
});

test("shared picker and both render styles load new WebPs at mobile and PC widths", {
  skip: !process.env.TEST_CHROMIUM_PATH || !process.env.TEST_ESBUILD_DIR,
  timeout: 60000,
}, async () => {
  const esbuild = createRequire(import.meta.url)(process.env.TEST_ESBUILD_DIR);
  const { outputFiles } = await esbuild.build({
    bundle: true, write: false, loader: { ".js": "jsx" }, jsx: "automatic",
    stdin: { resolveDir: process.cwd(), loader: "jsx", contents: `
      import { useState } from "react";
      import { createRoot } from "react-dom/client";
      import { flushSync } from "react-dom";
      import ProgramEditor from "./app/create/program-editor";
      import InvitationProgram from "./components/invitation/invitation-program";
      function Fixture({kind, icons, withDefault=true, enabled=true}) {
        const initial = {enabled,title:"식순",displayMode:"number",style:"card",
          items:icons.map((iconId,index) => ({id:String(index),title:"순서 "+index,time:"",iconId}))};
        const [program,setProgram] = useState(initial);
        return <main className="create-page">
          <ProgramEditor value={program} eventKind={kind} onChange={setProgram} defaultProgram={withDefault?initial:null} onRestore={()=>setProgram(initial)}/>
          <div id="card" hidden><InvitationProgram program={{...program,style:"card"}} eventKind={kind}/></div>
          <div id="editorial" hidden><InvitationProgram program={{...program,style:"editorial"}} eventKind={kind}/></div>
        </main>;
      }
      const root = createRoot(document.querySelector("#app"));
      window.mount = props => flushSync(() => root.render(<Fixture key={JSON.stringify(props)} {...props}/>));
    ` },
  });
  const css = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM_PATH });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const files = new Set(PROGRAM_ICON_IDS.map(id => `/program-clipart/${id}.${LEGACY_PROGRAM_ICON_IDS.includes(id) ? "svg" : "webp"}`));
    await page.route("**/*", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/") return route.fulfill({ contentType: "text/html", body: '<meta charset="utf-8"><link rel="stylesheet" href="/app.css"><div id="app"></div>' });
      if (path === "/app.css") return route.fulfill({ contentType: "text/css", body: css });
      if (files.has(path)) return route.fulfill({ path: "public" + path });
      return route.abort();
    });
    await page.goto("http://localhost");
    await page.addScriptTag({ content: outputFiles[0].text });
    const representatives = PROGRAM_EVENT_CLIPART_CATEGORIES.slice(0, 4).map(({ id }) => PROGRAM_EVENT_CLIPART.find(icon => icon.category === id));
    for (const [index, kind] of Object.keys(PROGRAM_DEFAULTS).entries()) {
      const width = [320, 360, 390, 430, 1024, 1280][index];
      await page.setViewportSize({ width, height: 850 });
      await page.evaluate(props => window.mount(props), { kind, icons: representatives.map(icon => icon.id) });
      const restore = page.getByRole("button", {name:"↶ 기본 식순 복원"});
      const title = page.getByRole("textbox", {name:"제목", exact:true});
      assert.equal(await restore.isDisabled(), true);
      await title.fill("수정한 제목");
      assert.equal(await restore.isEnabled(), true);
      assert.equal(await restore.evaluate(el=>{const row=el.parentElement.getBoundingClientRect();const rect=el.getBoundingClientRect();return rect.right<=row.right&&rect.right<=innerWidth;}),true);
      await restore.click();
      const confirm = page.getByRole("dialog",{name:"기본 식순을 복원할까요?"});
      await confirm.waitFor();
      assert.equal(await confirm.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;}),true);
      await confirm.getByRole("button",{name:"취소"}).click();
      assert.equal(await title.inputValue(),"수정한 제목");
      await restore.click();
      await confirm.getByRole("button",{name:"복원하기"}).click();
      assert.equal(await title.inputValue(),"식순");
      assert.equal(await restore.isDisabled(),true);
      const picker = page.getByRole("dialog", { name: "클립아트 선택" });
      const open = () => page.getByRole("button", { name: "항목 1 클립아트 선택" }).click();
      await open();
      assert.equal(await picker.locator(".dd-program-icon-grid button").count(), 181);
      assert.equal(await picker.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth), true, kind);
      assert.equal(await picker.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        const scrolled = el.scrollTop > 0;
        el.scrollTop = 0;
        return scrolled;
      }), true);
      for (const { id, label } of PROGRAM_EVENT_CLIPART_CATEGORIES) {
        await picker.getByRole("button", { name: label, exact: true }).click();
        assert.equal(await picker.locator(".dd-program-icon-grid img").count(), categoryCounts[id]);
        assert.equal(await picker.locator(".dd-program-icon-grid img").evaluateAll((images, key) => images.every(img => img.getAttribute("src").startsWith(`/program-clipart/${key}-`)), id), true);
      }
      await picker.getByRole("button", { name: "개업·오픈", exact: true }).click();
      await page.keyboard.press("Escape");
      await picker.waitFor({ state: "hidden" });
      assert.equal(await page.locator("#card img").first().getAttribute("src"), representatives[0].src);
      await open();
      await picker.getByRole("button", { name: "개업·오픈", exact: true }).click();
      await picker.getByRole("button", { name: "리본 커팅", exact: true }).click();
      for (const style of ["card", "editorial"]) {
        const photo = page.locator(`#${style} img`).first();
        assert.equal(await photo.getAttribute("src"), openingIcon.src);
        assert.equal(await photo.evaluate(async img => { await img.decode(); return img.naturalWidth; }), 256);
      }
      await page.locator(".dd-program-style-chooser .dd-program-preview-button").click();
      await page.locator(".dd-program-preview-content img").first().waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "항목 1 아래로 이동" }).click();
      assert.equal(await page.locator("#card li").nth(1).locator("img").getAttribute("src"), openingIcon.src);
      await open();
      await picker.getByRole("button", { name: /아이콘 없음/ }).click();
      assert.equal(await page.locator("#card li").first().locator("img").count(), 0);
      await page.getByRole("button", { name: "항목 1 삭제" }).click();
      assert.equal(await page.locator("#card li").count(), 3);
      assert.equal(await restore.isEnabled(),true);
      await restore.click();
      await confirm.getByRole("button",{name:"복원하기"}).click();
      assert.equal(await page.locator("#card li").count(),4);
      await page.evaluate(props=>window.mount(props),{kind,icons:[],withDefault:false});
      assert.equal(await restore.count(),0);
      await page.evaluate(props=>window.mount(props),{kind,icons:[],enabled:false});
      assert.equal(await restore.count(),0);
    }
  } finally {
    await browser.close();
  }
});
