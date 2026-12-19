import {
  createInstallHintScheduler,
  detectMobileBrowserKind,
  getDisplayMode,
  getFullscreenControl,
  isFullscreenActive,
  isIosDevice,
  isMobileBrowser,
  restoreOrientationIfLocked,
  supportsNativeFullscreen,
  toggleFullscreen,
  type DisplayMode,
  type FullscreenControlState,
  type MobileBrowserKind,
} from '../vendor/web-game-kit/display';

export type { DisplayMode, FullscreenControlState, MobileBrowserKind };
export {
  detectMobileBrowserKind,
  getDisplayMode,
  getFullscreenControl,
  isFullscreenActive,
  isIosDevice,
  isMobileBrowser,
  restoreOrientationIfLocked,
  supportsNativeFullscreen,
  toggleFullscreen,
};

const installHintScheduler = createInstallHintScheduler({
  storageKey: 'overcontrol.mobileInstallHint.v1',
  promptDelayMs: 1200,
  retryDelayDays: [3, 7],
  maxAutoPrompts: 3,
});

export function resetMobileInstallHintRuntimeForTests(): void {
  installHintScheduler.resetRuntimeForTests();
}

export function shouldAutoPromptMobileInstall(now?: number): boolean {
  return installHintScheduler.shouldAutoPrompt(now);
}

export function recordMobileInstallHintShown(now?: number): void {
  installHintScheduler.recordShown(now);
}

export function dismissMobileInstallHintForever(now?: number): void {
  installHintScheduler.dismissForever(now);
}

export function scheduleMobileInstallHint(onOpen: () => void, delayMs?: number): () => void {
  return installHintScheduler.schedule(onOpen, delayMs);
}
