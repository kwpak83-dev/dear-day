"use client";
import { useEffect } from "react";
import { getSupabaseBrowserClient } from "../lib/supabase/browser";
import { checkSmartstoreOnVisit, clearSmartstorePurchaseSnapshot } from "../lib/smartstore-config";

export default function SmartstoreLoginSync() {
  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    let timer;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        sessionStorage.removeItem("dearday-smartstore-login-check");
        clearSmartstorePurchaseSnapshot();
      }
      if (!session || !["SIGNED_IN", "INITIAL_SESSION"].includes(event)) return;
      if (sessionStorage.getItem("dearday-smartstore-login-check") === session.user.id) return;
      sessionStorage.setItem("dearday-smartstore-login-check", session.user.id);
      // Run outside the Supabase auth callback lock.
      timer = window.setTimeout(() => { void checkSmartstoreOnVisit(); }, 0);
    });
    return () => { window.clearTimeout(timer); data.subscription.unsubscribe(); };
  }, []);
  return null;
}
