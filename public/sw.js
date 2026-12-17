// 构建时注入本次发布的版本及全部脚本和样式。其他贴图和音频随使用缓存。
const scope = self.registration.scope;
const prefix = 'overcontrol:' + scope + ':';
const version = prefix + '__BUILD_HASH__';
const shell = [
  './', 'manifest.webmanifest', 'favicon.ico', 'apple-touch-icon.png', 'icon-192.png',
  'icon-512.png', 'icon-maskable-512.png', 'assets/brand/overcontrol_logo.webp',
  'assets/hd2d/portrait_laozhou.webp', 'assets/hd2d/engineer_hover_hero.webp',
  'assets/hd2d/home_act1_patrol_hd2d.webp',
  /* BUILD_SHELL */
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache =>
    cache.addAll(shell.map(path => new Request(new URL(path, scope), { cache: 'reload' }))),
  ));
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
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response.ok && !response.redirected) await storeResponse(scope, response.clone());
        return response;
      } catch (error) {
        const offline = await (await caches.open(version)).match(scope);
        if (offline) return offline;
        throw error;
      }
    })());
    return;
  }
  // Range 分段由浏览器处理，防止把半段音频写入完整资源的缓存。
  if (request.headers.has('range') || !/^(assets\/|audio\/|favicon\.ico$|.*icon[^/]*\.png$|manifest\.webmanifest$)/.test(path)) return;
  const hit = caches.open(version).then(cache => cache.match(request)).catch(() => undefined);
  const refresh = fetch(request, { cache: 'no-cache' }).then(response => {
    const saved = response.status === 200 && !response.redirected
      ? storeResponse(request, response.clone()) : undefined;
    return { response, saved };
  });
  event.waitUntil(refresh.then(result => result.saved, () => undefined));
  event.respondWith(hit.then(cached => cached || refresh.then(result => result.response)));
});
