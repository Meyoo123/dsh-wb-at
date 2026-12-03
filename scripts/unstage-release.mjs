/** 打包结束后删掉临时抄进来的目录，避免盖住本机那个带数据的工作台。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

for (const name of ['workbench', 'FBS挖矿']) {
  const dest = path.join(pluginRoot, name)
  if (!fs.existsSync(path.join(dest, '.staged-for-pack'))) continue
  fs.rmSync(dest, { recursive: true, force: true })
}
