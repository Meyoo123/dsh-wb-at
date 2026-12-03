/**
 * 卖点图配方。只服务 kind=feature。
 * 来源：awesome-gpt-image-2 infographic-engine；WB 把 3～5 模块压成「一张只讲 1 个卖点」。
 */

export const ID = 'infographic-engine'

export const TEMPLATE = [
  '生成[商品名]卖点信息图，只讲卖点[这一条卖点]。',
  '结构：商品主体 + 1 个俄语短标题 + 可选 1 个图标或箭头。',
  '信息层级：商品最大，标签短，留白多。用色块区分，不要长段正文。',
  '风格：与主图配色统一，不要海报大字，不要 3-5 个百科模块。',
  '输出：竖版 3:4 电商卖点图。',
].join('\n')

export const FIELDS = '这一条卖点、商品主体位置、1 个短标签、色块或箭头、留白、与主图配色'

export const PITFALLS = [
  '一张只讲 1 个卖点，禁止把多个卖点堆进同一张。',
  '避免把长段正文塞进画面。',
  '先限制模块数量（最多 1 主模块 + 2 个小标注），再补视觉细节。',
]

export const SHOTS = {
  feature: {
    label: '卖点图',
    fill: '用信息图配方填：这张只讲 1 个卖点。商品为主体，附加元素是这一条卖点的俄文短句，可选一个图标或箭头。不要 3-5 宫格百科。',
    lock: '不模仿参考主图排版。商品必须是采集实拍那一件，只改色块和标签，禁止重绘商品。同一套里两张卖点图的卖点必须不同。',
  },
}

export const COMPOSE_HINT = {
  feature: 'selling-point card that explains one single benefit. Do not copy the competitor main-image layout. Keep the real collected product as the hero; change only color blocks and one benefit label. Do not redraw the product. At most one icon or arrow; generous whitespace; no 3-5 encyclopedia modules',
}

export const COMPOSE_CONSTRAINTS = [
  'One benefit only; do not fill the frame with 3-5 encyclopedia modules or long paragraphs.',
]
