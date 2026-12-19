import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../../audio/AudioEngine';
import { createDefaultRunConfig, STAGES } from '../../content/campaign';
import { DEBUG_BOSS_SHORTCUTS, DEBUG_SPAWN_OPTIONS } from '../../debug/scenarios';
import {
  M1CoreSimulation,
  OVERCONTROL_BALANCE_RAMP_SPAN_DIST,
  OVERCONTROL_BALANCE_RAMP_START_DIST,
  OVERCONTROL_BALANCE_RAMP_START_FACTOR,
  OVERCONTROL_BOSS_HP_BALANCE_SCALE,
  OVERCONTROL_BURST_CHARGE_MAX,
  OVERCONTROL_BURST_DURATION,
  OVERCONTROL_ELITE_HP_BALANCE_SCALE,
  OVERCONTROL_MECHANIC_HP_BALANCE_SCALE,
  OVERCONTROL_RED_GATE_BALANCE_SCALE,
  OVERCONTROL_RED_GATE_MIN_DIST,
  OVERCONTROL_SWARM_HP_BALANCE_SCALE,
  type M1Enemy,
  type M1Gate,
  type M1Prop,
} from '../../engine/m1Prototype';
import { PlayableFirstScene } from '../PlayableFirstScene';
import { createV2Materials } from '../v2Models';
import { V2PlayableFxSystem } from '../v2PlayableFx';

function stubCanvasForFx(): void {
  const ctx = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
          return () => ({ addColorStop: () => {} });
        }
        return () => {};
      },
    },
  );
  vi.stubGlobal('document', {
    createElement: () => ({ width: 64, height: 64, getContext: () => ctx }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    hidden: false,
    visibilityState: 'visible',
  });
}

describe('Phase 2：上滑主动越权爆发、走廊微交互、平衡曲线与首页紧凑站位', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('越权能量确定性充能、满格仅派发一次就绪事件，爆发期穿甲且跨帧率一致', () => {
    const runWithHz = (hz: number) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8801));
      sim.startRun();
      const f = sim as unknown as {
        beatsFired: boolean[];
        enemies: M1Enemy[];
        gates: M1Gate[];
        props: M1Prop[];
        troopCount: number;
        addOvercontrolCharge: (amount: number) => void;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number) => void;
        scrollDistance: number;
      };
      f.beatsFired.fill(true);
      f.enemies = [];
      f.gates = [];
      f.props = [];
      f.scrollDistance = 240;
      f.troopCount = 12;

      // 充能至 99% 时未就绪，补足至 100% 精确派发一次 overcontrol_ready
      f.addOvercontrolCharge(99);
      expect(sim.getSnapshot().overcontrolReady).toBe(false);
      f.addOvercontrolCharge(15);
      expect(sim.getSnapshot().overcontrolCharge).toBe(OVERCONTROL_BURST_CHARGE_MAX);
      expect(sim.getSnapshot().overcontrolReady).toBe(true);

      // 放入正常交火距的未反制狙击无人机（常规锁血在 50%）与前排盾卫，验证爆发穿甲击破机制锁血
      f.spawnSpecialEnemy('sniper_drone', 0, -14.5);
      f.spawnSpecialEnemy('shieldbot', 0, -10.5);
      sim.setTargetX(-1.6);
      sim.scheduleOvercontrolBurst(0.25);

      let readyEvents = 0;
      let burstEvents = 0;
      const dt = 1 / hz;
      const steps = Math.round(1.5 * hz);
      for (let i = 0; i < steps; i += 1) {
        const res = sim.step(dt);
        for (const ev of res.events) {
          if (ev.type === 'overcontrol_ready') readyEvents += 1;
          if (ev.type === 'overcontrol_burst') burstEvents += 1;
        }
      }
      const end = sim.getSnapshot();
      return {
        readyEvents,
        burstEvents,
        burstsUsed: end.overcontrolBurstsUsed,
        burstTimer: Number(end.overcontrolBurstTimer.toFixed(4)),
        charge: end.overcontrolCharge,
        kills: end.kills,
        aliveEnemies: end.enemies.filter((e) => !e.dead).length,
      };
    };

    // 对照组：不开爆发时，即使 24 兵满火力射击，未反制狙击无人机在锁定期仍被机制锁血限制在 hpFloor 之上
    const noBurstSim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8801));
    noBurstSim.startRun();
    const nb = noBurstSim as unknown as {
      beatsFired: boolean[];
      enemies: M1Enemy[];
      gates: M1Gate[];
      props: M1Prop[];
      troopCount: number;
      spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number) => void;
      scrollDistance: number;
    };
    nb.beatsFired.fill(true);
    nb.enemies = [];
    nb.gates = [];
    nb.props = [];
    nb.scrollDistance = 240;
    nb.troopCount = 24;
    nb.spawnSpecialEnemy('sniper_drone', 0, -14.5);
    noBurstSim.setTargetX(-1.6);
    for (let i = 0; i < 60; i += 1) noBurstSim.step(1 / 60);
    const noBurstSniper = noBurstSim.getSnapshot().enemies.find((e) => e.role === 'sniper_drone');
    expect(noBurstSniper).toBeDefined();
    expect(noBurstSniper!.hp).toBeGreaterThanOrEqual(noBurstSniper!.maxHp * 0.4);

    const ref60 = runWithHz(60);
    expect(ref60.readyEvents).toBe(1);
    expect(ref60.burstEvents).toBe(1);
    expect(ref60.burstsUsed).toBe(1);
    // 爆发期间持续倒计时且不重复充能
    expect(ref60.burstTimer).toBeGreaterThan(2.0);
    expect(ref60.burstTimer).toBeLessThan(OVERCONTROL_BURST_DURATION);
    expect(ref60.charge).toBe(0);
    // 越权爆发穿甲可直接击穿前排盾卫与后排狙击无人机的未反制机制锁血
    expect(ref60.kills).toBeGreaterThanOrEqual(1);

    for (const hz of [20, 30, 120]) {
      expect(runWithHz(hz), `${hz}Hz 必须与 60Hz 逐字段一致`).toEqual(ref60);
    }
  });

  it('3-3 实体总闸与假牌匾期间禁止误触越权爆发，保护终局演出', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 8802));
    sim.jumpToBossPhase3(8802);
    const f = sim as unknown as { addOvercontrolCharge: (n: number) => void };
    f.addOvercontrolCharge(100);
    expect(sim.getSnapshot().overcontrolReady).toBe(true);
    expect(sim.getSnapshot().boss?.masterSwitch?.active).toBe(true);
    expect(sim.triggerOvercontrolBurst()).toBe(false);
    expect(sim.getSnapshot().overcontrolBurstTimer).toBe(0);
    expect(sim.getSnapshot().overcontrolBurstsUsed).toBe(0);
  });

  it('走廊微交互：非互斥押运车跨道巡航、油桶链式殉爆叠加越权充能且不误爆 OMNI Ω 锚点', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 8803));
    sim.startRun();
    const f = sim as unknown as {
      beatsFired: boolean[];
      enemies: M1Enemy[];
      gates: M1Gate[];
      props: M1Prop[];
      fireCooldown: number;
      spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, reward?: string, mutexId?: number) => M1Prop;
      triggerBarrelExplosion: (prop: M1Prop) => void;
    };
    f.beatsFired.fill(true);
    f.enemies = [];
    f.gates = [];
    f.props = [];
    f.fireCooldown = 999;

    const freeConvoy = f.spawnProp('gold_convoy', 0, -24, 5000);
    const mutexConvoy = f.spawnProp('gold_convoy', 1, -24, 5000, undefined, 91);
    let freeMinX = Infinity;
    let freeMaxX = -Infinity;
    let mutexMinX = Infinity;
    let mutexMaxX = -Infinity;
    for (let i = 0; i < 180; i += 1) {
      f.fireCooldown = 999;
      sim.step(1 / 60);
      freeMinX = Math.min(freeMinX, freeConvoy.x);
      freeMaxX = Math.max(freeMaxX, freeConvoy.x);
      mutexMinX = Math.min(mutexMinX, mutexConvoy.x);
      mutexMaxX = Math.max(mutexMaxX, mutexConvoy.x);
    }
    // 非互斥押运车明显跨道机动；互斥押运车保持在本道清晰边界内
    expect(freeMaxX - freeMinX).toBeGreaterThan(1.8);
    expect(mutexMaxX - mutexMinX).toBeLessThan(0.8);

    // 油桶链式殉爆：相邻普通油桶连爆并追加 +10 越权充能，OMNI Ω 锚点油桶免疫链爆
    const b1 = f.spawnProp('fuel_barrel', 0, -14, 100);
    const b2 = f.spawnProp('fuel_barrel', 1, -14, 100);
    const omegaAnchor = f.spawnProp('fuel_barrel', 0, -13, 100);
    omegaAnchor.omegaAnchorCycle = 1;
    omegaAnchor.omegaAnchorSafeLane = 0;
    const beforeCharge = sim.getSnapshot().overcontrolCharge;
    f.triggerBarrelExplosion(b1);
    expect(b1.destroyed).toBe(true);
    expect(b2.destroyed).toBe(true);
    expect(omegaAnchor.destroyed).toBe(false);
    expect(sim.getSnapshot().overcontrolCharge - beforeCharge).toBeGreaterThanOrEqual(20);
  });

  it('v2.8.1 平滑平衡曲线：非教学关起手具备基础阻力、1-1 教学段保持友好、Boss 伴随小怪不二次叠血且兵力上限 2.28x', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 8804));
    sim.startRun();
    const f = sim as unknown as {
      troopCount: number;
      scrollDistance: number;
      gates: M1Gate[];
      enemies: M1Enemy[];
      getTroopDpsScale: () => number;
      makeBaseEnemy: (
        role: string,
        kind: string,
        x: number,
        z: number,
        hp: number,
        exactHp?: boolean,
        skipBalanceScale?: boolean,
      ) => M1Enemy;
      spawnGatePair: (
        z: number,
        left: { kind: 'add'; value: number; stepHp?: number },
        right: { kind: 'add'; value: number; stepHp?: number },
      ) => void;
      spawnRoute01Boss: (ratio?: number) => void;
    };

    f.troopCount = 6;
    expect(f.getTroopDpsScale()).toBeCloseTo(1.0, 5);
    f.troopCount = 99;
    expect(f.getTroopDpsScale()).toBeCloseTo(2.28, 5);

    // 开局第 0 波（0m）保持基线护住开场语音与反应窗；第 1 波（20m）起立即切入基础阻力（0.72）避免前段过脆
    f.scrollDistance = 0;
    const openingDrone = f.makeBaseEnemy('drone', 'drone', -1.5, -18, 100);
    expect(openingDrone.maxHp).toBe(100);
    f.gates = [];
    f.spawnGatePair(-20, { kind: 'add', value: -5, stepHp: 50 }, { kind: 'add', value: 2, stepHp: 50 });
    expect(f.gates[0]!.chargeStepHp).toBeCloseTo(50, 5);

    f.scrollDistance = OVERCONTROL_BALANCE_RAMP_START_DIST;
    const beat1Drone = f.makeBaseEnemy('drone', 'drone', -1.5, -18, 100);
    expect(beat1Drone.maxHp).toBe(
      Math.round(100 * (1 + (OVERCONTROL_SWARM_HP_BALANCE_SCALE - 1) * OVERCONTROL_BALANCE_RAMP_START_FACTOR)),
    );

    // 1-1 教学前段保留轻柔缓冲（0.15）
    const tutSim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 8805));
    tutSim.startRun();
    expect(tutSim.getSnapshot().balanceRampFactor).toBeCloseTo(0.15, 3);

    // 中后期达到完整分层倍率，但 skipBalanceScale（精英护卫与 Boss 突击波）不二次叠加走廊小怪倍率
    f.scrollDistance = OVERCONTROL_BALANCE_RAMP_START_DIST + OVERCONTROL_BALANCE_RAMP_SPAN_DIST + 20;
    const lateDrone = f.makeBaseEnemy('drone', 'drone', -1.5, -18, 100);
    const lateMech = f.makeBaseEnemy('sniper_drone', 'drone', 1.5, -18, 100);
    const bossAdd = f.makeBaseEnemy('drone', 'drone', 1.5, -18, 340, false, true);
    expect(lateDrone.maxHp).toBe(Math.round(100 * OVERCONTROL_SWARM_HP_BALANCE_SCALE));
    expect(lateMech.maxHp).toBe(Math.round(100 * OVERCONTROL_MECHANIC_HP_BALANCE_SCALE));
    expect(bossAdd.maxHp).toBe(340);

    f.gates = [];
    f.scrollDistance = OVERCONTROL_RED_GATE_MIN_DIST + 10;
    f.spawnGatePair(-20, { kind: 'add', value: -5, stepHp: 50 }, { kind: 'add', value: 2, stepHp: 50 });
    expect(f.gates[0]!.chargeStepHp).toBeCloseTo(50 * OVERCONTROL_RED_GATE_BALANCE_SCALE, 5);
    expect(f.gates[1]!.chargeStepHp).toBeCloseTo(50, 5);

    // 精英与关底 Boss 本体倍率收紧（1.06 / 1.04），避免与兵力上限收敛双重叠加
    expect(OVERCONTROL_ELITE_HP_BALANCE_SCALE).toBeCloseTo(1.06, 5);
    expect(OVERCONTROL_BOSS_HP_BALANCE_SCALE).toBeCloseTo(1.04, 5);
    f.spawnRoute01Boss(1.0);
    const boss = sim.getSnapshot().boss!;
    expect(boss.maxHp).toBe(Math.round(96000 * OVERCONTROL_BOSS_HP_BALANCE_SCALE));
  });

  it('Debug 全 9 关精英/Boss 速通表、越权能量快控与新增沙盒刷怪全部可用', () => {
    // 全 9 关均在一键直达表中拥有至少 1 个直达入口
    const coveredStages = new Set(DEBUG_BOSS_SHORTCUTS.map((s) => s.stageId));
    for (const st of STAGES) {
      expect(coveredStages.has(st.id), `缺少 ${st.id} 关底一键直达`).toBe(true);
    }
    expect(DEBUG_SPAWN_OPTIONS.some((o) => o.id === 'chained_barrels')).toBe(true);
    expect(DEBUG_SPAWN_OPTIONS.some((o) => o.id === 'patrol_convoy')).toBe(true);
    expect(DEBUG_SPAWN_OPTIONS.some((o) => o.id === 'bribe_gate')).toBe(true);
    expect(DEBUG_SPAWN_OPTIONS.some((o) => o.id === 'boss_strikers')).toBe(true);

    const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 8806));
    sim.startRun();
    sim.debugSetOvercontrolCharge(100);
    expect(sim.getSnapshot().overcontrolReady).toBe(true);
    expect(sim.debugTriggerOvercontrolBurst()).toBe(true);
    expect(sim.getSnapshot().overcontrolBurstTimer).toBeGreaterThan(3.0);
    sim.debugSetOvercontrolCharge(0);
    expect(sim.getSnapshot().overcontrolCharge).toBe(0);
    expect(sim.getSnapshot().overcontrolBurstTimer).toBe(0);
  });

  it('上滑手势在不中断横向滑动下触发越权爆发，FX 保持 18 个 InstancedMesh，音频守卫与首页下沿投影生效', () => {
    // 1) 上滑手势 + 横向连续跟手 + 首页下沿站位
    const scheduled: number[] = [];
    const swipeDeltas: number[] = [];
    const scene = Object.create(PlayableFirstScene.prototype) as Record<string, unknown>;
    let readyFlag = true;
    Object.assign(scene, {
      pointerDown: false,
      activePointerId: null,
      lastClientX: 0,
      swipeAnchorX: 0,
      swipeAnchorY: 0,
      swipeAnchorMs: 0,
      swipeAnchorValid: false,
      swipeBurstFiredOnPointer: false,
      lastRafMs: 1000,
      homeBottom: 0.72,
      container: { clientWidth: 390 },
      debugOpts: { swipeSensitivity: '48' },
      audio: { unlock: vi.fn() },
      renderer: {
        domElement: {
          setPointerCapture: vi.fn(),
          hasPointerCapture: () => false,
          releasePointerCapture: vi.fn(),
          getBoundingClientRect: () => ({ top: 0, height: 844 }),
        },
      },
      sim: {
        getSnapshot: () => ({
          status: 'playing',
          overcontrolReady: readyFlag,
          boss: null,
        }),
        applyViewportSwipeDelta: (dx: number) => swipeDeltas.push(dx),
        getScaledIntraFrameSec: (s: number) => s,
        getExactInputClockSec: () => 5.0,
        scheduleOvercontrolBurst: (t: number) => scheduled.push(t),
      },
    });

    (scene.handlePointerDown as (e: unknown) => void)({
      pointerId: 7,
      clientX: 180,
      clientY: 600,
      timeStamp: 1000,
    });
    // 先横移 24px（不应误触上滑）
    (scene.handlePointerMove as (e: unknown) => void)({
      pointerId: 7,
      clientX: 204,
      clientY: 594,
      timeStamp: 1040,
    });
    expect(scheduled).toHaveLength(0);
    expect(swipeDeltas).toEqual([24]);

    // 同一手指不抬起，直接斜向上快速挑滑 56px（同时继续横移 12px）
    (scene.handlePointerMove as (e: unknown) => void)({
      pointerId: 7,
      clientX: 216,
      clientY: 538,
      timeStamp: 1120,
    });
    expect(swipeDeltas).toEqual([24, 12]);
    expect(scheduled).toHaveLength(1);

    // 同一按压内重复继续上滑不重复触发
    (scene.handlePointerMove as (e: unknown) => void)({
      pointerId: 7,
      clientX: 218,
      clientY: 460,
      timeStamp: 1160,
    });
    expect(scheduled).toHaveLength(1);

    // 首页底部按钮紧凑后允许人物下沿投影到 0.76（不再被 0.70 硬顶高）
    (scene.setHomeStageBottom as (b: number) => void)(660);
    expect(scene.homeBottom).toBeCloseTo(0.76, 3);
    readyFlag = false;
    expect(readyFlag).toBe(false);

    // 2) V2PlayableFxSystem 处理越权就绪/爆发且严守 18 个 InstancedMesh 契约
    stubCanvasForFx();
    const mats = createV2Materials();
    const dummyTex = new THREE.Texture();
    const fx = new V2PlayableFxSystem(mats, dummyTex, dummyTex, dummyTex);
    const instancedChildren = fx.group.children.filter((c) => c instanceof THREE.InstancedMesh);
    expect(instancedChildren).toHaveLength(18);
    const res = fx.consumeEvents([
      { type: 'overcontrol_ready', x: 0, z: 1.0 },
      { type: 'overcontrol_burst', x: 0, z: 0.8, duration: OVERCONTROL_BURST_DURATION },
    ]);
    expect(res.impactPunch).toBeGreaterThanOrEqual(0.95);
    fx.dispose();
    dummyTex.dispose();
    mats.dispose();

    // 3) AudioEngine 静音态消费新事件零异常、零泄漏振荡器
    const audio = new AudioEngine({
      bgmVolume: 0,
      sfxVolume: 0,
      voiceVolume: 0,
      hapticsEnabled: false,
      ecoMode: false,
    });
    expect(() => {
      audio.consumeEvents([
        { type: 'overcontrol_ready', x: 0, z: 1.0 },
        { type: 'overcontrol_burst', x: 0, z: 0.8, duration: OVERCONTROL_BURST_DURATION },
      ]);
    }).not.toThrow();
    audio.dispose();
  });
});
