"use client";

import { createClient } from "@supabase/supabase-js";

let browserClient;
let signingOut = false;

export async function signOutByUser(client, options) {
  signingOut = true;
  try { await client.auth.signOut(options); }
  finally { signingOut = false; }
}

export function getSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  if (!browserClient) {
    browserClient = createClient(url, publishableKey);
    browserClient.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT" && !signingOut && !pendingRecovery) requestLogin("expired");
    });
  }
  return browserClient;
}

export function requestLogin(reason, save) {
  window.dispatchEvent(new CustomEvent("dearday:login-required", { detail: { reason, save } }));
}

// Only recover an explicitly rejected access token. Never retry under a different account.
let pendingRecovery;
async function recover(auth, token) {
  const current = await auth.getSession();
  if (current.error && !isInvalidAuth(current.error)) return "unavailable";
  const session = current.data.session;
  if (!session) { requestLogin("expired"); return null; }
  if (session.access_token !== token) return null;
  const result = await auth.refreshSession();
  if (result.data.session?.user.id === session.user.id) return result.data.session.access_token;
  if (!isInvalidAuth(result.error)) return "unavailable";
  // Supabase normally removes invalid refresh tokens itself.
  const latest = await auth.getSession();
  if (latest.data.session && latest.data.session.access_token !== token) return null;
  if (latest.data.session) await auth.signOut({scope:"local"});
  requestLogin("expired");
  return null;
}

function isInvalidAuth(error) {
  return [401,403].includes(error?.status) ||
    ["refresh_token_not_found","refresh_token_already_used","session_not_found","session_expired","bad_jwt"].includes(error?.code);
}

export async function sessionFetch(url, options) {
  const response = await fetch(url, options);
  if (response.status !== 401 || options.signal?.aborted) return response;
  const headers = new Headers(options.headers);
  const token = headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return response;
  if (!pendingRecovery) {
    pendingRecovery = { token, promise: recover(getSupabaseBrowserClient().auth, token)
      .catch(() => "unavailable").finally(() => { pendingRecovery = null; }) };
  }
  if (pendingRecovery.token !== token) return response;
  const renewed = await pendingRecovery.promise;
  if (renewed === "unavailable") {
    return Response.json({ error:"로그인 상태를 확인하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status:503 });
  }
  if (!renewed) return response;
  headers.set("Authorization", "Bearer " + renewed);
  return fetch(url, { ...options, headers });
}
