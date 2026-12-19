import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { chromium } from "playwright-core";
import { DEFAULT_CHANNELS, kstDay } from "../lib/analytics.mjs";
import { apiUsageSummary, creditBreakdown, dailyChartRows, rankTemplates, sortInvitations, trackingLink } from "../lib/admin-analytics-display.mjs";

test("analytics display calculations use period boundaries, actual credit sources, and safe tracking links", () => {
  const rows=[
    {id:"a",template:"a",template_name:"A",published_at:"2026-12-17T14:59:59Z",views:9,kakao:1,copies:2},
    {id:"b",template:"b",template_name:"B",published_at:"2026-12-17T15:00:00Z",views:2,kakao:3,copies:6},
  ];
  assert.equal(sortInvitations(rows,"published")[0].id,"b");
  assert.equal(sortInvitations(rows,"shares")[0].id,"b");
  assert.equal(sortInvitations(rows,"views")[0].id,"a");
  assert.deepEqual(rankTemplates(rows,"2026-12-18","2026-12-18").map(r=>[r.template,r.published,r.kakao,r.copies]),[["b",1,3,6],["a",0,1,2]]);
  assert.deepEqual(creditBreakdown([
    {action:"grant",amount:3,grant:{source:"smartstore"}},{action:"spend",amount:-1,grant:{source:"smartstore"}},
    {action:"grant",amount:2,grant:{source:"admin"}},{action:"grant",amount:1,grant:{source:"promotion",reason:"리뷰 이벤트"}},
    {action:"spend",amount:-1,grant:{source:"promotion",reason:"리뷰 이벤트"}},{action:"grant",amount:4,grant:null},
  ]),{smartstore:{grant:3,spend:1},admin:{grant:2,spend:0},review:{grant:1,spend:1},other:{grant:4,spend:0}});
  assert.deepEqual(apiUsageSummary(198,450,100),{calls:198,limit:450,reserve:100,percent:44,remaining:252,generalRemaining:152});
  assert.equal(apiUsageSummary(400,450,100).generalRemaining,0);
  assert.deepEqual(dailyChartRows([{day:"2026-12-17",metrics:{created:2}}],"2026-12-16","2026-12-18").map(r=>r.metrics.created??0),[0,2,0]);
  assert.equal(trackingLink("https://evil.example","naver","cpc",""),"");
  assert.equal(trackingLink("https://dearday.kr/my-profile","naver","cpc",""),"");
  const url=new URL(trackingLink("https://dearday.kr/templates?category=wedding","naver_ad","cpc","winter launch"));
  assert.equal(url.searchParams.get("category"),"wedding");
  assert.equal(url.searchParams.get("utm_source"),"naver_ad");
  assert.equal(url.searchParams.get("utm_campaign"),"winter launch");
});

test("conversion panels use distinct keys and still remount when channels change",async()=>{
  const source=await readFile(new URL("../app/admin/analytics/page.js",import.meta.url),"utf8");
  const keyFor=(component,channels)=>{
    const match=source.match(new RegExp("<"+component+" key=\\{(`[^`]+`)\\}"));
    assert.ok(match,component+" has a channel-dependent key");
    return new Function("data","return "+match[1])({channels});
  };
  const changed=DEFAULT_CHANNELS.map((channel,index)=>index===0?{...channel,url:channel.url+"/changed"}:channel);
  assert.notEqual(keyFor("TrackingLink",DEFAULT_CHANNELS),keyFor("ChannelSettings",DEFAULT_CHANNELS));
  for(const component of ["TrackingLink","ChannelSettings"]){
    assert.equal(keyFor(component,DEFAULT_CHANNELS),keyFor(component,structuredClone(DEFAULT_CHANNELS)));
    assert.notEqual(keyFor(component,DEFAULT_CHANNELS),keyFor(component,changed));
  }
});

test("analytics UI distinguishes uncollected visits, exercises six tabs and keeps the invitation list after detail close", {
  skip:!process.env.TEST_CHROMIUM_PATH||!process.env.TEST_ESBUILD_DIR,timeout:60000,
},async()=>{
  const esbuild=createRequire(import.meta.url)(process.env.TEST_ESBUILD_DIR);
  const bundle=await esbuild.build({
    stdin:{contents:`import {createRoot} from "react-dom/client";import Page from "./app/admin/analytics/page.js";createRoot(document.querySelector("#app")).render(<Page/>);`,loader:"jsx",resolveDir:process.cwd()},
    bundle:true,write:false,jsx:"automatic",loader:{".js":"jsx",".css":"empty"},
    plugins:[{name:"analytics-fixture-auth",setup(build){
      build.onResolve({filter:/supabase\/browser$/},()=>({path:"auth",namespace:"fixture"}));
      build.onLoad({filter:/auth/,namespace:"fixture"},()=>({contents:`export const getSupabaseBrowserClient=()=>({auth:{getSession:async()=>({data:{session:{access_token:"fixture"}}})}})`}));
    }}],
  });
  const css=(await readFile("app/globals.css","utf8"))+"\n"+(await readFile("app/admin/analytics/analytics.css","utf8"));
  const browser=await chromium.launch({executablePath:process.env.TEST_CHROMIUM_PATH,headless:true});
  const today=kstDay(),month=today.slice(0,7)+"-01";
  const id="10000000-0000-4000-8000-000000000001";
  const row={id,title:"테스트 초대장",slug:"fixture-invitation",kind:"wedding",member:"테스트 회원",owner_id:"10000000-0000-4000-8000-000000000002",template:"sample",template_name:"샘플 템플릿",published_at:today+"T00:00:00+09:00",views:4,visitors:3,kakao:2,copies:1};
  let collected=false;
  const requests=[];
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    page.setDefaultTimeout(6000);
    const duplicateKeyWarnings=[];
    page.on("console",message=>{if(/two children with the same key|duplicate key/i.test(message.text()))duplicateKeyWarnings.push(message.text());});
    await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.copiedLink=text;}}}));
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin!=="http://localhost")return route.abort();
      if(url.pathname==="/app.css")return route.fulfill({contentType:"text/css",body:css});
      if(url.pathname==="/api/admin/analytics"){
        const scope=url.searchParams.get("scope");requests.push({scope,kind:url.searchParams.get("kind"),page:url.searchParams.get("page"),search:url.searchParams.get("search")});
        const startedAt=collected?today+"T00:00:00+09:00":null;
        if(scope==="detail")return route.fulfill({json:{invitation:row,daily:[{day:today,views:4}],startedAt,detailFrom:month}});
        return route.fulfill({json:{startedAt,detailFrom:month,channels:DEFAULT_CHANNELS,totals:{visitors:0,joins:3,created:5,published:2,sales:14900,refundAmount:1000,creditsGranted:4,creditsUsed:2},daily:[{day:today,metrics:{created:5,sales:14900,refundAmount:1000}}],sources:collected?[{source:"naver-blog",visitors:6},{source:"direct",visitors:4}]:[],funnel:{visits:10,starts:6,authenticated:5,completed:4,paid:2,published:1},kinds:[{kind:"wedding",created:5,published:2}],templates:[{template:"sample",name:"샘플 템플릿",published:2,views:4}],templateRank:[{template:"sample",name:"샘플 템플릿",published:2,views:4,kakao:2,copies:1}],invitations:[row],invitationCount:51,invitationDaily:[{day:today,views:4}],invitationHistory:[{day:today,views:4,visitors:3,kakao:2,copies:1}],creditSources:{smartstore:{grant:2,spend:1},admin:{grant:1,spend:0},review:{grant:1,spend:1},other:{grant:0,spend:0}},usage:[{month_start:month,calls:198}],currentUsage:{month_start:month,calls:198},usageLimit:450,usageReserve:100}});
      }
      if(url.pathname==="/")return route.fulfill({contentType:"text/html",body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="app"></div>'});
      return route.abort();
    });
    await page.goto("http://localhost",{waitUntil:"domcontentloaded"});
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const visitorCard=page.locator(".stats-card").filter({hasText:"방문자 추정"});
    await visitorCard.getByText("수집 전",{exact:true}).waitFor();
    assert.equal(await page.getByLabel("추이 지표").inputValue(),"created");
    collected=true;
    await page.getByRole("button",{name:"새로고침"}).click();
    await visitorCard.getByText("0",{exact:true}).waitFor();
    assert.equal(await page.getByText("수집 전",{exact:true}).count(),0);
    if(process.env.TEST_ANALYTICS_SCREENSHOTS)await page.screenshot({path:process.env.TEST_ANALYTICS_SCREENSHOTS+"/analytics-overview-desktop.png",fullPage:true});
    await page.getByRole("button",{name:"방문·전환",exact:true}).click();
    await page.getByText("60.0%",{exact:false}).first().waitFor();
    await page.getByLabel("유입 채널",{exact:true}).selectOption("naver-ad");
    await page.getByRole("button",{name:"링크 복사",exact:true}).click();
    assert.match(await page.evaluate(()=>window.copiedLink),/utm_source=naver_ad/);
    assert.deepEqual(duplicateKeyWarnings,[]);
    await page.getByRole("button",{name:"판매·매출",exact:true}).click();
    await page.getByText("리뷰 이벤트",{exact:true}).waitFor();
    await page.getByRole("button",{name:"템플릿",exact:true}).click();
    await page.getByRole("heading",{name:"완성 템플릿별 발행 순위"}).waitFor();
    await page.getByLabel("행사 유형",{exact:true}).selectOption("gathering");
    await page.waitForFunction(()=>document.querySelector(".stats-table-wrap"));
    assert.ok(requests.some(r=>r.scope==="templates"));
    await page.getByRole("button",{name:"운영 비용",exact:true}).click();
    await page.getByText("일반 조회 가능 잔여량").waitFor();
    assert.ok(await page.getByText("152",{exact:true}).count());
    await page.setViewportSize({width:390,height:844});
    await page.getByRole("button",{name:"초대장",exact:true}).click();
    await page.getByLabel("초대장 검색").fill("테스트");
    await page.getByRole("button",{name:"검색",exact:true}).click();
    await page.getByRole("button",{name:"다음",exact:true}).click();
    await page.getByText(/2 페이지/).waitFor();
    const trigger=page.getByRole("button",{name:"테스트 초대장",exact:true});
    await trigger.scrollIntoViewIfNeeded();
    const previousScroll=await page.evaluate(()=>window.scrollY);
    await trigger.click();
    const dialog=page.getByRole("dialog");
    await dialog.getByRole("heading",{name:"일별 방문 추이"}).waitFor();
    assert.equal(await dialog.getByRole("link",{name:/실제 발행 초대장 열기/}).getAttribute("href"),"/invite/fixture-invitation?from=owner");
    assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().width<=innerWidth&&el.getBoundingClientRect().height<=innerHeight));
    if(process.env.TEST_ANALYTICS_SCREENSHOTS)await page.screenshot({path:process.env.TEST_ANALYTICS_SCREENSHOTS+"/analytics-detail-mobile.png"});
    await dialog.getByRole("button",{name:"닫기",exact:true}).click();
    assert.equal(await page.getByLabel("초대장 검색").inputValue(),"테스트");
    await page.getByText(/2 페이지/).waitFor();
    assert.equal(await page.evaluate(previous=>Math.abs(window.scrollY-previous)<3,previousScroll),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.getByRole("button",{name:"종합 현황",exact:true}).click();
    await page.getByRole("heading",{name:"일별 추이 (KST)"}).waitFor();
    assert.equal(await page.locator(".stats-cards").first().evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length),2);
    await page.waitForFunction(()=>{const chart=document.querySelector(".stats-chart-scroll");return chart&&chart.scrollWidth<=chart.clientWidth+1;});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(process.env.TEST_ANALYTICS_SCREENSHOTS)await page.screenshot({path:process.env.TEST_ANALYTICS_SCREENSHOTS+"/analytics-overview-mobile.png",fullPage:true});
  } finally { await browser.close(); }
});
