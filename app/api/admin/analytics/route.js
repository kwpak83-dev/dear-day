import { authenticateInquiry, inquiryJson as json } from "../../../../lib/inquiry-auth.js";
import { DEFAULT_CHANNELS, kstDay, validChannels, validDay } from "../../../../lib/analytics.mjs";
import { creditBreakdown, INVITATION_PAGE_SIZE, rankTemplates, sortInvitations } from "../../../../lib/admin-analytics-display.mjs";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const nativeSorts = ["views","visitors","kakao","copies"];
const scopes = ["overview","conversion","sales","templates","invitations","costs","detail"];
export const maxDuration = 60;

async function allInvitations(db, args, first) {
  const count=Number(first.invitationCount);
  const pages=Math.ceil(count/INVITATION_PAGE_SIZE);
  if(!Number.isSafeInteger(count)||count<0||pages>10000)throw Error("INVITATION_REPORT_RANGE");
  const rows=[...first.invitations];
  for(let page=2;page<=pages;page+=4){
    const results=await Promise.all(Array.from({length:Math.min(4,pages-page+1)},(_,index)=>db.rpc("admin_analytics_report",{...args,p_page:page+index})));
    for(const result of results){
      if(result.error||Number(result.data?.invitationCount)!==count)throw Error("INVITATION_REPORT_CHANGED");
      rows.push(...result.data.invitations);
    }
  }
  const unique=new Map(rows.map(row=>[row.id,row]));
  if(unique.size!==count)throw Error("INVITATION_REPORT_CHANGED");
  return [...unique.values()];
}

async function creditRows(db, from, to) {
  const rows=[];
  const end=new Date(Date.parse(to+"T00:00:00+09:00")+86400000).toISOString();
  for(let offset=0;;offset+=500){
    let query=db.from("credit_ledger").select("id,action,amount,grant:credit_grants(source,reason)")
      .in("action",["grant","spend"]).lt("created_at",end).order("id").range(offset,offset+499);
    if(from)query=query.gte("created_at",from+"T00:00:00+09:00");
    const {data,error}=await query;
    if(error)throw Error("CREDIT_REPORT");
    rows.push(...data);
    if(data.length<500)return rows;
  }
}

async function fillMemberNames(db, rows) {
  const missing=row=>!row.member||row.member==="이름 없음";
  const ids=[...new Set(rows.filter(row=>missing(row) && uuid.test(row.owner_id)).map(row=>row.owner_id))];
  const names=new Map();
  for(let offset=0;offset<ids.length;offset+=5){
    await Promise.all(ids.slice(offset,offset+5).map(async id=>{
      try {
        const {data,error}=await db.auth.admin.getUserById(id);
        if(!error){
          const metadata=data.user?.user_metadata;
          const name=metadata?.full_name||metadata?.name||metadata?.nickname;
          if(typeof name==="string"&&name.trim())names.set(id,name.trim().slice(0,120));
        }
      }catch{}
    }));
  }
  return rows.map(row=>({...row,member:missing(row)?names.get(row.owner_id)||"":row.member}));
}

export async function GET(request) {
  const auth = await authenticateInquiry(request, { admin: true });
  if (auth.error) return json({ error: auth.error }, auth.status);
  const q = new URL(request.url).searchParams;
  const from = q.get("from") || null, to = q.get("to") || kstDay();
  const kind = q.get("kind") || "", template = q.get("template") || "";
  const member = q.get("member") || "", search = q.get("search") || "";
  const sort = q.get("sort") || "views", page = Number(q.get("page") || 1);
  const scope=q.get("scope")||"overview", detailId=q.get("detailId")||"";
  if (!validDay(to) || (from && (!validDay(from) || from > to)) || to > kstDay() ||
      [kind, template, member, search].some(value => value.length > 120) ||
      ![...nativeSorts,"published","shares"].includes(sort) || !scopes.includes(scope) ||
      (scope==="detail"&&!uuid.test(detailId)) || !Number.isInteger(page) || page < 1 || page > 10000) {
    return json({ error: "조회 조건을 확인해 주세요." }, 400);
  }
  const needsAll=scope==="templates"||(scope==="invitations"&&!nativeSorts.includes(sort));
  const args={p_from:from,p_to:to,p_kind:scope==="detail"?"":kind,p_template:scope==="detail"||scope==="templates"?"":template,
    p_member:scope==="detail"||scope==="templates"?"":member,p_search:scope==="detail"?detailId:scope==="templates"?"":search,
    p_sort:nativeSorts.includes(sort)?sort:"views",p_page:needsAll||scope==="detail"?1:page};
  try {
    const {data,error}=await auth.db.rpc("admin_analytics_report",args);
    if(error)throw Error("ANALYTICS_REPORT");
    if(scope==="detail"){
      if(Number(data.invitationCount)!==1||data.invitations[0]?.id!==detailId)return json({error:"초대장 상세 통계를 찾지 못했어요."},404);
      const [invitation]=await fillMemberNames(auth.db,data.invitations);
      return json({invitation,daily:data.invitationDaily,startedAt:data.startedAt,detailFrom:data.detailFrom});
    }
    if(needsAll){
      const rows=await allInvitations(auth.db,args,data);
      if(scope==="templates")data.templateRank=rankTemplates(rows,from,to);
      else data.invitations=sortInvitations(rows,sort).slice((page-1)*INVITATION_PAGE_SIZE,page*INVITATION_PAGE_SIZE);
    }
    if(scope==="invitations")data.invitations=await fillMemberNames(auth.db,data.invitations);
    if(scope==="sales")data.creditSources=creditBreakdown(await creditRows(auth.db,from,to));
    if(scope==="costs"){
      const month=kstDay().slice(0,7)+"-01";
      const existing=data.usage.find(row=>row.month_start===month);
      if(existing)data.currentUsage=existing;
      else {
        const {data:usage,error:usageError}=await auth.db.from("smartstore_api_usage").select("month_start,calls").eq("month_start",month).maybeSingle();
        if(usageError)throw Error("USAGE_REPORT");
        data.currentUsage=usage||{month_start:month,calls:0};
      }
    }
    return json({...data,channels:data.channels?.length?data.channels:DEFAULT_CHANNELS,
      usageLimit:Number(process.env.SMARTSTORE_MONTHLY_CALL_LIMIT||450),usageReserve:Number(process.env.SMARTSTORE_PRIORITY_CALL_RESERVE??100)});
  }catch{
    return json({error:"통계 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."},503);
  }
}

export async function POST(request) {
  const auth = await authenticateInquiry(request, { admin: true });
  if (auth.error) return json({ error: auth.error }, auth.status);
  const body = await request.json().catch(() => null);
  if (!validChannels(body?.channels)) return json({ error: "유입 채널 설정을 확인해 주세요." }, 400);
  const { error } = await auth.db.from("analytics_settings").update({ channels: body.channels }).eq("singleton", true);
  return error ? json({ error: "설정을 저장하지 못했어요." }, 503) : json({ saved: true });
}
