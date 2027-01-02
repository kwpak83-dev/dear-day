import { getSupabaseBrowserClient, sessionFetch, requestLogin } from "./supabase/browser";
import { PURCHASE_LOOKUP_INTERVAL_MS } from "./smartstore/purchase-policy.js";
import { purchaseDiagnostics } from "./smartstore/purchase-diagnostics.js";
import { productUrl } from "./smartstore/product-url.js";

const unavailable = "스마트스토어 이용권 구매는 준비 중입니다.";
let purchaseEntry;
let latestPurchaseData;
let latestPurchaseStatus = "";
let purchaseSessionVersion = 0;
const purchaseStorageKey = "dearday:smartstore-return";
const stoppedPurchaseKey = "dearday:smartstore-return-stopped";
const editorReturnKey = "dearday:smartstore-editor-return";

function editorPurchaseReturn() {
  if (window.location.pathname !== "/create") return null;
  const slug = new URLSearchParams(window.location.search).get("slug");
  let entry = window.history.state?.[editorReturnKey];
  try { entry ||= JSON.parse(sessionStorage.getItem(editorReturnKey)); } catch {}
  return entry?.slug === slug && entry?.ticket && entry.expires > Date.now() ? entry : null;
}

export function hasEditorPurchaseReturn(ticket) {
  const entry = editorPurchaseReturn();
  return Boolean(entry && (!ticket || entry.ticket === ticket));
}

function clearEditorPurchaseReturn() {
  try { sessionStorage.removeItem(editorReturnKey); } catch {}
  try {
    if (!window.history.state?.[editorReturnKey]) return;
    const state = { ...window.history.state };
    delete state[editorReturnKey];
    window.history.replaceState(state, "");
  } catch {}
}

function rememberEditorPurchaseReturn({ entry, editorSlug, diagnose }) {
  if (!entry || !editorSlug || window.location.pathname !== "/create") return;
  const saved = { ...entry, slug: editorSlug };
  const url = new URL(window.location.href);
  url.searchParams.set("slug", editorSlug);
  url.searchParams.delete("resume");
  try { sessionStorage.setItem(editorReturnKey, JSON.stringify(saved)); } catch {}
  try {
    // A fresh editor mount loads the exact invitation saved before checkout.
    window.history.replaceState({ ...window.history.state, [editorReturnKey]: saved }, "", url);
  } catch {}
  diagnose?.("editor-return", "saved");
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
  clearEditorPurchaseReturn();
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
    dialog.onclose = () => {
      dialog.remove();
      if (!confirmed) resolve();
    };
    cancel.onclick = () => dialog.close();
    buy.onclick = async () => {
      if (confirmed) return;
      confirmed = true;
      if (deferTab) {
        buy.disabled = true;
        cancel.disabled = true;
        dialog.oncancel = event => event.preventDefault();
        notice.textContent = "구매 권한을 확인하고 있어요…";
        let ready;
        try { ready = await startPurchase(save, kind, true); }
        finally { resolve(); }
        if (!ready) { dialog.close(); return; }
        dialog.oncancel = null;
        cancel.disabled = false;
        buy.disabled = false;
        buy.textContent = "스마트스토어 열기";
        notice.textContent = "구매 준비가 끝났어요. 스마트스토어를 열어 주세요.";
        buy.onclick = () => openPreparedPurchase(ready, dialog, buy, notice);
        buy.focus();
        return;
      }
      dialog.close();
      // Open synchronously in this click, before the first await on mobile.
      resolve(startPurchase(save, kind));
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}

function openPreparedPurchase(ready, dialog, buy, notice, sameTab = false) {
  if (buy.disabled) return;
  if (ready.sessionVersion !== purchaseSessionVersion) {
    dialog.close();
    requestLogin("login");
    return;
  }
  buy.disabled = true;
  rememberEditorPurchaseReturn(ready);
  if (sameTab) {
    if (ready.entry) {
      savePurchaseEntry(ready.entry);
      purchaseStatus("opened");
      // A bfcache return uses pageshow; a fresh page restores the saved ticket.
      watchPurchaseReturn({ closed: false }, ready.entry.ticket, 0, ready.editorSlug ? ready.diagnose : null);
    }
    try {
      window.location.assign(ready.url);
      ready.diagnose?.("tab-navigation", "assign-returned");
      dialog.close();
    } catch {
      ready.diagnose?.("tab-navigation", "exception");
      if (ready.editorSlug) clearEditorPurchaseReturn();
      pauseSmartstorePurchaseOnNavigation();
      buy.disabled = false;
      notice.textContent = "스마트스토어를 열지 못했어요. 다시 시도해 주세요.";
    }
    return;
  }
  let tab;
  try {
    tab = window.open(ready.url, "_blank");
    ready.diagnose?.("tab-open-handle", Boolean(tab));
  } catch {
    ready.diagnose?.("tab-open-handle", "exception");
  }
  if (!tab) {
    if (ready.editorSlug) clearEditorPurchaseReturn();
    buy.disabled = false;
    buy.textContent = "현재 탭에서 열기";
    notice.textContent = "새 탭을 열지 못했어요. 현재 탭에서 열고 결제 후 뒤로 돌아와 주세요.";
    buy.onclick = () => openPreparedPurchase(ready, dialog, buy, notice, true);
    return;
  }
  try { tab.opener = null; } catch { ready.diagnose?.("tab-opener", "exception"); }
  if (ready.entry) {
    savePurchaseEntry(ready.entry);
    purchaseStatus("opened");
    watchPurchaseReturn(tab, ready.entry.ticket, 0, ready.editorSlug ? ready.diagnose : null);
  }
  dialog.close();
}

async function startPurchase(save, kind, deferTab = false) {
  const diagnose = purchaseDiagnostics();
  const sessionVersion = purchaseSessionVersion;
  const client = getSupabaseBrowserClient();
  diagnose?.("browser-client", Boolean(client));
  if (!client) {
    window.alert(unavailable);
    return;
  }

  // Reserve the tab during the click, before the authorization round trip.
  let tab;
  if (!deferTab) {
    try { tab = window.open("about:blank", "_blank"); }
    catch (error) { diagnose?.("tab-open-handle", "exception"); throw error; }
    diagnose?.("tab-open-handle", Boolean(tab));
    if (!tab) {
      window.alert("새 탭을 열 수 없어요. 팝업을 허용한 뒤 다시 시도해 주세요.");
      return;
    }
  }
  function closeTab() {
    if (!tab) return;
    try { tab.close(); }
    catch (error) { diagnose?.("tab-close", "exception"); throw error; }
    if (!diagnose) return;
    diagnose?.("tab-closed-immediate", tab.closed);
    window.setTimeout(() => diagnose?.("tab-closed-after-500ms", tab.closed), 500);
  }

  let stage = "tab-opener";
  try {
    if (tab) tab.opener = null;
    stage = "session";
    const { data: { session }, error } = await client.auth.getSession();
    diagnose?.("session", session ? "present" : error ? "error" : "absent");
    if (!session && !error) { closeTab(); requestLogin("login"); return; }
    const needsIdentity = async (response, method) => {
      if (response.status !== 409 || (await response.json()).code !== "RECIPIENT_LOGIN_REQUIRED") return false;
      diagnose?.("recipient-login-required", method);
      closeTab();
      requestLogin("recipient", save);
      return true;
    };
    if (session) {
      const query = kind ? "?kind=" + encodeURIComponent(kind) : "";
      stage = "GET";
      const response = await sessionFetch("/api/smartstore/purchase" + query, {
        headers: { Authorization: "Bearer " + session.access_token },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      diagnose?.("GET", response.status);
      if (await needsIdentity(response, "GET")) return;
      if (response.status === 401) { closeTab(); return; }
      if (response.ok) {
        let { url, syncEnabled } = await response.json();
        if (tab?.closed) { diagnose?.("tab-navigation", "tab-already-closed"); return; }
        let editorSlug;
        if (save) {
          let saved;
          try { saved = await save(); } catch { saved = false; }
          if (!saved) {
            diagnose?.("save-draft", "failed");
            closeTab();
            window.alert("초대장을 저장하지 못했어요. 편집 내용을 확인한 뒤 다시 시도해 주세요.");
            return;
          }
          if (deferTab && typeof saved === "string" && /^[a-z0-9-]{4,80}$/.test(saved)) editorSlug = saved;
        }
        let ticket;
        if (syncEnabled && !tab?.closed) {
          // The preflight or editor save may have renewed the access token.
          const active = (await client.auth.getSession()).data.session;
          const sameSessionUser = Boolean(active && active.user?.id === session.user?.id);
          diagnose?.("same-session-user", sameSessionUser);
          if (!sameSessionUser || (deferTab && sessionVersion !== purchaseSessionVersion)) { closeTab(); return; }
          stage = "POST";
          const entry = await sessionFetch("/api/smartstore/purchase" + query, {
            method: "POST", headers: { Authorization: "Bearer " + active.access_token },
            cache: "no-store", signal: AbortSignal.timeout(10000),
          });
          diagnose?.("POST", entry.status);
          if (await needsIdentity(entry, "POST")) return;
          if (entry.status === 401) { closeTab(); return; }
          if (!entry.ok) throw Error("PURCHASE_ENTRY_FAILED");
          ({ url, ticket } = await entry.json());
          if (!deferTab) {
            purchaseEntry = { ticket, expires: Date.now() + 7 * 86400000 };
            purchaseStatus("opened");
          }
        }
        if (deferTab) {
          const destination = productUrl(url);
          if (!destination || (syncEnabled && !ticket)) throw Error("PURCHASE_ENTRY_FAILED");
          return {
            url: destination, sessionVersion, diagnose, editorSlug,
            entry: ticket ? { ticket, expires: Date.now() + 7 * 86400000 } : null,
          };
        }
        if (!tab.closed) {
          stage = "tab-navigation";
          tab.location.replace(url);
          diagnose?.("tab-navigation", "replace-returned");
          if (syncEnabled && ticket) {
            savePurchaseEntry(purchaseEntry);
            watchPurchaseReturn(tab, ticket);
          }
        } else diagnose?.("tab-navigation", "tab-already-closed");
        return;
      }
    }
  } catch {
    diagnose?.(stage, "exception");
    // Keep the editor and its input in place when authorization fails.
  }
  closeTab();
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
  const editorReturn = editorPurchaseReturn();
  const diagnose = editorReturn ? purchaseDiagnostics() : null;
  const data = await refreshSmartstoreOrders();
  if (window.location.pathname !== pathname || activePurchaseTicket() || !data?.enabled) return data;
  // An early polling stop does not consume the server's separate late follow-up.
  if (data.followUpTicket) return checkPurchaseFollowUp(data.followUpTicket);
  let restored = editorReturn;
  try { restored ||= JSON.parse(sessionStorage.getItem(purchaseStorageKey)); } catch {}
  if (restored?.ticket && restored.ticket === data.purchaseTicket && data.purchaseExpiresAt > Date.now() &&
      !data.purchaseConfirmed && !data.purchaseHeld && !data.purchaseAutomaticDone &&
      !stoppedPurchase(restored.ticket)) {
    savePurchaseEntry({ ticket: restored.ticket, expires: data.purchaseExpiresAt });
    diagnose?.("editor-return", "restored");
    watchPurchaseReturn({ closed: true }, restored.ticket, data.purchaseRetryAt, diagnose);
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

function watchPurchaseReturn(tab, ticket, nextAttemptAt = 0, diagnose = null) {
  stopWatching?.();
  if (!ticket) { purchaseStatus("waiting"); return; }
  let began = false;
  let left = document.hidden || !document.hasFocus();
  let running = false;
  let paused = false;
  let restoring = false;
  let requests = 0;
  let tick;
  const editorReturn = editorPurchaseReturn()?.ticket === ticket;
  const expires = window.setTimeout(() => finish("waiting"), Math.max(0, purchaseEntry.expires - Date.now()));
  function stop() {
    window.clearTimeout(expires);
    window.clearTimeout(tick);
    window.removeEventListener("focus", onReturn);
    window.removeEventListener("blur", onLeave);
    window.removeEventListener("pageshow", onPageShow);
    if (editorReturn) window.removeEventListener("pagehide", onLeave);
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
    diagnose?.("editor-return", "automatic-started");
    const result = await refreshSmartstoreOrders(20000, ticket, false, false, "automatic");
    diagnose?.("editor-return", result?.enabled ? "automatic-response" : "automatic-unavailable");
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
  if (editorReturn) window.addEventListener("pagehide", onLeave);
  document.addEventListener("visibilitychange", visibility);
  if (tab.closed) onReturn();
}
