import { NextResponse } from "next/server";
import {
  diagnosticAccessCookie, diagnosticSecret, equalDiagnosticValue, hasDiagnosticAccess, signDiagnosticAccess,
} from "../../../lib/phone-diagnostics-access.js";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

export function GET(request) {
  if (!diagnosticSecret()) return new Response(null, { status: 404, headers });
  if (request.nextUrl.searchParams.has("access")) {
    return new Response(null, { status: hasDiagnosticAccess(request) ? 204 : 404, headers });
  }
  const mode = request.nextUrl.searchParams.get("mode");
  if (mode !== "purchase" && mode !== "login") return new Response(null, { status: 404, headers });
  return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>디어데이 실기기 진단</title><h1>디어데이 실기기 진단</h1>
<form method="post"><input type="hidden" name="mode" value="${mode}">
<label>진단 코드 <input name="code" type="password" autocomplete="off" required></label>
<button type="submit">열기</button></form></html>`, {
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" },
  });
}

export async function POST(request) {
  const secret = diagnosticSecret();
  if (!secret || request.headers.get("origin") !== request.nextUrl.origin) {
    return new Response(null, { status: 404, headers });
  }
  const form = await request.formData().catch(() => null);
  const mode = form?.get("mode");
  if ((mode !== "purchase" && mode !== "login") || !equalDiagnosticValue(secret, form?.get("code"))) {
    return new Response("진단 코드를 확인해 주세요.", { status: 403, headers });
  }
  const target = mode === "purchase" ? "/?purchase-diagnostics=1" : "/?phone-diagnostics=1";
  const response = NextResponse.redirect(new URL(target, request.url), { status: 303, headers });
  response.cookies.set(diagnosticAccessCookie, signDiagnosticAccess(secret, Date.now() + 600000), {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 600, path: "/",
  });
  return response;
}
