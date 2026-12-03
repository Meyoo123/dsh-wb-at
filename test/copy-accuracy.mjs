/**
 * 业务文案：跨境价不乘汇率、尺寸双向同步、已上架前台空页说明。
 * 用法：node test/copy-accuracy.mjs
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
const src = fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8')

console.log('\n业务文案\n')

console.log('[1] 跨境 CNY')
check('店铺货币说明提交 ¥', src.includes('提交给 WB 的是 ¥，平台自己换成 ₽'))
check('不再写上架=定价×汇率', !src.includes('WB 上架 = 定价×汇率'))
check('上架设置不再用 ₽1300 举例', !src.includes('实付约 ₽1300') && src.includes('提交给 WB 的是加工定价（¥），不要再乘汇率'))
check('核对页跨境售价按人民币提交', src.includes('跨境店售价按加工页人民币提交'))
check('核对页不再按汇率上架', !src.includes('空着就按加工页定价 × 汇率'))
check('利润卡约 ₽ 是估算', src.includes("'约 ₽'") && src.includes('提交给 WB 的仍是人民币'))

console.log('\n[2] 尺寸同步')
check('加工页提示双向同步', src.includes('长宽高（cm）和重量（kg）与采集页同步'))
check('不再说改了不影响采集', !src.includes('这里改只影响定价，不会改采集记录'))

console.log('\n[3] 已上架前台')
check('商品号 title 说明空页不等于失败', src.includes('空页不等于失败'))
check('商品号直链提示 Nothing found', src.includes('新卡前几小时可能显示 Nothing found'))
check('商品号不显示复制', !src.includes('gme-nm-copy') && !src.includes('复制商品号'))
check('列表露出货号', src.includes('item.vendor_codes.join'))

console.log('\n[4] 概览')
check('使用说明对准 1688→WB', src.includes('1688 采集到 Wildberries 上架'))
check('步骤不再写 Ozon / 淘宝拼多多', !src.includes('绑定 Ozon / WB') && !src.includes('淘宝、1688、拼多多'))
check('侧栏副标题 1688 → WB', src.includes("'1688 → WB'"))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
