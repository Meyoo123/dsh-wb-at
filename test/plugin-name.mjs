/**
 * 插件对用户展示的名称是 dsh-wb-at。
 * 用法：node test/plugin-name.mjs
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
const pluginRoot = path.resolve(here, '..')
const repoRoot = path.resolve(pluginRoot, '..')
const clientSrc = fs.readFileSync(path.join(pluginRoot, 'client.js'), 'utf8')
const zh = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'locale/zh.json'), 'utf8'))
const en = JSON.parse(fs.readFileSync(path.join(pluginRoot, 'locale/en.json'), 'utf8'))
const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, 'FBS挖矿/manifest.json'), 'utf8'))

console.log('\n插件名称\n')
check('DSH locale 中文标题', zh.meta.title === 'dsh-wb-at')
check('DSH locale 英文标题', en.meta.title === 'dsh-wb-at')
check('侧栏入口', clientSrc.includes("label: 'dsh-wb-at'"))
check('工作台品牌名', clientSrc.includes("h('span', { className: 'gme-brand-name' }, 'dsh-wb-at')"))
check('Chrome 扩展名称', manifest.name === 'dsh-wb-at')
check('本地下载目录仍用旧文件夹名', clientSrc.includes('下载/FBS挖矿/1688'))

if (failures) {
  console.log(`\n失败 ${failures} 项`)
  process.exit(1)
}
console.log('\n全部通过')
