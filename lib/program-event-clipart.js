const categories = [
  { id: "kindergarten", label: "유치원 발표회", icons: [
    ["stage-curtain", "무대"],
    ["children-choir", "합창"],
    ["children-dance", "율동·댄스"],
    ["ballet-shoes", "발레"],
    ["grand-piano", "피아노"],
    ["musical-instruments", "악기 연주"],
    ["theater-masks", "연극"],
    ["certificate", "수료·시상"],
  ] },
  { id: "seminar", label: "설명회", icons: [
    ["podium", "연단"],
    ["presentation-screen", "발표 자료"],
    ["speaker", "발표·강연"],
    ["name-badge", "참가 등록"],
    ["guide-book", "안내 책자"],
    ["questions", "질의응답"],
    ["consultation", "상담"],
    ["handshake", "인사·교류"],
  ] },
  { id: "first-birthday", label: "돌잔치", icons: [
    ["hanbok", "한복"],
    ["dol-table", "돌상"],
    ["doljabi", "돌잡이"],
    ["thread-spool", "장수실"],
    ["lucky-pouch", "복주머니"],
    ["rice-cakes", "떡"],
    ["baby-shoes", "아기 신발"],
    ["growth-album", "성장 앨범"],
  ] },
  { id: "birthday", label: "생일", icons: [
    ["party-hat", "파티 모자"],
    ["birthday-candles", "생일 초"],
    ["cupcake", "컵케이크"],
    ["confetti-popper", "축하 폭죽"],
    ["party-bunting", "가랜드"],
    ["ring-toss", "고리 던지기"],
    ["candy", "사탕"],
    ["blowing-candles", "촛불 불기"],
  ] },
];

export const PROGRAM_EVENT_CLIPART_CATEGORIES = categories.map(({ id, label }) => ({ id, label }));
export const PROGRAM_EVENT_CLIPART = categories.flatMap(({ id: category, icons }) => icons.map(([key, label]) => {
  const id = `${category}-${key}`;
  return { id, label, category, src: `/program-clipart/${id}.webp` };
}));
export const PROGRAM_EVENT_CLIPART_BY_ID = new Map(PROGRAM_EVENT_CLIPART.map(icon => [icon.id, icon]));
