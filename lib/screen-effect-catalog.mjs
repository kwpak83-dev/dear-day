// Screen effect IDs are persisted in template and invitation settings.
const legacyCategories = [
  ["nature","자연",[["blossom","벚꽃잎"],["cherry-petal-real","벚꽃잎 (리얼)"],["palm-leaf","종려나무 잎"],["green","초록 나뭇잎"],["autumn","가을 낙엽"],["autumn-maple","단풍잎 낙하"],["autumn-mixed","혼합 가을 낙엽"],["snow","솜눈"],["snowman","감성 눈사람"],["rose","장미 꽃잎"],["lavender","라벤더 꽃잎"],["daisy","데이지 꽃"],["ginkgo","은행잎"],["feather","하얀 깃털"],["butterfly","나비"],["blossom-flower","벚꽃 송이"],["blue-hydrangea","하늘색 수국잎"]]],
  ["party","파티",[["heart","하트"],["gold-confetti","골드 컨페티"],["gold-silver-confetti","골드·실버 믹스 컨페티"],["color-confetti","컬러 컨페티"],["balloon","파스텔 풍선"],["blue-balloon","하늘색 풍선"],["ribbon","리본"]]],
  ["cafe","카페",[["coffee-bean","커피콩"]]],
  ["light","빛",[["star","별빛"],["bubble","비눗방울"],["moon","초승달"]]],
  ["cinema","영화",[["popcorn","팝콘 낱알"]]],
  ["theme","테마",[["music","음표"]]],
];

const legacyUserOptions = [
  ["green","초록 나뭇잎"],
  ["autumn","가을 낙엽"],
  ["snow","눈송이"],
  ["snowman","감성 눈사람"],
  ["rose","장미 꽃잎"],
  ["cherry-petal-real","벚꽃잎 (리얼)"],
  ["palm-leaf","종려나무 잎"],
  ["lavender","라벤더 꽃잎"],
  ["daisy","데이지 꽃"],
  ["heart","하트"],
  ["color-confetti","컬러 컨페티"],
  ["gold-silver-confetti","골드·실버 믹스 컨페티"],
  ["balloon","파스텔 풍선"],
  ["bubble","비눗방울"],
  ["coffee-bean","커피콩"],
  ["popcorn","팝콘 낱알"],
];

// The fourth field is the image path for a single or ordered member IDs for a mix.
const newOptions = [
  ["closed-book","책","교육·레슨","/screen-effects/closed-book.webp"],
  ["pencil","연필","교육·레슨","/screen-effects/pencil.webp"],
  ["graduation-cap","학사모","교육·레슨","/screen-effects/graduation-cap.webp"],
  ["teddy-bear","곰인형","유치원 발표회","/screen-effects/teddy-bear.webp"],
  ["crayons","크레파스","유치원 발표회","/screen-effects/crayons.webp"],
  ["white-dove","하얀 비둘기","교회·예배","/screen-effects/white-dove.webp"],
  ["iced-coffee","아이스커피","카페·디저트","/screen-effects/iced-coffee.webp"],
  ["cake-slice","조각 케이크","카페·디저트","/screen-effects/cake-slice.webp"],
  ["donut","도넛","카페·디저트","/screen-effects/donut.webp"],
  ["macarons","마카롱","카페·디저트","/screen-effects/macarons.webp"],
  ["lipstick","립스틱","뷰티","/screen-effects/lipstick.webp"],
  ["nail-polish","네일폴리시","뷰티","/screen-effects/nail-polish.webp"],
  ["perfume","향수","뷰티","/screen-effects/perfume.webp"],
  ["judge-gavel","판사봉","법률·전문직","/screen-effects/judge-gavel.webp"],
  ["syringe","주사기","의료","/screen-effects/syringe.webp"],
  ["stethoscope","청진기","의료","/screen-effects/stethoscope.webp"],
  ["fork-knife","포크와 나이프","식당","/screen-effects/fork-knife.webp"],
  ["chef-hat","요리사 모자","식당","/screen-effects/chef-hat.webp"],
  ["dumbbell","아령","운동·웰니스","/screen-effects/dumbbell.webp"],
  ["yoga-mat","요가매트","운동·웰니스","/screen-effects/yoga-mat.webp"],
  ["pilates-ring","필라테스 링","운동·웰니스","/screen-effects/pilates-ring.webp"],
  ["water-bottle","물병","운동·웰니스","/screen-effects/water-bottle.webp"],
  ["banknotes","지폐","돌잡이","/screen-effects/banknotes.webp"],
  ["soccer-ball","축구공","돌잡이","/screen-effects/soccer-ball.webp"],
  ["book","펼쳐진 책","교육·레슨","/program-clipart/book.svg"],
  ["seminar-idea-lightbulb","전구","강연·세미나","/program-clipart/seminar-idea-lightbulb.webp"],
  ["seminar-questions","말풍선","강연·세미나","/program-clipart/seminar-questions.webp"],
  ["microphone","마이크","음악·공연","/program-clipart/microphone.svg"],
  ["grand-piano","피아노","음악·공연","/program-clipart/grand-piano.svg"],
  ["violin","바이올린","음악·공연","/program-clipart/violin.svg"],
  ["church-cross","십자가","교회·예배","/program-clipart/church-cross.webp"],
  ["coffee","커피잔","카페·디저트","/program-clipart/coffee.svg"],
  ["professional-justice-scales","법률 저울","법률·전문직","/program-clipart/professional-justice-scales.webp"],
  ["professional-medical-cross","의료 십자가","의료","/program-clipart/professional-medical-cross.webp"],
  ["first-birthday-thread-spool","실타래","돌잡이","/program-clipart/first-birthday-thread-spool.webp"],
  ["dessert-party","디저트 파티","혼합",["cake-slice","macarons","donut"]],
  ["coffee-time","커피 타임","혼합",["coffee-bean","coffee","iced-coffee"]],
  ["music-melody","음악의 선율","혼합",["music","grand-piano","violin"]],
  ["beauty-time","뷰티 타임","혼합",["lipstick","perfume","nail-polish"]],
  ["health-time","헬스 타임","혼합",["dumbbell","yoga-mat","water-bottle"]],
  ["happy-classroom","즐거운 교실","혼합",["closed-book","pencil","crayons"]],
  ["lucky-doljabi","행운의 돌잡이","혼합",["first-birthday-thread-spool","banknotes","microphone","stethoscope","judge-gavel","pencil","soccer-ball"]],
];

const legacyAutumnMembers = [
  "/screen-effects/autumn-maple.svg",
  "/screen-effects/autumn-mixed-ginkgo.svg",
  "/screen-effects/autumn-mixed-brown.svg",
];

const legacyImages = {
  "blue-balloon": "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='none'%3E%3Cpath d='M32 8C19 8 14 19 17 32c2 8 9 14 15 17 7-4 13-10 15-18 3-13-3-23-15-23Z' fill='%23b9dff2'/%3E%3Cpath d='m32 49-4 5h8Z' fill='%238fc5df'/%3E%3Cpath d='M32 54q-6 4 0 8' stroke='%2391aebc' stroke-width='1.5' fill='none'/%3E%3Cellipse cx='24' cy='23' rx='3' ry='8' transform='rotate(25 24 23)' fill='%23e8f7ff' opacity='.75'/%3E%3C/svg%3E",
  "cherry-petal-real": "/screen-effects/cherry-petal-real.webp",
};

const legacyUserLabels = new Map(legacyUserOptions);
const legacyEntries = legacyCategories.flatMap(([category, , options]) => options.map(([id, label]) => ({
  id, label, category, adminVisible: true, userVisible: legacyUserLabels.has(id),
  type: id === "autumn-mixed" ? "mixed" : "single",
  paths: id === "autumn-mixed" ? legacyAutumnMembers : [legacyImages[id] ?? "/screen-effects/" + id + ".svg"],
})));
const singlePaths = new Map([
  ...legacyEntries.filter(entry => entry.type === "single").map(entry => [entry.id, entry.paths[0]]),
  ...newOptions.filter(([, , , image]) => typeof image === "string").map(([id, , , path]) => [id, path]),
]);
const newEntries = newOptions.map(([id, label, category, image]) => ({
  id, label, category, adminVisible: true, userVisible: true,
  type: Array.isArray(image) ? "mixed" : "single",
  paths: Array.isArray(image) ? image.map(member => singlePaths.get(member)) : [image],
}));
const ornaments = new Map([...legacyEntries, ...newEntries].map(entry => [entry.id, entry]));
export const getScreenOrnament = id => ornaments.get(id);

const newOptionsByCategory = new Map();
for (const entry of newEntries) {
  if (!newOptionsByCategory.has(entry.category)) newOptionsByCategory.set(entry.category, []);
  newOptionsByCategory.get(entry.category).push(entry);
}
export const ADMIN_SCREEN_ORNAMENT_CATEGORIES = [
  ...legacyCategories,
  ...Array.from(newOptionsByCategory, ([category, entries]) => [
    "new-" + category, "신규 · " + category, entries.map(({ id, label }) => [id, label]),
  ]),
];
export const USER_SCREEN_ORNAMENT_GROUPS = [
  ["기존 장식", legacyUserOptions],
  ...Array.from(newOptionsByCategory, ([category, entries]) => [
    "신규 · " + category, entries.map(({ id, label }) => [id, label]),
  ]),
];

export const SCREEN_EFFECT_MOTIONS = [
  ["fall","낙하"],
  ["flutter","흩날림"],
  ["sparkle","반짝임"],
  ["rise","상승"],
  ["float","부유"],
];
const motionIds = new Set(SCREEN_EFFECT_MOTIONS.map(([id]) => id));
export const isScreenEffectMotion = motion => motionIds.has(motion);
export const resolveScreenEffectMotion = motion => isScreenEffectMotion(motion) ? motion : "fall";

const userDefaults = { motion: "fall", count: 12, minSize: 18, maxSize: 24, minDuration: 20, maxDuration: 25, sway: 40, rotate: true, opacity: 0.8 };
const legacyBlossom = { ornament: "blossom", motion: "flutter", count: 10, minSize: 14, maxSize: 28, minDuration: 10, maxDuration: 18, sway: 35, rotate: true, opacity: 0.75 };

export function getScreenEffectMode(invitation) {
  return invitation.screenEffectMode || (invitation.petalEffectEnabled === true ? "legacy-blossom" : "none");
}

export function resolveUserScreenOrnament(id) {
  return getScreenOrnament(id)?.userVisible ? id : "green";
}

export function resolveInvitationScreenEffect(invitation, templateEffect) {
  switch (getScreenEffectMode(invitation)) {
    case "background": return templateEffect;
    case "user": return { ...userDefaults, ...templateEffect, ornament: resolveUserScreenOrnament(invitation.userScreenEffectOrnament) };
    case "legacy-blossom": return legacyBlossom;
    default: return null;
  }
}
