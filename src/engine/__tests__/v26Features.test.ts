import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultRunConfig, getWeaponDisplayName } from '../../content/campaign';
import {
  TACTICAL_ARCHIVE_ENTRIES,
  TRAINING_DRILLS,
  TRAINING_DRILL_MAP,
  type TrainingDrillId,
} from '../../content/tacticalArchive';
import { createMemoryStorageLockProvider } from '../../storage/saveStore';
import {
  TRAINING_CLEAR_EPOCH_STORAGE_KEY,
  TRAINING_PROGRESS_STORAGE_KEY,
  clearCompletedDrills,
  clearCompletedDrillsLocked,
  loadCompletedDrills,
  markDrillCompleted,
  markDrillCompletedLocked,
  parseClearEpoch,
  parseCompletedDrills,
  resetCompletedDrillsMemoryForTests,
  syncCompletedDrillsFromStorageEvent,
} from '../../storage/tacticalArchiveStore';
import {
  detectMobileBrowserKind,
  dismissMobileInstallHintForever,
  getFullscreenControl,
  isIosDevice,
  recordMobileInstallHintShown,
  resetMobileInstallHintRuntimeForTests,
  scheduleMobileInstallHint,
  shouldAutoPromptMobileInstall,
  toggleFullscreen,
} from '../../ui/mobileInstallHint';
import { LocalRecordNotice, MobileInstallGuideModal } from '../../v2/MobileInstallGuideModal';
import { TacticalArchiveModal } from '../../v2/TacticalArchiveModal';
import { M1CoreSimulation, type M1Enemy, type M1Projectile, type M1SpecialEnemyRole } from '../m1Prototype';

type MutableEnv = {
  window?: unknown;
  document?: unknown;
  navigator?: unknown;
};

function installMockMobileEnv(options: {
  ua: string;
  platform?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
  fullscreenMedia?: boolean;
  fullscreenElement?: Element | null;
  requestFullscreenReject?: boolean;
  orientationType?: OrientationType;
  visibilityState?: DocumentVisibilityState;
  storageThrowRemove?: boolean;
  storageThrowSet?: boolean;
  storageGetterThrows?: boolean;
}) {
  const store = new Map<string, string>();
  const sessionStore = new Map<string, string>();
  const docListeners = new Map<string, Set<() => void>>();
  let vis: DocumentVisibilityState = options.visibilityState ?? 'visible';
  let fsEl: Element | null = options.fullscreenElement ?? null;
  let throwGet = false;
  let throwSet = Boolean(options.storageThrowSet);
  const lockCalls: string[] = [];
  let unlockCalls = 0;
  const mockStorage = {
    getItem: (k: string) => {
      if (throwGet) throw new Error('ReadError');
      return store.get(k) ?? null;
    },
    setItem: (k: string, v: string) => {
      if (throwSet) throw new Error('QuotaExceededError');
      store.set(k, v);
    },
    removeItem: (k: string) => {
      if (options.storageThrowRemove) throw new Error('Quota / blocked');
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  const mockSessionStorage = {
    getItem: (k: string) => sessionStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (throwSet) throw new Error('Session blocked');
      sessionStore.set(k, v);
    },
    removeItem: (k: string) => sessionStore.delete(k),
    clear: () => sessionStore.clear(),
  };
  const mockWin: Record<string, unknown> = {
    sessionStorage: mockSessionStorage,
    matchMedia: (q: string) => ({
      matches:
        Boolean(options.standalone && q.includes('standalone')) ||
        Boolean(options.fullscreenMedia && q.includes('fullscreen')),
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  if (options.storageGetterThrows) {
    Object.defineProperty(mockWin, 'localStorage', {
      get() {
        throw new Error('SecurityError');
      },
      configurable: true,
    });
  } else {
    mockWin.localStorage = mockStorage;
  }
  const mockDoc = {
    get visibilityState() {
      return vis;
    },
    get fullscreenElement() {
      return fsEl;
    },
    setFullscreenElement(next: Element | null) {
      fsEl = next;
    },
    fullscreenEnabled: true,
    documentElement: {
      requestFullscreen: async () => {
        if (options.requestFullscreenReject) throw new Error('NotAllowedError');
        fsEl = {} as Element;
      },
    },
    exitFullscreen: async () => {
      fsEl = null;
    },
    setVisibility(next: DocumentVisibilityState) {
      vis = next;
      docListeners.get('visibilitychange')?.forEach((fn) => fn());
    },
    addEventListener: (ev: string, fn: () => void) => {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev)!.add(fn);
    },
    removeEventListener: (ev: string, fn: () => void) => {
      docListeners.get(ev)?.delete(fn);
    },
  };
  const mockNav = {
    userAgent: options.ua,
    platform: options.platform ?? 'iPhone',
    maxTouchPoints: options.maxTouchPoints ?? 5,
    standalone: Boolean(options.standalone),
  };
  const mockScreen = {
    orientation: {
      type: options.orientationType ?? 'landscape-primary',
      lock: async (dir: string) => {
        lockCalls.push(dir);
      },
      unlock: () => {
        unlockCalls += 1;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  };
  const g = globalThis as unknown as MutableEnv & { screen?: unknown };
  const prev = { window: g.window, document: g.document, navigator: g.navigator, screen: g.screen };
  Object.defineProperty(globalThis, 'window', { value: mockWin, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: mockDoc, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'navigator', { value: mockNav, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'screen', { value: mockScreen, configurable: true, writable: true });
  return {
    store,
    sessionStore,
    mockDoc,
    lockCalls,
    getUnlockCalls: () => unlockCalls,
    setThrowGet: (next: boolean) => {
      throwGet = next;
    },
    setThrowSet: (next: boolean) => {
      throwSet = next;
    },
    restore: () => {
      resetMobileInstallHintRuntimeForTests();
      resetCompletedDrillsMemoryForTests();
      Object.defineProperty(globalThis, 'window', { value: prev.window, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'document', { value: prev.document, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'navigator', { value: prev.navigator, configurable: true, writable: true });
      Object.defineProperty(globalThis, 'screen', { value: prev.screen, configurable: true, writable: true });
    },
  };
}

function setupIsolated(stageId: '1-3' | '2-1' | '2-3' | '3-2') {
  const sim = new M1CoreSimulation(createDefaultRunConfig(stageId, 'engineers', 20260601));
  sim.startRun();
  const f = sim as unknown as {
    enemies: M1Enemy[];
    props: unknown[];
    gates: unknown[];
    director: { update: () => void };
    coreBuild: string | null;
    synergyBuild: string | null;
    spawnSpecialEnemy: (role: M1SpecialEnemyRole, lane: 0 | 1, z: number, hpOverride?: number) => void;
    spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number) => { x: number; z: number; destroyed: boolean };
    triggerBarrelExplosion: (prop: unknown, byFF?: boolean) => void;
    damageEnemy: (
      enemy: M1Enemy,
      baseDamage: number,
      isCrit: boolean,
      allowChain: boolean,
      projKind?: M1Projectile['kind'],
      projectile?: M1Projectile,
      visualKindOverride?: unknown,
      damageSource?: string,
    ) => void;
    damageAgainstEnemy: (
      enemy: M1Enemy,
      amount: number,
      projKind?: M1Projectile['kind'],
      projectile?: M1Projectile,
      damageSource?: string,
    ) => { amount: number; exposed: boolean; hpFloor?: number };
    pendingEvents: Array<{ type: string; damage?: number; enemyId?: number }>;
  };
  f.enemies.length = 0;
  f.props.length = 0;
  f.gates.length = 0;
  f.director.update = () => {};
  return { sim, f };
}

describe('v2.6.0 移动端全屏添加桌面引导与本机记录提醒', () => {
  let restoreEnv: (() => void) | null = null;
  afterEach(() => {
    vi.useRealTimers();
    restoreEnv?.();
    restoreEnv = null;
  });

  it('准确识别全部 8 类移动/桌面容器（含 iOS Edge、Android Edge、iPadOS 桌面 UA 与内置浏览器）', () => {
    expect(
      detectMobileBrowserKind(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
        'iPhone',
        5,
      ),
    ).toBe('ios-safari');
    expect(
      detectMobileBrowserKind(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/131.0 Mobile/15E148 Safari/604.1',
        'iPhone',
        5,
      ),
    ).toBe('ios-chrome');
    expect(
      detectMobileBrowserKind(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 EdgiOS/131.0 Mobile/15E148 Safari/604.1',
        'iPhone',
        5,
      ),
    ).toBe('ios-edge');
    expect(
      detectMobileBrowserKind(
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
        'Linux armv8l',
        5,
      ),
    ).toBe('android-chrome');
    expect(
      detectMobileBrowserKind(
        'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
        'Linux armv8l',
        5,
      ),
    ).toBe('android-edge');
    expect(
      detectMobileBrowserKind(
        'Mozilla/5.0 (Linux; Android 14; SM-S9280) AppleWebKit/537.36 SamsungBrowser/26.0 Mobile Safari/537.36',
        'Linux armv8l',
        5,
      ),
    ).toBe('android-other');
    expect(
      detectMobileBrowserKind(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) MicroMessenger/8.0.50 Mobile/15E148',
        'iPhone',
        5,
      ),
    ).toBe('in-app');
    expect(
      isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', 'MacIntel', 5),
    ).toBe(true);
    expect(
      detectMobileBrowserKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', 'MacIntel', 0),
    ).toBe('other');
  });

  it('严格执行 0天 / +3天 / +7天 自动弹出冷却、不再提醒与后台取消计时', () => {
    vi.useFakeTimers();
    const env = installMockMobileEnv({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
    });
    restoreEnv = env.restore;

    const day = 24 * 60 * 60 * 1000;
    const t0 = 1_800_000_000_000;
    expect(shouldAutoPromptMobileInstall(t0)).toBe(true);

    // 后台切走时取消定时且不误记 shownCount
    let opened = 0;
    const cancel = scheduleMobileInstallHint(() => {
      opened += 1;
    }, 1200);
    vi.advanceTimersByTime(600);
    env.mockDoc.setVisibility('hidden');
    vi.advanceTimersByTime(2000);
    expect(opened).toBe(0);
    cancel();

    // 第 1 次记录后 3 天内不重复弹，满 3 天可弹第 2 次；再满 7 天可弹第 3 次；满 3 次永久停止
    recordMobileInstallHintShown(t0);
    expect(shouldAutoPromptMobileInstall(t0 + 2 * day)).toBe(false);
    expect(shouldAutoPromptMobileInstall(t0 + 3 * day)).toBe(true);

    recordMobileInstallHintShown(t0 + 3 * day);
    expect(shouldAutoPromptMobileInstall(t0 + 9 * day)).toBe(false);
    expect(shouldAutoPromptMobileInstall(t0 + 10 * day)).toBe(true);

    recordMobileInstallHintShown(t0 + 10 * day);
    expect(shouldAutoPromptMobileInstall(t0 + 30 * day)).toBe(false);

    env.store.clear();
    dismissMobileInstallHintForever(t0);
    expect(shouldAutoPromptMobileInstall(t0 + 99 * day)).toBe(false);
  });

  it('OVERCONTROL 引导弹窗、Edge 专属指引与本机记录提醒正常渲染（明确清缓存/无痕/隔离风险且无导出承诺）', () => {
    const envIosEdge = installMockMobileEnv({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 EdgiOS/131.0 Mobile/15E148 Safari/604.1',
    });
    restoreEnv = envIosEdge.restore;
    const htmlIosEdge = renderToStaticMarkup(
      createElement(MobileInstallGuideModal, { mode: 'first-visit', onClose: () => {} }),
    );
    expect(htmlIosEdge).toContain('iOS Edge');
    expect(htmlIosEdge).toContain('添加到主屏幕');
    expect(htmlIosEdge).toContain('清除浏览器缓存、站点数据或更换浏览器可能导致本机进度丢失');
    expect(htmlIosEdge).toContain('无痕 / 隐私浏览会话结束后');
    expect(htmlIosEdge).toContain('相互独立的存储空间');
    expect(htmlIosEdge).not.toContain('导出存档');
    expect(htmlIosEdge).not.toContain('云同步');
    envIosEdge.restore();

    const envAndEdge = installMockMobileEnv({
      ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
      platform: 'Linux armv8l',
    });
    restoreEnv = envAndEdge.restore;
    const htmlAndEdge = renderToStaticMarkup(
      createElement(MobileInstallGuideModal, { mode: 'fullscreen', onClose: () => {} }),
    );
    expect(htmlAndEdge).toContain('Android Edge');
    expect(htmlAndEdge).toContain('添加到手机');

    const noticeHtml = renderToStaticMarkup(createElement(LocalRecordNotice, { compact: true }));
    expect(noticeHtml).toContain('本机离线记录保存提醒');
    expect(noticeHtml).not.toContain('导出');
  });
});

describe('v2.6.0 全 9 类特殊机制怪防提前蒸发、伤害源穿透矩阵、锁血不回血与链闪独立结算', () => {
  it('全部 9 类特殊机制怪均在触发前锁血防提前蒸发，触发后开启精确 1.55x 易伤并在窗结束后回落 1.0x', () => {
    const cases: Array<{
      role: M1SpecialEnemyRole;
      stage: '1-3' | '2-1' | '2-3' | '3-2';
      spawnZ: number;
      expectedExposedSec: number;
      setupExtra?: (f: ReturnType<typeof setupIsolated>['f']) => void;
      trigger: (sim: M1CoreSimulation, f: ReturnType<typeof setupIsolated>['f'], enemy: M1Enemy) => void;
    }> = [
      {
        role: 'cargo_truck',
        stage: '1-3',
        spawnZ: -44,
        expectedExposedSec: 2.4,
        trigger: (sim, _f, enemy) => {
          for (let i = 0; i < 120 && enemy.truckState !== 'charging'; i++) sim.step(1 / 60);
        },
      },
      {
        role: 'healer_bot',
        stage: '1-3',
        spawnZ: -30,
        expectedExposedSec: 2.0,
        setupExtra: (f) => {
          f.spawnSpecialEnemy('shieldbot', 0, -24, 380);
          const ally = f.enemies.find((e) => e.role === 'shieldbot')!;
          ally.hp = 180;
        },
        trigger: (sim, _f, enemy) => {
          for (let i = 0; i < 80 && !enemy.mechanicTriggered; i++) sim.step(1 / 60);
        },
      },
      {
        role: 'sniper_drone',
        stage: '1-3',
        spawnZ: -30,
        expectedExposedSec: 2.2,
        trigger: (sim, _f, enemy) => {
          for (let i = 0; i < 140 && !enemy.mechanicTriggered; i++) sim.step(1 / 60);
        },
      },
      {
        role: 'crane_builder',
        stage: '1-3',
        spawnZ: -28,
        expectedExposedSec: 2.0,
        trigger: (sim, _f, enemy) => {
          for (let i = 0; i < 120 && !enemy.craneDropped; i++) sim.step(1 / 60);
        },
      },
      {
        role: 'volt_leech',
        stage: '2-1',
        spawnZ: -33,
        expectedExposedSec: 1.8,
        trigger: (sim, _f, enemy) => {
          for (let i = 0; i < 100 && !enemy.mechanicTriggered; i++) sim.step(1 / 60);
        },
      },
      {
        role: 'capacitor_warden',
        stage: '2-3',
        spawnZ: -23, // 真实 2-3 近点出生回归（P1-02）
        expectedExposedSec: 2.2,
        trigger: (sim, _f, enemy) => {
          for (let i = 0; i < 130 && !enemy.mechanicTriggered; i++) sim.step(1 / 60);
        },
      },
      {
        role: 'audit_turret_drone',
        stage: '3-2',
        spawnZ: -30,
        expectedExposedSec: 2.4,
        trigger: (sim, _f, enemy) => {
          for (let i = 0; i < 140 && !enemy.mechanicTriggered; i++) sim.step(1 / 60);
        },
      },
      {
        role: 'patch_drone',
        stage: '3-2',
        spawnZ: -32,
        expectedExposedSec: 2.2,
        trigger: (sim, _f, enemy) => {
          for (let i = 0; i < 140 && !enemy.scanned; i++) sim.step(1 / 60);
        },
      },
      {
        role: 'prism_weaver',
        stage: '3-2',
        spawnZ: -28,
        expectedExposedSec: 2.8,
        trigger: (_sim, f) => {
          const echo = f.enemies.find((e) => e.role === 'prism_weaver' && e.isHoloDecoy)!;
          f.damageEnemy(echo, 5000, false, false, 'cyan', undefined, undefined, 'projectile');
        },
      },
    ];

    for (const tc of cases) {
      const { sim, f } = setupIsolated(tc.stage);
      tc.setupExtra?.(f);
      f.spawnSpecialEnemy(tc.role, 0, tc.spawnZ);
      const target = f.enemies.find((e) => e.role === tc.role && !e.isHoloDecoy)!;
      expect(target, tc.role).toBeDefined();

      // 触发前：高额直射 + 导弹溅射 + 链闪 + 击杀爆裂均不可提前击杀
      f.damageEnemy(target, 5000, false, false, 'cyan', undefined, undefined, 'projectile');
      f.damageEnemy(target, 5000, false, false, undefined, undefined, undefined, 'missile_splash');
      f.damageEnemy(target, 5000, false, false, undefined, undefined, undefined, 'chain');
      f.damageEnemy(target, 5000, false, false, undefined, undefined, undefined, 'kill_burst');
      expect(target.dead, `${tc.role} 触发前不可提前蒸发`).toBe(false);

      // 执行招牌动作（同时避免玩家普通子弹干扰）
      const savedTroops = sim.getSnapshot().troopCount;
      expect(savedTroops).toBeGreaterThan(0);
      tc.trigger(sim, f, target);
      expect(target.mechanicTriggered, `${tc.role} 必须触发招牌机制`).toBe(true);
      expect(target.mechanicExposedTimer ?? 0, `${tc.role} 必须开启易伤窗口`).toBeGreaterThan(tc.expectedExposedSec - 0.35);

      // 易伤窗口内精确校验 1.55x 倍率且不再锁血
      const exposedHit = f.damageAgainstEnemy(target, 100, 'cyan', undefined, 'projectile');
      expect(exposedHit.exposed, `${tc.role} exposed`).toBe(true);
      expect(exposedHit.hpFloor, `${tc.role} 触发后解除锁血`).toBeUndefined();
      expect(exposedHit.amount, `${tc.role} 1.55x 易伤`).toBeCloseTo(155, 2);

      // 易伤窗口经真实时间推进自然耗尽后恢复 1.0x（不手动改写计时器，P2-R2-07）
      target.hp = Math.max(target.hp, 10_000);
      target.z = Math.min(target.z, -24);
      sim.setTargetX(1.76);
      (sim as unknown as { aegisCharges: number }).aegisCharges = 10;
      const decaySteps = Math.ceil((tc.expectedExposedSec + 0.35) * 60);
      for (let i = 0; i < decaySteps && (target.mechanicExposedTimer ?? 0) > 0; i++) {
        sim.step(1 / 60);
        target.z = Math.min(target.z, -16);
      }
      expect(target.mechanicExposedTimer ?? 0, `${tc.role} 易伤自然回落归零`).toBe(0);
      const normalHit = f.damageAgainstEnemy(target, 100, 'cyan', undefined, 'projectile');
      expect(normalHit.exposed).toBe(false);
      expect(normalHit.amount).toBeCloseTo(100, 2);
    }
  });

  it('200 维修机在附近无友军时自动解除锁血保护，不会变成孤立锁血靶', () => {
    const { f } = setupIsolated('1-3');
    f.spawnSpecialEnemy('healer_bot', 0, -28);
    const healer = f.enemies[0]!;
    f.damageEnemy(healer, 5000, false, false, 'cyan', undefined, undefined, 'projectile');
    expect(healer.dead).toBe(true);
  });

  it('伤害源穿透矩阵与锁血不回血铁律（P1-03 & P1-04）：橙核穿透货车重甲后，普通子弹绝不把血量回弹到 40%', () => {
    const { f } = setupIsolated('1-3');
    f.spawnSpecialEnemy('cargo_truck', 0, -34);
    const truck = f.enemies[0]!;
    expect(truck.maxHp).toBe(1250);
    expect(truck.truckState).toBe('approach');

    // 1) 普通弹道压至 40% 下限（500）
    f.damageEnemy(truck, 5000, false, false, 'cyan', undefined, undefined, 'projectile');
    expect(truck.hp).toBe(500);
    expect(truck.dead).toBe(false);

    // 2) 导弹溅射同样受锁血限制，不能绕过
    f.damageEnemy(truck, 5000, false, false, undefined, undefined, undefined, 'missile_splash');
    expect(truck.hp).toBe(500);

    // 3) 真实橙核爆炸在冲锋前即可穿透重甲与锁血（500 - 290 = 210）
    const barrel = f.spawnProp('fuel_barrel', 0, -34, 50);
    f.triggerBarrelExplosion(barrel);
    expect(truck.hp).toBe(210);

    // 4) 再命中一发基础伤害 1 的普通子弹，严禁回弹到 500，且事件伤害记为真实扣血 0
    f.pendingEvents.length = 0;
    f.damageEnemy(truck, 1, false, false, 'cyan', undefined, undefined, 'projectile');
    expect(truck.hp).toBe(210);
    const hitEv = f.pendingEvents.find((e) => e.type === 'hit_enemy' && e.enemyId === truck.id);
    expect(hitEv?.damage).toBe(0);

    // 5) 溢出伤害上限守卫（P2-R2-03）：1 HP 残血目标承受 5000 破甲伤害，生命值归 0 且事件真实扣血为 1 而非 5000
    truck.hp = 1;
    f.pendingEvents.length = 0;
    f.damageEnemy(truck, 5000, true, false, undefined, undefined, undefined, 'estop');
    expect(truck.hp).toBe(0);
    const overkillEv = f.pendingEvents.find((e) => e.type === 'hit_enemy' && e.enemyId === truck.id);
    expect(overkillEv?.damage).toBe(1);
  });

  it('链闪按各目标独立结算易伤，且第三幕导弹链闪绝不继承直击必杀幻影（P1-05）', () => {
    // 1) 第一幕非原生链闪：首/次目标易伤严格独立
    {
      const { f } = setupIsolated('1-3');
      f.synergyBuild = 'chain_overload';
      f.spawnSpecialEnemy('healer_bot', 0, -24, 500);
      f.spawnSpecialEnemy('healer_bot', 0, -26, 500);
      const [e1, e2] = f.enemies;
      e1!.mechanicTriggered = true;
      e2!.mechanicTriggered = true;
      e2!.mechanicExposedTimer = 2.0;

      f.damageEnemy(e1!, 100, false, true, 'cyan', undefined, undefined, 'projectile');
      expect(500 - e1!.hp).toBeCloseTo(100, 1);
      expect(500 - e2!.hp).toBeCloseTo(105.4, 1);
    }
    {
      const { f } = setupIsolated('1-3');
      f.synergyBuild = 'chain_overload';
      f.spawnSpecialEnemy('healer_bot', 0, -24, 500);
      f.spawnSpecialEnemy('healer_bot', 0, -26, 500);
      const [e1, e2] = f.enemies;
      e1!.mechanicTriggered = true;
      e2!.mechanicTriggered = true;
      e1!.mechanicExposedTimer = 2.0;

      f.damageEnemy(e1!, 100, false, true, 'cyan', undefined, undefined, 'projectile');
      expect(500 - e1!.hp).toBeCloseTo(155, 1);
      expect(500 - e2!.hp).toBeCloseTo(68, 1);
    }

    // 2) 第三幕导弹链闪绝不继承直击秒杀 64 HP 幻影
    {
      const { f } = setupIsolated('3-2');
      f.coreBuild = 'missile_turrets';
      f.synergyBuild = 'chain_overload';
      f.spawnSpecialEnemy('healer_bot', 0, -24, 500);
      f.spawnSpecialEnemy('prism_weaver', 0, -26);
      const primary = f.enemies.find((e) => e.role === 'healer_bot')!;
      const echo = f.enemies.find((e) => e.role === 'prism_weaver' && e.isHoloDecoy)!;
      primary.mechanicTriggered = true;
      echo.x = primary.x + 1.5;
      echo.z = primary.z;
      const echoInitialHp = echo.hp;

      f.damageEnemy(primary, 1, false, true, 'missile', undefined, undefined, 'projectile');
      expect(echo.dead).toBe(false);
      expect(echo.hp).toBeGreaterThan(echoInitialHp - 5);
    }
  });
});

describe('v2.6.0 404 战术档案 32 词条全视觉映射、16 课实战演练、负向反作弊与自由试招', () => {
  let restoreEnv: (() => void) | null = null;
  afterEach(() => {
    restoreEnv?.();
    restoreEnv = null;
  });

  it('精确校验全部 32 词条：18 条精准 HD-2D 资产（两帧图集 cols=2）+ 14 条专属矢量插画，0 错配 0 占位', () => {
    const publicRoot = join(process.cwd(), 'public');
    expect(TACTICAL_ARCHIVE_ENTRIES).toHaveLength(32);
    expect(TRAINING_DRILLS).toHaveLength(16);

    let hd2dCount = 0;
    let svgCount = 0;
    for (const entry of TACTICAL_ARCHIVE_ENTRIES) {
      expect(TRAINING_DRILL_MAP[entry.drillId], `${entry.id} 演练映射`).toBeDefined();
      expect(Boolean(entry.imagePath) !== Boolean(entry.illustrationId), `${entry.id} 必须唯一绑定真实图或矢量图`).toBe(
        true,
      );
      if (entry.imagePath) {
        hd2dCount += 1;
        expect(existsSync(join(publicRoot, entry.imagePath)), `缺失图鉴资源 ${entry.imagePath}`).toBe(true);
      } else {
        svgCount += 1;
      }
    }
    expect(hd2dCount).toBe(18);
    expect(svgCount).toBe(14);

    // 校验两张两帧图集精确 cols=2
    const shieldEntry = TACTICAL_ARCHIVE_ENTRIES.find((e) => e.id === 'enemy_shieldbot')!;
    const spiderEntry = TACTICAL_ARCHIVE_ENTRIES.find((e) => e.id === 'enemy_spider_swarm')!;
    expect(shieldEntry.spriteSheetCols).toBe(2);
    expect(spiderEntry.spriteSheetCols).toBe(2);

    // 校验官方 6 大精英名称与 1:1 演练课绑定
    const eliteNames = TACTICAL_ARCHIVE_ENTRIES.filter((e) => e.category === 'elites').map((e) => e.name);
    expect(eliteNames).toEqual([
      '403 重型双盾小队长',
      '全自动分拣冲压车',
      '双涡轮电弧清道夫',
      '高压磁轨蜘蛛母体',
      '全息镜像双子卫士',
      '全息镜像工程班',
    ]);

    const htmlBestiary = renderToStaticMarkup(
      createElement(TacticalArchiveModal, {
        initialTab: 'bestiary',
        completedDrills: ['gates_and_gold'],
        onStartDrill: () => {},
        onClose: () => {},
      }),
    );
    expect(htmlBestiary).toContain('敌情与机制图鉴（32）');
    expect(htmlBestiary).toContain('v2-archive-svg');
    expect(htmlBestiary).toContain('background-size:200% 100%');
    expect(htmlBestiary).not.toContain('v2-archive-thumb is-icon');

    const htmlDrills = renderToStaticMarkup(
      createElement(TacticalArchiveModal, {
        initialTab: 'drills',
        completedDrills: ['gates_and_gold'],
        onStartDrill: () => {},
        onClose: () => {},
      }),
    );
    expect(htmlDrills).toContain('DRILL-16');
    expect(htmlDrills).toContain('已演练');
  });

  it.each(TRAINING_DRILLS.map((d) => d.id))(
    '演练课程 %s 可正常启动、标记隔离态、防战败补员且不会软锁',
    (drillId: TrainingDrillId) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
      sim.startTrainingDrill(drillId);
      const snap0 = sim.getSnapshot();
      expect(snap0.status).toBe('playing');
      expect(snap0.debugTainted).toBe(true);
      expect(snap0.trainingDrill?.drillId).toBe(drillId);
      expect(snap0.trainingDrill?.objectives.length).toBeGreaterThanOrEqual(2);

      for (let i = 0; i < 120; i++) {
        const res = sim.step(1 / 60);
        expect(res.snapshot.status).not.toBe('defeat');
      }
    },
  );

  it('负向反作弊校验（P1-06 & P1-07）：错误操作、护盾硬吃、打错怪或未完成军火箱三选一均不得通关', () => {
    // 1) DRILL-02：向右走被 401 狙击打中护盾，绝不算闪避成功
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'couriers', 1));
      sim.startTrainingDrill('dash_and_sniper');
      sim.setTargetX(1.76);
      for (let i = 0; i < 150; i++) sim.step(1 / 60);
      const obj = sim.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'dodge_laser_or_sniper')!;
      expect(obj.done, 'DRILL-02 硬吃狙击/仅右移不得判闪避').toBe(false);
    }

    // 2) DRILL-03：站左道让 503 货车撞上护盾（借刀为 0），绝不算完成货车反制
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 1));
      sim.startTrainingDrill('barrel_and_truck');
      sim.setTargetX(-1.76);
      // 清除前方障碍避免借刀击杀，纯粹验证撞击护盾不给分
      const f = sim as unknown as { enemies: M1Enemy[]; props: Array<{ destroyed: boolean }> };
      f.props.forEach((p) => {
        p.destroyed = true;
      });
      f.enemies = f.enemies.filter((e) => e.role === 'cargo_truck');
      for (let i = 0; i < 240; i++) sim.step(1 / 60);
      const obj = sim.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'truck_counter')!;
      expect(obj.done, 'DRILL-03 货车撞护盾不得判完成').toBe(false);
    }

    // 3) DRILL-04：只打爆右道 408 吊机，403 盾卫目标必须保持 false
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'couriers', 1));
      sim.startTrainingDrill('shield_and_healer');
      sim.setTargetX(1.76);
      for (let i = 0; i < 220; i++) sim.step(1 / 60);
      const obj = sim.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'kill_shield')!;
      expect(obj.done, 'DRILL-04 击杀吊机不得错判击杀盾卫').toBe(false);
    }

    // 4) DRILL-05：先触发链闪再打破军火箱但不做三选一，completed 必须保持 false，选择后才为 true
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'electricians', 1));
      sim.startTrainingDrill('weapons_and_crates');
      sim.setTargetX(1.76);
      for (let i = 0; i < 75; i++) sim.step(1 / 60);
      sim.setTargetX(-1.76);
      for (let i = 0; i < 120; i++) {
        const s = sim.step(1 / 60).snapshot;
        if (s.pendingCrateChoice) break;
      }
      const beforeChoice = sim.getSnapshot();
      expect(beforeChoice.status).toBe('choosing');
      expect(beforeChoice.pendingCrateChoice).not.toBeNull();
      expect(beforeChoice.trainingDrill?.completed, '未完成军火箱三选一不得提前完工').toBe(false);
      sim.selectWeaponCrateOption('extract_module');
      const afterChoice = sim.getSnapshot();
      expect(afterChoice.status).toBe('playing');
      expect(afterChoice.trainingDrill?.completed, '完成军火箱三选一后正常完工').toBe(true);
    }

    // 5) DRILL-07：全程守左 30 秒（1800 帧）不主动切右道打碎幻影，绝不可借自动炮台代劳完成 kill_weaver（P1-R2-05）
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-2', 'couriers', 1));
      sim.startTrainingDrill('sanctuary_mirage_audit');
      sim.setTargetX(-1.76);
      let sawPredictedPatch = false;
      for (let i = 0; i < 1800; i++) {
        const s = sim.step(1 / 60).snapshot;
        if (s.enemies.some((e) => e.role === 'patch_drone' && e.predictedLane === 0)) {
          sawPredictedPatch = true;
        }
      }
      expect(sawPredictedPatch, 'DRILL-07 补丁扫描机必须真实触发偏好预测').toBe(true);
      const obj = sim.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'kill_weaver')!;
      expect(obj.done, 'DRILL-07 持续守左 30 秒未亲手破幻不得完成').toBe(false);
    }

    // 6) DRILL-15 (VOLT-02)：站定原地让球形闪电撞上护盾，dodge_ball 必须为 false
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('2-3', 'electricians', 1));
      sim.startTrainingDrill('boss_act2_volt02');
      sim.setTargetX(-1.65);
      for (let i = 0; i < 320; i++) sim.step(1 / 60);
      const obj = sim.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'dodge_ball')!;
      expect(obj.done, 'DRILL-15 硬吃球形闪电不得判引球成功').toBe(false);
    }

    // 7) DRILL-01（P1-R2-03）：持续守右（先过普通蓝门、后翻另一扇红门）或中线挂机 10 秒（600 帧），绝不可误判 flip_and_enter
    {
      const simRight = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
      simRight.startTrainingDrill('gates_and_gold');
      simRight.setTargetX(1.76);
      for (let i = 0; i < 300; i++) simRight.step(1 / 60);
      const flipObj = simRight.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'flip_and_enter')!;
      expect(flipObj.done, 'DRILL-01 持续守右未穿过同一扇翻正门不得误判').toBe(false);

      const simAfk = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
      simAfk.startTrainingDrill('gates_and_gold');
      for (let i = 0; i < 600; i++) simAfk.step(1 / 60);
      expect(
        simAfk.getSnapshot().trainingDrill!.objectives.map((o) => o.done),
        'DRILL-01 完全无输入中线挂机 10 秒不得完成任意目标',
      ).toEqual([false, false]);
    }

    // 8) DRILL-02（P1-R2-04）：首枪护盾硬吃后，第二枪主动切道闪避并反杀必须正常达成目标
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'couriers', 1));
      sim.startTrainingDrill('dash_and_sniper');
      for (let t = 0; t < 320; t++) {
        sim.setTargetX(t < 182 ? -1.76 : 1.76);
        sim.step(1 / 60);
        if (sim.getSnapshot().trainingDrill?.completed) break;
      }
      expect(
        sim.getSnapshot().trainingDrill!.objectives.map((o) => o.done),
        'DRILL-02 首枪硬吃后第二枪正确闪避并击落应双目标达成',
      ).toEqual([true, true]);
    }

    // 9) 六大精英课系统性防误判（P1-R2-02）：站桩/护盾硬吃/打未破防盾/首领死亡清场均不得误判
    {
      // DRILL-08 无输入至第 220 帧（第 167 帧护盾硬吃双盾重击）：elite_counter 必须保持 false
      const s08 = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
      s08.startTrainingDrill('elite_1_1_drill');
      for (let i = 0; i < 220; i++) s08.step(1 / 60);
      expect(s08.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'elite_counter')!.done).toBe(false);

      // DRILL-10 无输入至第 4000 帧（未破电弧清道夫供电护盾）：两个目标均必须保持 false，且绝不进入 victory
      const s10 = new M1CoreSimulation(createDefaultRunConfig('2-1', 'electricians', 1));
      s10.startTrainingDrill('elite_2_1_drill');
      for (let i = 0; i < 4000; i++) s10.step(1 / 60);
      expect(s10.getSnapshot().status).toBe('playing');
      expect(s10.getSnapshot().trainingDrill!.objectives.map((o) => o.done)).toEqual([false, false]);

      // DRILL-11 始终死守 x=-1.76 持续 6000 帧（不离开磁轨锁定道，即使精英被磨死重生）：两个目标均必须保持 false
      const s11 = new M1CoreSimulation(createDefaultRunConfig('2-2', 'electricians', 1));
      s11.startTrainingDrill('elite_2_2_drill');
      s11.setTargetX(-1.76);
      for (let i = 0; i < 6000; i++) s11.step(1 / 60);
      expect(s11.getSnapshot().status).toBe('playing');
      expect(s11.getSnapshot().trainingDrill!.objectives.map((o) => o.done)).toEqual([false, false]);

      // DRILL-12 无输入前 40 帧（尚未出假身与破幻窗口）：普通命中绝不得误判辨认真身
      const s12 = new M1CoreSimulation(createDefaultRunConfig('3-1', 'engineers', 1));
      s12.startTrainingDrill('elite_3_1_drill');
      for (let i = 0; i < 40; i++) s12.step(1 / 60);
      expect(s12.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'elite_counter')!.done).toBe(false);

      // DRILL-13 无输入前 140 帧（第 107 帧护盾硬吃镜像工程班攻击）：elite_counter 必须保持 false
      const s13 = new M1CoreSimulation(createDefaultRunConfig('3-2', 'couriers', 1));
      s13.startTrainingDrill('elite_3_2_drill');
      for (let i = 0; i < 140; i++) s13.step(1 / 60);
      expect(s13.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'elite_counter')!.done).toBe(false);
    }
  });

  it('精英与 Boss 演练击杀后绝不进入 victory 死锁，且自动重生全新 bossInstanceId 实体继续试招（P1-R2-01）', () => {
    for (const drillId of ['elite_1_1_drill', 'elite_2_1_drill', 'boss_act3_omni99'] as const) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
      sim.startTrainingDrill(drillId);
      const firstBoss = sim.getSnapshot().boss!;
      expect(firstBoss).toBeTruthy();
      const firstId = firstBoss.bossInstanceId;
      // 强制触发当前首领进入解放流程并推进至解放结束之后
      const priv = sim as unknown as { triggerBossLiberation: () => void };
      priv.triggerBossLiberation();
      for (let i = 0; i < 120; i++) {
        const s = sim.step(1 / 60).snapshot;
        expect(s.status, `${drillId} 演练首领解放后绝不可卡死在 victory`).toBe('playing');
      }
      const respawned = sim.getSnapshot().boss;
      expect(respawned, `${drillId} 解放结束后必须重生新首领`).not.toBeNull();
      expect(respawned!.active).toBe(true);
      expect(respawned!.hp).toBeGreaterThan(0);
      expect(respawned!.bossInstanceId, `${drillId} 必须生成全新 bossInstanceId`).toBeGreaterThan(firstId);
    }
  });

  it('图鉴跳转演练 1:1 覆盖绝缘重盾卫、律法重盾卫与全部 4 类特武军火箱（P1-R2-06）', () => {
    // DRILL-06 实刷第二幕绝缘重盾卫 coil_sentinel
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('2-1', 'electricians', 1));
      sim.startTrainingDrill('dam_conduit_emp', 'enemy_coil_sentinel');
      expect(sim.getSnapshot().enemies.some((e) => e.species === 'coil_sentinel')).toBe(true);
    }
    // DRILL-07 实刷第三幕律法重盾卫 order_aegis
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-2', 'couriers', 1));
      sim.startTrainingDrill('sanctuary_mirage_audit', 'enemy_order_aegis');
      expect(sim.getSnapshot().enemies.some((e) => e.species === 'order_aegis')).toBe(true);
    }
    // DRILL-05 聚焦 4 类特武图鉴词条时首波即投放对应军火箱，且打破过载加特林同样弹出三选一
    for (const [entryId, expectedWeapon] of [
      ['wpn_sonic_cannon', 'sonic_cannon'],
      ['wpn_breach_shotgun', 'breach_shotgun'],
      ['wpn_overload_gatling', 'overload_gatling'],
      ['wpn_micro_missiles', 'micro_missiles'],
    ] as const) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'electricians', 1));
      sim.startTrainingDrill('weapons_and_crates', entryId);
      const crate = sim.getSnapshot().props.find((p) => p.kind === 'weapon_crate');
      expect(crate?.rewardWeaponId, entryId).toBe(expectedWeapon);
    }
  });

  it('演练完成后「留在场内继续试招」冻结首次完成用时并持续补发波次，绝不永久空场（P1-08）', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
    sim.startTrainingDrill('gates_and_gold');
    // 真实完成 DRILL-01（左道翻门 + 右道击破互斥押运车）
    for (let i = 0; i < 420; i++) {
      const s = sim.getSnapshot();
      const flipDone = s.trainingDrill?.objectives.find((o) => o.id === 'flip_and_enter')?.done;
      sim.setTargetX(flipDone ? 1.76 : -1.76);
      if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
    }
    const doneSnap = sim.getSnapshot();
    expect(doneSnap.trainingDrill?.completed).toBe(true);
    const frozenElapsed = doneSnap.trainingDrill!.elapsedSec;

    // 完成后继续在场内推进 20 秒，必须自动补发新波次且保持完成用时冻结
    let sawRefreshedGates = false;
    let clearedOnce = false;
    for (let i = 0; i < 1200; i++) {
      const s = sim.step(1 / 60).snapshot;
      if (s.gates.length === 0 && s.props.length === 0) clearedOnce = true;
      if (clearedOnce && (s.gates.length > 0 || s.props.length > 0)) sawRefreshedGates = true;
    }
    expect(sawRefreshedGates, '完成后留在场内必须持续补发新靶标').toBe(true);
    expect(sim.getSnapshot().trainingDrill?.elapsedSec).toBeCloseTo(frozenElapsed, 4);
  });

  it('全部 16 课实战演练（含 6 大精英与 3 大 Boss）均可经真实操作达成完成态', () => {
    // DRILL-01：翻蓝红门 + 互斥押运车二选一
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
      sim.startTrainingDrill('gates_and_gold');
      for (let i = 0; i < 420; i++) {
        const s = sim.getSnapshot();
        const flipDone = s.trainingDrill?.objectives.find((o) => o.id === 'flip_and_enter')?.done;
        sim.setTargetX(flipDone ? 1.76 : -1.76);
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-01').toBe(true);
    }

    // DRILL-02：激光墙避险 -> 切道无伤躲过 401 首枪 -> 反杀易伤 401
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'couriers', 1));
      sim.startTrainingDrill('dash_and_sniper');
      for (let i = 0; i < 600; i++) {
        const s = sim.getSnapshot();
        const sniper = s.enemies.find((e) => !e.dead && e.role === 'sniper_drone');
        if (sniper && sniper.sniperTargetLane !== null && sniper.sniperLockProgress > 0.45) {
          sim.setTargetX(sniper.sniperTargetLane === 0 ? 1.76 : -1.76);
        } else if (sniper) {
          sim.setTargetX(sniper.x < 0 ? -1.76 : 1.76);
        } else {
          sim.setTargetX(1.76);
        }
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-02').toBe(true);
    }

    // DRILL-03：爆橙核 + 引诱 503 货车锁定并切道躲避 / 借刀
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 1));
      sim.startTrainingDrill('barrel_and_truck');
      for (let i = 0; i < 720; i++) {
        const s = sim.getSnapshot();
        const barrelDone = s.trainingDrill?.objectives.find((o) => o.id === 'explode_barrel')?.done;
        const truck = s.enemies.find((e) => !e.dead && e.role === 'cargo_truck');
        if (!barrelDone) {
          sim.setTargetX(1.76);
        } else if (truck && (truck.truckState === 'locked' || truck.truckState === 'charging')) {
          sim.setTargetX(truck.truckTargetLane === 0 ? 1.76 : -1.76);
        } else {
          sim.setTargetX(-1.76);
        }
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-03').toBe(true);
    }

    // DRILL-04：击杀 403 盾卫 + 击杀 200 维修机
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'couriers', 1));
      sim.startTrainingDrill('shield_and_healer');
      for (let i = 0; i < 720; i++) {
        const s = sim.getSnapshot();
        const shield = s.enemies.find((e) => !e.dead && e.role === 'shieldbot');
        const healer = s.enemies.find((e) => !e.dead && e.role === 'healer_bot');
        if (shield) {
          sim.setTargetX(shield.shieldLane > 0 ? -1.76 : 1.76);
        } else if (healer) {
          sim.setTargetX(healer.x < 0 ? -1.76 : 1.76);
        }
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-04').toBe(true);
    }

    // DRILL-05：打破军火箱并完成三选一 + 触发电弧链闪或声波震退
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'electricians', 1));
      sim.startTrainingDrill('weapons_and_crates');
      for (let i = 0; i < 720; i++) {
        const s = sim.getSnapshot();
        if (s.status === 'choosing' && s.pendingCrateChoice) {
          sim.selectWeaponCrateOption('extract_module');
        }
        const crateDone = s.trainingDrill?.objectives.find((o) => o.id === 'open_crate')?.done;
        sim.setTargetX(crateDone ? 1.76 : -1.76);
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-05').toBe(true);
    }

    // DRILL-06：断路器灭电 + 电容柱 EMP
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('2-1', 'electricians', 1));
      sim.startTrainingDrill('dam_conduit_emp');
      for (let i = 0; i < 360; i++) {
        const s = sim.getSnapshot();
        const breakerDone = s.trainingDrill?.objectives.find((o) => o.id === 'cut_breaker')?.done;
        sim.setTargetX(breakerDone ? 1.76 : -1.76);
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-06').toBe(true);
    }

    // DRILL-07：试射破假门（触发战友接力）-> 先碎幻影 -> 再杀真身
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-2', 'engineers', 1));
      sim.startTrainingDrill('sanctuary_mirage_audit');
      let sawRelay = false;
      for (let i = 0; i < 720; i++) {
        const s = sim.getSnapshot();
        if (s.activeRelays.length > 0) sawRelay = true;
        const mirageDone = s.trainingDrill?.objectives.find((o) => o.id === 'reveal_mirage')?.done;
        const decoy = s.enemies.find((e) => !e.dead && e.role === 'prism_weaver' && e.isHoloDecoy);
        const real = s.enemies.find((e) => !e.dead && e.role === 'prism_weaver' && !e.isHoloDecoy);
        if (!mirageDone) {
          sim.setTargetX(-1.76);
        } else if (decoy) {
          sim.setTargetX(decoy.x < 0 ? -1.76 : 1.76);
        } else if (real) {
          sim.setTargetX(real.x < 0 ? -1.76 : 1.76);
        }
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sawRelay, 'DRILL-07 必须触发战友接力').toBe(true);
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-07').toBe(true);
    }

    // DRILL-08..13：全部 6 只精英按真实反制走位通关
    const eliteDrills: TrainingDrillId[] = [
      'elite_1_1_drill',
      'elite_1_2_drill',
      'elite_2_1_drill',
      'elite_2_2_drill',
      'elite_3_1_drill',
      'elite_3_2_drill',
    ];
    for (const drillId of eliteDrills) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
      sim.startTrainingDrill(drillId);
      for (let i = 0; i < 1200; i++) {
        const s = sim.getSnapshot();
        const b = s.boss;
        const es = b?.eliteState;
        const breakerOrPylon = s.props.find(
          (p) => !p.destroyed && (p.kind === 'breaker_switch' || p.kind === 'surge_pylon') && p.z > -26 && p.z < -2,
        );
        if (breakerOrPylon) {
          sim.setTargetX(breakerOrPylon.x);
        } else if (es?.telegraphProgress != null && es.lockedLane != null) {
          sim.setTargetX(es.lockedLane === 0 ? 1.68 : -1.68);
        } else if (es?.variant === 'elite_1_1_twin_shield') {
          sim.setTargetX(es.weakpointExposed ? 0 : b!.shieldVisualX < 0 ? 1.62 : -1.62);
        } else if (es?.variant === 'elite_1_2_crusher_rig') {
          sim.setTargetX(es.guardedLane != null ? (es.guardedLane === 0 ? 1.65 : -1.65) : es.weakpointX);
        } else if (es?.variant === 'elite_2_2_spider_broodmother') {
          sim.setTargetX(es.guardedLane != null ? (es.guardedLane === 0 ? 1.65 : -1.65) : 0);
        } else if (es?.variant === 'elite_3_1_holo_sentinel') {
          sim.setTargetX(es.decoySide != null ? (es.decoySide === 0 ? -1.62 : 1.62) : es.weakpointX || 1.62);
        } else if (es?.variant === 'elite_3_2_mirror_engineers') {
          sim.setTargetX(b!.shieldVisualX < 0 ? 1.62 : -1.62);
        } else {
          sim.setTargetX(i % 120 < 60 ? 1.62 : -1.62);
        }
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, drillId).toBe(true);
    }

    // DRILL-14：ROUTE-01 P2 双电容 -> P3
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 1));
      sim.startTrainingDrill('boss_act1_route01');
      for (let i = 0; i < 1200; i++) {
        const s = sim.getSnapshot();
        const b = s.boss;
        if (b && b.phase === 2) {
          if (!b.capLeftBroken && b.capRightBroken) sim.setTargetX(b.shieldLane < 0 ? 1.7 : -1.7);
          else if (!b.capRightBroken && b.capLeftBroken) sim.setTargetX(b.shieldLane > 0 ? -1.7 : 1.7);
          else sim.setTargetX(b.shieldLane > 0 ? -1.7 : 1.7);
        }
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-14').toBe(true);
    }

    // DRILL-15：VOLT-02 P2 单侧停稳接地 -> 切对侧无伤引球 + 击破暴露涡轮
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('2-3', 'electricians', 1));
      sim.startTrainingDrill('boss_act2_volt02');
      for (let i = 0; i < 1200; i++) {
        const s = sim.getSnapshot();
        const b = s.boss;
        if (b && b.phase === 2) {
          if (b.voltWindow === 'exposed' && b.exposedLane !== undefined) {
            sim.setTargetX(b.exposedLane === 0 ? (b.podLeftX ?? -1.7) : (b.podRightX ?? 1.7));
          } else {
            // 停稳在左道 0.8s 完成球形闪电接地，绝不乱晃触发裂变
            sim.setTargetX(-1.65);
          }
        }
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-15').toBe(true);
    }

    // DRILL-16：OMNI v9.9 破牌匾 + 破数据环 + 离中折返拉下物理红总闸
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 1));
      sim.startTrainingDrill('boss_act3_omni99');
      let exited = false;
      for (let i = 0; i < 1200; i++) {
        const s = sim.getSnapshot();
        const b = s.boss;
        if (b?.metaPlaque?.active && !b.metaPlaque.shattered) {
          sim.setTargetX(b.metaPlaque.sealX);
        } else if (b?.masterSwitch?.active && !b.masterSwitch.pulled) {
          if (b.masterSwitch.needsExit && !exited) {
            sim.setTargetX(1.85);
            if (Math.abs(s.playerX) > 1.25) exited = true;
          } else {
            sim.setTargetX(0);
            if (b.masterSwitch.alignedAtCenter) sim.setMasterSwitchPull(1, true);
          }
        } else if (b?.dataRings?.some((r) => !r.broken)) {
          const ring = b.dataRings.find((r) => !r.broken)!;
          sim.setTargetX(Math.max(-1.8, Math.min(1.8, Math.cos(ring.angle) * 1.45)));
        }
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-16').toBe(true);
    }
  });

  it('存储受限降级、全屏退出/失败传播/横屏保留、演练原型链防注入与样式守卫（P1-R2-07, P2-R2-01..06）', async () => {
    // 1) localStorage.setItem 抛配额异常时，安装引导绝不反复弹窗，且连打多课演练进度保留在内存态
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv8l',
        storageThrowSet: true,
        orientationType: 'landscape-primary',
      });
      restoreEnv = env.restore;

      expect(shouldAutoPromptMobileInstall(1_800_000_000_000)).toBe(true);
      recordMobileInstallHintShown(1_800_000_000_000);
      expect(shouldAutoPromptMobileInstall(1_800_000_002_000), '存储不可写时关闭后绝不可在 1.2s 后重复弹窗').toBe(false);

      dismissMobileInstallHintForever(1_800_000_003_000);
      expect(shouldAutoPromptMobileInstall(1_900_000_000_000), '存储不可写时点击不再提醒仍在本页永久生效').toBe(false);

      // 横屏进入原生全屏绝不强锁 portrait-primary（P2-R2-01）
      await toggleFullscreen('enter');
      expect(env.lockCalls).toEqual([]);
      // 即使同时匹配 (display-mode: fullscreen)，原生全屏激活时必须始终提供 exit 入口
      expect(getFullscreenControl()).toBe('exit');
      await toggleFullscreen('exit');
      expect(getFullscreenControl()).toBe('enter');

      // setItem 持续失败时依次完成两课演练，必须累计保留两课而非只剩最后一课（P2-R2-02）
      markDrillCompleted('gates_and_gold');
      expect(markDrillCompleted('dash_and_sniper')).toEqual(['gates_and_gold', 'dash_and_sniper']);
      expect(loadCompletedDrills()).toEqual(['gates_and_gold', 'dash_and_sniper']);

      env.restore();
      restoreEnv = null;
    }

    // 2) 原生全屏激活 + display-mode:fullscreen 同时为真返回 exit；requestFullscreen 拒绝时必须向上 reject
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv8l',
        fullscreenMedia: true,
        fullscreenElement: {} as Element,
        requestFullscreenReject: true,
      });
      restoreEnv = env.restore;
      expect(getFullscreenControl()).toBe('exit');
      env.mockDoc.setFullscreenElement(null);
      await expect(toggleFullscreen('enter')).rejects.toThrow('NotAllowedError');
      env.restore();
      restoreEnv = null;
    }

    // 3) window.localStorage getter 本身抛异常时，clearCompletedDrills 诚实返回 ok:false 且不抛错；原型链键被拒收
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
        storageGetterThrows: true,
      });
      restoreEnv = env.restore;
      expect(parseCompletedDrills('["toString","__proto__","constructor","gates_and_gold"]')).toEqual(['gates_and_gold']);
      const res = clearCompletedDrills();
      expect(res.ok).toBe(false);
      expect(res.warning).toBeTruthy();
      env.restore();
      restoreEnv = null;
    }

    // 4) removeItem 失败诚实回报 + 样式与版本守卫
    const env = installMockMobileEnv({
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      storageThrowRemove: true,
    });
    restoreEnv = env.restore;

    markDrillCompleted('gates_and_gold');
    expect(loadCompletedDrills()).toEqual(['gates_and_gold']);
    expect(parseCompletedDrills(env.store.get(TRAINING_PROGRESS_STORAGE_KEY) ?? null)).toEqual(['gates_and_gold']);

    const failedClear = clearCompletedDrills();
    expect(failedClear.ok).toBe(false);
    expect(failedClear.warning).toBeTruthy();
    expect(loadCompletedDrills()).toEqual(['gates_and_gold']);

    // 校验 CSS 模态层级严格压过调度中枢(30)/暂停(28)与高对比深墨标题
    const css = readFileSync(join(process.cwd(), 'src', 'v2', 'v2Styles.css'), 'utf8');
    expect(css).toMatch(/\.v2-archive-overlay,\s*\.v2-install-overlay\s*\{[^}]*z-index:\s*44/);
    expect(css).toMatch(/\.v2-install-modal \.v2-result-title[\s\S]*?color:\s*#111822/);
    expect(css).toMatch(/\.v2-drill-hud\s*\{[^}]*position:\s*relative/);
    // 校验首页文案动态绑定课程总数（不再写死 10 课，P2-R2-04）
    const homeTsx = readFileSync(join(process.cwd(), 'src', 'v2', 'HomeAndStoryShell.tsx'), 'utf8');
    expect(homeTsx).toContain('TRAINING_DRILLS.length');
    expect(homeTsx).not.toContain('10 课演练');
    // 校验包版本已升级至 2.6.0（P2-09）
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version: string };
    expect(pkg.version).toBe('2.6.0');
  });

  it('跨帧率演练确定性（P1-R3-01）：6/20/30/60/90/120 Hz 下 DRILL-12 有效伤害、通关时刻与 DRILL-01 过门判定严格一致', () => {
    const rates = [6, 20, 30, 60, 90, 120] as const;

    // 1) DRILL-12：相同主动右移轨迹推进 3.0 秒与 6.0 秒，全部 6 种帧率必须得到一致的目标状态、有效伤害与通关时刻
    const midResults = rates.map((hz) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-1', 'engineers', 1));
      sim.startTrainingDrill('elite_3_1_drill');
      sim.setTargetX(1.76, 0);
      const frames = Math.round(3 * hz);
      let rawWindowDamage = 0;
      for (let i = 0; i < frames; i++) {
        const res = sim.step(1 / hz);
        for (const ev of res.events) {
          if (ev.type === 'hit_enemy' && ev.eliteVariant === 'elite_3_1_holo_sentinel' && ev.eliteWindowOpen) {
            rawWindowDamage += ev.damage;
          }
        }
      }
      const snap = sim.getSnapshot();
      const rt = (sim as unknown as { trainingDrill: { eliteWindowDamage: number } }).trainingDrill;
      return {
        hz,
        bossHp: snap.boss?.hp ?? 0,
        rawWindowDamage,
        drillWindowDamage: rt.eliteWindowDamage,
        objectives: snap.trainingDrill!.objectives.map((o) => o.done),
        completed: snap.trainingDrill!.completed,
      };
    });
    const refMid = midResults.find((r) => r.hz === 60)!;
    expect(refMid.rawWindowDamage).toBeGreaterThan(0);
    for (const r of midResults) {
      expect(r.bossHp, `${r.hz}Hz bossHp`).toBeCloseTo(refMid.bossHp, 4);
      expect(r.rawWindowDamage, `${r.hz}Hz 实际窗口伤害`).toBeCloseTo(refMid.rawWindowDamage, 4);
      expect(r.drillWindowDamage, `${r.hz}Hz 演练累计伤害不得因补帧翻倍`).toBeCloseTo(refMid.rawWindowDamage, 4);
      expect(r.objectives, `${r.hz}Hz objectives`).toEqual(refMid.objectives);
      expect(r.completed, `${r.hz}Hz completed`).toBe(refMid.completed);
    }

    const endResults = rates.map((hz) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-1', 'engineers', 1));
      sim.startTrainingDrill('elite_3_1_drill');
      sim.setTargetX(1.76, 0);
      const frames = Math.round(6 * hz);
      for (let i = 0; i < frames; i++) sim.step(1 / hz);
      const snap = sim.getSnapshot();
      return {
        hz,
        completed: snap.trainingDrill!.completed,
        elapsedSec: snap.trainingDrill!.elapsedSec,
      };
    });
    const refEnd = endResults.find((r) => r.hz === 60)!;
    expect(refEnd.completed).toBe(true);
    for (const r of endResults) {
      expect(r.completed, `${r.hz}Hz 6s 必须完成`).toBe(true);
      expect(r.elapsedSec, `${r.hz}Hz 首次完成时刻必须与 60Hz 一致`).toBeCloseTo(refEnd.elapsedSec, 4);
    }

    // 2) DRILL-01：第 335/60 秒前一直停在中线，过门后再向右移动（Codex P1-R3-01 复现用例），6..120Hz 均不得误判 flip_and_enter
    const d1Results = rates.map((hz) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 1));
      sim.startTrainingDrill('gates_and_gold');
      sim.setTargetX(1.76, 335 / 60);
      const frames = Math.round(7 * hz);
      for (let i = 0; i < frames; i++) sim.step(1 / hz);
      const td = sim.getSnapshot().trainingDrill!;
      return {
        hz,
        flip: td.objectives.find((o) => o.id === 'flip_and_enter')!.done,
        mutex: td.objectives.find((o) => o.id === 'mutex_choice')!.done,
        completed: td.completed,
      };
    });
    const refD1 = d1Results.find((r) => r.hz === 60)!;
    expect(refD1.flip).toBe(false);
    expect(refD1.completed).toBe(false);
    for (const r of d1Results) {
      expect(r.flip, `${r.hz}Hz 中线过门后移右不得误判翻门`).toBe(false);
      expect(r.mutex, `${r.hz}Hz mutex 一致`).toBe(refD1.mutex);
      expect(r.completed, `${r.hz}Hz completed 一致`).toBe(false);
    }
  });

  it('全 16 课无输入挂机审计（P1-R3-02）：中线完全无操作均不得自动完课，DRILL-07 固定右道亦不得完课', () => {
    const extendedAfkDrills = new Set<TrainingDrillId>([
      'sanctuary_mirage_audit',
      'barrel_and_truck',
      'elite_3_1_drill',
    ]);
    for (const def of TRAINING_DRILLS) {
      const sim = new M1CoreSimulation(createDefaultRunConfig(def.stageId, def.squadId, 1));
      sim.startTrainingDrill(def.id);
      const frames = extendedAfkDrills.has(def.id) ? 1800 : 600;
      for (let i = 0; i < frames; i++) sim.step(1 / 60);
      const td = sim.getSnapshot().trainingDrill!;
      expect(td.completed, `${def.code} (${def.id}) 中线全程挂机 ${frames} 帧绝不可自动完课`).toBe(false);
      if (
        def.id === 'gates_and_gold' ||
        def.id === 'barrel_and_truck' ||
        def.id === 'sanctuary_mirage_audit' ||
        def.id === 'elite_3_1_drill'
      ) {
        expect(
          td.objectives.map((o) => o.done),
          `${def.code} 中线挂机全部子目标必须保持 false`,
        ).toEqual([false, false]);
      }
    }

    // DRILL-07 固定守右道 10 秒：未去左道破假门且未切回左道杀真身，双目标均不得完成
    const rightOnly = new M1CoreSimulation(createDefaultRunConfig('3-2', 'couriers', 1));
    rightOnly.startTrainingDrill('sanctuary_mirage_audit');
    rightOnly.setTargetX(1.76);
    for (let i = 0; i < 600; i++) rightOnly.step(1 / 60);
    expect(rightOnly.getSnapshot().trainingDrill!.objectives.map((o) => o.done)).toEqual([false, false]);
  });

  it('DRILL-16 多轮 OMNI 数据环校准、演练 1 秒解放进度平滑性、focusEntryId 保留、名称与目标单一事实源及盾卫削血钳位（P2-R3-03/04/05/07）', () => {
    // 1) DRILL-16 连续两轮 OMNI：首轮与留场第二轮击碎牌匾后数据环均应为 [900, 0, 0, 0]，绝不回升至 20000（P2-R3-04）
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 1));
      sim.startTrainingDrill('boss_act3_omni99');
      const runOmniRound = () => {
        let exited = false;
        let ringCheck: { bossInstanceId: number; broken: boolean[]; maxHp0: number } | null = null;
        const startId = sim.getSnapshot().boss!.bossInstanceId;
        for (let i = 0; i < 1200; i++) {
          const s = sim.getSnapshot();
          const b = s.boss;
          if (!b) {
            sim.step(1 / 60);
            continue;
          }
          if (b.bossInstanceId > startId) break;
          if (b.metaPlaque?.shattered && b.dataRings && !ringCheck) {
            ringCheck = {
              bossInstanceId: b.bossInstanceId,
              broken: b.dataRings.map((r) => r.broken),
              maxHp0: b.dataRings[0]!.maxHp,
            };
          }
          if (b.metaPlaque?.active && !b.metaPlaque.shattered) {
            sim.setTargetX(b.metaPlaque.sealX);
          } else if (b.masterSwitch?.active && !b.masterSwitch.pulled) {
            if (b.masterSwitch.needsExit && !exited) {
              sim.setTargetX(1.85);
              if (Math.abs(s.playerX) > 1.25) exited = true;
            } else {
              sim.setTargetX(0);
              if (b.masterSwitch.alignedAtCenter) sim.setMasterSwitchPull(1, true);
            }
          } else if (b.dataRings?.some((r) => !r.broken)) {
            const ring = b.dataRings.find((r) => !r.broken)!;
            sim.setTargetX(Math.max(-1.8, Math.min(1.8, Math.cos(ring.angle) * 1.45)));
          }
          sim.step(1 / 60);
        }
        return ringCheck;
      };
      const r1 = runOmniRound();
      const frozenElapsed = sim.getSnapshot().trainingDrill!.elapsedSec;
      expect(sim.getSnapshot().trainingDrill!.completed).toBe(true);
      expect(r1).toEqual({ bossInstanceId: 1, broken: [false, true, true, true], maxHp0: 900 });

      const r2 = runOmniRound();
      expect(r2).toEqual({ bossInstanceId: 2, broken: [false, true, true, true], maxHp0: 900 });
      expect(sim.getSnapshot().boss!.bossInstanceId).toBe(3);
      expect(sim.getSnapshot().trainingDrill!.elapsedSec).toBeCloseTo(frozenElapsed, 4);
    }

    // 2) 演练 1 秒解放动画进度平滑递增且三次爆破间隔分布（P2-R3-05）
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'couriers', 1));
      sim.startTrainingDrill('elite_1_1_drill');
      const firstId = sim.getSnapshot().boss!.bossInstanceId;
      (sim as unknown as { triggerBossLiberation: () => void }).triggerBossLiberation();
      const firstProgresses: number[] = [];
      const burstTicks: number[] = [];
      for (let t = 0; t < 70; t++) {
        const res = sim.step(1 / 60);
        if (t < 3 && res.snapshot.boss?.phase === 'liberating') {
          firstProgresses.push(res.snapshot.boss.phaseProgress);
        }
        if (res.events.some((e) => e.type === 'barrel_exploded')) burstTicks.push(t);
      }
      expect(firstProgresses[0]).toBeGreaterThan(0);
      expect(firstProgresses[0]).toBeLessThan(0.05);
      // 含入场瞬间 1 次起始爆破（tick 0）+ 18%/36%/55% 三次均匀分布爆破（tick 10 / 21 / 32）
      expect(burstTicks).toHaveLength(4);
      expect(burstTicks[1]! - burstTicks[0]!).toBeGreaterThanOrEqual(8);
      expect(burstTicks[2]! - burstTicks[1]!).toBeGreaterThanOrEqual(8);
      expect(burstTicks[3]! - burstTicks[2]!).toBeGreaterThanOrEqual(8);
      expect(sim.getSnapshot().status).toBe('playing');
      expect(sim.getSnapshot().boss!.bossInstanceId).toBeGreaterThan(firstId);
    }

    // 3) focusEntryId 随快照保留供重练透传，武器名称与课程目标来自单一事实源（P2-R3-03 / P2-R3-07）
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'electricians', 1));
      sim.startTrainingDrill('weapons_and_crates', 'wpn_micro_missiles');
      const snap = sim.getSnapshot();
      expect(snap.trainingDrill?.focusEntryId).toBe('wpn_micro_missiles');
      sim.startTrainingDrill(snap.trainingDrill!.drillId, snap.trainingDrill!.focusEntryId);
      expect(sim.getSnapshot().props.find((p) => p.kind === 'weapon_crate')?.rewardWeaponId).toBe('micro_missiles');

      const gatlingEntry = TACTICAL_ARCHIVE_ENTRIES.find((e) => e.id === 'wpn_overload_gatling')!;
      expect(gatlingEntry.name).toBe(getWeaponDisplayName('overload_gatling'));
      expect(gatlingEntry.name).toBe('过载电弧炮');
      for (const def of TRAINING_DRILLS) {
        const checkSim = new M1CoreSimulation(createDefaultRunConfig(def.stageId, def.squadId, 1));
        checkSim.startTrainingDrill(def.id);
        expect(checkSim.getSnapshot().trainingDrill!.objectives.map((o) => o.label)).toEqual(def.objectiveHints);
      }
    }

    // 4) 盾卫正面削血严格钳位在 0，hit_enemy 伤害不超过剩余生命（历史边界问题）
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 1));
      sim.startTrainingDrill('shield_and_healer');
      const f = sim as unknown as { enemies: M1Enemy[]; projectiles: M1Projectile[]; hitstopTimer: number };
      const shield = f.enemies.find((e) => !e.dead && e.role === 'shieldbot')!;
      expect(shield).toBeDefined();
      f.enemies = [shield];
      f.hitstopTimer = 0;
      shield.hp = 1;
      shield.shieldActive = true;
      shield.shieldLane = shield.x < 0 ? -1 : 1;
      shield.shieldVisualYaw = shield.shieldLane * 0.34;
      f.projectiles.push({
        id: 99991,
        x: shield.x,
        originX: shield.x,
        y: 1.3,
        z: shield.z + 0.1,
        vx: 0,
        vz: -46,
        damage: 30,
        kind: 'mech',
        visualKind: 'mech_shell',
        source: 'player',
        pierceLeft: 0,
        life: 0.5,
      });
      const res = sim.step(1 / 60);
      const hitEv = res.events.find((e) => e.type === 'hit_enemy' && e.enemyId === shield.id);
      expect(shield.hp).toBe(0);
      expect(shield.dead).toBe(true);
      expect(hitEv && hitEv.type === 'hit_enemy' ? hitEv.shielded : false).toBe(true);
      expect(hitEv && hitEv.type === 'hit_enemy' ? hitEv.damage : -1).toBeCloseTo(1, 6);
    }

    // 5) 存储降级后跨标签清档，恢复写盘后再完新课绝不复活旧徽标（P2-R3-02）
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      });
      restoreEnv = env.restore;
      // 1. A 完成 DRILL-01 落盘
      expect(markDrillCompleted('gates_and_gold')).toEqual(['gates_and_gold']);
      // 2. A 完成 DRILL-02 触发配额异常 -> 仅 DRILL-02 进内存待写增量
      env.setThrowSet(true);
      expect(markDrillCompleted('dash_and_sniper')).toEqual(['gates_and_gold', 'dash_and_sniper']);
      // 3. 模拟标签页 B 清档并触发跨标签 storage 事件
      env.store.delete(TRAINING_PROGRESS_STORAGE_KEY);
      expect(syncCompletedDrillsFromStorageEvent(null)).toEqual([]);
      // 4. 恢复写盘能力，A 完成 DRILL-03 -> 磁盘中只能保留 DRILL-03
      env.setThrowSet(false);
      expect(markDrillCompleted('barrel_and_truck')).toEqual(['barrel_and_truck']);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual(['barrel_and_truck']);
      env.restore();
      restoreEnv = null;
    }
  });

  it('Round 4 因果反作弊、存储防复活/防覆盖与 DRILL-05 全四类特武实射回归（P1-R4-01/02, P2-R4-01/02/05）', async () => {
    const rates = [6, 20, 30, 60, 90, 120] as const;

    // 1) P1-R4-01：DRILL-12 假身出现前短暂离中回正（Codex 复现轨迹），6 种帧率均绝不可完课且破幻事件携带完整坐标
    for (const hz of rates) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-1', 'engineers', 1));
      sim.startTrainingDrill('elite_3_1_drill');
      sim.nudgeTargetX(-0.9, 5 / 60);
      sim.nudgeTargetX(+0.9, 11 / 60);
      const frames = Math.round(5 * hz);
      let sawDispelEvent = false;
      for (let i = 0; i < frames; i++) {
        const res = sim.step(1 / hz);
        for (const ev of res.events) {
          if (ev.type === 'elite_shield_broken' && ev.reason === 'decoy_dispel') {
            sawDispelEvent = true;
            expect(ev.shotOriginX, `${hz}Hz 破幻事件必须携带 shotOriginX`).toBeTypeOf('number');
            expect(ev.playerX, `${hz}Hz 破幻事件必须携带 playerX`).toBeTypeOf('number');
            expect(ev.attackSource, `${hz}Hz 破幻事件必须携带 attackSource`).toBe('player');
            expect(ev.decoySide === 0 || ev.decoySide === 1, `${hz}Hz 破幻事件必须携带 decoySide`).toBe(true);
          }
        }
      }
      expect(sawDispelEvent, `${hz}Hz 应复现中线误破幻事件`).toBe(true);
      const td = sim.getSnapshot().trainingDrill!;
      expect(td.objectives.map((o) => o.done), `${hz}Hz 假身前短暂离中后挂机不得完成任意目标`).toEqual([false, false]);
      expect(td.completed, `${hz}Hz 不得完课`).toBe(false);
    }

    // 1b) P1-R4-01：中线发射声波后、弹体命中假身前才切道，发射源仍为 x=0，绝不得被算作主动侧道破幻
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-1', 'engineers', 1));
      sim.startTrainingDrill('elite_3_1_drill');
      // 推进至假身出现并由中线发出一发声波炮，命中前切去侧道
      let steeredAfterCenterShot = false;
      for (let i = 0; i < 65; i++) {
        const res = sim.step(1 / 60);
        const decoySide = res.snapshot.boss?.eliteState?.decoySide;
        if (!steeredAfterCenterShot && decoySide !== undefined) {
          const firedCenter = res.events.some(
            (e) => e.type === 'fire' && e.weaponId === 'sonic_cannon' && Math.abs(e.x) < 0.1,
          );
          if (firedCenter) {
            // 立即将玩家移至假身侧，模拟「中线开火后命中前才切道」
            sim.setTargetX(decoySide === 0 ? -1.76 : 1.76);
            steeredAfterCenterShot = true;
          }
        }
        if (steeredAfterCenterShot && res.events.some((e) => e.type === 'elite_shield_broken')) {
          break;
        }
      }
      expect(steeredAfterCenterShot).toBe(true);
      expect(
        sim.getSnapshot().trainingDrill!.objectives.find((o) => o.id === 'elite_counter')!.done,
        '中线开火后命中前才切道不得算作主动同道破幻',
      ).toBe(false);
    }

    // 2) P1-R4-02：DRILL-03 空场短暂离中后中线挂机（Codex 复现轨迹），6 种帧率均绝不可追认旧击杀或下波自动撞桶
    for (const hz of rates) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 1));
      sim.startTrainingDrill('barrel_and_truck');
      sim.nudgeTargetX(+0.9, 130 / 60);
      sim.nudgeTargetX(-0.9, 136 / 60);
      const frames = Math.round(7 * hz);
      for (let i = 0; i < frames; i++) sim.step(1 / hz);
      const td = sim.getSnapshot().trainingDrill!;
      expect(td.objectives.map((o) => o.done), `${hz}Hz 空场短暂离中不得追认旧击杀或下波自动撞桶`).toEqual([
        false,
        false,
      ]);
      expect(td.completed, `${hz}Hz DRILL-03 不得误判完课`).toBe(false);
    }

    // 2b) P1-R4-02 正向：真实在右道主动诱锁 503 后切左道躲避，货车撞爆右道橙核油桶 -> 双目标合法达成
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 1));
      sim.startTrainingDrill('barrel_and_truck');
      // 保留油桶（暂时调高血量避免被普通火力提前打爆），只测主动诱锁撞桶
      const barrel = (sim as unknown as { props: Array<{ kind: string; hp: number }> }).props.find(
        (p) => p.kind === 'fuel_barrel',
      )!;
      barrel.hp = 9999;
      let lockedRight = false;
      for (let i = 0; i < 420; i++) {
        const s = sim.getSnapshot();
        const truck = s.enemies.find((e) => !e.dead && e.role === 'cargo_truck');
        if (truck && (truck.truckState === 'locked' || truck.truckState === 'charging')) {
          lockedRight = true;
        }
        sim.setTargetX(lockedRight ? -1.76 : 1.76);
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(lockedRight).toBe(true);
      expect(sim.getSnapshot().trainingDrill!.objectives.map((o) => o.done)).toEqual([true, true]);
    }

    // 3) P2-R4-05 & P2-R5-04：DRILL-05 全部 4 类军火箱特武在单蜘蛛隔离场景下（零链闪）均凭自身 visualKind 有效命中完课
    for (const [entryId, expectedWeapon, expectedVisualKind] of [
      ['wpn_sonic_cannon', 'sonic_cannon', 'sonic_cannon'],
      ['wpn_breach_shotgun', 'breach_shotgun', 'breach_shotgun'],
      ['wpn_overload_gatling', 'overload_gatling', 'overload_gatling'],
      ['wpn_micro_missiles', 'micro_missiles', 'micro_missile'],
    ] as const) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'electricians', 1));
      sim.startTrainingDrill('weapons_and_crates', entryId);
      // 严格隔离到单一普通蜘蛛（无 503 货车、无第二目标，杜绝任何链闪替代特武命中路径）
      const priv = sim as unknown as { enemies: M1Enemy[] };
      const singleSpider = priv.enemies.find((e) => !e.dead && e.role === 'drone')!;
      expect(singleSpider, `${entryId} 场景应存在普通蜘蛛靶标`).toBeDefined();
      singleSpider.hp = 800;
      singleSpider.maxHp = 800;
      priv.enemies = [singleSpider];
      let equipped = false;
      let chainArcCount = 0;
      let matchedHitOnCompletion = false;
      for (let i = 0; i < 240; i++) {
        const s = sim.getSnapshot();
        if (s.status === 'choosing' && s.pendingCrateChoice) {
          expect(s.pendingCrateChoice.weaponId).toBe(expectedWeapon);
          sim.selectWeaponCrateOption('equip');
          equipped = true;
        }
        sim.setTargetX(equipped ? 1.76 : -1.76);
        const res = sim.step(1 / 60);
        chainArcCount += res.events.filter((e) => e.type === 'chain_arc' && e.source === 'weapon_chain').length;
        const directHit = res.events.some(
          (e) =>
            e.type === 'hit_enemy' &&
            e.visualKind === expectedVisualKind &&
            e.enemyId === singleSpider.id &&
            e.damage > 0,
        );
        if (res.snapshot.trainingDrill?.completed) {
          matchedHitOnCompletion = directHit;
          break;
        }
      }
      expect(equipped, `${entryId} 必须先完成三选一换装`).toBe(true);
      expect(chainArcCount, `${entryId} 单目标实射回归不得出现武器链闪`).toBe(0);
      expect(matchedHitOnCompletion, `${entryId} 必须在 ${expectedVisualKind} 有效命中单蜘蛛当帧达标`).toBe(true);
      expect(sim.getSnapshot().trainingDrill!.completed, `${entryId} 实射普通敌兵即应完课`).toBe(true);
    }

    // 4) P2-R4-01：进度键从未落盘时，标签 B 清档写入清档版本后，标签 A 恢复写盘绝不复活旧内存徽标
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      });
      restoreEnv = env.restore;
      // 标签 A 首次完成 DRILL-02，写盘失败 -> 磁盘中从未存在过进度键
      env.setThrowSet(true);
      expect(markDrillCompleted('dash_and_sniper')).toEqual(['dash_and_sniper']);
      expect(env.store.has(TRAINING_PROGRESS_STORAGE_KEY)).toBe(false);

      // 恢复写盘能力，模拟另一独立标签 B 实例执行清档（不派发 storage 事件也必须靠清档版本失效旧增量）
      env.setThrowSet(false);
      vi.resetModules();
      const tabBStore = await import('../../storage/tacticalArchiveStore');
      expect(tabBStore.clearCompletedDrills().ok).toBe(true);
      expect(env.store.has(TRAINING_CLEAR_EPOCH_STORAGE_KEY)).toBe(true);

      // 标签 A 完成 DRILL-03 -> 检测到清档版本变更，旧 DRILL-02 内存增量失效，最终磁盘仅含 DRILL-03
      expect(markDrillCompleted('barrel_and_truck')).toEqual(['barrel_and_truck']);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual(['barrel_and_truck']);

      // 同步验证收到更新的清档版本 storage 事件也会立即清零内存增量
      env.setThrowSet(true);
      markDrillCompleted('gates_and_gold');
      env.setThrowSet(false);
      const nextEpochJson = JSON.stringify({ version: 2, clearedAt: Date.now() + 100, token: 'epoch-next' });
      expect(syncCompletedDrillsFromStorageEvent(nextEpochJson, TRAINING_CLEAR_EPOCH_STORAGE_KEY)).toEqual([
        'barrel_and_truck',
      ]);
      env.restore();
      restoreEnv = null;
    }

    // 5) P2-R4-02：读取临时失败而写入可用时，绝不拿残缺内存集合覆盖磁盘已有徽标；恢复读取后合并落盘
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      });
      restoreEnv = env.restore;
      expect(markDrillCompleted('gates_and_gold')).toEqual(['gates_and_gold']);
      // 模拟 getItem 抛错但 setItem 可用
      env.setThrowGet(true);
      expect(markDrillCompleted('dash_and_sniper')).toEqual(['dash_and_sniper']);
      // 磁盘中原有的 gates_and_gold 必须完好保留，绝不可被覆盖
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual(['gates_and_gold']);
      // 恢复读取后，再次读取或完课将原磁盘记录与未落盘增量完整合并
      env.setThrowGet(false);
      expect(loadCompletedDrills()).toEqual(['gates_and_gold', 'dash_and_sniper']);
      expect(markDrillCompleted('barrel_and_truck')).toEqual(['gates_and_gold', 'dash_and_sniper', 'barrel_and_truck']);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual([
        'gates_and_gold',
        'dash_and_sniper',
        'barrel_and_truck',
      ]);
      env.restore();
      restoreEnv = null;
    }
  });

  it('Round 5 DRILL-05 链闪来源校验与跨标签演练存储锁/纪元回归（P1-R5-01, P2-R5-01/02/03）', async () => {
    const rates = [6, 20, 30, 60, 90, 120] as const;

    // 1) P1-R5-01 负向：DRILL-05 左道提取模块后全程挂机左道，仅触发浮游无人机单体攻击（source:'arc_drone'），6 帧率均不得完课
    for (const hz of rates) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'electricians', 1));
      sim.startTrainingDrill('weapons_and_crates');
      let extracted = false;
      let droneArcs = 0;
      let weaponChainArcs = 0;
      const frames = Math.round(6 * hz);
      for (let i = 0; i < frames; i++) {
        const s = sim.getSnapshot();
        if (s.status === 'choosing' && s.pendingCrateChoice) {
          sim.selectWeaponCrateOption('extract_module');
          extracted = true;
        }
        sim.setTargetX(-1.76);
        const res = sim.step(1 / hz);
        for (const ev of res.events) {
          if (ev.type === 'chain_arc') {
            if (ev.source === 'arc_drone') droneArcs += 1;
            if (ev.source === 'weapon_chain') weaponChainArcs += 1;
          }
        }
      }
      expect(extracted, `${hz}Hz 应先完成军火箱提取模块`).toBe(true);
      expect(droneArcs, `${hz}Hz 浮游电弧无人机应确实触发单体攻击事件`).toBeGreaterThan(0);
      expect(weaponChainArcs, `${hz}Hz 左道单打货车不应触发武器链式跳跃`).toBe(0);
      const td = sim.getSnapshot().trainingDrill!;
      expect(td.objectives.map((o) => o.done), `${hz}Hz 浮游无人机单体攻击不得冒充武器链闪`).toEqual([true, false]);
      expect(td.completed, `${hz}Hz DRILL-05 不得误判完课`).toBe(false);
    }

    // 2) P1-R5-01 正向：保持电弧线圈（提取模块）后主动切入右道蜘蛛群，真实触发 source:'weapon_chain' 链闪正常完课
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'electricians', 1));
      sim.startTrainingDrill('weapons_and_crates');
      let extracted = false;
      let sawWeaponChain = false;
      for (let i = 0; i < 240; i++) {
        const s = sim.getSnapshot();
        if (s.status === 'choosing' && s.pendingCrateChoice) {
          sim.selectWeaponCrateOption('extract_module');
          extracted = true;
        }
        sim.setTargetX(extracted ? 1.76 : -1.76);
        const res = sim.step(1 / 60);
        if (res.events.some((e) => e.type === 'chain_arc' && e.source === 'weapon_chain')) {
          sawWeaponChain = true;
        }
        if (res.snapshot.trainingDrill?.completed) break;
      }
      expect(extracted).toBe(true);
      expect(sawWeaponChain).toBe(true);
      expect(sim.getSnapshot().trainingDrill!.completed).toBe(true);
    }

    // 3) P2-R5-01：进度键原本不存在时，若清档纪元写入失败，clearCompletedDrills 必须诚实返回 ok:false 且不吞错
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      });
      restoreEnv = env.restore;
      env.setThrowSet(true);
      // 标签 A 完成 DRILL-02 但未能落盘（磁盘无进度键）
      expect(markDrillCompleted('dash_and_sniper')).toEqual(['dash_and_sniper']);
      expect(env.store.has(TRAINING_PROGRESS_STORAGE_KEY)).toBe(false);
      // 标签 B 清档时清档纪元写入也抛异常 -> 必须明确报告失败而非伪装成功
      vi.resetModules();
      const tabB = await import('../../storage/tacticalArchiveStore');
      const failed = tabB.clearCompletedDrills();
      expect(failed.ok).toBe(false);
      expect(failed.warning).toBeTruthy();
      expect(env.store.has(TRAINING_CLEAR_EPOCH_STORAGE_KEY)).toBe(false);
      // 恢复写盘能力后重试清档 -> 成功落盘结构化清档纪元，且标签 A 不再复活 DRILL-02
      env.setThrowSet(false);
      const succeeded = tabB.clearCompletedDrills();
      expect(succeeded.ok).toBe(true);
      const epoch = parseClearEpoch(env.store.get(TRAINING_CLEAR_EPOCH_STORAGE_KEY) ?? null);
      expect(epoch?.version).toBe(1);
      expect(markDrillCompleted('barrel_and_truck')).toEqual(['barrel_and_truck']);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual(['barrel_and_truck']);
      env.restore();
      restoreEnv = null;
    }

    // 4) P2-R5-02 路径 A：磁盘已有历史清档纪元与 DRILL-01，新标签首读失败后完成 DRILL-02，读恢复（无新清档）绝不误删 DRILL-02
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      });
      restoreEnv = env.restore;
      const oldClearedAt = Date.now() - 60_000;
      env.store.set(
        TRAINING_CLEAR_EPOCH_STORAGE_KEY,
        JSON.stringify({ version: 1, clearedAt: oldClearedAt, token: 'historical-v1' }),
      );
      env.store.set(TRAINING_PROGRESS_STORAGE_KEY, JSON.stringify(['gates_and_gold']));
      // 模拟全新标签页首读失败
      resetCompletedDrillsMemoryForTests();
      env.setThrowGet(true);
      expect(markDrillCompleted('dash_and_sniper')).toEqual(['dash_and_sniper']);
      // 读能力恢复且期间无新清档 -> DRILL-02 与磁盘 DRILL-01 必须完整保留
      env.setThrowGet(false);
      expect(loadCompletedDrills()).toEqual(['gates_and_gold', 'dash_and_sniper']);
      // 再次验证：若确实在盲写之后发生新清档（clearedAt > createdAt），则首读恢复时正确淘汰旧盲写增量
      resetCompletedDrillsMemoryForTests();
      env.setThrowGet(true);
      markDrillCompleted('barrel_and_truck');
      env.store.set(
        TRAINING_CLEAR_EPOCH_STORAGE_KEY,
        JSON.stringify({ version: 2, clearedAt: Date.now() + 500, token: 'newer-v2' }),
      );
      env.store.delete(TRAINING_PROGRESS_STORAGE_KEY);
      env.setThrowGet(false);
      expect(loadCompletedDrills()).toEqual([]);
      env.restore();
      restoreEnv = null;
    }

    // 5) P2-R5-02 路径 B：标签 B 清档写入新纪元，标签 A 先主动读到新纪元并完成 DRILL-02（写盘失败），迟到的同版本 storage 事件绝不误删 DRILL-02
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      });
      restoreEnv = env.restore;
      expect(markDrillCompleted('gates_and_gold')).toEqual(['gates_and_gold']);

      vi.resetModules();
      const tabB = await import('../../storage/tacticalArchiveStore');
      expect(tabB.clearCompletedDrills().ok).toBe(true);
      const v1Raw = env.store.get(TRAINING_CLEAR_EPOCH_STORAGE_KEY)!;
      expect(parseClearEpoch(v1Raw)?.version).toBe(1);

      // 标签 A 在 storage 事件送达前先读到 v1，随后完成 DRILL-02 但遇配额写入失败（留在内存）
      expect(loadCompletedDrills()).toEqual([]);
      env.setThrowSet(true);
      expect(markDrillCompleted('dash_and_sniper')).toEqual(['dash_and_sniper']);

      // 迟到的进度删键事件与同版本 v1 纪元事件先后到达 -> 均必须幂等保留清档后新增的 DRILL-02
      expect(syncCompletedDrillsFromStorageEvent(null, TRAINING_PROGRESS_STORAGE_KEY)).toEqual(['dash_and_sniper']);
      expect(syncCompletedDrillsFromStorageEvent(v1Raw, TRAINING_CLEAR_EPOCH_STORAGE_KEY)).toEqual(['dash_and_sniper']);

      // 恢复写盘并完成 DRILL-03 -> 清档前的 DRILL-01 不复活，清档后的 DRILL-02 与 DRILL-03 完整落盘
      env.setThrowSet(false);
      expect(markDrillCompleted('barrel_and_truck')).toEqual(['dash_and_sniper', 'barrel_and_truck']);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual(['dash_and_sniper', 'barrel_and_truck']);
      env.restore();
      restoreEnv = null;
    }

    // 6) P2-R5-03：跨标签独占锁串行化并发完课与清档，杜绝旧徽标复活与并发丢写
    {
      const env = installMockMobileEnv({
        ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      });
      restoreEnv = env.restore;
      const sharedLock = createMemoryStorageLockProvider();

      // 6a) 并发：标签 A 完课 DRILL-02 与标签 B 清档共享同一把跨页排他锁
      // 先在磁盘写入旧记录 DRILL-01
      await markDrillCompletedLocked('gates_and_gold', sharedLock);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual(['gates_and_gold']);

      vi.resetModules();
      const tabB = await import('../../storage/tacticalArchiveStore');

      // 锁顺序：先占锁模拟 B 清档在前、A 完课在后，确认 A 在进入临界区时重读最新纪元且绝不复活 DRILL-01
      let releaseGate!: () => void;
      const gatePromise = new Promise<void>((resolve) => {
        releaseGate = resolve;
      });
      const holdLock = sharedLock.request(() => gatePromise);
      const clearTask = tabB.clearCompletedDrillsLocked(sharedLock);
      const completeTask = markDrillCompletedLocked('dash_and_sniper', sharedLock);
      releaseGate();
      await holdLock;
      const [clearRes, completeRes] = await Promise.all([clearTask, completeTask]);
      expect(clearRes.ok).toBe(true);
      expect(completeRes.persisted).toBe(true);
      expect(completeRes.drills).toEqual(['dash_and_sniper']);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual(['dash_and_sniper']);

      // 6b) 并发双标签各自完课 DRILL-03 与 DRILL-04 -> 串行合并，零丢写
      const [resA, resB] = await Promise.all([
        markDrillCompletedLocked('barrel_and_truck', sharedLock),
        tabB.markDrillCompletedLocked('shield_and_healer', sharedLock),
      ]);
      expect(resA.persisted).toBe(true);
      expect(resB.persisted).toBe(true);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual([
        'dash_and_sniper',
        'barrel_and_truck',
        'shield_and_healer',
      ]);

      // 6c) 锁被拒绝时绝不无锁覆盖磁盘，降级暂存内存并诚实汇报 persisted:false / ok:false
      const rejectedLock = {
        request: () => Promise.reject(new DOMException('blocked', 'SecurityError')),
      };
      const rejectedMark = await markDrillCompletedLocked('weapons_and_crates', rejectedLock);
      expect(rejectedMark.persisted).toBe(false);
      expect(rejectedMark.warning).toBeTruthy();
      expect(rejectedMark.drills).toEqual([
        'dash_and_sniper',
        'barrel_and_truck',
        'shield_and_healer',
        'weapons_and_crates',
      ]);
      expect(JSON.parse(env.store.get(TRAINING_PROGRESS_STORAGE_KEY)!)).toEqual([
        'dash_and_sniper',
        'barrel_and_truck',
        'shield_and_healer',
      ]);
      const rejectedClear = await tabB.clearCompletedDrillsLocked(rejectedLock);
      expect(rejectedClear.ok).toBe(false);
      expect(rejectedClear.warning).toBeTruthy();
      const finalClear = await clearCompletedDrillsLocked(sharedLock);
      expect(finalClear.ok).toBe(true);
      expect(loadCompletedDrills()).toEqual([]);

      env.restore();
      restoreEnv = null;
    }
  });
});
