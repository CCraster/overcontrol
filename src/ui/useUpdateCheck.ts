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

function waitForActivation(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error('离线版本安装或激活超时')), 4000);
    function finish(error?: Error) {
      clearTimeout(timeout);
      worker.removeEventListener('statechange', check);
      if (error) reject(error);
      else resolve();
    }
    function check() {
      if (worker.state === 'activated') finish();
      else if (worker.state === 'redundant') finish(new Error('新版离线资源安装失败或已失效'));
      else if (worker.state === 'installed') {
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

/** 跟踪同一个 Worker 到激活完成。旧缓存始终由接管页面的新 Worker 清理。 */
export async function activateUpdate(): Promise<void> {
  const scope = new URL('./', window.location.href).href;
  const registration = await navigator.serviceWorker?.getRegistration(scope);
  if (registration?.scope !== scope) {
    const response = await fetch(new URL('__build_meta.json', scope), { cache: 'no-store' });
    if (!response.ok) throw new Error(`版本检查失败（HTTP ${response.status}）`);
    return;
  }

  const previous = registration.active;
  if (!registration.installing && !registration.waiting && previous?.state !== 'activating') {
    try {
      await registration.update();
    } catch (cause) {
      throw new Error('检查离线版本失败，请联网后重试', { cause });
    }
  }
  const candidate = registration.installing ?? registration.waiting ?? registration.active;
  if (!candidate || (candidate === previous && candidate.state === 'activated'))
    throw new Error('新版离线资源尚未就绪，请稍后重试');
  await waitForActivation(candidate);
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
      await activateUpdate();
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
