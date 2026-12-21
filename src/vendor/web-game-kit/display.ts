// AUTO-GENERATED from shared web-game-kit (display.ts) — DO NOT EDIT DIRECTLY.
// Maintained in monorepo packages/web-game-kit/src/display.ts (sync via: make web-game-kit-sync)
export type DisplayMode = 'standalone' | 'browser';

export type MobileBrowserKind =
  | 'ios-safari'
  | 'ios-chrome'
  | 'ios-edge'
  | 'android-chrome'
  | 'android-edge'
  | 'android-other'
  | 'in-app'
  | 'other';

export type FullscreenControlState = 'enter' | 'exit' | 'guide' | 'hidden';

export interface StoredInstallHintState {
  shownCount: number;
  lastShownAt: number;
  dismissedForever: boolean;
}

export interface InstallHintSchedulerConfig {
  /** 独立存储键，避免同源不同子项目互相污染冷却记录。 */
  storageKey: string;
  /** 首次进入后延迟弹窗毫秒数（默认 1200ms）。 */
  promptDelayMs?: number;
  /** 第 2 次、第 3 次自动弹窗的退避天数（默认 [3, 7]）。 */
  retryDelayDays?: readonly number[];
  /** 最大自动弹出次数（默认 3 次；手动点击「全屏」打开不计入）。 */
  maxAutoPrompts?: number;
}

export interface InstallHintScheduler {
  shouldAutoPrompt(now?: number): boolean;
  recordShown(now?: number): void;
  dismissForever(now?: number): void;
  schedule(onOpen: () => void, delayMs?: number): () => void;
  resetRuntimeForTests(): void;
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

interface DocumentWithWebkitFullscreen extends Document {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface ElementWithWebkitFullscreen extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: OrientationType) => Promise<void>;
};

const DAY_MS = 24 * 60 * 60 * 1000;

let lockedOrientationForFullscreen = false;
let cleanupOrientationGuard: (() => void) | null = null;

/** 仅用于测试重置全屏方向守卫运行时状态。 */
export function resetFullscreenRuntimeForTests(): void {
  cleanupOrientationGuard?.();
  cleanupOrientationGuard = null;
  lockedOrientationForFullscreen = false;
}

/** 识别 iOS / iPadOS 设备（含桌面 UA 形态的 iPadOS）。 */
export function isIosDevice(
  ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
): boolean {
  return /iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

/** 识别移动端浏览器（iOS / Android / HarmonyOS / Mobile）。 */
export function isMobileBrowser(
  ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
): boolean {
  if (isIosDevice(ua, platform, maxTouchPoints)) return true;
  if (/Android|Mobile|HarmonyOS/i.test(ua)) return true;
  return false;
}

/** 细粒度识别移动端宿主浏览器，用于展示对应「添加到主屏幕」引导步骤。 */
export function detectMobileBrowserKind(
  ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
): MobileBrowserKind {
  if (/MicroMessenger|Feishu|Lark|DingTalk|QQ\/|Weibo|ByteLocale|aweme|FBAN|FBAV|Instagram|Line\/|; wv\)/i.test(ua)) {
    return 'in-app';
  }
  if (isIosDevice(ua, platform, maxTouchPoints)) {
    if (/EdgiOS/i.test(ua)) return 'ios-edge';
    if (/CriOS/i.test(ua)) return 'ios-chrome';
    return 'ios-safari';
  }
  if (/Android|HarmonyOS/i.test(ua)) {
    if (/EdgA/i.test(ua)) return 'android-edge';
    if (/Chrome|Chromium/i.test(ua) && !/OPR|SamsungBrowser|UCBrowser|Quark|MiuiBrowser|HuaweiBrowser/i.test(ua)) {
      return 'android-chrome';
    }
    return 'android-other';
  }
  return 'other';
}

/** 判定当前窗口处于独立主屏幕 PWA 态还是普通浏览器标签页态。 */
export function getDisplayMode(): DisplayMode {
  if (typeof window === 'undefined') return 'browser';
  const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithStandalone) : undefined;
  if (nav?.standalone === true) return 'standalone';
  if (
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches)
  ) {
    return 'standalone';
  }
  return 'browser';
}

export interface SyncStandaloneClassOptions {
  /** 是否仅在 iOS / iPadOS 设备下挂载该类（默认 false，匹配所有主屏幕独立 PWA 窗口）。 */
  iosOnly?: boolean;
  /** 挂载在 html 根元素上的类名（默认 'ios-standalone'）。 */
  className?: string;
}

/** 主屏幕独立窗口下同步 html 根类名（默认 ios-standalone），便于 CSS 回退完整 100vh 消除底部色条。 */
export function syncStandaloneClass(options: SyncStandaloneClassOptions = {}): boolean {
  if (typeof document === 'undefined') return false;
  const { iosOnly = false, className = 'ios-standalone' } = options;
  const active = getDisplayMode() === 'standalone' && (!iosOnly || isIosDevice());
  document.documentElement?.classList?.toggle?.(className, active);
  return active;
}

export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as DocumentWithWebkitFullscreen;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function supportsNativeFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as DocumentWithWebkitFullscreen;
  const root = document.documentElement as ElementWithWebkitFullscreen | null;
  if (!root) return false;
  const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true;
  if (!enabled) return false;
  return typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function';
}

/**
 * 判定首页「全屏」按钮状态：
 * - 优先判断 fullscreenElement（只有页面自身通过 Fullscreen API 进入的全屏才展示退出全屏）；
 * - 主屏幕 standalone 态隐藏按钮；
 * - iOS 设备无原生 HTML Fullscreen API，统一返回 guide 展示「全屏」引导；
 * - 其他支持原生全屏返回 enter，其余移动端降级 guide，桌面不支持隐藏。
 */
export function getFullscreenControl(): FullscreenControlState {
  if (typeof window === 'undefined') return 'hidden';
  if (isFullscreenActive()) return 'exit';
  if (getDisplayMode() === 'standalone') return 'hidden';
  if (isIosDevice()) return 'guide';
  if (supportsNativeFullscreen()) return 'enter';
  if (isMobileBrowser()) return 'guide';
  return 'hidden';
}

/** 部分安卓浏览器进入全屏时会意外自动横屏：仅在入场 750ms 内恢复原方向，不强锁横屏玩家为竖屏。 */
function restoreEntryOrientation(orientation: LockableOrientation, before: OrientationType): void {
  cleanupOrientationGuard?.();
  cleanupOrientationGuard = null;
  const lock = typeof orientation.lock === 'function' ? orientation.lock.bind(orientation) : null;
  if (!lock || typeof orientation.unlock !== 'function') return;
  let active = true;
  let requested = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const hasDocEvents = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
  const hasOriEvents = typeof orientation.addEventListener === 'function';

  const clearSelfGuard = () => {
    if (cleanupOrientationGuard === cleanup) {
      cleanupOrientationGuard = null;
    }
  };
  const removeExitListeners = () => {
    if (hasDocEvents) {
      document.removeEventListener('fullscreenchange', onExit);
      document.removeEventListener('webkitfullscreenchange', onExit);
    }
  };
  const stopWatching = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (hasOriEvents) orientation.removeEventListener('change', correct);
    if (!requested) {
      active = false;
      removeExitListeners();
      clearSelfGuard();
    }
  };
  const onExit = () => {
    if (!active || isFullscreenActive()) return;
    active = false;
    stopWatching();
    removeExitListeners();
    if (requested) {
      lockedOrientationForFullscreen = false;
      try {
        orientation.unlock();
      } catch {
        // 忽略方向解锁异常
      }
    }
    clearSelfGuard();
  };
  const correct = () => {
    if (!active || !isFullscreenActive() || orientation.type === before) return;
    requested = true;
    lockedOrientationForFullscreen = true;
    stopWatching();
    void lock(before).catch(() => {
      // 忽略已过期轮次的延迟 reject，避免误清新一轮全屏的方向锁与监听器
      if (!active) return;
      active = false;
      lockedOrientationForFullscreen = false;
      removeExitListeners();
      clearSelfGuard();
    });
  };
  const cleanup = () => {
    active = false;
    stopWatching();
    removeExitListeners();
    clearSelfGuard();
  };

  timer = setTimeout(stopWatching, 750);
  if (hasDocEvents) {
    document.addEventListener('fullscreenchange', onExit);
    document.addEventListener('webkitfullscreenchange', onExit);
  }
  if (hasOriEvents) {
    orientation.addEventListener('change', correct);
  }
  cleanupOrientationGuard = cleanup;
  correct();
}

/**
 * 切换原生全屏状态。
 * requestFullscreen / exitFullscreen 失败时显式 reject，方便调用方降级为添加到主屏幕全屏引导弹窗。
 */
export async function toggleFullscreen(action?: 'enter' | 'exit'): Promise<boolean> {
  if (typeof document === 'undefined') {
    throw new Error('当前环境不支持全屏接口');
  }
  const doc = document as DocumentWithWebkitFullscreen;
  const root = document.documentElement as ElementWithWebkitFullscreen | null;
  if (!root) {
    throw new Error('页面根节点未就绪');
  }
  const wantsExit = action ? action === 'exit' : isFullscreenActive();
  if (wantsExit) {
    if (typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
    } else if (typeof doc.webkitExitFullscreen === 'function') {
      await doc.webkitExitFullscreen();
    }
    restoreOrientationIfLocked();
    return false;
  }
  const request =
    typeof root.requestFullscreen === 'function'
      ? () => root.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions)
      : typeof root.webkitRequestFullscreen === 'function'
        ? () => root.webkitRequestFullscreen!()
        : null;
  if (!request) {
    throw new Error('浏览器未开放全屏接口');
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const orientation =
    /Android/i.test(ua) && typeof screen !== 'undefined'
      ? (screen.orientation as LockableOrientation | undefined)
      : undefined;
  const before = orientation?.type;
  await request();
  if (orientation && before) {
    restoreEntryOrientation(orientation, before);
  }
  return true;
}

export function restoreOrientationIfLocked(): void {
  cleanupOrientationGuard?.();
  cleanupOrientationGuard = null;
  if (!lockedOrientationForFullscreen) return;
  lockedOrientationForFullscreen = false;
  try {
    const orientation =
      typeof screen !== 'undefined' ? (screen.orientation as LockableOrientation | undefined) : undefined;
    orientation?.unlock?.();
  } catch {
    // 忽略方向解锁异常
  }
}

/**
 * 创建带存储受限降级保护的「添加到主屏幕」引导冷却调度器：
 * localStorage 写满或隐私模式受限时自动退化至 sessionStorage + 页面内存，杜绝反复弹窗。
 */
export function createInstallHintScheduler(config: InstallHintSchedulerConfig): InstallHintScheduler {
  const storageKey = config.storageKey;
  const defaultPromptDelayMs = config.promptDelayMs ?? 1200;
  const retryDelayDays = config.retryDelayDays ?? [3, 7];
  const maxAutoPrompts = config.maxAutoPrompts ?? 3;
  let pageFallbackState: StoredInstallHintState | undefined;

  const parseRaw = (raw: string | null): StoredInstallHintState | undefined => {
    if (!raw) return undefined;
    try {
      const parsed = JSON.parse(raw) as Partial<StoredInstallHintState>;
      return {
        shownCount:
          typeof parsed.shownCount === 'number' && Number.isFinite(parsed.shownCount) && parsed.shownCount >= 0
            ? parsed.shownCount
            : 0,
        lastShownAt:
          typeof parsed.lastShownAt === 'number' && Number.isFinite(parsed.lastShownAt) && parsed.lastShownAt >= 0
            ? parsed.lastShownAt
            : 0,
        dismissedForever: parsed.dismissedForever === true,
      };
    } catch {
      return undefined;
    }
  };

  const readFrom = (kind: 'localStorage' | 'sessionStorage'): StoredInstallHintState | undefined => {
    if (typeof window === 'undefined') return undefined;
    try {
      return parseRaw(window[kind]?.getItem(storageKey) ?? null);
    } catch {
      return undefined;
    }
  };

  const readState = (): StoredInstallHintState => {
    const stored = readFrom('localStorage');
    const fallback = pageFallbackState ?? readFrom('sessionStorage');
    if (
      fallback &&
      !stored?.dismissedForever &&
      (fallback.dismissedForever ||
        fallback.shownCount > (stored?.shownCount ?? 0) ||
        fallback.lastShownAt > (stored?.lastShownAt ?? 0))
    ) {
      return fallback;
    }
    return stored ?? { shownCount: 0, lastShownAt: 0, dismissedForever: false };
  };

  const writeState = (state: StoredInstallHintState): void => {
    if (typeof window === 'undefined') return;
    const serialized = JSON.stringify(state);
    try {
      window.localStorage.setItem(storageKey, serialized);
      pageFallbackState = undefined;
    } catch {
      pageFallbackState = state;
      try {
        window.sessionStorage?.setItem(storageKey, serialized);
      } catch {
        // 双存储均受限时保留 pageFallbackState 守卫本页生命周期
      }
    }
  };

  const shouldAutoPrompt = (now: number = Date.now()): boolean => {
    if (typeof window === 'undefined') return false;
    if (!isMobileBrowser()) return false;
    if (getDisplayMode() === 'standalone' || isFullscreenActive()) return false;
    const state = readState();
    if (state.dismissedForever || state.shownCount >= maxAutoPrompts) return false;
    if (state.shownCount === 0) return true;
    const delayIdx = Math.min(state.shownCount - 1, Math.max(0, retryDelayDays.length - 1));
    const waitDays = retryDelayDays[delayIdx] ?? 7;
    return now - state.lastShownAt >= waitDays * DAY_MS;
  };

  const recordShown = (now: number = Date.now()): void => {
    const prev = readState();
    writeState({
      shownCount: prev.shownCount + 1,
      lastShownAt: now,
      dismissedForever: prev.dismissedForever,
    });
  };

  const dismissForever = (now: number = Date.now()): void => {
    const prev = readState();
    writeState({
      shownCount: Math.max(prev.shownCount, 1),
      lastShownAt: prev.lastShownAt || now,
      dismissedForever: true,
    });
  };

  const schedule = (onOpen: () => void, delayMs: number = defaultPromptDelayMs): (() => void) => {
    if (typeof window === 'undefined' || !shouldAutoPrompt()) {
      return () => {};
    }
    let fired = false;
    let visAttached = false;
    const detachVisibility = () => {
      if (visAttached && typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onVisChange);
        visAttached = false;
      }
    };
    const onVisChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        if (timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
        }
        detachVisibility();
      }
    };
    let timerId: number | null = window.setTimeout(() => {
      timerId = null;
      detachVisibility();
      if (fired) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!shouldAutoPrompt()) return;
      fired = true;
      recordShown();
      onOpen();
    }, delayMs);

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisChange);
      visAttached = true;
    }
    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      detachVisibility();
    };
  };

  const resetRuntimeForTests = (): void => {
    pageFallbackState = undefined;
    resetFullscreenRuntimeForTests();
  };

  return {
    shouldAutoPrompt,
    recordShown,
    dismissForever,
    schedule,
    resetRuntimeForTests,
  };
}

/**
 * 同步 iOS Safari 系统顶栏/底栏与页面边缘单色锚点：
 * 将 --scene-edge、html/body 背景与 meta[name="theme-color"] 统一为同一色值，消除上下硬色块断层。
 */
export function syncSceneChromeColor(color: string, cssVarName: string = '--scene-edge'): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (root) {
    root.style?.setProperty?.(cssVarName, color);
    if (root.style) root.style.backgroundColor = color;
  }
  if (document.body?.style) {
    document.body.style.backgroundColor = color;
  }

  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta && document.head) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  if (meta) {
    meta.content = color;
  }

  // iOS 26/27 Safari (Liquid Glass) 忽略 meta[name="theme-color"]，由 WebKit updateFixedContainerEdges
  // 采样贴顶/贴底全宽 position:fixed 元素的实色 background-color 且会缓存首屏采样值。
  // 对标记 data-chrome-anchor="solid" 的锚点写入实色并在变色时重建节点，强制 Safari 立刻同步新场景色。
  if (typeof document.querySelectorAll === 'function') {
    const anchors = document.querySelectorAll<HTMLElement>('[data-chrome-anchor="solid"]');
    anchors.forEach((anchor) => {
      const prevColor = anchor.dataset?.chromeColor;
      if (anchor.style) {
        anchor.style.backgroundColor = color;
      }
      if (anchor.dataset) {
        anchor.dataset.chromeColor = color;
      }
      if (
        prevColor &&
        prevColor !== color &&
        typeof anchor.replaceWith === 'function' &&
        typeof anchor.cloneNode === 'function'
      ) {
        const fresh = anchor.cloneNode(true) as HTMLElement;
        anchor.replaceWith(fresh);
        void fresh.offsetHeight;
      }
    });
  }
}

/**
 * 幂等挂载 iOS 26/27 Safari (Liquid Glass) 顶底实色采色锚点（data-chrome-anchor="solid"）。
 * 建议在应用根容器挂载完成后调用一次，或在模板中直接渲染同名节点；配合 syncSceneChromeColor 即可自动驱动系统上下栏变色。
 */
export function ensureSafariChromeAnchors(
  container?: HTMLElement | null,
): { top: HTMLElement | null; bottom: HTMLElement | null } {
  if (typeof document === 'undefined') {
    return { top: null, bottom: null };
  }
  const host = container ?? document.body;
  if (!host || typeof document.createElement !== 'function') {
    return { top: null, bottom: null };
  }
  const ensureOne = (className: string): HTMLElement => {
    const existing = host.querySelector?.<HTMLElement>(`.${className}`);
    if (existing) {
      existing.setAttribute?.('data-chrome-anchor', 'solid');
      return existing;
    }
    const el = document.createElement('div');
    el.className = className;
    el.setAttribute('data-chrome-anchor', 'solid');
    el.setAttribute('aria-hidden', 'true');
    if (typeof host.prepend === 'function') {
      host.prepend(el);
    } else {
      host.appendChild?.(el);
    }
    return el;
  };
  const bottom = ensureOne('safari-bottom-chrome-anchor');
  const top = ensureOne('safari-top-chrome-anchor');
  return { top, bottom };
}

export interface VisibleViewportInsetSyncOptions {
  /** 返回主应用容器节点（用于比对其 100vh 布局高度与真实可见视口高度）。 */
  getAppElement?: () => HTMLElement | null;
  /** 写入底部溢出裁切补偿的 CSS 变量名（默认 '--hud-bottom-clip'）。 */
  bottomClipCssVar?: string;
  /** 写入真实可见视口高度的 CSS 变量名（默认 '--visible-viewport-h'）。 */
  visibleHeightCssVar?: string;
  /** 冷启动后补测延迟（毫秒，默认 [120, 350, 800]），覆盖 iOS 独立 PWA 首次入场视口回弹。 */
  settleDelaysMs?: readonly number[];
}

export interface VisibleViewportInsetSnapshot {
  appHeight: number;
  visibleHeight: number;
  overflowBottom: number;
}

/**
 * 计算并回写 iOS 独立 PWA 下 100vh 与真实可见视口的底部差值：
 * 当系统扣除顶部状态栏或冷启动阶段 window.innerHeight < 100vh 时，
 * 将多出的溢出高度写入 --hud-bottom-clip，避免贴底工具栏与弹窗被推出可见屏底之外。
 */
export function syncVisibleViewportInsets(
  options: VisibleViewportInsetSyncOptions = {},
): VisibleViewportInsetSnapshot {
  const {
    getAppElement,
    bottomClipCssVar = '--hud-bottom-clip',
    visibleHeightCssVar = '--visible-viewport-h',
  } = options;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { appHeight: 0, visibleHeight: 0, overflowBottom: 0 };
  }
  const root = document.documentElement;
  const appEl = getAppElement?.() ?? document.body;
  const rectH = appEl?.getBoundingClientRect?.().height ?? 0;
  const innerH = window.innerHeight > 0 ? window.innerHeight : rectH;
  const appHeight = rectH > 0 ? rectH : innerH;
  const vv = window.visualViewport;
  const vvH = vv && vv.height > 0 ? vv.height + (vv.offsetTop ?? 0) : innerH;
  const visibleHeight = Math.min(innerH, vvH);
  const overflowBottom =
    Number.isFinite(visibleHeight) && appHeight > visibleHeight + 1
      ? Math.ceil(appHeight - visibleHeight)
      : 0;
  root?.style?.setProperty?.(bottomClipCssVar, `${overflowBottom}px`);
  root?.style?.setProperty?.(visibleHeightCssVar, `${Math.max(1, Math.round(visibleHeight))}px`);
  return { appHeight, visibleHeight, overflowBottom };
}

/**
 * 挂载真实可见视口与底部裁切补偿同步器（含首帧 rAF、冷启动补测及旋转/缩放监听），
 * 返回统一的清理函数供应用 dispose 时释放全部监听与定时器。
 */
export function installVisibleViewportInsetSync(
  options: VisibleViewportInsetSyncOptions = {},
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  const delays = options.settleDelaysMs ?? [120, 350, 800];
  let disposed = false;
  const sync = () => {
    if (disposed) return;
    syncVisibleViewportInsets(options);
  };
  sync();
  const rafId =
    typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame(sync) : 0;
  const setTimer = typeof window.setTimeout === 'function' ? window.setTimeout.bind(window) : globalThis.setTimeout;
  const clearTimer =
    typeof window.clearTimeout === 'function' ? window.clearTimeout.bind(window) : globalThis.clearTimeout;
  const timers = delays.map((ms) => setTimer(sync, ms));

  window.addEventListener?.('resize', sync);
  window.addEventListener?.('orientationchange', sync);
  window.addEventListener?.('pageshow', sync);
  document.addEventListener?.('visibilitychange', sync);
  window.visualViewport?.addEventListener?.('resize', sync);
  window.visualViewport?.addEventListener?.('scroll', sync);

  return () => {
    disposed = true;
    if (rafId && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId);
    }
    for (const t of timers) {
      clearTimer(t);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener?.('resize', sync);
      window.removeEventListener?.('orientationchange', sync);
      window.removeEventListener?.('pageshow', sync);
      window.visualViewport?.removeEventListener?.('resize', sync);
      window.visualViewport?.removeEventListener?.('scroll', sync);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener?.('visibilitychange', sync);
    }
  };
}
