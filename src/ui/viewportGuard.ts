const INTERACTIVE_TAP_SELECTOR = 'button, a, summary, input, label, [role="button"]';

/**
 * 全局防页面缩放三层锁定中的事件拦截层（覆盖 iOS 10+ Safari 忽略 user-scalable=no 的行为）：
 * 1. 拦截 Safari 专属手势事件 gesturestart / gesturechange / gestureend；
 * 2. 拦截双指及以上 touchstart / touchmove 捏合缩放；
 * 3. 拦截非交互控件上的 320ms 连续双击放大；
 * 4. 拦截桌面触控板 Ctrl / Meta + 滚轮缩放。
 */
export function installAntiZoomGuard(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
  win: Window | undefined = typeof window !== 'undefined' ? window : undefined,
): () => void {
  if (!doc || !win || typeof doc.addEventListener !== 'function' || typeof win.addEventListener !== 'function') {
    return () => {};
  }
  let lastTouchEndAt = 0;

  const preventEvent = (e: Event): void => {
    if (e.cancelable) e.preventDefault();
  };

  const onTouchGuard = (e: TouchEvent): void => {
    if (e.touches.length > 1 && e.cancelable) {
      e.preventDefault();
    }
  };

  const onTouchEnd = (e: TouchEvent): void => {
    const target = e.target as { closest?: (selector: string) => unknown } | null;
    if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_TAP_SELECTOR)) {
      lastTouchEndAt = 0;
      return;
    }
    const now = typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : Date.now();
    if (lastTouchEndAt > 0 && now - lastTouchEndAt <= 320) {
      if (e.cancelable) e.preventDefault();
      lastTouchEndAt = 0;
      return;
    }
    lastTouchEndAt = now;
  };

  const onWheel = (e: WheelEvent): void => {
    if ((e.ctrlKey || e.metaKey) && e.cancelable) {
      e.preventDefault();
    }
  };

  doc.addEventListener('gesturestart', preventEvent, { passive: false });
  doc.addEventListener('gesturechange', preventEvent, { passive: false });
  doc.addEventListener('gestureend', preventEvent, { passive: false });
  doc.addEventListener('touchstart', onTouchGuard, { passive: false });
  doc.addEventListener('touchmove', onTouchGuard, { passive: false });
  doc.addEventListener('touchend', onTouchEnd, { passive: false });
  win.addEventListener('wheel', onWheel, { passive: false });

  return () => {
    doc.removeEventListener('gesturestart', preventEvent);
    doc.removeEventListener('gesturechange', preventEvent);
    doc.removeEventListener('gestureend', preventEvent);
    doc.removeEventListener('touchstart', onTouchGuard);
    doc.removeEventListener('touchmove', onTouchGuard);
    doc.removeEventListener('touchend', onTouchEnd);
    win.removeEventListener('wheel', onWheel);
  };
}
