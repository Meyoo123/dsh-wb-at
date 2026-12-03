/**
 * 尺寸图配方。只服务 kind=size。
 * 来源：awesome-gpt-image-2 document-publishing；收成一张规格板，不是杂志内页。
 */

export const ID = 'document-publishing'

export const TEMPLATE = [
  '制作商品尺寸规格板。',
  '版面：竖版 3:4，浅底，细线网格，标题/标注层级清楚。',
  '主体：商品居中或侧放，细测量线对齐网格。',
  '文字：仅俄语尺寸，如 "Длина 30 см"，字少而大，禁止密集小字。',
  '输出：一张规格标注图，不是主图或卖点海报。',
].join('\n')

export const FIELDS = '版心与网格、商品位置、测量线、俄语尺寸数字、留白'

export const PITFALLS = [
  '避免密集小字和说明书全文。',
  '图表和尺寸标注必须对齐页面网格。',
  '不要写成主图大标题或卖点海报。',
]

export const SHOTS = {
  size: {
    label: '尺寸图',
    fill: '用文档出版物配方做成尺寸标注图：浅底细线网格、细测量线、关键尺寸数字。灯光均匀。',
    lock: '商品必须是采集实拍那一件，只加测量线和数字。text_ru 必须写清关键尺寸，如 "Длина 30 см"。不要写成主图或卖点海报。',
  },
}

export const COMPOSE_HINT = {
  size: 'dimension plate of the REAL collected product on a clean page grid with thin measurement lines and large size labels. Do not redraw the product. Even lighting, light background, not a hero poster or selling-point infographic',
}

export const COMPOSE_CONSTRAINTS = [
  'Measurement plate on a clean grid; few large numbers, no hero poster.',
]
