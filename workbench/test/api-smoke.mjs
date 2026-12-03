/**
 * 本地工作台接口冒烟测试：不依赖浏览器，直接按插件协议打本地服务。
 * 用法：node test/api-smoke.mjs
 */

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

let failures = 0;

function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  ✓ ${name}`);
  } else {
    failures += 1;
    console.log(`  ✗ ${name} ${detail}`);
  }
}

async function json(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, options);
  const payload = await response.json().catch(() => null);
  return { status: response.status, payload, headers: response.headers };
}

function pluginHeaders(token) {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
    'X-Plugin-Version': '2.65',
    'X-Plugin-Distribution': 'cn',
    'X-GoldMiner-Deployment': 'cn-dev',
    'X-GoldMiner-Developer-ID': 'ykw',
  };
}

function samplePayload(sourceUrl) {
  return {
    source_url: sourceUrl,
    source_visit_url: sourceUrl,
    source_platform: '1688',
    source_title: '测试商品 · 便携收纳袋（本地冒烟）',
    main_images: [
      'https://cbu01.alicdn.com/img/ibank/test-1.jpg',
      'https://cbu01.alicdn.com/img/ibank/test-2.jpg',
    ],
    description_images: ['https://cbu01.alicdn.com/img/ibank/detail-1.jpg'],
    videos: [],
    raw_params: { 材质: '牛津布' },
    sku_props: [{ name: '颜色', values: ['黑色', '灰色'] }],
    skus: [
      {
        source_sku_id: 'sku-black',
        prop_path: '黑色',
        variant_props: { 颜色: '黑色' },
        price_display: '¥12.80',
        price_after_coupon: '¥11.50',
        stock: 320,
        in_stock: true,
        sku_image: ['https://cbu01.alicdn.com/img/ibank/sku-black.jpg'],
        main_gallery_images: [],
      },
      {
        source_sku_id: 'sku-gray',
        prop_path: '灰色',
        variant_props: { 颜色: '灰色' },
        price_display: '¥12.80',
        price_after_coupon: '¥11.50',
        stock: 0,
        in_stock: false,
        sku_image: [],
        main_gallery_images: [],
      },
    ],
    sku_price_collection_method: 'rpa_human_v9.3',
    collect_debug: ['smoke-test'],
    raw_payload: { platform: '1688', collection_method: 'smoke' },
    runtime_metadata: { plugin_version: '2.65' },
    price_display: '¥11.50',
    price_after_coupon: '¥11.50',
    source_sku_id: 'sku-black',
    marketplace_platform: 'ozon',
  };
}

async function main() {
  console.log(`\n接口冒烟测试 → ${BASE}\n`);

  console.log('[1] 健康检查');
  const health = await json('/api/health');
  check('GET /api/health 返回 success', health.payload?.success === true, JSON.stringify(health.payload));

  console.log('\n[2] 登录凭证签发（/plugin-auth 页面调用）');
  const bootstrap = await json('/api/auth/plugin-bootstrap', { method: 'POST' });
  const data = bootstrap.payload?.data || {};
  check('POST /api/auth/plugin-bootstrap 成功', bootstrap.payload?.success === true, JSON.stringify(bootstrap.payload));
  check('accessToken 带 gmpa_ 前缀', String(data.token || '').startsWith('gmpa_'));
  check('accessToken 为三段 JWT', String(data.token || '').slice(5).split('.').length === 3);
  check('refreshToken 存在', typeof data.refreshToken === 'string' && data.refreshToken.length > 10);
  check('user 带 platformMemberships', Boolean(data.user?.platformMemberships?.ozon));
  let token = data.token;

  console.log('\n[3] 令牌解析（插件会读 exp/sub）');
  const jwtPayload = JSON.parse(Buffer.from(String(token).slice(5).split('.')[1], 'base64url').toString('utf8'));
  check('JWT 含 sub', Boolean(jwtPayload.sub), JSON.stringify(jwtPayload));
  check('JWT 含 exp', Number.isFinite(jwtPayload.exp), JSON.stringify(jwtPayload));
  check('JWT 剩余有效期 > 60s', jwtPayload.exp * 1000 - Date.now() > 60_000);

  console.log('\n[4] 令牌刷新（POST /api/auth/plugin-session）');
  const refresh = await json('/api/auth/plugin-session', {
    method: 'POST',
    headers: pluginHeaders(''),
    body: JSON.stringify({
      refreshToken: data.refreshToken,
      extensionId: 'smoke-extension',
      pluginVersion: '2.65',
      pluginDistribution: 'cn',
    }),
  });
  check('刷新成功', refresh.payload?.success === true, JSON.stringify(refresh.payload));
  check('返回新 accessToken', String(refresh.payload?.data?.accessToken || '').startsWith('gmpa_'));
  check('返回新 refreshToken', Boolean(refresh.payload?.data?.refreshToken));
  check('返回 serverNowMs（插件用它校准时钟）', Number.isFinite(refresh.payload?.serverNowMs));
  token = refresh.payload?.data?.accessToken || token;
  const nextRefresh = refresh.payload?.data?.refreshToken || data.refreshToken;

  console.log('\n[5] 旧刷新令牌轮换校验');
  const refreshAgain = await json('/api/auth/plugin-session', {
    method: 'POST',
    headers: pluginHeaders(''),
    body: JSON.stringify({ refreshToken: nextRefresh, extensionId: 'smoke-extension', pluginVersion: '2.65' }),
  });
  check('轮换后的刷新令牌可用', refreshAgain.payload?.success === true, JSON.stringify(refreshAgain.payload));

  console.log('\n[6] 无令牌写入商品应被拒绝');
  const unauth = await json('/api/products', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(samplePayload('https://detail.1688.com/offer/000.html')),
  });
  check('401 + AUTH_EXPIRED', unauth.status === 401 && unauth.payload?.code === 'AUTH_EXPIRED', JSON.stringify(unauth.payload));

  console.log('\n[7] 采集结果落库（POST /api/products）');
  const create = await json('/api/products', {
    method: 'POST',
    headers: pluginHeaders(token),
    body: JSON.stringify(samplePayload('https://detail.1688.com/offer/123456789.html?spm=a1')),
  });
  check('落库成功', create.payload?.success === true, JSON.stringify(create.payload));
  const productId = create.payload?.data?.id;
  check('返回 data.id', typeof productId === 'string' && productId.length === 36);
  check('返回 data.sku_records', Array.isArray(create.payload?.data?.sku_records) && create.payload.data.sku_records.length === 2);
  check('sku_records 带 source_sku_id', create.payload?.data?.sku_records?.[0]?.source_sku_id === 'sku-black');

  console.log('\n[8] 重复采集应幂等（同链接同目标平台复用同一条）');
  const duplicate = await json('/api/products', {
    method: 'POST',
    headers: pluginHeaders(token),
    body: JSON.stringify(samplePayload('https://detail.1688.com/offer/123456789.html?spm=a1&trackId=zzz')),
  });
  check('返回同一 id', duplicate.payload?.data?.id === productId, `${duplicate.payload?.data?.id} vs ${productId}`);
  check('SKU 记录 id 保持稳定', duplicate.payload?.data?.sku_records?.[0]?.id === create.payload?.data?.sku_records?.[0]?.id);

  console.log('\n[9] 采集箱列表（GET /api/products）');
  const list = await json('/api/products?limit=10');
  check('列表返回成功', list.payload?.success === true);
  check('包含刚写入的商品', (list.payload?.data?.items || []).some(item => item.id === productId));
  const summary = (list.payload?.data?.items || []).find(item => item.id === productId) || {};
  check('列表返回主图与 SKU 数', Boolean(summary.main_image) && summary.sku_count === 2, JSON.stringify(summary));
  check('列表返回统计', typeof list.payload?.data?.stats?.total === 'number');

  console.log('\n[10] 商品详情（GET /api/products/:id）');
  const detail = await json(`/api/products/${productId}`);
  check('详情返回完整 payload', detail.payload?.success === true && Boolean(detail.payload?.data?.payload));
  check('详情保留 skus', (detail.payload?.data?.skus || []).length === 2);

  console.log('\n[11] 采集状态查询（content.js 列表页徽标用）');
  const statusRes = await json('/api/products/collection-status', {
    method: 'POST',
    headers: pluginHeaders(token),
    body: JSON.stringify({
      source_platform: '1688',
      source_url: 'https://detail.1688.com/offer/123456789.html',
      marketplace_platforms: ['ozon', 'wildberries'],
    }),
  });
  check('返回 statuses', statusRes.payload?.success === true && Boolean(statusRes.payload?.data?.statuses));
  check('ozon 已采集', statusRes.payload?.data?.statuses?.ozon?.collected === true, JSON.stringify(statusRes.payload?.data?.statuses));
  check('wildberries 未采集', statusRes.payload?.data?.statuses?.wildberries?.collected === false);
  check('access 字段为 allowed', statusRes.payload?.data?.statuses?.ozon?.access === 'allowed');

  console.log('\n[12] 汇率上下文（Ozon 采集依赖 rubToCnyRate）');
  const pricing = await json('/api/tools/pricing-context', { headers: pluginHeaders(token) });
  check('返回 rub_to_cny_rate', Number(pricing.payload?.data?.rub_to_cny_rate) > 0, JSON.stringify(pricing.payload));

  console.log('\n[13] 刷新令牌吊销');
  const revoke = await json('/api/auth/plugin-session/revoke', {
    method: 'POST',
    headers: pluginHeaders(''),
    body: JSON.stringify({ refreshToken: nextRefresh }),
  });
  check('吊销接口返回成功', revoke.payload?.success === true);
  const afterRevoke = await json('/api/auth/plugin-session', {
    method: 'POST',
    headers: pluginHeaders(''),
    body: JSON.stringify({ refreshToken: nextRefresh }),
  });
  check('吊销后刷新失败', afterRevoke.status === 401 && afterRevoke.payload?.code === 'AUTH_EXPIRED', JSON.stringify(afterRevoke.payload));

  console.log('\n[14] 页面可达性');
  for (const page of ['/dashboard', '/plugin-auth', '/styles.css', '/dashboard.js']) {
    const response = await fetch(`${BASE}${page}`);
    check(`${page} → ${response.status}`, response.status === 200);
  }

  console.log(`\n结果：${failures === 0 ? '全部通过 ✅' : `${failures} 项失败 ❌`}\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(error => {
  console.error('\n测试异常：', error);
  process.exit(1);
});
