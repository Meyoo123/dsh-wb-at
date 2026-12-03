'use strict';

function mmToCm(mm) {
  return Number.isFinite(mm) ? Math.round(mm) / 10 : null;
}

function cmToMm(cm) {
  return Number.isFinite(cm) ? Math.round(cm * 10) : null;
}

function gToKg(grams) {
  return Number.isFinite(grams) ? Math.round(grams) / 1000 : null;
}

function kgToG(kg) {
  return Number.isFinite(kg) ? Math.round(kg * 1000) : null;
}

function matchSku(list, sku, index) {
  const rows = Array.isArray(list) ? list : [];
  const id = String((sku && sku.source_sku_id) || '');
  if (id) return rows.find(item => String(item.source_sku_id || '') === id) || null;
  const candidate = rows[index];
  return candidate && !candidate.source_sku_id ? candidate : null;
}

function applyCollectDimsToProcessSkus(collectSkus, processSkus) {
  return (Array.isArray(processSkus) ? processSkus : []).map((sku, index) => {
    const source = matchSku(collectSkus, sku, index);
    if (!source) return sku;
    return {
      ...sku,
      length_cm: mmToCm(source.length_mm),
      width_cm: mmToCm(source.width_mm),
      height_cm: mmToCm(source.height_mm),
      weight_kg: gToKg(source.weight_g),
    };
  });
}

function applyProcessDimsToCollectSkus(processSkus, collectSkus) {
  return (Array.isArray(collectSkus) ? collectSkus : []).map((sku, index) => {
    const source = matchSku(processSkus, sku, index);
    if (!source) return sku;
    return {
      ...sku,
      length_mm: cmToMm(source.length_cm),
      width_mm: cmToMm(source.width_cm),
      height_mm: cmToMm(source.height_cm),
      weight_g: kgToG(source.weight_kg),
    };
  });
}

module.exports = {
  mmToCm,
  cmToMm,
  gToKg,
  kgToG,
  applyCollectDimsToProcessSkus,
  applyProcessDimsToCollectSkus,
};
