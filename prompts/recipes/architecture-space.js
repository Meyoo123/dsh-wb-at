/**
 * 家居类目的场景图叠加。只在 category=home 且 kind=scene 时启用。
 * 来源：awesome-gpt-image-2 architecture-space；必须是「空间里的商品图」，不是空房间。
 */

export const ID = 'architecture-space'

export const TEMPLATE = [
  '生成室内使用场景图，功能定位为[卧室/厨房/玄关/客厅]。',
  '风格：写实家居，材质：[地板/墙面]，光线：[白天窗光]。',
  '视角：人眼平视，禁止夸张透视和建筑概念图。',
  '商品：采集实拍那一件，占画面 35%–55%，位置明确。',
  '输出：空间里的商品图，不是空房间效果图，竖版 3:4。',
].join('\n')

export const FIELDS = '空间功能、人眼平视视角、地面墙面材质、窗光、商品占比与位置'

export const PITFALLS = [
  '概念图之外要避免不合理透视。',
  '不要画空房间、平面图或无关大家具抢主体。',
  '商品必须可识别，占画面约三成到一半。',
]

export const SHOTS = {
  scene: {
    label: '场景图',
    fill: '用建筑与空间配方：真实室内、人眼平视、白天窗光。写明空间功能和地面墙面材质。商品占画面 35%–55%。附加元素最多一句俄语。',
    lock: '只换室内背景，商品外形只来自实拍，禁止重绘。不要空房间效果图、不要平面图、不要夸张透视。',
  },
}

export const COMPOSE_HINT = {
  scene: 'place the REAL collected product into an eye-level furnished room. Change the room only; do not redraw the product. Product occupies 35%-55% of the frame and stays the hero. Natural window light, no impossible perspective, no empty architectural visualization',
}

export const COMPOSE_CONSTRAINTS = [
  'Eye-level interior; product is the hero occupying 35%-55% of the frame.',
]
