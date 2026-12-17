import { useCallback, useEffect, useRef, useState } from 'react';

export interface BuildMeta {
  version: string;
  commit: string;
  buildHash: string;
  updatedAt: string;
}

export interface UpdateNoticeState {
  available: BuildMeta | null;
  updating: boolean;
  dismiss: () => void;
  applyUpdate: () => Promise<void>;
}

const POLL_INTERVAL_MS = 8000;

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

function queryWorkerBuildHash(worker: ServiceWorker | null | undefined): Promise<string | null> {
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
    const timer = setTimeout(() => finish(null), 400);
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

type WorkerVersionMatch = 'match' | 'mismatch' | 'unknown';

async function checkWorkerTargetVersion(
  worker: ServiceWorker | null | undefined,
  expectedBuildHash?: string,
): Promise<WorkerVersionMatch> {
  const workerHash = await queryWorkerBuildHash(worker);
  if (!workerHash) return 'unknown';
  if (expectedBuildHash) return workerHash === expectedBuildHash ? 'match' : 'mismatch';
  const compiledHash = typeof __OVERCONTROL_BUILD_HASH__ === 'string' ? __OVERCONTROL_BUILD_HASH__ : null;
  if (compiledHash === null) return 'unknown';
  return workerHash !== compiledHash ? 'match' : 'mismatch';
}

/** 跟踪同一个 Worker 到激活完成；多标签已激活目标版本直接放行，候选版本不匹配时强制复查而不激活旧版本（M-07 / P1-05）。 */
export async function activateUpdate(expectedBuildHash?: string): Promise<void> {
  const scope = new URL('./', window.location.href).href;
  const registration = await navigator.serviceWorker?.getRegistration(scope);
  if (registration?.scope !== scope) {
    const response = await fetch(new URL('__build_meta.json', scope), { cache: 'no-store' });
    if (!response.ok) throw new Error(`版本检查失败（HTTP ${response.status}）`);
    return;
  }

  // 保存被查询 Worker 对象引用，异步返回后核对 registration.active 身份与状态未发生跨标签切换（P2-R3-01）
  const isCurrentActiveTargetMatch = async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const currentActive = registration.active;
      if (!currentActive || currentActive.state !== 'activated') return false;
      const match = await checkWorkerTargetVersion(currentActive, expectedBuildHash);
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
      ? await checkWorkerTargetVersion(initialWaiting, expectedBuildHash)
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

  const deadlineMs = Date.now() + 4000;
  let candidate = registration.installing ?? registration.waiting ?? registration.active;
  if (!candidate || (candidate === previous && candidate.state === 'activated'))
    throw new Error('新版离线资源尚未就绪，请稍后重试');

  // 安装中的 Worker 必须先进入 installed 并完成目标版本校验，绝不在校验前发送 SKIP_WAITING（P1-R2-02）
  const verifyCandidateBeforeActivate = async (target: ServiceWorker): Promise<void> => {
    if (target.state === 'installing') {
      await waitUntilInstalled(target, deadlineMs);
    }
    if (!expectedBuildHash) return;
    const match =
      !refreshed && target === initialWaiting && waitingMatch === 'match'
        ? 'match'
        : await checkWorkerTargetVersion(target, expectedBuildHash);
    if (match === 'match') return;

    // 若之前正在安装旧版 B（尚未触发过 update），补查一次服务端是否有目标版本 C，但绝不激活 B
    if (!refreshed) {
      await triggerUpdate();
      if (await isCurrentActiveTargetMatch()) {
        candidate = registration.active!;
        return;
      }
      const nextCandidate = registration.installing ?? registration.waiting ?? registration.active;
      if (nextCandidate && nextCandidate !== target && !(nextCandidate === previous && nextCandidate.state === 'activated')) {
        candidate = nextCandidate;
        if (candidate.state === 'installing') {
          await waitUntilInstalled(candidate, deadlineMs);
        }
        const retryMatch = await checkWorkerTargetVersion(candidate, expectedBuildHash);
        if (retryMatch === 'match') return;
      }
    }
    throw new Error('新版离线资源尚未就绪，请稍后重试');
  };

  await verifyCandidateBeforeActivate(candidate);
  await sendSkipWaitingAndWaitActivated(candidate, deadlineMs);

  // 多标签并发激活其他版本时，核对最终掌权的 registration.active 确实为目标版本（P1-R2-02）
  if (
    expectedBuildHash &&
    registration.active &&
    registration.active !== previous &&
    registration.active !== candidate
  ) {
    const activeMatch = await checkWorkerTargetVersion(registration.active, expectedBuildHash);
    if (activeMatch !== 'match') {
      throw new Error('新版离线资源尚未就绪，请稍后重试');
    }
  }
}

/**
 * 监听 __build_meta.json：
 * - 开发预览（Vite dev）和正式发布（dist）都会暴露最新构建指纹与版本号；
 * - 检测到新提交或资源更新时弹出工业提示条，点击「立即更新」等待离线版本就绪后刷新页面；
 * - 刷新完成后自动清理地址栏中的 ?_rev 缓存穿透参数，保持 URL 整洁。
 */
export function useUpdateCheck(): UpdateNoticeState {
  const [available, setAvailable] = useState<BuildMeta | null>(null);
  const [updating, setUpdating] = useState(false);
  const baselineHashRef = useRef<string | null>(null);
  const dismissedHashRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // 更新刷新落地后自动清理一次性 ?_rev 查询参数
    try {
      const current = new URL(window.location.href);
      if (current.searchParams.has('_rev')) {
        current.searchParams.delete('_rev');
        window.history.replaceState(null, '', current.pathname + current.search + current.hash);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof fetch !== 'function') return;
    let alive = true;

    const base = import.meta.env.BASE_URL || '/';
    const metaUrlBase = `${base.endsWith('/') ? base : `${base}/`}__build_meta.json`;

    const checkNow = async () => {
      try {
        const res = await fetch(`${metaUrlBase}?t=${Date.now()}`, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
        });
        if (!res.ok || !alive) return;
        const meta = (await res.json()) as BuildMeta;
        if (!meta?.buildHash) return;

        if (baselineHashRef.current === null) {
          const compiledHash = typeof __OVERCONTROL_BUILD_HASH__ === 'string' ? __OVERCONTROL_BUILD_HASH__ : meta.buildHash;
          baselineHashRef.current = import.meta.env.DEV ? meta.buildHash : compiledHash;
          if (!import.meta.env.DEV && meta.buildHash !== compiledHash && dismissedHashRef.current !== meta.buildHash) {
            setAvailable(meta);
          }
          return;
        }

        if (meta.buildHash !== baselineHashRef.current && dismissedHashRef.current !== meta.buildHash) {
          setAvailable(meta);
        }
      } catch {
        // 弱网或离线时静默跳过
      }
    };

    void checkNow();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkNow();
      }
    }, POLL_INTERVAL_MS);

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        void checkNow();
      }
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);

    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, []);

  const dismiss = useCallback(() => {
    if (available) {
      dismissedHashRef.current = available.buildHash;
    }
    setAvailable(null);
  }, [available]);

  const applyUpdate = useCallback(async () => {
    if (updating) return;
    setUpdating(true);
    try {
      await activateUpdate(available?.buildHash);
      const url = new URL(window.location.href);
      url.searchParams.set('_rev', available?.buildHash ?? String(Date.now()));
      window.location.replace(url.toString());
    } catch (error) {
      setUpdating(false);
      throw error;
    }
  }, [available, updating]);

  return { available, updating, dismiss, applyUpdate };
}
