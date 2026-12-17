import type { EncounterId } from '../../content/campaign';
import type { M1BossState, M1Projectile, M1Prop } from '../m1Prototype';
import type { DamageSourceRole } from '../damageHistory';
import { Arena, getLaneHazardBounds, isPlayerInLaneHazard, laneOf, opposite, type Lane } from './arena';

type EliteId = Extract<EncounterId, `elite_${string}`>;
const profiles: Record<EliteId, { hp: number; role: DamageSourceRole; cadence: number }> = {
  elite_1_1_twin_shield: { hp: 22800, role: 'elite_twin_shield', cadence: 3.6 },
  elite_1_2_crusher_rig: { hp: 25400, role: 'elite_crusher', cadence: 4.1 },
  elite_2_1_arc_sweeper: { hp: 40800, role: 'elite_arc_sweeper', cadence: 4.2 },
  elite_2_2_spider_broodmother: { hp: 46000, role: 'elite_broodmother', cadence: 3.6 },
  elite_3_1_holo_sentinel: { hp: 47500, role: 'elite_holo_sentinel', cadence: 4.6 },
  elite_3_2_mirror_engineers: { hp: 40000, role: 'elite_mirror_engineers', cadence: 3.4 },
};

export interface EliteState {
  variant: EliteId;
  weakpointExposed: boolean;
  weakpointX: number;
  phaseTag: string;
  decoySide?: Lane;
  lockedLane?: Lane | null;
  telegraphProgress?: number;
  powerId?: number;
  /** 冲压车正面装甲与母巢磁网保护锁定侧，玩家切出该车道才能绕开。 */
  guardedLane?: Lane;
  preferredLane: Lane;
  lastLockStartLane?: Lane;
  targetX?: number;
}
export function eliteProfile(id: EncounterId) {
  if (!(id in profiles)) return;
  return profiles[id as EliteId];
}
export function initElite(id: EncounterId, preferredLane: Lane): EliteState | null {
  if (!eliteProfile(id)) return null;
  return {
    variant: id as EliteId,
    weakpointExposed: false,
    weakpointX: 0,
    phaseTag: '准备拦截',
    preferredLane,
    lockedLane: null,
  };
}

export function dispelDecoy(b: M1BossState, props: M1Prop[]) {
  const e = b.eliteState;
  if (!e || e.decoySide === undefined) return;
  for (const p of props) if (p.kind === 'mirror_decoy') p.destroyed = true;
  e.decoySide = undefined;
  e.weakpointExposed = true;
  e.phaseTag = '投影消散';
  b.stunTimer = 1.6;
}

export function eliteHitMultiplier(b: M1BossState, proj: M1Projectile, props: M1Prop[]): number {
  const e = b.eliteState!;
  const side = laneOf(proj.x);
  const piercing = proj.kind === 'missile' || proj.kind === 'flak';
  switch (e.variant) {
    case 'elite_1_1_twin_shield':
      if (e.weakpointExposed) return Math.abs(proj.x) < 1.1 ? 2 : 1.25;
      return side === laneOf(b.shieldVisualX) ? (piercing ? 0.76 : 0.09) : 1.12;
    case 'elite_1_2_crusher_rig':
      if (e.guardedLane != null) return side === laneOf(e.weakpointX) ? 0.24 : 0.12;
      return b.stunTimer > 0 ? 1.6 : side === laneOf(e.weakpointX) ? 1 : 0.12;
    case 'elite_2_1_arc_sweeper':
      return e.weakpointExposed ? 1.32 : 0.11;
    case 'elite_2_2_spider_broodmother':
      if (e.guardedLane != null) return proj.weaponId === 'arc_coil' ? 0.35 : 0.25;
      return b.stunTimer > 0 ? 1.65 : proj.weaponId === 'arc_coil' ? 1.4 : 1;
    case 'elite_3_1_holo_sentinel':
      if (e.decoySide === side) {
        if (proj.weaponId === 'sonic_cannon' || proj.modules?.includes('sonic_reveal_mod')) dispelDecoy(b, props);
        return 0;
      }
      // 投影挡住从假身侧射入的散弹与追踪火力。破幻后可从任意方向命中，核心仍在真身侧。
      if (e.decoySide !== undefined && laneOf(proj.originX ?? proj.x) === e.decoySide) return 0.15;
      if (e.weakpointX !== 0 && side !== laneOf(e.weakpointX)) return 0.85;
      return e.weakpointExposed ? 1.65 : e.decoySide !== undefined ? 1.45 : 1.15;
    case 'elite_3_2_mirror_engineers':
      return b.stunTimer > 0 ? 1.55 : side === laneOf(b.shieldVisualX) ? (piercing ? 0.48 : 0.08) : 1.15;
  }
}

/** 未锁定时为空区间。预警和命中均由同一车道的世界边界决定。 */
export function getEliteAttackBounds(e: EliteState): { minX: number; maxX: number } {
  if (e.lockedLane == null) return { minX: Infinity, maxX: -Infinity };
  const { minX, maxX } = getLaneHazardBounds(e.lockedLane);
  return { minX, maxX };
}

export function stepElite(
  b: M1BossState,
  arena: Arena,
  dt: number,
  x: number,
  props: M1Prop[],
  spawnBrood: (lane: Lane) => void,
  warningScale: number,
  speed: number,
) {
  const e = b.eliteState!;
  const profile = profiles[e.variant];
  if (b.phase === 1 && b.hp <= b.maxHp * 0.5) {
    b.phase = 2;
    arena.api.emit({ type: 'boss_phase', phase: 2 });
  }
  if (e.guardedLane != null && !isPlayerInLaneHazard(x, e.guardedLane)) e.guardedLane = undefined;
  if (b.stunTimer > 0) return;
  b.attackTimer -= dt;
  const lane = laneOf(x);
  if (e.telegraphProgress !== undefined) {
    e.telegraphProgress += dt / (warningScale * (b.phase === 1 ? 1.15 : 0.92));
    if (e.telegraphProgress < 1) return;
    e.telegraphProgress = undefined;
    const { minX, maxX } = getEliteAttackBounds(e);
    const target = e.lockedLane!;
    e.lockedLane = null;
    if (e.variant === 'elite_1_2_crusher_rig') {
      const obstacle = props.find(
        (p) =>
          !p.destroyed &&
          p.lane === target &&
          (p.kind === 'container_block' || p.kind === 'fuel_barrel') &&
          p.z >= b.z &&
          p.z < arena.playerZ,
      );
      if (obstacle) {
        obstacle.destroyed = true;
        b.stunTimer = 2.6;
        e.weakpointExposed = true;
        e.phaseTag = '撞击过载';
        arena.api.emit({ type: 'barrel_exploded', x: obstacle.x, z: obstacle.z, radius: 6 });
        arena.api.emit({ type: 'boss_stunned', x: b.x, z: b.z });
        return;
      }
    }
    if (e.variant === 'elite_1_1_twin_shield') {
      e.weakpointExposed = true;
      e.weakpointX = 0;
      e.phaseTag = '换盾';
      b.shieldVisualX = 0;
    }
    if (x >= minX && x <= maxX) {
      const impact = e.variant === 'elite_3_1_holo_sentinel' ? (b.phase === 1 ? 24 : 30) : (b.phase === 1 ? 14 : 18);
      arena.api.hurt(impact, profile.role, b.bossInstanceId);
      if (e.variant === 'elite_2_2_spider_broodmother') arena.slowTimer = 1.5;
    } else {
      arena.api.dodge();
      if (e.variant === 'elite_3_2_mirror_engineers' && e.lastLockStartLane === target) {
        b.stunTimer = 1.15;
        e.phaseTag = '预判落空';
        e.weakpointExposed = true;
      }
    }
  }
  if (e.variant === 'elite_1_1_twin_shield' && e.weakpointExposed && b.attackTimer < 0.9) {
    b.shieldLane = b.shieldLane === 1 ? -1 : 1;
    b.shieldVisualX = b.shieldLane * 2.32;
    e.weakpointExposed = false;
    e.weakpointX = -b.shieldLane * 1.76;
    e.phaseTag = '举盾';
  }
  if (b.attackTimer > 0) return;
  const cycle = b.phase === 1 ? b.p1Attacks++ : b.p2Attacks++;
  b.attackTimer = profile.cadence * (b.phase === 1 ? 1 : 0.8);
  e.telegraphProgress = 0;
  e.lockedLane = lane;
  if (e.variant === 'elite_1_2_crusher_rig' || e.variant === 'elite_2_2_spider_broodmother')
    e.guardedLane = lane;
  e.targetX = arena.laneX[lane];
  switch (e.variant) {
    case 'elite_1_1_twin_shield':
      e.weakpointX = -b.shieldLane * 1.76;
      e.phaseTag = '盾击';
      if (cycle % 2 === 0) arena.api.prop('fuel_barrel', lane, -12, 125);
      break;
    case 'elite_1_2_crusher_rig':
      e.weakpointX = arena.laneX[opposite(lane)];
      e.weakpointExposed = false;
      e.phaseTag = '锁道冲压';
      break;
    case 'elite_2_1_arc_sweeper': {
      // 供电轨道封锁当前车道，断路器与电容柱布在安全侧，换道即可反击。
      const safe = opposite(lane);
      arena.conduit(lane, -24, speed);
      const power = arena.conduits.at(-1)!;
      const breaker = props.find((p) => p.id === power.breakerId)!;
      breaker.lane = safe;
      breaker.x = arena.laneX[safe];
      arena.pylon(safe, -16);
      e.powerId = power.id;
      e.weakpointExposed = false;
      e.phaseTag = '电弧护盾';
      b.shieldVisualX = arena.laneX[lane];
      break;
    }
    case 'elite_2_2_spider_broodmother':
      e.phaseTag = '磁轨减速';
      spawnBrood(lane);
      arena.pylon(opposite(lane), -17);
      break;
    case 'elite_3_1_holo_sentinel': {
      for (const p of props) if (p.kind === 'mirror_decoy') p.destroyed = true;
      e.decoySide = lane;
      e.weakpointX = arena.laneX[opposite(e.decoySide)];
      e.weakpointExposed = false;
      e.phaseTag = '镜像分身';
      arena.api.prop('mirror_decoy', e.decoySide, b.z, 450);
      break;
    }
    case 'elite_3_2_mirror_engineers': {
      // 跨阶段连续计拍。首拍复现跑图偏好，随后交替预判与实时锁道。
      const predict = (b.p1Attacks + b.p2Attacks) % 2 === 1;
      if (e.lastLockStartLane === lane) e.preferredLane = lane;
      e.lastLockStartLane = lane;
      e.lockedLane = predict ? e.preferredLane : lane;
      e.targetX = arena.laneX[e.lockedLane];
      e.weakpointX = -e.targetX;
      b.shieldVisualX = e.targetX;
      e.weakpointExposed = false;
      e.phaseTag = predict ? '镜像封锁' : '实时锁道';
      break;
    }
  }
}

/** 冲压车在锁道前先放障碍，玩家可引导它锁定障碍所在车道。 */
export function prepareCrusher(b: M1BossState, arena: Arena, speed: number, scale: number) {
  if (
    b.encounterId !== 'elite_1_2_crusher_rig' ||
    b.stunTimer > 0 ||
    b.attackTimer > 0.75 ||
    b.eliteState?.phaseTag === '布设障碍'
  )
    return;
  const n = b.p1Attacks + b.p2Attacks;
  const travel = b.attackTimer + (b.phase === 1 ? 1.15 : 0.92) * scale;
  arena.api.prop(n % 2 ? 'fuel_barrel' : 'container_block', n % 2 ? 1 : 0, -6 - travel * speed, 820);
  b.eliteState!.phaseTag = '布设障碍';
}
