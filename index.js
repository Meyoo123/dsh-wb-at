/**
 * Host half of the goldminer-erp bundle; the Client module owns the rendering.
 * 宿主半做两件事：
 *   1) DSH 启动时如果本地工作台（127.0.0.1:3000）没在运行，就在后台把它拉起来；
 *   2) 注册同源路由 /plugins/goldminer-erp/ai，让加工页用 DSH 已配置的模型写俄文文案和套图提示词。
 */
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MAIN_LEAD, buildImagePromptSystem, resolveRecipe } from './prompts/product-commerce-visual.js'
import { TITLE_MAX, buildTitleSystem, buildTitleUser, parseKeywordSeeds, parseTitleReply } from './prompts/title-ru.js'

const HEALTH_URL = 'http://127.0.0.1:3000/api/health'
const WORKBENCH_ORIGIN = 'http://127.0.0.1:3000'
const AI_ROUTE = '/plugins/goldminer-erp/ai'
const AI_BODY_MAX = 256 * 1024
const AI_TIMEOUT_MS = 180_000
const IMAGE_FETCH_MAX = 800 * 1024
const REASONING_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

function workbenchAlive() {
  return new Promise(resolve => {
    const req = http.get(HEALTH_URL, { timeout: 1500 }, res => {
      res.resume()
      resolve(res.statusCode === 200)
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(false))
  })
}

// 安装到 node_modules 时工作台在插件目录里；本机开发时它在上一级目录，那边有正在用的数据
function workbenchDir() {
  const here = path.dirname(fs.realpathSync(fileURLToPath(import.meta.url)))
  const bundled = path.join(here, 'workbench')
  const sibling = path.resolve(here, '..', 'workbench')
  if (fs.existsSync(path.join(sibling, 'server.js'))) return sibling
  if (fs.existsSync(path.join(bundled, 'server.js'))) return bundled
  return bundled
}

function nodeCommands() {
  const own = process.execPath
  const list = /^node(\.exe)?$/i.test(path.basename(own)) ? [own] : []
  list.push('node')
  if (process.platform === 'win32') list.push(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs', 'node.exe'))
  return list
}

function launch(commands, entry, dir, logFile) {
  const [command, ...rest] = commands
  if (!command) return
  const log = fs.openSync(logFile, 'a')
  // 独立进程：DSH 关闭后工作台继续运行，Chrome 插件任何时候采集都能送达
  const child = spawn(command, [entry], {
    cwd: dir, detached: true, stdio: ['ignore', log, log], windowsHide: true,
  })
  fs.closeSync(log)
  child.on('error', () => launch(rest, entry, dir, logFile))
  child.unref()
}

async function ensureWorkbench() {
  if (await workbenchAlive()) return
  const dir = workbenchDir()
  const entry = path.join(dir, 'server.js')
  if (!fs.existsSync(entry)) return
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
  launch(nodeCommands(), entry, dir, path.join(dir, 'data', 'server.log'))
}

/* ------------------------------------------------------------------ */
/* AI 路由                                                             */
/* ------------------------------------------------------------------ */

class AiError extends Error {
  constructor(message, status = 500) {
    super(message)
    this.status = status
  }
}

function sameOrigin(req) {
  const origin = req.headers.origin
  const host = req.headers.host
  return origin === undefined || host === undefined || origin === `http://${host}` || origin === `https://${host}`
}

function sendJson(res, status, value) {
  if (res.headersSent || res.writableEnded || res.destroyed) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

async function readBody(req) {
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    bytes += buffer.byteLength
    if (bytes > AI_BODY_MAX) throw new AiError('请求内容过大', 413)
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function text(value, max = 4000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function routeOf(value) {
  if (!value || typeof value !== 'object') return undefined
  const provider = text(value.provider, 200)
  const model = text(value.model, 200)
  return provider && model ? { provider, model } : undefined
}

async function listModels(llm) {
  const providers = typeof llm.listProviders === 'function' ? llm.listProviders() : []
  const groups = await Promise.all(providers.map(async provider => {
    try {
      const models = await llm.listModels(provider.id)
      return models.map(model => ({ provider: provider.id, provider_name: provider.name, model: model.id, name: model.name || model.id }))
    } catch {
      return []
    }
  }))
  return groups.flat()
}

const FLASH_MODEL_IDS = ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']
const FLASH_WIRE_MODEL = 'deepseek-flash'
const DEEPSEEK_KEY_REF = 'DEEPSEEK_API_KEY'
const DEEPSEEK_API_ORIGIN = 'https://api.deepseek.com'

function preferFlashRoute(models) {
  const list = Array.isArray(models) ? models : []
  for (const id of FLASH_MODEL_IDS) {
    const hit = list.find(item => item.model === id)
    if (hit) return { provider: hit.provider, model: hit.model }
  }
  const fuzzy = list.find(item => /flash/i.test(item.model || '') || /flash/i.test(item.name || ''))
  return fuzzy ? { provider: fuzzy.provider, model: fuzzy.model } : undefined
}

async function resolveRoute(ctx, llm, requested) {
  if (requested) return requested
  const models = await listModels(llm)
  const flash = preferFlashRoute(models)
  if (flash) return flash
  const selection = ctx.get('agentDefaultModel')?.currentSelection?.()
  const fallback = routeOf(selection)
  if (fallback) return fallback
  const [first] = models
  if (first) return { provider: first.provider, model: first.model }
  throw new AiError('DSH 里还没有可用的模型，请先在设置里配置模型', 503)
}

async function lowestEffort(llm, route) {
  if (typeof llm.resolveModelInfo !== 'function') return undefined
  const info = await Promise.resolve(llm.resolveModelInfo(route.provider, route.model)).catch(() => undefined)
  const ids = (info?.reasoning?.efforts || []).map(entry => entry?.id).filter(id => typeof id === 'string')
  return ids.filter(id => REASONING_ORDER.includes(id)).sort((a, b) => REASONING_ORDER.indexOf(a) - REASONING_ORDER.indexOf(b))[0]
}

function isFlashRoute(route) {
  const id = String(route?.model || '')
  return FLASH_MODEL_IDS.includes(id) || /deepseek[-_]?.*flash/i.test(id)
}

async function modelAcceptsImages(llm, route) {
  if (isFlashRoute(route)) return true
  if (!llm || typeof llm.resolveModelInfo !== 'function') return false
  const info = await Promise.resolve(llm.resolveModelInfo(route.provider, route.model)).catch(() => undefined)
  return Boolean(info?.inputModalities && info.inputModalities.includes('image'))
}

function postJson(urlString, { headers = {}, body, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let url
    try {
      url = new URL(urlString)
    } catch {
      return reject(new AiError('DeepSeek 接口地址无效', 502))
    }
    const payload = Buffer.from(JSON.stringify(body))
    const transport = url.protocol === 'http:' ? http : https
    const req = transport.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || (url.protocol === 'http:' ? 80 : 443),
      path: `${url.pathname}${url.search}`,
      method: 'POST',
      headers: {
        ...headers,
        'content-type': 'application/json',
        'content-length': payload.length,
      },
    }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8')
        let parsed = null
        try { parsed = JSON.parse(raw) } catch { parsed = null }
        resolve({ status: res.statusCode || 0, parsed, raw })
      })
    })
    req.setTimeout(timeoutMs || AI_TIMEOUT_MS, () => {
      req.destroy()
      reject(new AiError(`模型 ${Math.round(AI_TIMEOUT_MS / 1000)} 秒内没有答完，请重试`, 504))
    })
    req.on('error', error => reject(error))
    req.write(payload)
    req.end()
  })
}

function readCtx(ctx, key) {
  try {
    return ctx?.get?.(key)
  } catch {
    return undefined
  }
}

async function resolveDeepSeekKey(ctx) {
  const credentials = readCtx(ctx, 'credentials')
  if (credentials && typeof credentials.resolve === 'function') {
    const hit = await Promise.resolve(credentials.resolve(DEEPSEEK_KEY_REF)).catch(() => undefined)
    const value = String(hit?.value || '').trim()
    if (value) return value
  }
  const env = String(process.env.DEEPSEEK_API_KEY || '').trim()
  if (env) return env
  throw new AiError('DSH 里没有 DeepSeek API Key，请先在设置里填好', 503)
}

async function completeFlashVision(ctx, route, system, user, images, maxTokens) {
  const key = await resolveDeepSeekKey(ctx)
  const content = [{ type: 'text', text: user }]
  for (const image of Array.isArray(images) ? images : []) {
    if (!image || !image.data) continue
    content.push({
      type: 'image_url',
      image_url: { url: `data:${image.mimeType || 'image/jpeg'};base64,${image.data}`, detail: 'high' },
    })
  }
  const origin = String(process.env.DEEPSEEK_BASE_URL || DEEPSEEK_API_ORIGIN).replace(/\/$/, '')
  const injected = readCtx(ctx, 'flashVisionPost')
  const post = typeof injected === 'function' ? injected : postJson
  const result = await post(`${origin}/chat/completions`, {
    headers: { authorization: `Bearer ${key}` },
    timeoutMs: AI_TIMEOUT_MS,
    body: {
      model: FLASH_WIRE_MODEL,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content },
      ],
      max_tokens: maxTokens,
      thinking: { type: 'disabled' },
    },
  })
  if (result.status === 401 || result.status === 403) throw new AiError('DeepSeek Key 无效，请到 DSH 设置里重填', 401)
  if (result.status >= 400) {
    const fallback = (Array.isArray(images) && images.length) ? `DeepSeek 看图失败（${result.status}）` : `DeepSeek 调用失败（${result.status}）`
    const message = text(result.parsed?.error?.message, 300) || fallback
    throw new AiError(message, 502)
  }
  const raw = result.parsed?.choices?.[0]?.message?.content
  const output = Array.isArray(raw)
    ? raw.filter(part => part && part.type === 'text').map(part => part.text).join('')
    : String(raw || '')
  const trimmed = output.trim()
  if (!trimmed) throw new AiError('模型没有返回内容', 502)
  return trimmed
}

function isImageTransportError(error) {
  const message = String(error?.message || error?.failure?.message || '')
  return /transport failed|does not support image|unsupported.*image|invalid.*content|vision|multimodal/i.test(message)
}

function wrapAiError(error, { images = true } = {}) {
  if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
    return new AiError(`模型 ${Math.round(AI_TIMEOUT_MS / 1000)} 秒内没有答完，请重试`, 504)
  }
  if (error instanceof AiError && error.status === 504) return error
  if (images && isImageTransportError(error)) {
    return new AiError('当前模型看不了参考图或连不上。请换一个能看图的模型，或直接再点一次「规划提示词」', 502)
  }
  if (error instanceof AiError) return error
  return new AiError(String(error?.message || '').trim() || '模型调用失败', 502)
}

function mimeFromName(name, header) {
  const raw = String(header || '').split(';')[0].trim().toLowerCase()
  if (raw.startsWith('image/')) return raw
  const lower = String(name || '').toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  return 'image/jpeg'
}

function fetchWorkbenchImage(src) {
  return new Promise(resolve => {
    const path = String(src || '')
    if (!path.startsWith('/files/')) return resolve(null)
    let url
    try {
      url = new URL(path, WORKBENCH_ORIGIN)
    } catch {
      return resolve(null)
    }
    const req = http.get(url, { timeout: 12000 }, res => {
      if (res.statusCode !== 200) {
        res.resume()
        return resolve(null)
      }
      const chunks = []
      let size = 0
      res.on('data', chunk => {
        size += chunk.length
        if (size > IMAGE_FETCH_MAX) {
          req.destroy()
          return resolve(null)
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        resolve({
          mimeType: mimeFromName(url.pathname, res.headers['content-type']),
          data: Buffer.concat(chunks).toString('base64'),
        })
      })
    })
    req.on('timeout', () => { req.destroy(); resolve(null) })
    req.on('error', () => resolve(null))
  })
}

async function loadRefImages(refs) {
  const list = (Array.isArray(refs) ? refs : []).slice(0, 2)
  const images = []
  for (const ref of list) {
    const image = await fetchWorkbenchImage(ref?.src)
    if (image) images.push(image)
  }
  return images
}

function imageContentPart(image) {
  return { type: 'image', image: `data:${image.mimeType};base64,${image.data}` }
}

async function streamComplete(llm, route, system, user, maxTokens, images, effort) {
  const content = [{ type: 'text', text: user }]
  for (const image of Array.isArray(images) ? images : []) {
    if (image && image.data) content.push(imageContentPart(image))
  }
  const message = {
    id: crypto.randomUUID(),
    role: 'user',
    content,
    source: { kind: 'plugin', plugin: 'goldminer-erp' },
  }
  const parts = new Map()
  let finish
  try {
    for await (const chunk of llm.stream({
      provider: route.provider,
      model: route.model,
      messages: [message],
      system,
      maxTokens,
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
      ...(effort === undefined ? {} : { reasoningEffort: effort }),
    })) {
      if (chunk.type === 'text-delta') {
        const part = parts.get(chunk.index) || { text: '', done: false }
        if (!part.done) part.text += chunk.text
        parts.set(chunk.index, part)
      } else if (chunk.type === 'block-end' && chunk.block?.type === 'text') {
        parts.set(chunk.index, { text: chunk.block.text, done: true })
      } else if (chunk.type === 'finish') {
        finish = chunk.reason
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      throw new AiError(`模型 ${Math.round(AI_TIMEOUT_MS / 1000)} 秒内没有答完，请重试`, 504)
    }
    throw error
  }
  if (finish && (finish.kind === 'error' || finish.kind === 'aborted')) {
    throw new AiError(finish.failure?.message || '模型调用失败', 502)
  }
  const output = [...parts.keys()].sort((a, b) => a - b).map(key => parts.get(key).text).join('').trim()
  if (!output) throw new AiError(finish?.kind === 'max-tokens' ? '模型输出被截断，请重试' : '模型没有返回内容', 502)
  return output
}

/** 一次模型调用，按块拼回纯文本（与宿主 BlockAssembler 同样的规则：块结束时以完整块为准）。 */
async function complete(ctx, route, system, user, maxTokens, images = []) {
  const llm = ctx.get('llm')
  if (!llm || typeof llm.stream !== 'function') throw new AiError('当前 DSH 没有可用的模型服务', 503)
  const effort = await lowestEffort(llm, route)
  const vision = await modelAcceptsImages(llm, route)
  const attached = vision ? (Array.isArray(images) ? images.filter(image => image && image.data) : []) : []
  if (isFlashRoute(route)) {
    try {
      return await completeFlashVision(ctx, route, system, user, attached, maxTokens)
    } catch (error) {
      if (!attached.length) throw wrapAiError(error, { images: false })
      try {
        return await streamComplete(llm, route, system, user, maxTokens, [], effort)
      } catch {
        throw wrapAiError(error, { images: true })
      }
    }
  }
  try {
    return await streamComplete(llm, route, system, user, maxTokens, attached, effort)
  } catch (error) {
    if (attached.length && isImageTransportError(error)) {
      try {
        return await streamComplete(llm, route, system, user, maxTokens, [], effort)
      } catch (retryError) {
        throw wrapAiError(retryError, { images: true })
      }
    }
    throw wrapAiError(error, { images: attached.length > 0 })
  }
}

function productFacts(input) {
  const lines = []
  const title = text(input.source_title, 400)
  if (title) lines.push(`1688 原标题：${title}`)
  const attributes = input.attributes && typeof input.attributes === 'object' ? Object.entries(input.attributes).slice(0, 60) : []
  if (attributes.length) lines.push(`商品属性：\n${attributes.map(([key, value]) => `- ${key}: ${String(value).slice(0, 200)}`).join('\n')}`)
  const skus = Array.isArray(input.skus) ? input.skus.slice(0, 30) : []
  if (skus.length) lines.push(`规格：${skus.map(sku => text(sku?.name, 80)).filter(Boolean).join('；')}`)
  const ru = text(input.title_ru, 200)
  if (ru) lines.push(`已定的俄文标题：${ru}`)
  const desc = text(input.description_ru, 2000)
  if (desc) lines.push(`已定的俄文详情：\n${desc}`)
  return lines.join('\n')
}

function productRefHint(input, options = {}) {
  const refs = (Array.isArray(input.product_refs) ? input.product_refs : [])
    .map(ref => ({ name: text(ref?.name, 80), from: text(ref?.from, 20) }))
    .filter(ref => ref.name)
    .slice(0, 2)
  const fromLabel = { main: '主图', sku: '规格图', detail: '详情图' }
  const isMain = Boolean(options.isMain)
  if (!refs.length) return '本图还没有选定商品实拍。规划时仍须按采集商品写外形，不要编造另一件货。'
  const labeled = refs.map(ref => `${ref.name}（${fromLabel[ref.from] || '实拍'}）`).join('；')
  if (isMain) {
    return [
      `本图只有这一张商品实拍：${labeled}。外形、颜色、打开或佩戴方式以此为准，禁止混用其他角度或编造另一件货。`,
      '规划时看不到像素；出图时这张图会直接送给生图模型。主图不要根据文件名编构图，版式跟参考主图走。',
    ].join('\n')
  }
  const attached = Boolean(options.attached)
  return [
    refs.length === 1
      ? `本图参考实拍：${labeled}。外形、颜色、打开或佩戴方式以此为准，禁止编造另一件货。`
      : `本图参考实拍共 ${refs.length} 张：${labeled}。外形、颜色、打开或佩戴方式以此为准，禁止编造另一件货。`,
    attached
      ? '下面会附上参考图。请把图上已有的中文或英文说明尽量逐条译成俄文 text_ru，一条一行，不要删成一句。读不到字就按画面写一句，不要从商品详情另编。prompt 重新设计文字和色块的排版，不要照抄原排版；商品外形和拍摄角度用实拍。'
      : '当前模型看不了参考图像素。请根据文件名和采集商品事实，把参考图上能判断出的说明尽量逐条译成俄文 text_ru，一条一行。不要从商品详情另编。prompt 重新设计文字和色块的排版；商品外形按采集事实写。',
  ].join('\n')
}

function brandList(input) {
  return (Array.isArray(input.brand_words) ? input.brand_words : []).map(word => text(word, 60)).filter(Boolean).slice(0, 200)
}

function stripBrands(value, brands) {
  let result = value
  for (const brand of brands) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    result = result.replace(new RegExp(escaped, 'gi'), ' ')
  }
  return result.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim()
}

function cleanLine(value) {
  const line = value.split(/\r?\n/).map(item => item.trim()).find(Boolean) || ''
  return line.replace(/^(标题|title|название)\s*[:：]\s*/i, '').replace(/^["'«“]+|["'»”]+$/g, '').trim()
}

function parseJsonReply(raw, open, close, label) {
  const start = raw.indexOf(open)
  const end = raw.lastIndexOf(close)
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    throw new AiError(`模型返回的${label}格式不对，请重试`, 502)
  }
}

function listingFacts(input) {
  return [
    productFacts(input),
    text(input.description_ru, 3000) ? `俄文详情：\n${text(input.description_ru, 3000)}` : '',
  ].filter(Boolean).join('\n')
}

function charcText(value) {
  if (Array.isArray(value)) return value.map(item => String(item ?? '').trim()).filter(Boolean).join('; ').slice(0, 500)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return typeof value === 'string' ? value.trim().slice(0, 500) : ''
}

async function translateDescription(ctx, route, input, brands) {
  const system = [
    '你是翻译，把 1688 商品信息译成通顺的俄语草稿，给后续撰写详情用。',
    '要求：只输出俄语纯文本，2～6 句，不要 Markdown、列表符号、HTML。',
    '不要写成 Wildberries 详情结构（不要卖点条目、不要 Характеристики）。',
    '去掉品牌名、商标、中文；不承诺功效，不用 лучший、№1。',
    brands.length ? `以下词视为品牌，绝不能出现：${brands.join('、')}` : '',
  ].filter(Boolean).join('\n')
  const raw = await complete(ctx, route, system, `${productFacts(input)}\n\n请输出俄语翻译草稿。`, 4000)
  return stripBrands(raw.replace(/^```[a-z]*\n?|```$/gim, '').replace(/\*\*/g, '').trim(), brands)
}

const TASKS = {
  async title_ru(ctx, route, input) {
    const brands = brandList(input)
    const keywords = Array.isArray(input.keywords) ? input.keywords : []
    const facts = productFacts(input)
    const write = async (current) => {
      const raw = await complete(ctx, route, buildTitleSystem(brands), buildTitleUser(facts, { current, keywords }), 4000)
      const parsed = parseTitleReply(raw)
      return { text: stripBrands(parsed.ru || cleanLine(raw), brands).trim(), zh: parsed.zh }
    }
    let result = await write(text(input.current, 200))
    if (result.text.length > TITLE_MAX) result = await write(result.text)
    if (result.text.length > TITLE_MAX) {
      throw new AiError(`俄文标题仍有 ${result.text.length} 个字符，超过 ${TITLE_MAX}，没有写入`, 502)
    }
    return result
  },

  async keyword_zh(ctx, route, input) {
    const queries = (Array.isArray(input.queries) ? input.queries : [])
      .map(item => String(item || '').trim())
      .filter(Boolean)
      .slice(0, 5)
    if (!queries.length) return { items: [] }
    const system = [
      '你把 Wildberries 俄语搜索词译成给中国业务员看的短中文。',
      '只输出 JSON 数组，不要 Markdown。元素：{"query":"原文","zh":"中文"}。',
      'zh 用 4～12 个字的名词短语，如「车内氛围灯」「LED灯带」，不要句子、拼音或俄文。',
    ].join('\n')
    const user = `${queries.map((query, index) => `${index + 1}. ${query}`).join('\n')}\n\n请输出 JSON 数组。`
    const raw = await complete(ctx, route, system, user, 800)
    const parsed = parseJsonReply(raw, '[', ']', '关键词中文')
    const rows = Array.isArray(parsed) ? parsed : []
    const byQuery = new Map()
    for (const row of rows) {
      const query = String(row && row.query ? row.query : '').trim()
      const zh = String(row && row.zh ? row.zh : '').trim().slice(0, 20)
      if (query && zh) byQuery.set(query, zh)
    }
    return {
      items: queries.map((query, index) => ({
        query,
        zh: byQuery.get(query) || String(rows[index] && rows[index].zh ? rows[index].zh : '').trim().slice(0, 20),
      })),
    }
  },

  async title_seed(ctx, route, input) {
    const system = [
      '你从 1688 商品信息抽出买家会在 Wildberries 搜索的俄语种子词。',
      '只输出 1～3 个俄语名词或短词组，用逗号分隔，不要解释、序号或中文。',
      '必须是类目或用途词（如 органайзер, для кухни），不要品牌、型号、夸大词。',
    ].join('\n')
    const raw = await complete(ctx, route, system, `${productFacts(input)}\n\n请输出俄语种子词。`, 800)
    const seeds = parseKeywordSeeds(raw)
    return { seeds, text: seeds.join(', ') }
  },

  async description_ru(ctx, route, input) {
    const brands = brandList(input)
    const draft = await translateDescription(ctx, route, input, brands)
    const system = [
      '你是 Wildberries 俄罗斯站的资深文案，负责写俄文商品详情（описание）。',
      '要求：',
      '1. 只输出俄文正文，纯文本，不要 Markdown、表情符号、HTML、链接或联系方式。',
      '2. 结构：开头 2~3 句概括商品是什么、适合谁、解决什么问题；然后 4~6 条卖点，每条以「• 」开头一行一条；',
      '   最后一段「Характеристики:」，逐行列出 材质、尺寸、重量、颜色、配件/包装内容 等能从资料确认的参数（资料里没有的不要编）。',
      '3. 1000~2000 个字符，语气专业可信，自然融入买家常搜的关键词，不要堆砌。',
      '4. 去掉一切品牌名、商标、店铺名和中文；不承诺医疗功效，不用 "лучший"、"№1" 等夸大词。',
      brands.length ? `5. 以下词视为品牌，绝不能出现：${brands.join('、')}` : '',
    ].filter(Boolean).join('\n')
    const current = text(input.current, 5000)
    const user = [
      productFacts(input),
      draft ? `先根据资料译出的俄语草稿（撰写时以商品事实为准，吸收其中正确信息）：\n${draft}` : '',
      current ? `当前俄文详情（可吸收其中正确参数，但必须按详情结构重写完整一版，不要只润色）：\n${current}` : '',
      '请输出完整俄文详情。',
    ].filter(Boolean).join('\n\n')
    const raw = await complete(ctx, route, system, user, 8000)
    return { text: stripBrands(raw.replace(/^```[a-z]*\n?|```$/gim, '').replace(/\*\*/g, '').trim(), brands) }
  },

  async description_polish(ctx, route, input) {
    const brands = brandList(input)
    const current = text(input.current, 5000)
    if (!current) throw new AiError('先撰写一版再润色', 400)
    const system = [
      '你是 Wildberries 俄罗斯站的文案编辑，负责润色已有俄文商品详情。',
      '要求：',
      '1. 只输出润色后的俄文正文，纯文本，不要 Markdown、解释。',
      '2. 保留原文中正确的参数、尺寸、材质和卖点，不要编造新参数。',
      '3. 改通顺、去空话和重复，结构保持：概述 + 「• 」卖点 + Характеристики。',
      '4. 1000~2000 个字符；去掉品牌、中文；不用 лучший、№1。',
      brands.length ? `5. 以下词视为品牌，绝不能出现：${brands.join('、')}` : '',
    ].filter(Boolean).join('\n')
    const user = `${productFacts(input)}\n\n待润色正文：\n${current}\n\n请输出润色后的俄文详情。`
    const raw = await complete(ctx, route, system, user, 8000)
    return { text: stripBrands(raw.replace(/^```[a-z]*\n?|```$/gim, '').replace(/\*\*/g, '').trim(), brands) }
  },

  async image_prompts(ctx, route, input) {
    const slots = (Array.isArray(input.slots) ? input.slots : []).slice(0, 12).map(slot => ({
      key: text(slot?.key, 40), kind: text(slot?.kind, 20), label: text(slot?.label, 30),
    })).filter(slot => slot.key)
    if (!slots.length) throw new AiError('没有需要生成提示词的图位', 400)
    const isMainPlan = slots.some(slot => slot.kind === 'main')
    const system = buildImagePromptSystem(slots, { mainLead: MAIN_LEAD, copyFromRef: !isMainPlan })
    const style = isMainPlan ? text(input.style_prompt, 2000) : ''
    const refSlot = Number(input.ref_slot)
    const refHint = isMainPlan && Number.isInteger(refSlot) && refSlot >= 1 && refSlot <= 3
      ? `加工页已选参考主图第 ${refSlot} 张。主图不要根据想象写版式，出图时会把这张参考图直接送给生图模型。`
      : ''
    const single = slots.length === 1 || input.single_slot === true
    const vision = await modelAcceptsImages(ctx.get('llm'), route)
    const images = !isMainPlan && vision ? await loadRefImages(input.product_refs) : []
    const user = [
      productFacts(input),
      isMainPlan && style ? `风格要求（主图版式跟参考主图走，不要另写一套构图；其他图位只约束整套气质）：${style}` : '',
      isMainPlan
        ? '画面文案必须摘自已定俄文标题和详情，不要另编。主图 text_ru 必须是两行：大标题\\n小标题。'
        : '不要使用套图风格词。画面文案只翻译参考图上的中文或英文，实拍上的说明尽量逐条保留。不要从已定标题和详情另编。',
      isMainPlan
        ? (input.has_main_ref
          ? `当前风格已上传参考主图。主图的 prompt 必须写明白：${MAIN_LEAD}`
          : `当前风格还没有参考主图。主图的 prompt 仍要写明白：${MAIN_LEAD}`)
        : 'prompt 重新设计文字和色块的排版，不要照抄实拍原来的中文排版。商品外形和拍摄角度必须跟实拍。',
      refHint,
      productRefHint(input, { isMain: isMainPlan, attached: images.length > 0 }),
      single ? '只需规划下面这一个图位，JSON 数组也只输出这一项，不要顺带规划其他图位。' : '',
      `图位：\n${slots.map(slot => `- key=${slot.key} kind=${slot.kind} label=${slot.label} 配方=${resolveRecipe(slot.kind)}`).join('\n')}`,
    ].filter(Boolean).join('\n\n')
    const raw = await complete(ctx, route, system, user, 8000, images)
    const start = raw.indexOf('[')
    const end = raw.lastIndexOf(']')
    let parsed
    try {
      parsed = JSON.parse(raw.slice(start, end + 1))
    } catch {
      throw new AiError('模型返回的提示词格式不对，请重试', 502)
    }
    const byKey = new Map((Array.isArray(parsed) ? parsed : []).map(item => [text(item?.key, 40), item]))
    return {
      items: slots.map(slot => {
        const item = byKey.get(slot.key) || {}
        let prompt = text(item.prompt, 4000)
        if (slot.kind === 'main') {
          if (!prompt) prompt = MAIN_LEAD
          else if (!/采集实拍|不得变形|不要失真/.test(prompt)) prompt = `${MAIN_LEAD}${prompt}`.slice(0, 4000)
        }
        return { key: slot.key, text_ru: text(item.text_ru, 1200), prompt, recipe_id: resolveRecipe(slot.kind) }
      }),
    }
  },

  /** WB 类目第一步：从几十个大类里挑最可能的 3 个，再按大类取细类给 wb_subject。 */
  async wb_parents(ctx, route, input) {
    const parents = (Array.isArray(input.parents) ? input.parents : []).slice(0, 400)
      .map(item => ({ id: Number(item?.id), name: text(item?.name, 120) })).filter(item => item.id > 0 && item.name)
    if (!parents.length) throw new AiError('没有 WB 大类可选', 400)
    const system = [
      '你是 Wildberries 俄罗斯站的上架专员，要给商品选 WB 类目。现在先选大类（родительская категория）。',
      '从给出的大类里挑最可能包含这个商品的 1~3 个，最有把握的排第一。',
      '只输出 JSON 数组，内容是大类 id：[123,456]',
    ].join('\n')
    const user = `${productFacts(input)}\n\nWB 大类（id: 名称）：\n${parents.map(item => `${item.id}: ${item.name}`).join('\n')}`
    const parsed = parseJsonReply(await complete(ctx, route, system, user, 2000), '[', ']', '大类')
    const known = new Set(parents.map(item => item.id))
    const ids = (Array.isArray(parsed) ? parsed : []).map(Number).filter(id => known.has(id))
    return { ids: [...new Set(ids)].slice(0, 3) }
  },

  async wb_subject(ctx, route, input) {
    const subjects = (Array.isArray(input.subjects) ? input.subjects : []).slice(0, 1500)
      .map(item => ({ id: Number(item?.id), name: text(item?.name, 120), parent: text(item?.parent_name, 120) }))
      .filter(item => item.id > 0 && item.name)
    if (!subjects.length) throw new AiError('没有 WB 类目可选', 400)
    const system = [
      '你是 Wildberries 俄罗斯站的上架专员，要给商品选最准确的 WB 类目（предмет）。',
      '类目决定买家搜索和必填特征，必须选「这个商品本身是什么」，不要选配件、套装或用途相近的别的东西。',
      '从给出的类目里挑最合适的 3 个，最合适的排第一；reason 用中文一句话说明理由（20 字以内）。',
      '只输出 JSON：{"items":[{"id":123,"reason":"..."}]}',
    ].join('\n')
    const user = `${productFacts(input)}\n\n可选 WB 类目（id: 类目 / 所属大类）：\n${subjects.map(item => `${item.id}: ${item.name} / ${item.parent}`).join('\n')}`
    const parsed = parseJsonReply(await complete(ctx, route, system, user, 3000), '{', '}', '类目')
    const byId = new Map(subjects.map(item => [item.id, item]))
    const seen = new Set()
    const items = []
    for (const item of Array.isArray(parsed?.items) ? parsed.items : []) {
      const id = Number(item?.id)
      if (!byId.has(id) || seen.has(id)) continue
      seen.add(id)
      items.push({ id, name: byId.get(id).name, parent_name: byId.get(id).parent, reason: text(item?.reason, 120) })
    }
    return { items: items.slice(0, 3) }
  },

  /** 按类目特征表填值：共用特征放 common，isVariable 的（颜色等）按规格分别放 variants。 */
  async wb_charcs(ctx, route, input) {
    const charcs = (Array.isArray(input.charcs) ? input.charcs : []).slice(0, 200).map(item => ({
      id: Number(item?.id),
      name: text(item?.name, 120),
      required: Boolean(item?.required),
      number: Boolean(item?.number),
      max: Number(item?.max) || 0,
      unit: text(item?.unit, 30),
      variable: Boolean(item?.variable),
      options: Array.isArray(item?.options) ? item.options.slice(0, 400).map(option => text(String(option ?? ''), 120)).filter(Boolean) : null,
    })).filter(item => item.id > 0 && item.name)
    if (!charcs.length) throw new AiError('这个类目没有要填的特征', 400)
    const skus = (Array.isArray(input.skus) ? input.skus : []).slice(0, 30).map((sku, index) => ({ index, name: text(sku?.name, 120) }))
    const hasVariable = charcs.some(item => item.variable) && skus.length > 1
    const system = [
      '你是 Wildberries 俄罗斯站的上架专员，要根据商品资料填写 WB 类目特征（характеристики）。',
      '规则：',
      '1. 值一律用俄语；数字特征（number=true）只写数字，不带单位（单位见 unit，按 unit 换算）。',
      '2. 有 options 的只能从 options 里原样挑；多个值用 "; " 分隔，个数不超过 max（max=0 表示不限）。没给 options 但叫「Цвет」「Страна производства」这类的，用 WB 最常见的俄语写法（如 "черный"、"Китай"）。',
      '3. 资料推断不出来的非必填特征不要输出；必填（required=true）特征尽量给出合理值，例如 1688 货源的产地填 Китай。',
      '4. 不要编造认证编号、品牌、型号、条码这类资料里没有的信息。',
      hasVariable
        ? '5. variable=true 的特征（如颜色）每个规格单独填，放进 variants；其余特征放进 common。不同规格的 variable 特征值要能区分开。'
        : '5. 所有特征都放进 common，variants 输出空数组。',
      '只输出 JSON：{"common":{"特征id":"值"},"variants":[{"index":0,"values":{"特征id":"值"}}]}',
    ].join('\n')
    const describe = item => {
      const flags = [item.required ? 'required=true' : '', item.number ? 'number=true' : '', item.unit ? `unit=${item.unit}` : '',
        item.max ? `max=${item.max}` : '', item.variable ? 'variable=true' : ''].filter(Boolean).join(' ')
      return `- id=${item.id} ${item.name}${flags ? ` (${flags})` : ''}${item.options ? `\n  options: ${item.options.join(' | ')}` : ''}`
    }
    const user = [
      listingFacts(input),
      `WB 类目：${text(input.subject_name, 200)}`,
      skus.length ? `规格（index: 名称）：\n${skus.map(sku => `${sku.index}: ${sku.name}`).join('\n')}` : '',
      `要填的特征：\n${charcs.map(describe).join('\n')}`,
    ].filter(Boolean).join('\n\n')
    const parsed = parseJsonReply(await complete(ctx, route, system, user, 8000), '{', '}', '特征')
    const known = new Set(charcs.map(item => String(item.id)))
    const pick = values => Object.fromEntries(Object.entries(values && typeof values === 'object' ? values : {})
      .filter(([id]) => known.has(String(id))).map(([id, value]) => [String(id), charcText(value)]).filter(([, value]) => value))
    return {
      common: pick(parsed?.common),
      variants: (Array.isArray(parsed?.variants) ? parsed.variants : [])
        .map(item => ({ index: Number(item?.index), values: pick(item?.values) }))
        .filter(item => Number.isInteger(item.index) && item.index >= 0 && item.index < skus.length),
    }
  },

  /** 从类目允许的 ТН ВЭД 里挑一个；要贴诚实标志（kiz）的编码跨境货过不了审核，只在别无选择时才选。 */
  async wb_tnved(ctx, route, input) {
    const codes = (Array.isArray(input.codes) ? input.codes : []).slice(0, 300).map(item => ({
      code: text(item?.code, 20), kiz: Boolean(item?.kiz), description: text(item?.description, 300),
    })).filter(item => /^\d{4,10}$/.test(item.code))
    if (!codes.length) throw new AiError('这个类目没有可选的 ТН ВЭД 编码', 400)
    const usable = codes.filter(item => !item.kiz)
    const pool = usable.length ? usable : codes
    if (pool.length === 1) return { code: pool[0].code, kiz: pool[0].kiz, reason: '类目只有这一个可用编码' }
    const system = [
      '你是熟悉欧亚经济联盟海关编码（ТН ВЭД ЕАЭС）的报关员，要给 Wildberries 商品选 ТН ВЭД 编码。',
      '按商品本身的材质、构造和用途，从给出的编码里选最贴切的一个；编码说明是俄文海关品名。',
      '说不清时选「прочие」（其他）类的兜底编码，不要选明显是别的商品的编码。',
      'reason 用中文一句话说明理由（25 字以内）。',
      '只输出 JSON：{"code":"8471300000","reason":"..."}',
    ].join('\n')
    const user = [
      listingFacts(input),
      `WB 类目：${text(input.subject_name, 200)}`,
      `可选编码（编码: 说明）：\n${pool.map(item => `${item.code}: ${item.description || '（无说明）'}`).join('\n')}`,
    ].join('\n\n')
    const parsed = parseJsonReply(await complete(ctx, route, system, user, 2000), '{', '}', 'ТН ВЭД')
    const picked = pool.find(item => item.code === String(parsed?.code ?? '').replace(/\D/g, ''))
    if (!picked) throw new AiError('AI 选的编码不在这个类目的可选范围里，请重试', 502)
    return { code: picked.code, kiz: picked.kiz, reason: text(parsed?.reason, 120) }
  },
}

async function serveAi(ctx, req, res) {
  if (!sameOrigin(req)) return sendJson(res, 403, { error: 'origin-rejected' })
  const llm = ctx.get('llm')
  if (req.method === 'GET') {
    if (!llm) return sendJson(res, 200, { available: false, default: null, models: [] })
    const models = await listModels(llm).catch(() => [])
    const selection = routeOf(ctx.get('agentDefaultModel')?.currentSelection?.())
    const flash = preferFlashRoute(models)
    return sendJson(res, 200, { available: true, default: flash || selection || null, models })
  }
  if (req.method !== 'POST') return sendJson(res, 405, { error: 'method-not-allowed' })
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'json-required' })
  try {
    if (!llm) throw new AiError('当前 DSH 没有可用的模型服务', 503)
    let body
    try {
      body = JSON.parse(await readBody(req))
    } catch (error) {
      throw error instanceof AiError ? error : new AiError('请求格式无效', 400)
    }
    const task = TASKS[body?.task]
    if (!task) throw new AiError('不支持的 AI 任务', 400)
    const route = await resolveRoute(ctx, llm, routeOf(body.route))
    const result = await task(ctx, route, body.input && typeof body.input === 'object' ? body.input : {})
    return sendJson(res, 200, { ...result, route })
  } catch (error) {
    const wrapped = wrapAiError(error)
    return sendJson(res, wrapped.status, { error: wrapped.message || 'AI 调用失败' })
  }
}

function withAdmission(route, admission) {
  return {
    ...route,
    auth: 'required',
    handler: (req, res, peer) => {
      let rejection
      if (peer !== undefined) {
        if (peer.signal.aborted) rejection = 401
      } else {
        try {
          rejection = admission()?.(req)
        } catch {
          rejection = 503
        }
      }
      if (rejection === undefined) return route.handler(req, res)
      sendJson(res, rejection, { error: rejection === 401 ? 'unauthorized' : 'forbidden' })
    },
  }
}

export function apply(ctx) {
  ensureWorkbench().catch(() => {})
  if (!ctx || typeof ctx.inject !== 'function') return
  let admission
  ctx.inject(['connection'], connectionCtx => {
    const check = request => connectionCtx.connection.requestRejection(request)
    admission = check
    return () => {
      if (admission === check) admission = undefined
    }
  })
  ctx.inject(['webServer'], webCtx => {
    webCtx.effect(() => webCtx.webServer.register(withAdmission({
      kind: 'exact',
      path: AI_ROUTE,
      handler: (req, res) => {
        serveAi(ctx, req, res).catch(error => {
          const wrapped = wrapAiError(error)
          sendJson(res, wrapped.status || 500, { error: wrapped.message || 'AI 调用失败' })
        })
      },
    }, () => admission)), 'goldminer-erp: ai route')
  })
}

export { AiError, complete, completeFlashVision, isFlashRoute, isImageTransportError, modelAcceptsImages, preferFlashRoute, wrapAiError }
