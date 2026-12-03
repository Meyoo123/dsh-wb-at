/**
 * 电商配方。六图位都走这一份，不再路由到信息图 / 摄影 / 规格板 / 室内空间。
 * 来源：awesome-gpt-image-2 product-commerce-visual。
 */

export const ID = 'product-commerce-visual'

export const TEMPLATE = [
  '生成[商品名]电商主图，卖点为[卖点1]、[卖点2]。',
  '场景：[纯色棚拍/生活方式场景]，镜头：[特写/半身/全景]。',
  '材质细节：[材质关键词]，灯光：[柔光/侧光/轮廓光]。',
  '附加元素：[价格角标/卖点icon/促销文案]。',
  '输出：电商平台可直接使用的商品展示图。',
].join('\n')

export const FIELDS = '主图只写材质和颜色、版式完全跟参考主图；卖点/场景/细节/尺寸按各自填槽写场景、镜头、材质、灯光和俄文位置。'

export const JSON_SHAPE = {
  type: 'E-commerce Hero Image',
  product: { name: '', material: '', angle: '' },
  setting: { background: '', lighting: '' },
  copywriting: { badges: [], slogan: '' },
  constraints: 'Commercial photography quality, hyper-realistic textures',
}

export const PITFALLS = [
  '材质和光影是灵魂：必须写明材质质感（磨砂/金属/织物等）和灯光（柔光/侧光/轮廓光），没有光影就会像地摊货。',
  '主图文案恰好两行：大标题一行、小标题一行，摘自已定俄文标题和详情，不要第三行或参数表。',
  '禁止无关道具削弱商品识别。',
]

export const SHOTS = {
  main: {
    label: '主图',
    fill: '不要写构图、色块怎么分、标题在左还是在右。只写：版式完全跟参考主图走；本商品材质和颜色；俄文两行放在参考图原标题位置。不要加价格角标。',
    lock: '规划时看不到参考图，禁止编造具体排版。参考主图只学排版，不要学商品外形。商品必须是采集实拍那一件。',
  },
  feature: {
    label: '卖点图',
    fill: '用配方填：这张只讲 1 个卖点。场景可用色块/图标排版，镜头以商品为主体。附加元素是这一个卖点的俄文短句，不要堆多个卖点。',
    lock: '不模仿参考主图排版。同一套里两张卖点图的卖点必须不同。商品必须是采集实拍那一件，不要重绘。',
  },
  scene: {
    label: '场景图',
    fill: '用配方的「生活方式场景」。实拍里已经有前后层次再写三层：前景略虚，中景是商品本身，完整、比例真实，远景是这个商品真实会用到的环境、虚一点；实拍没有前景就不要加道具。平视或略低机位，不用超广角。光线从侧面和背面来，给商品边缘勾一圈明亮的轮廓光，正面用柔和均匀的补光；亮部和暗部都看得见细节，亮部不溢出。色彩明亮、干净、通透。材质写清楚。附加元素最多一句俄语。',
    lock: '商品仍是采集实拍那一件，不要换款，不要无关人物抢主体。',
  },
  detail: {
    label: '细节图',
    fill: '用配方的材质细节 + 特写镜头：微距，侧光或轮廓光勾材质。附加元素尽量少。',
    lock: '不堆文案，不放生活场景道具。商品必须是采集实拍那一件。',
  },
  size: {
    label: '尺寸图',
    fill: '不用电商主图排版。做成尺寸标注图：细测量线、关键尺寸数字。灯光均匀、背景干净。',
    lock: 'text_ru 必须写清关键尺寸，如 "Длина 30 см"。不要写成主图或卖点海报。商品必须是采集实拍那一件。',
  },
  custom: {
    label: '自定图',
    fill: '按配方写全商品、场景、镜头、材质、灯光；附加元素克制。',
    lock: '气质与整套主图统一。商品必须是采集实拍那一件。',
  },
}

export const COMPOSE_HINT = {
  main: 'hero main image. Copy the competitor listing LAYOUT from reference image 1 exactly: color blocks, headline and subtitle placement, information density. Ignore the competitor product in that image. Put the real collected product into that layout. On-image copy is exactly two Russian lines: a large headline and a smaller subtitle; no third line or spec sheet',
  feature: 'selling-point card that explains one single benefit. Do not copy the competitor main-image layout. Keep the real collected product as the hero; change only color blocks and one benefit label. Do not redraw the product. One benefit label only; material texture and lighting must be explicit',
  scene: 'lifestyle scene showing the real collected product in use. Keep the real product recognizable; no extra props that compete with it; natural lighting. Do not redraw the product',
  size: 'dimension diagram of the real collected product with thin measurement lines and size labels. Even lighting, clean background, not a hero poster. Do not redraw the product',
  detail: 'macro close-up of the real collected product material, texture and craftsmanship. Side or rim light on texture; almost no copy; no lifestyle clutter. Do not invent texture',
  custom: 'marketplace product image using the real collected product, not a similar invented item. Commercial photography quality, explicit material and lighting, no random props',
}

export const COMPOSE_CONSTRAINTS = []
