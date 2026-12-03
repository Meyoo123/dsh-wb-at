/**
 * dsh-wb-at — DSH 内嵌页（route A）。
 * 浏览器半：向 sidebar 注册「dsh-wb-at」入口，向 main 注册同 key 的全局页面。
 * 页面左侧为 ERP 导航栏（概览/店铺/采集/加工/上品/在售/货盘），
 * 已实现「概览」（使用说明）、「店铺」（WB 店铺授权与上架默认值，workbench /api/shops）、
 * 「采集」（1688 插件采集结果，workbench /api/collect）、「加工」（俄文文案 / SKU 定价 / AI 套图，
 * workbench /api/process，AI 走宿主 /plugins/goldminer-erp/ai，出图走 dsh-image-gen 工作台接口）、
 * 「上品」「在售」（WB 类目 / 特征 / 建卡 / 传图 / 价格 / FBS 库存，workbench /api/listings、/api/wb/*），
 * 「货盘」（从 WB 同步店铺全部卡片，批量改价 / 改库存 / 归档，workbench /api/online）。
 *
 * 注意：无构建步骤，本文件以 window.__ModuleLoader__.load 惰性工厂方式运行，
 * 因此不使用 JSX，全部用 React.createElement（h）；颜色统一用 --dsw-alias-* 主题 token，
 * 金色只留给 Logo 和主按钮（及主图序号），选中用绿，其余用中性层次。
 */
window.__ModuleLoader__.load({
  id: 'dsh-wb-at',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useMemo, useRef } = React

    const PANEL_ID = 'goldminer-erp'
    const API = 'http://127.0.0.1:3000'

    /* ------------------------------- 图标 ------------------------------- */
    const svgIcon = (children) => (size) =>
      h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round',
        strokeLinejoin: 'round', 'aria-hidden': true,
      }, children)

    const NAV = [
      { id: 'overview', label: '概览', icon: svgIcon([
        h('rect', { key: 'a', x: 3.5, y: 3.5, width: 7, height: 7, rx: 1.5 }),
        h('rect', { key: 'b', x: 13.5, y: 3.5, width: 7, height: 7, rx: 1.5 }),
        h('rect', { key: 'c', x: 3.5, y: 13.5, width: 7, height: 7, rx: 1.5 }),
        h('rect', { key: 'd', x: 13.5, y: 13.5, width: 7, height: 7, rx: 1.5 }),
      ]) },
      { id: 'store', label: '店铺', icon: svgIcon([
        h('path', { key: 'a', d: 'M4 9.5 5.5 4.5h13L20 9.5' }),
        h('path', { key: 'b', d: 'M4 9.5v9.5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9.5' }),
        h('path', { key: 'c', d: 'M4 9.5h16' }),
        h('path', { key: 'd', d: 'M9.5 20v-5a2.5 2.5 0 0 1 5 0v5' }),
      ]) },
      { id: 'collect', label: '采集', icon: svgIcon([
        h('path', { key: 'a', d: 'M12 4v10' }),
        h('path', { key: 'b', d: 'M7.5 9.5 12 14l4.5-4.5' }),
        h('path', { key: 'c', d: 'M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15' }),
      ]) },
      { id: 'process', label: '加工', icon: svgIcon([
        h('path', { key: 'a', d: 'M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17Z' }),
        h('path', { key: 'b', d: 'M14 8l2 2' }),
        h('path', { key: 'c', d: 'M19 14.5v4M17 16.5h4' }),
      ]) },
      { id: 'pending', label: '上品', icon: svgIcon([
        h('path', { key: 'a', d: 'M12 15V4.5' }),
        h('path', { key: 'b', d: 'M7.5 9 12 4.5 16.5 9' }),
        h('path', { key: 'c', d: 'M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15' }),
      ]) },
      { id: 'listed', label: '在售', icon: svgIcon([
        h('path', { key: 'a', d: 'M4.5 7.5 12 3.5l7.5 4v9L12 20.5l-7.5-4Z' }),
        h('path', { key: 'b', d: 'm8.5 12 2.5 2.5 4.5-5' }),
      ]) },
      { id: 'online', label: '货盘', icon: svgIcon([
        h('circle', { key: 'a', cx: 12, cy: 12, r: 8.5 }),
        h('path', { key: 'b', d: 'M3.5 12h17' }),
        h('path', { key: 'c', d: 'M12 3.5c2.4 2.6 3.5 5.4 3.5 8.5s-1.1 5.9-3.5 8.5c-2.4-2.6-3.5-5.4-3.5-8.5s1.1-5.9 3.5-8.5Z' }),
      ]) },
    ]

    const GuideIcon = svgIcon([
      h('path', { key: 'a', d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v13.5a1.5 1.5 0 0 0-1.5-1.5H4Z' }),
      h('path', { key: 'b', d: 'M20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v13.5a1.5 1.5 0 0 1 1.5-1.5H20Z' }),
    ])

    const PlusIcon = svgIcon([h('path', { key: 'a', d: 'M12 5v14M5 12h14' })])
    const RefreshIcon = svgIcon([
      h('path', { key: 'a', d: 'M20 11a8 8 0 0 0-14.6-4.5L4 8' }),
      h('path', { key: 'b', d: 'M4 4v4h4' }),
      h('path', { key: 'c', d: 'M4 13a8 8 0 0 0 14.6 4.5L20 16' }),
      h('path', { key: 'd', d: 'M20 20v-4h-4' }),
    ])
    const CloseIcon = svgIcon([h('path', { key: 'a', d: 'M6 6l12 12M18 6 6 18' })])
    const EyeIcon = svgIcon([
      h('path', { key: 'a', d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z' }),
      h('circle', { key: 'b', cx: 12, cy: 12, r: 3 }),
    ])
    const EyeOffIcon = svgIcon([
      h('path', { key: 'a', d: 'M10.6 5.6A9.6 9.6 0 0 1 12 5.5C18 5.5 21.5 12 21.5 12a16 16 0 0 1-3 3.8M6.3 7.3C3.9 9 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1' }),
      h('path', { key: 'b', d: 'M9.9 9.9a3 3 0 0 0 4.2 4.2M3.5 3.5l17 17' }),
    ])

    const WB_CURRENCIES = [
      ['CNY', '人民币（CNY）- 跨境店铺（提交给 WB 的是 ¥，平台自己换成 ₽）'],
      ['RUB', '俄罗斯卢布（RUB）- 本土店铺'],
    ]
    const REMARK_MAX = 200

    const SHOP_STATUS = {
      valid: { label: '有效', tone: 'ok' },
      partial: { label: '权限不完整', tone: 'warn' },
      invalid: { label: '无效', tone: 'bad' },
      unverified: { label: '未校验', tone: 'idle' },
    }

    const SHOP_COLUMNS = [
      ['idx', '序号', 64],
      ['name', '店铺名称', 180],
      ['token', '访问令牌', 130],
      ['currency', '货币类型', 100],
      ['status', '权限状态', 220],
      ['listing', '上架设置', 210],
      ['watermark', '绑定水印', 100],
      ['remark', '备注', 170],
      ['updated', '修改时间', 150],
      ['ops', '操作', 240],
    ]

    const SearchIcon = svgIcon([
      h('circle', { key: 'a', cx: 11, cy: 11, r: 6.5 }),
      h('path', { key: 'b', d: 'M16 16l4 4' }),
    ])
    const FolderIcon = svgIcon([
      h('path', { key: 'a', d: 'M3.5 7A1.5 1.5 0 0 1 5 5.5h4l2 2h8A1.5 1.5 0 0 1 20.5 9v8.5A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5Z' }),
    ])
    const ImageIcon = svgIcon([
      h('rect', { key: 'a', x: 4, y: 4.5, width: 16, height: 15, rx: 2 }),
      h('circle', { key: 'b', cx: 9, cy: 9.5, r: 1.6 }),
      h('path', { key: 'c', d: 'm20 15.5-4.5-4.5L6 19.5' }),
    ])
    const ChevronLeftIcon = svgIcon([h('path', { key: 'a', d: 'M14.5 6 8.5 12l6 6' })])
    const ChevronRightIcon = svgIcon([h('path', { key: 'a', d: 'M9.5 6l6 6-6 6' })])
    const ChevronDownIcon = svgIcon([h('path', { key: 'a', d: 'm6 9.5 6 6 6-6' })])
    const StarIcon = svgIcon([h('path', { key: 'a', d: 'M12 4.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2L12 16.3l-4.6 2.5.9-5.2-3.8-3.6 5.2-.7Z' })])
    const TrashIcon = svgIcon([
      h('path', { key: 'a', d: 'M4.5 7h15M9.5 7V4.5h5V7' }),
      h('path', { key: 'b', d: 'M6.5 7l.8 11.6a1.5 1.5 0 0 0 1.5 1.4h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7M10 11v5.5M14 11v5.5' }),
    ])

    const COLLECT_METHODS = [
      { id: 'plugin', label: '1688 插件', ready: true },
      { id: 'links', label: '链接批量采集', ready: false },
      { id: 'sheet', label: '表格导入', ready: false },
    ]
    const COLLECT_STAGE = {
      collected: { label: '未加工', tone: 'idle' },
      processing: { label: '已加入加工', tone: 'ok' },
    }
    const COLLECT_FILTERS = [['', '全部', 'all'], ['collected', '未加工', 'collected'], ['processing', '已加入加工', 'processing']]
    const COLLECT_COLUMNS = [
      ['select', '', 48],
      ['product', '商品', 360],
      ['price', '价格（¥）', 120],
      ['sku', '规格', 72],
      ['weight', '重量（kg）', 110],
      ['size', '尺寸（cm）', 170],
      ['images', '图片', 90],
      ['stage', '状态', 120],
      ['time', '采集时间', 150],
      ['ops', '操作', 210],
    ]
    const COLLECT_POLL_MS = 5000

    function formatNumber(n) {
      return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '')
    }

    function formatRange(range) {
      if (!range) return '—'
      return range.min === range.max ? formatNumber(range.min) : `${formatNumber(range.min)}–${formatNumber(range.max)}`
    }

    function formatWeightKg(range) {
      if (!range) return '—'
      const kg = (grams) => formatNumber(Math.round(Number(grams)) / 1000)
      return range.min === range.max ? kg(range.min) : `${kg(range.min)}–${kg(range.max)}`
    }

    function formatSizes(sizes) {
      if (!sizes || !sizes.length) return '—'
      const cm = (text) => String(text).replace(/\d+(?:\.\d+)?/g, (n) => formatNumber(Number(n) / 10))
      const shown = sizes.map(cm)
      return shown.length === 1 ? shown[0] : `${shown[0]} 等 ${shown.length} 种`
    }

    async function api(path, options = {}) {
      let res
      try {
        res = await fetch(API + path, {
          ...options,
          headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
        })
      } catch (_) {
        throw new Error('本地工作台未启动（localhost:3000）')
      }
      const body = await res.json().catch(() => null)
      if (!res.ok || !body || body.success === false) {
        throw new Error((body && body.error) || `请求失败（${res.status}）`)
      }
      return body.data
    }

    function formatTime(iso) {
      if (!iso) return '—'
      const d = new Date(iso)
      const p = n => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
    }

    const STEPS = [
      ['授权店铺', '绑定 WB 店铺，设好 FBS 仓库和折扣'],
      ['插件采集', '1688 商品页一点，规格图和尺寸进采集箱'],
      ['AI 加工', '俄文标题、详情、定价利润和热词'],
      ['AI 套图', '主图大标题 + 小标题，整套场景图'],
      ['上架经营', '核对后提交；前台检索要等一会儿'],
    ]

    /* --------------------------------- 样式 --------------------------------- */
    const CSS = `
      .gme { --gme-gold:#f2b544;
        --gme-gold-ink:color-mix(in srgb, #e0a12a 70%, var(--dsw-alias-label-primary));
        --gme-gold-wash:color-mix(in srgb, #f2b544 14%, transparent);
        display:flex; flex-direction:row; gap:0; padding:0; height:100%; overflow:hidden; box-sizing:border-box;
        color:var(--dsw-alias-label-primary); font-family:var(--dsw-font-family);
        font-size:var(--dsh-content-font-size, 14px); }
      .gme *, .gme *::before, .gme *::after { box-sizing:border-box; }
      .gme ::selection { background:color-mix(in srgb, var(--gme-ok) 28%, transparent); }

      /* 左侧导航 */
      .gme-nav { width:208px; flex:none; display:flex; flex-direction:column; gap:2px;
        padding:16px 10px 12px; border-right:1px solid var(--dsw-alias-border-l4);
        background:var(--dsw-alias-bg-layer-1); }
      .gme-brand { display:flex; align-items:center; gap:10px; padding:2px 8px 18px; }
      .gme-brand-mark { width:30px; height:30px; flex:none; border-radius:8px; display:flex;
        align-items:center; justify-content:center; background:var(--gme-gold); color:#3a2a06; }
      .gme-brand-text { display:flex; flex-direction:column; min-width:0; line-height:1.25; }
      .gme-brand-name { font-size:15px; font-weight:650; letter-spacing:.2px; color:var(--dsw-alias-label-primary); }
      .gme-brand-sub { font-size:11.5px; color:var(--dsw-alias-label-tertiary); }

      .gme-nav-item { display:flex; align-items:center; gap:10px; width:100%; border:0; background:transparent;
        cursor:pointer; padding:9px 12px; border-radius:var(--dsw-radius-sm,8px);
        color:var(--dsw-alias-label-secondary); font-family:inherit; font-size:13.5px; text-align:left;
        position:relative; transition:background-color .16s ease-out, color .16s ease-out; }
      .gme-nav-item:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
      .gme-nav-item:focus-visible { outline:2px solid var(--gme-focus); outline-offset:1px; }
      .gme-nav-item.on { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); font-weight:600; }
      .gme-nav-item.on::before { content:''; position:absolute; left:3px; top:50%; transform:translateY(-50%);
        width:3px; height:16px; border-radius:2px; background:var(--dsw-alias-label-primary); }
      .gme-nav-icon { display:flex; flex:none; }
      .gme-nav-item.on .gme-nav-icon { color:var(--dsw-alias-label-primary); }
      .gme-nav-foot { margin-top:auto; padding:10px 12px 2px; font-size:11px; color:var(--dsw-alias-label-tertiary); }

      /* 主内容区 */
      .gme-main { flex:1; min-width:0; overflow-y:auto; padding:28px clamp(20px,4vw,48px);
        container-type:inline-size; scrollbar-width:thin;
        scrollbar-color:var(--dsw-alias-border-l3) transparent; }
      .gme-view-title { font-size:20px; font-weight:650; margin:0 0 8px; letter-spacing:.2px; }

      /* 使用说明 */
      .gme-guide { max-width:1040px; padding:22px 24px 26px; border-radius:var(--dsw-radius-md,14px);
        background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l4); }
      .gme-guide-head { display:flex; align-items:flex-start; gap:10px; margin-bottom:26px; }
      .gme-guide-icon { display:flex; flex:none; margin-top:2px; color:var(--dsw-alias-label-secondary); }
      .gme-guide-title { margin:0; font-size:16px; font-weight:650; color:var(--dsw-alias-label-primary); }
      .gme-guide-sub { margin:4px 0 0; font-size:12.5px; color:var(--dsw-alias-label-secondary); }

      .gme-steps { list-style:none; margin:0; padding:0; display:grid;
        grid-template-columns:repeat(5, minmax(0,1fr)); gap:0 12px; }
      .gme-step { position:relative; display:flex; flex-direction:column; align-items:center; text-align:center; }
      .gme-step:not(:last-child)::after { content:''; position:absolute; top:15px; height:1px;
        left:calc(50% + 21px); right:calc(-50% + 9px); background:var(--dsw-alias-border-l3); }
      .gme-step-num { width:30px; height:30px; flex:none; border-radius:50%; display:flex; align-items:center;
        justify-content:center; font-size:13px; font-weight:650; font-variant-numeric:tabular-nums;
        color:var(--dsw-alias-label-secondary); background:var(--gme-select);
        box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l3); }
      .gme-step-body { margin-top:12px; display:flex; flex-direction:column; gap:5px; max-width:20ch; }
      .gme-step-title { font-size:14px; font-weight:600; color:var(--dsw-alias-label-primary); }
      .gme-step-desc { font-size:12.5px; line-height:1.6; color:var(--dsw-alias-label-secondary); }

      @container (max-width: 720px) {
        .gme-steps { grid-template-columns:1fr; gap:18px; }
        .gme-step { flex-direction:row; align-items:flex-start; text-align:left; gap:14px; }
        .gme-step:not(:last-child)::after { top:36px; bottom:-14px; left:15px; right:auto; width:1px; height:auto; }
        .gme-step-body { margin-top:4px; max-width:none; }
      }

      /* 通用控件 */
      .gme { --gme-surface:var(--dsw-alias-bg-layer-2);
        --gme-danger:var(--dsw-alias-state-error-primary, #e5484d);
        --gme-ok:var(--dsw-alias-state-success-primary, #30a46c);
        --gme-warn:var(--dsw-alias-state-warn-primary, #f5a524);
        --gme-danger-ink:color-mix(in srgb, var(--gme-danger) 82%, var(--dsw-alias-label-primary));
        --gme-ok-wash:color-mix(in srgb, var(--gme-ok) 16%, transparent);
        --gme-select:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent);
        --gme-focus:var(--dsw-alias-border-l2); }
      .gme-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:34px;
        padding:0 16px; border-radius:9px; border:1px solid transparent; font-family:inherit; font-size:13.5px;
        font-weight:600; cursor:pointer; white-space:nowrap;
        transition:background-color .16s ease-out, border-color .16s ease-out, opacity .16s ease-out; }
      .gme-btn:disabled { opacity:.55; cursor:not-allowed; }
      .gme-btn-primary { background:var(--gme-gold); color:#3a2a06; }
      .gme-btn-primary:not(:disabled):hover { background:color-mix(in srgb, #f2b544 86%, #000); }
      .gme-btn-ghost { background:transparent; color:var(--dsw-alias-label-primary); border-color:var(--dsw-alias-border-l3); }
      .gme-btn-ghost:not(:disabled):hover { background:var(--dsw-alias-interactive-bg-hover); }
      .gme-btn-danger { background:var(--gme-danger); color:#fff; }
      .gme-btn-danger:not(:disabled):hover { background:color-mix(in srgb, var(--gme-danger) 86%, #000); }
      .gme-icon-btn { width:32px; height:32px; flex:none; display:inline-flex; align-items:center; justify-content:center;
        border-radius:9px; border:1px solid var(--dsw-alias-border-l3); background:transparent; cursor:pointer;
        color:var(--dsw-alias-label-secondary); transition:background-color .16s ease-out, color .16s ease-out; }
      .gme-icon-btn:not(:disabled):hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
      .gme-icon-btn:disabled { opacity:.5; cursor:progress; }
      .gme-icon-btn.plain { border-color:transparent; }
      .gme-link-btn { border:0; background:transparent; padding:4px 7px; border-radius:6px; cursor:pointer;
        font-family:inherit; font-size:13px; color:var(--dsw-alias-label-primary); transition:background-color .16s ease-out; }
      .gme-link-btn:not(:disabled):hover { background:var(--dsw-alias-interactive-bg-hover); }
      .gme-link-btn:disabled { color:var(--dsw-alias-label-tertiary); cursor:progress; }
      .gme-link-btn.danger { color:var(--gme-danger-ink); }
      .gme-link-btn.danger:not(:disabled):hover { background:color-mix(in srgb, var(--gme-danger) 12%, transparent); }
      .gme-btn:focus-visible, .gme-icon-btn:focus-visible, .gme-link-btn:focus-visible {
        outline:2px solid var(--gme-focus); outline-offset:2px; }
      .gme-alert { margin:0; padding:9px 12px; border-radius:10px; font-size:12.5px; line-height:1.6;
        color:var(--gme-danger-ink); background:color-mix(in srgb, var(--gme-danger) 9%, transparent);
        border:1px solid color-mix(in srgb, var(--gme-danger) 26%, transparent); }

      /* 店铺页 */
      .gme-view-head { margin-bottom:18px; }
      .gme-view-sub { margin:0; font-size:13px; color:var(--dsw-alias-label-secondary); }
      .gme-panel { border:1px solid var(--dsw-alias-border-l4); border-radius:var(--dsw-radius-md,14px);
        background:var(--gme-surface); overflow:hidden; }
      .gme-toolbar { display:flex; align-items:center; gap:14px; padding:14px 16px; }
      .gme-toolbar-meta { display:flex; align-items:center; gap:8px; font-size:13px; color:var(--dsw-alias-label-secondary); }
      .gme-toolbar .gme-icon-btn { margin-left:auto; }
      .gme-panel > .gme-alert { margin:0 16px 12px; }
      .gme-wb { display:inline-flex; align-items:center; justify-content:center; flex:none; color:#fff; font-weight:800;
        letter-spacing:-.3px; background:linear-gradient(135deg, #cb11ab, #6a1b9a); }
      .gme-wb.chip { height:18px; padding:0 7px; border-radius:999px; font-size:10.5px; }
      .gme-wb.logo { width:30px; height:30px; border-radius:9px; font-size:13px; }

      .gme-table-wrap { overflow-x:auto; border-top:1px solid var(--dsw-alias-border-l4);
        scrollbar-width:thin; scrollbar-color:var(--dsw-alias-border-l2) transparent; }
      .gme-table { width:100%; min-width:1330px; border-collapse:separate; border-spacing:0; table-layout:fixed; font-size:13px; }
      .gme-table th, .gme-table td { padding:11px 14px; text-align:left; white-space:nowrap; overflow:hidden;
        text-overflow:ellipsis; border-bottom:1px solid var(--dsw-alias-border-l4); background:var(--gme-surface); }
      .gme-table th { font-size:12.5px; font-weight:600; color:var(--dsw-alias-label-secondary);
        background:color-mix(in srgb, var(--dsw-alias-label-primary) 3.5%, var(--gme-surface)); }
      .gme-table td { color:var(--dsw-alias-label-primary); vertical-align:middle; }
      .gme-table tbody tr:last-child td { border-bottom:0; }
      .gme-table tbody tr:hover td { background:color-mix(in srgb, var(--dsw-alias-label-primary) 2.5%, var(--gme-surface)); }
      .gme-table .gme-col-ops { position:sticky; right:0; z-index:1; overflow:visible;
        box-shadow:-1px 0 0 var(--dsw-alias-border-l4), -16px 0 16px -16px rgba(0,0,0,.32); }
      .gme-num { font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-secondary); }
      .gme-mono { font-family:ui-monospace, 'SFMono-Regular', Consolas, monospace; font-size:12.5px; letter-spacing:.4px;
        color:var(--dsw-alias-label-secondary); }
      .gme-muted { color:var(--dsw-alias-label-tertiary); }
      .gme-status { display:inline-flex; align-items:center; gap:7px; font-weight:550; }
      .gme-status::before { content:''; width:7px; height:7px; border-radius:50%; flex:none; background:currentColor; }
      .gme-status.ok { color:color-mix(in srgb, var(--gme-ok) 80%, var(--dsw-alias-label-primary)); }
      .gme-status.warn { color:color-mix(in srgb, var(--gme-warn) 72%, var(--dsw-alias-label-primary)); }
      .gme-status.bad { color:var(--gme-danger-ink); }
      .gme-status.idle { color:var(--dsw-alias-label-tertiary); }
      .gme-status-detail { display:block; margin-top:3px; font-size:11.5px; overflow:hidden; text-overflow:ellipsis;
        color:var(--dsw-alias-label-tertiary); }
      .gme-ops { display:flex; align-items:center; gap:2px; margin-left:-7px; }

      .gme-empty { display:flex; flex-direction:column; align-items:center; gap:6px; padding:56px 16px 64px; text-align:center;
        border-top:1px solid var(--dsw-alias-border-l4); }
      .gme-empty-icon { display:flex; margin-bottom:6px; color:var(--dsw-alias-label-tertiary); }
      .gme-empty-title { margin:0; font-size:14.5px; font-weight:600; color:var(--dsw-alias-label-primary); }
      .gme-empty-hint { margin:0; font-size:12.5px; color:var(--dsw-alias-label-secondary); }
      .gme-empty .gme-btn { margin-top:12px; }

      /* 表单 */
      .gme-form-row { display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:16px; }
      .gme-field { display:flex; flex-direction:column; gap:7px; min-width:0; }
      .gme-label-row { display:flex; align-items:baseline; flex-wrap:wrap; gap:4px 12px; }
      .gme-label { font-size:13.5px; font-weight:600; color:var(--dsw-alias-label-primary); }
      .gme-req { margin-right:3px; color:var(--gme-danger-ink); }
      .gme-label-note { font-size:12px; font-weight:500; color:var(--gme-danger-ink); }
      .gme-label-sub { margin:-3px 0 0; font-size:12px; color:var(--dsw-alias-label-tertiary); }
      .gme-input, .gme-select, .gme-textarea { width:100%; font-family:inherit; font-size:13.5px;
        color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-1);
        border:1px solid var(--dsw-alias-border-l3); border-radius:10px; outline:none;
        transition:border-color .16s ease-out, box-shadow .16s ease-out; }
      .gme-input, .gme-select { height:40px; padding:0 12px; }
      .gme-textarea { min-height:104px; padding:10px 12px; line-height:1.6; resize:vertical; }
      .gme-input::placeholder, .gme-textarea::placeholder { color:var(--dsw-alias-label-tertiary); }
      .gme-input:focus, .gme-select:focus, .gme-textarea:focus { border-color:var(--gme-focus);
        box-shadow:0 0 0 3px var(--gme-select); }
      .gme-input[aria-invalid="true"], .gme-select[aria-invalid="true"] { border-color:var(--gme-danger); }
      .gme-select:invalid { color:var(--dsw-alias-label-tertiary); }
      .gme-select option { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-1); }
      .gme-input-wrap { position:relative; }
      .gme-input-wrap .gme-input { padding-right:44px; }
      .gme-input-wrap .gme-icon-btn { position:absolute; right:4px; top:4px; }
      .gme-hint { margin:0; font-size:12px; line-height:1.55; color:var(--dsw-alias-label-tertiary); }
      .gme-error { margin:0; font-size:12px; color:var(--gme-danger-ink); }
      .gme-error details { margin-top:4px; }
      .gme-error summary { cursor:pointer; color:var(--dsw-alias-label-secondary); }
      .gme-error details p { margin:4px 0 0; white-space:pre-wrap; word-break:break-word; }
      .gme-counter { align-self:flex-end; font-size:11.5px; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-tertiary); }

      /* 对话框 */
      .gme-overlay { position:fixed; inset:0; z-index:1000; display:flex; align-items:center; justify-content:center;
        padding:24px; background:color-mix(in srgb, #000 46%, transparent); animation:gme-fade .16s ease-out; }
      .gme-dialog { width:min(640px, 100%); max-height:100%; display:flex; flex-direction:column; overflow:hidden;
        border-radius:16px; background:var(--gme-surface); border:1px solid var(--dsw-alias-border-l4);
        box-shadow:0 24px 64px -16px rgba(0,0,0,.5); animation:gme-pop .2s cubic-bezier(.2,.8,.2,1); }
      .gme-dialog.sm { width:min(420px, 100%); }
      .gme-dialog-head { display:flex; align-items:center; gap:12px; padding:18px 18px 16px 22px;
        border-bottom:1px solid var(--dsw-alias-border-l4); }
      .gme-dialog-title { margin:0; flex:1; font-size:17px; font-weight:650; color:var(--dsw-alias-label-primary); }
      .gme-dialog-body { display:flex; flex-direction:column; gap:18px; padding:20px 22px 22px; overflow-y:auto;
        scrollbar-width:thin; scrollbar-color:var(--dsw-alias-border-l2) transparent; }
      .gme-dialog-text { margin:0; font-size:13.5px; line-height:1.7; color:var(--dsw-alias-label-secondary); }
      .gme-dialog-foot { display:flex; justify-content:flex-end; gap:10px; padding:14px 22px;
        border-top:1px solid var(--dsw-alias-border-l4); }
      .gme-dialog.lg { width:min(880px, 100%); }
      .gme-alert.ok { color:color-mix(in srgb, var(--gme-ok) 78%, var(--dsw-alias-label-primary));
        background:color-mix(in srgb, var(--gme-ok) 9%, transparent); border-color:color-mix(in srgb, var(--gme-ok) 26%, transparent); }
      .gme-alert.info { color:var(--dsw-alias-label-secondary); background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent);
        border-color:var(--dsw-alias-border-l3); }

      /* 采集页 */
      .gme-methods { display:flex; gap:4px; padding:12px 16px 0; border-bottom:1px solid var(--dsw-alias-border-l4); }
      .gme-method { position:relative; display:inline-flex; align-items:center; gap:7px; padding:9px 12px 11px; border:0;
        background:transparent; font-family:inherit; font-size:13.5px; color:var(--dsw-alias-label-secondary); cursor:pointer; }
      .gme-method.on { color:var(--dsw-alias-label-primary); font-weight:600; }
      .gme-method.on::after { content:''; position:absolute; left:10px; right:10px; bottom:-1px; height:2px; border-radius:2px;
        background:var(--dsw-alias-label-primary); }
      .gme-method:disabled { cursor:not-allowed; color:var(--dsw-alias-label-tertiary); }
      .gme-method:focus-visible { outline:2px solid var(--gme-focus); outline-offset:-2px; border-radius:8px; }
      .gme-soon { padding:1px 7px; border-radius:999px; font-size:10.5px; font-weight:500;
        border:1px solid var(--dsw-alias-border-l3); color:var(--dsw-alias-label-tertiary); }
      .gme-toolbar.wrap { flex-wrap:wrap; gap:10px 12px; }
      .gme-search { position:relative; display:flex; align-items:center; }
      .gme-search > svg { position:absolute; left:10px; color:var(--dsw-alias-label-tertiary); pointer-events:none; }
      .gme-search .gme-input { width:260px; height:34px; padding-left:32px; font-size:13px; }
      .gme-seg { display:inline-flex; flex-wrap:wrap; padding:2px; border-radius:10px; border:1px solid var(--dsw-alias-border-l3); }
      .gme-seg.templates button { display:inline-flex; align-items:center; gap:6px; height:32px; padding:0 10px 0 5px; }
      .gme-seg.templates img { width:22px; height:22px; border-radius:5px; object-fit:cover; object-position:center;
        border:1px solid var(--dsw-alias-border-l3); background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, var(--gme-surface)); }
      .gme-template-images { display:flex; flex-wrap:wrap; gap:8px; }
      .gme-template-shot { display:flex; flex-direction:column; gap:4px; width:120px; }
      .gme-template-shot img { width:120px; height:120px; object-fit:cover; border-radius:8px;
        background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, var(--gme-surface)); }
      .gme-template-shot select, .gme-template-shot button { width:100%; }
      .gme-template-empty { width:120px; height:120px; padding:0; border-radius:8px; cursor:pointer;
        border:1px dashed var(--dsw-alias-border-l2); background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
      .gme-template-empty:hover { border-color:var(--dsw-alias-border-l2); }
      .gme-template-empty:disabled { cursor:default; opacity:.6; }
      .gme-template-ref-pick { display:flex; flex-wrap:wrap; gap:10px; margin-top:4px; }
      .gme-ref-pick { position:relative; width:76px; height:96px; padding:0; overflow:hidden; border-radius:8px; cursor:pointer;
        border:1px solid var(--dsw-alias-border-l3); background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, var(--gme-surface));
        transition:border-color .16s ease-out, box-shadow .16s ease-out; }
      .gme-ref-pick img { width:100%; height:100%; object-fit:cover; display:block;
        background:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, var(--gme-surface)); }
      .gme-ref-pick:hover:not(.empty) { border-color:var(--dsw-alias-border-l2); }
      .gme-ref-pick.on { border-color:var(--gme-ok);
        box-shadow:0 0 0 2px color-mix(in srgb, var(--gme-ok) 38%, transparent); }
      .gme-ref-pick.on .gme-ref-num { color:#fff; background:var(--gme-ok); }
      .gme-ref-pick.empty { cursor:default; border-style:dashed; border-color:var(--dsw-alias-border-l2);
        background:color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent); }
      .gme-ref-pick.empty .gme-ref-pick-ph { display:flex; flex-direction:column; align-items:center; justify-content:center;
        gap:4px; height:100%; padding:6px; font-size:11px; line-height:1.35; text-align:center;
        color:var(--dsw-alias-label-tertiary); }
      .gme-ref-pick:focus-visible { outline:2px solid var(--gme-ok); outline-offset:2px; }
      .gme-ref-pick .gme-ref-num { top:4px; left:4px; }
      .gme-template-select { display:flex; flex-direction:column; gap:10px; padding:12px 14px; border-radius:12px;
        border:1px solid var(--dsw-alias-border-l4); background:color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--gme-surface)); }
      .gme-template-select-head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
      .gme-style-pick { display:flex; flex-wrap:wrap; gap:6px; }
      .gme-style-pick button { height:30px; padding:0 12px; border-radius:8px; cursor:pointer; font-family:inherit; font-size:12.5px;
        border:1px solid var(--dsw-alias-border-l3); background:transparent; color:var(--dsw-alias-label-secondary);
        transition:background-color .16s ease-out, border-color .16s ease-out, color .16s ease-out; }
      .gme-style-pick button:hover { color:var(--dsw-alias-label-primary); border-color:var(--dsw-alias-border-l2); }
      .gme-style-pick button.on { background:var(--gme-ok-wash); border-color:var(--gme-ok);
        color:var(--dsw-alias-label-primary); font-weight:600; }
      .gme-style-pick button:focus-visible { outline:2px solid var(--gme-ok); outline-offset:2px; }
      .gme-seg button { height:28px; padding:0 11px; border:0; border-radius:8px; background:transparent; cursor:pointer;
        font-family:inherit; font-size:12.5px; color:var(--dsw-alias-label-secondary); white-space:nowrap;
        transition:background-color .16s ease-out, color .16s ease-out; }
      .gme-seg button:hover { color:var(--dsw-alias-label-primary); }
      .gme-seg button.on { background:var(--gme-select); color:var(--dsw-alias-label-primary); font-weight:600; }
      .gme-seg button:focus-visible { outline:2px solid var(--gme-focus); outline-offset:1px; }
      .gme-seg-count { margin-left:5px; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-tertiary); }
      .gme-bulkbar { display:flex; align-items:center; gap:10px; padding:9px 16px; font-size:13px;
        border-top:1px solid var(--dsw-alias-border-l4); background:var(--gme-select); }
      .gme-bulkbar-count { margin-right:auto; font-weight:600; }
      .gme-bulkbar .gme-btn { height:30px; padding:0 12px; font-size:12.5px; }
      .gme-check { width:16px; height:16px; margin:0; accent-color:var(--gme-ok); cursor:pointer; vertical-align:middle; }

      .gme-table.collect { min-width:1450px; }
      .gme-table.collect td { padding-top:9px; padding-bottom:9px; }
      .gme-table.collect tr.fresh td { animation:gme-fresh 2.6s ease-out; }
      @keyframes gme-fresh { from { background:color-mix(in srgb, var(--gme-ok) 18%, var(--gme-surface)); } }
      .gme-prod { display:flex; align-items:center; gap:11px; min-width:0; }
      .gme-thumb { width:46px; height:46px; flex:none; border-radius:8px; object-fit:cover; display:flex; align-items:center;
        justify-content:center; color:var(--dsw-alias-label-tertiary);
        background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, var(--gme-surface));
        border:1px solid var(--dsw-alias-border-l4); }
      .gme-prod-text { display:flex; flex-direction:column; gap:3px; min-width:0; }
      .gme-prod-title { overflow:hidden; text-overflow:ellipsis; border:0; padding:0; background:transparent; text-align:left;
        font-family:inherit; font-size:13px; color:var(--dsw-alias-label-primary); cursor:pointer; }
      .gme-prod-title:hover { color:var(--dsw-alias-label-secondary); }
      .gme-prod-sub { font-size:11.5px; }

      .gme-facts { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:1px; border-radius:12px; overflow:hidden;
        background:var(--dsw-alias-border-l4); border:1px solid var(--dsw-alias-border-l4); }
      .gme-fact { display:flex; flex-direction:column; gap:4px; padding:10px 14px; background:var(--gme-surface); min-width:0; }
      .gme-fact-label { font-size:11.5px; color:var(--dsw-alias-label-tertiary); }
      .gme-fact-value { font-size:13.5px; font-weight:600; font-variant-numeric:tabular-nums; overflow:hidden; text-overflow:ellipsis;
        white-space:nowrap; }
      .gme-section { display:flex; flex-direction:column; gap:10px; }
      .gme-section-title { margin:0; font-size:13.5px; font-weight:650; color:var(--dsw-alias-label-primary); }
      .gme-section-title .gme-seg-count { font-weight:500; }
      .gme-gallery { display:grid; grid-template-columns:repeat(auto-fill, minmax(96px, 1fr)); gap:8px; }
      .gme-tile { position:relative; aspect-ratio:1; padding:0; border-radius:10px; overflow:hidden; cursor:zoom-in;
        border:1px solid var(--dsw-alias-border-l4); background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, var(--gme-surface)); }
      .gme-tile img { width:100%; height:100%; object-fit:cover; display:block; transition:transform .2s ease-out; }
      .gme-tile:hover img { transform:scale(1.04); }
      .gme-tile:focus-visible { outline:2px solid var(--gme-focus); outline-offset:2px; }
      .gme-tile-tag { position:absolute; left:6px; bottom:6px; max-width:calc(100% - 12px); padding:1px 6px; border-radius:6px;
        font-size:10.5px; color:#fff; background:rgba(0,0,0,.55); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .gme-tile.missing { cursor:default; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px;
        font-size:11px; color:var(--dsw-alias-label-tertiary); }
      .gme-subtable-wrap { overflow-x:auto; border:1px solid var(--dsw-alias-border-l4); border-radius:12px; }
      .gme-subtable { width:100%; border-collapse:collapse; font-size:12.5px; }
      .gme-subtable th, .gme-subtable td { padding:8px 12px; text-align:left; white-space:nowrap;
        border-bottom:1px solid var(--dsw-alias-border-l4); }
      .gme-subtable th { font-weight:600; color:var(--dsw-alias-label-secondary);
        background:color-mix(in srgb, var(--dsw-alias-label-primary) 3.5%, var(--gme-surface)); }
      .gme-subtable tbody tr:last-child td { border-bottom:0; }
      .gme-dialog-foot .gme-foot-start { margin-right:auto; }
      .gme-dialog-sub { font-size:12px; font-weight:500; color:var(--dsw-alias-label-tertiary); }
      .gme-section-head { display:flex; align-items:center; flex-wrap:wrap; gap:6px 12px; }
      .gme-section-head .gme-hint { margin-left:auto; }
      .gme-section-head .gme-btn { height:28px; padding:0 10px; font-size:12.5px; }

      .gme-tile-wrap { position:relative; }
      .gme-tile-wrap .gme-tile { width:100%; }
      .gme-tile-wrap.cover .gme-tile { border-color:var(--gme-ok); box-shadow:0 0 0 1px var(--gme-ok); }
      .gme-tile-tools { position:absolute; top:5px; right:5px; display:flex; gap:3px; opacity:0; transition:opacity .15s ease-out; }
      .gme-tile-wrap.cover .gme-tile-tools,
      .gme-tile-wrap:hover .gme-tile-tools, .gme-tile-wrap:focus-within .gme-tile-tools { opacity:1; }
      .gme-tile-tool { width:24px; height:24px; padding:0; border:0; border-radius:6px; display:inline-flex; align-items:center;
        justify-content:center; color:#fff; background:rgba(0,0,0,.6); cursor:pointer; }
      .gme-tile-tool:hover { background:rgba(0,0,0,.82); }
      .gme-tile-tool.danger:hover { background:var(--gme-danger); }
      .gme-tile-tool:disabled { opacity:.35; cursor:default; background:rgba(0,0,0,.6); }
      .gme-tile-tool:focus-visible { outline:2px solid #fff; outline-offset:1px; }
      .gme-tile-tag.cover { background:var(--gme-gold-ink); }
      .gme-gallery-empty { margin:0; padding:22px; text-align:center; border:1px dashed var(--dsw-alias-border-l3);
        border-radius:10px; font-size:12.5px; color:var(--dsw-alias-label-tertiary); }

      .gme-cell-input { width:100%; min-width:0; height:30px; padding:0 8px; font-family:inherit; font-size:12.5px;
        color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l3);
        border-radius:7px; outline:none; transition:border-color .16s ease-out, box-shadow .16s ease-out; }
      .gme-cell-input::placeholder { color:var(--dsw-alias-label-tertiary); }
      .gme-cell-input:focus { border-color:var(--gme-focus); box-shadow:0 0 0 3px var(--gme-select); }
      .gme-cell-input[aria-invalid="true"] { border-color:var(--gme-danger); }
      .gme-cell-input.num { text-align:right; font-variant-numeric:tabular-nums; }
      .gme-subtable.edit { table-layout:fixed; min-width:760px; }
      .gme-subtable.edit th, .gme-subtable.edit td { padding:5px 5px; }
      .gme-subtable.edit th:first-child, .gme-subtable.edit td:first-child { padding-left:10px; }
      .gme-subtable.edit th.num { text-align:right; }
      .gme-subtable tr.gme-fill-row td { background:var(--gme-select); }
      .gme-fill-label { font-size:12px; font-weight:600; color:var(--dsw-alias-label-secondary); }
      .gme-row-btn { width:28px; height:28px; padding:0; border:0; border-radius:7px; display:inline-flex; align-items:center;
        justify-content:center; color:var(--dsw-alias-label-tertiary); background:transparent; cursor:pointer; }
      .gme-row-btn:hover { color:var(--gme-danger-ink); background:color-mix(in srgb, var(--gme-danger) 12%, transparent); }
      .gme-row-btn.apply { width:auto; padding:0 8px; font-family:inherit; font-size:12px; font-weight:600; color:var(--dsw-alias-label-primary); }
      .gme-row-btn.apply:hover { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-interactive-bg-hover); }
      .gme-row-btn:focus-visible { outline:2px solid var(--gme-focus); outline-offset:1px; }
      .gme-attrs { display:flex; flex-direction:column; gap:6px; }
      .gme-attr-row { display:grid; grid-template-columns:minmax(120px, 220px) minmax(0, 1fr) 28px; gap:6px; align-items:center; }
      .gme-row-btn:disabled, .gme-row-btn.apply:disabled { color:var(--dsw-alias-label-tertiary); background:transparent; cursor:default; opacity:.6; }
      .gme-dialog-heading { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
      .gme-foot-group { display:flex; align-items:center; gap:12px; min-width:0; }
      .gme-leave { margin-right:auto; align-self:center; font-size:12.5px; font-weight:600; color:var(--gme-danger-ink); }
      .gme-dirty { font-size:12.5px; color:var(--dsw-alias-label-tertiary); }
      .gme-dirty.bad { color:var(--gme-danger-ink); }
      .gme-lightbox { position:fixed; inset:0; z-index:1100; display:flex; flex-direction:column; align-items:center;
        justify-content:center; gap:12px; padding:32px; background:rgba(0,0,0,.82); cursor:zoom-out; animation:gme-fade .14s ease-out; }
      .gme-lightbox img { max-width:100%; max-height:calc(100% - 40px); object-fit:contain; border-radius:8px; }
      .gme-lightbox-cap { font-size:12.5px; color:rgba(255,255,255,.78); }
      @container (max-width: 720px) { .gme-search .gme-input { width:200px; } }
      @media (max-width: 680px) {
        .gme-facts { grid-template-columns:repeat(2, minmax(0,1fr)); }
        .gme-attr-row { grid-template-columns:minmax(0, 1fr) minmax(0, 1.4fr) 28px; }
      }
      @media (hover: none) { .gme-tile-tools { opacity:1; } }

      /* 加工页 */
      .gme-table.process { min-width:1330px; }
      .gme-table.process td { padding-top:9px; padding-bottom:9px; }
      .gme-pchips { display:flex; gap:4px; }
      .gme-pchip { display:inline-flex; align-items:center; height:22px; padding:0 8px; border-radius:999px; font-size:11.5px;
        border:1px solid var(--dsw-alias-border-l3); color:var(--dsw-alias-label-tertiary); white-space:nowrap; }
      .gme-pchip.done { color:color-mix(in srgb, var(--gme-ok) 80%, var(--dsw-alias-label-primary));
        border-color:color-mix(in srgb, var(--gme-ok) 38%, transparent); background:color-mix(in srgb, var(--gme-ok) 9%, transparent); }
      .gme .gme-good { color:color-mix(in srgb, var(--gme-ok) 80%, var(--dsw-alias-label-primary)); }
      .gme .gme-warn-ink { color:color-mix(in srgb, var(--gme-warn) 72%, var(--dsw-alias-label-primary)); }
      .gme .gme-bad { color:var(--gme-danger-ink); }
      .gme-spacer { flex:1; }
      .gme-self-start { align-self:flex-start; }
      .gme-inline { display:flex; align-items:center; gap:8px 10px; flex-wrap:wrap; }
      .gme-btn.sm { height:30px; padding:0 12px; font-size:12.5px; }
      .gme-input.sm, .gme-select.sm { height:32px; width:auto; padding:0 10px; font-size:12.5px; border-radius:8px; }
      .gme-textarea.tall { min-height:320px; }
      .gme-counter.bad { color:var(--gme-danger-ink); font-weight:600; }
      .gme-chips { display:flex; flex-wrap:wrap; align-items:center; gap:6px; min-height:18px; font-size:12px; }
      .gme-chip { padding:1px 8px; border-radius:999px; font-size:11.5px; color:var(--gme-danger-ink);
        background:color-mix(in srgb, var(--gme-danger) 12%, transparent); }

      .gme-ws { display:flex; flex-direction:column; gap:14px; max-width:1480px; }
      .gme-ws-top { position:sticky; top:0; z-index:5; display:flex; align-items:center; flex-wrap:wrap; gap:10px 14px;
        padding:12px 16px; border-radius:14px; border:1px solid var(--dsw-alias-border-l4);
        background:var(--gme-surface); box-shadow:0 8px 20px -14px rgba(0,0,0,.4); }
      .gme-ws-title { flex:1; min-width:220px; display:flex; flex-direction:column; gap:4px; }
      .gme-ws-name { font-size:15.5px; font-weight:650; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .gme-ws-meta { display:flex; align-items:center; flex-wrap:wrap; gap:4px 14px; font-size:12px; color:var(--dsw-alias-label-tertiary); }
      .gme-ws-meta a { color:inherit; text-decoration:none; }
      .gme-ws-meta a:hover { color:var(--dsw-alias-label-primary); text-decoration:underline; }
      .gme-save { font-size:12px; color:var(--dsw-alias-label-tertiary); }
      .gme-save.bad { color:var(--gme-danger-ink); }
      .gme-ws-body { display:grid; grid-template-columns:168px minmax(0,1fr) 300px; gap:16px; align-items:start; }
      .gme-ws-body.wide { grid-template-columns:168px minmax(0,1fr); }
      .gme-ws-steps { position:sticky; top:88px; display:flex; flex-direction:column; gap:4px; }
      .gme-ws-step { display:flex; align-items:center; gap:10px; width:100%; padding:10px 12px; border:0; border-radius:10px;
        background:transparent; font-family:inherit; font-size:13.5px; text-align:left; cursor:pointer;
        color:var(--dsw-alias-label-secondary); transition:background-color .16s ease-out, color .16s ease-out; }
      .gme-ws-step:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
      .gme-ws-step.on { background:var(--gme-select); color:var(--dsw-alias-label-primary); font-weight:600; }
      .gme-ws-step:focus-visible { outline:2px solid var(--gme-focus); outline-offset:1px; }
      .gme-ws-step-num { width:22px; height:22px; flex:none; border-radius:50%; display:flex; align-items:center; justify-content:center;
        font-size:11.5px; font-weight:650; border:1px solid var(--dsw-alias-border-l3); color:var(--dsw-alias-label-secondary); }
      .gme-ws-step.done .gme-ws-step-num { border-color:transparent; color:#fff; background:var(--gme-ok); }
      .gme-ws-editor { min-width:0; }
      .gme-card { display:flex; flex-direction:column; gap:16px; min-width:0; padding:18px 20px 20px; border-radius:14px;
        border:1px solid var(--dsw-alias-border-l4); background:var(--gme-surface); }
      .gme-card-head { display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; }
      .gme-card-title { margin:0; font-size:15px; font-weight:650; color:var(--dsw-alias-label-primary); }
      .gme-src { display:flex; flex-direction:column; gap:8px; padding:12px 14px; border-radius:10px; font-size:12.5px;
        border:1px solid var(--dsw-alias-border-l4); background:color-mix(in srgb, var(--dsw-alias-label-primary) 3%, var(--gme-surface)); }
      .gme-src-title { font-size:13.5px; line-height:1.55; color:var(--dsw-alias-label-primary); }
      .gme-kv { display:grid; grid-template-columns:repeat(auto-fill, minmax(210px, 1fr)); gap:4px 16px; }
      .gme-kv-item { display:flex; gap:6px; min-width:0; color:var(--dsw-alias-label-secondary); }
      .gme-kv-item b { flex:none; font-weight:500; color:var(--dsw-alias-label-tertiary); }
      .gme-kv-item span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .gme-field-tools { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-left:auto; }
      .gme-switch { display:inline-flex; align-items:center; gap:7px; margin:0; font-size:12.5px; color:var(--dsw-alias-label-secondary); cursor:pointer; user-select:none; }
      .gme-kw { display:flex; flex-wrap:wrap; gap:8px; }
      .gme-kw-item { display:inline-flex; align-items:baseline; gap:5px; min-height:28px; padding:5px 11px; border-radius:999px;
        border:1px solid var(--dsw-alias-border-l3); background:transparent; cursor:pointer; font-family:inherit; font-size:12.5px;
        color:var(--dsw-alias-label-primary); }
      .gme-kw-item:hover { background:var(--dsw-alias-interactive-bg-hover); }
      .gme-kw-item.on { border-color:var(--gme-ok); background:var(--gme-ok-wash); color:var(--dsw-alias-label-primary);
        box-shadow:0 0 0 1px var(--gme-ok); }
      .gme-kw-zh, .gme-kw-vol { font-size:11px; color:var(--dsw-alias-label-tertiary); }
      .gme-kw-vol { font-variant-numeric:tabular-nums; }
      .gme-kw-item.on .gme-kw-zh, .gme-kw-item.on .gme-kw-vol { color:inherit; opacity:.78; }
      .gme-title-zh { margin:6px 0 0; font-size:13px; line-height:1.45; font-weight:500; color:var(--dsw-alias-label-secondary); }

      .gme-pricing-modes { display:flex; flex-wrap:wrap; align-items:flex-end; gap:12px 16px; }
      .gme-mini-field { display:flex; flex-direction:column; gap:5px; min-width:0; font-size:12px; color:var(--dsw-alias-label-secondary); }
      .gme-param-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(170px, 1fr)); gap:12px 14px; }
      .gme-subtable .num, .gme-subtable th.num { text-align:right; font-variant-numeric:tabular-nums; }
      .gme-subtable.sku { table-layout:fixed; min-width:1050px; }
      .gme-subtable.sku th, .gme-subtable.sku td { padding:5px 5px; }
      .gme-subtable.sku th:first-child, .gme-subtable.sku td:first-child { padding-left:10px; }
      .gme-subtable.sku tbody tr { cursor:default; }
      .gme-subtable.sku tbody tr.on td { background:var(--gme-select); }
      .gme-subtable.sku .gme-link-btn { padding:3px 5px; font-variant-numeric:tabular-nums; }

      .gme-profit { position:sticky; top:88px; display:flex; flex-direction:column; gap:14px; padding:16px 18px; border-radius:14px;
        border:1px solid var(--dsw-alias-border-l4); background:var(--gme-surface); }
      .gme-profit-big { display:flex; align-items:baseline; gap:8px; }
      .gme-profit-value { font-size:28px; font-weight:700; letter-spacing:-.5px; font-variant-numeric:tabular-nums; }
      .gme-profit-stats { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:1px; overflow:hidden; border-radius:10px;
        background:var(--dsw-alias-border-l4); border:1px solid var(--dsw-alias-border-l4); }
      .gme-profit-stat { display:flex; flex-direction:column; gap:3px; padding:8px 10px; min-width:0; background:var(--gme-surface); }
      .gme-profit-rows { display:flex; flex-direction:column; gap:7px; margin:0; padding:0; list-style:none; font-size:12.5px; }
      .gme-profit-row { display:flex; justify-content:space-between; gap:10px; color:var(--dsw-alias-label-secondary); }
      .gme-profit-row > span:first-child { min-width:0; }
      .gme-profit-row > span:last-child { flex:none; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-primary); }
      .gme-profit-row.total { padding-top:8px; border-top:1px dashed var(--dsw-alias-border-l3); font-weight:650; }
      .gme-profit-note { font-size:11.5px; color:var(--dsw-alias-label-tertiary); }
      .gme-suggest { display:flex; align-items:center; flex-wrap:wrap; gap:6px; padding:8px 10px; border-radius:10px; font-size:12.5px;
        color:var(--dsw-alias-label-secondary); background:var(--gme-select); }
      .gme-suggest b { color:var(--dsw-alias-label-primary); font-variant-numeric:tabular-nums; }
      .gme-profit-done { display:flex; flex-direction:column; gap:8px; padding-top:12px; border-top:1px solid var(--dsw-alias-border-l4); }
      .gme-missing { display:flex; flex-direction:column; gap:3px; margin:0; padding:0 0 0 16px; font-size:12px; line-height:1.5;
        color:var(--dsw-alias-label-secondary); }

      .gme-style-row { display:flex; flex-direction:column; gap:8px; }
      .gme-refs { display:flex; flex-wrap:wrap; gap:8px; }
      .gme-ref { position:relative; width:96px; height:96px; padding:0; overflow:hidden; border-radius:8px; cursor:pointer; opacity:.5;
        border:2px solid transparent; background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, var(--gme-surface));
        transition:opacity .16s ease-out, border-color .16s ease-out; }
      .gme-ref:hover { opacity:.85; }
      .gme-ref.on { opacity:1; border-color:var(--gme-ok); }
      .gme-ref:focus-visible { outline:2px solid var(--gme-ok); outline-offset:2px; }
      .gme-ref img { width:100%; height:100%; object-fit:cover; display:block; }
      .gme-ref-num { position:absolute; top:2px; left:2px; min-width:16px; height:16px; padding:0 4px; border-radius:8px; font-size:10.5px;
        font-weight:700; line-height:16px; color:#fff; background:var(--gme-ok); }
      .gme-images-layout { display:grid; grid-template-columns:minmax(0,1fr) 112px; gap:14px; align-items:start; }
      .gme-slot-editor { display:flex; flex-direction:column; gap:10px; min-width:0; padding:12px; border-radius:12px;
        border:1px solid var(--dsw-alias-border-l4); background:var(--dsw-alias-bg-layer-1); }
      .gme-slot-editor .gme-slot-media { max-width:280px; }
      .gme-film { display:flex; flex-direction:column; gap:8px; min-width:0; }
      .gme-film-item { position:relative; display:flex; flex-direction:column; padding:0; overflow:hidden; border-radius:10px;
        border:1px solid var(--dsw-alias-border-l4); background:var(--dsw-alias-bg-layer-1); cursor:pointer; }
      .gme-film-item.on { border-color:var(--gme-ok); box-shadow:0 0 0 2px color-mix(in srgb, var(--gme-ok) 38%, transparent); }
      .gme-film-item:focus-visible { outline:2px solid var(--gme-ok); outline-offset:2px; }
      .gme-film-thumb { position:relative; width:100%; aspect-ratio:3 / 4; overflow:hidden;
        background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, var(--gme-surface)); }
      .gme-film-thumb img { width:100%; height:100%; object-fit:cover; display:block; }
      .gme-film-thumb .gme-film-ph { position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
        color:var(--dsw-alias-label-tertiary); }
      .gme-film-idx { position:absolute; top:5px; left:5px; z-index:1; width:20px; height:20px; border-radius:6px;
        display:flex; align-items:center; justify-content:center; font-size:11px; font-weight:650;
        color:var(--dsw-alias-label-secondary); background:color-mix(in srgb, var(--gme-surface) 88%, transparent); }
      .gme-film-idx.main { color:#3a2a06; background:var(--gme-gold); }
      .gme-film-done { position:absolute; top:5px; right:5px; z-index:1; width:16px; height:16px; border-radius:50%;
        display:flex; align-items:center; justify-content:center; font-size:10px; font-weight:700; color:#fff; background:var(--gme-ok); }
      .gme-film-tools { position:absolute; left:0; right:0; bottom:0; z-index:1; display:flex; justify-content:center; gap:2px;
        padding:4px 3px; background:linear-gradient(transparent, rgba(0,0,0,.55)); opacity:0; transition:opacity .15s ease-out; }
      .gme-film-item:hover .gme-film-tools, .gme-film-item:focus-within .gme-film-tools { opacity:1; }
      .gme-film-tools .gme-row-btn { width:22px; height:22px; color:#fff; }
      .gme-film-tools .gme-row-btn:hover { color:#fff; background:rgba(255,255,255,.18); }
      .gme-film-add { display:flex; align-items:center; justify-content:center; gap:4px; min-height:44px; padding:8px;
        border-radius:10px; border:1px dashed var(--dsw-alias-border-l3); background:transparent; cursor:pointer;
        font-family:inherit; font-size:12px; color:var(--dsw-alias-label-secondary); }
      .gme-film-add:hover { color:var(--dsw-alias-label-primary); background:var(--dsw-alias-interactive-bg-hover); }
      .gme-film-add:focus-visible { outline:2px solid var(--gme-focus); outline-offset:2px; }
      .gme-slot-ref { display:flex; align-items:center; gap:6px; min-height:28px; font-size:11.5px; color:var(--dsw-alias-label-tertiary); }
      .gme-slot-ref-thumbs { display:flex; gap:4px; flex:none; }
      .gme-slot-ref img { width:28px; height:28px; flex:none; border-radius:6px; object-fit:cover; }
      .gme-slot-media { position:relative; width:100%; aspect-ratio:3 / 4; padding:0; overflow:hidden; border:0; border-radius:9px;
        display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; font-family:inherit; font-size:12px;
        color:var(--dsw-alias-label-tertiary); background:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, var(--gme-surface)); }
      button.gme-slot-media { cursor:zoom-in; }
      button.gme-slot-media:focus-visible { outline:2px solid var(--gme-focus); outline-offset:2px; }
      .gme-slot-media img { width:100%; height:100%; object-fit:cover; display:block; }
      .gme-slot-busy { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px;
        font-size:12px; color:#fff; background:color-mix(in srgb, #000 48%, transparent); }
      .gme-spin { width:22px; height:22px; border-radius:50%; border:2px solid rgba(255,255,255,.35); border-top-color:#fff;
        animation:gme-spin .8s linear infinite; }
      @keyframes gme-spin { to { transform:rotate(360deg); } }
      .gme-slot-head { display:flex; align-items:center; gap:5px; }
      .gme-slot-head .gme-cell-input:first-of-type { flex:1; }
      .gme-slot-idx { width:22px; height:22px; flex:none; border-radius:6px; display:flex; align-items:center; justify-content:center;
        font-size:11.5px; font-weight:650; color:var(--dsw-alias-label-secondary); background:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
      .gme-slot-idx.main { color:#3a2a06; background:var(--gme-gold); }
      .gme-slot-editor textarea.gme-cell-input { height:auto; min-height:160px; padding:6px 8px; line-height:1.5; resize:vertical; }
      .gme-slot-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px; }
      .gme-slot-gen { display:flex; align-items:center; flex-wrap:wrap; gap:8px; margin-right:auto; }
      .gme-slot-reason { max-width:280px; }
      @media (hover: none) { .gme-film-tools { opacity:1; } }

      @container (max-width: 1180px) {
        .gme-ws-body { grid-template-columns:minmax(0,1fr) 280px; }
        .gme-ws-body.wide { grid-template-columns:minmax(0,1fr); }
        .gme-ws-steps { grid-column:1 / -1; position:static; flex-direction:row; flex-wrap:wrap; }
        .gme-ws-step { width:auto; }
      }
      @container (max-width: 860px) {
        .gme-ws-body { grid-template-columns:minmax(0,1fr); }
        .gme-profit { position:static; }
        .gme-images-layout { grid-template-columns:minmax(0,1fr); }
        .gme-film { flex-direction:row; overflow-x:auto; padding-bottom:4px; }
        .gme-film-item { width:72px; flex:none; }
        .gme-film-add { min-height:72px; writing-mode:horizontal-tb; }
        .gme-slot-editor .gme-slot-media { max-width:none; }
      }

      /* 上架页 */
      .gme-toolbar .gme-push { margin-left:auto; }
      .gme-toolbar .gme-push + .gme-icon-btn { margin-left:0; }
      .gme-table.listing { min-width:1440px; }
      .gme-table.listing td { padding-top:9px; padding-bottom:9px; }
      .gme-table.listed { min-width:980px; }
      .gme-table.listed th, .gme-table.listed td { padding:6px 10px; }
      .gme-table.listed .gme-thumb { width:36px; height:36px; border-radius:7px; }
      .gme-table.listed .gme-prod { gap:8px; }
      .gme-table.listed .gme-num { text-align:right; }
      .gme-table.listed .gme-time { overflow:visible; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .gme-table.listed tbody tr { cursor:pointer; }
      .gme-table.listed .gme-muted { color:var(--dsw-alias-label-tertiary); }
      .gme-nm-links { display:inline-flex; flex-wrap:wrap; gap:2px 8px; align-items:center; }
      .gme-nm-item { display:inline-flex; align-items:center; gap:0; }
      .gme-nm-links a { font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-primary); text-decoration:none; }
      .gme-nm-links a:hover { text-decoration:underline; }
      .gme-lw-body { display:grid; grid-template-columns:minmax(0,1fr) 300px; gap:16px; align-items:start; }
      .gme-lw-main { display:flex; flex-direction:column; gap:14px; min-width:0; }
      .gme-lw-side { position:sticky; top:88px; display:flex; flex-direction:column; gap:18px; padding:16px 18px; border-radius:14px;
        border:1px solid var(--dsw-alias-border-l4); background:var(--gme-surface); }
      .gme-check-list { display:flex; flex-direction:column; gap:6px; margin:0; padding:0; list-style:none; font-size:12.5px; line-height:1.5;
        color:var(--dsw-alias-label-secondary); }
      .gme-check-list li { display:flex; gap:7px; }
      .gme-check-list li::before { content:'•'; flex:none; font-weight:700; color:var(--gme-danger-ink); }
      .gme-check-list li.ok { color:color-mix(in srgb, var(--gme-ok) 80%, var(--dsw-alias-label-primary)); }
      .gme-check-list li.ok::before { content:'✓'; color:inherit; }
      .gme-track { display:flex; flex-direction:column; gap:8px; margin:0; padding:0; list-style:none; font-size:12.5px;
        color:var(--dsw-alias-label-tertiary); }
      .gme-track li { display:flex; align-items:center; gap:9px; }
      .gme-track-dot { width:20px; height:20px; flex:none; border-radius:50%; display:flex; align-items:center; justify-content:center;
        font-size:10.5px; font-weight:700; border:1px solid var(--dsw-alias-border-l3); }
      .gme-track li.done { color:var(--dsw-alias-label-secondary); }
      .gme-track li.done .gme-track-dot { border-color:transparent; color:#fff; background:var(--gme-ok); }
      .gme-track li.error { color:var(--gme-danger-ink); font-weight:600; }
      .gme-track li.error .gme-track-dot { border-color:transparent; color:#fff; background:var(--gme-danger); }
      .gme-track li.now { color:var(--dsw-alias-label-primary); font-weight:600; }
      .gme-track li.now .gme-track-dot { border-color:var(--dsw-alias-label-primary); color:var(--dsw-alias-label-primary); }
      .gme-picks { display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:8px; }
      .gme-pick { display:flex; flex-direction:column; gap:3px; padding:10px 12px; border-radius:10px; text-align:left; cursor:pointer;
        font-family:inherit; color:var(--dsw-alias-label-primary); background:transparent; border:1px solid var(--dsw-alias-border-l3);
        transition:background-color .16s ease-out, border-color .16s ease-out; }
      .gme-pick:not(:disabled):hover { background:var(--dsw-alias-interactive-bg-hover); }
      .gme-pick.on { border-color:var(--dsw-alias-border-l2); background:var(--gme-select); box-shadow:0 0 0 1px var(--dsw-alias-border-l2); }
      .gme-pick:disabled { cursor:default; }
      .gme-pick:focus-visible { outline:2px solid var(--gme-focus); outline-offset:2px; }
      .gme-pick-name { font-size:13.5px; font-weight:600; }
      .gme-pick-sub { font-size:11.5px; color:var(--dsw-alias-label-tertiary); }
      .gme-pick-reason { font-size:12px; line-height:1.5; color:var(--dsw-alias-label-secondary); }
      .gme-subject-results { display:flex; flex-direction:column; max-height:260px; overflow-y:auto; border-radius:10px;
        border:1px solid var(--dsw-alias-border-l4); scrollbar-width:thin; }
      .gme-subject-results button { display:flex; justify-content:space-between; gap:12px; padding:8px 12px; border:0; text-align:left;
        border-bottom:1px solid var(--dsw-alias-border-l4); background:transparent; cursor:pointer; font-family:inherit; font-size:13px;
        color:var(--dsw-alias-label-primary); }
      .gme-subject-results button:hover { background:var(--dsw-alias-interactive-bg-hover); }
      .gme-subject-results button.on { background:var(--gme-select); }
      .gme-subject-results button:focus-visible { outline:2px solid var(--gme-focus); outline-offset:-2px; }
      .gme-subject-more { padding:8px 12px; }
      .gme-charcs { display:grid; grid-template-columns:repeat(auto-fill, minmax(280px, 1fr)); gap:12px 16px; }
      .gme-charc { display:flex; flex-direction:column; gap:5px; min-width:0; }
      .gme-charc-label { display:flex; align-items:baseline; flex-wrap:wrap; gap:2px 6px; font-size:12.5px; font-weight:600;
        color:var(--dsw-alias-label-primary); }
      .gme-charc-label small { font-size:11.5px; font-weight:400; color:var(--dsw-alias-label-tertiary); }
      .gme-charc .gme-input { height:34px; font-size:13px; }
      .gme-charc-err { font-size:11.5px; color:var(--gme-danger-ink); }
      .gme-card > .gme-inline .gme-alert { flex:1; }
      @container (max-width: 1100px) {
        .gme-lw-body { grid-template-columns:minmax(0,1fr); }
        .gme-lw-side { position:static; }
      }

      /* 货盘 */
      .gme-filters { display:flex; flex-direction:column; gap:10px; padding:14px 16px; }
      .gme-filter-row { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
      .gme-filter-row .gme-input.sm { width:170px; }
      .gme-filter-row .gme-select.sm { min-width:150px; }
      .gme-range { display:inline-flex; align-items:center; gap:6px; font-size:12.5px; color:var(--dsw-alias-label-tertiary); }
      .gme-range .gme-input.sm { width:112px; }
      .gme-range-label { color:var(--dsw-alias-label-secondary); }
      .gme-online-tabs { padding-top:4px; border-top:1px solid var(--dsw-alias-border-l4); }
      a.gme-link-btn { display:inline-block; text-decoration:none; }
      .gme-online-actions { display:flex; align-items:center; flex-wrap:wrap; gap:8px 10px; padding:12px 16px; }
      .gme-online-actions .gme-btn { height:32px; padding:0 13px; font-size:12.5px; }
      .gme-online-actions .gme-icon-btn { margin-left:0; }
      .gme-online-picked { font-size:13px; font-weight:600; margin-right:4px; }
      .gme-sync-state { margin-left:auto; font-size:12px; color:var(--dsw-alias-label-tertiary); }
      .gme-sync-state.on { color:var(--dsw-alias-label-primary); }
      .gme-menu-wrap { position:relative; }
      .gme-menu { position:absolute; top:calc(100% + 6px); left:0; z-index:20; min-width:180px; display:flex; flex-direction:column;
        padding:5px; border-radius:12px; background:var(--gme-surface); border:1px solid var(--dsw-alias-border-l3);
        box-shadow:0 14px 36px -12px rgba(0,0,0,.45); animation:gme-pop .14s ease-out; }
      .gme-menu button { height:34px; padding:0 12px; border:0; border-radius:8px; background:transparent; text-align:left; cursor:pointer;
        font-family:inherit; font-size:13px; color:var(--dsw-alias-label-primary); }
      .gme-menu button:hover, .gme-menu button:focus-visible { background:var(--dsw-alias-interactive-bg-hover); outline:none; }
      .gme-menu button.danger { color:var(--gme-danger-ink); }
      .gme-menu.gme-ref-menu { position:fixed; z-index:40; min-width:108px; }
      .gme-table.online { min-width:1500px; }
      .gme-table.online th.shop, .gme-table.online td.shop { width:96px; max-width:96px; }
      .gme-table.online td { padding-top:10px; padding-bottom:10px; }
      .gme-table.online .gme-thumb { width:54px; height:54px; }
      .gme-prod a.gme-prod-title { text-decoration:none; }
      .gme-prod-meta { display:flex; flex-wrap:wrap; gap:1px 10px; font-size:11.5px; color:var(--dsw-alias-label-tertiary); }
      .gme-prod-meta b { font-weight:500; color:var(--dsw-alias-label-secondary); }
      .gme-merged { color:var(--dsw-alias-label-secondary); }
      .gme-price-now { font-weight:600; color:var(--dsw-alias-label-primary); }
      .gme-price-was { display:block; margin-top:2px; font-size:11.5px; color:var(--dsw-alias-label-tertiary); }
      .gme-price-was s { margin-right:6px; }
      .gme-price-note { display:block; margin-top:3px; max-width:200px; font-size:11.5px; line-height:1.45; color:var(--dsw-alias-label-secondary);
        overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
      .gme-price-note.bad { color:var(--gme-danger-ink); }
      .gme-price-note.muted { color:var(--dsw-alias-label-tertiary); }
      .gme-pager { display:flex; align-items:center; flex-wrap:wrap; gap:8px; padding:12px 16px;
        border-top:1px solid var(--dsw-alias-border-l4); font-size:12.5px; color:var(--dsw-alias-label-secondary); }
      .gme-pager-total { margin-right:auto; }
      .gme-pager-pages { display:inline-flex; align-items:center; gap:4px; }
      .gme-pager-pages button { min-width:30px; height:30px; padding:0 8px; border-radius:8px; border:1px solid var(--dsw-alias-border-l3);
        background:transparent; cursor:pointer; font-family:inherit; font-size:12.5px; font-variant-numeric:tabular-nums;
        color:var(--dsw-alias-label-secondary); display:inline-flex; align-items:center; justify-content:center; }
      .gme-pager-pages button:not(:disabled):hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
      .gme-pager-pages button.on { border-color:var(--dsw-alias-border-l2); background:var(--gme-select); color:var(--dsw-alias-label-primary); font-weight:600; }
      .gme-pager-pages button:disabled { opacity:.45; cursor:default; }
      .gme-pager-gap { padding:0 2px; color:var(--dsw-alias-label-tertiary); }
      .gme-skip-list { margin:0; padding-left:18px; font-size:12.5px; line-height:1.7; color:var(--dsw-alias-label-secondary); }

      @keyframes gme-fade { from { opacity:0; } }
      @keyframes gme-pop { from { opacity:0; transform:translateY(8px) scale(.985); } }
      @media (prefers-reduced-motion: reduce) {
        .gme-overlay, .gme-dialog, .gme-lightbox, .gme-table.collect tr.fresh td { animation:none; }
        .gme-tile img, .gme-tile-tools { transition:none; }
        .gme-spin { animation-duration:2.4s; }
      }
      @media (max-width: 680px) { .gme-form-row { grid-template-columns:1fr; } }
    `

    // 热重载会留下旧版本的样式标签，统一收敛成一个再写入当前 CSS
    function ensureStyle() {
      if (typeof document === 'undefined') return
      const tags = document.querySelectorAll('style[data-gme-style]')
      tags.forEach((tag, i) => { if (i > 0) tag.remove() })
      const el = tags[0] || document.head.appendChild(document.createElement('style'))
      el.setAttribute('data-gme-style', '1')
      if (el.textContent !== CSS) el.textContent = CSS
    }

    /* ------------------------------- 侧栏图标 ------------------------------- */
    function PanelIcon({ size }) {
      const s = typeof size === 'number' ? size : 20
      return h('svg', { viewBox: '0 0 36 36', width: s, height: s, 'aria-hidden': true, style: { display: 'block' } },
        h('rect', { x: 6, y: 8, width: 24, height: 20, rx: 3, fill: 'none', stroke: 'currentColor', strokeWidth: 2.4 }),
        h('path', { d: 'M9 14h18M9 20h18', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' }),
        h('rect', { x: 9, y: 23, width: 7, height: 3, rx: 1.5, fill: 'currentColor' }))
    }

    function BrandMark() {
      return h('svg', { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.9, strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M7.5 4.5h9L20 9l-8 10.5L4 9Z' }),
        h('path', { d: 'M4 9h16M9.5 4.5 12 9l2.5-4.5M12 9v10.5' }))
    }

    /* ------------------------------ 概览（使用说明） ------------------------------ */
    function Overview() {
      return h('section', { className: 'gme-guide', 'aria-labelledby': 'gme-guide-title' },
        h('div', { className: 'gme-guide-head' },
          h('span', { className: 'gme-guide-icon' }, GuideIcon(20)),
          h('div', null,
            h('h2', { className: 'gme-guide-title', id: 'gme-guide-title' }, '使用说明'),
            h('p', { className: 'gme-guide-sub' }, '1688 采集到 Wildberries 上架，一套做完'))),
        h('ol', { className: 'gme-steps' },
          STEPS.map(([title, desc], i) => h('li', { className: 'gme-step', key: title },
            h('span', { className: 'gme-step-num', 'aria-hidden': true }, String(i + 1)),
            h('div', { className: 'gme-step-body' },
              h('span', { className: 'gme-step-title' }, title),
              h('span', { className: 'gme-step-desc' }, desc))))))
    }

    /* ------------------------------- 对话框 ------------------------------- */
    // onClose 为 null 时（提交中）不响应 Esc 与遮罩点击
    // after 渲染在对话框之外（如大图预览），避免被对话框的 overflow 与入场动画的 transform 裁切
    function Dialog({ labelledBy, size, onClose, children, after }) {
      useEffect(() => {
        if (!onClose) return undefined
        const onKey = (e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          onClose()
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [onClose])

      return h('div', {
        className: 'gme-overlay',
        onMouseDown: (e) => { if (e.target === e.currentTarget && onClose) onClose() },
      },
        h('div', {
          className: 'gme-dialog' + (size ? ' ' + size : ''),
          role: 'dialog', 'aria-modal': true, 'aria-labelledby': labelledBy,
        }, children),
        after)
    }

    function ConfirmDialog({ title, message, confirmLabel, onCancel, onConfirm, tone }) {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const cancelRef = useRef(null)
      useEffect(() => { if (cancelRef.current) cancelRef.current.focus() }, [])

      const confirm = async () => {
        setBusy(true)
        setError('')
        try {
          await onConfirm()
        } catch (err) {
          setError(err.message)
          setBusy(false)
        }
      }

      return h(Dialog, { labelledBy: 'gme-confirm-title', size: 'sm', onClose: busy ? null : onCancel },
        h('div', { className: 'gme-dialog-head' },
          h('h2', { className: 'gme-dialog-title', id: 'gme-confirm-title' }, title)),
        h('div', { className: 'gme-dialog-body' },
          error && h('p', { className: 'gme-alert', role: 'alert' }, error),
          h('p', { className: 'gme-dialog-text' }, message)),
        h('div', { className: 'gme-dialog-foot' },
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', ref: cancelRef, onClick: onCancel, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'gme-btn ' + (tone === 'primary' ? 'gme-btn-primary' : 'gme-btn-danger'), onClick: confirm, disabled: busy },
            busy ? '处理中…' : confirmLabel)))
    }

    /* ---------------------------- 店铺授权表单 ---------------------------- */
    function ShopModal({ shop, onClose, onSaved }) {
      const editing = Boolean(shop)
      const [form, setForm] = useState(() => ({
        name: shop ? shop.name : '',
        currency: shop ? shop.currency : '',
        token: '',
        watermark_id: shop && shop.watermark_id ? shop.watermark_id : '',
        remark: shop ? shop.remark || '' : '',
      }))
      const [errors, setErrors] = useState({})
      const [serverError, setServerError] = useState('')
      const [submitting, setSubmitting] = useState(false)
      const [showToken, setShowToken] = useState(false)
      const nameRef = useRef(null)
      useEffect(() => { if (nameRef.current) nameRef.current.focus() }, [])

      const bind = (key) => ({
        value: form[key],
        onChange: (e) => {
          const value = e.target.value
          setForm(prev => ({ ...prev, [key]: value }))
          setErrors(prev => (prev[key] ? { ...prev, [key]: '' } : prev))
        },
        'aria-invalid': errors[key] ? true : undefined,
        'aria-describedby': errors[key] ? `gme-err-${key}` : undefined,
      })
      const fieldError = (key) => errors[key] && h('p', { className: 'gme-error', id: `gme-err-${key}` }, errors[key])

      const willVerify = !editing || Boolean(form.token.trim())

      const submit = async (e) => {
        e.preventDefault()
        const next = {}
        if (!form.name.trim()) next.name = '请输入店铺名称'
        if (!form.currency) next.currency = '请选择货币类型'
        if (!editing && !form.token.trim()) next.token = '请输入访问令牌'
        setErrors(next)
        if (Object.keys(next).length) return

        setSubmitting(true)
        setServerError('')
        try {
          await api(editing ? `/api/shops/${shop.id}` : '/api/shops', {
            method: editing ? 'PUT' : 'POST',
            body: JSON.stringify(form),
          })
          onSaved()
        } catch (err) {
          setServerError(err.message)
          setSubmitting(false)
        }
      }

      return h(Dialog, { labelledBy: 'gme-shop-title', onClose: submitting ? null : onClose },
        h('div', { className: 'gme-dialog-head' },
          h('span', { className: 'gme-wb logo', 'aria-hidden': true }, 'wb'),
          h('h2', { className: 'gme-dialog-title', id: 'gme-shop-title' }, editing ? '修改 WB 店铺授权' : '添加 WB 店铺授权'),
          h('button', {
            type: 'button', className: 'gme-icon-btn plain', 'aria-label': '关闭',
            onClick: onClose, disabled: submitting,
          }, CloseIcon(18))),
        h('form', { className: 'gme-dialog-body', id: 'gme-shop-form', onSubmit: submit, noValidate: true },
          serverError && h('p', { className: 'gme-alert', role: 'alert' }, serverError),

          h('div', { className: 'gme-form-row' },
            h('div', { className: 'gme-field' },
              h('label', { className: 'gme-label', htmlFor: 'gme-shop-name' }, h('span', { className: 'gme-req' }, '*'), '店铺名称'),
              h('input', {
                id: 'gme-shop-name', className: 'gme-input', ref: nameRef, maxLength: 60,
                placeholder: '请输入 WB 店铺名称', autoComplete: 'off', ...bind('name'),
              }),
              fieldError('name')),
            h('div', { className: 'gme-field' },
              h('label', { className: 'gme-label', htmlFor: 'gme-shop-currency' }, h('span', { className: 'gme-req' }, '*'), '货币类型'),
              h('select', { id: 'gme-shop-currency', className: 'gme-select', required: true, ...bind('currency') },
                h('option', { value: '', disabled: true }, '请选择 WB 店铺的货币类型'),
                WB_CURRENCIES.map(([code, label]) => h('option', { key: code, value: code }, label))),
              fieldError('currency'))),

          h('div', { className: 'gme-field' },
            h('div', { className: 'gme-label-row' },
              h('label', { className: 'gme-label', htmlFor: 'gme-shop-token' },
                editing ? null : h('span', { className: 'gme-req' }, '*'), '访问令牌'),
              h('span', { className: 'gme-label-note' }, '请绑定「个人令牌」，「基础令牌」和「测试令牌」会导致功能不可用！')),
            h('div', { className: 'gme-input-wrap' },
              h('input', {
                id: 'gme-shop-token', className: 'gme-input gme-token-input', type: showToken ? 'text' : 'password',
                autoComplete: 'off', spellCheck: false,
                placeholder: editing
                  ? `留空则不修改（当前令牌尾号 ${shop.token_tail || '—'}）`
                  : '请绑定「个人令牌」，而非「基础令牌」或「测试令牌」',
                ...bind('token'),
              }),
              h('button', {
                type: 'button', className: 'gme-icon-btn plain',
                'aria-label': showToken ? '隐藏令牌' : '显示令牌', 'aria-pressed': showToken,
                onClick: () => setShowToken(v => !v),
              }, (showToken ? EyeIcon : EyeOffIcon)(18))),
            fieldError('token') || h('p', { className: 'gme-hint' },
              '个人令牌有效但权限不完整时仍可绑定；缺失权限会在店铺列表中提示。')),

          h('div', { className: 'gme-field' },
            h('label', { className: 'gme-label', htmlFor: 'gme-shop-watermark' }, '绑定水印'),
            h('p', { className: 'gme-label-sub' }, '绑定水印是为了防止跟卖，方便跟卖投诉'),
            h('select', { id: 'gme-shop-watermark', className: 'gme-select', ...bind('watermark_id') },
              h('option', { value: '' }, '不绑定水印')),
            h('p', { className: 'gme-hint' }, '暂无水印模板')),

          h('div', { className: 'gme-field' },
            h('label', { className: 'gme-label', htmlFor: 'gme-shop-remark' }, '备注'),
            h('textarea', {
              id: 'gme-shop-remark', className: 'gme-textarea', maxLength: REMARK_MAX,
              placeholder: '请输入备注信息', ...bind('remark'),
            }),
            h('span', { className: 'gme-counter' }, `${form.remark.length}/${REMARK_MAX}`))),

        h('div', { className: 'gme-dialog-foot' },
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onClose, disabled: submitting }, '取消'),
          h('button', { type: 'submit', form: 'gme-shop-form', className: 'gme-btn gme-btn-primary', disabled: submitting },
            submitting ? (willVerify ? '保存并校验中…' : '保存中…') : '确定')))
    }

    /* ---------------------------- 店铺上架设置 ---------------------------- */
    const WAREHOUSE_TYPES = { 1: 'FBS', 2: 'DBS', 3: 'DBW', 5: '到店自提', 6: 'EDBS' }
    const CURRENCY_SIGN = { CNY: '¥', RUB: '₽' }
    const VENDOR_PREFIX_RE = /^[0-9A-Za-z_-]{0,12}$/

    // 售价是买家实付的折后价，WB 要的是划线原价：原价 = 售价 ÷ (1 − 折扣)，向上取整
    /** 与工作台 planPrice 同一算法：售价 → WB 整数原价 + 实际折扣（除不尽时在 ±10% 内换折扣，让折后价正好等于售价）。 */
    function planPrice(price, discount) {
      const cents = Math.round(Number(price) * 100)
      const d = Number(discount)
      if (!(cents > 0) || !Number.isInteger(d) || d < 0 || d > 95) return null
      const exact = (x) => (cents % (100 - x) === 0 ? { price: cents / (100 - x), discount: x } : null)
      let plan = exact(d)
      for (let step = 1; !plan && d > 0 && step <= 10; step += 1) {
        plan = [d - step, d + step].filter(x => x >= 1 && x <= 95).map(exact).find(Boolean) || null
      }
      if (!plan) {
        const raw = cents / (100 - d)
        const floor = Math.max(1, Math.floor(raw))
        const ceil = Math.ceil(raw)
        plan = { price: Math.abs(floor * (100 - d) - cents) < Math.abs(ceil * (100 - d) - cents) ? floor : ceil, discount: d }
      }
      return { ...plan, final: Math.round(plan.price * (100 - plan.discount)) / 100 }
    }
    function listPrice(price, discount) {
      const plan = planPrice(price, discount)
      return plan ? plan.price : null
    }

    function ShopListingSummary({ shop }) {
      const d = shop.listing
      return h('div', { title: d.warehouse_name || undefined },
        h('span', null, `折扣 ${d.discount_percent}% · 库存 ${d.stock}${d.brand ? ` · ${d.brand}` : ''}`),
        d.warehouse_id
          ? h('span', { className: 'gme-status-detail' }, `仓库：${d.warehouse_name || d.warehouse_id}`)
          : h('span', { className: 'gme-status-detail gme-bad' }, '未选 FBS 仓库'))
    }

    function ListingDefaultsDialog({ shop, onClose, onSaved }) {
      const d = shop.listing
      const [form, setForm] = useState({
        brand: d.brand, discount_percent: String(d.discount_percent), stock: String(d.stock),
        warehouse_id: d.warehouse_id ? String(d.warehouse_id) : '', vendor_prefix: d.vendor_prefix,
      })
      const [warehouses, setWarehouses] = useState(null)
      const [whError, setWhError] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')

      const loadWarehouses = useCallback(async () => {
        setWarehouses(null)
        setWhError('')
        try {
          const data = await api(`/api/shops/${shop.id}/warehouses`)
          setWarehouses([...data.items].sort((a, b) => Number(b.delivery_type === 1) - Number(a.delivery_type === 1)))
        } catch (err) {
          setWhError(err.message)
          setWarehouses([])
        }
      }, [shop.id])
      useEffect(() => { loadWarehouses() }, [loadWarehouses])

      const bind = (key) => ({ value: form[key], onChange: (e) => { const value = e.target.value; setForm(prev => ({ ...prev, [key]: value })) } })
      const discount = Number(form.discount_percent)
      const discountOk = form.discount_percent.trim() !== '' && Number.isInteger(discount) && discount >= 0 && discount <= 95
      const stock = Number(form.stock)
      const stockOk = form.stock.trim() !== '' && Number.isInteger(stock) && stock >= 0 && stock <= 100000
      const prefixOk = VENDOR_PREFIX_RE.test(form.vendor_prefix.trim())
      const sign = CURRENCY_SIGN[shop.currency] || ''
      const known = (warehouses || []).some(w => String(w.id) === form.warehouse_id)

      const save = async () => {
        if (!discountOk || !stockOk || !prefixOk) return
        setBusy(true)
        setError('')
        try {
          const picked = (warehouses || []).find(w => String(w.id) === form.warehouse_id)
          onSaved(await api(`/api/shops/${shop.id}/listing`, {
            method: 'PUT',
            body: JSON.stringify({
              brand: form.brand.trim(), discount_percent: discount, stock, vendor_prefix: form.vendor_prefix.trim(),
              warehouse_id: form.warehouse_id ? Number(form.warehouse_id) : null,
              warehouse_name: picked ? picked.name : form.warehouse_id === String(d.warehouse_id) ? d.warehouse_name : '',
            }),
          }))
        } catch (err) {
          setError(err.message)
          setBusy(false)
        }
      }

      return h(Dialog, { labelledBy: 'gme-ld-title', onClose: busy ? null : onClose },
        h('div', { className: 'gme-dialog-head' },
          h('span', { className: 'gme-wb logo', 'aria-hidden': true }, 'wb'),
          h('div', { className: 'gme-dialog-heading' },
            h('h2', { className: 'gme-dialog-title', id: 'gme-ld-title' }, '上架设置'),
            h('span', { className: 'gme-dialog-sub' }, `${shop.name} · 新商品默认用这些值，单个商品在上品页还能改`)),
          h('button', { type: 'button', className: 'gme-icon-btn plain', 'aria-label': '关闭', onClick: onClose, disabled: busy }, CloseIcon(18))),
        h('div', { className: 'gme-dialog-body' },
          error && h('p', { className: 'gme-alert', role: 'alert' }, error),
          h('div', { className: 'gme-field' },
            h('div', { className: 'gme-label-row' },
              h('label', { className: 'gme-label', htmlFor: 'gme-ld-wh' }, h('span', { className: 'gme-req' }, '*'), 'FBS 仓库'),
              whError && h('button', { type: 'button', className: 'gme-link-btn', onClick: loadWarehouses }, '重新读取')),
            h('select', {
              id: 'gme-ld-wh', className: 'gme-select', disabled: warehouses === null, ...bind('warehouse_id'),
              'aria-invalid': form.warehouse_id ? undefined : true,
            },
              h('option', { value: '' }, warehouses === null ? '正在读取 WB 仓库…' : '选择发货仓库'),
              form.warehouse_id && !known && h('option', { value: form.warehouse_id }, d.warehouse_name || `仓库 ${form.warehouse_id}`),
              (warehouses || []).map(w => h('option', { key: w.id, value: String(w.id) },
                `${w.name}（${WAREHOUSE_TYPES[w.delivery_type] || '其他'}）`))),
            whError
              ? h('p', { className: 'gme-error' }, whError)
              : h('p', { className: 'gme-hint' }, warehouses && !warehouses.length
                ? 'WB 后台还没有卖家仓库，先在 WB 卖家后台「仓库」里建一个 FBS 仓库。'
                : '上架时库存会设到这个仓库。')),
          h('div', { className: 'gme-form-row' },
            h('div', { className: 'gme-field' },
              h('label', { className: 'gme-label', htmlFor: 'gme-ld-discount' }, '默认折扣 %'),
              h('input', {
                id: 'gme-ld-discount', className: 'gme-input', inputMode: 'numeric', ...bind('discount_percent'),
                'aria-invalid': discountOk ? undefined : true,
              }),
              h('p', { className: discountOk ? 'gme-hint' : 'gme-error' }, discountOk
                ? (shop.currency === 'CNY'
                  ? `跨境店：提交给 WB 的是加工定价（¥），不要再乘汇率。俄罗斯买家看到的 ₽ 由平台换算。例：定价 ¥100 → 原价 ¥${listPrice(100, discount) ?? '…'}，提交折后 ¥100`
                  : `加工页的定价当折后价。例：定价 ${sign}100 → 原价 ${sign}${listPrice(100, discount)}，买家实付 ${sign}100`)
                : '要是 0 到 95 的整数')),
            h('div', { className: 'gme-field' },
              h('label', { className: 'gme-label', htmlFor: 'gme-ld-stock' }, '默认库存（每个规格）'),
              h('input', {
                id: 'gme-ld-stock', className: 'gme-input', inputMode: 'numeric', ...bind('stock'),
                'aria-invalid': stockOk ? undefined : true,
              }),
              !stockOk && h('p', { className: 'gme-error' }, '要是 0 到 100000 的整数'))),
          h('div', { className: 'gme-form-row' },
            h('div', { className: 'gme-field' },
              h('label', { className: 'gme-label', htmlFor: 'gme-ld-brand' }, '默认品牌'),
              h('input', { id: 'gme-ld-brand', className: 'gme-input', maxLength: 100, placeholder: '留空则不填品牌', ...bind('brand') }),
              h('p', { className: 'gme-hint' }, '品牌要先在 WB 卖家后台登记过，否则建卡会被拒。')),
            h('div', { className: 'gme-field' },
              h('label', { className: 'gme-label', htmlFor: 'gme-ld-prefix' }, '货号前缀'),
              h('input', {
                id: 'gme-ld-prefix', className: 'gme-input', maxLength: 12, ...bind('vendor_prefix'),
                'aria-invalid': prefixOk ? undefined : true,
              }),
              h('p', { className: prefixOk ? 'gme-hint' : 'gme-error' }, prefixOk
                ? `货号 = 前缀-1688商品号-规格序号，如 ${form.vendor_prefix.trim() ? form.vendor_prefix.trim() + '-' : ''}6789012345-1`
                : '只能用字母、数字、- 和 _，最多 12 个字符')))),
        h('div', { className: 'gme-dialog-foot' },
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onClose, disabled: busy }, '取消'),
          h('button', {
            type: 'button', className: 'gme-btn gme-btn-primary', onClick: save,
            disabled: busy || !discountOk || !stockOk || !prefixOk,
          }, busy ? '保存中…' : '保存')))
    }

    /* -------------------------------- 店铺页 -------------------------------- */
    function ShopStatus({ shop }) {
      const meta = SHOP_STATUS[shop.status] || SHOP_STATUS.unverified
      return h('div', { title: shop.status_detail || undefined },
        h('span', { className: 'gme-status ' + meta.tone }, meta.label),
        shop.status_detail && h('span', { className: 'gme-status-detail' }, shop.status_detail))
    }

    function StoreView({ openOverlay, closeOverlay }) {
      const [shops, setShops] = useState(null)
      const [loadError, setLoadError] = useState('')
      const [loading, setLoading] = useState(false)
      const [notice, setNotice] = useState('')
      const [verifyingId, setVerifyingId] = useState('')

      const load = useCallback(async () => {
        setLoading(true)
        setLoadError('')
        try {
          const data = await api('/api/shops')
          setShops(data.items)
        } catch (err) {
          setLoadError(err.message)
        } finally {
          setLoading(false)
        }
      }, [])
      useEffect(() => { load() }, [load])

      const openEditor = (shop) => openOverlay(h(ShopModal, {
        shop,
        onClose: closeOverlay,
        onSaved: () => { closeOverlay(); load() },
      }))

      const openListing = (shop) => openOverlay(h(ListingDefaultsDialog, {
        shop,
        onClose: closeOverlay,
        onSaved: (updated) => {
          closeOverlay()
          setShops(list => list.map(item => (item.id === updated.id ? updated : item)))
        },
      }))

      const askDelete = (shop) => openOverlay(h(ConfirmDialog, {
        title: '删除店铺授权',
        message: `确定删除「${shop.name}」吗？删除后该店铺的令牌会从本机移除，需要重新添加授权。`,
        confirmLabel: '删除',
        onCancel: closeOverlay,
        onConfirm: async () => {
          await api(`/api/shops/${shop.id}`, { method: 'DELETE' })
          closeOverlay()
          load()
        },
      }))

      const reverify = async (shop) => {
        setVerifyingId(shop.id)
        setNotice('')
        try {
          const updated = await api(`/api/shops/${shop.id}/verify`, { method: 'POST' })
          setShops(list => list.map(item => (item.id === updated.id ? updated : item)))
        } catch (err) {
          setNotice(err.message)
        } finally {
          setVerifyingId('')
        }
      }

      let content
      if (!shops) {
        content = loadError
          ? h('div', { className: 'gme-empty', role: 'alert' },
              h('p', { className: 'gme-empty-title' }, '无法读取店铺列表'),
              h('p', { className: 'gme-empty-hint' }, `${loadError}。请先在项目的 workbench 目录运行 node server.js。`),
              h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: load, disabled: loading }, loading ? '连接中…' : '重试'))
          : h('div', { className: 'gme-empty' }, h('p', { className: 'gme-empty-hint' }, '加载中…'))
      } else {
        content = h(React.Fragment, null,
          h('div', { className: 'gme-table-wrap' },
            h('table', { className: 'gme-table' },
              h('colgroup', null, SHOP_COLUMNS.map(([key, , width]) => h('col', { key, style: { width } }))),
              h('thead', null,
                h('tr', null, SHOP_COLUMNS.map(([key, label]) => h('th', {
                  key, scope: 'col', className: key === 'ops' ? 'gme-col-ops' : undefined,
                }, label)))),
              shops.length > 0 && h('tbody', null, shops.map((shop, i) => h('tr', { key: shop.id },
                h('td', { className: 'gme-num' }, i + 1),
                h('td', { title: shop.name }, shop.name),
                h('td', { className: 'gme-mono' }, shop.token_tail ? `****${shop.token_tail}` : '—'),
                h('td', null, shop.currency),
                h('td', null, h(ShopStatus, { shop })),
                h('td', null, h(ShopListingSummary, { shop })),
                h('td', { className: shop.watermark_id ? undefined : 'gme-muted' }, shop.watermark_id ? '已绑定' : '未绑定'),
                h('td', { className: shop.remark ? undefined : 'gme-muted', title: shop.remark || undefined }, shop.remark || '—'),
                h('td', { className: 'gme-num' }, formatTime(shop.updated_at)),
                h('td', { className: 'gme-col-ops' },
                  h('div', { className: 'gme-ops' },
                    h('button', { type: 'button', className: 'gme-link-btn', onClick: () => openListing(shop) }, '上架设置'),
                    h('button', { type: 'button', className: 'gme-link-btn', onClick: () => openEditor(shop) }, '修改'),
                    h('button', {
                      type: 'button', className: 'gme-link-btn', onClick: () => reverify(shop),
                      disabled: verifyingId === shop.id,
                    }, verifyingId === shop.id ? '校验中…' : '校验'),
                    h('button', { type: 'button', className: 'gme-link-btn danger', onClick: () => askDelete(shop) }, '删除')))))))),
          shops.length === 0 && h('div', { className: 'gme-empty' },
            h('span', { className: 'gme-empty-icon' }, NAV[1].icon(28)),
            h('p', { className: 'gme-empty-title' }, '还没有店铺'),
            h('p', { className: 'gme-empty-hint' }, '点击左上角「添加店铺」开始配置')))
      }

      return h('div', null,
        h('div', { className: 'gme-view-head' },
          h('h2', { className: 'gme-view-title' }, '店铺'),
          h('p', { className: 'gme-view-sub' }, '授权 Wildberries 店铺后，即可上架商品、同步和管理货盘。')),
        h('section', { className: 'gme-panel', 'aria-label': '店铺列表' },
          h('div', { className: 'gme-toolbar' },
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-primary', onClick: () => openEditor(null), disabled: !shops,
            }, PlusIcon(16), '添加店铺'),
            h('span', { className: 'gme-toolbar-meta' },
              h('span', { className: 'gme-wb chip' }, 'WB'),
              shops ? `已绑定 ${shops.length} 个店铺` : '店铺授权'),
            h('button', {
              type: 'button', className: 'gme-icon-btn', 'aria-label': '刷新', title: '刷新',
              onClick: load, disabled: loading,
            }, RefreshIcon(16))),
          notice && h('p', { className: 'gme-alert', role: 'alert' }, notice),
          content))
    }

    /* ------------------------------ 采集详情 ------------------------------ */
    const SKU_FIELDS = [
      ['price', '价格（¥）', 92],
      ['stock', '库存', 76],
      ['length_mm', '长（cm）', 76],
      ['width_mm', '宽（cm）', 76],
      ['height_mm', '高（cm）', 76],
      ['weight_g', '重量（kg）', 84],
    ]
    const DIM_MM_FIELDS = new Set(['length_mm', 'width_mm', 'height_mm'])
    const IMAGE_FROM = { sku: '规格图补充', detail: '详情图补充' }
    const EMPTY_FILL = Object.fromEntries(SKU_FIELDS.map(([field]) => [field, '']))
    let draftSeq = 0

    function badNumber(text) {
      const value = String(text).trim()
      return value !== '' && !(Number.isFinite(Number(value)) && Number(value) >= 0)
    }

    function mmToCm(value) {
      const n = Number(value)
      if (!Number.isFinite(n)) return String(value ?? '')
      const cm = n / 10
      return String(Number.isInteger(cm) ? cm : Math.round(cm * 10) / 10)
    }

    function cmToMm(text) {
      const value = String(text).trim()
      if (value === '') return ''
      const n = Number(value)
      if (!Number.isFinite(n) || n < 0) return value
      return String(Math.round(n * 10))
    }

    function gToKg(value) {
      const n = Number(value)
      if (!Number.isFinite(n)) return String(value ?? '')
      return String(Math.round(n) / 1000)
    }

    function kgToG(text) {
      const value = String(text).trim()
      if (value === '') return ''
      const n = Number(value)
      if (!Number.isFinite(n) || n < 0) return value
      return String(Math.round(n * 1000))
    }

    function skuFieldText(field, value) {
      if (value == null || value === '') return ''
      if (DIM_MM_FIELDS.has(field)) return mmToCm(value)
      if (field === 'weight_g') return gToKg(value)
      return String(value)
    }

    function skuFieldPayload(field, text) {
      const value = String(text).trim()
      if (DIM_MM_FIELDS.has(field)) return cmToMm(value)
      if (field === 'weight_g') return kgToG(value)
      return value
    }

    // key 只给 React 列表用，不参与「是否有改动」的比较
    function collectDraft(data) {
      return {
        title: data.source_title,
        images: data.images,
        skus: data.skus.map(sku => ({
          key: ++draftSeq, source_sku_id: sku.source_sku_id, name: sku.name, offer_code: sku.offer_code || '',
          ...Object.fromEntries(SKU_FIELDS.map(([field]) => [field, skuFieldText(field, sku[field])])),
        })),
        attributes: Object.entries(data.attributes || {}).map(([name, value]) => ({ key: ++draftSeq, name, value: String(value) })),
      }
    }

    function draftPayload(draft) {
      return {
        source_title: draft.title.trim(),
        image_order: draft.images.map(image => image.name),
        skus: draft.skus.map(sku => ({
          source_sku_id: sku.source_sku_id, name: sku.name.trim(), offer_code: sku.offer_code.trim(),
          ...Object.fromEntries(SKU_FIELDS.map(([field]) => [field, skuFieldPayload(field, sku[field])])),
        })),
        attributes: draft.attributes.map(row => [row.name.trim(), row.value.trim()]).filter(([name, value]) => name || value),
      }
    }

    function draftProblems(draft) {
      const cells = new Set()
      const messages = []
      if (!draft.title.trim()) {
        cells.add('title')
        messages.push('标题不能为空')
      }
      for (const sku of draft.skus) {
        for (const [field] of SKU_FIELDS) if (badNumber(sku[field])) cells.add(`${sku.key}.${field}`)
      }
      if (draft.skus.some(sku => SKU_FIELDS.some(([field]) => cells.has(`${sku.key}.${field}`)))) {
        messages.push('规格里有不是数字或小于 0 的值')
      }
      const names = new Set()
      let attrIssue = ''
      for (const row of draft.attributes) {
        const name = row.name.trim()
        if (!name && row.value.trim()) {
          cells.add(`${row.key}.name`)
          attrIssue = attrIssue || '有属性没填名称'
        } else if (name && names.has(name)) {
          cells.add(`${row.key}.name`)
          attrIssue = attrIssue || `属性「${name}」重复了`
        }
        if (name) names.add(name)
      }
      if (attrIssue) messages.push(attrIssue)
      return { cells, messages }
    }

    function CollectDetail({ id, onClose, onChanged }) {
      const [data, setData] = useState(null)
      const [draft, setDraft] = useState(null)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)
      const [saving, setSaving] = useState(false)
      const [saved, setSaved] = useState(false)
      const [leaving, setLeaving] = useState(false)
      const [preview, setPreview] = useState(null)
      const [fill, setFill] = useState(EMPTY_FILL)
      const [focusKey, setFocusKey] = useState(0)
      const [uploading, setUploading] = useState(false)
      const [uploadNote, setUploadNote] = useState('')
      const uploadRef = useRef(null)

      const load = useCallback(async () => {
        setError('')
        try {
          const detail = await api(`/api/collect/${id}`)
          setData(detail)
          setDraft(collectDraft(detail))
        } catch (err) {
          setError(err.message)
        }
      }, [id])
      useEffect(() => { load() }, [load])

      const base = useMemo(() => (data ? JSON.stringify(draftPayload(collectDraft(data))) : ''), [data])
      const dirty = Boolean(draft) && JSON.stringify(draftPayload(draft)) !== base
      const problems = useMemo(() => (draft ? draftProblems(draft) : { cells: new Set(), messages: [] }), [draft])
      const invalid = (cell) => (problems.cells.has(cell) ? true : undefined)

      const update = (change) => {
        setSaved(false)
        setLeaving(false)
        setDraft(prev => change(prev))
      }
      const updateSku = (key, field, value) => update(d => ({
        ...d, skus: d.skus.map(sku => (sku.key === key ? { ...sku, [field]: value } : sku)),
      }))
      const updateAttr = (key, field, value) => update(d => ({
        ...d, attributes: d.attributes.map(row => (row.key === key ? { ...row, [field]: value } : row)),
      }))
      const addAttr = () => {
        const key = ++draftSeq
        setFocusKey(key)
        update(d => ({ ...d, attributes: [...d.attributes, { key, name: '', value: '' }] }))
      }
      const moveImage = (index, target) => update(d => {
        const images = [...d.images]
        const [image] = images.splice(index, 1)
        images.splice(target, 0, image)
        return { ...d, images }
      })
      const removeImage = (index) => update(d => ({ ...d, images: d.images.filter((_, i) => i !== index) }))

      const fillReady = SKU_FIELDS.some(([field]) => fill[field].trim()) && !SKU_FIELDS.some(([field]) => badNumber(fill[field]))
      const applyFill = () => {
        const values = Object.fromEntries(SKU_FIELDS.filter(([field]) => fill[field].trim()).map(([field]) => [field, fill[field].trim()]))
        update(d => ({ ...d, skus: d.skus.map(sku => ({ ...sku, ...values })) }))
        setFill(EMPTY_FILL)
      }

      const appendUploaded = (image) => {
        const add = (prev) => (prev && prev.images.some(item => item.name === image.name) ? prev : { ...prev, images: [...prev.images, image] })
        setDraft(add)
        setData(add)
      }
      // 上传写入的是已保存图集。当前草稿只在接口带回新图时才会变，所以传完再读一次详情，把草稿里还没有的图补上。标题和规格的未保存修改不动。
      const syncUploadedImages = async (knownNames) => {
        const detail = await api(`/api/collect/${id}`)
        const extra = detail.images.filter(image => !knownNames.has(image.name))
        setData(prev => (prev ? { ...prev, images: detail.images, summary: detail.summary, updated_at: detail.updated_at } : prev))
        if (extra.length) {
          setDraft(prev => {
            if (!prev) return prev
            const seen = new Set(prev.images.map(image => image.name))
            const adding = extra.filter(image => !seen.has(image.name))
            return adding.length ? { ...prev, images: [...prev.images, ...adding] } : prev
          })
        }
        return extra.length > 0
      }
      const uploadImages = async (fileList) => {
        const files = [...fileList].filter(Boolean)
        if (!files.length) return
        const knownNames = new Set((data && data.images || []).map(image => image.name))
        setUploading(true)
        setError('')
        setUploadNote('')
        const notes = []
        const pendingSave = []
        let stored = false
        try {
          for (const file of files) {
            let res
            try {
              res = await fetch(`${API}/api/collect/${id}/images?from=detail`, {
                method: 'POST',
                headers: { 'Content-Type': file.type || 'application/octet-stream' },
                body: file,
              })
            } catch (_) {
              throw new Error('本地工作台未启动（localhost:3000）')
            }
            const body = await res.json().catch(() => null)
            if (!res.ok || !body || body.success === false) throw new Error((body && body.error) || `上传失败（${res.status}）`)
            stored = true
            const result = body.data || {}
            if (result.added && result.image) appendUploaded(result.image)
            else if (result.added) pendingSave.push(file.name)
            else if (result.duplicate) notes.push(`「${file.name}」已经有了`)
            else if (result.full) {
              notes.push('详情图已满')
              break
            } else notes.push(`「${file.name}」没有保存`)
          }
        } catch (err) {
          setError(err.message)
        }
        if (stored) {
          try {
            const revealed = await syncUploadedImages(knownNames)
            if (pendingSave.length && !revealed) pendingSave.forEach(name => notes.push(`「${name}」没有保存`))
            onChanged()
          } catch (err) {
            setError(err.message)
          }
        }
        if (notes.length) setUploadNote(notes.join('；'))
        setUploading(false)
        if (uploadRef.current) uploadRef.current.value = ''
      }

      const save = async () => {
        setSaving(true)
        setError('')
        try {
          const updated = await api(`/api/collect/${id}`, { method: 'PATCH', body: JSON.stringify(draftPayload(draft)) })
          setData(updated)
          setDraft(collectDraft(updated))
          setSaved(true)
          onChanged()
        } catch (err) {
          setError(err.message)
        } finally {
          setSaving(false)
        }
      }

      const requestClose = () => {
        if (dirty) setLeaving(true)
        else onClose()
      }

      const toggleStage = async () => {
        setBusy(true)
        setError('')
        try {
          const updated = await api(`/api/collect/${id}/stage`, {
            method: 'POST',
            body: JSON.stringify({ stage: data.stage === 'processing' ? 'collected' : 'processing' }),
          })
          setData(prev => ({ ...prev, stage: updated.stage }))
          onChanged()
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }

      let body
      if (!data) {
        body = error
          ? h('p', { className: 'gme-alert', role: 'alert' }, error)
          : h('p', { className: 'gme-dialog-text' }, '加载中…')
      } else {
        const s = data.summary
        const stage = COLLECT_STAGE[data.stage] || COLLECT_STAGE.collected
        const images = draft.images
        const short = images.length < s.image_target
        const section = (title, count, content, extra) => h('section', { className: 'gme-section' },
          h('div', { className: 'gme-section-head' },
            h('h3', { className: 'gme-section-title' }, title, count != null && h('span', { className: 'gme-seg-count' }, count)),
            extra),
          content)
        const tool = (label, icon, onClick, disabled, tone) => h('button', {
          type: 'button', className: 'gme-tile-tool' + (tone ? ' ' + tone : ''), title: label, 'aria-label': label,
          onClick, disabled,
        }, icon(14))
        const multi = draft.skus.length > 1

        body = h(React.Fragment, null,
          error && h('p', { className: 'gme-alert', role: 'alert' }, error),
          saved && !dirty && h('p', { className: 'gme-alert ok', role: 'status' }, '已保存。注意：在 1688 重新采集同一商品会覆盖这些修改。'),

          h('div', { className: 'gme-field' },
            h('label', { className: 'gme-label', htmlFor: 'gme-collect-name' }, h('span', { className: 'gme-req' }, '*'), '标题'),
            h('input', {
              id: 'gme-collect-name', className: 'gme-input', maxLength: 300, autoComplete: 'off', value: draft.title,
              'aria-invalid': invalid('title'),
              onChange: (e) => { const title = e.target.value; update(d => ({ ...d, title })) },
            }),
            h('span', { className: 'gme-counter' }, `${draft.title.length}/300`)),

          h('div', { className: 'gme-facts' },
            [
              ['商品号', h('span', { className: 'gme-mono' }, data.source_product_id)],
              ['状态', h('span', { className: 'gme-status ' + stage.tone }, stage.label)],
              ['采集时间', formatTime(data.collected_at)],
              ['价格（¥）', formatRange(s.price)],
              ['重量（kg）', formatWeightKg(s.weight)],
              ['尺寸（cm）', formatSizes(s.sizes)],
            ].map(([label, value]) => h('div', { className: 'gme-fact', key: label },
              h('span', { className: 'gme-fact-label' }, label),
              h('span', { className: 'gme-fact-value' }, value)))),

          section('图片', `${images.length} 张`, h(React.Fragment, null,
            h('input', {
              ref: uploadRef, type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true, hidden: true,
              onChange: (e) => uploadImages(e.target.files),
            }),
            images.length
            ? h('div', { className: 'gme-gallery' }, images.map((image, i) => h('div', {
              key: image.name, className: 'gme-tile-wrap' + (i === 0 ? ' cover' : ''),
            },
              h('button', {
                type: 'button', className: 'gme-tile', title: `第 ${i + 1} 张`,
                onClick: () => setPreview({ src: API + image.src, label: i === 0 ? '主图' : `第 ${i + 1} 张` }),
              },
                h('img', { src: API + image.src, alt: `第 ${i + 1} 张图片`, loading: 'lazy' }),
                i === 0
                  ? h('span', { className: 'gme-tile-tag cover' }, '主图')
                  : IMAGE_FROM[image.from] && h('span', { className: 'gme-tile-tag' }, IMAGE_FROM[image.from])),
              h('div', { className: 'gme-tile-tools' },
                i > 0 && tool('设为主图', StarIcon, () => moveImage(i, 0)),
                tool('左移', ChevronLeftIcon, () => moveImage(i, i - 1), i === 0),
                tool('右移', ChevronRightIcon, () => moveImage(i, i + 1), i === images.length - 1),
                tool('删除', TrashIcon, () => removeImage(i), false, 'danger')))))
            : h('p', { className: 'gme-gallery-empty' }, '没有图片。到 1688 页面重新采集，或点「上传图片」补上。'),
            uploadNote && h('p', { className: 'gme-hint' }, uploadNote),
            h('p', { className: 'gme-hint' }, '第一张是主图，按钮可以直接调整。其他图把鼠标移上去再排序或删除。')),
            h(React.Fragment, null,
              h('button', {
                type: 'button', className: 'gme-btn gme-btn-ghost sm', disabled: uploading,
                onClick: () => uploadRef.current && uploadRef.current.click(),
              }, uploading ? '上传中…' : '上传图片'),
              short && h('p', { className: 'gme-hint gme-bad' }, `不足 ${s.image_target} 张：1688 页面上不重复的图只有这些`))),

          section('规格明细', draft.skus.length, draft.skus.length
            ? h('div', { className: 'gme-subtable-wrap' },
              h('table', { className: 'gme-subtable edit' },
                h('colgroup', null,
                  h('col', null),
                  h('col', { style: { width: 130 } }),
                  SKU_FIELDS.map(([field, , width]) => h('col', { key: field, style: { width } })),
                  h('col', { style: { width: 52 } })),
                h('thead', null, h('tr', null,
                  h('th', { scope: 'col' }, '规格'),
                  h('th', { scope: 'col' }, '货号'),
                  SKU_FIELDS.map(([field, label]) => h('th', { key: field, scope: 'col', className: 'num' }, label)),
                  h('th', { scope: 'col', 'aria-label': '操作' }))),
                h('tbody', null,
                  multi && h('tr', { className: 'gme-fill-row' },
                    h('td', { colSpan: 2 }, h('span', { className: 'gme-fill-label' }, '批量填写（留空的不改）')),
                    SKU_FIELDS.map(([field, label]) => h('td', { key: field }, h('input', {
                      className: 'gme-cell-input num', inputMode: 'decimal', value: fill[field], placeholder: '—',
                      'aria-label': `批量填写${label}`, 'aria-invalid': badNumber(fill[field]) ? true : undefined,
                      onChange: (e) => { const value = e.target.value; setFill(prev => ({ ...prev, [field]: value })) },
                    }))),
                    h('td', null, h('button', {
                      type: 'button', className: 'gme-row-btn apply', onClick: applyFill, disabled: !fillReady,
                      title: '把填写的值应用到所有规格',
                    }, '应用'))),
                  draft.skus.map(sku => h('tr', { key: sku.key },
                    h('td', null, h('input', {
                      className: 'gme-cell-input', value: sku.name, maxLength: 120, 'aria-label': '规格名称',
                      onChange: (e) => updateSku(sku.key, 'name', e.target.value),
                    })),
                    h('td', null, h('input', {
                      className: 'gme-cell-input gme-mono', value: sku.offer_code, maxLength: 60, placeholder: '—',
                      'aria-label': `${sku.name} 货号`, onChange: (e) => updateSku(sku.key, 'offer_code', e.target.value),
                    })),
                    SKU_FIELDS.map(([field, label]) => h('td', { key: field }, h('input', {
                      className: 'gme-cell-input num', inputMode: 'decimal', value: sku[field], placeholder: '—',
                      'aria-label': `${sku.name} ${label}`, 'aria-invalid': invalid(`${sku.key}.${field}`),
                      onChange: (e) => updateSku(sku.key, field, e.target.value),
                    }))),
                    h('td', null, h('button', {
                      type: 'button', className: 'gme-row-btn', title: '删除这个规格', 'aria-label': `删除规格 ${sku.name}`,
                      onClick: () => update(d => ({ ...d, skus: d.skus.filter(item => item.key !== sku.key) })),
                    }, TrashIcon(15))))))))
            : h('p', { className: 'gme-hint' }, '没有规格')),

          section('商品属性', draft.attributes.length, draft.attributes.length
            ? h('div', { className: 'gme-attrs' }, draft.attributes.map(row => h('div', { key: row.key, className: 'gme-attr-row' },
              h('input', {
                className: 'gme-cell-input', value: row.name, maxLength: 60, placeholder: '属性名，如 材质',
                'aria-label': '属性名', 'aria-invalid': invalid(`${row.key}.name`), autoFocus: row.key === focusKey,
                onChange: (e) => updateAttr(row.key, 'name', e.target.value),
              }),
              h('input', {
                className: 'gme-cell-input', value: row.value, maxLength: 500, placeholder: '属性值',
                'aria-label': `${row.name || '属性'} 的值`, onChange: (e) => updateAttr(row.key, 'value', e.target.value),
              }),
              h('button', {
                type: 'button', className: 'gme-row-btn', title: '删除这个属性', 'aria-label': `删除属性 ${row.name}`,
                onClick: () => update(d => ({ ...d, attributes: d.attributes.filter(item => item.key !== row.key) })),
              }, TrashIcon(15)))))
            : h('p', { className: 'gme-hint' }, '没有属性'),
            h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: addAttr }, PlusIcon(14), '添加属性')))
      }

      const footNote = problems.messages[0]
        ? h('span', { className: 'gme-dirty bad' }, problems.messages[0])
        : dirty && h('span', { className: 'gme-dirty' }, '有未保存的修改')

      return h(Dialog, {
        labelledBy: 'gme-collect-title', size: 'lg',
        onClose: preview ? () => setPreview(null) : (busy || saving ? null : requestClose),
        after: preview && h('div', {
          className: 'gme-lightbox', role: 'dialog', 'aria-label': '图片预览', onClick: () => setPreview(null),
        },
          h('img', { src: preview.src, alt: preview.label }),
          h('span', { className: 'gme-lightbox-cap' }, `${preview.label} · 点击任意处关闭`)),
      },
        h('div', { className: 'gme-dialog-head' },
          h('div', { className: 'gme-dialog-heading' },
            h('h2', { className: 'gme-dialog-title', id: 'gme-collect-title' }, '采集详情'),
            data && h('span', { className: 'gme-dialog-sub' },
              `1688 · ${data.source_product_id}` + (data.edited_at ? ` · 已编辑 ${formatTime(data.edited_at)}` : ''))),
          h('button', {
            type: 'button', className: 'gme-icon-btn plain', 'aria-label': '关闭', onClick: requestClose, disabled: saving,
          }, CloseIcon(18))),
        h('div', { className: 'gme-dialog-body' }, body),
        leaving
          ? h('div', { className: 'gme-dialog-foot' },
            h('span', { className: 'gme-leave', role: 'alert' }, '有未保存的修改，关闭后会丢失。'),
            h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: () => setLeaving(false) }, '继续编辑'),
            h('button', { type: 'button', className: 'gme-btn gme-btn-danger', onClick: onClose }, '放弃修改'))
          : h('div', { className: 'gme-dialog-foot' },
            data && h('div', { className: 'gme-foot-start gme-foot-group' },
              h('a', {
                className: 'gme-btn gme-btn-ghost', href: data.source_url, target: '_blank', rel: 'noopener noreferrer',
              }, '打开 1688 原页面'),
              footNote),
            data && h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: toggleStage, disabled: busy || saving },
              busy ? '处理中…' : data.stage === 'processing' ? '移回未加工' : '加入加工'),
            data && h('button', {
              type: 'button', className: 'gme-btn gme-btn-primary', onClick: save,
              disabled: !dirty || saving || problems.messages.length > 0,
            }, saving ? '保存中…' : '保存修改')))
    }

    /* -------------------------------- 采集页 -------------------------------- */
    function CollectView({ openOverlay, closeOverlay }) {
      const [items, setItems] = useState(null)
      const [counts, setCounts] = useState({ all: 0, collected: 0, processing: 0 })
      const [loadError, setLoadError] = useState('')
      const [offline, setOffline] = useState(false)
      const [loading, setLoading] = useState(false)
      const [query, setQuery] = useState('')
      const [stage, setStage] = useState('')
      const [selected, setSelected] = useState(() => new Set())
      const [fresh, setFresh] = useState(() => new Set())
      const [notice, setNotice] = useState(null)
      const [busy, setBusy] = useState(false)
      const [importing, setImporting] = useState(false)
      const filterRef = useRef({ q: '', stage: '' })
      const knownRef = useRef(null)

      // silent 用于轮询：失败时不打断已显示的列表，只提示连接中断
      const load = useCallback(async (silent) => {
        if (!silent) {
          setLoading(true)
          setLoadError('')
        }
        try {
          const params = new URLSearchParams()
          if (filterRef.current.q) params.set('q', filterRef.current.q)
          if (filterRef.current.stage) params.set('stage', filterRef.current.stage)
          const qs = params.toString()
          const data = await api('/api/collect' + (qs ? '?' + qs : ''))
          const known = knownRef.current
          if (known) {
            const added = data.items.filter(item => !known.has(item.id)).map(item => item.id)
            if (added.length) {
              setFresh(prev => new Set([...prev, ...added]))
              setTimeout(() => setFresh(prev => {
                const next = new Set(prev)
                added.forEach(id => next.delete(id))
                return next
              }), 2600)
            }
          }
          knownRef.current = new Set([...(known || []), ...data.items.map(item => item.id)])
          setItems(data.items)
          setCounts(data.counts)
          setOffline(false)
          setLoadError('')
        } catch (err) {
          if (silent) setOffline(true)
          else setLoadError(err.message)
        } finally {
          if (!silent) setLoading(false)
        }
      }, [])

      useEffect(() => {
        const timer = setTimeout(() => {
          filterRef.current = { q: query.trim(), stage }
          knownRef.current = null
          load(false)
        }, query ? 300 : 0)
        return () => clearTimeout(timer)
      }, [query, stage, load])

      useEffect(() => {
        const tick = () => { if (!document.hidden) load(true) }
        const timer = setInterval(tick, COLLECT_POLL_MS)
        document.addEventListener('visibilitychange', tick)
        return () => {
          clearInterval(timer)
          document.removeEventListener('visibilitychange', tick)
        }
      }, [load])

      const list = items || []
      const selectedIds = list.filter(item => selected.has(item.id)).map(item => item.id)
      const allSelected = list.length > 0 && selectedIds.length === list.length
      const toggleOne = (id) => setSelected(prev => {
        const next = new Set(prev)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      const toggleAll = () => setSelected(allSelected ? new Set() : new Set(list.map(item => item.id)))

      const changeStage = async (ids, nextStage) => {
        setBusy(true)
        setNotice(null)
        let done = 0
        let failure = ''
        for (const id of ids) {
          try {
            await api(`/api/collect/${id}/stage`, { method: 'POST', body: JSON.stringify({ stage: nextStage }) })
            done += 1
          } catch (err) {
            failure = err.message
          }
        }
        setBusy(false)
        setSelected(new Set())
        if (failure) setNotice({ tone: 'bad', text: `${done} 条成功，其余失败：${failure}` })
        else if (nextStage === 'processing') setNotice({ tone: 'ok', text: `已加入加工 ${done} 条，到左侧「加工」页继续做文案、定价和套图。` })
        else setNotice({ tone: 'ok', text: `已移回未加工 ${done} 条。` })
        load(true)
      }

      const askDelete = (ids) => {
        const one = ids.length === 1 ? list.find(item => item.id === ids[0]) : null
        openOverlay(h(ConfirmDialog, {
          title: '删除采集记录',
          message: one
            ? `确定删除「${one.source_title}」吗？采集记录和图片会从本机删除。加工、在售和货盘利润会保留。`
            : `确定删除选中的 ${ids.length} 条采集记录吗？采集记录和图片会从本机删除。加工、在售和货盘利润会保留。`,
          confirmLabel: '删除',
          onCancel: closeOverlay,
          onConfirm: async () => {
            for (const id of ids) await api(`/api/collect/${id}`, { method: 'DELETE' })
            closeOverlay()
            setSelected(new Set())
            load(true)
          },
        }))
      }

      const openDetail = (item) => openOverlay(h(CollectDetail, {
        id: item.id,
        onClose: closeOverlay,
        onChanged: () => load(true),
      }))

      const importLocal = async () => {
        setImporting(true)
        setNotice(null)
        try {
          const result = await api('/api/collect/import-local', { method: 'POST' })
          if (result.missing_root) {
            setNotice({ tone: 'info', text: `没有找到本地文件夹 ${result.root}，插件只在工作台未启动时才保存到这里。` })
          } else {
            let text = result.imported ? `已从本地文件夹导入 ${result.imported} 条。` : '本地文件夹里没有可导入的新记录。'
            if (result.skipped.length) {
              const sample = result.skipped.slice(0, 3).map(entry => `${entry.folder}：${entry.reason}`).join('；')
              text += ` 跳过 ${result.skipped.length} 个文件夹（${sample}${result.skipped.length > 3 ? ' 等' : ''}）。`
            }
            setNotice({ tone: result.imported ? 'ok' : 'info', text })
          }
          load(true)
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        } finally {
          setImporting(false)
        }
      }

      let content
      if (!items) {
        content = loadError
          ? h('div', { className: 'gme-empty', role: 'alert' },
              h('p', { className: 'gme-empty-title' }, '无法读取采集列表'),
              h('p', { className: 'gme-empty-hint' }, `${loadError}。请先在项目的 workbench 目录运行 node server.js。`),
              h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: () => load(false), disabled: loading },
                loading ? '连接中…' : '重试'))
          : h('div', { className: 'gme-empty' }, h('p', { className: 'gme-empty-hint' }, '加载中…'))
      } else if (!list.length) {
        const filtered = Boolean(filterRef.current.q || filterRef.current.stage)
        content = h('div', { className: 'gme-empty' },
          h('span', { className: 'gme-empty-icon' }, NAV.find(n => n.id === 'collect').icon(28)),
          filtered
            ? h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '没有符合条件的记录'),
                h('p', { className: 'gme-empty-hint' }, '换个关键词，或切换到「全部」看看'))
            : h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '还没有采集记录'),
                h('p', { className: 'gme-empty-hint' }, '在 1688 商品页点 dsh-wb-at 插件采集，结果会自动出现在这里')))
      } else {
        content = h('div', { className: 'gme-table-wrap' },
          h('table', { className: 'gme-table collect' },
            h('colgroup', null, COLLECT_COLUMNS.map(([key, , width]) => h('col', { key, style: { width } }))),
            h('thead', null, h('tr', null, COLLECT_COLUMNS.map(([key, label]) => h('th', {
              key, scope: 'col', className: key === 'ops' ? 'gme-col-ops' : undefined,
            }, key === 'select'
              ? h('input', {
                type: 'checkbox', className: 'gme-check', checked: allSelected, onChange: toggleAll,
                'aria-label': allSelected ? '取消全选' : '全选当前列表',
              })
              : label)))),
            h('tbody', null, list.map(item => {
              const s = item.summary
              const meta = COLLECT_STAGE[item.stage] || COLLECT_STAGE.collected
              return h('tr', { key: item.id, className: fresh.has(item.id) ? 'fresh' : undefined },
                h('td', null, h('input', {
                  type: 'checkbox', className: 'gme-check', checked: selected.has(item.id),
                  onChange: () => toggleOne(item.id), 'aria-label': `选择 ${item.source_title}`,
                })),
                h('td', null, h('div', { className: 'gme-prod' },
                  s.cover
                    ? h('img', { className: 'gme-thumb', src: API + s.cover, alt: '', loading: 'lazy' })
                    : h('span', { className: 'gme-thumb' }, ImageIcon(18)),
                  h('div', { className: 'gme-prod-text' },
                    h('button', { type: 'button', className: 'gme-prod-title', title: item.source_title, onClick: () => openDetail(item) },
                      item.source_title),
                    h('span', { className: 'gme-prod-sub gme-mono' }, `1688 · ${item.source_product_id}`)))),
                h('td', { className: 'gme-num' }, formatRange(s.price)),
                h('td', { className: 'gme-num' }, s.sku_count),
                h('td', { className: 'gme-num' }, formatWeightKg(s.weight)),
                s.sizes.length
                  ? h('td', { className: 'gme-num', title: s.sizes.join('\n') }, formatSizes(s.sizes))
                  : h('td', { className: 'gme-num gme-bad', title: '1688 没写长宽高，加工定价前要先补齐（详情里可直接填）' }, '缺尺寸'),
                s.image_count < s.image_target
                  ? h('td', { className: 'gme-num gme-bad', title: `不足 ${s.image_target} 张：1688 页面上不重复的图只有这些` },
                    `${s.image_count}/${s.image_target}`)
                  : h('td', { className: 'gme-num' }, s.image_count),
                h('td', null, h('span', { className: 'gme-status ' + meta.tone }, meta.label)),
                h('td', { className: 'gme-num' }, formatTime(item.collected_at)),
                h('td', { className: 'gme-col-ops' }, h('div', { className: 'gme-ops' },
                  h('button', { type: 'button', className: 'gme-link-btn', onClick: () => openDetail(item) }, '详情'),
                  h('button', {
                    type: 'button', className: 'gme-link-btn', disabled: busy,
                    onClick: () => changeStage([item.id], item.stage === 'processing' ? 'collected' : 'processing'),
                  }, item.stage === 'processing' ? '移回未加工' : '加入加工'),
                  h('button', { type: 'button', className: 'gme-link-btn danger', onClick: () => askDelete([item.id]) }, '删除'))))
            }))))
      }

      return h('div', null,
        h('div', { className: 'gme-view-head' },
          h('h2', { className: 'gme-view-title' }, '采集'),
          h('p', { className: 'gme-view-sub' }, '采集到的货源商品会自动出现在这里，挑好后加入加工。')),
        h('section', { className: 'gme-panel', 'aria-label': '采集列表' },
          h('div', { className: 'gme-methods', role: 'tablist', 'aria-label': '采集方式' },
            COLLECT_METHODS.map(method => h('button', {
              key: method.id, type: 'button', role: 'tab',
              className: 'gme-method' + (method.id === 'plugin' ? ' on' : ''),
              'aria-selected': method.id === 'plugin', disabled: !method.ready,
            }, method.label, !method.ready && h('span', { className: 'gme-soon' }, '即将支持')))),
          h('div', { className: 'gme-toolbar wrap' },
            h('label', { className: 'gme-search' },
              SearchIcon(15),
              h('input', {
                className: 'gme-input', type: 'search', value: query, placeholder: '搜索标题、商品号或货号',
                'aria-label': '搜索采集记录', onChange: (e) => setQuery(e.target.value),
              })),
            h('div', { className: 'gme-seg', role: 'group', 'aria-label': '按状态筛选' },
              COLLECT_FILTERS.map(([value, label, countKey]) => h('button', {
                key: value || 'all', type: 'button', className: stage === value ? 'on' : undefined,
                'aria-pressed': stage === value, onClick: () => setStage(value),
              }, label, h('span', { className: 'gme-seg-count' }, counts[countKey])))),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-ghost', onClick: importLocal, disabled: importing || !items,
              title: '导入工作台未启动时插件保存在「下载/FBS挖矿/1688」里的记录',
            }, FolderIcon(16), importing ? '导入中…' : '导入本地文件夹'),
            h('button', {
              type: 'button', className: 'gme-icon-btn', 'aria-label': '刷新', title: '刷新',
              onClick: () => load(false), disabled: loading,
            }, RefreshIcon(16))),
          offline && h('p', { className: 'gme-alert', role: 'alert' }, '与本地工作台的连接中断，正在自动重试…'),
          notice && h('p', { className: 'gme-alert ' + (notice.tone === 'bad' ? '' : notice.tone), role: 'status' }, notice.text),
          selectedIds.length > 0 && h('div', { className: 'gme-bulkbar' },
            h('span', { className: 'gme-bulkbar-count' }, `已选 ${selectedIds.length} 条`),
            h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: () => setSelected(new Set()) }, '取消选择'),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-ghost', disabled: busy,
              onClick: () => askDelete(selectedIds),
            }, '批量删除'),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-primary', disabled: busy,
              onClick: () => changeStage(selectedIds, 'processing'),
            }, busy ? '处理中…' : '批量加入加工')),
          content))
    }

    /* ------------------------------- 加工 ------------------------------- */
    const PROCESS_FILTERS = [['', '全部', 'all'], ['draft', '加工中', 'draft'], ['ready', '上品', 'ready'], ['listed', '在售', 'listed']]
    const PROCESS_STATUS = { draft: { label: '加工中', tone: 'warn' }, ready: { label: '上品', tone: 'ok' } }
    const PROCESS_LISTING_STATUS = {
      submitting: { label: '上架中', tone: 'warn' },
      waiting: { label: '上架中', tone: 'warn' },
      failed: { label: '上架失败', tone: 'bad' },
      listed: { label: '在售', tone: 'ok' },
    }
    function processMeta(item) {
      return PROCESS_LISTING_STATUS[item.listing_status] || PROCESS_STATUS[item.status] || PROCESS_STATUS.draft
    }
    const PROCESS_COLUMNS = [
      ['product', '商品', 340],
      ['progress', '进度', 190],
      ['price', '售价', 150],
      ['profit', '利润（¥）', 110],
      ['margin', '毛利率', 110],
      ['images', '套图', 76],
      ['status', '状态', 100],
      ['time', '更新时间', 150],
      ['ops', '操作', 148],
    ]
    const PROCESS_STEPS = [['copy', '俄文文案', '文案'], ['pricing', 'SKU 与定价', '定价'], ['images', 'AI 套图', '套图']]
    const TITLE_MAX = 60
    const DESC_MAX = 2000
    const SLOT_MAX = 12
    const REF_MAX_MAIN = 1
    const REF_MAX_OTHER = 2
    const SLOT_KINDS = [['main', '主图'], ['feature', '卖点图'], ['scene', '场景图'], ['size', '尺寸图'], ['detail', '细节图'], ['custom', '自定']]
    const DEFAULT_SLOTS = [['main', '主图'], ['feature', '卖点图 1'], ['feature', '卖点图 2'], ['scene', '场景图'], ['detail', '细节图'], ['size', '尺寸图']]
    function isOldDefaultSlots(slots) {
      if (!Array.isArray(slots) || slots.length !== 8) return false
      const labels = slots.map(slot => slot && slot.label)
      return labels.includes('卖点图 3') && labels.includes('包装图')
    }
    function slotRefMax(kind) {
      return kind === 'main' ? REF_MAX_MAIN : REF_MAX_OTHER
    }
    function slotRefNames(slot) {
      const max = slotRefMax(slot && slot.kind)
      const raw = Array.isArray(slot && slot.ref_names) ? slot.ref_names : (slot && slot.ref_name ? [slot.ref_name] : [])
      const seen = new Set()
      const names = []
      for (const value of raw) {
        const name = String(value || '').trim()
        if (!name || seen.has(name)) continue
        seen.add(name)
        names.push(name)
        if (names.length >= max) break
      }
      return names
    }
    function hydrateSlot(slot) {
      if (!slot) return slot
      return { ...slot, ref_names: slotRefNames(slot) }
    }
    function normalizeSlots(slots) {
      if (!isOldDefaultSlots(slots)) return (slots || []).map(hydrateSlot)
      const byLabel = new Map(slots.map(slot => [slot.label, slot]))
      return DEFAULT_SLOTS.map(([kind, label], index) => {
        const previous = byLabel.get(label)
        return hydrateSlot(previous ? { ...previous, kind, label } : { key: `s${index + 1}`, kind, label, text_ru: '', prompt: '', src: null, generated_at: null, ref_names: [] })
      })
    }
    // 与 prompts/composer.js、resolve.js 保持同步（client 无法 import）
    function resolveRecipe(_kind) {
      return 'product-commerce-visual'
    }
    const IDENTITY_LOCK_EN = 'The collected product photos are the ground truth. Keep the real item\'s exact shape, color, material and details. Do not distort, beautify, restyle, redraw or replace it. The product itself may not change.'
    const MAIN_REF_ORDER = 'Reference images in order: Image 1 is the competitor MAIN listing. Copy its LAYOUT exactly (color blocks, title placement, information density). Ignore the product, brand and text in Image 1. Images after Image 1 are the real product — use them for identity only, not for layout. If any later text describes a different layout, ignore that text and follow Image 1.'
    const KIND_HINT = {
      main: 'hero main image. Copy the competitor listing LAYOUT from reference image 1 exactly: color blocks, headline and subtitle placement, information density. Ignore the competitor product in that image. Put the real collected product into that layout. On-image copy is exactly two Russian lines: a large headline and a smaller subtitle; no third line or spec sheet',
      feature: 'selling-point card that explains one single benefit. Do not copy the competitor main-image layout. Keep the real collected product as the hero; change only color blocks and one benefit label. Do not redraw the product. One benefit label only; material texture and lighting must be explicit',
      scene: 'lifestyle scene showing the real collected product in use. Keep the real product recognizable; no extra props that compete with it; natural lighting. Do not redraw the product',
      size: 'dimension diagram of the real collected product with thin measurement lines and size labels. Even lighting, clean background, not a hero poster. Do not redraw the product',
      detail: 'macro close-up of the real collected product material, texture and craftsmanship. Side or rim light on texture; almost no copy; no lifestyle clutter. Do not invent texture',
      custom: 'marketplace product image using the real collected product, not a similar invented item. Commercial photography quality, explicit material and lighting, no random props',
    }
    const RECIPE_CONSTRAINTS = {}
    const COMPOSE_CONSTRAINTS = [
      'Never redraw or invent the product. Keep the exact item from the collected product photos.',
      'Do not copy product shape from any previously generated image. Only the collected product photos define the item.',
      'Call out material texture and lighting (softbox, side light, or rim light); without lighting the shot looks cheap.',
      'Do not cover the product with badges, promo clutter or a specification sheet.',
      'No random extra props that weaken product recognition.',
    ]
    const CEL_LABELS = { economy: 'CEL 经济线（陆运）', express: 'CEL 陆空联运（珲春仓）' }
    const PRICING_PARAM_FIELDS = [
      ['rub_rate', '汇率（₽ / ¥）'],
      ['commission_percent', '默认佣金率 %'],
      ['return_percent', '退货费率 %'],
      ['ad_percent', '广告费率 %'],
      ['target_margin_percent', '目标毛利率 %'],
      ['overseas_fee', '海外仓 FBS 费（¥/件）'],
      ['volume_base', '物流费首升（¥）'],
      ['volume_per_liter', '物流费每增 1 升（¥）'],
      ['volume_divisor', '体积重系数（cm³/kg）'],
    ]
    const CEL_RATE_FIELDS = [['economy_light', '经济线 < 0.3kg'], ['economy', '经济线 ≥ 0.3kg'], ['express', '陆空联运']]
    const CEL_LIMIT_FIELDS = [
      ['light_limit_kg', '轻小件分界（kg）'], ['max_kg', '限重（kg）'], ['max_sum_cm', '三边和上限（cm）'],
      ['max_side_cm', '最长边上限（cm）'], ['express_min_density', '陆空联运最低密度（kg/m³）'],
    ]

    function pluginRoute(route) {
      const p = 'plugins/' + route
      return typeof document === 'undefined' ? '/' + p : new URL(p, document.baseURI).pathname
    }
    const AI_ROUTE = pluginRoute('goldminer-erp/ai')
    const STUDIO_ROUTE = pluginRoute('dsh-image-gen/studio')
    const STUDIO_IMAGE_ROUTE = pluginRoute('dsh-image-gen/image')

    function yuan(v) {
      return v === null || v === undefined ? '—' : formatNumber(v)
    }
    function pct(v) {
      return v === null || v === undefined ? '—' : `${(v * 100).toFixed(1)}%`
    }
    function pctRange(range) {
      if (!range) return '—'
      return range.min === range.max ? pct(range.min) : `${pct(range.min)}–${pct(range.max)}`
    }
    function marginTone(margin, target) {
      if (margin === null || margin === undefined) return ''
      if (margin < 0) return 'gme-bad'
      return margin < target ? 'gme-warn-ink' : 'gme-good'
    }
    function toInput(v) {
      return v === null || v === undefined ? '' : String(v)
    }

    // DSH 宿主路由（同源，带 DSH 登录态）；路由不存在时说明要重启 DSH
    async function hostJson(route, options, missing) {
      let res
      try {
        res = await fetch(route, {
          credentials: 'same-origin', ...options,
          headers: options && options.body ? { 'content-type': 'application/json' } : undefined,
        })
      } catch (_) {
        throw new Error('连不上 DSH')
      }
      if (res.status === 404) throw new Error(missing)
      const body = await res.json().catch(() => null)
      if (!res.ok || !body || body.error) throw new Error((body && body.error) || `请求失败（${res.status}）`)
      return body
    }

    function runAi(task, input, route) {
      return hostJson(AI_ROUTE, {
        method: 'POST', body: JSON.stringify({ task, input, ...(route ? { route } : {}) }),
      }, 'AI 路由还没加载：请完全退出 DSH 再重新打开')
    }

    async function uploadProcessImage(id, key, blob) {
      let res
      try {
        res = await fetch(`${API}/api/process/${id}/images?slot=${encodeURIComponent(key)}`, {
          method: 'POST', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob,
        })
      } catch (_) {
        throw new Error('本地工作台未启动（localhost:3000）')
      }
      const body = await res.json().catch(() => null)
      if (!res.ok || !body || body.success === false) throw new Error((body && body.error) || `上传失败（${res.status}）`)
      return body.data
    }

    function blobToBase64(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
        reader.onerror = () => reject(new Error('读取图片失败'))
        reader.readAsDataURL(blob)
      })
    }

    // 参考图压到长边 1280 以内再送生图，减小请求体
    async function shrinkImage(blob, max = 1280) {
      try {
        const bitmap = await createImageBitmap(blob)
        const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
        if (scale >= 1 && blob.size < 1.5e6 && /jpeg|png|webp/.test(blob.type)) {
          if (bitmap.close) bitmap.close()
          return blob
        }
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(bitmap.width * scale)
        canvas.height = Math.round(bitmap.height * scale)
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        if (bitmap.close) bitmap.close()
        return await new Promise(resolve => canvas.toBlob(out => resolve(out || blob), 'image/jpeg', 0.9))
      } catch (_) {
        return blob
      }
    }

    async function referenceFrom(url, name) {
      const res = await fetch(url).catch(() => null)
      if (!res || !res.ok) throw new Error('读取参考图失败')
      const blob = await shrinkImage(await res.blob())
      return { data: await blobToBase64(blob), mediaType: blob.type || 'image/jpeg', name }
    }

    function encodeImageRef(ref) {
      const bytes = new TextEncoder().encode(JSON.stringify(ref))
      let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    }

    function profileKey(profile) {
      return profile.provider + (profile.channel ? ':' + profile.channel : '')
    }

    function pickRatio(profile) {
      const values = (profile.ratioOptions || []).map(option => option.value)
      return ['3:4', '2:3', '4:5'].find(value => values.includes(value)) || profile.defaultRatio || values[0] || '1:1'
    }

    async function loadStudio() {
      const body = await hostJson(STUDIO_ROUTE, {}, '没有找到生图插件 dsh-image-gen，请先在 DSH 里安装并启用')
      if (!Array.isArray(body.providers)) throw new Error('生图插件接口变化：读不到生图渠道')
      return body
    }

    function explainImageError(message) {
      const text = String(message || '').trim()
      const model = text.match(/model\s+([A-Za-z0-9_.-]+)/i)
      let summary = text
      if (/ModelNotOpen|has not activated the model/i.test(text)) {
        summary = model ? `模型 ${model[1]} 还没在火山方舟开通` : '这个生图模型还没在火山方舟开通'
      } else if (/UND_ERR_SOCKET|other side closed|fetch failed/i.test(text)) {
        summary = '生图连接中断了，可以再试一次'
      } else if (text.length > 160) {
        summary = `${text.slice(0, 160)}…`
      }
      return { summary, detail: text && text !== summary ? text : '' }
    }

    /** 调 dsh-image-gen 工作台接口出一张图，返回图片 Blob。 */
    async function studioGenerate(profile, prompt, references) {
      const edit = references.length > 0
      const quality = profile.defaultQuality || (profile.qualityOptions && profile.qualityOptions[0] && profile.qualityOptions[0].value) || 'standard'
      const payload = {
        mode: edit ? 'edit' : 'generate',
        provider: profile.provider,
        model: (edit && profile.editModel) || profile.model,
        prompt,
        ratio: pickRatio(profile),
        quality,
        ...(profile.channel ? { channel: profile.channel } : {}),
        ...(profile.provider === 'openai-compat' && profile.defaultGenerationQuality ? { generationQuality: profile.defaultGenerationQuality } : {}),
        ...(edit ? { references } : {}),
      }
      let res
      try {
        res = await fetch(STUDIO_ROUTE, {
          method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
        })
      } catch (_) {
        throw new Error('连不上 DSH 生图插件')
      }
      const body = await res.json().catch(() => ({ error: `生图请求失败（${res.status}）` }))
      if (body && body.error) throw new Error(body.error)
      if (!res.ok || !body || !body.attachment) throw new Error('生图插件接口变化：没有返回图片')
      const image = await fetch(STUDIO_IMAGE_ROUTE + '?ref=' + encodeImageRef(body.attachment), { credentials: 'same-origin' }).catch(() => null)
      if (!image || !image.ok) throw new Error('生图插件接口变化：取不到生成的图片')
      return image.blob()
    }

    /** 按加工页选中的槽位取参考主图；该槽为空时回退到第一张有图的。 */
    function pickTemplateMain(template, refSlot) {
      const images = (template && template.images) || []
      const slot = Number(refSlot)
      const picked = Number.isInteger(slot) ? images.find(item => item.slot === slot && item.file) : null
      return picked || images.find(item => item.file) || null
    }

    function firstTemplateRefSlot(template) {
      const first = ((template && template.images) || []).find(item => item.file)
      return first ? first.slot : 1
    }

    /** 按用户勾选顺序取商品参考图，而不是图库原始顺序。 */
    function chosenProductImages(collectImages, selectedNames, max) {
      const byName = new Map((collectImages || []).map(image => [image.name, image]))
      return (selectedNames || []).map(name => byName.get(name)).filter(Boolean).slice(0, max)
    }

    function composePrompt({ slot, style, product, anchored, hasProductRefs, hasTemplateRefs, followProductRefs }) {
      const kind = slot.kind || 'custom'
      const recipeId = slot.recipe_id || resolveRecipe(kind)
      const hint = KIND_HINT[kind] || KIND_HINT.custom
      const isMain = kind === 'main'
      return [
        `Wildberries marketplace product card, vertical 3:4 format. Product: ${product}.`,
        hasProductRefs
          ? IDENTITY_LOCK_EN
          : 'No product photos were provided. Still do not invent a different item; keep the real product undistorted.',
        isMain && hasTemplateRefs ? MAIN_REF_ORDER : '',
        followProductRefs && hasProductRefs && isMain
          ? 'The product photos are for identity and how the item is opened or worn. LAYOUT still comes from competitor Image 1, not from the product photos.'
          : '',
        followProductRefs && hasProductRefs && !isMain
          ? 'The selected product photos define the product itself: match its shape, color, camera angle, and how it is opened or worn. Redesign the graphic layout of text blocks, color panels and spacing. Do not copy the original text placement.'
          : '',
        hasProductRefs && !followProductRefs && !isMain
          ? 'The collected product photos define the ONLY allowed product. You may change background, color blocks and labels. Do not redraw the product or generate a similar item.'
          : '',
        `This shot uses recipe=${recipeId}. ${hint}.`,
        isMain && hasTemplateRefs
          ? 'Another reference is the competitor MAIN listing image. Use it for LAYOUT ONLY: match color blocks, headline and subtitle placement, information density and overall style. If the reference has a subtitle zone, fill it; otherwise put one smaller subtitle under the headline. Ignore the competitor product shape. Do not copy the competitor product, brand, logo or any written text from the reference.'
          : '',
        !isMain
          ? 'Do not copy the competitor main-image layout.'
          : '',
        anchored && !followProductRefs
          ? 'Keep the set consistent in color palette, typography and lighting. Do not copy product shape from the previously generated main image.'
          : '',
        slot.prompt
          ? (isMain && hasTemplateRefs
            ? `Product notes only (IGNORE any layout, color-block or title-position described here; layout comes from reference image 1): ${slot.prompt}`
            : `Composition: ${slot.prompt}`)
          : '',
        style && isMain
          ? (hasTemplateRefs
            ? `Template mood only, do not override Image 1 layout: ${style}`
            : `Template direction: ${style}`)
          : '',
        slot.text_ru
          ? (isMain
            ? `Render this Russian copy exactly as two lines. Line 1 is the large headline, line 2 is the smaller subtitle under it: ${JSON.stringify(slot.text_ru)}. Place both lines where Image 1 places its titles. Do not add a third poster line or any other advertising text. Keep lettering that is already printed on the product.`
            : `Render every Russian line below, in order, with correct Cyrillic spelling. Keep each line legible and do not cover the product. Redesign the text layout rather than copying the reference poster: ${JSON.stringify(slot.text_ru)}. Do not add any other advertising text. Keep lettering that is already printed on the product.`)
          : 'Do not put any advertising text on the image. Keep lettering that is already printed on the product.',
        ...COMPOSE_CONSTRAINTS,
        ...(RECIPE_CONSTRAINTS[recipeId] || []),
        'Do not add logos, brand names, watermarks, or extra Chinese or English advertising copy. Foreign text already printed on the product is part of the product: keep it exactly as in the collected photo. Do not erase it or leave a blank patch.',
      ].filter(Boolean).join('\n')
    }

    function brandWordsOf(collect, settings) {
      const words = new Set(((settings && settings.brand_words) || []).map(word => word.toLowerCase()))
      Object.entries((collect && collect.attributes) || {}).forEach(([key, value]) => {
        if (!/品牌|brand|бренд/i.test(key)) return
        String(value).split(/[、,，/|;；]/).map(part => part.trim())
          .filter(part => part.length >= 2 && !/^(无|其他|other|нет)$/i.test(part))
          .forEach(part => words.add(part.toLowerCase()))
      })
      return [...words]
    }

    function brandHits(text, words) {
      const lower = text.toLowerCase()
      return words.filter(word => lower.includes(word))
    }

    function pricingDraft(p) {
      return {
        mode: p.mode, cel_channel: p.cel_channel, haul_channel: p.haul_channel, haul_tier: p.haul_tier,
        haul_override: toInput(p.haul_override),
        skus: p.skus.map(sku => ({
          source_sku_id: sku.source_sku_id, name: sku.name, cost: toInput(sku.cost),
          length_cm: toInput(sku.length_cm), width_cm: toInput(sku.width_cm), height_cm: toInput(sku.height_cm),
          weight_kg: toInput(sku.weight_kg), commission_percent: toInput(sku.commission_percent), price: toInput(sku.price),
        })),
      }
    }

    function slotsPayload(slots) {
      return slots.map((slot) => ({
        key: slot.key, kind: slot.kind, label: slot.label, text_ru: slot.text_ru, prompt: slot.prompt,
        ref_names: slotRefNames(slot),
      }))
    }

    function localProgress(copy, pricing, quotes, slots) {
      const missing = []
      const title = copy.title_ru.trim()
      if (!title) missing.push('俄文标题')
      else if (title.length > TITLE_MAX) missing.push(`俄文标题超过 ${TITLE_MAX} 字符`)
      if (!copy.description_ru.trim()) missing.push('俄文详情')
      const copyDone = missing.length === 0
      const pricingMissing = []
      if (!pricing || !pricing.skus.length) pricingMissing.push('至少保留一个规格')
      else {
        pricing.skus.forEach((sku, i) => {
          const q = quotes[i]
          if (!q) pricingMissing.push(`「${sku.name}」正在试算`)
          else if (q.head === null) pricingMissing.push(`「${sku.name}」${q.head_error || '头程算不出来'}`)
          else if (!(q.price > 0)) pricingMissing.push(`「${sku.name}」没有定价`)
        })
      }
      missing.push(...pricingMissing.slice(0, 3))
      if (pricingMissing.length > 3) missing.push(`另有 ${pricingMissing.length - 3} 个规格未完成定价`)
      const empty = slots.filter(slot => !slot.src).length
      if (!slots.length) missing.push('至少要有一张图')
      else if (empty) missing.push(`套图还差 ${empty} 张`)
      return { copy: copyDone, pricing: pricingMissing.length === 0, images: slots.length > 0 && empty === 0, missing }
    }

    function StepChips({ progress }) {
      return h('div', { className: 'gme-pchips' }, PROCESS_STEPS.map(([key, label, short]) => h('span', {
        key, className: 'gme-pchip' + (progress[key] ? ' done' : ''), title: `${label}${progress[key] ? '已完成' : '未完成'}`,
      }, progress[key] ? '✓ ' : '', short)))
    }

    function Lightbox({ src, caption, onClose }) {
      useEffect(() => {
        const onKey = (e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          onClose()
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
      }, [onClose])
      return h('div', { className: 'gme-lightbox', role: 'dialog', 'aria-label': caption || '图片预览', onClick: onClose },
        h('img', { src, alt: caption || '' }),
        caption && h('span', { className: 'gme-lightbox-cap' }, caption))
    }

    /* ---------- 加工列表 ---------- */
    function processBusy(item) {
      const s = item.listing_status
      return s === 'submitting' || s === 'waiting'
    }

    function ProcessList({ onOpen, onGoCollect, openOverlay, closeOverlay }) {
      const [items, setItems] = useState(null)
      const [counts, setCounts] = useState({ all: 0, draft: 0, ready: 0, listed: 0 })
      const [status, setStatus] = useState('')
      const [query, setQuery] = useState('')
      const [loading, setLoading] = useState(false)
      const [loadError, setLoadError] = useState('')

      const load = useCallback(async (q, s) => {
        setLoading(true)
        setLoadError('')
        try {
          const params = new URLSearchParams()
          if (q) params.set('q', q)
          if (s) params.set('status', s)
          const qs = params.toString()
          const data = await api('/api/process' + (qs ? '?' + qs : ''))
          setItems(data.items)
          setCounts(data.counts)
        } catch (err) {
          setLoadError(err.message)
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => {
        const timer = setTimeout(() => load(query.trim(), status), query ? 300 : 0)
        return () => clearTimeout(timer)
      }, [query, status, load])

      const askDelete = (item) => {
        const title = item.title_ru || item.source_title
        if (processBusy(item)) {
          openOverlay(h(ConfirmDialog, {
            title: '暂时不能删除',
            message: `「${title}」正在提交上架，等结束或失败后再删。`,
            confirmLabel: '知道了',
            tone: 'primary',
            onCancel: closeOverlay,
            onConfirm: closeOverlay,
          }))
          return
        }
        const listed = item.listing_status === 'listed'
        openOverlay(h(ConfirmDialog, {
          title: '删除加工',
          message: listed
            ? `确定删除「${title}」的加工内容吗？俄文文案、定价和套图会删掉，采集移回「未加工」。WB 上已经上架的商品不会下架。`
            : `确定删除「${title}」的加工内容吗？俄文文案、定价和套图会删掉，采集会移回「未加工」，上品里的草稿也会清除。`,
          confirmLabel: '删除加工',
          tone: 'danger',
          onCancel: closeOverlay,
          onConfirm: async () => {
            await api(`/api/process/${item.id}`, { method: 'DELETE' })
            closeOverlay()
            load(query.trim(), status)
          },
        }))
      }

      const list = items || []
      let content
      if (!items) {
        content = loadError
          ? h('div', { className: 'gme-empty', role: 'alert' },
              h('p', { className: 'gme-empty-title' }, '无法读取加工列表'),
              h('p', { className: 'gme-empty-hint' }, `${loadError}。请先在项目的 workbench 目录运行 node server.js。`),
              h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: () => load(query.trim(), status), disabled: loading },
                loading ? '连接中…' : '重试'))
          : h('div', { className: 'gme-empty' }, h('p', { className: 'gme-empty-hint' }, '加载中…'))
      } else if (!list.length) {
        const filtered = Boolean(query.trim() || status)
        content = h('div', { className: 'gme-empty' },
          h('span', { className: 'gme-empty-icon' }, NAV.find(n => n.id === 'process').icon(28)),
          filtered
            ? h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '没有符合条件的商品'),
                h('p', { className: 'gme-empty-hint' }, '换个关键词，或切换到「全部」看看'))
            : h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '还没有要加工的商品'),
                h('p', { className: 'gme-empty-hint' }, '在采集页勾选商品，点「加入加工」后会出现在这里'),
                h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: onGoCollect }, '去采集页')))
      } else {
        content = h('div', { className: 'gme-table-wrap' },
          h('table', { className: 'gme-table process' },
            h('colgroup', null, PROCESS_COLUMNS.map(([key, , width]) => h('col', { key, style: { width } }))),
            h('thead', null, h('tr', null, PROCESS_COLUMNS.map(([key, label]) => h('th', {
              key, scope: 'col', className: key === 'ops' ? 'gme-col-ops' : undefined,
            }, label)))),
            h('tbody', null, list.map(item => {
              const s = item.summary
              const meta = processMeta(item)
              const title = item.title_ru || item.source_title
              return h('tr', { key: item.id },
                h('td', null, h('div', { className: 'gme-prod' },
                  item.cover
                    ? h('img', { className: 'gme-thumb', src: API + item.cover, alt: '', loading: 'lazy' })
                    : h('span', { className: 'gme-thumb' }, ImageIcon(18)),
                  h('div', { className: 'gme-prod-text' },
                    h('button', { type: 'button', className: 'gme-prod-title', title, onClick: () => onOpen(item.id) }, title),
                    h('span', { className: 'gme-prod-sub gme-mono' }, `1688 · ${item.source_product_id}`)))),
                h('td', null, h(StepChips, { progress: item.progress })),
                h('td', { className: 'gme-num' },
                  s.price ? `¥ ${formatRange(s.price)}` : '—',
                  s.price_rub && h('span', { className: 'gme-status-detail' }, `₽ ${formatRange(s.price_rub)}`)),
                h('td', { className: 'gme-num ' + (s.profit && s.profit.min < 0 ? 'gme-bad' : '') }, formatRange(s.profit)),
                h('td', { className: 'gme-num ' + (s.low_margin ? 'gme-warn-ink' : '') }, pctRange(s.margin)),
                h('td', { className: 'gme-num' + (s.image_count < s.image_total ? ' gme-muted' : '') }, `${s.image_count}/${s.image_total}`),
                h('td', null, h('span', { className: 'gme-status ' + meta.tone }, meta.label)),
                h('td', { className: 'gme-num' }, formatTime(item.updated_at)),
                h('td', { className: 'gme-col-ops' }, h('div', { className: 'gme-ops' },
                  h('button', { type: 'button', className: 'gme-link-btn', onClick: () => onOpen(item.id) },
                    item.status === 'ready' ? '查看' : '继续加工'),
                  h('button', { type: 'button', className: 'gme-link-btn danger', onClick: () => askDelete(item) }, '删除'))))
            }))))
      }

      return h('div', null,
        h('div', { className: 'gme-view-head' },
          h('h2', { className: 'gme-view-title' }, '加工'),
          h('p', { className: 'gme-view-sub' }, '每个商品在一个页面里做完俄文文案、SKU 定价和 AI 套图，三步齐了就进入上品。')),
        h('section', { className: 'gme-panel', 'aria-label': '加工列表' },
          h('div', { className: 'gme-toolbar wrap' },
            h('label', { className: 'gme-search' },
              SearchIcon(15),
              h('input', {
                className: 'gme-input', type: 'search', value: query, placeholder: '搜索俄文标题、原标题或商品号',
                'aria-label': '搜索加工商品', onChange: (e) => setQuery(e.target.value),
              })),
            h('div', { className: 'gme-seg', role: 'group', 'aria-label': '按状态筛选' },
              PROCESS_FILTERS.map(([value, label, countKey]) => h('button', {
                key: value || 'all', type: 'button', className: status === value ? 'on' : undefined,
                'aria-pressed': status === value, onClick: () => setStatus(value),
              }, label, h('span', { className: 'gme-seg-count' }, counts[countKey])))),
            h('button', {
              type: 'button', className: 'gme-icon-btn', 'aria-label': '刷新', title: '刷新',
              onClick: () => load(query.trim(), status), disabled: loading,
            }, RefreshIcon(16))),
          items && loadError && h('p', { className: 'gme-alert', role: 'alert' }, loadError),
          content))
    }

    /* ---------- 文案步 ---------- */
    function BrandWordsDialog({ settings, onClose, onSaved }) {
      const [text, setText] = useState((settings.brand_words || []).join('\n'))
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const save = async () => {
        setBusy(true)
        setError('')
        try {
          const words = text.split(/\n/).map(word => word.trim()).filter(Boolean)
          onSaved(await api('/api/settings/process', { method: 'PUT', body: JSON.stringify({ brand_words: words }) }))
          onClose()
        } catch (err) {
          setError(err.message)
          setBusy(false)
        }
      }
      return h(Dialog, { labelledBy: 'gme-brand-title', size: 'sm', onClose: busy ? null : onClose },
        h('div', { className: 'gme-dialog-head' },
          h('h2', { className: 'gme-dialog-title', id: 'gme-brand-title' }, '品牌词库'),
          h('button', { type: 'button', className: 'gme-icon-btn plain', 'aria-label': '关闭', onClick: onClose, disabled: busy }, CloseIcon(16))),
        h('div', { className: 'gme-dialog-body' },
          error && h('p', { className: 'gme-alert', role: 'alert' }, error),
          h('p', { className: 'gme-dialog-text' }, '一行一个。AI 写文案时会避开这些词，标题和详情里出现时会标红。1688 属性里的「品牌」会自动算进来。'),
          h('textarea', {
            className: 'gme-textarea', rows: 10, value: text, 'aria-label': '品牌词，一行一个',
            placeholder: '例如：\nXiaomi\nBaseus', onChange: (e) => setText(e.target.value),
          })),
        h('div', { className: 'gme-dialog-foot' },
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: save, disabled: busy }, busy ? '保存中…' : '保存')))
    }

    function KeywordSettingsDialog({ settings, onClose, onSaved }) {
      const current = settings.keywords || {}
      const [provider, setProvider] = useState(current.provider || '')
      const [token, setToken] = useState(current.token || '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const save = async () => {
        setBusy(true)
        setError('')
        try {
          onSaved(await api('/api/settings/process', {
            method: 'PUT',
            body: JSON.stringify({ keywords: { provider, token } }),
          }))
          onClose()
        } catch (err) {
          setError(err.message)
          setBusy(false)
        }
      }
      return h(Dialog, { labelledBy: 'gme-kw-title', size: 'sm', onClose: busy ? null : onClose },
        h('div', { className: 'gme-dialog-head' },
          h('h2', { className: 'gme-dialog-title', id: 'gme-kw-title' }, '关键词调研'),
          h('button', { type: 'button', className: 'gme-icon-btn plain', 'aria-label': '关闭', onClick: onClose, disabled: busy }, CloseIcon(16))),
        h('div', { className: 'gme-dialog-body' },
          error && h('p', { className: 'gme-alert', role: 'alert' }, error),
          h('p', { className: 'gme-dialog-text' }, '填自己的 MPSTATS Token。加工页打开「写标题前做关键词调研」时，工作台会用这个账号查热词。Token 只存在本机，不会随插件发给别人。没填、填错或额度用完时，标题仍按公式直出。'),
          h('div', { className: 'gme-field' },
            h('label', { className: 'gme-label', htmlFor: 'gme-kw-provider' }, '数据源'),
            h('select', {
              id: 'gme-kw-provider', className: 'gme-select', value: provider,
              onChange: (e) => setProvider(e.target.value),
            },
              h('option', { value: '' }, '未接入'),
              h('option', { value: 'mpstats' }, 'MPSTATS'))),
          h('div', { className: 'gme-field' },
            h('label', { className: 'gme-label', htmlFor: 'gme-kw-token' }, 'Token'),
            h('input', {
              id: 'gme-kw-token', className: 'gme-input', type: 'password', value: token, autoComplete: 'off',
              placeholder: '在 mpstats.io 个人中心复制 API token', onChange: (e) => setToken(e.target.value),
            }))),
        h('div', { className: 'gme-dialog-foot' },
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: save, disabled: busy }, busy ? '保存中…' : '保存')))
    }

    function ModelPicker({ ai, value, onChange }) {
      if (ai.error) return h('span', { className: 'gme-hint gme-bad' }, ai.error)
      const current = value ? `${value.provider}\u0000${value.model}` : ''
      const known = ai.models.some(m => `${m.provider}\u0000${m.model}` === current)
      return h('label', { className: 'gme-inline gme-hint' }, '模型',
        h('select', {
          className: 'gme-select sm', value: current, disabled: ai.loading,
          onChange: (e) => {
            const [provider, model] = e.target.value.split('\u0000')
            onChange(e.target.value ? { provider, model } : null)
          },
        },
          h('option', { value: '' }, ai.default ? `跟随 DSH 默认（${ai.default.model}）` : '跟随 DSH 默认'),
          current && !known && h('option', { value: current }, value.model),
          ai.models.map(m => h('option', { key: `${m.provider}/${m.model}`, value: `${m.provider}\u0000${m.model}` },
            `${m.provider_name || m.provider} · ${m.name}`))))
    }

    function CopyStep({ data, copy, onChange, brandWords, ai, aiRoute, onRouteChange, onEditBrands, onEditKeywords }) {
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const [allAttrs, setAllAttrs] = useState(false)
      const [researchOn, setResearchOn] = useState(false)
      const [kwItems, setKwItems] = useState([])
      const [kwHint, setKwHint] = useState('')
      const [selectedKw, setSelectedKw] = useState(() => new Set())
      const collect = data.collect || { attributes: {}, skus: [] }
      const attrs = Object.entries(collect.attributes || {})
      const shown = allAttrs ? attrs : attrs.slice(0, 8)

      const facts = () => ({
        source_title: data.source_title,
        attributes: collect.attributes,
        skus: (collect.skus || []).map(sku => ({ name: sku.name })),
        brand_words: brandWords,
        title_ru: copy.title_ru,
      })

      const run = async (task, extra = {}) => {
        if (task === 'description_polish' && !copy.description_ru.trim()) {
          setError('先撰写一版再润色')
          return
        }
        setBusy(task)
        setError('')
        try {
          const result = await runAi(task, {
            ...facts(),
            current: task === 'title_ru' ? copy.title_ru : copy.description_ru,
            ...extra,
          }, aiRoute)
          onChange(task === 'title_ru' ? { title_ru: result.text, title_zh: result.zh || '' } : { description_ru: result.text })
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy('')
        }
      }

      const researchKeywords = async () => {
        setBusy('title_seed')
        setError('')
        try {
          const seed = await runAi('title_seed', facts(), aiRoute)
          const data = await api('/api/keywords/research', {
            method: 'POST', body: JSON.stringify({ seeds: seed.seeds || [] }),
          })
          const items = Array.isArray(data.items) ? data.items.slice(0, 5) : []
          if (items.length) {
            try {
              setBusy('keyword_zh')
              const gloss = await runAi('keyword_zh', { queries: items.map(item => item.query) }, aiRoute)
              const rows = Array.isArray(gloss.items) ? gloss.items : []
              const byQuery = new Map(rows.map(row => [row.query, row.zh]))
              items.forEach((item, index) => {
                item.zh = byQuery.get(item.query) || (rows[index] && rows[index].zh) || ''
              })
            } catch (_) { /* 中文释义失败仍展示俄文热词 */ }
          }
          setKwItems(items)
          setSelectedKw(new Set())
          if (!data.configured) setKwHint('调研未配置，本次按公式直出；设置里可日后接入 MPSTATS')
          else if (data.error) setKwHint(`${data.error}，本次按公式直出`)
          else setKwHint(items.length ? '点选要用的热词，选中后高亮，再按这些词翻译' : '调研暂无结果，本次按公式直出')
          return items
        } catch (err) {
          setError(err.message)
          return null
        } finally {
          setBusy('')
        }
      }

      const runTitle = async () => {
        if (researchOn && kwItems.length === 0) {
          const items = await researchKeywords()
          if (!items || items.length) return
        }
        let keywords = []
        if (researchOn && kwItems.length) {
          const picked = kwItems.filter(item => selectedKw.has(item.query))
          if (!picked.length) {
            setError('先点选要写进标题的热词')
            return
          }
          keywords = picked
        }
        await run('title_ru', { keywords })
      }

      const toggleKw = (query) => setSelectedKw(prev => {
        const next = new Set(prev)
        if (next.has(query)) next.delete(query)
        else next.add(query)
        return next
      })

      const titleLen = copy.title_ru.trim().length
      const descLen = copy.description_ru.length
      const titleHits = brandHits(copy.title_ru, brandWords)
      const descHits = brandHits(copy.description_ru, brandWords)
      const titleBusy = busy === 'title_ru' || busy === 'title_seed' || busy === 'keyword_zh'
      const pickedKw = kwItems.filter(item => selectedKw.has(item.query))
      const titleLabel = !researchOn
        ? (copy.title_ru.trim() ? 'AI 重新翻译' : 'AI 翻译')
        : !kwItems.length
          ? '调研关键词'
          : !pickedKw.length
            ? '先点选热词'
            : (copy.title_ru.trim() ? '按选中词再翻译' : '按选中词翻译')
      const kwNote = kwItems.length
        ? (pickedKw.length
          ? `已选 ${pickedKw.length} 个，点「${titleLabel}」会按标题要求重写`
          : (kwHint || '点选要用的热词，选中后高亮，再按这些词翻译'))
        : kwHint

      return h('section', { className: 'gme-card', 'aria-labelledby': 'gme-copy-title' },
        h('div', { className: 'gme-card-head' },
          h('h3', { className: 'gme-card-title', id: 'gme-copy-title' }, '俄文文案'),
          h('span', { className: 'gme-spacer' }),
          h(ModelPicker, { ai, value: aiRoute, onChange: onRouteChange }),
          h('button', { type: 'button', className: 'gme-link-btn', onClick: onEditKeywords }, '调研设置'),
          h('button', { type: 'button', className: 'gme-link-btn', onClick: onEditBrands }, `品牌词库（${brandWords.length}）`)),
        error && h('p', { className: 'gme-alert', role: 'alert' }, error),
        h('div', { className: 'gme-src' },
          h('span', { className: 'gme-fact-label' }, '1688 原标题'),
          h('span', { className: 'gme-src-title' }, data.source_title),
          attrs.length > 0 && h('div', { className: 'gme-kv' }, shown.map(([key, value]) => h('div', { key, className: 'gme-kv-item', title: `${key}：${value}` },
            h('b', null, key), h('span', null, String(value))))),
          attrs.length > 8 && h('button', { type: 'button', className: 'gme-link-btn gme-self-start', onClick: () => setAllAttrs(v => !v) },
            allAttrs ? '收起属性' : `展开全部 ${attrs.length} 项属性`)),
        h('div', { className: 'gme-field' },
          h('div', { className: 'gme-label-row' },
            h('label', { className: 'gme-label', htmlFor: 'gme-title-ru' }, '俄文标题'),
            h('span', { className: 'gme-label-sub' }, '核心词在前 + 场景或卖点 + 规格，不超过 60 字符'),
            h('span', { className: 'gme-field-tools' },
              h('label', { className: 'gme-switch' },
                h('input', {
                  type: 'checkbox', className: 'gme-check', checked: researchOn,
                  onChange: (e) => setResearchOn(e.target.checked),
                }),
                '写标题前做关键词调研'),
              h('button', {
                type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: runTitle,
                disabled: Boolean(busy) || !ai.available || (researchOn && kwItems.length > 0 && !pickedKw.length),
              }, titleBusy ? (busy === 'title_ru' ? '翻译中…' : '调研中…') : titleLabel))),
          researchOn && (kwNote || kwItems.length > 0) && h('div', { className: 'gme-kw' },
            kwNote && h('p', { className: 'gme-hint' }, kwNote),
            kwItems.map(item => h('button', {
              key: item.query, type: 'button',
              className: 'gme-kw-item' + (selectedKw.has(item.query) ? ' on' : ''),
              'aria-pressed': selectedKw.has(item.query),
              onClick: () => toggleKw(item.query),
            }, item.query,
              item.zh ? h('span', { className: 'gme-kw-zh' }, item.zh) : null,
              item.volume ? h('span', { className: 'gme-kw-vol' }, String(item.volume)) : null)),
            kwItems.length > 0 && h('button', {
              type: 'button', className: 'gme-link-btn', disabled: Boolean(busy), onClick: () => researchKeywords(),
            }, '重新调研')),
          h('input', {
            id: 'gme-title-ru', className: 'gme-input', value: copy.title_ru, lang: 'ru', maxLength: 200,
            'aria-invalid': titleLen > TITLE_MAX || titleHits.length ? true : undefined,
            placeholder: '点「AI 翻译」生成，或直接填写', onChange: (e) => onChange({ title_ru: e.target.value, title_zh: '' }),
          }),
          copy.title_zh && h('p', { className: 'gme-title-zh' }, copy.title_zh),
          h('div', { className: 'gme-chips' },
            titleHits.length > 0 && h(React.Fragment, null, h('span', { className: 'gme-bad' }, '含品牌词：'),
              titleHits.map(word => h('span', { key: word, className: 'gme-chip' }, word))),
            h('span', { className: 'gme-counter' + (titleLen > TITLE_MAX ? ' bad' : ''), style: { marginLeft: 'auto' } }, `${titleLen}/${TITLE_MAX}`))),
        h('div', { className: 'gme-field' },
          h('div', { className: 'gme-label-row' },
            h('label', { className: 'gme-label', htmlFor: 'gme-desc-ru' }, '俄文详情'),
            h('span', { className: 'gme-label-sub' }, '概述 + 卖点 + Характеристики，纯文本'),
            h('span', { className: 'gme-field-tools' },
              h('button', { type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: () => run('description_ru'), disabled: Boolean(busy) || !ai.available },
                busy === 'description_ru' ? '撰写中…' : 'AI 撰写'),
              h('button', { type: 'button', className: 'gme-btn gme-btn-primary sm', onClick: () => run('description_polish'), disabled: Boolean(busy) || !ai.available },
                busy === 'description_polish' ? '润色中…' : 'AI 润色'))),
          h('p', { className: 'gme-hint' }, '建议顺序：先点「AI 撰写」，再点「AI 润色」。已有正文也可随时润色。'),
          h('textarea', {
            id: 'gme-desc-ru', className: 'gme-textarea tall', value: copy.description_ru, lang: 'ru',
            'aria-invalid': descLen > DESC_MAX || descHits.length ? true : undefined,
            placeholder: '点「AI 撰写」按 1688 信息写一版，再按需「AI 润色」', onChange: (e) => onChange({ description_ru: e.target.value }),
          }),
          h('div', { className: 'gme-chips' },
            descHits.length > 0 && h(React.Fragment, null, h('span', { className: 'gme-bad' }, '含品牌词：'),
              descHits.map(word => h('span', { key: word, className: 'gme-chip' }, word))),
            h('span', { className: 'gme-counter' + (descLen > DESC_MAX ? ' bad' : ''), style: { marginLeft: 'auto' } }, `${descLen}/${DESC_MAX}`))))
    }

    /* ---------- 定价步 ---------- */
    function PricingParamsDialog({ settings, onClose, onSaved }) {
      const toDraft = (p) => ({
        ...Object.fromEntries(PRICING_PARAM_FIELDS.map(([key]) => [key, toInput(p[key])])),
        cel: {
          ...Object.fromEntries(CEL_RATE_FIELDS.map(([key]) => [key, { per_kg: toInput(p.cel[key].per_kg), per_ticket: toInput(p.cel[key].per_ticket) }])),
          ...Object.fromEntries(CEL_LIMIT_FIELDS.map(([key]) => [key, toInput(p.cel[key])])),
        },
        haul_channels: p.haul_channels.map(channel => ({ id: channel.id, label: channel.label, rates: channel.rates.map(toInput) })),
      })
      const [draft, setDraft] = useState(() => toDraft(settings.pricing))
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const tiers = settings.pricing.haul_tiers

      const set = (key, value) => setDraft(d => ({ ...d, [key]: value }))
      const setCel = (key, value) => setDraft(d => ({ ...d, cel: { ...d.cel, [key]: value } }))
      const setRate = (ci, ti, value) => setDraft(d => ({
        ...d, haul_channels: d.haul_channels.map((channel, i) => (i === ci ? { ...channel, rates: channel.rates.map((r, j) => (j === ti ? value : r)) } : channel)),
      }))

      const all = [
        ...PRICING_PARAM_FIELDS.map(([key]) => draft[key]),
        ...CEL_RATE_FIELDS.flatMap(([key]) => [draft.cel[key].per_kg, draft.cel[key].per_ticket]),
        ...CEL_LIMIT_FIELDS.map(([key]) => draft.cel[key]),
        ...draft.haul_channels.flatMap(channel => channel.rates),
      ]
      const invalid = all.some(value => value.trim() === '' || badNumber(value))

      const save = async () => {
        setBusy(true)
        setError('')
        try {
          const num = (v) => Number(v)
          const pricing = {
            ...Object.fromEntries(PRICING_PARAM_FIELDS.map(([key]) => [key, num(draft[key])])),
            cel: {
              ...Object.fromEntries(CEL_RATE_FIELDS.map(([key]) => [key, { per_kg: num(draft.cel[key].per_kg), per_ticket: num(draft.cel[key].per_ticket) }])),
              ...Object.fromEntries(CEL_LIMIT_FIELDS.map(([key]) => [key, num(draft.cel[key])])),
            },
            haul_channels: draft.haul_channels.map(channel => ({ id: channel.id, label: channel.label, rates: channel.rates.map(num) })),
          }
          onSaved(await api('/api/settings/process', { method: 'PUT', body: JSON.stringify({ pricing }) }))
          onClose()
        } catch (err) {
          setError(err.message)
          setBusy(false)
        }
      }

      const numInput = (value, onInput, label) => h('input', {
        className: 'gme-cell-input num', inputMode: 'decimal', value, 'aria-label': label,
        'aria-invalid': value.trim() === '' || badNumber(value) ? true : undefined, onChange: (e) => onInput(e.target.value),
      })

      return h(Dialog, { labelledBy: 'gme-params-title', size: 'lg', onClose: busy ? null : onClose },
        h('div', { className: 'gme-dialog-head' },
          h('div', { className: 'gme-dialog-heading' },
            h('h2', { className: 'gme-dialog-title', id: 'gme-params-title' }, '定价参数'),
            h('span', { className: 'gme-dialog-sub' }, '对所有加工商品生效；来自李星跨境店表和 CEL 资费试算表')),
          h('button', { type: 'button', className: 'gme-icon-btn plain', 'aria-label': '关闭', onClick: onClose, disabled: busy }, CloseIcon(16))),
        h('div', { className: 'gme-dialog-body' },
          error && h('p', { className: 'gme-alert', role: 'alert' }, error),
          h('div', { className: 'gme-section' },
            h('h3', { className: 'gme-section-title' }, '费率'),
            h('div', { className: 'gme-param-grid' }, PRICING_PARAM_FIELDS.map(([key, label]) => h('label', { key, className: 'gme-mini-field' },
              label, numInput(draft[key], v => set(key, v), label))))),
          h('div', { className: 'gme-section' },
            h('h3', { className: 'gme-section-title' }, '国内仓头程 · CEL WB 报价'),
            h('p', { className: 'gme-hint' }, '运费 = 重量（向上取 0.1kg）× 每 kg 单价 + 每票挂号费'),
            h('p', { className: 'gme-hint' },
              `头程按 CEL WB 报价表：不足 ${draft.cel.light_limit_kg}kg 每 kg ¥${draft.cel.economy_light.per_kg} + ¥${draft.cel.economy_light.per_ticket}/票，`
              + `其余每 kg ¥${draft.cel.economy.per_kg} + ¥${draft.cel.economy.per_ticket}/票（陆空联运 ¥${draft.cel.express.per_kg} + ¥${draft.cel.express.per_ticket}，密度 ≥ ${draft.cel.express_min_density}kg/m³），`
              + `重量向上取 0.1kg；三边和 ≤ ${draft.cel.max_sum_cm}cm、最长边 ≤ ${draft.cel.max_side_cm}cm、≤ ${draft.cel.max_kg}kg。国内仓没有海外仓费和物流费。`),
            h('div', { className: 'gme-subtable-wrap' }, h('table', { className: 'gme-subtable' },
              h('thead', null, h('tr', null, h('th', null, '渠道'), h('th', { className: 'num' }, '¥ / kg'), h('th', { className: 'num' }, '¥ / 票'))),
              h('tbody', null, CEL_RATE_FIELDS.map(([key, label]) => h('tr', { key },
                h('td', null, label),
                h('td', null, numInput(draft.cel[key].per_kg, v => setCel(key, { ...draft.cel[key], per_kg: v }), `${label} 每 kg`)),
                h('td', null, numInput(draft.cel[key].per_ticket, v => setCel(key, { ...draft.cel[key], per_ticket: v }), `${label} 每票`))))))),
            h('div', { className: 'gme-param-grid' }, CEL_LIMIT_FIELDS.map(([key, label]) => h('label', { key, className: 'gme-mini-field' },
              label, numInput(draft.cel[key], v => setCel(key, v), label))))),
          h('div', { className: 'gme-section' },
            h('h3', { className: 'gme-section-title' }, '海外仓头程 · 单价（¥/kg）'),
            h('p', { className: 'gme-hint' },
              `头程 = max(实重, 长×宽×高 ÷ ${draft.volume_divisor}) × 单价；海外仓费 ¥${draft.overseas_fee}/件；`
              + `物流费 = ¥${draft.volume_base} + (体积升 − 1) × ¥${draft.volume_per_liter}，不足 1 升按 1 升。`),
            h('div', { className: 'gme-subtable-wrap' }, h('table', { className: 'gme-subtable' },
              h('thead', null, h('tr', null, h('th', null, '渠道'), tiers.map(tier => h('th', { key: tier, className: 'num' }, tier)))),
              h('tbody', null, draft.haul_channels.map((channel, ci) => h('tr', { key: channel.id },
                h('td', null, channel.label),
                channel.rates.map((rate, ti) => h('td', { key: ti }, numInput(rate, v => setRate(ci, ti, v), `${channel.label} ${tiers[ti]}`)))))))))),
        h('div', { className: 'gme-dialog-foot' },
          h('button', {
            type: 'button', className: 'gme-btn gme-btn-ghost gme-foot-start', disabled: busy,
            onClick: () => setDraft(toDraft(settings.defaults.pricing)),
          }, '恢复表格默认值'),
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: save, disabled: busy || invalid }, busy ? '保存中…' : '保存')))
    }

    const SKU_COLUMNS = [
      ['name', '规格', 150, ''],
      ['cost', '采购 ¥', 76, 'num'],
      ['length_cm', '长 cm', 62, 'num'],
      ['width_cm', '宽 cm', 62, 'num'],
      ['height_cm', '高 cm', 62, 'num'],
      ['weight_kg', '重 kg', 66, 'num'],
      ['commission_percent', '佣金 %', 62, 'num'],
      ['head', '头程 ¥', 74, 'num'],
      ['price', '定价 ¥', 84, 'num'],
      ['rub', '约 ₽', 76, 'num'],
      ['profit', '利润 ¥', 72, 'num'],
      ['margin', '毛利率', 70, 'num'],
      ['suggest', '建议价 ¥', 92, 'num'],
      ['ops', '', 40, ''],
    ]
    const SKU_INPUTS = ['cost', 'length_cm', 'width_cm', 'height_cm', 'weight_kg', 'commission_percent', 'price']
    const SPEC_FIELDS = ['length_cm', 'width_cm', 'height_cm', 'weight_kg']
    function specFilled(text) {
      const value = String(text).trim()
      return value !== '' && Number.isFinite(Number(value)) && Number(value) > 0
    }

    function PricingStep({ pricing, quotes, settings, onChange, skuIndex, setSkuIndex, onOpenParams }) {
      const [batchCommission, setBatchCommission] = useState('')
      const p = settings.pricing
      const target = p.target_margin_percent / 100
      const set = (patch) => onChange(prev => ({ ...prev, ...patch }))
      const setSku = (i, field, value) => onChange(prev => ({ ...prev, skus: prev.skus.map((sku, j) => (j === i ? { ...sku, [field]: value } : sku)) }))
      const removeSku = (i) => {
        onChange(prev => ({ ...prev, skus: prev.skus.filter((_, j) => j !== i) }))
        if (skuIndex >= i && skuIndex > 0) setSkuIndex(skuIndex - 1)
      }
      const applySuggestedAll = () => onChange(prev => ({
        ...prev, skus: prev.skus.map((sku, i) => (quotes[i] && quotes[i].suggested_price !== null ? { ...sku, price: String(quotes[i].suggested_price) } : sku)),
      }))
      const applyCommission = async () => {
        const value = batchCommission.trim()
        if (!value || badNumber(value)) return
        const next = { ...pricing, skus: pricing.skus.map(sku => ({ ...sku, commission_percent: value })) }
        onChange(() => next)
        try {
          const result = await api('/api/pricing/quote', { method: 'POST', body: JSON.stringify({ pricing: next }) })
          const quoted = (result && result.quotes) || []
          onChange(prev => ({
            ...prev,
            skus: prev.skus.map((sku, i) => (quoted[i] && quoted[i].suggested_price !== null
              ? { ...sku, price: String(quoted[i].suggested_price) } : sku)),
          }))
        } catch (_) {}
      }
      const channel = p.haul_channels.find(c => c.id === pricing.haul_channel) || p.haul_channels[0]
      const domestic = pricing.mode !== 'overseas'
      const lacking = pricing.skus.filter(sku => SPEC_FIELDS.some(field => !specFilled(sku[field])))
      const suspicious = pricing.skus.filter(sku => !lacking.includes(sku)
        && ['length_cm', 'width_cm', 'height_cm'].every(field => Number(sku[field]) <= 1))

      return h('section', { className: 'gme-card', 'aria-labelledby': 'gme-pricing-title' },
        h('div', { className: 'gme-card-head' },
          h('h3', { className: 'gme-card-title', id: 'gme-pricing-title' }, 'SKU 与定价'),
          h('span', { className: 'gme-spacer' }),
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: onOpenParams }, '定价参数')),
        h('div', { className: 'gme-pricing-modes' },
          h('div', { className: 'gme-mini-field' }, '发货方式',
            h('div', { className: 'gme-seg', role: 'group', 'aria-label': '发货方式' },
              [['domestic', '国内仓 · CEL 直发'], ['overseas', '海外仓']].map(([value, label]) => h('button', {
                key: value, type: 'button', className: pricing.mode === value ? 'on' : undefined,
                'aria-pressed': pricing.mode === value, onClick: () => set({ mode: value }),
              }, label)))),
          domestic
            ? h('label', { className: 'gme-mini-field' }, 'CEL 渠道',
                h('select', { className: 'gme-select sm', value: pricing.cel_channel, onChange: (e) => set({ cel_channel: e.target.value }) },
                  Object.entries(CEL_LABELS).map(([value, label]) => h('option', { key: value, value }, label))))
            : h(React.Fragment, null,
                h('label', { className: 'gme-mini-field' }, '头程渠道',
                  h('select', { className: 'gme-select sm', value: pricing.haul_channel, onChange: (e) => set({ haul_channel: e.target.value }) },
                    p.haul_channels.map(c => h('option', { key: c.id, value: c.id }, `${c.label}（¥${c.rates[pricing.haul_tier] ?? c.rates[0]}/kg）`)))),
                h('label', { className: 'gme-mini-field' }, '每批发货量',
                  h('select', { className: 'gme-select sm', value: pricing.haul_tier, onChange: (e) => set({ haul_tier: Number(e.target.value) }) },
                    p.haul_tiers.map((tier, i) => h('option', { key: tier, value: i }, `${tier} · ¥${channel.rates[i]}/kg`)))),
                h('label', { className: 'gme-mini-field' }, '手填头程（¥/件，可空）',
                  h('input', {
                    className: 'gme-input sm', inputMode: 'decimal', value: pricing.haul_override, placeholder: '按重量自动算',
                    'aria-invalid': badNumber(pricing.haul_override) ? true : undefined, style: { width: 140 },
                    onChange: (e) => set({ haul_override: e.target.value }),
                  })))),
        lacking.length > 0 && h('p', { className: 'gme-alert', role: 'alert' },
          `${lacking.length} 个规格缺重量或长宽高，头程算不出来：${lacking.slice(0, 4).map(sku => `「${sku.name}」`).join('')}${lacking.length > 4 ? ' 等' : ''}。`
          + '1688 常常不写尺寸，请先量好（含包装）填进下表标红的格子。'),
        suspicious.length > 0 && h('p', { className: 'gme-alert info', role: 'status' },
          `${suspicious.map(sku => `「${sku.name}」`).join('')}的长宽高都不超过 1cm，多半是 1688 随手填的，建议核对。`),
        h('div', { className: 'gme-inline' },
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: applySuggestedAll },
            `默认目标毛利${p.target_margin_percent}%`),
          h('span', { className: 'gme-inline gme-hint' }, '佣金可自填',
            h('input', {
              className: 'gme-input sm', inputMode: 'decimal', value: batchCommission,
              placeholder: String(p.commission_percent), style: { width: 72 },
              'aria-label': '佣金率 %', 'aria-invalid': badNumber(batchCommission) ? true : undefined,
              onChange: (e) => setBatchCommission(e.target.value),
            }),
            h('span', { className: 'gme-hint' }, '%'),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-primary sm', onClick: applyCommission,
              disabled: !batchCommission.trim() || badNumber(batchCommission),
              title: '写入各规格佣金，按目标毛利重算建议价并填入定价',
            }, '计算'))),
        h('div', { className: 'gme-subtable-wrap' }, h('table', { className: 'gme-subtable sku' },
          h('colgroup', null, SKU_COLUMNS.map(([key, , width]) => h('col', { key, style: { width } }))),
          h('thead', null, h('tr', null, SKU_COLUMNS.map(([key, label, , cls]) => h('th', { key, scope: 'col', className: cls || undefined }, label)))),
          h('tbody', null, pricing.skus.map((sku, i) => {
            const q = quotes[i] || null
            const cell = (field, label) => h('input', {
              className: 'gme-cell-input num', inputMode: 'decimal', value: sku[field], 'aria-label': `${sku.name} ${label}`,
              'aria-invalid': badNumber(sku[field]) || (SPEC_FIELDS.includes(field) && !specFilled(sku[field])) ? true : undefined,
              placeholder: SPEC_FIELDS.includes(field) ? '必填' : undefined, onFocus: () => setSkuIndex(i),
              onChange: (e) => setSku(i, field, e.target.value),
            })
            return h('tr', { key: sku.source_sku_id || i, className: i === skuIndex ? 'on' : undefined, onClick: () => setSkuIndex(i) },
              h('td', null, h('input', {
                className: 'gme-cell-input', value: sku.name, 'aria-label': '规格名', onFocus: () => setSkuIndex(i),
                onChange: (e) => setSku(i, 'name', e.target.value),
              })),
              SKU_INPUTS.slice(0, 6).map(field => h('td', { key: field }, cell(field, SKU_COLUMNS.find(c => c[0] === field)[1]))),
              h('td', { className: 'num' + (q && q.head === null ? ' gme-bad' : ''), title: q ? (q.head_error || q.head_note) : undefined },
                q ? (q.head === null ? (q.head_error.startsWith('缺') ? '缺规格' : '算不出') : yuan(q.head)) : '…'),
              h('td', null, cell('price', '定价')),
              h('td', { className: 'num gme-muted' }, q ? yuan(q.price_rub) : '…'),
              h('td', { className: 'num ' + (q && q.profit !== null && q.profit < 0 ? 'gme-bad' : '') }, q && q.price > 0 ? yuan(q.profit) : '—'),
              h('td', { className: 'num ' + (q && q.price > 0 ? marginTone(q.margin, target) : '') }, q && q.price > 0 ? pct(q.margin) : '—'),
              h('td', { className: 'num' }, q && q.suggested_price !== null
                ? h('button', {
                    type: 'button', className: 'gme-link-btn', title: `按目标毛利 ${p.target_margin_percent}% 反推，点击填入`,
                    onClick: (e) => { e.stopPropagation(); setSku(i, 'price', String(q.suggested_price)) },
                  }, yuan(q.suggested_price))
                : '—'),
              h('td', null, pricing.skus.length > 1 && h('button', {
                type: 'button', className: 'gme-row-btn', 'aria-label': `移除规格 ${sku.name}`, title: '不卖这个规格',
                onClick: (e) => { e.stopPropagation(); removeSku(i) },
              }, TrashIcon(15))))
          })))),
        h('p', { className: 'gme-hint' }, '长宽高（cm）和重量（kg）与采集页同步：这边改了采集页跟着改，采集页改了这里也会更新。运费怎么算在「定价参数」里。'))
    }

    function ProfitCard({ pricing, quotes, index, setIndex, settings, onApplySuggested, progress }) {
      const p = settings.pricing
      const skus = pricing ? pricing.skus : []
      const i = Math.min(index, Math.max(0, skus.length - 1))
      const q = quotes[i] || null
      const sku = skus[i]
      const target = p.target_margin_percent / 100
      const overseas = pricing && pricing.mode === 'overseas'
      const neg = (v) => (v === null || v === undefined ? '—' : v === 0 ? '0' : `−${formatNumber(v)}`)
      const commissionRate = sku && sku.commission_percent.trim() !== '' && !badNumber(sku.commission_percent) ? Number(sku.commission_percent) : p.commission_percent

      let body
      if (!q || !sku) {
        body = h('p', { className: 'gme-hint' }, skus.length ? '试算中…' : '没有规格')
      } else {
        const rows = [
          ['定价', yuan(q.price), `₽ ${yuan(q.price_rub)}`],
          [`佣金 ${formatNumber(commissionRate)}%`, neg(q.commission)],
          [`退货 ${formatNumber(p.return_percent)}%`, neg(q.returns)],
          [`广告 ${formatNumber(p.ad_percent)}%`, neg(q.ad)],
          ...(overseas ? [['物流费', neg(q.logistics), `${yuan(q.liters)} 升`], ['海外仓费', neg(q.overseas_fee)]] : []),
          ['采购', neg(q.cost)],
          ['头程', q.head === null ? '算不出' : neg(q.head), q.head_error || q.head_note],
        ]
        const priced = q.price > 0
        body = h(React.Fragment, null,
          h('div', { className: 'gme-profit-big' },
            h('span', { className: 'gme-profit-value ' + (priced ? marginTone(q.margin, target) : '') }, priced && q.profit !== null ? `¥ ${yuan(q.profit)}` : '—'),
            h('span', { className: 'gme-hint' }, '单件利润')),
          h('div', { className: 'gme-profit-stats' },
            h('div', { className: 'gme-profit-stat' }, h('span', { className: 'gme-fact-label' }, '毛利率'),
              h('span', { className: 'gme-fact-value ' + (priced ? marginTone(q.margin, target) : '') }, priced ? pct(q.margin) : '—')),
            h('div', { className: 'gme-profit-stat' }, h('span', { className: 'gme-fact-label' }, '产出比'),
              h('span', { className: 'gme-fact-value' }, priced ? pct(q.roi) : '—')),
            h('div', { className: 'gme-profit-stat', title: '按汇率估算俄罗斯买家看到的价格；提交给 WB 的仍是人民币' },
              h('span', { className: 'gme-fact-label' }, '约 ₽'),
              h('span', { className: 'gme-fact-value' }, priced ? yuan(q.price_rub) : '—'))),
          h('ul', { className: 'gme-profit-rows' },
            rows.map(([label, value, note]) => h('li', { key: label, className: 'gme-profit-row' },
              h('span', null, label, note && h('span', { className: 'gme-profit-note' }, ` · ${note}`)),
              h('span', { className: label === '头程' && q.head === null ? 'gme-bad' : undefined }, value))),
            h('li', { className: 'gme-profit-row total' }, h('span', null, '利润'),
              h('span', { className: priced ? marginTone(q.margin, target) : undefined }, priced ? yuan(q.profit) : '—'))),
          q.suggested_price !== null && h('div', { className: 'gme-suggest' },
            h('span', null, `目标毛利 ${p.target_margin_percent}% 建议定价 `, h('b', null, `¥ ${yuan(q.suggested_price)}`), ` · ₽ ${yuan(q.suggested_price_rub)}`),
            h('button', { type: 'button', className: 'gme-link-btn', onClick: () => onApplySuggested(i) }, '用这个价')))
      }

      return h('aside', { className: 'gme-profit', 'aria-label': '利润试算' },
        h('div', { className: 'gme-card-head' },
          h('h3', { className: 'gme-card-title' }, '利润'),
          h('span', { className: 'gme-spacer' }),
          skus.length > 1 && h('select', {
            className: 'gme-select sm', value: i, 'aria-label': '查看哪个规格', style: { maxWidth: 150 },
            onChange: (e) => setIndex(Number(e.target.value)),
          }, skus.map((s, j) => h('option', { key: j, value: j }, s.name)))),
        body,
        h('div', { className: 'gme-profit-done' },
          h('span', { className: 'gme-fact-label' }, '完成度'),
          h(StepChips, { progress }),
          progress.missing.length > 0 && h('ul', { className: 'gme-missing' }, progress.missing.map(text => h('li', { key: text }, text)))))
    }

    /* ---------- 套图步 ---------- */
    function StylesDialog({ settings, onClose, onSaved }) {
      const [styles, setStyles] = useState(() => settings.styles.map(style => ({ ...style, images: style.images || [] })))
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      useEffect(() => {
        let alive = true
        api('/api/settings/process').then(data => {
          if (!alive) return
          setStyles((data.styles || []).map(style => ({ ...style, images: style.images || [] })))
          onSaved(data)
        }).catch(() => {})
        return () => { alive = false }
      }, [])
      const fileRef = useRef(null)
      const uploadIdRef = useRef('')
      const uploadSlotRef = useRef(0)
      const update = (id, field, value) => setStyles(list => list.map(style => (style.id === id ? { ...style, [field]: value } : style)))
      const applyUploaded = (id, data) => {
        const next = data.styles.find(item => item.id === id)
        update(id, 'images', next ? next.images : [])
        onSaved(data)
      }
      const upload = async (file) => {
        const id = uploadIdRef.current
        const slot = uploadSlotRef.current
        if (!file || !id || !slot) return
        setBusy(true)
        setError('')
        try {
          const res = await fetch(`${API}/api/settings/process/template-image?id=${encodeURIComponent(id)}&slot=${slot}`, {
            method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file,
          })
          const body = await res.json().catch(() => null)
          if (!res.ok || !body || body.success === false) throw new Error((body && body.error) || `上传失败（${res.status}）`)
          applyUploaded(id, body.data)
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
          if (fileRef.current) fileRef.current.value = ''
        }
      }
      const removeImage = async (id, file) => {
        setBusy(true)
        setError('')
        try {
          applyUploaded(id, await api(`/api/settings/process/template-image?id=${encodeURIComponent(id)}&file=${encodeURIComponent(file)}`, { method: 'DELETE' }))
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }
      const save = async () => {
        setBusy(true)
        setError('')
        try {
          const payload = styles.map(style => ({ id: style.id, label: style.label, prompt: style.prompt }))
          onSaved(await api('/api/settings/process', { method: 'PUT', body: JSON.stringify({ styles: payload }) }))
          onClose()
        } catch (err) {
          setError(err.message)
          setBusy(false)
        }
      }
      const invalid = styles.some(style => !style.label.trim())
      const shots = (style) => h('div', { className: 'gme-template-images' },
        (style.images || []).map(image => h('div', { key: image.slot, className: 'gme-template-shot' },
          image.file
            ? h('img', {
              src: API + image.src, alt: '', title: `换一张${image.label}`,
              style: { cursor: busy ? 'default' : 'pointer' },
              onClick: busy ? undefined : () => {
                uploadIdRef.current = style.id
                uploadSlotRef.current = image.slot
                if (fileRef.current) fileRef.current.click()
              },
            })
            : h('button', {
              type: 'button', className: 'gme-template-empty', disabled: busy, title: `上传${image.label}`,
              onClick: () => {
                uploadIdRef.current = style.id
                uploadSlotRef.current = image.slot
                if (fileRef.current) fileRef.current.click()
              },
            }),
          h('span', { className: 'gme-hint' }, image.label || '参考主图'),
          image.file && h('button', {
            type: 'button', className: 'gme-link-btn danger', disabled: busy, onClick: () => removeImage(style.id, image.file),
          }, '删除'))))
      return h(Dialog, { labelledBy: 'gme-styles-title', size: 'lg', onClose: busy ? null : onClose },
        h('div', { className: 'gme-dialog-head' },
          h('div', { className: 'gme-dialog-heading' },
            h('h2', { className: 'gme-dialog-title', id: 'gme-styles-title' }, '套图风格'),
            h('span', { className: 'gme-dialog-sub' }, '这段提示词和参考主图只作用于主图。卖点、场景、细节、尺寸图按各自实拍规划，不吃这段风格词。每种风格最多上传 3 张参考主图，加工页三选一。点空位上传，删掉再换一张。')),
          h('button', { type: 'button', className: 'gme-icon-btn plain', 'aria-label': '关闭', onClick: onClose, disabled: busy }, CloseIcon(16))),
        h('div', { className: 'gme-dialog-body' },
          error && h('p', { className: 'gme-alert', role: 'alert' }, error),
          h('input', {
            ref: fileRef, type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true,
            onChange: (e) => upload(e.target.files && e.target.files[0]),
          }),
          styles.map(style => h('div', { key: style.id, className: 'gme-style-row' },
            h('input', {
              className: 'gme-input sm', value: style.label, 'aria-label': `${style.label} 名称`, placeholder: '风格名称', style: { width: 180 },
              'aria-invalid': !style.label.trim() ? true : undefined, onChange: (e) => update(style.id, 'label', e.target.value),
            }),
            h('textarea', {
              className: 'gme-textarea', rows: 3, value: style.prompt, maxLength: 2000, 'aria-label': `${style.label} 提示词`,
              placeholder: '这段提示词只作用于主图，会和参考主图一起用',
              onChange: (e) => update(style.id, 'prompt', e.target.value),
            }),
            shots(style)))),
        h('div', { className: 'gme-dialog-foot' },
          h('button', {
            type: 'button', className: 'gme-btn gme-btn-ghost gme-foot-start', disabled: busy,
            onClick: () => setStyles(list => settings.defaults.styles.map(def => {
              const current = list.find(item => item.id === def.id)
              return { ...def, images: current ? current.images : def.images || [] }
            })),
          }, '恢复默认提示词'),
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: save, disabled: busy || invalid }, busy ? '保存中…' : '保存')))
    }

    function ImagesStep({ id, data, copy, slots, updateSlots, getSlots, style, setStyle, refSlot, setRefSlot, settings, setSettings, ai, aiRoute,
      flush, onServerData, openOverlay, closeOverlay }) {
      const [studio, setStudio] = useState({ loading: true, error: '', profiles: [], active: '' })
      const [jobs, setJobs] = useState({})
      const [error, setError] = useState('')
      const collectImages = (data.collect && data.collect.images) || []
      const [focusKey, setFocusKey] = useState(() => (slots[0] && slots[0].key) || '')
      const [refMenu, setRefMenu] = useState(null)
      const fileRef = useRef(null)
      const uploadKeyRef = useRef('')
      const refCacheRef = useRef({ key: '', list: [] })
      useEffect(() => {
        if (!slots.some(slot => slot.key === focusKey)) setFocusKey(slots[0] ? slots[0].key : '')
      }, [slots, focusKey])
      useEffect(() => {
        if (!refMenu) return undefined
        const close = () => setRefMenu(null)
        const onKey = (e) => { if (e.key === 'Escape') close() }
        window.addEventListener('keydown', onKey)
        window.addEventListener('pointerdown', close)
        window.addEventListener('scroll', close, true)
        return () => {
          window.removeEventListener('keydown', onKey)
          window.removeEventListener('pointerdown', close)
          window.removeEventListener('scroll', close, true)
        }
      }, [refMenu])

      const loadProfiles = useCallback(async () => {
        setStudio(s => ({ ...s, loading: true, error: '' }))
        try {
          const body = await loadStudio()
          const profiles = body.providers.filter(profile => profile.configured)
          const activeKey = body.activeProvider + (body.activeChannel ? ':' + body.activeChannel : '')
          setStudio({ loading: false, error: '', profiles, active: activeKey })
        } catch (err) {
          setStudio({ loading: false, error: err.message, profiles: [], active: '' })
        }
      }, [])
      useEffect(() => { loadProfiles() }, [loadProfiles])

      const saved = settings.image || {}
      const savedKey = saved.provider ? saved.provider + (saved.channel ? ':' + saved.channel : '') : ''
      const profile = studio.profiles.find(item => profileKey(item) === savedKey)
        || studio.profiles.find(item => profileKey(item) === studio.active)
        || studio.profiles[0] || null

      const chooseProfile = async (key) => {
        const next = studio.profiles.find(item => profileKey(item) === key)
        if (!next) return
        try {
          setSettings(await api('/api/settings/process', {
            method: 'PUT', body: JSON.stringify({ image: { provider: next.provider, channel: next.channel || '', model: '', quality: '' } }),
          }))
        } catch (err) {
          setError(err.message)
        }
      }

      const styleObj = settings.styles.find(item => item.id === style) || settings.styles[0]
      const product = copy.title_ru.trim() || data.source_title
      const setJob = (key, value) => setJobs(prev => {
        const next = { ...prev }
        if (value) next[key] = value
        else delete next[key]
        return next
      })

      const slotProductImages = (slot) => chosenProductImages(collectImages, slotRefNames(slot), slotRefMax(slot && slot.kind))
      const productRefsFor = async (slot) => {
        const chosen = slotProductImages(slot)
        const cacheKey = chosen.map(image => image.src).join('|')
        if (refCacheRef.current.key === cacheKey) return refCacheRef.current.list
        const list = await Promise.all(chosen.map(image => referenceFrom(API + image.src, image.name)))
        refCacheRef.current = { key: cacheKey, list }
        return list
      }

      const mainRef = pickTemplateMain(styleObj, refSlot)
      const templateReady = Boolean((styleObj && styleObj.images || []).some(image => image.file))
      const templateMissing = () => `「${styleObj ? styleObj.label : '当前风格'}」还没有参考主图。请点「详情」至少上传一张。`
      const isMainSlot = (slot) => Boolean(slot && slot.kind === 'main')

      const imagePromptsPayload = (slotList, extra = {}) => ({
        source_title: data.source_title,
        title_ru: copy.title_ru,
        description_ru: copy.description_ru,
        attributes: data.collect ? data.collect.attributes : {},
        skus: data.collect ? data.collect.skus.map(sku => ({ name: sku.name })) : [],
        brand_words: brandWordsOf(data.collect, settings),
        style_prompt: isMainSlot(slotList[0]) && styleObj ? styleObj.prompt : '',
        has_main_ref: templateReady,
        ref_slot: refSlot,
        category: 'general',
        slots: slotList.map(({ key, kind, label }) => ({ key, kind, label })),
        product_refs: slotProductImages(slotList[0]).map(image => ({ name: image.name, from: image.from || '', src: image.src || '' })),
        ...extra,
      })

      const runSlot = async (key) => {
        setJob(key, { state: 'running', action: 'generate' })
        try {
          if (!profile) throw new Error(studio.error || '先在 DSH 的生图插件里配置一个可用渠道')
          if (!(await flush())) throw new Error('有改动没保存成功，先处理保存错误')
          const current = getSlots()
          const slot = current.find(item => item.key === key)
          if (!slot) throw new Error('这张图位已被删除')
          if (!slotRefNames(slot).length) throw new Error('先给这一张选商品实拍')
          if (!String(slot.prompt || '').trim()) throw new Error('先点「规划提示词」再生成')
          const generatingMain = isMainSlot(slot)
          if (generatingMain && !templateReady) throw new Error(templateMissing())
          const layoutRef = generatingMain ? mainRef : null
          const references = []
          if (layoutRef) references.push(await referenceFrom(API + layoutRef.src, 'template-main'))
          const productList = await productRefsFor(slot)
          references.push(...productList)
          const prompt = composePrompt({
            slot, style: generatingMain && styleObj ? styleObj.prompt : '', product, anchored: false,
            hasProductRefs: productList.length > 0, hasTemplateRefs: Boolean(layoutRef),
            followProductRefs: true,
          })
          const blob = await studioGenerate(profile, prompt, generatingMain ? references.slice(0, 2) : productList.slice(0, REF_MAX_OTHER))
          onServerData(await uploadProcessImage(id, key, blob))
          setJob(key, null)
        } catch (err) {
          setJob(key, { state: 'error', error: err.message })
        }
      }

      const planSlot = async (key) => {
        const slot = getSlots().find(item => item.key === key)
        if (!slot) return
        if (!slotRefNames(slot).length) {
          setFocusKey(key)
          setError(isMainSlot(slot) ? '先点上方一张商品实拍，赋给当前图位' : '先点上方 1～2 张商品实拍，赋给当前图位')
          return
        }
        setJob(key, { state: 'running', action: 'plan' })
        setError('')
        try {
          const result = await runAi('image_prompts', imagePromptsPayload([slot], { single_slot: true }), aiRoute)
          const item = result.items.find(entry => entry.key === key)
          if (!item || !(item.prompt || item.text_ru)) throw new Error('AI 没有返回这一张的文案')
          updateSlots(prev => prev.map(entry => (entry.key === key ? { ...entry, text_ru: item.text_ru, prompt: item.prompt } : entry)))
          setJob(key, null)
        } catch (err) {
          setJob(key, { state: 'error', error: err.message })
        }
      }

      const setSlot = (key, patch) => updateSlots(prev => prev.map(slot => (slot.key === key ? { ...slot, ...patch } : slot)))
      const assignRef = (name) => {
        const key = focusKey || (slots[0] && slots[0].key)
        if (!key) return
        setFocusKey(key)
        const currentSlot = getSlots().find(item => item.key === key)
        if (!currentSlot) return
        const max = slotRefMax(currentSlot.kind)
        const current = slotRefNames(currentSlot)
        let next
        if (current.includes(name)) next = current.filter(item => item !== name)
        else if (max === 1) next = [name]
        else if (current.length < max) next = [...current, name]
        else next = [...current.slice(0, max - 1), name]
        setSlot(key, { ref_names: next })
      }
      const move = (index, target) => updateSlots(prev => {
        const next = [...prev]
        const [slot] = next.splice(index, 1)
        next.splice(target, 0, slot)
        return next
      })
      const removeSlot = (key) => updateSlots(prev => prev.filter(slot => slot.key !== key))
      const addSlot = () => updateSlots(prev => [...prev, {
        key: `c${Date.now().toString(36)}`, kind: 'custom', label: '自定图', text_ru: '', prompt: '', src: null, generated_at: null, ref_names: [],
      }])
      const clearImage = async (key) => {
        setError('')
        try {
          if (!(await flush())) return
          onServerData(await api(`/api/process/${id}/images?slot=${encodeURIComponent(key)}`, { method: 'DELETE' }))
        } catch (err) {
          setError(err.message)
        }
      }
      const pickFile = (key) => {
        uploadKeyRef.current = key
        if (fileRef.current) fileRef.current.click()
      }
      const onFile = async (e) => {
        const file = e.target.files && e.target.files[0]
        e.target.value = ''
        const key = uploadKeyRef.current
        if (!file || !key) return
        setJob(key, { state: 'running' })
        try {
          if (!(await flush())) throw new Error('有改动没保存成功，先处理保存错误')
          onServerData(await uploadProcessImage(id, key, file))
          setJob(key, null)
        } catch (err) {
          setJob(key, { state: 'error', error: err.message })
        }
      }
      const missing = slots.filter(slot => !slot.src).length
      const focusSlot = slots.find(slot => slot.key === focusKey) || slots[0]
      const focusIndex = focusSlot ? slots.indexOf(focusSlot) : -1
      const focusRefs = slotRefNames(focusSlot)
      const focusMain = Boolean(focusSlot && isMainSlot(focusSlot))
      const focusJob = focusSlot ? jobs[focusSlot.key] : null
      const focusBusy = Boolean(focusJob && focusJob.state === 'running')
      const focusChosenRefs = focusSlot ? slotProductImages(focusSlot) : []
      const focusRefMax = slotRefMax(focusSlot && focusSlot.kind)
      const focusHasRefs = focusRefs.length > 0
      const focusHasPrompt = Boolean(focusSlot && String(focusSlot.prompt || '').trim())
      const focusKindEntry = focusSlot ? (SLOT_KINDS.find(([kind]) => kind === focusSlot.kind) || SLOT_KINDS[SLOT_KINDS.length - 1]) : null
      const focusKindValue = focusSlot && SLOT_KINDS.some(([kind]) => kind === focusSlot.kind) ? focusSlot.kind : 'custom'
      const planTitle = !focusHasRefs
        ? (focusMain ? '先给这一张选一张实拍' : '先给这一张选 1～2 张实拍')
        : '只写这一张的俄文和画面描述，不出图'
      const genTitle = !profile
        ? '还没有可用的生图渠道'
        : !focusHasRefs
          ? '先选实拍'
          : !focusHasPrompt
            ? '先点「规划提示词」再生成'
            : (focusMain && !templateReady ? templateMissing() : '')
      const genDisabled = focusBusy || !profile || !focusHasRefs || !focusHasPrompt || (focusMain && !templateReady)
      const busyLabel = (job) => (job && job.action === 'plan' ? '规划中…' : '生成中…')

      return h('section', { className: 'gme-card', 'aria-labelledby': 'gme-images-title' },
        h('div', { className: 'gme-card-head' },
          h('h3', { className: 'gme-card-title', id: 'gme-images-title' }, 'AI 套图'),
          h('span', { className: 'gme-seg-count' }, `${slots.length - missing}/${slots.length}`),
          h('span', { className: 'gme-spacer' }),
          studio.loading
            ? h('span', { className: 'gme-hint' }, '读取生图渠道…')
            : studio.error
              ? h('span', { className: 'gme-hint gme-bad' }, studio.error)
              : studio.profiles.length
                ? h('label', { className: 'gme-inline gme-hint' }, '生图',
                    h('select', { className: 'gme-select sm', value: profile ? profileKey(profile) : '', onChange: (e) => chooseProfile(e.target.value) },
                      studio.profiles.map(item => h('option', { key: profileKey(item), value: profileKey(item) }, `${item.label} · ${item.model}`))),
                    profile && h('span', null, `比例 ${pickRatio(profile)}`))
                : h('span', { className: 'gme-hint gme-bad' }, '生图插件里还没有配置好的渠道'),
          h('button', { type: 'button', className: 'gme-icon-btn plain', 'aria-label': '重新读取生图渠道', title: '重新读取生图渠道', onClick: loadProfiles }, RefreshIcon(15))),
        error && h('p', { className: 'gme-alert', role: 'alert' }, error),
        focusMain && h('div', { className: 'gme-template-select' },
          h('div', { className: 'gme-template-select-head' },
            h('span', { className: 'gme-fact-label' }, '选择风格'),
            h('span', { className: 'gme-spacer' }),
            h('button', {
              type: 'button', className: 'gme-link-btn',
              onClick: () => openOverlay(h(StylesDialog, { settings, onClose: closeOverlay, onSaved: setSettings })),
            }, '详情')),
          h('div', { className: 'gme-style-pick', role: 'group', 'aria-label': '套图风格' },
            settings.styles.map(item => h('button', {
              key: item.id, type: 'button', className: (styleObj && styleObj.id === item.id) ? 'on' : undefined,
              'aria-pressed': Boolean(styleObj && styleObj.id === item.id), title: item.prompt || item.label, onClick: () => setStyle(item.id),
            }, item.label))),
          h('span', { className: 'gme-hint' }, '风格提示词和参考主图只作用于主图'),
          styleObj && h('div', null,
            h('span', { className: 'gme-hint' }, '参考主图（三选一，仅主图）'),
            h('div', { className: 'gme-template-ref-pick', role: 'radiogroup', 'aria-label': '参考主图' },
              (styleObj.images || []).map(image => {
                const empty = !image.file
                const on = !empty && refSlot === image.slot
                return h('button', {
                  key: image.slot, type: 'button',
                  className: 'gme-ref-pick' + (on ? ' on' : '') + (empty ? ' empty' : ''),
                  'aria-pressed': on, 'aria-disabled': empty || undefined, tabIndex: empty ? -1 : 0,
                  title: empty ? '详情里上传' : image.label,
                  onClick: empty ? undefined : () => setRefSlot(image.slot),
                }, empty
                  ? h('span', { className: 'gme-ref-pick-ph' }, h('span', null, image.slot), '未上传')
                  : h('img', { src: API + image.src, alt: '', loading: 'lazy' }),
                  !empty && h('span', { className: 'gme-ref-num' }, image.slot))
              })))),
        collectImages.length > 0 && h('div', { className: 'gme-section' },
          h('div', { className: 'gme-section-head' },
            h('span', { className: 'gme-fact-label' }, focusMain
              ? `点 1 张实拍，赋给当前图位${focusSlot ? ` · ${focusSlot.label}` : ''}`
              : `最多 2 张实拍（通常 1 张），赋给当前图位${focusSlot ? ` · ${focusSlot.label}` : ''}`)),
          h('div', { className: 'gme-refs' }, collectImages.map((image, index) => {
            const order = focusRefs.indexOf(image.name)
            const on = order >= 0
            return h('button', {
              key: image.name, type: 'button', className: 'gme-ref' + (on ? ' on' : ''), 'aria-pressed': on,
              title: (on ? '再点一次取消' : (focusMain ? '赋给当前图位' : '加入当前图位')) + '，右键放大',
              onClick: () => assignRef(image.name),
              onContextMenu: (e) => {
                e.preventDefault()
                setRefMenu({
                  src: API + image.src,
                  caption: `实拍 ${index + 1}`,
                  x: Math.max(8, Math.min(e.clientX, window.innerWidth - 120)),
                  y: Math.max(8, Math.min(e.clientY, window.innerHeight - 48)),
                })
              },
            }, h('img', { src: API + image.src, alt: '', loading: 'lazy' }),
              on && h('span', { className: 'gme-ref-num' }, order + 1))
          })),
          refMenu && h('div', {
            className: 'gme-menu gme-ref-menu', role: 'menu', 'aria-label': '实拍图',
            style: { left: refMenu.x, top: refMenu.y },
            onPointerDown: (e) => e.stopPropagation(),
          }, h('button', {
            type: 'button', role: 'menuitem',
            onClick: () => {
              const { src, caption } = refMenu
              setRefMenu(null)
              openOverlay(h(Lightbox, { src, caption, onClose: closeOverlay }))
            },
          }, '放大'))),
        h('p', { className: 'gme-hint' }, focusMain
          ? '选 1 张实拍 + 上面一张参考主图，版式跟参考主图走'
          : '选 1～2 张实拍，图上中文会译成俄文'),
        h('input', { ref: fileRef, type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true, onChange: onFile }),
        h('div', { className: 'gme-images-layout' },
          focusSlot && h('div', { className: 'gme-slot-editor' },
            focusSlot.src
              ? h('button', {
                  type: 'button', className: 'gme-slot-media', 'aria-label': `放大查看 ${focusSlot.label}`,
                  onClick: () => openOverlay(h(Lightbox, { src: API + focusSlot.src, caption: `${focusIndex + 1}. ${focusSlot.label}`, onClose: closeOverlay })),
                }, h('img', { src: API + focusSlot.src, alt: focusSlot.label }),
                  focusBusy && h('span', { className: 'gme-slot-busy' }, h('span', { className: 'gme-spin' }), busyLabel(focusJob)))
              : h('div', { className: 'gme-slot-media' },
                  focusBusy ? h('span', { className: 'gme-slot-busy' }, h('span', { className: 'gme-spin' }), busyLabel(focusJob)) : ImageIcon(24),
                  !focusBusy && h('span', null, focusIndex === 0 ? '主图 · 未生成' : '未生成')),
            h('div', { className: 'gme-slot-head' },
              h('span', { className: 'gme-slot-idx' + (focusIndex === 0 ? ' main' : '') }, focusIndex + 1),
              h('input', {
                className: 'gme-cell-input', value: focusSlot.label, 'aria-label': `第 ${focusIndex + 1} 张名称`, maxLength: 30,
                onChange: (e) => setSlot(focusSlot.key, { label: e.target.value }),
              }),
              h('select', {
                className: 'gme-cell-input', value: focusKindValue, 'aria-label': `第 ${focusIndex + 1} 张类型`, style: { width: 82, flex: 'none' },
                onChange: (e) => setSlot(focusSlot.key, { kind: e.target.value, ref_names: slotRefNames({ ...focusSlot, kind: e.target.value }) }),
                title: focusKindEntry ? focusKindEntry[1] : '',
              }, SLOT_KINDS.map(([kind, label]) => h('option', { key: kind, value: kind }, label)))),
            h('div', { className: 'gme-slot-ref' },
              focusChosenRefs.length
                ? h(React.Fragment, null,
                    h('span', { className: 'gme-slot-ref-thumbs' }, focusChosenRefs.map(image => h('img', { key: image.name, src: API + image.src, alt: '' }))),
                    h('span', null, `本图实拍 ${focusChosenRefs.length}/${focusRefMax}`))
                : h('span', null, focusMain ? '未选实拍，先点上方 1 张' : '未选实拍，最多 2 张')),
            h('input', {
              className: 'gme-cell-input', value: focusSlot.text_ru, lang: 'ru', maxLength: 1200,
              'aria-label': `第 ${focusIndex + 1} 张图上的俄文`, placeholder: '图上俄文（留空则不印字）',
              onChange: (e) => setSlot(focusSlot.key, { text_ru: e.target.value }),
            }),
            h('textarea', {
              className: 'gme-cell-input', value: focusSlot.prompt, rows: 4, maxLength: 4000,
              'aria-label': `第 ${focusIndex + 1} 张画面描述`, placeholder: '画面描述（中文），先点「规划提示词」',
              onChange: (e) => setSlot(focusSlot.key, { prompt: e.target.value }),
            }),
            focusJob && focusJob.state === 'error' && (() => {
              const explained = explainImageError(focusJob.error)
              return h('div', { className: 'gme-error', role: 'alert' },
                h('p', null, explained.summary),
                explained.detail && h('details', null,
                  h('summary', null, '错误详情'),
                  h('p', null, explained.detail)))
            })(),
            h('div', { className: 'gme-slot-actions' },
              h('button', {
                type: 'button', className: 'gme-btn gme-btn-ghost sm', disabled: focusBusy || !ai.available || !focusHasRefs,
                title: planTitle, onClick: () => planSlot(focusSlot.key),
              }, focusBusy && focusJob.action === 'plan' ? '规划中…' : '规划提示词'),
              h('div', { className: 'gme-slot-gen' },
                h('button', {
                  type: 'button', className: 'gme-btn gme-btn-primary sm', disabled: genDisabled, title: genTitle || undefined,
                  onClick: () => runSlot(focusSlot.key),
                }, focusSlot.src ? '重画' : '生成'),
                genDisabled && !focusBusy && genTitle && h('span', { className: 'gme-hint gme-slot-reason' }, genTitle)),
              h('button', { type: 'button', className: 'gme-row-btn apply', disabled: focusBusy, onClick: () => pickFile(focusSlot.key), title: '用本地图片' }, '上传'),
              focusSlot.src && h('button', { type: 'button', className: 'gme-row-btn apply', disabled: focusBusy, onClick: () => clearImage(focusSlot.key) }, '清图'))),
          h('div', { className: 'gme-film', role: 'list', 'aria-label': '图位' },
            slots.map((slot, index) => {
              const job = jobs[slot.key]
              const busy = job && job.state === 'running'
              const on = slot.key === (focusSlot && focusSlot.key)
              return h('div', {
                key: slot.key, role: 'listitem',
                className: 'gme-film-item' + (on ? ' on' : ''),
                onClick: () => setFocusKey(slot.key),
              },
                h('div', { className: 'gme-film-thumb' },
                  slot.src ? h('img', { src: API + slot.src, alt: slot.label, loading: 'lazy' }) : h('span', { className: 'gme-film-ph' }, ImageIcon(18)),
                  busy && h('span', { className: 'gme-slot-busy' }, h('span', { className: 'gme-spin' }))),
                h('span', { className: 'gme-film-idx' + (index === 0 ? ' main' : '') }, index + 1),
                slot.src && !busy && h('span', { className: 'gme-film-done', 'aria-label': '已生成' }, '✓'),
                h('div', { className: 'gme-film-tools' },
                  h('button', { type: 'button', className: 'gme-row-btn', 'aria-label': '前移', title: '前移', disabled: index === 0, onClick: (e) => { e.stopPropagation(); move(index, index - 1) } }, ChevronLeftIcon(13)),
                  h('button', { type: 'button', className: 'gme-row-btn', 'aria-label': '后移', title: '后移', disabled: index === slots.length - 1, onClick: (e) => { e.stopPropagation(); move(index, index + 1) } }, ChevronRightIcon(13)),
                  h('button', { type: 'button', className: 'gme-row-btn', 'aria-label': `删除图位 ${slot.label}`, title: '删除图位', disabled: busy || slots.length <= 1, onClick: (e) => { e.stopPropagation(); removeSlot(slot.key) } }, TrashIcon(13))))
            }),
            slots.length < SLOT_MAX && h('button', { type: 'button', className: 'gme-film-add', onClick: addSlot },
              PlusIcon(16), h('span', null, '添加')))))
    }

    /* ---------- 加工工作区 ---------- */
    function ProcessWorkspace({ id, onBack, openOverlay, closeOverlay }) {
      const [data, setData] = useState(null)
      const [loadError, setLoadError] = useState('')
      const [settings, setSettings] = useState(null)
      const [copy, setCopy] = useState({ title_ru: '', description_ru: '' })
      const [pricing, setPricing] = useState(null)
      const [quotes, setQuotes] = useState([])
      const [quoteVersion, setQuoteVersion] = useState(0)
      const [slots, setSlots] = useState([])
      const [style, setStyleState] = useState('')
      const [refSlot, setRefSlotState] = useState(1)
      const [step, setStep] = useState('copy')
      const [skuIndex, setSkuIndex] = useState(0)
      const [save, setSave] = useState({ state: 'saved', error: '' })
      const [notice, setNotice] = useState(null)
      const [finishing, setFinishing] = useState(false)
      const [ai, setAi] = useState({ loading: true, available: false, models: [], default: null, error: '' })
      const pendingRef = useRef({})
      const timerRef = useRef(null)
      const savingRef = useRef(null)
      const slotsRef = useRef([])
      const styleRef = useRef('')
      const refSlotRef = useRef(1)
      const rootRef = useRef(null)
      slotsRef.current = slots
      styleRef.current = style
      refSlotRef.current = refSlot

      useEffect(() => {
        let alive = true
        Promise.all([api(`/api/process/${id}`), api('/api/settings/process')]).then(([detail, s]) => {
          if (!alive) return
          setData(detail)
          setSettings(s)
          setCopy({ ...detail.copy })
          setPricing(pricingDraft(detail.pricing))
          setQuotes(detail.quotes)
          setSlots(normalizeSlots(detail.images.slots).map(slot => ({ ...slot })))
          setStyleState(detail.images.style)
          setRefSlotState(Number(detail.images.ref_slot) || 1)
        }).catch(err => { if (alive) setLoadError(err.message) })
        return () => { alive = false }
      }, [id])

      useEffect(() => {
        let alive = true
        hostJson(AI_ROUTE, {}, 'AI 路由还没加载：请完全退出 DSH 再重新打开').then(body => {
          if (alive) setAi({ loading: false, available: body.available !== false, models: body.models || [], default: body.default, error: body.available === false ? '当前 DSH 没有可用的模型服务' : '' })
        }).catch(err => { if (alive) setAi({ loading: false, available: false, models: [], default: null, error: err.message }) })
        return () => { alive = false }
      }, [])

      useEffect(() => {
        const main = rootRef.current && rootRef.current.closest('.gme-main')
        if (main) main.scrollTop = 0
      }, [])

      const flush = useCallback(async () => {
        clearTimeout(timerRef.current)
        if (savingRef.current) await savingRef.current.catch(() => {})
        const body = pendingRef.current
        if (!Object.keys(body).length) return true
        pendingRef.current = {}
        setSave({ state: 'saving', error: '' })
        const run = api(`/api/process/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
        savingRef.current = run
        try {
          setData(await run)
          setSave({ state: Object.keys(pendingRef.current).length ? 'dirty' : 'saved', error: '' })
          return true
        } catch (err) {
          pendingRef.current = { ...body, ...pendingRef.current }
          setSave({ state: 'error', error: err.message })
          return false
        } finally {
          savingRef.current = null
        }
      }, [id])

      const queue = useCallback((part, value) => {
        pendingRef.current = { ...pendingRef.current, [part]: value }
        setSave({ state: 'dirty', error: '' })
        clearTimeout(timerRef.current)
        timerRef.current = setTimeout(() => { flush() }, 700)
      }, [flush])

      // 离开工作区时把没来得及保存的改动发出去
      useEffect(() => () => {
        clearTimeout(timerRef.current)
        const body = pendingRef.current
        if (Object.keys(body).length) api(`/api/process/${id}`, { method: 'PATCH', body: JSON.stringify(body) }).catch(() => {})
      }, [id])

      useEffect(() => {
        if (!pricing) return undefined
        let alive = true
        const timer = setTimeout(() => {
          api('/api/pricing/quote', { method: 'POST', body: JSON.stringify({ pricing }) })
            .then(result => { if (alive) setQuotes(result.quotes) })
            .catch(() => {})
        }, 250)
        return () => {
          alive = false
          clearTimeout(timer)
        }
      }, [pricing, quoteVersion])

      const updateCopy = (patch) => setCopy(prev => {
        const next = { ...prev, ...patch }
        queue('copy', next)
        return next
      })
      const updatePricing = (fn) => setPricing(prev => {
        const next = fn(prev)
        queue('pricing', next)
        return next
      })
      const updateSlots = (fn) => setSlots(prev => {
        const next = fn(prev)
        queue('images', { style: styleRef.current, ref_slot: refSlotRef.current, category: 'general', slots: slotsPayload(next) })
        return next
      })
      const setStyle = (value) => {
        setStyleState(value)
        const nextStyle = settings && settings.styles && settings.styles.find(item => item.id === value)
        let nextRef = refSlotRef.current
        if (nextStyle) {
          const images = nextStyle.images || []
          if (!images.some(item => item.slot === nextRef && item.file)) {
            nextRef = firstTemplateRefSlot(nextStyle)
            setRefSlotState(nextRef)
          }
        }
        queue('images', { style: value, ref_slot: nextRef, category: 'general', slots: slotsPayload(slotsRef.current) })
      }
      const setRefSlot = (value) => {
        const slot = Number(value)
        if (!Number.isInteger(slot) || slot < 1 || slot > 3) return
        setRefSlotState(slot)
        queue('images', { style: styleRef.current, ref_slot: slot, category: 'general', slots: slotsPayload(slotsRef.current) })
      }
      const onServerData = (detail) => {
        setData(detail)
        setSlots(prev => prev.map(slot => {
          const server = detail.images.slots.find(item => item.key === slot.key)
          return server ? { ...slot, src: server.src, generated_at: server.generated_at } : slot
        }))
      }
      const changeSettings = (next) => {
        setSettings(prev => ({ ...prev, ...next }))
        setQuoteVersion(v => v + 1)
      }
      const changeAiRoute = async (route) => {
        try {
          changeSettings(await api('/api/settings/process', { method: 'PUT', body: JSON.stringify({ llm: route || { provider: '', model: '' } }) }))
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        }
      }

      const back = async () => {
        await flush()
        onBack()
      }

      if (!data || !settings || !pricing) {
        return h('div', { ref: rootRef, className: 'gme-ws' },
          h('div', null, h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onBack }, ChevronLeftIcon(16), '返回加工列表')),
          loadError
            ? h('p', { className: 'gme-alert', role: 'alert' }, loadError)
            : h('p', { className: 'gme-hint' }, '加载中…'))
      }

      const progress = localProgress(copy, pricing, quotes, slots)
      const brandWords = brandWordsOf(data.collect, settings)
      const aiRoute = settings.llm && settings.llm.provider && settings.llm.model ? settings.llm : null
      const ready = data.status === 'ready'
      const listed = data.listing_status === 'listed'
      const meta = processMeta(data)

      const toggleReady = async () => {
        setFinishing(true)
        setNotice(null)
        try {
          if (!(await flush())) throw new Error('有改动没保存成功，先处理保存错误')
          const detail = await api(`/api/process/${id}/status`, { method: 'POST', body: JSON.stringify({ status: ready ? 'draft' : 'ready' }) })
          setData(detail)
          setNotice({ tone: 'ok', text: detail.status === 'ready' ? '已进入上品。' : '已退回加工中，可以继续修改。' })
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        } finally {
          setFinishing(false)
        }
      }

      const saveText = save.state === 'saving' ? '保存中…' : save.state === 'dirty' ? '有改动，稍后自动保存' : save.state === 'error' ? `保存失败：${save.error}` : '已自动保存'
      const cover = (slots[0] && slots[0].src) || (data.collect && data.collect.images[0] && data.collect.images[0].src)

      return h('div', { ref: rootRef, className: 'gme-ws' },
        h('header', { className: 'gme-ws-top' },
          h('button', { type: 'button', className: 'gme-icon-btn', 'aria-label': '返回加工列表', title: '返回加工列表', onClick: back }, ChevronLeftIcon(16)),
          cover ? h('img', { className: 'gme-thumb', src: API + cover, alt: '' }) : h('span', { className: 'gme-thumb' }, ImageIcon(18)),
          h('div', { className: 'gme-ws-title' },
            h('span', { className: 'gme-ws-name', title: copy.title_ru || data.source_title }, copy.title_ru || data.source_title),
            h('span', { className: 'gme-ws-meta' },
              h('span', { className: 'gme-status ' + meta.tone }, meta.label),
              data.collect && data.collect.source_url
                ? h('a', { href: data.collect.source_url, target: '_blank', rel: 'noreferrer', className: 'gme-mono' }, `1688 · ${data.source_product_id}`)
                : h('span', { className: 'gme-mono' }, `1688 · ${data.source_product_id}`),
              h('span', { className: 'gme-save' + (save.state === 'error' ? ' bad' : ''), role: 'status' }, saveText))),
          !ready && !listed && progress.missing.length > 0 && h('span', { className: 'gme-hint', title: progress.missing.join('\n') }, `还差 ${progress.missing.length} 项`),
          listed ? h('span', { className: 'gme-hint' }, '已在 WB 上架，改好后去上品页点「重新提交」可更新图片和价格') : h('button', {
            type: 'button', className: 'gme-btn ' + (ready ? 'gme-btn-ghost' : 'gme-btn-primary'), onClick: toggleReady,
            disabled: finishing || (!ready && progress.missing.length > 0),
            title: !ready && progress.missing.length ? `还差：${progress.missing.join('、')}` : undefined,
          }, finishing ? '处理中…' : ready ? '退回加工' : '完成，进入上品')),
        notice && h('p', { className: 'gme-alert ' + (notice.tone === 'bad' ? '' : notice.tone), role: 'status' }, notice.text),
        h('div', { className: 'gme-ws-body' + (step === 'pricing' ? '' : ' wide') },
          h('nav', { className: 'gme-ws-steps', 'aria-label': '加工步骤' }, PROCESS_STEPS.map(([key, label], i) => h('button', {
            key, type: 'button', className: 'gme-ws-step' + (step === key ? ' on' : '') + (progress[key] ? ' done' : ''),
            'aria-current': step === key ? 'step' : undefined, onClick: () => setStep(key),
          }, h('span', { className: 'gme-ws-step-num' }, progress[key] ? '✓' : i + 1), label))),
          h('div', { className: 'gme-ws-editor' },
            h('div', { hidden: step !== 'copy' }, h(CopyStep, {
              data, copy, onChange: updateCopy, brandWords, ai, aiRoute, onRouteChange: changeAiRoute,
              onEditBrands: () => openOverlay(h(BrandWordsDialog, { settings, onClose: closeOverlay, onSaved: changeSettings })),
              onEditKeywords: () => openOverlay(h(KeywordSettingsDialog, { settings, onClose: closeOverlay, onSaved: changeSettings })),
            })),
            h('div', { hidden: step !== 'pricing' }, h(PricingStep, {
              pricing, quotes, settings, onChange: updatePricing, skuIndex, setSkuIndex,
              onOpenParams: () => openOverlay(h(PricingParamsDialog, { settings, onClose: closeOverlay, onSaved: changeSettings })),
            })),
            h('div', { hidden: step !== 'images' }, h(ImagesStep, {
              id, data, copy, slots, updateSlots, getSlots: () => slotsRef.current, style, setStyle, refSlot, setRefSlot, settings, setSettings: changeSettings,
              ai, aiRoute, flush, onServerData, openOverlay, closeOverlay,
            }))),
          step === 'pricing' && h(ProfitCard, {
            pricing, quotes, index: skuIndex, setIndex: setSkuIndex, settings, progress,
            onApplySuggested: (i) => updatePricing(prev => ({
              ...prev, skus: prev.skus.map((sku, j) => (j === i && quotes[i] ? { ...sku, price: String(quotes[i].suggested_price) } : sku)),
            })),
          })))
    }

    function ProcessView({ openOverlay, closeOverlay, onGoCollect }) {
      const [openId, setOpenId] = useState(null)
      if (openId) return h(ProcessWorkspace, { key: openId, id: openId, onBack: () => setOpenId(null), openOverlay, closeOverlay })
      return h(ProcessList, { onOpen: setOpenId, onGoCollect, openOverlay, closeOverlay })
    }

    /* ------------------------------ 上架（WB） ------------------------------ */
    const LISTING_STAGE = {
      review: { label: '待核对', tone: 'warn' },
      ready: { label: '可提交', tone: 'ok' },
      submitting: { label: '提交中', tone: 'warn' },
      waiting: { label: '等 WB 处理', tone: 'warn' },
      failed: { label: '提交失败', tone: 'bad' },
      listed: { label: '在售', tone: 'ok' },
    }
    const PENDING_FILTERS = [['', '全部', 'all'], ['review', '待核对', 'review'], ['ready', '可提交', 'ready'], ['running', '提交中', 'running'], ['failed', '失败', 'failed']]
    const PENDING_COLUMNS = [
      ['select', '', 48],
      ['product', '商品', 340],
      ['shop', '店铺', 130],
      ['subject', 'WB 类目', 180],
      ['price', '售价', 130],
      ['stock', '库存', 76],
      ['stage', '状态', 280],
      ['time', '更新时间', 150],
      ['ops', '操作', 100],
    ]
    const LISTED_COLUMNS = [
      ['product', '商品'],
      ['shop', '店铺', 112],
      ['subject', 'WB 类目', 150],
      ['nm', 'WB 商品号', 118],
      ['price', '售价', 80],
      ['stock', '库存', 56],
      ['time', '上架时间', 152],
    ]
    const LISTING_POLL_MS = 5000
    const BUSY_STAGES = ['submitting', 'waiting']

    function money(currency, range) {
      return range ? `${CURRENCY_SIGN[currency] || ''} ${formatRange(range)}` : '—'
    }
    function wbLink(nm) {
      return `https://www.wildberries.ru/catalog/${nm}/detail.aspx`
    }
    const NM_LINK_TITLE = '打开 WB 前台直链。新卡前几小时可能显示 Nothing found，空页不等于失败，不要搜中文或货号。'
    function splitValues(text) {
      return String(text || '').split(/[;；\n]/).map(part => part.trim()).filter(Boolean)
    }
    // 大小写不同但字典里有的值，换成字典里的写法
    function canonValues(text, dict) {
      if (!dict || !dict.length) return String(text || '').trim()
      const map = new Map(dict.map(value => [value.toLowerCase(), value]))
      return splitValues(text).map(value => map.get(value.toLowerCase()) || value).join('; ')
    }
    function charcIssue(charc, text, dict) {
      const raw = String(text || '').trim()
      if (!raw) return charc.required ? '必填' : ''
      if (charc.type === 4) return Number.isFinite(Number(raw.replace(',', '.'))) ? '' : '要填数字'
      const values = splitValues(raw)
      if (charc.max > 0 && values.length > charc.max) return `最多 ${charc.max} 个值`
      if (dict && dict.length) {
        const known = new Set(dict.map(value => value.toLowerCase()))
        const bad = values.find(value => !known.has(value.toLowerCase()))
        if (bad) return `「${bad}」不在 WB 字典里`
      }
      return ''
    }
    function stageDetail(item) {
      if (item.stage === 'review') return item.problems.length > 1 ? `${item.problems[0]} 等 ${item.problems.length} 项` : item.problems[0] || ''
      if (item.stage === 'ready') return '检查通过，可以提交'
      if (item.stage === 'failed') return item.error
      if (BUSY_STAGES.includes(item.stage)) {
        const step = item.steps.find(s => s.state !== 'done')
        return item.note || (step ? `正在：${step.label}` : '')
      }
      return ''
    }
    function canSubmit(item) {
      return item.stage === 'ready' || (item.stage === 'failed' && !item.problems.length)
    }

    function ListingProduct({ item, onOpen }) {
      return h('div', { className: 'gme-prod' },
        item.cover
          ? h('img', { className: 'gme-thumb', src: API + item.cover, alt: '', loading: 'lazy' })
          : h('span', { className: 'gme-thumb' }, ImageIcon(18)),
        h('div', { className: 'gme-prod-text' },
          h('button', { type: 'button', className: 'gme-prod-title', title: item.title, onClick: () => onOpen(item.id) }, item.title),
          h('span', { className: 'gme-prod-sub gme-mono' },
            item.vendor_codes && item.vendor_codes.length
              ? item.vendor_codes.join(' · ')
              : `1688 · ${item.source_product_id}`)))
    }

    function NmLinks({ ids }) {
      return h('span', {
        className: 'gme-nm-links',
        onClick: (e) => e.stopPropagation(),
      }, ids.map(nm => h('span', { key: nm, className: 'gme-nm-item' },
        h('a', { href: wbLink(nm), target: '_blank', rel: 'noreferrer', title: NM_LINK_TITLE }, nm))))
    }

    /** 列表加载 + 搜索防抖 + 有商品在提交时定时刷新。 */
    function useListings(scope) {
      const [items, setItems] = useState(null)
      const [counts, setCounts] = useState({})
      const [query, setQuery] = useState('')
      const [loading, setLoading] = useState(false)
      const [loadError, setLoadError] = useState('')
      const queryRef = useRef('')
      queryRef.current = query.trim()

      const load = useCallback(async (quiet) => {
        if (!quiet) setLoading(true)
        setLoadError('')
        try {
          const q = queryRef.current
          const data = await api(`/api/listings?scope=${scope}` + (q ? '&q=' + encodeURIComponent(q) : ''))
          setItems(data.items)
          setCounts(data.counts)
        } catch (err) {
          setLoadError(err.message)
        } finally {
          if (!quiet) setLoading(false)
        }
      }, [scope])

      useEffect(() => {
        const timer = setTimeout(() => load(), query ? 300 : 0)
        return () => clearTimeout(timer)
      }, [query, load])

      const busy = (items || []).some(item => BUSY_STAGES.includes(item.stage))
      useEffect(() => {
        if (!busy) return undefined
        const timer = setInterval(() => load(true), LISTING_POLL_MS)
        return () => clearInterval(timer)
      }, [busy, load])

      return { items, counts, query, setQuery, loading, loadError, load }
    }

    function ListLoadState({ title, loadError, loading, onRetry }) {
      return loadError
        ? h('div', { className: 'gme-empty', role: 'alert' },
            h('p', { className: 'gme-empty-title' }, title),
            h('p', { className: 'gme-empty-hint' }, `${loadError}。请先在项目的 workbench 目录运行 node server.js。`),
            h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onRetry, disabled: loading }, loading ? '连接中…' : '重试'))
        : h('div', { className: 'gme-empty' }, h('p', { className: 'gme-empty-hint' }, '加载中…'))
    }

    /* ---------- 上品列表 ---------- */
    function PendingList({ onOpen, onGoProcess, openOverlay, closeOverlay }) {
      const { items, counts, query, setQuery, loading, loadError, load } = useListings('pending')
      const [filter, setFilter] = useState('')
      const [selected, setSelected] = useState(() => new Set())
      const [notice, setNotice] = useState(null)

      const [auto, setAuto] = useState(null)

      const all = items || []
      const list = all.filter(item => !filter || (filter === 'running' ? BUSY_STAGES.includes(item.stage) : item.stage === filter))
      const pickable = item => ['review', 'ready', 'failed'].includes(item.stage)
      const selectable = list.filter(pickable)
      const chosen = all.filter(item => selected.has(item.id) && pickable(item))
      const ready = chosen.filter(canSubmit)
      const reviewing = all.filter(item => item.stage === 'review')
      const allOn = selectable.length > 0 && selectable.every(item => selected.has(item.id))
      const toggle = (itemId) => setSelected(prev => {
        const next = new Set(prev)
        if (next.has(itemId)) next.delete(itemId)
        else next.add(itemId)
        return next
      })
      const toggleAll = () => setSelected(prev => {
        const next = new Set(prev)
        selectable.forEach(item => (allOn ? next.delete(item.id) : next.add(item.id)))
        return next
      })

      // 一个个来：类目表、特征表第一次要从 WB 下载，AI 也有并发限制
      const runAuto = async (targets) => {
        if (!targets.length || auto) return
        setNotice(null)
        let settings
        try {
          settings = await api('/api/settings/process')
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
          return
        }
        const done = []
        const failed = []
        for (const [index, item] of targets.entries()) {
          const label = `${index + 1}/${targets.length}「${item.title.slice(0, 24)}」`
          setAuto({ text: `${label}：开始…` })
          try {
            const result = await autoPrepareListing(item.id, {
              route: aiRouteOf(settings), brandWords: settings.brand_words,
              report: (step) => setAuto({ text: `${label}：${step}…` }),
            })
            done.push(result.detail)
          } catch (err) {
            failed.push(`「${item.title.slice(0, 16)}」${err.message}`)
          }
        }
        setAuto(null)
        const okCount = done.filter(detail => !detail.problems.length).length
        const parts = [`AI 填完 ${done.length} 个，其中 ${okCount} 个检查全部通过，可以勾选提交`]
        if (done.length > okCount) parts.push(`${done.length - okCount} 个还差几项，点「去核对」看`)
        if (failed.length) parts.push(`${failed.length} 个出错：${failed.slice(0, 2).join('；')}`)
        setNotice({ tone: failed.length ? 'bad' : okCount === done.length ? 'ok' : 'info', text: parts.join('；') + '。' })
        load(true)
      }

      const submit = () => openOverlay(h(ConfirmDialog, {
        title: '提交上架',
        tone: 'primary',
        confirmLabel: `提交 ${ready.length} 个`,
        message: `会在 WB 为选中的 ${ready.length} 个商品建卡、传图，等 WB 生成商品后（最长约 30 分钟）自动设置价格和 FBS 库存，再读回核对价格和折扣确实生效了才算上架。卡片建好后，类目、特征和标题只能去 WB 后台改。` +
          (chosen.length > ready.length ? `另外 ${chosen.length - ready.length} 个检查没通过，这次不提交。` : ''),
        onCancel: closeOverlay,
        onConfirm: async () => {
          const result = await api('/api/listings/submit', { method: 'POST', body: JSON.stringify({ ids: ready.map(item => item.id) }) })
          closeOverlay()
          setSelected(new Set())
          setNotice(result.skipped.length
            ? { tone: 'bad', text: `已提交 ${result.queued} 个；${result.skipped.length} 个没提交：${result.skipped.slice(0, 3).map(s => s.reason).join('；')}` }
            : { tone: 'ok', text: `已提交 ${result.queued} 个，后台会自动推进，进度看「状态」列。` })
          load(true)
        },
      }))

      let content
      if (!items) {
        content = h(ListLoadState, { title: '无法读取上品列表', loadError, loading, onRetry: () => load() })
      } else if (!list.length) {
        const filtered = Boolean(query.trim() || filter)
        content = h('div', { className: 'gme-empty' },
          h('span', { className: 'gme-empty-icon' }, NAV.find(n => n.id === 'pending').icon(28)),
          filtered
            ? h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '没有符合条件的商品'),
                h('p', { className: 'gme-empty-hint' }, '换个关键词，或切换到「全部」看看'))
            : h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '上品里还没有商品'),
                h('p', { className: 'gme-empty-hint' }, '在加工页把文案、定价、套图做完，点「完成，进入上品」后会出现在这里'),
                h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: onGoProcess }, '去加工页')))
      } else {
        content = h('div', { className: 'gme-table-wrap' },
          h('table', { className: 'gme-table listing' },
            h('colgroup', null, PENDING_COLUMNS.map(([key, , width]) => h('col', { key, style: { width } }))),
            h('thead', null, h('tr', null, PENDING_COLUMNS.map(([key, label]) => h('th', {
              key, scope: 'col', className: key === 'ops' ? 'gme-col-ops' : undefined,
            }, key === 'select'
              ? h('input', {
                  type: 'checkbox', className: 'gme-check', checked: allOn, disabled: !selectable.length,
                  onChange: toggleAll, 'aria-label': '全选可以处理的商品',
                })
              : label)))),
            h('tbody', null, list.map(item => {
              const meta = LISTING_STAGE[item.stage] || LISTING_STAGE.review
              const detail = stageDetail(item)
              const ok = pickable(item)
              return h('tr', { key: item.id },
                h('td', null, h('input', {
                  type: 'checkbox', className: 'gme-check', checked: ok && selected.has(item.id), disabled: !ok,
                  onChange: () => toggle(item.id), 'aria-label': `选择 ${item.title}`,
                  title: ok ? undefined : '提交中的商品不能勾选',
                })),
                h('td', null, h(ListingProduct, { item, onOpen })),
                h('td', { className: item.shop ? undefined : 'gme-muted', title: item.shop ? item.shop.name : undefined }, item.shop ? item.shop.name : '未选'),
                h('td', {
                  className: item.subject ? undefined : 'gme-muted',
                  title: item.subject ? `${item.subject.name} / ${item.subject.parent_name}` : undefined,
                }, item.subject ? item.subject.name : '未选'),
                h('td', { className: 'gme-num' }, money(item.currency, item.price)),
                h('td', { className: 'gme-num' }, item.stock),
                h('td', { title: detail || undefined },
                  h('span', { className: 'gme-status ' + meta.tone }, meta.label),
                  detail && h('span', { className: 'gme-status-detail' + (item.stage === 'failed' ? ' gme-bad' : '') }, detail)),
                h('td', { className: 'gme-num' }, formatTime(item.updated_at)),
                h('td', { className: 'gme-col-ops' }, h('div', { className: 'gme-ops' },
                  h('button', { type: 'button', className: 'gme-link-btn', onClick: () => onOpen(item.id) },
                    item.stage === 'review' ? '去核对' : '查看'))))
            }))))
      }

      return h('div', null,
        h('div', { className: 'gme-view-head' },
          h('h2', { className: 'gme-view-title' }, '上品'),
          h('p', { className: 'gme-view-sub' }, '点「AI 填写全部待核对」让 AI 选类目、填特征和 ТН ВЭД（HS 编码），检查通过后勾选提交；建卡、传图、设价、设库存都在后台自动完成。')),
        h('section', { className: 'gme-panel', 'aria-label': '上品列表' },
          h('div', { className: 'gme-toolbar wrap' },
            h('label', { className: 'gme-search' },
              SearchIcon(15),
              h('input', {
                className: 'gme-input', type: 'search', value: query, placeholder: '搜索标题、商品号或货号',
                'aria-label': '搜索上品商品', onChange: (e) => setQuery(e.target.value),
              })),
            h('div', { className: 'gme-seg', role: 'group', 'aria-label': '按状态筛选' },
              PENDING_FILTERS.map(([value, label, countKey]) => h('button', {
                key: value || 'all', type: 'button', className: filter === value ? 'on' : undefined,
                'aria-pressed': filter === value, onClick: () => setFilter(value),
              }, label, h('span', { className: 'gme-seg-count' }, counts[countKey] || 0)))),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-ghost sm gme-push', disabled: !reviewing.length || Boolean(auto),
              title: '对所有「待核对」的商品逐个执行 AI 一键填写：选类目、填特征和 ТН ВЭД，超长的标题描述改写，已填的不动',
              onClick: () => runAuto(reviewing),
            }, `AI 填写全部待核对（${reviewing.length}）`),
            h('button', {
              type: 'button', className: 'gme-icon-btn', 'aria-label': '刷新', title: '刷新',
              onClick: () => load(), disabled: loading,
            }, RefreshIcon(16))),
          auto && h('p', { className: 'gme-alert info', role: 'status' }, `AI 一键填写 ${auto.text}`),
          chosen.length > 0 && h('div', { className: 'gme-bulkbar' },
            h('span', { className: 'gme-bulkbar-count' }, `已选 ${chosen.length} 个${ready.length < chosen.length ? `，${ready.length} 个可提交` : ''}`),
            h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: () => setSelected(new Set()) }, '取消选择'),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-ghost', disabled: Boolean(auto), onClick: () => runAuto(chosen),
            }, auto ? 'AI 填写中…' : 'AI 一键填写'),
            h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: submit, disabled: !ready.length || Boolean(auto) }, '提交上架')),
          notice && h('p', { className: 'gme-alert ' + (notice.tone === 'bad' ? '' : notice.tone), role: 'status' }, notice.text),
          items && loadError && h('p', { className: 'gme-alert', role: 'alert' }, loadError),
          content))
    }

    /* ---------- 在售列表 ---------- */
    function ListedList({ onOpen, onGoPending }) {
      const { items, query, setQuery, loading, loadError, load } = useListings('listed')
      const list = items || []
      let content
      if (!items) {
        content = h(ListLoadState, { title: '无法读取在售列表', loadError, loading, onRetry: () => load() })
      } else if (!list.length) {
        content = h('div', { className: 'gme-empty' },
          h('span', { className: 'gme-empty-icon' }, NAV.find(n => n.id === 'listed').icon(28)),
          query.trim()
            ? h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '没有符合条件的商品'),
                h('p', { className: 'gme-empty-hint' }, '换个关键词试试'))
            : h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '还没有上架成功的商品'),
                h('p', { className: 'gme-empty-hint' }, '在上品页提交后，价格和库存都设好的商品会出现在这里'),
                h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: onGoPending }, '去上品')))
      } else {
        content = h('div', { className: 'gme-table-wrap' },
          h('table', { className: 'gme-table listed' },
            h('colgroup', null, LISTED_COLUMNS.map(([key, , width]) => h('col', { key, style: width ? { width } : undefined }))),
            h('thead', null, h('tr', null, LISTED_COLUMNS.map(([key, label]) => h('th', {
              key, scope: 'col', className: key === 'ops' ? 'gme-col-ops' : undefined,
            }, label)))),
            h('tbody', null, list.map(item => h('tr', {
              key: item.id,
              onClick: () => onOpen(item.id),
              title: '查看详情',
            },
              h('td', null, h(ListingProduct, { item, onOpen })),
              h('td', { className: 'gme-muted', title: item.shop ? item.shop.name : undefined }, item.shop ? item.shop.name : '—'),
              h('td', { className: 'gme-muted', title: item.subject ? `${item.subject.name} / ${item.subject.parent_name}` : undefined }, item.subject ? item.subject.name : '—'),
              h('td', { title: item.vendor_codes.join('\n') }, item.nm_ids.length ? h(NmLinks, { ids: item.nm_ids }) : '—'),
              h('td', { className: 'gme-num' }, money(item.currency, item.price)),
              h('td', { className: 'gme-num' }, item.stock),
              h('td', { className: 'gme-time gme-muted' }, formatTime(item.listed_at)))))))
      }

      return h('div', null,
        h('div', { className: 'gme-view-head' },
          h('h2', { className: 'gme-view-title' }, '在售')),
        h('section', { className: 'gme-panel', 'aria-label': '在售列表' },
          h('div', { className: 'gme-toolbar wrap' },
            h('label', { className: 'gme-search' },
              SearchIcon(15),
              h('input', {
                className: 'gme-input', type: 'search', value: query, placeholder: '搜索标题、货号或 WB 商品号',
                'aria-label': '搜索在售商品', onChange: (e) => setQuery(e.target.value),
              })),
            h('span', { className: 'gme-toolbar-meta' }, items ? `共 ${list.length} 个` : ''),
            h('button', {
              type: 'button', className: 'gme-icon-btn', 'aria-label': '刷新', title: '刷新',
              onClick: () => load(), disabled: loading,
            }, RefreshIcon(16))),
          items && loadError && h('p', { className: 'gme-alert', role: 'alert' }, loadError),
          content))
    }

    /* ---------- 单个商品核对 ---------- */
    function variantDraft(v) {
      return {
        key: v.key, name: v.name,
        vendor_code: v.overrides.vendor_code ? v.vendor_code : '',
        price: v.overrides.price ? toInput(v.price) : '',
        discount: v.overrides.discount ? toInput(v.discount) : '',
        stock: v.overrides.stock ? toInput(v.stock) : '',
        charcs: { ...v.charcs },
      }
    }

    function mergePending(a, b) {
      const out = { ...a, ...b }
      if (a.variants || b.variants) {
        out.variants = { ...(a.variants || {}) }
        Object.entries(b.variants || {}).forEach(([key, patch]) => { out.variants[key] = { ...out.variants[key], ...patch } })
      }
      return out
    }

    const parsePrice = (text) => (text.trim() === '' ? null : Number(text) > 0 ? Number(text) : undefined)
    const parseIntIn = (min, max) => (text) => {
      if (text.trim() === '') return null
      const n = Number(text)
      return Number.isInteger(n) && n >= min && n <= max ? n : undefined
    }
    const VARIANT_PARSERS = {
      vendor_code: (text) => (text.trim() === '' ? null : text.trim()),
      price: parsePrice,
      discount: parseIntIn(0, 95),
      stock: parseIntIn(0, 100000),
    }

    function SubjectSearch({ shopId, disabled, current, onPick }) {
      const [query, setQuery] = useState('')
      const [result, setResult] = useState({ items: [], total: 0 })
      const [state, setState] = useState({ busy: false, error: '' })
      useEffect(() => {
        const q = query.trim()
        if (!q) {
          setResult({ items: [], total: 0 })
          setState({ busy: false, error: '' })
          return undefined
        }
        let alive = true
        const timer = setTimeout(async () => {
          setState({ busy: true, error: '' })
          try {
            const params = new URLSearchParams({ q, limit: '30' })
            if (shopId) params.set('shop', shopId)
            const data = await api('/api/wb/subjects?' + params)
            if (alive) {
              setResult(data)
              setState({ busy: false, error: '' })
            }
          } catch (err) {
            if (alive) setState({ busy: false, error: err.message })
          }
        }, 300)
        return () => { alive = false; clearTimeout(timer) }
      }, [query, shopId])

      return h('div', { className: 'gme-field' },
        h('label', { className: 'gme-search' },
          SearchIcon(15),
          h('input', {
            className: 'gme-input', type: 'search', value: query, disabled,
            placeholder: '手动搜 WB 类目（俄文，如 Чехлы、Органайзеры）', 'aria-label': '搜索 WB 类目',
            onChange: (e) => setQuery(e.target.value),
          })),
        state.busy && h('p', { className: 'gme-hint' }, '搜索中…（第一次要从 WB 下载类目表，稍等几秒）'),
        state.error && h('p', { className: 'gme-error' }, state.error),
        !state.busy && query.trim() && !state.error && !result.items.length && h('p', { className: 'gme-hint' }, '没搜到，换个俄文词试试'),
        result.items.length > 0 && h('div', { className: 'gme-subject-results', role: 'list' },
          result.items.map(item => h('button', {
            key: item.id, type: 'button', role: 'listitem', disabled,
            className: current && current.id === item.id ? 'on' : undefined,
            onClick: () => { onPick({ id: item.id, name: item.name, parent_name: item.parent_name }); setQuery('') },
          }, h('span', null, item.name), h('span', { className: 'gme-muted' }, item.parent_name))),
          result.total > result.items.length && h('p', { className: 'gme-hint gme-subject-more' }, `共 ${result.total} 个，只显示前 ${result.items.length} 个，换个更准的词`)))
    }

    // WB 类目特征的中文名（按俄文名小写、去掉括号里的单位查）
    const CHARC_ZH = {
      'модель': '型号', 'бренд': '品牌', 'артикул производителя': '厂家型号', 'артикул ozon': 'Ozon 货号', 'баркод': '条码',
      'страна производства': '产地国', 'ставка ндс': '增值税率', 'комплектация': '包装清单', 'комплект': '套装组成',
      'питание': '供电方式', 'тип питания': '供电类型', 'типоразмер элемента питания': '电池型号', 'тип батареек': '电池类型',
      'батарейки в комплекте': '是否附带电池', 'наличие батареек в комплекте': '是否附带电池', 'тип аккумулятора': '电池类型',
      'емкость аккумулятора': '电池容量', 'время работы': '续航时间', 'время зарядки': '充电时间', 'хрупкость': '是否易碎',
      'вес товара без упаковки': '净重（不含包装）', 'вес товара с упаковкой': '毛重（含包装）', 'вес с упаковкой': '毛重（含包装）',
      'вес без упаковки': '净重（不含包装）', 'вес': '重量', 'вес товара': '商品重量',
      'длина предмета': '商品长度', 'ширина предмета': '商品宽度', 'высота предмета': '商品高度', 'глубина предмета': '商品深度',
      'длина упаковки': '包装长度', 'ширина упаковки': '包装宽度', 'высота упаковки': '包装高度',
      'длина': '长度', 'ширина': '宽度', 'высота': '高度', 'глубина': '深度', 'толщина': '厚度', 'диаметр': '直径',
      'размер': '尺寸', 'размеры': '尺寸', 'объем': '容量', 'объём': '容量', 'плотность': '密度',
      'напряжение': '电压', 'максимальное напряжение': '最大电压', 'сила тока': '电流', 'мощность': '功率', 'частота': '频率',
      'рабочая температура': '工作温度', 'длина кабеля': '线长', 'длина провода': '线长',
      'икпу': '乌兹别克税号（ИКПУ）', 'код упаковки': '乌兹别克包装代码', 'ntin': '国家商品编码（NTIN）', 'окпд 2': '俄罗斯产品分类码（ОКПД2）',
      'окпд2': '俄罗斯产品分类码（ОКПД2）', 'тнвэд': 'HS 编码', 'код тн вэд': 'HS 编码',
      'цвет': '颜色', 'основной цвет': '主色', 'пол': '性别', 'сезон': '季节', 'возраст': '适用年龄', 'возрастная группа': '年龄段',
      'возрастные ограничения': '年龄限制', 'рост': '身高',
      'материал': '材质', 'материал изделия': '材质', 'материал корпуса': '外壳材质', 'материал верха': '鞋面材质',
      'материал подошвы': '鞋底材质', 'материал подкладки': '内衬材质', 'состав': '成分', 'фактура материала': '材质纹理',
      'назначение': '用途', 'сфера применения': '应用领域', 'область применения': '应用领域', 'тип': '类型', 'вид': '种类',
      'тип товара': '商品类型', 'тип инструмента': '工具类型', 'особенности': '特点', 'особенности модели': '款式特点',
      'форма': '形状', 'рисунок': '图案', 'стиль': '风格', 'декоративные элементы': '装饰元素',
      'гарантийный срок': '保修期', 'срок годности': '保质期', 'срок службы': '使用寿命',
      'количество предметов в упаковке': '每包件数', 'количество в упаковке': '每包数量', 'количество': '数量',
      'упаковка': '包装', 'вид упаковки': '包装方式', 'тип упаковки': '包装类型',
      'тип крепления': '安装方式', 'способ крепления': '安装方式', 'тип подключения': '连接方式', 'интерфейсы': '接口',
      'разъемы': '接口', 'тип разъема': '接口类型', 'беспроводная связь': '无线连接', 'дисплей': '显示屏', 'тип дисплея': '显示屏类型',
      'диагональ экрана': '屏幕尺寸', 'подсветка': '背光', 'водонепроницаемость': '防水', 'степень защиты': '防护等级',
      'совместимость': '兼容性', 'совместимые модели': '兼容型号', 'модель устройства': '适配设备型号', 'количество режимов': '模式数量',
      'диапазон измерений': '测量范围', 'точность измерения': '测量精度', 'единица измерения': '计量单位',
      'максимальная нагрузка': '最大承重', 'управление': '控制方式', 'уход за вещами': '洗涤保养', 'покрой': '版型',
      'тип застежки': '闭合方式', 'застежка': '扣合方式', 'длина рукава': '袖长', 'вырез горловины': '领口样式',
      'ключевые слова': '关键词', 'номер декларации соответствия': '符合性声明编号', 'номер сертификата соответствия': '合格证编号',
      'дата регистрации сертификата/декларации': '证书/声明登记日期', 'дата окончания действия сертификата/декларации': '证书/声明到期日期',
    }

    function charcZh(name) {
      const key = String(name || '').toLowerCase().replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim()
      return CHARC_ZH[key] || ''
    }

    function CharcField({ charc, value, dict, disabled, onChange, tnved }) {
      const hsCodes = tnved && tnved.length ? tnved : null
      const picked = hsCodes ? hsCodes.find(t => t.code === String(value || '').trim()) : null
      const issue = hsCodes && !String(value || '').trim()
        ? '必填，WB 没有 ТН ВЭД 会拒卡'
        : picked && picked.kiz ? '这个编码要贴诚实标志（Честный знак），跨境货过不了审核，换一个' : charcIssue(charc, value, dict)
      const notes = [hsCodes ? 'HS 编码' : charcZh(charc.name), charc.unit, charc.type === 4 ? '数字' : '', charc.max > 1 ? `最多 ${charc.max} 个，用 ; 隔开` : ''].filter(Boolean)
      return h('label', { className: 'gme-charc' },
        h('span', { className: 'gme-charc-label' },
          (charc.required || hsCodes) && h('span', { className: 'gme-req' }, '*'),
          h('span', null, charc.name),
          notes.length > 0 && h('small', null, notes.join(' · '))),
        h('input', {
          className: 'gme-input', value: value || '', disabled, list: dict && dict.length ? `gme-dict-${charc.dict}` : undefined,
          inputMode: charc.type === 4 ? 'decimal' : undefined, 'aria-invalid': issue ? true : undefined,
          onChange: (e) => onChange(e.target.value),
          onBlur: () => {
            if (!dict || !value) return
            const canon = canonValues(value, dict)
            if (canon !== value) onChange(canon)
          },
        }),
        issue
          ? h('span', { className: 'gme-charc-err' }, issue)
          : picked && picked.description && h('span', { className: 'gme-hint', title: picked.description }, picked.description))
    }

    function aiRouteOf(settings) {
      return settings && settings.llm && settings.llm.provider && settings.llm.model ? settings.llm : null
    }

    /**
     * AI 填类目特征：ТН ВЭД 单独从类目允许的编码里挑（带编码说明，避开要贴诚实标志的），其余一次填完。
     * 只填空着的项；common 是共用特征，variants 是每个规格的可变特征（与 skus 同序）。
     */
    async function aiFillCharcs({ facts, subject, skus, schema, common, variants, route }) {
      const dictOf = (c) => (c.dict ? schema.dicts[c.dict] : null)
      const isEmpty = (value) => !String(value || '').trim()
      const tnvedCharc = schema.charcs.find(c => c.dict === 'tnved')
      const others = schema.charcs.filter(c => c !== tnvedCharc && c.dict !== 'colors')
      const nextCommon = { ...common }
      const nextVariants = variants.map(values => ({ ...values }))
      const needs = (c) => (c.variable ? nextVariants.some(values => isEmpty(values[c.id])) : isEmpty(nextCommon[c.id]))
      const subjectName = `${subject.name} / ${subject.parent_name}`
      let filled = 0
      let tnved = null

      if (others.some(needs)) {
        const result = await runAi('wb_charcs', {
          ...facts, subject_name: subjectName, skus,
          charcs: others.map(c => {
            const dict = dictOf(c)
            return {
              id: c.id, name: c.name, required: c.required, number: c.type === 4, max: c.max, unit: c.unit,
              variable: c.variable, options: dict && dict.length <= 400 ? dict : null,
            }
          }),
        }, route)
        const byId = new Map(others.map(c => [String(c.id), c]))
        const norm = (charcId, value) => canonValues(value, dictOf(byId.get(charcId)))
        Object.entries(result.common || {}).forEach(([charcId, value]) => {
          const charc = byId.get(charcId)
          if (!charc || charc.variable || !isEmpty(nextCommon[charcId])) return
          nextCommon[charcId] = norm(charcId, value)
          filled += 1
        })
        nextVariants.forEach((values, index) => {
          const own = ((result.variants || []).find(item => item.index === index) || {}).values || {}
          others.filter(c => c.variable).forEach(c => {
            const charcId = String(c.id)
            const value = own[charcId] || (result.common || {})[charcId]
            if (!value || !isEmpty(values[charcId])) return
            values[charcId] = norm(charcId, value)
            filled += 1
          })
        })
      }

      if (tnvedCharc && needs(tnvedCharc) && schema.tnved && schema.tnved.length) {
        tnved = await runAi('wb_tnved', { ...facts, subject_name: subjectName, codes: schema.tnved }, route)
        const charcId = String(tnvedCharc.id)
        if (tnvedCharc.variable) {
          nextVariants.forEach(values => {
            if (!isEmpty(values[charcId])) return
            values[charcId] = tnved.code
            filled += 1
          })
        } else {
          nextCommon[charcId] = tnved.code
          filled += 1
        }
      }
      return { common: nextCommon, variants: nextVariants, filled, tnved }
    }

    /** 上品「AI 一键填写」：标题超长或描述超长就改写，没类目就选最合适的，再填特征和 ТН ВЭД；已填的不动。 */
    async function autoPrepareListing(id, { route, brandWords, report }) {
      let detail = await api(`/api/listings/${id}`)
      if (!detail.editable || detail.card_locked) return { detail, filled: 0 }
      if (!detail.facts) throw new Error('采集记录已删除')
      if (!detail.shop) throw new Error(detail.shops.length ? '有多个店铺，先在核对页选店铺' : '先在店铺页绑定 WB 店铺')
      const shopQuery = `shop=${detail.shop.id}`
      const words = brandWordsOf({ attributes: detail.facts.attributes }, { brand_words: brandWords })
      const patch = {}

      let title = detail.card.title
      if (!title.trim() || title.length > TITLE_MAX) {
        report('改写标题')
        const next = (await runAi('title_ru', { ...detail.facts, current: title, brand_words: words }, route)).text
        if (next) title = patch.title = next
      }
      let description = detail.card.description
      if (!description.trim() || description.length > DESC_MAX) {
        report('改写描述')
        const next = (await runAi('description_ru', { ...detail.facts, current: description, brand_words: words }, route)).text
        if (next) description = patch.description = next
      }
      const facts = { ...detail.facts, title_ru: title, description_ru: description }

      let subject = detail.subject
      if (!subject) {
        report('选 WB 类目')
        const parents = await api(`/api/wb/parents?${shopQuery}`)
        const picked = await runAi('wb_parents', { ...facts, parents: parents.items }, route)
        const params = new URLSearchParams({ limit: '1200', hint: title, shop: detail.shop.id })
        if (picked.ids && picked.ids.length) params.set('parents', picked.ids.join(','))
        const candidates = await api('/api/wb/subjects?' + params)
        if (!candidates.items.length) throw new Error('没找到候选类目，去核对页手动搜')
        const result = await runAi('wb_subject', { ...facts, subjects: candidates.items }, route)
        if (!result.items.length) throw new Error('AI 没选出类目，去核对页手动选')
        const best = result.items[0]
        subject = { id: best.id, name: best.name, parent_name: best.parent_name }
        patch.suggestions = result.items
        patch.subject = subject
      }
      if (Object.keys(patch).length) detail = await api(`/api/listings/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })

      report('读取类目特征')
      const schema = await api(`/api/wb/charcs/${subject.id}?${shopQuery}`)
      report('填写特征和 ТН ВЭД')
      const result = await aiFillCharcs({
        facts, subject, schema, route,
        skus: detail.variants.map(v => ({ name: v.name })),
        common: detail.charcs,
        variants: detail.variants.map(v => v.charcs),
      })
      detail = result.filled
        ? await api(`/api/listings/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ charcs: result.common, variants: detail.variants.map((v, i) => ({ key: v.key, charcs: result.variants[i] })) }),
          })
        : await api(`/api/listings/${id}`)
      return { detail, filled: result.filled, tnved: result.tnved }
    }

    function ListingWorkspace({ id, backLabel, onBack, openOverlay, closeOverlay, onGoStore }) {
      const [data, setData] = useState(null)
      const [loadError, setLoadError] = useState('')
      const [settings, setSettings] = useState(null)
      const [card, setCard] = useState({ title: '', description: '', brand: '' })
      const [charcs, setCharcs] = useState({})
      const [variants, setVariants] = useState([])
      const [schema, setSchema] = useState({ subjectId: null, loading: false, error: '', charcs: [], dicts: {}, tnved: [] })
      const [save, setSave] = useState({ state: 'saved', error: '' })
      const [notice, setNotice] = useState(null)
      const [busy, setBusy] = useState('')
      const [showAll, setShowAll] = useState(false)
      const [ai, setAi] = useState({ loading: true, available: false, models: [], default: null, error: '' })
      const pendingRef = useRef({})
      const timerRef = useRef(null)
      const savingRef = useRef(null)
      const rootRef = useRef(null)

      const adopt = useCallback((detail, full) => {
        setData(detail)
        if (full) {
          setCard({ ...detail.card })
          setCharcs({ ...detail.charcs })
          setVariants(detail.variants.map(variantDraft))
          return
        }
        // 加工页增删了规格时按服务端重建，否则保留正在输入的内容
        setVariants(prev => (prev.map(v => v.key).join('\u0000') === detail.variants.map(v => v.key).join('\u0000')
          ? prev : detail.variants.map(variantDraft)))
      }, [])

      useEffect(() => {
        let alive = true
        Promise.all([api(`/api/listings/${id}`), api('/api/settings/process')]).then(([detail, s]) => {
          if (!alive) return
          adopt(detail, true)
          setSettings(s)
        }).catch(err => { if (alive) setLoadError(err.message) })
        return () => { alive = false }
      }, [id, adopt])

      useEffect(() => {
        let alive = true
        hostJson(AI_ROUTE, {}, 'AI 路由还没加载：请完全退出 DSH 再重新打开').then(body => {
          if (alive) setAi({ loading: false, available: body.available !== false, models: body.models || [], default: body.default, error: body.available === false ? '当前 DSH 没有可用的模型服务' : '' })
        }).catch(err => { if (alive) setAi({ loading: false, available: false, models: [], default: null, error: err.message }) })
        return () => { alive = false }
      }, [])

      useEffect(() => {
        const main = rootRef.current && rootRef.current.closest('.gme-main')
        if (main) main.scrollTop = 0
      }, [])

      const flush = useCallback(async () => {
        clearTimeout(timerRef.current)
        if (savingRef.current) await savingRef.current.catch(() => {})
        const pending = pendingRef.current
        if (!Object.keys(pending).length) return true
        pendingRef.current = {}
        const body = { ...pending }
        if (pending.variants) body.variants = Object.values(pending.variants)
        setSave({ state: 'saving', error: '' })
        const run = api(`/api/listings/${id}`, { method: 'PATCH', body: JSON.stringify(body) })
        savingRef.current = run
        try {
          adopt(await run, false)
          setSave({ state: Object.keys(pendingRef.current).length ? 'dirty' : 'saved', error: '' })
          return true
        } catch (err) {
          pendingRef.current = mergePending(pending, pendingRef.current)
          setSave({ state: 'error', error: err.message })
          return false
        } finally {
          savingRef.current = null
        }
      }, [id, adopt])

      const queue = useCallback((patch) => {
        pendingRef.current = mergePending(pendingRef.current, patch)
        setSave({ state: 'dirty', error: '' })
        clearTimeout(timerRef.current)
        timerRef.current = setTimeout(() => { flush() }, 700)
      }, [flush])

      useEffect(() => () => {
        clearTimeout(timerRef.current)
        const pending = pendingRef.current
        if (!Object.keys(pending).length) return
        const body = { ...pending }
        if (pending.variants) body.variants = Object.values(pending.variants)
        api(`/api/listings/${id}`, { method: 'PATCH', body: JSON.stringify(body) }).catch(() => {})
      }, [id])

      const subjectId = data && data.subject ? data.subject.id : null
      const shopId = data && data.shop ? data.shop.id : ''
      const loadSchema = useCallback(async () => {
        if (!subjectId) {
          setSchema({ subjectId: null, loading: false, error: '', charcs: [], dicts: {}, tnved: [] })
          return
        }
        setSchema(prev => ({ ...prev, subjectId, loading: true, error: '' }))
        try {
          const result = await api(`/api/wb/charcs/${subjectId}` + (shopId ? `?shop=${shopId}` : ''))
          setSchema({ subjectId, loading: false, error: '', charcs: result.charcs, dicts: result.dicts, tnved: result.tnved || [] })
          // 特征表进了缓存，重新取一次检查清单
          api(`/api/listings/${id}`).then(detail => adopt(detail, false)).catch(() => {})
        } catch (err) {
          setSchema({ subjectId, loading: false, error: err.message, charcs: [], dicts: {}, tnved: [] })
        }
      }, [id, subjectId, shopId, adopt])
      useEffect(() => { loadSchema() }, [loadSchema])

      const running = Boolean(data && BUSY_STAGES.includes(data.status))
      useEffect(() => {
        if (!running) return undefined
        const timer = setInterval(() => { api(`/api/listings/${id}`).then(detail => adopt(detail, false)).catch(() => {}) }, LISTING_POLL_MS)
        return () => clearInterval(timer)
      }, [running, id, adopt])

      const back = async () => {
        await flush()
        onBack()
      }

      if (!data || !settings) {
        return h('div', { ref: rootRef, className: 'gme-ws' },
          h('div', null, h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onBack }, ChevronLeftIcon(16), backLabel)),
          loadError ? h('p', { className: 'gme-alert', role: 'alert' }, loadError) : h('p', { className: 'gme-hint' }, '加载中…'))
      }

      const editable = data.editable
      const textLocked = !editable || data.card_locked
      const sign = CURRENCY_SIGN[data.currency] || ''
      const aiRoute = aiRouteOf(settings)
      const aiReady = ai.available && !ai.error && Boolean(data.facts)
      const meta = LISTING_STAGE[data.stage] || LISTING_STAGE.review
      const serverVariant = (key) => data.variants.find(v => v.key === key) || {}
      const dictOf = (charc) => (charc.dict ? schema.dicts[charc.dict] : null)
      const commonCharcs = schema.charcs.filter(c => !c.variable)
      const variableCharcs = schema.charcs.filter(c => c.variable)
      const rank = (c) => (c.required || (c.dict === 'tnved' && schema.tnved.length) ? 0 : c.popular ? 1 : 2)
      const sortedCharcs = [...commonCharcs].sort((a, b) => rank(a) - rank(b))
      const primaryCharcs = sortedCharcs.filter(c => rank(c) < 2 || String(charcs[c.id] || '').trim())
      const restCharcs = sortedCharcs.filter(c => !primaryCharcs.includes(c))

      const changeAiRoute = async (route) => {
        try {
          setSettings(await api('/api/settings/process', { method: 'PUT', body: JSON.stringify({ llm: route || { provider: '', model: '' } }) }))
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        }
      }

      const changeShop = async (value) => {
        queue({ shop_id: value || null })
        if (!(await flush())) return
        try {
          adopt(await api(`/api/listings/${id}`), true)
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        }
      }

      const pickSubject = (subject) => {
        if (data.subject && data.subject.id === subject.id) return
        const pending = { ...pendingRef.current }
        delete pending.charcs
        if (pending.variants) {
          pending.variants = Object.fromEntries(Object.entries(pending.variants).map(([key, patch]) => {
            const { charcs: _drop, ...rest } = patch
            return [key, rest]
          }))
        }
        pendingRef.current = pending
        setCharcs({})
        setVariants(prev => prev.map(v => ({ ...v, charcs: {} })))
        setShowAll(false)
        queue({ subject })
        flush()
      }

      const recommendSubject = async () => {
        setBusy('subject')
        setNotice(null)
        try {
          const facts = { ...data.facts, title_ru: card.title }
          const shopQuery = shopId ? `?shop=${shopId}` : ''
          const parents = await api('/api/wb/parents' + shopQuery)
          const picked = await runAi('wb_parents', { ...facts, parents: parents.items }, aiRoute)
          const params = new URLSearchParams({ limit: '1200', hint: card.title })
          if (shopId) params.set('shop', shopId)
          if (picked.ids && picked.ids.length) params.set('parents', picked.ids.join(','))
          const candidates = await api('/api/wb/subjects?' + params)
          if (!candidates.items.length) throw new Error('没找到候选类目，用下面的搜索手动选')
          const result = await runAi('wb_subject', { ...facts, subjects: candidates.items }, aiRoute)
          if (!result.items.length) throw new Error('AI 没给出类目，重试一次或用下面的搜索')
          queue({ suggestions: result.items })
          await flush()
          setNotice({ tone: 'ok', text: '点一个类目确认。' })
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        } finally {
          setBusy('')
        }
      }

      const setCommon = (charcId, value) => setCharcs(prev => {
        const next = { ...prev, [charcId]: value }
        queue({ charcs: next })
        return next
      })

      const setVariantCharc = (key, charcId, value) => setVariants(prev => prev.map(v => {
        if (v.key !== key) return v
        const next = { ...v.charcs, [charcId]: value }
        queue({ variants: { [key]: { key, charcs: next } } })
        return { ...v, charcs: next }
      }))

      const setVariantField = (key, field, text) => {
        setVariants(prev => prev.map(v => (v.key === key ? { ...v, [field]: text } : v)))
        const value = VARIANT_PARSERS[field](text)
        if (value !== undefined) queue({ variants: { [key]: { key, [field]: value } } })
      }

      const updateCard = (field, value) => {
        setCard(prev => ({ ...prev, [field]: value }))
        queue({ [field]: value })
      }
      const resetCard = async (field) => {
        if (!(await flush())) return
        try {
          const detail = await api(`/api/listings/${id}`, { method: 'PATCH', body: JSON.stringify({ [field]: null }) })
          adopt(detail, false)
          setCard(prev => ({ ...prev, [field]: detail.card[field] }))
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        }
      }

      const fillCharcs = async () => {
        setBusy('charcs')
        setNotice(null)
        try {
          const result = await aiFillCharcs({
            facts: { ...data.facts, title_ru: card.title, description_ru: card.description },
            subject: data.subject, schema, route: aiRoute,
            skus: variants.map(v => ({ name: v.name })),
            common: charcs,
            variants: variants.map(v => v.charcs),
          })
          const nextVariants = variants.map((v, index) => ({ ...v, charcs: result.variants[index] }))
          setCharcs(result.common)
          setVariants(nextVariants)
          queue({ charcs: result.common, variants: Object.fromEntries(nextVariants.map(v => [v.key, { key: v.key, charcs: v.charcs }])) })
          const tnvedNote = result.tnved ? `ТН ВЭД 选了 ${result.tnved.code}${result.tnved.reason ? `（${result.tnved.reason}）` : ''}。` : ''
          setNotice(result.filled
            ? { tone: 'ok', text: `AI 填了 ${result.filled} 项（已经填过的没动），红框的请核对。${tnvedNote}` }
            : { tone: 'info', text: 'AI 没有新填的项。已经填过的不会覆盖，想让 AI 重填就先把那项清空。' })
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        } finally {
          setBusy('')
        }
      }

      const autoFill = async () => {
        setBusy('auto')
        setNotice(null)
        try {
          if (!(await flush())) throw new Error('有改动没保存成功，先处理保存错误')
          const result = await autoPrepareListing(id, {
            route: aiRoute, brandWords: settings.brand_words,
            report: (step) => setNotice({ tone: 'info', text: `AI 一键填写：${step}…` }),
          })
          adopt(result.detail, true)
          const left = result.detail.problems
          setNotice(left.length
            ? { tone: 'info', text: `AI 填完了，还差：${left.join('；')}` }
            : { tone: 'ok', text: '都填好了，看一眼类目和特征就可以提交。' })
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        } finally {
          setBusy('')
        }
      }

      const submit = () => openOverlay(h(ConfirmDialog, {
        title: data.status === 'failed' ? '重新提交' : '提交上架',
        tone: 'primary',
        confirmLabel: '提交',
        message: data.card_locked
          ? '卡片已经建好，这次只补做没成功的步骤（传图、价格、库存），价格会重新设置并核对。'
          : '会在 WB 建卡、传图，等 WB 生成商品后（最长约 30 分钟）自动设置价格和 FBS 库存，再读回核对价格和折扣确实生效了才算上架。卡片建好后，类目、特征和标题只能去 WB 后台改。',
        onCancel: closeOverlay,
        onConfirm: async () => {
          if (!(await flush())) throw new Error('有改动没保存成功，先处理保存错误')
          const detail = await api(`/api/listings/${id}/submit`, { method: 'POST' })
          closeOverlay()
          adopt(detail, false)
          setNotice({ tone: 'ok', text: '已提交，后台会一步步推进，这里会自动刷新进度。' })
        },
      }))

      const resubmit = () => openOverlay(h(ConfirmDialog, {
        title: '重新提交',
        tone: 'primary',
        confirmLabel: '重新提交',
        message: '卡片不会重建，只会重新上传套图、设置价格和库存。如果在加工页改过套图或定价，这次会更新到 WB。',
        onCancel: closeOverlay,
        onConfirm: async () => {
          const detail = await api(`/api/listings/${id}/resubmit`, { method: 'POST' })
          closeOverlay()
          adopt(detail, false)
          setNotice({ tone: 'ok', text: '已重新提交，会更新图片和价格。' })
        },
      }))

      const saveText = save.state === 'saving' ? '保存中…' : save.state === 'dirty' ? '有改动，稍后自动保存' : save.state === 'error' ? `保存失败：${save.error}` : '已自动保存'
      const cover = data.images[0] ? data.images[0].src : data.cover
      const shop = data.shops.find(s => s.id === (data.shop ? data.shop.id : ''))
      const firstOpen = data.steps.findIndex(s => s.state !== 'done')

      const shopCard = h('section', { className: 'gme-card', 'aria-labelledby': 'gme-lw-shop' },
        h('div', { className: 'gme-card-head' }, h('h3', { className: 'gme-card-title', id: 'gme-lw-shop' }, '店铺')),
        !data.shops.length
          ? h('div', { className: 'gme-inline' },
              h('p', { className: 'gme-alert' }, '还没有绑定 WB 店铺。'),
              h('button', { type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: onGoStore }, '去店铺页'))
          : h(React.Fragment, null,
              h('div', { className: 'gme-inline' },
                h('select', {
                  className: 'gme-select sm', value: data.shop ? data.shop.id : '', disabled: textLocked,
                  'aria-label': '上架到哪个店铺', 'aria-invalid': data.shop ? undefined : true,
                  onChange: (e) => changeShop(e.target.value),
                },
                  !data.shop && h('option', { value: '' }, '选择店铺'),
                  data.shops.map(s => h('option', { key: s.id, value: s.id }, `${s.name}（${s.currency}）`))),
                shop && h('span', { className: 'gme-hint' },
                  `默认折扣 ${shop.listing.discount_percent}% · 库存 ${shop.listing.stock} · 品牌 ${shop.listing.brand || '不填'} · `,
                  shop.listing.warehouse_id
                    ? `仓库 ${shop.listing.warehouse_name || shop.listing.warehouse_id}`
                    : h('span', { className: 'gme-bad' }, '还没选 FBS 仓库')),
                h('button', { type: 'button', className: 'gme-link-btn', onClick: onGoStore }, '改店铺上架设置'))))

      const suggestions = data.suggestions || []
      const subjectCard = h('section', { className: 'gme-card', 'aria-labelledby': 'gme-lw-subject' },
        h('div', { className: 'gme-card-head' },
          h('h3', { className: 'gme-card-title', id: 'gme-lw-subject' }, h('span', { className: 'gme-req' }, '*'), 'WB 类目'),
          data.subject
            ? h('span', { className: 'gme-hint' }, `已选：${data.subject.name} / ${data.subject.parent_name}`)
            : h('span', { className: 'gme-hint gme-bad' }, '还没选'),
          h('div', { className: 'gme-field-tools' },
            h(ModelPicker, { ai, value: aiRoute, onChange: changeAiRoute }),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: recommendSubject,
              disabled: textLocked || !aiReady || busy !== '' || !data.shops.length,
              title: data.shops.length ? undefined : '先绑定 WB 店铺',
            }, busy === 'subject' ? 'AI 挑选中…' : suggestions.length ? 'AI 重新推荐' : 'AI 推荐类目'))),
        suggestions.length > 0 && h('div', { className: 'gme-picks' }, suggestions.map(item => h('button', {
          key: item.id, type: 'button', disabled: textLocked,
          className: 'gme-pick' + (data.subject && data.subject.id === item.id ? ' on' : ''),
          'aria-pressed': Boolean(data.subject && data.subject.id === item.id),
          onClick: () => pickSubject({ id: item.id, name: item.name, parent_name: item.parent_name }),
        },
          h('span', { className: 'gme-pick-name' }, item.name),
          h('span', { className: 'gme-pick-sub' }, item.parent_name),
          item.reason && h('span', { className: 'gme-pick-reason' }, item.reason)))),
        !textLocked && data.shops.length > 0 && h(SubjectSearch, { shopId, disabled: textLocked, current: data.subject, onPick: pickSubject }),
        h('p', { className: 'gme-hint' }, data.subject
          ? '类目决定买家怎么搜到这个商品，也决定下面要填哪些特征。换类目会清空已填的特征。'
          : '类目决定买家怎么搜到这个商品。选好类目后，下面会出现「类目特征」，HS 编码（ТН ВЭД）就在里面。'))

      const charcCard = data.subject && h('section', { className: 'gme-card', 'aria-labelledby': 'gme-lw-charcs' },
        h('div', { className: 'gme-card-head' },
          h('h3', { className: 'gme-card-title', id: 'gme-lw-charcs' }, '类目特征'),
          schema.charcs.length > 0 && h('span', { className: 'gme-hint' }, `必填 ${schema.charcs.filter(c => c.required).length} 项 · 共 ${schema.charcs.length} 项`),
          h('div', { className: 'gme-field-tools' },
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: fillCharcs,
              disabled: textLocked || !aiReady || busy !== '' || schema.loading || !schema.charcs.length,
            }, busy === 'charcs' ? 'AI 填写中…' : 'AI 填写特征'))),
        schema.loading && h('p', { className: 'gme-hint' }, '正在读取这个类目的特征…'),
        schema.error && h('div', { className: 'gme-inline' },
          h('p', { className: 'gme-alert' }, schema.error),
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: loadSchema }, '重试')),
        !schema.loading && !schema.error && h(React.Fragment, null,
          h('div', { className: 'gme-charcs' }, (showAll ? [...primaryCharcs, ...restCharcs] : primaryCharcs).map(c => h(CharcField, {
            key: c.id, charc: c, value: charcs[c.id], dict: dictOf(c), disabled: textLocked,
            tnved: c.dict === 'tnved' ? schema.tnved : null,
            onChange: (value) => setCommon(String(c.id), value),
          }))),
          restCharcs.length > 0 && h('button', { type: 'button', className: 'gme-link-btn gme-self-start', onClick: () => setShowAll(v => !v) },
            showAll ? '收起选填项' : `展开其余 ${restCharcs.length} 个选填项`),
          variableCharcs.length > 0 && h('p', { className: 'gme-hint' },
            `${variableCharcs.map(c => c.name).join('、')} 每个规格分别填，在下面的规格表里。`),
          h('p', { className: 'gme-hint' }, 'AI 根据 1688 属性和俄文文案填写，只填空着的项。多个值用 ; 隔开；带下拉提示的只能用 WB 字典里的值。')),
        Object.entries(schema.dicts).map(([kind, list]) => {
          const notes = kind === 'tnved' ? new Map(schema.tnved.map(t => [t.code, `${t.kiz ? '【要诚实标志】' : ''}${t.description}`])) : null
          return h('datalist', { key: kind, id: `gme-dict-${kind}` },
            list.slice(0, 3000).map(value => h('option', { key: value, value, label: notes ? notes.get(value) || undefined : undefined })))
        }))

      const copyCard = h('section', { className: 'gme-card', 'aria-labelledby': 'gme-lw-copy' },
        h('div', { className: 'gme-card-head' }, h('h3', { className: 'gme-card-title', id: 'gme-lw-copy' }, '卡片文案')),
        h('div', { className: 'gme-field' },
          h('div', { className: 'gme-label-row' },
            h('label', { className: 'gme-label', htmlFor: 'gme-lw-title' }, h('span', { className: 'gme-req' }, '*'), '标题'),
            data.card.overrides.title && !textLocked && h('button', { type: 'button', className: 'gme-link-btn', onClick: () => resetCard('title') }, '用加工页的标题')),
          h('input', {
            id: 'gme-lw-title', className: 'gme-input', value: card.title, disabled: textLocked,
            'aria-invalid': !card.title.trim() || card.title.length > TITLE_MAX ? true : undefined,
            onChange: (e) => updateCard('title', e.target.value),
          }),
          h('span', { className: 'gme-counter' + (card.title.length > TITLE_MAX ? ' bad' : '') }, `${card.title.length}/${TITLE_MAX}`)),
        h('div', { className: 'gme-field' },
          h('div', { className: 'gme-label-row' },
            h('label', { className: 'gme-label', htmlFor: 'gme-lw-desc' }, h('span', { className: 'gme-req' }, '*'), '描述'),
            data.card.overrides.description && !textLocked && h('button', { type: 'button', className: 'gme-link-btn', onClick: () => resetCard('description') }, '用加工页的描述')),
          h('textarea', {
            id: 'gme-lw-desc', className: 'gme-textarea', rows: 8, value: card.description, disabled: textLocked,
            'aria-invalid': !card.description.trim() || card.description.length > DESC_MAX ? true : undefined,
            onChange: (e) => updateCard('description', e.target.value),
          }),
          h('span', { className: 'gme-counter' + (card.description.length > DESC_MAX ? ' bad' : '') }, `${card.description.length}/${DESC_MAX}`)),
        h('div', { className: 'gme-field' },
          h('div', { className: 'gme-label-row' },
            h('label', { className: 'gme-label', htmlFor: 'gme-lw-brand' }, '品牌'),
            data.card.overrides.brand && !textLocked && h('button', { type: 'button', className: 'gme-link-btn', onClick: () => resetCard('brand') }, '用店铺默认品牌')),
          h('input', {
            id: 'gme-lw-brand', className: 'gme-input', value: card.brand, disabled: textLocked, maxLength: 100,
            placeholder: '不填品牌', onChange: (e) => updateCard('brand', e.target.value),
          }),
          h('p', { className: 'gme-hint' }, '默认用店铺上架设置里的品牌；品牌要先在 WB 后台登记过。')))

      const variantCols = 7 + variableCharcs.length + (data.nm_ids.length ? 1 : 0)
      const variantCard = h('section', { className: 'gme-card', 'aria-labelledby': 'gme-lw-variants' },
        h('div', { className: 'gme-card-head' },
          h('h3', { className: 'gme-card-title', id: 'gme-lw-variants' }, '规格、价格与库存'),
          h('span', { className: 'gme-hint' }, `${variants.length} 个规格${variants.length > 1 ? (variableCharcs.length ? '，合并成一张卡' : '，这个类目没有可变特征，会建成各自独立的卡') : ''}`)),
        h('div', { className: 'gme-subtable-wrap' },
          h('table', { className: 'gme-subtable edit listing', style: { minWidth: 860 + variableCharcs.length * 150 } },
            h('colgroup', null,
              h('col', { style: { width: 150 } }), h('col', { style: { width: 190 } }), h('col', { style: { width: 110 } }),
              h('col', { style: { width: 76 } }), h('col', { style: { width: 90 } }), h('col', { style: { width: 76 } }),
              h('col', { style: { width: 168 } }),
              variableCharcs.map(c => h('col', { key: c.id, style: { width: 150 } })),
              data.nm_ids.length > 0 && h('col', { style: { width: 110 } })),
            h('thead', null, h('tr', null,
              h('th', null, '规格'), h('th', null, '货号'), h('th', { className: 'num' }, `售价 ${sign}`),
              h('th', { className: 'num' }, '折扣 %'), h('th', { className: 'num' }, `原价 ${sign}`), h('th', { className: 'num' }, '库存'),
              h('th', null, '长×宽×高 cm · 重 kg'),
              variableCharcs.map(c => h('th', { key: c.id, title: charcZh(c.name) || undefined },
                c.required && h('span', { className: 'gme-req' }, '*'), c.name, charcZh(c.name) && ` ${charcZh(c.name)}`)),
              data.nm_ids.length > 0 && h('th', null, 'WB 商品号'))),
            h('tbody', null, variants.length ? variants.map(v => {
              const s = serverVariant(v.key)
              const price = v.price.trim() === '' ? s.default_price : Number(v.price)
              const discount = v.discount.trim() === '' ? data.defaults.discount_percent : Number(v.discount)
              const plan = planPrice(price, discount)
              const bad = (field) => VARIANT_PARSERS[field](v[field]) === undefined
              const dims = [s.length_cm, s.width_cm, s.height_cm]
              const dimsOk = dims.every(n => n > 0) && s.weight_kg > 0
              return h('tr', { key: v.key },
                h('td', { title: v.name }, v.name),
                h('td', null, h('input', {
                  className: 'gme-cell-input', value: v.vendor_code, disabled: textLocked, maxLength: 72,
                  placeholder: s.vendor_code || '自动生成', 'aria-label': `${v.name} 货号`,
                  onChange: (e) => setVariantField(v.key, 'vendor_code', e.target.value),
                })),
                h('td', null,
                  h('input', {
                    className: 'gme-cell-input num', value: v.price, disabled: !editable, inputMode: 'decimal',
                    placeholder: s.default_price ? String(s.default_price) : '必填', 'aria-label': `${v.name} 售价`,
                    'aria-invalid': bad('price') || !(price > 0) ? true : undefined,
                    onChange: (e) => setVariantField(v.key, 'price', e.target.value),
                  }),
                  plan && Math.abs(plan.final - price) > 0.004
                    && h('span', { className: 'gme-price-note', title: 'WB 只收整数原价，折后价会微调以与折扣对齐' },
                      `实付 ${sign}${formatNumber(plan.final)}`),
                  data.shop && data.shop.currency === 'CNY' && s.yuan_price > 0
                    && h('span', { className: 'gme-price-note muted' }, `加工 ¥${formatNumber(s.yuan_price)}`)),
                h('td', null, h('input', {
                  className: 'gme-cell-input num', value: v.discount, disabled: !editable, inputMode: 'numeric',
                  placeholder: String(data.defaults.discount_percent), 'aria-label': `${v.name} 折扣`,
                  'aria-invalid': bad('discount') ? true : undefined,
                  onChange: (e) => setVariantField(v.key, 'discount', e.target.value),
                })),
                h('td', {
                  className: 'num gme-num',
                  title: plan && plan.discount !== discount ? `${discount}% 折扣凑不出整数原价，按 ${plan.discount}% 提交，买家实付正好 ${sign}${formatNumber(plan.final)}` : undefined,
                }, plan === null ? '—' : formatNumber(plan.price),
                plan && plan.discount !== discount && h('span', { className: 'gme-price-was' }, `按 −${plan.discount}%`)),
                h('td', null, h('input', {
                  className: 'gme-cell-input num', value: v.stock, disabled: !editable, inputMode: 'numeric',
                  placeholder: String(data.defaults.stock), 'aria-label': `${v.name} 库存`,
                  'aria-invalid': bad('stock') ? true : undefined,
                  onChange: (e) => setVariantField(v.key, 'stock', e.target.value),
                })),
                h('td', { className: 'gme-num' + (dimsOk && !s.dims_issue ? '' : ' gme-bad'), title: s.dims_issue || undefined },
                  dimsOk ? `${dims.map(formatNumber).join('×')} · ${formatNumber(s.weight_kg)}` : '缺，去加工页补',
                  dimsOk && s.dims_issue && h('span', { className: 'gme-price-note bad' }, '尺寸不对，去加工页改')),
                variableCharcs.map(c => {
                  const value = v.charcs[c.id]
                  const issue = charcIssue(c, value, dictOf(c))
                  return h('td', { key: c.id, title: issue || undefined }, h('input', {
                    className: 'gme-cell-input', value: value || '', disabled: textLocked,
                    list: dictOf(c) && dictOf(c).length ? `gme-dict-${c.dict}` : undefined,
                    'aria-label': `${v.name} ${c.name}`, 'aria-invalid': issue ? true : undefined,
                    onChange: (e) => setVariantCharc(v.key, String(c.id), e.target.value),
                    onBlur: () => {
                      const dict = dictOf(c)
                      if (!dict || !value) return
                      const canon = canonValues(value, dict)
                      if (canon !== value) setVariantCharc(v.key, String(c.id), canon)
                    },
                  }))
                }),
                data.nm_ids.length > 0 && h('td', null, s.nm_id ? h(NmLinks, { ids: [s.nm_id] }) : '—'))
            }) : h('tr', null, h('td', { colSpan: variantCols, className: 'gme-muted' }, '没有规格，去加工页补'))))),
        h('p', { className: 'gme-hint' },
          data.shop && data.shop.currency === 'CNY'
            ? '跨境店售价按加工页人民币提交，WB 自己换成卢布给俄罗斯买家看。空着就用加工定价（¥）。划线原价 = 售价 ÷ (1 − 折扣)；整数原价除不尽时可能微调折扣。折扣、库存空着用店铺默认值。尺寸和重量来自加工页。'
            : `售价是买家实付的折后价（${data.currency}）。空着就用加工页定价。WB 划线原价 = 售价 ÷ (1 − 折扣)，整数原价除不尽时自动微调折扣。折扣、库存空着用店铺默认值。尺寸和重量来自加工页。`))

      const imageCard = h('section', { className: 'gme-card', 'aria-labelledby': 'gme-lw-images' },
        h('div', { className: 'gme-card-head' },
          h('h3', { className: 'gme-card-title', id: 'gme-lw-images' }, '套图'),
          h('span', { className: 'gme-hint' }, `${data.images.length} 张，按顺序上传，第一张是主图；要改去加工页`)),
        data.images.length
          ? h('div', { className: 'gme-gallery' }, data.images.map((img, i) => h('button', {
              key: img.key, type: 'button', className: 'gme-tile', 'aria-label': `预览第 ${i + 1} 张：${img.label}`,
              onClick: () => openOverlay(h(Lightbox, { src: API + img.src, caption: `${i + 1}. ${img.label}`, onClose: closeOverlay })),
            }, h('img', { src: API + img.src, alt: '', loading: 'lazy' }), h('span', { className: 'gme-tile-tag' }, `${i + 1} · ${img.label}`))))
          : h('p', { className: 'gme-gallery-empty' }, '还没有套图，去加工页生成'))

      const side = h('aside', { className: 'gme-lw-side', 'aria-label': '提交状态' },
        h('div', { className: 'gme-section' },
          h('h3', { className: 'gme-section-title' }, '提交前检查'),
          !editable
            ? h('p', { className: 'gme-hint' }, data.status === 'listed' ? '已在卖家后台开售。点商品号打开前台直链；新卡检索常要等一会儿，空页不等于失败。改过套图或价格后可以点「重新提交」更新到 WB。' : '正在提交，内容已锁定。')
            : h('ul', { className: 'gme-check-list' }, data.problems.length
              ? data.problems.map((text, i) => h('li', { key: i }, text))
              : h('li', { className: 'ok' }, '都齐了，可以提交'))),
        data.status !== 'draft' && h('div', { className: 'gme-section' },
          h('h3', { className: 'gme-section-title' }, '上架进度'),
          h('ol', { className: 'gme-track' }, data.steps.map((s, i) => h('li', {
            key: s.key,
            className: s.state === 'done' ? 'done' : s.state === 'error' ? 'error' : running && i === firstOpen ? 'now' : undefined,
          }, h('span', { className: 'gme-track-dot' }, s.state === 'done' ? '✓' : s.state === 'error' ? '!' : i + 1), s.label))),
          running && data.note && h('p', { className: 'gme-hint' }, data.note),
          data.submitted_at && h('p', { className: 'gme-hint' }, `提交于 ${formatTime(data.submitted_at)}${data.listed_at ? `，上架于 ${formatTime(data.listed_at)}` : ''}`)),
        data.nm_ids.length > 0 && h('div', { className: 'gme-section' },
          h('h3', { className: 'gme-section-title' }, 'WB 商品号'),
          h(NmLinks, { ids: data.nm_ids })))

      return h('div', { ref: rootRef, className: 'gme-ws' },
        h('header', { className: 'gme-ws-top' },
          h('button', { type: 'button', className: 'gme-icon-btn', 'aria-label': backLabel, title: backLabel, onClick: back }, ChevronLeftIcon(16)),
          cover ? h('img', { className: 'gme-thumb', src: API + cover, alt: '' }) : h('span', { className: 'gme-thumb' }, ImageIcon(18)),
          h('div', { className: 'gme-ws-title' },
            h('span', { className: 'gme-ws-name', title: data.title }, data.title),
            h('span', { className: 'gme-ws-meta' },
              h('span', { className: 'gme-status ' + meta.tone }, meta.label),
              data.source_url
                ? h('a', { href: data.source_url, target: '_blank', rel: 'noreferrer', className: 'gme-mono' }, `1688 · ${data.source_product_id}`)
                : h('span', { className: 'gme-mono' }, `1688 · ${data.source_product_id}`),
              editable && h('span', { className: 'gme-save' + (save.state === 'error' ? ' bad' : ''), role: 'status' }, saveText))),
          editable && data.problems.length > 0 && h('span', { className: 'gme-hint', title: data.problems.join('\n') }, `还差 ${data.problems.length} 项`),
          editable && !data.card_locked && h('button', {
            type: 'button', className: 'gme-btn gme-btn-ghost', onClick: autoFill,
            disabled: !aiReady || busy !== '' || !data.shop,
            title: '缺什么补什么：超长的标题和描述改写、选类目、填特征和 ТН ВЭД（HS 编码），已填的不动',
          }, busy === 'auto' ? 'AI 填写中…' : 'AI 一键填写'),
          editable && h('button', {
            type: 'button', className: 'gme-btn gme-btn-primary', onClick: submit,
            disabled: data.problems.length > 0 || save.state === 'error',
            title: data.problems.length ? `还差：${data.problems.join('、')}` : undefined,
          }, data.status === 'failed' ? '重新提交' : '提交上架'),
          data.status === 'listed' && h('button', {
            type: 'button', className: 'gme-btn gme-btn-primary', onClick: resubmit,
          }, '重新提交')),
        data.status === 'failed' && h('div', { className: 'gme-alert', role: 'alert' },
          data.error,
          data.errors.length > 0 && h('ul', { className: 'gme-missing' }, data.errors.map((text, i) => h('li', { key: i }, text)))),
        notice && h('p', { className: 'gme-alert ' + (notice.tone === 'bad' ? '' : notice.tone), role: 'status' }, notice.text),
        h('div', { className: 'gme-lw-body' },
          h('div', { className: 'gme-lw-main' }, shopCard, subjectCard, charcCard, copyCard, variantCard, imageCard),
          side))
    }

    function PendingView({ openOverlay, closeOverlay, onGoProcess, onGoStore }) {
      const [openId, setOpenId] = useState(null)
      if (openId) {
        return h(ListingWorkspace, {
          key: openId, id: openId, backLabel: '返回上品', onBack: () => setOpenId(null), openOverlay, closeOverlay, onGoStore,
        })
      }
      return h(PendingList, { onOpen: setOpenId, onGoProcess, openOverlay, closeOverlay })
    }

    function ListedView({ openOverlay, closeOverlay, onGoPending, onGoStore }) {
      const [openId, setOpenId] = useState(null)
      if (openId) {
        return h(ListingWorkspace, {
          key: openId, id: openId, backLabel: '返回在售', onBack: () => setOpenId(null), openOverlay, closeOverlay, onGoStore,
        })
      }
      return h(ListedList, { onOpen: setOpenId, onGoPending })
    }

    /* ------------------------------- 货盘 ------------------------------- */
    const ONLINE_TABS = [
      ['all', '所有商品'], ['ready', '准备出售'], ['improve', '可以改进'], ['draft', '草稿箱'], ['trash', '回收站'], ['nostock', '0库存'],
    ]
    const ONLINE_TAB_HINT = {
      all: '店铺里全部在售卡片（不含草稿箱和回收站）',
      ready: '有售价、FBS 仓库里有库存，买家能下单的商品',
      improve: '图片不足 5 张、没有重量、WB 提示尺寸不对或标题太短的商品',
      draft: 'WB 没建成卡的商品，看「状态」里的原因，改好后到上品页重新提交',
      trash: 'WB 回收站里的商品，可以恢复；WB 会在 30 天后自动删除',
      nostock: 'FBS 仓库里库存为 0 的商品',
    }
    const ONLINE_COLUMNS = [
      ['select', '', 44],
      ['product', '商品信息'],
      ['shop', '店铺', 96],
      ['weight', '重量 / 尺寸', 120],
      ['price', '售价', 130],
      ['margin', '毛利', 108],
      ['stock', '库存', 76],
      ['status', '状态', 190],
      ['source', '原产品', 80],
      ['time', '创建时间', 140],
      ['ops', '操作', 120],
    ]
    const ONLINE_SIZES = [20, 50, 100]
    const ONLINE_FILTERS = { shop: '', title: '', code: '', price_min: '', price_max: '', weight_min: '', weight_max: '', date: '' }
    const ONLINE_SYNC_POLL_MS = 2000
    const ONLINE_PRICE_POLL_MS = 15000

    function onlineStatus(item) {
      if (item.draft) return { label: '草稿', tone: 'bad', detail: item.errors[0] || 'WB 没建成卡' }
      if (item.trashed_at) return { label: '回收站', tone: 'idle', detail: `归档于 ${formatTime(item.trashed_at)}` }
      if (!(item.final_price > 0)) return { label: '未设价', tone: 'warn', detail: '设好价格才能卖' }
      if (item.stock === 0) return { label: '0 库存', tone: 'warn', detail: '改库存后买家才能下单' }
      if (item.stock === null) return { label: '库存未知', tone: 'idle', detail: item.has_warehouse ? '再同步一次' : '店铺还没选 FBS 仓库' }
      return { label: '可售', tone: 'ok', detail: item.improve.length ? `可改进：${item.improve[0]}` : '' }
    }

    function batchNotice(verb, result, tail = '') {
      if (!result.skipped.length) return { tone: 'ok', text: `已${verb} ${result.updated} 个商品。${tail}` }
      const reasons = [...new Set(result.skipped.map(s => s.reason))].slice(0, 3).join('；')
      return { tone: result.updated ? 'info' : 'bad', text: `已${verb} ${result.updated} 个，${result.skipped.length} 个没改：${reasons}${result.updated ? `。${tail}` : ''}` }
    }

    function OnlineProduct({ item }) {
      const src = item.photo || (item.cover ? API + item.cover : '')
      const title = item.title || (item.draft ? '（未建卡）' : '（无标题）')
      return h('div', { className: 'gme-prod' },
        src ? h('img', { className: 'gme-thumb', src, alt: '', loading: 'lazy' }) : h('span', { className: 'gme-thumb' }, ImageIcon(18)),
        h('div', { className: 'gme-prod-text' },
          item.nm_id
            ? h('a', { className: 'gme-prod-title', href: wbLink(item.nm_id), target: '_blank', rel: 'noreferrer', title: item.title }, title)
            : h('span', { className: 'gme-prod-title', title: item.title }, title),
          h('span', { className: 'gme-prod-meta' },
            h('span', null, '货号 ', h('b', null, item.vendor_code || '—')),
            item.nm_id && h('span', null, 'SKU ', h('b', null, item.nm_id))),
          h('span', { className: 'gme-prod-meta' },
            h('span', { title: item.subject_name || undefined }, item.subject_name || '未知类目'),
            item.merged > 1 && h('span', { className: 'gme-merged', title: '同一张卡里合并的商品数' }, `已合并(${item.merged})`))))
    }

    function OnlinePrice({ item }) {
      const sign = CURRENCY_SIGN[item.currency] || ''
      const pending = item.price_pending
      return h('div', null,
        item.final_price > 0
          ? h(React.Fragment, null,
              h('span', { className: 'gme-price-now' }, `${sign}${formatNumber(item.final_price)}`),
              item.discount > 0 && h('span', { className: 'gme-price-was' },
                h('s', null, `${sign}${formatNumber(item.price)}`), `−${item.discount}%`))
          : h('span', { className: 'gme-muted' }, '—'),
        pending && h('span', { className: 'gme-price-note', title: 'WB 处理完后会读回核对，生效了才更新这里的价格' },
          `改价中 → ${sign}${formatNumber(pending.final_price)}${pending.discount > 0 ? `（−${pending.discount}%）` : ''}`),
        !pending && item.price_error && h('span', { className: 'gme-price-note bad', title: item.price_error }, `改价没生效：${item.price_error}`))
    }

    function OnlineMargin({ item }) {
      const m = item.margin
      if (!m) return h('span', { className: 'gme-muted', title: '没有加工里的采购价，毛利算不出来' }, '—')
      const tone = m.profit < 0 ? 'gme-bad' : (m.low ? 'gme-warn-ink' : 'gme-good')
      return h('div', { title: '按加工页的采购价、头程和当前售价估算，单位是人民币' },
        h('span', { className: 'gme-price-now ' + tone }, `¥${formatNumber(m.profit)}`),
        h('span', { className: 'gme-price-note' + (m.profit < 0 ? ' bad' : '') }, pct(m.margin)))
    }

    function OnlineSize({ item }) {
      const d = item.dims || {}
      const size = [d.length, d.width, d.height].every(n => n > 0) ? `${d.length}×${d.width}×${d.height} cm` : ''
      const pending = item.dims_pending
      const bad = !item.draft && !item.trashed_at && !item.dims_valid
      return h('div', null,
        h('span', null, item.weight_g ? `${item.weight_g} g` : '—'),
        size && h('span', { className: 'gme-price-note ' + (bad ? 'bad' : 'muted') }, size),
        bad && !pending && h('span', { className: 'gme-price-note bad', title: 'WB 判这个长宽高不合格，点「编辑」改成带包装的实测尺寸' }, 'WB 判尺寸不合格'),
        pending && h('span', { className: 'gme-price-note', title: 'WB 处理完后会读回核对' },
          `改尺寸中 → ${pending.length}×${pending.width}×${pending.height} · ${pending.weight_g} g`),
        !pending && item.dims_error && h('span', { className: 'gme-price-note bad', title: item.dims_error }, item.dims_error))
    }

    function MenuButton({ label, disabled, items }) {
      const [open, setOpen] = useState(false)
      const wrapRef = useRef(null)
      useEffect(() => {
        if (!open) return undefined
        const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
        document.addEventListener('mousedown', onDown)
        window.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDown)
          window.removeEventListener('keydown', onKey)
        }
      }, [open])
      useEffect(() => { if (disabled) setOpen(false) }, [disabled])
      return h('div', { className: 'gme-menu-wrap', ref: wrapRef },
        h('button', {
          type: 'button', className: 'gme-btn gme-btn-ghost', disabled,
          'aria-haspopup': 'menu', 'aria-expanded': open, onClick: () => setOpen(v => !v),
        }, label, ChevronDownIcon(14)),
        open && h('div', { className: 'gme-menu', role: 'menu' }, items.map(entry => h('button', {
          key: entry.label, type: 'button', role: 'menuitem', className: entry.danger ? 'danger' : undefined,
          onClick: () => { setOpen(false); entry.onClick() },
        }, entry.label))))
    }

    function pageList(page, pages) {
      const nums = [...new Set([1, 2, page - 1, page, page + 1, pages - 1, pages])]
        .filter(n => n >= 1 && n <= pages).sort((a, b) => a - b)
      const out = []
      nums.forEach((n, i) => {
        if (i && n - nums[i - 1] > 1) out.push(null)
        out.push(n)
      })
      return out
    }

    function Pager({ total, page, pages, size, onPage, onSize }) {
      return h('div', { className: 'gme-pager' },
        h('span', { className: 'gme-pager-total' }, `共 ${total} 条记录`),
        h('select', {
          className: 'gme-select sm', value: size, 'aria-label': '每页条数', onChange: (e) => onSize(Number(e.target.value)),
        }, ONLINE_SIZES.map(n => h('option', { key: n, value: n }, `${n} 条/页`))),
        h('div', { className: 'gme-pager-pages' },
          h('button', { type: 'button', 'aria-label': '上一页', disabled: page <= 1, onClick: () => onPage(page - 1) }, ChevronLeftIcon(14)),
          pageList(page, pages).map((n, i) => (n === null
            ? h('span', { key: 'gap' + i, className: 'gme-pager-gap' }, '…')
            : h('button', {
                key: n, type: 'button', className: n === page ? 'on' : undefined,
                'aria-current': n === page ? 'page' : undefined, onClick: () => onPage(n),
              }, n))),
          h('button', { type: 'button', 'aria-label': '下一页', disabled: page >= pages, onClick: () => onPage(page + 1) }, ChevronRightIcon(14))))
    }

    function FormDialog({ id, title, sub, onClose, onSubmit, submitLabel, canSubmit, children }) {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async (e) => {
        e.preventDefault()
        if (!canSubmit || busy) return
        setBusy(true)
        setError('')
        try {
          await onSubmit()
        } catch (err) {
          setError(err.message)
          setBusy(false)
        }
      }
      return h(Dialog, { labelledBy: `${id}-title`, size: 'sm', onClose: busy ? null : onClose },
        h('div', { className: 'gme-dialog-head' },
          h('div', { className: 'gme-dialog-heading' },
            h('h2', { className: 'gme-dialog-title', id: `${id}-title` }, title),
            sub && h('span', { className: 'gme-dialog-sub' }, sub)),
          h('button', { type: 'button', className: 'gme-icon-btn plain', 'aria-label': '关闭', onClick: onClose, disabled: busy }, CloseIcon(18))),
        h('form', { className: 'gme-dialog-body', id: `${id}-form`, onSubmit: submit, noValidate: true },
          error && h('p', { className: 'gme-alert', role: 'alert' }, error),
          children),
        h('div', { className: 'gme-dialog-foot' },
          h('button', { type: 'button', className: 'gme-btn gme-btn-ghost', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'submit', form: `${id}-form`, className: 'gme-btn gme-btn-primary', disabled: busy || !canSubmit },
            busy ? '提交中…' : submitLabel)))
    }

    function PriceDialog({ items, onClose, onDone }) {
      const one = items.length === 1 ? items[0] : null
      const [mode, setMode] = useState(one ? 'set' : 'percent')
      const [percent, setPercent] = useState('')
      const [finalPrice, setFinalPrice] = useState(one && one.final_price > 0 ? String(one.final_price) : '')
      const [discount, setDiscount] = useState(one && one.discount !== null ? String(one.discount) : '')
      const pct = Number(percent)
      const pctOk = percent.trim() !== '' && Number.isFinite(pct) && pct >= -90 && pct <= 500 && pct !== 0
      const fp = Number(finalPrice)
      const dc = Number(discount)
      const fpOk = finalPrice.trim() === '' || fp > 0
      const dcOk = discount.trim() === '' || (Number.isInteger(dc) && dc >= 0 && dc <= 95)
      const setOk = fpOk && dcOk && (finalPrice.trim() !== '' || discount.trim() !== '')

      let preview = ''
      const sample = items.find(item => item.final_price > 0)
      if (sample) {
        const sign = CURRENCY_SIGN[sample.currency] || ''
        const d = mode === 'set' && discount.trim() !== '' && dcOk ? dc : sample.discount
        const f = mode === 'percent'
          ? (pctOk ? Math.round(sample.final_price * (100 + pct)) / 100 : null)
          : (finalPrice.trim() !== '' && fpOk ? fp : sample.final_price)
        const plan = f ? planPrice(f, d) : null
        if (plan) {
          preview = `例：${sample.vendor_code} 现售 ${sign}${formatNumber(sample.final_price)} → 原价 ${sign}${plan.price}，折扣 ${plan.discount}%，` +
            `买家实付 ${sign}${formatNumber(plan.final)}${plan.discount !== d ? `（${d}% 凑不出整数原价，微调成 ${plan.discount}%）` : ''}`
        }
      }

      const submit = async () => {
        const body = mode === 'percent'
          ? { mode, percent: pct }
          : { mode, final_price: finalPrice.trim() === '' ? null : fp, discount: discount.trim() === '' ? null : dc }
        onDone('提交改价', await api('/api/online/prices', { method: 'POST', body: JSON.stringify({ ids: items.map(item => item.id), ...body }) }))
      }

      return h(FormDialog, {
        id: 'gme-op', title: one ? '改价' : '批量改价', sub: `已选 ${items.length} 个商品 · 提交后 WB 几分钟内生效`,
        onClose, onSubmit: submit, submitLabel: '确定改价', canSubmit: mode === 'percent' ? pctOk : setOk,
      },
        h('div', { className: 'gme-seg', role: 'group', 'aria-label': '改价方式' },
          [['percent', '按比例调整'], ['set', '设为固定售价']].map(([value, label]) => h('button', {
            key: value, type: 'button', className: mode === value ? 'on' : undefined, 'aria-pressed': mode === value, onClick: () => setMode(value),
          }, label))),
        mode === 'percent'
          ? h('div', { className: 'gme-field' },
              h('label', { className: 'gme-label', htmlFor: 'gme-op-pct' }, '调整幅度 %'),
              h('input', {
                id: 'gme-op-pct', className: 'gme-input', inputMode: 'decimal', value: percent, autoFocus: true,
                placeholder: '涨价填正数，降价填负数，如 10 或 -5', onChange: (e) => setPercent(e.target.value),
                'aria-invalid': percent.trim() && !pctOk ? true : undefined,
              }),
              h('p', { className: percent.trim() && !pctOk ? 'gme-error' : 'gme-hint' }, percent.trim() && !pctOk
                ? '填 -90 到 500 之间、不为 0 的数'
                : '按当前售价（买家实付价）调整，折扣不变。'))
          : h('div', { className: 'gme-form-row' },
              h('div', { className: 'gme-field' },
                h('label', { className: 'gme-label', htmlFor: 'gme-op-final' }, '售价'),
                h('input', {
                  id: 'gme-op-final', className: 'gme-input', inputMode: 'decimal', value: finalPrice, autoFocus: true,
                  placeholder: '留空不改', onChange: (e) => setFinalPrice(e.target.value), 'aria-invalid': fpOk ? undefined : true,
                }),
                h('p', { className: fpOk ? 'gme-hint' : 'gme-error' }, fpOk ? '买家实付的折后价' : '售价要大于 0')),
              h('div', { className: 'gme-field' },
                h('label', { className: 'gme-label', htmlFor: 'gme-op-discount' }, '折扣 %'),
                h('input', {
                  id: 'gme-op-discount', className: 'gme-input', inputMode: 'numeric', value: discount,
                  placeholder: '留空不改', onChange: (e) => setDiscount(e.target.value), 'aria-invalid': dcOk ? undefined : true,
                }),
                h('p', { className: dcOk ? 'gme-hint' : 'gme-error' }, dcOk ? '原价按售价和折扣倒算' : '0 到 95 的整数'))),
        preview && h('p', { className: 'gme-hint' }, preview))
    }

    function StockDialog({ items, onClose, onDone }) {
      const one = items.length === 1 ? items[0] : null
      const [amount, setAmount] = useState(one && one.stock !== null ? String(one.stock) : '')
      const n = Number(amount)
      const ok = amount.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 100000
      return h(FormDialog, {
        id: 'gme-op', title: one ? '改库存' : '批量改库存', sub: `已选 ${items.length} 个商品`,
        onClose, submitLabel: '确定', canSubmit: ok,
        onSubmit: async () => onDone('改库存', await api('/api/online/stocks', {
          method: 'POST', body: JSON.stringify({ ids: items.map(item => item.id), amount: n }),
        })),
      },
        h('div', { className: 'gme-field' },
          h('label', { className: 'gme-label', htmlFor: 'gme-op-stock' }, 'FBS 库存'),
          h('input', {
            id: 'gme-op-stock', className: 'gme-input', inputMode: 'numeric', value: amount, autoFocus: true,
            placeholder: '如 5', onChange: (e) => setAmount(e.target.value), 'aria-invalid': amount.trim() && !ok ? true : undefined,
          }),
          h('p', { className: amount.trim() && !ok ? 'gme-error' : 'gme-hint' }, amount.trim() && !ok
            ? '0 到 100000 的整数'
            : '设到店铺「上架设置」里选的 FBS 仓库；商品有多个尺码时，每个尺码都设成这个数。')))
    }

    function SourceDialog({ items, onClose, onDone }) {
      const one = items.length === 1 ? items[0] : null
      const [url, setUrl] = useState(one ? one.source_url || '' : '')
      const ok = !url.trim() || /^https?:\/\/\S+$/i.test(url.trim())
      return h(FormDialog, {
        id: 'gme-op', title: one ? '改原产品链接' : '批量改原产品链接', sub: `已选 ${items.length} 个商品`,
        onClose, submitLabel: '确定', canSubmit: ok,
        onSubmit: async () => onDone('改原产品链接', await api('/api/online/source', {
          method: 'POST', body: JSON.stringify({ ids: items.map(item => item.id), url: url.trim() }),
        })),
      },
        h('div', { className: 'gme-field' },
          h('label', { className: 'gme-label', htmlFor: 'gme-op-url' }, '原产品链接'),
          h('input', {
            id: 'gme-op-url', className: 'gme-input', value: url, autoFocus: true, spellCheck: false,
            placeholder: 'https://detail.1688.com/offer/…', onChange: (e) => setUrl(e.target.value), 'aria-invalid': ok ? undefined : true,
          }),
          h('p', { className: ok ? 'gme-hint' : 'gme-error' }, ok
            ? '只存在本地，方便回货源补货；留空表示清除。从本插件上架的商品会自动带出 1688 链接。'
            : '要以 http:// 或 https:// 开头')))
    }

    function OnlineEditDialog({ item, onClose, onSaved }) {
      const live = !item.draft && !item.trashed_at
      const initial = {
        final_price: item.final_price > 0 ? String(item.final_price) : '',
        discount: item.discount !== null ? String(item.discount) : '',
        stock: item.stock !== null ? String(item.stock) : '',
        source_url: item.source_url || '',
        length: item.dims && item.dims.length ? String(item.dims.length) : '',
        width: item.dims && item.dims.width ? String(item.dims.width) : '',
        height: item.dims && item.dims.height ? String(item.dims.height) : '',
        weight_g: item.weight_g ? String(item.weight_g) : '',
      }
      const [form, setForm] = useState(initial)
      const bind = (key) => ({ value: form[key], onChange: (e) => { const value = e.target.value; setForm(prev => ({ ...prev, [key]: value })) } })
      const changed = key => form[key].trim() !== initial[key]
      const fp = Number(form.final_price)
      const dc = Number(form.discount)
      const st = Number(form.stock)
      const fpOk = !changed('final_price') || fp > 0
      const dcOk = !changed('discount') || (Number.isInteger(dc) && dc >= 0 && dc <= 95)
      const stOk = !changed('stock') || (form.stock.trim() !== '' && Number.isInteger(st) && st >= 0 && st <= 100000)
      const urlOk = !form.source_url.trim() || /^https?:\/\/\S+$/i.test(form.source_url.trim())
      const DIM_KEYS = ['length', 'width', 'height', 'weight_g']
      const dimsChanged = DIM_KEYS.some(changed)
      const dimsOk = !dimsChanged || DIM_KEYS.every(key => Number(form[key]) > 0)
      const sides = ['length', 'width', 'height'].map(key => Math.ceil(Number(form[key])))
      const rounded = dimsChanged && dimsOk && ['length', 'width', 'height'].some(key => !Number.isInteger(Number(form[key])))
      const any = ['final_price', 'discount', 'stock', 'source_url'].some(changed) || dimsChanged
      const sign = CURRENCY_SIGN[item.currency] || ''
      const plan = live && fp > 0 && dcOk && form.discount.trim() !== '' ? planPrice(fp, dc) : null
      const list = plan ? `${plan.price}${plan.discount !== dc ? `，折扣微调成 ${plan.discount}%` : ''}` : null

      const submit = async () => {
        const body = {}
        if (changed('final_price') || changed('discount')) {
          body.final_price = form.final_price.trim() === '' ? null : fp
          body.discount = form.discount.trim() === '' ? null : dc
        }
        if (changed('stock')) body.stock = st
        if (changed('source_url')) body.source_url = form.source_url.trim()
        if (dimsChanged) body.dims = Object.fromEntries(DIM_KEYS.map(key => [key, Number(form[key])]))
        await api(`/api/online/${item.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        onSaved()
      }

      const dimField = (key, label, unit) => h('div', { className: 'gme-field' },
        h('label', { className: 'gme-label', htmlFor: `gme-edit-${key}` }, `${label}（${unit}）`),
        h('input', {
          id: `gme-edit-${key}`, className: 'gme-input', inputMode: 'decimal', ...bind(key),
          'aria-invalid': dimsOk || Number(form[key]) > 0 ? undefined : true,
        }))

      return h(FormDialog, {
        id: 'gme-edit', title: '编辑商品', sub: `${item.vendor_code}${item.nm_id ? ` · SKU ${item.nm_id}` : ''}`,
        onClose, onSubmit: submit, submitLabel: '保存', canSubmit: any && fpOk && dcOk && stOk && urlOk && dimsOk,
      },
        !live && h('p', { className: 'gme-alert info' }, item.draft
          ? '这个商品还没在 WB 建成卡，只能改原产品链接。'
          : '回收站里的商品只能改原产品链接，先恢复才能改价改库存。'),
        live && h('div', { className: 'gme-form-row' },
          h('div', { className: 'gme-field' },
            h('label', { className: 'gme-label', htmlFor: 'gme-edit-final' }, `售价 ${sign}`),
            h('input', { id: 'gme-edit-final', className: 'gme-input', inputMode: 'decimal', ...bind('final_price'), 'aria-invalid': fpOk ? undefined : true }),
            h('p', { className: fpOk ? 'gme-hint' : 'gme-error' }, fpOk ? (list ? `原价 ${sign}${list}` : '买家实付的折后价') : '售价要大于 0')),
          h('div', { className: 'gme-field' },
            h('label', { className: 'gme-label', htmlFor: 'gme-edit-discount' }, '折扣 %'),
            h('input', { id: 'gme-edit-discount', className: 'gme-input', inputMode: 'numeric', ...bind('discount'), 'aria-invalid': dcOk ? undefined : true }),
            !dcOk && h('p', { className: 'gme-error' }, '0 到 95 的整数'))),
        live && h('div', { className: 'gme-field' },
          h('label', { className: 'gme-label', htmlFor: 'gme-edit-stock' }, 'FBS 库存'),
          h('input', {
            id: 'gme-edit-stock', className: 'gme-input', inputMode: 'numeric', ...bind('stock'),
            placeholder: item.has_warehouse ? '' : '店铺还没选 FBS 仓库', disabled: !item.has_warehouse, 'aria-invalid': stOk ? undefined : true,
          }),
          !stOk && h('p', { className: 'gme-error' }, '0 到 100000 的整数')),
        live && h('div', { className: 'gme-field' },
          h('span', { className: 'gme-label' }, '带包装的尺寸和重量'),
          !item.dims_valid && h('p', { className: 'gme-alert' }, 'WB 判现在的长宽高不合格，按带包装的实测尺寸填。'),
          h('div', { className: 'gme-form-row' },
            dimField('length', '长', 'cm'), dimField('width', '宽', 'cm'), dimField('height', '高', 'cm'), dimField('weight_g', '重量', 'g')),
          h('p', { className: dimsOk ? 'gme-hint' : 'gme-error' }, !dimsOk
            ? '长、宽、高和重量都要填大于 0 的数字'
            : rounded
              ? `WB 只收整数厘米，会按 ${sides.join('×')} 厘米提交。保存后整张卡会重新提交给 WB，几分钟后读回核对。`
              : '保存后整张卡会重新提交给 WB（只改尺寸和重量），几分钟后读回核对。')),
        h('div', { className: 'gme-field' },
          h('label', { className: 'gme-label', htmlFor: 'gme-edit-url' }, '原产品链接'),
          h('input', {
            id: 'gme-edit-url', className: 'gme-input', spellCheck: false, placeholder: 'https://detail.1688.com/offer/…',
            ...bind('source_url'), 'aria-invalid': urlOk ? undefined : true,
          }),
          !urlOk && h('p', { className: 'gme-error' }, '要以 http:// 或 https:// 开头')))
    }

    function OnlineView({ openOverlay, closeOverlay, onGoStore }) {
      const [shops, setShops] = useState(null)
      const [form, setForm] = useState(ONLINE_FILTERS)
      const [filters, setFilters] = useState(ONLINE_FILTERS)
      const [advanced, setAdvanced] = useState(false)
      const [tab, setTab] = useState('all')
      const [page, setPage] = useState(1)
      const [size, setSize] = useState(ONLINE_SIZES[0])
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(false)
      const [loadError, setLoadError] = useState('')
      const [sync, setSync] = useState(null)
      const [selected, setSelected] = useState(() => new Map())
      const [notice, setNotice] = useState(null)
      const seqRef = useRef(0)

      useEffect(() => { api('/api/shops').then(d => setShops(d.items)).catch(() => setShops([])) }, [])

      const load = useCallback(async (quiet) => {
        const seq = ++seqRef.current
        if (!quiet) setLoading(true)
        setLoadError('')
        try {
          const params = new URLSearchParams({ tab, page: String(page), size: String(size) })
          Object.entries(filters).forEach(([key, value]) => { if (String(value).trim()) params.set(key, String(value).trim()) })
          const result = await api('/api/online?' + params)
          if (seq !== seqRef.current) return
          setData(result)
          setSync(result.sync)
          setSelected(prev => {
            if (!prev.size) return prev
            const next = new Map(prev)
            result.items.forEach(item => { if (next.has(item.id)) next.set(item.id, item) })
            return next
          })
          if (result.page !== page) setPage(result.page)
        } catch (err) {
          if (seq === seqRef.current) setLoadError(err.message)
        } finally {
          if (seq === seqRef.current) setLoading(false)
        }
      }, [tab, page, size, filters])
      useEffect(() => { load() }, [load])

      const running = Boolean(sync && sync.running)
      const wasRunning = useRef(false)
      useEffect(() => {
        if (!running) return undefined
        const timer = setInterval(async () => {
          try { setSync(await api('/api/online/sync')) } catch (_) { /* 下一轮再试 */ }
        }, ONLINE_SYNC_POLL_MS)
        return () => clearInterval(timer)
      }, [running])
      useEffect(() => {
        if (wasRunning.current && !running && sync) {
          setNotice(sync.error
            ? { tone: 'bad', text: `${sync.summary || '同步结束'}。${sync.error}` }
            : { tone: 'ok', text: `${sync.summary}。` })
          load(true)
        }
        wasRunning.current = running
      }, [running]) // eslint-disable-line react-hooks/exhaustive-deps

      const resetPaging = () => {
        setPage(1)
        setSelected(new Map())
      }
      const apply = () => {
        setFilters({ ...form })
        resetPaging()
      }
      const reset = () => {
        setForm(ONLINE_FILTERS)
        setFilters(ONLINE_FILTERS)
        resetPaging()
      }
      const switchTab = (id) => {
        setTab(id)
        resetPaging()
      }
      const field = (key) => ({ value: form[key], onChange: (e) => { const value = e.target.value; setForm(prev => ({ ...prev, [key]: value })) } })

      const startSync = async (mode) => {
        setNotice(null)
        try {
          const body = { mode }
          if (mode === 'selected') body.ids = [...selected.keys()]
          else if (filters.shop) body.shop_id = filters.shop
          setSync(await api('/api/online/sync', { method: 'POST', body: JSON.stringify(body) }))
        } catch (err) {
          setNotice({ tone: 'bad', text: err.message })
        }
      }

      const items = data ? data.items : []
      const chosen = [...selected.values()]
      const pageAllOn = items.length > 0 && items.every(item => selected.has(item.id))
      const toggle = (item) => setSelected(prev => {
        const next = new Map(prev)
        if (next.has(item.id)) next.delete(item.id)
        else next.set(item.id, item)
        return next
      })
      const togglePage = () => setSelected(prev => {
        const next = new Map(prev)
        items.forEach(item => (pageAllOn ? next.delete(item.id) : next.set(item.id, item)))
        return next
      })

      const done = (verb, result) => {
        closeOverlay()
        setSelected(new Map())
        setNotice(batchNotice(verb, result, verb === '提交改价' ? 'WB 处理需要几分钟，生效后价格列会自动更新。' : ''))
        load(true)
      }
      const pricePending = items.some(item => item.price_pending || item.dims_pending)
      useEffect(() => {
        if (!pricePending) return undefined
        const timer = setInterval(() => load(true), ONLINE_PRICE_POLL_MS)
        return () => clearInterval(timer)
      }, [pricePending, load])
      const openPrice = list => openOverlay(h(PriceDialog, { items: list, onClose: closeOverlay, onDone: done }))
      const openStock = list => openOverlay(h(StockDialog, { items: list, onClose: closeOverlay, onDone: done }))
      const openSource = list => openOverlay(h(SourceDialog, { items: list, onClose: closeOverlay, onDone: done }))
      const confirmTrash = (list, recover) => openOverlay(h(ConfirmDialog, {
        title: recover ? '从回收站恢复' : '归档到回收站',
        tone: recover ? 'primary' : undefined,
        confirmLabel: recover ? `恢复 ${list.length} 个` : `归档 ${list.length} 个`,
        message: recover
          ? `把 ${list.length} 个商品从 WB 回收站恢复。恢复后检查一下价格和库存。`
          : `把 ${list.length} 个商品移到 WB 回收站，前台不再展示。30 天内可以在「回收站」里恢复，之后 WB 会自动删除。`,
        onCancel: closeOverlay,
        onConfirm: async () => done(recover ? '恢复' : '归档', await api(`/api/online/${recover ? 'recover' : 'trash'}`, {
          method: 'POST', body: JSON.stringify({ ids: list.map(item => item.id) }),
        })),
      }))
      const openEdit = item => openOverlay(h(OnlineEditDialog, {
        item, onClose: closeOverlay,
        onSaved: () => {
          closeOverlay()
          setNotice({ tone: 'ok', text: '已保存。改了价格的话，WB 处理需要几分钟，生效后价格列会自动更新。' })
          load(true)
        },
      }))

      const menu = tab === 'trash'
        ? [{ label: '批量恢复', onClick: () => confirmTrash(chosen, true) }]
        : tab === 'draft'
          ? [{ label: '批量改原产品链接', onClick: () => openSource(chosen) }]
          : [
              { label: '批量改价', onClick: () => openPrice(chosen) },
              { label: '批量改库存', onClick: () => openStock(chosen) },
              { label: '批量改原产品链接', onClick: () => openSource(chosen) },
              { label: '批量归档', danger: true, onClick: () => confirmTrash(chosen, false) },
            ]

      const lastSync = sync ? sync.shops.map(s => s.at).filter(Boolean).sort().pop() : null
      const syncText = running
        ? `同步中：${sync.text || '…'}`
        : lastSync ? `最近同步 ${formatTime(lastSync)}` : '还没从 WB 同步过'
      const filtered = Object.values(filters).some(value => String(value).trim())
      const neverSynced = data && !Object.values(data.counts).some(Boolean) && !filtered

      let content
      if (!data) {
        content = h(ListLoadState, { title: '无法读取货盘', loadError, loading, onRetry: () => load() })
      } else if (shops && !shops.length) {
        content = h('div', { className: 'gme-empty' },
          h('span', { className: 'gme-empty-icon' }, NAV.find(n => n.id === 'online').icon(28)),
          h('p', { className: 'gme-empty-title' }, '还没有绑定 WB 店铺'),
          h('p', { className: 'gme-empty-hint' }, '先在店铺页绑定店铺，再回来同步货盘'),
          h('button', { type: 'button', className: 'gme-btn gme-btn-primary', onClick: onGoStore }, '去店铺页'))
      } else if (!items.length) {
        content = h('div', { className: 'gme-empty' },
          h('span', { className: 'gme-empty-icon' }, NAV.find(n => n.id === 'online').icon(28)),
          neverSynced
            ? h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, running ? '正在从 WB 同步…' : '还没同步过货盘'),
                h('p', { className: 'gme-empty-hint' }, '同步会读取店铺里全部卡片、价格、FBS 库存、回收站和草稿箱'),
                h('button', { type: 'button', className: 'gme-btn gme-btn-primary', disabled: running, onClick: () => startSync('all') }, '同步所有商品'))
            : h(React.Fragment, null,
                h('p', { className: 'gme-empty-title' }, '没有符合条件的商品'),
                h('p', { className: 'gme-empty-hint' }, filtered ? '换个条件，或点「重置」' : ONLINE_TAB_HINT[tab])))
      } else {
        content = h(React.Fragment, null,
          h('div', { className: 'gme-table-wrap' },
            h('table', { className: 'gme-table online' },
              h('colgroup', null, ONLINE_COLUMNS.map(([key, , width]) => h('col', { key, className: key === 'shop' ? 'shop' : undefined, style: width ? { width } : undefined }))),
              h('thead', null, h('tr', null, ONLINE_COLUMNS.map(([key, label]) => h('th', {
                key, scope: 'col', className: key === 'ops' ? 'gme-col-ops' : (key === 'shop' ? 'shop' : undefined),
              }, key === 'select'
                ? h('input', { type: 'checkbox', className: 'gme-check', checked: pageAllOn, onChange: togglePage, 'aria-label': '全选本页' })
                : label)))),
              h('tbody', null, items.map(item => {
                const st = onlineStatus(item)
                const reasons = item.draft ? item.errors : item.improve
                return h('tr', { key: item.id },
                  h('td', null, h('input', {
                    type: 'checkbox', className: 'gme-check', checked: selected.has(item.id),
                    onChange: () => toggle(item), 'aria-label': `选择 ${item.title || item.vendor_code}`,
                  })),
                  h('td', null, h(OnlineProduct, { item })),
                  h('td', { className: 'shop', title: item.shop ? item.shop.name : undefined }, item.shop ? item.shop.name : '—'),
                  h('td', { className: 'gme-num' }, h(OnlineSize, { item })),
                  h('td', { className: 'gme-num' }, h(OnlinePrice, { item })),
                  h('td', { className: 'gme-num' }, h(OnlineMargin, { item })),
                  h('td', { className: 'gme-num' }, item.stock === null ? '—' : item.stock),
                  h('td', { title: reasons.join('\n') || st.detail || undefined },
                    h('span', { className: 'gme-status ' + st.tone }, st.label),
                    st.detail && h('span', { className: 'gme-status-detail' + (st.tone === 'bad' ? ' gme-bad' : '') }, st.detail)),
                  h('td', null, item.source_url
                    ? h('a', { className: 'gme-link-btn', href: item.source_url, target: '_blank', rel: 'noreferrer', title: item.source_url }, '查看')
                    : h('span', { className: 'gme-muted' }, '—')),
                  h('td', { className: 'gme-num' }, formatTime(item.wb_created_at || item.wb_updated_at)),
                  h('td', { className: 'gme-col-ops' }, h('div', { className: 'gme-ops' },
                    h('button', { type: 'button', className: 'gme-link-btn', onClick: () => openEdit(item) }, '编辑'),
                    item.trashed_at
                      ? h('button', { type: 'button', className: 'gme-link-btn', onClick: () => confirmTrash([item], true) }, '恢复')
                      : !item.draft && h('button', { type: 'button', className: 'gme-link-btn danger', onClick: () => confirmTrash([item], false) }, '归档'))))
              })))),
          h(Pager, {
            total: data.total, page: data.page, pages: data.pages, size,
            onPage: (n) => setPage(n),
            onSize: (n) => { setSize(n); setPage(1) },
          }))
      }

      const range = (label, min, max) => h('span', { className: 'gme-range' },
        h('span', { className: 'gme-range-label' }, label),
        h('input', { className: 'gme-input sm', inputMode: 'decimal', placeholder: '最低', 'aria-label': `最低${label}`, ...field(min) }),
        '~',
        h('input', { className: 'gme-input sm', inputMode: 'decimal', placeholder: '最高', 'aria-label': `最高${label}`, ...field(max) }))

      return h('div', null,
        h('div', { className: 'gme-view-head' },
          h('h2', { className: 'gme-view-title' }, '货盘'),
          h('p', { className: 'gme-view-sub' }, '从 WB 同步店铺里的全部商品，批量改价、改库存、归档。改价和改库存会直接写到 WB。')),
        h('section', { className: 'gme-panel', 'aria-label': '货盘' },
          h('form', { className: 'gme-filters', onSubmit: (e) => { e.preventDefault(); apply() } },
            h('div', { className: 'gme-filter-row' },
              h('select', { className: 'gme-select sm', 'aria-label': '店铺', ...field('shop') },
                h('option', { value: '' }, '全部店铺'),
                (shops || []).map(shop => h('option', { key: shop.id, value: shop.id }, shop.name))),
              h('input', { className: 'gme-input sm', type: 'search', placeholder: '商品名称', 'aria-label': '商品名称', ...field('title') }),
              h('input', { className: 'gme-input sm', type: 'search', placeholder: '货号 / SKU / 条码', 'aria-label': '货号、SKU 或条码', ...field('code') }),
              h('button', { type: 'submit', className: 'gme-btn gme-btn-primary sm' }, SearchIcon(14), '查询'),
              h('button', { type: 'button', className: 'gme-btn gme-btn-ghost sm', onClick: reset }, '重置'),
              h('button', { type: 'button', className: 'gme-link-btn', 'aria-expanded': advanced, onClick: () => setAdvanced(v => !v) },
                advanced ? '收起筛选' : '高级筛选')),
            advanced && h('div', { className: 'gme-filter-row' },
              range('售价', 'price_min', 'price_max'),
              range('重量 g', 'weight_min', 'weight_max'),
              h('label', { className: 'gme-range' },
                h('span', { className: 'gme-range-label' }, '创建于'),
                h('input', { className: 'gme-input sm', type: 'date', ...field('date') }),
                '之后'))),
          h('div', { className: 'gme-methods gme-online-tabs', role: 'tablist', 'aria-label': '商品分类' },
            ONLINE_TABS.map(([id, label]) => h('button', {
              key: id, type: 'button', role: 'tab', 'aria-selected': tab === id, title: ONLINE_TAB_HINT[id],
              className: 'gme-method' + (tab === id ? ' on' : ''), onClick: () => switchTab(id),
            }, label, h('span', { className: 'gme-seg-count' }, data ? data.counts[id] || 0 : '—')))),
          h('div', { className: 'gme-online-actions' },
            h('span', { className: 'gme-online-picked' }, `已选 ${chosen.length}`),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-ghost', disabled: !chosen.length || running,
              title: '重新读取勾选商品的卡片、价格和库存', onClick: () => startSync('selected'),
            }, '同步所选商品'),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-primary', disabled: running,
              title: '重新读取全部卡片、价格、库存、回收站和草稿箱（选了店铺时只同步该店铺）', onClick: () => startSync('all'),
            }, '同步所有商品'),
            h('button', {
              type: 'button', className: 'gme-btn gme-btn-ghost', disabled: running,
              title: '只读取上次同步之后新建或改过的卡片', onClick: () => startSync('new'),
            }, '同步新增商品'),
            h(MenuButton, { label: '批量操作', disabled: !chosen.length, items: menu }),
            chosen.length > 0 && h('button', { type: 'button', className: 'gme-link-btn', onClick: () => setSelected(new Map()) }, '取消选择'),
            h('span', { className: 'gme-sync-state' + (running ? ' on' : ''), role: 'status' }, syncText),
            h('button', {
              type: 'button', className: 'gme-icon-btn', 'aria-label': '刷新列表', title: '刷新列表',
              onClick: () => load(), disabled: loading,
            }, RefreshIcon(16))),
          notice && h('p', { className: 'gme-alert ' + (notice.tone === 'bad' ? '' : notice.tone), role: 'status' }, notice.text),
          data && loadError && h('p', { className: 'gme-alert', role: 'alert' }, loadError),
          content))
    }

    /* ------------------------------- 主页面 ------------------------------- */
    function Page() {
      const [active, setActive] = useState('overview')
      // 对话框挂在 .gme 根下：.gme-main 的 container-type 会让 fixed 遮罩只盖住内容区
      const [overlay, setOverlay] = useState(null)
      const openOverlay = useCallback(node => setOverlay(node), [])
      const closeOverlay = useCallback(() => setOverlay(null), [])
      useEffect(() => { ensureStyle() }, [])

      let view
      if (active === 'overview') view = h(Overview)
      else if (active === 'store') view = h(StoreView, { openOverlay, closeOverlay })
      else if (active === 'collect') view = h(CollectView, { openOverlay, closeOverlay })
      else if (active === 'process') view = h(ProcessView, { openOverlay, closeOverlay, onGoCollect: () => setActive('collect') })
      else if (active === 'pending') {
        view = h(PendingView, { openOverlay, closeOverlay, onGoProcess: () => setActive('process'), onGoStore: () => setActive('store') })
      } else if (active === 'listed') {
        view = h(ListedView, { openOverlay, closeOverlay, onGoPending: () => setActive('pending'), onGoStore: () => setActive('store') })
      } else if (active === 'online') {
        view = h(OnlineView, { openOverlay, closeOverlay, onGoStore: () => setActive('store') })
      }

      return h('div', { className: 'gme' },
        h('nav', { className: 'gme-nav', 'aria-label': 'dsh-wb-at 导航' },
          h('div', { className: 'gme-brand' },
            h('span', { className: 'gme-brand-mark' }, h(BrandMark)),
            h('span', { className: 'gme-brand-text' },
              h('span', { className: 'gme-brand-name' }, 'dsh-wb-at'),
              h('span', { className: 'gme-brand-sub' }, '1688 → WB'))),
          NAV.map(n => h('button', {
            key: n.id,
            type: 'button',
            className: 'gme-nav-item' + (active === n.id ? ' on' : ''),
            'aria-current': active === n.id ? 'page' : undefined,
            onClick: () => setActive(n.id),
          },
            h('span', { className: 'gme-nav-icon' }, n.icon(17)),
            h('span', null, n.label))),
          h('div', { className: 'gme-nav-foot' }, '本地工作台 · v1.0.7')),
        h('main', { className: 'gme-main' }, view),
        overlay)
    }

    /* ------------------------------- 注册 ------------------------------- */
    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('main', function* () {
          yield ctx.slots.register({ name: 'main', key: PANEL_ID }, Page)
        })
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          label: 'dsh-wb-at',
        }, PanelIcon))
      },
    }
  },
})
