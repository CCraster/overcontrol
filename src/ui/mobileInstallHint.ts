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

const STORAGE_KEY = 'overcontrol.mobileInstallHint.v1';
const PROMPT_DELAY_MS = 1200;
const SECOND_PROMPT_DELAY_DAYS = 3;
const THIRD_PROMPT_DELAY_DAYS = 7;
const MAX_AUTO_PROMPTS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

interface StoredHintState {
  shownCount: number;
  lastShownAt: number;
  dismissedForever: boolean;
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

let lockedOrientationForFullscreen = false;
let cleanupOrientationGuard: (() => void) | null = null;
let pageFallbackState: StoredHintState | undefined;

export function resetMobileInstallHintRuntimeForTests(): void {
  pageFallbackState = undefined;
  cleanupOrientationGuard?.();
  cleanupOrientationGuard = null;
  lockedOrientationForFullscreen = false;
}

export function isIosDevice(
  ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
): boolean {
  return /iPhone|iPad|iPod/i.test(ua) || (platform === 'MacIntel' && maxTouchPoints > 1);
}

export function isMobileBrowser(
  ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
): boolean {
  if (isIosDevice(ua, platform, maxTouchPoints)) return true;
  if (/Android|Mobile|HarmonyOS/i.test(ua)) return true;
  return false;
}

export function detectMobileBrowserKind(
  ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  platform: string = typeof navigator !== 'undefined' ? navigator.platform : '',
  maxTouchPoints: number = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0,
): MobileBrowserKind {
  if (/MicroMessenger|Feishu|Lark|DingTalk|QQ\/|Weibo|ByteLocale|aweme/i.test(ua)) {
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

export function getDisplayMode(): DisplayMode {
  if (typeof window === 'undefined') return 'browser';
  const nav = navigator as NavigatorWithStandalone;
  if (nav.standalone === true) return 'standalone';
  if (
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches)
  ) {
    return 'standalone';
  }
  return 'browser';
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

/** 只有页面自身通过 Fullscreen API 进入的全屏可退出，因此优先判断 fullscreenElement（P2-R2-01）。 */
export function getFullscreenControl(): FullscreenControlState {
  if (typeof window === 'undefined') return 'hidden';
  if (isFullscreenActive()) return 'exit';
  if (getDisplayMode() === 'standalone') return 'hidden';
  if (isIosDevice()) return 'guide';
  if (supportsNativeFullscreen()) return 'enter';
  if (isMobileBrowser()) return 'guide';
  return 'hidden';
}

/** 部分安卓浏览器在进入全屏时会意外旋转屏幕：仅记录并恢复入场前方向，不强锁横屏玩家为竖屏（P2-R2-01）。 */
function restoreEntryOrientation(orientation: LockableOrientation, before: OrientationType): void {
  cleanupOrientationGuard?.();
  cleanupOrientationGuard = null;
  const lock = typeof orientation.lock === 'function' ? orientation.lock.bind(orientation) : null;
  if (!lock || typeof orientation.unlock !== 'function') return;
  let requested = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const hasDocEvents = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
  const hasOriEvents = typeof orientation.addEventListener === 'function';

  const stopWatching = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (hasOriEvents) orientation.removeEventListener('change', correct);
    if (!requested) removeExitListeners();
  };
  const removeExitListeners = () => {
    if (hasDocEvents) {
      document.removeEventListener('fullscreenchange', onExit);
      document.removeEventListener('webkitfullscreenchange', onExit);
    }
  };
  const onExit = () => {
    if (isFullscreenActive()) return;
    stopWatching();
    removeExitListeners();
    if (requested) {
      lockedOrientationForFullscreen = false;
      try {
        orientation.unlock();
      } catch {
        // 忽略解锁异常
      }
    }
    cleanupOrientationGuard = null;
  };
  const correct = () => {
    if (!isFullscreenActive() || orientation.type === before) return;
    requested = true;
    lockedOrientationForFullscreen = true;
    stopWatching();
    void lock(before).catch(() => {
      lockedOrientationForFullscreen = false;
      removeExitListeners();
      cleanupOrientationGuard = null;
    });
  };
  timer = setTimeout(stopWatching, 750);
  if (hasDocEvents) {
    document.addEventListener('fullscreenchange', onExit);
    document.addEventListener('webkitfullscreenchange', onExit);
  }
  if (hasOriEvents) {
    orientation.addEventListener('change', correct);
  }
  cleanupOrientationGuard = () => {
    stopWatching();
    removeExitListeners();
  };
  correct();
}

/**
 * 切换原生全屏状态。
 * 区分请求失败与成功退出：requestFullscreen / exitFullscreen 失败时显式 reject，方便调用方降级为安装引导弹窗（P2-R2-01）。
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

function parseHintRaw(raw: string | null): StoredHintState | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredHintState>;
    return {
      shownCount: typeof parsed.shownCount === 'number' && Number.isFinite(parsed.shownCount) && parsed.shownCount >= 0 ? parsed.shownCount : 0,
      lastShownAt: typeof parsed.lastShownAt === 'number' && Number.isFinite(parsed.lastShownAt) && parsed.lastShownAt >= 0 ? parsed.lastShownAt : 0,
      dismissedForever: parsed.dismissedForever === true,
    };
  } catch {
    return undefined;
  }
}

function readFrom(kind: 'localStorage' | 'sessionStorage'): StoredHintState | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return parseHintRaw(window[kind]?.getItem(STORAGE_KEY) ?? null);
  } catch {
    return undefined;
  }
}

function readState(): StoredHintState {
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
}

function writeState(state: StoredHintState): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(state);
  try {
    window.localStorage.setItem(STORAGE_KEY, serialized);
    pageFallbackState = undefined;
  } catch {
    // P1-R2-07：localStorage 写满或受限时降级至 sessionStorage + 页面内存，杜绝每 1.2s 反复弹窗
    pageFallbackState = state;
    try {
      window.sessionStorage?.setItem(STORAGE_KEY, serialized);
    } catch {
      // 双存储均受限时保留 pageFallbackState 守卫本页生命周期
    }
  }
}

export function shouldAutoPromptMobileInstall(now: number = Date.now()): boolean {
  if (typeof window === 'undefined') return false;
  if (!isMobileBrowser()) return false;
  if (getDisplayMode() === 'standalone' || isFullscreenActive()) return false;
  const state = readState();
  if (state.dismissedForever || state.shownCount >= MAX_AUTO_PROMPTS) return false;
  if (state.shownCount === 0) return true;
  const waitDays = state.shownCount === 1 ? SECOND_PROMPT_DELAY_DAYS : THIRD_PROMPT_DELAY_DAYS;
  return now - state.lastShownAt >= waitDays * DAY_MS;
}

export function recordMobileInstallHintShown(now: number = Date.now()): void {
  const prev = readState();
  writeState({
    shownCount: prev.shownCount + 1,
    lastShownAt: now,
    dismissedForever: prev.dismissedForever,
  });
}

export function dismissMobileInstallHintForever(now: number = Date.now()): void {
  const prev = readState();
  writeState({
    shownCount: Math.max(prev.shownCount, 1),
    lastShownAt: prev.lastShownAt || now,
    dismissedForever: true,
  });
}

export function scheduleMobileInstallHint(
  onOpen: () => void,
  delayMs: number = PROMPT_DELAY_MS,
): () => void {
  if (typeof window === 'undefined' || !shouldAutoPromptMobileInstall()) {
    return () => {};
  }
  let fired = false;
  let timerId: number | null = window.setTimeout(() => {
    timerId = null;
    if (fired) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (!shouldAutoPromptMobileInstall()) return;
    fired = true;
    recordMobileInstallHintShown();
    onOpen();
  }, delayMs);

  const onVisChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', onVisChange);
  }
  return () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', onVisChange);
    }
  };
}
