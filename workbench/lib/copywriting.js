'use strict';

/**
 * 俄语文案生成（M2）。
 *
 * 输入：采集到的中文商品数据（标题 / 参数 / SKU 属性 / 价格）
 * 输出：可直接粘贴进 Wildberries / Ozon 后台的俄语结构化文案。
 */

const { chatJson } = require('./ai');

const PLATFORM_RULES = {
  wildberries: [
    '平台：Wildberries（俄罗斯）',
    '商品名称（наименование）不超过 60 个字符，把核心品类词放最前面，不要出现促销词、表情、全大写。',
    '描述（описание）400–1500 字符，分段，先讲用途与场景，再讲材质与尺寸，最后讲包装与保养；不要写价格、不要写联系方式、不要出现其他平台名称。',
    '搜索关键词给 12–18 个俄语词组，覆盖品类词、材质词、场景词、长尾词（买家实际搜索习惯，不要堆砌同义词）。',
  ],
  ozon: [
    '平台：Ozon（俄罗斯）',
    '标题（название）不超过 200 字符但建议 60–120，格式：品类 + 核心特征 + 适用场景，不要堆关键词。',
    '描述（аннотация）600–2000 字符，分段，讲清用途、材质、尺寸、包装、保养。',
    '搜索关键词给 12–18 个俄语词组。',
  ],
};

function compactParams(rawParams, limit = 40) {
  const entries = Object.entries(rawParams || {})
    .map(([key, value]) => [String(key).trim(), String(value == null ? '' : value).trim()])
    .filter(([key, value]) => key && value && value.length <= 200);
  return entries.slice(0, limit);
}

function buildProductBrief(product, platform) {
  const params = compactParams(product.raw_params);
  const skus = (product.skus || []).slice(0, 12).map(sku => ({
    props: Object.entries(sku.variant_props || {}).map(([key, value]) => `${key}:${value}`).join(' / '),
    price: sku.price_after_coupon || sku.price_display || null,
    stock: sku.stock ?? null,
  }));
  const skuProps = (product.sku_props || []).map(prop => ({
    label: prop.label,
    values: Array.isArray(prop.values) ? prop.values.slice(0, 20) : [],
  }));

  return {
    platform,
    source_platform: product.source_platform || null,
    source_title_zh: product.source_title || '',
    source_url: product.source_url || '',
    purchase_price_cny: product.price_after_coupon || product.price_display || null,
    params_zh: Object.fromEntries(params),
    sku_props: skuProps,
    skus,
    image_count: (product.main_images || []).length,
    existing_copywriting: product.workspace?.copywriting || null,
  };
}

function normalizeCopywriting(data, platform) {
  const text = value => (typeof value === 'string' ? value.trim() : '');
  const list = value => (Array.isArray(value) ? value.map(item => (typeof item === 'string' ? item.trim() : '')).filter(Boolean) : []);

  const bullets = list(data.bullets_ru || data.bullets || data.selling_points_ru).slice(0, 8);
  const keywords = list(data.keywords_ru || data.keywords || data.search_keywords).slice(0, 24);

  return {
    platform,
    title_ru: text(data.title_ru || data.title || data.name_ru),
    title_zh: text(data.title_zh || data.title_translation_zh),
    description_ru: text(data.description_ru || data.description),
    bullets_ru: bullets,
    keywords_ru: keywords,
    attributes_ru: Array.isArray(data.attributes_ru || data.attributes)
      ? (data.attributes_ru || data.attributes)
        .filter(item => item && (item.name_ru || item.name))
        .map(item => ({
          name_ru: text(item.name_ru || item.name),
          value_ru: text(item.value_ru || item.value),
        }))
        .slice(0, 20)
      : [],
    category_guess: data.category_guess || data.category || null,
    notes_zh: text(data.notes_zh || data.notes),
    generated_at: new Date().toISOString(),
    edited: false,
  };
}

async function generateCopywriting(product, options = {}) {
  const platform = product.marketplace_platform === 'ozon' ? 'ozon' : 'wildberries';
  const rules = PLATFORM_RULES[platform];
  const brief = buildProductBrief(product, platform);

  const system = [
    '你是俄罗斯电商平台的资深选品与本地化文案专家，服务对象是中国跨境卖家。',
    '你的任务：把中文货源信息改写成俄罗斯买家能看懂、愿意点击的俄语文案。',
    '硬性要求：',
    '1. 俄语必须地道、符合当地电商习惯，不要直译腔，不要中式表达。',
    '2. 不要编造不存在的认证、品牌、产地、保修承诺；拿不准的规格就不写。',
    '3. 只输出一个 JSON 对象，不要输出 markdown、解释或多余文字。',
    ...rules,
    'JSON 字段：title_ru、title_zh(标题的中文回译，便于卖家核对)、description_ru、bullets_ru(3–6 条俄语卖点短句)、keywords_ru(12–18 个俄语词组)、attributes_ru(数组，元素 {name_ru, value_ru}，只给能从资料里确认的属性)、category_guess({platform_path_ru, confidence(0-1)})、notes_zh(用中文说明你做了哪些取舍或哪些信息缺失)。',
  ].join('\n');

  const user = [
    '请根据下面的采集资料生成俄语商品文案。',
    '```json',
    JSON.stringify(brief, null, 2),
    '```',
    options.hint ? `卖家额外要求：${options.hint}` : '',
  ].filter(Boolean).join('\n');

  const { data, usage, model } = await chatJson(
    [{ role: 'system', content: system }, { role: 'user', content: user }],
    { settings: options.settings, temperature: options.temperature ?? 0.6, maxTokens: 2600 },
  );

  const copywriting = normalizeCopywriting(data, platform);
  if (!copywriting.title_ru) {
    throw Object.assign(new Error('模型未返回商品标题，请重试'), { code: 'ai_empty_title', status: 502 });
  }
  return { copywriting, usage, model };
}

module.exports = { generateCopywriting, buildProductBrief, PLATFORM_RULES };
