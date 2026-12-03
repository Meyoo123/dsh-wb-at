const OFFSCREEN_REQUEST_TYPE = 'GOLDMINER_OFFSCREEN_TRANSFORM_AND_UPLOAD';
const OFFSCREEN_PORT_NAME = 'goldminer-aspect-image-offscreen';
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const preparedImages = new Map();
const ALLOWED_SOURCE_HOST_SUFFIXES = [
  'taobao.com', 'tmall.com', 'tmall.hk', '1688.com', 'yangkeduo.com',
  'pinduoduo.com', 'pddpic.com', 'alicdn.com', 'mmcdn.cn',
  'amazon.com', 'amazon.co.uk', 'amazon.de', 'amazon.fr', 'amazon.it',
  'amazon.es', 'amazon.ca', 'amazon.com.mx', 'amazon.com.br', 'amazon.co.jp',
  'media-amazon.com', 'images-amazon.com', 'ssl-images-amazon.com',
  'wildberries.ru', 'wbbasket.ru', 'wbcontent.net', 'ozon.ru', 'ozone.ru',
  'goldmineragent.cn', 'assets.goldmineragent.cn', 'assets-dev.goldmineragent.cn',
];

function trimString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function buildFileName(value) {
  const normalized = trimString(value).replace(/\.[^.]+$/, '') || `image-${Date.now()}`;
  return `${normalized}-3x4.jpg`;
}

function isAllowedSourceUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return ALLOWED_SOURCE_HOST_SUFFIXES.some(
      (suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`),
    );
  } catch (_) {
    return false;
  }
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function transformImage(request) {
  if (!isAllowedSourceUrl(request.source_url)) {
    throw new Error('图片来源不在插件允许的域名范围内');
  }
  const response = await fetchWithTimeout(request.source_url, 30_000);
  if (!response.ok) {
    throw new Error(`读取原图失败 (${response.status})`);
  }
  if (!isAllowedSourceUrl(response.url)) {
    throw new Error('图片重定向目标不在插件允许的域名范围内');
  }
  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > MAX_IMAGE_BYTES) {
    throw new Error('图片超过 20MB 限制');
  }
  const sourceBlob = await response.blob();
  if (!sourceBlob.size || sourceBlob.size > MAX_IMAGE_BYTES) {
    throw new Error(sourceBlob.size ? '图片超过 20MB 限制' : '图片内容为空');
  }

  const bitmap = await createImageBitmap(sourceBlob);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) {
      throw new Error('图片尺寸无效或超过 4000 万像素限制');
    }
    const targetRatio = 3 / 4;
    const maxLongSide = Math.max(1, Math.min(1600, Number(request.max_long_side) || 1600));
    if (
      Math.abs(bitmap.width / bitmap.height - targetRatio) <= 0.004 &&
      Math.max(bitmap.width, bitmap.height) <= maxLongSide &&
      (sourceBlob.type === 'image/jpeg' || sourceBlob.type === 'image/jpg')
    ) {
      return {
        blob: sourceBlob,
        width: bitmap.width,
        height: bitmap.height,
        fileName: buildFileName(request.file_name),
      };
    }
    let outputWidth = bitmap.width;
    let outputHeight = Math.round(outputWidth / targetRatio);
    if (outputHeight < bitmap.height) {
      outputHeight = bitmap.height;
      outputWidth = Math.round(outputHeight * targetRatio);
    }
    const scale = Math.min(1, maxLongSide / Math.max(outputWidth, outputHeight));
    const sourceWidth = Math.max(1, Math.round(bitmap.width * scale));
    const sourceHeight = Math.max(1, Math.round(bitmap.height * scale));
    const width = Math.max(1, Math.round(outputWidth * scale));
    const height = Math.max(1, Math.round(outputHeight * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('浏览器插件无法创建图片画布');
    }
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(
      bitmap,
      Math.round((width - sourceWidth) / 2),
      Math.round((height - sourceHeight) / 2),
      sourceWidth,
      sourceHeight,
    );
    const blob = await canvas.convertToBlob({
      type: 'image/jpeg',
      quality: Math.max(0.1, Math.min(1, Number(request.quality) || 0.92)),
    });
    return {
      blob,
      width,
      height,
      fileName: buildFileName(request.file_name),
    };
  } finally {
    bitmap.close();
  }
}

async function uploadToCos(upload, blob) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let response = null;
    try {
      response = await fetch(upload.url, {
        method: 'PUT',
        headers: upload.required_headers || {},
        body: blob,
      });
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('上传 COS 失败');
    }
    if (response?.ok) {
      return;
    }
    if (response) {
      lastError = new Error(`上传 COS 失败 (${response.status})`);
      if (response.status !== 408 && response.status !== 429 && response.status < 500) {
        throw lastError;
      }
    }
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 300 * (2 ** attempt) + Math.floor(Math.random() * 150)));
    }
  }
  throw lastError || new Error('上传 COS 失败');
}

async function handleOffscreenRequest(request) {
  const taskId = trimString(request.task_id);
  if (!taskId) {
    throw new Error('插件图片任务 ID 无效');
  }
  if (request.operation === 'prepare') {
    const transformed = await transformImage(request);
    preparedImages.set(taskId, transformed);
    return {
      task_id: taskId,
      source_asset_id: request.source_asset_id,
      file_name: transformed.fileName,
      mime_type: transformed.blob.type,
      file_size_bytes: transformed.blob.size,
      width: transformed.width,
      height: transformed.height,
    };
  }
  if (request.operation === 'upload') {
    const transformed = preparedImages.get(taskId);
    if (!transformed) {
      throw new Error('插件图片转换结果已失效');
    }
    if (!request.upload?.url || request.upload?.body_mode !== 'raw') {
      throw new Error('服务器未返回可用的 COS 上传票据');
    }
    await uploadToCos(request.upload, transformed.blob);
    preparedImages.delete(taskId);
    return { task_id: taskId, uploaded: true };
  }
  if (request.operation === 'release') {
    preparedImages.delete(taskId);
    return { task_id: taskId, released: true };
  }
  throw new Error('插件图片任务操作无效');
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request?.type !== OFFSCREEN_REQUEST_TYPE) {
    return false;
  }
  handleOffscreenRequest(request)
    .then((result) => sendResponse({ success: true, result }))
    .catch((error) => {
      sendResponse({
        success: false,
        error: error instanceof Error ? error.message : '插件图片处理失败',
      });
    });
  return true;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== OFFSCREEN_PORT_NAME) {
    return;
  }
  let disconnected = false;
  const heartbeat = setInterval(() => {
    if (!disconnected) {
      port.postMessage({ type: 'heartbeat' });
    }
  }, 20_000);
  port.onDisconnect.addListener(() => {
    disconnected = true;
    clearInterval(heartbeat);
  });
  port.onMessage.addListener((request) => {
    if (request?.type !== OFFSCREEN_REQUEST_TYPE) {
      return;
    }
    handleOffscreenRequest(request)
      .then((result) => {
        if (!disconnected) {
          port.postMessage({ success: true, result });
        }
      })
      .catch((error) => {
        if (!disconnected) {
          port.postMessage({
            success: false,
            error: error instanceof Error ? error.message : '插件图片处理失败',
          });
        }
      })
      .finally(() => {
        clearInterval(heartbeat);
      });
  });
});
