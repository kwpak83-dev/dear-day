import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const channel = '13937555125';
const sellerCode = 'DD-WEDDING-001';
const base = 'https://api.commerce.naver.com/external';
const local = join(process.cwd(), 'node_modules', '.commerce-diagnostics');
const root = '/v1/pay-order/seller/product-orders';
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(['from', 'to', 'id', 'product', 'compare'].map(key => [key, { type: 'string' }]))
});
const [command] = positionals;
const stats = [];
const secret = process.env.NAVER_COMMERCE_CLIENT_SECRET?.replaceAll('\\$', '$');
const stamp = value => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const apiTime = value => new Date(Date.parse(value) + 9 * 3600000).toISOString().replace('Z', '+09:00');
const digits = value => /^\d{1,24}$/.test(String(value));
const reference = (kind, value) => createHmac('sha256', secret).update(kind + ':' + value).digest('hex').slice(0, 20);
const fingerprint = (kind, value) => digits(value) ? reference(kind, value) : null;
const tokenCode = value => typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(value) ? value : null;
const scalar = value => ['number', 'boolean'].includes(typeof value) ? value : stamp(value) ? value : tokenCode(value);
const presence = value => value == null ? 'absent' : value === '' ? 'empty' : typeof value !== 'string' ? 'present' : /[*•●]/.test(value) ? 'masked' : 'present';
function proxyUrl() {
  const url = new URL(process.env.FIXIE_URL || 'invalid:');
  if (!/^[a-z0-9-]+\.usefixie\.com$/i.test(url.hostname) ||
      !['http:', 'https:'].includes(url.protocol) || url.port || !url.username || !url.password) {
    throw Error('Unsupported Fixie URL configuration');
  }
  url.protocol = 'https:';
  return url.href;
}
function curl(args, config) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.platform === 'win32' ? 'curl.exe' : 'curl',
      ['-q', '--config', '-', '--silent', '--max-time', '20', '--connect-timeout', '8',
       '--proto', '=https', '--write-out', '\n%{http_code}', ...args],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks = [];
    let size = 0;
    proc.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > 16_000_000) proc.kill();
      else chunks.push(chunk);
    });
    proc.stdin.on('error', () => {});
    proc.on('error', () => reject(Error('curl unavailable')));
    proc.on('close', code => {
      if (code !== 0) return reject(Error('curl transport failure (exit ' + code + ')'));
      const output = Buffer.concat(chunks).toString('utf8');
      const cut = output.lastIndexOf('\n');
      resolve({ status: Number(output.slice(cut + 1)), body: output.slice(0, cut) });
    });
    proc.stdin.end(config);
  });
}
const line = (key, value) => key + ' = ' + JSON.stringify(value) + '\n';
async function request(label, route, { token, body, form } = {}) {
  const t = performance.now();
  const entry = { label };
  stats.push(entry);
  try {
    let config = line('proxy', proxyUrl()) + line('noproxy', '') + line('url', base + route);
    if (token) config += line('header', 'Authorization: Bearer ' + token);
    if (body || form) {
      config += line('header', 'Content-Type: ' + (form ? 'application/x-www-form-urlencoded' : 'application/json'));
      config += line('data-binary', form || JSON.stringify(body));
    }
    const result = await curl([], config);
    entry.status = result.status;
    if (result.status < 200 || result.status >= 300) {
      const hint = { 400: 'request parameters', 401: 'authentication', 403: 'permission/IP allowlist', 404: 'resource not found', 429: 'rate limit' }[result.status];
      throw Error('HTTP ' + result.status + (hint ? ' (' + hint + ')' : ''));
    }
    try { return JSON.parse(result.body); } catch { throw Error('Invalid API JSON'); }
  } catch (error) {
    throw Error(label + ': ' + error.message);
  } finally {
    entry.ms = Math.round(performance.now() - t);
  }
}
async function authenticate() {
  const id = process.env.NAVER_COMMERCE_CLIENT_ID;
  if (!id || !/^\$2[aby]\$\d\d\$[./A-Za-z0-9]{22}$/.test(secret || '')) throw Error('Missing or invalid Commerce credentials');
  const bcrypt = (await import('../node_modules/.commerce-diagnostics/node_modules/bcryptjs/index.js').catch(() => {
    throw Error('Install local bcryptjs dependency per README');
  })).default;
  const timestamp = String(Date.now());
  const signature = Buffer.from(bcrypt.hashSync(id + '_' + timestamp, secret)).toString('base64');
  const response = await request('token', '/v1/oauth2/token', {
    form: new URLSearchParams({ client_id: id, timestamp, client_secret_sign: signature, grant_type: 'client_credentials', type: 'SELF' }).toString()
  });
  if (!/^[A-Za-z0-9._~+\/=-]+$/.test(response.access_token || '')) throw Error('Invalid token response');
  return response.access_token;
}
function fields(object, names) {
  return Object.fromEntries(names.split(' ').filter(key => Object.hasOwn(object, key)).map(key => [key, scalar(object[key])]));
}
function project(row, catalog, change) {
  const p = row.productOrder || {};
  const order = row.order || {};
  const recipient = p.shippingAddress || row.shippingAddress || {};
  const origin = String(p.originalProductId ?? '');
  const product = String(p.productId ?? '');
  if (origin && origin !== catalog.originProductNo) return null;
  if (product !== channel && !(origin === catalog.originProductNo && (!product || product === origin))) return null;
  if (p.sellerProductCode && p.sellerProductCode !== sellerCode) return null;
  const same = (a, b, phone = false) => {
    if (![a, b].every(value => typeof value === 'string' && presence(value) === 'present')) return null;
    const normalize = value => phone ? value.replace(/\D/g, '') : value.normalize('NFKC').trim().replace(/\s+/g, ' ');
    const normalizedA = normalize(a);
    const normalizedB = normalize(b);
    if (!normalizedA || !normalizedB) return null;
    return normalizedA === normalizedB;
  };
  return {
    orderRef: fingerprint('order', order.orderId), productOrderRef: fingerprint('product-order', p.productOrderId),
    channel, originProductNo: catalog.originProductNo, productName: catalog.productName, sellerCode,
    change: fields(change || {}, 'lastChangedType lastChangedDate paymentDate productOrderStatus claimType claimStatus'),
    order: fields(order, 'paymentDate orderDate chargeAmount totalPaymentAmount'),
    productOrder: fields(p, 'quantity unitPrice optionPrice productDiscountAmount sellerBurdenDiscountAmount totalProductAmount totalPaymentAmount initialQuantity remainQuantity initialProductAmount remainProductAmount initialPaymentAmount remainPaymentAmount productOrderStatus purchaseDecisionDate claimType claimStatus shippingMethod deliveryMethod expectedDeliveryMethod'),
    delivery: fields(row.delivery || {}, 'deliveryMethod deliveryStatus sendDate deliveredDate'),
    claim: fields(row.cancel || row.claim || row.return || {}, 'claimStatus claimRequestDate claimCompleteDate cancelRequestDate cancelCompletedDate refundAmount refundExpectedDate refundDate cancelQuantity'),
    option: {
      optionCode: presence(p.optionCode), productOption: presence(p.productOption),
      optionCodeRef: p.optionCode ? reference('option-code', p.optionCode) : null,
      productOptionRef: p.productOption ? reference('product-option', p.productOption) : null
    },
    observed: {
      ordererName: presence(order.ordererName), ordererTel: presence(order.ordererTel),
      recipientName: presence(recipient.name), recipientTel1: presence(recipient.tel1), recipientTel2: presence(recipient.tel2),
      ordererEmail: presence(order.ordererEmail), recipientEmail: presence(recipient.email),
      sameName: same(order.ordererName, recipient.name),
      samePhone: same(order.ordererTel, recipient.tel1, true)
    },
    fieldNames: { detail: Object.keys(row).sort(), order: Object.keys(order).sort(), productOrder: Object.keys(p).sort(), recipient: Object.keys(recipient).sort() }
  };
}
async function catalog(token) {
  const list = await request('product search', '/v1/products/search', { token, body: {
    searchKeywordType: 'CHANNEL_PRODUCT_NO', channelProductNos: [Number(channel)], page: 1, size: 10
  } });
  const matches = (list.contents || list.data?.contents || []).flatMap(row =>
    (row.channelProducts || []).filter(item => String(item.channelProductNo) === channel).map(item => ({ row, item })));
  if (matches.length !== 1) throw Error('Expected one matching channel product');
  const { row, item } = matches[0];
  const originProductNo = String(row.originProductNo ?? item.originProductNo ?? '');
  if (!digits(originProductNo) || item.sellerManagementCode !== sellerCode) throw Error('Product ID or seller code mismatch');
  const detail = await request('channel detail', '/v2/products/channel-products/' + channel, { token });
  const origin = detail.originProduct;
  if (!origin || String(origin.originProductNo ?? originProductNo) !== originProductNo ||
      (origin.detailAttribute?.sellerCodeInfo?.sellerManagementCode ?? sellerCode) !== sellerCode) {
    throw Error('Product detail mismatch');
  }
  const options = origin.detailAttribute?.optionInfo || {};
  return {
    channel, originProductNo, sellerCode, productName: item.name,
    list: fields(item, 'statusType channelProductDisplayStatusType salePrice discountedPrice stockQuantity'),
    detail: fields(origin, 'statusType salePrice stockQuantity'),
    hasDeliveryInfo: Boolean(origin.deliveryInfo), deliveryType: origin.deliveryInfo?.deliveryType ?? null,
    options: {
      simple: options.optionSimple?.length ?? 0, combinations: options.optionCombinations?.length ?? 0,
      custom: options.optionCustom?.length ?? 0,
      combinationStockAndPrice: options.optionCombinations?.map(option => fields(option, 'price stockQuantity usable'))
    }
  };
}
function changedPaths(before, after, prefix = '') {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object' ||
      Array.isArray(before) || Array.isArray(after)) return [prefix];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(key =>
    changedPaths(before[key], after[key], prefix ? prefix + '.' + key : key));
}
async function main() {
  if (!command || command === 'help') {
    console.log('Commands: product | scan --from ISO --to ISO | order --id PRODUCT_ORDER_ID [--compare SNAPSHOT_FILENAME]. Optional --product 13937555125.');
    return;
  }
  if (positionals.length !== 1 || !['product', 'scan', 'order'].includes(command) || (values.product && values.product !== channel)) {
    throw Error('Invalid command or product outside the Dear Day allowlist');
  }
  if (command === 'order' && !digits(values.id)) throw Error('Numeric product order ID required');
  if (command === 'scan' && (!stamp(values.from) || !stamp(values.to) ||
      Date.parse(values.to) <= Date.parse(values.from) || Date.parse(values.to) - Date.parse(values.from) > 86400000)) {
    throw Error('Use a timezone-qualified time range of up to 24 hours');
  }
  if (values.compare && !/^snapshot-[0-9TZ-]+\.json$/.test(values.compare)) throw Error('Use the snapshot filename only');
  const snapshots = join(local, 'snapshots');
  const previous = values.compare ? JSON.parse(await readFile(join(snapshots, values.compare), 'utf8')) : null;
  const token = await authenticate();
  const item = await catalog(token);
  if (command === 'product') {
    console.log(JSON.stringify(item, null, 2));
    return;
  }
  const changes = new Map();
  let hasMore = false;
  let ids = values.id ? [values.id] : [];
  if (command === 'scan') {
    const params = new URLSearchParams({ lastChangedFrom: apiTime(values.from), lastChangedTo: apiTime(values.to), limitCount: '50' });
    const result = await request('changed orders', root + '/last-changed-statuses?' + params, { token });
    const data = result.data;
    const events = data?.lastChangeStatuses;
    if (!Array.isArray(events) && !(data == null && result.timestamp && result.traceId)) throw Error('Unexpected changes response');
    if (events == null) console.log(JSON.stringify({ noChangeList: true, responseKeys: Object.keys(result), dataKeys: Object.keys(data || {}) }));
    for (const event of events ?? []) {
      if (digits(event.productOrderId)) changes.set(String(event.productOrderId), event);
    }
    ids = [...changes.keys()];
    hasMore = Boolean(data?.more);
  }
  let orders = [];
  if (ids.length) {
    const result = await request('order detail (read-only POST)', root + '/query', { token, body: { productOrderIds: ids } });
    if (!Array.isArray(result.data)) throw Error('Unexpected order detail response');
    orders = result.data.filter(row => ids.includes(String(row.productOrder?.productOrderId)))
      .map(row => project(row, item, changes.get(String(row.productOrder?.productOrderId)))).filter(Boolean);
  }
  if (command === 'order' && !orders.length) throw Error('Order absent or outside the Dear Day product allowlist');
  const report = { product: item, candidateCount: ids.length, hasMore, orders };
  if (previous) {
    report.changedFields = orders.map(order => {
      const old = previous.orders?.find(candidate => candidate.productOrderRef === order.productOrderRef);
      return { productOrderRef: order.productOrderRef, paths: old ? changedPaths(old, order) : ['new order'] };
    });
  }
  await mkdir(snapshots, { recursive: true });
  const filename = 'snapshot-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
  await writeFile(join(snapshots, filename), JSON.stringify(report, null, 2), { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ ...report, snapshot: filename }, null, 2));
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => { if (stats.length) console.log(JSON.stringify({ calls: stats.length, stats })); });

