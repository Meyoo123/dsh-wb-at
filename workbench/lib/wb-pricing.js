'use strict';

/**
 * WB 跨境店定价与利润（复刻「李星.xlsx · 跨境店」与「CEL最新资费试算表 · WB报价表 / 头程运输方式及报价」）。
 * 金额单位一律为人民币，定价₽ = 定价 × 汇率。
 *
 *   佣金   = 定价 × 佣金率
 *   退货费 = 定价 × 退货率（3%）
 *   广告费 = 定价 × 广告率（8%）
 *   利润   = 定价 − 佣金 − 物流费 − 退货费 − 广告费 − 采购 − 头程 − 海外仓费
 *   毛利率 = 利润 / 定价；产出比 = 利润 / (采购 + 头程)
 *
 * 国内仓（CEL 直发）：头程按 WB 报价表，海外仓费与物流费为 0。
 * 海外仓：头程 = max(实重, 长×宽×高 / 体积系数) × 头程单价；海外仓费固定；物流费 = 基础 + (升 − 1) × 每升。
 */

const DEFAULT_PROCESS_PRICING = {
  rub_rate: 13,
  commission_percent: 20,
  return_percent: 3,
  ad_percent: 8,
  target_margin_percent: 18,
  overseas_fee: 6,
  volume_base: 6,
  volume_per_liter: 1.8,
  volume_divisor: 8000,
  cel: {
    economy_light: { per_kg: 58, per_ticket: 2 },
    economy: { per_kg: 43, per_ticket: 8 },
    express: { per_kg: 48, per_ticket: 9 },
    light_limit_kg: 0.3,
    max_kg: 20,
    max_sum_cm: 200,
    max_side_cm: 115,
    express_min_density: 70,
  },
  haul_tiers: ['低于 100kg/次', '低于 300kg/次', '低于 500kg/次', '低于 800kg/次', '低于 1000kg/次', '高于 1000kg/次'],
  haul_channels: [
    { id: 'land', label: '陆运普通', rates: [22, 21.5, 20, 19.5, 19, 18] },
    { id: 'land_fast', label: '陆运特快', rates: [28, 27.5, 27, 26.5, 26, 25] },
    { id: 'rail', label: '中白卡航', rates: [20, 19.5, 19, 18.5, 18, 17] },
    { id: 'special', label: '鞋类、箱包、3C电子', rates: [33, 32.5, 32, 32.5, 31, 30] },
  ],
};

const MODES = ['domestic', 'overseas'];
const CEL_CHANNELS = ['economy', 'express'];

function finite(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function nonNegative(value, fallback) {
  const number = finite(value, fallback);
  return number < 0 ? fallback : number;
}

function normalizeRate(raw, fallback) {
  const source = raw && typeof raw === 'object' ? raw : {};
  return { per_kg: nonNegative(source.per_kg, fallback.per_kg), per_ticket: nonNegative(source.per_ticket, fallback.per_ticket) };
}

function normalizeProcessPricing(input) {
  const base = DEFAULT_PROCESS_PRICING;
  const raw = input && typeof input === 'object' ? input : {};
  const cel = raw.cel && typeof raw.cel === 'object' ? raw.cel : {};
  const channels = Array.isArray(raw.haul_channels) && raw.haul_channels.length ? raw.haul_channels : base.haul_channels;
  const result = {
    rub_rate: nonNegative(raw.rub_rate, base.rub_rate) || base.rub_rate,
    commission_percent: Math.min(80, nonNegative(raw.commission_percent, base.commission_percent)),
    return_percent: Math.min(50, nonNegative(raw.return_percent, base.return_percent)),
    ad_percent: Math.min(50, nonNegative(raw.ad_percent, base.ad_percent)),
    target_margin_percent: Math.min(80, Math.max(-50, finite(raw.target_margin_percent, base.target_margin_percent))),
    overseas_fee: nonNegative(raw.overseas_fee, base.overseas_fee),
    volume_base: nonNegative(raw.volume_base, base.volume_base),
    volume_per_liter: nonNegative(raw.volume_per_liter, base.volume_per_liter),
    volume_divisor: nonNegative(raw.volume_divisor, base.volume_divisor) || base.volume_divisor,
    cel: {
      economy_light: normalizeRate(cel.economy_light, base.cel.economy_light),
      economy: normalizeRate(cel.economy, base.cel.economy),
      express: normalizeRate(cel.express, base.cel.express),
      light_limit_kg: nonNegative(cel.light_limit_kg, base.cel.light_limit_kg),
      max_kg: nonNegative(cel.max_kg, base.cel.max_kg) || base.cel.max_kg,
      max_sum_cm: nonNegative(cel.max_sum_cm, base.cel.max_sum_cm) || base.cel.max_sum_cm,
      max_side_cm: nonNegative(cel.max_side_cm, base.cel.max_side_cm) || base.cel.max_side_cm,
      express_min_density: nonNegative(cel.express_min_density, base.cel.express_min_density),
    },
    haul_tiers: base.haul_tiers.slice(),
    haul_channels: channels.slice(0, 12).map((channel, index) => {
      const fallback = base.haul_channels[index] || base.haul_channels[0];
      const rates = Array.isArray(channel && channel.rates) ? channel.rates : fallback.rates;
      return {
        id: String((channel && channel.id) || fallback.id).slice(0, 40),
        label: String((channel && channel.label) || fallback.label).slice(0, 40),
        rates: base.haul_tiers.map((_, tier) => nonNegative(rates[tier], fallback.rates[tier] ?? 0)),
      };
    }),
  };
  return result;
}

/** Excel 的 ROUNDUP(x, 1)：先抹掉浮点误差（2.1 × 10 = 21.000000000000004）再进位。 */
function roundUp1(value) {
  return Math.ceil(Math.round(value * 1e7) / 1e6) / 10;
}

function round2(value) {
  return value == null || !Number.isFinite(value) ? null : Math.round(value * 100) / 100;
}

/** 头程必须有重量和完整的长宽高；1688 常不写尺寸，缺了就不算，提醒先补齐。 */
function missingSpec(kg, dims) {
  const lacks = [];
  if (!(kg > 0)) lacks.push('重量');
  if (dims.some(value => !(value > 0))) lacks.push('长宽高');
  return lacks.length ? `缺${lacks.join('和')}，先补齐再算头程` : '';
}

/** CEL · WB 报价表：返回 { fee, note } 或 { fee: null, error }。 */
function celQuote(kg, dims, channel, settings) {
  const cel = settings.cel;
  const missing = missingSpec(kg, dims);
  if (missing) return { fee: null, error: missing };
  const sum = dims[0] + dims[1] + dims[2];
  const longest = Math.max(...dims);
  if (sum > cel.max_sum_cm || longest > cel.max_side_cm) {
    return { fee: null, error: `超过渠道限制：三边和 ≤ ${cel.max_sum_cm}cm，最长边 ≤ ${cel.max_side_cm}cm` };
  }
  if (kg > cel.max_kg) return { fee: null, error: `超过渠道限制：限重 ${cel.max_kg}kg` };
  const billed = roundUp1(kg);
  if (channel === 'express') {
    const volume = (dims[0] * dims[1] * dims[2]) / 1e6;
    const density = kg / volume;
    if (density < cel.express_min_density) {
      return { fee: null, error: `超过渠道限制：密度 ${Math.round(density)}kg/m³，陆空联运要求 ≥ ${cel.express_min_density}kg/m³` };
    }
    const rate = cel.express;
    return { fee: billed * rate.per_kg + rate.per_ticket, note: `陆空联运 ${billed}kg × ${rate.per_kg} + ${rate.per_ticket}` };
  }
  const rate = kg < cel.light_limit_kg ? cel.economy_light : cel.economy;
  return { fee: billed * rate.per_kg + rate.per_ticket, note: `经济线 ${billed}kg × ${rate.per_kg} + ${rate.per_ticket}` };
}

/**
 * @param {object} sku { cost, length_cm, width_cm, height_cm, weight_kg, commission_percent, price }
 * @param {object} options { mode, cel_channel, haul_channel, haul_tier, haul_override }
 */
function quoteSku(sku, options, settings) {
  const mode = MODES.includes(options.mode) ? options.mode : 'domestic';
  const price = nonNegative(sku.price, 0);
  const cost = nonNegative(sku.cost, 0);
  const kg = nonNegative(sku.weight_kg, 0);
  const dims = [nonNegative(sku.length_cm, 0), nonNegative(sku.width_cm, 0), nonNegative(sku.height_cm, 0)];
  const commissionRate = Math.min(80, nonNegative(sku.commission_percent, settings.commission_percent)) / 100;
  const cubic = dims[0] * dims[1] * dims[2];
  const liters = cubic / 1000;

  let head = null;
  let headNote = '';
  let headError = '';
  let overseas = 0;
  let logistics = 0;
  let chargeable = null;
  if (mode === 'domestic') {
    const channel = CEL_CHANNELS.includes(options.cel_channel) ? options.cel_channel : 'economy';
    const result = celQuote(kg, dims, channel, settings);
    head = result.fee;
    headNote = result.note || '';
    headError = result.error || '';
  } else {
    overseas = settings.overseas_fee;
    // 不足 1 升按 1 升算（WB 物流费首升起计）
    logistics = settings.volume_base + (Math.max(liters, 1) - 1) * settings.volume_per_liter;
    const override = options.haul_override;
    const missing = missingSpec(kg, dims);
    if (missing) {
      headError = missing;
    } else if (override !== null && override !== undefined && String(override).trim() !== '' && Number.isFinite(Number(override))) {
      head = Math.max(0, Number(override));
      headNote = '头程手填';
    } else {
      const channel = settings.haul_channels.find(item => item.id === options.haul_channel) || settings.haul_channels[0];
      const tier = Math.min(settings.haul_tiers.length - 1, Math.max(0, Math.trunc(finite(options.haul_tier, 0))));
      const unit = channel.rates[tier];
      chargeable = Math.max(kg, cubic / settings.volume_divisor);
      head = chargeable * unit;
      headNote = `${channel.label} 计费重 ${round2(chargeable)}kg × ${unit}`;
    }
  }

  const commission = price * commissionRate;
  const returns = price * (settings.return_percent / 100);
  const ad = price * (settings.ad_percent / 100);
  const ok = head !== null && price > 0;
  const profit = head === null ? null : price - commission - logistics - returns - ad - cost - head - overseas;
  const variableRate = commissionRate + (settings.return_percent + settings.ad_percent + settings.target_margin_percent) / 100;
  const suggested = head === null || variableRate >= 1 ? null : (cost + head + overseas + logistics) / (1 - variableRate);
  const invested = cost + (head || 0);

  return {
    ok,
    price: round2(price),
    price_rub: round2(price * settings.rub_rate),
    cost: round2(cost),
    head: round2(head),
    head_note: headNote,
    head_error: headError,
    chargeable_kg: round2(chargeable),
    liters: round2(liters),
    overseas_fee: round2(overseas),
    logistics: round2(logistics),
    commission: round2(commission),
    returns: round2(returns),
    ad: round2(ad),
    profit: round2(profit),
    margin: profit === null || price <= 0 ? null : Math.round((profit / price) * 10000) / 10000,
    roi: profit === null || invested <= 0 ? null : Math.round((profit / invested) * 10000) / 10000,
    suggested_price: suggested === null ? null : Math.ceil(suggested * 10) / 10,
    suggested_price_rub: suggested === null ? null : Math.ceil(suggested * settings.rub_rate),
  };
}

/** 货盘货号可能带店铺前缀（GM-商品号）。从整串到去掉前缀，逐段去对加工记录。 */
function lookupOnlineCost(costs, vendorCode) {
  const code = String(vendorCode || '').trim().toLowerCase();
  if (!code || !costs) return null;
  const pieces = code.split('-').filter(Boolean);
  const keys = [code];
  for (let start = 1; start < pieces.length; start += 1) keys.push(pieces.slice(start).join('-'));
  for (const key of keys) {
    if (costs.has(key)) return costs.get(key);
  }
  return null;
}

/** 在线商品的当前售价换成人民币后，用加工规格的采购价和头程估算毛利。没有采购价或算不出头程时返回 null。 */
function onlineSaleMargin(cost, finalPrice, currency, settings) {
  if (!cost || !(Number(cost.cost) > 0) || !(Number(finalPrice) > 0)) return null;
  const rate = Number(settings && settings.rub_rate) || 0;
  const yuan = currency === 'RUB' ? (rate > 0 ? Number(finalPrice) / rate : null) : Number(finalPrice);
  if (!(yuan > 0)) return null;
  const quote = quoteSku({
    cost: cost.cost,
    length_cm: cost.length_cm,
    width_cm: cost.width_cm,
    height_cm: cost.height_cm,
    weight_kg: cost.weight_kg,
    commission_percent: cost.commission_percent,
    price: yuan,
  }, cost, settings);
  if (quote.profit === null || quote.margin === null) return null;
  return {
    profit: quote.profit,
    margin: quote.margin,
    low: quote.margin < settings.target_margin_percent / 100,
  };
}

function quotePricing(pricing, settings) {
  const source = pricing && typeof pricing === 'object' ? pricing : {};
  const skus = Array.isArray(source.skus) ? source.skus : [];
  return skus.map(sku => quoteSku(sku || {}, source, settings));
}

module.exports = {
  DEFAULT_PROCESS_PRICING, MODES, CEL_CHANNELS, normalizeProcessPricing, quoteSku, quotePricing,
  lookupOnlineCost, onlineSaleMargin, celQuote, missingSpec, roundUp1,
};
