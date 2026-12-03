(function () {
  const REQUEST_TYPE = 'GOLDMINER_EXTENSION_BRIDGE_REQUEST';
  const RESPONSE_TYPE = 'GOLDMINER_EXTENSION_BRIDGE_RESPONSE';
  const READY_TYPE = 'GOLDMINER_EXTENSION_BRIDGE_READY';
  const AUTH_STATE_CHANGED_TYPE = 'GOLDMINER_AUTH_STATE_CHANGED';
  const BRIDGE_REGISTRY_KEY = '__GOLDMINER_EXTENSION_BRIDGE_RUNTIME_IDS__';
  const DASHBOARD_REQUEST_TYPES = new Set([
    'PING',
    'GET_AUTH_STATE',
    'OPEN_PLUGIN_AUTH',
    'START_BATCH_COLLECT_PRODUCTS',
    'GET_COLLECTION_BATCH',
    'RETRY_COLLECTION_BATCH',
    'ACK_COLLECTION_BATCH',
    'CHECK_RESALE_MONITOR_PLUGIN_STATUS',
    'VERIFY_RESALE_MONITOR_PLUGIN_AUTH',
    'START_RESALE_MONITOR_MANUAL_REFRESH',
    'PREPARE_AND_UPLOAD_ASPECT_IMAGES',
  ]);
  const PRODUCT_EDITOR_REQUEST_TYPES = new Set([
    'PING',
    'GET_AUTH_STATE',
    'PREPARE_AND_UPLOAD_ASPECT_IMAGES',
  ]);
  const FINE_COLLECTION_REQUEST_TYPES = new Set(['PING', 'FINE_COLLECTION_SCRAPE', 'FINE_COLLECTION_API', 'FINE_COLLECTION_SKU_TEMPLATES']);
  const ADMIN_ONLY_REQUEST_TYPES = new Set([
    'START_HOT_QUERY_SYNC',
    'STOP_HOT_QUERY_SYNC',
    'DEBUG_OZON_HOT_QUERY_PAGE',
  ]);

  function isDashboardPathname(pathname) {
    return pathname === '/dashboard' || pathname.startsWith('/dashboard/');
  }

  function isAdminPathname(pathname) {
    return pathname === '/dashboard/admin' || pathname.startsWith('/dashboard/admin/');
  }

  function isProductEditorPathname(pathname) {
    return /^\/product\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/edit\/?$/i.test(pathname);
  }

  if (
    window.location.pathname !== '/plugin-collect' &&
    !isDashboardPathname(window.location.pathname || '') &&
    !isProductEditorPathname(window.location.pathname || '')
  ) {
    return;
  }
  const runtimeId = chrome.runtime?.id || '';
  const registry = window[BRIDGE_REGISTRY_KEY] && typeof window[BRIDGE_REGISTRY_KEY] === 'object'
    ? window[BRIDGE_REGISTRY_KEY]
    : {};
  if (runtimeId && registry[runtimeId]) {
    return;
  }
  if (runtimeId) {
    registry[runtimeId] = true;
    window[BRIDGE_REGISTRY_KEY] = registry;
  }

  function postToPage(message) {
    window.postMessage(message, window.location.origin);
  }

  function handleRuntimeResponse(requestId, response, errorMessage) {
    postToPage({
      type: RESPONSE_TYPE,
      requestId,
      payload: response || null,
      error: errorMessage || null,
    });
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) {
      return;
    }

    const data = event.data;
    if (!data || data.type !== REQUEST_TYPE || !data.requestId || !data.payload) {
      return;
    }

    const requestType = typeof data.payload.type === 'string' ? data.payload.type : '';
    const currentPathname = window.location.pathname || '';
    const isAllowedRequest =
      (currentPathname === '/plugin-collect' && FINE_COLLECTION_REQUEST_TYPES.has(requestType)) ||
      (isDashboardPathname(currentPathname) && DASHBOARD_REQUEST_TYPES.has(requestType)) ||
      (isProductEditorPathname(currentPathname) && PRODUCT_EDITOR_REQUEST_TYPES.has(requestType)) ||
      (isAdminPathname(currentPathname) && ADMIN_ONLY_REQUEST_TYPES.has(requestType));
    if (!isAllowedRequest) {
      handleRuntimeResponse(data.requestId, null, '插件桥接请求未被允许');
      return;
    }

    try {
      const targetRuntimeId = typeof data.payload.targetRuntimeId === 'string' ? data.payload.targetRuntimeId.trim() : '';
      if (targetRuntimeId && targetRuntimeId !== chrome.runtime.id) {
        return;
      }
      const payload = {
        ...data.payload,
        baseUrl: typeof data.payload.baseUrl === 'string' && data.payload.baseUrl
          ? data.payload.baseUrl
          : window.location.origin,
      };
      chrome.runtime.sendMessage(payload, (response) => {
        if (chrome.runtime.lastError) {
          handleRuntimeResponse(data.requestId, null, chrome.runtime.lastError.message || '插件响应失败');
          return;
        }

        handleRuntimeResponse(data.requestId, response, null);
      });
    } catch (error) {
      handleRuntimeResponse(data.requestId, null, error?.message || '插件调用失败');
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (!message || message.type !== AUTH_STATE_CHANGED_TYPE) {
      return false;
    }

    postToPage({
      type: AUTH_STATE_CHANGED_TYPE,
      payload: message.payload || null,
    });
    return false;
  });

  postToPage({
    type: READY_TYPE,
    payload: {
      installed: true,
      version: chrome.runtime.getManifest?.().version || '',
      runtime_id: chrome.runtime.id || '',
      extension_id: chrome.runtime.id || '',
    },
  });
})();
