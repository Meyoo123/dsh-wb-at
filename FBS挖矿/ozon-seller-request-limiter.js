(function initOzonSellerRequestLimiter(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GoldMinerOzonSellerRequestLimiter = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createModule() {
  const STORAGE_KEY = 'goldminer_ozon_request_budget_v1';
  const MINUTE = 60_000;
  const WALL_WINDOW = 12 * 60 * MINUTE;
  const START_WINDOW = 250;
  const PERMIT_PORT_NAME = 'OZON_REQUEST_PERMIT';
  const OZON_REQUEST_HOSTS = new Set(['ozon.ru', 'www.ozon.ru', 'seller.ozon.ru']);

  /**
   * 判断目标是否属于需要限速的 OZON 站点。仅匹配名单内的 HTTP(S) 主机。
   * @param {string|URL} url 目标地址，可为相对路径。
   * @param {string} [base] 相对路径的页面基址。
   * @returns {boolean} 站点主机返回 true，CDN、开放 API 及无效地址返回 false。
   */
  function isOzonRequestUrl(url, base) {
    try {
      const { hostname, protocol } = new URL(url, base);
      return (protocol === 'https:' || protocol === 'http:') && OZON_REQUEST_HOSTS.has(hostname.replace(/\.$/, ''));
    } catch (_) { return false; }
  }

  /**
   * 根据状态码及页面证据识别登录、限流、验证和权限问题。普通 403 只报告权限问题。
   * @param {object} [evidence] 请求状态、地址及页面标题、表单或正文证据。
   * @returns {string} 对应的错误码，未识别到异常时返回空字符串。
   */
  function classify({ status, url, title, heading, loginForm, text } = {}) {
    const address = new URL(url || '/', 'https://www.ozon.ru/');
    const pageTitle = title || /<title[^>]*>([^<]*)<\/title>/i.exec(text || '')?.[1] || '';
    const pageHeading = heading || /<h1[^>]*>([^<]*)<\/h1>/i.exec(text || '')?.[1] || '';
    if (status === 401 || loginForm || address.hostname === 'id.ozon.ru' || /\/(?:login|signin|sign-in)(?:\/|$)/i.test(address.pathname)
        || /^(?:вход|войти|login|sign in)(?:\s*[-|].*)?$/i.test(pageTitle.trim())) return 'ozon_not_logged_in';
    if (status === 429) return 'rate_limited';
    if (/\/(?:captcha|ozon-antibot|security-check)(?:\/|$)/i.test(address.pathname)
        || /^(?:captcha|security check|доступ ограничен|подтвердите, что вы не робот|人机验证)(?:\s*[-|.!].*)?$/i.test(pageTitle.trim())
        || /^(?:доступ ограничен|подтвердите, что вы не робот)[.!]?$/i.test(pageHeading.trim())
        || /"(?:code|error)"\s*:\s*"(?:captcha_required|challenge_required|ozon-antibot)"/i.test(text || '')) return 'captcha_required';
    if (status === 403) return 'permission_denied';
    return '';
  }

  const messages = {
    ozon_not_logged_in: '请先在 OZON 页面完成登录',
    captcha_required: 'OZON 已要求验证，请在浏览器中手动处理',
    permission_denied: 'OZON 拒绝访问，请检查账号权限',
    rate_limited: 'OZON 请求过快，请稍后再试',
  };

  /**
   * 详情优先，等待满两秒的请求按到达顺序竞争。
   * @param {object} left 待比较的第一个请求。
   * @param {object} right 待比较的第二个请求。
   * @param {number} now 当前时间（毫秒）。
   * @returns {number} 排序差值，负数表示第一个请求先发。
   */
  function compareRequests(left, right, now) {
    const priority = (request) => now - request.queuedAt >= 2000 ? 0 : request.priority;
    return priority(left) - priority(right) || left.queuedAt - right.queuedAt || left.order - right.order;
  }

  /**
   * 创建跨标签页共享的许可队列。通常每滚动一秒最多发两次，先落盘再发许可，后台重启后仍生效。
   * @param {object} options 包含扩展存储，以及可选的时钟和定时器实现。
   * @returns {object} 申请许可、查询暂停、上报证据与恢复登录的方法。
   */
  function createTokenGate({ storage, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
    let loaded;
    const ready = () => loaded ||= storage.get(STORAGE_KEY)
      .then((stored) => stored[STORAGE_KEY] || { starts: [], walls: [] })
      .catch((error) => { loaded = null; throw error; });
    const waiters = [];
    let write = Promise.resolve();
    let draining = false;
    let timer;
    let order = 0;

    function persist(state) {
      const snapshot = { ...state };
      write = write.catch(() => {}).then(() => storage.set({ [STORAGE_KEY]: snapshot }));
      return write;
    }

    function blocked(state) {
      const code = state.login ? 'ozon_not_logged_in' : state.wallUntil > now() ? 'captcha_required'
        : state.retryUntil > now() ? 'rate_limited' : '';
      return code ? { code, error: messages[code] } : null;
    }

    async function drain() {
      if (draining) return;
      draining = true;
      clearTimer(timer);
      try {
        const state = await ready();
        while (waiters.length) {
          const stop = blocked(state);
          if (stop) {
            waiters.splice(0).forEach(({ resolve }) => resolve(stop));
            return;
          }
          const time = now();
          const limit = state.slowUntil > time ? 1 : 2;
          const wait = (state.starts.at(-limit) ?? -Infinity) + 1000 - time;
          if (wait > 0) {
            timer = setTimer(drain, wait);
            return;
          }
          waiters.sort((left, right) => compareRequests(left, right, time));
          const waiter = waiters.shift();
          // 用许可最晚开始时间占位，跨标签延迟或后台重启后也不会把第三次请求挤进同一秒。
          const startBy = time + START_WINDOW;
          state.starts = [...state.starts.slice(-1), startBy];
          try {
            await persist(state);
            waiter.resolve(blocked(state) || { startBy });
          } catch (error) { waiter.reject(error); }
        }
      } catch (error) {
        waiters.splice(0).forEach(({ reject }) => reject(error));
      } finally {
        draining = false;
      }
    }

    /**
     * 按证据更新暂停状态。登录恢复只解除登录暂停，429 冷却后临时降为每秒一次。
     * @param {object} evidence 页面或响应证据，可含 Retry-After 秒数或 HTTP 日期。
     * @returns {Promise<object|null>} 已识别的错误，正常页面返回 null。
     */
    async function observe(evidence) {
      const code = classify(evidence);
      if (!code) return null;
      const state = await ready();
      const time = now();
      if (code === 'ozon_not_logged_in') state.login = true;
      if (code === 'captcha_required' && !(state.wallUntil > time)) {
        // 同一停用期内已在途的响应只算一次，过期事件逐条滚出十二小时窗口。
        state.walls = [...state.walls.filter((at) => at > time - WALL_WINDOW), time].slice(-6);
        state.wallUntil = time + [15, 30, 60, 60, 60, 720][state.walls.length - 1] * MINUTE;
      }
      if (code === 'rate_limited') {
        const header = String(evidence.retryAfter || '').trim();
        const retryAt = /^\d+$/.test(header) ? time + Number(header) * 1000
          : /[a-z]{3}/i.test(header) ? Date.parse(header) : NaN;
        state.retryUntil = Math.max(state.retryUntil || 0, Number.isFinite(retryAt) ? retryAt : time + MINUTE);
        // 按 Retry-After 等待后，再用每秒最多一次的速率运行两分钟。
        state.slowUntil = state.retryUntil + 2 * MINUTE;
      }
      if (code !== 'permission_denied') await persist(state);
      void drain();
      return { code, error: messages[code] };
    }

    async function acquire(priority = 20, signal) {
      signal?.throwIfAborted();
      let onAbort;
      return new Promise((resolve, reject) => {
        const waiter = { resolve, reject, priority, queuedAt: now(), order: order++ };
        // 仍在排队时，直接移除取消项，给下一项保留本轮额度。
        onAbort = () => {
          const index = waiters.indexOf(waiter);
          if (index !== -1) waiters.splice(index, 1);
          if (!waiters.length) clearTimer(timer);
          reject(signal.reason);
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        waiters.push(waiter);
        void drain();
      }).finally(() => signal?.removeEventListener('abort', onAbort));
    }

    return {
      acquire,
      status: async () => blocked(await ready()),
      observe,
      async loginRestored() {
        const state = await ready();
        if (state.login) {
          state.login = false;
          await persist(state);
        }
      },
    };
  }

  function throwIfBlocked(result, status) {
    if (result?.error) throw Object.assign(new Error(result.error), { code: result.code, status });
  }

  /**
   * 拿到有效许可后立即发请求。许可过期会重新排队，暂停或取消时抛出错误。
   * @param {Function} acquire 申请一次共享许可的函数，接收信号并负责在取消时结束等待。
   * @param {Function} start 实际发出请求或导航的函数。
   * @param {AbortSignal} [signal] 覆盖申请许可和开始请求的取消信号。
   * @returns {Promise<*>} 请求或导航的结果。
   */
  async function startWithPermit(acquire, start, signal) {
    let permit;
    do {
      signal?.throwIfAborted();
      permit = await acquire(signal);
      signal?.throwIfAborted();
      throwIfBlocked(permit);
      if (!permit?.startBy) throw new Error('OZON 请求许可不可用');
    } while (Date.now() >= permit.startBy);
    return start();
  }

  /**
   * 通过独立端口排队。超时、取消或页面卸载时关闭端口，让后台移除对应的排队项。
   * @param {object} request 请求的优先级与页面证据。
   * @param {AbortSignal} [signal] 等待许可的取消信号。
   * @returns {Promise<object>} 许可或暂停信息，取消或断开时抛出错误。
   */
  async function requestPermit(request, signal) {
    const port = chrome.runtime.connect({ name: PERMIT_PORT_NAME });
    let onAbort;
    try {
      return await new Promise((resolve, reject) => {
        onAbort = () => reject(signal.reason);
        signal?.addEventListener('abort', onAbort, { once: true });
        port.onMessage.addListener(resolve);
        port.onDisconnect.addListener(() => {
          reject(new Error(chrome.runtime.lastError?.message || 'OZON 请求许可连接已断开'));
        });
        port.postMessage(request);
      });
    } finally {
      signal?.removeEventListener('abort', onAbort);
      port.disconnect();
    }
  }

  /**
   * 读取响应状态和少量正文作为后台归类证据，保留原始响应供调用方读取。
   * @param {Response} response 站内请求响应。
   * @param {string|URL} url 原始目标地址，响应未提供地址时使用。
   * @param {Function} observe 上报证据并返回分类结果的函数。
   * @returns {Promise<Response>} 原始响应，遇到无法识别目标的重定向或已分类错误时抛出。
   */
  async function inspectResponse(response, url, observe) {
    if (response.type === 'opaqueredirect') {
      throw Object.assign(new Error('OZON 请求发生重定向，请在浏览器中检查页面'), { code: 'ozon_redirect' });
    }
    const evidence = { status: response.status, url: response.url || String(url),
      retryAfter: response.headers.get('Retry-After') };
    if (response.status !== 401 && response.status !== 429 && (
      !response.ok || /text\/html|application\/json/i.test(response.headers.get('content-type') || '')
    )) {
      const reader = response.clone().body?.getReader();
      if (reader) {
        const decoder = new TextDecoder();
        let remaining = 8192;
        let text = '';
        try {
          // 分块读取响应前缀，按字节截断，并保留跨块的 UTF-8 字符。
          while (remaining > 0) {
            const { done, value } = await reader.read();
            if (done) break;
            const chunk = value.subarray(0, remaining);
            remaining -= chunk.byteLength;
            text += decoder.decode(chunk, { stream: true });
          }
        } catch (_) {
          // 正文读取中断时，用已获取的前缀和状态码归类。
        } finally {
          // 克隆流的取消可能要等原流读完，分类无需等待。
          void reader.cancel().catch(() => {});
        }
        evidence.text = text + decoder.decode();
      }
    }
    if (!response.ok || evidence.text) {
      throwIfBlocked(await observe(evidence), response.status);
    }
    return response;
  }

  /**
   * 在标签页发出请求。站内页面和 API 先申请许可并禁止自动跟跳，其他地址沿用原请求参数。
   * @param {string|URL} url 目标地址，相对路径按当前标签页解析。
   * @param {RequestInit} [init] 请求参数与取消信号。
   * @param {number} [priority] 站内请求优先级，数字越小越优先。
   * @returns {Promise<Response>} 请求响应，站内异常由后台统一归类。
   */
  async function fetchOzon(url, init = {}, priority = 20) {
    if (!isOzonRequestUrl(url, location.href)) return fetch(url, init);
    const response = await startWithPermit((signal) => requestPermit({
      priority, page: { url: location.href, title: document.title, heading: document.querySelector('h1')?.textContent },
    }, signal), () => fetch(url, { ...init, redirect: 'manual' }), init.signal);
    return inspectResponse(response, url, (evidence) => chrome.runtime.sendMessage({ type: 'OZON_REQUEST_BUDGET', evidence }));
  }

  return { PERMIT_PORT_NAME, createTokenGate, compareRequests, fetchOzon, isOzonRequestUrl, startWithPermit, throwIfBlocked };
});
