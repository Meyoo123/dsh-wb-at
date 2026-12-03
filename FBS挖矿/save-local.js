(function (root) {
  function offerIdFromUrl(url) {
    const match = String(url || "").match(/\/offer\/(\d+)/i);
    return match ? match[1] : "";
  }

  function extensionOf(blob, url) {
    const type = (blob && blob.type) || "";
    if (type.includes("png")) return "png";
    if (type.includes("webp")) return "webp";
    if (/\.png($|\?|_)/i.test(url)) return "png";
    if (/\.webp($|\?|_)/i.test(url)) return "webp";
    return "jpg";
  }

  function waitDownload(id) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (state, error) => {
        if (settled || (state !== "complete" && state !== "interrupted")) return;
        settled = true;
        chrome.downloads.onChanged.removeListener(listener);
        if (state === "complete") resolve();
        else reject(new Error(error || "文件没有保存"));
      };
      const listener = (delta) => {
        if (delta.id !== id) return;
        if (delta.state) finish(delta.state.current, delta.error && delta.error.current);
        if (delta.error) finish("interrupted", delta.error.current);
      };
      chrome.downloads.onChanged.addListener(listener);
      chrome.downloads.search({ id }).then((items) => {
        const item = items && items[0];
        finish(item && item.state, item && item.error);
      });
    });
  }

  async function downloadBlob(filename, blob) {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const id = await chrome.downloads.download({
        url: objectUrl,
        filename: filename,
        saveAs: false,
        conflictAction: "overwrite",
      });
      await waitDownload(id);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  async function downloadRemote(filename, url) {
    const id = await chrome.downloads.download({
      url: url,
      filename: filename,
      saveAs: false,
      conflictAction: "overwrite",
    });
    await waitDownload(id);
  }

  async function fetchImageBlob(url) {
    const response = await fetch(url, { credentials: "omit" });
    if (!response.ok) throw new Error("http " + response.status);
    const blob = await response.blob();
    const type = blob.type || "";
    if (type.includes("text/html") || type.includes("application/json")) {
      throw new Error("返回的不是图片");
    }
    return blob;
  }

  async function sha1Hex(blob) {
    const digest = await crypto.subtle.digest("SHA-1", await blob.arrayBuffer());
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function imageUrls(value) {
    if (Array.isArray(value)) return value.map((item) => (typeof item === "string" ? item : "")).filter(Boolean);
    return typeof value === "string" && value ? [value] : [];
  }

  function firstHttpUrl(urls) {
    return urls.find((url) => /^https?:\/\//i.test(url)) || "";
  }

  const WORKBENCH_BASE = "http://127.0.0.1:3000";
  // 主图和规格图共用 30 张，和 workbench/lib/collect-gallery.js 一致。详情图另计，不占这 30 张。
  const GALLERY_SIZE = 30;
  const DETAIL_GALLERY_SIZE = 120;

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  // 阿里图床同一张图常带不同的缩略后缀（.220x220.jpg、_800x800q90.jpg、_.webp），去掉后才能按地址去重，也能拿到原图
  function canonicalImageUrl(url) {
    let value = String(url || "").trim();
    if (value.startsWith("//")) value = "https:" + value;
    value = value.replace(/[?#].*$/, "");
    if (!/alicdn\.com|taobaocdn\.com|mmcdn\.cn/i.test(value)) return value;
    let previous;
    do {
      previous = value;
      value = value
        .replace(/_\.webp$/i, "")
        .replace(/_\d+x\d+(q\d+)?\.(jpe?g|png|webp)$/i, "")
        .replace(/\.\d+x\d+\.(jpe?g|png|webp)$/i, ".$1")
        .replace(/_(sum|b|m)\.(jpe?g|png)$/i, ".$2");
    } while (value !== previous);
    return value;
  }

  /** 按「主图 → 规格图 → 详情图」排出候选图片，按规范化地址去重。 */
  function galleryCandidates(data) {
    const seen = new Set();
    const list = [];
    const push = (url, from) => {
      if (!/^(https?:)?\/\//i.test(url)) return;
      const canonical = canonicalImageUrl(url);
      if (seen.has(canonical)) return;
      seen.add(canonical);
      list.push({ url: canonical, original: url, from });
    };
    imageUrls(data.main_images).forEach((url) => push(url, "main"));
    const skus = Array.isArray(data.skus) ? data.skus : [];
    skus.forEach((sku) => imageUrls(sku && sku.sku_image).forEach((url) => push(url, "sku")));
    skus.forEach((sku) => imageUrls(sku && sku.main_gallery_images).forEach((url) => push(url, "sku")));
    imageUrls(data.description_images).forEach((url) => push(url, "detail"));
    return list;
  }

  async function fetchCandidate(candidate) {
    try {
      return await fetchImageBlob(candidate.url);
    } catch (error) {
      if (candidate.original === candidate.url) throw error;
      return fetchImageBlob(candidate.original);
    }
  }

  function buildRecord(data, offerId) {
    const skus = (Array.isArray(data.skus) ? data.skus : []).map((sku) => ({
      source_sku_id: sku.source_sku_id || "",
      name: sku.variant_props?.spec_attrs || sku.sku_title || sku.prop_path || "默认",
      offer_code: sku.offer_code || "",
      price: sku.price_display ?? null,
      stock: sku.stock ?? null,
      in_stock: sku.in_stock ?? null,
      length_mm: sku.length_mm ?? null,
      width_mm: sku.width_mm ?? null,
      height_mm: sku.height_mm ?? null,
      weight_g: sku.weight_g ?? null,
      variant_props: sku.variant_props || {},
    }));
    return {
      source_platform: "1688",
      source_product_id: offerId,
      source_url: data.source_url || ("https://detail.1688.com/offer/" + offerId + ".html"),
      source_title: data.source_title || "",
      marketplace_platform: data.marketplace_platform || "",
      price_display: data.price_display ?? null,
      skus,
      attributes: data.raw_params && typeof data.raw_params === "object" ? data.raw_params : {},
      collected_at: new Date().toISOString(),
    };
  }

  function imageSummary(count, fromMain, detailCount, skuCount) {
    const skuImages = count - fromMain - detailCount;
    const parts = ["主图 " + fromMain + " 张"];
    if (skuImages > 0) parts.push("规格图 " + skuImages + " 张");
    if (detailCount > 0) parts.push("详情 " + detailCount + " 张");
    return "图片 " + count + " 张（" + parts.join("，") + "）"
      + (count < GALLERY_SIZE ? "，不足 " + GALLERY_SIZE + " 张，页面上不重复的图只有这些" : "")
      + "，规格 " + skuCount + " 条";
  }

  async function workbenchAvailable() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const response = await fetch(WORKBENCH_BASE + "/api/health", { signal: controller.signal, cache: "no-store" });
      return response.ok;
    } catch (_) {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async function workbenchJson(path, options) {
    const response = await fetch(WORKBENCH_BASE + path, options);
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.success === false) {
      throw new Error(body.error || "工作台返回错误（" + response.status + "）");
    }
    return body.data;
  }

  async function saveToWorkbench(data, offerId, candidates) {
    const record = buildRecord(data, offerId);
    const created = await workbenchJson("/api/collect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
    });
    // 工作台按内容去重：同一张图换了地址也只留一张，所以补图要以工作台返回的张数为准。
    // 主图和规格图满 30 张后仍继续收详情图。
    let count = 0;
    let fromMain = 0;
    let primary = 0;
    let detailCount = 0;
    let lastError = "";
    for (const candidate of candidates) {
      const isDetail = candidate.from === "detail";
      if (isDetail) {
        if (detailCount >= DETAIL_GALLERY_SIZE) continue;
      } else if (primary >= GALLERY_SIZE) {
        continue;
      }
      try {
        const blob = await fetchCandidate(candidate);
        const query = "?url=" + encodeURIComponent(candidate.url) + "&from=" + candidate.from;
        const result = await workbenchJson("/api/collect/" + created.id + "/images" + query, {
          method: "POST",
          headers: { "Content-Type": blob.type || "application/octet-stream" },
          body: blob,
        });
        count = result.count;
        if (result.added) {
          if (isDetail) detailCount += 1;
          else primary += 1;
          if (candidate.from === "main") fromMain += 1;
        }
        if (result.full) {
          if (isDetail) detailCount = DETAIL_GALLERY_SIZE;
          else primary = GALLERY_SIZE;
        }
      } catch (error) {
        lastError = error && error.message ? error.message : "上传失败";
      }
    }
    const message = count
      ? "已发送到 dsh-wb-at 采集页：" + imageSummary(count, fromMain, detailCount, record.skus.length) + "。"
      : "已发送到 dsh-wb-at 采集页，但图片没有保存下来：" + (lastError || "下载失败") + "。";
    return {
      target: "workbench",
      id: created.id,
      title: record.source_title,
      price: record.price_display,
      imageCount: count,
      skuCount: record.skus.length,
      warning: count ? "" : message,
      message,
    };
  }

  async function saveToDownloads(data, offerId, candidates) {
    const folder = "FBS挖矿/1688/" + offerId;
    const images = [];
    const hashes = new Set();
    let fromMain = 0;
    let primary = 0;
    let detailCount = 0;
    let lastError = "";
    for (const candidate of candidates) {
      const isDetail = candidate.from === "detail";
      if (isDetail) {
        if (detailCount >= DETAIL_GALLERY_SIZE) continue;
      } else if (primary >= GALLERY_SIZE) {
        continue;
      }
      const fileBase = folder + "/images/img-" + pad2(images.length + 1);
      let file = "";
      try {
        const blob = await fetchCandidate(candidate);
        // 同一张图换了地址，内容还是一样，按 SHA-1 跳过，跟工作台的去重规则一致
        const hash = await sha1Hex(blob);
        if (hashes.has(hash)) continue;
        hashes.add(hash);
        file = fileBase + "." + extensionOf(blob, candidate.url);
        await downloadBlob(file, blob);
      } catch (error) {
        lastError = error && error.message ? error.message : "下载失败";
        // 取不到图片内容时让浏览器直接下载原地址；这种图没法按内容去重，导入工作台时再去一次
        file = "";
        for (const url of new Set([candidate.url, candidate.original])) {
          try {
            await downloadRemote(fileBase + "." + extensionOf(null, url), url);
            file = fileBase + "." + extensionOf(null, url);
            break;
          } catch (_) { /* 换原地址再试 */ }
        }
      }
      if (!file) continue;
      images.push({ url: candidate.url, file, from: candidate.from });
      if (isDetail) detailCount += 1;
      else primary += 1;
      if (candidate.from === "main") fromMain += 1;
    }
    if (!images.length) {
      const sample = firstHttpUrl(candidates.map((candidate) => candidate.url));
      throw new Error("图片没有保存下来：" + (lastError || "下载失败") + (sample ? "。地址 " + sample.slice(0, 160) : ""));
    }
    const record = { ...buildRecord(data, offerId), main_images: images };
    await downloadBlob(
      folder + "/product.json",
      new Blob([JSON.stringify(record, null, 2)], { type: "application/json" }),
    );
    return {
      target: "local",
      folder,
      title: record.source_title,
      price: record.price_display,
      imageCount: images.length,
      skuCount: record.skus.length,
      warning: "",
      message: "工作台未启动，已保存到下载目录的 " + folder + "（" + imageSummary(images.length, fromMain, detailCount, record.skus.length)
        + "）。启动工作台后，在 dsh-wb-at 采集页点「导入本地文件夹」。",
    };
  }

  async function saveCollectedRecord(data) {
    const offerId = offerIdFromUrl(data.source_url || data.source_visit_url) || String(data.source_product_id || "").trim();
    if (!offerId) throw new Error("没有读到商品号");
    const candidates = galleryCandidates(data);
    if (!candidates.length) throw new Error("页面上没有读到商品图片");
    if (await workbenchAvailable()) return saveToWorkbench(data, offerId, candidates);
    return saveToDownloads(data, offerId, candidates);
  }

  async function collectAndSave(onProgress) {
    onProgress?.("正在读取当前商品、规格及媒体素材…");
    const result = await chrome.runtime.sendMessage({ type: "LOCAL_COLLECT_1688" });
    if (!result?.ok) throw new Error(result?.message || "采集失败");
    return result.saved;
  }

  root.Collector1688Save = { offerIdFromUrl, saveCollectedRecord, collectAndSave };
})(typeof globalThis !== "undefined" ? globalThis : this);
