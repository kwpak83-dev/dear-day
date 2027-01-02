import { smartstoreAllowed } from "../../../../../lib/smartstore/audience";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getSafeAuthReturnPath } from "../../../../../lib/auth-return-url";
import { TERMS_VERSION, PRIVACY_VERSION } from "../../../../../lib/consent";
import { recordNaverRecipient, normalizeRecipient, recipientKeys } from "../../../../../lib/smartstore/recipient";
import { finishNaverWithdrawal, withdrawalEnabled, withdrawalRedirect, withdrawalStateCookie } from "../../../../../lib/account-withdrawal";
import { hasDiagnosticAccess } from "../../../../../lib/phone-diagnostics-access.js";

export const maxDuration = 60;

const NAVER_TOKEN_URL = "https://nid.naver.com/oauth2.0/token";
const NAVER_PROFILE_URL = "https://openapi.naver.com/v1/nid/me";
const NAVER_AGREEMENT_URL = "https://openapi.naver.com/v1/nid/agreement";
const REQUIRED_TERMS = ["dearday_terms", "dearday_privacy"];

async function getNaverConsentDates(accessToken, clientId) {
  try {
    const response = await fetch(NAVER_AGREEMENT_URL, {
      headers: { Authorization: "Bearer " + accessToken }, cache: "no-store",
    });
    if (!response.ok) throw new Error("agreement-http-" + response.status);
    const data = await response.json();
    if (data?.result !== "success" || !Array.isArray(data.agreementInfos)) throw new Error("agreement-response");
    const dates = {};
    for (const entry of data.agreementInfos) {
      if (entry?.clientId !== clientId || !REQUIRED_TERMS.includes(entry?.termCode)) continue;
      const date = new Date(entry.agreeDate);
      if (Number.isNaN(date.getTime())) continue;
      dates[entry.termCode] = date.toISOString();
    }
    return REQUIRED_TERMS.every((tag) => dates[tag]) ? dates : null;
  } catch (error) {
    console.warn("[naver] Service agreement verification unavailable", error instanceof Error ? error.message : "unknown");
    return null;
  }
}


function failure(request, reason) {
  console.error("Naver login failed:", reason);
  return NextResponse.redirect(new URL("/?login=naver-error&reason=" + reason, request.url));
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const withdrawal = state?.startsWith("wd.");
  const expectedState = request.cookies.get(withdrawal ? withdrawalStateCookie : "dear-day-naver-state")?.value;
  const diagnose = !withdrawal && hasDiagnosticAccess(request);
  const failed = reason => {
    if (withdrawal) return withdrawalRedirect(request, "not-confirmed");
    if (diagnose) console.info("[phone-diagnostic] naver failure", reason);
    return failure(request, reason);
  };
  if (withdrawal && !withdrawalEnabled()) return failed("disabled");
  const returnPath = getSafeAuthReturnPath(request.cookies.get("dear-day-naver-return")?.value);
  const clientId = process.env.NAVER_CLIENT_ID;
  const clientSecret = process.env.NAVER_CLIENT_SECRET;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  const missingServerConfig = !clientId || !clientSecret || !supabaseUrl || !serviceRoleKey;
  if (!code || !state || state !== expectedState || missingServerConfig) {
    if (diagnose) console.info("[phone-diagnostic] naver callback prerequisites", JSON.stringify({
      codeMissing: !code,
      stateCookieMissing: !expectedState,
      stateParameterMissing: !state,
      stateMismatch: Boolean(state && expectedState && state !== expectedState),
      serverConfigMissing: missingServerConfig,
    }));
    return failed("config-or-state");
  }

  const tokenUrl = new URL(NAVER_TOKEN_URL);
  tokenUrl.searchParams.set("grant_type", "authorization_code");
  tokenUrl.searchParams.set("client_id", clientId);
  tokenUrl.searchParams.set("client_secret", clientSecret);
  tokenUrl.searchParams.set("code", code);
  tokenUrl.searchParams.set("state", state);

  const tokenResponse = await fetch(tokenUrl, { cache: "no-store" });
  if (!tokenResponse.ok) return failed("token-" + tokenResponse.status);
  const token = await tokenResponse.json();
  if (!token.access_token) return failed("missing-token");

  const profileResponse = await fetch(NAVER_PROFILE_URL, { cache: "no-store", headers: { Authorization: "Bearer " + token.access_token } });
  if (!profileResponse.ok) return failed("profile-" + profileResponse.status);
  const profile = await profileResponse.json();
  const naverId = profile?.response?.id;
  if (!naverId) return failed("missing-profile");

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  if (withdrawal) return finishNaverWithdrawal(request, supabase, state, naverId, token.access_token);
  const email = "naver-" + naverId + "@accounts.dear-day.com";
  const { data: access, error: accessError } = await supabase.rpc("naver_login_access", { p_email: email });
  if (accessError || !access || !Object.hasOwn(access, "user_id")) return failed("login-access");
  let userId = access.user_id;
  if (diagnose) {
    const superusers = (process.env.DEARDAY_SUPER_ADMIN_IDS || "").split(",").map(id => id.trim()).filter(Boolean);
    console.info("[phone-diagnostic] naver profile", JSON.stringify({
      matchedExisting: Boolean(userId),
      superuserMatch: superusers.length ? Boolean(userId && superusers.includes(userId)) : null,
      signupEnabled: access.signup_enabled === true,
      withdrawing: access.withdrawing === true,
    }));
  }
  function signupNotice(path) {
    const closed = NextResponse.redirect(new URL(path, request.url));
    closed.cookies.delete("dear-day-naver-state");
    closed.cookies.delete("dear-day-naver-return");
    return closed;
  }
  if (access.withdrawing) return signupNotice("/my-profile?withdrawal=processing");
  if (!userId && access.signup_enabled !== true) return signupNotice("/signup/closed");
  const profileValue = (value, maxLength) => typeof value === "string" && value.trim().length <= maxLength ? value.trim() || null : null;
  const naverProfile = profile.response;
  const profileEmail = profileValue(naverProfile.email, 254);
  // Naver provides mobile as 010-1234-5678; store a normalized value only when valid.
  const mobileDigits = typeof naverProfile.mobile === "string" ? naverProfile.mobile.replace(/[^\d]/g, "") : "";
  const mobile = /^01[016789]\d{7,8}$/.test(mobileDigits) ? mobileDigits : null;
  const metadata = {
    provider: "naver",
    provider_id: naverId,
    name: profileValue(naverProfile.name, 100),
    nickname: profileValue(naverProfile.nickname, 100),
    email: profileEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profileEmail) ? profileEmail : null,
  };
  // Do not clear an existing mobile number when Naver omits the optional field.
  if (mobile) metadata.mobile = mobile;
  if (!userId) {
    const pair = normalizeRecipient(naverProfile.name, naverProfile.mobile);
    if (!pair) return signupNotice("/signup/duplicate?missing=1");
    metadata.mobile = pair[1];
    let key;
    try { key = recipientKeys(...pair).recipientKey; }
    catch { return failed("signup-config"); }
    const duplicate = async () => {
      const { data, error } = await supabase.rpc("naver_signup_duplicate", {
        p_name: pair[0], p_mobile: pair[1], p_key: key,
      });
      return error || typeof data !== "boolean" ? null : data;
    };
    const exists = await duplicate();
    if (exists === null) return failed("signup-check");
    if (exists) return signupNotice("/signup/duplicate");
    const created = await supabase.auth.admin.createUser({ email, email_confirm: true, user_metadata: metadata });
    if (created.error || !created.data?.user?.id) {
      // Auth can mask a trigger exception as a generic database error.
      if (await duplicate()) return signupNotice("/signup/duplicate");
      return failed("account-create");
    }
    userId = created.data.user.id;
  }

  const verifiedConsentDates = await getNaverConsentDates(token.access_token, clientId);
  const origin = new URL(request.url).origin;
  const { data: linkData, error: linkError } = await supabase.auth.admin.generateLink({ type: "magiclink", email, options: { redirectTo: origin + returnPath } });
  if (linkError || !linkData?.properties?.action_link || linkData.user?.id !== userId) return failed("session-link");
  const { error: updateError } = await supabase.auth.admin.updateUserById(linkData.user.id, {
    user_metadata: { ...linkData.user.user_metadata, ...metadata, ...(linkData.user.user_metadata?.mobile_manually_updated ? { mobile: linkData.user.user_metadata.mobile, mobile_manually_updated: true } : {}) },
  });
  if (updateError) return failed("profile-sync");

  if (process.env.SMARTSTORE_IDENTITY_ENABLED === "true" &&
      smartstoreAllowed(linkData.user.id)) {
    try {
      await recordNaverRecipient(supabase, linkData.user.id, naverProfile);
    } catch {
      console.warn("[naver] SmartStore recipient identity unavailable");
    }
  }

  // Record consent only after the provider confirms both required service terms.
  // If verification or persistence fails, the existing consent gate remains in place.
  if (verifiedConsentDates) {
    const { error: consentError } = await supabase.from("user_consents").upsert({
      user_id: linkData.user.id,
      terms_version: TERMS_VERSION,
      privacy_version: PRIVACY_VERSION,
      terms_agreed_at: verifiedConsentDates.dearday_terms,
      privacy_agreed_at: verifiedConsentDates.dearday_privacy,
    }, { onConflict: "user_id" });
    if (consentError) console.error("[naver] Consent persistence failed", consentError.code || "unknown");
  }

  const response = NextResponse.redirect(linkData.properties.action_link);
  response.cookies.set("dear-day-naver-state", "", { maxAge: 0, path: "/" });
  response.cookies.set("dear-day-naver-return", "", { maxAge: 0, path: "/" });
  if (diagnose) console.info("[phone-diagnostic] naver session handoff");
  return response;
}
