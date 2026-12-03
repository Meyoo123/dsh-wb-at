/**
 * 已上架列表：独立紧凑表格，多余宽度给商品列。
 * 用法：node test/listed-ui.mjs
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
const listed = sliceFn(clientSrc, 'ListedList')

console.log('\n已上架列表密度\n')
check('用 listed 表而不是 listing', listed.includes("'gme-table listed'") && !listed.includes("'gme-table listing'"))
check('CSS 收紧 min-width', clientSrc.includes('.gme-table.listed { min-width:980px; }'))
check('单元格内边距更小', clientSrc.includes('.gme-table.listed th, .gme-table.listed td { padding:6px 10px; }'))
check('商品列不写死宽度', listed.includes('style: width ? { width } : undefined'))
check('上架时间列够显示年月日时分', clientSrc.includes("['time', '上架时间', 152]") && listed.includes('gme-time'))
check('待上架仍用 listing', sliceFn(clientSrc, 'PendingList').includes("'gme-table listing'") || clientSrc.includes("className: 'gme-table listing'"))
check('导航叫上品、在售、货盘', clientSrc.includes("label: '上品'") && clientSrc.includes("label: '在售'") && clientSrc.includes("label: '货盘'"))
check('导航不再叫待上架已上架在线商品', !clientSrc.includes("label: '待上架'") && !clientSrc.includes("label: '已上架'") && !clientSrc.includes("label: '在线商品'"))
check('前台空页说明在商品号 title', clientSrc.includes('空页不等于失败') && clientSrc.includes('Nothing found'))
check('不显示复制商品号', !clientSrc.includes('gme-nm-copy') && !clientSrc.includes('复制商品号'))
check('没有查看列', !clientSrc.includes("['ops', '操作', 64]") && !listed.includes("}, '查看'"))
check('整行点进详情', listed.includes('onClick: () => onOpen(item.id)') && listed.includes("title: '查看详情'"))
check('商品号点击不冒泡', sliceFn(clientSrc, 'NmLinks').includes('e.stopPropagation()'))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
