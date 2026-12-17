import { describe, expect, it } from 'vitest';
import {
  BACKGROUND_RESUME_DT,
  M1CoreSimulation,
  computeTurretAimYaw,
  computeTurretMuzzleWorld,
  getBossHudDirective,
  getBossShieldBlockCallout,
  getLaneHazardBounds,
  getMechUnitCenterX,
  isPlayerInLaneHazard,
} from '../m1Prototype';
import { M1RunDirector, type DirectorSpawnApi } from '../m1Director';

function runSmartBotTick(sim: M1CoreSimulation, preferredCore: 'missile_turrets' | 'courier_afterimage' | 'heavy_mech_flak' = 'missile_turrets'): void {
  const snap = sim.getSnapshot();
  if (snap.status === 'choosing') {
    if (snap.checkpointTier === 1) {
      sim.selectProtocol(preferredCore);
    } else {
      sim.selectProtocol(preferredCore === 'missile_turrets' ? 'chain_overload' : 'twin_barrages');
    }
    return;
  }

  // 1) 优先躲避 Boss 三阶段激光（兼顾安全道激光墙错峰）/ 401 狙击红线 / 503 锁道货车 / 激光墙 / 集装箱
  if (snap.boss?.active && snap.boss.railTelegraphLane !== null) {
    const safeLane: 0 | 1 = snap.boss.railTelegraphLane === 0 ? 1 : 0;
    const imminentSafeLaser = snap.props.find(
      (p) => p.kind === 'laser_wall' && !p.destroyed && p.lane === safeLane && p.z > -4.5 && p.z < 1.65,
    );
    if (imminentSafeLaser && snap.boss.railTelegraphProgress < 0.72) {
      sim.setTargetX(snap.boss.railTelegraphLane === 0 ? -1.62 : 1.62);
    } else {
      sim.setTargetX(snap.boss.railTelegraphLane === 0 ? 1.62 : -1.62);
    }
  } else {
    const imminentTruck = snap.enemies.find(
      (e) => !e.dead && e.role === 'cargo_truck' && (e.truckState === 'locked' || e.truckState === 'charging') && e.z > -26 && e.z < 1.65,
    );
    const closeShield = snap.enemies.find((e) => !e.dead && e.role === 'shieldbot' && e.z > -5.5 && e.z < 1.6);
    const sniperThreat = snap.enemies.find(
      (e) => !e.dead && e.role === 'sniper_drone' && e.sniperTargetLane !== null && e.sniperLockProgress > 0.65,
    );
    const hazard = snap.props
      .filter((p) => (p.kind === 'laser_wall' || (p.kind === 'container_block' && p.hp > 90)) && !p.destroyed && p.z > -12 && p.z < 1.65)
      .sort((a, b) => b.z - a.z)[0];

    if (hazard && (!imminentTruck || hazard.z >= imminentTruck.z - 2.5)) {
      sim.setTargetX(hazard.lane === 0 ? 1.62 : -1.62);
    } else if (imminentTruck) {
      sim.setTargetX(imminentTruck.truckTargetLane === 0 ? 1.62 : -1.62);
    } else if (closeShield) {
      sim.setTargetX(closeShield.x < 0 ? 1.62 : -1.62);
    } else if (sniperThreat && sniperThreat.sniperTargetLane !== null) {
      sim.setTargetX(sniperThreat.sniperTargetLane === 0 ? 1.62 : -1.62);
    } else if (snap.boss?.active) {
      const bossGate = snap.gates.filter((g) => !g.consumed && g.z > -26 && g.z < 1.55).sort((a, b) => b.z - a.z);
      if (bossGate.length > 0) {
        const pair = bossGate.filter((g) => g.pairId === bossGate[0]!.pairId);
        const pos = pair.find((g) => g.value > 0);
        if (pos) sim.setTargetX(pos.x);
      } else if (snap.boss.phase === 2) {
        const leftIntact = !snap.boss.capLeftBroken;
        const rightIntact = !snap.boss.capRightBroken;
        if (leftIntact && !rightIntact) {
          sim.setTargetX(snap.boss.shieldLane < 0 ? (snap.boss.shieldTrackTimer > 0.2 ? -1.62 : 1.62) : -1.62);
        } else if (rightIntact && !leftIntact) {
          sim.setTargetX(snap.boss.shieldLane > 0 ? (snap.boss.shieldTrackTimer > 0.2 ? 1.62 : -1.62) : 1.62);
        } else {
          sim.setTargetX(snap.boss.shieldLane > 0 ? -1.62 : 1.62);
        }
      } else {
        sim.setTargetX(snap.elapsed % 3 < 1.5 ? -1.45 : 1.45);
      }
    } else {
      const nextGate = snap.gates.filter((g) => !g.consumed && g.z > -24 && g.z < 1.55).sort((a, b) => b.z - a.z)[0];
      if (nextGate) {
        const pair = snap.gates.filter((g) => g.pairId === nextGate.pairId);
        if (nextGate.kind === 'bribe') {
          const target = pair.find((g) => (snap.troopCount < 16 ? g.value > 0 : g.value < 0)) ?? nextGate;
          sim.setTargetX(target.x);
        } else {
          const pos = pair.find((g) => g.value >= 0);
          const red = pair.find((g) => g.value < 0);
          if (red && pos) {
            sim.setTargetX(red.z < -8 && snap.troopCount >= 10 ? red.x : pos.x);
          } else if (pair.length === 2 && pair[0]!.value < 0 && pair[1]!.value < 0) {
            const easier =
              Math.abs(pair[0]!.value) * pair[0]!.chargeStepHp <= Math.abs(pair[1]!.value) * pair[1]!.chargeStepHp
                ? pair[0]!
                : pair[1]!;
            sim.setTargetX(easier.x);
          } else {
            sim.setTargetX(pair[0]!.x);
          }
        }
      } else {
        const shield = snap.enemies.find((e) => !e.dead && e.role === 'shieldbot' && e.shieldActive && e.z > -32);
        if (shield) sim.setTargetX(shield.shieldLane > 0 ? -1.58 : 1.58);
      }
    }
  }
  sim.step(1 / 60);
}

describe('OVERCONTROL CH.01《404 物流枢纽 · 1-3》导演 2.0、6 角色生态、融合流派与三阶段 ROUTE-01 仿真', () => {
  it('彻底杜绝站桩白嫖：站在原地不动或卡中缝均必定战败并记录具体败因 defeatCause', () => {
    for (const seed of [100101, 404888]) {
      for (const targetX of [0, -1.5, 1.5]) {
        const sim = new M1CoreSimulation(seed);
        sim.startRun();
        sim.setTargetX(targetX);
        let damagedTimes = 0;
        for (let i = 0; i < 6600; i += 1) {
          const { snapshot, events } = sim.step(1 / 60);
          if (events.some((e) => e.type === 'squad_damaged')) damagedTimes += 1;
          if (snapshot.status === 'choosing') sim.selectProtocol(snapshot.protocolChoices[0]!.id);
          if (snapshot.status === 'defeat') break;
        }
        const endSnap = sim.getSnapshot();
        expect(damagedTimes).toBeGreaterThanOrEqual(2);
        expect(
          endSnap.status,
          `seed=${seed} x=${targetX} mut=${endSnap.mutator.id} troops=${endSnap.troopCount} dist=${Math.round(endSnap.scrollDistance)} dmg=${damagedTimes} flips=${endSnap.gatesFlipped} hist=${endSnap.encounterHistory.join(',')}`,
        ).toBe('defeat');
        expect(endSnap.defeatCause).not.toBeNull();
      }
    }
  });

  it('高方差导演 2.0：不同 runSeed 抽取差异化全局运营词条与战术节拍组合', () => {
    const histories = new Set<string>();
    const mutators = new Set<string>();
    for (const seed of [100101, 204999, 558811, 773201, 912345, 331177]) {
      const sim = new M1CoreSimulation(seed);
      mutators.add(sim.getSnapshot().mutator.id);
      sim.startRun();
      for (let t = 0; t < 1800; t += 1) {
        const snap = sim.getSnapshot();
        if (snap.status === 'victory' || snap.status === 'defeat') break;
        runSmartBotTick(sim);
      }
      histories.add(sim.getSnapshot().encounterHistory.join('|'));
    }
    expect(histories.size).toBeGreaterThanOrEqual(4);
    expect(mutators.size).toBeGreaterThanOrEqual(2);
  });

  it('果断跨车道触发电弧滑步；快运残影流留下 3D 残影并劈出宽幅新月冲击刃', () => {
    const sim = new M1CoreSimulation(100101);
    sim.jumpToBossPhase2(100101); // 默认装配 courier_afterimage + twin_barrages
    sim.setTargetX(1.76);
    let sawAfterimages = false;
    let sawWave = false;
    for (let i = 0; i < 60; i += 1) {
      const { snapshot } = sim.step(1 / 60);
      if (snapshot.afterimages.length >= 3) sawAfterimages = true;
      if (snapshot.projectiles.some((p) => p.kind === 'wave')) sawWave = true;
    }
    expect(sawAfterimages).toBe(true);
    expect(sawWave).toBe(true);
    expect(sim.getSnapshot().duoSynergy?.id).toBe('phantom_twin_blades');
  });

  it('完整三段式 + 检查站重摇/融合 + 三阶段 ROUTE-01 龙门主机（双散热电容 + 暖阳解放 + 黄金时长守卫）', () => {
    const sim = new M1CoreSimulation(404202);
    sim.startRun();
    let sawEntering = false;
    let sawPhase1 = false;
    let sawPhase2 = false;
    let sawBothCapsBroken = false;
    let sawPhase3 = false;
    let sawTelegraph = false;
    let sawLiberating = false;
    let sawDuoSynergy = false;
    let peakBossElapsed = 0;
    const seenRoles = new Set<string>();

    for (let tick = 0; tick < 12000; tick += 1) {
      const snap = sim.getSnapshot();
      for (const e of snap.enemies) seenRoles.add(e.role);
      if (snap.duoSynergy) sawDuoSynergy = true;
      if (snap.boss) {
        if (snap.boss.phase === 'entering') sawEntering = true;
        if (snap.boss.phase === 1) sawPhase1 = true;
        if (snap.boss.phase === 2) sawPhase2 = true;
        if (snap.boss.capLeftBroken && snap.boss.capRightBroken) sawBothCapsBroken = true;
        if (snap.boss.phase === 3) sawPhase3 = true;
        if (snap.boss.railTelegraphLane !== null) sawTelegraph = true;
        if (snap.boss.phase === 'liberating') sawLiberating = true;
        peakBossElapsed = Math.max(peakBossElapsed, snap.boss.elapsedInBoss);
      }
      if (snap.status === 'victory' || snap.status === 'defeat') break;
      runSmartBotTick(sim, 'missile_turrets');
    }

    const end = sim.getSnapshot();
    expect(end.status).toBe('victory');
    expect(end.liberationBlend).toBe(1);
    expect(sawDuoSynergy).toBe(true);
    expect(end.duoSynergy?.id).toBe('thunder_swarm');
    expect(seenRoles.size).toBeGreaterThanOrEqual(5);
    expect(sawEntering).toBe(true);
    expect(sawPhase1).toBe(true);
    expect(sawPhase2).toBe(true);
    expect(sawBothCapsBroken).toBe(true);
    expect(sawPhase3).toBe(true);
    expect(sawTelegraph).toBe(true);
    expect(sawLiberating).toBe(true);
    expect(end.bossRailFires).toBeGreaterThanOrEqual(1);
    // 三阶段史诗 Boss 黄金交战时长守卫（G1/G3：绝不秒杀，绝不刮痧）
    expect(peakBossElapsed).toBeGreaterThanOrEqual(25.0);
    expect(peakBossElapsed).toBeLessThanOrEqual(75.0);
  });

  it('同排双门严格互斥绝不双吃，直接触碰军火箱直接撬开获得武装而非扣兵', () => {
    const sim = new M1CoreSimulation(404101);
    sim.startRun();
    sim.setTargetX(-1.76);
    let gateEnterEvents = 0;
    let firstPairChecked = false;

    for (let i = 0; i < 260; i += 1) {
      const { snapshot, events } = sim.step(1 / 60);
      const entered = events.filter((e) => e.type === 'gate_entered');
      if (entered.length > 0) {
        // 单帧内同排门只允许结算一次，绝不会同时触发左右双门
        expect(entered.length).toBe(1);
        gateEnterEvents += entered.length;
        if (!firstPairChecked) {
          firstPairChecked = true;
          break;
        }
      }
      if (snapshot.status === 'defeat') break;
    }
    expect(gateEnterEvents).toBe(1);

    // 验证直接靠近触碰军火箱不会造成 squad_damaged，而是触发 crate_broken
    const sim2 = new M1CoreSimulation(100001);
    sim2.startRun();
    let crateBroken = false;
    let damagedByCrate = false;
    for (let i = 0; i < 1200; i += 1) {
      const snap = sim2.getSnapshot();
      const crate = snap.props.find((p) => p.kind === 'weapon_crate' && !p.destroyed && p.z > -16);
      if (crate) {
        sim2.setTargetX(crate.x);
        const { events } = sim2.step(1 / 60);
        if (events.some((e) => e.type === 'crate_broken')) {
          crateBroken = true;
          if (events.some((e) => e.type === 'squad_damaged')) damagedByCrate = true;
          break;
        }
      } else {
        runSmartBotTick(sim2, 'missile_turrets');
      }
    }
    expect(crateBroken).toBe(true);
    expect(damagedByCrate).toBe(false);
  });

  it('G5 确定性回归：20/30/60/90/120Hz 刷新率下同输入同种子得到完全一致的门值、兵力、击杀与动作事件', () => {
    const runAtHz = (hz: number) => {
      const sim = new M1CoreSimulation(100002);
      sim.startRun();
      const totalSec = 10.0;
      const stepDt = 1 / hz;
      const ticks = Math.round(totalSec * hz);
      let sawEngStart = false;
      const enteredGates: string[] = [];
      for (let i = 0; i < ticks; i += 1) {
        const t = i * stepDt;
        // 在固定时间戳给相同目标位置（覆盖首道红门与开局波次）
        sim.setTargetX(t < 3.0 ? -1.68 : t < 6.0 ? 1.68 : -1.68);
        const { events } = sim.step(stepDt);
        for (const ev of events) {
          if (ev.type === 'voice' && ev.lineId === 'eng_start') sawEngStart = true;
          if (ev.type === 'gate_entered') enteredGates.push(ev.label);
        }
      }
      const snap = sim.getSnapshot();
      return {
        sawEngStart,
        enteredGates,
        troops: snap.troopCount,
        kills: snap.kills,
        gatesFlipped: snap.gatesFlipped,
        status: snap.status,
      };
    };

    const ref60 = runAtHz(60);
    expect(ref60.sawEngStart).toBe(true);
    for (const hz of [20, 30, 90, 120]) {
      expect(runAtHz(hz), `${hz}Hz 结果必须与 60Hz 严格一致`).toEqual(ref60);
    }
  });

  it('G5 穿透防重伤与门去重回归（P1-09）：单发穿透弹对单敌与单扇红门跨帧均严格只结算一次', () => {
    // 1) 单发穿透霰弹对单个高血敌军只结算 1 次伤害（绝非 checkedPiercing === 0 空通过）
    const sim = new M1CoreSimulation(100101);
    sim.reset('playing', 100101);
    const simAny = sim as unknown as {
      enemies: Array<{ id: number; hp: number; maxHp: number; x: number; z: number; dead: boolean }>;
      gates: Array<{ id: number; chargeAccum: number; value: number; initialValue: number; z: number; x: number; consumed: boolean }>;
      props: unknown[];
      projectiles: Array<{
        id: number;
        x: number;
        y: number;
        z: number;
        originX?: number;
        vx: number;
        vz: number;
        damage: number;
        kind: string;
        source: string;
        pierceLeft: number;
        life: number;
        hitIds?: number[];
      }>;
      fireCooldown: number;
      mechFireCooldown: number;
      spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp?: number) => void;
      spawnGatePair: (z: number, left: { kind: 'add'; value: number; stepHp?: number }, right: { kind: 'add'; value: number; stepHp?: number }) => void;
    };
    simAny.enemies = [];
    simAny.gates = [];
    simAny.props = [];
    simAny.projectiles = [];
    simAny.fireCooldown = 999;
    simAny.mechFireCooldown = 999;

    simAny.spawnSpecialEnemy('shieldbot', 0, -10, 1000);
    const enemy = simAny.enemies[0]!;
    simAny.projectiles.push({
      id: 9001,
      x: enemy.x,
      y: 1.2,
      z: -6,
      originX: enemy.x,
      vx: 0,
      vz: -20, // 慢速穿透，确保跨多帧停留在敌军包围盒内
      damage: 50,
      kind: 'wave',
      source: 'player',
      pierceLeft: 5,
      life: 1.5,
      hitIds: [],
    });
    let checkedPiercing = 0;
    for (let i = 0; i < 30; i += 1) {
      const { snapshot } = sim.step(1 / 60);
      for (const p of snapshot.projectiles) {
        if (p.hitIds && p.hitIds.length > 0) {
          checkedPiercing += 1;
          expect(new Set(p.hitIds).size).toBe(p.hitIds.length);
        }
      }
    }
    expect(checkedPiercing).toBeGreaterThan(0);
    // 唯一受击一次（wave 绕过盾卫护盾走侧击 2.1× = 105 伤害，绝不跨帧 3× 扣 315）
    expect(1000 - enemy.hp).toBeCloseTo(105, 1);

    // 2) 单发新月刃穿过单扇红门跨多帧严格只充能 1 次（P1-09）
    simAny.enemies = [];
    simAny.gates = [];
    simAny.projectiles = [];
    simAny.spawnGatePair(-10, { kind: 'add', value: -5, stepHp: 500 }, { kind: 'add', value: 2, stepHp: 500 });
    const redGate = simAny.gates.find((g) => g.value < 0)!;
    simAny.projectiles.push({
      id: 9002,
      x: redGate.x,
      y: 1.05,
      z: -8.8,
      originX: redGate.x,
      vx: 0,
      vz: -18, // 跨约 5 帧穿过门碰撞区 [-10.72, -9.28]
      damage: 80,
      kind: 'wave',
      source: 'player',
      pierceLeft: 8,
      life: 1.5,
      hitIds: [],
    });
    for (let i = 0; i < 20; i += 1) sim.step(1 / 60);
    // 工程开局 1.25 × wave 1.25 × 80 = 125，严格只算一次（绝非 3× = 375）
    expect(redGate.chargeAccum).toBeCloseTo(125, 1);
  });

  it('G2+G3 核心回归：503 追踪锁道冲锋、P2 独立双电容破甲后不跨侧转伤、P3 轨道炮精确关联 rail_fire 与受伤', () => {
    // 1) G3 P3 轨道炮真实发射，且 squad_damaged 与 rail_fire 发生在同一逻辑帧、败因锁定 boss_railgun
    const p3Wrong = new M1CoreSimulation(100001);
    p3Wrong.jumpToBossPhase3(100001);
    const p3Any = p3Wrong as unknown as { enemies: unknown[]; props: unknown[] };
    p3Any.enemies = [];
    p3Any.props = [];
    let railFiredWithMatchingDamage = false;
    for (let t = 0; t < 240; t += 1) {
      const snap = p3Wrong.getSnapshot();
      if (snap.boss?.railTelegraphLane !== null && snap.boss?.railTelegraphLane !== undefined) {
        p3Wrong.setTargetX(snap.boss.railTelegraphLane === 0 ? -1.62 : 1.62);
      }
      const { events } = p3Wrong.step(1 / 60);
      const fired = events.some((e) => e.type === 'rail_fire');
      const damaged = events.some((e) => e.type === 'squad_damaged');
      if (fired && damaged) {
        railFiredWithMatchingDamage = true;
        break;
      }
    }
    expect(railFiredWithMatchingDamage).toBe(true);

    // 2) G3 P2 独立双电容（§6.1 补强）：真实将左电容轰爆至 0 HP 后继续猛射左道 3 秒，右电容血量纹丝不动！
    const p2Sim = new M1CoreSimulation(100001);
    p2Sim.jumpToBossPhase2(100001);
    const p2Any = p2Sim as unknown as {
      enemies: unknown[];
      props: unknown[];
      turrets: unknown[];
      boss: { shieldLane: -1 | 1; shieldVisualX: number; capLeftHp: number; capRightHp: number };
    };
    p2Any.enemies = [];
    p2Any.props = [];
    p2Any.turrets = [];
    p2Any.boss.shieldLane = 1;
    p2Any.boss.shieldVisualX = 2.32;
    p2Any.boss.capLeftHp = 180; // 1 秒内真实打爆左电容
    let leftBrokenObserved = false;
    let rightHpAtLeftBreak = 0;
    for (let t = 0; t < 240; t += 1) {
      p2Sim.setTargetX(-1.62);
      p2Sim.step(1 / 60);
      const b = p2Sim.getSnapshot().boss!;
      if (b.capLeftBroken && !leftBrokenObserved) {
        leftBrokenObserved = true;
        rightHpAtLeftBreak = b.capRightHp;
      }
    }
    const p2End = p2Sim.getSnapshot().boss!;
    expect(leftBrokenObserved).toBe(true);
    expect(p2End.capLeftBroken).toBe(true);
    expect(p2End.capRightBroken).toBe(false);
    expect(p2End.capRightHp).toBe(rightHpAtLeftBreak);

    // 3) G2 503 无人货车具备真实 tracking -> locked -> charging 状态迁移
    const truckSim = new M1CoreSimulation(100004);
    truckSim.startRun();
    const seenTruckStates = new Set<string>();
    for (let t = 0; t < 3600; t += 1) {
      const snap = truckSim.getSnapshot();
      if (snap.status === 'victory' || snap.status === 'defeat') break;
      for (const e of snap.enemies) {
        if (e.role === 'cargo_truck') seenTruckStates.add(e.truckState);
      }
      if (seenTruckStates.has('tracking') && seenTruckStates.has('locked') && seenTruckStates.has('charging')) break;
      runSmartBotTick(truckSim, 'courier_afterimage');
    }
    expect(seenTruckStates.has('tracking')).toBe(true);
    expect(seenTruckStates.has('locked')).toBe(true);
    expect(seenTruckStates.has('charging')).toBe(true);
  });

  it('P0-01 原子互斥回归：同互斥组内补给与高额红门任一侧兑现立刻锁死另一侧，双向均零双拿', () => {
    // 场景 A：先打爆军火箱 -> 对侧同组红门立刻被消耗关闭，无法翻蓝或进入
    {
      const sim = new M1CoreSimulation(100008);
      sim.reset('playing', 100008);
      const simAny = sim as unknown as {
        gates: Array<{ id: number; mutexGroupId?: number; consumed: boolean; mutexLocked?: boolean }>;
        props: Array<{ id: number; mutexGroupId?: number; destroyed: boolean }>;
        spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, w?: string, mutexGroupId?: number) => void;
        spawnGatePair: (z: number, l: Record<string, unknown>, r: Record<string, unknown>) => void;
        openWeaponCrate: (p: unknown) => void;
      };
      simAny.gates = [];
      simAny.props = [];
      simAny.spawnProp('weapon_crate', 1, -20, 200, 'overload_gatling', 99);
      simAny.spawnGatePair(-22, { kind: 'add', value: -5, stepHp: 100, mutexGroupId: 99 }, { kind: 'add', value: 1, stepHp: 100 });
      const crate = simAny.props[0]!;
      const mutexGate = simAny.gates.find((g) => g.mutexGroupId === 99)!;
      expect(mutexGate.consumed).toBe(false);

      simAny.openWeaponCrate(crate);
      expect(mutexGate.consumed).toBe(true);
      expect(mutexGate.mutexLocked).toBe(true);
    }

    // 场景 B：先翻蓝对侧红门 -> 同组金色押运车立刻原子撤离销毁，无法再被击毁拿奖
    {
      const sim = new M1CoreSimulation(100008);
      sim.reset('playing', 100008);
      const simAny = sim as unknown as {
        gates: Array<{ id: number; x: number; z: number; mutexGroupId?: number; consumed: boolean; value: number }>;
        props: Array<{ id: number; mutexGroupId?: number; destroyed: boolean; mutexLocked?: boolean }>;
        projectiles: unknown[];
        spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number, w?: string, mutexGroupId?: number) => void;
        spawnGatePair: (z: number, l: Record<string, unknown>, r: Record<string, unknown>) => void;
      };
      simAny.gates = [];
      simAny.props = [];
      simAny.spawnProp('gold_convoy', 1, -18, 420, undefined, 77);
      simAny.spawnGatePair(-14, { kind: 'add', value: -1, stepHp: 20, mutexGroupId: 77 }, { kind: 'add', value: 2, stepHp: 100 });
      const convoy = simAny.props[0]!;
      const mutexGate = simAny.gates.find((g) => g.mutexGroupId === 77)!;
      sim.setTargetX(mutexGate.x);
      for (let i = 0; i < 45; i += 1) {
        sim.step(1 / 60);
        if (mutexGate.value >= 0) break;
      }
      expect(mutexGate.value).toBeGreaterThanOrEqual(0);
      expect(convoy.destroyed).toBe(true);
      expect(convoy.mutexLocked).toBe(true);
    }
  });

  it('P0-02 危险区边界统一回归：轨道炮与激光墙左右临界位置与 getLaneHazardBounds 零偏差，中缝 x=0 必中', () => {
    const leftB = getLaneHazardBounds(0);
    const rightB = getLaneHazardBounds(1);
    expect(leftB.maxX).toBeCloseTo(0.2, 4);
    expect(rightB.minX).toBeCloseTo(-0.2, 4);
    expect(leftB.width).toBeCloseTo(3.72, 4);
    expect(rightB.width).toBeCloseTo(3.72, 4);

    // 临界断言
    expect(isPlayerInLaneHazard(0.19, 0)).toBe(true);
    expect(isPlayerInLaneHazard(0.21, 0)).toBe(false);
    expect(isPlayerInLaneHazard(-0.19, 1)).toBe(true);
    expect(isPlayerInLaneHazard(-0.21, 1)).toBe(false);
    expect(isPlayerInLaneHazard(0, 0)).toBe(true);
    expect(isPlayerInLaneHazard(0, 1)).toBe(true);

    // 真实引擎 Boss P3 右道轨道炮边界测试：x=-0.21 无伤 vs x=-0.19 必伤
    const testRailAtX = (lane: 0 | 1, px: number) => {
      const sim = new M1CoreSimulation(100000);
      sim.jumpToBossPhase3(100000);
      const a = sim as unknown as {
        playerX: number;
        targetX: number;
        enemies: unknown[];
        props: unknown[];
        boss: { railTelegraphLane: 0 | 1 | null; railTelegraphProgress: number };
      };
      a.enemies = [];
      a.props = [];
      a.playerX = px;
      a.targetX = px;
      a.boss.railTelegraphLane = lane;
      a.boss.railTelegraphProgress = 0.96;
      const before = sim.getSnapshot().troopCount;
      let fired = false;
      for (let i = 0; i < 15; i += 1) {
        const { events } = sim.step(1 / 60);
        if (events.some((e) => e.type === 'rail_fire')) fired = true;
      }
      expect(fired).toBe(true);
      return before - sim.getSnapshot().troopCount;
    };
    expect(testRailAtX(1, -0.21)).toBe(0);
    expect(testRailAtX(1, -0.19)).toBe(10);
    expect(testRailAtX(0, 0.21)).toBe(0);
    expect(testRailAtX(0, 0.19)).toBe(10);
  });

  it('P1-01 同种子固定状态词条精确兑现回归：双十一橙核严格 2.0×、盾墙封控激光墙严格 0.5×', () => {
    const sampleMutator = (mut: 'peak_shopping' | 'nap_promo' | 'shield_lockdown' | 'overclock_grid', troops: number) => {
      const dir = new M1RunDirector(100000, mut);
      let barrels = 0;
      let lasers = 0;
      let shields = 0;
      let healers = 0;
      const api: DirectorSpawnApi = {
        spawnGatePair: () => {},
        spawnSpiderCluster: () => {},
        spawnSpecialEnemy: (role) => {
          if (role === 'shieldbot') shields += 1;
          if (role === 'healer_bot') healers += 1;
        },
        spawnProp: (kind) => {
          if (kind === 'fuel_barrel') barrels += 1;
          if (kind === 'laser_wall') lasers += 1;
        },
        announceEvent: () => {},
        emitVoice: () => {},
      };
      dir.spawnOpening(api);
      for (let b = 1; b <= 10; b += 1) {
        dir.spawnDynamicBeat(
          b as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10,
          {
            troopCount: troops,
            turretCount: 0,
            mechCount: 0,
            dashesUsed: 0,
            barrelsExploded: 0,
            gatesFlipped: 0,
            coreBuild: null,
            scrollDistance: b * 80,
          },
          api,
        );
      }
      return { barrels, lasers, shields, healers };
    };

    for (const troops of [8, 30]) {
      const base = sampleMutator('nap_promo', troops);
      const peak = sampleMutator('peak_shopping', troops);
      const lock = sampleMutator('shield_lockdown', troops);
      expect(peak.barrels).toBe(base.barrels * 2);
      expect(lock.lasers).toBe(Math.ceil(base.lasers / 2));
      expect(lock.shields).toBeGreaterThan(base.shields);
      expect(lock.healers).toBeGreaterThan(base.healers);
    }
  });

  it('P1-02 熔核重炮堡垒自动炮台（source=turret）绝不误打断 Boss P3 轨道炮', () => {
    const sim = new M1CoreSimulation(100006);
    sim.jumpToBossPhase3(100006);
    const a = sim as unknown as {
      coreBuild: string;
      synergyBuild: string;
      duoSynergy: { id: string } | null;
      fireCooldown: number;
      mechFireCooldown: number;
      enemies: unknown[];
      props: Array<{ kind: string; destroyed: boolean }>;
      spawnProp: (kind: string, lane: 0 | 1, z: number, hp: number) => void;
      turrets: Array<{ x: number; z: number; side: -1 | 1; fireCooldown: number }>;
    };
    a.coreBuild = 'heavy_mech_flak';
    a.synergyBuild = 'twin_barrages';
    a.duoSynergy = { id: 'molten_fortress' };
    a.enemies = [];
    a.props = [];
    a.fireCooldown = 999; // 关闭玩家主武器，只让右侧熔核炮台射击
    a.mechFireCooldown = 999;
    a.spawnProp('fuel_barrel', 1, -12, 20);
    // 让右侧炮台朝着右道低血油桶猛射 1.5 秒
    for (let i = 0; i < 90; i += 1) {
      sim.step(1 / 60);
    }
    expect(sim.getSnapshot().bossRailInterrupts).toBe(0);
  });

  it('P1-07 非整秒时间戳输入跨 6/20/30/60/90/120Hz 完全一致，且 6Hz 不丢时间、后台 5s 停顿安全限幅', () => {
    const schedule = [
      { atSec: 0, x: -1.68 },
      { atSec: 1.023, x: 1.68 },
      { atSec: 3.017, x: -1.68 },
      { atSec: 6.012, x: 1.68 },
    ];
    const runAtHz = (hz: number) => {
      const sim = new M1CoreSimulation(100002);
      sim.startRun();
      const stepDt = 1 / hz;
      const totalSteps = Math.round(10.0 * hz);
      let nextIdx = 0;
      const enteredGates: string[] = [];
      for (let i = 0; i < totalSteps; i += 1) {
        const frameEndSec = (i + 1) * stepDt;
        while (nextIdx < schedule.length && schedule[nextIdx]!.atSec <= frameEndSec + 1e-9) {
          sim.scheduleTargetX(schedule[nextIdx]!.x, schedule[nextIdx]!.atSec);
          nextIdx += 1;
        }
        const { events } = sim.step(stepDt);
        for (const ev of events) {
          if (ev.type === 'gate_entered') enteredGates.push(ev.label);
        }
      }
      const s = sim.getSnapshot();
      return {
        troops: s.troopCount,
        kills: s.kills,
        score: s.score,
        gatesFlipped: s.gatesFlipped,
        enteredGates,
        elapsed: Number(s.elapsed.toFixed(2)),
      };
    };

    const ref60 = runAtHz(60);
    for (const hz of [6, 20, 30, 90, 120]) {
      expect(runAtHz(hz), `${hz}Hz 非整秒时间戳回放必须与 60Hz 严格一致`).toEqual(ref60);
    }

    // 6Hz 推进 2 秒真实时间：零时间丢失
    const lowSim = new M1CoreSimulation(100002);
    lowSim.startRun();
    for (let i = 0; i < 12; i += 1) lowSim.step(1 / 6);
    expect(lowSim.getSnapshot().elapsed).toBeGreaterThanOrEqual(1.9);

    // 后台恢复 5 秒长停顿：安全限幅为单步，不瞬间穿墙推进 5 秒，且卡顿帧内已划动输入立即生效不滞留未来时钟
    const bgSim = new M1CoreSimulation(100002);
    bgSim.startRun();
    bgSim.nudgeTargetX(3.5, bgSim.getLogicalClockSec() + 0.16);
    bgSim.step(5.0);
    expect(bgSim.getSnapshot().elapsed).toBeLessThan(0.1);
    expect(bgSim.getSnapshot().playerX).toBeGreaterThan(-1.0);
  });

  it('P1-08 暂停与检查站期间彻底冻结角色位置并屏蔽转向输入（零漂移）', () => {
    const testFreeze = (enterState: (sim: M1CoreSimulation) => void) => {
      const sim = new M1CoreSimulation(100001);
      sim.startRun();
      sim.setTargetX(1.68);
      for (let i = 0; i < 4; i += 1) sim.step(1 / 60);
      enterState(sim);
      const frozenX = sim.getSnapshot().playerX;
      sim.setTargetX(-1.68);
      sim.nudgeTargetX(1.2);
      for (let i = 0; i < 60; i += 1) sim.step(1 / 60);
      expect(sim.getSnapshot().playerX).toBe(frozenX);
      expect(sim.getSnapshot().playerTilt).toBe(0);
    };
    testFreeze((s) => s.togglePause());
    testFreeze((s) => {
      const a = s as unknown as { status: string; freezeSteeringState: () => void };
      a.status = 'choosing';
      a.freezeSteeringState();
    });
  });

  it('P1-10 坐标单一源回归：双机甲贴边 ±1.88 与炮台旋转炮口计算与引擎发射坐标严格一致', () => {
    expect(getMechUnitCenterX(1.68, 0, 2)).toBeCloseTo(0.9, 4);
    expect(getMechUnitCenterX(1.68, 1, 2)).toBeCloseTo(1.88, 4);
    expect(getMechUnitCenterX(-1.68, 0, 2)).toBeCloseTo(-1.88, 4);
    expect(getMechUnitCenterX(-1.68, 1, 2)).toBeCloseTo(-0.9, 4);

    const muzzle = computeTurretMuzzleWorld({ x: 2.48, z: -2.4, aimX: -1.76, aimZ: -12.4 }, 0);
    expect(muzzle.x).toBeLessThan(2.48); // 炮口向左偏转对准左道目标
    expect(muzzle.z).toBeLessThan(-2.4);
  });

  it('P0-02 扩展：503 无人货车与 401 狙击统一消费 getLaneHazardBounds（右轨 -0.21 无伤 / -0.19 命中，左轨对称）', () => {
    // 503 货车锁定右道与左道临界边界（无盾无敌）
    for (const [lane, safeX, hitX] of [
      [1 as const, -0.21, -0.19],
      [0 as const, 0.21, 0.19],
    ] as const) {
      const runTruckBoundary = (px: number) => {
        const sim = new M1CoreSimulation(100000);
        sim.startRun();
        const a = sim as unknown as {
          enemies: Array<{
            id: number;
            role: string;
            x: number;
            z: number;
            truckState: string;
            truckTargetLane: 0 | 1;
            charging: boolean;
            dead: boolean;
          }>;
          props: unknown[];
          gates: unknown[];
          playerX: number;
          targetX: number;
          aegisCharges: number;
          dashShieldTimer: number;
          invulnTimer: number;
          fireCooldown: number;
          spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp?: number) => void;
        };
        a.enemies = [];
        a.props = [];
        a.gates = [];
        a.aegisCharges = 0;
        a.dashShieldTimer = 0;
        a.invulnTimer = 0;
        a.fireCooldown = 999;
        a.playerX = px;
        a.targetX = px;
        a.spawnSpecialEnemy('cargo_truck', lane, 0.2, 5000);
        const tr = a.enemies[0]!;
        tr.truckState = 'charging';
        tr.truckTargetLane = lane;
        tr.charging = true;
        const before = sim.getSnapshot().troopCount;
        let hitLost = 0;
        for (let i = 0; i < 10; i += 1) {
          const { events } = sim.step(1 / 60);
          for (const ev of events) {
            if (ev.type === 'squad_damaged') hitLost += ev.lost;
          }
        }
        return { before, after: sim.getSnapshot().troopCount, hitLost };
      };
      const safe = runTruckBoundary(safeX);
      const hit = runTruckBoundary(hitX);
      expect(safe.hitLost, `503 货车 lane=${lane} safeX=${safeX} 不应受击`).toBe(0);
      expect(hit.hitLost, `503 货车 lane=${lane} hitX=${hitX} 必须受击 -7`).toBe(7);
    }

    // 401 狙击锁定右道与左道临界边界（无盾无敌）
    for (const [lane, safeX, hitX] of [
      [1 as const, -0.21, -0.19],
      [0 as const, 0.21, 0.19],
    ] as const) {
      const runSniperBoundary = (px: number) => {
        const sim = new M1CoreSimulation(100020);
        sim.startRun();
        const a = sim as unknown as {
          enemies: Array<{
            role: string;
            sniperTargetLane: 0 | 1 | null;
            sniperLockProgress: number;
          }>;
          props: unknown[];
          gates: unknown[];
          playerX: number;
          targetX: number;
          aegisCharges: number;
          dashShieldTimer: number;
          invulnTimer: number;
          fireCooldown: number;
          spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp?: number) => void;
        };
        a.enemies = [];
        a.props = [];
        a.gates = [];
        a.aegisCharges = 0;
        a.dashShieldTimer = 0;
        a.invulnTimer = 0;
        a.fireCooldown = 999;
        a.playerX = px;
        a.targetX = px;
        a.spawnSpecialEnemy('sniper_drone', lane, -18, 5000);
        const sn = a.enemies[0]!;
        sn.sniperTargetLane = lane;
        sn.sniperLockProgress = 0.96;
        let hitLost = 0;
        for (let i = 0; i < 12; i += 1) {
          const { events } = sim.step(1 / 60);
          for (const ev of events) {
            if (ev.type === 'squad_damaged') hitLost += ev.lost;
          }
        }
        return { hitLost };
      };
      expect(runSniperBoundary(safeX).hitLost, `401 狙击 lane=${lane} safeX=${safeX} 不应受击`).toBe(0);
      expect(runSniperBoundary(hitX).hitLost, `401 狙击 lane=${lane} hitX=${hitX} 必须受击 -5`).toBe(5);
    }
  });

  it('P1-07 扩展：真实页面指针适配层 applyViewportSwipeDelta 连续分段滑动在 6/20/30/60/90/120Hz 全档严格一致', () => {
    // 复现 Round 2 审查反例：seed=100002, width=390, 48%, 0.003s 左移 31px + 1.001/3.017/6.018s 六步连续滑动（每步 32px, 1/60s）
    const events: Array<{ atSec: number; dx: number }> = [{ atSec: 0.003, dx: -31 }];
    for (const [start, dir] of [
      [1.001, 1],
      [3.017, -1],
      [6.018, 1],
    ] as const) {
      for (let k = 0; k < 6; k += 1) {
        events.push({ atSec: start + k / 60, dx: dir * 32 });
      }
    }
    const runAtHz = (hz: number) => {
      const sim = new M1CoreSimulation(100002);
      sim.startRun();
      const frameDt = 1 / hz;
      const totalFrames = Math.round(10.0 * hz);
      let nextIdx = 0;
      for (let f = 0; f < totalFrames; f += 1) {
        const frameStartSec = f * frameDt;
        const frameEndSec = (f + 1) * frameDt;
        while (nextIdx < events.length && events[nextIdx]!.atSec <= frameEndSec + 1e-9) {
          const ev = events[nextIdx]!;
          const intraFrameSec = Math.max(0, ev.atSec - frameStartSec);
          sim.applyViewportSwipeDelta(ev.dx, 390, '48', intraFrameSec);
          nextIdx += 1;
        }
        sim.step(frameDt);
      }
      const s = sim.getSnapshot();
      return {
        troops: s.troopCount,
        kills: s.kills,
        score: s.score,
        gatesFlipped: s.gatesFlipped,
        damageTakenCount: s.damageTakenCount,
      };
    };

    const ref60 = runAtHz(60);
    for (const hz of [6, 20, 30, 90, 120]) {
      expect(runAtHz(hz), `${hz}Hz 真实指针适配层分段滑动必须与 60Hz 完全一致`).toEqual(ref60);
    }
  });

  it('P1-10 扩展：炮台发射方向与渲染炮管零角度偏差，且 403 盾卫按确定性 shieldVisualYaw 判定挡盾', () => {
    // 1) 近距目标炮台发射速度向量角度与 computeTurretAimYaw 误差 < 0.0001 rad
    const sim = new M1CoreSimulation(100008);
    sim.openCheckpointPreview(100008);
    sim.selectProtocol('missile_turrets');
    const a = sim as unknown as {
      hitstopTimer: number;
      gates: unknown[];
      props: unknown[];
      enemies: Array<{ id: number; role: string; x: number; z: number; dead: boolean }>;
      projectiles: Array<{ source: string; originX?: number; vx: number; vz: number }>;
      turrets: Array<{ side: -1 | 1; x: number; z: number; aimX: number; aimZ: number; fireCooldown: number }>;
      spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp?: number) => void;
    };
    a.hitstopTimer = 0;
    a.gates = [];
    a.props = [];
    a.enemies = [];
    a.projectiles = [];
    // 在近距离 z=-8.5 放置目标（原 dz=Math.min(-4,...) 曾导致显著角度偏差）
    a.spawnSpecialEnemy('shieldbot', 0, -8.5, 800);
    for (const t of a.turrets) t.fireCooldown = 0;
    sim.step(1 / 60);
    const turretShots = a.projectiles.filter((p) => p.source === 'turret');
    expect(turretShots.length).toBe(2);
    for (const p of turretShots) {
      const t = a.turrets.find((tur) => (tur.side < 0 ? (p.originX ?? 0) < 0 : (p.originX ?? 0) > 0))!;
      expect(t).toBeDefined();
      const expectedYaw = computeTurretAimYaw(t.x, t.z, t.aimX, t.aimZ);
      const actualYaw = Math.atan2(-p.vx, -p.vz);
      expect(Math.abs(actualYaw - expectedYaw)).toBeLessThan(1e-4);
    }

    // 2) 403 盾卫 shieldVisualYaw 仍在旋转过渡中（|yaw| < 0.18）时不按瞬时目标侧误挡盾
    const sbSim = new M1CoreSimulation(100001);
    sbSim.startRun();
    const sbAny = sbSim as unknown as {
      enemies: Array<{
        id: number;
        role: string;
        x: number;
        z: number;
        hp: number;
        shieldActive: boolean;
        shieldLane: -1 | 1;
        shieldVisualYaw: number;
      }>;
      projectiles: Array<{
        id: number;
        x: number;
        y: number;
        z: number;
        originX: number;
        vx: number;
        vz: number;
        damage: number;
        kind: string;
        source: string;
        pierceLeft: number;
        life: number;
        hitIds: number[];
      }>;
      fireCooldown: number;
      spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp?: number) => void;
    };
    sbAny.enemies = [];
    sbAny.projectiles = [];
    sbAny.fireCooldown = 999;
    sbAny.spawnSpecialEnemy('shieldbot', 1, -8, 400);
    const sb = sbAny.enemies[0]!;
    sb.shieldLane = -1; // 逻辑已切换目标到左侧，但视觉盾牌正横移经过中位（yaw=0）
    sb.shieldVisualYaw = 0;
    sbAny.projectiles.push({
      id: 99999,
      x: sb.x,
      y: 1.2,
      z: sb.z + 0.5,
      originX: -1.5,
      vx: 0,
      vz: -50,
      damage: 100,
      kind: 'cyan',
      source: 'player',
      pierceLeft: 0,
      life: 0.5,
      hitIds: [],
    });
    const { events } = sbSim.step(1 / 60);
    const hitEv = events.find((e) => e.type === 'hit_enemy');
    expect(hitEv).toBeDefined();
    expect(Boolean(hitEv && hitEv.type === 'hit_enemy' && hitEv.shielded)).toBe(false);
    expect(sb.hp).toBeLessThanOrEqual(300);

    // 当 shieldVisualYaw 已完整转至左侧（-0.34）时，左侧来弹必须被盾格挡
    const hpBeforeBlocked = sb.hp;
    sb.shieldVisualYaw = -0.34;
    sbAny.projectiles.push({
      id: 99998,
      x: sb.x,
      y: 1.2,
      z: sb.z + 0.5,
      originX: -1.5,
      vx: 0,
      vz: -50,
      damage: 100,
      kind: 'cyan',
      source: 'player',
      pierceLeft: 0,
      life: 0.5,
      hitIds: [],
    });
    const blockedEvs = sbSim.step(1 / 60).events;
    const blockedHit = blockedEvs.find((e) => e.type === 'hit_enemy');
    expect(blockedHit && blockedHit.type === 'hit_enemy' && blockedHit.shielded).toBe(true);
    expect(hpBeforeBlocked - sb.hp).toBeLessThan(25);
  });

  it('P1-16 Boss P2 HUD 战术指令结合残余电容与 shieldVisualX，绝不指挥玩家攻击已毁电容', () => {
    const base = {
      phase: 2 as const,
      stunTimer: 0,
      railTelegraphLane: null,
      shieldVisualX: -2.32,
      capLeftBroken: false,
      capRightBroken: false,
    };
    // 1) 双电容存活：左盾生效 -> 轰右；右盾生效 -> 轰左；横移中 -> 抢攻两侧
    expect(getBossHudDirective({ ...base, shieldVisualX: -2.32 })).toContain('轰右电容');
    expect(getBossHudDirective({ ...base, shieldVisualX: 2.32 })).toContain('轰左电容');
    expect(getBossHudDirective({ ...base, shieldVisualX: 0.2 })).toContain('横移');

    // 2) 右电容已毁（录像 109.0s 反例）：左盾保护左电容 -> 绝不指挥轰右电容，改为切右诱盾再反打左！
    const onlyLeftProtected = getBossHudDirective({ ...base, capRightBroken: true, shieldVisualX: -2.32 });
    expect(onlyLeftProtected).not.toContain('轰右电容');
    expect(onlyLeftProtected).toContain('左电容');
    expect(onlyLeftProtected).toContain('诱盾');

    // 3) 右电容已毁、护盾已被诱到右侧 -> 明确指挥轰爆左电容
    const onlyLeftExposed = getBossHudDirective({ ...base, capRightBroken: true, shieldVisualX: 1.8 });
    expect(onlyLeftExposed).toContain('左电容暴露');

    // 4) 左电容已毁（种子 100008 反例）：右盾保护右电容 -> 绝不指挥轰左电容！
    const onlyRightProtected = getBossHudDirective({ ...base, capLeftBroken: true, shieldVisualX: 2.32 });
    expect(onlyRightProtected).not.toContain('轰左电容');
    expect(onlyRightProtected).toContain('右电容');
    expect(onlyRightProtected).toContain('诱盾');

    // 5) 眩晕窗口优先提示集火
    expect(getBossHudDirective({ ...base, stunTimer: 1.0 })).toContain('晕眩');
  });

  it('P1-07 Round 4：帧间开局（2.028s）、250ms 短卡顿、暂停与检查站恢复在 6–120Hz 全档保持严格确定性', () => {
    const swipes: Array<{ atAfterStart: number; dx: number }> = [{ atAfterStart: 0.303, dx: -31 }];
    for (const [start, dir] of [
      [1.001, 1],
      [3.017, -1],
      [6.018, 1],
    ] as const) {
      for (let k = 0; k < 6; k += 1) {
        swipes.push({ atAfterStart: start + k / 60, dx: dir * 32 });
      }
    }

    // 1) 反例 A：封面持续 RAF，在墙钟 2.028s 两帧之间调用 startRun + 重锚战斗时钟，运行至墙钟 12.0s
    const runMidFrameStart = (hz: number) => {
      const sim = new M1CoreSimulation(100002);
      const frameDt = 1 / hz;
      const startWall = 2.028;
      let lastRaf = -1;
      let started = false;
      let nextSwipe = 0;

      const anchorClock = (wallSec: number) => {
        lastRaf = wallSec;
        sim.resetStepAccumulator();
      };

      const totalFrames = Math.ceil(12.0 * hz);
      for (let f = 0; f <= totalFrames; f += 1) {
        const rafSec = f * frameDt;
        // 若开局发生在本帧之前（两帧之间），在精确墙钟时刻 startRun 并重锚 lastRaf
        if (!started && startWall <= rafSec + 1e-9) {
          started = true;
          sim.startRun();
          anchorClock(startWall);
        }
        // 在本帧到达前投递所有到期指针事件（使用与 PlayableFirstScene 完全相同的 getIntraFrameSec 公式）
        while (started && nextSwipe < swipes.length && startWall + swipes[nextSwipe]!.atAfterStart <= rafSec + 1e-9) {
          const evWall = startWall + swipes[nextSwipe]!.atAfterStart;
          const intra = lastRaf >= 0 ? Math.max(0, Math.min(BACKGROUND_RESUME_DT, evWall - lastRaf)) : 0;
          sim.applyViewportSwipeDelta(swipes[nextSwipe]!.dx, 390, '48', intra);
          nextSwipe += 1;
        }
        const rawSec = lastRaf >= 0 ? Math.max(0, rafSec - lastRaf) : 1 / 60;
        lastRaf = rafSec;
        sim.step(rawSec);
      }
      const s = sim.getSnapshot();
      return {
        troops: s.troopCount,
        kills: s.kills,
        score: s.score,
        gatesFlipped: s.gatesFlipped,
        damageTakenCount: s.damageTakenCount,
      };
    };

    const ref60 = runMidFrameStart(60);
    for (const hz of [6, 20, 30, 90, 120]) {
      expect(runMidFrameStart(hz), `${hz}Hz 帧间开局（2.028s）必须与 60Hz 战果完全一致`).toEqual(ref60);
    }

    // 2) 反例 B：60Hz 下 0.800s -> 1.050s 发生 250ms 短卡顿，期间连续三次滑动不被 0.18s 截断压平
    const runHitchCase = (with250msHitch: boolean) => {
      const sim = new M1CoreSimulation(100002);
      sim.startRun();
      let lastRaf = 0;
      const baseSwipes: Array<{ atSec: number; dx: number }> = [{ atSec: 0.003, dx: -31 }];
      for (const [start, dir] of [
        [1.001, 1],
        [3.017, -1],
        [6.018, 1],
      ] as const) {
        for (let k = 0; k < 6; k += 1) {
          baseSwipes.push({ atSec: start + k / 60, dx: dir * 32 });
        }
      }
      let nextIdx = 0;
      for (let f = 1; f <= 600; f += 1) {
        const rafSec = f / 60;
        // 跳过 (0.800s, 1.050s) 之间的 RAF 帧，形成 250ms 短卡顿
        if (with250msHitch && rafSec > 0.8001 && rafSec < 1.0499) continue;
        while (nextIdx < baseSwipes.length && baseSwipes[nextIdx]!.atSec <= rafSec + 1e-9) {
          const ev = baseSwipes[nextIdx]!;
          const intra = Math.max(0, Math.min(BACKGROUND_RESUME_DT, ev.atSec - lastRaf));
          sim.applyViewportSwipeDelta(ev.dx, 390, '48', intra);
          nextIdx += 1;
        }
        const rawSec = Math.max(0, rafSec - lastRaf);
        lastRaf = rafSec;
        sim.step(rawSec);
      }
      const s = sim.getSnapshot();
      return {
        troops: s.troopCount,
        kills: s.kills,
        score: s.score,
        gatesFlipped: s.gatesFlipped,
        damageTakenCount: s.damageTakenCount,
      };
    };

    expect(runHitchCase(true), '250ms 短卡顿不得压平输入时序改变战果').toEqual(runHitchCase(false));

    // 3) 暂停恢复（帧间暂停/恢复）与长卡顿重锚（>0.35s）
    const runWithPauseAtHz = (hz: number) => {
      const sim = new M1CoreSimulation(100002);
      sim.startRun();
      const frameDt = 1 / hz;
      let lastRaf = 0;
      let pausedDone = false;
      let resumedDone = false;
      let swipeDone = false;
      for (let f = 1; f <= Math.ceil(7.0 * hz); f += 1) {
        const t = f * frameDt;
        if (!pausedDone && t >= 1.5 - 1e-9) {
          pausedDone = true;
          const intraToPause = Math.max(0, Math.min(BACKGROUND_RESUME_DT, 1.5 - lastRaf));
          if (intraToPause > 0) sim.step(intraToPause);
          sim.togglePause();
        }
        if (pausedDone && !resumedDone && t >= 2.528 - 1e-9) {
          resumedDone = true;
          sim.togglePause();
          lastRaf = 2.528;
          sim.resetStepAccumulator();
        }
        if (resumedDone && !swipeDone && t >= 2.528 + 0.303 - 1e-9) {
          swipeDone = true;
          const intra = Math.max(0, Math.min(BACKGROUND_RESUME_DT, 2.528 + 0.303 - lastRaf));
          sim.applyViewportSwipeDelta(120, 390, '48', intra);
        }
        const rawSec = Math.max(0, t - lastRaf);
        lastRaf = t;
        sim.step(rawSec);
      }
      const s = sim.getSnapshot();
      return { troops: s.troopCount, kills: s.kills, score: s.score };
    };
    expect(runWithPauseAtHz(6)).toEqual(runWithPauseAtHz(60));
    expect(runWithPauseAtHz(90)).toEqual(runWithPauseAtHz(60));

    // 长卡顿 >0.35s 恢复：排队输入必须被重锚至当前恢复步而非滞留在未来时钟
    const longSim = new M1CoreSimulation(100002);
    longSim.startRun();
    longSim.step(1 / 60);
    const xBefore = longSim.getSnapshot().playerX;
    longSim.applyViewportSwipeDelta(180, 390, '48', BACKGROUND_RESUME_DT);
    longSim.step(1.2); // 超过 0.35s 触发后台恢复重锚
    expect(longSim.getSnapshot().playerX).toBeGreaterThan(xBefore + 0.2);
  });

  it('P1-16 & P1-19：Boss 偏转盾浮字严格与存活电容一致，且橙核命中 Boss 不重复输出两条黄色核爆浮字', () => {
    const base = {
      phase: 2 as const,
      stunTimer: 0,
      shieldVisualX: -2.32,
      capLeftBroken: false,
      capRightBroken: false,
    };
    // 1) 右电容已毁、左盾保护左电容（录像 108.9s 反例）：绝不出现“切侧打另一侧电容”！
    const onlyLeftShielded = getBossShieldBlockCallout({ ...base, capRightBroken: true, shieldVisualX: -2.32 }, 'left');
    expect(onlyLeftShielded?.text).toContain('仅剩左电容');
    expect(onlyLeftShielded?.text).toContain('诱盾');
    expect(onlyLeftShielded?.text).not.toContain('另一侧电容');

    // 2) 左电容已毁、右盾保护右电容（种子 100008 反例）
    const onlyRightShielded = getBossShieldBlockCallout({ ...base, capLeftBroken: true, shieldVisualX: 2.32 }, 'right');
    expect(onlyRightShielded?.text).toContain('仅剩右电容');
    expect(onlyRightShielded?.text).toContain('诱盾');
    expect(onlyRightShielded?.text).not.toContain('另一侧电容');

    // 3) 眩晕或双电容已毁时不产生偏转盾指令浮字
    expect(getBossShieldBlockCallout({ ...base, stunTimer: 1.0 }, 'left')).toBeNull();
    expect(getBossShieldBlockCallout({ ...base, capLeftBroken: true, capRightBroken: true }, 'left')).toBeNull();

    // 4) 实战 P2 单电容受盾阻挡：引擎实际产出的 callout 为 boss_tactic 且不含错误指令
    const sim = new M1CoreSimulation(100008);
    sim.jumpToBossPhase2(100008);
    const a = sim as unknown as {
      boss: {
        z: number;
        shieldVisualX: number;
        shieldLane: -1 | 1;
        capLeftBroken: boolean;
        capRightBroken: boolean;
        capRightHp: number;
        stunTimer: number;
      };
      shieldHintCooldown: number;
      projectiles: Array<{
        id: number;
        x: number;
        y: number;
        z: number;
        vx: number;
        vz: number;
        damage: number;
        kind: string;
        source: string;
        pierceLeft: number;
        life: number;
        hitIds: number[];
      }>;
    };
    a.boss.capRightBroken = true;
    a.boss.capRightHp = 0;
    a.boss.shieldLane = -1;
    a.boss.shieldVisualX = -2.32;
    a.boss.stunTimer = 0;
    a.shieldHintCooldown = 0;
    a.projectiles.push({
      id: 77777,
      x: -1.8,
      y: 1.2,
      z: a.boss.z + 1.5,
      vx: 0,
      vz: -50,
      damage: 40,
      kind: 'cyan',
      source: 'player',
      pierceLeft: 0,
      life: 0.5,
      hitIds: [],
    });
    const stepRes = sim.step(1 / 60);
    const tacticCallout = stepRes.snapshot.callouts.find((c) => c.category === 'boss_tactic');
    expect(tacticCallout).toBeDefined();
    expect(tacticCallout!.text).toContain('仅剩左电容');
    expect(tacticCallout!.text).not.toContain('另一侧电容');

    // 5) P1-19：燃料桶在 Boss 附近引爆只合并输出 1 条高优先级 boss_major 浮字，不再叠加“高能核爆!”
    const p3Sim = new M1CoreSimulation(100008);
    p3Sim.jumpToBossPhase3(100008);
    const p3Any = p3Sim as unknown as {
      boss: { z: number; railTelegraphLane: 0 | 1 | null };
      props: Array<{ id: number; kind: string; lane: 0 | 1; x: number; z: number; hp: number; maxHp: number; destroyed: boolean }>;
      triggerBarrelExplosion: (prop: unknown, byFriendlyFire?: boolean, source?: string) => void;
    };
    p3Any.boss.railTelegraphLane = 1;
    const barrel = { id: 88888, kind: 'fuel_barrel', lane: 0 as const, x: -1.5, z: p3Any.boss.z + 2.0, hp: 50, maxHp: 50, destroyed: false };
    p3Any.props.push(barrel);
    p3Any.triggerBarrelExplosion(barrel, false, 'player');
    const barrelCallouts = p3Sim.step(0).snapshot.callouts;
    expect(barrelCallouts.some((c) => c.category === 'boss_major' && c.text.includes('主动打断轨道炮'))).toBe(true);
    expect(barrelCallouts.some((c) => c.text.includes('高能核爆'))).toBe(false);
  });
});
