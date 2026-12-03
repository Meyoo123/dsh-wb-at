const GOLDMINER_LOGO_URL = chrome.runtime.getURL("assets/icon-128.png");
const OZON_MARKETPLACE_ICON_URL = chrome.runtime.getURL("assets/platform-ozon.png");
const WILDBERRIES_MARKETPLACE_ICON_URL = chrome.runtime.getURL("assets/platform-wildberries.png");
const MARKETPLACE_PLATFORMS = ["ozon", "wildberries"];
const COLLECTION_TARGET_CONFIGS = [
  { marketplaceTarget: "ozon", label: "OZON", iconUrls: [OZON_MARKETPLACE_ICON_URL] },
  { marketplaceTarget: "wildberries", label: "WB", iconUrls: [WILDBERRIES_MARKETPLACE_ICON_URL] },
  { marketplaceTarget: "both", label: "OZON和WB", iconUrls: [OZON_MARKETPLACE_ICON_URL, WILDBERRIES_MARKETPLACE_ICON_URL] },
];
const ROOT_ID = "fbs-miner-root";
const FAB_POSITION_KEY = "fbs_miner_fab_position_v1";
const DOM_REFRESH_DELAY_MS = 160;
const STATE_REFRESH_TTL_MS = 12_000;
const DETAIL_PANEL_COLLECT_KEY = "__detail_collect__";
const OZON_METRICS_FAST_LIMIT = 12;
const OZON_METRICS_FETCH_DEBOUNCE_MS = 250;
const OZON_METRICS_VIEWPORT_MARGIN = "300px 0px";
const OZON_METRICS_CACHE_TTL_MS = 10 * 60 * 1000;
const OZON_METRICS_STORAGE_KEY = "goldminer_ozon_metrics_cache_v2";
const WILDBERRIES_METRICS_BATCH_LIMIT = 40;
const WILDBERRIES_METRICS_FETCH_COALESCE_MS = 50;
const WILDBERRIES_METRICS_VIEWPORT_MARGIN = "300px 0px";
const WILDBERRIES_METRICS_CACHE_TTL_MS = 10 * 60 * 1000;
const WILDBERRIES_METRICS_FAILURE_TTL_MS = 60 * 1000;
const WILDBERRIES_METRICS_STORAGE_KEY = "goldminer_wb_metrics_cache_v1";
const WILDBERRIES_METRICS_CACHE_LIMIT = 300;
const WILDBERRIES_DUPLICATES_CONCURRENCY = 3;
const WILDBERRIES_DUPLICATES_TIMEOUT_MS = 10_000;
const WILDBERRIES_DUPLICATES_MAX_PAGES = 20;
const RESALE_MONITOR_WEB_PRICE_CACHE_TTL_MS = 10 * 60 * 1000;
const RESALE_MONITOR_WEB_PRICE_STORAGE_KEY = "goldminer_resale_monitor_web_price_cache_v2";
const RESALE_MONITOR_WEB_PRICE_CACHE_LIMIT = 500;
const RESALE_MONITOR_WEB_PRICE_CONCURRENCY = 3;
const RESALE_MONITOR_WEB_PRICE_SKU_LIMIT = 200;
const RESALE_MONITOR_WEB_PRICE_REQUEST_TIMEOUT_MS = 10_000;
const RESALE_MONITOR_WEB_PRICE_TOTAL_BUDGET_MS = 4 * 60 * 1000;
const RESALE_MONITOR_OTHER_OFFERS_REQUEST_TIMEOUT_MS = 20_000;
const OZON_DETAIL_METRICS_ROOT_ID = "goldminer-ozon-detail-metrics";
const PDD_LIVE_CARD_CONTAINER_ATTR = "data-goldminer-pdd-container-marker";
const PDD_LIVE_CARD_CLICK_ATTR = "data-goldminer-pdd-click-marker";
const PDD_LIST_RECORD_CACHE = {
  href: "",
  source: null,
  records: [],
};
const OZON_METRIC_FIELDS = [
  { id: "category", label: "类目" },
  { id: "rfbs_rate", label: "rFBS佣金" },
  { id: "fbp_rate", label: "FBP佣金" },
  { id: "sku", label: "SKU" },
  { id: "brand", label: "品牌" },
  { id: "soldCount", label: "月销量" },
  { id: "soldSum", label: "月销售额" },
  { id: "salesDynamics", label: "月周转动态" },
  { id: "drr", label: "广告费占比" },
  { id: "daysInPromo", label: "参与促销天数" },
  { id: "discount", label: "促销折扣" },
  { id: "promoRevenueShare", label: "促销转化率" },
  { id: "daysWithTrafarets", label: "付费推广天数" },
  { id: "qtyViewPdp", label: "商品卡浏览量" },
  { id: "sessionCountSearch", label: "搜索目录浏览量" },
  { id: "convViewToOrder", label: "展示转化率" },
  { id: "salesSchema", label: "发货模式" },
  { id: "nullableRedemptionRate", label: "退货取消率" },
  { id: "custom_volume", label: "长宽高" },
  { id: "custom_weight", label: "重量" },
  { id: "nullableCreateDate", label: "上架时间" },
];
const OZON_COMMISSION_FIELD_IDS = new Set(["rfbs_rate", "fbp_rate"]);
const OZON_COMMISSION_BAND_DEFS = [
  { key: "leq1500", label: "≤1500", title: "售价 ≤ 1500₽", tone: "is-blue" },
  { key: "leq5000", label: "≤5000", title: "1500₽ < 售价 ≤ 5000₽", tone: "is-orange" },
  { key: "gt5000", label: ">5000", title: "售价 > 5000₽", tone: "is-pink" },
];
const LIST_ITEM_SELECTORS = [
  ".tb-pick-content-item",
  ".product-item",
  ".J_TItems .item",
  ".SearchCard",
  ".content--content--3X0",
  "[class*=\"doubleCardWrapper\"]",
  "[class*=\"cardWrapper\"]",
  "[data-tracker=\"offer\"]",
  ".tile-root",
  ".product-card",
  ".product-card__wrapper",
  ".j-card-item",
  "[data-nm-id]",
  "a[href*=\"offerId=\"]",
  "a.offer-item",
];
const PDD_LIST_TARGET_SELECTORS = [
  "[data-uniqid]",
  ".J9WPy2Wu",
  "img.K5TL3mx3",
];
const PDD_GENERIC_SCAN_LIMIT = 240;
const PDD_TARGET_LIMIT = 80;
const INVALID_AREA_SELECTORS = [
  ".search-suggest",
  ".hot-word",
  ".tbh-search",
  ".site-nav",
  ".tb-footer",
  ".nav-bd",
  "[data-sg-type]",
  ".suggest-container",
];

const collectedProductKeys = new Set();
const loadingProductKeys = new Set();
const collectionStatusProbeKeys = new Set();
let collectionStatusGeneration = 0;
const collectionMembershipDenials = new Map();
const collectionStatusNextProbeAt = new Map();
const COLLECTION_STATUS_COLLECTED_TTL_MS = 5 * 60 * 1000;
const COLLECTION_STATUS_UNCOLLECTED_TTL_MS = 60 * 1000;
const COLLECTION_STATUS_ERROR_COOLDOWN_MS = 15 * 1000;
let collectionStatusVisibilityObserver = null;
const collectionStatusObservedButtons = new WeakSet();
const collectionHostPositions = new WeakMap();
const collectionStatusVisibleButtons = new Set();
const transientButtonStates = new Map();

function normalizeMarketplaceTargets(value) {
  const candidates = Array.isArray(value) ? value : [value];
  const targets = candidates.filter((item) => MARKETPLACE_PLATFORMS.includes(item));
  return targets.length > 0 ? [...new Set(targets)] : ["ozon"];
}

function getMarketplaceStateKey(sourceKey, marketplacePlatform) {
  const normalizedSourceKey = typeof sourceKey === "string" ? sourceKey.trim() : "";
  return normalizedSourceKey && MARKETPLACE_PLATFORMS.includes(marketplacePlatform)
    ? `${normalizedSourceKey}::${marketplacePlatform}`
    : normalizedSourceKey;
}
const ozonMetricsCache = new Map();
const ozonMetricsLoadingSkus = new Set();
const ozonMetricsRefreshingSkus = new Set();
const ozonMetricsFailureMessages = new Map();
const resaleMonitorWebPriceCache = new Map();
const resaleMonitorWebPriceInflight = new Map();
let resaleMonitorWebPriceCacheHydrated = false;
let ozonCommissionTooltipNode = null;
let ozonCommissionTooltipListenersBound = false;
let ozonMetricsVisibilityObserver = null;
let ozonMetricsFetchTimer = 0;
const ozonMetricsObservedContainers = new WeakSet();
const ozonMetricsVisibleContainers = new Set();
const wildberriesMetricsCache = new Map();
const wildberriesMetricsLoadingSkus = new Set();
const wildberriesDuplicatesInflight = new Map();
const wildberriesDuplicatesQueue = [];
let wildberriesDuplicatesActiveCount = 0;
let wildberriesDuplicatesBlockedUntil = 0;
let wildberriesDuplicatesBlockReason = "";
let wildberriesDuplicatesCooldownTimer = 0;
let wildberriesMetricsCacheHydrated = false;
let wildberriesMetricsPersistTimer = 0;
let wildberriesMetricsFetchTimer = 0;
let wildberriesBasicBatchInFlight = false;
let wildberriesBasicFlushPending = false;
let wildberriesBasicBlockedUntil = 0;
let wildberriesMetricsRetryTimer = 0;
let wildberriesMetricsRetryAt = 0;
let wildberriesExchangeRate = null;
let wildberriesOffersPopover = null;
let wildberriesOffersPopoverAnchor = null;
let wildberriesOffersPopoverHideTimer = 0;
let wildberriesMetricsVisibilityObserver = null;
const wildberriesMetricsObservedContainers = new WeakSet();
const wildberriesMetricsVisibleContainers = new Set();

const runtimeState = {
  baseUrl: null,
  platform: "unknown",
  erpLoggedIn: false,
  user: null,
  authStorageKeys: [],
  authDegraded: true,
  siteAuthState: "unknown",
  siteLoggedIn: false,
  blockReason: null,
  siteLoginMessage: "请先登录淘宝/天猫",
  siteLoginReason: "",
  siteLoginSignals: null,
  fabOpen: false,
  fabPosition: null,
  lastRefreshAt: 0,
  refreshPromise: null,
  ozonCookieBindingStatus: "unknown",
  ozonCookieBindingReason: "",
  ozonCookieBindingInFlight: false,
  ozonCookieBindingStateAt: 0,
  ozonCookieBindingStatePromise: null,
  ozonSellerMetricsStatus: "unknown",
  ozonSellerMetricsReason: "",
  ozonSellerMetricsStateAt: 0,
};

const ui = {
  root: null,
  shell: null,
  trigger: null,
  panel: null,
  toast: null,
  toastText: null,
  subtitle: null,
  actions: null,
  hint: null,
  close: null,
  renderSignature: "",
};

let membershipExpiryTimer = 0;
let authStateGeneration = 0;
let membershipTimeAnchor = null;
let membershipRetryAt = 0;
const checkedMembershipTimes = new Set();
let collectionAccountGeneration = 0;
let domRefreshTimer = 0;
let domObserver = null;
let resaleMonitorPluginCheckInFlight = false;
let resaleMonitorCheckMessagesBound = false;
let suppressNextTriggerClick = false;
let lastKnownHref = window.location.href;
let activeDragSession = null;

const collectToastState = {
  visible: false,
  kind: "success",
  message: "",
  sessionId: "",
  expiresAt: 0,
};

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
    if (value !== undefined && value !== null && value !== "") {
      return value;
    }
  }
  return null;
}

// 与采集路由共用域名边界规则，查询参数不参与平台判断。
function is1688Url(url) {
  return Boolean(url) && GoldMinerCollectionContract.detectPlatformFromUrl(url, window.location.href) === "1688";
}

// 与采集路由共用域名边界规则，查询参数不参与平台判断。
function isPddUrl(url) {
  return Boolean(url) && GoldMinerCollectionContract.detectPlatformFromUrl(url, window.location.href) === "pdd";
}

// 与采集路由共用域名边界规则，查询参数不参与平台判断。
function isOzonUrl(url) {
  return Boolean(url) && GoldMinerCollectionContract.detectPlatformFromUrl(url, window.location.href) === "ozon";
}

// 与采集路由共用域名边界规则，查询参数不参与平台判断。
function isAmazonUrl(url) {
  return Boolean(url) && GoldMinerCollectionContract.detectPlatformFromUrl(url, window.location.href) === "amazon";
}

// 与采集路由共用域名边界规则，查询参数不参与平台判断。
function isWildberriesUrl(url) {
  return Boolean(url) && GoldMinerCollectionContract.detectPlatformFromUrl(url, window.location.href) === "wildberries";
}

function isOzonSellerPage(url = window.location.href) {
  try {
    const parsed = new URL(String(url), window.location.href);
    return parsed.hostname === "seller.ozon.ru";
  } catch (_) {
    return /(^|\/\/)seller\.ozon\.ru/i.test(String(url || ""));
  }
}

// 前台允许按当前页面解析相对链接，后台绝对地址识别仍使用同一规则。
function detectPlatformFromUrl(url) {
  return GoldMinerCollectionContract.detectPlatformFromUrl(url || window.location.href, window.location.href);
}

function getPlatformDisplayName(platform) {
  if (platform === "wildberries") return "Wildberries";
  if (platform === "amazon") return "Amazon";
  if (platform === "ozon") return "Ozon";
  if (platform === "pdd") return "拼多多";
  return platform === "1688" ? "1688" : "淘宝/天猫";
}

function getSiteLoginLabel(platform) {
  if (platform === "wildberries") return "请先登录 Wildberries";
  if (platform === "amazon") return "请先登录 Amazon";
  if (platform === "ozon") return "请先完成Ozon登录/验证";
  if (platform === "pdd") return "请先登录拼多多";
  return platform === "1688" ? "请先登录1688" : "请先登录淘宝/天猫";
}

function getSiteVerificationLabel(platform) {
  if (platform === "wildberries") return "请先完成 Wildberries 验证";
  if (platform === "amazon") return "请先完成 Amazon 验证";
  if (platform === "ozon") return "请先完成Ozon登录/验证";
  if (platform === "pdd") return "请先完成拼多多验证";
  return platform === "1688" ? "请先完成1688验证" : "请先完成淘宝/天猫验证";
}

function getSiteBlockedLabel(platform, blockReason) {
  return blockReason === "site_verification_required"
    ? getSiteVerificationLabel(platform)
    : getSiteLoginLabel(platform);
}

function normalizeSiteAuthState(state) {
  return state === "logged_in" || state === "logged_out" || state === "unknown"
    ? state
    : "unknown";
}

function isSiteAuthBlocked() {
  return runtimeState.blockReason === "site_login_required" || runtimeState.blockReason === "site_verification_required";
}

function isDefinitiveSiteLoginErrorDetails(details) {
  if (!details || typeof details !== "object") {
    return false;
  }

  if (details.site_block_kind === "verification") {
    return false;
  }

  if (normalizeSiteAuthState(details.site_auth_state) === "logged_out") {
    return true;
  }

  const loginReason = typeof details.login_reason === "string" ? details.login_reason : "";
  return ["login_url", "password_input", "login_title"].includes(loginReason);
}

function parseOfferIdFromUrl(url) {
  if (!url) return null;
  const raw = String(url);
  const candidates = [raw.replace(/&amp;/g, "&")];

  try {
    const decoded = decodeURIComponent(raw);
    if (decoded && !candidates.includes(decoded)) {
      candidates.push(decoded);
    }
  } catch (_) {}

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

function parsePddGoodsIdFromUrl(url) {
  if (!url) return null;
  try {
    const parsed = new URL(String(url), window.location.href);
    const goodsId = parsed.searchParams.get("goods_id");
    return goodsId && /^\d+$/.test(goodsId) ? goodsId : null;
  } catch (_) {
    const match = String(url).match(/[?&]goods_id=(\d+)/i);
    return match ? match[1] : null;
  }
}

function buildPddCanonicalUrl(goodsId) {
  if (!goodsId) return null;
  return `https://mobile.yangkeduo.com/goods.html?goods_id=${goodsId}`;
}

function parseOzonSkuFromUrl(url) {
  if (!url) return null;

  const candidates = [String(url).replace(/&amp;/g, "&")];
  try {
    const decoded = decodeURIComponent(String(url));
    if (decoded && !candidates.includes(decoded)) {
      candidates.push(decoded);
    }
  } catch (_) {}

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
    const normalizedPath = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${normalizedPath || parsed.pathname}/`;
  } catch (_) {
    return null;
  }
}

function parseWildberriesProductIdFromUrl(url) {
  if (!url) return null;

  const candidates = [String(url).replace(/&amp;/g, "&")];
  try {
    const decoded = decodeURIComponent(String(url));
    if (decoded && !candidates.includes(decoded)) {
      candidates.push(decoded);
    }
  } catch (_) {}

  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate, window.location.href);
      const nm = parsed.searchParams.get("nm") || parsed.searchParams.get("nmId");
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

function resolveUrlWithBase(url, baseUrl = window.location.href) {
  if (!url) return "";
  try {
    return new URL(String(url), baseUrl).toString();
  } catch (_) {
    return String(url || "").trim();
  }
}

function normalizeLooseText(value) {
  return String(value || "")
    .replace(/\s+/g, "")
    .trim();
}

function normalizePddImageKey(url) {
  if (!url) return "";
  try {
    const parsed = new URL(resolveUrlWithBase(url));
    return `${parsed.origin}${parsed.pathname}`.toLowerCase();
  } catch (_) {
    return String(url || "")
      .trim()
      .replace(/[?#].*$/, "")
      .toLowerCase();
  }
}

function isGoldminerOwnedElement(element) {
  return Boolean(
    element?.closest?.(`#${ROOT_ID}`) ||
    element?.closest?.(".goldminer-collect-btn") ||
    element?.closest?.(".goldminer-ozon-metrics"),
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
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
    return null;
  }

  return rect;
}

function resolvePddImageUrlFromNode(imageNode) {
  if (!(imageNode instanceof HTMLImageElement)) {
    return "";
  }

  return String(
    firstNonEmpty(
      imageNode.getAttribute("data-src"),
      imageNode.getAttribute("data-original"),
      imageNode.getAttribute("src"),
      imageNode.currentSrc,
      imageNode.src,
    ) || "",
  ).trim();
}

function resolvePddCardPrimaryImageNode(container) {
  if (!(container instanceof Element)) return null;
  const strongImage = container.querySelector("img.K5TL3mx3");
  if (strongImage instanceof HTMLImageElement && resolvePddImageUrlFromNode(strongImage)) {
    return strongImage;
  }

  const images = Array.from(container.querySelectorAll("img"))
    .filter((node) => node instanceof HTMLImageElement)
    .map((node) => {
      const rect = getVisibleElementRect(node);
      const width = rect?.width || node.naturalWidth || 0;
      const height = rect?.height || node.naturalHeight || 0;
      return {
        node,
        url: resolvePddImageUrlFromNode(node),
        area: width * height,
        width,
        height,
      };
    })
    .filter((item) => item.url && !isGoldminerOwnedElement(item.node))
    .filter((item) => item.width >= 64 && item.height >= 64)
    .sort((left, right) => right.area - left.area);

  return images[0]?.node || null;
}

function resolvePddCardPrimaryImageUrl(container) {
  const imageNode = resolvePddCardPrimaryImageNode(container);
  return resolvePddImageUrlFromNode(imageNode);
}

function isLikelyPddTitleText(value) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  const compact = normalizeLooseText(text);
  if (compact.length < 4 || compact.length > 120) {
    return false;
  }
  if (/一键采集|打开详情页|采集中|已采集|采集失败|商品页打开/i.test(compact)) {
    return false;
  }
  if (/^[￥¥]?\d+(?:\.\d+)?(?:元|起)?$/.test(compact)) {
    return false;
  }
  if (/^(综合|销量|价格|筛选|搜索|店铺|首页|推荐|分类|购物车|个人中心)$/.test(compact)) {
    return false;
  }
  if (/^(已拼|已抢|已售|月销|销量|全店总售)\d*/.test(compact)) {
    return false;
  }
  return /[\u4e00-\u9fa5A-Za-z0-9]/.test(compact);
}

function resolvePddCardTitleText(container) {
  if (!(container instanceof Element)) {
    return "";
  }

  const strongTitle = String(container.querySelector(".J9WPy2Wu")?.textContent || "").trim();
  if (strongTitle) {
    return strongTitle;
  }

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!(parent instanceof Element) || isGoldminerOwnedElement(parent)) {
        return NodeFilter.FILTER_REJECT;
      }
      const text = String(node.textContent || "").trim();
      if (!isLikelyPddTitleText(text)) {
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
    const text = String(node.textContent || "").replace(/\s+/g, " ").trim();
    candidates.push(text);
    node = walker.nextNode();
  }

  candidates.sort((left, right) => normalizeLooseText(right).length - normalizeLooseText(left).length);
  return candidates[0] || "";
}

function hasPddCommerceText(container) {
  const text = String(container?.innerText || container?.textContent || "");
  return /[￥¥]\s*\d|\d+(?:\.\d{1,2})?\s*(?:元|起)|已拼|已抢|已售|月销|销量|拼单|全店总售|品牌热销/i.test(text);
}

function buildPddListCollectKey(context) {
  if (!context || typeof context !== "object") {
    return "";
  }

  const parts = [
    "pdd-list",
    String(context.productId || "").trim(),
    String(context.uniqid || "").trim(),
    normalizeLooseText(context.title || "").slice(0, 48),
    normalizePddImageKey(context.imageUrl || "").split("/").pop() || "",
    Number.isFinite(Number(context.cardIndex)) ? String(Number(context.cardIndex)) : "",
  ].filter(Boolean);

  return parts.join(":");
}

function getElementChildPath(element, root = document.documentElement) {
  if (!(element instanceof Element) || !(root instanceof Element) || !root.contains(element)) {
    return null;
  }

  const path = [];
  let current = element;
  while (current && current !== root) {
    const parent = current.parentElement;
    if (!(parent instanceof Element)) {
      return null;
    }
    const index = Array.prototype.indexOf.call(parent.children, current);
    if (index < 0) {
      return null;
    }
    path.unshift(index);
    current = parent;
  }

  return current === root ? path : null;
}

function resolveElementByChildPath(path, root = document.documentElement) {
  if (!(root instanceof Element) || !Array.isArray(path)) {
    return null;
  }

  let current = root;
  for (const step of path) {
    const index = Number(step);
    if (!Number.isInteger(index) || index < 0 || index >= current.children.length) {
      return null;
    }
    current = current.children[index];
    if (!(current instanceof Element)) {
      return null;
    }
  }

  return current;
}

function resolvePddCardClickTarget(container) {
  if (!(container instanceof Element)) {
    return null;
  }

  const primaryImage = resolvePddCardPrimaryImageNode(container);
  const imageClickTarget = primaryImage?.closest?.("a[href], [role=\"link\"], [onclick], [data-uniqid]");
  if (imageClickTarget instanceof Element && container.contains(imageClickTarget)) {
    return imageClickTarget;
  }

  return (
    container.querySelector("a[href*=\"goods\"], a[href]") ||
    container.querySelector(".J9WPy2Wu") ||
    container.querySelector("img.K5TL3mx3") ||
    primaryImage ||
    container
  );
}

function buildPddLiveCardLocator(container, targetIndex = null) {
  if (!(container instanceof Element)) {
    return null;
  }

  const clickTarget = resolvePddCardClickTarget(container);
  const containerPath = getElementChildPath(container);
  const clickPath = clickTarget ? getElementChildPath(clickTarget, container) : [];
  if (!Array.isArray(containerPath)) {
    return null;
  }

  return {
    containerPath,
    clickPath: Array.isArray(clickPath) ? clickPath : [],
    scrollY: Math.max(0, Math.round(window.scrollY || window.pageYOffset || 0)),
    titleSnapshot: resolvePddCardTitleText(container),
    imageSnapshot: resolvePddCardPrimaryImageUrl(container),
    uniqidSnapshot: String(container.getAttribute("data-uniqid") || "").trim(),
    cardIndex: Number.isInteger(targetIndex) ? targetIndex : null,
  };
}

function encodePddLiveCardLocator(locator) {
  if (!locator || typeof locator !== "object") {
    return "";
  }

  try {
    return encodeURIComponent(JSON.stringify(locator));
  } catch (_) {
    return "";
  }
}

function parsePddLiveCardLocator(rawValue) {
  if (!rawValue) {
    return null;
  }

  const parsed = typeof rawValue === "object"
    ? rawValue
    : (() => {
        try {
          return JSON.parse(decodeURIComponent(String(rawValue)));
        } catch (_) {
          return null;
        }
      })();

  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.containerPath)) {
    return null;
  }

  return {
    markerId: String(parsed.markerId || "").trim(),
    containerPath: parsed.containerPath
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 0),
    clickPath: Array.isArray(parsed.clickPath)
      ? parsed.clickPath
          .map((value) => Number(value))
          .filter((value) => Number.isInteger(value) && value >= 0)
      : [],
    scrollY: Number.isFinite(Number(parsed.scrollY)) ? Number(parsed.scrollY) : 0,
    titleSnapshot: String(parsed.titleSnapshot || "").trim(),
    imageSnapshot: String(parsed.imageSnapshot || "").trim(),
    uniqidSnapshot: String(parsed.uniqidSnapshot || "").trim(),
    cardIndex: Number.isInteger(Number(parsed.cardIndex)) ? Number(parsed.cardIndex) : null,
  };
}

function attachPddLiveCardLocatorMarker(container, rawLocator) {
  const locator = parsePddLiveCardLocator(rawLocator);
  if (!(container instanceof Element) || !locator) {
    return null;
  }

  const markerId = `gm_pdd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  container.setAttribute(PDD_LIVE_CARD_CONTAINER_ATTR, markerId);
  const clickTarget =
    resolveElementByChildPath(locator.clickPath || [], container) ||
    resolvePddCardClickTarget(container);
  if (clickTarget instanceof Element) {
    clickTarget.setAttribute(PDD_LIVE_CARD_CLICK_ATTR, markerId);
  }

  return {
    ...locator,
    markerId,
  };
}

function normalizeCollectUrl(url) {
  if (!url) return null;
  if (isWildberriesUrl(url)) {
    const productId = parseWildberriesProductIdFromUrl(url);
    return productId ? buildWildberriesCanonicalUrl(productId) : resolveUrlWithBase(url);
  }
  if (isOzonUrl(url)) {
    try {
      return buildOzonCanonicalUrl(url) || new URL(String(url), window.location.href).toString();
    } catch (_) {
      return buildOzonCanonicalUrl(window.location.href);
    }
  }
  if (isPddUrl(url)) {
    const goodsId = parsePddGoodsIdFromUrl(url);
    return goodsId ? buildPddCanonicalUrl(goodsId) : url;
  }
  if (!is1688Url(url)) return url;
  const offerId = parseOfferIdFromUrl(url);
  return offerId ? build1688CanonicalUrl(offerId) : url;
}

function getProductIdFromElement(container, options = {}) {
  if (!container) return null;
  const findAncestor = (selector) => options.cardOnly
    ? (container.matches(selector) ? container : null)
    : container.closest(selector);
  if (options.cardOnly && isAmazonUrl(window.location.href)) {
    const asin = container.getAttribute("data-asin") || container.querySelector("[data-asin]")?.getAttribute("data-asin");
    if (/^[A-Z0-9]{10}$/i.test(asin || "")) return asin.toUpperCase();
  }

  if (isWildberriesUrl(window.location.href)) {
    const candidates = [];
    const pushAttributeCandidates = (element) => {
      if (!element?.getAttributeNames) return;
      element.getAttributeNames().forEach((name) => {
        const value = element.getAttribute(name);
        if (value) {
          candidates.push(value);
        }
      });
    };

    pushAttributeCandidates(container);
    [
      findAncestor("[data-nm-id]"),
      container.querySelector("[data-nm-id]"),
      findAncestor("[data-popup-nm-id]"),
      container.querySelector("[data-popup-nm-id]"),
      findAncestor("a[href*=\"/catalog/\"]"),
      container.querySelector("a[href*=\"/catalog/\"]"),
    ].forEach((node) => {
      if (!node) return;
      pushAttributeCandidates(node);
      const href = node.getAttribute?.("href");
      if (href) candidates.push(href);
    });

    for (const candidate of candidates) {
      const directId = String(candidate || "").trim();
      if (/^\d{5,}$/.test(directId)) {
        return directId;
      }
      const parsedId = parseWildberriesProductIdFromUrl(candidate);
      if (parsedId) {
        return parsedId;
      }
      const attrMatch = String(candidate).match(/(?:nm|nmId|nm_id|id)["'=:\s]{0,8}(\d{5,})/i);
      if (attrMatch?.[1]) {
        return attrMatch[1];
      }
    }
  }

  if (isPddUrl(window.location.href)) {
    const candidates = [];
    const pushAttributeCandidates = (element) => {
      if (!element?.getAttributeNames) return;
      element.getAttributeNames().forEach((name) => {
        const value = element.getAttribute(name);
        if (value) {
          candidates.push(value);
        }
      });
    };

    pushAttributeCandidates(container);
    const nearbyNodes = [
      findAncestor("[href*=\"goods_id=\"]"),
      container.querySelector("[href*=\"goods_id=\"]"),
      findAncestor("[data-track-info]"),
      container.querySelector("[data-track-info]"),
      findAncestor("[data-goods-id]"),
      container.querySelector("[data-goods-id]"),
    ];
    nearbyNodes.forEach((node) => {
      if (!node) return;
      pushAttributeCandidates(node);
      const href = node.getAttribute?.("href");
      if (href) {
        candidates.push(href);
      }
    });

    for (const candidate of candidates) {
      const goodsId = parsePddGoodsIdFromUrl(candidate);
      if (goodsId) {
        return goodsId;
      }
      const attrMatch = String(candidate).match(/(?:^|[^\d])(goods_id|goodsId|goodsID|id)["'=:\s]{0,8}(\d{6,})(?:[^\d]|$)/i);
      if (attrMatch?.[2]) {
        return attrMatch[2];
      }
    }
  }

  const ozonFavLink = container.getAttribute("favlistslink");
  if (ozonFavLink) {
    const ozonSkuMatch = ozonFavLink.match(/[?&]sku=(\d+)/i);
    if (ozonSkuMatch) return ozonSkuMatch[1];
  }

  const ozonTileId = container.getAttribute("tile-id");
  if (ozonTileId && /^\d+$/.test(ozonTileId)) {
    return ozonTileId;
  }

  let offerId = container.getAttribute("data-offerid");
  if (!offerId) {
    const offerNode = findAncestor("[data-offerid]") || container.querySelector("[data-offerid]");
    if (offerNode) offerId = offerNode.getAttribute("data-offerid");
  }
  if (!offerId) {
    const offerLink =
      container.tagName === "A"
        ? container
        : container.querySelector("a[href*=\"offerId=\"], a[href*=\"/offer/\"]");
    if (offerLink?.href && is1688Url(offerLink.href) && (!options.cardOnly || isDetailPage(offerLink.href))) {
      offerId = parseOfferIdFromUrl(offerLink.href);
    }
  }
  if (offerId) return offerId;

  const reportNode = findAncestor("[data-aplus-report]") || container.querySelector("[data-aplus-report]");
  const reportText = reportNode?.getAttribute("data-aplus-report") || "";
  const reportMatch = reportText.match(/object_id@(\d+)/i);
  if (reportMatch) return reportMatch[1];

  let nid = container.getAttribute("data-nid");
  if (!nid) {
    const parent = findAncestor("[data-nid]");
    if (parent) nid = parent.getAttribute("data-nid");
  }
  if (!nid) {
    const child = container.querySelector("[data-nid]");
    if (child) nid = child.getAttribute("data-nid");
  }
  if (!nid) {
    const link = container.tagName === "A" ? container : container.querySelector("a[href]");
    if (link?.href && (!options.cardOnly || isDetailPage(link.href))) {
      const ozonSku = parseOzonSkuFromUrl(link.href);
      if (ozonSku) return ozonSku;
      const match = link.href.match(/[?&]id=(\d+)/);
      if (match) nid = match[1];
    }
  }

  return nid;
}

function getProductIdFromUrl(url) {
  if (!url) return null;
  if (isWildberriesUrl(url)) {
    const productId = parseWildberriesProductIdFromUrl(url);
    if (productId) return productId;
  }
  if (isAmazonUrl(url)) {
    const match = String(url).match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
    if (match) return match[1].toUpperCase();
  }
  if (isOzonUrl(url)) {
    const ozonSku = parseOzonSkuFromUrl(url);
    if (ozonSku) return ozonSku;
  }
  if (isPddUrl(url)) {
    const goodsId = parsePddGoodsIdFromUrl(url);
    if (goodsId) return goodsId;
  }
  if (is1688Url(url)) {
    const offerId = parseOfferIdFromUrl(url);
    if (offerId) return offerId;
  }
  const match = String(url).match(/[?&]id=(\d+)/);
  return match ? match[1] : null;
}

function getCollectKey(productId, url) {
  return productId || normalizeCollectUrl(url) || null;
}

function isDetailPage(url = window.location.href) {
  let location;
  try { location = new URL(url, window.location.href); } catch (_) { return false; }
  const platform = GoldMinerCollectionContract.detectPlatformFromUrl(location.href);
  const isWildberriesDetail =
    platform === "wildberries" &&
    /\/catalog\/\d+\/detail\.aspx/i.test(location.pathname);
  const isAmazonDetail = platform === "amazon" && /\/(?:dp|gp\/product|gp\/aw\/d|product)\/[A-Z0-9]{10}(?:[/?#]|$)/i.test(location.pathname);
  const isOzonDetail = platform === "ozon" && /\/product\/(?:[^/]+-)?\d+(?:\/|$)/i.test(location.pathname);
  const isPddDetail =
    platform === "pdd" &&
    /\/goods(?:1|2)?\.html$/i.test(location.pathname) &&
    Boolean(parsePddGoodsIdFromUrl(location.href));
  const isTaobaoOrTmall =
    (platform === "taobao" || platform === "tmall") &&
    /item\.htm/i.test(location.pathname);
  const is1688Detail = platform === "1688" && /\/offer\/\d+(\.html)?/i.test(location.pathname);
  return isWildberriesDetail || isAmazonDetail || isOzonDetail || isPddDetail || isTaobaoOrTmall || is1688Detail;
}

function isInvalidArea(element) {
  return INVALID_AREA_SELECTORS.some((selector) => element.closest(selector) !== null);
}

function isInvalidPddCardArea(element) {
  if (!(element instanceof Element) || isInvalidArea(element) || isGoldminerOwnedElement(element)) {
    return true;
  }

  if (element.closest("input, textarea, select, form")) {
    return true;
  }

  let current = element;
  while (current && current !== document.body && current instanceof Element) {
    const rect = getVisibleElementRect(current);
    const style = window.getComputedStyle(current);
    if (
      rect &&
      (style.position === "fixed" || style.position === "sticky") &&
      rect.height <= 160 &&
      rect.top <= 160
    ) {
      return true;
    }
    current = current.parentElement;
  }

  const className = String(element.className || "");
  if (/(?:search|filter|sort|nav|tab|toolbar|header|footer|bottom)/i.test(className)) {
    const rect = getVisibleElementRect(element);
    const text = normalizeLooseText(element.textContent || "");
    if (rect && rect.height <= 180 && /(搜索|筛选|综合|销量|价格|推荐|首页|分类|购物车|个人中心)/.test(text)) {
      return true;
    }
  }

  return false;
}

function getPddListGoodsRecords() {
  const source = window.rawData?.stores?.store?.mainListProps?.goodsList;
  if (PDD_LIST_RECORD_CACHE.href === window.location.href && PDD_LIST_RECORD_CACHE.source === source) {
    return PDD_LIST_RECORD_CACHE.records;
  }

  const records = Array.isArray(source)
    ? source
      .map((item, index) => {
        const raw = item && typeof item === "object" && item.data && typeof item.data === "object"
          ? item.data
          : item;
        if (!raw || typeof raw !== "object") {
          return null;
        }

        const goodsId = String(firstNonEmpty(raw.goods_id, raw.goodsId, raw.goodsID, raw.id) || "").trim();
        const collectUrl = normalizeCollectUrl(
          resolveUrlWithBase(firstNonEmpty(raw.link_url, raw.linkUrl, raw.goods_url, raw.goodsUrl) || ""),
        ) || (goodsId ? buildPddCanonicalUrl(goodsId) : null);
        const title = String(firstNonEmpty(raw.goods_name, raw.goodsName, raw.short_name, raw.shortName) || "").trim();
        const imageCandidates = [
          raw.thumb_url,
          raw.thumbUrl,
          raw.hd_thumb_url,
          raw.hdThumbUrl,
          raw.hd_url,
          raw.hdUrl,
        ]
          .map((value) => normalizePddImageKey(value))
          .filter(Boolean);

        if (!goodsId || !collectUrl) {
          return null;
        }

        return {
          index,
          goodsId,
          collectUrl,
          title,
          titleKey: normalizeLooseText(title),
          shortTitleKey: normalizeLooseText(String(firstNonEmpty(raw.short_name, raw.shortName, title) || "")),
          imageKeys: imageCandidates,
        };
      })
      .filter(Boolean)
    : [];

  PDD_LIST_RECORD_CACHE.href = window.location.href;
  PDD_LIST_RECORD_CACHE.source = source;
  PDD_LIST_RECORD_CACHE.records = records;
  return records;
}

function getPddCardSignals(container) {
  const images = Array.from(container.querySelectorAll("img"))
    .map((node) => firstNonEmpty(
      node.getAttribute("data-src"),
      node.getAttribute("src"),
      node.currentSrc,
      node.src,
    ))
    .map((value) => normalizePddImageKey(value))
    .filter(Boolean);
  const text = normalizeLooseText(container.innerText || container.textContent || "");
  return {
    imageKeys: Array.from(new Set(images)),
    text,
  };
}

function resolvePddListCollectContext(container, targetIndex, targetCount, records, usedGoodsIds) {
  const productId = getProductIdFromElement(container);
  const availableRecords = (Array.isArray(records) ? records : []).filter((record) => {
    return record && typeof record === "object" && !usedGoodsIds.has(record.goodsId);
  });

  if (productId) {
    const directRecord = availableRecords.find((record) => record.goodsId === productId) || null;
    if (directRecord) {
      return {
        productId: directRecord.goodsId,
        collectUrl: directRecord.collectUrl,
      };
    }
  }

  const signals = getPddCardSignals(container);
  let bestRecord = null;
  let bestScore = -1;
  let bestCount = 0;

  availableRecords.forEach((record) => {
    let score = 0;

    if (signals.imageKeys.length > 0 && record.imageKeys.some((key) => signals.imageKeys.includes(key))) {
      score += 40;
    }

    if (signals.text && record.titleKey && signals.text.includes(record.titleKey)) {
      score += 30;
    } else if (signals.text && record.shortTitleKey && record.shortTitleKey.length >= 4 && signals.text.includes(record.shortTitleKey)) {
      score += 24;
    }

    if (productId && record.goodsId === productId) {
      score += 100;
    }

    if (
      score === 0 &&
      Number.isInteger(targetIndex) &&
      Number.isInteger(targetCount) &&
      availableRecords.length >= targetCount &&
      record.index === targetIndex
    ) {
      score = 8;
    }

    if (score > bestScore) {
      bestRecord = record;
      bestScore = score;
      bestCount = 1;
    } else if (score === bestScore) {
      bestCount += 1;
    }
  });

  if (!bestRecord) {
    return null;
  }

  if (bestScore >= 20) {
    return {
      productId: bestRecord.goodsId,
      collectUrl: bestRecord.collectUrl,
    };
  }

  if (bestScore >= 8 && bestCount === 1) {
    return {
      productId: bestRecord.goodsId,
      collectUrl: bestRecord.collectUrl,
    };
  }

  return null;
}

function resolvePddFeedTarget(node) {
  if (!(node instanceof Element)) {
    return null;
  }

  if (node.matches("[data-uniqid]")) {
    return node;
  }

  return (
    node.closest("[data-uniqid]") ||
    node.closest("._2lHHjemB") ||
    resolvePddGenericCardContainer(node)
  );
}

function isPddStrongFeedCard(target) {
  if (!(target instanceof Element)) {
    return false;
  }

  const titleNode = target.querySelector(".J9WPy2Wu");
  const imageNode = target.querySelector("img.K5TL3mx3");
  const priceNode = target.querySelector(".rd41F6kL");
  const titleText = String(titleNode?.textContent || "").trim();
  const salesText = String(target.textContent || "");

  if (!titleNode || !imageNode || !titleText) {
    return false;
  }

  if (target.offsetWidth < 100 || target.offsetHeight < 100) {
    return false;
  }

  return Boolean(priceNode || /已拼|已抢|全店总售|品牌热销|\d+\.\d+/.test(salesText));
}

function isPddGenericCardCandidate(target) {
  if (!(target instanceof Element)) {
    return false;
  }
  if (isInvalidPddCardArea(target)) {
    return false;
  }

  const rect = getVisibleElementRect(target);
  if (!rect || rect.width < 110 || rect.height < 120) {
    return false;
  }
  if (rect.height > Math.max(900, window.innerHeight * 1.4)) {
    return false;
  }
  if (target === document.body || target === document.documentElement) {
    return false;
  }

  const imageUrl = resolvePddCardPrimaryImageUrl(target);
  const title = resolvePddCardTitleText(target);
  if (!imageUrl || !title) {
    return false;
  }

  const hasKnownCardMarker = Boolean(
    target.matches("[data-uniqid], ._2lHHjemB") ||
    target.querySelector("[data-uniqid], .J9WPy2Wu, img.K5TL3mx3"),
  );
  const hasClickableSignal = Boolean(
    target.matches("a[href], [role=\"link\"], [onclick]") ||
    target.querySelector("a[href], [role=\"link\"], [onclick]"),
  );

  return hasKnownCardMarker || hasPddCommerceText(target) || hasClickableSignal;
}

function isPddFeedCard(target) {
  return isPddStrongFeedCard(target) || isPddGenericCardCandidate(target);
}

function resolvePddGenericCardContainer(seed) {
  if (!(seed instanceof Element) || isGoldminerOwnedElement(seed)) {
    return null;
  }

  let current = seed;
  let best = null;
  let depth = 0;
  while (current && current !== document.body && current instanceof Element && depth <= 7) {
    if (isPddGenericCardCandidate(current)) {
      best = current;
      break;
    }
    current = current.parentElement;
    depth += 1;
  }

  return best;
}

function addUniquePddTarget(targets, target) {
  if (!(target instanceof Element) || targets.length >= PDD_TARGET_LIMIT) {
    return;
  }

  if (isInvalidPddCardArea(target) || !isPddFeedCard(target)) {
    return;
  }

  const existingIndex = targets.findIndex((node) => node === target || node.contains(target) || target.contains(node));
  if (existingIndex >= 0) {
    const existing = targets[existingIndex];
    if (target.contains(existing)) {
      targets[existingIndex] = target;
    }
    return;
  }

  targets.push(target);
}

function getPddGenericImageSeeds(limit = PDD_GENERIC_SCAN_LIMIT) {
  return Array.from(document.querySelectorAll("img"))
    .map((imageNode) => ({
      imageNode,
      rect: getVisibleElementRect(imageNode),
    }))
    .filter((item) => item.imageNode instanceof HTMLImageElement && item.rect)
    .filter((item) => item.rect.bottom >= -400 && item.rect.top <= window.innerHeight + 1200)
    .filter((item) => item.rect.width >= 64 && item.rect.height >= 64)
    .filter((item) => !isGoldminerOwnedElement(item.imageNode) && resolvePddImageUrlFromNode(item.imageNode))
    .sort((left, right) => Math.abs(left.rect.top) - Math.abs(right.rect.top))
    .slice(0, limit)
    .map((item) => item.imageNode);
}

function collectPddFeedTargets() {
  const targets = [];
  const seeds = document.querySelectorAll(PDD_LIST_TARGET_SELECTORS.join(","));
  const shouldRunGenericScan = /\/search_result\.html$/i.test(window.location.pathname);

  seeds.forEach((item) => {
    const target = resolvePddFeedTarget(item);
    addUniquePddTarget(targets, target);
  });

  if (shouldRunGenericScan || targets.length < 4) {
    getPddGenericImageSeeds().forEach((imageNode) => {
      if (targets.length >= PDD_TARGET_LIMIT) return;
      addUniquePddTarget(targets, resolvePddGenericCardContainer(imageNode));
    });
  }

  if (targets.length > PDD_TARGET_LIMIT) {
    return targets.slice(0, PDD_TARGET_LIMIT);
  }

  return targets;
}

function buildPddListItemContext(container, targetIndex, targetCount, records, usedGoodsIds) {
  if (!(container instanceof Element)) {
    return null;
  }

  const title = resolvePddCardTitleText(container);
  const imageUrl = resolvePddCardPrimaryImageUrl(container);
  const uniqid = String(container.getAttribute("data-uniqid") || "").trim();
  const fallbackProductId = getProductIdFromElement(container);
  const fallbackCollectUrl = getProductLinkFromContainer(container, fallbackProductId);
  const resolvedRecordContext = resolvePddListCollectContext(container, targetIndex, targetCount, records, usedGoodsIds);
  const productId = String(resolvedRecordContext?.productId || fallbackProductId || "").trim();
  const collectUrl = String(resolvedRecordContext?.collectUrl || fallbackCollectUrl || "").trim();
  const cardIndex = Number.isInteger(targetIndex) ? targetIndex : 0;
  const listUrl = String(window.location.href || "").trim();

  if (!uniqid && !title && !imageUrl) {
    return null;
  }

  const context = {
    uniqid,
    title,
    imageUrl,
    listUrl,
    productId,
    collectUrl,
    cardIndex,
  };

  return {
    ...context,
    collectKey: buildPddListCollectKey(context),
  };
}

function ensureRelativePosition(element) {
  const style = window.getComputedStyle(element);
  if (style.position === "static") {
    if (!collectionHostPositions.has(element)) {
      collectionHostPositions.set(element, {
        value: element.style.getPropertyValue("position"),
        priority: element.style.getPropertyPriority("position"),
      });
    }
    element.style.position = "relative";
  }
}

function getProductLinkFromContainer(container, productId, options = {}) {
  if (!container) return null;

  const isProductLink = (url) => !options.cardOnly || (isDetailPage(url) && Boolean(getProductIdFromUrl(url)));
  if (container.tagName === "A" && container.href && isProductLink(container.href)) {
    return normalizeCollectUrl(container.href);
  }

  const links = container.querySelectorAll(
    "a[href*=\"/dp/\"], a[href*=\"/gp/product/\"], a[href*=\"/gp/aw/d/\"], a[href*=\"/product/\"], a[href*=\"/catalog/\"], a[href*=\"item.htm\"], a[href*=\"detail.tmall.com\"], a[href*=\"detail.tmall.hk\"], a[href*=\"offerId=\"], a[href*=\"/offer/\"], a[href*=\"goods.html?goods_id=\"], a[href*=\"goods1.html?goods_id=\"], a[href*=\"goods2.html?goods_id=\"], a[href*=\"id=\"], a[href*=\"skuId=\"]"
  );
  const link = Array.from(links).find((candidate) => candidate.href && isProductLink(candidate.href));
  if (link) return normalizeCollectUrl(link.href);

  if (options.cardOnly) {
    const platform = detectPlatformFromUrl(window.location.href);
    if (platform === "amazon") {
      return /^[A-Z0-9]{10}$/i.test(productId || "") ? `${window.location.origin}/dp/${productId}` : null;
    }
    if (!/^\d+$/.test(productId || "") || platform === "unknown") return null;
  }
  if (!options.cardOnly && isOzonUrl(window.location.href)) {
    return normalizeCollectUrl(window.location.href);
  }
  if (!options.cardOnly && isAmazonUrl(window.location.href)) {
    return normalizeCollectUrl(window.location.href);
  }
  if (isWildberriesUrl(window.location.href)) {
    if (!options.cardOnly && isDetailPage()) {
      return normalizeCollectUrl(window.location.href);
    }
    return productId ? buildWildberriesCanonicalUrl(productId) : null;
  }
  if (isPddUrl(window.location.href)) {
    if (!options.cardOnly && isDetailPage()) {
      return normalizeCollectUrl(window.location.href);
    }
    return productId ? buildPddCanonicalUrl(productId) : null;
  }
  const offerId = options.cardOnly ? null : parseOfferIdFromUrl(window.location.href);
  if (offerId) return build1688CanonicalUrl(offerId);
  if (productId && is1688Url(window.location.href)) {
    return build1688CanonicalUrl(productId);
  }
  if (productId && isPddUrl(window.location.href)) {
    return buildPddCanonicalUrl(productId);
  }
  if (productId && /(^|\.)tmall\.com\.?$/.test(window.location.hostname)) {
    return `https://detail.tmall.com/item.htm?id=${productId}`;
  }
  if (productId && /(^|\.)tmall\.hk\.?$/.test(window.location.hostname)) {
    return `https://detail.tmall.hk/item.htm?id=${productId}`;
  }
  if (productId && isOzonUrl(window.location.href)) {
    return options.cardOnly ? `https://www.ozon.ru/product/${productId}/` : normalizeCollectUrl(window.location.href);
  }
  if (productId && isAmazonUrl(window.location.href)) {
    return normalizeCollectUrl(window.location.href);
  }
  if (productId && isWildberriesUrl(window.location.href)) {
    return buildWildberriesCanonicalUrl(productId);
  }
  if (productId) {
    return `https://item.taobao.com/item.htm?id=${productId}`;
  }
  return null;
}

function getCurrentDetailContext() {
  const url = normalizeCollectUrl(window.location.href);
  const productId = getProductIdFromUrl(url);
  return {
    url,
    productId,
    key: getCollectKey(productId, url) || DETAIL_PANEL_COLLECT_KEY,
    platform: detectPlatformFromUrl(url),
  };
}

function getDefaultFabPosition() {
  const fabSize = 64;
  const gap = 16;
  return clampFabPosition({
    left: window.innerWidth - fabSize - gap,
    top: Math.round(window.innerHeight * 0.22),
  });
}

function clampFabPosition(position) {
  const fabSize = 64;
  const gap = 12;
  const nextLeft = Number.isFinite(position?.left) ? position.left : getDefaultFabPosition().left;
  const nextTop = Number.isFinite(position?.top) ? position.top : getDefaultFabPosition().top;

  return {
    left: Math.min(Math.max(gap, nextLeft), Math.max(gap, window.innerWidth - fabSize - gap)),
    top: Math.min(Math.max(gap, nextTop), Math.max(gap, window.innerHeight - fabSize - gap)),
  };
}

async function sendRuntimeMessage(payload, options = {}) {
  const timeoutMs = Number.isFinite(Number(options.timeoutMs))
    ? Math.max(100, Number(options.timeoutMs))
    : null;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      callback();
    };
    if (timeoutMs !== null) {
      timer = window.setTimeout(() => {
        finish(() => reject(new Error("插件后台响应超时")));
      }, timeoutMs);
    }
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          finish(() => reject(new Error(chrome.runtime.lastError.message || "插件通信失败")));
          return;
        }
        finish(() => resolve(response || null));
      });
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

function normalizeResaleMonitorSku(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(Math.trunc(value));
  }
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return trimmed;
  }
  const productMatch = trimmed.match(/\/product\/(?:[^/?#]+-)?(\d+)(?:[/?#]|$)/i);
  return productMatch?.[1] || "";
}

function normalizeResaleMonitorWebPriceCacheRecord(rawRecord, fallbackSku) {
  const sku = normalizeResaleMonitorSku(rawRecord?.sku || fallbackSku);
  const snapshot = rawRecord?.snapshot && typeof rawRecord.snapshot === "object" && !Array.isArray(rawRecord.snapshot)
    ? rawRecord.snapshot
    : null;
  return {
    sku,
    status: snapshot ? "ready" : "missing",
    snapshot,
    cachedAt: Number.isFinite(Number(rawRecord?.cachedAt)) ? Number(rawRecord.cachedAt) : Date.now(),
  };
}

function isFreshResaleMonitorWebPriceRecord(record) {
  return record?.sku &&
    record.status === "ready" &&
    record.snapshot &&
    Date.now() - Number(record.cachedAt || 0) <= RESALE_MONITOR_WEB_PRICE_CACHE_TTL_MS;
}

async function hydrateResaleMonitorWebPriceCache() {
  if (resaleMonitorWebPriceCacheHydrated) {
    return;
  }
  resaleMonitorWebPriceCacheHydrated = true;
  try {
    const result = await chrome.storage.local.get([RESALE_MONITOR_WEB_PRICE_STORAGE_KEY]);
    const rawCache = result?.[RESALE_MONITOR_WEB_PRICE_STORAGE_KEY];
    const cacheObject = rawCache && typeof rawCache === "object" && !Array.isArray(rawCache) ? rawCache : {};
    Object.entries(cacheObject).forEach(([sku, record]) => {
      const normalized = normalizeResaleMonitorWebPriceCacheRecord(record, sku);
      if (isFreshResaleMonitorWebPriceRecord(normalized)) {
        resaleMonitorWebPriceCache.set(normalized.sku, normalized);
      }
    });
  } catch (_) {
    // ignore cache hydration failures
  }
}

async function persistResaleMonitorWebPriceCache() {
  try {
    const entries = Array.from(resaleMonitorWebPriceCache.values())
      .filter(isFreshResaleMonitorWebPriceRecord)
      .slice(-RESALE_MONITOR_WEB_PRICE_CACHE_LIMIT)
      .map((record) => [record.sku, record]);
    await chrome.storage.local.set({
      [RESALE_MONITOR_WEB_PRICE_STORAGE_KEY]: Object.fromEntries(entries),
    });
  } catch (_) {
    // ignore cache persistence failures
  }
}

function parseMaybeJsonObject(value) {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    return value;
  }
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    return value;
  }
}

function extractResaleMonitorWebPriceWidget(payload, sku) {
  const widgetStates = payload?.widgetStates && typeof payload.widgetStates === "object" && !Array.isArray(payload.widgetStates)
    ? payload.widgetStates
    : null;
  if (!widgetStates) {
    return null;
  }

  const expectedPrefix = sku ? `webPrice-${sku}` : "";
  let fallback = null;
  for (const [key, value] of Object.entries(widgetStates)) {
    if (!key.startsWith("webPrice-")) {
      continue;
    }
    const parsedValue = parseMaybeJsonObject(value);
    if (!parsedValue || typeof parsedValue !== "object" || Array.isArray(parsedValue)) {
      continue;
    }
    if (!fallback) {
      fallback = parsedValue;
    }
    if (!expectedPrefix || key.startsWith(expectedPrefix)) {
      return parsedValue;
    }
  }
  return fallback;
}

function collectResaleMonitorSkusFromPayload(payload, output, limit = RESALE_MONITOR_WEB_PRICE_SKU_LIMIT) {
  if (!payload || typeof payload !== "object" || output.size >= limit) {
    return;
  }
  if (Array.isArray(payload)) {
    for (const item of payload) {
      collectResaleMonitorSkusFromPayload(item, output, limit);
      if (output.size >= limit) return;
    }
    return;
  }

  for (const [key, value] of Object.entries(payload)) {
    if (key === "sku" || key === "productId" || key === "product_id") {
      const sku = normalizeResaleMonitorSku(value);
      if (sku) {
        output.add(sku);
      }
    }
    if (key === "productLink" || key === "offerUrl" || key === "url" || key === "link") {
      const sku = normalizeResaleMonitorSku(value);
      if (sku) {
        output.add(sku);
      }
    }
    if (output.size >= limit) {
      return;
    }
  }

  for (const value of Object.values(payload)) {
    collectResaleMonitorSkusFromPayload(parseMaybeJsonObject(value), output, limit);
    if (output.size >= limit) return;
  }
}

/**
 * 查询单个 SKU 的前台价格。合并同 SKU 的并发查询，实际请求使用站内共享许可。
 * @param {string} sku OZON 商品 SKU。
 * @param {object} [options] 补价的请求选项。
 * @returns {Promise<object>} 价格数据或失败原因。
 */
async function fetchResaleMonitorOzonWebPrice(sku, options = {}) {
  await hydrateResaleMonitorWebPriceCache();
  const normalizedSku = normalizeResaleMonitorSku(sku);
  if (!normalizedSku) {
    return { snapshot: null, error: "invalid_sku" };
  }

  const cached = resaleMonitorWebPriceCache.get(normalizedSku);
  if (isFreshResaleMonitorWebPriceRecord(cached)) {
    return { snapshot: cached.snapshot, error: null, cached: true };
  }

  const inflight = resaleMonitorWebPriceInflight.get(normalizedSku);
  if (inflight) {
    return inflight;
  }

  const requestPromise = (async () => {
    const apiUrl = new URL("/api/entrypoint-api.bx/page/json/v2", window.location.origin);
    apiUrl.searchParams.set("url", `/product/${normalizedSku}/`);
    apiUrl.searchParams.set("page_changed", "true");
    const timeoutMs = Math.max(1, Math.trunc(Number(options.timeoutMs || RESALE_MONITOR_WEB_PRICE_REQUEST_TIMEOUT_MS)));
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await globalThis.GoldMinerOzonSellerRequestLimiter.fetchOzon(apiUrl.toString(), {
        credentials: "include",
        signal: controller.signal,
        headers: {
          accept: "application/json, text/plain, */*",
        },
      });
      if (!response.ok) {
        return { snapshot: null, error: `http_${response.status}` };
      }

      let payload = null;
      try {
        payload = await response.json();
      } catch (error) {
        if (error?.name === "AbortError" || error?.name === "TimeoutError") {
          throw error;
        }
        return { snapshot: null, error: "json_parse_failed" };
      }

      if (!payload?.widgetStates || typeof payload.widgetStates !== "object" || Array.isArray(payload.widgetStates)) {
        return { snapshot: null, error: "widget_states_missing" };
      }

      const webPrice = extractResaleMonitorWebPriceWidget(payload, normalizedSku);
      if (!webPrice || typeof webPrice !== "object" || Array.isArray(webPrice)) {
        return { snapshot: null, error: "web_price_missing" };
      }

      const snapshot = {
        sku: normalizedSku,
        cardPrice: webPrice.cardPrice ?? null,
        price: webPrice.price ?? null,
        originalPrice: webPrice.originalPrice ?? null,
        fetchedAt: new Date().toISOString(),
        source: "ozon_entrypoint_product_page",
        raw: webPrice,
      };

      resaleMonitorWebPriceCache.set(normalizedSku, {
        sku: normalizedSku,
        status: "ready",
        snapshot,
        cachedAt: Date.now(),
      });
      return { snapshot, error: null };
    } finally {
      window.clearTimeout(timeoutId);
    }
  })()
    .catch((error) => ({
      snapshot: null,
      error:
        error?.name === "AbortError" || error?.name === "TimeoutError"
          ? "web_price_timeout"
          : (typeof error?.code === "string" && error.code) || (error instanceof Error && error.message) || "request_failed",
    }))
    .finally(() => {
      resaleMonitorWebPriceInflight.delete(normalizedSku);
    });

  resaleMonitorWebPriceInflight.set(normalizedSku, requestPromise);
  return requestPromise;
}

/**
 * 为转售结果补齐前台价格。命中缓存时直接复用，发现登录、验证或限流问题后停止发起新查询。
 * @param {string} baseSku 被监控的主商品 SKU。
 * @param {object} payload 转售列表响应。
 * @returns {Promise<object>} 按 SKU 索引的价格及补价统计。
 */
async function fetchResaleMonitorWebPricesForPayload(baseSku, payload) {
  const skus = new Set();
  const normalizedBaseSku = normalizeResaleMonitorSku(baseSku);
  if (normalizedBaseSku) {
    skus.add(normalizedBaseSku);
  }
  collectResaleMonitorSkusFromPayload(payload, skus, RESALE_MONITOR_WEB_PRICE_SKU_LIMIT);
  await hydrateResaleMonitorWebPriceCache();
  const entries = [];
  const pendingSkus = [];
  const stats = {
    requestedCount: skus.size,
    successCount: 0,
    failureCount: 0,
    failureReasons: {},
  };
  for (const sku of skus) {
    const cached = resaleMonitorWebPriceCache.get(sku);
    if (isFreshResaleMonitorWebPriceRecord(cached)) {
      stats.successCount += 1;
      entries.push([sku, cached.snapshot]);
    } else {
      pendingSkus.push(sku);
    }
  }

  const deadlineMs = Date.now() + RESALE_MONITOR_WEB_PRICE_TOTAL_BUDGET_MS;
  let nextIndex = 0;
  let startedCount = 0;
  let cacheUpdated = false;
  let stopCode = '';
  const workers = Array.from(
    { length: Math.max(1, Math.min(RESALE_MONITOR_WEB_PRICE_CONCURRENCY, pendingSkus.length)) },
    async () => {
      while (!stopCode && nextIndex < pendingSkus.length) {
        const remainingBudgetMs = deadlineMs - Date.now();
        if (remainingBudgetMs <= 0) {
          return;
        }
        const index = nextIndex;
        nextIndex += 1;
        startedCount += 1;
        const sku = pendingSkus[index];
        const result = await fetchResaleMonitorOzonWebPrice(sku, {
          timeoutMs: Math.min(RESALE_MONITOR_WEB_PRICE_REQUEST_TIMEOUT_MS, remainingBudgetMs),
        });
        if (result?.snapshot) {
          stats.successCount += 1;
          if (!result.cached) {
            cacheUpdated = true;
          }
          entries.push([sku, result.snapshot]);
          continue;
        }
        stats.failureCount += 1;
        const reason = String(result?.error || "unknown");
        stats.failureReasons[reason] = (stats.failureReasons[reason] || 0) + 1;
        if (["captcha_required", "ozon_not_logged_in", "permission_denied", "rate_limited", "ozon_redirect"].includes(reason)) {
          stopCode = reason;
          return;
        }
        if (reason !== "web_price_missing" && reason !== "widget_states_missing") {
          console.warn("[Resale Monitor] webPrice fetch failed:", sku, reason);
        }
      }
    },
  );
  await Promise.all(workers);

  const budgetExhaustedCount = pendingSkus.length - startedCount;
  if (budgetExhaustedCount > 0) {
    stats.failureCount += budgetExhaustedCount;
    const reason = stopCode || "web_price_budget_exhausted";
    stats.failureReasons[reason] = (stats.failureReasons[reason] || 0) + budgetExhaustedCount;
  }
  if (cacheUpdated) {
    await persistResaleMonitorWebPriceCache();
  }

  return {
    webPriceBySku: Object.fromEntries(entries),
    webPriceStats: stats,
  };
}

/**
 * 在当前 OZON 标签页查询转售列表并补价，按共享许可和调用超时发出站内请求。
 * @param {object} task 含商品 SKU 和结果回执标识的巡检任务。
 * @returns {Promise<object>} 转售结果或用于回执的失败状态。
 */
async function fetchResaleMonitorOzonPayload(task) {
  const sku = String(task?.sku || "").trim();
  if (!sku) {
    return {
      item_id: task?.item_id || "",
      run_item_id: task?.run_item_id || "",
      status: "failed",
      error_message: "缺少 SKU",
    };
  }

  const apiUrl = new URL("/api/entrypoint-api.bx/page/json/v2", window.location.origin);
  apiUrl.searchParams.set("url", `/modal/otherOffersFromSellers?product_id=${sku}`);
  apiUrl.searchParams.set("page_changed", "true");

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), RESALE_MONITOR_OTHER_OFFERS_REQUEST_TIMEOUT_MS);
  try {
    const response = await globalThis.GoldMinerOzonSellerRequestLimiter.fetchOzon(apiUrl.toString(), {
      credentials: "include",
      signal: controller.signal,
      headers: {
        accept: "application/json, text/plain, */*",
      },
    });
    if (!response.ok) {
      return {
        item_id: task.item_id, run_item_id: task.run_item_id || "", sku,
        status: "failed", failure_code: "failed", status_code: response.status,
        error_message: `Ozon 请求失败（${response.status}）`,
      };
    }
    const payload = await response.json().catch((error) => {
      if (error?.name === "AbortError" || error?.name === "TimeoutError") throw error;
      return null;
    });
    if (!payload) return {
      item_id: task.item_id, run_item_id: task.run_item_id || "", sku,
      status: "failed", failure_code: "json_parse_failed", error_message: "Ozon 前台返回异常",
    };
    const { webPriceBySku, webPriceStats } = await fetchResaleMonitorWebPricesForPayload(sku, payload);
    return {
      item_id: task.item_id,
      run_item_id: task.run_item_id || "",
      sku,
      status: "success",
      payload,
      webPriceBySku,
      webPriceStats,
    };
  } catch (error) {
    // 原生异常的数字 code 不属于巡检状态，超时仍按网络故障规则重试。
    const code = typeof error?.code === "string" ? error.code : "";
    const timedOut = error?.name === "AbortError" || error?.name === "TimeoutError";
    const failureCode = timedOut ? "timeout" : code || "network_failed";
    return {
      item_id: task.item_id,
      run_item_id: task.run_item_id || "",
      sku,
      status: code || "failed",
      status_code: error?.status || null,
      failure_code: failureCode,
      error_message: failureCode === "timeout"
        ? "Ozon 前台响应超时"
        : error instanceof Error ? error.message : "Ozon 前台请求失败",
    };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

/**
 * 用一次受限速的首页请求探测当前 OZON 标签页状态。
 * @returns {Promise<object>} 是否可访问及已识别的登录或验证提示。
 */
async function checkResaleMonitorOzonStatus() {
  if (!isOzonUrl(window.location.href)) {
    return {
      success: false,
      can_access_ozon: false,
      ozon_login_hint: "unknown",
      error: "当前页面不是 Ozon",
    };
  }

  try {
    const response = await globalThis.GoldMinerOzonSellerRequestLimiter.fetchOzon(window.location.origin + "/", {
      credentials: "include", signal: AbortSignal.timeout(4000),
      headers: { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" },
    });
    void response.body?.cancel().catch(() => {});
    return {
      success: response.ok,
      can_access_ozon: response.ok,
      ozon_login_hint: "unknown",
      error: response.ok ? "" : "Ozon 状态检查未获得有效响应",
    };
  } catch (error) {
    return {
      success: false,
      can_access_ozon: false,
      ozon_login_hint: ["ozon_not_logged_in", "captcha_required"].includes(error?.code) ? error.code : "unknown",
      error: error instanceof Error ? error.message : "Ozon 状态检查失败",
    };
  }
}

async function runResaleMonitorPluginChecks(tasks) {
  if (!isOzonUrl(window.location.href) || resaleMonitorPluginCheckInFlight) {
    return {
      success: false,
      error: resaleMonitorPluginCheckInFlight ? "Ozon 巡检正在执行" : "当前页面不是 Ozon",
      results: [],
    };
  }
  resaleMonitorPluginCheckInFlight = true;
  try {
    const results = [];
    for (const task of Array.isArray(tasks) ? tasks : []) {
      results.push(await fetchResaleMonitorOzonPayload(task));
    }
    return {
      success: true,
      results,
    };
  } catch (error) {
    console.warn("[Resale Monitor] plugin check failed:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Ozon 巡检失败",
      results: [],
    };
  } finally {
    resaleMonitorPluginCheckInFlight = false;
  }
}

function bindResaleMonitorCheckMessages() {
  if (resaleMonitorCheckMessagesBound) {
    return;
  }
  resaleMonitorCheckMessagesBound = true;
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request?.type === "PING_RESALE_MONITOR_CHECKS") {
      sendResponse({
        success: true,
        type: "PONG_RESALE_MONITOR_CHECKS",
        request_budget_ready: Boolean(globalThis.GoldMinerOzonSellerRequestLimiter),
        url: window.location.href,
      });
      return false;
    }
    if (request?.type === "CHECK_RESALE_MONITOR_OZON_STATUS") {
      (async () => {
        sendResponse(await checkResaleMonitorOzonStatus());
      })();
      return true;
    }
    if (request?.type !== "RUN_RESALE_MONITOR_CHECKS") {
      return false;
    }
    (async () => {
      sendResponse(await runResaleMonitorPluginChecks(request.tasks));
    })();
    return true;
  });
}

function createEmptyOzonMetricsFields() {
  return OZON_METRIC_FIELDS.reduce((accumulator, field) => {
    accumulator[field.id] = null;
    return accumulator;
  }, {});
}

const OZON_METRICS_ALLOWED_WARNINGS = new Set([
  "打开 seller.ozon.ru 后可补全实时销量和变体指标",
]);

function normalizeOzonMetricsWarnings(rawWarnings) {
  if (!Array.isArray(rawWarnings)) {
    return [];
  }
  return Array.from(
    new Set(
      rawWarnings
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter((warning) => OZON_METRICS_ALLOWED_WARNINGS.has(warning)),
    ),
  );
}

function normalizeOzonMetricsRecord(rawRecord, fallbackSku) {
  const fields = {
    ...createEmptyOzonMetricsFields(),
    ...(rawRecord && typeof rawRecord.fields === "object" && rawRecord.fields !== null ? rawRecord.fields : {}),
  };
  const sku = typeof rawRecord?.sku === "string" && rawRecord.sku.trim()
    ? rawRecord.sku.trim()
    : fallbackSku;
  if (sku) {
    fields.sku = sku;
  }

  return {
    sku,
    status:
      rawRecord?.status === "ready" || rawRecord?.status === "partial" || rawRecord?.status === "missing"
        ? rawRecord.status
        : "missing",
    fields,
    freshness: {
      backendAt: typeof rawRecord?.freshness?.backendAt === "string" ? rawRecord.freshness.backendAt : null,
      sellerAt: typeof rawRecord?.freshness?.sellerAt === "string" ? rawRecord.freshness.sellerAt : null,
    },
    needsSellerSalesSync: rawRecord?.needsSellerSalesSync === true,
    needsSellerVariantSync: rawRecord?.needsSellerVariantSync === true,
    warnings: normalizeOzonMetricsWarnings(rawRecord?.warnings),
    cachedAt:
      Number.isFinite(Number(rawRecord?.cachedAt))
        ? Number(rawRecord.cachedAt)
        : Date.now(),
  };
}

function getCachedOzonMetricsRecord(sku) {
  if (!sku) return null;
  const record = ozonMetricsCache.get(sku);
  if (!record) return null;
  return record;
}

function shouldFetchOzonMetricsRecord(sku) {
  const cachedRecord = getCachedOzonMetricsRecord(sku);
  if (!cachedRecord) return true;
  return Date.now() - cachedRecord.cachedAt > OZON_METRICS_CACHE_TTL_MS;
}

function setCachedOzonMetricsRecord(rawRecord, fallbackSku) {
  const normalizedRecord = normalizeOzonMetricsRecord(rawRecord, fallbackSku);
  if (!normalizedRecord.sku) {
    return null;
  }
  ozonMetricsCache.set(normalizedRecord.sku, normalizedRecord);
  return normalizedRecord;
}

function mergeCachedOzonMetricsRecord(rawRecord, fallbackSku) {
  const normalizedRecord = normalizeOzonMetricsRecord(rawRecord, fallbackSku);
  const existingRecord = getCachedOzonMetricsRecord(normalizedRecord.sku);
  if (!existingRecord) {
    ozonMetricsCache.set(normalizedRecord.sku, normalizedRecord);
    return normalizedRecord;
  }

  const mergedRecord = {
    ...existingRecord,
    ...normalizedRecord,
    fields: {
      ...existingRecord.fields,
      ...normalizedRecord.fields,
    },
    freshness: {
      backendAt: normalizedRecord.freshness.backendAt || existingRecord.freshness.backendAt,
      sellerAt: normalizedRecord.freshness.sellerAt || existingRecord.freshness.sellerAt,
    },
    warnings: Array.from(new Set([...existingRecord.warnings, ...normalizedRecord.warnings])),
    cachedAt: Date.now(),
  };
  ozonMetricsCache.set(mergedRecord.sku, mergedRecord);
  return mergedRecord;
}

function normalizeStoredOzonMetricsCache(rawCache) {
  const cacheObject = rawCache && typeof rawCache === "object" && !Array.isArray(rawCache) ? rawCache : {};
  return Object.entries(cacheObject)
    .map(([sku, record]) => normalizeOzonMetricsRecord(record, sku))
    .filter((record) => record.sku);
}

async function hydrateOzonMetricsCacheFromStorage() {
  try {
    const result = await chrome.storage.local.get([OZON_METRICS_STORAGE_KEY]);
    normalizeStoredOzonMetricsCache(result?.[OZON_METRICS_STORAGE_KEY]).forEach((record) => {
      ozonMetricsCache.set(record.sku, record);
    });
    syncOzonMetricsUi();
  } catch (_) {
    // ignore storage hydration failures
  }
}

function formatOzonMetricValue(fieldId, value) {
  if (value === null || value === undefined || value === "") {
    return "--";
  }

  if (OZON_COMMISSION_FIELD_IDS.has(fieldId) && typeof value === "object" && value !== null) {
    const small = Number(value.leq1500 ?? value.rfbs_leq_1500) || 0;
    const medium = Number(value.leq5000 ?? value.rfbs_leq_5000) || 0;
    const large = Number(value.gt5000 ?? value.rfbs_gt_5000) || 0;
    if (small === 0 && medium === 0 && large === 0) {
      return "--";
    }
    return `${small}% / ${medium}% / ${large}%`;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "--";
  }

  return String(value).trim() || "--";
}

function hasOzonDisplayValue(value) {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === "string") {
    const normalized = value.trim();
    return normalized.length > 0 && normalized !== "--";
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (typeof value === "object") {
    return Object.keys(value).length > 0;
  }
  return true;
}

function getOzonMetricValueTone(fieldId, displayValue) {
  if (!displayValue || displayValue === "--") {
    return "";
  }
  if (fieldId === "salesDynamics") {
    if (displayValue.startsWith("+")) return "is-positive";
    if (displayValue.startsWith("-")) return "is-negative";
  }
  if (fieldId === "nullableRedemptionRate" || fieldId === "soldCount" || fieldId === "soldSum") {
    return "is-accent";
  }
  if (fieldId === "brand" || fieldId === "category") {
    return "is-brand";
  }
  return "";
}

function isOzonCommissionValue(value) {
  if (!value || typeof value !== "object") {
    return false;
  }

  return OZON_COMMISSION_BAND_DEFS.some((band) => {
    const numeric = Number(
      value[band.key] ??
      value[band.key === "leq1500" ? "rfbs_leq_1500" : band.key === "leq5000" ? "rfbs_leq_5000" : "rfbs_gt_5000"],
    );
    return Number.isFinite(numeric) && numeric > 0;
  });
}

function getOzonCommissionTooltipNode() {
  if (ozonCommissionTooltipNode?.isConnected) {
    return ozonCommissionTooltipNode;
  }

  const tooltip = document.createElement("div");
  tooltip.className = "goldminer-ozon-metrics-tooltip";
  tooltip.hidden = true;
  document.body.appendChild(tooltip);
  ozonCommissionTooltipNode = tooltip;

  if (!ozonCommissionTooltipListenersBound) {
    window.addEventListener("scroll", hideOzonCommissionTooltip, true);
    window.addEventListener("resize", hideOzonCommissionTooltip);
    ozonCommissionTooltipListenersBound = true;
  }

  return tooltip;
}

function hideOzonCommissionTooltip() {
  const tooltip = getOzonCommissionTooltipNode();
  tooltip.hidden = true;
  tooltip.textContent = "";
}

function showOzonCommissionTooltip(target, text) {
  if (!target || !text) {
    hideOzonCommissionTooltip();
    return;
  }

  const tooltip = getOzonCommissionTooltipNode();
  tooltip.textContent = text;
  tooltip.hidden = false;

  const targetRect = target.getBoundingClientRect();
  const tooltipRect = tooltip.getBoundingClientRect();
  const left = Math.min(
    Math.max(8, targetRect.left + targetRect.width / 2 - tooltipRect.width / 2),
    window.innerWidth - tooltipRect.width - 8,
  );
  const top = Math.max(8, targetRect.top - tooltipRect.height - 8);

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

function createOzonCommissionValueNode(value) {
  const container = document.createElement("span");
  container.className = "goldminer-ozon-metrics-commission";

  if (!isOzonCommissionValue(value)) {
    const fallbackNode = document.createElement("span");
    fallbackNode.className = "goldminer-ozon-metrics-value";
    fallbackNode.textContent = "--";
    container.appendChild(fallbackNode);
    return container;
  }

  OZON_COMMISSION_BAND_DEFS.forEach((band) => {
    const numeric = Number(
      value[band.key] ??
      value[band.key === "leq1500" ? "rfbs_leq_1500" : band.key === "leq5000" ? "rfbs_leq_5000" : "rfbs_gt_5000"],
    ) || 0;
    const chip = document.createElement("span");
    chip.className = `goldminer-ozon-metrics-commission-chip ${band.tone}`;
    chip.tabIndex = 0;
    chip.textContent = `${numeric}%`;
    chip.addEventListener("mouseenter", () => {
      showOzonCommissionTooltip(chip, band.title);
    });
    chip.addEventListener("mouseleave", hideOzonCommissionTooltip);
    chip.addEventListener("focus", () => {
      showOzonCommissionTooltip(chip, band.title);
    });
    chip.addEventListener("blur", hideOzonCommissionTooltip);
    container.appendChild(chip);
  });

  return container;
}

function createOzonMetricsRow(field, value, options = {}) {
  const row = document.createElement("div");
  row.className = "goldminer-ozon-metrics-row";
  if (options.blurred) {
    row.classList.add("is-blurred");
  }

  const label = document.createElement("span");
  label.className = "goldminer-ozon-metrics-label";
  label.textContent = `${field.label}`;

  row.appendChild(label);

  if (OZON_COMMISSION_FIELD_IDS.has(field.id)) {
    row.classList.add("goldminer-ozon-metrics-row--commission");
    row.appendChild(createOzonCommissionValueNode(value));
    return row;
  }

  const displayValue = formatOzonMetricValue(field.id, value);
  const valueNode = document.createElement("span");
  valueNode.className = "goldminer-ozon-metrics-value";
  const toneClass = getOzonMetricValueTone(field.id, displayValue);
  if (toneClass) {
    valueNode.classList.add(toneClass);
  }
  valueNode.textContent = displayValue;

  row.appendChild(valueNode);
  return row;
}

function getOzonCookieGateMessage(options = {}) {
  if (!runtimeState.erpLoggedIn) {
    return null;
  }
  void options;
  return null;
}

function recordHasVisibleOzonMetrics(record) {
  if (!record?.fields) {
    return false;
  }
  return OZON_METRIC_FIELDS.some((field) =>
    field.id !== "sku" &&
    hasOzonDisplayValue(record.fields[field.id]),
  );
}

function recordHasMissingOzonMetrics(record) {
  if (!record?.fields) {
    return true;
  }
  return OZON_METRIC_FIELDS.some((field) =>
    field.id !== "sku" &&
    formatOzonMetricValue(field.id, record.fields[field.id]) === "--",
  );
}

function shouldShowOzonMetricsCardLoading(sku, record, options = {}) {
  if (!sku || !recordHasMissingOzonMetrics(record)) {
    return false;
  }
  if (options.gateMessage || options.failureMessage) {
    return false;
  }
  return ozonMetricsLoadingSkus.has(sku) || ozonMetricsRefreshingSkus.has(sku);
}

function appendOzonMetricsLoadingFooter(card) {
  const footer = document.createElement("div");
  footer.className = "goldminer-ozon-metrics-footer goldminer-ozon-metrics-footer--loading";

  const text = document.createElement("span");
  text.className = "goldminer-ozon-metrics-loading-text";
  text.textContent = "部分指标正在同步...";
  footer.appendChild(text);

  const progress = document.createElement("span");
  progress.className = "goldminer-ozon-metrics-loading-progress";
  progress.setAttribute("aria-hidden", "true");
  footer.appendChild(progress);

  card.appendChild(footer);
}

function setOzonMetricsFailureMessage(skus, message) {
  const normalizedMessage = typeof message === "string" && message.trim()
    ? message.trim()
    : "读取 Ozon 指标失败，请稍后重试";
  (Array.isArray(skus) ? skus : []).forEach((sku) => {
    if (sku) {
      ozonMetricsFailureMessages.set(sku, normalizedMessage);
    }
  });
}

function clearOzonMetricsFailureMessage(sku) {
  if (sku) {
    ozonMetricsFailureMessages.delete(sku);
  }
}

function getOzonMetricsFailureMessage(sku) {
  return sku ? ozonMetricsFailureMessages.get(sku) || "" : "";
}

function renderOzonMetricsCookieGate(container, sku, context, message) {
  container.textContent = "";
  container.dataset.state = "cookie-required";

  const card = document.createElement("div");
  card.className = `goldminer-ozon-metrics-card goldminer-ozon-metrics-card--${context} is-cookie-required`;

  const header = document.createElement("div");
  header.className = "goldminer-ozon-metrics-header";

  const title = document.createElement("div");
  title.className = "goldminer-ozon-metrics-title";
  title.textContent = "黄金矿工指标";

  const status = document.createElement("span");
  status.className = "goldminer-ozon-metrics-status is-cookie-required";
  status.textContent = "待同步";

  header.appendChild(title);
  header.appendChild(status);
  card.appendChild(header);

  const body = document.createElement("div");
  body.className = "goldminer-ozon-metrics-body";
  OZON_METRIC_FIELDS.forEach((field) => {
    body.appendChild(createOzonMetricsRow(
      field,
      field.id === "sku" ? sku : "--",
      { blurred: field.id !== "sku" },
    ));
  });
  card.appendChild(body);

  const gate = document.createElement("div");
  gate.className = "goldminer-ozon-metrics-gate";
  const text = document.createElement("div");
  text.className = "goldminer-ozon-metrics-gate-text";
  text.textContent = message;
  gate.appendChild(text);
  card.appendChild(gate);

  container.appendChild(card);
}

function renderOzonMetricsPlaceholder(container, context, message, options = {}) {
  container.textContent = "";
  container.dataset.state = context;
  const body = document.createElement("div");
  body.className = "goldminer-ozon-metrics-empty";
  const text = document.createElement("div");
  text.textContent = message;
  body.appendChild(text);
  void options;
  container.appendChild(body);
}

function renderOzonMetricsRecord(container, sku, context) {
  if (!container) return;

  const cachedRecord = getCachedOzonMetricsRecord(sku);
  const gateMessage = getOzonCookieGateMessage({ includeUnknown: !cachedRecord || !recordHasVisibleOzonMetrics(cachedRecord) });
  const failureMessage = getOzonMetricsFailureMessage(sku);

  if (cachedRecord) {
    if (!recordHasVisibleOzonMetrics(cachedRecord) && gateMessage) {
      renderOzonMetricsCookieGate(container, sku, context, gateMessage);
      return;
    }
    if (!recordHasVisibleOzonMetrics(cachedRecord) && failureMessage) {
      renderOzonMetricsPlaceholder(container, context, failureMessage, {
        sku,
      });
      return;
    }

    container.textContent = "";
    container.dataset.state = cachedRecord.status;

    const showCardLoading = shouldShowOzonMetricsCardLoading(sku, cachedRecord, {
      gateMessage,
      failureMessage,
    });
    const card = document.createElement("div");
    card.className = `goldminer-ozon-metrics-card goldminer-ozon-metrics-card--${context}`;
    if (showCardLoading) {
      card.classList.add("is-loading");
    }

    const header = document.createElement("div");
    header.className = "goldminer-ozon-metrics-header";

    const title = document.createElement("div");
    title.className = "goldminer-ozon-metrics-title";
    title.textContent = "黄金矿工指标";

    const status = document.createElement("span");
    status.className = "goldminer-ozon-metrics-status";
    status.textContent =
      showCardLoading
        ? "同步中"
        : cachedRecord.status === "ready"
        ? "已同步"
        : cachedRecord.status === "partial"
          ? "部分同步"
          : "待补全";

    header.appendChild(title);
    header.appendChild(status);
    card.appendChild(header);

    const body = document.createElement("div");
    body.className = "goldminer-ozon-metrics-body";
    OZON_METRIC_FIELDS.forEach((field) => {
      body.appendChild(createOzonMetricsRow(field, cachedRecord.fields[field.id]));
    });
    card.appendChild(body);

    if (cachedRecord.warnings.length > 0) {
      const footer = document.createElement("div");
      footer.className = "goldminer-ozon-metrics-footer";
      footer.textContent = cachedRecord.warnings[0];
      card.appendChild(footer);
    }

    if (showCardLoading) {
      appendOzonMetricsLoadingFooter(card);
    }

    container.appendChild(card);
    return;
  }

  if (ozonMetricsLoadingSkus.has(sku)) {
    renderOzonMetricsPlaceholder(container, context, "正在加载 Ozon 指标...");
    return;
  }

  if (!runtimeState.erpLoggedIn) {
    renderOzonMetricsPlaceholder(container, context, "登录后可刷新实时 Ozon 指标");
    return;
  }

  if (gateMessage) {
    renderOzonMetricsCookieGate(container, sku, context, gateMessage);
    return;
  }

  if (failureMessage) {
    renderOzonMetricsPlaceholder(container, context, failureMessage);
    return;
  }

  renderOzonMetricsPlaceholder(container, context, "等待加载 Ozon 指标");
}

function renderOzonMetricsRecordSafely(container, sku, context) {
  try {
    renderOzonMetricsRecord(container, sku, context);
  } catch (error) {
    console.error("[Ozon Metrics] render failed:", {
      sku,
      context,
      error,
    });
    try {
      renderOzonMetricsCookieGate(
        container,
        sku,
        context,
        getOzonCookieGateMessage({ includeUnknown: true }) || "请打开 Ozon Seller 后台后自动同步指标",
      );
    } catch (fallbackError) {
      console.error("[Ozon Metrics] fallback render failed:", fallbackError);
      if (container) {
        container.textContent = "";
        container.dataset.state = "render-error";
        const fallback = document.createElement("div");
        fallback.className = "goldminer-ozon-metrics-empty";
        fallback.textContent = "请打开 Ozon Seller 后台后自动同步指标";
        container.appendChild(fallback);
      }
    }
  }
}

function normalizeOzonCookieBindingStatus(value) {
  return value === "valid" || value === "invalid" || value === "missing" || value === "unchecked"
    ? value
    : "unknown";
}

function applyOzonCookieBindingState(state) {
  const status = normalizeOzonCookieBindingStatus(state?.status);
  runtimeState.ozonCookieBindingStatus = status;
  runtimeState.ozonCookieBindingReason =
    typeof state?.failureReason === "string" && state.failureReason.trim()
      ? state.failureReason.trim()
      : "";
  runtimeState.ozonCookieBindingStateAt = Date.now();
  syncOzonMetricsUi();
  renderFloatingUi();
}

function updateOzonCookieBindingStateFromMetricsFailure(failure) {
  const code = typeof failure?.code === "string" ? failure.code.trim() : "";
  if (!code.startsWith("ozon_cookie_")) {
    return;
  }

  runtimeState.ozonCookieBindingStatus =
    code === "ozon_cookie_invalid"
      ? "invalid"
      : code === "ozon_cookie_unchecked"
        ? "unchecked"
        : "missing";
  runtimeState.ozonCookieBindingReason =
    (typeof failure?.error === "string" && failure.error.trim()) ||
    (typeof failure?.message === "string" && failure.message.trim()) ||
    "";
  runtimeState.ozonCookieBindingStateAt = Date.now();
  syncOzonMetricsUi();
  renderFloatingUi();
}

async function requestOzonCookieBindingState(options = {}) {
  if (!runtimeState.erpLoggedIn || !isOzonUrl(window.location.href)) {
    return null;
  }
  const now = Date.now();
  if (
    options.force !== true &&
    runtimeState.ozonCookieBindingStatus !== "unknown" &&
    now - runtimeState.ozonCookieBindingStateAt < 60_000
  ) {
    return {
      status: runtimeState.ozonCookieBindingStatus,
      failureReason: runtimeState.ozonCookieBindingReason,
    };
  }
  if (runtimeState.ozonCookieBindingStatePromise) {
    return runtimeState.ozonCookieBindingStatePromise;
  }

  runtimeState.ozonCookieBindingStatePromise = sendRuntimeMessage({
    type: "GET_OZON_COOKIE_BINDING_STATE",
    currentUrl: window.location.href,
  }).then((response) => {
    if (response?.success) {
      applyOzonCookieBindingState(response);
      return response;
    }
    runtimeState.ozonCookieBindingStatus = "missing";
    runtimeState.ozonCookieBindingReason = response?.error || "";
    runtimeState.ozonCookieBindingStateAt = Date.now();
    syncOzonMetricsUi();
    return response;
  }).catch((error) => {
    runtimeState.ozonCookieBindingStatus = "unknown";
    runtimeState.ozonCookieBindingReason = error instanceof Error ? error.message : "";
    runtimeState.ozonCookieBindingStateAt = Date.now();
    return null;
  }).finally(() => {
    runtimeState.ozonCookieBindingStatePromise = null;
  });

  return runtimeState.ozonCookieBindingStatePromise;
}

function getVisibleOzonMetricSkus() {
  return Array.from(
    new Set(
      Array.from(document.querySelectorAll(".goldminer-ozon-metrics[data-metrics-sku]"))
        .map((container) => container.dataset.metricsSku || "")
        .filter(Boolean),
    ),
  ).slice(0, OZON_METRICS_FAST_LIMIT);
}

async function handleBindOzonSellerCookie(skus = []) {
  if (runtimeState.ozonCookieBindingInFlight) {
    return;
  }

  runtimeState.ozonCookieBindingInFlight = true;
  syncOzonMetricsUi();
  renderFloatingUi();

  try {
    const response = await sendRuntimeMessage({
      type: "BIND_OZON_SELLER_COOKIE",
      currentUrl: window.location.href,
    });
    if (!response?.success) {
      runtimeState.ozonCookieBindingStatus =
        response?.code === "ozon_cookie_invalid" ? "invalid" : "missing";
      runtimeState.ozonCookieBindingReason = response?.error || "绑定 Ozon Cookie 失败";
      runtimeState.ozonCookieBindingStateAt = Date.now();
      showCollectToast(runtimeState.ozonCookieBindingReason, "error", 5200);
      return;
    }

    const status = normalizeOzonCookieBindingStatus(response?.status || response?.data?.status);
    runtimeState.ozonCookieBindingStatus = status === "unknown" ? "valid" : status;
    runtimeState.ozonCookieBindingReason = response?.failureReason || response?.data?.failureReason || "";
    runtimeState.ozonCookieBindingStateAt = Date.now();

    const storeName = response?.storeName || response?.data?.storeName || response?.data?.store_name || "";
    await requestOzonCookieBindingState({ force: true });

    if (runtimeState.ozonCookieBindingStatus !== "valid") {
      showCollectToast(
        runtimeState.ozonCookieBindingReason || "Ozon Cookie 尚未验证通过，请重新添加",
        runtimeState.ozonCookieBindingStatus === "invalid" ? "error" : "warning",
        5200,
      );
      return;
    }

    showCollectToast(storeName ? `已绑定到店铺：${storeName}` : "Ozon Cookie 已绑定", "success", 4200);

    const refreshSkus = Array.from(new Set([...(Array.isArray(skus) ? skus : []), ...getVisibleOzonMetricSkus()]))
      .filter(Boolean)
      .slice(0, OZON_METRICS_FAST_LIMIT);
    if (refreshSkus.length > 0) {
      await requestOzonMetricsRefresh(refreshSkus, "list");
      void requestOzonMetricsFast(refreshSkus, "list");
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "绑定 Ozon Cookie 失败";
    runtimeState.ozonCookieBindingStatus = "missing";
    runtimeState.ozonCookieBindingReason = message;
    runtimeState.ozonCookieBindingStateAt = Date.now();
    showCollectToast(message, "error", 5200);
  } finally {
    runtimeState.ozonCookieBindingInFlight = false;
    syncOzonMetricsUi();
    renderFloatingUi();
  }
}

async function requestOzonMetricsFast(skus, context = "list") {
  const requestSkus = Array.from(new Set(skus.filter(Boolean)))
    .filter((sku) => !ozonMetricsLoadingSkus.has(sku))
    .slice(0, OZON_METRICS_FAST_LIMIT);
  if (requestSkus.length === 0) {
    return [];
  }

  requestSkus.forEach((sku) => ozonMetricsLoadingSkus.add(sku));
  syncOzonMetricsUi();

  try {
    const response = await sendRuntimeMessage({
      type: "GET_OZON_DISPLAY_METRICS_FAST",
      skus: requestSkus,
      context,
      currentUrl: window.location.href,
    });

    if (!response?.success) {
      updateOzonCookieBindingStateFromMetricsFailure(response);
      setOzonMetricsFailureMessage(requestSkus, response?.error || "读取 Ozon 指标失败，请稍后重试");
      return [];
    }

    const rawItems = Array.isArray(response?.data?.items) ? response.data.items : [];
    requestSkus.forEach((sku) => {
      const matchedItem = rawItems.find((item) => item?.sku === sku) || null;
      if (matchedItem) {
        clearOzonMetricsFailureMessage(sku);
        setCachedOzonMetricsRecord(matchedItem, sku);
      }
    });
    return rawItems;
  } catch (error) {
    updateOzonCookieBindingStateFromMetricsFailure(error);
    setOzonMetricsFailureMessage(
      requestSkus,
      error instanceof Error ? error.message : "读取 Ozon 指标失败，请稍后重试",
    );
    return [];
  } finally {
    requestSkus.forEach((sku) => ozonMetricsLoadingSkus.delete(sku));
    syncOzonMetricsUi();
  }
}

async function requestOzonMetricsRefresh(skus, context = "list") {
  const requestSkus = Array.from(new Set(skus.filter(Boolean)))
    .filter((sku) => !ozonMetricsRefreshingSkus.has(sku))
    .slice(0, OZON_METRICS_FAST_LIMIT);
  if (requestSkus.length === 0) {
    return;
  }

  requestSkus.forEach((sku) => ozonMetricsRefreshingSkus.add(sku));
  syncOzonMetricsUi();
  try {
    await sendRuntimeMessage({
      type: "REFRESH_OZON_DISPLAY_METRICS",
      skus: requestSkus,
      context,
      currentUrl: window.location.href,
    });
  } catch (_) {
    // ignore refresh queue failures; fast path still renders cached data
  } finally {
    window.setTimeout(() => {
      requestSkus.forEach((sku) => ozonMetricsRefreshingSkus.delete(sku));
      syncOzonMetricsUi();
    }, 20_000);
  }
}

function ensureOzonMetricsContainer(target, sku, context) {
  if (!target || !sku) return null;

  const selector = `.goldminer-ozon-metrics[data-metrics-context="${context}"]`;
  let container = target.querySelector(selector);
  let shouldRender = false;
  if (!container) {
    container = document.createElement("section");
    container.className = `goldminer-ozon-metrics goldminer-ozon-metrics--${context}`;
    container.dataset.metricsContext = context;
    shouldRender = true;
    if (context === "list") {
      const collectButton = target.querySelector(".goldminer-collect-btn");
      if (collectButton?.parentElement === target) {
        target.insertBefore(container, collectButton);
      } else {
        target.appendChild(container);
      }
      target.classList.add("goldminer-ozon-metrics-host");
    } else {
      target.appendChild(container);
    }
  }

  if (container.dataset.metricsSku !== sku) {
    container.dataset.metricsSku = sku;
    shouldRender = true;
  }
  if (shouldRender) renderOzonMetricsRecordSafely(container, sku, context);
  return container;
}

function ensureOzonDetailMetricsContainer() {
  if (!isOzonUrl(window.location.href) || !isDetailPage()) {
    return null;
  }

  const sku = parseOzonSkuFromUrl(window.location.href);
  if (!sku) {
    return null;
  }

  let container = document.getElementById(OZON_DETAIL_METRICS_ROOT_ID);
  const primaryAnchor = document.querySelector('div[data-widget="webSale"]');
  const fallbackAnchor =
    document.querySelector('[data-widget="webStickyProducts"]') ||
    document.querySelector('main') ||
    document.body;

  const anchor = primaryAnchor?.parentElement || fallbackAnchor;
  if (!anchor) {
    return null;
  }

  if (!container) {
    container = document.createElement("section");
    container.id = OZON_DETAIL_METRICS_ROOT_ID;
    container.className = "goldminer-ozon-metrics goldminer-ozon-metrics--detail";
  }

  if (primaryAnchor?.parentElement) {
    const insertionParent = primaryAnchor.parentElement;
    if (container.parentElement !== insertionParent) {
      insertionParent.insertBefore(container, primaryAnchor.nextSibling);
    }
  } else if (container.parentElement !== anchor) {
    anchor.appendChild(container);
  }

  container.dataset.metricsContext = "detail";
  container.dataset.metricsSku = sku;
  renderOzonMetricsRecordSafely(container, sku, "detail");
  return { sku, container };
}

function syncOzonMetricsUi() {
  if (!isOzonUrl(window.location.href)) {
    return;
  }

  document.querySelectorAll(".goldminer-ozon-metrics[data-metrics-sku]").forEach((container) => {
    const sku = container.dataset.metricsSku || "";
    const context = container.dataset.metricsContext || "list";
    renderOzonMetricsRecordSafely(container, sku, context);
  });
}

function ensureOzonMetricsVisibilityObserver() {
  if (ozonMetricsVisibilityObserver || typeof IntersectionObserver !== "function") {
    return ozonMetricsVisibilityObserver;
  }
  ozonMetricsVisibilityObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        ozonMetricsVisibleContainers.add(entry.target);
      } else {
        ozonMetricsVisibleContainers.delete(entry.target);
      }
    });
    queueVisibleOzonMetricsFetch();
  }, {
    root: null,
    rootMargin: OZON_METRICS_VIEWPORT_MARGIN,
    threshold: 0,
  });
  return ozonMetricsVisibilityObserver;
}

function registerViewportMetricsContainers({ selector, ensureObserver, observedContainers, visibleContainers }) {
  const observer = ensureObserver();
  document.querySelectorAll(selector).forEach((container) => {
    if (observedContainers.has(container)) return;
    observedContainers.add(container);
    if (observer) {
      observer.observe(container);
    } else {
      visibleContainers.add(container);
    }
  });
  Array.from(visibleContainers).forEach((container) => {
    if (!container.isConnected) visibleContainers.delete(container);
  });
}

function registerOzonMetricsVisibilityContainers() {
  registerViewportMetricsContainers({
    selector: '.goldminer-ozon-metrics[data-metrics-context="list"]',
    ensureObserver: ensureOzonMetricsVisibilityObserver,
    observedContainers: ozonMetricsObservedContainers,
    visibleContainers: ozonMetricsVisibleContainers,
  });
}

async function flushVisibleOzonMetricsFetch() {
  if (!isOzonUrl(window.location.href)) {
    syncOzonMetricsUi();
    return;
  }

  registerOzonMetricsVisibilityContainers();
  const listSkus = [];
  ozonMetricsVisibleContainers.forEach((container) => {
    const sku = container.dataset.metricsSku || "";
    if (sku && shouldFetchOzonMetricsRecord(sku)) {
      listSkus.push(sku);
    }
  });

  const detailContext = ensureOzonDetailMetricsContainer();
  const detailSku = detailContext?.sku || "";

  syncOzonMetricsUi();

  const detailSkus = detailSku && shouldFetchOzonMetricsRecord(detailSku) ? [detailSku] : [];
  const visibleListSkus = Array.from(new Set(listSkus.filter((sku) => sku !== detailSku)))
    .slice(0, Math.max(0, OZON_METRICS_FAST_LIMIT - detailSkus.length));

  if (detailSkus.length > 0) {
    const items = await requestOzonMetricsFast(detailSkus, "detail");
    const refreshSkus = items
      .filter((item) => item?.needsSellerSalesSync === true || item?.needsSellerVariantSync === true)
      .map((item) => item.sku)
      .filter(Boolean);
    if (refreshSkus.length > 0) {
      void requestOzonMetricsRefresh(refreshSkus, "detail");
    }
  }

  if (visibleListSkus.length > 0) {
    const items = await requestOzonMetricsFast(visibleListSkus, "list");
    const refreshSkus = items
      .filter((item) => item?.needsSellerSalesSync === true || item?.needsSellerVariantSync === true)
      .map((item) => item.sku)
      .filter(Boolean);
    if (refreshSkus.length > 0) {
      void requestOzonMetricsRefresh(refreshSkus, "list");
    }
  }
}

function queueVisibleOzonMetricsFetch() {
  window.clearTimeout(ozonMetricsFetchTimer);
  ozonMetricsFetchTimer = window.setTimeout(() => {
    void flushVisibleOzonMetricsFetch();
  }, OZON_METRICS_FETCH_DEBOUNCE_MS);
}

function bindMetricsMessageEvents() {
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== window.location.origin ||
      event.data?.type !== "GOLDMINER_WB_NATIVE_METRICS_READY" || !isWildberriesUrl(window.location.href)) return;
    // 通知只触发受现有可见区域调度约束的读取，商品数据仍由后台从来源标签页获取。
    const skus = Array.isArray(event.data.skus) ? event.data.skus.slice(0, 300) : [];
    skus.filter(sku => typeof sku === "string" && /^\d+$/.test(sku)).forEach((sku) => {
      if (getWildberriesMetricRecord(sku)) setWildberriesMetricRecord(sku, { basicAt: 0, basicRetryAt: 0 });
    });
    queueVisibleWildberriesMetricsFetch();
  });
  chrome.runtime.onMessage.addListener((message) => {
    if (!message) {
      return false;
    }

    if (message.type === "WILDBERRIES_EXCHANGE_RATE_PATCH") {
      const rateValue = readWildberriesMetricNumber(message?.exchangeRate?.rateValue);
      const previousRateValue = readWildberriesMetricNumber(wildberriesExchangeRate?.rateValue);
      if (rateValue !== null && rateValue !== previousRateValue) {
        wildberriesExchangeRate = {
          ...message.exchangeRate,
          rateValue,
        };
        console.info("[WB Metrics] exchange rate patch applied", {
          effectiveDate: message.exchangeRate?.effectiveDate || null,
        });
        syncWildberriesMetricsUi();
      }
      return false;
    }

    if (message.type === "OZON_COOKIE_BINDING_STATE") {
      applyOzonCookieBindingState(message.state || {});
      return false;
    }

    if (message.type === "OZON_SELLER_METRICS_STATUS") {
      const skus = Array.isArray(message.skus) ? message.skus.filter(Boolean) : [];
      const messageText =
        typeof message.message === "string" && message.message.trim()
          ? message.message.trim()
          : "Ozon Seller 指标同步失败，稍后自动重试";
      runtimeState.ozonSellerMetricsStatus =
        typeof message.code === "string" && message.code.trim()
          ? message.code.trim()
          : "seller_request_failed";
      runtimeState.ozonSellerMetricsReason = messageText;
      runtimeState.ozonSellerMetricsStateAt = Date.now();
      setOzonMetricsFailureMessage(skus, messageText);
      skus.forEach((sku) => {
        ozonMetricsLoadingSkus.delete(sku);
        ozonMetricsRefreshingSkus.delete(sku);
      });
      syncOzonMetricsUi();
      return false;
    }

    if (message.type !== "OZON_DISPLAY_METRICS_PATCH") {
      return false;
    }

    const items = Array.isArray(message.items) ? message.items : [];
    items.forEach((item) => {
      mergeCachedOzonMetricsRecord(item, item?.sku || "");
      if (item?.sku) {
        ozonMetricsLoadingSkus.delete(item.sku);
        ozonMetricsRefreshingSkus.delete(item.sku);
      }
    });
    syncOzonMetricsUi();
    return false;
  });
}

function readWildberriesMetricNumber(value, options = {}) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  if (parsed > 0 || (options.allowZero === true && parsed === 0)) return parsed;
  return null;
}

function readWildberriesOfferPriceRub(product) {
  const sizes = Array.isArray(product?.sizes) ? product.sizes : [];
  for (const size of sizes) {
    const rawPrice = [size?.price?.product, size?.price?.total, size?.price?.basic]
      .map((value) => readWildberriesMetricNumber(value))
      .find((value) => value !== null);
    if (rawPrice !== undefined) return rawPrice / 100;
  }
  const legacyPrice = [product?.salePriceU, product?.priceU]
    .map((value) => readWildberriesMetricNumber(value))
    .find((value) => value !== null);
  return legacyPrice === undefined ? null : legacyPrice / 100;
}

function normalizeWildberriesBasicMetric(raw, fallbackSku = "") {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const sku = String(raw?.sku || fallbackSku || "").trim();
  if (!/^\d+$/.test(sku)) return null;
  const normalized = {
    sku,
    title: typeof raw?.title === "string" ? raw.title.trim() : "",
    brand: typeof raw?.brand === "string" ? raw.brand.trim() : "",
    priceRub: readWildberriesMetricNumber(raw?.priceRub),
    stock: readWildberriesMetricNumber(raw?.stock, { allowZero: true }),
    rating: readWildberriesMetricNumber(raw?.rating, { allowZero: true }),
    reviewCount: readWildberriesMetricNumber(raw?.reviewCount, { allowZero: true }),
    weightKg: readWildberriesMetricNumber(raw?.weightKg),
    matchId: readWildberriesMetricNumber(raw?.matchId, { allowZero: true }) || 0,
    supplierId: readWildberriesMetricNumber(raw?.supplierId, { allowZero: true }) || 0,
  };
  const hasPayload = Boolean(
    normalized.title ||
    normalized.brand ||
    normalized.priceRub !== null ||
    normalized.stock !== null ||
    normalized.rating !== null ||
    normalized.reviewCount !== null ||
    normalized.weightKg !== null ||
    normalized.matchId > 0 ||
    normalized.supplierId > 0
  );
  return hasPayload ? normalized : null;
}

function normalizeWildberriesOffer(raw) {
  const sku = String(raw?.sku ?? raw?.nmId ?? raw?.id ?? "").trim();
  if (!/^\d+$/.test(sku)) return null;
  const supplierId = readWildberriesMetricNumber(raw?.supplierId, { allowZero: true }) || 0;
  const seller = String(raw?.seller ?? raw?.supplier ?? raw?.brand ?? "").trim() || "未知卖家";
  const priceRub = raw?.priceRub !== undefined
    ? readWildberriesMetricNumber(raw.priceRub)
    : readWildberriesOfferPriceRub(raw);
  const rating = [raw?.reviewRating, raw?.nmReviewRating, raw?.rating]
    .map((value) => readWildberriesMetricNumber(value, { allowZero: true }))
    .find((value) => value !== null);
  const reviewCount = [raw?.nmFeedbacks, raw?.feedbacks, raw?.reviewCount]
    .map((value) => readWildberriesMetricNumber(value, { allowZero: true }))
    .find((value) => value !== null);
  return {
    sku,
    seller,
    supplierId,
    brand: String(raw?.brand || "").trim(),
    priceRub,
    rating: rating === undefined ? null : rating,
    reviewCount: reviewCount === undefined ? null : reviewCount,
  };
}

function normalizeWildberriesOffersData(raw) {
  if (!raw || typeof raw !== "object") return null;
  const offersBySku = new Map();
  (Array.isArray(raw.offers) ? raw.offers : []).forEach((item) => {
    const offer = normalizeWildberriesOffer(item);
    if (offer && !offersBySku.has(offer.sku)) offersBySku.set(offer.sku, offer);
  });
  const offers = Array.from(offersBySku.values()).sort((left, right) => {
    if (left.priceRub === null) return 1;
    if (right.priceRub === null) return -1;
    return left.priceRub - right.priceRub;
  });
  const prices = offers.map((offer) => offer.priceRub).filter((price) => Number.isFinite(price) && price > 0);
  return {
    count: Math.max(0, Math.trunc(Number(raw.count) || offers.length)),
    offers,
    minPriceRub: prices.length > 0 ? Math.min(...prices) : null,
    maxPriceRub: prices.length > 0 ? Math.max(...prices) : null,
  };
}

function normalizeStoredWildberriesMetricRecord(raw, fallbackSku = "") {
  const sku = String(raw?.sku || fallbackSku || "").trim();
  if (!/^\d+$/.test(sku)) return null;
  const basic = raw?.basic && typeof raw.basic === "object" && !Array.isArray(raw.basic)
    ? normalizeWildberriesBasicMetric(raw.basic, sku)
    : null;
  const basicStatus = basic
    ? "ready"
    : (raw?.basicStatus === "unavailable" ? "unavailable" : "idle");
  const offersStatus = ["idle", "loading", "ready", "empty", "unavailable"].includes(raw?.offersStatus)
    ? raw.offersStatus
    : "idle";
  return {
    sku,
    basic,
    basicStatus,
    basicAt: Number(raw?.basicAt) || 0,
    basicErrorCode: typeof raw?.basicErrorCode === "string" ? raw.basicErrorCode : "",
    basicRetryAt: Number(raw?.basicRetryAt) || 0,
    basicFailureCount: Math.max(0, Math.trunc(Number(raw?.basicFailureCount) || 0)),
    offers: normalizeWildberriesOffersData(raw?.offers),
    offersStatus: offersStatus === "loading" ? "idle" : offersStatus,
    offersAt: Number(raw?.offersAt) || 0,
    offersErrorCode: typeof raw?.offersErrorCode === "string" ? raw.offersErrorCode : "",
    offersRetryAt: Number(raw?.offersRetryAt) || 0,
    updatedAt: Number(raw?.updatedAt) || 0,
  };
}

function getWildberriesMetricRecord(sku) {
  const normalizedSku = String(sku || "").trim();
  if (!normalizedSku) return null;
  return wildberriesMetricsCache.get(normalizedSku) || null;
}

function setWildberriesMetricRecord(sku, patch) {
  const normalizedSku = String(sku || "").trim();
  if (!normalizedSku) return null;
  const current = getWildberriesMetricRecord(normalizedSku) || {
    sku: normalizedSku,
    basic: null,
    basicStatus: "idle",
    basicAt: 0,
    basicErrorCode: "",
    basicRetryAt: 0,
    basicFailureCount: 0,
    offers: null,
    offersStatus: "idle",
    offersAt: 0,
    offersErrorCode: "",
    offersRetryAt: 0,
    updatedAt: 0,
  };
  const next = {
    ...current,
    ...patch,
    sku: normalizedSku,
    updatedAt: Math.max(Date.now(), Number(current.updatedAt || 0) + 1),
  };
  wildberriesMetricsCache.set(normalizedSku, next);
  scheduleWildberriesMetricsCachePersist();
  return next;
}

/** 判断本轮是否可复用缓存或仍需等待重试，失败退避优先于缓存时间失效。 */
function isWildberriesBasicFresh(record) {
  if (!record) return false;
  // 刷新后的旧数据 basicAt 为 0，也必须遵守失败后设置的下一次读取时间。
  if (record.basicErrorCode) {
    if (record.basicRetryAt > 0) return Date.now() < record.basicRetryAt;
    return record.basicErrorCode === "erp_login_required" && !runtimeState.erpLoggedIn;
  }
  if (!record.basicAt) return false;
  if (record.basicStatus === "unavailable") return false;
  return Date.now() - record.basicAt < WILDBERRIES_METRICS_CACHE_TTL_MS;
}

function getWildberriesBasicRetryDelays(errorCode) {
  if (["network", "timeout", "http_error", "wildberries_metrics_failed", "page_metrics_pending"].includes(errorCode)) {
    return [2_000, 8_000, 30_000];
  }
  if (["not_found", "invalid_response"].includes(errorCode)) {
    return [5_000, 30_000];
  }
  if (["blocked", "rate_limited"].includes(errorCode)) {
    return [WILDBERRIES_METRICS_FAILURE_TTL_MS];
  }
  return [];
}

function getWildberriesBasicRetryDelay(errorCode, failureCount) {
  const delays = getWildberriesBasicRetryDelays(errorCode);
  if (delays.length === 0) return 0;
  const retryIndex = Math.max(1, failureCount) - 1;
  return retryIndex < delays.length
    ? delays[retryIndex]
    : WILDBERRIES_METRICS_FAILURE_TTL_MS;
}

function isWildberriesBasicRetryPending(record) {
  if (!record || record.basic || !record.basicErrorCode || record.basicRetryAt <= Date.now()) return false;
  if (["blocked", "rate_limited", "erp_login_required"].includes(record.basicErrorCode)) return false;
  const retryBudget = getWildberriesBasicRetryDelays(record.basicErrorCode).length;
  return retryBudget > 0 && record.basicFailureCount <= retryBudget;
}

function buildWildberriesBasicFailurePatch(record, errorCode, failedAt = Date.now()) {
  const previousFailureCount = record?.basicErrorCode === errorCode
    ? Math.max(0, Math.trunc(Number(record?.basicFailureCount) || 0))
    : 0;
  const basicFailureCount = previousFailureCount + 1;
  const retryDelay = getWildberriesBasicRetryDelay(errorCode, basicFailureCount);
  const retryAt = retryDelay > 0 ? failedAt + retryDelay : 0;
  if (record?.basic) {
    return {
      basicStatus: "ready",
      basicErrorCode: errorCode,
      basicRetryAt: retryAt,
      basicFailureCount,
    };
  }
  return {
    basic: null,
    basicStatus: "unavailable",
    basicAt: failedAt,
    basicErrorCode: errorCode,
    basicRetryAt: retryAt,
    basicFailureCount,
    offers: null,
    offersStatus: "unavailable",
    offersAt: failedAt,
    offersErrorCode: errorCode,
    offersRetryAt: retryAt,
  };
}

function scheduleWildberriesBasicRetry(retryAt) {
  const normalizedRetryAt = Number(retryAt) || 0;
  if (!normalizedRetryAt) return;
  if (wildberriesMetricsRetryTimer && wildberriesMetricsRetryAt <= normalizedRetryAt) return;
  window.clearTimeout(wildberriesMetricsRetryTimer);
  wildberriesMetricsRetryAt = normalizedRetryAt;
  wildberriesMetricsRetryTimer = window.setTimeout(() => {
    wildberriesMetricsRetryTimer = 0;
    wildberriesMetricsRetryAt = 0;
    queueVisibleWildberriesMetricsFetch();
  }, Math.max(0, normalizedRetryAt - Date.now()));
}

function isWildberriesOffersFresh(record) {
  if (!record?.offersAt) return false;
  if (record.offersStatus === "unavailable") {
    return Date.now() < (record.offersRetryAt || record.offersAt + WILDBERRIES_METRICS_FAILURE_TTL_MS);
  }
  return Date.now() - record.offersAt < WILDBERRIES_METRICS_CACHE_TTL_MS;
}

function scheduleWildberriesMetricsCachePersist() {
  window.clearTimeout(wildberriesMetricsPersistTimer);
  wildberriesMetricsPersistTimer = window.setTimeout(() => {
    const entries = Array.from(wildberriesMetricsCache.entries())
      .sort((left, right) => Number(right[1]?.updatedAt || 0) - Number(left[1]?.updatedAt || 0))
      .slice(0, WILDBERRIES_METRICS_CACHE_LIMIT);
    wildberriesMetricsCache.clear();
    entries.forEach(([sku, record]) => wildberriesMetricsCache.set(sku, record));
    void chrome.storage.local.set({
      [WILDBERRIES_METRICS_STORAGE_KEY]: Object.fromEntries(entries),
    }).catch(() => {});
  }, 500);
}

async function hydrateWildberriesMetricsCacheFromStorage() {
  if (wildberriesMetricsCacheHydrated) return;
  wildberriesMetricsCacheHydrated = true;
  try {
    const result = await chrome.storage.local.get([WILDBERRIES_METRICS_STORAGE_KEY]);
    const rawCache = result?.[WILDBERRIES_METRICS_STORAGE_KEY];
    if (!rawCache || typeof rawCache !== "object" || Array.isArray(rawCache)) return;
    Object.entries(rawCache).forEach(([sku, rawRecord]) => {
      const record = normalizeStoredWildberriesMetricRecord(rawRecord, sku);
      if (record) {
        // 先保留缓存供展示，但新文档须核实当前页面数据，不沿用旧价格的新鲜状态。
        record.basicAt = 0;
        if (record.basicErrorCode) record.basicRetryAt = 0;
        wildberriesMetricsCache.set(record.sku, record);
      }
    });
  } catch (_) {
    // ignore cache hydration failures
  }
}

function formatWildberriesRubPrice(value) {
  const numeric = readWildberriesMetricNumber(value);
  if (numeric === null) return "--";
  return `₽${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(numeric)}`;
}

function formatWildberriesCnyPrice(value) {
  const numeric = readWildberriesMetricNumber(value);
  const rate = readWildberriesMetricNumber(wildberriesExchangeRate?.rateValue);
  if (numeric === null || rate === null) return "换算中…";
  return `≈ ¥${(numeric * rate).toFixed(2)}`;
}

function formatWildberriesDualPrice(value) {
  const rub = formatWildberriesRubPrice(value);
  return rub === "--" ? "--" : `${rub} ${formatWildberriesCnyPrice(value)}`;
}

function formatWildberriesRating(value) {
  const numeric = readWildberriesMetricNumber(value, { allowZero: true });
  if (numeric === null) return "--";
  return numeric.toFixed(1).replace(/\.0$/, "");
}

function createWildberriesExternalLink(text, href, className = "") {
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = text;
  if (className) link.className = className;
  link.addEventListener("click", (event) => event.stopPropagation());
  link.addEventListener("pointerdown", (event) => event.stopPropagation());
  return link;
}

function createWildberriesNavigationControl(text, href, className = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.dataset.externalUrl = href;
  button.title = `在新标签页打开 SKU ${text}`;
  button.className = ["goldminer-wb-navigation-control", className].filter(Boolean).join(" ");
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    window.open(href, "_blank", "noopener,noreferrer");
  });
  button.addEventListener("pointerdown", (event) => event.stopPropagation());
  return button;
}

function createWildberriesMetricsRow(labelText, valueNode) {
  const row = document.createElement("div");
  row.className = "goldminer-ozon-metrics-row goldminer-wb-metrics-row";
  const label = document.createElement("span");
  label.className = "goldminer-ozon-metrics-label goldminer-wb-metrics-label";
  label.textContent = `${labelText}：`;
  row.appendChild(label);
  if (valueNode instanceof Node) {
    if (valueNode instanceof Element) {
      valueNode.classList.add("goldminer-ozon-metrics-value", "goldminer-wb-metrics-value");
    }
    row.appendChild(valueNode);
  } else {
    const value = document.createElement("span");
    value.className = "goldminer-ozon-metrics-value goldminer-wb-metrics-value";
    value.textContent = String(valueNode ?? "--");
    row.appendChild(value);
  }
  return row;
}

function getWildberriesErrorMessage(code) {
  return {
    blocked: "WB 接口拒绝请求",
    page_metrics_pending: "等待 WB 网页加载商品数据，请稍后或刷新网页",
    rate_limited: "WB 请求频率受限",
    timeout: "WB 请求超时",
    network: "网络请求失败",
    http_error: "WB 接口响应异常",
    invalid_response: "WB 接口数据异常",
    incomplete: "WB 跟卖分页数据不完整",
    not_found: "WB 未返回该商品数据",
  }[code] || "数据暂时不可用";
}

function createWildberriesUnavailableValue(errorCode) {
  const value = document.createElement("span");
  value.className = "goldminer-ozon-metrics-value goldminer-wb-metrics-value";
  value.textContent = "暂不可用";
  value.title = getWildberriesErrorMessage(errorCode);
  return value;
}

function hideWildberriesOffersPopover(options = {}) {
  window.clearTimeout(wildberriesOffersPopoverHideTimer);
  const hide = () => {
    if (wildberriesOffersPopover) wildberriesOffersPopover.hidden = true;
    wildberriesOffersPopoverAnchor = null;
  };
  if (options.immediate === true) {
    hide();
  } else {
    wildberriesOffersPopoverHideTimer = window.setTimeout(hide, 120);
  }
}

function getWildberriesOffersPopover() {
  if (wildberriesOffersPopover?.isConnected) return wildberriesOffersPopover;
  const popover = document.createElement("div");
  popover.className = "goldminer-wb-offers-popover";
  popover.hidden = true;
  popover.addEventListener("mouseenter", () => window.clearTimeout(wildberriesOffersPopoverHideTimer));
  popover.addEventListener("mouseleave", () => hideWildberriesOffersPopover());
  popover.addEventListener("focusin", () => window.clearTimeout(wildberriesOffersPopoverHideTimer));
  popover.addEventListener("focusout", (event) => {
    if (!(event.relatedTarget instanceof Node) || !popover.contains(event.relatedTarget)) {
      hideWildberriesOffersPopover();
    }
  });
  popover.addEventListener("pointerdown", (event) => event.stopPropagation());
  document.body.appendChild(popover);
  wildberriesOffersPopover = popover;
  return popover;
}

function positionWildberriesOffersPopover(anchor, popover) {
  const anchorRect = anchor.getBoundingClientRect();
  const popoverRect = popover.getBoundingClientRect();
  const gap = 8;
  const left = Math.min(
    Math.max(8, anchorRect.left),
    Math.max(8, window.innerWidth - popoverRect.width - 8),
  );
  const belowTop = anchorRect.bottom + gap;
  const aboveTop = anchorRect.top - popoverRect.height - gap;
  const top = belowTop + popoverRect.height <= window.innerHeight - 8 || aboveTop < 8
    ? belowTop
    : aboveTop;
  popover.style.left = `${left}px`;
  popover.style.top = `${Math.max(8, top)}px`;
}

function showWildberriesOffersPopover(anchor, record) {
  const offersData = record?.offers;
  if (!anchor || !offersData || offersData.offers.length === 0) return;
  window.clearTimeout(wildberriesOffersPopoverHideTimer);
  const popover = getWildberriesOffersPopover();
  popover.textContent = "";

  const table = document.createElement("table");
  table.className = "goldminer-wb-offers-table";
  const head = document.createElement("thead");
  const headerRow = document.createElement("tr");
  ["头像", "卖家", "SKU", "价格", "评分", "评价数"].forEach((text) => {
    const cell = document.createElement("th");
    cell.textContent = text;
    headerRow.appendChild(cell);
  });
  head.appendChild(headerRow);
  table.appendChild(head);

  const body = document.createElement("tbody");
  offersData.offers.forEach((offer) => {
    const row = document.createElement("tr");
    const avatarCell = document.createElement("td");
    const avatar = document.createElement("span");
    avatar.className = "goldminer-wb-offer-avatar";
    avatar.textContent = Array.from(offer.seller || "?")[0]?.toUpperCase() || "?";
    avatarCell.appendChild(avatar);
    row.appendChild(avatarCell);

    const sellerCell = document.createElement("td");
    if (offer.supplierId > 0) {
      sellerCell.appendChild(createWildberriesExternalLink(
        offer.seller,
        `https://www.wildberries.ru/seller/${offer.supplierId}`,
        "goldminer-wb-offer-link",
      ));
    } else {
      sellerCell.textContent = offer.seller;
    }
    row.appendChild(sellerCell);

    const skuCell = document.createElement("td");
    skuCell.appendChild(createWildberriesExternalLink(
      offer.sku,
      `https://www.wildberries.ru/catalog/${offer.sku}/detail.aspx`,
      "goldminer-wb-offer-link",
    ));
    row.appendChild(skuCell);

    const priceCell = document.createElement("td");
    priceCell.className = "goldminer-wb-offer-price";
    const priceRub = document.createElement("span");
    priceRub.textContent = formatWildberriesRubPrice(offer.priceRub);
    const priceCny = document.createElement("small");
    priceCny.textContent = offer.priceRub === null ? "" : formatWildberriesCnyPrice(offer.priceRub);
    priceCell.append(priceRub, priceCny);
    row.appendChild(priceCell);

    const ratingCell = document.createElement("td");
    ratingCell.textContent = formatWildberriesRating(offer.rating);
    row.appendChild(ratingCell);
    const reviewsCell = document.createElement("td");
    reviewsCell.textContent = offer.reviewCount === null ? "--" : String(Math.trunc(offer.reviewCount));
    row.appendChild(reviewsCell);
    body.appendChild(row);
  });
  table.appendChild(body);
  popover.appendChild(table);
  popover.hidden = false;
  wildberriesOffersPopoverAnchor = anchor;
  positionWildberriesOffersPopover(anchor, popover);
}

function getWildberriesMetricsRenderKey(sku) {
  const record = getWildberriesMetricRecord(sku);
  return [
    sku,
    runtimeState.erpLoggedIn ? "1" : "0",
    wildberriesMetricsLoadingSkus.has(sku) ? "1" : "0",
    Number(record?.updatedAt) || 0,
    Number(wildberriesExchangeRate?.rateValue) || 0,
  ].join(":");
}

/** 读取当前商品区域的网页主价格，避免将普通接口价误当作钱包优惠价。 */
function readWildberriesPagePriceRub(container, sku) {
  const detail = container?.dataset.metricsContext === "detail";
  const root = detail ? container.closest(".product-page") : container?.closest("article.product-card");
  if (!root || root.getAttribute(detail ? "data-testid" : "data-nm-id") !== sku) return null;
  const selectors = detail
    ? ['[class*="productSummary--"] [class*="priceBlockWalletPrice--"]',
      '[class*="productSummary--"] [class*="priceBlockFinalPrice--"]']
    : ['[data-testid="product-card-current-price"]', '.price__wallet-price', '.price__lower-price'];
  for (const selector of selectors) {
    const node = root.querySelector(selector);
    if (!node || node.closest(".goldminer-wb-metrics")) continue;
    // 网页价格已经以卢布展示；只解析单个价格节点，不读取划线原价，也不再除以 100。
    const match = node.textContent.match(/(\d[\d\s\u00a0\u202f]*(?:[,.]\d{1,2})?)\s*₽/);
    const value = match ? Number(match[1].replace(/[\s\u00a0\u202f]/g, "").replace(",", ".")) : NaN;
    if (Number.isFinite(value) && value > 0) return value;
  }
  return null;
}

function renderWildberriesMetricsRecord(container, sku) {
  if (!container) return;
  cleanupNestedWildberriesWidgets(container);
  const context = container.dataset.metricsContext === "detail" ? "detail" : "list";
  const pagePriceRub = readWildberriesPagePriceRub(container, sku);
  const renderKey = `${context}:${pagePriceRub ?? "api"}:${getWildberriesMetricsRenderKey(sku)}`;
  if (container.dataset.renderKey === renderKey) return;
  container.dataset.renderKey = renderKey;
  if (!runtimeState.erpLoggedIn) {
    container.hidden = true;
    container.textContent = "";
    return;
  }
  container.hidden = false;
  container.textContent = "";
  const record = getWildberriesMetricRecord(sku);
  const isRefreshing = wildberriesMetricsLoadingSkus.has(sku);
  const isLoading = !record || record.basicStatus === "idle" || (isRefreshing && !record.basic);
  const isRetrying = isWildberriesBasicRetryPending(record);
  const hasCachedFailure = Boolean(record?.basic && record.basicErrorCode);
  const isStale = Boolean(record?.basic && !isWildberriesBasicFresh(record));
  const basicUnavailable = !isLoading && !isRetrying && !record?.basic;
  const basic = basicUnavailable ? null : record?.basic || null;
  const card = document.createElement("div");
  card.className = `goldminer-ozon-metrics-card goldminer-ozon-metrics-card--${context} goldminer-wb-metrics-card`;
  if (isLoading || isRefreshing || isRetrying || isStale) card.classList.add("is-loading");
  const header = document.createElement("div");
  header.className = "goldminer-ozon-metrics-header goldminer-wb-metrics-header";
  const title = document.createElement("span");
  title.className = "goldminer-ozon-metrics-title";
  title.textContent = "黄金矿工指标";
  const status = document.createElement("span");
  status.className = "goldminer-ozon-metrics-status";
  status.textContent = isLoading
    ? "加载中"
    : isRetrying
      ? "重试中"
      : isRefreshing || isStale
        ? "更新中"
        : basicUnavailable
          ? "暂不可用"
          : hasCachedFailure
            ? "已缓存"
            : "已同步";
  header.append(title, status);
  card.appendChild(header);

  const body = document.createElement("div");
  body.className = "goldminer-ozon-metrics-body goldminer-wb-metrics-body";
  body.appendChild(createWildberriesMetricsRow("SKU", createWildberriesNavigationControl(
    sku,
    `https://www.wildberries.ru/catalog/${sku}/detail.aspx`,
    "goldminer-wb-metrics-link",
  )));
  const unavailableBasicValue = () => createWildberriesUnavailableValue(record?.basicErrorCode);
  body.appendChild(createWildberriesMetricsRow("品牌", basicUnavailable ? unavailableBasicValue() : (basic?.brand || "--")));
  // 优先与网页主价格一致；无法读取时明确标为接口价格，避免混淆价格口径。
  body.appendChild(createWildberriesMetricsRow(pagePriceRub !== null ? "商品价格" : "接口价格",
    pagePriceRub !== null ? formatWildberriesDualPrice(pagePriceRub)
      : (basicUnavailable ? unavailableBasicValue() : (isLoading ? "--" : formatWildberriesDualPrice(basic?.priceRub)))));
  body.appendChild(createWildberriesMetricsRow("库存", basicUnavailable ? unavailableBasicValue() : (basic?.stock === null || !basic ? "--" : String(Math.trunc(basic.stock)))));
  body.appendChild(createWildberriesMetricsRow("评分", basicUnavailable ? unavailableBasicValue() : (isLoading ? "--" : formatWildberriesRating(basic?.rating))));
  body.appendChild(createWildberriesMetricsRow("评价数", basicUnavailable ? unavailableBasicValue() : (basic?.reviewCount === null || !basic ? "--" : String(Math.trunc(basic.reviewCount)))));
  body.appendChild(createWildberriesMetricsRow("重量", basicUnavailable ? unavailableBasicValue() : (basic?.weightKg === null || !basic ? "--" : `${basic.weightKg} kg`)));

  let offersSummary = "加载中…";
  const offersUnavailable = basicUnavailable || record?.offersStatus === "unavailable";
  if (!isLoading && !isRetrying && (
    basicUnavailable || record?.offersStatus === "empty" || record?.offersStatus === "unavailable"
  )) {
    offersSummary = "无";
    if (offersUnavailable) offersSummary = "暂不可用";
  }
  if (record?.offersStatus === "ready" && record.offers?.offers?.length > 0) {
    const firstOffer = record.offers.offers[0];
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "goldminer-wb-offers-trigger";
    trigger.textContent = `${firstOffer.seller} 等 ${record.offers.count} 个卖家`;
    trigger.addEventListener("mouseenter", () => showWildberriesOffersPopover(trigger, record));
    trigger.addEventListener("mouseleave", () => hideWildberriesOffersPopover());
    trigger.addEventListener("focus", () => showWildberriesOffersPopover(trigger, record));
    trigger.addEventListener("blur", () => hideWildberriesOffersPopover());
    body.appendChild(createWildberriesMetricsRow("跟卖列表", trigger));
  } else {
    body.appendChild(createWildberriesMetricsRow("跟卖列表", offersSummary));
  }

  const rangeAvailable = record?.offersStatus === "ready" && record.offers;
  const offersEmptyOrUnavailable = !isLoading && !isRetrying && (
    basicUnavailable || record?.offersStatus === "empty" || record?.offersStatus === "unavailable"
  );
  body.appendChild(createWildberriesMetricsRow(
    "跟卖最低价",
    rangeAvailable
      ? formatWildberriesDualPrice(record.offers.minPriceRub)
      : (offersEmptyOrUnavailable ? (offersUnavailable ? "暂不可用" : "无") : "--"),
  ));
  body.appendChild(createWildberriesMetricsRow(
    "跟卖最高价",
    rangeAvailable
      ? formatWildberriesDualPrice(record.offers.maxPriceRub)
      : (offersEmptyOrUnavailable ? (offersUnavailable ? "暂不可用" : "无") : "--"),
  ));
  card.appendChild(body);
  container.appendChild(card);
}

function syncWildberriesMetricsUi(skus = null) {
  if (wildberriesOffersPopoverAnchor && !wildberriesOffersPopoverAnchor.isConnected) {
    hideWildberriesOffersPopover({ immediate: true });
  }
  const skuSet = Array.isArray(skus) ? new Set(skus.map((sku) => String(sku || ""))) : null;
  document.querySelectorAll(".goldminer-wb-metrics[data-metrics-sku]").forEach((container) => {
    const sku = container.dataset.metricsSku || "";
    if (!skuSet || skuSet.has(sku)) renderWildberriesMetricsRecord(container, sku);
  });
}

function parseWildberriesSkuFromProductHref(href) {
  const match = String(href || "").match(/\/catalog\/(\d+)\/detail\.aspx/i);
  return match?.[1] || "";
}

/** 识别 WB 新旧列表卡片；商品身份和原生挂载区必须明确，避免指标串到其他商品。 */
function resolveWildberriesListCard(card) {
  if (!(card instanceof Element) || !card.matches("article.product-card[data-nm-id]")) return null;
  const sku = String(card.getAttribute("data-nm-id") || "").trim();
  if (!/^\d+$/.test(sku)) return null;
  // 新版首页类名带构建哈希，改用直接商品链接的稳定业务标记定位；旧版仍支持原类名。
  const wrappers = Array.from(card.children).filter((child) =>
    child.classList.contains("product-card__wrapper") ||
    child.querySelector(':scope > a[data-testid="product-card-link"]'),
  );
  if (wrappers.length !== 1) return null;
  const nativeWrapper = wrappers[0];
  const bottomSlots = Array.from(nativeWrapper.children).filter((child) => {
    if (child.classList.contains("goldminer-wb-metrics")) return false;
    if (child.classList.contains("product-card__bottom-wrap")) return true;
    return Array.from(child.querySelectorAll('[data-testid="order-button"]'))
      .some((button) => button.closest("article.product-card") === card);
  });
  // 多个操作区时不猜测位置，防止把面板挂到推荐商品或其他功能区。
  if (bottomSlots.length !== 1) return null;
  const nativeBottom = bottomSlots[0];
  const nativeSkus = new Set(
    Array.from(nativeWrapper.querySelectorAll(':scope > a[href*="/catalog/"][href*="/detail.aspx"]'))
      .map((link) => parseWildberriesSkuFromProductHref(link.getAttribute("href")))
      .filter(Boolean),
  );
  if (nativeSkus.size !== 1 || !nativeSkus.has(sku)) return null;
  return { card, nativeWrapper, nativeBottom, sku };
}

function collectWildberriesListCards() {
  const results = [];
  document.querySelectorAll("article.product-card[data-nm-id]").forEach((card) => {
    const resolved = resolveWildberriesListCard(card);
    if (resolved) results.push(resolved);
  });
  return results;
}

/** 清除失效的 WB 列表指标，包括嵌套内容容器内的面板，并释放观察状态。 */
function cleanupInvalidWildberriesMetricsMounts() {
  document.querySelectorAll('.goldminer-wb-metrics[data-metrics-context="list"]').forEach((container) => {
    const card = container.closest("article.product-card");
    const resolved = resolveWildberriesListCard(card);
    if (resolved) return;
    wildberriesMetricsVisibilityObserver?.unobserve(container);
    wildberriesMetricsVisibleContainers.delete(container);
    wildberriesMetricsObservedContainers.delete(container);
    container.remove();
    card?.classList.remove("goldminer-wb-metrics-host");
  });
}

function cleanupNestedWildberriesWidgets(container) {
  if (!(container instanceof Element)) return false;
  let cleaned = false;
  if (container.hasAttribute("data-mz-wb-root-uid")) {
    container.removeAttribute("data-mz-wb-root-uid");
    cleaned = true;
  }
  container.querySelectorAll('[id^="mz-wb-insertion-"], .mz-wb-bang-item').forEach((widget) => {
    widget.remove();
    cleaned = true;
  });
  return cleaned;
}

/** 复用或迁移指标面板到原生操作区之后；卡片复用时同步更新商品身份。 */
function ensureWildberriesMetricsContainer(resolved) {
  const { card, nativeWrapper, nativeBottom, sku } = resolved || {};
  if (!card || !nativeWrapper || !nativeBottom || !sku) return null;
  const containers = Array.from(card.querySelectorAll(".goldminer-wb-metrics[data-metrics-context=\"list\"]"));
  let container = containers.shift() || null;
  containers.forEach((duplicate) => {
    wildberriesMetricsVisibilityObserver?.unobserve(duplicate);
    wildberriesMetricsVisibleContainers.delete(duplicate);
    wildberriesMetricsObservedContainers.delete(duplicate);
    duplicate.remove();
  });
  if (!container) {
    container = document.createElement("section");
    container.className = "goldminer-wb-metrics goldminer-wb-metrics--list";
    container.dataset.metricsContext = "list";
    container.addEventListener("click", (event) => event.stopPropagation());
    container.addEventListener("pointerdown", (event) => event.stopPropagation());
  }
  cleanupNestedWildberriesWidgets(container);
  if (container.querySelector('a[href*="/catalog/"][href*="/detail.aspx"]')) {
    container.dataset.renderKey = "";
  }
  const insertionReference = nativeBottom.nextSibling;
  if (container.parentElement !== nativeWrapper || insertionReference !== container) {
    nativeWrapper.insertBefore(container, insertionReference);
  }
  if (container.dataset.metricsSku !== sku) {
    hideWildberriesOffersPopover({ immediate: true });
    container.dataset.metricsSku = sku;
    container.dataset.renderKey = "";
  }
  card.classList.remove("goldminer-wb-metrics-host");
  // 原生价格可以独立于接口数据变化；渲染键仍会跳过未变化的卡片。
  renderWildberriesMetricsRecord(container, sku);
  return container;
}

function ensureWildberriesMetricsVisibilityObserver() {
  if (wildberriesMetricsVisibilityObserver || typeof IntersectionObserver !== "function") {
    return wildberriesMetricsVisibilityObserver;
  }
  wildberriesMetricsVisibilityObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        wildberriesMetricsVisibleContainers.add(entry.target);
      } else {
        wildberriesMetricsVisibleContainers.delete(entry.target);
      }
    });
    queueVisibleWildberriesMetricsFetch();
  }, {
    root: null,
    rootMargin: WILDBERRIES_METRICS_VIEWPORT_MARGIN,
    threshold: 0,
  });
  return wildberriesMetricsVisibilityObserver;
}

/** 将当前商品指标挂到 WB 详情购买区下方；页面身份未对齐时不沿用旧商品面板。 */
function ensureWildberriesDetailMetricsContainer() {
  let container = document.getElementById("goldminer-wb-detail-metrics");
  const sku = isWildberriesUrl(window.location.href) && isDetailPage()
    ? parseWildberriesSkuFromProductHref(window.location.pathname) : "";
  const roots = sku ? document.querySelectorAll(`.product-page[data-testid="${sku}"]`) : [];
  const root = roots.length === 1 ? roots[0] : null;
  // 只接受当前商品区的购买按钮，排除推荐商品及悬浮购买条。
  const summaries = new Set(root ? Array.from(root.querySelectorAll('[data-testid="buy-now-button"]'))
    .filter(button => button.closest(".product-page") === root)
    .map(button => button.closest('[class*="productSummary--"]'))
    .filter(summary => summary && summary.closest(".product-page") === root) : []);
  const summary = summaries.size === 1 ? summaries.values().next().value : null;
  if (!summary?.parentElement) {
    if (container) {
      hideWildberriesOffersPopover({ immediate: true });
      container.remove();
    }
    return null;
  }
  if (!container) {
    container = document.createElement("section");
    container.id = "goldminer-wb-detail-metrics";
    container.className = "goldminer-wb-metrics goldminer-wb-metrics--detail";
    container.dataset.metricsContext = "detail";
  }
  if (container.dataset.metricsSku !== sku) {
    hideWildberriesOffersPopover({ immediate: true });
    container.dataset.metricsSku = sku;
    container.dataset.renderKey = "";
  }
  if (summary.nextSibling !== container) summary.parentElement.insertBefore(container, summary.nextSibling);
  renderWildberriesMetricsRecord(container, sku);
  return { sku, container };
}

function registerWildberriesMetricsVisibilityContainers() {
  registerViewportMetricsContainers({
    selector: '.goldminer-wb-metrics[data-metrics-context="list"]',
    ensureObserver: ensureWildberriesMetricsVisibilityObserver,
    observedContainers: wildberriesMetricsObservedContainers,
    visibleContainers: wildberriesMetricsVisibleContainers,
  });
}

function shouldRetryWildberriesDuplicates(error) {
  const status = Number(error?.status);
  if (error?.code === "invalid_response" || error?.code === "incomplete") return false;
  return error?.name === "AbortError" || error?.name === "TimeoutError" || !status || status === 408 || status === 429 || status >= 500;
}

function classifyWildberriesDuplicatesError(error) {
  const status = Number(error?.status) || 0;
  if (status === 403 || status === 498) return "blocked";
  if (status === 429) return "rate_limited";
  if (status === 408) return "timeout";
  if (error?.code === "incomplete" || error?.code === "invalid_response") return error.code;
  if (error?.name === "AbortError" || error?.name === "TimeoutError") return "timeout";
  if (status) return "http_error";
  return "network";
}

function createWildberriesDuplicatesError(message, options = {}) {
  const error = new Error(message);
  if (options.status) error.status = options.status;
  if (options.code) error.code = options.code;
  if (options.page) error.page = options.page;
  return error;
}

async function fetchWildberriesDuplicatesPage(basic, page, attempt = 0) {
  const params = new URLSearchParams({
    appType: "1",
    curr: "rub",
    dest: "-1257786",
    spp: "30",
    hide_vflags: "4294967296",
    hide_dtype: "15",
    ab_testing: "false",
    lang: "ru",
    locale: "ru",
    match_id: String(basic.matchId),
    anchor_id: basic.sku,
    anchor_supplier_id: String(basic.supplierId || 0),
    sort: "popular",
    page: String(page),
  });
  const q1 = `nm${String.fromCharCode(31)}${basic.sku}${String.fromCharCode(30)}key${String.fromCharCode(31)}${basic.title || ""}`;
  const url = `https://www.wildberries.ru/__internal/meta/duplicates/ru/common/v8/search?${params.toString()}&q1=${encodeURIComponent(q1)}`;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), WILDBERRIES_DUPLICATES_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      credentials: "same-origin",
      headers: {
        Accept: "application/json,text/plain,*/*",
        deviceid: window.localStorage.getItem("wbx__sessionID") || "wb",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw createWildberriesDuplicatesError(`Wildberries duplicates ${response.status}`, {
        status: response.status,
        page,
      });
    }
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      // 读取响应体超时仍走现有的单次重试，JSON 格式错误直接报告。
      if (error?.name === "AbortError" || error?.name === "TimeoutError") throw error;
      throw createWildberriesDuplicatesError("Wildberries duplicates JSON is invalid", {
        code: "invalid_response",
        page,
      });
    }
    const data = payload?.data && (Array.isArray(payload.data.products) || payload.data.total !== undefined)
      ? payload.data
      : payload;
    if (!data || typeof data !== "object" || !Array.isArray(data.products)) {
      throw createWildberriesDuplicatesError("Wildberries duplicates response is invalid", {
        code: "invalid_response",
        page,
      });
    }
    return {
      total: readWildberriesMetricNumber(data?.total, { allowZero: true }),
      products: Array.isArray(data?.products) ? data.products : [],
    };
  } catch (error) {
    if (attempt === 0 && shouldRetryWildberriesDuplicates(error)) {
      await new Promise((resolve) => window.setTimeout(resolve, 350 + Math.floor(Math.random() * 450)));
      return fetchWildberriesDuplicatesPage(basic, page, attempt + 1);
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

async function fetchWildberriesDuplicates(basic) {
  if (!basic?.matchId) {
    return { status: "empty", data: { count: 0, offers: [] } };
  }
  const offersBySku = new Map();
  let expectedTotal = null;
  let page = 1;
  while (true) {
    if (page > WILDBERRIES_DUPLICATES_MAX_PAGES) {
      throw createWildberriesDuplicatesError("Wildberries duplicates page budget exceeded", {
        code: "incomplete",
        page,
      });
    }
    const result = await fetchWildberriesDuplicatesPage(basic, page);
    if (expectedTotal === null && result.total !== null) expectedTotal = Math.trunc(result.total);
    let added = 0;
    result.products.forEach((product) => {
      const offer = normalizeWildberriesOffer(product);
      if (!offer || offersBySku.has(offer.sku)) return;
      offersBySku.set(offer.sku, offer);
      added += 1;
    });
    if (expectedTotal === 0) break;
    if (expectedTotal !== null && offersBySku.size >= expectedTotal) break;
    if (result.products.length === 0 || added === 0) {
      throw createWildberriesDuplicatesError("Wildberries duplicates response is incomplete", {
        code: "incomplete",
        page,
      });
    }
    if (expectedTotal === null) break;
    page += 1;
  }

  const offers = Array.from(offersBySku.values());
  if (expectedTotal !== null && offers.length < expectedTotal) {
    throw createWildberriesDuplicatesError("Wildberries duplicates response is incomplete", {
      code: "incomplete",
      page,
    });
  }
  if (offers.length === 0) {
    return { status: "empty", data: { count: 0, offers: [] } };
  }
  return {
    status: "ready",
    data: {
      count: expectedTotal ?? offers.length,
      offers,
    },
  };
}

function markWildberriesOffersUnavailable(sku, errorCode, retryAt = Date.now() + WILDBERRIES_METRICS_FAILURE_TTL_MS) {
  setWildberriesMetricRecord(sku, {
    offers: null,
    offersStatus: "unavailable",
    offersAt: Date.now(),
    offersErrorCode: errorCode,
    offersRetryAt: retryAt,
  });
}

function pauseWildberriesDuplicatesQueue(errorCode) {
  wildberriesDuplicatesBlockedUntil = Math.max(
    wildberriesDuplicatesBlockedUntil,
    Date.now() + WILDBERRIES_METRICS_FAILURE_TTL_MS,
  );
  wildberriesDuplicatesBlockReason = errorCode;
  const pending = wildberriesDuplicatesQueue.splice(0);
  pending.forEach((task) => {
    wildberriesDuplicatesInflight.delete(task.sku);
    markWildberriesOffersUnavailable(task.sku, errorCode, wildberriesDuplicatesBlockedUntil);
  });
  syncWildberriesMetricsUi(pending.map((task) => task.sku));
  window.clearTimeout(wildberriesDuplicatesCooldownTimer);
  wildberriesDuplicatesCooldownTimer = window.setTimeout(() => {
    wildberriesDuplicatesBlockedUntil = 0;
    wildberriesDuplicatesBlockReason = "";
    queueVisibleWildberriesMetricsFetch();
  }, Math.max(0, wildberriesDuplicatesBlockedUntil - Date.now()));
}

function drainWildberriesDuplicatesQueue() {
  if (Date.now() < wildberriesDuplicatesBlockedUntil) return;
  while (
    wildberriesDuplicatesActiveCount < WILDBERRIES_DUPLICATES_CONCURRENCY &&
    wildberriesDuplicatesQueue.length > 0
  ) {
    const task = wildberriesDuplicatesQueue.shift();
    if (!task) continue;
    wildberriesDuplicatesActiveCount += 1;
    void fetchWildberriesDuplicates(task.basic)
      .then((result) => {
        setWildberriesMetricRecord(task.sku, {
          offers: normalizeWildberriesOffersData(result.data),
          offersStatus: result.status,
          offersAt: Date.now(),
          offersErrorCode: "",
          offersRetryAt: 0,
        });
      })
      .catch((error) => {
        const errorCode = classifyWildberriesDuplicatesError(error);
        console.warn("[WB Metrics] duplicates request failed", {
          sku: task.sku,
          page: Number(error?.page) || null,
          status: Number(error?.status) || null,
          code: errorCode,
        });
        markWildberriesOffersUnavailable(task.sku, errorCode);
        if (errorCode === "blocked" || errorCode === "rate_limited") {
          pauseWildberriesDuplicatesQueue(errorCode);
        }
      })
      .finally(() => {
        wildberriesDuplicatesInflight.delete(task.sku);
        wildberriesDuplicatesActiveCount -= 1;
        syncWildberriesMetricsUi([task.sku]);
        drainWildberriesDuplicatesQueue();
      });
  }
}

function enqueueWildberriesDuplicates(sku, basic) {
  const record = getWildberriesMetricRecord(sku);
  if (!basic || isWildberriesOffersFresh(record) || wildberriesDuplicatesInflight.has(sku)) return;
  if (Date.now() < wildberriesDuplicatesBlockedUntil) {
    markWildberriesOffersUnavailable(
      sku,
      wildberriesDuplicatesBlockReason || record?.offersErrorCode || "blocked",
      wildberriesDuplicatesBlockedUntil,
    );
    return;
  }
  if (!basic.matchId) {
    setWildberriesMetricRecord(sku, {
      offers: normalizeWildberriesOffersData({ count: 0, offers: [] }),
      offersStatus: "empty",
      offersAt: Date.now(),
      offersErrorCode: "",
      offersRetryAt: 0,
    });
    return;
  }
  setWildberriesMetricRecord(sku, {
    offersStatus: "loading",
    offersErrorCode: "",
    offersRetryAt: 0,
  });
  wildberriesDuplicatesInflight.set(sku, true);
  wildberriesDuplicatesQueue.push({ sku, basic });
  drainWildberriesDuplicatesQueue();
}

async function requestWildberriesMetrics(skus) {
  const requestSkus = Array.from(new Set(skus.filter((sku) => /^\d+$/.test(sku))))
    .filter((sku) => !wildberriesMetricsLoadingSkus.has(sku))
    .slice(0, WILDBERRIES_METRICS_BATCH_LIMIT);
  if (requestSkus.length === 0) return;
  const requestPage = window.location.href;
  requestSkus.forEach((sku) => wildberriesMetricsLoadingSkus.add(sku));
  syncWildberriesMetricsUi(requestSkus);
  try {
    const response = await sendRuntimeMessage({
      type: "GET_WILDBERRIES_DISPLAY_METRICS",
      skus: requestSkus,
      context: isDetailPage() ? "detail" : "list",
      currentUrl: window.location.href,
    });
    // 列表与详情可能在不刷新文档时切换，旧页面迟到结果不能覆盖当前页的商品缓存。
    if (window.location.href !== requestPage) return;
    if (!response?.success) {
      const error = new Error(response?.error || "读取 Wildberries 商品指标失败");
      error.code = typeof response?.code === "string" && response.code ? response.code : "http_error";
      throw error;
    }
    const rateValue = readWildberriesMetricNumber(response?.data?.exchangeRate?.rateValue);
    const previousRateValue = readWildberriesMetricNumber(wildberriesExchangeRate?.rateValue);
    if (rateValue !== null) {
      wildberriesExchangeRate = {
        ...response.data.exchangeRate,
        rateValue,
      };
    }
    const items = Array.isArray(response?.data?.items) ? response.data.items : [];
    const itemsBySku = new Map();
    items.forEach((item) => {
      const basic = normalizeWildberriesBasicMetric(item, item?.sku);
      if (basic) itemsBySku.set(basic.sku, basic);
    });
    const resolvedAt = Date.now();
    requestSkus.forEach((sku) => {
      const basic = itemsBySku.get(sku) || null;
      if (!basic) {
        const current = getWildberriesMetricRecord(sku);
        const next = setWildberriesMetricRecord(
          sku,
          buildWildberriesBasicFailurePatch(current, "not_found", resolvedAt),
        );
        scheduleWildberriesBasicRetry(next?.basicRetryAt);
        return;
      }
      setWildberriesMetricRecord(sku, {
        basic,
        basicStatus: "ready",
        basicAt: resolvedAt,
        basicErrorCode: "",
        basicRetryAt: 0,
        basicFailureCount: 0,
      });
      enqueueWildberriesDuplicates(sku, basic);
    });
    if (rateValue !== null && rateValue !== previousRateValue) {
      syncWildberriesMetricsUi();
    }
  } catch (error) {
    if (window.location.href !== requestPage) return;
    const errorCode = typeof error?.code === "string" ? error.code : "network";
    const failedAt = Date.now();
    if (errorCode === "blocked" || errorCode === "rate_limited") {
      wildberriesBasicBlockedUntil = Math.max(
        wildberriesBasicBlockedUntil,
        failedAt + WILDBERRIES_METRICS_FAILURE_TTL_MS,
      );
    }
    requestSkus.forEach((sku) => {
      const current = getWildberriesMetricRecord(sku);
      const next = setWildberriesMetricRecord(
        sku,
        buildWildberriesBasicFailurePatch(current, errorCode, failedAt),
      );
      scheduleWildberriesBasicRetry(next?.basicRetryAt);
    });
  } finally {
    requestSkus.forEach((sku) => wildberriesMetricsLoadingSkus.delete(sku));
    syncWildberriesMetricsUi(requestSkus);
  }
}

function getWildberriesMetricsViewportPriority(container, index) {
  const rect = container.getBoundingClientRect();
  const viewportHeight = Math.max(0, window.innerHeight || document.documentElement?.clientHeight || 0);
  const inViewport = rect.bottom > 0 && rect.top < viewportHeight;
  const distance = inViewport ? 0 : (rect.top >= viewportHeight ? rect.top - viewportHeight : -rect.bottom);
  return { container, index, inViewport, distance: Math.max(0, distance) };
}

async function flushVisibleWildberriesMetricsFetch() {
  if (!isWildberriesUrl(window.location.href) || !runtimeState.erpLoggedIn) return;
  if (wildberriesBasicBatchInFlight) {
    wildberriesBasicFlushPending = true;
    return;
  }
  registerWildberriesMetricsVisibilityContainers();
  if (Date.now() < wildberriesBasicBlockedUntil) {
    scheduleWildberriesBasicRetry(wildberriesBasicBlockedUntil);
    return;
  }
  wildberriesBasicBlockedUntil = 0;
  const basicSkus = [];
  const detail = isDetailPage();
  const detailContext = detail ? ensureWildberriesDetailMetricsContainer() : null;
  // 详情只读取主商品，不把页面底部的推荐商品加入请求；复用同一个有限批次调度。
  const prioritizedContainers = detail
    ? (detailContext ? [{ container: detailContext.container }] : [])
    : Array.from(wildberriesMetricsVisibleContainers)
    .filter((container) => container.isConnected)
    .map(getWildberriesMetricsViewportPriority)
    .sort((left, right) => {
      if (left.inViewport !== right.inViewport) return left.inViewport ? -1 : 1;
      return left.distance - right.distance || left.index - right.index;
    });
  prioritizedContainers.forEach(({ container }) => {
    const sku = container.dataset.metricsSku || "";
    const record = getWildberriesMetricRecord(sku);
    if (!isWildberriesBasicFresh(record)) {
      basicSkus.push(sku);
    } else {
      if (record?.basicErrorCode) scheduleWildberriesBasicRetry(record.basicRetryAt);
      if (record?.basic) enqueueWildberriesDuplicates(sku, record.basic);
    }
  });
  if (basicSkus.length > 0) {
    const hasMoreBasicSkus = basicSkus.length > WILDBERRIES_METRICS_BATCH_LIMIT;
    wildberriesBasicBatchInFlight = true;
    try {
      await requestWildberriesMetrics(basicSkus.slice(0, WILDBERRIES_METRICS_BATCH_LIMIT));
    } finally {
      wildberriesBasicBatchInFlight = false;
      if (wildberriesBasicFlushPending || hasMoreBasicSkus) {
        wildberriesBasicFlushPending = false;
        queueVisibleWildberriesMetricsFetch();
      }
    }
  }
}

function queueVisibleWildberriesMetricsFetch() {
  if (wildberriesMetricsFetchTimer) return;
  wildberriesMetricsFetchTimer = window.setTimeout(() => {
    wildberriesMetricsFetchTimer = 0;
    void flushVisibleWildberriesMetricsFetch();
  }, WILDBERRIES_METRICS_FETCH_COALESCE_MS);
}

async function loadFabPosition() {
  try {
    const result = await chrome.storage.local.get([FAB_POSITION_KEY]);
    runtimeState.fabPosition = clampFabPosition(result?.[FAB_POSITION_KEY] || getDefaultFabPosition());
  } catch (_) {
    runtimeState.fabPosition = getDefaultFabPosition();
  }
}

async function persistFabPosition(position) {
  runtimeState.fabPosition = clampFabPosition(position);
  applyFabPosition();
  try {
    await chrome.storage.local.set({
      [FAB_POSITION_KEY]: runtimeState.fabPosition,
    });
  } catch (_) {}
}

function applyFabPosition() {
  if (!ui.shell) return;
  const position = runtimeState.fabPosition || getDefaultFabPosition();
  ui.shell.style.left = `${position.left}px`;
  ui.shell.style.top = `${position.top}px`;
  if (!activeDragSession) {
    ui.shell.style.transform = "";
  }
}

function clearExpiredTransientStates() {
  const now = Date.now();
  for (const [key, value] of transientButtonStates.entries()) {
    if (!value || value.expiresAt <= now) {
      transientButtonStates.delete(key);
    }
  }
}

function setTransientButtonState(key, label, kind, durationMs = 2600) {
  if (!key) return;
  const expiresAt = Date.now() + durationMs;
  transientButtonStates.set(key, { label, kind, expiresAt });
  window.setTimeout(() => {
    const current = transientButtonStates.get(key);
    if (current && current.expiresAt === expiresAt) {
      transientButtonStates.delete(key);
      syncAllCollectButtons();
      renderFloatingUi();
    }
  }, durationMs + 40);
}

// Missing legacy membership data stays on the existing menu until session refresh.
function getCollectionMembershipState(marketplacePlatform) {
  if (!runtimeState.erpLoggedIn || runtimeState.user?.isAdmin === true) return null;
  const membership = runtimeState.user?.platformMemberships?.[marketplacePlatform];
  if (!membership) return null;
  // 内容脚本只展示后端确认的状态，电脑日期不能收权或恢复会员。
  if (membership.accessStatus === 'expired') return 'expired';
  if (membership.accessStatus === 'disabled' || membership.isEnabled !== true) return 'disabled';
  return membership.canUseSystem === true ? 'active' : null;
}

function getCollectionTargetConfigs() {
  const states = MARKETPLACE_PLATFORMS.map((target) => getCollectionMembershipState(target));
  if (states.every((state) => state !== null)) {
    const activeTargets = MARKETPLACE_PLATFORMS.filter((_, index) => states[index] === "active");
    if (activeTargets.length === 1) {
      return COLLECTION_TARGET_CONFIGS.filter((config) => config.marketplaceTarget === activeTargets[0]);
    }
  }
  return COLLECTION_TARGET_CONFIGS;
}

/**
 * 按服务端时间安排会员截止核实，临时失败保留状态并以后台最大退避间隔重试。
 * @returns 无；同一截止的权威核实成功后停止，账号或环境切换时隔离旧结果
 */
function scheduleMembershipExpiry() {
  window.clearTimeout(membershipExpiryTimer);
  membershipExpiryTimer = 0;
  if ((!membershipTimeAnchor && !membershipRetryAt) || !runtimeState.erpLoggedIn || runtimeState.user?.isAdmin) return;
  const now = membershipTimeAnchor ? membershipTimeAnchor.epoch + Math.max(0, performance.now() - membershipTimeAnchor.tick) : NaN;
  const deadlines = Object.entries(runtimeState.user?.platformMemberships || {})
    .filter(([, state]) => state.canUseSystem === true)
    .map(([platform, state]) => ({ at: Date.parse(state.accessExpiresAt), key: `${runtimeState.baseUrl}:${runtimeState.user.userId}:${platform}:${state.accessExpiresAt}` }))
    .filter(item => Number.isFinite(item.at) && !checkedMembershipTimes.has(item.key));
  if (!deadlines.length) return;
  const next = deadlines.reduce((a, b) => a.at < b.at ? a : b);
  const delay = Math.max(Number.isFinite(now) ? next.at - now + 50 : 0, membershipRetryAt - performance.now(), 0);
  membershipExpiryTimer = window.setTimeout(async () => {
    const currentNow = membershipTimeAnchor ? membershipTimeAnchor.epoch + performance.now() - membershipTimeAnchor.tick : NaN;
    if (!Number.isFinite(currentNow) && !membershipRetryAt) return;
    if (currentNow < next.at) { scheduleMembershipExpiry(); return; }
    if (checkedMembershipTimes.size > 64) checkedMembershipTimes.clear();
    const due = deadlines.filter(item => item.at <= currentNow || item.key === next.key);
    due.forEach(item => checkedMembershipTimes.add(item.key));
    const scope = `${runtimeState.baseUrl}:${runtimeState.user.userId}`;
    // 截止时间只请求后台核实，不凭本地推算改变按钮权限。
    const result = await refreshCollectionAuthState();
    if (scope !== `${runtimeState.baseUrl}:${runtimeState.user?.userId}`) return;
    if (!result || result.authDegraded) {
      due.forEach(item => checkedMembershipTimes.delete(item.key));
      // 后台刷新已合并并退避；内容脚本最多每 30 秒唤醒一次，校时失效也可恢复。
      membershipRetryAt = performance.now() + 30000;
    } else membershipRetryAt = 0;
    scheduleMembershipExpiry();
  }, Math.min(Math.ceil(delay), 2_147_483_647));
}

function rememberCollectionMembershipDenial(key, marketplacePlatform, code) {
  if (!MARKETPLACE_PLATFORMS.includes(marketplacePlatform)
    || !["SYSTEM_ACCESS_DISABLED", "SYSTEM_ACCESS_EXPIRED"].includes(code)) return false;
  collectionMembershipDenials.set(getMarketplaceStateKey(key, marketplacePlatform), {
    message: code === "SYSTEM_ACCESS_EXPIRED" ? "会员已到期" : "会员未开通",
    expiresAt: Date.now() + COLLECTION_STATUS_ERROR_COOLDOWN_MS,
  });
  return true;
}

function formatCollectionMembershipLabel(targets, denials) {
  const label = (platform) => platform === "ozon" ? "OZON" : "WB";
  const orderedTargets = MARKETPLACE_PLATFORMS.filter((platform) => targets.includes(platform));
  const reasons = orderedTargets.filter((platform) => denials[platform]).map((platform) =>
    `${orderedTargets.length > 1 ? label(platform) : ""}${denials[platform]}`,
  );
  return `${orderedTargets.map(label).join("和")}：${reasons.join("；")}`;
}

function resolveSingleMarketplaceCollectState(key, platform, marketplacePlatform) {
  clearExpiredTransientStates();

  const marketplaceKey = getMarketplaceStateKey(key, marketplacePlatform);
  const transientState = transientButtonStates.get(marketplaceKey);
  if (transientState?.kind === "save-unknown") return transientState;
  const membershipState = getCollectionMembershipState(marketplacePlatform);
  if (membershipState === "disabled" || membershipState === "expired") {
    return { kind: "membership-required", label: membershipState === "expired" ? "会员已到期" : "会员未开通" };
  }
  const denial = collectionMembershipDenials.get(marketplaceKey);
  if (denial && denial.expiresAt > Date.now()) return { kind: "membership-required", label: denial.message };
  if (denial) collectionMembershipDenials.delete(marketplaceKey);
  if (transientState && !transientState.retryTarget) {
    return {
      kind: transientState.kind,
      label: transientState.label,
    };
  }

  if (marketplaceKey && loadingProductKeys.has(marketplaceKey)) {
    return { kind: "loading", label: "采集中..." };
  }

  if (marketplaceKey && !transientState?.retryTarget && collectedProductKeys.has(marketplaceKey)) {
    return { kind: "collected", label: "已采集，再次采集" };
  }

  if (isSiteAuthBlocked()) {
    const buttonPlatform = platform && platform !== "unknown" ? platform : null;
    const fallbackPlatform = runtimeState.platform && runtimeState.platform !== "unknown" ? runtimeState.platform : null;
    return {
      kind: "site-login-required",
      label: buttonPlatform
        ? getSiteBlockedLabel(buttonPlatform, runtimeState.blockReason)
        : (runtimeState.siteLoginMessage || getSiteBlockedLabel(fallbackPlatform, runtimeState.blockReason)),
    };
  }

  return { kind: "idle", label: "一键采集" };
}

function resolveCollectState(key, platform, marketplaceTargets = ["ozon"]) {
  const requested = normalizeMarketplaceTargets(marketplaceTargets);
  const retryTargets = requested.filter(target => transientButtonStates.get(getMarketplaceStateKey(key, target))?.retryTarget);
  const targets = retryTargets.length ? retryTargets : requested;
  const views = targets.map((target) => resolveSingleMarketplaceCollectState(key, platform, target));
  const loginView = views.find((view) => view.kind === "erp-login-required");
  if (loginView) return loginView;
  const loadingView = views.find((view) => view.kind === "loading");
  if (loadingView) return loadingView;
  const unknownView = views.find((view) => view.kind === "save-unknown");
  if (unknownView) return unknownView;
  const denials = Object.fromEntries(targets.flatMap((target, index) =>
    views[index].kind === "membership-required" ? [[target, views[index].label]] : [],
  ));
  if (Object.keys(denials).length) {
    return { kind: "membership-required", label: formatCollectionMembershipLabel(targets, denials) };
  }
  const blockedView = views.find((view) => view.kind === "site-login-required");
  if (blockedView) return blockedView;
  if (retryTargets.length) return { kind: "error", label: `重试 ${targets.map(target => target === "ozon" ? "OZON" : "WB").join("、")}`, retryTargets };
  const errorView = views.find((view) => view.kind === "error");
  if (errorView) return errorView;
  if (views.every((view) => view.kind === "collected")) {
    return { kind: "collected", label: targets.length > 1 ? "均已采集" : "已采集，再次采集" };
  }
  if (targets.length > 1 && views.some((view) => view.kind === "collected")) {
    return { kind: "idle", label: "补采双平台" };
  }
  return views[0] || { kind: "idle", label: "一键采集" };
}

function rememberCollectedProductIdentity({ key, productId, sourceUrl, externalProductId, marketplacePlatform }) {
  const normalizedSourceUrl = normalizeCollectUrl(sourceUrl);
  [key, productId, externalProductId, normalizedSourceUrl].forEach((value) => {
    const normalized = typeof value === "string" ? value.trim() : "";
    if (normalized) {
      collectedProductKeys.add(getMarketplaceStateKey(normalized, marketplacePlatform));
    }
  });
}

function clearCollectionStatusMemory() {
  collectionStatusGeneration += 1;
  collectedProductKeys.clear();
  collectionStatusProbeKeys.clear();
  collectionMembershipDenials.clear();
  collectionStatusNextProbeAt.clear();
}

function queueCollectionStatusProbe({ key, url, productId, platform, externalProductId }) {
  const normalizedUrl = normalizeCollectUrl(url);
  const resolvedPlatform = platform || detectPlatformFromUrl(normalizedUrl || window.location.href);
  const resolvedExternalProductId =
    (typeof externalProductId === "string" && externalProductId.trim()) ||
    (typeof productId === "string" && productId.trim()) ||
    getProductIdFromUrl(normalizedUrl || url);
  const resolvedKey =
    key ||
    getCollectKey(resolvedExternalProductId, normalizedUrl) ||
    null;

  if (
    !runtimeState.erpLoggedIn ||
    !resolvedPlatform ||
    resolvedPlatform === "unknown" ||
    !resolvedKey ||
    collectionStatusProbeKeys.has(resolvedKey) ||
    (collectionStatusNextProbeAt.get(resolvedKey) || 0) > Date.now()
  ) {
    return;
  }

  if (!normalizedUrl && !resolvedExternalProductId) {
    return;
  }

  const generation = collectionStatusGeneration;
  collectionStatusProbeKeys.add(resolvedKey);
  void (async () => {
    try {
      const response = await sendRuntimeMessage({
        type: "GET_COLLECTION_STATUS",
        sourceUrl: normalizedUrl || "",
        sourcePlatform: resolvedPlatform,
        externalProductId: resolvedExternalProductId || "",
        marketplacePlatforms: MARKETPLACE_PLATFORMS,
      });

      if (generation !== collectionStatusGeneration) return;
      const statuses = response?.data?.statuses && typeof response.data.statuses === "object"
        ? response.data.statuses
        : { ozon: response?.data };
      const hasDeniedStatus = MARKETPLACE_PLATFORMS.some(target => statuses?.[target]?.access === "denied");
      const hasCollectedStatus = MARKETPLACE_PLATFORMS.some(
        (marketplacePlatform) => statuses?.[marketplacePlatform]?.collected,
      );
      collectionStatusNextProbeAt.set(
        resolvedKey,
        Date.now() + (response?.success && !hasDeniedStatus
          ? (hasCollectedStatus
            ? COLLECTION_STATUS_COLLECTED_TTL_MS
            : COLLECTION_STATUS_UNCOLLECTED_TTL_MS)
          : COLLECTION_STATUS_ERROR_COOLDOWN_MS),
      );
      if (response?.success) {
        MARKETPLACE_PLATFORMS.forEach((marketplacePlatform) => {
          const status = statuses?.[marketplacePlatform];
          const membershipKey = getMarketplaceStateKey(resolvedKey, marketplacePlatform);
          if (status?.access === "denied") {
            rememberCollectionMembershipDenial(resolvedKey, marketplacePlatform, status.code);
            return;
          }
          if (status?.access === "allowed") collectionMembershipDenials.delete(membershipKey);
          if (!status?.collected) return;
          rememberCollectedProductIdentity({
            key: resolvedKey,
            productId,
            externalProductId: status.external_product_id || resolvedExternalProductId,
            sourceUrl: status.source_url || normalizedUrl,
            marketplacePlatform,
          });
        });
        syncAllCollectButtons();
        renderFloatingUi();
      } else if (response?.code === "erp_login_required") {
        runtimeState.erpLoggedIn = false;
        runtimeState.blockReason = "erp_login_required";
        syncAllCollectButtons();
        renderFloatingUi();
      }
    } catch (error) {
      if (generation !== collectionStatusGeneration) return;
      collectionStatusNextProbeAt.set(resolvedKey, Date.now() + COLLECTION_STATUS_ERROR_COOLDOWN_MS);
      console.debug("collection status probe failed:", error);
    } finally {
      if (generation === collectionStatusGeneration) collectionStatusProbeKeys.delete(resolvedKey);
    }
  })();
}

function unobserveCollectionStatusButton(button) {
  collectionStatusVisibilityObserver?.unobserve(button);
  collectionStatusVisibleButtons.delete(button);
  collectionStatusObservedButtons.delete(button);
  delete button.__goldminerCollectionStatusDetails;
}

function observeCollectionStatusButton(button, details) {
  if (!button) return;
  button.__goldminerCollectionStatusDetails = details;
  if (collectionStatusObservedButtons.has(button)) return;
  collectionStatusObservedButtons.add(button);
  if (!collectionStatusVisibilityObserver) {
    collectionStatusVisibilityObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!document.contains(entry.target)) {
          unobserveCollectionStatusButton(entry.target);
          return;
        }
        if (!entry.isIntersecting || !collectionStatusObservedButtons.has(entry.target)) {
          collectionStatusVisibleButtons.delete(entry.target);
          return;
        }
        collectionStatusVisibleButtons.add(entry.target);
        const details = entry.target.__goldminerCollectionStatusDetails;
        if (details) queueCollectionStatusProbe(details);
      });
    }, { rootMargin: "160px 0px" });
  }
  collectionStatusVisibilityObserver.observe(button);
}

function applyCollectMenuState(button) {
  if (!button) return;
  const loggedIn = runtimeState.erpLoggedIn;
  const label = loggedIn ? "一键采集" : "请登录";
  const labelNode = button.querySelector(".goldminer-collect-btn__label");
  if (labelNode.textContent !== label) labelNode.textContent = label;
  button.dataset.state = loggedIn ? "idle" : "erp-login-required";
  button.classList.toggle("is-idle", loggedIn);
  button.classList.toggle("is-erp-login-required", !loggedIn);
  button.disabled = false;
  button.setAttribute("aria-busy", "false");
  button.setAttribute("aria-label", `${label}，选择目标商城`);
  // The menu items are hidden until opened; keep probing the visible product entry.
  observeCollectionStatusButton(button, {
    key: button.dataset.collectKey || "",
    url: button.dataset.collectUrl || "",
    productId: button.dataset.productId || "",
    platform: button.dataset.platform || runtimeState.platform,
  });
}

function applyCollectStateToButton(button, key, platform) {
  if (!button) return;

  const marketplaceTargets = normalizeMarketplaceTargets(
    button.dataset.marketplaceTarget === "both"
      ? MARKETPLACE_PLATFORMS
      : button.dataset.marketplaceTarget,
  );
  const view = resolveCollectState(key, platform, marketplaceTargets);
  const labelNode = button.querySelector(".goldminer-collect-btn__label");
  const idleLabel = button.dataset.idleLabel || view.label;
  const visibleLabel = view.kind === "idle" ? idleLabel : view.label;
  if (labelNode) {
    if (labelNode.textContent !== visibleLabel) labelNode.textContent = visibleLabel;
  } else {
    if (button.textContent !== visibleLabel) button.textContent = visibleLabel;
  }
  button.dataset.state = view.kind;
  button.classList.remove(
    "is-idle",
    "is-loading",
    "is-collected",
    "is-error",
    "is-erp-login-required",
    "is-site-login-required",
    "is-membership-required"
  );
  button.classList.add(view.kind === "save-unknown" ? "is-error" : `is-${view.kind}`);
  button.disabled = view.kind === "loading" || view.kind === "save-unknown";
  button.setAttribute("aria-busy", view.kind === "loading" ? "true" : "false");
  button.setAttribute(
    "aria-label",
    view.kind === "idle" ? idleLabel : (view.kind === "membership-required" ? view.label : `${idleLabel}：${view.label}`),
  );

  observeCollectionStatusButton(button, {
    key,
    url: button.dataset.collectUrl || "",
    productId: button.dataset.productId || "",
    platform,
  });
}

function syncAllCollectButtons() {
  document.querySelectorAll(".goldminer-collect-group").forEach(syncListCollectGroup);
  document.querySelectorAll(".goldminer-collect-btn[data-collect-key]").forEach((button) => {
    const key = button.dataset.collectKey || "";
    const platform = button.dataset.platform || runtimeState.platform;
    applyCollectStateToButton(button, key, platform);
  });
  document.querySelectorAll(".goldminer-collect-menu-trigger[data-collect-key]").forEach((button) => {
    applyCollectMenuState(button);
  });
  collectionStatusVisibleButtons.forEach((button) => {
    const details = button.__goldminerCollectionStatusDetails;
    if (!document.contains(button)) {
      unobserveCollectionStatusButton(button);
      return;
    }
    if (details) queueCollectionStatusProbe(details);
  });
}

const PLUGIN_BACKGROUND_FAILURE_MESSAGE = "插件文件不完整或后台未启动，请更新到2.32并重新加载页面";
let openPluginAuthInFlight = null;

async function openPluginAuthPage(collectKey = "") {
  if (openPluginAuthInFlight) {
    return openPluginAuthInFlight;
  }

  openPluginAuthInFlight = (async () => {
    try {
      const response = await sendRuntimeMessage({ type: "OPEN_PLUGIN_AUTH" }, { timeoutMs: 3000 });
      if (!response?.success || !response?.auth_url) {
        throw new Error(response?.message || "插件后台未返回登录地址");
      }
      return response;
    } catch (error) {
      console.error("open plugin auth failed:", error);
      if (collectKey) {
        setTransientButtonState(collectKey, "插件后台启动失败", "error", 3200);
      }
      showCollectToast(PLUGIN_BACKGROUND_FAILURE_MESSAGE, "error", 5200);
      syncAllCollectButtons();
      renderFloatingUi();
      return null;
    } finally {
      openPluginAuthInFlight = null;
    }
  })();

  return openPluginAuthInFlight;
}

async function openPluginDashboardPage() {
  try {
    await sendRuntimeMessage({
      type: "OPEN_PLUGIN_DASHBOARD",
    });
  } catch (error) {
    console.error("open plugin dashboard failed:", error);
  }
}

function getPanelActionButtonFromEvent(event) {
  if (typeof event.composedPath === "function") {
    for (const node of event.composedPath()) {
      if (node instanceof Element && node.classList.contains("goldminer-panel-action")) {
        return node;
      }
    }
  }

  return event.target instanceof Element ? event.target.closest(".goldminer-panel-action") : null;
}

/**
 * 合并读取后台认证和商城预检状态，旧账号响应不得覆盖新会话。
 * @param options force 绕过页面缓存，但仍复用在途读取
 * @returns 当前界面快照；authDegraded 标记本次会员核实是否暂时失败
 */
async function refreshRuntimeState(options = {}) {
  const force = Boolean(options.force);
  const now = Date.now();
  if (runtimeState.refreshPromise) {
    return runtimeState.refreshPromise;
  }
  if (!force && now - runtimeState.lastRefreshAt < STATE_REFRESH_TTL_MS) {
    return runtimeState;
  }

  const generation = authStateGeneration;
  runtimeState.refreshPromise = (async () => {
    const platform = detectPlatformFromUrl(window.location.href);
    runtimeState.platform = platform;
    runtimeState.siteLoginMessage = getSiteLoginLabel(platform);

    const authPromise = sendRuntimeMessage({
      type: "GET_AUTH_STATE",
    });
    const precheckPromise = sendRuntimeMessage({
      type: "PRECHECK_COLLECT",
      url: window.location.href,
    }).then((value) => ({ status: "fulfilled", value }))
      .catch((reason) => ({ status: "rejected", reason }));
    const authResult = await Promise.resolve(authPromise)
      .then((value) => ({ status: "fulfilled", value }))
      .catch((reason) => ({ status: "rejected", reason }));

    if (generation !== authStateGeneration) {
      await precheckPromise;
      return runtimeState;
    }
    if (authResult.status === "fulfilled" && authResult.value) {
      const nextUser = authResult.value.logged_in ? authResult.value.user || null : null;
      if (runtimeState.user?.userId !== nextUser?.userId || runtimeState.baseUrl !== authResult.value.base_url) {
        membershipRetryAt = 0;
        resetFineCollection();
        collectionAccountGeneration += 1;
        clearCollectionStatusMemory();
        loadingProductKeys.clear();
        transientButtonStates.clear();
      }
      runtimeState.user = nextUser;
      runtimeState.authDegraded = authResult.value.auth_degraded === true;
      membershipTimeAnchor = Number.isFinite(authResult.value.server_now_ms)
        ? { epoch: authResult.value.server_now_ms, tick: performance.now() } : null;
      runtimeState.authStorageKeys = authResult.value.auth_storage_keys || [];
      runtimeState.baseUrl = authResult.value.base_url || runtimeState.baseUrl;
      runtimeState.erpLoggedIn = Boolean(authResult.value.logged_in);
      runtimeState.blockReason = runtimeState.erpLoggedIn ? null : "erp_login_required";
      syncWildberriesMetricsUi();
      queueVisibleWildberriesMetricsFetch();
    } else {
      // 消息超时或后台不可达时保留旧快照，但不能视为权威核实成功。
      runtimeState.authDegraded = true;
    }

    const precheckResult = await precheckPromise;

    if (generation !== authStateGeneration) return runtimeState;
    if (precheckResult.status === "fulfilled" && precheckResult.value) {
      const precheckPlatform =
        precheckResult.value.platform && precheckResult.value.platform !== "unknown"
          ? precheckResult.value.platform
          : platform;
      runtimeState.baseUrl = precheckResult.value.base_url || runtimeState.baseUrl;
      runtimeState.platform = precheckPlatform;
      runtimeState.erpLoggedIn = Boolean(precheckResult.value.erpLoggedIn);
      runtimeState.siteAuthState = normalizeSiteAuthState(precheckResult.value.siteAuthState);
      runtimeState.siteLoggedIn = runtimeState.siteAuthState === "logged_in";
      runtimeState.blockReason = precheckResult.value.blockReason || null;
      runtimeState.siteLoginMessage = precheckResult.value.siteLoginMessage || getSiteLoginLabel(runtimeState.platform);
      runtimeState.siteLoginReason = precheckResult.value.siteLoginReason || "";
      runtimeState.siteLoginSignals = precheckResult.value.siteLoginSignals || null;
    } else if (authResult.status === "fulfilled" && authResult.value) {
      runtimeState.erpLoggedIn = Boolean(authResult.value.logged_in);
      runtimeState.blockReason = runtimeState.erpLoggedIn ? null : "erp_login_required";
      runtimeState.siteAuthState = "unknown";
      runtimeState.siteLoggedIn = false;
      runtimeState.siteLoginReason = "";
      runtimeState.siteLoginSignals = null;
    }

    if (!runtimeState.erpLoggedIn) {
      runtimeState.user = null;
      runtimeState.ozonCookieBindingStatus = "unknown";
      runtimeState.ozonCookieBindingReason = "";
      runtimeState.ozonCookieBindingStateAt = 0;
    }

    runtimeState.lastRefreshAt = Date.now();
    scheduleMembershipExpiry();
    syncAllCollectButtons();
    syncOzonMetricsUi();
    syncWildberriesMetricsUi();
    renderFloatingUi();
    queueVisibleOzonMetricsFetch();
    queueVisibleWildberriesMetricsFetch();
    return runtimeState;
  })().catch((error) => {
    console.warn("refresh runtime state failed:", error);
    return runtimeState;
  }).finally(() => {
    runtimeState.refreshPromise = null;
  });

  return runtimeState.refreshPromise;
}

function createActionIcon(kind) {
  const icon = document.createElement("span");
  icon.className = `goldminer-action-icon goldminer-action-icon--${kind}`;
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

function createPanelAction({
  label,
  action,
  variant = "secondary",
  disabled = false,
  tone = "default",
  marketplaceTarget = "",
  iconUrls = [],
  fullWidth = false,
}) {
  if (action === "collect-detail-menu") return createDetailCollectGroup();
  const button = document.createElement("button");
  button.type = "button";
  button.className = `goldminer-panel-action goldminer-panel-action--${variant}`;
  if (tone !== "default") {
    button.classList.add(`goldminer-panel-action--${tone}`);
  }
  button.dataset.action = action;
  if (marketplaceTarget) button.dataset.marketplaceTarget = marketplaceTarget;
  if (fullWidth) button.classList.add("goldminer-panel-action--full");
  button.disabled = disabled;
  const iconGroup = document.createElement("span");
  iconGroup.className = "goldminer-marketplace-icons";
  iconUrls.forEach((iconUrl) => {
    const icon = document.createElement("img");
    icon.src = iconUrl;
    icon.alt = "";
    icon.draggable = false;
    iconGroup.appendChild(icon);
  });
  const iconKind = action === "fine-collect-detail" ? "sliders"
    : action === "collect-local" ? "lightning"
    : action === "open-erp" ? "dashboard" : "login";
  button.appendChild(createActionIcon(iconKind));
  const labelNode = document.createElement("span");
  labelNode.textContent = label;
  button.appendChild(labelNode);
  if (iconUrls.length > 0) button.appendChild(iconGroup);
  button.setAttribute("aria-label", label);
  return button;
}

function buildFloatingUiModel() {
  const isSellerPage = isOzonSellerPage();
  const detail = isDetailPage();
  const detailContext = getCurrentDetailContext();
  if (detail) {
    queueCollectionStatusProbe({
      key: detailContext.key,
      url: detailContext.url,
      productId: detailContext.productId,
      platform: detailContext.platform,
    });
  }
  const model = {
    subtitle: isSellerPage ? "Ozon Seller后台" : `${getPlatformDisplayName(runtimeState.platform)}${detail ? "详情页" : "列表页"}`,
    hint: "",
    actions: [],
  };

  if (detail) {
    const configs = getCollectionTargetConfigs();
    const single = configs.length === 1 ? configs[0] : null;
    model.actions.push({
      label: "精细采集",
      action: "fine-collect-detail", variant: "fine", fullWidth: true,
      iconUrls: single?.iconUrls ?? [],
      disabled: false,
    });
    model.actions.push({
      label: "一键采集",
      action: "collect-local",
      variant: "primary",
      fullWidth: true,
      disabled: false,
    });
    model.hint = !isSiteAuthBlocked()
      ? "当前详情页支持直接采集，结果发送到 dsh-wb-at 采集页。"
      : `${runtimeState.siteLoginMessage}后即可开始采集。`;
    return model;
  }

  model.hint = "进入 1688 商品详情页后再采集，结果发送到 dsh-wb-at 采集页。";
  return model;
}

function renderFloatingUi() {
  ensureFloatingUi();
  if (!ui.panel || !ui.actions || !ui.subtitle || !ui.hint || !ui.trigger) return;

  ui.shell.dataset.open = runtimeState.fabOpen ? "true" : "false";
  ui.panel.hidden = !runtimeState.fabOpen;
  ui.panel.setAttribute("aria-hidden", runtimeState.fabOpen ? "false" : "true");
  ui.trigger.setAttribute("aria-expanded", runtimeState.fabOpen ? "true" : "false");
  const model = buildFloatingUiModel();
  const nextSignature = JSON.stringify(model);
  if (ui.renderSignature === nextSignature) {
    return;
  }

  ui.renderSignature = nextSignature;
  ui.subtitle.textContent = model.subtitle;
  ui.hint.textContent = model.hint;
  ui.actions.querySelectorAll("[data-collect-key]").forEach(unobserveCollectionStatusButton);
  ui.actions.textContent = "";
  model.actions.forEach((actionConfig) => {
    ui.actions.appendChild(createPanelAction(actionConfig));
  });
}

function ensureCollectToastNode() {
  ensureFloatingUi();
  if (!ui.root || (ui.toast && ui.toastText && ui.root.contains(ui.toast))) {
    return;
  }

  const toast = document.createElement("div");
  toast.className = "goldminer-collect-toast";
  toast.hidden = true;
  toast.setAttribute("aria-hidden", "true");
  toast.setAttribute("aria-live", "polite");
  toast.setAttribute("aria-atomic", "true");
  toast.dataset.kind = collectToastState.kind || "success";
  toast.innerHTML = `<span class="goldminer-collect-toast__text"></span>`;
  ui.root.appendChild(toast);
  ui.toast = toast;
  ui.toastText = toast.querySelector(".goldminer-collect-toast__text");
}

function renderCollectToast() {
  ensureFloatingUi();

  if (!collectToastState.visible || !collectToastState.message) {
    if (!ui.toast || !ui.toastText) return;
    ui.toast.hidden = true;
    ui.toast.classList.remove("is-visible");
    ui.toast.setAttribute("aria-hidden", "true");
    ui.toast.dataset.kind = collectToastState.kind || "success";
    ui.toastText.textContent = "";
    return;
  }

  ensureCollectToastNode();
  if (!ui.toast || !ui.toastText) return;
  ui.toast.hidden = false;
  ui.toast.classList.add("is-visible");
  ui.toast.setAttribute("aria-hidden", "false");
  ui.toast.dataset.kind = collectToastState.kind;
  ui.toastText.textContent = collectToastState.message;
}

function showCollectToast(message, kind = "success", durationMs = 3600) {
  const normalizedMessage = String(message || "").trim();
  if (!normalizedMessage) {
    return;
  }
  const sessionId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  collectToastState.visible = true;
  collectToastState.kind = kind === "error" || kind === "warning" ? kind : "success";
  collectToastState.message = normalizedMessage;
  collectToastState.sessionId = sessionId;
  collectToastState.expiresAt = Date.now() + durationMs;
  renderCollectToast();
  window.setTimeout(() => {
    if (collectToastState.sessionId !== sessionId || Date.now() < collectToastState.expiresAt) {
      return;
    }
    collectToastState.visible = false;
    renderCollectToast();
  }, durationMs);
}

function ensureFloatingUi() {
  if (ui.root && document.body.contains(ui.root)) {
    return;
  }

  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.dataset.collectionPipeline = "wb-background-api-v2";
  root.innerHTML = `
    <div class="goldminer-fab-shell" data-open="false">
      <button type="button" class="goldminer-fab-trigger" aria-label="dsh-wb-at" aria-expanded="false">
        <span class="goldminer-fab-aura" aria-hidden="true"></span>
        <span class="goldminer-fab-coin">
          <img src="${GOLDMINER_LOGO_URL}" alt="" draggable="false" />
        </span>
      </button>
      <section class="goldminer-fab-panel" hidden aria-hidden="true" aria-label="dsh-wb-at">
        <div class="goldminer-panel-header">
          <div class="goldminer-panel-brand">
            <img class="goldminer-panel-logo" src="${GOLDMINER_LOGO_URL}" alt="" draggable="false" />
            <div class="goldminer-panel-copy">
              <strong>dsh-wb-at</strong>
              <span class="goldminer-panel-subtitle"></span>
            </div>
          </div>
          <button type="button" class="goldminer-panel-close" aria-label="收起面板">-</button>
        </div>
        <div class="goldminer-panel-actions"></div>
        <p class="goldminer-panel-hint"></p>
      </section>
    </div>
  `;

  document.body.appendChild(root);
  ui.root = root;
  ui.shell = root.querySelector(".goldminer-fab-shell");
  ui.trigger = root.querySelector(".goldminer-fab-trigger");
  ui.toast = null;
  ui.toastText = null;
  ui.panel = root.querySelector(".goldminer-fab-panel");
  ui.subtitle = root.querySelector(".goldminer-panel-subtitle");
  ui.actions = root.querySelector(".goldminer-panel-actions");
  ui.hint = root.querySelector(".goldminer-panel-hint");
  ui.close = root.querySelector(".goldminer-panel-close");
  ui.renderSignature = "";

  applyFabPosition();
  renderCollectToast();
  bindFloatingUiEvents();
}

function bindFloatingUiEvents() {
  if (!ui.trigger || !ui.close || !ui.actions) return;

  ui.trigger.addEventListener("click", (event) => {
    event.preventDefault();
    if (suppressNextTriggerClick) {
      suppressNextTriggerClick = false;
      return;
    }
    runtimeState.fabOpen = !runtimeState.fabOpen;
    renderFloatingUi();
  });

  ui.close.addEventListener("click", (event) => {
    event.preventDefault();
    runtimeState.fabOpen = false;
    renderFloatingUi();
  });

  ui.actions.addEventListener("click", async (event) => {
    const actionButton = getPanelActionButtonFromEvent(event);
    if (!actionButton) return;

    const action = actionButton.dataset.action || "";
    if (action === "open-login") {
      const detailContext = getCurrentDetailContext();
      await openPluginAuthPage(detailContext.key || DETAIL_PANEL_COLLECT_KEY);
      return;
    }

    if (action === "open-erp") {
      await openPluginDashboardPage();
      return;
    }

    if (action === "fine-collect-detail") {
      await openFineCollection();
      return;
    }
    if (action === "collect-local") {
      await collectCurrentOfferLocal();
    }
  });

  bindFabDrag();
}

function bindFabDrag() {
  if (!ui.trigger || !ui.shell) return;

  ui.trigger.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (activeDragSession) return;

    event.preventDefault();
    event.stopPropagation();

    const startPosition = runtimeState.fabPosition || getDefaultFabPosition();
    const dragState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: startPosition.left,
      top: startPosition.top,
      dragging: false,
      frameId: 0,
      nextPosition: startPosition,
    };
    activeDragSession = dragState;

    if (ui.trigger.setPointerCapture) {
      try {
        ui.trigger.setPointerCapture(event.pointerId);
      } catch (_) {}
    }

    const flushDragFrame = () => {
      dragState.frameId = 0;
      if (!ui.shell) return;
      const offsetLeft = dragState.nextPosition.left - dragState.left;
      const offsetTop = dragState.nextPosition.top - dragState.top;
      ui.shell.style.transform = `translate3d(${offsetLeft}px, ${offsetTop}px, 0)`;
    };

    const scheduleDragFrame = () => {
      if (dragState.frameId) return;
      dragState.frameId = window.requestAnimationFrame(flushDragFrame);
    };

    const handlePointerMove = (moveEvent) => {
      if (moveEvent.pointerId !== dragState.pointerId) return;
      const deltaX = moveEvent.clientX - dragState.startX;
      const deltaY = moveEvent.clientY - dragState.startY;
      if (!dragState.dragging && Math.hypot(deltaX, deltaY) > 6) {
        dragState.dragging = true;
        ui.shell.classList.add("is-dragging");
      }

      if (!dragState.dragging) {
        return;
      }

      moveEvent.preventDefault();
      dragState.nextPosition = clampFabPosition({
        left: dragState.left + deltaX,
        top: dragState.top + deltaY,
      });
      scheduleDragFrame();
    };

    const finishDrag = async (pointerId) => {
      if (pointerId !== undefined && pointerId !== dragState.pointerId) return;
      window.removeEventListener("pointermove", handlePointerMove, true);
      window.removeEventListener("pointerup", handlePointerUp, true);
      window.removeEventListener("pointercancel", handlePointerCancel, true);
      if (dragState.frameId) {
        window.cancelAnimationFrame(dragState.frameId);
        dragState.frameId = 0;
      }
      if (ui.trigger.releasePointerCapture) {
        try {
          ui.trigger.releasePointerCapture(dragState.pointerId);
        } catch (_) {}
      }
      ui.shell.classList.remove("is-dragging");
      if (dragState.dragging) {
        runtimeState.fabPosition = dragState.nextPosition;
        ui.shell.style.transform = "";
        applyFabPosition();
        suppressNextTriggerClick = true;
        await persistFabPosition(dragState.nextPosition || getDefaultFabPosition());
      } else if (ui.shell) {
        ui.shell.style.transform = "";
      }
      activeDragSession = null;
    };

    const handlePointerUp = async (moveEvent) => {
      await finishDrag(moveEvent.pointerId);
    };

    const handlePointerCancel = async (moveEvent) => {
      await finishDrag(moveEvent.pointerId);
    };

    window.addEventListener("pointermove", handlePointerMove, true);
    window.addEventListener("pointerup", handlePointerUp, true);
    window.addEventListener("pointercancel", handlePointerCancel, true);
  });
}

async function handleCollectAction({
  url,
  productId,
  platform,
  collectKey,
  marketplaceTargets = ["ozon"],
}) {
  const normalizedUrl = normalizeCollectUrl(url);
  const resolvedPlatform = platform || detectPlatformFromUrl(normalizedUrl || window.location.href);
  const key = collectKey || getCollectKey(productId, normalizedUrl) || DETAIL_PANEL_COLLECT_KEY;
  const requestedTargets = normalizeMarketplaceTargets(marketplaceTargets);
  const stateKey = (target) => getMarketplaceStateKey(key, target);
  const marketplaceLabel = (target) => target === "ozon" ? "OZON" : "WB";
  const currentView = resolveCollectState(key, resolvedPlatform, requestedTargets);
  if (currentView.kind === "membership-required" || currentView.kind === "save-unknown") {
    showCollectToast(currentView.label, "warning");
    return;
  }
  if (currentView.kind === "loading") return;
  if (currentView.kind === "erp-login-required") {
    await openPluginAuthPage(key);
    return;
  }
  if (currentView.kind === "site-login-required") {
    renderFloatingUi();
    return;
  }
  if (currentView.kind === "collected") {
    showCollectToast("该商品已采集，将再次采集并新增到采集箱", "warning", 3000);
  }
  const entryError = resolvedPlatform === "pdd" && !isDetailPage() ? "请进入详情页采集" : (!normalizedUrl ? "未识别链接" : "");
  if (entryError) {
    requestedTargets.forEach(target => setTransientButtonState(stateKey(target), entryError, "error", 2200));
    syncAllCollectButtons();
    renderFloatingUi();
    return;
  }

  const generation = collectionAccountGeneration;
  await refreshRuntimeState({ force: true });
  if (generation !== collectionAccountGeneration) return;
  const view = resolveCollectState(key, resolvedPlatform, requestedTargets);
  if (["erp-login-required", "site-login-required", "membership-required", "loading", "save-unknown"].includes(view.kind)) {
    if (["membership-required", "save-unknown"].includes(view.kind)) showCollectToast(view.label, "warning");
    syncAllCollectButtons();
    renderFloatingUi();
    return;
  }
  const resolvedMarketplaceTargets = view.retryTargets || requestedTargets;
  const useCurrentTab = isDetailPage() && normalizeCollectUrl(window.location.href) === normalizedUrl;
  // 刷新后重新确认重试平台；提交期间保留其他平台的结果。
  resolvedMarketplaceTargets.forEach(target => {
    loadingProductKeys.add(stateKey(target));
    transientButtonStates.delete(stateKey(target));
  });
  syncAllCollectButtons();
  renderFloatingUi();

  const response = await sendRuntimeMessage({
    action: "collect_product", url: normalizedUrl, useCurrentTab, marketplacePlatforms: resolvedMarketplaceTargets,
  }).catch(error => {
    console.error("collect action failed:", error);
    return null;
  });
  if (generation !== collectionAccountGeneration) return;

  // 外层超时也可能带有已保存的回执和已提交但待核对的目标。
  const results = response?.results || response?.details?.results || {};
  const errorCode = response?.code || (response ? "runtime_error" : "save_result_unknown");
  const successful = resolvedMarketplaceTargets.filter(target => results[target]?.status === "success");
  const failed = resolvedMarketplaceTargets.filter(target => !successful.includes(target));
  const unknown = failed.filter(target => (results[target]?.code || errorCode) === "save_result_unknown");
  const partial = failed.length > 0 && successful.length > 0;
  const keepRetry = view.retryTargets || (resolvedMarketplaceTargets.length > 1 && (partial || unknown.length > 0));
  const denied = [];
  resolvedMarketplaceTargets.forEach(target => loadingProductKeys.delete(stateKey(target)));
  successful.forEach(target => rememberCollectedProductIdentity({
    key, productId, marketplacePlatform: target,
    externalProductId: results[target].external_product_id || response?.data?.external_product_id || "",
    sourceUrl: response?.data?.source_url || normalizedUrl,
  }));
  const failureLabels = {
    wildberries_incomplete_payload: "WB页面未加载完整",
    empty_payload: "采集为空",
    page_load_timeout: resolvedPlatform === "ozon" ? "商品页打开超时" : "页面打开超时",
    page_not_ready_timeout: resolvedPlatform === "ozon" ? "Ozon页面未完成渲染" : "页面未就绪",
    collection_timeout: "采集超时，可重试",
    worker_tab_closed: "采集页已关闭",
    detail_fetch_failed: resolvedPlatform === "ozon" ? "详情页获取失败" : "详情页失败",
  };
  failed.forEach(target => {
    const platformCode = results[target]?.code || errorCode;
    if (unknown.includes(target)) {
      transientButtonStates.set(stateKey(target), {
        kind: "save-unknown", label: "保存结果待核对", expiresAt: Infinity,
      });
      return;
    }
    if (rememberCollectionMembershipDenial(key, target, platformCode)) denied.push(target);
    if (keepRetry) {
      transientButtonStates.set(stateKey(target), { retryTarget: true, expiresAt: Infinity });
    } else if (!denied.includes(target) && !["erp_login_required", "site_login_required", "site_verification_required"].includes(platformCode)) {
      setTransientButtonState(stateKey(target), failureLabels[platformCode] || "失败", "error", 4200);
    }
  });

  if (ui.root) {
    const debug = ui.root.dataset;
    debug.lastCollectStatus = partial ? "partial" : (failed.length ? "error" : "success");
    if (failed.length && !successful.length) {
      debug.lastCollectErrorCode = String(unknown.length ? "save_result_unknown" : errorCode);
      debug.lastCollectErrorDetails = JSON.stringify(response?.details || {}).slice(0, 1200);
      delete debug.lastCollectedSkuCount;
      delete debug.lastCollectedServerId;
    } else {
      delete debug.lastCollectErrorCode;
      delete debug.lastCollectErrorDetails;
      debug.lastCollectedSkuCount = String(response?.data?.skus?.length || 0);
      debug.lastCollectedServerId = String(response?.server_id || results[successful[0]]?.server_id || "");
    }
  }
  if (errorCode === "erp_login_required" || Object.values(results).some(result => result?.code === "erp_login_required")) {
    runtimeState.erpLoggedIn = false;
    runtimeState.blockReason = "erp_login_required";
  } else if (errorCode === "site_login_required" || errorCode === "site_verification_required") {
    const definitive = isDefinitiveSiteLoginErrorDetails(response?.details);
    runtimeState.siteAuthState = definitive ? "logged_out" : "unknown";
    runtimeState.siteLoggedIn = false;
    runtimeState.blockReason = definitive || errorCode === "site_verification_required" ? errorCode : null;
    runtimeState.siteLoginMessage = getSiteBlockedLabel(resolvedPlatform, errorCode);
    runtimeState.siteLoginReason = response?.details?.login_reason || "";
    runtimeState.siteLoginSignals = response?.details || null;
  }

  const warning = response?.data?.raw_payload?.collection_summary?.message;
  const successMessage = successful.length ? `${successful.map(marketplaceLabel).join("、")}采集成功` : "";
  if (unknown.length || partial) {
    const messages = failed.map(target => {
      if (unknown.includes(target)) return `${marketplaceLabel(target)}保存结果待核对，请先检查采集箱`;
      if (denied.includes(target)) return resolveCollectState(key, resolvedPlatform, [target]).label;
      return `${marketplaceLabel(target)}失败，可单独重试`;
    });
    showCollectToast([successMessage, ...messages].filter(Boolean).join("；"), "warning", unknown.length ? 8000 : 4600);
  } else if (runtimeState.erpLoggedIn && denied.length) {
    showCollectToast(resolveCollectState(key, resolvedPlatform, denied).label, "warning");
  } else if (successMessage) {
    showCollectToast(warning || successMessage, warning ? "warning" : "success", warning ? 8000 : 2800);
  }
  if (successful.length) void sendRuntimeMessage({ type: "COLLECTION_STATUS_RESULT" }).catch(() => {});
  syncAllCollectButtons();
  renderFloatingUi();
}

function createMarketplaceIcon(iconUrl) {
  const icon = document.createElement("img");
  icon.className = "goldminer-collect-btn__icon";
  icon.src = iconUrl;
  icon.alt = "";
  icon.draggable = false;
  return icon;
}

function createListCollectButton({ marketplaceTarget, label, iconUrls }, isMenuItem = true) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "goldminer-collect-btn";
  if (isMenuItem) button.setAttribute("role", "menuitem");
  else button.classList.add("goldminer-collect-btn--direct");
  button.dataset.marketplaceTarget = marketplaceTarget;
  button.dataset.idleLabel = label;
  const iconGroup = document.createElement("span");
  iconGroup.className = "goldminer-marketplace-icons";
  iconUrls.forEach((iconUrl) => iconGroup.appendChild(createMarketplaceIcon(iconUrl)));
  const labelNode = document.createElement("span");
  labelNode.className = "goldminer-collect-btn__label";
  labelNode.textContent = label;
  if (!isMenuItem) button.appendChild(createActionIcon("lightning"));
  button.append(labelNode, iconGroup);
  button.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();

    const target = event.currentTarget;
    const menu = target.closest(".goldminer-collect-menu");
    if (menu) {
      menu.hidden = true;
      menu.parentElement?.querySelector(".goldminer-collect-menu-trigger")?.setAttribute("aria-expanded", "false");
    }
    await handleCollectAction({
      url: target.dataset.collectUrl || "",
      productId: target.dataset.productId || "",
      platform: target.dataset.platform || runtimeState.platform,
      collectKey: target.dataset.collectKey || "",
      marketplaceTargets: target.dataset.marketplaceTarget === "both"
        ? MARKETPLACE_PLATFORMS
        : [target.dataset.marketplaceTarget || "ozon"],
    });
  });
  return button;
}

function createDetailCollectGroup() {
  const group = createListCollectGroup();
  group.classList.remove("goldminer-collect-group");
  group.classList.add("goldminer-detail-collect-group");
  const context = getCurrentDetailContext();
  group.querySelectorAll("button").forEach(button => {
    Object.assign(button.dataset, { collectUrl: context.url, productId: context.productId || "", collectKey: context.key, platform: context.platform });
    if (button.classList.contains("goldminer-collect-btn--direct")) {
      button.dataset.idleLabel = `一键采集到${button.dataset.marketplaceTarget === "wildberries" ? "WB" : "OZON"}`;
    }
    if (button.classList.contains("goldminer-collect-btn")) applyCollectStateToButton(button, context.key, context.platform);
    else applyCollectMenuState(button);
  });
  return group;
}

const FINE_WINDOW_KEY = "goldminer_fine_window_v1";
const FINE_WINDOW_EDGES = ["n", "e", "s", "w", "ne", "se", "sw", "nw"];
let fineWindowRect = null;
let fineWindowModal = false;
let fineWindowHost = null;
let fineWindowBackdrop = null;
let fineWindowGestureCleanup = null;
let fineWindowGestureFinish = null;
let fineWindowResizeCleanup = null;
function clampFineWindowRect(rect) {
  const margin = 12;
  const availableWidth = Math.max(1, window.innerWidth - margin * 2);
  const availableHeight = Math.max(1, window.innerHeight - margin * 2);
  const width = Math.min(availableWidth, Math.max(Math.min(640, availableWidth), Number(rect?.width) || Math.min(1100, availableWidth)));
  const height = Math.min(availableHeight, Math.max(Math.min(420, availableHeight), Number(rect?.height) || window.innerHeight * 0.8));
  return { width, height,
    left: Math.min(window.innerWidth - margin - width, Math.max(margin, Number.isFinite(rect?.left) ? rect.left : (window.innerWidth - width) / 2)),
    top: Math.min(window.innerHeight - margin - height, Math.max(margin, Number.isFinite(rect?.top) ? rect.top : (window.innerHeight - height) / 2)) };
}
function calculateFineWindowRect(initial, edge, dx, dy) {
  if (edge === "move") return clampFineWindowRect({ ...initial, left: initial.left + dx, top: initial.top + dy });
  const rightLimit = window.innerWidth - 12, bottomLimit = window.innerHeight - 12;
  const minWidth = Math.min(640, Math.max(1, window.innerWidth - 24));
  const minHeight = Math.min(420, Math.max(1, window.innerHeight - 24));
  let left = initial.left, top = initial.top, right = left + initial.width, bottom = top + initial.height;
  if (edge.includes("w")) left = Math.max(12, Math.min(right - minWidth, left + dx));
  if (edge.includes("e")) right = Math.min(rightLimit, Math.max(left + minWidth, right + dx));
  if (edge.includes("n")) top = Math.max(12, Math.min(bottom - minHeight, top + dy));
  if (edge.includes("s")) bottom = Math.min(bottomLimit, Math.max(top + minHeight, bottom + dy));
  return { left, top, width: right - left, height: bottom - top };
}
function ensureFineWindowHost() {
  if (fineWindowHost || !fineCollectionFrame) return;
  const backdrop = document.createElement("div");
  backdrop.className = "goldminer-fine-backdrop";
  backdrop.setAttribute("aria-hidden", "true");
  backdrop.hidden = true;
  const host = document.createElement("div");
  host.className = "goldminer-fine-window";
  host.appendChild(fineCollectionFrame);
  for (const edge of FINE_WINDOW_EDGES) {
    const handle = document.createElement("div");
    handle.className = "goldminer-fine-resize";
    handle.dataset.edge = edge;
    handle.setAttribute("role", "button");
    handle.setAttribute("aria-label", `调整精细采集窗口${({ n: "上边", e: "右边", s: "下边", w: "左边", ne: "右上角", se: "右下角", sw: "左下角", nw: "左上角" })[edge]}`);
    handle.tabIndex = 0;
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || fineWindowModal) return;
      event.preventDefault();
      beginFineWindowGesture(edge, event.clientX, event.clientY, { handle, pointerId: event.pointerId });
    });
    handle.addEventListener("keydown", (event) => {
      if (fineWindowModal || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      fineWindowGestureCleanup?.();
      const dx = event.key === "ArrowRight" ? 20 : event.key === "ArrowLeft" ? -20 : 0;
      const dy = event.key === "ArrowDown" ? 20 : event.key === "ArrowUp" ? -20 : 0;
      fineWindowRect = calculateFineWindowRect(clampFineWindowRect(fineWindowRect), edge, dx, dy);
      fineCollectionFrame.dataset.geometryTouched = "1";
      renderFineWindow();
      saveFineWindow();
    });
    host.appendChild(handle);
  }
  document.body.appendChild(backdrop);
  document.body.appendChild(host);
  fineWindowBackdrop = backdrop;
  fineWindowHost = host;
}
function renderFineWindow() {
  const frame = fineCollectionFrame;
  if (!frame) return;
  ensureFineWindowHost();
  fineWindowHost.hidden = frame.hidden;
  if (frame.dataset.windowVersion !== "2") return;
  fineWindowHost.dataset.mode = "floating";
  fineWindowHost.style.setProperty("inset", "auto", "important");
  // Viewport fitting is temporary: preserve the user's preferred normal rectangle.
  const rect = fineWindowModal
    ? { left: 12, top: 12, width: Math.max(1, window.innerWidth - 24), height: Math.max(1, window.innerHeight - 24) }
    : clampFineWindowRect(fineWindowRect);
  for (const field of ["left", "top", "width", "height"]) fineWindowHost.style.setProperty(field, `${rect[field]}px`, "important");
  fineWindowBackdrop.hidden = frame.hidden;
  fineWindowHost.dataset.modal = String(fineWindowModal);
  if (!frame.dataset.windowAcknowledged) {
    frame.dataset.windowAcknowledged = "1";
    frame.contentWindow?.postMessage({ type: "GOLDMINER_FINE_WINDOW_STATE", channel: frame.dataset.channel, version: 2 }, new URL(frame.src).origin);
  }
}
function saveFineWindow() {
  if (fineWindowRect) void chrome.storage.local.set({ [FINE_WINDOW_KEY]: fineWindowRect }).catch(() => {});
}
function beginFineWindowGesture(edge, startX, startY, options = {}) {
  const frame = fineCollectionFrame;
  if (!frame || frame.hidden || fineWindowModal || !["move", ...FINE_WINDOW_EDGES].includes(edge)) return;
  if (![startX, startY].every(Number.isFinite)) return;
  fineWindowGestureCleanup?.();
  frame.dataset.geometryTouched = "1";
  const initial = clampFineWindowRect(fineWindowRect);
  const shield = document.createElement("div");
  shield.className = "goldminer-fine-window-gesture";
  shield.style.setProperty("cursor", edge === "move" ? "move" : `${edge}-resize`, "important");
  document.body.appendChild(shield);
  let raf = null, pending = initial, moved = false, ended = false;
  const flush = () => { raf = null; fineWindowRect = pending; renderFineWindow(); };
  const accepts = (event) => options.pointerId === undefined || event.pointerId === undefined || options.pointerId === event.pointerId;
  const move = (event) => {
    if (ended || !accepts(event)) return;
    if (event.buttons === 0) { end(); return; }
    moved = true;
    pending = calculateFineWindowRect(initial, edge, event.clientX - startX, event.clientY - startY);
    if (raf === null) raf = requestAnimationFrame(flush);
    event.preventDefault();
  };
  const end = (event, persist = true) => {
    if (ended || (event && !accepts(event))) return;
    ended = true;
    if (raf !== null) { cancelAnimationFrame(raf); flush(); }
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", end, true);
    window.removeEventListener("pointercancel", end, true);
    window.removeEventListener("blur", end);
    options.handle?.removeEventListener("lostpointercapture", end);
    if (options.handle?.hasPointerCapture(options.pointerId)) options.handle.releasePointerCapture(options.pointerId);
    shield.remove();
    fineWindowGestureCleanup = null;
    fineWindowGestureFinish = null;
    if (moved && persist) saveFineWindow();
  };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", end, true);
  window.addEventListener("pointercancel", end, true);
  window.addEventListener("blur", end);
  if (options.handle) {
    options.handle.addEventListener("lostpointercapture", end);
    try { options.handle.setPointerCapture(options.pointerId); } catch (_) { /* The shield still receives mouse events if capture is unavailable. */ }
  }
  fineWindowGestureCleanup = (persist = true) => end(undefined, persist);
  // Only header dragging crosses the iframe boundary. Resize starts natively in the host.
  fineWindowGestureFinish = options.childStart ? (data) => {
    if (!accepts(data)) return;
    if (!moved && data.commit === true && [data.x, data.y].every(Number.isFinite)) {
      move({ clientX: startX + data.x - options.childStart.x, clientY: startY + data.y - options.childStart.y, buttons: 1, preventDefault() {} });
    }
    end();
  } : null;
}
let fineCollectionFrame = null;
let fineCollectionLoadCancel = null;
let fineCollectionOpenPromise = null;
function resetFineCollection() {
  fineWindowGestureCleanup?.();
  fineWindowResizeCleanup?.();
  fineWindowResizeCleanup = null;
  fineWindowModal = false;
  fineCollectionLoadCancel?.remove();
  fineCollectionLoadCancel = null;
  fineCollectionFrame?.remove();
  fineCollectionFrame = null;
  fineWindowHost?.remove();
  fineWindowHost = null;
  fineWindowBackdrop?.remove();
  fineWindowBackdrop = null;
}
async function collectCurrentOfferLocal() {
  if (!isDetailPage() || detectPlatformFromUrl(window.location.href) !== "1688") {
    showCollectToast("请进入 1688 商品详情页再采集", "warning");
    return;
  }
  try {
    const saved = await Collector1688Save.collectAndSave();
    if (saved?.target === "workbench" && !saved.warning) showCollectToast("采集完成，已发送到 dsh-wb-at 采集页", "success");
    else showCollectToast(saved?.message || "采集完成", "warning", 8000);
  } catch (error) {
    showCollectToast(error?.message || "采集失败", "error");
  }
}

async function openFineCollection() {
  if (fineCollectionOpenPromise) return fineCollectionOpenPromise;
  fineCollectionOpenPromise = (async () => {
    if (!isDetailPage() || detectPlatformFromUrl(window.location.href) !== "1688") {
      showCollectToast("请进入 1688 商品详情页再采集", "warning");
      return;
    }
    if (fineCollectionFrame) {
      fineCollectionFrame.hidden = false;
      renderFineWindow();
      fineCollectionFrame.contentWindow?.postMessage(
        { type: "GOLDMINER_FINE_REOPEN", channel: fineCollectionFrame.dataset.channel },
        new URL(fineCollectionFrame.src).origin,
      );
      fineCollectionFrame.focus();
      return;
    }
    const frame = document.createElement("iframe");
    const url = new URL(chrome.runtime.getURL("plugin-collect.html"));
    const channel = crypto.randomUUID();
    url.searchParams.set("source_url", window.location.href);
    url.searchParams.set("channel", channel);
    url.searchParams.set("platforms", "ozon,wildberries");
    frame.src = url.toString();
    frame.className = "goldminer-fine-collection-frame";
    frame.title = "精细采集";
    frame.dataset.channel = channel;
    frame.dataset.sourceUrl = window.location.href;
    frame.referrerPolicy = "no-referrer";
    frame.setAttribute("allow", "clipboard-write");
    fineCollectionFrame = frame;
    ensureFineWindowHost();
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "正在打开精细采集 · 取消加载";
    cancel.className = "goldminer-fine-load-cancel";
    cancel.addEventListener("click", resetFineCollection);
    document.body.appendChild(cancel);
    fineCollectionLoadCancel = cancel;
    frame.focus();
  })().catch((error) => showCollectToast(error?.message || "打开精细采集失败", "warning")).finally(() => {
    fineCollectionOpenPromise = null;
  });
  return fineCollectionOpenPromise;
}
function handleFineCollectionMessage(event) {
  const frame = fineCollectionFrame;
  if (!frame || event.source !== frame.contentWindow || event.origin !== new URL(frame.src).origin || event.data?.channel !== frame.dataset.channel) return;
  if (frame.dataset.sourceUrl !== window.location.href) { resetFineCollection(); return; }
  if (event.data.type === "GOLDMINER_FINE_READY" && event.data.windowVersion === 2) {
    frame.dataset.windowVersion = "2";
    delete frame.dataset.windowAcknowledged;
    renderFineWindow();
    void chrome.storage.local.get(FINE_WINDOW_KEY).then((stored) => {
      if (fineCollectionFrame !== frame || frame.dataset.geometryTouched) return;
      fineWindowRect = stored[FINE_WINDOW_KEY] || null;
      renderFineWindow();
    }).catch(() => {});
    if (!fineWindowResizeCleanup) {
      const resize = () => { fineWindowGestureCleanup?.(false); renderFineWindow(); };
      window.addEventListener("resize", resize);
      fineWindowResizeCleanup = () => window.removeEventListener("resize", resize);
    }
  }
  if (event.data.type === "GOLDMINER_FINE_WINDOW" && frame.dataset.windowVersion === "2") {
    const data = event.data;
    if (data.action === "end") { fineWindowGestureFinish?.(data); return; }
    if (data.action === "move" && [data.x, data.y].every(Number.isFinite)
      && data.x >= 0 && data.y >= 0 && data.x <= frame.clientWidth && data.y <= frame.clientHeight) {
      const bounds = frame.getBoundingClientRect();
      beginFineWindowGesture("move", bounds.left + data.x, bounds.top + data.y, { childStart: { x: data.x, y: data.y }, pointerId: data.pointerId });
    }
    if (data.action === "modal" && typeof data.open === "boolean") {
      fineWindowGestureCleanup?.(); fineWindowModal = data.open; renderFineWindow();
    }
  }
  if (event.data.type === "GOLDMINER_FINE_READY") {
    fineCollectionLoadCancel?.remove();
    fineCollectionLoadCancel = null;
  }
  if (event.data.type === "GOLDMINER_FINE_CLOSE") {
    fineWindowGestureCleanup?.();
    frame.hidden = true;
    renderFineWindow();
    ui.actions?.querySelector('[data-action="fine-collect-detail"]')?.focus();
  }
  if (event.data.type === "GOLDMINER_FINE_SAVED") {
    clearCollectionStatusMemory();
    syncAllCollectButtons();
    renderFloatingUi();
    const warning = typeof event.data.warning === "string" ? event.data.warning.slice(0, 300) : "";
    showCollectToast(warning || `${event.data.platform === "wildberries" ? "WB" : "OZON"}采集成功`, warning ? "warning" : "success", warning ? 8000 : 2800);
  }
}

function createListCollectGroup() {
  const group = document.createElement("div");
  group.className = "goldminer-collect-group";
  const configs = getCollectionTargetConfigs();
  group.dataset.collectionMode = configs.length === 1 ? configs[0].marketplaceTarget : "menu";
  if (configs.length === 1) {
    group.appendChild(createListCollectButton({ ...configs[0], label: `采集到${configs[0].label}` }, false));
    return group;
  }
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "goldminer-collect-menu-trigger";
  trigger.dataset.idleLabel = "一键采集";
  trigger.setAttribute("aria-haspopup", "menu");
  trigger.setAttribute("aria-expanded", "false");
  const triggerLabel = document.createElement("span");
  triggerLabel.className = "goldminer-collect-btn__label";
  triggerLabel.textContent = "一键采集";
  const caret = document.createElement("span");
  caret.className = "goldminer-collect-menu-trigger__caret";
  caret.setAttribute("aria-hidden", "true");
  trigger.append(createActionIcon("lightning"), triggerLabel, caret);

  const menu = document.createElement("div");
  menu.className = "goldminer-collect-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "选择采集目标商城");
  menu.hidden = true;
  configs.forEach((config) => menu.appendChild(createListCollectButton(config)));
  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    document.querySelectorAll(".goldminer-collect-menu:not([hidden])").forEach((openMenu) => {
      if (openMenu === menu) return;
      openMenu.hidden = true;
      openMenu.parentElement?.querySelector(".goldminer-collect-menu-trigger")?.setAttribute("aria-expanded", "false");
    });
    menu.hidden = !menu.hidden;
    trigger.setAttribute("aria-expanded", menu.hidden ? "false" : "true");
  });
  trigger.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    const items = Array.from(menu.querySelectorAll(".goldminer-collect-btn:not(:disabled)"));
    (event.key === "ArrowDown" ? items[0] : items[items.length - 1])?.focus();
  });
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      menu.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      trigger.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = Array.from(menu.querySelectorAll(".goldminer-collect-btn:not(:disabled)"));
    const currentIndex = items.indexOf(document.activeElement);
    if (currentIndex < 0 || items.length === 0) return;
    event.preventDefault();
    const offset = event.key === "ArrowDown" ? 1 : -1;
    items[(currentIndex + offset + items.length) % items.length].focus();
  });
  group.append(trigger, menu);
  return group;
}

function syncListCollectGroup(group) {
  const configs = getCollectionTargetConfigs();
  const mode = configs.length === 1 ? configs[0].marketplaceTarget : "menu";
  if (group.dataset.collectionMode === mode) return;
  const previousButton = group.querySelector("[data-collect-key]");
  const details = previousButton ? { ...previousButton.dataset } : {};
  group.querySelectorAll(".goldminer-collect-btn, .goldminer-collect-menu-trigger").forEach(unobserveCollectionStatusButton);
  const replacement = createListCollectGroup();
  replacement.querySelectorAll(".goldminer-collect-btn, .goldminer-collect-menu-trigger").forEach((button) => {
    for (const key of ["collectUrl", "productId", "collectKey", "platform"]) {
      if (details[key] !== undefined) button.dataset[key] = details[key];
    }
  });
  group.replaceWith(replacement);
}

function resolveListTarget(item) {
  let target = item;
  if (typeof item.className === "string" && item.className.includes("mainPicAdaptWrapper") && item.parentElement) {
    target = item.parentElement;
  }
  return target instanceof Element ? target : null;
}

function collectListTargets() {
  const targets = [];
  const items = document.querySelectorAll(LIST_ITEM_SELECTORS.join(","));

  items.forEach((item) => {
    const target = resolveListTarget(item);
    if (!target) return;
    if (isInvalidArea(target)) return;
    if (target.offsetWidth < 100 || target.offsetHeight < 100) return;

    const existingIndex = targets.findIndex((node) => node === target || node.contains(target) || target.contains(node));
    if (existingIndex >= 0) {
      const existing = targets[existingIndex];
      if (target.contains(existing)) {
        targets[existingIndex] = target;
      }
      return;
    }

    targets.push(target);
  });

  return targets;
}

function removeListCollectButtons(options = {}) {
  const groups = options.host
    ? options.host.querySelectorAll(":scope > .goldminer-collect-group")
    : document.querySelectorAll(".goldminer-collect-group");
  groups.forEach((group) => {
    const host = group.parentElement;
    group.querySelectorAll(".goldminer-collect-btn, .goldminer-collect-menu-trigger").forEach((button) => {
      unobserveCollectionStatusButton(button);
    });
    group.remove();
    if (!(host instanceof Element)) return;
    host.classList.remove("goldminer-collect-anchor", "goldminer-collect-processed");
    const originalPosition = collectionHostPositions.get(host);
    if (originalPosition && host.style.position === "relative" && !host.style.getPropertyPriority("position")) {
      if (originalPosition.value) host.style.setProperty("position", originalPosition.value, originalPosition.priority);
      else host.style.removeProperty("position");
    }
    collectionHostPositions.delete(host);
    if (options.cleanupPddMarkers !== true) return;
    host.removeAttribute(PDD_LIVE_CARD_CONTAINER_ATTR);
    host.querySelectorAll(`[${PDD_LIVE_CARD_CLICK_ATTR}]`).forEach((node) => {
      node.removeAttribute(PDD_LIVE_CARD_CLICK_ATTR);
    });
  });
}

function removeWildberriesListMetrics() {
  document.querySelectorAll('.goldminer-wb-metrics[data-metrics-context="list"]').forEach((container) => {
    const host = container.parentElement;
    wildberriesMetricsVisibilityObserver?.unobserve(container);
    wildberriesMetricsVisibleContainers.delete(container);
    wildberriesMetricsObservedContainers.delete(container);
    container.remove();
    if (host instanceof Element && !host.querySelector(".goldminer-wb-metrics")) {
      host.classList.remove("goldminer-wb-metrics-host");
    }
  });
  document.querySelectorAll(".goldminer-wb-metrics-host").forEach((host) => {
    host.classList.remove("goldminer-wb-metrics-host");
  });
  hideWildberriesOffersPopover({ immediate: true });
}

function injectListButtons() {
  if (detectPlatformFromUrl(window.location.href) === "1688" && !isDetailPage()) {
    removeListCollectButtons({ cleanupPddMarkers: true });
    return;
  }
  const detail = isDetailPage();
  if (detail || isOzonSellerPage()) {
    removeListCollectButtons({ cleanupPddMarkers: true });
    removeWildberriesListMetrics();
    document.querySelectorAll('.goldminer-ozon-metrics[data-metrics-context="list"]').forEach((container) => {
      const host = container.parentElement;
      ozonMetricsVisibilityObserver?.unobserve(container);
      ozonMetricsVisibleContainers.delete(container);
      ozonMetricsObservedContainers.delete(container);
      container.remove();
      if (host && !host.querySelector(".goldminer-ozon-metrics")) host.classList.remove("goldminer-ozon-metrics-host");
    });
    return;
  }

  const isPddListPage = isPddUrl(window.location.href);
  const isOzonPage = isOzonUrl(window.location.href);
  const isWildberriesPage = isWildberriesUrl(window.location.href);
  if (isPddListPage) {
    removeListCollectButtons({ cleanupPddMarkers: true });
    return;
  }

  if (isOzonPage) {
    const targets = collectListTargets();
    removeListCollectButtons();
    targets.forEach((target) => {
      const productId = getProductIdFromElement(target);
      if (!productId) return;
      ensureOzonMetricsContainer(target, productId, "list");
      target.classList.add("goldminer-collect-processed");
    });
    return;
  }

  if (isWildberriesPage) {
    removeListCollectButtons();
    cleanupInvalidWildberriesMetricsMounts();
    collectWildberriesListCards().forEach((resolved) => {
      ensureWildberriesMetricsContainer(resolved);
      resolved.card.classList.add("goldminer-collect-processed");
    });
    registerWildberriesMetricsVisibilityContainers();
    queueVisibleWildberriesMetricsFetch();
    return;
  }

  const targets = collectListTargets();
  targets.forEach((target) => {
    const cardProductId = getProductIdFromElement(target, { cardOnly: true });
    const collectUrl = getProductLinkFromContainer(target, cardProductId, { cardOnly: true });
    const productId = getProductIdFromUrl(collectUrl);
    if (!collectUrl || !productId) {
      removeListCollectButtons({ host: target });
      return;
    }
    const collectKey = getCollectKey(productId, collectUrl);

    ensureRelativePosition(target);
    target.classList.add("goldminer-collect-anchor");

    let group = target.querySelector(":scope > .goldminer-collect-group");
    if (!group) {
      group = createListCollectGroup();
      target.appendChild(group);
    }

    group.querySelectorAll(".goldminer-collect-btn").forEach((button) => {
      button.dataset.collectUrl = collectUrl || "";
      button.dataset.productId = productId || "";
      button.dataset.collectKey = collectKey;
      button.dataset.platform = detectPlatformFromUrl(collectUrl || window.location.href);
      applyCollectStateToButton(button, collectKey, button.dataset.platform);
    });
    const trigger = group.querySelector(".goldminer-collect-menu-trigger");
    if (trigger) {
      trigger.dataset.collectUrl = collectUrl || "";
      trigger.dataset.productId = productId || "";
      trigger.dataset.collectKey = collectKey;
      trigger.dataset.platform = detectPlatformFromUrl(collectUrl || window.location.href);
      applyCollectMenuState(trigger);
    }
    target.classList.add("goldminer-collect-processed");
  });
}

function scheduleDomRefresh(forceRuntimeRefresh = false) {
  window.clearTimeout(domRefreshTimer);
  domRefreshTimer = window.setTimeout(() => {
    if (window.location.href !== lastKnownHref) {
      resetFineCollection();
      lastKnownHref = window.location.href;
      runtimeState.platform = detectPlatformFromUrl(window.location.href);
      runtimeState.siteLoginMessage = getSiteLoginLabel(runtimeState.platform);
      if (forceRuntimeRefresh) {
        runtimeState.lastRefreshAt = 0;
      }
    }

    ensureFloatingUi();
    injectListButtons();
    ensureOzonDetailMetricsContainer();
    ensureWildberriesDetailMetricsContainer();
    syncAllCollectButtons();
    renderFloatingUi();
    queueVisibleOzonMetricsFetch();
    queueVisibleWildberriesMetricsFetch();

    if (forceRuntimeRefresh) {
      void refreshRuntimeState({ force: true });
    }
  }, DOM_REFRESH_DELAY_MS);
}

function isCollectionAuthStorageChange(changes) {
  return ["access_token", "user_info", "runtime_allow_local_web_base_url", "runtime_web_base_url",
    ...runtimeState.authStorageKeys].some((key) => Object.prototype.hasOwnProperty.call(changes, key));
}

/**
 * 响应会话变更或会员截止核实，等待旧读取完成后只为最新事件刷新。
 * @param changes 扩展存储变更，截止核实时为空
 * @returns 本次有效读取的界面快照；被更新事件取代时返回 undefined
 */
async function refreshCollectionAuthState(changes = {}) {
  const generation = ++authStateGeneration;
  const accountChanged = Object.entries(changes).some(([key, change]) => {
    if (["runtime_allow_local_web_base_url", "runtime_web_base_url"].includes(key)) return true;
    if (key !== "access_token" && key !== "user_info" && !runtimeState.authStorageKeys.includes(key)) return false;
    if (key === "user_info" || key.endsWith(":user_info")) {
      return change.newValue?.userId !== runtimeState.user?.userId;
    }
    return !change.newValue;
  });
  if (accountChanged) {
    membershipRetryAt = 0;
    resetFineCollection();
    collectionAccountGeneration += 1;
    runtimeState.user = null;
    runtimeState.erpLoggedIn = false;
    loadingProductKeys.clear();
    transientButtonStates.clear();
  }
  clearCollectionStatusMemory();
  runtimeState.lastRefreshAt = 0;
  scheduleMembershipExpiry();
  // 预检刷新会话时可能收到存储变更；等待旧读取结束后只处理最新事件。
  await runtimeState.refreshPromise;
  if (generation !== authStateGeneration) return;
  return refreshRuntimeState({ force: true });
}

function bindGlobalEvents() {
  window.addEventListener("message", handleFineCollectionMessage);
  document.addEventListener("pointerdown", (event) => {
    if (event.target instanceof Element && event.target.closest(".goldminer-collect-group, .goldminer-detail-collect-group")) return;
    document.querySelectorAll(".goldminer-collect-menu:not([hidden])").forEach((menu) => {
      menu.hidden = true;
      menu.parentElement?.querySelector(".goldminer-collect-menu-trigger")?.setAttribute("aria-expanded", "false");
    });
  });

  document.addEventListener("pointerdown", (event) => {
    if (!runtimeState.fabOpen || !ui.root) return;
    if (ui.root.contains(event.target)) return;
    runtimeState.fabOpen = false;
    renderFloatingUi();
  });

  window.addEventListener("scroll", () => {
    hideWildberriesOffersPopover({ immediate: true });
  }, true);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void refreshRuntimeState({ force: true });
      scheduleDomRefresh();
    }
  });

  window.addEventListener("focus", () => {
    void refreshRuntimeState({ force: true });
    scheduleDomRefresh();
  });

  window.addEventListener("resize", () => {
    hideWildberriesOffersPopover({ immediate: true });
    runtimeState.fabPosition = clampFabPosition(runtimeState.fabPosition || getDefaultFabPosition());
    applyFabPosition();
  });

  window.addEventListener("popstate", () => {
    hideWildberriesOffersPopover({ immediate: true });
    scheduleDomRefresh(true);
  });

  window.addEventListener("hashchange", () => {
    hideWildberriesOffersPopover({ immediate: true });
    scheduleDomRefresh(true);
  });

  if (!window.__goldminerHistoryPatched) {
    const rawPushState = window.history.pushState;
    const rawReplaceState = window.history.replaceState;

    window.history.pushState = function pushStateProxy(...args) {
      const result = rawPushState.apply(this, args);
      scheduleDomRefresh(true);
      return result;
    };

    window.history.replaceState = function replaceStateProxy(...args) {
      const result = rawReplaceState.apply(this, args);
      scheduleDomRefresh(true);
      return result;
    };

    window.__goldminerHistoryPatched = true;
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    if (changes[FAB_POSITION_KEY]?.newValue) {
      runtimeState.fabPosition = clampFabPosition(changes[FAB_POSITION_KEY].newValue);
      applyFabPosition();
    }
    if (isCollectionAuthStorageChange(changes)) void refreshCollectionAuthState(changes);
    if (changes[OZON_METRICS_STORAGE_KEY]) {
      const nextItems = normalizeStoredOzonMetricsCache(changes[OZON_METRICS_STORAGE_KEY].newValue);
      ozonMetricsCache.clear();
      nextItems.forEach((record) => {
        ozonMetricsCache.set(record.sku, record);
      });
      syncOzonMetricsUi();
    }
  });
}

function isMutationInsideFloatingUi(mutation) {
  const isOwnedNode = (node) => {
    if (!(node instanceof Node)) return false;
    if (ui.root?.contains(node)) return true;
    const element = node instanceof Element ? node : node.parentElement;
    return Boolean(element?.closest(
      ".goldminer-collect-group, .goldminer-collect-menu-trigger, .goldminer-collect-menu, .goldminer-collect-btn, .goldminer-ozon-metrics, .goldminer-wb-metrics, .goldminer-wb-offers-popover",
    ));
  };
  if (isOwnedNode(mutation?.target)) return true;
  const changedNodes = [...(mutation?.addedNodes || []), ...(mutation?.removedNodes || [])];
  // A mixed record must still refresh the site's new/removed cards.
  return changedNodes.length > 0 && changedNodes.every(isOwnedNode);
}

function startDomObserver() {
  if (domObserver || !document.body) return;

  domObserver = new MutationObserver((mutations) => {
    const hasExternalMutation = mutations.some((mutation) => !isMutationInsideFloatingUi(mutation));
    if (!hasExternalMutation) {
      return;
    }
    scheduleDomRefresh();
  });

  domObserver.observe(document.body, {
    childList: true,
    subtree: true,
    // WB 复用卡片和详情容器时可能只修改身份属性，也需要重新核对指标归属。
    ...(isWildberriesUrl(window.location.href) ? {
      attributes: true,
      attributeFilter: ["data-testid", "data-nm-id"],
      characterData: true,
    } : {}),
  });
}

async function initCollectorUi() {
  runtimeState.platform = detectPlatformFromUrl(window.location.href);
  runtimeState.siteLoginMessage = getSiteLoginLabel(runtimeState.platform);
  await Promise.all([
    loadFabPosition(),
    hydrateOzonMetricsCacheFromStorage(),
    hydrateWildberriesMetricsCacheFromStorage(),
  ]);
  ensureFloatingUi();
  renderFloatingUi();
  injectListButtons();
  ensureOzonDetailMetricsContainer();
  ensureWildberriesDetailMetricsContainer();
  bindGlobalEvents();
  bindMetricsMessageEvents();
  bindResaleMonitorCheckMessages();
  startDomObserver();
  queueVisibleOzonMetricsFetch();
  queueVisibleWildberriesMetricsFetch();
  void refreshRuntimeState({ force: true });
  scheduleDomRefresh();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    void initCollectorUi();
  });
} else {
  void initCollectorUi();
}
