'use strict';

/**
 * Wildberries 卖家 API（上架用到的部分），接口以 dev.wildberries.ru 的 02-items.yaml 为准：
 *   类目 / 特征 / 字典：content-api  /content/v2/object/*、/content/v2/directory/*
 *   条码 / 建卡 / 查卡 / 建卡错误：content-api  /content/v2/barcodes、cards/upload、get/cards/list、cards/error/list
 *   传图：content-api  /content/v3/media/file（multipart，X-Nm-Id + X-Photo-Number）
 *   价格与折扣：discounts-prices-api  /api/v2/upload/task；结果 /api/v2/history|buffer/*、隔离区 /api/v2/quarantine/goods
 *   FBS 仓库与库存：marketplace-api  /api/v3/warehouses、PUT /api/v3/stocks/{warehouseId}（按 chrtId）
 *   ТН ВЭД：content-api  /content/v2/directory/tnved（类目可用编码 + 是否要诚实标志）、/api/content/v2/directory/tnved/all（编码说明）
 * 类目、特征、字典按天缓存在 data/wb-cache，避免每次打开都拉几千条。
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const CONTENT = 'https://content-api.wildberries.ru';
const PRICES = 'https://discounts-prices-api.wildberries.ru';
const MARKETPLACE = 'https://marketplace-api.wildberries.ru';
const DAY = 24 * 60 * 60 * 1000;

// 同一卖家账号的限流（毫秒间隔），比官方限额略保守
const PACE = { content: 650, upload: 6500, errors: 7600, media: 650, prices: 700, marketplace: 250 };

class WbError extends Error {
  constructor(message, { status = 0, retryable = false, details = null } = {}) {
    super(message);
    this.status = status;
    this.retryable = retryable;
    this.details = details;
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const lastCall = new Map();
const paceChain = new Map();

function pace(key) {
  const gap = PACE[key] || 0;
  const next = (paceChain.get(key) || Promise.resolve()).then(async () => {
    const wait = (lastCall.get(key) || 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall.set(key, Date.now());
  });
  paceChain.set(key, next.catch(() => {}));
  return next;
}

function detailsText(details) {
  if (!details) return '';
  if (typeof details === 'string') return details;
  if (Array.isArray(details)) return details.map(detailsText).filter(Boolean).join('；');
  if (typeof details === 'object') {
    return Object.entries(details).map(([key, value]) => `${key}: ${detailsText(value)}`).filter(Boolean).join('；');
  }
  return String(details);
}

function bodyMessage(body) {
  if (!body) return '';
  if (typeof body === 'string') return body.slice(0, 300);
  const main = body.errorText || body.message || body.detail || body.title || '';
  const extra = detailsText(body.additionalErrors || body.errors || (body.data && body.data.errors));
  return [main, extra].filter(Boolean).join('：').slice(0, 1200);
}

async function wbRequest(token, key, method, url, { json, form, headers = {}, timeoutMs = 30_000 } = {}) {
  await pace(key);
  const init = { method, headers: { Authorization: token, ...headers }, signal: AbortSignal.timeout(timeoutMs) };
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  }
  if (form) init.body = form;
  let res;
  try {
    res = await fetch(url, init);
  } catch (error) {
    const timeout = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new WbError(timeout ? '连接 WB 超时' : `连不上 WB：${(error.cause && error.cause.code) || error.message}`, { retryable: true });
  }
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch (_) { body = text; }
  const message = bodyMessage(body);
  if (res.status === 429) throw new WbError('WB 接口限流，稍后自动重试', { status: 429, retryable: true });
  if (res.status >= 500) throw new WbError(`WB 服务异常（${res.status}）${message ? `：${message}` : ''}`, { status: res.status, retryable: true });
  if (res.status === 401) throw new WbError('WB 拒绝了这个令牌（401），请到店铺页重新校验', { status: 401 });
  if (res.status === 403) throw new WbError(`令牌没有这项权限（403）${message ? `：${message}` : ''}`, { status: 403 });
  if (!res.ok) throw new WbError(message || `WB 返回 ${res.status}`, { status: res.status, details: body });
  if (body && typeof body === 'object' && body.error === true) throw new WbError(message || 'WB 返回错误', { status: res.status, details: body });
  return body;
}

/* ------------------------------ 缓存 ------------------------------ */

let cacheDir = path.join(__dirname, '..', 'data', 'wb-cache');
const memory = new Map();

function setCacheDir(dir) {
  cacheDir = dir;
}

function cacheFile(name) {
  return path.join(cacheDir, `${name.replace(/[^\w.-]/g, '_')}.json`);
}

/** 同步读缓存（列表页算「还差什么」时用，不联网）；过期也返回，由调用方决定要不要刷新。 */
function peekCache(name) {
  if (memory.has(name)) return memory.get(name);
  try {
    const entry = JSON.parse(fs.readFileSync(cacheFile(name), 'utf8'));
    memory.set(name, entry);
    return entry;
  } catch (_) {
    return null;
  }
}

async function cached(name, ttlMs, load) {
  const entry = peekCache(name);
  if (entry && Date.now() - entry.at < ttlMs) return entry.data;
  const data = await load();
  const next = { at: Date.now(), data };
  memory.set(name, next);
  await fsp.mkdir(cacheDir, { recursive: true });
  await fsp.writeFile(cacheFile(name), JSON.stringify(next), 'utf8');
  return data;
}

/* ------------------------------ 类目与特征 ------------------------------ */

function parents(token) {
  return cached('parents', 7 * DAY, async () => {
    const body = await wbRequest(token, 'content', 'GET', `${CONTENT}/content/v2/object/parent/all?locale=ru`);
    return (body.data || []).map(item => ({ id: item.id, name: item.name }));
  });
}

function subjects(token) {
  return cached('subjects', 7 * DAY, async () => {
    const all = [];
    for (let offset = 0; offset < 100_000; offset += 1000) {
      const body = await wbRequest(token, 'content', 'GET', `${CONTENT}/content/v2/object/all?locale=ru&limit=1000&offset=${offset}`);
      const page = body.data || [];
      page.forEach(item => all.push({ id: item.subjectID, name: item.subjectName, parent_id: item.parentID, parent_name: item.parentName }));
      if (page.length < 1000) break;
    }
    return all;
  });
}

function mapCharc(item) {
  return {
    id: item.charcID,
    name: item.name,
    required: Boolean(item.required),
    type: item.charcType,
    max: Number(item.maxCount) || 0,
    unit: item.unitName || '',
    popular: Boolean(item.popular),
    filter: Boolean(item.hasFilter),
    variable: Boolean(item.isVariable),
    named: Boolean(item.existNamedField),
  };
}

function charcs(token, subjectId) {
  return cached(`charcs-${subjectId}`, DAY, async () => {
    const body = await wbRequest(token, 'content', 'GET', `${CONTENT}/content/v2/object/charcs/${subjectId}?locale=ru`);
    return (body.data || []).map(mapCharc);
  });
}

function peekCharcs(subjectId) {
  const entry = peekCache(`charcs-${subjectId}`);
  return entry ? entry.data : null;
}

// 这几项特征的取值只能来自 WB 字典（charcs 接口的说明里点名要用单独的方法取值）
const DICT_RULES = [
  [/^(основной )?цвет$/i, 'colors'],
  [/^пол$/i, 'kinds'],
  [/^страна производства$/i, 'countries'],
  [/^сезон$/i, 'seasons'],
  [/^ставка ндс$/i, 'vat'],
  [/^(код )?тн ?вэд/i, 'tnved'],
];

function dictKindOf(name) {
  const rule = DICT_RULES.find(([pattern]) => pattern.test(String(name || '').trim()));
  return rule ? rule[1] : '';
}

const DICT_PATHS = { colors: 'colors', kinds: 'kinds', countries: 'countries', seasons: 'seasons', vat: 'vat' };

function dictName(kind, subjectId) {
  return kind === 'tnved' ? `dict-tnved-${subjectId}` : `dict-${kind}`;
}

/**
 * 类目可用的 ТН ВЭД（欧亚海关编码）：[{ code, kiz, description }]。
 * kiz=true 表示这个编码的商品必须贴「诚实标志」（Честный знак）。
 * 编码说明按前 4 位去全量编码表里查，查不到就留空。
 */
function tnvedInfo(token, subjectId) {
  return cached(`tnved-${subjectId}`, 7 * DAY, async () => {
    const body = await wbRequest(token, 'content', 'GET', `${CONTENT}/content/v2/directory/tnved?subjectID=${subjectId}&locale=ru`);
    const list = (body.data || []).map(item => ({ code: String(item.tnved || ''), kiz: Boolean(item.isKiz), description: '' })).filter(item => item.code);
    const descriptions = new Map();
    for (const prefix of [...new Set(list.map(item => item.code.slice(0, 4)))].slice(0, 30)) {
      try {
        const all = await wbRequest(token, 'content', 'GET', `${CONTENT}/api/content/v2/directory/tnved/all?search=${prefix}&locale=ru`);
        for (const entry of (all && all.data) || []) descriptions.set(String(entry.tnved), String(entry.description || ''));
      } catch (_) { /* 说明只是给 AI 参考，缺了也能选 */ }
    }
    list.forEach(item => { item.description = (descriptions.get(item.code) || '').slice(0, 300); });
    return list;
  });
}

function peekTnved(subjectId) {
  const entry = peekCache(`tnved-${subjectId}`);
  return entry ? entry.data : null;
}

function dictionary(token, kind, subjectId) {
  if (kind === 'tnved') return tnvedInfo(token, subjectId).then(list => list.map(item => item.code));
  return cached(dictName(kind, subjectId), 7 * DAY, async () => {
    const body = await wbRequest(token, 'content', 'GET', `${CONTENT}/content/v2/directory/${DICT_PATHS[kind]}?locale=ru`);
    return (body.data || []).map(item => (typeof item === 'string' ? item : item && item.name)).filter(Boolean).map(String);
  });
}

function peekDictionary(kind, subjectId) {
  if (kind === 'tnved') {
    const list = peekTnved(subjectId);
    return list ? list.map(item => item.code) : null;
  }
  const entry = peekCache(dictName(kind, subjectId));
  return entry ? entry.data : null;
}

/* ------------------------------ 建卡 ------------------------------ */

async function barcodes(token, count) {
  const body = await wbRequest(token, 'content', 'POST', `${CONTENT}/content/v2/barcodes`, { json: { count } });
  const list = Array.isArray(body && body.data) ? body.data.map(String) : [];
  if (list.length < count) throw new WbError('WB 没有返回足够的条码');
  return list;
}

function uploadCards(token, cards) {
  return wbRequest(token, 'upload', 'POST', `${CONTENT}/content/v2/cards/upload`, { json: cards, timeoutMs: 60_000 });
}

/**
 * 改已有卡片的长宽高和重量。WB 的编辑接口会整张覆盖，所以先读回整张卡，只换 dimensions 再原样提交。
 * 结果是异步的：失败原因过一会儿出现在 cardErrors 里。
 */
async function updateDimensions(token, nmId, dimensions) {
  const card = (await findCards(token, String(nmId))).find(item => item.nmID === nmId);
  if (!card) throw new WbError('WB 上没找到这张卡片，先同步一次');
  const update = {
    nmID: card.nmID,
    vendorCode: card.vendorCode,
    ...(card.brand ? { brand: card.brand } : {}),
    title: card.title,
    description: card.description,
    dimensions,
    characteristics: (card.characteristics || []).map(item => ({ id: item.id, value: item.value })),
    sizes: (card.sizes || []).map(size => ({
      chrtID: size.chrtID,
      ...(size.techSize ? { techSize: size.techSize } : {}),
      ...(size.wbSize ? { wbSize: size.wbSize } : {}),
      skus: size.skus || [],
    })),
  };
  await wbRequest(token, 'upload', 'POST', `${CONTENT}/content/v2/cards/update`, { json: [update], timeoutMs: 60_000 });
  return card;
}

async function findCards(token, textSearch) {
  const body = await wbRequest(token, 'content', 'POST', `${CONTENT}/content/v2/get/cards/list?locale=ru`, {
    json: { settings: { cursor: { limit: 100 }, filter: { textSearch, withPhoto: -1 } } },
  });
  return Array.isArray(body && body.cards) ? body.cards : [];
}

/**
 * 最近的建卡错误：{ vendorCode: { at, messages } }，同一货号只取最新一批。
 * sinceMs 之前（含）的批次不算：列表里会一直留着以前失败的记录。
 */
async function cardErrors(token, sinceMs = 0) {
  const body = await wbRequest(token, 'errors', 'POST', `${CONTENT}/content/v2/cards/error/list?locale=ru`, {
    json: { cursor: { limit: 100 }, order: { ascending: false } },
  });
  const result = {};
  const items = (body && body.data && body.data.items) || [];
  for (const item of items) {
    const at = Date.parse(item.updatedAt);
    if (sinceMs && Number.isFinite(at) && at <= sinceMs) continue;
    for (const [vendorCode, list] of Object.entries(item.errors || {})) {
      if (result[vendorCode]) continue;
      const subject = item.subjects && item.subjects[vendorCode];
      result[vendorCode] = {
        at: Number.isFinite(at) ? at : 0,
        messages: (Array.isArray(list) ? list : [list]).map(String),
        subject: subject && subject.name ? String(subject.name) : '',
      };
    }
  }
  return result;
}

/* ------------------------------ 在线商品 ------------------------------ */

const chunk = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * 按 updatedAt 升序翻完卡片列表。from 是上次结束时的游标（只取之后新增或改过的卡）；
 * 返回 { cards, cursor }，cursor 存下来给下次增量同步。
 */
async function listCards(token, from = null, onPage = () => {}) {
  const cards = [];
  let cursor = from ? { updatedAt: from.updatedAt, nmID: from.nmID } : null;
  for (let page = 0; page < 2000; page += 1) {
    const body = await wbRequest(token, 'content', 'POST', `${CONTENT}/content/v2/get/cards/list?locale=ru`, {
      json: { settings: { sort: { ascending: true }, cursor: { limit: 100, ...(cursor || {}) }, filter: { withPhoto: -1 } } },
    });
    const list = Array.isArray(body && body.cards) ? body.cards : [];
    cards.push(...list);
    const next = body && body.cursor;
    if (next && next.updatedAt && next.nmID) cursor = { updatedAt: next.updatedAt, nmID: next.nmID };
    onPage(cards.length);
    if (!next || !(Number(next.total) >= 100) || !list.length) break;
  }
  return { cards, cursor };
}

async function listTrash(token, onPage = () => {}) {
  const cards = [];
  let cursor = null;
  for (let page = 0; page < 2000; page += 1) {
    const body = await wbRequest(token, 'content', 'POST', `${CONTENT}/content/v2/get/cards/trash?locale=ru`, {
      json: { settings: { sort: { ascending: true }, cursor: { limit: 100, ...(cursor || {}) } } },
    });
    const list = Array.isArray(body && body.cards) ? body.cards : [];
    cards.push(...list);
    const next = body && body.cursor;
    if (next && next.trashedAt && next.nmID) cursor = { trashedAt: next.trashedAt, nmID: next.nmID };
    onPage(cards.length);
    if (!next || !(Number(next.total) >= 100) || !list.length) break;
  }
  return cards;
}

async function trashCards(token, nmIDs) {
  for (const part of chunk(nmIDs, 1000)) {
    await wbRequest(token, 'content', 'POST', `${CONTENT}/content/v2/cards/delete/trash`, { json: { nmIDs: part } });
  }
}

async function recoverCards(token, nmIDs) {
  for (const part of chunk(nmIDs, 1000)) {
    await wbRequest(token, 'content', 'POST', `${CONTENT}/content/v2/cards/recover`, { json: { nmIDs: part } });
  }
}

function mapGood(item) {
  const size = (item.sizes || [])[0] || {};
  return {
    nm_id: item.nmID,
    price: Number(size.price) || 0,
    final_price: Number(size.discountedPrice) || 0,
    discount: Number(item.discount) || 0,
    currency: item.currencyIsoCode4217 || '',
  };
}

/** 价格与折扣：不传 nmIDs 时翻完全部商品。 */
async function listPrices(token, nmIDs = null) {
  const result = [];
  if (nmIDs) {
    for (const part of chunk(nmIDs, 1000)) {
      const body = await wbRequest(token, 'prices', 'POST', `${PRICES}/api/v2/list/goods/filter`, { json: { nmList: part } });
      result.push(...((body && body.data && body.data.listGoods) || []).map(mapGood));
    }
    return result;
  }
  for (let offset = 0; offset < 1_000_000; offset += 1000) {
    const body = await wbRequest(token, 'prices', 'GET', `${PRICES}/api/v2/list/goods/filter?limit=1000&offset=${offset}`);
    const page = (body && body.data && body.data.listGoods) || [];
    result.push(...page.map(mapGood));
    if (page.length < 1000) break;
  }
  return result;
}

/** 卖家仓库里各 chrtId 的库存：{ chrtId: amount }。 */
async function getStocks(token, warehouseId, chrtIds) {
  const result = {};
  for (const part of chunk(chrtIds, 1000)) {
    const body = await wbRequest(token, 'marketplace', 'POST', `${MARKETPLACE}/api/v3/stocks/${warehouseId}`, { json: { chrtIds: part } });
    for (const item of (body && body.stocks) || []) result[item.chrtId] = Number(item.amount) || 0;
  }
  return result;
}

function uploadMedia(token, nmId, number, buffer, mime, filename) {
  const form = new FormData();
  form.append('uploadfile', new Blob([buffer], { type: mime }), filename);
  return wbRequest(token, 'media', 'POST', `${CONTENT}/content/v3/media/file`, {
    form, headers: { 'X-Nm-Id': String(nmId), 'X-Photo-Number': String(number) }, timeoutMs: 120_000,
  });
}

/* ------------------------------ 价格与库存 ------------------------------ */

/** 提交改价任务，返回 WB 的上传任务号（WB 异步处理，生效与否要用 priceTask / listPrices 核对）。 */
async function setPrices(token, items) {
  const ids = [];
  for (const part of chunk(items, 1000)) {
    try {
      const body = await wbRequest(token, 'prices', 'POST', `${PRICES}/api/v2/upload/task`, { json: { data: part } });
      if (body && body.data && body.data.id) ids.push(body.data.id);
    } catch (error) {
      const duplicate = error instanceof WbError && error.details && error.details.data && error.details.data.id;
      if (duplicate) ids.push(duplicate);
      // 「价格和折扣已经是这个值」不算失败，由调用方读回核对
      else if (!(error instanceof WbError && error.status === 400 && /already set/i.test(error.message))) throw error;
    }
  }
  return ids;
}

async function optionalPrices(token, url) {
  try {
    return await wbRequest(token, 'prices', 'GET', url);
  } catch (error) {
    if (error instanceof WbError && (error.status === 400 || error.status === 404)) return null;
    throw error;
  }
}

/**
 * 改价任务的处理结果：state = pending（WB 还在处理）/ done / canceled / unknown（两边都查不到）；
 * errors = { nmID: WB 给的错误原因 }，只有部分或全部失败（状态 5、6）时才有。
 */
async function priceTask(token, uploadId) {
  const query = `uploadID=${encodeURIComponent(uploadId)}`;
  const history = await optionalPrices(token, `${PRICES}/api/v2/history/tasks?${query}`);
  const status = history && history.data && Number(history.data.status);
  if (status) {
    const errors = {};
    if (status === 5 || status === 6) {
      for (let offset = 0; offset < 100_000; offset += 1000) {
        const body = await wbRequest(token, 'prices', 'GET', `${PRICES}/api/v2/history/goods/task?${query}&limit=1000&offset=${offset}`);
        const page = (body && body.data && body.data.historyGoods) || [];
        for (const good of page) if (good.errorText) errors[good.nmID] = String(good.errorText);
        if (page.length < 1000) break;
      }
    }
    return { state: status === 4 ? 'canceled' : 'done', status, errors };
  }
  const buffer = await optionalPrices(token, `${PRICES}/api/v2/buffer/tasks?${query}`);
  if (buffer && buffer.data && buffer.data.status) return { state: 'pending', status: Number(buffer.data.status), errors: {} };
  return { state: 'unknown', status: 0, errors: {} };
}

/** 价格隔离区：新折后价比当前价低太多时，WB 把商品扣在这里，价格不生效。 */
async function quarantine(token) {
  const result = [];
  for (let offset = 0; offset < 100_000; offset += 1000) {
    const body = await wbRequest(token, 'prices', 'GET', `${PRICES}/api/v2/quarantine/goods?limit=1000&offset=${offset}`);
    const page = (body && body.data && body.data.quarantineGoods) || [];
    result.push(...page.map(item => ({
      nm_id: item.nmID, new_price: item.newPrice, old_price: item.oldPrice, new_discount: item.newDiscount, old_discount: item.oldDiscount,
    })));
    if (page.length < 1000) break;
  }
  return result;
}

async function warehouses(token) {
  const body = await wbRequest(token, 'marketplace', 'GET', `${MARKETPLACE}/api/v3/warehouses`);
  return (Array.isArray(body) ? body : []).map(item => ({
    id: item.id, name: item.name, office_id: item.officeId, cargo_type: item.cargoType, delivery_type: item.deliveryType,
  }));
}

async function setStocks(token, warehouseId, stocks) {
  for (const part of chunk(stocks, 1000)) {
    await wbRequest(token, 'marketplace', 'PUT', `${MARKETPLACE}/api/v3/stocks/${warehouseId}`, { json: { stocks: part } });
  }
}

module.exports = {
  WbError,
  setCacheDir,
  parents,
  subjects,
  charcs,
  peekCharcs,
  dictKindOf,
  dictionary,
  peekDictionary,
  tnvedInfo,
  peekTnved,
  barcodes,
  uploadCards,
  findCards,
  updateDimensions,
  cardErrors,
  uploadMedia,
  setPrices,
  priceTask,
  quarantine,
  warehouses,
  setStocks,
  listCards,
  listTrash,
  trashCards,
  recoverCards,
  listPrices,
  getStocks,
};
