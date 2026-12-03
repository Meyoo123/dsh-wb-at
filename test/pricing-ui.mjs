/**
 * 加工定价步：佣金「计算」按钮高亮。
 * 用法：node test/pricing-ui.mjs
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
const src = sliceFn(fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8'), 'PricingStep')

console.log('\n加工定价 UI\n')
check('按钮文案是「计算」', src.includes(", '计算')"))
check('计算按钮用主按钮高亮', /gme-btn-primary sm[\s\S]{0,280}, '计算'/.test(src))
check('不再叫「应用到计算」', !src.includes('应用到计算'))
check('建议价按钮叫默认目标毛利', src.includes('默认目标毛利${p.target_margin_percent}%'))
check('不再叫全部按建议价', !src.includes('全部按建议价'))
check('运费长说明不挡在表格上', !src.includes('头程按 CEL WB 报价表'))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
