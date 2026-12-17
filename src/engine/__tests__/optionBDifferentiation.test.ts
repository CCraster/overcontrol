import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultRunConfig, type StageId } from '../../content/campaign';
import type { WeaponId } from '../../content/types';
import { M1CoreSimulation, type M1BossState, type M1Projectile, type M1Prop } from '../m1Prototype';
import { eliteHitMultiplier, getEliteAttackBounds, type EliteAttackKind } from '../encounters/elites';
import { hitOmni, offerPlaque, openSwitch } from '../encounters/omni99';
import type { Arena } from '../encounters/arena';
import type { SimEvent } from '../types';
import { createAdaptiveShieldMaterial, createTacticalWarningMaterial } from '../../v2/v2Shaders';
import { createV2ActEncountersRig } from '../../v2/v2ActEncountersRig';
import { createV2Materials } from '../../v2/v2Models';
import { loadHd2dSpritePack } from '../../v2/v2Hd2d';
import { V2PlayableFxSystem } from '../../v2/v2PlayableFx';
import {
  computeMissileTailWorldPos,
  computeProjectileVisualPose,
  createWeaponProjectileGeometries,
  getWeaponMuzzleSpec,
} from '../../v2/weaponVisuals';
import type { ProjectileVisualKind } from '../combatFeedback';

interface InternalSim {
  boss: M1BossState | null;
  enemies: Array<{ id: number; x: number; z: number; dead: boolean; stunTimer: number }>;
  props: M1Prop[];
  projectiles: M1Projectile[];
  arena: Arena;
  playerX: number;
  targetX: number;
  fireCooldown: number;
  weaponId: WeaponId;
  nextId: number;
  spawnRoute01Boss: () => void;
}

function setupEncounter(stageId: StageId, seed = 205001) {
  const sim = new M1CoreSimulation(createDefaultRunConfig(stageId, 'engineers', seed));
  sim.startRun();
  const f = sim as unknown as InternalSim;
  f.spawnRoute01Boss();
  const boss = f.boss!;
  boss.phase = 1;
  boss.entryProgress = 1;
  boss.z = -12.6;
  boss.attackTimer = 0.75;
  f.enemies = [];
  f.props = [];
  f.projectiles = [];
  f.fireCooldown = 999; // 冻结自动开火，专注观测招式与指定射弹
  const step = (ticks = 1): SimEvent[] => {
    const out: SimEvent[] = [];
    for (let i = 0; i < ticks; i += 1) {
      out.push(...sim.step(1 / 60).events);
    }
    return out;
  };
  return { sim, f, boss, step };
}

describe('方案 B：六只精英跨半血双招式轮换与反制契约', () => {
  it.each([
    ['1-1', 'shield_bash', 'converged_slam'],
    ['1-2', 'container_crush', 'barrel_crush'],
    ['2-1', 'pylon_lead', 'breaker_lead'],
    ['2-2', 'brood_line', 'brood_stagger'],
    ['3-1', 'instant_decoy', 'refract_ambush'],
    ['3-2', 'predict_lock', 'live_lock'],
  ] as const)('%s 按 A -> B -> A 连续轮换，跨半血不断拍且保持原判定边界', (stageId, moveA, moveB) => {
    const { sim, f, boss, step } = setupEncounter(stageId);
    sim.setDebugGodMode(true);
    f.playerX = f.targetX = -1.76;

    // 第 1 招（P1）：必为 Move A
    step(46);
    expect(boss.eliteState?.attackKind).toBe(moveA);
    expect(boss.eliteState?.lockedLane).not.toBeNull();
    const bounds = getEliteAttackBounds(boss.eliteState!);
    expect(bounds.minX).toBeCloseTo(-3.52, 2);
    expect(bounds.maxX).toBeCloseTo(0.2, 2);

    // 眩晕暂停预警但不重置招式身份，眩晕结束后恢复同一招式
    const beforeStunProgress = boss.eliteState!.telegraphProgress!;
    boss.stunTimer = 0.25;
    step(10);
    expect(boss.eliteState?.attackKind).toBe(moveA);
    expect(boss.eliteState?.telegraphProgress).toBeCloseTo(beforeStunProgress, 5);
    boss.stunTimer = 0;

    // 跨半血切入 P2 并自然跑完第 1 招，等待第 2 招触发
    boss.hp = boss.maxHp * 0.45;
    let sawB = false;
    for (let i = 0; i < 420; i += 1) {
      // 玩家在安全侧避免战败
      if (boss.eliteState?.lockedLane != null) {
        f.playerX = f.targetX = boss.eliteState.lockedLane === 0 ? 1.76 : -1.76;
      }
      step(1);
      if (boss.eliteState?.attackKind === moveB) {
        sawB = true;
        break;
      }
    }
    expect(boss.phase).toBe(2);
    expect(sawB).toBe(true);

    // 继续推进至第 3 招：回到 Move A
    let sawAAgain = false;
    for (let i = 0; i < 420; i += 1) {
      if (boss.eliteState?.lockedLane != null) {
        f.playerX = f.targetX = boss.eliteState.lockedLane === 0 ? 1.76 : -1.76;
      }
      step(1);
      if (boss.p1Attacks + boss.p2Attacks >= 3 && boss.eliteState?.attackKind === moveA) {
        sawAAgain = true;
        break;
      }
    }
    expect(sawAAgain).toBe(true);
  });

  it('2-1 电弧清道夫 A/B 招式反转电容柱与断路器纵向顺序，且两招均可通过击破反制物实际破盾', () => {
    const { f, boss, step } = setupEncounter('2-1');
    f.playerX = f.targetX = -1.76;
    step(46);
    expect(boss.eliteState?.attackKind).toBe('pylon_lead');
    const pylonA = f.props.find((p) => !p.destroyed && p.kind === 'surge_pylon')!;
    const breakerA = f.props.find((p) => !p.destroyed && p.kind === 'breaker_switch')!;
    // Move A：电容柱在前（z=-16），断路器在后（z=-19）
    expect(pylonA.z).toBeGreaterThan(breakerA.z);
    // 实测 Move A 击破断路器破盾
    f.projectiles.push({
      id: 7101,
      x: breakerA.x,
      y: 1,
      z: breakerA.z + 0.4,
      vx: 0,
      vz: -46,
      damage: 400,
      pierceLeft: 0,
      kind: 'cyan',
      visualKind: 'rivet',
      weaponId: 'rivet_rifle',
      source: 'player',
      life: 0.5,
      hitIds: [],
    } as unknown as M1Projectile);
    const evsA = step(2);
    expect(evsA.some((e) => e.type === 'boss_shield_broken')).toBe(true);
    expect(boss.eliteState?.weakpointExposed).toBe(true);

    // 清空当前障碍并快进到 Move B，验证纵深反转且充满电容柱实际破盾
    f.props = [];
    f.projectiles = [];
    boss.stunTimer = 0;
    boss.eliteState!.weakpointExposed = false;
    boss.eliteState!.telegraphProgress = undefined;
    boss.eliteState!.lockedLane = null;
    boss.attackTimer = 0.01;
    step(2);
    expect(boss.eliteState?.attackKind).toBe('breaker_lead');
    const pylonB = f.props.find((p) => !p.destroyed && p.kind === 'surge_pylon')!;
    const breakerB = f.props.find((p) => !p.destroyed && p.kind === 'breaker_switch')!;
    // Move B：断路器锁死在防挂机安全纵深（z≈-19，回退到 -15 会直接报错），电容柱后置至 z≈-23
    expect(breakerB.z).toBeLessThanOrEqual(-18.5);
    expect(breakerB.z).toBeGreaterThanOrEqual(-19.5);
    expect(pylonB.z).toBeLessThanOrEqual(-22);
    expect(breakerB.z).toBeGreaterThan(pylonB.z);
    // 实测 Move B 在真实生成纵深（不改 pylonB.z）用电弧枪充满电容柱：发出带 arc_coil visualKind 的 hit_enemy 且破盾
    f.projectiles.push({
      id: 7102,
      x: pylonB.x,
      y: 1,
      z: pylonB.z + 0.4,
      vx: 0,
      vz: -46,
      damage: 400,
      pierceLeft: 0,
      kind: 'cyan',
      visualKind: 'arc_coil',
      weaponId: 'arc_coil',
      source: 'player',
      life: 0.5,
      hitIds: [],
    } as unknown as M1Projectile);
    const evsB = step(2);
    expect(evsB.some((e) => e.type === 'hit_enemy' && e.visualKind === 'arc_coil')).toBe(true);
    expect(evsB.some((e) => e.type === 'boss_shield_broken')).toBe(true);
    expect(boss.eliteState?.weakpointExposed).toBe(true);
  });

  it('2-2 蜘蛛母体 B 招式改为前后错位两波（2+4 共 6 只），且 guardedLane 离道前持续生效', () => {
    const { f, boss, step } = setupEncounter('2-2');
    f.playerX = f.targetX = -1.76;
    step(46);
    expect(boss.eliteState?.attackKind).toBe('brood_line');
    expect(f.enemies).toHaveLength(6);

    // 快进至 Move B
    f.enemies = [];
    boss.eliteState!.telegraphProgress = undefined;
    boss.eliteState!.lockedLane = null;
    boss.attackTimer = 0.01;
    step(2);
    expect(boss.eliteState?.attackKind).toBe('brood_stagger');
    expect(f.enemies).toHaveLength(6);
    const zs = f.enemies.map((e) => e.z).sort((a, b) => b - a);
    // 前锋 2 只在 ~ -14.2，后继 4 只在 <= -20.6，存在明显纵深间隔
    expect(zs[1]! - zs[2]!).toBeGreaterThan(4.5);

    // 即使母体眩晕，玩家仍在危险道时 guardedLane 不解除，滑出危险道才解除
    boss.stunTimer = 1.5;
    step(5);
    expect(boss.eliteState?.guardedLane).toBe(0);
    f.playerX = f.targetX = 1.76;
    step(2);
    expect(boss.eliteState?.guardedLane).toBeUndefined();
  });

  it('3-1 折射伏击精确在 45% 阈值相邻帧生成假身，折射前段屏蔽同侧挂机输出，且跨半血苏念接力至多触发一次', () => {
    const { sim, f, boss, step } = setupEncounter('3-1');
    sim.setDebugGodMode(true);
    f.playerX = f.targetX = -1.76;
    // 第 1 招（P1）为 Move A（instant_decoy），直接消耗一次攻击计数
    step(46);
    expect(boss.eliteState?.attackKind).toBe('instant_decoy');
    expect(boss.eliteState?.decoySide).toBe(0);

    // 进入 P2 后第 2 招为 Move B（refract_ambush），预警起手阶段尚未生成假身但折射棱镜已挡住锁定侧直击
    boss.hp = boss.maxHp * 0.45;
    boss.eliteState!.telegraphProgress = undefined;
    boss.eliteState!.lockedLane = null;
    boss.eliteState!.decoySide = undefined;
    f.props = [];
    boss.attackTimer = 0.01;

    const eventsStart = step(2);
    expect(boss.phase).toBe(2);
    expect(boss.eliteState?.attackKind).toBe('refract_ambush');
    expect(boss.eliteState?.decoySide).toBeUndefined();
    expect(boss.eliteState?.pendingDecoySide).toBe(0);
    expect(eventsStart.some((e) => e.type === 'ally_relay' && e.ally === 'sunian')).toBe(false);
    // 折射前段：同侧直击归零，从锁定侧跨道射向对侧的散弹按 0.15x 衰减，主动换边后的真身侧命中保持 1.45x
    expect(eliteHitMultiplier(boss, { x: -1.76, originX: -1.76, kind: 'cyan' } as M1Projectile, f.props)).toBe(0);
    expect(eliteHitMultiplier(boss, { x: 1.76, originX: -1.76, kind: 'cyan' } as M1Projectile, f.props)).toBeCloseTo(0.15);
    expect(eliteHitMultiplier(boss, { x: 1.76, originX: 1.76, kind: 'cyan' } as M1Projectile, f.props)).toBeCloseTo(1.45);

    // 逐帧逼近 0.45 阈值：前一帧无假身，跨过 0.45 当帧立即生成假身并触发唯一一次苏念接力
    let sunianCount = 0;
    let sawBefore45 = false;
    let sawCross45 = false;
    for (let i = 0; i < 60; i += 1) {
      const prevP = boss.eliteState?.telegraphProgress ?? 0;
      const hadDecoyBefore = boss.eliteState?.decoySide !== undefined;
      const evs = step(1);
      const nextP = boss.eliteState?.telegraphProgress ?? 0;
      const relaysNow = evs.filter((e) => e.type === 'ally_relay' && e.ally === 'sunian').length;
      sunianCount += relaysNow;
      if (nextP < 0.45) {
        sawBefore45 = true;
        expect(boss.eliteState?.decoySide).toBeUndefined();
      } else if (prevP < 0.45 && nextP >= 0.45) {
        sawCross45 = true;
        expect(hadDecoyBefore).toBe(false);
        expect(relaysNow).toBe(1);
        break;
      }
    }
    expect(sawBefore45).toBe(true);
    expect(sawCross45).toBe(true);
    expect(sunianCount).toBe(1);

    // 强制推进过第 3 招（Move A）再进入第 4 招（第二次 Move B：refract_ambush），完整跑到假身生成仍不得二次触发苏念
    boss.stunTimer = 0;
    boss.eliteState!.telegraphProgress = undefined;
    boss.eliteState!.lockedLane = null;
    boss.attackTimer = 0.01;
    step(2);
    expect(boss.eliteState?.attackKind).toBe('instant_decoy');
    boss.eliteState!.telegraphProgress = undefined;
    boss.eliteState!.lockedLane = null;
    boss.attackTimer = 0.01;
    step(2);
    expect(boss.eliteState?.attackKind).toBe('refract_ambush');
    let materializedSecond = false;
    for (let i = 0; i < 65; i += 1) {
      const evs = step(1);
      sunianCount += evs.filter((e) => e.type === 'ally_relay' && e.ally === 'sunian').length;
      if (boss.eliteState?.decoySide !== undefined) materializedSecond = true;
    }
    expect(materializedSecond).toBe(true);
    expect(sunianCount).toBe(1);
  });

  it('1-1 双盾队长 B 招式合盾转向锁定侧，结束后开放胸口 2x 弱点', () => {
    const { f, boss, step } = setupEncounter('1-1');
    f.playerX = f.targetX = -1.76;
    step(46);
    expect(boss.eliteState?.attackKind).toBe('shield_bash');
    boss.eliteState!.telegraphProgress = undefined;
    boss.eliteState!.lockedLane = null;
    boss.attackTimer = 0.01;
    step(2);
    expect(boss.eliteState?.attackKind).toBe('converged_slam');
    // 玩家在左道（lane=0），合盾冲击将盾面压向右/左锁定侧（shieldLane=-1）
    expect(boss.shieldLane).toBe(-1);
    expect(boss.shieldVisualX).toBeLessThan(-1);
    f.playerX = f.targetX = 1.76;
    step(80);
    expect(boss.eliteState?.weakpointExposed).toBe(true);
    const chestShot = { x: 0, kind: 'cyan' } as M1Projectile;
    expect(eliteHitMultiplier(boss, chestShot, f.props)).toBe(2);
  });
});

describe('方案 B：OMNI-99 P2 数据环独立收束与零轨道炮污染', () => {
  it('蓄力中破环不断进度，实发仅产生 omni_ring_burst 且不发 rail_fire，总闸即时撤销余辉', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 205009));
    sim.jumpToDebugPhase('omni_rings');
    const f = sim as unknown as InternalSim;
    const boss = f.boss!;
    f.fireCooldown = 999;
    f.playerX = f.targetX = -1.76;

    // 等待进入数据环蓄力（Debug 入口 0.8s）
    for (let i = 0; i < 60 && boss.ringAttack?.phase !== 'charging'; i += 1) {
      sim.step(1 / 60);
    }
    expect(boss.ringAttack?.phase).toBe('charging');
    expect(boss.ringAttack?.lane).toBe(0);
    // 公开快照单向派生旧只读字段供既有战术模拟兼容
    const snapCharging = sim.getSnapshot();
    expect(snapCharging.boss?.railTelegraphLane).toBe(0);
    expect(snapCharging.boss?.railTelegraphProgress).toBeGreaterThanOrEqual(0);

    // 推进至蓄力中段并人为击碎第一枚与第二枚数据环，验证 ringAttack 进度不断
    for (let i = 0; i < 30; i += 1) sim.step(1 / 60);
    const midProgress = boss.ringAttack!.progress;
    expect(midProgress).toBeGreaterThan(0.35);
    boss.dataRings![0]!.broken = true;
    boss.dataRings![1]!.broken = true;
    sim.step(1 / 60);
    expect(boss.ringAttack?.phase).toBe('charging');
    expect(boss.ringAttack!.progress).toBeGreaterThan(midProgress);

    // 切到安全侧，等待实发：仅发一次 omni_ring_burst，绝不发 rail_fire
    f.playerX = f.targetX = 1.76;
    const burstEvents: SimEvent[] = [];
    for (let i = 0; i < 60; i += 1) {
      const evs = sim.step(1 / 60).events;
      burstEvents.push(...evs);
      if (evs.some((e) => e.type === 'omni_ring_burst')) break;
    }
    expect(burstEvents.filter((e) => e.type === 'omni_ring_burst')).toEqual([{ type: 'omni_ring_burst', lane: 0 }]);
    expect(burstEvents.some((e) => e.type === 'rail_fire')).toBe(false);
    expect(sim.getSnapshot().bossRailFires).toBe(0);
    expect(boss.ringAttack?.phase).toBe('burst');
    expect(boss.ringAttack?.burstFlash).toBeGreaterThan(0);

    // 打开实体总闸：立即撤销 ringAttack 与余辉
    openSwitch(boss, f.playerX, f.arena);
    expect(boss.ringAttack).toBeUndefined();
    expect(sim.getSnapshot().boss?.railTelegraphLane).toBeNull();
  });

  it('OMNI 牌匾无效弹丸不发 hit_enemy，有效命中牌匾与数据环均携带弹丸 visualKind', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 205010));
    sim.startRun();
    const f = sim as unknown as InternalSim;
    f.spawnRoute01Boss();
    const boss = f.boss!;
    boss.phase = 2;
    boss.z = -12.6;
    offerPlaque(boss, 0, f.arena);
    const plaque = boss.metaPlaque!;
    const emitted: SimEvent[] = [];
    const origEmit = f.arena.api.emit;
    f.arena.api.emit = (ev) => {
      emitted.push(ev);
      origEmit(ev);
    };

    // 未解锁封印前射击无效：绝不发出 hit_enemy
    const invalidProj = {
      x: plaque.sealX,
      z: boss.z,
      source: 'player',
      weaponId: 'sonic_cannon',
      visualKind: 'sonic_cannon',
      kind: 'wave',
      firedTick: 10,
    } as M1Projectile;
    hitOmni(boss, invalidProj, 500, f.arena);
    expect(emitted.filter((e) => e.type === 'hit_enemy')).toHaveLength(0);

    // 解锁后有效直射牌匾 -> 发出带 visualKind='arc_coil' 的 hit_enemy
    plaque.swipeUnlocked = true;
    plaque.unlockTick = 5;
    const validPlaqueProj = {
      x: plaque.sealX,
      z: boss.z,
      source: 'player',
      weaponId: 'arc_coil',
      visualKind: 'arc_coil',
      kind: 'cyan',
      firedTick: 10,
    } as M1Projectile;
    hitOmni(boss, validPlaqueProj, 4000, f.arena);
    const plaqueHits = emitted.filter((e): e is Extract<SimEvent, { type: 'hit_enemy' }> => e.type === 'hit_enemy');
    expect(plaqueHits).toHaveLength(1);
    expect(plaqueHits[0]!.visualKind).toBe('arc_coil');
    expect(plaque.shattered).toBe(true);

    // 数据环命中 -> 发出带 visualKind='breach_shotgun' 的 hit_enemy
    const ringProj = {
      x: boss.dataRings![0]!.weakNodeX,
      z: boss.z,
      source: 'player',
      weaponId: 'breach_shotgun',
      visualKind: 'breach_shotgun',
      kind: 'flak',
    } as M1Projectile;
    hitOmni(boss, ringProj, 600, f.arena);
    const ringHits = emitted.filter((e): e is Extract<SimEvent, { type: 'hit_enemy' }> => e.type === 'hit_enemy');
    expect(ringHits).toHaveLength(2);
    expect(ringHits[1]!.visualKind).toBe('breach_shotgun');
  });
});

describe('方案 B：七武器纯表现差异化、FX 18 网格池契约与预警图案切换', () => {
  const stubRenderDom = () => {
    const ctx = {
      createLinearGradient: () => ({ addColorStop() {} }),
      createRadialGradient: () => ({ addColorStop() {} }),
      fillRect() {},
      strokeRect() {},
      fillText() {},
      strokeText() {},
      roundRect() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      arc() {},
      ellipse() {},
      closePath() {},
      fill() {},
      stroke() {},
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      scale() {},
      quadraticCurveTo() {},
      clearRect() {},
      setLineDash() {},
      measureText: () => ({ width: 20 }),
      getImageData: () => ({ data: new Uint8ClampedArray(16) }),
      putImageData() {},
    };
    const makeCanvas = () => ({ width: 64, height: 64, getContext: () => ctx });
    vi.stubGlobal('document', {
      createElement: () => makeCanvas(),
      createElementNS: () => ({
        addEventListener() {},
        removeEventListener() {},
        set src(_v: string) {},
      }),
    });
    class StubImage {
      naturalWidth = 64;
      naturalHeight = 64;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', StubImage);
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('七武器拥有独立复合几何、差异化姿态与枪口参数，且双持微冲按齐射奇偶严格交替', () => {
    const geos = createWeaponProjectileGeometries();
    const vertexCounts = Object.values(geos).map((g) => g.getAttribute('position').count);
    expect(vertexCounts.every((c) => c > 0)).toBe(true);
    // 7 把武器复合几何各具轮廓（至少 5 种不同顶点规模，避免退化为同一基础方柱）
    expect(new Set(vertexCounts).size).toBeGreaterThanOrEqual(5);
    Object.values(geos).forEach((g) => g.dispose());

    const kinds: ProjectileVisualKind[] = [
      'rivet',
      'dual_pulse',
      'overload_gatling',
      'breach_shotgun',
      'micro_missile',
      'arc_coil',
      'sonic_cannon',
    ];
    const baseProj = {
      id: 4,
      x: 0.5,
      y: 1.0,
      z: -4,
      vx: 0,
      vz: -46,
      life: 0.45,
      kind: 'cyan',
    } as M1Projectile;
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const signatures = new Set<string>();
    for (const vk of kinds) {
      computeProjectileVisualPose(baseProj, vk, 0, pos, quat, scale);
      signatures.add(
        `${pos.x.toFixed(3)},${pos.y.toFixed(3)},${quat.x.toFixed(2)},${quat.z.toFixed(2)},${scale.x.toFixed(2)},${scale.z.toFixed(2)}`,
      );
    }
    expect(signatures.size).toBe(7);

    // 验证双持微冲同一弹丸 ID 在齐射奇偶 0 vs 1 时产生左右对称偏移与交替拉伸
    const posEven = new THREE.Vector3();
    const scaleEven = new THREE.Vector3();
    const posOdd = new THREE.Vector3();
    const scaleOdd = new THREE.Vector3();
    computeProjectileVisualPose(baseProj, 'dual_pulse', 0, posEven, quat, scaleEven);
    computeProjectileVisualPose(baseProj, 'dual_pulse', 1, posOdd, quat, scaleOdd);
    expect(posEven.x - baseProj.x).toBeCloseTo(-(posOdd.x - baseProj.x), 5);
    expect(scaleEven.z).not.toBeCloseTo(scaleOdd.z, 2);

    // 验证双持微冲与微导弹枪口左右交替
    expect(getWeaponMuzzleSpec('dual_pulse', 0).offsetX).toBeLessThan(0);
    expect(getWeaponMuzzleSpec('dual_pulse', 1).offsetX).toBeGreaterThan(0);
    expect(getWeaponMuzzleSpec('micro_missile', 0).offsetX).toBeLessThan(0);
    expect(getWeaponMuzzleSpec('micro_missile', 1).offsetX).toBeGreaterThan(0);
  });

  it('FX 系统严格维持 18 个直接 InstancedMesh 与 11 主弹道池，正确消费 omni_ring_burst', () => {
    stubRenderDom();
    const mats = createV2Materials();
    const dummyTex = new THREE.Texture();
    const fx = new V2PlayableFxSystem(mats, dummyTex, dummyTex, dummyTex);
    const directInstanced = fx.group.children.filter((c) => c instanceof THREE.InstancedMesh);
    expect(directInstanced).toHaveLength(18);

    const res = fx.consumeEvents([
      { type: 'fire', x: 0, weaponId: 'dual_pulse', visualKind: 'dual_pulse' },
      { type: 'hit_enemy', x: 0.4, z: -8, damage: 120, crit: true, visualKind: 'breach_shotgun' },
      { type: 'omni_ring_burst', lane: 1 },
    ]);
    expect(res.impactPunch).toBeGreaterThanOrEqual(0.88);

    const sampleProjectiles = (
      ['rivet', 'dual_pulse', 'arc_coil', 'overload_gatling', 'micro_missile', 'sonic_cannon', 'breach_shotgun'] as const
    ).map((visualKind, idx) => ({
      id: idx + 1,
      x: -2 + idx * 0.6,
      y: 1,
      z: -6 - idx,
      vx: 0,
      vz: -46,
      life: 0.5,
      damage: 100,
      pierceLeft: 0,
      kind: 'cyan',
      visualKind,
      source: 'player',
    })) as unknown as M1Projectile[];
    fx.update(1 / 60, sampleProjectiles, new THREE.Vector3(0, 6.5, 15.2), false);
    const stats = fx.getPoolStats();
    expect(stats.totalDrawPools).toBe(11);
    expect(stats.renderedProjectiles).toBe(7);
    expect(stats.droppedProjectiles).toBe(0);

    fx.reset();
    fx.dispose();
    dummyTex.dispose();
    mats.dispose();
  });

  it('遭遇战组件移除 OmniRail 并为 12 种精英招式与 OMNI 数据环切换独立预警图案', () => {
    stubRenderDom();
    const mats = createV2Materials();
    const hd = loadHd2dSpritePack(4, 'act3');
    const shield = createAdaptiveShieldMaterial();
    const rig = createV2ActEncountersRig(mats, shield, hd);
    expect(rig.group.getObjectByName('OmniRail')).toBeUndefined();

    const warnMesh = rig.group.children.find(
      (c): c is THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> =>
        c instanceof THREE.Mesh && (c.material as THREE.ShaderMaterial)?.name === 'TacticalWarning',
    )!;
    expect(warnMesh).toBeDefined();

    const eliteSim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 205020));
    eliteSim.jumpToDebugPhase('encounter_p2');
    const baseElite = eliteSim.getSnapshot().boss!;
    const allKinds: EliteAttackKind[] = [
      'shield_bash',
      'converged_slam',
      'container_crush',
      'barrel_crush',
      'pylon_lead',
      'breaker_lead',
      'brood_line',
      'brood_stagger',
      'instant_decoy',
      'refract_ambush',
      'predict_lock',
      'live_lock',
    ];
    const seenPatterns = new Set<number>();
    for (const kind of allKinds) {
      rig.syncEncounter(
        {
          ...baseElite,
          eliteState: { ...baseElite.eliteState!, attackKind: kind, lockedLane: 0, telegraphProgress: 0.5 },
        },
        1,
      );
      seenPatterns.add(warnMesh.material.uniforms.uPattern.value as number);
    }
    expect(seenPatterns.size).toBe(12);

    // 验证 OMNI charging 与 burst 切换不同图案（omni_ring vs omni_burst）
    hd.ensureEncounterLoaded('boss_omni99');
    const omniSim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 205021));
    omniSim.jumpToDebugPhase('omni_rings');
    const omniBoss = omniSim.getSnapshot().boss!;
    rig.syncEncounter({ ...omniBoss, ringAttack: { lane: 1, progress: 0.6, phase: 'charging', burstFlash: 0 } }, 2);
    const chargePattern = warnMesh.material.uniforms.uPattern.value as number;
    rig.syncEncounter({ ...omniBoss, ringAttack: { lane: 1, progress: 1, phase: 'burst', burstFlash: 0.85 } }, 2.1);
    const burstPattern = warnMesh.material.uniforms.uPattern.value as number;
    expect(chargePattern).not.toBe(burstPattern);
    expect(seenPatterns.has(chargePattern)).toBe(false);
    expect(seenPatterns.has(burstPattern)).toBe(false);

    const sanityMat = createTacticalWarningMaterial('omni_ring');
    expect(sanityMat.uniforms.uPattern.value).toBe(chargePattern);
    sanityMat.dispose();

    rig.dispose();
    shield.dispose();
    mats.dispose();
    hd.dispose();
  });

  it('全链路命中事件均保留发射时的 visualKind（含场景物件、ROUTE 电容、VOLT 涡轮与换枪飞行弹丸）', () => {
    // 1) 场景物件与 ROUTE-01 P2 电容命中携带发射时 visualKind，换枪不篡改在途弹丸
    const routeSim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 205030));
    routeSim.jumpToBossPhase2(205030);
    const rf = routeSim as unknown as InternalSim;
    rf.fireCooldown = 999;
    rf.projectiles = [
      {
        id: 9001,
        x: -2.2,
        y: 1,
        z: rf.boss!.z + 2.2,
        vx: 0,
        vz: -46,
        damage: 240,
        pierceLeft: 0,
        kind: 'cyan',
        visualKind: 'overload_gatling',
        weaponId: 'overload_gatling',
        source: 'player',
        life: 0.6,
        hitIds: [],
      } as unknown as M1Projectile,
    ];
    // 飞行途中切换武器为 rivet_rifle，旧弹命中仍必须携带 overload_gatling
    rf.weaponId = 'rivet_rifle';
    const routeHits: Array<Extract<SimEvent, { type: 'hit_enemy' }>> = [];
    for (let i = 0; i < 6; i += 1) {
      for (const ev of routeSim.step(1 / 60).events) {
        if (ev.type === 'hit_enemy') routeHits.push(ev);
      }
    }
    expect(routeHits.some((h) => h.visualKind === 'overload_gatling')).toBe(true);

    // 2) VOLT-02 P2 旋转涡轮命中携带 visualKind='arc_coil'
    const voltSim = new M1CoreSimulation(createDefaultRunConfig('2-3', 'engineers', 205031));
    voltSim.jumpToBossPhase2(205031);
    const vf = voltSim as unknown as InternalSim;
    vf.fireCooldown = 999;
    vf.boss!.voltWindow = 'exposed';
    vf.boss!.exposedLane = 0;
    const px = vf.boss!.podLeftX!;
    const pz = vf.boss!.podLeftZ!;
    vf.projectiles = [
      {
        id: 9002,
        x: px,
        y: 1,
        z: pz + 0.5,
        vx: 0,
        vz: -46,
        damage: 260,
        pierceLeft: 0,
        kind: 'cyan',
        visualKind: 'arc_coil',
        weaponId: 'arc_coil',
        source: 'player',
        life: 0.6,
        hitIds: [],
      } as unknown as M1Projectile,
    ];
    const voltHits: Array<Extract<SimEvent, { type: 'hit_enemy' }>> = [];
    for (let i = 0; i < 4; i += 1) {
      for (const ev of voltSim.step(1 / 60).events) {
        if (ev.type === 'hit_enemy') voltHits.push(ev);
      }
    }
    expect(voltHits.some((h) => h.visualKind === 'arc_coil' && h.crit)).toBe(true);

    // 3) 场景物件（container_block）与追踪微导弹溅射命中均携带 visualKind
    const propSim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 205032));
    propSim.startRun();
    const pf = propSim as unknown as InternalSim;
    pf.fireCooldown = 999;
    pf.props = [
      {
        id: 8801,
        kind: 'container_block',
        lane: 0,
        x: -1.76,
        z: -8,
        width: 1.8,
        depth: 2.2,
        hp: 600,
        maxHp: 600,
        hitFlash: 0,
        destroyed: false,
        triggered: false,
      } as M1Prop,
    ];
    pf.projectiles = [
      {
        id: 9003,
        x: -1.76,
        y: 1,
        z: -7.4,
        vx: 0,
        vz: -46,
        damage: 180,
        pierceLeft: 0,
        kind: 'flak',
        visualKind: 'breach_shotgun',
        weaponId: 'breach_shotgun',
        source: 'player',
        life: 0.6,
        hitIds: [],
      } as unknown as M1Projectile,
    ];
    const propHits: Array<Extract<SimEvent, { type: 'hit_enemy' }>> = [];
    for (let i = 0; i < 4; i += 1) {
      for (const ev of propSim.step(1 / 60).events) {
        if (ev.type === 'hit_enemy') propHits.push(ev);
      }
    }
    expect(propHits.some((h) => h.visualKind === 'breach_shotgun')).toBe(true);

    // 微导弹命中主目标并触发 2.6m 溅射：溅射目标的 hit_enemy 也携带 visualKind='micro_missile'
    const splashSim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 205033));
    splashSim.startRun();
    const sf = splashSim as unknown as InternalSim;
    sf.fireCooldown = 999;
    sf.props = [];
    const baseEnemy = sf.enemies[0] ?? {
      id: 8901,
      role: 'drone',
      species: 'drone',
      kind: 'drone',
      x: 0,
      z: -10,
      radius: 0.65,
      hp: 800,
      maxHp: 800,
      speed: 0,
      troopDamage: 1,
      shieldLane: 0,
      shieldTrackTimer: 0,
      shieldLocked: false,
      hitFlash: 0,
      stunTimer: 0,
      dead: false,
      scale: 1,
    };
    sf.enemies = [
      { ...baseEnemy, id: 8901, x: -1.5, z: -10, hp: 800, maxHp: 800, dead: false },
      { ...baseEnemy, id: 8902, x: -0.2, z: -10, hp: 800, maxHp: 800, dead: false },
    ] as unknown as InternalSim['enemies'];
    sf.projectiles = [
      {
        id: 9004,
        x: -1.5,
        y: 1.5,
        z: -9.4,
        vx: 0,
        vz: -38,
        damage: 200,
        pierceLeft: 0,
        kind: 'missile',
        visualKind: 'micro_missile',
        weaponId: 'micro_missiles',
        source: 'player',
        life: 0.8,
        hitIds: [],
      } as unknown as M1Projectile,
    ];
    const splashHits: Array<Extract<SimEvent, { type: 'hit_enemy' }>> = [];
    for (let i = 0; i < 4; i += 1) {
      for (const ev of splashSim.step(1 / 60).events) {
        if (ev.type === 'hit_enemy') splashHits.push(ev);
      }
    }
    expect(splashHits.some((h) => h.enemyId === 8901 && h.visualKind === 'micro_missile')).toBe(true);
    expect(splashHits.some((h) => h.enemyId === 8902 && h.visualKind === 'micro_missile')).toBe(true);
  });

  it('P1-01 回归：双持微冲整轮提前消亡不错位，且 60Hz 与 250ms 渲染帧率下同逻辑步姿态完全一致', () => {
    stubRenderDom();
    const mats = createV2Materials();
    const dummyTex = new THREE.Texture();
    const fx = new V2PlayableFxSystem(mats, dummyTex, dummyTex, dummyTex);
    const cam = new THREE.Vector3(0, 6.5, 15.2);

    // 1) 模拟第 1 轮齐射（volleyParity=0）在首次渲染前全部命中消亡，仅收到 fire 事件、渲染快照中无弹丸；
    //    随后第 2 轮（volleyParity=1）与第 3 轮（volleyParity=0）入场，必须严格按各自只读 volleyParity 渲染绝不错位
    fx.consumeEvents([
      { type: 'fire', x: 0, weaponId: 'dual_pulse', visualKind: 'dual_pulse', volleyParity: 0 },
      { type: 'fire', x: 0, weaponId: 'rivet_rifle', visualKind: 'mech_shell' },
      { type: 'fire', x: 0, weaponId: 'dual_pulse', visualKind: 'dual_pulse', volleyParity: 1 },
    ]);
    const flashes = (fx as unknown as { flashes: Array<{ active: boolean; pos: THREE.Vector3 }> }).flashes;
    const activeFlashes = flashes.filter((f) => f.active);
    // 第二次 dual_pulse（volleyParity=1）枪口必须在右侧（+0.28），绝不被中间插入的 mech_shell 打乱
    expect(activeFlashes.at(-1)!.pos.x).toBeCloseTo(0.28, 2);

    const pVolley1 = {
      id: 19,
      x: -1.5,
      y: 1,
      z: -6,
      vx: 0,
      vz: -46,
      life: 0.6,
      firedTick: 20,
      volleyParity: 1 as const,
      kind: 'cyan',
      visualKind: 'dual_pulse',
      source: 'player',
    } as unknown as M1Projectile;
    const pVolley2 = {
      ...pVolley1,
      id: 23,
      z: -2,
      firedTick: 30,
      volleyParity: 0 as const,
    } as unknown as M1Projectile;
    fx.update(1 / 60, [pVolley1, pVolley2], cam);
    const pulseMesh = (fx as unknown as { pulseBolts: THREE.InstancedMesh }).pulseBolts;
    const m0 = new THREE.Matrix4();
    const m1 = new THREE.Matrix4();
    const pos0 = new THREE.Vector3();
    const pos1 = new THREE.Vector3();
    const qTmp = new THREE.Quaternion();
    const scale0 = new THREE.Vector3();
    const scale1 = new THREE.Vector3();
    pulseMesh.getMatrixAt(0, m0);
    pulseMesh.getMatrixAt(1, m1);
    m0.decompose(pos0, qTmp, scale0);
    m1.decompose(pos1, qTmp, scale1);
    // pVolley1 (id=19 奇, parity=1 => slot=0 => 左侧 -0.075, scale.z=1.18)；pVolley2 (id=23 奇, parity=0 => slot=1 => 右侧 +0.075, scale.z=0.92)
    expect(pos0.x - pVolley1.x).toBeCloseTo(-0.075, 5);
    expect(scale0.z).toBeCloseTo(1.18, 5);
    expect(pos1.x - pVolley2.x).toBeCloseTo(0.075, 5);
    expect(scale1.z).toBeCloseTo(0.92, 5);

    // 2) 真实战斗复现（2-2 / couriers / seed 100001）：比较 60Hz 逐帧渲染 vs 250ms 批量消费在第 165 步存活弹丸姿态完全一致
    const sim60 = new M1CoreSimulation(createDefaultRunConfig('2-2', 'couriers', 100001));
    const sim250 = new M1CoreSimulation(createDefaultRunConfig('2-2', 'couriers', 100001));
    sim60.startRun();
    sim250.startRun();
    const fx60 = new V2PlayableFxSystem(mats, dummyTex, dummyTex, dummyTex);
    const fx250 = new V2PlayableFxSystem(mats, dummyTex, dummyTex, dummyTex);
    let batchEvents: SimEvent[] = [];
    let snap60 = sim60.getSnapshot();
    let snap250 = sim250.getSnapshot();
    for (let t = 1; t <= 165; t += 1) {
      const r60 = sim60.step(1 / 60);
      snap60 = r60.snapshot;
      fx60.consumeEvents(r60.events);
      fx60.update(1 / 60, snap60.projectiles, cam);

      const r250 = sim250.step(1 / 60);
      snap250 = r250.snapshot;
      batchEvents.push(...r250.events);
      if (t % 15 === 0) {
        fx250.consumeEvents(batchEvents);
        fx250.update(15 / 60, snap250.projectiles, cam);
        batchEvents = [];
      }
    }
    const liveDual = snap60.projectiles.filter((p) => p.visualKind === 'dual_pulse');
    expect(liveDual.length).toBeGreaterThan(0);
    expect(liveDual.every((p) => p.volleyParity === 0 || p.volleyParity === 1)).toBe(true);
    const mesh60 = (fx60 as unknown as { pulseBolts: THREE.InstancedMesh }).pulseBolts;
    const mesh250 = (fx250 as unknown as { pulseBolts: THREE.InstancedMesh }).pulseBolts;
    expect(mesh60.count).toBe(liveDual.length);
    expect(mesh250.count).toBe(liveDual.length);
    for (let i = 0; i < liveDual.length; i += 1) {
      mesh60.getMatrixAt(i, m0);
      mesh250.getMatrixAt(i, m1);
      m0.decompose(pos0, qTmp, scale0);
      m1.decompose(pos1, qTmp, scale1);
      expect(pos0.x).toBeCloseTo(pos1.x, 5);
      expect(pos0.z).toBeCloseTo(pos1.z, 5);
      expect(scale0.z).toBeCloseTo(scale1.z, 5);
    }

    fx60.dispose();
    fx250.dispose();
    fx.dispose();
    dummyTex.dispose();
    mats.dispose();
  });

  it.each(['1-1', '1-2', '2-1', '2-2', '3-1', '3-2'] as const)(
    'P1-02 回归：%s 精英在预警中击杀后，liberating 与 victory 阶段所有精英机制网格全部隐藏',
    (stageId) => {
      stubRenderDom();
      const mats = createV2Materials();
      const hd = loadHd2dSpritePack(4, stageId.startsWith('1') ? 'act1' : stageId.startsWith('2') ? 'act2' : 'act3');
      const shield = createAdaptiveShieldMaterial();
      const rig = createV2ActEncountersRig(mats, shield, hd);

      const { sim, boss, step } = setupEncounter(stageId);
      sim.setDebugGodMode(true);
      hd.ensureEncounterLoaded(boss.encounterId);
      // 推进至预警中段
      step(52);
      expect(boss.eliteState?.telegraphProgress).toBeGreaterThan(0);

      // 预警中击杀进入 liberating
      boss.hp = 1;
      (sim as unknown as { triggerBossLiberation: () => void }).triggerBossLiberation();
      const libSnap = sim.getSnapshot();
      expect(libSnap.boss?.phase).toBe('liberating');
      expect(libSnap.boss?.eliteState?.lockedLane).toBeNull();
      expect(libSnap.boss?.eliteState?.telegraphProgress).toBeUndefined();

      rig.syncEncounter(libSnap.boss, 2);
      const visibleWarnOrShield = rig.group.children.filter(
        (c) =>
          c instanceof THREE.Mesh &&
          c.visible &&
          ((c.material as THREE.ShaderMaterial)?.name === 'TacticalWarning' || c.material === shield),
      );
      expect(visibleWarnOrShield).toHaveLength(0);

      // 解放结束进入 victory 后依然零残留
      rig.syncEncounter({ ...libSnap.boss!, active: false, liberationBlend: 1 }, 5);
      const visibleAfterVictory = rig.group.children.filter(
        (c) =>
          c instanceof THREE.Mesh &&
          c.visible &&
          ((c.material as THREE.ShaderMaterial)?.name === 'TacticalWarning' || c.material === shield),
      );
      expect(visibleAfterVictory).toHaveLength(0);

      rig.dispose();
      shield.dispose();
      mats.dispose();
      hd.dispose();
    },
  );

  it('P2-01/02/03/05 回归：OMNI 开闸定向清理脉冲保留破环波纹、Shader 跳过闪白、微导弹抬头俯冲与限频 Map 有界', () => {
    stubRenderDom();
    const mats = createV2Materials();
    const dummyTex = new THREE.Texture();
    const fx = new V2PlayableFxSystem(mats, dummyTex, dummyTex, dummyTex);

    // P2-01：先播末环破环金色冲击波 + OMNI 脉冲，再收到同批 boss_phase=3（总闸开启）
    fx.consumeEvents([
      { type: 'shockwave', x: 0, z: -12, color: '#ffcd52', radius: 7 },
      { type: 'omni_ring_burst', lane: 0 },
      { type: 'boss_phase', phase: 3 },
    ]);
    const shockwaves = (fx as unknown as { shockwaves: Array<{ active: boolean; sourceTag?: string; mesh: THREE.Mesh }> })
      .shockwaves;
    // OMNI 脉冲产生的 2 道波纹已被定向清除，末环破碎的金色冲击波保持活跃
    expect(shockwaves.filter((s) => s.active && s.sourceTag === 'omni_ring')).toHaveLength(0);
    expect(shockwaves.filter((s) => s.active && !s.sourceTag)).toHaveLength(1);

    // P2-02：OMNI 实发着色器 uPattern == 7 拥有独立提前 return 分支，跳过通用倒计时闪白与 closingFrame
    const burstMat = createTacticalWarningMaterial('omni_burst');
    expect(burstMat.fragmentShader).toContain('uPattern == 7');
    expect(burstMat.fragmentShader.split('uPattern == 7')[1]!.split('uPattern == 8')[0]).toContain('return;');
    burstMat.dispose();

    // P2-03：覆盖全部 3 条导弹发射路径（主武器 0.92s、铁叔接力 auto 0.92s、反制弹 auto 1.30s）及完整 3D 尾部坐标变换
    const simMissile = new M1CoreSimulation(createDefaultRunConfig('3-2', 'couriers', 204001));
    simMissile.startRun();
    const mInt = simMissile as unknown as {
      projectiles: M1Projectile[];
      launchMissileSalvo: (count: number, source?: 'player' | 'auto') => void;
      fireCounterMissile: (damage: number) => void;
    };
    mInt.projectiles = [];
    mInt.launchMissileSalvo(1, 'player');
    mInt.launchMissileSalvo(1, 'auto'); // 铁叔接力齐射路径
    mInt.fireCounterMissile(120); // 反制导弹路径
    const [pPlayer, pTieshu, pCounter] = mInt.projectiles;
    expect(pPlayer!.maxLife).toBe(0.92);
    expect(pTieshu!.source).toBe('auto');
    expect(pTieshu!.maxLife).toBe(0.92);
    expect(pCounter!.source).toBe('auto');
    expect(pCounter!.maxLife).toBe(1.3);

    // 推进 1 个逻辑步（1/60s），三条路径首帧视觉抬升均贴近 0（< 0.04），铁叔接力绝不出现 0.36 的错配跳变
    const posS = new THREE.Vector3();
    const posM = new THREE.Vector3();
    const posD = new THREE.Vector3();
    const qS = new THREE.Quaternion();
    const qM = new THREE.Quaternion();
    const qD = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const tailClimb = new THREE.Vector3();
    const tailDive = new THREE.Vector3();
    for (const sample of [pPlayer!, pTieshu!, pCounter!]) {
      const firstFrame = { ...sample, life: sample.life - 1 / 60 };
      computeProjectileVisualPose(firstFrame, 'micro_missile', 0, posS, qS, sc);
      expect(posS.y - firstFrame.y).toBeLessThan(0.04);
      const noseUp = new THREE.Vector3(0, 0, 1).applyQuaternion(qS);
      expect(noseUp.y).toBeGreaterThan(0.1);
      computeMissileTailWorldPos(posS, qS, sc, tailClimb);
      // 爬升抬头时，经 3D 旋转后的尾部喷口应位于弹体中心后下方（tail.y < pos.y）
      expect(tailClimb.y).toBeLessThan(posS.y - 0.08);
    }
    const pMid = { ...pTieshu!, life: 0.46 };
    const pDive = { ...pTieshu!, life: 0.08 };
    computeProjectileVisualPose(pMid, 'micro_missile', 0, posM, qM, sc);
    computeProjectileVisualPose(pDive, 'micro_missile', 0, posD, qD, sc);
    expect(posM.y - pMid.y).toBeGreaterThan(0.4);
    const noseDive = new THREE.Vector3(0, 0, 1).applyQuaternion(qD);
    expect(noseDive.y).toBeLessThan(-0.1);
    computeMissileTailWorldPos(posD, qD, sc, tailDive);
    // 末段俯冲低头时，经 3D 旋转后的尾部喷口应位于弹体中心后上方（tail.y > pos.y）
    expect(tailDive.y).toBeGreaterThan(posD.y + 0.08);

    // P2-05：500 次微导弹暴击零写入限频 Map；单批 100 个不同目标的高频普攻严格受控于 size <= 48 上限
    const critBatch: SimEvent[] = Array.from({ length: 500 }, (_, i) => ({
      type: 'hit_enemy',
      enemyId: 1000 + i,
      x: 0,
      z: -10,
      damage: 300,
      crit: true,
      visualKind: 'micro_missile',
    }));
    fx.consumeEvents(critBatch);
    const throttleMap = (fx as unknown as { lastWeaponHitTime: Map<string, number> }).lastWeaponHitTime;
    expect(throttleMap.size).toBe(0);

    const normalBatch: SimEvent[] = Array.from({ length: 100 }, (_, i) => ({
      type: 'hit_enemy',
      enemyId: 2000 + i,
      x: (i % 5) - 2,
      z: -10 - (i % 10),
      damage: 12,
      crit: false,
      visualKind: 'dual_pulse',
    }));
    fx.consumeEvents(normalBatch);
    expect(throttleMap.size).toBeLessThanOrEqual(48);
    expect(throttleMap.size).toBeGreaterThan(0);

    fx.dispose();
    dummyTex.dispose();
    mats.dispose();
  });
});
