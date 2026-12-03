// 在网页请求完成后复用商品响应，不补发请求，不读取登录凭证或购买用 payload。
(() => {
  if (window.__goldminerWbMetricsPage) return;
  const records = new Map();
  const ttl = 10 * 60 * 1000;
  let pageUrl = window.location.href;
  let requestSequence = 0;

  /** 判断是否为商品详情，变体切换可以在同一文档内复用已加载的商品数据。 */
  function isDetailPageUrl(value) {
    try { return /^\/catalog\/\d+\/detail\.aspx$/i.test(new URL(value).pathname); }
    catch (_) { return false; }
  }

  /** 列表上下文改变时清理缓存；详情间只保留有时效限制的商品卡与变体数据。 */
  function syncPage() {
    if (pageUrl !== window.location.href) {
      if (isDetailPageUrl(pageUrl) && isDetailPageUrl(window.location.href)) {
        for (const [sku, record] of records) {
          if (record.priority < 2 || Date.now() - record.at >= ttl) records.delete(sku);
        }
      } else records.clear();
      pageUrl = window.location.href;
    }
  }

  /** 只观察 WB 同域内部商品接口，不处理账号、支付或第三方请求。 */
  function getProductRequestPriority(input) {
    try {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input?.url, window.location.href);
      if (url.origin !== window.location.origin ||
        !/^\/__internal\/u-(?:recom|search|catalog|card)\//.test(url.pathname)) return 0;
      if (/^\/__internal\/u-card\/cards\/v\d+\/detail$/.test(url.pathname)) return 3;
      return /^\/__internal\/u-card\/cards\/v\d+\/list$/.test(url.pathname) ? 2 : 1;
    } catch (_) { return 0; }
  }

  /** 仅保留指标需要的字段，限制商品数、规格数和文本长度。 */
  function remember(payload, requestPage, priority, sequence) {
    syncPage();
    // WB 可先请求新变体再更新 URL；详情响应按返回的商品 ID 缓存，不能只按发起页 URL 丢弃。
    if (requestPage !== pageUrl && !(priority >= 2 && isDetailPageUrl(requestPage) && isDetailPageUrl(pageUrl))) return;
    const products = Array.isArray(payload) ? payload : payload?.products ?? payload?.data?.products;
    if (!Array.isArray(products)) return;
    const skus = [];
    for (const product of products.slice(0, 300)) {
      const id = String(product?.id ?? '');
      if (!/^\d+$/.test(id)) continue;
      // 当前文档的完整详情响应优先，后到的推荐或变体列表不能覆盖其价格、库存。
      const previous = records.get(id);
      if (previous && Date.now() - previous.at < ttl && previous.priority > priority) continue;
      if (previous?.priority === priority && previous.sequence > sequence) continue;
      const item = { id };
      for (const key of ['name', 'brand']) {
        if (typeof product[key] === 'string') item[key] = product[key].slice(0, 500);
      }
      for (const key of ['reviewRating', 'nmReviewRating', 'rating', 'feedbacks', 'nmFeedbacks',
        'weight', 'totalQuantity', 'matchId', 'supplierId', 'salePriceU', 'priceU']) {
        if (typeof product[key] === 'number' && Number.isFinite(product[key])) item[key] = product[key];
      }
      item.sizes = (Array.isArray(product.sizes) ? product.sizes : []).slice(0, 80).map(size => ({
        price: Object.fromEntries(['product', 'total', 'basic'].filter(key =>
          typeof size?.price?.[key] === 'number' && Number.isFinite(size.price[key]),
        ).map(key => [key, size.price[key]])),
      }));
      // 不用仅有 SKU 的对象覆盖之前已取得的有效数据。
      if (Object.keys(item).length <= 2 && !item.sizes.some(size => Object.keys(size.price).length)) continue;
      records.delete(id);
      records.set(id, { item, at: Date.now(), priority, sequence });
      skus.push(id);
    }
    while (records.size > 300) records.delete(records.keys().next().value);
    if (skus.length) window.postMessage({ type: 'GOLDMINER_WB_NATIVE_METRICS_READY', skus }, window.location.origin);
  }

  window.__goldminerWbMetricsPage = {
    read(skus) {
      syncPage();
      return (Array.isArray(skus) ? skus : []).slice(0, 40).flatMap(sku => {
        const record = records.get(String(sku));
        if (!record || Date.now() - record.at >= ttl) return [];
        return [record.item];
      });
    },
  };

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const promise = originalFetch.apply(this, args);
    const requestPage = window.location.href;
    const priority = getProductRequestPriority(args[0]);
    const sequence = ++requestSequence;
    if (priority) {
      // 不等待副本解析，不消费原响应；任何观察失败均不影响网站请求。
      void promise.then(response => {
        if (!response.ok || Number(response.headers.get('content-length')) > 2_000_000) return;
        return response.clone().json().then(payload => remember(payload, requestPage, priority, sequence));
      }).catch(() => {});
    }
    return promise;
  };

  // WB 可能使用 XHR 加载列表，同样只观察完成后的响应。
  const requests = new WeakMap();
  const originalOpen = XMLHttpRequest.prototype.open;
  const originalSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    requests.set(this, { priority: getProductRequestPriority(url), page: window.location.href, sequence: ++requestSequence });
    return originalOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    const request = requests.get(this);
    if (request?.priority) this.addEventListener('load', () => {
      try {
        if (this.status < 200 || this.status >= 300) return;
        if (this.responseType === 'json') remember(this.response, request.page, request.priority, request.sequence);
        else if ((!this.responseType || this.responseType === 'text') && this.responseText.length <= 2_000_000) {
          remember(JSON.parse(this.responseText), request.page, request.priority, request.sequence);
        }
      } catch (_) { /* 观察失败不改变网站响应。 */ }
    }, { once: true });
    return originalSend.apply(this, args);
  };
})();
