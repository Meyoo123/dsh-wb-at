/**
 * 文案步骤：调研开关默认关、无正文润色被拦住、撰写与润色。
 * 用法：node test/copy-steps.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

let failures = 0

function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name} ${detail}`)
  }
}

function sliceFn(src, name) {
  const start = src.indexOf(`function ${name}`)
  if (start < 0) return ''
  const next = src.indexOf('\n    function ', start + 1)
  return next < 0 ? src.slice(start) : src.slice(start, next)
}

const here = path.dirname(fileURLToPath(import.meta.url))
const clientSrc = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')
const serverSrc = fs.readFileSync(path.join(here, '../../workbench/server.js'), 'utf8')
const copy = sliceFn(clientSrc, 'CopyStep')
const auto = sliceFn(clientSrc, 'autoPrepareListing')

console.log('\n文案步骤测试\n')

console.log('[1] 调研开关')
check('有「写标题前做关键词调研」', copy.includes('写标题前做关键词调研'))
check('默认关闭', copy.includes('useState(false)') && copy.includes('setResearchOn'))
check('没出词才请求 research', copy.includes('if (researchOn && kwItems.length === 0)') && copy.includes('/api/keywords/research'))
check('调研有结果先不写标题', copy.includes('if (!items || items.length) return'))
check('出词后只拿选中词翻译', copy.includes('kwItems.filter(item => selectedKw.has(item.query))'))
check('未配置提示', copy.includes('调研未配置，本次按公式直出；设置里可日后接入 MPSTATS'))
check('调研失败展示 error', copy.includes('data.error') && copy.includes('本次按公式直出'))
check('前 5 词 UI', copy.includes('slice(0, 5)') && copy.includes('gme-kw-item'))
check('选中热词用绿', clientSrc.includes('.gme-kw-item.on { border-color:var(--gme-ok)'))
check('按选中词再翻译', copy.includes('按选中词再翻译'))
check('可重新调研', copy.includes('重新调研'))
check('热词旁中文小字', copy.includes('gme-kw-zh') && copy.includes("runAi('keyword_zh'"))
check('标题下中文回译', copy.includes('gme-title-zh') && copy.includes('title_zh: result.zh'))
check('中文回译比俄文稍醒目', clientSrc.includes('.gme-title-zh { margin:6px 0 0; font-size:13px; line-height:1.45; font-weight:500; color:var(--dsw-alias-label-secondary)'))
check('工作台可存 title_zh', serverSrc.includes('proc.copy.title_zh'))
check('有调研设置', copy.includes('onEditKeywords') && clientSrc.includes('KeywordSettingsDialog'))
check('设置说明用本机 Token', clientSrc.includes('填自己的 MPSTATS Token') && clientSrc.includes('不会随插件发给别人'))

console.log('\n[2] 详情撰写 / 润色')
check('详情不暴露翻译按钮', !copy.includes('description_translate') && !copy.includes('run(\'description_translate\')'))
check('AI 撰写走 description_ru', copy.includes("run('description_ru')"))
check('AI 润色走 description_polish', copy.includes("run('description_polish')"))
check('润色是主按钮', copy.includes("className: 'gme-btn gme-btn-primary sm'") && copy.includes("'AI 润色'"))
check('撰写是幽灵按钮', copy.includes("run('description_ru')") && copy.includes('gme-btn-ghost sm'))
check('操作顺序提醒', copy.includes('建议顺序：先点「AI 撰写」，再点「AI 润色」'))
check('无正文润色被 UI 拦住', copy.includes("task === 'description_polish' && !copy.description_ru.trim()") && copy.includes('先撰写一版再润色'))

console.log('\n[3] 待上架一键填写不自动润色/调研')
check('仍用 title_ru', auto.includes("runAi('title_ru'"))
check('仍用 description_ru', auto.includes("runAi('description_ru'"))
check('不调 description_polish', !auto.includes('description_polish'))
check('不调 keywords/research', !auto.includes('/api/keywords/research'))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
