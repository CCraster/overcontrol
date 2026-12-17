import { build } from 'vite';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, expect, it, vi } from 'vitest';
import { activateUpdate } from '../useUpdateCheck';

const scope = 'https://example.test/overcontrol/';
const prefix = 'overcontrol:' + scope + ':';
const source = readFileSync(new URL('../../../public/sw.js', import.meta.url), 'utf8');

function mimeForPath(url: string): string {
  if (/\.m?js(?:[?#]|$)/i.test(url)) return 'application/javascript; charset=utf-8';
  if (/\.css(?:[?#]|$)/i.test(url)) return 'text/css; charset=utf-8';
  if (/\.webmanifest(?:[?#]|$)/i.test(url)) return 'application/manifest+json';
  if (/\.png(?:[?#]|$)/i.test(url)) return 'image/png';
  if (/\.webp(?:[?#]|$)/i.test(url)) return 'image/webp';
  if (/\.ico(?:[?#]|$)/i.test(url)) return 'image/x-icon';
  if (/\.m4a(?:[?#]|$)/i.test(url)) return 'audio/mp4';
  return 'application/octet-stream';
}

function worker(script = source, opts?: { injectCrypto?: boolean }) {
  const entries = new Map<string, Response>();
  const key = (input: string | Request) => typeof input === 'string' ? input : input.url;
  const cache = {
    addAll: vi.fn(),
    put: async (input: string | Request, response: Response) => entries.set(key(input), response),
    match: async (input: string | Request) => entries.get(key(input))?.clone(),
  };
  const storage = {
    open: vi.fn(async () => cache),
    keys: async () => ['other-app', prefix + 'old', prefix + 'new'],
    delete: vi.fn(),
  };
  const fetch = vi.fn(async (input: Request | string, _options?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === scope || url === scope + './') {
      return new Response('<html><script type="module" src="assets/index-new.js"></script></html>', {
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    const body = /\.webmanifest(?:[?#]|$)/i.test(url) ? '{"name":"OVERCONTROL"}' : 'online';
    return new Response(body, { headers: { 'content-type': mimeForPath(url) } });
  });
  const handlers = new Map<string, (event: object) => void>();
  const self = {
    registration: { scope },
    addEventListener: (name: string, handler: (event: object) => void) => handlers.set(name, handler),
    clients: { claim: vi.fn() },
    skipWaiting: vi.fn(),
  };
  const sandbox: Record<string, unknown> = { self, caches: storage, fetch, URL, Request };
  if (opts?.injectCrypto !== false) sandbox.crypto = globalThis.crypto;
  runInNewContext(script.replace('__BUILD_HASH__', 'new'), sandbox);
  async function send(type: string, init: object = {}) {
    const work: Promise<unknown>[] = [];
    let response: Promise<Response> | undefined;
    handlers.get(type)!({ ...init, waitUntil: (task: Promise<unknown>) => work.push(task),
      respondWith: (result: Promise<Response>) => { response = result; } });
    await Promise.all(work);
    return response;
  }
  const request = (path: string, mode = 'cors') => send('fetch', {
    request: { url: scope + path, mode, method: 'GET', headers: new Headers() },
  });
  return { request, send, cache, entries, storage, fetch, self };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.doUnmock('react');
  vi.resetModules();
});

it('构建指纹始终直连网络，导航优先联网且不覆盖当前版本已预缓存的离线入口', async () => {
  const sw = worker();
  await sw.request('__build_meta.json?t=1');
  expect(sw.fetch).toHaveBeenCalledWith(expect.anything(), { cache: 'no-store' });
  expect(sw.storage.open).not.toHaveBeenCalled();
  sw.entries.set(scope, new Response('previous'));
  expect(await (await sw.request('', 'navigate'))!.text()).toContain('index-new.js');
  sw.fetch.mockRejectedValueOnce(new TypeError('offline'));
  // 已有同版本离线入口绝不被跨版本导航 HTML 覆盖，断网时仍保留完整旧版入口（H-02）
  expect(await (await sw.request('?_rev=new', 'navigate'))!.text()).toBe('previous');
  expect(sw.entries.size).toBe(1);
});

it('P0-01 & P1-04：缓存读写异常不阻断联网导航，入口缺失不写入跨版本 HTML，安装期校验入口与脚本版本一致', async () => {
  // 1) 联网正常但 caches.open 持续抛错 -> 仍成功返回网络 HTML
  const swOpenFail = worker();
  swOpenFail.storage.open.mockRejectedValue(new DOMException('Quota/SecurityError'));
  swOpenFail.fetch.mockResolvedValueOnce(new Response('live-html-1'));
  expect(await (await swOpenFail.request('', 'navigate'))!.text()).toBe('live-html-1');

  // 2) 联网正常但 cache.match 持续抛错 -> 仍成功返回网络 HTML
  const swMatchFail = worker();
  swMatchFail.cache.match = vi.fn(async () => {
    throw new Error('corrupted cache');
  });
  swMatchFail.fetch.mockResolvedValueOnce(new Response('live-html-2'));
  expect(await (await swMatchFail.request('', 'navigate'))!.text()).toBe('live-html-2');

  // 3) 旧版 A 的入口缓存缺失时，联网拉取 B HTML 绝不回写进 A 缓存
  const swMissing = worker(source.replace('__BUILD_HASH__', 'build-A').replace('__ENTRY_SCRIPT__', 'assets/index-A.js'));
  swMissing.fetch.mockResolvedValueOnce(new Response('<script src="assets/index-B.js"></script>'));
  expect(await (await swMissing.request('', 'navigate'))!.text()).toContain('index-B.js');
  expect(swMissing.entries.has(scope)).toBe(false);

  // 4) 安装 B 期间服务端切至 C HTML（不含 B 的入口脚本）-> 安装直接失败，杜绝混搭离线包
  const swMismatch = worker(source.replace('__BUILD_HASH__', 'build-B').replace('__ENTRY_SCRIPT__', 'assets/index-B.js'));
  swMismatch.fetch.mockResolvedValueOnce(new Response('<script src="assets/index-C.js"></script>', { headers: { 'content-type': 'text/html' } }));
  await expect(swMismatch.send('install')).rejects.toThrow('版本不一致');
  expect(swMismatch.entries.has(scope)).toBe(false);
});

it('H-02：新版安装中断后断网，旧版 SW 仍保留与旧脚本一致的完整离线入口', async () => {
  const swA = worker(source.replace('__BUILD_HASH__', 'build-A').replace('__ENTRY_SCRIPT__', 'assets/index-A.js'));
  swA.entries.set(scope, new Response('<script src="assets/index-A.js"></script>'));
  swA.entries.set(scope + 'assets/index-A.js', new Response('console.log("A")'));
  // 服务端切换到 build-B，旧版 SW 控页期间导航拉取到 B 的 HTML，但 B 脚本未完成安装
  swA.fetch.mockResolvedValueOnce(new Response('<script src="assets/index-B.js"></script>'));
  expect(await (await swA.request('', 'navigate'))!.text()).toContain('index-B.js');
  // 随后断网重启页面：旧版 SW 必须返回未被覆盖的 A 入口且对应脚本完整可读
  swA.fetch.mockRejectedValue(new TypeError('offline'));
  const html = await (await swA.request('', 'navigate'))!.text();
  expect(html).toContain('index-A.js');
  expect(await (await swA.request('assets/index-A.js'))!.text()).toBe('console.log("A")');
});

it('M-07 & P1-05：多标签已激活目标版本直接放行，waiting 为旧版本 B 时强制复查且绝不冒充 C 激活', async () => {
  const swB = worker(source.replace('__BUILD_HASH__', 'build-B'));
  const mkWorker = (sw: ReturnType<typeof worker>, state: string) => ({
    state,
    postMessage: vi.fn((data: unknown, ports?: MessagePort[]) => {
      void sw.send('message', { data, ports });
    }),
  });
  vi.stubGlobal('window', { location: { href: scope + '?run=1' } });
  // 1) active 已是 build-B，期望 build-B -> 直接放行
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => ({
        scope,
        active: mkWorker(swB, 'activated'),
        installing: null,
        waiting: null,
        update: vi.fn(async () => {}),
      }),
    },
  });
  await expect(activateUpdate('build-B')).resolves.toBeUndefined();

  // 2) active=build-A、waiting=build-B，期望 build-C -> 必须触发 update()，且不会把旧 B 当成 C 激活
  const swA = worker(source.replace('__BUILD_HASH__', 'build-A'));
  const waitingB = mkWorker(swB, 'installed');
  const update = vi.fn(async () => {});
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => ({
        scope,
        active: mkWorker(swA, 'activated'),
        installing: null,
        waiting: waitingB,
        update,
      }),
    },
  });
  await expect(activateUpdate('build-C')).rejects.toThrow('尚未就绪');
  expect(update).toHaveBeenCalledOnce();
  expect(waitingB.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
});

it.each(['assets/index-ab12cd34.js', 'audio/bgm_boss.m4a', 'icon-192.png'])('%s 优先使用缓存，后台刷新成功后离线可用', async path => {
  const sw = worker();
  sw.entries.set(scope + path, new Response('cached'));
  expect(await (await sw.request(path))!.text()).toBe('cached');
  sw.fetch.mockRejectedValueOnce(new TypeError('offline'));
  expect(await (await sw.request(path))!.text()).toBe('online');
});

it('安装首屏，等待更新指令后接管，激活只清理当前游戏路径的旧缓存', async () => {
  const sw = worker();
  await sw.send('install');
  expect(sw.entries.has(scope)).toBe(true);
  expect(sw.entries.has(scope + 'manifest.webmanifest')).toBe(true);
  expect(sw.self.skipWaiting).not.toHaveBeenCalled();
  await sw.send('message', { data: { type: 'SKIP_WAITING' } });
  expect(sw.self.skipWaiting).toHaveBeenCalledOnce();
  await sw.send('activate');
  expect(sw.storage.delete.mock.calls).toEqual([[prefix + 'old']]);
  expect(sw.self.clients.claim).toHaveBeenCalledOnce();
});

it('立即更新等待新 Worker 激活并保留其预缓存及同域其他应用', async () => {
  const waiting = Object.assign(new EventTarget(), {
    state: 'installed',
    postMessage: vi.fn(() => queueMicrotask(() => {
      waiting.state = 'activated';
      waiting.dispatchEvent(new Event('statechange'));
    })),
  });
  const { storage } = worker();
  vi.stubGlobal('window', { location: { href: scope + '?run=1' } });
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ scope, waiting }) } });
  vi.stubGlobal('caches', storage);
  await activateUpdate();
  expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  expect(waiting.state).toBe('activated');
  expect(storage.delete).not.toHaveBeenCalled();
});

it.each([
  ['断网', /检查离线版本失败/],
  ['安装失效', /失效/],
  ['安装超时', /超时/],
  ['激活超时', /超时/],
  ['未发现新版本', /尚未就绪/],
] as const)('%s时保留旧缓存和页面，退出更新状态并允许重试', async (scenario, message) => {
  vi.useFakeTimers();
  const { storage } = worker();
  const replace = vi.fn();
  const setUpdating = vi.fn();
  const candidate = Object.assign(new EventTarget(), {
    state: scenario === '激活超时' ? 'installed' : 'installing',
    postMessage: vi.fn((data: { type?: string }, ports?: MessagePort[]) => {
      if (data?.type === 'GET_BUILD_HASH') ports?.[0]?.postMessage({ buildHash: 'new' });
    }),
  });
  const registration = {
    scope,
    active: { state: 'activated' },
    installing: scenario.startsWith('安装') ? candidate : null,
    waiting: scenario === '激活超时' ? candidate : null,
    update: async () => { if (scenario === '断网') throw new TypeError('offline'); },
  };
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => registration } });
  vi.stubGlobal('window', { location: { href: scope + '?run=1', replace } });
  vi.stubGlobal('caches', storage);
  vi.doMock('react', () => ({
    useCallback: (f: unknown) => f,
    useEffect() {},
    useRef: () => ({ current: null }),
    useState: (value: unknown) => value === false ? [false, setUpdating] : [{ buildHash: 'new' }, vi.fn()],
  }));
  const { useUpdateCheck } = await import('../useUpdateCheck');
  const { applyUpdate } = useUpdateCheck();
  const failure = expect(applyUpdate()).rejects.toThrow(message);
  await vi.advanceTimersByTimeAsync(0);
  if (scenario === '安装失效') {
    candidate.state = 'redundant';
    candidate.dispatchEvent(new Event('statechange'));
  }
  await vi.advanceTimersByTimeAsync(4000);
  await failure;
  expect(setUpdating.mock.calls).toEqual([[true], [false]]);
  expect(replace).not.toHaveBeenCalled();
  expect(storage.delete).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);

  registration.installing = null;
  registration.waiting = candidate;
  candidate.state = 'installed';
  candidate.postMessage.mockImplementation((data: { type?: string }, ports?: MessagePort[]) => {
    if (data?.type === 'GET_BUILD_HASH') {
      ports?.[0]?.postMessage({ buildHash: 'new' });
      return;
    }
    candidate.state = 'activated';
    candidate.dispatchEvent(new Event('statechange'));
  });
  await applyUpdate();
  expect(replace).toHaveBeenCalledWith(scope + '?run=1&_rev=new');
  expect(storage.delete).not.toHaveBeenCalled();
});

it('无当前应用的 Worker 时，仅在线探活成功才允许刷新', async () => {
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('window', { location: { href: scope } });
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(new Response(null, { status: 503 })).mockResolvedValueOnce(new Response());
  vi.stubGlobal('fetch', fetch);
  await expect(activateUpdate()).rejects.toThrow('offline');
  await expect(activateUpdate()).rejects.toThrow('503');
  await activateUpdate();
  expect(fetch).toHaveBeenCalledWith(new URL('__build_meta.json', scope), { cache: 'no-store' });
});

it('生产包安装时按 SHA-256 与严格 MIME 校验全部资源，拒绝异常入口响应并在受损后自愈', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'overcontrol-offline-'));
  try {
    await build({ logLevel: 'error', build: { outDir: dir, emptyOutDir: true } });
    const html = readFileSync(join(dir, 'index.html'));
    const htmlText = html.toString('utf8');
    const swCode = readFileSync(join(dir, 'sw.js'), 'utf8');
    const assets = readdirSync(join(dir, 'assets')).filter(name => /\.(js|css)$/.test(name));
    const entryFile = assets.find(name => name.startsWith('index-') && name.endsWith('.js'))!;
    const entryPath = 'assets/' + entryFile;
    const realEntryBytes = readFileSync(join(dir, entryPath));

    const serveRealDist = (url: string): Response => {
      if (url === scope || url === scope + './') {
        return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
      const rel = url.slice(scope.length);
      const data = readFileSync(join(dir, rel));
      return new Response(data, { headers: { 'content-type': mimeForPath(rel) } });
    };

    // 1) P0-R4-01 & P2-R4-02 & P2-R5-01：其他所有资源均为真实产物和合法 MIME，仅对入口 JS / CSS 注入异常响应 -> 均必须明确指向目标文件失败
    const cssFile = assets.find(name => name.endsWith('.css'))!;
    const cssPath = 'assets/' + cssFile;
    const realCssBytes = readFileSync(join(dir, cssPath));
    const flippedEntryBytes = Buffer.from(realEntryBytes);
    flippedEntryBytes[flippedEntryBytes.length - 1] ^= 0x01;
    const flippedCssBytes = Buffer.from(realCssBytes);
    flippedCssBytes[flippedCssBytes.length - 1] ^= 0x01;

    const badEntryCases: Array<[string, string, () => Response]> = [
      ['text/html + HTML', entryPath, () => new Response('<!doctype html><html><body>Fallback</body></html>', { status: 200, headers: { 'content-type': 'text/html' } })],
      ['text/plain + 真实入口 JS', entryPath, () => new Response(realEntryBytes, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } })],
      ['缺失 MIME + 真实入口 JS', entryPath, () => new Response(realEntryBytes, { status: 200, headers: {} })],
      ['text/plain + 错误文本', entryPath, () => new Response('Service temporarily unavailable', { status: 200, headers: { 'content-type': 'text/plain' } })],
      ['application/javascript + HTML', entryPath, () => new Response('<!doctype html><html><body>Bad CDN</body></html>', { status: 200, headers: { 'content-type': 'application/javascript' } })],
      ['P2-R5-01 合法 JS MIME + 尾部单字节篡改', entryPath, () => new Response(flippedEntryBytes, { status: 200, headers: { 'content-type': 'application/javascript; charset=utf-8' } })],
      ['P2-R5-01 合法 CSS MIME + 尾部单字节篡改', cssPath, () => new Response(flippedCssBytes, { status: 200, headers: { 'content-type': 'text/css; charset=utf-8' } })],
    ];
    for (const [label, targetPath, makeBad] of badEntryCases) {
      const swBad = worker(swCode);
      swBad.fetch.mockImplementation(async (input: Request | string) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url === scope + targetPath) return makeBad();
        return serveRealDist(url);
      });
      await expect(swBad.send('install'), label).rejects.toThrow(targetPath);
      expect(swBad.entries.has(scope), label).toBe(false);
    }

    // 1b) P1-R5-01：入口 HTML 字节完全一致但 MIME 为 text/plain 或缺失 -> 拒绝安装
    for (const badHtmlHeaders of [{ 'content-type': 'text/plain; charset=utf-8' }, {} as Record<string, string>]) {
      const swBadHtmlMime = worker(swCode);
      swBadHtmlMime.fetch.mockImplementation(async (input: Request | string) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url === scope || url === scope + './') {
          return new Response(html, { status: 200, headers: badHtmlHeaders });
        }
        return serveRealDist(url);
      });
      await expect(swBadHtmlMime.send('install')).rejects.toThrow('离线入口类型异常');
      expect(swBadHtmlMime.entries.has(scope)).toBe(false);
    }

    // 2) 对照组（同时验证无 WebCrypto 的裸 VM 纯 JS SHA-256 兜底与真实 WebCrypto 均一致通过）
    for (const injectCrypto of [true, false]) {
      const swOk = worker(swCode, { injectCrypto });
      swOk.fetch.mockImplementation(async (input: Request | string) => serveRealDist(typeof input === 'string' ? input : input.url));
      await swOk.send('install');
      expect(swOk.entries.has(scope)).toBe(true);
      const cached = [...swOk.entries.keys()].map(u => u.slice(scope.length)).filter(path => /\.(js|css)$/.test(path));
      expect(cached.sort()).toEqual(assets.map(name => 'assets/' + name).sort());
      for (const panel of ['DispatchHub', 'OvercontrolRunIntermission', 'V2DebugOverlay']) {
        expect(cached.some(path => path.startsWith('assets/' + panel + '-') && path.endsWith('.js'))).toBe(true);
        expect(htmlText).not.toContain(panel + '-');
      }
      // 3) 正常不可变脚本直接命中缓存，不发起网络请求
      swOk.fetch.mockClear();
      expect(Buffer.from(await (await swOk.request(entryPath))!.arrayBuffer()).equals(realEntryBytes)).toBe(true);
      expect(swOk.fetch).not.toHaveBeenCalled();

      // 4) 读取期自愈：即使缓存被损坏为 text/plain、尾部单字节篡改或流读取抛错，也会按同一严格规则（MIME + SHA-256）回源修复
      swOk.entries.set(scope + entryPath, new Response(realEntryBytes, { headers: { 'content-type': 'text/plain' } }));
      swOk.fetch.mockResolvedValueOnce(serveRealDist(scope + entryPath));
      const healed = (await swOk.request(entryPath))!;
      expect(healed.headers.get('content-type')).toContain('application/javascript');
      expect(Buffer.from(await healed.arrayBuffer()).equals(realEntryBytes)).toBe(true);
      swOk.fetch.mockClear();
      expect(Buffer.from(await (await swOk.request(entryPath))!.arrayBuffer()).equals(realEntryBytes)).toBe(true);
      expect(swOk.fetch).not.toHaveBeenCalled();

      // 4b) P2-R5-01 & P1-R5-02：缓存尾部单字节篡改 -> 回源修复；缓存正文流读取抛错 -> 自动回源修复；回源摘要仍错误 -> 显式报错绝不交出错误脚本
      swOk.entries.set(scope + entryPath, new Response(flippedEntryBytes, { headers: { 'content-type': 'application/javascript' } }));
      swOk.fetch.mockResolvedValueOnce(serveRealDist(scope + entryPath));
      expect(Buffer.from(await (await swOk.request(entryPath))!.arrayBuffer()).equals(realEntryBytes)).toBe(true);

      const brokenCachedStream = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.error(new Error('cached body read failure'));
        },
      });
      swOk.entries.set(scope + entryPath, new Response(brokenCachedStream, { headers: { 'content-type': 'application/javascript' } }));
      swOk.fetch.mockResolvedValueOnce(serveRealDist(scope + entryPath));
      expect(Buffer.from(await (await swOk.request(entryPath))!.arrayBuffer()).equals(realEntryBytes)).toBe(true);

      swOk.entries.delete(scope + entryPath);
      swOk.fetch.mockResolvedValueOnce(new Response('/* obsolete release */export const v=1;', { status: 200, headers: { 'content-type': 'application/javascript' } }));
      await expect(swOk.request(entryPath)).rejects.toThrow('不可变离线资源校验失败');
      expect(swOk.entries.has(scope + entryPath)).toBe(false);
    }

    // 5) P1-R4-01：构建期注入 entryHtmlSha256 后，任何篡改后的 HTML（即使包含正确入口脚本名）均被拒绝
    const swTamperedHtml = worker(swCode);
    swTamperedHtml.fetch.mockImplementation(async (input: Request | string) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === scope || url === scope + './') {
        return new Response(htmlText + '<!-- tampered -->', { headers: { 'content-type': 'text/html' } });
      }
      return serveRealDist(url);
    });
    await expect(swTamperedHtml.send('install')).rejects.toThrow('版本不一致');
    expect(swTamperedHtml.entries.has(scope)).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);

it('P1-R2-02：安装中的过期 Worker 与无响应旧 Worker 均不得在校验前发送 SKIP_WAITING', async () => {
  const swB = worker(source.replace('__BUILD_HASH__', 'build-B'));
  const swA = worker(source.replace('__BUILD_HASH__', 'build-A'));
  const mkEvtWorker = (sw: ReturnType<typeof worker> | null, state: string) =>
    Object.assign(new EventTarget(), {
      state,
      postMessage: vi.fn((data: unknown, ports?: MessagePort[]) => {
        if (sw) void sw.send('message', { data, ports });
      }),
    });
  vi.stubGlobal('window', { location: { href: scope + '?run=1' } });

  // 1) installing=build-B，期望 build-C -> 等待进入 installed 后校验版本，绝不发送 SKIP_WAITING
  const installingB = mkEvtWorker(swB, 'installing');
  const update1 = vi.fn(async () => {});
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => ({
        scope,
        active: mkEvtWorker(swA, 'activated'),
        installing: installingB,
        waiting: null,
        update: update1,
      }),
    },
  });
  const pending1 = activateUpdate('build-C');
  await Promise.resolve();
  installingB.state = 'installed';
  installingB.dispatchEvent(new Event('statechange'));
  await expect(pending1).rejects.toThrow('尚未就绪');
  expect(update1).toHaveBeenCalledOnce();
  expect(installingB.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' });

  // 2) waiting 为无响应旧 Worker（GET_BUILD_HASH 超时返回 unknown），期望 build-C -> 强制复查且绝不激活
  vi.useFakeTimers();
  const legacyWaiting = mkEvtWorker(null, 'installed');
  const update2 = vi.fn(async () => {});
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => ({
        scope,
        active: mkEvtWorker(swA, 'activated'),
        installing: null,
        waiting: legacyWaiting,
        update: update2,
      }),
    },
  });
  const pending2 = expect(activateUpdate('build-C')).rejects.toThrow('尚未就绪');
  await vi.advanceTimersByTimeAsync(1200);
  await pending2;
  expect(update2).toHaveBeenCalledOnce();
  expect(legacyWaiting.postMessage).not.toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
});

it('P1-R2-04：注释伪造入口脚本拒绝安装，HTTP 200 HTML 兜底响应绝不覆盖已缓存 JS', async () => {
  // 1) C HTML 仅在注释中出现 B 的脚本名，实际 script 标签指向 C -> B 安装必须失败
  const swB = worker(source.replace('__BUILD_HASH__', 'build-B').replace('__ENTRY_SCRIPT__', 'assets/index-B.js'));
  swB.fetch.mockResolvedValueOnce(
    new Response('<!-- <script src="/assets/index-B.js"></script> --><script type="module" src="/assets/index-C.js"></script>', {
      headers: { 'content-type': 'text/html' },
    }),
  );
  await expect(swB.send('install')).rejects.toThrow('版本不一致');
  expect(swB.entries.has(scope)).toBe(false);

  // 2) 后台刷新返回 HTTP 200 text/html 兜底页时，原有效 JS 缓存不被污染
  const sw = worker();
  const path = 'assets/index-legacy12.js';
  sw.entries.set(scope + path, new Response('console.log("valid-js");', { headers: { 'content-type': 'application/javascript' } }));
  sw.fetch.mockResolvedValueOnce(new Response('<!doctype html><html><body>SPA Fallback</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }));
  expect(await (await sw.request(path))!.text()).toBe('console.log("valid-js");');
  // 下次断网读取仍必须返回原有效 JS，而非 HTML 兜底页
  sw.fetch.mockRejectedValueOnce(new TypeError('offline'));
  expect(await (await sw.request(path))!.text()).toBe('console.log("valid-js");');

  // 3) P1-R3-04 & P1-R4-01：data-src、属性值内伪 src、<template>、非执行 type、跨 scope 根路径、错目录或查询参数均拒绝
  for (const spoofHtml of [
    '<script data-src="assets/index-B.js"></script><script type="module" src="assets/index-C.js"></script>',
    `<script data-note='old src="assets/index-B.js"'></script><script type="module" src="assets/index-C.js"></script>`,
    '<template><script type="module" src="assets/index-B.js"></script></template><script type="module" src="assets/index-C.js"></script>',
    '<script type="application/json" src="assets/index-B.js"></script><script type="module" src="assets/index-C.js"></script>',
    '<script type="module" src="/assets/index-B.js"></script>',
    '<script type="module" src="/wrong-dir/assets/index-B.js"></script>',
    '<script type="module" src="assets/index-B.js?v=1"></script>',
  ]) {
    const swSpoof = worker(source.replace('__BUILD_HASH__', 'build-B').replace('__ENTRY_SCRIPT__', 'assets/index-B.js'));
    swSpoof.fetch.mockResolvedValueOnce(new Response(spoofHtml, { headers: { 'content-type': 'text/html' } }));
    await expect(swSpoof.send('install'), spoofHtml).rejects.toThrow('版本不一致');
    expect(swSpoof.entries.has(scope)).toBe(false);
  }

  // 4) P2-R3-02 & P2-R4-01：无头响应（普通 HTML / UTF-8 BOM / HTML 注释 / 300 字节空白+HTML）绝不覆盖已缓存 M4A，且流式读取不缓冲整段 1 MiB
  const audioPath = 'audio/bgm_boss.m4a';
  const fakeM4a = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
  sw.entries.set(scope + audioPath, new Response(fakeM4a, { headers: { 'content-type': 'audio/mp4' } }));
  const badHeadlessPayloads: Array<BodyInit> = [
    '<!doctype html><html><body>Error</body></html>',
    new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from('<!doctype html><html><body>BOM</body></html>')]) as unknown as BodyInit,
    '<!-- edge error --><html><body>Comment</body></html>',
    ' '.repeat(300) + '<html><body>Padded</body></html>',
  ];
  for (const payload of badHeadlessPayloads) {
    sw.fetch.mockResolvedValueOnce(new Response(payload, { status: 200, headers: {} }));
    expect(Buffer.from(await (await sw.request(audioPath))!.arrayBuffer()).equals(fakeM4a)).toBe(true);
    sw.fetch.mockRejectedValueOnce(new TypeError('offline'));
    expect(Buffer.from(await (await sw.request(audioPath))!.arrayBuffer()).equals(fakeM4a)).toBe(true);
  }

  // 5) P2-R4-01：1 MiB 流式响应校验仅读取前段字节并立即取消流，绝不读取整个 1 MiB
  let totalRead = 0;
  const bigStream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (totalRead >= 1024 * 1024) {
        controller.close();
        return;
      }
      const chunk = new Uint8Array(4096);
      if (totalRead === 0) chunk.set(fakeM4a, 0);
      totalRead += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  const swStream = worker();
  swStream.entries.set(scope + audioPath, new Response(fakeM4a, { headers: { 'content-type': 'audio/mp4' } }));
  // 模拟一个 1 MiB 无头但并非合法 M4A 的流（开头非 ftyp，校验应尽早取消而非读完 1 MiB）
  let badBytesRead = 0;
  const badBigStream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (badBytesRead >= 1024 * 1024) {
        controller.close();
        return;
      }
      const chunk = new Uint8Array(4096).fill(0x20);
      badBytesRead += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  swStream.fetch.mockResolvedValueOnce(new Response(badBigStream, { status: 200, headers: {} }));
  expect(Buffer.from(await (await swStream.request(audioPath))!.arrayBuffer()).equals(fakeM4a)).toBe(true);
  expect(badBytesRead).toBeLessThan(65536);
  // 清理未使用的流句柄
  await bigStream.cancel();
});

it('P2-R3-01：查询 active=C 期间另一标签切为 active=D 时重新核验，绝不误放行', async () => {
  const swD = worker(source.replace('__BUILD_HASH__', 'build-D'));
  const workerD = Object.assign(new EventTarget(), {
    state: 'activated',
    postMessage: vi.fn((data: unknown, ports?: MessagePort[]) => {
      void swD.send('message', { data, ports });
    }),
  });
  let reg!: {
    scope: string;
    active: EventTarget & { state: string; postMessage: ReturnType<typeof vi.fn> };
    installing: null;
    waiting: null;
    update: ReturnType<typeof vi.fn>;
  };
  const workerC = Object.assign(new EventTarget(), {
    state: 'activated',
    postMessage: vi.fn((data: { type?: string }, ports?: MessagePort[]) => {
      if (data?.type === 'GET_BUILD_HASH') {
        // 模拟异步响应期间另一标签将 registration.active 切换为 D
        reg.active = workerD;
        ports?.[0]?.postMessage({ buildHash: 'build-C' });
      }
    }),
  });
  reg = {
    scope,
    active: workerC,
    installing: null,
    waiting: null,
    update: vi.fn(async () => {}),
  };
  vi.stubGlobal('window', { location: { href: scope + '?run=1' } });
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => reg } });
  await expect(activateUpdate('build-C')).rejects.toThrow('尚未就绪');
  expect(reg.update).toHaveBeenCalledOnce();
});
