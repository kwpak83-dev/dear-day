import { NextResponse } from "next/server";
import {
  diagnosticAccessCookie, diagnosticSecret, equalDiagnosticValue, hasDiagnosticAccess, signDiagnosticAccess,
} from "../../../lib/phone-diagnostics-access.js";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
const htmlHeaders = { ...headers, "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" };
const purchaseEvents = {
  "browser-client": [true, false],
  "tab-open-handle": [true, false, "exception"],
  "tab-close": ["exception"],
  "tab-closed-immediate": [true, false],
  "tab-closed-after-500ms": [true, false],
  session: ["present", "error", "absent", "exception"],
  "same-session-user": [true, false],
  "tab-opener": ["exception"],
  "tab-navigation": ["replace-returned", "assign-returned", "tab-already-closed", "exception"],
  "recipient-login-required": ["GET", "POST"],
  GET: ["exception"],
  POST: ["exception"],
  "save-draft": ["failed"],
  "editor-return": ["saved", "restored", "automatic-started", "automatic-response", "automatic-unavailable"],
};

export function GET(request) {
  if (!diagnosticSecret()) return new Response(null, { status: 404, headers });
  if (request.nextUrl.searchParams.has("access")) {
    return new Response(null, { status: hasDiagnosticAccess(request) ? 204 : 404, headers });
  }
  const mode = request.nextUrl.searchParams.get("mode");
  if (mode !== "purchase" && mode !== "login") return new Response(null, { status: 404, headers });
  if (request.nextUrl.searchParams.has("activated")) {
    const active = hasDiagnosticAccess(request);
    return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>디어데이 실기기 진단</title><h1>${active ? "진단 활성화 완료" : "진단 비활성"}</h1>
<p>${active ? "서명 쿠키 검증 성공. 10분 동안 같은 브라우저에서 진단할 수 있습니다." : "서명 쿠키를 확인할 수 없습니다. 같은 브라우저에서 진단 코드를 다시 입력해 주세요."}</p>
<a href="${active ? "/" : "/api/phone-diagnostics?mode=" + mode}">${active ? "디어데이에서 테스트 계속" : "진단 코드 다시 입력"}</a></html>`,
    { status: active ? 200 : 403, headers: htmlHeaders });
  }
  return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>디어데이 실기기 진단</title><h1>디어데이 실기기 진단</h1>
<form method="post"><input type="hidden" name="mode" value="${mode}">
<label>진단 코드 <input name="code" type="password" autocomplete="off" required></label>
<button type="submit">열기</button></form></html>`, {
    headers: htmlHeaders,
  });
}

export async function POST(request) {
  const secret = diagnosticSecret();
  if (!secret || request.headers.get("origin") !== request.nextUrl.origin) {
    return new Response(null, { status: 404, headers });
  }
  if (request.nextUrl.searchParams.has("event")) {
    if (!hasDiagnosticAccess(request)) return new Response(null, { status: 404, headers });
    const event = await request.json().catch(() => null);
    const { stage, result } = event || {};
    const allowed = typeof stage === "string" && Object.hasOwn(purchaseEvents, stage) &&
      (purchaseEvents[stage].includes(result) ||
        ((stage === "GET" || stage === "POST") && Number.isInteger(result) && result >= 100 && result <= 599));
    if (!allowed) return new Response(null, { status: 400, headers });
    console.info("[phone-diagnostic] purchase browser", JSON.stringify({ stage, result }));
    return new Response(null, { status: 204, headers });
  }
  const form = await request.formData().catch(() => null);
  const mode = form?.get("mode");
  if ((mode !== "purchase" && mode !== "login") || !equalDiagnosticValue(secret, form?.get("code"))) {
    return new Response("진단 코드를 확인해 주세요.", { status: 403, headers });
  }
  const response = NextResponse.redirect(new URL("/api/phone-diagnostics?activated=1&mode=" + mode, request.url),
    { status: 303, headers });
  response.cookies.set(diagnosticAccessCookie, signDiagnosticAccess(secret, Date.now() + 600000), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/",
  });
  response.cookies.set("dd-phone-diagnostics-hint", "1", {
    secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/",
  });
  return response;
}
