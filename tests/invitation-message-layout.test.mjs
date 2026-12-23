import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { HERO_FONTS } from '../lib/hero-fonts.js';
import { invitationPreviewWidth } from '../lib/invitation-preview-layout.mjs';

test('preview layout follows public responsive width, independently of visual scaling', () => {
  for (const width of [360,390,430,540,800,801,1280]) {
    assert.equal(invitationPreviewWidth(width), Math.min(width,540));
    assert.equal(invitationPreviewWidth(width,true), width>=801?390:Math.min(width,540));
  }
});

test('editor phone uses the same message layout as inline and full previews', {
  skip: !process.env.TEST_CHROMIUM_PATH || !process.env.TEST_ESBUILD_DIR, timeout: 60000,
}, async () => {
  const esbuild = createRequire(import.meta.url)(process.env.TEST_ESBUILD_DIR);
  const {outputFiles} = await esbuild.build({bundle:true,write:false,outfile:'fixture.js',jsx:'automatic',loader:{'.js':'jsx'},stdin:{resolveDir:process.cwd(),loader:'jsx',contents:`
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import InvitationRenderer, {TEMPLATE_IDS} from './components/invitation/invitation-renderer';
    import InvitationMessagePreview from './components/invitation/invitation-message-preview';
    import BodyStyleLivePreview from './components/invitation/body-style-live-preview';
    import TemplatePreviewCanvas from './components/invitation/template-preview-canvas';
    import InvitationMap from './components/invitation/invitation-map';
    import Gallery from './app/invite/[slug]/gallery';
    import OptionalInvitationSections from './app/invite/[slug]/optional-invitation-sections';
    import DearDayBrandFooter from './components/invitation/dearday-brand-footer';
    const root=createRoot(document.querySelector('#root'));
    window.render=(eventKind,family,changed,extras=false)=>{
      const invitation={eventKind,eventTitle:'오픈 행사',date:'2027-10-31',time:'14:00',venue:'디어데이',venueAddress:'서울시',coverPhotoUrl:'/cover.png',message:'소중한 분들을 모시고 새로운 시작을 함께하고자 합니다.\\n귀한 걸음으로 자리를 빛내 주시면 감사하겠습니다.\\n함께 행복한 시간을 나누어요.'};
      const textStyle={fontFamily:changed?'serif':'sans',fontWeight:400,lineHeight:1.85,letterSpacing:changed?1:0,textAlign:'center',fontSize:16};
      const templateConfig={typography:{body:{...textStyle,fontSize:changed?21:16},sectionTitle:{...textStyle,fontSize:changed?28:22},heroTitle:textStyle,caption:textStyle},safeArea:{sections:{invitation:{enabled:true,left:changed?40:20,right:changed?40:20,messageWidth:changed?320:450}}}};
      const props={invitation,eventKind,templateId:TEMPLATE_IDS[family],templateConfig};
      if(extras){
        invitation.bgmMode='upload';
        props.userBgmUrl='/music.mp3';
        templateConfig.decorations=[{slot:'section',assetId:'10000000-0000-4000-8000-000000000001',visible:true,xPercent:0,yPercent:0,widthPercent:50,rotationDeg:0,opacity:.5,zIndex:0}];
        props.templateAssets={'10000000-0000-4000-8000-000000000001':'/cover.png'};
        props.placeActions=<InvitationMap address={invitation.venueAddress} venue={invitation.venue} deferUntilVisible/>;
      }
      const sections=mode=>extras?<><Gallery photos={[{id:'photo',url:'/cover.png'}]} idPrefix={mode}/><OptionalInvitationSections invitation={invitation} previewMode={mode}/><DearDayBrandFooter/></>:null;
      flushSync(()=>root.render(<div className="create-page">
        <div className="preview-panel" style={{display:'block'}}><div className="preview-phone"><div className="preview-notch"/><div className="preview-content full-invitation-renderer dd-bgm-public-style"><TemplatePreviewCanvas matchPublicViewport desktopFixedWidth stageClassName="dd-editor-live-preview-stage" canvasClassName="dd-editor-live-preview-canvas"><InvitationRenderer {...props}>{sections('desktop-live')}</InvitationRenderer></TemplatePreviewCanvas></div></div></div>
        <div style={{width:'min(100%,540px)'}}><InvitationMessagePreview inline desktopFixedWidth {...props}/></div>
        <TemplatePreviewCanvas matchPublicViewport desktopFixedWidth stageClassName="dd-editor-full-preview-stage" canvasClassName="dd-editor-full-preview-canvas"><div className="full-preview-document full-invitation-renderer dd-bgm-public-style"><InvitationRenderer {...props}/></div></TemplatePreviewCanvas>
        <BodyStyleLivePreview {...props}/>
        <div id="experience" style={{width:390}}><TemplatePreviewCanvas fixedDesignWidth><InvitationRenderer {...props}/></TemplatePreviewCanvas></div>
        <div id="collection"><TemplatePreviewCanvas matchPublicViewport desktopFixedWidth><InvitationRenderer {...props}/></TemplatePreviewCanvas></div>
      </div>));
    };
  `}});
  const css=(await readFile('app/globals.css','utf8'))+'\n'+(outputFiles.find(file=>file.path.endsWith('.css'))?.text||'');
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({executablePath:process.env.TEST_CHROMIUM_PATH});
  try {
    const page=await browser.newPage();
    await page.route('**/*',route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/')return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><div id="root"></div>'});
      if(path==='/app.css')return route.fulfill({contentType:'text/css',body:css});
      if(path==='/cover.png')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="390" height="500"><rect width="390" height="500" fill="pink"/></svg>'});
      return route.abort();
    });
    await page.goto('http://fixture.local/');
    await page.addScriptTag({content:outputFiles.find(file=>file.path.endsWith('.js')).text});
    for(const width of [1280,360,390,430]){
      await page.setViewportSize({width,height:900});
      for(const kind of ['opening','wedding','first_birthday','birthday','milestone_birthday','gathering']){
        const families=kind==='opening'?['classic','modern','romantic']:['classic'];
        for(const family of families) for(const changed of [false,true]){
          await page.evaluate(args=>window.render(...args),[kind,family,changed]);
          const layoutWidth=invitationPreviewWidth(width,true);
          await page.waitForFunction(expected=>[...document.querySelectorAll('.dd-editor-live-preview-canvas,.dd-message-preview-canvas,.dd-editor-full-preview-canvas,.dd-body-style-live-content')].every(node=>node.offsetWidth===expected),layoutWidth);
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          const metrics=await page.evaluate(family=>{
            const properties=['fontFamily','fontSize','fontWeight','letterSpacing','lineHeight','textAlign','whiteSpace','wordBreak','overflowWrap','width','maxWidth'];
            const measure=canvas=>{
              const section=canvas.querySelector('.'+family+'-message'),text=section.querySelector('blockquote'),heading=section.querySelector('h3'),range=document.createRange(),node=text.firstChild,lines=[];
              for(let i=0;i<node.length;i++){
                range.setStart(node,i);range.setEnd(node,i+1);
                const y=range.getBoundingClientRect().top;
                let line=lines.find(item=>Math.abs(item.y-y)<1);
                if(!line){line={y,text:''};lines.push(line)}line.text+=node.textContent[i];
              }
              const style=(element,keys)=>Object.fromEntries(keys.map(key=>[key,getComputedStyle(element)[key]]));
              return {lines:lines.map(line=>line.text),text:style(text,properties),heading:style(heading,properties.slice(0,6)),section:style(section,['paddingLeft','paddingRight'])};
            };
            const phone=document.querySelector('.preview-content'),stage=phone.querySelector('.dd-editor-live-preview-stage'),canvas=stage.firstElementChild;
            const full=document.querySelector('.dd-editor-full-preview-canvas'),experience=document.querySelector('#experience .dd-template-preview-canvas'),collection=document.querySelector('#collection .dd-template-preview-canvas');
            return {values:[...document.querySelectorAll('.dd-editor-live-preview-canvas,.dd-message-preview-canvas,.dd-editor-full-preview-canvas,.dd-body-style-live-content')].map(measure),phoneWidth:phone.clientWidth,phoneHeight:phone.clientHeight,phoneScroll:phone.scrollHeight,stageHeight:stage.offsetHeight,canvasHeight:canvas.offsetHeight,scale:canvas.getBoundingClientRect().width/stage.getBoundingClientRect().width,fullWidth:full.offsetWidth,fullStageWidth:full.parentElement.clientWidth,experienceWidth:experience.offsetWidth,collectionWidth:collection.offsetWidth};
          },family);
          assert.deepEqual(metrics.values[0],metrics.values[1],`${width} ${kind} ${family} changed=${changed} phone/inline`);
          assert.deepEqual(metrics.values[0],metrics.values[2],`${width} ${kind} ${family} changed=${changed} phone/full`);
          assert.deepEqual(metrics.values[0],metrics.values[3],`${width} ${kind} ${family} changed=${changed} phone/floating`);
          assert.equal(metrics.phoneWidth,390);
          assert.equal(metrics.phoneHeight,595);
          assert.equal(metrics.values[0].text.fontSize,changed?'21px':'16px');
          assert.equal(metrics.values[0].heading.fontSize,changed?'28px':'22px');
          assert.ok(metrics.values[0].lines.length>=3,'manual and automatic wrapping must remain visible');
          assert.ok(Math.abs(metrics.scale-Math.min(1,layoutWidth/metrics.phoneWidth))<0.001);
          assert.ok(Math.abs(metrics.stageHeight-metrics.canvasHeight*Math.min(1,metrics.phoneWidth/layoutWidth))<=1);
          assert.equal(metrics.fullStageWidth,layoutWidth);
          if(width>=801){
            assert.equal(metrics.fullWidth,metrics.collectionWidth);
            assert.equal(layoutWidth,metrics.experienceWidth);
          }
          assert.ok(Math.abs(metrics.phoneScroll-Math.max(metrics.phoneHeight,metrics.stageHeight))<=1,`${width} ${kind} ${family} phone scroll ${metrics.phoneScroll} stage ${metrics.stageHeight} height ${metrics.phoneHeight}`);
        }
      }
    }
    await page.setViewportSize({width:1280,height:900});
    await page.evaluate(()=>window.render('opening','classic',false,true));
    const phone=page.locator('.preview-content');
    for(const selector of ['[data-share-hero] img','.classic-message blockquote','.classic-calendar','.classic-countdown','.invitation-map-canvas','.invitation-gallery img','.dd-template-decoration-layer-section','.dd-template-bgm-toggle','.dearday-brand-footer']){
      await phone.locator(selector).first().waitFor({state:'visible'});
    }
    await phone.evaluate(node=>{node.scrollTop=node.querySelector('.classic-information').offsetTop;});
    await page.locator('.preview-phone > .invitation-quick-menu--desktop-live').waitFor({state:'visible'});
    await phone.evaluate(node=>{node.scrollTop=node.scrollHeight;});
    assert.ok(await phone.evaluate(node=>Math.abs(node.scrollHeight-node.clientHeight-node.scrollTop)<=1));
  } finally {await browser.close()}
});

test('active body themes retain message CSS and wrapping across preview wrappers', {
  skip: !process.env.TEST_MESSAGE_LAYOUT_URL || !process.env.TEST_MESSAGE_TEMPLATE_CONFIGS, timeout: 90000,
}, async () => {
  const target=new URL(process.env.TEST_MESSAGE_LAYOUT_URL);
  assert.ok(['localhost','127.0.0.1'].includes(target.hostname));
  const themes=JSON.parse(await readFile(process.env.TEST_MESSAGE_TEMPLATE_CONFIGS,'utf8')).map(t=>({...t,fontStack:HERO_FONTS.find(f=>f.id===t.config?.typography?.body?.fontFamily)?.family||'Arial,sans-serif'}));
  assert.ok(themes.length>0);
  const {chromium}=await import('playwright-core');
  const browser=await chromium.launch({executablePath:process.env.TEST_CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    const page=await browser.newPage();
    await page.route('**/*',r=>['image','media'].includes(r.request().resourceType())?r.abort():r.continue());
    assert.equal((await page.goto(target.href,{waitUntil:'domcontentloaded'})).status(),200);
    for(const width of [360,390,430]) {
      await page.setViewportSize({width,height:900});
      const result=await page.evaluate(({width,themes})=>{
        const results=[];
        for(const theme of themes) for(const changed of [false,true]) {
          const kind='classic',configured=true;
          const body=theme.config?.typography?.body||{};
          const area=theme.config?.safeArea?.sections?.invitation||{};
          const host=document.createElement('div');host.style.position='absolute';host.style.top='0';document.body.append(host);
          const text='소중한 분들을 모시고 함께 걸어가려 합니다.\n우리의 새로운 시작을 축복해 주세요.';
          const style=`--dd-body-font:${theme.fontStack};--dd-body-size:${changed?21:body.fontSize||16}px;--dd-body-weight:${body.fontWeight||400};--dd-body-line-height:${changed?1.9:body.lineHeight||1.7};--dd-body-letter-spacing:${changed?1.1:body.letterSpacing||0}px;--dd-body-align:${body.textAlign||'center'};--dd-message-max-width:${changed?320:area.messageWidth||theme.config?.safeArea?.messageWidth||280}px;--dd-section-invitation-top:24px;--dd-section-invitation-bottom:24px;--dd-section-invitation-left:${area.enabled?area.left:0}px;--dd-section-invitation-right:${area.enabled?area.right:0}px;`;
          const article=`<article class="invitation-template ${kind}-001 dd-event-${theme.event_kind} ${configured?'dd-template-typography dd-template-section-safe-area dd-safe-enabled-invitation':''}" style="${style}width:${width}px"><section class="${kind}-message"><blockquote>${text}</blockquote></section></article>`;
          for(const mode of ['public','full','message']) {
            const box=document.createElement('div');
            box.className=mode==='public'?'full-invitation-renderer':'create-page';
            box.innerHTML=mode==='public'?article:mode==='full'?`<div class="dd-editor-full-preview-canvas full-invitation-renderer" style="--dd-template-preview-layout-width:${width}px;width:${width}px;transform:scale(.65);transform-origin:top left"><div class="full-preview-document">${article}</div></div>`:`<div class="dd-message-preview-canvas full-invitation-renderer" style="--dd-message-preview-layout-width:${width}px;width:${width}px;transform:scale(.65);transform-origin:top left">${article}</div>`;
            host.append(box);
          }
          const values=[...host.querySelectorAll('blockquote')].map(e=>{
            const s=getComputedStyle(e),range=document.createRange(),node=e.firstChild,lines=[];
            for(let i=0;i<node.length;i++){range.setStart(node,i);range.setEnd(node,i+1);const y=Math.round(range.getBoundingClientRect().top);let line=lines.find(l=>Math.abs(l.y-y)<2);if(!line){line={y,text:''};lines.push(line)}line.text+=node.textContent[i]}
            return {style:Object.fromEntries(['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','textAlign','whiteSpace','wordBreak','overflowWrap','width','maxWidth','paddingLeft','paddingRight'].map(k=>[k,s[k]])),lines:lines.map(l=>l.text),display:getComputedStyle(e.parentElement).display};
          });
          results.push({kind:theme.name,configured,values});host.remove();
        }
        return results;
      },{width,themes});
      for(const {kind,configured,values} of result) {
        assert.notEqual(values[2].display,'none',`${kind} floating preview must be visible`);
        assert.deepEqual(values[1],values[0],`${width} ${kind} configured=${configured} full`);
        assert.deepEqual(values[2],values[0],`${width} ${kind} configured=${configured} message`);
      }
    }
  } finally {await browser.close();}
});
