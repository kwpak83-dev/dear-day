import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";

// Match psql's include boundaries. Concatenating enum migrations into one
// implicit transaction would incorrectly reject subsequent enum usage.
async function executeFile(db,file){
  let chunk="";
  const flush=async()=>{if(chunk.trim())await db.exec(chunk.replaceAll("create extension if not exists pgcrypto;",""));chunk=""};
  for(const line of (await readFile(file,"utf8")).split(/\r?\n/)){
    const include=line.match(/^\\ir (.+)$/);
    if(include){await flush();await executeFile(db,new URL(include[1],file));}
    else if(!line.startsWith("\\set"))chunk+=line+"\n";
  }
  await flush();
}

test("notice cleanup migration has a unique version and exactly two complete function definitions",async()=>{
  const sql=await readFile(new URL('../supabase/migrations/202611120004_notice_webp_cleanup_scope.sql',import.meta.url),'utf8');
  assert.equal((sql.match(/\$claim\$;/g)||[]).length,1);
  assert.equal((sql.match(/create or replace function/gi)||[]).length,2);
  assert.match(sql,/COMMIT;/);
});

test("PGlite executes retention migrations and tests WebP claim ownership, reservation, references and settlement",{skip:!process.env.TEST_PGLITE_MODULE,timeout:90000},async()=>{
  const {PGlite}=await import(pathToFileURL(process.env.TEST_PGLITE_MODULE).href);const db=new PGlite();
  try{
    for(const file of ['retention-migration-order-smoke.sql','retention-creation-cohort-smoke.sql','manual-invitation-cleanup-smoke.sql'])
      await executeFile(db,new URL('./sql/'+file,import.meta.url));
    const sql=await readFile(new URL('../supabase/migrations/202611120004_notice_webp_cleanup_scope.sql',import.meta.url),'utf8');
    await db.exec(sql);await db.exec(sql);
    const photoAuditSql=await readFile(new URL('../supabase/migrations/202611230001_audit_unqueued_photo_references.sql',import.meta.url),'utf8');
    await db.exec(photoAuditSql);await db.exec(photoAuditSql);
    await db.exec("set request.jwt.claim.role='service_role'");
    const owner='88888888-8888-4888-8888-888888888888',event=randomUUID(),survivor=randomUUID();
    await db.query("insert into events(id,owner_id,kind,status,slug,title) values($1,$3,'wedding','draft',$4,'Image fixture'),($2,$3,'wedding','draft',$5,'Protected')",[event,survivor,owner,'image-'+event,'protected-'+survivor]);
    const cases=[['notice','jpg',true],['notice','webp',true],['gallery','jpg',true],['gallery','webp',false],['photo','jpg',true],['photo','webp',true],['notice','webp',false,'shared'],['notice','webp',false,'unreserved']];
    for(const c of cases){c.push(`${owner}/${c[0]}/${event}/${randomUUID()}.${c[1]}`);if(c[3]!=='unreserved')await db.query("select finish_invitation_upload(reserve_invitation_upload($1,$2,'invitation-photos',$3),$2,true)",[event,owner,c.at(-1)]);}
    const shared=cases.find(c=>c[3]==='shared').at(-1);
    await db.query("insert into invitation_storage_object_references(event_id,bucket,storage_path) values($1,'invitation-photos',$2)",[survivor,shared]);
    const expected=(await db.query('select updated_at from events where id=$1',[event])).rows[0].updated_at;
    assert.ok((await db.query('select delete_invitation_and_queue_storage($1,$2,$3) result',[event,owner,expected])).rows[0].result);
    for(const c of cases){
      const path=c.at(-1);const row=(await db.query("select id,status from invitation_storage_cleanup_jobs where event_id=$1 and storage_path=$2",[event,path])).rows[0];
      if(c[3]==='unreserved'){assert.equal(row,undefined);continue;}
      assert.ok(row);if(c[0]==='gallery'&&c[1]==='webp')assert.equal(row.status,'failed');
      const claims=(await db.query('select * from claim_scoped_invitation_storage_cleanup($1)',[row.id])).rows;
      assert.equal(claims.length,c[2]?1:0,`${c[0]} ${c[1]} ${c[3]||''}`);
      if(claims.length){
        assert.equal((await db.query('select * from claim_scoped_invitation_storage_cleanup($1)',[row.id])).rows.length,0);
        assert.equal((await db.query('select settle_scoped_invitation_storage_cleanup($1,$2,false) ok',[row.id,claims[0].attempt])).rows[0].ok,true);
      }
    }
    // The cleanup RPC does not remove bytes. Shared references and the survivor persist.
    assert.equal((await db.query('select count(*)::int n from events where id=$1',[survivor])).rows[0].n,1);
    assert.equal((await db.query("select has_function_privilege('authenticated','public.claim_scoped_invitation_storage_cleanup(bigint)','execute') allowed")).rows[0].allowed,false);

    const expired = randomUUID();
    await db.exec("update invitation_retention_creation_gate set enroll_new_events=true where singleton");
    await db.query("insert into events(id,owner_id,kind,status,slug,title,updated_at) values($1,$2,'wedding','draft',$3,'Expired fixture',now()-interval '40 days')", [expired,owner,"expired-"+expired]);
    const dedicated = `${owner}/photo/${expired}/${randomUUID()}.webp`;
    const ledgerOnly = `${owner}/ledger-only.jpg`;
    const sharedLedger = `${owner}/shared-ledger.jpg`;
    await db.query("select finish_invitation_upload(reserve_invitation_upload($1,$2,'invitation-photos',$3),$2,true)", [expired,owner,dedicated]);
    await db.query("insert into invitation_storage_object_references(event_id,bucket,storage_path) values($1,'invitation-photos',$3),($1,'invitation-photos',$4),($1,'invitation-photos',$5),($2,'invitation-photos',$5)", [expired,survivor,dedicated,ledgerOnly,sharedLedger]);
    assert.equal((await db.query("select reconcile_invitation_deletion_schedule(array[$1::uuid]) count",[expired])).rows[0].count,1);
    const job = (await db.query("select id from invitation_deletion_jobs where event_id=$1",[expired])).rows[0];
    const claim = (await db.query("select claim_token from claim_invitation_deletion_job($1)",[job.id])).rows[0];
    assert.equal((await db.query("select finalize_invitation_deletion($1,$2) ok",[job.id,claim.claim_token])).rows[0].ok,true);
    const autoAudit = (await db.query("select details from invitation_deletion_audit where event_id=$1",[expired])).rows[0];
    const snapshot = JSON.parse(autoAudit.details.split("\nPreserved photo references: ")[1]);
    assert.deepEqual(snapshot.map(row=>row.path), [ledgerOnly,sharedLedger]);
    assert.ok(snapshot.every(row=>row.reason==="reference_not_queued"));
    const autoQueue = (await db.query("select storage_path from invitation_storage_cleanup_jobs where event_id=$1",[expired])).rows;
    assert.deepEqual(autoQueue.map(row=>row.storage_path),[dedicated]);
    assert.equal((await db.query("select count(*)::int n from invitation_storage_object_references where event_id=$1 and storage_path=$2",[survivor,sharedLedger])).rows[0].n,1);
    assert.equal((await db.query("select count(*)::int n from events where id=$1",[expired])).rows[0].n,0);

    await executeFile(db,new URL("../supabase/migrations/202611120001_gallery_thumbnail_path.sql",import.meta.url));
    await executeFile(db,new URL("../supabase/migrations/202611230002_verify_expired_invitation_photo_cleanup.sql",import.meta.url));
    const next = randomUUID();
    await db.query("insert into events(id,owner_id,kind,status,slug,title,updated_at) values($1,$2,'wedding','draft',$3,'Legacy upload fixture',now()-interval '40 days')", [next,owner,"expired-"+next]);
    const inventoryPhoto = `${owner}/photo/${next}/${randomUUID()}.jpg`;
    const flatPath = `${owner}/${randomUUID()}.jpg`;
    await db.query("insert into storage.objects(bucket_id,name) values('invitation-photos',$1),('invitation-photos',$2)",[inventoryPhoto,flatPath]);
    await db.query("insert into invitation_storage_object_references(event_id,bucket,storage_path) values($1,'invitation-photos',$2)",[next,flatPath]);
    assert.equal((await db.query("select reconcile_invitation_deletion_schedule(array[$1::uuid]) count",[next])).rows[0].count,1);
    const nextJob = (await db.query("select id from invitation_deletion_jobs where event_id=$1",[next])).rows[0];
    const nextClaim = (await db.query("select claim_token from claim_invitation_deletion_job($1)",[nextJob.id])).rows[0];
    assert.equal((await db.query("select finalize_invitation_deletion($1,$2) ok",[nextJob.id,nextClaim.claim_token])).rows[0].ok,true);
    const auditHolds = (await db.query("select photo_cleanup_holds from invitation_deletion_audit where event_id=$1",[next])).rows[0];
    assert.deepEqual(auditHolds.photo_cleanup_holds,[{path:flatPath,reason:"unverified_path"}]);
    const [inventoryJob] = (await db.query("select id,storage_path from invitation_storage_cleanup_jobs where event_id=$1",[next])).rows;
    assert.equal(inventoryJob.storage_path,inventoryPhoto);
    const [inventoryClaim] = (await db.query("select * from claim_scoped_invitation_storage_cleanup($1)",[inventoryJob.id])).rows;
    assert.equal(inventoryClaim.storage_path,inventoryPhoto);
    assert.equal((await db.query("select settle_scoped_invitation_storage_cleanup($1,$2,true) ok",[inventoryJob.id,inventoryClaim.attempt])).rows[0].ok,false);
    await db.query("delete from storage.objects where bucket_id='invitation-photos' and name=$1",[inventoryPhoto]);
    assert.equal((await db.query("select settle_scoped_invitation_storage_cleanup($1,$2,true) ok",[inventoryJob.id,inventoryClaim.attempt])).rows[0].ok,true);
    await assert.rejects(db.query("insert into storage.objects(bucket_id,name) values('invitation-photos',$1)",[`${owner}/photo/${next}/${randomUUID()}.webp`]),/Expired invitation photo directory is fenced/);

    await executeFile(db,new URL("../supabase/migrations/202611290001_event_photo_cleanup.sql",import.meta.url));
    const historical=(await db.query("select recover_deleted_invitation_photos($1,false) result",[expired])).rows[0].result;
    assert.equal(historical.excluded.unverified_path,2);
    const manual = randomUUID();
    const manualPath = `${owner}/gallery/${manual}/archive/first photo.avif`;
    const survivorPath = `${owner}/gallery/${survivor}/keep.png`;
    const addObject = path => db.query("insert into storage.objects(bucket_id,name,metadata) values('invitation-photos',$1,'{\"size\":42}')",[path]);
    const insertEvent = (id, status, age) => db.query(
      "insert into events(id,owner_id,kind,status,slug,title,updated_at) values($1,$2,'wedding',$3,$4,'Photo fixture',now()-make_interval(days=>$5))",
      [id,owner,status,"photo-"+id,age]);
    await insertEvent(manual,"draft",0);
    await addObject(manualPath);
    await addObject(survivorPath);
    const decorPreset = randomUUID();
    const decorUrl = path => `https://fixture.supabase.co/storage/v1/object/public/invitation-photos/${path}`;
    const decorSettings = path => ({ heroDecorOverrides: { [decorPreset]: { logo: { url: decorUrl(path), visible: false } } } });
    const hiddenDecor = `${owner}/photo/${manual}/${randomUUID()}.webp`;
    await addObject(hiddenDecor);
    await db.query("update events set settings=$2 where id=$1",[manual,decorSettings(hiddenDecor)]);
    assert.equal((await db.query("select storage_path from invitation_storage_object_references where event_id=$1 and storage_path=$2",[manual,hiddenDecor])).rows.length,1);
    for (let i=0;i<11;i++) await addObject(`${owner}/photo/${manual}/replaced-${i}.webp`);
    const rev=(await db.query("select updated_at from events where id=$1",[manual])).rows[0].updated_at;
    const deleteManual=(event, revision)=>db.query("select delete_invitation_and_queue_storage($1,$2,$3) result",[event,owner,revision]);
    assert.deepEqual((await deleteManual(manual,rev)).rows[0].result,{queued:13,held:0,photo_only:true});
    assert.equal((await db.query("select storage_path from invitation_storage_cleanup_jobs where event_id=$1 and storage_path=$2",[manual,hiddenDecor])).rows.length,1);
    assert.equal((await deleteManual(manual,rev)).rows[0].result,null);
    await assert.rejects(addObject(`${owner}/gallery/${manual}/late.webp`),/fenced/);
    const [manualJob]=(await db.query("select id from invitation_storage_cleanup_jobs where storage_path=$1",[manualPath])).rows;
    const [manualClaim]=(await db.query("select * from claim_scoped_invitation_storage_cleanup($1)",[manualJob.id])).rows;
    assert.equal(manualClaim.storage_path,manualPath);
    assert.equal((await db.query("select count(*)::int n from claim_scoped_invitation_storage_cleanup($1)",[manualJob.id])).rows[0].n,0);
    assert.equal((await db.query("select settle_scoped_invitation_storage_cleanup($1,1,true) ok",[manualJob.id])).rows[0].ok,false);
    assert.equal((await db.query("select settle_scoped_invitation_storage_cleanup($1,1,false) ok",[manualJob.id])).rows[0].ok,true);
    await db.query("update invitation_storage_cleanup_jobs set next_attempt_at=now(),status='failed',last_error='Preserved: no matching event-scoped upload reservation' where id=$1",[manualJob.id]);
    const recovery=apply=>db.query("select recover_deleted_invitation_photos($1,$2) result",[manual,apply]);
    const dry=(await recovery(false)).rows[0].result;
    assert.equal(dry.storageRemaining,13);
    assert.equal(dry.estimatedBytes,13*42);
    assert.equal(dry.jobStatuses.failed,1);
    assert.equal((await db.query("select status from invitation_storage_cleanup_jobs where id=$1",[manualJob.id])).rows[0].status,'failed');
    assert.equal((await recovery(true)).rows[0].result.queued,13);
    assert.equal((await db.query("select status from invitation_storage_cleanup_jobs where id=$1",[manualJob.id])).rows[0].status,'pending');
    assert.equal((await db.query("select count(*)::int n from storage.objects where name=$1",[survivorPath])).rows[0].n,1);
    assert.equal((await db.query("select has_function_privilege('authenticated','public.recover_deleted_invitation_photos(uuid,boolean)','execute') ok")).rows[0].ok,false);

    const zero=randomUUID();
    await insertEvent(zero,"draft",0);
    const zeroRev=(await db.query("select updated_at from events where id=$1",[zero])).rows[0].updated_at;
    assert.deepEqual((await deleteManual(zero,zeroRev)).rows[0].result,{queued:0,held:0,photo_only:true});
    const auto=randomUUID(),autoPath=`${owner}/notice/${auto}/notice-original.png`;
    const autoDecor=`${owner}/photo/${auto}/${randomUUID()}.webp`;
    await insertEvent(auto,"draft",40);
    await addObject(autoPath);
    await addObject(autoDecor);
    await db.query("select reconcile_invitation_deletion_schedule(array[$1::uuid])",[auto]);
    const [autoJob]=(await db.query("select id from invitation_deletion_jobs where event_id=$1",[auto])).rows;
    const [autoClaim]=(await db.query("select claim_token from claim_invitation_deletion_job($1)",[autoJob.id])).rows;
    assert.equal((await db.query("select finalize_invitation_deletion($1,$2) ok",[autoJob.id,autoClaim.claim_token])).rows[0].ok,true);
    assert.deepEqual((await db.query("select storage_path from invitation_storage_cleanup_jobs where event_id=$1 order by storage_path",[auto])).rows.map(row=>row.storage_path),[autoPath,autoDecor]);
  }finally{await db.close()}
});
