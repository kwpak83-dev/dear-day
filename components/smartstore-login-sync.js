"use client";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { getSupabaseBrowserClient } from "../lib/supabase/browser";
import { checkSmartstoreOnVisit, clearSmartstorePurchaseSnapshot, hasBrowserPurchaseReturn, pauseSmartstorePurchaseOnNavigation } from "../lib/smartstore-config";
import SmartstorePurchaseCheck from "./smartstore-purchase-check";

export default function SmartstoreLoginSync() {
  const pathname = usePathname();
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    pauseSmartstorePurchaseOnNavigation();
    if (pathname === "/my-profile" || pathname === "/create" || hasBrowserPurchaseReturn()) void checkSmartstoreOnVisit();
  }, [pathname]);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client) return;
    let timer;
    let browserReturnScheduled = false;
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        sessionStorage.removeItem("dearday-smartstore-login-check");
        clearSmartstorePurchaseSnapshot();
      }
      if (!session || !["SIGNED_IN", "INITIAL_SESSION"].includes(event)) return;
      const browserReturn = !browserReturnScheduled && hasBrowserPurchaseReturn();
      if (!browserReturn && sessionStorage.getItem("dearday-smartstore-login-check") === session.user.id) return;
      if (browserReturn) browserReturnScheduled = true;
      sessionStorage.setItem("dearday-smartstore-login-check", session.user.id);
      // Run outside the Supabase auth callback lock.
      timer = window.setTimeout(() => { void checkSmartstoreOnVisit(); }, 0);
    });
    return () => { window.clearTimeout(timer); data.subscription.unsubscribe(); };
  }, []);
  if (pathname === "/create" || pathname === "/my-profile") return null;
  return <SmartstorePurchaseCheck returnOnly />;
}
