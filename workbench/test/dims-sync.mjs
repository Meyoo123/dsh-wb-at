/**
 * 采集尺寸、重量与加工页双向同步。采集用 mm / g，加工用 cm / kg。
 * 用法：node test/dims-sync.mjs
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const {
  mmToCm,
  cmToMm,
  gToKg,
  kgToG,
  applyCollectDimsToProcessSkus,
  applyProcessDimsToCollectSkus,
} = require('../lib/dims.js')

let failures = 0

function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name} ${detail}`)
  }
}

const here = path.dirname(fileURLToPath(import.meta.url))
const serverSrc = fs.readFileSync(path.join(here, '..', 'server.js'), 'utf8')

console.log('\n尺寸同步\n')

console.log('[1] 换算')
check('600mm → 60cm', mmToCm(600) === 60)
check('155mm → 15.5cm', mmToCm(155) === 15.5)
check('60cm → 600mm', cmToMm(60) === 600)
check('15.5cm → 155mm', cmToMm(15.5) === 155)
check('空值保持 null', mmToCm(null) === null && cmToMm(undefined) === null)
check('800g → 0.8kg', gToKg(800) === 0.8)
check('0.8kg → 800g', kgToG(0.8) === 800)
check('重量空值保持 null', gToKg(null) === null && kgToG(undefined) === null)

console.log('\n[2] 采集 → 加工')
{
  const next = applyCollectDimsToProcessSkus(
    [{ source_sku_id: 'a', length_mm: 240, width_mm: 150, height_mm: 100, weight_g: 800 }],
    [{ source_sku_id: 'a', name: '灯', cost: 16, length_cm: 1, width_cm: 1, height_cm: 1, weight_kg: 1, price: 99 }],
  )
  check('按 source_sku_id 写入厘米', next[0].length_cm === 24 && next[0].width_cm === 15 && next[0].height_cm === 10)
  check('重量换成 kg', next[0].weight_kg === 0.8)
  check('利润字段不动', next[0].cost === 16 && next[0].price === 99)
  const skipped = applyCollectDimsToProcessSkus(
    [{ source_sku_id: 'a', length_mm: 600, width_mm: 400, height_mm: 200 }],
    [{ source_sku_id: 'b', length_cm: 1, width_cm: 1, height_cm: 1 }],
  )
  check('对不上的规格不改', skipped[0].length_cm === 1)
}

console.log('\n[3] 加工 → 采集')
{
  const next = applyProcessDimsToCollectSkus(
    [{ source_sku_id: 'a', length_cm: 24, width_cm: 15, height_cm: 10, weight_kg: 0.8 }],
    [{ source_sku_id: 'a', name: '灯', length_mm: 10, width_mm: 10, height_mm: 10, weight_g: 1, price: 16 }],
  )
  check('按 source_sku_id 写回毫米', next[0].length_mm === 240 && next[0].width_mm === 150 && next[0].height_mm === 100)
  check('重量写回 g', next[0].weight_g === 800)
  check('采集价格不动', next[0].price === 16)
}

console.log('\n[4] 工作台接线')
check('保存采集会同步加工', serverSrc.includes('syncProcessDimsFromCollect(item)'))
check('保存加工会同步采集', serverSrc.includes('syncCollectDimsFromProcess(proc)'))
check('新建加工用同一套换算', serverSrc.includes('length_cm: mmToCm(sku.length_mm)') && serverSrc.includes('weight_kg: gToKg(sku.weight_g)'))

const clientSrc = fs.readFileSync(path.join(here, '../../dsh-plugin-goldminer-erp/client.js'), 'utf8')
check('加工页文案写明双向同步', clientSrc.includes('长宽高（cm）和重量（kg）与采集页同步'))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
