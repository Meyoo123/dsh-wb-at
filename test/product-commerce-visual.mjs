/**
 * 套图配方路由：规划 system 只注入用到的配方 + composePrompt 分支。
 * 用法：node test/product-commerce-visual.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MAIN_LEAD,
  TEMPLATE,
  PITFALLS,
  COMPOSE_CONSTRAINTS,
  KIND_HINT,
  buildImagePromptSystem,
  composePrompt,
  resolveRecipe,
  shotGuide,
  MAIN_REF_ORDER,
} from '../prompts/product-commerce-visual.js'
import { TEMPLATE as INFOGRAPHIC } from '../prompts/recipes/infographic-engine.js'
import { TEMPLATE as PHOTO } from '../prompts/recipes/realistic-photography.js'
import { TEMPLATE as DOCUMENT } from '../prompts/recipes/document-publishing.js'
import { TEMPLATE as ARCHITECTURE } from '../prompts/recipes/architecture-space.js'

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
const workbenchRoot = path.resolve(pluginRoot, '..', 'workbench')
const defaultSlots = [
  { key: 's1', kind: 'main', label: '主图' },
  { key: 's2', kind: 'feature', label: '卖点图 1' },
  { key: 's3', kind: 'feature', label: '卖点图 2' },
  { key: 's4', kind: 'scene', label: '场景图' },
  { key: 's5', kind: 'detail', label: '细节图' },
  { key: 's6', kind: 'size', label: '尺寸图' },
]
const system = buildImagePromptSystem(defaultSlots)

console.log('\n套图配方路由测试\n')

console.log('[1] resolveRecipe 全部走电商配方')
for (const kind of ['main', 'feature', 'scene', 'detail', 'size', 'custom']) {
  check(`${kind} → product-commerce-visual`, resolveRecipe(kind) === 'product-commerce-visual')
  check(`${kind} 家居仍是电商`, resolveRecipe(kind, 'home') === 'product-commerce-visual')
}

console.log('\n[2] 整套规划只注入电商配方')
check('含 kind=main', system.includes('kind=main'))
check('含 kind=feature', system.includes('kind=feature'))
check('含 kind=scene', system.includes('kind=scene'))
check('含 kind=size', system.includes('kind=size'))
check('六槽都写电商配方 ID', (system.match(/配方=product-commerce-visual/g) || []).length >= 6)
check('注入电商主图原文', system.includes(TEMPLATE.split('\n')[0]))
check('不注入信息图原文', !system.includes(INFOGRAPHIC.split('\n')[0]))
check('不注入摄影原文', !system.includes(PHOTO.split('\n')[0]))
check('不注入规格板原文', !system.includes(DOCUMENT.split('\n')[0]))
check('不含室内效果图配方', !system.includes(`【配方 architecture-space】`))
check('两张卖点必须不同', system.includes('每张卖点图的卖点必须不同'))
check('system 含 MAIN_LEAD', system.includes(MAIN_LEAD))
for (const pit of PITFALLS) check(`主图避坑：${pit.slice(0, 12)}…`, system.includes(pit))

console.log('\n[3] 规划只注入电商配方，尺寸/场景仍按槽位填')
{
  const mainOnly = buildImagePromptSystem([{ key: 's1', kind: 'main', label: '主图' }])
  check('单张主图仍含电商配方', mainOnly.includes(TEMPLATE.split('\n')[0]))
  check('单张主图不含信息图原文', !mainOnly.includes(INFOGRAPHIC.split('\n')[0]))
  const sizeOnly = buildImagePromptSystem([{ key: 's6', kind: 'size', label: '尺寸图' }])
  check('单张尺寸图仍是电商配方块', sizeOnly.includes(`【配方 product-commerce-visual】`))
  check('单张尺寸图不含规格板原文', !sizeOnly.includes(DOCUMENT.split('\n')[0]))
  check('尺寸图写明标注图', shotGuide('size').fill.includes('尺寸标注'))
  check('尺寸图 lock 要求测量数字', shotGuide('size').lock.includes('Длина 30 см'))
  check('场景图写明轮廓光', shotGuide('scene').fill.includes('轮廓光'))
  check('场景图没有前景就不加道具', shotGuide('scene').fill.includes('实拍没有前景就不要加道具'))
  const homeScene = buildImagePromptSystem([{ key: 's4', kind: 'scene', label: '场景图' }], { category: 'home' })
  check('家居场景仍是电商配方', homeScene.includes('配方=product-commerce-visual'))
  check('家居场景不注入建筑空间', !homeScene.includes(`【配方 architecture-space】`))
  check('家居场景不含室内配方原文', !homeScene.includes(ARCHITECTURE.split('\n')[0]))
}

console.log('\n[4] composePrompt 有俄文 / 无文案')
{
  const withText = composePrompt({
    slot: { kind: 'feature', prompt: '侧光勾磨砂外壳', text_ru: 'Тихий мотор' },
    style: '气质偏科技',
    product: '车载氛围灯',
    anchored: false,
    hasProductRefs: true,
    hasTemplateRefs: false,
  })
  check('写入指定俄文', withText.includes('"Тихий мотор"'))
  check('嵌入中文构图', withText.includes('Composition: 侧光勾磨砂外壳'))
  check('卖点图不带风格词', !withText.includes('Template direction:') && !withText.includes('Template mood'))
  check('实拍保真', withText.includes('ground truth'))
  check('卖点图 recipe_id', withText.includes('recipe=product-commerce-visual'))

  const twoLine = composePrompt({
    slot: { kind: 'main', prompt: '主图构图', text_ru: 'Органайзер\n25x19 см' },
    style: '',
    product: '松木盒',
    anchored: false,
    hasProductRefs: true,
    hasTemplateRefs: true,
  })
  check('主图按两行渲染', twoLine.includes('two lines') && twoLine.includes('Органайзер'))
  check('主图文案跟参考图标题位置', twoLine.includes('Place both lines where Image 1 places its titles'))
  check('主图不说 one short Russian line', !twoLine.includes('one short Russian line'))
  check('主图规划文案不当构图', twoLine.includes('Product notes only') && twoLine.includes('主图构图'))
  check('主图不用 Composition 覆盖参考图', !twoLine.includes('Composition:'))
  check('主图参考图顺序说明', twoLine.includes(MAIN_REF_ORDER))

  const blank = composePrompt({
    slot: { kind: 'detail', prompt: '', text_ru: '' },
    style: '',
    product: '车载氛围灯',
    anchored: false,
    hasProductRefs: false,
    hasTemplateRefs: false,
  })
  check('无文案时禁止另加广告字', blank.includes('Do not put any advertising text on the image.') && blank.includes('Keep lettering that is already printed on the product.'))
  check('无 Composition 行', !blank.includes('Composition:'))
  check('无 Template direction 行', !blank.includes('Template direction:'))
  check('细节图 recipe_id', blank.includes('recipe=product-commerce-visual'))
}

console.log('\n[5] composePrompt 主图 vs 卖点图 vs 家居场景')
{
  const main = composePrompt({
    slot: { kind: 'main', prompt: '主图构图', text_ru: 'LED' },
    style: '',
    product: '氛围灯',
    anchored: false,
    hasProductRefs: true,
    hasTemplateRefs: true,
  })
  const feature = composePrompt({
    slot: { kind: 'feature', prompt: '卖点构图', text_ru: 'USB' },
    style: '',
    product: '氛围灯',
    anchored: true,
    hasProductRefs: true,
    hasTemplateRefs: true,
  })
  const homeScene = composePrompt({
    slot: { kind: 'scene', prompt: '客厅摆放', text_ru: '' },
    style: '',
    product: '松木盒',
    anchored: true,
    hasProductRefs: true,
    hasTemplateRefs: false,
    category: 'home',
  })
  check('主图要求跟竞品主图版式', main.includes('competitor MAIN listing image'))
  check('主图竞品只学排版', main.includes('LAYOUT ONLY') && main.includes('Ignore the competitor product shape'))
  check('主图不说 freely', !main.includes('Design this shot freely') && !main.includes('designed freely'))
  check('卖点图不说 freely', !feature.includes('designed freely') && !feature.includes('Design this shot freely'))
  check('主图 recipe', main.includes('recipe=product-commerce-visual'))
  check('身份锁定在配方之前', main.indexOf('ground truth') < main.indexOf('recipe=product-commerce-visual'))
  check('卖点图不抄竞品主图', feature.includes('Do not copy the competitor main-image layout'))
  check('卖点图不含 competitor MAIN listing', !feature.includes('competitor MAIN listing image'))
  check('卖点图只对齐配色不抄已生成外形', feature.includes('Do not copy product shape from the previously generated main image'))
  check('主图 KIND_HINT', main.includes(KIND_HINT.main))
  check('卖点图 KIND_HINT', feature.includes(KIND_HINT.feature))
  check('卖点图只要一个卖点', feature.includes('one single benefit'))
  check('家居场景仍是电商配方', homeScene.includes('recipe=product-commerce-visual'))
  check('家居场景走生活方式 HINT', homeScene.includes(KIND_HINT.scene))
  check('普通出图也锁实拍外形', feature.includes('ONLY allowed product'))
}

console.log('\n[6] 出图脚手架含共用避坑')
{
  const prompt = composePrompt({
    slot: { kind: 'scene', prompt: '使用场景', text_ru: '' },
    style: '',
    product: '氛围灯',
    anchored: false,
    hasProductRefs: true,
    hasTemplateRefs: false,
  })
  for (const line of COMPOSE_CONSTRAINTS) check(`约束：${line.slice(0, 24)}…`, prompt.includes(line))
  check('场景图仍是电商配方', prompt.includes('recipe=product-commerce-visual'))
  check('商品上的外文不要涂白', prompt.includes('already printed on the product') && prompt.includes('Do not erase it or leave a blank patch.'))
  check('不再禁止一切英文', !prompt.includes('or English words.'))
}

console.log('\n[7] index.js / client.js 接到配方')
{
  const indexSrc = fs.readFileSync(path.join(pluginRoot, 'index.js'), 'utf8')
  const clientSrc = fs.readFileSync(path.join(pluginRoot, 'client.js'), 'utf8')
  check('index.js import 配方入口', indexSrc.includes("from './prompts/product-commerce-visual.js'"))
  check('index.js 按 slots 规划', indexSrc.includes('buildImagePromptSystem(slots, { mainLead: MAIN_LEAD'))
  check('index.js 不再按类目改规划', !indexSrc.includes('normalizeCategory(input.category)'))
  check('index.js 返回 recipe_id', indexSrc.includes('recipe_id: resolveRecipe(slot.kind)'))
  check('client.js 同步 COMPOSE_CONSTRAINTS', COMPOSE_CONSTRAINTS.every(line => clientSrc.includes(line)))
  check('client.js 同步 KIND_HINT.main', clientSrc.includes(KIND_HINT.main))
  check('client.js 同步 KIND_HINT.feature', clientSrc.includes(KIND_HINT.feature))
  check('client.js 同步 KIND_HINT.scene', clientSrc.includes(KIND_HINT.scene))
  check('client.js 有 resolveRecipe', clientSrc.includes('function resolveRecipe(_kind)'))
  check('client.js 不再限 80～150 字规划', !clientSrc.includes('80～150'))
  check('规划传入已定详情', indexSrc.includes('已定的俄文详情'))
  check('payload 传 description_ru', clientSrc.includes('description_ru: copy.description_ru'))
  check('规划要求主图两行', fs.readFileSync(path.join(pluginRoot, 'prompts', 'planner.js'), 'utf8').includes('恰好两行'))
  check('不再限主图 0~4 词', !fs.readFileSync(path.join(pluginRoot, 'prompts', 'planner.js'), 'utf8').includes('0~4 个词'))
}

console.log('\n[8] 界面「模板」改为「风格 / 详情」，无场景画法切换')
{
  const clientSrc = fs.readFileSync(path.join(pluginRoot, 'client.js'), 'utf8')
  const indexSrc = fs.readFileSync(path.join(pluginRoot, 'index.js'), 'utf8')
  check('不再一键生成', !clientSrc.includes("'一键生成'"))
  check('不再写生成缺的 N 张', !clientSrc.includes('生成缺的'))
  check('不再整套规划', !clientSrc.includes('AI 规划整套文案'))
  check('选择风格', clientSrc.includes("'选择风格'"))
  check('详情按钮', clientSrc.includes("}, '详情')"))
  check('套图风格', clientSrc.includes("'套图风格'"))
  check('没有场景画法', !clientSrc.includes("'场景画法'"))
  check('没有室内摆放选项', !clientSrc.includes("'室内摆放'"))
  check('payload 固定 general', clientSrc.includes("category: 'general'"))
  check('规划不提室内摆放', !indexSrc.includes('室内摆放') && !indexSrc.includes('场景画法'))
  check('不再出现选择模板', !clientSrc.includes("'选择模板'"))
  check('不再出现管理模板', !clientSrc.includes('管理模板'))
  check('保留水印模板', clientSrc.includes('暂无水印模板'))
  check('规划用语改成风格要求', indexSrc.includes('风格要求（主图版式跟参考主图走'))
  check('规划用语当前风格', indexSrc.includes('当前风格已上传参考主图'))
}

console.log('\n[9] 单图先规划再生成')
{
  const clientSrc = fs.readFileSync(path.join(pluginRoot, 'client.js'), 'utf8')
  const indexSrc = fs.readFileSync(path.join(pluginRoot, 'index.js'), 'utf8')
  check('规划提示词按钮', clientSrc.includes("'规划提示词'"))
  check('套图胶片', clientSrc.includes("'gme-film'") && clientSrc.includes("'gme-film-item'"))
  check('实拍缩略图 96px', clientSrc.includes('.gme-ref { position:relative; width:96px; height:96px;'))
  check('实拍右键可放大', clientSrc.includes('onContextMenu:') && clientSrc.includes("'放大'") && clientSrc.includes('gme-ref-menu'))
  check('实拍左键仍是选中', clientSrc.includes('onClick: () => assignRef(image.name)'))
  check('单图编辑器', clientSrc.includes("'gme-slot-editor'") && clientSrc.includes("'gme-images-layout'"))
  check('提示词框至少 160px', clientSrc.includes('.gme-slot-editor textarea.gme-cell-input { height:auto; min-height:160px;'))
  check('图位选中用绿', clientSrc.includes('.gme-film-item.on { border-color:var(--gme-ok)'))
  check('不再参考图重写连跑', !clientSrc.includes("'参考图重写'") && !clientSrc.includes('planAndRunSlot'))
  check('单张规划 single_slot', clientSrc.includes('single_slot: true'))
  check('传 product_refs', clientSrc.includes('product_refs:'))
  check('生成要求先有提示词', clientSrc.includes('先点「规划提示词」再生成'))
  check('规划不出图', clientSrc.includes('const planSlot = async') && !clientSrc.includes('await runSlot'))
  check('index 单张规划说明', indexSrc.includes('只需规划下面这一个图位'))
  check('index 单张实拍提示', indexSrc.includes('本图只有这一张商品实拍'))
  check('index productRefHint 最多 2 张', indexSrc.includes('.slice(0, 2)'))
  check('非主图规划译参考图文案', indexSrc.includes('译成俄文 text_ru'))
  check('非主图规划不传风格', indexSrc.includes('copyFromRef: !isMainPlan'))
  check('complete 支持图片 parts', indexSrc.includes("type: 'image'"))
  check('规划拉工作台参考图', indexSrc.includes('function loadRefImages'))
}

console.log('\n[10] 每图位 1 张实拍，出图跟这张外形')
{
  const clientSrc = fs.readFileSync(path.join(pluginRoot, 'client.js'), 'utf8')
  check('按勾选顺序 chosenProductImages', clientSrc.includes('function chosenProductImages'))
  check('不再按图库截前 2/3 张', !clientSrc.includes('slice(0, layoutRef ? 2 : 3)'))
  check('出图始终 followProductRefs', clientSrc.includes('followProductRefs: true'))
  check('主图最多 1 张实拍', clientSrc.includes('const REF_MAX_MAIN = 1'))
  check('其他图最多 2 张实拍', clientSrc.includes('const REF_MAX_OTHER = 2'))
  check('不再一次送 3/4 张实拍', !clientSrc.includes('layoutRef ? 3 : 4'))
  check('主图最多 2 张参考（竞品+实拍）', clientSrc.includes('references.slice(0, 2)'))
  check('非主图只送实拍', clientSrc.includes('productList.slice(0, REF_MAX_OTHER)'))
  check('不再把已生成主图当参考', !clientSrc.includes('anchored && productList.length === 0'))
  check('slot 落盘 ref_names', clientSrc.includes('ref_names: slotRefNames(slot)'))
  const follow = composePrompt({
    slot: { kind: 'scene', prompt: '打开内胆', text_ru: 'Порядок' },
    style: '',
    product: '松木盒',
    anchored: true,
    hasProductRefs: true,
    hasTemplateRefs: false,
    followProductRefs: true,
  })
  check('非主图重做文字排版', follow.includes('Redesign the graphic layout') && follow.includes('match its shape, color, camera angle'))
  check('不把已生成主图当构图', !follow.includes('previously generated main image'))
  const normal = composePrompt({
    slot: { kind: 'scene', prompt: '场景', text_ru: '' },
    style: '',
    product: '松木盒',
    anchored: true,
    hasProductRefs: true,
    hasTemplateRefs: false,
    followProductRefs: false,
  })
  check('未跟实拍构图时仍锁外形', normal.includes('Do not copy product shape from the previously generated main image'))
}

console.log('\n[11] 不含美妆报告')
{
  const promptsDir = path.join(pluginRoot, 'prompts')
  const names = fs.readdirSync(path.join(promptsDir, 'recipes'))
  check('没有 beauty recipe 文件', !names.some(name => /beauty/i.test(name)))
  const planner = fs.readFileSync(path.join(promptsDir, 'planner.js'), 'utf8')
  check('planner 不引用美妆报告', !planner.includes('beauty'))
  check('planner 不引用信息图配方', !planner.includes('infographic-engine'))
  check('planner 不引用摄影配方', !planner.includes('realistic-photography'))
  check('planner 不引用规格板配方', !planner.includes('document-publishing'))
  check('planner 不引用室内空间配方', !planner.includes('architecture-space'))
}

console.log('\n[12] 出图词去掉自由发挥')
{
  const clientSrc = fs.readFileSync(path.join(pluginRoot, 'client.js'), 'utf8')
  const composerSrc = fs.readFileSync(path.join(pluginRoot, 'prompts', 'composer.js'), 'utf8')
  const recipesDir = path.join(pluginRoot, 'prompts', 'recipes')
  const recipeText = fs.readdirSync(recipesDir).map(name => fs.readFileSync(path.join(recipesDir, name), 'utf8')).join('\n')
  check('composer 不含 designed freely', !composerSrc.includes('designed freely') && !composerSrc.includes('Design this shot freely'))
  check('client 出图不含 designed freely', !clientSrc.includes('designed freely') && !clientSrc.includes('Design this shot freely'))
  check('配方不含 designed freely', !recipeText.includes('designed freely'))
  check('client 文案不再说自由发挥', !clientSrc.includes('自由发挥'))
  check('规划要求禁止重绘', system.includes('禁止重拍或脑补一件相似货'))
}

console.log('\n[13] workbench 落盘类目')
{
  const serverSrc = fs.readFileSync(path.join(workbenchRoot, 'server.js'), 'utf8')
  const stylesSrc = fs.readFileSync(path.join(workbenchRoot, 'lib', 'styles.js'), 'utf8')
  check('normalizeProcessCategory', serverSrc.includes('function normalizeProcessCategory'))
  check('新建草稿默认 general', serverSrc.includes("category: 'general'"))
  check('PATCH 写入 category', serverSrc.includes('proc.images.category = normalizeProcessCategory(images.category)'))
  check('详情输出 category', serverSrc.includes('category: normalizeProcessCategory(proc.images.category)'))
  check('风格默认稿要大标题+小标题', stylesSrc.includes('一行大标题') && stylesSrc.includes('一行小标题'))
  check('画面文案来自已定标题和详情', stylesSrc.includes('画面上的俄语必须来自本商品已定的俄文标题和详情'))
  check('风格默认稿不再自由发挥', stylesSrc.includes('禁止重绘或换款') && !stylesSrc.includes('气质和主图统一即可'))
  check('旧风格稿会迁移', stylesSrc.includes('function migrateStylePrompt') && serverSrc.includes("require('./lib/styles')"))
  check('新建草稿带 ref_names', serverSrc.includes("ref_names: [], file: '', size: 0, generated_at: null"))
  check('详情输出 ref_names', serverSrc.includes('ref_names: readSlotRefNames(slot, null, slot.kind)'))
  check('PATCH 写入 ref_names', serverSrc.includes('ref_names: readSlotRefNames(input, previous, kind)'))
  check('旧 ref_name 读成数组', serverSrc.includes('旧的 slot.ref_name 读成 [ref_name]'))
}

console.log('\n[14] 主图版式只跟参考图，不跟规划编的构图')
{
  const clientSrc = fs.readFileSync(path.join(pluginRoot, 'client.js'), 'utf8')
  const indexSrc = fs.readFileSync(path.join(pluginRoot, 'index.js'), 'utf8')
  const plannerSrc = fs.readFileSync(path.join(pluginRoot, 'prompts', 'planner.js'), 'utf8')
  check('规划禁止编造主图构图', plannerSrc.includes('禁止在 prompt 里编造构图'))
  check('规划主图只补材质颜色', plannerSrc.includes('然后只补本商品材质和颜色'))
  check('规划不让根据文件名编构图', indexSrc.includes('主图不要根据文件名编构图'))
  check('主图竞品参考图排第一', clientSrc.includes("if (layoutRef) references.push(await referenceFrom(API + layoutRef.src, 'template-main'))"))
  check('主图实拍排在竞品后面', clientSrc.includes('references.push(...productList)'))
  check('client 同步 MAIN_REF_ORDER', clientSrc.includes(MAIN_REF_ORDER))
  const mainFollow = composePrompt({
    slot: { kind: 'main', prompt: '左侧深蓝色块右侧放商品', text_ru: 'LED' },
    style: '冷色科技',
    product: '氛围灯',
    anchored: false,
    hasProductRefs: true,
    hasTemplateRefs: true,
    followProductRefs: true,
  })
  check('主图跟实拍时版式仍跟竞品', mainFollow.includes('LAYOUT still comes from competitor Image 1'))
  check('主图实拍不当成构图主参考', !mainFollow.includes('PRIMARY composition reference'))
  check('主图风格不当成构图', mainFollow.includes('Template mood only') && !mainFollow.includes('Template direction:'))
  check('主图忽略规划里的色块分区', mainFollow.includes('IGNORE any layout') && mainFollow.includes('左侧深蓝色块右侧放商品'))
  const mainNoRef = composePrompt({
    slot: { kind: 'main', prompt: '棚拍主视觉', text_ru: 'LED' },
    style: '',
    product: '氛围灯',
    anchored: false,
    hasProductRefs: true,
    hasTemplateRefs: false,
  })
  check('没有竞品参考图时主图仍用 Composition', mainNoRef.includes('Composition: 棚拍主视觉'))
}

console.log('\n[15] 非主图跟参考图文案，不吃套图风格')
{
  const clientSrc = fs.readFileSync(path.join(pluginRoot, 'client.js'), 'utf8')
  const indexSrc = fs.readFileSync(path.join(pluginRoot, 'index.js'), 'utf8')
  const plannerSrc = fs.readFileSync(path.join(pluginRoot, 'prompts', 'planner.js'), 'utf8')
  const otherPlan = buildImagePromptSystem([{ key: 's2', kind: 'feature', label: '卖点图 1' }], { copyFromRef: true })
  check('非主图规划译参考图中文', otherPlan.includes('必须翻译参考图上已有的中文或英文'))
  check('非主图说明逐条保留', otherPlan.includes('尽量逐条保留'))
  check('非主图排版重新设计', otherPlan.includes('排版重新设计'))
  check('非主图规划不从详情另编', otherPlan.includes('不要从商品详情另编'))
  check('非主图规划不含主图两行', !otherPlan.includes('必须摘自用户消息里的「已定的俄文标题」') && !otherPlan.includes('  主图：恰好两行'))
  check('planner 支持 copyFromRef', plannerSrc.includes('copyFromRef'))
  check('非主图规划不传 style_prompt', clientSrc.includes('style_prompt: isMainSlot(slotList[0]) && styleObj'))
  check('规划 payload 带参考图 src', clientSrc.includes("src: image.src || ''"))
  check('图库主图点 1 张', clientSrc.includes('点 1 张实拍，赋给当前图位'))
  check('图库其他最多 2 张', clientSrc.includes('最多 2 张实拍（通常 1 张）'))
  check('风格说明只作用于主图', clientSrc.includes('这段提示词和参考主图只作用于主图'))
  check('参考主图选择只在主图出现', clientSrc.includes("focusMain && h('div', { className: 'gme-template-select'"))
  check('生成按钮旁写出原因', clientSrc.includes('gme-slot-reason'))
  check('生图未开通说人话', clientSrc.includes('还没在火山方舟开通'))
  check('主图操作一直可见', clientSrc.includes('.gme-tile-wrap.cover .gme-tile-tools'))
  check('非主图规划不要风格词', indexSrc.includes('不要使用套图风格词'))
  const featureStyled = composePrompt({
    slot: { kind: 'feature', prompt: '侧光', text_ru: 'USB' },
    style: '气质偏科技',
    product: '氛围灯',
    anchored: false,
    hasProductRefs: true,
    hasTemplateRefs: true,
    followProductRefs: true,
  })
  check('非主图出图无 Template direction', !featureStyled.includes('Template direction:') && !featureStyled.includes('Template mood'))
  check('非主图出图重做文字排版', featureStyled.includes('Redesign the graphic layout'))
  const mainStyled = composePrompt({
    slot: { kind: 'main', prompt: '棚拍', text_ru: 'LED' },
    style: '气质偏科技',
    product: '氛围灯',
    anchored: false,
    hasProductRefs: true,
    hasTemplateRefs: false,
  })
  check('主图无竞品时仍可带风格词', mainStyled.includes('Template direction: 气质偏科技'))
}

console.log('\n[16] DeepSeek 看不了图时规划走文字')
{
  const indexSrc = fs.readFileSync(path.join(pluginRoot, 'index.js'), 'utf8')
  check('探测模型是否看图', indexSrc.includes('function modelAcceptsImages'))
  check('看图能力看 inputModalities', indexSrc.includes("inputModalities.includes('image')"))
  check('看不了图就不附参考图', indexSrc.includes('!isMainPlan && vision ? await loadRefImages'))
  check('传图失败会去掉图重试', indexSrc.includes('isImageTransportError') && indexSrc.includes('streamComplete(llm, route, system, user, maxTokens, [], effort)'))
  check('transport failed 转中文', indexSrc.includes('当前模型看不了参考图或连不上'))
  check('看不了图时提示按文件名译', indexSrc.includes('当前模型看不了参考图像素'))
  check('未指定模型时优先 Flash', indexSrc.includes('function preferFlashRoute') && indexSrc.includes("'deepseek-flash'"))
  check('Flash 规划直连官方 chat/completions', indexSrc.includes('completeFlashVision') && indexSrc.includes('/chat/completions'))
  check('Flash 看图用 image_url', indexSrc.includes("type: 'image_url'"))
}

if (failures) {
  console.log(`\n结果：${failures} 项失败 ❌`)
  process.exit(1)
}
console.log('\n结果：全部通过 ✅\n')
