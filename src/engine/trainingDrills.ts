import { TRAINING_DRILL_MAP, type TrainingDrillId } from '../content/tacticalArchive';
import type { WeaponId } from '../content/types';
import type { M1BossState, M1Enemy, M1Prop, M1Snapshot } from './m1Prototype';
import type { SimEvent } from './types';

export interface TrainingObjectiveSnapshot {
  id: string;
  label: string;
  done: boolean;
}

export interface TrainingDrillSnapshot {
  drillId: TrainingDrillId;
  focusEntryId?: string;
  order: number;
  code: string;
  title: string;
  coachTip: string;
  objectives: readonly TrainingObjectiveSnapshot[];
  completed: boolean;
  elapsedSec: number;
}

export interface TrainingDrillSimHost {
  readonly elapsed: number;
  readonly playerX: number;
  readonly enemies: M1Enemy[];
  readonly props: M1Prop[];
  readonly gates: M1Snapshot['gates'];
  readonly boss: M1BossState | null;
  readonly ballLightnings: M1Snapshot['ballLightnings'];
  readonly friendlyFireKills: number;
  readonly weaponId: WeaponId;
  readonly overcontrolBurstTimer: number;
  clearArena(): void;
  clearTurrets(): void;
  setOvercontrolCharge(value: number): void;
  spawnGatePair(
    z: number,
    left: { kind: 'add' | 'mul'; value: number; stepHp?: number; moving?: boolean; mirage?: boolean; mutexGroupId?: number },
    right: { kind: 'add' | 'mul'; value: number; stepHp?: number; moving?: boolean; mirage?: boolean; mutexGroupId?: number },
  ): void;
  spawnProp(kind: M1Prop['kind'], lane: 0 | 1, z: number, hp: number, rewardWeaponId?: WeaponId, mutexGroupId?: number): M1Prop;
  spawnSpecialEnemy(role: M1Enemy['role'], lane: 0 | 1, z: number, hpOverride?: number): void;
  spawnSpiderCluster(lane: 0 | 1, z: number, count: number, hp?: number): void;
  spawnDamConduit(lane: 0 | 1, z: number): void;
  spawnDamPylon(lane: 0 | 1, z: number): void;
  spawnTrainingBoss(kind: 'route01' | 'volt02' | 'omni99' | 'omni_omega' | 'elite'): void;
  seedLaneChoices(lane: 0 | 1, count: number): void;
  triggerTrainingRelay(hero: 'achi' | 'linggong' | 'tieshu' | 'sunian'): void;
  announce(text: string, tone: 'cyan' | 'gold' | 'red'): void;
  setWeapon(weaponId: WeaponId): void;
}

const DRILL_05_CRATE_ROTATION: readonly WeaponId[] = [
  'sonic_cannon',
  'breach_shotgun',
  'overload_gatling',
  'micro_missiles',
];

const FOCUS_WEAPON_MAP: Readonly<Record<string, WeaponId>> = {
  wpn_rivet_rifle: 'rivet_rifle',
  wpn_dual_pulse: 'dual_pulse',
  wpn_arc_coil: 'arc_coil',
  wpn_overload_gatling: 'overload_gatling',
  wpn_micro_missiles: 'micro_missiles',
  wpn_sonic_cannon: 'sonic_cannon',
  wpn_breach_shotgun: 'breach_shotgun',
};

export interface TrainingDrillRuntime {
  drillId: TrainingDrillId;
  focusEntryId?: string;
  objectives: Array<{ id: string; label: string; done: boolean }>;
  completed: boolean;
  startedAt: number;
  completedElapsedSec: number | null;
  respawnCooldown: number;
  waveCount: number;
  flippedGateIds: Set<number>;
  /** DRILL-03 当前波次由玩家主动离中诱导锁道的货车映射（enemyId -> targetLane），换波清空（P1-R4-02） */
  luredTruckLanes: Map<number, 0 | 1>;
  /** DRILL-03 当前波次已进入冲锋态且源自玩家主动诱导的货车集合 */
  chargingTruckIds: Set<number>;
  /** DRILL-03 当前波次命中玩家（含护盾硬吃）的货车集合 */
  hitTruckIds: Set<number>;
  firedSniperIds: Set<number>;
  killedEchoIds: Set<number>;
  relayedOnce: boolean;
  initialBossHp: number;
  eliteWindowDamage: number;
  lastEliteAttackHitPlayer: boolean;
  seenExposedBallIds: Set<number>;
  hitBallIds: Set<number>;
  /** DRILL-12 当前由玩家主动同道声波破幻所开启的弱点窗口所属首领实例 ID，窗口关闭或换实例即失效（P1-R4-01） */
  authorizedHoloDispelBossId: number | null;
  /** 记录已应用演练数据环配置（[900, 0, 0, 0]）的 OMNI bossInstanceId，确保多轮留场试招保持一致（P2-R3-04） */
  calibratedOmniBossIds: Set<number>;
  /** DRILL-17 当前由玩家主动切至安全侧引爆奇点过载锚授权的 OMNI Ω 实例 ID 与破防窗口 ID */
  omegaAnchorAuthorizedBossId: number | null;
  omegaAnchorAuthorizedWindowId: number;
  /** DRILL-17 在奇点核破锚 1.85x 窗口内累计造成的有效核心伤害 */
  omegaBurstDamage: number;
}

function laneOfX(x: number): 0 | 1 {
  return x < 0 ? 0 : 1;
}

function buildInitialObjectives(drillId: TrainingDrillId): Array<{ id: string; label: string; done: boolean }> {
  return TRAINING_DRILL_MAP[drillId].objectives.map((o) => ({ id: o.id, label: o.label, done: false }));
}

export function isEliteDrill(drillId: TrainingDrillId): boolean {
  return (
    drillId === 'elite_1_1_drill' ||
    drillId === 'elite_1_2_drill' ||
    drillId === 'elite_2_1_drill' ||
    drillId === 'elite_2_2_drill' ||
    drillId === 'elite_3_1_drill' ||
    drillId === 'elite_3_2_drill'
  );
}

export function isBossOrEliteDrill(drillId: TrainingDrillId): boolean {
  return (
    isEliteDrill(drillId) ||
    drillId === 'boss_act1_route01' ||
    drillId === 'boss_act2_volt02' ||
    drillId === 'boss_act3_omni99' ||
    drillId === 'boss_act3_omni_omega'
  );
}

function resolveDrill05CrateWeapon(rt: TrainingDrillRuntime): WeaponId {
  const focusWeapon = rt.focusEntryId ? FOCUS_WEAPON_MAP[rt.focusEntryId] : undefined;
  if (
    rt.waveCount === 1 &&
    focusWeapon &&
    (DRILL_05_CRATE_ROTATION as readonly string[]).includes(focusWeapon)
  ) {
    return focusWeapon;
  }
  const idx = (rt.waveCount - 1) % DRILL_05_CRATE_ROTATION.length;
  return DRILL_05_CRATE_ROTATION[idx]!;
}

export function createTrainingDrillRuntime(
  drillId: TrainingDrillId,
  host: TrainingDrillSimHost,
  focusEntryId?: string,
): TrainingDrillRuntime {
  const def = TRAINING_DRILL_MAP[drillId];
  const runtime: TrainingDrillRuntime = {
    drillId,
    focusEntryId,
    objectives: buildInitialObjectives(drillId),
    completed: false,
    startedAt: host.elapsed,
    completedElapsedSec: null,
    respawnCooldown: 0,
    waveCount: 0,
    flippedGateIds: new Set(),
    luredTruckLanes: new Map(),
    chargingTruckIds: new Set(),
    hitTruckIds: new Set(),
    firedSniperIds: new Set(),
    killedEchoIds: new Set(),
    relayedOnce: false,
    initialBossHp: 0,
    eliteWindowDamage: 0,
    lastEliteAttackHitPlayer: false,
    seenExposedBallIds: new Set(),
    hitBallIds: new Set(),
    authorizedHoloDispelBossId: null,
    calibratedOmniBossIds: new Set(),
    omegaAnchorAuthorizedBossId: null,
    omegaAnchorAuthorizedWindowId: 0,
    omegaBurstDamage: 0,
  };
  if (def.startWeaponId) host.setWeapon(def.startWeaponId);
  // 从图鉴跳转具体初始武器词条时，直接装配该武器以便立即实操手感（P1-R2-06）
  const focusWeapon = focusEntryId ? FOCUS_WEAPON_MAP[focusEntryId] : undefined;
  if (
    drillId === 'weapons_and_crates' &&
    focusWeapon &&
    (focusWeapon === 'rivet_rifle' || focusWeapon === 'dual_pulse' || focusWeapon === 'arc_coil')
  ) {
    host.setWeapon(focusWeapon);
  }
  if (drillId === 'sanctuary_mirage_audit' || drillId === 'elite_3_2_drill') {
    // 预灌 3 次左道偏好，使补丁扫描机与 3-2 全息镜像工程班入场即可真实触发偏好车道预测
    host.seedLaneChoices(0, 3);
  }
  host.clearArena();
  host.clearTurrets();
  spawnDrillWave(runtime, host);
  if (host.boss) runtime.initialBossHp = host.boss.hp;
  host.announce(`${def.code} · ${def.title}`, 'cyan');
  return runtime;
}

export function spawnDrillWave(rt: TrainingDrillRuntime, host: TrainingDrillSimHost): void {
  rt.waveCount += 1;
  // 换波/重生时彻底重置临时波次反制状态，防止跨波次借用历史诱导或击杀状态（P1-R4-02）
  rt.luredTruckLanes.clear();
  rt.chargingTruckIds.clear();
  rt.hitTruckIds.clear();
  rt.authorizedHoloDispelBossId = null;
  rt.omegaAnchorAuthorizedBossId = null;
  rt.omegaAnchorAuthorizedWindowId = 0;
  if (!rt.objectives.find((o) => o.id === 'omega_burst')?.done) {
    rt.omegaBurstDamage = 0;
  }
  const mutexId = 9000 + rt.waveCount;
  switch (rt.drillId) {
    case 'gates_and_gold': {
      // 第一排红蓝门 + 第二排真实互斥补给排（左道高额红门 vs 右道金色军火押运车） + 第三排横移门
      host.spawnGatePair(
        -22,
        { kind: 'add', value: -3, stepHp: 55 },
        { kind: 'add', value: 2, stepHp: 65 },
      );
      host.spawnGatePair(
        -38,
        { kind: 'add', value: -4, stepHp: 55, mutexGroupId: mutexId },
        { kind: 'add', value: 2, stepHp: 65 },
      );
      host.spawnProp('gold_convoy', 1, -35, 130, undefined, mutexId);
      host.spawnGatePair(
        -52,
        { kind: 'add', value: -2, stepHp: 55, moving: true },
        { kind: 'add', value: 3, stepHp: 65, moving: true },
      );
      break;
    }
    case 'dash_and_sniper': {
      host.spawnProp('laser_wall', 0, -24, 9999);
      host.spawnSpecialEnemy('sniper_drone', 1, -34);
      host.spawnProp('laser_wall', 1, -44, 9999);
      break;
    }
    case 'barrel_and_truck': {
      // 右道橙核油桶配蜘蛛群；左道 503 重甲货车前方布有集装箱与蜘蛛群，方便演练借刀撞碎！
      host.spawnProp('fuel_barrel', 1, -24, 110);
      host.spawnSpiderCluster(1, -26, 4, 85);
      host.spawnProp('container_block', 0, -28, 220);
      host.spawnSpiderCluster(0, -32, 4, 95);
      host.spawnSpecialEnemy('cargo_truck', 0, -45);
      break;
    }
    case 'shield_and_healer': {
      host.spawnSpecialEnemy('shieldbot', 0, -24, 380);
      host.spawnSpecialEnemy('healer_bot', 0, -30, 200);
      host.spawnSpecialEnemy('crane_builder', 1, -36, 380);
      break;
    }
    case 'weapons_and_crates': {
      // 按图鉴聚焦武器优先投放并在后续波次轮转全部 4 类特武军火箱（声波炮/重霰弹/加特林/微导弹，P1-R2-06）
      const crateWeapon = resolveDrill05CrateWeapon(rt);
      host.spawnProp('weapon_crate', 0, -22, 120, crateWeapon);
      // 拉开右道蜘蛛群（-24）与后排 503 货车（-50）的纵距：左道挂机只接单辆货车时不跨道触发链闪，必须切右道群射或换装特武（P1-R5-01）
      host.spawnSpiderCluster(1, -24, 4, 110);
      host.spawnSpecialEnemy('cargo_truck', 1, -50);
      break;
    }
    case 'dam_conduit_emp': {
      host.spawnDamConduit(0, -22);
      // 补齐第二幕专属绝缘重盾卫（coil_sentinel），确保图鉴跳转实操 1:1 覆盖（P1-R2-06）
      host.spawnSpecialEnemy('shieldbot', 0, -28, 340);
      host.spawnDamPylon(1, -34);
      host.spawnSpecialEnemy('volt_leech', 1, -40);
      host.spawnSpecialEnemy('capacitor_warden', 1, -44);
      break;
    }
    case 'sanctuary_mirage_audit': {
      host.clearTurrets();
      host.seedLaneChoices(0, 3);
      host.spawnGatePair(
        -24,
        { kind: 'add', value: -9, stepHp: 260, mirage: true },
        { kind: 'add', value: 3 },
      );
      // 补齐第三幕专属律法重盾卫（order_aegis），确保图鉴跳转实操 1:1 覆盖（P1-R2-06）
      host.spawnSpecialEnemy('shieldbot', 1, -26, 340);
      host.spawnSpecialEnemy('prism_weaver', 0, -30);
      host.spawnSpecialEnemy('audit_turret_drone', 1, -35);
      host.spawnSpecialEnemy('patch_drone', 0, -38);
      break;
    }
    case 'elite_1_1_drill':
    case 'elite_1_2_drill':
    case 'elite_2_1_drill':
    case 'elite_2_2_drill':
    case 'elite_3_1_drill':
    case 'elite_3_2_drill': {
      if (rt.drillId === 'elite_3_2_drill') host.seedLaneChoices(0, 3);
      host.spawnTrainingBoss('elite');
      if (host.boss && rt.initialBossHp <= 0) rt.initialBossHp = host.boss.hp;
      rt.lastEliteAttackHitPlayer = false;
      break;
    }
    case 'boss_act1_route01': {
      host.spawnTrainingBoss('route01');
      if (host.boss && rt.initialBossHp <= 0) rt.initialBossHp = host.boss.hp;
      break;
    }
    case 'boss_act2_volt02': {
      host.spawnTrainingBoss('volt02');
      if (host.boss && rt.initialBossHp <= 0) rt.initialBossHp = host.boss.hp;
      break;
    }
    case 'boss_act3_omni99': {
      host.spawnTrainingBoss('omni99');
      if (host.boss && rt.initialBossHp <= 0) rt.initialBossHp = host.boss.hp;
      break;
    }
    case 'boss_act3_omni_omega': {
      host.spawnTrainingBoss('omni_omega');
      if (host.boss && rt.initialBossHp <= 0) rt.initialBossHp = host.boss.hp;
      break;
    }
    case 'overcontrol_burst_drill': {
      // 预置 82% 能量：中线 x=0 挂机永远无法打中左右靶标、无法充至 100% 也无法触发上滑爆发；切道打爆链式油桶/巡航车即可迅速满能演练上滑穿甲爆发
      if (host.overcontrolBurstTimer <= 0) host.setOvercontrolCharge(82);
      host.spawnProp('fuel_barrel', 0, -24, 65);
      host.spawnProp('fuel_barrel', 0, -27.2, 65);
      host.spawnProp('gold_convoy', 1, -29, 185);
      host.spawnSpecialEnemy('sniper_drone', 0, -38, 300);
      host.spawnGatePair(
        -46,
        { kind: 'add', value: -4, stepHp: 90 },
        { kind: 'add', value: 2, stepHp: 68 },
      );
      break;
    }
  }
}

function markDone(rt: TrainingDrillRuntime, id: string): void {
  const obj = rt.objectives.find((o) => o.id === id);
  if (obj && !obj.done) obj.done = true;
}

export function stepTrainingDrill(
  rt: TrainingDrillRuntime,
  host: TrainingDrillSimHost,
  events: readonly SimEvent[],
  dt: number,
  forceBossRespawn = false,
): void {
  // 0) 演练首领参数维护与目标判定解耦：OMNI 牌匾击碎后无论首轮还是留场第 2/3 轮，均统一校准为 [900, 0, 0, 0]（P2-R3-04）
  if (
    rt.drillId === 'boss_act3_omni99' &&
    host.boss &&
    host.boss.active &&
    host.boss.metaPlaque?.shattered &&
    !rt.calibratedOmniBossIds.has(host.boss.bossInstanceId)
  ) {
    const rings = host.boss.dataRings;
    if (rings && rings.length > 0) {
      for (let i = 1; i < rings.length; i += 1) {
        rings[i]!.broken = true;
        rings[i]!.hp = 0;
      }
      rings[0]!.maxHp = 900;
      rings[0]!.hp = Math.min(rings[0]!.hp, 900);
      rt.calibratedOmniBossIds.add(host.boss.bossInstanceId);
    }
  }

  // DRILL-12 破幻授权仅绑定当次主动破幻所开启的弱点窗口，窗口结束或首领切换立即失效（P1-R4-01）
  if (
    rt.drillId === 'elite_3_1_drill' &&
    rt.authorizedHoloDispelBossId !== null &&
    (!host.boss ||
      host.boss.bossInstanceId !== rt.authorizedHoloDispelBossId ||
      !host.boss.eliteState?.weakpointExposed)
  ) {
    rt.authorizedHoloDispelBossId = null;
  }

  // 1) 未达成前严格依据精确事件推进目标判定；达成后冻结首次完成用时并持续维护靶标刷新（P1-08）
  if (!rt.completed) {
    evaluateDrillObjectives(rt, host, events);
    if (rt.objectives.every((o) => o.done)) {
      rt.completed = true;
      rt.completedElapsedSec = Math.max(0, host.elapsed - rt.startedAt);
      host.announce('演练目标达成！可进入下一课或留在场内继续试招', 'gold');
    }
  }

  // 2) 持续维护演练场靶标：无论是未完成防软锁，还是完成后「留在场内继续试招」，空场/首领解放后均自动补发（P1-R2-01）
  const bossOrElite = isBossOrEliteDrill(rt.drillId);
  if (!bossOrElite) {
    const hasActiveEntities =
      host.enemies.some((e) => !e.dead && e.z < 3) ||
      host.props.some((p) => !p.destroyed && p.z < 3) ||
      host.gates.some((g) => !g.consumed && g.z < 3);
    if (!hasActiveEntities) {
      rt.respawnCooldown += dt;
      if (rt.respawnCooldown >= 1.15) {
        rt.respawnCooldown = 0;
        spawnDrillWave(rt, host);
        host.announce(rt.completed ? '已刷新试招靶标，可继续演练!' : '已补发新一轮演练目标，继续尝试!', 'cyan');
      }
    } else {
      rt.respawnCooldown = 0;
    }
  } else {
    // 覆盖全部 DRILL-08..DRILL-16（含 OMNI v9.9），未完成与已完成均在首领彻底释放后重生全新实例，绝不卡死在 victory
    if (forceBossRespawn || !host.boss || !host.boss.active) {
      rt.respawnCooldown = 0;
      spawnDrillWave(rt, host);
      host.announce(rt.completed ? '已重置演练首领，可继续试招!' : '已补发新一轮演练首领，继续尝试!', 'cyan');
    }
  }
}

function evaluateDrillObjectives(
  rt: TrainingDrillRuntime,
  host: TrainingDrillSimHost,
  events: readonly SimEvent[],
): void {
  const precisionDodgeThisTick = events.some(
    (e) => e.type === 'squad_damaged' && e.feedback?.kind === 'precision_dodge',
  );

  // 先在消费当步事件前同步已诱导货车的冲锋状态，避免锁道转冲锋同帧产生的借刀/击杀漏记（P1-R4-02）
  if (rt.drillId === 'barrel_and_truck') {
    for (const e of host.enemies) {
      if (e.role === 'cargo_truck' && e.truckState === 'charging' && rt.luredTruckLanes.has(e.id)) {
        rt.chargingTruckIds.add(e.id);
      }
    }
  }

  for (const ev of events) {
    if (rt.drillId === 'gates_and_gold') {
      // P1-R2-03 & P1-R3-01：严格读取事件发生瞬间的 playerX（杜绝跨逻辑步重判）并要求主动切入车道
      if (ev.type === 'gate_flipped' && ev.gateId != null) {
        rt.flippedGateIds.add(ev.gateId);
      }
      if (
        ev.type === 'gate_entered' &&
        ev.positive &&
        ev.gateId != null &&
        rt.flippedGateIds.has(ev.gateId) &&
        Math.abs(ev.playerX ?? host.playerX) >= 0.55
      ) {
        markDone(rt, 'flip_and_enter');
      }
      if (ev.type === 'mutex_claimed' && Math.abs(ev.playerX ?? host.playerX) >= 0.55) {
        markDone(rt, 'mutex_choice');
      }
    } else if (rt.drillId === 'dash_and_sniper') {
      // P1-R2-04：逐次追踪每次狙击开火，首枪护盾硬吃后仍可在第二枪或下一波次正确闪避完课
      if (ev.type === 'squad_damaged' && ev.feedback?.kind === 'precision_dodge') {
        markDone(rt, 'dodge_laser_or_sniper');
      }
      if (ev.type === 'sniper_fired') {
        rt.firedSniperIds.add(ev.enemyId);
        if (!ev.hitPlayer || precisionDodgeThisTick) {
          markDone(rt, 'dodge_laser_or_sniper');
        }
      }
      if (
        ev.type === 'kill_enemy' &&
        ev.role === 'sniper_drone' &&
        ev.enemyId != null &&
        rt.firedSniperIds.has(ev.enemyId)
      ) {
        markDone(rt, 'kill_sniper');
      }
    } else if (rt.drillId === 'barrel_and_truck') {
      // P1-R4-02：将锁道诱导、冲锋借刀、诱撞爆桶与切道闪避严格绑定至当波具体货车 enemyId，移除一切历史追认
      if (ev.type === 'truck_locked') {
        if (Math.abs(ev.playerX) >= 0.55 && laneOfX(ev.playerX) === ev.targetLane) {
          rt.luredTruckLanes.set(ev.enemyId, ev.targetLane);
        }
      }
      if (ev.type === 'barrel_exploded' && ev.source === 'fuel_barrel') {
        const originX = ev.shotOriginX ?? ev.playerX ?? host.playerX;
        const playerAimedLane =
          ev.triggerSource === 'player' &&
          Math.abs(originX) >= 0.55 &&
          Math.sign(originX) === Math.sign(ev.x);
        const luredCollision =
          ev.triggerSource === 'collision' &&
          ev.attackerEnemyId != null &&
          rt.luredTruckLanes.has(ev.attackerEnemyId);
        if (playerAimedLane || luredCollision) {
          markDone(rt, 'explode_barrel');
        }
      }
      if (ev.type === 'squad_damaged' && ev.feedback?.sourceRole === 'cargo_truck') {
        const truckId = ev.sourceEntityId;
        if (ev.feedback.kind === 'precision_dodge') {
          if (truckId != null && rt.chargingTruckIds.has(truckId)) {
            markDone(rt, 'truck_counter');
          }
        } else if (truckId != null) {
          rt.hitTruckIds.add(truckId);
        }
      }
      if (ev.type === 'truck_friendly_fire' && rt.luredTruckLanes.has(ev.enemyId)) {
        markDone(rt, 'truck_counter');
      }
      if (
        ev.type === 'kill_enemy' &&
        ev.role === 'cargo_truck' &&
        ev.enemyId != null &&
        rt.chargingTruckIds.has(ev.enemyId)
      ) {
        const shotX = ev.shotOriginX ?? ev.playerX ?? host.playerX;
        if (ev.killSource !== 'player' || Math.abs(shotX) >= 0.55) {
          markDone(rt, 'truck_counter');
        }
      }
    } else if (rt.drillId === 'shield_and_healer') {
      if (ev.type === 'kill_enemy' && ev.role === 'shieldbot') markDone(rt, 'kill_shield');
      if (ev.type === 'kill_enemy' && ev.role === 'healer_bot') markDone(rt, 'kill_healer');
    } else if (rt.drillId === 'weapons_and_crates') {
      // 严格以玩家完成三选一后的 crate_resolved 为准，禁止军火箱刚碎裂就提前完工（P1-07）
      if (ev.type === 'crate_resolved') markDone(rt, 'open_crate');
      // 仅认可真实武器链式跳跃（arc_coil / 过载加特林 / 链闪模组或协同），禁止浮游电弧无人机单点攻击冒充（P1-R5-01）
      if (ev.type === 'chain_arc' && ev.source === 'weapon_chain') markDone(rt, 'weapon_trait');
      // 全部 4 类军火箱特武（声波炮 / 穿甲重霰弹 / 过载电弧炮 / 追踪微导弹）有效命中均达成实射目标（P2-R4-05）
      if (
        ev.type === 'hit_enemy' &&
        ev.damage > 0 &&
        (ev.visualKind === 'sonic_cannon' ||
          ev.visualKind === 'micro_missile' ||
          ev.visualKind === 'breach_shotgun' ||
          ev.visualKind === 'overload_gatling')
      ) {
        markDone(rt, 'weapon_trait');
      }
    } else if (rt.drillId === 'dam_conduit_emp') {
      if (ev.type === 'breaker_cut') markDone(rt, 'cut_breaker');
      if (ev.type === 'pylon_emp') markDone(rt, 'trigger_emp');
    } else if (rt.drillId === 'sanctuary_mirage_audit') {
      // P1-R3-02：严格校验玩家主动切入假门/幻影/真身对应车道开火，杜绝中线 x=0 宽幅声波炮挂机横扫双侧自动完课
      if (ev.type === 'mirage_revealed' && ev.revealedBy === 'player') {
        const originX = ev.shotOriginX ?? ev.playerX ?? host.playerX;
        if (Math.abs(originX) >= 0.55 && Math.sign(originX) === Math.sign(ev.x)) {
          markDone(rt, 'reveal_mirage');
          if (!rt.relayedOnce) {
            rt.relayedOnce = true;
            host.triggerTrainingRelay('sunian');
          }
        }
      }
      // P1-R2-05 & P1-R3-02：必须由玩家主动火力切至幻影同侧击碎幻影，再切回真身同侧击杀对应配对真身
      if (ev.type === 'kill_enemy' && ev.role === 'prism_weaver' && ev.killSource === 'player') {
        const originX = ev.shotOriginX ?? ev.playerX ?? host.playerX;
        const inTargetLane = Math.abs(originX) >= 0.55 && Math.sign(originX) === Math.sign(ev.x);
        if (ev.isHoloDecoy && ev.enemyId != null && inTargetLane) {
          rt.killedEchoIds.add(ev.enemyId);
        } else if (!ev.isHoloDecoy && ev.pairedWeaverId != null && rt.killedEchoIds.has(ev.pairedWeaverId) && inTargetLane) {
          markDone(rt, 'kill_weaver');
        }
      }
    } else if (rt.drillId === 'overcontrol_burst_drill') {
      if (ev.type === 'overcontrol_burst') {
        markDone(rt, 'trigger_burst');
      }
      if (host.overcontrolBurstTimer > 0) {
        if (ev.type === 'kill_enemy' && ev.role === 'sniper_drone') {
          markDone(rt, 'burst_break');
        }
        if (ev.type === 'gate_flipped') {
          markDone(rt, 'burst_break');
        }
      }
    } else if (rt.drillId === 'boss_act1_route01') {
      if (ev.type === 'boss_part_broken') markDone(rt, 'break_cap');
      if (ev.type === 'boss_phase' && ev.phase === 3) markDone(rt, 'route_p3');
      if (ev.type === 'rail_fire') {
        const hitByRail = events.some(
          (e) =>
            e.type === 'squad_damaged' &&
            e.feedback?.sourceRole === 'boss_railgun' &&
            e.feedback?.kind !== 'precision_dodge',
        );
        if (!hitByRail) markDone(rt, 'route_p3');
      }
    } else if (rt.drillId === 'boss_act2_volt02') {
      if (ev.type === 'boss_part_broken') markDone(rt, 'break_turbine');
      if (ev.type === 'squad_damaged' && ev.feedback?.sourceRole === 'boss_ball_lightning') {
        for (const ball of host.ballLightnings) rt.hitBallIds.add(ball.id);
        for (const id of rt.seenExposedBallIds) rt.hitBallIds.add(id);
      }
    } else if (rt.drillId === 'boss_act3_omni_omega') {
      if (
        ev.type === 'barrel_exploded' &&
        ev.source === 'fuel_barrel' &&
        ev.omegaAnchorStunned === true &&
        ev.omegaAnchorSafeLane !== undefined &&
        (ev.triggerSource === 'player' || ev.triggerSource === 'auto') &&
        host.boss?.bossKind === 'omni99' &&
        host.boss.omniOmega
      ) {
        const originX = ev.shotOriginX ?? ev.playerX ?? host.playerX;
        if (Math.abs(originX) >= 0.55 && laneOfX(originX) === ev.omegaAnchorSafeLane) {
          const nextWindowId = host.boss.omniOmega.breakWindowId;
          if (
            rt.omegaAnchorAuthorizedBossId !== host.boss.bossInstanceId ||
            rt.omegaAnchorAuthorizedWindowId !== nextWindowId
          ) {
            rt.omegaBurstDamage = 0;
          }
          rt.omegaAnchorAuthorizedBossId = host.boss.bossInstanceId;
          rt.omegaAnchorAuthorizedWindowId = nextWindowId;
          markDone(rt, 'omega_anchor');
        }
      }
      if (
        ev.type === 'hit_enemy' &&
        ev.damage > 0 &&
        ev.bossInstanceId !== undefined &&
        ev.bossInstanceId === rt.omegaAnchorAuthorizedBossId &&
        ev.omegaExposeReason === 'anchor_stun' &&
        ev.omegaBreakWindowId !== undefined &&
        ev.omegaBreakWindowId === rt.omegaAnchorAuthorizedWindowId
      ) {
        rt.omegaBurstDamage += ev.damage;
        if (rt.omegaBurstDamage >= 1600) {
          markDone(rt, 'omega_burst');
        }
      }
    } else if (isEliteDrill(rt.drillId)) {
      // P1-R2-02 & P1-R3-01 & P1-R3-02：全部 6 门精英课严格消费当步增量事件与主动破防有效伤害
      if (ev.type === 'elite_attack_resolved') {
        rt.lastEliteAttackHitPlayer = ev.hitPlayer && !precisionDodgeThisTick;
        if (rt.drillId === 'elite_1_1_drill' && (ev.dodged || precisionDodgeThisTick) && !rt.lastEliteAttackHitPlayer) {
          markDone(rt, 'elite_counter');
        } else if (rt.drillId === 'elite_1_2_drill' && ev.stunnedByObstacle) {
          markDone(rt, 'elite_counter');
        } else if (
          rt.drillId === 'elite_3_2_drill' &&
          (ev.dodged || precisionDodgeThisTick) &&
          !rt.lastEliteAttackHitPlayer
        ) {
          markDone(rt, 'elite_counter');
        }
      }
      if (ev.type === 'elite_shield_broken') {
        if (
          (rt.drillId === 'elite_1_2_drill' && ev.reason === 'lane_escape') ||
          (rt.drillId === 'elite_2_2_drill' && ev.reason === 'lane_escape')
        ) {
          markDone(rt, 'elite_counter');
        } else if (
          rt.drillId === 'elite_3_1_drill' &&
          ev.reason === 'decoy_dispel' &&
          ev.attackSource === 'player' &&
          ev.shotOriginX !== undefined &&
          ev.decoySide !== undefined &&
          Math.abs(ev.shotOriginX) >= 0.55 &&
          laneOfX(ev.shotOriginX) === ev.decoySide
        ) {
          // 仅认可在假身同侧由玩家主动发出的声波破幻，授权该次弱点窗口的有效伤害累计（P1-R4-01）
          rt.authorizedHoloDispelBossId = ev.bossInstanceId;
          markDone(rt, 'elite_counter');
        }
      }
      if (
        rt.drillId === 'elite_2_1_drill' &&
        (ev.type === 'breaker_cut' || ev.type === 'pylon_emp' || ev.type === 'boss_shield_broken')
      ) {
        markDone(rt, 'elite_counter');
      }
      if (ev.type === 'hit_enemy' && ev.eliteVariant && ev.eliteWindowOpen && ev.damage > 0) {
        let allowEliteDamage = true;
        if (rt.drillId === 'elite_3_1_drill') {
          const validFlankHit =
            ev.attackSource === 'player' &&
            ev.shotOriginX !== undefined &&
            Math.abs(ev.shotOriginX) >= 0.55 &&
            ev.decoySide !== undefined &&
            laneOfX(ev.shotOriginX) !== ev.decoySide;
          const validDispelWindowHit =
            ev.weakpointExposed === true &&
            ev.bossInstanceId != null &&
            rt.authorizedHoloDispelBossId === ev.bossInstanceId;
          allowEliteDamage = validFlankHit || validDispelWindowHit;
        }
        if (allowEliteDamage) {
          rt.eliteWindowDamage += ev.damage;
          if (
            rt.drillId === 'elite_1_1_drill' &&
            ev.eliteVariant === 'elite_1_1_twin_shield' &&
            (ev.eliteHitMult ?? 0) >= 1.9 &&
            !rt.lastEliteAttackHitPlayer
          ) {
            markDone(rt, 'elite_counter');
          }
          if (rt.drillId === 'elite_3_1_drill' && ev.eliteVariant === 'elite_3_1_holo_sentinel') {
            markDone(rt, 'elite_counter');
          }
          if (rt.initialBossHp > 0 && rt.eliteWindowDamage >= rt.initialBossHp * 0.35) {
            markDone(rt, 'elite_damage');
          }
        }
      }
    }
  }

  // 基于精确实体状态的必要补充判定（不引入任何间接状态误判）
  if (rt.drillId === 'barrel_and_truck') {
    for (const e of host.enemies) {
      if (e.role === 'cargo_truck' && e.truckState === 'charging' && rt.luredTruckLanes.has(e.id)) {
        rt.chargingTruckIds.add(e.id);
        const luredLane = rt.luredTruckLanes.get(e.id)!;
        if (
          e.z > 2.2 &&
          !rt.hitTruckIds.has(e.id) &&
          Math.abs(host.playerX) >= 0.55 &&
          laneOfX(host.playerX) !== luredLane
        ) {
          markDone(rt, 'truck_counter');
        }
      }
    }
  } else if (rt.drillId === 'weapons_and_crates') {
    if (host.enemies.some((e) => !e.dead && e.role === 'cargo_truck' && e.charging && (e.stunTimer ?? 0) > 0)) {
      markDone(rt, 'weapon_trait');
    }
  } else if (rt.drillId === 'boss_act1_route01' && host.boss) {
    const broken = (host.boss.capLeftBroken ? 1 : 0) + (host.boss.capRightBroken ? 1 : 0);
    if (broken >= 1) markDone(rt, 'break_cap');
    if (broken >= 2 || host.boss.phase === 3 || host.boss.phase === 'liberating') markDone(rt, 'route_p3');
  } else if (rt.drillId === 'boss_act2_volt02' && host.boss) {
    // 严格校验球形闪电单侧接地暴露且未被雷球命中/护盾硬扛（P1-06）
    const activeIds = new Set<number>();
    for (const ball of host.ballLightnings) {
      activeIds.add(ball.id);
      if (ball.locked && host.boss.voltWindow === 'exposed') {
        rt.seenExposedBallIds.add(ball.id);
      }
    }
    for (const id of Array.from(rt.seenExposedBallIds)) {
      if (!activeIds.has(id)) {
        rt.seenExposedBallIds.delete(id);
        if (!rt.hitBallIds.has(id)) {
          markDone(rt, 'dodge_ball');
        }
      }
    }
    if (host.boss.capLeftBroken || host.boss.capRightBroken) {
      markDone(rt, 'break_turbine');
    }
  } else if (rt.drillId === 'boss_act3_omni99' && host.boss) {
    if (host.boss.metaPlaque?.shattered) {
      markDone(rt, 'shatter_plaque');
    }
    if (host.boss.masterSwitch?.pulled || host.boss.phase === 'liberating') markDone(rt, 'pull_switch');
  }
}

export function getTrainingDrillSnapshot(rt: TrainingDrillRuntime | null, elapsed: number): TrainingDrillSnapshot | null {
  if (!rt) return null;
  const def = TRAINING_DRILL_MAP[rt.drillId];
  return {
    drillId: rt.drillId,
    ...(rt.focusEntryId ? { focusEntryId: rt.focusEntryId } : {}),
    order: def.order,
    code: def.code,
    title: def.title,
    coachTip: def.coachTip,
    objectives: rt.objectives.map((o) => ({ ...o })),
    completed: rt.completed,
    elapsedSec: rt.completedElapsedSec ?? Math.max(0, elapsed - rt.startedAt),
  };
}
