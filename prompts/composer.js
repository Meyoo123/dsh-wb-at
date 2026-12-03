/**
 * 出图脚手架：按已解析的配方拼英文 prompt。
 * 商品身份永远先于配方：版式可改，外形不能编。
 * 主图版式只认参考图第 1 张，规划文案里的构图作废。
 */
import { SHARED_COMPOSE_CONSTRAINTS, IDENTITY_LOCK_EN } from './shared.js'
import { resolveRecipe } from './resolve.js'
import { RECIPES } from './planner.js'

export const KIND_HINT = { ...RECIPES['product-commerce-visual'].COMPOSE_HINT }

export const HOME_SCENE_HINT = KIND_HINT.scene

export const COMPOSE_CONSTRAINTS = SHARED_COMPOSE_CONSTRAINTS

export const MAIN_REF_ORDER = 'Reference images in order: Image 1 is the competitor MAIN listing. Copy its LAYOUT exactly (color blocks, title placement, information density). Ignore the product, brand and text in Image 1. Images after Image 1 are the real product — use them for identity only, not for layout. If any later text describes a different layout, ignore that text and follow Image 1.'

function hintFor(kind, recipe) {
  return (recipe.COMPOSE_HINT && (recipe.COMPOSE_HINT[kind] || recipe.COMPOSE_HINT.custom || recipe.COMPOSE_HINT.scene))
    || KIND_HINT[kind]
    || KIND_HINT.custom
}

export function composePrompt({
  slot, style, product, anchored, hasProductRefs, hasTemplateRefs, followProductRefs, category,
}) {
  const kind = slot.kind || 'custom'
  const recipeId = slot.recipe_id || resolveRecipe(kind, category)
  const recipe = RECIPES[recipeId] || RECIPES['product-commerce-visual']
  const hint = hintFor(kind, recipe)
  const isMain = kind === 'main'
  const extraConstraints = recipe.COMPOSE_CONSTRAINTS || []
  return [
    `Wildberries marketplace product card, vertical 3:4 format. Product: ${product}.`,
    hasProductRefs
      ? IDENTITY_LOCK_EN
      : 'No product photos were provided. Still do not invent a different item; keep the real product undistorted.',
    isMain && hasTemplateRefs ? MAIN_REF_ORDER : '',
    followProductRefs && hasProductRefs && isMain
      ? 'The product photos are for identity and how the item is opened or worn. LAYOUT still comes from competitor Image 1, not from the product photos.'
      : '',
    followProductRefs && hasProductRefs && !isMain
      ? 'The selected product photos define the product itself: match its shape, color, camera angle, and how it is opened or worn. Redesign the graphic layout of text blocks, color panels and spacing. Do not copy the original text placement.'
      : '',
    hasProductRefs && !followProductRefs && !isMain
      ? 'The collected product photos define the ONLY allowed product. You may change background, color blocks and labels. Do not redraw the product or generate a similar item.'
      : '',
    `This shot uses recipe=${recipeId}. ${hint}.`,
    isMain && hasTemplateRefs
      ? 'Another reference is the competitor MAIN listing image. Use it for LAYOUT ONLY: match color blocks, headline and subtitle placement, information density and overall style. If the reference has a subtitle zone, fill it; otherwise put one smaller subtitle under the headline. Ignore the competitor product shape. Do not copy the competitor product, brand, logo or any written text from the reference.'
      : '',
    !isMain
      ? 'Do not copy the competitor main-image layout.'
      : '',
    anchored && !followProductRefs
      ? 'Keep the set consistent in color palette, typography and lighting. Do not copy product shape from the previously generated main image.'
      : '',
    slot.prompt
      ? (isMain && hasTemplateRefs
        ? `Product notes only (IGNORE any layout, color-block or title-position described here; layout comes from reference image 1): ${slot.prompt}`
        : `Composition: ${slot.prompt}`)
      : '',
    style && isMain
      ? (hasTemplateRefs
        ? `Template mood only, do not override Image 1 layout: ${style}`
        : `Template direction: ${style}`)
      : '',
    slot.text_ru
      ? (isMain
        ? `Render this Russian copy exactly as two lines. Line 1 is the large headline, line 2 is the smaller subtitle under it: ${JSON.stringify(slot.text_ru)}. Place both lines where Image 1 places its titles. Do not add a third poster line or any other advertising text. Keep lettering that is already printed on the product.`
        : `Render every Russian line below, in order, with correct Cyrillic spelling. Keep each line legible and do not cover the product. Redesign the text layout rather than copying the reference poster: ${JSON.stringify(slot.text_ru)}. Do not add any other advertising text. Keep lettering that is already printed on the product.`)
      : 'Do not put any advertising text on the image. Keep lettering that is already printed on the product.',
    ...SHARED_COMPOSE_CONSTRAINTS,
    ...extraConstraints,
    'Do not add logos, brand names, watermarks, or extra Chinese or English advertising copy. Foreign text already printed on the product is part of the product: keep it exactly as in the collected photo. Do not erase it or leave a blank patch.',
  ].filter(Boolean).join('\n')
}
