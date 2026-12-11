import { authenticateInquiry, inquiryJson as json } from "../../../../../lib/inquiry-auth.js";

async function settings(request, save) {
  const auth = await authenticateInquiry(request, { admin: true });
  if (auth.error) return json({ error: auth.error }, auth.status);
  const table = auth.db.from("naver_signup_settings");
  let query;
  if (save) {
    const body = await request.json().catch(() => null);
    if (typeof body?.enabled !== "boolean") return json({ error: "가입 허용 여부를 확인해 주세요." }, 400);
    query = table.update({ enabled: body.enabled }).eq("singleton", true).select("enabled");
  } else {
    query = table.select("enabled").eq("singleton", true);
  }
  const { data, error } = await query.single();
  if (error || typeof data?.enabled !== "boolean") return json({ error: "회원가입 설정을 확인하지 못했습니다." }, 503);
  return json({ enabled: data.enabled });
}

export const GET = request => settings(request, false);
export const POST = request => settings(request, true);
