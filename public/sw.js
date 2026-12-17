// 构建时注入本次发布的版本、入口 HTML 摘要及全部构建脚本/样式的 SHA-256 完整性清单。其他贴图和音频随使用缓存。
const scope = self.registration.scope;
const prefix = 'overcontrol:' + scope + ':';
const buildHash = '__BUILD_HASH__';
const entryScript = '__ENTRY_SCRIPT__';
const entryHtmlSha256 = '__ENTRY_HTML_SHA256__';
const assetDigests = /* BUILD_ASSET_DIGESTS */ {};
const version = prefix + buildHash;
const shell = [
  'manifest.webmanifest', 'favicon.ico', 'apple-touch-icon.png', 'icon-192.png',
  'icon-512.png', 'icon-maskable-512.png', 'assets/brand/overcontrol_logo.webp',
  'assets/hd2d/portrait_laozhou.webp', 'assets/hd2d/engineer_hover_hero.webp',
  'assets/hd2d/home_act1_patrol_hd2d.webp',
  /* BUILD_SHELL */
];
const immutableShellAssets = new Set(
  shell.filter(path => /^assets\/.*-[A-Za-z0-9_-]{6,}\.(js|css)$/.test(path))
);

const JS_MIME_TYPES = new Set([
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'text/ecmascript',
  'application/ecmascript',
]);

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

function sha256FallbackHex(bytes) {
  const bitLen = bytes.length * 8;
  const paddedLen = ((bytes.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  buf[paddedLen - 8] = (hi >>> 24) & 0xff;
  buf[paddedLen - 7] = (hi >>> 16) & 0xff;
  buf[paddedLen - 6] = (hi >>> 8) & 0xff;
  buf[paddedLen - 5] = hi & 0xff;
  buf[paddedLen - 4] = (lo >>> 24) & 0xff;
  buf[paddedLen - 3] = (lo >>> 16) & 0xff;
  buf[paddedLen - 2] = (lo >>> 8) & 0xff;
  buf[paddedLen - 1] = lo & 0xff;
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = ((buf[off + i * 4] << 24) | (buf[off + i * 4 + 1] << 16) | (buf[off + i * 4 + 2] << 8) | buf[off + i * 4 + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(v => v.toString(16).padStart(8, '0')).join('');
}

async function computeSha256Hex(arrayBuffer) {
  if (typeof crypto !== 'undefined' && crypto?.subtle?.digest) {
    const digest = await crypto.subtle.digest('SHA-256', arrayBuffer);
    const view = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < view.length; i++) hex += view[i].toString(16).padStart(2, '0');
    return hex;
  }
  return sha256FallbackHex(new Uint8Array(arrayBuffer));
}

function parseMimeType(response) {
  const raw = response?.headers?.get?.('content-type') || '';
  return raw.split(';')[0].trim().toLowerCase();
}

/** 仅按流读取前 maxBytes 字节后立即取消下游流，避免为检测兜底 HTML 缓冲整段大文件（P2-R4-01）。 */
async function readPrefixBytes(response, maxBytes = 1024) {
  const clone = response.clone();
  if (clone.body && typeof clone.body.getReader === 'function') {
    const reader = clone.body.getReader();
    const out = new Uint8Array(maxBytes);
    let offset = 0;
    try {
      while (offset < maxBytes) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        const take = Math.min(value.byteLength, maxBytes - offset);
        out.set(value.subarray(0, take), offset);
        offset += take;
        if (offset >= maxBytes) break;
      }
    } finally {
      try {
        // W3C Streams tee 分支取消若 await 会等待另一未消费分支而死锁，必须异步非阻塞取消并释放锁
        void reader.cancel().catch(() => {});
      } catch {
        // ignore cancel error
      }
    }
    return out.subarray(0, offset);
  }
  const buf = await clone.arrayBuffer();
  return new Uint8Array(buf, 0, Math.min(buf.byteLength, maxBytes));
}

function looksLikeHtmlPrefix(bytes) {
  let start = 0;
  // 跳过 UTF-8 BOM（EF BB BF）
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }
  let text = '';
  for (let i = start; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
  // 循环跳过前置空白与前置 HTML 注释，识别真实 HTML 兜底页（P2-R4-01）
  let cursor = 0;
  while (cursor < text.length) {
    while (cursor < text.length && /\s/.test(text[cursor])) cursor++;
    if (text.startsWith('<!--', cursor)) {
      const end = text.indexOf('-->', cursor + 4);
      if (end < 0) return true; // 仅以 HTML 注释占满前段，高度可疑
      cursor = end + 3;
      continue;
    }
    break;
  }
  const rest = text.slice(cursor);
  // 首段全为空白或未闭合注释不可能是合法脚本/样式/清单/媒体文件，一律判为异常响应
  if (!rest) return true;
  return /^(?:<!doctype\s+html\b|<html\b|<head\b|<body\b|<meta\b|<title\b|<script\b)/i.test(rest);
}

/** 校验无明确 MIME 的二进制媒体魔数，拒绝伪装或未知无头响应污染缓存（P2-R4-01）。 */
function matchesBinaryMagic(path, bytes) {
  if (/\.png$/i.test(path)) {
    return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (/\.webp$/i.test(path)) {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    );
  }
  if (/\.ico$/i.test(path)) {
    return bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x00 && (bytes[2] === 0x01 || bytes[2] === 0x02) && bytes[3] === 0x00;
  }
  if (/\.m4a$/i.test(path)) {
    return bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  }
  if (/\.mp3$/i.test(path)) {
    return (
      (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
      (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
    );
  }
  if (/\.ogg$/i.test(path)) {
    return bytes.length >= 4 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
  }
  if (/\.wav$/i.test(path)) {
    return bytes.length >= 4 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  }
  return false;
}

/**
 * 按引号边界逐属性解析 <script> 标签，剥离注释与 <template>，
 * 校验可执行脚本 type 并按当前 scope 严格比对完整入口 URL（P1-R4-01）。
 */
function parseHtmlAttributes(attrText) {
  const attrs = Object.create(null);
  let i = 0;
  const len = attrText.length;
  while (i < len) {
    while (i < len && /[\s/]/.test(attrText[i])) i++;
    if (i >= len) break;
    const nameStart = i;
    while (i < len && !/[\s=/>"']/.test(attrText[i])) i++;
    const name = attrText.slice(nameStart, i).toLowerCase();
    if (!name) {
      i++;
      continue;
    }
    while (i < len && /\s/.test(attrText[i])) i++;
    let value = '';
    if (attrText[i] === '=') {
      i++;
      while (i < len && /\s/.test(attrText[i])) i++;
      const quote = attrText[i];
      if (quote === '"' || quote === "'") {
        i++;
        const valStart = i;
        while (i < len && attrText[i] !== quote) i++;
        value = attrText.slice(valStart, i);
        if (i < len) i++;
      } else {
        const valStart = i;
        while (i < len && !/[\s>]/.test(attrText[i])) i++;
        value = attrText.slice(valStart, i);
      }
    }
    if (!(name in attrs)) attrs[name] = value;
  }
  return attrs;
}

function hasMatchingEntryScript(htmlText, scriptPath) {
  const cleaned = htmlText
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, '');
  const scopeUrl = new URL(scope);
  const expectedHref = new URL(scriptPath, scopeUrl).href;
  const tagRe = /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  let match;
  while ((match = tagRe.exec(cleaned)) !== null) {
    const attrs = parseHtmlAttributes(match[1] || '');
    const rawSrc = (attrs.src || '').trim();
    if (!rawSrc) continue;
    const rawType = (attrs.type || '').trim().toLowerCase().split(';')[0].trim();
    if (rawType && rawType !== 'module' && !JS_MIME_TYPES.has(rawType)) continue;
    try {
      const resolved = new URL(rawSrc, scopeUrl);
      if (resolved.search || resolved.hash) continue;
      if (resolved.href === expectedHref) return true;
    } catch {
      // ignore malformed URL
    }
  }
  return false;
}

/**
 * 统一校验安装期与读取期自愈的离线资源（P0-R4-01 / P2-R4-01）：
 * 1. JS/MJS 必须具合法 JavaScript MIME，CSS 必须为 text/css，拒绝缺失或 text/plain；
 * 2. 即使声明合法 MIME，也通过流式前缀拦截 HTML 兜底页；
 * 3. 构建产物若在 assetDigests 中登记了 SHA-256 摘要，必须逐字节匹配；
 * 4. 音频/图片若缺 MIME 或为通用 octet-stream，须通过二进制魔数校验，否则拒绝污染缓存。
 */
async function isValidAssetResponse(path, response) {
  if (!response || response.status !== 200 || response.redirected) return false;
  const mime = parseMimeType(response);
  if (mime === 'text/html' || mime === 'application/xhtml+xml') return false;

  const isJs = /\.(?:js|mjs)$/i.test(path);
  const isCss = /\.css$/i.test(path);
  const isManifest = /\.webmanifest$/i.test(path);
  const isAudio = /\.(?:m4a|mp3|ogg|wav)$/i.test(path);
  const isImage = /\.(?:png|webp|ico|jpg|jpeg|svg)$/i.test(path);

  if (isJs) {
    if (!JS_MIME_TYPES.has(mime)) return false;
  } else if (isCss) {
    if (mime !== 'text/css') return false;
  } else if (isManifest) {
    if (mime && mime !== 'application/manifest+json' && mime !== 'application/json') return false;
  } else if (isAudio) {
    if (mime && !mime.startsWith('audio/') && mime !== 'video/mp4' && mime !== 'application/octet-stream') return false;
  } else if (isImage) {
    if (mime && !mime.startsWith('image/') && mime !== 'application/octet-stream') return false;
  }

  // 流式读取前 4 KiB：全资源拦截伪装 HTML 兜底页，无明确 MIME 的音频/图片同步校验二进制魔数（P0-R4-01 / P2-R4-01）
  const prefixBytes = await readPrefixBytes(response, 4096);
  if (prefixBytes.byteLength === 0) return false;
  if (looksLikeHtmlPrefix(prefixBytes)) return false;
  if ((isAudio || isImage) && (!mime || mime === 'application/octet-stream')) {
    if (!matchesBinaryMagic(path, prefixBytes)) return false;
  }
  if (isManifest && !mime) {
    let lead = '';
    for (let i = 0; i < prefixBytes.length; i++) lead += String.fromCharCode(prefixBytes[i]);
    if (!/^\s*\{/.test(lead.replace(/^\uFEFF/, ''))) return false;
  }

  const expectedDigest = Object.prototype.hasOwnProperty.call(assetDigests, path) ? assetDigests[path] : null;
  if (expectedDigest) {
    const actualDigest = await computeSha256Hex(await response.clone().arrayBuffer());
    if (actualDigest !== expectedDigest) return false;
  }
  return true;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    const entryReq = new Request(new URL('./', scope), { cache: 'reload' });
    const htmlResp = await fetch(entryReq);
    if (htmlResp.status !== 200 || htmlResp.redirected) {
      throw new Error(`离线入口获取失败（HTTP ${htmlResp.status}）`);
    }
    const htmlMime = parseMimeType(htmlResp);
    // 生产入口必须明确为 HTML MIME，拒绝 text/plain 等导致离线展示源码的异常响应（P1-R5-01）
    if (htmlMime !== 'text/html' && htmlMime !== 'application/xhtml+xml') {
      throw new Error(`离线入口类型异常（${htmlMime || 'missing'}）`);
    }
    const hasInjectedHtmlSha = Boolean(entryHtmlSha256 && entryHtmlSha256 !== '__ENTRY_HTML_' + 'SHA256__');
    const hasInjectedEntry = Boolean(entryScript && entryScript !== '__ENTRY_' + 'SCRIPT__');
    const hasBuildChunks = shell.some(path => /^assets\/.*\.(js|css)$/.test(path));
    if (hasInjectedHtmlSha) {
      const actualHtmlSha = await computeSha256Hex(await htmlResp.clone().arrayBuffer());
      if (actualHtmlSha !== entryHtmlSha256) {
        throw new Error('离线入口与构建资源版本不一致');
      }
    } else if (hasInjectedEntry) {
      const htmlText = await htmlResp.clone().text();
      if (!hasMatchingEntryScript(htmlText, entryScript)) {
        throw new Error('离线入口与构建资源版本不一致');
      }
    } else if (hasBuildChunks) {
      throw new Error('缺少构建入口脚本声明，拒绝安装不完整离线包');
    }
    // 逐项拉取并严格校验全部预缓存资源，任一资源异常立即中止安装并保留旧版离线包（P0-R4-01）
    const validatedShell = await Promise.all(shell.map(async path => {
      const req = new Request(new URL(path, scope), { cache: 'reload' });
      const resp = await fetch(req);
      if (!(await isValidAssetResponse(path, resp))) {
        throw new Error(`离线资源校验失败（${path}，HTTP ${resp.status}）`);
      }
      return [req, resp];
    }));
    await Promise.all(validatedShell.map(([req, resp]) => cache.put(req, resp)));
    await cache.put(scope, htmlResp);
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    try {
      const stale = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== version);
      await Promise.all(stale.map(key => caches.delete(key)));
    } catch (error) {
      console.warn('旧版缓存清理失败', error);
    }
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
  else if (event.data?.type === 'GET_BUILD_HASH') event.ports?.[0]?.postMessage({ buildHash });
});

async function storeResponse(key, response) {
  try {
    await (await caches.open(version)).put(key, response);
  } catch (error) {
    // 存储空间耗尽时保留已获取的网络响应。
    console.warn('无法保存离线资源', error);
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const path = new URL(request.url).pathname.slice(new URL(scope).pathname.length);
  if (path === '__build_meta.json') {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      let networkError;
      try {
        // 联网导航直返网络响应，绝不在运行期读/写版本缓存，避免缓存故障阻断在线启动或写入跨版本 HTML（P0-01 / P1-04）
        return await fetch(request, { cache: 'no-store' });
      } catch (error) {
        networkError = error;
      }
      try {
        const cache = await caches.open(version);
        const offline = await cache.match(scope);
        if (offline) return offline;
      } catch (cacheError) {
        console.warn('读取离线入口失败', cacheError);
      }
      throw networkError;
    })());
    return;
  }
  // Range 分段由浏览器处理，防止把半段音频写入完整资源的缓存。
  if (request.headers.has('range') || !/^(assets\/|audio\/|favicon\.ico$|.*icon[^/]*\.png$|manifest\.webmanifest$)/.test(path)) return;
  const hit = caches.open(version).then(cache => cache.match(request)).catch(() => undefined);
  // 本版本已预缓存的不可变哈希脚本/样式直接走缓存；缓存流读取/校验异常视为失效自动回源，回源校验失败则显式报错拒绝交出错误脚本（P0-R4-01 / P1-R5-02）
  if (immutableShellAssets.has(path)) {
    event.respondWith(hit.then(async cached => {
      if (cached) {
        try {
          if (await isValidAssetResponse(path, cached)) return cached;
        } catch {
          // 缓存正文流读取损坏视为未命中，继续回源修复
        }
      }
      const response = await fetch(request, { cache: 'no-cache' });
      let valid = false;
      try {
        valid = await isValidAssetResponse(path, response);
      } catch {
        valid = false;
      }
      if (valid) {
        await storeResponse(request, response.clone());
        return response;
      }
      try {
        void response.body?.cancel?.().catch(() => {});
      } catch {
        // ignore
      }
      throw new Error(`不可变离线资源校验失败（${path}）`);
    }));
    return;
  }
  const refresh = fetch(request, { cache: 'no-cache' }).then(async response => {
    let valid = false;
    try {
      valid = await isValidAssetResponse(path, response);
    } catch {
      valid = false;
    }
    const saved = valid ? storeResponse(request, response.clone()) : undefined;
    return { response, saved };
  });
  event.waitUntil(refresh.then(result => result.saved, () => undefined));
  event.respondWith(hit.then(cached => cached || refresh.then(result => result.response)));
});
