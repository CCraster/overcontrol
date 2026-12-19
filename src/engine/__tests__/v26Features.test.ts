import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createDefaultRunConfig,
  DAILY_CHALLENGE_VERSION,
  getWeaponDisplayName,
  MECHANIC_COUNTER_RULES,
  OMNI_RING_ANGLE_MULT,
} from '../../content/campaign';
import {
  TACTICAL_ARCHIVE_ENTRIES,
  TRAINING_DRILLS,
  TRAINING_DRILL_MAP,
  type TrainingDrillId,
} from '../../content/tacticalArchive';
import {
  applyDefeatScrapPersistence,
  applyStageClearPersistence,
  computeRunScrapReward,
  createDefaultCampaignSaveV2,
  createMemoryStorageLockProvider,
} from '../../storage/saveStore';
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
import {
  M1CoreSimulation,
  getBossHudDirective,
  getMechanicExposedMultiplier,
  type M1Enemy,
  type M1Projectile,
  type M1Prop,
  type M1SpecialEnemyRole,
} from '../m1Prototype';
import { evaluateActSpeciesHit } from '../enemies/actEnemies';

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

      // 易伤窗口内精确校验各角色专属高倍率（1.70x–1.90x）且不再锁血
      const expectedMult = getMechanicExposedMultiplier(tc.role);
      const exposedHit = f.damageAgainstEnemy(target, 100, 'cyan', undefined, 'projectile');
      expect(exposedHit.exposed, `${tc.role} exposed`).toBe(true);
      expect(exposedHit.hpFloor, `${tc.role} 触发后解除锁血`).toBeUndefined();
      expect(exposedHit.amount, `${tc.role} ${expectedMult}x 易伤`).toBeCloseTo(100 * expectedMult, 2);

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
    expect(truck.maxHp).toBeGreaterThanOrEqual(1580);
    expect(truck.truckState).toBe('approach');

    // 1) 普通弹道压至 45% 下限（Math.ceil(truck.maxHp * 0.45)）
    const expectedFloor = Math.ceil(truck.maxHp * 0.45);
    f.damageEnemy(truck, 5000, false, false, 'cyan', undefined, undefined, 'projectile');
    expect(truck.hp).toBe(expectedFloor);
    expect(truck.dead).toBe(false);

    // 2) 导弹溅射同样受锁血限制，不能绕过
    f.damageEnemy(truck, 5000, false, false, undefined, undefined, undefined, 'missile_splash');
    expect(truck.hp).toBe(expectedFloor);

    // 3) 真实橙核爆炸在冲锋前即可穿透重甲与锁血（711 - 290 = 421）
    const barrel = f.spawnProp('fuel_barrel', 0, -34, 50);
    f.triggerBarrelExplosion(barrel);
    expect(truck.hp).toBe(expectedFloor - 290);

    // 4) 再命中一发基础伤害 1 的普通子弹，严禁回弹到 45% 锁血下限，且事件伤害记为真实扣血 0
    f.pendingEvents.length = 0;
    f.damageEnemy(truck, 1, false, false, 'cyan', undefined, undefined, 'projectile');
    expect(truck.hp).toBe(expectedFloor - 290);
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
      expect(500 - e2!.hp).toBeCloseTo(100 * 0.68 * getMechanicExposedMultiplier('healer_bot'), 1);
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
      expect(500 - e1!.hp).toBeCloseTo(100 * getMechanicExposedMultiplier('healer_bot'), 1);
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

  it('精确校验全部 34 词条：19 条精准 HD-2D 资产（两帧图集 cols=2）+ 15 条专属矢量插画，0 错配 0 占位', () => {
    const publicRoot = join(process.cwd(), 'public');
    expect(TACTICAL_ARCHIVE_ENTRIES).toHaveLength(34);
    expect(TRAINING_DRILLS).toHaveLength(18);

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
    expect(hd2dCount).toBe(19);
    expect(svgCount).toBe(15);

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
    expect(htmlBestiary).toContain(`敌情与机制图鉴（${TACTICAL_ARCHIVE_ENTRIES.length}）`);
    expect(htmlBestiary).toContain('主脑 Boss (4)');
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
    expect(htmlDrills).toContain('DRILL-17');
    expect(htmlDrills).toContain('DRILL-18');
    expect(htmlDrills).toContain(`全部 ${TRAINING_DRILLS.length} 课`);
    expect(htmlDrills).toContain('关底 Boss (4)');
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

    // DRILL-18：左切引爆双联链式油桶充满越权能量，主动上滑触发爆发并击穿 401 狙击机/高抗红门
    {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 1));
      sim.startTrainingDrill('overcontrol_burst_drill');
      for (let i = 0; i < 600; i++) {
        const s = sim.getSnapshot();
        sim.setTargetX(-1.6);
        if (s.overcontrolReady) sim.triggerOvercontrolBurst();
        if (sim.step(1 / 60).snapshot.trainingDrill?.completed) break;
      }
      expect(sim.getSnapshot().trainingDrill?.completed, 'DRILL-18').toBe(true);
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

    // 校验 CSS 模态层级严格压过调度中枢(30)/暂停(28)、高对比深墨标题、美漫关闭按钮与固定顶栏内部滚动
    const css = readFileSync(join(process.cwd(), 'src', 'v2', 'v2Styles.css'), 'utf8');
    expect(css).toMatch(/\.v2-archive-overlay,\s*\.v2-install-overlay\s*\{[^}]*z-index:\s*44/);
    expect(css).toMatch(/\.v2-install-modal \.v2-result-title[\s\S]*?color:\s*#111822/);
    expect(css).toMatch(/\.v2-drill-hud\s*\{[^}]*position:\s*relative/);
    expect(css).toMatch(/\.v2-settings-x\s*\{[^}]*border:\s*2\.5px solid #090c12[^}]*box-shadow:\s*3px 3px 0 #090c12/);
    expect(css).toMatch(/\.v2-settings-panel\s*\{[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/\.v2-settings-scroll\s*\{[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/\.v2-install-modal\s*\{[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/\.v2-install-scroll\s*\{[^}]*overflow-y:\s*auto/);
    // 校验首页文案动态绑定课程总数、设置面板使用固定顶栏 + 内部滚动，且首页全屏按钮统一为「全屏」
    const homeTsx = readFileSync(join(process.cwd(), 'src', 'v2', 'HomeAndStoryShell.tsx'), 'utf8');
    expect(homeTsx).toContain('TRAINING_DRILLS.length');
    expect(homeTsx).not.toContain('10 课演练');
    expect(homeTsx).toContain('v2-settings-scroll');
    const viewTsx = readFileSync(join(process.cwd(), 'src', 'v2', 'V2FirstSceneView.tsx'), 'utf8');
    expect(viewTsx).not.toContain("'加桌面'");
    // 校验包版本已升级至 2.8.2
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version: string };
    expect(pkg.version).toBe('2.8.2');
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

describe('v2.7.0 硬核反制、高压协议、暗色首页与 OMNI Ω 第四阶段全链路回归', () => {
  it('首页底部四键已统一为深海工业暗底 + 顶边功能色条，且提供高压协议切换条', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'v2', 'v2Styles.css'), 'utf8');
    expect(css).toMatch(/\.v2-home-sec-btn\s*\{[^}]*linear-gradient\(180deg,\s*rgba\(22,\s*34,\s*52/);
    expect(css).not.toMatch(/\.v2-home-sec-btn\.is-workshop\.has-badge\s*\{[^}]*#fff4cc/);
    expect(css).toContain('.v2-home-intensity-strip');
    expect(css).toContain('.v2-boss-bar.is-omega');
    expect(css).toContain('.v2-cine-overlay.is-omega');

    const publicRoot = join(process.cwd(), 'public');
    expect(existsSync(join(publicRoot, 'assets/hd2d/boss_volt02_dynamo_p3.webp'))).toBe(true);
    expect(existsSync(join(publicRoot, 'assets/hd2d/boss_omni99_omega_p4.webp'))).toBe(true);
  });

  it('高压协议（overclock）带来独立倍率提升与 +30% 零件加成，且每日异常严格排除', () => {
    const stdReward = computeRunScrapReward({
      victory: true,
      rank: 'A',
      progress: 1,
      kills: 40,
      mode: 'campaign',
      combatIntensity: 'standard',
    });
    const ocReward = computeRunScrapReward({
      victory: true,
      rank: 'A',
      progress: 1,
      kills: 40,
      mode: 'campaign',
      combatIntensity: 'overclock',
    });
    expect(ocReward).toBe(Math.round(stdReward * 1.3));

    const dailyStd = computeRunScrapReward({
      victory: true,
      rank: 'A',
      progress: 1,
      kills: 40,
      mode: 'daily_breach',
      combatIntensity: 'standard',
    });
    const dailyOc = computeRunScrapReward({
      victory: true,
      rank: 'A',
      progress: 1,
      kills: 40,
      mode: 'daily_breach',
      combatIntensity: 'overclock',
    });
    expect(dailyOc).toBe(dailyStd);

    const save = createDefaultCampaignSaveV2();
    expect(save.selectedCombatIntensity).toBe('standard');
    const clearOc = applyStageClearPersistence(
      save,
      {
        runId: 'oc-clear-1',
        stageId: '1-1',
        squadId: 'engineers',
        rank: 'A',
        score: 18000,
        elapsedSec: 88,
        kills: 40,
        ascensionLevel: 0,
        mode: 'campaign',
        debugTainted: false,
        combatIntensity: 'overclock',
      },
      () => true,
    );
    const clearStd = applyStageClearPersistence(
      save,
      {
        runId: 'std-clear-1',
        stageId: '1-1',
        squadId: 'engineers',
        rank: 'A',
        score: 18000,
        elapsedSec: 88,
        kills: 40,
        ascensionLevel: 0,
        mode: 'campaign',
        debugTainted: false,
        combatIntensity: 'standard',
      },
      () => true,
    );
    expect(clearOc.earnedScrap).toBeGreaterThan(clearStd.earnedScrap);

    const defeatStd = applyDefeatScrapPersistence(
      save,
      {
        runId: 'std-defeat-1',
        progress: 0.7,
        kills: 20,
        mode: 'campaign',
        combatIntensity: 'standard',
      },
      () => true,
    );
    const defeatOc = applyDefeatScrapPersistence(
      save,
      {
        runId: 'oc-defeat-1',
        progress: 0.7,
        kills: 20,
        mode: 'campaign',
        combatIntensity: 'overclock',
      },
      () => true,
    );
    expect(defeatOc.earnedScrap).toBe(Math.round(defeatStd.earnedScrap * 1.3));

    // 高压协议下敌兵血量严格提升 +28%、首领血量 +25%、来袭战损 +30%（至少 +1）
    const simStd = new M1CoreSimulation({ ...createDefaultRunConfig('1-3', 'engineers', 7701), combatIntensity: 'standard' });
    const simOc = new M1CoreSimulation({ ...createDefaultRunConfig('1-3', 'engineers', 7701), combatIntensity: 'overclock' });
    simStd.startRun();
    simOc.startRun();
    const fStd = simStd as unknown as {
      enemies: M1Enemy[];
      spawnSpecialEnemy: (r: M1SpecialEnemyRole, lane: 0 | 1, z: number) => void;
      damageSquad: (lost: number, x: number, z: number, cause: string, id: number) => void;
    };
    const fOc = simOc as unknown as typeof fStd;
    fStd.enemies.length = 0;
    fOc.enemies.length = 0;
    fStd.spawnSpecialEnemy('cargo_truck', 0, -30);
    fOc.spawnSpecialEnemy('cargo_truck', 0, -30);
    expect(Math.abs(fOc.enemies[0]!.maxHp - Math.round(fStd.enemies[0]!.maxHp * 1.28))).toBeLessThanOrEqual(1);

    const stdBefore = simStd.getSnapshot().troopCount;
    const ocBefore = simOc.getSnapshot().troopCount;
    fStd.damageSquad(2, 0, 1.45, 'enemy_swarm', 101);
    fOc.damageSquad(2, 0, 1.45, 'enemy_swarm', 101);
    expect(ocBefore - simOc.getSnapshot().troopCount).toBe(3);
    expect(stdBefore - simStd.getSnapshot().troopCount).toBe(2);
  });

  it('方案 B 硬核克制反差：硬打非克制大幅减伤，触发正确反制大幅增伤（含 200 维修强奶与棱镜 0.22x 折射）', () => {
    const { f } = setupIsolated('3-2');
    f.spawnSpecialEnemy('prism_weaver', 0, -28);
    const real = f.enemies.find((e) => e.role === 'prism_weaver' && !e.isHoloDecoy)!;
    const decoy = f.enemies.find((e) => e.role === 'prism_weaver' && e.isHoloDecoy)!;
    expect(decoy.maxHp).toBeGreaterThanOrEqual(195);

    const beforeBreak = f.damageAgainstEnemy(real, 100, 'cyan', undefined, 'projectile');
    expect(beforeBreak.amount).toBeCloseTo(22, 1);

    // 击碎幻影后立刻开启 1.90x 破幻易伤
    f.damageEnemy(decoy, 5000, false, false, 'cyan', undefined, undefined, 'projectile');
    expect(decoy.dead).toBe(true);
    const afterBreak = f.damageAgainstEnemy(real, 100, 'cyan', undefined, 'projectile');
    expect(afterBreak.exposed).toBe(true);
    expect(afterBreak.amount).toBeCloseTo(190, 1);

    // 分幕物种硬核反差校验
    const seraph: M1Enemy = {
      ...real,
      species: 'sanctuary_seraph',
      phaseCloakActive: true,
    };
    const plainProj = { weaponId: 'rivet_rifle', kind: 'cyan', source: 'player', x: 0, originX: 0 } as M1Projectile;
    const sonicProj = { weaponId: 'sonic_cannon', kind: 'wave', source: 'player', x: 0, originX: 0 } as M1Projectile;
    expect(evaluateActSpeciesHit(seraph, plainProj, 0, false).multiplier).toBeCloseTo(0.46, 2);
    const shatter = evaluateActSpeciesHit(seraph, sonicProj, 0, false);
    expect(shatter.multiplier).toBeCloseTo(1.68, 2);
    expect(shatter.shatteredEffect).toBe('mirage_shatter');

    // 分幕物种全覆盖：hydro_skimmer / coil_sentinel 正面电弧 / order_aegis 绕侧不与通用 2.25x 叠乘
    const hydro: M1Enemy = { ...real, role: 'drone', species: 'hydro_skimmer' };
    expect(evaluateActSpeciesHit(hydro, plainProj, 0, false).multiplier).toBeCloseTo(0.78, 2);
    const arcProj = { weaponId: 'arc_coil', kind: 'cyan', source: 'player', x: 0, originX: 0 } as M1Projectile;
    expect(evaluateActSpeciesHit(hydro, arcProj, 0, false).multiplier).toBeCloseTo(1.62, 2);

    const aegis: M1Enemy = { ...real, role: 'shieldbot', species: 'order_aegis', shieldActive: true, shieldLane: 1, x: 1.6 };
    const flankProj = { weaponId: 'rivet_rifle', kind: 'cyan', source: 'player', x: 1.6, originX: -1.6 } as M1Projectile;
    const aegisHit = evaluateActSpeciesHit(aegis, flankProj, -1.6, false);
    expect(aegisHit.multiplier).toBeCloseTo(2.25, 2);
    expect(aegisHit.replacesFlankMult).toBe(true);
  });

  it('3-3 OMNI Ω 第四阶段全周期：双拍裁决、奇点过载锚瘫痪 1.85x 破核、半血二档狂暴与击杀胜利', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'couriers', 330777));
    sim.jumpToDebugPhase('encounter_p4', 330777);
    let snap = sim.getSnapshot();
    expect(snap.boss?.bossKind).toBe('omni99');
    expect(snap.boss?.phase).toBe(4);
    expect(snap.boss?.omniOmega?.enraged).toBe(false);

    // 常态 0.42x 奇点护幕下直接硬打伤害明显偏低
    const f = sim as unknown as {
      boss: NonNullable<typeof snap.boss>;
      playerX: number;
      targetX: number;
      props: M1Prop[];
      spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number) => M1Prop;
      triggerBarrelExplosion: (
        prop: M1Prop,
        byFriendlyFire?: boolean,
        triggerSource?: 'player' | 'turret' | 'auto' | 'collision',
        suppressGenericCallout?: boolean,
        shotOriginX?: number,
      ) => void;
    };
    const hpBeforeShielded = f.boss.hp;
    sim.setTargetX(0);
    for (let i = 0; i < 36; i += 1) sim.step(1 / 60);
    const shieldedDmg = hpBeforeShielded - f.boss.hp;
    expect(shieldedDmg).toBeGreaterThan(0);

    // 停在中线 x=0 无法借过载锚瘫痪 OMNI Ω（P1-01 防停手白赢）
    const centerAnchor = f.spawnProp('fuel_barrel', 1, -14, 100);
    centerAnchor.omegaAnchorCycle = f.boss.omniOmega!.cycle;
    centerAnchor.omegaAnchorSafeLane = 1;
    f.playerX = f.targetX = 0;
    f.triggerBarrelExplosion(centerAnchor, false, 'player', false, 0);
    expect(sim.getSnapshot().boss?.stunTimer).toBe(0);

    // 主动切至安全侧引爆本轮奇点过载锚 -> 瘫痪 2.4s + 开启 1.85x 核心破防，同时间窗口输出飙升
    f.boss.omniOmega!.judgment = {
      lane: 0,
      beat: 0,
      progress: 0.4,
      phase: 'charging',
      burstFlash: 0,
      followupDelay: 0,
      hitAnyBeat: false,
      chargeDuration: 0.96,
      remainingSec: 0.58,
    };
    const anchor = f.spawnProp('fuel_barrel', 1, -14, 100);
    anchor.omegaAnchorCycle = f.boss.omniOmega!.cycle;
    anchor.omegaAnchorSafeLane = 1;
    f.playerX = f.targetX = 1.65;
    anchor.hp = 0;
    f.triggerBarrelExplosion(anchor, false, 'player', false, 1.65);
    snap = sim.getSnapshot();
    expect(snap.boss?.stunTimer).toBeGreaterThan(2.0);
    expect(snap.boss?.omniOmega?.exposedTimer).toBeGreaterThan(2.2);
    expect(snap.boss?.omniOmega?.anchorsBroken).toBe(1);

    const hpBeforeExposed = f.boss.hp;
    for (let i = 0; i < 36; i += 1) sim.step(1 / 60);
    const exposedDmg = hpBeforeExposed - f.boss.hp;
    expect(exposedDmg).toBeGreaterThan(shieldedDmg * 2.5);

    // P2-05：残血 0.4 时再引爆锚绝不反向回血至 1
    f.boss.omniOmega!.hp = 0.4;
    f.boss.hp = 0.4;
    f.boss.stunTimer = 0;
    f.boss.omniOmega!.judgment = {
      lane: 0,
      beat: 0,
      progress: 0.4,
      phase: 'charging',
      burstFlash: 0,
      followupDelay: 0,
      hitAnyBeat: false,
      chargeDuration: 0.96,
      remainingSec: 0.58,
    };
    const lowAnchor = f.spawnProp('fuel_barrel', 1, -14, 100);
    lowAnchor.omegaAnchorCycle = f.boss.omniOmega!.cycle;
    lowAnchor.omegaAnchorSafeLane = 1;
    lowAnchor.hp = 0;
    f.triggerBarrelExplosion(lowAnchor, false, 'player', false, 1.65);
    expect(f.boss.omniOmega!.hp).toBeCloseTo(0.4, 5);

    // 压入 50% 血线以下触发真狂暴二档（enraged=true + phaseTransitionFlash）
    f.boss.omniOmega!.hp = Math.round(f.boss.omniOmega!.maxHp * 0.45);
    f.boss.hp = f.boss.omniOmega!.hp;
    f.boss.stunTimer = 0;
    (sim as unknown as { hitstopTimer: number }).hitstopTimer = 0;
    sim.step(1 / 60);
    expect(sim.getSnapshot().boss?.omniOmega?.enraged).toBe(true);

    // 击杀 OMNI Ω 进入 liberating -> victory
    f.boss.omniOmega!.hp = 1;
    f.boss.hp = 1;
    f.boss.omniOmega!.exposedTimer = 2.0;
    sim.setTargetX(0);
    let sawVictory = false;
    for (let i = 0; i < 320 && !sawVictory; i += 1) {
      const res = sim.step(1 / 60);
      if (res.events.some((e) => e.type === 'victory')) sawVictory = true;
    }
    expect(sawVictory).toBe(true);
    expect(sim.getSnapshot().status).toBe('victory');
  });

  it('DRILL-17（OMNI Ω 奇点暴走演练）：120 秒挂机与单次站危险侧均绝不通关，仅安全侧破锚 + 1.85x 核心伤害可完课且无正式剧情语音', () => {
    // 1) 负向反作弊：挂机 120 秒绝不能完成任意目标，且不播放正式开场/结局语音（P2-03）
    const afk = new M1CoreSimulation(createDefaultRunConfig('3-3', 'couriers', 17));
    afk.startTrainingDrill('boss_act3_omni_omega');
    const drillVoices: string[] = [];
    for (let i = 0; i < 120 * 10; i += 1) {
      const r = afk.step(0.1);
      for (const ev of r.events) if (ev.type === 'voice') drillVoices.push(ev.lineId);
    }
    const afkDrill = afk.getSnapshot().trainingDrill!;
    expect(afkDrill.completed).toBe(false);
    expect(afkDrill.objectives.some((o) => o.done)).toBe(false);
    expect(drillVoices).not.toContain('omni99_intro_3_3');
    expect(drillVoices).not.toContain('omni99_boss_entry');
    expect(drillVoices).not.toContain('omni99_epilogue');

    // 2) 负向反作弊（P1-07）：开局仅向右滑一次并停手，危险道与站位重合不得自动完课
    const rightAfk = new M1CoreSimulation(createDefaultRunConfig('3-3', 'couriers', 17));
    rightAfk.startTrainingDrill('boss_act3_omni_omega');
    rightAfk.setTargetX(1.68, 0);
    for (let i = 0; i < 60 * 10; i += 1) {
      rightAfk.step(1 / 60);
    }
    expect(rightAfk.getSnapshot().trainingDrill?.completed).toBe(false);
    expect(rightAfk.getSnapshot().trainingDrill?.objectives[0]?.done).toBe(false);

    // 3) 正向实操：等真实裁决投放安全侧奇点锚，主动切到安全侧击爆破锚并在 1.85x 窗口集火完课
    const play = new M1CoreSimulation(createDefaultRunConfig('3-3', 'couriers', 17));
    play.startTrainingDrill('boss_act3_omni_omega');
    const playVoices: string[] = [];
    for (let i = 0; i < 60 * 18; i += 1) {
      const s = play.getSnapshot();
      if (s.trainingDrill?.completed) break;
      const anchor = s.props.find((p) => !p.destroyed && p.kind === 'fuel_barrel' && p.omegaAnchorSafeLane !== undefined);
      if (s.boss?.stunTimer && s.boss.stunTimer > 0) {
        play.setTargetX(0);
      } else if (anchor) {
        play.setTargetX(anchor.x);
      } else if (s.boss?.omniOmega?.judgment?.phase === 'charging') {
        play.setTargetX(s.boss.omniOmega.judgment.lane === 0 ? 1.76 : -1.76);
      }
      const res = play.step(1 / 60);
      for (const ev of res.events) if (ev.type === 'voice') playVoices.push(ev.lineId);
    }
    expect(play.getSnapshot().trainingDrill?.completed).toBe(true);

    // 4) 演练内击杀 OMNI Ω 不进入 victory 死锁、自动重生新实例、且不播正式结局 omni99_epilogue
    const firstId = play.getSnapshot().boss?.bossInstanceId;
    const fPlay = play as unknown as { boss: { hp: number; omniOmega?: { hp: number; exposedTimer: number } | null } };
    fPlay.boss.hp = 1;
    if (fPlay.boss.omniOmega) {
      fPlay.boss.omniOmega.hp = 1;
      fPlay.boss.omniOmega.exposedTimer = 2;
    }
    play.setTargetX(0);
    for (let i = 0; i < 260; i += 1) {
      const res = play.step(1 / 60);
      for (const ev of res.events) if (ev.type === 'voice') playVoices.push(ev.lineId);
    }
    expect(play.getSnapshot().status).toBe('playing');
    expect(play.getSnapshot().boss?.bossInstanceId).not.toBe(firstId);
    expect(playVoices).not.toContain('omni99_epilogue');
    expect(playVoices).not.toContain('omni99_boss_entry');
    expect(playVoices).not.toContain('omni99_intro_3_3');
  });

  it('Codex R1 全量回归：P4 拉闸停手不白赢、高压急停致死保护、P4 同帧互杀隔离、导弹独立溅射、双拍有效滑步、单调进度与高压部件强化', () => {
    // 1) P1-02：高压协议下剩余 6 兵 + 1 次急停撞 5 伤集装箱（实际 7 伤致死）必须触发急停保底 3 兵且记录 requestedLoss=7
    const ocSim = new M1CoreSimulation({
      ...createDefaultRunConfig('1-1', 'engineers', 7701),
      combatIntensity: 'overclock',
    });
    ocSim.startRun();
    const fOc = ocSim as unknown as {
      troopCount: number;
      aegisCharges: number;
      estopCharges: number;
      invulnTimer: number;
      damageSquad: (loss: number, x: number, z: number, cause: 'container_block', id: number) => void;
    };
    fOc.troopCount = 6;
    fOc.aegisCharges = 0;
    fOc.estopCharges = 1;
    fOc.invulnTimer = 0;
    fOc.damageSquad(5, 0, 0, 'container_block', 99);
    expect(ocSim.getSnapshot().status).toBe('playing');
    expect(ocSim.getSnapshot().troopCount).toBe(3);
    expect(ocSim.getSnapshot().estopCharges).toBe(0);
    expect(ocSim.getDamageRecords().at(-1)?.requestedLoss).toBe(7);

    // 2) P1-03：P4 同帧互杀（裁决致死 + 在途子弹命中 1 HP 核心）必须只触发战败，绝不同时进入解放或播 omni99_epilogue
    const mkSim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 7702));
    mkSim.jumpToBossPhase4(7702);
    const fMk = mkSim as unknown as {
      troopCount: number;
      aegisCharges: number;
      invulnTimer: number;
      dashShieldTimer: number;
      hitstopTimer: number;
      playerX: number;
      targetX: number;
      boss: NonNullable<ReturnType<M1CoreSimulation['getSnapshot']>['boss']>;
      projectiles: M1Projectile[];
    };
    fMk.troopCount = 1;
    fMk.aegisCharges = 0;
    fMk.invulnTimer = 0;
    fMk.dashShieldTimer = 0;
    fMk.hitstopTimer = 0;
    fMk.playerX = fMk.targetX = -1.6;
    fMk.boss.hp = 1;
    fMk.boss.omniOmega!.hp = 1;
    fMk.boss.omniOmega!.exposedTimer = 2;
    fMk.boss.omniOmega!.judgment = {
      lane: 0,
      beat: 0,
      progress: 0.999,
      phase: 'charging',
      burstFlash: 0,
      followupDelay: 0,
      hitAnyBeat: false,
      chargeDuration: 0.96,
      remainingSec: 0.001,
    };
    fMk.projectiles.push({
      id: 99999,
      x: 0,
      y: 1,
      z: fMk.boss.z + 0.2,
      originX: -1.6,
      vx: 0,
      vz: -30,
      damage: 500,
      kind: 'cyan',
      source: 'player',
      pierceLeft: 0,
      life: 0.5,
      weaponId: 'rivet_rifle',
    });
    const mkRes = mkSim.step(1 / 60);
    expect(mkRes.snapshot.status).toBe('defeat');
    expect(mkRes.snapshot.boss?.phase).toBe(4);
    expect(mkRes.events.some((e) => e.type === 'defeat')).toBe(true);
    expect(mkRes.events.some((e) => e.type === 'liberation')).toBe(false);
    expect(mkRes.events.some((e) => e.type === 'voice' && e.lineId === 'omni99_epilogue')).toBe(false);

    // 3) P1-04：getTroopDpsScale() 明确断言 6 兵 1.0x 与高兵力封顶 2.28x（v2.8.0 +128% 额外上限）
    const dpsSim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 7703));
    const fDps = dpsSim as unknown as { troopCount: number; getTroopDpsScale: () => number };
    fDps.troopCount = 6;
    expect(fDps.getTroopDpsScale()).toBeCloseTo(1.0, 5);
    fDps.troopCount = 99;
    expect(fDps.getTroopDpsScale()).toBeCloseTo(2.28, 5);

    // 4) P1-06：导弹溅射严格按原始基础伤害 0.58x 与溅射目标自身倍率独立结算，绝不继承主目标侧击/物种倍率
    const spSim = new M1CoreSimulation(createDefaultRunConfig('3-2', 'engineers', 7704));
    spSim.startRun();
    const fSp = spSim as unknown as {
      beatsFired: boolean[];
      enemies: M1Enemy[];
      projectiles: M1Projectile[];
      fireCooldown: number;
      playerX: number;
      targetX: number;
      spawnSpecialEnemy: (role: M1SpecialEnemyRole, lane: 0 | 1, z: number, hp?: number) => void;
    };
    fSp.beatsFired.fill(true);
    fSp.enemies = [];
    fSp.projectiles = [];
    fSp.fireCooldown = 100;
    fSp.playerX = fSp.targetX = -1.6;
    fSp.spawnSpecialEnemy('shieldbot', 1, -15, 500);
    fSp.spawnSpecialEnemy('drone', 1, -16, 500);
    const [primaryAegis, bystander] = fSp.enemies;
    primaryAegis!.species = 'order_aegis';
    primaryAegis!.shieldActive = true;
    primaryAegis!.shieldLane = 1;
    bystander!.species = 'spider_404';
    const bystanderHpBefore = bystander!.hp;
    fSp.projectiles.push({
      id: 88888,
      x: primaryAegis!.x,
      y: 1,
      z: primaryAegis!.z + 0.1,
      originX: -1.6,
      vx: 0,
      vz: -20,
      damage: 100,
      kind: 'missile',
      source: 'player',
      pierceLeft: 0,
      life: 0.5,
      weaponId: 'micro_missiles',
    });
    spSim.step(1 / 60);
    expect(bystanderHpBefore - bystander!.hp).toBeCloseTo(58, 1);

    // 5) P1-09 + P1-10：P4 双拍裁决剩余时间由引擎输出、二拍无锚时 HUD 提示「闪避」，完整躲避双拍记为 2 次有效滑步 0 次空滑
    const dSim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'couriers', 7705));
    dSim.jumpToBossPhase4(7705);
    const fD = dSim as unknown as {
      boss: NonNullable<ReturnType<M1CoreSimulation['getSnapshot']>['boss']>;
      playerX: number;
      targetX: number;
      dashCooldown: number;
      purposefulDashes: number;
      emptyDashes: number;
      triggerArcDash: (from: 0 | 1, to: 0 | 1) => void;
    };
    fD.boss.omniOmega!.anchorLane = null;
    fD.boss.omniOmega!.judgment = {
      lane: 0,
      beat: 1,
      progress: 0.4,
      phase: 'charging',
      burstFlash: 0,
      followupDelay: 0,
      hitAnyBeat: false,
      chargeDuration: 0.77,
      remainingSec: 0.462,
    };
    expect(getBossHudDirective(fD.boss)).toBe('奇点反手二拍封左 · 切右闪避!');
    fD.purposefulDashes = 0;
    fD.emptyDashes = 0;
    fD.triggerArcDash(0, 1);
    expect(fD.purposefulDashes).toBe(1);
    expect(fD.emptyDashes).toBe(0);

    // 6) P1-11 + P1-12 + P2-01 + P2-02 + P2-04：单调关卡进度、高压协议牌匾/四环 +25% 血量、档案数值与引擎同源、jumpToBossPhase4 清空旧连闯残留、每日版本升级
    const runSim = new M1CoreSimulation({
      ...createDefaultRunConfig('1-3', 'engineers', 7706),
      mode: 'overcontrol_run',
      carryOver: { coreBuild: 'missile_turrets', relicLevels: { red_estop: 1 }, weaponModules: ['arc_chain_mod'] },
    });
    runSim.startRun();
    runSim.jumpToBossPhase4(7706);
    const p4Snap = runSim.getSnapshot();
    expect(p4Snap.turrets).toHaveLength(0);
    expect(p4Snap.estopCharges).toBe(0);
    expect(p4Snap.weaponModules).toEqual([]);
    expect(p4Snap.progress).toBeGreaterThanOrEqual(0.92);

    // 3-3 拉闸 -> to_phase4 -> P4 进度严格单调递增不倒退
    const monoSim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 7707));
    monoSim.jumpToBossPhase3(7707);
    const beforePullProg = monoSim.getSnapshot().progress;
    monoSim.setTargetX(1.65);
    for (let i = 0; i < 15; i += 1) monoSim.step(0.1);
    monoSim.setTargetX(0);
    for (let i = 0; i < 15; i += 1) monoSim.step(0.1);
    expect(monoSim.setMasterSwitchPull(1, true)).toBe(true);
    let prevProg = beforePullProg;
    for (let i = 0; i < 25; i += 1) {
      const nextProg = monoSim.step(0.1).snapshot.progress;
      expect(nextProg).toBeGreaterThanOrEqual(prevProg - 1e-9);
      prevProg = nextProg;
    }

    // 高压协议 OMNI 假牌匾血量 4375（3500 * 1.25）
    const ocOmni = new M1CoreSimulation({
      ...createDefaultRunConfig('3-3', 'engineers', 7708),
      combatIntensity: 'overclock',
    });
    ocOmni.jumpToBossPhase2(7708);
    expect(ocOmni.getSnapshot().boss?.metaPlaque?.maxHp).toBe(4375);

    // P1-01 实测复现回归：重机甲 + 齐射拉下物理总闸后完全停手在中线 x=0，绝不可靠自动火力击爆过载锚无伤白赢
    const p4Afk = new M1CoreSimulation({
      ...createDefaultRunConfig('3-3', 'engineers', 100001),
      carryOver: { coreBuild: 'heavy_mech_flak', synergyBuild: 'twin_barrages', troops: 78 },
    });
    p4Afk.jumpToBossPhase3(100001);
    const fAfkP4 = p4Afk as unknown as { troopCount: number; coreBuild: string; synergyBuild: string; syncMechPromotion: () => void };
    fAfkP4.troopCount = 78;
    fAfkP4.coreBuild = 'heavy_mech_flak';
    fAfkP4.synergyBuild = 'twin_barrages';
    fAfkP4.syncMechPromotion();
    p4Afk.setTargetX(1.65);
    for (let i = 0; i < 12; i += 1) p4Afk.step(0.1);
    p4Afk.setTargetX(0);
    for (let i = 0; i < 12; i += 1) p4Afk.step(0.1);
    expect(p4Afk.setMasterSwitchPull(1, true)).toBe(true);
    // 拉闸后完全停止任何输入，持续运行至战败或 60 秒
    for (let i = 0; i < 60 * 10 && p4Afk.getSnapshot().status === 'playing'; i += 1) {
      p4Afk.step(0.1);
    }
    const p4AfkEnd = p4Afk.getSnapshot();
    expect(p4AfkEnd.status).not.toBe('victory');
    expect(p4AfkEnd.boss?.omniOmega?.anchorsBroken ?? 0).toBe(0);

    // P1-08 严格核心伤害归因回归：DRILL-17 中杂兵暴击与 1.55x 完美闪避窗口伤害绝不计入破锚爆发进度
    const d17 = new M1CoreSimulation(createDefaultRunConfig('3-3', 'couriers', 17));
    d17.startTrainingDrill('boss_act3_omni_omega');
    const fD17 = d17 as unknown as {
      boss: NonNullable<ReturnType<M1CoreSimulation['getSnapshot']>['boss']>;
      pendingEvents: Array<Record<string, unknown>>;
      trainingDrill: { omegaAnchorAuthorizedBossId: number | null; omegaAnchorAuthorizedWindowId: number; omegaBurstDamage: number } | null;
      advanceTrainingDrill: (dt: number) => void;
    };
    fD17.trainingDrill!.omegaAnchorAuthorizedBossId = fD17.boss.bossInstanceId;
    fD17.trainingDrill!.omegaAnchorAuthorizedWindowId = 1;
    fD17.boss.omniOmega!.breakWindowId = 2;
    fD17.boss.omniOmega!.exposedReason = 'perfect_dodge';
    fD17.boss.omniOmega!.exposedTimer = 1.8;
    // 注入非核心暴击（无 bossInstanceId）+ 完美闪避窗口核心暴击（omegaExposeReason='perfect_dodge'）
    fD17.pendingEvents.push(
      { type: 'hit_enemy', enemyId: 999, x: 0, z: -10, damage: 1800, crit: true, shielded: false },
      {
        type: 'hit_enemy',
        x: 0,
        z: -12,
        damage: 1800,
        crit: true,
        shielded: false,
        bossInstanceId: fD17.boss.bossInstanceId,
        omegaExposeReason: 'perfect_dodge',
        omegaBreakWindowId: 2,
      },
    );
    fD17.advanceTrainingDrill(1 / 60);
    expect(fD17.trainingDrill!.omegaBurstDamage).toBe(0);
    expect(d17.getSnapshot().trainingDrill?.objectives[1]?.done).toBe(false);

    // P2-01 + P2-04：档案数值与引擎唯一事实源一致，每日挑战版本已隔离
    expect(DAILY_CHALLENGE_VERSION).toBe('v2-daily-3');
    expect(
      TACTICAL_ARCHIVE_ENTRIES.find((e) => e.id === 'enemy_cargo_truck')?.armorOrTriggerNote,
    ).toContain(`${MECHANIC_COUNTER_RULES.cargo_truck.preLightMult.toFixed(2)}x`);
    expect(
      TACTICAL_ARCHIVE_ENTRIES.find((e) => e.id === 'boss_omni99')?.counterTips.join(' '),
    ).toContain(`${OMNI_RING_ANGLE_MULT.armor.toFixed(2)}x`);
  });

  it('Codex R2 全量回归：二拍反冲不撞锚白赢、线圈盾卫电弧侧击不叠乘、开箱不吞在途弹丸、链闪尊重分幕物种护甲及 6 项 P2 闭环', () => {
    // 1) R2-P1-01：DRILL-17 首拍停留中线，二拍出现封左提示时反向冲进左危险道，旧锚已清零且绝不撞爆破锚或完课，也不记有效滑步
    const r2Drill = new M1CoreSimulation(createDefaultRunConfig('3-3', 'couriers', 17));
    r2Drill.startTrainingDrill('boss_act3_omni_omega');
    let sawBeat1 = false;
    let sawStunOnBeat1 = false;
    for (let fIdx = 0; fIdx < 240; fIdx += 1) {
      const s = r2Drill.getSnapshot();
      const j = s.boss?.omniOmega?.judgment;
      if (!sawBeat1 && j?.phase === 'charging' && j.beat === 1) {
        sawBeat1 = true;
        // 确认进入二拍时已无残留奇点过载锚
        const staleAnchors = s.props.filter((p) => !p.destroyed && p.omegaAnchorCycle !== undefined);
        expect(staleAnchors).toHaveLength(0);
        expect(s.boss?.omniOmega?.anchorLane).toBeNull();
        // 反向冲进二拍危险道
        r2Drill.setTargetX(j.lane === 0 ? -1.68 : 1.68, fIdx / 60);
      }
      const res = r2Drill.step(1 / 60);
      if (sawBeat1 && res.events.some((e) => e.type === 'barrel_exploded' && e.omegaAnchorStunned)) {
        sawStunOnBeat1 = true;
      }
    }
    expect(sawBeat1).toBe(true);
    expect(sawStunOnBeat1).toBe(false);
    expect(r2Drill.getSnapshot().trainingDrill?.completed).toBe(false);
    expect(r2Drill.getSnapshot().trainingDrill?.objectives[0]?.done).toBe(false);
    expect((r2Drill as unknown as { purposefulDashes: number }).purposefulDashes).toBe(0);

    // 2) R2-P1-02 + R3-P1-02 + R3-P1-03：coil_sentinel 首击正面破盾 215、侧击 225（不叠乘），过载期间连续电弧严格按 1.75x 且不续杯时长；真实 shield_lockdown 种子 100002 下 order_aegis 维持独立 225、coil_sentinel 侧击 260
    const hitHeavyShield = (
      stageId: '2-1' | '3-1',
      seed: number,
      species: 'coil_sentinel' | 'order_aegis',
      originX: number,
      weaponId: 'arc_coil' | 'dual_pulse',
      modules: string[] = [],
      overrideNormalMutator = false,
      extraFollowupArcHits = 0,
    ) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig(stageId, 'engineers', seed));
      sim.startRun();
      const f = sim as unknown as {
        fireCooldown: number;
        mutator: { id: string };
        enemies: Array<Record<string, unknown>>;
        projectiles: Array<Record<string, unknown>>;
        props: unknown[];
        gates: unknown[];
        hitstopTimer: number;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      };
      if (overrideNormalMutator) f.mutator = { id: 'standard_test' };
      f.fireCooldown = 999;
      f.hitstopTimer = 0;
      f.enemies = [];
      f.props = [];
      f.gates = [];
      f.spawnSpecialEnemy('shieldbot', 1, -10, 5000);
      const target = f.enemies[0]!;
      target.species = species;
      target.shieldActive = true;
      target.shieldLane = 1;
      target.shieldVisualYaw = -0.34;
      target.speciesOverloadTimer = 0;
      const hits: number[] = [];
      const timers: number[] = [];
      for (let i = 0; i <= extraFollowupArcHits; i += 1) {
        if (i > 0) {
          // 推进 0.5s 观察过载计时器自然递减且不会被后续电弧命中重新续杯至 2.8s
          f.projectiles = [];
          for (let step = 0; step < 30; step += 1) {
            f.fireCooldown = 999;
            sim.step(1 / 60);
          }
        }
        const before = target.hp as number;
        f.fireCooldown = 999;
        f.hitstopTimer = 0;
        f.projectiles = [
          {
            id: 901 + i,
            x: target.x as number,
            z: (target.z as number) + 0.2,
            vx: 0,
            vz: -30,
            damage: 100,
            life: 2,
            kind: 'cyan',
            source: 'player',
            originX,
            weaponId,
            modules,
            pierceLeft: 0,
          },
        ];
        sim.step(1 / 60);
        hits.push(before - (target.hp as number));
        timers.push((target.speciesOverloadTimer as number) ?? 0);
      }
      return { mutatorId: f.mutator.id, hits, timers };
    };
    // shieldVisualYaw < 0 时护盾面向负 X 侧（左侧来弹为正面，右侧来弹为侧击）
    const frontArcChain = hitHeavyShield('2-1', 8801, 'coil_sentinel', -1.6, 'arc_coil', [], true, 2);
    expect(frontArcChain.hits[0]).toBeCloseTo(215, 1);
    expect(frontArcChain.hits[1]).toBeCloseTo(175, 1);
    expect(frontArcChain.hits[2]).toBeCloseTo(175, 1);
    // 第二、三击过载计时器持续递减，不再无限刷新至 2.8s
    expect(frontArcChain.timers[1]!).toBeLessThan(2.35);
    expect(frontArcChain.timers[2]!).toBeLessThan(1.85);

    const flankArcChain = hitHeavyShield('2-1', 8801, 'coil_sentinel', 1.6, 'arc_coil', [], true, 2);
    expect(flankArcChain.hits[0]).toBeCloseTo(225, 1);
    expect(flankArcChain.hits[1]).toBeCloseTo(175, 1);
    expect(flankArcChain.hits[2]).toBeCloseTo(175, 1);

    const flankArcModChain = hitHeavyShield('2-1', 8801, 'coil_sentinel', 1.6, 'dual_pulse', ['arc_chain_mod'], true, 1);
    expect(flankArcModChain.hits[0]).toBeCloseTo(225, 1);
    expect(flankArcModChain.hits[1]).toBeCloseTo(175, 1);

    // R4-P2-02：绝缘重盾过载精确 168 个 60Hz 固定步（2.8s）即恢复护盾，不被浮点残差（4.77e-15）拖延至第 169 步
    const step168Sim = new M1CoreSimulation(createDefaultRunConfig('2-1', 'engineers', 8806));
    step168Sim.startRun();
    const f168 = step168Sim as unknown as {
      fireCooldown: number;
      hitstopTimer: number;
      mutator: { id: string };
      enemies: Array<Record<string, unknown>>;
      projectiles: Array<Record<string, unknown>>;
      props: unknown[];
      gates: unknown[];
      spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
    };
    f168.mutator = { id: 'standard_test' };
    f168.fireCooldown = 999;
    f168.hitstopTimer = 0;
    f168.enemies = [];
    f168.props = [];
    f168.gates = [];
    f168.spawnSpecialEnemy('shieldbot', 1, -18, 5000);
    const coil168 = f168.enemies[0]!;
    coil168.species = 'coil_sentinel';
    coil168.shieldActive = true;
    coil168.shieldLane = -1;
    coil168.shieldVisualYaw = -0.34;
    coil168.speciesOverloadTimer = 0;
    const hp0 = coil168.hp as number;
    f168.projectiles = [
      { id: 920, x: coil168.x as number, z: (coil168.z as number) + 0.2, vx: 0, vz: -30, damage: 100, life: 2, kind: 'cyan', source: 'player', originX: -1.6, weaponId: 'arc_coil', pierceLeft: 0 },
    ];
    step168Sim.step(1 / 60);
    expect(hp0 - (coil168.hp as number)).toBeCloseTo(215, 1);
    expect(coil168.shieldActive).toBe(false);
    // 推进 167 步后在第 168 步（满 2.8s）开枪，stepFixed 先更新行为再结算弹道，第 168 步即恢复护盾并触发新一轮 215 破盾
    for (let s = 0; s < 167; s += 1) {
      f168.fireCooldown = 999;
      f168.projectiles = [];
      coil168.z = -18;
      step168Sim.step(1 / 60);
    }
    expect(coil168.shieldActive).toBe(false);
    const hpBefore168 = coil168.hp as number;
    f168.fireCooldown = 999;
    f168.hitstopTimer = 0;
    coil168.z = -18;
    f168.projectiles = [
      { id: 921, x: coil168.x as number, z: (coil168.z as number) + 0.2, vx: 0, vz: -30, damage: 100, life: 2, kind: 'cyan', source: 'player', originX: -1.6, weaponId: 'arc_coil', pierceLeft: 0 },
    ];
    step168Sim.step(1 / 60);
    expect(hpBefore168 - (coil168.hp as number)).toBeCloseTo(215, 1);
    expect(coil168.speciesOverloadTimer).toBeCloseTo(2.8, 3);

    // R3-P1-03：真实 shield_lockdown 种子 100002 下 order_aegis 独立固定 225、coil_sentinel 侧击 260（不回归、不叠乘）
    const lockdownAegis = hitHeavyShield('3-1', 100002, 'order_aegis', 1.6, 'dual_pulse', [], false, 0);
    expect(lockdownAegis.mutatorId).toBe('shield_lockdown');
    expect(lockdownAegis.hits[0]).toBeCloseTo(225, 1);
    const lockdownCoilFlank = hitHeavyShield('2-1', 100002, 'coil_sentinel', 1.6, 'arc_coil', [], false, 0);
    expect(lockdownCoilFlank.mutatorId).toBe('shield_lockdown');
    expect(lockdownCoilFlank.hits[0]).toBeCloseTo(260, 1);
    const lockdownCoilFront = hitHeavyShield('2-1', 100002, 'coil_sentinel', -1.6, 'arc_coil', [], false, 0);
    expect(lockdownCoilFront.hits[0]).toBeCloseTo(215, 1);

    // 3) R2-P1-03 + R3-P1-01：开箱延迟至本步全部弹丸结算完毕后生效，同轮三枚霰弹任意遍历顺序下当帧伤害、恢复后累计伤害、剩余弹丸坐标与穿透次数完全一致
    const runCrateOrder = (crateBreakerFirst: boolean) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8802));
      sim.startRun();
      const f = sim as unknown as {
        fireCooldown: number;
        hitstopTimer: number;
        playerX: number;
        enemies: Array<Record<string, unknown>>;
        gates: unknown[];
        props: Array<Record<string, unknown>>;
        projectiles: Array<Record<string, unknown>>;
        spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string) => void;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      };
      f.fireCooldown = 999;
      f.hitstopTimer = 0;
      f.playerX = -0.58;
      f.enemies = [];
      f.gates = [];
      f.props = [];
      f.spawnProp('weapon_crate', 0, -11.45, 1, 'breach_shotgun');
      f.spawnSpecialEnemy('drone', 0, -12.6, 500);
      const loader = f.enemies[0]!;
      loader.species = 'freight_loader';
      loader.x = -1.19;
      loader.z = -12.6;
      const beforeHp = loader.hp as number;
      const crateX = f.props[0]!.x as number;
      const breaker = {
        id: 1,
        x: crateX,
        z: -11.2,
        vx: 0,
        vz: -30,
        damage: 30,
        life: 1.2,
        kind: 'flak',
        source: 'player',
        originX: -0.58,
        weaponId: 'breach_shotgun',
        pierceLeft: 0,
      };
      const pelletHit = {
        id: 2,
        x: -1.19,
        z: -12.3,
        vx: -2.2,
        vz: -30,
        damage: 30,
        life: 1.2,
        kind: 'flak',
        source: 'player',
        originX: -0.58,
        weaponId: 'breach_shotgun',
        pierceLeft: 1,
      };
      const pelletEdge = {
        id: 3,
        x: -1.12,
        z: -12.25,
        vx: -1.8,
        vz: -30,
        damage: 30,
        life: 1.2,
        kind: 'flak',
        source: 'player',
        originX: -0.58,
        weaponId: 'breach_shotgun',
        pierceLeft: 1,
      };
      f.projectiles = crateBreakerFirst ? [breaker, pelletHit, pelletEdge] : [pelletHit, pelletEdge, breaker];
      sim.step(1 / 60);
      const statusAtOpen = sim.getSnapshot().status;
      const dmgAtOpen = beforeHp - (loader.hp as number);
      const remainingSnap = f.projectiles
        .map((p) => ({
          id: p.id as number,
          x: Number((p.x as number).toFixed(4)),
          z: Number((p.z as number).toFixed(4)),
          pierceLeft: p.pierceLeft as number,
        }))
        .sort((a, b) => a.id - b.id);
      sim.selectWeaponCrateOption('extract_module');
      for (let i = 0; i < 6; i += 1) {
        f.fireCooldown = 999;
        sim.step(1 / 60);
      }
      const totalDmgAfterResume = beforeHp - (loader.hp as number);
      return {
        statusAtOpen,
        dmgAtOpen,
        totalDmgAfterResume,
        remainingSnap,
      };
    };
    const firstOrder = runCrateOrder(true);
    const lastOrder = runCrateOrder(false);
    expect(firstOrder.statusAtOpen).toBe('choosing');
    expect(lastOrder.statusAtOpen).toBe('choosing');
    expect(firstOrder.dmgAtOpen).toBeGreaterThan(0);
    expect(firstOrder.dmgAtOpen).toBeCloseTo(lastOrder.dmgAtOpen, 4);
    expect(firstOrder.totalDmgAfterResume).toBeCloseTo(lastOrder.totalDmgAfterResume, 4);
    expect(firstOrder.remainingSnap).toEqual(lastOrder.remainingSnap);

    // R4-P1-01：多枚真实霰弹同帧竞争同一个 1 HP 军火箱时，全部 6 种数组排列的当帧伤害、恢复后累计伤害与剩余弹丸 ID 必须完全一致
    const perms: Array<[number, number, number]> = [
      [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
    ];
    const runCompetingCratePerm = (perm: [number, number, number]) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8802));
      sim.startRun();
      const f = sim as unknown as {
        fireCooldown: number;
        hitstopTimer: number;
        playerX: number;
        weaponId: string;
        enemies: Array<Record<string, unknown>>;
        gates: unknown[];
        props: Array<Record<string, unknown>>;
        projectiles: Array<Record<string, unknown>>;
        spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string) => void;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      };
      f.weaponId = 'breach_shotgun';
      f.playerX = -0.8;
      sim.setTargetX(-0.8);
      f.hitstopTimer = 0;
      f.enemies = [];
      f.gates = [];
      f.props = [];
      f.projectiles = [];
      f.spawnProp('weapon_crate', 0, -11.45, 1, 'arc_coil');
      f.spawnSpecialEnemy('drone', 0, -12.6, 500);
      const loader = f.enemies[0]!;
      loader.species = 'freight_loader';
      const beforeHp = loader.hp as number;
      // 发射一轮真实破门霰弹（3 枚），随后按给定排列重排数组并推进至开箱
      f.fireCooldown = 0;
      sim.step(1 / 60);
      expect(f.projectiles).toHaveLength(3);
      f.projectiles = perm.map((idx) => f.projectiles[idx]!);
      let openDmg = 0;
      for (let i = 0; i < 20; i += 1) {
        f.fireCooldown = 999;
        sim.step(1 / 60);
        if (sim.getSnapshot().status === 'choosing') {
          openDmg = beforeHp - (loader.hp as number);
          break;
        }
      }
      expect(sim.getSnapshot().status).toBe('choosing');
      const remainingIds = f.projectiles.map((p) => p.id as number).sort((a, b) => a - b);
      sim.selectWeaponCrateOption('extract_module');
      for (let i = 0; i < 12; i += 1) {
        f.fireCooldown = 999;
        sim.step(1 / 60);
      }
      return {
        openDmg: Number(openDmg.toFixed(4)),
        totalDmg: Number((beforeHp - (loader.hp as number)).toFixed(4)),
        remainingIds,
      };
    };
    const permBaseline = runCompetingCratePerm(perms[0]!);
    for (const perm of perms.slice(1)) {
      expect(runCompetingCratePerm(perm)).toEqual(permBaseline);
    }

    // R4-P1-02：1-3 即时换装过载加特林箱时，同帧已发射的旧铆钉枪弹丸无论遍历顺序前后均不得提前继承加特林链闪
    const runGatlingInstantCrate = (breakerFirst: boolean) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 8807));
      sim.startRun();
      const f = sim as unknown as {
        fireCooldown: number;
        hitstopTimer: number;
        coreBuild: string | null;
        enemies: Array<Record<string, unknown>>;
        gates: unknown[];
        props: Array<Record<string, unknown>>;
        projectiles: Array<Record<string, unknown>>;
        spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string) => void;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      };
      f.coreBuild = null;
      f.fireCooldown = 999;
      f.hitstopTimer = 0;
      f.enemies = [];
      f.gates = [];
      f.props = [];
      f.spawnProp('weapon_crate', 0, -10, 1, 'overload_gatling');
      f.spawnSpecialEnemy('drone', 1, -10, 500);
      f.spawnSpecialEnemy('drone', 1, -12, 500);
      const e1 = f.enemies[0]!;
      const e2 = f.enemies[1]!;
      const e1Before = e1.hp as number;
      const e2Before = e2.hp as number;
      const crateX = f.props[0]!.x as number;
      const breaker = { id: 10, x: crateX, z: -9.8, vx: 0, vz: -30, damage: 11, life: 1.5, kind: 'cyan', source: 'player', originX: crateX, weaponId: 'rivet_rifle', pierceLeft: 0 };
      const shot1 = { id: 11, x: e1.x as number, z: -9.8, vx: 0, vz: -30, damage: 11, life: 1.5, kind: 'cyan', source: 'player', originX: e1.x as number, weaponId: 'rivet_rifle', pierceLeft: 0 };
      const shot2 = { id: 12, x: e1.x as number, z: -9.8, vx: 0, vz: -30, damage: 11, life: 1.5, kind: 'cyan', source: 'player', originX: e1.x as number, weaponId: 'rivet_rifle', pierceLeft: 0 };
      f.projectiles = breakerFirst ? [breaker, shot1, shot2] : [shot1, shot2, breaker];
      const stepRes = sim.step(1 / 60);
      return {
        weaponAfter: stepRes.snapshot.weaponId,
        e1Dmg: Number((e1Before - (e1.hp as number)).toFixed(4)),
        e2Dmg: Number((e2Before - (e2.hp as number)).toFixed(4)),
        chainEvents: stepRes.events.filter((ev) => ev.type === 'chain_arc').length,
      };
    };
    const gatlingFirst = runGatlingInstantCrate(true);
    const gatlingLast = runGatlingInstantCrate(false);
    expect(gatlingFirst.weaponAfter).toBe('overload_gatling');
    expect(gatlingLast.weaponAfter).toBe('overload_gatling');
    expect(gatlingFirst.e2Dmg).toBe(0);
    expect(gatlingFirst.chainEvents).toBe(0);
    expect(gatlingFirst).toEqual(gatlingLast);

    // R5-P1-01：翻红门同帧触发 nap_promo 导弹时必须在本固定步立即结算击落贴脸无人机，防止下一帧战败
    const napSim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 100000));
    napSim.startRun();
    const fNap = napSim as unknown as {
      troopCount: number;
      aegisCharges: number;
      estopCharges: number;
      playerX: number;
      fireCooldown: number;
      hitstopTimer: number;
      mutator: { id: string };
      enemies: Array<Record<string, unknown>>;
      gates: Array<Record<string, unknown>>;
      props: unknown[];
      projectiles: Array<Record<string, unknown>>;
      spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
    };
    fNap.mutator = { id: 'nap_promo' };
    fNap.troopCount = 1;
    fNap.aegisCharges = 0;
    fNap.estopCharges = 0;
    fNap.playerX = 0;
    napSim.setTargetX(0);
    fNap.fireCooldown = 999;
    fNap.hitstopTimer = 0;
    fNap.props = [];
    fNap.enemies = [];
    fNap.gates = [
      {
        id: 801,
        lane: 0,
        x: -1.68,
        z: -12,
        width: 3.1,
        kind: 'troop',
        value: -1,
        initialValue: -4,
        maxValue: 6,
        chargeAccum: 39,
        chargeStepHp: 40,
        flippedFromRed: false,
        overclocked: false,
        consumed: false,
        hitFlash: 0,
      },
    ];
    fNap.spawnSpecialEnemy('drone', 1, 0.55, 12);
    const closeDrone = fNap.enemies[0]!;
    fNap.enemies = [closeDrone];
    closeDrone.x = 0.55;
    closeDrone.z = 0.55;
    closeDrone.hp = 12;
    closeDrone.maxHp = 12;
    fNap.projectiles = [
      {
        id: 802,
        x: -1.68,
        z: -11.8,
        vx: 0,
        vz: -46,
        damage: 500,
        life: 1.5,
        kind: 'cyan',
        source: 'player',
        originX: -1.68,
        weaponId: 'rivet_rifle',
        pierceLeft: 0,
      },
    ];
    const napFlipStep = napSim.step(1 / 60);
    expect(closeDrone.hp).toBe(0);
    expect(napFlipStep.snapshot.kills).toBe(1);
    // R6-P2-01：翻门后存在 0.035s 命中停顿，必须持续推进至 elapsed 首次实际增长后再断言恢复推进与存活
    const flipElapsed = napFlipStep.snapshot.elapsed;
    let napResumedSnap = napFlipStep.snapshot;
    for (let s = 0; s < 15 && napResumedSnap.elapsed <= flipElapsed; s += 1) {
      fNap.fireCooldown = 999;
      napResumedSnap = napSim.step(1 / 60).snapshot;
    }
    expect(napResumedSnap.elapsed).toBeGreaterThan(flipElapsed);
    expect(napResumedSnap.status).toBe('playing');
    expect(napResumedSnap.troopCount).toBeGreaterThan(0);
    expect(napResumedSnap.kills).toBe(1);

    // R5-P1-02：双发微导弹竞争同一 1 HP 军火箱时，排序预判必须与真实导弹转向轨迹一致，由较早接触箱体的第二枚（更快 vz=-42）先开箱消耗
    const runDualMissileCompete = (reverseOrder: boolean) => {
      const mSim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8809));
      mSim.startRun();
      const fM = mSim as unknown as {
        playerX: number;
        weaponId: string;
        fireCooldown: number;
        hitstopTimer: number;
        enemies: Array<Record<string, unknown>>;
        gates: unknown[];
        props: Array<Record<string, unknown>>;
        projectiles: Array<Record<string, unknown>>;
        spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string) => void;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      };
      fM.weaponId = 'micro_missiles';
      fM.playerX = -1.535;
      mSim.setTargetX(-1.535);
      fM.hitstopTimer = 0;
      fM.enemies = [];
      fM.gates = [];
      fM.props = [];
      fM.projectiles = [];
      fM.spawnProp('weapon_crate', 0, -2.54, 1, 'arc_coil');
      fM.spawnSpecialEnemy('drone', 0, -20, 500);
      fM.enemies[0]!.x = -1.76;
      fM.enemies[0]!.z = -20;
      fM.fireCooldown = 0;
      mSim.step(1 / 60);
      expect(fM.projectiles).toHaveLength(2);
      const firstId = fM.projectiles[0]!.id as number;
      const secondId = fM.projectiles[1]!.id as number;
      if (reverseOrder) fM.projectiles.reverse();
      for (let step = 0; step < 6; step += 1) {
        fM.fireCooldown = 999;
        mSim.step(1 / 60);
        if (mSim.getSnapshot().status === 'choosing') break;
      }
      expect(mSim.getSnapshot().status).toBe('choosing');
      return {
        firstId,
        secondId,
        survivorIds: fM.projectiles.map((p) => p.id as number),
      };
    };
    const missileForward = runDualMissileCompete(false);
    const missileReversed = runDualMissileCompete(true);
    // 第二枚导弹 vz=-42 先于第一枚 vz=-38 接触军火箱，必须由第二枚被消耗、第一枚存活，且正反序完全一致
    expect(missileForward.survivorIds).toEqual([missileForward.firstId]);
    expect(missileReversed.survivorIds).toEqual([missileReversed.firstId]);

    // R6-P1-01：同帧炮台击杀导弹原锁定目标触发导弹重新索敌时，立即重算剩余导弹竞争顺序，确保实际更早接触箱体的第二枚被消耗、正反序一致
    const runTurretRetargetDualMissile = (reverseOrder: boolean) => {
      const tSim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8809));
      tSim.startRun();
      const fT = tSim as unknown as {
        playerX: number;
        targetX: number;
        weaponId: string;
        fireCooldown: number;
        hitstopTimer: number;
        turrets: Array<Record<string, unknown>>;
        enemies: Array<Record<string, unknown>>;
        gates: unknown[];
        props: Array<Record<string, unknown>>;
        projectiles: Array<Record<string, unknown>>;
        deployTurret: (side: -1 | 1, duration: number) => void;
        spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string) => void;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      };
      fT.weaponId = 'micro_missiles';
      fT.playerX = -1.84;
      fT.targetX = -1.84;
      fT.hitstopTimer = 0;
      fT.turrets = [];
      fT.enemies = [];
      fT.gates = [];
      fT.props = [];
      fT.projectiles = [];
      fT.spawnProp('weapon_crate', 0, -3.04, 1, 'arc_coil');
      fT.spawnSpecialEnemy('drone', 0, -20, 500);
      const leftDrone = fT.enemies[0]!;
      fT.enemies = [leftDrone];
      leftDrone.x = -1.76;
      leftDrone.z = -20;
      leftDrone.hp = 500;
      leftDrone.maxHp = 500;
      fT.spawnSpecialEnemy('drone', 1, -10, 1);
      const rightDrone = fT.enemies[1]!;
      fT.enemies = [leftDrone, rightDrone];
      rightDrone.x = 1.76;
      rightDrone.z = -10;
      rightDrone.hp = 1;
      rightDrone.maxHp = 1;
      // 右侧炮台首步开火
      fT.deployTurret(1, 20);
      fT.turrets[0]!.fireCooldown = 0;
      fT.fireCooldown = 999;
      tSim.step(1 / 60);
      // 第 2、3 步等待，第 4 步微导弹齐射两发
      for (let s = 2; s <= 3; s += 1) {
        fT.fireCooldown = 999;
        if (fT.turrets[0]) fT.turrets[0].fireCooldown = 999;
        tSim.step(1 / 60);
      }
      const beforeLaunchIds = new Set(fT.projectiles.map((p) => p.id as number));
      fT.fireCooldown = 0;
      if (fT.turrets[0]) fT.turrets[0].fireCooldown = 999;
      tSim.step(1 / 60);
      const launched = fT.projectiles.filter((p) => !beforeLaunchIds.has(p.id as number));
      expect(launched).toHaveLength(2);
      const mFirstId = launched[0]!.id as number;
      const mSecondId = launched[1]!.id as number;
      if (reverseOrder) fT.projectiles.reverse();
      for (let s = 5; s <= 10; s += 1) {
        fT.fireCooldown = 999;
        if (fT.turrets[0]) fT.turrets[0].fireCooldown = 999;
        tSim.step(1 / 60);
        if (tSim.getSnapshot().status === 'choosing') break;
      }
      expect(tSim.getSnapshot().status).toBe('choosing');
      expect(rightDrone.dead).toBe(true);
      const survivingMissileIds = fT.projectiles.filter((p) => p.kind === 'missile').map((p) => p.id as number);
      tSim.selectWeaponCrateOption('equip');
      // R7-P2-02：按开箱恢复后的推进步数记录第 21 步（仍为 500）与首次实际命中步数（第 22 步降至 438.08），独立验证伤害时序
      let hpAtPostStep21 = leftDrone.hp as number;
      let firstHitPostStep = -1;
      for (let postStep = 1; postStep <= 26; postStep += 1) {
        fT.fireCooldown = 999;
        if (fT.turrets[0]) fT.turrets[0].fireCooldown = 999;
        tSim.step(1 / 60);
        if (postStep === 21) hpAtPostStep21 = Number((leftDrone.hp as number).toFixed(2));
        if (firstHitPostStep < 0 && (leftDrone.hp as number) < 500) firstHitPostStep = postStep;
      }
      return {
        mFirstId,
        mSecondId,
        survivingMissileIds,
        hpAtPostStep21,
        firstHitPostStep,
        leftDroneHpAfter: Number((leftDrone.hp as number).toFixed(2)),
      };
    };
    const retargetFwd = runTurretRetargetDualMissile(false);
    const retargetRev = runTurretRetargetDualMissile(true);
    expect(retargetFwd.survivingMissileIds).toEqual([retargetFwd.mFirstId]);
    expect(retargetRev.survivingMissileIds).toEqual([retargetRev.mFirstId]);
    expect(retargetFwd.hpAtPostStep21).toBe(500);
    expect(retargetFwd.firstHitPostStep).toBe(22);
    expect(retargetFwd.leftDroneHpAfter).toBeCloseTo(440.03, 2);
    expect(retargetRev.hpAtPostStep21).toBe(500);
    expect(retargetRev.firstHitPostStep).toBe(22);
    expect(retargetFwd.leftDroneHpAfter).toBe(retargetRev.leftDroneHpAfter);

    // R7-P1-01：翻门殉爆超载（mod_gate_detonate_overdrive）经闸门消耗提前退出并范围击杀右侧目标时，单一出口同样触发剩余双微导弹重排
    const runGateShockRetargetDualMissile = (reverseOrder: boolean) => {
      const gSim = new M1CoreSimulation({
        ...createDefaultRunConfig('3-1', 'engineers', 100009),
        mode: 'overcontrol_run',
        compactRunNode: true,
      });
      gSim.startRun();
      const fG = gSim as unknown as {
        playerX: number;
        targetX: number;
        weaponId: string;
        fireCooldown: number;
        hitstopTimer: number;
        mods: string[];
        turrets: Array<Record<string, unknown>>;
        enemies: Array<Record<string, unknown>>;
        gates: Array<Record<string, unknown>>;
        props: Array<Record<string, unknown>>;
        projectiles: Array<Record<string, unknown>>;
        deployTurret: (side: -1 | 1, duration: number) => void;
        spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string) => void;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      };
      fG.mods = ['mod_gate_detonate_overdrive'];
      fG.weaponId = 'micro_missiles';
      fG.playerX = -1.84;
      fG.targetX = -1.84;
      fG.hitstopTimer = 0;
      fG.turrets = [];
      fG.enemies = [];
      fG.props = [];
      fG.projectiles = [];
      fG.spawnProp('weapon_crate', 0, -2.95, 1, 'arc_coil');
      fG.spawnSpecialEnemy('drone', 0, -20, 500);
      const leftDrone = fG.enemies[0]!;
      fG.enemies = [leftDrone];
      leftDrone.x = -1.76;
      leftDrone.z = -20;
      leftDrone.hp = 500;
      leftDrone.maxHp = 500;
      fG.spawnSpecialEnemy('drone', 1, -10, 1);
      const rightDrone = fG.enemies[1]!;
      fG.enemies = [leftDrone, rightDrone];
      rightDrone.x = 1.76;
      rightDrone.z = -10;
      rightDrone.hp = 1;
      rightDrone.maxHp = 1;
      fG.gates = [
        {
          id: 950,
          lane: 1,
          x: 1.68,
          z: -9.25,
          width: 3.1,
          kind: 'troop',
          value: -1,
          initialValue: -4,
          maxValue: 6,
          chargeAccum: 39,
          chargeStepHp: 40,
          flippedFromRed: false,
          overclocked: false,
          consumed: false,
          hitFlash: 0,
        },
      ];
      fG.deployTurret(1, 20);
      fG.turrets[0]!.fireCooldown = 0;
      fG.fireCooldown = 999;
      gSim.step(1 / 60);
      for (let s = 2; s <= 3; s += 1) {
        fG.fireCooldown = 999;
        if (fG.turrets[0]) fG.turrets[0].fireCooldown = 999;
        gSim.step(1 / 60);
      }
      const beforeLaunchIds = new Set(fG.projectiles.map((p) => p.id as number));
      fG.fireCooldown = 0;
      if (fG.turrets[0]) fG.turrets[0].fireCooldown = 999;
      gSim.step(1 / 60);
      const launched = fG.projectiles.filter((p) => !beforeLaunchIds.has(p.id as number));
      expect(launched).toHaveLength(2);
      const mFirstId = launched[0]!.id as number;
      if (reverseOrder) fG.projectiles.reverse();
      for (let s = 5; s <= 10; s += 1) {
        fG.fireCooldown = 999;
        if (fG.turrets[0]) fG.turrets[0].fireCooldown = 999;
        gSim.step(1 / 60);
        if (gSim.getSnapshot().status === 'choosing') break;
      }
      expect(gSim.getSnapshot().status).toBe('choosing');
      expect(rightDrone.dead).toBe(true);
      const survivingMissileIds = fG.projectiles.filter((p) => p.kind === 'missile').map((p) => p.id as number);
      gSim.selectWeaponCrateOption('equip');
      let effectiveStepsToHit = 0;
      let prevElapsed = gSim.getSnapshot().elapsed;
      for (let k = 0; k < 35; k += 1) {
        fG.fireCooldown = 999;
        if (fG.turrets[0]) fG.turrets[0].fireCooldown = 999;
        const snap = gSim.step(1 / 60).snapshot;
        if (snap.elapsed > prevElapsed) {
          effectiveStepsToHit += 1;
          prevElapsed = snap.elapsed;
        }
        if ((leftDrone.hp as number) < 500) break;
      }
      return { mFirstId, survivingMissileIds, effectiveStepsToHit };
    };
    const gateShockFwd = runGateShockRetargetDualMissile(false);
    const gateShockRev = runGateShockRetargetDualMissile(true);
    expect(gateShockFwd.survivingMissileIds).toEqual([gateShockFwd.mFirstId]);
    expect(gateShockRev.survivingMissileIds).toEqual([gateShockRev.mFirstId]);
    expect(gateShockFwd.effectiveStepsToHit).toBe(20);
    expect(gateShockRev.effectiveStepsToHit).toBe(20);

    // R7-P2-01：20 敌兵 + 1 活跃军火箱 + 12 枚未命中弹丸（末枚为导弹）时，未命中弹丸绝不重复扫描敌群锁血状态（总调用保持 <= 40）
    const perfSim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8810));
    perfSim.startRun();
    const fP = perfSim as unknown as {
      fireCooldown: number;
      hitstopTimer: number;
      enemies: Array<Record<string, unknown>>;
      gates: unknown[];
      props: Array<Record<string, unknown>>;
      projectiles: Array<Record<string, unknown>>;
      spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string) => void;
      spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      isPinnedAtMechanicFloor: (enemy: unknown) => boolean;
    };
    fP.fireCooldown = 999;
    fP.hitstopTimer = 0;
    fP.gates = [];
    fP.props = [];
    fP.enemies = [];
    fP.spawnProp('weapon_crate', 0, -25, 100, 'arc_coil');
    for (let i = 0; i < 20; i += 1) {
      fP.spawnSpecialEnemy('drone', 1, -28 - (i % 5) * 0.5, 500);
    }
    fP.enemies = fP.enemies.slice(0, 20);
    for (let i = 0; i < 20; i += 1) {
      fP.enemies[i]!.x = 1.68;
      fP.enemies[i]!.z = -28 - (i % 5) * 0.5;
    }
    fP.projectiles = Array.from({ length: 12 }, (_, i) => ({
      id: 1100 + i,
      x: -1.68,
      z: -2 - i * 0.3,
      vx: 0,
      vz: -30,
      damage: 20,
      life: 1.5,
      kind: i === 11 ? 'missile' : 'cyan',
      source: 'player',
      originX: -1.68,
      weaponId: i === 11 ? 'micro_missiles' : 'rivet_rifle',
      pierceLeft: 0,
    }));
    const origPinned = fP.isPinnedAtMechanicFloor.bind(perfSim);
    let pinnedCalls = 0;
    fP.isPinnedAtMechanicFloor = (enemy: unknown) => {
      pinnedCalls += 1;
      return origPinned(enemy);
    };
    perfSim.step(1 / 60);
    expect(pinnedCalls).toBeLessThanOrEqual(40);

    // 4) R2-P1-04：arc_chain_mod 与 chain_overload 两条链闪路径均对相位防御态 sanctuary_seraph 独立应用 0.46x 分幕护甲（100*0.68*0.46 = 31.28）
    const testChainSpeciesArmor = (mode: 'arc_chain_mod' | 'chain_overload') => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 8803));
      sim.startRun();
      const f = sim as unknown as {
        elapsed: number;
        fireCooldown: number;
        hitstopTimer: number;
        synergyBuild: string | null;
        enemies: Array<Record<string, unknown>>;
        props: unknown[];
        gates: unknown[];
        projectiles: Array<Record<string, unknown>>;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp: number) => void;
      };
      f.fireCooldown = 999;
      f.hitstopTimer = 0;
      f.enemies = [];
      f.props = [];
      f.gates = [];
      f.synergyBuild = mode === 'chain_overload' ? 'chain_overload' : null;
      f.spawnSpecialEnemy('drone', 0, -10, 500);
      f.spawnSpecialEnemy('drone', 1, -10, 500);
      const first = f.enemies[0]!;
      const seraph = f.enemies[1]!;
      first.species = 'spider_404';
      seraph.species = 'sanctuary_seraph';
      // 校准 elapsed 处于 sanctuary_seraph 真实的圣盾相位周期内（cycle >= 2.9）
      const idOffset = ((seraph.id as number) * 0.51) % 4.0;
      f.elapsed = ((3.2 - idOffset) % 4.0 + 4.0) % 4.0;
      seraph.phaseCloakActive = true;
      const beforeSeraph = seraph.hp as number;
      f.projectiles = [
        {
          id: 951,
          x: first.x as number,
          z: -9.8,
          vx: 0,
          vz: -30,
          damage: 100,
          life: 2,
          kind: 'cyan',
          source: 'player',
          originX: first.x as number,
          weaponId: 'rivet_rifle',
          modules: mode === 'arc_chain_mod' ? ['arc_chain_mod'] : [],
          pierceLeft: 0,
        },
      ];
      sim.step(1 / 60);
      expect(seraph.phaseCloakActive).toBe(true);
      return beforeSeraph - (seraph.hp as number);
    };
    expect(testChainSpeciesArmor('arc_chain_mod')).toBeCloseTo(31.28, 2);
    expect(testChainSpeciesArmor('chain_overload')).toBeCloseTo(31.28, 2);

    // 5) R2-P2-01 + R2-P2-02 + R2-P2-03：DRILL-17 不允许跨破防窗口累计 1600 伤、破锚末尾 0.2s HUD 不误报完美闪避、演练 Boss 重生进度回落 93%
    const d17Win = new M1CoreSimulation(createDefaultRunConfig('3-3', 'couriers', 17));
    d17Win.startTrainingDrill('boss_act3_omni_omega');
    const fWin = d17Win as unknown as {
      boss: NonNullable<ReturnType<M1CoreSimulation['getSnapshot']>['boss']>;
      pendingEvents: Array<Record<string, unknown>>;
      trainingDrill: { omegaAnchorAuthorizedBossId: number | null; omegaAnchorAuthorizedWindowId: number; omegaBurstDamage: number } | null;
      advanceTrainingDrill: (dt: number) => void;
    };
    // 窗口 1 注入合法破锚 + 800 伤，再开启窗口 2 注入合法破锚 + 800 伤 -> 必须重置，不得跨窗累计达 1600
    fWin.boss.omniOmega!.breakWindowId = 1;
    fWin.pendingEvents.push(
      {
        type: 'barrel_exploded',
        source: 'fuel_barrel',
        omegaAnchorStunned: true,
        omegaAnchorSafeLane: 0,
        triggerSource: 'player',
        shotOriginX: -1.6,
        playerX: -1.6,
      },
      {
        type: 'hit_enemy',
        damage: 800,
        bossInstanceId: fWin.boss.bossInstanceId,
        omegaExposeReason: 'anchor_stun',
        omegaBreakWindowId: 1,
      },
    );
    fWin.advanceTrainingDrill(1 / 60);
    expect(fWin.trainingDrill!.omegaBurstDamage).toBe(800);
    fWin.boss.omniOmega!.breakWindowId = 2;
    fWin.pendingEvents.push(
      {
        type: 'barrel_exploded',
        source: 'fuel_barrel',
        omegaAnchorStunned: true,
        omegaAnchorSafeLane: 0,
        triggerSource: 'player',
        shotOriginX: -1.6,
        playerX: -1.6,
      },
      {
        type: 'hit_enemy',
        damage: 800,
        bossInstanceId: fWin.boss.bossInstanceId,
        omegaExposeReason: 'anchor_stun',
        omegaBreakWindowId: 2,
      },
    );
    fWin.advanceTrainingDrill(1 / 60);
    expect(fWin.trainingDrill!.omegaBurstDamage).toBe(800);
    expect(d17Win.getSnapshot().trainingDrill?.objectives[1]?.done).toBe(false);

    // R2-P2-02：stunTimer=0、exposedTimer=0.2、exposedReason='anchor_stun' 时 HUD 仍显示破锚瘫痪集火，绝不误报完美闪避
    fWin.boss.stunTimer = 0;
    fWin.boss.omniOmega!.exposedTimer = 0.2;
    fWin.boss.omniOmega!.exposedReason = 'anchor_stun';
    fWin.boss.omniOmega!.judgment = null;
    expect(getBossHudDirective(fWin.boss)).toContain('奇点锚点过载');
    expect(getBossHudDirective(fWin.boss)).not.toContain('双拍完美闪避');

    // R2-P2-03：演练 Boss 击杀重生后进度重新回到 93%（不再永久卡 100%）
    fWin.boss.hp = 1;
    fWin.boss.omniOmega!.hp = 1;
    fWin.boss.omniOmega!.exposedTimer = 2;
    d17Win.setTargetX(0);
    for (let i = 0; i < 240; i += 1) d17Win.step(1 / 60);
    expect(d17Win.getSnapshot().progress).toBeLessThan(0.99);

    // 6) R2-P2-04 + R2-P2-05 + R2-P2-06：高压 warningScale 透传快照、Debug omni_rings 尊重高压 6250 HP、图鉴明确基础 195 HP
    const ocRings = new M1CoreSimulation({
      ...createDefaultRunConfig('3-3', 'engineers', 8804),
      combatIntensity: 'overclock',
    });
    ocRings.jumpToDebugPhase('omni_rings', 8804);
    const ocSnap = ocRings.getSnapshot();
    expect(ocSnap.warningScale).toBeCloseTo(0.88, 3);
    expect(ocSnap.boss?.dataRings?.[0]?.maxHp).toBe(6250);
    expect(
      TACTICAL_ARCHIVE_ENTRIES.find((e) => e.id === 'enemy_prism_weaver')?.armorOrTriggerNote,
    ).toContain('基础 195 HP');

    // 7) 历史同帧战败 + 金色押运车完整链路回归（R3-P2-01）：同帧致命激光墙 + 击破金色押运车严禁复活兵力、发放连击/格式分/军火箱或弹出增兵浮字
    const convoyDefeat = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8805));
    convoyDefeat.startRun();
    const fCd = convoyDefeat as unknown as {
      troopCount: number;
      aegisCharges: number;
      estopCharges: number;
      playerX: number;
      fireCooldown: number;
      hitstopTimer: number;
      intercepted: number;
      combo: number;
      formatScore: number;
      enemies: unknown[];
      gates: unknown[];
      props: Array<Record<string, unknown>>;
      projectiles: Array<Record<string, unknown>>;
      spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string) => void;
    };
    fCd.aegisCharges = 0;
    fCd.estopCharges = 0;
    fCd.troopCount = 4;
    fCd.playerX = -1.68;
    convoyDefeat.setTargetX(-1.68);
    fCd.fireCooldown = 999;
    fCd.hitstopTimer = 0;
    fCd.enemies = [];
    fCd.gates = [];
    fCd.props = [];
    fCd.spawnProp('laser_wall', 0, 1.25, 1);
    fCd.spawnProp('gold_convoy', 1, -10, 1, 'breach_shotgun');
    const convoyX = fCd.props[1]!.x as number;
    fCd.projectiles = [
      {
        id: 991,
        x: convoyX,
        z: -9.8,
        vx: 0,
        vz: -30,
        damage: 80,
        life: 1.5,
        kind: 'cyan',
        source: 'player',
        originX: convoyX,
        pierceLeft: 0,
      },
    ];
    const defeatStep = convoyDefeat.step(1 / 60);
    expect(defeatStep.snapshot.status).toBe('defeat');
    expect(defeatStep.snapshot.troopCount).toBe(0);
    expect(fCd.intercepted).toBe(0);
    expect(fCd.combo).toBe(0);
    expect(fCd.formatScore).toBe(0);
    expect(defeatStep.snapshot.score).toBe(0);
    expect(fCd.props.some((p) => p.kind === 'weapon_crate')).toBe(false);
    expect(defeatStep.snapshot.callouts.some((c) => c.text.includes('截获军火箱'))).toBe(false);
    expect(defeatStep.events.some((ev) => ev.type === 'obstacle_broken' && ev.kind === 'gold_convoy')).toBe(true);

    // R4-P2-01：1-3 真实互斥组（mutexGroupId=2）战败同帧击破押运车，严禁关闭对侧红门、触发 mutex_claimed 或弹出互斥锁定浮字
    const mutexDefeat = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 8808));
    mutexDefeat.startRun();
    const fMd = mutexDefeat as unknown as {
      troopCount: number;
      aegisCharges: number;
      estopCharges: number;
      playerX: number;
      fireCooldown: number;
      hitstopTimer: number;
      enemies: unknown[];
      gates: Array<Record<string, unknown>>;
      props: Array<Record<string, unknown>>;
      projectiles: Array<Record<string, unknown>>;
      spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, rewardWeaponId?: string, mutexGroupId?: number) => void;
    };
    fMd.aegisCharges = 0;
    fMd.estopCharges = 0;
    fMd.troopCount = 4;
    fMd.playerX = -1.68;
    mutexDefeat.setTargetX(-1.68);
    fMd.fireCooldown = 999;
    fMd.hitstopTimer = 0;
    fMd.enemies = [];
    fMd.props = [];
    fMd.gates = [
      {
        id: 777,
        lane: 0,
        x: -1.68,
        z: -10,
        width: 3.1,
        kind: 'troop',
        value: -6,
        maxValue: 8,
        consumed: false,
        hitFlash: 0,
        mutexGroupId: 2,
      },
    ];
    fMd.spawnProp('laser_wall', 0, 1.25, 1);
    fMd.spawnProp('gold_convoy', 1, -10, 1, 'overload_gatling', 2);
    const mdConvoyX = fMd.props[1]!.x as number;
    fMd.projectiles = [
      { id: 992, x: mdConvoyX, z: -9.8, vx: 0, vz: -30, damage: 80, life: 1.5, kind: 'cyan', source: 'player', originX: mdConvoyX, pierceLeft: 0 },
    ];
    const mdStep = mutexDefeat.step(1 / 60);
    expect(mdStep.snapshot.status).toBe('defeat');
    expect(mdStep.snapshot.troopCount).toBe(0);
    expect(fMd.gates[0]!.consumed).toBe(false);
    expect(mdStep.events.some((ev) => ev.type === 'mutex_claimed')).toBe(false);
    expect(mdStep.snapshot.callouts.some((c) => c.text.includes('互斥锁定'))).toBe(false);
    expect(mdStep.events.some((ev) => ev.type === 'obstacle_broken' && ev.kind === 'gold_convoy')).toBe(true);
  });
});
