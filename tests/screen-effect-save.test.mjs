import assert from "node:assert/strict";
import test from "node:test";
import { GET, PATCH } from "../app/api/admin/templates/versions/route.js";
import {
  ADMIN_SCREEN_ORNAMENT_CATEGORIES,
  resolveInvitationScreenEffect,
  SCREEN_EFFECT_MOTIONS,
  USER_SCREEN_ORNAMENT_GROUPS,
} from "../lib/screen-effect-catalog.mjs";
import { applySaleTemplateStyles, normalizeTemplateConfig } from "../lib/template-config.js";

const templateId = "2956c34d-f4d6-4a91-8f03-c5b46e8560f1";
const draftId = "92515a60-5008-4b54-a892-ccb6942d2eb4";
const assetId = "efcb76ae-5982-4132-ace4-9cc7eaeb3400";
const endpoint = "http://localhost/api/admin/templates/versions";
const headers = { authorization: "Bearer local-test-token", "content-type": "application/json" };
const baseEffect = {
  ornament: "green", motion: "fall", assetId: null, count: 24, minSize: 18, maxSize: 36,
  minDuration: 10, maxDuration: 18, sway: 30, rotate: true, opacity: 0.8,
};
const safeAreaEdges = { top: 24, right: 16, bottom: 24, left: 16 };
const safeArea = {
  ...safeAreaEdges,
  messageWidth: 280,
  sections: Object.fromEntries(
    ["invitation", "date", "place", "gallery", "account", "coupleIntro", "loveStory", "parentsIntro", "growthTimeline"]
      .map(key => [key, { ...safeAreaEdges, enabled: key === "invitation", ...(key === "invitation" ? { messageWidth: 280 } : {}) }]),
  ),
};

test("versions PATCH and GET save, validate and restore the catalog through the route", async t => {
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  let config = { marker: "retained" };
  let assetActive = true;
  let updateCount = 0;
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, env.NEXT_PUBLIC_SUPABASE_URL);
    switch (url.pathname) {
      case "/auth/v1/user": return Response.json({ id: "local-admin" });
      case "/rest/v1/rpc/is_admin": return Response.json(true);
      case "/rest/v1/templates": return Response.json({ id: templateId, status: "draft" });
      case "/rest/v1/template_assets":
        return Response.json({ id: assetId, template_id: templateId, asset_type: "screen_effect", is_active: assetActive });
      case "/rest/v1/template_versions":
        if (options.method === "PATCH") {
          assert.equal(url.searchParams.get("status"), "eq.draft");
          assert.equal(url.searchParams.get("id"), `eq.${draftId}`);
          assert.equal(url.searchParams.get("template_id"), `eq.${templateId}`);
          config = JSON.parse(options.body).config;
          updateCount++;
          return Response.json([{ id: draftId }]);
        }
        return Response.json([{ id: draftId, template_id: templateId, status: "draft", config }]);
      default: assert.fail(`Unexpected Supabase request ${url.pathname}`);
    }
  });
  const request = (screenEffect, overrides) => PATCH(new Request(endpoint, {
    method: "PATCH", headers,
    body: JSON.stringify({
      templateId, draftId,
      effects: { scrollReveal: "fade-up", scrollRevealDuration: 0.55, scrollRevealTrigger: 30, screenEffect },
      bgm: { mode: "none", assetId: null },
      safeArea,
      ...overrides,
    }),
  }));
  const save = screenEffect => request(screenEffect);
  const options = ADMIN_SCREEN_ORNAMENT_CATEGORIES.flatMap(([, , entries]) => entries);
  assert.equal(options.length, 72);
  for (const [ornament] of options) {
    for (const [motion] of SCREEN_EFFECT_MOTIONS) {
      const screenEffect = { ...baseEffect, ornament, motion };
      const response = await save(screenEffect);
      assert.equal(response.status, 200, `${ornament}/${motion}: ${await response.text()}`);
      const loaded = await GET(new Request(`${endpoint}?templateId=${templateId}`, { headers }));
      assert.equal(loaded.status, 200);
      assert.deepEqual((await loaded.json()).draft.effects.screenEffect, screenEffect);
      assert.equal(config.marker, "retained");
    }
  }
  for (const invalid of [
    { ornament: "not-in-catalog" }, { motion: "unknown" }, { motion: null }, { count: 25 },
    { maxSize: 17 }, { maxDuration: 9 }, { rotate: "true" }, { opacity: 2 },
    { assetId }, { ornament: "custom" }, { unexpected: true },
  ]) {
    const before = updateCount;
    const response = await save({ ...baseEffect, ...invalid });
    assert.equal(response.status, 400, JSON.stringify(invalid));
    assert.equal(updateCount, before);
  }
  assert.equal((await request(baseEffect, { safeArea, bgm: { mode: "none", assetId } })).status, 400);
  assert.equal((await request(baseEffect, { safeArea: { ...safeArea, top: -1 } })).status, 400);
  assert.equal((await save(null)).status, 200);
  assert.equal((await save({ ...baseEffect, ornament: "custom", assetId })).status, 200);
  const { ornament, motion, ...legacyEffect } = { ...baseEffect, assetId };
  assert.equal((await save(legacyEffect)).status, 200);
  assetActive = false;
  assert.equal((await save({ ...baseEffect, ornament: "custom", assetId })).status, 400);
});

test("saved invitation selections and inherited template styles resolve for rendering", () => {
  const draftEffect = { ...baseEffect, ornament: "happy-classroom", motion: "float" };
  const draft = { effects: { screenEffect: draftEffect } };
  const pinned = { effects: { screenEffect: baseEffect } };
  const effective = normalizeTemplateConfig(applySaleTemplateStyles(pinned, draft)).effects.screenEffect;
  assert.deepEqual(resolveInvitationScreenEffect({ screenEffectMode: "background" }, effective), draftEffect);
  for (const [, options] of USER_SCREEN_ORNAMENT_GROUPS.slice(1)) {
    for (const [userScreenEffectOrnament] of options) {
      const settings = JSON.parse(JSON.stringify({ screenEffectMode: "user", userScreenEffectOrnament }));
      assert.deepEqual(resolveInvitationScreenEffect(settings, effective), { ...draftEffect, ornament: userScreenEffectOrnament });
    }
  }
});
