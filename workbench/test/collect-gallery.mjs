/**
 * 采集图名额：主图和规格图共用 30 张，详情图另计，不互相挤掉。
 * 同一内容是否只留一张由入库时的 SHA-1 负责；插件侧按去掉缩略后缀的地址先去一次。
 * 用法：node test/collect-gallery.mjs
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const {
  COLLECT_MAIN_GALLERY_SIZE,
  COLLECT_DETAIL_GALLERY_SIZE,
  galleryQuotaFull,
} = require('../lib/collect-gallery.js')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const plugin = fs.readFileSync(path.join(root, 'FBS挖矿', 'save-local.js'), 'utf8')
const server = fs.readFileSync(path.join(root, 'workbench', 'server.js'), 'utf8')
const client = fs.readFileSync(path.join(root, 'dsh-plugin-goldminer-erp', 'client.js'), 'utf8')

let failures = 0

function check(name, ok, detail = '') {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name} ${detail}`)
  }
}

function fill(from, count) {
  return Array.from({ length: count }, () => ({ from }))
}

check('主图名额 30', COLLECT_MAIN_GALLERY_SIZE === 30)
check('详情图另计 120', COLLECT_DETAIL_GALLERY_SIZE === 120)
check('29 张主图还能收', galleryQuotaFull(fill('main', 29), 'main') === false)
check('30 张主图不再收主图', galleryQuotaFull(fill('main', 30), 'main') === true)
check('主图满了规格图也停', galleryQuotaFull([...fill('main', 25), ...fill('sku', 5)], 'sku') === true)
check('主图满了详情图继续', galleryQuotaFull(fill('main', 30), 'detail') === false)
check('详情图不占主图名额', galleryQuotaFull([...fill('main', 10), ...fill('detail', 40)], 'main') === false)
check('详情图收到 120 张停止', galleryQuotaFull(fill('detail', 120), 'detail') === true)
check('没到 120 张详情图继续', galleryQuotaFull(fill('detail', 119), 'detail') === false)

const pluginMain = plugin.match(/const GALLERY_SIZE = (\d+)/)
const pluginDetail = plugin.match(/const DETAIL_GALLERY_SIZE = (\d+)/)
check('插件主图名额与工作台一致', pluginMain && Number(pluginMain[1]) === COLLECT_MAIN_GALLERY_SIZE)
check('插件详情名额与工作台一致', pluginDetail && Number(pluginDetail[1]) === COLLECT_DETAIL_GALLERY_SIZE)
check('插件不再按总张数截断', !plugin.includes('if (count >= GALLERY_SIZE) break') && !plugin.includes('if (images.length >= GALLERY_SIZE) break'))
check('插件仍按缩略地址去重', plugin.includes('function canonicalImageUrl'))
check('导入不再按总张数截断', !server.includes('if (item.images.length >= COLLECT_GALLERY_SIZE) break'))
check('入库按来源判断是否收满', server.includes('galleryQuotaFull(item.images, source)'))
check('上架图片不超过 30 张', server.includes('const WB_CARD_IMAGE_MAX = 30') && server.includes('.slice(0, WB_CARD_IMAGE_MAX)'))
check('套图实拍直接列出采集图', client.includes('collectImages.map((image, index) =>') && !client.includes('collectImages.slice'))
check('加工实拍不过滤来源', server.includes('collect.images.filter(image => image.file)') && !server.includes("collect.images.filter(image => image.from"))
check('上传成功才返回新图', server.includes('const image = result.added ? publicCollectImage(item, item.images[item.images.length - 1]) : null'))
check('采集详情按详情图上传', client.includes('上传图片') && client.includes('/api/collect/${id}/images?from=detail'))
check('上传后当前页补上新图', client.includes('const syncUploadedImages = async (knownNames)') && client.includes('detail.images.filter(image => !knownNames.has(image.name))'))

if (failures) {
  console.error(`\n${failures} 项没通过`)
  process.exit(1)
}
console.log('\n采集图名额通过')
