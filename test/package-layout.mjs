/**
 * 发布包要能找到工作台，且不能带上本机数据目录。
 * 用法：node test/package-layout.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const indexSrc = fs.readFileSync(path.join(root, 'index.js'), 'utf8')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

let failures = 0
function check(name, ok) {
  if (ok) console.log(`  ✓ ${name}`)
  else {
    failures += 1
    console.log(`  ✗ ${name}`)
  }
}

console.log('\n发布包布局\n')
check('包名是 dsh-wb-at', pkg.name === 'dsh-wb-at' && pkg.private !== true)
check('files 含工作台并排除 data', pkg.files.includes('workbench') && pkg.files.includes('!workbench/data/**'))
const siblingCheck = indexSrc.indexOf("path.join(sibling, 'server.js')")
const bundledCheck = indexSrc.indexOf("path.join(bundled, 'server.js')")
check('本机上一级工作台优先', siblingCheck > 0 && bundledCheck > siblingCheck)

if (failures) {
  console.error(`\n${failures} 项没通过`)
  process.exit(1)
}
console.log('\n全部通过')
