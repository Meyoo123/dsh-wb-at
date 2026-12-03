// 页面主世界适配器：WB 凭据和下载令牌仅保留在当前闭包。
(() => {
  if (window.__goldminerWbHotQueries) return; // Older adapters require one page reload.
  const originalFetch = window.fetch.bind(window);
  const api = 'https://seller-content.wildberries.cn/ns/analytics-api/content-analytics/api/v1';
  const tokenEndpoint = 'https://seller-content.wildberries.cn/ns/suppliers-auth-tokens/suppliers-portal-core/api/v1/tokensjrpc';
  const controllers = new Set();
  const reports = new Map();
  let headers = null;
  let fileBytes = null;
  let releaseTimer = null;
  let sessionRevision = 0;
  const failure = (code, message, stage, status = 0, retryable = false, retryAfterMs = 0) =>
    Object.assign(new Error(message), { code, stage, status, retryable, retryAfterMs });
  const httpError = (response, stage) => {
    const status = response.status;
    const raw = response.headers.get('retry-after');
    const delay = raw ? (/^\d+$/.test(raw) ? Number(raw) * 1000 : Math.max(0, Date.parse(raw) - Date.now())) : 0;
    const retryAfterMs = Number.isFinite(delay) ? delay : 0;
    if (status === 401) return failure('wb_login_expired', 'WB 登录已失效，请重新登录后继续当前任务', stage, status, true);
    if (status === 403) return failure('wb_access_rejected', 'WB 接口拒绝访问（403），请在卖家后台检查登录、访问验证及搜索分析权限后继续', stage, status, true);
    if (status === 429) return failure('wb_rate_limited', 'WB 接口限流，请稍后继续当前任务', stage, status, true, retryAfterMs);
    return failure('wb_http_error', `WB ${stage === 'download' ? '文件下载' : '接口请求'}失败（${status}）`, stage, status, status >= 500);
  };
  const releaseFile = () => {
    controllers.forEach((controller) => controller.abort());
    fileBytes = null;
    clearTimeout(releaseTimer);
  };
  const retainFile = () => {
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(releaseFile, 180000);
  };
  const delay = (ms, signal) => new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
  window.fetch = function (input, init) {
    try {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
      if (url.origin === new URL(api).origin && /^\/ns\/analytics-api\/content-analytics\/api\/v[12]\/search-analysis\//.test(url.pathname)) {
        const next = Object.fromEntries(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)));
        delete next.priority;
        if (headers && headers['x-supplier-id'] !== next['x-supplier-id']) sessionRevision++;
        headers = next;
      }
    } catch (_) { /* Observation must never break WB's own fetch. */ }
    return originalFetch(input, init);
  };
  const json = async (url, body, stage, signal, retries = 2) => {
    if (!headers) throw failure('wb_session_missing', '未取得 WB 页面会话，请刷新或重新打开搜索分析后继续当前任务', stage, 0, true);
    const revision = sessionRevision;
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      if (revision !== sessionRevision) throw failure('wb_session_changed', 'WB 店铺会话已切换，请返回原店铺后继续当前任务', stage, 0, true);
      try {
        const response = await originalFetch(url, {
          method: body ? 'POST' : 'GET', credentials: 'include', redirect: 'error',
          headers: { ...headers, 'content-type': 'application/json' },
          ...(body ? { body: JSON.stringify(body) } : {}), signal,
        });
        if (!response.ok) throw httpError(response, stage);
        const value = await response.json().catch(() => { throw failure('wb_invalid_response', 'WB 接口返回格式异常，请稍后继续；若持续出现请联系管理员', stage, response.status, true); });
        if (!value || typeof value !== 'object' || value.error) throw failure('wb_api_rejected', 'WB 接口未接受请求，请在卖家后台检查报表功能', stage, response.status, true);
        if (revision !== sessionRevision) throw failure('wb_session_changed', 'WB 店铺会话已切换，请返回原店铺后继续当前任务', stage, 0, true);
        return value.data ?? value.result ?? value;
      } catch (error) {
        signal.throwIfAborted();
        // 保留业务错误的重试规则，原生网络异常按可重试的网络错误处理。
        const resolved = typeof error?.code === 'string' && error.code ? error : failure('wb_network_error', 'WB 网络请求失败，请检查网络后继续当前任务', stage, 0, true);
        const retryable = !resolved.status || resolved.status === 429 || resolved.status >= 500;
        if (!resolved.retryable || !retryable || attempt >= retries) throw resolved;
        await delay(Math.max(resolved.retryAfterMs || 0, 1000 * 2 ** attempt), signal);
      }
    }
  };
  const downloadUrl = (report) => {
    let url;
    try { url = new URL(report.downloadUrl); } catch (_) { throw failure('wb_download_url_invalid', 'WB 报表下载地址缺失或格式异常，请联系管理员适配', 'download'); }
    if (url.hostname === 'downloads-content-analytics.wildberries.ru') url.hostname = 'downloads-content-analytics.wildberries.cn';
    if (url.protocol !== 'https:' || url.hostname !== 'downloads-content-analytics.wildberries.cn' || url.port || url.username || url.password || url.hash || url.pathname !== `/api/v1/file-manager/download/${encodeURIComponent(report.id)}`) {
      throw failure('wb_download_url_invalid', 'WB 报表下载地址不符合官方接口约定，已停止下载，请联系管理员适配', 'download');
    }
    return url.href;
  };
  window.__goldminerWbHotQueries = async (action, input = {}) => {
    if (action === 'ready') return { ready: !!headers, protocolVersion: 4, pageReadyState: document.readyState };
    if (action === 'release') { releaseFile(); return true; }
    if (action === 'chunk') {
      if (!fileBytes) throw failure('wb_file_released', 'WB 文件已释放，请继续当前任务重新下载', 'download', 0, true);
      if (!Number.isInteger(input.offset) || input.offset < 0 || input.offset >= fileBytes.length) throw failure('wb_chunk_invalid', 'WB 文件分块位置无效', 'download');
      retainFile();
      const bytes = fileBytes.subarray(input.offset, input.offset + 262144);
      let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return btoa(binary);
    }
    if (!['list', 'create', 'download'].includes(action)) throw failure('wb_action_invalid', '不支持的 WB 热词操作', 'adapter');
    const reportType = input.reportType;
    if (['list', 'create'].includes(action) && !['SEARCH_ANALYSIS_REPORT', 'SEARCH_ANALYSIS_PREMIUM_REPORT'].includes(reportType)) throw failure('wb_report_type_invalid', 'WB 报表类型无效，请更新插件', action);
    if (action === 'download') releaseFile();
    const controller = new AbortController();
    controllers.add(controller);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(action === 'download' ? 120000 : Math.max(1, Math.min(Number(input.timeoutMs) || 30000, 30000)))]);
    try {
      if (action === 'list') {
        const data = await json(api + '/file-manager/downloads?report_types=' + encodeURIComponent(reportType), null, 'list', signal);
        if (!Array.isArray(data.downloads)) throw failure('wb_report_schema_changed', 'WB 报表列表格式变化，请联系管理员适配', 'list');
        reports.clear();
        for (const report of data.downloads) if (report && typeof report.id === 'string') reports.set(report.id, report);
        return data.downloads.map(({ id, status, startDate, endDate }) => ({ id, status, startDate, endDate }));
      }
      if (action === 'create') return await json(api + '/file-manager/download', {
        id: input.id, userReportName: `GoldMiner ${input.runId}`, reportType,
        params: { items: [], subjectIDs: [], searchText: '', ...(reportType === 'SEARCH_ANALYSIS_PREMIUM_REPORT' ? { cartToOrder: [], openToCart: [] } : {}), interval: 'week', orderBy: { field: 'frequency', mode: 'desc' }, limit: 100000 },
      }, 'create', signal, 0); // Never retry an uncertain creation.
      const report = reports.get(input.id);
      if (!report || report.status !== 'SUCCESS') throw failure('wb_report_not_ready', 'WB 报表尚未准备好，请继续当前任务重新查询', 'download', 0, true);
      const url = downloadUrl(report);
      let response;
      for (let attempt = 0; attempt < 2; attempt++) {
        const token = await json(tokenEndpoint, { jsonrpc: '2.0', id: crypto.randomUUID(), method: 'generateToken', params: { team: 'content-analytics' } }, 'token', signal);
        if (typeof token.token !== 'string' || !token.token) throw failure('wb_token_missing', 'WB 未返回下载令牌，请重新登录后继续当前任务', 'token', 0, true);
        for (let retry = 0; ; retry++) {
          try {
            response = await originalFetch(url, { credentials: 'omit', redirect: 'error', headers: { 'x-download-token': token.token }, signal });
            if (response.status === 429 || response.status >= 500) { const error = httpError(response, 'download'); await response.body?.cancel(); throw error; }
            break;
          } catch (error) {
            signal.throwIfAborted();
            if (retry >= 2) throw error;
            await delay(Math.max(error.retryAfterMs || 0, 1000 * 2 ** retry), signal);
          }
        }
        if (attempt === 0 && [401, 403].includes(response.status)) { await response.body?.cancel(); continue; }
        if (!response.ok) throw httpError(response, 'download');
        break;
      }
      if (!response?.body) throw failure('wb_file_empty', 'WB 返回空报表，请继续当前任务重新下载', 'download', 0, true);
      if (Number(response.headers.get('content-length')) > 40 * 1024 * 1024) { await response.body.cancel(); throw failure('wb_file_too_large', 'WB 文件超过 40 MB', 'download'); }
      const reader = response.body.getReader();
      const chunks = []; let size = 0;
      try {
        while (true) {
          signal.throwIfAborted();
          const part = await reader.read(); if (part.done) break;
          size += part.value.length;
          if (size > 40 * 1024 * 1024) throw failure('wb_file_too_large', 'WB 文件超过 40 MB', 'download');
          chunks.push(part.value);
        }
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
      signal.throwIfAborted();
      const declaredSize = Number(response.headers.get('content-length'));
      if (declaredSize > 0 && !response.headers.get('content-encoding') && declaredSize !== size) throw failure('wb_file_incomplete', 'WB 报表下载不完整，请继续当前任务重新下载', 'download', 0, true);
      if (!size) throw failure('wb_file_empty', 'WB 返回空报表，请继续当前任务重新下载', 'download', 0, true);
      const bytes = new Uint8Array(size); let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      fileBytes = bytes;
      retainFile();
      return { size };
    } catch (error) {
      if (typeof error?.code === 'string' && error.code) throw error;
      if (controller.signal.aborted) throw failure('wb_cancelled', 'WB 报表操作已停止', action, 0, true);
      if (signal.aborted) throw failure('wb_request_timeout', 'WB 请求超时，请稍后继续当前任务', action, 0, true);
      throw failure('wb_network_error', 'WB 网络请求失败，请检查网络后继续当前任务', action, 0, true);
    } finally { controllers.delete(controller); }
  };
})();
