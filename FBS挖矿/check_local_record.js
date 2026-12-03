function offerIdFromUrl(url) {
  const match = String(url || "").match(/\/offer\/(\d+)/i);
  return match ? match[1] : "";
}

function imageUrls(value) {
  if (Array.isArray(value)) return value.map((item) => (typeof item === "string" ? item : "")).filter(Boolean);
  return typeof value === "string" && value ? [value] : [];
}

const payload = {
  source_platform: "1688",
  source_title: "测试水杯",
  source_url: "https://detail.1688.com/offer/1234567890.html",
  main_images: ["https://cbu01.alicdn.com/img/a.jpg", "https://cbu01.alicdn.com/img/b.jpg"],
  description_images: ["https://cbu01.alicdn.com/img/d.jpg"],
  price_display: 12.5,
  skus: [{
    source_sku_id: "s1",
    price_display: 12.5,
    stock: 8,
    in_stock: true,
    variant_props: { spec_attrs: "红色" },
    sku_image: ["https://cbu01.alicdn.com/img/red.jpg"],
    main_gallery_images: ["https://cbu01.alicdn.com/img/d.jpg"],
    offer_code: "FBS-20261125-ABC12",
    length_mm: 120,
    width_mm: 80,
    height_mm: 50,
    weight_g: 300,
  }],
  raw_params: { 材质: "塑料" },
};

const offerId = offerIdFromUrl(payload.source_url);
if (offerId !== "1234567890") throw new Error("offer id");
if (imageUrls(payload.main_images).length !== 2) throw new Error("main images");
if (imageUrls(payload.skus[0].sku_image)[0] !== "https://cbu01.alicdn.com/img/red.jpg") throw new Error("sku image");
if (payload.skus[0].offer_code !== "FBS-20261125-ABC12") throw new Error("offer code");
if (payload.skus[0].length_mm !== 120) throw new Error("length");
const folder = "FBS挖矿/1688/" + offerId;
if (folder !== "FBS挖矿/1688/1234567890") throw new Error("folder");
console.log("local record mapping ok");
