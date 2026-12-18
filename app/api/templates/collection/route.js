import { createClient } from "@supabase/supabase-js";
import { completedTemplateCategoryToEventKind } from "../../../../lib/completed-template-sample";
import { selectInvitationProgramSample } from "../../../../lib/invitation-program";
const programKinds = new Set(["wedding","gathering","opening","first_birthday","birthday","milestone_birthday"]);
export async function GET(request){
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return Response.json({items:[]});
 const params=new URL(request.url).searchParams,category=params.get("category"),featured=params.get("featured")==="1";
 const supabase=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const programKind=params.get("programKind");
 if(programKind!==null){
  const templateKey=params.get("templateKey")||"";
  if(!programKinds.has(programKind)||templateKey.length>120)return Response.json({error:"행사 유형을 확인해 주세요."},{status:400});
  const [common,individual]=await Promise.all([
   supabase.from("completed_template_sample_defaults").select("sample_content").eq("id",programKind).maybeSingle(),
   templateKey?supabase.from("completed_templates").select("category,sample_content").eq("template_key",templateKey).or("is_visible.eq.true,is_featured.eq.true").maybeSingle():Promise.resolve({data:null})
  ]);
  if(common.error||individual.error)return Response.json({error:"기본 식순을 불러오지 못했어요."},{status:503});
  const own=individual.data&&completedTemplateCategoryToEventKind(individual.data.category)===programKind?individual.data.sample_content?.program:null;
  return Response.json({program:selectInvitationProgramSample(own,common.data?.sample_content?.program)},{headers:{"Cache-Control":"no-store"}});
 }
 let q=supabase.from("completed_templates").select("id,name,template_key,category,price,description,thumbnail_1_url,thumbnail_2_url,hero_preset_id,body_template_id,sort_order,is_visible,is_featured").order("sort_order").order("created_at");
 if(featured)q=q.eq("is_featured",true);else q=q.eq("is_visible",true);
 if(category)q=q.eq("category",category);
 const {data,error}=await q;if(error)return Response.json({items:[]},{status:500});
 // Preserve database sort_order / created_at ordering within each category.
 const categoryOrder=["wedding","gathering","opening","first-birthday","birthday","milestone_birthday"];
 const rank=value=>{const index=categoryOrder.indexOf(value);return index<0?categoryOrder.length:index;};
 const items=[...(data||[])].sort((a,b)=>rank(a.category)-rank(b.category));
 return Response.json({items});
}
