import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { V2FirstSceneView } from './v2/V2FirstSceneView';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root mount element #root not found');
}

// 生产构建彻底关闭旧版 legacy 入口与 DebugLab，杜绝通过 /?legacy=1&debug=1 污染正式存档（P1-15）
const useLegacy =
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('legacy') === '1';
const LegacyApp = useLegacy ? lazy(() => import('./App').then((m) => ({ default: m.App }))) : null;

// 主场景包含重型 WebGL 上下文、着色器编译与音频引擎，避免在开发模式下重复挂载销毁双倍耗时；仅按需懒加载旧版入口。
createRoot(rootEl).render(
  LegacyApp ? (
    <Suspense fallback={null}>
      <LegacyApp />
    </Suspense>
  ) : (
    <V2FirstSceneView />
  ),
);

if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
    .catch(error => console.warn('离线资源注册失败', error));
}
