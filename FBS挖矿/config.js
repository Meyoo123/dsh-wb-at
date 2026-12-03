// Shared config for popup/background scripts.

const DEV_WEB_BASE_URL = 'http://localhost:3000';
const LOOPBACK_WEB_BASE_URL = 'http://127.0.0.1:3000';
const DEV_DEVELOPER_ID = 'ykw';
const CN_PROD_WEB_BASE_URL = 'https://goldmineragent.cn';
const PLUGIN_DISTRIBUTION = 'cn';
const DEFAULT_WEB_BASE_URL = CN_PROD_WEB_BASE_URL;
const RUNTIME_ALLOW_LOCAL_WEB_BASE_URL_KEY = 'runtime_allow_local_web_base_url';
const RUNTIME_WEB_BASE_URL_KEY = 'runtime_web_base_url';
const RUNTIME_GM_SLOT_KEY = 'runtime_gm_slot';
const PLUGIN_ACCESS_TOKEN_KEY = 'access_token';
const PLUGIN_REFRESH_TOKEN_KEY = 'refresh_token';
const PLUGIN_USER_INFO_KEY = 'user_info';
const PLUGIN_AUTH_UPDATED_AT_KEY = 'auth_updated_at';
const PLUGIN_ACCESS_TOKEN_PREFIX = 'gmpa_';
const PLUGIN_ACCESS_TOKEN_REFRESH_SKEW_MS = 30 * 1000;
const PLUGIN_BUILD_ID = 'cn-collection-batches-v2-64-20261113';
const PLUGIN_DISTRIBUTION_MIGRATION_KEY = 'plugin_distribution_migration';
const PLUGIN_ENVIRONMENT_SESSION_MIGRATION_KEY = 'plugin_environment_session_migration_v1';
const PLUGIN_ENVIRONMENT_STORAGE_PREFIX = 'goldminer_environment_v1';
const ENVIRONMENT_BOUND_RUNTIME_STORAGE_KEYS = [
  'app_build_id',
  'ozon_gallery_enrichment_queue_v1',
  'goldminer_collect_sessions_v1',
  'goldminer_pricing_context_v3',
  'goldminer_ozon_metrics_cache_v2',
  'goldminer_resale_monitor_active_refresh_v1',
  'goldminer_resale_monitor_dedicated_tab_id_v1',
  'goldminer_resale_monitor_web_price_cache_v2',
];
const CN_ENVIRONMENT_BOUND_STORAGE_KEYS = [
  PLUGIN_ACCESS_TOKEN_KEY,
  PLUGIN_REFRESH_TOKEN_KEY,
  PLUGIN_USER_INFO_KEY,
  PLUGIN_AUTH_UPDATED_AT_KEY,
  RUNTIME_GM_SLOT_KEY,
  'app_build_id',
  'ozon_gallery_enrichment_queue_v1',
  'goldminer_collect_sessions_v1',
  'goldminer_pricing_context_v3',
  'goldminer_ozon_metrics_cache_v2',
  'goldminer_resale_monitor_active_refresh_v1',
  'goldminer_resale_monitor_dedicated_tab_id_v1',
  'goldminer_resale_monitor_web_price_cache_v2',
];
const pluginSessionRefreshInFlightByKey = new Map();
const OZON_HOT_QUERY_URL = 'https://seller.ozon.ru/app/analytics/what-to-sell/all-queries';
const LOCAL_WEB_BASE_URLS = [DEV_WEB_BASE_URL, LOOPBACK_WEB_BASE_URL];
const ALLOWED_WEB_BASE_URLS = [
  DEV_WEB_BASE_URL,
  LOOPBACK_WEB_BASE_URL,
  CN_PROD_WEB_BASE_URL,
];

function normalizeRuntimeWebBaseUrl(value) {
  if (!value || typeof value !== 'string') {
    return null;
  }

  try {
    const parsed = new URL(value.trim());
    const normalized = parsed.origin;
    if (!ALLOWED_WEB_BASE_URLS.includes(normalized)) {
      return null;
    }
    if (PLUGIN_DISTRIBUTION === 'cn' && !isLocalWebBaseUrl(normalized) && normalized !== CN_PROD_WEB_BASE_URL) {
      return null;
    }
    return normalized;
  } catch (_) {
    return null;
  }
}

let distributionRuntimeReadyPromise = null;

async function ensureDistributionRuntime() {
  if (PLUGIN_DISTRIBUTION !== 'cn' || typeof chrome === 'undefined' || !chrome.storage?.local) {
    return;
  }
  if (distributionRuntimeReadyPromise) {
    return distributionRuntimeReadyPromise;
  }
  distributionRuntimeReadyPromise = (async () => {
    const state = await chrome.storage.local.get([
      RUNTIME_WEB_BASE_URL_KEY,
      RUNTIME_ALLOW_LOCAL_WEB_BASE_URL_KEY,
      PLUGIN_DISTRIBUTION_MIGRATION_KEY,
    ]);
    const allowLocal = state?.[RUNTIME_ALLOW_LOCAL_WEB_BASE_URL_KEY] === true;
    const storedOrigin = typeof state?.[RUNTIME_WEB_BASE_URL_KEY] === 'string'
      ? state[RUNTIME_WEB_BASE_URL_KEY].trim()
      : '';
    const migrated = state?.[PLUGIN_DISTRIBUTION_MIGRATION_KEY] === 'cn-v1';
    const expectedOrigin = allowLocal ? DEV_WEB_BASE_URL : CN_PROD_WEB_BASE_URL;
    if (
      !migrated ||
      (
        storedOrigin &&
        storedOrigin !== CN_PROD_WEB_BASE_URL &&
        !isLocalWebBaseUrl(storedOrigin)
      )
    ) {
      await chrome.storage.local.remove(CN_ENVIRONMENT_BOUND_STORAGE_KEYS);
    }
    await chrome.storage.local.set({
      [RUNTIME_WEB_BASE_URL_KEY]: expectedOrigin,
      [PLUGIN_DISTRIBUTION_MIGRATION_KEY]: 'cn-v1',
    });
  })().catch((error) => {
    distributionRuntimeReadyPromise = null;
    throw error;
  });
  return distributionRuntimeReadyPromise;
}

function isLocalWebBaseUrl(value) {
  return LOCAL_WEB_BASE_URLS.includes(value);
}

async function getAllowLocalWebBaseUrl() {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return false;
    }

    const result = await chrome.storage.local.get([RUNTIME_ALLOW_LOCAL_WEB_BASE_URL_KEY]);
    return result?.[RUNTIME_ALLOW_LOCAL_WEB_BASE_URL_KEY] === true;
  } catch (_) {
    return false;
  }
}

async function setAllowLocalWebBaseUrl(enabled) {
  const nextValue = enabled === true;

  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await migrateLegacyPluginSessionToEnvironment();
      if (nextValue) {
        await chrome.storage.local.set({
          [RUNTIME_ALLOW_LOCAL_WEB_BASE_URL_KEY]: true,
          [RUNTIME_WEB_BASE_URL_KEY]: DEV_WEB_BASE_URL,
        });
      } else {
        await chrome.storage.local.remove([RUNTIME_ALLOW_LOCAL_WEB_BASE_URL_KEY]);
        await chrome.storage.local.set({
          [RUNTIME_WEB_BASE_URL_KEY]: CN_PROD_WEB_BASE_URL,
        });
      }
      await chrome.storage.local.remove(ENVIRONMENT_BOUND_RUNTIME_STORAGE_KEYS);
    }
  } catch (_) {
    // ignore storage errors
  }

  return nextValue;
}

async function clearRuntimeWebBaseUrl() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.remove([RUNTIME_WEB_BASE_URL_KEY]);
    }
  } catch (_) {
    // ignore storage errors
  }
}

async function getRuntimeWebBaseUrl() {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return DEFAULT_WEB_BASE_URL;
    }

    await ensureDistributionRuntime();
    const allowLocal = await getAllowLocalWebBaseUrl();
    if (allowLocal) {
      return DEV_WEB_BASE_URL;
    }
    if (PLUGIN_DISTRIBUTION === 'cn') {
      return CN_PROD_WEB_BASE_URL;
    }
    const result = await chrome.storage.local.get([RUNTIME_WEB_BASE_URL_KEY]);
    const storedValue = result?.[RUNTIME_WEB_BASE_URL_KEY];
    const stored = normalizeRuntimeWebBaseUrl(storedValue);
    if (storedValue && !stored) {
      await clearRuntimeWebBaseUrl();
    }
    if (stored === CN_PROD_WEB_BASE_URL) {
      return stored;
    }

    if (stored && isLocalWebBaseUrl(stored)) {
      await clearRuntimeWebBaseUrl();
    }

    return DEFAULT_WEB_BASE_URL;
  } catch (_) {
    return DEFAULT_WEB_BASE_URL;
  }
}

async function detectRuntimeWebBaseUrlFromTabs() {
  try {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      return null;
    }

    const priority = [...LOCAL_WEB_BASE_URLS];
    const tabs = await chrome.tabs.query({
      url: priority.map((origin) => `${origin}/*`),
    });
    if (!Array.isArray(tabs) || tabs.length === 0) {
      return null;
    }

    const availableOrigins = new Set();
    tabs.forEach((tab) => {
      const normalized = normalizeRuntimeWebBaseUrl(tab?.url);
      if (normalized) {
        availableOrigins.add(normalized);
      }
    });

    for (const origin of priority) {
      if (availableOrigins.has(origin)) {
        return origin;
      }
    }
  } catch (_) {
    return null;
  }

  return null;
}

async function setRuntimeWebBaseUrl(baseUrl) {
  await ensureDistributionRuntime();
  const allowLocal = await getAllowLocalWebBaseUrl();
  if (allowLocal) {
    return DEV_WEB_BASE_URL;
  }
  if (PLUGIN_DISTRIBUTION === 'cn') {
    return CN_PROD_WEB_BASE_URL;
  }
  const normalized = normalizeRuntimeWebBaseUrl(baseUrl);
  if (!normalized) {
    return await getRuntimeWebBaseUrl();
  }

  if (isLocalWebBaseUrl(normalized)) {
    return await getRuntimeWebBaseUrl();
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({
        [RUNTIME_WEB_BASE_URL_KEY]: normalized,
      });
    }
  } catch (_) {
    // ignore storage errors and still return the normalized url
  }

  return normalized;
}

function normalizeRuntimeGmSlot(value) {
  if (!value || typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized ? normalized.slice(0, 64) : null;
}

async function getPluginEnvironmentId() {
  return (await getAllowLocalWebBaseUrl())
    ? 'cn-dev-localhost'
    : 'cn-prod';
}

function getEnvironmentStorageKey(baseKey, environmentId) {
  return `${PLUGIN_ENVIRONMENT_STORAGE_PREFIX}:${environmentId}:${baseKey}`;
}

async function getActiveEnvironmentStorageKey(baseKey) {
  return getEnvironmentStorageKey(baseKey, await getPluginEnvironmentId());
}

async function migrateLegacyPluginSessionToEnvironment() {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return;
  }
  const state = await chrome.storage.local.get([
    PLUGIN_ENVIRONMENT_SESSION_MIGRATION_KEY,
    PLUGIN_ACCESS_TOKEN_KEY,
    PLUGIN_REFRESH_TOKEN_KEY,
    PLUGIN_USER_INFO_KEY,
    PLUGIN_AUTH_UPDATED_AT_KEY,
    RUNTIME_GM_SLOT_KEY,
  ]);
  if (state?.[PLUGIN_ENVIRONMENT_SESSION_MIGRATION_KEY] === true) {
    return;
  }
  const productionEnvironmentId = 'cn-prod';
  const migrated = {};
  [
    PLUGIN_ACCESS_TOKEN_KEY,
    PLUGIN_REFRESH_TOKEN_KEY,
    PLUGIN_USER_INFO_KEY,
    PLUGIN_AUTH_UPDATED_AT_KEY,
    RUNTIME_GM_SLOT_KEY,
  ].forEach((key) => {
    if (state?.[key] !== undefined) {
      migrated[getEnvironmentStorageKey(key, productionEnvironmentId)] = state[key];
    }
  });
  await chrome.storage.local.set({
    ...migrated,
    [PLUGIN_ENVIRONMENT_SESSION_MIGRATION_KEY]: true,
  });
  await chrome.storage.local.remove([
    PLUGIN_ACCESS_TOKEN_KEY,
    PLUGIN_REFRESH_TOKEN_KEY,
    PLUGIN_USER_INFO_KEY,
    PLUGIN_AUTH_UPDATED_AT_KEY,
    RUNTIME_GM_SLOT_KEY,
  ]);
}

async function getRuntimeGmSlot(environmentId) {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return null;
    }

    await migrateLegacyPluginSessionToEnvironment();
    const key = getEnvironmentStorageKey(RUNTIME_GM_SLOT_KEY, environmentId ?? await getPluginEnvironmentId());
    const result = await chrome.storage.local.get([key]);
    return normalizeRuntimeGmSlot(result?.[key]);
  } catch (_) {
    return null;
  }
}

async function setRuntimeGmSlot(slot, environmentId) {
  const normalized = normalizeRuntimeGmSlot(slot);
  if (!normalized) {
    return null;
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      const key = getEnvironmentStorageKey(RUNTIME_GM_SLOT_KEY, environmentId ?? await getPluginEnvironmentId());
      await chrome.storage.local.set({
        [key]: normalized,
      });
    }
  } catch (_) {
    // ignore storage errors
  }

  return normalized;
}

async function clearRuntimeGmSlot() {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.remove([await getActiveEnvironmentStorageKey(RUNTIME_GM_SLOT_KEY)]);
    }
  } catch (_) {
    // ignore storage errors
  }
}

function getExtensionVersion() {
  try {
    return chrome?.runtime?.getManifest?.().version || '';
  } catch (_) {
    return '';
  }
}

function normalizePluginToken(value) {
  if (!value || typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized || null;
}

function decodeBase64UrlJson(value) {
  try {
    const base64 = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (_) {
    return null;
  }
}

function parsePluginAccessTokenPayload(accessToken) {
  const normalized = normalizePluginToken(accessToken);
  if (!normalized || !normalized.startsWith(PLUGIN_ACCESS_TOKEN_PREFIX)) {
    return null;
  }

  const parts = normalized.slice(PLUGIN_ACCESS_TOKEN_PREFIX.length).split('.');
  if (parts.length !== 3) {
    return null;
  }
  const payload = decodeBase64UrlJson(parts[1]);
  return payload && typeof payload === 'object' ? payload : null;
}

// 时间基准仅存在后台本次运行内，不把单调时钟写入持久化存储。
const pluginServerClocks = new Map();
const pluginRefreshFailures = new Map();
const checkedPluginMembershipDeadlines = new Set();
const pluginValidatedTokens = new Map();

/** 读取当前环境的服务端时间估算，未知时不使用电脑时间。 */
function getPluginServerNow(environmentId) {
  const anchor = pluginServerClocks.get(environmentId);
  if (!anchor) return NaN;
  const elapsed = performance.now() - anchor.tick;
  // 电脑日期只用于发现跳变或休眠，不参与有效期计算；异常后重新向服务端核实。
  if (Math.abs(Date.now() - anchor.wall - elapsed) > 5000) {
    pluginServerClocks.delete(environmentId);
    pluginValidatedTokens.delete(environmentId);
    return NaN;
  }
  return anchor.epoch + Math.max(0, elapsed);
}

/** 接收服务端时间样本，慢响应和乱序响应不覆盖基准。 */
function synchronizePluginClock(environmentId, serverNowMs, started) {
  const received = performance.now();
  const elapsed = received - started;
  const previous = pluginServerClocks.get(environmentId);
  if (!Number.isSafeInteger(serverNowMs) || serverNowMs <= 0 || elapsed < 0 || elapsed > 5000
    || (previous && started < previous.started)) return;
  pluginServerClocks.set(environmentId, { epoch: serverNowMs + elapsed / 2, tick: received, started, wall: Date.now() });
}

/** 令牌寿命只按服务端时间判断；后台重启后合并刷新一次以重新校准。 */
function isPluginAccessTokenFresh(accessToken, environmentId) {
  const payload = parsePluginAccessTokenPayload(accessToken);
  const expMs = Number(payload?.exp) * 1000;
  const now = getPluginServerNow(environmentId);
  if (Number.isFinite(now)) return Number.isFinite(expMs) && expMs - now > PLUGIN_ACCESS_TOKEN_REFRESH_SKEW_MS;
  // 兼容旧服务端：仅短暂复用本次运行内刚核实的令牌，不推断会员有效期。
  const validated = pluginValidatedTokens.get(environmentId);
  return validated?.token === accessToken && performance.now() < validated.until;
}

function normalizeAuthFailureCode(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : '';
}

function isPluginSessionTemporaryFailureCode(code) {
  return code === 'AUTH_TEMPORARY_FAILURE' || code === 'AUTH_REFRESH_RETRYABLE';
}

function isPluginSessionTerminalFailureCode(code) {
  // 员工禁用属于账号终止状态，不能保留旧令牌按临时认证故障继续采集。
  return code === 'UNAUTHENTICATED' || code === 'AUTH_EXPIRED' || code === 'SESSION_REVOKED'
    || code === 'ENTERPRISE_EMPLOYEE_DISABLED';
}

async function getStoredPluginSession() {
  try {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return {
        accessToken: null,
        refreshToken: null,
        userInfo: null,
        authUpdatedAt: null,
      };
    }

    await migrateLegacyPluginSessionToEnvironment();
    const environmentId = await getPluginEnvironmentId();
    const accessTokenKey = getEnvironmentStorageKey(PLUGIN_ACCESS_TOKEN_KEY, environmentId);
    const refreshTokenKey = getEnvironmentStorageKey(PLUGIN_REFRESH_TOKEN_KEY, environmentId);
    const userInfoKey = getEnvironmentStorageKey(PLUGIN_USER_INFO_KEY, environmentId);
    const authUpdatedAtKey = getEnvironmentStorageKey(PLUGIN_AUTH_UPDATED_AT_KEY, environmentId);
    const result = await chrome.storage.local.get([
      accessTokenKey,
      refreshTokenKey,
      userInfoKey,
      authUpdatedAtKey,
    ]);

    return {
      environmentId,
      accessToken: normalizePluginToken(result?.[accessTokenKey]),
      refreshToken: normalizePluginToken(result?.[refreshTokenKey]),
      userInfo: result?.[userInfoKey] || null,
      authUpdatedAt: Number.isFinite(Number(result?.[authUpdatedAtKey]))
        ? Number(result?.[authUpdatedAtKey])
        : null,
    };
  } catch (_) {
    return {
      accessToken: null,
      refreshToken: null,
      userInfo: null,
      authUpdatedAt: null,
    };
  }
}

async function writeStoredPluginSession(session = {}, options = {}) {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return null;
  }

  const accessToken = normalizePluginToken(session.accessToken);
  const refreshToken = normalizePluginToken(session.refreshToken);
  const authUpdatedAt = Number.isFinite(Number(session.authUpdatedAt))
    ? Number(session.authUpdatedAt)
    : Date.now();
  const environmentId = options.environmentId ?? await getPluginEnvironmentId();
  const accessTokenKey = getEnvironmentStorageKey(PLUGIN_ACCESS_TOKEN_KEY, environmentId);
  const refreshTokenKey = getEnvironmentStorageKey(PLUGIN_REFRESH_TOKEN_KEY, environmentId);
  const userInfoKey = getEnvironmentStorageKey(PLUGIN_USER_INFO_KEY, environmentId);
  const authUpdatedAtKey = getEnvironmentStorageKey(PLUGIN_AUTH_UPDATED_AT_KEY, environmentId);
  const payload = {
    [authUpdatedAtKey]: authUpdatedAt,
  };

  if (accessToken) {
    payload[accessTokenKey] = accessToken;
  }
  if (refreshToken) {
    payload[refreshTokenKey] = refreshToken;
  }
  if (session.userInfo !== undefined) {
    payload[userInfoKey] = session.userInfo || null;
  }
  // 首次登录同时保存槽位和构建号，普通令牌刷新继续沿用现有元数据。
  if (options.loginMetadata) {
    const { gmSlot, appBuildId } = options.loginMetadata;
    payload[getEnvironmentStorageKey(RUNTIME_GM_SLOT_KEY, environmentId)] = normalizeRuntimeGmSlot(gmSlot);
    payload[getEnvironmentStorageKey('app_build_id', environmentId)] = typeof appBuildId === 'string' ? appBuildId : null;
  }

  await chrome.storage.local.set(payload);
  return {
    accessToken,
    refreshToken,
    authUpdatedAt,
    userInfo: session.userInfo === undefined ? null : (session.userInfo || null),
  };
}

async function clearStoredPluginSession(options = {}) {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      // 清理发起刷新时的环境，避免响应返回前切换环境而误删另一套会话。
      const environmentId = options.environmentId || await getPluginEnvironmentId();
      const keys = [
        getEnvironmentStorageKey(PLUGIN_ACCESS_TOKEN_KEY, environmentId),
        getEnvironmentStorageKey(PLUGIN_REFRESH_TOKEN_KEY, environmentId),
        getEnvironmentStorageKey(PLUGIN_AUTH_UPDATED_AT_KEY, environmentId),
        getEnvironmentStorageKey('app_build_id', environmentId),
      ];
      if (options.keepUserInfo !== true) {
        keys.push(getEnvironmentStorageKey(PLUGIN_USER_INFO_KEY, environmentId));
      }
      if (options.keepRuntimeSlot !== true) keys.push(getEnvironmentStorageKey(RUNTIME_GM_SLOT_KEY, environmentId));
      await chrome.storage.local.remove(keys);
    }
  } catch (_) {
    // ignore storage errors
  }
}

async function buildAuthPluginSessionRevokeUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/auth/plugin-session/revoke`;
}

async function refreshStoredPluginSession(baseUrl, options = {}) {
  const session = await getStoredPluginSession();
  const { environmentId, refreshToken } = session;
  const switched = { success: false, status: 0, code: 'AUTH_TEMPORARY_FAILURE', error: '会话已切换，请重试' };
  if (!environmentId || (options.environmentId && options.environmentId !== environmentId)) return switched;
  // 已发请求只能续同一账号，允许同账号的令牌已被并发刷新。
  if (options.accessToken && options.accessToken !== session.accessToken) {
    const requestedUserId = parsePluginAccessTokenPayload(options.accessToken)?.sub;
    if (!requestedUserId || requestedUserId !== session.userInfo?.userId) return switched;
  }
  if (options.refreshToken && options.refreshToken !== refreshToken) return switched;
  if (!refreshToken) {
    await clearStoredPluginSession({ environmentId: session.environmentId });
    return {
      success: false,
      status: 401,
      code: 'AUTH_EXPIRED',
      error: '插件登录已过期，请重新登录',
    };
  }

  const refreshOrigin = await resolveWebBaseUrl(baseUrl);
  const refreshUrl = `${refreshOrigin}/api/auth/plugin-session`;
  const refreshKey = `${refreshUrl}:${refreshToken}`;
  const failure = pluginRefreshFailures.get(refreshKey);
  if (failure && performance.now() < failure.retryAt) return failure.result;
  const existing = pluginSessionRefreshInFlightByKey.get(refreshKey);
  if (existing) return existing;

  const refreshPromise = (async () => {
    const started = performance.now();
    const refreshSignal = AbortSignal.timeout(15_000);
    try {
      const headers = await buildExtensionRequestHeaders({
        'Content-Type': 'application/json', 'Cache-Control': 'no-cache', Pragma: 'no-cache',
      }, environmentId);
      if (environmentId !== await getPluginEnvironmentId() ||
          isLocalWebBaseUrl(refreshOrigin) !== (environmentId === 'cn-dev-localhost')) return switched;
      const response = await fetch(refreshUrl, {
        // 包含正文读取的截止时间；finally 会清除共享刷新 Promise。
        signal: refreshSignal,
        method: 'POST',
        cache: 'no-store',
        headers,
        body: JSON.stringify({
          refreshToken,
          extensionId: typeof chrome !== 'undefined' ? chrome.runtime?.id || null : null,
          pluginVersion: getExtensionVersion() || null,
          pluginDistribution: typeof PLUGIN_DISTRIBUTION === 'string' ? PLUGIN_DISTRIBUTION : 'global',
        }),
      });
      const payload = await response.json().catch(() => null);
      if (refreshSignal.aborted) throw new Error('认证服务响应超时');
      if (environmentId !== await getPluginEnvironmentId()) return switched;
      await syncRuntimeHeadersFromResponse(response, environmentId);
      // 环境或账号切换后，旧响应不能写入新的会话。
      const current = await getStoredPluginSession();
      if (current.environmentId !== environmentId || current.refreshToken !== refreshToken) return switched;
      synchronizePluginClock(environmentId, payload?.serverNowMs, started);
      if (!response.ok || !payload?.success || !payload?.data?.accessToken || !payload?.data?.refreshToken) {
        const code = normalizeAuthFailureCode(payload?.code) || 'AUTH_TEMPORARY_FAILURE';
        // 在统一刷新出口清理，覆盖直接刷新和业务请求恢复等所有调用方。
        if (isPluginSessionTerminalFailureCode(code)) await clearStoredPluginSession({ environmentId: session.environmentId });
        if (payload?.data?.user && ['SYSTEM_ACCESS_EXPIRED', 'SYSTEM_ACCESS_DISABLED'].includes(payload.code)) {
          await writeStoredPluginSession({ ...session, userInfo: payload.data.user }, { environmentId });
        }
        return {
          success: false,
          status: response.status,
          code,
          error: payload?.error || (isPluginSessionTerminalFailureCode(code) ? '插件登录已过期，请重新登录' : '认证服务暂时不可用，请稍后重试'),
        };
      }

      await writeStoredPluginSession({
        accessToken: payload.data.accessToken,
        refreshToken: payload.data.refreshToken,
        userInfo: payload.data.user || session.userInfo || null,
        authUpdatedAt: Date.now(),
      }, { environmentId });

      pluginValidatedTokens.set(environmentId, { token: normalizePluginToken(payload.data.accessToken), until: performance.now() + 60000 });
      console.info('[Plugin Auth] token refresh completed');
      return {
        success: true,
        accessToken: normalizePluginToken(payload.data.accessToken),
        refreshToken: normalizePluginToken(payload.data.refreshToken),
        user: payload.data.user || session.userInfo || null,
        accessStatus: typeof payload.data.accessStatus === 'string' ? payload.data.accessStatus : null,
        isSystemEnabled: payload.data.isSystemEnabled === true,
        code: '',
        error: '',
      };
    } catch (error) {
      return {
        success: false,
        status: 0,
        code: 'AUTH_TEMPORARY_FAILURE',
        error: refreshSignal.aborted ? '认证服务响应超时' : error?.message || '认证服务暂时不可用，请稍后重试',
      };
    }
  })();

  pluginSessionRefreshInFlightByKey.set(refreshKey, refreshPromise);
  try {
    const result = await refreshPromise;
    if (result.success) pluginRefreshFailures.delete(refreshKey);
    else if (!isPluginSessionTerminalFailureCode(result.code)) {
      const attempts = (failure?.attempts || 0) + 1;
      if (pluginRefreshFailures.size >= 8) pluginRefreshFailures.clear();
      pluginRefreshFailures.set(refreshKey, { result, attempts, retryAt: performance.now() + Math.min(30000, 5000 * 2 ** Math.min(attempts - 1, 3)) });
    }
    return result;
  } finally {
    if (pluginSessionRefreshInFlightByKey.get(refreshKey) === refreshPromise) {
      pluginSessionRefreshInFlightByKey.delete(refreshKey);
    }
  }
}

async function revokeStoredPluginSession(baseUrl) {
  const session = await getStoredPluginSession();
  const refreshToken = normalizePluginToken(session.refreshToken);
  if (!refreshToken) {
    return;
  }

  try {
    const response = await fetch(await buildAuthPluginSessionRevokeUrl(baseUrl), {
      method: 'POST',
      cache: 'no-store',
      headers: await buildExtensionRequestHeaders({
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      }),
      body: JSON.stringify({
        refreshToken,
      }),
    });
    await syncRuntimeHeadersFromResponse(response);
  } catch (_) {
    // Local cleanup should still happen even if the server revoke request fails.
  }
}

async function ensureStoredPluginSession(baseUrl) {
  const session = await getStoredPluginSession();
  const accessToken = normalizePluginToken(session.accessToken);
  const refreshToken = normalizePluginToken(session.refreshToken);

  const environmentId = await getPluginEnvironmentId();
  const now = getPluginServerNow(environmentId);
  const deadlineKeys = Object.entries(session.userInfo?.platformMemberships || {})
    .filter(([, state]) => state.canUseSystem === true && Date.parse(state.accessExpiresAt) <= now)
    .map(([platform, state]) => `${environmentId}:${session.userInfo.userId}:${platform}:${state.accessExpiresAt}`);
  const needsMembershipCheck = deadlineKeys.some(key => !checkedPluginMembershipDeadlines.has(key));
  if (needsMembershipCheck) {
    if (checkedPluginMembershipDeadlines.size > 64) checkedPluginMembershipDeadlines.clear();
    deadlineKeys.forEach(key => checkedPluginMembershipDeadlines.add(key));
  }
  if (!needsMembershipCheck && accessToken && isPluginAccessTokenFresh(accessToken, environmentId)) {
    return {
      loggedIn: true,
      accessToken,
      refreshToken,
      user: session.userInfo || null,
      code: '',
      error: '',
      degraded: false,
      requiresReauth: false,
      authUpdatedAt: session.authUpdatedAt,
    };
  }

  if (refreshToken) {
    const refreshed = await refreshStoredPluginSession(baseUrl, { refreshToken, environmentId: session.environmentId });
    if (refreshed.success) {
      return {
        loggedIn: true,
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken,
        user: refreshed.user || session.userInfo || null,
        code: '',
        error: '',
        degraded: false,
        requiresReauth: false,
        authUpdatedAt: Date.now(),
        refreshed: true,
      };
    }

    // 核实失败后保留重试资格；刷新入口的退避负责限制请求频率。
    deadlineKeys.forEach(key => checkedPluginMembershipDeadlines.delete(key));
    if (isPluginSessionTerminalFailureCode(refreshed.code)) {
      return {
        loggedIn: false,
        accessToken: null,
        refreshToken: null,
        user: null,
        code: refreshed.code,
        error: refreshed.error || '插件登录已过期，请重新登录',
        degraded: false,
        requiresReauth: true,
        authUpdatedAt: null,
      };
    }

    if (accessToken) {
      return {
        loggedIn: true,
        accessToken,
        refreshToken,
        user: session.userInfo || null,
        code: refreshed.code || 'AUTH_TEMPORARY_FAILURE',
        error: refreshed.error || '认证服务暂时不可用，请稍后重试',
        degraded: true,
        requiresReauth: false,
        authUpdatedAt: session.authUpdatedAt,
      };
    }
  }

  return {
    loggedIn: false,
    accessToken: null,
    refreshToken,
    user: session.userInfo || null,
    code: 'UNAUTHENTICATED',
    error: '未登录',
    degraded: false,
    requiresReauth: true,
    authUpdatedAt: session.authUpdatedAt,
  };
}

async function buildExtensionRequestHeaders(extraHeaders, environmentId = null) {
  const headers = {
    ...(extraHeaders || {}),
  };

  const pluginVersion = getExtensionVersion();
  if (pluginVersion) {
    headers['X-Plugin-Version'] = pluginVersion;
  }
  headers['X-Plugin-Distribution'] = typeof PLUGIN_DISTRIBUTION === 'string'
    ? PLUGIN_DISTRIBUTION
    : 'global';
  environmentId ??= await getPluginEnvironmentId();
  headers['X-GoldMiner-Deployment'] = environmentId === 'cn-dev-localhost' ? 'cn-dev' : 'cn-prod';
  if (environmentId === 'cn-dev-localhost') {
    headers['X-GoldMiner-Developer-ID'] = DEV_DEVELOPER_ID;
  }

  const gmSlot = await getRuntimeGmSlot(environmentId);
  if (gmSlot) {
    headers['X-GM-Slot'] = gmSlot;
  }

  return headers;
}

async function syncRuntimeHeadersFromResponse(response, environmentId) {
  try {
    const gmSlot = response?.headers?.get?.('x-gm-slot');
    if (gmSlot) {
      // 已绑定环境的请求只能更新该环境的槽位。
      await setRuntimeGmSlot(gmSlot, environmentId);
    }
  } catch (_) {
    // ignore response header sync failures
  }
}

async function resolveWebBaseUrl(baseUrl) {
  return (await setRuntimeWebBaseUrl(baseUrl)) || await getRuntimeWebBaseUrl();
}

async function buildApiProductsUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/products`;
}

async function buildApiProductsOzonGalleryEnrichmentUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/products/ozon-gallery-enrichment`;
}

async function buildPluginOzonDisplayMetricsUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/plugins/taobao-collector/ozon/display-metrics`;
}

async function buildPluginOzonDisplayMetricsRefreshUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/plugins/taobao-collector/ozon/display-metrics/refresh`;
}

async function buildPluginOzonSellerSyncUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/plugins/taobao-collector/ozon/seller-sync`;
}

async function buildPluginOzonSellerCookieMetricsUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/plugins/taobao-collector/ozon/seller-cookie-metrics`;
}

async function buildPluginOzonSkuMetricsUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/plugins/taobao-collector/ozon/sku-metrics`;
}

async function buildPluginOzonStoreCookieBindingUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/plugins/taobao-collector/ozon/store-cookie-binding`;
}

async function buildPluginOzonStoresUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/plugins/taobao-collector/ozon/stores`;
}

async function buildResaleMonitorPluginCheckTasksUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/resale-monitor/plugin-check-tasks`;
}

async function buildResaleMonitorPluginCheckResultsUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/resale-monitor/plugin-check-results`;
}

async function buildResaleMonitorPluginRefreshTaskUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/resale-monitor/plugin-refresh-task`;
}

async function buildResaleMonitorPluginRefreshResultUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/resale-monitor/plugin-refresh-result`;
}

async function buildResaleMonitorPluginRefreshHeartbeatUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/resale-monitor/plugin-refresh-heartbeat`;
}

async function buildPricingContextUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/tools/pricing-context`;
}

async function buildAuthVerifyUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/auth/verify`;
}

async function buildAuthSyncUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/auth/sync`;
}

async function buildAuthLogoutUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/auth/logout`;
}

async function buildAdminHotQueriesUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/api/admin/hot-queries`;
}

async function buildPluginAuthUrl(extId, baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  const query = new URLSearchParams({
    from: 'plugin',
    extId: extId || '',
  });
  return `${webBaseUrl}/plugin-auth?${query.toString()}`;
}

async function buildDashboardUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/dashboard`;
}

async function buildRegisterUrl(baseUrl) {
  const webBaseUrl = await resolveWebBaseUrl(baseUrl);
  return `${webBaseUrl}/register`;
}

async function buildHotQueryRunProgressUrl(runId, baseUrl) {
  const adminHotQueriesUrl = await buildAdminHotQueriesUrl(baseUrl);
  return `${adminHotQueriesUrl}/runs/${encodeURIComponent(runId)}/progress`;
}

async function buildHotQueryRunPayloadUrl(runId, baseUrl) {
  const adminHotQueriesUrl = await buildAdminHotQueriesUrl(baseUrl);
  return `${adminHotQueriesUrl}/runs/${encodeURIComponent(runId)}/payload`;
}

const ALLOWED_EXTERNAL_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'https://goldmineragent.cn',
].filter((origin) => PLUGIN_DISTRIBUTION !== 'cn' || isLocalWebBaseUrl(origin) || origin === CN_PROD_WEB_BASE_URL);
