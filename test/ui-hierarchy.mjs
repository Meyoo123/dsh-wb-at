/**
 * 颜色层次：金色只留给品牌和主按钮，选中用绿，导航/链接/焦点用中性。
 * 用法：node test/ui-hierarchy.mjs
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

function rule(src, selector) {
  const needle = `${selector} {`
  const start = src.indexOf(needle)
  if (start < 0) return ''
  const open = src.indexOf('{', start)
  const close = src.indexOf('}', open)
  return close < 0 ? '' : src.slice(open, close + 1)
}

const here = path.dirname(fileURLToPath(import.meta.url))
const src = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

console.log('\nUI 层次\n')
function present(selector) {
  const body = rule(src, selector)
  check(`有 ${selector}`, Boolean(body), selector)
  return body
}

const brand = present('.gme-brand-mark')
const primary = present('.gme-btn-primary')
const slotMain = present('.gme-slot-idx.main')
const filmMain = present('.gme-film-idx.main')
const navOn = present('.gme-nav-item.on')
const linkBtn = present('.gme-link-btn')
const nmLink = present('.gme-nm-links a')
const refOn = present('.gme-ref.on')
const styleOn = present('.gme-style-pick button.on')
const filmOn = present('.gme-film-item.on')
const inputFocus = present('.gme-input:focus, .gme-select:focus, .gme-textarea:focus')
const segOn = present('.gme-seg button.on')

check('品牌留金', brand.includes('var(--gme-gold)'))
check('主按钮留金', primary.includes('var(--gme-gold)'))
check('主图序号留金', slotMain.includes('var(--gme-gold)') && filmMain.includes('var(--gme-gold)'))
check('导航当前项不用金', !navOn.includes('--gme-gold'))
check('链接不用金', !linkBtn.includes('--gme-gold'))
check('商品号链接不用金', !nmLink.includes('--gme-gold'))
check('实拍选中用绿', refOn.includes('var(--gme-ok)') && !refOn.includes('--gme-gold'))
check('风格选中用绿', styleOn.includes('var(--gme-ok)'))
check('胶片当前项用绿', filmOn.includes('var(--gme-ok)'))
check('输入焦点不用金', !inputFocus.includes('--gme-gold'))
check('筛选选中用中性', segOn.includes('var(--gme-select)') && !segOn.includes('--gme-gold'))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
