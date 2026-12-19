// AUTO-GENERATED from shared web-game-kit (update.ts) — DO NOT EDIT DIRECTLY.
// Maintained in monorepo packages/web-game-kit/src/update.ts (sync via: make web-game-kit-sync)
export interface BuildMeta {
  version: string;
  commit: string;
  buildHash: string;
  updatedAt: string;
}

export type WorkerVersionMatch = 'match' | 'mismatch' | 'unknown';

export interface ActivateUpdateOptions {
  /** 期望激活的目标构建指纹（来自 __build_meta.json）。 */
  expectedBuildHash?: string;
  /** 当前页面编译期嵌入的构建指纹。 */
  compiledBuildHash?: string | null;
  /** 安装与激活等待超时（毫秒，默认 4000）。 */
  timeoutMs?: number;
  /** 无法通过 SW 管理时回退检查的元数据相对路径（默认 __build_meta.json）。 */
  metaPath?: string;
}

export interface UpdatePollerOptions {
  /** 元数据文件 URL（如 /__build_meta.json）。 */
  metaUrl: string;
  /** 当前页面编译期嵌入的构建指纹；开发模式时可为 null。 */
  compiledBuildHash?: string | null;
  /** 是否处于开发热更新模式（开发模式以首次拉取结果为基线，仅监听后续变动）。 */
  isDev?: boolean;
  /** 轮询间隔毫秒数（默认 8000）。 */
  intervalMs?: number;
  /** 检测到新版本时回调。 */
  onAvailable: (meta: BuildMeta) => void;
}

export interface UpdatePoller {
  checkNow(): Promise<void>;
  dismiss(buildHash: string): void;
  dispose(): void;
}

function waitUntilInstalled(worker: ServiceWorker, deadlineMs: number): Promise<void> {
  if (worker.state === 'installed' || worker.state === 'activating' || worker.state === 'activated') {
    return Promise.resolve();
  }
  if (worker.state === 'redundant') {
    return Promise.reject(new Error('新版离线资源安装失败或已失效'));
  }
  return new Promise((resolve, reject) => {
    const remaining = Math.max(0, deadlineMs - Date.now());
    const timeout = setTimeout(() => finish(new Error('离线版本安装或激活超时')), remaining);
    function finish(error?: Error) {
      clearTimeout(timeout);
      worker.removeEventListener('statechange', check);
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (worker.state === 'installed' || worker.state === 'activating' || worker.state === 'activated') finish();
      else if (worker.state === 'redundant') finish(new Error('新版离线资源安装失败或已失效'));
    }
    worker.addEventListener('statechange', check);
    check();
  });
}

function sendSkipWaitingAndWaitActivated(worker: ServiceWorker, deadlineMs: number): Promise<void> {
  if (worker.state === 'activated') return Promise.resolve();
  if (worker.state === 'redundant') return Promise.reject(new Error('新版离线资源安装失败或已失效'));
  return new Promise((resolve, reject) => {
    const remaining = Math.max(0, deadlineMs - Date.now());
    const timeout = setTimeout(() => finish(new Error('离线版本安装或激活超时')), remaining);
    let sentSkipWaiting = false;
    function finish(error?: Error) {
      clearTimeout(timeout);
      worker.removeEventListener('statechange', check);
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (worker.state === 'activated') finish();
      else if (worker.state === 'redundant') finish(new Error('新版离线资源安装失败或已失效'));
      else if (worker.state === 'installed' && !sentSkipWaiting) {
        sentSkipWaiting = true;
        try {
          worker.postMessage({ type: 'SKIP_WAITING' });
        } catch (cause) {
          finish(new Error('无法激活新版离线资源', { cause }));
        }
      }
    }
    worker.addEventListener('statechange', check);
    check();
  });
}

/** 通过 MessageChannel 查询目标 Service Worker 携带的 buildHash。 */
export function queryWorkerBuildHash(
  worker: ServiceWorker | null | undefined,
  timeoutMs: number = 400,
): Promise<string | null> {
  if (!worker || typeof worker.postMessage !== 'function' || typeof MessageChannel === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    let settled = false;
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      channel.port1.onmessage = null;
      try {
        channel.port1.close();
      } catch {
        // ignore
      }
      try {
        channel.port2.close();
      } catch {
        // ignore
      }
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    channel.port1.onmessage = (event) => {
      const hash = typeof event.data?.buildHash === 'string' ? event.data.buildHash : null;
      finish(hash);
    };
    try {
      worker.postMessage({ type: 'GET_BUILD_HASH' }, [channel.port2]);
    } catch {
      finish(null);
    }
  });
}

async function checkWorkerTargetVersion(
  worker: ServiceWorker | null | undefined,
  expectedBuildHash?: string,
  compiledBuildHash?: string | null,
): Promise<WorkerVersionMatch> {
  const workerHash = await queryWorkerBuildHash(worker);
  if (!workerHash) return 'unknown';
  if (expectedBuildHash) return workerHash === expectedBuildHash ? 'match' : 'mismatch';
  if (typeof compiledBuildHash === 'string' && compiledBuildHash.length > 0) {
    return workerHash !== compiledBuildHash ? 'match' : 'mismatch';
  }
  return 'unknown';
}

/**
 * 原子化激活目标版本 Service Worker：
 * - 多标签已激活目标版本时直接放行；
 * - 安装中的 Worker 先进入 installed 并校验 buildHash 匹配后才发送 SKIP_WAITING；
 * - 候选版本不匹配时补查一次服务端，绝不误激活旧版本。
 */
export async function activateServiceWorkerUpdate(options: ActivateUpdateOptions = {}): Promise<void> {
  const { expectedBuildHash, compiledBuildHash = null, timeoutMs = 4000, metaPath = '__build_meta.json' } = options;
  const scope = new URL('./', window.location.href).href;
  const registration = await navigator.serviceWorker?.getRegistration(scope);
  if (registration?.scope !== scope) {
    const response = await fetch(new URL(metaPath, scope), { cache: 'no-store' });
    if (!response.ok) throw new Error(`版本检查失败（HTTP ${response.status}）`);
    return;
  }

  const isCurrentActiveTargetMatch = async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const currentActive = registration.active;
      if (!currentActive || currentActive.state !== 'activated') return false;
      const match = await checkWorkerTargetVersion(currentActive, expectedBuildHash, compiledBuildHash);
      if (registration.active === currentActive && currentActive.state === 'activated') {
        return match === 'match';
      }
    }
    return false;
  };

  if (await isCurrentActiveTargetMatch()) {
    return;
  }

  const previous = registration.active;
  const initialWaiting = registration.waiting;
  const waitingMatch =
    expectedBuildHash && initialWaiting
      ? await checkWorkerTargetVersion(initialWaiting, expectedBuildHash, compiledBuildHash)
      : 'unknown';
  let refreshed = false;
  const shouldRefresh =
    (!registration.installing && !initialWaiting && previous?.state !== 'activating') ||
    (Boolean(expectedBuildHash) && !registration.installing && waitingMatch !== 'match');

  const triggerUpdate = async () => {
    refreshed = true;
    try {
      await registration.update();
    } catch (cause) {
      throw new Error('检查离线版本失败，请联网后重试', { cause });
    }
  };

  if (shouldRefresh) {
    await triggerUpdate();
  }
  if (await isCurrentActiveTargetMatch()) {
    return;
  }

  const deadlineMs = Date.now() + timeoutMs;
  let candidate = registration.installing ?? registration.waiting ?? registration.active;
  if (!candidate || (candidate === previous && candidate.state === 'activated')) {
    throw new Error('新版离线资源尚未就绪，请稍后重试');
  }

  const verifyCandidateBeforeActivate = async (target: ServiceWorker): Promise<void> => {
    if (target.state === 'installing') {
      await waitUntilInstalled(target, deadlineMs);
    }
    if (!expectedBuildHash) return;
    const match =
      !refreshed && target === initialWaiting && waitingMatch === 'match'
        ? 'match'
        : await checkWorkerTargetVersion(target, expectedBuildHash, compiledBuildHash);
    if (match === 'match') return;

    if (!refreshed) {
      await triggerUpdate();
      if (await isCurrentActiveTargetMatch()) {
        candidate = registration.active!;
        return;
      }
      const nextCandidate = registration.installing ?? registration.waiting ?? registration.active;
      if (
        nextCandidate &&
        nextCandidate !== target &&
        !(nextCandidate === previous && nextCandidate.state === 'activated')
      ) {
        candidate = nextCandidate;
        if (candidate.state === 'installing') {
          await waitUntilInstalled(candidate, deadlineMs);
        }
        const retryMatch = await checkWorkerTargetVersion(candidate, expectedBuildHash, compiledBuildHash);
        if (retryMatch === 'match') return;
      }
    }
    throw new Error('新版离线资源尚未就绪，请稍后重试');
  };

  await verifyCandidateBeforeActivate(candidate);
  await sendSkipWaitingAndWaitActivated(candidate, deadlineMs);

  if (
    expectedBuildHash &&
    registration.active &&
    registration.active !== previous &&
    registration.active !== candidate
  ) {
    const activeMatch = await checkWorkerTargetVersion(registration.active, expectedBuildHash, compiledBuildHash);
    if (activeMatch !== 'match') {
      throw new Error('新版离线资源尚未就绪，请稍后重试');
    }
  }
}

/** 刷新落地后清理一次性缓存穿透查询参数（默认 ?_rev），保持地址栏整洁。 */
export function cleanRevQueryParam(paramName: string = '_rev'): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const current = new URL(window.location.href);
    if (!current.searchParams.has(paramName)) return false;
    current.searchParams.delete(paramName);
    window.history.replaceState(null, '', current.pathname + current.search + current.hash);
    return true;
  } catch {
    return false;
  }
}

/** 生成带版本号缓存穿透参数的刷新目标 URL。 */
export function buildCacheBustReloadUrl(rev?: string, paramName: string = '_rev'): string {
  const url = new URL(window.location.href);
  url.searchParams.set(paramName, rev || String(Date.now()));
  return url.toString();
}

/**
 * 创建框架无关的版本元数据轮询器（立即检查 + 定时检查 + 回前台/聚焦检查）。
 * 弱网或离线时静默跳过，绝不打断玩家体验。
 */
export function createUpdatePoller(options: UpdatePollerOptions): UpdatePoller {
  const { metaUrl, compiledBuildHash = null, isDev = false, intervalMs = 8000, onAvailable } = options;
  let alive = true;
  let baselineHash: string | null = null;
  let dismissedHash: string | null = null;
  let lastNotifiedHash: string | null = null;
  let inFlight: Promise<void> | null = null;

  const notifyIfNeeded = (meta: BuildMeta): void => {
    if (meta.buildHash === baselineHash) {
      lastNotifiedHash = null;
      return;
    }
    if (dismissedHash === meta.buildHash || lastNotifiedHash === meta.buildHash) {
      return;
    }
    lastNotifiedHash = meta.buildHash;
    onAvailable(meta);
  };

  const checkNow = (): Promise<void> => {
    if (!alive || typeof fetch !== 'function') return Promise.resolve();
    if (inFlight) return inFlight;

    const sep = metaUrl.includes('?') ? '&' : '?';
    const task = (async () => {
      try {
        const res = await fetch(`${metaUrl}${sep}t=${Date.now()}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
        });
        if (!res.ok || !alive) return;
        const meta = (await res.json()) as BuildMeta;
        if (!alive || !meta?.buildHash) return;

        if (baselineHash === null) {
          const compiled =
            typeof compiledBuildHash === 'string' && compiledBuildHash.length > 0 ? compiledBuildHash : meta.buildHash;
          baselineHash = isDev ? meta.buildHash : compiled;
          if (!isDev) {
            notifyIfNeeded(meta);
          }
          return;
        }

        notifyIfNeeded(meta);
      } catch {
        // 弱网或离线时静默跳过
      }
    })().finally(() => {
      if (inFlight === task) {
        inFlight = null;
      }
    });

    inFlight = task;
    return task;
  };

  let timer: number | null = null;
  const onWake = () => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      void checkNow();
    }
  };

  if (typeof window !== 'undefined') {
    void checkNow();
    timer = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void checkNow();
      }
    }, intervalMs);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onWake);
    }
    window.addEventListener('focus', onWake);
  }

  return {
    checkNow,
    dismiss(buildHash: string) {
      dismissedHash = buildHash;
    },
    dispose() {
      alive = false;
      if (timer !== null && typeof window !== 'undefined') {
        window.clearInterval(timer);
        timer = null;
      }
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onWake);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('focus', onWake);
      }
    },
  };
}
