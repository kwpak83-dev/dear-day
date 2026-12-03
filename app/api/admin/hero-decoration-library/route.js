export const dynamic="force-dynamic";
export const revalidate=0;
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const bucket="template-assets",folder="hero-decoration-library",maxBytes=15*1024*1024;
const extensions={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const originalFile=/^([0-9a-f-]{36})\.(jpg|png|webp)$/i;
const mobileFile=/^([0-9a-f-]{36})-mobile\.webp$/i;
const fail=(error,status)=>Response.json({error},{status});
async function admin(request){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY,token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
 if(!url||!key)return {error:"관리자 서비스를 준비하지 못했어요.",status:503};if(!token)return {error:"로그인이 필요합니다.",status:401};
 const client=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:{user},error}=await client.auth.getUser(token);if(error||!user)return {error:"로그인이 만료되었습니다.",status:401};
 const publishable=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;if(!publishable)return {error:"관리자 서비스를 준비하지 못했어요.",status:503};
 const signed=createClient(url,publishable,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{autoRefreshToken:false,persistSession:false}});
 const {data:isAdmin,error:adminError}=await signed.rpc("is_admin");if(adminError)return {error:"관리자 권한을 확인하지 못했어요.",status:500};if(isAdmin!==true)return {error:"관리자만 접근할 수 있습니다.",status:403};
 return {client};
}
function validImage(bytes,mime){if(mime==="image/jpeg")return bytes.length>3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;if(mime==="image/png")return bytes.length>8&&Buffer.from(bytes.subarray(0,8)).equals(Buffer.from([137,80,78,71,13,10,26,10]));return mime==="image/webp"&&bytes.length>12&&Buffer.from(bytes.subarray(0,4)).toString()==="RIFF"&&Buffer.from(bytes.subarray(8,12)).toString()==="WEBP";}
function item(client,file,mobilePaths){
 const id=file.name.split(".")[0].toLowerCase();
 const storage_path=`${folder}/${file.name}`;
 const mobile_storage_path=mobilePaths.get(id);
 const storage=client.storage.from(bucket);
 return {id,name:file.metadata?.originalName||file.name,storage_path,url:storage.getPublicUrl(storage_path).data.publicUrl,
  ...(mobile_storage_path?{mobile_storage_path,mobileUrl:storage.getPublicUrl(mobile_storage_path).data.publicUrl}:{}),created_at:file.created_at||null};
}
export async function GET(request){
 const a=await admin(request);if(a.error)return fail(a.error,a.status);
 const management=new URL(request.url).searchParams.get("usage")==="1";
 const files=[];
 const pageSize=100;
 for(let offset=0;;offset+=pageSize){
  const {data,error}=await a.client.storage.from(bucket).list(folder,{limit:pageSize,offset,sortBy:{column:"name",order:"asc"}});
  if(error||!Array.isArray(data))return fail("장식 라이브러리를 불러오지 못했어요.",500);
  files.push(...data);
  if(data.length<pageSize)break;
 }
 const mobilePaths=new Map();
 for(const file of files){
  const id=mobileFile.exec(file.name)?.[1].toLowerCase();
  if(id)mobilePaths.set(id,`${folder}/${file.name}`);
 }
 const assets=new Map();
 for(const file of files){
  const id=originalFile.exec(file.name)?.[1].toLowerCase();
  if(id&&uuid.test(id))assets.set(id,item(a.client,file,mobilePaths));
 }
 const {data,error}=await a.client.rpc("hero_decoration_usage",{p_ids:management?[...assets.keys()]:[]});
 const known=!error&&data?.usage&&Array.isArray(data.pending);
 const pending=new Set(known?data.pending:[]);
 if(management){
  for(const id of pending)if(!assets.has(id))assets.set(id,{id,name:id});
 }else{
  for(const id of pending)assets.delete(id);
 }
 return Response.json({assets:[...assets.values()].sort((a,b)=>(b.created_at||"").localeCompare(a.created_at||"")).map(asset=>{
  const usedBy=known?(data.usage[asset.id]||[]):[];
  return {...asset,usedBy,usageStatus:!known?"unknown":pending.has(asset.id)?"pending":usedBy.length?"used":"unused"};
 })},{headers:{"Cache-Control":"no-store"}});
}
export async function POST(request){
 const a=await admin(request);if(a.error)return fail(a.error,a.status);
 const form=await request.formData().catch(()=>null),file=form?.get("file"),mobile=form?.get("mobile");
 if(!(file instanceof File)||!extensions[file.type]||!file.size||file.size>maxBytes)return fail("15MB 이하의 JPG, PNG, WebP 이미지를 선택해 주세요.",400);
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(!validImage(bytes,file.type))return fail("올바른 이미지 파일을 선택해 주세요.",400);
 let mobileBytes=null;
 if(mobile!=null){
  if(!(mobile instanceof File)||mobile.type!=="image/webp"||!mobile.size||mobile.size>maxBytes)return fail("모바일 장식은 15MB 이하 WebP여야 합니다.",400);
  mobileBytes=new Uint8Array(await mobile.arrayBuffer());
  if(!validImage(mobileBytes,"image/webp"))return fail("모바일 장식 파일 형식이 올바르지 않습니다.",400);
 }
 const id=randomUUID(),name=`${id}.${extensions[file.type]}`,path=`${folder}/${name}`;
 const storage=a.client.storage.from(bucket);
 const {error}=await storage.upload(path,bytes,{contentType:file.type,upsert:false,metadata:{originalName:file.name.slice(0,200)}});
 if(error)return fail("장식 라이브러리에 이미지를 저장하지 못했어요.",500);
 let mobileUrl=null;
 if(mobileBytes){
  const mobilePath=`${folder}/${id}-mobile.webp`;
  const {error:mobileError}=await storage.upload(mobilePath,mobileBytes,{contentType:"image/webp",upsert:false});
  if(mobileError){
   /* keep unregistered file until safe cleanup is available */
   return fail("모바일 경량본 저장에 실패하여 업로드를 취소했습니다.",500);
  }
  mobileUrl=storage.getPublicUrl(mobilePath).data.publicUrl;
 }
 return Response.json({id,name:file.name.slice(0,200),url:storage.getPublicUrl(path).data.publicUrl,mobileUrl},{status:201});
}

export async function DELETE(request){
 const a=await admin(request);if(a.error)return fail(a.error,a.status);
 const id=new URL(request.url).searchParams.get("id")?.toLowerCase();
 if(!uuid.test(id||""))return fail("삭제할 장식 정보가 올바르지 않아요.",400);
 const {data,error}=await a.client.rpc("begin_hero_decoration_deletion",{p_id:id});
 if(error?.code==="PGRST202")return Response.json({id,physicalDeletionDeferred:true},{status:503});
 if(error)return fail("장식 사용 여부 또는 삭제 보호를 확인하지 못했어요.",503);
 if(data?.status==="used")return Response.json({error:"사용 중인 장식입니다. 사용처에서 제거한 후 다시 시도해 주세요.",usedBy:data.usedBy},{status:409});
 if(data?.status==="missing")return fail("장식 파일을 찾지 못했어요.",404);
 const allowed=new Set([".jpg",".png",".webp","-mobile.webp"].map(suffix=>`${folder}/${id}${suffix}`));
 if(data?.status!=="fenced"||!Array.isArray(data.paths)||data.paths.some(path=>typeof path!=="string"||!path.startsWith(`${folder}/`)||!allowed.has(path.toLowerCase())))return fail("안전한 삭제 범위를 확인하지 못했어요.",503);
 if(data.paths.length){
  const {error:removeError}=await a.client.storage.from(bucket).remove(data.paths);
  if(removeError)return fail("일부 파일이 남아 있을 수 있어요. 삭제를 다시 시도해 주세요.",502);
 }
 const {data:verified,error:verifyError}=await a.client.rpc("finish_hero_decoration_deletion",{p_id:id});
 if(verifyError||verified!==true)return fail("파일 삭제를 확인하지 못했어요. 삭제를 다시 시도해 주세요.",502);
 return Response.json({id,deleted:true});
}
