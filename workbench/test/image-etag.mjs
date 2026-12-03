/**
 * 单元测试：图片接口 ETag 缓存 + 流式输出。
 * 用法：node test/image-etag.mjs
 *
 * 需要本地服务 (127.0.0.1:3000) 已启动且有至少一条带图采集记录。
 * 若服务未运行则跳过。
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

async function main() {
  console.log(`\n图片 ETag 缓存测试 → ${BASE}\n`);

  /* 先检测服务是否可达 */
  let alive = false;
  try {
    const r = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(2000) });
    alive = r.ok;
  } catch (_) {}
  if (!alive) {
    console.log('  ⚠ 服务未运行，跳过图片 ETag 测试\n');
    process.exit(0);
  }

  /* 找一条带图片的采集记录 */
  const list = await fetch(`${BASE}/api/products?limit=10`).then(r => r.json());
  const items = list?.data?.items || [];
  const withCover = items.find(i => i.cover);
  if (!withCover) {
    console.log('  ⚠ 未找到带封面图的采集记录，跳过\n');
    process.exit(0);
  }

  const imgUrl = withCover.cover;
  console.log(`[1] 首次请求图片 ${imgUrl}`);
  const r1 = await fetch(`${BASE}${imgUrl}`);
  check('返回 200', r1.status === 200);
  check('Content-Type 为图片', (r1.headers.get('content-type') || '').startsWith('image/'));
  const etag = r1.headers.get('etag');
  check('包含 ETag 头', typeof etag === 'string' && etag.length > 2, `etag=${etag}`);
  const contentLen = r1.headers.get('content-length');
  check('包含 Content-Length', Number(contentLen) > 0, `length=${contentLen}`);
  await r1.arrayBuffer(); // 消费 body

  console.log('\n[2] 带 If-None-Match 重放');
  const r2 = await fetch(`${BASE}${imgUrl}`, {
    headers: { 'If-None-Match': etag },
  });
  check('返回 304', r2.status === 304, `status=${r2.status}`);
  const body304 = await r2.text();
  check('304 body 为空', body304.length === 0);

  console.log('\n[3] 错误 ETag 应返回 200');
  const r3 = await fetch(`${BASE}${imgUrl}`, {
    headers: { 'If-None-Match': '"bad-etag"' },
  });
  check('返回 200', r3.status === 200, `status=${r3.status}`);
  await r3.arrayBuffer();

  console.log(`\n结果：${failures === 0 ? '全部通过 ✅' : `${failures} 项失败 ❌`}\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(error => {
  console.error('\n测试异常：', error);
  process.exit(1);
});
