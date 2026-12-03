/**
 * 所有套图配方共用的 WB 站点层。
 * 配方文件只描述「这一张怎么画」，这里锁死站点规则。
 */

export const MAIN_LEAD = '主图版式必须严格跟参考主图走，不要抄参考图里的商品和文字。规划时看不见参考图像素，禁止在 prompt 里编造构图、色块分区、标题左右位置或背景颜色。参考图有副标题区就填小标题，没有就在大标题正下方加一行更小的小标题，不要铺成参数表。商品必须保持采集实拍的真实样子，外形、颜色、材质和细节不得变形、换款或美化失真。'

export const WB_CONSTRAINTS = [
  'Wildberries 俄罗斯站竖版 3:4 商品图，不是详情长图。',
  '画面上另加的文案只允许俄语短句。不要另加品牌、logo、水印、中文或英文广告词。商品上原有的外文是商品的一部分，照实拍保留，不要涂白。',
  '商品外形、颜色、材质只能来自采集实拍，禁止重绘、换款或脑补一件相似货。主图版式必须跟参考主图；其他图位的背景、色块和俄文位置可以改。',
]

export const IDENTITY_LOCK_EN = 'The collected product photos are the ground truth. Keep the real item\'s exact shape, color, material and details. Do not distort, beautify, restyle, redraw or replace it. The product itself may not change.'

export const SHARED_COMPOSE_CONSTRAINTS = [
  'Never redraw or invent the product. Keep the exact item from the collected product photos.',
  'Do not copy product shape from any previously generated image. Only the collected product photos define the item.',
  'Call out material texture and lighting (softbox, side light, or rim light); without lighting the shot looks cheap.',
  'Do not cover the product with badges, promo clutter or a specification sheet.',
  'No random extra props that weaken product recognition.',
]
