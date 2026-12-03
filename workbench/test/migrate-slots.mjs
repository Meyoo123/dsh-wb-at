/**
 * 单元测试：旧 8 栏套图迁移为 6 栏。
 * 用法：node test/migrate-slots.mjs
 */

let failures = 0;

function check(name, ok, detail = '') {
  if (ok) {
    console.log(`  ✓ ${name}`);
  } else {
    failures += 1;
    console.log(`  ✗ ${name} ${detail}`);
  }
}

const DEFAULT_IMAGE_SLOTS = [
  ['main', '主图'], ['feature', '卖点图 1'], ['feature', '卖点图 2'],
  ['scene', '场景图'], ['detail', '细节图'], ['size', '尺寸图'],
];
const OLD_DEFAULT_SLOT_KINDS = ['main', 'feature', 'feature', 'feature', 'scene', 'size', 'detail', 'package'];

function isOldDefaultSlots(slots) {
  if (!Array.isArray(slots) || slots.length !== 8) return false;
  const labels = slots.map(slot => slot && slot.label);
  return labels.includes('卖点图 3') && labels.includes('包装图');
}

function migrateProcessSlots(slots) {
  if (!isOldDefaultSlots(slots)) return slots;
  const byLabel = new Map(slots.map(slot => [slot.label, slot]));
  return DEFAULT_IMAGE_SLOTS.map(([kind, label], index) => {
    const previous = byLabel.get(label);
    return {
      key: (previous && previous.key) || `s${index + 1}`,
      kind,
      label,
      text_ru: previous ? previous.text_ru : '',
      prompt: previous ? previous.prompt : '',
      file: previous ? previous.file : '',
      size: previous ? previous.size : 0,
      generated_at: previous ? previous.generated_at : null,
    };
  });
}

function oldSlots(extra = {}) {
  const labels = ['主图', '卖点图 1', '卖点图 2', '卖点图 3', '场景图', '尺寸图', '细节图', '包装图'];
  return OLD_DEFAULT_SLOT_KINDS.map((kind, index) => ({
    key: `s${index + 1}`,
    kind,
    label: labels[index],
    text_ru: extra[labels[index]] ? extra[labels[index]].text_ru || '' : '',
    prompt: extra[labels[index]] ? extra[labels[index]].prompt || '' : '',
    file: extra[labels[index]] ? extra[labels[index]].file || '' : '',
    size: extra[labels[index]] ? extra[labels[index]].size || 0 : 0,
    generated_at: extra[labels[index]] ? extra[labels[index]].generated_at || null : null,
  }));
}

console.log('\n套图栏位迁移单元测试\n');

console.log('[1] 识别旧 8 栏');
check('完整旧 8 栏会被识别', isOldDefaultSlots(oldSlots()) === true);
check('已经是 6 栏不迁移', isOldDefaultSlots(DEFAULT_IMAGE_SLOTS.map(([kind, label]) => ({ kind, label }))) === false);
check('空数组不迁移', isOldDefaultSlots([]) === false);
check('null 不迁移', isOldDefaultSlots(null) === false);

console.log('\n[2] 迁移结果');
{
  const next = migrateProcessSlots(oldSlots());
  check('变成 6 栏', next.length === 6);
  check('顺序：主图/卖点1/卖点2/场景/细节/尺寸', next.map(s => s.label).join('|') === '主图|卖点图 1|卖点图 2|场景图|细节图|尺寸图');
  check('去掉卖点图 3', next.every(s => s.label !== '卖点图 3'));
  check('去掉包装图', next.every(s => s.kind !== 'package' && s.label !== '包装图'));
}

console.log('\n[3] 保留同名栏位内容');
{
  const next = migrateProcessSlots(oldSlots({
    '主图': { text_ru: 'Главное', prompt: '主图描述', file: 'main.jpg', size: 12, generated_at: 't1' },
    '细节图': { prompt: '细节特写' },
    '包装图': { prompt: '包装不要保留', file: 'pack.jpg' },
  }));
  const main = next.find(s => s.label === '主图');
  const detail = next.find(s => s.label === '细节图');
  check('主图文案保留', main.text_ru === 'Главное' && main.prompt === '主图描述');
  check('主图文件保留', main.file === 'main.jpg' && main.size === 12);
  check('细节图描述保留（旧顺序在尺寸图之后）', detail.prompt === '细节特写');
  check('包装图内容丢弃', next.every(s => s.file !== 'pack.jpg'));
}

console.log('\n[4] 包装图类型已变成 custom 也能迁');
{
  const slots = oldSlots();
  slots[7].kind = 'custom';
  const next = migrateProcessSlots(slots);
  check('仍识别为旧 8 栏', isOldDefaultSlots(slots) === true);
  check('变成 6 栏', next.length === 6);
  check('去掉包装图', next.every(s => s.label !== '包装图'));
}

console.log('\n[5] 非旧 8 栏原样返回');
{
  const custom = [{ key: 'c1', kind: 'custom', label: '自定图' }];
  check('自定义栏位不改', migrateProcessSlots(custom) === custom);
}

if (failures) {
  console.log(`\n结果：${failures} 项失败 ❌`);
  process.exit(1);
}
console.log('\n结果：全部通过 ✅\n');
