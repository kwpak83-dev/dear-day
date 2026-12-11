import { isHeroCurvature } from "../../../../lib/hero-text-curve.mjs";
import { normalizeHeroBinding } from "../../../../lib/hero-text-binding";
import { HERO_DECOR_LABEL_LIMIT, validHeroDecorAdditionSlots } from "../../../../lib/hero-decor-overrides.mjs";
import { isHeroTextWidthPercent } from "../../../../lib/hero-text-width.mjs";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { HERO_FONTS } from "../../../../lib/hero-fonts";

const json = (body, status = 200) => NextResponse.json(body, { status });
const statuses = new Set(["draft", "on_sale", "stopped"]);
const eventKinds = new Set(["wedding","first_birthday","birthday","milestone_birthday","gathering","opening","baby_shower","bridal_shower","anniversary","housewarming","graduation","corporate","party","other"]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const heroModes = new Set(["photo", "frame", "illustration"]);
const heroRatios = new Set(["4:5", "1:1", "3:4", "2:3", "9:16", "16:9"]);
const heroDisplayKeys = ["eyebrow","eventLabel","title","relations","detail","note","schedule","venue"];
const optionalHeroDisplayKeys = ["milestone_event","milestone_person","milestone_host","venue_detail"];
const defaultDisplay = Object.fromEntries(heroDisplayKeys.map((key) => [key, true]));
const defaultConfig = { mode:"photo", aspectRatio:"4:5", positionX:50, positionY:50, textYPercent:50, scheduleFontSize:11, nameFontSize:21, nameFontFamily:"inherit", nameFontWeight:400, nameLineHeight:1.5, nameLetterSpacing:0, nameTextAlign:"center", nameColor:"#ffffff", separatorFontSize:16, separatorColor:"#d8b985", zoom:1, photoGrayscale:0, overlayColor:"#000000", overlayOpacity:0, headerVisible:true, mastheadVisible:true, mastheadText:"", display:defaultDisplay };

async function getAdmin(request) {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL, publishableKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, serviceRoleKey=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const token=request.headers.get("authorization")?.replace(/^Bearer\s+/i,"");
  if(!url||!publishableKey||!serviceRoleKey) return {error:"관리자 서비스를 준비하지 못했어요.",status:503};
  if(!token) return {error:"로그인이 필요합니다.",status:401};
  const serverClient=createClient(url,serviceRoleKey,{auth:{autoRefreshToken:false,persistSession:false}});
  const {data:{user},error}=await serverClient.auth.getUser(token);
  if(error||!user) return {error:"로그인이 만료되었습니다.",status:401};
  const adminClient=createClient(url,publishableKey,{global:{headers:{Authorization:`Bearer ${token}`}},auth:{autoRefreshToken:false,persistSession:false}});
  const {data:isAdmin,error:adminError}=await adminClient.rpc("is_admin");
  if(adminError) return {error:"관리자 권한을 확인하지 못했어요.",status:500};
  if(isAdmin!==true) return {error:"관리자만 접근할 수 있습니다.",status:403};
  return {serverClient};
}
const decimal=(value,min,max)=>typeof value==="number"&&Number.isFinite(value)&&value>=min&&value<=max;
const hex=(value)=>typeof value==="string"&&/^#[0-9a-fA-F]{6}$/.test(value);
const fontIds=new Set(HERO_FONTS.map((font)=>font.id));
const validFadeUp=(value)=>value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).every(key=>["enabled","duration","delay"].includes(key))&&typeof value.enabled==="boolean"&&[0.4,0.6,0.8,1,1.5,2].includes(value.duration)&&[0,0.2,0.3,0.5,0.8,1,1.5,2].includes(value.delay);
function validConfig(value){
  if(!value||typeof value!=="object"||Array.isArray(value)) return false;
  const allowed=["mode","aspectRatio","positionX","positionY","textYPercent","scheduleFontSize","nameFontSize","nameFontFamily","nameFontWeight","nameLineHeight","nameLetterSpacing","nameTextAlign","nameColor","separatorFontSize","separatorColor","zoom","photoGrayscale","overlayColor","overlayOpacity","headerVisible","mastheadVisible","mastheadText","display","textLayers","decorLayers","heroBackdrop","heroCenterPanel","heroCenterPanelCopy","photoFrame","photoFadeUp","photoEffects","intro","photoLayers"];
  if(Object.keys(value).some((key)=>!allowed.includes(key))) return false;
  const baseValid=heroModes.has(value.mode)&&heroRatios.has(value.aspectRatio)
    &&decimal(value.positionX,0,100)&&decimal(value.positionY,0,100)
    &&decimal(value.textYPercent,0,100)&&Number.isInteger(value.scheduleFontSize)
    &&decimal(value.scheduleFontSize,8,24)
    &&(value.nameFontSize===undefined||Number.isInteger(value.nameFontSize)&&decimal(value.nameFontSize,8,72))
    &&(value.nameFontFamily===undefined||value.nameFontFamily==="inherit"||fontIds.has(value.nameFontFamily))
    &&(value.nameFontWeight===undefined||[300,400,500,600,700,800].includes(value.nameFontWeight))
    &&(value.nameLineHeight===undefined||decimal(value.nameLineHeight,.8,2.5))
    &&(value.nameLetterSpacing===undefined||decimal(value.nameLetterSpacing,-5,15))
    &&(value.nameTextAlign===undefined||["left","center","right"].includes(value.nameTextAlign))
    &&(value.nameColor===undefined||hex(value.nameColor))
    &&(value.separatorFontSize===undefined||Number.isInteger(value.separatorFontSize)&&decimal(value.separatorFontSize,8,72))
    &&(value.separatorColor===undefined||hex(value.separatorColor))
    &&decimal(value.zoom,.5,2)
    &&(value.photoGrayscale===undefined||decimal(value.photoGrayscale,0,100))
    &&hex(value.overlayColor)&&decimal(value.overlayOpacity,0,1)
    &&typeof value.headerVisible==="boolean"&&typeof value.mastheadVisible==="boolean"
    &&typeof value.mastheadText==="string"&&value.mastheadText.length<=60
    &&value.display&&typeof value.display==="object"&&!Array.isArray(value.display)
    &&heroDisplayKeys.every((key)=>typeof value.display[key]==="boolean")
    &&Object.keys(value.display).every((key)=>[...heroDisplayKeys,...optionalHeroDisplayKeys].includes(key)&&typeof value.display[key]==="boolean");
  if(!baseValid)return false;
  if(value.photoFrame!==undefined){const f=value.photoFrame;if(!f||typeof f!=="object"||Array.isArray(f)||Object.keys(f).some(k=>!["shape","width","height","x","y","borderColor","borderWidth","shadow","shadowBlur","rotation","imageX","imageY","imageZoom","autoPan","panBaseX","panBaseY","borderStyle"].includes(k))||!["default","rectangle","rounded","oval","circle","arch"].includes(f.shape)||!Number.isInteger(f.width)||!decimal(f.width,40,100)||!Number.isInteger(f.height)||!decimal(f.height,40,100)||!decimal(f.x,0,100)||!decimal(f.y,0,100)||!hex(f.borderColor)||!Number.isInteger(f.borderWidth)||!decimal(f.borderWidth,0,12)||typeof f.shadow!=="boolean"||!Number.isInteger(f.shadowBlur)||!decimal(f.shadowBlur,0,40)||(f.rotation!==undefined&&!decimal(f.rotation,-45,45))||(f.imageX!==undefined&&!decimal(f.imageX,0,100))||(f.imageY!==undefined&&!decimal(f.imageY,0,100))||(f.imageZoom!==undefined&&!decimal(f.imageZoom,1,3))||(f.autoPan!==undefined&&typeof f.autoPan!=="boolean")||(f.panBaseX!==undefined&&f.panBaseX!==null&&!decimal(f.panBaseX,0,100))||(f.panBaseY!==undefined&&f.panBaseY!==null&&!decimal(f.panBaseY,0,100))||(f.borderStyle!==undefined&&!["solid","double","dashed","dotted"].includes(f.borderStyle)))return false;}
  if(value.heroCenterPanel!==undefined){const p=value.heroCenterPanel;if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!["enabled","inheritBody","width","height","x","y","radius","fadeMode","fadeStrength","color","opacity"].includes(k))||typeof p.enabled!=="boolean"||typeof p.inheritBody!=="boolean"||!Number.isInteger(p.width)||!decimal(p.width,1,100)||(p.height!==undefined&&(!Number.isInteger(p.height)||!decimal(p.height,1,100)))||(p.x!==undefined&&(!Number.isInteger(p.x)||!decimal(p.x,0,100)))||(p.y!==undefined&&(!Number.isInteger(p.y)||!decimal(p.y,0,100)))||(p.radius!==undefined&&(!Number.isInteger(p.radius)||!decimal(p.radius,0,100)))||(p.fadeMode!==undefined&&!["solid","radial","horizontal","vertical"].includes(p.fadeMode))||(p.fadeStrength!==undefined&&(!Number.isInteger(p.fadeStrength)||!decimal(p.fadeStrength,0,100)))||!hex(p.color)||!Number.isInteger(p.opacity)||!decimal(p.opacity,0,100))return false;}
  if(value.heroCenterPanelCopy!==undefined&&value.heroCenterPanelCopy!==null){
    const p=value.heroCenterPanelCopy;
    if(!p||typeof p!=="object"||Array.isArray(p)
      ||Object.keys(p).some(k=>!["enabled","width","height","x","y","radius","fadeMode","fadeStrength","color","opacity","autoFitToDisplay","autoFitSchedule","autoFitVenue"].includes(k))
      ||p.enabled!==true
      ||!Number.isInteger(p.width)||!decimal(p.width,1,100)
      ||!Number.isInteger(p.height)||!decimal(p.height,1,100)
      ||!Number.isInteger(p.x)||!decimal(p.x,0,100)
      ||!Number.isInteger(p.y)||!decimal(p.y,0,100)
      ||!Number.isInteger(p.radius)||!decimal(p.radius,0,100)
      ||!["solid","radial","horizontal","vertical"].includes(p.fadeMode)
      ||!Number.isInteger(p.fadeStrength)||!decimal(p.fadeStrength,0,100)
      ||!hex(p.color)||!Number.isInteger(p.opacity)||!decimal(p.opacity,0,100)||(p.autoFitToDisplay!==undefined&&typeof p.autoFitToDisplay!=="boolean")||(p.autoFitSchedule!==undefined&&typeof p.autoFitSchedule!=="boolean")||(p.autoFitVenue!==undefined&&typeof p.autoFitVenue!=="boolean"))return false;
  }
  if(value.heroBackdrop!==undefined){const b=value.heroBackdrop;if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).some(k=>!["mode","color","endColor","angle","pattern","patternColor","patternSize","patternOpacity"].includes(k))||!["inherit","solid","gradient","pattern"].includes(b.mode)||!hex(b.color)||!hex(b.endColor)||!decimal(b.angle,0,360)||!["dots","grid","diagonal","stripes","cross","checker","diamonds","waves","horizontal","confetti"].includes(b.pattern)||!hex(b.patternColor)||!Number.isInteger(b.patternSize)||!decimal(b.patternSize,8,80)||!decimal(b.patternOpacity,0,1))return false;}
  if(value.photoLayers!==undefined){
    const layers=value.photoLayers;
    if(!Array.isArray(layers)||layers.length>3)return false;
    const ids=new Set();
    for(const layer of layers){
      if(!layer||typeof layer!=="object"||Array.isArray(layer)||Object.keys(layer).some(k=>!["id","role","sampleAssetId","samplePhotoPath","x","y","width","height","imageX","imageY","imageZoom","grayscale","radius","borderWidth","borderColor","shadow","shadowBlur","rotation"].includes(k)))return false;
      if(typeof layer.id!=="string"||!/^[a-zA-Z0-9_-]{1,80}$/.test(layer.id)||ids.has(layer.id))return false;
      ids.add(layer.id);
      if(layer.samplePhotoPath!==undefined&&layer.samplePhotoPath!==null&&(typeof layer.samplePhotoPath!=="string"||!/^hero-presets\/[0-9a-f-]{36}\/photo-slots\/[0-9a-f-]{36}\.(jpg|png|webp)$/i.test(layer.samplePhotoPath)))return false;
      if(layer.sampleAssetId!==undefined&&layer.sampleAssetId!==null&&(typeof layer.sampleAssetId!=="string"||!/^[0-9a-f-]{36}$/i.test(layer.sampleAssetId)))return false;
      if(!["groom","bride","general"].includes(layer.role)||!decimal(layer.x,0,100)||!decimal(layer.y,0,100)||!decimal(layer.width,1,100)||!decimal(layer.height,1,100)||!decimal(layer.imageX,0,100)||!decimal(layer.imageY,0,100)||!decimal(layer.imageZoom,1,3)||(layer.grayscale!==undefined&&(!Number.isInteger(layer.grayscale)||!decimal(layer.grayscale,0,100)))||!Number.isInteger(layer.radius)||!decimal(layer.radius,0,100)||!Number.isInteger(layer.borderWidth)||!decimal(layer.borderWidth,0,12)||!hex(layer.borderColor)||typeof layer.shadow!=="boolean"||!Number.isInteger(layer.shadowBlur)||!decimal(layer.shadowBlur,0,40)||!decimal(layer.rotation,-45,45))return false;
    }
  }
  if(value.photoFadeUp!==undefined&&!validFadeUp(value.photoFadeUp))return false;
  if(value.photoEffects!==undefined){
    const fx=value.photoEffects;
    const keys=["fadeMode","fadeStrength","brightness","contrast","saturation","warmth","vignette"];
    if(!fx||typeof fx!=="object"||Array.isArray(fx)||Object.keys(fx).some(k=>!keys.includes(k))
      ||!["none","radial","horizontal","vertical"].includes(fx.fadeMode)
      ||!decimal(fx.fadeStrength,0,100)||!decimal(fx.brightness,50,150)
      ||!decimal(fx.contrast,50,150)||!decimal(fx.saturation,0,200)
      ||!decimal(fx.warmth,0,100)||!decimal(fx.vignette,0,100))return false;
  }

  if(value.intro!==undefined){const i=value.intro;if(!i||typeof i!=="object"||Array.isArray(i)||Object.keys(i).some(k=>!["enabled","text","fontId","fontSize","textColor","backgroundColor","writeDuration","holdDuration","fadeDuration"].includes(k))||typeof i.enabled!=="boolean"||typeof i.text!=="string"||i.text.length>80||!fontIds.has(i.fontId)||!Number.isInteger(i.fontSize)||!decimal(i.fontSize,16,72)||!hex(i.textColor)||!hex(i.backgroundColor)||![0.8,1.2,1.8,2.5,3].includes(i.writeDuration)||![0.3,0.5,0.8,1,1.5,2].includes(i.holdDuration)||![0.3,0.5,0.6,0.8,1].includes(i.fadeDuration))return false;}
  if(value.decorLayers!==undefined){
    if(!Array.isArray(value.decorLayers)||value.decorLayers.length>24)return false;
    if(!value.decorLayers.every((layer)=>layer&&typeof layer==="object"&&!Array.isArray(layer)
      &&typeof layer.id==="string"&&layer.id.length>0&&layer.id.length<=100
      &&typeof layer.assetId==="string"&&uuid.test(layer.assetId)
      &&(layer.userReplaceable===undefined||typeof layer.userReplaceable==="boolean")
      &&(layer.replacementLabel===undefined||(typeof layer.replacementLabel==="string"&&layer.replacementLabel.length<=HERO_DECOR_LABEL_LIMIT))
      &&(layer.userReplaceable!==true||/^[a-zA-Z0-9_-]{1,100}$/.test(layer.id))
      &&decimal(layer.x,0,100)&&decimal(layer.y,0,100)&&decimal(layer.width,1,100)
      &&(layer.scaleX===undefined||decimal(layer.scaleX,10,300))&&(layer.scaleY===undefined||decimal(layer.scaleY,10,300))
      &&decimal(layer.rotation,-180,180)&&decimal(layer.opacity,0,1)
      &&Number.isInteger(layer.zIndex)&&layer.zIndex>=0&&layer.zIndex<=100
      &&typeof layer.visible==="boolean"))return false;
    if(!validHeroDecorAdditionSlots(value.decorLayers))return false;
    if(new Set(value.decorLayers.map((layer)=>layer.id)).size!==value.decorLayers.length)return false;
  }
  if(value.textLayers===undefined)return true;
  if(!Array.isArray(value.textLayers)||value.textLayers.length>12)return false;

  return value.textLayers.every((layer)=>layer&&typeof layer==="object"&&!Array.isArray(layer)
    &&Object.keys(layer).every((key)=>["id","text","fontId","fontSize","fontWeight","color","x","y","align","stroke","shadow","opacity","letterSpacing","lineHeight","rotation","gradient","source","binding","displayBinding","heroDisplayAutoCreated","visible","fadeUp","curvature","textWidthEnabled","textWidthPercent"].includes(key))
    &&typeof layer.id==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(layer.id)
    &&typeof layer.text==="string"&&layer.text.length<=200
    &&typeof layer.fontId==="string"&&fontIds.has(layer.fontId)
    &&(layer.fontSize===undefined||Number.isInteger(layer.fontSize)&&decimal(layer.fontSize,8,100))
    &&(layer.fontWeight===undefined||[400,700].includes(layer.fontWeight))
    &&(layer.color===undefined||hex(layer.color))
    &&(layer.x===undefined||decimal(layer.x,0,100))
    &&(layer.y===undefined||decimal(layer.y,0,100))
    &&(layer.align===undefined||["left","center","right"].includes(layer.align))
    &&(layer.binding==null||normalizeHeroBinding(layer.binding)!==null)
    &&(layer.curvature===undefined||isHeroCurvature(layer.curvature))
    &&(layer.textWidthEnabled===undefined||typeof layer.textWidthEnabled==="boolean")
    &&(layer.textWidthPercent===undefined||isHeroTextWidthPercent(layer.textWidthPercent))
    &&(layer.source===undefined||["custom","title","name","full_name","event_title","event_subtitle","venue_detail","parent1","parent2","host","note","schedule","venue"].includes(layer.source))
    &&(layer.displayBinding===undefined||["title","detail","note","schedule","venue","milestone_event","milestone_person","milestone_host","venue_detail"].includes(layer.displayBinding))
    &&(layer.heroDisplayAutoCreated===undefined||typeof layer.heroDisplayAutoCreated==="boolean")
    &&(layer.visible===undefined||typeof layer.visible==="boolean")
    &&(layer.stroke===undefined||(layer.stroke&&typeof layer.stroke==="object"&&!Array.isArray(layer.stroke)&&typeof layer.stroke.enabled==="boolean"&&hex(layer.stroke.color)&&decimal(layer.stroke.width,0,6)))
    &&(layer.shadow===undefined||(layer.shadow&&typeof layer.shadow==="object"&&!Array.isArray(layer.shadow)&&typeof layer.shadow.enabled==="boolean"&&hex(layer.shadow.color)&&decimal(layer.shadow.x,-20,20)&&decimal(layer.shadow.y,-20,20)&&decimal(layer.shadow.blur,0,30)&&decimal(layer.shadow.opacity,0,1)))
    &&(layer.fadeUp===undefined||validFadeUp(layer.fadeUp))
    &&(layer.opacity===undefined||decimal(layer.opacity,0,1))
    &&(layer.letterSpacing===undefined||decimal(layer.letterSpacing,-15,20))
    &&(layer.lineHeight===undefined||decimal(layer.lineHeight,.8,2.5))
    &&(layer.rotation===undefined||decimal(layer.rotation,-180,180))
    &&(layer.gradient===undefined||(layer.gradient&&typeof layer.gradient==="object"&&!Array.isArray(layer.gradient)&&typeof layer.gradient.enabled==="boolean"&&hex(layer.gradient.start)&&hex(layer.gradient.end)&&decimal(layer.gradient.angle,0,360))))
    &&new Set(value.textLayers.map((layer)=>layer.id)).size===value.textLayers.length;
}
function fields(body){
  if(!body||typeof body!=="object"||Array.isArray(body)) return null;
  const {name,preset_key,description,status,is_visible,sort_order,config}=body;
  if(!eventKinds.has(body.event_kind)) return null;
  const event_kind=body.event_kind;
  if(typeof name!=="string"||!name.trim()||name.trim().length>100) return null;
  if(typeof preset_key!=="string"||!/^[a-z0-9][a-z0-9_-]{2,79}$/.test(preset_key.trim())) return null;
  if(typeof description!=="string"||description.length>2000||!statuses.has(status)||typeof is_visible!=="boolean"||!Number.isInteger(sort_order)||sort_order < -10000||sort_order > 10000||!validConfig(config)) return null;
  return {name:name.trim(),preset_key:preset_key.trim(),description:description.trim(),status,is_visible,sort_order,event_kind,config};
}
export async function GET(request){
  const auth=await getAdmin(request); if(auth.error) return json({error:auth.error},auth.status);
  const {data,error}=await auth.serverClient.from("hero_presets").select("id,name,preset_key,description,status,is_visible,sort_order,event_kind,config,created_at,updated_at").order("sort_order").order("created_at");
  if(error){ console.error("Hero preset list failed", { code:error.code, message:error.message, details:error.details, hint:error.hint }); return json({error:`Hero 프리셋 목록 오류: ${error.message}`},500); }
  return json({presets:data||[]});
}
export async function POST(request){
  const auth=await getAdmin(request); if(auth.error) return json({error:auth.error},auth.status);
  const value=fields(await request.json().catch(()=>null)); if(!value) return json({error:"Hero 프리셋 정보를 확인해 주세요."},400);
  const id=randomUUID(); const {error}=await auth.serverClient.from("hero_presets").insert({id,...value});
  if(error?.code==="23505") return json({error:"이미 사용 중인 preset key예요."},409);
  if(error?.code==="DD001") return json({error:"삭제 중이거나 파일이 없는 HERO 장식이 있어요. 라이브러리를 새로고침하고 해당 장식을 제거해 주세요."},409);
  if(error) return json({error:"Hero 프리셋을 등록하지 못했어요."},500);
  return json({id},201);
}
export async function PATCH(request){
  const auth=await getAdmin(request); if(auth.error) return json({error:auth.error},auth.status);
  const body=await request.json().catch(()=>null); if(!uuid.test(body?.id||"")) return json({error:"Hero 프리셋 정보가 올바르지 않아요."},400);
  const value=fields(body); if(!value) return json({error:"Hero 프리셋 정보를 확인해 주세요."},400);
  const {data:existing,error:lookup}=await auth.serverClient.from("hero_presets").select("id,preset_key").eq("id",body.id).maybeSingle();
  if(lookup) return json({error:"Hero 프리셋을 확인하지 못했어요."},500); if(!existing) return json({error:"Hero 프리셋을 찾지 못했어요."},404);
  if(existing.preset_key!==value.preset_key) return json({error:"기존 preset key는 변경할 수 없어요."},400);
  const {preset_key:_key,...updates}=value; updates.updated_at=new Date().toISOString();
  const {data:saved,error}=await auth.serverClient.from("hero_presets").update(updates).eq("id",body.id).select("id,name,preset_key,description,status,is_visible,sort_order,event_kind,config,created_at,updated_at").single();
  if(error?.code==="DD001") return json({error:"삭제 중이거나 파일이 없는 HERO 장식이 있어요. 라이브러리를 새로고침하고 해당 장식을 제거해 주세요."},409);
  if(error||!saved) return json({error:"Hero 프리셋을 수정하지 못했어요."},500);
  return json({id:body.id,preset:saved});
}
export { defaultConfig };
