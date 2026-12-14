import { NextResponse } from "next/server";
import { authenticateInquiry, inquiryJson as json } from "../../../../lib/inquiry-auth";
import { hashWithdrawalState, newWithdrawalState, protectedWithdrawalIds, withdrawalCookieOptions, withdrawalDb, withdrawalEnabled, withdrawalStateCookie, withdrawalStatusCookie } from "../../../../lib/account-withdrawal";

export async function GET(request) {
  const statusKey = request.cookies.get(withdrawalStatusCookie)?.value;
  if (statusKey && /^[0-9a-f-]{36}$/i.test(statusKey)) {
    const db = withdrawalDb();
    if (!db) return json({ error: "처리 상태를 확인하지 못했어요." }, 503);
    const { data, error } = await db.from("account_withdrawals").select("completed_at,provider_revoked,last_error")
      .eq("status_key", statusKey).maybeSingle();
    if (error) return json({ error: "처리 상태를 확인하지 못했어요." }, 503);
    if (data) return json({ status: data.completed_at ? "complete" : "processing", providerRevoked: data.provider_revoked, retrying: Boolean(data.last_error) });
  }
  if (!withdrawalEnabled()) return json({ error: "회원탈퇴 서비스를 준비 중이에요." }, 503);
  const auth = await authenticateInquiry(request);
  if (auth.error) return json({ error: auth.error }, auth.status);
  const { data, error } = await auth.db.rpc("account_withdrawal_summary", { p_user: auth.user.id });
  if (error || !data) return json({ error: "탈퇴 안내를 불러오지 못했어요." }, 503);
  return json({ ...data, protected: data.protected || protectedWithdrawalIds().includes(auth.user.id) });
}

export async function POST(request) {
  if (!withdrawalEnabled()) return json({ error: "회원탈퇴 서비스를 준비 중이에요." }, 503);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "요청을 확인해 주세요." }, 403);
  const auth = await authenticateInquiry(request);
  if (auth.error) return json({ error: auth.error }, auth.status);
  if (protectedWithdrawalIds().includes(auth.user.id)) return json({ error: "보호된 운영 계정입니다." }, 403);
  const body = await request.json().catch(() => null);
  if (body?.agreed !== true || body.confirmation !== "회원탈퇴") return json({ error: "탈퇴 확인 내용을 다시 확인해 주세요." }, 400);
  const clientId = process.env.NAVER_CLIENT_ID;
  if (!clientId || !process.env.NAVER_CLIENT_SECRET) return json({ error: "네이버 인증을 시작하지 못했어요." }, 503);
  const state = newWithdrawalState();
  const { data, error } = await auth.db.rpc("open_account_withdrawal", { p_user: auth.user.id, p_hash: hashWithdrawalState(state) });
  if (error) return json({ error: "네이버 인증을 시작하지 못했어요." }, 503);
  if (data !== true) return json({ error: "이 계정은 탈퇴를 시작할 수 없어요." }, 403);
  const authorize = new URL("https://nid.naver.com/oauth2.0/authorize");
  authorize.search = new URLSearchParams({
    client_id: clientId, response_type: "code", auth_type: "reauthenticate", state,
    redirect_uri: new URL("/api/auth/naver/callback", request.url).toString(),
  }).toString();
  const response = NextResponse.json({ authorize: authorize.toString() }, { headers: { "Cache-Control": "no-store" } });
  response.cookies.set(withdrawalStateCookie, state, withdrawalCookieOptions);
  return response;
}
