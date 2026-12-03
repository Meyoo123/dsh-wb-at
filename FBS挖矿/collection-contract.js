(function initCollectionContract(root, factory) {
  const contract = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = contract;
  }
  if (root) {
    root.GoldMinerCollectionContract = contract;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createCollectionContract() {
  function trim(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  // 单一域名表供扩展上下文和 MAIN 页面注入共用；子域名必须有点号边界。
  const platformDomainRules = [
    { platform: 'wildberries', domains: ['wildberries.ru'] },
    { platform: 'amazon', domains: ['amazon.com', 'amazon.co.uk', 'amazon.de', 'amazon.fr', 'amazon.it', 'amazon.es', 'amazon.ca', 'amazon.com.mx', 'amazon.com.br', 'amazon.co.jp'] },
    { platform: 'ozon', domains: ['ozon.ru'] },
    { platform: 'pdd', domains: ['yangkeduo.com', 'pinduoduo.com'] },
    { platform: '1688', domains: ['1688.com'] },
    { platform: 'tmall', domains: ['tmall.hk', 'tmall.com'] },
    { platform: 'taobao', domains: ['taobao.com'] },
  ];

  /**
   * 返回可跨页面注入的域名规则副本，调用方修改不会污染共享表。
   * @returns {Array} 平台与完整域名后缀的可序列化列表。
   */
  function getPlatformDomainRules() {
    return platformDomainRules.map(rule => ({ platform: rule.platform, domains: [...rule.domains] }));
  }

  /**
   * 按真实 HTTP 主机名识别采集平台，不读取路径、参数或片段中的域名。
   * @param {string} url 待识别地址；空值和无效地址不猜测平台。
   * @param {string} baseUrl 可选基准地址，仅用于解析相对链接。
   * @returns {string} 已支持的平台，或 unknown。
   */
  function detectPlatformFromUrl(url, baseUrl = '') {
    if (!trim(url)) return 'unknown';
    try {
      const parsed = new URL(trim(url), baseUrl || undefined);
      if (!['http:', 'https:'].includes(parsed.protocol)) return 'unknown';
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
      return platformDomainRules.find(rule => rule.domains.some(domain => host === domain || host.endsWith(`.${domain}`)))?.platform || 'unknown';
    } catch (_) {
      return 'unknown';
    }
  }

  function resolveCollectionRouting(finalUrl, requestedUrl) {
    const finalPlatform = detectPlatformFromUrl(finalUrl);
    const requestedPlatform = detectPlatformFromUrl(requestedUrl);
    const resolvedPlatform = finalPlatform !== 'unknown' ? finalPlatform : requestedPlatform;
    return {
      finalUrl: trim(finalUrl),
      requestedUrl: trim(requestedUrl),
      finalPlatform,
      requestedPlatform,
      resolvedPlatform,
      platformCorrected: finalPlatform !== 'unknown' && requestedPlatform !== 'unknown' && finalPlatform !== requestedPlatform,
    };
  }

  function collectImageUrls(payload) {
    const urls = [];
    const append = (value) => {
      if (Array.isArray(value)) {
        value.forEach(append);
      } else if (trim(value)) {
        urls.push(trim(value));
      }
    };
    append(payload?.main_images);
    (Array.isArray(payload?.skus) ? payload.skus : []).forEach((sku) => {
      append(sku?.sku_image);
      append(sku?.main_gallery_images);
    });
    return Array.from(new Set(urls));
  }

  function hasUsableSku(sku) {
    if (!sku || typeof sku !== 'object') return false;
    const hasImage = collectImageUrls({ skus: [sku] }).length > 0;
    const hasPrice = Number.isFinite(Number(sku.price_display)) && Number(sku.price_display) > 0;
    const hasProps = sku.variant_props && typeof sku.variant_props === 'object' && Object.keys(sku.variant_props).length > 0;
    return hasImage || hasPrice || hasProps;
  }

  function parsePositiveNumber(value) {
    if (typeof value === 'number') {
      return Number.isFinite(value) && value > 0 ? value : null;
    }
    if (typeof value !== 'string') return null;
    const normalized = value.trim().replace(/[^\d.-]/g, '');
    if (!normalized) return null;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  function isGenericPddTitle(value) {
    const normalized = trim(value).replace(/\s+/g, '');
    return normalized === '拼多多' || normalized === '拼多多商城';
  }

  function isGenericWildberriesTitle(value) {
    const normalized = trim(value).replace(/\s+/g, ' ');
    if (!normalized) return true;
    if (/^\d(?:[\d\s.,]*)(?:\s*₽)?$/.test(normalized)) return true;
    return /^wildberries$/i.test(normalized) || /Интернет.?магазин Wildberries/i.test(normalized)
      || /^(?:access denied|forbidden|security check|captcha|страница не найдена|доступ ограничен)(?:\b|$)/i.test(normalized);
  }

  function collectWildberriesVariantProductIds(skus) {
    const ids = [];
    const append = (value) => {
      const normalized = trim(value);
      if (/^\d+$/.test(normalized) && !ids.includes(normalized)) ids.push(normalized);
    };
    (Array.isArray(skus) ? skus : []).forEach((sku) => {
      append(sku?.variant_props?.['Артикул WB']);
      [sku?.sku_image, sku?.main_gallery_images].forEach((images) => {
        (Array.isArray(images) ? images : []).forEach((url) => {
          const match = trim(url).match(/\/(\d+)\/images\//i);
          if (match?.[1]) append(match[1]);
        });
      });
    });
    return ids;
  }

  function validatePddCollectedPayload(payload) {
    const skus = Array.isArray(payload?.skus) ? payload.skus : [];
    const realSkus = skus.filter((sku) => {
      const sourceSkuId = trim(sku?.source_sku_id);
      return sourceSkuId && !/^simple_/i.test(sourceSkuId);
    });
    const missingFields = [];

    if (!trim(payload?.source_title) || isGenericPddTitle(payload?.source_title)) {
      missingFields.push('title');
    }
    if (collectImageUrls(payload).length === 0) {
      missingFields.push('images');
    }
    if (realSkus.length === 0) {
      missingFields.push('skus');
    }
    if (
      parsePositiveNumber(payload?.price_display) === null &&
      !realSkus.some((sku) => parsePositiveNumber(sku?.price_display) !== null)
    ) {
      missingFields.push('price');
    }

    if (missingFields.length > 0) {
      return {
        ok: false,
        code: 'pdd_incomplete_payload',
        message: '拼多多商品数据未加载完整，请刷新页面后重试',
        details: { missing_fields: missingFields },
      };
    }
    return { ok: true, code: null, message: null };
  }

  function isUsableWildberriesSku(sku) {
    if (!sku || !/^\d+(?:-\d+)?$/.test(trim(sku.source_sku_id))) return false;
    const declaredId = sku.variant_props?.['Артикул WB'];
    // source_sku_id may be a chrt_id (size), while Артикул WB identifies its product.
    const productId = declaredId == null ? trim(sku.source_sku_id).split('-')[0] : String(declaredId);
    if (!/^\d+$/.test(productId)) return false;
    if (sku.stock !== null && sku.stock !== undefined && sku.stock !== '') {
      const stock = Number(sku.stock);
      if (Number.isFinite(stock) && stock <= 0) return false;
    }
    if (sku.in_stock === false) return false;
    return collectImageUrls({ skus: [sku] }).some((value) => {
      try {
        const url = new URL(value);
        return url.protocol === 'https:' && /^basket-\d+\.(?:wbbasket\.ru|wbcontent\.net)$/.test(url.hostname)
          && url.pathname.match(/\/(\d+)\/images\//)?.[1] === productId;
      } catch (_) { return false; }
    });
  }

  function summarizeWildberriesCollection(payload) {
    const skus = (Array.isArray(payload?.skus) ? payload.skus : []).filter(isUsableWildberriesSku);
    const collected = collectWildberriesVariantProductIds(skus);
    const raw = payload?.raw_payload || {};
    const expected = Array.from(new Set((Array.isArray(raw.related_product_ids) ? raw.related_product_ids : [])
      .map(String).filter((id) => /^\d+$/.test(id))));
    const missing = expected.filter((id) => !collected.includes(id));
    const missingPrices = skus.filter((sku) => parsePositiveNumber(sku.price_display) === null).length;
    const truncated = Number(raw.related_product_count) > expected.length;
    const warning = missing.length || missingPrices || truncated;
    return {
      expected_product_ids: expected, collected_product_ids: collected, missing_product_ids: missing,
      missing_price_sku_count: missingPrices, truncated,
      message: warning ? `已采集 ${collected.length} 款，${missing.length} 款未获取${missingPrices ? '，部分价格待补' : ''}${truncated ? '，关联款超出本次采集上限' : ''}` : '',
    };
  }

  function validateWildberriesCollectedPayload(payload) {
    const missing = [];
    if (!trim(payload?.source_url) && !trim(payload?.source_visit_url)) missing.push('identity');
    if (isGenericWildberriesTitle(payload?.source_title)) missing.push('title');
    if (!(Array.isArray(payload?.skus) ? payload.skus : []).some(isUsableWildberriesSku)) missing.push('skus');
    return missing.length ? {
      ok: false, code: 'wildberries_incomplete_payload',
      message: missing.includes('skus') ? '未获取到可采集的 WB 款式，请确认商品可访问后重试' : '未获取到有效的 WB 商品信息，请确认商品页后重试',
      details: { missing_fields: missing },
    } : { ok: true, code: null, message: null };
  }

  function validateCollectedPayload(payload) {
    if (!payload || typeof payload !== 'object') {
      return { ok: false, code: 'empty_payload', message: '采集结果为空' };
    }
    if (!trim(payload.source_url) && !trim(payload.source_visit_url) && !trim(payload.source_product_id)) {
      return { ok: false, code: 'missing_product_identity', message: '未识别到商品ID或商品链接' };
    }
    const platform = trim(payload.source_platform).toLowerCase() || detectPlatformFromUrl(payload.source_url || payload.source_visit_url);
    if (platform === 'pdd') {
      return validatePddCollectedPayload(payload);
    }
    if (platform === 'wildberries') return validateWildberriesCollectedPayload(payload);
    if (!trim(payload.source_title)) {
      return { ok: false, code: 'missing_product_title', message: '未采集到商品标题' };
    }
    if (collectImageUrls(payload).length === 0) {
      return { ok: false, code: 'missing_product_images', message: '未采集到任何商品图片' };
    }
    const skus = Array.isArray(payload.skus) ? payload.skus : [];
    if (skus.length > 0 && !skus.some(hasUsableSku)) {
      return { ok: false, code: 'placeholder_skus_only', message: 'SKU 数据为空或仅包含占位记录' };
    }
    return { ok: true, code: null, message: null };
  }

  function validateMtopDetailResult(result) {
    const ret = Array.isArray(result?.ret) ? result.ret.map(trim).filter(Boolean) : [];
    if (ret.some((item) => /(?:^|::)FAIL|ILLEGAL_ACCESS|TOKEN|SESSION_EXPIRED/i.test(item))) {
      return { ok: false, reason: ret[0] || 'MTOP_FAIL' };
    }
    const item = result?.data?.item;
    const images = Array.isArray(item?.images) ? item.images.filter((value) => trim(value)) : [];
    if (!item || !trim(item.title) || images.length === 0) {
      return { ok: false, reason: ret[0] || 'MTOP_EMPTY_ITEM' };
    }
    return { ok: true, reason: ret[0] || 'SUCCESS' };
  }

  return {
    isUsableWildberriesSku,
    summarizeWildberriesCollection,
    validateWildberriesCollectedPayload,
    collectImageUrls,
    getPlatformDomainRules,
    detectPlatformFromUrl,
    resolveCollectionRouting,
    validateCollectedPayload,
    validatePddCollectedPayload,
    validateMtopDetailResult,
  };
});
