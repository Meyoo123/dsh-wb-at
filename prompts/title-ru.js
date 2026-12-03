/**
 * WB 俄文标题配方：核心词前置 + 场景或卖点 + 规格，压进 60 字符。
 */

export const TITLE_MAX = 60

export function buildTitleSystem(brands = []) {
  return [
    '你是 Wildberries 俄罗斯站的资深运营，负责把 1688 商品改写成俄文搜索标题。',
    '只输出两行，不要引号、解释、序号或 Markdown：',
    `第一行：俄文标题，不超过 ${TITLE_MAX} 个字符（含空格），越接近 ${TITLE_MAX} 越好但绝不能超；这一行不要出现中文。`,
    '第二行：这句标题的中文回译，给不会俄文的卖家看，短句即可，不要解释。',
    '结构（按搜索权重从前往后，俄语通顺短句，不要中文空格堆词）：',
    '1. 核心词必须放最前面：买家搜索时最可能用的类目词（如 органайзер、термос），不要把材质或形容词放在核心词前面。',
    '2. 场景或核心卖点只留更会搜的那一个：场景如 для дома / для кухни / для путешествий；卖点必须具体（большой объём、складной），禁止「优质」「лучший」「№1」「оригинал」等空话。',
    '3. 一条具体规格：尺寸、数量或颜色（50 л、25x19 см、белый）。没有把握的规格不要编。',
    '60 字装不下四段时：核心词必留，场景和卖点二选一，规格有空再留。不要重复同一材质（不要同时 деревянная 和 из сосны）。',
    '去掉一切品牌名、商标、店铺名、型号代码和中文。',
    brands.length ? `以下词视为品牌，绝不能出现：${brands.join('、')}` : '',
  ].filter(Boolean).join('\n')
}

export function parseKeywordSeeds(raw) {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/[,，;；、\n]+/)
    .map(part => part.replace(/^[-*\d.]+\s*/, '').trim())
    .filter(part => part && !/[\u4e00-\u9fff]/.test(part))
    .slice(0, 3)
}

export function buildTitleUser(facts, { current = '', keywords = [] } = {}) {
  const lines = [facts]
  const picked = (Array.isArray(keywords) ? keywords : [])
    .map(item => ({
      query: String(item?.query || item || '').trim(),
      volume: Number(item?.volume) || 0,
    }))
    .filter(item => item.query)
    .slice(0, 5)
  if (picked.length) {
    lines.push(
      '关键词调研结果（搜索量从高到低）。优先把与本品相符、搜索量最高的词用在核心词或场景里，不得生造热词，不要堆进不相关的词：',
      picked.map((item, index) => `${index + 1}. ${item.query}${item.volume ? `（搜索量 ${item.volume}）` : ''}`).join('\n'),
    )
  }
  if (current) {
    const trimmed = String(current).trim()
    if (trimmed.length > TITLE_MAX) {
      lines.push(
        `当前俄文标题有 ${trimmed.length} 个字符，已经超过 ${TITLE_MAX}：${trimmed}`,
        `必须删短到 ${TITLE_MAX} 个字符以内（含空格）。核心词留在最前面，优先删掉场景或规格。不要原样返回这句超长标题。`,
      )
    } else {
      lines.push(`当前俄文标题（可在此基础上改进）：${trimmed}`)
    }
  }
  lines.push('请输出两行：俄文标题，然后中文回译。')
  return lines.filter(Boolean).join('\n\n')
}

export function parseTitleReply(raw) {
  const lines = String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .split(/\r?\n/)
    .map(line => line.replace(/^(标题|title|название|中文|回译)\s*[:：]\s*/i, '').replace(/^["'«“]+|["'»”]+$/g, '').trim())
    .filter(Boolean)
  const ru = lines.find(line => !/[\u4e00-\u9fff]/.test(line)) || ''
  const zh = lines.find(line => /[\u4e00-\u9fff]/.test(line)) || ''
  return { ru: ru.slice(0, 200), zh: zh.slice(0, 80) }
}
