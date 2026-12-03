/**
 * 单元测试：persistDb 脏标记合并 — 多次调用只产生一次写盘。
 * 用法：node test/persist-merge.mjs
 *
 * 原理：直接 require server.js 太重，所以我们提取 flushDb 核心逻辑做白盒测试。
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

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
  console.log('\npersistDb 脏标记合并测试\n');

  /* 模拟 persistDb + flushDb 核心逻辑 */
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-persist-'));
  const dbFile = path.join(tmpDir, 'db.json');
  let writeCount = 0;
  let db = { counter: 0 };
  let dbDirty = false;
  let dbFlushTimer = null;
  let writeChain = Promise.resolve();

  function flushDb() {
    dbFlushTimer = null;
    if (!dbDirty) return writeChain;
    dbDirty = false;
    const snapshot = JSON.stringify(db);
    writeCount++;
    writeChain = writeChain.then(async () => {
      const tmp = `${dbFile}.tmp`;
      await fsp.writeFile(tmp, snapshot, 'utf8');
      await fsp.rename(tmp, dbFile);
    });
    return writeChain;
  }

  function persistDb() {
    dbDirty = true;
    if (!dbFlushTimer) {
      dbFlushTimer = setTimeout(flushDb, 50);
    }
    return writeChain;
  }

  console.log('[1] 多次 persistDb 只合并一次序列化');
  for (let i = 0; i < 20; i++) {
    db.counter = i + 1;
    persistDb();
  }
  // 等合并执行
  await new Promise(r => setTimeout(r, 200));
  await writeChain;
  check('写盘仅 1 次', writeCount === 1, `writeCount=${writeCount}`);
  const saved = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  check('保存最终值 counter=20', saved.counter === 20, `counter=${saved.counter}`);

  console.log('\n[2] 紧凑 JSON（无缩进）');
  const raw = fs.readFileSync(dbFile, 'utf8');
  check('不含换行', !raw.includes('\n'), `length=${raw.length}`);

  console.log('\n[3] flushDbSync 同步刷盘');
  writeCount = 0;
  db.counter = 999;
  dbDirty = true;
  if (dbFlushTimer) { clearTimeout(dbFlushTimer); dbFlushTimer = null; }
  // 模拟 flushDbSync
  if (dbDirty) {
    dbDirty = false;
    fs.writeFileSync(dbFile, JSON.stringify(db), 'utf8');
    writeCount++;
  }
  const syncSaved = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  check('同步写入成功', syncSaved.counter === 999);

  /* 清理 */
  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log(`\n结果：${failures === 0 ? '全部通过 ✅' : `${failures} 项失败 ❌`}\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(error => {
  console.error('\n测试异常：', error);
  process.exit(1);
});
