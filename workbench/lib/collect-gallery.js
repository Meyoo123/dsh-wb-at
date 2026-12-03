'use strict';

/** 主图和规格图共用的名额。Wildberries 一张卡片最多也是 30 张，主图按这个数收。 */
const COLLECT_MAIN_GALLERY_SIZE = 30;
/** 详情图另计，不占用上面的 30 张。页面特别长时到此为止，避免一次采集把磁盘写满。 */
const COLLECT_DETAIL_GALLERY_SIZE = 120;

function imageSource(from) {
  return from === 'sku' || from === 'detail' ? from : 'main';
}

/** 这一来源是否已经收满。详情图只和详情图比，主图和规格图合用 30 张。 */
function galleryQuotaFull(images, from) {
  const list = Array.isArray(images) ? images : [];
  if (imageSource(from) === 'detail') {
    return list.filter(image => image && image.from === 'detail').length >= COLLECT_DETAIL_GALLERY_SIZE;
  }
  return list.filter(image => image && image.from !== 'detail').length >= COLLECT_MAIN_GALLERY_SIZE;
}

module.exports = {
  COLLECT_MAIN_GALLERY_SIZE,
  COLLECT_DETAIL_GALLERY_SIZE,
  galleryQuotaFull,
};
