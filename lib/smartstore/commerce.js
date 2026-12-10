import bcrypt from "bcryptjs";
import { ProxyAgent, fetch } from "undici";
import { AsyncLocalStorage } from "node:async_hooks";

const base = "https://api.commerce.naver.com/external";
const orders = "/v1/pay-order/seller/product-orders";
let agent;
let cached;
let pending;
let cooldown = 0;
const budget = new AsyncLocalStorage();

export function withCommerceBudget(db, priority, run) {
  return budget.run({ db, priority: priority ?? budget.getStore()?.priority ?? false }, run);
}

async function reserveCall() {
  const context = budget.getStore();
  if (!context) throw Error("COMMERCE_BUDGET_CONTEXT");
  const limit = Number(process.env.SMARTSTORE_MONTHLY_CALL_LIMIT || 450);
  const reserve = Number(process.env.SMARTSTORE_PRIORITY_CALL_RESERVE ?? 100);
  if (!Number.isInteger(limit) || !Number.isInteger(reserve)) throw Error("COMMERCE_BUDGET_CONFIG");
  const { data, error } = await context.db.rpc("smartstore_reserve_api_call", {
    p_limit: limit, p_reserve: reserve, p_priority: context.priority,
  });
  if (error) throw Error("COMMERCE_BUDGET_UNAVAILABLE");
  if (!data) throw Error("COMMERCE_MONTHLY_LIMIT");
}

export function fixieProxy(value) {
  const url = new URL(value || "invalid:");
  if (!/^[a-z0-9-]+\.usefixie\.com$/i.test(url.hostname) ||
      !["https:", "http:"].includes(url.protocol) || url.port || !url.username || !url.password) {
    throw Error("FIXIE_CONFIG");
  }
  url.protocol = "https:";
  return url.href;
}

async function request(path, { bearer, json, form, retrySafe = true } = {}) {
  if (Date.now() < cooldown) throw Error("COMMERCE_RATE_LIMIT");
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw Error("FIXIE_TLS_REQUIRED");
  agent ||= new ProxyAgent({ uri: fixieProxy(process.env.FIXIE_URL),
    proxyTls: { rejectUnauthorized: true }, requestTls: { rejectUnauthorized: true } });
  for (let attempt = 0; attempt < 2; attempt++) {
    await reserveCall();
    let response;
    try {
      response = await fetch(base + path, {
        dispatcher: agent, redirect: "error", signal: AbortSignal.timeout(7000),
        method: json || form ? "POST" : "GET",
        headers: {
          ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
          ...(json ? { "Content-Type": "application/json" } : {}),
        },
        body: json ? JSON.stringify(json) : form,
      });
    } catch {
      if (retrySafe && attempt === 0 && bearer) continue;
      throw Error("COMMERCE_TRANSPORT");
    }
    if (!response.ok) {
      const retry = response.headers.get("retry-after");
      await response.body?.cancel();
      if (response.status === 429) {
        const delay = /^\d+$/.test(retry || "") ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
        cooldown = Date.now() + Math.max(60000, Number.isFinite(delay) ? delay : 0);
      }
      if (retrySafe && attempt === 0 && bearer && response.status >= 500) continue;
      const error = Error("COMMERCE_HTTP_" + response.status);
      error.status = response.status;
      throw error;
    }
    try { return await response.json(); } catch { throw Error("COMMERCE_RESPONSE"); }
  }
}

async function token() {
  if (cached?.until > Date.now()) return cached.value;
  if (pending) return pending;
  pending = (async () => {
    const id = process.env.NAVER_COMMERCE_CLIENT_ID;
    const salt = process.env.NAVER_COMMERCE_CLIENT_SECRET?.replaceAll("\\$", "$");
    if (!id || !/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{22}$/.test(salt || "")) throw Error("COMMERCE_CONFIG");
    const timestamp = String(Date.now());
    const sign = Buffer.from(await bcrypt.hash(id + "_" + timestamp, salt)).toString("base64");
    const result = await request("/v1/oauth2/token", { form: new URLSearchParams({
      client_id: id, timestamp, client_secret_sign: sign, grant_type: "client_credentials", type: "SELF",
    }) });
    if (!/^[A-Za-z0-9._~+/=-]+$/.test(result.access_token || "") || !Number.isFinite(result.expires_in) ||
        result.expires_in <= 60) throw Error("COMMERCE_TOKEN_RESPONSE");
    cached = { value: result.access_token, until: Date.now() + (result.expires_in - 60) * 1000 };
    return cached.value;
  })().finally(() => { pending = null; });
  return pending;
}

async function read(path, json) {
  const bearer = await token();
  try {
    return await request(path, { bearer, json });
  } catch (error) {
    if (error.status !== 401) throw error;
    if (cached?.value === bearer) cached = null;
    return request(path, { bearer: await token(), json });
  }
}

const apiTime = ms => new Date(ms + 9 * 3600000).toISOString().replace("Z", "+09:00");
const digits = value => /^\d{1,24}$/.test(String(value));
export async function changedOrders(from, to, readApi = read) {
  const changes = new Map();
  let start = apiTime(from);
  let sequence;
  const cursors = new Set();
  for (let page = 0; page < 4; page++) {
    const query = new URLSearchParams({ lastChangedFrom: start, lastChangedTo: apiTime(to), limitCount: "50" });
    if (sequence) query.set("moreSequence", sequence);
    const result = await readApi(orders + "/last-changed-statuses?" + query);
    if (result?.data == null && result?.timestamp && result?.traceId) return changes;
    const { lastChangeStatuses, more } = result?.data || {};
    if (!Array.isArray(lastChangeStatuses)) throw Error("COMMERCE_CHANGES_RESPONSE");
    for (const change of lastChangeStatuses) {
      if (!digits(change?.productOrderId)) throw Error("COMMERCE_ORDER_ID");
      const id = String(change.productOrderId);
      const previous = changes.get(id);
      changes.set(id, { ...change, claimSeen: Boolean(previous?.claimSeen || change.claimType || change.claimStatus ||
        /^CLAIM_/.test(change.lastChangedType || "") || ["CANCELED", "RETURNED", "CANCELED_BY_NOPAYMENT"].includes(change.productOrderStatus)) });
    }
    if (!more) return changes;
    start = more.moreFrom;
    sequence = String(more.moreSequence ?? "");
    const cursor = start + "/" + sequence;
    if (!Number.isFinite(Date.parse(start)) || !sequence || cursors.has(cursor)) throw Error("COMMERCE_CURSOR");
    cursors.add(cursor);
  }
  throw Error("COMMERCE_PAGE_LIMIT");
}

export async function orderDetails(ids, readApi = read) {
  if (!ids.length) return [];
  if (ids.length > 200 || ids.some(id => !digits(id))) throw Error("COMMERCE_BATCH_LIMIT");
  const { data } = await readApi(orders + "/query", { productOrderIds: ids });
  const returned = Array.isArray(data) && data.map(row => String(row?.productOrder?.productOrderId));
  if (!returned || returned.length !== ids.length || new Set(returned).size !== ids.length ||
      returned.some(id => !ids.includes(id))) throw Error("COMMERCE_DETAIL_RESPONSE");
  return data;
}



async function writeOnce(path, json) {
  const bearer = await token();
  try {
    return await request(path, { bearer, json, retrySafe: false });
  } catch (error) {
    if (error.status === 401 && cached?.value === bearer) cached = null;
    throw error;
  }
}

async function changeProductOrder(path, id, body, writeApi) {
  if (typeof id !== "string" || !digits(id)) throw Error("COMMERCE_ORDER_ID");
  const data = (await writeApi(orders + path, body))?.data;
  const failed = data?.failProductOrderInfos;
  if (!Array.isArray(failed)) throw Error("COMMERCE_WRITE_RESPONSE");
  const failure = failed.find(item => item.productOrderId === id);
  if (failure) {
    const code = /^[A-Z0-9_]{1,32}$/.test(failure.code || "") ? failure.code : "UNKNOWN";
    throw Error("COMMERCE_WRITE_REJECTED_" + code);
  }
  const ids = path === "/confirm" && Array.isArray(data.successProductOrderInfos)
    ? data.successProductOrderInfos.map(item => item.productOrderId)
    : data.successProductOrderIds;
  if (!Array.isArray(ids) || ids.length !== 1 || ids[0] !== id || failed.length) throw Error("COMMERCE_WRITE_RESPONSE");
}

export function confirmProductOrder(id, writeApi = writeOnce) {
  return changeProductOrder("/confirm", id, { productOrderIds: [id] }, writeApi);
}

export function dispatchNoDelivery(id, writeApi = writeOnce, now = Date.now()) {
  return changeProductOrder("/dispatch", id, {
    dispatchProductOrders: [{ productOrderId: id, deliveryMethod: "NOTHING", dispatchDate: apiTime(now) }],
  }, writeApi);
}