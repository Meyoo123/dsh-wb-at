(function () {
  const params = new URLSearchParams(location.search);
  const channel = params.get("channel") || "";
  const ozonIcon = chrome.runtime.getURL("assets/platform-ozon.png");
  const wbIcon = chrome.runtime.getURL("assets/platform-wildberries.png");
  const state = {
    platform: "ozon",
    record: null,
    rows: [],
    poolImages: [],
    poolVideos: [],
    picker: null,
  };

  const app = document.getElementById("app");
  const body = document.getElementById("fine-body");
  const statusNode = document.getElementById("fine-status");
  const subNode = document.getElementById("fine-sub");
  const saveButton = document.querySelector('[data-action="save"]');

  document.querySelector('[data-icon="ozon"]').src = ozonIcon;
  document.querySelector('[data-icon="wb"]').src = wbIcon;

  function postToHost(payload) {
    parent.postMessage({ channel, ...payload }, "*");
  }

  function mmToCm(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? String(Math.round(number / 10 * 10) / 10) : "";
  }

  function cmToMm(value) {
    const number = Number(String(value || "").trim().replace(",", "."));
    return Number.isFinite(number) && number > 0 ? Math.round(number * 10) : null;
  }

  function numOrEmpty(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? String(number) : "";
  }

  function urls(value) {
    if (Array.isArray(value)) {
      return value.map((item) => {
        if (typeof item === "string") return item;
        return item && (item.video_url || item.url || item.cover_url) || "";
      }).filter(Boolean);
    }
    return typeof value === "string" && value ? [value] : [];
  }

  function skuName(sku) {
    if (!sku || typeof sku !== "object") return "";
    if (sku.variant_props && sku.variant_props.spec_attrs) return String(sku.variant_props.spec_attrs);
    if (sku.sku_title) return String(sku.sku_title);
    if (sku.prop_path) return String(sku.prop_path);
    const props = sku.variant_props && typeof sku.variant_props === "object" ? Object.values(sku.variant_props) : [];
    return props.filter(Boolean).join(" ") || "默认";
  }

  function randomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const date = new Date();
    const stamp = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("");
    let suffix = "";
    for (let i = 0; i < 5; i += 1) suffix += chars[Math.floor(Math.random() * chars.length)];
    return "FBS-" + stamp + "-" + suffix;
  }

  function unique(list) {
    return Array.from(new Set((list || []).filter(Boolean)));
  }

  function videoItems(value) {
    if (!Array.isArray(value)) return [];
    return value.map((item) => {
      if (typeof item === "string") return { video_url: item, cover_url: "" };
      const url = item && (item.video_url || item.url) || "";
      return url ? { video_url: url, cover_url: item.cover_url || "" } : null;
    }).filter(Boolean);
  }

  function setStatus(text, kind) {
    body.innerHTML = '<p class="fine-status' + (kind === "error" ? " is-error" : "") + '">' + escapeHtml(text) + "</p>";
    saveButton.disabled = true;
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function platformLabel() {
    return state.platform === "wildberries" ? "WB" : "OZON";
  }

  function syncSubtitle() {
    const title = state.record && state.record.source_title ? state.record.source_title : "";
    subNode.textContent = title
      ? "配置完成后，发送到 dsh-wb-at 采集页（" + platformLabel() + "） · " + title
      : "配置完成后，发送到 dsh-wb-at 采集页（" + platformLabel() + "）";
  }

  function rowsFromRecord(record) {
    const skus = Array.isArray(record.skus) && record.skus.length ? record.skus : [{
      source_sku_id: "default",
      variant_props: { spec_attrs: "默认" },
      sku_image: record.main_images,
      price_display: record.price_display,
    }];
    const interiors = urls(record.description_images);
    const videos = videoItems(record.videos);
    return skus.map((sku, index) => ({
      id: String(sku.source_sku_id || ("sku-" + (index + 1))),
      selected: false,
      name: skuName(sku),
      images: urls(sku.sku_image).slice(),
      interior: urls(sku.main_gallery_images).length ? urls(sku.main_gallery_images) : interiors.slice(),
      videos: videoItems(sku.videos).length ? videoItems(sku.videos) : videos.slice(),
      article: sku.offer_code || randomCode(),
      price: sku.price_display == null ? "" : String(sku.price_display),
      length_cm: mmToCm(sku.length_mm),
      width_cm: mmToCm(sku.width_mm),
      height_cm: mmToCm(sku.height_mm),
      weight_g: numOrEmpty(sku.weight_g),
      stock: sku.stock,
      in_stock: sku.in_stock,
    }));
  }

  function mediaButton(kind, row) {
    if (kind === "videos") {
      const first = row.videos[0];
      const count = row.videos.length;
      if (!count) return '<button type="button" class="media is-empty" data-open="' + kind + '">暂无视频</button>';
      const cover = first.cover_url || "";
      return '<button type="button" class="media" data-open="' + kind + '">' +
        (cover ? '<img src="' + escapeHtml(cover) + '" alt="">' : "<span>视频</span>") +
        '<span class="badge">' + count + "</span></button>";
    }
    const list = kind === "interior" ? row.interior : row.images;
    if (!list.length) return '<button type="button" class="media is-empty" data-open="' + kind + '">添加</button>';
    return '<button type="button" class="media" data-open="' + kind + '">' +
      '<img src="' + escapeHtml(list[0]) + '" alt="">' +
      '<span class="badge">' + list.length + "</span></button>";
  }

  function renderEditor() {
    const query = (document.getElementById("sku-query") || {}).value || "";
    body.innerHTML =
      '<div class="variant-bar">' +
        "<h2>变体设置</h2>" +
        '<input id="sku-query" class="search" placeholder="搜索sku 分词" value="' + escapeHtml(query) + '">' +
        '<button type="button" class="btn-gold" data-action="add">添加变体</button>' +
        '<button type="button" class="btn-text" data-action="delete">批量删除</button>' +
      "</div>" +
      '<div class="table-wrap"><table><thead><tr>' +
        '<th><input type="checkbox" data-action="check-all"></th>' +
        "<th>序号</th>" +
        "<th>SKU区分词</th>" +
        '<th>图片<div class="th-actions"><button type="button" data-copy="images" data-scope="all">同备行</button><button type="button" data-copy="images" data-scope="selected">同发行</button></div></th>' +
        '<th>店内图<div class="th-actions"><button type="button" data-copy="interior" data-scope="all">同备行</button><button type="button" data-copy="interior" data-scope="selected">同发行</button></div></th>' +
        '<th>视频<div class="th-actions"><button type="button" data-copy="videos" data-scope="all">同备行</button><button type="button" data-copy="videos" data-scope="selected">同发行</button></div></th>' +
        '<th>货号<div class="th-actions"><button type="button" data-action="gen-all">一键生成</button></div></th>' +
        '<th>价格<div class="th-actions"><button type="button" data-copy="price" data-scope="all">同备行</button></div></th>' +
        '<th>长(cm)<div class="th-actions"><button type="button" data-copy="size" data-scope="all">同备行</button></div></th>' +
        "<th>宽(cm)</th><th>高(cm)</th><th>重量(g)</th>" +
      "</tr></thead><tbody>" +
      state.rows.map((row, index) => {
        const hidden = query && !String(row.name).toLowerCase().includes(query.toLowerCase()) && !String(row.article).toLowerCase().includes(query.toLowerCase());
        return '<tr data-row="' + index + '"' + (hidden ? ' class="row-hidden"' : "") + ">" +
          '<td><input type="checkbox" data-field="selected"' + (row.selected ? " checked" : "") + "></td>" +
          "<td>" + (index + 1) + "</td>" +
          '<td><input class="name-input" data-field="name" value="' + escapeHtml(row.name) + '"></td>' +
          "<td>" + mediaButton("images", row) + "</td>" +
          "<td>" + mediaButton("interior", row) + "</td>" +
          "<td>" + mediaButton("videos", row) + "</td>" +
          '<td><input class="code-input" data-field="article" value="' + escapeHtml(row.article) + '"></td>' +
          '<td><input class="num-input" data-field="price" value="' + escapeHtml(row.price) + '"></td>' +
          '<td><input class="num-input" data-field="length_cm" value="' + escapeHtml(row.length_cm) + '"></td>' +
          '<td><input class="num-input" data-field="width_cm" value="' + escapeHtml(row.width_cm) + '"></td>' +
          '<td><input class="num-input" data-field="height_cm" value="' + escapeHtml(row.height_cm) + '"></td>' +
          '<td><input class="num-input" data-field="weight_g" value="' + escapeHtml(row.weight_g) + '"></td>' +
        "</tr>";
      }).join("") +
      "</tbody></table></div>" +
      '<div class="picker" hidden id="picker"><div class="picker-card">' +
        "<h3 id='picker-title'>选择素材</h3>" +
        '<div class="picker-grid" id="picker-grid"></div>' +
        '<div class="picker-actions">' +
          '<button type="button" class="btn-ghost" data-action="picker-cancel">取消</button>' +
          '<button type="button" class="btn-gold" data-action="picker-ok">确定</button>' +
        "</div></div></div>";
    saveButton.disabled = false;
    syncSubtitle();
  }

  function readRowInputs() {
    body.querySelectorAll("tr[data-row]").forEach((tr) => {
      const row = state.rows[Number(tr.dataset.row)];
      if (!row) return;
      tr.querySelectorAll("[data-field]").forEach((input) => {
        if (input.type === "checkbox") row[input.dataset.field] = input.checked;
        else row[input.dataset.field] = input.value;
      });
    });
  }

  function copyField(field, scope) {
    readRowInputs();
    const source = scope === "selected"
      ? state.rows.find((row) => row.selected) || state.rows[0]
      : state.rows[0];
    if (!source) return;
    const targets = scope === "selected" ? state.rows.filter((row) => row.selected) : state.rows;
    const keys = field === "size"
      ? ["length_cm", "width_cm", "height_cm", "weight_g"]
      : [field];
    targets.forEach((row) => {
      keys.forEach((key) => {
        row[key] = Array.isArray(source[key]) ? source[key].slice() : source[key];
      });
    });
    renderEditor();
  }

  function openPicker(rowIndex, kind) {
    readRowInputs();
    const row = state.rows[rowIndex];
    if (!row) return;
    const picker = document.getElementById("picker");
    const grid = document.getElementById("picker-grid");
    const title = document.getElementById("picker-title");
    state.picker = { rowIndex, kind };
    title.textContent = kind === "videos" ? "选择视频" : (kind === "interior" ? "选择店内图" : "选择图片");
    const selected = new Set(kind === "videos" ? row.videos.map((item) => item.video_url) : (kind === "interior" ? row.interior : row.images));
    const items = kind === "videos" ? state.poolVideos : state.poolImages;
    grid.innerHTML = items.length ? items.map((item) => {
      const value = typeof item === "string" ? item : item.video_url;
      const cover = typeof item === "string" ? item : (item.cover_url || "");
      const on = selected.has(value);
      return '<label class="' + (on ? "is-on" : "") + '"><input type="checkbox" value="' + escapeHtml(value) + '"' + (on ? " checked" : "") + ">" +
        (kind === "videos"
          ? (cover ? '<img src="' + escapeHtml(cover) + '" alt="">' : "<video src=\"" + escapeHtml(value) + "\"></video>")
          : '<img src="' + escapeHtml(value) + '" alt="">') +
        "</label>";
    }).join("") : "<p>当前商品没有可选用的素材</p>";
    picker.hidden = false;
  }

  function applyPicker() {
    if (!state.picker) return;
    const { rowIndex, kind } = state.picker;
    const row = state.rows[rowIndex];
    const checked = Array.from(document.querySelectorAll("#picker-grid input:checked")).map((input) => input.value);
    if (kind === "videos") {
      const byUrl = new Map(state.poolVideos.map((item) => [item.video_url, item]));
      row.videos = checked.map((url) => byUrl.get(url) || { video_url: url, cover_url: "" });
    } else if (kind === "interior") {
      row.interior = checked;
    } else {
      row.images = checked;
    }
    document.getElementById("picker").hidden = true;
    state.picker = null;
    renderEditor();
  }

  function buildSaveRecord() {
    readRowInputs();
    const record = state.record || {};
    const prices = state.rows.map((row) => Number(row.price)).filter((value) => Number.isFinite(value) && value > 0);
    return {
      ...record,
      marketplace_platform: state.platform,
      price_display: prices.length ? Math.min(...prices) : record.price_display,
      skus: state.rows.map((row) => ({
        source_sku_id: row.id,
        sku_title: row.name,
        offer_code: row.article,
        variant_props: { spec_attrs: row.name },
        price_display: row.price === "" ? null : Number(row.price),
        stock: row.stock,
        in_stock: row.in_stock,
        sku_image: row.images,
        main_gallery_images: row.interior,
        videos: row.videos,
        length_mm: cmToMm(row.length_cm),
        width_mm: cmToMm(row.width_cm),
        height_mm: cmToMm(row.height_cm),
        weight_g: row.weight_g === "" ? null : Number(row.weight_g),
      })),
    };
  }

  async function loadRecord() {
    setStatus("正在读取当前商品、规格及媒体素材…");
    const result = await chrome.runtime.sendMessage({ type: "LOCAL_FINE_SCRAPE" });
    if (!result?.ok) throw new Error(result?.message || "读取商品失败");
    state.record = result.record;
    state.rows = rowsFromRecord(result.record);
    state.poolImages = unique([
      ...urls(result.record.main_images),
      ...urls(result.record.description_images),
      ...(result.record.skus || []).flatMap((sku) => urls(sku.sku_image)),
    ]);
    state.poolVideos = videoItems(result.record.videos);
    renderEditor();
  }

  app.addEventListener("click", async (event) => {
    const platform = event.target.closest("[data-platform]");
    if (platform) {
      state.platform = platform.dataset.platform;
      app.querySelectorAll("[data-platform]").forEach((node) => node.classList.toggle("is-active", node === platform));
      syncSubtitle();
      return;
    }
    const action = event.target.closest("[data-action]");
    if (action) {
      const name = action.dataset.action;
      if (name === "close") {
        postToHost({ type: "GOLDMINER_FINE_CLOSE" });
        return;
      }
      if (name === "add") {
        readRowInputs();
        const sample = state.rows[0] || {};
        state.rows.push({
          id: "new-" + Date.now(),
          selected: false,
          name: "",
          images: (sample.images || []).slice(),
          interior: (sample.interior || []).slice(),
          videos: (sample.videos || []).slice(),
          article: randomCode(),
          price: sample.price || "",
          length_cm: sample.length_cm || "",
          width_cm: sample.width_cm || "",
          height_cm: sample.height_cm || "",
          weight_g: sample.weight_g || "",
          stock: null,
          in_stock: null,
        });
        renderEditor();
        return;
      }
      if (name === "delete") {
        readRowInputs();
        const kept = state.rows.filter((row) => !row.selected);
        if (kept.length === state.rows.length) return;
        if (!kept.length) return;
        state.rows = kept;
        renderEditor();
        return;
      }
      if (name === "gen-all") {
        readRowInputs();
        state.rows.forEach((row) => { row.article = randomCode(); });
        renderEditor();
        return;
      }
      if (name === "check-all") {
        const checked = action.checked;
        state.rows.forEach((row) => { row.selected = checked; });
        body.querySelectorAll('tr[data-row] [data-field="selected"]').forEach((input) => { input.checked = checked; });
        return;
      }
      if (name === "picker-cancel") {
        document.getElementById("picker").hidden = true;
        state.picker = null;
        return;
      }
      if (name === "picker-ok") {
        applyPicker();
        return;
      }
      if (name === "save") {
        saveButton.disabled = true;
        try {
          const result = await chrome.runtime.sendMessage({ type: "LOCAL_FINE_SAVE", record: buildSaveRecord() });
          if (!result?.ok) throw new Error(result?.message || "保存失败");
          const saved = result.saved || {};
          const warning = saved.warning || (saved.target === "local" ? saved.message : "");
          postToHost({ type: "GOLDMINER_FINE_SAVED", platform: state.platform, warning });
        } catch (error) {
          saveButton.disabled = false;
          subNode.textContent = error?.message || "保存失败";
        }
      }
      return;
    }
    const copy = event.target.closest("[data-copy]");
    if (copy) {
      copyField(copy.dataset.copy, copy.dataset.scope || "all");
      return;
    }
    const open = event.target.closest("[data-open]");
    if (open) {
      const tr = open.closest("tr[data-row]");
      if (tr) openPicker(Number(tr.dataset.row), open.dataset.open);
    }
  });

  app.addEventListener("change", (event) => {
    const label = event.target.closest("#picker-grid label");
    if (label && event.target.matches("input[type='checkbox']")) {
      label.classList.toggle("is-on", event.target.checked);
    }
  });

  app.addEventListener("input", (event) => {
    if (event.target.id === "sku-query") {
      const query = event.target.value.toLowerCase();
      body.querySelectorAll("tr[data-row]").forEach((tr) => {
        const row = state.rows[Number(tr.dataset.row)];
        const hit = !query || String(row?.name || "").toLowerCase().includes(query) || String(row?.article || "").toLowerCase().includes(query);
        tr.classList.toggle("row-hidden", !hit);
      });
    }
  });

  app.addEventListener("pointerdown", (event) => {
    if (!event.target.closest("[data-drag-handle]")) return;
    if (event.target.closest("button, input, a")) return;
    postToHost({
      type: "GOLDMINER_FINE_WINDOW",
      action: "move",
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
    });
  });

  window.addEventListener("message", (event) => {
    if (!event.data || event.data.channel !== channel) return;
    if (event.data.type === "GOLDMINER_FINE_REOPEN") {
      loadRecord().catch((error) => setStatus(error?.message || "读取商品失败", "error"));
    }
  });

  postToHost({ type: "GOLDMINER_FINE_READY", windowVersion: 2 });
  loadRecord().catch((error) => setStatus(error?.message || "读取商品失败", "error"));
})();
