import type { DomainId, SquadId, WeaponId } from '../content/types';
import type { WeaponModuleId } from '../content/campaign';
import type { CombatDamageFeedback, ProjectileVisualKind } from './combatFeedback';

export type GamePhase =
  | 'playing'
  | 'checkpoint'
  | 'boss_intro'
  | 'boss_fight'
  | 'victory'
  | 'defeat';

export type RouteBranchId = 'cargo_risk' | 'maintenance_steady' | 'overclock_rush' | 'armory_prep';

export interface RouteChoice {
  id: RouteBranchId;
  title: string;
  tag: string;
  desc: string;
  riskLevel: 'high' | 'steady';
}

export type GateKind = 'troop_add' | 'troop_mul' | 'protocol_buff' | 'overclock_contract';

export interface GateEntity {
  id: number;
  pairId: number;
  lane: number;
  laneCount: number;
  x: number;
  width: number;
  z: number;
  kind: GateKind;
  /** 正数为蓝门，负数为可射击翻蓝的红门；协议/超频门使用 protocolId */
  value: number;
  initialValue: number;
  /** 射击累计进度（每满 1 点使红/蓝门数值 +1，超过过载阈值升格金门） */
  chargeAccum: number;
  chargeStepHp: number;
  isOverclocked: boolean;
  flippedFromRed: boolean;
  protocolId?: string;
  label: string;
  subLabel?: string;
  consumed: boolean;
  hitFlash: number;
}

export type EnemyKind = 'drone' | 'shieldbot' | 'heavy_mech' | 'capacitor';

export interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  x: number;
  z: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  troopDamage: number;
  /** 403 自适应盾卫专属：当前锁盾朝向（-1 左 / 0 中 / 1 右）与蓄力计时 */
  shieldLane: number;
  shieldTrackTimer: number;
  shieldLocked: boolean;
  hitFlash: number;
  stunTimer: number;
  dead: boolean;
}

export type PropKind = 'weapon_crate' | 'fuel_barrel' | 'container';

export interface PropEntity {
  id: number;
  kind: PropKind;
  lane: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  hp: number;
  maxHp: number;
  rewardWeaponId?: WeaponId;
  hitFlash: number;
  destroyed: boolean;
}

export interface ProjectileEntity {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  pierceLeft: number;
  color: string;
  isCrit: boolean;
  isTurret: boolean;
  isMissile: boolean;
  isWave: boolean;
  radius: number;
  life: number;
}

export interface TurretEntity {
  id: number;
  x: number;
  z: number;
  life: number;
  maxLife: number;
  fireCooldown: number;
}

export interface HazardWarning {
  id: number;
  lane: number;
  x: number;
  width: number;
  zStart: number;
  zEnd: number;
  timer: number;
  duration: number;
  kind: 'container_drop' | 'laser_sweep';
  resolved: boolean;
}

export interface BossState {
  active: boolean;
  code: string;
  name: string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  shieldActive: boolean;
  shieldLane: number;
  shieldTrackTimer: number;
  capacitorIds: number[];
  attackTimer: number;
  gateSpawnTimer: number;
  stunTimer: number;
  phaseInvulnTimer: number;
  hitFlash: number;
  overheatRatio: number;
}

export interface SquadFormationBreakdown {
  totalTroops: number;
  mechs: number;
  elites: number;
  soldiers: number;
}

export type SimEvent =
  | {
      type: 'fire';
      x: number;
      weaponId: WeaponId;
      isBurst?: boolean;
      visualKind?: ProjectileVisualKind;
      /** 双持微冲只读齐射奇偶（0=左枪口，1=右枪口），跨帧率与整轮提前消亡保持一致 */
      readonly volleyParity?: 0 | 1;
    }
  | {
      type: 'hit_enemy';
      /** 只有具备独立敌兵模型的命中才关联实体。 */
      enemyId?: number;
      x: number;
      z: number;
      damage: number;
      crit: boolean;
      shielded?: boolean;
      visualKind?: ProjectileVisualKind;
      /** 精英/首领命中归因元数据（用于演练场精确验证破防有效伤害） */
      bossInstanceId?: number;
      eliteVariant?: string;
      eliteWindowOpen?: boolean;
      eliteHitMult?: number;
      shotOriginX?: number;
      attackSource?: 'player' | 'turret' | 'auto';
      decoySide?: 0 | 1;
      weakpointExposed?: boolean;
      /** OMNI Ω 第四阶段奇点核心受击窗口归因（演练场精确绑定 1.85x 破锚窗口，排除杂兵暴击与闪避窗口） */
      omegaExposeReason?: 'anchor_stun' | 'perfect_dodge';
      omegaBreakWindowId?: number;
    }
  | {
      type: 'kill_enemy';
      x: number;
      z: number;
      kind: EnemyKind;
      enemyId?: number;
      role?: string;
      isHoloDecoy?: boolean;
      pairedWeaverId?: number;
      killSource?: 'player' | 'turret' | 'auto';
      /** 事件发生瞬间的玩家与发射横坐标（跨帧率确定性演练判定使用，P1-R3-01 / P1-R3-02） */
      playerX?: number;
      shotOriginX?: number;
    }
  | { type: 'gate_hit'; x: number; z: number; value: number; isRed: boolean }
  | { type: 'gate_flipped'; gateId?: number; x: number; z: number; newValue: number; overclocked: boolean }
  | {
      type: 'gate_entered';
      gateId?: number;
      x: number;
      z: number;
      playerX?: number;
      positive: boolean;
      label: string;
      overclocked?: boolean;
      overclockExtended?: boolean;
      gateKind?: 'add' | 'mul' | 'bribe' | 'gold' | 'red' | 'mirage';
      /** 本次过门实际增减的兵力值（受 99 上限约束），额外遗物奖励和实际战损单独结算。 */
      delta?: number;
    }
  | {
      type: 'relic_granted';
      x: number;
      z: number;
      /** 满槽且未抽取具体遗物时，使用空 ID 和 0 级表示直接转化。 */
      relicId: string;
      name: string;
      level: number;
      shortEffect: string;
      converted?: boolean;
    }
  | { type: 'prop_blocked'; x: number; z: number }
  | {
      type: 'chain_arc';
      x1: number;
      z1: number;
      x2: number;
      z2: number;
      /** 电弧事件来源：严格区分武器链闪与浮游电弧无人机/炮台电网/敌方电击，供演练精准判定（P1-R5-01） */
      source?: 'weapon_chain' | 'arc_drone' | 'turret_grid' | 'enemy_effect';
    }
  | { type: 'crate_broken'; x: number; z: number; weaponId?: WeaponId; weaponChanged?: boolean }
  | {
      type: 'crate_resolved';
      x: number;
      z: number;
      choice: 'equip' | 'extract_module' | 'salvage';
      weaponId: WeaponId;
      moduleId: WeaponModuleId;
      weaponChanged: boolean;
      moduleOverclocked: boolean;
      troopsAdded: number;
      overclockExtended: boolean;
    }
  | { type: 'obstacle_broken'; x: number; z: number; kind: 'container_block' | 'cctv_camera' | 'gold_convoy' | 'shield_plate' }
  | {
      type: 'barrel_exploded';
      x: number;
      z: number;
      radius: number;
      playerX?: number;
      shotOriginX?: number;
      source?: 'fuel_barrel' | 'cargo_truck' | 'convoy' | 'boss' | 'estop';
      triggerSource?: 'player' | 'turret' | 'auto' | 'collision';
      /** 货车撞爆油桶时关联发起冲锋的货车实体 ID（P1-R4-02） */
      attackerEnemyId?: number;
      /** OMNI Ω 第四阶段奇点过载锚引爆归因（绑定所属裁决轮次、安全道与是否成功瘫痪） */
      omegaAnchorCycle?: number;
      omegaAnchorSafeLane?: 0 | 1;
      omegaAnchorStunned?: boolean;
    }
  | { type: 'squad_promoted'; x: number; z: number; mechs: number }
  | {
      type: 'squad_damaged';
      x: number;
      z: number;
      lost: number;
      shielded: boolean;
      sourceEntityId?: number;
      feedback?: CombatDamageFeedback;
    }
  | { type: 'lane_switched'; x: number; fromLane: number; toLane: number; burst: boolean }
  | { type: 'turret_deployed'; x: number; z: number }
  | { type: 'shockwave'; x: number; z: number; color: string; radius: number; protocol?: boolean }
  | { type: 'boss_entry' }
  | { type: 'boss_phase'; phase: 1 | 2 | 3 | 4 }
  | { type: 'boss_part_broken'; x: number; z: number; part: 'left_cap' | 'right_cap' }
  | { type: 'boss_stunned'; x: number; z: number }
  | { type: 'boss_shield_broken'; x: number; z: number }
  | { type: 'rail_charge'; lane: 0 | 1 }
  | { type: 'rail_fire'; lane: 0 | 1 }
  | { type: 'omni_ring_burst'; lane: 0 | 1; omega?: boolean }
  | { type: 'liberation' }
  | { type: 'arc_conduit_zap'; lane: 0 | 1 }
  | { type: 'breaker_cut'; x: number; z: number; lane: 0 | 1 }
  | { type: 'pylon_emp'; x: number; z: number; radius: number }
  | {
      type: 'mirage_revealed';
      x: number;
      z: number;
      playerX?: number;
      shotOriginX?: number;
      revealedBy?: 'player' | 'turret' | 'auto' | 'relay';
    }
  | { type: 'ally_relay'; ally: 'couriers' | 'electricians' | 'tieshu' | 'sunian'; label: string }
  | { type: 'meta_plaque_shattered'; x: number; z: number }
  | { type: 'master_switch_pulled' }
  | { type: 'patch_pushed'; code: string; title: string }
  | { type: 'mutex_claimed'; mutexGroupId: number; winner: 'gate' | 'prop'; playerX?: number }
  | { type: 'sniper_fired'; enemyId: number; shotIndex: number; hitPlayer: boolean }
  | {
      type: 'elite_attack_resolved';
      bossInstanceId: number;
      variant: string;
      hitPlayer: boolean;
      dodged: boolean;
      stunnedByObstacle?: boolean;
      stunnedByMiss?: boolean;
    }
  | {
      type: 'elite_shield_broken';
      bossInstanceId: number;
      variant: string;
      reason: 'lane_escape' | 'decoy_dispel' | 'breaker_cut' | 'pylon_emp';
      playerX?: number;
      shotOriginX?: number;
      attackSource?: 'player' | 'turret' | 'auto';
      decoySide?: 0 | 1;
    }
  | { type: 'truck_locked'; enemyId: number; targetLane: 0 | 1; playerX: number }
  | { type: 'truck_friendly_fire'; enemyId: number; victimRole: string; playerX: number }
  | { type: 'overcontrol_ready'; x: number; z: number }
  | { type: 'overcontrol_burst'; x: number; z: number; duration: number }
  | { type: 'voice'; lineId: string }
  | { type: 'segment_clear'; segment: number }
  | { type: 'victory' }
  | { type: 'defeat' };

export interface SimSnapshot {
  domainId: DomainId;
  squadId: SquadId;
  phase: GamePhase;
  segment: 1 | 2 | 3;
  segmentProgress: number;
  laneCount: 2 | 3;
  roadHalfWidth: number;
  scrollDistance: number;
  elapsed: number;
  playerX: number;
  targetX: number;
  playerTilt: number;
  currentLane: number;
  troopCount: number;
  formation: SquadFormationBreakdown;
  frontShields: number;
  weaponId: WeaponId;
  activeBlueprints: Record<string, number>;
  dashBoostTimer: number;
  frenzyTimer: number;
  critBoostTimer: number;
  comboCount: number;
  gatesFlipped: number;
  kills: number;
  boss: BossState | null;
  checkpointBlueprints: string[];
  checkpointRoutes: RouteChoice[];
  gates: readonly GateEntity[];
  enemies: readonly EnemyEntity[];
  props: readonly PropEntity[];
  projectiles: readonly ProjectileEntity[];
  turrets: readonly TurretEntity[];
  warnings: readonly HazardWarning[];
  intensity: number;
}
