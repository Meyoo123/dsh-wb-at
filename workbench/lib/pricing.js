'use strict';

/**
 * 定价计算（M4 的雏形）。
 *
 * 模型：人民币成本 → 卢布售价。
 *   revenue_cny = price_rub × rub_to_cny_rate
 *   profit_cny  = revenue_cny × (1 − commission − acquiring − ads) − cost_cny
 *   margin      = profit_cny / revenue_cny
 * 反解：price_rub = cost_cny / (rub_to_cny_rate × (1 − fee_sum − margin))
 */

const DEFAULT_PRICING_SETTINGS = {
  rub_to_cny_rate: Number(process.env.RUB_CNY_RATE || 0.0882),
  commission_percent: 20,      // 平台佣金
  acquiring_percent: 1.5,      // 支付通道
  ads_percent: 5,              // 广告摊销
  logistics_cny: 12,           // 头程 + 尾程摊销（每件）
  packaging_cny: 1.5,          // 包材
  target_margin_percent: 25,   // 目标净利率
  tax_percent: 0,              // 预留
  rounding: 10,                // 售价取整到 10 卢布
};

function normalizePricingSettings(input = {}) {
  const merged = { ...DEFAULT_PRICING_SETTINGS, ...(input || {}) };
  const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  const result = {
    rub_to_cny_rate: num(merged.rub_to_cny_rate, DEFAULT_PRICING_SETTINGS.rub_to_cny_rate),
    commission_percent: num(merged.commission_percent, 20),
    acquiring_percent: num(merged.acquiring_percent, 1.5),
    ads_percent: num(merged.ads_percent, 5),
    logistics_cny: num(merged.logistics_cny, 12),
    packaging_cny: num(merged.packaging_cny, 1.5),
    target_margin_percent: num(merged.target_margin_percent, 25),
    tax_percent: num(merged.tax_percent, 0),
    rounding: num(merged.rounding, 10),
  };
  if (result.rub_to_cny_rate <= 0) result.rub_to_cny_rate = DEFAULT_PRICING_SETTINGS.rub_to_cny_rate;
  result.commission_percent = Math.min(80, Math.max(0, result.commission_percent));
  result.acquiring_percent = Math.min(20, Math.max(0, result.acquiring_percent));
  result.ads_percent = Math.min(50, Math.max(0, result.ads_percent));
  result.target_margin_percent = Math.min(80, Math.max(-50, result.target_margin_percent));
  result.rounding = result.rounding > 0 ? result.rounding : 1;
  return result;
}

function feeSum(settings) {
  return (settings.commission_percent + settings.acquiring_percent + settings.ads_percent + settings.tax_percent) / 100;
}

/**
 * @param {number} purchaseCny 采购价（人民币）
 * @param {object} overrides 覆盖项（logistics_cny 等）
 */
function suggestPrice(purchaseCny, overrides = {}) {
  const settings = normalizePricingSettings(overrides);
  const cost = Number(purchaseCny);
  if (!Number.isFinite(cost) || cost <= 0) {
    return { ok: false, reason: '缺少有效采购价', settings };
  }
  const totalCost = cost + settings.logistics_cny + settings.packaging_cny;
  const marginRate = settings.target_margin_percent / 100;
  const denom = settings.rub_to_cny_rate * (1 - feeSum(settings) - marginRate);
  if (denom <= 0) {
    return { ok: false, reason: '费率 + 目标利润率已超过 100%，无法定价', settings, total_cost_cny: totalCost };
  }
  const rawRub = totalCost / denom;
  const priceRub = Math.ceil(rawRub / settings.rounding) * settings.rounding;
  const revenueCny = priceRub * settings.rub_to_cny_rate;
  const profitCny = revenueCny * (1 - feeSum(settings)) - totalCost;
  return {
    ok: true,
    settings,
    purchase_cny: cost,
    total_cost_cny: Number(totalCost.toFixed(2)),
    price_rub: priceRub,
    revenue_cny: Number(revenueCny.toFixed(2)),
    profit_cny: Number(profitCny.toFixed(2)),
    profit_rate: Number(((profitCny / revenueCny) * 100).toFixed(1)),
  };
}

module.exports = { DEFAULT_PRICING_SETTINGS, normalizePricingSettings, suggestPrice, feeSum };
