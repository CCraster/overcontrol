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

export type EliteAttackKind =
  | 'shield_bash'
  | 'converged_slam'
  | 'container_crush'
  | 'barrel_crush'
  | 'pylon_lead'
  | 'breaker_lead'
  | 'brood_line'
  | 'brood_stagger'
  | 'instant_decoy'
  | 'refract_ambush'
  | 'predict_lock'
  | 'live_lock';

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
  /** 本轮招式身份（每只精英 A/B 双招式按 p1Attacks + p2Attacks 跨半血连续轮换） */
  attackKind?: EliteAttackKind;
  /** 3-1 折射伏击延迟投影目标侧：仅在预警中段生成假身 */
  pendingDecoySide?: Lane;
  /** 3-1 苏念破幻接力单次触发锁，防止延迟投影二次触发 */
  sunianRelayed?: boolean;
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
    case 'elite_3_1_holo_sentinel': {
      // 折射伏击前段（0..0.45）折射棱镜已笼罩锁定侧，同侧射击同样被折射归零、跨道散弹按 0.15x 衰减，逼迫玩家主动换边
      const activeMirrorSide = e.decoySide ?? e.pendingDecoySide;
      if (e.decoySide === side) {
        if (proj.weaponId === 'sonic_cannon' || proj.modules?.includes('sonic_reveal_mod')) dispelDecoy(b, props);
        return 0;
      }
      if (e.pendingDecoySide === side) return 0;
      // 投影/折射挡住从假身侧射入的散弹与追踪火力。破幻后可从任意方向命中，核心仍在真身侧。
      if (activeMirrorSide !== undefined && laneOf(proj.originX ?? proj.x) === activeMirrorSide) return 0.15;
      if (e.weakpointX !== 0 && side !== laneOf(e.weakpointX)) return 0.85;
      return e.weakpointExposed ? 1.65 : activeMirrorSide !== undefined ? 1.45 : 1.15;
    }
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
  spawnBrood: (lane: Lane, staggered?: boolean) => void,
  warningScale: number,
  speed: number,
  clockRate = 1,
) {
  const e = b.eliteState!;
  const profile = profiles[e.variant];
  if (b.phase === 1 && b.hp <= b.maxHp * 0.5) {
    b.phase = 2;
    arena.api.emit({ type: 'boss_phase', phase: 2 });
  }
  if (b.hp > 0 && b.phase !== 'liberating' && e.guardedLane != null && !isPlayerInLaneHazard(x, e.guardedLane)) {
    e.guardedLane = undefined;
    arena.api.emit({
      type: 'elite_shield_broken',
      bossInstanceId: b.bossInstanceId,
      variant: e.variant,
      reason: 'lane_escape',
    });
  }
  if (b.stunTimer > 0) return;
  b.attackTimer -= dt * clockRate;
  const lane = laneOf(x);
  if (e.telegraphProgress !== undefined) {
    e.telegraphProgress += dt / (warningScale * (b.phase === 1 ? 1.15 : 0.92));
    // 3-1 折射伏击（Move B）：预警推进至 45% 时才在起手锁定侧折射出假身，改变玩家试射辨认节奏
    if (
      e.variant === 'elite_3_1_holo_sentinel' &&
      e.pendingDecoySide !== undefined &&
      e.telegraphProgress >= 0.45
    ) {
      e.decoySide = e.pendingDecoySide;
      e.pendingDecoySide = undefined;
      e.weakpointX = arena.laneX[opposite(e.decoySide)];
      arena.api.prop('mirror_decoy', e.decoySide, b.z, 450);
    }
    if (e.telegraphProgress < 1) return;
    e.telegraphProgress = undefined;
    e.pendingDecoySide = undefined;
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
        arena.api.emit({
          type: 'elite_attack_resolved',
          bossInstanceId: b.bossInstanceId,
          variant: e.variant,
          hitPlayer: false,
          dodged: true,
          stunnedByObstacle: true,
        });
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
      arena.api.emit({
        type: 'elite_attack_resolved',
        bossInstanceId: b.bossInstanceId,
        variant: e.variant,
        hitPlayer: true,
        dodged: false,
      });
    } else {
      arena.api.dodge();
      const stunnedByMiss = e.variant === 'elite_3_2_mirror_engineers' && e.lastLockStartLane === target;
      if (stunnedByMiss) {
        b.stunTimer = 1.15;
        e.phaseTag = '预判落空';
        e.weakpointExposed = true;
      }
      arena.api.emit({
        type: 'elite_attack_resolved',
        bossInstanceId: b.bossInstanceId,
        variant: e.variant,
        hitPlayer: false,
        dodged: true,
        stunnedByMiss,
      });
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
  const totalBefore = b.p1Attacks + b.p2Attacks;
  const isAlt = totalBefore % 2 === 1;
  if (b.phase === 1) b.p1Attacks++;
  else b.p2Attacks++;
  b.attackTimer = profile.cadence * (b.phase === 1 ? 1 : 0.8);
  e.telegraphProgress = 0;
  e.lockedLane = lane;
  if (e.variant === 'elite_1_2_crusher_rig' || e.variant === 'elite_2_2_spider_broodmother')
    e.guardedLane = lane;
  e.targetX = arena.laneX[lane];
  switch (e.variant) {
    case 'elite_1_1_twin_shield':
      if (!isAlt) {
        // Move A：盾击 + 投放橙核（首招维持既有行为）
        e.attackKind = 'shield_bash';
        e.weakpointX = -b.shieldLane * 1.76;
        e.phaseTag = '盾击';
        arena.api.prop('fuel_barrel', lane, -12, 125);
      } else {
        // Move B：合盾冲击——起手将重盾转向锁定侧，迫使玩家绕到开放侧反打
        e.attackKind = 'converged_slam';
        b.shieldLane = lane === 0 ? -1 : 1;
        b.shieldVisualX = b.shieldLane * 2.32;
        e.weakpointX = -b.shieldLane * 1.76;
        e.weakpointExposed = false;
        e.phaseTag = '合盾冲击';
      }
      break;
    case 'elite_1_2_crusher_rig':
      // Move A：集装箱冲压（左箱诱导）；Move B：橙核冲压（右桶诱导）
      e.attackKind = isAlt ? 'barrel_crush' : 'container_crush';
      e.weakpointX = arena.laneX[opposite(lane)];
      e.weakpointExposed = false;
      e.phaseTag = isAlt ? '橙核冲压' : '集装箱冲压';
      break;
    case 'elite_2_1_arc_sweeper': {
      // 供电轨道封锁当前车道，断路器与电容柱布在安全侧；Move A 电容柱在前，Move B 断路器在前。
      const safe = opposite(lane);
      arena.conduit(lane, -24, speed);
      const power = arena.conduits.at(-1)!;
      const breaker = props.find((p) => p.id === power.breakerId)!;
      breaker.lane = safe;
      breaker.x = arena.laneX[safe];
      if (!isAlt) {
        e.attackKind = 'pylon_lead';
        arena.pylon(safe, -16);
        e.phaseTag = '电容封道';
      } else {
        // Move B：保持断路器在安全纵深 z=-19（防中线挂机误伤破盾），将电容柱后置至 z=-23 形成「断路器在前、电容柱在后」的纵深反序
        e.attackKind = 'breaker_lead';
        arena.pylon(safe, -23);
        e.phaseTag = '断路封道';
      }
      e.powerId = power.id;
      e.weakpointExposed = false;
      b.shieldVisualX = arena.laneX[lane];
      break;
    }
    case 'elite_2_2_spider_broodmother':
      // Move A：三排连续齐突；Move B：前后错位两波突进（总计同为 6 只、同血量与 EMP 反制）
      e.attackKind = isAlt ? 'brood_stagger' : 'brood_line';
      e.phaseTag = isAlt ? '错位蜂群' : '磁轨齐突';
      spawnBrood(lane, isAlt);
      arena.pylon(opposite(lane), -17);
      break;
    case 'elite_3_1_holo_sentinel': {
      for (const p of props) if (p.kind === 'mirror_decoy') p.destroyed = true;
      e.weakpointX = arena.laneX[opposite(lane)];
      e.weakpointExposed = false;
      if (!isAlt) {
        // Move A：即时生成假分身
        e.attackKind = 'instant_decoy';
        e.pendingDecoySide = undefined;
        e.decoySide = lane;
        e.phaseTag = '镜像分身';
        arena.api.prop('mirror_decoy', e.decoySide, b.z, 450);
      } else {
        // Move B：折射伏击——预警推进至 45% 时才在锁定侧生成假身
        e.attackKind = 'refract_ambush';
        e.decoySide = undefined;
        e.pendingDecoySide = lane;
        e.phaseTag = '折射伏击';
      }
      break;
    }
    case 'elite_3_2_mirror_engineers': {
      // 跨阶段连续计拍：Move A 复现跑图偏好车道（predict_lock），Move B 实时锁定当前车道（live_lock）。
      const predict = !isAlt;
      if (e.lastLockStartLane === lane) e.preferredLane = lane;
      e.lastLockStartLane = lane;
      e.lockedLane = predict ? e.preferredLane : lane;
      e.targetX = arena.laneX[e.lockedLane];
      e.weakpointX = -e.targetX;
      b.shieldVisualX = e.targetX;
      e.weakpointExposed = false;
      e.attackKind = predict ? 'predict_lock' : 'live_lock';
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
