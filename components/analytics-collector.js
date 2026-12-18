"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { getSupabaseBrowserClient } from "../lib/supabase/browser";
import { kstDay } from "../lib/analytics.mjs";

const sent = new Set();
function visitorId(eventId) {
  const day = kstDay();
  const key = eventId ? "dd-analytics-invitation:" + eventId : "dd-analytics-session";
  const existing = JSON.parse(sessionStorage.getItem(key) || "null");
  if (existing?.day === day && existing.id) return existing.id;
  const id = crypto.randomUUID();
  sessionStorage.setItem(key, JSON.stringify({ day, id }));
  return id;
}

export async function recordAnalytics(action, eventId = null, authenticate = false) {
  try {
    if (window.top !== window.self || document.visibilityState === "hidden") return;
    const visitor = visitorId(eventId);
    const key = [visitor, action, eventId, action === "view" ? Math.floor(Date.now()/1800000) : ""].join(":");
    if (!["copy","kakao"].includes(action) && sent.has(key)) return;
    const query = new URLSearchParams(location.search);
    const referrer = document.referrer ? new URL(document.referrer) : null;
    const headers = { "Content-Type": "application/json" };
    if (authenticate) {
      const client = getSupabaseBrowserClient();
      const result = await client?.auth.getSession();
      const token = result?.data?.session?.access_token;
      if (token) headers.Authorization = "Bearer " + token;
      else if (action === "authenticated") return;
    }
    sent.add(key);
    await fetch("/api/analytics", { method: "POST", keepalive: true, headers, body: JSON.stringify({
      action, visitor, eventId, source: query.get("utm_source")?.slice(0,80), medium: query.get("utm_medium")?.slice(0,80),
      referrer: referrer ? referrer.origin + referrer.pathname.slice(0,500) : "",
    }) });
  } catch {}
}

export default function AnalyticsCollector() {
  const path = usePathname();
  useEffect(() => {
    if (!["/","/create","/templates"].includes(path) && !path.startsWith("/templates/")) return;
    const run = () => {
      if (path === "/create" && !new URLSearchParams(location.search).has("slug")) {
        void recordAnalytics("start", null, true);
      } else void recordAnalytics("visit");
    };
    run();
    document.addEventListener("visibilitychange", run);
    const client = getSupabaseBrowserClient();
    const { data } = client?.auth.onAuthStateChange((event, session) => {
      if (session && event === "SIGNED_IN") {
        // Leave the Supabase auth callback before reading its session.
        setTimeout(() => void recordAnalytics("authenticated", null, true), 0);
      }
    }) || {};
    return () => {
      document.removeEventListener("visibilitychange", run);
      data?.subscription.unsubscribe();
    };
  }, [path]);
  return null;
}

export function InvitationAnalytics({ eventId }) {
  useEffect(() => {
    const run = () => void recordAnalytics("view", eventId);
    run();
    document.addEventListener("visibilitychange", run);
    return () => document.removeEventListener("visibilitychange", run);
  }, [eventId]);
  return null;
}
