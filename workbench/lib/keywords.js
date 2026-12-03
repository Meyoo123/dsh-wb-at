'use strict';

const MPSTATS_BASE = 'https://mpstats.io/api/analytics/v1/wb';
const TOP_N = 5;
const MAX_SEEDS = 3;
const REQUEST_TIMEOUT_MS = 45_000;
const STOP_WORDS = new Set(['для', 'или', 'без', 'этот', 'эта', 'при', 'чтобы', 'that', 'with', 'from', 'this']);

function normalizeKeywordSettings(raw) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const provider = String(obj.provider || '').trim().slice(0, 40).toLowerCase();
  const token = String(obj.token || '').trim().slice(0, 400);
  return {
    provider: provider === 'mpstats' ? 'mpstats' : '',
    token,
  };
}

function isoDaysAgo(days, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - Number(days));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function mpstatsWindow(now) {
  return { d1: isoDaysAgo(30, now), d2: isoDaysAgo(1, now) };
}

function normalizeSeeds(payload) {
  const raw = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const list = [];
  if (Array.isArray(raw.seeds)) list.push(...raw.seeds);
  if (raw.seed != null) list.push(raw.seed);
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const query = String(item == null ? '' : item).trim().slice(0, 80);
    const key = query.toLowerCase();
    if (!query || seen.has(key)) continue;
    seen.add(key);
    out.push(query);
    if (out.length >= MAX_SEEDS) break;
  }
  return out;
}

function coreTokens(text) {
  return String(text || '')
    .toLowerCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^0-9a-zа-яё]/gi, ''))
    .filter((word) => word.length >= 4 && !STOP_WORDS.has(word));
}

function seedSearchTerms(seed) {
  const full = String(seed || '').trim();
  if (!full) return [];
  const words = coreTokens(full).sort((a, b) => b.length - a.length);
  const out = [];
  const seen = new Set();
  for (const term of [full, ...words]) {
    const key = term.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(term);
  }
  return out;
}

function rowsOf(raw) {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [];
  if (Array.isArray(raw.queries)) return raw.queries;
  if (Array.isArray(raw.data)) return raw.data;
  if (Array.isArray(raw.words)) return raw.words;
  if (Array.isArray(raw.subjects)) return raw.subjects;
  if (Array.isArray(raw.items)) return raw.items;
  return [];
}

function pickSubjectId(raw, seed) {
  const rows = rowsOf(raw);
  const needle = String(seed || '').trim().toLowerCase();
  const named = needle
    ? rows.find((row) => String((row && (row.name || row.title)) || '').toLowerCase().includes(needle))
    : null;
  const hit = named || rows[0];
  const id = Number(hit && (hit.id || hit.subject_id || hit.path));
  return Number.isFinite(id) && id > 0 ? id : null;
}

function volumeOf(info) {
  if (info == null) return 0;
  if (typeof info === 'number') return Number.isFinite(info) ? info : 0;
  if (typeof info !== 'object') return 0;
  const n = Number(info.wb_count ?? info.count ?? info.frequency ?? info.volume ?? info.wbCount);
  return Number.isFinite(n) ? n : 0;
}

function queryOf(row, fallback = '') {
  if (typeof row === 'string') return row.trim();
  if (!row || typeof row !== 'object') return String(fallback || '').trim();
  return String(row.query || row.keyword || row.name || row.word || row.key || fallback || '').trim();
}

function parseKeywordItems(raw, limit = TOP_N) {
  const items = [];
  if (!raw || typeof raw !== 'object') return items;
  const words = raw.words && typeof raw.words === 'object' && !Array.isArray(raw.words) ? raw.words : null;
  if (words) {
    for (const [query, info] of Object.entries(words)) {
      const text = String(query || '').trim();
      if (text) items.push({ query: text, volume: volumeOf(info) });
    }
  }
  for (const row of rowsOf(raw)) {
    const query = queryOf(row);
    if (query) items.push({ query, volume: volumeOf(row) });
  }
  items.sort((a, b) => b.volume - a.volume);
  const seen = new Set();
  const out = [];
  const cap = Number(limit) > 0 ? Number(limit) : TOP_N;
  for (const item of items) {
    const key = item.query.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= cap) break;
  }
  return out;
}

function rankKeywordItems(items, seeds, limit = TOP_N) {
  const tokens = new Set();
  for (const seed of Array.isArray(seeds) ? seeds : []) {
    for (const token of coreTokens(seed)) tokens.add(token);
  }
  const scored = (Array.isArray(items) ? items : []).map((item) => {
    const query = String(item.query || '').toLowerCase();
    let hits = 0;
    for (const token of tokens) {
      if (query.includes(token)) hits += 1;
    }
    return { item, hits, volume: Number(item.volume) || 0 };
  });
  scored.sort((a, b) => b.hits - a.hits || b.volume - a.volume);
  const seen = new Set();
  const out = [];
  for (const row of scored) {
    const key = String(row.item.query || '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(row.item);
    if (out.length >= limit) break;
  }
  return out;
}

function MpstatsError(message, status) {
  const err = new Error(message);
  err.status = status || 0;
  return err;
}

function statusMessage(status) {
  if (status === 401) return 'MPSTATS Token 无效，请在调研设置里重填';
  if (status === 429) return 'MPSTATS 查询次数用完';
  if (status === 202) return 'MPSTATS 还在准备数据，请稍后再试';
  return `MPSTATS 请求失败（${status}）`;
}

async function mpstatsRequest(token, method, path, { query, body, http }) {
  const url = new URL(`${MPSTATS_BASE}/${path.replace(/^\//, '')}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value == null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  const init = {
    method,
    headers: {
      'X-Mpstats-TOKEN': token,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
  if (body !== undefined) init.body = JSON.stringify(body);
  let res;
  try {
    res = await http(url, init);
  } catch (err) {
    const timeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw MpstatsError(timeout ? 'MPSTATS 连接超时' : '连不上 MPSTATS', 0);
  }
  const status = Number(res && res.status) || 0;
  if (status === 202 || status === 401 || status === 429 || status < 200 || status >= 300) {
    throw MpstatsError(statusMessage(status), status);
  }
  if (typeof res.json === 'function') {
    try {
      return await res.json();
    } catch (_) {
      return null;
    }
  }
  return null;
}

async function findSubjectId(token, seed, http) {
  for (const term of seedSearchTerms(seed)) {
    const data = await mpstatsRequest(token, 'POST', 'subject/list', {
      body: {
        startRow: 0,
        endRow: 30,
        filterModel: {
          name: { filterType: 'text', type: 'contains', filter: term },
        },
        sortModel: [{ colId: 'revenue', sort: 'desc' }],
      },
      http,
    });
    const id = pickSubjectId(data, term);
    if (id) return id;
  }
  return null;
}

async function fetchSubjectKeywords(token, subjectId, http, now) {
  const { d1, d2 } = mpstatsWindow(now);
  const data = await mpstatsRequest(token, 'POST', 'subject/keywords', {
    query: { d1, d2, path: subjectId },
    body: {
      startRow: 0,
      endRow: 50,
      filterModel: {},
      sortModel: [{ colId: 'wb_count', sort: 'desc' }],
    },
    http,
  });
  return parseKeywordItems(data, 40);
}

async function researchKeywords(settings, payload = {}, http = globalThis.fetch) {
  const keywords = normalizeKeywordSettings(settings && settings.keywords);
  const configured = Boolean(keywords.provider && keywords.token);
  if (!configured) return { configured: false, items: [] };
  const seeds = normalizeSeeds(payload);
  if (!seeds.length) return { configured: true, items: [] };
  const fetchImpl = typeof http === 'function' ? http : globalThis.fetch;
  try {
    let items = [];
    for (const seed of seeds) {
      const subjectId = await findSubjectId(keywords.token, seed, fetchImpl);
      if (!subjectId) continue;
      items = rankKeywordItems(await fetchSubjectKeywords(keywords.token, subjectId, fetchImpl), [seed]);
      if (items.length) break;
    }
    return { configured: true, items };
  } catch (err) {
    const message = err && err.message ? String(err.message).slice(0, 120) : 'MPSTATS 暂时不可用';
    return { configured: true, items: [], error: message };
  }
}

module.exports = {
  MPSTATS_BASE,
  normalizeKeywordSettings,
  normalizeSeeds,
  seedSearchTerms,
  isoDaysAgo,
  parseKeywordItems,
  pickSubjectId,
  researchKeywords,
};
