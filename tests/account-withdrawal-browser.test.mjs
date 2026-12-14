import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync } from "node:fs";

const chrome = process.env.TEST_CHROMIUM_PATH;
const esbuild = process.env.TEST_ESBUILD_DIR;

test("withdrawal dialogs require both confirmations on desktop and mobile", {
  skip: !chrome || !esbuild || !existsSync(chrome), timeout: 30000,
}, async () => {
  const { chromium } = await import("playwright-core");
  const bundle = await createRequire(import.meta.url)(esbuild).build({
    stdin: { contents: 'import React from "react"; import {createRoot} from "react-dom/client"; import AccountWithdrawal from "./components/account-withdrawal.js"; createRoot(document.getElementById("root")).render(<AccountWithdrawal user={{id:"fixture"}}/>);',
      resolveDir: process.cwd(), loader: "jsx" },
    bundle: true, write: false, jsx: "automatic", loader: { ".js": "jsx" },
    plugins: [{ name: "account-fixture", setup(build) {
      build.onResolve({ filter: /supabase\/browser$/ }, () => ({ path: "auth", namespace: "fixture" }));
      build.onLoad({ filter: /auth/, namespace: "fixture" }, () => ({ contents:
        'export const getSupabaseBrowserClient=()=>({auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})}});' }));
    } }],
  });
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  try {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 800 }, isMobile: width === 390, hasTouch: width === 390 });
      let started = 0;
      await page.route("**/*", route => {
        const request = route.request();
        if (new URL(request.url()).hostname !== "fixture.local") return route.abort();
        if (request.url().endsWith("/api/account/withdrawal")) {
          if (request.method() === "POST") {
            started++;
            assert.deepEqual(request.postDataJSON(), { agreed: true, confirmation: "회원탈퇴" });
            return route.fulfill({ json: { authorize: "http://fixture.local/naver" } });
          }
          return route.fulfill({ json: { published: 2, drafts: 1, credits: 1, unusedPaid: true, reviewPending: true } });
        }
        return route.fulfill({ contentType: "text/html; charset=utf-8", body: '<meta name="viewport" content="width=device-width"><div id="root"></div>' });
      });
      await page.goto("http://fixture.local/");
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const dialog = page.getByRole("dialog");
      const open = page.getByRole("button", { name: "회원탈퇴", exact: true });
      await open.click();
      await dialog.getByText(/발행 중인 초대장 2건/).waitFor();
      assert.equal(await dialog.getByRole("button", { name: "다음" }).isDisabled(), true);
      const dir = process.env.TEST_SMARTSTORE_SCREENSHOT_DIR;
      if (dir) await dialog.screenshot({ path: dir + "/account-withdrawal-" + width + "-01.png" });
      await dialog.getByRole("checkbox").check();
      await dialog.getByRole("button", { name: "다음" }).click();
      const input = dialog.getByRole("textbox");
      assert.equal(await input.evaluate(node => node === document.activeElement), true);
      const submit = dialog.getByRole("button", { name: "네이버 본인 확인 후 탈퇴" });
      await input.fill("틀린 문구");
      assert.equal(await submit.isDisabled(), true);
      await input.fill("회원탈퇴");
      await input.press("Enter");
      assert.equal(started, 0);
      if (dir) await dialog.screenshot({ path: dir + "/account-withdrawal-" + width + "-02.png" });
      await dialog.getByRole("button", { name: "탈퇴 취소" }).click();
      await open.click();
      assert.equal(await dialog.getByRole("checkbox").isChecked(), false);
      await dialog.getByRole("checkbox").check();
      await dialog.getByRole("button", { name: "다음" }).click();
      assert.equal(await input.inputValue(), "");
      await input.fill("회원탈퇴");
      await Promise.all([page.waitForURL("**/naver"), submit.click()]);
      assert.equal(started, 1);
      await page.close();
    }
  } finally { await browser.close(); }
});
