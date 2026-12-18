import { kstDay } from "./analytics.mjs";

export const INVITATION_PAGE_SIZE = 50;
const number = value => Number(value) || 0;
export const shareClicks = row => number(row.kakao) + number(row.copies);
const publishedTime = row => Date.parse(row.published_at) || 0;

export function sortInvitations(rows, sort) {
  const metric = row => sort === "published" ? publishedTime(row) : sort === "shares" ? shareClicks(row) : number(row[sort]);
  return [...rows].sort((a,b) => metric(b)-metric(a) || publishedTime(b)-publishedTime(a) || String(a.id).localeCompare(String(b.id)));
}

export function rankTemplates(rows, from, to) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.template || "";
    const group = groups.get(key) || { template:key, name:row.template_name || "미지정 / 이전 템플릿", published:0, views:0, kakao:0, copies:0 };
    const day = row.published_at ? kstDay(new Date(row.published_at)) : "";
    if (day && (!from || day>=from) && day<=to) group.published++;
    group.views += number(row.views);
    group.kakao += number(row.kakao);
    group.copies += number(row.copies);
    groups.set(key,group);
  }
  return [...groups.values()].sort((a,b)=>b.published-a.published || b.views-a.views || a.name.localeCompare(b.name,"ko"));
}

export function creditBreakdown(rows) {
  const categories = Object.fromEntries(["smartstore","admin","review","other"].map(key=>[key,{grant:0,spend:0}]));
  for (const row of rows) {
    if (!["grant","spend"].includes(row.action)) continue;
    const grant = row.grant;
    const key = grant?.source==="smartstore" ? "smartstore" : grant?.source==="admin" ? "admin"
      : grant?.source==="promotion" && grant.reason==="리뷰 이벤트" ? "review" : "other";
    categories[key][row.action] += row.action==="spend" ? -number(row.amount) : number(row.amount);
  }
  return categories;
}

export function apiUsageSummary(calls, limit, reserve) {
  return { calls, limit, reserve, percent:limit>0?calls/limit*100:0, remaining:Math.max(0,limit-calls), generalRemaining:Math.max(0,limit-reserve-calls) };
}

export function dailyChartRows(rows, from, to, maxDays=31) {
  const byDay = new Map(rows.map(row=>[row.day,row]));
  const start = Math.max(from ? Date.parse(from+"T00:00:00Z") : -Infinity, Date.parse(to+"T00:00:00Z")-(maxDays-1)*86400000);
  const end = Date.parse(to+"T00:00:00Z");
  const result=[];
  for(let time=start;time<=end;time+=86400000){
    const day=new Date(time).toISOString().slice(0,10);
    result.push(byDay.get(day)||{day,metrics:{}});
  }
  return result;
}

export function trackingLink(destination, source, medium, campaign) {
  try {
    const url=new URL(destination,"https://dearday.kr");
    if(url.protocol!=="https:"||!["dearday.kr","www.dearday.kr"].includes(url.hostname)||url.port||url.username||url.password||!source.trim())return "";
    if(!["/","/create","/templates"].includes(url.pathname)&&!url.pathname.startsWith("/templates/"))return "";
    url.searchParams.set("utm_source",source.trim());
    if(medium.trim())url.searchParams.set("utm_medium",medium.trim());else url.searchParams.delete("utm_medium");
    if(campaign.trim())url.searchParams.set("utm_campaign",campaign.trim());else url.searchParams.delete("utm_campaign");
    return url.href;
  } catch { return ""; }
}
