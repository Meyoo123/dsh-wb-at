/**
 * 关键词调研：未配 Token 不请求；配了则用本机 Token 调 MPSTATS，失败按公式直出。
 * 用法：node test/keywords-research.mjs
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const {
  MPSTATS_BASE,
  normalizeKeywordSettings,
  normalizeSeeds,
  isoDaysAgo,
  parseKeywordItems,
  pickSubjectId,
  seedSearchTerms,
  researchKeywords,
} = require('../lib/keywords.js')

let failures = 0

function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name} ${detail}`)
  }
}

function jsonRes(body, status = 200) {
  return { status, json: async () => body }
}

function mockFetch(calls, impl) {
  return async (url, init = {}) => {
    const href = String(url)
    const method = String(init.method || 'GET').toUpperCase()
    const record = { href, method, headers: init.headers || {}, body: init.body }
    calls.push(record)
    return impl(record)
  }
}

const here = path.dirname(fileURLToPath(import.meta.url))
const serverSrc = fs.readFileSync(path.join(here, '..', 'server.js'), 'utf8')
const libSrc = fs.readFileSync(path.join(here, '..', 'lib', 'keywords.js'), 'utf8')
const clientSrc = fs.readFileSync(path.join(here, '../../dsh-plugin-goldminer-erp/client.js'), 'utf8')
const TOKEN = 'unit-test-mpstats-token'
const SETTINGS = { keywords: { provider: 'mpstats', token: TOKEN } }
const today = isoDaysAgo(0)
const d1 = isoDaysAgo(30)
const d2 = isoDaysAgo(1)

console.log('\n关键词调研 MPSTATS\n')

console.log('[1] 设置与种子')
check('空对象未接入', JSON.stringify(normalizeKeywordSettings({})) === JSON.stringify({ provider: '', token: '' }))
check('只认 mpstats', normalizeKeywordSettings({ provider: 'other', token: 'x' }).provider === '')
check('保存 mpstats token', normalizeKeywordSettings({ provider: 'MPSTATS', token: 'abc' }).provider === 'mpstats')
check('种子去重截 3', JSON.stringify(normalizeSeeds({ seeds: ['A', 'a', 'B', 'C', 'D'] })) === JSON.stringify(['A', 'B', 'C']))
check('整句种子先原句再拆核心词', JSON.stringify(seedSearchTerms('подсветка салона')) === JSON.stringify(['подсветка салона', 'подсветка', 'салона']))

console.log('\n[2] 解析')
check('words 字典按搜索量取前 5', JSON.stringify(parseKeywordItems({
  words: {
    z: { wb_count: 1 },
    a: { wb_count: 90 },
    b: { count: 80 },
    c: { frequency: 70 },
    d: { volume: 60 },
    e: { wbCount: 50 },
    f: { wb_count: 40 },
  },
})) === JSON.stringify([
  { query: 'a', volume: 90 },
  { query: 'b', volume: 80 },
  { query: 'c', volume: 70 },
  { query: 'd', volume: 60 },
  { query: 'e', volume: 50 },
]))
check('优先名称匹配 subject', pickSubjectId({
  data: [{ id: 1, name: 'Платья' }, { id: 99, name: 'Органайзер для кухни' }],
}, 'органайзер') === 99)
check('解析 queries.word', (() => {
  const items = parseKeywordItems({ queries: [{ word: 'подсветка в машину без проводов', count: 12, wb_count: 1025 }] })
  return items.length === 1 && items[0].query === 'подсветка в машину без проводов' && items[0].volume === 1025
})())

console.log('\n[3] 未配置不发 HTTP')
{
  const calls = []
  const empty = await researchKeywords({ keywords: {} }, { seeds: ['органайзер'] }, mockFetch(calls, () => jsonRes({})))
  check('未配置 configured=false', empty.configured === false)
  check('未配置 items=[]', Array.isArray(empty.items) && empty.items.length === 0)
  check('未配置不 fetch', calls.length === 0)
  const noSeeds = await researchKeywords(SETTINGS, {}, mockFetch(calls, () => jsonRes({})))
  check('有 Token 无种子不 fetch', noSeeds.configured === true && noSeeds.items.length === 0 && calls.length === 0)
}

console.log('\n[4] 成功查热词')
{
  const calls = []
  const result = await researchKeywords(SETTINGS, { seeds: ['органайзер'] }, mockFetch(calls, (req) => {
    if (req.href.includes('subject/list')) {
      return jsonRes({ data: [{ id: 321, name: 'Органайзеры' }] })
    }
    return jsonRes({
      data: [
        { query: 'органайзер для кухни', wb_count: 12000 },
        { keyword: 'органайзер', wb_count: 8000 },
        { name: 'для специй', count: 3000 },
      ],
    })
  }))
  check('configured=true', result.configured === true)
  check('返回 3 个热词', result.items.length === 3 && result.items[0].query === 'органайзер для кухни' && result.items[0].volume === 12000)
  check('先查 subject/list 再查 keywords', calls.length === 2 && calls[0].href.includes('/subject/list') && calls[1].href.includes('/subject/keywords'))
  check('Token 只走请求头', calls.every((c) => c.headers['X-Mpstats-TOKEN'] === TOKEN && !c.href.includes(TOKEN)))
  check('走 analytics/v1', calls.every((c) => c.href.startsWith(MPSTATS_BASE)))
  check('keywords 用 30 天窗到昨天', calls[1].href.includes(`d1=${d1}`) && calls[1].href.includes(`d2=${d2}`))
  check('list 不带今天日期', !calls[0].href.includes(`date=${today}`))
}

console.log('\n[4b] 整句种子拆词 + queries 热词')
{
  const calls = []
  const result = await researchKeywords(SETTINGS, { seeds: ['подсветка салона'] }, mockFetch(calls, (req) => {
    if (req.href.includes('subject/list')) {
      const filter = JSON.parse(req.body || '{}').filterModel?.name?.filter || ''
      if (filter === 'подсветка салона') return jsonRes({ data: [], total: 0 })
      if (filter === 'подсветка') return jsonRes({ data: [{ id: 5349, name: 'Автоэлектроника / Подсветка автомобильная' }] })
      return jsonRes({ data: [] })
    }
    return jsonRes({
      queries: [
        { word: 'гирлянда', wb_count: 9000 },
        { word: 'подсветка в машину без проводов', wb_count: 1025 },
        { word: 'подсветка салона авто', wb_count: 800 },
      ],
    })
  }))
  const listFilters = calls.filter((c) => c.href.includes('subject/list')).map((c) => JSON.parse(c.body || '{}').filterModel?.name?.filter)
  check('整句无科目时改查核心词', listFilters[0] === 'подсветка салона' && listFilters[1] === 'подсветка')
  check('优先返回与种子相关的热词', result.items[0].query === 'подсветка салона авто' && result.items[1].query.includes('подсветка в машину'))
}

console.log('\n[5] 失败按公式直出')
{
  const unauthorized = await researchKeywords(SETTINGS, { seeds: ['x'] }, mockFetch([], () => jsonRes({}, 401)))
  check('401 items=[]', unauthorized.configured === true && unauthorized.items.length === 0)
  check('401 提示重填 Token', String(unauthorized.error || '').includes('Token'))
  const limited = await researchKeywords(SETTINGS, { seeds: ['x'] }, mockFetch([], () => jsonRes({}, 429)))
  check('429 提示额度', String(limited.error || '').includes('查询次数'))
}

console.log('\n[6] 工作台接线')
check('GET/POST /api/keywords/research', serverSrc.includes("pathname === '/api/keywords/research'"))
check('把 seeds 传进 researchKeywords', /researchKeywords\(getProcessSettings\(\),\s*payload\)/.test(serverSrc))
check('设置可存 keywords', serverSrc.includes("'keywords'") && serverSrc.includes('normalizeKeywordSettings'))
check('源码已去掉空实现 TODO', !libSrc.includes('TODO'))
check('调研设置不再写「不会调用」', !clientSrc.includes('本轮只保存配置，不会调用 MPSTATS'))
check('失败提示走 data.error', clientSrc.includes('data.error') && clientSrc.includes('本次按公式直出'))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
