import assert from "node:assert/strict";
import test from "node:test";
import { getMissingMatrixRequiredFields, isExtendedEventInfoEnabled } from "../lib/event-config.js";

test("explicit extended event visibility wins over legacy data inference", () => {
  assert.equal(isExtendedEventInfoEnabled({}), false);
  assert.equal(isExtendedEventInfoEnabled({ details: " \n " }), false);
  assert.equal(isExtendedEventInfoEnabled({ extendedEventInfoEnabled: true }), true);
  for (const key of ["details", "externalLink", "brandImageUrl"]) {
    assert.equal(isExtendedEventInfoEnabled({ [key]: "value" }), true);
    assert.equal(isExtendedEventInfoEnabled({ [key]: "value", extendedEventInfoEnabled: false }), false);
  }
});

test("turning off extended event info cannot bypass required fields", () => {
  const config = { fields: {
    details: { state: "required", label: "안내 내용" },
    external_link: { state: "optional", label: "관련 링크" },
    brand_image: { state: "none", label: "로고" },
  } };
  const values = { details: "안내", externalLink: "https://example.test", brandImageUrl: "/kept.webp" };
  assert.deepEqual(getMissingMatrixRequiredFields(values, config), []);
  assert.deepEqual(getMissingMatrixRequiredFields({ ...values, extendedEventInfoEnabled: false }, config), ["안내 내용"]);
  assert.deepEqual(getMissingMatrixRequiredFields({ ...values, details: "", extendedEventInfoEnabled: true }, config), ["안내 내용"]);
  assert.deepEqual(getMissingMatrixRequiredFields({ ...values, extendedEventInfoEnabled: true }, config), []);
  assert.deepEqual(getMissingMatrixRequiredFields({ ...values, extendedEventInfoEnabled: false }, {
    fields: { ...config.fields, details: { state: "optional" } },
  }), []);
});
