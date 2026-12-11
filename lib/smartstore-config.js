import { getSupabaseBrowserClient, sessionFetch, requestLogin } from "./supabase/browser";

const unavailable = "스마트스토어 이용권 구매는 준비 중입니다.";
let purchaseEntry;

function purchaseStatus(status) {
  window.dispatchEvent(new CustomEvent("dearday:smartstore-purchase", { detail: status }));
}

export function activePurchaseTicket() {
  return purchaseEntry?.expires > Date.now() ? purchaseEntry.ticket : null;
}

export function openSmartstorePurchase({ save, kind } = {}) {
  if (document.getElementById("dd-purchase")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "dd-purchase";
  dialog.className = "dd-account-dialog";
  dialog.setAttribute("aria-labelledby", "dd-purchase-title");
  dialog.innerHTML = `
    <div class="dd-purchase-copy">
      <h2 id="dd-purchase-title">이용권 구매 안내</h2>
      <p>구매 전 꼭 확인해 주세요.</p>
      <section>
        <h3><span>01.</span> 받는 분 정보 확인</h3>
        <p>구매하신 이용권은 주문 시 입력한 <strong>받는 분</strong>에게 지급됩니다.</p>
        <p>받는 분이 디어데이 로그인에 사용하는 네이버 계정의 <strong>이름과 휴대전화 번호</strong>를 동일하게 입력해 주세요.</p>
        <p class="dd-purchase-note">정보가 일치하지 않으면 지급이 보류될 수 있어요.</p>
      </section>
      <section>
        <h3><span>02.</span> 결제 후 디어데이로 돌아오기</h3>
        <p>결제 완료 후 <strong>기존 디어데이 화면으로 돌아와 주세요.</strong></p>
        <p>구매 내역을 자동으로 확인하여 이용권을 지급해 드립니다. 반영까지 잠시 시간이 소요될 수 있어요.</p>
      </section>
    </div>
    <footer>
      <p>스마트스토어가 새 탭에서 열립니다.</p>
      <div class="dd-account-actions">
        <button type="button" autofocus>취소</button>
        <button type="button" class="dd-buy"><b>N</b> 이용권 구매하기</button>
      </div>
    </footer>`;
  const [cancel, buy] = dialog.querySelectorAll("button");
  return new Promise(resolve => {
    let confirmed = false;
    dialog.onclose = () => {
      dialog.remove();
      if (!confirmed) resolve();
    };
    cancel.onclick = () => dialog.close();
    buy.onclick = () => {
      if (confirmed) return;
      confirmed = true;
      dialog.close();
      // Open synchronously in this click, before the first await on mobile.
      resolve(startPurchase(save, kind));
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}

async function startPurchase(save, kind) {
  const client = getSupabaseBrowserClient();
  if (!client) {
    window.alert(unavailable);
    return;
  }

  // Reserve the tab during the click, before the authorization round trip.
  const tab = window.open("about:blank", "_blank");
  if (!tab) {
    window.alert("새 탭을 열 수 없어요. 팝업을 허용한 뒤 다시 시도해 주세요.");
    return;
  }
  tab.opener = null;

  try {
    const { data: { session }, error } = await client.auth.getSession();
    if (!session && !error) { tab.close(); requestLogin("login"); return; }
    const needsIdentity = async response => {
      if (response.status !== 409 || (await response.json()).code !== "RECIPIENT_LOGIN_REQUIRED") return false;
      tab.close();
      requestLogin("recipient", save);
      return true;
    };
    if (session) {
      const query = kind ? "?kind=" + encodeURIComponent(kind) : "";
      const response = await sessionFetch("/api/smartstore/purchase" + query, {
        headers: { Authorization: "Bearer " + session.access_token },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (await needsIdentity(response) || response.status === 401) { tab.close(); return; }
      if (response.ok) {
        let { url, syncEnabled } = await response.json();
        if (tab.closed) return;
        if (save) {
          let saved;
          try { saved = await save(); } catch { saved = false; }
          if (!saved) {
            tab.close();
            window.alert("초대장을 저장하지 못했어요. 편집 내용을 확인한 뒤 다시 시도해 주세요.");
            return;
          }
        }
        let ticket;
        if (syncEnabled && !tab.closed) {
          // The preflight or editor save may have renewed the access token.
          const active = (await client.auth.getSession()).data.session;
          if (!active || active.user?.id !== session.user?.id) { tab.close(); return; }
          const entry = await sessionFetch("/api/smartstore/purchase" + query, {
            method: "POST", headers: { Authorization: "Bearer " + active.access_token },
            cache: "no-store", signal: AbortSignal.timeout(10000),
          });
          if (await needsIdentity(entry) || entry.status === 401) { tab.close(); return; }
          if (!entry.ok) throw Error("PURCHASE_ENTRY_FAILED");
          ({ url, ticket } = await entry.json());
          purchaseEntry = { ticket, expires: Date.now() + 30 * 60 * 1000 };
          purchaseStatus("opened");
        }
        if (!tab.closed) {
          if (syncEnabled) watchPurchaseReturn(tab, ticket);
          tab.location.replace(url);
        }
        return;
      }
    }
  } catch {
    // Keep the editor and its input in place when authorization fails.
  }
  tab.close();
  window.alert(unavailable);
}

const refreshing = new Map();
export function refreshSmartstoreOrders(timeout = 20000, ticket = null, readOnly = false, discover = false) {
  const key = (ticket || (discover ? "discover" : "")) + (readOnly ? ":read" : ":sync");
  if (refreshing.has(key)) return refreshing.get(key);
  const request = (async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return null;
    const { data: { session } } = await client.auth.getSession();
    if (!session) return null;
    const response = await fetch("/api/smartstore/orders", {
      method: ticket || discover ? "POST" : "GET", headers: { Authorization: "Bearer " + session.access_token,
        ...(ticket || discover ? { "Content-Type": "application/json" } : {}) },
      ...(ticket || discover ? { body: JSON.stringify({ ticket, readOnly, discover }) } : {}),
      cache: "no-store", signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) return null;
    const result = await response.json();
    if (result.enabled) window.dispatchEvent(new CustomEvent("dearday:smartstore-refresh", { detail: result }));
    if (ticket && result.purchaseConfirmed && ticket === activePurchaseTicket()) {
      purchaseEntry = null;
      purchaseStatus("confirmed");
    }
    return result;
  })().catch(() => null).finally(() => refreshing.delete(key));
  refreshing.set(key, request);
  return request;
}

export async function manuallyRefreshSmartstoreOrders() {
  const ticket = activePurchaseTicket();
  return refreshSmartstoreOrders(20000, ticket, false, !ticket);
}

export async function checkSmartstoreOnVisit() {
  const data = await refreshSmartstoreOrders();
  if (activePurchaseTicket()) return data;
  if (!data?.resumeTicket) return data?.resumeRecipient ? refreshSmartstoreOrders(20000, null, false, true) : data;
  purchaseEntry = { ticket: data.resumeTicket, expires: Date.now() + 30*60000 };
  purchaseStatus("checking");
  const result = await refreshSmartstoreOrders(20000, data.resumeTicket);
  if (!result?.purchaseConfirmed) purchaseStatus("waiting");
  if (result?.sync?.status === "waiting") purchaseEntry = null;
  return result;
}

let stopWatching;
function watchPurchaseReturn(tab, ticket) {
  stopWatching?.();
  let began = false;
  let left = document.hidden || !document.hasFocus();
  let tick;
  const expires = window.setTimeout(stop, 30 * 60 * 1000);
  function stop() {
    window.clearTimeout(expires);
    window.clearTimeout(tick);
    window.removeEventListener("focus", onReturn);
    window.removeEventListener("blur", onLeave);
    document.removeEventListener("visibilitychange", visibility);
    stopWatching = null;
  }
  function onLeave() { left = true; }
  function visibility() { if (document.hidden) onLeave(); else onReturn(); }
  function onReturn() {
    if (began || document.hidden || !(left || tab.closed)) return;
    began = true;
    purchaseStatus("checking");
    const deadline = Date.now() + 60000;
    function waitForCredit() {
      purchaseStatus("waiting");
      if (!ticket) { stop(); return; }
      async function readBalance() {
        if (stopWatching !== stop || ticket !== activePurchaseTicket()) return;
        const result = !document.hidden && await refreshSmartstoreOrders(10000, ticket, true);
        if (stopWatching !== stop) return;
        if (result?.purchaseConfirmed) stop();
        else tick = window.setTimeout(readBalance, 30000);
      }
      tick = window.setTimeout(readBalance, 30000);
    }
    async function poll() {
      if (stopWatching !== stop) return;
      if (Date.now() >= deadline) { waitForCredit(); return; }
      const result = !document.hidden && await refreshSmartstoreOrders(Math.min(20000, Math.max(1, deadline - Date.now())), ticket);
      const remaining = deadline - Date.now();
      if (stopWatching !== stop) return;
      if (result?.purchaseConfirmed) stop();
      else if (remaining <= 0 || ["capacity","expired","exhausted"].includes(result?.sync?.status)) {
        waitForCredit();
      }
      else tick = window.setTimeout(poll, Math.min(15000, remaining));
    }
    void poll();
  }
  stopWatching = stop;
  window.addEventListener("focus", onReturn);
  window.addEventListener("blur", onLeave);
  document.addEventListener("visibilitychange", visibility);
}
