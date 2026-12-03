'use strict';

/**
 * 本地 ERP 前端主文件：外壳（视图路由）+ 采集箱 + 采集详情。
 *
 * 与插件通信全部走 web-bridge.js（扩展注入到 /dashboard* 页面的桥），协议：
 *   page → { type: GOLDMINER_EXTENSION_BRIDGE_REQUEST, requestId, payload }
 *   ext  → { type: GOLDMINER_EXTENSION_BRIDGE_RESPONSE, requestId, payload, error }
 *   ext  → { type: GOLDMINER_EXTENSION_BRIDGE_READY, payload: { installed, version, extension_id } }
 */

const BRIDGE_REQUEST = 'GOLDMINER_EXTENSION_BRIDGE_REQUEST';
const BRIDGE_RESPONSE = 'GOLDMINER_EXTENSION_BRIDGE_RESPONSE';
const BRIDGE_READY = 'GOLDMINER_EXTENSION_BRIDGE_READY';
const AUTH_STATE_CHANGED = 'GOLDMINER_AUTH_STATE_CHANGED';

const MAX_URLS = 50;

const VIEW_META = {
  collect: { title: '采集箱', subtitle: '把 1688 / 淘宝 / 拼多多的商品链接采进本地库' },
  process: { title: '加工箱', subtitle: '生成俄语文案、挑图、选 SKU、算价' },
  ready: { title: '待上架', subtitle: '文案图片价格齐备、可以推送到店铺的商品' },
  online: { title: '在线商品', subtitle: '店铺在售商品与库存价格同步' },
  watch: { title: '防跟卖', subtitle: '监控跟卖账号、取证与投诉' },
  analytics: { title: '数据分析', subtitle: '采集 / 上架 / 销售数据看板' },
  settings: { title: '设置', subtitle: '模型、定价模板与本地库信息' },
};

const state = {
  extensionId: '',
  extensionVersion: '',
  bridgeReady: false,
  auth: null,
  batch: null,
  pollTimer: null,
  products: [],
  selectedId: null,
  starting: false,
  view: 'collect',
  stats: null,
  settings: null,
};

const el = (id) => document.getElementById(id);

const SOURCE_LABEL = {
  taobao: '淘宝', tmall: '天猫', '1688': '1688', pdd: '拼多多',
  amazon: '亚马逊', wildberries: 'Wildberries', ozon: 'Ozon',
};

const STATUS_LABEL = {
  collected: '待加工', processing: '加工中', ready: '可上架', listed: '已上架', archived: '已归档',
};

/* ------------------------------------------------------------------ */
/* 通用工具                                                            */
/* ------------------------------------------------------------------ */

let toastTimer = null;
function toast(message, kind = '', duration = 3200) {
  const node = el('toast');
  node.textContent = message;
  node.className = `toast ${kind}`;
  node.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.add('hidden'), duration);
}

async function api(path, options = {}) {
  const init = { ...options, headers: { ...(options.headers || {}) } };
  if (init.body && typeof init.body !== 'string') {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(init.body);
  }
  const response = await fetch(path, init);
  let body = null;
  try {
    body = await response.json();
  } catch (_) { /* 非 JSON 响应 */ }
  if (!response.ok || (body && body.success === false)) {
    const error = new Error(body?.error || `请求失败（${response.status}）`);
    error.code = body?.code || `http_${response.status}`;
    error.status = response.status;
    throw error;
  }
  return body?.data ?? body;
}

function debounce(fn, wait) {
  let timer = null;
  return (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function fmtTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { hour12: false });
}

/* ------------------------------------------------------------------ */
/* 视图切换                                                            */
/* ------------------------------------------------------------------ */

const VIEW_SECTIONS = {
  collect: 'view-collect',
  process: 'view-process',
  settings: 'view-settings',
  ready: 'view-placeholder',
  online: 'view-placeholder',
  watch: 'view-placeholder',
  analytics: 'view-placeholder',
};

const PLACEHOLDER_TEXT = {
  ready: '待上架：等 M5 上架模块完成后，这里会列出文案/图片/价格齐备的商品，并支持批量推送 Wildberries。',
  online: '在线商品：等 M5 完成后，这里同步店铺在售商品、库存与价格。',
  watch: '防跟卖：等 M6 完成后，这里做跟卖监控、证据留档与投诉。',
  analytics: '数据分析：等 M6 完成后，这里展示采集量、上架量、销量与利润看板。',
};

function openView(view) {
  if (!VIEW_META[view]) view = 'collect';
  state.view = view;
  for (const name of Object.keys(VIEW_SECTIONS)) {
    const sectionId = VIEW_SECTIONS[name];
    const section = el(sectionId);
    if (!section) continue;
    const active = VIEW_SECTIONS[view] === sectionId && (name === view || sectionId !== 'view-placeholder');
    section.classList.toggle('hidden', !active);
  }
  const meta = VIEW_META[view];
  el('view-title').textContent = meta.title;
  el('view-subtitle').textContent = meta.subtitle;
  for (const button of document.querySelectorAll('.nav-item')) {
    button.classList.toggle('active', button.dataset.view === view);
  }
  if (VIEW_SECTIONS[view] === 'view-placeholder') {
    el('placeholder-text').textContent = PLACEHOLDER_TEXT[view] || '该模块尚未开发';
  }
  if (view === 'process') void window.GMProcess?.mount();
  if (view === 'settings') void loadSettingsForm();
}

el('nav').addEventListener('click', (event) => {
  const button = event.target.closest('.nav-item');
  if (!button) return;
  state.userNavigated = true;
  openView(button.dataset.view);
});

/* ------------------------------------------------------------------ */
/* 插件桥                                                              */
/* ------------------------------------------------------------------ */

function bridgeRequest(type, payload = {}, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const requestId = `wb_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    let timer = null;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      if (timer) clearTimeout(timer);
    };

    const onMessage = (event) => {
      if (event.source !== window) return;
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data.type !== BRIDGE_RESPONSE || data.requestId !== requestId) return;
      cleanup();
      if (data.error) {
        reject(new Error(data.error));
        return;
      }
      resolve(data.payload || null);
    };

    timer = setTimeout(() => {
      cleanup();
      reject(new Error('插件响应超时，请确认扩展已启用并在本页刷新后重试'));
    }, timeoutMs);

    window.addEventListener('message', onMessage);
    window.postMessage({ type: BRIDGE_REQUEST, requestId, payload: { type, ...payload } }, window.location.origin);
  });
}

window.addEventListener('message', (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const data = event.data;
  if (!data) return;
  if (data.type === BRIDGE_READY) {
    state.bridgeReady = true;
    state.extensionId = data.payload?.extension_id || '';
    state.extensionVersion = data.payload?.version || '';
    renderPluginBadge();
    return;
  }
  if (data.type === AUTH_STATE_CHANGED) void refreshAuthState();
});

async function detectExtension() {
  try {
    const pong = await bridgeRequest('PING', {}, 3000);
    if (pong) {
      state.bridgeReady = true;
      state.extensionId = pong.extension_id || state.extensionId;
      state.extensionVersion = pong.version || state.extensionVersion;
    }
  } catch (_) {
    state.bridgeReady = false;
  }
  renderPluginBadge();
}

async function refreshAuthState() {
  if (!state.bridgeReady) await detectExtension();
  if (!state.bridgeReady) {
    state.auth = null;
    renderPluginBadge();
    return;
  }
  try {
    const auth = await bridgeRequest('GET_AUTH_STATE', {}, 8000);
    state.auth = auth;
    if (auth && auth.extension_id) state.extensionId = auth.extension_id;
    if (auth && auth.plugin_version) state.extensionVersion = auth.plugin_version;
  } catch (_) {
    state.auth = null;
  }
  renderPluginBadge();
}

function renderPluginBadge() {
  const badge = el('plugin-badge');
  if (!state.bridgeReady) {
    badge.className = 'badge badge-err';
    badge.textContent = '未检测到采集插件';
    badge.title = '请在 chrome://extensions 以「加载已解压的扩展程序」加载 dsh-wb-at，然后刷新本页';
    return;
  }
  if (!state.auth?.logged_in) {
    badge.className = 'badge badge-warn';
    badge.textContent = `插件 v${state.extensionVersion || '?'} · 未登录`;
    badge.title = '点击这里注入登录态（跳转 /plugin-auth）';
    return;
  }
  badge.className = 'badge badge-ok';
  badge.textContent = `插件就绪 · ${state.auth.user?.name || '已登录'}`;
  badge.title = `extension_id: ${state.extensionId}`;
}

el('plugin-badge').addEventListener('click', async () => {
  if (!state.bridgeReady) {
    toast('未检测到插件：请先在 chrome://extensions 加载扩展，然后刷新本页', 'err', 6000);
    return;
  }
  if (state.auth?.logged_in) {
    toast(`插件已登录：${state.auth.user?.name || '本地工作台'}`, 'ok', 2200);
    return;
  }
  let extId = state.extensionId;
  if (!extId) {
    await refreshAuthState();
    extId = state.extensionId;
  }
  if (!extId) {
    toast('未读取到插件 ID：请点浏览器工具栏的插件图标，用弹窗里的「前往登录」进入', 'err', 6000);
    return;
  }
  location.assign(`/plugin-auth?from=plugin&extId=${encodeURIComponent(extId)}`);
});

/* ------------------------------------------------------------------ */
/* 采集批次                                                            */
/* ------------------------------------------------------------------ */

function parseUrls(text) {
  const seen = new Set();
  const urls = [];
  for (const line of String(text || '').split(/[\r\n]+/)) {
    const value = line.trim();
    if (!value || !/^https?:\/\//i.test(value)) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    urls.push(value);
  }
  return urls;
}

function selectedMarketplaces() {
  return Array.from(document.querySelectorAll('input[name="marketplace"]:checked')).map(input => input.value);
}

function updateUrlCount() {
  const urls = parseUrls(el('urls').value);
  el('url-count').textContent = `${urls.length} 条${urls.length > MAX_URLS ? `（超出上限，仅取前 ${MAX_URLS} 条）` : ''}`;
}

async function startBatch() {
  if (state.starting) return;
  const urls = parseUrls(el('urls').value).slice(0, MAX_URLS);
  const marketplaces = selectedMarketplaces();

  if (!state.bridgeReady) return toast('未检测到采集插件，请先加载扩展并刷新本页', 'err', 5000);
  if (!state.auth?.logged_in) return toast('插件未登录，请先在登录页注入登录态', 'err', 5000);
  if (!urls.length) return toast('请先填写商品链接', 'err');
  if (!marketplaces.length) return toast('请至少选择一个目标平台', 'err');

  const userId = String(state.auth.user?.userId || state.auth.user?.id || '');
  if (!userId) return toast('读取插件账号失败，请刷新页面重试', 'err');

  state.starting = true;
  el('start-btn').disabled = true;
  el('start-msg').textContent = '正在创建采集批次…';

  try {
    const response = await bridgeRequest('START_BATCH_COLLECT_PRODUCTS', {
      clientBatchId: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      marketplacePlatform: marketplaces[0],
      marketplacePlatforms: marketplaces,
      urls,
      userId,
    }, 30000);

    if (!response?.success) throw new Error(response?.error || '创建采集批次失败');
    state.batch = response.batch;
    renderBatch();
    el('start-msg').textContent = `已入队 ${response.queued_count || urls.length} 条`;
    startPolling();
  } catch (error) {
    el('start-msg').textContent = '';
    toast(error.message || '采集启动失败', 'err', 6000);
  } finally {
    state.starting = false;
    el('start-btn').disabled = false;
  }
}

function startPolling() {
  stopPolling();
  state.pollTimer = setInterval(pollBatch, 1500);
  void pollBatch();
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

async function pollBatch() {
  const batchId = state.batch?.batchId;
  if (!batchId) return stopPolling();
  const userId = String(state.auth?.user?.userId || state.auth?.user?.id || '');
  try {
    const response = await bridgeRequest('GET_COLLECTION_BATCH', { batchId, userId }, 15000);
    if (response?.success && response.batch) {
      state.batch = response.batch;
      renderBatch();
      if (response.batch.status === 'completed') {
        stopPolling();
        await loadProducts();
        toast('采集批次已完成', 'ok');
      }
    }
  } catch (error) {
    stopPolling();
    el('start-msg').textContent = `轮询中断：${error.message}`;
  }
}

const BATCH_STATUS_TEXT = { queued: '排队中', running: '采集中', success: '成功', error: '失败' };

function renderBatch() {
  const batch = state.batch;
  if (!batch) return;
  el('batch-area').classList.remove('hidden');
  el('batch-id').textContent = batch.batchId ? `#${String(batch.batchId).slice(0, 12)}` : '';

  const rows = Array.isArray(batch.rows) ? batch.rows : [];
  const done = rows.filter(row => row.status === 'success').length;
  const failed = rows.filter(row => row.status === 'error').length;
  el('batch-summary').textContent = `进度 ${done + failed}/${rows.length} · 成功 ${done} · 失败 ${failed}`
    + (batch.status === 'completed' ? ' · 批次已结束' : '');

  const container = el('batch-rows');
  container.textContent = '';
  for (const row of rows) {
    const item = document.createElement('div');
    item.className = 'batch-row';

    const idx = document.createElement('span');
    idx.className = 'idx';
    idx.textContent = String((row.index ?? 0) + 1);

    const url = document.createElement('span');
    url.className = 'url';
    url.textContent = row.title || row.url || '';
    url.title = row.url || '';

    const status = document.createElement('span');
    const results = row.results || {};
    const failedPlatform = Object.values(results).find(entry => entry?.status === 'error');
    const statusKey = failedPlatform ? 'error' : (row.status || 'queued');
    status.className = `batch-status status-${statusKey}`;
    status.textContent = failedPlatform?.message
      ? `${BATCH_STATUS_TEXT[statusKey] || statusKey}：${String(failedPlatform.message).slice(0, 24)}`
      : (BATCH_STATUS_TEXT[statusKey] || statusKey);

    item.append(idx, url, status);
    container.append(item);
  }
}

/* ------------------------------------------------------------------ */
/* 采集箱                                                              */
/* ------------------------------------------------------------------ */

async function loadProducts() {
  const params = new URLSearchParams();
  const keyword = el('search-input').value.trim();
  const marketplace = el('filter-marketplace').value;
  const source = el('filter-source').value;
  if (keyword) params.set('q', keyword);
  if (marketplace) params.set('marketplace_platform', marketplace);
  if (source) params.set('source_platform', source);

  try {
    const data = await api(`/api/products?${params.toString()}`);
    state.products = data.items || [];
    renderStats(data.stats);
    renderProducts();
    void loadNavCounts();
  } catch (error) {
    toast(`读取采集箱失败：${error.message}`, 'err');
  }
}

async function loadNavCounts() {
  try {
    const stats = await api('/api/stats');
    state.stats = stats;
    el('nav-count-collect').textContent = stats.total || 0;
    const processing = (stats.by_status?.processing || 0) + (stats.by_status?.collected || 0);
    el('nav-count-process').textContent = processing;
    el('nav-count-ready').textContent = stats.ready || 0;
    const ai = stats.ai || {};
    const chip = el('ai-chip');
    chip.textContent = ai.configured ? `AI ${ai.model}` : 'AI 未配置';
    chip.className = `chip ${ai.configured ? 'ok' : 'warn'}`;
    chip.title = ai.configured ? `密钥来源：${ai.key_source}` : '在「设置」里配置模型密钥';
  } catch (_) { /* 统计失败不阻塞主流程 */ }
}

function renderStats(stats) {
  const container = el('stats');
  container.textContent = '';
  if (!stats) return;
  const chips = [`共 <b>${stats.total || 0}</b> 条`];
  for (const [key, value] of Object.entries(stats.by_marketplace || {})) {
    chips.push(`${key === 'ozon' ? 'Ozon' : 'WB'} <b>${value}</b>`);
  }
  for (const [key, value] of Object.entries(stats.by_source || {})) {
    chips.push(`${SOURCE_LABEL[key] || key} <b>${value}</b>`);
  }
  for (const html of chips) {
    const span = document.createElement('span');
    span.className = 'stat';
    span.innerHTML = html;
    container.append(span);
  }
}

function renderProducts() {
  const grid = el('product-grid');
  grid.textContent = '';
  const list = state.products;
  el('list-empty').classList.toggle('hidden', list.length > 0);

  for (const product of list) {
    const card = document.createElement('div');
    card.className = 'card' + (product.id === state.selectedId ? ' active' : '');
    card.tabIndex = 0;
    card.addEventListener('click', () => selectProduct(product.id));

    if (product.main_image) {
      const img = document.createElement('img');
      img.className = 'card-cover';
      img.src = product.main_image;
      img.loading = 'lazy';
      img.alt = '';
      img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
      card.append(img);
    } else {
      const placeholder = document.createElement('div');
      placeholder.className = 'card-cover placeholder';
      placeholder.textContent = '无主图';
      card.append(placeholder);
    }

    const body = document.createElement('div');
    body.className = 'card-body';

    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = product.title_ru || product.source_title || '（未命名商品）';
    title.title = product.source_title || '';

    const priceRow = document.createElement('div');
    priceRow.className = 'card-row';
    const price = document.createElement('span');
    price.className = 'card-price';
    price.textContent = product.sell_price_rub ? `${product.sell_price_rub} ₽` : (product.price_after_coupon || product.price_display || '价格待补');
    const sku = document.createElement('span');
    sku.className = 'card-sku';
    sku.textContent = `${product.sku_count} SKU`;
    priceRow.append(price, sku);

    const tagRow = document.createElement('div');
    tagRow.className = 'detail-tags';
    const sourceTag = document.createElement('span');
    sourceTag.className = 'tag';
    sourceTag.textContent = SOURCE_LABEL[product.source_platform] || product.source_platform || '未知来源';
    const marketTag = document.createElement('span');
    marketTag.className = `tag ${product.marketplace_platform === 'ozon' ? 'tag-ozon' : 'tag-wb'}`;
    marketTag.textContent = product.marketplace_platform === 'ozon' ? 'Ozon' : 'Wildberries';
    const statusTag = document.createElement('span');
    statusTag.className = 'tag';
    statusTag.textContent = STATUS_LABEL[product.status] || product.status;
    tagRow.append(sourceTag, marketTag, statusTag);

    body.append(title, priceRow, tagRow);
    card.append(body);
    grid.append(card);
  }
}

async function selectProduct(id) {
  state.selectedId = id;
  renderProducts();
  try {
    const product = await api(`/api/products/${id}`);
    renderDetail(product);
  } catch (error) {
    toast(`读取商品详情失败：${error.message}`, 'err');
  }
}

function renderDetail(product) {
  el('detail-empty').classList.add('hidden');
  el('detail-body').classList.remove('hidden');

  const cover = el('detail-cover');
  const firstImage = (product.main_images || [])[0];
  if (firstImage) {
    cover.src = firstImage;
    cover.classList.remove('hidden');
  } else {
    cover.removeAttribute('src');
    cover.classList.add('hidden');
  }

  el('detail-title').textContent = product.source_title || '（未命名商品）';

  const tags = el('detail-tags');
  tags.textContent = '';
  const chips = [
    SOURCE_LABEL[product.source_platform] || product.source_platform,
    product.marketplace_platform === 'ozon' ? 'Ozon' : 'Wildberries',
    STATUS_LABEL[product.status] || product.status,
  ].filter(Boolean);
  for (const text of chips) {
    const span = document.createElement('span');
    span.className = 'tag';
    span.textContent = text;
    tags.append(span);
  }
  for (const check of product.readiness?.checks || []) {
    const span = document.createElement('span');
    span.className = `tag ${check.ok ? 'tag-wb' : ''}`;
    span.textContent = `${check.ok ? '✓' : '✗'} ${check.label}`;
    tags.append(span);
  }

  const link = el('detail-link');
  link.href = product.source_url || '#';
  link.textContent = product.source_url ? '打开原始链接 ↗' : '无原始链接';

  el('detail-price').textContent = product.price_after_coupon || product.price_display || '—';
  el('detail-sku').textContent = `${(product.skus || []).length} 个`;
  el('detail-images').textContent = `${(product.main_images || []).length} 张`;
  el('detail-dimages').textContent = `${(product.description_images || []).length} 张`;
  el('detail-videos').textContent = `${(product.videos || []).length} 个`;
  el('detail-time').textContent = fmtTime(product.created_at);

  const skuTable = el('detail-skus');
  skuTable.textContent = '';
  for (const sku of product.skus || []) {
    const row = document.createElement('div');
    row.className = 'sku-row';
    const idNode = document.createElement('div');
    idNode.className = 'sku-id';
    idNode.textContent = Object.values(sku.variant_props || {}).filter(Boolean).join(' / ') || sku.source_sku_id || '默认规格';
    idNode.title = sku.prop_path || '';
    const price = document.createElement('div');
    price.className = 'sku-price';
    price.textContent = sku.price_after_coupon || sku.price_display || '—';
    const stock = document.createElement('div');
    stock.className = 'sku-stock';
    stock.textContent = sku.stock != null ? `库存 ${sku.stock}` : (sku.in_stock === false ? '缺货' : '');
    row.append(idNode, price, stock);
    skuTable.append(row);
  }
  if (!(product.skus || []).length) {
    const empty = document.createElement('div');
    empty.className = 'sku-row';
    empty.innerHTML = '<div class="sku-id">未采集到 SKU</div><div></div><div></div>';
    skuTable.append(empty);
  }

  const gallery = el('detail-gallery');
  gallery.textContent = '';
  const images = [...(product.main_images || []), ...(product.description_images || [])].slice(0, 40);
  for (const url of images) {
    const img = document.createElement('img');
    img.src = url;
    img.loading = 'lazy';
    img.alt = '';
    img.addEventListener('click', () => window.open(url, '_blank'));
    gallery.append(img);
  }

  el('to-process-btn').onclick = () => {
    openView('process');
    void window.GMProcess?.open(product.id);
  };

  el('delete-btn').onclick = async () => {
    if (!confirm('确认从采集箱删除该商品？')) return;
    await fetch(`/api/products/${product.id}`, { method: 'DELETE' });
    state.selectedId = null;
    el('detail-body').classList.add('hidden');
    el('detail-empty').classList.remove('hidden');
    await loadProducts();
    toast('已删除', 'ok');
  };
}

/* ------------------------------------------------------------------ */
/* 设置                                                                */
/* ------------------------------------------------------------------ */

async function loadSettingsForm() {
  try {
    const settings = await api('/api/settings');
    state.settings = settings;
    el('set-model').value = settings.ai.model || '';
    el('set-baseurl').value = settings.ai.base_url || '';
    el('set-apikey').value = '';
    el('set-key-state').textContent = settings.ai.api_key_set
      ? `已检测到模型密钥（来源：${settings.ai.key_source}）。一般无需填写，留空即沿用。`
      : '尚未配置模型密钥：请在下方填写，或在 DSH 的 .credentials.yaml 里配置 DEEPSEEK_API_KEY。';

    const pricing = settings.pricing || {};
    el('set-rate').value = pricing.rub_to_cny_rate;
    el('set-commission').value = pricing.commission_percent;
    el('set-acquiring').value = pricing.acquiring_percent;
    el('set-ads').value = pricing.ads_percent;
    el('set-logistics').value = pricing.logistics_cny;
    el('set-packaging').value = pricing.packaging_cny;
    el('set-margin').value = pricing.target_margin_percent;
    el('set-rounding').value = pricing.rounding;
  } catch (error) {
    toast(`读取设置失败：${error.message}`, 'err');
  }
}

el('settings-save').addEventListener('click', async () => {
  const payload = {
    ai: {
      model: el('set-model').value.trim() || 'deepseek-chat',
      baseUrl: el('set-baseurl').value.trim() || undefined,
      apiKey: el('set-apikey').value.trim(),
    },
    pricing: {
      rub_to_cny_rate: Number(el('set-rate').value),
      commission_percent: Number(el('set-commission').value),
      acquiring_percent: Number(el('set-acquiring').value),
      ads_percent: Number(el('set-ads').value),
      logistics_cny: Number(el('set-logistics').value),
      packaging_cny: Number(el('set-packaging').value),
      target_margin_percent: Number(el('set-margin').value),
      rounding: Number(el('set-rounding').value),
    },
  };
  try {
    await api('/api/settings', { method: 'PUT', body: payload });
    toast('设置已保存', 'ok');
    await loadSettingsForm();
    void loadNavCounts();
  } catch (error) {
    toast(`保存失败：${error.message}`, 'err');
  }
});

/* ------------------------------------------------------------------ */
/* 交互绑定                                                            */
/* ------------------------------------------------------------------ */

el('urls').addEventListener('input', updateUrlCount);
el('start-btn').addEventListener('click', startBatch);
el('clear-btn').addEventListener('click', () => {
  el('urls').value = '';
  updateUrlCount();
});
el('paste-btn').addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    el('urls').value = [el('urls').value.trim(), text.trim()].filter(Boolean).join('\n');
    updateUrlCount();
  } catch (error) {
    toast(`读取剪贴板失败：${error.message}`, 'err');
  }
});
el('refresh-btn').addEventListener('click', async () => {
  await loadProducts();
  await refreshAuthState();
  if (state.view === 'process') void window.GMProcess?.refresh();
  toast('已刷新', 'ok', 1500);
});
el('search-input').addEventListener('input', debounce(loadProducts, 300));
el('filter-marketplace').addEventListener('change', loadProducts);
el('filter-source').addEventListener('change', loadProducts);

/* ------------------------------------------------------------------ */
/* 共享命名空间（给 process.js 用）                                     */
/* ------------------------------------------------------------------ */

window.GM = {
  api,
  toast,
  el,
  state,
  openView,
  loadProducts,
  loadNavCounts,
  fmtTime,
  SOURCE_LABEL,
  STATUS_LABEL,
  getSettings: () => state.settings,
};

(async function init() {
  updateUrlCount();
  await showServerStats();
  await detectExtension();
  await refreshAuthState();
  await loadProducts();
  await loadSettingsForm();
  if (!state.userNavigated) openView('collect');
})();

async function showServerStats() {
  try {
    const health = await api('/api/health');
    const chip = el('server-chip');
    chip.textContent = `本地服务 ${health.build}`;
    chip.className = 'chip';
    chip.title = `已存商品 ${health.products} 条`;
  } catch (_) {
    el('server-chip').textContent = '本地服务不可达';
    el('server-chip').className = 'chip warn';
  }
}
