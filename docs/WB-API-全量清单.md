# WB API 全量接口清单

由 WB 官方 OpenAPI 规范文件（dev.wildberries.ru/api/swagger/yaml/en/*.yaml，2026-11-26 下载）自动生成，共 13 个分类、305 个接口。说明栏为官方原文标题；限流栏的"突发"指令牌桶容量。参数和请求体以官方文档为准。

| 文件 | 分类 | 接口数 |
|---|---|---:|
| 01-general | General | 11 |
| 02-items | Item Management | 55 |
| 03-orders-fbs | FBS Orders | 43 |
| 04-orders-dbw | DBW Orders | 16 |
| 05-dbs | DBS | 21 |
| 06-in-store-pickup | In-Store Pickup | 18 |
| 07-orders-fbw | FBW Supplies | 14 |
| 08-promotion | Marketing and Promotion | 44 |
| 09-communications | Customer Communication | 25 |
| 10-rates | Rates | 5 |
| 11-analytics | Analytics and Data | 20 |
| 12-reports | Reports | 22 |
| 13-finances | Documents and Accounting | 11 |

## 01-general · General（11）

### WB API Connection Check

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `common-api.wildberries.ru/ping` | Connection Check | 3 次/30 s，突发 99 次 |

### Communications API

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `common-api.wildberries.ru/api/communications/v2/news` | Get Seller Portal News | 1 次/1 min，突发 10 次 |
| GET | `common-api.wildberries.ru/api/communications/v1/notifications` | Get Seller Portal Notifications | 1 次/1 min，突发 10 次 |

### Seller Information

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `common-api.wildberries.ru/api/v1/seller-info` | Get Seller Information | 1 次/1 min，突发 10 次 |
| GET | `feedbacks-api.wildberries.ru/api/common/v1/rating` | Get Seller Rating | 1 次/1 min，突发 1 次 |
| GET | `common-api.wildberries.ru/api/common/v1/subscriptions` | Get Jam Subscription Information | 1 次/1 min，突发 10 次 |
| GET | `common-api.wildberries.ru/api/common/v1/tariff-constructor/options` | Get Information about Plan Builder Options | 1 次/1 min，突发 10 次 |

### Seller User Management

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `user-management-api.wildberries.ru/api/v1/invite` | Create an Invitation for a New User | 1 次/1 s，突发 5 次 |
| GET | `user-management-api.wildberries.ru/api/v1/users` | Get a List of Seller Active or Invited Users | 1 次/1 s，突发 5 次 |
| PUT | `user-management-api.wildberries.ru/api/v1/users/access` | Update User's Access Permissions | 1 次/1 s，突发 5 次 |
| DELETE | `user-management-api.wildberries.ru/api/v1/user` | Delete User | 1 次/1 s，突发 10 次 |

## 02-items · Item Management（55）

### Categories, Subcategories, and Characteristics

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `content-api.wildberries.ru/content/v2/object/parent/all` | Item Parent Categories | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/content/v2/object/all` | Subcategories List | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/content/v2/object/charcs/{subjectId}` | Subcategory Characteristics | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/content/v2/directory/colors` | Color | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/content/v2/directory/kinds` | Gender | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/content/v2/directory/countries` | Country of Origin | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/content/v2/directory/seasons` | Season | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/content/v2/directory/vat` | VAT Rate | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/content/v2/directory/tnved` | Subcategory HS-codes | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/api/content/v2/directory/tnved/all` | HS-codes List | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/api/content/v2/directory/okpd` | Subcategory OKPD2 Code | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/api/content/v2/directory/okpd/all` | OKPD2 Codes List | 100 次/1 min，突发 5 次 |
| GET | `content-api.wildberries.ru/api/content/v1/brands` | Brands | 1 次/1 s，突发 5 次 |

### Labels

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `content-api.wildberries.ru/content/v2/tags` | Labels List | 100 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/tag` | Create a Label | 100 次/1 min，突发 5 次 |
| PATCH | `content-api.wildberries.ru/content/v2/tag/{id}` | Update the Label | 100 次/1 min，突发 5 次 |
| DELETE | `content-api.wildberries.ru/content/v2/tag/{id}` | Delete the Label | 100 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/tag/nomenclature/link` | Label Management in the Listing | 100 次/1 min，突发 5 次 |

### Listings

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `content-api.wildberries.ru/content/v2/get/cards/list` | Listings | 80 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/cards/error/list` | Failed Listings with Errors | 8 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/cards/update` | Update Listings | 10 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/cards/moveNm` | Merging or Separating of Listings | 100 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/cards/delete/trash` | Transfer Listing to Trash | 100 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/cards/recover` | Recover Listing from Trash | 3 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/get/cards/trash` | Listings in Trash | 100 次/1 min，突发 5 次 |

### Listing Items

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `content-api.wildberries.ru/content/v2/cards/limits` | Limits for the Listings | 100 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/barcodes` | Generation of SKUs | 100 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/cards/upload` | List Items | 10 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v2/cards/upload/add` | List Items with Merge | 10 次/1 min，突发 5 次 |

### Media Files

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `content-api.wildberries.ru/content/v3/media/file` | Upload Media File | 100 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/content/v3/media/save` | Upload Media Files via Links | 100 次/1 min，突发 5 次 |

### Recommendations

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `content-api.wildberries.ru/api/content/v1/recommendations/list` | Item Recommendations List | 100 次/1 min，突发 5 次 |
| POST | `content-api.wildberries.ru/api/content/v1/recommendations/set` | Set Item Recommendations | 100 次/1 min，突发 5 次 |

### Prices and Discounts

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `discounts-prices-api.wildberries.ru/api/v2/upload/task` | Set Prices and Discounts | 10 次/6 s，突发 5 次 |
| POST | `discounts-prices-api.wildberries.ru/api/v2/upload/task/size` | Set Size Prices | 10 次/6 s，突发 5 次 |
| POST | `discounts-prices-api.wildberries.ru/api/v2/upload/task/club-discount` | Set WB Club Discounts | 10 次/6 s，突发 5 次 |
| POST | `discounts-prices-api.wildberries.ru/api/discounts-prices/v1/upload/task/b2b/wholesale` | Set Wholesale Discounts for B2B | 10 次/6 s，突发 5 次 |
| GET | `discounts-prices-api.wildberries.ru/api/v2/history/tasks` | Processed Upload State | 10 次/6 s，突发 5 次 |
| GET | `discounts-prices-api.wildberries.ru/api/v2/history/goods/task` | Processed Upload Details | 10 次/6 s，突发 5 次 |
| GET | `discounts-prices-api.wildberries.ru/api/v2/buffer/tasks` | Unprocessed Upload State | 10 次/6 s，突发 5 次 |
| GET | `discounts-prices-api.wildberries.ru/api/v2/buffer/goods/task` | Unprocessed Upload Details | 10 次/6 s，突发 5 次 |
| GET | `discounts-prices-api.wildberries.ru/api/v2/list/goods/filter` | Get Items with Prices | 10 次/6 s，突发 5 次 |
| POST | `discounts-prices-api.wildberries.ru/api/v2/list/goods/filter` | Get Items with Prices by Item Numbers | 10 次/6 s，突发 5 次 |
| GET | `discounts-prices-api.wildberries.ru/api/v2/list/goods/size/nm` | Get Item Sizes with Prices | 10 次/6 s，突发 5 次 |
| GET | `discounts-prices-api.wildberries.ru/api/v2/quarantine/goods` | Get Items in Quarantine | 10 次/6 s，突发 5 次 |

### Seller Warehouses Inventory

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `marketplace-api.wildberries.ru/api/v3/stocks/{warehouseId}` | Get Inventory | 300 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/stocks/{warehouseId}` | Update Inventory | 300 次/1 min，突发 20 次 |
| DELETE | `marketplace-api.wildberries.ru/api/v3/stocks/{warehouseId}` | Delete Inventory | 10 次/1 min，突发 2 次 |

### Seller Warehouses

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `marketplace-api.wildberries.ru/api/v3/offices` | Get Offices | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/warehouses` | Get Warehouses | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/warehouses` | Create Warehouse | 300 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/warehouses/{warehouseId}` | Update Warehouse | 300 次/1 min，突发 20 次 |
| DELETE | `marketplace-api.wildberries.ru/api/v3/warehouses/{warehouseId}` | Delete Warehouse | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/dbw/warehouses/{warehouseId}/contacts` | Contacts List | 300 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/dbw/warehouses/{warehouseId}/contacts` | Update Contacts List | 300 次/1 min，突发 20 次 |

## 03-orders-fbs · FBS Orders（43）

### FBS Passes

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `marketplace-api.wildberries.ru/api/v3/passes/offices` | Get Offices for Pass | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/passes` | Get Passes | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/passes` | Create Pass | Maximum of 1 request per 10 minutes per one seller account One request with 4XX response codes is counted as 10 requests. In sandbox — maximum of 1 request per  |
| PUT | `marketplace-api.wildberries.ru/api/v3/passes/{passId}` | Update Pass | 300 次/1 min，突发 20 次 |
| DELETE | `marketplace-api.wildberries.ru/api/v3/passes/{passId}` | Delete the Pass | 300 次/1 min，突发 20 次 |

### FBS Assembly Orders

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `marketplace-api.wildberries.ru/api/v3/orders/new` | Get New Assembly Orders | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/orders` | Get Assembly Orders | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/orders/status` | Get Assembly Orders Statuses | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/supplies/orders/reshipment` | Get All Assembly Orders for Re-shipment | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/v3/orders/{orderId}/cancel` | Cancel the Assembly Order | 100 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/orders/stickers` | Get Assembly Orders Stickers | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/orders/stickers/cross-border` | Get Stickers for Cross-Border Assembly Orders | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/orders/status/history` | Status History for Cross-Border Orders | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/orders/client` | Orders with Client Information | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/orders/archive` | Get the List of Archived Assembly Orders | 300 次/1 min，突发 20 次 |

### FBS Label Identifiers

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/orders/meta` | Get Assembly Orders Label Identifiers | 300 次/1 min，突发 20 次 |
| DELETE | `marketplace-api.wildberries.ru/api/v3/orders/{orderId}/meta` | Delete Assembly Order Label Identifiers | 300 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/orders/{orderId}/meta/sgtin` | Add Labeling Code Chestny ZNAK to the Assembly Order | 1000 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/orders/{orderId}/meta/uin` | Add UIN (Unique Identification Number) to the Assembly Order | 1000 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/orders/{orderId}/meta/imei` | Add IMEI to the Assembly Order | 1000 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/orders/{orderId}/meta/gtin` | Add GTIN to the Assembly Order | 1000 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/orders/{orderId}/meta/expiration` | Add Expiration Date to the Assembly Order | 1000 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/marketplace/v3/orders/{orderId}/meta/customs-declaration` | Add Custom Declaration number to the Order | 1000 次/1 min，突发 20 次 |

### FBS Supplies

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `marketplace-api.wildberries.ru/api/v3/supplies` | Get a Supplies List | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/supplies` | Create a New Supply | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/marketplace/v3/supplies/{supplyId}/orders` | Add Assembly Orders to the Supply | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/supplies/{supplyId}/orders/transfer` | Transfer Orders From Supply To Assembly | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/supplies/{supplyId}` | Get Supply Details | 300 次/1 min，突发 20 次 |
| DELETE | `marketplace-api.wildberries.ru/api/v3/supplies/{supplyId}` | Delete the Supply | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/marketplace/v3/supplies/{supplyId}/order-ids` | Get Supply Assembly Order IDs | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/supplies/{supplyId}/shipping-points` | Get Supply Shipping Points | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/supplies/shipping-method` | Set Supply Shipping Method | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/v3/supplies/{supplyId}/deliver` | Move the Supply to the Delivery | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/supplies/{supplyId}/barcode` | Get the Supply QR Code | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/supplies/{supplyId}/trbx` | Get Supply Shipping Units List | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/supplies/{supplyId}/trbx` | Add Shipping Units to the Supply | 300 次/1 min，突发 20 次 |
| DELETE | `marketplace-api.wildberries.ru/api/v3/supplies/{supplyId}/trbx` | Delete Shipping Units from the Supply | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/supplies/{supplyId}/trbx/stickers` | Get the Supply Shipping Unit QR Code Stickers | 300 次/1 min，突发 20 次 |

### Auto-return Settings

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/settings/autoreturns` | Get Auto-Return Seller Settings | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/settings/autoreturns` | Update Seller Auto-Return Settings | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/settings/autoreturns/items` | Get Item Auto-Return Settings | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/settings/autoreturns/items` | Update Item Auto-Return Settings | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/marketplace/v3/fbs/settings/autoreturns/subcategories/restricted` | Get Subcategories That Can't Be Returned to the Warehouse | 300 次/1 min，突发 20 次 |

## 04-orders-dbw · DBW Orders（16）

### DBW Assembly Orders

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `marketplace-api.wildberries.ru/api/v3/dbw/orders/new` | Get New Orders | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/dbw/orders` | Get Information on Completed Orders | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/dbw/orders/delivery-date` | Get Delivery Date and Time | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbw/orders/client` | Buyer Information | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/dbw/orders/status` | Get Orders Statuses | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/v3/dbw/orders/{orderId}/confirm` | Transfer to Assembly | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/dbw/orders/stickers` | Get Orders Stickers | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbw/orders/status/deliver` | Transfer Assembly Orders to Delivery | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/dbw/orders/courier` | Courier Info | 300 次/1 min，突发 20 次 |
| PATCH | `marketplace-api.wildberries.ru/api/v3/dbw/orders/{orderId}/cancel` | Cancel the Order | 300 次/1 min，突发 20 次 |

### DBW Label Identifiers

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbw/orders/meta/details` | Get Order Label Identifiers | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbw/orders/meta/delete` | Delete Assembly Orders Label Identifiers | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbw/orders/meta/sgtin` | Add Labeling Codes Chestny ZNAK to Assembly Orders | 300 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/dbw/orders/{orderId}/meta/uin` | Add UIN (Unique Identification Number) to the Order | 1000 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/dbw/orders/{orderId}/meta/imei` | Add IMEI to the Order | 1000 次/1 min，突发 20 次 |
| PUT | `marketplace-api.wildberries.ru/api/v3/dbw/orders/{orderId}/meta/gtin` | Add GTIN to the Order | 1000 次/1 min，突发 20 次 |

## 05-dbs · DBS（21）

### DBS Assembly Orders

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `marketplace-api.wildberries.ru/api/v3/dbs/orders/new` | Get New Orders List | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/dbs/orders` | Get Information on Completed Orders | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/final-price` | Get Seller Prices and Amounts Charged to the Buyer | 150 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/dbs/groups/info` | Get Information on Paid Delivery | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/dbs/orders/client` | Buyer Information | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/b2b/info` | B2B Buyer Information | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/dbs/orders/delivery-date` | Get Delivery Date and Time | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/status/info` | Get Assembly Order Statuses | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/status/cancel` | Cancel Assembly Orders | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/status/confirm` | Transfer to Assembly | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/stickers` | Get Stickers for Assembly Orders with Delivery to Pickup Point | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/status/deliver` | Transfer to Delivery | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/status/receive` | Notify that the Orders Are Received | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/status/reject` | Notify that the Orders Are Declined | 1 次/1 s，突发 10 次 |

### DBS Label Identifiers

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/meta/details` | Get Assembly Orders Label Identifiers | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/meta/delete` | Delete Assembly Orders Label Identifiers | 150 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/meta/sgtin` | Add Labeling Codes Chestny ZNAK to Assembly Orders | 500 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/meta/uin` | Add UIN (Unique Identification Number) to Assembly Orders | 500 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/meta/imei` | Add IMEI to Assembly Orders | 500 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/meta/gtin` | Add GTIN to Assembly Orders | 500 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/dbs/orders/meta/customs-declaration` | Add Custom Declaration to the Orders | 500 次/1 min，突发 20 次 |

## 06-in-store-pickup · In-Store Pickup（18）

### In-Store Pickup Assembly Orders

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `marketplace-api.wildberries.ru/api/v3/click-collect/orders/new` | Get New Assembly Orders List | 300 次/1 min，突发 20 次 |
| GET | `marketplace-api.wildberries.ru/api/v3/click-collect/orders` | Get Information on Completed Orders | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/final-price` | Get seller prices and amounts charged to the buyer | 150 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/status/confirm` | Transfer to Assembly | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/status/prepare` | Notify That the Assembly Orders Are Ready for Pickup | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/click-collect/orders/client` | Buyer Information | 300 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/v3/click-collect/orders/client/identity` | Check If the Order Belongs to the Buyer | 30 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/status/receive` | Notify That the Orders Were Received by the Buyers | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/status/reject` | Notify that the Orders Are Declined | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/status/info` | Get Assembly Order Statuses | 1 次/1 s，突发 10 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/status/cancel` | Cancel the Assembly Orders | 1 次/1 s，突发 10 次 |

### In-Store Pickup Label Identifiers

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/meta/details` | Get Assembly Orders Label Identifiers | 150 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/meta/delete` | Delete Assembly Order Label Identifiers | 150 次/1 min，突发 20 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/meta/sgtin` | Add Labeling codes Chestny ZNAK to the Assembly Orders (Chestny ZNAK) | 20 次/1 min，突发 500 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/meta/uin` | Add UIN (Unique Identification Numbers) to the Assembly Orders | 20 次/1 min，突发 500 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/meta/imei` | Add IMEI to the Assembly Orders | 20 次/1 min，突发 500 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/meta/gtin` | Add GTIN to the Assembly Orders | 20 次/1 min，突发 500 次 |
| POST | `marketplace-api.wildberries.ru/api/marketplace/v3/click-collect/orders/meta/customs-declaration` | Add Customs Declaration Numbers to the Orders | 20 次/1 min，突发 500 次 |

## 07-orders-fbw · FBW Supplies（14）

### Information for Forming Supplies

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `supplies-api.wildberries.ru/api/v1/acceptance/options` | Acceptance Options | 6 次/1 min，突发 6 次 |
| GET | `supplies-api.wildberries.ru/api/v1/warehouses` | Warehouses List | 6 次/1 min，突发 6 次 |
| GET | `supplies-api.wildberries.ru/api/v1/transit-tariffs` | Transit Directions | 6 次/1 min，突发 10 次 |

### Supplies Information

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `supplies-api.wildberries.ru/api/v1/supplies` | Supplies List | 30 次/1 min，突发 10 次 |
| GET | `supplies-api.wildberries.ru/api/v1/supplies/{ID}` | Supply Details | 30 次/1 min，突发 10 次 |
| GET | `supplies-api.wildberries.ru/api/v1/supplies/{ID}/goods` | Supply Items | 30 次/1 min，突发 10 次 |
| GET | `supplies-api.wildberries.ru/api/v1/supplies/{ID}/package` | Supply Package | 30 次/1 min，突发 10 次 |

### Supply Drafts

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `supplies-api.wildberries.ru/api/supplies/v1/drafts` | Drafts List | 30 次/1 min，突发 10 次 |
| POST | `supplies-api.wildberries.ru/api/supplies/v1/drafts` | Create Draft | 30 次/1 min，突发 10 次 |
| DELETE | `supplies-api.wildberries.ru/api/supplies/v1/drafts/{draftId}` | Delete Draft | 30 次/1 min，突发 10 次 |
| GET | `supplies-api.wildberries.ru/api/supplies/v1/drafts/{draftId}/items` | Items List in Draft | 30 次/1 min，突发 10 次 |
| POST | `supplies-api.wildberries.ru/api/supplies/v1/drafts/{draftId}/items` | Add Items to Draft | 30 次/1 min，突发 10 次 |
| DELETE | `supplies-api.wildberries.ru/api/supplies/v1/drafts/{draftId}/items` | Delete Items from Draft | 30 次/1 min，突发 10 次 |

### Supplies Information

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `supplies-api.wildberries.ru/api/supplies/v1/discrepancies/{supplyId}` | Supply Discrepancies | 1 次/1 min，突发 1 次 |

## 08-promotion · Marketing and Promotion（44）

### Campaigns

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `advert-api.wildberries.ru/adv/v1/promotion/count` | Campaigns Lists | 5 次/1 s，突发 5 次 |
| GET | `advert-api.wildberries.ru/api/advert/v3/adverts` | Campaigns Information | 5 次/1 s，突发 5 次 |
| GET | `advert-api.wildberries.ru/api/advert/v2/adverts` | Campaigns Information（已弃用） | 5 次/1 s，突发 5 次 |

### Creating Campaigns

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `advert-api.wildberries.ru/api/advert/v1/bids/min` | Minimum Bids for Listings | 20 次/1 min，突发 5 次 |
| POST | `advert-api.wildberries.ru/adv/v2/seacat/save-ad` | Create Campaign | 5 次/1 min，突发 5 次 |
| GET | `advert-api.wildberries.ru/adv/v1/supplier/subjects` | Subcategories for Campaigns | 1 次/12 s，突发 5 次 |
| POST | `advert-api.wildberries.ru/adv/v2/supplier/nms` | Listings for Campaigns | 5 次/1 min，突发 5 次 |

### Campaign Management

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `advert-api.wildberries.ru/adv/v0/delete` | Delete Campaign | 5 次/1 s，突发 5 次 |
| POST | `advert-api.wildberries.ru/adv/v0/rename` | Rename Campaign | 5 次/1 s，突发 5 次 |
| GET | `advert-api.wildberries.ru/adv/v0/start` | Launch Campaign | 5 次/1 s，突发 5 次 |
| GET | `advert-api.wildberries.ru/adv/v0/pause` | Pause Campaign | 5 次/1 s，突发 5 次 |
| GET | `advert-api.wildberries.ru/adv/v0/stop` | Stop Campaign | 5 次/1 s，突发 5 次 |
| PUT | `advert-api.wildberries.ru/adv/v0/auction/placements` | Changing Placements in Campaigns with Custom Bid | 1 次/1 s，突发 1 次 |
| PATCH | `advert-api.wildberries.ru/api/advert/v1/bids` | Changing Campaigns Bids | 5 次/1 s，突发 5 次 |

### Finances

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `advert-api.wildberries.ru/adv/v1/balance` | Balance | 1 次/1 s，突发 5 次 |
| POST | `advert-api.wildberries.ru/api/advert/v2/budget` | Campaign Budget Balances | 20 次/1 min，突发 4 次 |
| POST | `advert-api.wildberries.ru/adv/v1/budget/deposit` | Top-up of the Campaign Budget | 1 次/1 s，突发 5 次 |
| GET | `advert-api.wildberries.ru/adv/v1/upd` | Receiving Costs History | 1 次/1 s，突发 5 次 |
| GET | `advert-api.wildberries.ru/adv/v1/payments` | Receiving the History of Account Top-ups | 1 次/1 s，突发 5 次 |

### Campaign Management

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| PATCH | `advert-api.wildberries.ru/adv/v0/auction/nms` | Changing the Listings in Campaigns | 1 次/1 s，突发 1 次 |
| GET | `advert-api.wildberries.ru/api/advert/v0/bids/recommendations` | Recommended bids for items and search clusters | 5 次/1 min，突发 5 次 |

### Statistics

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `advert-api.wildberries.ru/adv/v0/normquery/stats` | Search Clusters Statistics | 10 次/1 min，突发 20 次 |

### Search Clusters

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `advert-api.wildberries.ru/adv/v0/normquery/get-bids` | List of Search Clusters Bids | 5 次/1 s，突发 10 次 |

### Campaign Management

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `advert-api.wildberries.ru/api/advert/v1/config` | Promotion Configuration Values | 1 次/1 min，突发 10 次 |

### Search Clusters

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `advert-api.wildberries.ru/api/advert/v1/normquery/bids` | Set Bids for Search Clusters in the Currency of the Seller Account | 2 次/1 s，突发 4 次 |
| POST | `advert-api.wildberries.ru/adv/v0/normquery/bids` | Set Bids for Search Clusters | 2 次/1 s，突发 4 次 |
| DELETE | `advert-api.wildberries.ru/adv/v0/normquery/bids` | Delete Bids from Search Clusters | 5 次/1 s，突发 10 次 |
| POST | `advert-api.wildberries.ru/adv/v0/normquery/get-minus` | List of Campaign Minus Phrases | 5 次/1 s，突发 10 次 |
| POST | `advert-api.wildberries.ru/adv/v0/normquery/set-minus` | Setting and Deleting Minus Phrases | 5 次/1 s，突发 10 次 |

### Media

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `advert-media-api.wildberries.ru/adv/v1/count` | Media Campaigns Number | 10 次/1 s，突发 10 次 |
| GET | `advert-media-api.wildberries.ru/adv/v1/adverts` | List of Media Campaigns | 10 次/1 s，突发 10 次 |
| GET | `advert-media-api.wildberries.ru/adv/v1/advert` | Information About Media Campaign | 10 次/1 s，突发 10 次 |

### Statistics

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `advert-api.wildberries.ru/adv/v3/fullstats` | Campaigns Statistics | 3 次/1 min，突发 1 次 |
| POST | `advert-media-api.wildberries.ru/adv/v1/stats` | Media Campaign Statistics | 10 次/1 s，突发 10 次 |

### Promo Calendar

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `dp-calendar-api.wildberries.ru/api/v1/calendar/promotions` | Promos List | 10 次/6 s，突发 5 次 |
| GET | `dp-calendar-api.wildberries.ru/api/v1/calendar/promotions/details` | Promos Details | 10 次/6 s，突发 5 次 |
| GET | `dp-calendar-api.wildberries.ru/api/v1/calendar/promotions/nomenclatures` | List of Items for Participating in the Promo | 10 次/6 s，突发 5 次 |
| POST | `dp-calendar-api.wildberries.ru/api/v1/calendar/promotions/upload` | Add Item to the Promo | 10 次/6 s，突发 5 次 |

### Search Clusters

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `advert-api.wildberries.ru/adv/v0/normquery/list` | Active and Inactive Search Cluster Lists | 5 次/1 s，突发 10 次 |

### Statistics

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `advert-api.wildberries.ru/adv/v1/normquery/stats` | Daily Search Clusters Statistics | 10 次/1 min，突发 20 次 |

### Campaign Management

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `advert-api.wildberries.ru/api/advert/v0/daily-limits` | Get Campaign Daily Limits Settings | 5 次/1 min，突发 5 次 |
| PUT | `advert-api.wildberries.ru/api/advert/v0/daily-limits` | Set Campaign Daily Limits | 5 次/1 min，突发 5 次 |

### Statistics

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `advert-api.wildberries.ru/api/advert/v4/fullstats` | Flat Campaign Statistics | 3 次/1 min，突发 1 次 |
| GET | `advert-api.wildberries.ru/api/advert/v0/positions` | Listing Positions in Search Results | 10 次/1 min，突发 1 次 |

## 09-communications · Customer Communication（25）

### Questions

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `feedbacks-api.wildberries.ru/api/v1/new-feedbacks-questions` | Unseen Feedbacks and Questions | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/v1/questions/count-unanswered` | Unanswered Questions | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/v1/questions/count` | Number of Questions | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/v1/questions` | Questions List | 3 次/1 s，突发 6 次 |
| PATCH | `feedbacks-api.wildberries.ru/api/v1/questions` | Working with Questions | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/v1/question` | Get the Question by ID | 3 次/1 s，突发 6 次 |

### Feedbacks

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `feedbacks-api.wildberries.ru/api/v1/feedbacks/count-unanswered` | Unanswered Feedbacks | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/v1/feedbacks/count` | Number of Feedbacks | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/v1/feedbacks` | Feedbacks List | 3 次/1 s，突发 6 次 |
| POST | `feedbacks-api.wildberries.ru/api/v1/feedbacks/answer` | Reply to Feedback | 3 次/1 s，突发 6 次 |
| PATCH | `feedbacks-api.wildberries.ru/api/v1/feedbacks/answer` | Edit Response to Feedback | 3 次/1 s，突发 6 次 |
| POST | `feedbacks-api.wildberries.ru/api/v1/feedbacks/order/return` | Return Item by Feedback ID | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/v1/feedback` | Get the Feedback by ID | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/v1/feedbacks/archive` | List of Archived Feedbacks | 3 次/1 s，突发 6 次 |

### Pinned Feedbacks

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `feedbacks-api.wildberries.ru/api/feedbacks/v1/pins` | List of Pinned and Unpinned Feedbacks | 3 次/1 s，突发 6 次 |
| POST | `feedbacks-api.wildberries.ru/api/feedbacks/v1/pins` | Pin Feedbacks | 3 次/1 s，突发 6 次 |
| DELETE | `feedbacks-api.wildberries.ru/api/feedbacks/v1/pins` | Unpin Feedback | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/feedbacks/v1/pins/count` | Pinned and Unpinned Feedback Number | 3 次/1 s，突发 6 次 |
| GET | `feedbacks-api.wildberries.ru/api/feedbacks/v1/pins/limits` | Pinned Feedback Limits | 3 次/1 s，突发 6 次 |

### Buyers Chat

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `buyer-chat-api.wildberries.ru/api/v1/seller/chats` | Chats List | 10 次/10 s，突发 10 次 |
| GET | `buyer-chat-api.wildberries.ru/api/v1/seller/events` | Chat Events | 10 次/10 s，突发 10 次 |
| POST | `buyer-chat-api.wildberries.ru/api/v1/seller/message` | Send Message | 10 次/10 s，突发 10 次 |
| GET | `buyer-chat-api.wildberries.ru/api/v1/seller/download/{id}` | Get File from the Message | 10 次/10 s，突发 10 次 |

### Buyers Returns

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `returns-api.wildberries.ru/api/v1/claims` | Buyers Return Applications | 20 次/1 min，突发 10 次 |
| PATCH | `returns-api.wildberries.ru/api/v1/claim` | Answer Buyers Application | 20 次/1 min，突发 10 次 |

## 10-rates · Rates（5）

### Fees

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `common-api.wildberries.ru/api/v1/tariffs/commission` | Item Category Fee | 1 次/1 min，突发 2 次 |

### Supply Rates

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `common-api.wildberries.ru/api/tariffs/v1/acceptance/coefficients` | Supply Rates | 6 次/1 min，突发 6 次 |

### Stock Rates

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `common-api.wildberries.ru/api/v1/tariffs/box` | Box Rates | 60 次/1 min，突发 5 次 |
| GET | `common-api.wildberries.ru/api/v1/tariffs/pallet` | Pallet Rates | 60 次/1 min，突发 5 次 |

### Return Cost to Seller

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `common-api.wildberries.ru/api/v1/tariffs/return` | Return Rates | 60 次/1 min，突发 5 次 |

## 11-analytics · Analytics and Data（20）

### Sales Funnel

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `seller-analytics-api.wildberries.ru/api/analytics/v3/sales-funnel/products` | Listings Statistics per Period | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/analytics/v3/sales-funnel/products/history` | Listings Statistics per Days | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/analytics/v3/sales-funnel/grouped/history` | Grouped Listings Statistics per Days | 3 次/1 min，突发 3 次 |

### Seller Analytics CSV

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `seller-analytics-api.wildberries.ru/api/v2/nm-report/downloads` | Get the Reports List | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/nm-report/downloads` | Create the Report | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/nm-report/downloads/retry` | Regenerate the Report | 3 次/1 min，突发 3 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v2/nm-report/downloads/file/{downloadId}` | Get the Report | 3 次/1 min，突发 3 次 |

### Search Queries for Your Items

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `seller-analytics-api.wildberries.ru/api/v2/search-report/report` | Main Page | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/search-report/table/groups` | Pagination by Groups | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/search-report/table/details` | Pagination by Items Within a Group | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/search-report/product/search-texts` | Search Texts by Item | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/search-report/product/orders` | Orders and Positions by Item Search Texts | 3 次/1 min，突发 3 次 |

### Stocks Report

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `seller-analytics-api.wildberries.ru/api/analytics/v1/stocks-report/wb-warehouses` | WB Warehouses Inventory | 3 次/1 min，突发 1 次 |
| POST | `seller-analytics-api.wildberries.ru/api/analytics/v1/stocks-report/seller-warehouses` | Seller Warehouses Inventory | 3 次/1 min，突发 1 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/stocks-report/products/groups` | Group Data | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/stocks-report/products/products` | Item Data | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/stocks-report/products/sizes` | Size Data | 3 次/1 min，突发 3 次 |
| POST | `seller-analytics-api.wildberries.ru/api/v2/stocks-report/offices` | Warehouse Data | 3 次/1 min，突发 3 次 |

### Item Rating

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `seller-analytics-api.wildberries.ru/api/analytics/v2/item-rating` | Get Report | 3 次/1 min，突发 3 次 |

### Order Feed

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `seller-analytics-api.wildberries.ru/api/analytics/v1/order-feed` | Get Report | 1 次/1 min，突发 1 次 |

## 12-reports · Reports（22）

### Main Reports

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `statistics-api.wildberries.ru/api/v1/supplier/orders` | Orders | 1 次/1 min，突发 10 次 |
| GET | `statistics-api.wildberries.ru/api/v1/supplier/sales` | Sales | 1 次/1 min，突发 1 次 |

### Report on Items with Mandatory Labeling

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `seller-analytics-api.wildberries.ru/api/v1/analytics/excise-report` | Report on Items with Mandatory Labeling | 10 次/5 h，突发 10 次 |

### Warehouses Inventory Report

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `seller-analytics-api.wildberries.ru/api/v1/warehouse_remains` | Create the Report | 1 次/1 min，突发 5 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/warehouse_remains/tasks/{task_id}/status` | Check the Status | 1 次/5 s，突发 5 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/warehouse_remains/tasks/{task_id}/download` | Get the Report | 1 次/1 min，突发 1 次 |

### Retention Reports

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `seller-analytics-api.wildberries.ru/api/analytics/v1/measurement-penalties` | Logistics and Storage Costs Multiplier | 1 次/1 min，突发 1 次 |
| GET | `seller-analytics-api.wildberries.ru/api/analytics/v1/warehouse-measurements` | Warehouse Measurements | 1 次/1 min，突发 1 次 |
| GET | `seller-analytics-api.wildberries.ru/api/analytics/v1/deductions` | Substitutions and Incorrect Attachments | 1 次/1 min，突发 1 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/analytics/antifraud-details` | Self-purchases | 1 次/10 min，突发 10 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/analytics/goods-labeling` | Item Labeling | 1 次/1 min，突发 10 次 |

### Acceptance Expenses

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `seller-analytics-api.wildberries.ru/api/v1/acceptance_report` | Create the Report | 1 次/1 min，突发 1 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/acceptance_report/tasks/{task_id}/status` | Check the Status | 1 次/5 s，突发 1 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/acceptance_report/tasks/{task_id}/download` | Get the Report | 1 次/1 min，突发 1 次 |

### Paid Storage

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `seller-analytics-api.wildberries.ru/api/v1/paid_storage` | Generate the Report | 1 次/1 min，突发 5 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/paid_storage/tasks/{task_id}/status` | Check the Status | 1 次/5 s，突发 5 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/paid_storage/tasks/{task_id}/download` | Get the Report | 1 次/1 min，突发 1 次 |

### Share of Brand in Sales

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `seller-analytics-api.wildberries.ru/api/v1/analytics/brand-share/brands` | Seller Brands | 1 次/1 min，突发 10 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/analytics/brand-share/parent-subjects` | Parent Categories of the Brand | 1 次/5 s，突发 20 次 |
| GET | `seller-analytics-api.wildberries.ru/api/v1/analytics/brand-share` | Get Report | 1 次/5 s，突发 20 次 |

### Blocked Items

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `seller-analytics-api.wildberries.ru/api/v1/analytics/banned-products/blocked` | Get Report | 1 次/10 s，突发 6 次 |

### Returns and Item Movement Report

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `seller-analytics-api.wildberries.ru/api/analytics/v1/item-returns` | Get Report | 1 次/1 min，突发 10 次 |

## 13-finances · Documents and Accounting（11）

### Balance

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `finance-api.wildberries.ru/api/v1/account/balance` | Get Seller Balance | 1 次/1 min，突发 1 次 |

### Financial Reports

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| POST | `finance-api.wildberries.ru/api/finance/v1/sales-reports/list` | Sales Reports List | 1 次/1 min，突发 1 次 |
| POST | `finance-api.wildberries.ru/api/finance/v1/sales-reports/detailed/{reportId}` | Details for the Sales Reports by Report ID | 1 次/1 min，突发 1 次 |
| POST | `finance-api.wildberries.ru/api/finance/v1/sales-reports/detailed` | Details for the Sales Reports by Period | 1 次/1 min，突发 1 次 |
| POST | `finance-api.wildberries.ru/api/finance/v1/acquiring/list` | Acquiring Expenses Reports List | 1 次/1 min，突发 1 次 |
| POST | `finance-api.wildberries.ru/api/finance/v1/acquiring/detailed/{reportId}` | Details for the Acquiring Expenses Reports by Report ID | 1 次/1 min，突发 1 次 |
| POST | `finance-api.wildberries.ru/api/finance/v1/acquiring/detailed` | Details for the Acquiring Expenses Reports by Period | 1 次/1 min，突发 1 次 |

### Documents

| 方法 | 路径 | 说明 | 限流 |
|---|---|---|---|
| GET | `documents-api.wildberries.ru/api/v1/documents/categories` | Documents Categories | 1 次/10 s，突发 5 次 |
| GET | `documents-api.wildberries.ru/api/v1/documents/list` | Documents List | 1 次/10 s，突发 5 次 |
| GET | `documents-api.wildberries.ru/api/v1/documents/download` | Get Document | 1 次/10 s，突发 5 次 |
| POST | `documents-api.wildberries.ru/api/v1/documents/download/all` | Get Documents | 1 次/5 min，突发 5 次 |
