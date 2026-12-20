import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { chromium } from "playwright-core";

const chrome = process.env.TEST_CHROME_PATH || process.env.TEST_CHROMIUM_PATH;
const host = "127.0.0.1", port = 43159, base = `http://${host}:${port}`;
const kinds = ["wedding","first_birthday","birthday","milestone_birthday","gathering","opening"];

test("real editor: six event kinds keep modal history, input and gallery nested Back", {
  skip: !chrome || !process.env.TEST_EDITOR_HISTORY_BUILD || !process.env.NEXT_PUBLIC_SUPABASE_URL,
  timeout: 180000,
}, async () => {
  const guard = `const send=globalThis.fetch;globalThis.fetch=(input,init)=>{const u=new URL(typeof input==="string"||input instanceof URL?input:input.url);if(u.hostname!=="127.0.0.1")throw Error("External fixture request blocked");return send(input,init);};`;
  const server = spawn(process.execPath, ["--import", "data:text/javascript,"+encodeURIComponent(guard), "node_modules/next/dist/bin/next", "start", "-H", host, "-p", String(port)], {
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:55453",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"fixture",SUPABASE_SERVICE_ROLE_KEY:"fixture" },
    stdio:"ignore",
  });
  let browser;
  try {
    for(let i=0;i<80;i++){if(await fetch(base+"/").then(r=>r.ok).catch(()=>false))break;if(i===79)throw Error("Fixture server did not start");await new Promise(r=>setTimeout(r,250));}
    browser=await chromium.launch({executablePath:chrome,headless:true});
    const template="10000000-0000-4000-8000-000000000001", hero="10000000-0000-4000-8000-000000000002", user="10000000-0000-4000-8000-000000000003";
    const asset="/landing/dearday-seaside-hero-poster.webp", authKey="sb-"+new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0]+"-auth-token";
    const config={mode:"frame",photoFrame:{x:50,y:50,width:90,height:80},textLayers:[{id:"wording",source:"custom",text:"기본 문구",fontId:"great-vibes",fontSize:28,x:50,y:50,width:90,visible:true}],decorLayers:[{id:"logo",assetId:"logo-asset",userReplaceable:true,replacementLabel:"기본 장식",x:40,y:40,width:30,opacity:1,rotation:0,visible:true}]};
    const expand=locator=>locator.evaluate(node=>{for(let d=node.closest("details");d;d=d.parentElement.closest("details"))d.open=true;});
    const guardReady=page=>page.waitForFunction(()=>history.state?.deardayOverlay==="dearday-editor-guard");
    const back=async(page,dialog)=>{await page.evaluate(()=>history.back());await dialog.waitFor({state:"hidden"});};
    const modal=async(page,button,dialog,{forward=false,close}={})=>{
      await button.waitFor({state:"attached"});await expand(button);await button.scrollIntoViewIfNeeded();
      const scroll=await page.evaluate(()=>scrollY);
      const length=await page.evaluate(()=>history.length);
      await button.click();await dialog.waitFor({state:"visible"});
      await page.waitForFunction(()=>history.state?.deardayEditorPopupStack?.length===1);
      await back(page,dialog);await guardReady(page);
      assert.match(page.url(),/\/create/);
      await page.waitForFunction(expected=>Math.abs(scrollY-expected)<12,scroll,{timeout:4000});
      assert.equal(await button.evaluate(node=>{for(let d=node.closest("details");d;d=d.parentElement.closest("details"))if(!d.open)return false;return true;}),true);
      if(forward){
        await page.evaluate(()=>history.forward());await dialog.waitFor({state:"visible"});
        await close.click();await dialog.waitFor({state:"hidden"});await guardReady(page);
      }
      assert.ok(await page.evaluate(()=>history.length)<=length+1);
    };
    for(const [index,kind] of [...kinds,"wedding","wedding"].entries()){
      if(index<Number(process.env.TEST_EDITOR_HISTORY_START||0))continue;
      const fresh=index===0,published=index===5,width=index===6?1280:390;
      const page=await browser.newPage({viewport:{width,height:900},...(width<800?{hasTouch:true,isMobile:true,userAgent:"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"}:{})});
      page.setDefaultTimeout(10000);
      let writes=0;
      const settings={eventKind:kind,templateId:template,heroPresetId:hero,coverPhotoUrl:asset,groom:"신랑",bride:"신부",date:"2100-01-01",coupleIntro:{enabled:true,groom:{},bride:{}},parentsIntroEnabled:true,loveStory:{enabled:true,items:[{id:"story",title:"첫 만남"}]}};
      await page.addInitScript(({authKey,user,fresh,kind,template,hero})=>{
        localStorage.setItem(authKey,JSON.stringify({access_token:"fixture",refresh_token:"fixture",token_type:"bearer",expires_at:9999999999,user:{id:user,email:"fixture@example.test"}}));
        if(fresh)localStorage.setItem("dear-day-template-start",JSON.stringify({templateKey:"fixture",eventKind:kind,heroPresetId:hero,templateId:template}));
      },{authKey,user,fresh,kind,template,hero});
      await page.route("**/*",async route=>{
        const request=route.request(),url=new URL(request.url());
        if(url.origin!==base)return route.abort();
        const json=(value,status=200)=>route.fulfill({json:value,status});
        if(url.pathname==="/my-invitations")return route.fulfill({contentType:"text/html",body:"<h1>내 초대장</h1>"});
        if(url.pathname==="/api/events"){
          if(request.method()==="POST"){writes++;return json({slug:"fixture",status:published?"published":"draft"});}
          return json({event:{id:template,slug:"fixture",kind,status:published?"published":"draft",template_id:template,hero_preset_id:hero,settings},gallery:[{id:"photo",url:asset}],templateConfig:{hero:config},templateAssets:{"logo-asset":asset}});
        }
        if(url.pathname==="/api/hero-presets")return json({presets:[{id:hero,name:"Fixture",event_kind:kind,config,assets:{}}]});
        if(url.pathname==="/api/templates/collection/fixture")return json({item:{id:template,template_key:"fixture",hero_preset_id:hero,body_template_id:template,sample_content:{}},templateConfig:{hero:config},templateAssets:{"logo-asset":asset}});
        if(url.pathname==="/api/gallery")return json({photos:[{id:"photo",url:asset,thumbnailUrl:asset}],pendingCount:0});
        if(url.pathname==="/api/consent")return json({agreed:true});
        if(url.pathname.startsWith("/api/"))return json({items:[],photos:[],types:[],presets:[],assets:[]});
        return route.continue();
      });
      await page.goto(base+"/my-invitations");
      await page.goto(base+(fresh?"/create?template=fixture":"/create?slug=fixture"));
      await guardReady(page);
      const decorButton=page.locator(".dd-hero-decor-launch").first(),decor=page.getByRole("dialog",{name:"기본 장식 편집"});
      await modal(page,decorButton,decor,{forward:true,close:decor.getByRole("button",{name:index===5?"조정 완료":"편집 닫기"})});
      if(width>=800){
        await decorButton.click();await decor.waitFor();
        await decor.locator("xpath=..").click({position:{x:5,y:5}});
        await decor.waitFor({state:"hidden"});await guardReady(page);
      }
      const wordingButton=page.locator(".dd-hero-display-card-button").first(),wording=page.getByRole("dialog",{name:"HERO 문구 위치 편집"});
      await modal(page,wordingButton,wording,{forward:true,close:wording.getByRole("button",{name:/닫기/})});
      await wordingButton.click();await wording.waitFor();const field=wording.locator("textarea").first();
      await field.fill("수정한 문구 "+kind);
      await back(page,wording);await guardReady(page);await wordingButton.click();await wording.waitFor();
      assert.equal(await field.inputValue(),"수정한 문구 "+kind);
      await page.keyboard.press("Escape");await wording.waitFor({state:"hidden"});await guardReady(page);

      const design=page.locator(".dd-design-picker-launch").first(),designDialog=page.getByRole("dialog",{name:"HERO 프레임 선택"});
      await modal(page,design,designDialog);
      await modal(page,page.locator(".dd-design-picker-launch").nth(1),page.getByRole("dialog",{name:"본문 테마 선택"}));
      await modal(page,page.locator(".dd-body-font-open").first(),page.locator(".dd-body-font-modal"));
      if(!fresh&&width<800)await modal(page,page.locator(".dd-single-photo-open"),page.getByRole("dialog",{name:"대표사진 조정"}));
      if(kind==="first_birthday")await modal(page,page.locator(".dd-couple-preview-launch").filter({hasText:"부모 소개 미리보기"}),page.getByRole("dialog",{name:"부모 소개 미리보기"}));
      if(kind==="wedding"&&!fresh){
        await modal(page,page.locator(".dd-couple-preview-launch").filter({hasText:"신랑·신부 소개 미리보기"}),page.getByRole("dialog",{name:"신랑·신부 소개 미리보기"}));
        await modal(page,page.locator(".dd-couple-preview-launch").filter({hasText:"우리의 이야기 미리보기"}),page.getByRole("dialog",{name:"우리의 이야기 미리보기"}));
      }
      if(!fresh){
        const preview=page.locator(".full-preview-overlay");
        await page.locator(".dd-preview-float").click();await preview.waitFor({state:"visible"});
        const gallery=preview.getByRole("button",{name:"1번 사진 전체보기"});
        if(kind==="wedding")await gallery.waitFor({state:"attached"});
        if(await gallery.count()){
          await gallery.click();const lightbox=page.getByRole("dialog",{name:"갤러리 사진 전체보기"});
          await lightbox.waitFor({state:"visible"});await back(page,lightbox);assert.equal(await preview.isVisible(),true);
          await page.evaluate(()=>history.forward());await lightbox.waitFor({state:"visible"});
          await lightbox.getByRole("button",{name:"사진 전체보기 닫기"}).click();await lightbox.waitFor({state:"hidden"});
          await page.waitForFunction(()=>history.state?.deardayOverlay==="dearday-preview");
        }
        await back(page,preview);await guardReady(page);
      }
      assert.equal(writes,0,"closing popups must not save drafts");
      await page.evaluate(()=>history.back());
      const exit=page.getByRole("dialog",{name:"저장하지 않은 변경사항이 있어요"});
      await exit.waitFor({state:"visible"});
      await exit.getByRole("button",{name:"계속 편집하기"}).click();assert.match(page.url(),/\/create/);
      if(index>=6){
        await page.evaluate(()=>history.back());await exit.waitFor({state:"visible"});
        await exit.getByRole("button",{name:index===6?"저장하지 않고 나가기":"저장하고 나가기"}).click();
        await page.waitForURL(base+"/my-invitations");
        assert.equal(writes,index===6?0:1);
      }
      console.log(`Verified ${kind} ${fresh?"new":published?"published":"draft"} ${width}px`);
      await page.close();
    }
  }finally{await browser?.close();server.kill();}
});
