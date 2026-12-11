const fs = require('node:fs');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
(async () => {
  const source = fs.readFileSync(__dirname + '/../../lib/gallery-server.js','utf8').replace('import { createClient } from "@supabase/supabase-js";', 'const createClient = () => globalThis.testClient;');
  const retention = require('node:url').pathToFileURL(require.resolve('../../lib/invitation-retention.js')).href;
  const lib = await import('data:text/javascript;base64,' + Buffer.from(source.replace('"./invitation-retention"', JSON.stringify(retention))).toString('base64'));
  const owner=randomUUID(), event=randomUUID(), id=randomUUID();
  const {processScopedStorageJob}=await import('../../lib/scoped-invitation-storage-worker.mjs');
  let rows=[], outbox=[], files=new Set(), removed=[], failStorage=false, failDB=false, referenced=false;
  globalThis.testClient={
    auth:{getUser:async token=>({data:{user:token==='valid'?{id:owner}:null}})},
    from(table){
      const filters=[];
      let deleting=false;
      const query={select(){return query;},update(){return query;},delete(){deleting=true;return query;},eq(key,value){filters.push(row=>row[key]===value);return query;},neq(key,value){filters.push(row=>row[key]!==value);return query;},lt(){return query;},not(){return query;},limit(){return query;},order(){return query;},maybeSingle(){return Promise.resolve({data:null});},
        then(resolve){
          if(table==='gallery_storage_cleanup') {
            const selected=outbox.filter(row=>filters.every(test=>test(row)));
            if(deleting)outbox=outbox.filter(row=>!selected.includes(row));
            return Promise.resolve({data:selected}).then(resolve);
          }
          return Promise.resolve(table==='events'?{data:referenced?[{id:'another'}]:[]}:{data:rows.filter(row=>filters.every(test=>test(row)))}).then(resolve);
        }};
      return query;
    },
    rpc:async(name,{p_action})=>{
      assert.equal(name,'mutate_invitation_gallery');
      assert.equal(p_action,'expire');
      return {data:true};
    },
    storage:{from:()=>({
      info:async path=>files.has(path)?{data:{name:path}}:{error:{status:404,code:'NoSuchKey'}},
      remove:async paths=>{removed.push(...paths);if(failStorage)return {error:{message:'offline'}};paths.forEach(path=>files.delete(path));return {};}
    })},
  };
  const context={supabase:globalThis.testClient,user:{id:owner},event:{id:event}};
  const seed=()=>{const path=`${owner}/gallery/${event}/${id}.jpg`;rows=[{id,event_id:event,storage_path:path,gallery_state:'deleting'}];files=new Set([path]);removed=[];};
  // The legacy entry points must retain both queues, even for unreferenced files.
  for (const path of [`${owner}/gallery/${event}/${id}.jpg`, 'someone-else/main.jpg']) {
    seed(); rows[0].storage_path=path; files=new Set([path]);
    outbox=[{storage_path:path,owner_id:owner}];
    for (referenced of [true,false]) {
      await lib.cleanupGallery(context);
      assert.deepEqual(await lib.cleanupOrphanPhotos(context.supabase,owner),{removed:0,deferred:true});
      assert.equal(rows.length,1);assert.equal(outbox.length,1);assert.equal(files.size,1);assert.deepEqual(removed,[]);
    }
  }
  // Only a separately claimed scoped job may delete. Mock the DB boundary and
  // exercise real Storage verification, failed settlement and idempotent retry.
  for (const folder of ['gallery','photo']) {
    const path=`${owner}/${folder}/${event}/${id}.jpg`;
    files=new Set([path]);removed=[];
    let pending=true, attempt=0;
    const db={storage:context.supabase.storage,async rpc(name,args){
      assert.equal(args.p_job_id,1);
      if(name==='claim_scoped_invitation_storage_cleanup')
        return {data:pending&&!referenced?[{bucket:'invitation-photos',storage_path:path,attempt:++attempt}]:[]};
      assert.equal(name,'settle_scoped_invitation_storage_cleanup');
      assert.equal(args.p_attempt,attempt);
      assert.equal(args.p_succeeded,!files.has(path));
      if(failDB)return {error:new Error('connection failed')};
      pending=!args.p_succeeded;
      return {data:true};
    }};
    const work=()=>processScopedStorageJob(db,1);
    referenced=true;assert.equal(await work(),'skipped');assert.equal(removed.length,0);
    referenced=false;failStorage=true;assert.equal(await work(),'failed');assert.ok(pending);assert.equal(files.size,1);
    failStorage=false;failDB=true;await assert.rejects(work,/connection failed/);assert.ok(pending);assert.equal(files.size,0);
    failDB=false;assert.equal(await work(),'removed');assert.equal(pending,false);
    assert.equal(await work(),'skipped');assert.deepEqual(removed,[path,path]);
  }
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://example.test';process.env.SUPABASE_SERVICE_ROLE_KEY='test';
  await assert.rejects(()=>lib.galleryContext(new Request('http://test/api/gallery?slug=valid-slug')),error=>error.status===401);
  await assert.rejects(()=>lib.galleryContext(new Request('http://test/api/gallery?slug=valid-slug',{headers:{Authorization:'Bearer expired'}})),error=>error.status===401);
  await assert.rejects(()=>lib.galleryContext(new Request('http://test/api/gallery?slug=someone-elses',{headers:{Authorization:'Bearer valid'}})),error=>error.status===404);
  const request=(body,type='image/jpeg')=>new Request('http://test',{method:'PUT',headers:{'Content-Type':type},body});
  await assert.rejects(()=>lib.readPhotoBytes(request('bad','image/svg+xml')),error=>error.status===415);
  await assert.rejects(()=>lib.readPhotoBytes(request('bad')),error=>error.status===400);
  await assert.rejects(()=>lib.readPhotoBytes(request(new Uint8Array(3*1024*1024+1))),error=>error.status===413);
  assert.equal((await lib.readPhotoBytes(request(new Uint8Array([255,216,255,217])))).length,4);
  console.log('PASS server: auth/ownership, file limits, deletion retry after Storage/DB failure, shared references, main/foreign path protection. Storage is mocked.');
})().catch(error=>{console.error(error);process.exitCode=1;});
