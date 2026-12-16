"use client";

import { accountNoticeButtonStyle } from "../../../components/account-notice";
import { getSupabaseBrowserClient, signOutByUser } from "../../../lib/supabase/browser";

export default function WithdrawalHomeLink() {
  async function goHome(event) {
    event.preventDefault();
    try {
      const client = getSupabaseBrowserClient();
      if (client) await signOutByUser(client, { scope: "local" });
    } catch {
      // Returning home is still available if browser session cleanup fails.
    } finally {
      window.location.replace("/");
    }
  }

  return <a href="/" onClick={goHome} style={accountNoticeButtonStyle}>디어데이 홈으로</a>;
}
