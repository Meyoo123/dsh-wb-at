/**
 * 采集详情规格尺寸按厘米展示，落盘仍是毫米。
 * 用法：node test/collect-dims.mjs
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

const here = path.dirname(fileURLToPath(import.meta.url))
const clientSrc = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

console.log('\n采集规格单位\n')
check('列名是厘米', clientSrc.includes("['length_mm', '长（cm）'") && clientSrc.includes("['width_mm', '宽（cm）'") && clientSrc.includes("['height_mm', '高（cm）'"))
check('不再写毫米列名', !clientSrc.includes('长（mm）') && !clientSrc.includes('宽（mm）') && !clientSrc.includes('高（mm）'))
check('读入时 mm 转 cm', clientSrc.includes('function mmToCm') && clientSrc.includes('skuFieldText(field, sku[field])'))
check('保存时 cm 转 mm', clientSrc.includes('function cmToMm') && clientSrc.includes('skuFieldPayload(field, sku[field])'))
check('转换系数是 10', clientSrc.includes('n / 10') && clientSrc.includes('Math.round(n * 10)'))
check('重量列显示千克', clientSrc.includes("['weight_g', '重量（kg）'") && clientSrc.includes('function gToKg') && clientSrc.includes('function kgToG'))
check('列表和详情重量用千克', clientSrc.includes("['weight', '重量（kg）'") && clientSrc.includes('formatWeightKg(s.weight)'))
check('尺寸摘要用厘米', clientSrc.includes("['size', '尺寸（cm）'") && clientSrc.includes("['尺寸（cm）', formatSizes(s.sizes)]"))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
