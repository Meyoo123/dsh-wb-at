// background.js - 淘宝/天猫/1688/Ozon 快速采集版 v10.0

importScripts(
  'config.js',
  'collection-contract.js',
  'collection-runtime.js',
  'ozon-seller-tab-manager.js',
  'ozon-seller-request-limiter.js',
  'save-local.js',
);

// ==================== 1. 全局状态与工具 ====================
  // 链接批次与网页交互各自占用名额；失败、重试和排队不会跨队列传播。
const collectionQueues = {
  batch: { pending: [], active: false },
  interactive: { pending: [], active: false },
};
const COLLECTION_STATUS_CACHE_TTL_COLLECTED_MS = 5 * 60 * 1000;
const COLLECTION_STATUS_CACHE_TTL_UNCOLLECTED_MS = 60 * 1000;
const COLLECTION_STATUS_ERROR_COOLDOWN_MS = 15 * 1000;
const COLLECTION_STATUS_MAX_CACHE_ENTRIES = 2000;
const COLLECTION_STATUS_MAX_CONCURRENCY = 2;
const COLLECTION_STATUS_MIN_INTERVAL_MS = 333;
const collectionStatusCache = new Map();
const collectionStatusInflight = new Map();
const collectionStatusQueue = [];
let collectionStatusActiveCount = 0;
let collectionStatusLastDispatchAt = -Infinity;
let collectionStatusDrainTimer = null;
let collectionStatusGeneration = 0;
const collectionExecutions = new Set();
const collectionBatches = GoldMinerCollectionRuntime.createBatchStore({
  enqueue: (task, sendResponse) => addToQueue(task, sendResponse, collectionQueues.batch),
});
const MARKETPLACE_PLATFORMS = ['ozon', 'wildberries'];

function normalizeMarketplacePlatforms(value) {
  const items = Array.isArray(value) ? value : [value];
  const normalized = Array.from(new Set(items
    .map((item) => trimBackgroundString(item).toLowerCase())
    .filter((item) => MARKETPLACE_PLATFORMS.includes(item))));
  return normalized.length > 0 ? normalized : ['ozon'];
}
const activeTabs = new Map(); // tabId -> { url, startTime, status }
let activeHotQuerySyncRunId = null;
let activeHotQueryWorkerTabId = null;
let activeHotQueryAbortRequested = false;
let activeWbHotQueryController = null;
let activeHotQueryShouldCloseWorkerTab = false;
const OZON_GALLERY_ENRICHMENT_QUEUE_KEY = 'ozon_gallery_enrichment_queue_v1';
const OZON_GALLERY_ENRICHMENT_ALARM_NAME = 'ozon-gallery-enrichment';
const OZON_GALLERY_ENRICHMENT_MAX_ATTEMPTS = 2;
let ozonGalleryEnrichmentQueueLoaded = false;
let ozonGalleryEnrichmentQueueProcessing = false;
let ozonGalleryEnrichmentQueue = [];
const OZON_BACKGROUND_ROW_WAIT_MS = 25_000;
const OZON_FOREGROUND_ROW_WAIT_MS = 20_000;
const OZON_ROW_POLL_INTERVAL_MS = 500;
const OZON_STABLE_ROW_MATCH_COUNT = 2;
const HOT_QUERY_SKIPPED_PAGE_HISTORY_LIMIT = 20;
const HOT_QUERY_API_ENDPOINT = 'https://seller.ozon.ru/api/site/searchteam/Stats/queries/search/v2';
const HOT_QUERY_API_PAGE_SIZE = 50;
const HOT_QUERY_DEFAULT_REQUESTED_COUNT = 10000;
const HOT_QUERY_MIN_REQUESTED_COUNT = 50;
const HOT_QUERY_MAX_REQUESTED_COUNT = 10000;
const HOT_QUERY_REQUESTED_COUNT_STEP = 50;
const HOT_QUERY_FETCH_CONCURRENCY = 3;
const HOT_QUERY_REQUEST_TIMEOUT_MS = 20_000;
const HOT_QUERY_UPLOAD_PAGE_CHUNK_SIZE = 10;
const HOT_QUERY_SKIPPED_PAGE_FAILURE_THRESHOLD = 10;
const WORKER_TAB_POLL_INTERVAL_MS = 250;
const WORKER_TAB_DEFAULT_TIMEOUT_MS = 30_000;
const COLLECT_BACKGROUND_LOAD_TIMEOUT_MS = 10_000;
const COLLECT_FOREGROUND_LOAD_TIMEOUT_MS = 15_000;
const OZON_PRODUCT_READY_TIMEOUT_MS = 5_000;
const OZON_PRODUCT_READY_POLL_INTERVAL_MS = 300;
const WILDBERRIES_PRODUCT_READY_TIMEOUT_MS = 5_000;
const WILDBERRIES_PRODUCT_READY_POLL_INTERVAL_MS = 200;
const WILDBERRIES_INFO_CARD_TIMEOUT_MS = 4_000;
const WILDBERRIES_CARD_API_TIMEOUT_MS = 6_000;
const WILDBERRIES_DISPLAY_METRICS_BATCH_LIMIT = 40;
const OZON_DISPLAY_METRICS_BATCH_LIMIT = 16;
const OZON_SELLER_METRICS_TIMEOUT_MS = 15_000;
const OZON_SELLER_METRICS_TAB_URL = 'https://seller.ozon.ru/app/dashboard';
const OZON_SELLER_API_MAX_CONCURRENCY = 4;
const OZON_SELLER_TAB_LOAD_TIMEOUT_MS = 20_000;
const OZON_DISPLAY_METRICS_FAST_LIMIT = 12;
const OZON_DISPLAY_METRICS_LOCAL_CACHE_KEY = 'goldminer_ozon_metrics_cache_v2';
const OZON_DISPLAY_METRICS_LOCAL_CACHE_TTL_MS = 30 * 60 * 1000;
const OZON_DISPLAY_METRICS_MEMORY_CACHE_TTL_MS = 30 * 60 * 1000;
const OZON_DISPLAY_METRICS_ATTEMPT_STATE_KEY = 'goldminer_ozon_metrics_attempts_v1';
const OZON_DISPLAY_METRICS_ATTEMPT_COOLDOWN_MS = 60 * 1000;
const OZON_DISPLAY_METRICS_ATTEMPT_LIMIT = 500;
// 服务端明确返回“未绑定/失效/未校验 Seller Cookie”时，按 Ozon 公司熔断 30 分钟，期间直接走浏览器标签页取数，不再请求服务端。
const OZON_SELLER_COOKIE_BREAKER_STATE_KEY = 'goldminer_ozon_seller_cookie_breaker_v1';
const OZON_SELLER_COOKIE_BREAKER_MS = 30 * 60 * 1000;
const OZON_SELLER_COOKIE_BREAKER_CODES = new Set(['ozon_cookie_missing', 'ozon_cookie_invalid', 'ozon_cookie_unchecked']);
const OZON_PRICING_CONTEXT_CACHE_KEY = 'goldminer_pricing_context_v3';
const OZON_PRICING_CONTEXT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const OZON_PRICING_CONTEXT_CACHE_VERSION = 3;
const OZON_DISPLAY_FIELD_IDS = [
  'category',
  'rfbs_rate',
  'fbp_rate',
  'sku',
  'brand',
  'soldCount',
  'soldSum',
  'salesDynamics',
  'drr',
  'daysInPromo',
  'discount',
  'promoRevenueShare',
  'daysWithTrafarets',
  'qtyViewPdp',
  'sessionCountSearch',
  'convViewToOrder',
  'salesSchema',
  'nullableRedemptionRate',
  'custom_volume',
  'custom_weight',
  'nullableCreateDate',
];
const OZON_DISPLAY_FIELD_LABELS = {
  category: '类目',
  rfbs_rate: 'rFBS佣金',
  fbp_rate: 'FBP佣金',
  sku: 'SKU',
  brand: '品牌',
  soldCount: '月销量',
  soldSum: '月销售额',
  salesDynamics: '月周转动态',
  drr: '广告费占比',
  daysInPromo: '参与促销天数',
  discount: '促销折扣',
  promoRevenueShare: '促销转化率',
  daysWithTrafarets: '付费推广天数',
  qtyViewPdp: '商品卡浏览量',
  sessionCountSearch: '搜索目录浏览量',
  convViewToOrder: '展示转化率',
  salesSchema: '发货模式',
  nullableRedemptionRate: '退货取消率',
  custom_volume: '长宽高',
  custom_weight: '重量',
  nullableCreateDate: '上架时间',
};
const ozonDisplayMetricsMemoryCache = new Map();
const ozonDisplayMetricsRefreshInflight = new Set();
let ozonDisplayMetricsAttemptClaimPromise = Promise.resolve();
const ozonSellerMetricsRefreshInflight = new Map();
const ozonSellerApiQueue = [];
let ozonSellerApiActiveCount = 0;
let ozonSellerApiQueueOrder = 0;
// 同一浏览器配置的 OZON 请求共用预算，服务端 API 和 WB 保持原链路。
const {
  PERMIT_PORT_NAME, createTokenGate, compareRequests, isOzonRequestUrl,
  startWithPermit, throwIfBlocked: throwOzonStop,
} = globalThis.GoldMinerOzonSellerRequestLimiter;
const ozonRequestBudget = createTokenGate({ storage: chrome.storage.local });
const ozonRequestScript = 'ozon-seller-request-limiter.js';
const ozonSellerTabManager = globalThis.GoldMinerOzonSellerTabManager.createManager({
  chromeApi: chrome,
  targetUrl: OZON_SELLER_METRICS_TAB_URL,
  navigate: navigateToOzon,
  waitForReady: (tabId) => waitForOzonSellerTabReady(tabId),
  logger: (decision, details) => {
    console.info('[Ozon Seller Tab Manager]', { decision, ...details });
  },
});
const COLLECT_SESSION_STORAGE_KEY = 'goldminer_collect_sessions_v1';
const COLLECT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const COLLECT_SESSION_TERMINAL_STATUSES = new Set(['success', 'error', 'cancelled']);
const RESALE_MONITOR_LEGACY_ALARM_NAME = 'resale-monitor-check';
const RESALE_MONITOR_ALARM_NAME = 'resale-monitor-manual-refresh';
const RESALE_MONITOR_DUE_CHECK_ALARM_NAME = 'resale-monitor-due-check';
const RESALE_MONITOR_DUE_CHECK_PERIOD_MINUTES = 10;
const RESALE_MONITOR_OZON_HOME_URL = 'https://www.ozon.ru/';
const RESALE_MONITOR_DEDICATED_TAB_ID_KEY = 'goldminer_resale_monitor_dedicated_tab_id_v1';
const RESALE_MONITOR_ACTIVE_REFRESH_KEY = 'goldminer_resale_monitor_active_refresh_v1';
const RESALE_MONITOR_TAB_LOAD_TIMEOUT_MS = 20_000;
const RESALE_MONITOR_CONTENT_TIMEOUT_MS = 5 * 60 * 1000;
const RESALE_MONITOR_PING_TIMEOUT_MS = 5_000;
const RESALE_MONITOR_STATUS_CACHE_TTL_MS = 12_000;
const RESALE_MONITOR_TRANSIENT_RETRY_DELAYS_MS = [8_000, 25_000];
const RESALE_MONITOR_HEARTBEAT_INTERVAL_MS = 20_000;
const GOLDMINER_AUTH_STATE_CHANGED_TYPE = 'GOLDMINER_AUTH_STATE_CHANGED';
let collectSessionsLoaded = false;
let collectSessionsById = new Map();
let resaleMonitorManualRefreshInFlight = false;
let resaleMonitorDueCheckInFlight = false;
let resaleMonitorStatusProbeInFlight = null;
let resaleMonitorStatusProbeCache = null;
let runtimeEnvironmentGeneration = 0;
const pricingContextRefreshInflightByBaseUrl = new Map();

// ✨ 核心工具：生成随机延迟
// min: 最小值, max: 最大值
const randomDelay = (min, max) => Math.floor(Math.random() * (max - min + 1) + min);

// ✨ 核心工具：随机休眠
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function generateCollectSessionId() {
  return `collect_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function isCollectSessionTerminalStatus(status) {
  return COLLECT_SESSION_TERMINAL_STATUSES.has(String(status || ''));
}

function normalizeCollectSessionStatus(status) {
  const normalized = trimBackgroundString(status);
  if (
    normalized === 'acknowledged' ||
    normalized === 'opening_detail_tab' ||
    normalized === 'waiting_detail_navigation' ||
    normalized === 'queued' ||
    normalized === 'scraping' ||
    normalized === 'success' ||
    normalized === 'error' ||
    normalized === 'cancelled'
  ) {
    return normalized;
  }
  return 'acknowledged';
}

function normalizeCollectSessionState(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const sessionId = trimBackgroundString(raw.sessionId || raw.session_id) || generateCollectSessionId();
  const collectKey = trimBackgroundString(raw.collectKey || raw.collect_key);
  const platform = trimBackgroundString(raw.platform);
  const originTabId = Number.isInteger(Number(raw.originTabId ?? raw.origin_tab_id))
    ? Number(raw.originTabId ?? raw.origin_tab_id)
    : null;
  const detailTabId = Number.isInteger(Number(raw.detailTabId ?? raw.detail_tab_id))
    ? Number(raw.detailTabId ?? raw.detail_tab_id)
    : null;
  const status = normalizeCollectSessionStatus(raw.status);
  const phase = trimBackgroundString(raw.phase);
  const queuePosition = Number.isInteger(Number(raw.queuePosition ?? raw.queue_position))
    ? Number(raw.queuePosition ?? raw.queue_position)
    : null;
  const createdAt = Number.isFinite(Number(raw.createdAt ?? raw.created_at))
    ? Number(raw.createdAt ?? raw.created_at)
    : Date.now();
  const updatedAt = Number.isFinite(Number(raw.updatedAt ?? raw.updated_at))
    ? Number(raw.updatedAt ?? raw.updated_at)
    : Date.now();

  return {
    sessionId,
    collectKey,
    platform,
    entrySource: trimBackgroundString(raw.entrySource || raw.entry_source),
    originTabId,
    detailTabId,
    status,
    phase,
    queuePosition,
    requestedUrl: trimBackgroundString(raw.requestedUrl || raw.requested_url),
    detailUrl: trimBackgroundString(raw.detailUrl || raw.detail_url),
    errorCode: trimBackgroundString(raw.errorCode || raw.error_code),
    errorMessage: trimBackgroundString(raw.errorMessage || raw.error_message),
    createdAt,
    updatedAt,
  };
}

function isLegacyPddListCollectSession(session) {
  return Boolean(
    session &&
    trimBackgroundString(session.platform) === 'pdd' &&
    trimBackgroundString(session.entrySource) === 'pdd_list_to_detail_collect'
  );
}

function cloneCollectSessionState(session) {
  return session ? { ...session } : null;
}

function sanitizeCollectSessionForResponse(session) {
  if (!session || typeof session !== 'object') {
    return null;
  }

  return {
    sessionId: session.sessionId,
    collectKey: session.collectKey,
    platform: session.platform,
    entrySource: session.entrySource,
    originTabId: session.originTabId,
    detailTabId: session.detailTabId,
    status: session.status,
    phase: session.phase,
    queuePosition: session.queuePosition,
    requestedUrl: session.requestedUrl,
    detailUrl: session.detailUrl,
    errorCode: session.errorCode,
    errorMessage: session.errorMessage,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

function pickPreferredCollectSession(sessions) {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return null;
  }

  return sessions
    .slice()
    .sort((left, right) => {
      const leftPriority = isCollectSessionTerminalStatus(left?.status) ? 1 : 0;
      const rightPriority = isCollectSessionTerminalStatus(right?.status) ? 1 : 0;
      if (leftPriority !== rightPriority) {
        return leftPriority - rightPriority;
      }
      return (Number(right?.updatedAt) || 0) - (Number(left?.updatedAt) || 0);
    })[0] || null;
}

async function loadCollectSessions() {
  if (collectSessionsLoaded) {
    return collectSessionsById;
  }

  try {
    const result = await chrome.storage.local.get([COLLECT_SESSION_STORAGE_KEY]);
    const stored = Array.isArray(result?.[COLLECT_SESSION_STORAGE_KEY])
      ? result[COLLECT_SESSION_STORAGE_KEY]
      : [];
    collectSessionsById = new Map(
      stored
        .map(normalizeCollectSessionState)
        .filter(Boolean)
        .filter((session) => !isLegacyPddListCollectSession(session))
        .map((session) => [session.sessionId, session]),
    );
  } catch (error) {
    console.error('[Collect Session] load failed:', error);
    collectSessionsById = new Map();
  }

  collectSessionsLoaded = true;
  await persistCollectSessions();
  return collectSessionsById;
}

function pruneExpiredCollectSessions() {
  const now = Date.now();
  let changed = false;
  for (const [sessionId, session] of collectSessionsById.entries()) {
    const updatedAt = Number(session?.updatedAt) || 0;
    if (now - updatedAt <= COLLECT_SESSION_TTL_MS) {
      continue;
    }
    collectSessionsById.delete(sessionId);
    changed = true;
  }
  return changed;
}

async function persistCollectSessions() {
  collectSessionsLoaded = true;
  pruneExpiredCollectSessions();
  await chrome.storage.local.set({
    [COLLECT_SESSION_STORAGE_KEY]: Array.from(collectSessionsById.values()).map(cloneCollectSessionState),
  });
}

async function createCollectSession(patch = {}) {
  await loadCollectSessions();
  const session = normalizeCollectSessionState({
    ...patch,
    sessionId: patch.sessionId || generateCollectSessionId(),
    createdAt: patch.createdAt || Date.now(),
    updatedAt: patch.updatedAt || Date.now(),
  });
  collectSessionsById.set(session.sessionId, session);
  await persistCollectSessions();
  return cloneCollectSessionState(session);
}

async function updateCollectSession(sessionId, patch = {}) {
  if (!sessionId) {
    return null;
  }

  await loadCollectSessions();
  const current = collectSessionsById.get(sessionId);
  if (!current) {
    return null;
  }

  const next = normalizeCollectSessionState({
    ...current,
    ...patch,
    sessionId,
    createdAt: current.createdAt,
    updatedAt: Date.now(),
  });
  collectSessionsById.set(sessionId, next);
  await persistCollectSessions();
  return cloneCollectSessionState(next);
}

async function getCollectSessionById(sessionId) {
  await loadCollectSessions();
  const session = collectSessionsById.get(trimBackgroundString(sessionId));
  return cloneCollectSessionState(session || null);
}

async function getCollectSessionByCollectKey(collectKey) {
  const normalizedCollectKey = trimBackgroundString(collectKey);
  if (!normalizedCollectKey) {
    return null;
  }

  await loadCollectSessions();
  const matched = Array.from(collectSessionsById.values()).filter((session) => {
    return !isLegacyPddListCollectSession(session) &&
      trimBackgroundString(session.collectKey) === normalizedCollectKey;
  });
  return cloneCollectSessionState(pickPreferredCollectSession(matched));
}

async function getCollectSessionByDetailTabId(tabId) {
  if (!Number.isInteger(Number(tabId))) {
    return null;
  }

  await loadCollectSessions();
  const matched = Array.from(collectSessionsById.values()).filter((session) => {
    return !isLegacyPddListCollectSession(session) &&
      Number(session.detailTabId) === Number(tabId);
  });
  return cloneCollectSessionState(pickPreferredCollectSession(matched));
}

async function getCollectSessionStatesByKeys(keys) {
  await loadCollectSessions();
  const response = {};

  ensureBackgroundStringArray(keys).forEach((key) => {
    const matched = Array.from(collectSessionsById.values()).filter((session) => {
      return !isLegacyPddListCollectSession(session) &&
        trimBackgroundString(session.collectKey) === key;
    });
    const picked = pickPreferredCollectSession(matched);
    if (picked) {
      response[key] = sanitizeCollectSessionForResponse(picked);
    }
  });

  return response;
}

async function syncRuntimeBaseUrlFromContext(request, sender) {
  const requestBaseUrl = typeof request?.baseUrl === 'string' ? request.baseUrl : '';
  const senderUrl =
    typeof sender?.url === 'string'
      ? sender.url
      : typeof sender?.tab?.url === 'string'
        ? sender.tab.url
        : '';

  return (await setRuntimeWebBaseUrl(requestBaseUrl || senderUrl)) || await getRuntimeWebBaseUrl();
}

function trimBackgroundString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function ensureBackgroundStringArray(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => trimBackgroundString(item))
    .filter((item) => item.length > 0);
}

function normalizeOzonGalleryEnrichmentTarget(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const skuId = trimBackgroundString(raw.skuId || raw.sku_id);
  const sourceSkuId = trimBackgroundString(raw.sourceSkuId || raw.source_sku_id);
  const variantUrl = trimBackgroundString(raw.variantUrl || raw.variant_url);
  if (!skuId || !sourceSkuId) {
    return null;
  }

  return {
    skuId,
    sourceSkuId,
    variantUrl: variantUrl || '',
    currentSkuImageUrl: trimBackgroundString(raw.currentSkuImageUrl || raw.current_sku_image_url),
    priority: Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : 99,
  };
}

function normalizeOzonGalleryEnrichmentTask(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const productId = trimBackgroundString(raw.productId || raw.product_id);
  const requestedUrl = trimBackgroundString(raw.requestedUrl || raw.requested_url);
  const baseUrl = trimBackgroundString(raw.baseUrl || raw.base_url);
  const taskId = trimBackgroundString(raw.taskId || raw.task_id) || `ozon_enrichment_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const targets = Array.isArray(raw.targets)
    ? raw.targets.map(normalizeOzonGalleryEnrichmentTarget).filter(Boolean)
    : [];

  if (!productId || !requestedUrl || targets.length === 0) {
    return null;
  }

  return {
    taskId,
    productId,
    requestedUrl,
    baseUrl,
    userId: trimBackgroundString(raw.userId),
    attemptCount: Number.isFinite(Number(raw.attemptCount)) ? Number(raw.attemptCount) : 0,
    createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
    updatedAt: Date.now(),
    lastError: trimBackgroundString(raw.lastError || raw.last_error),
    targets: targets.sort((left, right) => left.priority - right.priority),
    pendingResult: raw.pendingResult || null,
    resultSubmissionStarted: raw.resultSubmissionStarted === true,
    resultRetryAt: Number(raw.resultRetryAt) || 0,
    resultRetryAttempts: Number(raw.resultRetryAttempts) || 0,
  };
}

async function getOzonGalleryEnrichmentQueueKey() {
  return getEnvironmentStorageKey(OZON_GALLERY_ENRICHMENT_QUEUE_KEY, await getPluginEnvironmentId());
}

async function loadOzonGalleryEnrichmentQueue(storageKey, generation) {
  if (ozonGalleryEnrichmentQueueLoaded) {
    return ozonGalleryEnrichmentQueue;
  }

  const data = await chrome.storage.local.get([storageKey, OZON_GALLERY_ENRICHMENT_QUEUE_KEY]);
  const baseUrl = await getRuntimeWebBaseUrl();
  if (generation !== runtimeEnvironmentGeneration || ozonGalleryEnrichmentQueueLoaded) return ozonGalleryEnrichmentQueue;
  // 旧版队列未按环境分区，只接续当前来源的数据。
  const legacy = data[OZON_GALLERY_ENRICHMENT_QUEUE_KEY];
  const stored = data[storageKey] ?? (Array.isArray(legacy) ? legacy.filter((task) => task?.baseUrl === baseUrl) : []);
  ozonGalleryEnrichmentQueue = stored.map(normalizeOzonGalleryEnrichmentTask).filter(Boolean);

  ozonGalleryEnrichmentQueueLoaded = true;
  return ozonGalleryEnrichmentQueue;
}

async function persistOzonGalleryEnrichmentQueue(storageKey) {
  ozonGalleryEnrichmentQueueLoaded = true;
  await chrome.storage.local.set({
    [storageKey]: ozonGalleryEnrichmentQueue,
  });
}

async function checkOzonGalleryEnrichmentReceipt(task, token) {
  const apiUrl = await buildApiProductsOzonGalleryEnrichmentUrl(task.baseUrl);
  const url = new URL(apiUrl);
  url.searchParams.set('product_id', task.productId);
  url.searchParams.set('receipt_id', task.taskId);
  const payload = await getPluginJson(
    url.toString(), token, '查询主图库补全回执失败', task.baseUrl, false, null, AbortSignal.timeout(15_000),
  );
  if (typeof payload?.data?.saved !== 'boolean') throw new Error('主图库补全回执暂时无法核对');
  return payload.data.saved;
}

// 采集与回写分开，重启后直接使用持久化的图片快照。
async function runOzonGalleryEnrichmentTask(task) {
  let workerTabId = null;
  try {
    workerTabId = await prepareWorkerTab(task.requestedUrl, { purpose: 'ozon_gallery_enrichment' });
    await assertCollectSiteLoggedIn(workerTabId, task.requestedUrl);
    await injectOzonRequestScript(workerTabId);
    const executionResults = await chrome.scripting.executeScript({
      target: { tabId: workerTabId },
      func: scrapePageData,
      args: [{
        platformDomainRules: GoldMinerCollectionContract.getPlatformDomainRules(),
        siteAuthSignals: await readSiteAuthenticationSignalsInTab(workerTabId),
        mode: 'ozon_gallery_enrichment',
        requestedUrl: task.requestedUrl,
        enrichmentTargets: task.targets,
      }],
    });

    const enrichmentResult = executionResults?.[0]?.result;
    if (enrichmentResult?.collect_guard?.code) {
      throw createCollectError(
        enrichmentResult.collect_guard.message || '主图库补全失败',
        enrichmentResult.collect_guard.code,
        enrichmentResult.collect_guard.details && typeof enrichmentResult.collect_guard.details === 'object'
          ? enrichmentResult.collect_guard.details
          : null,
      );
    }
    if (!enrichmentResult || enrichmentResult.source_platform !== 'ozon') {
      throw createCollectError('主图库补全结果为空', 'empty_payload');
    }

    return {
      product_id: task.productId,
      enrichment_status: enrichmentResult.enrichment_status || 'partial_failed',
      variants: Array.isArray(enrichmentResult.variants) ? enrichmentResult.variants : [],
      diagnostics: enrichmentResult.diagnostics && typeof enrichmentResult.diagnostics === 'object'
        ? enrichmentResult.diagnostics
        : {},
    };
  } finally {
    if (workerTabId) {
      await closeTabSafely(workerTabId);
    }
  }
}

async function processOzonGalleryEnrichmentQueue() {
  if (ozonGalleryEnrichmentQueueProcessing) {
    return;
  }

  ozonGalleryEnrichmentQueueProcessing = true;
  const generation = runtimeEnvironmentGeneration;

  try {
    const storageKey = await getOzonGalleryEnrichmentQueueKey();
    await loadOzonGalleryEnrichmentQueue(storageKey, generation);
    if (generation !== runtimeEnvironmentGeneration || ozonGalleryEnrichmentQueue.length === 0) return;
    const baseUrl = await getRuntimeWebBaseUrl();
    const session = await ensureStoredPluginSession(baseUrl);
    if (!session.loggedIn || !session.accessToken) {
      if (ozonGalleryEnrichmentQueue.length > 0) {
        chrome.alarms.create(OZON_GALLERY_ENRICHMENT_ALARM_NAME, { delayInMinutes: 1 });
      }
      return;
    }
    const userId = fineCollectionUserId(session) || parsePluginAccessTokenPayload(session.accessToken)?.sub;
    const matches = (task) => (!task.baseUrl || task.baseUrl === baseUrl) && (!task.userId || task.userId === userId);
    while (generation === runtimeEnvironmentGeneration) {
      const task = ozonGalleryEnrichmentQueue.find((item) => matches(item) && item.resultRetryAt <= Date.now());
      if (!task) break;
      const submission = { outcome: 'not_sent', retryAfterMs: 0 };
      const needsReconciliation = task.resultSubmissionStarted;
      try {
        if (!task.pendingResult) {
          let result;
          try {
            result = await runOzonGalleryEnrichmentTask(task);
          } catch (error) {
            if (generation !== runtimeEnvironmentGeneration) return;
            task.attemptCount += 1;
            task.lastError = error?.message || String(error);
            if (task.attemptCount < OZON_GALLERY_ENRICHMENT_MAX_ATTEMPTS) {
              await persistOzonGalleryEnrichmentQueue(storageKey);
              await sleep(500);
              continue;
            }
            // 采集次数用尽时，失败回执也必须保存到服务端确认。
            result = {
              product_id: task.productId,
              enrichment_status: 'partial_failed',
              variants: [],
              diagnostics: {
                total_variants: task.targets.length,
                completed_variants: 0,
                failed_variants: task.targets.length,
                error_samples: [task.lastError],
              },
            };
          }
          if (generation !== runtimeEnvironmentGeneration) return;
          task.pendingResult = result;
          await persistOzonGalleryEnrichmentQueue(storageKey);
        }

        const saved = needsReconciliation && await checkOzonGalleryEnrichmentReceipt(task, session.accessToken);
        if (generation !== runtimeEnvironmentGeneration) return;
        if (!saved) {
          task.resultSubmissionStarted = true;
          await persistOzonGalleryEnrichmentQueue(storageKey);
          chrome.alarms.create(OZON_GALLERY_ENRICHMENT_ALARM_NAME, { delayInMinutes: 1 });
          const url = await buildApiProductsOzonGalleryEnrichmentUrl(task.baseUrl);
          if (generation !== runtimeEnvironmentGeneration) return;
          const response = await postPluginJson(url, session.accessToken, {
            ...task.pendingResult,
            receipt_id: task.taskId,
          }, '主图库补全回写失败', task.baseUrl, submission);
          if (response?.success !== true || response?.data?.product_id !== task.productId) {
            throw new Error('主图库补全结果尚未确认保存');
          }
        }
      } catch (error) {
        if (generation !== runtimeEnvironmentGeneration) return;
        if (error?.status !== 404 || error?.code !== 'product_not_found') {
          task.resultSubmissionStarted = submission.outcome === 'unknown' ||
            (submission.outcome === 'not_sent' && needsReconciliation);
          task.resultRetryAttempts += 1;
          task.resultRetryAt = getPluginResultRetryAt(task.resultRetryAttempts, submission.retryAfterMs);
          await persistOzonGalleryEnrichmentQueue(storageKey);
          console.warn('[Ozon Gallery Enrichment] pending result will retry:', error);
          continue;
        }
      }
      if (generation === runtimeEnvironmentGeneration) {
        ozonGalleryEnrichmentQueue = ozonGalleryEnrichmentQueue.filter((item) => item.taskId !== task.taskId);
        await persistOzonGalleryEnrichmentQueue(storageKey);
      }
    }
    if (generation === runtimeEnvironmentGeneration) {
      const retryAt = Math.min(...ozonGalleryEnrichmentQueue.filter(matches).map((task) => task.resultRetryAt));
      if (Number.isFinite(retryAt)) chrome.alarms.create(OZON_GALLERY_ENRICHMENT_ALARM_NAME, { when: retryAt });
    }
  } catch (error) {
    console.warn('[Ozon Gallery Enrichment] queue processing failed:', error);
    chrome.alarms.create(OZON_GALLERY_ENRICHMENT_ALARM_NAME, { delayInMinutes: 1 });
  } finally {
    ozonGalleryEnrichmentQueueProcessing = false;
  }
}

async function enqueueOzonGalleryEnrichmentTask(task) {
  const generation = runtimeEnvironmentGeneration;
  const normalizedTask = normalizeOzonGalleryEnrichmentTask(task);
  if (!normalizedTask) {
    return;
  }

  const storageKey = await getOzonGalleryEnrichmentQueueKey();
  await loadOzonGalleryEnrichmentQueue(storageKey, generation);
  if (generation !== runtimeEnvironmentGeneration) return;
  if (ozonGalleryEnrichmentQueue.some((item) => item.productId === normalizedTask.productId)) {
    void processOzonGalleryEnrichmentQueue();
    return;
  }
  ozonGalleryEnrichmentQueue.push(normalizedTask);
  await persistOzonGalleryEnrichmentQueue(storageKey);
  console.info('[Ozon Gallery Enrichment] queued', {
    product_id: normalizedTask.productId,
    target_count: normalizedTask.targets.length,
  });
  void processOzonGalleryEnrichmentQueue();
}

// ==================== 登录/扩展通信监听 ====================

// 登录结果与路由元数据一并保存到确认过的环境，避免切换环境时串写。
async function handleLoginSuccess(token, refreshToken, user, metadata = {}) {
  if (!token || typeof token !== 'string') {
    console.warn('[Extension] LOGIN_SUCCESS missing token');
    return false;
  }
  if (!refreshToken || typeof refreshToken !== 'string') {
    console.warn('[Extension] LOGIN_SUCCESS missing refresh token');
    return false;
  }

  const previous = await getStoredPluginSession();
  const environmentId = metadata.environmentId ?? previous.environmentId ?? await getPluginEnvironmentId();
  if (metadata.environmentId && previous.environmentId !== environmentId) return false;
  if (fineCollectionUserId({ user: previous.userInfo }) !== fineCollectionUserId({ user })) resetRuntimeEnvironmentState();
  await writeStoredPluginSession({
    accessToken: token,
    refreshToken,
    userInfo: user || null,
    authUpdatedAt: Date.now(),
  }, { environmentId, loginMetadata: metadata });

  const saved = await getStoredPluginSession();
  if (saved.environmentId !== environmentId) return false;
  const success = saved.accessToken === token;

  if (!success) {
    console.warn('[Extension] token save verification failed');
  }

  if (success && saved.refreshToken !== refreshToken) {
    console.warn('[Extension] refresh token save verification failed');
    return false;
  }

  return success;
}

// 处理登出
async function handleLogout() {
  resetRuntimeEnvironmentState();
  await revokeStoredPluginSession();
  await clearStoredPluginSession();
  try {
    await chrome.storage.local.remove(['app_build_id']);
  } catch (_) {}
  return true;
}

/**
 * 读取当前环境会话及核实状态，降级快照不能被当作会员截止核实成功。
 * @returns 供内容脚本展示的会话、校时样本及降级信息
 */
async function getAuthState() {
  // 后台统一合并时钟/令牌/会员核实，内容脚本不各自直连服务器。
  const auth = await ensureStoredPluginSession(await getRuntimeWebBaseUrl());
  const session = await getStoredPluginSession();
  const loggedIn = Boolean(session.accessToken || session.refreshToken);
  // 内容脚本只监听当前环境的会话键，避免跨环境账号变化污染采集状态。
  const environmentId = await getPluginEnvironmentId();
  const authStorageKeys = [PLUGIN_ACCESS_TOKEN_KEY, PLUGIN_REFRESH_TOKEN_KEY, PLUGIN_USER_INFO_KEY]
    .map((key) => getEnvironmentStorageKey(key, environmentId));
  return {
    success: true,
    logged_in: loggedIn,
    user: session.userInfo || null,
    auth_storage_keys: authStorageKeys,
    server_now_ms: getPluginServerNow(environmentId),
    base_url: await getRuntimeWebBaseUrl(),
    gm_slot: await getRuntimeGmSlot(),
    plugin_version: getExtensionVersion() || null,
    plugin_build_id: typeof PLUGIN_BUILD_ID === 'string' ? PLUGIN_BUILD_ID : null,
    distribution: typeof PLUGIN_DISTRIBUTION === 'string' ? PLUGIN_DISTRIBUTION : 'global',
    runtime_id: chrome.runtime?.id || null,
    extension_id: chrome.runtime?.id || null,
    // 缓存快照只维持交互，内容脚本据此保留截止核实的重试资格。
    auth_degraded: auth.degraded === true,
    auth_error: auth.error || (loggedIn ? '' : '插件未登录 GoldMiner'),
    auth_failure_code: auth.code || (loggedIn ? '' : 'UNAUTHENTICATED'),
    auth_updated_at: session.authUpdatedAt || null,
  };
}

function isDashboardTabUrl(value) {
  if (!value || typeof value !== 'string') {
    return false;
  }

  try {
    const parsed = new URL(value);
    return (
      ALLOWED_EXTERNAL_ORIGINS.includes(parsed.origin) &&
      (parsed.pathname === '/dashboard' || parsed.pathname.startsWith('/dashboard/'))
    );
  } catch (_) {
    return false;
  }
}

function getProductEditorIdFromUrl(value) {
  if (!value || typeof value !== 'string') {
    return '';
  }
  try {
    const parsed = new URL(value);
    if (!ALLOWED_EXTERNAL_ORIGINS.includes(parsed.origin)) {
      return '';
    }
    const match = parsed.pathname.match(/^\/product\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/edit\/?$/i);
    return match?.[1]?.toLowerCase() || '';
  } catch (_) {
    return '';
  }
}

function isAspectImageInitiatorUrl(value, productId) {
  if (isDashboardTabUrl(value)) {
    return true;
  }
  const editorProductId = getProductEditorIdFromUrl(value);
  return Boolean(editorProductId && editorProductId === trimBackgroundString(productId).toLowerCase());
}

function buildDashboardTabQueryPatterns() {
  // 本地桥只在联调端口运行，查询时也使用配置里的完整来源。
  return ALLOWED_EXTERNAL_ORIGINS.map((origin) => `${origin}/dashboard*`);
}

async function queryDashboardTabsForAuthBroadcast() {
  const patterns = buildDashboardTabQueryPatterns();
  try {
    const tabs = await chrome.tabs.query({ url: patterns });
    return tabs.filter((tab) => isDashboardTabUrl(tab?.url));
  } catch (_) {
    const tabs = await chrome.tabs.query({});
    return tabs.filter((tab) => isDashboardTabUrl(tab?.url));
  }
}

async function broadcastAuthStateChanged(payload) {
  const tabs = await queryDashboardTabsForAuthBroadcast();
  await Promise.allSettled(
    tabs.map((tab) => {
      if (!tab?.id) {
        return Promise.resolve();
      }
      return chrome.tabs.sendMessage(tab.id, {
        type: GOLDMINER_AUTH_STATE_CHANGED_TYPE,
        payload,
      });
    }),
  );
}

async function wakeDashboardBridgeTabs() {
  const tabs = await queryDashboardTabsForAuthBroadcast();
  await Promise.allSettled(
    tabs.map(async (tab) => {
      if (!tab?.id) {
        return;
      }
      try {
        await chrome.tabs.sendMessage(tab.id, {
          type: GOLDMINER_AUTH_STATE_CHANGED_TYPE,
          payload: await getAuthState(),
        });
        return;
      } catch (_) {
        // Content scripts are not always retained after an extension reload.
      }
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ['web-bridge.js'],
        });
      } catch (_) {
        // The page may have navigated or may not allow injection yet.
      }
    }),
  );
}

async function notifyAuthStateChanged({ loggedIn, user = null, authUpdatedAt = null }) {
  const payload = {
    logged_in: loggedIn === true,
    plugin_version: getExtensionVersion() || null,
    plugin_build_id: typeof PLUGIN_BUILD_ID === 'string' ? PLUGIN_BUILD_ID : null,
    runtime_id: chrome.runtime?.id || null,
    extension_id: chrome.runtime?.id || null,
    auth_updated_at: Number.isFinite(Number(authUpdatedAt)) ? Number(authUpdatedAt) : null,
    user: user || null,
  };

  await broadcastAuthStateChanged(payload);
}

/**
 * 使用共享规则识别后台采集平台；依赖由 importScripts 在启动时加载。
 * @param {string} url 请求或最终页面地址。
 * @returns {string} 采集平台，无法识别时为 unknown。
 */
function detectCollectPlatformFromUrl(url) {
  return GoldMinerCollectionContract.detectPlatformFromUrl(url);
}

function resolveCollectUrlWithBase(url, baseUrl = '') {
  if (!url) {
    return '';
  }

  try {
    return new URL(String(url), baseUrl || undefined).toString();
  } catch (_) {
    return String(url || '').trim();
  }
}

function parsePddGoodsIdFromCollectUrl(url) {
  if (!url) {
    return '';
  }

  try {
    const parsed = new URL(String(url));
    return parsed.searchParams.get('goods_id') || '';
  } catch (_) {
    const match = String(url).match(/[?&]goods_id=(\d+)/i);
    return match?.[1] || '';
  }
}

function isPddDetailPageUrl(url) {
  if (!url) {
    return false;
  }

  try {
    const parsed = new URL(String(url));
    return (
      /(?:yangkeduo|pinduoduo)\.com/i.test(parsed.hostname || '') &&
      /\/goods(?:1|2)?\.html$/i.test(parsed.pathname || '') &&
      Boolean(parsed.searchParams.get('goods_id'))
    );
  } catch (_) {
    return /(?:yangkeduo|pinduoduo)\.com.*\/goods(?:1|2)?\.html.*[?&]goods_id=\d+/i.test(String(url));
  }
}

function normalizePddListItemContext(rawContext) {
  if (!rawContext || typeof rawContext !== 'object') {
    return null;
  }

  const uniqid = trimBackgroundString(rawContext.uniqid);
  const title = trimBackgroundString(rawContext.title);
  const imageUrl = trimBackgroundString(rawContext.imageUrl);
  const listUrl = resolveCollectUrlWithBase(rawContext.listUrl || '');
  const collectUrl = resolveCollectUrlWithBase(rawContext.collectUrl || '', listUrl || undefined);
  const productId =
    trimBackgroundString(rawContext.productId) ||
    parsePddGoodsIdFromCollectUrl(collectUrl);
  const collectKey = trimBackgroundString(rawContext.collectKey);
  const cardIndex = Number.isFinite(Number(rawContext.cardIndex)) ? Number(rawContext.cardIndex) : null;

  if (!uniqid && !title && !imageUrl) {
    return null;
  }

  return {
    uniqid,
    title,
    imageUrl,
    listUrl,
    collectUrl,
    productId,
    collectKey,
    cardIndex,
  };
}

function normalizePddLiveCardLocator(rawLocator) {
  if (!rawLocator || typeof rawLocator !== 'object') {
    return null;
  }

  const containerPath = Array.isArray(rawLocator.containerPath)
    ? rawLocator.containerPath
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value >= 0)
    : [];
  const clickPath = Array.isArray(rawLocator.clickPath)
    ? rawLocator.clickPath
        .map((value) => Number(value))
        .filter((value) => Number.isInteger(value) && value >= 0)
    : [];

  if (containerPath.length === 0) {
    return null;
  }

  return {
    markerId: trimBackgroundString(rawLocator.markerId || rawLocator.marker_id),
    containerPath,
    clickPath,
    scrollY: Number.isFinite(Number(rawLocator.scrollY ?? rawLocator.scroll_y))
      ? Number(rawLocator.scrollY ?? rawLocator.scroll_y)
      : 0,
    titleSnapshot: trimBackgroundString(rawLocator.titleSnapshot || rawLocator.title_snapshot),
    imageSnapshot: trimBackgroundString(rawLocator.imageSnapshot || rawLocator.image_snapshot),
    uniqidSnapshot: trimBackgroundString(rawLocator.uniqidSnapshot || rawLocator.uniqid_snapshot),
    cardIndex: Number.isInteger(Number(rawLocator.cardIndex ?? rawLocator.card_index))
      ? Number(rawLocator.cardIndex ?? rawLocator.card_index)
      : null,
    collectKey: trimBackgroundString(rawLocator.collectKey || rawLocator.collect_key),
  };
}

function getSiteLoginRequiredMessage(platform) {
  if (platform === 'wildberries') return '请先登录 Wildberries';
  if (platform === 'amazon') return '请先登录 Amazon';
  if (platform === 'ozon') return '请先完成Ozon登录/验证';
  if (platform === 'pdd') return '请先登录拼多多';
  return platform === '1688' ? '请先登录1688' : '请先登录淘宝/天猫';
}

function getSiteVerificationRequiredMessage(platform) {
  if (platform === 'wildberries') return '请先完成 Wildberries 验证';
  if (platform === 'amazon') return '请先完成 Amazon 验证';
  if (platform === 'ozon') return '请先完成Ozon登录/验证';
  if (platform === 'pdd') return '请先完成拼多多验证';
  return platform === '1688' ? '请先完成1688验证' : '请先完成淘宝/天猫验证';
}

function normalizeSiteBlockKind(kind) {
  return kind === 'login' || kind === 'verification' ? kind : null;
}

function getSiteBlockedMessage(platform, blockKind) {
  return normalizeSiteBlockKind(blockKind) === 'verification'
    ? getSiteVerificationRequiredMessage(platform)
    : getSiteLoginRequiredMessage(platform);
}

function normalizeSiteAuthState(state) {
  return state === 'logged_in' || state === 'logged_out' || state === 'unknown'
    ? state
    : 'unknown';
}

function isBlockingSiteAuthState(state) {
  return normalizeSiteAuthState(state) === 'logged_out';
}

function isLikelyLoginTitle(title) {
  const text = String(title || '').trim();
  if (!text) return false;
  if (/^(登录|欢迎登录|请登录|sign in|signin|login)$/i.test(text)) return true;
  if (/^(вход|войти)$/i.test(text)) return true;
  return /登录 - 淘宝|淘宝登录|天猫登录|阿里巴巴登录|欢迎登录|sign in|signin/i.test(text);
}

function isKnownCollectLoginUrl(url, platform) {
  if (!url) return false;

  try {
    const parsed = new URL(url);
    const host = parsed.hostname || '';
    const pathAndSearch = `${parsed.pathname || ''}${parsed.search || ''}`;

    if (
      /(^|\.)(login|passport)\.(taobao|tmall)\.com$/i.test(host) ||
      /(^|\.)(login|auth)\.1688\.com$/i.test(host)
    ) {
      return true;
    }

    if (/^id\.ozon\.ru$/i.test(host)) {
      return true;
    }

    if (/^renzheng\.pinduoduo\.com$/i.test(host)) {
      return true;
    }

    if (/\/member\/login|\/member\/signin|\/account\/signin|\/ap\/signin/i.test(pathAndSearch)) {
      return true;
    }

    if (platform === 'amazon' && /\/(?:ap\/signin|errors\/validateCaptcha|captcha)/i.test(pathAndSearch)) {
      return true;
    }

    if (platform === 'wildberries' && /\/(?:security|captcha|login|lk)(?:\b|\/|\.|_)/i.test(pathAndSearch)) {
      return true;
    }

    if (platform === 'pdd' && /\/(?:login|verification|living-validation)(?:\b|\/|\.|_)/i.test(pathAndSearch)) {
      return true;
    }

    if (platform === 'ozon' && /\/my\/login|\/login(?:\b|\/|\.|_)/i.test(pathAndSearch)) {
      return true;
    }

    if (
      /\/login(?:\b|\/|\.|_)/i.test(pathAndSearch) &&
      !/item\.htm/i.test(pathAndSearch) &&
      !(platform === '1688' && /\/offer\//i.test(pathAndSearch))
    ) {
      return true;
    }
  } catch (_) {
    return /login\.taobao\.com|passport\.taobao\.com|login\.tmall\.com|login\.1688\.com|auth\.1688\.com|id\.ozon\.ru|renzheng\.pinduoduo\.com|amazon\.[^/]+\/ap\/signin|wildberries\.ru\/(?:security|captcha|login|lk)/i.test(String(url));
  }

  return false;
}

function hasMeaningfulCollectedContent(data) {
  if (
    typeof GoldMinerCollectionContract !== 'undefined' &&
    typeof GoldMinerCollectionContract.validateCollectedPayload === 'function'
  ) {
    return GoldMinerCollectionContract.validateCollectedPayload(data).ok === true;
  }
  return Boolean(data && Array.isArray(data.main_images) && data.main_images.length > 0);
}

function getCollectedImageCounts(data) {
  const mainImageCount = Array.isArray(data?.main_images) ? data.main_images.filter(Boolean).length : 0;
  const detailImageCount = Array.isArray(data?.description_images) ? data.description_images.filter(Boolean).length : 0;
  const skuImageCount = (Array.isArray(data?.skus) ? data.skus : []).reduce((sum, sku) => {
    const skuImages = Array.isArray(sku?.sku_image) ? sku.sku_image.filter(Boolean).length : 0;
    const galleryImages = Array.isArray(sku?.main_gallery_images) ? sku.main_gallery_images.filter(Boolean).length : 0;
    return sum + skuImages + galleryImages;
  }, 0);
  return { mainImageCount, detailImageCount, skuImageCount };
}

function getCollectedPayloadGuard(data, currentUrl) {
  const platform = detectCollectPlatformFromUrl(currentUrl || data?.source_visit_url || data?.source_url || '');
  const title = String(data?.source_title || '').trim();
  const sourceUrl = String(currentUrl || data?.source_visit_url || data?.source_url || '');

  if (isKnownCollectLoginUrl(sourceUrl, platform) || isLikelyLoginTitle(title)) {
    return {
      code: 'site_login_required',
      message: getSiteLoginRequiredMessage(platform),
    };
  }

  if (!hasMeaningfulCollectedContent(data)) {
    const validation = typeof GoldMinerCollectionContract !== 'undefined'
      && typeof GoldMinerCollectionContract.validateCollectedPayload === 'function'
      ? GoldMinerCollectionContract.validateCollectedPayload(data)
      : null;
    return {
      code: validation?.code || 'empty_payload',
      message: validation?.message || '采集结果为空',
      details: validation?.details && typeof validation.details === 'object'
        ? validation.details
        : null,
    };
  }

  return null;
}

function createCollectError(message, code) {
  const error = new Error(message);
  error.code = code;
  if (arguments.length >= 3) {
    error.metadata = arguments[2];
  }
  return error;
}

function normalizeCollectRuntimeError(error, platform) {
  const message = typeof error?.message === 'string' && error.message.trim()
    ? error.message.trim()
    : '采集失败';

  // 只有显式字符串错误码可以覆盖采集的默认归类。
  const code = trimBackgroundString(error?.code);
  if (code) {
    return {
      code,
      message,
      metadata: error?.metadata && typeof error.metadata === 'object' ? error.metadata : null,
    };
  }

  if (/请先登录1688/i.test(message)) {
    return {
      code: 'site_login_required',
      message: '请先登录1688',
    };
  }

  if (/安全验证|人机验证|验证码|sms login|security check|verification|required verification|living-validation/i.test(message)) {
    return {
      code: 'site_verification_required',
      message: getSiteVerificationRequiredMessage(platform),
    };
  }

  if (
    /_m_h5_tk|请先登录淘宝|请先登录天猫|请先登录拼多多|请先完成Ozon登录|详情接口请求失败|login required|请登录淘宝|请登录天猫|请登录拼多多|欢迎登录|登录 - 淘宝|阿里巴巴登录|renzheng\.pinduoduo\.com|вход|id\.ozon\.ru/i.test(message)
  ) {
    return {
      code: 'site_login_required',
      message: getSiteLoginRequiredMessage(platform),
    };
  }

  if (/插件未登录|登录已过期|重新登录|未登录，请先登录/i.test(message)) {
    return {
      code: 'erp_login_required',
      message: '插件未登录，请先登录',
    };
  }

  if (/采集结果为空/i.test(message)) {
    return {
      code: 'empty_payload',
      message: '采集结果为空',
    };
  }

  if (/同步失败/i.test(message)) {
    return {
      code: 'sync_failed',
      message,
    };
  }

  return {
    code: 'runtime_error',
    message,
    metadata: error?.metadata && typeof error.metadata === 'object' ? error.metadata : null,
  };
}

async function recoverPluginSessionAfterAuthFailure(baseUrl, options = {}) {
  const refreshed = await refreshStoredPluginSession(baseUrl, options);
  if (refreshed.success && refreshed.accessToken) {
    return {
      ok: true,
      accessToken: refreshed.accessToken,
      error: '',
      code: '',
      requiresReauth: false,
      temporaryFailure: false,
    };
  }

  const code = typeof refreshed.code === 'string' ? refreshed.code : '';
  const requiresReauth = isPluginSessionTerminalFailureCode(code);
  if (requiresReauth) {
    // 统一刷新出口已清理原环境会话；此处只处理重新认证提示。
    if (options.openAuthTab === true && !options.signal?.aborted) {
      try {
        const url = await buildPluginAuthUrl(chrome.runtime.id, baseUrl);
        if (!options.signal?.aborted) chrome.tabs.create({ url });
      } catch (_) {}
    }
  }

  return {
    ok: false,
    accessToken: null,
    error: refreshed.error || '插件登录已过期，请重新登录',
    code,
    status: refreshed.status,
    requiresReauth,
    temporaryFailure: isPluginSessionTemporaryFailureCode(code),
  };
}

let openPluginAuthTabInFlight = null;

async function openOrFocusPluginAuthTab(baseUrl) {
  if (openPluginAuthTabInFlight) {
    return openPluginAuthTabInFlight;
  }

  openPluginAuthTabInFlight = (async () => {
    const authUrl = await buildPluginAuthUrl(chrome.runtime.id, baseUrl);
    const authOriginPrefix = `${new URL(authUrl).origin}/plugin-auth`;
    const tabs = await chrome.tabs.query({});
    const existing = tabs.find((tab) => typeof tab.url === 'string' && tab.url.startsWith(authOriginPrefix));
    if (existing?.id) {
      await chrome.tabs.update(existing.id, { active: true });
      return { authUrl, tabId: existing.id, reused: true };
    }

    const created = await chrome.tabs.create({ url: authUrl, active: true });
    if (!created?.id) {
      throw new Error('登录页面创建失败');
    }
    return { authUrl, tabId: created.id, reused: false };
  })();

  try {
    return await openPluginAuthTabInFlight;
  } finally {
    openPluginAuthTabInFlight = null;
  }
}

function updateActiveTabState(tabId, patch = {}) {
  if (!tabId) return null;
  const current = activeTabs.get(tabId) || {
    tabId,
    startTime: Date.now(),
  };
  const next = {
    ...current,
    ...patch,
    tabId,
    lastUpdatedAt: Date.now(),
  };
  activeTabs.set(tabId, next);
  return next;
}

function buildWorkerTabDiagnostics(tabId, patch = {}) {
  const current = activeTabs.get(tabId) || {};
  return {
    tab_id: tabId || null,
    requested_url: typeof current.url === 'string' ? current.url : '',
    platform: typeof current.platform === 'string' ? current.platform : '',
    purpose: typeof current.purpose === 'string' ? current.purpose : '',
    start_time: Number.isFinite(Number(current.startTime)) ? Number(current.startTime) : null,
    last_known_status: typeof current.status === 'string' ? current.status : '',
    last_known_url: typeof current.currentUrl === 'string' ? current.currentUrl : '',
    last_pending_url: typeof current.pendingUrl === 'string' ? current.pendingUrl : '',
    saw_complete_event: current.sawCompleteEvent === true,
    last_update_source: typeof current.lastUpdateSource === 'string' ? current.lastUpdateSource : '',
    ready_state: typeof current.readyState === 'string' ? current.readyState : '',
    elapsed_ms: Number.isFinite(Number(current.elapsedMs)) ? Number(current.elapsedMs) : null,
    ...patch,
  };
}

function logWorkerTabLifecycle(stage, details = {}) {
  console.info('[Collect Worker Tab]', stage, details);
}

// Self-contained: Chrome serializes this function into the page context.
function readSiteAuthenticationSignals() {
  const url = new URL(window.location.href);
  const title = String(document.title || '').trim();
  const visibleNative = (node) => {
    if (node.closest('[hidden], [inert], [aria-hidden="true"], #main-plugin, [id^="goldminer-"], [data-extension-root]')) return false;
    const rect = node.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const style = getComputedStyle(node);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    const panel = node.closest('form, [role="dialog"], aside');
    if (panel?.querySelector('[src^="chrome-extension:"], [src^="moz-extension:"]')) return false;
    const action = node.form?.getAttribute('action');
    if (action) {
      try { if (new URL(action, url).hostname !== url.hostname) return false; } catch (_) { return false; }
    }
    return true;
  };
  const loginContext = /\/(?:login|signin|sign-in|ap\/signin)(?:\/|$)/i.test(url.pathname)
    || /^(?:登录|欢迎登录|sign in|signin|login|вход)(?:\s*[-|].*)?$/i.test(title);
  const password = [...document.querySelectorAll('input[type="password"], input[autocomplete="current-password"]')]
    .some((node) => visibleNative(node) && (loginContext || Boolean(node.closest('form[action*="login"], form[action*="signin"]'))));
  const isWb = /(^|\.)wildberries\.ru$/.test(url.hostname);
  const productId = url.pathname.match(/\/catalog\/(\d+)\/detail/)?.[1];
  const heading = String(document.querySelector('h1')?.textContent || '').trim();
  const product = Boolean(productId && (document.querySelector(`[data-testid="${productId}"], [class*="productTitle"]`)
    || (heading && !/captcha|security check|access denied|проверка|подтвердите|вход|登录|验证/i.test(heading))));
  const verificationUrl = /\/(?:security|captcha|verification)(?:\/|$)/i.test(url.pathname);
  const verificationTitle = /captcha|security check|проверка|подтвердите|人机验证|安全验证/i.test(title);
  const wbLogin = /^\/(?:login|lk)(?:\/|$)/i.test(url.pathname);
  const block = isWb ? ((verificationUrl || (!product && verificationTitle)) ? 'verification'
    : (wbLogin || (!product && loginContext) ? 'login' : null)) : null;
  return { currentUrl: url.href, hasPasswordInput: password, wbBlockKind: block, hasProduct: product };
}
async function readSiteAuthenticationSignalsInTab(tabId) {
  const result = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: readSiteAuthenticationSignals });
  return result?.[0]?.result || { hasPasswordInput: false, wbBlockKind: null };
}

async function inspectSiteLoginStateInTab(tabId, url) {
  const platform = detectCollectPlatformFromUrl(url);

  if (!tabId || platform === 'unknown') {
    return {
      currentUrl: String(url || ''),
      title: '',
      loginDetected: false,
      platform,
      siteAuthState: 'unknown',
      siteBlockKind: null,
      siteLoggedIn: false,
    };
  }

  try {
    const siteSignals = await readSiteAuthenticationSignalsInTab(tabId);
    const executionResults = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (targetUrl, siteSignals, platformDomainRules) => {
        function finalizeSiteAuthSnapshot(options = {}) {
          const siteAuthState =
            options.siteAuthState === 'logged_in' || options.siteAuthState === 'logged_out' || options.siteAuthState === 'unknown'
              ? options.siteAuthState
              : 'unknown';
          const siteBlockKind =
            options.siteBlockKind === 'login' || options.siteBlockKind === 'verification'
              ? options.siteBlockKind
              : null;
          const positiveSignals = Array.isArray(options.positiveSignals) ? options.positiveSignals.filter(Boolean) : [];
          const negativeSignals = Array.isArray(options.negativeSignals) ? options.negativeSignals.filter(Boolean) : [];
          const weakNegativeSignals = Array.isArray(options.weakNegativeSignals) ? options.weakNegativeSignals.filter(Boolean) : [];
          const matchedTexts = options.matchedTexts && typeof options.matchedTexts === 'object'
            ? options.matchedTexts
            : {};
          const signals = options.signals && typeof options.signals === 'object'
            ? options.signals
            : {};

          return {
            currentUrl: typeof options.currentUrl === 'string' ? options.currentUrl : '',
            title: typeof options.title === 'string' ? options.title : '',
            platform: typeof options.platform === 'string' ? options.platform : 'unknown',
            siteAuthState,
            siteBlockKind,
            siteLoggedIn: siteAuthState === 'logged_in',
            loginDetected: siteAuthState === 'logged_out',
            loginReason: typeof options.loginReason === 'string' ? options.loginReason : '',
            positiveSignals,
            negativeSignals,
            weakNegativeSignals,
            matchedTexts,
            signals: {
              ...signals,
              positive_signals: positiveSignals,
              negative_signals: negativeSignals,
              weak_negative_signals: weakNegativeSignals,
              matched_texts: matchedTexts,
            },
          };
        }

        /**
         * 页面注入无法访问扩展全局变量，使用后台传入的同一域名表。
         * @param {string} rawUrl 待识别地址，可相对当前页面解析。
         * @returns {string} 真实主机名对应的平台，或 unknown。
         */
        function detectPlatform(rawUrl) {
          if (typeof rawUrl !== 'string' || !rawUrl.trim()) return 'unknown';
          try {
            const parsed = new URL(rawUrl, window.location.href);
            if (!['http:', 'https:'].includes(parsed.protocol)) return 'unknown';
            const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
            return platformDomainRules.find(rule => rule.domains.some(domain => host === domain || host.endsWith(`.${domain}`)))?.platform || 'unknown';
          } catch (_) {
            return 'unknown';
          }
        }

        function isLikelyLoginTitle(title) {
          const text = String(title || '').trim();
          if (!text) return false;
          if (/^(登录|欢迎登录|请登录|sign in|signin|login)$/i.test(text)) return true;
          if (/^(вход|войти)$/i.test(text)) return true;
          return /登录 - 淘宝|淘宝登录|天猫登录|阿里巴巴登录|欢迎登录|sign in|signin/i.test(text);
        }

        function isKnownLoginUrl(rawUrl, currentPlatform) {
          try {
            const parsed = new URL(rawUrl || window.location.href || '');
            const host = parsed.hostname || '';
            const pathAndSearch = `${parsed.pathname || ''}${parsed.search || ''}`;

            if (
              /(^|\.)(login|passport)\.(taobao|tmall)\.com$/i.test(host) ||
              /(^|\.)(login|auth)\.1688\.com$/i.test(host)
            ) {
              return true;
            }

            if (/^id\.ozon\.ru$/i.test(host)) {
              return true;
            }

            if (/^renzheng\.pinduoduo\.com$/i.test(host)) {
              return true;
            }

            if (/\/member\/login|\/member\/signin|\/account\/signin/i.test(pathAndSearch)) {
              return true;
            }

            if (currentPlatform === 'amazon' && /\/(?:ap\/signin|errors\/validateCaptcha|captcha)(?:\b|\/|\.|_)/i.test(pathAndSearch)) {
              return true;
            }

            if (currentPlatform === 'pdd' && /\/(?:login|verification|living-validation)(?:\b|\/|\.|_)/i.test(pathAndSearch)) {
              return true;
            }

            if (currentPlatform === 'ozon' && /\/my\/login|\/login(?:\b|\/|\.|_)/i.test(pathAndSearch)) {
              return true;
            }

            if (
              /\/login(?:\b|\/|\.|_)/i.test(pathAndSearch) &&
              !/item\.htm/i.test(pathAndSearch) &&
              !(currentPlatform === '1688' && /\/offer\//i.test(pathAndSearch))
            ) {
              return true;
            }
          } catch (_) {
            return /login\.taobao\.com|passport\.taobao\.com|login\.tmall\.com|login\.1688\.com|auth\.1688\.com|id\.ozon\.ru|renzheng\.pinduoduo\.com|amazon\.[^/]+\/(?:ap\/signin|errors\/validateCaptcha|captcha)/i.test(String(rawUrl || ''));
          }

          return false;
        }

        const currentPlatform = detectPlatform(targetUrl);
        const currentUrl = window.location.href || '';
        const title = String(document.title || '').trim();
        const bodyText = String(document.body?.innerText || '').slice(0, 5000);
        const cookieText = String(document.cookie || '');
        const hasTaobaoMemberCookie = /(?:^|;\s*)(?:_nk_|tracknick|lgc|dnk|unb|cookie2|_w_tb_nick)=/.test(cookieText);
        const hasAlibabaLoginCookie = /(?:^|;\s*)(?:__cn_logon__|__cn_logon_id|cn_user|loginId|memberId|aliww|cookie2|xman_us_t|xman_us_f|xman_t|xman_f|xman_u|xman_s|xman_lks)=/.test(cookieText);
        const hasMemberCookie =
          currentPlatform === '1688'
            ? (hasAlibabaLoginCookie || hasTaobaoMemberCookie)
            : (hasTaobaoMemberCookie || hasAlibabaLoginCookie);
        if (currentPlatform === 'wildberries') {
          const block = siteSignals.currentUrl === currentUrl ? siteSignals.wbBlockKind : null;
          return finalizeSiteAuthSnapshot({ currentUrl, title, platform: currentPlatform,
            siteAuthState: block === 'login' ? 'logged_out' : 'unknown', siteBlockKind: block,
            loginReason: block === 'login' ? 'login_url' : (block ? 'verification_interstitial' : ''),
            signals: { has_product_detail_signal: siteSignals.hasProduct },
          });
        }
        const hasKnownLoginUrl = isKnownLoginUrl(currentUrl, currentPlatform);
        const hasPasswordInput = siteSignals.hasPasswordInput === true;

        const loginSelector = [
          'a[href*="login"]',
          'button[data-spm*="login"]',
          'button',
          'a',
          '[class*="login"] a',
          '[class*="login"] button',
          '[data-role*="login"]',
          '[data-testid*="login"]',
        ].join(',');

        const logoutSelector = [
          'a[href*="logout"]',
          'a[href*="login_out"]',
          'a[href*="member/logout"]',
          'a[href*="signout"]',
          '[data-spm*="logout"]',
        ].join(',');
        const headerAccountTextSelector = [
          '#sm-header a',
          '#sm-header button',
          '#hd a',
          '#hd button',
          '.top-nav a',
          '.top-nav button',
          '.site-nav a',
          '.site-nav button',
          '[class*="topbar"] a',
          '[class*="topbar"] button',
          '[data-spm-anchor-id*="header"] a',
          '[data-spm-anchor-id*="header"] button',
        ].join(',');
        const headerAvatarSelector = [
          '#sm-header img[src*="avatar"]',
          '#hd img[src*="avatar"]',
          '.top-nav img[src*="avatar"]',
          '.site-nav img[src*="avatar"]',
          '[class*="topbar"] img[src*="avatar"]',
          '[data-spm-anchor-id*="header"] img[src*="avatar"]',
          '#sm-header [class*="avatar"] img',
          '#hd [class*="avatar"] img',
          '.top-nav [class*="avatar"] img',
          '.site-nav [class*="avatar"] img',
          '[class*="topbar"] [class*="avatar"] img',
          '[data-spm-anchor-id*="header"] [class*="avatar"] img',
          '#sm-header [class*="user"] img',
          '#hd [class*="user"] img',
          '.top-nav [class*="user"] img',
          '.site-nav [class*="user"] img',
          '[class*="topbar"] [class*="user"] img',
          '[data-spm-anchor-id*="header"] [class*="user"] img',
        ].join(',');
        const headerNicknameSelector = [
          '#sm-header [data-nick]',
          '#hd [data-nick]',
          '.top-nav [data-nick]',
          '.site-nav [data-nick]',
          '[class*="topbar"] [data-nick]',
          '[data-spm-anchor-id*="header"] [data-nick]',
          '#sm-header [class*="nick"]',
          '#hd [class*="nick"]',
          '.top-nav [class*="nick"]',
          '.site-nav [class*="nick"]',
          '[class*="topbar"] [class*="nick"]',
          '[data-spm-anchor-id*="header"] [class*="nick"]',
          '#sm-header [class*="user-name"]',
          '#hd [class*="user-name"]',
          '.top-nav [class*="user-name"]',
          '.site-nav [class*="user-name"]',
          '[class*="topbar"] [class*="user-name"]',
          '[data-spm-anchor-id*="header"] [class*="user-name"]',
        ].join(',');
        const headerAccountHrefSelector = [
          '#sm-header a[href*="i.taobao.com"]',
          '#hd a[href*="i.taobao.com"]',
          '.top-nav a[href*="i.taobao.com"]',
          '.site-nav a[href*="i.taobao.com"]',
          '[class*="topbar"] a[href*="i.taobao.com"]',
          '[data-spm-anchor-id*="header"] a[href*="i.taobao.com"]',
          '#sm-header a[href*="buyertrade"]',
          '#hd a[href*="buyertrade"]',
          '.top-nav a[href*="buyertrade"]',
          '.site-nav a[href*="buyertrade"]',
          '[class*="topbar"] a[href*="buyertrade"]',
          '[data-spm-anchor-id*="header"] a[href*="buyertrade"]',
          '#sm-header a[href*="1688.com/member"]',
          '#hd a[href*="1688.com/member"]',
          '.top-nav a[href*="1688.com/member"]',
          '.site-nav a[href*="1688.com/member"]',
          '[class*="topbar"] a[href*="1688.com/member"]',
          '[data-spm-anchor-id*="header"] a[href*="1688.com/member"]',
          '#sm-header a[href*="workbench"]',
          '#hd a[href*="workbench"]',
          '.top-nav a[href*="workbench"]',
          '.site-nav a[href*="workbench"]',
          '[class*="topbar"] a[href*="workbench"]',
          '[data-spm-anchor-id*="header"] a[href*="workbench"]',
        ].join(',');

        const hasVisibleNodeText = (selector, matcher) => {
          const nodes = Array.from(document.querySelectorAll(selector)).slice(0, 120);
          return nodes.some((node) => {
            const text = String(node.textContent || '').trim();
            if (!text || !matcher.test(text)) {
              return false;
            }
            const rect = node.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          });
        };
        const collectVisibleNodeTexts = (selector, matcher, limit = 12) => {
          const nodes = Array.from(document.querySelectorAll(selector)).slice(0, 120);
          const matches = [];
          for (const node of nodes) {
            const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
            if (!text || !matcher.test(text)) {
              continue;
            }
            const rect = node.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) {
              continue;
            }
            matches.push(text.slice(0, 80));
            if (matches.length >= limit) {
              break;
            }
          }
          return matches;
        };
        const collectVisibleNodeSummaries = (selector, limit = 12) => {
          const nodes = Array.from(document.querySelectorAll(selector)).slice(0, 120);
          const matches = [];
          for (const node of nodes) {
            const rect = node.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) {
              continue;
            }
            const text = String(node.textContent || '').replace(/\s+/g, ' ').trim();
            const dataNick = typeof node.getAttribute === 'function' ? String(node.getAttribute('data-nick') || '').trim() : '';
            const summary = (dataNick || text).slice(0, 80);
            if (!summary) {
              continue;
            }
            matches.push(summary);
            if (matches.length >= limit) {
              break;
            }
          }
          return matches;
        };
        const hasVisibleSelector = (selector) => {
          const nodes = Array.from(document.querySelectorAll(selector)).slice(0, 80);
          return nodes.some((node) => {
            const rect = node.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          });
        };
        const hasVisibleLogout = hasVisibleNodeText(logoutSelector, /退出|登出|注销|logout|sign out/i);
        const headerNicknames = collectVisibleNodeSummaries(headerNicknameSelector);
        const hasHeaderNickname = headerNicknames.length > 0;
        const hasHeaderAccountHref = hasVisibleSelector(headerAccountHrefSelector);
        const titleLooksLikeLogin = isLikelyLoginTitle(title);

        if (currentPlatform === 'amazon') {
          const hasProductDetailSignal = Boolean(
            /\/(?:dp|gp\/product|gp\/aw\/d|product)\/[A-Z0-9]{10}(?:[/?#]|$)/i.test(currentUrl) ||
            document.querySelector(
              '#productTitle, #titleSection, #dp, #ppd, #centerCol, #buybox, #imageBlock, #imgTagWrapperId, #altImages, #corePriceDisplay_desktop_feature_div, #corePrice_feature_div, #price_inside_buybox, #apex_desktop'
            )
          );
          const hasListPageSignal = Boolean(
            document.querySelector(
              '[data-component-type="s-search-result"], [data-asin] h2 a[href*="/dp/"], a[href*="/dp/"][href*="/ref="], a[href*="/gp/product/"], a[href*="/gp/aw/d/"]'
            )
          );
          const hasRecognizableCommerceSignal = hasProductDetailSignal || hasListPageSignal;
          const bodyLooksLikeAmazonVerification =
            /captcha|robot check|enter the characters|type the characters|automated access|unusual traffic|sorry, we just need to make sure|verify your identity|validation|访问受限|验证码|人机验证|机器人验证|请输入您看到的字符/i.test(bodyText) &&
            !hasRecognizableCommerceSignal;
          const bodyLooksLikeAmazonLogin =
            /sign in to continue|sign-in|email or mobile phone number|enter your email or mobile phone number|登录以继续|请先登录/i.test(bodyText) &&
            !hasRecognizableCommerceSignal;
          const negativeSignals = [];

          if (hasKnownLoginUrl) {
            negativeSignals.push(/\/(?:errors\/validateCaptcha|captcha)(?:\b|\/|\.|_)/i.test(currentUrl) ? 'verification_url' : 'login_url');
          } else if (hasPasswordInput && !hasRecognizableCommerceSignal) {
            negativeSignals.push('password_input');
          } else if (titleLooksLikeLogin && !hasRecognizableCommerceSignal) {
            negativeSignals.push('login_title');
          }

          const siteBlockKind = bodyLooksLikeAmazonVerification || negativeSignals[0] === 'verification_url'
            ? 'verification'
            : (negativeSignals.length > 0 || bodyLooksLikeAmazonLogin ? 'login' : null);
          const siteAuthState = siteBlockKind === 'login'
            ? 'logged_out'
            : (hasRecognizableCommerceSignal ? 'unknown' : (negativeSignals.length > 0 ? 'logged_out' : 'unknown'));

          return finalizeSiteAuthSnapshot({
            currentUrl,
            title,
            platform: currentPlatform,
            siteAuthState,
            siteBlockKind,
            loginReason: negativeSignals[0] || (siteBlockKind === 'verification' ? 'verification_interstitial' : (siteBlockKind === 'login' ? 'login_interstitial' : '')),
            positiveSignals: hasProductDetailSignal ? ['amazon_product_detail_signal'] : (hasListPageSignal ? ['amazon_list_page_signal'] : []),
            negativeSignals,
            signals: {
              has_product_detail_signal: hasProductDetailSignal,
              has_list_page_signal: hasListPageSignal,
              has_recognizable_commerce_signal: hasRecognizableCommerceSignal,
              body_looks_like_login: bodyLooksLikeAmazonLogin,
              body_looks_like_verification: bodyLooksLikeAmazonVerification,
            },
          });
        }

        if (currentPlatform === '1688') {
          const hasStructuredOfferData = Boolean(
            window.context?.result?.global?.globalData?.model?.offerBaseInfo ||
            window.__INIT_DATA?.globalData?.offerBaseInfo
          );
          const hasDetailPageSignal = Boolean(
            /\/offer\/\d+(\.html)?/i.test(currentUrl) ||
            document.querySelector(
              '#gallery, #detail, [data-module="od_picture_gallery"], [data-module="od_product_description"], .module-od-picture-gallery'
            )
          );
          const hasListPageSignal = Boolean(
            document.querySelector(
              'a[href*="detail.1688.com/offer/"], a[href*="offerId="], a[href*="/offer/"], [data-tracker="offer"], .offer-item, [class*="offerItem"], [class*="search-offer"], [class*="search-item"]'
            )
          );
          const hasHomePageSignal = Boolean(
            document.querySelector(
              'form[action*="s.1688.com"], form[action*="/offer_search/-"], input[placeholder*="搜索"], input[name="keywords"], [class*="nav"], [class*="category"], [class*="industry-market"], [data-spm*="nav"]'
            )
          );
          const hasHeaderAccountEntry =
            hasHeaderNickname ||
            hasHeaderAccountHref ||
            hasVisibleSelector(headerAvatarSelector) ||
            hasVisibleNodeText(
              headerAccountTextSelector,
              /买家中心|工作台|我的阿里|我的1688|消息|旺旺|采购单|进货单|我的采购单|我的订单|收藏夹|购物车/i
            );
          const hasRecognizableLoggedInSignal = hasMemberCookie || hasVisibleLogout || hasHeaderAccountEntry;
          const hasRecognizablePageSignal = hasStructuredOfferData || hasDetailPageSignal || hasListPageSignal || hasHomePageSignal;
          const loginPromptInHeader = hasVisibleNodeText(
            headerAccountTextSelector,
            /请登录|亲，请登录|立即登录|去登录|欢迎登录|sign in|signin/i
          );
          const bodyLooksLike1688Login =
            /登录后可见|请先登录1688|欢迎登录/.test(bodyText) &&
            !hasRecognizableLoggedInSignal &&
            !hasRecognizablePageSignal;
          const bodyLooksLike1688Verification =
            /验证|安全验证|验证码|访问受限|异常/.test(bodyText) &&
            !hasRecognizableLoggedInSignal &&
            !hasRecognizablePageSignal;
          const negativeSignals = [];
          const weakNegativeSignals = [];
          const positiveSignals = [];

          if (hasKnownLoginUrl) {
            negativeSignals.push('login_url');
          } else if (hasPasswordInput && !hasRecognizablePageSignal) {
            negativeSignals.push('password_input');
          } else if (titleLooksLikeLogin && !hasRecognizableLoggedInSignal && !hasRecognizablePageSignal) {
            negativeSignals.push('login_title');
          }

          if (loginPromptInHeader) {
            weakNegativeSignals.push('header_login_prompt');
          }
          if (hasMemberCookie) positiveSignals.push('member_cookie');
          if (hasVisibleLogout) positiveSignals.push('logout_entry');
          if (hasHeaderAccountEntry) positiveSignals.push('header_account_entry');

          const siteAuthState = negativeSignals.length > 0
            ? 'logged_out'
            : (positiveSignals.length > 0 ? 'logged_in' : 'unknown');
          const siteBlockKind = negativeSignals.length > 0
            ? 'login'
            : ((bodyLooksLike1688Login || bodyLooksLike1688Verification) ? 'verification' : null);

          return finalizeSiteAuthSnapshot({
            currentUrl,
            title,
            platform: currentPlatform,
            siteAuthState,
            siteBlockKind,
            loginReason: negativeSignals[0] || (siteBlockKind === 'verification' ? 'verification_interstitial' : ''),
            positiveSignals,
            negativeSignals,
            weakNegativeSignals,
            matchedTexts: {
              header_nicknames: headerNicknames,
            },
            signals: {
              has_member_cookie: hasMemberCookie,
              has_visible_logout: hasVisibleLogout,
              has_header_account_entry: hasHeaderAccountEntry,
              has_structured_offer_data: hasStructuredOfferData,
              has_detail_page_signal: hasDetailPageSignal,
              has_list_page_signal: hasListPageSignal,
              has_home_page_signal: hasHomePageSignal,
              has_recognizable_page_signal: hasRecognizablePageSignal,
              has_recognizable_logged_in_signal: hasRecognizableLoggedInSignal,
              login_prompt_in_header: loginPromptInHeader,
              body_looks_like_login: bodyLooksLike1688Login,
              body_looks_like_verification: bodyLooksLike1688Verification,
            },
          });
        }

        if (currentPlatform === 'ozon') {
          const hasDetailPageSignal = Boolean(
            /\/product\/(?:[^/]+-)?\d+(?:\/|$)/i.test(currentUrl) ||
            document.querySelector(
              '[data-widget="webProductHeading"], [data-widget="webGallery"], [data-widget="webCharacteristics"], [id^="state-webProductHeading-"], [id^="state-webGallery-"]'
            )
          );
          const hasListPageSignal = Boolean(
            document.querySelector('[data-widget="skuGridSimple"] .tile-root, .tile-root a[href*="/product/"]')
          );
          const hasRecognizableProductSignal = hasDetailPageSignal || hasListPageSignal;
          const bodyLooksLikeOzonLogin =
            /войти|вход|подтвердите|подтверждение|verification|security check/i.test(bodyText) &&
            !hasRecognizableProductSignal;
          const negativeSignals = [];
          if (hasKnownLoginUrl) {
            negativeSignals.push('login_url');
          } else if (hasPasswordInput && !hasRecognizableProductSignal) {
            negativeSignals.push('password_input');
          } else if (titleLooksLikeLogin && !hasRecognizableProductSignal) {
            negativeSignals.push('login_title');
          }
          const siteAuthState = negativeSignals.length > 0
            ? 'logged_out'
            : (hasRecognizableProductSignal ? 'logged_in' : 'unknown');
          const siteBlockKind = negativeSignals.length > 0 ? 'login' : (bodyLooksLikeOzonLogin ? 'verification' : null);

          return finalizeSiteAuthSnapshot({
            currentUrl,
            title,
            platform: currentPlatform,
            siteAuthState,
            siteBlockKind,
            loginReason: negativeSignals[0] || (siteBlockKind === 'verification' ? 'verification_interstitial' : ''),
            positiveSignals: hasRecognizableProductSignal ? ['product_signal'] : [],
            negativeSignals,
            signals: {
              has_member_cookie: hasMemberCookie,
              has_recognizable_product_signal: hasRecognizableProductSignal,
              body_looks_like_login: bodyLooksLikeOzonLogin,
            },
          });
        }

        if (currentPlatform === 'pdd') {
          const hasDetailPageSignal = Boolean(
            /\/goods(?:1|2)?\.html(?:\?|$)/i.test(currentUrl) ||
            document.querySelector(
              '#main, [data-testid*="goods"], [class*="goodsDetail"], [class*="goodsBuyPrice"], [class*="goodsAttrList"]'
            )
          );
          const bodyLooksLikePddLogin =
            /登录后查看|请登录|验证|账号异常|安全验证|人机验证|手机号登录|短信登录/i.test(bodyText) &&
            !hasDetailPageSignal;
          const negativeSignals = [];

          if (hasKnownLoginUrl) {
            negativeSignals.push('login_url');
          } else if (hasPasswordInput && !hasDetailPageSignal) {
            negativeSignals.push('password_input');
          } else if (titleLooksLikeLogin && !hasDetailPageSignal) {
            negativeSignals.push('login_title');
          }

          const siteAuthState = negativeSignals.length > 0
            ? 'logged_out'
            : (hasDetailPageSignal ? 'logged_in' : 'unknown');
          const siteBlockKind = negativeSignals.length > 0 ? 'login' : (bodyLooksLikePddLogin ? 'verification' : null);

          return finalizeSiteAuthSnapshot({
            currentUrl,
            title,
            platform: currentPlatform,
            siteAuthState,
            siteBlockKind,
            loginReason: negativeSignals[0] || (siteBlockKind === 'verification' ? 'verification_interstitial' : ''),
            positiveSignals: hasDetailPageSignal ? ['detail_page_signal'] : [],
            negativeSignals,
            signals: {
              has_detail_page_signal: hasDetailPageSignal,
              body_looks_like_login: bodyLooksLikePddLogin,
            },
          });
        }

        if (currentPlatform === 'taobao' || currentPlatform === 'tmall') {
          const currentPath = (() => {
            try {
              return new URL(currentUrl || targetUrl || window.location.href).pathname || '';
            } catch (_) {
              return String(currentUrl || targetUrl || '');
            }
          })();
          const headerLoginPrompts = collectVisibleNodeTexts(
            headerAccountTextSelector,
            /请登录|亲，请登录|欢迎登录|免费注册|立即登录|去登录|sign in|signin/i,
          );
          const headerAccountEntries = collectVisibleNodeTexts(
            headerAccountTextSelector,
            /已买到的宝贝|我的淘宝|我的天猫|购物车|收藏夹|收藏的店铺|联系客服|消息|退出|待收货|待发货|待付款|卖家中心|账号设置|我的订单|个人中心|旺旺/i,
          );
          const hasHeaderLoginPrompt = headerLoginPrompts.length > 0;
          const hasHeaderAccountEntry =
            hasHeaderNickname ||
            hasHeaderAccountHref ||
            hasVisibleSelector(headerAvatarSelector) ||
            headerAccountEntries.length > 0;
          const hasProductDetailSignal = Boolean(
            /(?:^|\/)(?:item|detail)\.htm/i.test(currentPath) ||
            document.querySelector(
              '#J_Title, .tb-main-title, [class*="ItemHeader"], [class*="mainPic"], [class*="Gallery"], meta[property="og:title"], meta[property="og:image"]'
            )
          );
          const hasListPageSignal = Boolean(
            document.querySelector(
              'a[href*="item.taobao.com/item.htm"], a[href*="detail.tmall.com/item.htm"], .SearchCard, [class*="doubleCardWrapper"], [class*="cardWrapper"], [data-spm-anchor-id*="item"]'
            )
          );
          const hasHomePageSignal = Boolean(
            document.querySelector(
              '#J_SiteNav, #J_TSearchForm, form[action*="search.taobao.com/search"], form[action*="list.tmall.com/search_product.htm"], input[placeholder*="搜索"], [class*="channel"], [class*="category"], [class*="service"]'
            )
          );
          const hasRecognizableCommerceSignal = Boolean(
            hasProductDetailSignal || hasListPageSignal || hasHomePageSignal
          );
          const hasRecognizableLoggedInSignal = Boolean(
            hasMemberCookie || hasVisibleLogout || hasHeaderAccountEntry
          );
          const bodyLooksLikeTaobaoLogin =
            /登录后继续|请登录后继续|请先登录后继续|登录后查看|亲，请登录/.test(bodyText) &&
            !hasRecognizableLoggedInSignal &&
            !hasRecognizableCommerceSignal;
          const bodyLooksLikeTaobaoVerification =
            /安全验证|人机验证|验证码|异常|访问受限/.test(bodyText) &&
            !hasRecognizableLoggedInSignal &&
            !hasRecognizableCommerceSignal;
          const negativeSignals = [];
          const weakNegativeSignals = [];
          const positiveSignals = [];

          if (hasKnownLoginUrl) {
            negativeSignals.push('login_url');
          } else if (hasPasswordInput && !hasRecognizableCommerceSignal) {
            negativeSignals.push('password_input');
          } else if (!hasRecognizableLoggedInSignal && !hasRecognizableCommerceSignal && titleLooksLikeLogin) {
            negativeSignals.push('login_title');
          }

          if (!hasRecognizableLoggedInSignal && hasHeaderLoginPrompt) {
            weakNegativeSignals.push('header_login_prompt');
          }
          if (hasMemberCookie) positiveSignals.push('member_cookie');
          if (hasVisibleLogout) positiveSignals.push('logout_entry');
          if (hasHeaderAccountEntry) positiveSignals.push('header_account_entry');

          const siteAuthState = negativeSignals.length > 0
            ? 'logged_out'
            : (positiveSignals.length > 0 ? 'logged_in' : 'unknown');
          const siteBlockKind = negativeSignals.length > 0
            ? 'login'
            : ((bodyLooksLikeTaobaoLogin || bodyLooksLikeTaobaoVerification) ? 'verification' : null);

          return finalizeSiteAuthSnapshot({
            currentUrl,
            title,
            platform: currentPlatform,
            siteAuthState,
            siteBlockKind,
            loginReason: negativeSignals[0] || (siteBlockKind === 'verification' ? 'verification_interstitial' : ''),
            positiveSignals,
            negativeSignals,
            weakNegativeSignals,
            matchedTexts: {
              header_login_prompts: headerLoginPrompts,
              header_account_entries: headerAccountEntries,
              header_nicknames: headerNicknames,
            },
            signals: {
              has_member_cookie: hasMemberCookie,
              has_visible_logout: hasVisibleLogout,
              has_header_account_entry: hasHeaderAccountEntry,
              has_product_detail_signal: hasProductDetailSignal,
              has_list_page_signal: hasListPageSignal,
              has_home_page_signal: hasHomePageSignal,
              has_recognizable_commerce_signal: hasRecognizableCommerceSignal,
              has_recognizable_logged_in_signal: hasRecognizableLoggedInSignal,
              ignored_generic_login_cta: !hasHeaderLoginPrompt && /请登录|亲，请登录|立即登录|去登录/.test(bodyText),
              body_looks_like_login: bodyLooksLikeTaobaoLogin,
              body_looks_like_verification: bodyLooksLikeTaobaoVerification,
            },
          });
        }

        return finalizeSiteAuthSnapshot({
          currentUrl,
          title,
          platform: currentPlatform,
          siteAuthState: hasKnownLoginUrl || (hasPasswordInput && !hasVisibleLogout) || (titleLooksLikeLogin && !hasVisibleLogout)
            ? 'logged_out'
            : 'unknown',
          siteBlockKind: hasKnownLoginUrl || (hasPasswordInput && !hasVisibleLogout) || (titleLooksLikeLogin && !hasVisibleLogout)
            ? 'login'
            : ((/验证|security check|verification|验证码|人机验证/i.test(bodyText) && !hasVisibleLogout) ? 'verification' : null),
          loginReason: hasKnownLoginUrl
            ? 'login_url'
            : ((hasPasswordInput && !hasVisibleLogout)
              ? 'password_input'
              : ((titleLooksLikeLogin && !hasVisibleLogout)
                ? 'login_title'
                : ((/验证|security check|verification|验证码|人机验证/i.test(bodyText) && !hasVisibleLogout) ? 'verification_interstitial' : ''))),
          positiveSignals: hasVisibleLogout ? ['logout_entry'] : [],
          negativeSignals: hasKnownLoginUrl || (hasPasswordInput && !hasVisibleLogout) || (titleLooksLikeLogin && !hasVisibleLogout)
            ? ['generic_login_signal']
            : [],
          signals: {
            has_member_cookie: hasMemberCookie,
            has_visible_logout: hasVisibleLogout,
          },
        });
      },
      args: [url || '', siteSignals, GoldMinerCollectionContract.getPlatformDomainRules()],
    });

    return executionResults?.[0]?.result || {
      currentUrl: String(url || ''),
      title: '',
      loginDetected: false,
      platform,
      siteAuthState: 'unknown',
      siteBlockKind: null,
      siteLoggedIn: false,
    };
  } catch (error) {
    const errorMessage =
      typeof error?.message === 'string'
        ? error.message
        : String(error || '');
    const isBenignTabGoneError =
      /No tab with id|tab .*? not found|tabs?\.(?:get|query|executeScript)|The tab was closed/i.test(errorMessage);

    if (!isBenignTabGoneError) {
      console.warn('[Extension] inspect site login failed:', error);
    }

    return {
      currentUrl: String(url || ''),
      title: '',
      loginDetected: false,
      inspectionFailed: true,
      inspectionSkipped: isBenignTabGoneError,
      platform,
      siteAuthState: 'unknown',
      siteBlockKind: null,
      siteLoggedIn: false,
    };
  }
}

async function assertCollectSiteLoggedIn(tabId, requestedUrl) {
  const snapshot = await inspectSiteLoginStateInTab(tabId, requestedUrl);
  const platform = snapshot.platform && snapshot.platform !== 'unknown'
    ? snapshot.platform
    : detectCollectPlatformFromUrl(snapshot.currentUrl || requestedUrl);
  const currentUrl = String(snapshot.currentUrl || requestedUrl || '');
  const title = String(snapshot.title || '').trim();
  if (platform === 'ozon') {
    throwOzonStop(await ozonRequestBudget.observe({ url: currentUrl, title, loginForm: snapshot.loginReason === 'password_input' }));
  }
  const siteAuthState = normalizeSiteAuthState(snapshot.siteAuthState);
  const siteBlockKind = normalizeSiteBlockKind(snapshot.siteBlockKind);

  if (siteBlockKind === 'verification') {
    throw createCollectError(getSiteVerificationRequiredMessage(platform), 'site_verification_required', {
      current_url: currentUrl,
      title,
      platform,
      site_auth_state: siteAuthState,
      site_block_kind: siteBlockKind,
      login_detected: snapshot.loginDetected === true,
      login_reason: typeof snapshot.loginReason === 'string' ? snapshot.loginReason : '',
      positive_signals: Array.isArray(snapshot.positiveSignals) ? snapshot.positiveSignals : [],
      negative_signals: Array.isArray(snapshot.negativeSignals) ? snapshot.negativeSignals : [],
      weak_negative_signals: Array.isArray(snapshot.weakNegativeSignals) ? snapshot.weakNegativeSignals : [],
      signals: snapshot.signals && typeof snapshot.signals === 'object' ? snapshot.signals : null,
    });
  }

  if (isBlockingSiteAuthState(siteAuthState)) {
    throw createCollectError(getSiteBlockedMessage(platform, siteBlockKind), 'site_login_required', {
      current_url: currentUrl,
      title,
      platform,
      site_auth_state: siteAuthState,
      site_block_kind: siteBlockKind,
      login_detected: snapshot.loginDetected === true,
      login_reason: typeof snapshot.loginReason === 'string' ? snapshot.loginReason : '',
      positive_signals: Array.isArray(snapshot.positiveSignals) ? snapshot.positiveSignals : [],
      negative_signals: Array.isArray(snapshot.negativeSignals) ? snapshot.negativeSignals : [],
      weak_negative_signals: Array.isArray(snapshot.weakNegativeSignals) ? snapshot.weakNegativeSignals : [],
      signals: snapshot.signals && typeof snapshot.signals === 'object' ? snapshot.signals : null,
    });
  }

  return snapshot;
}

async function openPluginDashboard(baseUrl) {
  const dashboardUrl = new URL(await buildDashboardUrl(baseUrl));
  dashboardUrl.searchParams.set('tab', 'overview');
  await chrome.tabs.create({ url: dashboardUrl.toString() });
  return {
    success: true,
    base_url: dashboardUrl.origin,
  };
}

// 校验 Chrome 提供的网页地址；登录时再核对当前环境与来源框架的 origin。
function isAllowedExternalSenderUrl(value, { environmentId, senderOrigin } = {}) {
  if (!value || typeof value !== 'string') {
    return false;
  }

  try {
    const parsed = new URL(value);
    // 开发 worktree 使用独立端口，外部消息按本机 HTTP 主机名识别。
    const isLocalSender = parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isLocalSender && !ALLOWED_EXTERNAL_ORIGINS.includes(parsed.origin)) {
      return false;
    }
    if (senderOrigin !== undefined && senderOrigin !== parsed.origin) {
      return false;
    }
    if (environmentId && (environmentId === 'cn-dev-localhost'
      ? !isLocalSender
      : parsed.origin !== CN_PROD_WEB_BASE_URL)) {
      return false;
    }

    return parsed.pathname === '/plugin-auth' || parsed.pathname.startsWith('/plugin-auth/');
  } catch (_) {
    return false;
  }
}

async function precheckCollectRequest(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const targetUrl =
    typeof request?.url === 'string' && request.url
      ? request.url
      : typeof sender?.tab?.url === 'string'
        ? sender.tab.url
        : '';
  const platform = detectCollectPlatformFromUrl(targetUrl);
  const token = await checkLogin(baseUrl);
  const siteState = await inspectSiteLoginStateInTab(sender?.tab?.id ?? null, targetUrl);
  const resolvedPlatform = siteState.platform && siteState.platform !== 'unknown'
    ? siteState.platform
    : platform;
  const erpLoggedIn = Boolean(token);
  const siteAuthState = normalizeSiteAuthState(siteState.siteAuthState);
  const siteLoggedIn = siteAuthState === 'logged_in';
  const siteBlockKind = normalizeSiteBlockKind(siteState.siteBlockKind);

  return {
    success: true,
    base_url: baseUrl,
    erpLoggedIn,
    siteAuthState,
    siteLoggedIn,
    platform: resolvedPlatform,
    blockReason: !erpLoggedIn
      ? 'erp_login_required'
      : (siteBlockKind === 'verification'
        ? 'site_verification_required'
        : (isBlockingSiteAuthState(siteAuthState) ? 'site_login_required' : null)),
    siteLoginMessage: getSiteBlockedMessage(resolvedPlatform, siteBlockKind),
    siteLoginReason: typeof siteState.loginReason === 'string' ? siteState.loginReason : '',
    siteBlockKind,
    siteLoginPositiveSignals: Array.isArray(siteState.positiveSignals) ? siteState.positiveSignals : [],
    siteLoginNegativeSignals: Array.isArray(siteState.negativeSignals) ? siteState.negativeSignals : [],
    siteLoginSignals: siteState.signals && typeof siteState.signals === 'object' ? siteState.signals : null,
  };
}

async function executePrecisePddLiveCardClick(tabId, rawLocator) {
  const locator = normalizePddLiveCardLocator(rawLocator);
  if (!locator) {
    throw createCollectError('缺少拼多多 live 卡片定位信息', 'pdd_live_card_locator_missing');
  }

  try {
    const executionResults = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (context) => {
        const CONTAINER_ATTR = 'data-goldminer-pdd-container-marker';
        const CLICK_ATTR = 'data-goldminer-pdd-click-marker';

        function normalizeText(value) {
          return String(value || '')
            .replace(/\s+/g, '')
            .trim()
            .toLowerCase();
        }

        function normalizeImage(value) {
          if (!value) return '';
          try {
            const parsed = new URL(String(value), window.location.href);
            return `${parsed.origin}${parsed.pathname}`.toLowerCase();
          } catch (_) {
            return String(value || '').trim().replace(/[?#].*$/, '').toLowerCase();
          }
        }

        function isGoldminerOwnedElement(element) {
          return Boolean(
            element?.closest?.('#goldminer-collector-root') ||
            element?.closest?.('.goldminer-collect-btn') ||
            element?.closest?.('.goldminer-ozon-metrics'),
          );
        }

        function getVisibleElementRect(element) {
          if (!(element instanceof Element)) {
            return null;
          }
          const rect = element.getBoundingClientRect();
          if (!rect || rect.width <= 0 || rect.height <= 0) {
            return null;
          }
          const style = window.getComputedStyle(element);
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
            return null;
          }
          return rect;
        }

        function resolveImageUrlFromNode(imageNode) {
          if (!(imageNode instanceof HTMLImageElement)) {
            return '';
          }
          return String(
            imageNode.getAttribute('data-src') ||
            imageNode.getAttribute('data-original') ||
            imageNode.getAttribute('src') ||
            imageNode.currentSrc ||
            imageNode.src ||
            '',
          ).trim();
        }

        function resolvePrimaryImageNode(container) {
          if (!(container instanceof Element)) {
            return null;
          }
          const strongImage = container.querySelector('img.K5TL3mx3');
          if (strongImage instanceof HTMLImageElement && resolveImageUrlFromNode(strongImage)) {
            return strongImage;
          }
          return Array.from(container.querySelectorAll('img'))
            .filter((node) => node instanceof HTMLImageElement && !isGoldminerOwnedElement(node))
            .map((node) => {
              const rect = getVisibleElementRect(node);
              const width = rect?.width || node.naturalWidth || 0;
              const height = rect?.height || node.naturalHeight || 0;
              return {
                node,
                url: resolveImageUrlFromNode(node),
                area: width * height,
                width,
                height,
              };
            })
            .filter((item) => item.url && item.width >= 64 && item.height >= 64)
            .sort((left, right) => right.area - left.area)[0]?.node || null;
        }

        function findPrimaryImageUrl(container) {
          return resolveImageUrlFromNode(resolvePrimaryImageNode(container));
        }

        function isLikelyTitleText(value) {
          const text = String(value || '').replace(/\s+/g, ' ').trim();
          const compact = normalizeText(text);
          if (compact.length < 4 || compact.length > 120) return false;
          if (/一键采集|打开详情页|采集中|已采集|采集失败|商品页打开/i.test(compact)) return false;
          if (/^[￥¥]?\d+(?:\.\d+)?(?:元|起)?$/.test(compact)) return false;
          if (/^(综合|销量|价格|筛选|搜索|店铺|首页|推荐|分类|购物车|个人中心)$/.test(compact)) return false;
          if (/^(已拼|已抢|已售|月销|销量|全店总售)\d*/.test(compact)) return false;
          return /[\u4e00-\u9fa5A-Za-z0-9]/.test(compact);
        }

        function resolveTitleText(container) {
          if (!(container instanceof Element)) {
            return '';
          }
          const strongTitle = String(container.querySelector('.J9WPy2Wu')?.textContent || '').trim();
          if (strongTitle) {
            return strongTitle;
          }

          const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
              const parent = node.parentElement;
              if (!(parent instanceof Element) || isGoldminerOwnedElement(parent)) {
                return NodeFilter.FILTER_REJECT;
              }
              const text = String(node.textContent || '').trim();
              if (!isLikelyTitleText(text)) {
                return NodeFilter.FILTER_REJECT;
              }
              const rect = getVisibleElementRect(parent);
              if (!rect || rect.width < 40 || rect.height < 8) {
                return NodeFilter.FILTER_REJECT;
              }
              return NodeFilter.FILTER_ACCEPT;
            },
          });
          const candidates = [];
          let node = walker.nextNode();
          while (node && candidates.length < 30) {
            candidates.push(String(node.textContent || '').replace(/\s+/g, ' ').trim());
            node = walker.nextNode();
          }
          candidates.sort((left, right) => normalizeText(right).length - normalizeText(left).length);
          return candidates[0] || '';
        }

        function resolveElementByPath(path, root) {
          if (!(root instanceof Element) || !Array.isArray(path)) {
            return null;
          }

          let current = root;
          for (const step of path) {
            if (!(current instanceof Element)) {
              return null;
            }
            const index = Number(step);
            if (!Number.isInteger(index) || index < 0 || index >= current.children.length) {
              return null;
            }
            current = current.children[index];
          }

          return current instanceof Element ? current : null;
        }

        function resolveClickTarget(container) {
          if (!(container instanceof Element)) {
            return null;
          }

          const markedClickTarget = context.markerId
            ? container.querySelector(`[${CLICK_ATTR}="${context.markerId}"]`)
            : null;
          if (markedClickTarget instanceof Element) {
            return markedClickTarget;
          }

          const primaryImage = resolvePrimaryImageNode(container);
          const imageClickTarget = primaryImage?.closest?.('a[href], [role="link"], [onclick], [data-uniqid]');
          if (imageClickTarget instanceof Element && container.contains(imageClickTarget)) {
            return imageClickTarget;
          }

          return (
            resolveElementByPath(context.clickPath || [], container) ||
            container.querySelector('a[href*="goods"], a[href]') ||
            container.querySelector('.J9WPy2Wu') ||
            container.querySelector('img.K5TL3mx3') ||
            primaryImage ||
            container
          );
        }

        function clickNode(target) {
          if (!(target instanceof Element)) {
            return false;
          }

          const eventInit = {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: window,
          };
          target.dispatchEvent(new MouseEvent('mouseover', eventInit));
          target.dispatchEvent(new MouseEvent('mousedown', eventInit));
          target.dispatchEvent(new MouseEvent('mouseup', eventInit));
          target.dispatchEvent(new MouseEvent('click', eventInit));
          if (typeof target.click === 'function') {
            target.click();
          }
          return true;
        }

        if (Number.isFinite(Number(context.scrollY))) {
          window.scrollTo(0, Number(context.scrollY) || 0);
        }

        const container =
          (context.markerId
            ? document.querySelector(`[${CONTAINER_ATTR}="${context.markerId}"]`)
            : null) ||
          resolveElementByPath(context.containerPath || [], document.documentElement);

        if (!(container instanceof Element)) {
          return {
            clicked: false,
            reason: 'pdd_live_card_not_found',
            currentUrl: window.location.href,
          };
        }

        const currentTitle = resolveTitleText(container);
        const currentUniqid = String(container.getAttribute('data-uniqid') || '').trim();
        const currentImageUrl = findPrimaryImageUrl(container);
        const titleMatches = !context.titleSnapshot || normalizeText(currentTitle) === normalizeText(context.titleSnapshot);
        const uniqidMatches = !context.uniqidSnapshot || currentUniqid === context.uniqidSnapshot;
        const imageMatches = !context.imageSnapshot || normalizeImage(currentImageUrl) === normalizeImage(context.imageSnapshot);
        const valid = titleMatches && (uniqidMatches || (!context.uniqidSnapshot && imageMatches));

        if (!valid) {
          return {
            clicked: false,
            reason: 'pdd_live_card_validation_failed',
            currentUrl: window.location.href,
            diagnostics: {
              expected: {
                title: context.titleSnapshot || '',
                uniqid: context.uniqidSnapshot || '',
                imageUrl: context.imageSnapshot || '',
              },
              actual: {
                title: currentTitle,
                uniqid: currentUniqid,
                imageUrl: currentImageUrl,
              },
              matches: {
                title: titleMatches,
                uniqid: uniqidMatches,
                image: imageMatches,
              },
            },
          };
        }

        const clickTarget = resolveClickTarget(container);
        const clicked = clickNode(clickTarget);
        return {
          clicked,
          currentUrl: window.location.href,
          matched: {
            title: currentTitle,
            uniqid: currentUniqid,
            imageUrl: currentImageUrl,
            clickTag: clickTarget?.tagName || '',
          },
        };
      },
      args: [locator],
    });

    return executionResults?.[0]?.result || {
      clicked: false,
      currentUrl: '',
      reason: 'pdd_live_card_not_found',
    };
  } catch (error) {
    const errorMessage = typeof error?.message === 'string' ? error.message : String(error || '');
    if (/Frame with ID \d+ was removed/i.test(errorMessage)) {
      return {
        clicked: true,
        currentUrl: '',
        frameRemovedAfterClick: true,
      };
    }
    throw error;
  }
}

async function runPddCurrentTabCollectSession(sessionId, tabId, requestedUrl, rawLocator, token) {
  const locator = normalizePddLiveCardLocator(rawLocator);
  let resolvedDetailUrl = '';

  try {
    if (!locator) {
      throw createCollectError('缺少拼多多 live 卡片定位信息', 'pdd_live_card_locator_missing');
    }

    updateActiveTabState(tabId, {
      url: requestedUrl,
      tabId,
      startTime: Date.now(),
      status: activeTabs.get(tabId)?.status || 'active',
      currentUrl: activeTabs.get(tabId)?.currentUrl || requestedUrl,
      pendingUrl: activeTabs.get(tabId)?.pendingUrl || '',
      purpose: 'collect_product_current_tab',
      platform: 'pdd',
      phase: 'pdd_live_card_click',
    });

    const clickResult = await executePrecisePddLiveCardClick(tabId, locator);
    logWorkerTabLifecycle('pdd_live_card_click', {
      ...buildWorkerTabDiagnostics(tabId, {
        phase: 'pdd_live_card_click',
        requested_url: requestedUrl,
      }),
      collect_session_id: sessionId,
      locator_marker_id: locator.markerId,
      locator_card_index: locator.cardIndex,
      clicked: clickResult?.clicked === true,
      matched: clickResult?.matched || null,
      reason: clickResult?.reason || '',
      diagnostics: clickResult?.diagnostics || null,
      frame_removed_after_click: clickResult?.frameRemovedAfterClick === true,
    });

    if (!clickResult?.clicked) {
      const code = trimBackgroundString(clickResult?.reason) || 'pdd_live_card_not_found';
      throw createCollectError(
        code === 'pdd_live_card_validation_failed' ? '拼多多商品卡定位失效' : '未找到拼多多商品卡',
        code,
        clickResult?.diagnostics && typeof clickResult.diagnostics === 'object'
          ? clickResult.diagnostics
          : {
              requested_url: requestedUrl,
              current_url: clickResult?.currentUrl || '',
            },
      );
    }

    await updateCollectSession(sessionId, {
      detailTabId: tabId,
      status: 'waiting_detail_navigation',
      phase: 'waiting_detail_navigation',
      queuePosition: null,
    });

    resolvedDetailUrl = await waitForPddDetailPageNavigation(tabId, { productId: '' }, requestedUrl);

    await updateCollectSession(sessionId, {
      detailTabId: tabId,
      status: 'scraping',
      phase: 'scraping',
      requestedUrl: resolvedDetailUrl,
      detailUrl: resolvedDetailUrl,
      queuePosition: null,
      errorCode: '',
      errorMessage: '',
    });

    let finalResponse = null;
    await executeScrapeTask(
      tabId,
      token,
      (response) => {
        finalResponse = response || null;
      },
      {
        closeTabAfterDone: false,
        requestedUrl: resolvedDetailUrl,
      },
    );

    if (finalResponse?.status === 'success') {
      await updateCollectSession(sessionId, {
        detailTabId: tabId,
        status: 'success',
        phase: 'completed',
        requestedUrl: resolvedDetailUrl,
        detailUrl: resolvedDetailUrl,
        queuePosition: null,
        errorCode: '',
        errorMessage: '',
      });
      return;
    }

    await updateCollectSession(sessionId, {
      detailTabId: tabId,
      status: 'error',
      phase: 'failed',
      requestedUrl: resolvedDetailUrl || requestedUrl,
      detailUrl: resolvedDetailUrl,
      queuePosition: null,
      errorCode: trimBackgroundString(finalResponse?.code) || 'runtime_error',
      errorMessage: trimBackgroundString(finalResponse?.message) || '采集失败',
    });
  } catch (error) {
    const normalizedError = normalizeCollectRuntimeError(error, 'pdd');
    await updateCollectSession(sessionId, {
      detailTabId: tabId,
      status: normalizedError.code === 'worker_tab_closed' ? 'cancelled' : 'error',
      phase: 'failed',
      requestedUrl: resolvedDetailUrl || requestedUrl,
      detailUrl: resolvedDetailUrl,
      queuePosition: null,
      errorCode: normalizedError.code,
      errorMessage: normalizedError.message,
    });
  }
}

async function startCollectProductSession(request, sender) {
  await syncRuntimeBaseUrlFromContext(request, sender);
  const requestedUrl =
    trimBackgroundString(request?.url) ||
    trimBackgroundString(sender?.tab?.url);
  const platform = detectCollectPlatformFromUrl(requestedUrl);

  if (platform !== 'pdd') {
    return {
      success: false,
      status: 'error',
      code: 'unsupported_collect_start',
      message: '当前仅支持拼多多列表页后台详情采集',
    };
  }

  return {
    success: false,
    status: 'error',
    code: 'pdd_list_collect_disabled',
    message: '拼多多列表页采集已停用，请进入详情页采集',
  };
}

const ASPECT_IMAGE_OFFSCREEN_REQUEST_TYPE = 'GOLDMINER_OFFSCREEN_TRANSFORM_AND_UPLOAD';
const ASPECT_IMAGE_OFFSCREEN_PORT_NAME = 'goldminer-aspect-image-offscreen';
let aspectImageOffscreenCreatePromise = null;
const ASPECT_IMAGE_ALLOWED_HOST_SUFFIXES = [
  'taobao.com',
  'tmall.com',
  'tmall.hk',
  '1688.com',
  'yangkeduo.com',
  'pinduoduo.com',
  'pddpic.com',
  'alicdn.com',
  'mmcdn.cn',
  'amazon.com',
  'amazon.co.uk',
  'amazon.de',
  'amazon.fr',
  'amazon.it',
  'amazon.es',
  'amazon.ca',
  'amazon.com.mx',
  'amazon.com.br',
  'amazon.co.jp',
  'media-amazon.com',
  'images-amazon.com',
  'ssl-images-amazon.com',
  'wildberries.ru',
  'wbbasket.ru',
  'wbcontent.net',
  'ozon.ru',
  'ozone.ru',
  'goldmineragent.cn',
  'assets.goldmineragent.cn',
  'assets-dev.goldmineragent.cn',
];

function isAllowedAspectImageSourceUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return ASPECT_IMAGE_ALLOWED_HOST_SUFFIXES.some(
      (suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`),
    );
  } catch (_) {
    return false;
  }
}

async function ensureAspectImageOffscreenDocument() {
  const offscreenUrl = chrome.runtime.getURL('offscreen.html');
  const contexts = typeof chrome.runtime.getContexts === 'function'
    ? await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [offscreenUrl],
      })
    : [];
  if (contexts.length > 0) {
    return;
  }
  if (!aspectImageOffscreenCreatePromise) {
    aspectImageOffscreenCreatePromise = chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['BLOBS'],
      justification: '在用户浏览器中读取、转换跨域商品图片并直传 COS',
    }).finally(() => {
      aspectImageOffscreenCreatePromise = null;
    });
  }
  await aspectImageOffscreenCreatePromise;
}

function sendAspectImageToOffscreen(payload) {
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: ASPECT_IMAGE_OFFSCREEN_PORT_NAME });
    let settled = false;
    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      port.disconnect();
      reject(new Error('插件图片处理超时'));
    }, 120_000);
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      port.disconnect();
      callback();
    };
    port.onMessage.addListener((response) => {
      if (response?.type === 'heartbeat') {
        return;
      }
      if (!response?.success) {
        finish(() => reject(new Error(response?.error || '插件图片处理失败')));
        return;
      }
      finish(() => resolve(response.result));
    });
    port.onDisconnect.addListener(() => {
      if (!settled) {
        finish(() => reject(new Error(chrome.runtime.lastError?.message || '插件图片处理页面无响应')));
      }
    });
    port.postMessage({
      type: ASPECT_IMAGE_OFFSCREEN_REQUEST_TYPE,
      ...payload,
    });
  });
}

async function mapAspectImagesWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await worker(items[index], index);
      }
    },
  );
  await Promise.all(runners);
  return results;
}

async function fetchAspectImageApi(baseUrl, accessToken, path, body, fallbackMessage) {
  let currentAccessToken = accessToken;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: await buildExtensionRequestHeaders({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${currentAccessToken}`,
      }),
      body: JSON.stringify(body),
    });
    await syncRuntimeHeadersFromResponse(response);
    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.success) {
      return payload;
    }
    if (attempt === 0 && (response.status === 401 || response.status === 403)) {
      const refreshed = await refreshStoredPluginSession(baseUrl);
      if (refreshed.success && refreshed.accessToken) {
        currentAccessToken = refreshed.accessToken;
        continue;
      }
    }
    throw new Error(payload?.error || fallbackMessage);
  }
  throw new Error(fallbackMessage);
}

async function prepareAndUploadAspectImages(request, sender) {
  if (!isAspectImageInitiatorUrl(sender?.tab?.url || '', request?.product_id)) {
    throw new Error('插件图片处理仅允许从 GoldMiner Dashboard 或商品编辑页发起');
  }
  const productId = trimBackgroundString(request?.product_id);
  const images = Array.isArray(request?.images) ? request.images : [];
  if (!productId || images.length === 0 || images.length > 20) {
    throw new Error('插件图片处理请求格式错误');
  }
  const normalizedImages = images.map((item) => ({
    source_asset_id: trimBackgroundString(item?.source_asset_id),
    source_url: trimBackgroundString(item?.source_url),
    file_name: trimBackgroundString(item?.file_name),
  }));
  if (
    normalizedImages.some(
      (item) => !item.source_asset_id || !item.source_url || !isAllowedAspectImageSourceUrl(item.source_url),
    )
  ) {
    throw new Error('图片来源不在插件允许的域名范围内');
  }

  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const accessToken = await checkLogin(baseUrl);
  if (!accessToken) {
    throw new Error('浏览器插件未登录或登录已过期');
  }
  await ensureAspectImageOffscreenDocument();
  const taskImages = normalizedImages.map((image) => ({
    ...image,
    task_id: crypto.randomUUID(),
  }));
  try {
    const prepared = await mapAspectImagesWithConcurrency(taskImages, 2, (image) =>
      sendAspectImageToOffscreen({
        operation: 'prepare',
        ...image,
        max_long_side: 1600,
        quality: 0.92,
      }),
    );
    const presignPayload = await fetchAspectImageApi(
      baseUrl,
      accessToken,
      '/api/products/local-images/presign',
      {
        product_id: productId,
        asset_kind: 'derived_3x4',
        files: prepared.map((item) => ({
          client_id: item.task_id,
          name: item.file_name,
          type: item.mime_type,
          size: item.file_size_bytes,
        })),
      },
      '创建图片上传票据失败',
    );
    const tickets = Array.isArray(presignPayload?.data?.tickets)
      ? presignPayload.data.tickets
      : [];
    if (tickets.length !== prepared.length) {
      throw new Error('服务器返回的图片上传票据数量不一致');
    }
    const ticketByClientId = new Map(tickets.map((ticket) => [String(ticket?.client_id || ''), ticket]));
    const uploadItems = prepared.map((item) => {
      const ticket = ticketByClientId.get(item.task_id);
      if (!ticket?.local_image_id || !ticket?.upload?.url || ticket.upload.body_mode !== 'raw') {
        throw new Error('服务器未返回可用的 COS 上传票据');
      }
      return { prepared: item, ticket };
    });
    await mapAspectImagesWithConcurrency(uploadItems, 3, (item) =>
      sendAspectImageToOffscreen({
        operation: 'upload',
        task_id: item.prepared.task_id,
        upload: item.ticket.upload,
      }),
    );
    const completePayload = await fetchAspectImageApi(
      baseUrl,
      accessToken,
      '/api/products/local-images/complete',
      {
        product_id: productId,
        items: uploadItems.map((item) => ({
          local_image_id: item.ticket.local_image_id,
          width: item.prepared.width,
          height: item.prepared.height,
          ticket: item.ticket.upload.ticket,
        })),
      },
      '确认图片上传失败',
    );
    const readyById = new Map(
      (Array.isArray(completePayload?.data?.local_images) ? completePayload.data.local_images : [])
        .map((item) => [item?.id, item]),
    );
    const results = uploadItems.map((item) => {
      const ready = readyById.get(item.ticket.local_image_id);
      if (!ready?.id || !ready?.public_url) {
        throw new Error('服务器未返回已完成图片');
      }
      return {
        source_asset_id: item.prepared.source_asset_id,
        local_asset_id: ready.id,
        public_url: ready.public_url,
        width: item.prepared.width,
        height: item.prepared.height,
      };
    });
    return { success: true, results };
  } finally {
    await Promise.allSettled(
      taskImages.map((image) =>
        sendAspectImageToOffscreen({
          operation: 'release',
          task_id: image.task_id,
        }),
      ),
    );
  }
}

/**
 * 通过共享预算发起 OZON 站点导航，商品采集优先，任务过期时取消。
 * @param {Function} navigate 创建、加载或刷新标签页的函数。
 * @param {object} [execution] 商品采集的执行上下文。
 * @returns {Promise<*>} 浏览器导航操作的结果。
 */
function navigateToOzon(navigate, execution) {
  return startWithPermit((signal) => ozonRequestBudget.acquire(execution ? 0 : 20, signal), () => {
    execution?.assertActive();
    return navigate();
  }, execution?.signal);
}

/**
 * 上报导航结果，发现重定向到登录页或验证页时暂停后续请求。
 * @param {number} tabId 已导航的标签页 ID。
 * @returns {Promise<void>} 未识别到异常时正常返回。
 */
async function observeOzonTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  throwOzonStop(await ozonRequestBudget.observe({ url: tab.url, title: tab.title }));
}

async function injectOzonRequestScript(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: [ozonRequestScript] });
}

// 仅 OZON 原站的登录 Cookie 更新解除登录暂停，验证停用截止独立保留。
chrome.cookies?.onChanged?.addListener(({ cookie, removed, cause }) => {
  if (!removed && cause === 'explicit' && cookie.name === '__Secure-access-token'
      && /(^|\.)ozon\.ru$/i.test(cookie.domain)) {
    void ozonRequestBudget.loginRestored().catch(console.warn);
  }
});

function isOzonBudgetSender(sender) {
  return sender?.tab && /^https?:\/\/(?:[\w-]+\.)*ozon\.ru\.?(?:[/:?#]|$)/i.test(sender.url);
}

// 每个端口只申请一次许可，断开时取消后台队列中对应的一项。
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PERMIT_PORT_NAME) return;
  if (!isOzonBudgetSender(port.sender)) {
    port.disconnect();
    return;
  }
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());
  const reply = (result) => {
    if (!controller.signal.aborted) port.postMessage(result);
  };
  port.onMessage.addListener(function acquirePermit({ page, priority }) {
    port.onMessage.removeListener(acquirePermit);
    const handle = async () => (await ozonRequestBudget.observe(page))
      || ozonRequestBudget.acquire(priority, controller.signal);
    handle().then(reply, (error) => reply({ error: error.message }));
  });
});

async function scrape1688CurrentTab(tabId, tabUrl) {
  if (!/https:\/\/detail\.1688\.com\/offer\/\d+/i.test(String(tabUrl || ''))) {
    throw createCollectError('请先打开一条 1688 商品详情页', 'not_1688_detail');
  }
  const snapshot = await assertCollectSiteLoggedIn(tabId, tabUrl);
  const scrapeResult = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: scrapePageData,
    args: [{
      platformDomainRules: GoldMinerCollectionContract.getPlatformDomainRules(),
      executionDeadline: Date.now() + 120000,
      siteAuthSignals: await readSiteAuthenticationSignalsInTab(tabId),
      requestedUrl: tabUrl,
      finalUrl: snapshot.currentUrl || tabUrl,
      requestedPlatform: '1688',
      resolvedPlatform: '1688',
    }],
  });
  const data = scrapeResult?.[0]?.result;
  if (data?.collect_guard?.code) {
    throw createCollectError(
      data.collect_guard.message || '请先登录1688',
      data.collect_guard.code,
      data.collect_guard.details && typeof data.collect_guard.details === 'object'
        ? data.collect_guard.details
        : null,
    );
  }
  if (!data || !data.source_title || !data.source_platform) {
    throw createCollectError('采集结果为空', 'empty_payload');
  }
  const guard = getCollectedPayloadGuard(data, snapshot.currentUrl || tabUrl);
  if (guard) {
    throw createCollectError(guard.message, guard.code, guard.details || null);
  }
  return data;
}

// 内部消息监听器（来自扩展内部，如 popup）
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === 'LOCAL_COLLECT_1688' || request.type === 'LOCAL_FINE_SCRAPE' || request.type === 'LOCAL_FINE_SAVE') {
    (async () => {
      try {
        const tab = sender?.tab?.id
          ? sender.tab
          : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
        if (!tab?.id) throw createCollectError('没有当前标签页', 'no_active_tab');
        if (request.type === 'LOCAL_FINE_SAVE') {
          if (!request.record || typeof request.record !== 'object') {
            throw createCollectError('没有可保存的配置', 'empty_payload');
          }
          const saved = await Collector1688Save.saveCollectedRecord(request.record);
          sendResponse({ ok: true, saved });
          return;
        }
        const record = await scrape1688CurrentTab(tab.id, tab.url || '');
        if (request.type === 'LOCAL_FINE_SCRAPE') {
          const { collect_debug, ...rest } = record || {};
          sendResponse({ ok: true, record: rest });
          return;
        }
        const saved = await Collector1688Save.saveCollectedRecord(record);
        sendResponse({ ok: true, saved });
      } catch (error) {
        sendResponse({
          ok: false,
          message: error?.message || '采集失败',
          code: trimBackgroundString(error?.code),
        });
      }
    })();
    return true;
  }
  if (request.type === ASPECT_IMAGE_OFFSCREEN_REQUEST_TYPE) {
    return false;
  }
  if (request.type === 'OZON_REQUEST_BUDGET' && isOzonBudgetSender(sender)) {
    ozonRequestBudget.observe(request.evidence).then(sendResponse, (error) => sendResponse({ error: error.message }));
    return true;
  }
  if (request.type === 'PLUGIN_HEALTH_CHECK') {
    sendResponse({
      success: true,
      version: getExtensionVersion() || null,
      build_id: typeof PLUGIN_BUILD_ID === 'string' ? PLUGIN_BUILD_ID : null,
      runtime_id: chrome.runtime.id || null,
      dependencies_loaded:
        typeof GoldMinerCollectionContract !== 'undefined' &&
        typeof GoldMinerCollectionContract.validateCollectedPayload === 'function',
    });
    return false;
  }

  if (request.type === 'RUNTIME_ENVIRONMENT_CHANGED') {
    (async () => {
      resetRuntimeEnvironmentState();
      const baseUrl = await getRuntimeWebBaseUrl();
      // 切回环境时重新唤醒该环境保留的回执，上一轮执行可以先退场。
      scheduleResaleMonitorManualRefreshResume();
      chrome.alarms.create(OZON_GALLERY_ENRICHMENT_ALARM_NAME, { delayInMinutes: 1 });
      sendResponse({
        success: true,
        base_url: baseUrl,
        environment_id: await getPluginEnvironmentId(),
        generation: runtimeEnvironmentGeneration,
      });
    })();
    return true;
  }

  if (request.type === 'PING') {
    (async () => {
      const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
      sendResponse({ success: true, base_url: baseUrl });
    })();
    return true;
  }

  if (request.type === 'PREPARE_AND_UPLOAD_ASPECT_IMAGES') {
    (async () => {
      try {
        sendResponse(await prepareAndUploadAspectImages(request, sender));
      } catch (error) {
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : '插件图片处理失败',
        });
      }
    })();
    return true;
  }

  if (request.type === 'LOGIN_SUCCESS') {
    (async () => {
      await syncRuntimeBaseUrlFromContext(request, sender);
      const success = await handleLoginSuccess(request.token, request.refreshToken, request.user, {
        gmSlot: request.gmSlot,
        appBuildId: request.appBuildId,
      });
      if (success) {
        clearCollectionStatusCache();
        const session = await getStoredPluginSession();
        void notifyAuthStateChanged({
          loggedIn: true,
          user: request.user || session.userInfo || null,
          authUpdatedAt: session.authUpdatedAt,
        });
      }
      sendResponse({ success });
    })();
    return true;
  }

  if (request.type === 'LOGOUT') {
    (async () => {
      await syncRuntimeBaseUrlFromContext(request, sender);
      const success = await handleLogout();
      if (success) {
        void notifyAuthStateChanged({ loggedIn: false });
      }
      sendResponse({ success });
    })();
    return true;
  }

  if (request.type === 'GET_AUTH_STATE') {
    (async () => {
      const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
      wakeResaleMonitorManualRefreshFromServer(baseUrl);
      sendResponse(await getAuthState());
    })();
    return true;
  }

  if (request.type === 'OPEN_PLUGIN_AUTH') {
    (async () => {
      try {
        const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
        const opened = await openOrFocusPluginAuthTab(baseUrl);
        sendResponse({
          success: true,
          base_url: baseUrl,
          auth_url: opened.authUrl,
          tab_id: opened.tabId,
          reused: opened.reused,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : '打开插件登录页失败';
        console.error('[Extension] OPEN_PLUGIN_AUTH failed:', error);
        sendResponse({ success: false, code: 'plugin_auth_open_failed', message });
      }
    })();
    return true;
  }

  if (request.type === 'OPEN_PLUGIN_DASHBOARD') {
    (async () => {
      const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
      sendResponse(await openPluginDashboard(baseUrl));
    })();
    return true;
  }

  if (request.type === 'START_HOT_QUERY_SYNC') {
    (async () => {
      const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
      sendResponse(await startHotQuerySync(request.runId, {
        baseUrl,
        requestedQueryCount: request.requestedQueryCount,
        platform: request.platform,
        targetRuntimeId: request.targetRuntimeId,
      }));
    })();
    return true;
  }

  if (request.type === 'STOP_HOT_QUERY_SYNC') {
    (async () => {
      sendResponse(await stopHotQuerySync(request.runId, {
        targetRuntimeId: request.targetRuntimeId,
      }));
    })();
    return true;
  }

  if (request.type === 'DEBUG_OZON_HOT_QUERY_PAGE') {
    (async () => {
      const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
      sendResponse(await debugOzonHotQueryPage({ baseUrl }));
    })();
    return true;
  }

  if (request.type === 'PRECHECK_COLLECT') {
    (async () => {
      sendResponse(await precheckCollectRequest(request, sender));
    })();
    return true;
  }

  if (request.type === 'GET_WILDBERRIES_DISPLAY_METRICS') {
    (async () => {
      try {
        sendResponse(await handleGetWildberriesDisplayMetrics(request, sender));
      } catch (error) {
        const code = typeof error?.code === 'string' && error.code
          ? error.code
          : 'wildberries_metrics_failed';
        console.warn('[WB Metrics] display metrics handler failed:', {
          code,
          message: error?.message || String(error),
        });
        sendResponse({
          success: false,
          code,
          error: '读取 Wildberries 商品指标失败',
        });
      }
    })();
    return true;
  }

  if (request.type === 'GET_OZON_DISPLAY_METRICS_FAST' || request.type === 'GET_OZON_DISPLAY_METRICS') {
    (async () => {
      sendResponse(await handleGetOzonDisplayMetricsFast(request, sender));
    })();
    return true;
  }

  if (request.type === 'GET_OZON_COOKIE_BINDING_STATE' || request.type === 'GET_OZON_ANALYTICS_BINDING_STATE') {
    (async () => {
      try {
        sendResponse(await handleGetOzonCookieBindingState(request, sender));
      } catch (error) {
        sendResponse({
          success: false,
          code: trimBackgroundString(error?.code) || 'ozon_cookie_state_failed',
          error: error?.message || '查询 Ozon Cookie 状态失败',
        });
      }
    })();
    return true;
  }

  if (request.type === 'BIND_OZON_SELLER_COOKIE' || request.type === 'BIND_OZON_ANALYTICS_COOKIE') {
    (async () => {
      try {
        sendResponse(await handleBindOzonSellerCookie(request, sender));
      } catch (error) {
        sendResponse({
          success: false,
          code: trimBackgroundString(error?.code) || 'ozon_cookie_bind_failed',
          error: error?.message || '绑定 Ozon Cookie 失败',
        });
      }
    })();
    return true;
  }

  if (request.type === 'REFRESH_OZON_DISPLAY_METRICS') {
    (async () => {
      sendResponse(await handleRefreshOzonDisplayMetrics(request, sender));
    })();
    return true;
  }

  if (request.type === 'GET_RESALE_MONITOR_PLUGIN_CHECK_TASKS') {
    (async () => {
      try {
        sendResponse(await fetchResaleMonitorPluginCheckTasks(request, sender));
      } catch (error) {
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : '获取防跟卖插件巡检任务失败',
        });
      }
    })();
    return true;
  }

  if (request.type === 'SUBMIT_RESALE_MONITOR_PLUGIN_CHECK_RESULTS') {
    (async () => {
      try {
        sendResponse(await submitResaleMonitorPluginCheckResults(request, sender));
      } catch (error) {
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : '提交防跟卖插件巡检结果失败',
        });
      }
    })();
    return true;
  }

  if (request.type === 'CHECK_RESALE_MONITOR_PLUGIN_STATUS') {
    (async () => {
      const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
      wakeResaleMonitorManualRefreshFromServer(baseUrl);
      sendResponse(await checkResaleMonitorPluginStatus(request, sender));
    })();
    return true;
  }

  if (request.type === 'VERIFY_RESALE_MONITOR_PLUGIN_AUTH') {
    (async () => {
      const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
      wakeResaleMonitorManualRefreshFromServer(baseUrl);
      sendResponse(await verifyResaleMonitorPluginAuth(request, sender));
    })();
    return true;
  }

  if (request.type === 'START_RESALE_MONITOR_MANUAL_REFRESH') {
    (async () => {
      sendResponse(await startResaleMonitorManualRefresh(request, sender));
    })();
    return true;
  }

  if (request.type === 'GET_ACTIVE_COLLECT_SESSION') {
    (async () => {
      const session = await getCollectSessionByDetailTabId(sender?.tab?.id ?? null);
      sendResponse({
        success: true,
        session: sanitizeCollectSessionForResponse(session),
      });
    })();
    return true;
  }

  if (request.type === 'GET_COLLECT_SESSION_STATES_BY_KEYS') {
    (async () => {
      sendResponse({
        success: true,
        states: await getCollectSessionStatesByKeys(request?.keys),
      });
    })();
    return true;
  }

  if (request.type === 'GET_COLLECTION_STATUS') {
    (async () => {
      try {
        sendResponse(await fetchProductCollectionStatus(request, sender));
      } catch (error) {
        sendResponse({
          success: false,
          code: trimBackgroundString(error?.code) || 'collection_status_failed',
          error: error?.message || '查询采集状态失败',
        });
      }
    })();
    return true;
  }

  if (request.type === 'COLLECTION_STATUS_RESULT') {
    clearCollectionStatusCache();
    sendResponse({ success: true });
    return false;
  }

  if (request.type === 'START_COLLECT_PRODUCT') {
    (async () => {
      sendResponse(await startCollectProductSession(request, sender));
    })();
    return true;
  }

  if (['START_BATCH_COLLECT_PRODUCTS', 'GET_COLLECTION_BATCH', 'RETRY_COLLECTION_BATCH', 'ACK_COLLECTION_BATCH'].includes(request.type)) {
    void handleCollectionBatchRequest(request, sender).then(sendResponse).catch(error => {
      sendResponse({ success: false, error: error?.message || '采集批次操作失败' });
    });
    return true;
  }

  if (request.type === 'FINE_COLLECTION_SKU_TEMPLATES') {
    void handleFineCollectionSkuTemplates(request, sender).then(sendResponse).catch(error => sendResponse({ success: false, error: error?.message || '货号模板请求失败' }));
    return true;
  }

  if (request.type === 'FINE_COLLECTION_SCRAPE' || request.type === 'FINE_COLLECTION_API') {
    void handleFineCollectionRequest(request, sender).then(sendResponse).catch(error => sendResponse({ success: false, error: error?.message || '精细采集失败' }));
    return true;
  }

  if (request.action === "collect_product") {
    addToQueue(
      {
        url: request.url,
        useCurrentTab: Boolean(request.useCurrentTab),
        marketplacePlatforms: normalizeMarketplacePlatforms(request.marketplacePlatforms || request.marketplace_platforms),
        pddListItemContext: normalizePddListItemContext(request.pddListItemContext),
        senderTabId: sender?.tab?.id ?? null,
        senderTabUrl: sender?.tab?.url ?? '',
      },
      sendResponse,
      collectionQueues.interactive,
    );
    return true;
  }

  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  void ozonSellerTabManager.reconcile();
  scheduleResaleMonitorDueCheckAlarm();
  void resumeResaleMonitorManualRefreshFromStorage();
  void runResaleMonitorDueCheckLoop();
  void wakeDashboardBridgeTabs();
});

chrome.runtime.onStartup.addListener(() => {
  void ozonSellerTabManager.reconcile();
  scheduleResaleMonitorDueCheckAlarm();
  void resumeResaleMonitorManualRefreshFromStorage();
  void runResaleMonitorDueCheckLoop();
  void wakeDashboardBridgeTabs();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === OZON_GALLERY_ENRICHMENT_ALARM_NAME) {
    void processOzonGalleryEnrichmentQueue();
  }
  if (alarm?.name === RESALE_MONITOR_ALARM_NAME) {
    void resumeResaleMonitorManualRefreshFromStorage();
  }
  if (alarm?.name === RESALE_MONITOR_DUE_CHECK_ALARM_NAME) {
    void runResaleMonitorDueCheckLoop();
  }
});

scheduleResaleMonitorDueCheckAlarm();
void ozonSellerTabManager.reconcile();
void resumeResaleMonitorManualRefreshFromStorage();
void runResaleMonitorDueCheckLoop();

// 外部消息监听器（来自网页）
chrome.runtime.onMessageExternal.addListener((request, sender, sendResponse) => {
  // 验证发送者是否来自允许的网站
  if (!isAllowedExternalSenderUrl(sender?.url)) {
    console.warn('[Extension] Blocked external sender:', sender?.url);
    return false;
  }

  if (request.type === 'PLUGIN_HEALTH_CHECK') {
    sendResponse({
      success: true,
      version: getExtensionVersion() || null,
      build_id: typeof PLUGIN_BUILD_ID === 'string' ? PLUGIN_BUILD_ID : null,
      runtime_id: chrome.runtime.id || null,
      dependencies_loaded:
        typeof GoldMinerCollectionContract !== 'undefined' &&
        typeof GoldMinerCollectionContract.validateCollectedPayload === 'function',
    });
    return false;
  }

  if (request.type === 'LOGIN_SUCCESS') {
    (async () => {
      const environmentId = await getPluginEnvironmentId();
      if (!isAllowedExternalSenderUrl(sender?.url, { environmentId, senderOrigin: sender?.origin })) {
        sendResponse({ success: false });
        return;
      }
      // 只按插件已选环境初始化运行地址，不使用消息正文里的 baseUrl。
      const baseUrl = await getRuntimeWebBaseUrl();
      const success = await handleLoginSuccess(request.token, request.refreshToken, request.user, {
        environmentId,
        gmSlot: request.gmSlot,
        appBuildId: request.appBuildId,
      });
      if (success) {
        const session = await getStoredPluginSession();
        if (session.environmentId !== environmentId) {
          sendResponse({ success: false });
          return;
        }
        clearCollectionStatusCache();
        wakeResaleMonitorManualRefreshFromServer(baseUrl);
        void notifyAuthStateChanged({
          loggedIn: true,
          user: request.user || session.userInfo || null,
          authUpdatedAt: session.authUpdatedAt,
        });
      }
      sendResponse({ success });
    })();
    return true;
  }

  if (request.type === 'GET_AUTH_STATE') {
    (async () => {
      await syncRuntimeBaseUrlFromContext(request, sender);
      sendResponse(await getAuthState());
    })();
    return true;
  }

  return false;
});

// The embedded editor has no ERP cookies or bearer tokens. Its bridge is limited
// to this endpoint and bound to the source tab, account and environment.
function fineCollectionUserId(auth) {
  return String(auth?.user?.userId || auth?.user?.id || auth?.user?.user_id || '');
}
/**
 * 校验精细采集来源并处理读取或保存请求，商品读取仅进入网页交互队列。
 * @param request 精细读取请求或受限的准备、提交请求
 * @param sender 浏览器提供的来源框架及商品标签页
 * @returns 当前账号环境的读取结果或接口响应；来源失效时抛出错误
 */
async function handleFineCollectionRequest(request, sender) {
  const baseUrl = await getRuntimeWebBaseUrl();
  const frameUrl = new URL(sender?.url || 'about:blank');
  if (frameUrl.origin !== new URL(baseUrl).origin || frameUrl.pathname !== '/plugin-collect' || !sender?.tab?.id || !sender.frameId) {
    throw new Error('精细采集来源无效，请从商品详情页打开');
  }
  const sourceUrl = frameUrl.searchParams.get('source_url');
  const sourceTab = await chrome.tabs.get(sender.tab.id);
  if (!sourceUrl || sourceTab.url !== sourceUrl || detectCollectPlatformFromUrl(sourceUrl) === 'unknown') throw new Error('商品页面已变化，请重新打开精细采集');
  const generation = runtimeEnvironmentGeneration;
  const auth = await getAuthState();
  const userId = fineCollectionUserId(auth);
  if (!auth.logged_in || !userId) throw new Error('登录状态已失效，请重新登录');
  if (request.type === 'FINE_COLLECTION_SCRAPE') {
    // 只读取当前页面，不写入商品，也不等待链接批次占用的执行名额。
    const result = await new Promise(resolve => addToQueue({url: sourceUrl, useCurrentTab: true, previewOnly: true, senderTabId: sender.tab.id, senderTabUrl: sourceUrl}, resolve, collectionQueues.interactive));
    const latest = await getAuthState();
    if (generation !== runtimeEnvironmentGeneration || fineCollectionUserId(latest) !== userId) throw new Error('账号或运行环境已变化，请重新打开精细采集');
    return result?.status === 'success' ? {success: true, data: result.data, userId, generation} : {success: false, error: result?.message || '读取商品失败'};
  }
  if (request.userId !== userId || request.generation !== generation) throw new Error('账号或运行环境已变化，请重新打开精细采集');
  const body = request.body;
  if (!body || !['prepare','submit'].includes(body.fine_collection?.action) || !['ozon','wildberries'].includes(body.marketplace_platform)) throw new Error('精细采集请求格式错误');
  const token = await checkLogin(baseUrl);
  if (!token) throw new Error('请重新登录插件');
  const latest = await getAuthState();
  if (generation !== runtimeEnvironmentGeneration || fineCollectionUserId(latest) !== userId || await getRuntimeWebBaseUrl() !== baseUrl) throw new Error('账号或运行环境已变化，请重新打开精细采集');
  // No automatic retry of writes. The editor retains the same immutable request
  // UUID and configuration until an explicit retry confirms its outcome.
  const response = await fetch(await buildApiProductsUrl(baseUrl), {
    method:'POST', headers:await buildExtensionRequestHeaders({'Content-Type':'application/json','Authorization':`Bearer ${token}`}), body:JSON.stringify(body), signal:AbortSignal.timeout(60000),
  });
  await syncRuntimeHeadersFromResponse(response);
  const result = await response.json();
  if (body.fine_collection.action === 'submit' && response.ok && result.success) clearCollectionStatusCache();
  return {...result, httpStatus: response.status};
}

/**
 * 为精细采集提供受限货号模板请求，校验来源标签页、账号和运行环境后才发送。
 * 仅允许当前用户读取或创建模板；接口地址固定，不向 iframe 返回访问令牌，不自动重试创建。
 * @param request 包含方法、分页或模板字段及账号环境快照的桥接请求
 * @param sender Chrome 提供的真实消息来源
 * @returns 模板接口的业务响应；来源或环境变化时抛出中文错误
 */
async function handleFineCollectionSkuTemplates(request, sender) {
  const baseUrl = await getRuntimeWebBaseUrl();
  const frameUrl = new URL(sender?.url || 'about:blank');
  if (frameUrl.origin !== new URL(baseUrl).origin || frameUrl.pathname !== '/plugin-collect' || !sender?.tab?.id || !sender.frameId) {
    throw new Error('精细采集来源无效，请从商品详情页打开');
  }
  const sourceUrl = frameUrl.searchParams.get('source_url');
  const sourceTab = await chrome.tabs.get(sender.tab.id);
  if (!sourceUrl || sourceTab.url !== sourceUrl || detectCollectPlatformFromUrl(sourceUrl) === 'unknown') throw new Error('商品页面已变化，请重新打开精细采集');
  const generation = runtimeEnvironmentGeneration;
  const auth = await getAuthState();
  const userId = fineCollectionUserId(auth);
  if (!auth.logged_in || !userId) throw new Error('登录状态已失效，请重新登录');
  if (request.userId !== userId || request.generation !== generation) throw new Error('账号或运行环境已变化，请重新打开精细采集');

  // 只构造固定模板接口的 GET/POST，拒绝任意 URL 和其他修改方法。
  const endpoint = new URL('/api/tools/sku-code-templates', baseUrl);
  let body;
  if (request.method === 'GET') {
    if (!Number.isSafeInteger(request.page) || request.page < 1 || request.page > 10000 || typeof request.keyword !== 'string' || Array.from(request.keyword).length > 100) throw new Error('模板筛选参数无效');
    endpoint.searchParams.set('page', String(request.page));
    endpoint.searchParams.set('keyword', request.keyword);
  } else if (request.method === 'POST') {
    const input = request.body;
    if (!input || typeof input.name !== 'string' || typeof input.prefix !== 'string' || typeof input.suffix !== 'string') throw new Error('货号模板格式无效');
    body = { name: input.name, prefix: input.prefix, suffix: input.suffix };
  } else {
    throw new Error('不支持的货号模板操作');
  }

  // 刷新认证后再次确认账号和环境，防止切换期间写入另一用户的模板。
  const token = await checkLogin(baseUrl);
  if (!token) throw new Error('请重新登录插件');
  const latest = await getAuthState();
  if (generation !== runtimeEnvironmentGeneration || fineCollectionUserId(latest) !== userId || await getRuntimeWebBaseUrl() !== baseUrl) throw new Error('账号或运行环境已变化，请重新打开精细采集');
  const response = await fetch(endpoint.toString(), {
    method: request.method,
    headers: await buildExtensionRequestHeaders({ 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }),
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(60000),
  });
  await syncRuntimeHeadersFromResponse(response);
  const result = await response.json();
  if (generation !== runtimeEnvironmentGeneration || fineCollectionUserId(await getAuthState()) !== userId || await getRuntimeWebBaseUrl() !== baseUrl) throw new Error('账号或运行环境已变化，请重新打开精细采集');
  return result;
}

// ==================== 2. 调度系统 ====================

/**
 * 将采集任务放入后台入口指定的队列，不接受网页自行选择队列。
 * @param task 商品来源、目标平台及任务回调
 * @param sendResponse 仅接收本任务结果的回调
 * @param queue 链接批次或网页交互队列
 * @returns 无返回值；入队后尝试启动该队列
 */
function addToQueue(task, sendResponse, queue) {
  queue.pending.push({
    ...task,
    runtimeEnvironmentGeneration,
    sendResponse,
  });
  processQueue(queue);
}

/**
 * 账号或环境切换时统一终止两条队列，防止旧任务跨账号继续执行。
 * @returns 无返回值；旧任务收到失效结果，共享缓存被清空
 */
function resetRuntimeEnvironmentState() {
  runtimeEnvironmentGeneration += 1;
  collectionExecutions.forEach(execution => execution.fail(
    'runtime_environment_changed', '账号或运行环境已变化，请重新采集',
  ));
  for (const queue of Object.values(collectionQueues)) {
    while (queue.pending.length > 0) {
      const task = queue.pending.shift();
      try {
        task?.sendResponse?.({
          status: 'error',
          code: 'runtime_environment_changed',
          message: '插件运行环境已切换，请重新发起操作',
        });
      } catch (_) { /* 页面已关闭时仍继续清理其他任务。 */ }
    }
  }
  clearCollectionStatusCache();
  collectSessionsLoaded = false;
  collectSessionsById = new Map();
  ozonGalleryEnrichmentQueueLoaded = false;
  ozonGalleryEnrichmentQueue = [];
  ozonDisplayMetricsMemoryCache.clear();
  ozonDisplayMetricsRefreshInflight.clear();
  ozonSellerMetricsRefreshInflight.clear();
  resaleMonitorStatusProbeInFlight = null;
  resaleMonitorStatusProbeCache = null;
}

function normalizeBatchCollectUrls(value) {
  const rawItems = Array.isArray(value) ? value : [];
  const seen = new Set();
  const urls = [];

  rawItems.forEach((item) => {
    const rawUrl = trimBackgroundString(item);
    if (!rawUrl) {
      return;
    }

    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return;
      }
      const normalizedUrl = parsed.toString();
      if (seen.has(normalizedUrl)) {
        return;
      }
      seen.add(normalizedUrl);
      urls.push(normalizedUrl);
    } catch (_) {}
  });

  return urls;
}

/**
 * 取得当前账号的批次访问范围，仅允许顶层工作台请求。
 * 本地白名单地址属于同一开发环境；开发与生产仍隔离，写入地址始终沿用插件配置。
 * 校验期间环境变化沿用刷新提示；环境稳定时明确提示网页与插件账号不一致。
 * @param request 网页提交的来源、账号和目标平台
 * @param sender 浏览器提供的真实来源标签页及框架信息
 * @returns 以插件实际地址为准的批次范围；来源或模式不一致时抛出明确提示
 */
async function getCollectionBatchScope(request, sender) {
  if (!sender?.tab?.id || sender.frameId !== 0 || !isDashboardTabUrl(sender.url || sender.tab.url)) {
    throw new Error('请从黄金矿工采集箱操作批次');
  }
  const generation = runtimeEnvironmentGeneration;
  const baseUrl = await getRuntimeWebBaseUrl();
  const senderOrigin = new URL(sender.url || sender.tab.url).origin;
  let requestOrigin = '';
  try { requestOrigin = new URL(request.baseUrl).origin; } catch (_) { /* 无效来源按不匹配处理。 */ }
  if (requestOrigin !== senderOrigin) {
    throw new Error('采集请求与当前网页地址不一致，请关闭采集弹窗后重新打开');
  }
  const runtimeOrigin = new URL(baseUrl).origin;
  // 仅复用现有的两个本地白名单地址，不能扩大到任意主机、协议或端口。
  const senderIsLocal = isLocalWebBaseUrl(senderOrigin);
  const sameLocalEnvironment = senderIsLocal && isLocalWebBaseUrl(runtimeOrigin);
  if (senderOrigin !== runtimeOrigin && !sameLocalEnvironment) {
    throw new Error(`当前网页为 ${senderOrigin}，插件连接 ${runtimeOrigin}。请在插件弹窗中${senderIsLocal ? '开启' : '关闭'}“开发联调模式”后重试`);
  }
  const session = await getStoredPluginSession();
  const userId = fineCollectionUserId({ user: session.userInfo });
  if (!userId || !(session.accessToken || session.refreshToken)) throw new Error('插件未登录，请先登录');
  // 先排除环境变化，再判断账号，避免把环境切换误报为账号不一致。
  if (generation !== runtimeEnvironmentGeneration) throw new Error('账号或运行环境已变化，请刷新页面');
  if (request.userId !== userId) throw new Error('网页与插件登录账号不一致');
  // 访问范围不包含目标平台，切换 OZON/WB 仍查看并锁定当前标签页的同一批次。
  return { tabId: sender.tab.id, userId, baseUrl, generation };
}

/** 创建、查询、确认已读或重试内存批次；重试沿用原商品链接和目标平台。
 * @param request 批次操作及客户端防重标识
 * @param sender 浏览器提供的真实来源
 * @returns 当前账号、标签页及环境的批次快照
 */
async function handleCollectionBatchRequest(request, sender) {
  const scope = await getCollectionBatchScope(request, sender);
  if (request.type === 'GET_COLLECTION_BATCH') {
    return { success: true, batch: collectionBatches.get(scope, request.batchId) };
  }
  if (request.type === 'ACK_COLLECTION_BATCH') {
    if (typeof request.batchId !== 'string' || !Number.isInteger(request.revision) || request.revision < 0) throw new Error('已读参数无效');
    return { success: true, batch: collectionBatches.acknowledge(scope, request.batchId, request.revision) };
  }
  if (request.type === 'RETRY_COLLECTION_BATCH') {
    if (typeof request.retryId !== 'string' || !request.retryId || request.retryId.length > 128 ||
        !Array.isArray(request.rowIds) || request.rowIds.length > 50 || !request.rowIds.every(id => typeof id === 'string')) {
      throw new Error('重试参数无效');
    }
    return { success: true, batch: collectionBatches.retry(scope, request.batchId, request.rowIds, request.retryId) };
  }
  if (typeof request.clientBatchId !== 'string' || !request.clientBatchId || request.clientBatchId.length > 128) {
    throw new Error('缺少有效的客户端批次标识，请刷新页面');
  }
  if (!MARKETPLACE_PLATFORMS.includes(request.marketplacePlatform)) throw new Error('目标平台无效');
  const urls = normalizeBatchCollectUrls(request.urls).slice(0, 50);
  if (!urls.length) throw new Error('请填写有效的采集链接');
  const batch = collectionBatches.create({ ...scope, marketplacePlatform: request.marketplacePlatform }, request.clientBatchId, urls,
    normalizeMarketplacePlatforms(request.marketplacePlatforms || request.marketplace_platforms));
  return { success: true, queued_count: batch.rows.length, batch };
}

/** 执行单项采集；上下文统一负责终态与自建标签页清理，任何异常均反馈当前项。 */
async function processStandardCollectTask(task) {
  let requestedUrl = task?.url || '';

  try {
    const baseUrl = await getRuntimeWebBaseUrl();
    task.execution.assertActive();
    const token = await checkLogin(baseUrl);
    task.execution.assertActive();
    if (!token) {
      throw createCollectError('插件未登录，请先登录', 'erp_login_required');
    }
    const session = await getStoredPluginSession();
    task.execution.userId = fineCollectionUserId({ user: session.userInfo });
    task.execution.assertActive();
    if (task.expectedUserId && (task.expectedUserId !== task.execution.userId || task.expectedBaseUrl !== baseUrl)) {
      throw createCollectError('账号或运行环境已变化，请重新采集', 'runtime_environment_changed');
    }

    const canUseCurrentTab = Boolean(task.senderTabId && task.useCurrentTab);
    const tabId = canUseCurrentTab
      ? task.senderTabId
      : await prepareWorkerTab(task.url, { purpose: 'collect_product', execution: task.execution });

    task.execution.assertActive();
    await assertCollectSiteLoggedIn(tabId, requestedUrl);
    task.execution.assertActive();
    if (
      !canUseCurrentTab &&
      detectCollectPlatformFromUrl(requestedUrl) === 'pdd' &&
      task.pddListItemContext &&
      !isPddDetailPageUrl(requestedUrl)
    ) {
      requestedUrl = await navigatePddListItemToDetailPage(tabId, task.pddListItemContext, requestedUrl);
      await assertCollectSiteLoggedIn(tabId, requestedUrl);
    }
    await executeScrapeTask(tabId, token, task.sendResponse, {
      closeTabAfterDone: false, // 执行上下文统一清理，清理不阻塞队列。
      execution: task.execution,
      requestedUrl,
      baseUrl,
      environmentGeneration: task.runtimeEnvironmentGeneration,
      marketplacePlatforms: task.marketplacePlatforms,
      previewOnly: task.previewOnly === true,
    });
  } catch (err) {
    console.error("❌ 任务失败:", {
      code: trimBackgroundString(err?.code),
      message: err?.message || String(err || ''),
      metadata: err?.metadata && typeof err.metadata === 'object' ? err.metadata : null,
      raw: err,
    });
    const normalizedError = normalizeCollectRuntimeError(err, detectCollectPlatformFromUrl(requestedUrl || task.url));
    try {
      task.sendResponse({
        status: 'error',
        code: normalizedError.code,
        message: normalizedError.message,
        details: normalizedError.metadata || null,
      });
    } catch (e) {}
  }
}

/**
 * 每条队列对所有来源串行执行，两条队列合计最多运行两项；仅等待执行终态，不等待资源清理。
 * @param queue 链接批次或网页交互队列，名额及后续调度始终归属于该队列
 * @returns 无返回值；任务通过各自执行上下文异步结算
 */
function processQueue(queue) {
  while (queue.pending.length > 0 && !queue.active) {
    const task = queue.pending.shift();
    const platform = detectCollectPlatformFromUrl(task?.url || '');
    queue.active = true;

    const execution = GoldMinerCollectionRuntime.createExecution({
      timeoutMs: platform === 'amazon' ? 300_000 : 120_000,
      isCurrent: () => task.runtimeEnvironmentGeneration === runtimeEnvironmentGeneration,
      onResult: response => task.sendResponse(response),
      closeTab: closeTabSafely,
    });
    collectionExecutions.add(execution);
    // 先绑定名额释放，再通知开始；回调异常也必须结算本任务。
    void execution.done.then(() => {
      collectionExecutions.delete(execution);
      queue.active = false;
      setTimeout(() => processQueue(queue), randomDelay(150, 350));
    });
    void (async () => {
      task.onStart?.();
      await processStandardCollectTask({ ...task, execution, sendResponse: execution.finish });
    })().catch(error => {
      execution.fail('runtime_error', error?.message || '采集失败');
    }).finally(() => {
      if (!execution.ended) execution.fail('runtime_error', '采集未返回结果');
    });
  }
}

async function waitForTabComplete(tabId, options = {}) {
    const normalizedOptions = typeof options === 'number'
      ? { timeoutMs: options }
      : (options || {});
    const timeoutMs = Number.isFinite(normalizedOptions.timeoutMs) && normalizedOptions.timeoutMs > 0
      ? normalizedOptions.timeoutMs
      : WORKER_TAB_DEFAULT_TIMEOUT_MS;
    const pollIntervalMs = Number.isFinite(normalizedOptions.pollIntervalMs) && normalizedOptions.pollIntervalMs > 0
      ? normalizedOptions.pollIntervalMs
      : WORKER_TAB_POLL_INTERVAL_MS;
    const phase = typeof normalizedOptions.phase === 'string' && normalizedOptions.phase
      ? normalizedOptions.phase
      : 'load';
    const throwOnTimeout = normalizedOptions.throwOnTimeout !== false;
    const startedAt = Date.now();

    return new Promise((resolve, reject) => {
        let done = false;
        let sawCompleteEvent = false;

        const finish = (success, tab, extra = {}) => {
            if (done) return;
            done = true;
            cleanup();

            updateActiveTabState(tabId, {
              status: tab?.status || activeTabs.get(tabId)?.status || '',
              currentUrl: tab?.url || activeTabs.get(tabId)?.currentUrl || '',
              pendingUrl: tab?.pendingUrl || activeTabs.get(tabId)?.pendingUrl || '',
              sawCompleteEvent: activeTabs.get(tabId)?.sawCompleteEvent === true || sawCompleteEvent,
              elapsedMs: Date.now() - startedAt,
              phase,
            });
            const snapshot = buildWorkerTabDiagnostics(tabId, {
              elapsed_ms: Date.now() - startedAt,
              phase,
              timeout_ms: timeoutMs,
              success,
              ...extra,
            });

            if (success) {
              resolve({
                success: true,
                tab: tab || null,
                snapshot,
              });
              return;
            }

            if (!throwOnTimeout) {
              resolve({
                success: false,
                tab: tab || null,
                snapshot,
              });
              return;
            }

            reject(createCollectError('页面加载超时', 'page_load_timeout', snapshot));
        };

        const cleanup = () => {
            clearTimeout(timer);
            clearInterval(pollTimer);
            chrome.tabs.onUpdated.removeListener(handleUpdated);
            chrome.tabs.onRemoved.removeListener(handleRemoved);
        };

        const applyTabSnapshot = (tab, source) => {
            if (!tab) return false;
            updateActiveTabState(tabId, {
              status: typeof tab.status === 'string' ? tab.status : activeTabs.get(tabId)?.status || '',
              currentUrl: typeof tab.url === 'string' ? tab.url : activeTabs.get(tabId)?.currentUrl || '',
              pendingUrl: typeof tab.pendingUrl === 'string' ? tab.pendingUrl : activeTabs.get(tabId)?.pendingUrl || '',
              sawCompleteEvent: activeTabs.get(tabId)?.sawCompleteEvent === true || sawCompleteEvent,
              lastUpdateSource: source,
              elapsedMs: Date.now() - startedAt,
              phase,
            });

            if (tab.status === 'complete') {
              finish(true, tab, {
                saw_complete_event: sawCompleteEvent,
                resolved_by: source,
              });
              return true;
            }
            return false;
        };

        const handleUpdated = (updatedTabId, changeInfo, updatedTab) => {
            if (done || updatedTabId !== tabId) return;
            if (changeInfo.status === 'complete') {
              sawCompleteEvent = true;
            }
            const mergedTab = updatedTab || {
              id: tabId,
              status: changeInfo.status || activeTabs.get(tabId)?.status || '',
              url: changeInfo.url || activeTabs.get(tabId)?.currentUrl || '',
              pendingUrl: changeInfo.url || activeTabs.get(tabId)?.pendingUrl || '',
            };
            applyTabSnapshot(mergedTab, 'event');
        };

        const handleRemoved = (removedTabId) => {
            if (done || removedTabId !== tabId) return;
            const snapshot = buildWorkerTabDiagnostics(tabId, {
              elapsed_ms: Date.now() - startedAt,
              phase,
              timeout_ms: timeoutMs,
              success: false,
              reason: 'worker_tab_closed',
            });
            cleanup();
            done = true;
            reject(createCollectError('采集中页面被关闭', 'worker_tab_closed', snapshot));
        };

        const timer = setTimeout(() => {
            if (done) return;
            finish(false, null, {
              saw_complete_event: sawCompleteEvent,
              reason: 'timeout',
            });
        }, timeoutMs);

        const pollTimer = setInterval(async () => {
            if (done) return;
            try {
              const tab = await chrome.tabs.get(tabId);
              applyTabSnapshot(tab, 'poll');
            } catch (_) {
              const snapshot = buildWorkerTabDiagnostics(tabId, {
                elapsed_ms: Date.now() - startedAt,
                phase,
                timeout_ms: timeoutMs,
                success: false,
                reason: 'worker_tab_closed',
              });
              cleanup();
              done = true;
              reject(createCollectError('采集页面不存在', 'worker_tab_closed', snapshot));
            }
        }, pollIntervalMs);

        chrome.tabs.onUpdated.addListener(handleUpdated);
        chrome.tabs.onRemoved.addListener(handleRemoved);

        (async () => {
            try {
              const existingTab = await chrome.tabs.get(tabId);
              applyTabSnapshot(existingTab, 'initial');
            } catch (_) {
              const snapshot = buildWorkerTabDiagnostics(tabId, {
                elapsed_ms: Date.now() - startedAt,
                phase,
                timeout_ms: timeoutMs,
                success: false,
                reason: 'worker_tab_closed',
              });
              cleanup();
              done = true;
              reject(createCollectError('采集页面不存在', 'worker_tab_closed', snapshot));
            }
        })();
    });
}

async function inspectOzonCollectPageReadiness(tabId, requestedUrl) {
    try {
      const siteSignals = await readSiteAuthenticationSignalsInTab(tabId);
      const executionResults = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: (targetUrl, siteSignals) => {
          function extractSku(rawUrl) {
            if (!rawUrl) return '';
            try {
              const parsed = new URL(String(rawUrl), window.location.href);
              const match = parsed.pathname.match(/\/product\/(?:[^/]+-)?(\d+)(?:\/|$)/i);
              return match ? match[1] : '';
            } catch (_) {
              const match = String(rawUrl).match(/\/product\/(?:[^/]+-)?(\d+)(?:\/|$)/i);
              return match ? match[1] : '';
            }
          }

          function isKnownOzonLoginUrl(rawUrl) {
            try {
              const parsed = new URL(rawUrl || window.location.href || '');
              const host = parsed.hostname || '';
              const pathAndSearch = `${parsed.pathname || ''}${parsed.search || ''}`;
              return (
                /^id\.ozon\.ru$/i.test(host) ||
                /\/my\/login|\/login(?:\b|\/|\.|_)/i.test(pathAndSearch)
              );
            } catch (_) {
              return /^https?:\/\/id\.ozon\.ru/i.test(String(rawUrl || '')) ||
                /\/my\/login|\/login(?:\b|\/|\.|_)/i.test(String(rawUrl || ''));
            }
          }

          const currentUrl = window.location.href || '';
          const title = String(document.title || '').trim();
          const expectedSku = extractSku(targetUrl);
          const currentSku = extractSku(currentUrl);
          const isProductDetailUrl = /\/product\/(?:[^/]+-)?\d+(?:\/|$)/i.test(window.location.pathname || '');
          const hasHeading = Boolean(document.querySelector('[data-widget="webProductHeading"], [id^="state-webProductHeading-"], h1'));
          const hasGallery = Boolean(
            document.querySelector('[data-widget="webGallery"], [id^="state-webGallery-"], meta[property="og:image"]')
          );
          const hasCharacteristics = Boolean(
            document.querySelector('[data-widget="webCharacteristics"], [id^="state-webCharacteristics-"], [data-widget="webAspects"], [id^="state-webAspects-"]')
          );
          const hasListPageSignal = Boolean(
            document.querySelector('[data-widget="skuGridSimple"] .tile-root, .tile-root a[href*="/product/"]')
          );
          const hasRecognizableProductSignal = Boolean(
            isProductDetailUrl ||
            hasHeading ||
            hasGallery ||
            hasCharacteristics ||
            hasListPageSignal
          );
          const readyState = document.readyState || '';
          const bodyText = String(document.body?.innerText || '').slice(0, 5000);
          const hasPasswordInput = siteSignals.hasPasswordInput === true;
          const looksLikeLoginUrl = isKnownOzonLoginUrl(currentUrl);
          const looksLikeLoginTitle = /^(вход|войти|sign in|signin|login)$/i.test(title);
          const bodyLooksLikeLogin =
            /войти|вход|подтвердите|подтверждение|verification|security check|captcha|robot check|two-factor|2fa/i.test(bodyText) &&
            !hasRecognizableProductSignal;
          const loginDetected = Boolean(
            looksLikeLoginUrl ||
            (hasPasswordInput && !hasRecognizableProductSignal) ||
            bodyLooksLikeLogin ||
            (looksLikeLoginTitle && !hasRecognizableProductSignal)
          );
          let loginReason = '';
          if (looksLikeLoginUrl) {
            loginReason = 'login_url';
          } else if (hasPasswordInput && !hasRecognizableProductSignal) {
            loginReason = 'password_input';
          } else if (bodyLooksLikeLogin) {
            loginReason = 'login_text';
          } else if (looksLikeLoginTitle && !hasRecognizableProductSignal) {
            loginReason = 'login_title';
          }
          const skuMatches = !expectedSku || !currentSku || expectedSku === currentSku;

          return {
            currentUrl,
            title,
            readyState,
            expectedSku,
            currentSku,
            isProductDetailUrl,
            hasHeading,
            hasGallery,
            hasCharacteristics,
            hasRecognizableProductSignal,
            hasListPageSignal,
            hasPasswordInput,
            looksLikeLoginUrl,
            looksLikeLoginTitle,
            bodyLooksLikeLogin,
            loginReason,
            skuMatches,
            loginDetected,
            ready: isProductDetailUrl && skuMatches && (hasHeading || hasGallery),
          };
        },
        args: [requestedUrl, siteSignals],
      });

      return executionResults?.[0]?.result || null;
    } catch (error) {
      return {
        ready: false,
        inspectionFailed: true,
        error: typeof error?.message === 'string' ? error.message : String(error || ''),
      };
    }
}

function isDefinitiveOzonSiteLoginErrorMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') {
    return true;
  }

  if (
    metadata.has_recognizable_product_signal === true ||
    metadata.has_heading === true ||
    metadata.has_gallery === true
  ) {
    return false;
  }

  if (metadata.looks_like_login_url === true || metadata.has_password_input === true) {
    return true;
  }

  const loginReason = typeof metadata.login_reason === 'string' ? metadata.login_reason : '';
  if (loginReason) {
    return true;
  }

  return metadata.login_detected === true;
}

async function waitForOzonProductPageReady(tabId, requestedUrl, options = {}) {
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : OZON_PRODUCT_READY_TIMEOUT_MS;
    const pollIntervalMs = Number.isFinite(options.pollIntervalMs) && options.pollIntervalMs > 0
      ? options.pollIntervalMs
      : OZON_PRODUCT_READY_POLL_INTERVAL_MS;
    const phase = typeof options.phase === 'string' && options.phase
      ? options.phase
      : 'ozon_ready_probe';
    const startedAt = Date.now();
    let lastSnapshot = null;

    while (Date.now() - startedAt < timeoutMs) {
      const snapshot = await inspectOzonCollectPageReadiness(tabId, requestedUrl);
      lastSnapshot = {
        ...buildWorkerTabDiagnostics(tabId, {
          phase,
          timeout_ms: timeoutMs,
          elapsed_ms: Date.now() - startedAt,
        }),
        ready_state: typeof snapshot?.readyState === 'string' ? snapshot.readyState : '',
        last_known_url: typeof snapshot?.currentUrl === 'string' ? snapshot.currentUrl : buildWorkerTabDiagnostics(tabId).last_known_url,
        title: typeof snapshot?.title === 'string' ? snapshot.title : '',
        has_heading: snapshot?.hasHeading === true,
        has_gallery: snapshot?.hasGallery === true,
        has_characteristics: snapshot?.hasCharacteristics === true,
        has_recognizable_product_signal: snapshot?.hasRecognizableProductSignal === true,
        is_product_detail_url: snapshot?.isProductDetailUrl === true,
        login_detected: snapshot?.loginDetected === true,
        login_reason: typeof snapshot?.loginReason === 'string' ? snapshot.loginReason : '',
        has_password_input: snapshot?.hasPasswordInput === true,
        looks_like_login_url: snapshot?.looksLikeLoginUrl === true,
        looks_like_login_title: snapshot?.looksLikeLoginTitle === true,
        body_looks_like_login: snapshot?.bodyLooksLikeLogin === true,
        sku_matches: snapshot?.skuMatches !== false,
        inspection_failed: snapshot?.inspectionFailed === true,
      };

      updateActiveTabState(tabId, {
        currentUrl: typeof snapshot?.currentUrl === 'string' ? snapshot.currentUrl : activeTabs.get(tabId)?.currentUrl || '',
        readyState: typeof snapshot?.readyState === 'string' ? snapshot.readyState : activeTabs.get(tabId)?.readyState || '',
        elapsedMs: Date.now() - startedAt,
        phase,
      });

      if (snapshot?.loginDetected) {
        throw createCollectError(getSiteLoginRequiredMessage('ozon'), 'site_login_required', lastSnapshot);
      }

      if (snapshot?.ready) {
        return {
          success: true,
          snapshot: lastSnapshot,
        };
      }

      await sleep(pollIntervalMs);
    }

    throw createCollectError('Ozon 页面未完成渲染', 'page_not_ready_timeout', lastSnapshot || buildWorkerTabDiagnostics(tabId, {
      phase,
      timeout_ms: timeoutMs,
      elapsed_ms: timeoutMs,
    }));
}

async function inspectWildberriesCollectPageReadiness(tabId, requestedUrl) {
  try {
    const executionResults = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (targetUrl) => {
        const parseProductId = (rawUrl) => {
          const match = String(rawUrl || '').match(/\/catalog\/(\d+)\/detail\.aspx/i);
          return match ? match[1] : '';
        };
        const currentUrl = window.location.href || '';
        const expectedProductId = parseProductId(targetUrl) || parseProductId(currentUrl);
        const productRoot = expectedProductId
          ? document.querySelector(`[data-testid="${expectedProductId}"]`)
          : null;
        const productImage = expectedProductId
          ? document.querySelector(`img[src*="/${expectedProductId}/images/"], img[srcset*="/${expectedProductId}/images/"]`)
          : null;
        const productTitle = productRoot?.querySelector?.('[class*="productTitle"], h2') || null;
        const titleText = String(productTitle?.textContent || '').replace(/\s+/g, ' ').trim();
        const bodyText = String(document.body?.innerText || '').slice(0, 4000);
        const verificationDetected = /captcha|security check|verification|проверка безопасности|подтвердите, что вы не робот/i.test(bodyText)
          && !productRoot
          && !productImage;
        return {
          currentUrl,
          expectedProductId,
          readyState: document.readyState || '',
          hasProductRoot: Boolean(productRoot),
          hasProductImage: Boolean(productImage),
          hasProductTitle: Boolean(titleText && !/^\d[\d\s.,]*$/.test(titleText)),
          verificationDetected,
          ready: Boolean(expectedProductId && (productRoot || productImage) && !verificationDetected),
        };
      },
      args: [requestedUrl || ''],
    });
    return executionResults?.[0]?.result || null;
  } catch (error) {
    return {
      ready: false,
      inspectionFailed: true,
      error: typeof error?.message === 'string' ? error.message : String(error || ''),
    };
  }
}

async function waitForWildberriesProductPageReady(tabId, requestedUrl, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : WILDBERRIES_PRODUCT_READY_TIMEOUT_MS;
  const pollIntervalMs = Number.isFinite(options.pollIntervalMs) && options.pollIntervalMs > 0
    ? options.pollIntervalMs
    : WILDBERRIES_PRODUCT_READY_POLL_INTERVAL_MS;
  const startedAt = Date.now();
  let lastSnapshot = null;

  while (Date.now() - startedAt < timeoutMs) {
    lastSnapshot = await inspectWildberriesCollectPageReadiness(tabId, requestedUrl);
    if (lastSnapshot?.verificationDetected) {
      throw createCollectError(
        getSiteVerificationRequiredMessage('wildberries'),
        'site_verification_required',
        lastSnapshot,
      );
    }
    if (lastSnapshot?.ready) {
      return {
        success: true,
        elapsedMs: Date.now() - startedAt,
        snapshot: lastSnapshot,
      };
    }
    await sleep(pollIntervalMs);
  }

  return {
    success: false,
    elapsedMs: Date.now() - startedAt,
    snapshot: lastSnapshot,
  };
}

/**
 * 创建任务自有标签页，白名单内的站点导航先申请许可，创建晚返回时仍由任务清理。
 * @param {string} url 任务的目标页面。
 * @param {object} [options] 采集用途和可选的执行上下文。
 * @returns {Promise<number>} 就绪标签页的 ID。
 */
async function prepareWorkerTab(url, options = {}) {
    const purpose = typeof options.purpose === 'string' && options.purpose ? options.purpose : 'generic';
    const platform = detectCollectPlatformFromUrl(url);
    options.execution?.assertActive();
    const openTab = () => chrome.tabs.create({ url, active: false });
    const newTab = await (platform === 'ozon' && isOzonRequestUrl(url)
      ? navigateToOzon(openTab, options.execution) : openTab());
    // 创建请求晚于超时返回时，仍登记并关闭本任务创建的标签页。
    options.execution?.ownTab(newTab.id);
    options.execution?.assertActive();

    updateActiveTabState(newTab.id, {
        url,
        tabId: newTab.id,
        startTime: Date.now(),
        status: typeof newTab.status === 'string' ? newTab.status : 'created',
        currentUrl: typeof newTab.url === 'string' ? newTab.url : '',
        pendingUrl: typeof newTab.pendingUrl === 'string' ? newTab.pendingUrl : '',
        purpose,
        platform,
    });

    logWorkerTabLifecycle('created', buildWorkerTabDiagnostics(newTab.id, {
      phase: 'created',
      requested_url: url,
    }));

    const shouldUseOzonForegroundFallback = purpose === 'collect_product' && platform === 'ozon';
    const backgroundLoadResult = await waitForTabComplete(newTab.id, {
      timeoutMs: shouldUseOzonForegroundFallback ? COLLECT_BACKGROUND_LOAD_TIMEOUT_MS : WORKER_TAB_DEFAULT_TIMEOUT_MS,
      pollIntervalMs: WORKER_TAB_POLL_INTERVAL_MS,
      phase: shouldUseOzonForegroundFallback ? 'background_load' : 'load',
      throwOnTimeout: !shouldUseOzonForegroundFallback,
    });

    if (!shouldUseOzonForegroundFallback) {
      logWorkerTabLifecycle('ready', backgroundLoadResult?.snapshot || buildWorkerTabDiagnostics(newTab.id, {
        phase: 'load',
      }));
      await sleep(300);
      return newTab.id;
    }

    if (backgroundLoadResult?.success) {
      logWorkerTabLifecycle('background_load_ready', backgroundLoadResult.snapshot);
      try {
        await observeOzonTab(newTab.id);
        const backgroundReady = await waitForOzonProductPageReady(newTab.id, url, {
          timeoutMs: OZON_PRODUCT_READY_TIMEOUT_MS,
          pollIntervalMs: OZON_PRODUCT_READY_POLL_INTERVAL_MS,
          phase: 'background_ready_probe',
        });
        logWorkerTabLifecycle('background_ready_probe_success', backgroundReady.snapshot);
        await sleep(300);
        return newTab.id;
      } catch (error) {
        if (error?.code === 'captcha_required' || error?.code === 'ozon_not_logged_in') throw error;
        if (error?.code === 'site_login_required') {
          if (isDefinitiveOzonSiteLoginErrorMetadata(error?.metadata)) {
            throw error;
          }
          logWorkerTabLifecycle('background_ready_probe_site_login_suspected_false_positive', error?.metadata || buildWorkerTabDiagnostics(newTab.id, {
            phase: 'background_ready_probe',
          }));
        } else {
          logWorkerTabLifecycle('background_ready_probe_timeout', error?.metadata || buildWorkerTabDiagnostics(newTab.id, {
            phase: 'background_ready_probe',
          }));
        }
      }
    } else {
      logWorkerTabLifecycle('background_load_timeout', backgroundLoadResult?.snapshot || buildWorkerTabDiagnostics(newTab.id, {
        phase: 'background_load',
      }));
    }

    options.execution?.assertActive();
    await activateTab(newTab.id);
    logWorkerTabLifecycle('foreground_activated', buildWorkerTabDiagnostics(newTab.id, {
      phase: 'foreground_load',
    }));

    const foregroundLoadResult = await waitForTabComplete(newTab.id, {
      timeoutMs: COLLECT_FOREGROUND_LOAD_TIMEOUT_MS,
      pollIntervalMs: WORKER_TAB_POLL_INTERVAL_MS,
      phase: 'foreground_load',
      throwOnTimeout: false,
    });
    if (!foregroundLoadResult?.success) {
      logWorkerTabLifecycle('foreground_load_timeout', foregroundLoadResult?.snapshot || buildWorkerTabDiagnostics(newTab.id, {
        phase: 'foreground_load',
      }));
      throw createCollectError('页面加载超时', 'page_load_timeout', foregroundLoadResult?.snapshot || buildWorkerTabDiagnostics(newTab.id, {
        phase: 'foreground_load',
      }));
    }

    logWorkerTabLifecycle('foreground_load_ready', foregroundLoadResult.snapshot);
    const foregroundReady = await waitForOzonProductPageReady(newTab.id, url, {
      timeoutMs: OZON_PRODUCT_READY_TIMEOUT_MS,
      pollIntervalMs: OZON_PRODUCT_READY_POLL_INTERVAL_MS,
      phase: 'foreground_ready_probe',
    });
    logWorkerTabLifecycle('foreground_ready_probe_success', foregroundReady.snapshot);
    await sleep(300);
    return newTab.id;
}

async function executePddListCardClick(tabId, context) {
  try {
    const executionResults = await chrome.scripting.executeScript({
      target: { tabId },
      world: 'MAIN',
      func: (rawContext) => {
        function normalizeText(value) {
          return String(value || '')
            .replace(/\s+/g, '')
            .trim()
            .toLowerCase();
        }

        function normalizeImage(value) {
          if (!value) return '';
          try {
            const parsed = new URL(String(value), window.location.href);
            return `${parsed.origin}${parsed.pathname}`.toLowerCase();
          } catch (_) {
            return String(value || '').trim().replace(/[?#].*$/, '').toLowerCase();
          }
        }

        function isGoldminerOwnedElement(element) {
          return Boolean(
            element?.closest?.('#goldminer-collector-root') ||
            element?.closest?.('.goldminer-collect-btn') ||
            element?.closest?.('.goldminer-ozon-metrics'),
          );
        }

        function getVisibleElementRect(element) {
          if (!(element instanceof Element)) return null;
          const rect = element.getBoundingClientRect();
          if (!rect || rect.width <= 0 || rect.height <= 0) return null;
          const style = window.getComputedStyle(element);
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return null;
          return rect;
        }

        function resolveImageUrlFromNode(imageNode) {
          if (!(imageNode instanceof HTMLImageElement)) return '';
          return String(
            imageNode.getAttribute('data-src') ||
            imageNode.getAttribute('data-original') ||
            imageNode.getAttribute('src') ||
            imageNode.currentSrc ||
            imageNode.src ||
            '',
          ).trim();
        }

        function resolvePrimaryImageNode(container) {
          if (!(container instanceof Element)) return null;
          const strongImage = container.querySelector('img.K5TL3mx3');
          if (strongImage instanceof HTMLImageElement && resolveImageUrlFromNode(strongImage)) {
            return strongImage;
          }
          return Array.from(container.querySelectorAll('img'))
            .filter((node) => node instanceof HTMLImageElement && !isGoldminerOwnedElement(node))
            .map((node) => {
              const rect = getVisibleElementRect(node);
              const width = rect?.width || node.naturalWidth || 0;
              const height = rect?.height || node.naturalHeight || 0;
              return {
                node,
                url: resolveImageUrlFromNode(node),
                area: width * height,
                width,
                height,
              };
            })
            .filter((item) => item.url && item.width >= 64 && item.height >= 64)
            .sort((left, right) => right.area - left.area)[0]?.node || null;
        }

        function findPrimaryImageUrl(container) {
          return resolveImageUrlFromNode(resolvePrimaryImageNode(container));
        }

        function isLikelyTitleText(value) {
          const text = String(value || '').replace(/\s+/g, ' ').trim();
          const compact = normalizeText(text);
          if (compact.length < 4 || compact.length > 120) return false;
          if (/一键采集|打开详情页|采集中|已采集|采集失败|商品页打开/i.test(compact)) return false;
          if (/^[￥¥]?\d+(?:\.\d+)?(?:元|起)?$/.test(compact)) return false;
          if (/^(综合|销量|价格|筛选|搜索|店铺|首页|推荐|分类|购物车|个人中心)$/.test(compact)) return false;
          if (/^(已拼|已抢|已售|月销|销量|全店总售)\d*/.test(compact)) return false;
          return /[\u4e00-\u9fa5A-Za-z0-9]/.test(compact);
        }

        function resolveTitleText(container) {
          if (!(container instanceof Element)) return '';
          const strongTitle = String(container.querySelector('.J9WPy2Wu')?.textContent || '').trim();
          if (strongTitle) return strongTitle;

          const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
              const parent = node.parentElement;
              if (!(parent instanceof Element) || isGoldminerOwnedElement(parent)) {
                return NodeFilter.FILTER_REJECT;
              }
              const text = String(node.textContent || '').trim();
              if (!isLikelyTitleText(text)) {
                return NodeFilter.FILTER_REJECT;
              }
              const rect = getVisibleElementRect(parent);
              if (!rect || rect.width < 40 || rect.height < 8) {
                return NodeFilter.FILTER_REJECT;
              }
              return NodeFilter.FILTER_ACCEPT;
            },
          });
          const candidates = [];
          let node = walker.nextNode();
          while (node && candidates.length < 30) {
            candidates.push(String(node.textContent || '').replace(/\s+/g, ' ').trim());
            node = walker.nextNode();
          }
          candidates.sort((left, right) => normalizeText(right).length - normalizeText(left).length);
          return candidates[0] || '';
        }

        function hasCommerceText(container) {
          const text = String(container?.innerText || container?.textContent || '');
          return /[￥¥]\s*\d|\d+(?:\.\d{1,2})?\s*(?:元|起)|已拼|已抢|已售|月销|销量|拼单|全店总售|品牌热销/i.test(text);
        }

        function isInvalidCardArea(element) {
          if (!(element instanceof Element) || isGoldminerOwnedElement(element)) return true;
          if (element.closest('input, textarea, select, form')) return true;

          let current = element;
          while (current && current !== document.body && current instanceof Element) {
            const rect = getVisibleElementRect(current);
            const style = window.getComputedStyle(current);
            if (
              rect &&
              (style.position === 'fixed' || style.position === 'sticky') &&
              rect.height <= 160 &&
              rect.top <= 160
            ) {
              return true;
            }
            current = current.parentElement;
          }

          const className = String(element.className || '');
          if (/(?:search|filter|sort|nav|tab|toolbar|header|footer|bottom)/i.test(className)) {
            const rect = getVisibleElementRect(element);
            const text = normalizeText(element.textContent || '');
            if (rect && rect.height <= 180 && /(搜索|筛选|综合|销量|价格|推荐|首页|分类|购物车|个人中心)/.test(text)) {
              return true;
            }
          }
          return false;
        }

        function resolveTarget(node) {
          if (!(node instanceof Element)) return null;
          if (node.matches('[data-uniqid]')) return node;
          return node.closest('[data-uniqid]') || node.closest('._2lHHjemB') || resolveGenericCardContainer(node);
        }

        function isStrongCandidateCard(target) {
          if (!(target instanceof Element)) return false;
          const titleNode = target.querySelector('.J9WPy2Wu');
          const imageNode = target.querySelector('img.K5TL3mx3');
          const title = String(titleNode?.textContent || '').trim();
          if (!titleNode || !imageNode || !title) return false;
          const rect = target.getBoundingClientRect();
          return rect.width > 100 && rect.height > 100;
        }

        function isGenericCandidateCard(target) {
          if (!(target instanceof Element) || isInvalidCardArea(target)) return false;
          const rect = getVisibleElementRect(target);
          if (!rect || rect.width < 110 || rect.height < 120) return false;
          if (rect.height > Math.max(900, window.innerHeight * 1.4)) return false;
          if (target === document.body || target === document.documentElement) return false;

          const imageUrl = findPrimaryImageUrl(target);
          const title = resolveTitleText(target);
          if (!imageUrl || !title) return false;

          const hasKnownCardMarker = Boolean(
            target.matches('[data-uniqid], ._2lHHjemB') ||
            target.querySelector('[data-uniqid], .J9WPy2Wu, img.K5TL3mx3'),
          );
          const hasClickableSignal = Boolean(
            target.matches('a[href], [role="link"], [onclick]') ||
            target.querySelector('a[href], [role="link"], [onclick]'),
          );
          return hasKnownCardMarker || hasCommerceText(target) || hasClickableSignal;
        }

        function isCandidateCard(target) {
          return isStrongCandidateCard(target) || isGenericCandidateCard(target);
        }

        function resolveGenericCardContainer(seed) {
          if (!(seed instanceof Element) || isGoldminerOwnedElement(seed)) return null;
          let current = seed;
          let depth = 0;
          while (current && current !== document.body && current instanceof Element && depth <= 7) {
            if (isGenericCandidateCard(current)) {
              return current;
            }
            current = current.parentElement;
            depth += 1;
          }
          return null;
        }

        function addUniqueTarget(targets, target) {
          if (!(target instanceof Element) || targets.length >= 80) return;
          if (isInvalidCardArea(target) || !isCandidateCard(target)) return;
          const existingIndex = targets.findIndex((item) => item === target || item.contains(target) || target.contains(item));
          if (existingIndex >= 0) {
            const existing = targets[existingIndex];
            if (target.contains(existing)) {
              targets[existingIndex] = target;
            }
            return;
          }
          targets.push(target);
        }

        function buildImageSeeds() {
          return Array.from(document.querySelectorAll('img'))
            .map((imageNode) => ({
              imageNode,
              rect: getVisibleElementRect(imageNode),
            }))
            .filter((item) => item.imageNode instanceof HTMLImageElement && item.rect)
            .filter((item) => item.rect.bottom >= -400 && item.rect.top <= window.innerHeight + 1200)
            .filter((item) => item.rect.width >= 64 && item.rect.height >= 64)
            .filter((item) => !isGoldminerOwnedElement(item.imageNode) && resolveImageUrlFromNode(item.imageNode))
            .sort((left, right) => Math.abs(left.rect.top) - Math.abs(right.rect.top))
            .slice(0, 240)
            .map((item) => item.imageNode);
        }

        function buildCandidates(forceGenericScan) {
          const seeds = document.querySelectorAll('[data-uniqid], .J9WPy2Wu, img.K5TL3mx3');
          const targets = [];
          seeds.forEach((node) => {
            addUniqueTarget(targets, resolveTarget(node));
          });
          if (forceGenericScan || targets.length < 4) {
            buildImageSeeds().forEach((imageNode) => {
              if (targets.length >= 80) return;
              addUniqueTarget(targets, resolveGenericCardContainer(imageNode));
            });
          }
          return targets;
        }

        function scoreCandidate(target, index, context) {
          const uniqid = String(target.getAttribute('data-uniqid') || '').trim();
          const title = resolveTitleText(target);
          const imageUrl = findPrimaryImageUrl(target);

          let score = 0;
          if (context.uniqid && uniqid === context.uniqid) score += 120;
          if (context.title && normalizeText(title) === normalizeText(context.title)) score += 40;
          else if (context.title && normalizeText(title).includes(normalizeText(context.title))) score += 24;
          if (context.imageUrl && normalizeImage(imageUrl) === normalizeImage(context.imageUrl)) score += 36;
          if (Number.isInteger(context.cardIndex) && index === context.cardIndex) score += 10;

          return {
            target,
            index,
            uniqid,
            title,
            imageUrl,
            score,
          };
        }

        function clickTarget(candidate) {
          const primaryImage = resolvePrimaryImageNode(candidate.target);
          const imageClickTarget = primaryImage?.closest?.('a[href], [role="link"], [onclick], [data-uniqid]');
          const clickableNode =
            (imageClickTarget instanceof Element && candidate.target.contains(imageClickTarget) ? imageClickTarget : null) ||
            candidate.target.querySelector('a[href*="goods"], a[href]') ||
            candidate.target.querySelector('.J9WPy2Wu') ||
            candidate.target.querySelector('img.K5TL3mx3') ||
            primaryImage ||
            candidate.target;

          if (!(clickableNode instanceof Element)) {
            return false;
          }

          const eventInit = {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: window,
          };
          clickableNode.dispatchEvent(new MouseEvent('mouseover', eventInit));
          clickableNode.dispatchEvent(new MouseEvent('mousedown', eventInit));
          clickableNode.dispatchEvent(new MouseEvent('mouseup', eventInit));
          clickableNode.dispatchEvent(new MouseEvent('click', eventInit));
          if (typeof clickableNode.click === 'function') {
            clickableNode.click();
          }
          return true;
        }

        const context = rawContext && typeof rawContext === 'object' ? rawContext : {};
        const forceGenericScan = /\/search_result\.html$/i.test(window.location.pathname) || /search_result\.html/i.test(String(context.listUrl || ''));
        const candidates = buildCandidates(forceGenericScan)
          .map((target, index) => scoreCandidate(target, index, context))
          .sort((left, right) => right.score - left.score);
        const best = candidates[0] || null;

        if (!best || best.score < 20) {
          return {
            clicked: false,
            currentUrl: window.location.href,
            inspected: candidates.slice(0, 5).map((item) => ({
              uniqid: item.uniqid,
              title: item.title,
              imageUrl: item.imageUrl,
              cardIndex: item.index,
              score: item.score,
            })),
          };
        }

        const clicked = clickTarget(best);
        return {
          clicked,
          currentUrl: window.location.href,
          matched: {
            uniqid: best.uniqid,
            title: best.title,
            imageUrl: best.imageUrl,
            cardIndex: best.index,
            score: best.score,
          },
        };
      },
      args: [context],
    });

    return executionResults?.[0]?.result || {
      clicked: false,
      currentUrl: '',
    };
  } catch (error) {
    const errorMessage = typeof error?.message === 'string' ? error.message : String(error || '');
    if (/Frame with ID \d+ was removed/i.test(errorMessage)) {
      return {
        clicked: true,
        currentUrl: '',
        frameRemovedAfterClick: true,
      };
    }
    throw error;
  }
}

async function waitForPddDetailPageNavigation(tabId, context, requestedUrl) {
  const timeoutMs = 15_000;
  const startedAt = Date.now();
  let lastTab = null;

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const tab = await chrome.tabs.get(tabId);
      lastTab = tab;
      const currentUrl = typeof tab?.url === 'string' ? tab.url : '';
      updateActiveTabState(tabId, {
        currentUrl,
        pendingUrl: typeof tab?.pendingUrl === 'string' ? tab.pendingUrl : activeTabs.get(tabId)?.pendingUrl || '',
        status: typeof tab?.status === 'string' ? tab.status : activeTabs.get(tabId)?.status || '',
        elapsedMs: Date.now() - startedAt,
        phase: 'pdd_detail_navigation',
      });

      if (isPddDetailPageUrl(currentUrl)) {
        const actualGoodsId = parsePddGoodsIdFromCollectUrl(currentUrl);
        if (context.productId && actualGoodsId && actualGoodsId !== context.productId) {
          throw createCollectError('跳到了错误商品详情页', 'pdd_detail_url_mismatch', {
            ...buildWorkerTabDiagnostics(tabId, {
              phase: 'pdd_detail_navigation',
              elapsed_ms: Date.now() - startedAt,
            }),
            expected_goods_id: context.productId,
            actual_goods_id: actualGoodsId,
            current_url: currentUrl,
          });
        }
        if (!actualGoodsId) {
          throw createCollectError('详情页缺少 goods_id', 'pdd_goods_id_missing_after_navigation', {
            ...buildWorkerTabDiagnostics(tabId, {
              phase: 'pdd_detail_navigation',
              elapsed_ms: Date.now() - startedAt,
            }),
            current_url: currentUrl,
          });
        }
        return currentUrl;
      }
    } catch (error) {
      if (trimBackgroundString(error?.code)) {
        throw error;
      }
    }

    await sleep(250);
  }

  throw createCollectError('拼多多详情页打开超时', 'pdd_detail_navigation_timeout', {
    ...buildWorkerTabDiagnostics(tabId, {
      phase: 'pdd_detail_navigation',
      elapsed_ms: Date.now() - startedAt,
    }),
    requested_url: requestedUrl,
    expected_goods_id: context.productId || '',
    current_url: typeof lastTab?.url === 'string' ? lastTab.url : '',
    pending_url: typeof lastTab?.pendingUrl === 'string' ? lastTab.pendingUrl : '',
  });
}

async function navigatePddListItemToDetailPage(tabId, rawContext, requestedUrl) {
  const context = normalizePddListItemContext(rawContext);
  if (!context) {
    throw createCollectError('缺少拼多多列表项上下文', 'pdd_list_card_not_found', {
      ...buildWorkerTabDiagnostics(tabId, {
        phase: 'pdd_detail_navigation',
      }),
      requested_url: requestedUrl,
    });
  }

  logWorkerTabLifecycle('pdd_list_detail_click_start', {
    ...buildWorkerTabDiagnostics(tabId, {
      phase: 'pdd_list_detail_click',
      requested_url: requestedUrl,
    }),
    target_uniqid: context.uniqid,
    target_title: context.title,
    target_goods_id: context.productId,
    target_card_index: context.cardIndex,
  });

  let lastClickResult = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const clickResult = await executePddListCardClick(tabId, context);
    lastClickResult = clickResult;
    logWorkerTabLifecycle('pdd_list_detail_click_attempt', {
      ...buildWorkerTabDiagnostics(tabId, {
        phase: 'pdd_list_detail_click',
        attempt,
      }),
      clicked: clickResult?.clicked === true,
      matched: clickResult?.matched || null,
      inspected: Array.isArray(clickResult?.inspected) ? clickResult.inspected : [],
      frame_removed_after_click: clickResult?.frameRemovedAfterClick === true,
    });
    if (clickResult?.clicked) {
      break;
    }
    await sleep(250);
  }

  if (!lastClickResult?.clicked) {
    throw createCollectError('未找到对应商品卡片', 'pdd_list_card_not_found', {
      ...buildWorkerTabDiagnostics(tabId, {
        phase: 'pdd_list_detail_click',
      }),
      requested_url: requestedUrl,
      target_uniqid: context.uniqid,
      target_title: context.title,
      target_goods_id: context.productId,
      target_card_index: context.cardIndex,
      inspected: Array.isArray(lastClickResult?.inspected) ? lastClickResult.inspected : [],
    });
  }

  const navigationLoadResult = await waitForTabComplete(tabId, {
    timeoutMs: 12_000,
    pollIntervalMs: WORKER_TAB_POLL_INTERVAL_MS,
    phase: 'pdd_detail_navigation_load',
    throwOnTimeout: false,
  });
  logWorkerTabLifecycle(
    navigationLoadResult?.success ? 'pdd_detail_navigation_load_ready' : 'pdd_detail_navigation_load_timeout',
    navigationLoadResult?.snapshot || buildWorkerTabDiagnostics(tabId, { phase: 'pdd_detail_navigation_load' }),
  );

  const resolvedDetailUrl = await waitForPddDetailPageNavigation(tabId, context, requestedUrl);
  logWorkerTabLifecycle('pdd_detail_navigation_success', {
    ...buildWorkerTabDiagnostics(tabId, {
      phase: 'pdd_detail_navigation',
    }),
    resolved_detail_url: resolvedDetailUrl,
    resolved_goods_id: parsePddGoodsIdFromCollectUrl(resolvedDetailUrl),
  });
  await sleep(300);
  return resolvedDetailUrl;
}

/** 尝试关闭任务自有标签页；已被关闭时视为清理完成。 */
async function closeTabSafely(tabId) {
    try {
        await chrome.tabs.remove(tabId);
        activeTabs.delete(tabId);
    } catch (err) {
        activeTabs.delete(tabId);
    }
}

async function activateTab(tabId) {
    try {
        await chrome.tabs.update(tabId, { active: true });
        await chrome.tabs.get(tabId);
    } catch (error) {
        console.warn('[Hot Query Sync] failed to activate tab:', error);
    }
}

async function checkLogin(baseUrl) {
  const sessionState = await ensureStoredPluginSession(baseUrl);
  if (sessionState.loggedIn && sessionState.accessToken) {
      if (sessionState.degraded && sessionState.error) {
        console.warn('[Extension] session verification degraded:', {
          code: sessionState.code,
          error: sessionState.error,
        });
      }
      return sessionState.accessToken;
    }

    if (sessionState.error) {
      console.warn('[Extension] Verify token failed:', {
        code: sessionState.code,
        error: sessionState.error,
      });
    }
    return null;
}

function normalizePricingContextCacheItem(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const cacheVersion = Number(raw.cacheVersion || raw.cache_version);
  const rubToCnyRate = Number(raw.rubToCnyRate);
  const fetchedAt = typeof raw.fetchedAt === 'string' ? raw.fetchedAt : null;
  const effectiveDate = typeof raw.effectiveDate === 'string' ? raw.effectiveDate : null;
  const exchangeRates = {};
  const rawExchangeRates = raw.exchangeRates || raw.exchange_rates;
  if (rawExchangeRates && typeof rawExchangeRates === 'object') {
    Object.keys(rawExchangeRates).forEach((currency) => {
      const normalizedCurrency = String(currency || '').trim().toUpperCase();
      const item = rawExchangeRates[currency];
      const rateValue = Number(item?.rate_value ?? item?.rateValue);
      if (!/^[A-Z]{3}$/.test(normalizedCurrency) || !Number.isFinite(rateValue) || rateValue <= 0) {
        return;
      }
      exchangeRates[normalizedCurrency] = {
        base_currency: String(item?.base_currency || item?.baseCurrency || normalizedCurrency).trim().toUpperCase(),
        quote_currency: String(item?.quote_currency || item?.quoteCurrency || 'CNY').trim().toUpperCase(),
        rate_value: rateValue,
        effective_date: typeof item?.effective_date === 'string'
          ? item.effective_date
          : (typeof item?.effectiveDate === 'string' ? item.effectiveDate : null),
        fetched_at: typeof item?.fetched_at === 'string'
          ? item.fetched_at
          : (typeof item?.fetchedAt === 'string' ? item.fetchedAt : null),
        source: typeof item?.source === 'string' ? item.source : '',
      };
    });
  }
  if (
    cacheVersion !== OZON_PRICING_CONTEXT_CACHE_VERSION ||
    !Number.isFinite(rubToCnyRate) ||
    rubToCnyRate <= 0
  ) {
    return null;
  }

  return {
    cacheVersion: OZON_PRICING_CONTEXT_CACHE_VERSION,
    rubToCnyRate,
    fetchedAt,
    effectiveDate,
    exchangeRates,
  };
}

async function readPricingContextCache() {
  try {
    const result = await chrome.storage.local.get([OZON_PRICING_CONTEXT_CACHE_KEY]);
    return normalizePricingContextCacheItem(result?.[OZON_PRICING_CONTEXT_CACHE_KEY]);
  } catch (_) {
    return null;
  }
}

async function writePricingContextCache(item) {
  const normalized = normalizePricingContextCacheItem(item);
  if (!normalized) {
    return null;
  }

  try {
    await chrome.storage.local.set({
      [OZON_PRICING_CONTEXT_CACHE_KEY]: normalized,
    });
  } catch (_) {
    // ignore storage failures
  }
  return normalized;
}

function isPricingContextCacheFresh(item) {
  if (!item?.fetchedAt) {
    return false;
  }
  const fetchedAtMs = Date.parse(item.fetchedAt);
  if (!Number.isFinite(fetchedAtMs)) {
    return false;
  }
  return Date.now() - fetchedAtMs < OZON_PRICING_CONTEXT_CACHE_TTL_MS;
}

async function fetchPricingContextFromServer(baseUrl, token, hasRetried = false) {
  const apiUrl = await buildPricingContextUrl(baseUrl);
  const response = await fetch(apiUrl, {
    signal: AbortSignal.timeout(30_000),
    cache: 'no-store',
    headers: await buildExtensionRequestHeaders({
      Authorization: `Bearer ${token}`,
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
    }),
  });
  await syncRuntimeHeadersFromResponse(response);

  if (!hasRetried && (response.status === 401 || response.status === 403)) {
    const recovered = await recoverPluginSessionAfterAuthFailure(baseUrl);
    if (recovered.ok && recovered.accessToken) {
      return await fetchPricingContextFromServer(baseUrl, recovered.accessToken, true);
    }
    if (recovered.requiresReauth) {
      throw createCollectError(recovered.error, 'erp_login_required');
    }
    throw new Error(recovered.error || '认证服务暂时不可用，请稍后重试');
  }

  const payload = await response.json().catch(() => null);
  const data = payload?.data && typeof payload.data === 'object' ? payload.data : null;
  const normalized = normalizePricingContextCacheItem({
    cacheVersion: OZON_PRICING_CONTEXT_CACHE_VERSION,
    rubToCnyRate: data?.rub_to_cny_rate,
    fetchedAt: data?.fetched_at,
    effectiveDate: data?.effective_date,
    exchangeRates: data?.exchange_rates,
  });
  if (!response.ok || !payload?.success || !normalized) {
    throw new Error(payload?.error || '读取定价汇率失败');
  }

  await writePricingContextCache(normalized);
  return normalized;
}

async function resolvePricingContextForCollection(baseUrl, token) {
  const cached = await readPricingContextCache();
  if (cached && isPricingContextCacheFresh(cached)) {
    return cached;
  }

  const refreshKey = trimBackgroundString(baseUrl) || 'default';
  let refreshPromise = pricingContextRefreshInflightByBaseUrl.get(refreshKey);
  if (!refreshPromise) {
    refreshPromise = fetchPricingContextFromServer(baseUrl, token);
    pricingContextRefreshInflightByBaseUrl.set(refreshKey, refreshPromise);
  }
  try {
    return await refreshPromise;
  } catch (error) {
    if (cached) {
      return cached;
    }
    throw createCollectError('未获取到官方汇率，无法完成商品人民币换算', 'exchange_rate_unavailable', {
      source: 'pricing_context',
      message: error?.message || String(error || ''),
    });
  } finally {
    if (pricingContextRefreshInflightByBaseUrl.get(refreshKey) === refreshPromise) {
      pricingContextRefreshInflightByBaseUrl.delete(refreshKey);
    }
  }
}

async function resolveOzonRubToCnyRateForCollection(baseUrl, token) {
  const pricingContext = await resolvePricingContextForCollection(baseUrl, token);
  if (typeof pricingContext?.rubToCnyRate === 'number' && Number.isFinite(pricingContext.rubToCnyRate) && pricingContext.rubToCnyRate > 0) {
    return pricingContext.rubToCnyRate;
  }

  throw createCollectError('未获取到官方汇率，无法完成 Ozon 人民币换算', 'exchange_rate_unavailable', {
    source: 'pricing_context',
    currency: 'RUB',
  });
}

function createEmptyOzonDisplayFields() {
  return OZON_DISPLAY_FIELD_IDS.reduce((accumulator, fieldId) => {
    accumulator[fieldId] = null;
    return accumulator;
  }, {});
}

function hasOzonDisplayValue(value) {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === 'string') {
    const normalized = value.trim();
    return normalized.length > 0 && normalized !== '--';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (typeof value === 'object') {
    return Object.keys(value).length > 0;
  }
  return true;
}

function computeOzonDisplayStatus(fields, fallbackStatus = 'missing') {
  const readyFieldIds = ['brand', 'category', 'soldCount', 'soldSum', 'qtyViewPdp', 'custom_volume'];
  const readyCount = readyFieldIds.filter((fieldId) => hasOzonDisplayValue(fields?.[fieldId])).length;
  if (readyCount === 0) {
    return fallbackStatus === 'missing' ? 'missing' : 'partial';
  }
  return readyCount >= 4 ? 'ready' : 'partial';
}

const OZON_DISPLAY_ALLOWED_WARNINGS = new Set([
  '打开 seller.ozon.ru 后可补全实时销量和变体指标',
]);

function normalizeOzonDisplayWarnings(value) {
  return Array.from(
    new Set(
      ensureBackgroundStringArray(value).filter((warning) => OZON_DISPLAY_ALLOWED_WARNINGS.has(warning)),
    ),
  );
}

function normalizeOzonDisplayMetricsItem(rawItem, fallbackSku = '') {
  const fields = {
    ...createEmptyOzonDisplayFields(),
  };
  const sourceFields = rawItem && typeof rawItem.fields === 'object' && rawItem.fields !== null
    ? rawItem.fields
    : null;

  if (sourceFields) {
    OZON_DISPLAY_FIELD_IDS.forEach((fieldId) => {
      if (Object.prototype.hasOwnProperty.call(sourceFields, fieldId)) {
        fields[fieldId] = sourceFields[fieldId];
      }
    });
  }

  const sku = trimBackgroundString(rawItem?.sku || fallbackSku);
  if (sku) {
    fields.sku = sku;
  }

  const freshness = rawItem && typeof rawItem.freshness === 'object' && rawItem.freshness !== null
    ? rawItem.freshness
    : {};
  const fallbackStatus =
    rawItem?.status === 'ready' || rawItem?.status === 'partial' || rawItem?.status === 'missing'
      ? rawItem.status
      : 'missing';

  return {
    sku,
    status: computeOzonDisplayStatus(fields, fallbackStatus),
    fields,
    freshness: {
      backendAt: trimBackgroundString(freshness.backendAt) || null,
      sellerAt: trimBackgroundString(freshness.sellerAt) || null,
    },
    needsSellerSalesSync: rawItem?.needsSellerSalesSync === true,
    needsSellerVariantSync: rawItem?.needsSellerVariantSync === true,
    warnings: normalizeOzonDisplayWarnings(rawItem?.warnings),
    cachedAt: Number.isFinite(Number(rawItem?.cachedAt)) ? Number(rawItem.cachedAt) : Date.now(),
  };
}

function buildOzonOriginalProductInfoPayloadFromMetricsItem(item, fallbackSku = '') {
  const normalizedItem = normalizeOzonDisplayMetricsItem(item, fallbackSku);
  const sourceSkuId = trimBackgroundString(normalizedItem.sku || fallbackSku) || null;
  return {
    source_sku_id: sourceSkuId,
    snapshot_at: normalizedItem.freshness.backendAt || normalizedItem.freshness.sellerAt || null,
    fields: OZON_DISPLAY_FIELD_IDS.reduce((accumulator, fieldId) => {
      const rawValue = normalizedItem.fields[fieldId];
      accumulator[fieldId] = rawValue === undefined ? null : rawValue;
      return accumulator;
    }, {}),
    display_rows: OZON_DISPLAY_FIELD_IDS.map((fieldId) => ({
      id: fieldId,
      label: OZON_DISPLAY_FIELD_LABELS[fieldId] || fieldId,
      value:
        normalizedItem.fields[fieldId] === null || normalizedItem.fields[fieldId] === undefined
          ? '--'
          : typeof normalizedItem.fields[fieldId] === 'string'
            ? normalizedItem.fields[fieldId]
            : typeof normalizedItem.fields[fieldId] === 'number'
              ? String(normalizedItem.fields[fieldId])
              : JSON.stringify(normalizedItem.fields[fieldId]),
    })),
  };
}

function mergeOzonDisplayMetricsItem(currentItem, patch) {
  const baseItem = normalizeOzonDisplayMetricsItem(currentItem, patch?.sku || currentItem?.sku || '');
  if (!patch || typeof patch !== 'object') {
    return baseItem;
  }

  const nextFields = { ...baseItem.fields };
  if (patch.fields && typeof patch.fields === 'object' && patch.fields !== null) {
    Object.entries(patch.fields).forEach(([fieldId, value]) => {
      if (OZON_DISPLAY_FIELD_IDS.includes(fieldId)) {
        nextFields[fieldId] = value;
      }
    });
  }

  if (trimBackgroundString(patch.sku)) {
    nextFields.sku = trimBackgroundString(patch.sku);
  }

  const mergedWarnings = normalizeOzonDisplayWarnings([
    ...baseItem.warnings,
    ...normalizeOzonDisplayWarnings(patch.warnings),
  ]);
  const fallbackStatus =
    patch.status === 'ready' || patch.status === 'partial' || patch.status === 'missing'
      ? patch.status
      : baseItem.status;

  return {
    sku: trimBackgroundString(patch.sku || baseItem.sku),
    status: computeOzonDisplayStatus(nextFields, fallbackStatus),
    fields: nextFields,
    freshness: {
      backendAt: trimBackgroundString(patch?.freshness?.backendAt) || baseItem.freshness.backendAt,
      sellerAt: trimBackgroundString(patch?.freshness?.sellerAt) || baseItem.freshness.sellerAt,
    },
    needsSellerSalesSync:
      patch.needsSellerSalesSync === true || patch.needsSellerSalesSync === false
        ? patch.needsSellerSalesSync
        : baseItem.needsSellerSalesSync,
    needsSellerVariantSync:
      patch.needsSellerVariantSync === true || patch.needsSellerVariantSync === false
        ? patch.needsSellerVariantSync
        : baseItem.needsSellerVariantSync,
    warnings: mergedWarnings,
    cachedAt: Date.now(),
  };
}

async function postPluginJson(url, token, body, defaultMessage, baseUrl, submission) {
  const { origin, pathname } = new URL(url);
  // 只有采集状态、Ozon 展示指标和 SKU 尺寸重量是纯查询，可在临时故障后重试。
  const canRetry = [
    '/api/products/collection-status',
    '/api/plugins/taobao-collector/ozon/display-metrics',
    '/api/plugins/taobao-collector/ozon/sku-metrics',
  ].includes(pathname);
  const generation = runtimeEnvironmentGeneration;
  const timeoutMs = 15_000;
  const deadline = performance.now() + timeoutMs;
  const signal = AbortSignal.timeout(timeoutMs);
  const timeoutError = () => createCollectError(`${defaultMessage}：请求超时`, 'plugin_request_timeout');
  const send = async () => {
    const environmentId = await getPluginEnvironmentId();
    const isDevelopment = environmentId === 'cn-dev-localhost';
    const assertActive = async () => {
      if (isLocalWebBaseUrl(origin) !== isDevelopment || (baseUrl && isLocalWebBaseUrl(baseUrl) !== isDevelopment) ||
          await getPluginEnvironmentId() !== environmentId || generation !== runtimeEnvironmentGeneration) {
        throw createCollectError('账号或运行环境已切换，请重新发起操作', 'runtime_environment_changed');
      }
      if (signal.aborted || performance.now() >= deadline) throw timeoutError();
    };

    const requestBody = JSON.stringify(body);
    let renewed = false;
    for (let retries = 0; ;) {
      const headers = await buildExtensionRequestHeaders({
        'Content-Type': 'application/json', 'Authorization': `Bearer ${token}`,
      }, environmentId);
      await assertActive();
      let response, payload, readError;
      try {
        // 同一信号中止发送和正文读取，所有尝试共用截止时间。
        if (submission) {
          submission.outcome = 'unknown';
          submission.retryAfterMs = 0;
        }
        response = await fetch(url, { method: 'POST', headers, body: requestBody, signal });
        // HTTP 拒绝由响应头确认，即使读取正文超时也保留这条证据。
        if (submission && response.status >= 400 && response.status < 500) {
          submission.outcome = 'rejected';
          const retryAfter = response.headers?.get?.('Retry-After');
          const seconds = Number(retryAfter);
          submission.retryAfterMs = Math.max(0, (Number.isFinite(seconds)
            ? seconds * 1000 : Date.parse(retryAfter) - Date.now()) || 0);
        }
        payload = await response.json();
      } catch (error) {
        readError = error;
      }
      await assertActive();
      if (response) {
        await syncRuntimeHeadersFromResponse(response, environmentId);
        await assertActive();
      }
      if (!readError && response.ok && payload?.success !== false) return payload;

      const code = normalizeAuthFailureCode(payload?.code);
      const status = response?.ok && payload?.success === false ? Number(payload.status) || 0 : response?.status || 0;
      const message = trimBackgroundString(payload?.error || payload?.message) || (status ? `${defaultMessage}(${status})` : defaultMessage);
      const error = Object.assign(createCollectError(message, code), { status, cause: readError });
      // 明确的令牌拒绝发生在业务执行前，可以换令牌重发一次。
      if (!renewed && response?.status === 401 && code === 'AUTH_EXPIRED') {
        logPluginAuthRetry(url, status, 'post');
        const recovered = await recoverPluginSessionAfterAuthFailure(baseUrl, { openAuthTab: true, environmentId, accessToken: token, signal });
        await assertActive();
        if (!recovered.ok || !recovered.accessToken) {
          const refreshError = createCollectError(recovered.error || message, recovered.requiresReauth ? 'erp_login_required' : recovered.code || code);
          throw Object.assign(refreshError, { status: recovered.status });
        }
        logPluginAuthRecovered(url, status, 'post');
        token = recovered.accessToken;
        renewed = true;
        continue;
      }
      if (!canRetry || retries >= 2 || !isRetryableCollectionStatusError({ status: status || response?.status })) throw error;
      const retryAfter = response?.headers?.get?.('Retry-After');
      const retryAfterMs = Number.isFinite(Number(retryAfter)) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
      const delay = Math.max(1000 * 2 ** retries, retryAfterMs || 0);
      // 冷却时间超出退避上限或剩余预算时，直接返回原错误。
      if (delay > 2000 || performance.now() + delay >= deadline) throw error;
      retries += 1;
      await sleep(delay);
    }
  };

  // 共用的会话刷新允许自行收尾，业务请求到期即返回，且后续不会补发。
  let rejectOnTimeout;
  const expired = new Promise((_, reject) => {
    rejectOnTimeout = () => reject(timeoutError());
    signal.addEventListener('abort', rejectOnTimeout, { once: true });
  });
  try {
    return await Promise.race([expired, send()]);
  } finally {
    signal.removeEventListener('abort', rejectOnTimeout);
  }
}

// 回执失败持续退避，服务端明确给出的等待时间可以超过本地退避上限。
function getPluginResultRetryAt(attempts, retryAfterMs) {
  return Date.now() + Math.max(30_000 * 2 ** Math.min(attempts - 1, 3), retryAfterMs);
}

async function getPluginJson(url, token, defaultMessage, baseUrl, hasRetried = false, checkClaim = null, signal) {
  const headers = await buildExtensionRequestHeaders({ 'Authorization': `Bearer ${token}` });
  // 重试也重新检查，避免 OZON 停用期间通过服务端领取新任务。
  if (checkClaim) throwOzonStop(await checkClaim());
  const response = await fetch(url, { method: 'GET', headers, ...(signal ? { signal } : {}) });
  await syncRuntimeHeadersFromResponse(response);

  if (!response.ok) {
    if (!hasRetried && (response.status === 401 || response.status === 403)) {
      logPluginAuthRetry(url, response.status, 'get');
      const recovered = await recoverPluginSessionAfterAuthFailure(baseUrl, { openAuthTab: true, signal });
      if (recovered.ok && recovered.accessToken) {
        logPluginAuthRecovered(url, response.status, 'get');
        return await getPluginJson(url, recovered.accessToken, defaultMessage, baseUrl, true, checkClaim, signal);
      }
      if (recovered.requiresReauth) {
        throw createCollectError(recovered.error, 'erp_login_required');
      }
      throw new Error(recovered.error || '认证服务暂时不可用，请稍后重试');
    }

    let detail = '';
    let failedBody = null;
    try {
      failedBody = await response.json();
      detail = failedBody?.error || failedBody?.message || '';
    } catch (_) {}
    const error = new Error((detail || `${defaultMessage}(${response.status})`).trim());
    error.code = trimBackgroundString(failedBody?.code);
    error.status = response.status;
    throw error;
  }

  const payload = await response.json().catch(() => null);
  if (payload && payload.success === false) {
    const error = new Error(payload.error || defaultMessage);
    error.code = trimBackgroundString(payload.code);
    error.status = Number.isFinite(Number(payload.status)) ? Number(payload.status) : 0;
    throw error;
  }
  return payload;
}

async function fetchProductCollectionStatus(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const sessionState = await ensureStoredPluginSession(baseUrl);
  if (!sessionState.loggedIn || !sessionState.accessToken) {
    return {
      success: false,
      code: 'erp_login_required',
      error: '插件未登录，请先登录',
    };
  }

  const sourceUrl = trimBackgroundString(request.sourceUrl || request.source_url);
  const sourcePlatform = trimBackgroundString(request.sourcePlatform || request.source_platform);
  const externalProductId = trimBackgroundString(request.externalProductId || request.external_product_id);
  const hasMarketplaceBatch = Array.isArray(request.marketplacePlatforms || request.marketplace_platforms);
  const marketplacePlatforms = normalizeMarketplacePlatforms(
    request.marketplacePlatforms || request.marketplace_platforms || request.marketplacePlatform || request.marketplace_platform,
  );
  if (!sourcePlatform || (!sourceUrl && !externalProductId)) {
    return {
      success: false,
      code: 'missing_product_identity',
      error: '缺少商品标识',
    };
  }

  const apiUrl = new URL(await buildApiProductsUrl(baseUrl));
  apiUrl.pathname = `${apiUrl.pathname.replace(/\/$/, '')}/collection-status`;
  apiUrl.search = '';

  const userId = sessionState.user?.id || sessionState.user?.user_id || sessionState.accessToken.slice(0, 24);
  return enqueueCollectionStatusRequest({
    baseUrl,
    token: sessionState.accessToken,
    url: apiUrl.toString(),
    body: {
      source_platform: sourcePlatform,
      source_url: sourceUrl,
      external_product_id: externalProductId,
      ...(hasMarketplaceBatch
        ? { marketplace_platforms: marketplacePlatforms }
        : { marketplace_platform: marketplacePlatforms[0] }),
    },
    cacheKey: buildCollectionStatusCacheKey({
      baseUrl,
      userId,
      sourcePlatform,
      sourceUrl,
      externalProductId,
      marketplacePlatforms,
    }),
  });
}

function normalizeOzonPluginStore(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = trimBackgroundString(raw.id);
  if (!id) {
    return null;
  }
  const binding = raw.cookie_binding && typeof raw.cookie_binding === 'object' ? raw.cookie_binding : {};
  return {
    id,
    name: trimBackgroundString(raw.name),
    clientId: trimBackgroundString(raw.client_id),
    remark: trimBackgroundString(raw.remark),
    updatedAt: trimBackgroundString(raw.updated_at),
    cookieBinding: {
      status: trimBackgroundString(binding.status) || 'missing',
      ozonCompanyId: trimBackgroundString(binding.ozonCompanyId),
      verifiedAt: trimBackgroundString(binding.verifiedAt),
      failureReason: trimBackgroundString(binding.failureReason),
      expiresAt: trimBackgroundString(binding.expiresAt),
      updatedAt: trimBackgroundString(binding.updatedAt),
    },
  };
}

function normalizeOzonSellerCookie(cookie) {
  if (!trimBackgroundString(cookie?.name) || !trimBackgroundString(cookie?.value)) {
    return null;
  }
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain || '',
    path: cookie.path || '/',
    expirationDate: Number.isFinite(Number(cookie.expirationDate)) ? Number(cookie.expirationDate) : null,
    secure: cookie.secure === true,
    httpOnly: cookie.httpOnly === true,
    sameSite: cookie.sameSite || '',
  };
}

async function readOzonSellerCookies(query) {
  try {
    if (!chrome.cookies?.getAll) {
      return [];
    }
    const cookies = await chrome.cookies.getAll(query);
    return Array.isArray(cookies) ? cookies.map(normalizeOzonSellerCookie).filter(Boolean) : [];
  } catch (error) {
    console.warn('[Ozon Cookie] cookie query failed:', query, error);
    return [];
  }
}

function mergeOzonSellerCookies(primaryCookies, fallbackCookies) {
  const byKey = new Map();
  [...primaryCookies, ...fallbackCookies].forEach((cookie) => {
    const name = trimBackgroundString(cookie?.name);
    if (!name) {
      return;
    }
    const key = `${name}|${trimBackgroundString(cookie.domain)}|${trimBackgroundString(cookie.path)}`;
    if (!byKey.has(key)) {
      byKey.set(key, cookie);
    }
  });
  return Array.from(byKey.values());
}

async function readOzonSellerCookieSnapshot() {
  const regularCookies = await readOzonSellerCookies({
    url: 'https://seller.ozon.ru/',
  });
  let normalizedCookies = regularCookies;

  const missingCriticalCookie =
    !regularCookies.some((cookie) => cookie.name === 'abt_data') ||
    !regularCookies.some((cookie) => cookie.name === 'sc_company_id');
  if (missingCriticalCookie) {
    const partitionedCookies = [];
    const partitionQueries = [
      { url: 'https://seller.ozon.ru/', partitionKey: { topLevelSite: 'https://seller.ozon.ru' } },
      { domain: 'seller.ozon.ru', partitionKey: { topLevelSite: 'https://seller.ozon.ru' } },
      { domain: '.ozon.ru', partitionKey: { topLevelSite: 'https://seller.ozon.ru' } },
    ];

    for (const query of partitionQueries) {
      partitionedCookies.push(...await readOzonSellerCookies(query));
    }

    normalizedCookies = mergeOzonSellerCookies(regularCookies, partitionedCookies);
  }

  const companyCookie = normalizedCookies.find((cookie) => cookie.name === 'sc_company_id');
  const companyId = trimBackgroundString(companyCookie?.value);
  return {
    cookies: normalizedCookies,
    companyId,
  };
}

function resolveOzonCookieBindingState(companyId, stores) {
  const normalizedCompanyId = trimBackgroundString(companyId);
  const currentStore = normalizedCompanyId
    ? stores.find((store) => store.clientId === normalizedCompanyId || store.cookieBinding.ozonCompanyId === normalizedCompanyId)
    : null;
  const validFallbackStore = stores.find((store) => store.cookieBinding.status === 'valid') || null;
  const selectedStore = normalizedCompanyId ? currentStore : validFallbackStore;
  const selectedBinding = selectedStore?.cookieBinding || null;
  const selectedStatus = selectedBinding?.status || 'missing';
  const unmatchedCompanyReason =
    normalizedCompanyId && !currentStore
      ? `当前 Ozon Company ID（${normalizedCompanyId}）未匹配到 GoldMiner 店铺，请先在店铺管理中添加或确认 Client ID。`
      : '';

  return {
    companyId: normalizedCompanyId,
    selectedStoreId: selectedStore?.id || '',
    selectedStoreName: selectedStore?.name || '',
    selectedOzonCompanyId: selectedBinding?.ozonCompanyId || selectedStore?.clientId || '',
    status: selectedStatus,
    hasValidBinding: selectedStatus === 'valid',
    needsCookie: selectedStatus !== 'valid',
    failureReason: selectedBinding?.failureReason || unmatchedCompanyReason,
    stores,
  };
}

async function fetchOzonCookieBindingState(baseUrl, token) {
  const cookieSnapshot = await readOzonSellerCookieSnapshot();
  const payload = await getPluginJson(
    await buildPluginOzonStoresUrl(baseUrl),
    token,
    '查询 Ozon 店铺失败',
    baseUrl,
  );
  const stores = Array.isArray(payload?.data?.items)
    ? payload.data.items.map(normalizeOzonPluginStore).filter(Boolean)
    : [];
  return resolveOzonCookieBindingState(cookieSnapshot.companyId, stores);
}

async function handleGetOzonCookieBindingState(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const sessionState = await ensureStoredPluginSession(baseUrl);
  const cookieSnapshot = await readOzonSellerCookieSnapshot();
  if (!sessionState.loggedIn || !sessionState.accessToken) {
    return {
      success: false,
      code: sessionState.code || 'erp_login_required',
      error: sessionState.error || '插件未登录，请先登录 GoldMiner',
      companyId: cookieSnapshot.companyId,
      stores: [],
      status: 'missing',
      hasValidBinding: false,
    };
  }

  const state = await fetchOzonCookieBindingState(baseUrl, sessionState.accessToken);
  return {
    success: true,
    ...state,
  };
}

async function broadcastOzonCookieBindingState(baseUrl, token) {
  if (!token) {
    return;
  }
  let state = null;
  try {
    state = await fetchOzonCookieBindingState(baseUrl, token);
  } catch (error) {
    state = {
      status: trimBackgroundString(error?.code) === 'ozon_cookie_invalid' ? 'invalid' : 'missing',
      hasValidBinding: false,
      needsCookie: true,
      failureReason: error?.message || '',
      stores: [],
    };
  }

  const tabs = await chrome.tabs.query({
    url: ['*://ozon.ru/*', '*://*.ozon.ru/*', '*://www.ozon.ru/*', '*://seller.ozon.ru/*'],
  }).catch(() => []);
  await Promise.all(
    (Array.isArray(tabs) ? tabs : [])
      .filter((tab) => tab?.id)
      .map((tab) => new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, {
          type: 'OZON_COOKIE_BINDING_STATE',
          state,
        }, () => {
          resolve();
        });
      })),
  );
}

async function handleBindOzonSellerCookie(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const sessionState = await ensureStoredPluginSession(baseUrl);
  if (!sessionState.loggedIn || !sessionState.accessToken) {
    return {
      success: false,
      code: sessionState.code || 'erp_login_required',
      error: sessionState.error || '插件未登录，请先登录 GoldMiner',
    };
  }

  const cookieSnapshot = await readOzonSellerCookieSnapshot();
  if (cookieSnapshot.cookies.length === 0) {
    return {
      success: false,
      code: 'ozon_cookie_missing',
      error: '未读取到 seller.ozon.ru Cookie，请确认当前浏览器已登录 Seller 后台',
    };
  }

  const payload = await postPluginJson(
    await buildPluginOzonStoreCookieBindingUrl(baseUrl),
    sessionState.accessToken,
    {
      ozon_company_id: cookieSnapshot.companyId,
      cookies: cookieSnapshot.cookies,
    },
    '绑定 Ozon Cookie 失败',
    baseUrl,
  );

  const result = payload?.data || {};
  await clearOzonSellerCookieBreakers();
  await broadcastOzonCookieBindingState(baseUrl, sessionState.accessToken);
  return {
    success: true,
    ...result,
    data: result,
  };
}

function getResaleMonitorPluginEndpointLabel(url) {
  const normalized = String(url || '');
  if (normalized.includes('/api/resale-monitor/plugin-refresh-task')) {
    return 'claim';
  }
  if (normalized.includes('/api/resale-monitor/plugin-refresh-result')) {
    return 'submit';
  }
  if (normalized.includes('/api/resale-monitor/plugin-refresh-heartbeat')) {
    return 'heartbeat';
  }
  return '';
}

function logPluginAuthRetry(url, status, method) {
  const endpoint = getResaleMonitorPluginEndpointLabel(url);
  if (!endpoint) return;
  console.info('[Resale Monitor] auth retry', {
    endpoint,
    method,
    status,
  });
}

function logPluginAuthRecovered(url, status, method) {
  const endpoint = getResaleMonitorPluginEndpointLabel(url);
  if (!endpoint) return;
  console.info('[Resale Monitor] 401 recovered', {
    endpoint,
    method,
    status,
  });
}

async function getStoredResaleMonitorOzonTabId() {
  try {
    const result = await chrome.storage.local.get([RESALE_MONITOR_DEDICATED_TAB_ID_KEY]);
    const tabId = Number(result?.[RESALE_MONITOR_DEDICATED_TAB_ID_KEY]);
    return Number.isInteger(tabId) && tabId > 0 ? tabId : null;
  } catch (_) {
    return null;
  }
}

async function setStoredResaleMonitorOzonTabId(tabId) {
  if (!Number.isInteger(Number(tabId)) || Number(tabId) <= 0) {
    return;
  }
  try {
    await chrome.storage.local.set({
      [RESALE_MONITOR_DEDICATED_TAB_ID_KEY]: Number(tabId),
    });
  } catch (_) {}
}

async function clearStoredResaleMonitorOzonTabId(tabId = null) {
  try {
    if (tabId !== null) {
      const storedTabId = await getStoredResaleMonitorOzonTabId();
      if (storedTabId !== Number(tabId)) {
        return;
      }
    }
    await chrome.storage.local.remove([RESALE_MONITOR_DEDICATED_TAB_ID_KEY]);
  } catch (_) {}
}

function isResaleMonitorOzonTabUsable(tab) {
  if (!tab?.id || tab.discarded === true || tab.status !== 'complete') {
    return false;
  }
  const url = trimBackgroundString(tab.url || tab.pendingUrl);
  if (!url || /^https?:\/\/seller\.ozon\.ru\//i.test(url)) {
    return false;
  }
  return /^https?:\/\/(www\.)?ozon\.ru\//i.test(url);
}

async function closeResaleMonitorOzonTab(tabId) {
  if (!Number.isInteger(Number(tabId)) || Number(tabId) <= 0) {
    return;
  }
  await clearStoredResaleMonitorOzonTabId(Number(tabId));
  activeTabs.delete(Number(tabId));
  try {
    await chrome.tabs.remove(Number(tabId));
  } catch (_) {}
}

async function waitForResaleMonitorOzonTabUsable(tabId) {
  try {
    let tab = await chrome.tabs.get(tabId);
    if (!tab?.id || tab.discarded === true) {
      return null;
    }
    if (tab.status !== 'complete') {
      await waitForTabComplete(tab.id, {
        timeoutMs: RESALE_MONITOR_TAB_LOAD_TIMEOUT_MS,
        pollIntervalMs: WORKER_TAB_POLL_INTERVAL_MS,
        phase: 'resale_monitor_ozon_load',
        throwOnTimeout: false,
      });
      tab = await chrome.tabs.get(tabId);
    }
    return isResaleMonitorOzonTabUsable(tab) ? tab : null;
  } catch (_) {
    return null;
  }
}

async function createResaleMonitorOzonTab() {
  const tab = await navigateToOzon(() => chrome.tabs.create({ url: RESALE_MONITOR_OZON_HOME_URL, active: false }));
  if (!tab?.id) {
    throw new Error('Ozon 巡检标签页创建失败');
  }
  await setStoredResaleMonitorOzonTabId(tab.id);
  updateActiveTabState(tab.id, {
    url: RESALE_MONITOR_OZON_HOME_URL,
    tabId: tab.id,
    startTime: Date.now(),
    status: typeof tab.status === 'string' ? tab.status : 'created',
    currentUrl: typeof tab.url === 'string' ? tab.url : '',
    pendingUrl: typeof tab.pendingUrl === 'string' ? tab.pendingUrl : '',
    purpose: 'resale_monitor',
    platform: 'ozon',
  });
  await waitForTabComplete(tab.id, {
    timeoutMs: RESALE_MONITOR_TAB_LOAD_TIMEOUT_MS,
    pollIntervalMs: WORKER_TAB_POLL_INTERVAL_MS,
    phase: 'resale_monitor_ozon_load',
    throwOnTimeout: false,
  });
  await observeOzonTab(tab.id);
  return tab.id;
}

async function ensureResaleMonitorOzonTab(options = {}) {
  if (options.forceNew !== true) {
    const storedTabId = await getStoredResaleMonitorOzonTabId();
    if (storedTabId) {
      const existing = await waitForResaleMonitorOzonTabUsable(storedTabId);
      if (existing?.id) {
        return existing.id;
      }
      await closeResaleMonitorOzonTab(storedTabId);
    }
  }

  const tabId = await createResaleMonitorOzonTab();
  const readyTab = await waitForResaleMonitorOzonTabUsable(tabId);
  if (!readyTab?.id) {
    await closeResaleMonitorOzonTab(tabId);
    throw new Error('Ozon 巡检标签页未完成加载');
  }
  return readyTab.id;
}

async function sendResaleMonitorMessageToTab(tabId, message, timeoutMs) {
  return await new Promise((resolve) => {
    let done = false;
    const finish = (response) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(response || null);
    };
    const timer = setTimeout(() => {
      finish({
        success: false,
        error: 'Ozon 巡检内容脚本响应超时',
      });
    }, timeoutMs);

    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        finish({
          success: false,
          error: chrome.runtime.lastError.message || 'Ozon 巡检内容脚本不可用',
        });
        return;
      }
      finish(response);
    });
  });
}

async function pingResaleMonitorContentScript(tabId) {
  const response = await sendResaleMonitorMessageToTab(
    tabId,
    { type: 'PING_RESALE_MONITOR_CHECKS' },
    RESALE_MONITOR_PING_TIMEOUT_MS,
  );
  return response?.success === true ? response : null;
}

/**
 * 为巡检页面补注入内容脚本；先加载共享契约，保持与 manifest 相同的依赖顺序。
 * @param {number} tabId 需要恢复巡检监听的标签页 ID。
 * @returns {Promise<boolean>} 注入成功返回 true，失败交由调用方执行原有刷新兜底。
 */
async function injectResaleMonitorContentScript(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [ozonRequestScript, 'collection-contract.js', 'content.js'],
    });
    await sleep(250);
    return true;
  } catch (error) {
    console.warn('[Resale Monitor] content script inject failed:', error);
    return false;
  }
}

async function ensureResaleMonitorContentScript(tabId) {
  const ping = await pingResaleMonitorContentScript(tabId);
  if (ping?.request_budget_ready) return { success: true };
  if (ping) {
    // 静态注入已就绪时只补网络预算脚本。
    try {
      await injectOzonRequestScript(tabId);
      return { success: true };
    } catch (_) {}
  } else if (await injectResaleMonitorContentScript(tabId) && (await pingResaleMonitorContentScript(tabId))?.request_budget_ready) {
    return { success: true };
  }

  await navigateToOzon(() => chrome.tabs.reload(tabId));
  try {
    await waitForTabComplete(tabId, {
      timeoutMs: RESALE_MONITOR_TAB_LOAD_TIMEOUT_MS,
      pollIntervalMs: WORKER_TAB_POLL_INTERVAL_MS,
      phase: 'resale_monitor_ozon_reload',
      throwOnTimeout: false,
    });
    await observeOzonTab(tabId);
    await injectOzonRequestScript(tabId);
    if ((await pingResaleMonitorContentScript(tabId))?.request_budget_ready) return { success: true };
  } catch (error) {
    if (trimBackgroundString(error?.code)) throw error;
  }
  return {
    success: false,
    error: 'Ozon 巡检内容脚本不可用',
  };
}

async function sendResaleMonitorChecksToTab(tabId, tasks) {
  return await sendResaleMonitorMessageToTab(
    tabId,
    {
      type: 'RUN_RESALE_MONITOR_CHECKS',
      tasks,
    },
    RESALE_MONITOR_CONTENT_TIMEOUT_MS,
  );
}

function inferResaleMonitorOzonLoginHint(results) {
  const statuses = (Array.isArray(results) ? results : []).map((item) => trimBackgroundString(item?.status));
  if (statuses.includes('captcha_required')) return 'captcha_required';
  if (statuses.includes('ozon_not_logged_in')) return 'ozon_not_logged_in';
  if (statuses.includes('success')) return 'logged_in';
  return 'unknown';
}

async function executeResaleMonitorChecksInDedicatedTab(tasks, options = {}) {
  const tabId = await ensureResaleMonitorOzonTab({ forceNew: options.forceNew === true });
  const contentReady = await ensureResaleMonitorContentScript(tabId);
  if (!contentReady.success) {
    throw new Error(contentReady.error || 'Ozon 巡检内容脚本不可用');
  }

  const response = await sendResaleMonitorChecksToTab(tabId, tasks);
  if (!response?.success) {
    throw new Error(response?.error || 'Ozon 巡检内容脚本不可用');
  }
  return {
    tabId,
    response,
  };
}

async function executeResaleMonitorChecksWithTransportRetry(tasks) {
  let firstTabId = null;
  try {
    const first = await executeResaleMonitorChecksInDedicatedTab(tasks);
    return {
      response: first.response,
      tabRecreated: false,
    };
  } catch (firstError) {
    if (trimBackgroundString(firstError?.code)) throw firstError;
    firstTabId = await getStoredResaleMonitorOzonTabId();
    if (firstTabId) {
      await closeResaleMonitorOzonTab(firstTabId);
    }
    console.warn('[Resale Monitor] dedicated tab transport failed, retrying:', firstError);
  }

  try {
    const retry = await executeResaleMonitorChecksInDedicatedTab(tasks, { forceNew: true });
    return {
      response: retry.response,
      tabRecreated: true,
    };
  } catch (retryError) {
    const retryTabId = await getStoredResaleMonitorOzonTabId();
    if (retryTabId && retryTabId !== firstTabId) {
      await closeResaleMonitorOzonTab(retryTabId);
    }
    throw retryError;
  }
}

function normalizeResaleMonitorFailureCode(result) {
  const code = trimBackgroundString(result?.failure_code || result?.failureCode || result?.error_code || result?.status);
  return [
    'captcha_required',
    'ozon_not_logged_in',
    'rate_limited',
    'permission_denied',
    'ozon_redirect',
    'network_failed',
    'timeout',
    'json_parse_failed',
    'parser_empty',
    'unknown_failed',
    'failed',
  ].includes(code)
    ? code
    : 'unknown_failed';
}

function isRetryableResaleMonitorFailure(code) {
  return ['network_failed', 'timeout', 'json_parse_failed', 'unknown_failed', 'failed'].includes(
    normalizeResaleMonitorFailureCode({ failure_code: code }),
  );
}

function buildResaleMonitorTransportFailureResult(task, error) {
  const code = trimBackgroundString(error?.code);
  const timedOut = error?.name === 'AbortError' || error?.name === 'TimeoutError';
  return {
    item_id: task.item_id,
    run_item_id: task.run_item_id || '',
    sku: task.sku,
    status: code || 'failed',
    failure_code: timedOut ? 'timeout' : code || 'network_failed',
    error_message: error instanceof Error ? error.message : 'Ozon 刷新内容脚本不可用',
  };
}

async function runResaleMonitorCheckWithRetry(task) {
  const attempts = [];
  let finalResult = null;
  let tabRecreated = false;
  let retryIndex = 0;

  while (true) {
    let result = null;
    try {
      throwOzonStop(await ozonRequestBudget.status());
      const execution = await executeResaleMonitorChecksWithTransportRetry([task]);
      tabRecreated = tabRecreated || execution.tabRecreated === true;
      result = Array.isArray(execution.response?.results) && execution.response.results[0]
        ? execution.response.results[0]
        : {
            item_id: task.item_id,
            run_item_id: task.run_item_id || '',
            sku: task.sku,
            status: 'failed',
            failure_code: 'unknown_failed',
            error_message: 'Ozon 巡检未返回结果',
          };
    } catch (error) {
      result = buildResaleMonitorTransportFailureResult(task, error);
    }

    const failureCode = normalizeResaleMonitorFailureCode(result);
    const attempt = {
      status: trimBackgroundString(result?.status) || 'failed',
      reason: result?.status === 'success' ? '' : failureCode,
      status_code: typeof result?.status_code === 'number' ? result.status_code : null,
      delayed_ms: 0,
    };
    attempts.push(attempt);

    if (result?.status === 'success') {
      finalResult = result;
      break;
    }

    const delayMs = isRetryableResaleMonitorFailure(failureCode)
      ? RESALE_MONITOR_TRANSIENT_RETRY_DELAYS_MS[retryIndex] || 0 : 0;
    if (delayMs <= 0 || await ozonRequestBudget.status()) {
      finalResult = {
        ...result,
        failure_code: failureCode,
      };
      break;
    }

    retryIndex += 1;
    attempt.delayed_ms = delayMs;
    await sleep(delayMs);
  }

  const finalFailureCode = finalResult?.status === 'success' ? '' : normalizeResaleMonitorFailureCode(finalResult);
  return {
    ...finalResult,
    retry_meta: {
      attempt_count: attempts.length,
      attempts,
      final_status: trimBackgroundString(finalResult?.status) || 'failed',
      final_reason: finalFailureCode,
      ozon_tab_recreated: tabRecreated,
    },
  };
}

async function fetchResaleMonitorPluginCheckTasksFromApi(baseUrl, accessToken, limit = 5) {
  const apiUrl = new URL(await buildResaleMonitorPluginCheckTasksUrl(baseUrl));
  apiUrl.searchParams.set('limit', String(Math.max(1, Math.min(10, Number(limit) || 5))));
  const payload = await getPluginJson(
    apiUrl.toString(),
    accessToken,
    '获取防跟卖插件巡检任务失败',
    baseUrl, false, ozonRequestBudget.status,
  );
  return payload?.data || { tasks: [] };
}

async function submitResaleMonitorPluginCheckResultsToApi(baseUrl, accessToken, results) {
  const apiUrl = await buildResaleMonitorPluginCheckResultsUrl(baseUrl);
  const payload = await postPluginJson(
    apiUrl,
    accessToken,
    { results: Array.isArray(results) ? results : [] },
    '提交防跟卖插件巡检结果失败',
    baseUrl,
  );
  return payload?.data || null;
}

async function fetchResaleMonitorPluginCheckTasks(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const sessionState = await ensureStoredPluginSession(baseUrl);
  if (!sessionState.loggedIn || !sessionState.accessToken) {
    return {
      success: false,
      code: 'erp_login_required',
      error: '请先登录 GoldMiner',
    };
  }

  const stop = await ozonRequestBudget.status();
  if (stop) return { success: false, ...stop };
  return {
    success: true,
    data: await fetchResaleMonitorPluginCheckTasksFromApi(baseUrl, sessionState.accessToken, request?.limit),
  };
}

async function submitResaleMonitorPluginCheckResults(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const sessionState = await ensureStoredPluginSession(baseUrl);
  if (!sessionState.loggedIn || !sessionState.accessToken) {
    return {
      success: false,
      code: 'erp_login_required',
      error: '请先登录 GoldMiner',
    };
  }

  return {
    success: true,
    data: await submitResaleMonitorPluginCheckResultsToApi(
      baseUrl,
      sessionState.accessToken,
      Array.isArray(request?.results) ? request.results : [],
    ),
  };
}

async function getResaleMonitorActiveRefreshKey() {
  const session = await getStoredPluginSession();
  const userId = fineCollectionUserId({ user: session.userInfo }) || parsePluginAccessTokenPayload(session.accessToken)?.sub;
  return userId ? `${getEnvironmentStorageKey(RESALE_MONITOR_ACTIVE_REFRESH_KEY, session.environmentId)}:${userId}` : null;
}

async function getStoredResaleMonitorActiveRefresh(storageKey) {
  const key = storageKey ?? await getResaleMonitorActiveRefreshKey();
  if (!key) return null;
  const data = await chrome.storage.local.get([key, RESALE_MONITOR_ACTIVE_REFRESH_KEY]);
  let refresh = data[key];
  const legacy = data[RESALE_MONITOR_ACTIVE_REFRESH_KEY];
  // 旧版快照带来源地址，恢复后将其迁入当前账号的记录。
  if (!refresh && legacy?.runId && legacy.baseUrl === await getRuntimeWebBaseUrl()) {
    refresh = legacy.pendingResult ? { ...legacy, resultSubmissionStarted: true } : legacy;
    await chrome.storage.local.set({ [key]: refresh });
    await chrome.storage.local.remove([RESALE_MONITOR_ACTIVE_REFRESH_KEY]);
  }
  return refresh && typeof refresh === 'object' && refresh.runId ? refresh : null;
}

async function setStoredResaleMonitorActiveRefresh(refresh, storageKey) {
  await chrome.storage.local.set({ [storageKey]: refresh });
}

async function clearStoredResaleMonitorActiveRefresh(runId, storageKey) {
  const active = await getStoredResaleMonitorActiveRefresh(storageKey);
  if (active?.runId === runId && !active.pendingResult) {
    await chrome.storage.local.remove([storageKey]);
    try {
      await chrome.alarms.clear(RESALE_MONITOR_ALARM_NAME);
    } catch (_) {}
  }
}

function scheduleResaleMonitorManualRefreshResume(when = Date.now() + 60_000) {
  try {
    chrome.alarms.create(RESALE_MONITOR_ALARM_NAME, { when });
  } catch (error) {
    console.warn('[Resale Monitor] failed to create manual refresh resume alarm:', error);
  }
}

function scheduleResaleMonitorDueCheckAlarm() {
  try {
    chrome.alarms.create(RESALE_MONITOR_DUE_CHECK_ALARM_NAME, {
      delayInMinutes: RESALE_MONITOR_DUE_CHECK_PERIOD_MINUTES,
      periodInMinutes: RESALE_MONITOR_DUE_CHECK_PERIOD_MINUTES,
    });
  } catch (error) {
    console.warn('[Resale Monitor] failed to create due check alarm:', error);
  }
}

async function ensureResaleMonitorManualRefreshSession(baseUrl, runId, phase) {
  const sessionState = await ensureStoredPluginSession(baseUrl);
  if (!sessionState.loggedIn || !sessionState.accessToken) {
    console.warn('[Resale Monitor] manual refresh auth unavailable:', {
      run_id: runId || null,
      phase,
      code: sessionState.code || 'UNAUTHENTICATED',
    });
    return null;
  }
  if (sessionState.refreshed === true) {
    console.info('[Resale Monitor] token refreshed before request', {
      run_id: runId || null,
      phase,
    });
  }
  if (sessionState.degraded === true) {
    console.warn('[Resale Monitor] manual refresh auth degraded:', {
      run_id: runId || null,
      phase,
      code: sessionState.code || 'AUTH_TEMPORARY_FAILURE',
    });
  }
  return sessionState;
}

async function fetchResaleMonitorManualRefreshTask(baseUrl, accessToken, runId) {
  const apiUrl = new URL(await buildResaleMonitorPluginRefreshTaskUrl(baseUrl));
  const normalizedRunId = trimBackgroundString(runId);
  if (normalizedRunId) {
    apiUrl.searchParams.set('run_id', normalizedRunId);
  }
  const payload = await getPluginJson(
    apiUrl.toString(),
    accessToken,
    '领取防跟卖刷新任务失败',
    baseUrl, false, ozonRequestBudget.status,
  );
  return payload?.data || { task: null, run_complete: true };
}

async function submitResaleMonitorManualRefreshResult(baseUrl, accessToken, result, submission) {
  const apiUrl = await buildResaleMonitorPluginRefreshResultUrl(baseUrl);
  const payload = await postPluginJson(
    apiUrl,
    accessToken,
    result,
    '提交防跟卖刷新结果失败',
    baseUrl,
    submission,
  );
  return payload?.data || null;
}

async function heartbeatResaleMonitorManualRefreshTask(baseUrl, accessToken, task, leaseSeconds = 90) {
  const apiUrl = await buildResaleMonitorPluginRefreshHeartbeatUrl(baseUrl);
  const payload = await postPluginJson(
    apiUrl,
    accessToken,
    {
      run_id: task.run_id,
      run_item_id: task.run_item_id,
      claim_token: task.claim_token,
      lease_seconds: leaseSeconds,
    },
    '续租防跟卖刷新任务失败',
    baseUrl,
  );
  return payload?.data || null;
}

function startResaleMonitorTaskHeartbeat(baseUrl, runId, task) {
  let stopped = false;
  let leaseLost = false;
  let inFlight = false;
  const send = async () => {
    if (stopped || inFlight) return;
    inFlight = true;
    try {
      const session = await ensureResaleMonitorManualRefreshSession(baseUrl, runId, 'heartbeat');
      if (!session?.accessToken) return;
      const response = await heartbeatResaleMonitorManualRefreshTask(baseUrl, session.accessToken, task);
      if (response?.accepted === false && response?.code === 'lease_lost') {
        leaseLost = true;
      }
    } catch (error) {
      console.warn('[Resale Monitor] heartbeat failed:', {
        run_id: runId,
        run_item_id: task.run_item_id,
        error: error instanceof Error ? error.message : String(error || ''),
      });
    } finally {
      inFlight = false;
    }
  };
  const timer = setInterval(() => {
    void send();
  }, RESALE_MONITOR_HEARTBEAT_INTERVAL_MS);
  return {
    leaseLost: () => leaseLost,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}

async function performResaleMonitorPluginStatusProbe() {
  const statusPatch = {
    can_access_ozon: null,
    ozon_login_hint: 'unknown',
    last_error: '',
  };

  try {
    const tabId = await ensureResaleMonitorOzonTab({ forceNew: false });
    const contentReady = await ensureResaleMonitorContentScript(tabId);
    if (!contentReady?.success) {
      throw new Error(contentReady?.error || 'Ozon 内容脚本不可用');
    }
    const status = await sendResaleMonitorMessageToTab(
      tabId,
      { type: 'CHECK_RESALE_MONITOR_OZON_STATUS' },
      RESALE_MONITOR_PING_TIMEOUT_MS,
    );
    statusPatch.can_access_ozon = status?.success === false ? false : status?.can_access_ozon !== false;
    statusPatch.ozon_login_hint = status?.ozon_login_hint || 'unknown';
    statusPatch.last_error = status?.error || '';
    return {
      success: status?.success !== false,
      logged_in: true,
      ...statusPatch,
    };
  } catch (error) {
    statusPatch.can_access_ozon = false;
    statusPatch.last_error = error instanceof Error ? error.message : 'Ozon 状态检查失败';
    return {
      success: false,
      logged_in: true,
      ...statusPatch,
      error: statusPatch.last_error,
    };
  }
}

async function checkResaleMonitorPluginStatus(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const session = await getStoredPluginSession();
  if (!session.accessToken && !session.refreshToken) {
    return {
      success: false,
      logged_in: false,
      code: 'erp_login_required',
      error: '请先登录 GoldMiner',
    };
  }

  const stop = await ozonRequestBudget.status();
  if (stop) return { success: false, logged_in: true, can_access_ozon: false, ozon_login_hint: stop.code, ...stop };
  const cacheKey = `${baseUrl}:${session.authUpdatedAt || ''}`;
  const force = request?.force === true;
  const cached = resaleMonitorStatusProbeCache;
  if (
    !force &&
    cached?.key === cacheKey &&
    cached?.response &&
    Date.now() - cached.cachedAt < RESALE_MONITOR_STATUS_CACHE_TTL_MS
  ) {
    return cached.response;
  }

  if (resaleMonitorStatusProbeInFlight?.key === cacheKey) {
    return await resaleMonitorStatusProbeInFlight.promise;
  }

  const promise = performResaleMonitorPluginStatusProbe()
    .then((response) => {
      resaleMonitorStatusProbeCache = {
        key: cacheKey,
        cachedAt: Date.now(),
        response,
      };
      return response;
    })
    .finally(() => {
      if (resaleMonitorStatusProbeInFlight?.promise === promise) {
        resaleMonitorStatusProbeInFlight = null;
      }
    });

  resaleMonitorStatusProbeInFlight = { key: cacheKey, promise };
  return await promise;
}

async function verifyResaleMonitorPluginAuth(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const sessionState = await ensureStoredPluginSession(baseUrl);
  if (!sessionState.loggedIn || !sessionState.accessToken) {
    return {
      success: false,
      logged_in: false,
      auth_degraded: sessionState.degraded === true,
      auth_error: sessionState.error || '插件登录已过期，请重新登录 GoldMiner',
      auth_failure_code: sessionState.code || 'UNAUTHENTICATED',
      error: sessionState.error || '插件登录已过期，请重新登录 GoldMiner',
    };
  }
  if (sessionState.degraded) {
    return {
      success: false,
      logged_in: true,
      auth_degraded: true,
      auth_error: sessionState.error || '插件认证预检失败，请稍后重试',
      auth_failure_code: sessionState.code || 'AUTH_TEMPORARY_FAILURE',
      error: sessionState.error || '插件认证预检失败，请稍后重试',
    };
  }

  return {
    success: true,
    logged_in: true,
    auth_degraded: sessionState.degraded === true,
    auth_error: sessionState.error || '',
    auth_failure_code: sessionState.code || '',
    auth_updated_at: sessionState.authUpdatedAt || null,
  };
}

async function startResaleMonitorManualRefresh(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const runId = String(request?.runId || request?.run_id || '').trim();
  if (!runId) {
    return {
      success: false,
      error: '缺少刷新任务 ID',
    };
  }

  const generation = runtimeEnvironmentGeneration;
  const sessionState = await ensureStoredPluginSession(baseUrl);
  if (!sessionState.loggedIn || !sessionState.accessToken) {
    return {
      success: false,
      code: 'erp_login_required',
      error: '请先登录 GoldMiner',
    };
  }

  const storageKey = await getResaleMonitorActiveRefreshKey();
  if (!storageKey || generation !== runtimeEnvironmentGeneration) {
    return { success: false, code: 'erp_login_required', error: '请先登录 GoldMiner' };
  }
  const stop = await ozonRequestBudget.status();
  // 同一次启动可能由多个页面发来，保留正在执行的任务及恢复快照。
  const active = await getStoredResaleMonitorActiveRefresh(storageKey);
  if (generation !== runtimeEnvironmentGeneration) {
    return { success: false, code: 'runtime_environment_changed', error: '账号或运行环境已变化' };
  }
  if (active?.runId === runId) {
    void runResaleMonitorManualRefreshLoop(active);
    return { success: true, run_id: runId };
  }
  if (active?.pendingResult || resaleMonitorManualRefreshInFlight) {
    return { success: false, code: 'refresh_in_progress', error: '正在处理上一次刷新，请稍候' };
  }

  if (stop) return { success: false, ...stop };
  // 启动写入和恢复共用同一把锁，避免另一条启动消息覆盖刚写入的任务。
  resaleMonitorManualRefreshInFlight = true;
  try {
    await setStoredResaleMonitorActiveRefresh({ runId, baseUrl, startedAt: Date.now() }, storageKey);
  } finally {
    resaleMonitorManualRefreshInFlight = false;
  }
  console.info('[Resale Monitor] manual refresh started', {
    run_id: runId,
  });
  scheduleResaleMonitorManualRefreshResume();
  void runResaleMonitorManualRefreshLoop({ runId, baseUrl });
  return {
    success: true,
    run_id: runId,
  };
}

async function resumeResaleMonitorManualRefreshFromStorage() {
  try {
    await chrome.alarms.clear(RESALE_MONITOR_LEGACY_ALARM_NAME);
  } catch (_) {}
  const active = await getStoredResaleMonitorActiveRefresh();
  if (!active?.runId) {
    void runResaleMonitorManualRefreshLoop({ baseUrl: String(active?.baseUrl || '') });
    return;
  }
  scheduleResaleMonitorManualRefreshResume();
  void runResaleMonitorManualRefreshLoop({
    runId: String(active.runId || ''),
    baseUrl: String(active.baseUrl || ''),
  });
}

function wakeResaleMonitorManualRefreshFromServer(baseUrl = '') {
  void runResaleMonitorManualRefreshLoop({ baseUrl: String(baseUrl || '') });
}

async function runResaleMonitorDueCheckLoop(baseUrl = '') {
  if (resaleMonitorDueCheckInFlight || resaleMonitorManualRefreshInFlight) {
    return;
  }
  const activeRefresh = await getStoredResaleMonitorActiveRefresh();
  if (activeRefresh?.runId) {
    return;
  }

  resaleMonitorDueCheckInFlight = true;
  try {
    const runtimeBaseUrl = baseUrl || await getRuntimeWebBaseUrl();
    const sessionState = await ensureStoredPluginSession(runtimeBaseUrl);
    if (!sessionState.loggedIn || !sessionState.accessToken || sessionState.degraded === true) {
      return;
    }

    if (await ozonRequestBudget.status()) return;
    const taskPayload = await fetchResaleMonitorPluginCheckTasksFromApi(runtimeBaseUrl, sessionState.accessToken, 5);
    const tasks = Array.isArray(taskPayload?.tasks) ? taskPayload.tasks : [];
    if (tasks.length === 0) {
      return;
    }

    const results = [];
    for (const task of tasks) {
      if (resaleMonitorManualRefreshInFlight || await getStoredResaleMonitorActiveRefresh() || await ozonRequestBudget.status()) {
        break;
      }
      results.push(await runResaleMonitorCheckWithRetry(task));
    }
    if (results.length > 0) {
      const submitSession = await ensureStoredPluginSession(runtimeBaseUrl);
      if (submitSession.loggedIn && submitSession.accessToken && submitSession.degraded !== true) {
        await submitResaleMonitorPluginCheckResultsToApi(runtimeBaseUrl, submitSession.accessToken, results);
      }
    }
  } catch (error) {
    console.warn('[Resale Monitor] due check failed:', error);
  } finally {
    resaleMonitorDueCheckInFlight = false;
  }
}

async function runResaleMonitorManualRefreshLoop(activeRefresh) {
  if (resaleMonitorManualRefreshInFlight) {
    return;
  }
  resaleMonitorManualRefreshInFlight = true;
  const generation = runtimeEnvironmentGeneration;
  let baseUrl = activeRefresh?.baseUrl || '';
  let runId = String(activeRefresh?.runId || '').trim();
  let taskStatus = {
    can_access_ozon: null,
    ozon_login_hint: 'unknown',
    last_error: '',
  };

  try {
    const storageKey = await getResaleMonitorActiveRefreshKey();
    if (!storageKey) return;
    baseUrl = baseUrl || await getRuntimeWebBaseUrl();

    while (generation === runtimeEnvironmentGeneration) {
      const stored = await getStoredResaleMonitorActiveRefresh(storageKey);
      if (runId && (!stored?.runId || stored.runId !== runId)) {
        return;
      }

      if (stored?.pendingResult) {
        runId = stored.runId;
        baseUrl = stored.baseUrl || baseUrl;
        const retryAt = Number(stored.resultRetryAt) || 0;
        if (retryAt > Date.now()) {
          scheduleResaleMonitorManualRefreshResume(retryAt);
          return;
        }

        // 旧版已尝试的记录也按结果未知处理。核对请求使用原令牌，不领取新任务。
        const needsReconciliation = stored.resultSubmissionStarted === true;
        const submission = { outcome: 'not_sent', retryAfterMs: 0 };
        const isTerminal = (data) => data?.accepted === false && (
          data.duplicate === true || ['lease_lost', 'already_terminal', 'run_not_found', 'item_not_found'].includes(data.code)
        );
        try {
          const session = await ensureResaleMonitorManualRefreshSession(baseUrl, runId, 'submit');
          if (!session?.accessToken) throw new Error('刷新结果等待插件登录');
          if (generation !== runtimeEnvironmentGeneration) return;

          let confirmed = false;
          if (needsReconciliation) {
            const status = await heartbeatResaleMonitorManualRefreshTask(baseUrl, session.accessToken, {
              ...stored.pendingResult, run_id: runId,
            });
            confirmed = isTerminal(status);
            if (!confirmed && status?.accepted !== true) throw new Error('刷新结果暂时无法核对');
          }
          if (!confirmed) {
            if (generation !== runtimeEnvironmentGeneration) return;
            // 发送前持久化标记，后台在收到回应前退出时仍能核对回执。
            await setStoredResaleMonitorActiveRefresh({ ...stored, resultSubmissionStarted: true }, storageKey);
            scheduleResaleMonitorManualRefreshResume();
            if (generation !== runtimeEnvironmentGeneration) return;
            const result = await submitResaleMonitorManualRefreshResult(baseUrl, session.accessToken, stored.pendingResult, submission);
            if (result?.accepted !== true && !isTerminal(result)) {
              if (result?.accepted === false) submission.outcome = 'rejected';
              throw new Error('刷新结果尚未确认保存');
            }
          }
        } catch (error) {
          // 核对失败仍保留未知状态；明确拒绝或未发送的请求可直接重提。
          if (generation !== runtimeEnvironmentGeneration) return;
          const terminalRejection = error?.status >= 400 && error.status < 500 &&
            isTerminal({ accepted: false, code: error.code });
          if (!terminalRejection) {
            const attempts = (Number(stored.resultRetryAttempts) || 0) + 1;
            const nextRetryAt = getPluginResultRetryAt(attempts, submission.retryAfterMs);
            await setStoredResaleMonitorActiveRefresh({
              ...stored,
              resultSubmissionStarted: submission.outcome === 'unknown' ||
                (submission.outcome === 'not_sent' && needsReconciliation),
              resultRetryAttempts: attempts,
              resultRetryAt: nextRetryAt,
            }, storageKey);
            console.warn('[Resale Monitor] pending result will retry:', error);
            scheduleResaleMonitorManualRefreshResume(nextRetryAt);
            return;
          }
        }
        if (generation !== runtimeEnvironmentGeneration) return;
        await setStoredResaleMonitorActiveRefresh({
          ...stored,
          pendingResult: null,
          resultSubmissionStarted: false,
          resultRetryAt: 0,
          resultRetryAttempts: 0,
          currentTask: null,
          updatedAt: Date.now(),
        }, storageKey);
        continue;
      }

      const claimSession = await ensureResaleMonitorManualRefreshSession(baseUrl, runId, 'claim');
      if (!claimSession?.accessToken || generation !== runtimeEnvironmentGeneration) {
        return;
      }

      // 先补交持有任务的回执，再检查能否领取新租约。
      const stop = await ozonRequestBudget.status();
      if (stop) {
        taskStatus.last_error = stop.error;
        taskStatus.ozon_login_hint = stop.code;
        return;
      }
      const taskPayload = await fetchResaleMonitorManualRefreshTask(baseUrl, claimSession.accessToken, runId);
      if (generation !== runtimeEnvironmentGeneration) return;
      if (taskPayload?.feature_enabled === false || taskPayload?.run_complete || !taskPayload?.task) {
        if (runId) {
          await clearStoredResaleMonitorActiveRefresh(runId, storageKey);
        }
        return;
      }

      const task = taskPayload.task;
      const taskRunId = String(task.run_id || runId || '').trim();
      if (!taskRunId) {
        return;
      }
      if (!runId) {
        runId = taskRunId;
        await setStoredResaleMonitorActiveRefresh({
          runId,
          baseUrl,
          startedAt: Date.now(),
        }, storageKey);
        console.info('[Resale Monitor] manual refresh run claimed', {
          run_id: runId,
        });
        scheduleResaleMonitorManualRefreshResume();
      }

      let result = null;
      await setStoredResaleMonitorActiveRefresh({
        runId,
        baseUrl,
        startedAt: Number(stored?.startedAt) || Date.now(),
        currentTask: {
          run_id: taskRunId,
          run_item_id: task.run_item_id,
          item_id: task.item_id,
          claim_token: task.claim_token,
          attempt_count: task.attempt_count,
        },
        pendingResult: null,
        updatedAt: Date.now(),
      }, storageKey);
      const heartbeat = startResaleMonitorTaskHeartbeat(baseUrl, runId, task);
      try {
        result = await runResaleMonitorCheckWithRetry(task);
        taskStatus.can_access_ozon = !await ozonRequestBudget.status();
        taskStatus.last_error = result.status === 'success' ? '' : trimBackgroundString(result.error_message);
      } catch (transportError) {
        taskStatus.can_access_ozon = null;
        taskStatus.last_error = transportError instanceof Error ? transportError.message : 'Ozon 刷新内容脚本不可用';
        result = {
          run_id: runId,
          run_item_id: task.run_item_id,
          item_id: task.item_id,
          sku: task.sku,
          status: 'failed',
          failure_code: 'network_failed',
          error_message: taskStatus.last_error,
        };
      } finally {
        heartbeat.stop();
      }

      if (result && generation === runtimeEnvironmentGeneration) {
        if (heartbeat.leaseLost()) {
          console.warn('[Resale Monitor] task lease lost before result submission', {
            run_id: runId,
            run_item_id: task.run_item_id,
          });
          await setStoredResaleMonitorActiveRefresh({
            runId,
            baseUrl,
            startedAt: Number(stored?.startedAt) || Date.now(),
            currentTask: null,
            pendingResult: null,
            updatedAt: Date.now(),
          }, storageKey);
          continue;
        }
        taskStatus.ozon_login_hint = inferResaleMonitorOzonLoginHint([result]);
        taskStatus.last_error = result.status === 'success' ? '' : (trimBackgroundString(result.error_message) || taskStatus.last_error);
        const pendingResult = {
          ...result,
          run_id: runId,
          run_item_id: result.run_item_id || task.run_item_id,
          item_id: result.item_id || task.item_id,
          claim_token: task.claim_token,
        };
        await setStoredResaleMonitorActiveRefresh({
          runId,
          baseUrl,
          startedAt: Number(stored?.startedAt) || Date.now(),
          currentTask: null,
          pendingResult,
          updatedAt: Date.now(),
        }, storageKey);
      }
    }
  } catch (error) {
    taskStatus.last_error = error instanceof Error ? error.message : String(error || '防跟卖主动刷新失败');
    taskStatus.can_access_ozon = taskStatus.can_access_ozon === true ? true : false;
    console.warn('[Resale Monitor] manual refresh failed:', error);
    scheduleResaleMonitorManualRefreshResume();
  } finally {
    resaleMonitorManualRefreshInFlight = false;
  }
}

function normalizeOzonDisplaySkuList(rawSkus, limit = OZON_DISPLAY_METRICS_BATCH_LIMIT) {
  return Array.from(new Set(ensureBackgroundStringArray(rawSkus))).slice(0, limit);
}

function isFreshOzonDisplayMetricsItem(item, ttlMs) {
  const cachedAt = Number(item?.cachedAt);
  return Number.isFinite(cachedAt) && Date.now() - cachedAt <= ttlMs;
}

function cloneOzonDisplayMetricsItem(item, fallbackSku = '') {
  return normalizeOzonDisplayMetricsItem(item, fallbackSku);
}

function getOzonDisplayMetricsStorageCacheKey() {
  return OZON_DISPLAY_METRICS_LOCAL_CACHE_KEY;
}

async function readOzonDisplayMetricsLocalCache() {
  try {
    const result = await chrome.storage.local.get([getOzonDisplayMetricsStorageCacheKey()]);
    const rawCache = result?.[getOzonDisplayMetricsStorageCacheKey()];
    return rawCache && typeof rawCache === 'object' && !Array.isArray(rawCache) ? rawCache : {};
  } catch (_) {
    return {};
  }
}

function pruneOzonDisplayMetricsCacheObject(rawCache) {
  const cacheObject = rawCache && typeof rawCache === 'object' && !Array.isArray(rawCache) ? rawCache : {};
  const entries = Object.entries(cacheObject)
    .map(([sku, value]) => [trimBackgroundString(sku), cloneOzonDisplayMetricsItem(value, trimBackgroundString(sku))])
    .filter(([sku, value]) =>
      sku &&
      isFreshOzonDisplayMetricsItem(value, OZON_DISPLAY_METRICS_LOCAL_CACHE_TTL_MS) &&
      value.status !== 'missing',
    );
  return Object.fromEntries(entries);
}

async function writeOzonDisplayMetricsLocalCacheItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return;
  }

  try {
    const nextCache = pruneOzonDisplayMetricsCacheObject(await readOzonDisplayMetricsLocalCache());
    items.forEach((item) => {
      const sku = trimBackgroundString(item?.sku);
      if (!sku) return;
      nextCache[sku] = cloneOzonDisplayMetricsItem(item, sku);
    });
    await chrome.storage.local.set({
      [getOzonDisplayMetricsStorageCacheKey()]: nextCache,
    });
  } catch (_) {
    // ignore cache persistence failures
  }
}

function readOzonDisplayMetricsMemoryCacheItem(sku) {
  const normalizedSku = trimBackgroundString(sku);
  if (!normalizedSku) return null;
  const cachedItem = ozonDisplayMetricsMemoryCache.get(normalizedSku);
  if (!cachedItem) return null;
  if (!isFreshOzonDisplayMetricsItem(cachedItem, OZON_DISPLAY_METRICS_MEMORY_CACHE_TTL_MS)) {
    ozonDisplayMetricsMemoryCache.delete(normalizedSku);
    return null;
  }
  return cloneOzonDisplayMetricsItem(cachedItem, normalizedSku);
}

function writeOzonDisplayMetricsMemoryCacheItems(items) {
  if (!Array.isArray(items)) return;
  items.forEach((item) => {
    const sku = trimBackgroundString(item?.sku);
    if (!sku) return;
    ozonDisplayMetricsMemoryCache.set(sku, cloneOzonDisplayMetricsItem(item, sku));
  });
}

async function getCachedOzonDisplayMetricsItems(skus) {
  const normalizedSkus = normalizeOzonDisplaySkuList(skus, OZON_DISPLAY_METRICS_FAST_LIMIT);
  if (normalizedSkus.length === 0) {
    return [];
  }

  const storageCache = pruneOzonDisplayMetricsCacheObject(await readOzonDisplayMetricsLocalCache());
  return normalizedSkus.map((sku) => {
    const memoryItem = readOzonDisplayMetricsMemoryCacheItem(sku);
    if (memoryItem) {
      return memoryItem;
    }
    if (storageCache[sku]) {
      const storageItem = cloneOzonDisplayMetricsItem(storageCache[sku], sku);
      ozonDisplayMetricsMemoryCache.set(sku, storageItem);
      return storageItem;
    }
    return null;
  }).filter(Boolean);
}

async function readOzonDisplayMetricsAttemptState() {
  try {
    const storageArea = chrome.storage.session || chrome.storage.local;
    const result = await storageArea.get([OZON_DISPLAY_METRICS_ATTEMPT_STATE_KEY]);
    const raw = result?.[OZON_DISPLAY_METRICS_ATTEMPT_STATE_KEY];
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (_) {
    return {};
  }
}

async function claimOzonDisplayMetricsRefreshSkusInternal(skus) {
  const now = Date.now();
  const current = await readOzonDisplayMetricsAttemptState();
  const next = {};
  Object.entries(current)
    .filter(([, attemptedAt]) => Number(attemptedAt) > now - OZON_DISPLAY_METRICS_ATTEMPT_COOLDOWN_MS)
    .sort((left, right) => Number(right[1]) - Number(left[1]))
    .slice(0, OZON_DISPLAY_METRICS_ATTEMPT_LIMIT)
    .forEach(([sku, attemptedAt]) => {
      next[sku] = Number(attemptedAt);
    });
  const claimed = skus.filter((sku) => !next[sku]);
  claimed.forEach((sku) => {
    next[sku] = now;
  });
  const bounded = Object.fromEntries(
    Object.entries(next)
      .sort((left, right) => Number(right[1]) - Number(left[1]))
      .slice(0, OZON_DISPLAY_METRICS_ATTEMPT_LIMIT),
  );
  try {
    const storageArea = chrome.storage.session || chrome.storage.local;
    await storageArea.set({ [OZON_DISPLAY_METRICS_ATTEMPT_STATE_KEY]: bounded });
  } catch (_) {}
  return claimed;
}

function claimOzonDisplayMetricsRefreshSkus(skus) {
  const claim = ozonDisplayMetricsAttemptClaimPromise.then(() =>
    claimOzonDisplayMetricsRefreshSkusInternal(skus),
  );
  ozonDisplayMetricsAttemptClaimPromise = claim.catch(() => []);
  return claim;
}

function shouldRefreshSellerInfo(item) {
  return item?.needsSellerSalesSync === true || item?.needsSellerVariantSync === true;
}

async function fetchOzonDisplayMetricsFromServer(baseUrl, token, skus, context) {
  const apiUrl = await buildPluginOzonDisplayMetricsUrl(baseUrl);
  const payload = await postPluginJson(apiUrl, token, {
    skus,
    context: trimBackgroundString(context) || 'list',
  }, '读取 Ozon 指标失败', baseUrl);

  const rawItems = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  return skus.map((sku) => {
    const matched = rawItems.find((item) => trimBackgroundString(item?.sku) === sku) || null;
    return normalizeOzonDisplayMetricsItem(matched, sku);
  });
}

async function syncOzonSellerMetricsBatchToServer(baseUrl, token, items) {
  const normalizedItems = (Array.isArray(items) ? items : [])
    .map((item) => ({
      sku: trimBackgroundString(item?.sku),
      salesPayload: item?.salesPayload ?? null,
      variantPayload: item?.variantPayload ?? null,
    }))
    .filter((item) => item.sku && (item.salesPayload || item.variantPayload))
    .slice(0, 60);
  if (normalizedItems.length === 0) return [];
  const refreshedItems = [];
  for (let index = 0; index < normalizedItems.length; index += OZON_DISPLAY_METRICS_FAST_LIMIT) {
    const payload = await postPluginJson(
      await buildPluginOzonSellerSyncUrl(baseUrl),
      token,
      { items: normalizedItems.slice(index, index + OZON_DISPLAY_METRICS_FAST_LIMIT) },
      '批量同步 Ozon Seller 指标失败',
      baseUrl,
    );
    const rawItems = Array.isArray(payload?.data?.items) ? payload.data.items : [];
    refreshedItems.push(...rawItems.map((item) =>
      normalizeOzonDisplayMetricsItem(item, trimBackgroundString(item?.sku)),
    ));
  }
  return refreshedItems;
}

let ozonSellerCookieBreakerState = null;

/**
 * 读取 Seller Cookie 熔断状态（内存优先，Service Worker 重启后从 session 存储恢复）。
 * @returns {Promise<Record<string, {code: string, until: number}>>} 按 Ozon 公司（无公司时为 *）记录的熔断
 */
async function readOzonSellerCookieBreakerState() {
  if (ozonSellerCookieBreakerState) return ozonSellerCookieBreakerState;
  try {
    const storageArea = chrome.storage.session || chrome.storage.local;
    const stored = await storageArea.get(OZON_SELLER_COOKIE_BREAKER_STATE_KEY);
    const value = stored?.[OZON_SELLER_COOKIE_BREAKER_STATE_KEY];
    ozonSellerCookieBreakerState = value && typeof value === 'object' ? value : {};
  } catch (_) {
    ozonSellerCookieBreakerState = {};
  }
  return ozonSellerCookieBreakerState;
}

/**
 * 写入（或清除）某个 Ozon 公司的 Seller Cookie 熔断，同时清理过期记录。
 * @param {string} companyKey Ozon 公司编号，无公司时为 *
 * @param {string} code 服务端错误码；为空表示清除
 * @returns {Promise<void>}
 */
async function writeOzonSellerCookieBreaker(companyKey, code) {
  const now = Date.now();
  const current = await readOzonSellerCookieBreakerState();
  const next = Object.fromEntries(Object.entries(current).filter(([, entry]) => Number(entry?.until) > now));
  if (code) next[companyKey] = { code, until: now + OZON_SELLER_COOKIE_BREAKER_MS };
  else delete next[companyKey];
  ozonSellerCookieBreakerState = next;
  try {
    const storageArea = chrome.storage.session || chrome.storage.local;
    await storageArea.set({ [OZON_SELLER_COOKIE_BREAKER_STATE_KEY]: next });
  } catch (_) {}
}

/** 重新绑定 Seller Cookie 后清除全部熔断，下一次刷新立即重试服务端。 */
async function clearOzonSellerCookieBreakers() {
  ozonSellerCookieBreakerState = {};
  try {
    const storageArea = chrome.storage.session || chrome.storage.local;
    await storageArea.remove(OZON_SELLER_COOKIE_BREAKER_STATE_KEY);
  } catch (_) {}
}

async function fetchOzonSellerCookieMetricsFromServer(baseUrl, token, skus, options = {}) {
  const normalizedSkus = normalizeOzonDisplaySkuList(skus, 60);
  if (normalizedSkus.length === 0) {
    return {
      items: [],
      refreshedCount: 0,
      skippedCount: 0,
      binding: null,
    };
  }

  const cookieSnapshot = await readOzonSellerCookieSnapshot();
  const companyKey = trimBackgroundString(cookieSnapshot.companyId) || '*';
  // 熔断期间不请求服务端，抛出与服务端相同的错误码，调用方照旧退回浏览器标签页取数。
  const breaker = (await readOzonSellerCookieBreakerState())[companyKey];
  if (breaker && Number(breaker.until) > Date.now()) {
    throw Object.assign(new Error('Ozon Seller Cookie 未就绪，暂停服务端刷新'), { code: breaker.code, breakerOpen: true });
  }
  let payload;
  try {
    payload = await postPluginJson(
      await buildPluginOzonSellerCookieMetricsUrl(baseUrl),
      token,
      {
        skus: normalizedSkus,
        ozon_company_id: trimBackgroundString(cookieSnapshot.companyId) || undefined,
        variant_only: options.variantOnly === true,
      },
      '刷新 Ozon Seller 指标失败',
      baseUrl,
    );
  } catch (error) {
    if (OZON_SELLER_COOKIE_BREAKER_CODES.has(trimBackgroundString(error?.code))) {
      await writeOzonSellerCookieBreaker(companyKey, trimBackgroundString(error.code));
    }
    throw error;
  }

  const rawItems = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  return {
    items: normalizedSkus.map((sku) => {
      const matched = rawItems.find((item) => trimBackgroundString(item?.sku) === sku) || null;
      return normalizeOzonDisplayMetricsItem(matched, sku);
    }),
    refreshedCount: Number.isFinite(Number(payload?.data?.refreshedCount)) ? Number(payload.data.refreshedCount) : 0,
    skippedCount: Number.isFinite(Number(payload?.data?.skippedCount)) ? Number(payload.data.skippedCount) : 0,
    deferredCount: Number.isFinite(Number(payload?.data?.deferredCount)) ? Number(payload.data.deferredCount) : 0,
    deferredSkus: normalizeOzonDisplaySkuList(payload?.data?.deferredSkus, 60),
    refreshSource: trimBackgroundString(payload?.data?.refreshSource) || 'cookie',
    binding: payload?.data?.binding || null,
  };
}

async function fetchOzonSkuMetricSizeWeightFromServer(baseUrl, token, skus) {
  const normalizedSkus = normalizeOzonDisplaySkuList(skus, 60);
  if (normalizedSkus.length === 0) {
    return [];
  }

  const apiUrl = await buildPluginOzonSkuMetricsUrl(baseUrl);
  const payload = await postPluginJson(apiUrl, token, {
    skus: normalizedSkus,
  }, '读取 Ozon SKU 尺寸重量失败', baseUrl);
  const rawItems = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  return normalizedSkus.map((sku) => {
    const matched = rawItems.find((item) => trimBackgroundString(item?.sku) === sku) || {};
    const normalized = matched?.normalized && typeof matched.normalized === 'object' ? matched.normalized : {};
    return {
      sku,
      source: trimBackgroundString(matched?.source) || 'missing',
      cacheHit: matched?.cacheHit === true,
      needsSellerVariantSync: matched?.needsSellerVariantSync === true,
      complete: matched?.complete === true,
      freshness: matched?.freshness && typeof matched.freshness === 'object' ? matched.freshness : {},
      raw: matched?.raw && typeof matched.raw === 'object' ? matched.raw : {},
      normalized: {
        length_mm: parsePositiveIntegerLike(normalized.length_mm),
        width_mm: parsePositiveIntegerLike(normalized.width_mm),
        height_mm: parsePositiveIntegerLike(normalized.height_mm),
        weight_g: parsePositiveIntegerLike(normalized.weight_g),
      },
      warnings: Array.isArray(matched?.warnings)
        ? matched.warnings.map((item) => trimBackgroundString(item)).filter(Boolean).slice(0, 5)
        : [],
    };
  });
}

function parsePositiveIntegerLike(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  const rounded = Math.round(parsed);
  return rounded > 0 ? rounded : null;
}

function hasCompleteOzonSizeWeight(item) {
  const normalized = item?.normalized && typeof item.normalized === 'object' ? item.normalized : {};
  return Boolean(
    parsePositiveIntegerLike(normalized.length_mm) &&
    parsePositiveIntegerLike(normalized.width_mm) &&
    parsePositiveIntegerLike(normalized.height_mm) &&
    parsePositiveIntegerLike(normalized.weight_g)
  );
}

function normalizeOzonSellerMetricsCode(value) {
  const code = trimBackgroundString(value);
  return [
    'seller_tab_unavailable',
    'seller_login_required',
    'seller_challenge_required',
    'seller_rate_limited',
    'seller_permission_denied',
    'seller_request_timeout',
    'seller_request_failed',
  ].includes(code)
    ? code
    : 'seller_request_failed';
}

function getOzonSellerMetricsStatusMessage(code) {
  const normalizedCode = normalizeOzonSellerMetricsCode(code);
  if (normalizedCode === 'seller_login_required') {
    return '请在 Ozon Seller 后台完成登录后自动同步指标';
  }
  if (normalizedCode === 'seller_challenge_required') {
    return 'OZON 已要求验证，指标同步已暂停，请在浏览器中手动处理';
  }
  if (normalizedCode === 'seller_permission_denied') return 'OZON 拒绝读取指标，请检查 Seller 账号权限';
  if (normalizedCode === 'seller_rate_limited') {
    return 'OZON 请求过快，请稍后再试';
  }
  if (normalizedCode === 'seller_request_timeout') {
    return 'Ozon Seller 响应较慢，稍后自动重试';
  }
  if (normalizedCode === 'seller_tab_unavailable') {
    return '无法打开 Ozon Seller 后台，请手动打开 seller.ozon.ru';
  }
  return 'Ozon Seller 指标同步失败，稍后自动重试';
}

function getOzonSellerMetricsPriority(context) {
  const normalizedContext = trimBackgroundString(context);
  if (normalizedContext === 'detail') {
    return 0;
  }
  if (normalizedContext === 'collection') {
    return 10;
  }
  return 20;
}

function runOzonSellerApiQueue() {
  while (ozonSellerApiActiveCount < OZON_SELLER_API_MAX_CONCURRENCY && ozonSellerApiQueue.length > 0) {
    const now = Date.now();
    ozonSellerApiQueue.sort((left, right) => compareRequests(left, right, now));
    const task = ozonSellerApiQueue.shift();
    ozonSellerApiActiveCount += 1;
    task.run()
      .then(task.resolve)
      .catch((error) => {
        const result = {
          success: false,
          code: 'seller_request_failed',
          error: error?.message || String(error || 'Ozon Seller 请求失败'),
        };
        task.resolve(result);
      })
      .finally(() => {
        ozonSellerApiActiveCount = Math.max(0, ozonSellerApiActiveCount - 1);
        runOzonSellerApiQueue();
      });
  }
}

function enqueueOzonSellerApiRequest(run, options = {}) {
  return new Promise((resolve) => {
    ozonSellerApiQueue.push({
      run,
      resolve,
      priority: Number.isFinite(Number(options.priority)) ? Number(options.priority) : 20,
      queuedAt: Date.now(),
      order: ozonSellerApiQueueOrder++,
    });
    runOzonSellerApiQueue();
  });
}

async function waitForOzonSellerTabReady(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab?.id || tab.discarded === true) {
      return null;
    }
    if (tab.status === 'complete') {
      return tab;
    }
    await waitForTabComplete(tab.id, {
      timeoutMs: OZON_SELLER_TAB_LOAD_TIMEOUT_MS,
      pollIntervalMs: WORKER_TAB_POLL_INTERVAL_MS,
      phase: 'ozon_seller_metrics_load',
      throwOnTimeout: false,
    });
    const refreshedTab = await chrome.tabs.get(tab.id);
    return refreshedTab?.id ? refreshedTab : null;
  } catch (_) {
    return null;
  }
}

async function ensureOzonSellerMetricsTab() {
  const tabId = await ozonSellerTabManager.ensureTab();
  await observeOzonTab(tabId);
  await injectOzonRequestScript(tabId);
  return tabId;
}

/**
 * 读取 Seller 页面的店铺上下文，再从隔离环境按共享预算查询指标或变体。
 * @param {number} tabId Seller 标签页 ID。
 * @param {string} sku OZON 商品 SKU。
 * @param {string} apiType 查询类型。
 * @param {object} requestOptions 可指定变体或请求超时。
 * @param {number} priority 共享预算中的优先级。
 * @returns {Promise<object>} 接口数据或失败原因。
 */
async function executeSellerMetricsRequestInTab(tabId, sku, apiType, requestOptions, priority) {
  const executionResults = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: (requestedSku, requestedType, options) => {
      const trim = (value) => typeof value === 'string' ? value.trim() : '';
      const normalizeCompanyId = (value) => {
        const normalized = trim(value);
        return /^[0-9]{3,}$/.test(normalized) ? normalized : '';
      };
      const extractCompanyIdFromText = (value) => {
        const text = String(value || '').slice(0, 500000);
        const patterns = [
          /(?:sc_company_id|company_id|companyId|activeCompanyId|selectedCompanyId|currentCompanyId|sellerCompanyId)["'\s:=]+["']?([0-9]{3,})/i,
          /["'](?:sc_company_id|company_id|companyId|activeCompanyId|selectedCompanyId|currentCompanyId|sellerCompanyId)["']\s*:\s*["']?([0-9]{3,})/i,
        ];
        for (const pattern of patterns) {
          const match = text.match(pattern);
          const companyId = normalizeCompanyId(match?.[1]);
          if (companyId) {
            return companyId;
          }
        }
        return '';
      };
      const readStorageCompanyId = (storage) => {
        if (!storage) {
          return '';
        }
        const directKeys = [
          'ozon_company_id',
          'sc_company_id',
          'company_id',
          'companyId',
          'activeCompanyId',
          'selectedCompanyId',
          'currentCompanyId',
          'sellerCompanyId',
        ];
        for (const key of directKeys) {
          const companyId = normalizeCompanyId(storage.getItem(key));
          if (companyId) {
            return companyId;
          }
        }
        for (let index = 0; index < Math.min(storage.length, 200); index += 1) {
          const key = storage.key(index);
          const value = key ? storage.getItem(key) : '';
          const keyCompanyId = /company|sc_company/i.test(String(key || ''))
            ? normalizeCompanyId(value)
            : '';
          if (keyCompanyId) {
            return keyCompanyId;
          }
          const textCompanyId = extractCompanyIdFromText(`${key || ''}:${value || ''}`);
          if (textCompanyId) {
            return textCompanyId;
          }
        }
        return '';
      };
      const scanObjectForCompanyId = (value, path = '', depth = 0, seen = new WeakSet()) => {
        if (!value || typeof value !== 'object' || depth > 4) {
          return '';
        }
        if (seen.has(value)) {
          return '';
        }
        seen.add(value);
        const entries = Array.isArray(value)
          ? value.slice(0, 80).map((entry, index) => [String(index), entry])
          : Object.entries(value).slice(0, 160);
        for (const [key, entry] of entries) {
          const nextPath = `${path}.${key}`;
          const lowerKey = String(key).toLowerCase();
          const lowerPath = nextPath.toLowerCase();
          if (
            lowerKey === 'sc_company_id' ||
            lowerKey === 'company_id' ||
            lowerKey === 'companyid' ||
            lowerKey === 'activecompanyid' ||
            lowerKey === 'selectedcompanyid' ||
            lowerKey === 'currentcompanyid' ||
            lowerKey === 'sellercompanyid' ||
            (lowerKey === 'id' && lowerPath.includes('company'))
          ) {
            const companyId = normalizeCompanyId(entry);
            if (companyId) {
              return companyId;
            }
          }
          if (typeof entry === 'string') {
            const companyId = extractCompanyIdFromText(entry);
            if (companyId) {
              return companyId;
            }
          } else if (entry && typeof entry === 'object') {
            const companyId = scanObjectForCompanyId(entry, nextPath, depth + 1, seen);
            if (companyId) {
              return companyId;
            }
          }
        }
        return '';
      };
      const readGlobalCompanyId = () => {
        const globalKeys = [
          '__INITIAL_STATE__',
          '__APP_INITIAL_STATE__',
          '__NUXT__',
          '__NEXT_DATA__',
          '__APOLLO_STATE__',
          '__REDUX_STATE__',
          '__OZON_STATE__',
          'OZON_STATE',
        ];
        for (const key of globalKeys) {
          const companyId = scanObjectForCompanyId(window[key], key);
          if (companyId) {
            return companyId;
          }
        }
        const scripts = Array.from(document.querySelectorAll('script[type="application/json"], script#__NEXT_DATA__'))
          .slice(0, 20);
        for (const script of scripts) {
          const companyId = extractCompanyIdFromText(script.textContent || '');
          if (companyId) {
            return companyId;
          }
        }
        return '';
      };
      const readCookieValue = (name) => {
        const escapedName = String(name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const match = document.cookie.match(new RegExp(`(?:^|; )${escapedName}=([^;]*)`));
        return match ? decodeURIComponent(match[1]) : '';
      };
      const readCompanyId = () => {
        const candidates = [
          trim(localStorage.getItem('ozon_company_id')),
          trim(sessionStorage.getItem('ozon_company_id')),
          trim(readCookieValue('sc_company_id')),
          readStorageCompanyId(localStorage),
          readStorageCompanyId(sessionStorage),
          readGlobalCompanyId(),
        ];
        return candidates.map(normalizeCompanyId).find(Boolean) || '';
      };
      const companyId = readCompanyId();
      if (!companyId) return null;
      const requestedVariantId = trim(options?.variantId);
      let targetUrl = 'https://seller.ozon.ru/api/site/seller-analytics/what_to_sell/data/v3';
      let language = 'zh-Hans';
      let body = {
        limit: '50',
        offset: '0',
        filter: {
          stock: 'any_stock',
          period: 'monthly',
          categories: [],
          sku: requestedSku,
        },
        sort: {
          key: 'sum_gmv_desc',
        },
      };

      if (requestedType === 'variant') {
        targetUrl = 'https://seller.ozon.ru/api/v1/search-variant-model';
        language = 'RU';
        body = {
          name: requestedSku,
          limit: '50',
        };
      }

      if (requestedType === 'search-sku-base') {
        targetUrl = 'https://seller.ozon.ru/api/v1/search';
        language = 'RU';
        body = {
          company_id: companyId,
          need_total: true,
          filter: {
            children_nodes: {
              children_nodes: [
                {
                  input_leaf: {
                    sku: {
                      values: [requestedSku],
                    },
                  },
                },
              ],
              operator: 'AND',
            },
          },
          pagination: {
            limit: '50',
          },
          is_copy_allowed: false,
        };
      }

      if (requestedType === 'variant_v2') {
        if (!requestedVariantId) {
          return null;
        }
        targetUrl = 'https://seller.ozon.ru/api/site/seller-prototype/create-bundle-by-variant-id';
        language = 'RU';
        body = {
          company_id: companyId,
          variant_id: requestedVariantId,
          source: 'SOURCE_UI_COPY_MERGED',
        };
      }

      return { targetUrl, companyId, language, body };
    },
    args: [sku, apiType, requestOptions],
  });
  const request = executionResults?.[0]?.result;
  if (!request) return { success: false, code: 'seller_request_failed', error: '无法读取 Ozon Seller 公司信息' };
  const result = await fetchOzonJsonInTab(tabId, request.targetUrl, {
    'x-o3-company-id': request.companyId, 'x-o3-language': request.language,
  }, request.body, OZON_SELLER_METRICS_TIMEOUT_MS, priority);
  return { ...result, sku, companyId: request.companyId };
}

function sellerBudgetCode(code) {
  return {
    ozon_not_logged_in: 'seller_login_required', captcha_required: 'seller_challenge_required',
    rate_limited: 'seller_rate_limited', permission_denied: 'seller_permission_denied',
    timeout: 'seller_request_timeout',
  }[code];
}

async function executeOzonSellerMetricsRequest(sku, apiType, requestOptions = {}, schedulerOptions = {}) {
  const { priority = 20 } = schedulerOptions;
  const stop = await ozonRequestBudget.status();
  if (stop) return { success: false, code: sellerBudgetCode(stop.code), error: stop.error };
  return enqueueOzonSellerApiRequest(() => ozonSellerTabManager.runShared(async () => {
    try {
      throwOzonStop(await ozonRequestBudget.status());
      const tabId = await ensureOzonSellerMetricsTab();
      const result = await executeSellerMetricsRequestInTab(tabId, sku, apiType, requestOptions, priority);
      return result.success ? result : { ...result, code: sellerBudgetCode(result.code) || 'seller_request_failed' };
    } catch (error) {
      return { success: false, code: sellerBudgetCode(trimBackgroundString(error?.code)) || 'seller_tab_unavailable', error: error.message, sku };
    }
  }), { priority });
}

function logOzonSellerMetricsRequestFailure(payload, fallback) {
  if (!payload || payload.success === true) {
    return;
  }
  console.warn('[Ozon Seller Metrics] upstream request failed:', {
    path: trimBackgroundString(payload.path) || trimBackgroundString(fallback?.path),
    status: payload.status || null,
    sku: trimBackgroundString(payload.sku) || trimBackgroundString(fallback?.sku),
    companyId: trimBackgroundString(payload.companyId) || trimBackgroundString(fallback?.companyId),
    code: trimBackgroundString(payload.code) || '',
    error: trimBackgroundString(payload.error) || 'UNKNOWN_ERROR',
  });
}

function collectOzonSellerRecords(value, records = []) {
  if (Array.isArray(value)) {
    value.forEach((entry) => collectOzonSellerRecords(entry, records));
    return records;
  }
  if (!value || typeof value !== 'object') {
    return records;
  }

  records.push(value);
  ['data', 'items', 'variants', 'result', 'results'].forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      collectOzonSellerRecords(value[key], records);
    }
  });
  return records;
}

function findOzonSellerRecordBySku(payload, sku) {
  const normalizedSku = trimBackgroundString(sku);
  const records = collectOzonSellerRecords(payload);
  const skuKeys = ['sku', 'offer_id', 'source_sku_id', 'sku_id', 'variant_id', 'id', 'name'];

  return (
    records.find((record) => skuKeys.some((key) => trimBackgroundString(record?.[key]) === normalizedSku)) ||
    records.find((record) => Array.isArray(record?.attributes)) ||
    records.find((record) => trimBackgroundString(record?.variant_id || record?.variantId)) ||
    records[0] ||
    null
  );
}

function extractOzonSellerVariantId(payload, sku) {
  const record = findOzonSellerRecordBySku(payload, sku);
  const candidate = record?.variant_id ?? record?.variantId ?? record?.id;
  return trimBackgroundString(candidate);
}

function hasOzonSellerVariantValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0;
}

function hasOzonSellerAttributeValue(attributes, keys) {
  if (!Array.isArray(attributes)) {
    return false;
  }

  return attributes.some((attribute) => {
    const key = trimBackgroundString(attribute?.key);
    return keys.includes(key) && hasOzonSellerVariantValue(attribute?.value);
  });
}

function readOzonSellerVariantCompleteness(payload, sku) {
  const record = findOzonSellerRecordBySku(payload, sku);
  const attributes = Array.isArray(record?.attributes) ? record.attributes : [];

  return {
    hasVolume:
      hasOzonSellerAttributeValue(attributes, ['9456']) &&
      hasOzonSellerAttributeValue(attributes, ['9454']) &&
      hasOzonSellerAttributeValue(attributes, ['9455']),
    hasWeight: hasOzonSellerAttributeValue(attributes, ['4497']),
  };
}

async function fetchOzonSellerSalesPayload(sku, options = {}) {
  const salesPayload = await executeOzonSellerMetricsRequest(sku, 'sales', {}, {
    priority: options.priority,
  });
  if (!(salesPayload?.success && salesPayload.data)) {
    logOzonSellerMetricsRequestFailure(salesPayload, {
      path: '/api/site/seller-analytics/what_to_sell/data/v3',
      sku,
    });
  }
  return salesPayload;
}

async function fetchOzonSellerVariantPayload(sku, options = {}) {
  const skuBasePayload = await executeOzonSellerMetricsRequest(sku, 'search-sku-base', {}, {
    priority: options.priority,
  });
  if (!(skuBasePayload?.success && skuBasePayload.data)) {
    logOzonSellerMetricsRequestFailure(skuBasePayload, {
      path: '/api/v1/search',
      sku,
    });
  }
  if (isBlockingOzonSellerMetricsFailure(skuBasePayload)) return skuBasePayload;
  const variantId = skuBasePayload?.success && skuBasePayload.data
    ? extractOzonSellerVariantId(skuBasePayload.data, sku)
    : '';

  if (variantId) {
    const variantV2Payload = await executeOzonSellerMetricsRequest(sku, 'variant_v2', { variantId }, {
      priority: options.priority,
    });
    if (variantV2Payload?.success && variantV2Payload.data) {
      return {
        success: true,
        data: {
          variant_v2: variantV2Payload.data,
          search_sku_base: skuBasePayload.data,
        },
      };
    }
    logOzonSellerMetricsRequestFailure(variantV2Payload, {
      path: '/api/site/seller-prototype/create-bundle-by-variant-id',
      sku,
    });
    if (isBlockingOzonSellerMetricsFailure(variantV2Payload)) {
      return { success: true, data: { search_sku_base: skuBasePayload.data } };
    }
  }

  const variantPayload = await executeOzonSellerMetricsRequest(sku, 'variant', {}, {
    priority: options.priority,
  });
  if (variantPayload?.success && variantPayload.data) {
    const completeness = readOzonSellerVariantCompleteness(variantPayload.data, sku);
    return {
      success: true,
      data: {
        ...(completeness.hasVolume && completeness.hasWeight ? {} : {
          ...(skuBasePayload?.success && skuBasePayload.data ? { search_sku_base: skuBasePayload.data } : {}),
        }),
        variant: variantPayload.data,
      },
    };
  }

  logOzonSellerMetricsRequestFailure(variantPayload, {
    path: '/api/v1/search-variant-model',
    sku,
  });

  return skuBasePayload?.success && skuBasePayload.data
    ? {
      success: true,
      data: {
        search_sku_base: skuBasePayload.data,
      },
    }
    : variantPayload;
}

async function broadcastOzonDisplayMetricsPatch(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return;
  }

  const tabs = await chrome.tabs.query({
    url: ['*://ozon.ru/*', '*://*.ozon.ru/*', '*://www.ozon.ru/*'],
  }).catch(() => []);

  await Promise.all(
    (Array.isArray(tabs) ? tabs : [])
      .filter((tab) => tab?.id)
      .map((tab) => new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, {
          type: 'OZON_DISPLAY_METRICS_PATCH',
          items,
        }, () => {
          resolve();
        });
      })),
  );
}

async function broadcastOzonSellerMetricsStatus(skus, status) {
  const normalizedSkus = normalizeOzonDisplaySkuList(skus, 60);
  if (normalizedSkus.length === 0) {
    return;
  }
  const code = normalizeOzonSellerMetricsCode(status?.code || status?.error);
  const tabs = await chrome.tabs.query({
    url: ['*://ozon.ru/*', '*://*.ozon.ru/*', '*://www.ozon.ru/*'],
  }).catch(() => []);

  await Promise.all(
    (Array.isArray(tabs) ? tabs : [])
      .filter((tab) => tab?.id)
      .map((tab) => new Promise((resolve) => {
        chrome.tabs.sendMessage(tab.id, {
          type: 'OZON_SELLER_METRICS_STATUS',
          skus: normalizedSkus,
          code,
          message: trimBackgroundString(status?.message || status?.error) || getOzonSellerMetricsStatusMessage(code),
        }, () => {
          resolve();
        });
      })),
  );
}

async function cacheAndBroadcastOzonDisplayMetricsItems(items) {
  const normalizedItems = Array.isArray(items)
    ? items
      .map((item) => cloneOzonDisplayMetricsItem(item, trimBackgroundString(item?.sku)))
      .filter((item) => trimBackgroundString(item?.sku))
    : [];

  if (normalizedItems.length === 0) {
    return;
  }

  writeOzonDisplayMetricsMemoryCacheItems(normalizedItems);
  await writeOzonDisplayMetricsLocalCacheItems(normalizedItems);
  await broadcastOzonDisplayMetricsPatch(normalizedItems);
}

function isBlockingOzonSellerMetricsFailure(result) {
  const code = normalizeOzonSellerMetricsCode(result?.code || result?.error);
  return code === 'seller_tab_unavailable' ||
    code === 'seller_login_required' ||
    code === 'seller_challenge_required' ||
    code === 'seller_permission_denied' ||
    code === 'seller_rate_limited';
}

async function refreshSingleOzonSellerMetricsViaTab(sku, item, options = {}) {
  const normalizedSku = trimBackgroundString(sku);
  if (!normalizedSku) {
    return {
      success: false,
      sku: normalizedSku,
      code: 'seller_request_failed',
      error: 'SKU 为空',
    };
  }

  const mode = options.variantOnly === true ? 'variant' : 'full';
  const inflightKey = `${mode}:${normalizedSku}`;
  if (ozonSellerMetricsRefreshInflight.has(inflightKey)) {
    return ozonSellerMetricsRefreshInflight.get(inflightKey);
  }

  const priority = Number.isFinite(Number(options.priority)) ? Number(options.priority) : 20;
  const refreshPromise = (async () => {
    let salesPayload = null;
    let variantPayload = null;
    let lastFailure = null;

    if (!options.variantOnly && item?.needsSellerSalesSync === true) {
      const salesResult = await fetchOzonSellerSalesPayload(normalizedSku, { priority });
      if (salesResult?.success && salesResult.data) {
        salesPayload = salesResult.data;
      } else {
        lastFailure = salesResult;
        if (isBlockingOzonSellerMetricsFailure(salesResult)) {
          return {
            success: false,
            sku: normalizedSku,
            code: normalizeOzonSellerMetricsCode(salesResult?.code || salesResult?.error),
            error: salesResult?.error || getOzonSellerMetricsStatusMessage(salesResult?.code),
          };
        }
      }
    }

    if (item?.needsSellerVariantSync === true) {
      const variantResult = await fetchOzonSellerVariantPayload(normalizedSku, { priority });
      if (variantResult?.success && variantResult.data) {
        variantPayload = variantResult.data;
      } else {
        lastFailure = variantResult;
        if (isBlockingOzonSellerMetricsFailure(variantResult)) {
          return {
            success: false,
            sku: normalizedSku,
            code: normalizeOzonSellerMetricsCode(variantResult?.code || variantResult?.error),
            error: variantResult?.error || getOzonSellerMetricsStatusMessage(variantResult?.code),
          };
        }
      }
    }

    if (salesPayload || variantPayload) {
      return {
        success: true,
        sku: normalizedSku,
        salesPayload,
        variantPayload,
      };
    }

    return {
      success: false,
      sku: normalizedSku,
      code: normalizeOzonSellerMetricsCode(lastFailure?.code || lastFailure?.error),
      error: lastFailure?.error || 'seller_no_metric_fields',
    };
  })().finally(() => {
    ozonSellerMetricsRefreshInflight.delete(inflightKey);
  });

  ozonSellerMetricsRefreshInflight.set(inflightKey, refreshPromise);
  return refreshPromise;
}

async function refreshOzonSellerMetricsViaTab(baseUrl, token, itemsBySku, skus, options = {}) {
  const normalizedSkus = normalizeOzonDisplaySkuList(skus, 60);
  const targetSkus = normalizedSkus.filter((sku) => {
    const item = itemsBySku.get(sku);
    return options.variantOnly === true
      ? item?.needsSellerVariantSync === true
      : shouldRefreshSellerInfo(item);
  });
  if (targetSkus.length === 0) {
    return {
      refreshedItems: [],
      results: [],
    };
  }

  const priority = Number.isFinite(Number(options.priority))
    ? Number(options.priority)
    : getOzonSellerMetricsPriority(options.context);
  const results = await Promise.all(
    targetSkus.map((sku) => refreshSingleOzonSellerMetricsViaTab(
      sku,
      itemsBySku.get(sku),
      {
        ...options,
        priority,
      },
    )),
  );
  const successfulPayloads = results
    .filter((result) => result?.success && (result.salesPayload || result.variantPayload))
    .map((result) => ({
      sku: result.sku,
      salesPayload: result.salesPayload,
      variantPayload: result.variantPayload,
    }));
  const refreshedItems = await syncOzonSellerMetricsBatchToServer(baseUrl, token, successfulPayloads);
  if (refreshedItems.length > 0) {
    await cacheAndBroadcastOzonDisplayMetricsItems(refreshedItems);
  }

  const failedResults = results.filter((result) => result?.success === false);
  if (failedResults.length > 0) {
    const failureGroups = new Map();
    failedResults.forEach((result) => {
      const code = normalizeOzonSellerMetricsCode(result?.code || result?.error);
      const entry = failureGroups.get(code) || {
        code,
        skus: [],
        message: getOzonSellerMetricsStatusMessage(code),
      };
      entry.skus.push(result.sku);
      if (trimBackgroundString(result?.error)) {
        entry.message = getOzonSellerMetricsStatusMessage(code);
      }
      failureGroups.set(code, entry);
    });
    await Promise.all(
      Array.from(failureGroups.values()).map((entry) =>
        broadcastOzonSellerMetricsStatus(entry.skus, {
          code: entry.code,
          message: entry.message,
        }),
      ),
    );
  }

  return {
    refreshedItems,
    results,
  };
}

async function handleGetOzonDisplayMetricsFast(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const skus = normalizeOzonDisplaySkuList(request?.skus, OZON_DISPLAY_METRICS_FAST_LIMIT);

  if (skus.length === 0) {
    return {
      success: true,
      data: {
        items: [],
        loggedIn: false,
      },
    };
  }

  try {
    const cachedItems = await getCachedOzonDisplayMetricsItems(skus);
    const cachedBySku = new Map(cachedItems.map((item) => [item.sku, item]));
    const missingSkus = skus.filter((sku) => !cachedBySku.has(sku));
    const token = await checkLogin(baseUrl);

    let serverItems = [];
    if (token && missingSkus.length > 0) {
      serverItems = await fetchOzonDisplayMetricsFromServer(baseUrl, token, missingSkus, request?.context);
      await cacheAndBroadcastOzonDisplayMetricsItems(serverItems.filter((item) => item.status !== 'missing'));
    }

    const serverBySku = new Map(serverItems.map((item) => [item.sku, item]));
    return {
      success: true,
      data: {
        items: skus.map((sku) => {
          if (serverBySku.has(sku)) {
            return serverBySku.get(sku);
          }
          if (cachedBySku.has(sku)) {
            return cachedBySku.get(sku);
          }
          return normalizeOzonDisplayMetricsItem({
            sku,
            status: 'missing',
            warnings: token ? [] : ['登录插件后刷新实时指标'],
          }, sku);
        }),
        loggedIn: Boolean(token),
      },
    };
  } catch (error) {
    console.error('[Ozon Display Metrics Fast] failed:', error);
    return {
      success: false,
      code: trimBackgroundString(error?.code) || 'runtime_error',
      error: error?.message || '读取 Ozon 指标失败',
    };
  }
}

async function refreshSellerInfoPatches(baseUrl, token, itemsBySku, skus, context = 'list') {
  const skusToRefresh = skus.filter((sku) => shouldRefreshSellerInfo(itemsBySku.get(sku)));
  if (skusToRefresh.length === 0) {
    return [];
  }

  try {
    const cookieResult = await fetchOzonSellerCookieMetricsFromServer(baseUrl, token, skusToRefresh);
    const refreshedItems = cookieResult.items.filter((item) => item?.status !== 'missing');
    if (refreshedItems.length > 0) {
      await cacheAndBroadcastOzonDisplayMetricsItems(refreshedItems);
    }
    console.info('[Ozon Display Metrics] refresh batch', {
      source: cookieResult.refreshSource,
      skuCount: skusToRefresh.length,
      refreshedCount: cookieResult.refreshedCount,
      deferredCount: cookieResult.deferredCount,
    });
    return refreshedItems;
  } catch (cookieError) {
    console.info('[Ozon Display Metrics] cookie refresh fallback', {
      code: trimBackgroundString(cookieError?.code) || 'cookie_refresh_failed',
      skuCount: skusToRefresh.length,
    });
  }

  try {
    const result = await refreshOzonSellerMetricsViaTab(baseUrl, token, itemsBySku, skusToRefresh, {
      context,
    });
    return result.refreshedItems;
  } catch (error) {
    console.warn('[Ozon Display Metrics] seller tab refresh skipped:', {
      code: trimBackgroundString(error?.code),
      message: error?.message || String(error || ''),
      sku_count: skusToRefresh.length,
    });
    return [];
  }
}

async function refreshOzonSellerVariantMetricsForCollection(baseUrl, token, skus) {
  const normalizedSkus = normalizeOzonDisplaySkuList(skus, 60);
  if (normalizedSkus.length === 0) {
    return {
      attempted: false,
      reason: 'empty_skus',
      statuses: {},
      refreshedItems: [],
    };
  }

  try {
    const initialItems = await fetchOzonSkuMetricSizeWeightFromServer(baseUrl, token, normalizedSkus);
    const itemsBySku = new Map(initialItems.map((item) => [item.sku, {
      sku: item.sku,
      needsSellerSalesSync: false,
      needsSellerVariantSync: item?.needsSellerVariantSync === true || !hasCompleteOzonSizeWeight(item),
    }]));
    let result;
    try {
      const cookieResult = await fetchOzonSellerCookieMetricsFromServer(baseUrl, token, normalizedSkus, {
        variantOnly: true,
      });
      result = {
        refreshedItems: cookieResult.items.filter((item) => item?.status !== 'missing'),
        results: [],
      };
      if (result.refreshedItems.length > 0) {
        await cacheAndBroadcastOzonDisplayMetricsItems(result.refreshedItems);
      }
    } catch (_) {
      result = await refreshOzonSellerMetricsViaTab(baseUrl, token, itemsBySku, normalizedSkus, {
        context: 'collection',
        variantOnly: true,
      });
    }
    const refreshedItems = result.refreshedItems;
    const refreshedBySku = new Set(refreshedItems.map((item) => item.sku));
    const statuses = Object.fromEntries(normalizedSkus.map((sku) => [sku, {
      status: refreshedBySku.has(sku) ? 'synced' : 'skipped',
      reason: refreshedBySku.has(sku) ? '' : 'seller_tab_no_metric_fields',
    }]));

    return {
      attempted: true,
      reason: '',
      statuses,
      refreshedItems,
    };
  } catch (error) {
    const reason = trimBackgroundString(error?.code) || error?.message || 'seller_tab_metrics_failed';
    return {
      attempted: false,
      reason,
      statuses: Object.fromEntries(normalizedSkus.map((sku) => [sku, {
        status: 'skipped',
        reason,
      }])),
      refreshedItems: [],
    };
  }
}

function readOzonSkuFrontendSizeWeight(sku) {
  return {
    length_mm: parsePositiveIntegerLike(sku?.length_mm),
    width_mm: parsePositiveIntegerLike(sku?.width_mm),
    height_mm: parsePositiveIntegerLike(sku?.height_mm),
    weight_g: parsePositiveIntegerLike(sku?.weight_g),
  };
}

function compactOzonSizeWeightValue(value) {
  const next = {};
  ['length_mm', 'width_mm', 'height_mm', 'weight_g'].forEach((field) => {
    const parsed = parsePositiveIntegerLike(value?.[field]);
    if (parsed) {
      next[field] = parsed;
    }
  });
  return next;
}

function applyOzonSizeWeightMetricsToPayload(payload, metricItems, sellerSyncResult) {
  if (!payload || payload.source_platform !== 'ozon' || !Array.isArray(payload.skus)) {
    return payload;
  }

  const metricBySku = new Map(
    (Array.isArray(metricItems) ? metricItems : [])
      .filter((item) => trimBackgroundString(item?.sku))
      .map((item) => [trimBackgroundString(item.sku), item]),
  );
  const skuDiagnostics = [];

  payload.skus = payload.skus.map((sku) => {
    const sourceSkuId = trimBackgroundString(sku?.source_sku_id);
    const metricItem = metricBySku.get(sourceSkuId) || null;
    const metricValue = compactOzonSizeWeightValue(metricItem?.normalized);
    const frontendValue = readOzonSkuFrontendSizeWeight(sku);
    const finalValue = {
      ...compactOzonSizeWeightValue(frontendValue),
      ...metricValue,
    };
    const nextSku = {
      ...sku,
      ...finalValue,
    };
    const metricComplete = hasCompleteOzonSizeWeight(metricItem);
    const sellerStatus = sellerSyncResult?.statuses?.[sourceSkuId] || null;
    const finalSource = Object.keys(metricValue).length > 0
      ? (metricComplete ? 'ozon_seller_metrics_cache' : 'ozon_seller_metrics_cache_partial')
      : (Object.keys(compactOzonSizeWeightValue(frontendValue)).length > 0 ? 'ozon_frontend_raw_params_fallback' : 'missing');

    skuDiagnostics.push({
      sku: sourceSkuId,
      source: finalSource,
      cache_hit: metricItem?.cacheHit === true,
      cache_complete: metricComplete,
      needs_seller_variant_sync: metricItem?.needsSellerVariantSync === true,
      seller_sync_status: sellerStatus?.status || (sellerSyncResult?.attempted ? 'not_requested' : 'skipped'),
      seller_sync_reason: sellerStatus?.reason || sellerSyncResult?.reason || '',
      raw_values: {
        seller: metricItem?.raw || {},
        frontend: compactOzonSizeWeightValue(frontendValue),
      },
      normalized: finalValue,
      freshness: metricItem?.freshness || {},
      warnings: Array.isArray(metricItem?.warnings) ? metricItem.warnings : [],
    });

    return nextSku;
  });

  const currentRawPayload = payload.raw_payload && typeof payload.raw_payload === 'object'
    ? payload.raw_payload
    : {};
  const previousSizeWeight = currentRawPayload.ozon_size_weight && typeof currentRawPayload.ozon_size_weight === 'object'
    ? currentRawPayload.ozon_size_weight
    : {};
  payload.raw_payload = {
    ...currentRawPayload,
    ozon_size_weight: {
      frontend_fallback: previousSizeWeight,
      applied_at: new Date().toISOString(),
      seller_sync: {
        attempted: sellerSyncResult?.attempted === true,
        reason: sellerSyncResult?.reason || '',
        refreshed_count: Array.isArray(sellerSyncResult?.refreshedItems) ? sellerSyncResult.refreshedItems.length : 0,
      },
      items: skuDiagnostics,
    },
  };

  return payload;
}

const COLLECTED_VIDEO_MAX_BYTES = 20 * 1024 * 1024;
const COLLECTED_VIDEO_PROBE_TIMEOUT_MS = 8000;
const COLLECTED_VIDEO_PROBE_CONCURRENCY = 3;

/**
 * 直接请求视频资源，使用独立超时，保留探测所需的重定向和请求头。
 * @param {string} url 视频资源地址。
 * @param {RequestInit} init 探测请求参数。
 * @param {number} timeoutMs 等待响应的上限（毫秒）。
 * @returns {Promise<Response>} 浏览器返回的响应。
 */
async function fetchWithTimeoutBg(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// 优先用 HEAD 读 content-length；不行再用 Range GET 读 content-range 总长。拿到大小立即取消 body。
async function readCollectedVideoSizeFromHeaders(url, timeoutMs) {
  try {
    const head = await fetchWithTimeoutBg(url, { method: 'HEAD', redirect: 'follow' }, timeoutMs);
    if (head.ok) {
      const len = parsePositiveIntegerLike(head.headers?.get?.('content-length'));
      if (len) return len;
    }
  } catch (_) {}

  try {
    const ranged = await fetchWithTimeoutBg(
      url,
      { method: 'GET', redirect: 'follow', headers: { Range: 'bytes=0-0' } },
      timeoutMs,
    );
    const contentRange = ranged.headers?.get?.('content-range') || '';
    const total = contentRange.includes('/') ? parsePositiveIntegerLike(contentRange.split('/').pop()) : null;
    const contentLength = ranged.status === 200 ? parsePositiveIntegerLike(ranged.headers?.get?.('content-length')) : null;
    try { await ranged.body?.cancel?.(); } catch (_) {}
    if (total) return total;
    if (contentLength) return contentLength;
  } catch (_) {}

  return null;
}

function cancelledCollectionStatusResult() {
  return { success: false, code: 'collection_status_cancelled', error: '采集状态查询已刷新' };
}

function clearCollectionStatusCache() {
  collectionStatusGeneration += 1;
  collectionStatusCache.clear();
  collectionStatusInflight.clear();
  collectionStatusQueue.forEach((task) => task.resolve(cancelledCollectionStatusResult()));
  collectionStatusQueue.splice(0, collectionStatusQueue.length);
}

function buildCollectionStatusCacheKey({ baseUrl, userId, sourcePlatform, sourceUrl, externalProductId, marketplacePlatforms }) {
  return [
    String(baseUrl || '').trim(),
    String(userId || '').trim(),
    String(sourcePlatform || '').trim().toLowerCase(),
    normalizeMarketplacePlatforms(marketplacePlatforms).join(','),
    String(externalProductId || '').trim(),
    String(sourceUrl || '').trim(),
  ].join('|');
}

function pruneCollectionStatusCache() {
  while (collectionStatusCache.size > COLLECTION_STATUS_MAX_CACHE_ENTRIES) {
    const oldestKey = collectionStatusCache.keys().next().value;
    if (!oldestKey) break;
    collectionStatusCache.delete(oldestKey);
  }
}

function readCollectionStatusCache(key) {
  const entry = collectionStatusCache.get(key);
  if (!entry) return null;
  collectionStatusCache.delete(key);
  collectionStatusCache.set(key, entry);
  if (entry.expiresAt <= performance.now()) {
    collectionStatusCache.delete(key);
    return null;
  }
  return entry.value;
}

function writeCollectionStatusCache(key, value, isError = false) {
  const statusValues = value?.data?.statuses && typeof value.data.statuses === 'object'
    ? Object.values(value.data.statuses)
    : [value?.data];
  const hasCollectedStatus = statusValues.some((item) => item?.collected === true);
  const hasDeniedStatus = statusValues.some((item) => item?.access === "denied");
  collectionStatusCache.delete(key);
  collectionStatusCache.set(key, {
    expiresAt: performance.now() + (isError || hasDeniedStatus
      ? COLLECTION_STATUS_ERROR_COOLDOWN_MS
      : (hasCollectedStatus
        ? COLLECTION_STATUS_CACHE_TTL_COLLECTED_MS
        : COLLECTION_STATUS_CACHE_TTL_UNCOLLECTED_MS)),
    value,
  });
  pruneCollectionStatusCache();
}

function isRetryableCollectionStatusError(error) {
  const status = Number(error?.status || 0);
  return status === 429 || status === 503 || status === 504 || !status;
}

function scheduleCollectionStatusDrain(delayMs = 0) {
  if (collectionStatusDrainTimer !== null) return;
  collectionStatusDrainTimer = setTimeout(() => {
    collectionStatusDrainTimer = null;
    drainCollectionStatusQueue();
  }, Math.max(0, delayMs));
}

function drainCollectionStatusQueue() {
  if (collectionStatusActiveCount >= COLLECTION_STATUS_MAX_CONCURRENCY || collectionStatusQueue.length === 0) {
    return;
  }
  const waitMs = Math.max(0, COLLECTION_STATUS_MIN_INTERVAL_MS - (performance.now() - collectionStatusLastDispatchAt));
  if (waitMs > 0) {
    scheduleCollectionStatusDrain(waitMs);
    return;
  }

  const task = collectionStatusQueue.shift();
  if (!task) return;
  collectionStatusActiveCount += 1;
  collectionStatusLastDispatchAt = performance.now();
  void (async () => {
    try {
      const value = await postPluginJson(task.url, task.token, task.body, '查询采集状态失败', task.baseUrl);
      if (task.generation === collectionStatusGeneration) {
        writeCollectionStatusCache(task.cacheKey, value);
      }
      task.resolve(task.generation === collectionStatusGeneration
        ? { success: true, data: value?.data || null } : cancelledCollectionStatusResult());
    } catch (error) {
      const failure = {
        success: false,
        code: trimBackgroundString(error?.code) || 'collection_status_unavailable',
        error: error?.message || '查询采集状态失败',
      };
      if (task.generation === collectionStatusGeneration) {
        writeCollectionStatusCache(task.cacheKey, failure, true);
      }
      task.resolve(task.generation === collectionStatusGeneration ? failure : cancelledCollectionStatusResult());
    } finally {
      collectionStatusActiveCount -= 1;
      drainCollectionStatusQueue();
    }
  })();
  drainCollectionStatusQueue();
}

function enqueueCollectionStatusRequest(task) {
  const cached = readCollectionStatusCache(task.cacheKey);
  if (cached) return Promise.resolve(cached);
  const inflight = collectionStatusInflight.get(task.cacheKey);
  if (inflight) return inflight;

  const promise = new Promise((resolve) => {
    collectionStatusQueue.push({ ...task, resolve, generation: collectionStatusGeneration });
    scheduleCollectionStatusDrain();
  }).finally(() => {
    if (collectionStatusInflight.get(task.cacheKey) === promise) collectionStatusInflight.delete(task.cacheKey);
  });
  collectionStatusInflight.set(task.cacheKey, promise);
  scheduleCollectionStatusDrain();
  return promise;
}

// 头里拿不到大小时：流式 GET，累计超过上限立即中断（最多只下到上限字节）。
async function streamCollectedVideoWithinLimit(url, maxBytes, timeoutMs) {
  let response;
  try {
    response = await fetchWithTimeoutBg(url, { method: 'GET', redirect: 'follow' }, timeoutMs);
  } catch (_) {
    return null;
  }
  if (!response.ok || !response.body || typeof response.body.getReader !== 'function') {
    try { await response?.body?.cancel?.(); } catch (_) {}
    return null;
  }

  const reader = response.body.getReader();
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength || value.length || 0;
        if (total > maxBytes) {
          return { withinLimit: false, sizeBytes: null };
        }
      }
    }
  } catch (_) {
    return null;
  } finally {
    try { await reader.cancel(); } catch (_) {}
  }
  return { withinLimit: true, sizeBytes: total };
}

// 返回 { withinLimit: true|false|null, sizeBytes }。null 表示判定失败（兜底保留）。
async function probeCollectedVideoWithinLimit(url, maxBytes, timeoutMs) {
  const headerSize = await readCollectedVideoSizeFromHeaders(url, timeoutMs);
  if (headerSize != null) {
    return { withinLimit: headerSize <= maxBytes, sizeBytes: headerSize };
  }
  const streamed = await streamCollectedVideoWithinLimit(url, maxBytes, timeoutMs);
  if (streamed) {
    return streamed;
  }
  return { withinLimit: null, sizeBytes: null };
}

// 采集阶段在后台（有 host_permissions 跨域特权）探测视频大小，超过上限的直接剔除、不抓进来。
// 判定失败（域名未覆盖 / CDN 不支持 / 出错）一律保留，交给上传 worker 的流式探测兜底。
async function filterCollectedVideosBySize(videos, options = {}) {
  const maxBytes = options.maxBytes || COLLECTED_VIDEO_MAX_BYTES;
  const timeoutMs = options.timeoutMs || COLLECTED_VIDEO_PROBE_TIMEOUT_MS;
  const concurrency = options.concurrency || COLLECTED_VIDEO_PROBE_CONCURRENCY;
  if (!Array.isArray(videos) || videos.length === 0) {
    return { kept: Array.isArray(videos) ? videos : [], dropped: [] };
  }

  const verdicts = new Array(videos.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, videos.length));
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= videos.length) {
        return;
      }
      const url = trimBackgroundString(videos[index]?.video_url || videos[index]?.videoUrl);
      if (!url) {
        verdicts[index] = { withinLimit: null, sizeBytes: null };
        continue;
      }
      try {
        verdicts[index] = await probeCollectedVideoWithinLimit(url, maxBytes, timeoutMs);
      } catch (_) {
        verdicts[index] = { withinLimit: null, sizeBytes: null };
      }
    }
  }));

  const kept = [];
  const dropped = [];
  videos.forEach((video, index) => {
    const verdict = verdicts[index] || { withinLimit: null, sizeBytes: null };
    if (verdict.withinLimit === false) {
      dropped.push({ video, sizeBytes: verdict.sizeBytes });
    } else {
      kept.push(video);
    }
  });
  return { kept, dropped };
}

async function enrichOzonSizeWeightForCollection(payload, baseUrl, token) {
  if (!payload || payload.source_platform !== 'ozon' || !Array.isArray(payload.skus) || payload.skus.length === 0) {
    return payload;
  }

  const skus = normalizeOzonDisplaySkuList(
    payload.skus.map((sku) => sku?.source_sku_id),
    60,
  );
  if (skus.length === 0) {
    return payload;
  }

  try {
    const initialItems = await fetchOzonSkuMetricSizeWeightFromServer(baseUrl, token, skus);
    const refreshSkus = initialItems
      .filter((item) => item?.needsSellerVariantSync === true || !hasCompleteOzonSizeWeight(item))
      .map((item) => item.sku);
    const sellerSyncResult = refreshSkus.length > 0
      ? await refreshOzonSellerVariantMetricsForCollection(baseUrl, token, refreshSkus)
      : {
        attempted: false,
        reason: 'cache_complete',
        statuses: {},
        refreshedItems: [],
      };
    const finalItems = sellerSyncResult.attempted
      ? await fetchOzonSkuMetricSizeWeightFromServer(baseUrl, token, skus)
      : initialItems;
    return applyOzonSizeWeightMetricsToPayload(payload, finalItems, sellerSyncResult);
  } catch (error) {
    const currentRawPayload = payload.raw_payload && typeof payload.raw_payload === 'object'
      ? payload.raw_payload
      : {};
    const previousSizeWeight = currentRawPayload.ozon_size_weight && typeof currentRawPayload.ozon_size_weight === 'object'
      ? currentRawPayload.ozon_size_weight
      : {};
    payload.raw_payload = {
      ...currentRawPayload,
      ozon_size_weight: {
        frontend_fallback: previousSizeWeight,
        applied_at: new Date().toISOString(),
        seller_sync: {
          attempted: false,
          reason: error?.message || 'sku_metrics_enrichment_failed',
          refreshed_count: 0,
        },
        items: payload.skus.map((sku) => {
          const sourceSkuId = trimBackgroundString(sku?.source_sku_id);
          const frontend = compactOzonSizeWeightValue(readOzonSkuFrontendSizeWeight(sku));
          return {
            sku: sourceSkuId,
            source: Object.keys(frontend).length > 0 ? 'ozon_frontend_raw_params_fallback' : 'missing',
            cache_hit: false,
            cache_complete: false,
            needs_seller_variant_sync: true,
            seller_sync_status: 'failed',
            seller_sync_reason: error?.message || 'sku_metrics_enrichment_failed',
            raw_values: {
              seller: {},
              frontend,
            },
            normalized: frontend,
            freshness: {},
            warnings: [],
          };
        }),
      },
    };
    return payload;
  }
}

async function runOzonDisplayMetricsRefreshTask(baseUrl, skus, context) {
  try {
    const token = await checkLogin(baseUrl);
    if (!token) {
      return;
    }

    const fastItems = await fetchOzonDisplayMetricsFromServer(baseUrl, token, skus, context);
    const itemsBySku = new Map(fastItems.map((item) => [item.sku, item]));

    if (fastItems.length > 0) {
      await cacheAndBroadcastOzonDisplayMetricsItems(fastItems.filter((item) => item.status !== 'missing'));
    }

    await refreshSellerInfoPatches(baseUrl, token, itemsBySku, skus, context);
  } catch (error) {
    console.error('[Ozon Display Metrics Refresh] failed:', error);
  } finally {
    skus.forEach((sku) => {
      ozonDisplayMetricsRefreshInflight.delete(sku);
    });
  }
}

async function handleRefreshOzonDisplayMetrics(request, sender) {
  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const skus = normalizeOzonDisplaySkuList(request?.skus, OZON_DISPLAY_METRICS_FAST_LIMIT);
  const sessionClaimedSkus = await claimOzonDisplayMetricsRefreshSkus(skus);
  const refreshableSkus = sessionClaimedSkus.filter((sku) => !ozonDisplayMetricsRefreshInflight.has(sku));

  refreshableSkus.forEach((sku) => {
    ozonDisplayMetricsRefreshInflight.add(sku);
  });

  if (refreshableSkus.length > 0) {
    void runOzonDisplayMetricsRefreshTask(
      baseUrl,
      refreshableSkus,
      trimBackgroundString(request?.context) || 'list',
    );
  }

  return {
    success: true,
    queued: refreshableSkus.length > 0,
    queuedSkus: refreshableSkus,
  };
}

async function postAdminJson(url, token, body, defaultMessage, baseUrl, hasRetried = false) {
    const response = await fetch(url, {
      method: 'POST',
      headers: await buildExtensionRequestHeaders({
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      }),
      body: JSON.stringify(body),
    });
    await syncRuntimeHeadersFromResponse(response);

    if (!response.ok) {
      if (!hasRetried && (response.status === 401 || response.status === 403)) {
        const recovered = await recoverPluginSessionAfterAuthFailure(baseUrl, { openAuthTab: true });
        if (recovered.ok && recovered.accessToken) {
          return await postAdminJson(url, recovered.accessToken, body, defaultMessage, baseUrl, true);
        }
        if (recovered.requiresReauth) {
          throw new Error(recovered.error || '插件登录已过期，已为你打开同步页');
        }
        throw new Error(recovered.error || '认证服务暂时不可用，请稍后重试');
      }

      let detail = '';
      try {
        const failedBody = await response.json();
        detail = failedBody?.error || failedBody?.message || '';
      } catch (_) {}
      throw new Error((detail || `${defaultMessage}(${response.status})`).trim());
    }

    const payload = await response.json().catch(() => null);
    if (payload && payload.success === false) {
      throw new Error(payload.error || defaultMessage);
    }
    return payload;
}

async function postHotQueryRunProgress(token, runId, patch, baseUrl) {
  return postAdminJson(
    await buildHotQueryRunProgressUrl(runId, baseUrl),
    token,
    patch,
    '上报热词任务进度失败',
    baseUrl,
  );
}

async function postHotQueryRunPayload(token, runId, payload, baseUrl) {
  return postAdminJson(
    await buildHotQueryRunPayloadUrl(runId, baseUrl),
    token,
    payload,
    '上传热词任务数据失败',
    baseUrl,
  );
}

function buildHotQueryDiagnosticMetadata(snapshot, overrides = {}) {
  if (!snapshot || typeof snapshot !== 'object') {
    return { ...overrides };
  }

  const passthroughMetadata = {};
  [
    'source',
    'endpoint',
    'status',
    'source_offset',
    'companyId',
    'requested_query_count',
    'target_query_count',
    'total_rows',
    'page_size',
    'fetch_concurrency',
    'source_company_id',
    'successful_pages_count',
    'skipped_pages_count',
    'skipped_offsets',
    'skipped_pages',
    'retryable_status_counts',
    'retry_attempts',
    'throttle_cooldown_count',
    'recovery_attempt_count',
    'recovered_pages_count',
    'pages_total',
    'collected_rows',
  ].forEach((key) => {
    if (snapshot[key] === undefined) {
      return;
    }
    if (Array.isArray(snapshot[key])) {
      passthroughMetadata[key] = snapshot[key].slice(0, HOT_QUERY_SKIPPED_PAGE_HISTORY_LIMIT);
      return;
    }
    if (snapshot[key] && typeof snapshot[key] === 'object') {
      passthroughMetadata[key] = { ...snapshot[key] };
      return;
    }
    passthroughMetadata[key] = snapshot[key];
  });

  const candidateTables = Array.isArray(snapshot.candidateTables)
    ? snapshot.candidateTables.slice(0, 5).map((item) => ({
        widget: item?.widget || '',
        score: Number.isFinite(Number(item?.score)) ? Number(item.score) : 0,
        rowCount: Number.isFinite(Number(item?.rowCount)) ? Number(item.rowCount) : 0,
        headers: Array.isArray(item?.headers) ? item.headers.slice(0, 12) : [],
      }))
    : [];

  return {
    ...overrides,
    ...passthroughMetadata,
    diagnostic_reason: typeof snapshot.reason === 'string' ? snapshot.reason : '',
    diagnostic_url: typeof snapshot.url === 'string' ? snapshot.url : '',
    diagnostic_title: typeof snapshot.title === 'string' ? snapshot.title : '',
    diagnostic_ready_state: typeof snapshot.readyState === 'string' ? snapshot.readyState : '',
    diagnostic_widget: typeof snapshot.selectedWidget === 'string' ? snapshot.selectedWidget : '',
    diagnostic_headers: Array.isArray(snapshot.headers) ? snapshot.headers.slice(0, 20) : [],
    diagnostic_candidate_tables: candidateTables,
    diagnostic_range_text: typeof snapshot.rangeText === 'string' ? snapshot.rangeText : '',
    diagnostic_page_text_excerpt: typeof snapshot.pageTextExcerpt === 'string' ? snapshot.pageTextExcerpt : '',
    diagnostic_has_target_widget: snapshot.hasTargetWidget === true,
    diagnostic_current_page: Number.isFinite(Number(snapshot.currentPage)) ? Number(snapshot.currentPage) : 0,
    diagnostic_total_pages: Number.isFinite(Number(snapshot.totalPages)) ? Number(snapshot.totalPages) : 0,
    diagnostic_total_rows: Number.isFinite(Number(snapshot.totalRows)) ? Number(snapshot.totalRows) : 0,
    diagnostic_page_size: Number.isFinite(Number(snapshot.pageSize)) ? Number(snapshot.pageSize) : 0,
    diagnostic_row_count: Number.isFinite(Number(snapshot.rowCount)) ? Number(snapshot.rowCount) : 0,
    diagnostic_table_row_count: Number.isFinite(Number(snapshot.tableRowCount)) ? Number(snapshot.tableRowCount) : 0,
    diagnostic_readable_row_count: Number.isFinite(Number(snapshot.readableRowCount))
      ? Number(snapshot.readableRowCount)
      : Number.isFinite(Number(snapshot.rowCount))
        ? Number(snapshot.rowCount)
        : 0,
    diagnostic_first_query_text: typeof snapshot.firstQueryText === 'string' ? snapshot.firstQueryText : '',
    diagnostic_first_cell_text_excerpt: truncateHotQueryText(snapshot.firstCellText || ''),
    diagnostic_visibility_mode: typeof snapshot.visibilityMode === 'string' ? snapshot.visibilityMode : '',
    diagnostic_wait_elapsed_ms: Number.isFinite(Number(snapshot.waitElapsedMs)) ? Number(snapshot.waitElapsedMs) : 0,
  };
}

function logHotQuerySnapshot(label, snapshot) {
  return { label, snapshot };
}

function createHotQueryStageError(stage, message, snapshot) {
  const error = new Error(message);
  error.stage = stage;
  error.snapshot = snapshot || null;
  return error;
}

function getHotQueryStageErrorDetails(error) {
  const message = error?.message || String(error) || '热词采集失败';
  const stage = typeof error?.stage === 'string' ? error.stage : 'collection_failed';
  const snapshot = error?.snapshot && typeof error.snapshot === 'object' ? error.snapshot : null;
  return {
    message,
    stage,
    metadata: buildHotQueryDiagnosticMetadata(snapshot, {
      diagnostic_failed_at: new Date().toISOString(),
    }),
  };
}

function toHotQueryMetricNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
}

function truncateHotQueryText(value, maxLength = 80) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

function isSkippableHotQuerySnapshot(snapshot) {
  const reason = typeof snapshot?.reason === 'string' ? snapshot.reason : '';
  return (
    reason === 'ozon_rows_empty' ||
    reason === 'ozon_rows_empty_background' ||
    reason === 'ozon_rows_empty_foreground' ||
    reason === 'ozon_page_unreadable_after_pagination'
  );
}

function buildSkippedHotQueryPageEntry(snapshot, reasonOverride) {
  return {
    page: toHotQueryMetricNumber(snapshot?.currentPage) || null,
    range_text: typeof snapshot?.rangeText === 'string' ? snapshot.rangeText : '',
    reason: typeof reasonOverride === 'string' && reasonOverride ? reasonOverride : (typeof snapshot?.reason === 'string' ? snapshot.reason : 'ozon_rows_empty'),
    message: typeof snapshot?.error === 'string' ? snapshot.error : '',
    dom_row_count: toHotQueryMetricNumber(snapshot?.tableRowCount),
    readable_row_count: toHotQueryMetricNumber(snapshot?.readableRowCount ?? snapshot?.rowCount),
    first_cell_text_excerpt: truncateHotQueryText(snapshot?.firstCellText || ''),
  };
}

function appendSkippedHotQueryPage(skippedPages, entry) {
  if (!entry || typeof entry !== 'object') {
    return skippedPages;
  }

  const nextPages = Array.isArray(skippedPages) ? skippedPages.slice() : [];
  const lastEntry = nextPages[nextPages.length - 1];
  if (
    lastEntry &&
    lastEntry.page === entry.page &&
    lastEntry.range_text === entry.range_text &&
    lastEntry.reason === entry.reason
  ) {
    return nextPages;
  }

  nextPages.push(entry);
  if (nextPages.length > HOT_QUERY_SKIPPED_PAGE_HISTORY_LIMIT) {
    nextPages.splice(0, nextPages.length - HOT_QUERY_SKIPPED_PAGE_HISTORY_LIMIT);
  }
  return nextPages;
}

async function runOzonHotQueryPageScript(tabId, request) {
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: async (rawRequest) => {
      const requestedAction =
        rawRequest && typeof rawRequest === 'object' && !Array.isArray(rawRequest)
          ? String(rawRequest.action || '')
          : String(rawRequest || '');
      const referenceSnapshot =
        rawRequest && typeof rawRequest === 'object' && rawRequest.reference && typeof rawRequest.reference === 'object'
          ? rawRequest.reference
          : null;
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
      const cleanText = (value) => String(value ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
      const normalizeKey = (value) => cleanText(value).toLowerCase().replace(/\s+/g, '');
      const bodyText = cleanText(document.body?.innerText || '');

      const QUERY_HEADER_CANDIDATES = ['поисковыйзапрос', 'поисковыезапросы', 'запрос', '搜索查询', 'searchquery'];
      const POPULARITY_HEADER_CANDIDATES = ['популярностьпоисковогозапроса', 'популярностьзапроса', '热门度', 'searchvolume', 'популярность'];
      const ADD_TO_CART_HEADER_CANDIDATES = ['加入购物车', 'добавлениявкорзину', 'добавленовкорзину', 'cart'];
      const CONVERSION_HEADER_CANDIDATES = ['订单转化率', 'конверсиявзаказ', 'conversion'];

      const parsePositiveIntegerToken = (value) => {
        const digits = cleanText(value).replace(/[^\d]/g, '');
        if (!digits) {
          return 0;
        }

        const parsed = Number(digits);
        return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
      };

      const readPaginationSummaryText = (container) => {
        if (!container || typeof container.cloneNode !== 'function') {
          return '';
        }

        const clone = container.cloneNode(true);
        if (!clone || typeof clone.querySelectorAll !== 'function') {
          return '';
        }

        Array.from(clone.querySelectorAll('ul, button, a, [role="button"]')).forEach((node) => node.remove());
        return cleanText(clone.textContent || '');
      };

      const readRange = (container) => {
        const rawText = cleanText(container?.textContent || '');
        const summaryText = readPaginationSummaryText(container);
        const text = summaryText || rawText;

        const parseRangeToken = (value) => {
          const digits = String(value ?? '').replace(/[^\d]/g, '');
          if (!digits) {
            return 0;
          }

          const parsed = Number(digits);
          return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
        };

        const patterns = [
          {
            totalFirst: false,
            regex: /(\d[\d\s,.\u00a0]*)\s*[-–—]\s*(\d[\d\s,.\u00a0]*)\s*(?:of|из)\s*(\d[\d\s,.\u00a0]*)/i,
          },
          {
            totalFirst: true,
            regex: /(\d[\d\s,.\u00a0]*)\s*(?:中的|中)\s*(\d[\d\s,.\u00a0]*)\s*[-–—]\s*(\d[\d\s,.\u00a0]*)/i,
          },
        ];

        let rangeStart = 0;
        let rangeEnd = 0;
        let totalRows = 0;

        for (const pattern of patterns) {
          const match = text.match(pattern.regex);
          if (!match) {
            continue;
          }

          if (pattern.totalFirst) {
            totalRows = parseRangeToken(match[1]);
            rangeStart = parseRangeToken(match[2]);
            rangeEnd = parseRangeToken(match[3]);
          } else {
            rangeStart = parseRangeToken(match[1]);
            rangeEnd = parseRangeToken(match[2]);
            totalRows = parseRangeToken(match[3]);
          }

          break;
        }

        const hasValidRange = rangeStart > 0 && rangeEnd >= rangeStart;
        const pageSize = hasValidRange ? rangeEnd - rangeStart + 1 : 0;
        const hasValidTotalRows = totalRows >= rangeEnd && totalRows >= pageSize;

        return {
          rangeText: text,
          totalRows: hasValidTotalRows ? totalRows : 0,
          rangeStart: hasValidRange ? rangeStart : 0,
          rangeEnd: hasValidRange ? rangeEnd : 0,
          pageSize: pageSize > 0 ? pageSize : 0,
        };
      };

      const matchHeaderIndex = (headers, candidates) =>
        headers.findIndex((header) => candidates.some((candidate) => header.includes(candidate)));

      const summarizeCandidate = (candidate) => ({
        widget: candidate.widget,
        score: candidate.score,
        rowCount: candidate.rowCount,
        headers: candidate.headers,
      });

      const buildSnapshotPageKey = (snapshot) => {
        if (!snapshot || typeof snapshot !== 'object') {
          return '';
        }

        const currentPage = parsePositiveIntegerToken(snapshot.currentPage);
        const rangeText = cleanText(snapshot.rangeText || '');
        const firstQueryText = cleanText(snapshot.firstQueryText || '');
        const firstCellText = cleanText(snapshot.firstCellText || '');
        return [currentPage || 0, rangeText, firstQueryText, firstCellText].join(':');
      };

      const hasPageAdvanced = (snapshot, reference) => {
        const currentPage = parsePositiveIntegerToken(snapshot?.currentPage);
        const referencePage = parsePositiveIntegerToken(reference?.currentPage);
        if (currentPage > 0 && referencePage > 0 && currentPage > referencePage) {
          return true;
        }

        const currentRange = cleanText(snapshot?.rangeText || '');
        const referenceRange = cleanText(reference?.rangeText || '');
        if (currentRange && referenceRange && currentRange !== referenceRange) {
          return true;
        }

        const currentKey = buildSnapshotPageKey(snapshot);
        const referenceKey = buildSnapshotPageKey(reference);
        return Boolean(currentKey && referenceKey && currentKey !== referenceKey);
      };

      const collectTableCandidates = () => {
        const tables = Array.from(document.querySelectorAll('table'));
        return tables
          .map((table) => {
            const headers = Array.from(table.querySelectorAll('thead th')).map((cell) => cleanText(cell.innerText || cell.textContent));
            const normalizedHeaders = headers.map((item) => normalizeKey(item));
            const rowCount = table.querySelectorAll('tbody tr').length;
            const widget = table.closest('[data-widget]')?.getAttribute('data-widget') || '';

            const queryIndex = matchHeaderIndex(normalizedHeaders, QUERY_HEADER_CANDIDATES);
            const popularityIndex = matchHeaderIndex(normalizedHeaders, POPULARITY_HEADER_CANDIDATES);
            const addToCartIndex = matchHeaderIndex(normalizedHeaders, ADD_TO_CART_HEADER_CANDIDATES);
            const conversionIndex = matchHeaderIndex(normalizedHeaders, CONVERSION_HEADER_CANDIDATES);

            let score = 0;
            if (queryIndex >= 0) score += queryIndex === 0 ? 6 : 4;
            if (popularityIndex >= 0) score += 3;
            if (addToCartIndex >= 0) score += 2;
            if (conversionIndex >= 0) score += 2;
            if (rowCount > 0) score += 2;
            if (widget.includes('allQueries')) score += 4;

            return {
              table,
              widget,
              headers,
              normalizedHeaders,
              rowCount,
              score,
              queryIndex,
              popularityIndex,
              addToCartIndex,
              conversionIndex,
            };
          })
          .sort((left, right) => right.score - left.score || right.rowCount - left.rowCount);
      };

      const detectFailureReason = (candidates, hasTargetWidget) => {
        const title = cleanText(document.title || '');
        const currentUrl = window.location.href;
        const combinedText = `${title} ${bodyText}`.toLowerCase();

        if (/auth|login|sign in|signin|войти|авторизац|вход/.test(combinedText)) {
          return {
            reason: 'ozon_auth_required',
            error: '当前浏览器未登录 Ozon Seller，请先在 seller.ozon.ru 登录后再重试。',
          };
        }

        if (!currentUrl.includes('/analytics/what-to-sell/all-queries')) {
          return {
            reason: 'ozon_wrong_page',
            error: `打开的不是 Ozon 热词页，当前页面：${currentUrl}`,
          };
        }

        if (hasTargetWidget && candidates.length > 0) {
          return {
            reason: 'ozon_table_headers_unmatched',
            error: '已找到表格容器，但表头与预期不匹配，请检查页面结构是否变化。',
          };
        }

        return {
          reason: 'ozon_table_not_found',
          error: '未找到热词表格，请确认 Ozon 卖家后台已登录并已打开热词页面。',
        };
      };

      const resolvePaginationState = (table, currentRowCount) => {
        const scopedPagination =
          table
            ?.closest('[data-widget="allQueries-SimpleTable"]')
            ?.parentElement?.querySelector('[data-widget="simpleTable-TablePagination"]') || null;
        const pagination =
          scopedPagination ||
          document.querySelector('[data-widget="simpleTable-TablePagination"]') ||
          document.querySelector('[data-widget*="Pagination"]');
        const paginationButtons = pagination ? Array.from(pagination.querySelectorAll('ul > li > button')) : [];
        const currentPageButton = paginationButtons.find((button) => button.dataset?.selected === 'true');
        const currentPage = parsePositiveIntegerToken(currentPageButton?.textContent || '') || 1;
        const range = readRange(pagination);
        const pageSize = range.pageSize > 0 ? range.pageSize : Math.max(0, Number(currentRowCount) || 0);
        const numericPageButtons = paginationButtons
          .map((button) => {
            const label = cleanText(button.textContent || '');
            return /^\d+$/.test(label) ? parsePositiveIntegerToken(label) : 0;
          })
          .filter((value) => value >= currentPage);
        const totalPagesFromButtons = numericPageButtons.length > 0 ? Math.max(...numericPageButtons) : 0;
        const totalPagesFromRange = range.totalRows > 0 && pageSize > 0 ? Math.ceil(range.totalRows / pageSize) : 0;
        const totalPages = totalPagesFromButtons > 0 ? totalPagesFromButtons : totalPagesFromRange;

        let nextButton =
          paginationButtons.find((button) => cleanText(button.textContent || '') === `${currentPage + 1}`) || null;
        if (!nextButton) {
          nextButton = paginationButtons.find((button) => {
            const ariaText = cleanText(button.getAttribute('aria-label') || button.getAttribute('title') || '');
            return /next|下一|дальше|следующ/i.test(ariaText);
          }) || null;
        }
        if (!nextButton && currentPageButton) {
          const currentIndex = paginationButtons.indexOf(currentPageButton);
          if (currentIndex >= 0) {
            nextButton =
              paginationButtons
                .slice(currentIndex + 1)
                .find((button) => !button.disabled && button.getAttribute('disabled') === null) || null;
          }
        }
        if (!nextButton && paginationButtons.length > 0) {
          const lastButton = paginationButtons[paginationButtons.length - 1];
          if (lastButton !== currentPageButton) {
            nextButton = lastButton;
          }
        }

        const nextDisabled =
          !nextButton ||
          nextButton.disabled === true ||
          nextButton.getAttribute('disabled') !== null ||
          (totalPages > 0 && currentPage >= totalPages);

        return {
          pagination,
          paginationButtons,
          currentPage,
          totalPages,
          pageSize,
          rangeText: range.rangeText,
          totalRows: range.totalRows,
          nextButton,
          nextDisabled,
        };
      };

      const readSnapshot = () => {
        const title = cleanText(document.title || '');
        const readyState = document.readyState;
        const url = window.location.href;
        const hasTargetWidget = Boolean(document.querySelector('[data-widget="allQueries-SimpleTable"]'));
        const candidates = collectTableCandidates();
        const selectedCandidate = candidates[0] || null;

        if (!selectedCandidate || selectedCandidate.score < 6) {
          const failure = detectFailureReason(candidates, hasTargetWidget);
          return {
            success: false,
            error: failure.error,
            reason: failure.reason,
            title,
            readyState,
            url,
            hasTargetWidget,
            headers: selectedCandidate?.headers || [],
            candidateTables: candidates.slice(0, 5).map(summarizeCandidate),
            pageTextExcerpt: bodyText.slice(0, 320),
          };
        }

        const table = selectedCandidate.table;
        const headers = selectedCandidate.headers;
        const rowNodes = Array.from(table.querySelectorAll('tbody tr'));
        const firstCellText = cleanText(
          rowNodes[0]?.querySelector('td')?.innerText || rowNodes[0]?.querySelector('td')?.textContent || '',
        );
        const rows = rowNodes
          .map((row) => {
            const cells = Array.from(row.querySelectorAll('td'));
            return {
              query_text_ru: cleanText(cells[selectedCandidate.queryIndex >= 0 ? selectedCandidate.queryIndex : 0]?.innerText || cells[selectedCandidate.queryIndex >= 0 ? selectedCandidate.queryIndex : 0]?.textContent),
              search_volume: cleanText(cells[selectedCandidate.popularityIndex >= 0 ? selectedCandidate.popularityIndex : 1]?.innerText || cells[selectedCandidate.popularityIndex >= 0 ? selectedCandidate.popularityIndex : 1]?.textContent),
              add_to_cart_count: cleanText(cells[selectedCandidate.addToCartIndex >= 0 ? selectedCandidate.addToCartIndex : 4]?.innerText || cells[selectedCandidate.addToCartIndex >= 0 ? selectedCandidate.addToCartIndex : 4]?.textContent),
              order_conversion_rate: cleanText(
                cells[selectedCandidate.conversionIndex >= 0 ? selectedCandidate.conversionIndex : 7]?.innerText ||
                  cells[selectedCandidate.conversionIndex >= 0 ? selectedCandidate.conversionIndex : 7]?.textContent,
              ),
            };
          })
          .filter((item) => item.query_text_ru);
        const firstQueryText = rows[0]?.query_text_ru || '';

        const paginationState = resolvePaginationState(table, rowNodes.length || rows.length);
        const readableRowCount = rows.length;
        const tableRowCount = rowNodes.length;
        const pageKey = `${paginationState.currentPage || 0}:${paginationState.rangeText || ''}:${firstQueryText || firstCellText || ''}`;
        if (rows.length === 0) {
          return {
            success: false,
            error: '已找到热词表格，但表格当前没有可读的行数据。',
            reason: 'ozon_rows_empty',
            title,
            readyState,
            url,
            headers,
            hasTargetWidget,
            selectedWidget: selectedCandidate.widget,
            candidateTables: candidates.slice(0, 5).map(summarizeCandidate),
            rangeText: paginationState.rangeText,
            totalRows: paginationState.totalRows,
            pageSize: paginationState.pageSize,
            rowCount: readableRowCount,
            readableRowCount,
            tableRowCount,
            firstQueryText,
            firstCellText,
            currentPage: paginationState.currentPage,
            totalPages: paginationState.totalPages,
            nextDisabled: paginationState.nextDisabled,
            pageKey,
            pageTextExcerpt: bodyText.slice(0, 320),
          };
        }

        return {
          success: true,
          title,
          readyState,
          reason: '',
          headers,
          hasTargetWidget,
          selectedWidget: selectedCandidate.widget,
          candidateTables: candidates.slice(0, 5).map(summarizeCandidate),
          rows,
          rowCount: readableRowCount,
          readableRowCount,
          tableRowCount,
          firstQueryText,
          firstCellText,
          currentPage: paginationState.currentPage,
          totalPages: paginationState.totalPages,
          totalRows: paginationState.totalRows,
          pageSize: paginationState.pageSize || rows.length,
          nextDisabled: paginationState.nextDisabled,
          pageKey,
          rangeText: paginationState.rangeText,
          url,
          pageTextExcerpt: bodyText.slice(0, 320),
        };
      };

      if (requestedAction !== 'next') {
        return readSnapshot();
      }

      const before = readSnapshot();
      const baselineSnapshot =
        referenceSnapshot && typeof referenceSnapshot === 'object'
          ? {
              currentPage: referenceSnapshot.currentPage,
              rangeText: referenceSnapshot.rangeText,
              firstQueryText: referenceSnapshot.firstQueryText,
              firstCellText: referenceSnapshot.firstCellText,
              pageKey: referenceSnapshot.pageKey,
            }
          : before;
      if (before.nextDisabled) {
        return { success: true, done: true, snapshot: before };
      }

      const selectedTable = collectTableCandidates()[0]?.table || null;
      const paginationState = resolvePaginationState(selectedTable, before.tableRowCount || before.readableRowCount || before.rowCount || 0);
      const nextButton = paginationState.nextButton;
      if (!nextButton) {
        return {
          success: false,
          error: '未找到下一页按钮',
          reason: 'ozon_pagination_missing_next',
          title: cleanText(document.title || ''),
          readyState: document.readyState,
          url: window.location.href,
          rangeText: paginationState.rangeText,
          totalRows: paginationState.totalRows,
          currentPage: paginationState.currentPage,
          totalPages: paginationState.totalPages,
          rowCount: 0,
          firstQueryText: '',
          pageTextExcerpt: bodyText.slice(0, 320),
        };
      }

      nextButton.click();
      const startAt = Date.now();
      let lastAfter = before;
      while (Date.now() - startAt < 15000) {
        await sleep(250);
        const after = readSnapshot();
        lastAfter = after;
        const pageAdvanced = hasPageAdvanced(after, baselineSnapshot);
        if (after.success && pageAdvanced) {
          return { success: true, done: false, snapshot: after };
        }
        if (!after.success && pageAdvanced) {
          return {
            success: true,
            done: false,
            skipped: true,
            snapshot: {
              ...after,
              reason: 'ozon_page_unreadable_after_pagination',
              error: '翻页后这一页内容暂时不可读，将跳过此页继续采集。',
            },
          };
        }
      }

      const pageAdvanced = hasPageAdvanced(lastAfter, baselineSnapshot);
      if (pageAdvanced) {
        return {
          success: true,
          done: false,
          skipped: true,
          snapshot: {
            ...lastAfter,
            reason: 'ozon_page_unreadable_after_pagination',
            error: '翻页后这一页内容在等待超时内仍不可读，将跳过此页继续采集。',
          },
        };
      }

      return {
        success: false,
        error: '翻页超时，请确认 Ozon 页面结构未变化',
        reason: 'ozon_pagination_timeout',
        title: cleanText(document.title || ''),
        readyState: document.readyState,
        url: window.location.href,
        rangeText: before.rangeText || '',
        totalRows: before.totalRows || 0,
        currentPage: before.currentPage || 0,
        totalPages: before.totalPages || 0,
        rowCount: before.rowCount || 0,
        firstQueryText: before.firstQueryText || '',
        headers: Array.isArray(before.headers) ? before.headers : [],
        selectedWidget: before.selectedWidget || '',
        candidateTables: Array.isArray(before.candidateTables) ? before.candidateTables : [],
        pageTextExcerpt: bodyText.slice(0, 320),
      };
    },
    args: [request],
  });

  return result?.[0]?.result || null;
}

function isReadableHotQuerySnapshot(snapshot) {
  return Boolean(
    snapshot?.success &&
      Array.isArray(snapshot.rows) &&
      snapshot.rows.length > 0 &&
      typeof snapshot.firstQueryText === 'string' &&
      snapshot.firstQueryText.trim(),
  );
}

function attachHotQueryWaitMetadata(snapshot, visibilityMode, waitElapsedMs) {
  if (!snapshot || typeof snapshot !== 'object') {
    return {
      success: false,
      visibilityMode,
      waitElapsedMs,
      rowCount: 0,
      readableRowCount: 0,
      tableRowCount: 0,
      firstQueryText: '',
      firstCellText: '',
    };
  }

  const readableRowCount = Number.isFinite(Number(snapshot.readableRowCount))
    ? Number(snapshot.readableRowCount)
    : Number.isFinite(Number(snapshot.rowCount))
      ? Number(snapshot.rowCount)
      : Array.isArray(snapshot.rows)
        ? snapshot.rows.length
        : 0;
  const tableRowCount = Number.isFinite(Number(snapshot.tableRowCount))
    ? Number(snapshot.tableRowCount)
    : Array.isArray(snapshot.rows)
      ? snapshot.rows.length
      : readableRowCount;

  return {
    ...snapshot,
    visibilityMode,
    waitElapsedMs,
    rowCount: readableRowCount,
    readableRowCount,
    tableRowCount,
    firstQueryText:
      typeof snapshot.firstQueryText === 'string'
        ? snapshot.firstQueryText
        : Array.isArray(snapshot.rows) && snapshot.rows[0]?.query_text_ru
          ? String(snapshot.rows[0].query_text_ru)
          : '',
    firstCellText: typeof snapshot.firstCellText === 'string' ? snapshot.firstCellText : '',
  };
}

async function waitForReadableHotQueryRows(
  tabId,
  {
    runId = '',
    token = '',
    baseUrl = '',
    reportProgress = false,
  } = {},
) {
  const phases = [
    { mode: 'background', timeoutMs: OZON_BACKGROUND_ROW_WAIT_MS, activateForeground: false },
    { mode: 'foreground', timeoutMs: OZON_FOREGROUND_ROW_WAIT_MS, activateForeground: true },
  ];
  let lastSnapshot = null;
  let stableFirstQuery = '';
  let stableCount = 0;
  let totalElapsedMs = 0;
  let lastReportedAtMs = 0;
  let lastReportSignature = '';

  for (const phase of phases) {
    if (phase.activateForeground) {
      await activateTab(tabId);
      if (reportProgress) {
        await postHotQueryRunProgress(
          token,
          runId,
          {
            status: 'collecting',
            current_step: 'switching_ozon_tab_foreground',
            progress: 7,
            metadata: {
              diagnostic_visibility_mode: 'foreground',
              diagnostic_wait_elapsed_ms: totalElapsedMs,
            },
          },
          baseUrl,
        );
      }
      await sleep(1200);
    }

    const phaseStartMs = Date.now();
    while (Date.now() - phaseStartMs < phase.timeoutMs) {
      const rawSnapshot = await runOzonHotQueryPageScript(tabId, 'read');
      lastSnapshot = attachHotQueryWaitMetadata(rawSnapshot, phase.mode, totalElapsedMs + (Date.now() - phaseStartMs));
      logHotQuerySnapshot(`read snapshot ${phase.mode}`, lastSnapshot);

      if (lastSnapshot.reason === 'ozon_auth_required' || lastSnapshot.reason === 'ozon_wrong_page') {
        throw createHotQueryStageError(lastSnapshot.reason, lastSnapshot.error || '读取 Ozon 页面失败', lastSnapshot);
      }

      if (reportProgress) {
        const signature = [
          phase.mode,
          lastSnapshot?.reason || '',
          lastSnapshot?.rowCount || 0,
          lastSnapshot?.firstQueryText || '',
        ].join('|');
        const nowMs = Date.now();
        const shouldReport = signature !== lastReportSignature || nowMs - lastReportedAtMs >= 2000;

        if (shouldReport) {
          lastReportSignature = signature;
          lastReportedAtMs = nowMs;
          await postHotQueryRunProgress(
            token,
            runId,
            {
              status: 'collecting',
              current_step: 'waiting_for_table_rows',
              progress: phase.mode === 'background' ? 6 : 7,
              metadata: {
                ...buildHotQueryDiagnosticMetadata(lastSnapshot),
              },
            },
            baseUrl,
          );
        }
      }

      if (isReadableHotQuerySnapshot(lastSnapshot)) {
        const firstQueryText = lastSnapshot.firstQueryText.trim();
        if (firstQueryText && firstQueryText === stableFirstQuery) {
          stableCount += 1;
        } else {
          stableFirstQuery = firstQueryText;
          stableCount = 1;
        }

        if (stableCount >= OZON_STABLE_ROW_MATCH_COUNT) {
          return lastSnapshot;
        }
      } else {
        stableFirstQuery = '';
        stableCount = 0;
      }

      await sleep(OZON_ROW_POLL_INTERVAL_MS);
    }

    totalElapsedMs += phase.timeoutMs;
    stableFirstQuery = '';
    stableCount = 0;

    if (!phase.activateForeground) {
      continue;
    }
  }

  const finalSnapshot = attachHotQueryWaitMetadata(lastSnapshot, 'foreground', totalElapsedMs);
  const stage = finalSnapshot?.visibilityMode === 'foreground' ? 'ozon_rows_empty_foreground' : 'ozon_rows_empty_background';
  if (isSkippableHotQuerySnapshot(finalSnapshot)) {
    return {
      ...finalSnapshot,
      reason: finalSnapshot.reason || stage,
      error: finalSnapshot.error || '已找到热词表格，但等待后仍没有可读的行数据。',
    };
  }

  throw createHotQueryStageError(
    finalSnapshot?.reason || stage,
    finalSnapshot?.error || '已找到热词表格，但等待后仍没有可读的行数据。',
    finalSnapshot,
  );
}

async function debugOzonHotQueryPageUnlocked(options = {}) {
  const baseUrl = await resolveWebBaseUrl(options?.baseUrl);
  let workerTabId = null;

  try {
    const token = await checkLogin(baseUrl);
    if (!token) {
      return {
        success: false,
        error: '插件未登录当前站点，请先同步插件登录状态',
      };
    }

    workerTabId = await ensureOzonSellerMetricsTab();
    await navigateToOzon(() => chrome.tabs.update(workerTabId, { url: OZON_HOT_QUERY_URL, active: false }));
    await waitForOzonSellerTabReady(workerTabId);
    await observeOzonTab(workerTabId);
    const snapshot = await waitForReadableHotQueryRows(workerTabId, {
      baseUrl,
      reportProgress: false,
    });
    logHotQuerySnapshot('debug snapshot final', snapshot);

    if (!snapshot?.success) {
      return {
        success: false,
        error: snapshot?.error || '热词页当前没有可读行数据',
        data: snapshot,
      };
    }

    return {
      success: true,
      data: snapshot,
    };
  } catch (error) {
    const details = getHotQueryStageErrorDetails(error);
    const snapshot = error?.snapshot && typeof error.snapshot === 'object' ? error.snapshot : null;
    return {
      success: false,
      error: details.message,
      data: snapshot || details.metadata || null,
    };
  } finally {
    workerTabId = null;
  }
}

async function debugOzonHotQueryPage(options = {}) {
  return ozonSellerTabManager.runExclusive(() => debugOzonHotQueryPageUnlocked(options));
}

function normalizeHotQueryRequestedCount(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return HOT_QUERY_DEFAULT_REQUESTED_COUNT;
  }
  const clamped = Math.max(
    HOT_QUERY_MIN_REQUESTED_COUNT,
    Math.min(HOT_QUERY_MAX_REQUESTED_COUNT, Math.trunc(parsed)),
  );
  return Math.max(
    HOT_QUERY_MIN_REQUESTED_COUNT,
    Math.floor(clamped / HOT_QUERY_REQUESTED_COUNT_STEP) * HOT_QUERY_REQUESTED_COUNT_STEP,
  );
}

function buildHotQueryApiOffsets(requestedQueryCount, totalRows) {
  const requested = normalizeHotQueryRequestedCount(requestedQueryCount);
  const total = Number(totalRows);
  const target = Math.min(
    requested,
    Number.isFinite(total) && total > 0 ? Math.trunc(total) : HOT_QUERY_MAX_REQUESTED_COUNT,
    HOT_QUERY_MAX_REQUESTED_COUNT,
  );
  const offsets = [];
  for (let offset = 0; offset < target; offset += HOT_QUERY_API_PAGE_SIZE) {
    offsets.push(offset);
  }
  return offsets;
}

function trimHotQueryApiRowsForTarget(rows, sourceOffset, targetCount) {
  const list = Array.isArray(rows) ? rows : [];
  const offset = Math.max(0, Math.trunc(Number(sourceOffset) || 0));
  const target = Math.max(0, Math.trunc(Number(targetCount) || 0));
  if (offset >= target) {
    return [];
  }
  return list.slice(0, Math.max(0, target - offset));
}

function normalizeHotQueryApiPage(page, targetCount) {
  const payload = page?.payload && typeof page.payload === 'object' ? { ...page.payload } : {};
  const originalRows = Array.isArray(payload.data) ? payload.data : [];
  const rows = trimHotQueryApiRowsForTarget(originalRows, page?.offset, targetCount);
  payload.data = rows;
  payload.offset = String(Math.max(0, Math.trunc(Number(page?.offset) || 0)));
  payload.limit = String(HOT_QUERY_API_PAGE_SIZE);
  return {
    offset: Math.max(0, Math.trunc(Number(page?.offset) || 0)),
    limit: HOT_QUERY_API_PAGE_SIZE,
    rowCount: rows.length,
    totalRows: Math.max(0, Math.trunc(Number(page?.totalRows) || 0)),
    companyId: typeof page?.companyId === 'string' ? page.companyId : '',
    payload,
    originalRowCount: originalRows.length,
  };
}

/**
 * 在已登录的 Seller 标签页请求指标或热词 JSON，两类请求共享许可与错误格式。
 * @param {number} tabId Seller 标签页 ID。
 * @param {string} endpoint 站内接口地址。
 * @param {object} headers 接口请求头，可指定店铺。
 * @param {object} body 请求体。
 * @param {number} timeout 等待请求的上限（毫秒），含排队。
 * @param {number} [priority] 共享预算中的优先级。
 * @returns {Promise<object>} 接口数据或标准化失败结果。
 */
async function fetchOzonJsonInTab(tabId, endpoint, headers, body, timeout, priority = 20) {
  const [execution] = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (url, requestHeaders, requestBody, timeoutMs, requestPriority) => {
      if (location.hostname !== 'seller.ozon.ru') return { success: false, error: 'Ozon Seller 页面已离开' };
      const isTimeout = (error) => error?.name === 'TimeoutError' || error?.name === 'AbortError';
      try {
        const companyId = requestHeaders['x-o3-company-id'] || localStorage.getItem('ozon_company_id')
          || sessionStorage.getItem('ozon_company_id') || document.cookie.match(/(?:^|; )sc_company_id=([^;]*)/)?.[1] || '';
        const response = await globalThis.GoldMinerOzonSellerRequestLimiter.fetchOzon(url, {
          method: 'POST', credentials: 'include',
          headers: { 'content-type': 'application/json', ...requestHeaders, ...(companyId ? { 'x-o3-company-id': companyId } : {}) },
          body: JSON.stringify(requestBody), signal: AbortSignal.timeout(timeoutMs),
        }, requestPriority);
        const data = await response.json().catch((error) => {
          // 响应头已返回时，响应体仍可能因同一个超时信号中断。
          if (isTimeout(error)) throw error;
          return null;
        });
        return response.ok && data ? { success: true, data, companyId, status: response.status }
          : { success: false, status: response.status, error: `Ozon Seller 接口响应异常（${response.status}）` };
      } catch (error) {
        // 原生异常自带数字 code，按类型识别超时，业务码只接受字符串。
        const code = isTimeout(error) ? 'timeout' : typeof error?.code === 'string' ? error.code : '';
        return { success: false, code, status: error?.status || 0, error: error?.message };
      }
    },
    args: [endpoint, headers, body, timeout, priority],
  });
  return execution?.result || { success: false, error: 'Ozon Seller 页面脚本执行失败' };
}

function buildHotQueryApiRequestBody(offset) {
  return {
    text: '',
    limit: String(HOT_QUERY_API_PAGE_SIZE),
    offset: String(Math.max(0, Math.trunc(Number(offset) || 0))),
    sort_by: 'count',
    sort_dir: 'desc',
    period: 'days_7',
  };
}

function createHotQueryApiError(stage, message, metadata = {}) {
  return createHotQueryStageError(stage, message, {
    success: false,
    reason: stage,
    error: message,
    url: HOT_QUERY_API_ENDPOINT,
    ...metadata,
  });
}

function buildSkippedHotQueryApiPage(offset, error) {
  const snapshot = error?.snapshot && typeof error.snapshot === 'object' ? error.snapshot : {};
  return {
    source_offset: Math.max(0, Math.trunc(Number(offset) || 0)),
    source_limit: HOT_QUERY_API_PAGE_SIZE,
    reason: typeof error?.stage === 'string' ? error.stage : 'ozon_api_request_failed',
    message: error?.message || String(error) || 'Ozon Seller 接口分页采集失败',
    status: Number.isFinite(Number(snapshot.status)) ? Number(snapshot.status) : 0,
    company_id: typeof snapshot.companyId === 'string' ? snapshot.companyId : '',
    failed_at: new Date().toISOString(),
  };
}

async function fetchHotQueryApiPage(tabId, offset) {
  const result = await fetchOzonJsonInTab(tabId, HOT_QUERY_API_ENDPOINT, {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'zh-Hans',
    'x-o3-app-name': 'seller-ui',
    'x-o3-language': 'zh-Hans',
    'x-o3-page-type': 'analytics_seller',
  }, buildHotQueryApiRequestBody(offset), HOT_QUERY_REQUEST_TIMEOUT_MS);
  if (!result.success) {
    throw createHotQueryApiError('ozon_api_request_failed', result.error, {
      code: result.code, status: result.status, source_offset: offset,
    });
  }
  return { offset, payload: result.data, totalRows: Number(result.data.total) || 0, companyId: result.companyId };
}

async function mapHotQueryPagesWithConcurrency(offsets, worker) {
  let nextIndex = 0;
  async function runWorker() {
    while (nextIndex < offsets.length) {
      if (await worker(offsets[nextIndex++]) === false) return;
    }
  }
  const concurrency = Math.min(HOT_QUERY_FETCH_CONCURRENCY, offsets.length);
  await Promise.all(Array.from({ length: concurrency }, runWorker));
}

async function uploadHotQueryApiPages(token, runId, baseUrl, pages, metadata, normalizeProgressPatch = null) {
  let uploadedPages = 0;
  const skippedPagesCount = Number(metadata.skipped_pages_count) || 0;
  const pagesTotal = Number(metadata.pages_total) || pages.length + skippedPagesCount;
  const collectedRows = Number(metadata.collected_rows) || pages.reduce((sum, page) => sum + page.rowCount, 0);
  for (let index = 0; index < pages.length; index += HOT_QUERY_UPLOAD_PAGE_CHUNK_SIZE) {
    if (isHotQuerySyncAbortRequested(runId)) {
      throw new Error('热词更新已停止');
    }
    const chunk = pages.slice(index, index + HOT_QUERY_UPLOAD_PAGE_CHUNK_SIZE);
    const final = !metadata.interrupted && index + HOT_QUERY_UPLOAD_PAGE_CHUNK_SIZE >= pages.length;
    uploadedPages += chunk.length;
    const completedPages = Math.min(pagesTotal, uploadedPages + skippedPagesCount);
    const payloadBody = {
      pages: chunk.map((page) => ({
        source_offset: page.offset,
        source_limit: page.limit,
        row_count: page.rowCount,
        total_rows: page.totalRows,
        payload: page.payload,
        metadata: {
          source: 'ozon_seller_api',
          source_company_id: page.companyId || metadata.source_company_id || '',
          original_row_count: page.originalRowCount,
          fetched_at: new Date().toISOString(),
        },
      })),
      final,
      progress: final ? 30 : Math.min(29, 24 + Math.round((completedPages / Math.max(1, pagesTotal)) * 5)),
      collected_rows: collectedRows,
      pages_collected: completedPages,
      pages_total: pagesTotal,
      source_total_rows: metadata.source_total_rows,
      source_company_id: metadata.source_company_id,
      metadata,
    };
    await postHotQueryRunPayload(
      token,
      runId,
      typeof normalizeProgressPatch === 'function' ? normalizeProgressPatch(payloadBody) : payloadBody,
      baseUrl,
    );
  }
}

async function collectOzonHotQueries(tabId, token, runId, baseUrl, options = {}) {
  const requestedQueryCount = normalizeHotQueryRequestedCount(options?.requestedQueryCount);
  let lastReportedProgress = 0;
  let lastReportedCollectedRows = 0;
  let lastReportedPagesCollected = 0;
  function buildCollectionMetadata(overrides = {}) {
    return {
      source: 'ozon_seller_api',
      endpoint: HOT_QUERY_API_ENDPOINT,
      requested_query_count: requestedQueryCount,
      page_size: HOT_QUERY_API_PAGE_SIZE,
      fetch_concurrency: HOT_QUERY_FETCH_CONCURRENCY,
      ...overrides,
    };
  }
  function normalizeMonotonicProgressPatch(patch) {
    const nextPatch = { ...patch };
    if (typeof nextPatch.progress === 'number') {
      lastReportedProgress = Math.max(lastReportedProgress, nextPatch.progress);
      nextPatch.progress = lastReportedProgress;
    }
    if (typeof nextPatch.collected_rows === 'number') {
      lastReportedCollectedRows = Math.max(lastReportedCollectedRows, nextPatch.collected_rows);
      nextPatch.collected_rows = lastReportedCollectedRows;
    }
    if (typeof nextPatch.pages_collected === 'number') {
      lastReportedPagesCollected = Math.max(lastReportedPagesCollected, nextPatch.pages_collected);
      nextPatch.pages_collected = lastReportedPagesCollected;
    }
    return nextPatch;
  }
  async function postMonotonicProgress(patch) {
    if (isHotQuerySyncAbortRequested(runId)) {
      throw new Error('热词更新已停止');
    }
    await postHotQueryRunProgress(token, runId, normalizeMonotonicProgressPatch(patch), baseUrl);
  }
  await postMonotonicProgress({
    status: 'collecting',
    current_step: 'fetching_first_page',
    progress: 6,
    requested_query_count: requestedQueryCount,
    metadata: buildCollectionMetadata(),
  });

  const firstRawPage = await fetchHotQueryApiPage(tabId, 0);
  const totalRows = Number(firstRawPage.totalRows) > 0 ? Number(firstRawPage.totalRows) : 0;
  const targetCount = Math.min(
    requestedQueryCount,
    totalRows > 0 ? totalRows : HOT_QUERY_MAX_REQUESTED_COUNT,
    HOT_QUERY_MAX_REQUESTED_COUNT,
  );
  if (targetCount <= 0) {
    throw createHotQueryApiError('ozon_api_empty', 'Ozon Seller 接口没有返回可采集的热词数据', {
      source_offset: 0,
      totalRows,
    });
  }

  const offsets = buildHotQueryApiOffsets(requestedQueryCount, totalRows || targetCount);
  const remainingOffsets = offsets.filter((offset) => offset !== 0);
  const pagesByOffset = new Map();
  const firstPage = normalizeHotQueryApiPage(firstRawPage, targetCount);
  pagesByOffset.set(0, firstPage);
  const skippedPages = [];
  let interruption = null;

  let fetchedPages = 1;
  let fetchedRows = firstPage.rowCount;
  await postMonotonicProgress({
    status: 'collecting',
    current_step: 'collecting_queries',
    progress: 8,
    collected_rows: fetchedRows,
    pages_collected: fetchedPages,
    pages_total: offsets.length,
    source_total_rows: totalRows || targetCount,
    source_company_id: firstPage.companyId || '',
    metadata: buildCollectionMetadata({
      target_query_count: targetCount,
      total_rows: totalRows || targetCount,
      source_company_id: firstPage.companyId || '',
    }),
  });

  await mapHotQueryPagesWithConcurrency(remainingOffsets, async (offset) => {
    if (interruption || skippedPages.length >= HOT_QUERY_SKIPPED_PAGE_FAILURE_THRESHOLD || isHotQuerySyncAbortRequested(runId)) return false;
    let page;
    try {
      page = normalizeHotQueryApiPage(await fetchHotQueryApiPage(tabId, offset), targetCount);
      pagesByOffset.set(offset, page);
      fetchedPages += 1;
      fetchedRows += page.rowCount;
    } catch (error) {
      skippedPages.push(buildSkippedHotQueryApiPage(offset, error));
      const code = error?.snapshot?.code;
      if (typeof code === 'string' && code && code !== 'timeout') {
        interruption ||= error;
      }
    }
    if (interruption || isHotQuerySyncAbortRequested(runId)) return false;
    const completedPages = fetchedPages + skippedPages.length;
    await postMonotonicProgress({
      status: 'collecting',
      current_step: 'collecting_queries',
      progress: Math.min(23, 8 + Math.round((completedPages / Math.max(1, offsets.length)) * 15)),
      collected_rows: fetchedRows,
      pages_collected: completedPages,
      pages_total: offsets.length,
      source_total_rows: totalRows || targetCount,
      source_company_id: page?.companyId || firstPage.companyId || '',
      metadata: buildCollectionMetadata({
        target_query_count: targetCount,
        total_rows: totalRows || targetCount,
        source_company_id: page?.companyId || firstPage.companyId || '',
        successful_pages_count: fetchedPages,
        skipped_pages_count: skippedPages.length,
        skipped_offsets: skippedPages.map((item) => item.source_offset),
        skipped_pages: skippedPages,
      }),
    });
    return page;
  });

  if (!interruption && skippedPages.length >= HOT_QUERY_SKIPPED_PAGE_FAILURE_THRESHOLD) {
    throw createHotQueryApiError(
      'ozon_api_too_many_skipped_pages',
      `Ozon Seller 接口有 ${skippedPages.length} 页获取失败`,
      buildCollectionMetadata({
        target_query_count: targetCount,
        total_rows: totalRows || targetCount,
        source_company_id: firstPage.companyId || '',
        successful_pages_count: fetchedPages,
        skipped_pages_count: skippedPages.length,
        skipped_offsets: skippedPages.map((item) => item.source_offset),
        skipped_pages: skippedPages,
      }),
    );
  }

  const pages = offsets.map((offset) => pagesByOffset.get(offset)).filter(Boolean);
  const collectedRows = pages.reduce((sum, page) => sum + page.rowCount, 0);
  if (collectedRows <= 0) {
    throw createHotQueryApiError('ozon_api_empty', '未采集到任何热词数据', {
      totalRows,
      targetCount,
    });
  }

  const sourceCompanyId = pages.map((page) => page.companyId).find(Boolean) || firstPage.companyId || '';
  const metadata = buildCollectionMetadata({
    target_query_count: targetCount,
    total_rows: totalRows || targetCount,
    source_company_id: sourceCompanyId,
    collected_at: new Date().toISOString(),
    successful_pages_count: pages.length,
    skipped_pages_count: skippedPages.length,
    skipped_offsets: skippedPages.map((item) => item.source_offset),
    skipped_pages: skippedPages,
    interrupted: Boolean(interruption),
    pages_total: offsets.length,
    collected_rows: collectedRows,
  });

  await postMonotonicProgress({
    status: 'uploading_payload',
    current_step: 'uploading_payload',
    progress: 24,
    collected_rows: collectedRows,
    pages_collected: pages.length + skippedPages.length,
    pages_total: offsets.length,
    source_total_rows: totalRows || targetCount,
    source_company_id: sourceCompanyId,
    metadata,
  });

  await uploadHotQueryApiPages(token, runId, baseUrl, pages, {
    ...metadata,
    source_total_rows: totalRows || targetCount,
    source_company_id: sourceCompanyId,
  }, normalizeMonotonicProgressPatch);
  if (interruption) throw interruption;

  return {
    collected_rows: collectedRows,
    pages_collected: pages.length + skippedPages.length,
    pages_total: offsets.length,
    source_total_rows: totalRows || targetCount,
    source_company_id: sourceCompanyId,
  };
}

function isHotQuerySyncAbortRequested(runId) {
  const normalizedRunId = typeof runId === 'string' ? runId.trim() : '';
  return activeHotQueryAbortRequested && (!normalizedRunId || activeHotQuerySyncRunId === normalizedRunId);
}

async function collectOzonHotQueriesFromDom(tabId, token, runId, baseUrl) {
  const dedupedRows = new Map();
  let skippedPages = [];
  let skippedPagesCount = 0;
  let successfulPagesCount = 0;
  let snapshot = await waitForReadableHotQueryRows(tabId, {
    runId,
    token,
    baseUrl,
    reportProgress: true,
  });

  let pagesCollected = 0;
  let safetyCounter = 0;
  while (snapshot) {
    safetyCounter += 1;
    if (safetyCounter > 400) {
      throw new Error('热词分页数量超出预期，请检查页面结构');
    }

    pagesCollected += 1;
    if (isReadableHotQuerySnapshot(snapshot)) {
      successfulPagesCount += 1;
      snapshot.rows.forEach((row) => {
        const queryText = typeof row?.query_text_ru === 'string' ? row.query_text_ru.trim() : '';
        if (!queryText || dedupedRows.has(queryText)) {
          return;
        }
        dedupedRows.set(queryText, {
          query_text_ru: queryText,
          search_volume: row?.search_volume || null,
          add_to_cart_count: row?.add_to_cart_count || null,
          order_conversion_rate: row?.order_conversion_rate || null,
        });
      });
    } else if (isSkippableHotQuerySnapshot(snapshot)) {
      skippedPagesCount += 1;
      skippedPages = appendSkippedHotQueryPage(
        skippedPages,
        buildSkippedHotQueryPageEntry(snapshot, snapshot?.reason || 'ozon_rows_empty'),
      );
    } else {
      throw createHotQueryStageError(
        snapshot?.reason || 'collection_failed',
        snapshot?.error || '热词页读取失败',
        snapshot,
      );
    }

    const totalPages = Number(snapshot.totalPages) > 0 ? Number(snapshot.totalPages) : 0;
    const progress =
      totalPages > 0
        ? Math.min(54, 8 + Math.round((Math.min(pagesCollected, totalPages) / totalPages) * 44))
        : Math.min(54, 8 + Math.min(44, Math.round(pagesCollected * 1.5)));
    await postHotQueryRunProgress(token, runId, {
      status: 'collecting',
      current_step: 'collecting_queries',
      progress,
      collected_rows: dedupedRows.size,
      pages_collected: pagesCollected,
      pages_total: totalPages,
      metadata: {
        source: 'ozon_seller_dom',
        total_rows: Number(snapshot.totalRows) || dedupedRows.size,
        page_size: Number(snapshot.pageSize) || toHotQueryMetricNumber(snapshot.tableRowCount) || toHotQueryMetricNumber(snapshot.rowCount),
        range_text: snapshot.rangeText || '',
        successful_pages_count: successfulPagesCount,
        skipped_pages_count: skippedPagesCount,
        skipped_pages: skippedPages,
        ...buildHotQueryDiagnosticMetadata(snapshot),
      },
    }, baseUrl);

    if (snapshot.nextDisabled) {
      break;
    }

    const nextStep = await runOzonHotQueryPageScript(tabId, {
      action: 'next',
      reference: {
        currentPage: snapshot.currentPage,
        rangeText: snapshot.rangeText,
        firstQueryText: snapshot.firstQueryText,
        firstCellText: snapshot.firstCellText,
        pageKey: snapshot.pageKey,
      },
    });
    logHotQuerySnapshot('next snapshot result', nextStep?.snapshot || nextStep);
    if (!nextStep?.success) {
      throw createHotQueryStageError(
        nextStep?.reason || 'ozon_pagination_failed',
        nextStep?.error || '翻页失败',
        nextStep?.snapshot || nextStep,
      );
    }
    snapshot = nextStep.snapshot;
    if (!snapshot) {
      break;
    }
  }

  const rows = Array.from(dedupedRows.values());
  if (rows.length === 0) {
    throw new Error('未采集到任何热词数据');
  }
  const finalSnapshot =
    snapshot && typeof snapshot === 'object'
      ? snapshot
      : {
          totalPages: 0,
          totalRows: rows.length,
          pageSize: 0,
          rangeText: '',
          rowCount: 0,
          readableRowCount: 0,
          tableRowCount: 0,
          firstQueryText: '',
          firstCellText: '',
          currentPage: 0,
          reason: '',
          error: '',
        };

  await postHotQueryRunProgress(token, runId, {
    status: 'uploading_payload',
    current_step: 'uploading_payload',
    progress: 56,
    collected_rows: rows.length,
    pages_collected: pagesCollected,
    pages_total: Number(finalSnapshot.totalPages) > 0 ? Number(finalSnapshot.totalPages) : 0,
    metadata: {
      source: 'ozon_seller_dom',
      total_rows: Number(finalSnapshot.totalRows) || rows.length,
      page_size: Number(finalSnapshot.pageSize) || 0,
      successful_pages_count: successfulPagesCount,
      skipped_pages_count: skippedPagesCount,
      skipped_pages: skippedPages,
      ...buildHotQueryDiagnosticMetadata(finalSnapshot),
    },
  }, baseUrl);

  await postHotQueryRunPayload(token, runId, {
    rows,
    pages_collected: pagesCollected,
    pages_total: Number(finalSnapshot.totalPages) > 0 ? Number(finalSnapshot.totalPages) : 0,
    metadata: {
      source: 'ozon_seller_dom',
      total_rows: Number(finalSnapshot.totalRows) || rows.length,
      page_size: Number(finalSnapshot.pageSize) || 0,
      collected_at: new Date().toISOString(),
      successful_pages_count: successfulPagesCount,
      skipped_pages_count: skippedPagesCount,
      skipped_pages: skippedPages,
      ...buildHotQueryDiagnosticMetadata(finalSnapshot),
    },
  }, baseUrl);

  return {
    collected_rows: rows.length,
    pages_collected: pagesCollected,
    pages_total: Number(finalSnapshot.totalPages) > 0 ? Number(finalSnapshot.totalPages) : 0,
  };
}

async function runHotQuerySyncCollectionUnlocked(runId, token, options = {}) {
  const {
    baseUrl = '',
    skipInitialProgress = false,
    requestedQueryCount = HOT_QUERY_DEFAULT_REQUESTED_COUNT,
  } = options;
  let workerTabId = null;
  let shouldCloseWorkerTab = false;

  try {
    if (!skipInitialProgress) {
      await postHotQueryRunProgress(token, runId, {
        status: 'collecting',
        current_step: 'opening_ozon_page',
        progress: 5,
        requested_query_count: normalizeHotQueryRequestedCount(requestedQueryCount),
        error_message: null,
      }, baseUrl);
    }

    workerTabId = await ensureOzonSellerMetricsTab();
    activeHotQueryWorkerTabId = workerTabId;
    activeHotQueryShouldCloseWorkerTab = shouldCloseWorkerTab;
    await collectOzonHotQueries(workerTabId, token, runId, baseUrl, { requestedQueryCount });
  } catch (error) {
    if (isHotQuerySyncAbortRequested(runId)) {
      console.info('[Hot Query Sync] stopped by request:', { runId });
      return;
    }
    const details = getHotQueryStageErrorDetails(error);
    console.error('[Hot Query Sync] failed:', {
      stage: details.stage,
      message: details.message,
      metadata: details.metadata,
      raw: error,
    });
    try {
      await postHotQueryRunProgress(token, runId, {
        status: 'failed',
        current_step: details.stage,
        error_message: details.message,
        metadata: details.metadata,
        completed_at: new Date().toISOString(),
      }, baseUrl);
    } catch (progressError) {
      console.error('[Hot Query Sync] failed to report error:', progressError);
    }
  } finally {
    activeHotQuerySyncRunId = null;
    activeHotQueryWorkerTabId = null;
    activeHotQueryAbortRequested = false;
    activeHotQueryShouldCloseWorkerTab = false;
    if (workerTabId && shouldCloseWorkerTab) {
      await closeTabSafely(workerTabId);
    }
  }
}

async function runHotQuerySyncCollection(runId, token, options = {}) {
  if (options.platform === 'wildberries') return runWbHotQuerySync(runId, token, options);
  return ozonSellerTabManager.runShared(() => runHotQuerySyncCollectionUnlocked(runId, token, options));
}

async function releaseWbHotQueryPage(tabId) {
  if (!tabId) return;
  let timer;
  try {
    await Promise.race([
      chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: () => window.__goldminerWbHotQueries?.('release') }).catch(() => {}),
      new Promise((resolve) => { timer = setTimeout(resolve, 2000); }),
    ]);
  } finally { clearTimeout(timer); }
}

async function stopHotQuerySync(runId, options = {}) {
  const targetRuntimeId = typeof options?.targetRuntimeId === 'string' ? options.targetRuntimeId.trim() : '';
  if (targetRuntimeId && targetRuntimeId !== chrome.runtime.id) {
    return {
      success: false,
      ignored: true,
      error: 'runtime 不匹配',
      runtimeId: chrome.runtime.id,
    };
  }

  const normalizedRunId = typeof runId === 'string' ? runId.trim() : '';
  if (normalizedRunId && activeHotQuerySyncRunId && normalizedRunId !== activeHotQuerySyncRunId) {
    return {
      success: true,
      stopped: false,
      reason: 'run_not_active',
      activeRunId: activeHotQuerySyncRunId,
      runtimeId: chrome.runtime.id,
    };
  }

  const tabId = activeHotQueryWorkerTabId;
  if (!activeHotQuerySyncRunId && !tabId) {
    return {
      success: true,
      stopped: false,
      reason: 'no_active_run',
      runId: normalizedRunId || null,
      runtimeId: chrome.runtime.id,
    };
  }

  activeHotQueryAbortRequested = true;
  activeWbHotQueryController?.abort();
  if (tabId) await releaseWbHotQueryPage(tabId);
  if (tabId && activeHotQueryShouldCloseWorkerTab) {
    await closeTabSafely(tabId);
  }

  return {
    success: true,
    stopped: Boolean(activeHotQuerySyncRunId || tabId),
    runId: activeHotQuerySyncRunId || normalizedRunId || null,
    runtimeId: chrome.runtime.id,
  };
}

async function startHotQuerySync(runId, options = {}) {
  const normalizedRunId = typeof runId === 'string' ? runId.trim() : '';
  const baseUrl = await resolveWebBaseUrl(options?.baseUrl);
  const requestedQueryCount = options.platform === 'wildberries' ? 20000 : normalizeHotQueryRequestedCount(options?.requestedQueryCount);
  const targetRuntimeId = typeof options?.targetRuntimeId === 'string' ? options.targetRuntimeId.trim() : '';
  if (targetRuntimeId && targetRuntimeId !== chrome.runtime.id) {
    return {
      success: false,
      ignored: true,
      error: 'runtime 不匹配',
      runtimeId: chrome.runtime.id,
    };
  }
  if (!normalizedRunId) {
    return {
      success: false,
      error: 'runId 不能为空',
    };
  }

  if (activeHotQuerySyncRunId) {
    return {
      success: activeHotQuerySyncRunId === normalizedRunId,
      alreadyRunning: activeHotQuerySyncRunId === normalizedRunId,
      error: activeHotQuerySyncRunId === normalizedRunId ? undefined : '插件已有热词同步任务在运行',
    };
  }

  // Reserve synchronously before authentication: concurrent clicks must not both start.
  activeHotQuerySyncRunId = normalizedRunId;
  activeHotQueryAbortRequested = false;
  let token;
  try { token = await checkLogin(baseUrl); }
  catch (error) { activeHotQuerySyncRunId = null; throw error; }
  if (!token) {
    activeHotQuerySyncRunId = null;
    chrome.tabs.create({ url: await buildPluginAuthUrl(chrome.runtime.id, baseUrl) });
    return {
      success: false,
      error: '插件未登录，已为你打开同步页',
    };
  }

  try {
    if (options.platform !== 'wildberries') {
      const stop = await ozonRequestBudget.status();
      if (stop) {
        activeHotQuerySyncRunId = null;
        return { success: false, ...stop };
      }
      await postHotQueryRunProgress(token, normalizedRunId, {
        status: 'collecting',
        current_step: 'opening_ozon_page',
        progress: 5,
        requested_query_count: requestedQueryCount,
        error_message: null,
      }, baseUrl);
    }
  } catch (error) {
    activeHotQuerySyncRunId = null;
    return {
      success: false,
      error: error?.message || String(error) || '热词任务接管失败',
    };
  }

  void runHotQuerySyncCollection(normalizedRunId, token, {
    baseUrl,
    requestedQueryCount,
    skipInitialProgress: true,
    platform: options.platform,
  });

  return {
    success: true,
    started: true,
    runId: normalizedRunId,
    requestedQueryCount,
    baseUrl,
  };
}

// ==================== 3. 采集执行 ====================

function compactCollectDebugEntries(entries, limit = 20) {
  if (!Array.isArray(entries)) return [];
  return entries.slice(-limit).map((entry) => {
    if (!entry || typeof entry !== 'object') return null;
    const compact = {
      type: typeof entry.type === 'string' ? entry.type : '',
    };
    if (typeof entry.count === 'number' && Number.isFinite(entry.count)) {
      compact.count = entry.count;
    }
    if (typeof entry.reason === 'string' && entry.reason) {
      compact.reason = entry.reason;
    }
    if (entry.details !== undefined) {
      compact.details = entry.details;
    }
    return compact.type ? compact : null;
  }).filter(Boolean);
}

function parseWildberriesProductIdFromAnyUrl(url) {
  const raw = trimBackgroundString(url);
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const nm = parsed.searchParams.get('nm') || parsed.searchParams.get('nmId');
    if (nm && /^\d+$/.test(nm)) return nm;
  } catch (_) {}
  const queryMatch = raw.match(/[?&](?:nm|nmId)=(\d+)/i);
  if (queryMatch) return queryMatch[1];
  const pathMatch = raw.match(/\/catalog\/(\d+)\/detail\.aspx/i);
  return pathMatch ? pathMatch[1] : '';
}

function normalizeWildberriesBackgroundId(value) {
  const normalized = typeof value === 'number' && Number.isFinite(value)
    ? String(Math.trunc(value))
    : String(value ?? '').trim();
  return /^\d+$/.test(normalized) ? normalized : '';
}

function normalizeWildberriesBackgroundDisplayMoney(value) {
  const normalizedText = typeof value === 'number'
    ? String(value)
    : String(value ?? '').replace(/[^\d.,-]/g, '').replace(/\s+/g, '').replace(',', '.');
  if (!normalizedText) return null;
  const raw = Number(normalizedText);
  if (!Number.isFinite(raw)) return null;
  return raw;
}

function normalizeWildberriesBackgroundApiMoney(value) {
  const raw = normalizeWildberriesBackgroundDisplayMoney(value);
  if (raw === null) return null;
  return Math.round(raw) / 100;
}

function resolveWildberriesBackgroundBasketNumber(vol) {
  const normalizedVol = Number(vol);
  if (!Number.isFinite(normalizedVol) || normalizedVol < 0) return null;
  const ranges = [
    [143, 1], [287, 2], [431, 3], [719, 4], [1007, 5], [1061, 6],
    [1115, 7], [1169, 8], [1313, 9], [1601, 10], [1655, 11], [1919, 12],
    [2045, 13], [2189, 14], [2405, 15], [2621, 16], [2837, 17], [3053, 18],
    [3269, 19], [3485, 20], [3701, 21], [3917, 22], [4133, 23], [4349, 24],
    [4565, 25], [4877, 26], [5189, 27], [5501, 28], [5813, 29], [6125, 30],
    [6437, 31],
  ];
  const match = ranges.find(([maxVol]) => normalizedVol <= maxVol);
  return match ? match[1] : null;
}

function resolveWildberriesBackgroundHost(productId, route = null) {
  if (typeof route === 'string' && /^basket-\d{1,3}\.(?:wbbasket\.ru|wbcontent\.net)$/.test(route)) return route;
  const basket = Number(route) || resolveWildberriesBackgroundBasketNumber(Math.floor(Number(productId) / 100000));
  return Number.isInteger(basket) && basket > 0 && basket <= 1000
    ? `basket-${String(basket).padStart(2, '0')}.wbbasket.ru` : null;
}

function buildWildberriesBackgroundImageUrls(productId, pics, basketNumberOverride = null) {
  const numericId = Number(productId);
  const count = Number.isFinite(Number(pics)) ? Math.max(0, Math.min(80, Number(pics))) : 0;
  if (!Number.isFinite(numericId) || numericId <= 0 || count <= 0) return [];
  const vol = Math.floor(numericId / 100000);
  const part = Math.floor(numericId / 1000);
  const host = resolveWildberriesBackgroundHost(productId, basketNumberOverride);
  if (!host) return [];
  const baseUrl = `https://${host}/vol${vol}/part${part}/${productId}/images/big`;
  return Array.from({ length: count }, (_, index) => `${baseUrl}/${index + 1}.webp`);
}

function buildWildberriesBackgroundInfoCardUrl(productId, basketNumberOverride = null) {
  const numericId = Number(productId);
  if (!Number.isFinite(numericId) || numericId <= 0) return '';
  const vol = Math.floor(numericId / 100000);
  const part = Math.floor(numericId / 1000);
  const host = resolveWildberriesBackgroundHost(productId, basketNumberOverride);
  return host ? `https://${host}/vol${vol}/part${part}/${productId}/info/ru/card.json` : '';
}

function extractWildberriesBackgroundHostFromUrls(productId, urls) {
  const id = normalizeWildberriesBackgroundId(productId);
  for (const value of Array.isArray(urls) ? urls : []) {
    try {
      const url = new URL(value);
      const host = url.hostname.match(/^basket-(\d+)\.(?:wbbasket\.ru|wbcontent\.net)$/);
      const path = url.pathname.match(/^\/vol(\d+)\/part(\d+)\/(\d+)\/images\//);
      if (url.protocol === 'https:' && host && path && path[3] === id
        && Number(path[1]) === Math.floor(Number(id) / 100000)
        && Number(path[2]) === Math.floor(Number(id) / 1000)) return url.hostname;
    } catch (_) {}
  }
  return null;
}

// The semaphore is worker-wide; response memoization is collection-task scoped.
let wildberriesRequestActive = 0;
const wildberriesRequestWaiters = [];
function createWildberriesRequestContext() {
  return { deadline: Date.now() + 30000, requests: new Map(), failures: {}, generation: runtimeEnvironmentGeneration };
}
async function acquireWildberriesRequestSlot(context) {
  if (Date.now() >= context.deadline || context.generation !== runtimeEnvironmentGeneration) return false;
  if (wildberriesRequestActive < 6) { wildberriesRequestActive += 1; return true; }
  return new Promise((resolve) => {
    const entry = { resolve: () => { clearTimeout(timer); resolve(true); } };
    const timer = setTimeout(() => {
      const index = wildberriesRequestWaiters.indexOf(entry);
      if (index >= 0) wildberriesRequestWaiters.splice(index, 1);
      resolve(false);
    }, Math.max(1, context.deadline - Date.now()));
    wildberriesRequestWaiters.push(entry);
  });
}
function releaseWildberriesRequestSlot() {
  const next = wildberriesRequestWaiters.shift();
  if (next) next.resolve(); else wildberriesRequestActive -= 1;
}
async function requestWildberriesJson(url, timeout, context, options = {}) {
  if (context.requests.has(url)) return context.requests.get(url);
  const request = (async () => {
    let result = { payload: null, httpStatus: 0, errorCode: 'timeout' };
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (!await acquireWildberriesRequestSlot(context)) return result;
      let retryDelay = 250;
      let retry = false;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.max(1, Math.min(timeout, context.deadline - Date.now())));
      try {
        if (Date.now() >= context.deadline || context.generation !== runtimeEnvironmentGeneration) return result;
        const response = await fetch(url, { ...options, signal: controller.signal,
          headers: { Accept: 'application/json,text/plain,*/*' } });
        result = { payload: null, httpStatus: response.status, errorCode: classifyWildberriesBackgroundCardFailure(null, response.status) };
        if (response.ok) {
          try { result.payload = await response.json(); result.errorCode = ''; }
          catch (error) {
            if (controller.signal.aborted) throw error;
            result.errorCode = 'invalid_response';
          }
          return result;
        }
        retry = response.status === 408 || response.status === 429 || response.status >= 500;
        const retryAfter = response.headers.get('Retry-After');
        if (retryAfter) {
          const seconds = Number(retryAfter);
          retryDelay = Math.max(250, Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now() || 250);
        }
      } catch (error) {
        result = { payload: null, httpStatus: 0, errorCode: classifyWildberriesBackgroundCardFailure(error) };
        retry = true;
      } finally { clearTimeout(timer); releaseWildberriesRequestSlot(); }
      if (!retry || attempt === 1 || Date.now() + retryDelay >= context.deadline) return result;
      await sleep(retryDelay);
    }
    return result;
  })();
  context.requests.set(url, request);
  return request;
}
async function fetchWildberriesBackgroundInfoCard(productId, preferredBasketNumber = null, context = createWildberriesRequestContext()) {
  const id = normalizeWildberriesBackgroundId(productId);
  if (!id) return null;
  const predicted = resolveWildberriesBackgroundBasketNumber(Math.floor(Number(id) / 100000));
  const baskets = [...new Set([preferredBasketNumber, predicted].filter(Boolean).map(route => resolveWildberriesBackgroundHost(id, route)).filter(Boolean))];
  if (!baskets.length) context.failures[id] = { reason: 'unknown_image_route' };
  for (const basket of baskets) {
    const url = buildWildberriesBackgroundInfoCardUrl(id, basket);
    const result = await requestWildberriesJson(url, WILDBERRIES_INFO_CARD_TIMEOUT_MS, context);
    if (result.payload && normalizeWildberriesBackgroundId(result.payload.nm_id) === id) {
      delete context.failures[id];
      return { ...result.payload, __basket_number: Number(basket.match(/^basket-(\d+)/)[1]), __basket_host: basket, __info_card_url: url };
    }
    context.failures[id] = { reason: result.errorCode || 'product_id_mismatch', status: result.httpStatus, basket };
  }
  return null;
}

function extractWildberriesRelatedProductIds(infoCard, fallbackProductId) {
  const ids = [];
  const addId = (value) => {
    const id = normalizeWildberriesBackgroundId(value);
    if (/^\d+$/.test(id) && !ids.includes(id)) ids.push(id);
  };
  addId(fallbackProductId);
  if (Array.isArray(infoCard?.colors)) {
    infoCard.colors.forEach(addId);
  }
  if (Array.isArray(infoCard?.full_colors)) {
    infoCard.full_colors.forEach((item) => addId(item?.nm_id || item?.id || item));
  }
  return ids;
}

function extractWildberriesVariableProps(infoCard) {
  const props = {};
  const addOption = (option) => {
    const name = trimBackgroundString(option?.name);
    const value = trimBackgroundString(option?.value);
    if (!name || !value || option?.is_variable !== true) return;
    props[name] = value;
  };
  if (Array.isArray(infoCard?.grouped_options)) {
    infoCard.grouped_options.forEach((group) => {
      if (Array.isArray(group?.options)) group.options.forEach(addOption);
    });
  }
  if (Array.isArray(infoCard?.options)) {
    infoCard.options.forEach(addOption);
  }
  return props;
}

function classifyWildberriesBackgroundCardFailure(error, status = 0) {
  if (status === 403 || status === 498) return 'blocked';
  if (status === 429) return 'rate_limited';
  if (status === 408) return 'timeout';
  if (status) return 'http_error';
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError' || /timed?\s*out|timeout/i.test(error?.message || '')) return 'timeout';
  return 'network';
}

async function requestWildberriesBackgroundCardProducts(productIds, context = createWildberriesRequestContext()) {
  const ids = [...new Set((Array.isArray(productIds) ? productIds : [productIds])
    .map(normalizeWildberriesBackgroundId).filter(Boolean))].slice(0, 80);
  if (!ids.length) return { products: [], errorCode: '', httpStatus: 0 };
  const url = `https://card.wb.ru/cards/v4/detail?appType=1&curr=rub&dest=-1257786&spp=30&nm=${encodeURIComponent(ids.join(';'))}`;
  const response = await requestWildberriesJson(url, WILDBERRIES_CARD_API_TIMEOUT_MS, context, {
    cache: 'no-store', credentials: 'include', referrer: 'https://www.wildberries.ru/',
    referrerPolicy: 'strict-origin-when-cross-origin',
  });
  return { products: Array.isArray(response.payload?.products)
    ? response.payload.products.filter((p) => ids.includes(normalizeWildberriesBackgroundId(p?.id))) : [],
    httpStatus: response.httpStatus,
    errorCode: response.errorCode || (Array.isArray(response.payload?.products) ? '' : 'invalid_response') };
}


function readWildberriesOptionalNumber(values, options = {}) {
  const allowZero = options.allowZero === true;
  for (const value of Array.isArray(values) ? values : [values]) {
    if (value === null || value === undefined || value === '') continue;
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) continue;
    if (parsed > 0 || (allowZero && parsed === 0)) return parsed;
  }
  return null;
}

function readWildberriesDisplayPriceRub(product) {
  const sizes = Array.isArray(product?.sizes) ? product.sizes : [];
  for (const size of sizes) {
    const rawPrice = readWildberriesOptionalNumber([
      size?.price?.product,
      size?.price?.total,
      size?.price?.basic,
    ]);
    if (rawPrice !== null) {
      return normalizeWildberriesBackgroundApiMoney(rawPrice);
    }
  }
  const legacyPrice = readWildberriesOptionalNumber([product?.salePriceU, product?.priceU]);
  return legacyPrice === null ? null : normalizeWildberriesBackgroundApiMoney(legacyPrice);
}

function readWildberriesDisplayStock(product) {
  const declaredStock = readWildberriesOptionalNumber(product?.totalQuantity, { allowZero: true });
  if (declaredStock !== null) return Math.max(0, Math.trunc(declaredStock));

  let total = 0;
  let found = false;
  (Array.isArray(product?.sizes) ? product.sizes : []).forEach((size) => {
    (Array.isArray(size?.stocks) ? size.stocks : []).forEach((stock) => {
      const quantity = readWildberriesOptionalNumber(stock?.qty, { allowZero: true });
      if (quantity === null) return;
      found = true;
      total += Math.max(0, Math.trunc(quantity));
    });
  });
  return found ? total : null;
}

function normalizeWildberriesDisplayMetricItem(product) {
  const sku = normalizeWildberriesBackgroundId(product?.id ?? product?.nm_id);
  if (!sku) return null;

  const rating = readWildberriesOptionalNumber([
    product?.reviewRating,
    product?.nmReviewRating,
    product?.rating,
  ], { allowZero: true });
  const reviewCount = readWildberriesOptionalNumber([
    product?.nmFeedbacks,
    product?.feedbacks,
  ], { allowZero: true });

  return {
    sku,
    title: trimBackgroundString(product?.name),
    brand: trimBackgroundString(product?.brand),
    priceRub: readWildberriesDisplayPriceRub(product),
    stock: readWildberriesDisplayStock(product),
    rating,
    reviewCount: reviewCount === null ? null : Math.max(0, Math.trunc(reviewCount)),
    weightKg: readWildberriesOptionalNumber(product?.weight),
    matchId: readWildberriesOptionalNumber(product?.matchId, { allowZero: true }) || 0,
    supplierId: readWildberriesOptionalNumber(product?.supplierId, { allowZero: true }) || 0,
  };
}

function buildWildberriesExchangeRate(pricingContext) {
  const rateValue = Number(pricingContext?.rubToCnyRate);
  if (!Number.isFinite(rateValue) || rateValue <= 0) return null;
  return {
    baseCurrency: 'RUB',
    quoteCurrency: 'CNY',
    rateValue,
    effectiveDate: pricingContext?.effectiveDate || null,
    source: pricingContext?.exchangeRates?.RUB?.source || '',
  };
}

function refreshWildberriesExchangeRateInBackground(baseUrl, token, tabId) {
  if (!Number.isInteger(Number(tabId))) return;
  const startedAt = Date.now();
  void resolvePricingContextForCollection(baseUrl, token)
    .then((pricingContext) => {
      const exchangeRate = buildWildberriesExchangeRate(pricingContext);
      if (!exchangeRate) return;
      console.info('[WB Metrics] exchange rate refreshed:', {
        duration_ms: Date.now() - startedAt,
        effective_date: exchangeRate.effectiveDate,
      });
      return chrome.tabs.sendMessage(Number(tabId), {
        type: 'WILDBERRIES_EXCHANGE_RATE_PATCH',
        exchangeRate,
      });
    })
    .catch((error) => {
      console.warn('[WB Metrics] exchange rate refresh failed:', {
        code: trimBackgroundString(error?.code) || 'exchange_rate_unavailable',
        duration_ms: Date.now() - startedAt,
      });
    });
}

/**
 * 读取发起请求的 WB 标签页已经加载的商品数据，不额外请求 WB。
 * @param skus 已校验的商品 ID 列表
 * @param sender 扩展消息来源；只能读取来源标签页的主框架
 * @returns 商品结果；未加载页面脚本时保留旧接口兼容路径
 */
async function requestWildberriesDisplayProducts(skus, sender) {
  if (!Number.isInteger(sender?.tab?.id) || (sender.frameId ?? 0) !== 0) {
    return { products: [], errorCode: 'page_metrics_pending' };
  }
  try {
    const [execution] = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, frameIds: [0] }, world: 'MAIN',
      func: (ids) => {
        if (!/(^|\.)wildberries\.ru$/.test(window.location.hostname)) return null;
        return window.__goldminerWbMetricsPage?.read(ids) ?? null;
      },
      args: [skus],
    });
    if (Array.isArray(execution?.result)) {
      const products = execution.result.filter(product => skus.includes(String(product?.id)));
      return { products, errorCode: products.length ? '' : 'page_metrics_pending' };
    }
  } catch (_) {
    // 标签页关闭或跳转期间不回退请求旧接口，等待页面恢复。
    return { products: [], errorCode: 'page_metrics_pending' };
  }
  return requestWildberriesBackgroundCardProducts(skus);
}

/**
 * 认证后读取 WB 页面商品指标，并独立补充汇率。
 * @param request 商品 ID 与页面上下文
 * @param sender 发起消息的扩展标签页
 * @returns 指标、缺失商品列表或明确的读取失败状态
 */
async function handleGetWildberriesDisplayMetrics(request, sender) {
  const currentUrl = trimBackgroundString(request?.currentUrl || sender?.tab?.url);
  if (detectCollectPlatformFromUrl(currentUrl) !== 'wildberries') {
    return {
      success: false,
      code: 'invalid_platform',
      error: '仅支持从 Wildberries 页面读取商品指标',
    };
  }

  const skus = Array.from(new Set(
    (Array.isArray(request?.skus) ? request.skus : [])
      .map(normalizeWildberriesBackgroundId)
      .filter(Boolean),
  )).slice(0, WILDBERRIES_DISPLAY_METRICS_BATCH_LIMIT);
  if (skus.length === 0) {
    return {
      success: true,
      data: { items: [], missingSkus: [], exchangeRate: null },
    };
  }

  const baseUrl = await syncRuntimeBaseUrlFromContext(request, sender);
  const token = await checkLogin(baseUrl);
  if (!token) {
    return {
      success: false,
      code: 'erp_login_required',
      error: '请先登录黄金矿工 ERP',
    };
  }

  const [productsResult, pricingCacheResult] = await Promise.allSettled([
    requestWildberriesDisplayProducts(skus, sender),
    readPricingContextCache(),
  ]);
  if (productsResult.status !== 'fulfilled') {
    return {
      success: false,
      code: 'wildberries_metrics_failed',
      error: '读取 Wildberries 商品指标失败',
    };
  }
  if (productsResult.value.errorCode) {
    return {
      success: false,
      code: productsResult.value.errorCode,
      error: '读取 Wildberries 商品指标失败',
    };
  }

  const normalizedBySku = new Map(
    productsResult.value.products
      .map(normalizeWildberriesDisplayMetricItem)
      .filter(Boolean)
      .map((item) => [item.sku, item]),
  );
  const pricingContext = pricingCacheResult.status === 'fulfilled' ? pricingCacheResult.value : null;
  const exchangeRate = buildWildberriesExchangeRate(pricingContext);
  if (!pricingContext || !isPricingContextCacheFresh(pricingContext)) {
    setTimeout(() => {
      refreshWildberriesExchangeRateInBackground(baseUrl, token, sender?.tab?.id);
    }, 0);
  }
  return {
    success: true,
    data: {
      items: skus.map((sku) => normalizedBySku.get(sku)).filter(Boolean),
      missingSkus: skus.filter((sku) => !normalizedBySku.has(sku)),
      exchangeRate,
    },
  };
}

async function fetchWildberriesBackgroundInfoCardMap(productIds, existingEntries = [], routes = {}, context = createWildberriesRequestContext()) {
  const result = new Map(Array.isArray(existingEntries) ? existingEntries : []);
  const ids = Array.from(new Set(
    (Array.isArray(productIds) ? productIds : [productIds])
      .map(normalizeWildberriesBackgroundId)
      .filter((productId) => productId && !result.has(productId)),
  )).slice(0, 40);
  if (ids.length === 0) return result;

  let cursor = 0;
  const workerCount = Math.min(6, ids.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (cursor < ids.length) {
      const productId = ids[cursor];
      cursor += 1;
      const infoCard = await fetchWildberriesBackgroundInfoCard(productId, routes[productId], context);
      if (infoCard) result.set(productId, infoCard);
    }
  }));
  return result;
}

function buildWildberriesBackgroundApiProductFromInfoCard(infoCard) {
  const productId = normalizeWildberriesBackgroundId(infoCard?.nm_id);
  if (!productId) return null;
  const tableSizes = Array.isArray(infoCard?.sizes_table?.values)
    ? infoCard.sizes_table.values
    : [];
  const chartIds = Array.isArray(infoCard?.data?.chrt_ids)
    ? infoCard.data.chrt_ids
    : [];
  const sizes = (tableSizes.length > 0
    ? tableSizes.map((size) => ({
        optionId: size?.chrt_id,
        name: size?.tech_size,
      }))
    : chartIds.map((optionId) => ({ optionId, name: '' })));
  const variableProps = extractWildberriesVariableProps(infoCard);
  const colorName = trimBackgroundString(variableProps['Цвет'] || infoCard?.nm_colors_names);
  return {
    id: productId,
    name: trimBackgroundString(infoCard?.imt_name),
    brand: trimBackgroundString(infoCard?.selling?.brand_name),
    pics: Number(infoCard?.media?.photo_count) || 0,
    colors: colorName ? [{ name: colorName }] : [],
    sizes,
    __info_card_fallback: true,
  };
}

function buildWildberriesBackgroundSkusFromProduct(apiProduct, infoCard, startIndex = 0) {
  const productId = normalizeWildberriesBackgroundId(apiProduct?.id || infoCard?.nm_id);
  if (!productId) return [];
  const imageBasketNumber = infoCard?.__basket_host || infoCard?.__basket_number || null;
  const images = buildWildberriesBackgroundImageUrls(
    productId,
    apiProduct?.pics || infoCard?.media?.photo_count,
    imageBasketNumber,
  );
  const variableProps = extractWildberriesVariableProps(infoCard);
  const apiColorName = Array.isArray(apiProduct?.colors)
    ? Array.from(new Set(apiProduct.colors.map((color) => trimBackgroundString(color?.name)).filter(Boolean))).join('; ')
    : '';
  if (!trimBackgroundString(variableProps['Цвет']) && apiColorName) {
    variableProps['Цвет'] = apiColorName;
  }
  const rawSizes = Array.isArray(apiProduct?.sizes) && apiProduct.sizes.length > 0
    ? apiProduct.sizes
    : [{ optionId: infoCard?.data?.chrt_ids?.[0], name: infoCard?.data?.tech_size || '' }];

  return rawSizes.map((size, sizeIndex) => {
    const sizeName = trimBackgroundString(size?.name || size?.origName || infoCard?.data?.tech_size);
    const apiPrice = normalizeWildberriesBackgroundDisplayMoney(size?.__price_display_rub) ??
      normalizeWildberriesBackgroundApiMoney(
        size?.price?.product ??
        size?.price?.total ??
        size?.price?.basic,
      );
    const stock = Array.isArray(size?.stocks)
      ? size.stocks.reduce((sum, item) => sum + (Number(item?.qty) || 0), 0)
      : null;
    const props = {
      ...(Object.keys(variableProps).length > 0 ? variableProps : { Артикул: productId }),
      'Артикул WB': productId,
      ...(sizeName ? { Размер: sizeName } : {}),
    };
    const propPath = Object.entries(props).map(([label, value]) => `${label}:${value}`).join('; ');
    const optionId = normalizeWildberriesBackgroundId(size?.optionId || infoCard?.data?.chrt_ids?.[sizeIndex] || productId);
    return {
      source_sku_id: optionId || `${productId}-${sizeIndex + 1}`,
      sku_title: propPath || trimBackgroundString(apiProduct?.name || infoCard?.imt_name) || productId,
      prop_path: propPath || null,
      variant_props: props,
      price_display: apiPrice,
      price_after_coupon: null,
      stock,
      in_stock: stock === null ? null : stock > 0,
      sku_image: images[0] ? [images[0]] : null,
      main_gallery_images: images,
      sort_order: startIndex + sizeIndex,
    };
  });
}

async function enrichWildberriesPayloadFromBackgroundApi(payload) {
  if (!payload || payload.source_platform !== 'wildberries') return payload;
  const id = normalizeWildberriesBackgroundId(payload.raw_payload?.product_id)
    || parseWildberriesProductIdFromAnyUrl(payload.source_url);
  if (!id) return payload;
  const context = createWildberriesRequestContext();
  const started = Date.now();
  const routes = {};
  const addRoute = (productId, urls) => {
    const basket = extractWildberriesBackgroundHostFromUrls(productId, urls);
    if (basket) routes[productId] = basket;
  };
  addRoute(id, payload.main_images);
  const domIds = [...new Set([id, ...(payload.raw_payload?.related_product_ids || [])]
    .map(normalizeWildberriesBackgroundId).filter(Boolean))];
  for (const productId of domIds.slice(0, 40)) addRoute(productId, payload.raw_payload?.related_product_images?.[productId]);
  const primary = await fetchWildberriesBackgroundInfoCard(id, routes[id], context);
  const allIds = [...new Set([id, ...domIds, ...extractWildberriesRelatedProductIds(primary, id)])];
  const ids = allIds.slice(0, 40);
  const response = await requestWildberriesBackgroundCardProducts(ids, context);
  const cards = await fetchWildberriesBackgroundInfoCardMap(ids, primary ? [[id, primary]] : [], routes, context);
  const apiById = new Map(response.products.map((p) => [String(p.id), p]));
  const skus = [];
  let fallbackCount = 0;
  for (const productId of ids) {
    const info = cards.get(productId);
    const api = apiById.get(productId);
    const fallback = info ? buildWildberriesBackgroundApiProductFromInfoCard(info) : null;
    if (!api && fallback) fallbackCount += 1;
    const product = api || fallback;
    const ownDom = (payload.skus || []).filter((sku) => {
      const parent = sku.variant_props?.['Артикул WB'];
      return parent ? String(parent) === productId : productId === id;
    });
    if (!product) { if (productId === id) skus.push(...ownDom); continue; }
    const route = info || (routes[productId] ? { nm_id: productId, __basket_host: routes[productId] } : null);
    const sizes = Array.isArray(api?.sizes) ? [...api.sizes] : [];
    for (const size of fallback?.sizes || []) {
      if (!sizes.some((existing) => String(existing.optionId) === String(size.optionId))) sizes.push(size);
    }
    const built = buildWildberriesBackgroundSkusFromProduct({ ...product, sizes }, route, skus.length);
    for (const sku of built) {
      const dom = ownDom.find((row) => String(row.source_sku_id) === sku.source_sku_id || (row.variant_props?.['Размер'] && row.variant_props['Размер'] === sku.variant_props['Размер']));
      if (dom) {
        if (sku.price_display === null) sku.price_display = normalizeWildberriesBackgroundDisplayMoney(dom.price_display);
        if (sku.stock === null && dom.stock != null) sku.stock = dom.stock;
        if (sku.in_stock === null && typeof dom.in_stock === 'boolean') sku.in_stock = dom.in_stock;
        if (!sku.main_gallery_images.length) { sku.main_gallery_images = dom.main_gallery_images || []; sku.sku_image = dom.sku_image; }
      }
      skus.push(sku);
    }
    if (!built.length) skus.push(...ownDom);
  }
  const usable = skus.filter(GoldMinerCollectionContract.isUsableWildberriesSku);
  const generated = primary ? buildWildberriesBackgroundImageUrls(id, primary.media?.photo_count, primary.__basket_host) : [];
  const mainImages = Array.isArray(payload.main_images) && payload.main_images.length ? payload.main_images : generated;
  const mainApi = apiById.get(id);
  const title = trimBackgroundString(primary?.imt_name) || trimBackgroundString(mainApi?.name) || payload.source_title;
  const result = {
    ...payload, source_title: title, main_images: mainImages,
    description_images: payload.description_images?.length ? payload.description_images : generated.slice(1),
    skus: usable,
    price_display: readWildberriesDisplayPriceRub(mainApi) ?? normalizeWildberriesBackgroundDisplayMoney(payload.price_display),
    raw_params: { ...payload.raw_params, ...(primary?.description ? { Описание: primary.description } : {}) },
    raw_payload: { ...payload.raw_payload, api_found: response.products.length > 0,
      related_product_ids: ids, related_product_count: allIds.length,
      related_sku_count: usable.length, card_api_product_count: response.products.length,
      info_card_fallback_product_count: fallbackCount, info_card_found: Boolean(primary), background_api_enriched: true,
      collection_diagnostics: { card_api_status: response.httpStatus, card_api_error: response.errorCode,
        info_card_failures: context.failures, elapsed_ms: Date.now() - started },
    },
  };
  result.raw_payload.collection_summary = GoldMinerCollectionContract.summarizeWildberriesCollection(result);
  console.info('[WB collection]', result.raw_payload.collection_diagnostics, result.raw_payload.collection_summary);
  return result;
}

/** 抓取并同步指定平台；提交前复核执行与账号，保存超时按结果未知处理。 */
async function executeScrapeTask(tabId, token, sendResponse, options = {}) {
    const { closeTabAfterDone = false, requestedUrl = '' } = options;
    const execution = options.execution;
    execution?.assertActive();
    const marketplacePlatforms = normalizeMarketplacePlatforms(options.marketplacePlatforms);
    const baseUrl = await resolveWebBaseUrl(options?.baseUrl);
    const environmentGeneration = Number.isInteger(options?.environmentGeneration)
      ? options.environmentGeneration
      : runtimeEnvironmentGeneration;

    try {
        const tabSnapshot = await assertCollectSiteLoggedIn(tabId, requestedUrl);
        const collectionRouting = typeof GoldMinerCollectionContract !== 'undefined'
          && typeof GoldMinerCollectionContract.resolveCollectionRouting === 'function'
          ? GoldMinerCollectionContract.resolveCollectionRouting(tabSnapshot?.currentUrl || '', requestedUrl)
          : null;
        const collectPlatform = collectionRouting?.resolvedPlatform || detectCollectPlatformFromUrl(tabSnapshot?.currentUrl || requestedUrl);
        if (collectPlatform === 'wildberries') {
          const readiness = await waitForWildberriesProductPageReady(
            tabId,
            requestedUrl || tabSnapshot?.currentUrl || '',
          );
          if (!readiness.success) {
            console.warn('[Extension] Wildberries DOM readiness timed out; continuing with API fallback:', {
              requested_url: requestedUrl || '',
              current_url: tabSnapshot?.currentUrl || '',
              elapsed_ms: readiness.elapsedMs,
              snapshot: readiness.snapshot || null,
            });
          }
        }
        const pricingContext = collectPlatform === 'ozon' || collectPlatform === 'amazon'
          ? await resolvePricingContextForCollection(baseUrl, token)
          : null;
        const ozonRubToCnyRate = collectPlatform === 'ozon'
          ? pricingContext?.rubToCnyRate
          : null;
        if (collectPlatform === 'ozon') {
          await injectOzonRequestScript(tabId);
        }
        execution?.assertActive();
        const scrapeResult = await chrome.scripting.executeScript({
          target: { tabId },
          world: collectPlatform === 'ozon' ? 'ISOLATED' : 'MAIN',
          func: scrapePageData,
          args: [{
            platformDomainRules: GoldMinerCollectionContract.getPlatformDomainRules(),
            executionDeadline: execution?.deadline || null,
            ozonPriority: closeTabAfterDone ? 20 : 0,
            siteAuthSignals: await readSiteAuthenticationSignalsInTab(tabId),
            requestedUrl: requestedUrl || tabSnapshot?.currentUrl || '',
            finalUrl: tabSnapshot?.currentUrl || '',
            requestedPlatform: collectionRouting?.requestedPlatform || detectCollectPlatformFromUrl(requestedUrl),
            resolvedPlatform: collectPlatform,
            ozonRubToCnyRate,
            exchangeRates: pricingContext?.exchangeRates || null,
          }],
        });

        execution?.assertActive();
        const data = scrapeResult?.[0]?.result;
        if (data?.collect_guard?.code) {
          console.warn('[Extension] collect guard blocked payload:', {
            code: data.collect_guard.code,
            message: data.collect_guard.message,
            details: data.collect_guard.details && typeof data.collect_guard.details === 'object'
              ? data.collect_guard.details
              : null,
            source_url: data?.source_url || '',
            source_platform: data?.source_platform || '',
            collect_debug: Array.isArray(data?.collect_debug) ? data.collect_debug.slice(-5) : [],
          });
          throw createCollectError(
            data.collect_guard.message || getSiteLoginRequiredMessage(detectCollectPlatformFromUrl(data?.source_url)),
            data.collect_guard.code,
            data.collect_guard.details && typeof data.collect_guard.details === 'object'
              ? data.collect_guard.details
              : null,
          );
        }
        if (!data || !data.source_title || !data.source_platform) {
          console.warn('[Extension] empty scrape payload summary:', {
            current_url: tabSnapshot?.currentUrl || '',
            result_exists: Boolean(data),
            source_title: data?.source_title || '',
            source_platform: data?.source_platform || '',
            source_url: data?.source_url || '',
            collect_debug: Array.isArray(data?.collect_debug) ? data.collect_debug.slice(-8) : [],
          });
          throw createCollectError('采集结果为空', 'empty_payload');
        }

        const runtimeMetadata = data?.runtime_metadata && typeof data.runtime_metadata === 'object'
          ? data.runtime_metadata
          : null;
        let syncedPayload = { ...data };
        delete syncedPayload.runtime_metadata;

        if (syncedPayload.source_platform === 'ozon') {
          execution?.assertActive();
          await enrichOzonSizeWeightForCollection(syncedPayload, baseUrl, token);
          execution?.assertActive();

          const sourceSkuId =
            trimBackgroundString(syncedPayload.source_sku_id) ||
            trimBackgroundString(syncedPayload?.skus?.[0]?.source_sku_id);
          if (sourceSkuId) {
            let metricsItem = (await getCachedOzonDisplayMetricsItems([sourceSkuId]))[0] || null;
            if (!metricsItem) {
              try {
                const cachedServerItems = await fetchOzonDisplayMetricsFromServer(
                  baseUrl,
                  token,
                  [sourceSkuId],
                  'detail',
                );
                metricsItem = Array.isArray(cachedServerItems) ? cachedServerItems[0] || null : null;
              } catch (_) {
                metricsItem = null;
              }
            }

            if (metricsItem) {
              syncedPayload.raw_payload = {
                ...(syncedPayload.raw_payload && typeof syncedPayload.raw_payload === 'object' ? syncedPayload.raw_payload : {}),
                ozon_original_product_info: buildOzonOriginalProductInfoPayloadFromMetricsItem(metricsItem, sourceSkuId),
              };
            }
          }
        }

        execution?.assertActive();
        if (syncedPayload.source_platform === 'wildberries') {
          syncedPayload = await enrichWildberriesPayloadFromBackgroundApi(syncedPayload);

        }

        execution?.assertActive();
        if (Array.isArray(syncedPayload.videos) && syncedPayload.videos.length > 0) {
          try {
            const videoFilter = await filterCollectedVideosBySize(syncedPayload.videos);
            if (videoFilter.dropped.length > 0) {
              syncedPayload.videos = videoFilter.kept;
              console.warn('[Extension] 采集视频超过 20MB 已跳过:', {
                dropped_count: videoFilter.dropped.length,
                kept_count: videoFilter.kept.length,
                dropped: videoFilter.dropped.map((item) => ({
                  url: trimBackgroundString(item.video?.video_url || item.video?.videoUrl),
                  size_bytes: item.sizeBytes,
                })),
                source_url: syncedPayload.source_url || '',
              });
            }
          } catch (videoFilterError) {
            console.warn('[Extension] 采集视频大小校验失败，保留全部视频:', videoFilterError);
          }
        }

        const payloadGuard = getCollectedPayloadGuard(syncedPayload, tabSnapshot?.currentUrl || '');
        const imageCounts = getCollectedImageCounts(syncedPayload);
        if (payloadGuard) {
          console.warn('[Extension] submission blocked by collected payload contract:', {
            requested_platform: collectionRouting?.requestedPlatform || null,
            resolved_platform: syncedPayload?.source_platform || collectionRouting?.resolvedPlatform || null,
            requested_url: requestedUrl || null,
            final_url: tabSnapshot?.currentUrl || null,
            main_image_count: imageCounts.mainImageCount,
            sku_image_count: imageCounts.skuImageCount,
            detail_image_count: imageCounts.detailImageCount,
            submission_block_reason: payloadGuard.code,
          });
          throw createCollectError(payloadGuard.message, payloadGuard.code, {
            ...imageCounts,
            submission_block_reason: payloadGuard.code,
            submission_block_details: payloadGuard.details || null,
            ...(payloadGuard.code === 'missing_product_images' && syncedPayload.source_platform === '1688'
              ? { collect_debug: compactCollectDebugEntries(syncedPayload.collect_debug)
                .filter(entry => /^(1688_(main_image_sources|description_probe)|main_images_|description_images_)/.test(entry.type)) }
              : {}),
          });
        }
        syncedPayload.collect_debug = compactCollectDebugEntries([
          ...(Array.isArray(syncedPayload.collect_debug) ? syncedPayload.collect_debug : []),
          {
            type: 'collection_submission_summary',
            details: {
              requested_platform: collectionRouting?.requestedPlatform || null,
              resolved_platform: syncedPayload.source_platform || collectionRouting?.resolvedPlatform || null,
              requested_url: requestedUrl || null,
              final_url: tabSnapshot?.currentUrl || null,
              main_image_count: imageCounts.mainImageCount,
              sku_image_count: imageCounts.skuImageCount,
              detail_image_count: imageCounts.detailImageCount,
              submission_block_reason: null,
            },
          },
        ]);

        execution?.assertActive();
        if (environmentGeneration !== runtimeEnvironmentGeneration) {
          throw createCollectError(
            '插件运行环境已切换，请重新发起采集',
            'runtime_environment_changed',
          );
        }
        const activeBaseUrl = await getRuntimeWebBaseUrl();
        if (activeBaseUrl !== baseUrl) {
          throw createCollectError(
            '插件运行环境已切换，请重新发起采集',
            'runtime_environment_changed',
          );
        }
        execution?.assertActive();
        if (options.previewOnly === true) {
          sendResponse({status: 'success', data: syncedPayload, synced: false});
          return;
        }
        const apiProductsUrl = await buildApiProductsUrl(baseUrl);
        const postSyncedPayload = async (marketplacePlatform, accessToken, hasRetried = false) => {
          execution?.assertActive();
          const currentSession = await getStoredPluginSession();
          if (execution && fineCollectionUserId({ user: currentSession.userInfo }) !== execution.userId) {
            throw createCollectError('账号已变化，请重新采集', 'runtime_environment_changed');
          }
          const headers = await buildExtensionRequestHeaders({
            'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}`,
          });
          execution?.assertActive();
          const timeoutSignal = AbortSignal.timeout(Math.max(1, Math.min(60_000, (execution?.deadline || Date.now() + 60_000) - Date.now())));
          const signal = execution ? AbortSignal.any([execution.signal, timeoutSignal]) : timeoutSignal;
          execution?.submitted.add(marketplacePlatform);
          try {
            const apiResponse = await fetch(apiProductsUrl, {
              method: 'POST', headers, signal,
              body: JSON.stringify({ ...syncedPayload, marketplace_platform: marketplacePlatform }),
            });
            execution?.assertActive();
            await syncRuntimeHeadersFromResponse(apiResponse);
            if (!apiResponse.ok) {
              const failedBody = await apiResponse.json().catch(() => null);
              execution?.assertActive();
              // 4xx 是确定拒绝；服务端异常可能发生在商品已创建之后。
              if (apiResponse.status < 500) execution?.submitted.delete(marketplacePlatform);
              const detail = failedBody?.error || failedBody?.message || '';
              if (['SYSTEM_ACCESS_DISABLED', 'SYSTEM_ACCESS_EXPIRED'].includes(failedBody?.code)) {
                throw createCollectError(detail || '会员不可用', failedBody.code, { marketplace_platform: marketplacePlatform });
              }
              if (!hasRetried && (apiResponse.status === 401 || apiResponse.status === 403)) {
                const recovered = await recoverPluginSessionAfterAuthFailure(baseUrl);
                execution?.assertActive();
                if (recovered.ok && recovered.accessToken) return postSyncedPayload(marketplacePlatform, recovered.accessToken, true);
                throw createCollectError(recovered.error || '请重新登录', recovered.requiresReauth ? 'erp_login_required' : 'sync_failed');
              }
              throw createCollectError(`同步失败(${apiResponse.status}) ${detail}`.trim(), 'sync_failed');
            }
            const apiData = await apiResponse.json();
            execution?.assertActive();
            if (!apiData?.success) throw createCollectError('保存未确认', 'sync_failed');
            if (execution) execution.results[marketplacePlatform] = {
              status: 'success', server_id: apiData?.data?.id || null,
              external_product_id: apiData?.data?.external_product_id || null,
            };
            return apiData;
          } catch (error) {
            const unknown = execution?.submitted.has(marketplacePlatform) && !execution?.results[marketplacePlatform];
            const failure = unknown ? createCollectError('保存结果待核对，请先检查采集箱', 'save_result_unknown') : error;
            if (execution && !execution.ended) execution.results[marketplacePlatform] = {
              status: 'error', code: trimBackgroundString(failure?.code) || 'sync_failed', message: failure?.message || '同步失败',
            };
            throw failure;
          }
        };

        const settledSyncResults = await Promise.allSettled(
          marketplacePlatforms.map(async (marketplacePlatform) => ({
            marketplacePlatform,
            apiData: await postSyncedPayload(marketplacePlatform, token),
          })),
        );
        execution?.assertActive();
        const successfulSyncs = settledSyncResults.flatMap((result) =>
          result.status === 'fulfilled' ? [result.value] : [],
        );
        const resultByMarketplace = {};
        settledSyncResults.forEach((result, index) => {
          const marketplacePlatform = marketplacePlatforms[index];
          if (result.status === 'fulfilled') {
            resultByMarketplace[marketplacePlatform] = {
              status: 'success',
              server_id: result.value.apiData?.data?.id || null,
              external_product_id: result.value.apiData?.data?.external_product_id || null,
            };
            return;
          }
          resultByMarketplace[marketplacePlatform] = {
            status: 'error',
            code: trimBackgroundString(result.reason?.code) || 'sync_failed',
            message: result.reason?.message || '同步失败',
          };
        });
        if (successfulSyncs.length === 0) {
          const firstFailure = settledSyncResults.find((result) => result.status === 'rejected');
          const error = firstFailure?.reason || createCollectError('同步失败', 'sync_failed');
          error.metadata = { ...error.metadata, results: resultByMarketplace };
          throw error;
        }
        const firstSuccessfulSync = successfulSyncs[0];
        const firstApiData = firstSuccessfulSync.apiData;
        sendResponse({
          status: 'success',
          data: syncedPayload,
          synced: true,
          results: resultByMarketplace,
          server_id: firstApiData?.data?.id || null,
          external_product_id: firstApiData?.data?.external_product_id || null,
        });

        const enrichmentTargets = Array.isArray(runtimeMetadata?.ozon_gallery_enrichment_targets)
          ? runtimeMetadata.ozon_gallery_enrichment_targets
          : [];
        if (syncedPayload.source_platform === 'ozon' && enrichmentTargets.length > 0) {
          successfulSyncs.forEach(({ apiData }) => {
            const serverId = apiData?.data?.id;
            const skuRecords = Array.isArray(apiData?.data?.sku_records) ? apiData.data.sku_records : [];
            const skuIdBySourceSkuId = new Map(
              skuRecords
                .map((item) => ({
                  skuId: trimBackgroundString(item?.id),
                  sourceSkuId: trimBackgroundString(item?.source_sku_id),
                }))
                .filter((item) => item.skuId && item.sourceSkuId)
                .map((item) => [item.sourceSkuId, item.skuId]),
            );
            const normalizedEnrichmentTargets = enrichmentTargets
              .map((target) => {
                const sourceSkuId = trimBackgroundString(target?.source_sku_id);
                const skuId = skuIdBySourceSkuId.get(sourceSkuId);
                if (!sourceSkuId || !skuId) return null;
                return {
                  skuId,
                  sourceSkuId,
                  variantUrl: trimBackgroundString(target?.variant_url),
                  currentSkuImageUrl: trimBackgroundString(target?.current_sku_image_url),
                  priority: Number.isFinite(Number(target?.priority)) ? Number(target.priority) : 99,
                };
              })
              .filter(Boolean);
            if (typeof serverId === 'string' && normalizedEnrichmentTargets.length > 0) {
              void enqueueOzonGalleryEnrichmentTask({
                productId: serverId,
                requestedUrl: trimBackgroundString(runtimeMetadata?.requested_ozon_url) || trimBackgroundString(syncedPayload.source_url),
                baseUrl,
                userId: execution?.userId,
                targets: normalizedEnrichmentTargets,
              });
            }
          });
        }
    } catch (error) {
        console.error('❌ 采集任务失败:', {
          code: trimBackgroundString(error?.code),
          message: error?.message || String(error || ''),
          metadata: error?.metadata && typeof error.metadata === 'object' ? error.metadata : null,
          raw: error,
        });
        const normalizedError = normalizeCollectRuntimeError(
          error,
          detectCollectPlatformFromUrl(
            await chrome.tabs.get(tabId).then((tab) => tab?.url || '').catch(() => requestedUrl || '')
          )
        );
        sendResponse({
          status: 'error',
          code: normalizedError.code,
          message: normalizedError.message,
          details: normalizedError.metadata || null,
        });
    } finally {
        if (closeTabAfterDone) {
          await closeTabSafely(tabId);
        }
    }
}

// ============================================================================
// 🔥 核心采集逻辑 (增加随机性)
// ============================================================================
async function scrapePageData(options = {}) {
  // 页面脚本也遵守后台截止时间；用户详情页不会被关闭，超时后停止后续网络请求。
  const executionDeadline = Number(options.executionDeadline) || Infinity;
  const executionSignal = Number.isFinite(executionDeadline)
    ? AbortSignal.timeout(Math.max(1, executionDeadline - Date.now())) : null;
  const assertScrapeActive = () => {
    if (executionSignal?.aborted || Date.now() >= executionDeadline) throw new Error('采集任务超时');
  };
  /**
   * 采集请求共用任务截止时间，OZON 标签页里的请求由限速模块按目标主机分流。
   * @param {string|URL} input 目标地址。
   * @param {RequestInit} [init] 请求参数与可选取消信号。
   * @returns {Promise<Response>} 标签页收到的响应。
   */
  const fetch = (input, init = {}) => {
    assertScrapeActive();
    const request = { ...init, ...(executionSignal ? {
      signal: init.signal ? AbortSignal.any([init.signal, executionSignal]) : executionSignal,
    } : {}) };
    const budget = globalThis.GoldMinerOzonSellerRequestLimiter;
    if (budget) return budget.fetchOzon(input, request, priority);
    return globalThis.fetch(input, request);
  };
  const siteAuthSignals = options.siteAuthSignals || {};
  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const OZON_PRICE_CURRENCY = 'RUB';
  const OZON_CONVERTED_CURRENCY = 'CNY';
  const mode = typeof options?.mode === 'string' ? options.mode : 'collect_product';
  const priority = options.ozonPriority ?? 20;
  const requestedUrl = typeof options?.requestedUrl === 'string' ? options.requestedUrl : '';
  const injectedFinalUrl = typeof options?.finalUrl === 'string' ? options.finalUrl : '';
  const injectedRequestedPlatform = typeof options?.requestedPlatform === 'string' ? options.requestedPlatform : '';
  const injectedResolvedPlatform = typeof options?.resolvedPlatform === 'string' ? options.resolvedPlatform : '';
  const platformDomainRules = Array.isArray(options.platformDomainRules) ? options.platformDomainRules : [];
  const enrichmentTargets = Array.isArray(options?.enrichmentTargets) ? options.enrichmentTargets : [];
  const injectedOzonRubToCnyRate =
    typeof options?.ozonRubToCnyRate === 'number' && Number.isFinite(options.ozonRubToCnyRate) && options.ozonRubToCnyRate > 0
      ? options.ozonRubToCnyRate
      : null;
  const injectedExchangeRates =
    options?.exchangeRates && typeof options.exchangeRates === 'object'
      ? options.exchangeRates
      : {};
  
  async function waitFor(predicate, timeout = 3000) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
          if (predicate()) return true;
          await sleep(100);
      }
      return false;
  }

  function trimLocalString(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  async function mapWithConcurrency(items, concurrency, mapper) {
    if (!Array.isArray(items) || items.length === 0) {
      return [];
    }

    const workerCount = Math.max(1, Math.min(Math.trunc(concurrency) || 1, items.length));
    const results = new Array(items.length);
    let nextIndex = 0;

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (true) {
          const currentIndex = nextIndex;
          nextIndex += 1;
          if (currentIndex >= items.length) {
            break;
          }
          assertScrapeActive();
          results[currentIndex] = await mapper(items[currentIndex], currentIndex);
        }
      }),
    );

    return results;
  }

  async function fetchWithTimeout(input, init = {}, timeoutMs = 0) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      return await fetch(input, init);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(input, {
        ...init,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  // ==================== 图片尺寸过滤辅助函数 ====================

  /**
   * 直接加载单张图片并读取尺寸，使用独立超时。
   * @param {string} url - 图片地址
   * @param {object} [options] 可覆盖默认的 3 秒超时。
   * @returns {Promise<{width: number, height: number}|null>} - 尺寸信息，超时或失败返回null
   */
  async function getImageDimensions(url, options = {}) {
    const timeoutMs = Number.isFinite(options?.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : 3000;
    return new Promise((resolve) => {
      const img = new Image();

      // 设置超时
      const timeout = setTimeout(() => {
        console.warn(`[图片过滤] ⚠️ 超时（${timeoutMs}ms），丢弃: ${url}`);
        resolve(null);
      }, timeoutMs);

      img.onload = () => {
        clearTimeout(timeout);
        const width = img.naturalWidth;
        const height = img.naturalHeight;
        resolve({ width, height });
      };

      img.onerror = () => {
        clearTimeout(timeout);
        console.warn(`[图片过滤] ❌ 加载失败，丢弃: ${url}`);
        resolve(null);
      };

      // 开始加载图片
      img.src = url;
    });
  }

  async function inspectImagesBySize(urls, options = {}) {
    const results = [];
    const CONCURRENCY = Number.isFinite(options?.concurrency) && options.concurrency > 0
      ? options.concurrency
      : 5;
    const timeoutMs = Number.isFinite(options?.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : 3000;

    for (let i = 0; i < urls.length; i += CONCURRENCY) {
      const batch = urls.slice(i, i + CONCURRENCY);
      const batchResults = await Promise.all(batch.map(async (url) => {
        const dimensions = await getImageDimensions(url, { timeoutMs });
        if (!dimensions) {
          return {
            url,
            ok: false,
            width: null,
            height: null,
            reason: '加载超时或失败',
          };
        }

        return {
          url,
          ok: true,
          width: dimensions.width,
          height: dimensions.height,
          reason: null,
        };
      }));

      results.push(...batchResults);
    }

    return results;
  }

  /**
   * 并发过滤多张图片的尺寸（5张并发）
   * @param {string[]} urls - 图片URL数组
   * @param {number} minWidth - 最小宽度
   * @param {number} minHeight - 最小高度
   * @param {number} maxWidth - 最大宽度
   * @param {number} maxHeight - 最大高度
   * @returns {Promise<{valid: string[], filtered: Array<{url: string, reason: string}>}>}
   */
  async function filterImagesBySize(urls, minWidth, minHeight, maxWidth, maxHeight, options = {}) {
    const valid = [];
    const filtered = [];
    const inspections = await inspectImagesBySize(urls, options);

    for (const inspection of inspections) {
      if (!inspection.ok) {
        filtered.push({ url: inspection.url, reason: inspection.reason });
        continue;
      }

      const width = inspection.width;
      const height = inspection.height;
      if (width < minWidth || height < minHeight) {
        filtered.push({ url: inspection.url, reason: `尺寸过小: ${width}x${height} < ${minWidth}x${minHeight}` });
        continue;
      }

      if (width > maxWidth || height > maxHeight) {
        filtered.push({ url: inspection.url, reason: `尺寸过大: ${width}x${height} > ${maxWidth}x${maxHeight}` });
        continue;
      }

      valid.push(inspection.url);
    }

    return { valid, filtered };
  }

  function normalizeImageUrl(src) {
    if (!src) return '';
    let normalized = String(src).trim();
    if (!normalized) return '';
    if (normalized.startsWith('//')) normalized = 'https:' + normalized;
    return normalized;
  }

  function resolveUrlWithBase(src, baseUrl = window.location.href) {
    if (!src) return '';
    const normalized = normalizeImageUrl(src);
    if (!normalized) return '';
    try {
      return new URL(normalized, baseUrl || window.location.href).toString();
    } catch (_) {
      return normalized;
    }
  }

  function getOzonCanonicalImageInfo(url) {
    const normalized = normalizeImageUrl(url);
    if (!normalized) return null;

    try {
      const parsed = new URL(normalized, window.location.href);
      const host = parsed.hostname.toLowerCase();
      const originalPathname = parsed.pathname.replace(/\/+/g, '/');
      const hasOzonHost =
        host.includes('ozonstatic.') ||
        host.includes('ozone.ru') ||
        host.includes('ozon.ru');
      const hasOzonImagePath = /\/(?:s3\/)?multimedia(?:-|\/)/i.test(originalPathname);
      if (!hasOzonHost || !hasOzonImagePath) {
        return null;
      }

      const normalizedPathname = originalPathname
        .replace(/\/(?:wc|c)\d+(?=\/)/gi, '')
        .replace(/\/+/g, '/');
      const searchParams = new URLSearchParams(parsed.search);
      ['width', 'height', 'w', 'h', 'size', 'quality', 'q', 'name', 'scale', 'format'].forEach((key) => {
        searchParams.delete(key);
      });
      const search = searchParams.toString();

      return {
        canonicalUrl: `${parsed.protocol}//${host}${normalizedPathname}${search ? `?${search}` : ''}`,
        dedupeKey: `ozon:${normalizedPathname.toLowerCase()}`,
        host,
        pathname: normalizedPathname.toLowerCase(),
      };
    } catch (_) {
      return null;
    }
  }

  function isStrictGifUrl(url) {
    if (!url) return false;
    try {
      const parsed = new URL(url, window.location.href);
      return parsed.pathname.toLowerCase().endsWith('.gif');
    } catch (_) {
      return url.split('?')[0].split('#')[0].toLowerCase().endsWith('.gif');
    }
  }

  function dedupeUrls(urls) {
    const seen = new Set();
    const output = [];
    for (const url of urls) {
      const clean = normalizePlatformImageUrl(url) || normalizeImageUrl(url);
      const dedupeKey = buildImageDedupeKey(clean);
      if (!clean || !dedupeKey || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      output.push(clean);
    }
    return output;
  }

  function buildImageDedupeKey(url) {
    if (!url) return '';
    const clean = normalizePlatformImageUrl(url) || normalizeImageUrl(url);
    if (!clean) return '';

    const ozonInfo = getOzonCanonicalImageInfo(clean);
    if (ozonInfo) {
      return ozonInfo.dedupeKey;
    }

    try {
      const parsed = new URL(clean, window.location.href);
      const host = parsed.hostname.toLowerCase();
      const path = parsed.pathname.replace(/\/+/g, '/').toLowerCase();

      // alicdn / 1688 图链接通常带大量变体参数，按 host + path 去重更稳定
      if (host.endsWith('alicdn.com') || host.endsWith('1688.com')) {
        return `${parsed.protocol}//${host}${path}`;
      }

      return `${parsed.protocol}//${host}${path}${parsed.search}`;
    } catch (_) {
      return clean.split('#')[0].trim().toLowerCase();
    }
  }

  function preFilterMainImages(urls, debugCollector) {
    const deduped = dedupeUrls(urls);
    const gifRemoved = [];
    const kept = deduped.filter((url) => {
      if (isStrictGifUrl(url)) {
        gifRemoved.push(url);
        return false;
      }
      return true;
    });

    if (gifRemoved.length > 0) {
      debugCollector.push({
        type: 'main_images_gif_removed',
        count: gifRemoved.length,
        details: gifRemoved
      });
    }

    return kept;
  }

  function preFilterDescriptionImages(urls, debugCollector) {
    const deduped = dedupeUrls(urls);
    const working = [...deduped];

    if (working.length > 1) {
      const last = working[working.length - 1];
      const prev = working[working.length - 2];
      const shouldRemoveLast =
        last === prev ||
        /assets\.alicdn|detail-shadow|detail-notice/i.test(last);

      if (shouldRemoveLast) {
        const removedLast = working.pop();
        debugCollector.push({
          type: 'description_last_image_removed',
          count: 1,
          details: [removedLast]
        });
      }
    }

    const gifRemoved = [];
    const kept = working.filter((url) => {
      if (isStrictGifUrl(url)) {
        gifRemoved.push(url);
        return false;
      }
      return true;
    });

    if (gifRemoved.length > 0) {
      debugCollector.push({
        type: 'description_images_gif_removed',
        count: gifRemoved.length,
        details: gifRemoved
      });
    }

    return kept;
  }

  function parseOfferIdFromUrl(url) {
    if (!url) return null;
    const raw = String(url);
    const candidates = [raw.replace(/&amp;/g, '&')];
    try {
      const decoded = decodeURIComponent(raw);
      if (decoded && !candidates.includes(decoded)) candidates.push(decoded);
    } catch (_) {
      // ignore decode failures
    }

    for (const text of candidates) {
      const queryMatch = text.match(/[?&]offerId=(\d+)/i);
      if (queryMatch) return queryMatch[1];

      const pathMatch = text.match(/\/offer\/(\d+)(?:\.html)?/i);
      if (pathMatch) return pathMatch[1];

      const reportMatch = text.match(/object_id@(\d+)/i);
      if (reportMatch) return reportMatch[1];
    }

    return null;
  }

  function build1688CanonicalUrl(offerId) {
    if (!offerId) return null;
    return `https://detail.1688.com/offer/${offerId}.html`;
  }

  function extractOzonSkuFromUrl(url) {
    if (!url) return null;
    const candidates = [String(url).replace(/&amp;/g, '&')];
    try {
      const decoded = decodeURIComponent(String(url));
      if (decoded && !candidates.includes(decoded)) {
        candidates.push(decoded);
      }
    } catch (_) {
      // ignore decode failures
    }

    for (const candidate of candidates) {
      const match = candidate.match(/\/product\/(?:[^/?#]+-)?(\d+)(?:\/|[?#]|$)/i);
      if (match) {
        return match[1];
      }
    }

    return null;
  }

  function buildOzonCanonicalUrl(url) {
    if (!url) return null;
    try {
      const parsed = new URL(String(url), window.location.href);
      if (!/\/product\/(?:[^/]+-)?\d+(?:\/|$)/i.test(parsed.pathname)) {
        return null;
      }
      const normalizedPath = parsed.pathname.replace(/\/+$/, '');
      return `${parsed.origin}${normalizedPath || parsed.pathname}/`;
    } catch (_) {
      return null;
    }
  }

  function isAmazonHostname(hostname) {
    const host = String(hostname || '').toLowerCase();
    return /(^|\.)amazon\.(com|co\.uk|de|fr|it|es|ca|com\.mx|com\.br|co\.jp)$/i.test(host);
  }

  function parseAmazonAsinFromUrl(url) {
    if (!url) return null;
    const text = String(url).replace(/&amp;/g, '&');
    const match = text.match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
    return match ? match[1].toUpperCase() : null;
  }

  function getAmazonMarketplaceCurrency(hostname) {
    const host = String(hostname || '').toLowerCase();
    if (host.endsWith('amazon.co.uk')) return 'GBP';
    if (host.endsWith('amazon.de') || host.endsWith('amazon.fr') || host.endsWith('amazon.it') || host.endsWith('amazon.es')) return 'EUR';
    if (host.endsWith('amazon.ca')) return 'CAD';
    if (host.endsWith('amazon.com.mx')) return 'MXN';
    if (host.endsWith('amazon.com.br')) return 'BRL';
    if (host.endsWith('amazon.co.jp')) return 'JPY';
    return 'USD';
  }

  function buildAmazonCanonicalUrl(url, fallbackAsin = '') {
    const asin = parseAmazonAsinFromUrl(url) || String(fallbackAsin || '').trim().toUpperCase();
    if (!asin) return null;
    try {
      const parsed = new URL(String(url || window.location.href), window.location.href);
      const host = isAmazonHostname(parsed.hostname) ? parsed.hostname : 'www.amazon.com';
      return `${parsed.protocol}//${host}/dp/${asin}`;
    } catch (_) {
      return `https://www.amazon.com/dp/${asin}`;
    }
  }

  function buildAmazonCanonicalUrlForAsin(asin, baseUrl = window.location.href) {
    const normalizedAsin = String(asin || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{10}$/.test(normalizedAsin)) return null;
    try {
      const parsed = new URL(String(baseUrl || window.location.href), window.location.href);
      const host = isAmazonHostname(parsed.hostname) ? parsed.hostname : 'www.amazon.com';
      return `${parsed.protocol}//${host}/dp/${normalizedAsin}`;
    } catch (_) {
      return `https://www.amazon.com/dp/${normalizedAsin}`;
    }
  }

  /**
   * 按当前页面真实主机名识别来源，保留既有后台路由和淘天请求地址回退。
   * @returns {string} 商品来源平台，无法识别时为 unknown。
   */
  function detectSourcePlatform() {
    const detect = (rawUrl) => {
      if (typeof rawUrl !== 'string' || !rawUrl.trim()) return 'unknown';
      try {
        const parsed = new URL(rawUrl, window.location.href);
        if (!['http:', 'https:'].includes(parsed.protocol)) return 'unknown';
        const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
        return platformDomainRules.find(rule => rule.domains.some(domain => host === domain || host.endsWith(`.${domain}`)))?.platform || 'unknown';
      } catch (_) {
        return 'unknown';
      }
    };
    const currentPlatform = detect(window.location.href);
    if (currentPlatform !== 'unknown') return currentPlatform;
    if (injectedResolvedPlatform && injectedResolvedPlatform !== 'unknown') return injectedResolvedPlatform;
    const requestedPlatform = detect(requestedUrl);
    return requestedPlatform === 'tmall' || requestedPlatform === 'taobao' ? requestedPlatform : 'unknown';
  }

  function firstNonEmpty(...values) {
    for (const value of values) {
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return null;
  }

  function normalizeNumericText(value) {
    if (value === undefined || value === null) return '';
    return String(value)
      .replace(/,/g, '')
      .replace(/[\u00a0\u2009\u202f]/g, ' ')
      .replace(/(\d)\s+(?=\d)/g, '$1')
      // 合并被空白拆开的金额小数，如 "0 .60" / "0\n.60"
      .replace(/(\d)\s*\.\s*(\d)/g, '$1.$2');
  }

  function parseNumber(value) {
    if (value === undefined || value === null) return null;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const text = normalizeNumericText(value);
    const match = text.match(/-?\d+(?:\.\d+)?/);
    if (!match) return null;
    const num = parseFloat(match[0]);
    return Number.isFinite(num) ? num : null;
  }

  function extractNumberList(value) {
    const text = normalizeNumericText(value);
    if (!text) return [];
    const matches = text.match(/-?\d+(?:\.\d+)?/g);
    if (!Array.isArray(matches) || matches.length === 0) return [];

    const numbers = [];
    matches.forEach((item) => {
      const parsed = Number(item);
      if (Number.isFinite(parsed)) numbers.push(parsed);
    });
    return numbers;
  }

  function minPositiveNumber(value) {
    const numbers = extractNumberList(value).filter((num) => typeof num === 'number' && Number.isFinite(num) && num > 0);
    if (numbers.length === 0) return null;
    return Math.min(...numbers);
  }

  function normalizePlatformImageUrl(url) {
    if (!url) return '';
    let clean = String(url).trim();
    if (!clean) return '';
    if (clean.startsWith('//')) clean = `https:${clean}`;
    const ozonInfo = getOzonCanonicalImageInfo(clean);
    if (ozonInfo) {
      clean = ozonInfo.canonicalUrl;
    }

    // 1688 常见后缀：.jpg_.webp / .jpg_b.jpg / .jpg_sum.jpg / .400x400.jpg
    clean = clean
      .replace(/\.(jpe?g|png|webp|gif)_.webp(?=($|[?#]))/i, '.$1')
      .replace(/\.(jpe?g|png|webp|gif)_b\.(jpe?g|png|webp|gif)(?=($|[?#]))/i, '.$1')
      .replace(/\.(jpe?g|png|webp|gif)_sum\.(jpe?g|png|webp|gif)(?=($|[?#]))/i, '.$1')
      .replace(/\.\d{2,5}x\d{2,5}\.(jpe?g|png|webp|gif)(?=($|[?#]))/i, '.$1');

    try {
      const parsed = new URL(clean, window.location.href);
      if (/^g\.search\d*\.alicdn\.com$/i.test(parsed.hostname)) {
        parsed.protocol = 'https:';
        parsed.hostname = 'img.alicdn.com';
        clean = parsed.toString();
      }
    } catch (_) {
      // keep the original URL if it cannot be parsed
    }

    return clean;
  }

  function decodeHtmlEntities(text) {
    if (text === undefined || text === null) return '';
    if (typeof text !== 'string') return String(text);
    const el = document.createElement('textarea');
    el.innerHTML = text;
    return el.value;
  }

  function normalizeSkuImageMapKey(value) {
    if (value === undefined || value === null) return '';
    return decodeHtmlEntities(String(value))
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function extractSpecValueCandidates(specAttrs) {
    if (!specAttrs) return [];
    const decoded = decodeHtmlEntities(String(specAttrs));
    const rawTokens = decoded
      .split(/>|＞|;|；/)
      .map((s) => s.trim())
      .filter(Boolean);

    const candidates = [];
    rawTokens.forEach((token) => {
      candidates.push(token);
      const colonMatch = token.match(/[:：]\s*(.+)$/);
      if (colonMatch && colonMatch[1]) {
        candidates.push(colonMatch[1].trim());
      }
    });

    const dedup = new Set();
    const output = [];
    candidates.forEach((item) => {
      const key = normalizeSkuImageMapKey(item);
      if (!key || dedup.has(key)) return;
      dedup.add(key);
      output.push(item);
    });
    return output;
  }

  function findSkuImageByLabelCandidates(labelCandidates, imageMaps) {
    if (!Array.isArray(labelCandidates) || labelCandidates.length === 0) return '';
    if (!Array.isArray(imageMaps) || imageMaps.length === 0) return '';

    for (const candidate of labelCandidates) {
      const key = normalizeSkuImageMapKey(candidate);
      if (!key) continue;
      for (const imageMap of imageMaps) {
        const mapped = imageMap && imageMap[key];
        if (mapped) return mapped;
      }
    }

    return '';
  }

  function extractPropPathTokens(value) {
    if (!value) return [];
    const text = decodeHtmlEntities(String(value)).replace(/[>|]/g, ';');
    const tokens = text
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s && s.includes(':'));

    const dedup = new Set();
    const output = [];
    tokens.forEach((token) => {
      const key = token.replace(/\s+/g, '');
      if (!key || dedup.has(key)) return;
      dedup.add(key);
      output.push(key);
    });
    return output;
  }

  function findSkuImageByPropPath(rawSku, propPathImageMap) {
    if (!rawSku || !propPathImageMap) return '';
    const propPathCandidates = [
      rawSku.specId,
      rawSku.propPath,
      rawSku.skuPath,
      rawSku.specAttr
    ];

    for (const candidate of propPathCandidates) {
      const tokens = extractPropPathTokens(candidate);
      for (const token of tokens) {
        const mapped = propPathImageMap[token];
        if (mapped) return mapped;
      }
    }

    return '';
  }

  function decode1688PackHtmlEntities(value) {
    if (value === undefined || value === null) return '';
    let text = String(value);
    for (let index = 0; index < 3; index += 1) {
      const decoded = decodeHtmlEntities(text);
      if (decoded === text) break;
      text = decoded;
    }
    return text;
  }

  function normalize1688PackMatchText(value) {
    if (value === undefined || value === null) return '';
    return decode1688PackHtmlEntities(value)
      .replace(/[\u00a0\u2009\u202f]/g, ' ')
      .replace(/\s+/g, '')
      .replace(/[>＞：:;；,，|｜/\\_\-【】\[\]（）()]/g, '')
      .trim()
      .toLowerCase();
  }

  const PACK_1688_METRIC_KEYS = ['length_mm', 'width_mm', 'height_mm', 'weight_g'];

  function parse1688PackPositiveInteger(value, multiplier = 1) {
    const parsed = parseNumber(value);
    if (parsed === null || !Number.isFinite(parsed) || parsed <= 0) return null;
    const normalized = Math.round(parsed * multiplier);
    return normalized > 0 ? normalized : null;
  }

  function is1688MetricPackHeader(headerText) {
    const compact = normalize1688PackMatchText(headerText);
    return (
      /^长(?:cm|厘米)?$/.test(compact) ||
      /^宽(?:cm|厘米)?$/.test(compact) ||
      /^高(?:cm|厘米)?$/.test(compact) ||
      /^重量(?:g|克)?$/.test(compact) ||
      /^体积(?:cm3|cm³|立方厘米)?$/.test(compact)
    );
  }

  function resolve1688PackMetricKey(headerText) {
    const compact = normalize1688PackMatchText(headerText);
    if (/^长(?:cm|厘米)?$/.test(compact)) return 'length_mm';
    if (/^宽(?:cm|厘米)?$/.test(compact)) return 'width_mm';
    if (/^高(?:cm|厘米)?$/.test(compact)) return 'height_mm';
    if (/^重量(?:g|克)?$/.test(compact)) return 'weight_g';
    return null;
  }

  function build1688PackPayloadSignature(payload) {
    return PACK_1688_METRIC_KEYS
      .filter((key) => typeof payload?.[key] === 'number' && Number.isFinite(payload[key]) && payload[key] > 0)
      .map((key) => `${key}:${payload[key]}`)
      .join('|');
  }

  function build1688PackDimensionSignature(dimensions) {
    return (Array.isArray(dimensions) ? dimensions : [])
      .map((dimension) => `${normalize1688PackMatchText(dimension?.header)}:${normalize1688PackMatchText(dimension?.value)}`)
      .filter(Boolean)
      .sort()
      .join('|');
  }

  function normalize1688PackDimension(header, value) {
    const headerText = header === undefined || header === null ? '' : String(header).trim();
    const valueText = value === undefined || value === null ? '' : String(value).trim();
    if (!valueText) return null;
    const normalizedHeader = normalize1688PackMatchText(headerText);
    if (/^(序号|编号|图片|操作|选择)$/.test(normalizedHeader)) return null;
    if (is1688MetricPackHeader(headerText)) return null;
    return {
      header: headerText,
      value: valueText,
    };
  }

  function build1688PackDimensionsFromLabels(labels) {
    if (!Array.isArray(labels)) return [];
    const dimensions = [];
    const seen = new Set();
    labels.forEach((label) => {
      if (typeof label !== 'string') return;
      const match = label.match(/^([^:：]+)[:：](.+)$/);
      if (!match) return;
      const dimension = normalize1688PackDimension(match[1], match[2]);
      if (!dimension) return;
      const key = `${normalize1688PackMatchText(dimension.header)}:${normalize1688PackMatchText(dimension.value)}`;
      if (!key || seen.has(key)) return;
      seen.add(key);
      dimensions.push(dimension);
    });
    return dimensions;
  }

  function normalize1688PackDimensions(dimensions, labels) {
    const normalized = [];
    const seen = new Set();
    (Array.isArray(dimensions) ? dimensions : []).forEach((dimension) => {
      const normalizedDimension = normalize1688PackDimension(dimension?.header, dimension?.value);
      if (!normalizedDimension) return;
      const key = `${normalize1688PackMatchText(normalizedDimension.header)}:${normalize1688PackMatchText(normalizedDimension.value)}`;
      if (!key || seen.has(key)) return;
      seen.add(key);
      normalized.push(normalizedDimension);
    });
    return normalized.length > 0 ? normalized : build1688PackDimensionsFromLabels(labels);
  }

  function extract1688PackCellText(cell) {
    if (!cell) return '';
    const title = cell.getAttribute?.('title');
    const text = title || cell.textContent || '';
    return normalizeTextContent(text);
  }

  function extract1688PackInfoRows(root = document) {
    const containers = Array.from(root.querySelectorAll(
      '#productPackInfo, [data-module="od_product_pack_info"], .module-od-product-pack-info'
    ));
    const tables = containers.flatMap((container) => Array.from(container.querySelectorAll('table')));
    const scopedTables = tables.length > 0
      ? tables
      : Array.from(root.querySelectorAll('table')).filter((table) => /长\s*\(?cm\)?|重量\s*\(?g\)?|商品件重尺|包装信息/i.test(table.textContent || ''));
    const rows = [];

    scopedTables.forEach((table, tableIndex) => {
      const allRows = Array.from(table.querySelectorAll('tr'));
      if (allRows.length < 2) return;

      const headerRow = allRows.find((row) => {
        const cells = Array.from(row.querySelectorAll('th,td'));
        return cells.some((cell) => resolve1688PackMetricKey(extract1688PackCellText(cell)));
      });
      if (!headerRow) return;

      const headers = Array.from(headerRow.querySelectorAll('th,td')).map(extract1688PackCellText);
      const metricIndexes = headers
        .map((header, index) => ({ header, index, key: resolve1688PackMetricKey(header) }))
        .filter((item) => item.key);
      if (metricIndexes.length === 0) return;

      const dataRows = allRows.slice(allRows.indexOf(headerRow) + 1);
      dataRows.forEach((row, rowIndex) => {
        const cells = Array.from(row.querySelectorAll('td,th'));
        if (cells.length === 0) return;

        const payload = {};
        const labels = [];
        metricIndexes.forEach(({ index, key }) => {
          const rawValue = extract1688PackCellText(cells[index]);
          const parsed = key === 'weight_g'
            ? parse1688PackPositiveInteger(rawValue, 1)
            : parse1688PackPositiveInteger(rawValue, 10);
          if (parsed !== null) payload[key] = parsed;
        });

        if (!Object.keys(payload).length) return;

        const dimensions = [];
        const seenDimensionKeys = new Set();
        headers.forEach((header, index) => {
          if (!header || is1688MetricPackHeader(header)) return;
          const value = extract1688PackCellText(cells[index]);
          if (!value || is1688MetricPackHeader(value)) return;
          const dimension = normalize1688PackDimension(header, value);
          if (!dimension) return;
          const dimensionKey = `${normalize1688PackMatchText(dimension.header)}:${normalize1688PackMatchText(dimension.value)}`;
          if (!dimensionKey || seenDimensionKeys.has(dimensionKey)) return;
          seenDimensionKeys.add(dimensionKey);
          dimensions.push(dimension);
          labels.push(value);
          labels.push(`${header}:${value}`);
        });

        rows.push({
          index: rows.length,
          table_index: tableIndex,
          row_index: rowIndex,
          dimensions,
          labels,
          data: payload,
        });
      });
    });

    return rows;
  }

  function normalize1688PackRows(packRows) {
    const bySignature = new Map();
    let duplicateRowCount = 0;

    (Array.isArray(packRows) ? packRows : []).forEach((row, fallbackIndex) => {
      const payload = {};
      const sourcePayload = row?.data && typeof row.data === 'object' ? row.data : {};
      PACK_1688_METRIC_KEYS.forEach((key) => {
        const parsed = parse1688PackPositiveInteger(sourcePayload[key], 1);
        if (parsed !== null) payload[key] = parsed;
      });
      const payloadSignature = build1688PackPayloadSignature(payload);
      if (!payloadSignature) return;

      const dimensions = normalize1688PackDimensions(row?.dimensions, row?.labels);
      const dimensionSignature = build1688PackDimensionSignature(dimensions);
      const index = Number.isInteger(Number(row?.index)) ? Number(row.index) : fallbackIndex;
      const signature = `${dimensionSignature}||${payloadSignature}`;
      const existing = bySignature.get(signature);
      if (existing) {
        existing.source_row_indexes.push(index);
        duplicateRowCount += 1;
        return;
      }

      bySignature.set(signature, {
        index,
        table_index: Number.isInteger(Number(row?.table_index)) ? Number(row.table_index) : null,
        row_index: Number.isInteger(Number(row?.row_index)) ? Number(row.row_index) : null,
        dimensions,
        labels: Array.isArray(row?.labels) ? row.labels : [],
        data: payload,
        dimension_signature: dimensionSignature,
        payload_signature: payloadSignature,
        source_row_indexes: [index],
      });
    });

    return {
      rows: Array.from(bySignature.values()),
      duplicateRowCount,
    };
  }

  function collect1688SkuMatchContext(sku) {
    const context = {
      fullTexts: [],
      tokens: new Set(),
      valueTokens: new Set(),
      pairTokens: new Set(),
    };

    const pushValue = (value) => {
      if (value === undefined || value === null) return;
      if (typeof value === 'object') return;
      const text = decode1688PackHtmlEntities(value).trim();
      if (!text) return;

      const normalizedFull = normalize1688PackMatchText(text);
      if (normalizedFull) {
        context.fullTexts.push(normalizedFull);
        context.tokens.add(normalizedFull);
      }

      text
        .split(/[>＞;；,，|｜\n\r]+/)
        .map((item) => item.trim())
        .filter(Boolean)
        .forEach((item) => {
          const token = normalize1688PackMatchText(item);
          if (token) context.tokens.add(token);
          const colonMatch = item.match(/^([^:：]+)[:：](.+)$/);
          if (colonMatch?.[2]) {
            const pairToken = normalize1688PackMatchText(`${colonMatch[1]}:${colonMatch[2]}`);
            const valueToken = normalize1688PackMatchText(colonMatch[2]);
            if (pairToken) {
              context.tokens.add(pairToken);
              context.pairTokens.add(pairToken);
            }
            if (valueToken) {
              context.tokens.add(valueToken);
              context.valueTokens.add(valueToken);
            }
          } else if (token) {
            context.valueTokens.add(token);
          }
        });
    };

    const collectVariantPropTexts = (value, keyPrefix = '') => {
      if (value === undefined || value === null) return;
      if (Array.isArray(value)) {
        value.forEach((item) => collectVariantPropTexts(item, keyPrefix));
        return;
      }
      if (typeof value === 'object') {
        Object.keys(value).forEach((key) => collectVariantPropTexts(value[key], key));
        return;
      }

      pushValue(value);
      if (keyPrefix) {
        const pairText = `${keyPrefix}:${String(value)}`;
        pushValue(pairText);
        const pairToken = normalize1688PackMatchText(pairText);
        const valueToken = normalize1688PackMatchText(value);
        if (pairToken) context.pairTokens.add(pairToken);
        if (valueToken) context.valueTokens.add(valueToken);
      }
    };

    pushValue(sku?.source_sku_id);
    pushValue(sku?.prop_path);
    collectVariantPropTexts(sku?.variant_props);

    return context;
  }

  function skuMatches1688PackRow(sku, row) {
    if (!Array.isArray(row?.dimensions) || row.dimensions.length === 0) return false;
    const context = collect1688SkuMatchContext(sku);
    const dimensionPairs = row.dimensions
      .map((dimension) => ({
        pairKey: normalize1688PackMatchText(`${dimension?.header}:${dimension?.value}`),
        valueKey: normalize1688PackMatchText(dimension?.value),
      }))
      .filter((item) => item.valueKey);

    if (dimensionPairs.length === 0) return false;

    const allPairsMatched = dimensionPairs.every((item) => (
      item.pairKey &&
      (
        context.pairTokens.has(item.pairKey) ||
        context.tokens.has(item.pairKey) ||
        context.fullTexts.some((text) => text.includes(item.pairKey))
      )
    ));
    if (allPairsMatched) return true;

    if (dimensionPairs.length > 1) {
      const valueSignature = dimensionPairs.map((item) => item.valueKey).join('');
      const pairSignature = dimensionPairs.map((item) => item.pairKey).join('');
      if (
        (valueSignature && context.fullTexts.some((text) => text.includes(valueSignature))) ||
        (pairSignature && context.fullTexts.some((text) => text.includes(pairSignature)))
      ) {
        return true;
      }
    }

    return dimensionPairs.every((item) => context.valueTokens.has(item.valueKey) || context.tokens.has(item.valueKey));
  }

  function apply1688PackInfoToSkus(skuList, packRows, debugTarget) {
    const normalized = normalize1688PackRows(packRows);
    const dedupedRows = normalized.rows;
    const baseDetails = {
      pack_row_count: Array.isArray(packRows) ? packRows.length : 0,
      deduped_row_count: dedupedRows.length,
      duplicate_row_count: normalized.duplicateRowCount,
      sku_count: Array.isArray(skuList) ? skuList.length : 0,
    };

    if (!Array.isArray(skuList) || skuList.length === 0 || !Array.isArray(packRows) || packRows.length === 0) {
      debugTarget?.push?.({
        type: '1688_pack_info_match',
        details: {
          mode: 'no_rows',
          ...baseDetails,
          applied_count: 0,
          unmatched_count: 0,
          ambiguous_count: 0,
        },
      });
      return;
    }

    let appliedCount = 0;
    let unmatchedCount = 0;
    let ambiguousCount = 0;
    const unmatchedSamples = [];

    const applyPayloadToAll = (mode, rowsForDebug, payload) => {
      skuList.forEach((sku) => {
        Object.assign(sku, payload);
        appliedCount += 1;
      });
      debugTarget?.push?.({
        type: '1688_pack_info_match',
        details: {
          mode,
          ...baseDetails,
          applied_count: appliedCount,
          unmatched_count: 0,
          ambiguous_count: 0,
          fields: Object.keys(payload),
          match_indexes: rowsForDebug.map((row) => row.index),
        },
      });
    };

    if (dedupedRows.length === 0) {
      debugTarget?.push?.({
        type: '1688_pack_info_match',
        details: {
          mode: 'no_valid_rows',
          ...baseDetails,
          applied_count: 0,
          unmatched_count: skuList.length,
          ambiguous_count: 0,
        },
      });
      return;
    }

    if (dedupedRows.length === 1) {
      applyPayloadToAll('single_row_apply_all', [dedupedRows[0]], dedupedRows[0].data || {});
      return;
    }

    const uniquePayloadSignatures = Array.from(new Set(dedupedRows.map((row) => row.payload_signature).filter(Boolean)));
    if (uniquePayloadSignatures.length === 1) {
      applyPayloadToAll('universal_same_payload', dedupedRows, dedupedRows[0].data || {});
      return;
    }

    skuList.forEach((sku, skuIndex) => {
      const matches = dedupedRows.filter((row) => skuMatches1688PackRow(sku, row));

      if (matches.length > 0) {
        const payloadBySignature = new Map();
        matches.forEach((row) => {
          if (row.payload_signature) payloadBySignature.set(row.payload_signature, row.data || {});
        });
        if (payloadBySignature.size === 1) {
          Object.assign(sku, payloadBySignature.values().next().value || {});
          appliedCount += 1;
          return;
        }
      }

      if (matches.length === 1) {
        Object.assign(sku, matches[0].data || {});
        appliedCount += 1;
      } else if (matches.length > 1) {
        ambiguousCount += 1;
        if (unmatchedSamples.length < 8) {
          unmatchedSamples.push({
            sku_index: skuIndex,
            source_sku_id: sku.source_sku_id || null,
            reason: 'ambiguous',
            match_indexes: matches.map((row) => row.index),
            payload_signatures: Array.from(new Set(matches.map((row) => row.payload_signature).filter(Boolean))),
          });
        }
      } else {
        unmatchedCount += 1;
        if (unmatchedSamples.length < 8) {
          unmatchedSamples.push({
            sku_index: skuIndex,
            source_sku_id: sku.source_sku_id || null,
            reason: 'not_matched',
          });
        }
      }
    });

    debugTarget?.push?.({
      type: '1688_pack_info_match',
      details: {
        mode: 'multi_row_dimension_match',
        ...baseDetails,
        applied_count: appliedCount,
        unmatched_count: unmatchedCount,
        ambiguous_count: ambiguousCount,
        unmatched_samples: unmatchedSamples,
      },
    });
  }

  function extractUrlFromStyleBackground(styleText, baseUrl = window.location.href) {
    if (!styleText) return null;
    const match = String(styleText).match(/url\(["']?([^"')]+)["']?\)/i);
    if (!match) return null;
    return normalizePlatformImageUrl(resolveUrlWithBase(match[1], baseUrl));
  }

  const SELECTOR_1688_DESCRIPTION_HOSTS = [
    'v-detail-6.html-description',
    'v-detail-6',
    'v-detail-4.html-description',
    'v-detail-4',
    '.html-description',
  ];
  const SELECTOR_1688_DESCRIPTION_ROOTS = [
    ...SELECTOR_1688_DESCRIPTION_HOSTS,
    '#detail',
    '#mod-detail-description',
    '[data-module="od_product_description"]',
    '.module-od-product-description',
    '.desc-root',
    '#J_DivItemDesc',
    '.od-pc-detail-description',
    '.detail-description-content',
    '#detailContentContainer',
    '.content-detail',
  ];
  const SELECTOR_1688_DESCRIPTION_IMAGES = SELECTOR_1688_DESCRIPTION_ROOTS
    .map((selector) => `${selector} img`)
    .join(', ');
  const SELECTOR_1688_DESCRIPTION_ANY_IMAGES = `${SELECTOR_1688_DESCRIPTION_IMAGES}, img`;
  const SELECTOR_1688_MAIN_GALLERY_PRIMARY_IMAGES = [
    '#gallery .od-gallery-turn-item-wrapper img.od-gallery-img',
    '[data-module="od_picture_gallery"] .od-gallery-turn-item-wrapper img.od-gallery-img',
    '.module-od-picture-gallery .od-gallery-turn-item-wrapper img.od-gallery-img',
    '.detail-gallery-turn-wrapper img.detail-gallery-img',
    '.detail-gallery-turn img.detail-gallery-img',
  ].join(', ');
  const SELECTOR_1688_MAIN_GALLERY_PREVIEW_IMAGES = [
    '#gallery img.preview-img',
    '[data-module="od_picture_gallery"] img.preview-img',
    '.module-od-picture-gallery img.preview-img',
  ].join(', ');
  const SELECTOR_1688_MAIN_GALLERY_FALLBACK_IMAGES = [
    '#gallery img',
    '[data-module="od_picture_gallery"] img',
    '.module-od-picture-gallery img',
  ].join(', ');
  const SELECTOR_1688_MAIN_GALLERY_BACKGROUND_IMAGES = [
    '#gallery [style*="background-image"]',
    '[data-module="od_picture_gallery"] [style*="background-image"]',
    '.module-od-picture-gallery [style*="background-image"]',
    '.detail-gallery-turn-wrapper [style*="background-image"]',
    '.detail-gallery-turn [style*="background-image"]',
  ].join(', ');

  function findFirstMatchingElement(selectors, root = document) {
    if (!Array.isArray(selectors) || !root?.querySelector) {
      return { node: null, selector: null };
    }

    for (const selector of selectors) {
      const node = root.querySelector(selector);
      if (node) {
        return { node, selector };
      }
    }

    return { node: null, selector: null };
  }

  function get1688DescriptionHostNodes() {
    const seen = new Set();
    const hosts = [];

    SELECTOR_1688_DESCRIPTION_HOSTS.forEach((selector) => {
      document.querySelectorAll(selector).forEach((host) => {
        if (!host || seen.has(host)) return;
        seen.add(host);
        hosts.push(host);
      });
    });

    return hosts;
  }

  function collectDescriptionImageUrlsFromRoot(root, collector, options = {}) {
    if (!root?.querySelectorAll) return 0;
    const selector = typeof options?.selector === 'string' && options.selector.trim()
      ? options.selector.trim()
      : SELECTOR_1688_DESCRIPTION_ANY_IMAGES;
    const excludePattern = options?.excludePattern instanceof RegExp
      ? options.excludePattern
      : /assets\.alicdn|detail-shadow|detail-notice/i;
    const beforeCount = collector.length;

    root.querySelectorAll(selector).forEach((img) => {
      const srcCandidate = firstNonEmpty(
        img.getAttribute?.('data-src'),
        img.getAttribute?.('data-lazy-src'),
        img.getAttribute?.('data-lazyload-src'),
        img.getAttribute?.('data-ks-lazyload'),
        img.getAttribute?.('src'),
        img.currentSrc,
        img.src,
      );
      if (!srcCandidate) return;
      const src = normalizePlatformImageUrl(resolveUrlWithBase(String(srcCandidate).split(',')[0].trim()));
      if (!src || excludePattern.test(src)) return;
      collector.push(src);
    });

    return collector.length - beforeCount;
  }

  function collectDescriptionImagesFromShadowHosts(collector) {
    const hosts = get1688DescriptionHostNodes();
    const stats = {
      hostCount: hosts.length,
      shadowHostCount: 0,
      templateHostCount: 0,
      shadowImageCount: 0,
      templateImageCount: 0,
    };

    hosts.forEach((host) => {
      const root = host?.shadowRoot || null;
      if (root) {
        stats.shadowHostCount += 1;
        stats.shadowImageCount += collectDescriptionImageUrlsFromRoot(root, collector);
        return;
      }

      const template = host?.querySelector?.('template[shadowrootmode]');
      if (template instanceof HTMLTemplateElement) {
        stats.templateHostCount += 1;
        stats.templateImageCount += collectDescriptionImageUrlsFromRoot(template.content, collector);
      }
    });

    return stats;
  }

  function collect1688DescriptionImageSnapshot() {
    const urls = [];
    const domMatch = findFirstMatchingElement(SELECTOR_1688_DESCRIPTION_ROOTS);
    const domImageCount = collectDescriptionImageUrlsFromRoot(document, urls, {
      selector: SELECTOR_1688_DESCRIPTION_IMAGES,
    });
    const shadowStats = collectDescriptionImagesFromShadowHosts(urls);

    return {
      urls: dedupeUrls(urls),
      target: domMatch.node,
      diagnostics: {
        domImageCount,
        domSelector: domMatch.selector,
        domTarget: describeDebugElement(domMatch.node),
        hostCount: shadowStats.hostCount,
        shadowHostCount: shadowStats.shadowHostCount,
        templateHostCount: shadowStats.templateHostCount,
        shadowImageCount: shadowStats.shadowImageCount,
        templateImageCount: shadowStats.templateImageCount,
      },
    };
  }

  function describeDebugElement(node) {
    if (!node) return null;
    const tagName = typeof node.tagName === 'string' ? node.tagName.toLowerCase() : String(node.nodeName || '').toLowerCase();
    if (!tagName) return null;

    const id = typeof node.id === 'string' && node.id.trim() ? `#${node.id.trim()}` : '';
    const classNames = typeof node.className === 'string'
      ? node.className.trim().split(/\s+/).filter(Boolean).slice(0, 3)
      : [];
    const classSuffix = classNames.length > 0 ? `.${classNames.join('.')}` : '';
    return `${tagName}${id}${classSuffix}`;
  }

  function emitSyntheticScrollSignals() {
    window.dispatchEvent(new Event('scroll'));
    document.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('resize'));
  }

  async function trigger1688DescriptionLazyRender(target, until) {
    const initialTop = window.scrollY || window.pageYOffset || 0;
    const viewportHeight = Math.max(window.innerHeight || document.documentElement?.clientHeight || 0, 1);
    const targetRect = target.getBoundingClientRect();
    const absoluteTop = initialTop + targetRect.top;
    const targetHeight = Math.max(
      targetRect.height || 0,
      target.scrollHeight || 0,
      target.clientHeight || 0,
      viewportHeight * 1.25,
    );
    const scrollingElement = document.scrollingElement || document.documentElement || document.body;
    const maxScrollTop = Math.max(
      0,
      (scrollingElement?.scrollHeight || document.body?.scrollHeight || document.documentElement?.scrollHeight || 0) - viewportHeight,
    );
    const sweepStart = Math.max(0, Math.min(maxScrollTop, absoluteTop - 220));
    const sweepDistance = Math.min(Math.max(targetHeight + viewportHeight, viewportHeight * 1.5), viewportHeight * 4);
    const sweepEnd = Math.max(sweepStart, Math.min(maxScrollTop, sweepStart + sweepDistance));
    const step = Math.max(280, Math.min(720, Math.round(viewportHeight * 0.6)));
    const positions = [];

    for (let top = sweepStart; top <= sweepEnd; top += step) {
      positions.push(Math.min(top, sweepEnd));
    }
    if (positions.length === 0) {
      positions.push(sweepStart);
    } else if (positions[positions.length - 1] !== sweepEnd) {
      positions.push(sweepEnd);
    }

    for (const top of positions) {
      if (Date.now() >= until) break;
      window.scrollTo({ top, left: 0, behavior: 'auto' });
      emitSyntheticScrollSignals();
      await sleep(Math.min(120, until - Date.now()));
    }
  }

  // 详情先触发懒加载，再等待有序候选停止变化；为尺寸探测和保存留出时间。
  async function ensure1688DescriptionImagesReady() {
    let snapshot = collect1688DescriptionImageSnapshot();
    const initialCount = snapshot.urls.length;
    const startTop = window.scrollY || window.pageYOffset || 0;
    let activated = false;
    let quietUntil = Date.now() + 2800;
    let budgetUntil;
    try {
      while (true) {
        assertScrapeActive();
        budgetUntil = executionDeadline - 5000 - Math.ceil(snapshot.urls.length / 5) * 3000;
        if (Date.now() >= Math.min(quietUntil, budgetUntil)) break;
        const target = activated ? null : snapshot.target;
        if (target) {
          activated = true;
          await trigger1688DescriptionLazyRender(target, Math.min(quietUntil, budgetUntil));
          quietUntil = Date.now() + 2800;
        } else {
          await sleep(Math.min(250, quietUntil - Date.now(), budgetUntil - Date.now()));
        }
        const next = collect1688DescriptionImageSnapshot();
        if (JSON.stringify(next.urls) !== JSON.stringify(snapshot.urls)) quietUntil = Date.now() + 2800;
        snapshot = next;
      }
    } finally {
      if (activated && Math.abs((window.scrollY || window.pageYOffset || 0) - startTop) > 4) {
        window.scrollTo({ top: startTop, left: 0, behavior: 'auto' });
        emitSyntheticScrollSignals();
      }
    }
    return { urls: snapshot.urls, diagnostics: { ...snapshot.diagnostics, initial_count: initialCount,
      activated, end_reason: Date.now() >= budgetUntil ? 'task_budget' : 'stable' } };
  }

  /**
   * 读取【1688 顶部图库】图片节点的原图或懒加载地址。
   * @param selector 限定在商品图库的图片选择器
   * @param collector 按节点顺序追加候选地址的数组
   * @returns 本次追加的候选数量，后续统一去重及校验
   */
  function collect1688MainImagesFromSelector(selector, collector) {
    if (!selector || !collector) return 0;
    const beforeCount = collector.length;

    document.querySelectorAll(selector).forEach((img) => {
      const srcCandidate = firstNonEmpty(
        img.getAttribute?.('data-src'),
        img.getAttribute?.('data-lazy-src'),
        img.getAttribute?.('data-lazyload-src'),
        img.getAttribute?.('src'),
        img.currentSrc,
        img.src,
      );
      if (!srcCandidate) return;
      const src = normalizePlatformImageUrl(resolveUrlWithBase(String(srcCandidate).split(',')[0].trim()));
      if (!src) return;
      collector.push(src);
    });

    return collector.length - beforeCount;
  }

  /**
   * 提取【1688 结构化图库】字符串或图片对象，不递归扫描其他业务字段。
   * @param source 已知图库字段中的数组、字符串或图片对象
   * @param collector 按源数组顺序追加的地址列表
   * @returns 无返回值；支持原图 fullPathImageURI，不采用缩略图字段
   */
  function collect1688StructuredGalleryUrls(source, collector) {
    if (Array.isArray(source)) {
      source.forEach((item) => collect1688StructuredGalleryUrls(item, collector));
      return;
    }
    const candidate = typeof source === 'string' ? source : firstNonEmpty(
      source?.fullPathImageURI, source?.url, source?.imgUrl, source?.imageUrl,
      source?.fullPath, source?.origin, source?.src,
    );
    if (typeof candidate !== 'string') return;
    const url = normalizePlatformImageUrl(candidate);
    if (/^https?:\/\//i.test(url)) collector.push(url);
  }

  /**
   * 探测【1688 完整商品图库】，完整列表优先，再合并展示图与两类主要 DOM 来源。
   * @returns 有序去重且排除 GIF、已知视频封面的候选，以及本次来源统计
   */
  function collect1688MainImageSnapshot() {
    // 每轮重新读取全局变量，兼容网页异步替换整个 context 或初始化对象。
    const context = window.context;
    const model = context?.result?.global?.globalData?.model;
    const initModel = window.__INIT_DATA?.globalData?.model || window.__INIT_DATA?.globalData;
    const gallery = context?.result?.data?.gallery?.fields;
    const rootData = context?.result?.data?.Root?.fields?.dataJson;
    const structuredSources = [];
    const selectorHits = [];
    let candidates = [];
    let rawCount = 0;
    const videoCoverKeys = new Set([
      gallery?.video?.coverUrl, model?.offerDetail?.wirelessVideo?.coverUrl,
      initModel?.offerDetail?.wirelessVideo?.coverUrl,
    ].filter(Boolean).map(buildImageDedupeKey));
    // 补图使用共同图片定位，候选图库中的图片位置和原图地址始终保留。
    const merge = (urls) => {
      rawCount += urls.length;
      if (!urls.length) return;
      const order = new Map(candidates.map((url, index) => [buildImageDedupeKey(url), index]));
      const incoming = dedupeUrls(urls).filter(url =>
        /^https?:\/\//i.test(url) && !isStrictGifUrl(url) && !videoCoverKeys.has(buildImageDedupeKey(url)))
        .map(url => ({ url, index: order.get(buildImageDedupeKey(url)) }));
      const anchors = incoming.flatMap(({ index }) => index === undefined ? [] : [index]);
      // 共同图片顺序冲突时，缺图追加到末尾。
      const ordered = anchors.every((index, i) => i === 0 || index > anchors[i - 1]);
      const before = new Map();
      const pending = [];
      for (const { url, index } of incoming) {
        if (index === undefined) pending.push(url);
        else if (ordered && pending.length) before.set(index, pending.splice(0));
      }
      candidates = candidates.flatMap((url, index) => [...(before.get(index) || []), url]).concat(pending);
    };
    const sources = [
      ['gallery.offerImgList', gallery?.offerImgList],
      ['offerDetail.imageList', model?.offerDetail?.imageList],
      ['init.offerDetail.imageList', initModel?.offerDetail?.imageList],
      ['Root.images', rootData?.images],
      ['gallery.mainImage', gallery?.mainImage],
      ['offerDetail.mainImageList', model?.offerDetail?.mainImageList],
      ['init.offerDetail.mainImageList', initModel?.offerDetail?.mainImageList],
      ['offerBaseInfo.mainImageList', model?.offerBaseInfo?.mainImageList],
      ['init.offerBaseInfo.mainImageList', initModel?.offerBaseInfo?.mainImageList],
      ['gallery.mainImageList', gallery?.mainImageList],
      ['gallery.imageList', gallery?.imageList],
      ['gallery.images', gallery?.images],
    ];
    sources.forEach(([source, value]) => {
      const urls = [];
      collect1688StructuredGalleryUrls(value, urls);
      merge(urls);
      structuredSources.push({ source, count: urls.length });
    });
    const structuredCount = rawCount;
    const collectDom = (source, selector) => {
      const urls = [];
      const count = collect1688MainImagesFromSelector(selector, urls);
      selectorHits.push({ source, selector, count });
      merge(urls);
    };

    // 缩略图序列包含整个图库，大图区域可能只显示当前选中的一张。
    collectDom('preview_dom', SELECTOR_1688_MAIN_GALLERY_PREVIEW_IMAGES);
    collectDom('primary_dom', SELECTOR_1688_MAIN_GALLERY_PRIMARY_IMAGES);
    if (!candidates.length) {
      collectDom('fallback_dom', SELECTOR_1688_MAIN_GALLERY_FALLBACK_IMAGES);
    }
    if (!candidates.length) {
      const urls = [];
      document.querySelectorAll(SELECTOR_1688_MAIN_GALLERY_BACKGROUND_IMAGES).forEach((node) => {
        const url = extractUrlFromStyleBackground(node.getAttribute('style') || '');
        if (url) urls.push(url);
      });
      merge(urls);
      selectorHits.push({ source: 'background_dom', selector: SELECTOR_1688_MAIN_GALLERY_BACKGROUND_IMAGES, count: urls.length });
    }
    return {
      urls: candidates,
      diagnostics: { structured_count: structuredCount, structured_sources: structuredSources,
        selector_hits: selectorHits, raw_count: rawCount, candidate_count: candidates.length },
    };
  }

  /**
   * 等待【1688 图库】短暂稳定；多图稳定可提前结束，单图或空图最长等待 2.5 秒。
   * @returns 最后一轮候选和有界探测统计；任务截止时沿用原采集超时错误
   */
  async function ensure1688MainImagesReady() {
    const startedAt = Date.now();
    const until = startedAt + 2500;
    let signature = '';
    let unchangedSince = startedAt;
    let probeCount = 0;
    let initialCount = 0;
    while (true) {
      assertScrapeActive();
      const snapshot = collect1688MainImageSnapshot();
      probeCount += 1;
      if (probeCount === 1) initialCount = snapshot.urls.length;
      const nextSignature = JSON.stringify(snapshot.urls);
      if (nextSignature !== signature) {
        signature = nextSignature;
        unchangedSince = Date.now();
      }
      const stable = snapshot.urls.length > 1 && Date.now() - unchangedSince >= 500;
      if (stable || Date.now() >= until) {
        return { ...snapshot, diagnostics: { ...snapshot.diagnostics, initial_count: initialCount,
          probe_count: probeCount, elapsed_ms: Date.now() - startedAt, end_reason: stable ? 'stable' : 'timeout' } };
      }
      // 等待也受整个任务的剩余预算约束，醒来后先检查取消／截止状态。
      await sleep(Math.max(1, Math.min(250, until - Date.now(), executionDeadline - Date.now())));
    }
  }

  function collectImageUrls(source, collector) {
    if (!source) return;
    if (Array.isArray(source)) {
      source.forEach((item) => collectImageUrls(item, collector));
      return;
    }

    if (typeof source === 'string') {
      const clean = normalizePlatformImageUrl(source);
      if (clean) collector.push(clean);
      return;
    }

    if (typeof source === 'object') {
      const candidate = firstNonEmpty(
        source.url,
        source.imgUrl,
        source.imageUrl,
        source.fullPath,
        source.origin,
        source.src
      );
      if (candidate) {
        const clean = normalizePlatformImageUrl(candidate);
        if (clean) collector.push(clean);
      }
    }
  }

  function isHttpUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
  }

  function looksLikeVideoUrl(value, options = {}) {
    const text = String(value || '').trim();
    if (!text) return false;
    const mimeType = String(options.mimeType || '').trim().toLowerCase();
    if (mimeType.startsWith('video/')) return true;
    if (/\.(mp4|mov|webm|avi|qt|flv|m3u8)(?:$|[?#])/i.test(text)) return true;
    const lower = text.toLowerCase();
    return (
      lower.includes('/sashimi/') ||
      lower.includes('video-') ||
      lower.includes('asset_') ||
      lower.includes('_h264') ||
      lower.includes('cloudvideocdn') ||
      lower.includes('tbm-auth.alicdn.com') ||
      lower.includes('/avpl/tbs_vsucai/')
    );
  }

  function looksLikeUploadableVideoUrl(value, options = {}) {
    const text = String(value || '').trim();
    if (!text) return false;
    const mimeType = String(options.mimeType || '').trim().toLowerCase();
    if (mimeType.startsWith('video/')) return true;
    return /\.(mp4|mov|webm|avi|qt|flv)(?:$|[?#])/i.test(text);
  }

  function normalizeVideoUrl(url, baseUrl = window.location.href, options = {}) {
    if (!url) return '';
    let clean = String(url).trim();
    if (!clean) return '';
    if (clean.startsWith('blob:') || clean.startsWith('data:')) return '';
    if (clean.startsWith('//')) clean = `https:${clean}`;
    clean = resolveUrlWithBase(clean, baseUrl);
    if (!isHttpUrl(clean)) {
      return '';
    }
    if (options.acceptAnyHttpUrl === true) {
      return clean;
    }
    if (!looksLikeVideoUrl(clean, options)) {
      return '';
    }
    return clean;
  }

  function normalizeVideoCoverUrl(url, baseUrl = window.location.href) {
    if (!url) return '';
    let clean = String(url).trim();
    if (!clean) return '';
    if (clean.startsWith('//')) clean = `https:${clean}`;
    return normalizePlatformImageUrl(resolveUrlWithBase(clean, baseUrl));
  }

  function buildOzonAssetCandidateVideoUrls(bucket, assetId) {
    if (!bucket || !assetId) return [];
    return [`https://v-1.ozone.ru/vod/${bucket}/${assetId}/asset_0_h264.mp4?type=pdp`];
  }

  function parseOzonVideoAssetFromUrl(value, baseUrl = window.location.href) {
    const url = normalizeVideoCoverUrl(value, baseUrl);
    if (!url) return null;
    try {
      const parsed = new URL(url, baseUrl || window.location.href);
      const host = parsed.hostname.toLowerCase();
      const hasOzonHost = host.includes('ozone.ru') || host.includes('ozon.ru') || host.includes('ozonusercontent.com');
      if (!hasOzonHost) return null;

      const pathname = parsed.pathname.replace(/\/+/g, '/');
      const match = pathname.match(/\/(?:s3\/)?(video-\d+)\/([^/?#]+)(?:\/|$)/i);
      if (!match) return null;

      const bucket = match[1].toLowerCase();
      const assetId = match[2];
      if (!bucket || !assetId || assetId.toLowerCase() === 'cover') return null;

      return {
        bucket,
        asset_id: assetId,
        cover_url: /\/cover(?:\/|$)/i.test(pathname) ? parsed.toString() : null,
        candidate_video_urls: buildOzonAssetCandidateVideoUrls(bucket, assetId),
        source: 'ozon_gallery_video_cover_path',
      };
    } catch (_) {
      return null;
    }
  }

  function parseDurationSeconds(value) {
    const parsed = parseNumber(value);
    if (parsed === null || !Number.isFinite(parsed) || parsed < 0) {
      return null;
    }
    return Math.round(parsed);
  }

  function pushCollectedVideoCandidate(collector, candidate) {
    if (!Array.isArray(collector) || !candidate) return;
    const mimeType = normalizeTextContent(candidate.mimeType || '') || '';
    const videoUrl = normalizeVideoUrl(candidate.videoUrl, candidate.baseUrl, {
      mimeType,
      acceptAnyHttpUrl: candidate.acceptAnyHttpUrl === true,
    });
    if (!videoUrl) return;
    if (candidate.requireUploadable === true && !looksLikeUploadableVideoUrl(videoUrl, { mimeType })) {
      return;
    }
    collector.push({
      video_url: videoUrl,
      cover_url: normalizeVideoCoverUrl(candidate.coverUrl, candidate.baseUrl) || null,
      title: normalizeTextContent(candidate.title || '') || null,
      mime_type: mimeType || null,
      duration_seconds: parseDurationSeconds(candidate.durationSeconds),
      source: candidate.source || 'unknown',
    });
  }

  function safeJsonParse(value) {
    const text = String(value || '').trim();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch (_) {
      return null;
    }
  }

  function dedupeCollectedVideos(candidates, limit = 5) {
    const mergedByUrl = new Map();
    (Array.isArray(candidates) ? candidates : []).forEach((item) => {
      if (!item || typeof item !== 'object') return;
      const source = normalizeTextContent(item.source || '') || 'unknown';
      const videoUrl = normalizeVideoUrl(item.video_url || item.videoUrl, window.location.href, {
        acceptAnyHttpUrl: source.includes('_api_item_videos'),
      });
      if (!videoUrl) return;
      const existing = mergedByUrl.get(videoUrl) || {
        video_url: videoUrl,
        cover_url: null,
        title: null,
        mime_type: null,
        duration_seconds: null,
        source,
      };
      if (!existing.cover_url) existing.cover_url = normalizeVideoCoverUrl(item.cover_url || item.coverUrl) || null;
      if (!existing.title) existing.title = normalizeTextContent(item.title || '') || null;
      if (!existing.mime_type) existing.mime_type = normalizeTextContent(item.mime_type || item.mimeType || '') || null;
      if (!existing.duration_seconds) existing.duration_seconds = parseDurationSeconds(item.duration_seconds || item.durationSeconds);
      mergedByUrl.set(videoUrl, existing);
    });
    return Array.from(mergedByUrl.values()).slice(0, limit);
  }

  function collectStructuredVideoCandidates(source, collector, options = {}) {
    if (!source || typeof source !== 'object') return;
    const baseUrl = options.baseUrl || window.location.href;
    const sourceTag = options.sourceTag || 'structured';
    const stack = [source];
    const visited = new WeakSet();
    let visitedCount = 0;

    while (stack.length > 0 && visitedCount < 2500) {
      const current = stack.pop();
      if (!current || typeof current !== 'object') continue;
      if (visited.has(current)) continue;
      visited.add(current);
      visitedCount += 1;

      if (Array.isArray(current)) {
        current.forEach((item) => {
          if (item && typeof item === 'object') stack.push(item);
        });
        continue;
      }

      const candidateVideoUrl = normalizeVideoUrl(
        firstNonEmpty(
          current.videoUrl,
          current.video_url,
          current.mp4Url,
          current.mp4_url,
          current.playUrl,
          current.play_url,
          current.downloadUrl,
          current.download_url,
          current.resourceUrl,
          current.resource_url,
          current.src
        ),
        baseUrl,
      );

      if (candidateVideoUrl) {
        pushCollectedVideoCandidate(collector, {
          videoUrl: candidateVideoUrl,
          coverUrl: firstNonEmpty(
            current.coverUrl,
            current.cover_url,
            current.posterUrl,
            current.poster_url,
            current.poster,
            current.previewUrl,
            current.preview_url,
            current.picUrl,
            current.pic_url,
            current.imageUrl,
            current.image_url,
            current.image
          ),
          title: firstNonEmpty(current.title, current.name, current.text, current.description),
          mimeType: firstNonEmpty(current.mimeType, current.mime_type, current.type),
          durationSeconds: firstNonEmpty(current.durationSeconds, current.duration_seconds, current.duration),
          source: sourceTag,
          baseUrl,
          requireUploadable: options.requireUploadable === true,
        });
      }

      Object.values(current).forEach((value) => {
        if (value && typeof value === 'object') {
          stack.push(value);
        }
      });
    }
  }

  function collectOzonVideoCoverHintsFromSource(source, options = {}) {
    if (!source || typeof source !== 'object') return [];
    const baseUrl = options.baseUrl || window.location.href;
    const sourceTag = options.sourceTag || 'ozon_payload';
    const sku = normalizeTextContent(options.sku || '') || null;
    const hints = [];
    const seen = new Set();
    const stack = [{ value: source, path: sourceTag }];
    const visited = new WeakSet();
    let visitedCount = 0;

    const pushHint = (rawUrl, path) => {
      const url = normalizeVideoCoverUrl(rawUrl, baseUrl);
      const parsed = parseOzonVideoAssetFromUrl(url, baseUrl);
      if (!url || !parsed) return;
      const dedupeKey = `${parsed.bucket}:${parsed.asset_id}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      hints.push({
        ...parsed,
        url,
        cover_url: parsed.cover_url || url,
        path,
        sku,
      });
    };

    while (stack.length > 0 && visitedCount < 2500 && hints.length < 20) {
      const currentEntry = stack.pop();
      const current = currentEntry?.value;
      const currentPath = currentEntry?.path || sourceTag;
      if (!current || typeof current !== 'object') continue;
      if (visited.has(current)) continue;
      visited.add(current);
      visitedCount += 1;

      if (Array.isArray(current)) {
        current.forEach((item, index) => {
          if (typeof item === 'string') {
            pushHint(item, `${currentPath}[${index}]`);
          } else if (item && typeof item === 'object') {
            stack.push({ value: item, path: `${currentPath}[${index}]` });
          }
        });
        continue;
      }

      const videoCover = current.videoCover || current.video_cover;
      if (videoCover && typeof videoCover === 'object') {
        pushHint(firstNonEmpty(videoCover.url, videoCover.src, videoCover.imageUrl, videoCover.image_url), `${currentPath}.videoCover.url`);
      }

      Object.entries(current).forEach(([key, value]) => {
        if (typeof value === 'string') {
          pushHint(value, `${currentPath}.${key}`);
        } else if (value && typeof value === 'object') {
          stack.push({ value, path: `${currentPath}.${key}` });
        }
      });
    }

    return hints;
  }

  function collectOzonVideoCoverHintsFromImageCandidates(candidates, options = {}) {
    const sourceTag = options.sourceTag || 'ozon_gallery_images';
    const sku = normalizeTextContent(options.sku || '') || null;
    const seen = new Set();
    const hints = [];
    (Array.isArray(candidates) ? candidates : []).forEach((candidate, index) => {
      const urls = [
        candidate?.url,
        candidate?.rawUrl,
      ].filter(Boolean);
      urls.forEach((rawUrl, urlIndex) => {
        const url = normalizeVideoCoverUrl(rawUrl, options.baseUrl || window.location.href);
        const parsed = parseOzonVideoAssetFromUrl(url, options.baseUrl || window.location.href);
        if (!url || !parsed) return;
        const dedupeKey = `${parsed.bucket}:${parsed.asset_id}`;
        if (seen.has(dedupeKey)) return;
        seen.add(dedupeKey);
        hints.push({
          ...parsed,
          url,
          cover_url: parsed.cover_url || url,
          path: `${sourceTag}[${index}].${urlIndex === 0 ? 'url' : 'rawUrl'}`,
          sku,
        });
      });
    });
    return hints;
  }

  function mergeOzonVideoCoverHints(...collections) {
    const seen = new Set();
    const merged = [];
    collections.flat().forEach((hint) => {
      const url = normalizeVideoCoverUrl(hint?.url || '');
      const parsed = parseOzonVideoAssetFromUrl(url);
      if (!url || !parsed) return;
      const dedupeKey = `${parsed.bucket}:${parsed.asset_id}`;
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      merged.push({
        ...parsed,
        url,
        cover_url: parsed.cover_url || normalizeVideoCoverUrl(hint?.cover_url || hint?.coverUrl || '') || url,
        path: normalizeTextContent(hint?.path || '') || '',
        sku: normalizeTextContent(hint?.sku || '') || null,
      });
    });
    return merged.slice(0, 50);
  }

  function isReachableVideoResponse(url, status, contentType) {
    const reachable = (status >= 200 && status < 300) || status === 206;
    if (!reachable) return false;
    return String(contentType || '').toLowerCase().includes('video/') || /\.(mp4|mov|webm)(?:$|[?#])/i.test(url);
  }

  async function validateOzonVideoCandidate(candidateUrl) {
    try {
      const headResponse = await fetchWithTimeout(candidateUrl, {
        method: 'HEAD',
        redirect: 'follow',
      }, 1500);
      const contentType = headResponse.headers?.get?.('content-type') || '';
      if (isReachableVideoResponse(candidateUrl, headResponse.status, contentType)) {
        return {
          ok: true,
          url: candidateUrl,
          status: headResponse.status,
          contentType,
          method: 'HEAD',
          reason: '',
        };
      }
      if (headResponse.ok && contentType) {
        return {
          ok: false,
          url: candidateUrl,
          status: headResponse.status,
          contentType,
          method: 'HEAD',
          reason: 'content_type_not_video',
        };
      }
    } catch (_) {
      // HEAD is often blocked by CDNs; range GET is the fallback.
    }

    try {
      const rangeResponse = await fetchWithTimeout(candidateUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          Range: 'bytes=0-0',
        },
      }, 2000);
      const contentType = rangeResponse.headers?.get?.('content-type') || '';
      if (isReachableVideoResponse(candidateUrl, rangeResponse.status, contentType)) {
        return {
          ok: true,
          url: candidateUrl,
          status: rangeResponse.status,
          contentType,
          method: 'GET_RANGE',
          reason: '',
        };
      }
      return {
        ok: false,
        url: candidateUrl,
        status: rangeResponse.status,
        contentType,
        method: 'GET_RANGE',
        reason: rangeResponse.status ? 'unreachable_or_not_video' : 'request_failed',
      };
    } catch (error) {
      return {
        ok: false,
        url: candidateUrl,
        status: 0,
        contentType: '',
        method: 'GET_RANGE',
        reason: error?.name === 'AbortError' ? 'timeout' : 'request_failed',
      };
    }
  }

  async function resolveOzonVideoFromCoverHints(videoCoverHints, options = {}) {
    const startedAt = Date.now();
    const normalizedHints = mergeOzonVideoCoverHints(videoCoverHints);
    const uniqueAssets = normalizedHints.slice(0, 10);
    const candidateJobs = uniqueAssets.flatMap((hint) => (
      Array.isArray(hint.candidate_video_urls) ? hint.candidate_video_urls : []
    ).slice(0, 2).map((candidateUrl) => ({
      hint,
      candidateUrl,
    })));

    if (candidateJobs.length === 0) {
      return {
        resolvedVideos: [],
        resolverAttempts: [{
          strategy: 'ozon_cover_asset_candidate_validation',
          asset_count: uniqueAssets.length,
          candidate_count: 0,
          concurrency: 3,
          resolved_count: 0,
          duration_ms: Date.now() - startedAt,
        }],
        rejectedCandidates: [],
      };
    }

    const validationResults = await mapWithConcurrency(candidateJobs, options.concurrency || 3, async (job) => {
      const validation = await validateOzonVideoCandidate(job.candidateUrl);
      return {
        job,
        validation,
      };
    });

    const resolvedVideos = [];
    const rejectedCandidates = [];
    const seenVideos = new Set();
    validationResults.forEach(({ job, validation }) => {
      if (validation.ok) {
        if (!seenVideos.has(validation.url)) {
          seenVideos.add(validation.url);
          resolvedVideos.push({
            video_url: validation.url,
            cover_url: job.hint.cover_url || job.hint.url || null,
            title: null,
            mime_type: validation.contentType || 'video/mp4',
            duration_seconds: null,
            source: job.hint.source || 'ozon_gallery_video_cover_path',
          });
        }
        return;
      }
      rejectedCandidates.push({
        url: validation.url,
        cover_url: job.hint.cover_url || job.hint.url || null,
        bucket: job.hint.bucket,
        asset_id: job.hint.asset_id,
        status: validation.status,
        content_type: validation.contentType,
        method: validation.method,
        reason: validation.reason,
      });
    });

    return {
      resolvedVideos,
      resolverAttempts: [{
        strategy: 'ozon_cover_asset_candidate_validation',
        asset_count: uniqueAssets.length,
        candidate_count: candidateJobs.length,
        concurrency: options.concurrency || 3,
        resolved_count: resolvedVideos.length,
        duration_ms: Date.now() - startedAt,
      }],
      rejectedCandidates,
    };
  }

  function findVideoPlayerCoverUrl(node, baseUrl = window.location.href) {
    if (!node || typeof node.getAttribute !== 'function') return '';
    const directCover = firstNonEmpty(
      node.getAttribute('overlay_src'),
      node.getAttribute('poster'),
    );
    if (directCover) {
      return normalizeVideoCoverUrl(directCover, baseUrl);
    }

    const siblingCover = firstNonEmpty(
      node.parentElement?.previousElementSibling?.querySelector?.('img')?.getAttribute?.('src'),
      node.parentElement?.querySelector?.('img')?.getAttribute?.('src'),
      node.closest?.('.pdp_w, .pdp_a6t, .pdp_aa0')?.querySelector?.('img[src*="/cover/"], img[class*="pdp_v1"]')?.getAttribute?.('src'),
    );
    return normalizeVideoCoverUrl(siblingCover, baseUrl);
  }

  function collectDomVideoCandidates(root, collector, options = {}) {
    const scopedRoot = root || document;
    const baseUrl = options.baseUrl || window.location.href;
    const sourceTag = options.sourceTag || 'dom';
    const summary = {
      videoPlayerCount: 0,
      videoPlayerSrcPresent: false,
      videoPlayerOverlaySrcPresent: false,
      videoPlayerSrc: '',
      plainVideoCount: 0,
      blobVideoCount: 0,
    };

    scopedRoot.querySelectorAll('video-player').forEach((node) => {
      summary.videoPlayerCount += 1;
      const swPrefetchParams = safeJsonParse(node.getAttribute('sw_prefetch_params'));
      const hostSrc = node.getAttribute('src') || '';
      const overlaySrc = node.getAttribute('overlay_src') || '';
      if (hostSrc && !hostSrc.startsWith('blob:')) {
        summary.videoPlayerSrcPresent = true;
        if (!summary.videoPlayerSrc) {
          summary.videoPlayerSrc = hostSrc;
        }
      }
      if (overlaySrc) {
        summary.videoPlayerOverlaySrcPresent = true;
      }
      pushCollectedVideoCandidate(collector, {
        videoUrl: hostSrc,
        coverUrl: overlaySrc || findVideoPlayerCoverUrl(node, baseUrl),
        mimeType: swPrefetchParams?.videoContentType || '',
        durationSeconds: swPrefetchParams?.videoDuration,
        source: `${sourceTag}_video_player`,
        baseUrl,
        requireUploadable: options.requireUploadable === true,
      });
    });

    scopedRoot.querySelectorAll('video').forEach((node) => {
      summary.plainVideoCount += 1;
      const rawSrc = node.getAttribute('src') || node.currentSrc || node.src || '';
      if (String(rawSrc || '').startsWith('blob:')) {
        summary.blobVideoCount += 1;
      }
      pushCollectedVideoCandidate(collector, {
        videoUrl: rawSrc,
        coverUrl: node.getAttribute('poster') || '',
        mimeType: node.getAttribute('type') || '',
        durationSeconds: Number.isFinite(node.duration) ? node.duration : null,
        source: sourceTag,
        baseUrl,
        requireUploadable: options.requireUploadable === true,
      });
      node.querySelectorAll('source').forEach((sourceNode) => {
        pushCollectedVideoCandidate(collector, {
          videoUrl: sourceNode.getAttribute('src') || '',
          coverUrl: node.getAttribute('poster') || '',
          mimeType: sourceNode.getAttribute('type') || node.getAttribute('type') || '',
          durationSeconds: Number.isFinite(node.duration) ? node.duration : null,
          source: `${sourceTag}_source`,
          baseUrl,
          requireUploadable: options.requireUploadable === true,
        });
      });
    });

    return summary;
  }

  function getTbTmallVideoProbe(root = document) {
    const host = root?.querySelector?.('#mainPicVideoEl') || null;
    const videox = root?.querySelector?.('#videox-video-el') || null;
    const videoxSrc = videox?.getAttribute?.('src') || videox?.currentSrc || videox?.src || '';
    const plainVideoCount = root?.querySelectorAll?.('video')?.length || 0;
    return {
      readyState: root?.readyState || document.readyState || '',
      hasMainPicVideoEl: Boolean(host),
      hasVideoxVideoEl: Boolean(videox),
      videoxSrcPresent: Boolean(normalizeVideoUrl(videoxSrc, window.location.href)),
      plainVideoCount,
    };
  }

  function minPriceFromRangeList(list) {
    if (!Array.isArray(list)) return null;
    let min = null;
    list.forEach((item) => {
      if (!item) return;
      const value = firstNonEmpty(
        item.price,
        item.discountPrice,
        item.currentPrice,
        item.value,
        item.priceDisplay
      );
      const parsed = parseNumber(value);
      if (parsed === null) return;
      if (min === null || parsed < min) min = parsed;
    });
    return min;
  }

  /**
   * 收集【1688 商品】销售属性，合并结构化目录与销售区域内的已知页面布局。
   * 规则：结构化名称优先，同名属性按值去重；明确的属性标题即使没有按钮值也保留。
   * @param structuredProps 页面结构化 skuProps，不读取普通商品参数
   * @param root 页面 DOM 根节点，仅扫描其中的 #skuSelection
   * @returns 销售属性及有界诊断摘要，供一键和精细采集共用
   */
  function collect1688SalesProperties(structuredProps, root = document) {
    const properties = new Map();
    const text = (value) => typeof value === 'string'
      ? value.trim()
      : (typeof value === 'number' && Number.isFinite(value) ? String(value) : '');
    const firstText = (...values) => values.map(text).find(Boolean) || '';
    const keyOf = (label) => label.replace(/\s+/g, '').replace(/[:：]+$/, '');
    const append = (label, values) => {
      const name = text(label);
      const key = keyOf(name);
      if (!key) return;
      let entry = properties.get(key);
      if (!entry) {
        entry = { label: name, values: [], seen: new Set() };
        properties.set(key, entry);
      }
      values.forEach((value) => {
        const name = text(value);
        if (!name || entry.seen.has(name)) return;
        entry.seen.add(name);
        entry.values.push({ name });
      });
    };
    const structured = Array.isArray(structuredProps) ? structuredProps : [];
    structured.forEach((prop) => {
      if (!prop || typeof prop !== 'object') return;
      append(firstText(prop.prop, prop.propName, prop.name) || '规格',
        Array.isArray(prop.value)
          ? prop.value.map((value) => firstText(value?.name, value?.value, value?.displayName))
          : []);
    });

    const selection = root.querySelector('#skuSelection');
    const layouts = [
      { rows: '.gyp-pro-filter-table tr.filter-item', heading: '.filter-item-label h3' },
      { rows: '.feature-item', heading: '.feature-item-label h3' },
    ];
    const matchCounts = layouts.map(({ rows, heading }) => {
      const nodes = selection ? selection.querySelectorAll(rows) : [];
      nodes.forEach((row) => {
        const label = row.querySelector(heading)?.textContent;
        const values = Array.from(row.querySelectorAll('.sku-filter-button .label-name'))
          .map((node) => text(node.textContent))
          .filter((name) => name !== '全部');
        // 尺码可能使用数量行展示；是否有按钮值不能决定属性标题是否有效。
        append(label, values);
      });
      return nodes.length;
    });
    const skuProps = Array.from(properties.values(), ({ label, values }) => ({ label, values }));
    return {
      skuProps,
      summary: {
        structured_prop_count: structured.length,
        filter_row_count: matchCounts[0],
        feature_row_count: matchCounts[1],
        final_prop_count: skuProps.length,
        labels: skuProps.slice(0, 20).map(({ label }) => label.slice(0, 80)),
      },
    };
  }

  function extract1688StepPricesFromDom() {
    const prices = [];
    const selectors = [
      '#mainPrice .price-comp .price-info.currency',
      '[data-module="od_main_price"] .price-comp .price-info.currency',
      '.module-od-main-price .price-comp .price-info.currency'
    ];
    const nodes = document.querySelectorAll(selectors.join(','));
    nodes.forEach((node) => {
      const spanJoinedText = Array.from(node.querySelectorAll('span'))
        .map((span) => span?.textContent || '')
        .join('');
      const parsed = minPositiveNumber(spanJoinedText) ?? minPositiveNumber(node?.textContent || '');
      if (typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0) {
        prices.push(parsed);
      }
    });
    return prices;
  }

  function parse1688FreightAmount(text) {
    const normalized = normalizeTextContent(text);
    if (!normalized) return null;
    if (/包邮|免运费|免邮/.test(normalized)) return 0;
    if (!/运费|物流|配送|快递|¥|￥|元/.test(normalized)) return null;

    const currencyMatch = normalized.match(/[¥￥]\s*(\d+(?:\.\d+)?)/);
    if (currencyMatch) {
      const amount = parseNumber(currencyMatch[1]);
      return amount !== null && amount >= 0 ? amount : null;
    }

    const yuanMatch = normalized.match(/(\d+(?:\.\d+)?)\s*元/);
    if (yuanMatch) {
      const amount = parseNumber(yuanMatch[1]);
      return amount !== null && amount >= 0 ? amount : null;
    }

    return null;
  }

  function extract1688FreightFromDom(root = document) {
    const selectors = [
      '.service-item.split-border',
      '.service-item',
      '[class*="service"]',
      '[data-module*="service"]',
      '[data-module*="logistic"]',
      '[data-module*="delivery"]'
    ];
    const nodes = [];
    const seen = new Set();

    selectors.forEach((selector) => {
      root.querySelectorAll(selector).forEach((node) => {
        if (!node || seen.has(node)) return;
        seen.add(node);
        nodes.push({ node, selector });
      });
    });

    const freightCandidates = [];
    nodes.forEach(({ node, selector }) => {
      const text = normalizeTextContent(node.textContent || '');
      if (!text || !/运费|物流|配送|快递|包邮|免邮/.test(text)) return;
      freightCandidates.push({
        selector,
        text,
        amount: parse1688FreightAmount(text),
      });
    });

    if (freightCandidates.length === 0) {
      const bodyText = normalizeTextContent(root.body?.innerText || '');
      const bodyMatch = bodyText.match(/(?:运费|物流|配送|快递)\s*[¥￥]?\s*\d+(?:\.\d+)?\s*(?:元)?\s*(?:起)?|包邮|免运费|免邮/);
      if (bodyMatch) {
        freightCandidates.push({
          selector: 'document.body.text',
          text: normalizeTextContent(bodyMatch[0]),
          amount: parse1688FreightAmount(bodyMatch[0]),
        });
      }
    }

    const selected =
      freightCandidates.find((candidate) => candidate.amount !== null) ||
      freightCandidates[0] ||
      null;

    if (!selected) {
      return {
        found: false,
        display_text: null,
        amount_cny: null,
        is_starting_from: false,
        is_free_shipping: false,
        selector: null,
        candidates: [],
      };
    }

    return {
      found: true,
      display_text: selected.text,
      amount_cny: selected.amount,
      is_starting_from: /起|起步|起送/.test(selected.text),
      is_free_shipping: /包邮|免运费|免邮/.test(selected.text),
      selector: selected.selector,
      candidates: freightCandidates.slice(0, 8).map((candidate) => ({
        selector: candidate.selector,
        text: candidate.text,
        amount_cny: candidate.amount,
      })),
    };
  }

  function parseItemIdFromUrl(url) {
    if (!url) return null;
    const normalized = String(url).replace(/&amp;/g, '&');
    const match = normalized.match(/[?&]id=(\d+)/i);
    return match ? match[1] : null;
  }

  function parsePddGoodsIdFromUrl(url) {
    if (!url) return null;
    const normalized = String(url).replace(/&amp;/g, '&');
    const match = normalized.match(/[?&]goods_id=(\d+)/i);
    return match ? match[1] : null;
  }

  function parseWildberriesProductIdFromUrl(url) {
    if (!url) return null;
    const candidates = [String(url).replace(/&amp;/g, '&')];
    try {
      const decoded = decodeURIComponent(String(url));
      if (decoded && !candidates.includes(decoded)) candidates.push(decoded);
    } catch (_) {}

    for (const candidate of candidates) {
      try {
        const parsed = new URL(candidate, window.location.href);
        const nm = parsed.searchParams.get('nm') || parsed.searchParams.get('nmId');
        if (nm && /^\d+$/.test(nm)) return nm;
      } catch (_) {}

      const queryMatch = candidate.match(/[?&](?:nm|nmId)=(\d+)/i);
      if (queryMatch) return queryMatch[1];

      const pathMatch = candidate.match(/\/catalog\/(\d+)\/detail\.aspx/i);
      if (pathMatch) return pathMatch[1];
    }

    return null;
  }

  function buildWildberriesCanonicalUrl(productId) {
    if (!productId) return null;
    return `https://www.wildberries.ru/catalog/${productId}/detail.aspx`;
  }

  function buildCanonicalDetailUrl(platform, itemId) {
    if (!itemId) return null;
    if (platform === 'wildberries') return buildWildberriesCanonicalUrl(itemId);
    if (platform === 'ozon') return `https://www.ozon.ru/product/${itemId}/`;
    if (platform === 'pdd') return `https://mobile.yangkeduo.com/goods.html?goods_id=${itemId}`;
    if (platform === 'amazon') return buildAmazonCanonicalUrl(window.location.href, itemId);
    if (platform === 'tmall') {
      return /tmall\.hk/i.test(String(requestedUrl || window.location.href || ''))
        ? `https://detail.tmall.hk/hk/item.htm?id=${itemId}`
        : `https://detail.tmall.com/item.htm?id=${itemId}`;
    }
    if (platform === 'taobao') return `https://item.taobao.com/item.htm?id=${itemId}`;
    return null;
  }

  function canonicalizeSourceUrl(platform, visitUrl, canonical1688) {
    if (!visitUrl) return visitUrl;
    if (platform === '1688') return canonical1688 || visitUrl;
    if (platform === 'wildberries') {
      const productId = parseWildberriesProductIdFromUrl(visitUrl);
      return buildCanonicalDetailUrl(platform, productId) || visitUrl;
    }
    if (platform === 'ozon') return buildOzonCanonicalUrl(visitUrl) || visitUrl;
    if (platform === 'amazon') return buildAmazonCanonicalUrl(visitUrl) || visitUrl;
    if (platform === 'pdd') {
      const goodsId = parsePddGoodsIdFromUrl(visitUrl);
      return buildCanonicalDetailUrl(platform, goodsId) || visitUrl;
    }

    const itemId = parseItemIdFromUrl(visitUrl);
    const canonical = buildCanonicalDetailUrl(platform, itemId);
    return canonical || visitUrl;
  }

  function getCookieValue(cookieName) {
    if (!cookieName) return '';
    const escapedName = String(cookieName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = String(document.cookie || '').match(new RegExp(`(?:^|;\\s*)${escapedName}=([^;]*)`));
    return match?.[1] ? decodeURIComponent(match[1]) : '';
  }

  function normalizePddPropertyRows(rawValue) {
    if (!Array.isArray(rawValue)) {
      return [];
    }

    return rawValue
      .map((item) => {
        if (!item || typeof item !== 'object') {
          return null;
        }

        const key = normalizeTextContent(firstNonEmpty(item.key, item.name, item.label, item.prop_name));
        const values = Array.isArray(item.values)
          ? item.values
            .map((value) => normalizeTextContent(firstNonEmpty(value?.value, value?.name, value)))
            .filter(Boolean)
          : [normalizeTextContent(firstNonEmpty(item.value, item.text, item.display_value))].filter(Boolean);

        if (!key || values.length === 0) {
          return null;
        }

        return { key, values };
      })
      .filter(Boolean);
  }

  function normalizePddSkuSpecs(rawSpecs) {
    if (Array.isArray(rawSpecs)) {
      return rawSpecs
        .map((item, index) => {
          if (typeof item === 'string') {
            const text = normalizeTextContent(item);
            if (!text) return null;
            const parts = text.split(/[:：]/);
            if (parts.length >= 2) {
              const label = normalizeTextContent(parts.shift());
              const value = normalizeTextContent(parts.join(':'));
              return label && value ? { label, value } : null;
            }
            return { label: `规格${index + 1}`, value: text };
          }

          if (!item || typeof item !== 'object') {
            return null;
          }

          const label = normalizeTextContent(
            firstNonEmpty(item.key, item.spec_key, item.specKey, item.parent_spec_name, item.name, item.label),
          );
          const value = normalizeTextContent(
            firstNonEmpty(item.value, item.spec_value, item.specValue, item.value_name, item.display_value, item.text),
          );
          if (!value) {
            return null;
          }
          return { label: label || `规格${index + 1}`, value };
        })
        .filter(Boolean);
    }

    if (rawSpecs && typeof rawSpecs === 'object') {
      return Object.entries(rawSpecs)
        .map(([label, value], index) => {
          const normalizedLabel = normalizeTextContent(label) || `规格${index + 1}`;
          const normalizedValue = normalizeTextContent(firstNonEmpty(value?.value, value?.name, value));
          return normalizedValue ? { label: normalizedLabel, value: normalizedValue } : null;
        })
        .filter(Boolean);
    }

    return [];
  }

  function collectPddGalleryImageUrls(items) {
    const urls = [];
    (Array.isArray(items) ? items : []).forEach((item) => {
      const candidate = firstNonEmpty(
        item?.url,
        item?.thumbUrl,
        item?.thumb_url,
        item?.imageUrl,
        item?.image_url,
        item?.hdThumbUrl,
        item?.hd_thumb_url,
      );
      if (!candidate) return;
      collectImageUrls(candidate, urls);
    });
    return dedupeUrls(urls);
  }

  function collectPddDomImageUrls(selectors, limit = 30) {
    const urls = [];
    String(selectors || '')
      .split(',')
      .map((selector) => selector.trim())
      .filter(Boolean)
      .forEach((selector) => {
        document.querySelectorAll(selector).forEach((node) => {
          const candidate = firstNonEmpty(
            node.getAttribute?.('data-src'),
            node.getAttribute?.('src'),
            node.currentSrc,
            node.src,
          );
          if (!candidate) return;
          collectImageUrls(candidate, urls);
        });
      });
    return dedupeUrls(urls).slice(0, limit);
  }

  function buildPddSkuProps(rawSkus) {
    const labelValueMap = new Map();
    (Array.isArray(rawSkus) ? rawSkus : []).forEach((item) => {
      const specs = normalizePddSkuSpecs(item?.specs || item?.spec_list || item?.specList || item?.spec);
      specs.forEach((spec) => {
        if (!labelValueMap.has(spec.label)) {
          labelValueMap.set(spec.label, new Set());
        }
        labelValueMap.get(spec.label).add(spec.value);
      });
    });

    return Array.from(labelValueMap.entries()).map(([label, values]) => ({
      label,
      values: Array.from(values).map((value) => ({ name: value })),
    }));
  }

  function normalizePddPriceValue(value, options = {}) {
    const parsed = parseNumber(value);
    if (parsed === null) {
      return null;
    }

    if (options.fromFen === true) {
      return Math.round(parsed) / 100;
    }

    return parsed;
  }

  function collectPddReplayVideos(rawGoods, title, sourceTag) {
    const replayInfo = rawGoods?.ui?.live_section?.float_info?.replay_info;
    const videoCandidates = [];
    if (replayInfo && typeof replayInfo === 'object') {
      pushCollectedVideoCandidate(videoCandidates, {
        videoUrl: firstNonEmpty(
          replayInfo.videoUrl,
          replayInfo.video_url,
          replayInfo.replayUrl,
          replayInfo.replay_url,
          replayInfo.url,
        ),
        coverUrl: firstNonEmpty(
          replayInfo.coverUrl,
          replayInfo.cover_url,
          replayInfo.cover,
          replayInfo.thumbUrl,
          replayInfo.thumb_url,
          replayInfo.imageUrl,
          replayInfo.image_url,
        ),
        title,
        source: `pdd_${sourceTag || 'raw_data'}_replay_info`,
      });
    }

    [
      ...(Array.isArray(rawGoods?.videoGallery) ? rawGoods.videoGallery : []),
      ...(Array.isArray(rawGoods?.descVideoGallery) ? rawGoods.descVideoGallery : []),
    ].forEach((item) => {
      pushCollectedVideoCandidate(videoCandidates, {
        videoUrl: firstNonEmpty(item?.videoUrl, item?.video_url, item?.url),
        coverUrl: firstNonEmpty(item?.url, item?.coverUrl, item?.cover_url, item?.thumbUrl, item?.thumb_url),
        title,
        source: `pdd_${sourceTag || 'raw_data'}`,
      });
    });

    return dedupeCollectedVideos(videoCandidates, 3);
  }

  function buildPddGoodsSnapshot(rawGoods, options = {}) {
    if (!rawGoods || typeof rawGoods !== 'object') {
      return null;
    }

    const goodsId = normalizeTextContent(
      firstNonEmpty(rawGoods.goodsID, rawGoods.goods_id, rawGoods.goodsId, options.goodsId),
    );
    const title = normalizeTextContent(
      firstNonEmpty(rawGoods.goodsName, rawGoods.goods_name, rawGoods.goodsTitle, rawGoods.goods_title, rawGoods.title),
    );
    const topGallery = Array.isArray(rawGoods.topGallery) ? rawGoods.topGallery : [];
    const detailGallery = Array.isArray(rawGoods.detailGallery) ? rawGoods.detailGallery : [];
    const mainImages = collectPddGalleryImageUrls(topGallery);
    const detailImages = collectPddGalleryImageUrls(detailGallery);
    const rawParams = {};
    const propertyRows = normalizePddPropertyRows(rawGoods.goodsProperty || rawGoods.goods_property);
    propertyRows.forEach((row) => {
      rawParams[row.key] = row.values.join('; ');
    });

    const rawSkus = Array.isArray(rawGoods.skus)
      ? rawGoods.skus
      : (Array.isArray(rawGoods.sku) ? rawGoods.sku : []);
    const skus = [];
    const usedSourceSkuIds = new Set();
    rawSkus.forEach((rawSku, index) => {
      if (!rawSku || typeof rawSku !== 'object') {
        return;
      }

      const specs = normalizePddSkuSpecs(rawSku.specs || rawSku.spec_list || rawSku.specList || rawSku.spec);
      const variantProps = {};
      specs.forEach((spec, specIndex) => {
        variantProps[spec.label || `规格${specIndex + 1}`] = spec.value;
      });

      const specName = normalizeTextContent(specs.map((spec) => spec.value).filter(Boolean).join(' '));
      let sourceSkuId = normalizeTextContent(firstNonEmpty(rawSku.skuId, rawSku.sku_id, rawSku.id));
      if (!sourceSkuId) {
        sourceSkuId = specName;
      }
      if (!sourceSkuId || usedSourceSkuIds.has(sourceSkuId)) {
        sourceSkuId = `${sourceSkuId || goodsId || options.goodsId || 'pdd_sku'}_${index + 1}`;
      }
      usedSourceSkuIds.add(sourceSkuId);

      const priceDisplay = normalizePddPriceValue(
        firstNonEmpty(rawSku.groupPrice, rawSku.group_price, rawSku.price, rawSku.normalPrice, rawSku.normal_price),
        { fromFen: options.skuPriceFromFen === true },
      );
      const stock = parseNumber(firstNonEmpty(rawSku.quantity, rawSku.stock, rawSku.left_quantity));
      const inStock =
        stock === null
          ? !(rawSku.is_onsale === 0 || rawSku.isOnsale === false)
          : stock > 0;
      const skuImage = normalizePlatformImageUrl(
        firstNonEmpty(rawSku.thumbUrl, rawSku.thumb_url, rawSku.imageUrl, rawSku.image_url),
      );

      skus.push({
        source_sku_id: sourceSkuId,
        prop_path: specs.length > 0 ? specs.map((spec) => `${spec.label}:${spec.value}`).join(';') : null,
        variant_props: variantProps,
        price_display: priceDisplay ?? null,
        price_after_coupon: null,
        stock: stock ?? (inStock ? 999 : 0),
        in_stock: inStock,
        sku_image: skuImage ? [skuImage] : (mainImages[0] ? [mainImages[0]] : null),
      });
    });

    const skuPrices = skus
      .map((item) => parseNumber(item.price_display))
      .filter((value) => typeof value === 'number' && Number.isFinite(value));
    const productPriceCandidates = [
      normalizePddPriceValue(firstNonEmpty(rawGoods.minGroupPrice, rawGoods.min_group_price, rawGoods.groupPrice, rawGoods.group_price)),
      normalizePddPriceValue(firstNonEmpty(rawGoods.minNormalPrice, rawGoods.min_normal_price, rawGoods.normalPrice, rawGoods.normal_price)),
    ].filter((value) => typeof value === 'number' && Number.isFinite(value));

    return {
      goodsId: goodsId || options.goodsId || null,
      title,
      mainImages,
      detailImages,
      videos: collectPddReplayVideos(rawGoods, title, options.sourceTag),
      rawParams,
      skus,
      skuProps: buildPddSkuProps(rawSkus),
      priceDisplay: skuPrices.length > 0 ? Math.min(...skuPrices) : (productPriceCandidates[0] ?? null),
      sourceSkuId: skus[0]?.source_sku_id || null,
      propertyCount: propertyRows.length,
      topGalleryCount: topGallery.length,
      detailGalleryCount: detailGallery.length,
      videoGalleryCount:
        (Array.isArray(rawGoods.videoGallery) ? rawGoods.videoGallery.length : 0) +
        (Array.isArray(rawGoods.descVideoGallery) ? rawGoods.descVideoGallery.length : 0) +
        (rawGoods?.ui?.live_section?.float_info?.replay_info ? 1 : 0),
    };
  }

  function isGenericPddProductTitle(value) {
    const normalized = normalizeTextContent(value).replace(/\s+/g, '');
    return normalized === '拼多多' || normalized === '拼多多商城';
  }

  function getPddPayloadMissingFields(payload) {
    const title = normalizeTextContent(payload?.title);
    const mainImages = Array.isArray(payload?.mainImages) ? payload.mainImages : [];
    const skus = Array.isArray(payload?.skus) ? payload.skus : [];
    const realSkus = skus.filter((sku) => {
      const sourceSkuId = normalizeTextContent(sku?.source_sku_id);
      return sourceSkuId && !/^simple_/i.test(sourceSkuId);
    });
    const missingFields = [];

    if (!title || isGenericPddProductTitle(title)) missingFields.push('title');
    if (mainImages.length === 0) missingFields.push('images');
    if (realSkus.length === 0) missingFields.push('skus');
    if (
      !(parseNumber(payload?.priceDisplay) > 0) &&
      !realSkus.some((sku) => parseNumber(sku?.price_display) > 0)
    ) {
      missingFields.push('price');
    }
    return missingFields;
  }

  function isCompletePddPayload(payload) {
    return getPddPayloadMissingFields(payload).length === 0;
  }

  function readPddGoodsRuntimeInfo() {
    const paths = [
      ['window.rawData.store.initDataObj.goods', window.rawData?.store?.initDataObj?.goods],
      ['window.rawData.store.goods', window.rawData?.store?.goods],
      ['window.rawData.goods', window.rawData?.goods],
    ];
    const matched = paths.find(([, value]) => value && typeof value === 'object') || null;
    return {
      goods: matched ? matched[1] : null,
      path: matched ? matched[0] : '',
    };
  }

  function readPddGoodsFromRuntime() {
    return readPddGoodsRuntimeInfo().goods;
  }

  async function fetchPddGoodsFallback(goodsId) {
    const pdduid = normalizeTextContent(getCookieValue('pdd_user_id'));
    if (!pdduid || !goodsId) {
      throw new Error(!pdduid ? 'pdd_user_id_missing' : 'goods_id_missing');
    }

    const response = await fetch(
      `${window.location.origin}/proxy/api/api/oak/integration/render/sku?pdduid=${encodeURIComponent(pdduid)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          page_version: 7,
          _component_version: 2,
          hostname: window.location.origin,
          front_supports: [
            'front_promo_price',
            'sku_selector_toast',
            'group_tip_end_time',
            'custom_sku',
            'goods_reminder',
            'morgan_suffix',
            'goods_reminder_click',
          ],
          goods_id: goodsId,
          page_from: 0,
          _oak_stage: 'mall_page',
        }),
      },
    );

    if (!response.ok) {
      throw new Error(`fallback_http_${response.status}`);
    }

    const payload = await response.json().catch(() => null);
    if (!payload?.goods) {
      return null;
    }

    return {
      goodsID: goodsId,
      goodsName: firstNonEmpty(payload.goods.goods_name, payload.goods.goodsName),
      goodsProperty: Array.isArray(payload.goods.goods_property)
        ? payload.goods.goods_property.map((item) => ({
          key: item?.key,
          values: Array.isArray(item?.values) ? item.values : [],
        }))
        : [],
      topGallery: collectPddDomImageUrls('.PPuOGFfM img, [class*="goodsBanner"] img, [class*="goodsImg"] img', 25)
        .map((url) => ({ url })),
      detailGallery: collectPddDomImageUrls('.UhNRiWLO img, [class*="goodsDetails"] img, [class*="goodsDetail"] img', 40)
        .map((url) => ({ url })),
      skus: Array.isArray(payload.sku)
        ? payload.sku.map((item) => ({
          specs: Array.isArray(item?.specs) ? item.specs : [],
          thumbUrl: firstNonEmpty(item?.thumb_url, item?.thumbUrl),
          groupPrice: normalizePddPriceValue(firstNonEmpty(item?.group_price, item?.groupPrice), { fromFen: true }),
          skuId: firstNonEmpty(item?.sku_id, item?.skuId, item?.id),
          quantity: item?.quantity,
          is_onsale: item?.is_onsale,
        }))
        : [],
    };
  }

  function md5Hex(input) {
    function cmn(q, a, b, x, s, t) {
      a = add32(add32(a, q), add32(x, t));
      return add32((a << s) | (a >>> (32 - s)), b);
    }

    function ff(a, b, c, d, x, s, t) {
      return cmn((b & c) | (~b & d), a, b, x, s, t);
    }

    function gg(a, b, c, d, x, s, t) {
      return cmn((b & d) | (c & ~d), a, b, x, s, t);
    }

    function hh(a, b, c, d, x, s, t) {
      return cmn(b ^ c ^ d, a, b, x, s, t);
    }

    function ii(a, b, c, d, x, s, t) {
      return cmn(c ^ (b | ~d), a, b, x, s, t);
    }

    function md5cycle(x, k) {
      let a = x[0];
      let b = x[1];
      let c = x[2];
      let d = x[3];

      a = ff(a, b, c, d, k[0], 7, -680876936);
      d = ff(d, a, b, c, k[1], 12, -389564586);
      c = ff(c, d, a, b, k[2], 17, 606105819);
      b = ff(b, c, d, a, k[3], 22, -1044525330);
      a = ff(a, b, c, d, k[4], 7, -176418897);
      d = ff(d, a, b, c, k[5], 12, 1200080426);
      c = ff(c, d, a, b, k[6], 17, -1473231341);
      b = ff(b, c, d, a, k[7], 22, -45705983);
      a = ff(a, b, c, d, k[8], 7, 1770035416);
      d = ff(d, a, b, c, k[9], 12, -1958414417);
      c = ff(c, d, a, b, k[10], 17, -42063);
      b = ff(b, c, d, a, k[11], 22, -1990404162);
      a = ff(a, b, c, d, k[12], 7, 1804603682);
      d = ff(d, a, b, c, k[13], 12, -40341101);
      c = ff(c, d, a, b, k[14], 17, -1502002290);
      b = ff(b, c, d, a, k[15], 22, 1236535329);

      a = gg(a, b, c, d, k[1], 5, -165796510);
      d = gg(d, a, b, c, k[6], 9, -1069501632);
      c = gg(c, d, a, b, k[11], 14, 643717713);
      b = gg(b, c, d, a, k[0], 20, -373897302);
      a = gg(a, b, c, d, k[5], 5, -701558691);
      d = gg(d, a, b, c, k[10], 9, 38016083);
      c = gg(c, d, a, b, k[15], 14, -660478335);
      b = gg(b, c, d, a, k[4], 20, -405537848);
      a = gg(a, b, c, d, k[9], 5, 568446438);
      d = gg(d, a, b, c, k[14], 9, -1019803690);
      c = gg(c, d, a, b, k[3], 14, -187363961);
      b = gg(b, c, d, a, k[8], 20, 1163531501);
      a = gg(a, b, c, d, k[13], 5, -1444681467);
      d = gg(d, a, b, c, k[2], 9, -51403784);
      c = gg(c, d, a, b, k[7], 14, 1735328473);
      b = gg(b, c, d, a, k[12], 20, -1926607734);

      a = hh(a, b, c, d, k[5], 4, -378558);
      d = hh(d, a, b, c, k[8], 11, -2022574463);
      c = hh(c, d, a, b, k[11], 16, 1839030562);
      b = hh(b, c, d, a, k[14], 23, -35309556);
      a = hh(a, b, c, d, k[1], 4, -1530992060);
      d = hh(d, a, b, c, k[4], 11, 1272893353);
      c = hh(c, d, a, b, k[7], 16, -155497632);
      b = hh(b, c, d, a, k[10], 23, -1094730640);
      a = hh(a, b, c, d, k[13], 4, 681279174);
      d = hh(d, a, b, c, k[0], 11, -358537222);
      c = hh(c, d, a, b, k[3], 16, -722521979);
      b = hh(b, c, d, a, k[6], 23, 76029189);
      a = hh(a, b, c, d, k[9], 4, -640364487);
      d = hh(d, a, b, c, k[12], 11, -421815835);
      c = hh(c, d, a, b, k[15], 16, 530742520);
      b = hh(b, c, d, a, k[2], 23, -995338651);

      a = ii(a, b, c, d, k[0], 6, -198630844);
      d = ii(d, a, b, c, k[7], 10, 1126891415);
      c = ii(c, d, a, b, k[14], 15, -1416354905);
      b = ii(b, c, d, a, k[5], 21, -57434055);
      a = ii(a, b, c, d, k[12], 6, 1700485571);
      d = ii(d, a, b, c, k[3], 10, -1894986606);
      c = ii(c, d, a, b, k[10], 15, -1051523);
      b = ii(b, c, d, a, k[1], 21, -2054922799);
      a = ii(a, b, c, d, k[8], 6, 1873313359);
      d = ii(d, a, b, c, k[15], 10, -30611744);
      c = ii(c, d, a, b, k[6], 15, -1560198380);
      b = ii(b, c, d, a, k[13], 21, 1309151649);
      a = ii(a, b, c, d, k[4], 6, -145523070);
      d = ii(d, a, b, c, k[11], 10, -1120210379);
      c = ii(c, d, a, b, k[2], 15, 718787259);
      b = ii(b, c, d, a, k[9], 21, -343485551);

      x[0] = add32(a, x[0]);
      x[1] = add32(b, x[1]);
      x[2] = add32(c, x[2]);
      x[3] = add32(d, x[3]);
    }

    function md5blk(s) {
      const md5blks = [];
      for (let i = 0; i < 64; i += 4) {
        md5blks[i >> 2] =
          s.charCodeAt(i) +
          (s.charCodeAt(i + 1) << 8) +
          (s.charCodeAt(i + 2) << 16) +
          (s.charCodeAt(i + 3) << 24);
      }
      return md5blks;
    }

    function md51(s) {
      let n = s.length;
      const state = [1732584193, -271733879, -1732584194, 271733878];
      let i;
      for (i = 64; i <= n; i += 64) {
        md5cycle(state, md5blk(s.substring(i - 64, i)));
      }
      s = s.substring(i - 64);
      const tail = new Array(16).fill(0);
      for (i = 0; i < s.length; i += 1) {
        tail[i >> 2] |= s.charCodeAt(i) << ((i % 4) << 3);
      }
      tail[i >> 2] |= 0x80 << ((i % 4) << 3);
      if (i > 55) {
        md5cycle(state, tail);
        for (i = 0; i < 16; i += 1) tail[i] = 0;
      }
      tail[14] = n * 8;
      md5cycle(state, tail);
      return state;
    }

    function rhex(n) {
      const hexChr = '0123456789abcdef';
      let s = '';
      for (let j = 0; j < 4; j += 1) {
        s += hexChr.charAt((n >> (j * 8 + 4)) & 0x0f) + hexChr.charAt((n >> (j * 8)) & 0x0f);
      }
      return s;
    }

    function hex(x) {
      return x.map(rhex).join('');
    }

    function add32(a, b) {
      return (a + b) & 0xffffffff;
    }

    return hex(md51(String(input)));
  }

  function extractMtopToken() {
    const cookieMatch = document.cookie.match(/(?:^|;\s*)_m_h5_tk=([^;]+)/);
    if (!cookieMatch || !cookieMatch[1]) return null;
    const rawToken = decodeURIComponent(cookieMatch[1]);
    return rawToken.includes('_') ? rawToken.split('_')[0] : rawToken;
  }

  function buildTbTmallApiRequest(platform, itemId, token) {
    const timestamp = Date.now();
    const params = new URLSearchParams(window.location.search || '');
    const queryParams = (window.location.search || '').replace(/^\?/, '');
    const abbucket = params.get('abbucket') || '';
    const ns = params.get('ns') || params.get('rn') || '';
    const spm = params.get('spm') || '';
    const scm = params.get('scm') || '';
    const detailPayload = JSON.stringify({
      id: itemId,
      detail_v: '3.3.2',
      exParams: JSON.stringify({
        abbucket,
        id: itemId,
        ns,
        spm,
        scm,
        queryParams,
        domain: window.location.origin,
        path_name: window.location.pathname || '/item.htm',
      }),
    });
    const descPayload = JSON.stringify({
      abbucket,
      id: itemId,
      ns,
      spm,
      detail_v: '3.3.0',
      preferWireless: 'true',
    });
    const appKey = '12574478';
    const detailSign = md5Hex(`${token}&${timestamp}&${appKey}&${detailPayload}`);
    const descSign = md5Hex(`${token}&${timestamp}&${appKey}&${descPayload}`);
    const currentHost = window.location.hostname || '';
    const isTmallHongKong = /tmall\.hk/i.test(currentHost);
    const host = platform === 'tmall'
      ? (isTmallHongKong ? 'h5api.m.tmall.hk' : 'h5api.m.tmall.com')
      : window.location.href.includes('/detail.taobao.com/hk/item.htm?')
        ? 'h5api.m.taobao.hk'
        : 'h5api.m.taobao.com';

    return {
      host,
      detailPayload,
      descPayload,
      dataUrl: `https://${host}/h5/mtop.taobao.pcdetail.data.get/1.0/?jsv=2.6.1&appKey=${appKey}&t=${timestamp}&sign=${detailSign}&api=mtop.taobao.pcdetail.data.get&v=1.0&ttid=2022%40taobao_litepc_9.17.0&isSec=0&ecode=0&timeout=10000&preventFallback=true&AntiFlood=true&AntiCreep=true&H5Request=true&type=json&dataType=json&data=${escape(detailPayload)}`,
      detailUrl: `https://${host}/h5/mtop.taobao.detail.getdesc/7.0/?jsv=2.7.0&appKey=${appKey}&t=${timestamp}&sign=${descSign}&api=mtop.taobao.detail.getdesc&v=7.0&isSec=0&ecode=0&timeout=10000&dataType=json&valueType=string&ttid=2022%40taobao_litepc_9.17.0&AntiFlood=true&AntiCreep=true&preventFallback=true&type=json&data=${escape(descPayload)}`,
    };
  }

  function validateTbTmallDetailResult(detailResult) {
    const ret = Array.isArray(detailResult?.ret)
      ? detailResult.ret.map((value) => String(value || '').trim()).filter(Boolean)
      : [];
    const failure = ret.find((value) => /(?:^|::)FAIL|ILLEGAL_ACCESS|TOKEN|SESSION_EXPIRED/i.test(value));
    if (failure) {
      return { ok: false, reason: failure };
    }
    const item = detailResult?.data?.item;
    const images = Array.isArray(item?.images) ? item.images.filter(Boolean) : [];
    if (!item || !normalizeTextContent(item?.title) || images.length === 0) {
      return { ok: false, reason: ret[0] || 'MTOP_EMPTY_ITEM' };
    }
    return { ok: true, reason: ret[0] || 'SUCCESS' };
  }

  function collectTbTmallApiVideoCandidates(item, collector, options = {}) {
    if (!Array.isArray(collector) || !item || typeof item !== 'object') {
      return;
    }

    const videos = Array.isArray(item.videos) ? item.videos : [];
    const baseUrl = options.baseUrl || window.location.href;
    const sourceTag = options.sourceTag || 'tb_tmall_api_item_videos';
    const defaultTitle = firstNonEmpty(item.title, item.name);

    videos.forEach((video) => {
      if (!video || typeof video !== 'object') return;

      pushCollectedVideoCandidate(collector, {
        videoUrl: firstNonEmpty(
          video.url,
          video.videoUrl,
          video.video_url,
          video.playUrl,
          video.play_url,
          video.resourceUrl,
          video.resource_url,
          video.downloadUrl,
          video.download_url,
          video.src
        ),
        coverUrl: firstNonEmpty(
          video.coverUrl,
          video.cover_url,
          video.posterUrl,
          video.poster_url,
          video.poster,
          video.videoThumbnailUrl,
          video.video_thumbnail_url,
          video.thumbnailUrl,
          video.thumbnail_url,
          video.picUrl,
          video.pic_url,
          video.imageUrl,
          video.image_url,
          video.image
        ),
        title: firstNonEmpty(video.title, video.name, defaultTitle),
        mimeType: firstNonEmpty(
          video.mimeType,
          video.mime_type,
          video.contentType,
          video.content_type,
          video.type
        ),
        durationSeconds: firstNonEmpty(
          video.durationSeconds,
          video.duration_seconds,
          video.videoDuration,
          video.video_duration,
          video.duration
        ),
        source: sourceTag,
        baseUrl,
        acceptAnyHttpUrl: true,
      });
    });
  }

  /**
   * 按布局顺序提取【淘宝／天猫详情】图片；仅无可用布局时沿用旧字典遍历。
   * @param {object} descResult getdesc 响应，layout 中的 ID 引用 componentData 组件
   * @returns {{text: string, images: string[]}} 详情文字及保留首次出现位置的图片列表
   */
  function extractTbTmallDescription(descResult) {
    const componentData = descResult?.data?.components?.componentData;
    const textChunks = [];
    const imageUrls = [];

    if (!componentData || typeof componentData !== 'object') {
      return { text: '', images: [] };
    }

    const appendRichText = (value) => {
      if (!value) return;
      const html = String(value);
      const text = html
        .replace(/<[^>]*>/g, ' ')
        .replace(/&[a-zA-Z0-9#]+;/g, ' ')
        .replace(/[\r\n\t]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) textChunks.push(text);

      const matches = html.match(/<img[^>]+src=["']([^"']+)["']/gi) || [];
      matches.forEach((entry) => {
        const match = entry.match(/src=["']([^"']+)["']/i);
        const clean = normalizePlatformImageUrl(match?.[1]) || normalizeImageUrl(match?.[1]);
        if (clean) imageUrls.push(clean);
      });
    };

    const appendComponentImage = (component) => {
      const picUrl = firstNonEmpty(component?.model?.picUrl, component?.model?.imageUrl, component?.model?.src);
      const clean = normalizePlatformImageUrl(picUrl) || normalizeImageUrl(picUrl);
      if (clean) imageUrls.push(clean);
    };

    const layout = descResult?.data?.components?.layout;
    const layoutIds = Array.isArray(layout) ? layout.map((entry) => entry?.ID).filter((id) =>
      (typeof id === 'string' && id.trim().length > 0) || (typeof id === 'number' && Number.isFinite(id))) : [];
    if (layoutIds.length > 0) {
      // 布局是展示顺序的唯一依据；缺失引用只跳过，不能追加隐藏组件或提前插入富文本。
      layoutIds.forEach((id) => {
        if (!Object.prototype.hasOwnProperty.call(componentData, id)) return;
        const component = componentData[id];
        if (!component || typeof component !== 'object') return;
        appendRichText(component?.model?.text);
        appendComponentImage(component);
      });
    } else {
      // 旧接口未提供可用布局时，保留原先的富文本优先与字典遍历行为。
      appendRichText(componentData.desc_richtext_pc?.model?.text);
      Object.values(componentData).forEach(appendComponentImage);
    }

    return {
      text: textChunks.join(' ').trim(),
      images: Array.from(new Set(imageUrls)),
    };
  }

  function extractTbTmallAttributes(platform, detailResult) {
    if (platform === 'tmall') {
      const infos = detailResult?.data?.componentsVO?.extensionInfoVO?.infos;
      const baseProps = Array.isArray(infos)
        ? infos.find((item) => item?.type === 'BASE_PROPS')?.items || []
        : [];
      return baseProps
        .map((item) => ({
          name: firstNonEmpty(item?.title, item?.name),
          value: Array.isArray(item?.text) ? item.text.join(';') : firstNonEmpty(item?.text, item?.value),
        }))
        .filter((item) => item.name && item.value);
    }

    const basicParams = detailResult?.data?.plusViewVO?.industryParamVO?.basicParamList;
    return (Array.isArray(basicParams) ? basicParams : [])
      .map((item) => ({
        name: firstNonEmpty(item?.propertyName, item?.name),
        value: firstNonEmpty(item?.valueName, item?.value),
      }))
      .filter((item) => item.name && item.value);
  }

  function extractTbTmallPriceFallback() {
    const selectors = [
      '[class*="Price--priceText--"]',
      '[class*="--priceText--"]',
      '[class*="highlightPrice"]',
      '.tm-price',
    ];
    for (const selector of selectors) {
      const value = parseNumber(document.querySelector(selector)?.textContent || '');
      if (value !== null) return value;
    }
    return 0;
  }

  function parseJsonLikeValue(value) {
    if (!value) return null;
    if (typeof value === 'object') return value;

    try {
      return JSON.parse(decodeHtmlEntities(String(value)));
    } catch (_) {
      return null;
    }
  }

  function normalizeTextContent(value) {
    if (value === undefined || value === null) return '';
    return String(value)
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getDocumentTitle(root = document) {
    return normalizeTextContent(root?.title || root?.querySelector?.('title')?.textContent || '');
  }

  function getDocumentBodyText(root = document, maxLength = 0) {
    const text = normalizeTextContent(root?.body?.innerText || root?.body?.textContent || '');
    return maxLength > 0 ? text.slice(0, maxLength) : text;
  }

  function applyBaseUrlToDocument(root, baseUrl) {
    if (!root?.head || !baseUrl) return root;
    let baseNode = root.querySelector('base');
    if (!baseNode) {
      baseNode = root.createElement('base');
      root.head.insertBefore(baseNode, root.head.firstChild || null);
    }
    baseNode.setAttribute('href', baseUrl);
    return root;
  }

  function createDetachedHtmlDocument(html = '', baseUrl = '') {
    const parser = new DOMParser();
    const root = parser.parseFromString(String(html || ''), 'text/html');
    return applyBaseUrlToDocument(root, baseUrl);
  }

  function hasOzonProductShell(root = document, pageUrl = window.location.href) {
    const currentUrl = String(pageUrl || '');
    const pathname = (() => {
      try {
        return new URL(currentUrl, window.location.href).pathname || '';
      } catch (_) {
        return currentUrl;
      }
    })();

    return Boolean(
      /\/product\/(?:[^/]+-)?\d+(?:\/|$)/i.test(pathname) ||
      root?.querySelector?.('[data-widget="webProductHeading"], [id^="state-webProductHeading-"], h1')
    );
  }

  function analyzeOzonPageSignals(root = document, pageUrl = window.location.href, options = {}) {
    const title = normalizeTextContent(
      options.title !== undefined ? options.title : getDocumentTitle(root)
    );
    const bodyText = normalizeTextContent(
      options.bodyText !== undefined ? options.bodyText : getDocumentBodyText(root, 4000)
    );
    const hasPasswordInput = siteAuthSignals.hasPasswordInput === true;
    const hasProductShell = hasOzonProductShell(root, pageUrl);
    const hasGallerySignal =
      hasOzonGalleryDomContent(root) || hasOzonGalleryStateData(findOzonDomState('webGallery', root));
    const hasSchemaProduct = Boolean(extractOzonSchemaProduct(root));
    const hasOgTitle = Boolean(root?.querySelector?.('meta[property="og:title"]')?.getAttribute('content'));
    const hasAspectsSignal = Boolean(
      root?.querySelector?.('[data-widget="webAspects"], [id^="state-webAspects-"], [id^="state-webAspectsModal-"]')
    );
    const hasListPageSignal = Boolean(
      root?.querySelector?.('[data-widget="skuGridSimple"] .tile-root, .tile-root a[href*="/product/"]')
    );
    const hasRecognizableProductSignal = Boolean(
      hasProductShell ||
      hasGallerySignal ||
      hasSchemaProduct ||
      hasOgTitle ||
      hasAspectsSignal ||
      hasListPageSignal
    );
    const looksLikeLoginUrl =
      /^https?:\/\/id\.ozon\.ru/i.test(String(pageUrl || '')) ||
      /\/my\/login|\/login(?:\b|\/|\.|_)/i.test(String(pageUrl || ''));
    const looksLikeLoginTitle = /^(вход|войти|sign in|signin|login)$/i.test(title);
    const bodyLooksLikeLogin =
      /войти|вход|авторизац|подтвердите|подтверждение|verification|security check|captcha|robot check|two-factor|2fa/i.test(bodyText);

    let loginDetected = false;
    let loginReason = '';
    if (looksLikeLoginUrl) {
      loginDetected = true;
      loginReason = 'login_url';
    } else if (!hasRecognizableProductSignal && looksLikeLoginTitle) {
      loginDetected = true;
      loginReason = 'login_title';
    } else if (!hasRecognizableProductSignal && hasPasswordInput) {
      loginDetected = true;
      loginReason = 'password_input';
    } else if (!hasRecognizableProductSignal && bodyLooksLikeLogin) {
      loginDetected = true;
      loginReason = 'login_text';
    }

    return {
      title,
      bodyText,
      bodyExcerpt: bodyText.slice(0, 600),
      hasPasswordInput,
      hasProductShell,
      hasGallerySignal,
      hasSchemaProduct,
      hasOgTitle,
      hasAspectsSignal,
      hasListPageSignal,
      hasRecognizableProductSignal,
      looksLikeLoginUrl,
      looksLikeLoginTitle,
      bodyLooksLikeLogin,
      loginDetected,
      loginReason,
    };
  }

  function buildOzonCollectGuardDetails(options = {}) {
    const detailDocumentFetch = options?.detailDocumentFetch && typeof options.detailDocumentFetch === 'object'
      ? options.detailDocumentFetch
      : {};
    const detailAnalysis = detailDocumentFetch.analysis && typeof detailDocumentFetch.analysis === 'object'
      ? detailDocumentFetch.analysis
      : {};
    return {
      requested_url: typeof options?.requestedUrl === 'string' ? options.requestedUrl : '',
      fetched_url: typeof detailDocumentFetch.url === 'string' ? detailDocumentFetch.url : '',
      fetched_status: Number.isFinite(Number(detailDocumentFetch.status)) ? Number(detailDocumentFetch.status) : 0,
      fetched_title: typeof detailDocumentFetch.title === 'string' ? detailDocumentFetch.title : '',
      has_product_shell: detailAnalysis.hasProductShell === true,
      has_gallery_signal: detailAnalysis.hasGallerySignal === true,
      has_schema_product: detailAnalysis.hasSchemaProduct === true,
      has_recognizable_product_signal: detailAnalysis.hasRecognizableProductSignal === true,
      entrypoint_detail_ok: options?.entrypointDetailOk === true,
      entrypoint_modal_ok: options?.entrypointModalOk === true,
      has_entrypoint_heading: options?.hasEntrypointHeading === true,
      has_entrypoint_gallery: options?.hasEntrypointGallery === true,
      has_entrypoint_aspects: options?.hasEntrypointAspects === true,
      login_reason: typeof detailAnalysis.loginReason === 'string' ? detailAnalysis.loginReason : '',
      fetch_error: typeof detailDocumentFetch.error === 'string' ? detailDocumentFetch.error : '',
      body_excerpt: typeof detailAnalysis.bodyExcerpt === 'string' ? detailAnalysis.bodyExcerpt : '',
    };
  }

  /**
   * 传播 OZON 限速模块的明确终止错误和采集任务总超时。
   * @param {unknown} error 请求或响应读取抛出的错误。
   * @returns {void} 局部网络失败和单次请求超时交给调用方重试或降级。
   */
  function rethrowOzonRequestStop(error) {
    // 总截止时间由任务信号和时钟决定，单次请求的 DOMException 也可能带数字 code。
    assertScrapeActive();
    if (['ozon_not_logged_in', 'captcha_required', 'rate_limited', 'permission_denied', 'ozon_redirect'].includes(error?.code)) {
      throw error;
    }
  }

  async function fetchOzonDetailDocument(targetUrl, options = {}) {
    const normalizedTargetUrl = resolveUrlWithBase(targetUrl, window.location.href);
    const emptyDocument = createDetachedHtmlDocument('', normalizedTargetUrl);
    const timeoutMs = Number.isFinite(options?.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : 0;
    if (!normalizedTargetUrl) {
      return {
        ok: false,
        status: 0,
        url: '',
        document: emptyDocument,
        title: '',
        loginDetected: false,
        analysis: analyzeOzonPageSignals(emptyDocument, normalizedTargetUrl, {
          title: '',
          bodyText: '',
        }),
        error: 'missing_target_url',
      };
    }

    try {
      const response = await fetchWithTimeout(normalizedTargetUrl, {
        credentials: 'include',
        redirect: 'follow',
      }, timeoutMs);
      const html = await response.text();
      const finalUrl = resolveUrlWithBase(response.url || normalizedTargetUrl, normalizedTargetUrl);
      const parsedDocument = createDetachedHtmlDocument(html, finalUrl || normalizedTargetUrl);
      const title = getDocumentTitle(parsedDocument);
      const bodyText = getDocumentBodyText(parsedDocument, 4000);
      const analysis = analyzeOzonPageSignals(parsedDocument, finalUrl || normalizedTargetUrl, {
        title,
        bodyText,
      });
      return {
        ok: response.ok,
        status: response.status,
        url: finalUrl || normalizedTargetUrl,
        document: parsedDocument,
        title,
        loginDetected: analysis.loginDetected,
        analysis,
        error: response.ok ? '' : `HTTP_${response.status}`,
      };
    } catch (error) {
      rethrowOzonRequestStop(error);
      // HTML 请求失败时保留空文档，调用方仍可使用已有的接口和页面数据。
      return {
        ok: false,
        status: 0,
        url: normalizedTargetUrl,
        document: emptyDocument,
        title: '',
        loginDetected: false,
        analysis: analyzeOzonPageSignals(emptyDocument, normalizedTargetUrl, {
          title: '',
          bodyText: '',
        }),
        error: typeof error?.message === 'string' ? error.message : String(error || ''),
      };
    }
  }

  function findOzonWidgetState(widgetStates, prefix) {
    if (!widgetStates || typeof widgetStates !== 'object') return null;
    const key = Object.keys(widgetStates).find((item) => item.startsWith(prefix));
    if (!key) return null;
    return parseJsonLikeValue(widgetStates[key]);
  }

  function findOzonWidgetStates(widgetStates, prefix) {
    if (!widgetStates || typeof widgetStates !== 'object') return [];
    return Object.entries(widgetStates)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => ({
        key,
        value: parseJsonLikeValue(value),
      }))
      .filter((item) => item.value !== null && item.value !== undefined);
  }

  function findOzonDomState(prefix, root = document) {
    const node = root?.querySelector?.(`[id^="state-${prefix}-"]`);
    if (!node) return null;
    return parseJsonLikeValue(node.getAttribute('data-state'));
  }

  function findOzonDomStates(prefix, root = document) {
    return Array.from(root?.querySelectorAll?.(`[id^="state-${prefix}-"]`) || [])
      .map((node) => ({
        key: node.id || '',
        value: parseJsonLikeValue(node.getAttribute('data-state')),
      }))
      .filter((item) => item.value !== null && item.value !== undefined);
  }

  async function fetchOzonEntryPointState(pagePath, options = {}) {
    if (!pagePath) return null;
    const maxAttempts = Number.isFinite(options?.maxAttempts) && options.maxAttempts > 0
      ? options.maxAttempts
      : 2;
    const retryDelayMs = Number.isFinite(options?.retryDelayMs) && options.retryDelayMs >= 0
      ? options.retryDelayMs
      : 180;
    const timeoutMs = Number.isFinite(options?.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : 0;
    const origins = Array.from(new Set([
      window.location.origin || 'https://www.ozon.ru',
      'https://www.ozon.ru',
    ]));

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      for (const origin of origins) {
        try {
          const response = await fetchWithTimeout(
            `${origin}/api/entrypoint-api.bx/page/json/v2?url=${encodeURIComponent(pagePath)}`,
            {},
            timeoutMs,
          );
          if (!response.ok) continue;
          return await response.json();
        } catch (error) {
          rethrowOzonRequestStop(error);
          // 单次请求超时和其他网络问题继续尝试候选地址，耗尽后由调用方降级。
        }
      }

      if (attempt < maxAttempts - 1 && retryDelayMs > 0) {
        await sleep(retryDelayMs);
      }
    }

    return null;
  }

  function extractTbTmallUrlParamFallback(...urls) {
    const paramsList = urls
      .filter(Boolean)
      .map((url) => {
        try {
          return new URL(String(url), window.location.href).searchParams;
        } catch (_) {
          return null;
        }
      })
      .filter(Boolean);
    paramsList.push(new URLSearchParams(window.location.search || ''));
    const imageUrls = [];
    let skuId = '';
    let title = '';
    let price = null;

    paramsList.forEach((params) => {
      [
        params.get('pic_path'),
        params.get('picPath'),
        params.get('pic_url'),
        params.get('picUrl'),
      ].forEach((value) => {
        const clean = normalizePlatformImageUrl(value);
        if (clean) imageUrls.push(clean);
      });
      skuId = skuId || normalizeTextContent(params.get('skuId') || params.get('sku_id') || '');
      title = title || normalizeTextContent(params.get('title') || '');
      price = price ?? parseNumber(params.get('price'));
    });

    return {
      skuId,
      title,
      price,
      imageUrls: dedupeUrls(imageUrls),
    };
  }

  function applyTbTmallUrlParamFallback(resultPayload, options = {}) {
    const sourceUrl = options.sourceUrl || requestedUrl || window.location.href;
    const visitUrl = options.visitUrl || window.location.href;
    const itemId = parseItemIdFromUrl(sourceUrl) || parseItemIdFromUrl(visitUrl);
    const fallback = extractTbTmallUrlParamFallback(sourceUrl, visitUrl);
    if (!itemId || fallback.imageUrls.length === 0) {
      return false;
    }

    const fallbackPlatform = resultPayload.source_platform === 'taobao' ? 'taobao' : 'tmall';
    resultPayload.source_platform = fallbackPlatform;
    resultPayload.source_url = buildCanonicalDetailUrl(fallbackPlatform, itemId) || sourceUrl || resultPayload.source_url;
    resultPayload.source_title = fallback.title || resultPayload.source_title;
    resultPayload.main_images = dedupeUrls([
      ...fallback.imageUrls,
      ...(Array.isArray(resultPayload.main_images) ? resultPayload.main_images : []),
    ]).slice(0, 25);
    if (!Array.isArray(resultPayload.skus) || resultPayload.skus.length === 0) {
      resultPayload.skus = [{
        source_sku_id: fallback.skuId || `simple_${itemId}`,
        prop_path: null,
        variant_props: {},
        price_display: fallback.price,
        price_after_coupon: null,
        stock: 999,
        in_stock: true,
        sku_image: resultPayload.main_images[0] ? [resultPayload.main_images[0]] : null,
      }];
    }
    if (!resultPayload.price_display && fallback.price !== null) {
      resultPayload.price_display = fallback.price;
    }
    resultPayload.source_sku_id = resultPayload.source_sku_id || resultPayload.skus[0]?.source_sku_id || fallback.skuId || null;
    resultPayload.raw_payload = {
      ...(resultPayload.raw_payload && typeof resultPayload.raw_payload === 'object' ? resultPayload.raw_payload : {}),
      platform: fallbackPlatform,
      item_id: itemId,
      url_sku_id: fallback.skuId || null,
      url_pic_path_count: fallback.imageUrls.length,
      url_param_fallback: true,
      url_param_fallback_reason: options.reason || 'url_params',
    };
    resultPayload.collect_debug.push({
      type: 'tb_tmall_url_param_fallback',
      details: {
        item_id: itemId,
        image_count: fallback.imageUrls.length,
        has_title: Boolean(fallback.title),
        has_price: fallback.price !== null,
        reason: options.reason || 'url_params',
      },
    });
    return true;
  }

  function resolveOzonState(apiPayload, prefix, root = document) {
    return findOzonWidgetState(apiPayload?.widgetStates, prefix) || findOzonDomState(prefix, root);
  }

  function resolveOzonStates(apiPayload, prefix, root = document) {
    const states = [
      ...findOzonWidgetStates(apiPayload?.widgetStates, prefix),
      ...findOzonDomStates(prefix, root),
    ];
    const seen = new Set();
    return states.filter((item) => {
      const key = `${item.key}:${JSON.stringify(item.value).slice(0, 500)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function buildOzonPagePath(url, sku) {
    try {
      const parsed = new URL(String(url || ''), window.location.href);
      if (/\/product\/(?:[^/]+-)?\d+(?:\/|$)/i.test(parsed.pathname)) {
        return `${parsed.pathname.replace(/\/+$/, '')}/`;
      }
    } catch (_) {
      // ignore parse failures
    }

    return sku ? `/product/${sku}/` : null;
  }

  function parseOzonPriceValue(value) {
    if (value === undefined || value === null) return null;
    if (typeof value === 'number' && Number.isFinite(value)) return value;

    const compact = String(value)
      .replace(/[\u00a0\u2009\u202f\s]/g, '')
      .replace(/[^\d,.-]/g, '');
    if (!compact) return null;

    const normalized = compact.includes(',') && !compact.includes('.')
      ? compact.replace(',', '.')
      : compact.replace(/,/g, '');
    const match = normalized.match(/-?\d+(?:\.\d+)?/);
    if (!match) return null;

    const parsed = Number(match[0]);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function roundMoney(value, precision = 2) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    return Number(value.toFixed(precision));
  }

  function getOzonRubToCnyRate() {
    return injectedOzonRubToCnyRate;
  }

  function convertOzonRubToCny(value, rate = getOzonRubToCnyRate()) {
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null;
    if (value === null || value === undefined) return null;
    const parsed = typeof value === 'number' ? value : parseOzonPriceValue(value);
    if (typeof parsed !== 'number' || !Number.isFinite(parsed)) return null;
    return roundMoney(parsed * rate, 2);
  }

  function extractSrcsetUrls(value, baseUrl = window.location.href) {
    if (!value) return [];
    return String(value)
      .split(',')
      .map((part) => {
        const tokens = part.trim().split(/\s+/);
        const rawUrl = tokens[0];
        const descriptor = tokens[1] || '';
        const url = normalizePlatformImageUrl(resolveUrlWithBase(rawUrl, baseUrl));
        if (!url) return null;

        let score = 0;
        const widthMatch = descriptor.match(/^(\d+(?:\.\d+)?)w$/i);
        const densityMatch = descriptor.match(/^(\d+(?:\.\d+)?)x$/i);
        if (widthMatch) {
          score = Number(widthMatch[1]);
        } else if (densityMatch) {
          score = Number(densityMatch[1]) * 1000;
        }

        return {
          url,
          score: Number.isFinite(score) ? score : 0,
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);
  }

  function createOzonImageDiagnostics() {
    return {
      entrypointFetchOk: {
        detail: false,
        modal: false,
      },
      candidateCountsBySource: {
        main: {},
        description: {},
        sku: {},
      },
      rawSampleUrls: {
        main: {},
        description: {},
        sku: {},
      },
      canonicalSampleUrls: {
        main: {},
        description: {},
        sku: {},
      },
      filteredSmallCount: {
        main: 0,
        description: 0,
        sku: 0,
      },
      usedLowResFallback: {
        main: false,
        description: false,
        sku: false,
      },
      usedInspectionFallback: {
        main: false,
        description: false,
        sku: false,
      },
      selectedImageSources: {
        main: [],
        description: [],
        sku: [],
      },
    };
  }

  function ensureOzonDiagnosticBucket(target, bucket) {
    if (!target[bucket] || typeof target[bucket] !== 'object') {
      target[bucket] = {};
    }
    return target[bucket];
  }

  function recordOzonDiagnosticCandidate(diagnostics, bucket, source, rawUrl, canonicalUrl) {
    if (!diagnostics || !bucket || !source) return;

    const countBucket = ensureOzonDiagnosticBucket(diagnostics.candidateCountsBySource, bucket);
    countBucket[source] = (countBucket[source] || 0) + 1;

    const rawBucket = ensureOzonDiagnosticBucket(diagnostics.rawSampleUrls, bucket);
    const canonicalBucket = ensureOzonDiagnosticBucket(diagnostics.canonicalSampleUrls, bucket);
    if (!Array.isArray(rawBucket[source])) rawBucket[source] = [];
    if (!Array.isArray(canonicalBucket[source])) canonicalBucket[source] = [];

    if (rawUrl && !rawBucket[source].includes(rawUrl) && rawBucket[source].length < 3) {
      rawBucket[source].push(rawUrl);
    }
    if (canonicalUrl && !canonicalBucket[source].includes(canonicalUrl) && canonicalBucket[source].length < 3) {
      canonicalBucket[source].push(canonicalUrl);
    }
  }

  function setOzonSelectedImageSources(diagnostics, bucket, candidates) {
    if (!diagnostics || !bucket) return;
    diagnostics.selectedImageSources[bucket] = Array.isArray(candidates)
      ? candidates.slice(0, 10).map((candidate) => ({
        source: candidate?.source || 'unknown',
        url: candidate?.url || '',
      })).filter((candidate) => candidate.url)
      : [];
  }

  function appendOzonSelectedImageSource(diagnostics, bucket, candidate, extra = {}) {
    if (!diagnostics || !bucket || !candidate?.url) return;
    const target = Array.isArray(diagnostics.selectedImageSources[bucket])
      ? diagnostics.selectedImageSources[bucket]
      : [];
    if (!Array.isArray(diagnostics.selectedImageSources[bucket])) {
      diagnostics.selectedImageSources[bucket] = target;
    }
    if (target.length >= 10) return;
    target.push({
      source: candidate.source || 'unknown',
      url: candidate.url,
      ...extra,
    });
  }

  function createOzonImageCandidateStore(bucket, diagnostics) {
    return {
      bucket,
      diagnostics,
      sequence: 0,
      candidates: new Map(),
    };
  }

  function compareOzonImageCandidates(left, right) {
    if (left.priority !== right.priority) {
      return left.priority - right.priority;
    }
    return left.order - right.order;
  }

  function pushOzonRankedImageCandidate(store, value, source, priority) {
    if (!store || value === undefined || value === null) return;

    const rawUrl = normalizeImageUrl(value);
    if (!rawUrl) return;
    const canonicalUrl = normalizePlatformImageUrl(rawUrl);
    if (!canonicalUrl) return;

    recordOzonDiagnosticCandidate(store.diagnostics, store.bucket, source, rawUrl, canonicalUrl);

    const dedupeKey = buildImageDedupeKey(canonicalUrl);
    if (!dedupeKey) return;

    const candidate = {
      url: canonicalUrl,
      rawUrl,
      source: source || 'unknown',
      priority: Number.isFinite(priority) ? priority : 999,
      order: store.sequence,
    };
    store.sequence += 1;

    const current = store.candidates.get(dedupeKey);
    if (!current || compareOzonImageCandidates(candidate, current) < 0) {
      store.candidates.set(dedupeKey, candidate);
    }
  }

  function listOzonImageCandidates(store) {
    if (!store?.candidates) return [];
    return Array.from(store.candidates.values()).sort(compareOzonImageCandidates);
  }

  function collectOzonImageCandidatesFromElement(element, store, sourcePrefix, basePriority = 0, baseUrl = window.location.href) {
    if (!element || !store) return;

    extractSrcsetUrls(element.getAttribute?.('data-srcset'), baseUrl).forEach((candidate, index) => {
      pushOzonRankedImageCandidate(store, candidate.url, `${sourcePrefix}_data_srcset`, basePriority + index);
    });
    extractSrcsetUrls(element.getAttribute?.('srcset'), baseUrl).forEach((candidate, index) => {
      pushOzonRankedImageCandidate(store, candidate.url, `${sourcePrefix}_srcset`, basePriority + 10 + index);
    });

    [
      ['data-src', `${sourcePrefix}_data_src`, basePriority + 20],
      ['data-original', `${sourcePrefix}_data_original`, basePriority + 30],
      ['data-lazy', `${sourcePrefix}_data_lazy`, basePriority + 40],
      ['src', `${sourcePrefix}_src_attr`, basePriority + 60],
    ].forEach(([attribute, source, priority]) => {
      const candidate = element.getAttribute?.(attribute);
      if (candidate) {
        pushOzonRankedImageCandidate(store, resolveUrlWithBase(candidate, baseUrl), source, priority);
      }
    });

    pushOzonRankedImageCandidate(store, resolveUrlWithBase(element.currentSrc, baseUrl), `${sourcePrefix}_current_src`, basePriority + 50);
    pushOzonRankedImageCandidate(store, resolveUrlWithBase(element.src, baseUrl), `${sourcePrefix}_src_prop`, basePriority + 70);
  }

  function collectOzonGalleryImagesFromDom(store, root = document, baseUrl = window.location.href) {
    root?.querySelectorAll?.('[data-widget="webGallery"] img, [data-widget="webGallery"] source').forEach((node) => {
      collectOzonImageCandidatesFromElement(node, store, 'gallery_dom', 200, baseUrl);
    });
    root?.querySelectorAll?.('[data-widget="webGallery"] [style*="background-image"]').forEach((node, index) => {
      const url = extractUrlFromStyleBackground(node.getAttribute('style') || '', baseUrl);
      if (url) {
        pushOzonRankedImageCandidate(store, url, 'gallery_dom_background', 280 + index);
      }
    });

    const ogImage = root?.querySelector?.('meta[property="og:image"]')?.getAttribute('content');
    if (ogImage) {
      pushOzonRankedImageCandidate(store, resolveUrlWithBase(ogImage, baseUrl), 'gallery_meta_og', 350);
    }
  }

  function collectOzonDescriptionImagesFromDom(store, root = document, baseUrl = window.location.href) {
    root?.querySelectorAll?.('[data-widget="webDescription"] img, [data-widget="webDescription"] source, #section-description img, #section-description source').forEach((node) => {
      collectOzonImageCandidatesFromElement(node, store, 'description_dom', 100, baseUrl);
    });
    root?.querySelectorAll?.('[data-widget="webDescription"] [style*="background-image"], #section-description [style*="background-image"]').forEach((node, index) => {
      const url = extractUrlFromStyleBackground(node.getAttribute('style') || '', baseUrl);
      if (url) {
        pushOzonRankedImageCandidate(store, url, 'description_dom_background', 180 + index);
      }
    });
  }

  function collectOzonDescriptionImagesFromState(store, state, sourcePrefix = 'description_state', baseUrl = window.location.href) {
    if (!store || !state) return 0;
    const stack = [state];
    const visited = new WeakSet();
    let visitedCount = 0;
    let pushedCount = 0;

    while (stack.length > 0 && visitedCount < 2500) {
      const current = stack.pop();
      if (current === null || current === undefined) continue;

      if (typeof current === 'string') {
        const text = current.trim();
        if (!text) continue;
        const htmlImageMatches = Array.from(text.matchAll(/<(?:img|source)\b[^>]*(?:src|data-src|srcset|data-srcset)=["']([^"']+)["']/gi));
        htmlImageMatches.forEach((match, index) => {
          pushOzonRankedImageCandidate(store, resolveUrlWithBase(match[1], baseUrl), `${sourcePrefix}_html`, 20 + index);
          pushedCount += 1;
        });
        if (/\.(?:jpe?g|png|webp)(?:$|[?#])/i.test(text) || /\/cdn\d?\.ozone\.ru\//i.test(text)) {
          pushOzonRankedImageCandidate(store, resolveUrlWithBase(text, baseUrl), `${sourcePrefix}_string`, 80 + pushedCount);
          pushedCount += 1;
        }
        continue;
      }

      if (typeof current !== 'object') continue;
      if (visited.has(current)) continue;
      visited.add(current);
      visitedCount += 1;

      if (Array.isArray(current)) {
        current.forEach((item) => stack.push(item));
        continue;
      }

      Object.entries(current).forEach(([rawKey, value]) => {
        const key = String(rawKey || '').toLowerCase();
        if (typeof value === 'string') {
          const shouldInspectAsImage =
            /(image|img|picture|photo|src|url|desktop|mobile|content)/i.test(key) ||
            /\.(?:jpe?g|png|webp)(?:$|[?#])/i.test(value) ||
            /\/cdn\d?\.ozone\.ru\//i.test(value);
          if (shouldInspectAsImage) {
            pushOzonRankedImageCandidate(store, resolveUrlWithBase(value, baseUrl), `${sourcePrefix}_${key || 'url'}`, 40 + pushedCount);
            pushedCount += 1;
          }
        }
        if (value && typeof value === 'object') {
          stack.push(value);
        }
      });
    }

    return pushedCount;
  }

  function hasOzonGalleryStateData(state) {
    return Boolean(
      state?.coverImage ||
      (Array.isArray(state?.images) && state.images.length > 0)
    );
  }

  function hasOzonGalleryDomContent(root = document) {
    if (root?.querySelector?.('[id^="state-webGallery-"]')) {
      return true;
    }
    if (root?.querySelector?.('[data-widget="webGallery"] img, [data-widget="webGallery"] source, [data-widget="webGallery"] [style*="background-image"]')) {
      return true;
    }
    return Boolean(root?.querySelector?.('meta[property="og:image"]')?.getAttribute('content'));
  }

  function mergeOzonRawParams(target, source, overwrite = false) {
    if (!target || !source || typeof source !== 'object') return;
    Object.entries(source).forEach(([rawKey, rawValue]) => {
      const key = normalizeTextContent(rawKey);
      const value = normalizeTextContent(rawValue);
      if (!key || !value) return;
      if (overwrite || !target[key]) {
        target[key] = value;
      }
    });
  }

  function collectOzonShortCharacteristicsFromDom(root = document) {
    const result = {};
    root?.querySelectorAll?.('[data-widget="webShortCharacteristics"] .pdp_p1b').forEach((row) => {
      const key = normalizeTextContent(
        row.querySelector('.pdp_bo9, .pdp_b9o, span.tsBodyM')?.textContent || ''
      );
      const value = normalizeTextContent(
        row.querySelector('.pdp_o9b, .pdp_a8i, .pdp_pb')?.textContent || ''
      );
      if (key && value) {
        result[key] = value;
      }
    });
    return result;
  }

  function collectOzonFullCharacteristicsFromDom(root = document) {
    const result = {};
    root?.querySelectorAll?.('[data-widget="webCharacteristics"] dl, #section-characteristics dl').forEach((item) => {
      const key = normalizeTextContent(item.querySelector('dt')?.textContent || '');
      const value = normalizeTextContent(item.querySelector('dd')?.textContent || '');
      if (key && value) {
        result[key] = value;
      }
    });
    return result;
  }

  function pushOzonRawParam(result, key, value, source) {
    const normalizedKey = normalizeTextContent(key);
    const normalizedValue = Array.isArray(value)
      ? value.map((item) => normalizeTextContent(item)).filter(Boolean).join(', ')
      : normalizeTextContent(value);
    if (!normalizedKey || !normalizedValue) return false;
    if (!result.params[normalizedKey]) {
      result.params[normalizedKey] = normalizedValue;
      result.sources[normalizedKey] = source || 'unknown';
      return true;
    }
    return false;
  }

  function collectOzonCharacteristicsFromState(state, source = 'webCharacteristics_state') {
    const result = {
      params: {},
      sources: {},
      matchedRows: 0,
    };
    if (!state || typeof state !== 'object') return result;

    const stack = [state];
    const visited = new WeakSet();
    let visitedCount = 0;

    while (stack.length > 0 && visitedCount < 2500) {
      const current = stack.pop();
      if (!current || typeof current !== 'object') continue;
      if (visited.has(current)) continue;
      visited.add(current);
      visitedCount += 1;

      if (Array.isArray(current)) {
        current.forEach((item) => stack.push(item));
        continue;
      }

      const currentName = firstNonEmpty(current.name, current.title, current.caption, current.key, current.label);
      const currentValue = firstNonEmpty(current.value, current.text, current.description);
      if (currentName && currentValue && typeof currentValue !== 'object') {
        if (pushOzonRawParam(result, currentName, currentValue, source)) {
          result.matchedRows += 1;
        }
      }

      const shortRows = Array.isArray(current.short) ? current.short : [];
      shortRows.forEach((row) => {
        if (!row || typeof row !== 'object') return;
        const key = firstNonEmpty(row.name, row.title, row.caption, row.key, row.label);
        const value = firstNonEmpty(row.value, row.text, row.description, row.values);
        if (key && value && pushOzonRawParam(result, key, value, `${source}_short`)) {
          result.matchedRows += 1;
        }
      });

      const characteristicRows = Array.isArray(current.characteristics) ? current.characteristics : [];
      characteristicRows.forEach((row) => stack.push(row));

      Object.values(current).forEach((value) => {
        if (value && typeof value === 'object') {
          stack.push(value);
        }
      });
    }

    return result;
  }

  function collectOzonCharacteristicsFromStates(states) {
    const merged = {
      params: {},
      sources: {},
      matchedRows: 0,
      stateCount: Array.isArray(states) ? states.length : 0,
    };
    (Array.isArray(states) ? states : []).forEach((stateItem) => {
      const extracted = collectOzonCharacteristicsFromState(stateItem.value, stateItem.key || 'webCharacteristics_state');
      mergeOzonRawParams(merged.params, extracted.params);
      Object.entries(extracted.sources).forEach(([key, value]) => {
        if (!merged.sources[key]) merged.sources[key] = value;
      });
      merged.matchedRows += extracted.matchedRows;
    });
    return merged;
  }

  function parseOzonMetricWithUnit(value, defaultUnit) {
    const text = normalizeTextContent(value).replace(',', '.');
    const match = text.match(/(\d+(?:\.\d+)?)/);
    if (!match) return null;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const lower = text.toLowerCase();
    const unit = lower.includes('кг') || lower.includes('kg')
      ? 'kg'
      : lower.includes('см') || lower.includes('cm')
        ? 'cm'
        : lower.includes('м') && !lower.includes('мм') && !lower.includes('mg')
          ? 'm'
          : lower.includes('г') || lower.includes('g')
            ? 'g'
            : lower.includes('мм') || lower.includes('mm')
              ? 'mm'
              : defaultUnit;
    if (unit === 'kg') return Math.round(amount * 1000);
    if (unit === 'cm') return Math.round(amount * 10);
    if (unit === 'm') return Math.round(amount * 1000);
    return Math.round(amount);
  }

  function parseOzonDimensionTriple(value) {
    const text = normalizeTextContent(value).replace(',', '.');
    const matches = Array.from(text.matchAll(/(\d+(?:\.\d+)?)/g)).map((match) => Number(match[1])).filter((item) => Number.isFinite(item) && item > 0);
    if (matches.length < 3) return null;
    const lower = text.toLowerCase();
    const factor = lower.includes('см') || lower.includes('cm')
      ? 10
      : lower.includes('м') && !lower.includes('мм') && !lower.includes('mm')
        ? 1000
        : 1;
    return {
      length_mm: Math.round(matches[0] * factor),
      width_mm: Math.round(matches[1] * factor),
      height_mm: Math.round(matches[2] * factor),
    };
  }

  function isOzonNonProductDimensionKey(key) {
    return /шланг|кабел|провод|шнур|вер[её]в|труб|рукав|hose|cable|cord|wire|tube|pipe|软管|线长|管长|绳长|电源线|数据线/i.test(key || '');
  }

  function isOzonDimensionTripleKey(key) {
    if (isOzonNonProductDimensionKey(key)) return false;
    return /(размер|габарит|dimension|尺寸|упаков|package|包装)/i.test(key || '');
  }

  function isOzonSingleDimensionKey(key, field) {
    if (isOzonNonProductDimensionKey(key)) return false;
    const patterns = {
      length_mm: /(^|\s|,|;|:)(длина|length|长)(\s|$|,|;|:)|(^|[^а-яa-z])длина([^а-яa-z]|$)/i,
      width_mm: /(^|\s|,|;|:)(ширина|width|宽)(\s|$|,|;|:)|(^|[^а-яa-z])ширина([^а-яa-z]|$)/i,
      height_mm: /(^|\s|,|;|:)(высота|height|高)(\s|$|,|;|:)|(^|[^а-яa-z])высота([^а-яa-z]|$)/i,
    };
    return patterns[field]?.test(key || '') === true;
  }

  function extractOzonSizeWeight(rawParams) {
    const packaging = {};
    const product = {};
    const sourceFields = {};
    const rejectedFields = [];

    Object.entries(rawParams || {}).forEach(([rawKey, rawValue]) => {
      const key = normalizeTextContent(rawKey).toLowerCase();
      const value = normalizeTextContent(rawValue);
      if (!key || !value) return;
      const isPackage = /упаков|package|包装/.test(key);
      const target = isPackage ? packaging : product;
      const sourceScope = isPackage ? 'package' : 'product';
      const triple = parseOzonDimensionTriple(value);

      if (isOzonNonProductDimensionKey(key)) {
        rejectedFields.push({
          key: rawKey,
          value,
          reason: 'non_product_dimension_field',
        });
        return;
      }

      if (isOzonDimensionTripleKey(key) && triple) {
        ['length_mm', 'width_mm', 'height_mm'].forEach((field) => {
          if (!target[field]) {
            target[field] = triple[field];
            sourceFields[field] = `${sourceScope}:${rawKey}`;
          }
        });
      }

      if (isOzonSingleDimensionKey(key, 'length_mm') && !target.length_mm) {
        const parsed = parseOzonMetricWithUnit(value, 'mm');
        if (parsed) {
          target.length_mm = parsed;
          sourceFields.length_mm = `${sourceScope}:${rawKey}`;
        }
      }
      if (isOzonSingleDimensionKey(key, 'width_mm') && !target.width_mm) {
        const parsed = parseOzonMetricWithUnit(value, 'mm');
        if (parsed) {
          target.width_mm = parsed;
          sourceFields.width_mm = `${sourceScope}:${rawKey}`;
        }
      }
      if (isOzonSingleDimensionKey(key, 'height_mm') && !target.height_mm) {
        const parsed = parseOzonMetricWithUnit(value, 'mm');
        if (parsed) {
          target.height_mm = parsed;
          sourceFields.height_mm = `${sourceScope}:${rawKey}`;
        }
      }
      if (/(вес|weight|重量)/.test(key) && !target.weight_g) {
        const parsed = parseOzonMetricWithUnit(value, 'g');
        if (parsed) {
          target.weight_g = parsed;
          sourceFields.weight_g = `${sourceScope}:${rawKey}`;
        }
      }
    });

    const finalValue = {
      length_mm: packaging.length_mm || product.length_mm || null,
      width_mm: packaging.width_mm || product.width_mm || null,
      height_mm: packaging.height_mm || product.height_mm || null,
      weight_g: packaging.weight_g || product.weight_g || null,
    };
    const compact = {};
    Object.entries(finalValue).forEach(([key, value]) => {
      if (Number.isFinite(value) && value > 0) {
        compact[key] = value;
      }
    });

    return {
      ...compact,
      source_fields: sourceFields,
      preferred_scope: Object.keys(packaging).length > 0 ? 'package' : (Object.keys(product).length > 0 ? 'product' : 'none'),
      rejected_fields: rejectedFields.slice(0, 20),
    };
  }

  function extractOzonCategoryFromPayload(detailPayload, root = document) {
    const layoutStates = resolveOzonStates(detailPayload, 'layoutTrackingInfo', root);
    const candidates = [];
    const seenObjects = new WeakSet();
    const pushCandidate = (candidate, source) => {
      if (!candidate || typeof candidate !== 'object') return;
      const frontendCategoryId = firstNonEmpty(
        candidate.categoryId,
        candidate.category_id,
        candidate.categoryID,
        candidate.category_id_front,
        typeof candidate.category === 'string' || typeof candidate.category === 'number' ? candidate.category : null
      );
      const rawPath = firstNonEmpty(
        candidate.categoryPath,
        candidate.category_path,
        candidate.categoryFullPath,
        candidate.category_full_path,
        candidate.path,
        candidate.pathText,
        candidate.categoryName,
        candidate.category_name,
      );
      const breadcrumbs = Array.isArray(candidate.breadcrumbs)
        ? candidate.breadcrumbs
          .map((item) => firstNonEmpty(item?.name, item?.title, item?.text, item))
          .map((item) => normalizeTextContent(item))
          .filter(Boolean)
        : [];
      const pathParts = Array.isArray(rawPath)
        ? rawPath.map((item) => normalizeTextContent(firstNonEmpty(item?.name, item?.title, item?.text, item))).filter(Boolean)
        : normalizeTextContent(rawPath)
          .split(/\s*(?:>|\/|→|,)\s*/)
          .map((item) => item.trim())
          .filter(Boolean);
      const fullPathParts = breadcrumbs.length > pathParts.length ? breadcrumbs : pathParts;
      if (!frontendCategoryId && fullPathParts.length === 0) return;
      candidates.push({
        frontend_category_id: frontendCategoryId ? String(frontendCategoryId).trim() : null,
        raw_category_path: pathParts.join(' > ') || null,
        raw_category_full_path: fullPathParts.join(' > ') || null,
        source,
      });
    };

    layoutStates.forEach((item) => {
      pushCandidate(item.value, item.key || 'layoutTrackingInfo');
    });

    const stack = [detailPayload];
    let visitedCount = 0;
    while (stack.length > 0 && visitedCount < 3000) {
      const current = stack.pop();
      if (!current || typeof current !== 'object') continue;
      if (seenObjects.has(current)) continue;
      seenObjects.add(current);
      visitedCount += 1;

      if (Array.isArray(current)) {
        current.forEach((item) => stack.push(item));
        continue;
      }

      const keys = Object.keys(current);
      if (keys.some((key) => /category/i.test(key)) || keys.includes('breadcrumbs')) {
        pushCandidate(current, 'detail_payload_recursive');
      }
      Object.values(current).forEach((value) => {
        if (value && typeof value === 'object') stack.push(value);
      });
    }

    const uniqueCandidates = [];
    const seen = new Set();
    candidates.forEach((candidate) => {
      const key = `${candidate.frontend_category_id || ''}:${candidate.raw_category_full_path || candidate.raw_category_path || ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      uniqueCandidates.push(candidate);
    });
    const best = uniqueCandidates.find((item) => item.raw_category_full_path) || uniqueCandidates[0] || null;
    return {
      frontend_category_id: best?.frontend_category_id || null,
      raw_category_path: best?.raw_category_path || null,
      raw_category_full_path: best?.raw_category_full_path || best?.raw_category_path || null,
      source: best?.source || null,
      candidates: uniqueCandidates.slice(0, 10),
    };
  }

  async function filterOzonCollectedImages(candidates, debugCollector, imageType, diagnostics, options = {}) {
    const limit = typeof options.limit === 'number' ? options.limit : null;
    const recordSelection = options.recordSelection !== false;
    const preferredMinWidth = Number.isFinite(options?.preferredMinWidth) ? options.preferredMinWidth : 700;
    const preferredMinHeight = Number.isFinite(options?.preferredMinHeight) ? options.preferredMinHeight : preferredMinWidth;
    const fallbackMinWidth = Number.isFinite(options?.fallbackMinWidth) ? options.fallbackMinWidth : 200;
    const fallbackMinHeight = Number.isFinite(options?.fallbackMinHeight) ? options.fallbackMinHeight : fallbackMinWidth;
    const maxWidth = Number.isFinite(options?.maxWidth) ? options.maxWidth : 7680;
    const maxHeight = Number.isFinite(options?.maxHeight) ? options.maxHeight : 4320;
    const orderedCandidates = Array.isArray(candidates)
      ? [...candidates].sort(compareOzonImageCandidates)
      : [];
    const prefilteredUrls = imageType === 'main'
      ? preFilterMainImages(orderedCandidates.map((candidate) => candidate.url), debugCollector)
      : preFilterDescriptionImages(orderedCandidates.map((candidate) => candidate.url), debugCollector);
    const allowedUrlSet = new Set(prefilteredUrls);
    let filteredCandidates = orderedCandidates.filter((candidate) => allowedUrlSet.has(candidate.url));

    if (limit !== null && filteredCandidates.length > limit) {
      debugCollector.push({
        type: `${imageType}_images_capped`,
        count: filteredCandidates.length - limit,
        details: [`kept_first_${limit}`],
      });
      filteredCandidates = filteredCandidates.slice(0, limit);
    }

    if (options.skipInspection === true) {
      if (recordSelection) {
        setOzonSelectedImageSources(diagnostics, imageType, filteredCandidates);
      }
      return {
        urls: filteredCandidates.map((candidate) => candidate.url),
        selectedCandidates: filteredCandidates,
        usedFallback: false,
        usedLowResFallback: false,
      };
    }

    const inspections = await inspectImagesBySize(
      filteredCandidates.map((candidate) => candidate.url),
      options.filterOptions || {},
    );
    const inspectionByUrl = new Map(inspections.map((inspection) => [inspection.url, inspection]));
    const preferredCandidates = [];
    const fallbackCandidates = [];
    const filteredEntries = [];
    let filteredSmallCount = 0;

    filteredCandidates.forEach((candidate) => {
      const inspection = inspectionByUrl.get(candidate.url);
      if (!inspection?.ok) {
        filteredEntries.push({
          url: candidate.url,
          reason: inspection?.reason || '加载超时或失败',
        });
        return;
      }

      if (inspection.width > maxWidth || inspection.height > maxHeight) {
        filteredEntries.push({
          url: candidate.url,
          reason: `尺寸过大: ${inspection.width}x${inspection.height} > ${maxWidth}x${maxHeight}`,
        });
        return;
      }

      if (inspection.width >= preferredMinWidth && inspection.height >= preferredMinHeight) {
        preferredCandidates.push(candidate);
        return;
      }

      if (inspection.width >= fallbackMinWidth && inspection.height >= fallbackMinHeight) {
        fallbackCandidates.push(candidate);
        return;
      }

      filteredSmallCount += 1;
      filteredEntries.push({
        url: candidate.url,
        reason: `尺寸过小: ${inspection.width}x${inspection.height} < ${fallbackMinWidth}x${fallbackMinHeight}`,
      });
    });

    if (filteredEntries.length > 0) {
      debugCollector.push({
        type: `${imageType}_images_filtered`,
        count: filteredEntries.length,
        details: filteredEntries,
      });
    }

    diagnostics.filteredSmallCount[imageType] = (diagnostics.filteredSmallCount[imageType] || 0) + filteredSmallCount;

    const finalCandidates = preferredCandidates.length > 0 ? preferredCandidates : fallbackCandidates;
    const usedLowResFallback = preferredCandidates.length === 0 && fallbackCandidates.length > 0;
    diagnostics.usedLowResFallback[imageType] = Boolean(diagnostics.usedLowResFallback[imageType] || usedLowResFallback);
    diagnostics.usedInspectionFallback[imageType] = Boolean(diagnostics.usedInspectionFallback[imageType]);

    if (usedLowResFallback) {
      debugCollector.push({
        type: `${imageType}_images_low_res_fallback`,
        count: fallbackCandidates.length,
        details: [`preferred_${preferredMinWidth}x${preferredMinHeight}_missing`],
      });
    }

    if (finalCandidates.length > 0 || filteredCandidates.length === 0) {
      if (recordSelection) {
        setOzonSelectedImageSources(diagnostics, imageType, finalCandidates);
      }
      return {
        urls: finalCandidates.map((candidate) => candidate.url),
        selectedCandidates: finalCandidates,
        usedFallback: false,
        usedLowResFallback,
      };
    }

    diagnostics.usedInspectionFallback[imageType] = true;
    debugCollector.push({
      type: `${imageType}_images_filter_fallback`,
      count: filteredCandidates.length,
      details: [`fallback_to_candidates_${filteredCandidates.length}`],
    });
    if (recordSelection) {
      setOzonSelectedImageSources(diagnostics, imageType, filteredCandidates);
    }
    return {
      urls: filteredCandidates.map((candidate) => candidate.url),
      selectedCandidates: filteredCandidates,
      usedFallback: true,
      usedLowResFallback: false,
    };
  }

  async function resolveOzonSkuImageCandidate(variant, mainImageCandidates, debugCollector, diagnostics, options = {}) {
    const sourceSkuId = String(variant?.sku || '').trim();
    const store = createOzonImageCandidateStore('sku', diagnostics);
    const previousLowResFallback = Boolean(diagnostics.usedLowResFallback.sku);
    const previousInspectionFallback = Boolean(diagnostics.usedInspectionFallback.sku);
    const aspectImageCandidates = Array.isArray(options?.aspectImageCandidates) ? options.aspectImageCandidates : [];
    const mainGalleryImages = Array.isArray(options?.mainGalleryImages) ? options.mainGalleryImages : [];

    aspectImageCandidates.forEach((candidateUrl, index) => {
      pushOzonRankedImageCandidate(store, candidateUrl, 'aspect_dom_image', index);
    });

    pushOzonRankedImageCandidate(store, variant?.coverImage, 'variant_cover_image', 0);
    pushOzonRankedImageCandidate(store, variant?.picture, 'variant_picture', 10);

    const result = await filterOzonCollectedImages(
      listOzonImageCandidates(store),
      debugCollector,
      'sku',
      diagnostics,
      {
        limit: 2,
        preferredMinWidth: Number.isFinite(options?.preferredMinWidth) ? options.preferredMinWidth : 700,
        preferredMinHeight: Number.isFinite(options?.preferredMinHeight) ? options.preferredMinHeight : 700,
        fallbackMinWidth: Number.isFinite(options?.fallbackMinWidth) ? options.fallbackMinWidth : 200,
        fallbackMinHeight: Number.isFinite(options?.fallbackMinHeight) ? options.fallbackMinHeight : 200,
        maxWidth: Number.isFinite(options?.maxWidth) ? options.maxWidth : 7680,
        maxHeight: Number.isFinite(options?.maxHeight) ? options.maxHeight : 4320,
        filterOptions: options.filterOptions || {},
        recordSelection: false,
      },
    );
    let selectedCandidate = Array.isArray(result.selectedCandidates) ? result.selectedCandidates[0] : null;
    const mainGalleryFallbackCandidate = mainGalleryImages
      .map((candidateUrl) => normalizePlatformImageUrl(candidateUrl))
      .find((candidateUrl) => candidateUrl);
    const mainFallbackCandidate = Array.isArray(mainImageCandidates)
      ? mainImageCandidates.find((candidate) => candidate?.url)
      : null;

    if (mainGalleryFallbackCandidate && (!selectedCandidate || result.usedLowResFallback || result.usedFallback)) {
      diagnostics.usedLowResFallback.sku = previousLowResFallback;
      diagnostics.usedInspectionFallback.sku = previousInspectionFallback;
      recordOzonDiagnosticCandidate(
        diagnostics,
        'sku',
        'variant_main_gallery_fallback',
        mainGalleryFallbackCandidate,
        mainGalleryFallbackCandidate,
      );
      selectedCandidate = {
        source: 'variant_main_gallery_fallback',
        url: mainGalleryFallbackCandidate,
      };
    } else if (mainFallbackCandidate && (!selectedCandidate || result.usedLowResFallback || result.usedFallback)) {
      diagnostics.usedLowResFallback.sku = previousLowResFallback;
      diagnostics.usedInspectionFallback.sku = previousInspectionFallback;
      recordOzonDiagnosticCandidate(
        diagnostics,
        'sku',
        'main_image_fallback',
        mainFallbackCandidate.url,
        mainFallbackCandidate.url,
      );
      selectedCandidate = {
        source: 'main_image_fallback',
        url: mainFallbackCandidate.url,
      };
    }

    if (selectedCandidate) {
      appendOzonSelectedImageSource(diagnostics, 'sku', selectedCandidate, {
        source_sku_id: sourceSkuId || null,
      });
    }
    return {
      candidate: selectedCandidate,
      result,
    };
  }

  function extractOzonVariantsFromState(state) {
    if (!state || !Array.isArray(state.aspects)) return [];

    const variants = [];
    const seen = new Set();
    state.aspects.forEach((aspect) => {
      const items = Array.isArray(aspect?.variants) ? aspect.variants : [];
      items.forEach((item) => {
        const data = item?.data && typeof item.data === 'object' ? item.data : {};
        const sku = String(firstNonEmpty(item?.sku, item?.id, data?.sku) || '').trim();
        if (!sku || seen.has(sku)) return;
        seen.add(sku);
        variants.push({
          sku,
          title: firstNonEmpty(data?.title, item?.title),
          coverImage: normalizePlatformImageUrl(firstNonEmpty(data?.coverImage, item?.coverImage, item?.picture)),
          picture: normalizePlatformImageUrl(firstNonEmpty(data?.picture, item?.picture)),
          price: parseOzonPriceValue(firstNonEmpty(data?.price, item?.price, data?.cardPrice, item?.cardPrice)),
          cardPrice: parseOzonPriceValue(firstNonEmpty(data?.cardPrice, item?.cardPrice, data?.price, item?.price)),
          originalPrice: parseOzonPriceValue(firstNonEmpty(data?.originalPrice, item?.originalPrice)),
          searchableText: firstNonEmpty(data?.searchableText, item?.searchableText),
          link: firstNonEmpty(item?.link, data?.link),
        });
      });
    });

    return variants;
  }

  function mergeOzonVariants(...collections) {
    const bySku = new Map();

    collections.flat().forEach((variant) => {
      if (!variant || !variant.sku) return;
      const current = bySku.get(variant.sku) || {};
      bySku.set(variant.sku, {
        sku: variant.sku,
        title: firstNonEmpty(current.title, variant.title),
        coverImage: firstNonEmpty(current.coverImage, variant.coverImage),
        picture: firstNonEmpty(current.picture, variant.picture),
        price: current.price ?? variant.price ?? null,
        cardPrice: current.cardPrice ?? variant.cardPrice ?? null,
        originalPrice: current.originalPrice ?? variant.originalPrice ?? null,
        searchableText: firstNonEmpty(current.searchableText, variant.searchableText),
        link: firstNonEmpty(current.link, variant.link),
      });
    });

    return Array.from(bySku.values());
  }

  function mergeOzonUniqueImageUrls(existing, incoming) {
    const output = Array.isArray(existing) ? [...existing] : [];
    const seen = new Set(output);
    (Array.isArray(incoming) ? incoming : []).forEach((url) => {
      const clean = normalizePlatformImageUrl(url);
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      output.push(clean);
    });
    return output;
  }

  function collectOzonAspectLinkImageCandidates(link, baseUrl = window.location.href) {
    const store = createOzonImageCandidateStore('sku', null);
    const scopes = [];
    if (link) scopes.push(link);
    if (link?.parentElement) scopes.push(link.parentElement);

    const seenScopeNodes = new Set();
    scopes.forEach((scope, scopeIndex) => {
      if (!scope || seenScopeNodes.has(scope)) return;
      seenScopeNodes.add(scope);

      scope.querySelectorAll?.('img, source').forEach((node, index) => {
        collectOzonImageCandidatesFromElement(node, store, `aspect_dom_${scopeIndex}`, scopeIndex * 100 + index, baseUrl);
      });

      scope.querySelectorAll?.('[style*="background-image"]').forEach((node, index) => {
        const url = extractUrlFromStyleBackground(node.getAttribute('style') || '', baseUrl);
        if (url) {
          pushOzonRankedImageCandidate(store, url, `aspect_dom_${scopeIndex}_background`, scopeIndex * 100 + 50 + index);
        }
      });
    });

    return listOzonImageCandidates(store).map((candidate) => candidate.url);
  }

  function collectOzonAspectDataFromDom(root = document, baseUrl = window.location.href) {
    const skuProps = [];
    const variantPropsBySku = new Map();
    const variantDetailUrlBySku = new Map();
    const variantImageCandidatesBySku = new Map();
    const groups = Array.from(root?.querySelectorAll?.('[data-widget="webAspects"] .pdp_ah1') || []);

    groups.forEach((group) => {
      const label = (group.querySelector('.pdp_l')?.textContent || '').replace(/[:：]\s*$/, '').trim();
      if (!label) return;

      const values = new Set();
      group.querySelectorAll('a[href*="/product/"]').forEach((link) => {
        const href = resolveUrlWithBase(link.getAttribute('href') || link.href || '', baseUrl);
        const sku = extractOzonSkuFromUrl(href);
        const value = (link.textContent || '').trim();
        if (!sku || !value) return;

        values.add(value);
        if (href) {
          variantDetailUrlBySku.set(sku, href);
        }
        const current = variantPropsBySku.get(sku) || {};
        current[label] = value;
        variantPropsBySku.set(sku, current);

        const imageCandidates = collectOzonAspectLinkImageCandidates(link, baseUrl);
        if (imageCandidates.length > 0) {
          variantImageCandidatesBySku.set(
            sku,
            mergeOzonUniqueImageUrls(variantImageCandidatesBySku.get(sku), imageCandidates),
          );
        }
      });

      if (values.size > 0) {
        skuProps.push({
          label,
          values: Array.from(values).map((name) => ({ name })),
        });
      }
    });

    return {
      skuProps,
      variantPropsBySku,
      variantDetailUrlBySku,
      variantImageCandidatesBySku,
    };
  }

  function buildOzonVariantDetailUrl(variant, detailUrlBySku, baseUrl = window.location.href) {
    const sourceSkuId = String(variant?.sku || '').trim();
    const detailUrlFromMap =
      detailUrlBySku instanceof Map && sourceSkuId
        ? detailUrlBySku.get(sourceSkuId)
        : null;
    const candidates = [
      firstNonEmpty(variant?.link, detailUrlFromMap),
      sourceSkuId ? buildCanonicalDetailUrl('ozon', sourceSkuId) : null,
    ];

    for (const candidate of candidates) {
      if (!candidate) continue;
      const resolved = resolveUrlWithBase(candidate, baseUrl);
      const canonical = buildOzonCanonicalUrl(resolved);
      if (canonical) {
        return canonical;
      }
    }

    return sourceSkuId ? buildCanonicalDetailUrl('ozon', sourceSkuId) : null;
  }

  async function collectOzonVariantMainGalleryImages(options = {}) {
    const variant = options?.variant && typeof options.variant === 'object' ? options.variant : {};
    const sourceSkuId = String(variant?.sku || '').trim();
    const debugCollector = Array.isArray(options?.debugCollector) ? options.debugCollector : [];
    const currentProductSku = String(options?.currentProductSku || '').trim();
    const currentMainImages = Array.isArray(options?.currentMainImages) ? options.currentMainImages : [];
    const currentSelectedCandidates = Array.isArray(options?.currentSelectedCandidates) ? options.currentSelectedCandidates : [];
    const currentDetailUrl = typeof options?.currentDetailUrl === 'string' ? options.currentDetailUrl : window.location.href;
    const currentRawCandidateCount = Number.isFinite(options?.currentRawCandidateCount) ? Number(options.currentRawCandidateCount) : currentSelectedCandidates.length;
    const variantDetailUrl = buildOzonVariantDetailUrl(variant, options?.detailUrlBySku, currentDetailUrl);
    const entrypointTimeoutMs = Number.isFinite(options?.entrypointTimeoutMs) ? Number(options.entrypointTimeoutMs) : 2500;
    const detailDocumentTimeoutMs = Number.isFinite(options?.detailDocumentTimeoutMs) ? Number(options.detailDocumentTimeoutMs) : 1500;
    const skipHtmlWhenEntrypointGallery = options?.skipHtmlWhenEntrypointGallery !== false;
    const skipInspection = options?.skipInspection === true;

    if (!sourceSkuId || !variantDetailUrl) {
      return {
        sourceSkuId,
        detailUrl: variantDetailUrl || '',
        urls: [],
        selectedCandidates: [],
        rawCandidateCount: 0,
        fetchOk: false,
        fetchStatus: 0,
        entrypointOk: false,
        usedCurrentDetail: false,
        error: 'missing_variant_detail_url',
        usedFallback: false,
        usedLowResFallback: false,
        imageDiagnostics: null,
        videoCoverHints: [],
      };
    }

    if (sourceSkuId === currentProductSku) {
      return {
        sourceSkuId,
        detailUrl: buildOzonCanonicalUrl(currentDetailUrl) || variantDetailUrl,
        urls: currentMainImages,
        selectedCandidates: currentSelectedCandidates,
        rawCandidateCount: currentRawCandidateCount,
        fetchOk: true,
        fetchStatus: 200,
        entrypointOk: true,
        usedCurrentDetail: true,
        error: '',
        usedFallback: false,
        usedLowResFallback: false,
        imageDiagnostics: null,
        videoCoverHints: [],
      };
    }

    const variantDiagnostics = createOzonImageDiagnostics();
    let detailUrl = variantDetailUrl;
    const pagePath = buildOzonPagePath(variantDetailUrl, sourceSkuId);
    const detailPayload = pagePath
      ? await fetchOzonEntryPointState(pagePath, {
        maxAttempts: 2,
        retryDelayMs: 180,
        timeoutMs: entrypointTimeoutMs,
      })
      : null;
    variantDiagnostics.entrypointFetchOk.detail = Boolean(detailPayload);
    let detailDocumentFetch = {
      ok: false,
      status: 0,
      url: detailUrl,
      document: createDetachedHtmlDocument('', detailUrl),
      title: '',
      loginDetected: false,
      analysis: analyzeOzonPageSignals(createDetachedHtmlDocument('', detailUrl), detailUrl, {
        title: '',
        bodyText: '',
      }),
      error: 'html_not_fetched',
    };
    let detailRoot = detailDocumentFetch.document;
    const entrypointGalleryState = resolveOzonState(detailPayload, 'webGallery', detailRoot);
    const shouldFetchHtml = !skipHtmlWhenEntrypointGallery || !hasOzonGalleryStateData(entrypointGalleryState);
    if (shouldFetchHtml) {
      detailDocumentFetch = await fetchOzonDetailDocument(variantDetailUrl, {
        timeoutMs: detailDocumentTimeoutMs,
      });
      detailRoot = detailDocumentFetch.document || createDetachedHtmlDocument('', variantDetailUrl);
      detailUrl = detailDocumentFetch.url || variantDetailUrl;
    }

    const galleryState = resolveOzonState(detailPayload, 'webGallery', detailRoot);
    let videoCoverHints = mergeOzonVideoCoverHints(
      collectOzonVideoCoverHintsFromSource(galleryState, {
        baseUrl: detailUrl,
        sourceTag: 'ozon_variant_webGallery',
        sku: sourceSkuId,
      }),
      collectOzonVideoCoverHintsFromSource(detailPayload, {
        baseUrl: detailUrl,
        sourceTag: 'ozon_variant_detail_payload',
        sku: sourceSkuId,
      }),
    );
    const schemaProduct = extractOzonSchemaProduct(detailRoot);
    const galleryStore = createOzonImageCandidateStore('main', variantDiagnostics);
    if (galleryState?.coverImage) {
      pushOzonRankedImageCandidate(galleryStore, galleryState.coverImage, 'gallery_state_cover', 0);
    }
    if (Array.isArray(galleryState?.images)) {
      galleryState.images.forEach((image, index) => {
        const src = firstNonEmpty(image?.src, image?.url, image?.imageUrl, image?.coverImage);
        if (src) {
          pushOzonRankedImageCandidate(galleryStore, src, 'gallery_state_image', 10 + index);
        }
      });
    }
    if (schemaProduct?.image) {
      const schemaImageUrls = [];
      collectImageUrls(schemaProduct.image, schemaImageUrls);
      schemaImageUrls.forEach((url, index) => {
        pushOzonRankedImageCandidate(galleryStore, url, 'schema_product_image', 100 + index);
      });
    }
    collectOzonGalleryImagesFromDom(galleryStore, detailRoot, detailUrl);
    const rawCandidates = listOzonImageCandidates(galleryStore);
    videoCoverHints = mergeOzonVideoCoverHints(
      videoCoverHints,
      collectOzonVideoCoverHintsFromImageCandidates(rawCandidates, {
        baseUrl: detailUrl,
        sourceTag: 'ozon_variant_gallery_image_candidates',
        sku: sourceSkuId,
      }),
    );
    const filterResult = await filterOzonCollectedImages(rawCandidates, debugCollector, 'main', variantDiagnostics, {
      limit: 25,
      preferredMinWidth: 700,
      preferredMinHeight: 700,
      fallbackMinWidth: 200,
      fallbackMinHeight: 200,
      skipInspection,
      filterOptions: {
        concurrency: 6,
        timeoutMs: 4000,
      },
    });

    return {
      sourceSkuId,
      detailUrl,
      urls: filterResult.urls,
      selectedCandidates: Array.isArray(filterResult.selectedCandidates) ? filterResult.selectedCandidates : [],
      rawCandidateCount: rawCandidates.length,
      fetchOk: detailDocumentFetch.ok || Boolean(detailPayload),
      fetchStatus: detailDocumentFetch.status,
      entrypointOk: Boolean(detailPayload),
      usedCurrentDetail: false,
      error: detailDocumentFetch.ok ? (detailPayload ? '' : 'entrypoint_payload_missing') : (detailDocumentFetch.error || `HTTP_${detailDocumentFetch.status || 0}`),
      usedFallback: filterResult.usedFallback,
      usedLowResFallback: filterResult.usedLowResFallback,
      videoCoverHints,
      imageDiagnostics: {
        filteredSmallCount: variantDiagnostics.filteredSmallCount.main,
        usedLowResFallback: variantDiagnostics.usedLowResFallback.main,
        usedInspectionFallback: variantDiagnostics.usedInspectionFallback.main,
        selectedImageSources: variantDiagnostics.selectedImageSources.main,
      },
    };
  }

  async function collectOzonGalleryEnrichmentPayload(options = {}) {
    const targets = Array.isArray(options?.targets) ? options.targets : [];
    const debugCollector = [];
    const normalizedTargets = targets
      .map((target) => ({
        skuId: trimLocalString(target?.skuId || target?.sku_id),
        sourceSkuId: trimLocalString(target?.sourceSkuId || target?.source_sku_id),
        variantUrl: trimLocalString(target?.variantUrl || target?.variant_url),
        currentSkuImageUrl: trimLocalString(target?.currentSkuImageUrl || target?.current_sku_image_url),
        priority: Number.isFinite(Number(target?.priority)) ? Number(target.priority) : 99,
      }))
      .filter((target) => target.skuId && target.sourceSkuId)
      .sort((left, right) => left.priority - right.priority);

    if (normalizedTargets.length === 0) {
      return {
        source_platform: 'ozon',
        enrichment_status: 'completed',
        variants: [],
        diagnostics: {
          total_variants: 0,
          completed_variants: 0,
          failed_variants: 0,
          error_samples: [],
        },
      };
    }

    const startedAt = Date.now();
    const variantResults = await mapWithConcurrency(normalizedTargets, 4, async (target) => {
      const galleryResult = await collectOzonVariantMainGalleryImages({
        variant: {
          sku: target.sourceSkuId,
          link: target.variantUrl,
        },
        debugCollector,
        entrypointTimeoutMs: 2500,
        detailDocumentTimeoutMs: 1500,
        skipHtmlWhenEntrypointGallery: true,
        skipInspection: true,
      });
      const mainGalleryImages = Array.isArray(galleryResult.urls) ? galleryResult.urls : [];
      const nextSkuImage = mainGalleryImages[0] ? [mainGalleryImages[0]] : [];

      return {
        sku_id: target.skuId,
        source_sku_id: target.sourceSkuId,
        main_gallery_images: mainGalleryImages,
        next_sku_image: nextSkuImage,
        replace_only_if_current_sku_image_url: target.currentSkuImageUrl || null,
        detail_url: galleryResult.detailUrl || '',
        error: mainGalleryImages.length > 0 ? null : (galleryResult.error || 'main_gallery_empty'),
      };
    });

    const failedVariants = variantResults.filter((item) => !Array.isArray(item.main_gallery_images) || item.main_gallery_images.length === 0);
    const completedVariants = variantResults.length - failedVariants.length;
    return {
      source_platform: 'ozon',
      enrichment_status: failedVariants.length > 0 ? 'partial_failed' : 'completed',
      variants: variantResults,
      diagnostics: {
        total_variants: variantResults.length,
        completed_variants: completedVariants,
        failed_variants: failedVariants.length,
        error_samples: failedVariants.map((item) => item.error).filter(Boolean).slice(0, 10),
        duration_ms: Date.now() - startedAt,
        debug_tail: debugCollector.slice(-10),
      },
    };
  }

  function extractOzonSchemaProduct(root = document) {
    const scripts = Array.from(root?.querySelectorAll?.('script[type="application/ld+json"]') || []);
    for (const script of scripts) {
      const parsed = parseJsonLikeValue(script.textContent || '');
      if (!parsed) continue;

      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const candidate of candidates) {
        if (candidate && typeof candidate === 'object' && candidate['@type'] === 'Product') {
          return candidate;
        }
      }
    }

    return null;
  }

  function normalizePageText(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  }

  function collectVisibleTexts(root, selector, matcher, limit = 12) {
    const nodes = Array.from(root?.querySelectorAll?.(selector) || []).slice(0, 120);
    const matches = [];
    for (const node of nodes) {
      const text = normalizePageText(node?.textContent || '');
      if (!text || !matcher.test(text)) {
        continue;
      }
      const rect = typeof node?.getBoundingClientRect === 'function'
        ? node.getBoundingClientRect()
        : { width: 0, height: 0 };
      if (rect.width <= 0 || rect.height <= 0) {
        continue;
      }
      matches.push(text.slice(0, 80));
      if (matches.length >= limit) {
        break;
      }
    }
    return matches;
  }

  function hasVisibleSelectorMatch(root, selector) {
    const nodes = Array.from(root?.querySelectorAll?.(selector) || []).slice(0, 80);
    return nodes.some((node) => {
      const rect = typeof node?.getBoundingClientRect === 'function'
        ? node.getBoundingClientRect()
        : { width: 0, height: 0 };
      return rect.width > 0 && rect.height > 0;
    });
  }

  function analyzeTaobaoTmallSiteLogin(root = document, pageUrl = window.location.href, options = {}) {
    const title = normalizePageText(
      options.title !== undefined ? options.title : (root?.title || root?.querySelector?.('title')?.textContent || '')
    );
    const bodyText = normalizePageText(
      options.bodyText !== undefined ? options.bodyText : (root?.body?.innerText || root?.body?.textContent || '')
    ).slice(0, 4000);
    const cookieText = String(document.cookie || '');
    const hasMemberCookie = /(?:^|;\s*)(?:_nk_|tracknick|lgc|dnk|unb|cookie2|_w_tb_nick)=/.test(cookieText);
    const hasPasswordInput = siteAuthSignals.hasPasswordInput === true;
    const looksLikeLoginUrl = /login\.taobao\.com|passport\.taobao\.com|login\.tmall\.com|\/member\/login|\/member\/signin|\/account\/signin/i.test(
      String(pageUrl || '')
    );
    const looksLikeLoginTitle =
      /^(登录|欢迎登录|请登录|sign in|signin|login)$/i.test(title) ||
      /登录 - 淘宝|淘宝登录|天猫登录|欢迎登录|sign in|signin/i.test(title);
    const headerAccountTextSelector = [
      '#sm-header a',
      '#sm-header button',
      '#hd a',
      '#hd button',
      '.top-nav a',
      '.top-nav button',
      '.site-nav a',
      '.site-nav button',
      '[class*="topbar"] a',
      '[class*="topbar"] button',
      '[data-spm-anchor-id*="header"] a',
      '[data-spm-anchor-id*="header"] button',
    ].join(',');
    const headerAvatarSelector = [
      '#sm-header img[src*="avatar"]',
      '#hd img[src*="avatar"]',
      '.top-nav img[src*="avatar"]',
      '.site-nav img[src*="avatar"]',
      '[class*="topbar"] img[src*="avatar"]',
      '[data-spm-anchor-id*="header"] img[src*="avatar"]',
      '#sm-header [class*="avatar"] img',
      '#hd [class*="avatar"] img',
      '.top-nav [class*="avatar"] img',
      '.site-nav [class*="avatar"] img',
      '[class*="topbar"] [class*="avatar"] img',
      '[data-spm-anchor-id*="header"] [class*="avatar"] img',
      '#sm-header [class*="user"] img',
      '#hd [class*="user"] img',
      '.top-nav [class*="user"] img',
      '.site-nav [class*="user"] img',
      '[class*="topbar"] [class*="user"] img',
      '[data-spm-anchor-id*="header"] [class*="user"] img',
    ].join(',');
    const headerNicknameSelector = [
      '#sm-header [data-nick]',
      '#hd [data-nick]',
      '.top-nav [data-nick]',
      '.site-nav [data-nick]',
      '[class*="topbar"] [data-nick]',
      '[data-spm-anchor-id*="header"] [data-nick]',
      '#sm-header [class*="nick"]',
      '#hd [class*="nick"]',
      '.top-nav [class*="nick"]',
      '.site-nav [class*="nick"]',
      '[class*="topbar"] [class*="nick"]',
      '[data-spm-anchor-id*="header"] [class*="nick"]',
      '#sm-header [class*="user-name"]',
      '#hd [class*="user-name"]',
      '.top-nav [class*="user-name"]',
      '.site-nav [class*="user-name"]',
      '[class*="topbar"] [class*="user-name"]',
      '[data-spm-anchor-id*="header"] [class*="user-name"]',
    ].join(',');
    const headerAccountHrefSelector = [
      '#sm-header a[href*="i.taobao.com"]',
      '#hd a[href*="i.taobao.com"]',
      '.top-nav a[href*="i.taobao.com"]',
      '.site-nav a[href*="i.taobao.com"]',
      '[class*="topbar"] a[href*="i.taobao.com"]',
      '[data-spm-anchor-id*="header"] a[href*="i.taobao.com"]',
      '#sm-header a[href*="buyertrade"]',
      '#hd a[href*="buyertrade"]',
      '.top-nav a[href*="buyertrade"]',
      '.site-nav a[href*="buyertrade"]',
      '[class*="topbar"] a[href*="buyertrade"]',
      '[data-spm-anchor-id*="header"] a[href*="buyertrade"]',
    ].join(',');
    const logoutSelector = [
      'a[href*="logout"]',
      'a[href*="login_out"]',
      'a[href*="member/logout"]',
      'a[href*="signout"]',
      '[data-spm*="logout"]',
    ].join(',');
    const headerLoginPrompts = collectVisibleTexts(
      root,
      headerAccountTextSelector,
      /请登录|亲，请登录|欢迎登录|免费注册|立即登录|去登录|sign in|signin/i,
    );
    const headerAccountEntries = collectVisibleTexts(
      root,
      headerAccountTextSelector,
      /已买到的宝贝|我的淘宝|我的天猫|购物车|收藏夹|收藏的店铺|联系客服|消息|退出|待收货|待发货|待付款|卖家中心|账号设置|我的订单|个人中心|旺旺/i,
    );
    const hasVisibleLogout = collectVisibleTexts(root, logoutSelector, /退出|登出|注销|logout|sign out/i, 4).length > 0;
    const headerNicknames = collectVisibleTexts(root, headerNicknameSelector, /.+/, 8);
    const hasHeaderNickname = headerNicknames.length > 0;
    const hasHeaderAccountEntry =
      hasHeaderNickname ||
      hasVisibleSelectorMatch(root, headerAccountHrefSelector) ||
      hasVisibleSelectorMatch(root, headerAvatarSelector) ||
      headerAccountEntries.length > 0;
    const pagePath = (() => {
      try {
        return new URL(String(pageUrl || ''), window.location.href).pathname || '';
      } catch (_) {
        return String(pageUrl || '');
      }
    })();
    const hasProductDetailSignal = Boolean(
      /(?:^|\/)(?:item|detail)\.htm/i.test(pagePath) ||
      root?.querySelector?.(
        '#J_Title, .tb-main-title, [class*="ItemHeader"], [class*="mainPic"], [class*="Gallery"], meta[property="og:title"], meta[property="og:image"]'
      )
    );
    const hasListPageSignal = Boolean(
      root?.querySelector?.(
        'a[href*="item.taobao.com/item.htm"], a[href*="detail.tmall.com/item.htm"], .SearchCard, [class*="doubleCardWrapper"], [class*="cardWrapper"], [data-spm-anchor-id*="item"]'
      )
    );
    const hasHomePageSignal = Boolean(
      root?.querySelector?.(
        '#J_SiteNav, #J_TSearchForm, form[action*="search.taobao.com/search"], form[action*="list.tmall.com/search_product.htm"], input[placeholder*="搜索"], [class*="channel"], [class*="category"], [class*="service"]'
      )
    );
    const hasRecognizableLoggedInSignal = Boolean(
      hasMemberCookie || hasVisibleLogout || hasHeaderAccountEntry
    );
    const hasRecognizableCommerceSignal = Boolean(
      hasProductDetailSignal || hasListPageSignal || hasHomePageSignal
    );
    const bodyLooksLikeLogin =
      /登录后继续|请登录后继续|请先登录后继续|登录后查看|亲，请登录/.test(bodyText) &&
      !hasRecognizableLoggedInSignal &&
      !hasRecognizableCommerceSignal;
    const bodyLooksLikeVerification =
      /安全验证|人机验证|验证码|异常|访问受限/.test(bodyText) &&
      !hasRecognizableLoggedInSignal &&
      !hasRecognizableCommerceSignal;
    const hasHeaderLoginPrompt = headerLoginPrompts.length > 0;

    const positiveSignals = [];
    const negativeSignals = [];
    const weakNegativeSignals = [];
    if (looksLikeLoginUrl) {
      negativeSignals.push('login_url');
    } else if (hasPasswordInput && !hasRecognizableCommerceSignal) {
      negativeSignals.push('password_input');
    } else if (!hasRecognizableLoggedInSignal && !hasRecognizableCommerceSignal && looksLikeLoginTitle) {
      negativeSignals.push('login_title');
    }
    if (!hasRecognizableLoggedInSignal && hasHeaderLoginPrompt) {
      weakNegativeSignals.push('header_login_prompt');
    }
    if (hasMemberCookie) positiveSignals.push('member_cookie');
    if (hasVisibleLogout) positiveSignals.push('logout_entry');
    if (hasHeaderAccountEntry) positiveSignals.push('header_account_entry');

    const siteAuthState = negativeSignals.length > 0
      ? 'logged_out'
      : (positiveSignals.length > 0 ? 'logged_in' : 'unknown');
    const siteBlockKind = negativeSignals.length > 0
      ? 'login'
      : ((bodyLooksLikeLogin || bodyLooksLikeVerification) ? 'verification' : null);
    const loginDetected = siteAuthState === 'logged_out';
    const loginReason = negativeSignals[0] || (siteBlockKind === 'verification' ? 'verification_interstitial' : '');

    return {
      title,
      bodyText,
      hasMemberCookie,
      hasPasswordInput,
      looksLikeLoginUrl,
      looksLikeLoginTitle,
      hasHeaderLoginPrompt,
      hasHeaderAccountEntry,
      hasVisibleLogout,
      hasRecognizableLoggedInSignal,
      hasRecognizableCommerceSignal,
      hasProductDetailSignal,
      hasListPageSignal,
      hasHomePageSignal,
      headerLoginPrompts,
      headerAccountEntries,
      headerNicknames,
      bodyLooksLikeLogin,
      bodyLooksLikeVerification,
      ignoredGenericLoginCta: !hasHeaderLoginPrompt && /请登录|亲，请登录|立即登录|去登录/.test(bodyText),
      siteAuthState,
      siteBlockKind,
      loginDetected,
      loginReason,
      siteLoggedIn: siteAuthState === 'logged_in',
      positiveSignals,
      negativeSignals,
      weakNegativeSignals,
    };
  }

  function analyze1688SiteLogin(root = document, pageUrl = window.location.href, options = {}) {
    const title = normalizePageText(
      options.title !== undefined ? options.title : (root?.title || root?.querySelector?.('title')?.textContent || '')
    );
    const bodyText = normalizePageText(
      options.bodyText !== undefined ? options.bodyText : (root?.body?.innerText || root?.body?.textContent || '')
    ).slice(0, 4000);
    const cookieText = String(document.cookie || '');
    const hasAlibabaLoginCookie = /(?:^|;\s*)(?:__cn_logon__|__cn_logon_id|cn_user|loginId|memberId|aliww|cookie2|xman_us_t|xman_us_f|xman_t|xman_f|xman_u|xman_s|xman_lks)=/.test(cookieText);
    const hasTaobaoMemberCookie = /(?:^|;\s*)(?:_nk_|tracknick|lgc|dnk|unb|cookie2|_w_tb_nick)=/.test(cookieText);
    const hasMemberCookie = hasAlibabaLoginCookie || hasTaobaoMemberCookie;
    const hasPasswordInput = siteAuthSignals.hasPasswordInput === true;
    const looksLikeLoginUrl = /login\.1688\.com|auth\.1688\.com|\/member\/login|\/member\/signin|\/account\/signin/i.test(
      String(pageUrl || '')
    );
    const looksLikeLoginTitle =
      /^(登录|欢迎登录|请登录|sign in|signin|login)$/i.test(title) ||
      /阿里巴巴登录|欢迎登录|sign in|signin/i.test(title);
    const headerAccountTextSelector = [
      '#sm-header a',
      '#sm-header button',
      '#hd a',
      '#hd button',
      '.top-nav a',
      '.top-nav button',
      '.site-nav a',
      '.site-nav button',
      '[class*="topbar"] a',
      '[class*="topbar"] button',
      '[data-spm-anchor-id*="header"] a',
      '[data-spm-anchor-id*="header"] button',
    ].join(',');
    const headerAvatarSelector = [
      '#sm-header img[src*="avatar"]',
      '#hd img[src*="avatar"]',
      '.top-nav img[src*="avatar"]',
      '.site-nav img[src*="avatar"]',
      '[class*="topbar"] img[src*="avatar"]',
      '[data-spm-anchor-id*="header"] img[src*="avatar"]',
      '#sm-header [class*="avatar"] img',
      '#hd [class*="avatar"] img',
      '.top-nav [class*="avatar"] img',
      '.site-nav [class*="avatar"] img',
      '[class*="topbar"] [class*="avatar"] img',
      '[data-spm-anchor-id*="header"] [class*="avatar"] img',
      '#sm-header [class*="user"] img',
      '#hd [class*="user"] img',
      '.top-nav [class*="user"] img',
      '.site-nav [class*="user"] img',
      '[class*="topbar"] [class*="user"] img',
      '[data-spm-anchor-id*="header"] [class*="user"] img',
    ].join(',');
    const headerNicknameSelector = [
      '#sm-header [data-nick]',
      '#hd [data-nick]',
      '.top-nav [data-nick]',
      '.site-nav [data-nick]',
      '[class*="topbar"] [data-nick]',
      '[data-spm-anchor-id*="header"] [data-nick]',
      '#sm-header [class*="nick"]',
      '#hd [class*="nick"]',
      '.top-nav [class*="nick"]',
      '.site-nav [class*="nick"]',
      '[class*="topbar"] [class*="nick"]',
      '[data-spm-anchor-id*="header"] [class*="nick"]',
      '#sm-header [class*="user-name"]',
      '#hd [class*="user-name"]',
      '.top-nav [class*="user-name"]',
      '.site-nav [class*="user-name"]',
      '[class*="topbar"] [class*="user-name"]',
      '[data-spm-anchor-id*="header"] [class*="user-name"]',
    ].join(',');
    const headerAccountHrefSelector = [
      '#sm-header a[href*="1688.com/member"]',
      '#hd a[href*="1688.com/member"]',
      '.top-nav a[href*="1688.com/member"]',
      '.site-nav a[href*="1688.com/member"]',
      '[class*="topbar"] a[href*="1688.com/member"]',
      '[data-spm-anchor-id*="header"] a[href*="1688.com/member"]',
      '#sm-header a[href*="workbench"]',
      '#hd a[href*="workbench"]',
      '.top-nav a[href*="workbench"]',
      '.site-nav a[href*="workbench"]',
      '[class*="topbar"] a[href*="workbench"]',
      '[data-spm-anchor-id*="header"] a[href*="workbench"]',
    ].join(',');
    const logoutSelector = [
      'a[href*="logout"]',
      'a[href*="login_out"]',
      'a[href*="member/logout"]',
      'a[href*="signout"]',
      '[data-spm*="logout"]',
    ].join(',');
    const headerLoginPrompts = collectVisibleTexts(
      root,
      headerAccountTextSelector,
      /请登录|亲，请登录|欢迎登录|免费注册|立即登录|去登录|sign in|signin/i,
    );
    const headerAccountEntries = collectVisibleTexts(
      root,
      headerAccountTextSelector,
      /买家中心|工作台|我的阿里|我的1688|消息|旺旺|采购单|进货单|我的采购单|我的订单|购物车|收藏夹/i,
      8,
    );
    const headerNicknames = collectVisibleTexts(root, headerNicknameSelector, /.+/, 8);
    const hasVisibleLogout = collectVisibleTexts(root, logoutSelector, /退出|登出|注销|logout|sign out/i, 4).length > 0;
    const hasHeaderAccountEntry =
      headerNicknames.length > 0 ||
      hasVisibleSelectorMatch(root, headerAccountHrefSelector) ||
      hasVisibleSelectorMatch(root, headerAvatarSelector) ||
      headerAccountEntries.length > 0;
    const hasStructuredOfferData = Boolean(
      window.context?.result?.global?.globalData?.model?.offerBaseInfo ||
      window.__INIT_DATA?.globalData?.offerBaseInfo
    );
    const pagePath = (() => {
      try {
        return new URL(String(pageUrl || ''), window.location.href).pathname || '';
      } catch (_) {
        return String(pageUrl || '');
      }
    })();
    const hasDetailPageSignal = Boolean(
      /\/offer\/\d+(\.html)?/i.test(pagePath) ||
      root?.querySelector?.(
        '#gallery, #detail, [data-module="od_picture_gallery"], [data-module="od_product_description"], .module-od-picture-gallery'
      )
    );
    const hasListPageSignal = Boolean(
      root?.querySelector?.(
        'a[href*="detail.1688.com/offer/"], a[href*="offerId="], a[href*="/offer/"], [data-tracker="offer"], .offer-item, [class*="offerItem"], [class*="search-offer"], [class*="search-item"]'
      )
    );
    const hasHomePageSignal = Boolean(
      root?.querySelector?.(
        'form[action*="s.1688.com"], form[action*="/offer_search/-"], input[placeholder*="搜索"], input[name="keywords"], [class*="nav"], [class*="category"], [class*="industry-market"], [data-spm*="nav"]'
      )
    );
    const hasRecognizableLoggedInSignal = Boolean(
      hasMemberCookie || hasVisibleLogout || hasHeaderAccountEntry
    );
    const hasRecognizablePageSignal = Boolean(
      hasStructuredOfferData || hasDetailPageSignal || hasListPageSignal || hasHomePageSignal
    );
    const bodyLooksLikeLogin =
      /登录后可见|请先登录1688|欢迎登录/.test(bodyText) &&
      !hasRecognizableLoggedInSignal &&
      !hasRecognizablePageSignal;
    const bodyLooksLikeVerification =
      /验证|安全验证|验证码|访问受限|异常/.test(bodyText) &&
      !hasRecognizableLoggedInSignal &&
      !hasRecognizablePageSignal;
    const positiveSignals = [];
    const negativeSignals = [];
    const weakNegativeSignals = [];

    if (looksLikeLoginUrl) {
      negativeSignals.push('login_url');
    } else if (hasPasswordInput && !hasRecognizablePageSignal) {
      negativeSignals.push('password_input');
    } else if (!hasRecognizableLoggedInSignal && !hasRecognizablePageSignal && looksLikeLoginTitle) {
      negativeSignals.push('login_title');
    }
    if (headerLoginPrompts.length > 0) {
      weakNegativeSignals.push('header_login_prompt');
    }
    if (hasMemberCookie) positiveSignals.push('member_cookie');
    if (hasVisibleLogout) positiveSignals.push('logout_entry');
    if (hasHeaderAccountEntry) positiveSignals.push('header_account_entry');

    const siteAuthState = negativeSignals.length > 0
      ? 'logged_out'
      : (positiveSignals.length > 0 ? 'logged_in' : 'unknown');
    const siteBlockKind = negativeSignals.length > 0
      ? 'login'
      : ((bodyLooksLikeLogin || bodyLooksLikeVerification) ? 'verification' : null);

    return {
      title,
      bodyText,
      hasMemberCookie,
      hasPasswordInput,
      looksLikeLoginUrl,
      looksLikeLoginTitle,
      hasHeaderAccountEntry,
      hasVisibleLogout,
      hasRecognizableLoggedInSignal,
      hasRecognizablePageSignal,
      hasStructuredOfferData,
      hasDetailPageSignal,
      hasListPageSignal,
      hasHomePageSignal,
      headerLoginPrompts,
      headerAccountEntries,
      headerNicknames,
      bodyLooksLikeLogin,
      bodyLooksLikeVerification,
      siteAuthState,
      siteBlockKind,
      loginDetected: siteAuthState === 'logged_out',
      loginReason: negativeSignals[0] || (siteBlockKind === 'verification' ? 'verification_interstitial' : ''),
      siteLoggedIn: siteAuthState === 'logged_in',
      positiveSignals,
      negativeSignals,
      weakNegativeSignals,
    };
  }

  function resolveLocalSiteLoginMessage(platform) {
    if (platform === 'wildberries') return '请先登录 Wildberries';
    if (platform === 'amazon') return '请先登录 Amazon';
    if (platform === 'ozon') return '请先完成Ozon登录/验证';
    if (platform === 'pdd') return '请先登录拼多多';
    return platform === '1688' ? '请先登录1688' : '请先登录淘宝/天猫';
  }

  function resolveLocalSiteVerificationMessage(platform) {
    if (platform === 'wildberries') return '请先完成 Wildberries 验证';
    if (platform === 'amazon') return '请先完成 Amazon 验证';
    if (platform === 'ozon') return '请先完成Ozon登录/验证';
    if (platform === 'pdd') return '请先完成拼多多验证';
    return platform === '1688' ? '请先完成1688验证' : '请先完成淘宝/天猫验证';
  }

  function getAmazonExchangeRateSnapshot(currency) {
    const normalizedCurrency = String(currency || '').trim().toUpperCase();
    const item = injectedExchangeRates?.[normalizedCurrency];
    const rateValue = Number(item?.rate_value ?? item?.rateValue);
    if (!normalizedCurrency || !Number.isFinite(rateValue) || rateValue <= 0) {
      return null;
    }
    return {
      currency: normalizedCurrency,
      rateValue,
      effectiveDate: typeof item?.effective_date === 'string'
        ? item.effective_date
        : (typeof item?.effectiveDate === 'string' ? item.effectiveDate : null),
      fetchedAt: typeof item?.fetched_at === 'string'
        ? item.fetched_at
        : (typeof item?.fetchedAt === 'string' ? item.fetchedAt : null),
      source: typeof item?.source === 'string' ? item.source : '',
    };
  }

  function parseAmazonPriceText(value, fallbackCurrency = '') {
    const text = normalizeTextContent(value);
    if (!text) return null;

    let currency = '';
    if (/JPY|¥|￥/i.test(text)) currency = 'JPY';
    if (/US\$|USD|\$/i.test(text)) currency = 'USD';
    if (/€|EUR/i.test(text)) currency = 'EUR';
    if (/£|GBP/i.test(text)) currency = 'GBP';
    if (/CA\$|CAD/i.test(text)) currency = 'CAD';
    if (/MXN|Mex\$|M\.N\./i.test(text)) currency = 'MXN';
    if (/R\$|BRL/i.test(text)) currency = 'BRL';
    if (!currency) currency = String(fallbackCurrency || '').trim().toUpperCase();

    const compact = text
      .replace(/[\u00a0\u2009\u202f]/g, ' ')
      .replace(/[^\d,.\s]/g, '')
      .trim();
    const numberMatches = compact.match(/\d[\d\s.,]*/g) || [];
    if (numberMatches.length === 0) return null;

    const rawNumber = numberMatches[0].replace(/\s+/g, '');
    const lastComma = rawNumber.lastIndexOf(',');
    const lastDot = rawNumber.lastIndexOf('.');
    let normalized = rawNumber;
    if (lastComma > -1 && lastDot > -1) {
      normalized = lastComma > lastDot
        ? rawNumber.replace(/\./g, '').replace(',', '.')
        : rawNumber.replace(/,/g, '');
    } else if (lastComma > -1) {
      const decimalLength = rawNumber.length - lastComma - 1;
      normalized = decimalLength === 2 ? rawNumber.replace(',', '.') : rawNumber.replace(/,/g, '');
    } else if (lastDot > -1) {
      const decimalLength = rawNumber.length - lastDot - 1;
      normalized = decimalLength === 3 ? rawNumber.replace(/\./g, '') : rawNumber;
    }

    const amount = Number(normalized);
    if (!Number.isFinite(amount) || amount <= 0 || !currency) return null;
    return {
      source_price_display: text,
      source_price_amount: amount,
      source_price_currency: currency,
    };
  }

  function convertAmazonPriceToCny(price, exchangeRateSnapshot) {
    if (!price || !exchangeRateSnapshot) return null;
    const amount = Number(price.source_price_amount);
    const rate = Number(exchangeRateSnapshot.rateValue);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(rate) || rate <= 0) {
      return null;
    }
    return roundMoney(amount * rate, 2);
  }

  function isAmazonImageUrl(url) {
    if (!url) return false;
    try {
      const parsed = new URL(String(url), window.location.href);
      return /(?:^|\.)media-amazon\.com$/i.test(parsed.hostname) || /(?:^|\.)images-amazon\.com$/i.test(parsed.hostname);
    } catch (_) {
      return /(?:media-amazon|images-amazon)\.com/i.test(String(url));
    }
  }

  function normalizeAmazonImageUrl(url, options = {}) {
    const resolved = resolveUrlWithBase(url, options.baseUrl || window.location.href);
    if (!resolved) return '';
    if (!isAmazonImageUrl(resolved)) return normalizePlatformImageUrl(resolved) || resolved;
    if (options.upscaleThumbnail !== true) return resolved;

    return resolved.replace(
      /\._(?:AC_)?(?:US|SS|SX|SY|SL|UL|SR)\d+(?:[,_A-Z0-9-]*)*_\.(jpe?g|png|webp)(?=($|[?#]))/i,
      '._AC_SL1500_.$1'
    );
  }

  function getAmazonImageDedupeKey(url) {
    const clean = normalizeAmazonImageUrl(url);
    if (!clean) return '';
    if (!isAmazonImageUrl(clean)) return buildImageDedupeKey(clean);
    try {
      const parsed = new URL(clean, window.location.href);
      const path = parsed.pathname
        .replace(/\._[^/.]+_\.(jpe?g|png|webp)(?=($|[?#]))/i, '.$1')
        .replace(/\.SS\d+[^/.]*\.(jpe?g|png|webp)(?=($|[?#]))/i, '.$1')
        .replace(/\/+/g, '/')
        .toLowerCase();
      return `${parsed.hostname.toLowerCase()}${path}`;
    } catch (_) {
      return clean.split('?')[0].split('#')[0].toLowerCase();
    }
  }

  function inferAmazonImageMaxDimension(url) {
    const text = String(url || '');
    const values = [];
    const patterns = [
      /[._](?:AC_)?(?:SL|SX|SY|SS|US|UL)(\d{2,5})/gi,
      /(?:^|[,_])SR(\d{2,5}),(\d{2,5})/gi,
      /(?:^|[,_])CR\d+,\d+,(\d{2,5}),(\d{2,5})/gi,
      /[._](\d{2,5})x(\d{2,5})(?=\.)/gi,
    ];
    patterns.forEach((pattern) => {
      let match = pattern.exec(text);
      while (match) {
        match.slice(1).forEach((value) => {
          const parsed = Number(value);
          if (Number.isFinite(parsed)) values.push(parsed);
        });
        match = pattern.exec(text);
      }
    });
    return values.length > 0 ? Math.max(...values) : 0;
  }

  function isAmazonThumbnailImageUrl(url) {
    return /\._AC_US\d+_|\._SS\d+_?|\.SS\d+_|\._(?:SX|SY|SL|UL)\d{2,3}_|[,_]SR\d{2,3},\d{2,3}/i.test(String(url || ''));
  }

  function getAmazonImageRejectReason(url, source = '') {
    const text = `${source} ${url || ''}`;
    if (/sprite|transparent|grey-pixel|loading|\/sash\//i.test(text)) return 'placeholder_or_sprite';
    if (/(?:^|[._/-])1x1(?:[._/-]|$)|[?&](?:w|width|h|height)=1(?:&|$)/i.test(text)) return 'placeholder_or_sprite';
    if (/play-button-overlay-thumb|play-icon-overlay|video|\.SX\d+_SY\d+_CR/i.test(text)) return 'video_thumbnail';
    if (/\._AC_SR\d{2,3},\d{2,3}_|[,_]SR\d{2,3},\d{2,3}|(?:^|[._])(?:UL|US|SS)\d{2,3}(?:[,_]|_|\.)/i.test(text)) {
      return 'low_resolution_thumbnail';
    }
    if (/images-na\.ssl-images-amazon\.com\/images\/I\/.+\._AC_UL\d{2,3}_SR\d{2,3},\d{2,3}_/i.test(text)) {
      return 'recommendation_thumbnail';
    }
    return '';
  }

  function collectAmazonImageBlockColorImageItems(root = document, options = {}) {
    const items = [];
    const seenBlocks = new Set();
    const scripts = Array.from(root?.querySelectorAll?.('script') || []);
    const currentAsin = String(
      options.currentAsin ||
      parseAmazonAsinFromUrl(options.baseUrl || window.location.href) ||
      ''
    ).trim().toUpperCase();

    scripts.forEach((script) => {
      const text = script.textContent || '';
      if (!/colorImages/i.test(text) || !/(?:hiRes|large|main)/i.test(text)) return;
      if (!/ImageBlockATF/i.test(text)) return;

      const scriptAsin = String(extractAmazonJsonValueAfterKey(text, 'asin') || '').trim().toUpperCase();
      if (currentAsin && scriptAsin && scriptAsin !== currentAsin) return;

      let searchFrom = 0;
      while (searchFrom < text.length) {
        const colorImagesIndex = text.indexOf('colorImages', searchFrom);
        if (colorImagesIndex < 0) break;
        const chunk = text.slice(colorImagesIndex, Math.min(text.length, colorImagesIndex + 500000));
        const initialImages = extractAmazonJsonValueAfterKey(chunk, 'initial');
        if (Array.isArray(initialImages) && initialImages.length > 0) {
          const signature = initialImages
            .map((item) => `${item?.hiRes || ''}|${item?.large || ''}|${item?.variant || ''}`)
            .join('\n');
          if (!seenBlocks.has(signature)) {
            seenBlocks.add(signature);
            items.push(...initialImages);
          }
        }
        searchFrom = colorImagesIndex + 'colorImages'.length;
      }
    });

    return items;
  }

  function collectAmazonImageUrls(debugCollector = null, options = {}) {
    const root = options?.root || document;
    const debugType = options?.debugType || 'amazon_image_candidates';
    const baseUrl = options?.baseUrl || window.location.href;
    const candidates = [];
    const rejectedCounts = {};
    const rejectCandidate = (reason) => {
      if (!reason) return;
      rejectedCounts[reason] = (rejectedCounts[reason] || 0) + 1;
    };
    const pushCandidate = (rawUrl, source, priority, dimensions = null) => {
      const rawRejectReason = getAmazonImageRejectReason(rawUrl, source);
      if (rawRejectReason) {
        rejectCandidate(rawRejectReason);
        return;
      }
      const normalized = normalizeAmazonImageUrl(rawUrl, { upscaleThumbnail: true, baseUrl });
      if (!normalized || !/^https?:\/\//i.test(normalized)) return;
      const normalizedRejectReason = getAmazonImageRejectReason(normalized, source);
      if (normalizedRejectReason) {
        rejectCandidate(normalizedRejectReason);
        return;
      }
      const dynamicMax = Array.isArray(dimensions)
        ? Math.max(Number(dimensions[0]) || 0, Number(dimensions[1]) || 0)
        : 0;
      const maxDimension = Math.max(dynamicMax, inferAmazonImageMaxDimension(normalized));
      const thumbnailPenalty = isAmazonThumbnailImageUrl(rawUrl) ? 5000 : 0;
      const hiresBonus = /data-old-hires|data-a-hires|hiRes|_AC_S[LYX]\d{3,5}_/i.test(`${source} ${normalized}`) ? 1200 : 0;
      candidates.push({
        url: normalized,
        source,
        score: priority + maxDimension + hiresBonus - thumbnailPenalty,
        maxDimension,
        wasThumbnail: isAmazonThumbnailImageUrl(rawUrl),
      });
    };

    const pushNodeImages = (node, source, priority) => {
      if (!node) return;
      [
        ['data-old-hires', 1600],
        ['data-a-hires', 1500],
        ['data-src', 900],
        ['src', 800],
      ].forEach(([attr, offset]) => {
        const value = node.getAttribute?.(attr);
        if (value) pushCandidate(value, `${source}:${attr}`, priority + offset);
      });
      if (node.src) pushCandidate(node.src, `${source}:property-src`, priority + 700);
      const dynamicImage = parseJsonLikeValue(node.getAttribute?.('data-a-dynamic-image'));
      if (dynamicImage && typeof dynamicImage === 'object') {
        Object.entries(dynamicImage).forEach(([url, dimensions]) => {
          pushCandidate(url, `${source}:data-a-dynamic-image`, priority + 1200, dimensions);
        });
      }
      extractSrcsetUrls(node.getAttribute?.('srcset') || '').forEach((url) => {
        pushCandidate(url?.url || url, `${source}:srcset`, priority + 600);
      });
    };
    const pushImageBlockItem = (item, index) => {
      if (!item || typeof item !== 'object') return;
      const variant = normalizeTextContent(item.variant || `image_${index + 1}`) || `image_${index + 1}`;
      const source = `image_block_color_images:${variant}`;
      const mainImages = item.main && typeof item.main === 'object' ? item.main : null;
      const mainImageEntries = mainImages ? Object.entries(mainImages) : [];
      const bestMainImage = mainImageEntries
        .map(([url, dimensions]) => ({
          url,
          dimensions,
          score: Array.isArray(dimensions)
            ? Math.max(Number(dimensions[0]) || 0, Number(dimensions[1]) || 0)
            : inferAmazonImageMaxDimension(url),
        }))
        .sort((left, right) => right.score - left.score)[0] || null;

      if (item.hiRes) {
        pushCandidate(item.hiRes, `${source}:hiRes`, 26000);
      } else if (bestMainImage?.url) {
        pushCandidate(bestMainImage.url, `${source}:main`, 24500, bestMainImage.dimensions);
      } else if (item.large) {
        pushCandidate(item.large, `${source}:large`, 23500);
      } else if (item.lowRes) {
        pushCandidate(item.lowRes, `${source}:lowRes`, 18000);
      }
    };

    collectAmazonImageBlockColorImageItems(root, {
      baseUrl,
      currentAsin: parseAmazonAsinFromUrl(baseUrl),
    }).forEach((item, index) => {
      pushImageBlockItem(item, index);
    });

    root.querySelectorAll('#landingImage, [data-a-image-name="landingImage"]').forEach((node) => {
      pushNodeImages(node, 'landing_image', 20000);
    });
    root.querySelectorAll('.desktop-media-mainView [data-old-hires], .desktop-media-mainView [data-a-dynamic-image], .desktop-media-mainView img').forEach((node) => {
      pushNodeImages(node, 'desktop_media_main_view', 15000);
    });
    root.querySelectorAll('#imgTagWrapperId img, #main-image-container img, #imageBlock [data-old-hires], #imageBlock [data-a-dynamic-image]').forEach((node) => {
      pushNodeImages(node, 'image_block_main', 12000);
    });
    root.querySelectorAll('#altImages img').forEach((node) => {
      pushNodeImages(node, 'alt_images_thumbnail', 1000);
    });
    root.querySelectorAll('#mediaBlock_feature_div img').forEach((node) => {
      pushNodeImages(node, 'media_block_fallback', 5000);
    });

    const sorted = candidates
      .sort((left, right) => right.score - left.score)
      .filter((candidate) => candidate.url);
    const seen = new Set();
    const urls = [];
    sorted.forEach((candidate) => {
      const key = getAmazonImageDedupeKey(candidate.url);
      if (!key || seen.has(key)) return;
      seen.add(key);
      urls.push(candidate.url);
    });

    if (Array.isArray(debugCollector)) {
      debugCollector.push({
        type: debugType,
        details: {
          raw_candidate_count: candidates.length,
          kept_count: urls.length,
          rejected_count: Object.values(rejectedCounts).reduce((sum, count) => sum + count, 0),
          rejected_reasons: rejectedCounts,
          top_candidates: sorted.slice(0, 12).map((item) => ({
            source: item.source,
            max_dimension: item.maxDimension,
            was_thumbnail: item.wasThumbnail,
            score: item.score,
            url: item.url,
          })),
        },
      });
    }

    const outputLimit = Number.isFinite(options?.limit) && options.limit > 0 ? Number(options.limit) : 80;
    return urls.slice(0, outputLimit);
  }

  function collectAmazonDescriptionImages(debugCollector = null) {
    const candidates = [];
    const rejectedCounts = {};
    let rawCandidateCount = 0;
    const rejectCandidate = (reason) => {
      if (!reason) return;
      rejectedCounts[reason] = (rejectedCounts[reason] || 0) + 1;
    };
    const pushDescriptionCandidate = (rawUrl, source) => {
      rawCandidateCount += 1;
      const rawRejectReason = getAmazonImageRejectReason(rawUrl, source);
      if (rawRejectReason) {
        rejectCandidate(rawRejectReason);
        return;
      }
      const normalized = normalizeAmazonImageUrl(rawUrl, { upscaleThumbnail: false });
      if (!normalized || !/^https?:\/\//i.test(normalized)) return;
      const normalizedRejectReason = getAmazonImageRejectReason(normalized, source);
      if (normalizedRejectReason) {
        rejectCandidate(normalizedRejectReason);
        return;
      }
      candidates.push(normalized);
    };
    document.querySelectorAll('#aplus img, #aplusBrandStory_feature_div img, #aplus_feature_div img, #productDescription img, #dpx-aplus-product-description_feature_div img').forEach((node) => {
      [
        ['data-old-hires', node.getAttribute?.('data-old-hires')],
        ['data-a-hires', node.getAttribute?.('data-a-hires')],
        ['data-src', node.getAttribute?.('data-src')],
        ['src', node.getAttribute?.('src')],
        ['property-src', node.src],
      ].forEach(([source, url]) => {
        if (url) pushDescriptionCandidate(url, `description_images:${source}`);
      });
      extractSrcsetUrls(node.getAttribute?.('srcset') || '').forEach((url) => {
        pushDescriptionCandidate(url?.url || url, 'description_images:srcset');
      });
    });
    const urls = dedupeUrls(candidates).slice(0, 80);
    if (Array.isArray(debugCollector)) {
      debugCollector.push({
        type: 'amazon_description_image_candidates',
        details: {
          raw_candidate_count: rawCandidateCount,
          kept_count: urls.length,
          rejected_count: Object.values(rejectedCounts).reduce((sum, count) => sum + count, 0),
          rejected_reasons: rejectedCounts,
        },
      });
    }
    return urls;
  }

  function collectAmazonDetailRows() {
    const params = {};
    const addParam = (label, value) => {
      const key = normalizeTextContent(label).replace(/[:：]$/, '');
      const normalizedValue = normalizeTextContent(value);
      if (!key || !normalizedValue || key.length > 80 || normalizedValue.length > 1000) return;
      params[key] = normalizedValue;
    };

    document.querySelectorAll('#productDetails_techSpec_section_1 tr, #productDetails_detailBullets_sections1 tr, #prodDetails tr, #productOverview_feature_div tr, #productFactsDesktopExpander tr, #productDetails tr, table.prodDetTable tr, #voyager-ns-desktop-side-sheet-content tr').forEach((row) => {
      addParam(row.querySelector('th, td.a-span3, .a-span3')?.textContent, row.querySelector('td, td.a-span9, .a-span9')?.textContent);
    });
    document.querySelectorAll('#detailBullets_feature_div li, #detailBulletsWrapper_feature_div li, #poExpander li, #productFactsDesktopExpander li').forEach((row) => {
      const bold = row.querySelector('span.a-text-bold, b');
      const label = bold?.textContent || '';
      const value = normalizeTextContent(row.textContent || '').replace(normalizeTextContent(label), '');
      addParam(label, value);
    });
    document.querySelectorAll('#productOverview_feature_div .a-section.a-spacing-small, #productFactsDesktopExpander .a-fixed-left-grid, #productOverview_feature_div .a-fixed-left-grid').forEach((row) => {
      const label = row.querySelector('.a-color-secondary, .a-text-bold, .a-fixed-left-grid-col:first-child')?.textContent || '';
      const value = row.querySelector('.a-color-base:not(.a-color-secondary), .a-fixed-left-grid-col:last-child')?.textContent || '';
      addParam(label, value);
    });
    document.querySelectorAll('#importantInformation h3, #importantInformation_feature_div h3, #pqv-important-information h3').forEach((heading) => {
      let value = '';
      let current = heading.nextElementSibling;
      while (current && !/^H[1-6]$/i.test(current.tagName || '')) {
        value = normalizeTextContent(`${value} ${current.textContent || ''}`);
        current = current.nextElementSibling;
      }
      addParam(heading.textContent, value);
    });

    return params;
  }

  function parseAmazonWeightTextToGrams(value) {
    const text = normalizeTextContent(value).toLowerCase();
    if (!text) return null;
    const matches = Array.from(text.matchAll(/(\d+(?:[.,]\d+)?)\s*(公斤|千克|克|kg|kgs|kilogram|kilograms|g|gram|grams|lb|lbs|pound|pounds|oz|ounce|ounces)/gi));
    let best = null;
    matches.forEach((match) => {
      const amount = Number(String(match[1] || '').replace(',', '.'));
      if (!Number.isFinite(amount) || amount <= 0) return;
      const unit = String(match[2] || '').toLowerCase();
      let grams = null;
      if (unit === '公斤' || unit === '千克' || unit === 'kg' || unit === 'kgs' || unit === 'kilogram' || unit === 'kilograms') {
        grams = amount * 1000;
      } else if (unit === '克' || unit === 'g' || unit === 'gram' || unit === 'grams') {
        grams = amount;
      } else if (unit === 'lb' || unit === 'lbs' || unit === 'pound' || unit === 'pounds') {
        grams = amount * 453.59237;
      } else if (unit === 'oz' || unit === 'ounce' || unit === 'ounces') {
        grams = amount * 28.349523125;
      }
      const rounded = Number.isFinite(grams) ? Math.round(grams) : null;
      if (rounded && rounded > 0) {
        best = rounded;
      }
    });
    return best;
  }

  function parseAmazonWeightGFromRawParams(rawParams) {
    if (!rawParams || typeof rawParams !== 'object') return null;
    const entries = Object.entries(rawParams);
    const preferredKeyPatterns = [
      /^(商品重量|item weight|package weight|shipping weight|产品重量)$/i,
      /(商品尺寸|product dimensions|package dimensions|item dimensions|尺寸)/i,
      /(weight|重量)/i,
    ];
    for (const pattern of preferredKeyPatterns) {
      for (const [key, value] of entries) {
        if (!pattern.test(normalizeTextContent(key))) continue;
        const parsed = parseAmazonWeightTextToGrams(value);
        if (parsed) return parsed;
      }
    }
    return null;
  }

  function collectAmazonDocuments() {
    const candidates = [];
    const pushDocument = (title, url) => {
      const normalizedTitle = normalizeTextContent(title);
      const normalizedUrl = resolveUrlWithBase(url);
      if (!normalizedUrl || !/^https?:\/\//i.test(normalizedUrl)) return;
      if (!/\.pdf(?:$|[?#])|\/gp\/help|\/product-document|manual|guide|document|说明书|指南/i.test(normalizedUrl + ' ' + normalizedTitle)) return;
      candidates.push({
        title: normalizedTitle || 'Product document',
        url: normalizedUrl,
      });
    };

    document.querySelectorAll(
      '#productDocuments_feature_div a, #productDocuments a, #productGuides_feature_div a, #importantInformation a, #voyager-ns-desktop-side-sheet-content a, a[href*=".pdf"], a[href*="manual"], a[href*="document"]'
    ).forEach((node) => {
      const text = normalizeTextContent(
        node.getAttribute('aria-label') ||
        node.getAttribute('title') ||
        node.textContent ||
        ''
      );
      pushDocument(text, node.getAttribute('href'));
    });

    const seen = new Set();
    return candidates.filter((item) => {
      const key = item.url.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 20);
  }

  function collectAmazonAplusPayload() {
    const roots = Array.from(document.querySelectorAll('#aplus, #aplusBrandStory_feature_div, #aplus_feature_div, #productDescription, #dpx-aplus-product-description_feature_div'));
    const sections = roots.map((root, index) => ({
      index,
      id: root.id || '',
      text: normalizeTextContent(root.innerText || root.textContent || '').slice(0, 5000),
    })).filter((item) => item.text);
    return {
      section_count: sections.length,
      sections,
    };
  }

  function collectAmazonVideos() {
    const candidates = [];
    const pushVideo = (videoUrl, coverUrl, title, source) => {
      if (!videoUrl) return;
      candidates.push({
        video_url: videoUrl,
        cover_url: coverUrl || null,
        title: title || null,
        mime_type: /\.m3u8(?:$|[?#])/i.test(String(videoUrl)) ? 'application/vnd.apple.mpegurl' : 'video/mp4',
        source,
      });
    };

    document.querySelectorAll('video').forEach((node) => {
      pushVideo(node.currentSrc || node.src || node.querySelector('source')?.src, node.poster, node.getAttribute('title'), 'amazon_dom_video');
    });
    const scripts = Array.from(document.querySelectorAll('script'))
      .map((script) => script.textContent || '')
      .filter((text) => /(?:\.mp4|\.m3u8|videoUrl|videos)/i.test(text))
      .join('\n')
      .slice(0, 500000);
    const urlMatches = scripts.match(/https?:\\?\/\\?\/[^"'\\\s]+?\.(?:mp4|m3u8)(?:\?[^"'\\\s]*)?/gi) || [];
    urlMatches.forEach((rawUrl) => {
      pushVideo(rawUrl.replace(/\\\//g, '/'), '', '', 'amazon_script_video');
    });

    return dedupeCollectedVideos(candidates, 5);
  }

  function normalizeAmazonDimensionLabel(value) {
    const text = normalizeTextContent(value).replace(/^variation[_\s-]*/i, '');
    const lower = text.toLowerCase();
    if (lower === 'color_name' || lower === 'color') return '颜色';
    if (lower === 'size_name' || lower === 'size') return '尺寸';
    if (lower === 'style_name' || lower === 'style') return '款式';
    if (lower === 'pattern_name' || lower === 'pattern') return '图案';
    if (lower === 'item_package_quantity') return '包装数量';
    return text.replace(/_/g, ' ') || '规格';
  }

  const AMAZON_MAX_SKU_COUNT = null;

  function extractAmazonJsonValueAfterKey(text, key) {
    const source = String(text || '');
    const keyPatterns = [`"${key}"`, `'${key}'`];
    let keyIndex = -1;
    let colonIndex = -1;
    for (const pattern of keyPatterns) {
      let searchFrom = 0;
      while (searchFrom < source.length) {
        const foundIndex = source.indexOf(pattern, searchFrom);
        if (foundIndex < 0) break;
        let cursor = foundIndex + pattern.length;
        while (cursor < source.length && /\s/.test(source[cursor])) cursor += 1;
        if (source[cursor] === ':') {
          keyIndex = foundIndex;
          colonIndex = cursor;
          break;
        }
        searchFrom = foundIndex + pattern.length;
      }
      if (keyIndex >= 0) break;
    }
    if (keyIndex < 0) return null;
    let index = colonIndex + 1;
    while (index < source.length && /\s/.test(source[index])) index += 1;
    const startChar = source[index];
    if (startChar === '"' || startChar === "'") {
      let end = index + 1;
      while (end < source.length) {
        if (source[end] === '\\') {
          end += 2;
          continue;
        }
        if (source[end] === startChar) break;
        end += 1;
      }
      const raw = source.slice(index, end + 1);
      return safeJsonParse(startChar === '"' ? raw : `"${raw.slice(1, -1).replace(/"/g, '\\"')}"`);
    }
    if (startChar !== '{' && startChar !== '[') return null;

    const stack = [startChar];
    const closeChar = startChar === '{' ? '}' : ']';
    let inString = false;
    let stringQuote = '';
    let escaped = false;
    for (let cursor = index + 1; cursor < source.length; cursor += 1) {
      const char = source[cursor];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === stringQuote) {
          inString = false;
          stringQuote = '';
        }
        continue;
      }
      if (char === '"' || char === "'") {
        inString = true;
        stringQuote = char;
        continue;
      }
      if (char === '{' || char === '[') {
        stack.push(char);
        continue;
      }
      if (char === '}' || char === ']') {
        const expected = stack[stack.length - 1] === '{' ? '}' : ']';
        if (char !== expected) return null;
        stack.pop();
        if (stack.length === 0) {
          const raw = source.slice(index, cursor + 1);
          return safeJsonParse(raw);
        }
      }
    }

    return closeChar ? null : null;
  }

  function collectAmazonTwisterState() {
    const twister = {
      source: '',
      currentAsin: '',
      parentAsin: '',
      dimensions: [],
      variationValues: null,
      dimensionToAsinMap: null,
      dimensionValuesDisplayData: null,
      sortedDimValuesForAllDims: null,
      visualDimensions: [],
    };

    const mergeTwisterObject = (data, source) => {
      if (!data || typeof data !== 'object') return;
      const root = data.twister || data;
      twister.source = twister.source || source;
      twister.currentAsin = firstNonEmpty(twister.currentAsin, root.currentAsin, root.current_asin, root.asin, data.currentAsin, data.current_asin) || '';
      twister.parentAsin = firstNonEmpty(twister.parentAsin, root.parentAsin, root.parent_asin, data.parentAsin, data.parent_asin) || '';
      if (!twister.dimensionToAsinMap && root.dimensionToAsinMap) twister.dimensionToAsinMap = root.dimensionToAsinMap;
      if (!twister.dimensionValuesDisplayData && root.dimensionValuesDisplayData) twister.dimensionValuesDisplayData = root.dimensionValuesDisplayData;
      if (!twister.variationValues && root.variationValues) twister.variationValues = root.variationValues;
      if (!twister.sortedDimValuesForAllDims && root.sortedDimValuesForAllDims) twister.sortedDimValuesForAllDims = root.sortedDimValuesForAllDims;
      if (Array.isArray(root.dimensions) && root.dimensions.length > 0 && root.dimensions.length >= twister.dimensions.length) {
        twister.dimensions = root.dimensions;
      }
      if (Array.isArray(root.visualDimensions) && root.visualDimensions.length > 0 && twister.visualDimensions.length === 0) {
        twister.visualDimensions = root.visualDimensions;
      }
    };

    document.querySelectorAll('script[type="a-state"][data-a-state]').forEach((script) => {
      const state = parseJsonLikeValue(script.getAttribute('data-a-state'));
      const key = normalizeTextContent(state?.key || '');
      if (!/twister|variation/i.test(key)) return;
      const data = parseJsonLikeValue(script.textContent || '');
      if (!data) return;
      mergeTwisterObject(data, key || 'amazon_a_state');
    });

    Array.from(document.querySelectorAll('script')).forEach((script) => {
      const text = script.textContent || '';
      if (!/dimensionToAsinMap|dimensionValuesDisplayData|variationValues|visualDimensions|parentAsin|currentAsin/i.test(text)) return;
      const data = {
        currentAsin: extractAmazonJsonValueAfterKey(text, 'currentAsin') || extractAmazonJsonValueAfterKey(text, 'current_asin'),
        parentAsin: extractAmazonJsonValueAfterKey(text, 'parentAsin') || extractAmazonJsonValueAfterKey(text, 'parent_asin'),
        dimensions: extractAmazonJsonValueAfterKey(text, 'dimensions'),
        visualDimensions: extractAmazonJsonValueAfterKey(text, 'visualDimensions'),
        variationValues: extractAmazonJsonValueAfterKey(text, 'variationValues'),
        dimensionToAsinMap: extractAmazonJsonValueAfterKey(text, 'dimensionToAsinMap'),
        dimensionValuesDisplayData: extractAmazonJsonValueAfterKey(text, 'dimensionValuesDisplayData'),
      };
      mergeTwisterObject(data, 'amazon_twister_script');
    });

    twister.currentAsin = String(twister.currentAsin || parseAmazonAsinFromUrl(window.location.href) || '').toUpperCase();
    twister.parentAsin = String(twister.parentAsin || document.querySelector('[name="parentASIN"]')?.getAttribute('value') || '').toUpperCase();
    twister.dimensions = (Array.isArray(twister.dimensions) ? twister.dimensions : [])
      .map((item) => normalizeTextContent(item))
      .filter(Boolean);
    twister.visualDimensions = (Array.isArray(twister.visualDimensions) ? twister.visualDimensions : [])
      .map((item) => normalizeTextContent(item))
      .filter(Boolean);

    return twister;
  }

  function inferAmazonDisplayDimensions(displayData, variationValues, preferredDimensions = []) {
    const firstDisplay = Object.values(displayData || {}).find((item) => Array.isArray(item));
    const displayWidth = Array.isArray(firstDisplay) ? firstDisplay.length : 0;
    if (Array.isArray(preferredDimensions) && preferredDimensions.length > 0 && (!displayWidth || preferredDimensions.length === displayWidth)) {
      return preferredDimensions;
    }
    const variationKeys = variationValues && typeof variationValues === 'object'
      ? Object.keys(variationValues)
      : [];
    if (displayWidth > 0 && variationKeys.length === displayWidth) {
      return variationKeys;
    }
    if (!Array.isArray(firstDisplay) || firstDisplay.length === 0 || variationKeys.length === 0) {
      return variationKeys;
    }

    const usedKeys = new Set();
    return firstDisplay.map((_, index) => {
      let bestKey = variationKeys[index] || '';
      let bestScore = -1;
      variationKeys.forEach((key) => {
        if (usedKeys.has(key)) return;
        const allowed = new Set((variationValues[key] || []).map((item) => normalizeSkuImageMapKey(item)));
        let score = 0;
        Object.values(displayData).forEach((values) => {
          const normalized = normalizeSkuImageMapKey(Array.isArray(values) ? values[index] : '');
          if (normalized && allowed.has(normalized)) score += 1;
        });
        if (score > bestScore) {
          bestScore = score;
          bestKey = key;
        }
      });
      usedKeys.add(bestKey);
      return bestKey;
    }).filter(Boolean);
  }

  function collectAmazonVariantValueImages(sortedDimValuesForAllDims) {
    const images = new Map();
    const addImage = (dimension, value, url) => {
      const cleanValue = normalizeTextContent(value);
      const cleanUrl = normalizeAmazonImageUrl(url, { upscaleThumbnail: true });
      if (!cleanValue || !cleanUrl) return;
      images.set(`${dimension || ''}:${normalizeSkuImageMapKey(cleanValue)}`, cleanUrl);
      images.set(`:${normalizeSkuImageMapKey(cleanValue)}`, cleanUrl);
    };

    if (sortedDimValuesForAllDims && typeof sortedDimValuesForAllDims === 'object') {
      Object.entries(sortedDimValuesForAllDims).forEach(([dimension, values]) => {
        (Array.isArray(values) ? values : []).forEach((item) => {
          addImage(dimension, item?.dimensionValueDisplayText, item?.imageAttribute?.url);
        });
      });
    }

    document.querySelectorAll('#twister-plus-inline-twister [data-asin], #twister [data-asin], [id^="variation_"] [data-asin]').forEach((node) => {
      const img = node.querySelector?.('img');
      const value = img?.getAttribute('alt') || node.getAttribute('title') || node.textContent || '';
      const dimensionMatch = (node.querySelector?.('[id]')?.id || '').match(/^([a-z0-9_]+)_\d+/i);
      addImage(dimensionMatch?.[1] || '', value, img?.getAttribute('src') || img?.src || '');
    });

    return images;
  }

  function buildAmazonSkuPropsFromDisplayData(dimensions, displayData, valueImages) {
    return dimensions.map((dimension, index) => {
      const seenValues = new Set();
      const values = [];
      Object.values(displayData || {}).forEach((item) => {
        const value = normalizeTextContent(Array.isArray(item) ? item[index] : '');
        const key = normalizeSkuImageMapKey(value);
        if (!key || seenValues.has(key)) return;
        seenValues.add(key);
        const image = valueImages.get(`${dimension}:${key}`) || valueImages.get(`:${key}`) || '';
        values.push({ name: value, image: image || undefined });
      });
      return {
        label: normalizeAmazonDimensionLabel(dimension),
        values,
      };
    }).filter((prop) => prop.values.length > 0);
  }

  const AMAZON_VARIANT_GALLERY_FETCH_LIMIT = null;
  const AMAZON_VARIANT_GALLERY_FETCH_CONCURRENCY = 3;
  const AMAZON_VARIANT_GALLERY_FETCH_TIMEOUT_MS = 15000;
  const AMAZON_VARIANT_GALLERY_FETCH_ATTEMPTS = 2;

  async function collectAmazonVariantMainGalleryImages(asin, currentAsin, currentMainImages, debugCollector = null) {
    const sourceSkuId = String(asin || '').trim().toUpperCase();
    const currentSkuId = String(currentAsin || '').trim().toUpperCase();
    if (!sourceSkuId) {
      return { sourceSkuId, urls: [], detailUrl: '', fetchOk: false, error: 'missing_asin' };
    }
    if (sourceSkuId === currentSkuId) {
      return {
        sourceSkuId,
        urls: Array.isArray(currentMainImages) ? [...currentMainImages] : [],
        detailUrl: buildAmazonCanonicalUrlForAsin(sourceSkuId) || window.location.href,
        fetchOk: true,
        error: '',
      };
    }

    const detailUrl = buildAmazonCanonicalUrlForAsin(sourceSkuId);
    if (!detailUrl) {
      return { sourceSkuId, urls: [], detailUrl: '', fetchOk: false, error: 'missing_detail_url' };
    }

    let lastResult = {
      sourceSkuId,
      urls: [],
      detailUrl,
      fetchOk: false,
      error: 'fetch_not_started',
      attempts: 0,
    };

    for (let attempt = 1; attempt <= AMAZON_VARIANT_GALLERY_FETCH_ATTEMPTS; attempt += 1) {
      try {
        const response = await fetchWithTimeout(detailUrl, {
          credentials: 'include',
          redirect: 'follow',
        }, AMAZON_VARIANT_GALLERY_FETCH_TIMEOUT_MS);
        const html = await response.text();
        const finalUrl = resolveUrlWithBase(response.url || detailUrl, detailUrl);
        const finalAsin = parseAmazonAsinFromUrl(finalUrl);
        if (finalAsin && finalAsin !== sourceSkuId) {
          return {
            sourceSkuId,
            urls: [],
            detailUrl: finalUrl || detailUrl,
            fetchOk: response.ok,
            error: `asin_mismatch_${finalAsin}`,
            attempts: attempt,
          };
        }
        const parsedDocument = createDetachedHtmlDocument(html, finalUrl || detailUrl);
        const urls = collectAmazonImageUrls(debugCollector, {
          root: parsedDocument,
          baseUrl: finalUrl || detailUrl,
          debugType: 'amazon_variant_image_candidates',
        });
        lastResult = {
          sourceSkuId,
          urls,
          detailUrl: finalUrl || detailUrl,
          fetchOk: response.ok,
          error: urls.length > 0 ? (response.ok ? '' : `HTTP_${response.status}`) : (response.ok ? 'empty_gallery' : `HTTP_${response.status}`),
          attempts: attempt,
        };
        if (urls.length > 0) {
          return lastResult;
        }
      } catch (error) {
        lastResult = {
          sourceSkuId,
          urls: [],
          detailUrl,
          fetchOk: false,
          error: error instanceof Error ? error.message : 'fetch_failed',
          attempts: attempt,
        };
      }

      if (attempt < AMAZON_VARIANT_GALLERY_FETCH_ATTEMPTS) {
        await sleep(400 * attempt);
      }
    }

    return lastResult;
  }

  async function applyAmazonVariantMainGalleries(skus, twister, mainImages, debugCollector = null) {
    const normalizeAmazonStringArray = (value) => {
      if (!Array.isArray(value)) return [];
      return value
        .filter((item) => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean);
    };
    const currentAsin = String(twister?.currentAsin || '').trim().toUpperCase();
    const fetchCandidates = skus.filter((sku) => {
      const sourceSkuId = String(sku?.source_sku_id || '').trim().toUpperCase();
      return sourceSkuId && sourceSkuId !== currentAsin && !Array.isArray(sku.main_gallery_images);
    });
    const hasFetchLimit = Number.isFinite(AMAZON_VARIANT_GALLERY_FETCH_LIMIT) && AMAZON_VARIANT_GALLERY_FETCH_LIMIT > 0;
    const fetchTargets = hasFetchLimit
      ? fetchCandidates.slice(0, AMAZON_VARIANT_GALLERY_FETCH_LIMIT)
      : fetchCandidates;
    const galleryResults = await mapWithConcurrency(fetchTargets, AMAZON_VARIANT_GALLERY_FETCH_CONCURRENCY, async (sku) =>
      collectAmazonVariantMainGalleryImages(sku.source_sku_id, currentAsin, mainImages, debugCollector),
    );
    const galleryBySku = new Map(
      galleryResults
        .filter((item) => item?.sourceSkuId)
        .map((item) => [item.sourceSkuId, item]),
    );
    const enriched = skus.map((sku) => {
      const sourceSkuId = String(sku?.source_sku_id || '').trim().toUpperCase();
      const galleryResult = galleryBySku.get(sourceSkuId);
      const fetchedGallery = Array.isArray(galleryResult?.urls) ? galleryResult.urls : [];
      const fallbackGallery = Array.isArray(sku.main_gallery_images)
        ? normalizeAmazonStringArray(sku.main_gallery_images)
        : (fetchedGallery.length > 0 ? normalizeAmazonStringArray(fetchedGallery) : normalizeAmazonStringArray(sku.sku_image));
      const nextSkuImages = fallbackGallery.length > 0 ? fallbackGallery : normalizeAmazonStringArray(sku.sku_image);
      return {
        ...sku,
        sku_image: nextSkuImages.length > 0 ? nextSkuImages : null,
        main_gallery_images: fallbackGallery,
      };
    });

    if (Array.isArray(debugCollector)) {
      const failed = galleryResults.filter((item) => !Array.isArray(item?.urls) || item.urls.length === 0);
      debugCollector.push({
        type: 'amazon_variant_gallery_summary',
        details: {
          total_skus: skus.length,
          fetched_variants: fetchTargets.length,
          fetch_limit: hasFetchLimit ? AMAZON_VARIANT_GALLERY_FETCH_LIMIT : 'all',
          skipped_by_limit: hasFetchLimit ? Math.max(0, fetchCandidates.length - fetchTargets.length) : 0,
          completed_variants: galleryResults.length - failed.length,
          failed_variants: failed.length,
          error_samples: failed.slice(0, 8).map((item) => ({
            source_sku_id: item?.sourceSkuId || '',
            error: item?.error || 'empty_gallery',
            attempts: item?.attempts || 0,
          })),
        },
      });
    }

    return enriched;
  }

  async function buildAmazonStructuredSkuData(twister, defaultPrice, convertedPrice, mainImages, exchangeRateSnapshot, productWeightG = null, debugCollector = null) {
    const displayData = twister.dimensionValuesDisplayData && typeof twister.dimensionValuesDisplayData === 'object'
      ? twister.dimensionValuesDisplayData
      : null;
    const variationValues = twister.variationValues && typeof twister.variationValues === 'object'
      ? twister.variationValues
      : null;
    const dimensionToAsinMap = twister.dimensionToAsinMap && typeof twister.dimensionToAsinMap === 'object'
      ? twister.dimensionToAsinMap
      : null;
    const valueImages = collectAmazonVariantValueImages(twister.sortedDimValuesForAllDims);
    const dimensions = inferAmazonDisplayDimensions(displayData, variationValues, twister.dimensions);
    const skus = [];
    let skuProps = [];

    if (displayData && Object.keys(displayData).length > 0 && dimensions.length > 0) {
      skuProps = buildAmazonSkuPropsFromDisplayData(dimensions, displayData, valueImages);
      Object.entries(displayData).forEach(([asin, rawValues]) => {
        const sourceSkuId = String(asin || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{10}$/.test(sourceSkuId) || !Array.isArray(rawValues)) return;
        const variantProps = {};
        const propParts = [];
        let skuImage = '';
        dimensions.forEach((dimension, index) => {
          const label = normalizeAmazonDimensionLabel(dimension);
          const value = normalizeTextContent(rawValues[index]);
          if (!value) return;
          variantProps[label] = value;
          propParts.push(`${label}:${value}`);
          const imageKey = normalizeSkuImageMapKey(value);
          if (!skuImage) {
            skuImage = valueImages.get(`${dimension}:${imageKey}`) || valueImages.get(`:${imageKey}`) || '';
          }
        });
        const skuConvertedPrice = convertedPrice;
        const isSelected = sourceSkuId === twister.currentAsin;
        skus.push({
          source_sku_id: sourceSkuId,
          prop_path: propParts.join(';') || null,
          variant_props: variantProps,
          price_display: skuConvertedPrice,
          price_after_coupon: null,
          stock: null,
          in_stock: null,
          sku_image: isSelected && mainImages[0] ? [mainImages[0]] : (skuImage ? [skuImage] : null),
          main_gallery_images: isSelected ? [...mainImages] : undefined,
          ...(productWeightG ? { weight_g: productWeightG } : {}),
          raw_payload: {
            price: defaultPrice
              ? buildAmazonPricePayload(defaultPrice, skuConvertedPrice, exchangeRateSnapshot)
              : null,
            twister_source: twister.source || 'amazon_structured_twister',
          },
        });
      });
    } else if (dimensionToAsinMap && variationValues && dimensions.length > 0) {
      skuProps = dimensions.map((dimension) => ({
        label: normalizeAmazonDimensionLabel(dimension),
        values: (variationValues[dimension] || []).map((value) => {
          const key = normalizeSkuImageMapKey(value);
          const image = valueImages.get(`${dimension}:${key}`) || valueImages.get(`:${key}`) || '';
          return { name: normalizeTextContent(value), image: image || undefined };
        }).filter((item) => item.name),
      })).filter((prop) => prop.values.length > 0);

      Object.entries(dimensionToAsinMap).forEach(([path, asin]) => {
        const sourceSkuId = String(asin || '').trim().toUpperCase();
        if (!/^[A-Z0-9]{10}$/.test(sourceSkuId)) return;
        const indexes = String(path || '').split('_').map((item) => Number(item));
        const rawValues = dimensions.map((dimension, index) => variationValues[dimension]?.[indexes[index]]);
        const variantProps = {};
        const propParts = [];
        let skuImage = '';
        dimensions.forEach((dimension, index) => {
          const label = normalizeAmazonDimensionLabel(dimension);
          const value = normalizeTextContent(rawValues[index]);
          if (!value) return;
          variantProps[label] = value;
          propParts.push(`${label}:${value}`);
          const imageKey = normalizeSkuImageMapKey(value);
          if (!skuImage) {
            skuImage = valueImages.get(`${dimension}:${imageKey}`) || valueImages.get(`:${imageKey}`) || '';
          }
        });
        const isSelected = sourceSkuId === twister.currentAsin;
        skus.push({
          source_sku_id: sourceSkuId,
          prop_path: propParts.join(';') || null,
          variant_props: variantProps,
          price_display: convertedPrice,
          price_after_coupon: null,
          stock: null,
          in_stock: null,
          sku_image: isSelected && mainImages[0] ? [mainImages[0]] : (skuImage ? [skuImage] : null),
          main_gallery_images: isSelected ? [...mainImages] : undefined,
          ...(productWeightG ? { weight_g: productWeightG } : {}),
          raw_payload: {
            price: defaultPrice
              ? buildAmazonPricePayload(defaultPrice, convertedPrice, exchangeRateSnapshot)
              : null,
            twister_source: twister.source || 'amazon_structured_twister',
          },
        });
      });
    }

    const seenSkus = new Set();
    const dedupedSkus = skus.filter((sku) => {
      if (!sku.source_sku_id || seenSkus.has(sku.source_sku_id)) return false;
      seenSkus.add(sku.source_sku_id);
      return true;
    });
    const hasSkuLimit = Number.isFinite(AMAZON_MAX_SKU_COUNT) && AMAZON_MAX_SKU_COUNT > 0;
    const truncatedSkus = hasSkuLimit ? dedupedSkus.slice(0, AMAZON_MAX_SKU_COUNT) : dedupedSkus;
    const enrichedSkus = await applyAmazonVariantMainGalleries(truncatedSkus, twister, mainImages, debugCollector);
    return {
      skuProps,
      skus: enrichedSkus,
      originalSkuCount: dedupedSkus.length,
      truncatedSkuCount: hasSkuLimit ? Math.max(0, dedupedSkus.length - truncatedSkus.length) : 0,
      maxSkuCount: hasSkuLimit ? AMAZON_MAX_SKU_COUNT : null,
    };
  }

  async function collectAmazonSkuData(defaultPrice, convertedPrice, mainImages, exchangeRateSnapshot, productWeightG = null, debugCollector = null) {
    const twister = collectAmazonTwisterState();
    const structured = await buildAmazonStructuredSkuData(twister, defaultPrice, convertedPrice, mainImages, exchangeRateSnapshot, productWeightG, debugCollector);
    if (structured.skus.length > 0) {
      return {
        ...structured,
        twister: {
          source: twister.source || 'amazon_structured_twister',
          parent_asin: twister.parentAsin || null,
          current_asin: twister.currentAsin || null,
          variation_count: structured.originalSkuCount || structured.skus.length,
          dimensions: (twister.dimensions || []).map(normalizeAmazonDimensionLabel),
          visual_dimensions: (twister.visualDimensions || []).map(normalizeAmazonDimensionLabel),
        },
      };
    }

    const skuProps = [];
    const skus = [];
    document.querySelectorAll('#twister .a-row, #variation_color_name, #variation_size_name, [id^="variation_"]').forEach((container) => {
      const label = normalizeTextContent(container.querySelector('.a-form-label, label')?.textContent || container.getAttribute('id') || '');
      const values = [];
      container.querySelectorAll('li, .a-button, option').forEach((node) => {
        const value = normalizeTextContent(node.getAttribute('title') || node.textContent || '');
        if (!value || /select|choose/i.test(value)) return;
        const image = normalizePlatformImageUrl(node.querySelector?.('img')?.src || node.querySelector?.('img')?.getAttribute('src') || '');
        const asin = node.getAttribute?.('data-defaultasin') || node.getAttribute?.('data-asin') || node.querySelector?.('[data-asin]')?.getAttribute('data-asin') || '';
        values.push({ name: value, image, asin });
      });
      const dedupedValues = [];
      const seenValues = new Set();
      values.forEach((item) => {
        const key = normalizeSkuImageMapKey(item.name);
        if (!key || seenValues.has(key)) return;
        seenValues.add(key);
        dedupedValues.push(item);
      });
      if (label && dedupedValues.length > 0) {
        skuProps.push({
          label: label.replace(/^variation[_\s-]*/i, '') || '规格',
          values: dedupedValues.map((item) => ({ name: item.name, image: item.image || undefined })),
        });
        dedupedValues.forEach((item) => {
          const sourceSkuId = item.asin || parseAmazonAsinFromUrl(window.location.href) || item.name;
          const isSelected = String(sourceSkuId || '').trim().toUpperCase() === twister.currentAsin;
          const skuPriceText = normalizeTextContent(document.querySelector(`[data-defaultasin="${item.asin}"] .a-price, [data-asin="${item.asin}"] .a-price`)?.textContent || '');
          const skuSourcePrice = parseAmazonPriceText(skuPriceText, defaultPrice?.source_price_currency) || defaultPrice;
          const skuConvertedPrice = convertAmazonPriceToCny(skuSourcePrice, exchangeRateSnapshot) ?? convertedPrice;
          skus.push({
            source_sku_id: sourceSkuId,
            prop_path: `${label}:${item.name}`,
            variant_props: { [label]: item.name },
            price_display: skuConvertedPrice,
            price_after_coupon: null,
            stock: null,
            in_stock: null,
            sku_image: isSelected && mainImages[0] ? [mainImages[0]] : (item.image ? [item.image] : null),
            ...(productWeightG ? { weight_g: productWeightG } : {}),
            raw_payload: {
              price: skuSourcePrice
                ? buildAmazonPricePayload(skuSourcePrice, skuConvertedPrice, exchangeRateSnapshot)
                : null,
            },
          });
        });
      }
    });

    const enrichedSkus = await applyAmazonVariantMainGalleries(skus, twister, mainImages, debugCollector);

    return {
      skuProps,
      skus: enrichedSkus,
      originalSkuCount: skus.length,
      truncatedSkuCount: 0,
      maxSkuCount: AMAZON_MAX_SKU_COUNT,
      twister: {
        source: skus.length > 0 ? 'amazon_dom_fallback' : (twister.source || 'none'),
        parent_asin: twister.parentAsin || null,
        current_asin: twister.currentAsin || null,
        variation_count: skus.length,
        dimensions: skuProps.map((prop) => prop.label),
        visual_dimensions: (twister.visualDimensions || []).map(normalizeAmazonDimensionLabel),
      },
    };
  }

  function buildAmazonPricePayload(sourcePrice, convertedPrice, exchangeRateSnapshot) {
    if (!sourcePrice) return null;
    return {
      source_price_display: sourcePrice.source_price_display,
      source_price_amount: sourcePrice.source_price_amount,
      source_price_currency: sourcePrice.source_price_currency,
      converted_currency: 'CNY',
      converted_price_amount: convertedPrice,
      exchange_rate: exchangeRateSnapshot?.rateValue ?? null,
      exchange_rate_effective_date: exchangeRateSnapshot?.effectiveDate ?? null,
      exchange_rate_fetched_at: exchangeRateSnapshot?.fetchedAt ?? null,
      exchange_rate_source: exchangeRateSnapshot?.source ?? null,
    };
  }

  function getMetaContent(...selectors) {
    for (const selector of selectors) {
      const content = document.querySelector(selector)?.getAttribute('content');
      const normalized = normalizeTextContent(content);
      if (normalized) return normalized;
    }
    return '';
  }

  function collectWildberriesSchemaProduct() {
    const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
    for (const script of scripts) {
      const parsed = parseJsonLikeValue(script.textContent || '');
      if (!parsed) continue;
      const stack = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (stack.length > 0) {
        const item = stack.shift();
        if (!item || typeof item !== 'object') continue;
        if (item['@type'] === 'Product' || (Array.isArray(item['@type']) && item['@type'].includes('Product'))) {
          return item;
        }
        if (Array.isArray(item['@graph'])) {
          stack.push(...item['@graph']);
        }
      }
    }
    return null;
  }

  function normalizeWildberriesImageUrl(value, baseUrl = window.location.href) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw || /^data:/i.test(raw)) return '';
    try {
      const resolved = new URL(raw.startsWith('//') ? `https:${raw}` : raw, baseUrl).toString();
      return normalizeWildberriesImageSizeUrl(normalizePlatformImageUrl(resolved));
    } catch (_) {
      return normalizeWildberriesImageSizeUrl(normalizePlatformImageUrl(raw));
    }
  }

  function normalizeWildberriesImageSizeUrl(url) {
    const normalized = normalizePlatformImageUrl(url);
    if (!normalized) return '';
    return normalized.replace(/\/images\/(?:tm|c\d+x\d+|big)\//i, '/images/big/');
  }

  function collectWildberriesImageUrls(productId = '', limit = 40) {
    const candidates = [];
    const push = (value, source = '') => {
      const url = normalizeWildberriesImageUrl(value);
      if (!url) return;
      if (/^(?:chrome-extension|moz-extension):/i.test(url) || /\.svg(?:$|[?#])/i.test(url)) return;
      if (
        !/wildberries|wbbasket|wbstatic|wbcontent|basket-\d+\.(?:wbcontent|wbbasket)/i.test(url) &&
        !/\.(?:jpe?g|png|webp)(?:$|[?#])/i.test(url)
      ) {
        return;
      }
      candidates.push({ url, source });
    };

    push(getMetaContent('meta[property="og:image"]', 'meta[name="twitter:image"]'), 'meta');
    document.querySelectorAll('picture source[srcset], img[src], img[data-src], img[data-original], img[data-lazy]').forEach((node) => {
      const srcset = node.getAttribute?.('srcset');
      if (srcset) {
        srcset.split(',').forEach((part) => {
          push(part.trim().split(/\s+/)[0], 'srcset');
        });
      }
      push(node.getAttribute?.('data-src'), 'data-src');
      push(node.getAttribute?.('data-original'), 'data-original');
      push(node.getAttribute?.('data-lazy'), 'data-lazy');
      push(node.getAttribute?.('src'), 'src');
      push(node.currentSrc, 'currentSrc');
    });

    const urls = dedupeUrls(candidates.map((item) => item.url));
    if (productId) {
      const productImageUrls = urls.filter((url) =>
        url.includes(`/${productId}/images/`) &&
        /\.(?:jpe?g|png|webp)(?:$|[?#])/i.test(url)
      );
      if (productImageUrls.length > 0) {
        return productImageUrls.slice(0, limit);
      }
    }

    return urls
      .filter((url) => !/\/(?:site|assets?|footer|mobile-app|apps)\//i.test(url))
      .slice(0, limit);
  }

  function normalizeWildberriesDisplayMoney(value) {
    const parsed = parseNumber(value);
    if (parsed === null || !Number.isFinite(parsed)) return null;
    return parsed;
  }

  function normalizeWildberriesApiMoney(value) {
    const parsed = parseNumber(value);
    if (parsed === null || !Number.isFinite(parsed)) return null;
    return Math.round(parsed) / 100;
  }

  function extractWildberriesDomPriceSnapshot() {
    const root =
      document.querySelector('[class*="productPrice"], [class*="priceBlock"]') ||
      document.querySelector('[class*="productPageAside"], [class*="productSummary"]');
    const pickText = (selector) => normalizeTextContent(root?.querySelector?.(selector)?.textContent || '');
    const walletText = pickText('[class*="WalletPrice"], [class*="priceBlockWalletPrice"], .mo-typography_color_danger');
    const finalText = pickText('[class*="FinalPrice"], ins, [class*="priceBlockFinalPrice"]');
    const allText = normalizeTextContent(root?.textContent || '');
    const priceMatches = Array.from(allText.matchAll(/(\d[\d\s.,]*)\s*₽/g)).map((match) => match[1]);
    return {
      wallet_price_rub: normalizeWildberriesDisplayMoney(walletText),
      final_price_rub: normalizeWildberriesDisplayMoney(finalText) ?? normalizeWildberriesDisplayMoney(priceMatches[1]) ?? normalizeWildberriesDisplayMoney(priceMatches[0]),
      basic_price_rub: normalizeWildberriesDisplayMoney(priceMatches[2]) ?? null,
      raw_text: allText.slice(0, 240),
    };
  }

  function collectWildberriesParams() {
    const params = {};
    const addParam = (label, value) => {
      const key = normalizeTextContent(label).replace(/[:：]$/, '');
      const normalizedValue = normalizeTextContent(value);
      if (!key || !normalizedValue || key.length > 80 || normalizedValue.length > 500) return;
      params[key] = normalizedValue;
    };
    const getRowTextWithoutLabel = (row, label) => {
      const rowText = normalizeTextContent(row?.textContent || '');
      const labelText = normalizeTextContent(label);
      if (!rowText || !labelText) return '';
      if (rowText.startsWith(labelText)) {
        return rowText.slice(labelText.length).replace(/^[:：\s-]+/, '').trim();
      }
      return '';
    };

    document.querySelectorAll(
      [
        '.product-params__row',
        '.product-characteristics__item',
        '.details-params__item',
        '.product-params li',
        '.characteristics li',
        '[class*="options"] tr',
        '[class*="table"] tr',
        'table tr',
      ].join(', ')
    ).forEach((row) => {
      const labelNode = row.querySelector?.(
        [
          '.product-params__cell:first-child',
          '.product-characteristics__name',
          '.details-params__name',
          '[class*="cellKey"]',
          '[class*="charName"]',
          '[class*="paramName"]',
          'th',
        ].join(', ')
      );
      const valueNode = row.querySelector?.(
        [
          '.product-params__cell:last-child',
          '.product-characteristics__value',
          '.details-params__value',
          '[class*="cellValue"]',
          '[class*="charValue"]',
          '[class*="paramValue"]',
          'td',
        ].join(', ')
      );
      const label =
        labelNode?.textContent ||
        row.children?.[0]?.textContent ||
        '';
      const value =
        valueNode?.textContent ||
        row.children?.[1]?.textContent ||
        getRowTextWithoutLabel(row, label);
      addParam(label, value);
    });

    const articleMatch = normalizeTextContent(document.body?.innerText || '').match(/Артикул\s*([0-9]+)/i);
    if (articleMatch?.[1]) {
      addParam('Артикул', articleMatch[1]);
    }

    const brand = getMetaContent('meta[property="product:brand"]') ||
      normalizeTextContent(document.querySelector('[class*="brand"], .product-page__header a')?.textContent || '');
    if (brand) {
      addParam('Бренд', brand);
    }

    return params;
  }

  function collectWildberriesVisibleSizes() {
    const sizes = [];
    const seen = new Set();
    document.querySelectorAll(
      '.sizes-list__button, .sizes-list__item, .size-list__item, [class*="sizes-list"] button, [class*="sizes"] button'
    ).forEach((node, index) => {
      const text = normalizeTextContent(
        node.getAttribute?.('aria-label') ||
        node.getAttribute?.('title') ||
        node.textContent ||
        ''
      );
      if (!text || /размерная сетка|таблица размеров|size chart/i.test(text)) return;
      const compact = text.replace(/^(выберите|размер)\s*/i, '').trim();
      if (!compact || compact.length > 80) return;
      const key = compact.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const disabled = node.hasAttribute?.('disabled') ||
        node.getAttribute?.('aria-disabled') === 'true' ||
        /disabled|unavailable|sold-out|is-disabled/i.test(String(node.className || ''));
      sizes.push({
        source_sku_id: `${parseWildberriesProductIdFromUrl(window.location.href) || 'wildberries'}-${index + 1}`,
        prop_path: `Размер:${compact}`,
        variant_props: { Размер: compact },
        price_display: null,
        price_after_coupon: null,
        stock: disabled ? 0 : null,
        in_stock: disabled ? false : null,
        sku_image: null,
      });
    });
    return sizes;
  }

  function collectWildberriesRuntimeProducts(productId) {
    const roots = [
      window.__INITIAL_STATE__,
      window.__PRELOADED_STATE__,
      window.__NUXT__,
      window.__NEXT_DATA__,
      window.__WB_STATE__,
      window.WB?.state,
      window.wb?.state,
    ].filter((item) => item && typeof item === 'object');
    const matches = [];
    const visited = new WeakSet();
    const stack = roots.map((value, index) => ({ value, path: `root[${index}]`, depth: 0 }));
    const targetId = String(productId || '').trim();

    while (stack.length > 0 && matches.length < 20) {
      const entry = stack.pop();
      const value = entry?.value;
      if (!value || typeof value !== 'object') continue;
      if (visited.has(value)) continue;
      visited.add(value);

      const candidateId = normalizeTextContent(
        firstNonEmpty(value.id, value.nmId, value.nm_id, value.productId, value.product_id, value.root),
      );
      const hasProductShape =
        normalizeTextContent(firstNonEmpty(value.name, value.title, value.goodsName, value.productName)) ||
        Array.isArray(value.sizes) ||
        Array.isArray(value.colors) ||
        Array.isArray(value.photos) ||
        Array.isArray(value.pics);
      if (hasProductShape && (!targetId || candidateId === targetId || String(value.id || '').includes(targetId))) {
        matches.push({ value, path: entry.path });
      }

      if (entry.depth >= 7) continue;
      if (Array.isArray(value)) {
        value.slice(0, 80).forEach((item, index) => {
          if (item && typeof item === 'object') stack.push({ value: item, path: `${entry.path}[${index}]`, depth: entry.depth + 1 });
        });
      } else {
        Object.entries(value).slice(0, 120).forEach(([key, item]) => {
          if (item && typeof item === 'object') stack.push({ value: item, path: `${entry.path}.${key}`, depth: entry.depth + 1 });
        });
      }
    }

    return matches;
  }

  function buildWildberriesSkuFromState(rawSku, index, productId, mainImages) {
    if (!rawSku || typeof rawSku !== 'object') return null;
    const sizeName = normalizeTextContent(firstNonEmpty(rawSku.name, rawSku.origName, rawSku.sizeName, rawSku.techSize, rawSku.optionName));
    const sourceSkuId = normalizeTextContent(firstNonEmpty(rawSku.chrtId, rawSku.chrt_id, rawSku.skuId, rawSku.id, rawSku.optionId)) ||
      `${productId || 'wildberries'}-${index + 1}`;
    const apiPriceRaw = firstNonEmpty(
      rawSku.price?.product,
      rawSku.price?.total,
      rawSku.salePriceU,
      rawSku.priceU,
    );
    const displayPriceRaw = typeof rawSku.price === 'object' ? null : rawSku.price;
    const normalizedPrice = normalizeWildberriesApiMoney(apiPriceRaw) ?? normalizeWildberriesDisplayMoney(displayPriceRaw);
    const stock = parseNumber(firstNonEmpty(
      rawSku.stock,
      rawSku.qty,
      rawSku.quantity,
      Array.isArray(rawSku.stocks) ? rawSku.stocks.reduce((sum, item) => sum + (parseNumber(item?.qty) || 0), 0) : null,
    ));
    const inStock = stock === null
      ? !(rawSku.disabled === true || rawSku.isSoldOut === true || rawSku.available === false)
      : stock > 0;

    return {
      source_sku_id: sourceSkuId,
      prop_path: sizeName ? `Размер:${sizeName}` : null,
      variant_props: { 'Артикул WB': productId, ...(sizeName ? { Размер: sizeName } : {}) },
      price_display: normalizedPrice,
      price_after_coupon: null,
      stock: stock ?? (inStock ? null : 0),
      in_stock: inStock,
      sku_image: mainImages[0] ? [mainImages[0]] : null,
      main_gallery_images: mainImages.length > 0 ? [...mainImages] : [],
    };
  }

  async function collectWildberriesProductData(productIdOverride = '') {
    const productId = productIdOverride || parseWildberriesProductIdFromUrl(window.location.href);
    const schemaProduct = collectWildberriesSchemaProduct();
    const stateMatches = collectWildberriesRuntimeProducts(productId);
    const stateProduct = stateMatches[0]?.value || null;
    const productRoot = productId
      ? document.querySelector(`[data-testid="${productId}"]`)
      : null;
    const productHeading =
      productRoot?.querySelector?.('[class*="productTitle"], h2') ||
      document.querySelector('[class*="productTitle"]');
    const relatedProductIds = [];
    const addRelatedProductId = (value) => {
      const id = normalizeTextContent(value);
      if (/^\d+$/.test(id) && !relatedProductIds.includes(id)) relatedProductIds.push(id);
    };
    addRelatedProductId(productId);
    productRoot?.querySelectorAll?.('a[data-nm-id]').forEach((node) => {
      if (relatedProductIds.length < 200) addRelatedProductId(node.getAttribute('data-nm-id'));
    });
    const relatedProductImages = {};
    const allowedIds = new Set(relatedProductIds.slice(0, 40));
    productRoot?.querySelectorAll?.('img, source').forEach((node) => {
      for (const value of [node.currentSrc, node.src, node.srcset, node.getAttribute('data-src'), node.getAttribute('data-srcset')]) {
        for (const match of String(value || '').matchAll(/https:\/\/basket-\d+\.(?:wbbasket\.ru|wbcontent\.net)\/vol\d+\/part\d+\/(\d+)\/images\/[^\s,]+/g)) {
          if (!allowedIds.has(match[1])) continue;
          const images = relatedProductImages[match[1]] ||= [];
          if (images.length < 4 && !images.includes(match[0])) images.push(match[0]);
        }
      }
    });
    const title = normalizeTextContent(
      firstNonEmpty(
        stateProduct?.name,
        stateProduct?.title,
        stateProduct?.goodsName,
        schemaProduct?.name,
        productHeading?.textContent,
        document.title,
      ),
    );
    const mainImages = collectWildberriesImageUrls(productId, 60);
    const rawParams = collectWildberriesParams();
    const schemaPrice = schemaProduct?.offers && typeof schemaProduct.offers === 'object'
      ? firstNonEmpty(schemaProduct.offers.price, schemaProduct.offers.lowPrice, schemaProduct.offers.highPrice)
      : null;
    const domPrice = extractWildberriesDomPriceSnapshot();
    const stateApiPrice = firstNonEmpty(
      stateProduct?.salePriceU,
      stateProduct?.priceU,
      stateProduct?.price?.product,
      stateProduct?.price?.total,
    );
    const stateDisplayPrice = typeof stateProduct?.price === 'object' ? null : stateProduct?.price;
    const priceDisplay =
      normalizeWildberriesApiMoney(stateApiPrice) ??
      normalizeWildberriesDisplayMoney(stateDisplayPrice) ??
      normalizeWildberriesDisplayMoney(schemaPrice) ??
      domPrice.final_price_rub ??
      domPrice.wallet_price_rub ??
      0;
    const rawSizes = Array.isArray(stateProduct?.sizes)
      ? stateProduct.sizes
      : (Array.isArray(stateProduct?.options) ? stateProduct.options : []);
    let skus = rawSizes
      .map((sku, index) => buildWildberriesSkuFromState(sku, index, productId, mainImages, priceDisplay))
      .filter(Boolean);
    if (skus.length === 0) {
      skus = collectWildberriesVisibleSizes().map((sku) => ({
        ...sku,
        price_display: null,
        sku_image: sku.sku_image || (mainImages[0] ? [mainImages[0]] : null),
        main_gallery_images: mainImages.length > 0 ? [...mainImages] : [],
      }));
    }
    if (skus.length === 0 && productId) {
      skus = [{
        source_sku_id: productId,
        prop_path: null,
        variant_props: {},
        price_display: null,
        price_after_coupon: null,
        stock: null,
        in_stock: null,
        sku_image: mainImages[0] ? [mainImages[0]] : null,
        main_gallery_images: mainImages.length > 0 ? [...mainImages] : [],
      }];
    }

    return {
      productId,
      title,
      mainImages,
      descriptionImages: mainImages.slice(1),
      rawParams,
      skus,
      priceDisplay,
      sourceSkuId: skus[0]?.source_sku_id || productId || null,
      statePath: stateMatches[0]?.path || '',
      stateMatchCount: stateMatches.length,
      schemaFound: Boolean(schemaProduct),
      apiFound: false,
      apiProduct: null,
      domPrice,
      infoCardFound: false,
      relatedProductIds,
      relatedProductImages,
      relatedSkuCount: 0,
    };
  }

  const offerIdFromUrl = parseOfferIdFromUrl(window.location.href);
  const canonical1688Url = build1688CanonicalUrl(offerIdFromUrl);
  const sourceVisitUrl = window.location.href;
  const requestedSourceUrl = requestedUrl || sourceVisitUrl;
  const sourcePlatform = detectSourcePlatform();
  const canonicalSourceUrl = sourcePlatform === 'ozon'
    ? (buildOzonCanonicalUrl(requestedSourceUrl) || requestedSourceUrl)
    : (sourcePlatform === 'taobao' || sourcePlatform === 'tmall')
      ? canonicalizeSourceUrl(sourcePlatform, sourceVisitUrl, canonical1688Url)
      : canonicalizeSourceUrl(sourcePlatform, sourceVisitUrl, canonical1688Url);
  const result = {
    source_url: canonicalSourceUrl,
    source_visit_url: sourceVisitUrl,
    source_platform: sourcePlatform,
    source_title: document.title,
    main_images: [], description_images: [], videos: [], raw_params: {}, sku_props: [], skus: [],
    sku_price_collection_method: "rpa_human_v9.3", 
    collect_debug: [],
    raw_payload: null,
    runtime_metadata: null,
    collect_guard: null
  };
  result.collect_debug.push({
    type: 'collection_platform_routing',
    details: {
      requested_platform: injectedRequestedPlatform || null,
      resolved_platform: sourcePlatform,
      requested_url: requestedUrl || null,
      final_url: injectedFinalUrl || sourceVisitUrl,
      platform_corrected: Boolean(
        injectedRequestedPlatform &&
        injectedRequestedPlatform !== 'unknown' &&
        injectedRequestedPlatform !== sourcePlatform
      ),
    },
  });

  const siteLoginMessage = resolveLocalSiteLoginMessage(sourcePlatform);
  const siteVerificationMessage = resolveLocalSiteVerificationMessage(sourcePlatform);
  const pageTitleText = String(document.title || '').trim();
  const pageBodyText = String(document.body?.innerText || '').slice(0, 4000);
  const isTaobaoFamily = sourcePlatform === 'taobao' || sourcePlatform === 'tmall';
  const taobaoLoginAnalysis = isTaobaoFamily
    ? analyzeTaobaoTmallSiteLogin(document, sourceVisitUrl, {
      title: pageTitleText,
      bodyText: pageBodyText,
    })
    : null;
  const site1688LoginAnalysis = sourcePlatform === '1688'
    ? analyze1688SiteLogin(document, sourceVisitUrl, {
      title: pageTitleText,
      bodyText: pageBodyText,
    })
    : null;
  const hasPasswordInput = siteAuthSignals.hasPasswordInput === true;
  const hasVisibleLoginButton = Array.from(
    document.querySelectorAll('button, a, [class*="login"], [data-role*="login"], [data-testid*="login"]')
  )
    .slice(0, 120)
    .some((node) => {
      const text = String(node.textContent || '').trim();
      if (!text || !/请登录|亲，请登录|登录|sign in|signin|立即登录|去登录/i.test(text)) {
        return false;
      }

      const rect = node.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
  const currentUrlLooksLikeLogin = /login\.taobao\.com|passport\.taobao\.com|login\.tmall\.com|login\.1688\.com|auth\.1688\.com|id\.ozon\.ru|renzheng\.pinduoduo\.com|wildberries\.ru\/(?:security|captcha|login|lk)|\/my\/login|\/verification|\/ap\/signin|\/errors\/validateCaptcha|\/captcha/i.test(
    window.location.href || ''
  );
  const titleLooksLikeLogin =
    /^(登录|欢迎登录|请登录|sign in|signin|login)$/i.test(pageTitleText) ||
    /登录 - 淘宝|淘宝登录|天猫登录|阿里巴巴登录|欢迎登录|sign in|signin/i.test(pageTitleText);

  if (taobaoLoginAnalysis?.siteAuthState === 'logged_out' || taobaoLoginAnalysis?.siteBlockKind === 'verification') {
    const guardCode = taobaoLoginAnalysis?.siteBlockKind === 'verification'
      ? 'site_verification_required'
      : 'site_login_required';
    if (applyTbTmallUrlParamFallback(result, {
      sourceUrl: requestedSourceUrl,
      visitUrl: sourceVisitUrl,
      reason: guardCode,
    })) {
      return result;
    }
    result.collect_guard = {
      code: guardCode,
      message: guardCode === 'site_verification_required' ? siteVerificationMessage : siteLoginMessage,
      details: {
        site_auth_state: taobaoLoginAnalysis.siteAuthState,
        site_block_kind: taobaoLoginAnalysis.siteBlockKind || null,
        login_reason: taobaoLoginAnalysis.loginReason,
        has_member_cookie: taobaoLoginAnalysis.hasMemberCookie === true,
        has_header_account_entry: taobaoLoginAnalysis.hasHeaderAccountEntry === true,
        has_recognizable_logged_in_signal: taobaoLoginAnalysis.hasRecognizableLoggedInSignal === true,
        has_recognizable_commerce_signal: taobaoLoginAnalysis.hasRecognizableCommerceSignal === true,
        has_product_detail_signal: taobaoLoginAnalysis.hasProductDetailSignal === true,
        has_list_page_signal: taobaoLoginAnalysis.hasListPageSignal === true,
        has_home_page_signal: taobaoLoginAnalysis.hasHomePageSignal === true,
        header_login_prompts: taobaoLoginAnalysis.headerLoginPrompts,
        header_account_entries: taobaoLoginAnalysis.headerAccountEntries,
        header_nicknames: taobaoLoginAnalysis.headerNicknames,
        positive_signals: taobaoLoginAnalysis.positiveSignals,
        negative_signals: taobaoLoginAnalysis.negativeSignals,
        weak_negative_signals: taobaoLoginAnalysis.weakNegativeSignals,
        ignored_generic_login_cta: taobaoLoginAnalysis.ignoredGenericLoginCta === true,
        body_looks_like_verification: taobaoLoginAnalysis.bodyLooksLikeVerification === true,
      },
    };
    return result;
  }

  if (site1688LoginAnalysis?.siteAuthState === 'logged_out' || site1688LoginAnalysis?.siteBlockKind === 'verification') {
    const guardCode = site1688LoginAnalysis?.siteBlockKind === 'verification'
      ? 'site_verification_required'
      : 'site_login_required';
    result.collect_guard = {
      code: guardCode,
      message: guardCode === 'site_verification_required' ? siteVerificationMessage : siteLoginMessage,
      details: {
        site_auth_state: site1688LoginAnalysis.siteAuthState,
        site_block_kind: site1688LoginAnalysis.siteBlockKind || null,
        login_reason: site1688LoginAnalysis.loginReason,
        has_member_cookie: site1688LoginAnalysis.hasMemberCookie === true,
        has_header_account_entry: site1688LoginAnalysis.hasHeaderAccountEntry === true,
        has_recognizable_logged_in_signal: site1688LoginAnalysis.hasRecognizableLoggedInSignal === true,
        has_recognizable_page_signal: site1688LoginAnalysis.hasRecognizablePageSignal === true,
        has_structured_offer_data: site1688LoginAnalysis.hasStructuredOfferData === true,
        has_detail_page_signal: site1688LoginAnalysis.hasDetailPageSignal === true,
        has_list_page_signal: site1688LoginAnalysis.hasListPageSignal === true,
        has_home_page_signal: site1688LoginAnalysis.hasHomePageSignal === true,
        header_login_prompts: site1688LoginAnalysis.headerLoginPrompts,
        header_account_entries: site1688LoginAnalysis.headerAccountEntries,
        header_nicknames: site1688LoginAnalysis.headerNicknames,
        positive_signals: site1688LoginAnalysis.positiveSignals,
        negative_signals: site1688LoginAnalysis.negativeSignals,
        weak_negative_signals: site1688LoginAnalysis.weakNegativeSignals,
        body_looks_like_verification: site1688LoginAnalysis.bodyLooksLikeVerification === true,
      },
    };
    return result;
  }

  if (sourcePlatform === 'wildberries' && siteAuthSignals.currentUrl === window.location.href && siteAuthSignals.wbBlockKind) {
    const verification = siteAuthSignals.wbBlockKind === 'verification';
    result.collect_guard = { code: verification ? 'site_verification_required' : 'site_login_required',
      message: verification ? siteVerificationMessage : siteLoginMessage };
    return result;
  }

  if (
    !isTaobaoFamily &&
    sourcePlatform !== 'wildberries' &&
    sourcePlatform !== '1688' &&
    (
      currentUrlLooksLikeLogin ||
      (
        titleLooksLikeLogin &&
        (hasPasswordInput || hasVisibleLoginButton || /欢迎登录|登录后可见|请登录|sign in|signin|login/i.test(pageBodyText))
      )
    )
  ) {
    result.collect_guard = {
      code: currentUrlLooksLikeLogin || (titleLooksLikeLogin && hasPasswordInput)
        ? 'site_login_required'
        : 'site_verification_required',
      message: currentUrlLooksLikeLogin || (titleLooksLikeLogin && hasPasswordInput)
        ? siteLoginMessage
        : siteVerificationMessage,
    };
    return result;
  }

  try {
    if (result.source_platform === 'wildberries') {
      await waitFor(() => Boolean(
        parseWildberriesProductIdFromUrl(window.location.href) ||
        document.querySelector('h1, .product-page__title, meta[property="og:title"], meta[property="og:image"]')
      ), 5000);

      const productId = parseWildberriesProductIdFromUrl(requestedSourceUrl) ||
        parseWildberriesProductIdFromUrl(window.location.href);
      if (productId) {
        result.source_url = buildWildberriesCanonicalUrl(productId) || result.source_url;
      }

      const snapshot = await collectWildberriesProductData(productId);
      result.source_title = snapshot.title || result.source_title;
      result.main_images = snapshot.mainImages;
      result.description_images = snapshot.descriptionImages;
      result.raw_params = snapshot.rawParams;
      result.sku_props = snapshot.skus.some((sku) => sku?.variant_props?.['Размер'])
        ? [{
          label: 'Размер',
          values: snapshot.skus
            .map((sku) => sku?.variant_props?.['Размер'])
            .filter(Boolean)
            .map((name) => ({ name })),
        }]
        : [];
      result.skus = snapshot.skus;
      result.price_display = snapshot.priceDisplay || 0;
      result.price_after_coupon = null;
      result.source_sku_id = snapshot.sourceSkuId;
      result.raw_payload = {
        platform: 'wildberries',
        collection_method: 'wildberries_dom_state_v1',
        product_id: snapshot.productId || productId || null,
        source_url: result.source_url,
        state_path: snapshot.statePath || null,
        state_match_count: snapshot.stateMatchCount,
        schema_found: snapshot.schemaFound,
        api_found: snapshot.apiFound,
        info_card_found: snapshot.infoCardFound,
        related_product_ids: snapshot.relatedProductIds,
        related_product_images: snapshot.relatedProductImages,
        related_product_count: Array.isArray(snapshot.relatedProductIds) ? snapshot.relatedProductIds.length : 0,
        related_sku_count: snapshot.relatedSkuCount,
        image_count: result.main_images.length,
        sku_count: result.skus.length,
        raw_params_count: Object.keys(result.raw_params).length,
        price: {
          source_price_display: result.price_display || null,
          source_price_currency: 'RUB',
          wallet_price_rub: snapshot.domPrice?.wallet_price_rub ?? null,
          final_price_rub: snapshot.domPrice?.final_price_rub ?? null,
          basic_price_rub: snapshot.domPrice?.basic_price_rub ?? null,
        },
        wildberries_card: snapshot.apiProduct
          ? {
            id: snapshot.apiProduct.id ?? null,
            root: snapshot.apiProduct.root ?? null,
            brand: snapshot.apiProduct.brand ?? null,
            supplier: snapshot.apiProduct.supplier ?? null,
            pics: snapshot.apiProduct.pics ?? null,
            rating: snapshot.apiProduct.reviewRating ?? snapshot.apiProduct.rating ?? null,
            feedbacks: snapshot.apiProduct.feedbacks ?? null,
            volume: snapshot.apiProduct.volume ?? null,
            weight: snapshot.apiProduct.weight ?? null,
          }
          : null,
      };
      result.collect_debug.push({
        type: 'wildberries_collection_summary',
        details: {
          product_id: snapshot.productId || productId || null,
          title_ready: Boolean(result.source_title),
          image_count: result.main_images.length,
          sku_count: result.skus.length,
          raw_params_count: Object.keys(result.raw_params).length,
          state_path: snapshot.statePath || null,
          schema_found: snapshot.schemaFound,
          api_found: snapshot.apiFound,
          info_card_found: snapshot.infoCardFound,
          related_product_count: Array.isArray(snapshot.relatedProductIds) ? snapshot.relatedProductIds.length : 0,
          related_sku_count: snapshot.relatedSkuCount,
        },
      });

      if (
        !result.source_title &&
        !result.main_images.length &&
        !result.skus.length &&
        Object.keys(result.raw_params).length === 0
      ) {
        result.collect_guard = {
          code: 'empty_payload',
          message: '采集结果为空',
          details: {
            product_id: snapshot.productId || productId || null,
            method: 'wildberries_dom_state_v1',
            state_match_count: snapshot.stateMatchCount,
            schema_found: snapshot.schemaFound,
            api_found: snapshot.apiFound,
          },
        };
      }

      return result;
    }

    if (result.source_platform === 'amazon') {
      await waitFor(() => Boolean(
        document.querySelector('#productTitle, #title, #dp, #ppd') ||
        parseAmazonAsinFromUrl(window.location.href)
      ), 4000);

      const asin = parseAmazonAsinFromUrl(requestedSourceUrl) || parseAmazonAsinFromUrl(window.location.href);
      const canonicalAmazonUrl = buildAmazonCanonicalUrl(requestedSourceUrl, asin) || buildAmazonCanonicalUrl(window.location.href, asin);
      const marketplaceCurrency = getAmazonMarketplaceCurrency(window.location.hostname);
      const priceCandidates = [
        '#corePriceDisplay_desktop_feature_div .a-price',
        '#corePrice_feature_div .a-price',
        '#price_inside_buybox',
        '#priceblock_ourprice',
        '#priceblock_dealprice',
        '#apex_desktop .a-price',
        '.reinventPricePriceToPayMargin .a-price',
        '.a-price',
      ].map((selector) => {
        const node = document.querySelector(selector);
        const text = normalizeTextContent(
          node?.querySelector?.('.a-offscreen')?.textContent ||
          node?.textContent ||
          ''
        );
        const parsed = parseAmazonPriceText(text, marketplaceCurrency);
        return parsed ? { selector, ...parsed } : null;
      }).filter(Boolean);
      const sourcePrice = priceCandidates[0] || null;
      const exchangeRateSnapshot = getAmazonExchangeRateSnapshot(sourcePrice?.source_price_currency || marketplaceCurrency);
      const convertedPrice = convertAmazonPriceToCny(sourcePrice, exchangeRateSnapshot);
      if (sourcePrice && !exchangeRateSnapshot) {
        result.collect_guard = {
          code: 'exchange_rate_unavailable',
          message: `未获取到 ${sourcePrice.source_price_currency} 官方汇率，无法完成 Amazon 人民币换算`,
          details: {
            source: 'pricing_context',
            currency: sourcePrice.source_price_currency,
            marketplace_currency: marketplaceCurrency,
          },
        };
        return result;
      }

      result.source_url = canonicalAmazonUrl || result.source_url;
      result.source_visit_url = window.location.href;
      result.source_title = normalizeTextContent(
        document.querySelector('#productTitle')?.textContent ||
        document.querySelector('#title')?.textContent ||
        document.querySelector('h1')?.textContent ||
        document.title
      );
      result.price_display = convertedPrice ?? 0;
      result.price_after_coupon = null;
      result.main_images = collectAmazonImageUrls(result.collect_debug);
      result.description_images = collectAmazonDescriptionImages(result.collect_debug);
      result.videos = collectAmazonVideos();
      result.raw_params = collectAmazonDetailRows();
      const amazonWeightG = parseAmazonWeightGFromRawParams(result.raw_params);
      const documents = collectAmazonDocuments();
      if (documents.length > 0) {
        result.raw_params['Product guides and documents'] = documents
          .map((item) => `${item.title}: ${item.url}`)
          .join('\n');
      }

      const brand = normalizeTextContent(
        document.querySelector('#bylineInfo')?.textContent ||
        document.querySelector('tr.po-brand td:last-child')?.textContent ||
        result.raw_params.Brand ||
        result.raw_params['Brand Name'] ||
        ''
      ).replace(/^Brand:\s*/i, '');
      if (brand && !result.raw_params.Brand) {
        result.raw_params.Brand = brand;
      }

      const selectedSkuId = asin || '';
      const stockText = normalizeTextContent(
        document.querySelector('#availability')?.textContent ||
        document.querySelector('#outOfStock')?.textContent ||
        ''
      );
      const isOutOfStock = /currently unavailable|out of stock|temporarily unavailable|无法购买|缺货/i.test(stockText);
      const skuData = await collectAmazonSkuData(
        sourcePrice,
        convertedPrice,
        result.main_images,
        exchangeRateSnapshot,
        amazonWeightG,
        result.collect_debug,
      );
      result.sku_props = skuData.skuProps;
      result.skus = skuData.skus;
      if (selectedSkuId && !result.skus.some((sku) => sku.source_sku_id === selectedSkuId)) {
        result.skus.unshift({
          source_sku_id: selectedSkuId,
          prop_path: null,
          variant_props: {},
          price_display: convertedPrice,
          price_after_coupon: null,
          stock: null,
          in_stock: stockText ? !isOutOfStock : null,
          sku_image: result.main_images.length > 0 ? [...result.main_images] : null,
          main_gallery_images: [...result.main_images],
          ...(amazonWeightG ? { weight_g: amazonWeightG } : {}),
          raw_payload: {
            price: sourcePrice
              ? buildAmazonPricePayload(sourcePrice, convertedPrice, exchangeRateSnapshot)
              : null,
          },
        });
      }

      const ratingText = normalizeTextContent(document.querySelector('#acrPopover, #averageCustomerReviews .a-icon-alt')?.textContent || '');
      const reviewsText = normalizeTextContent(document.querySelector('#acrCustomerReviewText')?.textContent || '');
      const boughtText = normalizeTextContent(document.querySelector('#social-proofing-faceout-title-tk_bought, #social-proofing-faceout-title')?.textContent || '');
      const sellerText = normalizeTextContent(document.querySelector('#sellerProfileTriggerId, #merchant-info')?.textContent || '');
      const deliveryText = normalizeTextContent(document.querySelector('#deliveryBlockMessage, #mir-layout-DELIVERY_BLOCK-slot-PRIMARY_DELIVERY_MESSAGE_LARGE')?.textContent || '');
      const aplus = collectAmazonAplusPayload();
      const pricePayload = sourcePrice ? buildAmazonPricePayload(sourcePrice, convertedPrice, exchangeRateSnapshot) : null;

      const amazonPayload = {
        asin: selectedSkuId || null,
        parent_asin: skuData.twister?.parent_asin || document.querySelector('[name="parentASIN"]')?.getAttribute('value') || null,
        canonical_url: result.source_url,
        marketplace_host: window.location.hostname,
        marketplace_currency: marketplaceCurrency,
        brand: brand || null,
        rating: ratingText || null,
        review_count_text: reviewsText || null,
        bought_text: boughtText || null,
        availability: stockText || null,
        seller: sellerText || null,
        delivery: deliveryText || null,
        price: pricePayload,
        documents,
        twister: skuData.twister || {
          source: 'none',
          parent_asin: null,
          variation_count: result.skus.length,
          dimensions: [],
        },
        aplus,
        skus: result.skus.map((sku) => ({
          source_sku_id: sku.source_sku_id,
          variant_props: sku.variant_props,
          weight_g: sku.weight_g || null,
          price: sku.raw_payload?.price || pricePayload,
        })).slice(0, 100),
        image_stats: {
          main_images: result.main_images.length,
          description_images: result.description_images.length,
          videos: result.videos.length,
        },
      };
      result.raw_payload = {
        platform: 'amazon',
        amazon: amazonPayload,
      };

      result.collect_debug.push({
        type: 'amazon_collection_summary',
        details: {
          source_url: result.source_url,
          asin: selectedSkuId || null,
          source_currency: sourcePrice?.source_price_currency || marketplaceCurrency,
          converted_currency: 'CNY',
          exchange_rate_available: Boolean(exchangeRateSnapshot),
          exchange_rate: exchangeRateSnapshot?.rateValue ?? null,
          exchange_rate_effective_date: exchangeRateSnapshot?.effectiveDate ?? null,
          exchange_rate_source: exchangeRateSnapshot?.source ?? null,
          price_candidate_count: priceCandidates.length,
          main_image_count: result.main_images.length,
          description_image_count: result.description_images.length,
          video_count: result.videos.length,
          raw_params_count: Object.keys(result.raw_params).length,
          sku_prop_count: result.sku_props.length,
          sku_count: result.skus.length,
          amazon_weight_g: amazonWeightG || null,
          amazon_document_count: documents.length,
          amazon_twister_source: skuData.twister?.source || 'none',
          amazon_twister_dimensions: skuData.twister?.dimensions || [],
        },
      });
      result.collect_debug.push({
        type: 'amazon_twister_summary',
        details: {
          source: skuData.twister?.source || 'none',
          parent_asin: skuData.twister?.parent_asin || null,
          current_asin: skuData.twister?.current_asin || selectedSkuId || null,
          variation_count: skuData.twister?.variation_count ?? result.skus.length,
          dimensions: skuData.twister?.dimensions || [],
          visual_dimensions: skuData.twister?.visual_dimensions || [],
          sample_skus: result.skus.slice(0, 12).map((sku) => ({
            source_sku_id: sku.source_sku_id,
            prop_path: sku.prop_path,
          })),
        },
      });
      if (skuData.truncatedSkuCount > 0) {
        result.collect_debug.push({
          type: 'amazon_twister_truncated',
          details: {
            original_sku_count: skuData.originalSkuCount || result.skus.length,
            kept_sku_count: result.skus.length,
            truncated_sku_count: skuData.truncatedSkuCount,
            max_sku_count: skuData.maxSkuCount || AMAZON_MAX_SKU_COUNT,
            reason: 'amazon_max_sku_count',
          },
        });
      }
      result.collect_debug.push({
        type: 'amazon_documents_summary',
        details: {
          document_count: documents.length,
          documents: documents.slice(0, 10),
        },
      });
      result.collect_debug.push({
        type: 'amazon_price_candidates',
        details: {
          candidates: priceCandidates.slice(0, 10).map((item, index) => ({
            rank: index + 1,
            selector: item.selector,
            source_price_display: item.source_price_display,
            source_price_amount: item.source_price_amount,
            source_price_currency: item.source_price_currency,
            converted_price_cny: index === 0 ? convertedPrice : convertAmazonPriceToCny(item, getAmazonExchangeRateSnapshot(item.source_price_currency)),
            selected: index === 0,
          })),
        },
      });

      const hasMeaningfulAmazonPayload = Boolean(
        result.main_images.length > 0 ||
        result.description_images.length > 0 ||
        Object.keys(result.raw_params).length > 0 ||
        result.skus.length > 0
      );
      if (!result.source_title || !hasMeaningfulAmazonPayload) {
        result.collect_guard = {
          code: 'empty_payload',
          message: '采集结果为空',
          details: {
            asin: selectedSkuId || null,
            title: result.source_title || '',
            image_count: result.main_images.length,
            sku_count: result.skus.length,
          },
        };
      }

      return result;
    }

    if (result.source_platform === '1688') {
      result.sku_price_collection_method = 'structured_json_1688_v1';

      // 新版 1688 价格与结构化数据可能延迟挂载，先等待价格可见再采集。
      await waitFor(() => {
        const liveContext = window.context || null;
        const liveInitData = window.__INIT_DATA || null;
        const liveTradeModel =
          liveContext?.result?.global?.globalData?.model?.tradeModel ||
          liveInitData?.globalData?.tradeModel ||
          null;

        if (liveTradeModel) {
          const hasStructuredPrice =
            parseNumber(liveTradeModel?.minPrice) !== null ||
            parseNumber(liveTradeModel?.priceDisplay) !== null ||
            (Array.isArray(liveTradeModel?.offerPriceRanges) && liveTradeModel.offerPriceRanges.length > 0) ||
            (Array.isArray(liveTradeModel?.currentPrices) && liveTradeModel.currentPrices.length > 0) ||
            (Array.isArray(liveTradeModel?.disPriceRanges) && liveTradeModel.disPriceRanges.length > 0);
          if (hasStructuredPrice) return true;
        }

        const stepPrices = extract1688StepPricesFromDom();
        if (stepPrices.length > 0) return true;

        const mainPriceContainer = document.querySelector('#mainPrice, [data-module="od_main_price"], .module-od-main-price');
        return minPositiveNumber(mainPriceContainer?.textContent || '') !== null;
      }, 8000);

      const contextData = window.context || null;
      const initData = window.__INIT_DATA || null;
      await waitFor(() => extract1688FreightFromDom(document).found, 2000);
      const freightProbe = extract1688FreightFromDom(document);
      result.collect_debug.push({
        type: '1688_freight_extract',
        details: freightProbe,
      });

      const tradeModel =
        contextData?.result?.global?.globalData?.model?.tradeModel ||
        initData?.globalData?.tradeModel ||
        null;
      const offerBaseInfo =
        contextData?.result?.global?.globalData?.model?.offerBaseInfo ||
        initData?.globalData?.offerBaseInfo ||
        null;
      const skuModel =
        contextData?.result?.global?.globalData?.model?.skuModel ||
        initData?.globalData?.skuModel ||
        null;
      const rootSkuProps =
        contextData?.result?.global?.globalData?.model?.skuProps ||
        initData?.globalData?.skuProps ||
        null;

      const structuredOfferId = firstNonEmpty(
        offerIdFromUrl,
        offerBaseInfo?.offerId,
        contextData?.result?.data?.offerId
      );

      if (structuredOfferId) {
        const canonical = build1688CanonicalUrl(String(structuredOfferId));
        if (canonical) result.source_url = canonical;
      }

      const structuredTitle = firstNonEmpty(
        offerBaseInfo?.subject,
        offerBaseInfo?.title,
        contextData?.result?.data?.productTitle?.fields?.title,
        document.querySelector('h1')?.innerText,
        document.title.split('-')[0]
      );
      result.source_title = structuredTitle || result.source_title;

      const mainImageSnapshot = await ensure1688MainImagesReady();
      const cappedMainUrls = mainImageSnapshot.urls.slice(0, 25);
      if (mainImageSnapshot.urls.length > cappedMainUrls.length) {
        result.collect_debug.push({
          type: 'main_images_capped',
          count: mainImageSnapshot.urls.length - cappedMainUrls.length,
          details: [`kept_first_${cappedMainUrls.length}`]
        });
      }
      const mainImageFilterResult = await filterImagesBySize(cappedMainUrls, 200, 200, 7680, 4320);
      result.main_images = mainImageFilterResult.valid;
      result.collect_debug.push({
        type: '1688_main_image_sources',
        details: { ...mainImageSnapshot.diagnostics, inspected_count: cappedMainUrls.length,
          retained_count: result.main_images.length, filtered_count: mainImageFilterResult.filtered.length,
          missing_reason: result.main_images.length ? null : (cappedMainUrls.length ? 'all_filtered' : 'no_candidates') },
      });
      if (mainImageFilterResult.filtered.length > 0) {
        result.collect_debug.push({
          type: 'main_images_filtered',
          count: mainImageFilterResult.filtered.length,
          details: mainImageFilterResult.filtered
        });
      }

      const descriptionSnapshot = await ensure1688DescriptionImagesReady();
      const filteredDescriptionUrls = preFilterDescriptionImages(descriptionSnapshot.urls, result.collect_debug);
      // 1688 详情长图沿用现有高度上限。
      const descImageFilterResult = await filterImagesBySize(filteredDescriptionUrls, 200, 200, 4320, 7680);
      result.description_images = descImageFilterResult.valid;
      result.collect_debug.push({
        type: '1688_description_probe',
        details: { ...descriptionSnapshot.diagnostics, raw_count: descriptionSnapshot.urls.length,
          retained_count: result.description_images.length, filtered_count: descImageFilterResult.filtered.length,
          missing_reason: result.description_images.length ? null : (descriptionSnapshot.urls.length
            ? 'all_filtered' : (descriptionSnapshot.diagnostics.domSelector ? 'no_candidates' : 'target_not_found')) },
      });
      if (descImageFilterResult.filtered.length > 0) {
        result.collect_debug.push({
          type: 'description_images_filtered',
          count: descImageFilterResult.filtered.length,
          details: descImageFilterResult.filtered
        });
      }

      const rawVideoCandidates = [];
      collectStructuredVideoCandidates(offerBaseInfo, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: '1688_offer_base',
      });
      collectStructuredVideoCandidates(contextData?.result?.data, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: '1688_context_data',
      });
      collectStructuredVideoCandidates(contextData?.result?.global?.globalData?.model, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: '1688_global_model',
      });
      collectStructuredVideoCandidates(initData?.globalData, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: '1688_init_data',
      });
      collectDomVideoCandidates(document, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: '1688_dom',
      });
      result.videos = dedupeCollectedVideos(rawVideoCandidates, 3);

      const attributeList = firstNonEmpty(
        contextData?.result?.data?.productAttributes?.fields?.attributes,
        contextData?.result?.global?.globalData?.model?.offerAttributeModel?.offerAttrs,
        initData?.globalData?.offerAttributeModel?.offerAttrs,
        []
      );
      if (Array.isArray(attributeList)) {
        attributeList.forEach((attr) => {
          const key = firstNonEmpty(attr?.name, attr?.attrName, attr?.title, attr?.key);
          const value = firstNonEmpty(attr?.value, attr?.attrValue, attr?.content, attr?.text);
          if (key && value) result.raw_params[key] = value;
        });
      }

      document.querySelectorAll('[data-module="od_product_attributes"] tr, .module-od-product-attributes tr').forEach((tr) => {
        const key = tr.querySelector('th, td:first-child')?.innerText?.trim();
        const value = tr.querySelector('td:last-child')?.innerText?.trim();
        if (key && value) result.raw_params[key] = value;
      });

      // 兜底：antd descriptions 行内是成对 th/td，逐对解析避免漏掉一半属性
      document.querySelectorAll('[data-module="od_product_attributes"] .ant-descriptions-row, .module-od-product-attributes .ant-descriptions-row').forEach((row) => {
        const labels = row.querySelectorAll('th.ant-descriptions-item-label');
        const values = row.querySelectorAll('td.ant-descriptions-item-content');
        const size = Math.min(labels.length, values.length);
        for (let i = 0; i < size; i += 1) {
          const key = labels[i]?.textContent?.trim();
          const value = values[i]?.querySelector('.field-value')?.textContent?.trim() || values[i]?.textContent?.trim();
          if (key && value) result.raw_params[key] = value;
        }
      });

      const priceCandidates = [];
      const priceCandidateDebug = [];
      const pushPriceCandidate = (source, raw, parsed) => {
        const validParsed = typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
        const rawText = raw === undefined || raw === null ? null : String(raw);
        const compactRaw = rawText && rawText.length > 180 ? `${rawText.slice(0, 180)}...` : rawText;
        priceCandidateDebug.push({
          source,
          raw: compactRaw,
          parsed: validParsed
        });
        if (validParsed !== null && validParsed > 0) {
          priceCandidates.push({ source, value: validParsed });
        }
      };

      const offerPriceRanges = Array.isArray(tradeModel?.offerPriceRanges) ? tradeModel.offerPriceRanges : [];
      const currentPrices = Array.isArray(tradeModel?.currentPrices) ? tradeModel.currentPrices : [];
      const discountPriceRanges = Array.isArray(tradeModel?.disPriceRanges) ? tradeModel.disPriceRanges : [];

      pushPriceCandidate('tradeModel.offerPriceRanges', `count=${offerPriceRanges.length}`, minPriceFromRangeList(offerPriceRanges));
      pushPriceCandidate('tradeModel.currentPrices', `count=${currentPrices.length}`, minPriceFromRangeList(currentPrices));
      pushPriceCandidate('tradeModel.disPriceRanges', `count=${discountPriceRanges.length}`, minPriceFromRangeList(discountPriceRanges));
      pushPriceCandidate('tradeModel.minPrice', tradeModel?.minPrice ?? null, parseNumber(tradeModel?.minPrice));
      pushPriceCandidate('tradeModel.priceDisplay', tradeModel?.priceDisplay ?? null, parseNumber(tradeModel?.priceDisplay));

      const stepPricesFromDom = extract1688StepPricesFromDom();
      if (stepPricesFromDom.length === 0) {
        pushPriceCandidate('dom.step_price', 'not_found', null);
      } else {
        stepPricesFromDom.forEach((price, index) => {
          pushPriceCandidate(`dom.step_price[${index}]`, price, price);
        });
      }

      const mainPriceContainer = document.querySelector('#mainPrice, [data-module="od_main_price"], .module-od-main-price');
      const mainPriceText = mainPriceContainer?.textContent || '';
      pushPriceCandidate('dom.main_price_text', mainPriceText, minPositiveNumber(mainPriceText));

      const minPriceCandidate = priceCandidates.length > 0
        ? priceCandidates.reduce((min, current) => (current.value < min.value ? current : min))
        : null;
      const minPrice = minPriceCandidate?.value ?? null;

      result.price_display = minPrice ?? 0;
      result.price_after_coupon = null;
      result.collect_debug.push({
        type: 'price_candidates_1688',
        details: {
          candidates: priceCandidateDebug,
          selected: minPrice ?? null,
          selected_source: minPriceCandidate?.source || null
        }
      });
      if (!(minPrice && minPrice > 0)) {
        result.collect_debug.push({
          type: 'price_extract_failed',
          details: {
            main_price_text: mainPriceText || null,
            has_trade_model: Boolean(tradeModel)
          }
        });
      }

      const skuLimit = 200;
      const skuMapArray = Array.isArray(tradeModel?.skuMap) ? tradeModel.skuMap : [];
      const skuInfoMap = skuModel?.skuInfoMap && typeof skuModel.skuInfoMap === 'object' ? skuModel.skuInfoMap : null;
      const skuProps = (
        Array.isArray(skuModel?.skuProps) && skuModel.skuProps.length > 0
      )
        ? skuModel.skuProps
        : (Array.isArray(rootSkuProps) ? rootSkuProps : []);
      const domSkuImagesById = {};
      const domSkuImagesByLabel = {};
      const structuredSkuImagesByLabel = {};
      const structuredSkuImagesByPropPath = {};
      const get1688SkuRowImageNode = (row) => row?.querySelector(
        '.gyp-pro-table-title img, .item-image-icon img.ant-image-img, .item-image-icon img, td .v-image-wrap.item-image-icon img, td img.ant-image-img'
      );

      // 结构化 skuProps（颜色/规格值）里的图片映射
      skuProps.forEach((prop) => {
        if (!prop || !Array.isArray(prop.value)) return;
        const propIdCandidates = [
          prop?.fid,
          prop?.propId,
          prop?.id,
          prop?.pid
        ]
          .map((v) => (v === undefined || v === null ? '' : String(v).trim()))
          .filter(Boolean);

        prop.value.forEach((item) => {
          const label = firstNonEmpty(item?.name, item?.value, item?.displayName, item?.text);
          const image = normalizePlatformImageUrl(
            firstNonEmpty(item?.imageUrl, item?.imgUrl, item?.image, item?.fullPathImageURI, item?.size310x310ImageURI, item?.size220x220ImageURI)
          );
          const key = normalizeSkuImageMapKey(label);
          if (key && image) structuredSkuImagesByLabel[key] = image;

          const valueIdCandidates = [
            item?.vid,
            item?.valueId,
            item?.id,
            item?.propValueId
          ]
            .map((v) => (v === undefined || v === null ? '' : String(v).trim()))
            .filter(Boolean);

          if (image) {
            propIdCandidates.forEach((pid) => {
              valueIdCandidates.forEach((vid) => {
                const tokenKey = `${pid}:${vid}`.replace(/\s+/g, '');
                if (tokenKey) structuredSkuImagesByPropPath[tokenKey] = image;
              });
            });

            extractPropPathTokens(firstNonEmpty(item?.specId, item?.propPath, item?.path)).forEach((token) => {
              structuredSkuImagesByPropPath[token] = image;
            });
          }
        });
      });

      // 模板A：expand-view-item 行内直接带 SKU 图（item-image-icon）
      document.querySelectorAll('#skuSelection .expand-view-item').forEach((row) => {
        const labelNode = row.querySelector('.item-label');
        const label = labelNode?.getAttribute('title') || labelNode?.textContent || '';
        const imageNode = row.querySelector('.item-image-icon img.ant-image-img, .item-image-icon img, .label-image-wrap img.ant-image-img, .label-image-wrap img');
        const imageSrc = imageNode
          ? (imageNode.getAttribute('data-src') || imageNode.getAttribute('src') || imageNode.src)
          : '';
        const normalizedImage = normalizePlatformImageUrl(imageSrc);
        const key = normalizeSkuImageMapKey(label);
        if (key && normalizedImage) domSkuImagesByLabel[key] = normalizedImage;
      });

      // 模板B/C：sku-filter-button 的标签图（颜色/规格按钮）
      document.querySelectorAll('#skuSelection .sku-filter-button').forEach((btn) => {
        const labelNode = btn.querySelector('.label-name');
        const label = labelNode?.textContent || btn.getAttribute('title') || '';
        const imageNode = btn.querySelector('.label-image-wrap img.ant-image-img, .label-image-wrap img, .item-image-icon img.ant-image-img, .item-image-icon img');
        const imageSrc = imageNode
          ? (imageNode.getAttribute('data-src') || imageNode.getAttribute('src') || imageNode.src)
          : '';
        const normalizedImage = normalizePlatformImageUrl(imageSrc);
        const key = normalizeSkuImageMapKey(label);
        if (key && normalizedImage) domSkuImagesByLabel[key] = normalizedImage;
      });

      document.querySelectorAll('#skuSelection .ant-table-tbody tr[data-row-key]').forEach((row) => {
        const rowId = row.getAttribute('data-row-key') || '';
        if (!rowId) return;
        const skuImageNode = get1688SkuRowImageNode(row);
        const skuImageSrc = skuImageNode
          ? (skuImageNode.getAttribute('data-src') || skuImageNode.getAttribute('src') || skuImageNode.src)
          : '';
        const normalizedImage = normalizePlatformImageUrl(skuImageSrc);
        if (normalizedImage) domSkuImagesById[rowId] = normalizedImage;
      });

      // 两种采集入口共用此处；DOM 按属性补齐，不能只在整个结构化目录为空时兜底。
      const salesProperties = collect1688SalesProperties(skuProps);
      result.sku_props = salesProperties.skuProps;
      result.collect_debug.push({
        type: '1688_sales_properties_extract',
        details: salesProperties.summary,
      });

      const skuList = [];
      const seenSkuIds = new Set();

      const appendSku = (rawSku, fallbackId) => {
        if (!rawSku || typeof rawSku !== 'object' || Array.isArray(rawSku)) return;

        const rawId = firstNonEmpty(rawSku.skuId, rawSku.id, rawSku.specId, fallbackId);
        const sourceSkuId = typeof rawId === 'string' || (typeof rawId === 'number' && Number.isFinite(rawId)) ? String(rawId).trim() : '';
        if (!sourceSkuId || seenSkuIds.has(sourceSkuId)) return;
        // 先统计有效去重来源，再限制保留数量；超出的记录不执行图片、价格等解析。
        seenSkuIds.add(sourceSkuId);
        if (skuList.length >= skuLimit) return;

        const stock = parseNumber(firstNonEmpty(rawSku.canBookCount, rawSku.canBookedAmount, rawSku.amountOnSale, rawSku.stock, rawSku.quantity));
        const boolInStock = typeof rawSku.inStock === 'boolean'
          ? rawSku.inStock
          : (typeof rawSku.in_stock === 'boolean' ? rawSku.in_stock : null);

        // 不再按库存过滤 SKU：缺货规格也一并采集，仅记录 in_stock / stock 状态。
        // if (boolInStock === false) return;
        // if (stock !== null && stock <= 0) return;

        const variantProps = {};
        const specAttrs = firstNonEmpty(rawSku.specAttrs, rawSku.specAttr, rawSku.spec);
        if (specAttrs) variantProps.spec_attrs = specAttrs;

        const skuPrice = parseNumber(firstNonEmpty(rawSku.price, rawSku.discountPrice, rawSku.currentPrice, rawSku.priceDisplay, result.price_display));
        const specCandidates = extractSpecValueCandidates(specAttrs);
        const mappedSkuImage = findSkuImageByLabelCandidates(specCandidates, [
          domSkuImagesByLabel,
          structuredSkuImagesByLabel
        ]);
        const propPathMappedSkuImage = findSkuImageByPropPath(rawSku, structuredSkuImagesByPropPath);

        const skuImageUrl = normalizePlatformImageUrl(firstNonEmpty(
          rawSku.imageUrl,
          rawSku.imgUrl,
          rawSku.image,
          propPathMappedSkuImage,
          domSkuImagesById[sourceSkuId],
          fallbackId ? domSkuImagesById[String(fallbackId)] : null,
          mappedSkuImage
        ));

        skuList.push({
          source_sku_id: sourceSkuId,
          prop_path: firstNonEmpty(rawSku.specId, rawSku.propPath, specAttrs) || null,
          variant_props: variantProps,
          in_stock: boolInStock !== null ? boolInStock : (stock === null ? null : stock > 0),
          stock: stock === null ? null : stock,
          logistics_time: null,
          price_display: skuPrice ?? null,
          price_after_coupon: null,
          sku_image: skuImageUrl ? [skuImageUrl] : null
        });

      };

      skuMapArray.forEach((sku) => appendSku(sku, null));

      if (skuList.length === 0 && skuInfoMap) {
        Object.keys(skuInfoMap).forEach((key) => appendSku(skuInfoMap[key], key));
      }

      // 兜底：直接解析 SKU 表格（新版 1688 常见）
      if (skuList.length === 0) {
        const skuTableHeaders = Array.from(document.querySelectorAll('#skuSelection .ant-table-thead th'))
          .map((th) => (th.textContent || '').trim());

        document.querySelectorAll('#skuSelection .ant-table-tbody tr[data-row-key]').forEach((row) => {
          const sourceSkuId = (row.getAttribute('data-row-key') || '').trim();
          if (!sourceSkuId || seenSkuIds.has(sourceSkuId)) return;
          seenSkuIds.add(sourceSkuId);
          if (skuList.length >= skuLimit) return;

          const variantProps = {};
          const specTitle = row.querySelector('.gyp-pro-table-title p')?.textContent?.trim();
          if (specTitle) variantProps['产品规格'] = specTitle;

          const cells = row.querySelectorAll('td.ant-table-cell');
          for (let i = 0; i < cells.length && i < skuTableHeaders.length; i += 1) {
            const header = (skuTableHeaders[i] || '').trim();
            if (!header || /价格|库存|进货数量/.test(header)) continue;
            const value = cells[i].querySelector('.gyp-pro-table-value')?.textContent?.trim() || cells[i].textContent?.trim();
            if (value) variantProps[header] = value;
          }

          const priceSpans = row.querySelectorAll('.gyp-pro-table-price span');
          const skuPrice = parseNumber(priceSpans[0]?.textContent || null);
          const stock = parseNumber(priceSpans[1]?.textContent || null);
          // 不再按库存过滤 SKU：缺货规格也一并采集。
          // if (stock !== null && stock <= 0) return;
          const skuImageNode = get1688SkuRowImageNode(row);
          const skuImageSrc = skuImageNode
            ? (skuImageNode.getAttribute('data-src') || skuImageNode.getAttribute('src') || skuImageNode.src)
            : '';
          const rowLabelCandidates = [
            specTitle,
            ...Object.values(variantProps || {}).map((v) => (v === undefined || v === null ? '' : String(v)))
          ].filter(Boolean);
          const mappedSkuImage = findSkuImageByLabelCandidates(rowLabelCandidates, [
            domSkuImagesByLabel,
            structuredSkuImagesByLabel
          ]);
          const propPathMappedSkuImage = findSkuImageByPropPath(
            { specId: sourceSkuId, propPath: variantProps?.spec_attrs },
            structuredSkuImagesByPropPath
          );
          const skuImageUrl = normalizePlatformImageUrl(firstNonEmpty(
            skuImageSrc,
            propPathMappedSkuImage,
            domSkuImagesById[sourceSkuId],
            mappedSkuImage
          ));

          skuList.push({
            source_sku_id: sourceSkuId,
            prop_path: specTitle || null,
            variant_props: variantProps,
            in_stock: stock === null ? null : stock > 0,
            stock: stock === null ? null : stock,
            logistics_time: null,
            price_display: skuPrice ?? null,
            price_after_coupon: null,
            sku_image: skuImageUrl ? [skuImageUrl] : null
          });

        });
      }

      const packInfoRows = extract1688PackInfoRows(document);
      const normalizedPackInfoRows = normalize1688PackRows(packInfoRows);
      if (packInfoRows.length > 0) {
        result.collect_debug.push({
          type: '1688_pack_info_extract',
          details: {
            row_count: packInfoRows.length,
            deduped_row_count: normalizedPackInfoRows.rows.length,
            duplicate_row_count: normalizedPackInfoRows.duplicateRowCount,
            rows: packInfoRows.slice(0, 12).map((row) => ({
              index: row.index,
              table_index: row.table_index,
              row_index: row.row_index,
              dimensions: row.dimensions,
              labels: row.labels,
              data: row.data,
            })),
          },
        });
        apply1688PackInfoToSkus(skuList, packInfoRows, result.collect_debug);
      } else {
        result.collect_debug.push({
          type: '1688_pack_info_extract',
          details: {
            row_count: 0,
          },
        });
      }

      result.skus = skuList;
      if (result.skus.length > 0) {
        const skuPrices = result.skus
          .map((sku) => parseNumber(sku.price_display))
          .filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
        if (skuPrices.length > 0) {
          result.price_display = Math.min(...skuPrices);
        }
      }

      result.raw_payload = {
        platform: '1688',
        // 仅代表本次优先来源中实际发现的规格，不推断页面未加载的商品总规格数。
        collection_summary: {
          discovered_sku_count: seenSkuIds.size,
          retained_sku_count: skuList.length,
          sku_limit: skuLimit,
          truncated: seenSkuIds.size > skuLimit,
          message: seenSkuIds.size > skuLimit ? '已采集前 200 个 SKU，来源规格超过本次采集上限' : null,
        },
        offer_id: structuredOfferId ? String(structuredOfferId) : null,
        shipping: freightProbe.found
          ? {
              display_text: freightProbe.display_text || null,
              amount_cny: typeof freightProbe.amount_cny === 'number' && Number.isFinite(freightProbe.amount_cny)
                ? freightProbe.amount_cny
                : null,
              currency: 'CNY',
              is_starting_from: freightProbe.is_starting_from === true,
              is_free_shipping: freightProbe.is_free_shipping === true,
              selector: freightProbe.selector || null,
            }
          : null,
        has_context: Boolean(contextData),
        has_init_data: Boolean(initData),
        trade_model: {
          min_price: tradeModel?.minPrice ?? null,
          max_price: tradeModel?.maxPrice ?? null,
          price_display: tradeModel?.priceDisplay ?? null
        },
        sku_model: {
          sku_map_count: Array.isArray(skuMapArray) ? skuMapArray.length : 0,
          sku_info_map_count: skuInfoMap ? Object.keys(skuInfoMap).length : 0,
          sku_props_count: Array.isArray(skuProps) ? skuProps.length : 0
        },
        image_stats: {
          main_images: result.main_images.length,
          description_images: result.description_images.length,
          videos: result.videos.length
        }
      };

      result.collect_debug.push({
        type: '1688_collection_summary',
        details: {
          ...result.raw_payload.collection_summary,
          source_url: result.source_url,
          sku_count: result.skus.length,
          raw_params_count: Object.keys(result.raw_params).length
        }
      });

      const hasMeaningful1688Payload = Boolean(
        result.main_images.length > 0 ||
        result.description_images.length > 0 ||
        Object.keys(result.raw_params).length > 0 ||
        result.skus.length > 0
      );
      const hasStructuredOfferData = Boolean(structuredOfferId || offerBaseInfo);
      const loginPromptText = String(document.body?.innerText || '');
      const final1688LoginAnalysis = analyze1688SiteLogin(document, sourceVisitUrl, {
        title: pageTitleText,
        bodyText: loginPromptText,
      });
      if (
        !hasStructuredOfferData &&
        !hasMeaningful1688Payload &&
        (final1688LoginAnalysis.siteAuthState === 'logged_out' || final1688LoginAnalysis.siteBlockKind === 'verification')
      ) {
        const guardCode = final1688LoginAnalysis.siteBlockKind === 'verification'
          ? 'site_verification_required'
          : 'site_login_required';
        result.collect_guard = {
          code: guardCode,
          message: guardCode === 'site_verification_required' ? '请先完成1688验证' : '请先登录1688',
          details: {
            site_auth_state: final1688LoginAnalysis.siteAuthState,
            site_block_kind: final1688LoginAnalysis.siteBlockKind || null,
            login_reason: final1688LoginAnalysis.loginReason,
            positive_signals: final1688LoginAnalysis.positiveSignals,
            negative_signals: final1688LoginAnalysis.negativeSignals,
            weak_negative_signals: final1688LoginAnalysis.weakNegativeSignals,
            header_login_prompts: final1688LoginAnalysis.headerLoginPrompts,
            header_account_entries: final1688LoginAnalysis.headerAccountEntries,
            header_nicknames: final1688LoginAnalysis.headerNicknames,
            body_looks_like_verification: final1688LoginAnalysis.bodyLooksLikeVerification === true,
          },
        };
      } else if (!hasStructuredOfferData && !hasMeaningful1688Payload) {
        result.collect_guard = {
          code: 'empty_payload',
          message: '采集结果为空'
        };
      }

      return result;
    }

    if (result.source_platform === 'ozon') {
      const timing = {};
      const scrapeStartedAt = Date.now();
      const ozonRubToCnyRate = getOzonRubToCnyRate();
      if (typeof ozonRubToCnyRate !== 'number' || !Number.isFinite(ozonRubToCnyRate) || ozonRubToCnyRate <= 0) {
        result.collect_guard = {
          code: 'exchange_rate_unavailable',
          message: '未获取到官方汇率，无法完成 Ozon 人民币换算',
        };
        return result;
      }
      const ozonImageDiagnostics = createOzonImageDiagnostics();
      result.sku_price_collection_method = 'entrypoint_api_ozon_v1';

      const requestedOzonUrl =
        buildOzonCanonicalUrl(requestedSourceUrl) ||
        buildCanonicalDetailUrl('ozon', extractOzonSkuFromUrl(requestedSourceUrl)) ||
        buildOzonCanonicalUrl(window.location.href) ||
        window.location.href;
      const currentOzonUrl = buildOzonCanonicalUrl(window.location.href) || window.location.href;
      const currentProductSku = extractOzonSkuFromUrl(currentOzonUrl);
      const requestedProductSku = extractOzonSkuFromUrl(requestedOzonUrl) || currentProductSku;
      const useLiveDetailDocument = Boolean(
        requestedProductSku &&
        currentProductSku === requestedProductSku &&
        /\/product\/(?:[^/]+-)?\d+(?:\/|$)/i.test(window.location.pathname || '')
      );

      let detailRoot = document;
      let detailUrl = useLiveDetailDocument ? currentOzonUrl : requestedOzonUrl;
      let detailDocumentFetch = {
        ok: useLiveDetailDocument,
        status: useLiveDetailDocument ? 200 : 0,
        url: detailUrl,
        title: getDocumentTitle(document),
        loginDetected: false,
        analysis: analyzeOzonPageSignals(document, detailUrl, {
          title: getDocumentTitle(document),
          bodyText: getDocumentBodyText(document, 4000),
        }),
        error: '',
      };
      timing.detail_fetch_mode = useLiveDetailDocument ? 'live_dom' : 'detached_html';

      if (useLiveDetailDocument) {
        const waitStartedAt = Date.now();
        await waitFor(() => {
          if (!hasOzonProductShell(document, currentOzonUrl)) return false;
          return hasOzonGalleryDomContent(document) || hasOzonGalleryStateData(findOzonDomState('webGallery', document));
        }, 4000);
        timing.wait_for_page_ms = Date.now() - waitStartedAt;
      } else {
        const detailHtmlStartedAt = Date.now();
        detailDocumentFetch = await fetchOzonDetailDocument(requestedOzonUrl, {
          timeoutMs: 3500,
        });
        timing.fetch_detail_html_ms = Date.now() - detailHtmlStartedAt;
        detailRoot = detailDocumentFetch.document || createDetachedHtmlDocument('', requestedOzonUrl);
        detailUrl = detailDocumentFetch.url || requestedOzonUrl;

        if (!detailDocumentFetch.ok) {
          result.collect_debug.push({
            type: 'ozon_detail_html_fetch_failed',
            details: {
              url: requestedOzonUrl,
              status: detailDocumentFetch.status || 0,
              error: detailDocumentFetch.error || '',
            },
          });
        }
      }

      const productSku = requestedProductSku || extractOzonSkuFromUrl(detailUrl);
      if (!productSku) {
        result.collect_guard = {
          code: detailDocumentFetch.ok ? 'empty_payload' : 'detail_fetch_failed',
          message: detailDocumentFetch.ok ? '采集结果为空' : '详情页数据获取失败',
          details: buildOzonCollectGuardDetails({
            requestedUrl: requestedOzonUrl,
            detailDocumentFetch,
          }),
        };
        return result;
      }

      result.source_url = buildOzonCanonicalUrl(requestedOzonUrl) || buildOzonCanonicalUrl(detailUrl) || result.source_url;
      result.source_visit_url =
        buildOzonCanonicalUrl(detailUrl) ||
        buildOzonCanonicalUrl(requestedOzonUrl) ||
        result.source_url;

      const pagePath = buildOzonPagePath(detailUrl, productSku);
      if (!pagePath) {
        result.collect_guard = {
          code: detailDocumentFetch.ok ? 'empty_payload' : 'detail_fetch_failed',
          message: detailDocumentFetch.ok ? '采集结果为空' : '详情页数据获取失败',
          details: buildOzonCollectGuardDetails({
            requestedUrl: requestedOzonUrl,
            detailDocumentFetch,
          }),
        };
        return result;
      }

      const modalPath = `/modal/aspectsNew?product_id=${encodeURIComponent(productSku)}`;
      const detailFetchStartedAt = Date.now();
      const detailPayloadPromise = fetchOzonEntryPointState(pagePath, {
        maxAttempts: 2,
        retryDelayMs: 180,
        timeoutMs: 2500,
      }).then((payload) => {
        timing.fetch_detail_payload_ms = Date.now() - detailFetchStartedAt;
        return payload;
      });
      const modalFetchStartedAt = Date.now();
      const modalPayloadPromise = fetchOzonEntryPointState(modalPath, {
        maxAttempts: 2,
        retryDelayMs: 180,
        timeoutMs: 2500,
      }).then((payload) => {
        timing.fetch_modal_payload_ms = Date.now() - modalFetchStartedAt;
        return payload;
      });
      const [detailPayload, modalPayload] = await Promise.all([detailPayloadPromise, modalPayloadPromise]);
      ozonImageDiagnostics.entrypointFetchOk.detail = Boolean(detailPayload);
      ozonImageDiagnostics.entrypointFetchOk.modal = Boolean(modalPayload);

      const headingState = resolveOzonState(detailPayload, 'webProductHeading', detailRoot);
      const priceState = resolveOzonState(detailPayload, 'webPrice', detailRoot);
      const galleryState = resolveOzonState(detailPayload, 'webGallery', detailRoot);
      const aspectsState = resolveOzonState(detailPayload, 'webAspects', detailRoot);
      const modalAspectsState = resolveOzonState(modalPayload, 'webAspectsModal', detailRoot);
      const descriptionStates = resolveOzonStates(detailPayload, 'webDescription', detailRoot);
      const characteristicStates = resolveOzonStates(detailPayload, 'webCharacteristics', detailRoot);
      const ozonCategory = extractOzonCategoryFromPayload(detailPayload, detailRoot);
      const schemaProduct = extractOzonSchemaProduct(detailRoot);
      const detailAnalysis = detailDocumentFetch.analysis && typeof detailDocumentFetch.analysis === 'object'
        ? detailDocumentFetch.analysis
        : analyzeOzonPageSignals(detailRoot, detailUrl, {
          title: detailDocumentFetch.title,
          bodyText: '',
        });
      const hasEntrypointHeading = Boolean(headingState?.title);
      const hasEntrypointGallery = hasOzonGalleryStateData(galleryState);
      const hasEntrypointAspects = Boolean(
        (Array.isArray(aspectsState?.aspects) && aspectsState.aspects.length > 0) ||
        (Array.isArray(modalAspectsState?.aspects) && modalAspectsState.aspects.length > 0)
      );
      const hasEntrypointProductSignal = Boolean(
        hasEntrypointHeading ||
        hasEntrypointGallery ||
        hasEntrypointAspects
      );

      if (
        detailDocumentFetch.loginDetected &&
        !detailAnalysis.hasRecognizableProductSignal &&
        !hasEntrypointProductSignal
      ) {
        result.collect_guard = {
          code: 'site_login_required',
          message: '请先完成Ozon登录/验证',
          details: buildOzonCollectGuardDetails({
            requestedUrl: requestedOzonUrl,
            detailDocumentFetch,
            entrypointDetailOk: Boolean(detailPayload),
            entrypointModalOk: Boolean(modalPayload),
            hasEntrypointHeading,
            hasEntrypointGallery,
            hasEntrypointAspects,
          }),
        };
        return result;
      }

      const attributesStartedAt = Date.now();
      const shortRawParams = collectOzonShortCharacteristicsFromDom(detailRoot);
      const fullRawParams = collectOzonFullCharacteristicsFromDom(detailRoot);
      const stateCharacteristics = collectOzonCharacteristicsFromStates(characteristicStates);
      timing.collect_attributes_ms = Date.now() - attributesStartedAt;

      const domTitle = normalizeTextContent(
        detailRoot?.querySelector?.('[data-widget="webProductHeading"]')?.textContent ||
        detailRoot?.querySelector?.('h1')?.textContent ||
        detailRoot?.querySelector?.('meta[property="og:title"]')?.getAttribute('content') ||
        getDocumentTitle(detailRoot) ||
        ''
      );
      result.source_title = firstNonEmpty(
        headingState?.title,
        schemaProduct?.name,
        domTitle,
        result.source_title
      ) || result.source_title;

      const mainImageStore = createOzonImageCandidateStore('main', ozonImageDiagnostics);
      if (galleryState?.coverImage) {
        pushOzonRankedImageCandidate(mainImageStore, galleryState.coverImage, 'gallery_state_cover', 0);
      }
      if (Array.isArray(galleryState?.images)) {
        galleryState.images.forEach((image, index) => {
          const src = firstNonEmpty(image?.src, image?.url, image?.imageUrl, image?.coverImage);
          if (src) {
            pushOzonRankedImageCandidate(mainImageStore, src, 'gallery_state_image', 10 + index);
          }
        });
      }
      if (schemaProduct?.image) {
        const schemaImageUrls = [];
        collectImageUrls(schemaProduct.image, schemaImageUrls);
        schemaImageUrls.forEach((url, index) => {
          pushOzonRankedImageCandidate(mainImageStore, url, 'schema_product_image', 100 + index);
        });
      }
      collectOzonGalleryImagesFromDom(mainImageStore, detailRoot, detailUrl);
      const rawMainImageCandidates = listOzonImageCandidates(mainImageStore);

      const mainImagesStartedAt = Date.now();
      const mainImageResult = await filterOzonCollectedImages(rawMainImageCandidates, result.collect_debug, 'main', ozonImageDiagnostics, {
        limit: 25,
        preferredMinWidth: 700,
        preferredMinHeight: 700,
        fallbackMinWidth: 200,
        fallbackMinHeight: 200,
        filterOptions: {
          concurrency: 10,
          timeoutMs: 4000,
        },
      });
      result.main_images = mainImageResult.urls;
      timing.collect_main_images_ms = Date.now() - mainImagesStartedAt;

      if (mode === 'ozon_gallery_enrichment') {
        return await collectOzonGalleryEnrichmentPayload({
          targets: enrichmentTargets,
        });
      }

      const descriptionImageStore = createOzonImageCandidateStore('description', ozonImageDiagnostics);
      descriptionStates.forEach((stateItem, stateIndex) => {
        collectOzonDescriptionImagesFromState(
          descriptionImageStore,
          stateItem.value,
          `description_state_${stateIndex}`,
          detailUrl,
        );
      });
      collectOzonDescriptionImagesFromDom(descriptionImageStore, detailRoot, detailUrl);
      const rawDescriptionImageCandidates = listOzonImageCandidates(descriptionImageStore);
      const descriptionImagesStartedAt = Date.now();
      const descriptionImageResult = await filterOzonCollectedImages(rawDescriptionImageCandidates, result.collect_debug, 'description', ozonImageDiagnostics, {
        preferredMinWidth: 400,
        preferredMinHeight: 400,
        fallbackMinWidth: 200,
        fallbackMinHeight: 200,
        filterOptions: {
          concurrency: 10,
          timeoutMs: 4000,
        },
      });
      result.description_images = descriptionImageResult.urls;
      timing.collect_description_images_ms = Date.now() - descriptionImagesStartedAt;

      const ozonInitialVideoCoverHints = mergeOzonVideoCoverHints(
        collectOzonVideoCoverHintsFromImageCandidates(rawMainImageCandidates, {
          baseUrl: detailUrl,
          sourceTag: 'ozon_main_gallery_image_candidates',
          sku: productSku,
        }),
        collectOzonVideoCoverHintsFromSource(galleryState, {
          baseUrl: detailUrl,
          sourceTag: 'ozon_webGallery',
          sku: productSku,
        }),
        collectOzonVideoCoverHintsFromSource(detailPayload, {
          baseUrl: detailUrl,
          sourceTag: 'ozon_detail_payload',
          sku: productSku,
        }),
        collectOzonVideoCoverHintsFromSource(modalPayload, {
          baseUrl: detailUrl,
          sourceTag: 'ozon_modal_payload',
          sku: productSku,
        }),
      );
      const rawVideoCandidates = [];
      collectStructuredVideoCandidates(detailPayload, rawVideoCandidates, {
        baseUrl: detailUrl,
        sourceTag: 'ozon_detail_payload',
        requireUploadable: true,
      });
      collectStructuredVideoCandidates(modalPayload, rawVideoCandidates, {
        baseUrl: detailUrl,
        sourceTag: 'ozon_modal_payload',
        requireUploadable: true,
      });
      collectStructuredVideoCandidates(galleryState, rawVideoCandidates, {
        baseUrl: detailUrl,
        sourceTag: 'ozon_gallery_state',
        requireUploadable: true,
      });
      collectStructuredVideoCandidates(schemaProduct, rawVideoCandidates, {
        baseUrl: detailUrl,
        sourceTag: 'ozon_schema_product',
        requireUploadable: true,
      });
      const ozonDomVideoSummary = collectDomVideoCandidates(detailRoot, rawVideoCandidates, {
        baseUrl: detailUrl,
        sourceTag: 'ozon_dom',
        requireUploadable: true,
      });
      const directOzonVideos = dedupeCollectedVideos(rawVideoCandidates, 3);
      result.videos = directOzonVideos;
      result.collect_debug.push({
        type: 'ozon_video_sources_summary',
        details: {
          has_video_player: ozonDomVideoSummary.videoPlayerCount > 0,
          video_player_src: ozonDomVideoSummary.videoPlayerSrc || '',
          video_player_overlay_src_present: ozonDomVideoSummary.videoPlayerOverlaySrcPresent,
          plain_video_count: ozonDomVideoSummary.plainVideoCount,
          blob_video_count: ozonDomVideoSummary.blobVideoCount,
          deduped_video_count: result.videos.length,
        },
      });
      result.collect_debug.push({
        type: 'ozon_video_probe',
        details: {
          video_player_count: ozonDomVideoSummary.videoPlayerCount,
          video_player_src_present: ozonDomVideoSummary.videoPlayerSrcPresent,
          plain_video_count: ozonDomVideoSummary.plainVideoCount,
          blob_video_count: ozonDomVideoSummary.blobVideoCount,
          deduped_video_count: result.videos.length,
          uploadable_filter_enabled: true,
          video_cover_hint_count: ozonInitialVideoCoverHints.length,
        },
      });

      mergeOzonRawParams(result.raw_params, shortRawParams);
      mergeOzonRawParams(result.raw_params, fullRawParams, true);
      mergeOzonRawParams(result.raw_params, stateCharacteristics.params, true);
      const schemaBrand = firstNonEmpty(schemaProduct?.brand?.name, schemaProduct?.brand);
      if (schemaBrand && !result.raw_params['品牌']) {
        result.raw_params['品牌'] = String(schemaBrand);
      }
      if (!result.raw_params['Артикул']) {
        result.raw_params['Артикул'] = productSku;
      }

      const priceCandidates = [
        { source: 'webPrice.cardPrice', value: parseOzonPriceValue(priceState?.cardPrice) },
        { source: 'webPrice.price', value: parseOzonPriceValue(priceState?.price) },
        { source: 'webPrice.originalPrice', value: parseOzonPriceValue(priceState?.originalPrice) },
        { source: 'dom.webPrice.text', value: minPositiveNumber(detailRoot?.querySelector?.('[data-widget="webPrice"]')?.textContent || '') },
      ].filter((item) => typeof item.value === 'number' && Number.isFinite(item.value) && item.value > 0);
      const rawPriceCandidates = priceCandidates.map((item) => item.value);
      const productPriceDisplayRub = rawPriceCandidates.length > 0 ? rawPriceCandidates[0] : 0;
      const productPriceDisplayCny = convertOzonRubToCny(productPriceDisplayRub, ozonRubToCnyRate);
      result.price_display = productPriceDisplayCny ?? 0;
      result.price_after_coupon = null;
      result.source_sku_id = productSku;

      const buildSkusStartedAt = Date.now();
      const {
        skuProps,
        variantPropsBySku,
        variantDetailUrlBySku,
        variantImageCandidatesBySku,
      } = collectOzonAspectDataFromDom(detailRoot, detailUrl);
      result.sku_props = skuProps;

      const detailVariants = extractOzonVariantsFromState(aspectsState);
      const modalVariants = extractOzonVariantsFromState(modalAspectsState);
      const mergedVariants = mergeOzonVariants(detailVariants, modalVariants);
      const selectedMainImageCandidates = Array.isArray(mainImageResult.selectedCandidates) ? mainImageResult.selectedCandidates : [];
      const variantMainGallerySummary = [];
      const galleryEnrichmentTargets = [];
      const skuPriceConversionPreview = [];
      const ozonSizeWeight = extractOzonSizeWeight(result.raw_params);
      const collectedSizeWeight = {
        ...(Number.isFinite(ozonSizeWeight.length_mm) ? { length_mm: ozonSizeWeight.length_mm } : {}),
        ...(Number.isFinite(ozonSizeWeight.width_mm) ? { width_mm: ozonSizeWeight.width_mm } : {}),
        ...(Number.isFinite(ozonSizeWeight.height_mm) ? { height_mm: ozonSizeWeight.height_mm } : {}),
        ...(Number.isFinite(ozonSizeWeight.weight_g) ? { weight_g: ozonSizeWeight.weight_g } : {}),
      };
      const variantGalleryResults = await mapWithConcurrency(
        mergedVariants.filter((variant) => String(variant?.sku || '').trim() && String(variant?.sku || '').trim() !== productSku),
        4,
        async (variant) => collectOzonVariantMainGalleryImages({
          variant,
          detailUrlBySku: variantDetailUrlBySku,
          debugCollector: result.collect_debug,
          currentProductSku: productSku,
          currentMainImages: result.main_images,
          currentSelectedCandidates: selectedMainImageCandidates,
          currentDetailUrl: detailUrl,
          currentRawCandidateCount: rawMainImageCandidates.length,
          entrypointTimeoutMs: 2200,
          detailDocumentTimeoutMs: 1200,
          skipHtmlWhenEntrypointGallery: true,
          skipInspection: true,
        }),
      );
      const variantGalleryBySku = new Map(
        variantGalleryResults
          .filter((item) => item?.sourceSkuId)
          .map((item) => [item.sourceSkuId, item]),
      );
      const ozonVideoCoverHints = mergeOzonVideoCoverHints(
        ozonInitialVideoCoverHints,
        variantGalleryResults.flatMap((item) => Array.isArray(item?.videoCoverHints) ? item.videoCoverHints : []),
      );
      const ozonVideoResolveStartedAt = Date.now();
      const ozonVideoResolution = await resolveOzonVideoFromCoverHints(ozonVideoCoverHints, {
        concurrency: 3,
      });
      timing.resolve_videos_ms = Date.now() - ozonVideoResolveStartedAt;
      result.videos = dedupeCollectedVideos([
        ...directOzonVideos,
        ...ozonVideoResolution.resolvedVideos,
      ], 3);
      result.skus = [];
      result.collect_debug.push({
        type: 'ozon_video_cover_asset_summary',
        details: {
          hint_count: ozonVideoCoverHints.length,
          asset_count: new Set(ozonVideoCoverHints.map((hint) => `${hint.bucket}:${hint.asset_id}`)).size,
          sample_assets: ozonVideoCoverHints.slice(0, 5).map((hint) => ({
            bucket: hint.bucket,
            asset_id: hint.asset_id,
            sku: hint.sku || null,
          })),
        },
      });
      result.collect_debug.push({
        type: 'ozon_video_resolver_summary',
        details: {
          direct_video_count: directOzonVideos.length,
          resolved_from_cover_count: ozonVideoResolution.resolvedVideos.length,
          final_video_count: result.videos.length,
          rejected_count: ozonVideoResolution.rejectedCandidates.length,
          rejected_samples: ozonVideoResolution.rejectedCandidates.slice(0, 3).map((item) => ({
            status: item.status,
            reason: item.reason,
            content_type: item.content_type || '',
            bucket: item.bucket || '',
            asset_id: item.asset_id || '',
          })),
        },
      });
      result.collect_debug.push({
        type: 'ozon_characteristics_state_summary',
        details: {
          state_count: characteristicStates.length,
          matched_rows: stateCharacteristics.matchedRows,
          params_count: Object.keys(stateCharacteristics.params).length,
        },
      });
      result.collect_debug.push({
        type: 'ozon_category_summary',
        details: ozonCategory,
      });
      result.collect_debug.push({
        type: 'ozon_size_weight_summary',
        details: ozonSizeWeight,
      });
      result.collect_debug.push({
        type: 'ozon_price_candidates',
        details: {
          candidates: priceCandidates.map((item, index) => ({
            rank: index + 1,
            source: item.source,
            original_price_rub: roundMoney(item.value, 2),
            converted_price_cny: convertOzonRubToCny(item.value, ozonRubToCnyRate),
            selected: index === 0,
          })),
        },
      });

      for (const variant of mergedVariants) {
        const sourceSkuId = String(variant.sku || '').trim();
        if (!sourceSkuId) continue;
        const aspectImageCandidates = Array.isArray(variantImageCandidatesBySku.get(sourceSkuId))
          ? variantImageCandidatesBySku.get(sourceSkuId)
          : [];
        const variantUrl = buildOzonVariantDetailUrl(variant, variantDetailUrlBySku, detailUrl);
        const prefetchedGallery = sourceSkuId === productSku ? null : variantGalleryBySku.get(sourceSkuId);
        const mainGalleryImages = sourceSkuId === productSku
          ? [...result.main_images]
          : (Array.isArray(prefetchedGallery?.urls) ? prefetchedGallery.urls : []);

        const variantProps = { ...(variantPropsBySku.get(sourceSkuId) || {}) };
        if (Object.keys(variantProps).length === 0 && variant.searchableText) {
          variantProps['规格'] = String(variant.searchableText);
        }

        const priceDisplayRub = variant.cardPrice ?? variant.price ?? productPriceDisplayRub ?? 0;
        const priceDisplay = convertOzonRubToCny(priceDisplayRub, ozonRubToCnyRate);
        const skuImageResolution = await resolveOzonSkuImageCandidate(
          variant,
          selectedMainImageCandidates,
          result.collect_debug,
          ozonImageDiagnostics,
          {
            aspectImageCandidates,
            mainGalleryImages,
            preferredMinWidth: 700,
            preferredMinHeight: 700,
            fallbackMinWidth: 200,
            fallbackMinHeight: 200,
            filterOptions: {
              concurrency: 6,
              timeoutMs: 4000,
            },
          },
        );
        const skuImage = skuImageResolution.candidate?.url || normalizePlatformImageUrl(result.main_images[0]);
        const candidateSource = typeof skuImageResolution.candidate?.source === 'string' ? skuImageResolution.candidate.source : '';

        result.skus.push({
          source_sku_id: sourceSkuId,
          prop_path: variant.searchableText || null,
          variant_props: variantProps,
          price_display: priceDisplay,
          price_after_coupon: null,
          stock: 999,
          in_stock: true,
          sku_image: skuImage ? [skuImage] : (result.main_images[0] ? [result.main_images[0]] : null),
          main_gallery_images: mainGalleryImages,
          ...collectedSizeWeight,
        });
        variantMainGallerySummary.push({
          source_sku_id: sourceSkuId,
          detail_url: variantUrl || '',
          main_gallery_image_count: mainGalleryImages.length,
          collection_mode: sourceSkuId === productSku
            ? 'base_collect_current_sku'
            : (mainGalleryImages.length > 0 ? 'initial_variant_prefetch' : 'background_enrichment_pending'),
          prefetch_error: sourceSkuId === productSku ? '' : (prefetchedGallery?.error || ''),
        });
        if (sourceSkuId !== productSku && variantUrl && mainGalleryImages.length === 0) {
          galleryEnrichmentTargets.push({
            source_sku_id: sourceSkuId,
            variant_url: variantUrl,
            current_sku_image_url: skuImage || '',
            priority: (
              candidateSource === 'main_image_fallback' ||
              candidateSource === 'variant_main_gallery_fallback' ||
              aspectImageCandidates.length === 0
            ) ? 10 : 50,
          });
        }
        skuPriceConversionPreview.push({
          source_sku_id: sourceSkuId,
          original_price_rub: roundMoney(priceDisplayRub, 2),
          converted_price_cny: typeof priceDisplay === 'number' ? priceDisplay : null,
        });
      }

      if (result.skus.length === 0) {
        result.skus = [{
          source_sku_id: productSku,
          prop_path: null,
          variant_props: {},
          price_display: result.price_display > 0 ? result.price_display : null,
          price_after_coupon: null,
          stock: 999,
          in_stock: true,
          sku_image: result.main_images[0] ? [result.main_images[0]] : null,
          main_gallery_images: [...result.main_images],
          ...collectedSizeWeight,
        }];
        if (result.main_images[0]) {
          appendOzonSelectedImageSource(ozonImageDiagnostics, 'sku', {
            source: 'main_image_fallback',
            url: result.main_images[0],
          }, {
            source_sku_id: productSku,
          });
        }
        skuPriceConversionPreview.push({
          source_sku_id: productSku,
          original_price_rub: roundMoney(productPriceDisplayRub, 2),
          converted_price_cny: result.price_display > 0 ? result.price_display : null,
        });
        result.collect_debug.push({
          type: 'ozon_single_sku_fallback',
          details: {
            source_sku_id: productSku,
          },
        });
      }
      result.runtime_metadata = galleryEnrichmentTargets.length > 0
        ? {
          requested_ozon_url: requestedOzonUrl,
          current_product_sku: productSku,
          ozon_gallery_enrichment_targets: galleryEnrichmentTargets,
        }
        : null;

      if (result.skus.length > 0) {
        const skuPrices = result.skus
          .map((sku) => parseNumber(sku.price_display))
          .filter((value) => typeof value === 'number' && Number.isFinite(value) && value > 0);
        if (skuPrices.length > 0) {
          result.price_display = Math.min(...skuPrices);
        }
      }
      timing.build_skus_ms = Date.now() - buildSkusStartedAt;
      timing.scrape_total_ms = Date.now() - scrapeStartedAt;

      result.raw_payload = {
        platform: 'ozon',
        product_sku: productSku,
        page_path: pagePath,
        requested_source_url: requestedOzonUrl,
        current_source_url: currentOzonUrl,
        detail_document_url: detailUrl,
        detail_fetch_mode: timing.detail_fetch_mode,
        detail_document_fetch_ok: detailDocumentFetch.ok,
        detail_document_status: detailDocumentFetch.status,
        detail_document_title: detailDocumentFetch.title,
        timing,
        price_currency: OZON_PRICE_CURRENCY,
        converted_currency: OZON_CONVERTED_CURRENCY,
        exchange_rate: ozonRubToCnyRate,
        original_price_rub: productPriceDisplayRub,
        converted_price_cny: result.price_display,
        price_candidates: priceCandidates.map((item, index) => ({
          rank: index + 1,
          source: item.source,
          original_price_rub: roundMoney(item.value, 2),
          converted_price_cny: convertOzonRubToCny(item.value, ozonRubToCnyRate),
          selected: index === 0,
        })),
        sku_price_conversion_preview: skuPriceConversionPreview.slice(0, 20),
        ozon_category: ozonCategory,
        ozon_size_weight: ozonSizeWeight,
        ozon_video: {
          mango_compatible_hint_collected: ozonVideoCoverHints.length > 0,
          video_cover_hints: ozonVideoCoverHints,
          resolved_videos: result.videos.map((video) => ({
            video_url: video.video_url,
            cover_url: video.cover_url || null,
            source: video.source || 'unknown',
            mime_type: video.mime_type || null,
          })),
          resolver_attempts: [
            {
              strategy: 'deep_payload_direct_video_url',
              sources: ['webGallery', 'detailPayload', 'modalPayload', 'schemaProduct', 'dom'],
              resolved_count: directOzonVideos.length,
            },
            {
              strategy: 'video_cover_hint_collection',
              sources: ['webGallery.videoCover.url', 'gallery image candidates', 'variant galleries'],
              hint_count: ozonVideoCoverHints.length,
            },
            ...ozonVideoResolution.resolverAttempts,
          ],
          rejected_candidates: ozonVideoResolution.rejectedCandidates.slice(0, 50),
        },
        ozon_gallery_enrichment: {
          status: galleryEnrichmentTargets.length > 0 ? 'pending' : 'completed',
          total_variants: result.skus.length,
          completed_variants: result.skus.filter((sku) => Array.isArray(sku.main_gallery_images) && sku.main_gallery_images.length > 0).length,
          failed_variants: 0,
          queued_variants: galleryEnrichmentTargets.length,
          updated_at: new Date().toISOString(),
        },
        variant_main_gallery_collection: variantMainGallerySummary.slice(0, 50),
        widget_state_keys: detailPayload?.widgetStates && typeof detailPayload.widgetStates === 'object'
          ? Object.keys(detailPayload.widgetStates).filter((key) => /^(webProductHeading|webPrice|webGallery|webAspects|webDescription|webCharacteristics|layoutTrackingInfo)/.test(key))
          : [],
        modal_widget_state_keys: modalPayload?.widgetStates && typeof modalPayload.widgetStates === 'object'
          ? Object.keys(modalPayload.widgetStates).filter((key) => /^(webAspectsModal)/.test(key))
          : [],
        short_characteristics_count: Object.keys(shortRawParams).length,
        full_characteristics_count: Object.keys(fullRawParams).length,
        state_characteristics_count: Object.keys(stateCharacteristics.params).length,
        state_characteristics_sources: stateCharacteristics.sources,
        web_description_state_count: descriptionStates.length,
        web_characteristics_state_count: characteristicStates.length,
        detail_variants_count: Array.isArray(detailVariants) ? detailVariants.length : 0,
        modal_variants_count: Array.isArray(modalVariants) ? modalVariants.length : 0,
        merged_variants_count: Array.isArray(mergedVariants) ? mergedVariants.length : 0,
        main_image_candidates_count: rawMainImageCandidates.length,
        description_image_candidates_count: rawDescriptionImageCandidates.length,
        variant_main_gallery_fetch_count: 1 + variantGalleryResults.length,
        variant_main_gallery_pending_count: galleryEnrichmentTargets.length,
        main_images_used_prefilter_fallback: mainImageResult.usedFallback,
        description_images_used_prefilter_fallback: descriptionImageResult.usedFallback,
        main_images_used_low_res_fallback: ozonImageDiagnostics.usedLowResFallback.main,
        description_images_used_low_res_fallback: ozonImageDiagnostics.usedLowResFallback.description,
        sku_images_used_low_res_fallback: ozonImageDiagnostics.usedLowResFallback.sku,
        main_images_used_inspection_fallback: ozonImageDiagnostics.usedInspectionFallback.main,
        description_images_used_inspection_fallback: ozonImageDiagnostics.usedInspectionFallback.description,
        sku_images_used_inspection_fallback: ozonImageDiagnostics.usedInspectionFallback.sku,
        image_count: result.main_images.length,
        description_image_count: result.description_images.length,
        video_count: result.videos.length,
        raw_params_count: Object.keys(result.raw_params).length,
        sku_count: result.skus.length,
        ozon_image_diagnostics: ozonImageDiagnostics,
      };
      result.collect_debug.push({
        type: 'ozon_collection_summary',
        details: {
          source_url: result.source_url,
          sku_count: result.skus.length,
          raw_params_count: Object.keys(result.raw_params).length,
          image_count: result.main_images.length,
          description_image_count: result.description_images.length,
          video_count: result.videos.length,
        },
      });
      result.collect_debug.push({
        type: 'ozon_timing_summary',
        details: timing,
      });
      result.collect_debug.push({
        type: 'ozon_price_conversion_summary',
        details: {
          source_currency: OZON_PRICE_CURRENCY,
          target_currency: OZON_CONVERTED_CURRENCY,
          exchange_rate: ozonRubToCnyRate,
          product_price_rub: productPriceDisplayRub,
          product_price_cny: result.price_display,
          sku_count: result.skus.length,
        },
      });
      result.collect_debug.push({
        type: 'ozon_image_diagnostics_summary',
        details: {
          entrypoint_fetch_ok: ozonImageDiagnostics.entrypointFetchOk,
          filtered_small_count: ozonImageDiagnostics.filteredSmallCount,
          used_low_res_fallback: ozonImageDiagnostics.usedLowResFallback,
          used_inspection_fallback: ozonImageDiagnostics.usedInspectionFallback,
        },
      });

      if (
        !result.source_title ||
        (
          !result.main_images.length &&
          !result.description_images.length &&
          !result.skus.length &&
          Object.keys(result.raw_params).length === 0
        )
      ) {
        result.collect_guard = {
          code: (!detailPayload && !modalPayload && !detailDocumentFetch.ok) ? 'detail_fetch_failed' : 'empty_payload',
          message: (!detailPayload && !modalPayload && !detailDocumentFetch.ok) ? '详情页数据获取失败' : '采集结果为空',
          details: buildOzonCollectGuardDetails({
            requestedUrl: requestedOzonUrl,
            detailDocumentFetch,
            entrypointDetailOk: Boolean(detailPayload),
            entrypointModalOk: Boolean(modalPayload),
            hasEntrypointHeading,
            hasEntrypointGallery,
            hasEntrypointAspects,
          }),
        };
      }

      return result;
    }

    if (result.source_platform === 'pdd') {
      result.sku_price_collection_method = 'pdd_raw_data_v2';

      const goodsId = parsePddGoodsIdFromUrl(requestedSourceUrl || sourceVisitUrl || window.location.href);
      if (!goodsId) {
        throw new Error('无法提取 goods_id');
      }

      result.source_url = buildCanonicalDetailUrl('pdd', goodsId) || result.source_url;

      await waitFor(() => {
        const snapshot = buildPddGoodsSnapshot(readPddGoodsFromRuntime(), {
          goodsId,
          sourceTag: 'raw_data',
        });
        return isCompletePddPayload(snapshot);
      }, 7000);

      const runtimeInfo = readPddGoodsRuntimeInfo();
      const runtimeGoods = runtimeInfo.goods;
      const runtimeSnapshot = runtimeGoods
        ? buildPddGoodsSnapshot(runtimeGoods, {
          goodsId,
          sourceTag: 'raw_data',
        })
        : null;
      let fallbackSnapshot = null;
      let fallbackError = '';

      const shouldUseFallback = !isCompletePddPayload(runtimeSnapshot);

      if (shouldUseFallback) {
        try {
          const fallbackGoods = await fetchPddGoodsFallback(goodsId);
          fallbackSnapshot = buildPddGoodsSnapshot(fallbackGoods, {
            goodsId,
            sourceTag: 'fallback_api',
          });
        } catch (error) {
          fallbackError = typeof error?.message === 'string' ? error.message : 'fallback_failed';
        }
      }

      const domMainImages = collectPddDomImageUrls(
        '.PPuOGFfM img, [class*="goodsBanner"] img, [class*="goodsImg"] img',
        25,
      );
      const domDetailImages = collectPddDomImageUrls(
        '.UhNRiWLO img, [class*="goodsDetails"] img, [class*="goodsDetail"] img',
        40,
      );
      const mergedMainImages = dedupeUrls([
        ...(runtimeSnapshot?.mainImages || []),
        ...(fallbackSnapshot?.mainImages || []),
        ...domMainImages,
      ]).slice(0, 25);
      const mergedDetailImages = dedupeUrls([
        ...(runtimeSnapshot?.detailImages || []),
        ...(fallbackSnapshot?.detailImages || []),
        ...domDetailImages,
      ]).slice(0, 40);
      const mergedVideos = dedupeCollectedVideos([
        ...(runtimeSnapshot?.videos || []),
        ...(fallbackSnapshot?.videos || []),
      ], 3);
      const mergedRawParams = {
        ...(fallbackSnapshot?.rawParams || {}),
        ...(runtimeSnapshot?.rawParams || {}),
      };
      const mergedSkus = (runtimeSnapshot?.skus?.length ? runtimeSnapshot.skus : (fallbackSnapshot?.skus || []))
        .map((sku) => ({
          ...sku,
          sku_image: Array.isArray(sku?.sku_image) && sku.sku_image.length > 0
            ? sku.sku_image
            : (mergedMainImages[0] ? [mergedMainImages[0]] : null),
        }));
      const mergedSkuProps = runtimeSnapshot?.skuProps?.length
        ? runtimeSnapshot.skuProps
        : (fallbackSnapshot?.skuProps || []);
      const priceDisplay = parseNumber(runtimeSnapshot?.priceDisplay) > 0
        ? runtimeSnapshot.priceDisplay
        : (fallbackSnapshot?.priceDisplay ?? runtimeSnapshot?.priceDisplay ?? null);

      const specificPddTitle = [
        runtimeSnapshot?.title,
        fallbackSnapshot?.title,
        normalizeTextContent(document.querySelector('meta[property="og:title"]')?.getAttribute('content')),
        result.source_title,
      ].find((title) => normalizeTextContent(title) && !isGenericPddProductTitle(title));
      result.source_title = normalizeTextContent(specificPddTitle);
      result.main_images = mergedMainImages;
      result.description_images = mergedDetailImages;
      result.videos = mergedVideos;
      result.raw_params = mergedRawParams;
      result.sku_props = mergedSkuProps;
      result.skus = mergedSkus;
      result.price_display = priceDisplay ?? 0;
      result.price_after_coupon = null;
      result.source_sku_id =
        runtimeSnapshot?.sourceSkuId ||
        fallbackSnapshot?.sourceSkuId ||
        result.skus[0]?.source_sku_id ||
        null;
      const missingPddFields = getPddPayloadMissingFields({
        title: result.source_title,
        mainImages: result.main_images,
        skus: result.skus,
        priceDisplay: result.price_display,
      });
      result.raw_payload = {
        platform: 'pdd',
        collection_method: 'pdd_raw_data_v2',
        goods_id: goodsId,
        source_url: result.source_url,
        runtime_path: runtimeInfo.path || null,
        raw_data_ready: Boolean(runtimeGoods),
        raw_data_title: runtimeSnapshot?.title || null,
        fallback_used: Boolean(fallbackSnapshot),
        fallback_error: fallbackError || null,
        dom_image_count: domMainImages.length,
        dom_description_image_count: domDetailImages.length,
        image_count: result.main_images.length,
        description_image_count: result.description_images.length,
        video_count: result.videos.length,
        sku_count: result.skus.length,
        raw_params_count: Object.keys(result.raw_params).length,
        missing_fields: missingPddFields,
        gallery_count: {
          runtime_top: runtimeSnapshot?.topGalleryCount ?? 0,
          runtime_detail: runtimeSnapshot?.detailGalleryCount ?? 0,
          runtime_video: runtimeSnapshot?.videoGalleryCount ?? 0,
          fallback_top: fallbackSnapshot?.topGalleryCount ?? 0,
          fallback_detail: fallbackSnapshot?.detailGalleryCount ?? 0,
          fallback_video: fallbackSnapshot?.videoGalleryCount ?? 0,
        },
      };
      result.collect_debug.push({
        type: 'pdd_collection_summary',
        details: {
          goods_id: goodsId,
          method: 'pdd_raw_data_v2',
          runtime_path: runtimeInfo.path || null,
          raw_data_ready: Boolean(runtimeGoods),
          fallback_used: Boolean(fallbackSnapshot),
          fallback_error: fallbackError || null,
          title_ready: Boolean(result.source_title) && !isGenericPddProductTitle(result.source_title),
          price_ready: parseNumber(result.price_display) > 0 || result.skus.some((sku) => parseNumber(sku?.price_display) > 0),
          sku_count: result.skus.length,
          image_count: result.main_images.length,
          description_image_count: result.description_images.length,
          raw_params_count: Object.keys(result.raw_params).length,
          missing_fields: missingPddFields,
        },
      });

      if (missingPddFields.length > 0) {
        const missingPddUser = !runtimeGoods && fallbackError === 'pdd_user_id_missing';
        result.collect_guard = {
          code: missingPddUser ? 'site_login_required' : 'pdd_incomplete_payload',
          message: missingPddUser ? '请先登录拼多多' : '拼多多商品数据未加载完整，请刷新页面后重试',
          details: {
            goods_id: goodsId,
            raw_data_ready: Boolean(runtimeGoods),
            runtime_path: runtimeInfo.path || null,
            fallback_used: Boolean(fallbackSnapshot),
            fallback_error: fallbackError || null,
            method: 'pdd_raw_data_v2',
            missing_fields: missingPddFields,
          },
        };
      }

      return result;
    }

    if (result.source_platform === 'taobao' || result.source_platform === 'tmall') {
      result.sku_price_collection_method = 'mtop_h5_direct_v1';

      await waitFor(() => document.readyState === 'complete', 5000);

      const itemId = parseItemIdFromUrl(requestedSourceUrl) || parseItemIdFromUrl(sourceVisitUrl) || parseItemIdFromUrl(window.location.href);
      if (!itemId) {
        throw new Error('无法提取商品ID');
      }

      const token = extractMtopToken();
      if (!token) {
        if (applyTbTmallUrlParamFallback(result, {
          sourceUrl: requestedSourceUrl,
          visitUrl: sourceVisitUrl,
          reason: 'missing_mtop_token',
        })) {
          return result;
        }
        throw new Error('无法获取 _m_h5_tk，请先登录淘宝/天猫');
      }

      const { host, dataUrl, detailUrl } = buildTbTmallApiRequest(result.source_platform, itemId, token);
      const [detailResponse, descResponse] = await Promise.all([
        fetch(dataUrl, { credentials: 'include' }),
        fetch(detailUrl, { credentials: 'include' }),
      ]);

      const detailResult = await detailResponse.json();
      const descResult = await descResponse.json();

      const detailValidation = validateTbTmallDetailResult(detailResult);
      if (!detailResponse.ok || !detailValidation.ok) {
        const retMessage = detailResponse.ok ? detailValidation.reason : `HTTP_${detailResponse.status}`;
        if (applyTbTmallUrlParamFallback(result, {
          sourceUrl: requestedSourceUrl,
          visitUrl: sourceVisitUrl,
          reason: `detail_api_failed:${retMessage || 'unknown_error'}`,
        })) {
          return result;
        }
        throw new Error(`详情接口请求失败: ${retMessage || 'unknown_error'}`);
      }

      const item = detailResult.data.item || {};
      const skuCore = detailResult.data.skuCore || {};
      const skuBase = detailResult.data.skuBase || {};
      const urlParamFallback = extractTbTmallUrlParamFallback(requestedSourceUrl, sourceVisitUrl);
      const rawMainImages = [];
      collectImageUrls(item?.images, rawMainImages);
      urlParamFallback.imageUrls.forEach((url) => rawMainImages.push(url));

      const filteredMainUrls = preFilterMainImages(rawMainImages, result.collect_debug).slice(0, 25);
      const mainImageFilterResult = await filterImagesBySize(filteredMainUrls, 200, 200, 7680, 4320);
      result.main_images = mainImageFilterResult.valid;
      if (mainImageFilterResult.filtered.length > 0) {
        result.collect_debug.push({
          type: 'main_images_filtered',
          count: mainImageFilterResult.filtered.length,
          details: mainImageFilterResult.filtered,
        });
      }

      const description = extractTbTmallDescription(descResult);
      const filteredDescUrls = preFilterDescriptionImages(description.images, result.collect_debug);
      const descImageFilterResult = await filterImagesBySize(filteredDescUrls, 200, 200, 7680, 4320);
      result.description_images = descImageFilterResult.valid;
      if (descImageFilterResult.filtered.length > 0) {
        result.collect_debug.push({
          type: 'description_images_filtered',
          count: descImageFilterResult.filtered.length,
          details: descImageFilterResult.filtered,
        });
      }

      const rawVideoCandidates = [];
      const tbTmallApiVideoSource = `${result.source_platform}_api_item_videos`;
      collectTbTmallApiVideoCandidates(item, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: tbTmallApiVideoSource,
      });
      collectStructuredVideoCandidates(detailResult, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: `${result.source_platform}_detail`,
      });
      collectStructuredVideoCandidates(item, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: `${result.source_platform}_item`,
      });
      collectStructuredVideoCandidates(skuCore, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: `${result.source_platform}_sku_core`,
      });
      collectStructuredVideoCandidates(skuBase, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: `${result.source_platform}_sku_base`,
      });

      const apiVideoCandidateCount = rawVideoCandidates.filter(
        (item) => normalizeTextContent(item?.source || '') === tbTmallApiVideoSource
      ).length;
      const shouldWaitForTbTmallDomVideo = rawVideoCandidates.length === 0;
      const tbTmallVideoProbeBefore = getTbTmallVideoProbe(document);
      let tbTmallVideoDomReady = false;
      if (shouldWaitForTbTmallDomVideo) {
        tbTmallVideoDomReady = await waitFor(() => {
          const probe = getTbTmallVideoProbe(document);
          return probe.videoxSrcPresent || probe.hasVideoxVideoEl || probe.plainVideoCount > 0;
        }, 2500);
      }
      const tbTmallVideoProbeAfter = getTbTmallVideoProbe(document);
      if (shouldWaitForTbTmallDomVideo && !tbTmallVideoDomReady) {
        result.collect_debug.push({
          type: 'video_dom_not_ready',
          details: {
            platform: result.source_platform,
            wait_timeout_ms: 2500,
            ready_state: tbTmallVideoProbeAfter.readyState,
            has_main_pic_video_el: tbTmallVideoProbeAfter.hasMainPicVideoEl,
            has_videox_video_el: tbTmallVideoProbeAfter.hasVideoxVideoEl,
            video_dom_count: tbTmallVideoProbeAfter.plainVideoCount,
          },
        });
      }

      const tbTmallDomVideoSummary = collectDomVideoCandidates(document, rawVideoCandidates, {
        baseUrl: result.source_url || window.location.href,
        sourceTag: `${result.source_platform}_dom`,
      });
      result.videos = dedupeCollectedVideos(rawVideoCandidates, 3);
      const apiDedupedVideoCount = result.videos.filter(
        (item) => normalizeTextContent(item?.source || '') === tbTmallApiVideoSource
      ).length;
      const usedDomFallback = apiDedupedVideoCount === 0 && result.videos.some((item) => {
        const source = normalizeTextContent(item?.source || '');
        return source.startsWith(`${result.source_platform}_dom`);
      });
      result.collect_debug.push({
        type: 'tb_tmall_video_api_summary',
        details: {
          api_video_count: apiVideoCandidateCount,
          api_primary_video_present: apiVideoCandidateCount > 0,
          api_deduped_video_count: apiDedupedVideoCount,
          dom_wait_skipped: !shouldWaitForTbTmallDomVideo,
          used_dom_fallback: usedDomFallback,
        },
      });
      result.collect_debug.push({
        type: 'tb_tmall_video_probe',
        details: {
          api_video_count: apiVideoCandidateCount,
          api_deduped_video_count: apiDedupedVideoCount,
          dom_wait_skipped: !shouldWaitForTbTmallDomVideo,
          used_dom_fallback: usedDomFallback,
          wait_ready: tbTmallVideoDomReady,
          before: {
            ready_state: tbTmallVideoProbeBefore.readyState,
            has_main_pic_video_el: tbTmallVideoProbeBefore.hasMainPicVideoEl,
            has_videox_video_el: tbTmallVideoProbeBefore.hasVideoxVideoEl,
            videox_src_present: tbTmallVideoProbeBefore.videoxSrcPresent,
            plain_video_count: tbTmallVideoProbeBefore.plainVideoCount,
          },
          after: {
            ready_state: tbTmallVideoProbeAfter.readyState,
            has_main_pic_video_el: tbTmallVideoProbeAfter.hasMainPicVideoEl,
            has_videox_video_el: tbTmallVideoProbeAfter.hasVideoxVideoEl,
            videox_src_present: tbTmallVideoProbeAfter.videoxSrcPresent,
            plain_video_count: tbTmallVideoProbeAfter.plainVideoCount,
          },
          dom_summary: {
            plain_video_count: tbTmallDomVideoSummary.plainVideoCount,
            blob_video_count: tbTmallDomVideoSummary.blobVideoCount,
          },
          deduped_video_count: result.videos.length,
        },
      });

      const attributes = extractTbTmallAttributes(result.source_platform, detailResult);
      attributes.forEach((item) => {
        if (item?.name && item?.value) {
          result.raw_params[item.name] = item.value;
        }
      });

      result.source_url = buildCanonicalDetailUrl(result.source_platform, itemId) || result.source_url;
      result.source_title = firstNonEmpty(
        item?.title,
        urlParamFallback.title,
        document.querySelector('h1')?.innerText,
        result.source_title
      ) || result.source_title;

      const valueLookup = {};
      const skuProps = Array.isArray(skuBase?.props) ? skuBase.props : [];
      result.sku_props = skuProps.map((prop, propIndex) => {
        const pid = String(firstNonEmpty(prop?.pid, prop?.id, propIndex) || '').trim();
        const values = Array.isArray(prop?.values) ? prop.values : [];
        valueLookup[pid] = {};
        values.forEach((value, valueIndex) => {
          const vid = String(firstNonEmpty(value?.vid, value?.id, valueIndex) || '').trim();
          if (!vid) return;
          valueLookup[pid][vid] = {
            name: firstNonEmpty(value?.name, value?.value, value?.text, ''),
            image: normalizePlatformImageUrl(firstNonEmpty(value?.image, value?.img, value?.imageUrl, value?.imageUrlHttps, value?.miniImageUrl)),
          };
        });
        return {
          label: firstNonEmpty(prop?.name, prop?.propName, prop?.label, '规格'),
          values: values
            .map((value) => ({ name: firstNonEmpty(value?.name, value?.value, value?.text, '') }))
            .filter((value) => value.name),
        };
      }).filter((prop) => Array.isArray(prop.values) && prop.values.length > 0);

      const skuList = Array.isArray(skuBase?.skus) ? skuBase.skus : [];
      const seenSkuIds = new Set();
      skuList.forEach((sku, index) => {
        const sourceSkuId = String(firstNonEmpty(sku?.skuId, sku?.id, `sku_${index}`) || '').trim();
        if (!sourceSkuId || seenSkuIds.has(sourceSkuId)) return;
        seenSkuIds.add(sourceSkuId);

        const propPath = firstNonEmpty(sku?.propPath, sku?.path, sku?.specId) || null;
        const variantProps = {};
        let skuImageUrl = null;
        String(propPath || '')
          .split(';')
          .filter(Boolean)
          .forEach((token) => {
            const [pid, vid] = token.split(':');
            const propMeta = valueLookup?.[pid]?.[vid];
            const propConfig = skuProps.find((prop, propIndex) => String(firstNonEmpty(prop?.pid, prop?.id, propIndex) || '').trim() === String(pid).trim());
            const propLabel = firstNonEmpty(propConfig?.name, propConfig?.propName, propConfig?.label, pid);
            const propValue = firstNonEmpty(propMeta?.name, vid);
            if (propLabel && propValue) variantProps[propLabel] = propValue;
            if (!skuImageUrl && propMeta?.image) skuImageUrl = propMeta.image;
          });

        const priceInfo = skuCore?.sku2info?.[sourceSkuId]?.price || {};
        const priceDisplay = parseNumber(firstNonEmpty(priceInfo?.priceText, priceInfo?.price, priceInfo?.text));
        const selectedUrlSkuImage = sourceSkuId === urlParamFallback.skuId
          ? urlParamFallback.imageUrls[0]
          : '';
        result.skus.push({
          source_sku_id: sourceSkuId,
          prop_path: propPath,
          variant_props: variantProps,
          price_display: priceDisplay ?? 0,
          price_after_coupon: null,
          stock: 999,
          in_stock: true,
          sku_image: selectedUrlSkuImage
            ? [selectedUrlSkuImage]
            : (skuImageUrl ? [skuImageUrl] : (result.main_images[0] ? [result.main_images[0]] : null)),
        });
      });

      if (result.main_images.length === 0) {
        throw new Error('详情接口未返回可用商品图片');
      }

      if (result.skus.length === 0) {
        const fallbackSkuId = urlParamFallback.skuId || `simple_${itemId}`;
        const fallbackPrice = urlParamFallback.price ?? extractTbTmallPriceFallback();
        result.skus = [{
          source_sku_id: fallbackSkuId,
          prop_path: null,
          variant_props: {},
          price_display: fallbackPrice,
          price_after_coupon: null,
          stock: 999,
          in_stock: true,
          sku_image: result.main_images[0] ? [result.main_images[0]] : null,
        }];
        result.collect_debug.push({
          type: 'single_sku_fallback_created',
          reason: 'api_skus_empty',
          source_sku_id: fallbackSkuId,
        });
      }

      const skuPrices = result.skus
        .map((sku) => parseNumber(sku.price_display))
        .filter((price) => typeof price === 'number' && Number.isFinite(price));
      result.price_display = skuPrices.length > 0
        ? Math.min(...skuPrices)
        : (urlParamFallback.price ?? extractTbTmallPriceFallback());
      result.price_after_coupon = null;
      result.source_sku_id = result.skus[0]?.source_sku_id || null;
      result.raw_payload = {
        platform: result.source_platform,
        item_id: itemId,
        api_host: host,
        requested_platform: injectedRequestedPlatform || null,
        resolved_platform: result.source_platform,
        requested_url: requestedUrl || null,
        final_url: injectedFinalUrl || sourceVisitUrl,
        url_sku_id: urlParamFallback.skuId || null,
        url_pic_path_count: urlParamFallback.imageUrls.length,
        detail_ret: Array.isArray(detailResult?.ret) ? detailResult.ret : [],
        desc_ret: Array.isArray(descResult?.ret) ? descResult.ret : [],
        has_description_text: Boolean(description.text),
        item_title: item?.title || null,
        image_count: result.main_images.length,
        description_image_count: result.description_images.length,
        video_count: result.videos.length,
      };
      result.collect_debug.push({
        type: 'tb_tmall_direct_collection_summary',
        details: {
          api_host: host,
          requested_platform: injectedRequestedPlatform || null,
          resolved_platform: result.source_platform,
          item_id: itemId,
          sku_count: result.skus.length,
          main_image_count: result.main_images.length,
          sku_image_count: result.skus.reduce(
            (sum, sku) => sum + (Array.isArray(sku?.sku_image) ? sku.sku_image.length : 0),
            0,
          ),
          detail_image_count: result.description_images.length,
          raw_params_count: Object.keys(result.raw_params).length,
        },
      });

      return result;
    }

  } catch (e) {
    const errorMessage =
      typeof e?.message === 'string' && e.message.trim()
        ? e.message.trim()
        : '采集逻辑异常';
    console.error("采集逻辑异常:", e);
    result.collect_guard = {
      code: 'runtime_error',
      message: errorMessage,
    };
    result.collect_debug.push({
      type: 'runtime_error',
      details: {
        name: typeof e?.name === 'string' ? e.name : null,
        message: errorMessage,
      },
    });
  }

  return result;
}

// ==================== 标签页清理 ====================

chrome.runtime.onSuspend.addListener(() => {
    activeTabs.forEach(async (_, tabId) => {
        try {
            await chrome.tabs.remove(tabId);
        } catch (err) {}
    });
    activeTabs.clear();
});

chrome.tabs.onRemoved.addListener((tabId) => {
    void ozonSellerTabManager.handleRemoved(tabId);
    if (activeTabs.has(tabId)) {
        activeTabs.delete(tabId);
    }

    void (async () => {
      const session = await getCollectSessionByDetailTabId(tabId);
      if (!session || isCollectSessionTerminalStatus(session.status)) {
        return;
      }

      await updateCollectSession(session.sessionId, {
        status: 'cancelled',
        phase: 'tab_closed',
        queuePosition: null,
        errorCode: 'worker_tab_closed',
        errorMessage: '采集页面已关闭',
      });
    })().catch(() => {});
});

void processOzonGalleryEnrichmentQueue();

async function runWbHotQuerySync(runId, token, { baseUrl }) {
  const endpoint = `${baseUrl}/api/admin/hot-queries/runs/${encodeURIComponent(runId)}/report`;
  const controller = new AbortController();
  activeWbHotQueryController = controller;
  const errorFor = (code, message, stage, retryable = true, status = 0) => Object.assign(new Error(message), { code, stage, retryable, status });
  // 只把非空字符串当作 WB 业务错误码，浏览器原生异常的数字码走网络错误分支。
  const readErrorCode = (error) => typeof error?.code === 'string' ? error.code.trim() : '';
  let tabId;
  let ownsTab = false;
  let uploadAttempted = false;
  let stage = 'opening_wb_page';
  let state;
  let reportType;
  let refreshed = false;
  let lastProgressAt = 0;
  let lastStep = '';
  const isWbPage = (url) => {
    try { const parsed = new URL(url); return parsed.origin === 'https://seller.wildberries.cn' && parsed.pathname.startsWith('/search-analytics/'); } catch (_) { return false; }
  };
  const assertRunning = () => {
    if (isHotQuerySyncAbortRequested(runId)) controller.abort(errorFor('wb_cancelled', '任务已停止', stage));
    controller.signal.throwIfAborted();
  };
  const wait = async (ms) => {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) { assertRunning(); await new Promise((resolve) => setTimeout(resolve, Math.min(1000, deadline - Date.now()))); }
    assertRunning();
  };
  const release = () => releaseWbHotQueryPage(tabId);
  const removed = (id) => { if (id === tabId) controller.abort(errorFor('wb_page_closed', 'WB 页面已关闭，请重新打开搜索分析后继续当前任务', stage)); };
  const updated = (id, info) => {
    if (id === tabId && info.url && info.url !== 'about:blank' && !isWbPage(info.url)) {
      controller.abort(errorFor('wb_page_navigated', 'WB 页面已离开搜索分析，请重新打开该页面后继续当前任务', stage));
      void release();
    }
  };
  const server = async (body, recovering = false, url = endpoint) => {
    let requestUrl = url;
    if (body instanceof Blob) {
      const digest = await crypto.subtle.digest('SHA-256', await body.arrayBuffer());
      requestUrl += `?size=${body.size}&sha256=${Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('')}`;
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(requestUrl, {
        method: body ? 'POST' : 'GET',
        headers: await buildExtensionRequestHeaders({ Authorization: `Bearer ${token}`, ...(body instanceof Blob ? { 'Content-Type': 'application/zip' } : body ? { 'Content-Type': 'application/json' } : {}) }),
        ...(body ? { body: body instanceof Blob ? body : JSON.stringify(body) } : {}),
        signal: recovering ? AbortSignal.timeout(30000) : AbortSignal.any([controller.signal, AbortSignal.timeout(body instanceof Blob ? 120000 : 30000)]),
      });
      await syncRuntimeHeadersFromResponse(response);
      if (attempt === 0 && [401, 403].includes(response.status)) {
        const auth = await recoverPluginSessionAfterAuthFailure(baseUrl, { openAuthTab: true });
        if (auth.ok && auth.accessToken) { token = auth.accessToken; continue; }
      }
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success) throw errorFor('wb_handoff_failed', result?.error || `GoldMiner 报表交接失败（${response.status}）`, stage, response.status !== 400, response.status);
      return result.data;
    }
  };
  const bounded = (promise, ms) => {
    let timer;
    let abort;
    return new Promise((resolve, reject) => {
      abort = () => reject(controller.signal.reason || errorFor('wb_cancelled', '任务已停止', stage));
      timer = setTimeout(() => reject(errorFor('wb_request_timeout', 'WB 页面响应超时，请继续当前任务', stage)), ms);
      controller.signal.addEventListener('abort', abort, { once: true });
      Promise.resolve(promise).then(resolve, reject);
    }).finally(() => { clearTimeout(timer); controller.signal.removeEventListener('abort', abort); });
  };
  const invoke = async (action, input = {}) => {
    assertRunning();
    try {
      const [result] = await bounded(chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: async (action, input) => {
        if (!window.__goldminerWbHotQueries) return { ok: false, error: { code: 'wb_adapter_missing', message: 'WB 页面适配器尚未加载', stage: 'ready', retryable: true } };
        try { return { ok: true, value: await window.__goldminerWbHotQueries(action, input) }; }
        catch (error) {
          const code = typeof error?.code === 'string' ? error.code : '';
          return { ok: false, error: { message: error?.message, code, stage: error?.stage, status: error?.status, retryable: error?.retryable } };
        }
      }, args: [action, { ...input, reportType }] }), input.timeoutMs || (action === 'download' ? 125000 : 35000));
      assertRunning();
      if (!result?.result?.ok) {
        const error = result?.result?.error;
        throw errorFor(readErrorCode(error) || 'wb_adapter_unavailable', error?.message || 'WB 页面无法响应，请重新打开搜索分析后继续', error?.stage || stage, error?.retryable !== false, error?.status || 0);
      }
      return result.result.value;
    } catch (error) {
      if (readErrorCode(error)) throw error;
      throw errorFor('wb_adapter_unavailable', 'WB 页面通信中断，请重新打开搜索分析后继续当前任务', stage);
    }
  };
  const progress = async (step, value, force = false) => {
    if (!force && step === lastStep && Date.now() - lastProgressAt < 30000) return;
    const result = await server({ status: step === 'uploading_wb_report' ? 'uploading_payload' : 'collecting', current_step: step, progress: value, error_message: null }, false, endpoint.replace(/report$/, 'progress'));
    if (result?.accepted === false) throw errorFor('wb_task_not_accepting', '任务已停止或已交给后台处理', step, false);
    lastStep = step; lastProgressAt = Date.now();
  };
  try {
    assertRunning();
    state = await server();
    if (!['pending_extension', 'collecting', 'uploading_payload'].includes(state.status)) return;
    // 有旧报表身份的任务只查询原高级报表；尚未创建的任务使用普通周报。
    reportType = state.metadata?.report_type || (state.metadata?.report_id ? 'SEARCH_ANALYSIS_PREMIUM_REPORT' : 'SEARCH_ANALYSIS_REPORT');
    if (!['SEARCH_ANALYSIS_REPORT', 'SEARCH_ANALYSIS_PREMIUM_REPORT'].includes(reportType)) throw errorFor('wb_report_type_invalid', 'WB 报表类型无效，请重新读取任务', stage, false);
    const tabs = await chrome.tabs.query({ url: 'https://seller.wildberries.cn/search-analytics/*' });
    const existing = tabs.find((tab) => tab.active) || tabs[0];
    const tab = existing || await chrome.tabs.create({ url: 'https://seller.wildberries.cn/search-analytics/popular-search-queries/main', active: false });
    ownsTab = !existing; tabId = tab.id;
    activeHotQueryWorkerTabId = tabId; activeHotQueryShouldCloseWorkerTab = ownsTab;
    chrome.tabs.onRemoved.addListener(removed); chrome.tabs.onUpdated.addListener(updated);
    await progress(stage, 5);
    const readyDeadline = Date.now() + 60000;
    let readiness;
    let pageLoaded = false;
    while (Date.now() < readyDeadline) {
      assertRunning();
      const current = await chrome.tabs.get(tabId).catch(() => null);
      if (!current) throw errorFor('wb_page_closed', 'WB 页面已关闭，请重新打开后继续当前任务', 'ready');
      if (current.url && current.url !== 'about:blank' && !isWbPage(current.url)) throw errorFor('wb_page_navigated', 'WB 页面未处于搜索分析，请登录并打开搜索分析后继续', 'ready');
      pageLoaded = current.status === 'complete';
      if (!pageLoaded) {
        await waitForTabComplete(tabId, { timeoutMs: Math.max(1, Math.min(1000, readyDeadline - Date.now())), throwOnTimeout: false, phase: 'wb_hot_query_ready' });
        continue;
      }
      readiness = await invoke('ready', { timeoutMs: Math.max(1, readyDeadline - Date.now()) }).catch((error) => { if (!['wb_adapter_missing', 'wb_adapter_unavailable'].includes(error.code)) throw error; return null; });
      if (readiness?.protocolVersion === 4 && readiness.ready) break;
      // 站内跳转后刷新一次来加载适配器；只有确认仍在搜索分析页才刷新。
      if (!refreshed && isWbPage(current.url)) { refreshed = true; await chrome.tabs.reload(tabId); }
      await wait(Math.min(1000, Math.max(0, readyDeadline - Date.now())));
    }
    if (!pageLoaded) throw errorFor('wb_page_load_timeout', 'WB 页面加载超时，请检查网络并打开搜索分析后继续当前任务', 'ready');
    if (!readiness) throw errorFor('wb_adapter_missing', 'WB 页面适配器未就绪，已刷新一次；请重新打开搜索分析后继续当前任务', 'ready');
    if (readiness.protocolVersion !== 4) throw errorFor('wb_protocol_outdated', 'WB 页面协议不兼容（需要 v4），已刷新一次；请确认插件为 2.61 或更新版本并重新打开页面', 'ready');
    if (!readiness.ready) throw errorFor('wb_session_missing', '未取得 WB 页面会话，已刷新一次；请确认搜索分析已显示数据后继续当前任务', 'ready');
    // A captured request is not proof of access; confirm with a real read and reuse it.
    stage = 'waiting_wb_report';
    let downloads = await invoke('list', { timeoutMs: Math.max(1, readyDeadline - Date.now()) });
    let reportId = state.metadata?.report_id;
    if (!reportId) {
      reportId = crypto.randomUUID();
      await server({ report_id: reportId });
      // 保存身份后重新核对服务端类型，避免并发恢复时创建另一种报表。
      const persisted = await server();
      // 取消或后台交接已先完成时停止创建，保留原任务终态。
      if (!['pending_extension', 'collecting', 'uploading_payload'].includes(persisted.status)) return;
      if (persisted.metadata?.report_id !== reportId || persisted.metadata?.report_type !== reportType) throw errorFor('wb_report_identity_changed', 'WB 报表身份已变化，请继续原任务', stage, false);
      try { await invoke('create', { id: reportId, runId }); }
      catch (error) {
        if (error.status && error.status < 500) throw error;
        // Unknown creation outcome: only look up this saved ID, never submit twice.
      }
      downloads = null;
    }
    const deadline = Date.now() + 10 * 60 * 1000;
    let report;
    let interval = 5000;
    while (Date.now() < deadline) {
      assertRunning();
      downloads = downloads || await invoke('list', { timeoutMs: Math.max(1, Math.min(30000, deadline - Date.now())) });
      report = downloads.find((item) => item.id === reportId);
      if (report?.status === 'SUCCESS') break;
      if (report && ['FAILED', 'ERROR'].includes(report.status)) throw errorFor('wb_report_failed', 'WB 官方报表生成失败，可重新发起更新；原词库继续生效', stage, false);
      await progress(stage, 12);
      await wait(Math.min(interval, Math.max(0, deadline - Date.now())));
      interval = Math.min(interval * 2, 20000); downloads = null;
    }
    if (report?.status !== 'SUCCESS') throw errorFor('wb_report_timeout', 'WB 报表等待超过 10 分钟，可稍后继续查询原报表；原词库继续生效', stage);
    await server({ report_id: reportId, start_date: report.startDate, end_date: report.endDate });
    stage = 'downloading_wb_report'; await progress(stage, 20);
    const { size } = await invoke('download', { id: reportId });
    const chunks = [];
    for (let offset = 0; offset < size; offset += 262144) {
      const chunk = atob(await invoke('chunk', { offset }));
      chunks.push(Uint8Array.from(chunk, (c) => c.charCodeAt(0)));
    }
    await release();
    stage = 'uploading_wb_report'; await progress(stage, 25);
    const file = new Blob(chunks, { type: 'application/zip' });
    if (file.size !== size) throw errorFor('wb_file_incomplete', 'WB 报表传输不完整，请继续当前任务重新下载', stage);
    assertRunning(); uploadAttempted = true;
    await server(file);
  } catch (error) {
    if (uploadAttempted) {
      const current = await server(undefined, true).catch(() => null);
      if (!current || !['pending_extension', 'collecting', 'uploading_payload'].includes(current.status)) return;
    }
    if (!isHotQuerySyncAbortRequested(runId)) {
      const recoverable = error?.retryable !== false;
      // 服务端交接也带有超时信号，诊断沿用 WB 的超时码和继续入口。
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      const code = timedOut ? 'wb_request_timeout' : readErrorCode(error);
      await server({
        status: recoverable ? (uploadAttempted ? 'uploading_payload' : 'collecting') : 'failed',
        current_step: recoverable ? 'wb_waiting_resume' : 'wb_report_failed',
        error_message: timedOut ? 'WB 请求超时，请稍后继续当前任务'
          : code ? error.message : 'WB 更新暂时中断，请检查网络后继续当前任务',
        metadata: { wb_diagnostic: { code: code || 'wb_network_error', stage: String(error?.stage || stage), http_status: Number(error?.status) || 0, retryable: recoverable, refreshed, protocol_version: 4 } },
      }, true, endpoint.replace(/report$/, 'progress')).catch(() => {});
    }
  } finally {
    controller.abort();
    if (activeWbHotQueryController === controller) activeWbHotQueryController = null;
    chrome.tabs.onRemoved.removeListener(removed); chrome.tabs.onUpdated.removeListener(updated);
    if (tabId) await release();
    if (tabId && ownsTab) await closeTabSafely(tabId);
    if (activeHotQuerySyncRunId === runId) { activeHotQuerySyncRunId = null; activeHotQueryWorkerTabId = null; activeHotQueryAbortRequested = false; activeHotQueryShouldCloseWorkerTab = false; }
  }
}
