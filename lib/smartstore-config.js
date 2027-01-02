import { getSupabaseBrowserClient, sessionFetch, requestLogin } from "./supabase/browser";
import { PURCHASE_LOOKUP_INTERVAL_MS } from "./smartstore/purchase-policy.js";
import { productUrl } from "./smartstore/product-url.js";

const unavailable = "스마트스토어 이용권 구매는 준비 중입니다.";
let purchaseEntry;
let latestPurchaseData;
let latestPurchaseStatus = "";
let purchaseSessionVersion = 0;
const purchaseStorageKey = "dearday:smartstore-return";
const stoppedPurchaseKey = "dearday:smartstore-return-stopped";
const browserReturnKey = "dearday:smartstore-editor-return";

function browserPurchaseReturn() {
  const { pathname, search } = window.location;
  let entry = window.history.state?.[browserReturnKey];
  try { entry ||= JSON.parse(sessionStorage.getItem(browserReturnKey)); } catch {}
  if (!entry?.ticket || !(entry.expires > Date.now())) return null;
  const matches = entry.slug ? pathname === "/create" && new URLSearchParams(search).get("slug") === entry.slug
    : entry.path === pathname + search;
  return matches ? entry : null;
}

export function hasBrowserPurchaseReturn(ticket) {
  const entry = browserPurchaseReturn();
  return Boolean(entry && (!ticket || entry.ticket === ticket));
}

export function hasEditorPurchaseReturn(ticket) {
  const entry = browserPurchaseReturn();
  return Boolean(entry?.slug && (!ticket || entry.ticket === ticket));
}

function clearBrowserPurchaseReturn() {
  try { sessionStorage.removeItem(browserReturnKey); } catch {}
  try {
    if (!window.history.state?.[browserReturnKey]) return;
    const state = { ...window.history.state };
    delete state[browserReturnKey];
    window.history.replaceState(state, "");
  } catch {}
}

function rememberBrowserPurchaseReturn({ entry, editorSlug }, sameTab) {
  const url = new URL(window.location.href);
  const slug = url.pathname === "/create" ? editorSlug : null;
  if (!slug && (!sameTab || !entry)) return;
  if (slug) {
    url.searchParams.set("slug", slug);
    url.searchParams.delete("resume");
  }
  const saved = entry && { ...entry, ...(slug ? { slug } : { path: url.pathname + url.search }) };
  if (saved) {
    try { sessionStorage.setItem(browserReturnKey, JSON.stringify(saved)); } catch {}
  }
  try {
    // A fresh editor mount loads the exact invitation saved before checkout.
    const state = saved ? { ...window.history.state, [browserReturnKey]: saved } : window.history.state;
    window.history.replaceState(state, "", url);
  } catch {}
}

function savePurchaseEntry(entry) {
  purchaseEntry = entry;
  try {
    if (entry) sessionStorage.setItem(purchaseStorageKey, JSON.stringify(entry));
    else sessionStorage.removeItem(purchaseStorageKey);
  } catch {}
}

function stoppedPurchase(ticket) {
  try { return sessionStorage.getItem(stoppedPurchaseKey) === ticket; }
  catch { return false; }
}

function purchaseStatus(status) {
  latestPurchaseStatus = status;
  window.dispatchEvent(new CustomEvent("dearday:smartstore-purchase", { detail: status }));
}

export function smartstorePurchaseSnapshot() {
  return { data: latestPurchaseData, status: latestPurchaseStatus };
}

export function clearSmartstorePurchaseSnapshot() {
  purchaseSessionVersion++;
  refreshing.clear();
  stopWatching?.();
  savePurchaseEntry(null);
  clearBrowserPurchaseReturn();
  latestPurchaseData = null;
  purchaseStatus("");
}

export function activePurchaseTicket() {
  return purchaseEntry?.expires > Date.now() ? purchaseEntry.ticket : null;
}

export function openSmartstorePurchase({ save, kind } = {}) {
  if (document.getElementById("dd-purchase")) return;
  // Naver Search and Naver Blog use distinct app tokens.
  const userAgent = navigator.userAgent;
  const deferTab = /Android/i.test(userAgent) && /NAVER\(inapp;\s*search\s*;/i.test(userAgent);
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
  const notice = dialog.querySelector("footer p");
  if (deferTab) {
    notice.setAttribute("role", "status");
    notice.textContent = "구매 준비를 마친 뒤 스마트스토어를 열 수 있어요.";
  }
  return new Promise(resolve => {
    let confirmed = false;
    let preparing = false;
    dialog.onclose = () => {
      if (!preparing && !dialog.open) dialog.remove();
      if (!confirmed) resolve();
    };
    cancel.onclick = () => dialog.close();
    buy.onclick = async () => {
      if (confirmed) return;
      confirmed = true;
      preparing = true;
      // Reserve the normal checkout tab inside the click's user activation.
      let tab;
      if (!deferTab) {
        try {
          tab = window.open("about:blank", "_blank");
          if (tab) tab.opener = null;
        } catch {
          closePurchaseTab(tab);
          tab = null;
        }
      }
      if (tab) {
        dialog.close();
      } else {
        buy.disabled = true;
        cancel.disabled = true;
        dialog.oncancel = event => event.preventDefault();
        notice.setAttribute("role", "status");
        notice.textContent = "구매 권한을 확인하고 있어요…";
      }
      let ready;
      try { ready = await preparePurchase(save, kind, tab); }
      finally { resolve(); }
      if (ready && tab && navigatePurchaseTab(tab, ready)) {
        dialog.remove();
        return;
      }
      preparing = false;
      if (!ready) {
        if (dialog.open) dialog.close();
        else dialog.remove();
        return;
      }
      dialog.oncancel = null;
      cancel.disabled = false;
      buy.disabled = false;
      if (deferTab) {
        buy.textContent = "스마트스토어 열기";
        notice.textContent = "구매 준비가 끝났어요. 스마트스토어를 열어 주세요.";
        buy.onclick = () => openPreparedPurchase(ready, dialog, buy, notice);
      } else {
        offerCurrentTab(ready, dialog, buy, notice);
        if (!dialog.open) dialog.showModal();
      }
      buy.focus();
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}

function closePurchaseTab(tab) {
  try { tab?.close(); } catch {}
}

function navigatePurchaseTab(tab, ready) {
  try {
    if (tab.closed) return false;
    tab.location.replace(ready.url);
  } catch {
    closePurchaseTab(tab);
    return false;
  }
  trackOpenedPurchase(ready, tab);
  return true;
}

function trackOpenedPurchase(ready, tab) {
  if (!ready.entry) return;
  savePurchaseEntry(ready.entry);
  purchaseStatus("opened");
  watchPurchaseReturn(tab, ready.entry.ticket);
}

function offerCurrentTab(ready, dialog, buy, notice) {
  buy.disabled = false;
  buy.textContent = "현재 탭에서 열기";
  notice.setAttribute("role", "status");
  notice.textContent = "새 탭을 열지 못했어요. 현재 탭에서 열고 결제 후 뒤로 돌아와 주세요.";
  buy.onclick = () => openPreparedPurchase(ready, dialog, buy, notice, true);
}

function openPreparedPurchase(ready, dialog, buy, notice, sameTab = false) {
  if (buy.disabled) return;
  if (ready.sessionVersion !== purchaseSessionVersion) {
    dialog.close();
    requestLogin("login");
    return;
  }
  buy.disabled = true;
  rememberBrowserPurchaseReturn(ready, sameTab);
  if (sameTab) {
    // A bfcache return uses pageshow; a fresh page restores the saved ticket.
    trackOpenedPurchase(ready, { closed: false });
    try {
      window.location.assign(ready.url);
      dialog.close();
    } catch {
      clearBrowserPurchaseReturn();
      pauseSmartstorePurchaseOnNavigation();
      buy.disabled = false;
      notice.textContent = "스마트스토어를 열지 못했어요. 다시 시도해 주세요.";
    }
    return;
  }
  let tab;
  try {
    tab = window.open(ready.url, "_blank");
  } catch {}
  if (!tab) {
    if (ready.editorSlug) clearBrowserPurchaseReturn();
    offerCurrentTab(ready, dialog, buy, notice);
    return;
  }
  try { tab.opener = null; } catch {}
  trackOpenedPurchase(ready, tab);
  dialog.close();
}

async function preparePurchase(save, kind, tab) {
  const sessionVersion = purchaseSessionVersion;
  const client = getSupabaseBrowserClient();
  if (!client) {
    closePurchaseTab(tab);
    window.alert(unavailable);
    return;
  }

  try {
    const { data: { session }, error } = await client.auth.getSession();
    if (!session && !error) { closePurchaseTab(tab); requestLogin("login"); return; }
    const needsIdentity = async response => {
      if (response.status !== 409 || (await response.json()).code !== "RECIPIENT_LOGIN_REQUIRED") return false;
      closePurchaseTab(tab);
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
      if (await needsIdentity(response)) return;
      if (response.status === 401) { closePurchaseTab(tab); return; }
      if (response.ok) {
        let { url, syncEnabled } = await response.json();
        let editorSlug;
        if (save) {
          let saved;
          try { saved = await save(); } catch { saved = false; }
          if (!saved) {
            closePurchaseTab(tab);
            window.alert("초대장을 저장하지 못했어요. 편집 내용을 확인한 뒤 다시 시도해 주세요.");
            return;
          }
          if (typeof saved === "string" && /^[a-z0-9-]{4,80}$/.test(saved)) editorSlug = saved;
        }
        let ticket;
        if (syncEnabled) {
          // The preflight or editor save may have renewed the access token.
          const active = (await client.auth.getSession()).data.session;
          const sameSessionUser = Boolean(active && active.user?.id === session.user?.id);
          if (!sameSessionUser || sessionVersion !== purchaseSessionVersion) { closePurchaseTab(tab); return; }
          const entry = await sessionFetch("/api/smartstore/purchase" + query, {
            method: "POST", headers: { Authorization: "Bearer " + active.access_token },
            cache: "no-store", signal: AbortSignal.timeout(10000),
          });
          if (await needsIdentity(entry)) return;
          if (entry.status === 401) { closePurchaseTab(tab); return; }
          if (!entry.ok) throw Error("PURCHASE_ENTRY_FAILED");
          ({ url, ticket } = await entry.json());
        }
        const destination = productUrl(url);
        if (!destination || (syncEnabled && !ticket)) throw Error("PURCHASE_ENTRY_FAILED");
        if (sessionVersion !== purchaseSessionVersion) { closePurchaseTab(tab); return; }
        return {
          url: destination, sessionVersion, editorSlug,
          entry: ticket ? { ticket, expires: Date.now() + 7 * 86400000 } : null,
        };
      }
    }
  } catch {
    // Keep the editor and its input in place when authorization fails.
  }
  closePurchaseTab(tab);
  window.alert(unavailable);
}

const refreshing = new Map();
export function refreshSmartstoreOrders(timeout = 20000, ticket = null, readOnly = false, discover = false, mode) {
  const key = (ticket || (discover ? "discover" : "")) + (readOnly ? ":read" : ":sync") + ":" + (mode || "");
  if (refreshing.has(key)) return refreshing.get(key);
  const sessionVersion = purchaseSessionVersion;
  const request = (async () => {
    const client = getSupabaseBrowserClient();
    if (!client) return null;
    const { data: { session } } = await client.auth.getSession();
    if (sessionVersion !== purchaseSessionVersion) return null;
    if (!session) return { sync: { status: "session_expired" } };
    const response = await fetch("/api/smartstore/orders", {
      method: ticket || discover ? "POST" : "GET", headers: { Authorization: "Bearer " + session.access_token,
        ...(ticket || discover ? { "Content-Type": "application/json" } : {}) },
      ...(ticket || discover ? { body: JSON.stringify({ ticket, readOnly, discover, mode }) } : {}),
      cache: "no-store", signal: AbortSignal.timeout(timeout),
    });
    if (sessionVersion !== purchaseSessionVersion) return null;
    if (response.status === 401 || response.status === 403) return { sync: { status: "session_expired" } };
    if (!response.ok) return { sync: { status: "unavailable" } };
    const result = await response.json();
    if (sessionVersion !== purchaseSessionVersion) return null;
    if (result.enabled) {
      result.purchaseRetryAt = Date.now() + (result.purchaseRetryAfterMs ?? 0);
      latestPurchaseData = result;
      window.dispatchEvent(new CustomEvent("dearday:smartstore-refresh", { detail: result }));
    }
    if (ticket && result.purchaseConfirmed && ticket === activePurchaseTicket()) {
      stopWatching?.();
      savePurchaseEntry(null);
      purchaseStatus("confirmed");
    }
    return result;
  })().catch(() => null).finally(() => {
    if (refreshing.get(key) === request) refreshing.delete(key);
  });
  refreshing.set(key, request);
  return request;
}

export async function manuallyRefreshSmartstoreOrders(ticket) {
  const result = await refreshSmartstoreOrders(20000, ticket, false, false, "manual");
  if (!result?.enabled) await refreshSmartstoreOrders();
  return result;
}

async function checkPurchaseFollowUp(ticket) {
  purchaseStatus("checking");
  const result = await refreshSmartstoreOrders(20000, ticket, false, false, "follow_up");
  purchaseStatus(result?.purchaseConfirmed ? "confirmed" : result?.purchaseHeld ? "held" :
    result?.sync?.status === "session_expired" ? "session_expired" : "waiting");
  return result;
}

export async function checkSmartstoreOnVisit() {
  const pathname = window.location.pathname;
  const browserReturn = browserPurchaseReturn();
  const data = await refreshSmartstoreOrders();
  if (window.location.pathname !== pathname || activePurchaseTicket() || !data?.enabled) return data;
  // An early polling stop does not consume the server's separate late follow-up.
  if (data.followUpTicket) return checkPurchaseFollowUp(data.followUpTicket);
  let restored = browserReturn;
  try { restored ||= JSON.parse(sessionStorage.getItem(purchaseStorageKey)); } catch {}
  if (restored?.ticket && restored.ticket === data.purchaseTicket && data.purchaseExpiresAt > Date.now() &&
      !data.purchaseConfirmed && !data.purchaseHeld && !data.purchaseAutomaticDone &&
      !stoppedPurchase(restored.ticket)) {
    savePurchaseEntry({ ticket: restored.ticket, expires: data.purchaseExpiresAt });
    watchPurchaseReturn({ closed: true }, restored.ticket, data.purchaseRetryAt);
    return data;
  }
  if (data.resumeTicket && stoppedPurchase(data.resumeTicket)) return data;
  if (!data?.resumeTicket) return data?.resumeRecipient ? refreshSmartstoreOrders(20000, null, false, true) : data;
  purchaseEntry = { ticket: data.resumeTicket, expires: data.purchaseExpiresAt };
  savePurchaseEntry(purchaseEntry);
  watchPurchaseReturn({ closed: true }, data.resumeTicket, data.purchaseRetryAt);
  return data;
}

let stopWatching;

export function pauseSmartstorePurchaseOnNavigation() {
  if (!stopWatching) return;
  stopWatching();
  // Keep the saved ticket so the next purchase view can restore it from the server.
  purchaseEntry = null;
  purchaseStatus("waiting");
}

function watchPurchaseReturn(tab, ticket, nextAttemptAt = 0) {
  stopWatching?.();
  if (!ticket) { purchaseStatus("waiting"); return; }
  let began = false;
  let left = document.hidden || !document.hasFocus();
  let running = false;
  let paused = false;
  let restoring = false;
  let requests = 0;
  let tick;
  const browserReturn = hasBrowserPurchaseReturn(ticket);
  const expires = window.setTimeout(() => finish("waiting"), Math.max(0, purchaseEntry.expires - Date.now()));
  function stop() {
    window.clearTimeout(expires);
    window.clearTimeout(tick);
    window.removeEventListener("focus", onReturn);
    window.removeEventListener("blur", onLeave);
    window.removeEventListener("pageshow", onPageShow);
    if (browserReturn) window.removeEventListener("pagehide", onLeave);
    document.removeEventListener("visibilitychange", visibility);
    stopWatching = null;
  }
  function finish(status) {
    stop();
    try { sessionStorage.setItem(stoppedPurchaseKey, ticket); } catch {}
    if (["held", "session_expired", "confirmed"].includes(status)) savePurchaseEntry(null);
    if (status) purchaseStatus(status);
  }
  function onLeave() {
    left = true;
    if (!began) return;
    paused = true;
    window.clearTimeout(tick);
    tick = undefined;
    purchaseStatus("waiting");
  }
  function visibility() { if (document.hidden) onLeave(); else onReturn(); }
  function onPageShow(event) { if (event.persisted) { left = true; onReturn(); } }
  function settle(result) {
    if (result?.purchaseConfirmed) { finish("confirmed"); return true; }
    if (result?.purchaseHeld || result?.sync?.status === "held") { finish("held"); return true; }
    const status = result?.sync?.status;
    if (["capacity", "expired", "exhausted", "disabled", "session_expired"].includes(status)) {
      finish(status === "session_expired" ? "session_expired" : "waiting");
      return true;
    }
    if (!result?.enabled || result.purchaseAutomaticDone) {
      finish("waiting");
      return true;
    }
    return false;
  }
  function schedule() {
    if (stopWatching !== stop || running || restoring || paused || document.hidden || tick != null) return;
    const delay = nextAttemptAt - Date.now();
    if (delay <= 0) { void poll(); return; }
    purchaseStatus("waiting");
    tick = window.setTimeout(() => {
      tick = undefined;
      schedule();
    }, delay);
  }
  async function poll() {
    if (ticket !== activePurchaseTicket()) { finish("waiting"); return; }
    running = true;
    requests++;
    purchaseStatus("checking");
    const result = await refreshSmartstoreOrders(20000, ticket, false, false, "automatic");
    running = false;
    if (stopWatching !== stop) return;
    if (settle(result)) {
      if (!result?.enabled && result?.sync?.status !== "session_expired" && !document.hidden) void refreshSmartstoreOrders();
      return;
    }
    // Retry only a server-deferred reservation. An accepted automatic scan
    // terminates this return even when no order was found.
    if (result.sync?.status !== "waiting" || requests >= 2) {
      finish("waiting");
      return;
    }
    nextAttemptAt = result.purchaseRetryAt > Date.now() ? result.purchaseRetryAt : Date.now() + PURCHASE_LOOKUP_INTERVAL_MS;
    purchaseStatus("waiting");
    if (paused && !document.hidden && document.hasFocus()) onReturn();
    else schedule();
  }
  async function restore() {
    restoring = true;
    paused = false;
    const result = await refreshSmartstoreOrders();
    restoring = false;
    if (stopWatching !== stop) return;
    if (result?.enabled && result.purchaseTicket !== ticket) { finish("waiting"); return; }
    if (settle(result)) return;
    nextAttemptAt = result.purchaseRetryAt;
    if (paused && !document.hidden && document.hasFocus()) onReturn();
    else schedule();
  }
  function onReturn() {
    if (document.hidden || !(left || tab.closed)) return;
    began = true;
    if (running) { purchaseStatus("checking"); return; }
    if (restoring) return;
    if (paused) void restore();
    else schedule();
  }
  stopWatching = stop;
  window.addEventListener("focus", onReturn);
  window.addEventListener("blur", onLeave);
  window.addEventListener("pageshow", onPageShow);
  if (browserReturn) window.addEventListener("pagehide", onLeave);
  document.addEventListener("visibilitychange", visibility);
  if (tab.closed) onReturn();
}
