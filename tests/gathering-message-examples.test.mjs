import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const source=readFileSync(new URL("../app/create/page.js",import.meta.url),"utf8");
const start=source.indexOf("const GATHERING_MESSAGE_EXAMPLES = [");
const end=source.indexOf("const OPENING_MESSAGE_EXAMPLES = [",start);
assert.ok(start>=0 && end>start);
const examples=new Function(source.slice(start,end)+"\nreturn GATHERING_MESSAGE_EXAMPLES;")();

test("gathering invitation message examples cover the approved 14 choices",()=>{
  assert.deepEqual(examples.map(e=>e.label),["일반 행사 · 정중한 초대","일반 행사 · 따뜻한 초대","식사 초대","모임 초대","송년회","신년회","학원·입학 설명회","세미나·워크숍","음악회·연주회","유치원·어린이집 발표회","초청 강연회·북토크","기업 행사·기념식","동창회·동문회","전시회"]);
  assert.equal(new Set(examples.map(e=>e.text)).size,14);
  for(const {text} of examples) {
    assert.ok(!text.includes("\n\n"));
    assert.equal(text,text.trim());
    assert.ok(text.split("\n").filter(Boolean).length>=4);
  }
});

test("message examples and direct entry retain their existing selection and storage path",()=>{
  assert.match(source,/invitation\.eventKind === "gathering"\s*\? GATHERING_MESSAGE_EXAMPLES\s*:\s*invitation\.eventKind === "opening"/);
  assert.ok(source.includes('if (example) update("message", example.text)'));
  assert.match(source,/e\.target\.value === "direct"[\s\S]*?update\("message", ""\)/);
  assert.ok(source.includes('<option value="direct">직접 입력</option>'));
});
