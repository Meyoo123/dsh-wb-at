# 黄金矿工 · 本地 ERP（M1 + M2 已完成）

复刻官方「黄金矿工」的本地版：**复用官方 Chrome 采集插件 + 自建本地服务 + 自建 Web 工作台**，把「采集 → 加工（AI 文案 / 挑图 / 选 SKU / 定价）→ 待上架」跑在自己机器上。

零依赖，只用 Node 22 内置模块。数据全部落在 `data/db.json`。

| 里程碑 | 内容 | 状态 |
|---|---|---|
| M1 | 骨架：采集箱 / 加工箱 / 待上架 / 设置 / 本地库 / 统计 | ✅ 已完成 |
| M2 | 文案：俄语标题 / 描述 / 卖点 / 关键词 / 类目推测（DeepSeek） | ✅ 已完成 |
| M3 | 图片：AI 主图、图片翻译、3:4 裁切、水印 | ⏳ 待做 |
| M4 | 定价：批量算价、价格带策略 | 🟡 单条已可算，批量待做 |
| M5 | 上架：Wildberries 建卡 / 属性映射 / 库存价格同步 | ⏳ 待做 |
| M6 | 运营：订单 / 库存 / 防跟卖 / 数据看板 | ⏳ 待做 |

---

## 1. 架构

```
你的 Chrome（已加载官方采集插件 v2.65）
   │  /dashboard 页面用 postMessage 与插件对话（web-bridge.js 注入的桥）
   ▼
http://localhost:3000  ← 本服务，替代官网 goldmineragent.cn
   ├─ /dashboard          工作台（采集箱 / 加工箱 / 待上架 / 设置）
   ├─ /plugin-auth        把本地令牌注入插件
   ├─ /api/auth/*         插件要求的一整套认证（含 serverNowMs 时钟校准）
   ├─ /api/products       采集落库 / 列表 / 详情 / 加工结果
   ├─ /api/products/:id/copywriting   调模型生成俄语文案
   ├─ /api/settings       模型与定价参数
   └─ /api/tools/pricing-context      卢布汇率（Ozon 采集必需）
```

---

## 2. 启动

```powershell
cd E:\DBL跨境自动化项目\workbench
node server.js
```

打开 <http://localhost:3000/dashboard>。端口必须是 **3000**（插件 `config.js` 里本地环境地址硬编码）。

后台常驻：

```powershell
Start-Process node -ArgumentList "server.js" -WorkingDirectory "E:\DBL跨境自动化项目\workbench" -WindowStyle Hidden
```

---

## 3. 让插件连上本地服务（一次性配置）

1. `chrome://extensions` → 打开「开发者模式」→「加载已解压的扩展程序」→ 选
   `E:\DBL跨境自动化项目\FBS挖矿`。
2. 点插件图标 → 勾选底部 **「开发联调模式」**（把 `runtime_web_base_url` 指到 `http://localhost:3000`，环境 ID 变 `cn-dev-localhost`，与线上账号隔离）。
3. 弹窗里点「前往登录」，或直接访问 `http://localhost:3000/plugin-auth?extId=<扩展ID>`；也可以在工作台点左下角「未登录」徽标自动带上 ID。
4. 回到 `/dashboard`，左下角显示 **「插件就绪 · 本地工作台」** 即成功。

> Chrome 137+ 已移除命令行 `--load-extension`，用自动化工具时必须改用 Playwright 自带 Chromium 并 `--extension` 参数加载。

---

## 4. 采集（M1）

1. 勾选目标平台上架：Ozon / Wildberries（同时勾会分别落两条记录）。
2. 文本框粘贴商品链接，一行一条，最多 50 条：淘宝 / 天猫 / 1688 / 拼多多 / 亚马逊 / Wildberries / Ozon。
3. 点「开始采集」→ 插件新开标签页用你的登录态抓取 → 写回本服务 → 采集箱出现卡片。
4. 点卡片看详情：SKU 明细、采购价、库存、主图/详情图数量、原始链接。

> 淘宝 / 拼多多常需登录，先在同一个 Chrome 里登录目标站点。

---

## 5. 加工（M2）

「加工箱」左侧是队列，右侧是编辑器，四个 tab：

- **文案**：一键生成俄语标题（≤60 字符）→ 中文回译 → 俄语描述（400–1500 字符）→ 卖点 → 关键词 → 类目推测 → 中文备注。可手改，保存时标记 `edited`，历史保留最近 5 版。提示词里已约束「不许编造尺寸/品牌/材质」。
- **图片**：主图 10/6/全选/全不选预设，逐张点选；详情图同。
- **SKU**：逐个勾选参与上架的规格，填采购价与上架价。
- **定价**：填采购价与费率（佣金 / 支付 / 广告 / 物流 / 包材 / 目标净利），算建议售价（₽）；「应用到全部选中的 SKU」批量铺价，结果可一次保存。

右上角四个判据徽标 **俄语文案 / 主图 / SKU / 售价** 全绿即进入「待上架」。

### 模型配置

默认复用 DSH 的 DeepSeek 凭据（`~/.dsh/.credentials.yaml` 里的 `DEEPSEEK_API_KEY`），无需在页面填写。也可在「设置」里填自己的 key / 模型 / 接口地址，或设环境变量 `DEEPSEEK_API_KEY`。

---

## 6. 目录结构

```
workbench/
├─ server.js                本地服务（HTTP + 路由 + 认证 + ERP 接口 + 落库）
├─ lib/
│  ├─ ai.js                 DeepSeek 通道（凭据解析 / 重试 / JSON 容错解析）
│  ├─ copywriting.js        俄语文案提示词与结果归一化
│  └─ pricing.js            人民币成本 → 卢布售价反解
├─ public/
│  ├─ dashboard.html        外壳（侧栏 + 采集箱 / 加工箱 / 待上架 / 设置）
│  ├─ dashboard.js          壳 + 采集（postMessage 桥 / 批次轮询 / 采集箱 / 详情）
│  ├─ process.js            加工箱（文案 / 图片 / SKU / 定价）
│  ├─ styles.css
│  └─ plugin-auth.html      令牌注入页
├─ test/api-smoke.mjs       接口冒烟测试
└─ data/
   ├─ db.json               users / refreshTokens / products / settings / tasks
   └─ secret.key            JWT 签名密钥（自动生成）
```

---

## 7. 接口一览

### 认证（插件必需）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/plugin-session` | 插件刷新令牌（返回 `serverNowMs`） |
| POST | `/api/auth/plugin-session/revoke` | 吊销刷新令牌 |
| POST | `/api/auth/plugin-bootstrap` | `/plugin-auth` 页面签发令牌 |
| POST | `/api/auth/verify` `/api/auth/sync` `/api/auth/logout` | 兼容插件调用 |

### 采集

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/products` | 落库（Bearer 鉴权，来源+规范化链接+目标平台 幂等） |
| GET | `/api/products` | 列表（`q` / `status` / `ready` / `marketplace_platform` / `source_platform` / `limit` / `offset`） |
| GET·DELETE | `/api/products/:id` | 详情（含 workspace / readiness / 定价默认值）/ 删除 |
| POST | `/api/products/collection-status` | 列表页「已采集」徽标 |
| GET | `/api/tools/pricing-context` | 卢布→人民币汇率 |
| GET | `/api/health` | 健康检查 |

### 加工（M1/M2）

| 方法 | 路径 | 说明 |
|---|---|---|
| PATCH | `/api/products/:id/workspace` | 保存选中的 SKU / 图片、文案、定价，自动算状态 |
| POST | `/api/products/:id/copywriting` | 生成俄语文案（`{hint}`），回 `{copywriting, usage, model, elapsed_ms, readiness}` |
| POST | `/api/products/:id/status` | 改状态（collected / processing / ready / listed / archived） |
| GET·PUT | `/api/settings` | 模型、定价默认值、水印、店铺 |
| GET | `/api/ai/status` | 模型是否可用、密钥来源 |
| GET | `/api/stats` | 看板：总数 / 可上架 / 分状态 / 分平台 / 分来源 / 近 7 天 |
| POST | `/api/tools/pricing-quote` | 建议售价（返回 `price_rub` / 成本 / 回款 / 净利 / 净利率） |

---

## 8. 测试

```powershell
cd E:\DBL跨境自动化项目\workbench
node test/api-smoke.mjs      # 接口冒烟（认证 / 落库 / 幂等 / 采集状态 / 汇率）
```

已人工联调通过的路径：插件登录 → 真实采集（1688 → Ozon / WB）→ 生成俄语文案（DeepSeek，约 5 秒）→ 算价（14.6 ¥ → 660 ₽，净利率 25.2%）→ 保存为「可上架」。

---

## 9. 重置数据

```powershell
Remove-Item E:\DBL跨境自动化项目\workbench\data\db.json -Force
```

重启服务后用户与商品全部重来，令牌失效 → 重新走一次 `/plugin-auth`。
