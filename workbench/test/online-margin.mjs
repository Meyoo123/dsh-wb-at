/**
 * 在线商品用加工采购价和当前售价估算毛利。店铺列收窄，表格露出毛利。
 * 用法：node test/online-margin.mjs
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { DEFAULT_PROCESS_PRICING, lookupOnlineCost, onlineSaleMargin } = require('../lib/wb-pricing.js')

let failures = 0

function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name} ${detail}`)
  }
}

const cost = {
  cost: 22, length_cm: 24, width_cm: 15, height_cm: 10, weight_kg: 0.8, commission_percent: 20,
  mode: 'domestic', cel_channel: 'economy',
}

console.log('\n在线商品毛利\n')
{
  const margin = onlineSaleMargin(cost, 126.75, 'CNY', DEFAULT_PROCESS_PRICING)
  check('有采购价就算得出毛利', margin && margin.profit > 0 && margin.margin > 0)
  check('毛利低于售价', margin && margin.profit < 126.75)
}
check('没有采购价不算', onlineSaleMargin(null, 126.75, 'CNY', DEFAULT_PROCESS_PRICING) === null)
check('没有售价不算', onlineSaleMargin(cost, 0, 'CNY', DEFAULT_PROCESS_PRICING) === null)
check('卢布店没有汇率不算', onlineSaleMargin(cost, 1600, 'RUB', { ...DEFAULT_PROCESS_PRICING, rub_rate: 0 }) === null)
{
  const margin = onlineSaleMargin(cost, 1600, 'RUB', DEFAULT_PROCESS_PRICING)
  check('卢布售价先换成人民币', margin && margin.profit > 0)
}

const here = path.dirname(fileURLToPath(import.meta.url))
const server = fs.readFileSync(path.join(here, '..', 'server.js'), 'utf8')
const client = fs.readFileSync(path.join(here, '..', '..', 'dsh-plugin-goldminer-erp', 'client.js'), 'utf8')
check('带店铺前缀的货号对上商品号', lookupOnlineCost(new Map([['807810918866', cost]]), 'GM-807810918866') === cost)
check('多规格对上带序号的商品号', lookupOnlineCost(new Map([['807810918866-2', cost]]), 'GM-807810918866-2') === cost)
check('对不上就空着', lookupOnlineCost(new Map([['807810918866', cost]]), 'GM-999') === null)
check('删采集保留加工成本', server.includes('proc.source_product_id = item.source_product_id') && !server.includes('store.processes = store.processes.filter(proc => proc.collect_id !== id)'))
check('删除确认写明利润保留', client.includes('加工、在售和货盘利润会保留'))
check('店铺列收窄', client.includes("['shop', '店铺', 96]") && client.includes('max-width:96px'))
check('售价旁有毛利列', client.includes("['margin', '毛利', 108]") && client.includes('function OnlineMargin'))

if (failures) {
  console.error(`\n${failures} 项没通过`)
  process.exit(1)
}
console.log('\n全部通过')
