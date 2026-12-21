import { describe, expect, it } from 'vitest';
import { installAntiZoomGuard } from '../viewportGuard';

interface ListenerRecord {
  type: string;
  fn: (event: any) => void;
}

function createEventTargetMock() {
  const listeners: ListenerRecord[] = [];
  return {
    listeners,
    addEventListener(type: string, fn: (event: any) => void) {
      listeners.push({ type, fn });
    },
    removeEventListener(type: string, fn: (event: any) => void) {
      const idx = listeners.findIndex((item) => item.type === type && item.fn === fn);
      if (idx >= 0) listeners.splice(idx, 1);
    },
    dispatch(type: string, event: Record<string, unknown>) {
      for (const item of listeners.filter((l) => l.type === type)) {
        item.fn(event);
      }
    },
  };
}

describe('viewportGuard: 全局防缩放三层事件守卫', () => {
  it('拦截 Safari gesture*、双指 touch、非按钮 320ms 连击与触控板 ctrl/meta wheel，放行普通按钮连点与单指滚动', () => {
    const doc = createEventTargetMock();
    const win = createEventTargetMock();
    const dispose = installAntiZoomGuard(doc as unknown as Document, win as unknown as Window);

    const makeEvt = (extra: Record<string, unknown> = {}) => {
      let prevented = false;
      return {
        cancelable: true,
        preventDefault() {
          prevented = true;
        },
        get prevented() {
          return prevented;
        },
        ...extra,
      };
    };

    const gStart = makeEvt();
    doc.dispatch('gesturestart', gStart);
    expect(gStart.prevented).toBe(true);

    const pinchMove = makeEvt({ touches: [{ id: 1 }, { id: 2 }] });
    doc.dispatch('touchmove', pinchMove);
    expect(pinchMove.prevented).toBe(true);

    const singleMove = makeEvt({ touches: [{ id: 1 }] });
    doc.dispatch('touchmove', singleMove);
    expect(singleMove.prevented).toBe(false);

    // 非按钮区域 320ms 内双击被拦截
    const tap1 = makeEvt({ timeStamp: 1000, target: {} });
    const tap2 = makeEvt({ timeStamp: 1200, target: {} });
    doc.dispatch('touchend', tap1);
    doc.dispatch('touchend', tap2);
    expect(tap1.prevented).toBe(false);
    expect(tap2.prevented).toBe(true);

    // 桌面触控板捏合（wheel + ctrlKey）被拦截，普通滚轮放行
    const ctrlWheel = makeEvt({ ctrlKey: true, metaKey: false });
    const plainWheel = makeEvt({ ctrlKey: false, metaKey: false });
    win.dispatch('wheel', ctrlWheel);
    win.dispatch('wheel', plainWheel);
    expect(ctrlWheel.prevented).toBe(true);
    expect(plainWheel.prevented).toBe(false);

    // 清理后不再拦截
    dispose();
    expect(doc.listeners).toHaveLength(0);
    expect(win.listeners).toHaveLength(0);
  });
});
