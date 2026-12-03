'use strict';

/**
 * 加工箱：把采集到的商品加工成可上架状态。
 * 依赖 dashboard.js 暴露的 window.GM 命名空间（api / toast / el / state / 常量）。
 */
(function () {
  const GM = window.GM;
  if (!GM) return;

  const { api, toast, el } = GM;
  const SOURCE_LABEL = GM.SOURCE_LABEL;
  const STATUS_LABEL = GM.STATUS_LABEL;
  const QUEUE_STATUSES = ['collected', 'processing', 'ready'];

  const ui = {
    mounted: false,
    list: [],
    currentId: null,
    product: null,
    draft: null,
    defaults: null,
    busy: false,
  };

  /* ---------------------------------------------------------------- */
  /* 队列                                                              */
  /* ---------------------------------------------------------------- */

  async function loadQueue() {
    try {
      const filter = el('process-filter')?.value || '';
      const data = await api('/api/products?limit=200');
      let items = data.items || [];
      if (filter) {
        items = items.filter(item => (item.status || 'collected') === filter);
      } else {
        items = items.filter(item => QUEUE_STATUSES.includes(item.status || 'collected'));
      }
      ui.list = items;
      renderQueue();
      if (ui.currentId && !items.some(item => item.id === ui.currentId)) {
        ui.currentId = null;
        ui.product = null;
        ui.draft = null;
        el('process-body')?.classList.add('hidden');
        el('process-empty')?.classList.remove('hidden');
      }
      if (!ui.currentId && items.length) await open(items[0].id);
    } catch (error) {
      toast(`读取加工队列失败：${error.message}`, 'err');
    }
  }

  function renderQueue() {
    const container = el('process-list');
    if (!container) return;
    container.textContent = '';
    if (!ui.list.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = '队列为空，先去采集箱采几条商品';
      container.append(empty);
      return;
    }
    for (const item of ui.list) {
      const node = document.createElement('div');
      node.className = 'process-item' + (item.id === ui.currentId ? ' active' : '');
      node.addEventListener('click', () => { void open(item.id); });

      if (item.main_image) {
        const img = document.createElement('img');
        img.src = item.main_image;
        img.loading = 'lazy';
        img.alt = '';
        node.append(img);
      } else {
        const holder = document.createElement('img');
        holder.style.visibility = 'hidden';
        node.append(holder);
      }

      const body = document.createElement('div');
      body.className = 'pi-body';
      const title = document.createElement('div');
      title.className = 'pi-title';
      title.textContent = item.title_ru || item.source_title || '（未命名）';
      title.title = item.source_title || '';

      const meta = document.createElement('div');
      meta.className = 'pi-meta';
      const source = document.createElement('span');
      source.className = 'tag';
      source.textContent = SOURCE_LABEL[item.source_platform] || item.source_platform;
      const status = document.createElement('span');
      status.className = 'tag';
      status.textContent = STATUS_LABEL[item.status] || item.status;
      const sku = document.createElement('span');
      sku.textContent = `${item.selected_sku_count || 0}/${item.sku_count} SKU`;
      meta.append(source, status, sku);

      body.append(title, meta);
      node.append(body);
      container.append(node);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 打开商品                                                          */
  /* ---------------------------------------------------------------- */

  async function open(productId) {
    if (!productId) return;
    ui.currentId = productId;
    renderQueue();
    try {
      const product = await api(`/api/products/${productId}`);
      ui.product = product;
      ui.defaults = product.settings?.pricing || GM.getSettings()?.pricing || null;
      const workspace = product.workspace || {};
      ui.draft = {
        selected_sku_ids: [...(workspace.selected_sku_ids || [])],
        selected_main_images: [...(workspace.selected_main_images || [])],
        selected_detail_images: [...(workspace.selected_detail_images || [])],
        notes: workspace.notes || '',
        copywriting: workspace.copywriting ? { ...workspace.copywriting } : null,
        pricing: workspace.pricing ? { ...workspace.pricing } : null,
        status: product.status || 'collected',
      };
      renderEditor();
    } catch (error) {
      toast(`读取商品失败：${error.message}`, 'err');
    }
  }

  function renderEditor() {
    const product = ui.product;
    if (!product) return;
    el('process-empty')?.classList.add('hidden');
    el('process-body')?.classList.remove('hidden');

    const cover = el('pe-cover');
    const first = ui.draft.selected_main_images[0] || (product.main_images || [])[0];
    if (first) {
      cover.src = first;
      cover.style.visibility = 'visible';
    } else {
      cover.removeAttribute('src');
      cover.style.visibility = 'hidden';
    }

    el('pe-title').textContent = ui.draft.copywriting?.title_ru || product.source_title || '（未命名商品）';

    renderHeadTags();
    renderReadinessFromChecks(Array.isArray(product.readiness) ? product.readiness : product.readiness?.checks);
    renderCopyPanel();
    renderImages();
    renderSkus();
    renderPricingPanel();
  }

  function renderHeadTags() {
    const product = ui.product;
    const tags = el('pe-tags');
    tags.textContent = '';
    const chips = [
      SOURCE_LABEL[product.source_platform] || product.source_platform,
      product.marketplace_platform === 'ozon' ? 'Ozon' : 'Wildberries',
      STATUS_LABEL[ui.draft.status] || ui.draft.status,
      `${(product.skus || []).length} 个原始 SKU`,
    ];
    for (const text of chips.filter(Boolean)) {
      const span = document.createElement('span');
      span.className = 'tag';
      span.textContent = text;
      tags.append(span);
    }
  }

  function renderReadinessFromChecks(checks) {
    const container = el('pe-readiness');
    container.textContent = '';
    const items = Array.isArray(checks) ? checks : [];
    if (!items.length) {
      const span = document.createElement('span');
      span.className = 'r';
      span.textContent = '保存后评估上架条件';
      container.append(span);
      return;
    }
    for (const check of items) {
      const span = document.createElement('span');
      span.className = `r ${check.ok ? 'ok' : ''}`;
      span.textContent = `${check.ok ? '✓' : '○'} ${check.label}`;
      container.append(span);
    }
  }

  /* ---------------------------------------------------------------- */
  /* 文案 tab                                                          */
  /* ---------------------------------------------------------------- */

  function renderCopyPanel() {
    const copy = ui.draft.copywriting;
    el('copy-title-ru').value = copy?.title_ru || '';
    el('copy-title-zh').value = copy?.title_zh || '';
    el('copy-description-ru').value = copy?.description_ru || '';
    el('copy-bullets-ru').value = Array.isArray(copy?.bullets_ru) ? copy.bullets_ru.join('\n') : '';
    el('copy-keywords-ru').value = Array.isArray(copy?.keywords_ru) ? copy.keywords_ru.join(', ') : '';
    el('copy-category').value = copy?.category_guess?.platform_path_ru || copy?.category_guess || '';
    el('copy-notes-zh').value = copy?.notes_zh || '';
    el('copy-status').textContent = copy?.generated_at
      ? `已生成（${GM.fmtTime(copy.generated_at)}）${copy.edited ? ' · 已手动编辑' : ''}`
      : '尚未生成文案，点右上角「生成俄语文案」';
  }

  function readCopyFromForm() {
    const base = ui.draft.copywriting ? { ...ui.draft.copywriting } : {
      platform: ui.product?.marketplace_platform || 'wildberries',
    };
    const categoryText = el('copy-category').value.trim();
    const previousCategory = base.category_guess;
    let category = previousCategory;
    if (typeof previousCategory === 'object' && previousCategory) {
      category = { ...previousCategory, platform_path_ru: categoryText };
    } else if (categoryText) {
      category = { platform_path_ru: categoryText };
    }
    return {
      ...base,
      title_ru: el('copy-title-ru').value.trim(),
      title_zh: el('copy-title-zh').value.trim(),
      description_ru: el('copy-description-ru').value.trim(),
      bullets_ru: el('copy-bullets-ru').value.split('\n').map(line => line.trim()).filter(Boolean),
      keywords_ru: el('copy-keywords-ru').value.split(/[,\n]/).map(word => word.trim()).filter(Boolean),
      category_guess: category,
      notes_zh: el('copy-notes-zh').value.trim(),
    };
  }

  async function generateCopy() {
    if (ui.busy || !ui.currentId) return;
    ui.busy = true;
    const button = el('copy-generate');
    const headButton = el('pe-generate');
    button.disabled = true;
    headButton.disabled = true;
    el('copy-status').textContent = '正在调用模型生成俄语文案，通常 5–15 秒…';
    try {
      const data = await api(`/api/products/${ui.currentId}/copywriting`, {
        method: 'POST',
        body: { hint: el('ai-hint').value.trim() || undefined },
      });
      ui.draft.copywriting = data.copywriting;
      ui.draft.status = data.readiness?.ready ? 'ready' : 'processing';
      renderCopyPanel();
      renderHeadTags();
      renderReadinessFromChecks(data.readiness?.checks);
      el('pe-title').textContent = data.copywriting?.title_ru || ui.product.source_title;
      toast(`文案已生成（${data.model} · ${(data.elapsed_ms / 1000).toFixed(1)}s）`, 'ok', 4000);
      void loadQueue();
    } catch (error) {
      el('copy-status').textContent = `生成失败：${error.message}`;
      toast(`文案生成失败：${error.message}`, 'err', 6000);
    } finally {
      ui.busy = false;
      button.disabled = false;
      headButton.disabled = false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* 图片 tab                                                          */
  /* ---------------------------------------------------------------- */

  const PRESET_LIMITS = { 10: 10, 6: 6, all: Infinity, none: 0 };

  function renderImages() {
    const product = ui.product;
    renderPickGrid('image-main-grid', product.main_images || [], ui.draft.selected_main_images, 'main');
    renderPickGrid('image-detail-grid', product.description_images || [], ui.draft.selected_detail_images, 'detail');
    el('image-status').textContent = `主图 ${ui.draft.selected_main_images.length}/${(product.main_images || []).length} · 详情图 ${ui.draft.selected_detail_images.length}/${(product.description_images || []).length}`;
  }

  function renderPickGrid(containerId, urls, selected, kind) {
    const container = el(containerId);
    if (!container) return;
    container.textContent = '';
    if (!urls.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = kind === 'main' ? '未采集到主图' : '未采集到详情图';
      container.append(empty);
      return;
    }
    for (const url of urls) {
      const on = selected.includes(url);
      const pick = document.createElement('div');
      pick.className = `pick ${on ? 'on' : ''}`;
      pick.title = url;
      const img = document.createElement('img');
      img.src = url;
      img.loading = 'lazy';
      img.alt = '';
      const check = document.createElement('span');
      check.className = 'pick-check';
      check.textContent = on ? '✓' : '';
      pick.append(img, check);
      pick.addEventListener('click', () => {
        const target = kind === 'main' ? ui.draft.selected_main_images : ui.draft.selected_detail_images;
        const index = target.indexOf(url);
        if (index >= 0) target.splice(index, 1);
        else target.push(url);
        renderImages();
        if (kind === 'main') {
          const first = ui.draft.selected_main_images[0];
          if (first) el('pe-cover').src = first;
        }
      });
      container.append(pick);
    }
  }

  function applyImagePreset(limit) {
    const urls = ui.product?.main_images || [];
    ui.draft.selected_main_images = Number.isFinite(limit) ? urls.slice(0, limit) : [];
    renderImages();
    if (ui.draft.selected_main_images[0]) el('pe-cover').src = ui.draft.selected_main_images[0];
  }

  /* ---------------------------------------------------------------- */
  /* SKU tab                                                           */
  /* ---------------------------------------------------------------- */

  function skuKey(sku, index) {
    const sourceId = sku && sku.source_sku_id != null ? String(sku.source_sku_id) : '';
    return sourceId || `sku_${index}`;
  }

  function parseMoney(text) {
    const match = String(text ?? '').replace(/,/g, '').match(/-?\d+(\.\d+)?/);
    return match ? Number(match[0]) : 0;
  }

  function defaultPurchaseCny() {
    const product = ui.product || {};
    const fromSku = (product.skus || []).map(sku => parseMoney(sku.price_after_coupon || sku.price_display)).find(value => value > 0);
    return ui.draft.pricing?.purchase_cny || fromSku || parseMoney(product.price_after_coupon || product.price_display) || 0;
  }

  function renderSkus() {
    const container = el('sku-edit-rows');
    const product = ui.product || {};
    const skus = product.skus || [];
    const prices = ui.draft.pricing?.sku_prices || {};
    container.textContent = '';

    if (!skus.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = '未采集到 SKU，无法加工';
      container.append(empty);
      el('sku-status').textContent = '';
      return;
    }

    const purchase = defaultPurchaseCny();
    skus.forEach((sku, index) => {
      const key = skuKey(sku, index);
      const row = document.createElement('div');
      row.className = 'sku-edit-row';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = ui.draft.selected_sku_ids.includes(key);
      checkbox.addEventListener('change', () => {
        const list = ui.draft.selected_sku_ids;
        const at = list.indexOf(key);
        if (checkbox.checked && at < 0) list.push(key);
        if (!checkbox.checked && at >= 0) list.splice(at, 1);
        updateSkuStatus();
      });

      const props = document.createElement('div');
      props.className = 'se-props';
      props.textContent = Object.values(sku.variant_props || {}).filter(Boolean).join(' / ') || key;
      props.title = sku.prop_path || key;

      const purchaseInput = document.createElement('input');
      purchaseInput.type = 'number';
      purchaseInput.step = '0.01';
      purchaseInput.value = Number(purchase).toFixed(2);
      purchaseInput.dataset.role = 'purchase';

      const priceInput = document.createElement('input');
      priceInput.type = 'number';
      priceInput.step = '1';
      priceInput.value = prices[key] || (ui.draft.pricing?.sell_price_rub ?? '');
      priceInput.dataset.role = 'price';
      priceInput.dataset.skuKey = key;

      const stock = document.createElement('div');
      stock.className = 'muted small';
      stock.style.textAlign = 'right';
      stock.textContent = sku.stock != null ? String(sku.stock) : (sku.in_stock === false ? '缺货' : '—');

      row.append(checkbox, props, purchaseInput, priceInput, stock);
      container.append(row);
    });

    updateSkuStatus();
  }

  function updateSkuStatus() {
    const total = (ui.product?.skus || []).length;
    el('sku-status').textContent = `已选 ${ui.draft.selected_sku_ids.length}/${total} 个 SKU`;
  }

  function readSkuPrices() {
    const prices = {};
    for (const input of document.querySelectorAll('#sku-edit-rows input[data-role="price"]')) {
      const value = Number(input.value);
      if (input.value !== '' && Number.isFinite(value) && value > 0) {
        prices[input.dataset.skuKey] = Math.round(value);
      }
    }
    return prices;
  }

  /* ---------------------------------------------------------------- */
  /* 定价 tab                                                          */
  /* ---------------------------------------------------------------- */

  function renderPricingPanel() {
    const defaults = ui.defaults || {};
    const pricing = ui.draft.pricing || {};
    el('pr-purchase').value = Number(defaultPurchaseCny()).toFixed(2);
    el('pr-rate').value = pricing.rub_to_cny_rate ?? defaults.rub_to_cny_rate ?? 0.0882;
    el('pr-commission').value = pricing.commission_percent ?? defaults.commission_percent ?? 20;
    el('pr-acquiring').value = pricing.acquiring_percent ?? defaults.acquiring_percent ?? 1.5;
    el('pr-ads').value = pricing.ads_percent ?? defaults.ads_percent ?? 5;
    el('pr-logistics').value = pricing.logistics_cny ?? defaults.logistics_cny ?? 12;
    el('pr-packaging').value = pricing.packaging_cny ?? defaults.packaging_cny ?? 1.5;
    el('pr-margin').value = pricing.target_margin_percent ?? defaults.target_margin_percent ?? 25;
    renderPriceResult(pricing.sell_price_rub ? pricing : null);
  }

  function readPricingForm() {
    return {
      rub_to_cny_rate: Number(el('pr-rate').value),
      commission_percent: Number(el('pr-commission').value),
      acquiring_percent: Number(el('pr-acquiring').value),
      ads_percent: Number(el('pr-ads').value),
      logistics_cny: Number(el('pr-logistics').value),
      packaging_cny: Number(el('pr-packaging').value),
      target_margin_percent: Number(el('pr-margin').value),
    };
  }

  function renderPriceResult(pricing) {
    const box = el('pr-result');
    if (!pricing || !Number(pricing.sell_price_rub)) {
      box.innerHTML = '<span class="muted">填写采购价后点「计算建议售价」</span>';
      return;
    }
    const profit = Number(pricing.profit_cny || 0);
    const rate = Number(pricing.profit_rate || 0);
    box.innerHTML = `
      <div>建议售价 <span class="big">${Math.round(pricing.sell_price_rub)} ₽</span>
        <span class="muted small">约 ${(pricing.sell_price_rub * (pricing.rub_to_cny_rate || 0.0882)).toFixed(1)} ¥</span></div>
      <div class="grid3">
        <div class="kv"><span>总成本</span><b>${Number(pricing.total_cost_cny || 0).toFixed(2)} ¥</b></div>
        <div class="kv"><span>回款</span><b>${Number(pricing.revenue_cny || 0).toFixed(2)} ¥</b></div>
        <div class="kv"><span>净利</span><b>${profit.toFixed(2)} ¥</b></div>
        <div class="kv"><span>净利率</span><b>${Number(rate).toFixed(1)}%</b></div>
      </div>`;
  }

  async function calcPrice() {
    const purchase = Number(el('pr-purchase').value || 0);
    if (!(purchase > 0)) return toast('请先填写采购价', 'err');
    try {
      const data = await api('/api/tools/pricing-quote', {
        method: 'POST',
        body: { purchase_cny: purchase, overrides: readPricingForm() },
      });
      if (!data?.ok) {
        renderPriceResult(null);
        return toast(data?.error || '定价参数不合理：费率与目标利润之和必须小于 100%', 'err', 6000);
      }
      const pricing = {
        ...readPricingForm(),
        purchase_cny: purchase,
        sell_price_rub: Math.round(data.price_rub),
        total_cost_cny: data.total_cost_cny,
        revenue_cny: data.revenue_cny,
        profit_cny: data.profit_cny,
        profit_rate: data.profit_rate,
      };
      ui.draft.pricing = { ...(ui.draft.pricing || {}), ...pricing };
      renderPriceResult(pricing);
    } catch (error) {
      toast(`计算失败：${error.message}`, 'err');
    }
  }

  function applyPriceToSkus() {
    const pricing = ui.draft.pricing || {};
    const price = Math.round(Number(pricing.sell_price_rub || 0));
    if (!price) return toast('请先计算建议售价', 'err');
    const purchase = Number(el('pr-purchase').value || 0);
    for (const input of document.querySelectorAll('#sku-edit-rows input[data-role="price"]')) {
      input.value = price;
    }
    for (const input of document.querySelectorAll('#sku-edit-rows input[data-role="purchase"]')) {
      if (input.value === '') input.value = purchase.toFixed(2);
    }
    toast(`已把 ${price} ₽ 应用到全部 SKU`, 'ok');
  }

  /* ---------------------------------------------------------------- */
  /* 保存                                                              */
  /* ---------------------------------------------------------------- */

  async function saveWorkspace() {
    if (ui.busy || !ui.currentId) return;
    ui.busy = true;
    const button = el('pe-save');
    button.disabled = true;
    button.textContent = '保存中…';
    try {
      const purchase = Number(el('pr-purchase').value || 0);
      const pricing = {
        ...readPricingForm(),
        ...(ui.draft.pricing || {}),
        purchase_cny: purchase,
        sku_prices: readSkuPrices(),
      };
      const payload = {
        selected_sku_ids: ui.draft.selected_sku_ids,
        selected_main_images: ui.draft.selected_main_images,
        selected_detail_images: ui.draft.selected_detail_images,
        notes: ui.draft.notes,
        copywriting: readCopyFromForm(),
        pricing,
      };
      const data = await api(`/api/products/${ui.currentId}/workspace`, { method: 'PATCH', body: payload });
      ui.product.workspace = data.workspace;
      ui.product.readiness = data.readiness?.checks || ui.product.readiness;
      ui.draft.copywriting = data.workspace.copywriting;
      ui.draft.pricing = data.workspace.pricing;
      ui.draft.status = data.status;
      renderHeadTags();
      renderReadinessFromChecks(data.readiness?.checks);
      toast(data.readiness?.ready ? '已保存：该商品可以上架了（见「待上架」）' : '已保存', 'ok');
      void loadQueue();
    } catch (error) {
      toast(`保存失败：${error.message}`, 'err', 6000);
    } finally {
      ui.busy = false;
      button.disabled = false;
      button.textContent = '保存加工结果';
    }
  }

  /* ---------------------------------------------------------------- */
  /* tab 切换与事件                                                    */
  /* ---------------------------------------------------------------- */

  const TAB_PANELS = { copy: 'panel-copy', images: 'panel-images', skus: 'panel-skus', pricing: 'panel-pricing' };

  function setTab(tab) {
    for (const button of document.querySelectorAll('#pe-tabs .tab')) {
      button.classList.toggle('active', button.dataset.tab === tab);
    }
    for (const [key, id] of Object.entries(TAB_PANELS)) {
      el(id)?.classList.toggle('hidden', key !== tab);
    }
  }

  function bind() {
    if (ui.mounted) return;
    ui.mounted = true;

    el('pe-tabs')?.addEventListener('click', (event) => {
      const button = event.target.closest('.tab');
      if (button) setTab(button.dataset.tab);
    });

    el('copy-generate')?.addEventListener('click', generateCopy);
    el('pe-generate')?.addEventListener('click', generateCopy);
    el('pe-save')?.addEventListener('click', saveWorkspace);

    el('image-preset')?.addEventListener('change', () => {
      const limit = PRESET_LIMITS[el('image-preset').value];
      applyImagePreset(limit);
    });

    el('panel-skus')?.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-sku-action]');
      if (!button) return;
      const action = button.dataset.skuAction;
      const keys = (ui.product?.skus || []).map((sku, index) => skuKey(sku, index));
      ui.draft.selected_sku_ids = action === 'all' ? keys : [];
      for (const checkbox of document.querySelectorAll('#sku-edit-rows input[type="checkbox"]')) {
        checkbox.checked = action === 'all';
      }
      updateSkuStatus();
    });

    el('pr-calc')?.addEventListener('click', calcPrice);
    el('pr-apply')?.addEventListener('click', applyPriceToSkus);
    el('process-filter')?.addEventListener('change', loadQueue);
  }

  /* ---------------------------------------------------------------- */
  /* 对外接口                                                          */
  /* ---------------------------------------------------------------- */

  window.GMProcess = {
    mount() {
      bind();
      setTab('copy');
      void loadQueue();
    },
    refresh() {
      void loadQueue();
      if (ui.currentId) void open(ui.currentId);
    },
    open(productId) {
      bind();
      void open(productId);
    },
  };
})();
