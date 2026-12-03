/**
 * 套图风格提示词：旧稿迁成大标题+小标题。
 * 用法：node test/style-prompt.mjs
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { TEMPLATE_BASE, migrateStylePrompt, stylePromptsChanged } = require('../lib/styles.js')

let failures = 0

function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name} ${detail}`)
  }
}

const old = '创建适用于 Wildberries 俄罗斯站的竖版 3:4 商品图。产品是画面核心，整体高级、简洁、有层次、有转化感，符合俄罗斯电商审美。主图可以有一句俄语大标题、少量细节和简洁尺寸，但不要把所有参数放进主图，不要做成详情页，信息密度不能过高。卖点图、场景图、尺寸图和细节图按各自类型自由发挥，气质和主图统一即可。不要品牌、logo、水印、中文和英文单词。参考主图只学排版、色块和文字位置，不复制里面的商品、品牌和文字。\n气质偏科技：冷色、精密、干净的几何色块，像专业仪器。'
const tone = '气质偏科技：冷色、精密、干净的几何色块，像专业仪器。'
const next = migrateStylePrompt(old, { tone })

console.log('\n风格提示词迁移\n')
check('旧详情稿会被改写', next.includes('一行大标题') && next.includes('一行小标题'))
check('不再保留一句大标题', !next.includes('一句俄语大标题') && !next.includes('信息密度不能过高'))
check('旧自由发挥会被改写', !next.includes('自由发挥'))
check('文案来自已定标题和详情', next.includes('已定的俄文标题和详情'))
check('保留科技气质', next.includes(tone))
check('已是新稿则不动', migrateStylePrompt(next, { tone }) === next)
check('竞品主图改称参考主图', migrateStylePrompt('版式跟竞品主图走。', {}) === '版式跟参考主图走。')
check('变更检测能识别旧稿', stylePromptsChanged([{ id: 'tech', label: '科技', prompt: old }], [{ id: 'tech', label: '科技', prompt: next }]))
check('默认稿含两行文案', TEMPLATE_BASE.includes('主图恰好两行文案'))
check('默认稿锁实拍外形', TEMPLATE_BASE.includes('禁止重绘或换款'))
check('默认稿保留商品上的外文', TEMPLATE_BASE.includes('商品上原有的外文照实拍保留，不要涂白'))
check('已保存风格里的禁英文会改掉', migrateStylePrompt('不要品牌、logo、水印、中文和英文单词。', {}).includes('不要涂白') && !migrateStylePrompt('不要品牌、logo、水印、中文和英文单词。', {}).includes('中文和英文单词'))

const here = path.dirname(fileURLToPath(import.meta.url))
const serverSrc = fs.readFileSync(path.join(here, '..', 'server.js'), 'utf8')
check('server 用 lib/styles 迁移', serverSrc.includes("require('./lib/styles')") && serverSrc.includes('migrateStylePrompt'))
check('读设置时落盘迁移', serverSrc.includes('stylePromptsChanged(raw.styles, styles)'))

const clientSrc = fs.readFileSync(path.join(here, '..', '..', 'dsh-plugin-goldminer-erp', 'client.js'), 'utf8')
check('前端不内置旧稿', !clientSrc.includes('一句俄语大标题'))
check('详情打开会重新拉设置', clientSrc.includes("api('/api/settings/process')") && clientSrc.includes('function StylesDialog'))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
