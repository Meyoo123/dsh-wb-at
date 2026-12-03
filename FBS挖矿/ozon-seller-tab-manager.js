(function initOzonSellerTabManager(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GoldMinerOzonSellerTabManager = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createModule() {
  const DEFAULT_STORAGE_KEY = 'goldminer_ozon_seller_tab_state_v1';
  const DEFAULT_TARGET_URL = 'https://seller.ozon.ru/app/dashboard';
  const DEFAULT_CREATE_LEASE_MS = 30_000;

  function trim(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function isSellerUrl(value) {
    const text = trim(value);
    if (!text) return false;
    try {
      return new URL(text).hostname.toLowerCase() === 'seller.ozon.ru';
    } catch (_) {
      return /^https?:\/\/seller\.ozon\.ru(?:[/:?#]|$)/i.test(text);
    }
  }

  function isSellerTab(tab) {
    return Boolean(tab?.id) && (isSellerUrl(tab?.url) || isSellerUrl(tab?.pendingUrl));
  }

  function isReadySellerTab(tab) {
    return isSellerTab(tab) && tab.discarded !== true && tab.status === 'complete';
  }

  function createManager(options = {}) {
    const chromeApi = options.chromeApi;
    if (!chromeApi?.tabs || !chromeApi?.storage) {
      throw new Error('Ozon Seller tab manager requires chrome.tabs and chrome.storage');
    }

    const storageArea = chromeApi.storage.session || chromeApi.storage.local;
    const storageKey = trim(options.storageKey) || DEFAULT_STORAGE_KEY;
    const targetUrl = trim(options.targetUrl) || DEFAULT_TARGET_URL;
    const createLeaseMs = Number.isFinite(Number(options.createLeaseMs))
      ? Math.max(5_000, Number(options.createLeaseMs))
      : DEFAULT_CREATE_LEASE_MS;
    const waitForReady = typeof options.waitForReady === 'function'
      ? options.waitForReady
      : async (tabId) => chromeApi.tabs.get(tabId).catch(() => null);
    const navigate = options.navigate || ((request) => request());
    const logger = typeof options.logger === 'function' ? options.logger : () => {};

    let ensurePromise = null;
    let sharedCount = 0;
    let exclusiveActive = false;
    const sharedWaiters = [];
    const exclusiveWaiters = [];

    async function readState() {
      try {
        const value = await storageArea.get([storageKey]);
        const state = value?.[storageKey];
        return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
      } catch (_) {
        return {};
      }
    }

    async function writeState(patch) {
      const current = await readState();
      const next = {
        ...current,
        ...patch,
        updatedAt: Date.now(),
      };
      await storageArea.set({ [storageKey]: next });
      return next;
    }

    async function findCandidates() {
      const tabs = await chromeApi.tabs.query({}).catch(() => []);
      return (Array.isArray(tabs) ? tabs : []).filter(isSellerTab);
    }

    function chooseCandidate(candidates, state) {
      const recordedId = Number(state?.tabId);
      return candidates.find((tab) => tab.id === recordedId)
        || candidates.find(isReadySellerTab)
        || candidates[0]
        || null;
    }

    async function adoptCandidate(candidate, reason) {
      await writeState({
        tabId: candidate.id,
        status: candidate.discarded === true ? 'discarded' : (candidate.status || 'loading'),
        leaseToken: '',
        leaseExpiresAt: 0,
      });
      logger('reuse', {
        reason,
        tabId: candidate.id,
        discarded: candidate.discarded === true,
      });

      if (candidate.discarded === true) {
        await navigate(() => chromeApi.tabs.reload(candidate.id));
      }
      const ready = await waitForReady(candidate.id).catch(() => null);
      if (ready?.id) {
        await writeState({
          tabId: ready.id,
          status: ready.status || 'complete',
          leaseToken: '',
          leaseExpiresAt: 0,
        });
      }
      return candidate.id;
    }

    async function waitForCreatingTab(leaseExpiresAt) {
      const deadline = Math.min(Number(leaseExpiresAt) || 0, Date.now() + 2_000);
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const state = await readState();
        const candidates = await findCandidates();
        const candidate = chooseCandidate(candidates, state);
        if (candidate) {
          return adoptCandidate(candidate, 'creation_lease_recovery');
        }
      }
      const error = new Error('Ozon Seller 标签页正在创建，请稍后重试');
      error.code = 'seller_tab_creating';
      throw error;
    }

    async function ensureTabInternal() {
      let state = await readState();
      let candidates = await findCandidates();
      let candidate = chooseCandidate(candidates, state);
      logger('scan', {
        candidateCount: candidates.length,
        recordedTabId: Number(state?.tabId) || null,
      });
      if (candidate) {
        return adoptCandidate(candidate, candidate.id === Number(state?.tabId) ? 'recorded' : 'existing');
      }

      if (Number(state?.leaseExpiresAt) > Date.now() && trim(state?.leaseToken)) {
        return waitForCreatingTab(state.leaseExpiresAt);
      }

      const leaseToken = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const leaseExpiresAt = Date.now() + createLeaseMs;
      await writeState({
        tabId: null,
        status: 'creating',
        leaseToken,
        leaseExpiresAt,
      });

      state = await readState();
      candidates = await findCandidates();
      candidate = chooseCandidate(candidates, state);
      if (candidate) {
        return adoptCandidate(candidate, 'pre_create_rescan');
      }
      if (state.leaseToken !== leaseToken) {
        return waitForCreatingTab(state.leaseExpiresAt);
      }

      const created = await navigate(() => chromeApi.tabs.create({ url: targetUrl, active: false })).catch(async (error) => {
        // 暂停导致未创建时释放租约，下一次正常访问可直接重试。
        await writeState({ status: 'create_failed', leaseToken: '', leaseExpiresAt: 0 });
        throw error;
      });
      if (!created?.id) {
        await writeState({ status: 'create_failed', leaseToken: '', leaseExpiresAt: 0 });
        throw new Error('Ozon Seller 后台标签页创建失败');
      }
      await writeState({
        tabId: created.id,
        status: created.status || 'created',
        leaseToken: '',
        leaseExpiresAt: 0,
      });
      logger('create', { tabId: created.id, candidateCount: 0 });
      await waitForReady(created.id).catch(() => null);
      return created.id;
    }

    function ensureTab() {
      if (ensurePromise) return ensurePromise;
      ensurePromise = ensureTabInternal().finally(() => {
        ensurePromise = null;
      });
      return ensurePromise;
    }

    async function reconcile() {
      const state = await readState();
      const candidates = await findCandidates();
      const candidate = chooseCandidate(candidates, state);
      if (!candidate) {
        if (state?.tabId) {
          await writeState({ tabId: null, status: 'missing', leaseToken: '', leaseExpiresAt: 0 });
        }
        return null;
      }
      await writeState({
        tabId: candidate.id,
        status: candidate.discarded === true ? 'discarded' : (candidate.status || 'loading'),
        leaseToken: '',
        leaseExpiresAt: 0,
      });
      logger('reconcile', { tabId: candidate.id, candidateCount: candidates.length });
      return candidate;
    }

    async function handleRemoved(tabId) {
      const state = await readState();
      if (Number(state?.tabId) !== Number(tabId)) return;
      await writeState({ tabId: null, status: 'removed', leaseToken: '', leaseExpiresAt: 0 });
    }

    function drainTaskWaiters() {
      if (exclusiveActive || sharedCount > 0) return;
      const exclusive = exclusiveWaiters.shift();
      if (exclusive) {
        exclusiveActive = true;
        exclusive();
        return;
      }
      while (sharedWaiters.length > 0 && exclusiveWaiters.length === 0) {
        const shared = sharedWaiters.shift();
        sharedCount += 1;
        shared();
      }
    }

    async function runShared(task) {
      if (exclusiveActive || exclusiveWaiters.length > 0) {
        await new Promise((resolve) => sharedWaiters.push(resolve));
      } else {
        sharedCount += 1;
      }
      try {
        return await task();
      } finally {
        sharedCount = Math.max(0, sharedCount - 1);
        drainTaskWaiters();
      }
    }

    async function runExclusive(task) {
      if (exclusiveActive || sharedCount > 0 || exclusiveWaiters.length > 0) {
        await new Promise((resolve) => exclusiveWaiters.push(resolve));
      } else {
        exclusiveActive = true;
      }
      try {
        return await task();
      } finally {
        exclusiveActive = false;
        drainTaskWaiters();
      }
    }

    return {
      ensureTab,
      reconcile,
      handleRemoved,
      findCandidates,
      runShared,
      runExclusive,
    };
  }

  return {
    createManager,
    isSellerTab,
    isSellerUrl,
  };
});
