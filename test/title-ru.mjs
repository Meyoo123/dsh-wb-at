/**
 * 俄文标题配方：核心词前置、60 字符、禁空话。
 * 用法：node test/title-ru.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TITLE_MAX, buildTitleSystem, buildTitleUser, parseKeywordSeeds, parseTitleReply } from '../prompts/title-ru.js'

let failures = 0

function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name} ${detail}`)
  }
}

const here = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.resolve(here, '..')
const system = buildTitleSystem(['Xiaomi'])
const user = buildTitleUser('1688 原标题：木质收纳盒', {
  keywords: [{ query: 'органайзер', volume: 12000 }, { query: 'для кухни', volume: 800 }],
})

console.log('\n标题配方测试\n')

console.log('[1] 核心词前置公式')
check('核心词必须放最前面', system.includes('核心词必须放最前面'))
check('场景或卖点只留一个', system.includes('场景或核心卖点只留更会搜的那一个'))
check('一条具体规格', system.includes('一条具体规格'))
check('不要中文空格堆词', system.includes('不要中文空格堆词'))

console.log('\n[2] 60 字符')
check('TITLE_MAX 为 60', TITLE_MAX === 60)
check('system 写明不超过 60', system.includes(`不超过 ${TITLE_MAX} 个字符`))
{
  const long = 'А'.repeat(65)
  const shorten = buildTitleUser('1688 原标题：木质收纳盒', { current: long })
  check('超长标题要求删到 60', shorten.includes('已经超过 60') && shorten.includes('必须删短到 60 个字符以内'))
  check('未超长仍可改进', buildTitleUser('事实', { current: 'Органайзер' }).includes('可在此基础上改进'))
}
check('输出两行含中文回译', system.includes('只输出两行') && system.includes('中文回译'))

console.log('\n[3] 禁空话')
for (const word of ['优质', 'лучший', '№1', 'оригинал']) {
  check(`禁止「${word}」`, system.includes(word))
}

console.log('\n[4] 品牌与调研词')
check('品牌词写入 system', system.includes('Xiaomi'))
check('调研词写入 user', user.includes('органайзер') && user.includes('搜索量 12000'))
check('不得生造热词', user.includes('不得生造热词'))
check('parseKeywordSeeds 去中文和序号', parseKeywordSeeds('1. органайзер, 盒子, для кухни').join(',') === 'органайзер,для кухни')
check('parseTitleReply 拆俄文和中文', JSON.stringify(parseTitleReply('Подсветка в машину\n车内氛围灯 圣诞太阳能')) === JSON.stringify({ ru: 'Подсветка в машину', zh: '车内氛围灯 圣诞太阳能' }))
check('parseTitleReply 只有俄文', parseTitleReply('Подсветка в машину').zh === '' && parseTitleReply('Подсветка в машину').ru === 'Подсветка в машину')

console.log('\n[5] index.js 接线')
const indexSrc = fs.readFileSync(path.join(pluginRoot, 'index.js'), 'utf8')
check('title_ru 用 buildTitleSystem', indexSrc.includes('buildTitleSystem(brands)'))
check('title_ru 传入 keywords', indexSrc.includes('buildTitleUser(facts, { current, keywords })'))
check('title_ru 解析中文回译', indexSrc.includes('parseTitleReply(raw)') && indexSrc.includes('zh: parsed.zh'))
check('超长标题再缩一次仍超长不写入', indexSrc.includes('result.text.length > TITLE_MAX') && indexSrc.includes('没有写入'))
check('有 title_seed 任务', indexSrc.includes('async title_seed('))
check('有 keyword_zh 任务', indexSrc.includes('async keyword_zh('))
check('撰写前先内部翻译', indexSrc.includes('await translateDescription(') && !indexSrc.includes('async description_translate('))
check('有 description_polish', indexSrc.includes('async description_polish('))
check('润色无正文抛错', indexSrc.includes("throw new AiError('先撰写一版再润色', 400)"))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
