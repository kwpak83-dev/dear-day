import { invitationDeletionTime } from "../../../../lib/invitation-retention";
import { countPhotoCleanupStatuses, removeAndVerify, reportExpiredInvitationPhotos } from "../../../../lib/scoped-invitation-storage-worker.mjs";
import { reviewPhotoHolds } from "../../../../lib/invitation-photo-hold-review.mjs";
import { inspectStorageReferences } from "../../../../lib/invitation-storage-references";
import { createClient } from "@supabase/supabase-js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const auditTime = (row) => row.recorded_at || null;

async function authorize(request, bounded=false) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !serviceKey || !publicKey) return Response.json({error:"관리자 서비스를 준비하지 못했어요."},{status:503});
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
  if (!token) return Response.json({error:"로그인이 필요합니다."},{status:401});
  const db = createClient(url,serviceKey,{
    auth:{autoRefreshToken:false,persistSession:false},
    ...(bounded?{global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(4000)})}}:{})
  });
  const {data:{user},error:authError}=await db.auth.getUser(token);
  if (authError || !user) return Response.json({error:"로그인이 만료되었습니다."},{status:401});
  const scoped=createClient(url,publicKey,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{autoRefreshToken:false,persistSession:false}});
  const {data:isAdmin,error:adminError}=await scoped.rpc("is_admin");
  if(adminError || isAdmin!==true) return Response.json({error:"관리자 권한이 없습니다."},{status:403});
  return {db,user,url};
}

export async function POST(request) {
  const access=await authorize(request,true);
  if(access instanceof Response)return access;
  const body=await request.json().catch(()=>null);
  const {eventId,path}=body||{};
  if(typeof eventId!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(eventId)
    ||typeof path!=="string"||!path||path.length>1024||body?.confirmed!==true){
    return Response.json({error:"삭제 대상을 다시 확인해 주세요."},{status:400});
  }
  const {db,user,url}=access;
  try{
    const references=await inspectStorageReferences(db,{supabaseUrl:url,bucket:"invitation-photos",path});
    if(references.referenced)return Response.json({error:"다른 초대장에서 사용하는 사진입니다."},{status:409});
    const claim=await db.rpc("claim_admin_held_photo",{p_admin:user.id,p_event:eventId,p_path:path});
    if(claim.error?.code==="22023")return Response.json({error:"소유권·참조 또는 보류 상태를 확인할 수 없어 삭제를 중단했습니다."},{status:409});
    const photo=claim.data?.[0];
    if(claim.error||!photo||photo.storage_path!==path)throw Error("Photo deletion claim unavailable");
    let verified=false;
    try{
      verified=await removeAndVerify(db.storage.from("invitation-photos"),photo.storage_path);
    }catch{
      // Log the unconfirmed attempt even when Storage times out.
    }
    const settled=await db.rpc("settle_admin_held_photo",{p_admin:user.id,p_request:photo.request_id,p_verified:verified});
    if(settled.error||settled.data!==true||!verified){
      return Response.json({error:"파일 삭제 완료와 감사 기록을 확인하지 못했습니다. 상태를 재확인해 주세요."},{status:502});
    }
    return Response.json({deleted:true},{headers:{"Cache-Control":"no-store"}});
  }catch{
    return Response.json({error:"사진 삭제 검증을 완료하지 못했습니다."},{status:503});
  }
}

export async function GET(request) {
  const params=new URL(request.url).searchParams;
  const access=await authorize(request,params.get("photoReview")==="1");
  if(access instanceof Response)return access;
  const {db}=access;
  const days=params.get("days")||"7";
  if(!["7","30","all"].includes(days))return Response.json({error:"잘못된 조회 기간"},{status:400});
  const search=(params.get("event")||"").trim();
  if(search && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(search))return Response.json({error:"초대장 ID는 UUID 형식이어야 합니다."},{status:400});
  const page=Number(params.get("page")||"1");
  if(!Number.isSafeInteger(page)||page<1||page>1000)return Response.json({error:"잘못된 페이지"},{status:400});
  const since=days==="all"?null:new Date(Date.now()-Number(days)*86400000).toISOString();
  try{
    if(params.get("photoReview")==="1"){
      const review=await reviewPhotoHolds(db,{since,eventId:search});
      return Response.json(review,{headers:{"Cache-Control":"no-store"}});
    }
    const offset=(page-1)*20;
    const auditBase=(columns,options)=>{let q=db.from("invitation_deletion_audit").select(columns,options);if(since)q=q.gte("recorded_at",since);if(search)q=q.eq("event_id",search);return q;};
    const jobBase=(columns,options)=>{let q=db.from("invitation_storage_cleanup_jobs").select(columns,options).eq("bucket","invitation-photos");if(since)q=q.gte("updated_at",since);if(search)q=q.eq("event_id",search);return q;};
    // Count before paging: PostgREST returns 416 for a range beyond the last row.
    const [auditCountResult,jobCountResult]=await Promise.all([
      auditBase("id",{count:"exact",head:true}),
      jobBase("id",{count:"exact",head:true})
    ]);
    if(auditCountResult.error)throw Object.assign(new Error("audit count query failed"),{queryStage:"audit",dbCode:auditCountResult.error.code,dbMessage:auditCountResult.error.message});
    if(jobCountResult.error)throw Object.assign(new Error("storage count query failed"),{queryStage:"storage-jobs",dbCode:jobCountResult.error.code,dbMessage:jobCountResult.error.message});
    const auditTotal=auditCountResult.count||0;
    const jobTotal=jobCountResult.count||0;
    const [a,j]=await Promise.all([
      offset<auditTotal?auditBase("*").order("recorded_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+19):Promise.resolve({data:[],error:null}),
      offset<jobTotal?jobBase("id,event_id,owner_id,bucket,status,attempts,last_error,created_at,updated_at,next_attempt_at").order("updated_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+19):Promise.resolve({data:[],error:null})
    ]);
    if(a.error)throw Object.assign(new Error("audit query failed"),{queryStage:"audit",dbCode:a.error.code,dbMessage:a.error.message});
    if(j.error)throw Object.assign(new Error("storage jobs query failed"),{queryStage:"storage-jobs",dbCode:j.error.code,dbMessage:j.error.message});
    const counts={};
    for(const status of ["pending","retry","done","failed","held","blockedPending","blockedRetry"]){
      let q=jobBase("id",{count:"exact",head:true});
      if(status==="held")q=q.eq("status","failed").like("last_error","Preserved:%");
      else if(status.startsWith("blocked"))q=q.eq("status",status==="blockedRetry"?"retry":"pending").eq("last_error","Storage reference or ownership requires review");
      else q=q.eq("status",status);
      const result=await q;
      if(result.error)throw Object.assign(new Error("storage count query failed"),{queryStage:"storage-count",dbCode:result.error.code,dbMessage:result.error.message});
      counts[status]=result.count||0;
    }
    counts.failed=Math.max(0,counts.failed-counts.held);
    counts.pending=Math.max(0,counts.pending-counts.blockedPending);
    counts.retry=Math.max(0,counts.retry-counts.blockedRetry);
    counts.held+=counts.blockedPending+counts.blockedRetry;
    const auditHolds=await db.rpc("count_unqueued_invitation_photo_holds",{p_since:since,p_event:search||null});
    counts.held=auditHolds.error?null:counts.held+(Number(auditHolds.data)||0);
    const [globalPhotoCounts,globalAuditHolds]=await Promise.all([
      countPhotoCleanupStatuses(db,search||null).catch(()=>null),
      db.rpc("count_unqueued_invitation_photo_holds",{p_since:null,p_event:search||null})
    ]);
    const allTimePhotoHolds=globalPhotoCounts&&!globalAuditHolds.error
      ? globalPhotoCounts.held+(Number(globalAuditHolds.data)||0):null;
    const auditPage=a.data||[];
    const auditByEvent=new Map();
    // Always resolve the latest audit for each photo job, regardless of audit pagination.
    const jobEventIds=[...new Set((j.data||[]).map(x=>x.event_id).filter(Boolean))];
    const metadataResults=await Promise.all(jobEventIds.map(eventId=>
      db.from("invitation_deletion_audit").select("event_id,event_title,event_starts_at")
        .eq("event_id",eventId).order("recorded_at",{ascending:false})
        .order("id",{ascending:false}).limit(1)
    ));
    for(const result of metadataResults){
      if(result.error)throw Object.assign(new Error("audit metadata query failed"),{queryStage:"audit-metadata",dbCode:result.error.code,dbMessage:result.error.message});
      const row=result.data?.[0];
      if(row)auditByEvent.set(row.event_id,row);
    }
    let completedQuery=db.from("invitation_deletion_audit").select("id",{count:"exact",head:true}).eq("outcome","completed");
    if(since)completedQuery=completedQuery.gte("recorded_at",since);
    if(search)completedQuery=completedQuery.eq("event_id",search);
    const completedResult=await completedQuery;
    if(completedResult.error)throw Object.assign(new Error("completed audit count query failed"),{queryStage:"audit-count",dbCode:completedResult.error.code,dbMessage:completedResult.error.message});
    let anonymousAudits=[],anonymousAuditTotal=0,anonymousHistoryAvailable=null;
    // The anonymous history has no invitation key and cannot match an ID search.
    if(!search){
      const sinceKst=days==="all"?null:new Date(Date.now()+9*3600000-(Number(days)-1)*86400000).toISOString().slice(0,10);
      const history=(columns,options)=>{
        const q=db.from("admin_anonymous_invitation_deletion_history").select(columns,options);
        return sinceKst?q.gte("deleted_on_kst",sinceKst):q;
      };
      const total=await history("deleted_on_kst",{count:"exact",head:true});
      anonymousHistoryAvailable=!total.error;
      if(!anonymousHistoryAvailable && !["42P01","PGRST205"].includes(total.error.code)){
        throw Object.assign(new Error("anonymous history count failed"),{queryStage:"anonymous-history",dbCode:total.error.code});
      }
      if(anonymousHistoryAvailable){
        anonymousAuditTotal=total.count||0;
        if(offset<anonymousAuditTotal){
          const entries=await history("deleted_on_kst,deletion_kind,completed_count,failed_count,skipped_count,photo_target_count,photo_completed_count,photo_unknown_count")
            .order("deleted_on_kst",{ascending:false}).order("deletion_kind").range(offset,offset+19);
          if(entries.error)throw Object.assign(new Error("anonymous history query failed"),{queryStage:"anonymous-history",dbCode:entries.error.code});
          anonymousAudits=entries.data||[];
        }
      }
    }
    const completedCount=completedResult.count||0;
    const runQuery=db.from("invitation_retention_run_logs").select("id,task,started_at,finished_at,http_status,result_mode,processed_count,failed_count,result_summary").order("finished_at",{ascending:false}).limit(days==="all"?300:days==="30"?150:60);
    const runResult=await runQuery;
    const runLogsAvailable=!runResult.error;
    if(runResult.error && runResult.error.code!=="42P01" && runResult.error.code!=="PGRST205")console.warn("Retention run history unavailable",runResult.error.code);
    const runs=(runResult.data||[]).filter(row=>!since||Date.parse(row.started_at)>=Date.parse(since));
    // Resolve account emails only after the server-side administrator check.
    // Deleted invitations cannot be joined to events; use retained owner_id.
    const ownerIds=[...new Set([...auditPage,...(j.data||[])].map(row=>row.owner_id).filter(id=>typeof id==="string" && /^[0-9a-f-]{36}$/i.test(id)))];
    const emailByOwner=new Map();
    const nameByOwner=new Map();
    await Promise.all(ownerIds.map(async id=>{
      try {
        const {data,error}=await db.auth.admin.getUserById(id);
        if(!error && data?.user){
          const account=data.user;
          const profileEmail=account.user_metadata?.email;
          const loginEmail=account.email;
          const isRealEmail=(value)=>typeof value==="string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !value.toLowerCase().endsWith("@accounts.dear-day.com");
          const realEmail=isRealEmail(profileEmail)?profileEmail:isRealEmail(loginEmail)?loginEmail:null;
          if(realEmail)emailByOwner.set(id,realEmail);
          const realName=account.user_metadata?.name;
          if(typeof realName==="string" && realName.trim())nameByOwner.set(id,realName.trim());
        }
      } catch {}
    }));
    // Current published invitation / retention schedule reconciliation.
    // Query each source independently: matching totals alone do not prove matching event IDs.
    const published=[];
    for(let start=0;;start+=500){
      const {data:chunk,error:publishedError}=await db.from("events")
        .select("id,starts_at,created_at,updated_at,service_expires_at,retention_v2,retention_delete_eligible")
        .eq("status","published").range(start,start+499);
      if(publishedError)throw Object.assign(new Error("published invitation query failed"),{queryStage:"published",dbCode:publishedError.code,dbMessage:publishedError.message});
      published.push(...chunk);
      if(chunk.length<500)break;
    }
    const eligiblePublished=published.filter(row=>row.retention_v2===true&&row.retention_delete_eligible===true);
    const scheduled=[];
    // Avoid oversized PostgREST IN filters. Read only jobs for current eligible events.
    for(let i=0;i<eligiblePublished.length;i+=100){
      const ids=eligiblePublished.slice(i,i+100).map(row=>row.id);
      const {data:chunk,error:scheduleError}=await db.from("invitation_deletion_jobs")
        .select("event_id,due_at,status").in("event_id",ids);
      if(scheduleError)throw Object.assign(new Error("deletion schedule query failed"),{queryStage:"schedule",dbCode:scheduleError.code,dbMessage:scheduleError.message});
      scheduled.push(...chunk);
    }
    const schedulesByEvent=new Map();
    for(const job of scheduled){const rows=schedulesByEvent.get(job.event_id)||[];rows.push(job);schedulesByEvent.set(job.event_id,rows);}
    const scheduleIssues={missing:0,duplicate:0,dueMismatch:0,invalidDate:0};
    const scheduleDetails=[];
    let waiting=0,queued=0,overdueReview=0;
    const now=Date.now();
    for(const event of eligiblePublished){
      const rows=schedulesByEvent.get(event.id)||[];
      const expected=invitationDeletionTime({...event,status:"published"});
      let reason="waiting";
      if(expected===null){scheduleIssues.invalidDate++;reason="invalidDate";}
      else if(rows.length>1){scheduleIssues.duplicate++;reason="duplicate";}
      else if(rows.length===1&&Date.parse(rows[0].due_at)!==expected){scheduleIssues.dueMismatch++;reason="dueMismatch";}
      else if(rows.length===1){queued++;reason="queued";}
      else if(expected>now){waiting++;reason="waiting";}
      else {overdueReview++;reason="overdueReview";}
      scheduleDetails.push({
        eventId:event.id,currentStatus:"published",createdAt:event.created_at,updatedAt:event.updated_at,
        startsAt:event.starts_at,expectedDueAt:expected===null?null:new Date(expected).toISOString(),
        bookedDueAt:rows.length===1?rows[0].due_at:null,
        bookingStatus:rows.length===1?rows[0].status:null,reason
      });
    }
    const scheduleSummary={
      published:published.length,eligible:eligiblePublished.length,
      excluded:published.length-eligiblePublished.length,
      waiting,queued,overdueReview,
      issues:scheduleIssues,details:scheduleDetails
    };
    // Live read-only Storage verification, scoped to the current completed-deletion page.
    const completedAudits=auditPage.filter(row=>row.outcome==="completed");
    const verifiedIds=[...new Set(completedAudits.map(row=>row.event_id).filter(Boolean))];
    const verified=await reportExpiredInvitationPhotos(db,verifiedIds);
    const verificationById=new Map((verified.photoCleanup||[]).map(row=>[row.eventId,row]));
    const photoByEvent=new Map();
    await Promise.all(completedAudits.map(async audit=>{
      const eventId=audit.event_id;
      const {data:rows,error:photoError}=await db.from("invitation_storage_cleanup_jobs")
        .select("status,storage_path").eq("event_id",eventId).eq("owner_id",audit.owner_id).eq("bucket","invitation-photos").limit(1000);
      if(photoError){photoByEvent.set(eventId,{total:null,done:null});return;}
      // The limit prevents unbounded payloads. Never report partial counts as exact.
      if(rows.length===1000){photoByEvent.set(eventId,{total:null,done:null});return;}
      const paths=new Set(rows.map(row=>row.storage_path));
      for(const hold of audit.photo_cleanup_holds||[])if(hold?.path)paths.add(hold.path);
      photoByEvent.set(eventId,{total:paths.size,done:rows.filter(row=>row.status==="done").length});
    }));
    const photoVerifications=completedAudits.map(row=>({
      eventId:row.event_id,title:row.event_title||"기록 없음",deletedAt:row.recorded_at,
      eventStartsAt:row.event_starts_at,userName:nameByOwner.get(row.owner_id)||null,manual:row.details?.startsWith("Owner deletion committed"),verification:verificationById.get(row.event_id)||{status:"unverified"},
      photoJobs:photoByEvent.get(row.event_id)||{total:null,done:null}
    }));
    return Response.json({
      photoVerifications,scheduleSummary,verifiedAt:new Date().toISOString(),
      runs,runLogsAvailable,uploadReservationsEnabled:process.env.INVITATION_UPLOAD_RESERVATIONS_READY==="true",
      audits:auditPage.map(({photo_cleanup_holds,...x})=>({...x,created_at:auditTime(x),loginEmail:emailByOwner.get(x.owner_id)||null,userName:nameByOwner.get(x.owner_id)||null})),auditTotal,
      jobs:(j.data||[]).map(({last_error,...job})=>({...job,loginEmail:emailByOwner.get(job.owner_id)||null,userName:nameByOwner.get(job.owner_id)||null,event_title:auditByEvent.get(job.event_id)?.event_title||null,event_starts_at:auditByEvent.get(job.event_id)?.event_starts_at||null,review: typeof last_error==="string"&&(last_error.startsWith("Preserved:")||last_error==="Storage reference or ownership requires review"),errorFlag:Boolean(last_error)})),
      anonymousAudits,anonymousAuditTotal,anonymousHistoryAvailable,
      jobTotal,counts,allTimePhotoHolds,completed:completedCount,page,auditTruncated:false,auditUndated:0
    },{headers:{"Cache-Control":"no-store"}});
  }catch(error){
    console.error("Deletion logs query failed",{stage:error.queryStage,code:error.dbCode,message:error.dbMessage||error.message});
    return Response.json({error:"삭제 기록을 조회하지 못했습니다.",stage:error.queryStage||"unknown",code:error.dbCode||"unknown",detail:error.dbCode==="42703"?error.dbMessage:undefined},{status:500});
  }
}
