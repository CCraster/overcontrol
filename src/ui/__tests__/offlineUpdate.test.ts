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

function worker(script = source) {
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
  const fetch = vi.fn(async (_request: Request, _options: RequestInit) => new Response('online'));
  const handlers = new Map<string, (event: object) => void>();
  const self = {
    registration: { scope },
    addEventListener: (name: string, handler: (event: object) => void) => handlers.set(name, handler),
    clients: { claim: vi.fn() },
    skipWaiting: vi.fn(),
  };
  runInNewContext(script.replace('__BUILD_HASH__', 'new'), { self, caches: storage, fetch, URL, Request });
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

it('构建指纹始终直连网络，导航优先联网，断网时包括带查询参数的页面都可回到入口', async () => {
  const sw = worker();
  await sw.request('__build_meta.json?t=1');
  expect(sw.fetch).toHaveBeenCalledWith(expect.anything(), { cache: 'no-store' });
  expect(sw.storage.open).not.toHaveBeenCalled();
  sw.entries.set(scope, new Response('previous'));
  expect(await (await sw.request('', 'navigate'))!.text()).toBe('online');
  sw.fetch.mockRejectedValueOnce(new TypeError('offline'));
  expect(await (await sw.request('?_rev=new', 'navigate'))!.text()).toBe('online');
  expect(sw.entries.size).toBe(1);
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
  expect(sw.cache.addAll).toHaveBeenCalledOnce();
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
    postMessage: vi.fn(),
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
  candidate.postMessage.mockImplementation(() => {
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

it('生产包安装时缓存所有脚本与样式，三个面板仍按需执行', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'overcontrol-offline-'));
  try {
    await build({ logLevel: 'error', build: { outDir: dir, emptyOutDir: true } });
    const sw = worker(readFileSync(join(dir, 'sw.js'), 'utf8'));
    await sw.send('install');
    const [requests] = sw.cache.addAll.mock.calls[0]! as [Request[]];
    const cached = requests.map(r => r.url.slice(scope.length)).filter(path => /\.(js|css)$/.test(path));
    const assets = readdirSync(join(dir, 'assets')).filter(name => /\.(js|css)$/.test(name));
    expect(cached.sort()).toEqual(assets.map(name => 'assets/' + name).sort());
    const html = readFileSync(join(dir, 'index.html'), 'utf8');
    for (const panel of ['DispatchHub', 'OvercontrolRunIntermission', 'V2DebugOverlay']) {
      expect(cached.some(path => path.startsWith('assets/' + panel + '-') && path.endsWith('.js'))).toBe(true);
      expect(html).not.toContain(panel + '-');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
