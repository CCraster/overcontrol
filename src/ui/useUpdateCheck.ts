import { useCallback, useEffect, useRef, useState } from 'react';
import {
  activateServiceWorkerUpdate,
  buildCacheBustReloadUrl,
  cleanRevQueryParam,
  createUpdatePoller,
  type BuildMeta,
  type UpdatePoller,
} from '../vendor/web-game-kit/update';

export type { BuildMeta };

export interface UpdateNoticeState {
  available: BuildMeta | null;
  updating: boolean;
  dismiss: () => void;
  applyUpdate: () => Promise<void>;
}

const POLL_INTERVAL_MS = 8000;

function getCompiledBuildHash(): string | null {
  return typeof __OVERCONTROL_BUILD_HASH__ === 'string' ? __OVERCONTROL_BUILD_HASH__ : null;
}

/** 跟踪同一个 Worker 到激活完成；多标签已激活目标版本直接放行，候选版本不匹配时强制复查而不激活旧版本（M-07 / P1-05）。 */
export async function activateUpdate(expectedBuildHash?: string): Promise<void> {
  await activateServiceWorkerUpdate({
    expectedBuildHash,
    compiledBuildHash: getCompiledBuildHash(),
  });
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
  const pollerRef = useRef<UpdatePoller | null>(null);
  const updatingRef = useRef(false);

  useEffect(() => {
    cleanRevQueryParam('_rev');
  }, []);

  useEffect(() => {
    const base = import.meta.env.BASE_URL || '/';
    const metaUrl = `${base.endsWith('/') ? base : `${base}/`}__build_meta.json`;
    const poller = createUpdatePoller({
      metaUrl,
      compiledBuildHash: getCompiledBuildHash(),
      isDev: import.meta.env.DEV,
      intervalMs: POLL_INTERVAL_MS,
      onAvailable: (meta) => setAvailable(meta),
    });
    pollerRef.current = poller;
    return () => {
      poller.dispose();
      if (pollerRef.current === poller) {
        pollerRef.current = null;
      }
    };
  }, []);

  const dismiss = useCallback(() => {
    if (available) {
      pollerRef.current?.dismiss(available.buildHash);
    }
    setAvailable(null);
  }, [available]);

  const applyUpdate = useCallback(async () => {
    if (updating || updatingRef.current) return;
    updatingRef.current = true;
    setUpdating(true);
    try {
      await activateUpdate(available?.buildHash);
      window.location.replace(buildCacheBustReloadUrl(available?.buildHash, '_rev'));
    } catch (error) {
      updatingRef.current = false;
      setUpdating(false);
      throw error;
    }
  }, [available, updating]);

  return { available, updating, dismiss, applyUpdate };
}
