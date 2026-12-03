#!/usr/bin/env node
'use strict';

/**
 * 黄金矿工复刻 · 本地工作台服务
 *
 * 目标：对接「FBS挖矿」Chrome 采集扩展，在不改扩展协议的前提下，
 * 提供一个与 http://localhost:3000 完全兼容的本地服务端，使插件可以：
 *   1) 通过 /plugin-auth 页面完成「登录注入」（chrome.runtime.sendMessage → LOGIN_SUCCESS）
 *   2) 通过 /api/auth/plugin-session 刷新令牌
 *   3) 采集完成后把商品 payload POST 到 /api/products 落进本地库
 *
 * 零依赖：仅使用 Node.js 内置模块。
 */

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const ai = require('./lib/ai');
const { generateCopywriting } = require('./lib/copywriting');
const { mmToCm, gToKg, applyCollectDimsToProcessSkus, applyProcessDimsToCollectSkus } = require('./lib/dims');
const { normalizeKeywordSettings, researchKeywords } = require('./lib/keywords');
const { templatePrompt, migrateStylePrompt, stylePromptsChanged } = require('./lib/styles');
const { DEFAULT_PRICING_SETTINGS, normalizePricingSettings, suggestPrice } = require('./lib/pricing');
const {
  MODES: WB_PRICING_MODES, CEL_CHANNELS: WB_CEL_CHANNELS, normalizeProcessPricing, quotePricing,
  lookupOnlineCost, onlineSaleMargin,
} = require('./lib/wb-pricing');
const wb = require('./lib/wb-api');
const {
  COLLECT_MAIN_GALLERY_SIZE, galleryQuotaFull,
} = require('./lib/collect-gallery');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SECRET_FILE = path.join(DATA_DIR, 'secret.key');

const TOKEN_PREFIX = 'gmpa_';
const ACCESS_TTL_SECONDS = 2 * 60 * 60;         // 访问令牌 2 小时
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;  // 刷新令牌 30 天
const BUILD_ID = 'local-workbench-v0.2';

const MARKETPLACE_PLATFORMS = ['ozon', 'wildberries'];
const SOURCE_PLATFORMS = ['taobao', 'tmall', '1688', 'pdd', 'wildberries', 'ozon', 'amazon'];

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

function log(...args) {
  console.log(`[${new Date().toISOString()}]`, ...args);
}

function b64u(input) {
  return Buffer.from(input).toString('base64url');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function loadSecret() {
  ensureDir(DATA_DIR);
  try {
    const value = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (value) return value;
  } catch (_) { /* 首次运行，生成新密钥 */ }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, secret, { mode: 0o600 });
  return secret;
}

const SECRET = loadSecret();

/* ------------------------------------------------------------------ */
/* 数据存储（单文件 JSON，串行写入）                                    */
/* ------------------------------------------------------------------ */

const EMPTY_DB = {
  version: 2,
  users: {},
  refreshTokens: {},
  products: [],
  shops: [],
  collects: [],
  processes: [],
  listings: [],
  online: [],
  settings: {},
  tasks: [],
};

let db = null;
let writeChain = Promise.resolve();
let dbDirty = false;
let dbFlushTimer = null;
const DB_FLUSH_DELAY = 500;

function loadDb() {
  if (db) return db;
  ensureDir(DATA_DIR);
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    db = {
      ...EMPTY_DB,
      ...parsed,
      products: Array.isArray(parsed.products) ? parsed.products : [],
      shops: Array.isArray(parsed.shops) ? parsed.shops : [],
      collects: Array.isArray(parsed.collects) ? parsed.collects.map(migrateCollect) : [],
      processes: Array.isArray(parsed.processes) ? parsed.processes : [],
      listings: Array.isArray(parsed.listings) ? parsed.listings : [],
      online: Array.isArray(parsed.online) ? parsed.online : [],
    };
  } catch (_) {
    db = structuredClone(EMPTY_DB);
    persistDb();
  }
  return db;
}

/** 标记脏，下一 tick 合并一次写盘。紧凑 JSON，不加缩进。 */
function persistDb() {
  dbDirty = true;
  if (!dbFlushTimer) {
    dbFlushTimer = setTimeout(flushDb, DB_FLUSH_DELAY);
  }
  return writeChain;
}

function flushDb() {
  dbFlushTimer = null;
  if (!dbDirty) return writeChain;
  dbDirty = false;
  const snapshot = JSON.stringify(db);
  writeChain = writeChain.then(async () => {
    const tmp = `${DB_FILE}.tmp`;
    await fsp.writeFile(tmp, snapshot, 'utf8');
    await fsp.rename(tmp, DB_FILE);
  }).catch(error => {
    log('持久化失败:', error.message);
  });
  return writeChain;
}

/** 进程退出前同步刷盘，防丢数据。 */
function flushDbSync() {
  if (dbFlushTimer) { clearTimeout(dbFlushTimer); dbFlushTimer = null; }
  if (!dbDirty || !db) return;
  dbDirty = false;
  try { fs.writeFileSync(DB_FILE, JSON.stringify(db), 'utf8'); } catch (error) { log('退出刷盘失败:', error.message); }
}

/* ------------------------------------------------------------------ */
/* 用户与令牌                                                          */
/* ------------------------------------------------------------------ */

const LOCAL_USER_ID = 'local-user-001';

function buildLocalUser() {
  const farFuture = '2099-12-31T00:00:00.000Z';
  const memberships = {};
  for (const platform of ['ozon', 'wildberries']) {
    memberships[platform] = { canUseSystem: true, accessExpiresAt: farFuture, plan: 'local' };
  }
  return {
    id: LOCAL_USER_ID,
    userId: LOCAL_USER_ID,
    user_id: LOCAL_USER_ID,
    email: 'local@workbench.dev',
    name: '本地工作台',
    avatar: null,
    accessStatus: 'active',
    isSystemEnabled: true,
    platformMemberships: memberships,
    createdAt: new Date().toISOString(),
  };
}

function getLocalUser() {
  const store = loadDb();
  if (!store.users[LOCAL_USER_ID]) {
    store.users[LOCAL_USER_ID] = buildLocalUser();
    persistDb();
  }
  return store.users[LOCAL_USER_ID];
}

function signAccessToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    sub: user.id,
    user_id: user.id,
    email: user.email,
    name: user.name,
    iat: now,
    exp: now + ACCESS_TTL_SECONDS,
    iss: 'local-workbench',
    build: BUILD_ID,
  };
  const head = b64u(JSON.stringify(header));
  const body = b64u(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url');
  return `${TOKEN_PREFIX}${head}.${body}.${sig}`;
}

/** 解析并校验访问令牌；失败返回 null。 */
function verifyAccessToken(token) {
  if (!token || typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX)) return null;
  const parts = token.slice(TOKEN_PREFIX.length).split('.');
  if (parts.length !== 3) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  const given = Buffer.from(parts[2]);
  const want = Buffer.from(expected);
  if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return null;
  let payload = null;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch (_) {
    return null;
  }
  if (!payload || !payload.sub) return null;
  if (payload.exp && payload.exp * 1000 <= Date.now()) return null;
  return payload;
}

function issueRefreshToken(userId) {
  const store = loadDb();
  const token = `gmpr_${crypto.randomBytes(32).toString('hex')}`;
  store.refreshTokens[token] = {
    userId,
    createdAt: Date.now(),
    expiresAt: Date.now() + REFRESH_TTL_SECONDS * 1000,
  };
  // 控制会话数量，避免无限增长。
  const entries = Object.entries(store.refreshTokens);
  if (entries.length > 50) {
    entries.sort((a, b) => (a[1].createdAt || 0) - (b[1].createdAt || 0));
    for (const [key] of entries.slice(0, entries.length - 50)) delete store.refreshTokens[key];
  }
  persistDb();
  return token;
}

function resolveRefreshToken(token) {
  if (!token) return null;
  const store = loadDb();
  const record = store.refreshTokens[token];
  if (!record) return null;
  if (record.expiresAt && record.expiresAt < Date.now()) {
    delete store.refreshTokens[token];
    persistDb();
    return null;
  }
  return record;
}

/** 生成一次完整的登录凭证（供 /plugin-auth 页面注入扩展）。 */
function createLoginPayload() {
  const user = getLocalUser();
  return {
    token: signAccessToken(user),
    refreshToken: issueRefreshToken(user.id),
    user,
    gmSlot: null,
    appBuildId: BUILD_ID,
  };
}

/* ------------------------------------------------------------------ */
/* HTTP 基础设施                                                       */
/* ------------------------------------------------------------------ */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Plugin-Version,X-Plugin-Distribution,X-GoldMiner-Deployment,X-GoldMiner-Developer-ID,X-GM-Slot',
  'Access-Control-Expose-Headers': 'x-gm-slot',
  'Access-Control-Max-Age': '600',
};

function sendJson(res, status, body, extraHeaders = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...CORS_HEADERS,
    ...extraHeaders,
  });
  res.end(data);
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store', ...CORS_HEADERS });
  res.end(text);
}

/**
 * 图片文件按 ETag (mtime+size) 缓存，用 createReadStream 流式输出。
 * 图片内容会被重画替换（文件名不变），所以不能 max-age 长缓存，ETag 足够。
 */
async function serveImageCached(req, res, filePath, mime) {
  let stat;
  try { stat = await fsp.stat(filePath); } catch (_) { return sendText(res, 404, 'Not Found'); }
  const etag = `"${stat.mtimeMs.toString(36)}-${stat.size.toString(36)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ETag: etag, ...CORS_HEADERS });
    return res.end();
  }
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
    ETag: etag,
    ...CORS_HEADERS,
  });
  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
  stream.on('error', () => { if (!res.writableEnded) res.end(); });
}

function readJsonBody(req, limitBytes = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('请求体过大'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve(null);
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        resolve({ __raw: raw });
      }
    });
    req.on('error', reject);
  });
}

function bearerToken(req) {
  const value = String(req.headers.authorization || '');
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function requirePluginAuth(req, res) {
  const token = bearerToken(req);
  const auth = verifyAccessToken(token);
  if (!auth) {
    sendJson(res, 401, {
      success: false,
      code: 'AUTH_EXPIRED',
      error: '插件登录已过期，请重新登录',
    });
    return null;
  }
  return auth;
}

/* ------------------------------------------------------------------ */
/* 商品数据                                                            */
/* ------------------------------------------------------------------ */

function newId() {
  return crypto.randomUUID();
}

function trimString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeMarketplace(value) {
  const normalized = trimString(value).toLowerCase();
  return MARKETPLACE_PLATFORMS.includes(normalized) ? normalized : 'ozon';
}

function normalizeMarketplaceList(value) {
  const raw = Array.isArray(value) ? value : [value];
  const list = raw.map(item => trimString(item).toLowerCase()).filter(item => MARKETPLACE_PLATFORMS.includes(item));
  return list.length ? Array.from(new Set(list)) : ['ozon'];
}

function canonicalUrl(value) {
  const raw = trimString(value);
  if (!raw) return '';
  try {
    const url = new URL(raw);
    url.hash = '';
    // 淘宝/1688 等链接的 spm、trackId 之类的追踪参数对去重无意义。
    for (const key of ['spm', 'scm', 'from', 'trackId', 'abbucket', 'ali_trackid']) {
      url.searchParams.delete(key);
    }
    return url.toString();
  } catch (_) {
    return raw;
  }
}

function productKey(sourcePlatform, sourceUrl, marketplacePlatform) {
  return [sourcePlatform || '', canonicalUrl(sourceUrl), marketplacePlatform || ''].join('::');
}

function buildSkuRecords(product, incomingSkus) {
  const previous = new Map();
  for (const record of product.sku_records || []) {
    previous.set(String(record.source_sku_id), record);
  }
  const skus = Array.isArray(incomingSkus) ? incomingSkus : [];
  return skus.map(sku => {
    const sourceSkuId = sku?.source_sku_id != null ? String(sku.source_sku_id) : '';
    const existing = previous.get(sourceSkuId);
    return {
      id: existing?.id || newId(),
      source_sku_id: sourceSkuId,
      price: sku?.price_after_coupon ?? sku?.price_display ?? null,
    };
  });
}

function summarizeProduct(product) {
  return {
    id: product.id,
    marketplace_platform: product.marketplace_platform,
    source_platform: product.source_platform,
    source_title: product.source_title,
    source_url: product.source_url,
    source_sku_id: product.source_sku_id || null,
    external_product_id: product.external_product_id || null,
    main_image: (product.main_images || [])[0] || null,
    image_count: (product.main_images || []).length,
    detail_image_count: (product.description_images || []).length,
    video_count: (product.videos || []).length,
    price_display: product.price_display || null,
    price_after_coupon: product.price_after_coupon || null,
    sku_count: Array.isArray(product.skus) ? product.skus.length : 0,
    status: product.status || 'collected',
    created_at: product.created_at,
    updated_at: product.updated_at,
  };
}

/** 采集结果落库（幂等：同平台同链接同目标平台视为同一条）。 */
function upsertProduct(payload, marketplacePlatform) {
  const store = loadDb();
  const sourcePlatform = trimString(payload.source_platform).toLowerCase();
  const sourceUrl = trimString(payload.source_url);
  const key = productKey(sourcePlatform, sourceUrl, marketplacePlatform);
  const now = new Date().toISOString();

  let product = store.products.find(item => productKey(item.source_platform, item.source_url, item.marketplace_platform) === key);

  if (!product) {
    product = {
      id: newId(),
      external_product_id: null,
      created_at: now,
      status: 'collected',
      sku_records: [],
    };
    store.products.push(product);
  }

  product.marketplace_platform = marketplacePlatform;
  product.source_platform = sourcePlatform;
  product.source_url = sourceUrl;
  product.source_visit_url = payload.source_visit_url || sourceUrl;
  product.source_title = payload.source_title || product.source_title || '（未命名商品）';
  product.source_sku_id = payload.source_sku_id || null;
  product.main_images = Array.isArray(payload.main_images) ? payload.main_images : [];
  product.description_images = Array.isArray(payload.description_images) ? payload.description_images : [];
  product.videos = Array.isArray(payload.videos) ? payload.videos : [];
  product.price_display = payload.price_display || null;
  product.price_after_coupon = payload.price_after_coupon || null;
  product.skus = Array.isArray(payload.skus) ? payload.skus : [];
  product.sku_props = Array.isArray(payload.sku_props) ? payload.sku_props : [];
  product.raw_params = payload.raw_params || {};
  product.raw_payload = payload.raw_payload || null;
  product.collect_debug = Array.isArray(payload.collect_debug) ? payload.collect_debug : [];
  product.runtime_metadata = payload.runtime_metadata || null;
  product.sku_price_collection_method = payload.sku_price_collection_method || null;
  product.updated_at = now;
  product.payload = payload;
  product.sku_records = buildSkuRecords(product, product.skus);

  persistDb();
  return product;
}

/* ------------------------------------------------------------------ */
/* 路由：认证                                                          */
/* ------------------------------------------------------------------ */

async function handleAuthPluginSession(req, res) {
  const body = (await readJsonBody(req)) || {};
  const refreshToken = trimString(body.refreshToken);
  if (!refreshToken) {
    return sendJson(res, 401, { success: false, code: 'UNAUTHENTICATED', error: '缺少刷新令牌' });
  }
  const record = resolveRefreshToken(refreshToken);
  if (!record) {
    return sendJson(res, 401, { success: false, code: 'AUTH_EXPIRED', error: '插件登录已过期，请重新登录' });
  }
  const store = loadDb();
  const user = store.users[record.userId] || getLocalUser();
  const accessToken = signAccessToken(user);
  const nextRefreshToken = issueRefreshToken(user.id);

  log(`令牌刷新成功 user=${user.id} ext=${trimString(body.extensionId) || '-'}`);

  return sendJson(res, 200, {
    success: true,
    data: {
      accessToken,
      refreshToken: nextRefreshToken,
      user,
      accessStatus: 'active',
      isSystemEnabled: true,
    },
    serverNowMs: Date.now(),
  });
}

async function handleAuthRevoke(req, res) {
  const body = (await readJsonBody(req)) || {};
  const refreshToken = trimString(body.refreshToken);
  if (refreshToken) {
    const store = loadDb();
    delete store.refreshTokens[refreshToken];
    persistDb();
  }
  return sendJson(res, 200, { success: true, data: null, serverNowMs: Date.now() });
}

async function handleAuthVerify(req, res) {
  const auth = verifyAccessToken(bearerToken(req));
  if (!auth) {
    return sendJson(res, 401, { success: false, code: 'AUTH_EXPIRED', error: '登录已过期' });
  }
  const user = getLocalUser();
  return sendJson(res, 200, {
    success: true,
    data: { user, accessStatus: 'active', isSystemEnabled: true },
    serverNowMs: Date.now(),
  });
}

async function handleAuthSync(req, res) {
  const auth = verifyAccessToken(bearerToken(req));
  if (!auth) return sendJson(res, 401, { success: false, code: 'AUTH_EXPIRED', error: '登录已过期' });
  return sendJson(res, 200, { success: true, data: { user: getLocalUser() }, serverNowMs: Date.now() });
}

async function handleAuthLogout(req, res) {
  return sendJson(res, 200, { success: true, data: null, serverNowMs: Date.now() });
}

/** /plugin-auth 页面用：直接在本地生成一套插件凭证。 */
async function handlePluginBootstrap(req, res) {
  const payload = createLoginPayload();
  log(`签发插件凭证 user=${payload.user.id}`);
  return sendJson(res, 200, { success: true, data: payload, serverNowMs: Date.now() });
}

/* ------------------------------------------------------------------ */
/* 路由：商品                                                          */
/* ------------------------------------------------------------------ */

async function handleCreateProduct(req, res) {
  const auth = requirePluginAuth(req, res);
  if (!auth) return;

  const body = (await readJsonBody(req)) || {};
  if (!body || typeof body !== 'object') {
    return sendJson(res, 400, { success: false, code: 'INVALID_PAYLOAD', error: '请求体不是合法 JSON' });
  }
  const sourceUrl = trimString(body.source_url);
  const sourcePlatform = trimString(body.source_platform).toLowerCase();
  if (!sourceUrl || !sourcePlatform) {
    return sendJson(res, 400, {
      success: false,
      code: 'missing_product_identity',
      error: '缺少商品链接或来源平台',
    });
  }

  const marketplacePlatform = normalizeMarketplace(body.marketplace_platform || body.marketplacePlatform);
  const product = upsertProduct(body, marketplacePlatform);
  log(`采集落库 [${sourcePlatform} → ${marketplacePlatform}] ${product.source_title.slice(0, 40)} (${product.skus.length} SKU)`);

  return sendJson(res, 200, {
    success: true,
    data: {
      id: product.id,
      external_product_id: product.external_product_id,
      sku_records: product.sku_records.map(record => ({ id: record.id, source_sku_id: record.source_sku_id })),
    },
  });
}

async function handleListProducts(req, res, url) {
  const store = loadDb();
  const marketplace = trimString(url.searchParams.get('marketplace_platform')).toLowerCase();
  const sourcePlatform = trimString(url.searchParams.get('source_platform')).toLowerCase();
  const keyword = trimString(url.searchParams.get('q')).toLowerCase();
  const statusFilter = trimString(url.searchParams.get('status')).toLowerCase();
  const readyOnly = ['1', 'true', 'yes'].includes(trimString(url.searchParams.get('ready')).toLowerCase());
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 60, 1), 200);
  const offset = Math.max(Number(url.searchParams.get('offset')) || 0, 0);

  let items = store.products.slice();
  if (marketplace) items = items.filter(item => item.marketplace_platform === marketplace);
  if (sourcePlatform) items = items.filter(item => item.source_platform === sourcePlatform);
  if (statusFilter) items = items.filter(item => (item.status || 'collected') === statusFilter);
  if (readyOnly) items = items.filter(item => evaluateReadiness(item).ready);
  if (keyword) {
    items = items.filter(item => String(item.source_title || '').toLowerCase().includes(keyword)
      || String(item.source_url || '').toLowerCase().includes(keyword)
      || String(item.workspace?.copywriting?.title_ru || '').toLowerCase().includes(keyword));
  }
  items.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));

  const total = items.length;
  const page = items.slice(offset, offset + limit).map(summarizeProductForErp);
  return sendJson(res, 200, {
    success: true,
    data: {
      items: page,
      total,
      limit,
      offset,
      stats: buildStats(store.products),
    },
  });
}

function buildStats(products) {
  const byMarketplace = {};
  const bySource = {};
  for (const item of products) {
    byMarketplace[item.marketplace_platform] = (byMarketplace[item.marketplace_platform] || 0) + 1;
    bySource[item.source_platform] = (bySource[item.source_platform] || 0) + 1;
  }
  return { total: products.length, by_marketplace: byMarketplace, by_source: bySource };
}

async function handleGetProduct(req, res, id) {
  const store = loadDb();
  const product = store.products.find(item => item.id === id);
  if (!product) return sendJson(res, 404, { success: false, error: '商品不存在' });
  const workspace = ensureWorkspace(product);
  return sendJson(res, 200, {
    success: true,
    data: {
      ...product,
      workspace,
      readiness: evaluateReadiness(product),
      settings: { pricing: getSettings().pricing },
    },
  });
}

async function handleDeleteProduct(req, res, id) {
  const store = loadDb();
  const index = store.products.findIndex(item => item.id === id);
  if (index < 0) return sendJson(res, 404, { success: false, error: '商品不存在' });
  const [removed] = store.products.splice(index, 1);
  persistDb();
  return sendJson(res, 200, { success: true, data: { id: removed.id } });
}

/** 插件列表页/详情页会轮询这里判断是否已采集。 */
async function handleCollectionStatus(req, res) {
  const auth = requirePluginAuth(req, res);
  if (!auth) return;

  const body = (await readJsonBody(req)) || {};
  const sourcePlatform = trimString(body.source_platform).toLowerCase();
  const sourceUrl = canonicalUrl(body.source_url);
  const externalProductId = trimString(body.external_product_id);
  const platforms = normalizeMarketplaceList(body.marketplace_platforms || body.marketplace_platform);
  const store = loadDb();

  const statuses = {};
  for (const platform of platforms) {
    const found = store.products.find(item => item.marketplace_platform === platform
      && ((sourceUrl && canonicalUrl(item.source_url) === sourceUrl && item.source_platform === sourcePlatform)
        || (externalProductId && item.external_product_id === externalProductId)));
    statuses[platform] = {
      collected: Boolean(found),
      product_id: found?.id || null,
      access: 'allowed',
      collected_at: found?.updated_at || null,
    };
  }
  return sendJson(res, 200, { success: true, data: { statuses } });
}

/* ------------------------------------------------------------------ */
/* 路由：汇率上下文                                                     */
/* ------------------------------------------------------------------ */

/** 采集 Ozon/Amazon 时需要官方汇率，插件要求 rubToCnyRate > 0。 */
async function handlePricingContext(req, res) {
  const auth = requireAccessTokenOrLocal(req);
  if (!auth) {
    return sendJson(res, 401, { success: false, code: 'AUTH_EXPIRED', error: '登录已过期' });
  }
  const now = new Date();
  return sendJson(res, 200, {
    success: true,
    data: {
      rub_to_cny_rate: Number(process.env.RUB_CNY_RATE || 0.0882),
      base_currency: 'RUB',
      quote_currency: 'CNY',
      effective_date: now.toISOString().slice(0, 10),
      fetched_at: now.toISOString(),
      source: 'local-config',
      exchange_rates: {
        RUB: {
          base_currency: 'RUB',
          quote_currency: 'CNY',
          rate_value: Number(process.env.RUB_CNY_RATE || 0.0882),
          effective_date: now.toISOString().slice(0, 10),
        },
        USD: {
          base_currency: 'USD',
          quote_currency: 'CNY',
          rate_value: Number(process.env.USD_CNY_RATE || 7.1),
          effective_date: now.toISOString().slice(0, 10),
        },
      },
    },
    serverNowMs: Date.now(),
  });
}

function requireAccessTokenOrLocal(req) {
  const auth = verifyAccessToken(bearerToken(req));
  if (auth) return auth;
  const origin = String(req.headers.origin || '');
  if (!req.headers.authorization && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return { sub: LOCAL_USER_ID, local: true };
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* ERP：设置 / 加工箱 / 文案 / 定价 / 看板                              */
/* ------------------------------------------------------------------ */

const PRODUCT_STATUSES = ['collected', 'processing', 'ready', 'listed', 'archived'];

function getSettings() {
  const store = loadDb();
  const settings = store.settings || {};
  return {
    ai: { model: ai.DEFAULT_TEXT_MODEL, ...(settings.ai || {}) },
    pricing: normalizePricingSettings(settings.pricing || {}),
    watermark: { enabled: false, text: '', position: 'br', ...(settings.watermark || {}) },
    store: settings.store || {},
    updated_at: settings.updated_at || null,
  };
}

/** 对前端公开的设置（密钥只回显「是否已配置」）。 */
function publicSettings() {
  const settings = getSettings();
  const provider = ai.resolveTextProvider({ settings });
  return {
    ai: {
      model: settings.ai.model,
      base_url: provider.baseUrl,
      api_key_set: Boolean(provider.apiKey),
      key_source: provider.source,
    },
    pricing: settings.pricing,
    watermark: settings.watermark,
    store: settings.store,
  };
}

function deepMerge(base, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch === undefined ? base : patch;
  const target = (base && typeof base === 'object' && !Array.isArray(base)) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) { delete target[key]; continue; }
    target[key] = deepMerge(target[key], value);
  }
  return target;
}

async function handleGetSettings(req, res) {
  return sendJson(res, 200, { success: true, data: publicSettings() });
}

async function handlePutSettings(req, res) {
  const body = (await readJsonBody(req)) || {};
  const store = loadDb();
  const current = store.settings || {};
  const next = deepMerge(current, {
    ai: body.ai,
    pricing: body.pricing,
    watermark: body.watermark,
    store: body.store,
  });
  // 空字符串代表「清除手填密钥」
  if (next.ai && typeof next.ai.apiKey === 'string' && !next.ai.apiKey.trim()) delete next.ai.apiKey;
  next.updated_at = new Date().toISOString();
  store.settings = next;
  persistDb();
  return sendJson(res, 200, { success: true, data: publicSettings() });
}

/* ------------------------------------------------------------------ */
/* 店铺授权（WB）                                                       */
/* ------------------------------------------------------------------ */

const WB_CURRENCIES = ['CNY', 'RUB'];
const SHOP_REMARK_MAX = 200;

// WB 令牌 payload 的 s 字段：第 n 位为 1 表示拥有该类目权限（n 从 0 计）
const WB_SCOPES = [
  { bit: 1, key: 'content', label: '商品', ping: 'https://content-api.wildberries.ru/ping', required: true },
  { bit: 2, key: 'analytics', label: '分析', ping: 'https://seller-analytics-api.wildberries.ru/ping' },
  { bit: 3, key: 'prices', label: '价格与折扣', ping: 'https://discounts-prices-api.wildberries.ru/ping', required: true },
  { bit: 4, key: 'marketplace', label: '订单(FBS)', ping: 'https://marketplace-api.wildberries.ru/ping', required: true },
  { bit: 5, key: 'statistics', label: '统计', ping: 'https://statistics-api.wildberries.ru/ping' },
  { bit: 6, key: 'promotion', label: '推广', ping: 'https://advert-api.wildberries.ru/ping' },
  { bit: 7, key: 'feedbacks', label: '评价与问答', ping: 'https://feedbacks-api.wildberries.ru/ping' },
  { bit: 9, key: 'chat', label: '买家聊天', ping: 'https://buyer-chat-api.wildberries.ru/ping' },
  { bit: 10, key: 'supplies', label: '供货', ping: 'https://supplies-api.wildberries.ru/ping' },
  { bit: 11, key: 'returns', label: '退货', ping: 'https://returns-api.wildberries.ru/ping' },
  { bit: 12, key: 'documents', label: '文档', ping: 'https://documents-api.wildberries.ru/ping' },
  { bit: 13, key: 'finance', label: '财务', ping: 'https://finance-api.wildberries.ru/ping' },
];
const WB_READONLY_BIT = 30;
const WB_COMMON_PING = 'https://common-api.wildberries.ru/ping';

function httpError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

/** 只解析 payload，不验签；签名由 WB 在 ping 时校验。 */
function decodeWbToken(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw httpError(400, '令牌格式不正确：WB 令牌应为三段式 JWT');
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch (_) {
    throw httpError(400, '令牌格式不正确：无法解析令牌内容');
  }
  if (!payload || typeof payload !== 'object') throw httpError(400, '令牌格式不正确：无法解析令牌内容');

  const acc = Number(payload.acc);
  let type = 'unknown';
  if (payload.t === true || acc === 2) type = 'test';
  else if (acc === 3 && payload.for === 'self') type = 'personal';
  else if (acc === 4 || (typeof payload.for === 'string' && payload.for.startsWith('asid:'))) type = 'service';
  else if (acc === 1) type = 'base';

  const mask = Number(payload.s) || 0;
  const has = bit => Math.floor(mask / 2 ** bit) % 2 === 1;
  return {
    type,
    expMs: Number(payload.exp) ? Number(payload.exp) * 1000 : null,
    sellerId: typeof payload.sid === 'string' ? payload.sid : '',
    readOnly: has(WB_READONLY_BIT),
    scopes: WB_SCOPES.filter(scope => has(scope.bit)),
  };
}

const WB_TOKEN_TYPE_ERRORS = {
  test: '这是「测试令牌」，只能访问 WB 沙箱数据，请改绑「个人令牌」',
  base: '这是「基础令牌」，可用数据范围受限，请改绑「个人令牌」',
  service: '这是「服务令牌」，只能用于指定的云服务，请改绑「个人令牌」',
  unknown: '无法识别令牌类型，请在 WB 卖家后台创建「个人令牌」',
};

/** 本地可判定的问题直接拒绝保存；返回解析结果供后续联网校验。 */
function assertWbTokenUsable(token) {
  const info = decodeWbToken(token);
  if (info.type !== 'personal') throw httpError(400, WB_TOKEN_TYPE_ERRORS[info.type]);
  if (info.expMs && info.expMs <= Date.now()) throw httpError(400, '令牌已过期，请在 WB 卖家后台重新创建');
  return info;
}

async function pingWb(url, token) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(url, { headers: { Authorization: token }, signal: controller.signal });
    return { status: response.status };
  } catch (error) {
    return { status: 0, error: error?.name === 'AbortError' ? '连接 WB 超时' : (error?.message || '网络错误') };
  } finally {
    clearTimeout(timer);
  }
}

/** 返回 { status, status_detail, token_meta }；status ∈ valid / partial / invalid / unverified。 */
async function verifyWbToken(token) {
  let info;
  try {
    info = assertWbTokenUsable(token);
  } catch (error) {
    return { status: 'invalid', status_detail: error.message, token_meta: null };
  }

  const tokenMeta = {
    type: info.type,
    expires_at: info.expMs ? new Date(info.expMs).toISOString() : null,
    read_only: info.readOnly,
    scopes: info.scopes.map(scope => scope.key),
  };

  const probe = info.scopes.find(scope => scope.required) || info.scopes[0];
  const result = await pingWb(probe ? probe.ping : WB_COMMON_PING, token);
  if (result.status === 401) {
    return { status: 'invalid', status_detail: 'WB 拒绝了该令牌（401），可能已被删除或填写有误', token_meta: tokenMeta };
  }
  if (result.status !== 200) {
    const reason = result.status === 429 ? 'WB 校验接口限流，请 30 秒后重新校验'
      : result.status ? `WB 返回 ${result.status}` : result.error;
    return { status: 'unverified', status_detail: `暂未完成联网校验：${reason}`, token_meta: tokenMeta };
  }

  const missing = WB_SCOPES.filter(scope => scope.required && !info.scopes.includes(scope)).map(scope => scope.label);
  const problems = [];
  if (missing.length) problems.push(`缺少权限：${missing.join('、')}`);
  if (info.readOnly) problems.push('令牌为只读，无法上架或改价改库存');
  return problems.length
    ? { status: 'partial', status_detail: problems.join('；'), token_meta: tokenMeta }
    : { status: 'valid', status_detail: '', token_meta: tokenMeta };
}

const SHOP_LISTING_DEFAULTS = { brand: '', discount_percent: 50, stock: 5, warehouse_id: null, warehouse_name: '', vendor_prefix: 'GM' };
const VENDOR_PREFIX = /^[0-9A-Za-z_-]{0,12}$/;

/** 店铺级上架默认值：品牌、折扣、每个规格的库存、FBS 仓库、货号前缀。 */
function shopListing(shop) {
  const raw = plainObject(shop && shop.listing);
  const base = SHOP_LISTING_DEFAULTS;
  const int = (value, fallback, min, max) => {
    const number = Number(value);
    return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
  };
  const prefix = trimString(raw.vendor_prefix ?? base.vendor_prefix);
  return {
    brand: trimString(raw.brand).slice(0, 100),
    discount_percent: int(raw.discount_percent, base.discount_percent, 0, 95),
    stock: int(raw.stock, base.stock, 0, 100_000),
    warehouse_id: Number.isInteger(Number(raw.warehouse_id)) && Number(raw.warehouse_id) > 0 ? Number(raw.warehouse_id) : null,
    warehouse_name: trimString(raw.warehouse_name).slice(0, 200),
    vendor_prefix: VENDOR_PREFIX.test(prefix) ? prefix : base.vendor_prefix,
  };
}

function publicShop(shop) {
  const { token, ...rest } = shop;
  return { ...rest, listing: shopListing(shop), token_tail: token ? token.slice(-4) : '' };
}

function readShopFields(body, { requireToken }) {
  const name = trimString(body.name);
  const currency = trimString(body.currency).toUpperCase();
  const token = trimString(body.token);
  const remark = typeof body.remark === 'string' ? body.remark.trim() : '';
  if (!name) throw httpError(400, '请输入店铺名称');
  if (name.length > 60) throw httpError(400, '店铺名称不能超过 60 个字');
  if (!WB_CURRENCIES.includes(currency)) throw httpError(400, '请选择 WB 店铺的货币类型');
  if (requireToken && !token) throw httpError(400, '请输入访问令牌');
  if (remark.length > SHOP_REMARK_MAX) throw httpError(400, `备注不能超过 ${SHOP_REMARK_MAX} 字`);
  return {
    name,
    currency,
    token,
    remark,
    watermark_id: trimString(body.watermark_id) || null,
  };
}

function findShop(id) {
  const shop = loadDb().shops.find(item => item.id === id);
  if (!shop) throw httpError(404, '店铺不存在或已删除');
  return shop;
}

async function applyVerification(shop) {
  const result = await verifyWbToken(shop.token);
  shop.status = result.status;
  shop.status_detail = result.status_detail;
  shop.token_meta = result.token_meta;
  shop.verified_at = new Date().toISOString();
}

async function handleListShops(req, res) {
  const shops = loadDb().shops.slice().sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return sendJson(res, 200, { success: true, data: { items: shops.map(publicShop) } });
}

async function handleCreateShop(req, res) {
  const body = (await readJsonBody(req)) || {};
  const fields = readShopFields(body, { requireToken: true });
  assertWbTokenUsable(fields.token);

  const store = loadDb();
  if (store.shops.some(item => item.token === fields.token)) throw httpError(409, '该令牌已绑定过店铺');
  const now = new Date().toISOString();
  const shop = { id: newId(), platform: 'wb', ...fields, created_at: now, updated_at: now };
  await applyVerification(shop);
  store.shops.push(shop);
  persistDb();
  return sendJson(res, 200, { success: true, data: publicShop(shop) });
}

async function handleUpdateShop(req, res, id) {
  const body = (await readJsonBody(req)) || {};
  const shop = findShop(id);
  const fields = readShopFields(body, { requireToken: false });
  const tokenChanged = Boolean(fields.token) && fields.token !== shop.token;
  if (tokenChanged) {
    assertWbTokenUsable(fields.token);
    if (loadDb().shops.some(item => item.id !== id && item.token === fields.token)) throw httpError(409, '该令牌已绑定过其他店铺');
  }

  shop.name = fields.name;
  shop.currency = fields.currency;
  shop.remark = fields.remark;
  shop.watermark_id = fields.watermark_id;
  if (tokenChanged) {
    shop.token = fields.token;
    await applyVerification(shop);
  }
  shop.updated_at = new Date().toISOString();
  persistDb();
  return sendJson(res, 200, { success: true, data: publicShop(shop) });
}

async function handleDeleteShop(req, res, id) {
  const store = loadDb();
  const index = store.shops.findIndex(item => item.id === id);
  if (index < 0) throw httpError(404, '店铺不存在或已删除');
  store.shops.splice(index, 1);
  store.online = store.online.filter(item => item.shop_id !== id);
  persistDb();
  return sendJson(res, 200, { success: true, data: { id } });
}

async function handleVerifyShop(req, res, id) {
  const shop = findShop(id);
  await applyVerification(shop);
  persistDb();
  return sendJson(res, 200, { success: true, data: publicShop(shop) });
}

async function handleShopWarehouses(req, res, id) {
  const shop = findShop(id);
  const items = await wbCall(() => wb.warehouses(shop.token));
  return sendJson(res, 200, { success: true, data: { items } });
}

async function handleUpdateShopListing(req, res, id) {
  const shop = findShop(id);
  const body = plainObject(await readJsonBody(req));
  const prefix = trimString(body.vendor_prefix);
  if (!VENDOR_PREFIX.test(prefix)) throw httpError(400, '货号前缀只能用字母、数字、- 和 _，最多 12 个字符');
  const discount = Number(body.discount_percent);
  if (!Number.isInteger(discount) || discount < 0 || discount > 95) throw httpError(400, '默认折扣要是 0 到 95 之间的整数');
  const stock = Number(body.stock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 100_000) throw httpError(400, '默认库存要是 0 到 100000 之间的整数');
  const warehouseId = body.warehouse_id === null || body.warehouse_id === '' ? null : Number(body.warehouse_id);
  if (warehouseId !== null && !(Number.isInteger(warehouseId) && warehouseId > 0)) throw httpError(400, '仓库编号不正确');
  shop.listing = shopListing({
    listing: {
      brand: body.brand, discount_percent: discount, stock, vendor_prefix: prefix,
      warehouse_id: warehouseId, warehouse_name: warehouseId ? body.warehouse_name : '',
    },
  });
  shop.updated_at = new Date().toISOString();
  persistDb();
  return sendJson(res, 200, { success: true, data: publicShop(shop) });
}

/* ------------------------------------------------------------------ */
/* 采集（1688 插件）                                                    */
/* ------------------------------------------------------------------ */

const COLLECT_DIR = path.join(DATA_DIR, 'collect');
const LOCAL_COLLECT_ROOT = path.join(os.homedir(), 'Downloads', 'FBS挖矿');
const COLLECT_PLATFORMS = ['1688'];
const COLLECT_STAGES = ['collected', 'processing'];
const COLLECT_OFFER_ID = /^[0-9A-Za-z_-]{1,40}$/;
const COLLECT_IMAGE_SOURCES = ['main', 'sku', 'detail'];
const COLLECT_GALLERY_SIZE = COLLECT_MAIN_GALLERY_SIZE;
const WB_CARD_IMAGE_MAX = 30;
const COLLECT_FILE_MAX = 35 * 1024 * 1024;
const COLLECT_TITLE_MAX = 300;
const COLLECT_ATTR_MAX = 100;
const COLLECT_IMAGE_MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** 只放行扩展后台、本机页面和无 Origin 的请求，避免任意网页往本机写采集数据。 */
function assertLocalWriter(req) {
  const origin = String(req.headers.origin || '');
  if (!origin || origin === 'null' || origin.startsWith('chrome-extension://')) return;
  let parsed = null;
  try { parsed = new URL(origin); } catch (_) { return; }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (/^https?:$/.test(parsed.protocol) && !loopback) {
    throw httpError(403, '只允许本机的 dsh-wb-at 插件写入采集数据');
  }
}

function readRawBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(httpError(413, `图片超过 ${Math.round(limitBytes / 1024 / 1024)}MB`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function imageKindOf(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 8 && buffer.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return '';
}

function numberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function plainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function normalizeCollectSku(raw, index) {
  const sku = plainObject(raw);
  return {
    source_sku_id: sku.source_sku_id == null ? '' : String(sku.source_sku_id),
    name: trimString(sku.name) || `规格 ${index + 1}`,
    offer_code: trimString(sku.offer_code),
    price: numberOrNull(sku.price),
    stock: numberOrNull(sku.stock),
    in_stock: typeof sku.in_stock === 'boolean' ? sku.in_stock : null,
    length_mm: numberOrNull(sku.length_mm),
    width_mm: numberOrNull(sku.width_mm),
    height_mm: numberOrNull(sku.height_mm),
    weight_g: numberOrNull(sku.weight_g),
    variant_props: plainObject(sku.variant_props),
  };
}

/** 属性统一成「名称 → 文本」，嵌套值展开成文字，便于在页面上逐条编辑。 */
function normalizeAttributes(raw) {
  const text = value => {
    if (value == null) return '';
    if (Array.isArray(value)) return value.map(text).filter(Boolean).join('、');
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value).trim();
  };
  const result = {};
  for (const [key, value] of Object.entries(plainObject(raw)).slice(0, COLLECT_ATTR_MAX)) {
    const name = String(key).trim().slice(0, 60);
    if (name) result[name] = text(value).slice(0, 500);
  }
  return result;
}

/** 旧版记录（主图 / 详情图 / 规格图分组、物流）收敛为单一图集：只保留已有文件的主图。 */
function migrateCollect(item) {
  if (!Array.isArray(item.images)) {
    item.images = (Array.isArray(item.main_images) ? item.main_images : [])
      .filter(image => image && image.file)
      .map(image => ({ name: image.name, url: image.url, from: 'main', file: image.file, size: image.size, sha1: '' }));
  }
  item.skus = (Array.isArray(item.skus) ? item.skus : []).map(normalizeCollectSku);
  item.attributes = normalizeAttributes(item.attributes);
  delete item.main_images;
  delete item.description_images;
  delete item.shipping;
  return item;
}

function collectImages(item) {
  return item.images;
}

function collectDir(item) {
  return path.join(COLLECT_DIR, item.source_platform, item.source_product_id);
}

function collectImageDir(item) {
  return path.join(collectDir(item), 'images');
}

function findCollect(id) {
  return loadDb().collects.find(item => item.id === id) || null;
}

function requireCollect(id) {
  const item = findCollect(id);
  if (!item) throw httpError(404, '采集记录不存在或已被删除');
  return item;
}

/** 同一来源同一商品号只保留一条；重复采集覆盖内容（含手工修改）并清空图集，只保留加工状态。 */
function upsertCollect(payload, origin) {
  const body = plainObject(payload);
  const platform = trimString(body.source_platform).toLowerCase();
  if (!COLLECT_PLATFORMS.includes(platform)) throw httpError(400, `暂不支持的来源平台：${platform || '空'}`);
  const offerId = trimString(String(body.source_product_id ?? ''));
  if (!COLLECT_OFFER_ID.test(offerId)) throw httpError(400, '商品号缺失或格式不正确');

  const store = loadDb();
  const now = new Date().toISOString();
  let item = store.collects.find(entry => entry.source_platform === platform && entry.source_product_id === offerId);
  if (!item) {
    item = { id: newId(), source_platform: platform, source_product_id: offerId, stage: 'collected', created_at: now };
    store.collects.push(item);
  }

  item.source_url = trimString(body.source_url) || `https://detail.1688.com/offer/${offerId}.html`;
  item.source_title = (trimString(body.source_title) || '（未命名商品）').slice(0, COLLECT_TITLE_MAX);
  item.marketplace_platform = trimString(body.marketplace_platform);
  item.price_display = body.price_display == null ? null : String(body.price_display);
  item.images = [];
  item.skus = (Array.isArray(body.skus) ? body.skus : []).map(normalizeCollectSku);
  item.attributes = normalizeAttributes(body.attributes);
  item.origin = origin;
  item.collected_at = trimString(body.collected_at) || now;
  item.updated_at = now;
  item.edited_at = null;
  return item;
}

/** 往图集末尾追加一张图。主图和规格图满 30 张就不再收这两类；详情图另计。内容 SHA-1 相同则跳过。 */
async function addGalleryImage(item, buffer, url, from) {
  const source = COLLECT_IMAGE_SOURCES.includes(from) ? from : 'main';
  if (galleryQuotaFull(item.images, source)) return { added: false, duplicate: false, full: true };
  const kind = imageKindOf(buffer);
  if (!kind) throw httpError(400, '上传的内容不是 JPG / PNG / WebP 图片');
  const sha1 = crypto.createHash('sha1').update(buffer).digest('hex');
  if (item.images.some(image => image.sha1 === sha1)) return { added: false, duplicate: true, full: false };

  const used = item.images.map(image => Number(String(image.name).replace(/^img-/, '')) || 0);
  const name = `img-${String(Math.max(0, ...used) + 1).padStart(2, '0')}`;
  const file = `${name}.${kind}`;
  const dir = collectImageDir(item);
  ensureDir(dir);
  await fsp.writeFile(path.join(dir, file), buffer);
  item.images.push({
    name, url: trimString(url), from: source,
    file, size: buffer.length, sha1,
  });
  return { added: true, duplicate: false, full: galleryQuotaFull(item.images, source) };
}

/** 删掉不再被记录引用的旧图片文件（重复采集后图片变少时）。 */
async function pruneCollectFiles(item) {
  const keep = new Set(collectImages(item).map(image => image.file).filter(Boolean));
  let names = [];
  try { names = await fsp.readdir(collectImageDir(item)); } catch (_) { return; }
  await Promise.all(names.filter(name => !keep.has(name)).map(name => fsp.rm(path.join(collectImageDir(item), name), { force: true })));
}

function collectImageSrc(item, image) {
  if (!image.file) return null;
  return `/files/collect/${item.source_platform}/${item.source_product_id}/images/${image.file}?v=${image.size}`;
}

function publicCollectImage(item, image) {
  return { name: image.name, url: image.url, from: image.from, src: collectImageSrc(item, image) };
}

function range(values) {
  const list = values.filter(value => Number.isFinite(value));
  if (!list.length) return null;
  return { min: Math.min(...list), max: Math.max(...list) };
}

function collectSummary(item) {
  let price = range(item.skus.map(sku => sku.price));
  if (!price) {
    const parsed = String(item.price_display || '').match(/\d+(?:\.\d+)?/g);
    if (parsed) price = range(parsed.map(Number));
  }
  const sizes = [...new Set(item.skus
    .filter(sku => [sku.length_mm, sku.width_mm, sku.height_mm].every(Number.isFinite))
    .map(sku => `${sku.length_mm}×${sku.width_mm}×${sku.height_mm}`))];
  const cover = item.images.find(image => image.file);
  return {
    price,
    weight: range(item.skus.map(sku => sku.weight_g)),
    sizes,
    sku_count: item.skus.length,
    image_count: item.images.length,
    image_target: COLLECT_GALLERY_SIZE,
    cover: cover ? collectImageSrc(item, cover) : null,
  };
}

function publicCollect(item, { detail = false } = {}) {
  const base = {
    id: item.id,
    source_platform: item.source_platform,
    source_product_id: item.source_product_id,
    source_url: item.source_url,
    source_title: item.source_title,
    price_display: item.price_display,
    stage: item.stage,
    origin: item.origin,
    collected_at: item.collected_at,
    updated_at: item.updated_at,
    edited_at: item.edited_at || null,
    summary: collectSummary(item),
  };
  if (!detail) return base;
  return {
    ...base,
    marketplace_platform: item.marketplace_platform,
    images: item.images.map(image => publicCollectImage(item, image)),
    skus: item.skus,
    attributes: item.attributes,
  };
}

async function handleCreateCollect(req, res) {
  assertLocalWriter(req);
  const body = await readJsonBody(req);
  if (!body || body.__raw !== undefined) throw httpError(400, '请求体不是合法 JSON');
  const item = upsertCollect(body, 'plugin');
  persistDb();
  await pruneCollectFiles(item);
  log(`采集入库 [${item.source_platform}] ${item.source_product_id} ${item.source_title.slice(0, 40)}（${item.skus.length} 个规格）`);
  return sendJson(res, 200, { success: true, data: { id: item.id, image_target: COLLECT_GALLERY_SIZE } });
}

/** 插件逐张上传：?url=原图地址&from=main|sku|detail，请求体是图片原始数据。 */
async function handleAddCollectImage(req, res, id, url) {
  assertLocalWriter(req);
  const item = requireCollect(id);
  const buffer = await readRawBody(req, COLLECT_FILE_MAX);
  const result = await addGalleryImage(item, buffer, url.searchParams.get('url'), url.searchParams.get('from'));
  if (result.added) {
    item.updated_at = new Date().toISOString();
    persistDb();
  }
  const image = result.added ? publicCollectImage(item, item.images[item.images.length - 1]) : null;
  return sendJson(res, 200, { success: true, data: { ...result, count: item.images.length, ...(image ? { image } : {}) } });
}

function editNumber(value, label) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw httpError(400, `${label}必须是不小于 0 的数字`);
  return number;
}

/** 页面编辑：标题、规格（可删除，不可新增）、属性（有序键值对）、图片顺序（可删除）。 */
async function handleUpdateCollect(req, res, id) {
  const item = requireCollect(id);
  const body = plainObject(await readJsonBody(req));

  if (body.source_title !== undefined) {
    const title = trimString(body.source_title);
    if (!title) throw httpError(400, '标题不能为空');
    if (title.length > COLLECT_TITLE_MAX) throw httpError(400, `标题不能超过 ${COLLECT_TITLE_MAX} 个字`);
    item.source_title = title;
  }

  if (body.skus !== undefined) {
    if (!Array.isArray(body.skus)) throw httpError(400, '规格数据格式不正确');
    const existing = new Map(item.skus.map(sku => [sku.source_sku_id, sku]));
    item.skus = body.skus.map((raw, index) => {
      const sku = plainObject(raw);
      const label = `第 ${index + 1} 个规格的`;
      const base = existing.get(sku.source_sku_id == null ? '' : String(sku.source_sku_id)) || {};
      return normalizeCollectSku({
        ...base,
        name: trimString(sku.name).slice(0, 120) || base.name,
        offer_code: trimString(sku.offer_code).slice(0, 60),
        price: editNumber(sku.price, label + '价格'),
        stock: editNumber(sku.stock, label + '库存'),
        length_mm: editNumber(sku.length_mm, label + '长'),
        width_mm: editNumber(sku.width_mm, label + '宽'),
        height_mm: editNumber(sku.height_mm, label + '高'),
        weight_g: editNumber(sku.weight_g, label + '重量'),
      }, index);
    });
    syncProcessDimsFromCollect(item);
  }

  if (body.attributes !== undefined) {
    if (!Array.isArray(body.attributes)) throw httpError(400, '属性数据格式不正确');
    const pairs = body.attributes
      .map(pair => (Array.isArray(pair) ? [trimString(String(pair[0] ?? '')), trimString(String(pair[1] ?? ''))] : null))
      .filter(pair => pair && pair[0]);
    const seen = new Set();
    for (const [key] of pairs) {
      if (seen.has(key)) throw httpError(400, `属性「${key}」重复了`);
      seen.add(key);
    }
    item.attributes = normalizeAttributes(Object.fromEntries(pairs));
  }

  if (body.image_order !== undefined) {
    if (!Array.isArray(body.image_order)) throw httpError(400, '图片顺序格式不正确');
    const byName = new Map(item.images.map(image => [image.name, image]));
    item.images = [...new Set(body.image_order.map(String))].map(name => byName.get(name)).filter(Boolean);
  }

  const now = new Date().toISOString();
  item.edited_at = now;
  item.updated_at = now;
  persistDb();
  await pruneCollectFiles(item);
  return sendJson(res, 200, { success: true, data: publicCollect(item, { detail: true }) });
}

async function handleListCollects(req, res, url) {
  const keyword = trimString(url.searchParams.get('q')).toLowerCase();
  const stage = trimString(url.searchParams.get('stage')).toLowerCase();
  const all = loadDb().collects;
  let items = all;
  if (COLLECT_STAGES.includes(stage)) items = items.filter(item => item.stage === stage);
  if (keyword) {
    items = items.filter(item => item.source_title.toLowerCase().includes(keyword)
      || item.source_product_id.toLowerCase().includes(keyword)
      || item.skus.some(sku => sku.offer_code.toLowerCase().includes(keyword)));
  }
  items = [...items].sort((a, b) => String(b.collected_at).localeCompare(String(a.collected_at)));
  return sendJson(res, 200, {
    success: true,
    data: {
      items: items.map(item => publicCollect(item)),
      counts: {
        all: all.length,
        collected: all.filter(item => item.stage === 'collected').length,
        processing: all.filter(item => item.stage === 'processing').length,
      },
    },
  });
}

async function handleGetCollect(req, res, id) {
  return sendJson(res, 200, { success: true, data: publicCollect(requireCollect(id), { detail: true }) });
}

async function handleDeleteCollect(req, res, id) {
  const store = loadDb();
  const item = requireCollect(id);
  for (const proc of store.processes) {
    if (proc.collect_id === id && !String(proc.source_product_id || '').trim()) {
      proc.source_product_id = item.source_product_id;
    }
  }
  store.collects = store.collects.filter(entry => entry.id !== id);
  persistDb();
  await fsp.rm(collectDir(item), { recursive: true, force: true });
  log(`删除采集 [${item.source_platform}] ${item.source_product_id}，加工和利润保留`);
  return sendJson(res, 200, { success: true, data: { id } });
}

async function handleCollectStage(req, res, id) {
  const item = requireCollect(id);
  const body = plainObject(await readJsonBody(req));
  const stage = trimString(body.stage).toLowerCase();
  if (!COLLECT_STAGES.includes(stage)) throw httpError(400, '状态只能是 collected 或 processing');
  item.stage = stage;
  item.updated_at = new Date().toISOString();
  const proc = stage === 'processing' ? ensureProcess(item) : null;
  persistDb();
  return sendJson(res, 200, { success: true, data: { ...publicCollect(item), process_id: proc ? proc.id : null } });
}

/** 把工作台未启动时插件存到 Downloads\FBS挖矿\1688\<商品号> 的记录导入进来。 */
async function handleImportLocalCollects(req, res) {
  const platformRoot = path.join(LOCAL_COLLECT_ROOT, '1688');
  let folders = [];
  try {
    folders = (await fsp.readdir(platformRoot, { withFileTypes: true })).filter(entry => entry.isDirectory());
  } catch (_) {
    return sendJson(res, 200, { success: true, data: { root: platformRoot, imported: 0, skipped: [], missing_root: true } });
  }

  let imported = 0;
  const skipped = [];
  for (const folder of folders) {
    const folderPath = path.join(platformRoot, folder.name);
    let record;
    try {
      record = JSON.parse(await fsp.readFile(path.join(folderPath, 'product.json'), 'utf8'));
    } catch (error) {
      skipped.push({ folder: folder.name, reason: error.code === 'ENOENT' ? '缺少 product.json' : '无法解析 product.json' });
      continue;
    }

    const offerId = trimString(String(record.source_product_id ?? '')) || folder.name;
    const existing = loadDb().collects.find(item => item.source_platform === '1688' && item.source_product_id === offerId);
    if (existing && String(existing.collected_at) >= String(record.collected_at || '')) {
      skipped.push({ folder: folder.name, reason: '采集页里已有同一商品更新的记录' });
      continue;
    }

    let item;
    try {
      item = upsertCollect({ ...record, source_platform: '1688', source_product_id: offerId }, 'local-import');
    } catch (error) {
      skipped.push({ folder: folder.name, reason: error.message });
      continue;
    }

    // 本地记录里图片是 {url, file: "FBS挖矿/1688/<id>/images/xxx.jpg", from}；旧版本还分了详情图和规格图
    const list = value => (Array.isArray(value) ? value : []);
    const skus = list(record.skus);
    const candidates = [
      ...list(record.main_images).map(image => [image, image.from || 'main']),
      ...skus.flatMap(sku => [...list(sku && sku.images), ...list(sku && sku.interior_images)]).map(image => [image, 'sku']),
      ...list(record.description_images).map(image => [image, 'detail']),
    ];
    for (const [image, from] of candidates) {
      if (galleryQuotaFull(item.images, from)) continue;
      const file = trimString(image && image.file);
      if (!file) continue;
      try {
        const buffer = await fsp.readFile(path.join(folderPath, 'images', path.basename(file)));
        await addGalleryImage(item, buffer, image.url, from);
      } catch (_) { /* 本地文件缺失或不是图片，跳过 */ }
    }
    await pruneCollectFiles(item);
    imported += 1;
  }

  persistDb();
  if (imported) log(`从本地文件夹导入采集 ${imported} 条`);
  return sendJson(res, 200, { success: true, data: { root: platformRoot, imported, skipped, missing_root: false } });
}

async function serveCollectFile(req, res, relative) {
  let decoded = '';
  try { decoded = decodeURIComponent(relative); } catch (_) { return sendText(res, 400, 'Bad Request'); }
  const resolved = path.resolve(COLLECT_DIR, decoded);
  if (!resolved.startsWith(path.resolve(COLLECT_DIR) + path.sep)) return sendText(res, 403, 'Forbidden');
  const ext = path.extname(resolved).slice(1).toLowerCase();
  if (!COLLECT_IMAGE_MIME[ext]) return sendText(res, 404, 'Not Found');
  return serveImageCached(req, res, resolved, COLLECT_IMAGE_MIME[ext]);
}

/* ------------------------------------------------------------------ */
/* 加工：文案 / 定价 / 套图（与采集记录分开存，重新采集不会覆盖加工内容）  */
/* ------------------------------------------------------------------ */

const PROCESS_DIR = path.join(DATA_DIR, 'process');
const PROCESS_STATUSES = ['draft', 'ready'];
const PROCESS_TITLE_MAX = 60;
const PROCESS_DESC_MAX = 5000;
const PROCESS_SLOT_MAX = 12;
const PROCESS_SLOT_KINDS = ['main', 'feature', 'scene', 'size', 'detail', 'custom'];
const PROCESS_CATEGORIES = ['general', 'home'];

function normalizeProcessCategory(value) {
  return PROCESS_CATEGORIES.includes(String(value || '')) ? String(value) : 'general';
}
const DEFAULT_IMAGE_SLOTS = [
  ['main', '主图'], ['feature', '卖点图 1'], ['feature', '卖点图 2'],
  ['scene', '场景图'], ['detail', '细节图'], ['size', '尺寸图'],
];

function uniqueRefNames(raw, max) {
  const seen = new Set();
  const names = [];
  for (const value of Array.isArray(raw) ? raw : []) {
    const name = trimString(String(value ?? '')).slice(0, 200);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
    if (names.length >= max) break;
  }
  return names;
}

/** 主图 1 张实拍，其他图位最多 2 张。旧的 slot.ref_name 读成 [ref_name]。 */
function readSlotRefNames(input, previous, kind) {
  const max = kind === 'main' ? 1 : 2;
  let raw;
  if (input && input.ref_names !== undefined) raw = input.ref_names;
  else if (input && input.ref_name) raw = [input.ref_name];
  else if (previous && previous.ref_names !== undefined) raw = previous.ref_names;
  else if (previous && previous.ref_name) raw = [previous.ref_name];
  else raw = [];
  return uniqueRefNames(raw, max);
}
const TEMPLATE_DIR = path.join(DATA_DIR, 'templates');
const TEMPLATE_REF_SLOTS = 3;
const TEMPLATE_PROMPT_MAX = 2000;
const TEMPLATE_DEFS = [
  { id: 'tech', label: '科技', tone: '气质偏科技：冷色、精密、干净的几何色块，像专业仪器。' },
  { id: 'nature', label: '自然', tone: '气质偏自然：柔和自然光、浅木色或绿植点缀，安静耐看。' },
  { id: 'fashion', label: '时尚', tone: '气质偏时尚：留白、精致、杂志封面式的高级配色。' },
  { id: 'lively', label: '活泼', tone: '气质偏活泼：撞色设计，视觉冲击强，时尚但不杂乱。' },
  { id: 'practical', label: '实用', tone: '气质偏实用：信息清楚、对比明确，一眼能看懂这件货做什么。' },
  { id: 'custom', label: '自定义', tone: '' },
];

function templateDir(id) {
  return path.join(TEMPLATE_DIR, id);
}

function normalizeTemplateId(id) {
  const value = trimString(String(id || ''));
  return TEMPLATE_DEFS.some(item => item.id === value) ? value : TEMPLATE_DEFS[0].id;
}

function processRefSlot(proc, settings) {
  let refSlot = Number(proc.images && proc.images.ref_slot);
  if (!Number.isInteger(refSlot) || refSlot < 1 || refSlot > TEMPLATE_REF_SLOTS) refSlot = 1;
  const styleId = normalizeTemplateId(proc.images.style);
  const style = (settings.styles || []).find(item => item.id === styleId);
  const images = style ? style.images || [] : [];
  if (!images.some(item => item.slot === refSlot && item.file)) {
    const first = images.find(item => item.file);
    if (first) refSlot = first.slot;
  }
  return refSlot;
}

function isTemplateFileName(name) {
  const value = String(name || '');
  const base = path.basename(value);
  if (!base || base !== value || base === '.' || base === '..' || base.includes('..')) return false;
  return Boolean(COLLECT_IMAGE_MIME[path.extname(base).slice(1).toLowerCase()]);
}

function listTemplateFiles(id) {
  let names = [];
  try { names = fs.readdirSync(templateDir(id)); } catch (_) { names = []; }
  return names.filter(isTemplateFileName).sort((a, b) => a.localeCompare(b, 'zh', { numeric: true }));
}

function slotFromTemplateName(name) {
  const stem = path.basename(name, path.extname(name));
  const lead = stem.match(/^(?:s)?0?([1-3])(?:[-_.]|$)/i);
  return lead ? Number(lead[1]) : 0;
}

/** 每个模板最多 3 张参考主图。文件名 1～3 开头进对应槽，含「主图」进第 1 槽，其余按文件名顺序补空槽。 */
function templateImages(id) {
  const slots = Array.from({ length: TEMPLATE_REF_SLOTS }, (_, index) => ({
    slot: index + 1,
    kind: 'main',
    label: `参考主图 ${index + 1}`,
    file: '',
    src: '',
  }));
  const place = (slot, file) => {
    slot.file = file;
    slot.src = `/files/templates/${encodeURIComponent(id)}/${encodeURIComponent(file)}`;
  };
  const loose = [];
  const taken = new Set();
  for (const file of listTemplateFiles(id)) {
    let slotNum = slotFromTemplateName(file);
    if (!slotNum && /主图/.test(path.basename(file, path.extname(file)))) slotNum = 1;
    if (slotNum >= 1 && slotNum <= TEMPLATE_REF_SLOTS && !taken.has(slotNum)) {
      place(slots[slotNum - 1], file);
      taken.add(slotNum);
    } else loose.push(file);
  }
  loose.forEach(file => {
    const slot = slots.find(item => !item.file);
    if (slot) place(slot, file);
  });
  return slots;
}

function storedTemplates(rawList) {
  const map = new Map();
  for (const item of Array.isArray(rawList) ? rawList : []) {
    const style = plainObject(item);
    const id = trimString(String(style.id || ''));
    if (TEMPLATE_DEFS.some(def => def.id === id)) map.set(id, style);
  }
  return map;
}

/** 固定六个模板。名称和提示词可改；每个模板最多 3 张参考主图，从 data/templates 读。 */
function publicTemplates(rawList) {
  const saved = storedTemplates(rawList);
  return TEMPLATE_DEFS.map(def => {
    const raw = saved.get(def.id);
    const label = raw ? trimString(String(raw.label || '')).slice(0, 30) : '';
    const prompt = migrateStylePrompt(
      raw && raw.prompt !== undefined ? String(raw.prompt).slice(0, TEMPLATE_PROMPT_MAX) : templatePrompt(def),
      def,
    );
    return {
      id: def.id,
      label: label || def.label,
      prompt,
      folder: templateDir(def.id),
      images: templateImages(def.id),
    };
  });
}

function persistableTemplates(rawList) {
  return publicTemplates(rawList).map(({ id, label, prompt }) => ({ id, label, prompt }));
}

function defaultProcessSettings() {
  return {
    pricing: normalizeProcessPricing({}),
    llm: { provider: '', model: '' },
    image: { provider: '', model: '', channel: '', quality: '' },
    styles: publicTemplates([]),
    brand_words: [],
    keywords: normalizeKeywordSettings({}),
  };
}

function getProcessSettings() {
  const raw = plainObject((loadDb().settings || {}).process);
  const base = defaultProcessSettings();
  const text = (value, max = 120) => trimString(typeof value === 'string' ? value : '').slice(0, max);
  const llm = plainObject(raw.llm);
  const image = plainObject(raw.image);
  const styles = publicTemplates(raw.styles);
  if (stylePromptsChanged(raw.styles, styles)) {
    const store = loadDb();
    const current = plainObject((store.settings || {}).process);
    store.settings = {
      ...(store.settings || {}),
      process: { ...current, styles: styles.map(({ id, label, prompt }) => ({ id, label, prompt })) },
    };
    persistDb();
  }
  const words = (Array.isArray(raw.brand_words) ? raw.brand_words : [])
    .map(word => text(word, 60)).filter(Boolean);
  return {
    pricing: normalizeProcessPricing(raw.pricing),
    llm: { provider: text(llm.provider), model: text(llm.model, 200) },
    image: { provider: text(image.provider), model: text(image.model, 200), channel: text(image.channel, 100), quality: text(image.quality, 32) },
    styles,
    brand_words: [...new Set(words)].slice(0, 500),
    keywords: normalizeKeywordSettings(raw.keywords),
  };
}

function processNumber(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function processNumberStrict(value, label) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw httpError(400, `${label}必须是不小于 0 的数字`);
  return number;
}

function processDir(proc) {
  return path.join(PROCESS_DIR, proc.id);
}

function findProcess(id) {
  return loadDb().processes.find(item => item.id === id) || null;
}

function requireProcess(id) {
  const proc = findProcess(id);
  if (!proc) throw httpError(404, '加工记录不存在或已被删除');
  return proc;
}

function syncProcessDimsFromCollect(collect) {
  const linked = loadDb().processes.filter(proc => proc.collect_id === collect.id);
  const now = new Date().toISOString();
  for (const proc of linked) {
    proc.pricing.skus = applyCollectDimsToProcessSkus(collect.skus, proc.pricing.skus);
    proc.updated_at = now;
  }
}

function syncCollectDimsFromProcess(proc) {
  const collect = findCollect(proc.collect_id);
  if (!collect) return;
  collect.skus = applyProcessDimsToCollectSkus(proc.pricing.skus, collect.skus);
  const now = new Date().toISOString();
  collect.edited_at = now;
  collect.updated_at = now;
}

function processSkuFromCollect(sku, settings) {
  return {
    source_sku_id: sku.source_sku_id,
    name: sku.name,
    cost: Number.isFinite(sku.price) ? sku.price : null,
    length_cm: mmToCm(sku.length_mm),
    width_cm: mmToCm(sku.width_mm),
    height_cm: mmToCm(sku.height_mm),
    weight_kg: gToKg(sku.weight_g),
    commission_percent: settings.pricing.commission_percent,
    price: null,
  };
}

/** 新草稿：规格取自采集，定价先按目标毛利率反推（头程算不出来时留空）。 */
function createProcess(collect) {
  const settings = getProcessSettings();
  const now = new Date().toISOString();
  let skus = collect.skus.map(sku => processSkuFromCollect(sku, settings));
  if (!skus.length) {
    const summary = collectSummary(collect);
    skus = [{
      source_sku_id: '', name: '默认', cost: summary.price ? summary.price.min : null,
      length_cm: null, width_cm: null, height_cm: null, weight_kg: null,
      commission_percent: settings.pricing.commission_percent, price: null,
    }];
  }
  const pricing = { mode: 'domestic', cel_channel: 'economy', haul_channel: settings.pricing.haul_channels[0].id, haul_tier: 0, haul_override: null, skus };
  quotePricing(pricing, settings.pricing).forEach((quote, index) => {
    if (quote.suggested_price !== null) skus[index].price = quote.suggested_price;
  });
  const proc = {
    id: newId(),
    collect_id: collect.id,
    status: 'draft',
    copy: { title_ru: '', title_zh: '', description_ru: '' },
    pricing,
    images: {
      style: settings.styles[0] ? settings.styles[0].id : '',
      category: 'general',
      ref_slot: 1,
      slots: DEFAULT_IMAGE_SLOTS.map(([kind, label], index) => ({
        key: `s${index + 1}`, kind, label, text_ru: '', prompt: '', ref_names: [], file: '', size: 0, generated_at: null,
      })),
    },
    created_at: now,
    updated_at: now,
    ready_at: null,
  };
  loadDb().processes.push(proc);
  return proc;
}

function ensureProcess(collect) {
  return loadDb().processes.find(item => item.collect_id === collect.id) || createProcess(collect);
}

function brandWordsFor(collect, settings) {
  const words = new Set(settings.brand_words.map(word => word.toLowerCase()));
  for (const [key, value] of Object.entries(collect.attributes || {})) {
    if (/品牌|brand|бренд/i.test(key)) {
      String(value).split(/[、,，/|;；]/).map(part => part.trim()).filter(part => part.length >= 2 && !/^(无|其他|other|нет)$/i.test(part))
        .forEach(part => words.add(part.toLowerCase()));
    }
  }
  return [...words];
}

function processProgress(proc, quotes) {
  const missing = [];
  const title = proc.copy.title_ru.trim();
  if (!title) missing.push('俄文标题');
  else if (title.length > PROCESS_TITLE_MAX) missing.push(`俄文标题超过 ${PROCESS_TITLE_MAX} 字符`);
  if (!proc.copy.description_ru.trim()) missing.push('俄文详情');
  const copy = missing.length === 0;

  const pricingMissing = [];
  if (!proc.pricing.skus.length) pricingMissing.push('至少保留一个规格');
  quotes.forEach((quote, index) => {
    const name = proc.pricing.skus[index].name;
    if (quote.head === null) pricingMissing.push(`「${name}」${quote.head_error || '头程算不出来'}`);
    else if (!(quote.price > 0)) pricingMissing.push(`「${name}」没有定价`);
  });
  missing.push(...pricingMissing.slice(0, 3));
  if (pricingMissing.length > 3) missing.push(`另有 ${pricingMissing.length - 3} 个规格未完成定价`);

  const slots = proc.images.slots;
  const empty = slots.filter(slot => !slot.file).length;
  if (!slots.length) missing.push('至少要有一张图');
  else if (empty) missing.push(`套图还差 ${empty} 张`);
  return {
    copy,
    pricing: pricingMissing.length === 0,
    images: slots.length > 0 && empty === 0,
    missing,
  };
}

function processImageSrc(proc, slot) {
  return slot.file ? `/files/process/${proc.id}/${slot.file}?v=${slot.size}` : null;
}

/** 这条加工记录在 WB 上架到哪一步：null（还没进上架）/ draft / submitting / waiting / failed / listed。 */
function processListingStatus(proc) {
  const listing = loadDb().listings.find(item => item.process_id === proc.id);
  return listing ? listing.status : null;
}

function publicProcess(proc, { detail = false } = {}) {
  const collect = findCollect(proc.collect_id);
  const settings = getProcessSettings();
  const quotes = quotePricing(proc.pricing, settings.pricing);
  const progress = processProgress(proc, quotes);
  const valid = quotes.filter(quote => quote.profit !== null && quote.price > 0);
  const margins = valid.map(quote => quote.margin).filter(value => value !== null);
  const main = proc.images.slots.find(slot => slot.file);
  const collectSummaryData = collect ? collectSummary(collect) : null;
  const base = {
    id: proc.id,
    collect_id: proc.collect_id,
    status: proc.status,
    listing_status: processListingStatus(proc),
    source_platform: collect ? collect.source_platform : '',
    source_product_id: collect ? collect.source_product_id : '',
    source_title: collect ? collect.source_title : '（采集记录已删除）',
    title_ru: proc.copy.title_ru,
    cover: main ? processImageSrc(proc, main) : (collectSummaryData ? collectSummaryData.cover : null),
    progress,
    summary: {
      sku_count: proc.pricing.skus.length,
      price: range(valid.map(quote => quote.price)),
      price_rub: range(valid.map(quote => quote.price_rub)),
      profit: range(valid.map(quote => quote.profit)),
      margin: range(margins),
      low_margin: margins.some(value => value < settings.pricing.target_margin_percent / 100),
      image_count: proc.images.slots.filter(slot => slot.file).length,
      image_total: proc.images.slots.length,
    },
    created_at: proc.created_at,
    updated_at: proc.updated_at,
    ready_at: proc.ready_at,
  };
  if (!detail) return base;
  const brandWords = collect ? brandWordsFor(collect, settings) : settings.brand_words.map(word => word.toLowerCase());
  const haystack = `${proc.copy.title_ru}\n${proc.copy.description_ru}`.toLowerCase();
  return {
    ...base,
    collect: collect ? {
      source_url: collect.source_url,
      source_title: collect.source_title,
      price_display: collect.price_display,
      attributes: collect.attributes,
      skus: collect.skus,
      images: collect.images.filter(image => image.file).map(image => publicCollectImage(collect, image)),
    } : null,
    copy: proc.copy,
    brand_hits: brandWords.filter(word => haystack.includes(word)),
    pricing: proc.pricing,
    quotes,
    images: {
      style: normalizeTemplateId(proc.images.style),
      category: normalizeProcessCategory(proc.images.category),
      ref_slot: processRefSlot(proc, settings),
      slots: proc.images.slots.map(slot => ({
        key: slot.key, kind: slot.kind, label: slot.label, text_ru: slot.text_ru, prompt: slot.prompt,
        ref_names: readSlotRefNames(slot, null, slot.kind),
        src: processImageSrc(proc, slot), generated_at: slot.generated_at,
      })),
    },
  };
}

/** 采集页里「已加入加工」的商品都应有一条加工记录（含本功能上线前就加入的）。 */
function syncProcesses() {
  const store = loadDb();
  let created = false;
  for (const collect of store.collects) {
    if (collect.stage === 'processing' && !store.processes.some(proc => proc.collect_id === collect.id)) {
      createProcess(collect);
      created = true;
    }
  }
  if (created) persistDb();
}

function isOldDefaultSlots(slots) {
  if (!Array.isArray(slots) || slots.length !== 8) return false;
  const labels = slots.map(slot => slot && slot.label);
  return labels.includes('卖点图 3') && labels.includes('包装图');
}

/** 旧 8 栏（含卖点图 3 / 包装图）→ 新 6 栏，保留同名栏位已有的文案和图片。 */
function migrateProcessSlots(slots) {
  if (!isOldDefaultSlots(slots)) return slots;
  const byLabel = new Map(slots.map(slot => [slot.label, slot]));
  return DEFAULT_IMAGE_SLOTS.map(([kind, label], index) => {
    const previous = byLabel.get(label);
    return {
      key: (previous && previous.key) || `s${index + 1}`,
      kind,
      label,
      text_ru: previous ? previous.text_ru : '',
      prompt: previous ? previous.prompt : '',
      ref_names: readSlotRefNames(previous || {}, null, kind),
      file: previous ? previous.file : '',
      size: previous ? previous.size : 0,
      generated_at: previous ? previous.generated_at : null,
    };
  });
}

function migrateSlots() {
  const store = loadDb();
  let changed = false;
  for (const proc of store.processes) {
    const slots = proc.images && proc.images.slots;
    const next = migrateProcessSlots(slots);
    if (next === slots) continue;
    proc.images.slots = next;
    changed = true;
    log(`迁移套图栏位：${proc.id}（${slots.length} → ${next.length}）`);
  }
  if (changed) persistDb();
}

async function handleListProcesses(req, res, url) {
  syncProcesses();
  migrateSlots();
  const store = loadDb();
  const status = trimString(url.searchParams.get('status')).toLowerCase();
  const keyword = trimString(url.searchParams.get('q')).toLowerCase();
  const active = store.processes.filter(proc => {
    const collect = store.collects.find(item => item.id === proc.collect_id);
    return collect && collect.stage === 'processing';
  });
  const listed = new Set(store.listings.filter(item => item.status === 'listed').map(item => item.process_id));
  let items = active;
  if (status === 'listed') items = items.filter(proc => listed.has(proc.id));
  else if (PROCESS_STATUSES.includes(status)) items = items.filter(proc => proc.status === status && !listed.has(proc.id));
  if (keyword) {
    items = items.filter(proc => {
      const collect = store.collects.find(item => item.id === proc.collect_id);
      return proc.copy.title_ru.toLowerCase().includes(keyword)
        || collect.source_title.toLowerCase().includes(keyword)
        || collect.source_product_id.includes(keyword);
    });
  }
  items = [...items].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return sendJson(res, 200, {
    success: true,
    data: {
      items: items.map(proc => publicProcess(proc)),
      counts: {
        all: active.length,
        draft: active.filter(proc => proc.status === 'draft' && !listed.has(proc.id)).length,
        ready: active.filter(proc => proc.status === 'ready' && !listed.has(proc.id)).length,
        listed: active.filter(proc => listed.has(proc.id)).length,
      },
    },
  });
}

async function handleGetProcess(req, res, id) {
  migrateSlots();
  return sendJson(res, 200, { success: true, data: publicProcess(requireProcess(id), { detail: true }) });
}

function normalizeProcessSku(raw, index, existing, settings) {
  const sku = plainObject(raw);
  const label = `第 ${index + 1} 个规格的`;
  const base = existing.get(sku.source_sku_id == null ? '' : String(sku.source_sku_id)) || {};
  const commission = processNumberStrict(sku.commission_percent, label + '佣金率');
  if (commission !== null && commission > 80) throw httpError(400, `${label}佣金率不能超过 80%`);
  return {
    source_sku_id: base.source_sku_id ?? (sku.source_sku_id == null ? '' : String(sku.source_sku_id)),
    name: trimString(String(sku.name ?? '')).slice(0, 120) || base.name || `规格 ${index + 1}`,
    cost: processNumberStrict(sku.cost, label + '采购价'),
    length_cm: processNumberStrict(sku.length_cm, label + '长'),
    width_cm: processNumberStrict(sku.width_cm, label + '宽'),
    height_cm: processNumberStrict(sku.height_cm, label + '高'),
    weight_kg: processNumberStrict(sku.weight_kg, label + '重量'),
    commission_percent: commission === null ? settings.pricing.commission_percent : commission,
    price: processNumberStrict(sku.price, label + '定价'),
  };
}

function normalizeProcessPricingInput(raw, current, settings) {
  const body = plainObject(raw);
  const next = { ...current };
  if (body.mode !== undefined) {
    if (!WB_PRICING_MODES.includes(body.mode)) throw httpError(400, '发货模式只能是国内仓或海外仓');
    next.mode = body.mode;
  }
  if (body.cel_channel !== undefined) {
    if (!WB_CEL_CHANNELS.includes(body.cel_channel)) throw httpError(400, 'CEL 渠道不正确');
    next.cel_channel = body.cel_channel;
  }
  if (body.haul_channel !== undefined) {
    if (!settings.pricing.haul_channels.some(channel => channel.id === body.haul_channel)) throw httpError(400, '头程渠道不正确');
    next.haul_channel = body.haul_channel;
  }
  if (body.haul_tier !== undefined) {
    const tier = Number(body.haul_tier);
    if (!Number.isInteger(tier) || tier < 0 || tier >= settings.pricing.haul_tiers.length) throw httpError(400, '头程批量档位不正确');
    next.haul_tier = tier;
  }
  if (body.haul_override !== undefined) next.haul_override = processNumberStrict(body.haul_override, '手填头程');
  if (body.skus !== undefined) {
    if (!Array.isArray(body.skus)) throw httpError(400, '规格数据格式不正确');
    const existing = new Map(current.skus.map(sku => [sku.source_sku_id, sku]));
    next.skus = body.skus.slice(0, 200).map((sku, index) => normalizeProcessSku(sku, index, existing, settings));
  }
  return next;
}

async function handleUpdateProcess(req, res, id) {
  const proc = requireProcess(id);
  const settings = getProcessSettings();
  const body = plainObject(await readJsonBody(req));

  if (body.copy !== undefined) {
    const copy = plainObject(body.copy);
    if (copy.title_ru !== undefined) proc.copy.title_ru = String(copy.title_ru ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (copy.title_zh !== undefined) proc.copy.title_zh = String(copy.title_zh ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (copy.description_ru !== undefined) {
      const text = String(copy.description_ru ?? '').replace(/\r\n/g, '\n').trim();
      if (text.length > PROCESS_DESC_MAX) throw httpError(400, `俄文详情不能超过 ${PROCESS_DESC_MAX} 字符`);
      proc.copy.description_ru = text;
    }
  }

  if (body.pricing !== undefined) {
    const pricingBody = plainObject(body.pricing);
    proc.pricing = normalizeProcessPricingInput(pricingBody, proc.pricing, settings);
    if (pricingBody.skus !== undefined) syncCollectDimsFromProcess(proc);
  }

  if (body.images !== undefined) {
    const images = plainObject(body.images);
    if (images.style !== undefined) {
      proc.images.style = normalizeTemplateId(images.style);
    }
    if (images.category !== undefined) {
      proc.images.category = normalizeProcessCategory(images.category);
    }
    if (images.ref_slot !== undefined) {
      const refSlot = Number(images.ref_slot);
      if (!Number.isInteger(refSlot) || refSlot < 1 || refSlot > TEMPLATE_REF_SLOTS) {
        throw httpError(400, '参考主图选项不正确');
      }
      proc.images.ref_slot = refSlot;
    }
    if (images.slots !== undefined) {
      if (!Array.isArray(images.slots)) throw httpError(400, '套图数据格式不正确');
      if (images.slots.length > PROCESS_SLOT_MAX) throw httpError(400, `一套最多 ${PROCESS_SLOT_MAX} 张`);
      const byKey = new Map(proc.images.slots.map(slot => [slot.key, slot]));
      const used = new Set();
      proc.images.slots = migrateProcessSlots(images.slots.map((raw, index) => {
        const input = plainObject(raw);
        let key = trimString(String(input.key ?? ''));
        const previous = byKey.get(key);
        if (used.has(key) || !/^[a-z0-9_-]{1,40}$/i.test(key)) key = `s${Date.now().toString(36)}${index}`;
        used.add(key);
        const kind = PROCESS_SLOT_KINDS.includes(input.kind) ? input.kind : (previous ? previous.kind : 'custom');
        return {
          key,
          kind,
          label: trimString(String(input.label ?? '')).slice(0, 30) || (previous ? previous.label : `图 ${index + 1}`),
          text_ru: String(input.text_ru ?? (previous ? previous.text_ru : '')).trim().slice(0, 1200),
          prompt: String(input.prompt ?? (previous ? previous.prompt : '')).trim().slice(0, 4000),
          ref_names: readSlotRefNames(input, previous, kind),
          file: previous ? previous.file : '',
          size: previous ? previous.size : 0,
          generated_at: previous ? previous.generated_at : null,
        };
      }));
    }
  }

  const now = new Date().toISOString();
  proc.updated_at = now;
  if (proc.status === 'ready') {
    const progress = processProgress(proc, quotePricing(proc.pricing, settings.pricing));
    if (progress.missing.length) {
      proc.status = 'draft';
      proc.ready_at = null;
    }
  }
  persistDb();
  await pruneProcessFiles(proc);
  return sendJson(res, 200, { success: true, data: publicProcess(proc, { detail: true }) });
}

async function pruneProcessFiles(proc) {
  const keep = new Set(proc.images.slots.map(slot => slot.file).filter(Boolean));
  let names = [];
  try { names = await fsp.readdir(processDir(proc)); } catch (_) { return; }
  await Promise.all(names.filter(name => !keep.has(name)).map(name => fsp.rm(path.join(processDir(proc), name), { force: true })));
}

function requireSlot(proc, key) {
  const slot = proc.images.slots.find(item => item.key === key);
  if (!slot) throw httpError(404, '这张图位已不存在，刷新后再试');
  return slot;
}

/** 生成好的图片由页面从 dsh-image-gen 取回后上传到这里（请求体为图片原始数据）。 */
async function handleUploadProcessImage(req, res, id, url) {
  const proc = requireProcess(id);
  const slot = requireSlot(proc, trimString(url.searchParams.get('slot')));
  const buffer = await readRawBody(req, COLLECT_FILE_MAX);
  const kind = imageKindOf(buffer);
  if (!kind) throw httpError(400, '上传的内容不是 JPG / PNG / WebP 图片');
  const file = `${slot.key}-${Date.now().toString(36)}.${kind}`;
  ensureDir(processDir(proc));
  await fsp.writeFile(path.join(processDir(proc), file), buffer);
  const now = new Date().toISOString();
  Object.assign(slot, { file, size: buffer.length, generated_at: now });
  proc.updated_at = now;
  persistDb();
  await pruneProcessFiles(proc);
  return sendJson(res, 200, { success: true, data: publicProcess(proc, { detail: true }) });
}

async function handleDeleteProcessImage(req, res, id, url) {
  const proc = requireProcess(id);
  const slot = requireSlot(proc, trimString(url.searchParams.get('slot')));
  Object.assign(slot, { file: '', size: 0, generated_at: null });
  proc.updated_at = new Date().toISOString();
  if (proc.status === 'ready') {
    proc.status = 'draft';
    proc.ready_at = null;
  }
  persistDb();
  await pruneProcessFiles(proc);
  return sendJson(res, 200, { success: true, data: publicProcess(proc, { detail: true }) });
}

async function handleProcessStatus(req, res, id) {
  const proc = requireProcess(id);
  const body = plainObject(await readJsonBody(req));
  const status = trimString(body.status).toLowerCase();
  if (!PROCESS_STATUSES.includes(status)) throw httpError(400, '状态只能是 draft 或 ready');
  if (status === 'ready') {
    const progress = processProgress(proc, quotePricing(proc.pricing, getProcessSettings().pricing));
    if (progress.missing.length) throw httpError(400, `还不能进入上品：${progress.missing.join('、')}`);
  }
  const now = new Date().toISOString();
  proc.status = status;
  proc.ready_at = status === 'ready' ? now : null;
  proc.updated_at = now;
  persistDb();
  return sendJson(res, 200, { success: true, data: publicProcess(proc, { detail: true }) });
}

/** 删除加工：采集移回未加工。草稿/失败的待上架一并删；已上架只删本地加工，WB 商品保留；提交中不让删。 */
async function handleDeleteProcess(req, res, id) {
  const store = loadDb();
  const proc = requireProcess(id);
  const collect = findCollect(proc.collect_id);
  if (!collect) throw httpError(404, '对应采集记录不存在');
  const listing = store.listings.find(item => item.process_id === proc.id);
  if (listing && (LISTING_BUSY.includes(listing.status) || listing.status === 'waiting')) {
    throw httpError(409, '正在提交上架，等结束或失败后再删。');
  }
  if (listing && listing.status !== 'listed') {
    store.listings = store.listings.filter(item => item.id !== listing.id);
  }
  store.processes = store.processes.filter(item => item.id !== proc.id);
  const now = new Date().toISOString();
  collect.stage = 'collected';
  collect.updated_at = now;
  persistDb();
  await fsp.rm(processDir(proc), { recursive: true, force: true });
  const label = collect.source_product_id || proc.id;
  log(`删除加工 ${proc.id}，采集移回未加工 [${collect.source_platform}] ${label}`);
  return sendJson(res, 200, { success: true, data: { id, collect_id: collect.id } });
}

/** 页面实时试算：不落库，只返回每个规格的费用拆分。 */
async function handleProcessQuote(req, res) {
  const body = plainObject(await readJsonBody(req));
  const settings = getProcessSettings();
  const pricing = plainObject(body.pricing);
  const skus = (Array.isArray(pricing.skus) ? pricing.skus : []).slice(0, 200).map(raw => {
    const sku = plainObject(raw);
    return {
      cost: processNumber(sku.cost), length_cm: processNumber(sku.length_cm), width_cm: processNumber(sku.width_cm),
      height_cm: processNumber(sku.height_cm), weight_kg: processNumber(sku.weight_kg),
      commission_percent: processNumber(sku.commission_percent) ?? settings.pricing.commission_percent, price: processNumber(sku.price),
    };
  });
  const quotes = quotePricing({ ...pricing, haul_override: processNumber(pricing.haul_override), skus }, settings.pricing);
  return sendJson(res, 200, { success: true, data: { quotes } });
}

async function handleGetProcessSettings(req, res) {
  return sendJson(res, 200, { success: true, data: { ...getProcessSettings(), defaults: { pricing: normalizeProcessPricing({}), styles: publicTemplates([]) } } });
}

async function handleKeywordResearch(req, res, url) {
  let payload = {};
  if (req.method === 'POST') payload = plainObject(await readJsonBody(req));
  else if (url && url.searchParams) {
    const seeds = [];
    for (const key of ['seed', 'seeds']) {
      for (const value of url.searchParams.getAll(key)) {
        if (value) seeds.push(value);
      }
    }
    payload = { seeds };
  }
  const data = await researchKeywords(getProcessSettings(), payload);
  return sendJson(res, 200, { success: true, data });
}

async function handlePutProcessSettings(req, res) {
  const body = plainObject(await readJsonBody(req));
  const store = loadDb();
  const current = plainObject((store.settings || {}).process);
  const next = { ...current };
  for (const key of ['pricing', 'llm', 'image', 'styles', 'brand_words', 'keywords']) {
    if (body[key] !== undefined) next[key] = body[key];
  }
  if (next.brand_words !== undefined && !Array.isArray(next.brand_words)) throw httpError(400, '品牌词库格式不正确');
  if (next.keywords !== undefined) next.keywords = normalizeKeywordSettings(next.keywords);
  if (next.styles !== undefined && !Array.isArray(next.styles)) throw httpError(400, '模板格式不正确');
  if (Array.isArray(next.styles)) next.styles = persistableTemplates(next.styles);
  store.settings = { ...(store.settings || {}), process: next };
  persistDb();
  return sendJson(res, 200, { success: true, data: getProcessSettings() });
}

function templateIdOf(value) {
  const id = trimString(String(value || ''));
  if (!TEMPLATE_DEFS.some(item => item.id === id)) throw httpError(400, '没有这个模板');
  return id;
}

/** 每个模板最多 3 张参考主图。POST 带 slot=1～3，只替换该槽。 */
async function handleUploadTemplateImage(req, res, url) {
  const id = templateIdOf(url.searchParams.get('id'));
  const slot = Number(url.searchParams.get('slot'));
  if (!Number.isInteger(slot) || slot < 1 || slot > TEMPLATE_REF_SLOTS) {
    throw httpError(400, '参考主图要放到第 1 到第 3 张');
  }
  const buffer = await readRawBody(req, COLLECT_FILE_MAX);
  const ext = imageKindOf(buffer);
  if (!ext) throw httpError(400, '上传的内容不是 JPG / PNG / WebP 图片');
  const dir = templateDir(id);
  ensureDir(dir);
  const previous = templateImages(id).find(item => item.slot === slot);
  if (previous && previous.file) await fsp.rm(path.join(dir, previous.file), { force: true });
  const file = `${slot}-${Date.now().toString(36)}.${ext}`;
  await fsp.writeFile(path.join(dir, file), buffer);
  return sendJson(res, 200, { success: true, data: getProcessSettings() });
}

async function handleDeleteTemplateImage(req, res, url) {
  const id = templateIdOf(url.searchParams.get('id'));
  const file = path.basename(trimString(url.searchParams.get('file')));
  if (file && !isTemplateFileName(file)) throw httpError(400, '文件名不正确');
  if (file) await fsp.rm(path.join(templateDir(id), file), { force: true });
  return sendJson(res, 200, { success: true, data: getProcessSettings() });
}

async function serveTemplateFile(req, res, relative) {
  let decoded = '';
  try { decoded = decodeURIComponent(relative); } catch (_) { return sendText(res, 400, 'Bad Request'); }
  const [id, file] = decoded.split('/');
  if (!id || !file || decoded.split('/').length !== 2) return sendText(res, 404, 'Not Found');
  if (!TEMPLATE_DEFS.some(item => item.id === id) || !isTemplateFileName(file)) return sendText(res, 404, 'Not Found');
  const dir = path.resolve(templateDir(id));
  const resolved = path.resolve(dir, file);
  if (resolved !== path.join(dir, file)) return sendText(res, 403, 'Forbidden');
  const ext = path.extname(resolved).slice(1).toLowerCase();
  if (!COLLECT_IMAGE_MIME[ext]) return sendText(res, 404, 'Not Found');
  return serveImageCached(req, res, resolved, COLLECT_IMAGE_MIME[ext]);
}

async function serveProcessFile(req, res, relative) {
  let decoded = '';
  try { decoded = decodeURIComponent(relative); } catch (_) { return sendText(res, 400, 'Bad Request'); }
  const resolved = path.resolve(PROCESS_DIR, decoded);
  if (!resolved.startsWith(path.resolve(PROCESS_DIR) + path.sep)) return sendText(res, 403, 'Forbidden');
  const ext = path.extname(resolved).slice(1).toLowerCase();
  if (!COLLECT_IMAGE_MIME[ext]) return sendText(res, 404, 'Not Found');
  return serveImageCached(req, res, resolved, COLLECT_IMAGE_MIME[ext]);
}

/* ------------------------------------------------------------------ */
/* 上架（WB）                                                           */
/* ------------------------------------------------------------------ */

const LISTING_STEPS = [
  ['barcodes', '生成条码'], ['card', '创建卡片'], ['nm', '等 WB 生成商品'], ['media', '上传图片'], ['prices', '设置价格'], ['stocks', '设置库存'],
  ['price_check', '核对价格'],
];
const LISTING_BUSY = ['submitting', 'waiting'];
const LISTING_TITLE_MAX = 60;
// WB 描述上限按类目 1000~5000，多数类目是 2000，按 2000 卡
const LISTING_DESC_MAX = 2000;
const LISTING_VENDOR_MAX = 72;
const LISTING_TICK_MS = 60_000;
// WB 建卡后最长要 30 分钟才能设价格和库存；这段时间里价格、库存接口报错就继续等
const LISTING_SYNC_GRACE_MS = 90 * 60 * 1000;
const LISTING_CARD_TIMEOUT_MS = 3 * 60 * 60 * 1000;
// WB 改价是异步的：处理完到价格列表能读到新值可能有延迟，这段时间读不到新价先不算失败
const PRICE_SETTLE_MS = 10 * 60 * 1000;
const PRICE_TASK_TIMEOUT_MS = 60 * 60 * 1000;
const PRICE_RETRIES = 3;
const PRICE_RETRIES_MAX = 10;
const PRICE_QUARANTINE_TEXT = '新折后价比 WB 上的当前价低太多，被放进了价格隔离区，没有生效。去 WB 后台「价格与折扣 → 隔离区」放行，或把折扣改小后重新提交';

async function wbCall(run) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof wb.WbError) throw httpError(error.status === 401 || error.status === 403 ? 400 : 502, error.message);
    throw error;
  }
}

function priceErrorText(text) {
  return /quarantine/i.test(text) ? PRICE_QUARANTINE_TEXT : `WB：${text}`;
}

/**
 * 核对一次改价有没有真的生效：读回 WB 的价格和折扣跟目标比，不一致再看任务结果和隔离区。
 * targets = [{ nm_id, price, discount }]，task = { ids, at }。
 * 返回 { ok: [{ nm_id, good }], waiting: [nm_id], failed: [{ nm_id, reason, quarantine }] }。
 */
async function checkPriceTask(token, targets, task) {
  const result = { ok: [], waiting: [], failed: [] };
  let goods = new Map();
  const compare = async list => {
    goods = new Map((await wb.listPrices(token, list.map(target => target.nm_id))).map(good => [good.nm_id, good]));
    const rest = [];
    for (const target of list) {
      const good = goods.get(target.nm_id);
      if (good && good.price === Number(target.price) && good.discount === Number(target.discount)) result.ok.push({ nm_id: target.nm_id, good });
      else rest.push(target);
    }
    return rest;
  };
  let rest = await compare(targets);
  if (!rest.length) return result;

  const states = [];
  for (const id of task.ids || []) states.push(await wb.priceTask(token, id));
  // 任务可能刚好在两次请求之间处理完，按任务状态下结论前再读一次价格
  rest = await compare(rest);
  if (!rest.length) return result;
  const errors = Object.assign({}, ...states.map(state => state.errors));
  const processing = states.some(state => state.state === 'pending' || state.state === 'unknown');
  const canceled = states.some(state => state.state === 'canceled');
  const age = Date.now() - Date.parse(task.at);
  let quarantined = null;
  for (const target of rest) {
    const text = errors[target.nm_id];
    if (text) {
      result.failed.push({ nm_id: target.nm_id, reason: priceErrorText(text), quarantine: /quarantine/i.test(text) });
      continue;
    }
    if ((processing && age < PRICE_TASK_TIMEOUT_MS) || age < PRICE_SETTLE_MS) {
      result.waiting.push(target.nm_id);
      continue;
    }
    if (!quarantined) quarantined = new Set((await wb.quarantine(token)).map(item => item.nm_id));
    const good = goods.get(target.nm_id);
    const now = good ? `现在是 ${good.price}、折扣 ${good.discount}%` : 'WB 价格列表里还没有这个商品';
    let reason = `WB 没有改成功，${now}`;
    if (quarantined.has(target.nm_id)) reason = PRICE_QUARANTINE_TEXT;
    else if (canceled) reason = `WB 取消了这次改价，${now}`;
    else if (processing) reason = `WB 1 小时都没处理完这次改价，${now}`;
    result.failed.push({ nm_id: target.nm_id, reason, quarantine: quarantined.has(target.nm_id) });
  }
  return result;
}

function findListing(id) {
  return loadDb().listings.find(item => item.id === id) || null;
}

function requireListing(id) {
  const listing = findListing(id);
  if (!listing) throw httpError(404, '上架记录不存在或已被删除');
  return listing;
}

function ensureListing(proc) {
  const store = loadDb();
  const existing = store.listings.find(item => item.process_id === proc.id);
  if (existing) return { listing: existing, created: false };
  const now = new Date().toISOString();
  const listing = {
    id: newId(), process_id: proc.id, shop_id: null, status: 'draft',
    subject: null, suggestions: [], charcs: {}, title: null, description: null, brand: null,
    variants: [], steps: {}, payload: null, error: '', errors: [], note: '',
    created_at: now, updated_at: now, submitted_at: null, card_at: null, listed_at: null, next_check_at: null,
  };
  store.listings.push(listing);
  return { listing, created: true };
}

/** 没选店铺时，只绑了一个店铺就默认用它。 */
function listingShop(listing) {
  const shops = loadDb().shops;
  return shops.find(shop => shop.id === listing.shop_id) || (shops.length === 1 ? shops[0] : null);
}

function listingSkuKey(sku, index) {
  return sku.source_sku_id ? `sku:${sku.source_sku_id}` : `idx:${index}`;
}

function variantRecord(listing, key) {
  let record = listing.variants.find(item => item.key === key);
  if (!record) {
    record = { key };
    listing.variants.push(record);
  }
  return record;
}

function defaultVendorCode(prefix, offerId, index, count) {
  const base = [prefix, offerId || 'item'].filter(Boolean).join('-');
  return count > 1 ? `${base}-${index + 1}` : base;
}

function ceilClean(value) {
  return Math.ceil(Math.round(value * 1e6) / 1e6);
}

// 设定的折扣凑不出整数原价时，在这个范围内换折扣，让折后价正好等于售价
const PRICE_DISCOUNT_SLACK = 10;

/**
 * 售价（买家实付的折后价）→ WB 的整数原价 + 折扣，前台折后价 = 售价。
 * WB 原价只收整数：先用设定的折扣；除不尽就在 ±10% 里找能整除的折扣（离设定值近的优先）；
 * 都不行（或不打折）才保留设定的折扣，原价取最接近的整数。
 */
function planPrice(final, discount) {
  const cents = Math.round(Number(final) * 100);
  if (!(cents > 0) || !Number.isInteger(discount) || discount < 0 || discount > 95) return null;
  const exact = d => (cents % (100 - d) === 0 ? { price: cents / (100 - d), discount: d } : null);
  let plan = exact(discount);
  for (let step = 1; !plan && discount > 0 && step <= PRICE_DISCOUNT_SLACK; step += 1) {
    plan = [discount - step, discount + step].filter(d => d >= 1 && d <= 95).map(exact).find(Boolean) || null;
  }
  if (!plan) {
    const raw = cents / (100 - discount);
    const floor = Math.max(1, Math.floor(raw));
    const ceil = Math.ceil(raw);
    plan = { price: Math.abs(floor * (100 - discount) - cents) < Math.abs(ceil * (100 - discount) - cents) ? floor : ceil, discount };
  }
  return { ...plan, final_price: Math.round(plan.price * (100 - plan.discount)) / 100 };
}

// 带包装的商品每升重量的合理范围（千克/升）：超出就是长宽高或重量填错了
const PACKAGE_DENSITY_MAX = 4;
const PACKAGE_DENSITY_MIN = 0.001;
const PACKAGE_SIDE_MAX_CM = 300;

/** 包装长宽高（厘米）和重量（千克）明显不对时返回原因，没问题返回空串。 */
function packageProblem(length, width, height, weightKg) {
  const sides = [length, width, height].map(Number);
  if (!sides.every(value => value > 0) || !(Number(weightKg) > 0)) return '';
  const size = sides.map(value => formatCm(value)).join('×');
  if (sides.some(value => value < 1)) return `长宽高每边至少 1 厘米（现在 ${size} 厘米），填带包装的尺寸，单位是厘米`;
  if (sides.some(value => value > PACKAGE_SIDE_MAX_CM)) return `有一边超过 ${PACKAGE_SIDE_MAX_CM} 厘米（现在 ${size}），是不是把毫米当成厘米填了`;
  const litres = sides.reduce((product, value) => product * value, 1) / 1000;
  const density = Number(weightKg) / litres;
  const grams = Math.round(Number(weightKg) * 1000);
  if (density > PACKAGE_DENSITY_MAX) {
    return `${size} 厘米的包装装 ${grams} 克，相当于每升 ${density.toFixed(1)} 千克，比铁块还密，多半长宽高填小了（要填带包装的实测尺寸）`;
  }
  if (density < PACKAGE_DENSITY_MIN) return `${size} 厘米的包装只有 ${grams} 克，太轻了，看看重量是不是少填了或尺寸多填了`;
  return '';
}

function formatCm(value) {
  return String(Math.round(value * 10) / 10);
}

/**
 * WB 上架 API 的价格币种：跨境 CNY 店 → API 收人民币（WB 自己按平台汇率换成卢布展示）；
 * 本土卢布店 → API 收卢布。非 WB 店按店铺自身货币。
 */
function wbListingCurrency(shop) {
  if (!shop) return 'CNY';
  if (shop.platform !== 'wb') return shop.currency || 'CNY';
  return shop.currency === 'CNY' ? 'CNY' : 'RUB';
}

/**
 * 待上架规格售价：
 * - CNY 店（isCny=true）：defaultPrice 已经是人民币。旧数据可能误存了卢布（≈ 人民币 × 汇率），
 *   如果 record.price 跟 yuanPrice × rate 接近，说明是旧的卢布值，退回 defaultPrice（人民币）。
 * - RUB 店：defaultPrice 是卢布。旧数据如果跟 yuanPrice 接近，说明误存了人民币，退回 defaultPrice。
 */
function listingVariantPrice(record, yuanPrice, defaultPrice, shop, rate, isCny) {
  if (record.price == null || record.price === '') return defaultPrice;
  const raw = Number(record.price);
  if (!(raw > 0)) return defaultPrice;
  if (!(yuanPrice > 0)) return raw;
  if (isCny) {
    // 旧数据误存卢布（≈ yuanPrice × 某个汇率）→ 回到默认人民币。
    // 判断：如果存的值 > 人民币定价 × 3，肯定不是用户手填的人民币，视为旧卢布。
    if (raw > yuanPrice * 3) return defaultPrice;
    return raw;
  }
  // RUB 店：旧逻辑，误存人民币时退回默认卢布
  if (shop?.currency !== 'CNY' || !(yuanPrice > 0)) return raw;
  if (Math.abs(raw - yuanPrice) <= Math.max(0.05, yuanPrice * 0.01)) return defaultPrice;
  return raw;
}

/** 加工记录 + 店铺默认值 + 上架页的修改 → 实际要提交的内容。CNY 店售价用人民币，RUB 店用卢布。 */
function listingView(listing) {
  const proc = findProcess(listing.process_id);
  const collect = proc ? findCollect(proc.collect_id) : null;
  const shop = listingShop(listing);
  const defaults = shopListing(shop);
  const currency = wbListingCurrency(shop);
  const isCny = currency === 'CNY';
  const rate = getProcessSettings().pricing.rub_rate;
  const offerId = collect ? collect.source_product_id : '';
  const skus = proc ? proc.pricing.skus : [];
  const saved = new Map(listing.variants.map(item => [item.key, item]));
  const variants = skus.map((sku, index) => {
    const key = listingSkuKey(sku, index);
    const record = saved.get(key) || {};
    const yuanPrice = Number(sku.price) > 0 ? Number(sku.price) : null;
    // CNY 店：API 价格就是人民币；RUB 店：人民币 × 汇率 → 卢布
    const defaultPrice = yuanPrice === null ? null : (isCny ? ceilClean(yuanPrice) : ceilClean(yuanPrice * rate));
    const price = listingVariantPrice(record, yuanPrice, defaultPrice, shop, rate, isCny);
    const discount = record.discount ?? defaults.discount_percent;
    const stock = record.stock ?? defaults.stock;
    const plan = price > 0 ? planPrice(price, discount) : null;
    return {
      key, index, name: sku.name,
      vendor_code: record.vendor_code ?? defaultVendorCode(defaults.vendor_prefix, offerId, index, skus.length),
      price, yuan_price: yuanPrice, default_price: defaultPrice, discount, stock,
      list_price: plan ? plan.price : null,
      wb_discount: plan ? plan.discount : discount,
      final_price: plan ? plan.final_price : null,
      length_cm: sku.length_cm, width_cm: sku.width_cm, height_cm: sku.height_cm, weight_kg: sku.weight_kg,
      dims_issue: packageProblem(sku.length_cm, sku.width_cm, sku.height_cm, sku.weight_kg),
      charcs: plainObject(record.charcs),
      barcode: record.barcode || '', nm_id: record.nm_id || null, chrt_id: record.chrt_id || null, photos: record.photos || 0,
      overrides: {
        vendor_code: record.vendor_code != null, price: record.price != null, discount: record.discount != null, stock: record.stock != null,
      },
    };
  });
  const images = proc ? proc.images.slots.filter(slot => slot.file).map(slot => ({
    key: slot.key, label: slot.label, file: slot.file, src: processImageSrc(proc, slot),
  })) : [];
  return {
    proc, collect, shop, defaults, currency, variants, images,
    title: listing.title ?? (proc ? proc.copy.title_ru : ''),
    description: listing.description ?? (proc ? proc.copy.description_ru : ''),
    brand: listing.brand ?? defaults.brand,
  };
}

/** 特征文本 → WB 要的值：charcType 4 是数字，1 是字符串数组（多个值用 ; 隔开）。 */
function charcValue(charc, text) {
  const raw = String(text ?? '').trim();
  if (!raw) return undefined;
  if (charc.type === 4) {
    const number = Number(raw.replace(',', '.'));
    return Number.isFinite(number) ? number : undefined;
  }
  let list = raw.split(/[;；\n]/).map(part => part.trim()).filter(Boolean);
  if (charc.max > 0) list = list.slice(0, charc.max);
  return list.length ? list : undefined;
}

/** 要填的类目特征：去掉 WB 自动生成的和颜色（颜色一律不填）。 */
function fillableCharc(charc) {
  return charc.type !== 0 && !charc.named && wb.dictKindOf(charc.name) !== 'colors';
}

/** 去掉 WB 自动生成的、颜色、以及重复的 ТН ВЭД（有些类目同时有 ТНВЭД 和 Код ТН ВЭД）。 */
function usableCharcs(subjectId) {
  const list = wb.peekCharcs(subjectId);
  if (!list) return null;
  const result = [];
  let hasTnved = false;
  for (const charc of list) {
    if (!fillableCharc(charc)) continue;
    if (wb.dictKindOf(charc.name) === 'tnved') {
      if (hasTnved) continue;
      hasTnved = true;
    }
    result.push(charc);
  }
  return result;
}

function listingProblems(listing, view) {
  if (!view.proc) return ['加工记录已删除'];
  const problems = [];
  if (!view.shop) problems.push(loadDb().shops.length ? '选择要上架的店铺' : '先在店铺页绑定 WB 店铺');
  else {
    if (view.shop.status === 'invalid') problems.push('店铺令牌无效，到店铺页重新校验');
    if (!view.defaults.warehouse_id) problems.push('店铺还没选 FBS 仓库（店铺页 → 上架设置）');
  }
  if (!listing.subject) problems.push('选择 WB 类目');
  const title = view.title.trim();
  if (!title) problems.push('标题为空');
  else if (title.length > LISTING_TITLE_MAX) problems.push(`标题超过 ${LISTING_TITLE_MAX} 字符`);
  const description = view.description.trim();
  if (!description) problems.push('描述为空');
  else if (description.length > LISTING_DESC_MAX) problems.push(`描述超过 ${LISTING_DESC_MAX} 字符`);
  if (!view.images.length) problems.push('没有套图');
  if (!view.variants.length) problems.push('没有规格');

  const codes = new Map();
  for (const variant of view.variants) {
    const name = `「${variant.name}」`;
    const code = trimString(variant.vendor_code);
    if (!code) problems.push(`${name}缺货号`);
    else if (code.length > LISTING_VENDOR_MAX) problems.push(`${name}货号超过 ${LISTING_VENDOR_MAX} 字符`);
    else if (codes.has(code.toLowerCase())) problems.push(`${name}的货号和「${codes.get(code.toLowerCase())}」重复`);
    else codes.set(code.toLowerCase(), variant.name);
    if (!(variant.price > 0)) problems.push(`${name}没有售价`);
    if (![variant.length_cm, variant.width_cm, variant.height_cm, variant.weight_kg].every(value => value > 0)) {
      problems.push(`${name}缺长宽高或重量（到加工页补）`);
    } else if (variant.dims_issue) problems.push(`${name}${variant.dims_issue}（到加工页改）`);
  }

  if (listing.subject) {
    const charcs = usableCharcs(listing.subject.id);
    if (!charcs) problems.push('类目特征还没加载，打开核对页会自动加载');
    else {
      const missing = new Set();
      const invalid = new Set();
      const check = (charc, text) => {
        const raw = String(text ?? '').trim();
        if (!raw) {
          if (charc.required) missing.add(charc.name);
          return;
        }
        const value = charcValue(charc, raw);
        if (value === undefined) invalid.add(`${charc.name}（要填数字）`);
        const kind = wb.dictKindOf(charc.name);
        const dict = kind ? wb.peekDictionary(kind, listing.subject.id) : null;
        if (dict && Array.isArray(value)) {
          const known = new Set(dict.map(item => item.toLowerCase()));
          if (value.some(item => !known.has(item.toLowerCase()))) invalid.add(`${charc.name}（不在 WB 字典里）`);
        }
      };
      charcs.filter(charc => !charc.variable).forEach(charc => check(charc, listing.charcs[charc.id]));
      const variable = charcs.filter(charc => charc.variable);
      view.variants.forEach(variant => variable.forEach(charc => check(charc, variant.charcs[charc.id])));
      // WB 标的「非必填」也会因为没有 ТН ВЭД 拒卡；要贴诚实标志的编码跨境货过不了审核
      const tnvedCharc = charcs.find(charc => wb.dictKindOf(charc.name) === 'tnved');
      const codes = tnvedCharc ? wb.peekTnved(listing.subject.id) : null;
      if (tnvedCharc && codes && codes.length) {
        const texts = tnvedCharc.variable ? view.variants.map(variant => variant.charcs[tnvedCharc.id]) : [listing.charcs[tnvedCharc.id]];
        const kiz = new Set(codes.filter(item => item.kiz).map(item => item.code));
        if (texts.some(text => !String(text ?? '').trim())) missing.add(`${tnvedCharc.name}（HS 编码）`);
        if (texts.some(text => [].concat(charcValue(tnvedCharc, text) ?? []).some(code => kiz.has(String(code))))) {
          problems.push(`所选 ${tnvedCharc.name} 编码要求贴「诚实标志」（Честный знак），跨境商品过不了审核，换一个不需要标志的编码`);
        }
      }
      if (missing.size) problems.push(`必填特征没填：${[...missing].slice(0, 4).join('、')}${missing.size > 4 ? ` 等 ${missing.size} 项` : ''}`);
      if (invalid.size) problems.push(`特征填得不对：${[...invalid].slice(0, 3).join('、')}`);
      if (view.variants.length > 1 && variable.length) {
        const seen = new Set();
        for (const variant of view.variants) {
          const signature = variable.map(charc => String(variant.charcs[charc.id] ?? '').trim().toLowerCase()).join('\u0000');
          if (seen.has(signature)) {
            problems.push('多个规格的可变特征（如颜色）完全一样，WB 不让合并成一张卡');
            break;
          }
          seen.add(signature);
        }
      }
    }
  }
  return problems;
}

function publicListing(listing, { detail = false } = {}) {
  const view = listingView(listing);
  const editable = listing.status === 'draft' || listing.status === 'failed';
  const problems = editable ? listingProblems(listing, view) : [];
  const finals = view.variants.map(variant => variant.final_price).filter(value => value > 0);
  const collectCover = view.collect ? collectSummary(view.collect).cover : null;
  const base = {
    id: listing.id,
    process_id: listing.process_id,
    status: listing.status,
    stage: listing.status === 'draft' ? (problems.length ? 'review' : 'ready') : listing.status,
    title: view.title || (view.collect ? view.collect.source_title : ''),
    source_title: view.collect ? view.collect.source_title : '',
    source_product_id: view.collect ? view.collect.source_product_id : '',
    source_url: view.collect ? view.collect.source_url : '',
    cover: view.images[0] ? view.images[0].src : collectCover,
    shop: view.shop ? { id: view.shop.id, name: view.shop.name, currency: view.shop.currency, listing_currency: view.currency } : null,
    subject: listing.subject,
    sku_count: view.variants.length,
    price: range(finals),
    currency: view.currency,
    stock: view.variants.reduce((sum, variant) => sum + (Number(variant.stock) || 0), 0),
    vendor_codes: view.variants.map(variant => variant.vendor_code),
    nm_ids: view.variants.map(variant => variant.nm_id).filter(Boolean),
    problems,
    error: listing.error || '',
    errors: listing.errors || [],
    note: listing.note || '',
    steps: LISTING_STEPS.map(([key, label]) => ({ key, label, state: listing.steps[key] || 'pending' })),
    updated_at: listing.updated_at,
    submitted_at: listing.submitted_at,
    listed_at: listing.listed_at,
  };
  if (!detail) return base;
  const proc = view.proc;
  return {
    ...base,
    editable,
    card_locked: listing.steps.card === 'done',
    shop_id: listing.shop_id,
    shops: loadDb().shops.map(shop => ({
      id: shop.id, name: shop.name, currency: shop.currency, status: shop.status, listing: shopListing(shop),
    })),
    defaults: view.defaults,
    card: {
      title: view.title, description: view.description, brand: view.brand,
      overrides: { title: listing.title != null, description: listing.description != null, brand: listing.brand != null },
    },
    suggestions: listing.suggestions || [],
    charcs: plainObject(listing.charcs),
    variants: view.variants,
    images: view.images,
    pricing_rub_rate: getProcessSettings().pricing.rub_rate,
    facts: view.collect ? {
      source_title: view.collect.source_title,
      attributes: view.collect.attributes,
      skus: (proc ? proc.pricing.skus : []).map(sku => ({ name: sku.name })),
      title_ru: proc ? proc.copy.title_ru : '',
      description_ru: proc ? proc.copy.description_ru.slice(0, 3000) : '',
    } : null,
  };
}

function pendingListingVisible(listing, proc) {
  const collect = findCollect(proc.collect_id);
  if (!collect || collect.stage !== 'processing') return false;
  return listing.status !== 'listed' && (proc.status === 'ready' || listing.status !== 'draft');
}

async function handleListListings(req, res, url) {
  syncProcesses();
  const store = loadDb();
  const scope = url.searchParams.get('scope') === 'listed' ? 'listed' : 'pending';
  const keyword = trimString(url.searchParams.get('q')).toLowerCase();
  if (scope === 'pending') {
    let created = false;
    for (const proc of store.processes) {
      const collect = findCollect(proc.collect_id);
      if (proc.status === 'ready' && collect && collect.stage === 'processing' && ensureListing(proc).created) created = true;
    }
    if (created) persistDb();
  }
  let items = store.listings.filter(listing => {
    const proc = findProcess(listing.process_id);
    if (!proc) return false;
    return scope === 'listed' ? listing.status === 'listed' : pendingListingVisible(listing, proc);
  }).map(listing => publicListing(listing));
  const counts = scope === 'pending' ? {
    all: items.length,
    review: items.filter(item => item.stage === 'review').length,
    ready: items.filter(item => item.stage === 'ready').length,
    running: items.filter(item => LISTING_BUSY.includes(item.stage)).length,
    failed: items.filter(item => item.stage === 'failed').length,
  } : { all: items.length };
  if (keyword) {
    items = items.filter(item => [item.title, item.source_title, item.source_product_id, ...item.vendor_codes, ...item.nm_ids.map(String)]
      .some(text => String(text || '').toLowerCase().includes(keyword)));
  }
  const timeKey = scope === 'listed' ? 'listed_at' : 'updated_at';
  items.sort((a, b) => String(b[timeKey]).localeCompare(String(a[timeKey])));
  return sendJson(res, 200, { success: true, data: { items, counts } });
}

async function handleGetListing(req, res, id) {
  return sendJson(res, 200, { success: true, data: publicListing(requireListing(id), { detail: true }) });
}

function optionalText(value, label, max) {
  if (value === null) return null;
  if (typeof value !== 'string') throw httpError(400, `${label}格式不对`);
  if (value.length > max) throw httpError(400, `${label}不能超过 ${max} 字符`);
  return value;
}

function optionalInt(value, label, min, max) {
  if (value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) throw httpError(400, `${label}要是 ${min} 到 ${max} 之间的整数`);
  return number;
}

function charcTexts(raw) {
  const result = {};
  for (const [key, value] of Object.entries(plainObject(raw)).slice(0, 300)) {
    if (!/^\d+$/.test(key)) continue;
    const text = String(value ?? '').slice(0, 1000);
    if (text.trim()) result[key] = text;
  }
  return result;
}

function normalizeSubject(raw) {
  if (raw === null) return null;
  const subject = plainObject(raw);
  const id = Number(subject.id);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, '类目编号不正确');
  return { id, name: trimString(subject.name).slice(0, 200), parent_name: trimString(subject.parent_name).slice(0, 200) };
}

async function handleUpdateListing(req, res, id) {
  const listing = requireListing(id);
  if (listing.status !== 'draft' && listing.status !== 'failed') throw httpError(409, '提交中或在售的商品不能再改');
  const body = plainObject(await readJsonBody(req));
  const cardLocked = listing.steps.card === 'done';
  if (cardLocked && ['shop_id', 'subject', 'charcs', 'title', 'description', 'brand'].some(key => key in body)) {
    throw httpError(409, '卡片已经在 WB 创建，类目、特征、标题这些要去 WB 后台改');
  }

  if ('shop_id' in body) {
    const shopId = body.shop_id ? String(body.shop_id) : null;
    if (shopId && !loadDb().shops.some(shop => shop.id === shopId)) throw httpError(400, '店铺不存在');
    listing.shop_id = shopId;
  }
  if ('subject' in body) {
    const subject = normalizeSubject(body.subject);
    if (!subject || !listing.subject || subject.id !== listing.subject.id) {
      listing.charcs = {};
      listing.variants.forEach(record => { record.charcs = {}; });
    }
    listing.subject = subject;
  }
  if ('suggestions' in body) {
    listing.suggestions = (Array.isArray(body.suggestions) ? body.suggestions : []).slice(0, 5).map(item => ({
      ...normalizeSubject(item), reason: trimString(plainObject(item).reason).slice(0, 300),
    }));
  }
  if ('charcs' in body) listing.charcs = charcTexts(body.charcs);
  if ('title' in body) listing.title = optionalText(body.title, '标题', 200);
  if ('description' in body) listing.description = optionalText(body.description, '描述', 6000);
  if ('brand' in body) listing.brand = optionalText(body.brand, '品牌', 100);
  if ('variants' in body) {
    for (const raw of (Array.isArray(body.variants) ? body.variants : []).slice(0, 100)) {
      const patch = plainObject(raw);
      const key = trimString(patch.key);
      if (!key) continue;
      const record = variantRecord(listing, key);
      if (cardLocked && ('vendor_code' in patch || 'charcs' in patch)) throw httpError(409, '卡片已经在 WB 创建，货号和特征要去 WB 后台改');
      if ('vendor_code' in patch) {
        const code = patch.vendor_code === null ? null : trimString(optionalText(patch.vendor_code, '货号', LISTING_VENDOR_MAX));
        record.vendor_code = code;
      }
      if ('price' in patch) {
        const price = patch.price === null || patch.price === '' ? null : Number(patch.price);
        if (price !== null && !(Number.isFinite(price) && price > 0)) throw httpError(400, '售价要是大于 0 的数字');
        record.price = price;
      }
      if ('discount' in patch) record.discount = optionalInt(patch.discount, '折扣', 0, 95);
      if ('stock' in patch) record.stock = optionalInt(patch.stock, '库存', 0, 100_000);
      if ('charcs' in patch) record.charcs = charcTexts(patch.charcs);
    }
  }
  listing.updated_at = new Date().toISOString();
  persistDb();
  return sendJson(res, 200, { success: true, data: publicListing(listing, { detail: true }) });
}

/** 类目特征和要用到的字典都拉到缓存里，检查清单和提交都只读缓存。 */
async function ensureSubjectData(token, subjectId) {
  const list = await wb.charcs(token, subjectId);
  let hasTnved = false;
  const charcs = list.filter(charc => {
    if (!fillableCharc(charc)) return false;
    if (wb.dictKindOf(charc.name) === 'tnved') {
      if (hasTnved) return false;
      hasTnved = true;
    }
    return true;
  }).map(charc => ({ ...charc, dict: wb.dictKindOf(charc.name) }));
  const dicts = {};
  for (const kind of [...new Set(charcs.map(charc => charc.dict).filter(Boolean))]) {
    dicts[kind] = await wb.dictionary(token, kind, subjectId);
  }
  const tnved = charcs.some(charc => charc.dict === 'tnved') ? await wb.tnvedInfo(token, subjectId) : [];
  return { subject_id: subjectId, charcs, dicts, tnved };
}

function buildListingPayload(listing, view) {
  const charcs = usableCharcs(listing.subject.id) || [];
  const common = charcs.filter(charc => !charc.variable);
  const variable = charcs.filter(charc => charc.variable);
  // 字典项按 WB 字典里的原样写法提交（大小写不同也算同一个值）
  const toValue = (charc, text) => {
    const value = charcValue(charc, text);
    const kind = Array.isArray(value) ? wb.dictKindOf(charc.name) : '';
    const dict = kind ? wb.peekDictionary(kind, listing.subject.id) : null;
    if (!dict) return value;
    const canon = new Map(dict.map(item => [item.toLowerCase(), item]));
    return value.map(item => canon.get(item.toLowerCase()) || item);
  };
  const commonValues = common.map(charc => ({ id: charc.id, value: toValue(charc, listing.charcs[charc.id]) }))
    .filter(item => item.value !== undefined);
  const cm = value => Math.max(1, ceilClean(value));
  return {
    subject_id: listing.subject.id,
    merged: view.variants.length > 1 && variable.length > 0,
    title: view.title.trim(),
    description: view.description.trim(),
    brand: view.brand.trim(),
    warehouse_id: view.defaults.warehouse_id,
    images: view.images.map(image => image.file).slice(0, WB_CARD_IMAGE_MAX),
    variants: view.variants.map(variant => ({
      key: variant.key,
      name: variant.name,
      vendor_code: trimString(variant.vendor_code),
      list_price: variant.list_price,
      discount: variant.wb_discount,
      final_price: variant.final_price,
      stock: variant.stock,
      dimensions: {
        length: cm(variant.length_cm), width: cm(variant.width_cm), height: cm(variant.height_cm),
        weightBrutto: Math.round(variant.weight_kg * 1000) / 1000,
      },
      characteristics: [
        ...commonValues,
        ...variable.map(charc => ({ id: charc.id, value: toValue(charc, variant.charcs[charc.id]) })).filter(item => item.value !== undefined),
      ],
    })),
  };
}

async function prepareSubmit(listing) {
  if (LISTING_BUSY.includes(listing.status)) throw httpError(409, '已经在提交了');
  if (listing.status === 'listed') throw httpError(409, '已经上架了');
  const view = listingView(listing);
  if (listing.subject && view.shop) await wbCall(() => ensureSubjectData(view.shop.token, listing.subject.id));
  const problems = listingProblems(listing, view);
  if (problems.length) throw httpError(400, `还不能提交：${problems.slice(0, 5).join('；')}`);

  if (listing.steps.card === 'done' && listing.payload) {
    // 卡片已建好，只把还没成功的价格、折扣、库存换成最新值
    const byKey = new Map(view.variants.map(variant => [variant.key, variant]));
    listing.payload.variants.forEach(item => {
      const variant = byKey.get(item.key);
      if (variant) {
        Object.assign(item, { list_price: variant.list_price, discount: variant.wb_discount, final_price: variant.final_price, stock: variant.stock });
      }
    });
    listing.payload.warehouse_id = view.defaults.warehouse_id;
  } else {
    listing.payload = buildListingPayload(listing, view);
  }
  listing.shop_id = view.shop.id;
  for (const [key] of LISTING_STEPS) if (listing.steps[key] === 'error') delete listing.steps[key];
  if (listing.steps.price_check !== 'done') {
    // 价格没核对通过：按最新的价格和折扣重新发一次，重试次数从头算
    delete listing.steps.prices;
    listing.price_task = null;
  }
  const now = new Date().toISOString();
  Object.assign(listing, { status: 'submitting', error: '', errors: [], note: '', submitted_at: now, updated_at: now, next_check_at: null });
}

async function handleSubmitListing(req, res, id) {
  const listing = requireListing(id);
  await prepareSubmit(listing);
  persistDb();
  kickListings([listing.id]);
  return sendJson(res, 200, { success: true, data: publicListing(listing, { detail: true }) });
}

/**
 * 重新提交已上架的商品：回退到 draft，保留建卡/条码/商品号，
 * 重新跑图片上传 + 价格 + 库存 + 价格核对。用于改图、改价后推送到 WB。
 */
async function handleResubmitListing(req, res, id) {
  const listing = requireListing(id);
  if (listing.status !== 'listed' && listing.status !== 'failed') {
    throw httpError(409, '只有在售或失败的商品才能重新提交');
  }
  // 保留建卡三步（barcodes / card / nm），重置后续步骤
  for (const key of ['media', 'prices', 'stocks', 'price_check']) delete listing.steps[key];
  listing.price_task = null;
  // 重新用最新的加工数据构建 payload（图片、价格可能已改）
  const view = listingView(listing);
  if (listing.subject && view.shop) await wbCall(() => ensureSubjectData(view.shop.token, listing.subject.id));
  const byKey = new Map(view.variants.map(variant => [variant.key, variant]));
  listing.payload.variants.forEach(item => {
    const variant = byKey.get(item.key);
    if (variant) {
      Object.assign(item, { list_price: variant.list_price, discount: variant.wb_discount, final_price: variant.final_price, stock: variant.stock });
    }
  });
  listing.payload.images = view.images.map(image => image.file).slice(0, WB_CARD_IMAGE_MAX);
  listing.payload.warehouse_id = view.defaults.warehouse_id;
  // 重置图片上传进度（photos 计数清零，让 media runner 从头传）
  for (const variant of listing.payload.variants) {
    const record = variantRecord(listing, variant.key);
    record.photos = 0;
  }
  const now = new Date().toISOString();
  Object.assign(listing, { status: 'submitting', error: '', errors: [], note: '重新提交：更新图片和价格', submitted_at: now, updated_at: now, next_check_at: null });
  persistDb();
  kickListings([listing.id]);
  return sendJson(res, 200, { success: true, data: publicListing(listing, { detail: true }) });
}

async function handleSubmitListings(req, res) {
  const body = plainObject(await readJsonBody(req));
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 200);
  const queued = [];
  const skipped = [];
  for (const id of ids) {
    const listing = findListing(id);
    if (!listing) {
      skipped.push({ id, reason: '记录不存在' });
      continue;
    }
    try {
      await prepareSubmit(listing);
      queued.push(id);
    } catch (error) {
      skipped.push({ id, reason: error.message });
    }
  }
  persistDb();
  kickListings(queued);
  return sendJson(res, 200, { success: true, data: { queued: queued.length, skipped } });
}

/* ---------- 后台提交流水线：一步步推进，需要等 WB 时挂起，下次检查接着做 ---------- */

function listingStepError(message, errors = []) {
  return Object.assign(new Error(message), { listingErrors: errors });
}

function inSyncGrace(listing) {
  return Date.now() - Date.parse(listing.card_at || listing.submitted_at) < LISTING_SYNC_GRACE_MS;
}

function withinSyncGrace(listing, error) {
  return error instanceof wb.WbError && error.status !== 401 && error.status !== 403 && inSyncGrace(listing);
}

function listingPriceTargets(payload, runtime) {
  return payload.variants.map(variant => ({ nm_id: runtime(variant.key).nm_id, price: variant.list_price, discount: variant.discount }));
}

const LISTING_RUNNERS = {
  async barcodes(listing, { token, payload, runtime }) {
    const missing = payload.variants.filter(variant => !runtime(variant.key).barcode);
    if (!missing.length) return;
    const codes = await wb.barcodes(token, missing.length);
    missing.forEach((variant, index) => { runtime(variant.key).barcode = codes[index]; });
  },

  async card(listing, { token, payload, runtime }) {
    const variants = payload.variants.map(variant => ({
      vendorCode: variant.vendor_code,
      title: payload.title,
      description: payload.description,
      ...(payload.brand ? { brand: payload.brand } : {}),
      dimensions: variant.dimensions,
      characteristics: variant.characteristics,
      // 建卡时按售价建：之后改成「原价 + 折扣」时折后价基本不变，不会因降价过猛进价格隔离区
      sizes: [{ price: ceilClean(variant.final_price ?? (variant.list_price * (100 - variant.discount)) / 100), skus: [runtime(variant.key).barcode] }],
    }));
    const cards = payload.merged
      ? [{ subjectID: payload.subject_id, variants }]
      : variants.map(variant => ({ subjectID: payload.subject_id, variants: [variant] }));
    try {
      await wb.uploadCards(token, cards);
    } catch (error) {
      // 货号已被占用：多半是上次已经建好、只是没来得及记下来，直接去找这张卡
      if (!(error instanceof wb.WbError && /vendor code is used in other cards/i.test(error.message))) throw error;
    }
    listing.card_at = new Date().toISOString();
  },

  async nm(listing, { token, payload, runtime }) {
    for (const variant of payload.variants) {
      const record = runtime(variant.key);
      if (record.nm_id && record.chrt_id) continue;
      const cards = await wb.findCards(token, variant.vendor_code);
      const card = cards.find(item => String(item.vendorCode || '').toLowerCase() === variant.vendor_code.toLowerCase());
      if (!card) continue;
      const size = (card.sizes || [])[0];
      Object.assign(record, { nm_id: card.nmID, imt_id: card.imtID || null, chrt_id: size ? size.chrtID : null });
    }
    if (payload.variants.every(variant => runtime(variant.key).nm_id && runtime(variant.key).chrt_id)) return 'done';
    // 只认这次建卡之后、且比上次已报过的更新的错误批次（留 1 分钟容忍本机和 WB 的时钟差）
    const since = Math.max(Date.parse(listing.card_at) - 60 * 1000, listing.card_error_at || 0);
    const errors = await wb.cardErrors(token, since);
    const hits = payload.variants.filter(variant => errors[variant.vendor_code]);
    const ours = hits.flatMap(variant => errors[variant.vendor_code].messages.map(text => `${variant.name}（${variant.vendor_code}）：${text}`));
    if (ours.length) {
      listing.card_error_at = Math.max(...hits.map(variant => errors[variant.vendor_code].at));
      listing.steps.card = 'error';
      throw listingStepError('WB 没通过这张卡片，按下面的原因改好后重新提交', ours);
    }
    if (Date.now() - Date.parse(listing.card_at) > LISTING_CARD_TIMEOUT_MS) {
      throw listingStepError('WB 3 小时内都没生成商品，去 WB 后台的「草稿」里看看');
    }
    return 'wait';
  },

  async media(listing, { token, payload, runtime, proc }) {
    for (const variant of payload.variants) {
      const record = runtime(variant.key);
      const files = (payload.images || []).slice(0, WB_CARD_IMAGE_MAX);
      for (let index = record.photos || 0; index < files.length; index += 1) {
        const file = files[index];
        let buffer;
        try {
          buffer = await fsp.readFile(path.join(processDir(proc), file));
        } catch (_) {
          throw listingStepError(`套图文件不见了：${file}，回加工页重新生成后再提交`);
        }
        const ext = path.extname(file).slice(1).toLowerCase();
        await wb.uploadMedia(token, record.nm_id, index + 1, buffer, COLLECT_IMAGE_MIME[ext] || 'image/png', file);
        record.photos = index + 1;
        persistDb();
      }
    }
  },

  async prices(listing, { token, payload, runtime }) {
    try {
      const ids = await wb.setPrices(token, listingPriceTargets(payload, runtime).map(target => ({
        nmID: target.nm_id, price: target.price, discount: target.discount,
      })));
      const attempt = ((listing.price_task && listing.price_task.attempt) || 0) + 1;
      listing.price_task = { ids, at: new Date().toISOString(), attempt };
    } catch (error) {
      if (withinSyncGrace(listing, error)) {
        listing.note = `WB 还在同步新卡片，价格稍后再设：${error.message}`;
        return 'wait';
      }
      throw error;
    }
  },

  async stocks(listing, { token, payload, runtime }) {
    try {
      await wb.setStocks(token, payload.warehouse_id, payload.variants.map(variant => ({
        chrtId: runtime(variant.key).chrt_id, amount: variant.stock,
      })));
    } catch (error) {
      if (withinSyncGrace(listing, error)) {
        listing.note = `WB 还在同步新卡片，库存稍后再设：${error.message}`;
        return 'wait';
      }
      throw error;
    }
  },

  async price_check(listing, context) {
    const { token, payload, runtime } = context;
    if (!listing.price_task) {
      await LISTING_RUNNERS.prices(listing, context);
      return 'wait';
    }
    const result = await checkPriceTask(token, listingPriceTargets(payload, runtime), listing.price_task);
    if (!result.failed.length) {
      if (!result.waiting.length) return;
      listing.note = 'WB 正在处理价格和折扣，处理完会自动核对';
      return 'wait';
    }
    const label = nmId => {
      const variant = payload.variants.find(item => runtime(item.key).nm_id === nmId);
      return variant ? `${variant.name}（${variant.vendor_code}）` : `商品 ${nmId}`;
    };
    const lines = result.failed.map(item => `${label(item.nm_id)}：${item.reason}`);
    const attempt = listing.price_task.attempt || 1;
    const retry = !result.failed.some(item => item.quarantine)
      && attempt < PRICE_RETRIES_MAX && (attempt < PRICE_RETRIES || inSyncGrace(listing));
    if (retry) {
      listing.note = `价格没生效，正在第 ${attempt + 1} 次重发：${lines[0]}`;
      await LISTING_RUNNERS.prices(listing, context);
      return 'wait';
    }
    throw listingStepError('商品已经在 WB 上了，但价格和折扣没改成功，买家看到的还是旧价。按下面的原因处理后点「重新提交」，只会重新设价格', lines);
  },
};

async function advanceListing(listing) {
  const shop = loadDb().shops.find(item => item.id === listing.shop_id);
  const proc = findProcess(listing.process_id);
  const payload = listing.payload;
  const stamp = () => { listing.updated_at = new Date().toISOString(); };
  const fail = (step, message, errors = []) => {
    if (step) listing.steps[step] = 'error';
    Object.assign(listing, { status: 'failed', error: message, errors: errors.slice(0, 30), next_check_at: null });
    stamp();
    persistDb();
    log(`上架失败 ${listing.id}：${message}`);
  };
  if (!shop) return fail(null, '店铺已删除，选别的店铺后重新提交');
  if (!proc || !payload) return fail(null, '加工记录已删除');

  const context = { shop, token: shop.token, proc, payload, runtime: key => variantRecord(listing, key) };
  let step = '';
  try {
    for (const [key] of LISTING_STEPS) {
      step = key;
      if (listing.steps[key] === 'done') continue;
      const outcome = await LISTING_RUNNERS[key](listing, context);
      if (outcome === 'wait') {
        Object.assign(listing, { status: 'waiting', next_check_at: new Date(Date.now() + LISTING_TICK_MS).toISOString() });
        stamp();
        persistDb();
        return;
      }
      listing.steps[key] = 'done';
      listing.note = '';
      stamp();
      persistDb();
    }
    Object.assign(listing, { status: 'listed', listed_at: new Date().toISOString(), error: '', errors: [], note: '', next_check_at: null });
    stamp();
    persistDb();
    log(`上架完成 ${listing.id}：${payload.variants.map(variant => variant.vendor_code).join(', ')}`);
  } catch (error) {
    if (error instanceof wb.WbError && error.retryable) {
      Object.assign(listing, { status: 'waiting', note: error.message, next_check_at: new Date(Date.now() + 2 * LISTING_TICK_MS).toISOString() });
      stamp();
      persistDb();
      return;
    }
    fail(step, error.message || '提交失败', error.listingErrors || []);
  }
}

const listingQueue = new Set();
let listingRunning = false;

function kickListings(ids) {
  ids.forEach(id => listingQueue.add(id));
  if (listingRunning) return;
  listingRunning = true;
  (async () => {
    try {
      while (listingQueue.size) {
        const [id] = listingQueue;
        listingQueue.delete(id);
        const listing = findListing(id);
        if (listing && LISTING_BUSY.includes(listing.status)) await advanceListing(listing);
      }
    } finally {
      listingRunning = false;
    }
  })().catch(error => log('上架任务异常:', error?.stack || error?.message || error));
}

function listingTick() {
  const now = Date.now();
  const due = loadDb().listings.filter(listing => listing.status === 'submitting'
    || (listing.status === 'waiting' && (!listing.next_check_at || Date.parse(listing.next_check_at) <= now)));
  if (due.length) kickListings(due.map(listing => listing.id));
}

/* ---------- WB 类目目录（任一已绑定店铺的令牌都能读） ---------- */

function catalogShop(url) {
  const shops = loadDb().shops;
  const id = trimString(url.searchParams.get('shop'));
  const shop = (id && shops.find(item => item.id === id))
    || shops.find(item => item.status === 'valid') || shops.find(item => item.status !== 'invalid') || shops[0];
  if (!shop) throw httpError(400, '先在店铺页绑定 WB 店铺，才能读取 WB 类目');
  return shop;
}

async function handleWbParents(req, res, url) {
  const shop = catalogShop(url);
  const items = await wbCall(() => wb.parents(shop.token));
  return sendJson(res, 200, { success: true, data: { items } });
}

async function handleWbSubjects(req, res, url) {
  const shop = catalogShop(url);
  const all = await wbCall(() => wb.subjects(shop.token));
  const query = trimString(url.searchParams.get('q')).toLowerCase();
  const parentIds = new Set(trimString(url.searchParams.get('parents')).split(',').map(Number).filter(Boolean));
  const limit = Math.min(1500, Math.max(1, Number(url.searchParams.get('limit')) || 50));
  // hint=俄文标题：按标题里的词干（前 5 个字母）补一批候选，给 AI 挑类目用
  const stems = trimString(url.searchParams.get('hint')).toLowerCase().split(/[^a-zа-яё0-9]+/i)
    .filter(word => word.length >= 4).map(word => word.slice(0, 5));
  let items = all;
  if (parentIds.size) items = items.filter(item => parentIds.has(item.parent_id));
  if (query) {
    const words = query.split(/\s+/).filter(Boolean);
    items = items.filter(item => words.every(word => `${item.name} ${item.parent_name}`.toLowerCase().includes(word)));
    items.sort((a, b) => Number(!a.name.toLowerCase().startsWith(query)) - Number(!b.name.toLowerCase().startsWith(query)));
  }
  if (stems.length) {
    const hinted = all.filter(item => stems.some(stem => item.name.toLowerCase().includes(stem)));
    if (!parentIds.size && !query) items = hinted;
    else {
      const first = new Set(hinted.slice(0, 60).map(item => item.id));
      items = [...hinted.slice(0, 60), ...items.filter(item => !first.has(item.id))];
    }
  }
  return sendJson(res, 200, { success: true, data: { items: items.slice(0, limit), total: items.length } });
}

async function handleWbCharcs(req, res, url, subjectId) {
  const shop = catalogShop(url);
  const data = await wbCall(() => ensureSubjectData(shop.token, Number(subjectId)));
  return sendJson(res, 200, { success: true, data });
}

/* ------------------------------------------------------------------ */
/* 在线商品（WB 店铺里已有的卡片，从 WB 同步到本地）                     */
/* ------------------------------------------------------------------ */

const ONLINE_PAGE_SIZES = [20, 50, 100];
const ONLINE_PHOTO_MIN = 5;
const ONLINE_TITLE_MIN = 25;
const ONLINE_IDS_MAX = 1000;

const ONLINE_TABS = {
  all: item => !item.draft && !item.trashed_at,
  ready: item => !item.draft && !item.trashed_at && item.final_price > 0 && item.stock > 0,
  improve: item => !item.draft && !item.trashed_at && onlineImprove(item).length > 0,
  draft: item => item.draft,
  trash: item => !item.draft && Boolean(item.trashed_at),
  nostock: item => !item.draft && !item.trashed_at && item.stock === 0,
};

function onlineImprove(item) {
  const reasons = [];
  if (!item.dims_valid) reasons.push('WB 判长宽高不合格，点「编辑」改成带包装的实测尺寸');
  if (item.photo_count < ONLINE_PHOTO_MIN) reasons.push(`图片只有 ${item.photo_count} 张，建议至少 ${ONLINE_PHOTO_MIN} 张`);
  if (!item.weight_g) reasons.push('没有重量');
  if (String(item.title || '').length < ONLINE_TITLE_MIN) reasons.push('标题太短，搜索词不够');
  return reasons;
}

/** 货号 → 加工规格的采购价和头程参数。已提交的用货号，还没提交的用采集商品号，货盘两边都能对上。 */
function onlineCostIndex() {
  const map = new Map();
  const put = (key, cost) => {
    const code = String(key || '').trim().toLowerCase();
    if (code && !map.has(code)) map.set(code, cost);
  };
  const store = loadDb();
  for (const proc of store.processes) {
    const skus = proc.pricing && Array.isArray(proc.pricing.skus) ? proc.pricing.skus : [];
    const collect = findCollect(proc.collect_id);
    const offerId = String((collect && collect.source_product_id) || proc.source_product_id || '').trim();
    const costOf = (sku) => ({
      cost: sku.cost,
      length_cm: sku.length_cm,
      width_cm: sku.width_cm,
      height_cm: sku.height_cm,
      weight_kg: sku.weight_kg,
      commission_percent: sku.commission_percent,
      mode: proc.pricing.mode,
      cel_channel: proc.pricing.cel_channel,
      haul_channel: proc.pricing.haul_channel,
      haul_tier: proc.pricing.haul_tier,
      haul_override: proc.pricing.haul_override,
    });
    skus.forEach((sku, index) => {
      if (!offerId) return;
      put(skus.length > 1 ? `${offerId}-${index + 1}` : offerId, costOf(sku));
    });
    const listing = store.listings.find(item => item.process_id === proc.id);
    if (!listing) continue;
    const variants = [
      ...(Array.isArray(listing.variants) ? listing.variants : []),
      ...(listing.payload && Array.isArray(listing.payload.variants) ? listing.payload.variants : []),
    ];
    variants.forEach((variant, index) => {
      const found = variant.key ? skus.findIndex((sku, i) => listingSkuKey(sku, i) === variant.key) : -1;
      const sku = skus[found >= 0 ? found : index];
      if (sku) put(variant.vendor_code, costOf(sku));
    });
  }
  return map;
}

/** 货号 → 上架记录，用来带出 1688 原链接（草稿没有标题和图时也拿这里的）。 */

function onlineLinks() {
  const map = new Map();
  for (const listing of loadDb().listings) {
    if (!listing.payload) continue;
    const proc = findProcess(listing.process_id);
    const collect = proc ? findCollect(proc.collect_id) : null;
    const cover = proc ? proc.images.slots.find(slot => slot.file) : null;
    for (const variant of listing.payload.variants) {
      map.set(variant.vendor_code.toLowerCase(), {
        listing_id: listing.id,
        source_url: collect ? collect.source_url : '',
        title: listing.payload.title,
        cover: cover ? processImageSrc(proc, cover) : '',
      });
    }
  }
  return map;
}

function onlineFromCard(shop, card, prev, links, trashed) {
  const base = prev || {};
  const photos = Array.isArray(card.photos) ? card.photos : [];
  const sizes = Array.isArray(card.sizes) ? card.sizes : [];
  const dims = plainObject(card.dimensions);
  const link = links.get(String(card.vendorCode || '').toLowerCase());
  const first = photos[0] || {};
  return {
    ...base,
    id: base.id || newId(),
    shop_id: shop.id,
    draft: false,
    nm_id: card.nmID,
    imt_id: card.imtID ?? base.imt_id ?? null,
    vendor_code: String(card.vendorCode || ''),
    subject_id: card.subjectID || base.subject_id || null,
    subject_name: card.subjectName || base.subject_name || '',
    brand: card.brand ?? base.brand ?? '',
    title: card.title ?? base.title ?? (link ? link.title : ''),
    photo: first.c246x328 || first.tm || first.big || base.photo || '',
    photo_count: photos.length || (trashed ? base.photo_count || 0 : 0),
    weight_g: Number(dims.weightBrutto) > 0 ? Math.round(Number(dims.weightBrutto) * 1000) : null,
    dims: { length: Number(dims.length) || null, width: Number(dims.width) || null, height: Number(dims.height) || null },
    dims_valid: dims.isValid !== false,
    dims_error: base.dims_pending ? base.dims_error || '' : '',
    chrt_ids: sizes.map(size => size.chrtID).filter(Boolean),
    barcodes: sizes.flatMap(size => size.skus || []).map(String),
    errors: [],
    wb_created_at: card.createdAt || base.wb_created_at || null,
    wb_updated_at: card.updatedAt || card.trashedAt || base.wb_updated_at || null,
    trashed_at: trashed ? card.trashedAt || base.trashed_at || new Date().toISOString() : null,
    currency: base.currency || shop.currency,
    stock: base.stock ?? null,
    source_url: base.source_url || (link ? link.source_url : '') || '',
    listing_id: base.listing_id || (link ? link.listing_id : null),
    synced_at: new Date().toISOString(),
  };
}

function onlineDraft(shop, vendorCode, info, prev, links) {
  const base = prev || {};
  const link = links.get(vendorCode.toLowerCase());
  return {
    id: base.id || newId(),
    shop_id: shop.id,
    draft: true,
    nm_id: null,
    imt_id: null,
    vendor_code: vendorCode,
    subject_id: null,
    subject_name: info.subject || base.subject_name || '',
    brand: '',
    title: link ? link.title : base.title || '',
    photo: '',
    cover: link ? link.cover : base.cover || '',
    photo_count: 0,
    weight_g: null,
    dims: { length: null, width: null, height: null },
    dims_valid: true,
    chrt_ids: [],
    barcodes: [],
    errors: info.messages,
    wb_created_at: null,
    wb_updated_at: info.at ? new Date(info.at).toISOString() : null,
    trashed_at: null,
    price: null, final_price: null, discount: null, currency: shop.currency, stock: null,
    source_url: base.source_url || (link ? link.source_url : '') || '',
    listing_id: base.listing_id || (link ? link.listing_id : null),
    synced_at: new Date().toISOString(),
  };
}

const onlineSync = { running: false, mode: '', text: '', error: '', summary: '', started_at: null, finished_at: null };

function onlineSyncState() {
  return {
    ...onlineSync,
    shops: loadDb().shops.map(shop => ({ id: shop.id, name: shop.name, at: plainObject(shop.online_sync).at || null })),
  };
}

/** 同步一个店铺：all=全量（含回收站、草稿箱，删掉 WB 上已没有的），new=从上次游标起的新卡和改过的卡，selected=指定商品。 */
async function syncShopOnline(shop, mode, nmIds, report, warnings) {
  const store = loadDb();
  const token = shop.token;
  const links = onlineLinks();
  const state = { ...plainObject(shop.online_sync) };
  const full = mode === 'all' || (mode === 'new' && !state.cursor);
  const byNm = new Map(store.online.filter(item => item.shop_id === shop.id && item.nm_id).map(item => [item.nm_id, item]));
  const touched = new Map();
  const upsert = (card, trashed) => {
    const prev = byNm.get(card.nmID);
    const next = onlineFromCard(shop, card, prev, links, trashed);
    if (prev) Object.assign(prev, next);
    else {
      store.online.push(next);
      byNm.set(card.nmID, next);
    }
    touched.set(card.nmID, byNm.get(card.nmID));
  };

  if (mode === 'selected') {
    for (const [index, nm] of nmIds.entries()) {
      report(`${shop.name}：刷新卡片 ${index + 1}/${nmIds.length}`);
      const card = (await wb.findCards(token, String(nm))).find(item => item.nmID === nm);
      if (card) upsert(card, false);
      else if (byNm.has(nm)) touched.set(nm, byNm.get(nm));
    }
  } else {
    const { cards, cursor } = await wb.listCards(token, full ? null : state.cursor, count => report(`${shop.name}：读取卡片 ${count} 张`));
    cards.forEach(card => upsert(card, false));
    if (cursor) state.cursor = cursor;
    if (full) {
      const trash = await wb.listTrash(token, count => report(`${shop.name}：读取回收站 ${count} 张`));
      trash.forEach(card => upsert(card, true));
      store.online = store.online.filter(item => item.shop_id !== shop.id || item.draft || touched.has(item.nm_id));
    }
    report(`${shop.name}：读取草稿箱`);
    try {
      const errors = await wb.cardErrors(token);
      const live = new Set(store.online.filter(item => item.shop_id === shop.id && !item.draft).map(item => item.vendor_code.toLowerCase()));
      const old = new Map(store.online.filter(item => item.shop_id === shop.id && item.draft).map(item => [item.vendor_code.toLowerCase(), item]));
      store.online = store.online.filter(item => !(item.shop_id === shop.id && item.draft));
      for (const [code, info] of Object.entries(errors)) {
        if (!live.has(code.toLowerCase())) store.online.push(onlineDraft(shop, code, info, old.get(code.toLowerCase()), links));
      }
    } catch (error) {
      warnings.push(`${shop.name} 草稿箱没读到：${error.message}`);
    }
  }

  const items = [...touched.values()];
  if (items.length) {
    report(`${shop.name}：读取价格`);
    try {
      const goods = await wb.listPrices(token, full ? null : items.map(item => item.nm_id));
      const prices = new Map(goods.map(good => [good.nm_id, good]));
      for (const item of items) {
        const good = prices.get(item.nm_id);
        if (good) {
          Object.assign(item, { price: good.price, final_price: good.final_price, discount: good.discount, currency: good.currency || item.currency });
          if (!item.price_pending) item.price_error = '';
        } else if (full) Object.assign(item, { price: null, final_price: null, discount: null });
      }
    } catch (error) {
      warnings.push(`${shop.name} 价格没读到：${error.message}`);
    }
    const warehouseId = shopListing(shop).warehouse_id;
    if (!warehouseId) warnings.push(`${shop.name} 还没选 FBS 仓库，库存没读（店铺页 → 上架设置）`);
    else {
      report(`${shop.name}：读取库存`);
      try {
        const stocks = await wb.getStocks(token, warehouseId, items.filter(item => !item.trashed_at).flatMap(item => item.chrt_ids));
        for (const item of items) {
          if (!item.trashed_at) item.stock = item.chrt_ids.reduce((sum, chrtId) => sum + (stocks[chrtId] || 0), 0);
        }
      } catch (error) {
        warnings.push(`${shop.name} 库存没读到：${error.message}`);
      }
    }
  }

  state.at = new Date().toISOString();
  shop.online_sync = state;
  persistDb();
  return items.length;
}

async function handleOnlineSync(req, res) {
  if (onlineSync.running) throw httpError(409, '正在同步，等这次做完再点');
  const body = plainObject(await readJsonBody(req));
  const mode = ['all', 'new', 'selected'].includes(body.mode) ? body.mode : 'all';
  const shops = loadDb().shops;
  const groups = new Map();
  let targets;
  if (mode === 'selected') {
    const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, ONLINE_IDS_MAX);
    for (const id of ids) {
      const item = findOnline(id);
      if (!item || !item.nm_id) continue;
      if (!groups.has(item.shop_id)) groups.set(item.shop_id, []);
      groups.get(item.shop_id).push(item.nm_id);
    }
    if (!groups.size) throw httpError(400, '先勾选要同步的商品（草稿箱里的不用同步）');
    targets = shops.filter(shop => groups.has(shop.id));
  } else {
    const shopId = trimString(body.shop_id);
    targets = shopId ? shops.filter(shop => shop.id === shopId) : shops;
  }
  if (!targets.length) throw httpError(400, '先在店铺页绑定 WB 店铺');

  Object.assign(onlineSync, {
    running: true, mode, text: '准备同步…', error: '', summary: '', started_at: new Date().toISOString(), finished_at: null,
  });
  (async () => {
    let count = 0;
    const warnings = [];
    for (const shop of targets) {
      try {
        count += await syncShopOnline(shop, mode, groups.get(shop.id) || [], text => { onlineSync.text = text; }, warnings);
      } catch (error) {
        warnings.push(`${shop.name}：${error.message}`);
        log(`同步在线商品失败（${shop.name}）：${error.message}`);
      }
    }
    Object.assign(onlineSync, {
      running: false, text: '', finished_at: new Date().toISOString(),
      summary: `同步了 ${count} 个商品`, error: warnings.join('；'),
    });
  })().catch(error => {
    Object.assign(onlineSync, { running: false, text: '', finished_at: new Date().toISOString(), error: error.message });
  });
  return sendJson(res, 200, { success: true, data: onlineSyncState() });
}

function findOnline(id) {
  return loadDb().online.find(item => item.id === id) || null;
}

function publicOnline(item, shops, groups, costs = onlineCostIndex()) {
  const shop = shops.get(item.shop_id);
  const listing = shop ? shopListing(shop) : null;
  return {
    id: item.id,
    shop: shop ? { id: shop.id, name: shop.name } : null,
    draft: item.draft,
    nm_id: item.nm_id,
    vendor_code: item.vendor_code,
    subject_name: item.subject_name,
    brand: item.brand,
    title: item.title,
    photo: item.photo,
    cover: item.cover || '',
    photo_count: item.photo_count,
    merged: item.imt_id && !item.trashed_at ? groups.get(`${item.shop_id}:${item.imt_id}`) || 1 : 1,
    weight_g: item.weight_g,
    dims: item.dims,
    dims_valid: item.dims_valid !== false,
    dims_pending: item.dims_pending
      ? { length: item.dims_pending.length, width: item.dims_pending.width, height: item.dims_pending.height, weight_g: item.dims_pending.weight_g }
      : null,
    dims_error: item.dims_error || '',
    price: item.price,
    margin: onlineSaleMargin(
      lookupOnlineCost(costs, item.vendor_code),
      item.final_price,
      item.currency,
      getProcessSettings().pricing,
    ),
    final_price: item.final_price,
    discount: item.discount,
    price_pending: item.price_pending
      ? { price: item.price_pending.price, final_price: item.price_pending.final_price, discount: item.price_pending.discount }
      : null,
    price_error: item.price_error || '',
    currency: item.currency,
    stock: item.stock,
    has_warehouse: Boolean(listing && listing.warehouse_id),
    source_url: item.source_url,
    listing_id: item.listing_id,
    errors: item.errors || [],
    improve: item.draft || item.trashed_at ? [] : onlineImprove(item),
    wb_created_at: item.wb_created_at,
    wb_updated_at: item.wb_updated_at,
    trashed_at: item.trashed_at,
    synced_at: item.synced_at,
  };
}

function numberParam(url, name) {
  const raw = trimString(url.searchParams.get(name));
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

async function handleListOnline(req, res, url) {
  const store = loadDb();
  const shops = new Map(store.shops.map(shop => [shop.id, shop]));
  const shopId = trimString(url.searchParams.get('shop'));
  const tab = ONLINE_TABS[url.searchParams.get('tab')] ? url.searchParams.get('tab') : 'all';
  const title = trimString(url.searchParams.get('title')).toLowerCase();
  const code = trimString(url.searchParams.get('code')).toLowerCase();
  const priceMin = numberParam(url, 'price_min');
  const priceMax = numberParam(url, 'price_max');
  const weightMin = numberParam(url, 'weight_min');
  const weightMax = numberParam(url, 'weight_max');
  const date = trimString(url.searchParams.get('date'));
  const since = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00`).getTime() : null;
  const size = ONLINE_PAGE_SIZES.includes(Number(url.searchParams.get('size'))) ? Number(url.searchParams.get('size')) : ONLINE_PAGE_SIZES[0];

  const filtered = store.online.filter(item => {
    if (!shops.has(item.shop_id)) return false;
    if (shopId && item.shop_id !== shopId) return false;
    if (title && !String(item.title || '').toLowerCase().includes(title)) return false;
    if (code && !(item.vendor_code.toLowerCase().includes(code) || String(item.nm_id || '') === code || item.barcodes.includes(code))) return false;
    if (priceMin !== null && !(item.final_price >= priceMin)) return false;
    if (priceMax !== null && !(item.final_price <= priceMax)) return false;
    if (weightMin !== null && !(item.weight_g >= weightMin)) return false;
    if (weightMax !== null && !(item.weight_g <= weightMax)) return false;
    if (since !== null && !(Date.parse(item.wb_created_at || item.wb_updated_at) >= since)) return false;
    return true;
  });
  const counts = Object.fromEntries(Object.entries(ONLINE_TABS).map(([key, test]) => [key, filtered.filter(test).length]));
  const list = filtered.filter(ONLINE_TABS[tab])
    .sort((a, b) => String(b.wb_updated_at || '').localeCompare(String(a.wb_updated_at || '')));
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(url.searchParams.get('page')) || 1)));
  const costs = onlineCostIndex();
  const groups = new Map();
  for (const item of store.online) {
    if (item.draft || item.trashed_at || !item.imt_id) continue;
    const key = `${item.shop_id}:${item.imt_id}`;
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  return sendJson(res, 200, {
    success: true,
    data: {
      items: list.slice((page - 1) * size, page * size).map(item => publicOnline(item, shops, groups, costs)),
      total: list.length, page, pages, size, counts,
      sync: onlineSyncState(),
    },
  });
}

async function handleOnlineSyncState(req, res) {
  return sendJson(res, 200, { success: true, data: onlineSyncState() });
}

/* ---------- 改价、改库存、改原产品链接、归档 ---------- */

function onlineTargets(body, test) {
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, ONLINE_IDS_MAX);
  if (!ids.length) throw httpError(400, '先勾选商品');
  const shops = new Map(loadDb().shops.map(shop => [shop.id, shop]));
  const groups = new Map();
  const skipped = [];
  for (const id of ids) {
    const item = findOnline(id);
    if (!item) continue;
    const reason = !shops.has(item.shop_id) ? '店铺已删除' : test(item);
    if (reason) {
      skipped.push({ id, title: item.title || item.vendor_code, reason });
      continue;
    }
    if (!groups.has(item.shop_id)) groups.set(item.shop_id, { shop: shops.get(item.shop_id), items: [] });
    groups.get(item.shop_id).items.push(item);
  }
  return { groups: [...groups.values()], skipped };
}

const liveOnly = item => (item.draft ? '草稿箱里的商品还没建成卡' : item.trashed_at ? '在回收站里，先恢复' : '');

function nextOnlinePrice(item, body) {
  const blank = value => value === null || value === undefined || value === '';
  if (body.mode === 'percent' && !(item.final_price > 0)) return { error: '还没有售价，先同步或用「设为固定售价」' };
  const discount = blank(body.discount) ? item.discount : Number(body.discount);
  if (!Number.isInteger(discount) || discount < 0 || discount > 95) {
    return { error: blank(body.discount) ? '还不知道当前折扣，先同步或填上折扣' : '折扣要是 0 到 95 的整数' };
  }
  let final;
  if (body.mode === 'percent') {
    final = Math.round(item.final_price * (100 + Number(body.percent))) / 100;
  } else {
    final = blank(body.final_price) ? item.final_price : Number(body.final_price);
  }
  if (!(final > 0)) return { error: blank(body.final_price) ? '还没有售价，先同步或填上售价' : '售价要大于 0' };
  return planPrice(final, discount);
}

async function applyOnlinePrices(body) {
  if (body.mode === 'percent') {
    const percent = Number(body.percent);
    if (!Number.isFinite(percent) || percent < -90 || percent > 500 || percent === 0) throw httpError(400, '调整幅度要在 -90% 到 500% 之间，且不能是 0');
  } else if (['', null, undefined].includes(body.final_price) && ['', null, undefined].includes(body.discount)) {
    throw httpError(400, '售价和折扣至少填一个');
  }
  const { groups, skipped } = onlineTargets(body, liveOnly);
  let updated = 0;
  for (const { shop, items } of groups) {
    const plans = [];
    for (const item of items) {
      const plan = nextOnlinePrice(item, body);
      if (plan.error) skipped.push({ id: item.id, title: item.title || item.vendor_code, reason: plan.error });
      else plans.push({ item, plan });
    }
    if (!plans.length) continue;
    try {
      const ids = await wb.setPrices(shop.token, plans.map(({ item, plan }) => ({ nmID: item.nm_id, price: plan.price, discount: plan.discount })));
      const at = new Date().toISOString();
      plans.forEach(({ item, plan }) => { Object.assign(item, { price_pending: { ...plan, ids, at }, price_error: '' }); });
      updated += plans.length;
    } catch (error) {
      plans.forEach(({ item }) => skipped.push({ id: item.id, title: item.title || item.vendor_code, reason: error.message }));
    }
  }
  persistDb();
  if (updated) setTimeout(() => onlinePriceTick().catch(error => log('核对改价异常:', error?.message || error)), 15_000);
  return { updated, skipped };
}

/** 后台核对在线商品的改价：生效了才把本地价格换成 WB 读回的值，没生效就记下原因。 */
let onlinePriceRunning = false;
async function onlinePriceTick() {
  if (onlinePriceRunning) return;
  const store = loadDb();
  const pending = store.online.filter(item => item.price_pending);
  if (!pending.length) return;
  onlinePriceRunning = true;
  try {
    const shops = new Map(store.shops.map(shop => [shop.id, shop]));
    const batches = new Map();
    for (const item of pending) {
      const key = `${item.shop_id}|${item.price_pending.at}|${(item.price_pending.ids || []).join(',')}`;
      if (!batches.has(key)) batches.set(key, { shop: shops.get(item.shop_id), task: item.price_pending, items: [] });
      batches.get(key).items.push(item);
    }
    for (const { shop, task, items } of batches.values()) {
      if (!shop) {
        items.forEach(item => { item.price_pending = null; });
        continue;
      }
      const byNm = new Map(items.map(item => [item.nm_id, item]));
      try {
        const targets = items.map(item => ({ nm_id: item.nm_id, price: item.price_pending.price, discount: item.price_pending.discount }));
        const result = await checkPriceTask(shop.token, targets, task);
        for (const { nm_id: nmId, good } of result.ok) {
          Object.assign(byNm.get(nmId), { price: good.price, final_price: good.final_price, discount: good.discount, price_pending: null, price_error: '' });
        }
        for (const { nm_id: nmId, reason } of result.failed) Object.assign(byNm.get(nmId), { price_pending: null, price_error: reason });
      } catch (error) {
        if (error instanceof wb.WbError && (error.status === 401 || error.status === 403)) {
          items.forEach(item => Object.assign(item, { price_pending: null, price_error: `没法核对改价：${error.message}` }));
        } else {
          log(`核对改价失败（${shop.name}），稍后再试：${error.message}`);
        }
      }
    }
    persistDb();
  } finally {
    onlinePriceRunning = false;
  }
}

// 改尺寸后多久去 WB 读回结果，读不到新尺寸最多等多久
const DIMS_CHECK_DELAY_MS = 20_000;
const DIMS_CHECK_TIMEOUT_MS = 15 * 60 * 1000;

/** 单个商品改长宽高（厘米）和重量（克），写到 WB；返回不能改的原因，成功返回空串。 */
async function applyOnlineDims(item, raw) {
  const blocked = liveOnly(item);
  if (blocked) return blocked;
  const shop = loadDb().shops.find(entry => entry.id === item.shop_id);
  if (!shop) return '店铺已删除';
  const dims = plainObject(raw);
  const sides = ['length', 'width', 'height'].map(key => Number(dims[key]));
  const grams = Number(dims.weight_g);
  if (!sides.every(value => value > 0) || !(grams > 0)) return '长、宽、高和重量都要填大于 0 的数字';
  const issue = packageProblem(...sides, grams / 1000);
  if (issue) return issue;
  const [length, width, height] = sides.map(ceilClean);
  const weightBrutto = Math.round(grams) / 1000;
  try {
    await wb.updateDimensions(shop.token, item.nm_id, { length, width, height, weightBrutto });
  } catch (error) {
    return error.message;
  }
  Object.assign(item, {
    dims_pending: { length, width, height, weight_g: Math.round(grams), at: new Date().toISOString() },
    dims_error: '',
  });
  setTimeout(() => onlineDimsTick().catch(error => log('核对尺寸异常:', error?.message || error)), DIMS_CHECK_DELAY_MS);
  return '';
}

const sameDims = (item, want) => item.dims.length === want.length && item.dims.width === want.width
  && item.dims.height === want.height && item.weight_g === want.weight_g;

/** 后台读回改过尺寸的卡片：WB 拒了就记原因，读到新尺寸就算改好了。 */
let onlineDimsRunning = false;
async function onlineDimsTick() {
  if (onlineDimsRunning) return;
  const store = loadDb();
  const pending = store.online.filter(item => item.dims_pending && Date.now() - Date.parse(item.dims_pending.at) >= DIMS_CHECK_DELAY_MS);
  if (!pending.length) return;
  onlineDimsRunning = true;
  try {
    const shops = new Map(store.shops.map(shop => [shop.id, shop]));
    const links = onlineLinks();
    for (const item of pending) {
      const shop = shops.get(item.shop_id);
      const want = item.dims_pending;
      if (!shop) {
        item.dims_pending = null;
        continue;
      }
      try {
        const errors = await wb.cardErrors(shop.token, Date.parse(want.at) - 60_000);
        const code = item.vendor_code.toLowerCase();
        const rejected = Object.entries(errors).find(([vendorCode]) => vendorCode.toLowerCase() === code);
        if (rejected) {
          Object.assign(item, { dims_pending: null, dims_error: `WB 没接受新尺寸：${rejected[1].messages.join('；')}` });
          continue;
        }
        const card = (await wb.findCards(shop.token, String(item.nm_id))).find(entry => entry.nmID === item.nm_id);
        if (card) Object.assign(item, onlineFromCard(shop, card, item, links, false));
        if (sameDims(item, want)) item.dims_pending = null;
        else if (Date.now() - Date.parse(want.at) > DIMS_CHECK_TIMEOUT_MS) {
          Object.assign(item, { dims_pending: null, dims_error: 'WB 一直没更新尺寸，到 WB 后台看看这张卡片' });
        }
      } catch (error) {
        log(`核对尺寸失败（${shop.name}），稍后再试：${error.message}`);
      }
    }
    persistDb();
  } finally {
    onlineDimsRunning = false;
  }
}

async function applyOnlineStocks(body) {
  const amount = Number(body.amount);
  if (!Number.isInteger(amount) || amount < 0 || amount > 100_000) throw httpError(400, '库存要是 0 到 100000 的整数');
  const { groups, skipped } = onlineTargets(body, item => liveOnly(item) || (item.chrt_ids.length ? '' : '没有尺码编号，先同步'));
  let updated = 0;
  for (const { shop, items } of groups) {
    const warehouseId = shopListing(shop).warehouse_id;
    if (!warehouseId) {
      items.forEach(item => skipped.push({ id: item.id, title: item.title || item.vendor_code, reason: `${shop.name} 还没选 FBS 仓库` }));
      continue;
    }
    try {
      await wb.setStocks(shop.token, warehouseId, items.flatMap(item => item.chrt_ids.map(chrtId => ({ chrtId, amount }))));
      items.forEach(item => { item.stock = amount * item.chrt_ids.length; });
      updated += items.length;
    } catch (error) {
      items.forEach(item => skipped.push({ id: item.id, title: item.title || item.vendor_code, reason: error.message }));
    }
  }
  persistDb();
  return { updated, skipped };
}

function normalizeSourceUrl(value) {
  const url = trimString(value);
  if (url && !/^https?:\/\/\S+$/i.test(url)) throw httpError(400, '原产品链接要以 http:// 或 https:// 开头');
  if (url.length > 500) throw httpError(400, '原产品链接太长');
  return url;
}

async function handleOnlinePrices(req, res) {
  const data = await applyOnlinePrices(plainObject(await readJsonBody(req)));
  return sendJson(res, 200, { success: true, data });
}

async function handleOnlineStocks(req, res) {
  const data = await applyOnlineStocks(plainObject(await readJsonBody(req)));
  return sendJson(res, 200, { success: true, data });
}

async function handleOnlineSource(req, res) {
  const body = plainObject(await readJsonBody(req));
  const url = normalizeSourceUrl(body.url);
  const { groups, skipped } = onlineTargets(body, () => '');
  let updated = 0;
  groups.forEach(({ items }) => items.forEach(item => { item.source_url = url; updated += 1; }));
  persistDb();
  return sendJson(res, 200, { success: true, data: { updated, skipped } });
}

async function handleOnlineTrash(req, res, recover) {
  const body = plainObject(await readJsonBody(req));
  const { groups, skipped } = onlineTargets(body, item => {
    if (item.draft) return '草稿箱里的商品还没建成卡';
    if (recover && !item.trashed_at) return '不在回收站里';
    if (!recover && item.trashed_at) return '已经在回收站里';
    return '';
  });
  let updated = 0;
  for (const { shop, items } of groups) {
    try {
      const nmIds = items.map(item => item.nm_id);
      if (recover) await wb.recoverCards(shop.token, nmIds);
      else await wb.trashCards(shop.token, nmIds);
      const now = new Date().toISOString();
      items.forEach(item => { item.trashed_at = recover ? null : now; });
      updated += items.length;
    } catch (error) {
      items.forEach(item => skipped.push({ id: item.id, title: item.title || item.vendor_code, reason: error.message }));
    }
  }
  persistDb();
  return sendJson(res, 200, { success: true, data: { updated, skipped } });
}

/** 单个商品「编辑」：售价 / 折扣 / 库存 / 尺寸走 WB，原产品链接只存本地。 */
async function handleUpdateOnline(req, res, id) {
  const item = findOnline(id);
  if (!item) throw httpError(404, '商品不存在，先同步一次');
  const body = plainObject(await readJsonBody(req));
  const problems = [];
  if ('source_url' in body) item.source_url = normalizeSourceUrl(body.source_url);
  if ('final_price' in body || 'discount' in body) {
    const result = await applyOnlinePrices({ ids: [id], mode: 'set', final_price: body.final_price, discount: body.discount });
    problems.push(...result.skipped.map(entry => `价格：${entry.reason}`));
  }
  if ('stock' in body) {
    const result = await applyOnlineStocks({ ids: [id], amount: body.stock });
    problems.push(...result.skipped.map(entry => `库存：${entry.reason}`));
  }
  if ('dims' in body) {
    const reason = await applyOnlineDims(item, body.dims);
    if (reason) problems.push(`尺寸：${reason}`);
  }
  persistDb();
  if (problems.length) throw httpError(400, problems.join('；'));
  const store = loadDb();
  return sendJson(res, 200, { success: true, data: publicOnline(item, new Map(store.shops.map(shop => [shop.id, shop])), new Map()) });
}

function findProduct(id) {
  return loadDb().products.find(item => item.id === id) || null;
}

function skuKey(sku, index) {
  const sourceId = sku && sku.source_sku_id != null ? String(sku.source_sku_id) : '';
  return sourceId || `sku_${index}`;
}

function defaultWorkspace(product) {
  return {
    selected_sku_ids: (product.skus || []).map((sku, index) => skuKey(sku, index)),
    selected_main_images: (product.main_images || []).slice(0, 10),
    selected_detail_images: (product.description_images || []).slice(0, 20),
    excluded_images: [],
    copywriting: null,
    copywriting_history: [],
    pricing: null,
    notes: '',
    updated_at: null,
  };
}

function ensureWorkspace(product) {
  if (!product.workspace || typeof product.workspace !== 'object') {
    product.workspace = defaultWorkspace(product);
    return product.workspace;
  }
  const workspace = product.workspace;
  const fallback = defaultWorkspace(product);
  for (const key of ['selected_sku_ids', 'selected_main_images', 'selected_detail_images', 'excluded_images', 'copywriting_history']) {
    if (!Array.isArray(workspace[key])) workspace[key] = fallback[key];
  }
  for (const key of ['copywriting', 'pricing', 'notes', 'updated_at']) {
    if (!(key in workspace)) workspace[key] = fallback[key];
  }
  return workspace;
}

/** 该商品是否已具备上架条件（文案 + 价格 + 至少一个 SKU + 至少一张主图）。 */
function evaluateReadiness(product) {
  const workspace = ensureWorkspace(product);
  const copy = workspace.copywriting || null;
  const pricing = workspace.pricing || null;
  const checks = [
    { key: 'copywriting', label: '俄语文案', ok: Boolean(copy && copy.title_ru && copy.description_ru) },
    { key: 'images', label: '主图', ok: workspace.selected_main_images.length > 0 },
    { key: 'skus', label: 'SKU', ok: workspace.selected_sku_ids.length > 0 },
    { key: 'pricing', label: '售价', ok: Boolean(pricing && Number(pricing.sell_price_rub) > 0) },
  ];
  return { ready: checks.every(item => item.ok), checks };
}

function summarizeProductForErp(product) {
  const workspace = ensureWorkspace(product);
  const readiness = evaluateReadiness(product);
  const copy = workspace.copywriting || null;
  return {
    ...summarizeProduct(product),
    status: product.status || 'collected',
    ready: readiness.ready,
    readiness: readiness.checks,
    title_ru: copy?.title_ru || null,
    sell_price_rub: workspace.pricing?.sell_price_rub || null,
    selected_sku_count: workspace.selected_sku_ids.length,
    selected_image_count: workspace.selected_main_images.length,
    copy_generated_at: copy?.generated_at || null,
  };
}

async function handleUpdateWorkspace(req, res, id) {
  const product = findProduct(id);
  if (!product) return sendJson(res, 404, { success: false, error: '商品不存在' });
  const body = (await readJsonBody(req)) || {};
  const workspace = ensureWorkspace(product);
  const now = new Date().toISOString();

  if (Array.isArray(body.selected_sku_ids)) {
    workspace.selected_sku_ids = body.selected_sku_ids.map(String);
  }
  if (Array.isArray(body.selected_main_images)) {
    workspace.selected_main_images = body.selected_main_images.map(String);
  }
  if (Array.isArray(body.selected_detail_images)) {
    workspace.selected_detail_images = body.selected_detail_images.map(String);
  }
  if (Array.isArray(body.excluded_images)) {
    workspace.excluded_images = body.excluded_images.map(String);
  }
  if (typeof body.notes === 'string') workspace.notes = body.notes.slice(0, 4000);

  if (body.copywriting && typeof body.copywriting === 'object') {
    workspace.copywriting = {
      ...(workspace.copywriting || {}),
      ...body.copywriting,
      edited: true,
      updated_at: now,
    };
  }

  if (body.pricing && typeof body.pricing === 'object') {
    workspace.pricing = {
      ...(workspace.pricing || {}),
      ...body.pricing,
      updated_at: now,
    };
  }

  workspace.updated_at = now;
  product.workspace = workspace;
  product.status = PRODUCT_STATUSES.includes(body.status)
    ? body.status
    : (evaluateReadiness(product).ready ? 'ready' : 'processing');
  product.updated_at = now;

  persistDb();
  return sendJson(res, 200, { success: true, data: { workspace, status: product.status, readiness: evaluateReadiness(product) } });
}

async function handleGenerateCopywriting(req, res, id) {
  const product = findProduct(id);
  if (!product) return sendJson(res, 404, { success: false, error: '商品不存在' });
  const body = (await readJsonBody(req)) || {};
  const settings = getSettings();

  const startedAt = Date.now();
  try {
    const { copywriting, usage, model } = await generateCopywriting(product, {
      settings,
      hint: trimString(body.hint),
      temperature: Number.isFinite(Number(body.temperature)) ? Number(body.temperature) : undefined,
    });

    const workspace = ensureWorkspace(product);
    const history = Array.isArray(workspace.copywriting_history) ? workspace.copywriting_history : [];
    if (workspace.copywriting) history.unshift(workspace.copywriting);
    workspace.copywriting_history = history.slice(0, 5);
    workspace.copywriting = copywriting;
    workspace.updated_at = new Date().toISOString();
    product.workspace = workspace;
    product.status = evaluateReadiness(product).ready ? 'ready' : 'processing';
    product.updated_at = workspace.updated_at;
    persistDb();

    log(`文案生成成功 product=${product.id} model=${model} 耗时=${Date.now() - startedAt}ms`);
    return sendJson(res, 200, {
      success: true,
      data: {
        copywriting,
        usage,
        model,
        elapsed_ms: Date.now() - startedAt,
        readiness: evaluateReadiness(product),
      },
    });
  } catch (error) {
    log(`文案生成失败 product=${id}: ${error.message}`);
    return sendJson(res, error.status || 502, {
      success: false,
      code: error.code || 'ai_error',
      error: error.message || '文案生成失败',
    });
  }
}

async function handleUpdateProductStatus(req, res, id) {
  const product = findProduct(id);
  if (!product) return sendJson(res, 404, { success: false, error: '商品不存在' });
  const body = (await readJsonBody(req)) || {};
  const status = trimString(body.status).toLowerCase();
  if (!PRODUCT_STATUSES.includes(status)) {
    return sendJson(res, 400, { success: false, error: `不支持的状态：${body.status}` });
  }
  product.status = status;
  product.updated_at = new Date().toISOString();
  persistDb();
  return sendJson(res, 200, { success: true, data: { status } });
}

async function handlePricingQuote(req, res) {
  const body = (await readJsonBody(req)) || {};
  const settings = getSettings().pricing;
  const overrides = { ...settings, ...(body.overrides || {}) };
  const purchase = Number(body.purchase_cny ?? 0);
  return sendJson(res, 200, { success: true, data: suggestPrice(purchase, overrides) });
}

async function handleAiStatus(req, res) {
  return sendJson(res, 200, { success: true, data: ai.aiStatus(getSettings()) });
}

async function handleStats(req, res) {
  const products = loadDb().products;
  const byStatus = {};
  const byMarketplace = {};
  const bySource = {};
  const days = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
    days.push({ date: day, collected: 0 });
  }
  let readyCount = 0;
  for (const product of products) {
    const status = product.status || 'collected';
    byStatus[status] = (byStatus[status] || 0) + 1;
    byMarketplace[product.marketplace_platform] = (byMarketplace[product.marketplace_platform] || 0) + 1;
    bySource[product.source_platform] = (bySource[product.source_platform] || 0) + 1;
    if (evaluateReadiness(product).ready) readyCount += 1;
    const day = String(product.created_at || '').slice(0, 10);
    const bucket = days.find(item => item.date === day);
    if (bucket) bucket.collected += 1;
  }
  return sendJson(res, 200, {
    success: true,
    data: {
      total: products.length,
      ready: readyCount,
      by_status: byStatus,
      by_marketplace: byMarketplace,
      by_source: bySource,
      last_7_days: days,
      ai: ai.aiStatus(getSettings()),
      pricing: getSettings().pricing,
    },
  });
}

/* ------------------------------------------------------------------ */
/* 静态资源                                                            */
/* ------------------------------------------------------------------ */

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const PAGE_ROUTES = {
  '/': 'dashboard.html',
  '/dashboard': 'dashboard.html',
  '/plugin-auth': 'plugin-auth.html',
};

async function serveStatic(req, res, pathname) {
  const page = PAGE_ROUTES[pathname];
  const relative = page || pathname.replace(/^\/+/, '');
  const target = path.join(PUBLIC_DIR, relative);
  const resolved = path.resolve(target);
  if (!resolved.startsWith(path.resolve(PUBLIC_DIR))) {
    return sendText(res, 403, 'Forbidden');
  }
  try {
    const content = await fsp.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(content);
  } catch (_) {
    sendText(res, 404, 'Not Found');
  }
}

/* ------------------------------------------------------------------ */
/* 路由分发                                                            */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';

  if (method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    return res.end();
  }

  try {
    /* ---- 认证 ---- */
    if (pathname === '/api/auth/plugin-session' && method === 'POST') return handleAuthPluginSession(req, res);
    if (pathname === '/api/auth/plugin-session/revoke' && method === 'POST') return handleAuthRevoke(req, res);
    if (pathname === '/api/auth/verify' && method === 'POST') return handleAuthVerify(req, res);
    if (pathname === '/api/auth/sync' && method === 'POST') return handleAuthSync(req, res);
    if (pathname === '/api/auth/logout' && method === 'POST') return handleAuthLogout(req, res);
    if (pathname === '/api/auth/plugin-bootstrap' && method === 'POST') return handlePluginBootstrap(req, res);

    /* ---- 商品 ---- */
    if (pathname === '/api/products' && method === 'POST') return handleCreateProduct(req, res);
    if (pathname === '/api/products' && method === 'GET') return handleListProducts(req, res, url);
    if (pathname === '/api/products/collection-status' && method === 'POST') return handleCollectionStatus(req, res);
    const productMatch = pathname.match(/^\/api\/products\/([0-9a-f-]{36})$/i);
    if (productMatch && method === 'GET') return handleGetProduct(req, res, productMatch[1]);
    if (productMatch && method === 'DELETE') return handleDeleteProduct(req, res, productMatch[1]);

    /* ---- 加工箱 / 文案 / 状态 ---- */
    const workspaceMatch = pathname.match(/^\/api\/products\/([0-9a-f-]{36})\/workspace$/i);
    if (workspaceMatch && method === 'PATCH') return handleUpdateWorkspace(req, res, workspaceMatch[1]);
    const copywritingMatch = pathname.match(/^\/api\/products\/([0-9a-f-]{36})\/copywriting$/i);
    if (copywritingMatch && method === 'POST') return handleGenerateCopywriting(req, res, copywritingMatch[1]);
    const statusMatch = pathname.match(/^\/api\/products\/([0-9a-f-]{36})\/status$/i);
    if (statusMatch && method === 'POST') return handleUpdateProductStatus(req, res, statusMatch[1]);

    /* ---- 店铺授权 ---- */
    // 店铺处理器会抛出带 statusCode 的校验错误，必须 await 才能落进下方 catch
    if (pathname === '/api/shops' && method === 'GET') return await handleListShops(req, res);
    if (pathname === '/api/shops' && method === 'POST') return await handleCreateShop(req, res);
    const shopMatch = pathname.match(/^\/api\/shops\/([0-9a-f-]{36})$/i);
    if (shopMatch && method === 'PUT') return await handleUpdateShop(req, res, shopMatch[1]);
    if (shopMatch && method === 'DELETE') return await handleDeleteShop(req, res, shopMatch[1]);
    const shopVerifyMatch = pathname.match(/^\/api\/shops\/([0-9a-f-]{36})\/verify$/i);
    if (shopVerifyMatch && method === 'POST') return await handleVerifyShop(req, res, shopVerifyMatch[1]);
    const shopWarehouseMatch = pathname.match(/^\/api\/shops\/([0-9a-f-]{36})\/warehouses$/i);
    if (shopWarehouseMatch && method === 'GET') return await handleShopWarehouses(req, res, shopWarehouseMatch[1]);
    const shopListingMatch = pathname.match(/^\/api\/shops\/([0-9a-f-]{36})\/listing$/i);
    if (shopListingMatch && method === 'PUT') return await handleUpdateShopListing(req, res, shopListingMatch[1]);

    /* ---- 上架（WB） ---- */
    if (pathname === '/api/wb/parents' && method === 'GET') return await handleWbParents(req, res, url);
    if (pathname === '/api/wb/subjects' && method === 'GET') return await handleWbSubjects(req, res, url);
    const wbCharcsMatch = pathname.match(/^\/api\/wb\/charcs\/(\d{1,9})$/);
    if (wbCharcsMatch && method === 'GET') return await handleWbCharcs(req, res, url, wbCharcsMatch[1]);
    if (pathname === '/api/online' && method === 'GET') return await handleListOnline(req, res, url);
    if (pathname === '/api/online/sync' && method === 'GET') return await handleOnlineSyncState(req, res);
    if (pathname === '/api/online/sync' && method === 'POST') return await handleOnlineSync(req, res);
    if (pathname === '/api/online/prices' && method === 'POST') return await handleOnlinePrices(req, res);
    if (pathname === '/api/online/stocks' && method === 'POST') return await handleOnlineStocks(req, res);
    if (pathname === '/api/online/source' && method === 'POST') return await handleOnlineSource(req, res);
    if (pathname === '/api/online/trash' && method === 'POST') return await handleOnlineTrash(req, res, false);
    if (pathname === '/api/online/recover' && method === 'POST') return await handleOnlineTrash(req, res, true);
    const onlineMatch = pathname.match(/^\/api\/online\/([0-9a-f-]{36})$/i);
    if (onlineMatch && method === 'PATCH') return await handleUpdateOnline(req, res, onlineMatch[1]);
    if (pathname === '/api/listings' && method === 'GET') return await handleListListings(req, res, url);
    if (pathname === '/api/listings/submit' && method === 'POST') return await handleSubmitListings(req, res);
    const listingMatch = pathname.match(/^\/api\/listings\/([0-9a-f-]{36})$/i);
    if (listingMatch && method === 'GET') return await handleGetListing(req, res, listingMatch[1]);
    if (listingMatch && method === 'PATCH') return await handleUpdateListing(req, res, listingMatch[1]);
    const listingSubmitMatch = pathname.match(/^\/api\/listings\/([0-9a-f-]{36})\/submit$/i);
    if (listingSubmitMatch && method === 'POST') return await handleSubmitListing(req, res, listingSubmitMatch[1]);
    const listingResubmitMatch = pathname.match(/^\/api\/listings\/([0-9a-f-]{36})\/resubmit$/i);
    if (listingResubmitMatch && method === 'POST') return await handleResubmitListing(req, res, listingResubmitMatch[1]);

    /* ---- 采集（1688 插件） ---- */
    if (pathname === '/api/collect' && method === 'GET') return await handleListCollects(req, res, url);
    if (pathname === '/api/collect' && method === 'POST') return await handleCreateCollect(req, res);
    if (pathname === '/api/collect/import-local' && method === 'POST') return await handleImportLocalCollects(req, res);
    const collectMatch = pathname.match(/^\/api\/collect\/([0-9a-f-]{36})$/i);
    if (collectMatch && method === 'GET') return await handleGetCollect(req, res, collectMatch[1]);
    if (collectMatch && method === 'PATCH') return await handleUpdateCollect(req, res, collectMatch[1]);
    if (collectMatch && method === 'DELETE') return await handleDeleteCollect(req, res, collectMatch[1]);
    const collectStageMatch = pathname.match(/^\/api\/collect\/([0-9a-f-]{36})\/stage$/i);
    if (collectStageMatch && method === 'POST') return await handleCollectStage(req, res, collectStageMatch[1]);
    const collectImageMatch = pathname.match(/^\/api\/collect\/([0-9a-f-]{36})\/images$/i);
    if (collectImageMatch && method === 'POST') return await handleAddCollectImage(req, res, collectImageMatch[1], url);
    if (pathname.startsWith('/files/collect/') && method === 'GET') return await serveCollectFile(req, res, pathname.slice('/files/collect/'.length));

    /* ---- 加工（文案 / 定价 / 套图） ---- */
    if (pathname === '/api/process' && method === 'GET') return await handleListProcesses(req, res, url);
    if (pathname === '/api/pricing/quote' && method === 'POST') return await handleProcessQuote(req, res);
    if (pathname === '/api/settings/process' && method === 'GET') return await handleGetProcessSettings(req, res);
    if (pathname === '/api/settings/process' && method === 'PUT') return await handlePutProcessSettings(req, res);
    if (pathname === '/api/keywords/research' && (method === 'GET' || method === 'POST')) return await handleKeywordResearch(req, res, url);
    if (pathname === '/api/settings/process/template-image' && method === 'POST') return await handleUploadTemplateImage(req, res, url);
    if (pathname === '/api/settings/process/template-image' && method === 'DELETE') return await handleDeleteTemplateImage(req, res, url);
    if (pathname.startsWith('/files/templates/') && method === 'GET') return await serveTemplateFile(req, res, pathname.slice('/files/templates/'.length));
    const processMatch = pathname.match(/^\/api\/process\/([0-9a-f-]{36})$/i);
    if (processMatch && method === 'GET') return await handleGetProcess(req, res, processMatch[1]);
    if (processMatch && method === 'PATCH') return await handleUpdateProcess(req, res, processMatch[1]);
    if (processMatch && method === 'DELETE') return await handleDeleteProcess(req, res, processMatch[1]);
    const processImageMatch = pathname.match(/^\/api\/process\/([0-9a-f-]{36})\/images$/i);
    if (processImageMatch && method === 'POST') return await handleUploadProcessImage(req, res, processImageMatch[1], url);
    if (processImageMatch && method === 'DELETE') return await handleDeleteProcessImage(req, res, processImageMatch[1], url);
    const processStatusMatch = pathname.match(/^\/api\/process\/([0-9a-f-]{36})\/status$/i);
    if (processStatusMatch && method === 'POST') return await handleProcessStatus(req, res, processStatusMatch[1]);
    if (pathname.startsWith('/files/process/') && method === 'GET') return await serveProcessFile(req, res, pathname.slice('/files/process/'.length));

    /* ---- 设置 / 看板 / AI ---- */
    if (pathname === '/api/settings' && method === 'GET') return handleGetSettings(req, res);
    if (pathname === '/api/settings' && method === 'PUT') return handlePutSettings(req, res);
    if (pathname === '/api/ai/status' && method === 'GET') return handleAiStatus(req, res);
    if (pathname === '/api/stats' && method === 'GET') return handleStats(req, res);

    /* ---- 工具 ---- */
    if (pathname === '/api/tools/pricing-context' && method === 'GET') return handlePricingContext(req, res);
    if (pathname === '/api/tools/pricing-quote' && method === 'POST') return handlePricingQuote(req, res);
    if (pathname === '/api/health') {
      return sendJson(res, 200, {
        success: true,
        data: {
          service: 'goldminer-local-workbench',
          build: BUILD_ID,
          now: Date.now(),
          products: loadDb().products.length,
          collects: loadDb().collects.length,
        },
      });
    }

    /* ---- 页面与静态资源 ---- */
    if (method === 'GET') return serveStatic(req, res, pathname);

    return sendJson(res, 404, { success: false, error: `未实现的接口：${method} ${pathname}` });
  } catch (error) {
    const statusCode = error?.statusCode || 500;
    if (statusCode >= 500) log('请求处理异常:', error?.stack || error?.message || error);
    if (!res.headersSent) {
      sendJson(res, statusCode, {
        success: false,
        code: statusCode >= 500 ? 'internal_error' : 'bad_request',
        error: error?.message || '服务端异常',
      });
    } else {
      res.end();
    }
  }
});

loadDb();
getLocalUser();
wb.setCacheDir(path.join(DATA_DIR, 'wb-cache'));

server.listen(PORT, HOST, () => {
  const display = HOST === '0.0.0.0' ? 'localhost' : HOST;
  log(`本地工作台已启动：http://${display}:${PORT}/dashboard`);
  log(`插件登录入口：http://${display}:${PORT}/plugin-auth?extId=<扩展ID>`);
  log(`数据文件：${DB_FILE}`);
  migrateSlots();
  setTimeout(listingTick, 5_000);
  setInterval(listingTick, LISTING_TICK_MS / 2);
  setInterval(() => onlinePriceTick().catch(error => log('核对改价异常:', error?.message || error)), LISTING_TICK_MS);
  setInterval(() => onlineDimsTick().catch(error => log('核对尺寸异常:', error?.message || error)), LISTING_TICK_MS);
});

process.on('SIGINT', () => {
  log('正在关闭…');
  flushDbSync();
  server.close(() => process.exit(0));
});
