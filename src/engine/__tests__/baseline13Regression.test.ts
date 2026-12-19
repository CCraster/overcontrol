import { createHash } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { shouldTriggerOvercontrolBurst } from './battleTactics';
import { createDefaultRunConfig } from '../../content/campaign';
/** 固定 Round 6 run_gate_sim.ts 的战术策略、60 Hz 观测顺序和原始 JSON 字段顺序。 */
import {
  M1CoreSimulation,
  getBossHudDirective,
  getBossTacticStateKey,
  type M1CoreBuildId,
  type M1Snapshot,
  type M1StartingSquadId,
  type M1SynergyId,
} from '../m1Prototype';
const CORES: readonly M1CoreBuildId[] = ['missile_turrets', 'courier_afterimage', 'heavy_mech_flak'];
const SYNERGIES: readonly M1SynergyId[] = ['chain_overload', 'twin_barrages', 'aegis_overdrive'];
const SEEDS_100 = Array.from({ length: 100 }, (_, i) => 100000 + i);
interface RunResult {
  seed: number;
  core: M1CoreBuildId;
  synergy: M1SynergyId;
  duoSynergyId: string | null;
  startingSquad: M1StartingSquadId;
  mutator: string;
  status: string;
  defeatCause: string | null;
  elapsed: number;
  bossEffectiveSec: number;
  p1Sec: number;
  p2Sec: number;
  p3Sec: number;
  troopsEnd: number;
  peakTroops: number;
  kills: number;
  dashesUsed: number;
  gatesFlipped: number;
  gatesSpawnedPairs: number;
  damageTaken: number;
  bossHitsTaken: number;
  bossReached: boolean;
  bossP1Gates: number;
  bossP3Reached: boolean;
  bossRailCharges: number;
  bossRailFires: number;
  bossRailInterrupts: number;
  bossRailDodges: number;
  friendlyFireKills: number;
  rank: string;
  preBossS: boolean;
  score: number;
  maxEmptyGapSec: number;
  maxEmptyGapAtDist: number;
  barrelsSpawned: number;
  redGatesSpawned: number;
  lasersSpawned: number;
  shieldbotsSpawned: number;
  healersSpawned: number;
  trucksSpawned: number;
  mutexDoubleTakes: number;
  mutexPropClaims: number;
  mutexGateClaims: number;
  turretP3Interrupts: number;
  bossHudWrongCapSteps: number;
  bossHudOppositeShieldSteps: number;
  bossCalloutTotalP2: number;
  bossCalloutWrongCapCount: number;
  bossCalloutActiveConflictSteps: number;
  bossCalloutActiveConflictItems: number;
  estopTriggers: number;
  estopIncompleteClears: number;
  relicLv2Ids: string[];
  relicMaxConversions: number;
  trace: string[];
}

function decideTacticalTarget(snap: M1Snapshot, core: M1CoreBuildId, humanSight = false): number {
  // 1) Boss P3 Railgun dodge (highest priority!)
  if (snap.boss?.active && snap.boss.railTelegraphLane !== null) {
    const safeX = snap.boss.railTelegraphLane === 0 ? 1.62 : -1.62;
    const safeLane: 0 | 1 = snap.boss.railTelegraphLane === 0 ? 1 : 0;
    const imminentSafeLaser = snap.props.find(
      (p) =>
        p.kind === 'laser_wall' &&
        !p.destroyed &&
        p.lane === safeLane &&
        p.z > (humanSight ? -7.5 : -4.5) &&
        p.z < 1.65,
    );
    if (imminentSafeLaser && snap.boss.railTelegraphProgress < (humanSight ? 0.55 : 0.72)) {
      return snap.boss.railTelegraphLane === 0 ? -1.62 : 1.62;
    }
    return safeX;
  }

  // 2) Immediate hazards: Laser wall / Container / Charging or Locked 503 Truck / Sniper shot
  const hazards: Array<{ lane: 0 | 1; urgency: number }> = [];
  const laserLookaheadZ = humanSight ? -16.5 : -11.5;
  const containerLookaheadZ = humanSight ? -13.5 : -10.5;
  const sniperDodgeThresh = humanSight ? 0.36 : 0.68;
  for (const p of snap.props) {
    if (p.destroyed) continue;
    if (p.kind === 'laser_wall' && p.z > laserLookaheadZ && p.z < 1.65) {
      hazards.push({ lane: p.lane, urgency: p.z });
    } else if (p.kind === 'container_block' && p.z > containerLookaheadZ && p.z < 1.65 && p.hp > 90) {
      hazards.push({ lane: p.lane, urgency: p.z - 0.8 });
    }
  }
  for (const e of snap.enemies) {
    if (e.dead) continue;
    if (
      e.role === 'cargo_truck' &&
      (e.truckState === 'locked' || e.truckState === 'charging') &&
      e.z > -28 &&
      e.z < 1.7
    ) {
      hazards.push({ lane: e.truckTargetLane, urgency: e.charging ? e.z + 5.0 : e.z + 1.0 });
    } else if (e.role === 'sniper_drone' && e.sniperTargetLane !== null && e.sniperLockProgress > sniperDodgeThresh) {
      hazards.push({ lane: e.sniperTargetLane, urgency: 0.6 });
    } else if (e.role === 'shieldbot' && e.z > (humanSight ? -7.5 : -4.5) && e.z < 1.6) {
      hazards.push({ lane: e.x < 0 ? 0 : 1, urgency: e.z });
    }
  }

  if (hazards.length > 0) {
    hazards.sort((a, b) => b.urgency - a.urgency);
    const top = hazards[0]!;
    return top.lane === 0 ? 1.62 : -1.62;
  }

  // 3) Boss combat tactics
  if (snap.boss?.active) {
    const b = snap.boss;
    // Check for Boss P1 emergency gates first
    const bossGate = snap.gates.filter((g) => !g.consumed && g.z > -26 && g.z < 1.55).sort((a, b2) => b2.z - a.z);
    if (bossGate.length > 0) {
      const pairId = bossGate[0]!.pairId;
      const pair = bossGate.filter((g) => g.pairId === pairId);
      const pos = pair.find((g) => g.value > 0);
      const red = pair.find((g) => g.value < 0);
      if (red && red.z < -10 && red.value >= -4 && core === 'missile_turrets') return red.x;
      if (pos) return pos.x;
    }

    // Check for counter-barrel in P3 when railgun charging (handled above? actually railgun check took safe lane, which IS the barrel lane!)
    const barrel = snap.props.find((p) => p.kind === 'fuel_barrel' && !p.destroyed && p.z > -22 && p.z < -2);
    if (barrel && b.phase !== 3) {
      return barrel.x;
    }

    // Phase 2: target intact unshielded capacitor strictly!
    if (b.phase === 2) {
      const leftIntact = !b.capLeftBroken;
      const rightIntact = !b.capRightBroken;
      if (leftIntact && !rightIntact) {
        // Must bait shield right then dart left, or stay left when shield is right
        return b.shieldLane < 0 ? (b.shieldTrackTimer > 0.2 ? -1.62 : 1.62) : -1.62;
      }
      if (rightIntact && !leftIntact) {
        return b.shieldLane > 0 ? (b.shieldTrackTimer > 0.2 ? 1.62 : -1.62) : 1.62;
      }
      // Both intact: shoot whichever side is unshielded!
      return b.shieldLane > 0 ? -1.62 : 1.62;
    }

    // Sniper priority during Boss
    const sniper = snap.enemies.find((e) => !e.dead && e.role === 'sniper_drone' && e.z > -26);
    if (sniper) return sniper.x < 0 ? -1.55 : 1.55;

    // Courier weaves to trigger crescent waves; others hold good firing line
    if (core === 'courier_afterimage' && snap.dashReadyRatio >= 0.99) {
      return snap.playerX < 0 ? 1.58 : -1.58;
    }
    return snap.elapsed % 3.2 < 1.6 ? -1.4 : 1.4;
  }

  // 4) 503 Truck baiting: if a truck is currently tracking, lure it into a shieldbot or fuel barrel lane!
  const trackingTruck = snap.enemies.find((e) => !e.dead && e.role === 'cargo_truck' && e.truckState === 'tracking');
  if (trackingTruck) {
    const baitTarget =
      snap.enemies.find((e) => !e.dead && e.role === 'shieldbot' && e.z > trackingTruck.z && e.z < -4) ??
      snap.props.find((p) => !p.destroyed && p.kind === 'fuel_barrel' && p.z > trackingTruck.z && p.z < -4);
    if (baitTarget) {
      return baitTarget.x < 0 ? -1.55 : 1.55;
    }
  }

  // 5) Gate evaluation
  const nearGates = snap.gates.filter((g) => !g.consumed && g.z > -28 && g.z < 1.55).sort((a, b) => b.z - a.z);
  if (nearGates.length > 0) {
    const pairId = nearGates[0]!.pairId;
    const pair = nearGates.filter((g) => g.pairId === pairId);
    if (pair.length === 2) {
      const [g0, g1] = [pair[0]!, pair[1]!];
      if (g0.kind === 'bribe') {
        // Accept bribe when low on troops (<16), reject when healthy!
        const accept = pair.find((g) => g.value > 0)!;
        const reject = pair.find((g) => g.value < 0)!;
        return snap.troopCount < 16 ? accept.x : reject.x;
      }
      // Check if one is mul and clear of container
      const mulGate = pair.find((g) => g.kind === 'mul');
      if (mulGate) {
        const blocker = snap.props.find(
          (p) =>
            !p.destroyed && p.kind === 'container_block' && p.lane === mulGate.lane && p.z > mulGate.z && p.z < 1.5,
        );
        if (!blocker || core === 'heavy_mech_flak' || snap.troopCount >= 14) {
          return mulGate.x;
        }
        const alt = pair.find((g) => g.id !== mulGate.id)!;
        return alt.x;
      }
      // Both red: focus the easier one!
      if (g0.value < 0 && g1.value < 0) {
        const easier = Math.abs(g0.value) * g0.chargeStepHp <= Math.abs(g1.value) * g1.chargeStepHp ? g0 : g1;
        return easier.x;
      }
      // One red, one positive: try flipping red if far enough & enough troops/engineer build, else bail to positive before z > -6
      const red = pair.find((g) => g.value < 0);
      const pos = pair.find((g) => g.value >= 0);
      if (red && pos) {
        // Check mutual exclusion: if there is a weapon_crate or gold_convoy on pos.lane
        const convoy = snap.props.find(
          (p) =>
            !p.destroyed && (p.kind === 'gold_convoy' || p.kind === 'weapon_crate') && p.lane === pos.lane && p.z > -32,
        );
        if (convoy && snap.coreBuild !== 'missile_turrets') {
          return convoy.x;
        }
        if (red.z < (humanSight ? -10.0 : -7.5) && (snap.coreBuild === 'missile_turrets' || snap.troopCount >= 10)) {
          return red.x;
        }
        return pos.x;
      }
      // Both positive: take the bigger one!
      return g0.value >= g1.value ? g0.x : g1.x;
    }
  }

  // 6) Active target priority (convoy / crate / barrel / healer / sniper / shieldbot flank)
  const convoy = snap.props.find((p) => !p.destroyed && p.kind === 'gold_convoy' && p.z > -36 && p.z < 0);
  if (convoy) return convoy.x;
  const crate = snap.props.find((p) => !p.destroyed && p.kind === 'weapon_crate' && p.z > -30 && p.z < 1.0);
  if (crate) return crate.x;
  const barrel = snap.props.find((p) => !p.destroyed && p.kind === 'fuel_barrel' && p.z > -28 && p.z < -2);
  if (barrel) return barrel.x;
  const shield = snap.enemies.find((e) => !e.dead && e.role === 'shieldbot' && e.shieldActive && e.z > -32);
  if (shield) return shield.shieldLane > 0 ? -1.58 : 1.58;
  const prio = snap.enemies.find(
    (e) => !e.dead && (e.role === 'crane_builder' || e.role === 'sniper_drone' || e.role === 'healer_bot') && e.z > -34,
  );
  if (prio) return prio.x < 0 ? -1.55 : 1.55;

  return snap.playerX < 0 ? -1.4 : 1.4;
}

function runSingleSim(
  seed: number,
  core: M1CoreBuildId,
  synergy: M1SynergyId,
  startingSquad: M1StartingSquadId = 'engineers',
): RunResult {
  const sim = new M1CoreSimulation(seed, startingSquad);
  sim.startRun();
  const seenProps = new Set<number>();
  const seenEnemies = new Set<number>();
  const seenGates = new Set<number>();
  // P0-01 独立事实追踪：记录每个 mutexGroupId 对应的补给道具与对侧高额红门是否被真实双拿
  const propMutexById = new Map<number, number>();
  const gateMutexById = new Map<number, number>();
  const propClaimedGroups = new Set<number>();
  const gateClaimedGroups = new Set<number>();
  let turretP3Interrupts = 0;
  let bossHudWrongCapSteps = 0;
  let bossHudOppositeShieldSteps = 0;
  let bossCalloutTotalP2 = 0;
  let bossCalloutWrongCapCount = 0;
  let bossCalloutActiveConflictSteps = 0;
  let bossCalloutActiveConflictItems = 0;
  // 模拟页面 660ms 显示周期 + bossTacticKey 即时失效规则（P1-16 完整显示周期审计）
  let prevDisplayedBossKey = 'none';
  let displayedBossTactic: {
    id: number;
    text: string;
    tacticKey: string;
    expiresTick: number;
    conflicted: boolean;
  } | null = null;
  let estopTriggers = 0;
  let estopIncompleteClears = 0;
  let prevEstopTriggers = 0;
  let barrelsSpawned = 0;
  let redGatesSpawned = 0;
  let lasersSpawned = 0;
  let shieldbotsSpawned = 0;
  let healersSpawned = 0;
  let trucksSpawned = 0;

  let preBossS = false;
  let maxEmptyGapSec = 0;
  let maxEmptyGapAtDist = 0;
  let currentEmptySec = 0;
  let bossReached = false;
  let bossP3Reached = false;
  let bossP1Gates = 0;
  let bossRailCharges = 0;
  let bossEffectiveSec = 0;
  let p1Sec = 0;
  let p2Sec = 0;
  let p3Sec = 0;
  const trace: string[] = [];

  const MAX_TICKS = 60 * 240; // 4 min hard safety cap
  for (let tick = 0; tick < MAX_TICKS; tick += 1) {
    const snap = sim.getSnapshot();
    if (snap.status === 'victory' || snap.status === 'defeat') break;

    if (snap.status === 'choosing') {
      if (snap.checkpointTier === 1) sim.selectProtocol(core);
      else sim.selectProtocol(synergy);
      continue;
    }

    if (!snap.boss && snap.rank === 'S') preBossS = true;

    // Count unique spawned entities for mutator verification & record mutex group ownership
    for (const p of snap.props) {
      if (p.mutexGroupId !== undefined) propMutexById.set(p.id, p.mutexGroupId);
      if (!seenProps.has(p.id)) {
        seenProps.add(p.id);
        if (p.kind === 'fuel_barrel') barrelsSpawned += 1;
        if (p.kind === 'laser_wall') lasersSpawned += 1;
      }
    }
    for (const g of snap.gates) {
      if (g.mutexGroupId !== undefined) gateMutexById.set(g.id, g.mutexGroupId);
      if (!seenGates.has(g.id)) {
        seenGates.add(g.id);
        if (g.kind === 'add' && g.initialValue < 0) redGatesSpawned += 1;
      }
    }
    for (const e of snap.enemies) {
      if (!seenEnemies.has(e.id)) {
        seenEnemies.add(e.id);
        if (e.role === 'shieldbot') shieldbotsSpawned += 1;
        if (e.role === 'healer_bot') healersSpawned += 1;
        if (e.role === 'cargo_truck') trucksSpawned += 1;
      }
    }

    // Measure continuous corridor empty gaps (no visible active threat/gate/prop within combat window z in [-36, 1.8])
    if (!snap.boss) {
      const hasAction =
        snap.enemies.some((e) => !e.dead && e.z >= -36 && e.z <= 1.8) ||
        snap.gates.some((g) => !g.consumed && g.z >= -36 && g.z <= 1.8) ||
        snap.props.some((p) => !p.destroyed && p.z >= -36 && p.z <= 1.8);
      if (hasAction) {
        currentEmptySec = 0;
      } else {
        currentEmptySec += 1 / 60;
        if (currentEmptySec > maxEmptyGapSec) {
          maxEmptyGapSec = currentEmptySec;
          maxEmptyGapAtDist = Math.round(snap.scrollDistance);
        }
      }
    }

    if (snap.boss) {
      bossReached = true;
      bossP1Gates = Math.max(bossP1Gates, snap.boss.p1GatesSpawned);
      bossRailCharges = Math.max(bossRailCharges, snap.boss.railCharges);
      bossEffectiveSec = Math.max(bossEffectiveSec, snap.boss.phase1Time + snap.boss.phase2Time + snap.boss.phase3Time);
      p1Sec = Math.max(p1Sec, snap.boss.phase1Time);
      p2Sec = Math.max(p2Sec, snap.boss.phase2Time);
      p3Sec = Math.max(p3Sec, snap.boss.phase3Time);
      if (snap.boss.phase === 3) bossP3Reached = true;
    }

    sim.setTargetX(decideTacticalTarget(snap, core));
    if (shouldTriggerOvercontrolBurst(snap)) sim.triggerOvercontrolBurst();
    const prevPropMap = new Map(snap.props.map((p) => [p.id, p]));
    const prevGateMap = new Map(snap.gates.map((g) => [g.id, g]));

    const { snapshot: postSnap, events } = sim.step(1 / 60);

    // P1-16 逐逻辑步审计 Boss P2 HUD、新生成浮字以及 660ms 完整显示周期内的留屏浮字一致性
    const liveBossKey = getBossTacticStateKey(postSnap.boss);
    if (liveBossKey !== prevDisplayedBossKey) {
      prevDisplayedBossKey = liveBossKey;
      // 同步 PlayableFirstScene + V2FirstSceneView 的原子清除：bossTacticKey 变化立即清除旧 boss_tactic
      displayedBossTactic = null;
    }
    if (displayedBossTactic && tick >= displayedBossTactic.expiresTick) {
      displayedBossTactic = null;
    }
    if (postSnap.boss?.active && postSnap.boss.phase === 2) {
      const b = postSnap.boss;
      if (b.stunTimer <= 0 && b.railTelegraphLane === null) {
        const dir = getBossHudDirective(b);
        if (
          (b.capRightBroken && !b.capLeftBroken && dir.includes('轰右电容')) ||
          (b.capLeftBroken && !b.capRightBroken && dir.includes('轰左电容'))
        ) {
          bossHudWrongCapSteps += 1;
        }
        if (
          (b.shieldVisualX <= -0.95 && dir.includes('右盾生效')) ||
          (b.shieldVisualX >= 0.95 && dir.includes('左盾生效'))
        ) {
          bossHudOppositeShieldSteps += 1;
        }
      }
      for (const c of postSnap.callouts) {
        if (c.category !== 'boss_tactic') continue;
        bossCalloutTotalP2 += 1;
        const pointsDestroyedRight = b.capRightBroken && (c.text.includes('打右电容') || c.text.includes('另一侧电容'));
        const pointsDestroyedLeft = b.capLeftBroken && (c.text.includes('打左电容') || c.text.includes('另一侧电容'));
        if (pointsDestroyedRight || pointsDestroyedLeft) {
          bossCalloutWrongCapCount += 1;
        }
        displayedBossTactic = {
          id: c.id,
          text: c.text,
          tacticKey: liveBossKey,
          expiresTick: tick + Math.round(0.66 * 60),
          conflicted: false,
        };
      }
      // 审计当前实际留在屏幕上的 boss_tactic 浮字是否与真实护盾侧/存活电容/HUD 冲突
      if (displayedBossTactic && displayedBossTactic.tacticKey === liveBossKey) {
        const leftShielded = b.shieldVisualX <= -0.95;
        const rightShielded = b.shieldVisualX >= 0.95;
        const asksAttackLeft =
          displayedBossTactic.text.includes('打左电容') && !displayedBossTactic.text.includes('诱盾');
        const asksAttackRight =
          displayedBossTactic.text.includes('打右电容') && !displayedBossTactic.text.includes('诱盾');
        if (
          (leftShielded && asksAttackLeft) ||
          (rightShielded && asksAttackRight) ||
          (b.capLeftBroken && asksAttackLeft) ||
          (b.capRightBroken && asksAttackRight)
        ) {
          bossCalloutActiveConflictSteps += 1;
          if (!displayedBossTactic.conflicted) {
            displayedBossTactic.conflicted = true;
            bossCalloutActiveConflictItems += 1;
          }
        }
      }
    }

    // P1-05 逐次审计实体急停 12 米非 Boss 清屏完整度
    const curEstopTriggers = postSnap.relicSummaries.find((r) => r.id === 'red_estop')?.triggers ?? 0;
    if (curEstopTriggers > prevEstopTriggers) {
      estopTriggers += curEstopTriggers - prevEstopTriggers;
      prevEstopTriggers = curEstopTriggers;
      const survivors = postSnap.enemies.filter(
        (e) => !e.dead && Math.hypot(e.x - postSnap.playerX, e.z - 1.45) <= 12.0,
      );
      if (survivors.length > 0) estopIncompleteClears += 1;
    }

    // 独立核查 P0-01 互斥组真实收益归属
    for (const ev of events) {
      if (ev.type === 'crate_broken' || (ev.type === 'obstacle_broken' && ev.kind === 'gold_convoy')) {
        for (const [pid, gid] of propMutexById) {
          const beforeP = prevPropMap.get(pid);
          if (beforeP && Math.abs(beforeP.x - ev.x) < 0.8 && Math.abs(beforeP.z - ev.z) < 1.2) {
            propClaimedGroups.add(gid);
          }
        }
      } else if (ev.type === 'gate_flipped') {
        for (const [gateId, gid] of gateMutexById) {
          const beforeG = prevGateMap.get(gateId);
          if (beforeG && Math.abs(beforeG.x - ev.x) < 0.5 && Math.abs(beforeG.z - ev.z) < 1.0) {
            gateClaimedGroups.add(gid);
          }
        }
      }
    }
    turretP3Interrupts = postSnap.bossRailTurretInterrupts;
  }
  const summary = sim.getSnapshot().damageSummary;
  if (sim.getSnapshot().status === 'defeat') {
    const key = [summary.finalBlow?.sourceRole, summary.primaryLossSource?.role].join('/');
    losses.set(key, (losses.get(key) ?? 0) + 1);
  }
  const end = sim.getSnapshot();
  let mutexDoubleTakes = 0;
  for (const gid of propClaimedGroups) {
    if (gateClaimedGroups.has(gid)) mutexDoubleTakes += 1;
  }
  return {
    seed,
    core,
    synergy,
    duoSynergyId: end.duoSynergy?.id ?? null,
    startingSquad,
    mutator: end.mutator.id,
    status: end.status,
    defeatCause: end.defeatCause,
    elapsed: end.elapsed,
    bossEffectiveSec,
    p1Sec,
    p2Sec,
    p3Sec,
    troopsEnd: end.troopCount,
    peakTroops: end.peakTroops,
    kills: end.kills,
    dashesUsed: end.dashesUsed,
    gatesFlipped: end.gatesFlipped,
    gatesSpawnedPairs: end.gatesSpawnedPairs,
    damageTaken: end.damageTakenCount,
    bossHitsTaken: end.bossHitsTaken,
    bossReached,
    bossP1Gates,
    bossP3Reached,
    bossRailCharges,
    bossRailFires: end.bossRailFires,
    bossRailInterrupts: end.bossRailInterrupts,
    bossRailDodges: end.bossRailDodges,
    friendlyFireKills: end.friendlyFireKills,
    rank: end.rank,
    preBossS,
    score: end.score,
    maxEmptyGapSec,
    maxEmptyGapAtDist,
    barrelsSpawned,
    redGatesSpawned,
    lasersSpawned,
    shieldbotsSpawned,
    healersSpawned,
    trucksSpawned,
    mutexDoubleTakes,
    mutexPropClaims: propClaimedGroups.size,
    mutexGateClaims: gateClaimedGroups.size,
    turretP3Interrupts,
    bossHudWrongCapSteps,
    bossHudOppositeShieldSteps,
    bossCalloutTotalP2,
    bossCalloutWrongCapCount,
    bossCalloutActiveConflictSteps,
    bossCalloutActiveConflictItems,
    estopTriggers,
    estopIncompleteClears,
    relicLv2Ids: end.relicSummaries.filter((r) => r.level >= 2).map((r) => r.id),
    relicMaxConversions: end.relicMaxConversions,
    trace,
  };
}

const losses = new Map<string, number>();

it.each(['engineers', 'couriers'] as const)(
  '1-3 %s 两套入口逐步一致',
  (squad) => {
    const a = new M1CoreSimulation(100001, squad);
    const b = new M1CoreSimulation(createDefaultRunConfig('1-3', squad, 100001));
    a.startRun();
    b.startRun();
    for (let i = 0; i < 1000; i++) {
      const snap = a.getSnapshot();
      if (snap.status === 'victory' || snap.status === 'defeat') break;
      if (snap.status === 'choosing') {
        const choice = snap.checkpointTier === 1 ? 'missile_turrets' : 'chain_overload';
        a.selectProtocol(choice);
        b.selectProtocol(choice);
      }
      const x = decideTacticalTarget(snap, 'missile_turrets');
      a.setTargetX(x);
      b.setTargetX(x);
      expect(a.step(0.2)).toEqual(b.step(0.2));
    }
    expect(a.getSnapshot().status).toMatch(/victory|defeat/);
  },
  30000,
);

// v2.8.1 平滑 9 关曲线基线保留 Round 6 的种子、决策与序列化顺序：自 20m（第 1 波）起以 0.72 切入走廊压力并在 160m 拉满（走廊小怪 1.68×、机制怪 1.56×、红门 1.52×，1-1 教学段保持 0.15 缓冲），同时移除精英护卫与 Boss 突击波二次叠血（ROUTE-01 突击波收束至 385/425/455 并放大体型区分，精英/Boss 本体倍率回调至 1.06×/1.04×）。
it('v2.8.1 战术 900 局逐比特回归及 109 次失败归因', async () => {
  losses.clear();
  const results: RunResult[] = [];
  for (const core of CORES) {
    for (const syn of SYNERGIES) {
      for (const seed of SEEDS_100) {
        results.push(runSingleSim(seed, core, syn));
        // 仅在完整对局之间处理 Vitest 的进度通知，保留基准样本和摘要顺序。
        if (results.length % 5 === 0) await setImmediate();
      }
    }
  }
  const sha = createHash('sha256').update(JSON.stringify(results)).digest('hex');
  const wins = results.filter((r) => r.status === 'victory').length;
  const sRanks = results.filter((r) => r.rank === 'S').length;
  expect(wins / results.length).toBeGreaterThanOrEqual(0.70);
  expect(wins / results.length).toBeLessThanOrEqual(0.88);
  expect(sRanks / results.length).toBeGreaterThanOrEqual(0.08);
  expect(sRanks / results.length).toBeLessThanOrEqual(0.28);
  expect(sha).toBe('d86d95400d7164809e1257abb3d965f468318216f8a2bc5f6e86215fa415c790');
  expect(wins).toBe(791);
  expect(sRanks).toBe(109);
  expect(Object.fromEntries(losses)).toEqual({
    'crane_builder/crane_builder': 54,
    'healer_bot/red_gate': 27,
    'drone/drone': 28,
  });
}, 600000);
