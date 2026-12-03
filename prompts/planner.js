/**
 * 规划 LLM 的 system prompt：只注入本批图位用到的配方。
 */
import { MAIN_LEAD, WB_CONSTRAINTS } from './shared.js'
import { normalizeCategory, resolveRecipe } from './resolve.js'
import * as product from './recipes/product-commerce-visual.js'

export const RECIPES = {
  [product.ID]: product,
}

export function shotGuide(kind, category = 'general') {
  const recipe = RECIPES[resolveRecipe(kind, category)]
  return (recipe && (recipe.SHOTS[kind] || recipe.SHOTS.custom)) || product.SHOTS.custom
}

function uniqueRecipes(rows) {
  const seen = new Set()
  const list = []
  for (const row of rows) {
    if (seen.has(row.recipeId)) continue
    seen.add(row.recipeId)
    list.push(row.recipe)
  }
  return list
}

export function resolveSlotRows(slots, category = 'general') {
  const cat = normalizeCategory(category)
  return (Array.isArray(slots) ? slots : []).map(slot => {
    const kind = slot?.kind || 'custom'
    const recipeId = resolveRecipe(kind, cat)
    const recipe = RECIPES[recipeId]
    const shot = recipe.SHOTS[kind] || recipe.SHOTS.custom || recipe.SHOTS.scene || Object.values(recipe.SHOTS)[0]
    return { slot, kind, recipeId, recipe, shot }
  })
}

export function buildImagePromptSystem(slots = [], options = {}) {
  const mainLead = options.mainLead || MAIN_LEAD
  const rows = resolveSlotRows(slots, options.category)
  const recipes = uniqueRecipes(rows)
  const recipeBlocks = recipes.map(recipe => [
    `【配方 ${recipe.ID}】`,
    '原始配方：',
    recipe.TEMPLATE,
    `填槽字段：${recipe.FIELDS}`,
    '避坑：',
    ...recipe.PITFALLS.map(line => `- ${line}`),
  ].join('\n'))
  const shotLines = rows.map(({ slot, kind, recipeId, shot }) => {
    const key = slot?.key ? ` key=${slot.key}` : ''
    const label = shot?.label || kind
    const fill = shot?.fill || ''
    const lock = shot?.lock || ''
    return `- kind=${kind}（${label}）${key} 配方=${recipeId}：${fill} ${lock}`
  })
  const hasMain = rows.some(row => row.kind === 'main')
  const copyFromRef = Boolean(options.copyFromRef)
  const featureCount = rows.filter(row => row.kind === 'feature').length
  const textRuBlock = copyFromRef
    ? [
        '- text_ru：必须翻译参考图上已有的中文或英文。实拍上的说明尽量逐条保留，译成俄文，一条一行，不要删成一句。不要从商品详情另编。不含品牌名。',
        '- 这优先于图位说明里的「只留一句」。图上没有成段说明时，才按图位写短句：卖点图一句（2～7 词）；场景图一句使用场景；尺寸图写关键尺寸，如 "Длина 30 см"；细节图和自定图可留空。',
      ]
    : [
        '- text_ru：画面上要印的俄文，必须摘自用户消息里的「已定的俄文标题」和「已定的俄文详情」，不要另编热词，不含品牌名。',
        '  主图：恰好两行，用 \\n 分隔。第一行大标题（标题里的核心词，2～6 词），第二行小标题（使用场景或一条关键规格，3～8 词）。不要第三行，不要参数表。',
        '  卖点图：一条卖点短句（2～7 词）；同一套里两张卖点必须不同。',
        '  场景图：使用场景短句。',
        '  尺寸图：关键尺寸，如 "Длина 30 см"。',
        '  细节图：材质或工艺短词。',
      ]
  return [
    copyFromRef
      ? '你是 Wildberries 商品图的美术指导，根据参考实拍规划这一张竖版 3:4 图片。不要套用整套风格词。'
      : '你是 Wildberries 商品主图与卖点图的美术指导，要为同一个商品规划风格统一的竖版 3:4 图片。',
    '每个图位必须使用下面指定的配方填槽，不要换成其他模板，不要写成随笔。',
    'prompt 里先写死：商品必须是采集实拍那一件，禁止重拍或脑补一件相似货。',
    copyFromRef
      ? '下面会附上参考实拍。读图上的说明文字并逐条翻译。商品外形、颜色和拍摄角度必须跟实拍。文字和色块的排版重新设计，不要照抄实拍原来的中文排版。'
      : '主图看不见参考图像素，禁止在 prompt 里编造构图、色块分区、标题左右位置或背景颜色。主图 prompt 只准写：版式完全跟参考主图走；本商品材质和颜色；俄文两行放在参考图原标题位置。具体排版作出图模型看参考图。',
    ...WB_CONSTRAINTS,
    ...recipeBlocks,
    '按图位填槽：',
    ...(shotLines.length ? shotLines : ['- （无图位）']),
    !copyFromRef && featureCount >= 2 ? '同一套里每张卖点图的卖点必须不同。' : '',
    '为每个图位输出三项：',
    ...textRuBlock,
    copyFromRef
      ? '- prompt：中文画面描述，必须是中文。写明重新设计后的排版：文字层级、色块和留白。商品外形和拍摄角度用实拍。不要出现品牌、logo、水印。'
      : '- prompt：中文画面描述，必须是中文，不要英文句子。不要出现品牌、logo、水印。主图不要写构图分区；其他图位按配方填槽写全。',
    '- recipe_id：与上面指定的配方 ID 完全一致。',
    hasMain && !copyFromRef ? `主图（kind=main）的 prompt 必须一开头就写明：${mainLead}然后只补本商品材质和颜色，禁止再写构图、色块分区或标题位置。` : '',
    '只输出 JSON 数组，不要任何解释或 Markdown 代码块：[{"key":"...","text_ru":"...","prompt":"...","recipe_id":"..."}]',
  ].filter(Boolean).join('\n')
}
