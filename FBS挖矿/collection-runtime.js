// 任务执行与批次记录均属于当前插件后台；后台重启后不自动重放采集请求。
(function (root) {
  /** 创建一次执行的独立截止时间；终态只结算一次，资源清理不占用队列名额。 */
  function createExecution({ timeoutMs, isCurrent, onResult, closeTab, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
    const controller = new AbortController();
    const deadline = now() + timeoutMs;
    const tabs = new Set();
    const results = {};
    const submitted = new Set();
    let ended = false;
    let resolveDone;
    const done = new Promise(resolve => { resolveDone = resolve; });
    const cleanup = id => { Promise.resolve().then(() => closeTab(id)).catch(() => {}); };
    const finish = response => {
      if (ended) return;
      ended = true;
      clearTimer(timer);
      controller.abort();
      try { onResult(response); } catch (_) { /* 页面离开时仍须释放执行名额。 */ }
      resolveDone();
      tabs.forEach(cleanup);
      tabs.clear();
    };
    const fail = (code, message) => {
      const targets = { ...results };
      submitted.forEach(target => {
        if (!targets[target]) targets[target] = { status: 'error', code: 'save_result_unknown', message: '保存结果待核对，请先检查采集箱' };
      });
      finish({ status: 'error', code, message, details: { results: targets } });
    };
    const timer = setTimer(() => fail('collection_timeout', '采集任务超时，已继续后续任务'), timeoutMs);
    return {
      done, deadline, signal: controller.signal, results, submitted,
      get ended() { return ended; },
      assertActive() {
        if (!ended && !isCurrent()) fail('runtime_environment_changed', '账号或运行环境已变化，请重新采集');
        if (!ended && now() >= deadline) fail('collection_timeout', '采集任务超时，已继续后续任务');
        if (ended) throw Object.assign(new Error('采集执行已结束'), { code: 'collection_execution_ended' });
      },
      ownTab(id) { if (ended) cleanup(id); else tabs.add(id); },
      finish, fail,
    };
  }

  /** 保存当前标签页账号环境的任务与未读状态，目标平台不参与归属判断。
   * 规则：新批次替换旧详情；重试仅派发选中行中已明确失败的平台。
   * @param options 入队方法、时钟及批次/行标识生成器
   * @returns 仅保存在插件后台内存中的批次操作方法
   */
  function createBatchStore({ enqueue, now = Date.now, makeId = () => crypto.randomUUID() }) {
    const batches = new Map();
    const snapshot = batch => JSON.parse(JSON.stringify(batch));
    const matches = (batch, scope) => batch && batch.tabId === scope.tabId && batch.userId === scope.userId && batch.baseUrl === scope.baseUrl && batch.generation === scope.generation;
    const terminal = row => !['queued', 'running'].includes(row.status);
    const prune = () => {
      for (const [id, batch] of batches) {
        if (batch.superseded && now() - batch.updatedAt > 30 * 60 * 1000) batches.delete(id);
      }
      const completed = [...batches.values()].filter(b => b.superseded).sort((a, b) => b.updatedAt - a.updatedAt);
      completed.slice(500).forEach(b => batches.delete(b.batchId));
    };
    const dispatch = (batch, row, targets) => {
      row.status = 'queued';
      row.attempt += 1;
      const attempt = row.attempt;
      const revision = batch.revision;
      const previousResults = row.results;
      row.results = Object.fromEntries(Object.entries(previousResults).filter(([target]) => !targets.includes(target)));
      enqueue({
        url: row.url, marketplacePlatforms: targets, expectedUserId: batch.userId, expectedBaseUrl: batch.baseUrl,
        onStart() { if (!batch.superseded && batch.revision === revision && row.attempt === attempt && !terminal(row)) row.status = 'running'; },
      }, response => {
        if (batch.superseded || batch.revision !== revision || row.attempt !== attempt || terminal(row)) return;
        const incoming = response?.results || response?.details?.results || {};
        targets.forEach(target => {
          row.results[target] = incoming[target] || {
            status: response?.status === 'success' ? 'success' : 'error',
            code: response?.code || 'runtime_error', message: response?.message || '采集失败',
          };
        });
        row.title = response?.data?.source_title || row.title;
        row.status = Object.values(row.results).every(result => result.status === 'success') ? 'success' : 'error';
        batch.updatedAt = now();
        batch.status = batch.rows.every(terminal) ? 'completed' : 'running';
        // 提交时已提示用户可查看任务；完成进度时不重复生成红点。
      });
    };
    return {
      create(scope, clientBatchId, urls, targets) {
        prune();
        const existing = [...batches.values()].find(b => matches(b, scope) && b.clientBatchId === clientBatchId);
        if (existing?.superseded) throw new Error('该批次已被新采集替换，请查看当前采集任务');
        if (existing) return snapshot(existing);
        if ([...batches.values()].some(b => matches(b, scope) && b.status === 'running')) throw new Error('当前批次尚未结束，请等待完成');
        // 新批次受理后只保留旧批次的短期防重回执，旧任务详情不再开放查询或重试。
        for (const previous of batches.values()) {
          if (matches(previous, scope) && !previous.superseded) {
            previous.superseded = true; previous.rows = []; previous.unread = false; previous.updatedAt = now();
          }
        }
        const batch = { ...scope, marketplacePlatforms: [...targets], batchId: makeId(), clientBatchId, status: 'running', unread: true, revision: 0, updatedAt: now(), rows: urls.map((url, index) => ({
          id: makeId(), index: index + 1, url, title: '', status: 'queued', attempt: 0, results: {},
        })) };
        batches.set(batch.batchId, batch);
        batch.rows.forEach(row => dispatch(batch, row, targets));
        return snapshot(batch);
      },
      get(scope, id) {
        prune();
        const batch = id ? batches.get(id) : [...batches.values()].reverse().find(b => !b.superseded && matches(b, scope));
        return matches(batch, scope) && !batch.superseded ? snapshot(batch) : null;
      },
      acknowledge(scope, id, revision) {
        const batch = batches.get(id);
        if (!matches(batch, scope) || batch.superseded) throw new Error('该批次已失效，请查看当前采集任务');
        // 打开任务弹窗即视为已查看；轮次校验避免迟到回执清除新一轮的红点。
        if (batch.revision === revision) batch.unread = false;
        return snapshot(batch);
      },
      retry(scope, id, rowIds, retryId) {
        const batch = batches.get(id);
        if (!matches(batch, scope) || batch.superseded) throw new Error('未找到当前账号的采集批次，插件可能已重启');
        if (batch.retryIds?.includes(retryId)) return snapshot(batch);
        if (batch.status !== 'completed') throw new Error('当前批次尚未结束');
        const selected = batch.rows.filter(row => row.status === 'error' && rowIds.includes(row.id));
        const retries = selected.map(row => [row, Object.keys(row.results).filter(target =>
          row.results[target].status === 'error' && row.results[target].code !== 'save_result_unknown')])
          .filter(([, targets]) => targets.length);
        if (!retries.length) throw new Error(selected.length ? '保存结果待核对，请先检查采集箱' : '请选择需要重试的失败项');
        batch.retryIds = [...(batch.retryIds || []), retryId];
        batch.revision += 1;
        batch.status = 'running';
        // 重试已受理后再次提示用户查看新一轮任务。
        batch.unread = true;
        batch.rows = selected;
        selected.forEach((row, index) => { row.index = index + 1; });
        batch.updatedAt = now();
        // 先整体回到排队态，避免同步失败回调把尚未派发的重试行误判为已结束。
        retries.forEach(([row]) => { row.status = 'queued'; });
        retries.forEach(([row, targets]) => dispatch(batch, row, targets));
        return snapshot(batch);
      },
    };
  }
  root.GoldMinerCollectionRuntime = { createExecution, createBatchStore };
})(globalThis);
