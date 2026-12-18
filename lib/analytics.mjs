export const DEFAULT_CHANNELS = [
  { id: "naver-blog", label: "네이버 블로그", url: "https://blog.naver.com/leebbohappy", utm: "dearday_blog" },
  { id: "naver-mobile-blog", label: "모바일 블로그", url: "https://m.blog.naver.com/leebbohappy", utm: "dearday_mobile_blog" },
  { id: "smartstore", label: "스마트스토어", url: "https://smartstore.naver.com/deardayinvite", utm: "dearday_store" },
  { id: "instagram", label: "인스타그램", url: "", utm: "instagram" },
  { id: "naver-ad", label: "네이버 검색광고", url: "", utm: "naver_ad" },
  { id: "naver-search", label: "네이버 검색", url: "", utm: "naver" },
  { id: "google-search", label: "구글 검색", url: "", utm: "google" },
];
const parse = value => { try { return new URL(value); } catch { return null; } };
const lower = value => typeof value === "string" ? value.trim().toLowerCase() : "";
export const isBot = agent => !agent || /bot|crawler|spider|preview|slurp|headless|facebookexternalhit|kakaotalk-scrap|curl|wget/i.test(agent);
export function classifySource({ source, medium, referrer }, channels = DEFAULT_CHANNELS) {
  const ref = parse(referrer);
  const utm = lower(source);
  if (utm === "naver" && /^(cpc|ppc|paid|paid_search)$/.test(lower(medium))) return "naver-ad";
  if (utm) return channels.find(row => lower(row.utm) === utm)?.id || "other-external";
  if (ref && /^(www\.)?dearday\.kr$/.test(ref.hostname)) return "direct";
  if (!ref) return "direct";
  for (const channel of channels) {
    const target = parse(channel.url);
    const path = target?.pathname.replace(/\/$/, "");
    if (target && target.hostname === ref.hostname &&
      (!path || ref.pathname === path || ref.pathname.startsWith(path + "/"))) return channel.id;
  }
  if (/(^|\.)instagram\.com$/.test(ref.hostname)) return "instagram";
  if (/^(m\.)?search\.naver\.com$/.test(ref.hostname)) return "naver-search";
  if (/(^|\.)google\.(com|co\.kr|kr)$/.test(ref.hostname)) return "google-search";
  return "other-external";
}
export function validChannels(channels) {
  return Array.isArray(channels) && channels.length === DEFAULT_CHANNELS.length &&
    DEFAULT_CHANNELS.every((original, index) => {
      const row = channels[index];
      if (row?.id !== original.id || row.label !== original.label || typeof row.utm !== "string" ||
        !/^[a-z0-9_-]{0,80}$/i.test(row.utm) || typeof row.url !== "string" || row.url.length > 500) return false;
      if (!row.url) return true;
      const parsed = parse(row.url);
      return parsed?.protocol === "https:" && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
    }) && new Set(channels.map(r => lower(r.utm)).filter(Boolean)).size === channels.filter(r => r.utm).length;
}
export function kstDay(date = new Date()) { return new Date(date.getTime() + 9 * 3600000).toISOString().slice(0, 10); }
export function validDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
