'use strict';

const TEMPLATE_BASE = [
  '创建适用于 Wildberries 俄罗斯站的竖版 3:4 商品图。',
  '产品是画面核心，放大展示，整体高级、简洁、有层次、有转化感，符合俄罗斯电商审美。',
  '画面上的俄语必须来自本商品已定的俄文标题和详情，不要另编热词。',
  '主图恰好两行文案：一行大标题（标题里的核心词）+ 一行小标题（使用场景或一条关键规格）。信息密度适中，不要第三行，不要做成详情页或参数表。',
  '参考主图只学排版、色块和文字位置：有副标题区就填小标题，没有就在大标题下加一行更小的字。不复制里面的商品、品牌和文字。',
  '卖点图、场景图、尺寸图和细节图只改背景、色块和标签，商品外形必须跟采集实拍一致，禁止重绘或换款。',
  '不要另加品牌、logo、水印、中文或英文广告词。商品上原有的外文照实拍保留，不要涂白。',
].join('');

const OLD_STYLE_COPY = /一句俄语大标题|少量细节和简洁尺寸|不要把所有参数放进主图|信息密度不能过高|按各自类型自由发挥/;

function templatePrompt(def) {
  const tone = def && def.tone ? String(def.tone).trim() : '';
  return tone ? `${TEMPLATE_BASE}\n${tone}` : '';
}

function migrateStylePrompt(prompt, def) {
  let value = String(prompt || '').trim();
  if (!value) return templatePrompt(def);
  value = value
    .replaceAll('参考组图', '参考主图')
    .replaceAll('竞品参考主图', '参考主图')
    .replaceAll('竞品参考图', '参考主图')
    .replaceAll('竞品主图', '参考主图')
    .replaceAll('竞品图', '参考主图')
    .replaceAll(
      '不要品牌、logo、水印、中文和英文单词。',
      '不要另加品牌、logo、水印、中文或英文广告词。商品上原有的外文照实拍保留，不要涂白。',
    );
  if (!OLD_STYLE_COPY.test(value)) return value;
  const tone = (def && def.tone) || (value.match(/气质偏[^。\n]*。?/) || [])[0] || '';
  return tone ? `${TEMPLATE_BASE}\n${tone}` : TEMPLATE_BASE;
}

function stylePromptsChanged(rawList, nextList) {
  const prev = (Array.isArray(rawList) ? rawList : []).map(item => ({
    id: item && item.id, label: item && item.label, prompt: item && item.prompt,
  }));
  const next = (Array.isArray(nextList) ? nextList : []).map(item => ({
    id: item && item.id, label: item && item.label, prompt: item && item.prompt,
  }));
  return JSON.stringify(prev) !== JSON.stringify(next);
}

module.exports = {
  TEMPLATE_BASE,
  OLD_STYLE_COPY,
  templatePrompt,
  migrateStylePrompt,
  stylePromptsChanged,
};
