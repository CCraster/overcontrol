import { VoiceDirector } from '../../audio/voiceDirector';
import { createElement, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFreshCampaignProgression } from '../../campaign/progression';
import { toCampaignCarryOverConfig } from '../../campaign/checkpoint';
import { createDailyBreachDefinition } from '../../campaign/dailyChallenge';
import { CONTENT_VERSION, RULESET_VERSION, createDefaultRunConfig, type RunConfig } from '../../content/campaign';
import {
  M1CoreSimulation,
  computeSwipeDeltaX,
  getBossHudDirective,
  getBossTacticStateKey,
  type M1CoreBuildId,
  type M1ProtocolId,
  type M1Snapshot,
  type M1SynergyId,
} from '../../engine/m1Prototype';
import {
  buildRunConfig,
  completeRunNode,
  createOvercontrolRun,
  getUltimateModChoices,
  matchesActiveRunNode,
  mitigatePatch,
  pickUltimateMod,
  selectRunRoute,
  type OvercontrolRunState,
} from '../../engine/run/overcontrolRun';
import { shouldTriggerOvercontrolBurst } from '../../engine/__tests__/battleTactics';
import type { SimEvent } from '../../engine/types';
import {
  applyCampaignAction,
  STORAGE_KEY,
  STORAGE_KEY_V2,
  RUN_STORAGE_KEY_V2,
  createDefaultSave,
  createDefaultCampaignSaveV2,
  createMemoryStorageLockProvider,
  setStorageLockProvider,
  parseCampaignSaveV2,
  saveActiveOvercontrolRunCas,
  type StorageLockProvider,
  type CampaignSaveV2,
  type OvercontrolRunSave,
} from '../../storage/saveStore';
import { HomeScreen, type HomeScreenProps } from '../HomeAndStoryShell';
import { DispatchHub, OvercontrolRunIntermission, RunPersistenceNotice } from '../DispatchHub';
import { CombatMotion, PlayableFirstScene, type PlayableCallbacks, type ProjectedCallout } from '../PlayableFirstScene';
import {
  abandonAuthorizedOvercontrolRun,
  advanceOvercontrolIntermissionStep,
  createDeployedRunContext,
  resolveOvercontrolRestartTrialMode,
  resolveResumeOvercontrolRun,
  type RunSessionIo,
  restoreAuthorizedOvercontrolRun,
  settleRunDefeatSession,
  settleRunVictorySession,
  startAuthorizedOvercontrolRun,
} from '../runSessionController';

/**
 * 构造直接绑定 PlayableFirstScene.prototype 真实页面方法的轻量测试替身：
 * 不启动 WebGL，100% 调用真实的 startGame / restartGame / selectProtocol / togglePause /
 * handlePointerDown / handlePointerMove / handleKeyDown / advanceSimulationStep / projectCallouts /
 * resolveEventTimeMs / anchorCombatClock / getIntraFrameSec！
 */
function createPageSceneHarness(seed: number | RunConfig) {
  const sim = new M1CoreSimulation(seed);
  const deliveredEvents: SimEvent[] = [];
  const hudSnapshots: M1Snapshot[] = [];
  const projectedBatches: ProjectedCallout[][] = [];

  const proto = PlayableFirstScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
  const harness: Record<string, unknown> = {
    sim,
    startingSquadId: 'engineers',
    voiceDirector: new VoiceDirector(),
    homeX: 0,
    homeTarget: 0,
    homeDiorama: { fire: vi.fn(), reactToRadio: vi.fn() },
    lastRadioMs: -Infinity,
    lobbyPokeIdx: new Map(),
    modeIntros: new Set(),
    lobbyStageId: '1-1',
    activeRunConfig: null,
    currentRunId: '',
    currentRunDebugTainted: false,
    lastRafMs: -1,
    lastCombatSettledMs: -1,
    lastBossTacticKey: 'none',
    lastScrollDist: 0,
    hudSyncAccum: 0,
    pointerDown: false,
    activePointerId: null,
    lastClientX: 0,
    victoryReportedForRun: false,
    impactPunch: 0,
    fovKick: 0,
    motion: new CombatMotion(),
    lastAudioSettings: { sfxVolume: 1 },
    squadRig: { triggerHurt: vi.fn(), group: { position: { z: 0 } } },
    lastBubbleAtMs: -99999,
    bubbleSeq: 1,
    activeBubble: null,
    container: { clientWidth: 390, clientHeight: 844 },
    debugOpts: { swipeSensitivity: '48', animPlaying: true },
    renderer: {
      domElement: {
        setPointerCapture: () => {},
        hasPointerCapture: () => false,
        releasePointerCapture: () => {},
      },
    },
    camera: {
      matrixWorldInverse: { elements: new Array(16).fill(0) },
      projectionMatrix: { elements: new Array(16).fill(0) },
    },
    audio: {
      unlock: vi.fn(),
      isProtectedStoryActive: vi.fn(() => false),
      playPracticeShot: vi.fn(),
      playLobbyVoice: vi.fn(() => true),
      playInterfaceVoice: vi.fn(() => true),
      triggerVoice: (lineId: string) => {
        deliveredEvents.push({ type: 'voice', lineId });
        return true;
      },
      playUiClick: () => {},
      setIntensity: () => {},
      resetVoices: () => {},
      consumeEvents: (evs: SimEvent[]) => {
        deliveredEvents.push(...evs);
      },
    },
    fx: {
      setProtocolAct: vi.fn(),
      reset: () => {},
      consumeEvents: () => ({ impactPunch: 0 }),
    },
    switchActBiome: () => {},
    scorchPool: { stamp: () => {} },
    mechRig: { triggerDrop: () => {}, triggerDowngrade: vi.fn() },
    callbacks: {
      onHudUpdate: (snap: M1Snapshot) => hudSnapshots.push(snap),
      onCallouts: (items: ProjectedCallout[]) => projectedBatches.push(items),
      onRunVictory: () => {},
    },
  };

  for (const name of [
    'resolveEventTimeMs',
    'anchorCombatClock',
    'getIntraFrameSec',
    'advanceSimulationStep',
    'consumeCombatEvents',
    'flushStepFeedback',
    'projectCallouts',
    'setMasterSwitchPull',
    'releaseMasterSwitchPull',
    'startGame',
    'loadStage',
    'returnToHub',
    'setStartingSquad',
    'driveHomeSquad',
    'endHomeDrive',
    'advanceHomeFire',
    'unlockAudioOnly',
    'pokeHomeLobby',
    'playInterfaceVoice',
    'restartGame',
    'getCurrentRunId',
    'isCurrentRunDebugTainted',
    'selectProtocol',
    'togglePause',
    'triggerSquadBubble',
    'handlePointerDown',
    'handlePointerMove',
    'handleKeyDown',
  ]) {
    harness[name] = proto[name]!.bind(harness);
  }

  const stepRaf = (nowMs: number) => {
    const prev = harness.lastRafMs as number;
    const rawSec = prev >= 0 ? Math.max(0, (nowMs - prev) / 1000) : 1 / 60;
    harness.lastRafMs = nowMs;
    return (harness.advanceSimulationStep as (rawSec: number, dt?: number) => M1Snapshot)(rawSec);
  };

  return {
    sim,
    harness,
    deliveredEvents,
    hudSnapshots,
    projectedBatches,
    onPointerDown: harness.handlePointerDown as (e: { pointerId: number; clientX: number; timeStamp?: number }) => void,
    onPointerMove: harness.handlePointerMove as (e: {
      pointerId: number;
      clientX: number;
      timeStamp?: number;
      getCoalescedEvents?: () => Array<{ clientX: number; timeStamp?: number }>;
    }) => void,
    onKeyDown: harness.handleKeyDown as (e: { key: string; timeStamp?: number }) => void,
    stepRaf,
    startGame: (ev?: number | { timeStamp?: number }) =>
      (harness.startGame as (at?: number | { timeStamp?: number }) => void)(ev),
    restartGame: (sameSeed = false, ev?: number | { timeStamp?: number }) =>
      (harness.restartGame as (s?: boolean, at?: number | { timeStamp?: number }) => void)(sameSeed, ev),
    selectProtocol: (id: M1ProtocolId, ev?: number | { timeStamp?: number }) =>
      (harness.selectProtocol as (p: M1ProtocolId, at?: number | { timeStamp?: number }) => void)(id, ev),
    togglePause: (ev?: number | { timeStamp?: number }) =>
      (harness.togglePause as (at?: number | { timeStamp?: number }) => void)(ev),
    projectCallouts: harness.projectCallouts as (
      callouts: M1Snapshot['callouts'],
      hasVisibleDecisionGate: boolean,
      hasActiveBoss: boolean,
      bossTacticKey: string,
    ) => void,
    resolveEventTimeMs: (e?: number | { timeStamp?: number }) =>
      (harness.resolveEventTimeMs as (ev?: number | { timeStamp?: number }) => number)(e),
  };
}

/** 轻量战术走位策略（用于完整复现 P2 单/双电容与护盾换边场景） */
function decideBossAuditTarget(snap: M1Snapshot, core: M1CoreBuildId): number {
  if (snap.boss?.active && snap.boss.railTelegraphLane !== null) {
    return snap.boss.railTelegraphLane === 0 ? 1.62 : -1.62;
  }
  const hazards: Array<{ lane: 0 | 1; urgency: number }> = [];
  for (const p of snap.props) {
    if (p.destroyed) continue;
    if (p.kind === 'laser_wall' && p.z > -11.5 && p.z < 1.65) {
      hazards.push({ lane: p.lane, urgency: p.z });
    } else if (p.kind === 'container_block' && p.z > -10.5 && p.z < 1.65 && p.hp > 90) {
      hazards.push({ lane: p.lane, urgency: p.z - 0.8 });
    }
  }
  for (const e of snap.enemies) {
    if (e.dead) continue;
    if (e.role === 'cargo_truck' && (e.truckState === 'locked' || e.truckState === 'charging') && e.z > -28 && e.z < 1.7) {
      hazards.push({ lane: e.truckTargetLane, urgency: e.charging ? e.z + 5.0 : e.z + 1.0 });
    } else if (e.role === 'sniper_drone' && e.sniperTargetLane !== null && e.sniperLockProgress > 0.68) {
      hazards.push({ lane: e.sniperTargetLane, urgency: 0.6 });
    } else if (e.role === 'shieldbot' && e.z > -4.5 && e.z < 1.6) {
      hazards.push({ lane: e.x < 0 ? 0 : 1, urgency: e.z });
    }
  }
  if (hazards.length > 0) {
    hazards.sort((a, b) => b.urgency - a.urgency);
    return hazards[0]!.lane === 0 ? 1.62 : -1.62;
  }
  if (snap.boss?.active) {
    const b = snap.boss;
    const bossGate = snap.gates.filter((g) => !g.consumed && g.z > -26 && g.z < 1.55).sort((a, b2) => b2.z - a.z);
    if (bossGate.length > 0) {
      const pair = snap.gates.filter((g) => g.pairId === bossGate[0]!.pairId);
      const pos = pair.find((g) => g.value > 0);
      if (pos) return pos.x;
    }
    if (b.phase === 2) {
      const leftIntact = !b.capLeftBroken;
      const rightIntact = !b.capRightBroken;
      if (leftIntact && !rightIntact) {
        return b.shieldLane < 0 ? (b.shieldTrackTimer > 0.2 ? -1.62 : 1.62) : -1.62;
      }
      if (rightIntact && !leftIntact) {
        return b.shieldLane > 0 ? (b.shieldTrackTimer > 0.2 ? 1.62 : -1.62) : 1.62;
      }
      return b.shieldLane > 0 ? -1.62 : 1.62;
    }
    return snap.elapsed % 3.2 < 1.6 ? -1.4 : 1.4;
  }
  const nearGates = snap.gates.filter((g) => !g.consumed && g.z > -28 && g.z < 1.55).sort((a, b) => b.z - a.z);
  if (nearGates.length > 0) {
    const pair = snap.gates.filter((g) => g.pairId === nearGates[0]!.pairId);
    if (pair.length === 2) {
      const [g0, g1] = [pair[0]!, pair[1]!];
      if (g0.kind === 'bribe') {
        return snap.troopCount < 16 ? pair.find((g) => g.value > 0)!.x : pair.find((g) => g.value < 0)!.x;
      }
      const red = pair.find((g) => g.value < 0);
      const pos = pair.find((g) => g.value >= 0);
      if (red && pos) {
        if (red.z < -7.5 && (core === 'missile_turrets' || snap.troopCount >= 10)) return red.x;
        return pos.x;
      }
      return g0.value >= g1.value ? g0.x : g1.x;
    }
  }
  const convoy = snap.props.find((p) => !p.destroyed && (p.kind === 'gold_convoy' || p.kind === 'weapon_crate') && p.z > -32 && p.z < 1);
  if (convoy) return convoy.x;
  const barrel = snap.props.find((p) => !p.destroyed && p.kind === 'fuel_barrel' && p.z > -28 && p.z < -2);
  if (barrel) return barrel.x;
  return snap.playerX < 0 ? -1.4 : 1.4;
}

beforeEach(() => setStorageLockProvider(createMemoryStorageLockProvider()));
afterEach(() => setStorageLockProvider(null));

describe('PlayableFirstScene 真实页面输入时间戳、暂停事件与 Boss 浮字时效回归（P1-07 / P1-20 / P1-16）', () => {
  it('首页快速起滑与反向触发独立冲量，减弱动态效果时保留移动并取消压弯', () => {
    const scene: PlayableFirstScene = Object.assign(Object.create(PlayableFirstScene.prototype), {
      homeX: 0, homeTarget: 1.5, homeVelocity: 0, homeSlideBoost: 0,
    });
    const slide = (reduced = false) => scene['advanceHomeSlide'](1 / 60, reduced);
    expect(slide()).toBeLessThan(0);
    expect(scene['homeSlideBoost']).toBe(1);
    slide();
    expect(scene['homeSlideBoost']).toBeLessThan(1);
    scene['homeTarget'] = -1.5;
    expect(slide()).toBeGreaterThan(0);
    expect(scene['homeSlideBoost']).toBe(1);
    for (let i = 0; i < 60; i++) slide();
    expect(scene['homeSlideBoost']).toBe(0);
    scene['homeTarget'] = 1;
    expect(slide(true)).toBe(0);
    expect(scene['homeX']).toBeGreaterThan(-1.4);
    expect(scene['homeSlideBoost']).toBe(0);
  });

  it('遮罩停掉唯一 RAF，恢复首帧跳过等待时间，销毁后不会重新启动', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frames.set(++id, fn);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key));
    let now = 120;
    vi.stubGlobal('performance', { now: () => now });
    const renderFrame = vi.fn();
    const scene: PlayableFirstScene = Object.assign(Object.create(PlayableFirstScene.prototype), {
      lastRafMs: -1, renderingPaused: false, syncViewportSize: vi.fn(), renderFrame,
    });
    try {
      scene['animate'] = scene['animate'].bind(scene);
      scene['animate']();
      expect(frames.size).toBe(1);
      const stale = frames.get(id)!;
      scene.setRenderingPaused(true);
      scene.setRenderingPaused(true);
      stale(now);
      expect(frames.size).toBe(0);
      expect(scene['activeRafCount']).toBe(0);
      expect(renderFrame).toHaveBeenCalledOnce();
      now += 15000;
      scene.setRenderingPaused(false);
      scene.setRenderingPaused(false);
      expect(frames.size).toBe(1);
      expect(scene['activeRafCount']).toBe(1);
      expect(renderFrame).toHaveBeenLastCalledWith(now, 16.67);
      const next = frames.get(id)!;
      frames.delete(id);
      now += 21;
      next(now);
      expect(renderFrame).toHaveBeenLastCalledWith(now, 21);
      scene.setRenderingPaused(true);
      scene['disposed'] = true;
      scene.setRenderingPaused(false);
      expect(frames.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('战斗事件驱动独立收获牌与 220ms 边缘脉冲，连续掉落依次显示，普通归队不打断', () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    try {
      const page = createPageSceneHarness(100001);
      const motion = page.harness.motion as CombatMotion;
      const gate = { type: 'gate_entered', positive: true, label: '+3', delta: 3, x: -1, z: 1 } as const;
      const relic = { type: 'relic_granted', name: '扳手', shortEffect: '翻门充能加速', level: 1,
        relicId: 'wrench_14', x: 0, z: -20 } as const;
      const consume = page.harness.consumeCombatEvents as (events: SimEvent[], snap: M1Snapshot) => void;
      consume([{ ...gate, gateKind: 'gold', overclocked: true }, relic, { ...relic, level: 2 }, gate],
        page.sim.getSnapshot());
      expect(motion.rewardTone).toBe(1);
      expect(motion.rewardImpulse(100, false)).toBe(1);
      expect(motion.rewardImpulse(210, false)).toBeCloseTo(0.5);
      expect(motion.rewardImpulse(320, false)).toBe(0);
      expect(motion.rewardImpulse(100, true)).toBe(0);
      const first = motion.currentReward(100);
      expect(first).toMatchObject({ title: '★ 超载金门 +3', detail: '超频 12s · 炮台 + 4导弹', tone: 'gold' });
      expect(motion.currentReward(1499)).toBe(first);
      expect(motion.currentReward(1500)).toMatchObject({ title: '遗物 · 扳手 Lv.1', detail: '翻门充能加速' });
      // 暂停/查看武装状态单期间冻结剩余时长，恢复后继续完整显示不丢失队列
      expect(motion.currentReward(2000, true)?.title).toBe('遗物 · 扳手 Lv.1');
      expect(motion.currentReward(5500, true)?.title).toBe('遗物 · 扳手 Lv.1');
      expect(motion.currentReward(6000, false)?.title).toBe('遗物 · 扳手 Lv.1');
      expect(motion.currentReward(6900, false)?.title).toBe('遗物 · 扳手 Lv.2');
      expect(motion.currentReward(8300, false)).toBeNull();
      motion.receive({ ...gate, gateKind: 'bribe', delta: 0 }, 0);
      motion.receive({ ...gate, positive: false, gateKind: 'red', delta: -4 }, 0);
      expect(motion.currentReward(8400)).toBeNull();
      motion.receive(gate, 0);
      expect(motion.currentReward(8500)).toMatchObject({ title: '+3 归队', durationMs: 750, tone: 'cyan' });
      expect(motion.currentReward(9250)).toBeNull();
      motion.receive({ ...gate, gateKind: 'mul', label: '×2', delta: 9 }, 0);
      expect(motion.rewardTone).toBe(0);
      expect(motion.currentReward(9300)).toMatchObject({ title: '×2 兵力倍增', detail: '+9 归队' });
      motion.receive({ type: 'crate_broken', x: 0, z: -10, weaponId: 'overload_gatling', weaponChanged: true }, 0);
      expect(motion.currentReward(10500)).toMatchObject({ title: '换装 · 过载电弧炮', detail: '重火力上线' });
      motion.receive({ type: 'crate_broken', x: 0, z: -10, weaponId: 'micro_missiles', weaponChanged: false }, 0);
      expect(motion.currentReward(12000)).toMatchObject({ title: '军火超频 · 20s', detail: '蜂巢追踪微导弹箱 火力过载' });
      motion.receive({ ...gate, gateKind: 'gold', overclocked: true, overclockExtended: false, delta: 0 }, 0);
      expect(motion.currentReward(13500)).toMatchObject({ title: '★ 超载金门 · 满编', detail: '炮台 + 4导弹齐射' });
      motion.receive({ ...relic, converted: true }, 0);
      expect(motion.currentReward(15000)?.detail).toBe('满槽转化 · 补给生效');
      page.projectCallouts([{ id: 1, category: 'squad', text: '+3 归队!', tone: 'cyan', x: 0, y: 1, z: 1 }],
        true, true, 'none');
      expect(page.projectedBatches).toHaveLength(0);
    } finally {
      clock.mockRestore();
    }
  });

  it('3-3 结案证明期间画布仍响应真实拖动，移动到红章后直射扣血', () => {
    const page = createPageSceneHarness(createDefaultRunConfig('3-3', 'engineers', 100002));
    page.sim.jumpToBossPhase2();
    const before = { ...page.sim.getSnapshot().boss!.metaPlaque! };
    expect(before.swipeUnlocked).toBe(false);
    const dx = (before.sealX - before.startPlayerX) / computeSwipeDeltaX(1, 390, '48');
    page.onPointerDown({ pointerId: 1, clientX: 195 });
    page.onPointerMove({ pointerId: 1, clientX: 195 + dx });
    for (let i = 0; i < 60; i++) page.sim.step(1 / 60);
    const after = page.sim.getSnapshot().boss!.metaPlaque!;
    expect(after.swipeUnlocked).toBe(true);
    expect(after.hp).toBeLessThan(before.hp);
  });

  it('P1-07：真实原型 handlePointerDown/handlePointerMove 在延迟派发、合并事件与异常 timeStamp 下跨帧率严格一致', () => {
    const rawSwipes: Array<{ atMs: number; dx: number }> = [{ atMs: 3, dx: -31 }];
    for (const [startMs, dir] of [
      [1001, 1],
      [3017, -1],
      [6018, 1],
    ] as const) {
      for (let k = 0; k < 6; k += 1) {
        rawSwipes.push({ atMs: startMs + (k * 1000) / 60, dx: dir * 32 });
      }
    }

    const runScenario = (mode: 'smooth60' | 'delayedHitch60' | 'coalescedHitch60' | 'preRaf20' | 'preRaf30') => {
      let nowMs = 0;
      const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      try {
        const page = createPageSceneHarness(100002);
        page.startGame({ timeStamp: 0 });
        let curX = 195;
        page.onPointerDown({ pointerId: 1, clientX: curX, timeStamp: 0 });

        const hz = mode === 'preRaf20' ? 20 : mode === 'preRaf30' ? 30 : 60;
        const frameMs = 1000 / hz;
        const totalFrames = Math.round(10 * hz);
        let idx = 0;

        for (let f = 1; f <= totalFrames; f += 1) {
          const rafMs = f * frameMs;
          if ((mode === 'delayedHitch60' || mode === 'coalescedHitch60') && rafMs > 800.1 && rafMs < 1049.9) {
            continue;
          }
          const due: Array<{ atMs: number; dx: number }> = [];
          while (idx < rawSwipes.length && rawSwipes[idx]!.atMs <= rafMs + 1e-6) {
            due.push(rawSwipes[idx]!);
            idx += 1;
          }
          if (due.length > 0) {
            if (mode === 'coalescedHitch60' && rafMs >= 1049 && rafMs <= 1051) {
              nowMs = 1049;
              const samples = due.map((ev) => {
                curX += ev.dx;
                return { clientX: curX, timeStamp: ev.atMs };
              });
              page.onPointerMove({
                pointerId: 1,
                clientX: curX,
                timeStamp: 1049,
                getCoalescedEvents: () => samples,
              });
            } else {
              for (const ev of due) {
                nowMs =
                  mode === 'delayedHitch60' && rafMs >= 1049 && rafMs <= 1051
                    ? 1049
                    : mode === 'preRaf20' || mode === 'preRaf30'
                      ? Math.max(ev.atMs, rafMs - 1)
                      : ev.atMs;
                curX += ev.dx;
                page.onPointerMove({ pointerId: 1, clientX: curX, timeStamp: ev.atMs });
              }
            }
          }
          nowMs = rafMs;
          page.stepRaf(rafMs);
        }

        const s = page.sim.getSnapshot();
        return {
          troops: s.troopCount,
          kills: s.kills,
          score: s.score,
          gatesFlipped: s.gatesFlipped,
          damageTakenCount: s.damageTakenCount,
        };
      } finally {
        perfSpy.mockRestore();
      }
    };

    const ref60 = runScenario('smooth60');
    expect(runScenario('delayedHitch60'), '1.049s 延迟派发必须与正常 60Hz 完全一致').toEqual(ref60);
    expect(runScenario('coalescedHitch60'), 'getCoalescedEvents 合并输入必须与正常 60Hz 完全一致').toEqual(ref60);
    expect(runScenario('preRaf20'), '20Hz 帧前延迟派发必须与正常 60Hz 完全一致').toEqual(ref60);
    expect(runScenario('preRaf30'), '30Hz 帧前延迟派发必须与正常 60Hz 完全一致').toEqual(ref60);

    // 异常 timeStamp（0 / NaN / 旧版 epoch 毫秒）安全回退到 performance.now()
    const mockNow = 1234.5;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => mockNow);
    try {
      const page = createPageSceneHarness(100002);
      expect(page.resolveEventTimeMs({ timeStamp: 0 })).toBe(1234.5);
      expect(page.resolveEventTimeMs({ timeStamp: Number.NaN })).toBe(1234.5);
      expect(page.resolveEventTimeMs({ timeStamp: 1765000000000 })).toBe(1234.5);
      expect(page.resolveEventTimeMs({ timeStamp: 1200.25 })).toBe(1200.25);
    } finally {
      spy.mockRestore();
    }
  });

  it('P1-07 Round 6 反例 A & B：React 暂停按钮与封面开局按钮传递原生事件时间戳，20/30/60/90/120Hz 战果与事件完全一致且时钟单调不回退', () => {
    // 反例 A：种子 100008，无转向，30ms 开局，暂停点击 timeStamp=3905ms 安排在各自下一帧 RAF 前 0.1ms 派发
    const runCounterexampleA = (hz: number) => {
      let nowMs = 0;
      const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      try {
        const page = createPageSceneHarness(100008);
        const frameMs = 1000 / hz;
        let started = false;
        let paused = false;
        for (let f = 1; f <= Math.ceil(4.2 * hz); f += 1) {
          const rafMs = f * frameMs;
          if (!started && 30 <= rafMs + 1e-6) {
            started = true;
            nowMs = 30;
            page.startGame({ timeStamp: 30 });
          }
          if (started && !paused && 3905 < rafMs + 1e-6) {
            paused = true;
            // 在各自下一帧 RAF 前 0.1ms 才执行 React 点击回调，保留真实点击 timeStamp = 3905
            nowMs = rafMs - 0.1;
            page.togglePause({ timeStamp: 3905 });
            break;
          }
          nowMs = rafMs;
          page.stepRaf(rafMs);
        }
        const s = page.sim.getSnapshot();
        const defeatVoices = page.deliveredEvents.filter(
          (ev) => ev.type === 'voice' && ev.lineId === 'route01_player_defeat',
        ).length;
        return {
          status: s.status,
          troops: s.troopCount,
          simClockSec: Number(page.sim.getLogicalClockSec().toFixed(4)),
          defeatVoices,
        };
      } finally {
        perfSpy.mockRestore();
      }
    };

    const refA = runCounterexampleA(60);
    expect(refA).toEqual({ status: 'paused', troops: 4, simClockSec: 3.8667, defeatVoices: 0 });
    for (const hz of [20, 30, 90, 120]) {
      expect(runCounterexampleA(hz), `${hz}Hz 反例 A 必须与 60Hz 完全一致`).toEqual(refA);
    }

    // 反例 B：种子 100002，封面点击 timeStamp=2011ms 延迟至下一帧 RAF 前 0.1ms 派发，后续相同滑动在墙钟 12s 读取结果
    const runCounterexampleB = (hz: number) => {
      let nowMs = 0;
      const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      try {
        const page = createPageSceneHarness(100002);
        const frameMs = 1000 / hz;
        const clickTs = 2011;
        const swipes: Array<{ atMs: number; dx: number }> = [{ atMs: clickTs + 303, dx: -31 }];
        for (const [offsetMs, dir] of [
          [1001, 1],
          [3017, -1],
          [6018, 1],
        ] as const) {
          for (let k = 0; k < 6; k += 1) {
            swipes.push({ atMs: clickTs + offsetMs + (k * 1000) / 60, dx: dir * 32 });
          }
        }
        let started = false;
        let downFired = false;
        let swipeIdx = 0;
        let curX = 195;

        for (let f = 1; f <= Math.round(12 * hz); f += 1) {
          const rafMs = f * frameMs;
          if (!started && clickTs <= rafMs + 1e-6) {
            started = true;
            nowMs = rafMs - 0.1;
            page.startGame({ timeStamp: clickTs });
          }
          if (started && !downFired && clickTs + 253 <= rafMs + 1e-6) {
            downFired = true;
            nowMs = rafMs - 0.1;
            page.onPointerDown({ pointerId: 1, clientX: curX, timeStamp: clickTs + 253 });
          }
          while (started && downFired && swipeIdx < swipes.length && swipes[swipeIdx]!.atMs <= rafMs + 1e-6) {
            const ev = swipes[swipeIdx]!;
            swipeIdx += 1;
            nowMs = rafMs - 0.1;
            curX += ev.dx;
            page.onPointerMove({ pointerId: 1, clientX: curX, timeStamp: ev.atMs });
          }
          nowMs = rafMs;
          page.stepRaf(rafMs);
        }

        const s = page.sim.getSnapshot();
        return {
          troops: s.troopCount,
          kills: s.kills,
          score: s.score,
          gatesFlipped: s.gatesFlipped,
          damageTakenCount: s.damageTakenCount,
          eventCount: page.deliveredEvents.length,
        };
      } finally {
        perfSpy.mockRestore();
      }
    };

    const refB = runCounterexampleB(60);
    expect(refB.troops).toBeGreaterThanOrEqual(4);
    expect(refB.kills).toBeGreaterThanOrEqual(14);
    expect(refB.gatesFlipped).toBeGreaterThanOrEqual(1);
    for (const hz of [20, 30, 90, 120]) {
      expect(runCounterexampleB(hz), `${hz}Hz 反例 B 必须与 60Hz 完全一致`).toEqual(refB);
    }

    // 单调时钟守卫：过旧点击时间戳不得导致已结算逻辑时钟回退
    let nowMs = 1000;
    const monoSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    try {
      const page = createPageSceneHarness(100002);
      page.startGame({ timeStamp: 1000 });
      nowMs = 1050;
      page.stepRaf(1050);
      const clockBeforePause = page.sim.getLogicalClockSec();
      // 传入早于已结算帧的暂停事件时间戳（1020 < 1050）
      nowMs = 1055;
      page.togglePause({ timeStamp: 1020 });
      expect(page.sim.getSnapshot().status).toBe('paused');
      expect(page.sim.getLogicalClockSec()).toBe(clockBeforePause);
      // 传入早于暂停结算时刻的恢复时间戳（1040 < 1050），单调锚点锁定 >= 1050
      nowMs = 1060;
      page.togglePause({ timeStamp: 1040 });
      expect(page.harness.lastRafMs).toBe(1050);
    } finally {
      monoSpy.mockRestore();
    }
  });

  it('P1-20：帧间暂停完整交付 courier_sos 剧情事件，且 5 秒长停顿后暂停不绕过长停顿保护', () => {
    const runPauseVoiceAtHz = (hz: number) => {
      let nowMs = 0;
      const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      try {
        const page = createPageSceneHarness(100006);
        const frameMs = 1000 / hz;
        let started = false;
        let paused = false;
        let resumed = false;
        const totalFrames = Math.ceil(5.0 * hz);
        for (let f = 1; f <= totalFrames; f += 1) {
          const rafMs = f * frameMs;
          if (!started && 6 <= rafMs + 1e-6) {
            started = true;
            nowMs = 6;
            page.startGame({ timeStamp: 6 });
          }
          if (started && !paused && 3118 <= rafMs + 1e-6) {
            paused = true;
            nowMs = 3118;
            page.togglePause({ timeStamp: 3118 });
          }
          if (paused && !resumed && 3589 <= rafMs + 1e-6) {
            resumed = true;
            nowMs = 3589;
            page.togglePause({ timeStamp: 3589 });
          }
          nowMs = rafMs;
          page.stepRaf(rafMs);
        }
        const s = page.sim.getSnapshot();
        const voices = page.deliveredEvents
          .filter((e): e is Extract<SimEvent, { type: 'voice' }> => e.type === 'voice')
          .map((e) => e.lineId);
        return { troops: s.troopCount, kills: s.kills, score: s.score, voices };
      } finally {
        perfSpy.mockRestore();
      }
    };

    const ref60 = runPauseVoiceAtHz(60);
    expect(ref60.voices).toContain('courier_sos');
    for (const hz of [6, 20, 30, 90, 120]) {
      const r = runPauseVoiceAtHz(hz);
      expect(r.voices, `${hz}Hz 帧间暂停不得丢失 courier_sos 剧情事件`).toContain('courier_sos');
      expect({ troops: r.troops, kills: r.kills, score: r.score }).toEqual({
        troops: ref60.troops,
        kills: ref60.kills,
        score: ref60.score,
      });
    }

    // 反例 B：种子 100008，3.65s 后停顿 5 秒，两种恢复顺序均安全暂停不暴毙
    const runLongStallPause = (pauseFirst: boolean) => {
      let nowMs = 0;
      const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      try {
        const page = createPageSceneHarness(100008);
        page.startGame({ timeStamp: 0 });
        for (let f = 1; f <= 219; f += 1) {
          nowMs = (f * 1000) / 60;
          page.stepRaf(nowMs);
        }
        nowMs += 5000;
        if (pauseFirst) {
          page.togglePause({ timeStamp: nowMs });
          page.stepRaf(nowMs + 16.67);
        } else {
          page.stepRaf(nowMs);
          page.togglePause({ timeStamp: nowMs });
        }
        const s = page.sim.getSnapshot();
        return {
          status: s.status,
          troops: s.troopCount,
          simClockSec: Number(page.sim.getLogicalClockSec().toFixed(4)),
        };
      } finally {
        perfSpy.mockRestore();
      }
    };

    const rafFirst = runLongStallPause(false);
    const pauseFirst = runLongStallPause(true);
    expect(rafFirst.status).toBe('paused');
    expect(pauseFirst.status).toBe('paused');
    expect(pauseFirst.troops).toBeGreaterThan(0);
    expect(pauseFirst).toEqual(rafFirst);
  });

  it('P1-16 Round 6：多逻辑步与 250ms/350ms 卡顿（反例 A/B/C 及 20/30/60/90/120Hz）零冲突且有效战术浮字真实可见', () => {
    const runBossTacticAudit = (cfg: {
      seed: number;
      core: M1CoreBuildId;
      syn: M1SynergyId;
      p2Hz: number;
      hitchAtElapsedSec?: number;
      hitchDurationMs?: number;
    }) => {
      let nowMs = 0;
      const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
      try {
        const page = createPageSceneHarness(cfg.seed);
        page.startGame({ timeStamp: 0 });

        let latestHud: M1Snapshot = page.sim.getSnapshot();
        let prevBossKey = 'none';
        let activeCallouts: Array<ProjectedCallout & { expiresAt: number }> = [];

        (page.harness.callbacks as {
          onHudUpdate: (s: M1Snapshot) => void;
          onCallouts: (items: ProjectedCallout[]) => void;
        }).onHudUpdate = (snap) => {
          const nextKey = getBossTacticStateKey(snap.boss);
          if (nextKey !== prevBossKey) {
            prevBossKey = nextKey;
            activeCallouts = activeCallouts.filter((c) => c.category !== 'boss_tactic');
          }
          latestHud = snap;
        };
        (page.harness.callbacks as { onCallouts: (items: ProjectedCallout[]) => void }).onCallouts = (items) => {
          const alive = activeCallouts.filter(
            (c) => c.expiresAt > nowMs && (c.category !== 'boss_tactic' || c.tacticKey === prevBossKey),
          );
          if (items.some((it) => it.inBossFight)) {
            const incoming = items[0]!;
            if (incoming.category === 'boss_tactic' && incoming.tacticKey !== prevBossKey) {
              activeCallouts = alive.slice(-1);
              return;
            }
            activeCallouts = [{ ...incoming, expiresAt: nowMs + 660 }];
          } else {
            activeCallouts = [...alive, ...items.map((it) => ({ ...it, expiresAt: nowMs + 760 }))].slice(-2);
          }
        };

        let conflictSteps = 0;
        let sawBossTacticDisplayed = 0;
        let hitchTriggered = false;
        let hudAccumMs = 0;

        for (let frame = 1; frame <= 60 * 190; frame += 1) {
          const pre = page.sim.getSnapshot();
          if (pre.status === 'victory' || pre.status === 'defeat') break;
          if (pre.status === 'choosing') {
            page.selectProtocol(pre.checkpointTier === 1 ? cfg.core : cfg.syn, { timeStamp: nowMs });
            continue;
          }

          page.sim.setTargetX(decideBossAuditTarget(pre, cfg.core));
          if (shouldTriggerOvercontrolBurst(pre)) page.sim.triggerOvercontrolBurst();

          const inP2 = Boolean(pre.boss?.active && pre.boss.phase === 2);
          let stepMs = inP2 ? 1000 / cfg.p2Hz : 1000 / 60;
          if (
            cfg.hitchAtElapsedSec !== undefined &&
            cfg.hitchDurationMs !== undefined &&
            !hitchTriggered &&
            pre.elapsed >= cfg.hitchAtElapsedSec - 1e-4
          ) {
            hitchTriggered = true;
            stepMs = cfg.hitchDurationMs;
          }

          nowMs += stepMs;
          hudAccumMs += stepMs;
          const post = page.stepRaf(nowMs);
          if (hudAccumMs >= 66.67) {
            hudAccumMs = 0;
            (page.harness.callbacks as { onHudUpdate: (s: M1Snapshot) => void }).onHudUpdate(post);
          }

          if (post.boss?.active && post.boss.phase === 2) {
            const b = post.boss;
            const liveKey = getBossTacticStateKey(b);
            const hudKey = getBossTacticStateKey(latestHud.boss);
            const visibleTactics = activeCallouts.filter(
              (c) => c.expiresAt > nowMs && c.category === 'boss_tactic' && c.tacticKey === hudKey,
            );
            for (const vc of visibleTactics) {
              sawBossTacticDisplayed += 1;
              const hudDir = getBossHudDirective(b);
              const leftShielded = b.shieldVisualX <= -0.95;
              const rightShielded = b.shieldVisualX >= 0.95;
              const asksAttackLeft = vc.text.includes('打左电容') && !vc.text.includes('诱盾');
              const asksAttackRight = vc.text.includes('打右电容') && !vc.text.includes('诱盾');
              const conflictsShield = (leftShielded && asksAttackLeft) || (rightShielded && asksAttackRight);
              const conflictsDestroyed = (b.capLeftBroken && asksAttackLeft) || (b.capRightBroken && asksAttackRight);
              const conflictsHud =
                liveKey !== hudKey ||
                (hudDir.includes('切右诱盾') && asksAttackLeft) ||
                (hudDir.includes('切左诱盾') && asksAttackRight);
              if (conflictsShield || conflictsDestroyed || conflictsHud) {
                conflictSteps += 1;
              }
            }
          }
        }
        return { conflictSteps, sawBossTacticDisplayed, hitchTriggered };
      } finally {
        perfSpy.mockRestore();
      }
    };

    // 反例 A：100091 工程×扩流，在 Boss 二阶段中段（91.2s）插入 250ms 卡顿帧
    const caseA = runBossTacticAudit({
      seed: 100091,
      core: 'missile_turrets',
      syn: 'twin_barrages',
      p2Hz: 60,
      hitchAtElapsedSec: 91.2,
      hitchDurationMs: 250,
    });
    expect(caseA.hitchTriggered).toBe(true);
    expect(caseA.conflictSteps, '反例 A（100091 250ms 卡顿）冲突必须为 0').toBe(0);
    expect(caseA.sawBossTacticDisplayed, '反例 A 必须保留有效战术浮字显示').toBeGreaterThan(0);

    // 反例 B：100000 工程×电弧，92.350s 插入 350ms 卡顿帧
    const caseB = runBossTacticAudit({
      seed: 100000,
      core: 'missile_turrets',
      syn: 'chain_overload',
      p2Hz: 60,
      hitchAtElapsedSec: 92.35,
      hitchDurationMs: 350,
    });
    expect(caseB.hitchTriggered).toBe(true);
    expect(caseB.conflictSteps, '反例 B（100000 350ms 卡顿）冲突必须为 0').toBe(0);
    expect(caseB.sawBossTacticDisplayed, '反例 B 必须保留有效战术浮字显示').toBeGreaterThan(0);

    // 反例 C：100040 机甲×电弧，稳定 20Hz，以及 30/60/90/120Hz 全帧率矩阵
    for (const p2Hz of [20, 30, 60, 90, 120]) {
      const caseC = runBossTacticAudit({
        seed: 100040,
        core: 'heavy_mech_flak',
        syn: 'chain_overload',
        p2Hz,
      });
      expect(caseC.conflictSteps, `反例 C（100040 ${p2Hz}Hz）冲突必须为 0`).toBe(0);
      expect(caseC.sawBossTacticDisplayed, `反例 C（100040 ${p2Hz}Hz）必须有真实有效战术浮字进入显示`).toBeGreaterThan(0);
    }

    // 直接断言 projectCallouts 拒绝过期 tacticKey，绝不用最终 bossTacticKey 覆写旧文案
    const page = createPageSceneHarness(100040);
    page.projectCallouts(
      [
        {
          id: 999,
          x: -1.5,
          y: 2.2,
          z: -11,
          text: '右电容已毁 · 切左打左电容!',
          tone: 'gold',
          category: 'boss_tactic',
          tacticKey: '2:1:0:0:0:0',
        },
      ],
      false,
      true,
      '2:1:0:1:0:0',
    );
    expect(page.projectedBatches.length, 'projectCallouts 必须直接丢弃生成态与终态不匹配的 boss_tactic').toBe(0);
  }, 60_000);

  it.each([
    ['defeat', false, true],
    ['victory', true, true],
    ['victory', false, false],
  ] as const)('3-3 战役 %s 后同种子选项为 %s，保留继承状态为 %s', (status, sameSeed, inherited) => {
    const page = createPageSceneHarness(100000);
    const progress = createFreshCampaignProgression({
      campaignId: 'final', stageId: '3-3', squadId: 'couriers', stageSeed: 100000,
    });
    const config = {
      ...createDefaultRunConfig('3-3', progress.squadId, progress.stageSeed),
      campaignProgression: toCampaignCarryOverConfig(progress), runId: 'final-sortie',
    };
    (page.harness.loadStage as PlayableFirstScene['loadStage'])(config, true, 1000);
    page.sim.reset(status, config);
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      page.restartGame(sameSeed, 2000);
    } finally {
      random.mockRestore();
    }
    const next = page.sim.getSnapshot();
    expect(next).toMatchObject({
      status: 'playing', stageId: '3-3', startingSquadId: 'couriers',
      campaignInherited: inherited, campaignId: inherited ? 'final' : null,
    });
    expect(next.runId).not.toBe(config.runId);
    expect(next.runSeed === config.seed).toBe(inherited);
  });

  it('P0-01/P0-02/P0-03：调试跳关重开保留 debugTainted；每日异常与全城越权节点重开锁定原种子且生成全新 runId', () => {
    const page = createPageSceneHarness(404101);
    const loadStage = page.harness.loadStage as (
      cfg: {
        stageId: '1-1' | '2-3' | '3-3';
        squadId: 'engineers' | 'couriers' | 'electricians';
        seed: number;
        mode: 'campaign' | 'daily_breach' | 'overcontrol_run';
        rulesetVersion: string;
        contentVersion: string;
        ascensionLevel: 0 | 1 | 2 | 3 | 4 | 5;
      },
      autoStart: boolean,
      ev?: number,
      opts?: { debugTainted?: boolean },
    ) => void;
    const getCurrentRunId = page.harness.getCurrentRunId as () => string;
    const isTainted = page.harness.isCurrentRunDebugTainted as () => boolean;

    // 1) P0-01：调试跳转 3-3 -> 重开后依然保持 debugTainted = true，绝不洗白
    loadStage(
      {
        stageId: '3-3',
        squadId: 'engineers',
        seed: 404101,
        mode: 'campaign',
        rulesetVersion: '2.0.0',
        contentVersion: '2.0.0',
        ascensionLevel: 0,
      },
      true,
      1000,
      { debugTainted: true },
    );
    expect(isTainted()).toBe(true);
    expect(page.sim.getSnapshot().debugTainted).toBe(true);
    const runId1 = getCurrentRunId();

    page.restartGame(false, 2000);
    expect(isTainted()).toBe(true);
    expect(page.sim.getSnapshot().debugTainted).toBe(true);
    expect(getCurrentRunId()).not.toBe(runId1);

    // 2) P0-02：每日异常重开必须锁定原固定种子，绝不漂移
    loadStage(
      {
        stageId: '2-3',
        squadId: 'electricians',
        seed: 778899,
        mode: 'daily_breach',
        rulesetVersion: '2.0.0',
        contentVersion: '2.0.0',
        ascensionLevel: 2,
      },
      true,
      3000,
    );
    expect(isTainted()).toBe(false);
    const dailyRunId1 = getCurrentRunId();
    page.restartGame(false, 4000);
    expect(page.sim.getSnapshot().runSeed).toBe(778899);
    expect(page.sim.getSnapshot().runMode).toBe('daily_breach');
    expect(getCurrentRunId()).not.toBe(dailyRunId1);

    // 3) P0-03：全城越权节点重开必须锁定节点原种子与节点 runId，确保 completeRunNode 严格校验通过
    loadStage(
      {
        stageId: '1-1',
        squadId: 'couriers',
        seed: 551122,
        mode: 'overcontrol_run',
        runId: 'oc-run-551122-node-0',
        rulesetVersion: '2.0.0',
        contentVersion: '2.0.0',
        ascensionLevel: 0,
      } as Parameters<typeof loadStage>[0] & { runId: string },
      true,
      5000,
    );
    page.restartGame(false, 6000);
    expect(page.sim.getSnapshot().runSeed).toBe(551122);
    expect(page.sim.getSnapshot().runMode).toBe('overcontrol_run');
    expect(page.sim.getSnapshot().runId).toBe('oc-run-551122-node-0');
    expect(page.sim.getSnapshot().startingSquadId).toBe('couriers');
  });

  it('R2-P0-01：仅完成第 1 幕的存档试炼（seed 700000）全周期保持 2 节点、独立计分且再战绝不越权进 6 节点', async () => {
    const act1OnlySave: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2', '1-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
      unlockedSquads: ['engineers', 'couriers'],
      campaignFlags: {
        ...createDefaultCampaignSaveV2().campaignFlags,
        workshopUnlocked: true,
        act1TrialUnlocked: true,
        patchSystemUnlocked: false,
        endgameModesUnlocked: false,
        overcontrolRunBestNodes: 0,
        overcontrolRunClears: 0,
        act1TrialBestNodes: 0,
        act1TrialClears: 0,
      },
    };

    let storedSave: CampaignSaveV2 | null = structuredClone(act1OnlySave);
    let storedRun: OvercontrolRunSave | null = null;
    const io = {
      persistSave: (s: CampaignSaveV2) => {
        storedSave = structuredClone(s);
        return true;
      },
      readBackSave: () => (storedSave ? structuredClone(storedSave) : null),
      saveRun: (r: OvercontrolRunSave) => {
        storedRun = structuredClone(r);
        return true;
      },
      loadRun: () => (storedRun ? structuredClone(storedRun) : null),
      clearRun: () => {
        storedRun = null;
        return true;
      },
      nowIso: () => '2026-12-16T00:00:00.000Z',
    };

    // 1) 未通 3-3 时直接尝试开启 6 节点正式连闯必须被拒绝
    const blockedFull = await startAuthorizedOvercontrolRun(
      act1OnlySave,
      { seed: 700000, squadId: 'engineers', ascension: 0 },
      io,
    );
    expect(blockedFull.ok).toBe(false);
    expect(blockedFull.run).toBeNull();
    expect(storedRun).toBeNull();

    // 2) 开启合法的 2 节点第 1 幕越权试炼（seed 700000）
    const started = await startAuthorizedOvercontrolRun(
      act1OnlySave,
      { seed: 700000, squadId: 'engineers', ascension: 0, trialActOnly: 'act1', runId: 'trial-700000-r3' },
      io,
    );
    expect(started.ok).toBe(true);
    expect(started.run?.totalNodes).toBe(2);
    expect(started.run?.trialActOnly).toBe('act1');

    // 节点 0（1-1）胜利 -> 推进到幕间 currentNodeIndex=1，只记入试炼最远节点，不污染正式 6 节点
    let run = (await advanceOvercontrolIntermissionStep(
      act1OnlySave,
      started.run!,
      { kind: 'select_route', stageId: '1-1' },
      io,
    )).nextRun!;
    const cfg0 = buildRunConfig(run);
    const sim0 = new M1CoreSimulation(cfg0);
    const snap0: M1Snapshot = { ...sim0.getSnapshot(), status: 'victory', rank: 'A', score: 3200, kills: 35, elapsed: 48 };
    const profile = sim0.getBehaviorProfile();

    const v0 = await settleRunVictorySession({
      save: act1OnlySave,
      activeRun: run,
      debugRunPreview: null,
      activeDaily: null,
      snap: snap0,
      isTainted: false,
      profile,
      fallbackRunId: cfg0.runId!,
      io,
    });
    expect(v0.openIntermission).toBe(true);
    expect(v0.nextActiveRun?.currentNodeIndex).toBe(1);
    expect(v0.nextActiveRun?.totalNodes).toBe(2);
    expect(v0.nextSave.campaignFlags.act1TrialBestNodes).toBe(1);
    expect(v0.nextSave.campaignFlags.overcontrolRunBestNodes).toBe(0);
    expect(v0.nextSave.campaignFlags.overcontrolRunClears).toBe(0);

    // 3) 刷新恢复：依然保持 2 节点试炼
    const restored = await restoreAuthorizedOvercontrolRun(v0.nextSave, io);
    expect(restored.run?.currentNodeIndex).toBe(1);
    expect(restored.run?.totalNodes).toBe(2);
    expect(restored.run?.trialActOnly).toBe('act1');

    // 节点 1（1-3）胜利 -> 试炼全通 2/2，独立递增 act1TrialClears，正式 overcontrolRunClears 仍为 0！
    run = (await advanceOvercontrolIntermissionStep(
      v0.nextSave,
      restored.run!,
      { kind: 'select_route', stageId: '1-3' },
      io,
    )).nextRun!;
    const cfg1 = buildRunConfig(run);
    const sim1 = new M1CoreSimulation(cfg1);
    const snap1: M1Snapshot = { ...sim1.getSnapshot(), status: 'victory', rank: 'S', score: 5400, kills: 42, elapsed: 62 };

    const v1 = await settleRunVictorySession({
      save: v0.nextSave,
      activeRun: run,
      debugRunPreview: null,
      activeDaily: null,
      snap: snap1,
      isTainted: false,
      profile,
      fallbackRunId: cfg1.runId!,
      io,
    });
    expect(v1.nextActiveRun).toBeNull();
    expect(storedRun).toBeNull();
    expect(v1.finishedRunKind).toBe('trial_act1');
    expect(v1.victoryInfo?.overcontrolRunTotalNodes).toBe(2);
    expect(v1.nextSave.campaignFlags.act1TrialClears).toBe(1);
    expect(v1.nextSave.campaignFlags.act1TrialBestNodes).toBe(2);
    expect(v1.nextSave.campaignFlags.overcontrolRunClears).toBe(0);
    expect(v1.nextSave.campaignFlags.overcontrolRunBestNodes).toBe(0);

    // 4) 结算页点击重新开始：必须保持 2 节点试炼，绝不可越权创建 6 节点！
    const restartTrialMode = resolveOvercontrolRestartTrialMode(v1.nextSave, v1.finishedRunKind);
    expect(restartTrialMode).toBe('act1');
    const rerun = await startAuthorizedOvercontrolRun(
      v1.nextSave,
      { seed: 700001, squadId: 'engineers', ascension: 0, trialActOnly: restartTrialMode },
      io,
    );
    expect(rerun.ok).toBe(true);
    expect(rerun.run?.totalNodes).toBe(2);
    expect(rerun.run?.trialActOnly).toBe('act1');
  });

  it('R2-P0-02：每日异常（2026-12-16/963115）返回中枢切队按空格绝不替换指定小队，过期连闯节点战败绝不删断点或发奖', async () => {
    const daily = createDailyBreachDefinition('2026-12-16');
    expect(daily.seed).toBe(963115);
    expect(daily.stageId).toBe('3-3');
    expect(daily.squadId).toBe('engineers');

    // 反例 A：通过真实 PlayableFirstScene.prototype 复现 每日出击 -> 暂停 -> 返回大厅 -> 切阿驰 -> 按空格
    const page = createPageSceneHarness(daily.seed);
    let quickDeployCalls = 0;
    (page.harness.callbacks as Record<string, unknown>).onRequestQuickDeploy = () => {
      quickDeployCalls += 1;
    };
    const loadStage = page.harness.loadStage as (cfg: unknown, autoStart: boolean, ev?: number) => void;
    const returnToHub = page.harness.returnToHub as () => void;
    const setStartingSquad = page.harness.setStartingSquad as (sq: 'engineers' | 'couriers') => void;

    loadStage(daily.runConfig, true, 100);
    expect(page.sim.getSnapshot().runMode).toBe('daily_breach');
    expect(page.sim.getSnapshot().startingSquadId).toBe('engineers');

    page.togglePause(200);
    returnToHub();
    expect(page.harness.activeRunConfig).toBeNull();
    expect(page.sim.getSnapshot().runMode).toBe('campaign');

    setStartingSquad('couriers');
    page.onKeyDown({ key: ' ', timeStamp: 300 });
    expect(quickDeployCalls).toBe(1);
    expect(page.sim.getSnapshot().status).toBe('ready');
    expect(page.sim.getSnapshot().runMode).toBe('campaign');

    // 即使在页面结算层强行提交被篡改小队的每日胜利快照（couriers 替代 engineers），也必须被严格拒签且不写入 dailyRecords！
    const endgameSave: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      unlockedSquads: ['engineers', 'couriers', 'electricians'],
      campaignFlags: {
        ...createDefaultCampaignSaveV2().campaignFlags,
        workshopUnlocked: true,
        act1TrialUnlocked: true,
        patchSystemUnlocked: true,
        endgameModesUnlocked: true,
        highestAscensionUnlocked: 3,
      },
    };
    const forgedDailySim = new M1CoreSimulation({ ...daily.runConfig, squadId: 'couriers' });
    const forgedSnap: M1Snapshot = {
      ...forgedDailySim.getSnapshot(),
      status: 'victory',
      rank: 'S',
      score: 7747,
      kills: 80,
      elapsed: 120,
      runId: 'forged-daily-swap-squad',
    };
    const dailyOut = await settleRunVictorySession({
      save: endgameSave,
      activeRun: null,
      debugRunPreview: null,
      activeDaily: {
        challengeId: daily.challengeId,
        dateUtc: daily.dateUtc,
        seed: daily.seed,
        targetedPatchId: daily.targetedPatchId,
        rulesetVersion: RULESET_VERSION,
        contentVersion: CONTENT_VERSION,
      },
      snap: forgedSnap,
      isTainted: false,
      profile: forgedDailySim.getBehaviorProfile(),
      fallbackRunId: 'forged-daily-swap-squad',
      io: { persistSave: () => true },
    });
    expect(dailyOut.nextSave.dailyRecords).toHaveLength(0);
    expect(dailyOut.victoryInfo?.persistenceState).toBe('skipped');
    expect(dailyOut.victoryInfo?.earnedScrap).toBe(0);

    // 反例 B：种子 700000 试炼节点 0 已推进到 currentNodeIndex=1 后，旧节点 0 战败快照绝不得销毁断点或发放零件
    let trialSave = endgameSave;
    let clearCalls = 0;
    let storedRun: OvercontrolRunSave | null = null;
    const io = {
      persistSave: (s: CampaignSaveV2) => { trialSave = s; return true; },
      readBackSave: () => trialSave,
      saveRun: (r: OvercontrolRunSave) => {
        storedRun = structuredClone(r);
        return true;
      },
      loadRun: () => storedRun,
      clearRun: () => {
        clearCalls += 1;
        storedRun = null;
        return true;
      },
      nowIso: () => '2026-12-16T00:00:00.000Z',
    };
    const trial = (await startAuthorizedOvercontrolRun(
      endgameSave,
      { seed: 700000, squadId: 'engineers', ascension: 0, trialActOnly: 'act1', runId: 'trial-stale-defeat' },
      io,
    )).run!;
    const node0Run = (await advanceOvercontrolIntermissionStep(
      endgameSave,
      trial,
      { kind: 'select_route', stageId: '1-1' },
      io,
    )).nextRun!;
    const node0Cfg = buildRunConfig(node0Run);
    const node0Sim = new M1CoreSimulation(node0Cfg);
    const afterNode0Win = await settleRunVictorySession({
      save: endgameSave,
      activeRun: node0Run,
      debugRunPreview: null,
      activeDaily: null,
      snap: { ...node0Sim.getSnapshot(), status: 'victory', rank: 'A', score: 2500, kills: 20, elapsed: 40 },
      isTainted: false,
      profile: node0Sim.getBehaviorProfile(),
      fallbackRunId: node0Cfg.runId!,
      io,
    });
    expect(afterNode0Win.nextActiveRun?.phase).toBe('intermission');
    expect(afterNode0Win.nextActiveRun?.currentNodeIndex).toBe(1);

    const staleDefeatOut = await settleRunDefeatSession({
      save: afterNode0Win.nextSave,
      activeRun: afterNode0Win.nextActiveRun,
      debugRunPreview: null,
      snap: { ...node0Sim.getSnapshot(), status: 'defeat', progress: 0.4, kills: 10 },
      isTainted: false,
      fallbackRunId: node0Cfg.runId!,
      io,
    });
    expect(staleDefeatOut.ignoredStaleRun).toBe(true);
    expect(staleDefeatOut.earnedScrap).toBe(0);
    expect(clearCalls).toBe(0);
    expect(staleDefeatOut.nextActiveRun?.currentNodeIndex).toBe(1);
    expect((storedRun as OvercontrolRunSave | null)?.currentNodeIndex).toBe(1);
    expect(staleDefeatOut.nextSave.offlineScrap).toBe(afterNode0Win.nextSave.offlineScrap);
  });

  it('R2-P0-03：连闯最终胜利双 key 故障注入（删断点失败 + 刷新 + 100 次重复结算幂等；主档写入/回读失败保留断点）', async () => {
    const endgameSave: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      unlockedSquads: ['engineers', 'couriers', 'electricians'],
      campaignFlags: {
        ...createDefaultCampaignSaveV2().campaignFlags,
        workshopUnlocked: true,
        act1TrialUnlocked: true,
        patchSystemUnlocked: true,
        endgameModesUnlocked: true,
        highestAscensionUnlocked: 3,
      },
    };

    // 构造一个已推进到最后一节点（第 2 节点 1-3）的试炼断点
    let authorizedSave = endgameSave;
    const initRun = (await startAuthorizedOvercontrolRun(
      endgameSave,
      { seed: 700000, squadId: 'engineers', ascension: 0, trialActOnly: 'act1', runId: 'fault-inject-run' },
      { saveRun: () => false, persistSave: save => {authorizedSave=save;return true;}, readBackSave: () => authorizedSave, loadRun: () => null },
    )).run!;
    const n0 = selectRunRoute(initRun, '1-1');
    const c0 = buildRunConfig(n0);
    const s0 = new M1CoreSimulation(c0);
    const mid = await settleRunVictorySession({
      save: endgameSave,
      activeRun: n0,
      debugRunPreview: null,
      activeDaily: null,
      snap: { ...s0.getSnapshot(), status: 'victory', rank: 'A', score: 2600, kills: 20, elapsed: 40 },
      isTainted: false,
      profile: s0.getBehaviorProfile(),
      fallbackRunId: c0.runId!,
      io: { persistSave: () => true, readBackSave: () => authorizedSave, loadRun: () => n0, saveRun: () => false, nowIso: () => '2026-12-16T00:00:00.000Z' },
    });
    const finalNodeRun = selectRunRoute(mid.nextActiveRun!, '1-3');
    const finalCfg = buildRunConfig(finalNodeRun);
    const finalSim = new M1CoreSimulation(finalCfg);
    const finalSnap: M1Snapshot = {
      ...finalSim.getSnapshot(),
      status: 'victory',
      rank: 'S',
      score: 5800,
      kills: 45,
      elapsed: 60,
    };

    // 场景 B：主存档写入失败 -> 绝不能删除活动断点！
    let clearCallsB = 0;
    let storedRunB: OvercontrolRunSave | null = structuredClone(finalNodeRun);
    const outB = await settleRunVictorySession({
      save: mid.nextSave,
      activeRun: finalNodeRun,
      debugRunPreview: null,
      activeDaily: null,
      snap: finalSnap,
      isTainted: false,
      profile: finalSim.getBehaviorProfile(),
      fallbackRunId: finalCfg.runId!,
      io: {
        persistSave: () => false,
        readBackSave: () => mid.nextSave,
        loadRun: () => storedRunB,
        clearRun: () => {
          clearCallsB += 1;
          storedRunB = null;
          return true;
        },
        nowIso: () => '2026-12-16T00:00:00.000Z',
      },
    });
    expect(clearCallsB).toBe(0);
    expect(storedRunB).not.toBeNull();
    expect(outB.nextActiveRun).not.toBeNull();
    expect(outB.victoryInfo?.persistenceState).toBe('session_only');

    // 场景 C：主存档 write 返回 true 但回读未验证到 settlementId -> 同样不得删除断点！
    let clearCallsC = 0;
    const outC = await settleRunVictorySession({
      save: mid.nextSave,
      activeRun: finalNodeRun,
      debugRunPreview: null,
      activeDaily: null,
      snap: finalSnap,
      isTainted: false,
      profile: finalSim.getBehaviorProfile(),
      fallbackRunId: finalCfg.runId!,
      io: {
        persistSave: () => true,
        readBackSave: () => structuredClone(mid.nextSave),
        loadRun: () => finalNodeRun,
        clearRun: () => {
          clearCallsC += 1;
          return true;
        },
        nowIso: () => '2026-12-16T00:00:00.000Z',
      },
    });
    expect(clearCallsC).toBe(0);
    expect(outC.nextActiveRun).not.toBeNull();
    expect(outC.victoryInfo?.persistenceState).toBe('session_only');

    // 场景 A：主存档写入+回读成功，但删除断点失败 -> 刷新恢复自动清理，且同一轮重复结算 100 次零件与次数只增 1 次！
    let persistedMainA: CampaignSaveV2 = structuredClone(mid.nextSave);
    let lingeringCheckpoint: OvercontrolRunSave | null = structuredClone(finalNodeRun);
    let allowClearA = false;
    const ioA = {
      persistSave: (s: CampaignSaveV2) => {
        persistedMainA = structuredClone(s);
        return true;
      },
      readBackSave: () => structuredClone(persistedMainA),
      loadRun: () => (lingeringCheckpoint ? structuredClone(lingeringCheckpoint) : null),
      clearRun: () => {
        if (!allowClearA) return false;
        lingeringCheckpoint = null;
        return true;
      },
      nowIso: () => '2026-12-16T00:00:00.000Z',
    };

    const firstSettle = await settleRunVictorySession({
      save: persistedMainA,
      activeRun: finalNodeRun,
      debugRunPreview: null,
      activeDaily: null,
      snap: finalSnap,
      isTainted: false,
      profile: finalSim.getBehaviorProfile(),
      fallbackRunId: finalCfg.runId!,
      io: ioA,
    });
    const scrapAfterFirst = firstSettle.nextSave.offlineScrap;
    expect(firstSettle.victoryInfo?.earnedScrap).toBeGreaterThan(0);
    expect(firstSettle.nextSave.campaignFlags.act1TrialClears).toBe(1);
    expect(lingeringCheckpoint).not.toBeNull();

    // 重复结算 100 次（模拟断点删除失败反复重放末节点），零件与次数必须零增长！
    let currentSave = firstSettle.nextSave;
    for (let k = 0; k < 100; k += 1) {
      const replay = await settleRunVictorySession({
        save: currentSave,
        activeRun: finalNodeRun,
        debugRunPreview: null,
        activeDaily: null,
        snap: finalSnap,
        isTainted: false,
        profile: finalSim.getBehaviorProfile(),
        fallbackRunId: finalCfg.runId!,
        io: ioA,
      });
      currentSave = replay.nextSave;
      expect(replay.victoryInfo?.earnedScrap).toBe(0);
    }
    expect(currentSave.offlineScrap).toBe(scrapAfterFirst);
    expect(currentSave.campaignFlags.act1TrialClears).toBe(1);

    // 刷新页面恢复时，自动识别已结算断点并执行安全清理，禁止再次进入末节点
    allowClearA = true;
    const reloadCheck = await restoreAuthorizedOvercontrolRun(currentSave, ioA);
    expect(reloadCheck.cleanedSettled).toBe(true);
    expect(reloadCheck.run).toBeNull();
    expect(lingeringCheckpoint).toBeNull();
  });

  it('R3-P0-01：连闯整轮胜败互斥事务（败→胜 / 胜→败 / 战败主档失败留断点 / 胜利写盘成功但回读失败不被后续战败覆盖）', async () => {
    const act1Save: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2', '1-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
      unlockedSquads: ['engineers', 'couriers'],
      campaignFlags: {
        ...createDefaultCampaignSaveV2().campaignFlags,
        workshopUnlocked: true,
        act1TrialUnlocked: true,
        patchSystemUnlocked: false,
        endgameModesUnlocked: false,
      },
    };

    const prepareFinalNode = async (runId: string) => {
      let diskRun: OvercontrolRunSave | null = null;
      let diskSave: CampaignSaveV2 = structuredClone(act1Save);
      const baseIo = {
        persistSave: (s: CampaignSaveV2) => {
          diskSave = structuredClone(s);
          return true;
        },
        readBackSave: () => structuredClone(diskSave),
        saveRun: (r: OvercontrolRunSave) => {
          diskRun = structuredClone(r);
          return true;
        },
        loadRun: () => (diskRun ? structuredClone(diskRun) : null),
        clearRun: () => {
          diskRun = null;
          return true;
        },
        nowIso: () => '2026-12-16T00:00:00.000Z',
      };
      const started = (await startAuthorizedOvercontrolRun(
        diskSave,
        { seed: 700000, squadId: 'engineers', ascension: 0, trialActOnly: 'act1', runId },
        baseIo,
      )).run!;
      const n0 = (await advanceOvercontrolIntermissionStep(diskSave, started, { kind: 'select_route', stageId: '1-1' }, baseIo)).nextRun!;
      const c0 = buildRunConfig(n0);
      const s0 = new M1CoreSimulation(c0);
      const mid = await settleRunVictorySession({
        save: diskSave,
        activeRun: n0,
        debugRunPreview: null,
        activeDaily: null,
        snap: { ...s0.getSnapshot(), status: 'victory', rank: 'A', score: 2600, kills: 20, elapsed: 40 },
        isTainted: false,
        profile: s0.getBehaviorProfile(),
        fallbackRunId: c0.runId!,
        io: baseIo,
      });
      const n1 = (await advanceOvercontrolIntermissionStep(mid.nextSave, mid.nextActiveRun!, { kind: 'select_route', stageId: '1-3' }, baseIo)).nextRun!;
      const c1 = buildRunConfig(n1);
      const s1 = new M1CoreSimulation(c1);
      return { diskSave: mid.nextSave, finalNodeRun: n1, finalCfg: c1, finalSim: s1 };
    };

    // 反例 A（败→胜）：末节点战败主档写入成功但删除断点失败 -> 刷新恢复自动清理 -> 即使强行重放末节点胜利也 0 奖励 0 通关！
    {
      const { diskSave: initSave, finalNodeRun, finalCfg, finalSim } = await prepareFinalNode('r3-p0-01-lose-win');
      let diskSave = structuredClone(initSave);
      let diskRun: OvercontrolRunSave | null = structuredClone(finalNodeRun);
      let allowClear = false;
      const io = {
        persistSave: (s: CampaignSaveV2) => {
          diskSave = structuredClone(s);
          return true;
        },
        readBackSave: () => structuredClone(diskSave),
        loadRun: () => (diskRun ? structuredClone(diskRun) : null),
        clearRun: () => {
          if (!allowClear) return false;
          diskRun = null;
          return true;
        },
        nowIso: () => '2026-12-16T00:00:00.000Z',
      };
      const defeatOut = await settleRunDefeatSession({
        save: diskSave,
        activeRun: finalNodeRun,
        debugRunPreview: null,
        snap: { ...finalSim.getSnapshot(), status: 'defeat', progress: 0.5, kills: 15 },
        isTainted: false,
        fallbackRunId: finalCfg.runId!,
        io,
      });
      expect(defeatOut.earnedScrap).toBeGreaterThan(0);
      expect(defeatOut.rewardPersistenceState).toBe('persisted');
      expect(defeatOut.checkpointCleanupState).toBe('pending_cleanup');
      const scrapAfterDefeat = defeatOut.nextSave.offlineScrap;

      // 即使残留断点仍在磁盘，强行提交同一轮胜利也必须互斥拦截！
      const replayWin = await settleRunVictorySession({
        save: defeatOut.nextSave,
        activeRun: finalNodeRun,
        debugRunPreview: null,
        activeDaily: null,
        snap: { ...finalSim.getSnapshot(), status: 'victory', rank: 'S', score: 6200, kills: 50, elapsed: 60 },
        isTainted: false,
        profile: finalSim.getBehaviorProfile(),
        fallbackRunId: finalCfg.runId!,
        io,
      });
      expect(replayWin.victoryInfo?.earnedScrap).toBe(0);
      expect(replayWin.nextSave.offlineScrap).toBe(scrapAfterDefeat);
      expect(replayWin.nextSave.campaignFlags.act1TrialClears).toBe(0);

      // 刷新恢复时识别到该轮已战败终结，自动清理残留断点
      allowClear = true;
      const restored = await restoreAuthorizedOvercontrolRun(diskSave, io);
      expect(restored.cleanedSettled).toBe(true);
      expect(restored.run).toBeNull();
      expect(diskRun).toBeNull();
    }

    // 反例 B（战败主档写入失败）：严禁删除断点！
    {
      const { diskSave, finalNodeRun, finalCfg, finalSim } = await prepareFinalNode('r3-p0-01-defeat-write-fail');
      let clearCalls = 0;
      const out = await settleRunDefeatSession({
        save: diskSave,
        activeRun: finalNodeRun,
        debugRunPreview: null,
        snap: { ...finalSim.getSnapshot(), status: 'defeat', progress: 0.5, kills: 15 },
        isTainted: false,
        fallbackRunId: finalCfg.runId!,
        io: {
          persistSave: () => false,
          readBackSave: () => structuredClone(diskSave),
          loadRun: () => structuredClone(finalNodeRun),
          clearRun: () => {
            clearCalls += 1;
            return true;
          },
        },
      });
      expect(clearCalls).toBe(0);
      expect(out.nextActiveRun).not.toBeNull();
      expect(out.checkpointCleanupState).toBe('retained_on_failure');
      expect(out.rewardPersistenceState).toBe('session_only');
    }

    // 反例 C（胜→败）：胜利写盘成功但首次回读失败 -> 随后旧会话尝试战败结算 -> 查盘发现已胜利，绝不覆盖磁盘中的 80 零件与 1 次通关！
    {
      const { diskSave: initSave, finalNodeRun, finalCfg, finalSim } = await prepareFinalNode('r3-p0-01-win-readback-fail');
      let diskSave = structuredClone(initSave);
      let diskRun: OvercontrolRunSave | null = structuredClone(finalNodeRun);
      let failNextReadBack = true;
      const io = {
        persistSave: (s: CampaignSaveV2) => {
          diskSave = structuredClone(s);
          return true;
        },
        readBackSave: () => {
          if (failNextReadBack) {
            failNextReadBack = false;
            return null;
          }
          return structuredClone(diskSave);
        },
        loadRun: () => (diskRun ? structuredClone(diskRun) : null),
        clearRun: () => {
          diskRun = null;
          return true;
        },
        nowIso: () => '2026-12-16T00:00:00.000Z',
      };
      // 首次查盘（latestDiskSave）消耗一次 null，再设一次 failNextReadBack 让写后回读也失败
      failNextReadBack = false;
      let readCount = 0;
      const ioC = {
        ...io,
        readBackSave: () => {
          readCount += 1;
          // 第 1 次（latestDiskSave）和第 2 次（apply 内部查盘）正常，第 3 次（写后回读）返回 null 模拟回读故障
          if (readCount === 3) return null;
          return structuredClone(diskSave);
        },
      };
      const winTry = await settleRunVictorySession({
        save: initSave,
        activeRun: finalNodeRun,
        debugRunPreview: null,
        activeDaily: null,
        snap: { ...finalSim.getSnapshot(), status: 'victory', rank: 'A', score: 5400, kills: 150, elapsed: 60 },
        isTainted: false,
        profile: finalSim.getBehaviorProfile(),
        fallbackRunId: finalCfg.runId!,
        io: ioC,
      });
      expect(winTry.victoryInfo?.checkpointCleanupState).toBe('retained_on_failure');
      expect(diskSave.campaignFlags.act1TrialClears).toBe(1);
      const savedVictoryScrap = diskSave.offlineScrap;

      // 此时旧会话拿着旧内存 initSave 战败并尝试结算 -> 必须先查盘发现已胜利，拒绝覆盖！
      const staleDefeat = await settleRunDefeatSession({
        save: winTry.nextSave,
        activeRun: finalNodeRun,
        debugRunPreview: null,
        snap: { ...finalSim.getSnapshot(), status: 'defeat', progress: 0.4, kills: 10 },
        isTainted: false,
        fallbackRunId: finalCfg.runId!,
        io: ioC,
      });
      expect(staleDefeat.earnedScrap).toBe(0);
      expect(diskSave.offlineScrap).toBe(savedVictoryScrap);
      expect(diskSave.campaignFlags.act1TrialClears).toBe(1);
      expect(staleDefeat.nextSave.campaignFlags.act1TrialClears).toBe(1);
    }
  });

  it('R3-P0-02：跨标签页共享存储冲突保护（页 B 推进到节点 1 后，页 A 旧战败/旧胜利/旧放弃/旧重开均被拦截且不回滚最佳进度）', async () => {
    let sharedSave: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2', '1-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
      unlockedSquads: ['engineers', 'couriers'],
      campaignFlags: {
        ...createDefaultCampaignSaveV2().campaignFlags,
        workshopUnlocked: true,
        act1TrialUnlocked: true,
        patchSystemUnlocked: false,
        endgameModesUnlocked: false,
      },
    };
    let sharedRun: OvercontrolRunSave | null = null;
    const sharedIo = {
      persistSave: (s: CampaignSaveV2) => {
        sharedSave = structuredClone(s);
        return true;
      },
      readBackSave: () => structuredClone(sharedSave),
      saveRun: (r: OvercontrolRunSave) => {
        sharedRun = structuredClone(r);
        return true;
      },
      loadRun: () => (sharedRun ? structuredClone(sharedRun) : null),
      clearRun: () => {
        sharedRun = null;
        return true;
      },
      nowIso: () => '2026-12-16T00:00:00.000Z',
    };

    const created = (await startAuthorizedOvercontrolRun(
      sharedSave,
      { seed: 700000, squadId: 'engineers', ascension: 0, trialActOnly: 'act1', runId: 'cross-tab-700000' },
      sharedIo,
    )).run!;
    const node0 = (await advanceOvercontrolIntermissionStep(
      sharedSave,
      created,
      { kind: 'select_route', stageId: '1-1' },
      sharedIo,
    )).nextRun!;

    // 页 A 和 页 B 同时持有节点 0 与旧主档
    const tabASave = structuredClone(sharedSave);
    const tabARun = structuredClone(node0);
    const tabBRun = structuredClone(node0);

    // 页 B 正常通关节点 0 并选入节点 1
    const cfg0 = buildRunConfig(tabBRun);
    const sim0 = new M1CoreSimulation(cfg0);
    const tabBWin = await settleRunVictorySession({
      save: structuredClone(sharedSave),
      activeRun: tabBRun,
      debugRunPreview: null,
      activeDaily: null,
      snap: { ...sim0.getSnapshot(), status: 'victory', rank: 'A', score: 3100, kills: 30, elapsed: 42 },
      isTainted: false,
      profile: sim0.getBehaviorProfile(),
      fallbackRunId: cfg0.runId!,
      io: sharedIo,
    });
    const tabBNode1 = await advanceOvercontrolIntermissionStep(
      tabBWin.nextSave,
      tabBWin.nextActiveRun!,
      { kind: 'select_route', stageId: '1-3' },
      sharedIo,
    );
    expect(tabBNode1.ok).toBe(true);
    expect((sharedRun as OvercontrolRunSave | null)?.currentNodeIndex).toBe(1);
    expect(sharedSave.campaignFlags.act1TrialBestNodes).toBe(1);

    // 1) 页 A 携带旧节点 0 战败 -> 必须拒绝，绝不能删除页 B 的节点 1 断点，也不能回滚 act1TrialBestNodes！
    const tabADefeat = await settleRunDefeatSession({
      save: tabASave,
      activeRun: tabARun,
      debugRunPreview: null,
      snap: { ...sim0.getSnapshot(), status: 'defeat', progress: 0.3, kills: 8 },
      isTainted: false,
      fallbackRunId: cfg0.runId!,
      io: sharedIo,
    });
    expect(tabADefeat.ignoredStaleRun).toBe(true);
    expect(tabADefeat.earnedScrap).toBe(0);
    expect((sharedRun as OvercontrolRunSave | null)?.currentNodeIndex).toBe(1);
    expect(sharedSave.campaignFlags.act1TrialBestNodes).toBe(1);

    // 2) 页 A 携带旧节点 0 胜利 -> 同样冲突拦截！
    const tabAWin = await settleRunVictorySession({
      save: tabASave,
      activeRun: tabARun,
      debugRunPreview: null,
      activeDaily: null,
      snap: { ...sim0.getSnapshot(), status: 'victory', rank: 'B', score: 2000, kills: 15, elapsed: 50 },
      isTainted: false,
      profile: sim0.getBehaviorProfile(),
      fallbackRunId: cfg0.runId!,
      io: sharedIo,
    });
    expect(tabAWin.staleConflict).toBe(true);
    expect((sharedRun as OvercontrolRunSave | null)?.currentNodeIndex).toBe(1);

    // 3) 页 A 点击“放弃连闯” -> 冲突拦截，保护页 B 断点！
    const tabAAbandon = await abandonAuthorizedOvercontrolRun(tabASave, tabARun, sharedIo);
    expect(tabAAbandon.abandoned).toBe(false);
    expect(tabAAbandon.conflict).toBe(true);
    expect((sharedRun as OvercontrolRunSave | null)?.currentNodeIndex).toBe(1);

    // 4) 页 A 尝试另开新局 -> 冲突拦截，保护页 B 断点！
    const tabARestart = await startAuthorizedOvercontrolRun(
      tabASave,
      { seed: 700001, squadId: 'engineers', ascension: 0, trialActOnly: 'act1', expectedPrevRun: tabARun },
      sharedIo,
    );
    expect(tabARestart.ok).toBe(false);
    expect(tabARestart.conflict).toBe(true);
    expect((sharedRun as OvercontrolRunSave | null)?.currentNodeIndex).toBe(1);
  });

  it('R3-P1-02 & R3-P1-03：每日异常缺失指定补丁绝不回填并拒绝落盘；调度中枢与幕间准确区分仅内存/已存档', async () => {
    const daily = createDailyBreachDefinition('2026-12-16');
    const endgameSave: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      unlockedSquads: ['engineers', 'couriers', 'electricians'],
      campaignFlags: {
        ...createDefaultCampaignSaveV2().campaignFlags,
        workshopUnlocked: true,
        act1TrialUnlocked: true,
        patchSystemUnlocked: true,
        endgameModesUnlocked: true,
        highestAscensionUnlocked: 3,
      },
    };

    // 1) R3-P1-02：战斗配置清空 activeTargetedPatches -> 即使 activeDaily 持有正确预期补丁，控制器也绝不可回填，必须拒签！
    const missingPatchSim = new M1CoreSimulation({ ...daily.runConfig, activeTargetedPatches: [] });
    const missingPatchOut = await settleRunVictorySession({
      save: endgameSave,
      activeRun: null,
      debugRunPreview: null,
      activeDaily: {
        challengeId: daily.challengeId,
        dateUtc: daily.dateUtc,
        seed: daily.seed,
        targetedPatchId: daily.targetedPatchId,
        rulesetVersion: RULESET_VERSION,
        contentVersion: CONTENT_VERSION,
      },
      snap: {
        ...missingPatchSim.getSnapshot(),
        status: 'victory',
        rank: 'A',
        score: 6800,
        kills: 70,
        elapsed: 118,
        runId: 'daily-missing-patch',
      },
      isTainted: false,
      profile: missingPatchSim.getBehaviorProfile(),
      fallbackRunId: 'daily-missing-patch',
      io: { persistSave: () => true, readBackSave: () => endgameSave },
    });
    expect(missingPatchOut.nextSave.dailyRecords).toHaveLength(0);
    expect(missingPatchOut.victoryInfo?.persistenceState).toBe('skipped');
    expect(missingPatchOut.victoryInfo?.earnedScrap).toBe(0);

    expect(daily.targetedPatchId).toBe('patch_lane_dampener');
    for (const initialTargetedPatches of [
      ['patch_gate_armor_lock'],
      ['patch_lane_dampener','patch_gate_armor_lock'],
      ['patch_lane_dampener','patch_lane_dampener'],
    ] as const) {
      const sim=new M1CoreSimulation({...daily.runConfig, activeTargetedPatches:initialTargetedPatches});
      const writer=vi.fn(()=>true);
      const rejected=await settleRunVictorySession({
        save:endgameSave,activeRun:null,activeDaily:daily,debugRunPreview:null,isTainted:false,
        snap:{ ...sim.getSnapshot(),status:'victory',runId:'mismatched-patches' },
        profile:sim.getBehaviorProfile(),fallbackRunId:'mismatched-patches',
        io:{persistSave:writer,readBackSave:()=>endgameSave},
      });
      expect(rejected.nextSave.dailyRecords).toHaveLength(0);
      expect(rejected.victoryInfo?.persistenceState).toBe('skipped');
      expect(writer).not.toHaveBeenCalled();
    }

    // 2) 完整合法配置（含跨 UTC 午夜按开局日期结算）正常落盘
    const validDailySim = new M1CoreSimulation(daily.runConfig);
    let dailyDisk = endgameSave;
    const validDailyOut = await settleRunVictorySession({
      save: endgameSave,
      activeRun: null,
      debugRunPreview: null,
      activeDaily: {
        challengeId: daily.challengeId,
        dateUtc: daily.dateUtc,
        seed: daily.seed,
        targetedPatchId: daily.targetedPatchId,
        rulesetVersion: RULESET_VERSION,
        contentVersion: CONTENT_VERSION,
      },
      snap: {
        ...validDailySim.getSnapshot(),
        // 局中动态追加的补丁不参与开局题目校验。
        activeTargetedPatches:[daily.targetedPatchId,'patch_gate_armor_lock'],
        status: 'victory',
        rank: 'S',
        score: 7900,
        kills: 82,
        elapsed: 115,
        runId: 'daily-valid-midnight',
      },
      isTainted: false,
      profile: validDailySim.getBehaviorProfile(),
      fallbackRunId: 'daily-valid-midnight',
      io: { persistSave: data => { dailyDisk = data; return true; }, readBackSave: () => dailyDisk },
    });
    expect(validDailyOut.nextSave.dailyRecords).toHaveLength(1);
    expect(validDailyOut.victoryInfo?.persistenceState).toBe('persisted');

    // 3) R3-P1-03：真实 React 服务端渲染核验 DispatchHub 与 OvercontrolRunIntermission 在 session_only / persisted 下的无矛盾展示
    const trialRun = await startAuthorizedOvercontrolRun(
      endgameSave,
      { seed: 700000, squadId: 'engineers', ascension: 0, trialActOnly: 'act1' },
      { saveRun: () => false, loadRun: () => null, readBackSave: () => endgameSave },
    );
    expect(trialRun.persistenceState).toBe('session_only');
    const noop = () => {};
    const hubSessionOnlyHtml = renderToStaticMarkup(
      createElement(DispatchHub, {
        save: endgameSave,
        activeRun: trialRun.run,
        runPersistenceState: 'session_only',
        saveWarning: trialRun.warning,
        initialTab: 'overcontrol_run',
        selectedStageId: '1-1',
        selectedSquadId: 'engineers',
        selectedAscension: 0,
        onSelectStage: noop,
        onSelectSquad: noop,
        onSelectAscension: noop,
        onDeployCampaign: noop,
        onPurchaseWorkshop: noop,
        onToggleWorkshop: noop,
        onStartOvercontrolRun: noop,
        onResumeOvercontrolRun: noop,
        onAbandonOvercontrolRun: noop,
        onDeployDaily: noop,
      }),
    );
    expect(hubSessionOnlyHtml).toContain('仅内存暂存');
    expect(hubSessionOnlyHtml).not.toContain('断点存档就绪');
    expect(hubSessionOnlyHtml).not.toContain('本地断点已存档');

    const hubPersistedHtml = renderToStaticMarkup(
      createElement(DispatchHub, {
        save: endgameSave,
        activeRun: trialRun.run,
        runPersistenceState: 'persisted',
        saveWarning: null,
        initialTab: 'overcontrol_run',
        selectedStageId: '1-1',
        selectedSquadId: 'engineers',
        selectedAscension: 0,
        onSelectStage: noop,
        onSelectSquad: noop,
        onSelectAscension: noop,
        onDeployCampaign: noop,
        onPurchaseWorkshop: noop,
        onToggleWorkshop: noop,
        onStartOvercontrolRun: noop,
        onResumeOvercontrolRun: noop,
        onAbandonOvercontrolRun: noop,
        onDeployDaily: noop,
      }),
    );
    expect(hubPersistedHtml).toContain('本地断点已存档');
    expect(hubPersistedHtml).not.toContain('仅内存暂存');

    const intermissionSessionOnlyHtml = renderToStaticMarkup(
      createElement(OvercontrolRunIntermission, {
        run: trialRun.run!,
        ultimateModChoices: [],
        persistenceState: 'session_only',
        saveWarning: trialRun.warning,
        onMitigatePatch: noop,
        onPickUltimateMod: noop,
        onSelectRouteAndDeploy: noop,
        onSaveAndReturnHub: noop,
      }),
    );
    expect(intermissionSessionOnlyHtml).toContain('仅保存在当前会话内存');
    expect(intermissionSessionOnlyHtml).toContain('仅本会话 · 返回中枢');
    expect(intermissionSessionOnlyHtml).not.toContain('已存档 · 返回中枢');
    expect(intermissionSessionOnlyHtml).not.toContain('断点存档就绪');
  });
});

// 用真实跑图、检查站和终局快照验证结算输入，战败分支只选检查站。
// 页面回调按序提交事务，跨页面排队与中止顺序由 saveStoreV2 中的共享对象仓测试覆盖。
function pageIndexedDB() {
  return {
    open() {
      const read = {} as IDBRequest;
      const tx = { objectStore: () => ({ get: () => read, put: () => {} }) } as unknown as IDBTransaction;
      const open = { result: { close() {}, transaction: () => tx } } as unknown as IDBOpenDBRequest;
      queueMicrotask(() => {
        open.onsuccess!(new Event('success'));
        read.onsuccess!(new Event('success'));
        tx.oncomplete!(new Event('complete'));
      });
      return open;
    },
  };
}

function playForSettlement(config: RunConfig | M1CoreSimulation, tactical = true, openingLeftSec = 0) {
  const sim = config instanceof M1CoreSimulation ? config : new M1CoreSimulation(config);
  sim.startRun();
  let snap = sim.getSnapshot();
  for (let i = 0; i < 2000 && snap.status !== 'victory' && snap.status !== 'defeat'; i++) {
    if (snap.status === 'choosing')
      sim.selectProtocol(snap.checkpointTier === 1 ? 'missile_turrets' : 'chain_overload');
    if (tactical) {
      const elite = snap.boss?.eliteState;
      const target =
        elite?.lockedLane != null
          ? elite.lockedLane === 0
            ? 1.62
            : -1.62
          : elite
            ? elite.weakpointX || snap.targetX
            : decideBossAuditTarget(snap, 'missile_turrets');
      sim.setTargetX(snap.elapsed < openingLeftSec ? -1.62 : target);
      if (shouldTriggerOvercontrolBurst(snap)) sim.triggerOvercontrolBurst();
    }
    snap = sim.step(0.1).snapshot;
  }
  expect(snap.status).toBe(tactical ? 'victory' : 'defeat');
  return { snap, profile: sim.getBehaviorProfile() };
}

describe('R5 多页面事务、会话恢复和独立存档反馈', () => {
  const initial = parseCampaignSaveV2({completedStages:['1-1','1-2','1-3']});
  const options = {seed:700000, squadId:'engineers',ascension:0,trialActOnly:'act1',runId:'r5-trial'} as const;

  function session() {
    const disk = {
      save: structuredClone(initial), run:null as OvercontrolRunSave | null,
      failRun:false, failSave:false, failClear:false,
      beforeWrite: null as (()=>void) | null,
    };
    const lockProvider = createMemoryStorageLockProvider();
    const io: RunSessionIo = {
      lockProvider,
      readBackSave: () => structuredClone(disk.save),
      persistSave: value => {
        if (disk.failSave) return false;
        disk.beforeWrite?.();
        disk.save=structuredClone(value);
        return true;
      },
      loadRun: ()=>structuredClone(disk.run),
      saveRun: value => {
        if (disk.failRun) return false;
        disk.beforeWrite?.();
        disk.run=structuredClone(value);
        return true;
      },
      clearRun: ()=> {
        if (disk.failClear) return false;
        disk.run=null;
        return true;
      },
    };
    return {disk,io,lockProvider};
  }

  function failNextReadAfterWrite(io: RunSessionIo) {
    const load = io.loadRun!;
    const write = io.saveRun!;
    let pending = false;
    io.saveRun = (value) => {
      const result = write(value);
      pending = result;
      return result;
    };
    io.loadRun = () => {
      if (pending) {
        pending = false;
        io.loadRun = load;
        io.saveRun = write;
        throw new Error('断点写后回读失败');
      }
      return load();
    };
  }

  function battle(run: OvercontrolRunState, io: RunSessionIo, status: 'victory'|'defeat', expectedStoredRun:OvercontrolRunState|null=run) {
    const config=buildRunConfig(run);
    const sim=new M1CoreSimulation(config);
    return {
      save:initial,activeRun:run,expectedStoredRun,activeDaily:null,debugRunPreview:null,isTainted:false,
      snap:{...sim.getSnapshot(),status,rank:'A' as const,kills:status==='victory'?412:0,progress:0.5,score:6000,elapsed:105},
      profile:sim.getBehaviorProfile(),fallbackRunId:config.runId!,io,
    };
  }

  async function firstNode(io:RunSessionIo) {
    const started=await startAuthorizedOvercontrolRun(initial,options,io);
    const selected=await advanceOvercontrolIntermissionStep(initial,started.run!,{kind:'select_route',stageId:'1-1'},io,started.persistedRun);
    return selected.nextRun!;
  }

  async function lastNode(io:RunSessionIo) {
    const first=await firstNode(io);
    const mid=await settleRunVictorySession(battle(first,io,'victory'));
    const last=await advanceOvercontrolIntermissionStep(initial,mid.nextActiveRun!,{kind:'select_route',stageId:'1-3'},io);
    return last.nextRun!;
  }

  // 页 A 持锁后暂停。页 B 在 A 校验通过、实际写盘之前从另一个控制器发起提交。
  function barrier(provider:StorageLockProvider) {
    let open!:()=>void;
    let entered!:()=>void;
    const held = new Promise<void>(resolve=>{entered=resolve;});
    const wait = new Promise<void>(resolve=>{open=resolve;});
    const locks:StorageLockProvider = { request: task=>provider.request(async()=>{entered(); await wait; return task();}) };
    return {locks,open,held};
  }

  it.each(['victory','defeat'] as const)('并发终局先提交 %s，另一页在写入前发起反向结算，整轮只生效一次',async first=>{
    const {io,disk,lockProvider}=session();
    const active=await lastNode(io);
    const gate=barrier(lockProvider);
    const pageA = { ...io,lockProvider:gate.locks };
    const pageB = { ...io };
    const submit=(won:boolean,adapter:RunSessionIo)=>won
      ?settleRunVictorySession(battle(active,adapter,'victory'))
      :settleRunDefeatSession(battle(active,adapter,'defeat'));
    const won=first==='victory';
    const a=submit(won,pageA);
    await gate.held;
    let b!:ReturnType<typeof submit>;
    disk.beforeWrite=()=>{disk.beforeWrite=null; b=submit(!won,pageB);};
    expect(disk.save.offlineScrap).toBe(0);
    gate.open();
    const firstResult=await a;
    const secondResult=await b;
    expect(secondResult.nextSave).toEqual(firstResult.nextSave);
    expect(disk.save).toMatchObject({
      saveRevision:3,runGeneration:1,offlineScrap:won?80:19,totalRuns:1,settledRunIds:['overcontrol-final:r5-trial'],
      campaignFlags:{act1TrialClears:won?1:0,act1TrialBestNodes:won?2:1},
    });
    expect(disk.run).toBeNull();
  });

  it('节点推进和旧页放弃交错，新节点和后续选路都受保护',async()=>{
    const {io,disk,lockProvider}=session();
    const active=await firstNode(io);
    const gate=barrier(lockProvider);
    const push=settleRunVictorySession(battle(active,{...io,lockProvider:gate.locks},'victory'));
    await gate.held;
    let drop!:ReturnType<typeof abandonAuthorizedOvercontrolRun>;
    disk.beforeWrite=()=>{ disk.beforeWrite=null; drop=abandonAuthorizedOvercontrolRun(initial,active,{...io}); };
    gate.open();
    const mid=await push;
    expect((await drop).staleConflict).toBe(true);
    expect(disk.run).toMatchObject({currentNodeIndex:1,revision:2});
    const next=await advanceOvercontrolIntermissionStep(initial,mid.nextActiveRun!,{kind:'select_route',stageId:'1-3'},io);
    expect((await abandonAuthorizedOvercontrolRun(initial,active,{...io})).conflict).toBe(true);
    expect(disk.run).toMatchObject({currentNodeIndex:1,revision:3});
    expect(disk.run).toEqual(next.nextRun);
    expect(disk.save.abandonedRunIds).toEqual([]);
  });

  it.each([false,true])('主动放弃后旧页面无法复活断点、推进或结算胜败，旧断点删除失败 %s',async failClear=>{
    const {io,disk}=session();
    const first=await firstNode(io);
    const mid=await settleRunVictorySession(battle(first,io,'victory'));
    const active=(await advanceOvercontrolIntermissionStep(initial,mid.nextActiveRun!,{kind:'select_route',stageId:'1-3'},io)).nextRun!;
    disk.failClear=failClear;
    const dropped=await abandonAuthorizedOvercontrolRun(initial,active,{...io});
    expect(dropped.abandoned).toBe(true);
    expect(disk.save.abandonedRunIds).toEqual([active.runId]);
    expect((await advanceOvercontrolIntermissionStep(initial,mid.nextActiveRun!,{kind:'mitigate'},io)).staleConflict).toBe(true);
    expect((await settleRunVictorySession(battle(first,io,'victory'))).staleConflict).toBe(true);
    expect((await settleRunVictorySession(battle(active,io,'victory'))).staleConflict).toBe(true);
    expect((await settleRunDefeatSession(battle(active,io,'defeat'))).staleConflict).toBe(true);
    expect((await startAuthorizedOvercontrolRun(initial,options,io)).conflict).toBe(true);
    disk.failClear=false;
    expect((await resolveResumeOvercontrolRun(initial,active,active,io)).run).toBeNull();
    expect(disk.run).toBeNull();
    expect(disk.save).toMatchObject({totalRuns:0,offlineScrap:0,settledRunIds:[]});
    expect(disk.save.campaignFlags.act1TrialClears).toBe(0);
  });

  it('预期断点消失且没有放弃记录时同样拒绝旧页写入',async()=>{
    const {io,disk}=session();
    const active=await firstNode(io);
    disk.run=null;
    expect((await saveActiveOvercontrolRunCas(active,active,io)).conflict).toBe(true);
    expect((await settleRunVictorySession(battle(active,io,'victory'))).staleConflict).toBe(true);
    expect((await settleRunDefeatSession(battle(active,io,'defeat'))).staleConflict).toBe(true);
    expect(disk.save.saveRevision).toBe(1);
    expect(disk.save.runGeneration).toBe(1);
    expect(disk.run).toBeNull();
  });

  it.each(['mitigate','node'] as const)('本页 %s 写入失败，返回中枢保持最新内存进度，存储恢复后补写',async kind=>{
    const {io,disk}=session();
    const active=await firstNode(io);
    disk.failRun=kind==='node';
    const mid=await settleRunVictorySession(battle(active,io,'victory'));
    const previous=kind==='node'?active:mid.nextActiveRun!;
    disk.failRun=true;
    const local=kind==='node'?mid.nextActiveRun!:(await advanceOvercontrolIntermissionStep(initial,previous,{kind:'mitigate'},io)).nextRun!;
    expect(disk.run?.revision).toBe(kind==='node'?1:2);
    expect(local.revision).toBe(kind==='node'?2:3);
    expect(local.currentNodeIndex).toBe(1);
    const hub=await resolveResumeOvercontrolRun(initial,local,previous,io,false);
    const retry=await resolveResumeOvercontrolRun(hub.latestSave,hub.run,hub.persistedRun,io);
    expect(retry.run).toEqual(local);
    expect(retry.persistedRun).toEqual(previous);
    expect(retry.checkpointPersistenceState).toBe('session_only');
    expect(retry.warning).toContain('刷新');
    disk.failRun=false;
    const resumed=await resolveResumeOvercontrolRun(retry.latestSave,retry.run,retry.persistedRun,io);
    expect(resumed.checkpointPersistenceState).toBe('persisted');
    expect(disk.run).toEqual(local);
    if(kind==='mitigate')expect(resumed.run?.latestAnalysisReport?.canMitigate).toBe(false);
  });

  it('另一页已选路，继续时采用磁盘最新版本而非本页未保存的反制',async()=>{
    const {io,disk}=session();
    const mid=(await settleRunVictorySession(battle(await firstNode(io),io,'victory'))).nextActiveRun!;
    disk.failRun=true;
    const local=await advanceOvercontrolIntermissionStep(initial,mid,{kind:'mitigate'},io);
    disk.failRun=false;
    const other=await advanceOvercontrolIntermissionStep(initial,mid,{kind:'select_route',stageId:'1-3'},{...io});
    const resumed=await resolveResumeOvercontrolRun(initial,local.nextRun,mid,io);
    expect(resumed.run).toEqual(other.nextRun);
    expect(resumed.warning).toContain('另一页面');
    expect(resumed.checkpointPersistenceState).toBe('persisted');
  });

  it.each([
    ['保存断点后战败，奖励失败',false,true,false,'defeat','retained_on_failure'],
    ['纯内存战败，奖励失败',true,true,false,'defeat','memory_only_unrecoverable'],
    ['已保存并完成结算',false,false,false,'victory','cleaned'],
    ['已确认但清理失败',false,false,true,'victory','pending_cleanup'],
    ['胜利奖励失败不影响已保存断点',false,true,false,'victory','retained_on_failure'],
  ] as const)('%s，结算、首页、中枢、幕间独立显示',async(_name,noRun,failSave,failClear,status,expected)=>{
    const {io,disk}=session();
    disk.failRun=noRun;
    const active=noRun?await firstNode(io):await lastNode(io);
    disk.failSave=failSave;
    disk.failClear=failClear;
    const request=battle(active,io,status,noRun?null:active);
    const result=status==='victory'?await settleRunVictorySession(request):await settleRunDefeatSession(request);
    const info='victoryInfo' in result?result.victoryInfo!:result;
    const reward='rewardPersistenceState' in info?info.rewardPersistenceState:info.persistenceState;
    expect(reward).toBe(failSave?'session_only':'persisted');
    expect(info.checkpointCleanupState).toBe(expected);
    const state=result.checkpointPersistenceState;
    expect(state).toBe(failSave?(noRun?'session_only':'persisted'):'none');
    const notice=renderToStaticMarkup(createElement(RunPersistenceNotice,{state:expected,cleanupWarning:info.cleanupWarning}));
    expect(notice).toContain(failSave?(noRun?'刷新或关闭页面将丢失':'已保留本地断点'):(failClear?'旧断点清理受限':'旧断点已清理'));
    if(noRun) expect(notice).not.toContain('可刷新后重试');
    const noop=()=>{};
    const props={save:result.nextSave,activeRun:result.nextActiveRun,runPersistenceState:state,onSelectSquad:noop,onResumeOvercontrolRun:noop};
    const home=renderToStaticMarkup(createElement(HomeScreen,{...props,muted:false,audioUnlocked:true,onDrive:noop,onDriveEnd:noop,onUnlockAudio:noop,onQuickDeploy:noop,onOpenHub:noop,onOpenWorkshop:noop,onOpenSettings:noop,onToggleMute:noop}));
    const hub=renderToStaticMarkup(createElement(DispatchHub,{...props,initialTab:'overcontrol_run',selectedStageId:'1-1',selectedSquadId:'engineers',selectedAscension:0,saveWarning:result.warning,onSelectStage:noop,onSelectAscension:noop,onDeployCampaign:noop,onPurchaseWorkshop:noop,onToggleWorkshop:noop,onStartOvercontrolRun:noop,onAbandonOvercontrolRun:noop,onDeployDaily:noop}));
    if (!failSave) {
      expect(home).not.toContain('v2-home-run-banner');
      expect(hub).not.toContain('v2-active-run-card');
      return;
    }
    expect(home).toContain(noRun?'仅内存':'断点已保存');
    expect(hub).toContain(noRun?'仅内存暂存':'本地断点已存档');
    const intermission=renderToStaticMarkup(createElement(OvercontrolRunIntermission,{
      run:active,ultimateModChoices:[],persistenceState:state,saveWarning:result.warning,onMitigatePatch:noop,onPickUltimateMod:noop,onSelectRouteAndDeploy:noop,onSaveAndReturnHub:noop,
    }));
    expect(intermission).toContain(noRun?'仅本会话 · 返回中枢':'已存档 · 返回中枢');
    if(!noRun)expect([hub,home,intermission].join('')).not.toContain('仅内存');
  });
  it.each(['victory', 'defeat'] as const)(
    'R6 真实节点 revision 4 写后回读失败，恢复后确认原局并结算 %s',
    async (status) => {
      const { io, disk } = session();
      const first = await firstNode(io);
      const mid = await settleRunVictorySession({
        ...battle(first, io, 'victory'),
        ...playForSettlement(buildRunConfig(first)),
      });
      const previous = (await advanceOvercontrolIntermissionStep(initial, mid.nextActiveRun!, { kind: 'mitigate' }, io))
        .nextRun!;
      expect(previous.revision).toBe(3);
      failNextReadAfterWrite(io);
      const chosen = await advanceOvercontrolIntermissionStep(
        initial,
        previous,
        { kind: 'select_route', stageId: '1-3' },
        io,
      );
      expect(chosen.persistedRun).toEqual(previous);
      expect(chosen.checkpointPersistenceState).toBe('unverified');
      expect(disk.run?.revision).toBe(4);
      const active = chosen.nextRun!;
      const request = {
        ...battle(active, io, status, chosen.persistedRun),
        ...playForSettlement(buildRunConfig(active), status === 'victory'),
      };
      const result =
        status === 'victory' ? await settleRunVictorySession(request) : await settleRunDefeatSession(request);
      expect(result.staleConflict).not.toBe(true);
      expect(result.nextActiveRun).toBeNull();
      expect(disk.run).toBeNull();
      expect(disk.save.campaignFlags.act1TrialClears).toBe(status === 'victory' ? 1 : 0);
      expect(disk.save.settledRunIds).toEqual(['overcontrol-final:r5-trial']);
      if (status === 'victory') expect(disk.save.offlineScrap).toBe(80);
      else expect(disk.save.offlineScrap).toBeGreaterThanOrEqual(12);
    },
  );

  it('R6 待确认的幕间反制可继续，外页同修订不同状态仍拒绝提交', async () => {
    const { io, disk } = session();
    const mid = (await settleRunVictorySession(battle(await firstNode(io), io, 'victory'))).nextActiveRun!;
    failNextReadAfterWrite(io);
    const local = await advanceOvercontrolIntermissionStep(initial, mid, { kind: 'mitigate' }, io);
    expect(local.persistedRun).toEqual(mid);
    failNextReadAfterWrite(io);
    const entered = await advanceOvercontrolIntermissionStep(
      initial,
      local.nextRun!,
      { kind: 'select_route', stageId: '1-3' },
      io,
      local.persistedRun,
    );
    expect(entered.persistedRun).toEqual(local.nextRun);
    expect(entered.ok).toBe(true);
    disk.run = { ...disk.run!, troops: disk.run!.troops + 1 };
    const stale = await settleRunVictorySession(battle(entered.nextRun!, io, 'victory', entered.persistedRun));
    expect(stale.staleConflict).toBe(true);
    expect(disk.run?.revision).toBe(4);
    expect(disk.save.offlineScrap).toBe(0);
  });

  it('R6 revision 3 终局读取异常显示待核实，恢复后重试保存 80 零件', async () => {
    const { io, disk } = session();
    const active = await lastNode(io);
    expect(active.revision).toBe(3);
    const request = battle(active, io, 'victory');
    const failed = await settleRunVictorySession({
      ...request,
      io: {
        ...io,
        loadRun: () => {
          throw new Error('临时不可读');
        },
      },
    });
    expect(failed).toMatchObject({
      checkpointPersistenceState: 'unverified',
      nextActiveRun: active,
      victoryInfo: { persistenceState: 'session_only', checkpointCleanupState: 'checkpoint_unverifiable' },
    });
    const html = renderToStaticMarkup(
      createElement(RunPersistenceNotice, { state: failed.victoryInfo!.checkpointCleanupState! }),
    );
    expect(html).toContain('主档写入未确认，当前暂时无法核实本地断点状态，请留在当前页重试。');
    expect(html).not.toContain('本地无');
    expect(disk.run).toEqual(active);
    expect(disk.save.offlineScrap).toBe(0);
    expect((await settleRunVictorySession(request)).victoryInfo?.persistenceState).toBe('persisted');
    expect(disk.save.offlineScrap).toBe(80);
  });

  it('R6 放弃 64、65、100 轮后，旧页面待确认断点和纯内存实例始终失效', async () => {
    const { io, disk } = session();
    disk.failSave = true;
    const memory = await startAuthorizedOvercontrolRun(initial, { ...options, runId: 'never-saved' }, io);
    expect(memory.run?.baseRunGeneration).toBe(0);
    expect(disk.run).toBeNull();
    disk.failSave = false;
    failNextReadAfterWrite(io);
    const old = await startAuthorizedOvercontrolRun(initial, { ...options, runId: 'old' }, io);
    expect(old.persistedRun).toBeNull();
    expect(old.run?.runGeneration).toBe(1);
    expect(disk.run?.runId).toBe('old');
    for (let i = 1; i <= 100; i++) {
      const pageB =
        i === 1
          ? await restoreAuthorizedOvercontrolRun(initial, io)
          : await startAuthorizedOvercontrolRun(initial, { ...options, runId: 'other-' + i }, io);
      expect(pageB.run?.runGeneration).toBe(2 * i - 1);
      const abandoned = await abandonAuthorizedOvercontrolRun(initial, pageB.run, io);
      expect(abandoned.abandoned).toBe(true);
      expect(disk.save.runGeneration).toBe(2 * i);
      if (![64, 65, 100].includes(i)) continue;
      expect(disk.save.abandonedRunIds).toHaveLength(64);
      expect(disk.save.abandonedRunIds?.includes('old')).toBe(i === 64);
      for (const page of [old, memory]) {
        const retry = await resolveResumeOvercontrolRun(initial, page.run, null, io);
        expect(retry.run).toBeNull();
        expect(retry.staleConflict).toBe(true);
        expect(retry.warning).toBeTruthy();
        const stale = await advanceOvercontrolIntermissionStep(
          initial,
          page.run!,
          { kind: 'select_route', stageId: '1-1' },
          io,
          null,
        );
        expect(stale.staleConflict).toBe(true);
        const loss = await settleRunDefeatSession(battle(selectRunRoute(page.run!, '1-1'), io, 'defeat', null));
        expect(loss.staleConflict).toBe(true);
      }
      expect(disk.run).toBeNull();
      expect(disk.save.offlineScrap).toBe(0);
      expect(disk.save.saveRevision).toBe(2 * i);
    }
  });

  it('R6 建局从未写入时，原世代无其他活动断点可补写一次', async () => {
    const { io, disk } = session();
    disk.failSave = true;
    const local = await startAuthorizedOvercontrolRun(initial, options, io);
    expect(local.persistedRun).toBeNull();
    expect(disk.save.runGeneration).toBe(0);
    disk.failSave = false;
    const retry = await resolveResumeOvercontrolRun(initial, local.run, null, io);
    expect(retry.checkpointPersistenceState).toBe('persisted');
    expect(disk.run?.runGeneration).toBe(1);
    expect(disk.run?.baseRunGeneration).toBeUndefined();
    expect(retry.latestSave.runGeneration).toBe(1);
  });

  it.each(['coreBuild', 'synergyBuild', 'troops', 'aegisCharges', 'relicLevels', 'weaponId', 'patchLane'] as const)(
    'R8 同局同修订仅 %s 不同，终态与断点均须按开局配置校验',
    async (field) => {
      const { io, disk } = session();
      const run = await lastNode(io);
      const changes = {
        coreBuild: 'heavy_mech_flak',
        synergyBuild: 'twin_barrages',
        troops: run.troops + 3,
        aegisCharges: run.aegisCharges + 1,
        relicLevels: { wrench_14: 2 },
        weaponId: 'micro_missiles',
        patchLane: run.patchLane === 0 ? 1 : 0,
      } as const;
      const other = { ...run, [field]: changes[field] };
      const old = battle(run, io, 'victory');
      const deployedContext = createDeployedRunContext(run, run);
      expect(matchesActiveRunNode(run, old.snap)).toBe(true);
      expect(matchesActiveRunNode(other, old.snap)).toBe(false);
      expect(() => completeRunNode(other, old.snap, old.profile)).toThrow();
      expect(() => createDeployedRunContext(other, other, buildRunConfig(run))).toThrow();
      disk.run = structuredClone(other);
      const before = structuredClone(disk);
      const mixed = await settleRunVictorySession({ ...old, expectedStoredRun: other });
      expect(mixed.staleConflict).toBe(true);
      const result = await settleRunVictorySession({
        ...old,
        activeRun: other,
        expectedStoredRun: other,
        deployedContext,
      });
      expect(result).toMatchObject({ staleConflict: true, nextRun: other, confirmedRun: other });
      expect(disk).toEqual(before);
    },
  );

  it('连闯 404901 调试首胜按调试摘要进入中场并继续下一节点，正式结算拒绝调试与伪造身份', async () => {
    const { io, disk } = session();
    const activeRun = await firstNode(io);
    const before = structuredClone(disk);
    const reader = vi.spyOn(io, 'readBackSave');
    const writer = vi.spyOn(io, 'persistSave');
    const saveRun = vi.spyOn(io, 'saveRun');
    const clear = vi.spyOn(io, 'clearRun');
    const preview = selectRunRoute(createOvercontrolRun(404901), '1-1');
    const config = buildRunConfig(preview);
    const page = createPageSceneHarness(404901);
    const deploy = page.harness.loadStage as PlayableFirstScene['loadStage'];
    deploy(config, true, 1000, { debugTainted: true });
    const { snap, profile } = playForSettlement(page.sim);
    expect(snap.debugTainted).toBe(true);
    expect(snap.challengeId).not.toBe(config.challengeId);
    const request = {
      save: initial,
      activeRun,
      debugRunPreview: preview,
      activeDaily: null,
      isTainted: true,
      snap,
      profile,
      fallbackRunId: config.runId!,
      io,
    };
    const result = await settleRunVictorySession(request);
    expect(result).toMatchObject({
      openIntermission: true,
      warning: null,
      persisted: false,
      persistenceState: 'skipped',
      nextDebugRunPreview: { phase: 'intermission', currentNodeIndex: 1, completedNodes: ['1-1'] },
    });
    expect(result.nextSave).toBe(initial);
    expect(result.nextActiveRun).toBe(activeRun);
    const next = selectRunRoute(result.nextDebugRunPreview!, '1-3');
    deploy(buildRunConfig(next), true, 2000, { debugTainted: true });
    expect(page.sim.getSnapshot()).toMatchObject({ status: 'playing', stageId: '1-3', debugTainted: true });
    const forged = await settleRunVictorySession({ ...request, snap: { ...snap, challengeId: config.challengeId } });
    expect(forged.openIntermission).toBe(false);
    expect(forged.nextDebugRunPreview).toBe(preview);
    expect(forged.warning).toContain('校验');
    const loss = playForSettlement(page.sim, false);
    const stale = await settleRunDefeatSession({ ...request, ...loss });
    expect(stale.ignoredStaleRun).toBe(true);
    expect(stale.nextDebugRunPreview).toBe(preview);
    const ended = await settleRunDefeatSession({ ...request, ...loss, debugRunPreview: next });
    expect(ended).toMatchObject({ nextDebugRunPreview: null, ignoredStaleRun: false, persistenceState: 'skipped' });
    expect(reader).not.toHaveBeenCalled();
    for (const invalid of [snap, { ...snap, debugTainted: false }, { ...snap, challengeId: config.challengeId }]) {
      expect(matchesActiveRunNode(preview, invalid)).toBe(false);
      expect(() => completeRunNode(preview, invalid, profile)).toThrow('无法结算');
      const rejected = await settleRunVictorySession({
        ...request,
        activeRun: preview,
        debugRunPreview: null,
        isTainted: false,
        snap: invalid,
      });
      expect(rejected.staleConflict).toBe(true);
    }
    expect(writer).not.toHaveBeenCalled();
    expect(saveRun).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(disk).toEqual(before);
  });

  it('自定义序列化不能替换部署配置或为增兵局签发正式结算', async () => {
    const { io, disk } = session();
    const run = await firstNode(io);
    const initialConfig = buildRunConfig(run);
    const carryOver = { ...initialConfig.carryOver, troops: 17, toJSON: () => initialConfig.carryOver };
    const forged = { ...initialConfig, carryOver, toJSON: () => initialConfig };
    const deployedContext = createDeployedRunContext(run, run);
    expect(() => createDeployedRunContext(run, run, forged)).toThrow('部署状态不匹配');
    const before = structuredClone(disk);
    const sim = new M1CoreSimulation(forged);
    expect(sim.getSnapshot().troopCount).toBe(17);
    expect(sim.getSnapshot().challengeId).not.toBe(initialConfig.challengeId);
    const win = await settleRunVictorySession({
      ...battle(run, io, 'victory'),
      deployedContext,
      snap: { ...sim.getSnapshot(), status: 'victory' },
    });
    expect(win.staleConflict).toBe(true);
    expect(disk).toEqual(before);
  });

  it('R8 部署快照深度隔离，伪造配置或状态摘要时拒绝胜败结算', async () => {
    const { io, disk } = session();
    const run = await lastNode(io);
    const context = createDeployedRunContext(run, run);
    const request = battle(run, io, 'victory');
    const before = structuredClone(disk);
    run.relicLevels.wrench_14 = 2;
    run.latestAnalysisReport!.canMitigate = false;
    expect(context.deployedRun.relicLevels).toEqual({});
    expect(context.expectedCheckpoint?.latestAnalysisReport?.canMitigate).toBe(true);
    expect(Object.isFrozen(context.deployedRun.activeTargetedPatches)).toBe(true);
    expect(matchesActiveRunNode(context.deployedRun, { ...request.snap, initialTargetedPatches: [] })).toBe(false);
    for (const key of ['deployedStateDigest', 'deployedConfigDigest'] as const) {
      const deployedContext = { ...context, [key]: 'mismatch' };
      const win = await settleRunVictorySession({ ...request, deployedContext });
      const loss = await settleRunDefeatSession({
        ...request,
        deployedContext,
        snap: { ...request.snap, status: 'defeat' },
      });
      expect(win.staleConflict).toBe(true);
      expect(loss).toMatchObject({ staleConflict: true, earnedScrap: 0 });
      expect(disk).toEqual(before);
    }
  });

  it.each(['mitigation', 'ultimate'] as const)(
    'R8 完整六节点第 5、6 节点使用不同 %s，旧部署无法推进或清理新断点',
    async (choice) => {
      const { io, disk } = session();
      disk.save = parseCampaignSaveV2({
        completedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      });
      let mid = createOvercontrolRun(700000, 'engineers', 0, 'full-r8');
      for (let i = 0; i < 4; i++) {
        const selected = selectRunRoute(mid, mid.routeChoices[0]!.stageId);
        const { snap, profile } = battle(selected, io, 'victory');
        mid = completeRunNode(selected, snap, profile);
      }
      const [modA, modB] = getUltimateModChoices(mid);
      const left = selectRunRoute(pickUltimateMod(mid, modA!), '3-1');
      const right = selectRunRoute(
        choice === 'mitigation' ? pickUltimateMod(mitigatePatch(mid), modA!) : pickUltimateMod(mid, modB!),
        '3-1',
      );
      function finalNode(run: OvercontrolRunState) {
        const { snap, profile } = battle(run, io, 'victory');
        return selectRunRoute(completeRunNode(run, snap, profile), '3-3');
      }
      for (const [a, b] of [
        [left, right],
        [finalNode(left), finalNode(right)],
      ] as const) {
        disk.run = structuredClone(b);
        const before = structuredClone(disk);
        const request = battle(a, io, 'victory');
        const deployedContext = createDeployedRunContext(a, a);
        expect(matchesActiveRunNode(b, request.snap)).toBe(false);
        const win = await settleRunVictorySession({
          ...request,
          save: disk.save,
          deployedContext,
          activeRun: b,
          expectedStoredRun: b,
        });
        expect(win).toMatchObject({ staleConflict: true, confirmedRun: b });
        const loss = await settleRunDefeatSession({ ...battle(a, io, 'defeat'), save: disk.save, deployedContext });
        expect(loss).toMatchObject({ staleConflict: true, earnedScrap: 0 });
        expect(disk).toEqual(before);
      }
      const current = finalNode(right);
      const result = await settleRunVictorySession({
        ...battle(current, io, 'victory'),
        save: disk.save,
        deployedContext: createDeployedRunContext(current, current),
      });
      expect(result.victoryInfo).toMatchObject({ persistenceState: 'persisted', overcontrolRunTotalNodes: 6 });
      expect(disk.save.campaignFlags.overcontrolRunClears).toBe(1);
      expect(disk.run).toBeNull();
    },
  );

  it('R8 未确认首通经偏好事务确认，原局摘要只恢复一次，与新存档对象无关', async () => {
    const { io, disk } = session();
    disk.save = createDefaultCampaignSaveV2();
    failMainReadAfterWrite(io);
    const request = {
      ...playForSettlement({ ...createDefaultRunConfig('1-1', 'engineers', 100000), runId: 'receipt-campaign' }),
      save: disk.save,
      activeRun: null,
      activeDaily: null,
      debugRunPreview: null,
      isTainted: false,
      io,
      fallbackRunId: 'unused',
    };
    const failed = await settleRunVictorySession(request);
    expect(failed.persistenceState).toBe('session_only');
    const synced = await applyCampaignAction(
      failed.nextSave,
      { kind: 'preferences', patch: { settings: { bgmVolume: 0.4 } } },
      io,
    );
    const retry = await settleRunVictorySession({ ...request, save: structuredClone(synced.next) });
    expect(retry).toMatchObject({
      persisted: true,
      persistenceState: 'persisted',
      warning: null,
      victoryInfo: {
        ...failed.victoryInfo,
        warning: null,
        persistenceState: 'persisted',
        earnedScrap: 80,
        newlyUnlockedStage: '1-2',
        newlyUnlockedWorkshop: true,
      },
    });
    const duplicate = await settleRunVictorySession({ ...request, save: retry.nextSave });
    expect(duplicate.victoryInfo).toMatchObject({
      persistenceState: 'skipped',
      earnedScrap: 0,
      newlyUnlockedStage: null,
    });
    expect(disk.save).toMatchObject({ offlineScrap: 80, totalRuns: 1, saveRevision: 2 });
  });

  // 主档 setItem 成功，只有本次提交的确认读取失败。适配器身份在整个重试期间保持不变。
  function failMainReadAfterWrite(io: RunSessionIo) {
    const read = io.readBackSave!;
    const write = io.persistSave!;
    let pending = false;
    io.persistSave = (value) => {
      const written = write(value);
      if (written) {
        pending = true;
        io.persistSave = write;
      }
      return written;
    };
    io.readBackSave = () => {
      if (!pending) return read();
      pending = false;
      throw new Error('写入后主档读取失败');
    };
  }

  const selectFirst = { kind: 'select_route', stageId: '1-1' } as const;
  const selectFinal = { kind: 'select_route', stageId: '1-3' } as const;

  it('R7 建局世代写入后失去回读，恢复时只确认自己的授权并正常选路', async () => {
    const { disk, io } = session();
    failMainReadAfterWrite(io);
    const start = await startAuthorizedOvercontrolRun(initial, options, io);
    expect(start).toMatchObject({
      ok: true,
      nextRun: { baseRunGeneration: 0 },
      confirmedRun: null,
      checkpointPersistenceState: 'unverified',
    });
    expect(disk.save).toMatchObject({
      runGeneration: 1,
      activeRunAuth: {
        runId: options.runId,
        generation: 1,
        authToken: expect.stringMatching(/^runauth/),
      },
    });
    expect(disk.run).toBeNull();
    const read = io.readBackSave!;
    io.readBackSave = () => {
      throw new Error('主档仍不可读');
    };
    const waiting = await resolveResumeOvercontrolRun(initial, start.nextRun, start.confirmedRun, io);
    expect(waiting).toMatchObject({
      staleConflict: false,
      nextRun: start.nextRun,
      confirmedRun: null,
      checkpointPersistenceState: 'unverified',
    });
    io.readBackSave = read;
    const route = await advanceOvercontrolIntermissionStep(
      initial,
      waiting.nextRun!,
      selectFirst,
      io,
      waiting.confirmedRun,
    );
    expect(route).toMatchObject({ ok: true, conflict: false, confirmedRun: { runGeneration: 1, revision: 1 } });
    expect(route.nextRun?.baseRunGeneration).toBeUndefined();
    expect(disk.run).toEqual(route.nextRun);
    const abandoned = await abandonAuthorizedOvercontrolRun(initial, route.nextRun, io, route.confirmedRun);
    expect(abandoned).toMatchObject({
      abandoned: true,
      nextRun: null,
      confirmedRun: null,
      checkpointPersistenceState: 'none',
    });
    expect(disk.save).toMatchObject({ runGeneration: 2, activeRunAuth: null });
  });

  it.each(['token', 'runId', 'generation', 'abandoned', 'missing'] as const)(
    'R7 授权回读失败，恢复后归属不匹配 %s，旧会话无法补写断点',
    async (mismatch) => {
      const { io, disk } = session();
      failMainReadAfterWrite(io);
      const start = await startAuthorizedOvercontrolRun(initial, options, io);
      const auth = disk.save.activeRunAuth!;
      if (mismatch === 'token') auth.authToken += '-other';
      if (mismatch === 'runId') auth.runId = 'other';
      if (mismatch === 'generation') disk.save.runGeneration++;
      if (mismatch === 'abandoned') disk.save.abandonedRunIds = [options.runId];
      if (mismatch === 'missing') disk.save.activeRunAuth = null;
      const before = structuredClone(disk.save);
      const stale = await advanceOvercontrolIntermissionStep(
        initial,
        start.nextRun!,
        selectFirst,
        io,
        start.confirmedRun,
      );
      expect(stale).toMatchObject({ ok: false, conflict: true, staleConflict: true });
      expect(disk.run).toBeNull();
      expect(disk.save).toEqual(before);
    },
  );

  it('R7 纯内存旧局无法认领另一页刚分配的第 1 世代，即使 runId 相同且没有断点', async () => {
    const { io, disk } = session();
    disk.failSave = true;
    const old = await startAuthorizedOvercontrolRun(initial, options, io);
    disk.failSave = false;
    disk.failRun = true;
    const fresh = await startAuthorizedOvercontrolRun(initial, options, io);
    expect(disk.save.runGeneration).toBe(1);
    expect(disk.run).toBeNull();
    disk.failRun = false;
    expect((await resolveResumeOvercontrolRun(initial, old.nextRun, null, io)).staleConflict).toBe(true);
    expect(disk.run).toBeNull();
    expect((await resolveResumeOvercontrolRun(initial, fresh.nextRun, null, io)).checkpointPersistenceState).toBe(
      'persisted',
    );
  });

  it('R7 真实 700000 试炼从内存推进，1-3 世代授权回读失败后仍能领取 80 零件并记 1 次通关', async () => {
    const { io, disk } = session();
    disk.failSave = true;
    const started = await startAuthorizedOvercontrolRun(initial, options, io);
    const first = await advanceOvercontrolIntermissionStep(
      initial,
      started.nextRun!,
      selectFirst,
      io,
      started.confirmedRun,
    );
    const mid = await settleRunVictorySession({
      ...battle(first.nextRun!, io, 'victory', first.confirmedRun),
      ...playForSettlement(buildRunConfig(first.nextRun!)),
    });
    expect(mid).toMatchObject({ nextRun: { revision: 2, baseRunGeneration: 0 }, confirmedRun: null });
    disk.failSave = false;
    failMainReadAfterWrite(io);
    const chosen = await advanceOvercontrolIntermissionStep(
      mid.nextSave,
      mid.nextRun!,
      selectFinal,
      io,
      mid.confirmedRun,
    );
    expect(chosen).toMatchObject({ ok: true, checkpointPersistenceState: 'unverified', confirmedRun: null });
    expect(disk.run).toBeNull();
    expect(disk.save.runGeneration).toBe(1);
    const request = {
      ...battle(chosen.nextRun!, io, 'victory', chosen.confirmedRun),
      ...playForSettlement(buildRunConfig(chosen.nextRun!)),
    };
    const result = await settleRunVictorySession(request);
    expect(result.staleConflict).not.toBe(true);
    expect(result.victoryInfo).toMatchObject({ earnedScrap: 80, persistenceState: 'persisted' });
    expect(disk.save).toMatchObject({
      runGeneration: 1,
      activeRunAuth: null,
      offlineScrap: 80,
      campaignFlags: { act1TrialClears: 1 },
    });
    await settleRunVictorySession(request);
    expect(disk.save.offlineScrap).toBe(80);
    expect(disk.save.campaignFlags.act1TrialClears).toBe(1);
  });

  it.each(['intermission', 'mitigate', 'route', 'other', 'abandon'] as const)(
    'R7 revision 1 回读失败后连续操作 %s，分别跟踪内存进度与确认断点',
    async (scenario) => {
      const { io, disk } = session();
      const start = await startAuthorizedOvercontrolRun(initial, options, io);
      failNextReadAfterWrite(io);
      const first = await advanceOvercontrolIntermissionStep(
        initial,
        start.nextRun!,
        selectFirst,
        io,
        start.confirmedRun,
      );
      expect(first).toMatchObject({
        nextRun: { revision: 1 },
        confirmedRun: { revision: 0 },
        checkpointPersistenceState: 'unverified',
      });
      const req = battle(first.nextRun!, io, 'victory', first.confirmedRun);
      if (scenario === 'other' || scenario === 'abandon') {
        const other = await restoreAuthorizedOvercontrolRun(initial, io);
        if (scenario === 'other') await settleRunVictorySession(battle(other.nextRun!, io, 'victory'));
        else await abandonAuthorizedOvercontrolRun(initial, other.nextRun, io, other.confirmedRun);
        const snapshot = structuredClone(disk);
        expect((await settleRunVictorySession(req)).staleConflict).toBe(true);
        expect(disk).toEqual(snapshot);
        return;
      }
      disk.failRun = true;
      const mid = await settleRunVictorySession(req);
      expect(mid).toMatchObject({
        nextRun: { revision: 2, currentNodeIndex: 1 },
        confirmedRun: { revision: 1 },
        checkpointPersistenceState: 'session_only',
      });
      expect(disk.run).toEqual(mid.confirmedRun);
      let local = { nextRun: mid.nextRun, confirmedRun: mid.confirmedRun };
      if (scenario !== 'intermission') {
        local = await advanceOvercontrolIntermissionStep(
          initial,
          mid.nextRun!,
          scenario === 'mitigate' ? { kind: 'mitigate' } : selectFinal,
          io,
          mid.confirmedRun,
        );
        expect(local).toMatchObject({
          nextRun: { revision: 3 },
          confirmedRun: { revision: 1 },
          checkpointPersistenceState: 'session_only',
        });
      }
      disk.failRun = false;
      const restored =
        scenario === 'route'
          ? await resolveResumeOvercontrolRun(initial, local.nextRun, local.confirmedRun, io)
          : await advanceOvercontrolIntermissionStep(initial, local.nextRun!, selectFinal, io, local.confirmedRun);
      expect(restored).toMatchObject({ staleConflict: false, checkpointPersistenceState: 'persisted' });
      expect(restored.confirmedRun).toEqual(restored.nextRun);
      expect(disk.run).toMatchObject({
        currentNodeIndex: 1,
        selectedRouteStageId: '1-3',
        revision: scenario === 'mitigate' ? 4 : 3,
        mitigationUsed: scenario === 'mitigate',
      });
    },
  );

  it.each(['write', 'readback'])(
    'R7 真实 1-1 / 100000 首通 %s 失败后重试保留奖励、成就和完整解锁摘要，只增加一次余额',
    async (failure) => {
      const { io, disk } = session();
      disk.save = createDefaultCampaignSaveV2();
      disk.failSave = failure === 'write';
      if (failure === 'readback') failMainReadAfterWrite(io);
      const request = {
        ...playForSettlement({ ...createDefaultRunConfig('1-1', 'engineers', 100000), runId: 'r7-campaign' }),
        save: disk.save,
        activeRun: null,
        activeDaily: null,
        debugRunPreview: null,
        isTainted: false,
        io,
        fallbackRunId: 'unused',
      };
      const first = await settleRunVictorySession(request);
      expect(first.victoryInfo).toMatchObject({ earnedScrap: 80, persistenceState: 'session_only' });
      expect(disk.save.offlineScrap).toBe(failure === 'write' ? 0 : 80);
      disk.failSave = false;
      const retry = await settleRunVictorySession({ ...request, save: first.nextSave });
      expect(retry.victoryInfo).toMatchObject({
        ...first.victoryInfo,
        earnedScrap: 80,
        newlyUnlockedStage: '1-2',
        newlyUnlockedWorkshop: true,
        persistenceState: 'persisted',
        warning: null,
      });
      expect(disk.save).toMatchObject({
        offlineScrap: 80,
        totalRuns: 1,
        saveRevision: 1,
        settledRunIds: ['r7-campaign'],
      });
    },
  );

  it('R7 战败重试保留原局保底奖励和已确认余额', async () => {
    const { io, disk } = session();
    disk.failSave = true;
    const request = {
      save: initial,
      activeRun: null,
      debugRunPreview: null,
      isTainted: false,
      io,
      fallbackRunId: 'unused',
      snap: {
        ...new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100000)).getSnapshot(),
        status: 'defeat' as const,
        runId: 'r7-defeat',
        progress: 0.5,
        kills: 0,
      },
    };
    const first = await settleRunDefeatSession(request);
    disk.failSave = false;
    const retry = await settleRunDefeatSession({ ...request, save: first.nextSave });
    expect(retry).toMatchObject({ earnedScrap: 19, rewardPersistenceState: 'persisted', warning: null });
    expect(disk.save).toMatchObject({ offlineScrap: 19, totalRuns: 1, settledRunIds: ['r7-defeat'] });
  });

  it('R6 Web Locks 拒绝时首屏、战败、连闯、消费和偏好均显式失败，恢复后重试', async () => {
    setStorageLockProvider(null);
    const { disk, io } = session();
    disk.save.offlineScrap = 76;
    delete io.lockProvider;
    const run = await lastNode({ ...io, lockProvider: createMemoryStorageLockProvider() });
    const before = structuredClone(disk);
    const rejected = vi.fn(() => Promise.reject(new DOMException('denied', 'SecurityError')));
    const open = vi.fn();
    vi.stubGlobal('navigator', { locks: { request: rejected } });
    vi.stubGlobal('indexedDB', { open });
    try {
      const loss = {
        ...battle(run, io, 'defeat'),
        activeRun: null,
        snap: {
          ...new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100000)).getSnapshot(),
          status: 'defeat' as const,
          runId: 'recover-loss',
          progress: 0.5,
          kills: 0,
        },
      };
      const results = await Promise.all([
        restoreAuthorizedOvercontrolRun(initial, io),
        settleRunDefeatSession(loss),
        settleRunVictorySession(battle(run, io, 'victory')),
        abandonAuthorizedOvercontrolRun(initial, run, io),
        startAuthorizedOvercontrolRun(initial, options, io),
        applyCampaignAction(initial, { kind: 'purchase', upgradeId: 'ws_squad_reserve' }, io),
        applyCampaignAction(initial, { kind: 'preferences', patch: { settings: { bgmVolume: 0.3 } } }, io),
      ]);
      for (const result of results) {
        expect(result).toMatchObject({ lockStatus: 'rejected', persisted: false, persistenceState: 'session_only' });
        expect(result.warning).toContain('独占锁');
      }
      expect(results[1].rewardPersistenceState).toBe('session_only');
      expect(results[2].victoryInfo?.persistenceState).toBe('session_only');
      expect(open).not.toHaveBeenCalled();
      expect(disk).toEqual(before);
      vi.stubGlobal('navigator', {
        locks: { request: (_key: string, _opts: unknown, run: () => unknown) => Promise.resolve(run()) },
      });
      vi.stubGlobal('indexedDB', pageIndexedDB());
      expect((await settleRunDefeatSession({ ...loss, save: results[1].nextSave })).rewardPersistenceState).toBe(
        'persisted',
      );
      expect(disk.save.offlineScrap).toBe(95);
      expect(
        (await applyCampaignAction(initial, { kind: 'purchase', upgradeId: 'ws_squad_reserve' }, io)).persisted,
      ).toBe(true);
      expect(disk.save.offlineScrap).toBe(55);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('R6 普通战败、每日通关和偏好共用有序待确认队列，重复确认只结算一次', async () => {
    const { io, disk } = session();
    disk.save = parseCampaignSaveV2({
      completedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
    });
    disk.failSave = true;
    const daily = createDailyBreachDefinition('2026-12-16');
    const sim = new M1CoreSimulation({ ...daily.runConfig, runId: 'daily-r6' });
    const shared = { activeRun: null, debugRunPreview: null, isTainted: false, io, fallbackRunId: 'unused' };
    const loss = await settleRunDefeatSession({
      ...shared,
      save: disk.save,
      snap: {
        ...new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100000)).getSnapshot(),
        status: 'defeat',
        runId: 'loss-r6',
        progress: 0.5,
        kills: 0,
      },
    });
    expect(loss.nextSave.offlineScrap).toBe(19);
    const args = {
      ...shared,
      activeDaily: daily,
      profile: sim.getBehaviorProfile(),
      snap: {
        ...sim.getSnapshot(),
        status: 'victory' as const,
        rank: 'A' as const,
        score: 3000,
        elapsed: 100,
        kills: 200,
      },
    };
    const win = await settleRunVictorySession({ ...args, save: loss.nextSave });
    expect(win.nextSave.offlineScrap).toBe(99);
    expect(win.nextSave.dailyRecords).toHaveLength(1);
    expect(disk.save.offlineScrap).toBe(0);
    disk.failSave = false;
    const patch = await applyCampaignAction(
      win.nextSave,
      { kind: 'preferences', patch: { settings: { voiceVolume: 0.4 } } },
      io,
    );
    expect(patch.persisted).toBe(true);
    await settleRunVictorySession({ ...args, save: win.nextSave });
    expect(disk.save).toMatchObject({
      settledRunIds: ['loss-r6', 'daily-r6'],
      offlineScrap: 99,
      totalRuns: 2,
      settings: { voiceVolume: 0.4 },
    });
    expect(disk.save.dailyRecords).toHaveLength(1);
  });
});

describe('R6 页面真实结算和突击承接回调', () => {
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  afterEach(() => {
    vi.doUnmock('react');
    vi.doUnmock('../PlayableFirstScene');
    vi.doUnmock('../../ui/useUpdateCheck');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  });

  // Node 下只替换 Hook 调度、计时器及渲染场景。事件、按钮、存档事务和模拟终局均使用正式代码。
  async function mountPage(firstErrorKey?: string, search = '') {
    vi.resetModules();
    const slots: unknown[] = [];
    let index = 0;
    const effects: Array<() => void> = [];
    const timers = new Map<number, () => void>();
    const intervals = new Map<number, () => void>();
    const events = new Map<string, () => void>();
    let callbacks!: PlayableCallbacks;
    const loadStage = vi.fn();
    const startTrainingDrill = vi.fn();
    const applySettings = vi.fn();
    const setStartingSquad = vi.fn();
    const setRenderingPaused = vi.fn();
    const stateWrite = vi.fn();
    const playInterfaceVoice = vi.fn();
    let { snap, profile } = playForSettlement({
      ...createDefaultRunConfig('1-1', 'engineers', 100000),
      runId: 'campaign-100000',
    });
    const env = {
      reject: false,
      quota: false,
      disk: createDefaultCampaignSaveV2(),
      run: null as OvercontrolRunSave | null,
      failRun: false,
      failReadRevision: null as number | null,
      failAuthRead: false,
      failSettlementRead: false,
      blockSaveRead: false,
    };
    let initialized = !firstErrorKey;
    let firstRead = true;
    const legacy = {
      ...createDefaultSave(),
      liberatedDomains: ['domain-01-logistics'],
      unlockedSquads: ['engineers', 'couriers'],
      selectedSquadId: 'couriers',
      totalRuns: 35,
      bestKills: 456,
    };
    const extraStorage = new Map<string, string>();
    function getItem(key: string) {
      if (firstRead && firstErrorKey === key) {
        firstRead = false;
        throw new Error('首次读取暂不可用');
      }
      if (key === RUN_STORAGE_KEY_V2) {
        if (env.run && env.run.revision === env.failReadRevision) {
          env.failReadRevision = null;
          throw new Error('断点写后回读失败');
        }
        return env.run && JSON.stringify(env.run);
      }
      if (key === STORAGE_KEY_V2) {
        if (env.failSettlementRead && env.disk.settledRunIds.length) {
          env.failSettlementRead = false;
          throw new Error('结算主档写入后的首次读取失败');
        }
        if (env.failAuthRead && env.disk.activeRunAuth) {
          env.failAuthRead = false;
          throw new Error('授权回读暂不可用');
        }
        if (env.blockSaveRead) throw new Error('主档暂不可读');
        return initialized ? JSON.stringify(env.disk) : null;
      }
      if (key === STORAGE_KEY) return JSON.stringify(legacy);
      return extraStorage.get(key) ?? null;
    }
    const setItem = vi.fn((key: string, data: string) => {
      if (env.quota) throw new DOMException('full', 'QuotaExceededError');
      if (key === RUN_STORAGE_KEY_V2) {
        if (env.failRun) throw new DOMException('full', 'QuotaExceededError');
        env.run = JSON.parse(data);
        return;
      }
      if (key === STORAGE_KEY_V2) {
        initialized = true;
        env.disk = JSON.parse(data);
        return;
      }
      extraStorage.set(key, data);
    });
    const lock = vi.fn((_name: string, _mode: unknown, run: () => unknown) =>
      env.reject ? Promise.reject(new DOMException('blocked', 'SecurityError')) : Promise.resolve(run()),
    );
    vi.stubGlobal('navigator', { locks: { request: lock } });
    vi.stubGlobal('indexedDB', pageIndexedDB());
    vi.stubGlobal('window', {
      location: { search },
      localStorage: {
        getItem,
        setItem,
        removeItem(key: string) {
          if (key === RUN_STORAGE_KEY_V2) env.run = null;
          else extraStorage.delete(key);
        },
      },
      addEventListener: (name: string, fn: () => void) => events.set(name, fn),
      removeEventListener: (name: string) => events.delete(name),
      setTimeout: (fn: () => void, ms: number) => {
        timers.set(ms, fn);
        return ms;
      },
      clearTimeout: (id: number) => timers.delete(id),
      setInterval: (fn: () => void, ms: number) => {
        intervals.set(ms, fn);
        return ms;
      },
      clearInterval: (id: number) => intervals.delete(id),
    });
    vi.doMock('../PlayableFirstScene', () => ({
      PlayableFirstScene: class {
        constructor(_host: unknown, options: PlayableCallbacks) {
          callbacks = options;
        }
        loadStage = loadStage;
        startTrainingDrill = startTrainingDrill;
        getBehaviorProfile = () => profile;
        isCurrentRunDebugTainted = () => false;
        getCurrentRunId = () => snap.runId;
        applyStageLighting() {}
        applySettings = applySettings;
        setStartingSquad = setStartingSquad;
        setRenderingPaused = setRenderingPaused;
        playInterfaceVoice = playInterfaceVoice;
        endHomeDrive() {}
        togglePause() {
          snap = { ...snap, status: snap.status === 'playing' ? 'paused' : 'playing' };
          callbacks.onHudUpdate?.(snap);
        }
        returnToHub() {
          callbacks.onHudUpdate?.({ ...snap, status: 'ready' });
        }
        restartGame = vi.fn();
      },
    }));
    vi.doMock('../../ui/useUpdateCheck', () => ({ useUpdateCheck: () => ({ available: null }) }));
    vi.doMock('react', async () => ({
      ...(await vi.importActual<typeof import('react')>('react')),
      useRef(value: unknown) {
        return (slots[index++] ??= { current: value });
      },
      useState(value: unknown) {
        const key = index++;
        if (!(key in slots)) slots[key] = typeof value === 'function' ? value() : value;
        return [
          slots[key],
          (next: unknown) => {
            stateWrite(next);
            slots[key] = typeof next === 'function' ? next(slots[key]) : next;
          },
        ];
      },
      useLayoutEffect() {},
      useCallback(fn: unknown, deps: unknown[]) {
        const key = index++;
        const last = slots[key] as { deps: unknown[]; fn: unknown } | undefined;
        if (last && deps.every((dep, i) => dep === last.deps[i])) return last.fn;
        slots[key] = { deps, fn };
        return fn;
      },
      useEffect(fn: () => void | (() => void), deps: unknown[]) {
        const key = index++;
        const last = slots[key] as { deps: unknown[]; close?: () => void } | undefined;
        if (last && deps.every((dep, i) => dep === last.deps[i])) return;
        effects.push(() => {
          last?.close?.();
          slots[key] = { deps, close: fn() };
        });
      },
    }));
    const { V2FirstSceneView, PlaqueCertificate } = await import('../V2FirstSceneView');
    const { HomeScreen: PageHomeScreen } = await import('../HomeAndStoryShell');
    type Props = {
      children?: unknown;
      className?: string;
      'aria-label'?: string;
      ref?: { current: unknown };
      onClick?: (ev: { nativeEvent: Event; target?: unknown; stopPropagation?: () => void }) => void;
      onPointerDown?: (ev: { target?: unknown; stopPropagation?: () => void }) => void;
      onOpenSettings?: () => void;
      onUpdateSettings?: (patch: { bgmVolume: number }) => void;
      onClearAllSaves?: () => void;
      onDeployCampaign?: (stage: '1-1', squad: 'engineers', asc: 0, ev: undefined, opts: { nakedChallenge: boolean }) => void;
      onOpenHub?: () => void;
      onBackHome?: () => void;
      onClose?: () => void;
      onResumeOvercontrolRun?: () => Promise<void>;
      activeRun?: OvercontrolRunState | null;
      onStartOvercontrolRun?: (squad: 'engineers', asc: 0, event: undefined, trial: 'act1') => Promise<void>;
      onSelectRouteAndDeploy?: (stage: '1-1' | '1-3') => Promise<void>;
      onDeployDaily?: () => void;
      onJumpOvercontrolRunPreview?: () => void;
      onFinishToHome?: () => void;
      onStartBattleNow?: () => void;
    };
    function render() {
      index = 0;
      const tree = V2FirstSceneView();
      const buttons = new Map<string, Props>();
      let details = '';
      let modal = '';
      const components: Props[] = [];
      let home: HomeScreenProps | undefined;
      let handoffOverlay: Props | undefined;
      function visit(node: unknown): string {
        if (Array.isArray(node)) return node.map(visit).join('');
        if (!isValidElement<Props>(node))
          return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
        if (node.type === PageHomeScreen && isValidElement<HomeScreenProps>(node)) home = node.props;
        if (node.props['aria-label'] === '突击章节承接') handoffOverlay = node.props;
        if (node.props.className === 'v2-canvas-host' && node.props.ref) node.props.ref.current = {};
        const text = visit(node.props.children);
        if (node.props.className === 'v2-armament-scroll') details = renderToStaticMarkup(node);
        if (node.type === PlaqueCertificate || node.props['aria-label'] === '武器箱三选一' ||
            node.props.className?.includes('v2-settlement is-')) modal = renderToStaticMarkup(node);
        if (node.type === 'button') buttons.set(text || node.props['aria-label'] || '', node.props);
        if (typeof node.type === 'function') components.push(node.props);
        return text;
      }
      const text = visit(tree);
      effects.splice(0).forEach((fn) => fn());
      return {
        text,
        details,
        modal,
        components,
        home,
        handoffOverlay,
        tapHandoffScreen(onButton = false) {
          expect(handoffOverlay, '未找到突击章节承接弹窗').toBeDefined();
          handoffOverlay!.onPointerDown!({
            target: { closest: (selector: string) => (onButton && selector === 'button' ? {} : null) },
            stopPropagation: () => {},
          });
        },
        click(label: string) {
          const button = [...buttons].find(([key]) => key.includes(label));
          expect(button, '未找到按钮 ' + label).toBeDefined();
          button![1].onClick!({ nativeEvent: new Event('click') });
        },
      };
    }
    return {
      env,
      render,
      loadStage,
      startTrainingDrill,
      timers,
      intervals,
      events,
      setItem,
      lock,
      applySettings,
      setStartingSquad,
      setRenderingPaused,
      stateWrite,
      playInterfaceVoice,
      get callbacks() { return callbacks; },
      battle(snapshot: M1Snapshot, reward: Parameters<NonNullable<PlayableCallbacks['onReward']>>[0] = null) {
        snap = snapshot;
        callbacks.onHudUpdate?.(snap);
        callbacks.onReward?.(reward);
      },
      defeat(config: RunConfig) {
        ({ snap, profile } = playForSettlement(config, false));
        callbacks.onHudUpdate?.(snap);
        callbacks.onRunDefeat?.(snap);
      },
      win(config?: RunConfig, openingLeftSec = 0) {
        if (config) ({ snap, profile } = playForSettlement(config, true, openingLeftSec));
        callbacks.onHudUpdate?.(snap);
        callbacks.onRunVictory?.(snap);
      },
    };
  }

  it('首页首帧后才预热中枢，撕单、中枢、车间和设置仅在最后一层关闭后恢复渲染', async () => {
    const page = await mountPage();
    vi.stubGlobal('document', { getElementById: () => null });
    const first = page.render();
    expect(page.timers.has(350)).toBe(false);
    page.callbacks.onFirstRender!();
    expect(page.timers.has(350)).toBe(true);
    expect(page.setRenderingPaused).toHaveBeenLastCalledWith(true);
    first.components.find(c => c.onFinishToHome)!.onFinishToHome!();
    const home = page.render().home!;
    expect(page.setRenderingPaused).toHaveBeenLastCalledWith(false);
    for (const open of [home.onOpenHub, home.onOpenWorkshop]) {
      open();
      const hub = page.render().components.find(c => c.onBackHome)!;
      expect(page.setRenderingPaused).toHaveBeenLastCalledWith(true);
      page.setRenderingPaused.mockClear();
      hub.onOpenSettings!();
      page.render().components.find(c => c.onClose)!.onClose!();
      page.render();
      expect(page.setRenderingPaused).not.toHaveBeenCalled();
      hub.onBackHome!();
      page.render();
      expect(page.setRenderingPaused).toHaveBeenLastCalledWith(false);
    }
    home.onOpenSettings();
    const settings = page.render().components.find(c => c.onClose)!;
    expect(page.setRenderingPaused).toHaveBeenLastCalledWith(true);
    settings.onClose!();
    page.render();
    expect(page.setRenderingPaused).toHaveBeenLastCalledWith(false);
  });

  it('暂停、三选一与胜败结算停止渲染，3-3 结案证明与解放演出继续运行', async () => {
    const page = await mountPage();
    page.render().components.find(c => c.onFinishToHome)!.onFinishToHome!();
    page.render();
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 100002));
    sim.jumpToBossPhase2();
    const snap = sim.getSnapshot();
    for (const status of ['paused', 'choosing', 'defeat', 'victory'] as const) {
      page.battle({ ...snap, status });
      page.render();
      expect(page.setRenderingPaused).toHaveBeenLastCalledWith(true);
      page.battle(status === 'victory' ? { ...snap, boss: { ...snap.boss!, phase: 'liberating' } } : snap);
      page.render();
      expect(page.setRenderingPaused).toHaveBeenLastCalledWith(false);
    }
  });

  it('关闭调试显示时指标不会写入 React 状态，打开后同一回调开始更新', async () => {
    const page = await mountPage();
    const home = page.render().home!;
    const { onMetrics, metricsNeeded } = page.callbacks;
    const metrics = { fps: 49, frameMs: 20, drawCalls: 60, triangles: 2000, width: 390, height: 844, dpr: 1 };
    expect(metricsNeeded!()).toBe(false);
    page.stateWrite.mockClear();
    onMetrics!(metrics);
    expect(page.stateWrite).not.toHaveBeenCalled();
    for (let i = 0; i < 7; i++) home.onLogoTap!();
    page.render();
    expect(metricsNeeded!()).toBe(true);
    onMetrics!(metrics);
    expect(page.stateWrite).toHaveBeenLastCalledWith(metrics);
  });

  it('暂停页保留最近六句无线电通讯，忽略待机播报，新局清空', async () => {
    const page = await mountPage();
    page.render();
    const sim = new M1CoreSimulation(100000);
    sim.startRun();
    page.battle({ ...sim.getSnapshot(), status: 'paused' });
    for (let i = 0; i <= 7; i++) {
      page.callbacks.onSubtitle!({ id: i === 7 ? 'lobby_7' : 'radio_' + i,
        speaker: 'engineers', speakerName: '老周', text: '测试通讯' + i, expiresAt: i });
    }
    page.callbacks.onSubtitle!(null);
    const log = page.render().details;
    expect(log).toContain('近期无线电通讯 · 6');
    expect(log).not.toMatch(/测试通讯[07]/);
    expect(log.match(/测试通讯\d/g)).toEqual([1, 2, 3, 4, 5, 6].map(i => '测试通讯' + i));
    page.callbacks.onRunStart!();
    expect(page.render().details).not.toContain('近期无线电通讯');
  });

  it('3-3 伪装期显示本局战绩，屏蔽引擎提前出现的横幅和破局提示', async () => {
    const page = await mountPage();
    page.render();
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 100002));
    sim.jumpToBossPhase2();
    const hud = { ...sim.getSnapshot(), score: 19183, kills: 142, elapsed: 97.8 };
    const mp = hud.boss!.metaPlaque!;
    mp.elapsedSec = 5.99;
    page.battle(hud);
    const view = page.render();
    for (const value of ['托管结案证明', 'RANK S', '19183', '142', '98s', '签收 S 级永久休假', '第 99 条']) {
      expect(view.modal).toContain(value);
    }
    expect(view.text + view.modal).not.toMatch(/滑向|签字封印|轰碎|紧急通讯|牌匾|总闸|异常脉动/);
    page.battle({ ...hud, boss: { ...hud.boss!, metaPlaque: { ...mp, elapsedSec: 6 } } });
    expect(page.render().modal).toContain('紧急通讯');
  });

  it('武器箱三种选择分色，胜败结算主操作在默认折叠的完整战报上方', async () => {
    const page = await mountPage();
    page.render();
    const snap = new M1CoreSimulation(100000).getSnapshot();
    page.battle({ ...snap, status: 'choosing',
      pendingCrateChoice: { weaponId: 'overload_gatling', moduleId: 'arc_chain_mod' } });
    const crate = page.render().modal;
    for (const label of ['SWAP WEAPON', 'WELD MODULE', 'FIELD SALVAGE', 'is-accent-amber', 'is-accent-cyan',
      'is-accent-orange', '20 秒', '电弧链闪', '队员 +2']) expect(crate).toContain(label);
    for (const status of ['victory', 'defeat'] as const) {
      page.battle({ ...snap, status, rank: 'A', score: 3500 });
      const [summary, detail] = page.render().modal.split('<details class="v2-settlement-details">');
      expect(summary).toContain('v2-brief-stats');
      expect(summary).toContain('v2-primary-btn');
      expect(summary).not.toContain('v2-stat-grid');
      expect(detail).toContain('展开详细战报与黑匣子档案');
      expect(detail).toContain('v2-stat-grid');
    }
  });

  it('武装角标与暂停键打开同一状态单，按本局配置展示改装、继承、分幕流派和遗物', async () => {
    const page = await mountPage();
    page.render();
    const levels = { ws_aegis_plate: 2, ws_gate_torque: 0 };
    const sim = new M1CoreSimulation({
      ...createDefaultRunConfig('2-2', 'engineers', 100004),
      workshopLevels: levels,
      activeTargetedPatches: ['patch_lane_dampener'],
      actCarryOver: { kind: 'weapon', actId: 'act2', fromStageId: '2-1', title: '军火', desc: '军火',
        weaponId: 'overload_gatling', badgeText: '继承 · 电弧炮' },
    });
    sim.startRun();
    levels.ws_aegis_plate = 0;
    sim.debugSetBuild('missile_turrets', 'chain_overload');
    sim.debugSetTroops(12);
    sim.debugGrantRelic('red_estop');
    sim.debugGrantRelic('red_estop');
    const current = { ...sim.getSnapshot(), campaignOverclockTier: 2 as const, rockBoostTimer: 1.1 };
    page.battle(current);
    const playing = page.render();
    for (const label of ['护盾 ×2', '急停 ×2', '超频 20s', '增伤', '武装 ×5']) expect(playing.text).toContain(label);
    playing.click('武装 ×5');
    const paused = page.render();
    for (const label of ['本局武装与状态单', '继续推进', '返回首页']) expect(paused.text).toContain(label);
    for (const label of ['离线工程班', '过载电弧炮', '高速连射', '12 兵', '距首台机甲差 6 兵', '高压导雷浮游炮',
      '大坝过载跳闪网', current.duoSynergy!.title, '战役超频 Lv.2', '手焊离网护甲 Lv.2', '继承 · 电弧炮',
      '大红实体蘑菇急停按钮 Lv.2', '濒死急停次数 +1', '本局触发 0 次', current.mutator.title, '偏好车道减速力场']) {
      expect(paused.details).toContain(label);
    }
    paused.click('继续推进');
    page.render().click('暂停游戏');
    expect(page.render().details).toBe(paused.details);
  });

  it('挡伤与收获可并存，护盾耗尽、常驻超频、机甲编队和空遗物均有明确提示', async () => {
    const page = await mountPage();
    page.render();
    const sim = new M1CoreSimulation(100001);
    sim.startRun();
    sim.debugSetTroops(18);
    sim.debugSetAegis(2);
    sim.debugTriggerDamageCase('shield_block');
    page.battle(sim.getSnapshot(), { title: '★ 超载金门 +3', detail: '超频 12s · 炮台 + 4导弹', tone: 'gold', durationMs: 1400 });
    const block = page.render();
    expect(block.text).toContain('护盾抵挡剩 1 层 · 高压激光墙');
    expect(block.text).toContain('★ 超载金门 +3');
    sim.debugTriggerDamageCase('shield_block');
    page.battle({ ...sim.getSnapshot(), overclockTimer: 898, overclockDuration: 999 });
    const empty = page.render();
    for (const label of ['无盾', '护盾碎裂 · 高压激光墙', '常驻超频']) expect(empty.text).toContain(label);
    empty.click('武装 ×0');
    const paused = page.render();
    expect(paused.details).toContain('1 台机甲 + 4 护卫');
    expect(paused.details).toContain('尚未获取');
  });

  it('设置页拒锁后保留原档和清档入口，恢复可写后重试才关闭设置并重置', async () => {
    const page = await mountPage();
    page.env.disk.offlineScrap = 300;
    page.env.disk.settings.bgmVolume = 0.32;
    page.render().components.find(c => c.onFinishToHome)!.onFinishToHome!();
    await flush();
    page.render().components.find(c => c.onOpenSettings)!.onOpenSettings!();
    page.env.reject = true;
    page.render().components.find(c => c.onClearAllSaves)!.onClearAllSaves!();
    await flush();
    const failed = page.render();
    expect(failed.text).toContain('跨页独占锁请求失败');
    expect(page.env.disk.offlineScrap).toBe(300);
    expect(failed.home?.save.offlineScrap).toBe(300);
    page.env.reject = false;
    failed.components.find(c => c.onClearAllSaves)!.onClearAllSaves!();
    await flush();
    expect(page.render().components.some(c => c.onClearAllSaves)).toBe(false);
    expect(page.env.disk).toMatchObject({ offlineScrap: 0, settings: { bgmVolume: 0.32 } });
  });

  it('旧战役胜利写入失败后同步另一页的新战役，重试结算继续核对原始出击身份', async () => {
    const page = await mountPage();
    const old = createFreshCampaignProgression({ campaignId: 'old', squadId: 'engineers', stageSeed: 100000 });
    page.env.disk.campaignProgress = old;
    page.render().components.find(c => c.onFinishToHome)!.onFinishToHome!();
    await flush();
    page.render().home!.onQuickDeploy('1-1', 'engineers', 0);
    const cfg = page.loadStage.mock.calls[0]![0] as RunConfig;
    expect(cfg.campaignProgression).toMatchObject({ campaignId: 'old', revision: 1 });
    page.env.quota = true;
    page.win({ ...cfg, runId: 'old-victory' });
    await flush();
    expect(page.render().text).toContain('重试结算');
    page.env.quota = false;
    const fresh = { ...old, campaignId: 'fresh' };
    page.env.disk.campaignProgress = fresh;
    await syncPage(page);
    page.render().click('重试结算');
    await flush();
    const result = page.render();
    expect(result.text).toContain('本场战果已过期');
    expect(result.text).not.toContain('推进下一关');
    expect(page.env.disk).toMatchObject({ campaignProgress: fresh, totalRuns: 0, offlineScrap: 0 });
  });

  it('首关建档暂时失败后恢复存储，保留本页创建的战役身份并仅结算一次', async () => {
    const page = await mountPage();
    page.render().components.find(c => c.onFinishToHome)!.onFinishToHome!();
    await flush();
    page.env.quota = true;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    page.render().home!.onQuickDeploy('1-1', 'engineers', 0);
    await flush();
    expect(page.env.disk.campaignProgress).toBeNull();
    const cfg = page.loadStage.mock.calls[0]![0] as RunConfig;
    page.env.quota = false;
    page.win({ ...cfg, runId: 'first-victory' });
    await flush();
    expect(page.env.disk).toMatchObject({
      totalRuns: 1, settledRunIds: ['first-victory'],
      campaignProgress: { campaignId: cfg.campaignProgression!.campaignId, revision: 2, nextStageId: '1-2' },
    });
  });

  it.each(['立即切入', '倒计时'])('裸装通关后%s命中同队同关的战役，仍按选中的军火补给独立出击', async (entry) => {
    const page = await mountPage();
    const progress = createFreshCampaignProgression({
      campaignId: 'in-progress', stageId: '1-2', squadId: 'engineers', stageSeed: 222222,
    });
    page.env.disk = parseCampaignSaveV2({ completedStages: ['1-1'], campaignProgress: progress });
    page.render().components.find(c => c.onFinishToHome)!.onFinishToHome!();
    await flush();
    page.render().components.find(c => c.onOpenHub)!.onOpenHub!();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    page.render().components.find(c => c.onDeployCampaign)!.onDeployCampaign!('1-1', 'engineers', 0, undefined, { nakedChallenge: true });
    const config = page.loadStage.mock.calls[0]![0] as RunConfig;
    expect(config.campaignProgression).toBeUndefined();
    page.win({ ...config, runId: 'independent' });
    await flush();
    page.render().click('军火补给');
    page.render().click('推进下一关');
    await flush();
    const handoff = page.render();
    if (entry === '立即切入') handoff.click('立即切入');
    else page.timers.get(5000)!();
    await flush();
    const next = page.loadStage.mock.calls[1]![0] as RunConfig;
    expect(next).toMatchObject({ stageId: '1-2', squadId: 'engineers', actCarryOver: { kind: 'weapon' } });
    expect(next.campaignProgression).toBeUndefined();
    expect(new M1CoreSimulation(next).getSnapshot().weaponId).toBe(next.actCarryOver!.weaponId);
    expect(page.env.disk.campaignProgress).toEqual(progress);
  });

  it('首页从老周切到阿驰后明确独立出击，切回老周恢复继承编队和种子', async () => {
    const page = await mountPage();
    const progress = createFreshCampaignProgression({
      campaignId: 'home', stageId: '2-1', squadId: 'engineers', stageSeed: 222222,
    });
    page.env.disk = parseCampaignSaveV2({
      completedStages: ['1-1', '1-2', '1-3'], selectedStageId: '2-1', campaignProgress: progress,
    });
    page.render().components.find(c => c.onFinishToHome)!.onFinishToHome!();
    await flush();
    const home = () => page.render().home!;
    home().onSelectSquad('couriers');
    await flush();
    const independent = home();
    expect(renderToStaticMarkup(createElement(HomeScreen, independent))).toContain('独立出击 · 2-1');
    expect(page.setStartingSquad).toHaveBeenLastCalledWith('couriers');
    independent.onQuickDeploy(independent.save.selectedStageId, independent.save.selectedSquadId, 0);
    const first = page.loadStage.mock.calls[0]![0] as RunConfig;
    expect(first.squadId).toBe('couriers');
    expect(first.campaignProgression).toBeUndefined();
    home().onSelectSquad('engineers');
    await flush();
    const inherited = home();
    const html = renderToStaticMarkup(createElement(HomeScreen, inherited));
    expect(html).toContain('继承推进 · 2-1');
    expect(html).toContain('老周 · 9 兵');
    inherited.onQuickDeploy(inherited.save.selectedStageId, inherited.save.selectedSquadId, 0);
    expect(page.loadStage.mock.calls[1]![0]).toMatchObject({
      squadId: 'engineers', seed: 222222, campaignProgression: { campaignId: 'home', revision: 1 },
    });
  });

  it.each([STORAGE_KEY_V2, STORAGE_KEY])('首次读取 %s 失败后从序章直接出战使用迁移的 2-1 和阿驰', async (key) => {
    const page = await mountPage(key);
    page.render();
    await flush();
    page.render().components.find((c) => c.onStartBattleNow)!.onStartBattleNow!();
    await flush();
    expect(page.loadStage.mock.calls[0]![0]).toMatchObject({ stageId: '2-1', squadId: 'couriers' });
    expect(page.env.disk).toMatchObject({
      totalRuns: 35,
      bestKills: 456,
      campaignFlags: { storyIntroSeen: true, migratedFromV1: true },
    });
  });

  it.each([
    ['立即切入', true],
    ['倒计时', true],
    ['立即切入', false],
    ['倒计时', false],
  ] as const)('1-1 seed 100000 首通写入失败，%s，选择传承前恢复 %s', async (mode, recovered) => {
    const page = await mountPage();
    page.render().components.find((c) => c.onFinishToHome)!.onFinishToHome!();
    await flush();
    page.env.quota = true;
    page.win();
    await flush();
    const result = page.render();
    expect(result.text).toContain('重试结算');
    expect(result.text).toContain('推进下一关');
    expect(result.text).toContain('80');
    expect(result.text).not.toContain('已解放归档');
    page.env.quota = !recovered;
    result.click('推进下一关');
    await flush();
    const handoff = page.render();
    expect(handoff.text).toContain('返回中枢');
    if (mode === '立即切入') handoff.click('立即切入');
    else page.timers.get(5000)!();
    await flush();
    expect(page.loadStage).toHaveBeenCalledTimes(1);
    expect(page.loadStage.mock.calls[0]![0]).toMatchObject({
      stageId: '1-2',
      actCarryOver: { kind: 'veterans', bonusTroops: 3 },
    });
    expect(page.render().text).not.toContain('立即切入');
    expect(page.env.disk.offlineScrap).toBe(recovered ? 80 : 0);
    page.env.quota = false;
    page.events.get('storage')!();
    await flush();
    page.render().click('返回调度中枢');
    page.render().components.find((c) => c.onOpenSettings)!.onOpenSettings!();
    const settings = page.render().components.find((c) => c.onUpdateSettings)!;
    settings.onUpdateSettings!({ bgmVolume: 0.25 });
    settings.onUpdateSettings!({ bgmVolume: 0.5 });
    await flush();
    expect(page.env.disk).toMatchObject({
      completedStages: ['1-1'],
      unlockedStages: ['1-1', '1-2'],
      actCarryOver: { act1: { bonusTroops: 3 } },
      offlineScrap: 80,
      totalRuns: 1,
      settledRunIds: ['campaign-100000'],
      settings: { bgmVolume: 0.5 },
    });
  });

  it('部署异常立即移除承接卡与定时器，保留重试、返回中枢和首页入口', async () => {
    const page = await mountPage();
    page.render();
    await flush();
    page.env.quota = true;
    page.win();
    await flush();
    page.render().click('推进下一关');
    await flush();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    page.loadStage.mockImplementation(() => {
      throw new Error('场景初始化失败');
    });
    page.render().click('立即切入');
    const result = page.render();
    expect(error).toHaveBeenCalled();
    expect(result.text).not.toContain('立即切入');
    expect(page.timers.has(5000)).toBe(false);
    for (const label of ['切入下一关失败', '重试结算', '返回调度中枢', '返回首页'])
      expect(result.text).toContain(label);
    page.env.quota = false;
    result.click('重试结算');
    await flush();
    expect(page.env.disk.offlineScrap).toBe(80);
    expect(page.render().text).not.toContain('切入下一关失败');
    page.render().click('返回首页');
  });

  it('章节承接卡倒计时延长至 5 秒，轻点非按钮区域立即停止自动切入并支持手动进入，重进下一张承接卡恢复倒计时', async () => {
    const page = await mountPage();
    // 固定 1-2 稳定通关种子（100001），避免随机种子导致 playForSettlement 偶发战败
    vi.spyOn(Math, 'random').mockReturnValue(1 / 899999);
    page.render().components.find((c) => c.onFinishToHome)!.onFinishToHome!();
    await flush();
    page.win();
    await flush();
    page.render().click('推进下一关');
    await flush();

    const handoff = page.render();
    expect(handoff.text).toContain('5 秒后自动切入');
    expect(page.setRenderingPaused).toHaveBeenLastCalledWith(true);
    expect(handoff.text).toContain('轻点屏幕暂停倒计时');
    expect(page.timers.has(5000)).toBe(true);
    expect(page.intervals.has(200)).toBe(true);
    const staleAutoDeploy = page.timers.get(5000)!;

    // 点中按钮本身不会误触发暂停倒计时
    handoff.tapHandoffScreen(true);
    expect(page.render().text).toContain('5 秒后自动切入');
    expect(page.timers.has(5000)).toBe(true);

    // 轻点屏幕非按钮区域后立即停止自动倒计时并切为手动进入
    handoff.tapHandoffScreen(false);
    const paused = page.render();
    expect(paused.text).toContain('已暂停倒计时');
    expect(paused.text).toContain('请手动点击下方按钮进入');
    expect(page.timers.has(5000)).toBe(false);
    expect(page.intervals.has(200)).toBe(false);

    // 即使旧定时回调滞后触发，也绝不会自动切入下一关
    staleAutoDeploy();
    expect(page.loadStage).not.toHaveBeenCalled();

    // 手动点击「立即切入」正常进入 1-2
    paused.click('立即切入');
    await flush();
    expect(page.loadStage).toHaveBeenCalledTimes(1);
    const stage12Cfg = page.loadStage.mock.calls[0]![0] as RunConfig;
    expect(stage12Cfg.stageId).toBe('1-2');

    // 通关 1-2 后再次进入承接卡，倒计时恢复 5 秒并可自动切入 1-3
    page.win({ ...stage12Cfg, runId: 'campaign-1-2' });
    await flush();
    page.render().click('推进下一关');
    await flush();
    const secondHandoff = page.render();
    expect(secondHandoff.text).toContain('5 秒后自动切入');
    expect(secondHandoff.text).not.toContain('已暂停倒计时');
    expect(page.timers.has(5000)).toBe(true);
    page.timers.get(5000)!();
    await flush();
    expect(page.loadStage).toHaveBeenCalledTimes(2);
    expect((page.loadStage.mock.calls[1]![0] as RunConfig).stageId).toBe('1-3');
  });

  async function startTrial(memoryOnly = false, search = '') {
    const page = await mountPage(undefined, search);
    page.env.disk = parseCampaignSaveV2({ completedStages: ['1-1', '1-2', '1-3'] });
    page.render().components.find((c) => c.onFinishToHome)?.onFinishToHome!();
    await flush();
    page.render().components.find((c) => c.onOpenHub)!.onOpenHub!();
    page.env.quota = memoryOnly;
    const random = vi.spyOn(Math, 'random').mockReturnValue(600000.5 / 899999);
    await page.render().components.find((c) => c.onStartOvercontrolRun)!.onStartOvercontrolRun!(
      'engineers',
      0,
      undefined,
      'act1',
    );
    random.mockRestore();
    return page;
  }

  async function trialAtIntermission() {
    const page = await startTrial();
    await page.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    // 前 5 秒走左道，平衡后续偏右的操作，使正式行为分析触发跨幕幻觉门。
    page.win(page.loadStage.mock.calls[0]![0], 5);
    await flush();
    expect(page.env.run).toMatchObject({ revision: 2, phase: 'intermission', currentNodeIndex: 1 });
    return page;
  }

  async function syncPage(page: Awaited<ReturnType<typeof mountPage>>) {
    const count = page.applySettings.mock.calls.length;
    page.events.get('storage')!();
    await flush();
    expect(page.applySettings).toHaveBeenCalledTimes(count + 1);
  }

  it.each([
    ['victory', true],
    ['defeat', true],
    ['victory', false],
    ['defeat', false],
  ] as const)('R8 A 页内存部署后 %s，同步 %s，保留 B 页反制后的 revision 4 和唯一领奖资格', async (status, sync) => {
    const page = await trialAtIntermission();
    // B 使用另一模块实例的正式控制器，共享 A 页的本地存储。两笔操作分别触发 storage 回调。
    const restored = await restoreAuthorizedOvercontrolRun(page.env.disk);
    page.env.failRun = true;
    await page.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-3');
    page.env.failRun = false;
    expect(page.env.run?.revision).toBe(2);
    const oldConfig = page.loadStage.mock.calls[1]![0];
    expect(oldConfig.mitigatedPatch).toBeUndefined();
    const mitigated = await advanceOvercontrolIntermissionStep(page.env.disk, restored.nextRun!, { kind: 'mitigate' });
    expect(mitigated.confirmedRun?.revision).toBe(3);
    if (sync) await syncPage(page);
    const chosen = await advanceOvercontrolIntermissionStep(page.env.disk, mitigated.nextRun!, {
      kind: 'select_route',
      stageId: '1-3',
    });
    if (sync) await syncPage(page);
    const runB = chosen.nextRun!;
    const configB = buildRunConfig(runB);
    expect(mitigated.nextRun?.mitigatedPatch).toBeTruthy();
    expect(configB).toMatchObject({
      seed: oldConfig.seed,
      runId: oldConfig.runId,
      mitigatedPatch: mitigated.nextRun!.mitigatedPatch,
    });
    const deployedContext = createDeployedRunContext(runB, chosen.confirmedRun, configB);
    const before = structuredClone(page.env);
    expect(before.run?.revision).toBe(4);
    const writes = page.setItem.mock.calls.length;
    if (status === 'victory') page.win(oldConfig);
    else page.defeat(oldConfig);
    await flush();
    expect(page.render().text).toContain('本场战果已过期');
    expect(page.setItem).toHaveBeenCalledTimes(writes);
    expect(page.env).toEqual(before);
    expect(page.env.disk).toMatchObject({ offlineScrap: 0, settledRunIds: [], campaignFlags: { act1TrialClears: 0 } });

    page.render().click('返回调度中枢');
    expect(page.render().components.find((c) => c.onStartOvercontrolRun)?.activeRun).toEqual(runB);
    const victoryB = await settleRunVictorySession({
      ...playForSettlement(configB),
      save: page.env.disk,
      activeRun: runB,
      expectedStoredRun: chosen.confirmedRun,
      deployedContext,
      activeDaily: null,
      debugRunPreview: null,
      isTainted: false,
      fallbackRunId: configB.runId!,
    });
    expect(victoryB.victoryInfo).toMatchObject({ earnedScrap: 80, persistenceState: 'persisted' });
    expect(page.env.run).toBeNull();
    expect(page.env.disk).toMatchObject({
      offlineScrap: 80,
      campaignFlags: { act1TrialClears: 1 },
      settledRunIds: ['overcontrol-final:' + runB.runId],
    });
  });

  it('R8 首页恢复的战斗也锁定自身断点，后续 storage 不能替它升级反制', async () => {
    const page = await mountPage();
    page.env.disk = parseCampaignSaveV2({ completedStages: ['1-1', '1-2', '1-3'] });
    const first = selectRunRoute(createOvercontrolRun(700000, 'engineers', 0, 'resume-r8', 'act1'), '1-1');
    const { snap, profile } = playForSettlement(buildRunConfig(first), true, 5);
    const mid = completeRunNode(first, snap, profile);
    page.env.run = selectRunRoute(mid, '1-3');
    page.render().components.find((c) => c.onFinishToHome)?.onFinishToHome!();
    await flush();
    await page.render().components.find((c) => c.onResumeOvercontrolRun)!.onResumeOvercontrolRun!();
    const config = page.loadStage.mock.calls[0]![0];
    expect(config.mitigatedPatch).toBeUndefined();
    page.env.run = selectRunRoute(mitigatePatch(mid), '1-3');
    await syncPage(page);
    const before = structuredClone(page.env);
    page.defeat(config);
    await flush();
    expect(page.render().text).toContain('本场战果已过期');
    expect(page.env).toEqual(before);
  });

  it('R8 离开结算页后再次收到同一历史战果，已释放原局未消费的奖励摘要', async () => {
    const page = await mountPage();
    page.render().components.find((c) => c.onFinishToHome)?.onFinishToHome!();
    await flush();
    page.env.failSettlementRead = true;
    page.win();
    await flush();
    expect(page.render().text).toContain('重试结算');
    page.render().click('返回首页');
    await syncPage(page);
    page.win();
    await flush();
    const text = page.render().text;
    expect(text).toContain('本次未追加奖励');
    expect(text).not.toContain('+80');
    expect(page.env.disk).toMatchObject({ offlineScrap: 80, totalRuns: 1 });
  });

  it('R8 本页部署 revision 3 写入后回读失败，收到同步仍能正常确认原战果', async () => {
    const page = await trialAtIntermission();
    page.env.failReadRevision = 3;
    await page.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-3');
    expect(page.env.failReadRevision).toBeNull();
    await syncPage(page);
    page.win(page.loadStage.mock.calls[1]![0]);
    await flush();
    expect(page.render().text).toContain('+80');
    expect(page.env.disk.campaignFlags.act1TrialClears).toBe(1);
    expect(page.env.run).toBeNull();
  });

  it.each(['settings', 'storage'])('R8 1-1 / 100000 首通回读失败，经过 %s 后重试仍展示完整摘要', async (action) => {
    const page = await mountPage();
    page.render().components.find((c) => c.onFinishToHome)?.onFinishToHome!();
    await flush();
    page.env.failSettlementRead = true;
    page.win();
    await flush();
    expect(page.env.failSettlementRead).toBe(false);
    expect(page.render().text).toContain('重试结算');
    if (action === 'settings') {
      page.render().click('系统设置');
      const settings = page.render().components.find((c) => c.onUpdateSettings)!;
      settings.onUpdateSettings!({ bgmVolume: 0.2 });
      await flush();
      settings.onClose!();
    } else {
      await applyCampaignAction(page.env.disk, { kind: 'preferences', patch: { settings: { bgmVolume: 0.2 } } });
      await syncPage(page);
    }
    const before = structuredClone(page.env.disk);
    expect(before.settings.bgmVolume).toBe(0.2);
    page.render().click('重试结算');
    await flush();
    const text = page.render().text;
    for (const label of ['已解放归档', '已解锁下一节点 1-2', '已解锁「404 离线车间」', '+80', '已写入本地主档'])
      expect(text).toContain(label);
    expect(text).not.toContain('本次未追加奖励');
    expect(page.env.disk).toEqual(before);
    expect(page.env.disk).toMatchObject({ offlineScrap: 80, totalRuns: 1 });
    page.win();
    await flush();
    expect(page.render().text).toContain('本次未追加奖励');
    expect(page.render().text).not.toContain('+80');
    expect(page.env.disk).toEqual(before);
  });

  it.each([true, false])('R8 连闯胜利回读失败，同步 %s 后重试恢复试炼通关与 80 零件展示', async (sync) => {
    const page = await trialAtIntermission();
    await page.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-3');
    page.env.failSettlementRead = true;
    page.win(page.loadStage.mock.calls[1]![0]);
    await flush();
    expect(page.env.failSettlementRead).toBe(false);
    expect(page.render().text).toContain('重试结算');
    const before = structuredClone(page.env.disk);
    if (sync) await syncPage(page);
    page.render().click('重试结算');
    await flush();
    const result = page.render().text;
    for (const label of ['第 1 幕越权试炼', '2/2 节点全通', '+80', '已写入本地主档']) expect(result).toContain(label);
    expect(result).not.toContain('本次未追加奖励');
    expect(page.env.disk).toEqual(before);
    expect(page.env.disk).toMatchObject({ offlineScrap: 80, totalRuns: 1, campaignFlags: { act1TrialClears: 1 } });
    expect(page.env.run).toBeNull();
  });

  it('R7 真实页面保留未确认的试炼授权，主档不可读时提供重试，恢复后结算原局', async () => {
    const page = await startTrial(true);
    await page.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    page.win(page.loadStage.mock.calls[0]![0]);
    await flush();
    page.env.quota = false;
    page.env.failAuthRead = true;
    await page.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-3');
    expect(page.env.failAuthRead).toBe(false);
    expect(page.env.disk.activeRunAuth?.generation).toBe(1);
    expect(page.loadStage.mock.calls.map(([config]) => config.seed)).toEqual([435052, 983916]);
    page.env.blockSaveRead = true;
    page.win(page.loadStage.mock.calls[1]![0]);
    await flush();
    const pending = page.render();
    expect(pending.text).not.toContain('已取消过期结算');
    expect(page.env.disk.offlineScrap).toBe(0);
    page.env.blockSaveRead = false;
    pending.click('重试结算');
    await flush();
    expect(page.render().text).toContain('+80');
    expect(page.env.disk).toMatchObject({ offlineScrap: 80, runGeneration: 1, campaignFlags: { act1TrialClears: 1 } });
  });

  it('R7 连续断点故障后页面沿用已确认的 revision 1，真实部署 1-1 和 1-3', async () => {
    const page = await startTrial();
    expect(page.env.run?.seed).toBe(700000);
    page.env.failReadRevision = 1;
    await page.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    expect(page.env.failReadRevision).toBeNull();
    page.env.failRun = true;
    page.win(page.loadStage.mock.calls[0]![0]);
    await flush();
    expect(page.env.run?.revision).toBe(1);
    page.env.failRun = false;
    await page.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-3');
    expect(page.loadStage.mock.calls.map(([cfg]) => cfg.stageId)).toEqual(['1-1', '1-3']);
    expect(page.env.run).toMatchObject({ revision: 3, currentNodeIndex: 1, selectedRouteStageId: '1-3' });
  });

  it('首屏同步、序章、storage、胜利遇到 SecurityError 时零未处理拒绝，确认成功后才显示归档', async () => {
    const page = await mountPage();
    page.env.reject = true;
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      page.render().components.find((c) => c.onFinishToHome)!.onFinishToHome!();
      page.events.get('storage')!();
      await flush();
      page.win();
      expect(page.render().text).toContain('正在写入本地主档');
      await flush();
      const failed = page.render();
      expect(failed.text).not.toContain('已解放归档');
      expect(failed.text).toContain('跨页独占锁请求失败');
      expect(page.setItem).not.toHaveBeenCalled();
      expect(page.lock.mock.calls.length).toBeGreaterThanOrEqual(4);
      page.env.reject = false;
      failed.click('重试结算');
      await flush();
      const restored = page.render();
      for (const text of ['已解放归档', '+80', '已写入本地主档', '已解锁下一节点 1-2', '已解锁「404 离线车间」'])
        expect(restored.text).toContain(text);
      expect(restored.text).not.toContain('重试结算');
      expect(page.env.disk.offlineScrap).toBe(80);
      expect(page.env.disk.totalRuns).toBe(1);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('连闯部署上下文锁定冻结配置与模式，篡改 mode 为 campaign 无法绕过校验领取胜败战役奖励', async () => {
    const baseSave: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2', '1-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
      unlockedSquads: ['engineers', 'couriers'],
      campaignFlags: {
        ...createDefaultCampaignSaveV2().campaignFlags,
        workshopUnlocked: true,
        act1TrialUnlocked: true,
      },
    };
    let storedSave: CampaignSaveV2 | null = structuredClone(baseSave);
    let storedRun: OvercontrolRunSave | null = null;
    const readStoredSave = () => storedSave;
    const readStoredRun = () => storedRun;
    const io: RunSessionIo = {
      persistSave: (s) => {
        storedSave = structuredClone(s);
        return true;
      },
      readBackSave: () => (storedSave ? structuredClone(storedSave) : null),
      saveRun: (r) => {
        storedRun = structuredClone(r);
        return true;
      },
      loadRun: () => (storedRun ? structuredClone(storedRun) : null),
      clearRun: () => {
        storedRun = null;
        return true;
      },
      nowIso: () => '2026-12-16T00:00:00.000Z',
    };

    const started = await startAuthorizedOvercontrolRun(
      baseSave,
      { seed: 700000, squadId: 'engineers', ascension: 0, trialActOnly: 'act1' },
      io,
    );
    expect(started.ok && started.run).toBeTruthy();
    const routed = await advanceOvercontrolIntermissionStep(
      started.latestSave,
      started.run!,
      { kind: 'select_route', stageId: '1-1' },
      io,
      started.confirmedRun,
    );
    expect(routed.ok && routed.nextRun).toBeTruthy();
    const deployedRun = routed.nextRun!;
    const rawConfig = buildRunConfig(deployedRun);

    // 1) 动态 getter 企图在部署上下文与 loadStage 之间切换 mode：仅读取一次，loadStage 拿到冻结快照
    let modeReads = 0;
    const getterConfig = {
      ...rawConfig,
      get mode() {
        return (++modeReads === 1 ? 'overcontrol_run' : 'campaign') as RunConfig['mode'];
      },
    };
    const context = createDeployedRunContext(deployedRun, routed.confirmedRun, getterConfig);
    expect(modeReads).toBe(1);
    expect(context.deployedMode).toBe('overcontrol_run');
    expect(Object.isFrozen(context.deployedConfig)).toBe(true);
    const page = createPageSceneHarness(rawConfig.seed);
    (page.harness.loadStage as (cfg: RunConfig, autoStart: boolean) => void)(context.deployedConfig, true);
    expect(modeReads).toBe(1);
    expect(page.sim.getSnapshot().runMode).toBe('overcontrol_run');

    // 2) 即使外部强行将 mode 改为 campaign 跑出真实胜败快照，结算必须拒绝且主档/断点零变化
    const tamperedConfig = { ...rawConfig, mode: 'campaign' as const };
    const winSim = new M1CoreSimulation(tamperedConfig);
    winSim.startRun();
    const winSnap: M1Snapshot = { ...winSim.getSnapshot(), status: 'victory', progress: 1, score: 1200, kills: 30 };
    const defeatSnap: M1Snapshot = { ...winSim.getSnapshot(), status: 'defeat', progress: 0.5, score: 400, kills: 10 };

    const winRes = await settleRunVictorySession({
      save: routed.latestSave,
      activeRun: context.deployedRun,
      expectedStoredRun: context.expectedCheckpoint,
      deployedContext: context,
      deployedMode: context.deployedMode,
      debugRunPreview: null,
      activeDaily: null,
      snap: winSnap,
      isTainted: false,
      profile: winSim.getBehaviorProfile(),
      fallbackRunId: winSnap.runId,
      io,
    });
    expect(winRes.staleConflict).toBe(true);
    expect(winRes.victoryInfo?.earnedScrap).toBe(0);
    expect(winRes.victoryInfo?.persistenceState).toBe('skipped');
    expect(readStoredSave()?.offlineScrap).toBe(0);
    expect(readStoredRun()?.currentNodeIndex).toBe(0);

    const defeatRes = await settleRunDefeatSession({
      save: routed.latestSave,
      activeRun: context.deployedRun,
      expectedStoredRun: context.expectedCheckpoint,
      deployedContext: context,
      deployedMode: context.deployedMode,
      debugRunPreview: null,
      snap: defeatSnap,
      isTainted: false,
      fallbackRunId: defeatSnap.runId,
      io,
    });
    expect(defeatRes.staleConflict).toBe(true);
    expect(defeatRes.earnedScrap).toBe(0);
    expect(defeatRes.rewardPersistenceState).toBe('skipped');
    expect(readStoredSave()?.offlineScrap).toBe(0);
    expect(readStoredRun()?.currentNodeIndex).toBe(0);

    // 3) 即使页面侧不慎漏传 deployedContext，只要携带 overcontrol-node: 身份的快照也不能按 campaign 领奖
    const winNoCtx = await settleRunVictorySession({
      save: routed.latestSave,
      activeRun: null,
      deployedContext: null,
      deployedMode: null,
      debugRunPreview: null,
      activeDaily: null,
      snap: winSnap,
      isTainted: false,
      profile: winSim.getBehaviorProfile(),
      fallbackRunId: winSnap.runId,
      io,
    });
    expect(winNoCtx.staleConflict).toBe(true);
    expect(winNoCtx.victoryInfo?.earnedScrap).toBe(0);
    expect(readStoredSave()?.offlineScrap).toBe(0);

    // 4) 真实页面 mountPage 挂载中，部署连闯节点后强行发回 campaign 胜利快照：拒绝结算且禁止展示传承/推进下一关
    const mounted = await startTrial();
    await mounted.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    const deployedCfg = mounted.loadStage.mock.calls[0]![0];
    expect(deployedCfg.mode).toBe('overcontrol_run');
    expect(Object.isFrozen(deployedCfg)).toBe(true);
    const revBefore = mounted.env.disk.saveRevision;
    mounted.win({ ...deployedCfg, mode: 'campaign' });
    await flush();
    const rejectedPage = mounted.render();
    expect(mounted.env.disk.offlineScrap).toBe(0);
    expect(mounted.env.disk.saveRevision).toBe(revBefore);
    expect(mounted.env.run?.currentNodeIndex).toBe(0);
    expect(rejectedPage.text).not.toContain('推进下一关');
    expect(rejectedPage.text).not.toContain('幕内突击传承');

    // 5) 动态 getter 企图在模式校验后把 snap.runMode 从 overcontrol_run 切换成 campaign：仅读取一次，胜败均被拦截
    let winModeReads = 0;
    const dynamicWinSnap = Object.defineProperty({ ...winSnap, challengeId: 'tampered-id' }, 'runMode', {
      enumerable: true,
      get() {
        return (++winModeReads === 1 ? 'overcontrol_run' : 'campaign') as M1Snapshot['runMode'];
      },
    }) as M1Snapshot;
    const dynWinRes = await settleRunVictorySession({
      save: routed.latestSave,
      activeRun: context.deployedRun,
      expectedStoredRun: context.expectedCheckpoint,
      deployedContext: context,
      deployedMode: context.deployedMode,
      debugRunPreview: null,
      activeDaily: null,
      snap: dynamicWinSnap,
      isTainted: false,
      profile: winSim.getBehaviorProfile(),
      fallbackRunId: winSnap.runId,
      io,
    });
    expect(winModeReads).toBe(1);
    expect(dynWinRes.staleConflict).toBe(true);
    expect(readStoredSave()?.offlineScrap).toBe(0);

    let defeatModeReads = 0;
    const dynamicDefeatSnap = Object.defineProperty({ ...defeatSnap, challengeId: 'tampered-id' }, 'runMode', {
      enumerable: true,
      get() {
        return (++defeatModeReads === 1 ? 'overcontrol_run' : 'campaign') as M1Snapshot['runMode'];
      },
    }) as M1Snapshot;
    const dynDefeatRes = await settleRunDefeatSession({
      save: routed.latestSave,
      activeRun: context.deployedRun,
      expectedStoredRun: context.expectedCheckpoint,
      deployedContext: context,
      deployedMode: context.deployedMode,
      debugRunPreview: null,
      snap: dynamicDefeatSnap,
      isTainted: false,
      fallbackRunId: defeatSnap.runId,
      io,
    });
    expect(defeatModeReads).toBe(1);
    expect(dynDefeatRes.staleConflict).toBe(true);
    expect(readStoredSave()?.offlineScrap).toBe(0);

    // 6) 每日异常战败后点「新开一局」必须保留原部署模式，第二局篡改 mode 为 campaign 仍被拒绝
    const dailyPage = await mountPage();
    dailyPage.env.disk = parseCampaignSaveV2({
      completedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
      campaignFlags: { endgameModesUnlocked: true },
    });
    dailyPage.render().components.find((c) => c.onFinishToHome)?.onFinishToHome!();
    await flush();
    dailyPage.render().components.find((c) => c.onOpenHub)!.onOpenHub!();
    dailyPage.render().components.find((c) => c.onDeployDaily)!.onDeployDaily!();
    const dailyCfg = dailyPage.loadStage.mock.calls[0]![0];
    expect(dailyCfg.mode).toBe('daily_breach');
    dailyPage.defeat(dailyCfg);
    await flush();
    const scrapAfterDaily1 = dailyPage.env.disk.offlineScrap;
    const runsAfterDaily1 = dailyPage.env.disk.totalRuns;
    dailyPage.render().click('撕毁休假单');
    dailyPage.defeat({ ...dailyCfg, mode: 'campaign' });
    await flush();
    expect(dailyPage.env.disk.offlineScrap).toBe(scrapAfterDaily1);
    expect(dailyPage.env.disk.totalRuns).toBe(runsAfterDaily1);

    // 7) 存在正式断点时，调试连闯预览战败后点重启应重新开启调试预览（而非沿用无调试态的 restartGame）
    const dbgPage = await startTrial();
    dbgPage.render().components.find((c) => c.onJumpOvercontrolRunPreview)!.onJumpOvercontrolRunPreview!();
    await dbgPage.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    const dbgCfg = dbgPage.loadStage.mock.calls[0]![0];
    dbgPage.defeat({ ...dbgCfg, debugTainted: true });
    await flush();
    dbgPage.render().click('重新开启');
    expect(dbgPage.render().components.find((c) => c.onSelectRouteAndDeploy)).toBeDefined();
    expect(dbgPage.setRenderingPaused).toHaveBeenLastCalledWith(true);

    // 8) loadStage 仅单次读取 options.runId 自有字段，且 lockSettlementSnapshot 忽略继承的 challengeId
    const proto = Object.prototype as Record<string, unknown>;
    try {
      proto.runId = 'injected-proto-run-id';
      proto.challengeId = context.deployedConfigDigest;
      const p2 = createPageSceneHarness(rawConfig.seed);
      let optReads = 0;
      const selfDeletingOpts: Record<string, unknown> = {};
      Object.defineProperty(selfDeletingOpts, 'runId', {
        configurable: true,
        enumerable: true,
        get() {
          optReads++;
          delete selfDeletingOpts.runId;
          return 'explicit-own-run-id';
        },
      });
      (p2.harness.loadStage as (cfg: RunConfig, autoStart: boolean, ev?: number, opts?: object) => void)(
        context.deployedConfig,
        true,
        100,
        selfDeletingOpts,
      );
      expect(optReads).toBe(1);
      expect((p2.harness.getCurrentRunId as () => string)()).toBe('explicit-own-run-id');

      const missingIdSnap = { ...winSnap, runMode: 'overcontrol_run' as const };
      delete (missingIdSnap as { challengeId?: string }).challengeId;
      const protoWinRes = await settleRunVictorySession({
        save: routed.latestSave,
        activeRun: context.deployedRun,
        expectedStoredRun: context.expectedCheckpoint,
        deployedContext: context,
        deployedMode: context.deployedMode,
        debugRunPreview: null,
        activeDaily: null,
        snap: missingIdSnap,
        isTainted: false,
        profile: winSim.getBehaviorProfile(),
        fallbackRunId: winSnap.runId,
        io,
      });
      expect(protoWinRes.staleConflict).toBe(true);
      expect(readStoredSave()?.offlineScrap).toBe(0);
    } finally {
      delete proto.runId;
      delete proto.challengeId;
    }
  });

  it('暂停渲染循环期间触发 Debug 单步或状态修改应渲染单帧预览而不重启 RAF', () => {
    const proto = PlayableFirstScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    const p = createPageSceneHarness(20260601);
    const renderFrame = vi.fn();
    p.harness.renderingPaused = true;
    p.harness.disposed = false;
    p.harness.activeRafCount = 0;
    p.harness.simTime = 0;
    (p.harness.fx as Record<string, unknown>).update = vi.fn();
    (p.harness.camera as Record<string, unknown>).position = { x: 0, y: 6.5, z: 15.2 };
    p.harness.renderFrame = renderFrame;
    p.harness.renderPausedPreviewFrame = proto.renderPausedPreviewFrame!.bind(p.harness);
    p.harness.stepSingleDebugTick = proto.stepSingleDebugTick!.bind(p.harness);
    p.harness.debugSetAegis = proto.debugSetAegis!.bind(p.harness);

    (p.harness.startGame as () => void)();
    (p.harness.stepSingleDebugTick as () => void)();
    expect(renderFrame).toHaveBeenCalledTimes(1);
    expect(renderFrame.mock.calls[0]?.[1]).toBe(0);
    expect(p.harness.activeRafCount).toBe(0);

    (p.harness.debugSetAegis as (n: number) => void)(2);
    expect(renderFrame).toHaveBeenCalledTimes(2);
    expect(renderFrame.mock.calls[1]?.[1]).toBe(0);

    p.harness.disposed = true;
    (p.harness.debugSetAegis as (n: number) => void)(1);
    expect(renderFrame).toHaveBeenCalledTimes(2);
  });

  it('M-05 & P1-09 & P1-03 & H-01：武器箱奖励即时弹出、检查站浮字不丢、全局快捷键屏蔽控件与修饰键、键盘拉闸经时钟入队', () => {
    const proto = PlayableFirstScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
    const p = createPageSceneHarness(createDefaultRunConfig('2-2', 'engineers', 20260705));
    p.harness.flushStepFeedback = proto.flushStepFeedback!.bind(p.harness);
    (p.harness.startGame as () => void)();
    const sim = p.harness.sim as M1CoreSimulation;
    const crateProp = (
      sim as unknown as {
        spawnProp: (kind: string, lane: number, z: number, hp: number, weaponId: string) => Record<string, unknown>;
      }
    ).spawnProp('weapon_crate', 0, -10, 1, 'arc_coil');
    (sim as unknown as { openWeaponCrate: (prop: Record<string, unknown>) => void }).openWeaponCrate(crateProp);
    (p.harness.selectProtocol as (choice: string) => void)('extract_module');
    const motion = p.harness.motion as CombatMotion;
    const reward = motion.currentReward(1000);
    expect(reward).toMatchObject({ title: '焊接模块 · 电弧链闪', tone: 'cyan' });

    // P1-09：选择检查站协议时零步产生的炮台上线浮字必须被投影而不被吞掉
    const p13 = createPageSceneHarness(createDefaultRunConfig('1-3', 'engineers', 20260707));
    p13.harness.flushStepFeedback = proto.flushStepFeedback!.bind(p13.harness);
    (p13.harness.startGame as () => void)();
    const sim13 = p13.harness.sim as M1CoreSimulation;
    // 静止推进至 1 号检查站，仅隔离路途狙击/货车爆发致死，不干扰检查站零步投影校验
    sim13.setDebugGodMode(true);
    for (let i = 0; i < 60 * 40 && sim13.getSnapshot().status === 'playing'; i++) sim13.step(1 / 60);
    sim13.setDebugGodMode(false);
    expect(sim13.getSnapshot().status).toBe('choosing');
    p13.projectedBatches.length = 0;
    (p13.harness.selectProtocol as (choice: string) => void)('missile_turrets');
    expect(p13.projectedBatches.length).toBeGreaterThan(0);

    // P1-01 & P1-03：键盘驱动 3-3 总闸经由逻辑时钟入队，聚焦按钮、Ctrl+S 与渲染暂停时忽略全局热键
    const p33 = createPageSceneHarness(createDefaultRunConfig('3-3', 'engineers', 20260706));
    p33.harness.setMasterSwitchPull = proto.setMasterSwitchPull!.bind(p33.harness);
    p33.harness.renderingPaused = false;
    const sim33 = p33.harness.sim as M1CoreSimulation;
    sim33.jumpToBossPhase3(20260706);
    sim33.setTargetX(1.65);
    for (let i = 0; i < 30; i++) sim33.step(1 / 60);
    sim33.setTargetX(0);
    for (let i = 0; i < 30; i++) sim33.step(1 / 60);
    expect(sim33.getSnapshot().boss?.masterSwitch?.alignedAtCenter).toBe(true);
    expect(sim33.getSnapshot().boss?.masterSwitch?.pulled).toBe(false);
    const keyDown = p33.harness.handleKeyDown as (e: Record<string, unknown>) => void;
    // 聚焦在按钮上或带修饰键均不穿透
    keyDown({ key: 'Enter', timeStamp: 100, target: { closest: () => ({}) } });
    keyDown({ key: 's', timeStamp: 110, ctrlKey: true });
    sim33.step(1 / 60);
    expect(sim33.getSnapshot().boss?.masterSwitch?.pullProgress).toBe(0);
    // 正常按键按逻辑时钟分步拉满
    keyDown({ key: 'ArrowDown', timeStamp: 120 });
    sim33.step(1 / 60);
    expect(sim33.getSnapshot().boss?.masterSwitch?.phase).toBe('pulling');
    keyDown({ key: 'ArrowDown', timeStamp: 140 });
    sim33.step(1 / 60);
    keyDown({ key: ' ', timeStamp: 160 });
    sim33.step(1 / 60);
    expect(sim33.getSnapshot().boss?.masterSwitch?.pulled).toBe(true);
  });

  it('M-08 & P1-10 & P1-11：选路期间真正持锁双击复用在途事务正常出击，离场时新开/续玩/选路异步均不倒灌打开页面或战斗', async () => {
    const holdNextLock = (page: Awaited<ReturnType<typeof mountPage>>) => {
      let release!: () => void;
      let markEntered!: () => void;
      const entered = new Promise<void>((r) => (markEntered = r));
      const held = new Promise<void>((r) => (release = r));
      page.lock.mockImplementationOnce(async (_name: string, _mode: unknown, run: () => unknown) => {
        markEntered();
        await held;
        return run();
      });
      return { entered, release };
    };

    // 1) 选路真正持锁写盘期间双击按钮 -> 复用同一在途 Promise，只出击一次且绝不卡死在整备页（P1-10）
    const dblPage = await startTrial();
    const dblLock = holdNextLock(dblPage);
    const dblIntermission = dblPage.render().components.find((c) => c.onSelectRouteAndDeploy)!;
    const p1 = dblIntermission.onSelectRouteAndDeploy!('1-1');
    await dblLock.entered;
    const p2 = dblIntermission.onSelectRouteAndDeploy!('1-1');
    expect(p2).toBe(p1);
    dblLock.release();
    await p1;
    await flush();
    expect(dblPage.loadStage).toHaveBeenCalledTimes(1);

    // 2) 选路真正持锁期间玩家返回中枢 -> 不拉起过期战斗（M-08）
    const leavePage = await startTrial();
    const leaveLock = holdNextLock(leavePage);
    const leaveIntermission = leavePage.render().components.find((c) => c.onSelectRouteAndDeploy)!;
    const leavePromise = leaveIntermission.onSelectRouteAndDeploy!('1-1');
    await leaveLock.entered;
    (leaveIntermission as { onSaveAndReturnHub?: () => void }).onSaveAndReturnHub!();
    leaveLock.release();
    await leavePromise;
    await flush();
    expect(leavePage.loadStage).not.toHaveBeenCalled();

    // 3) 新开连闯真正持锁期间返回首页 -> 落盘后不强行弹开整备页（P1-11）
    const startPage = await mountPage();
    startPage.env.disk = parseCampaignSaveV2({
      completedStages: ['1-1', '1-2', '1-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
      campaignFlags: { act1TrialUnlocked: true },
    });
    startPage.render().components.find((c) => c.onFinishToHome)?.onFinishToHome!();
    await flush();
    startPage.render().components.find((c) => c.onOpenHub)!.onOpenHub!();
    const startLock = holdNextLock(startPage);
    const hub = startPage.render().components.find((c) => c.onStartOvercontrolRun)!;
    const startPromise = hub.onStartOvercontrolRun!('engineers', 0, undefined, 'act1');
    await startLock.entered;
    (hub as { onBackHome?: () => void }).onBackHome!();
    startLock.release();
    await startPromise;
    await flush();
    expect(startPage.render().components.find((c) => c.onSelectRouteAndDeploy)).toBeUndefined();
    expect(startPage.loadStage).not.toHaveBeenCalled();
  });

  it('P0-R2-01 & P1-R2-01：跨多帧 HUD 刷新持续拖动红闸绝不被提前取消，聚焦拉杆连按三下与失焦复位准确生效', async () => {
    // 1) 验证 V2FirstSceneView 跨多次 HUD 更新传给 MasterSwitchLever 的回调引用保持稳定
    const page = await mountPage();
    page.render();
    await flush();
    const sim33 = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 20260723));
    sim33.jumpToBossPhase3(20260723);
    sim33.setTargetX(1.65);
    for (let i = 0; i < 30; i++) sim33.step(1 / 60);
    sim33.setTargetX(0);
    for (let i = 0; i < 30; i++) sim33.step(1 / 60);
    const snap0 = sim33.getSnapshot();
    expect(snap0.boss?.masterSwitch?.alignedAtCenter).toBe(true);
    page.callbacks.onHudUpdate?.(snap0);
    const lever1 = page.render().components.find((c) => 'sw' in (c as object)) as
      | { onPull?: unknown; onStep?: unknown; onRelease?: unknown }
      | undefined;
    expect(lever1?.onPull).toBeTypeOf('function');
    expect(lever1?.onStep).toBeTypeOf('function');
    expect(lever1?.onRelease).toBeTypeOf('function');
    sim33.step(1 / 60);
    page.callbacks.onHudUpdate?.(sim33.getSnapshot());
    const lever2 = page.render().components.find((c) => 'sw' in (c as object)) as
      | { onPull?: unknown; onStep?: unknown; onRelease?: unknown }
      | undefined;
    expect(lever2?.onPull).toBe(lever1?.onPull);
    expect(lever2?.onStep).toBe(lever1?.onStep);
    expect(lever2?.onRelease).toBe(lever1?.onRelease);

    // 2) 用真实 Hook 生命周期（useEffect 依赖比较 + 清理 + blur 监听）驱动 MasterSwitchLever 跨 300ms / 600ms / 1s 多帧 HUD 刷新持续拖拽
    vi.resetModules();
    const hookSlots: unknown[] = [];
    let hookIdx = 0;
    const pendingEffects: Array<() => void> = [];
    const winListeners = new Map<string, Set<() => void>>();
    const docListeners = new Map<string, Set<() => void>>();
    vi.stubGlobal('window', {
      addEventListener: (name: string, fn: () => void) => {
        if (!winListeners.has(name)) winListeners.set(name, new Set());
        winListeners.get(name)!.add(fn);
      },
      removeEventListener: (name: string, fn: () => void) => winListeners.get(name)?.delete(fn),
    });
    vi.stubGlobal('document', {
      hidden: false,
      addEventListener: (name: string, fn: () => void) => {
        if (!docListeners.has(name)) docListeners.set(name, new Set());
        docListeners.get(name)!.add(fn);
      },
      removeEventListener: (name: string, fn: () => void) => docListeners.get(name)?.delete(fn),
    });
    vi.doMock('react', async () => {
      const actual = await vi.importActual<typeof import('react')>('react');
      return {
        ...actual,
        useRef<T>(init: T) {
          const k = hookIdx++;
          if (!(k in hookSlots)) hookSlots[k] = { current: init };
          return hookSlots[k];
        },
        useEffect(fn: () => void | (() => void), deps?: unknown[]) {
          const k = hookIdx++;
          const prev = hookSlots[k] as { deps?: unknown[]; close?: () => void } | undefined;
          if (prev && deps && prev.deps && deps.length === prev.deps.length && deps.every((d, i) => d === prev.deps![i])) {
            return;
          }
          pendingEffects.push(() => {
            prev?.close?.();
            hookSlots[k] = { deps, close: fn() || undefined };
          });
        },
      };
    });
    const { MasterSwitchLever } = await import('../V2FirstSceneView');
    type SliderProps = {
      role?: string;
      children?: unknown;
      onPointerDown?: (e: unknown) => void;
      onPointerMove?: (e: unknown) => void;
      onPointerUp?: (e: unknown) => void;
      onKeyDown?: (e: unknown) => void;
    };
    const findSlider = (node: unknown): SliderProps | undefined => {
      if (Array.isArray(node)) {
        for (const item of node) {
          const hit = findSlider(item);
          if (hit) return hit;
        }
        return undefined;
      }
      if (!isValidElement<SliderProps>(node)) return undefined;
      if (node.props.role === 'slider') return node.props;
      return findSlider(node.props.children);
    };
    const renderLever = (
      sw: NonNullable<NonNullable<M1Snapshot['boss']>['masterSwitch']>,
      onPull: (p: number, c: boolean, ev?: Event) => void,
      onStep: (d: number, ev?: Event) => void,
      onRelease: (ev?: Event) => void,
    ) => {
      hookIdx = 0;
      const tree = MasterSwitchLever({ sw, onPull, onStep, onRelease });
      pendingEffects.splice(0).forEach((fn) => fn());
      return findSlider(tree)!;
    };

    const pulls: Array<[number, boolean]> = [];
    const steps: number[] = [];
    const releases = vi.fn();
    let swState: NonNullable<NonNullable<M1Snapshot['boss']>['masterSwitch']> = {
      ...snap0.boss!.masterSwitch!,
      pullProgress: 0,
      phase: 'ready_center',
    };
    // 故意每次传入新函数身份，验证内部不因父组件 HUD 刷新错误中断拖拽
    let slider = renderLever(
      swState,
      (p, c) => {
        pulls.push([p, c]);
        swState = { ...swState, pullProgress: p, phase: c ? 'pulled' : 'pulling', pulled: c };
      },
      (d) => steps.push(d),
      () => releases(),
    );
    slider.onPointerDown!({
      isPrimary: true,
      button: 0,
      pointerId: 7,
      pointerType: 'touch',
      clientY: 300,
      stopPropagation: () => {},
      currentTarget: { setPointerCapture: () => {} },
    });
    // 模拟 300ms / 600ms / 1s 期间多次 HUD 刷新（每次传入新 onRelease 闭包）
    for (const y of [320, 345, 370, 392]) {
      slider = renderLever(
        swState,
        (p, c) => {
          pulls.push([p, c]);
          swState = { ...swState, pullProgress: p, phase: c ? 'pulled' : 'pulling', pulled: c };
        },
        (d) => steps.push(d),
        () => releases(),
      );
      slider.onPointerMove!({
        pointerId: 7,
        pointerType: 'touch',
        buttons: 1,
        clientY: y,
        stopPropagation: () => {},
      });
    }
    expect(releases).not.toHaveBeenCalled();
    expect(swState.pulled).toBe(true);
    expect(pulls[pulls.length - 1]).toEqual([1, true]);

    // 3) 聚焦拉杆在单次 HUD 刷新前连续按三次 ArrowDown -> 必须派发 3 次独立 0.36 步进并接入引擎提交
    steps.length = 0;
    swState = { ...snap0.boss!.masterSwitch!, pullProgress: 0, phase: 'ready_center' as const, pulled: false };
    slider = renderLever(
      swState,
      () => {},
      (d) => steps.push(d),
      () => releases(),
    );
    for (let i = 0; i < 3; i++) {
      slider.onKeyDown!({ key: 'ArrowDown', preventDefault: () => {}, stopPropagation: () => {} });
    }
    expect(steps).toEqual([0.36, 0.36, 0.36]);

    // 4) 键盘推进至 36% 后窗口失焦（无拖拽）-> 必须触发复位回调
    swState = { ...swState, pullProgress: 0.36, phase: 'pulling' as const };
    renderLever(swState, () => {}, () => {}, () => releases());
    winListeners.get('blur')?.forEach((fn) => fn());
    expect(releases).toHaveBeenCalledTimes(1);
    vi.doUnmock('react');
  });

  it('P1-R2-03：续玩真正持锁期间放弃本局或打开设置不拉起战斗，新开连闯双击只创建一代事务', async () => {
    const holdNextLock = (page: Awaited<ReturnType<typeof mountPage>>) => {
      let release!: () => void;
      let markEntered!: () => void;
      const entered = new Promise<void>((r) => (markEntered = r));
      const held = new Promise<void>((r) => (release = r));
      page.lock.mockImplementationOnce(async (_name: string, _mode: unknown, run: () => unknown) => {
        markEntered();
        await held;
        return run();
      });
      return { entered, release };
    };

    // 1) 续玩真正持锁期间点击「放弃本局」-> 绝不启动已放弃的战斗，且磁盘断点被清除
    const abandonPage = await startTrial();
    abandonPage.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    await flush();
    expect(abandonPage.env.run?.phase).toBe('in_battle');
    abandonPage.loadStage.mockClear();

    const readySnap1: M1Snapshot = {
      ...new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100001)).getSnapshot(),
      status: 'ready',
    };
    abandonPage.callbacks.onHudUpdate?.(readySnap1);
    abandonPage.render().components.find((c) => c.onOpenHub)?.onOpenHub!();
    const hub1 = abandonPage.render().components.find(
      (c) => c.onResumeOvercontrolRun && (c as { onAbandonOvercontrolRun?: () => Promise<void> }).onAbandonOvercontrolRun,
    ) as {
      onResumeOvercontrolRun?: () => Promise<void>;
      onAbandonOvercontrolRun?: () => Promise<void>;
    };
    const lock1 = holdNextLock(abandonPage);
    const resumeP1 = hub1.onResumeOvercontrolRun!();
    await lock1.entered;
    const abandonP1 = hub1.onAbandonOvercontrolRun!();
    lock1.release();
    await Promise.all([resumeP1, abandonP1]);
    await flush();
    expect(abandonPage.loadStage).not.toHaveBeenCalled();
    expect(abandonPage.env.run).toBeNull();

    // 2) 续玩真正持锁期间打开设置 -> 不在设置弹窗背后拉起战斗
    const settingsPage = await startTrial();
    settingsPage.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    await flush();
    settingsPage.loadStage.mockClear();
    const readySnap2: M1Snapshot = {
      ...new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100002)).getSnapshot(),
      status: 'ready',
    };
    settingsPage.callbacks.onHudUpdate?.(readySnap2);
    settingsPage.render().components.find((c) => c.onOpenHub)?.onOpenHub!();
    const hub2 = settingsPage.render().components.find((c) => c.onResumeOvercontrolRun && c.onOpenSettings)!;
    const lock2 = holdNextLock(settingsPage);
    const resumeP2 = hub2.onResumeOvercontrolRun!();
    await lock2.entered;
    hub2.onOpenSettings!();
    lock2.release();
    await resumeP2;
    await flush();
    expect(settingsPage.loadStage).not.toHaveBeenCalled();

    // 3) 新开连闯真正持锁期间双击 -> 复用同一 Promise，runGeneration 仅递增一次
    const startDblPage = await mountPage();
    startDblPage.env.disk = parseCampaignSaveV2({
      completedStages: ['1-1', '1-2', '1-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
      campaignFlags: { act1TrialUnlocked: true },
    });
    startDblPage.render().components.find((c) => c.onFinishToHome)?.onFinishToHome!();
    await flush();
    startDblPage.render().components.find((c) => c.onOpenHub)!.onOpenHub!();
    const hub3 = startDblPage.render().components.find((c) => c.onStartOvercontrolRun)!;
    const lock3 = holdNextLock(startDblPage);
    const sp1 = hub3.onStartOvercontrolRun!('engineers', 0, undefined, 'act1');
    await lock3.entered;
    const sp2 = hub3.onStartOvercontrolRun!('engineers', 0, undefined, 'act1');
    expect(sp2).toBe(sp1);
    lock3.release();
    await sp1;
    await flush();
    expect(startDblPage.env.run?.runGeneration).toBe(1);

    // 4) P2-R3-01 / P2-R3-03 / P2-R3-06：续玩持锁期间打开「全屏」安装引导或战术档案均取消旧续玩；焦点在关闭模态解除 inert 后恢复；重练透传 focusEntryId
    {
      const installPage = await startTrial();
      installPage.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
      await flush();
      installPage.loadStage.mockClear();

      // 模拟 iOS Safari（无原生全屏 -> 顶部按钮统一展示为「全屏」guide）并挂载可追踪聚焦顺序的虚拟触发按钮
      const focusOrder: string[] = [];
      const triggerBtn = {
        isConnected: true,
        focus: vi.fn(() => focusOrder.push('focus_restored')),
      } as unknown as HTMLElement;
      vi.stubGlobal('navigator', {
        locks: { request: installPage.lock },
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
      });
      vi.stubGlobal('document', {
        activeElement: triggerBtn,
        documentElement: {},
        fullscreenEnabled: false,
        getElementById: () => null,
        addEventListener: () => {},
        removeEventListener: () => {},
      });

      const readySnap3: M1Snapshot = {
        ...new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100003)).getSnapshot(),
        status: 'ready',
      };
      installPage.callbacks.onHudUpdate?.(readySnap3);
      // 触发一次 resize 让 useFullscreenControl 读取新的 iOS guide 能力
      installPage.events.get('resize')?.();
      const homeBefore = installPage.render().home!;
      expect(homeBefore.fullscreenLabel).toBe('全屏');

      const lockInstall = holdNextLock(installPage);
      const resumeP3 = homeBefore.onResumeOvercontrolRun!();
      await lockInstall.entered;
      homeBefore.onFullscreenAction!();
      lockInstall.release();
      await resumeP3;
      await flush();
      expect(installPage.loadStage, '安装引导打开时必须取消在途持锁续玩').not.toHaveBeenCalled();

      // 验证安装引导开启期间首页 controlsDisabled=true，关闭后 controlsDisabled=false 之后才归还焦点（P2-R3-06）
      const openedView = installPage.render();
      expect(openedView.home?.controlsDisabled).toBe(true);
      const closeModalBtn = openedView.components.find((c) => typeof c.onClose === 'function');
      expect(closeModalBtn).toBeDefined();
      closeModalBtn!.onClose!();
      const closedView = installPage.render();
      expect(closedView.home?.controlsDisabled).toBe(false);
      expect(triggerBtn.focus).toHaveBeenCalledTimes(1);
      expect(focusOrder).toEqual(['focus_restored']);

      // 对照验证战术档案同样取消在途持锁续玩
      const lockArchive = holdNextLock(installPage);
      const resumeP4 = closedView.home!.onResumeOvercontrolRun!();
      await lockArchive.entered;
      closedView.home!.onOpenArchive!();
      lockArchive.release();
      await resumeP4;
      await flush();
      expect(installPage.loadStage, '战术档案打开时必须取消在途持锁续玩').not.toHaveBeenCalled();

      // 验证演练 HUD 重练按钮完整透传 focusEntryId（P2-R3-03），且点击 HUD「选课」期间 HUD 保持挂载隐藏、关闭后恢复原按钮焦点（P2-R4-04）
      const drillSim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'electricians', 1));
      drillSim.startTrainingDrill('weapons_and_crates', 'wpn_micro_missiles');
      installPage.battle(drillSim.getSnapshot());
      installPage.render().components.find((c) => typeof c.onClose === 'function')?.onClose?.();
      installPage.render().click('重练');
      expect(installPage.startTrainingDrill).toHaveBeenCalledWith(
        'weapons_and_crates',
        expect.anything(),
        'wpn_micro_missiles',
      );

      const drillSelectBtn = { isConnected: true, focus: vi.fn() } as unknown as HTMLElement;
      vi.stubGlobal('document', {
        activeElement: drillSelectBtn,
        documentElement: {},
        fullscreenEnabled: false,
        getElementById: () => null,
        addEventListener: () => {},
        removeEventListener: () => {},
      });
      installPage.render().click('选课');
      const archiveOverDrill = installPage.render();
      expect(archiveOverDrill.text, '演练 HUD 选课弹窗打开期间 HUD 节点保持挂载不卸载').toContain('选课');
      const closeDrillArchive = archiveOverDrill.components.find((c) => typeof c.onClose === 'function');
      expect(closeDrillArchive).toBeDefined();
      closeDrillArchive!.onClose!();
      installPage.render();
      expect(drillSelectBtn.focus, '关闭演练选课档案后焦点必须回到原 HUD 选课按钮').toHaveBeenCalledTimes(1);

      // P2-R4-03：Android 原生全屏请求挂起期间用户打开战术档案，旧全屏请求延迟 reject 绝不可顶掉已打开的档案
      let rejectFullscreen!: (err: Error) => void;
      const pendingFs = new Promise<void>((_res, rej) => {
        rejectFullscreen = rej;
      });
      vi.stubGlobal('navigator', {
        locks: { request: installPage.lock },
        userAgent:
          'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv8l',
        maxTouchPoints: 5,
      });
      vi.stubGlobal('document', {
        activeElement: triggerBtn,
        fullscreenEnabled: true,
        fullscreenElement: null,
        documentElement: { requestFullscreen: () => pendingFs },
        getElementById: () => null,
        addEventListener: () => {},
        removeEventListener: () => {},
      });
      installPage.callbacks.onHudUpdate?.(readySnap3);
      installPage.events.get('resize')?.();
      const androidHome = installPage.render().home!;
      expect(androidHome.fullscreenLabel).toBe('全屏');
      androidHome.onFullscreenAction!();
      // 全屏请求尚未 settle 时用户主动打开战术档案
      androidHome.onOpenArchive!();
      const archiveOpened = installPage.render();
      expect(archiveOpened.components.some((c) => 'initialTab' in c)).toBe(true);
      expect(archiveOpened.components.some((c) => 'mode' in c)).toBe(false);
      // 旧全屏请求延迟 reject -> 必须被丢弃，战术档案保持打开且绝不切为安装引导
      rejectFullscreen(new Error('NotAllowedError'));
      await flush();
      const afterStaleReject = installPage.render();
      expect(afterStaleReject.components.some((c) => 'initialTab' in c)).toBe(true);
      expect(afterStaleReject.components.some((c) => 'mode' in c)).toBe(false);
    }

    // 5) P2-R3-06：独立验证 useModalFocusTrap 的首焦接管、Tab/Shift+Tab 循环、Esc 关闭及 restoreFocusOnUnmount 开关
    {
      vi.resetModules();
      let cleanup: (() => void) | undefined;
      vi.doMock('react', async () => ({
        ...(await vi.importActual<typeof import('react')>('react')),
        useRef: <T,>(v: T) => ({ current: v }),
        useEffect: (fn: () => void | (() => void)) => {
          const res = fn();
          cleanup = typeof res === 'function' ? res : undefined;
        },
      }));
      const { useModalFocusTrap } = await import('../MobileInstallGuideModal');
      let keyHandler: ((e: KeyboardEvent) => void) | null = null;
      const prevBtn = { isConnected: true, focus: vi.fn() } as unknown as HTMLElement;
      const firstBtn = { isConnected: true, focus: vi.fn() } as unknown as HTMLElement;
      const lastBtn = { isConnected: true, focus: vi.fn() } as unknown as HTMLElement;
      const dialogEl = {
        querySelectorAll: () => [firstBtn, lastBtn],
        contains: (n: unknown) => n === firstBtn || n === lastBtn,
      } as unknown as HTMLElement;
      let activeEl: unknown = prevBtn;
      vi.stubGlobal('document', {
        get activeElement() {
          return activeEl;
        },
        addEventListener: (ev: string, fn: (e: KeyboardEvent) => void) => {
          if (ev === 'keydown') keyHandler = fn;
        },
        removeEventListener: (ev: string, fn: (e: KeyboardEvent) => void) => {
          if (ev === 'keydown' && keyHandler === fn) keyHandler = null;
        },
      });
      const onClose = vi.fn();
      useModalFocusTrap({ current: dialogEl }, { current: firstBtn }, onClose, false);
      expect(firstBtn.focus).toHaveBeenCalledTimes(1);
      // Tab 在末焦回绕到首焦，Shift+Tab 在首焦回绕到末焦
      activeEl = lastBtn;
      const tabEv = { key: 'Tab', shiftKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as KeyboardEvent;
      keyHandler!(tabEv);
      expect(tabEv.preventDefault).toHaveBeenCalledTimes(1);
      expect(firstBtn.focus).toHaveBeenCalledTimes(2);
      activeEl = firstBtn;
      const shiftTabEv = { key: 'Tab', shiftKey: true, preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as KeyboardEvent;
      keyHandler!(shiftTabEv);
      expect(shiftTabEv.preventDefault).toHaveBeenCalledTimes(1);
      expect(lastBtn.focus).toHaveBeenCalledTimes(1);
      // Escape 触发关闭回调
      const escEv = { key: 'Escape', preventDefault: vi.fn(), stopPropagation: vi.fn() } as unknown as KeyboardEvent;
      keyHandler!(escEv);
      expect(onClose).toHaveBeenCalledTimes(1);
      // restoreFocusOnUnmount=false 时清理不抢先聚焦，交由宿主在解除首页 inert 后恢复
      cleanup?.();
      expect(prevBtn.focus).not.toHaveBeenCalled();
      expect(keyHandler).toBeNull();

      // restoreFocusOnUnmount=true（独立使用）时卸载自动归还焦点
      activeEl = prevBtn;
      useModalFocusTrap({ current: dialogEl }, { current: firstBtn }, onClose, true);
      cleanup?.();
      expect(prevBtn.focus).toHaveBeenCalledTimes(1);
      vi.doUnmock('react');
    }
  });

  it('P2-R2-02：LazyPanelErrorBoundary 从加载态转为失败态时保持阻塞暂停，绝不恢复底层战斗', async () => {
    const { LazyPanelErrorBoundary } = await import('../V2FirstSceneView');
    const changes: boolean[] = [];
    const boundary = new LazyPanelErrorBoundary({
      panel: { Panel: (() => null) as never, preload: async () => ({ default: (() => null) as never }), retry: () => {} },
      panelProps: {},
      onHome: () => {},
      onBlockingChange: (b) => changes.push(b),
    });
    boundary.componentDidMount();
    // 1) Suspense fallback 挂载 -> loadingBlocked = true -> 通知 true
    (boundary as unknown as { setLoadingBlocked: (b: boolean) => void }).setLoadingBlocked(true);
    expect(changes).toEqual([true]);
    // 2) 加载失败触发 getDerivedStateFromError -> componentDidUpdate -> 随后旧 fallback 卸载调用 setLoadingBlocked(false)
    boundary.state = { failed: true };
    boundary.componentDidUpdate();
    (boundary as unknown as { setLoadingBlocked: (b: boolean) => void }).setLoadingBlocked(false);
    // 阻塞状态必须仍保持 true，绝不可在失败页露出时发 false 恢复战斗
    expect(changes).toEqual([true]);
    // 3) 面板卸载时清理回 false
    boundary.componentWillUnmount();
    expect(changes).toEqual([true, false]);

    // 4) 首次渲染即同步报错时，componentDidMount 也必须立即通知阻塞
    const syncChanges: boolean[] = [];
    const syncBoundary = new LazyPanelErrorBoundary({
      panel: { Panel: (() => null) as never, preload: async () => ({ default: (() => null) as never }), retry: () => {} },
      panelProps: {},
      onHome: () => {},
      onBlockingChange: (b) => syncChanges.push(b),
    });
    syncBoundary.state = { failed: true };
    syncBoundary.componentDidMount();
    expect(syncChanges).toEqual([true]);
  });

  it('P2-R2-03：DispatchHub 在 UTC 午夜自动切换次日种子，且跨日未刷新时点击出击先刷新而不误发旧种', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-17T23:59:55.000Z'));
      vi.resetModules();
      const hookSlots: unknown[] = [];
      let hookIdx = 0;
      const pendingEffects: Array<() => void> = [];
      vi.stubGlobal('window', {
        setTimeout: globalThis.setTimeout.bind(globalThis),
        clearTimeout: globalThis.clearTimeout.bind(globalThis),
        setInterval: globalThis.setInterval.bind(globalThis),
        clearInterval: globalThis.clearInterval.bind(globalThis),
        addEventListener: () => {},
        removeEventListener: () => {},
      });
      vi.stubGlobal('document', {
        addEventListener: () => {},
        removeEventListener: () => {},
      });
      vi.doMock('react', async () => {
        const actual = await vi.importActual<typeof import('react')>('react');
        return {
          ...actual,
          memo: (fn: unknown) => fn,
          useState<T>(init: T | (() => T)) {
            const k = hookIdx++;
            if (!(k in hookSlots)) hookSlots[k] = typeof init === 'function' ? (init as () => T)() : init;
            return [
              hookSlots[k] as T,
              (v: T | ((prev: T) => T)) => {
                hookSlots[k] = typeof v === 'function' ? (v as (prev: T) => T)(hookSlots[k] as T) : v;
              },
            ];
          },
          useMemo<T>(fn: () => T) {
            return fn();
          },
          useEffect(fn: () => void | (() => void), deps?: unknown[]) {
            const k = hookIdx++;
            const prev = hookSlots[k] as { deps?: unknown[]; close?: () => void } | undefined;
            if (prev && deps && prev.deps && deps.length === prev.deps.length && deps.every((d, i) => d === prev.deps![i])) {
              return;
            }
            pendingEffects.push(() => {
              prev?.close?.();
              hookSlots[k] = { deps, close: fn() || undefined };
            });
          },
        };
      });
      const { DispatchHub } = await import('../DispatchHub');
      const { createDailyBreachDefinition } = await import('../../campaign/dailyChallenge');
      const deployDaily = vi.fn();
      const saveEndgame = parseCampaignSaveV2({
        completedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
        unlockedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'],
        campaignFlags: { endgameModesUnlocked: true },
      });
      type BtnProps = { children?: unknown; className?: string; onClick?: (e: { nativeEvent: Event }) => void };
      const findDeployBtn = (node: unknown): BtnProps | undefined => {
        if (Array.isArray(node)) {
          for (const item of node) {
            const hit = findDeployBtn(item);
            if (hit) return hit;
          }
          return undefined;
        }
        if (!isValidElement<BtnProps>(node)) return undefined;
        if (node.type === 'button' && node.props.className?.includes('v2-hub-deploy-btn')) return node.props;
        return findDeployBtn(node.props.children);
      };
      const renderHub = () => {
        hookIdx = 0;
        const tree = (DispatchHub as unknown as (p: Record<string, unknown>) => unknown)({
          save: saveEndgame,
          activeRun: null,
          runPersistenceState: 'none',
          saveWarning: null,
          initialTab: 'daily',
          selectedStageId: '3-3',
          selectedSquadId: 'engineers',
          selectedAscension: 0,
          onSelectStage: () => {},
          onSelectSquad: () => {},
          onSelectAscension: () => {},
          onDeployCampaign: () => {},
          onDeployDaily: deployDaily,
          onStartOvercontrolRun: () => {},
          onResumeOvercontrolRun: () => {},
          onAbandonOvercontrolRun: () => {},
          onBuyWorkshop: () => {},
          onToggleWorkshop: () => {},
          onResetCampaignProgression: () => {},
          onReconcileCampaignWorkshop: () => {},
          onOpenSettings: () => {},
          onBackHome: () => {},
        });
        pendingEffects.splice(0).forEach((fn) => fn());
        return findDeployBtn(tree)!;
      };

      const seedDay1 = createDailyBreachDefinition('2026-12-17').seed;
      const seedDay2 = createDailyBreachDefinition('2026-12-18').seed;
      const seedDay3 = createDailyBreachDefinition('2026-12-19').seed;
      expect(String(renderHub().children)).toContain(String(seedDay1));

      // 1) 精准跨越 UTC 午夜（6 秒后为 00:00:01），无需等待 30 秒轮询即自动切换次日种子
      await vi.advanceTimersByTimeAsync(6_000);
      expect(String(renderHub().children)).toContain(String(seedDay2));

      // 2) 若时钟跳变跨到第三天且定时器尚未回调，点击旧按钮必须先刷新至第三天且不误发出击
      vi.setSystemTime(new Date('2026-12-19T00:00:01.000Z'));
      renderHub().onClick!({ nativeEvent: new Event('click') });
      expect(deployDaily).not.toHaveBeenCalled();
      expect(String(renderHub().children)).toContain(String(seedDay3));
      renderHub().onClick!({ nativeEvent: new Event('click') });
      expect(deployDaily).toHaveBeenCalledTimes(1);
      // P2-R3-03：出击回调显式携带已校验的 dateUtc，避免二次读钟跨日产生预览与实战种子错配
      expect(deployDaily).toHaveBeenCalledWith(expect.any(Event), '2026-12-19');
      vi.doUnmock('react');
    } finally {
      vi.useRealTimers();
    }
  });

  it('P1-R3-01 & P2-R3-04：红闸在 HUD 更新前失焦立即清空队列、Escape 同步废除当前拖拽，且常规推进每帧仅消费一次语音', () => {
    // 1) 真实 PlayableFirstScene + M1CoreSimulation：HUD 更新前按 1 次 / 3 次 ↓ 再失焦 -> 立即清空，绝不残留或提交
    for (const presses of [1, 3]) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 20260731));
      sim.jumpToBossPhase3(20260731);
      sim.setTargetX(1.65);
      for (let i = 0; i < 30; i++) sim.step(1 / 60);
      sim.setTargetX(0);
      for (let i = 0; i < 30; i++) sim.step(1 / 60);
      expect(sim.getSnapshot().boss?.masterSwitch?.alignedAtCenter).toBe(true);
      const hudPush = vi.fn();
      const fakeScene = {
        sim,
        lastRafMs: 0,
        lastCombatSettledMs: 0,
        lastSwitchPullProgress: 0,
        hudSyncAccum: 0,
        callbacks: { onHudUpdate: hudPush },
        getIntraFrameSec: () => 0.001,
        resolveEventTimeMs: () => 1,
      };
      const stepPull = PlayableFirstScene.prototype.stepMasterSwitchPull.bind(fakeScene as never);
      const releasePull = PlayableFirstScene.prototype.releaseMasterSwitchPull.bind(fakeScene as never);
      for (let i = 0; i < presses; i++) stepPull(0.36, 1);
      // 模拟尚未推进到下一逻辑帧时窗口失焦（无事件参数触发同步清空）
      releasePull();
      sim.step(1 / 60);
      expect(sim.getSnapshot().boss?.masterSwitch?.pullProgress, `presses=${presses}`).toBe(0);
      expect(sim.getSnapshot().boss?.masterSwitch?.pulled, `presses=${presses}`).toBe(false);
    }

    // 2) P2-R3-04：advanceSimulationStep 每帧严格仅调用一次 VoiceDirector.consume
    const simVoice = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 20260732));
    const consumeSpy = vi.fn();
    const projectCallouts = vi.fn();
    const fakeAdvance = {
      sim: simVoice,
      lastRafMs: 16,
      lastCombatSettledMs: 0,
      lastSwitchPullProgress: 0,
      hudSyncAccum: 0,
      lastBossTacticKey: 'none',
      victoryReportedForRun: false,
      defeatReportedForRun: false,
      pointerDown: false,
      activePointerId: null,
      audio: { playUiClick: vi.fn(), consumeEvents: vi.fn(), triggerVoice: vi.fn(), setIntensity: vi.fn() },
      voiceDirector: { consume: consumeSpy },
      motion: { receive: vi.fn() },
      squadRig: { triggerHurt: vi.fn() },
      callbacks: { onHudUpdate: vi.fn() },
      muted: true,
      lastAudioSettings: { sfxVolume: 0 },
      impactPunch: 0,
      fovKick: 0,
      damageAnchorUntil: 0,
      consumeCombatEvents: PlayableFirstScene.prototype['consumeCombatEvents'],
      projectCallouts,
    };
    PlayableFirstScene.prototype['advanceSimulationStep'].call(fakeAdvance as never, 1 / 60);
    expect(consumeSpy).toHaveBeenCalledTimes(1);
  });

  it('P1-R3-01：拖至 45% 后按 Escape 必须废除当前指针并释放捕获，继续拖至底部松手绝不提交', async () => {
    vi.resetModules();
    const hookSlots: unknown[] = [];
    let hookIdx = 0;
    const pendingEffects: Array<() => void> = [];
    const winListeners = new Map<string, Set<(e?: unknown) => void>>();
    vi.stubGlobal('window', {
      addEventListener: (name: string, fn: (e?: unknown) => void) => {
        if (!winListeners.has(name)) winListeners.set(name, new Set());
        winListeners.get(name)!.add(fn);
      },
      removeEventListener: (name: string, fn: (e?: unknown) => void) => winListeners.get(name)?.delete(fn),
    });
    const docListeners = new Map<string, Set<(e?: unknown) => void>>();
    const fakeDoc = {
      hidden: false,
      addEventListener: (name: string, fn: (e?: unknown) => void) => {
        if (!docListeners.has(name)) docListeners.set(name, new Set());
        docListeners.get(name)!.add(fn);
      },
      removeEventListener: (name: string, fn: (e?: unknown) => void) => docListeners.get(name)?.delete(fn),
    };
    vi.stubGlobal('document', fakeDoc);
    vi.doMock('react', async () => {
      const actual = await vi.importActual<typeof import('react')>('react');
      return {
        ...actual,
        useRef<T>(init: T) {
          const k = hookIdx++;
          if (!(k in hookSlots)) hookSlots[k] = { current: init };
          return hookSlots[k];
        },
        useEffect(fn: () => void | (() => void), deps?: unknown[]) {
          const k = hookIdx++;
          const prev = hookSlots[k] as { deps?: unknown[]; close?: () => void } | undefined;
          if (prev && deps && prev.deps && deps.length === prev.deps.length && deps.every((d, i) => d === prev.deps![i])) {
            return;
          }
          pendingEffects.push(() => {
            prev?.close?.();
            hookSlots[k] = { deps, close: fn() || undefined };
          });
        },
      };
    });
    const { MasterSwitchLever } = await import('../V2FirstSceneView');
    const sim33 = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 20260733));
    sim33.jumpToBossPhase3(20260733);
    sim33.setTargetX(1.65);
    for (let i = 0; i < 30; i++) sim33.step(1 / 60);
    sim33.setTargetX(0);
    for (let i = 0; i < 30; i++) sim33.step(1 / 60);
    const swBase = { ...sim33.getSnapshot().boss!.masterSwitch!, pullProgress: 0, phase: 'ready_center' as const, pulled: false };
    type SliderProps = {
      role?: string;
      children?: unknown;
      onPointerDown?: (e: unknown) => void;
      onPointerMove?: (e: unknown) => void;
      onPointerUp?: (e: unknown) => void;
      onKeyDown?: (e: unknown) => void;
    };
    const findSlider = (node: unknown): SliderProps | undefined => {
      if (Array.isArray(node)) {
        for (const item of node) {
          const hit = findSlider(item);
          if (hit) return hit;
        }
        return undefined;
      }
      if (!isValidElement<SliderProps>(node)) return undefined;
      if (node.props.role === 'slider') return node.props;
      return findSlider(node.props.children);
    };
    const pulls = vi.fn();
    const releases = vi.fn();
    const releasePointerCapture = vi.fn();
    const targetStub = { setPointerCapture: vi.fn(), releasePointerCapture };
    hookIdx = 0;
    const slider = findSlider(MasterSwitchLever({ sw: swBase, onPull: pulls, onRelease: releases }))!;
    pendingEffects.splice(0).forEach((fn) => fn());
    slider.onPointerDown!({
      isPrimary: true,
      button: 0,
      pointerId: 5,
      pointerType: 'mouse',
      clientY: 300,
      stopPropagation: () => {},
      currentTarget: targetStub,
    });
    slider.onPointerMove!({ pointerId: 5, pointerType: 'mouse', buttons: 1, clientY: 340, stopPropagation: () => {} });
    pulls.mockClear();
    // 按下 Escape（同步清拖拽并释放捕获）
    slider.onKeyDown!({
      key: 'Escape',
      preventDefault: () => {},
      stopPropagation: () => {},
      currentTarget: targetStub,
    });
    expect(releases).toHaveBeenCalledWith();
    expect(releasePointerCapture).toHaveBeenCalledWith(5);
    // 沿同一指针继续拖到底并松开 -> 必须被完全忽略，绝不提交
    slider.onPointerMove!({ pointerId: 5, pointerType: 'mouse', buttons: 1, clientY: 420, stopPropagation: () => {} });
    slider.onPointerUp!({ pointerId: 5, pointerType: 'mouse', clientY: 420, stopPropagation: () => {} });
    expect(pulls).not.toHaveBeenCalled();
    vi.doUnmock('react');
  });

  it('P1-R3-02 & P1-R3-03：结算页重开持锁期间点系统设置不弹整备页，旧放弃事务完成后不关调试预览也不清新战局结算', async () => {
    const holdNextLock = (page: Awaited<ReturnType<typeof mountPage>>) => {
      let release!: () => void;
      let markEntered!: () => void;
      const entered = new Promise<void>((r) => (markEntered = r));
      const held = new Promise<void>((r) => (release = r));
      page.lock.mockImplementationOnce(async (_name: string, _mode: unknown, run: () => unknown) => {
        markEntered();
        await held;
        return run();
      });
      return { entered, release };
    };

    // 1a) P1-R3-03 & P2-R4-02：放弃本局持锁期间打开调试连闯预览 -> 释放锁后预览仍保持打开（isDebugPreview === true）
    const previewPage = await startTrial(false, '?debug=1');
    previewPage.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    await flush();
    const readySnap: M1Snapshot = {
      ...new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100003)).getSnapshot(),
      status: 'ready',
    };
    previewPage.callbacks.onHudUpdate?.(readySnap);
    previewPage.render().components.find((c) => c.onOpenHub)?.onOpenHub!();
    const hubA = previewPage.render().components.find(
      (c) => (c as { onAbandonOvercontrolRun?: () => Promise<void> }).onAbandonOvercontrolRun,
    ) as { onAbandonOvercontrolRun?: () => Promise<void> };
    const debugOverlay = previewPage.render().components.find((c) => c.onJumpOvercontrolRunPreview)!;
    expect(debugOverlay?.onJumpOvercontrolRunPreview).toBeTypeOf('function');
    const abandonLockA = holdNextLock(previewPage);
    const abandonPA = hubA.onAbandonOvercontrolRun!();
    await abandonLockA.entered;
    debugOverlay.onJumpOvercontrolRunPreview!();
    const beforeReleasePreview = previewPage.render().components.find(
      (c) => (c as { isDebugPreview?: boolean }).isDebugPreview === true,
    );
    expect(beforeReleasePreview).toBeDefined();
    abandonLockA.release();
    await abandonPA;
    await flush();
    const afterReleasePreview = previewPage.render().components.find(
      (c) => (c as { isDebugPreview?: boolean }).isDebugPreview === true,
    );
    expect(afterReleasePreview).toBeDefined();

    // 1b) P1-R3-03 & P2-R4-02：放弃本局持锁期间部署新战役并完成结算 -> 释放锁后新战役结算奖励摘要与磁盘增量完全一致
    const settlePage = await startTrial();
    settlePage.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    await flush();
    settlePage.callbacks.onHudUpdate?.(readySnap);
    settlePage.render().components.find((c) => c.onOpenHub)?.onOpenHub!();
    const scrapBefore = settlePage.env.disk.offlineScrap;
    settlePage.loadStage.mockClear();
    const hubB = settlePage.render().components.find(
      (c) => c.onDeployCampaign && (c as { onAbandonOvercontrolRun?: () => Promise<void> }).onAbandonOvercontrolRun,
    ) as {
      onDeployCampaign: (stage: '1-1', squad: 'engineers', asc: 0, ev: undefined, opts: { nakedChallenge: boolean }) => void;
      onAbandonOvercontrolRun: () => Promise<void>;
    };
    const abandonLockB = holdNextLock(settlePage);
    const abandonPB = hubB.onAbandonOvercontrolRun();
    await abandonLockB.entered;
    hubB.onDeployCampaign('1-1', 'engineers', 0, undefined, { nakedChallenge: false });
    expect(settlePage.loadStage).toHaveBeenCalledTimes(1);
    const newCampCfg = settlePage.loadStage.mock.calls[0]![0] as ReturnType<typeof createDefaultRunConfig>;
    const newCampSnap: M1Snapshot = {
      ...new M1CoreSimulation(newCampCfg).getSnapshot(),
      status: 'defeat',
      elapsed: 48,
      kills: 20,
      progress: 0.45,
    };
    settlePage.callbacks.onHudUpdate?.(newCampSnap);
    settlePage.callbacks.onRunDefeat?.(newCampSnap);
    abandonLockB.release();
    await abandonPB;
    await flush();
    await flush();
    const scrapDelta = settlePage.env.disk.offlineScrap - scrapBefore;
    expect(scrapDelta).toBeGreaterThan(0);
    const settlementRender = settlePage.render();
    expect(settlementRender.modal).toContain(`+${scrapDelta}`);

    // 2) P1-R3-02：结算页重开持锁期间点击「系统设置」-> 释放锁后设置保持打开且不弹出整备页
    const defeatPage = await startTrial();
    defeatPage.render().components.find((c) => c.onSelectRouteAndDeploy)!.onSelectRouteAndDeploy!('1-1');
    await flush();
    const deployedCfg = defeatPage.loadStage.mock.calls.at(-1)?.[0] as ReturnType<typeof createDefaultRunConfig>;
    const simDefeat = new M1CoreSimulation(deployedCfg);
    const defeatSnap: M1Snapshot = { ...simDefeat.getSnapshot(), status: 'defeat', elapsed: 45, kills: 12 };
    defeatPage.callbacks.onHudUpdate?.(defeatSnap);
    defeatPage.callbacks.onRunDefeat?.(defeatSnap);
    await flush();
    await flush();
    const restartLock = holdNextLock(defeatPage);
    defeatPage.render().click('重新开启');
    await restartLock.entered;
    defeatPage.render().click('系统设置');
    restartLock.release();
    await flush();
    await flush();
    const afterTree = defeatPage.render();
    expect(afterTree.components.find((c) => c.onUpdateSettings)).toBeDefined();
    expect(afterTree.components.find((c) => c.onSelectRouteAndDeploy)).toBeUndefined();
  });

  it('首页「点此开声」按钮在任意按下事件顺序下均不误切静音，按钮外释放/取消/失焦清理意图，且快捷静音与全零取消静音均不受省电/震动设置覆盖', async () => {
    vi.resetModules();
    const hookSlots: unknown[] = [];
    let hookIdx = 0;
    const layoutCleanups: Array<() => void> = [];
    const winListeners = new Map<string, Set<(e?: unknown) => void>>();
    const pendingTimers: Array<() => void> = [];
    vi.stubGlobal('window', {
      addEventListener: (name: string, fn: (e?: unknown) => void) => {
        if (!winListeners.has(name)) winListeners.set(name, new Set());
        winListeners.get(name)!.add(fn);
      },
      removeEventListener: (name: string, fn: (e?: unknown) => void) => winListeners.get(name)?.delete(fn),
      setInterval: () => 0,
      clearInterval: () => {},
      setTimeout: (fn: () => void) => {
        pendingTimers.push(fn);
        return pendingTimers.length;
      },
      clearTimeout: () => {},
    });
    const docListeners = new Map<string, Set<(e?: unknown) => void>>();
    const fakeDoc = {
      hidden: false,
      addEventListener: (name: string, fn: (e?: unknown) => void) => {
        if (!docListeners.has(name)) docListeners.set(name, new Set());
        docListeners.get(name)!.add(fn);
      },
      removeEventListener: (name: string, fn: (e?: unknown) => void) => docListeners.get(name)?.delete(fn),
    };
    vi.stubGlobal('document', fakeDoc);
    vi.doMock('react', async () => {
      const actual = await vi.importActual<typeof import('react')>('react');
      return {
        ...actual,
        useRef<T>(init: T) {
          const k = hookIdx++;
          if (!(k in hookSlots)) hookSlots[k] = { current: init };
          return hookSlots[k];
        },
        useState<T>(init: T) {
          const k = hookIdx++;
          if (!(k in hookSlots)) hookSlots[k] = [typeof init === 'function' ? (init as () => T)() : init, (v: T) => { hookSlots[k] = [v, (hookSlots[k] as [T, unknown])[1]]; }];
          return hookSlots[k];
        },
        useMemo<T>(fn: () => T) {
          return fn();
        },
        useEffect(fn: () => void | (() => void), deps?: unknown[]) {
          const k = hookIdx++;
          const prev = hookSlots[k] as { deps?: unknown[]; close?: () => void } | undefined;
          if (prev && deps && prev.deps && deps.length === prev.deps.length && deps.every((d, i) => d === prev.deps![i])) {
            return;
          }
          prev?.close?.();
          const close = fn() || undefined;
          hookSlots[k] = { deps, close };
          if (close) layoutCleanups.push(close);
        },
        useLayoutEffect(fn: () => void | (() => void), deps?: unknown[]) {
          const k = hookIdx++;
          const prev = hookSlots[k] as { deps?: unknown[]; close?: () => void } | undefined;
          if (prev && deps && prev.deps && deps.length === prev.deps.length && deps.every((d, i) => d === prev.deps![i])) {
            return;
          }
          prev?.close?.();
          const close = fn() || undefined;
          hookSlots[k] = { deps, close };
          if (close) layoutCleanups.push(close);
        },
      };
    });

    type BtnProps = {
      ref?: { current: unknown };
      'aria-label'?: string;
      onTouchStart?: () => void;
      onPointerDown?: () => void;
      onPointerCancel?: () => void;
      onTouchCancel?: () => void;
      onBlur?: () => void;
      onKeyDown?: (e: { key: string }) => void;
      onClick?: () => void;
      children?: unknown;
    };
    const findAudioBtn = (node: unknown): BtnProps | null => {
      if (!node || typeof node !== 'object') return null;
      if (Array.isArray(node)) {
        for (const item of node) {
          const hit = findAudioBtn(item);
          if (hit) return hit;
        }
        return null;
      }
      if (isValidElement<BtnProps>(node)) {
        const label = node.props['aria-label'];
        if (node.type === 'button' && (label === '开启离线电台背景音乐' || label === '静音' || label === '取消静音')) {
          return node.props;
        }
        return findAudioBtn(node.props.children);
      }
      return null;
    };

    try {
      const { createDefaultCampaignSaveV2 } = await import('../../storage/saveStore');
      const { HomeScreen: FreshHomeScreen } = await import('../HomeAndStoryShell');
      const onUnlockAudio = vi.fn();
      const onToggleMute = vi.fn();
      const onSelectSquad = vi.fn();
      const onPokeLobby = vi.fn((switchedTo?: 'engineers' | 'couriers' | 'electricians') => ({
        speaker: switchedTo ?? 'engineers',
        label: '阿驰',
        text: '速递小队就位',
        voiceId: 'lobby_switch_couriers',
      }));
      const baseSave = {
        ...createDefaultCampaignSaveV2(),
        unlockedSquads: ['engineers', 'couriers', 'electricians'] as Array<'engineers' | 'couriers' | 'electricians'>,
      };
      const baseProps: HomeScreenProps = {
        save: baseSave,
        activeRun: null,
        muted: false,
        audioUnlocked: false,
        onLogoTap: () => {},
        onSelectSquad,
        onPokeLobby,
        onDrive: () => {},
        onDriveEnd: () => {},
        onUnlockAudio,
        onQuickDeploy: () => {},
        onResumeOvercontrolRun: () => {},
        onOpenHub: () => {},
        onOpenWorkshop: () => {},
        onOpenSettings: () => {},
        onToggleMute,
      };
      const fakeBtnNode = {
        contains: (target: unknown) => target === fakeBtnNode,
        getBoundingClientRect: () => ({ left: 280, right: 360, top: 10, bottom: 44, width: 80, height: 34 }),
      };
      const findSquadBtn = (node: unknown, label: string): BtnProps | null => {
        if (!node || typeof node !== 'object') return null;
        if (Array.isArray(node)) {
          for (const item of node) {
            const hit = findSquadBtn(item, label);
            if (hit) return hit;
          }
          return null;
        }
        if (isValidElement<BtnProps>(node)) {
          const text = JSON.stringify(node.props.children ?? '');
          if (node.type === 'button' && text.includes(label)) return node.props;
          return findSquadBtn(node.props.children, label);
        }
        return null;
      };
      const renderHomeTree = (overrides: Partial<HomeScreenProps> = {}) => {
        hookIdx = 0;
        const tree = FreshHomeScreen({ ...baseProps, ...overrides });
        const btn = findAudioBtn(tree)!;
        if (btn.ref) btn.ref.current = fakeBtnNode;
        return { tree, btn };
      };
      const renderHome = (overrides: Partial<HomeScreenProps> = {}) => renderHomeTree(overrides).btn;

      // 顺序 1（反向竞态回归）：pointerdown -> React 重渲染(audioUnlocked=true) -> touchstart -> click，绝不误静音
      const btn1a = renderHome({ audioUnlocked: false });
      btn1a.onPointerDown?.();
      const btn1b = renderHome({ audioUnlocked: true });
      btn1b.onTouchStart?.();
      btn1b.onClick?.();
      expect(onUnlockAudio).toHaveBeenCalledTimes(1);
      expect(onToggleMute).not.toHaveBeenCalled();

      // 顺序 2：touchstart -> React 重渲染(audioUnlocked=true) -> 按钮内 touchend -> 宏任务让步 -> 延迟合成 click，绝不误静音（Round 4 P1-2）
      const btn2a = renderHome({ audioUnlocked: false });
      btn2a.onTouchStart?.();
      const btn2b = renderHome({ audioUnlocked: true });
      winListeners.get('touchend')?.forEach((fn) => fn({ target: fakeBtnNode, changedTouches: [{ clientX: 300, clientY: 20 }] }));
      while (pendingTimers.length > 0) pendingTimers.shift()!();
      btn2b.onClick?.();
      expect(onUnlockAudio).toHaveBeenCalledTimes(2);
      expect(onToggleMute).not.toHaveBeenCalled();

      // 顺序 2b：按钮内松开但浏览器未派发 click 时，下一次独立按下必须重新采样意图并成功静音
      const btn2c = renderHome({ audioUnlocked: false });
      btn2c.onTouchStart?.();
      winListeners.get('touchend')?.forEach((fn) => fn({ target: fakeBtnNode, changedTouches: [{ clientX: 300, clientY: 20 }] }));
      // 不触发 click，模拟下一次独立点击已解锁按钮
      const btn2d = renderHome({ audioUnlocked: true });
      btn2d.onPointerDown?.();
      btn2d.onClick?.();
      expect(onToggleMute).toHaveBeenCalledTimes(1);

      // 顺序 3（P2-2 按钮外松开无 click/cancel/blur）：按下未解锁按钮后滑到外部松开 -> 全局 pointerup 立刻清意图，随后点击可正常静音
      const btn3a = renderHome({ audioUnlocked: false });
      btn3a.onPointerDown?.();
      winListeners.get('pointerup')?.forEach((fn) => fn({ target: { outside: true }, clientX: 20, clientY: 200 }));
      const btn3b = renderHome({ audioUnlocked: true });
      btn3b.onKeyDown?.({ key: 'Tab' }); // Tab 键不得污染意图
      btn3b.onPointerDown?.();
      btn3b.onClick?.();
      expect(onToggleMute).toHaveBeenCalledTimes(2);

      // 顺序 4（真实 window blur 清理意图）：按下未解锁按钮后触发 window blur -> 清理旧意图，随后点击正常静音
      const btn4a = renderHome({ audioUnlocked: false });
      btn4a.onPointerDown?.();
      winListeners.get('blur')?.forEach((fn) => fn());
      const btn4b = renderHome({ audioUnlocked: true });
      btn4b.onPointerDown?.();
      btn4b.onClick?.();
      expect(onToggleMute).toHaveBeenCalledTimes(3);

      // 顺序 4b（Round 5 P1 正向 + 反向切队播报）：
      //  正常前台切队 -> selectedSquadId 更新后必须触发 onPokeLobby('couriers') 播报；
      //  切队异步写入期间发生 blur -> pendingSquad 清空，后续 selectedSquadId 更新绝不播报。
      onPokeLobby.mockClear();
      const sqTree1 = renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'engineers' } });
      const courierBtn = findSquadBtn(sqTree1.tree, '阿驰')!;
      expect(courierBtn).toBeDefined();
      courierBtn.onClick?.();
      expect(onSelectSquad).toHaveBeenCalledWith('couriers');
      renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'couriers' } });
      expect(onPokeLobby).toHaveBeenCalledTimes(1);
      expect(onPokeLobby).toHaveBeenCalledWith('couriers');

      onPokeLobby.mockClear();
      const sqTree2 = renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'couriers' } });
      const elecBtn = findSquadBtn(sqTree2.tree, '凌工')!;
      elecBtn.onClick?.();
      winListeners.get('blur')?.forEach((fn) => fn());
      renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'electricians' } });
      expect(onPokeLobby).not.toHaveBeenCalled();

      // Round 6 P2-2：补齐 visibilitychange(hidden)、pagehide 与 controlsDisabled=true 三条切队取消回归断言
      onPokeLobby.mockClear();
      const sqTree3 = renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'electricians' } });
      findSquadBtn(sqTree3.tree, '老周')!.onClick?.();
      fakeDoc.hidden = true;
      docListeners.get('visibilitychange')?.forEach((fn) => fn());
      fakeDoc.hidden = false;
      renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'engineers' } });
      expect(onPokeLobby).not.toHaveBeenCalled();

      onPokeLobby.mockClear();
      const sqTree4 = renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'engineers' } });
      findSquadBtn(sqTree4.tree, '阿驰')!.onClick?.();
      winListeners.get('pagehide')?.forEach((fn) => fn());
      renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'couriers' } });
      expect(onPokeLobby).not.toHaveBeenCalled();

      onPokeLobby.mockClear();
      const sqTree5 = renderHomeTree({ audioUnlocked: true, save: { ...baseSave, selectedSquadId: 'couriers' } });
      findSquadBtn(sqTree5.tree, '凌工')!.onClick?.();
      renderHomeTree({ audioUnlocked: true, controlsDisabled: true, save: { ...baseSave, selectedSquadId: 'couriers' } });
      renderHomeTree({ audioUnlocked: true, controlsDisabled: false, save: { ...baseSave, selectedSquadId: 'electricians' } });
      expect(onPokeLobby).not.toHaveBeenCalled();

      // 顺序 4c（Round 4 P1-1 首页异步切队 pokeHomeLobby）：后台/中断态下异步切队绝不以手势身份解锁或播报语音
      const lobbyUnlockSpy = vi.fn();
      const lobbyPlaySpy = vi.fn(() => true);
      const fakeLobbyScene = {
        lobbyStageId: '1-1' as const,
        startingSquadId: 'engineers' as const,
        sim: { getSnapshot: () => ({ status: 'ready' }) },
        audio: {
          unlock: lobbyUnlockSpy,
          isSuspendedOrInterrupted: () => true,
          isProtectedStoryActive: () => false,
          playLobbyVoice: lobbyPlaySpy,
        },
        lastRadioMs: 0,
        lobbyPokeIdx: new Map<string, number>(),
        playedAllClear: false,
        homeDiorama: { reactToRadio: vi.fn() },
      };
      expect(PlayableFirstScene.prototype.pokeHomeLobby.call(fakeLobbyScene as never, 'act1', false, 'couriers')).toBeNull();
      expect(lobbyUnlockSpy).toHaveBeenLastCalledWith(false);
      expect(lobbyPlaySpy).not.toHaveBeenCalled();

      // 顺序 5（Proactive Bug D）：PlayableFirstScene.applySettings 启用 preserveQuickMute 时，切省电/震动不意外解除快捷静音
      const updateSettings = vi.fn();
      const unlockAudio = vi.fn();
      const fakeScene = {
        muted: true,
        lastAudioSettings: { bgmVolume: 0.75, sfxVolume: 0.75, voiceVolume: 0.75, hapticsEnabled: true, ecoMode: false },
        audio: { updateSettings, unlock: unlockAudio },
        bloomPass: { enabled: true },
        debugOpts: { bloomEnabled: true },
      };
      PlayableFirstScene.prototype.applySettings.call(
        fakeScene as never,
        { bgmVolume: 0.75, sfxVolume: 0.75, voiceVolume: 0.75, hapticsEnabled: false, ecoMode: true },
        { preserveQuickMute: true },
      );
      expect(fakeScene.muted).toBe(true);
      expect(fakeScene.bloomPass.enabled).toBe(false);
      expect(updateSettings).toHaveBeenLastCalledWith({
        bgmVolume: 0,
        sfxVolume: 0,
        voiceVolume: 0,
        hapticsEnabled: false,
        ecoMode: true,
      });

      // 顺序 6（P2-4 全零持久化音量下快捷取消静音 + 切省电模式）：恢复 0.75 且切省电后不重回静音
      fakeScene.lastAudioSettings = { bgmVolume: 0, sfxVolume: 0, voiceVolume: 0, hapticsEnabled: true, ecoMode: false };
      fakeScene.muted = true;
      PlayableFirstScene.prototype.setMuted.call(fakeScene as never, false);
      expect(fakeScene.muted).toBe(false);
      expect(fakeScene.lastAudioSettings.bgmVolume).toBe(0.75);
      PlayableFirstScene.prototype.applySettings.call(
        fakeScene as never,
        { bgmVolume: 0, sfxVolume: 0, voiceVolume: 0, hapticsEnabled: true, ecoMode: true },
        { preserveQuickMute: false, preserveVolumeOverride: true },
      );
      expect(fakeScene.muted).toBe(false);
      expect(updateSettings).toHaveBeenLastCalledWith({
        bgmVolume: 0.75,
        sfxVolume: 0.75,
        voiceVolume: 0.75,
        hapticsEnabled: true,
        ecoMode: true,
      });

      // 调整音量时 preserveVolumeOverride=false -> 立即生效新音量
      PlayableFirstScene.prototype.applySettings.call(
        fakeScene as never,
        { bgmVolume: 0.6, sfxVolume: 0.75, voiceVolume: 0.75, hapticsEnabled: false, ecoMode: true },
        { preserveQuickMute: false, preserveVolumeOverride: false },
      );
      expect(fakeScene.muted).toBe(false);
      expect(updateSettings).toHaveBeenLastCalledWith({
        bgmVolume: 0.6,
        sfxVolume: 0.75,
        voiceVolume: 0.75,
        hapticsEnabled: false,
        ecoMode: true,
      });

      // 顺序 7（P1-1）：isUserGestureEvent 准确区分定时自动开局（undefined）与可信点击事件
      const { isUserGestureEvent } = await import('../PlayableFirstScene');
      expect(isUserGestureEvent(undefined)).toBe(false);
      expect(isUserGestureEvent(1234)).toBe(false);
      expect(isUserGestureEvent({ type: 'click', timeStamp: 1234 })).toBe(true);
    } finally {
      layoutCleanups.forEach((c) => c());
      vi.doUnmock('react');
      vi.unstubAllGlobals();
    }
  });
});
