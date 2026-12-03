# WB API 速查（FBS挖矿 用）

所有请求在请求头 `Authorization` 里带令牌；令牌有效期 180 天。

本文是按 FBS挖矿 页面挑选的常用接口。全部 305 个接口（13 个分类，含限流）见 `WB-API-全量清单.md`，由官方 OpenAPI 规范文件 `https://dev.wildberries.ru/api/swagger/yaml/en/{01-general … 13-finances}.yaml`（2026-11-26 下载）生成，WB 更新后可重新下载对照。请求参数和请求体在实现每个功能时再逐一核对。

## 令牌

- 类型由 JWT payload 判断：个人令牌 `acc=3, for=self`；基础 `acc=1`；测试 `acc=2, t=true`；服务 `acc=4, for=asid:…`。
- 个人令牌只能给卖家自己的程序用，包括本机运行的 ERP，不能交给云服务。
- `s` 位掩码（第 n 位，从 0 计）：1 商品 Content、2 分析 Analytics、3 价格与折扣、4 Marketplace（FBS 订单、卖家仓库、库存）、5 统计、6 推广、7 评价与问答、9 买家聊天、10 供货、11 退货、12 文档、13 财务、16 用户管理、30 只读。
- 令牌类别必须和接口类别匹配，否则返回 401。

## 限流

令牌桶算法，每个接口的限流各不相同，以全量清单为准。429 时看响应头 `X-Ratelimit-Retry`（多少秒后可重试）。Marketplace 类别里一次 4XX 响应按 10 次计。

## 通用与费率（common-api.wildberries.ru）

| 用途 | 方法 | 限流 | 备注 |
|---|---|---|---|
| 连接检查 | `GET /ping`（每个类别域名都有） | 30 秒 3 次 | 返回 `{"TS","Status":"OK"}` |
| 卖家信息 | `GET /api/v1/seller-info` | 1 次/分 | 任意类别令牌；返回 `name`、`sid`、`tin`、`tradeMark`，可用来显示真实店铺名 |
| 卖家评分 | `GET feedbacks-api…/api/common/v1/rating` | 1 次/分 | |
| Jam 订阅状态 | `GET /api/common/v1/subscriptions` | 1 次/分 | 判断能否用 CSV 分析报表 |
| 类目佣金 | `GET /api/v1/tariffs/commission?locale=zh` | 1 次/分 | 任意类别令牌；`kgvpMarketplace` 为 FBS 佣金 %，支持中文类目名 |
| 箱装物流/仓储费率 | `GET /api/v1/tariffs/box?date=YYYY-MM-DD` | 60 次/分 | `boxDeliveryMarketplaceBase/Liter` 为 FBS 物流费 |
| 退货费率 | `GET /api/v1/tariffs/return` | 60 次/分 | |

## 商品 Content（content-api.wildberries.ru）

| 用途 | 方法 | 限流 |
|---|---|---|
| 父类目 / 子类目（subject） | `GET /content/v2/object/parent/all`、`GET /content/v2/object/all` | 100 次/分 |
| 子类目的属性（建卡必填项） | `GET /content/v2/object/charcs/{subjectId}` | 100 次/分 |
| 字典：颜色、性别、国家、季节、增值税、海关编码 | `GET /content/v2/directory/colors \| kinds \| countries \| seasons \| vat \| tnved` | |
| 品牌 | `GET /api/content/v1/brands` | 1 次/秒 |
| 建卡额度 / 生成条码 | `GET /content/v2/cards/limits`、`POST /content/v2/barcodes` | 100 次/分 |
| 创建商品卡 | `POST /content/v2/cards/upload`（异步，最多 30 分钟同步；期间不能设库存和价格） | 10 次/分 |
| 合并建卡 | `POST /content/v2/cards/upload/add` | 10 次/分 |
| 商品卡列表 | `POST /content/v2/get/cards/list`（游标分页，每页最多 100） | 80 次/分 |
| 建卡失败列表 | `POST /content/v2/cards/error/list` | 8 次/分 |
| 修改商品卡 | `POST /content/v2/cards/update` | 10 次/分 |
| 合并 / 拆分商品卡 | `POST /content/v2/cards/moveNm` | 100 次/分 |
| 回收站 | `POST /content/v2/cards/delete/trash`、`POST /content/v2/cards/recover`、`POST /content/v2/get/cards/trash` | 恢复 3 次/分 |
| 上传图片 | `POST /content/v3/media/file`（单文件 multipart）、`POST /content/v3/media/save`（按链接批量，新链接整体替换旧图） | 100 次/分 |
| 标签 | `GET /content/v2/tags`、`POST /content/v2/tag`、`PATCH/DELETE /content/v2/tag/{id}`、`POST /content/v2/tag/nomenclature/link` | |
| 推荐商品 | `POST /api/content/v1/recommendations/list`、`/set` | 100 次/分 |

图片要求：每卡最多 30 张，最低 700×900，最大 32MB，JPG/PNG/BMP/静态 GIF/WebP；视频 1 个，最大 50MB。一张不合格则整批都不上传。

## 价格与折扣（discounts-prices-api.wildberries.ru）

整个类别共用限流 6 秒 10 次。

| 用途 | 方法 |
|---|---|
| 设置价格和折扣 | `POST /api/v2/upload/task`，`{"data":[{"nmID","price","discount"}]}`，每次最多 1000 个 |
| 按尺码设价 | `POST /api/v2/upload/task/size`（仅 `editableSizePrice=true` 的商品） |
| WB Club 折扣 | `POST /api/v2/upload/task/club-discount` |
| 上传结果 | `GET /api/v2/history/tasks`、`/api/v2/history/goods/task`；待生效的 `/api/v2/buffer/tasks`、`/api/v2/buffer/goods/task` |
| 查价格 | `GET /api/v2/list/goods/filter?limit=1000&offset=0`、按商品号 `POST /api/v2/list/goods/filter`、按尺码 `GET /api/v2/list/goods/size/nm` |
| 价格隔离区 | `GET /api/v2/quarantine/goods`：新折后价低于原价 1/3 会进隔离区，不会生效 |

上传状态：3 成功，4 取消，5 部分失败，6 全部失败。

## 卖家仓库与库存（marketplace-api.wildberries.ru，Marketplace 类别）

| 用途 | 方法 | 限流 |
|---|---|---|
| WB 办公点 / 卖家仓库 | `GET /api/v3/offices`、`GET/POST /api/v3/warehouses`、`PUT/DELETE /api/v3/warehouses/{warehouseId}` | 300 次/分 |
| 库存 | `PUT /api/v3/stocks/{warehouseId}` 更新、`POST` 查询 | 300 次/分 |
| 清除库存 | `DELETE /api/v3/stocks/{warehouseId}` | 10 次/分 |

## FBS 订单（marketplace-api.wildberries.ru，Marketplace 类别）

限流：订单、供货单、通行证、自动退货设置共用 1 分钟 300 次（创建通行证单独限 10 分钟 1 次）。

| 用途 | 方法 |
|---|---|
| 新订单 | `GET /api/v3/orders/new` |
| 订单列表（最长 30 天） | `GET /api/v3/orders` |
| 订单状态 | `POST /api/v3/orders/status`：`supplierStatus` 为 new / confirm / complete / cancel；`wbStatus` 为 waiting / sorted / sold 等 |
| 取消订单 | `PATCH /api/v3/orders/{orderId}/cancel` |
| 面单 | `POST /api/v3/orders/stickers?type=png&width=58&height=40`：`type` 为 svg / zplv / zplh / png，尺寸 58×40 或 40×30，每次最多 100 单，仅 confirm / complete 状态 |
| **跨境订单面单** | `POST /api/v3/orders/stickers/cross-border`：PDF，状态 `awaitingTrackNumber` 时需轮询直到 `ready` |
| **跨境订单状态历史** | `POST /api/v3/orders/status/history` |
| 归档订单 | `GET /api/marketplace/v3/fbs/orders/archive` |
| 需重新发货的订单 | `GET /api/v3/supplies/orders/reshipment` |
| 订单买家信息 | `POST /api/v3/orders/client` |
| 订单标识码（诚信标识 / UIN / IMEI / GTIN / 有效期 / 报关单号） | 查询 `POST /api/marketplace/v3/orders/meta`、删除 `DELETE /api/v3/orders/{orderId}/meta`、添加 `PUT /api/v3/orders/{orderId}/meta/sgtin \| uin \| imei \| gtin \| expiration`、报关单号 `PUT /api/marketplace/v3/orders/{orderId}/meta/customs-declaration` |
| 供货单 | `GET/POST /api/v3/supplies`、详情 `GET /api/v3/supplies/{supplyId}`、加入订单 `PATCH /api/marketplace/v3/supplies/{supplyId}/orders`（订单变为 confirm）、订单号列表 `GET /api/marketplace/v3/supplies/{supplyId}/order-ids`、交付 `PATCH /api/v3/supplies/{supplyId}/deliver`（订单变为 complete）、二维码 `GET /api/v3/supplies/{supplyId}/barcode`、删除 `DELETE /api/v3/supplies/{supplyId}` |
| 供货单发货方式 / 发货点 | `PATCH /api/marketplace/v3/fbs/supplies/shipping-method`、`GET /api/marketplace/v3/fbs/supplies/{supplyId}/shipping-points` |
| 订单移回待组装 | `PATCH /api/marketplace/v3/fbs/supplies/{supplyId}/orders/transfer` |
| 箱子 | `GET/POST/DELETE /api/v3/supplies/{supplyId}/trbx`、箱贴 `POST /api/v3/supplies/{supplyId}/trbx/stickers` |
| 通行证 | `GET/POST /api/v3/passes`、`PUT/DELETE /api/v3/passes/{passId}`、可选办公点 `GET /api/v3/passes/offices` |
| 自动退货设置 | `GET/PATCH /api/marketplace/v3/fbs/settings/autoreturns`、按商品 `…/autoreturns/items` |

订单字段里有 `crossBorderType`、`currencyCode`、`convertedPrice`，跨境订单可据此区分。

## 数据分析与报表

| 用途 | 方法 | 限流 |
|---|---|---|
| 销售漏斗（按期间、对比上期） | `POST seller-analytics-api…/api/analytics/v3/sales-funnel/products` | 3 次/分，最近 365 天 |
| 销售漏斗（按天 / 分组按天） | `…/sales-funnel/products/history`、`…/sales-funnel/grouped/history` | 3 次/分；更长时段需 Jam 订阅的 CSV 报表 `/api/v2/nm-report/downloads` |
| 搜索词报表 | `POST seller-analytics-api…/api/v2/search-report/report` 及 `/table/*`、`/product/*` | 3 次/分 |
| 库存报表 | `POST seller-analytics-api…/api/v2/stocks-report/products/products`（另有 groups / sizes / offices；卖家仓库库存 `/api/analytics/v1/stocks-report/seller-warehouses`） | 3 次/分 |
| 订单 / 销售与退货 | `GET statistics-api…/api/v1/supplier/orders`、`/api/v1/supplier/sales` | 1 次/分，30 分钟更新，保留 90 天 |
| 退货与商品流转 | `GET seller-analytics-api…/api/analytics/v1/item-returns` | |
| 被封禁商品 | `GET seller-analytics-api…/api/v1/analytics/banned-products/blocked` | |

## 财务（finance-api.wildberries.ru）

整个类别 1 分钟 1 次。

| 用途 | 方法 |
|---|---|
| 账户余额 | `GET /api/v1/account/balance` |
| 销售报告列表 | `POST /api/finance/v1/sales-reports/list` |
| 销售报告明细 | 按报告 `POST /api/finance/v1/sales-reports/detailed/{reportId}`、按期间 `POST /api/finance/v1/sales-reports/detailed`（数据从 2024-01-29 起） |
| 收单费用报告 | `POST /api/finance/v1/acquiring/list`、`/acquiring/detailed` |
| 文档 | `GET documents-api…/api/v1/documents/categories \| list \| download`、批量 `POST /api/v1/documents/download/all` |

## 买家沟通

| 用途 | 方法 | 限流 |
|---|---|---|
| 未读评价和问题 | `GET feedbacks-api…/api/v1/new-feedbacks-questions` | 3 次/秒 |
| 评价 | 列表 `GET /api/v1/feedbacks`、回复 `POST /api/v1/feedbacks/answer`、修改回复 `PATCH /api/v1/feedbacks/answer`、未回复数 `GET /api/v1/feedbacks/count-unanswered` | 3 次/秒 |
| 问题 | 列表 `GET /api/v1/questions`、回复或标记 `PATCH /api/v1/questions`、未回复数 `GET /api/v1/questions/count-unanswered` | 3 次/秒 |
| 买家聊天 | `GET buyer-chat-api…/api/v1/seller/chats`、事件 `GET /api/v1/seller/events`、发消息 `POST /api/v1/seller/message` | 10 次/10 秒 |
| 退货申请 | 列表 `GET returns-api…/api/v1/claims`、处理 `PATCH /api/v1/claim` | 20 次/分 |

## 推广

| 用途 | 方法 | 限流 |
|---|---|---|
| 促销日历 | `GET dp-calendar-api…/api/v1/calendar/promotions`、详情 `/details`、可参加商品 `/nomenclatures`、报名 `POST /upload` | 10 次/6 秒 |
| 广告活动 | 列表 `GET advert-api…/adv/v1/promotion/count`、详情 `GET /api/advert/v3/adverts` | 5 次/秒 |
| 广告统计 | `GET advert-api…/adv/v3/fullstats` | 3 次/分 |
| 广告余额 | `GET advert-api…/adv/v1/balance` | |

## 用不到的分类（FBS 跨境）

DBW、DBS（卖家自配送）、到店自提、FBW（送货入 WB 仓）这几类订单接口，纯 FBS 跨境用不上，需要时查全量清单。

## 对应到 FBS挖矿 页面

- 店铺：`/ping` 校验、`seller-info` 取真实店铺名。
- 商品：类目 → 属性 → 建卡 → 查建卡失败 → 上传图片 → 设价 → 设库存。
- 订单：新订单 → 建供货单并加入订单 → 面单（跨境用 cross-border 面单）→ 交付。
- 数据分析：销售漏斗、搜索词、库存报表、statistics 订单与销售、财务销售报告。
- 工具 / 定价：佣金 `tariffs/commission`、物流费率 `tariffs/box`、退货费率 `tariffs/return`。
