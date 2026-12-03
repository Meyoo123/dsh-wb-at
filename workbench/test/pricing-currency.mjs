/**
 * 单元测试：跨境 CNY 店价格提交应使用人民币，不做汇率转换。
 * 用法：node test/pricing-currency.mjs
 *
 * 验证 server.js 中三个纯函数的逻辑（此处复制，保持和 server.js 一致）：
 *   - wbListingCurrency：CNY 跨境店返回 'CNY'
 *   - listingVariantPrice：旧卢布数据能回退到人民币
 *   - planPrice + ceilClean：人民币金额走 planPrice 后原价在合理范围
 */

let failures = 0;

function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  ✓ ${name}`);
  } else {
    failures += 1;
    console.log(`  ✗ ${name} ${detail}`);
  }
}

// ── 从 server.js 复制的纯函数 ──

function ceilClean(value) {
  return Math.ceil(Math.round(value * 1e6) / 1e6);
}

const PRICE_DISCOUNT_SLACK = 10;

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

function wbListingCurrency(shop) {
  if (!shop) return 'CNY';
  if (shop.platform !== 'wb') return shop.currency || 'CNY';
  return shop.currency === 'CNY' ? 'CNY' : 'RUB';
}

function listingVariantPrice(record, yuanPrice, defaultPrice, shop, rate, isCny) {
  if (record.price == null || record.price === '') return defaultPrice;
  const raw = Number(record.price);
  if (!(raw > 0)) return defaultPrice;
  if (!(yuanPrice > 0)) return raw;
  if (isCny) {
    if (raw > yuanPrice * 3) return defaultPrice;
    return raw;
  }
  if (shop?.currency !== 'CNY' || !(yuanPrice > 0)) return raw;
  if (Math.abs(raw - yuanPrice) <= Math.max(0.05, yuanPrice * 0.01)) return defaultPrice;
  return raw;
}

// ── 测试 ──

console.log('\n跨境 CNY 店价格单元测试\n');

console.log('[1] wbListingCurrency');
{
  const cnyShop = { platform: 'wb', currency: 'CNY' };
  const rubShop = { platform: 'wb', currency: 'RUB' };
  const ozonShop = { platform: 'ozon', currency: 'RUB' };

  check('CNY 跨境店 → CNY', wbListingCurrency(cnyShop) === 'CNY');
  check('RUB 本土店 → RUB', wbListingCurrency(rubShop) === 'RUB');
  check('非 WB 平台用店铺货币', wbListingCurrency(ozonShop) === 'RUB');
  check('shop=null → CNY', wbListingCurrency(null) === 'CNY');
}

console.log('\n[2] CNY 店的 defaultPrice 应为人民币');
{
  const yuanPrice = 104.9;
  const rate = 13;
  const isCny = true;
  const defaultPrice = isCny ? ceilClean(yuanPrice) : ceilClean(yuanPrice * rate);

  check('defaultPrice = ceil(104.9) = 105', defaultPrice === 105, `got ${defaultPrice}`);
  check('RUB 店 defaultPrice = ceil(104.9*13) = 1364', ceilClean(yuanPrice * rate) === 1364, `got ${ceilClean(yuanPrice * rate)}`);
}

console.log('\n[3] planPrice 对人民币金额');
{
  const plan = planPrice(105, 50);
  check('planPrice(105, 50) 有效', plan !== null);
  check('原价是整数', Number.isInteger(plan.price), `got ${plan.price}`);
  check('原价 < 500（人民币合理范围）', plan.price < 500, `got ${plan.price}`);
  check('折后价 ≈ 105', Math.abs(plan.final_price - 105) <= 1, `got ${plan.final_price}`);

  const plan2 = planPrice(104.9, 50);
  check('planPrice(104.9, 50) 有效', plan2 !== null);
  check('原价 < 500', plan2.price < 500, `got ${plan2.price}`);
}

console.log('\n[4] planPrice 对旧卢布金额（bug 场景复现）');
{
  const bugPlan = planPrice(1259, 50);
  check('旧 bug：planPrice(1259 卢布, 50) 原价 > 2000', bugPlan.price > 2000, `got ${bugPlan.price}`);

  const fixPlan = planPrice(105, 50);
  check('修复后：planPrice(105 人民币, 50) 原价 = 210', fixPlan.price === 210, `got ${fixPlan.price}`);
  check('修复后：折后价 = 105', fixPlan.final_price === 105, `got ${fixPlan.final_price}`);
}

console.log('\n[5] listingVariantPrice 旧数据兼容');
{
  const cnyShop = { platform: 'wb', currency: 'CNY' };
  const rate = 13;

  // 旧数据存了卢布值（104.9 × 13 ≈ 1364）→ 应回退到 defaultPrice（人民币 105）
  const oldRubRecord = { price: 1364 };
  const result1 = listingVariantPrice(oldRubRecord, 104.9, 105, cnyShop, rate, true);
  check('旧卢布数据 1364 → 回退到默认 105', result1 === 105, `got ${result1}`);

  // 用户手动改成了 120 ¥ → 应保留
  const manualRecord = { price: 120 };
  const result2 = listingVariantPrice(manualRecord, 104.9, 105, cnyShop, rate, true);
  check('手动改价 120 保留', result2 === 120, `got ${result2}`);

  // 空记录 → 返回默认
  const emptyRecord = {};
  const result3 = listingVariantPrice(emptyRecord, 104.9, 105, cnyShop, rate, true);
  check('空记录返回默认 105', result3 === 105, `got ${result3}`);

  // 旧卢布值 1259（104.9 × 12）也应被识别为旧数据
  const oldRubRecord2 = { price: 1259 };
  const result4 = listingVariantPrice(oldRubRecord2, 104.9, 105, cnyShop, rate, true);
  check('旧卢布 1259（≈104.9×12）→ 回退到默认', result4 === 105, `got ${result4}`);
}

console.log('\n[6] 端到端：CNY 店完整定价链');
{
  const yuanPrice = 104.9;
  const rate = 13;
  const isCny = true;
  const discount = 50;

  const defaultPrice = isCny ? ceilClean(yuanPrice) : ceilClean(yuanPrice * rate);
  const record = {};
  const price = listingVariantPrice(record, yuanPrice, defaultPrice, { platform: 'wb', currency: 'CNY' }, rate, isCny);
  const plan = planPrice(price, discount);

  check('提交用的 price 在人民币范围', price < 200, `got ${price}`);
  check('list_price (原价) 在人民币范围', plan.price < 500, `got ${plan.price}`);
  check('final_price (折后) 在人民币范围', plan.final_price < 200, `got ${plan.final_price}`);

  // 对比旧 bug：如果错误地用卢布
  const bugDefault = ceilClean(yuanPrice * rate);
  const bugPlan = planPrice(bugDefault, discount);
  check('旧 bug 的 list_price > 2000（卢布级别）', bugPlan.price > 2000, `got ${bugPlan.price}`);
  check('修复后的 list_price < 500（人民币级别）', plan.price < 500, `got ${plan.price}`);
}

console.log(`\n结果：${failures === 0 ? '全部通过 ✅' : `${failures} 项失败 ❌`}\n`);
process.exit(failures === 0 ? 0 : 1);
