const { chromium } = require('playwright');
const sharp = require('sharp');
const http = require('node:http');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
(async()=>{
  const image = await sharp({create:{width:2400,height:1800,channels:3,background:'#b88979'}}).png().toBuffer();
  const second = await sharp({create:{width:1800,height:2400,channels:3,background:'#718c75'}}).png().toBuffer();
  const third = await sharp({create:{width:1800,height:2400,channels:3,background:'#8c759c'}}).png().toBuffer();
  let photos=[], reservations=[], uploads=0, reserves=0, failNext=false, failReorder=false;
  const owner=randomUUID(), event=randomUUID();
  const asPhoto=row=>({id:row.id,hash:row.hash,url:`http://127.0.0.1:4319/storage/v1/object/public/invitation-photos/${row.id}.jpg`});
  const settings={eventKind:'wedding',groom:'경원',bride:'보람',date:'2100-10-17',time:'12:30',venue:'더가든 웨딩홀',message:'소중한 순간을 함께해 주세요.',coverPhotoUrl:'http://127.0.0.1:4319/cover.jpg'};
  const server=http.createServer((req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Content-Type','application/json');
    if(req.url.includes('/rest/v1/events'))return res.end(JSON.stringify([{id:event,status:'published',kind:'wedding',settings,starts_at:settings.date+'T03:30:00Z',title:'test'}]));
    if(req.url.includes('/rest/v1/event_media'))return res.end(JSON.stringify(photos.map(p=>({id:p.id,storage_path:p.id+'.jpg'}))));
    if(req.url.includes('/rest/v1/'))return res.end('[]');
    if(req.url.includes('/auth/v1/'))return res.end(JSON.stringify({id:owner}));
    res.setHeader('Content-Type','image/png');res.end(image);
  });
  await new Promise(resolve=>server.listen(4319,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({headless:true,channel:'msedge'});
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
    await context.addInitScript(({owner,settings})=>{
      const payload=btoa(JSON.stringify({sub:owner,exp:4102444800,role:'authenticated'}));
      localStorage.setItem('sb-127-auth-token',JSON.stringify({access_token:'e30.'+payload+'.test',refresh_token:'test-refresh',expires_at:4102444800,expires_in:3600,token_type:'bearer',user:{id:owner}}));
      localStorage.setItem('dear-day-draft',JSON.stringify(settings));
      localStorage.setItem('dear-day-event-slug','test-gallery');
    },{owner,settings});
    const page=await context.newPage();
    const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(!['127.0.0.1','localhost'].includes(url.hostname))return route.abort();
      if(url.pathname==='/api/consent')return route.fulfill({json:{agreed:true}});
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:{items:[],types:[],presets:[],assets:[]}});
      return route.continue();
    });
    await page.route('**/api/events**',route=>route.fulfill({json:{event:{id:event,kind:'wedding',status:'draft',slug:'test-gallery',settings},gallery:[],templateConfig:{},templateAssets:{}}}));
    await page.route('**/api/gallery/thumbnail?**',async route=>{
      const meta=await sharp(route.request().postDataBuffer()).metadata();
      assert.equal(meta.format,'webp');assert.ok(Math.max(meta.width,meta.height)<=320);
      return route.fulfill({json:{}});
    });
    await page.route('**/api/gallery?**',async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      const snapshot=()=>({photos,pendingCount:reservations.filter(r=>r.state!=='ready').length,cleanupPending:false});
      if(method==='GET')return route.fulfill({json:snapshot()});
      if(method==='POST'){
        reserves++;reservations=req.postDataJSON().hashes.map(hash=>({id:randomUUID(),hash,state:'pending'}));
        return route.fulfill({json:{reservations}});
      }
      if(method==='PUT'){
        const id=url.searchParams.get('id');
        if(photos.some(p=>p.id===id))return route.fulfill({json:{duplicate:true}});
        uploads++;const row=reservations.find(r=>r.id===id);
        const metadata=await sharp(req.postDataBuffer()).metadata();
        assert.equal(metadata.format,'jpeg');assert.ok(Math.max(metadata.width,metadata.height)<=1600);
        if(failNext){failNext=false;return route.fulfill({status:500,json:{error:'테스트 업로드 실패'}});}
        row.state='ready';const photo=asPhoto(row);photos.push(photo);return route.fulfill({json:{photo}});
      }
      if(method==='DELETE'){photos=photos.filter(p=>p.id!==url.searchParams.get('id'));return route.fulfill({json:snapshot()});}
      if(method==='PATCH'){
        if(failReorder){failReorder=false;return route.fulfill({status:409,json:{error:'다른 화면에서 갤러리가 변경됐어요.'}});}
        photos=req.postDataJSON().ids.map(id=>photos.find(p=>p.id===id));return route.fulfill({json:snapshot()});
      }
    });
    await page.goto('http://127.0.0.1:4318/create?slug=test-gallery',{timeout:120000});
    const input=page.getByLabel('갤러리 사진 추가',{exact:true});
    const expand=()=>input.evaluate(node=>{
      for(let el=node.closest('details');el;el=el.parentElement.closest('details'))el.open=true;
    });
    await expand();await page.waitForFunction(()=>document.querySelector('.gallery-editor input[multiple]')?.disabled===false);
    const fixture=(name,buffer=image)=>({name,mimeType:'image/png',buffer});
    const unique=await Promise.all(Array.from({length:21},async(_,i)=>fixture(i+'.png',await sharp({create:{width:80,height:80,channels:3,background:{r:i*12,g:80,b:40}}}).png().toBuffer())));
    await input.setInputFiles(unique);
    await page.getByText(/갤러리에는 최대 20장까지/).waitFor();assert.equal(reserves,0);assert.equal(uploads,0);
    await input.setInputFiles([fixture('first.png'),fixture('second.png',second)]);
    await page.getByText('2장 저장 완료',{exact:true}).waitFor();assert.equal(photos.length,2);
    assert.equal(await page.locator('.photo-selection img').count(),1);
    await input.setInputFiles([fixture('first-again.png')]);
    await page.getByText('0장 저장 완료 · 중복 1장 제외',{exact:true}).waitFor();assert.equal(uploads,2);
    const original=photos.map(p=>p.id);
    const drag=async(from,to)=>{
      const handle=page.getByRole('button',{name:new RegExp('^'+from+'번 사진 순서 이동')});
      await handle.scrollIntoViewIfNeeded();
      const a=await handle.boundingBox(),b=await page.locator('.gallery-tile').nth(to-1).boundingBox();
      const cdp=await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:a.x+a.width/2,y:a.y+a.height/2}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:b.x+b.width/2,y:b.y+b.height/2}]});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await cdp.detach();
    };
    await drag(2,1);
    await page.getByText('사진 순서를 저장했어요.',{exact:true}).waitFor();assert.equal(photos[0].id,original[1]);
    await page.reload();await expand();await page.waitForFunction(()=>document.querySelectorAll('.gallery-tile').length===2);
    assert.equal(await page.locator('.gallery-tile').first().getAttribute('data-gallery-id'),original[1]);
    await drag(1,2);
    await page.waitForFunction(id=>document.querySelector('.gallery-tile')?.dataset.galleryId===id,original[0]);
    failReorder=true;await drag(2,1);
    await page.getByText('다른 화면에서 갤러리가 변경됐어요.',{exact:true}).waitFor();assert.equal(photos[0].id,original[0]);
    await page.getByRole('button',{name:'2번 사진 삭제',exact:true}).click();
    await page.getByText('사진이 갤러리에서 삭제되었습니다.',{exact:true}).waitFor();assert.equal(photos.length,1);
    failNext=true;await input.setInputFiles([fixture('failed.png',second),fixture('third.png',third)]);
    await page.getByText('1장 저장 완료 · 1장 실패',{exact:true}).waitFor();await page.getByText('failed.png: 테스트 업로드 실패',{exact:true}).waitFor();assert.equal(photos.length,2);
    fs.mkdirSync(__dirname+'/screenshots',{recursive:true});
    await page.locator('.gallery-editor').screenshot({path:__dirname+'/screenshots/editor-mobile.png'});
    await page.goto('http://127.0.0.1:4318/invite/test-gallery',{timeout:120000});
    const first=page.getByRole('button',{name:'1번 사진 전체보기',exact:true});
    await first.waitFor();
    assert.equal(await page.locator('.public-gallery-slide img[loading="lazy"]').count(),2);
    assert.equal(await page.locator('.public-gallery-thumb img[loading="lazy"]').count(),2);
    const slides=await page.locator('.public-gallery-slide').evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect()));
    assert.equal(slides.length,2);
    assert.ok(slides[0].width>0 && slides[0].width===slides[1].width && Math.abs(slides[0].right-slides[1].left)<1);
    assert.equal(await page.locator('img[src="http://127.0.0.1:4319/cover.jpg"]').count(),1);
    await first.click();
    await page.locator('dialog[open]').waitFor();
    await page.keyboard.press('ArrowRight');
    await page.locator('.gallery-viewer-bar').getByText('2 / 2',{exact:true}).waitFor();
    await page.screenshot({path:__dirname+'/screenshots/lightbox-mobile.png'});
    await page.keyboard.press('Escape');assert.equal(await page.locator('dialog[open]').count(),0);
    await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='1번 사진 전체보기');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false);
    assert.deepEqual(pageErrors,[]);
    console.log('PASS mobile browser: whole-selection limit, multi-upload/optimization, dedup, reload/order, touch drag, conflict rollback, deletion, partial failure, cover unchanged, public slider/lazy loading, lightbox navigation/Escape/focus, no overflow/errors. Supabase/API are mocked.');
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
