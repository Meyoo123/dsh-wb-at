'use strict';

/**
 * AI 接入层。
 *
 * 密钥来源优先级：
 *   1. 环境变量（DEEPSEEK_API_KEY / OPENAI_API_KEY）
 *   2. DSH 已配置的凭据文件 ~/.dsh/.credentials.yaml（refs 段）
 *   3. 工作台设置里手填的 apiKey（data/db.json → settings.ai.apiKey）
 *
 * 文本模型走 DeepSeek 官方 OpenAI 兼容接口；图片模型留待 M3。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
const DEFAULT_TEXT_MODEL = process.env.DEEPSEEK_MODEL || 'deepseek-chat';

const CREDENTIALS_FILE = path.join(os.homedir(), '.dsh', '.credentials.yaml');

let cachedFileCredentials = null;
let cachedFileMtime = 0;

/** 从 DSH 的 .credentials.yaml 里读 refs 段（只做最小化解析，不引依赖）。 */
function readDshCredentials() {
  try {
    const stat = fs.statSync(CREDENTIALS_FILE);
    if (cachedFileCredentials && stat.mtimeMs === cachedFileMtime) return cachedFileCredentials;
    const raw = fs.readFileSync(CREDENTIALS_FILE, 'utf8');
    const refs = {};
    let inRefs = false;
    for (const line of raw.split(/\r?\n/)) {
      if (/^refs:\s*$/.test(line)) { inRefs = true; continue; }
      if (/^[A-Za-z_]+:\s*$/.test(line) && !/^\s/.test(line)) { inRefs = false; continue; }
      if (!inRefs) continue;
      const match = line.match(/^\s{2}([A-Za-z0-9_]+):\s*(.+?)\s*$/);
      if (match) refs[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
    cachedFileCredentials = refs;
    cachedFileMtime = stat.mtimeMs;
    return refs;
  } catch (_) {
    return {};
  }
}

/**
 * @param {{settings?: object}} [options]
 * @returns {{apiKey: string, source: string, baseUrl: string, model: string}}
 */
function resolveTextProvider(options = {}) {
  const settings = options.settings || {};
  const ai = settings.ai || {};

  if (ai.apiKey) {
    return {
      apiKey: String(ai.apiKey),
      source: 'settings',
      baseUrl: String(ai.baseUrl || DEEPSEEK_BASE_URL),
      model: String(ai.model || DEFAULT_TEXT_MODEL),
    };
  }

  for (const name of ['DEEPSEEK_API_KEY', 'DSH_DEEPSEEK_API_KEY']) {
    const value = process.env[name];
    if (value) {
      return { apiKey: value, source: `env:${name}`, baseUrl: DEEPSEEK_BASE_URL, model: DEFAULT_TEXT_MODEL };
    }
  }

  const refs = readDshCredentials();
  for (const name of ['DEEPSEEK_API_KEY', 'DSH_DEEPSEEK_API_KEY']) {
    if (refs[name]) {
      return { apiKey: refs[name], source: `dsh:${name}`, baseUrl: DEEPSEEK_BASE_URL, model: DEFAULT_TEXT_MODEL };
    }
  }

  return { apiKey: '', source: 'none', baseUrl: DEEPSEEK_BASE_URL, model: DEFAULT_TEXT_MODEL };
}

function aiStatus(settings) {
  const provider = resolveTextProvider({ settings });
  return {
    configured: Boolean(provider.apiKey),
    provider: 'deepseek',
    model: provider.model,
    key_source: provider.source,
    base_url: provider.baseUrl,
    image_provider: 'pending',
  };
}

class AiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code || 'ai_error';
    this.status = status || 502;
  }
}

async function chatCompletion(messages, options = {}) {
  const provider = resolveTextProvider({ settings: options.settings });
  if (!provider.apiKey) {
    throw new AiError('未找到可用的模型密钥：请在「设置」里填写，或在 ~/.dsh/.credentials.yaml 配置 DEEPSEEK_API_KEY', 'ai_not_configured', 400);
  }

  const body = {
    model: options.model || provider.model,
    messages,
    temperature: options.temperature ?? 0.7,
    max_tokens: options.maxTokens ?? 2400,
  };
  if (options.json) body.response_format = { type: 'json_object' };

  const timeoutMs = options.timeoutMs ?? 90000;
  let lastError = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${provider.baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await response.text();
      if (!response.ok) {
        const detail = text.slice(0, 400);
        if (response.status === 429 || response.status >= 500) {
          lastError = new AiError(`模型服务暂时不可用（${response.status}）`, 'ai_upstream_error', 502);
          await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)));
          continue;
        }
        throw new AiError(`模型调用失败（${response.status}）：${detail}`, 'ai_upstream_rejected', 502);
      }
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (_) {
        throw new AiError('模型返回内容不是合法 JSON 信封', 'ai_bad_response', 502);
      }
      const content = parsed?.choices?.[0]?.message?.content;
      if (!content) throw new AiError('模型返回内容为空', 'ai_empty_response', 502);
      return { content, usage: parsed.usage || null, model: parsed.model || body.model };
    } catch (error) {
      if (error instanceof AiError) {
        if (error.code === 'ai_upstream_error') { lastError = error; continue; }
        throw error;
      }
      if (error?.name === 'AbortError') {
        lastError = new AiError('模型调用超时', 'ai_timeout', 504);
        continue;
      }
      lastError = new AiError(`模型网络异常：${error.message}`, 'ai_network_error', 502);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError || new AiError('模型调用失败', 'ai_error', 502);
}

/** 让模型输出 JSON 并尽量容错解析。 */
async function chatJson(messages, options = {}) {
  const result = await chatCompletion(messages, { ...options, json: true });
  const raw = String(result.content || '').trim();
  try {
    return { data: JSON.parse(raw), usage: result.usage, model: result.model, raw };
  } catch (_) {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return { data: JSON.parse(raw.slice(start, end + 1)), usage: result.usage, model: result.model, raw };
      } catch (_) { /* 落到下面抛错 */ }
    }
    throw new AiError('模型输出无法解析为 JSON', 'ai_bad_json', 502);
  }
}

module.exports = { aiStatus, chatCompletion, chatJson, resolveTextProvider, AiError, DEFAULT_TEXT_MODEL };
