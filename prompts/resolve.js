/**
 * 图位一律走电商配方。场景固定为生活方式，不再按类目换模板。
 */

export const CATEGORIES = ['general', 'home']

export function normalizeCategory(value) {
  return value === 'home' ? 'home' : 'general'
}

export function resolveRecipe(_kind, _category = 'general') {
  return 'product-commerce-visual'
}
