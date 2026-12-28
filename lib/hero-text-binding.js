const string = (value, limit = 200) => typeof value === "string" ? value.slice(0, limit) : "";
const clean = value => string(value).trim();
const own = (value, key) => Boolean(value && Object.hasOwn(value, key));
const roles = ["groom", "bride"];
const legacySources = ["custom", "title", "name", "full_name", "event_title", "event_subtitle", "venue_detail", "parent1", "parent2", "schedule", "venue"];
export const normalizeLegacyHeroTextSource = source => legacySources.includes(source) ? source : "custom";
export const heroNameTargets = {
  wedding: ["groom", "bride", "couple"],
  first_birthday: ["childName", "parent1Name", "parent2Name"],
  birthday: ["person1Name", "hostName"],
  milestone_birthday: ["person1Name", "hostName"],
  gathering: ["person1Name", "hostName"],
  opening: ["person1Name", "hostName"],
};
export const heroNameFormats = {
  full: "성 + 이름", reverse: "이름 + 성", lines: "성 + 이름 줄바꿈", last: "성만",
  first: "이름만", initials: "이니셜", characters: "글자별 줄바꿈",
};
export const heroScheduleFormats = {
  classic: ["2026. 12. 05 SAT", "{YYYY}. {MM}. {DD} {EEE}"],
  english: ["DEC 05, 2026", "{MMM} {DD}, {YYYY}"],
  long: ["December 5, 2026", "{MMMM} {D}, {YYYY}"],
  weekdayTime: ["SAT, 2PM", "[{EEE}, ][{h}[{:mm}]{A}]"],
  numeric: ["2026.12.05 14:00", "[{YYYY}.{MM}.{DD} ][{HH}:{mm}]"],
  korean: ["2026년 12월 5일 토요일 오후 2시", "[{YYYY}년 {M}월 {D}일 {요일} ][{오전오후} {h}시[ {분}분]]"],
  koreanNoYear: ["12월 5일 토요일 오후 2시", "[{M}월 {D}일 {요일} ][{오전오후} {h}시[ {분}분]]"],
  koreanShort: ["12월 5일, 오후 2시", "[{M}월 {D}일][, {오전오후} {h}시[ {분}분]]"],
  compactWeekdayTime: ["12.05 SAT 2PM", "[{MM}.{DD} {EEE} ][{h}[{:mm}]{A}]"],
  compactEnglishTime: ["DEC 05 2PM", "[{MMM} {DD} ][{h}[{:mm}]{A}]"],
  compactEnglishWeekdayTime: ["DEC 05 SAT 2PM", "[{MMM} {DD} {EEE} ][{h}[{:mm}]{A}]"],
  compactNumericTime: ["12.05 (SAT) 14:00", "[{MM}.{DD} ({EEE}) ][{HH}:{mm}]"],
  longUpperTime: ["DECEMBER 5, 2PM", "[{MMMM_UPPER} {D}][, {h}[{:mm}]{A}]"],
  fullWeekdayTime: ["2026.12.05 SAT 2PM", "[{YYYY}.{MM}.{DD} {EEE} ][{h}[{:mm}]{A}]"],
  koreanCompactWeekday: ["12.05 (토) 오후 2시", "[{MM}.{DD} ({요일짧게}) ][{오전오후} {h}시[ {분}분]]"],
  koreanMonthWeekday: ["12월 5일 (토) 오후 2시", "[{M}월 {D}일 ({요일짧게}) ][{오전오후} {h}시[ {분}분]]"],
  compactWeekdayLines: ["12.05 / SAT 2PM (두 줄)", "[{MM}.{DD}\n][{EEE} ][{h}[{:mm}]{A}]"],
  englishWeekdayLines: ["DEC 05 / SATURDAY · 2PM (두 줄)", "[{MMM} {DD}\n][{EEEE_UPPER}][{일정구분}][{h}[{:mm}]{A}]"],
  date: ["날짜만", "{YYYY}.{MM}.{DD}"],
  time: ["시간만", "{HH}:{mm}"],
  weekday: ["요일만", "{요일}"],
  yearOnly: ["연도만 · 2026","{YYYY}"],
  monthOnly: ["월만 · 12","{MM}"],
  dayOnly: ["일만 · 05","{DD}"],
  monthDay: ["12.05","{MM}.{DD}"],
  monthDaySlash: ["12/05","{MM}/{DD}"],
  monthDayLines: ["12 / 05 (두 줄)","{MM}\n{DD}"],
  monthEnglishShort: ["DEC","{MMM}"],
  monthEnglishLong: ["December","{MMMM}"],
  weekdayEnglishShort: ["SAT","{EEE}"],
  weekdayEnglishLong: ["Saturday","{EEEE}"],
  weekdayEnglishUpper: ["SATURDAY","{EEEE_UPPER}"],
  englishMonthDay: ["DEC 05","{MMM} {DD}"],
  englishDayMonth: ["05 DEC","{DD} {MMM}"],
  englishTime: ["2PM","{h}[{:mm}]{A}"],
  englishTimeSpaced: ["2 PM","{h}[{:mm}] {A}"],
  monthDayWeekday: ["12.05 SAT","{MM}.{DD} {EEE}"],
  monthDayTime: ["12.05 2PM","[{MM}.{DD} ][{h}[{:mm}]{A}]"],
  englishMonthDayWeekday: ["DEC 05 SAT","{MMM} {DD} {EEE}"],
  dateSlash: ["2026/12/05","{YYYY}/{MM}/{DD}"],
  yearMonthDayLines: ["2026 / 12.05 (두 줄)","{YYYY}\n{MM}.{DD}"],
  koreanDateMonthDay: ["12월 5일", "{M}월 {D}일"],
  koreanDateWeekday: ["12월 5일 토요일", "{M}월 {D}일 {요일}"],
  koreanDateShortWeekday: ["12월 5일 (토)", "{M}월 {D}일 ({요일짧게})"],
  numericDateKoreanWeekday: ["12.05 (토)", "{MM}.{DD} ({요일짧게})"],
  koreanDateYear: ["2026년 12월 5일", "{YYYY}년 {M}월 {D}일"],
  koreanDateYearWeekday: ["2026년 12월 5일 토요일", "{YYYY}년 {M}월 {D}일 {요일}"],
  englishMonthDayWeekdayUpper: ["DEC 05 SATURDAY", "{MMM} {DD} {EEEE_UPPER}"],
  englishMonthDayWeekdayLong: ["December 5, Saturday", "{MMMM} {D}, {EEEE}"],
};
export const heroScheduleGroups = [
  [
    "날짜·시간 조합",
    [
      "numeric",
      "korean",
      "koreanNoYear",
      "koreanShort",
      "compactWeekdayTime",
      "compactEnglishTime",
      "compactEnglishWeekdayTime",
      "compactNumericTime",
      "longUpperTime",
      "fullWeekdayTime",
      "koreanCompactWeekday",
      "koreanMonthWeekday",
      "compactWeekdayLines",
      "englishWeekdayLines",
      "monthDayTime"
    ]
  ],
  [
    "날짜 단독",
    [
      "classic",
      "english",
      "long",
      "date",
      "monthDay",
      "monthDaySlash",
      "monthDayLines",
      "englishMonthDay",
      "englishDayMonth",
      "monthDayWeekday",
      "englishMonthDayWeekday",
      "dateSlash",
      "yearMonthDayLines",
      "koreanDateMonthDay",
      "koreanDateWeekday",
      "koreanDateShortWeekday",
      "numericDateKoreanWeekday",
      "koreanDateYear",
      "koreanDateYearWeekday",
      "englishMonthDayWeekdayUpper",
      "englishMonthDayWeekdayLong"
    ]
  ],
  [
    "연도·월·일 개별",
    [
      "yearOnly",
      "monthOnly",
      "dayOnly",
      "monthEnglishShort",
      "monthEnglishLong"
    ]
  ],
  [
    "요일·시간",
    [
      "weekdayTime",
      "time",
      "weekday",
      "weekdayEnglishShort",
      "weekdayEnglishLong",
      "weekdayEnglishUpper",
      "englishTime",
      "englishTimeSpaced"
    ]
  ]
];
export const heroFieldTargets = {
  eventTitle: "행사 제목", eventSubtitle: "행사 부제목·슬로건", hostName: "주최자 이름",
  venue: "장소명", venueAddress: "기본주소", venueDetail: "상세주소", birthDate: "생년월일",
  venueWithDetail: "장소명 + 상세주소",
};
const allowedFieldKinds = {
  eventTitle: ["birthday", "milestone_birthday", "gathering", "opening"],
  eventSubtitle: ["gathering", "opening"], hostName: ["birthday", "milestone_birthday", "gathering", "opening"],
  birthDate: ["first_birthday"],
};
export const heroFieldsFor = kind => Object.keys(heroFieldTargets).filter(key => !allowedFieldKinds[key] || allowedFieldKinds[key].includes(kind));
export const scheduleTokens = "YYYY MM M DD D MMM MMMM MMMM_UPPER EEE EEEE EEEE_UPPER 요일 요일짧게 HH H hh h mm A a 오전오후 분 :mm 일정구분".split(" ");

function parseFormat(format) {
  let depth = 0;
  let end = 0;
  const parts = Array.from(format.matchAll(/\{([^{}]+)\}|[\[\]]|[^{}\[\]]+/gu));
  for (const part of parts) {
    if (part.index !== end || (part[1] && !scheduleTokens.includes(part[1]))) return null;
    end += part[0].length;
    if (part[0] === "[") depth++;
    if (part[0] === "]") depth--;
    if (depth < 0 || depth > 2) return null;
  }
  return depth === 0 && end === format.length && parts.some(part => part[1]) ? parts : null;
}

export function normalizeHeroBinding(binding) {
  if (binding?.type === "name" && Object.values(heroNameTargets).some(list => list.includes(binding.target))) {
    return { type: "name", target: binding.target, language: binding.language === "en" && heroNameTargets.wedding.includes(binding.target) ? "en" : "ko",
      format: own(heroNameFormats, binding.format) ? binding.format : "full", separator: typeof binding.separator === "string" ? string(binding.separator, 24) : " & ",
      casing: ["upper", "lower"].includes(binding.casing) ? binding.casing : "original" };
  }
  if (binding?.type === "field" && own(heroFieldTargets, binding.target)) return { type: "field", target: binding.target };
  if (binding?.type === "schedule") {
    if (own(heroScheduleFormats, binding.preset)) return { type: "schedule", preset: binding.preset };
    if (binding.preset === "custom" && typeof binding.format === "string" && binding.format.length <= 160 && parseFormat(binding.format)) {
      return { type: "schedule", preset: "custom", format: binding.format };
    }
  }
  return null;
}

export function normalizeHeroEnglishNames(value) {
  return roles.reduce((result, role) => {
    const fields = Object.fromEntries(["lastName", "firstName"].filter(part => own(value?.[role], part) && typeof value[role][part] === "string").map(part => [part, string(value[role][part], 80)]));
    if (Object.keys(fields).length) result[role] = fields;
    return result;
  }, {});
}

export function heroEnglishRoles(layers, overrides = {}) {
  const used = new Set();
  for (const layer of layers || []) {
    const binding = normalizeHeroBinding(layer.binding);
    if ((overrides[layer.id]?.visible ?? layer.visible) === false || binding?.type !== "name" || binding.language !== "en") continue;
    for (const role of binding.target === "couple" ? roles : [binding.target]) used.add(role);
  }
  return roles.filter(role => used.has(role));
}

function formatName(invitation, role, binding) {
  const english = binding.language === "en";
  const parts = english ? invitation.heroEnglishNames?.[role] : {
    lastName: invitation[role + "LastName"], firstName: invitation[role + "FirstName"],
  };
  const last = clean(parts?.lastName), first = clean(parts?.firstName);
  const legacy = !english && !last && !first ? clean(invitation[role]) : "";
  const join = (parts, separator) => parts.filter(Boolean).join(separator);
  const words = [last, first || legacy];
  let text;
  switch (binding.format) {
    case "last": text = last; break;
    case "first": text = first || legacy; break;
    case "reverse": text = join([...words].reverse(), " "); break;
    case "lines": text = join(words, "\n"); break;
    case "characters": text = Array.from(join(words, "").replace(/\s/gu, "")).join("\n"); break;
    case "initials": text = words.flatMap(word => word.split(/\s+/u)).map(word => Array.from(word)[0] || "").filter(Boolean).join(english ? "." : ""); break;
    default: text = join(words, english ? " " : "");
  }
  return binding.casing === "upper" && english ? text.toUpperCase() : binding.casing === "lower" && english ? text.toLowerCase() : text;
}

export function formatHeroSchedule(date, time, format) {
  const parts = parseFormat(format);
  if (!parts) return "";
  const values = Object.create(null);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  if (match) {
    const [year, month, day] = match.slice(1).map(Number);
    const utc = new Date(match[0] + "T00:00:00Z");
    if (year > 0 && utc.getUTCFullYear() === year && utc.getUTCMonth() + 1 === month && utc.getUTCDate() === day) {
      const dayIndex = utc.getUTCDay();
      const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(utc);
      const weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dayIndex];
      Object.assign(values, { YYYY: match[1], MM: match[2], M: month, DD: match[3], D: day,
        MMM: monthName.slice(0, 3).toUpperCase(), MMMM: monthName, MMMM_UPPER: monthName.toUpperCase(), EEE: weekday.slice(0, 3).toUpperCase(), EEEE: weekday, EEEE_UPPER: weekday.toUpperCase(), 요일짧게: "일월화수목금토"[dayIndex],
        요일: "일월화수목금토"[dayIndex] + "요일" });
    }
  }
  const clock = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time || "");
  if (clock) {
    const hour = Number(clock[1]), minute = Number(clock[2]), h = hour % 12 || 12;
    Object.assign(values, { HH: clock[1], H: hour, h, hh: String(h).padStart(2, "0"), mm: clock[2],
      A: hour < 12 ? "AM" : "PM", a: hour < 12 ? "am" : "pm", 오전오후: hour < 12 ? "오전" : "오후",
      ...(minute && { 분: minute, ":mm": ":" + clock[2] }) });
  }
  if (own(values, "YYYY") && own(values, "HH")) values.일정구분 = " · ";
  const stack = [{ text: "", missing: false }];
  for (const [part, token] of parts) {
    const current = stack.at(-1);
    if (part === "[") stack.push({ text: "", missing: false });
    else if (part === "]") {
      const group = stack.pop();
      if (!group.missing) stack.at(-1).text += group.text;
    } else if (token && !own(values, token)) current.missing = true;
    else current.text += token ? String(values[token]) : part;
  }
  return stack[0].missing ? "" : stack[0].text.trim().replace(/^,\s*|,\s*$/gu, "");
}

export function resolveHeroText(layer, presentation = {}) {
  const { heroTextContext = {}, eventKind } = presentation;
  const { invitation = {}, fields = {}, allowDemo = true } = heroTextContext;
  const binding = normalizeHeroBinding(layer.binding);
  if (!binding) {
    const keys = { name: "heroName", full_name: "heroFullName", event_title: "heroEventTitle",
      event_subtitle: "heroEventSubtitle", parent1: "heroParent1", parent2: "heroParent2", host: "heroHostName",
      note: "note", schedule: "heroSchedule", venue: "venue", venue_detail: "addressDetail" };
    if (layer.source === "title") return presentation.heroTitle || presentation.title || "";
    return own(keys, layer.source) ? presentation[keys[layer.source]] || "" : layer.text || "";
  }

  const direct = readHeroDirectText(invitation, layer);
  if (direct !== undefined) return direct;
  const hidden = key => fields[key]?.state === "none";
  let value = "";
  if (binding.type === "name") {
    const target = binding.target;
    if (!heroNameTargets[eventKind]?.includes(target)) return "";
    if (hidden(target === "hostName" ? "host" : target.startsWith("parent") ? "host" : "subject")) return "";
    const targets = target === "couple" ? roles : [target];
    value = targets.map(role => formatName(invitation, role, binding)).filter(Boolean).join(binding.separator);
  } else if (binding.type === "schedule") {
    if (hidden("schedule")) return "";
    value = formatHeroSchedule(presentation.eventDate, presentation.eventTime,
      binding.preset === "custom" ? binding.format : heroScheduleFormats[binding.preset][1]);
  } else {
    const target = binding.target;
    if (!heroFieldsFor(eventKind).includes(target)) return "";
    const matrix = { eventTitle: "event_title", eventSubtitle: "event_subtitle", hostName: "host", birthDate: "subject" };
    if (hidden(matrix[target] || "venue")) return "";
    if (target === "venueWithDetail") {
      return [invitation.venue, invitation.venueDetail]
        .map(part => clean(part).replace(/\s+/gu, " "))
        .filter(Boolean)
        .join(" ");
    }
    value = clean(invitation[target]);
  }
  return value || (allowDemo ? layer.text || "" : "");
}

export function normalizeHeroBoundOverrides(value) {
  const entries = item => item && typeof item === "object" && !Array.isArray(item) ? Object.entries(item) : [];
  const keyAllowed = key => /^[a-zA-Z0-9_-]{1,100}$/.test(key) && !["__proto__", "constructor", "prototype"].includes(key);
  return Object.fromEntries(entries(value).filter(([key]) => keyAllowed(key)).slice(0, 30).map(([key, layers]) => [
    key, Object.fromEntries(entries(layers).filter(([id, text]) => keyAllowed(id) && typeof text === "string")
      .slice(0, 12).map(([id, text]) => [id, text.slice(0, 200)])),
  ]));
}

export function mergeHeroEnglishNames(common, individual) {
  const base = normalizeHeroEnglishNames(common);
  const own = normalizeHeroEnglishNames(individual);
  return Object.fromEntries(roles.filter(role => base[role] || own[role]).map(role => [
    role, { ...base[role], ...own[role] },
  ]));
}

export function editHeroEnglishName(value, role, field, text) {
  const fields = { ...value?.[role] };
  if (text === undefined) delete fields[field];
  else fields[field] = text;
  return normalizeHeroEnglishNames({ ...value, [role]: fields });
}

export function readHeroDirectText(invitation, layer) {
  const direct = invitation.heroBoundTextOverrides?.[invitation.heroPresetId];
  if (own(direct, layer.id) && typeof direct[layer.id] === "string") return direct[layer.id];
  if (normalizeLegacyHeroTextSource(layer.source) === "custom" && own(invitation.heroTextOverrides, layer.id)
      && typeof invitation.heroTextOverrides[layer.id] === "string") return invitation.heroTextOverrides[layer.id];
  return undefined;
}

export function activeHeroLayerOverrides(invitation) {
  return !invitation.heroLayerOverridesPresetId || invitation.heroLayerOverridesPresetId === invitation.heroPresetId
    ? invitation.heroLayerOverrides || {} : {};
}

export function composeHeroTextLayers(layers, invitation) {
  const styleOverrides = activeHeroLayerOverrides(invitation);
  const base = Array.isArray(layers) ? layers : [];
  const extras = Array.isArray(invitation.heroExtraTextLayers) ? invitation.heroExtraTextLayers.slice(0, 20) : [];
  return [...base, ...extras.map(layer => ({ ...layer, binding: undefined }))].map(layer => {
    const binding = normalizeHeroBinding(layer.binding);
    const text = invitation.heroTextOverrides?.[layer.id];
    return { ...layer, ...styleOverrides[layer.id], id: layer.id, source: layer.source,
      binding, textWidthEnabled: layer.textWidthEnabled, textWidthPercent: layer.textWidthPercent,
      text: !binding && typeof text === "string" ? text.slice(0, 200) : layer.text };
  });
}
