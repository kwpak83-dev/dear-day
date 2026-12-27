import { PROGRAM_EVENT_CLIPART } from "./program-event-clipart.js";

export const PROGRAM_LIMITS = { title: 80, itemTitle: 120, itemDescription: 200, items: 30, id: 80 };
export const PROGRAM_MODES = ["number", "time", "plain"];
export const PROGRAM_STYLES = ["card", "editorial"];
export const LEGACY_PROGRAM_ICON_IDS = ["rings","dress","suit","bouquet","flower","cake","champagne","camera","microphone","music","book","gift","balloons","dining","coffee","crown","star","heart","ribbon","airplane","church","leaf","tree","clock","car","host-script","officiant","officiant-book","groom-entry","bride-entry","couple-bow","vow-hands","declaration","parents-greeting","single-flower","applause","procession","grand-piano","violin","cello","classical-guitar","electric-guitar","saxophone","trumpet","flute","clarinet","french-horn","drum-set","harp","music-stand","conductor-baton","choir","music-notes","classical-ensemble","string-ensemble","wind-ensemble","band-ensemble","viola","double-bass","ukulele","pan-flute","oboe","bassoon","trombone","tuba","recorder","xylophone","marimba","timpani","tambourine","castanets","triangle","upright-piano","keyboard","organ","melodica","gayageum","haegeum","janggu","daegeum"];
export const PROGRAM_ICON_IDS = [...LEGACY_PROGRAM_ICON_IDS, ...PROGRAM_EVENT_CLIPART.map(({ id }) => id)];
const programIcon = value => typeof value === "string" && PROGRAM_ICON_IDS.includes(value) ? value : "";
export const PROGRAM_DEFAULTS = {
  wedding: { title: "식순 안내", items: [
    { title: "개식사", description: "하객 여러분을 안내하며 결혼식의 시작을 알립니다.", iconId: "host-script" },
    { title: "사회자 인사", description: "결혼식 사회를 맡은 사회자가 인사드립니다.", iconId: "microphone" },
    { title: "화촉 점화", description: "양가 어머님께서 축복의 촛불을 밝힙니다.", iconId: "star" },
    { title: "주례 소개", description: "예식을 진행해 주실 주례 선생님을 소개합니다.", iconId: "officiant-book" },
    { title: "신랑 입장", description: "신랑이 입장합니다. 큰 박수로 맞이해 주세요.", iconId: "groom-entry" },
    { title: "신부 입장", description: "신부가 입장합니다. 따뜻한 박수로 맞이해 주세요.", iconId: "bride-entry" },
    { title: "신랑·신부 맞절", description: "신랑과 신부가 서로에게 예를 갖춰 인사합니다.", iconId: "couple-bow" },
    { title: "혼인서약", description: "신랑과 신부가 서로를 향한 사랑과 약속을 전합니다.", iconId: "vow-hands" },
    { title: "성혼 선언문", description: "두 사람의 혼인이 이루어졌음을 선언합니다.", iconId: "declaration" },
    { title: "주례사", description: "두 사람의 앞날을 축복하는 주례 말씀이 이어집니다.", iconId: "officiant" },
    { title: "축사", description: "두 사람의 앞날을 축복하는 축하 말씀이 이어집니다.", iconId: "microphone" },
    { title: "축가", description: "두 사람의 결혼을 축하하는 노래가 이어집니다.", iconId: "music" },
    { title: "양가 부모님께 인사", description: "신랑과 신부가 양가 부모님께 감사의 인사를 드립니다.", iconId: "parents-greeting" },
    { title: "내빈께 인사", description: "신랑과 신부가 참석해 주신 하객 여러분께 감사의 인사를 드립니다.", iconId: "applause" },
    { title: "케이크 커팅", description: "두 사람의 앞날을 축복하며 케이크를 자릅니다.", iconId: "cake" },
    { title: "행진", description: "신랑과 신부가 새로운 출발을 알리며 함께 행진합니다.", iconId: "procession" },
  ] },
  first_birthday: { title: "잔치 순서", items: [{ title: "환영 인사", iconId: "ribbon" }, { title: "성장 영상", iconId: "camera" }, { title: "돌잡이", iconId: "crown" }, { title: "감사 인사", iconId: "heart" }] },
  birthday: { title: "파티 일정", items: [{ title: "환영 인사", iconId: "balloons" }, { title: "생일 축하", iconId: "gift" }, { title: "케이크 커팅", iconId: "cake" }, { title: "기념 촬영", iconId: "camera" }] },
  milestone_birthday: { title: "잔치 순서", items: [{ title: "개회 인사", iconId: "ribbon" }, { title: "축하 말씀", iconId: "microphone" }, { title: "감사 인사", iconId: "bouquet" }, { title: "기념 촬영", iconId: "camera" }] },
  gathering: { title: "행사 일정", items: [{ title: "참석자 안내", iconId: "clock" }, { title: "개회 인사", iconId: "microphone" }, { title: "주요 행사", iconId: "star" }, { title: "마무리 인사", iconId: "applause" }] },
  opening: { title: "오픈 일정", items: [{ title: "환영 인사", iconId: "balloons" }, { title: "오픈 기념식", iconId: "ribbon" }, { title: "공간 안내", iconId: "tree" }, { title: "기념 촬영", iconId: "camera" }] },
};
const record = value => value && typeof value === "object" && !Array.isArray(value);
const text = (value, max) => typeof value === "string" ? value.slice(0, max) : "";
const validTime = value => value === "" || (value.length === 5 && /^([01]\d|2[0-3]):[0-5]\d$/.test(value));

export function normalizeProgram(value) {
  const source = record(value) ? value : {};
  const used = new Set();
  const items = (Array.isArray(source.items) ? source.items : []).slice(0, PROGRAM_LIMITS.items).filter(record).map((item, index) => {
    let id = text(item.id, PROGRAM_LIMITS.id) || `program-item-${index + 1}`;
    let suffix = 0;
    while (used.has(id)) id = `program-item-${index + 1}-${++suffix}`;
    used.add(id);
    const time = text(item.time, 5);
    return { id, title: text(item.title, PROGRAM_LIMITS.itemTitle), description: text(item.description, PROGRAM_LIMITS.itemDescription), time: validTime(time) ? time : "", iconId: programIcon(item.iconId) };
  });
  return { enabled: source.enabled === true, title: text(source.title, PROGRAM_LIMITS.title), displayMode: PROGRAM_MODES.includes(source.displayMode) ? source.displayMode : "number", style: PROGRAM_STYLES.includes(source.style) ? source.style : "card", items };
}

// Examples are created only by an explicit OFF -> ON action, never on load/save.
export function toggleProgram(value, enabled, eventKind) {
  const program = normalizeProgram(value);
  if (!enabled || program.enabled || program.items.length || program.title) return { ...program, enabled };
  const defaults = PROGRAM_DEFAULTS[eventKind] || { title: "행사 일정", items: [] };
  return { ...program, enabled: true, title: defaults.title, items: defaults.items.map((item, index) => ({ id: `program-example-${index + 1}`, title: typeof item === "string" ? item : item.title, description: typeof item === "string" ? "" : item.description || "", time: "", iconId: typeof item === "string" ? "" : programIcon(item.iconId) })) };
}

// User defaults are snapshots, separate from the administrator's editable samples.
export function selectInvitationProgramSample(individual, common) {
  for (const value of [individual, common]) {
    const program = normalizeProgram(value);
    if (program.items.some(item => item.title.trim() || item.description.trim() || item.time || item.iconId)) return program;
  }
  return null;
}

export function invitationProgramDefault(eventKind, sample) {
  const empty = { ...normalizeProgram(), style: "editorial" };
  if (eventKind === "wedding") return toggleProgram(empty, true, eventKind);
  const program = selectInvitationProgramSample(sample, null) || empty;
  return { ...program, enabled: true, title: program.title.trim() ? program.title : (PROGRAM_DEFAULTS[eventKind]?.title || "행사 일정") };
}

// Existing saved invitations, including intentionally empty ones, are
// initialized. New drafts explicitly persist false until the first activation.
export function restoreInvitationProgramState(settings = {}) {
  return {
    program: normalizeProgram(settings?.program),
    programInitialized: settings?.programInitialized !== false,
    programDefaultTemplateKey: typeof settings?.programDefaultTemplateKey === "string"
      ? settings.programDefaultTemplateKey : settings?.completedTemplateKey || "",
  };
}

export function hasInitializedInvitationProgram(invitation) {
  const program = normalizeProgram(invitation?.program);
  return invitation?.programInitialized === true || program.enabled || Boolean(program.title) || program.items.length > 0;
}

export function invitationProgramTemplateKey(invitation, explicit = false) {
  return explicit ? invitation.completedTemplateKey || ""
    : invitation.programDefaultTemplateKey ?? invitation.completedTemplateKey ?? "";
}

export function editInvitationProgram(invitation, value) {
  const program = normalizeProgram(value);
  if (invitation.programInitialized === true && JSON.stringify(normalizeProgram(invitation.program)) === JSON.stringify(program)) return invitation;
  return { ...invitation, program, programInitialized: true };
}

export function applyInvitationProgramDefault(invitation, kind, templateKey, sample, explicit = false) {
  if (invitation.eventKind !== kind || (!explicit && hasInitializedInvitationProgram(invitation)) ||
      (explicit && invitationProgramTemplateKey(invitation, true) !== templateKey)) return invitation;
  return editInvitationProgram(invitation, invitationProgramDefault(kind, sample));
}

export function validateProgram(value) {
  if (value === undefined) return ""; // Legacy clients and invitations.
  if (!record(value) || typeof value.enabled !== "boolean" || typeof value.title !== "string" || value.title.length > PROGRAM_LIMITS.title || !PROGRAM_MODES.includes(value.displayMode) || (value.style !== undefined && !PROGRAM_STYLES.includes(value.style)) || !Array.isArray(value.items) || value.items.length > PROGRAM_LIMITS.items) return "식순·일정 설정을 확인해 주세요. 제목은 80자, 항목은 최대 30개입니다.";
  const ids = new Set();
  for (const item of value.items) {
    if (!record(item) || typeof item.id !== "string" || !item.id || item.id.length > PROGRAM_LIMITS.id || ids.has(item.id) || typeof item.title !== "string" || item.title.length > PROGRAM_LIMITS.itemTitle || (item.description !== undefined && (typeof item.description !== "string" || item.description.length > PROGRAM_LIMITS.itemDescription)) || typeof item.time !== "string" || !validTime(item.time) || (item.iconId !== undefined && (typeof item.iconId !== "string" || (item.iconId !== "" && !PROGRAM_ICON_IDS.includes(item.iconId))))) return "식순·일정 항목을 확인해 주세요. 항목 제목은 120자, 설명은 200자, 시간은 HH:mm 형식입니다.";
    ids.add(item.id);
  }
  return "";
}

// Read-only presentation: never seed examples or mutate saved/editor data.
export function getProgramPresentation(value, eventKind) {
  const items = (Array.isArray(value?.items) ? value.items : []).slice(0, PROGRAM_LIMITS.items).filter(item =>
    !validateProgram({ enabled: true, title: "", displayMode: "number", items: [item] }) && item.title.trim()
  );
  const program = normalizeProgram({ ...value, items });
  return {
    ...program,
    enabled: program.enabled && program.items.length > 0,
    title: program.title.trim() || PROGRAM_DEFAULTS[eventKind]?.title || "행사 일정",
    items: program.items.map(item => ({ ...item, title: item.title.trim() })),
  };
}
