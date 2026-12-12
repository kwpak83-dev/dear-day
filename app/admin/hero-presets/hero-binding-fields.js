"use client";

import { heroFieldsFor, heroFieldTargets, heroNameFormats, heroNameTargets, heroScheduleFormats, heroScheduleGroups, scheduleTokens } from "../../../lib/hero-text-binding";

const nameLabels = { groom: "신랑", bride: "신부", couple: "신랑·신부", childName: "아이", person1Name: "주인공",
  parent1Name: "아빠", parent2Name: "엄마", hostName: "주최자" };
export function defaultHeroBinding(type, kind) {
  if (type === "name") return { type, target: heroNameTargets[kind]?.[0], language: "ko", format: "full", separator: " & ", casing: "original" };
  if (type === "field") return { type, target: heroFieldsFor(kind)[0] };
  return { type: "schedule", preset: "classic" };
}

export default function HeroBindingFields({ binding, kind, onChange, field, input }) {
  const update = (key, value) => onChange({ ...binding, [key]: value });
  const select = (label, key, choices) => <label style={field}>{label}<select style={input}
    value={binding[key] ?? ""} onChange={event => update(key, event.target.value)}>
    {choices.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
  </select></label>;
  if (binding.type === "field") return select("연동 대상", "target", heroFieldsFor(kind).map(key => [key, heroFieldTargets[key]]));
  if (binding.type === "schedule") return <>
    <label style={field}>일정 표시 형식
      <select style={input} value={binding.preset ?? "classic"} onChange={event => update("preset", event.target.value)}>
        {heroScheduleGroups.map(([label, keys]) => <optgroup key={label} label={label}>
          {keys.map(key => <option key={key} value={key}>{heroScheduleFormats[key][0]}</option>)}
        </optgroup>)}
        <option value="custom">사용자 지정</option>
      </select>
    </label>
    {binding.preset === "custom" && <label style={field}>사용자 지정 일정 형식
      <textarea style={input} rows={2} maxLength={160} value={binding.format ?? ""} placeholder="[{YYYY}.{MM}.{DD} ][{HH}:{mm}]"
        onChange={event => update("format", event.target.value)} />
      <small>토큰은 중괄호로 표시합니다. 값이 없으면 대괄호로 묶은 문구를 생략합니다. {scheduleTokens.join(" · ")}</small>
    </label>}
  </>;
  return <>
    {select("연동 대상", "target", (heroNameTargets[kind] || []).map(key => [key, nameLabels[key]]))}
    {kind === "wedding" && select("이름 언어", "language", [["ko", "한글"], ["en", "영문"]])}
    {select("이름 표시 형식", "format", Object.entries(heroNameFormats))}
    {binding.language === "en" && kind === "wedding" && select("영문 대소문자", "casing", [["original", "원본"], ["upper", "대문자"], ["lower", "소문자"]])}
    {binding.target === "couple" && <label style={field}>두 사람 사이 구분 기호
      <textarea style={input} rows={2} maxLength={24} value={binding.separator ?? " & "}
        onChange={event => update("separator", event.target.value)} />
    </label>}
  </>;
}
