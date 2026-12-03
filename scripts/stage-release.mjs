/**
 * 发布前把上一级的工作台和采集扩展抄进插件目录。
 * 不抄 workbench/data（令牌、采集图、密钥）。本机开发仍用上一级那个带数据的工作台。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = path.resolve(pluginRoot, '..')
const MARKER = '.staged-for-pack'
const SKIP = new Set(['data', 'node_modules', '.git', MARKER])

function copyTree(src, dest) {
  fs.mkdirSync(dest, { recursive: true })
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue
    const from = path.join(src, entry.name)
    const to = path.join(dest, entry.name)
    if (entry.isDirectory()) copyTree(from, to)
    else if (entry.isFile()) fs.copyFileSync(from, to)
  }
}

function stage(name, src) {
  const dest = path.join(pluginRoot, name)
  if (!fs.existsSync(src)) {
    console.warn(`跳过 ${name}：找不到 ${src}`)
    return
  }
  fs.rmSync(dest, { recursive: true, force: true })
  copyTree(src, dest)
  fs.writeFileSync(path.join(dest, MARKER), 'staged\n')
}

stage('workbench', path.join(repoRoot, 'workbench'))
stage('FBS挖矿', path.join(repoRoot, 'FBS挖矿'))
