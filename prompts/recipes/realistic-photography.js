/**
 * 场景图 / 细节图配方。
 * 来源：awesome-gpt-image-2 realistic-photography。
 */

export const ID = 'realistic-photography'

export const TEMPLATE = [
  '拍摄主题：[商品名]，场景为[真实使用场景/材质特写]。',
  '摄影参数：[35-50mm 中全景 / 微距特写]，光线：[自然窗光/侧光/轮廓光]。',
  '质感：跟实拍一致，不要塑料 CGI，不要另做一件货。',
  '只换背景或裁切，商品必须是采集实拍那一件。',
  '输出：竖版 3:4，商品外形不得变形。',
].join('\n')

export const FIELDS = '机位、镜头、光源、质感、背景、商品动作或摆放'

export const PITFALLS = [
  '必须写明镜头和光线，不要只写「真实」。',
  '商业摄影之外避免过度磨皮和塑料高光。',
  '不要无关人物或道具抢主体。',
]

export const SHOTS = {
  scene: {
    label: '场景图',
    fill: '用写实摄影配方：只换使用场景背景，自然窗光或柔和环境光。材质和灯光写清楚。附加元素最多一句俄语。',
    lock: '把实拍商品放进新背景，禁止重拍或脑补一件相似货。不要无关人物抢主体。不要做成信息图或空房间效果图。',
  },
  detail: {
    label: '细节图',
    fill: '用写实摄影的微距档：从实拍里裁特写，侧光或轮廓光勾材质。附加元素尽量少。',
    lock: '从实拍裁切，禁止发明材质。不堆文案，不放生活场景道具。',
  },
}

export const COMPOSE_HINT = {
  scene: 'place the REAL collected product into a simple real-use background. Change background only. Do not redraw or generate a similar item. Natural window or soft ambient light; no extra props that compete with it',
  detail: 'crop or zoom the REAL collected product for a material close-up. Do not invent texture. Side or rim light on the real surface; almost no copy; no lifestyle clutter',
}

export const COMPOSE_CONSTRAINTS = [
  'Specify lens and light; keep believable texture, not plastic CGI.',
]
