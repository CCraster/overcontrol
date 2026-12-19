import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  detectMobileBrowserKind,
  dismissMobileInstallHintForever,
  getDisplayMode,
  getFullscreenControl,
  isFullscreenActive,
  isMobileBrowser,
  restoreOrientationIfLocked,
  type FullscreenControlState,
  type MobileBrowserKind,
} from '../ui/mobileInstallHint';

interface InstallStepsSpec {
  containerLabel: string;
  headline: string;
  steps: readonly string[];
  note?: string;
}

function getInstallStepsSpec(kind: MobileBrowserKind): InstallStepsSpec {
  switch (kind) {
    case 'ios-safari':
      return {
        containerLabel: 'iOS Safari',
        headline: '添加到主屏幕即可全屏无地址栏畅玩',
        steps: [
          '点击浏览器底部工具栏中间的「分享」图标（带向上箭头的方框）。',
          '在弹出的菜单中向上滑动，点击「添加到主屏幕」。',
          '确认名称为 OVERCONTROL 后点右上角「添加」，以后直接从桌面图标启动全屏。',
        ],
      };
    case 'ios-chrome':
      return {
        containerLabel: 'iOS Chrome',
        headline: '添加到主屏幕解锁全屏手操体验',
        steps: [
          '点击右上角地址栏旁的「分享」图标。',
          '在系统分享面板中选择「添加到主屏幕」。',
          '若未看到选项，可点击「在 Safari 中打开」后按 Safari 步骤添加到主屏幕。',
        ],
      };
    case 'ios-edge':
      return {
        containerLabel: 'iOS Edge',
        headline: '在 Edge 菜单中添加到主屏幕畅享全屏',
        steps: [
          '点击底部工具栏右侧的「⋯ / ≡」菜单按钮。',
          '点击「分享」，在系统分享面板中选择「添加到主屏幕」。',
          '若菜单折叠，可点击「在 Safari 中打开」再执行添加到主屏幕。',
        ],
      };
    case 'android-chrome':
      return {
        containerLabel: 'Android Chrome',
        headline: '安装到桌面，沉浸全屏开打',
        steps: [
          '点击右上角「⋮」菜单按钮。',
          '选择「添加到主屏幕」或「安装应用」。',
          '点击确认后，从桌面图标打开即可自动进入全屏模式。',
        ],
      };
    case 'android-edge':
      return {
        containerLabel: 'Android Edge',
        headline: '通过 Edge 添加到手机桌面全屏游玩',
        steps: [
          '点击底部工具栏的「≡」或「⋯」菜单按钮。',
          '向左滑动工具选项，选择「添加到手机」或「添加到主屏幕」。',
          '确认添加后，从桌面图标启动即可享受无地址栏全屏体验。',
        ],
      };
    case 'in-app':
      return {
        containerLabel: 'App 内置浏览器',
        headline: '先在系统默认浏览器打开，再添加到主屏幕',
        steps: [
          '点击右上角「⋯」菜单按钮。',
          '选择「在 Safari 中打开」或「在默认浏览器中打开」。',
          '跳转后再按浏览器菜单选择「添加到主屏幕」，即可全屏启动。',
        ],
        note: '微信、飞书等内置浏览器限制了全屏与桌面图标能力，建议改用系统默认浏览器。',
      };
    case 'android-other':
      return {
        containerLabel: '手机浏览器',
        headline: '添加到桌面图标获得更稳定的全屏体验',
        steps: [
          '打开浏览器底部或右上角菜单（≡ / ⋮）。',
          '选择「添加到主屏幕 / 添加到桌面 / 创建快捷方式」。',
          '若当前浏览器不支持，建议使用 Chrome 或 Edge 打开后添加。',
        ],
      };
    default:
      return {
        containerLabel: '当前浏览器',
        headline: '点击浏览器的添加到主屏幕或全屏按钮即可全屏体验',
        steps: [
          '在手机 Safari、Chrome 或 Edge 中打开本页并添加到主屏幕，可隐藏地址栏全屏游玩。',
          '桌面浏览器可直接点击首页顶部「全屏」按钮进入沉浸视口。',
        ],
      };
  }
}

/** 统一管理独立高层模态的焦点接管、Tab 循环、Esc 关闭与退场焦点还原（P2-R2-06 / P2-R3-06）。 */
export function useModalFocusTrap(
  dialogRef: RefObject<HTMLElement | null>,
  initialFocusRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  restoreFocusOnUnmount = true,
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const activeEl = document.activeElement as unknown;
    const prevFocused =
      restoreFocusOnUnmount &&
      typeof activeEl === 'object' &&
      activeEl !== null &&
      typeof (activeEl as { focus?: unknown }).focus === 'function' &&
      (typeof HTMLElement === 'undefined' || activeEl instanceof HTMLElement)
        ? (activeEl as HTMLElement)
        : null;
    initialFocusRef.current?.focus();

    const getFocusables = (): HTMLElement[] => {
      const root = dialogRef.current;
      if (!root) return [];
      return Array.from(
        root.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      );
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const focusables = getFocusables();
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !dialogRef.current?.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      if (restoreFocusOnUnmount && prevFocused && prevFocused.isConnected) {
        try {
          prevFocused.focus();
        } catch {
          // 忽略卸载后的焦点还原异常
        }
      }
    };
  }, [dialogRef, initialFocusRef, restoreFocusOnUnmount]);
}

export function LocalRecordNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`v2-local-record-notice${compact ? ' is-compact' : ''}`} role="note">
      <div className="v2-local-record-head">
        <span className="v2-local-record-tag">OFFLINE SAVE</span>
        <strong>本机离线记录保存提醒</strong>
      </div>
      <p>
        你的关卡解锁、404 车间改装、离线零件、连闯进度与演练徽标仅保存在<strong>当前设备的本地站点数据</strong>中（无账号系统，也不上传云端）。
      </p>
      <ul className="v2-local-record-list">
        <li>清除浏览器缓存、站点数据或更换浏览器可能导致本机进度丢失。</li>
        <li>无痕 / 隐私浏览会话结束后，临时保存的进度通常会被清空。</li>
        <li>部分设备的主屏幕图标与浏览器标签页使用相互独立的存储空间，进度可能不互通；建议选定常用入口固定游玩。</li>
      </ul>
    </div>
  );
}

export function MobileInstallGuideSteps({ compact = false }: { compact?: boolean }) {
  const kind = detectMobileBrowserKind();
  const spec = getInstallStepsSpec(kind);
  const displayMode = getDisplayMode();
  const mobile = isMobileBrowser();

  return (
    <div className={`v2-install-steps-box${compact ? ' is-compact' : ''}`}>
      <div className="v2-install-steps-head">
        <span className="v2-install-chip">{spec.containerLabel}</span>
        <strong>{displayMode === 'standalone' ? '当前已处于桌面全屏模式' : spec.headline}</strong>
      </div>
      {displayMode === 'standalone' ? (
        <p className="v2-install-standalone-ok">
          你已通过主屏幕全屏模式运行 OVERCONTROL。本机进度保存在当前入口的本地站点数据中，建议固定使用此入口继续推进战役。
        </p>
      ) : (
        <ol className="v2-install-ol">
          {spec.steps.map((step, i) => (
            <li key={i}>
              <span className="v2-install-num">{i + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      )}
      {spec.note ? <p className="v2-install-note">{spec.note}</p> : null}
      {compact && mobile ? <LocalRecordNotice compact /> : null}
    </div>
  );
}

export function useFullscreenControl(): FullscreenControlState {
  const [control, setControl] = useState<FullscreenControlState>(() => getFullscreenControl());

  useEffect(() => {
    const sync = () => {
      if (!isFullscreenActive()) restoreOrientationIfLocked();
      setControl(getFullscreenControl());
    };
    const hasDocEvents = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
    const hasWinEvents = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    if (hasDocEvents) {
      document.addEventListener('fullscreenchange', sync);
      document.addEventListener('webkitfullscreenchange', sync);
    }
    if (hasWinEvents) {
      window.addEventListener('resize', sync);
    }
    const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)')
      : null;
    mq?.addEventListener?.('change', sync);
    return () => {
      if (hasDocEvents && typeof document.removeEventListener === 'function') {
        document.removeEventListener('fullscreenchange', sync);
        document.removeEventListener('webkitfullscreenchange', sync);
      }
      if (hasWinEvents && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', sync);
      }
      mq?.removeEventListener?.('change', sync);
    };
  }, []);

  return control;
}

export interface MobileInstallGuideModalProps {
  mode: 'first-visit' | 'fullscreen';
  onClose: () => void;
  /** 由宿主在打开前捕获并在解除首页 inert 后统一归还焦点，消除卸载清理与首页解除 inert 的时序竞态（P2-R3-06）。 */
  manageReturnFocusExternally?: boolean;
}

export function MobileInstallGuideModal({
  mode,
  onClose,
  manageReturnFocusExternally = false,
}: MobileInstallGuideModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  useModalFocusTrap(dialogRef, closeBtnRef, onClose, !manageReturnFocusExternally);

  return (
    <div
      ref={dialogRef}
      className="v2-result-overlay v2-install-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="移动端全屏添加到主屏幕与本机记录提醒"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="v2-result-card v2-install-modal">
        <div className="v2-result-head">
          <div>
            <div className="v2-result-eyebrow">OFFLINE TERMINAL // DISPLAY &amp; LOCAL RECORD</div>
            <h2 className="v2-result-title">
              {mode === 'first-visit' ? '全屏添加到桌面 · 本机记录提示' : '添加到主屏幕全屏游玩'}
            </h2>
          </div>
          <button ref={closeBtnRef} type="button" className="v2-settings-x" onClick={onClose} aria-label="关闭引导">
            <svg className="v2-close-icon" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M2.5 2.5 11.5 11.5M11.5 2.5 2.5 11.5" />
            </svg>
          </button>
        </div>

        <div className="v2-install-scroll">
          <p className="v2-install-lead">
            把 OVERCONTROL 添加到手机主屏幕后，启动时自动隐藏浏览器地址栏，单指滑屏视野更大、操作更跟手。
          </p>

          <MobileInstallGuideSteps />
          <LocalRecordNotice />
        </div>

        <div className="v2-install-actions">
          <button type="button" className="v2-primary-btn" onClick={onClose}>
            知道了，继续推进
          </button>
          {mode === 'first-visit' ? (
            <button
              type="button"
              className="v2-secondary-btn"
              onClick={() => {
                dismissMobileInstallHintForever();
                onClose();
              }}
            >
              不再自动提醒
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
