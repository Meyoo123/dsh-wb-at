/**
 * 兼容入口：主图配方已拆到 recipes/，规划与出图分别在 planner.js / composer.js。
 */
export { MAIN_LEAD, WB_CONSTRAINTS, SHARED_COMPOSE_CONSTRAINTS, IDENTITY_LOCK_EN } from './shared.js'
export { TEMPLATE, JSON_SHAPE, PITFALLS, SHOTS } from './recipes/product-commerce-visual.js'
export { buildImagePromptSystem, shotGuide, RECIPES } from './planner.js'
export { composePrompt, KIND_HINT, COMPOSE_CONSTRAINTS, HOME_SCENE_HINT, MAIN_REF_ORDER } from './composer.js'
export { resolveRecipe, normalizeCategory, CATEGORIES } from './resolve.js'
