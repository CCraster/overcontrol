import {
  ACT_COMBAT_VOICES,
  STAGE_VOICES,
  resolveStageStartVoice,
  resolveStageIntroVoice,
  resolveStageClearVoice,
  type CombatVoiceCue,
} from '../content/stageVoices';
import {
  ASCENSION_PATCH_CONFIGS,
  COMBAT_INTENSITY_MAP,
  CONTENT_VERSION,
  MECHANIC_COUNTER_RULES,
  RULESET_VERSION,
  getWeaponDisplayName,
  type CombatIntensity,
  type WeaponModuleId,
  OMNI_TARGETED_PATCH_MAP,
  PLAYABLE_SQUAD_MAP,
  STAGE_MAP,
  createDefaultRunConfig,
  type ActCarryOverSupply,
  type StageGameplayFormatId,
  type ActId,
  type StageId,
  type EncounterId,
  type RunConfig,
  type RunMode,
  type UltimateModId,
  type OmniTargetedPatchId,
  type ExtendedRelicId,
} from '../content/campaign';
import type { OmniBehaviorProfile } from '../storage/saveStore';
import {
  CAMPAIGN_INHERITED_BOSS_HP_SCALE,
  CAMPAIGN_INHERITED_ENEMY_HP_SCALE,
  CAMPAIGN_MAX_ENTRY_AEGIS,
  type CampaignCarryOverConfig,
} from '../campaign/progression';
import { BoundedPacingDirector } from './director/pacingDirector';
import {
  evaluateActSpeciesHit,
  getActSpeciesDisplayName,
  isShieldFacingProjectile,
  overloadNearbyCoilSentinels,
  resolveActBaseSpecies,
  stepActSpeciesBehavior,
  type M1EnemySpecies,
} from './enemies/actEnemies';
import {
  BattleTelemetryTracker,
  type BattleTelemetrySnapshot,
  type TelemetryLiveCounts,
} from './battleTelemetry';
import {
  buildCombatDamageFeedback,
  type ProtectionKind,
  computeCombatPrimarySalvoCount,
  resolvePlayerWeaponVisualKind,
  type CombatDamageFeedback,
  type ProjectileVisualKind,
} from './combatFeedback';
import { evaluateBattleScore } from './scoring';
import type {
  DebugDamageCaseId,
  DebugPhasePresetId,
  DebugSpawnId,
  DebugTimeScale,
} from '../debug/scenarios';
import {
  DamageTelemetryTracker,
  type DamageRecord,
  type DamageTelemetrySummary,
  type DamageSourceRole,
  type DefenseType,
} from './damageHistory';
import {
  Arena,
  laneOf,
  moveGate,
  sweptGateTime,
  type ArcConduit,
  type SurgePylon,
  type BallLightning,
  type StormZone,
  type ActiveRelay,
  type ArcDrone,
  type Lane,
} from './encounters/arena';
import {
  eliteHitMultiplier,
  eliteProfile,
  initElite,
  prepareCrusher,
  stepElite,
  dispelDecoy,
  type EliteState,
} from './encounters/elites';
import { hitTurbine, rotateTurbines, stepVolt } from './encounters/volt02';
import {
  aimSeal,
  createOmniOmegaState,
  offerPlaque,
  hitOmni,
  createOmniDataRings,
  hitOmniOmega,
  openSwitch,
  pullSwitch,
  releaseSwitch,
  stepOmniOmega,
  stepReplay,
  stepRings,
  trySwitch,
  type MetaPlaque,
  type DataRing,
  type OmniOmegaState,
  type OmniRingAttack,
  type MasterSwitch,
} from './encounters/omni99';
import type { WeaponId } from '../content/types';
import { TRAINING_DRILL_MAP, type TrainingDrillId } from '../content/tacticalArchive';
import {
  createTrainingDrillRuntime,
  getTrainingDrillSnapshot,
  stepTrainingDrill,
  type TrainingDrillRuntime,
  type TrainingDrillSimHost,
  type TrainingDrillSnapshot,
} from './trainingDrills';
import {
  M1_ALL_PROTOCOLS,
  DAM_PROTOCOL,
  TEMPLE_PROTOCOL,
  M1_BUILD_STATS,
  M1_CORE_BUILDS,
  M1_RELIC_BY_ID,
  M1_RELIC_DEFS,
  CAMPAIGN_RELIC_POOLS,
  RUN_RELIC_DEFS,
  RUN_RELIC_SLOTS,
  getProtocolChoicesForAct,
  getProtocolOptionById,
  isScanBeat,
  RELAY_ORDER,
  RELAY_BEATS,
  type RelayHero,
  M1_SYNERGY_CARDS,
  MAX_RUN_RELIC_SLOTS,
  M1RunDirector,
  resolveDuoSynergy,
  type DirectorGateConfig,
  type M1CoreBuildId,
  type M1DuoSynergyDef,
  type M1DuoSynergyId,
  type M1MutatorId,
  type M1ProtocolId,
  type M1ProtocolOption,
  type M1RelicDef,
  type M1RelicId,
  type M1RunMutator,
  type M1SpecialEnemyRole,
  type M1StartingSquadId,
  type M1SynergyId,
} from './m1Director';
import { createSeededRng } from './m1Director';
import { analyzeOmniBehavior, prepareBattleConfig } from './run/overcontrolRun';
import type { EnemyKind, SimEvent } from './types';

export type {
  M1CoreBuildId,
  M1DuoSynergyDef,
  M1DuoSynergyId,
  M1MutatorId,
  M1ProtocolId,
  M1ProtocolOption,
  M1RelicDef,
  M1RelicId,
  M1RunMutator,
  M1SpecialEnemyRole,
  M1StartingSquadId,
  M1SynergyId,
};
export {
  M1_ALL_PROTOCOLS as M1_PROTOCOL_OPTIONS,
  M1_BUILD_STATS,
  M1_CORE_BUILDS,
  M1_RELIC_DEFS,
  M1_SYNERGY_CARDS,
  MAX_RUN_RELIC_SLOTS,
  resolveDuoSynergy,
};

export type {
  RunConfig,
  OmniBehaviorProfile,
  DamageRecord,
  DamageTelemetrySummary,
  ArcConduit,
  SurgePylon,
  BallLightning,
  StormZone,
  ActiveRelay,
  ArcDrone,
  EliteState,
  MetaPlaque,
  DataRing,
  OmniOmegaState,
  MasterSwitch,
};
import { evaluateRunAchievements } from './achievements';
export { evaluateRunAchievements };
export interface CampaignRunConfig extends RunConfig {
  /** 幕间报告选择的车道和反制结果。 */
  patchLane?: Lane;
  mitigatedPatch?: OmniTargetedPatchId;
  metroUses?: number;
  remainingEstops?: number;
}
export type M1RunStatus = 'ready' | 'playing' | 'choosing' | 'paused' | 'victory' | 'defeat';
export type M1BossPhase = 'entering' | 1 | 'to_phase2' | 2 | 'to_phase3' | 3 | 'to_phase4' | 4 | 'liberating';
export type M1DefeatCause =
  | 'arc_conduit'
  | 'boss_ball_lightning'
  | 'boss_storm_strike'
  | 'mirage_gate'
  | 'elite_attack'
  | 'boss_omni_ring'
  | 'laser_wall'
  | 'cargo_truck'
  | 'sniper_drone'
  | 'boss_railgun'
  | 'red_gate'
  | 'container_block'
  | 'enemy_swarm';

export interface M1Gate {
  actualValue?: number;
  displayedValue?: number;
  revealState?: 'normal' | 'disguised' | 'revealed';
  revealHits?: number;
  moving?: { speed: number; minX: number; maxX: number; dir: -1 | 1; locked: boolean; prevX: number };
  id: number;
  pairId: number;
  lane: 0 | 1;
  x: number;
  z: number;
  width: number;
  value: number;
  initialValue: number;
  kind: 'add' | 'mul' | 'bribe';
  chargeAccum: number;
  chargeStepHp: number;
  flippedFromRed: boolean;
  tutorial?: DirectorGateConfig['tutorial'];
  overclocked: boolean;
  label: string;
  subLabel: string;
  consumed: boolean;
  hitFlash: number;
  mutexGroupId?: number;
  mutexLocked?: boolean;
}

export interface M1Enemy {
  /** 起跳前公布落点，进度过半时切换碰撞车道。 */
  leapTargetLane?: Lane | null;
  leapProgress?: number;
  wardenPulseProgress?: number;
  isHoloDecoy?: boolean;
  pairedWeaverId?: number;
  auditTargetLane?: Lane | null;
  auditLockProgress?: number;
  predictedLane?: Lane | null;
  isDecoy?: boolean;
  stunTimer?: number;
  vulnerability?: number;
  earlyShift?: boolean;
  scanned?: boolean;
  id: number;
  kind: EnemyKind;
  role: M1SpecialEnemyRole;
  /** M4 分幕物种标识（第一幕蜘蛛/盾卫，第二幕浮艇兵/绝缘重盾卫，第三幕浮游刃/律法重盾卫） */
  species?: M1EnemySpecies;
  speciesOverloadTimer?: number;
  phaseCloakActive?: boolean;
  speciesShieldTimer?: number;
  x: number;
  z: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  troopDamage: number;
  scale: number;
  shieldActive: boolean;
  shieldHp: number;
  shieldMaxHp: number;
  shieldLane: -1 | 1;
  /** 确定性 60Hz 驱动的 403 盾牌视觉朝向（-0.34 .. +0.34 rad），渲染与受击判定共同消费（P1-10） */
  shieldVisualYaw: number;
  shieldTrackTimer: number;
  sniperLockProgress: number;
  sniperTargetLane: 0 | 1 | null;
  craneDropTimer: number;
  craneDropped: boolean;
  healTargetId: number | null;
  healTargetX: number;
  healTargetZ: number;
  chargeTimer: number;
  charging: boolean;
  truckState: 'approach' | 'tracking' | 'locked' | 'charging';
  truckTargetLane: 0 | 1;
  truckLockProgress: number;
  hitFlash: number;
  dead: boolean;
  /** 特殊机制怪招牌动作是否已触发（用于防秒杀重甲解除与演练/统计判定） */
  mechanicTriggered?: boolean;
  /** 特殊机制施放后的破招易伤窗口（>0 时承受 1.55x 暴击反杀伤害） */
  mechanicExposedTimer?: number;
  /** 200 维修机累计有效治疗友军时长（达到 0.45s 视为已现形触发机制并解除护膜） */
  healActiveSec?: number;
  /** 401 狙击无人机本实体累计开火次数（用于演练场逐次校验狙击闪避） */
  sniperShotCount?: number;
}

type EnemyDamageSource =
  | 'projectile'
  | 'missile_splash'
  | 'chain'
  | 'kill_burst'
  | 'support_aoe'
  | 'barrel'
  | 'truck_ram'
  | 'estop'
  | 'relay'
  | 'pylon_emp';

export type M1PropKind =
  | 'fuel_barrel'
  | 'weapon_crate'
  | 'laser_wall'
  | 'container_block'
  | 'gold_convoy'
  | 'cctv_camera'
  | 'breaker_switch'
  | 'surge_pylon'
  | 'mirror_decoy'
  | 'meta_plaque'
  | 'master_switch';

export interface M1Prop {
  linkedConduitId?: number;
  charge?: number;
  id: number;
  kind: M1PropKind;
  lane: 0 | 1;
  x: number;
  z: number;
  width: number;
  hp: number;
  maxHp: number;
  rewardWeaponId?: WeaponId;
  hitFlash: number;
  destroyed: boolean;
  triggered: boolean;
  mutexGroupId?: number;
  mutexLocked?: boolean;
  /** OMNI Ω 第四阶段奇点过载锚所属裁决轮次与安全车道（防拉闸后挂机自动破锚白赢） */
  omegaAnchorCycle?: number;
  omegaAnchorSafeLane?: 0 | 1;
}

export type M1ProjectileSource = 'player' | 'turret' | 'auto';

export type WeaponCrateChoice = 'equip' | 'extract_module' | 'salvage';
export interface WeaponCrateOffer {
  weaponId: WeaponId;
  moduleId: WeaponModuleId;
}

export interface M1Projectile {
  /** 主武器在发射时记录加成，飞行途中换装不影响已有弹丸。 */
  overclocked?: boolean;
  modules?: readonly WeaponModuleId[];
  /** 新月刃与声波炮共用 wave 外形，协议增益按发射来源判定。 */
  isCrescent?: boolean;
  weaponId?: WeaponId;
  firedTick?: number;
  id: number;
  x: number;
  y: number;
  z: number;
  /** 发射时的横向源坐标，用于 403 盾卫按真实来弹方向判定挡盾而非玩家瞬时位置 */
  originX?: number;
  vx: number;
  vz: number;
  damage: number;
  kind: 'cyan' | 'gold' | 'mech' | 'dash' | 'missile' | 'wave' | 'flak';
  /** 独立渲染与命中表现类型：发射瞬间定格，切换武器或修改外观绝不影响 combat weaponId / source 判定 */
  visualKind?: ProjectileVisualKind;
  /** 双持微冲齐射只读表现奇偶（0/1）：与开火事件同源绑定，杜绝跨帧率或整轮消亡导致的队列错位 */
  readonly volleyParity?: 0 | 1;
  /** 导弹等按生命周期驱动弧线姿态的弹丸真实初始寿命（区分主武器/铁叔接力 0.92s 与反制弹 1.30s） */
  readonly maxLife?: number;
  /** 弹道来源：区分玩家主动主武器、路侧自动炮台与其他自动伤害（Boss P3 反制油桶仅响应 player） */
  source: M1ProjectileSource;
  pierceLeft: number;
  life: number;
  /** 已命中的目标实体 ID 集合，防止同一发穿透弹跨帧重复伤害同一目标或门 */
  hitIds?: number[];
}

export interface M1Turret {
  id: number;
  side: -1 | 1;
  x: number;
  z: number;
  aimX: number;
  aimZ: number;
  life: number;
  maxLife: number;
  fireCooldown: number;
  nextBarrel: 0 | 1;
  recoil: [number, number];
}

export interface M1Afterimage {
  id: number;
  x: number;
  z: number;
  tilt: number;
  life: number;
  maxLife: number;
}

export interface M1BossState {
  encounterId: EncounterId;
  bossInstanceId: number;
  isActBoss: boolean;
  bossPhaseLocked?: boolean;
  voltWindow?: 'powered' | 'tracking' | 'split' | 'storm' | 'exposed' | 'grounded';
  energizedLane?: Lane;
  exposedLane?: Lane;
  bossKind: 'route01' | 'volt02' | 'omni99' | 'elite';
  tacticRevision: number;
  turbineAngle?: number;
  podLeftX?: number;
  podLeftZ?: number;
  podRightX?: number;
  podRightZ?: number;
  metaPlaque?: MetaPlaque | null;
  dataRings?: readonly DataRing[];
  masterSwitch?: MasterSwitch | null;
  /** OMNI Ω 第四阶段奇点暴走状态（假断电反转觉醒） */
  omniOmega?: OmniOmegaState | null;
  /** 转阶段临场爆闪衰减计时（1 -> 0），供三幕 Boss 视觉震颤、色偏与冲击演出共用 */
  phaseTransitionFlash?: number;
  phaseTransitionPhase?: 2 | 3 | 4;
  eliteState?: EliteState | null;
  /** OMNI 首轮重演的激光封锁，撤出预警区后解除。 */
  replayLaserLane?: Lane;
  active: boolean;
  code: string;
  name: string;
  phase: M1BossPhase;
  phaseTimer: number;
  phaseProgress: number;
  entryProgress: number;
  liberationBlend: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  shieldLane: -1 | 1;
  /** 确定性 60Hz 驱动的偏转盾实体横坐标（-2.32 .. +2.32），渲染与受击判定共同消费 */
  shieldVisualX: number;
  shieldTrackTimer: number;
  // 二阶段左右可独立瞄准打爆的散热电容舱！
  capLeftHp: number;
  capLeftMaxHp: number;
  capLeftBroken: boolean;
  capLeftHitFlash: number;
  capRightHp: number;
  capRightMaxHp: number;
  capRightBroken: boolean;
  capRightHitFlash: number;
  stunTimer: number;
  hitFlash: number;
  attackTimer: number;
  railTelegraphLane: 0 | 1 | null;
  railTelegraphProgress: number;
  railBeamFlash: number;
  railBeamLane: 0 | 1 | null;
  /** OMNI v9.9 二阶段独立数据环收束攻击状态（独立于单枚数据环生命周期，不与 ROUTE 轨道炮共用事件）。 */
  ringAttack?: OmniRingAttack;
  armorDetached: boolean;
  elapsedInBoss: number;
  p1Attacks: number;
  p1GatesSpawned: number;
  p2Attacks: number;
  p3Attacks: number;
  railCharges: number;
  railFires: number;
  railInterrupts: number;
  railDodges: number;
  phase1Time: number;
  phase2Time: number;
  phase3Time: number;
  p3FollowupTimer: number;
  p3FollowupLane: 0 | 1 | null;
}

export interface M1Callout {
  id: number;
  x: number;
  y: number;
  z: number;
  text: string;
  tone: 'cyan' | 'gold' | 'red' | 'mech';
  /** squad 由主角旁的独立漫画牌展示，保留原浮字编号和队列顺序。 */
  category?: 'boss_major' | 'boss_tactic' | 'combat' | 'squad';
  /** 生成时刻绑定的 Boss 战术状态复合键（P1-16：防止多逻辑步帧内护盾换边后旧指令被覆写为新状态键） */
  tacticKey?: string;
}

export interface M1Formation {
  totalTroops: number;
  mechs: number;
  soldiers: number;
}

export interface M1EventBanner {
  tutorial?: boolean;
  text: string;
  tone: 'cyan' | 'gold' | 'red';
}

export interface M1RelicSummary {
  id: M1RelicId;
  name: string;
  level: number;
  triggers: number;
  shortEffect: string;
}

export interface M1Snapshot {
  stageFormat: {
    id: StageGameplayFormatId;
    tag: string;
    hasMechanicMeter: boolean;
    meterLabel: string;
    meterRatio: number;
    meterValueText: string;
    activeAlert: string | null;
  };
  carryOverBadge: string | null;
  readonly workshopLevels?: Readonly<RunConfig['workshopLevels']>;
  /** 仅启用战前遗物工具箱时提供本局实际发放层数（0 = 槽满未发，1 = Lv.1，2 = Lv.2）。 */
  pouchRelicGrants?: number;
  runId: string;
  earnedAchievements: string[];
  breakersCut: number;
  miragesRevealed: number;
  stageId: StageId;
  actId: ActId;
  runMode: RunMode;
  ascensionLevel: 0 | 1 | 2 | 3 | 4 | 5;
  combatIntensity: CombatIntensity;
  /** 引擎当前生效的预警时长缩放系数（合并怀表遗物与高压协议，供渲染端精准同步地面预警余时） */
  warningScale?: number;
  /** 每日结算使用部署时的题目身份，局中热更新只改变 activeTargetedPatches。 */
  readonly initialTargetedPatches: OmniTargetedPatchId[];
  readonly challengeId?: string;
  readonly rulesetVersion: string;
  readonly contentVersion: string;
  activeTargetedPatches: readonly OmniTargetedPatchId[];
  mitigatedPatch?: OmniTargetedPatchId;
  activeUltimateMods: readonly UltimateModId[];
  hotfixBanner: { code: string; title: string; desc: string } | null;
  damageSummary: DamageTelemetrySummary;
  arcDrone: ArcDrone | null;
  activeRelays: readonly ActiveRelay[];
  arcConduits: readonly ArcConduit[];
  surgePylons: readonly SurgePylon[];
  ballLightnings: readonly BallLightning[];
  stormZones: readonly StormZone[];
  permanentWeaponId: WeaponId;
  pendingCrateChoice: WeaponCrateOffer | null;
  weaponModules: readonly WeaponModuleId[];
  dashShieldTimer: number;
  overclocked: boolean;
  metroUses: number;
  status: M1RunStatus;
  runSeed: number;
  startingSquadId: M1StartingSquadId;
  debugTainted: boolean;
  mutator: M1RunMutator;
  segment: 1 | 2 | 3;
  checkpointTier: 1 | 2;
  elapsed: number;
  progress: number;
  scrollDistance: number;
  timeScale: number;
  bossAlarm: number;
  liberationBlend: number;
  playerX: number;
  targetX: number;
  playerTilt: number;
  currentLane: 0 | 1;
  troopCount: number;
  peakTroops: number;
  formation: M1Formation;
  weaponId: WeaponId;
  weaponLabel: string;
  buildLabel: string | null;
  coreBuild: M1CoreBuildId | null;
  synergyBuild: M1SynergyId | null;
  duoSynergy: M1DuoSynergyDef | null;
  chosenProtocol: M1ProtocolId | null;
  protocolChoices: readonly M1ProtocolOption[];
  eventBanner: M1EventBanner | null;
  encounterHistory: readonly string[];
  relicsCollected: readonly string[];
  relicSummaries: readonly M1RelicSummary[];
  relicMaxConversions: number;
  mutexResolvedGroups: readonly number[];
  estopCharges: number;
  rockBoostTimer: number;
  /** 重复提取已装武器模块触发的独立增伤计时（不依赖摇滚卡带遗物，也不被滑步覆盖，P1-08） */
  moduleBoostTimer: number;
  parryCount: number;
  camerasBroken: number;
  friendlyFireKills: number;
  bribeAccepted: boolean;
  bribeRejected: boolean;
  aegisCharges: number;
  damageTakenCount: number;
  bossHitsTaken: number;
  gatesSpawnedPairs: number;
  bossRailFires: number;
  bossRailInterrupts: number;
  bossRailTurretInterrupts: number;
  bossRailDodges: number;
  score: number;
  defeatCause: M1DefeatCause | null;
  dashReadyRatio: number;
  dashFlash: number;
  overclockTimer: number;
  /** 本次限时超频的初始时长。 */
  overclockDuration: number;
  /** 主动越权爆发充能进度（0–100，满 100 后上滑触发 3.6s 全弹穿甲超载）。 */
  overcontrolCharge: number;
  /** 主动越权爆发是否已充能就绪且当前未处于爆发中。 */
  overcontrolReady: boolean;
  /** 主动越权爆发剩余时长（秒）。 */
  overcontrolBurstTimer: number;
  /** 本次主动越权爆发总时长（秒）。 */
  overcontrolBurstDuration: number;
  /** 本局累计主动触发越权爆发次数。 */
  overcontrolBurstsUsed: number;
  /** 当前距离下的平衡张力爬坡系数（0..1，供调试遥测直观核对前后坡度）。 */
  balanceRampFactor: number;
  /** 当前兵力换算出的主火力倍率（1..2.28，供调试遥测核对雪球曲线）。 */
  troopDpsScale: number;
  hitstopTimer: number;
  shakeTrauma: number;
  damageFlash: number;
  invulnTimer: number;
  protectionKind: ProtectionKind;
  protectionRatio: number;
  kills: number;
  gatesFlipped: number;
  turretsDeployed: number;
  barrelsExploded: number;
  dashesUsed: number;
  combo: number;
  maxCombo: number;
  boss: M1BossState | null;
  gates: readonly M1Gate[];
  enemies: readonly M1Enemy[];
  props: readonly M1Prop[];
  projectiles: readonly M1Projectile[];
  turrets: readonly M1Turret[];
  afterimages: readonly M1Afterimage[];
  callouts: readonly M1Callout[];
  rank: 'S' | 'A' | 'B';
  telemetry: BattleTelemetrySnapshot;
  latestDamageFeedback: CombatDamageFeedback | null;
  campaignInherited: boolean;
  /** 来自本局开局配置，结算时与持锁读取的战役进度核对。 */
  campaignId: string | null;
  campaignRevision: number | null;
  campaignOverclockTier: 0 | 1 | 2 | 3;
  debugTimeScale: DebugTimeScale;
  debugGodMode: boolean;
  debugDamageBoost: boolean;
  /** 全机制演练模式只读状态（非演练局恒为 null，绝不写入任何正式主档） */
  trainingDrill: TrainingDrillSnapshot | null;
}

const RELAY_NAMES: Record<RelayHero, string> = {
  achi: '阿驰',
  linggong: '凌工',
  tieshu: '铁叔',
  sunian: '苏念',
};

/** 只从正式战役胜利快照提取补给。遗物同级时沿用图鉴顺序。 */
export function buildIntraActCarryOverOptions(snap: M1Snapshot): ActCarryOverSupply[] {
  const stage = STAGE_MAP[snap.stageId];
  if (snap.runMode !== 'campaign' || snap.debugTainted || snap.status !== 'victory' || stage.isActBoss) return [];
  const source = { fromStageId: stage.id, actId: stage.actId };
  const shield = snap.rank === 'S';
  const best = snap.relicSummaries.reduce<M1RelicSummary | undefined>(
    (top, relic) => (!top || relic.level > top.level ? relic : top),
    undefined,
  );
  const relic = M1_RELIC_BY_ID[best?.id ?? 'wrench_14'];
  const weaponId =
    snap.weaponId === PLAYABLE_SQUAD_MAP[snap.startingSquadId].weaponId
      ? (stage.recommendedWeaponCrate ?? (stage.indexInAct === 1 ? 'micro_missiles' : 'breach_shotgun'))
      : snap.weaponId;
  const weapon = getWeaponDisplayName(weaponId);
  return [
    {
      ...source,
      kind: 'veterans',
      title: '精锐老兵',
      badgeText: shield ? '老兵 +3 · 护盾 +1' : '老兵 +3',
      desc: shield ? '增援 3 名老兵，S 级额外获得 1 层离网护盾。' : '增援 3 名老兵。',
      bonusTroops: 3,
      bonusAegis: shield ? 1 : 0,
    },
    {
      ...source,
      kind: 'relic',
      title: best ? '带走最高级遗物' : '紧急扳手补给',
      badgeText: relic.name,
      desc: '开局装配「' + relic.name + '」，' + relic.shortEffect,
      relicId: relic.id,
    },
    {
      ...source,
      kind: 'weapon',
      title: '军火补给',
      badgeText: weapon,
      desc: '开局装备「' + weapon + '」。',
      weaponId,
    },
  ];
}

export const LANE_X: readonly [number, number] = [-1.76, 1.76];
export const PLAYER_Z = 1.45;
export const ROAD_CLAMP_X = 1.68;
export const MECH_CLAMP_X = 1.88;
export const BOSS_SHIELD_MAX_X = 2.32;
export const BOSS_SHIELD_ACTIVE_THRESHOLD = 0.95;
export const TURRET_BASE_SCALE = 0.66;
export const TURRET_HEAD_Y = 0.62;
export const TURRET_BARREL_X: readonly [number, number] = [-0.105, 0.105];
export const TURRET_BARREL_TIP_Z = -0.9;

import { getLaneHazardBounds, isPlayerInLaneHazard } from './encounters/arena';
export {
  getLaneHazardBounds,
  isPlayerInLaneHazard,
  LANE_HAZARD_INNER_EDGE,
  LANE_HAZARD_OUTER_EDGE,
} from './encounters/arena';

/** 统一双机甲渲染中心与逻辑发射中心，消除贴边 ±1.88 处 0.58 世界单位偏差 */
export function getMechUnitCenterX(playerX: number, mechIndex: number, mechCount: number): number {
  const anchorX = Math.max(-ROAD_CLAMP_X, Math.min(ROAD_CLAMP_X, playerX));
  const offsetX = mechCount <= 1 ? 0 : mechIndex === 0 ? -0.78 : 0.78;
  return Math.max(-MECH_CLAMP_X, Math.min(MECH_CLAMP_X, anchorX + offsetX));
}

export function computeTurretAimYaw(tx: number, tz: number, aimX: number, aimZ: number): number {
  const dz = Math.max(2.2, tz - aimZ);
  return Math.max(-0.85, Math.min(0.85, Math.atan2(tx - aimX, dz)));
}

/** 单一事实源：视口单指横向滑动像素 -> 世界横向位移增量（48% 紧凑档 / 62% 精准档） */
export function computeSwipeDeltaX(dxPx: number, viewportWidth: number, sensitivity: '48' | '62'): number {
  const width = Math.max(320, viewportWidth || 390);
  const widthRatio = sensitivity === '62' ? 0.62 : 0.48;
  return dxPx * ((ROAD_CLAMP_X * 2) / (Math.min(width, 520) * widthRatio));
}

/** v2.8.0 主动越权爆发与战斗张力再平衡常量（单一事实源） */
export const OVERCONTROL_BURST_CHARGE_MAX = 100;
export const OVERCONTROL_BURST_DURATION = 3.6;
/** 开局第 0 波（<20m，约前 1.6 秒）保持原基线护住开场语音与上手反应，自 20m（第 1 波）起以 0.72 起步并在 160m 平滑拉满至 1.00（1-1 教学段除外）。 */
export const OVERCONTROL_BALANCE_RAMP_START_FACTOR = 0.72;
export const OVERCONTROL_BALANCE_RAMP_START_DIST = 20;
export const OVERCONTROL_BALANCE_RAMP_SPAN_DIST = 140;
export const OVERCONTROL_RED_GATE_MIN_DIST = 20;
export const OVERCONTROL_RED_GATE_BALANCE_SCALE = 1.52;
export const OVERCONTROL_SWARM_HP_BALANCE_SCALE = 1.68;
export const OVERCONTROL_MECHANIC_HP_BALANCE_SCALE = 1.56;
export const OVERCONTROL_ELITE_HP_BALANCE_SCALE = 1.06;
export const OVERCONTROL_BOSS_HP_BALANCE_SCALE = 1.04;

/** 全部 9 类特殊机制怪触发/破招后的易伤倍率单一事实源（直接消费 campaign.ts 的 MECHANIC_COUNTER_RULES） */
export function getMechanicExposedMultiplier(role: M1SpecialEnemyRole): number {
  const rule = (MECHANIC_COUNTER_RULES as Partial<Record<M1SpecialEnemyRole, { exposedMult: number }>>)[role];
  return rule ? rule.exposedMult : 1.8;
}

/** 头顶指令与场景引导按同一个实体闸阶段更新。 */
export function getMasterSwitchDirective(sw: NonNullable<M1BossState['masterSwitch']>): {
  hudText: string;
  cueText: string;
} {
  switch (sw.phase) {
    case 'await_exit':
      return { hudText: '先滑出中线，再归中拉闸！', cueText: '请先左右滑出中线，再滑回正中对准红总闸并下拉！' };
    case 'await_displacement':
      return Math.abs(sw.startPlayerX) > 0.55
        ? { hudText: '主动滑向中线拉闸！', cueText: '主动滑向赛道正中，对准生锈红色总电闸并下拉！' }
        : {
            hudText: '继续向侧道滑动，再归中拉闸！',
            cueText: '继续向侧道滑出一步确认手动操作，再滑回正中拉下红总闸！',
          };
    case 'ready_center':
      if (sw.alignedAtCenter) {
        return {
          hudText: '已对准总闸 · 下拉红闸断电！',
          cueText: '已扣紧实体红闸！按住下方拉杆向下拉到底（桌面端可按 ↓ 或空格）',
        };
      }
      return {
        hudText: ['滑向中线，对准红色总电闸！', '对准中线实体闸，再亲手下拉！', '移回正中红闸，准备拉闸断电！'][sw.promptLevel]!,
        cueText: '单指滑到赛道正中对准红闸，再亲手把闸柄拉到底！',
      };
    case 'pulling':
      return { hudText: '总电闸下压中 · 拉到底断电！', cueText: '继续向下拉到底！松手会回弹，亲手切断托管！' };
    case 'pulled':
      return { hudText: '实体总电闸已拉下！', cueText: '实体总电闸已拉下！' };
  }
}

/**
 * Boss 顶部战术 HUD 指令单一事实源（P1-16）：
 * - P2 严格结合剩余未毁电容、实际 shieldVisualX（>= 0.95 才算生效保护侧）、护盾横移过程与眩晕窗口；
 * - 绝不指挥玩家攻击已摧毁的电容，也不与当前真实护盾位置矛盾。
 */
export function getBossHudDirective(
  boss: Pick<
    M1BossState,
    'phase' | 'stunTimer' | 'railTelegraphLane' | 'shieldVisualX' | 'capLeftBroken' | 'capRightBroken'
  > &
    Partial<M1BossState>,
): string {
  if (boss.masterSwitch && boss.phase !== 'to_phase4' && boss.phase !== 4 && boss.phase !== 'liberating')
    return getMasterSwitchDirective(boss.masterSwitch).hudText;
  const e = boss.eliteState;
  if (e || boss.bossKind === 'volt02' || boss.bossKind === 'omni99') {
    if (boss.phase === 'to_phase4') return '警告 · OMNI Ω 强制接管暴走!';
    if (boss.bossKind === 'omni99' && boss.phase === 4 && boss.omniOmega) {
      const om = boss.omniOmega;
      if (boss.stunTimer > 0 || (om.exposedTimer > 0 && om.exposedReason === 'anchor_stun'))
        return '奇点锚点过载 · 核心瘫痪 1.85x 集火!';
      if (om.judgment?.phase === 'charging') {
        const beatLabel = om.judgment.beat === 0 ? '首拍' : '反手二拍';
        const hasAnchorOnSafe = om.anchorLane != null && om.anchorLane !== om.judgment.lane;
        const action = hasAnchorOnSafe ? '破锚' : '闪避';
        return om.judgment.lane === 0
          ? `奇点${beatLabel}封左 · 切右${action}!`
          : `奇点${beatLabel}封右 · 切左${action}!`;
      }
      if (om.exposedTimer > 0 && om.exposedReason === 'perfect_dodge') return '双拍完美闪避 · 奇点核心暴露集火!';
      if (om.exposedTimer > 0) return '奇点核心暴露 · 全力集火输出!';
      return om.enraged ? 'OMNI Ω 二档暴走 · 闪双拍炸过载锚!' : 'OMNI Ω 护幕生效 · 炸安全侧过载锚破防!';
    }
    if (boss.phase === 'liberating')
      return boss.bossKind === 'volt02'
        ? '虹光重现 · 离线配电恢复'
        : boss.bossKind === 'omni99'
          ? '晨曦降临 · 人工权限恢复'
          : '封锁解除 · 继续推进';
    if (boss.phase === 'entering') return boss.name + ' · 拦截启动';
    if (boss.bossKind === 'volt02' && boss.phase === 2 && boss.capLeftBroken && boss.capRightBroken)
      return '双涡轮已毁 · 集火核心！';
    if (e?.guardedLane != null && (e.lockedLane == null || boss.stunTimer > 0))
      return '切到' + (e.guardedLane === 0 ? '右' : '左') + '道破防！';
    if (boss.stunTimer > 0) return '过载瘫痪 · 集火弱点！';
    if (e) {
      if (e.lockedLane != null) return e.phaseTag + ' · 切到' + (e.lockedLane === 0 ? '右' : '左') + '道！';
      switch (e.variant) {
        case 'elite_1_1_twin_shield':
          return e.weakpointExposed
            ? '换盾 · 集火胸口连接器'
            : boss.shieldVisualX > 0
              ? '切左绕盾或引爆橙核'
              : '切右绕盾或引爆橙核';
        case 'elite_1_2_crusher_rig':
          return '诱导冲压车撞箱或侧切破核！';
        case 'elite_2_1_arc_sweeper':
          return e.weakpointExposed ? '供电中断 · 集火清道夫' : '打断路器或充满电容柱破盾！';
        case 'elite_2_2_spider_broodmother':
          return '充满电容柱或链闪清理子群！';
        case 'elite_3_1_holo_sentinel':
          return e.weakpointExposed ? '投影已破 · 集火真身' : '试射观察顿闪 · 声波破幻！';
        case 'elite_3_2_mirror_engineers':
          return boss.shieldVisualX < 0 ? '镜像封左 · 换右道反击' : '镜像封右 · 换左道反击';
      }
    }
    if (boss.bossKind === 'volt02') {
      const side = boss.exposedLane === 0 ? '左' : '右';
      if (boss.phase === 1)
        return boss.voltWindow === 'exposed' ? `断路成功 · 集火${side}侧涡轮`
          : boss.energizedLane == null ? '观察高压电网' : `避开电网 · 击破${boss.energizedLane ? '左' : '右'}侧断路器`;
      if (boss.phase === 2) {
        if (boss.voltWindow === 'split') return '双道放电 · 下轮稳住引球';
        if (boss.voltWindow === 'exposed' && boss.exposedLane != null) {
          const broken = boss.exposedLane === 0 ? boss.capLeftBroken : boss.capRightBroken;
          if (!broken) return `雷球锁定 · 切${side}道反击`;
        }
        if (boss.capRightBroken) return '右涡轮已毁 · 稳住引球诱破左涡轮';
        if (boss.capLeftBroken) return '左涡轮已毁 · 稳住引球诱破右涡轮';
        return '稳住引球 · 锁定后换边打涡轮';
      }
      return boss.voltWindow === 'exposed' ? `留在${side}道打核心 · 避开余波` : '引雷到一侧 · 立即换边';
    }
    if (boss.replayLaserLane != null) return `激光封锁 · 切到${boss.replayLaserLane === 0 ? '右' : '左'}道！`;
    if (boss.bossPhaseLocked) return '秩序护盾锁定 · 等待伙伴接力破环';
    const p = boss.metaPlaque;
    if (p?.active) {
      if (p.swipeUnlocked) return '保持瞄准' + (p.sealX < 0 ? '左' : '右') + '侧签字封印！';
      const showGuide = p.fakeAcceptClicks >= 2 || (p.elapsedSec ?? 0) >= 4.2;
      return showGuide
        ? '滑向' + (p.sealX < 0 ? '左' : '右') + '侧签字封印！'
        : '审视 OMNI 自动保送通告！';
    }
    const ringLane = boss.ringAttack?.phase === 'charging' ? boss.ringAttack.lane : boss.railTelegraphLane;
    if (p?.shattered && ringLane != null)
      return ringLane === 0 ? '数据环封左 · 滑向右侧！' : '数据环封右 · 滑向左侧！';
    if (p?.shattered) return '击碎剩余数据环 ×' + boss.dataRings?.filter((r) => !r.broken).length;
    return '秩序重演 · 躲激光、断电、验真！';
  }
  if (boss.phase === 'entering') return '龙门降轨封锁走廊!';
  if (boss.phase === 'to_phase2') return '展开偏转盾与双散热电容!';
  if (boss.phase === 'to_phase3') return '电容离线 · 外甲炸飞狂暴!';
  if (boss.phase === 'liberating') return '天窗开启 · 暖阳解放!';
  if (boss.stunTimer > 0) return '核心过载晕眩 · 集火暴击!';
  if (boss.railTelegraphLane !== null) {
    return boss.railTelegraphLane === 0 ? '左轨主炮蓄力 · 速切右道!' : '右轨主炮蓄力 · 速切左道!';
  }
  if (boss.phase === 2) {
    const leftIntact = !boss.capLeftBroken;
    const rightIntact = !boss.capRightBroken;
    const leftShielded = boss.shieldVisualX <= -BOSS_SHIELD_ACTIVE_THRESHOLD;
    const rightShielded = boss.shieldVisualX >= BOSS_SHIELD_ACTIVE_THRESHOLD;
    if (leftIntact && rightIntact) {
      if (leftShielded) return '左盾生效 · 切右轰右电容!';
      if (rightShielded) return '右盾生效 · 切左轰左电容!';
      return '护盾横移中 · 抢攻两侧电容!';
    }
    if (leftIntact && !rightIntact) {
      if (leftShielded) return '仅剩左电容 · 切右诱盾再反打左!';
      return '左电容暴露 · 速切左全力轰爆!';
    }
    if (!leftIntact && rightIntact) {
      if (rightShielded) return '仅剩右电容 · 切左诱盾再反打右!';
      return '右电容暴露 · 速切右全力轰爆!';
    }
    return '双电容已毁 · 准备迎战三阶段!';
  }
  if (boss.phase === 3) return '核心狂暴 · 躲红轨总攻!';
  return '外甲封锁 · 破箱翻门推进!';
}

/** 确定性判定 Boss 偏转盾当前真实保护侧（左 / 右 / 横移在途），供 HUD 与浮字失效条件共用（P1-16） */
export function getBossShieldProtectionSide(boss: Pick<M1BossState, 'shieldVisualX'>): 'left' | 'right' | 'transit' {
  if (boss.shieldVisualX <= -BOSS_SHIELD_ACTIVE_THRESHOLD) return 'left';
  if (boss.shieldVisualX >= BOSS_SHIELD_ACTIVE_THRESHOLD) return 'right';
  return 'transit';
}

/**
 * Boss 战术状态复合键（P1-16）：
 * 涵盖阶段、左右电容存活状态、眩晕态、轨道炮预警车道以及偏转盾实际保护侧/横移态；
 * 任一字段变化时，页面必须立刻使旧 boss_tactic 浮字失效并同步最新 HUD，彻底消除换边后过期指令冲突。
 */
export function getBossTacticStateKey(
  boss: Pick<M1BossState, 'active' | 'encounterId' | 'bossInstanceId' | 'tacticRevision'> | null | undefined,
): string {
  return boss?.active ? `${boss.encounterId}:${boss.bossInstanceId}:${boss.tacticRevision}` : 'none';
}

/**
 * Boss P2 偏转盾阻挡 / 已毁电容受击战场浮字单一事实源（P1-16）：
 * 与 getBossHudDirective 共用同一套存活电容与真实 shieldVisualX 判定，
 * 绝不指挥玩家攻击已摧毁电容，也不在 Boss 眩晕或双电容均已击毁时输出过期指令。
 */
export function getBossShieldBlockCallout(
  boss: Pick<M1BossState, 'phase' | 'stunTimer' | 'shieldVisualX' | 'capLeftBroken' | 'capRightBroken'>,
  hitSide: 'left' | 'right',
): { text: string; tone: M1Callout['tone'] } | null {
  if (boss.phase !== 2 || boss.stunTimer > 0) return null;
  const leftIntact = !boss.capLeftBroken;
  const rightIntact = !boss.capRightBroken;
  if (!leftIntact && !rightIntact) return null;

  const leftShielded = boss.shieldVisualX <= -BOSS_SHIELD_ACTIVE_THRESHOLD;
  const rightShielded = boss.shieldVisualX >= BOSS_SHIELD_ACTIVE_THRESHOLD;
  const hitShielded = hitSide === 'left' ? leftShielded : rightShielded;
  const hitSideIntact = hitSide === 'left' ? leftIntact : rightIntact;

  if (hitShielded) {
    if (leftIntact && rightIntact) {
      return {
        text: hitSide === 'left' ? '左盾阻挡 · 切右打右电容!' : '右盾阻挡 · 切左打左电容!',
        tone: 'red',
      };
    }
    if (leftIntact && !rightIntact) {
      return hitSide === 'left'
        ? { text: '仅剩左电容 · 切右诱盾再反打左!', tone: 'red' }
        : { text: '右电容已毁 · 切左打左电容!', tone: 'gold' };
    }
    return hitSide === 'right'
      ? { text: '仅剩右电容 · 切左诱盾再反打右!', tone: 'red' }
      : { text: '左电容已毁 · 切右打右电容!', tone: 'gold' };
  }

  if (!hitSideIntact) {
    if (leftIntact) {
      return {
        text: leftShielded ? '右电容已毁 · 切右诱盾再反打左!' : '右电容已毁 · 切左打左电容!',
        tone: 'gold',
      };
    }
    return {
      text: rightShielded ? '左电容已毁 · 切左诱盾再反打右!' : '左电容已毁 · 切右打右电容!',
      tone: 'gold',
    };
  }
  return null;
}

/** 统一路侧伴随炮台旋转缩放后的真实世界炮口坐标，渲染炮管与弹体出生点严格 1:1 对齐 */
export function computeTurretMuzzleWorld(
  turret: Pick<M1Turret, 'x' | 'z' | 'aimX' | 'aimZ'>,
  barrelIndex: 0 | 1,
): { x: number; y: number; z: number; yaw: number } {
  const yaw = computeTurretAimYaw(turret.x, turret.z, turret.aimX, turret.aimZ);
  const lx = TURRET_BARREL_X[barrelIndex];
  const lz = TURRET_BARREL_TIP_Z;
  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const rx = lx * cosY + lz * sinY;
  const rz = -lx * sinY + lz * cosY;
  return {
    x: turret.x + rx * TURRET_BASE_SCALE,
    y: 0.2 + (TURRET_HEAD_Y + 0.02) * TURRET_BASE_SCALE,
    z: turret.z + rz * TURRET_BASE_SCALE,
    yaw,
  };
}

const FIXED_DT = 1 / 60;
// 普通低帧率与短卡顿（<= 0.35s）完整补足逻辑步并保留真实输入时序；超过 0.35s 视为切后台恢复仅推进 1 步防止穿墙暴毙
export const BACKGROUND_RESUME_DT = 0.35;
const MAX_SUBSTEPS_PER_FRAME = 22;
const TURRET_FLANK_X = 2.48;
const TURRET_FLANK_Z = -2.4;
const CCTV_MOUNT_X = 2.35;
const SCROLL_SPEED = 12.6;
const CONVOY_SPEED_RATIO = 0.42;

export const MECH_THRESHOLD = 18;
const BASE_DASH_COOLDOWN = 1.85;
const BASE_BOSS_HP = 96000;

// 护卫在镜头内先出现，接近玩家后按普通敌人碰撞结算。连闯后两幕按跨幕成长单独配置。
const ESCORTS: Partial<Record<EncounterId, { hp: number; damage: number; runDamage: number }>> = {
  elite_1_1_twin_shield: { hp: 820, damage: 6, runDamage: 7 },
  elite_1_2_crusher_rig: { hp: 1120, damage: 3, runDamage: 3 },
  elite_2_1_arc_sweeper: { hp: 950, damage: 9, runDamage: 10 },
  elite_2_2_spider_broodmother: { hp: 950, damage: 12, runDamage: 12 },
  elite_3_1_holo_sentinel: { hp: 1550, damage: 12, runDamage: 18 },
  elite_3_2_mirror_engineers: { hp: 1720, damage: 10, runDamage: 16 },
  boss_omni99: { hp: 1300, damage: 12, runDamage: 21 },
};

// 跨道躲避和拆解多个部件时，补偿快运队短时失去的正面输出。
const COURIER_ENCOUNTER_DAMAGE: Partial<Record<EncounterId, number>> = {
  elite_1_1_twin_shield: 1.08,
  elite_1_2_crusher_rig: 1.14,
  elite_2_1_arc_sweeper: 1.14,
  elite_2_2_spider_broodmother: 1.34,
  boss_volt02: 1.39,
  elite_3_2_mirror_engineers: 1.14,
};

const BOSS_ENTRY_DURATION = 1.8;
const BOSS_TO_P2_DURATION = 1.3;
const BOSS_TO_P3_DURATION = 1.5;
const BOSS_TO_P4_DURATION = 1.65;
const BOSS_LIBERATE_DURATION = 2.8;
const RAIL_TELEGRAPH_DURATION = 1.15;

/**
 * OVERCONTROL CH.01《404 物流枢纽 · 1-3 主脑核心枢纽》标杆核心仿真引擎（v1.5.0-p3）：
 * 1. 遵循三幕收敛顶层设计与 1-3 标杆契约：开局小队分层（老周/阿驰）+ 开场异常词条 + 6 角色战术敌军 + 3×3 九种独立机制协同 + 5 件实装遗物；
 * 2. 全面接入 503 无人货车追踪锁道诱导借刀、非法超载金门、OMNI 礼貌贿赂门、金色押运车与公物监控彩蛋；
 * 3. 横跨走廊巨型「ROUTE-01 调度龙门主机」三阶段 Boss（降轨入场 -> P1 封道与应急门 -> P2 六边形偏转盾+严格独立双散热电容
 *    -> P3 炸甲升双轨实发轨道炮 -> 暖阳解放终结与第 2 幕《巨涡能源大坝》94.2% 托管协议悬念）。
 */
export class M1CoreSimulation {
  private config!: CampaignRunConfig;
  private stage = STAGE_MAP['1-3'];
  private arena!: Arena;
  private level: M1Snapshot['ascensionLevel'] = 0;
  private initialTargetedPatches: OmniTargetedPatchId[] = [];
  private challengeId?: string;
  private configRulesetVersion: string = RULESET_VERSION;
  private configContentVersion: string = CONTENT_VERSION;
  private patches: OmniTargetedPatchId[] = [];
  private mods: readonly UltimateModId[] = [];
  private hotfix: M1Snapshot['hotfixBanner'] = null;
  private escortRng!: ReturnType<typeof createSeededRng>;
  private nextEscort = 0;
  private relicGrowth = 0;
  private hotfixTimer = 0;
  private damage = new DamageTelemetryTracker();
  private summary!: DamageTelemetrySummary;
  private tick = 0;
  private tacticState = '';
  private instance = 0;
  private leftTicks = 0;
  private laneTicks = 0;
  private turretKills = 0;
  private halfLane: Lane = 0;
  private halfProfile?: OmniBehaviorProfile;
  private patchLane?: Lane;
  private pendingCrateChoice: WeaponCrateOffer | null = null;
  private weaponModules: readonly WeaponModuleId[] = [];
  private permanentWeapon: WeaponId = 'rivet_rifle';
  private droneCooldown = 0;
  private volley: { x: number; left: number; timer: number } | null = null;
  private crescentCharges = 0;
  private recycleTimer = 0;
  private focusTime = 0;
  private criticalTimer = 0;
  private metroUses = 0;
  private metroScore = 0;
  private dodges = 0;
  private roadSpeed = SCROLL_SPEED;
  private get isRoute() {
    return this.stage.encounterId === 'boss_route01';
  }
  private get isRun() {
    return this.config.mode === 'overcontrol_run';
  }
  private get squad() {
    return PLAYABLE_SQUAD_MAP[this.startingSquadId];
  }
  private get combatIntensity(): CombatIntensity {
    if (this.trainingDrill || this.config.mode === 'daily_breach') return 'standard';
    return this.config.combatIntensity === 'overclock' ? 'overclock' : 'standard';
  }
  private get intensityDef() {
    return COMBAT_INTENSITY_MAP[this.combatIntensity];
  }
  private get warningScale() {
    return (this.relicLevels.analog_watch ? 1.14 : 1) * this.intensityDef.warningScaleMult;
  }
  private get clockRate() {
    const actPace = this.trainingDrill ? 1 : this.stage.actId === 'act3' ? 1.1 : this.stage.actId === 'act2' ? 1.06 : 1;
    return (this.level >= 5 ? 1.14 : 1) * actPace * this.intensityDef.clockRateMult;
  }
  private get liberationDuration() {
    return this.isRoute ? BOSS_LIBERATE_DURATION : 3;
  }
  /** 演练首领解放演出缩短为 1.0 秒，初始化计时与进度归一化统一读取同一时长（P2-R3-05） */
  private get activeLiberationDuration() {
    return this.trainingDrill ? 1.0 : this.liberationDuration;
  }
  private patch(id: OmniTargetedPatchId) {
    return !this.patches.includes(id) ? 0 : this.config.mitigatedPatch === id ? 0.5 : 1;
  }
  private status: M1RunStatus = 'ready';
  private runSeed = 404101;
  private startingSquadId: M1StartingSquadId = 'engineers';
  private debugTainted = false;
  private runId = '';
  private breakersCut = 0;
  private miragesRevealed = 0;
  /** 仅统计玩家主动射击/技能识破的幻觉门次数（不含苏念接力自动显形，用于评分与 S 级主动操作门禁） */
  private playerMiragesRevealed = 0;
  private gateHeat = 0;
  private intercepted = 0;
  private discharges = 0;
  private auditStreak = 0;
  private formatScore = 0;
  private carryOverBadge: string | null = null;
  private activeWorkshopLevels: Readonly<RunConfig['workshopLevels']> | undefined = undefined;
  private pouchRelicGrants: number | undefined = undefined;
  private gateTorque = 1;
  private dashScale = 1;
  private weakpointBonus = 1;
  private get goldenRoute() {
    return (
      this.config.mode === 'campaign' &&
      this.stage.id === '1-3' &&
      !this.config.debugTainted &&
      !this.level &&
      !this.patches.length &&
      !this.mods.length &&
      !this.config.carryOver &&
      !this.config.campaignProgression &&
      !this.config.compactRunNode
    );
  }
  private director!: M1RunDirector;
  private pacingDirector = new BoundedPacingDirector();
  private campaignProgression: CampaignCarryOverConfig | null = null;
  private campaignOverclockTier: 0 | 1 | 2 | 3 = 0;
  private mutator!: M1RunMutator;
  private beatsFired = [false, false, false, false, false, false, false, false, false, false];
  private checkpoint1Done = false;
  private checkpoint2Done = false;
  private checkpointTier: 1 | 2 = 1;
  private protocolChoices: readonly M1ProtocolOption[] = M1_CORE_BUILDS;

  private elapsed = 0;
  /** 严格按 FIXED_DT 累计的逻辑时钟（仅 playing 推进），用于按精确时间戳消费输入队列 */
  private simClockSec = 0;
  private inputSeq = 0;
  private inputQueue: Array<{ atSec: number; seq: number; targetX: number }> = [];
  private overcontrolBurstQueue: Array<{ atSec: number; seq: number }> = [];
  private switchPullQueue: Array<{
    atSec: number;
    seq: number;
    progress?: number;
    stepDelta?: number;
    commit?: boolean;
    release?: boolean;
  }> = [];
  private stepAccumulator = 0;
  private debugTimeScale: DebugTimeScale = 1;
  private debugGodMode = false;
  private debugDamageBoost = false;
  private trainingDrill: TrainingDrillRuntime | null = null;
  private debugBypassGodMode = false;
  private latestDamageFeedback: CombatDamageFeedback | null = null;
  private telemetry = new BattleTelemetryTracker();
  private scrollDistance = 0;
  private playerX = -1.5;
  private targetX = -1.5;
  private playerTilt = 0;
  private lastCommittedLane: 0 | 1 = 0;

  private troopCount = 8;
  private peakTroops = 8;
  private mechCount = 0;
  private weaponId: WeaponId = 'rivet_rifle';
  private coreBuild: M1CoreBuildId | null = null;
  private synergyBuild: M1SynergyId | null = null;
  private duoSynergy: M1DuoSynergyDef | null = null;
  private overclockTimer = 0;
  private overclockDuration = 0;
  private overcontrolCharge = 0;
  private overcontrolBurstTimer = 0;
  private overcontrolBurstDuration = OVERCONTROL_BURST_DURATION;
  private overcontrolBurstsUsed = 0;
  private overcontrolReadyHintShown = false;

  private dashCooldown = 0;
  private dashFlash = 0;
  private dashShieldTimer = 0;
  private hitstopTimer = 0;
  private shakeTrauma = 0;
  private damageFlash = 0;
  private invulnTimer = 0;
  private protectionKind: ProtectionKind = 'hurt';
  private protectionDuration = 0;
  private introRouteVoiceTimer = 0;
  private introRouteVoiceSent = false;

  private eventBanner: M1EventBanner | null = null;
  private eventBannerTimer = 0;
  private shieldHintCooldown = 0;
  private friendlyFireVoiceCooldown = 0;
  private liberateBurstStage = 0;

  private fireCooldown = 0;
  /** 双持微冲只读表现齐射序号（仅写表现层 volleyParity，不消费 RNG、不影响战斗结算） */
  private dualPulseVolleySeq = 0;
  private mechFireCooldown = 0;
  private combo = 0;
  private comboTimer = 0;
  private maxCombo = 0;
  private kills = 0;
  private gatesFlipped = 0;
  private turretsDeployed = 0;
  private barrelsExploded = 0;
  private dashesUsed = 0;
  private purposefulDashes = 0;
  private emptyDashes = 0;
  private camerasBroken = 0;
  private friendlyFireKills = 0;
  private bribeAccepted = false;
  private bribeRejected = false;
  private aegisCharges = 0;
  private damageTakenCount = 0;
  private bossHitsTaken = 0;
  private gatesSpawnedPairs = 0;
  private bossRailFires = 0;
  private bossRailInterrupts = 0;
  private bossRailTurretInterrupts = 0;
  private bossRailDodges = 0;
  private parryCount = 0;
  private defeatCause: M1DefeatCause | null = null;
  private relicsCollected: string[] = [];
  private relicLevels: Partial<Record<M1RelicId, number>> = Object.create(null);
  private relicTriggers: Partial<Record<M1RelicId, number>> = Object.create(null);
  private relicMaxConversions = 0;
  private truckRelicDropped = false;
  private resolvedMutexGroups = new Set<number>();
  private estopCharges = 0;
  private rockBoostTimer = 0;
  private moduleBoostTimer = 0;
  private maxStageProgress = 0;
  private mugKillProgress = 0;
  private mugRecallsCount = 0;

  private nextId = 1;
  // 战损沿用原飘字的实体编号。抵挡没有战损实体，使用独立的负数编号，保持模拟中的实体序列。
  private nextBlockFeedbackId = -1;
  private gates: M1Gate[] = [];
  private enemies: M1Enemy[] = [];
  private props: M1Prop[] = [];
  private projectiles: M1Projectile[] = [];
  private turrets: M1Turret[] = [];
  private afterimages: M1Afterimage[] = [];
  private boss: M1BossState | null = null;
  private callouts: M1Callout[] = [];
  private pendingEvents: SimEvent[] = [];
  /** 记录当前渲染帧中演练判定已消费到的 pendingEvents 游标，杜绝补帧子步重复消费事件（P1-R3-01） */
  private trainingEventCursor = 0;

  constructor(seed?: number | RunConfig, startingSquadId: M1StartingSquadId = 'engineers') {
    this.startingSquadId = startingSquadId;
    this.reset('ready', seed, startingSquadId);
  }

  private generateRandomSeed(): number {
    return 100000 + Math.floor(Math.random() * 899999);
  }

  setStartingSquad(squadId: M1StartingSquadId): void {
    if (this.isRun) return;
    this.startingSquadId = squadId;
    if (this.status === 'ready') {
      this.config = Object.assign(Object.create(null), this.config, { squadId });
      if (this.carryOverBadge && this.config.actCarryOver?.kind === 'weapon') {
        if (this.weaponId === 'overload_gatling') this.permanentWeapon = this.squad.weaponId;
      } else {
        this.weaponId = this.permanentWeapon = this.squad.weaponId;
      }
    }
  }

  reset(seedOrConfig?: number | RunConfig, startingSquadId?: M1StartingSquadId): void;
  reset(
    status: M1RunStatus,
    seed?: number | RunConfig,
    startingSquadId?: M1StartingSquadId,
    mutatorOverride?: M1MutatorId,
  ): void;
  reset(
    first?: M1RunStatus | number | RunConfig,
    second?: number | RunConfig | M1StartingSquadId,
    third?: M1StartingSquadId,
    mutatorOverride?: M1MutatorId,
  ): void {
    const initialStatus = typeof first === 'string' ? first : 'ready';
    const seed = typeof first === 'string' ? second : first;
    const squad = typeof second === 'string' ? second : third;
    // 数字种子快捷重开仍属于当前预览，切回正式出击需显式加载正式配置。
    const source =
      typeof seed !== 'object' && this.debugTainted
        ? {
            ...this.config,
            debugTainted: true,
            seed: typeof seed === 'number' ? seed : this.runSeed,
            squadId: squad ?? this.startingSquadId,
          }
        : typeof seed === 'object'
        ? seed
        : createDefaultRunConfig(
            '1-3',
            squad ?? this.startingSquadId,
            typeof seed === 'number' ? seed : this.generateRandomSeed(),
          );
    this.config = prepareBattleConfig(source);
    this.stage = STAGE_MAP[this.config.stageId];
    this.startingSquadId = this.config.squadId;
    this.debugTainted = Boolean(this.config.debugTainted || (this.isRun && mutatorOverride));
    this.breakersCut = this.miragesRevealed = this.playerMiragesRevealed = 0;
    this.trainingDrill = null;
    this.gateHeat = this.intercepted = this.discharges = this.auditStreak = this.formatScore = 0;
    this.maxStageProgress = 0;
    this.carryOverBadge = null;
    this.pouchRelicGrants = undefined;
    const rawLevels = this.config.workshopLevels;
    // 保留无原型字典语义，避免原型链属性污染快照；战斗倍率继续直接读取 prepareBattleConfig 产出的配置。
    let activeLevels: NonNullable<RunConfig['workshopLevels']> | undefined;
    if (rawLevels) {
      for (const [k, lv] of Object.entries(rawLevels)) {
        if (typeof lv === 'number' && lv > 0) {
          if (!activeLevels) activeLevels = Object.create(null) as NonNullable<RunConfig['workshopLevels']>;
          (activeLevels as Record<string, number>)[k] = lv;
        }
      }
    }
    this.activeWorkshopLevels = activeLevels ? Object.freeze(activeLevels) : undefined;
    this.gateTorque = 1 + (rawLevels?.ws_gate_torque ?? 0) * 0.12;
    this.dashScale = 1 - (rawLevels?.ws_arc_thruster ?? 0) * 0.08;
    this.weakpointBonus = 1 + (rawLevels?.ws_sonic_tuner ?? 0) * 0.1;
    this.relicGrowth = 0;
    this.escortRng = createSeededRng(this.config.seed ^ 0x4315b);
    this.nextEscort = 2.4;
    // 出击入口可传入跨会话标识。纯仿真回放以配置作为稳定的默认标识。
    this.runId =
      this.config.runId ??
      [
        this.config.mode,
        this.stage.id,
        this.config.squadId,
        this.config.seed,
        this.config.ascensionLevel ?? 0,
        this.debugTainted ? 'debug' : 'play',
      ].join('-');
    this.runSeed = this.config.seed;
    this.level = this.config.ascensionLevel ?? 0;
    this.mods = [...(this.config.activeUltimateMods ?? [])];
    this.initialTargetedPatches = [...(this.config.activeTargetedPatches ?? [])];
    // 连闯结算只认模拟器实际收到的开局配置。每日异常继续沿用当日题目身份。
    this.challengeId = this.config.challengeId;
    this.configRulesetVersion = this.config.rulesetVersion;
    this.configContentVersion = this.config.contentVersion;
    this.patches = [...this.initialTargetedPatches];
    this.hotfix = null;
    this.tacticState = '';
    this.tick = this.leftTicks = this.laneTicks = this.turretKills = this.dodges = this.hotfixTimer = 0;
    this.crescentCharges = this.focusTime = this.criticalTimer = this.recycleTimer = this.metroScore = 0;
    this.metroUses = this.config.metroUses ?? 0;
    this.halfLane = 0;
    this.halfProfile = undefined;
    this.patchLane = this.config.patchLane;
    this.droneCooldown = 1.5;
    this.volley = null;
    this.roadSpeed = this.config.compactRunNode
      ? this.stage.runDistance / (this.stage.isActBoss ? (this.stage.id === '3-3' ? 71 : 78) : 71)
      : this.isRoute ? SCROLL_SPEED : 10;
    this.arena = new Arena(
      {
        id: () => this.nextId++,
        emit: (event) => {
          if (event.type === 'breaker_cut') {
            this.breakersCut++;
            this.addOvercontrolCharge(14);
          }
          if (event.type === 'pylon_emp') {
            this.discharges++;
            this.addOvercontrolCharge(14);
          }
          if (event.type === 'boss_part_broken') {
            this.addOvercontrolCharge(22);
          }
          this.pendingEvents.push(event);
        },
        prop: (kind, lane, z, hp) => this.spawnProp(kind, lane, z, hp),
        hurt: (loss, role, id) => this.damageSquad(loss, this.playerX, PLAYER_Z, 'enemy_swarm', id, role),
        strike: (enemy, damage) =>
          this.damageEnemy(enemy, damage, true, false, undefined, undefined, undefined, 'pylon_emp'),
        dodge: () => this.recordDodge(),
        breakPart: () => this.recycleArmor(),
      },
      LANE_X,
      PLAYER_Z,
    );
    this.director = new M1RunDirector(this.runSeed, mutatorOverride, this.goldenRoute ? undefined : this.stage);
    this.mutator = this.director.getMutator();
    this.beatsFired = Array(this.stage.beatDistances.length).fill(false);
    this.checkpoint1Done = false;
    this.checkpoint2Done = false;
    this.checkpointTier = 1;
    this.protocolChoices = getProtocolChoicesForAct(this.stage.actId, 1);

    this.status = initialStatus;
    this.elapsed = 0;
    this.simClockSec = 0;
    this.inputSeq = 0;
    this.inputQueue = [];
    this.overcontrolBurstQueue = [];
    this.switchPullQueue = [];
    this.stepAccumulator = 0;
    if (!this.debugTainted) {
      this.debugTimeScale = 1;
    }
    this.debugBypassGodMode = false;
    this.latestDamageFeedback = null;
    this.telemetry.reset();
    this.pacingDirector.reset();
    this.campaignProgression =
      this.config.mode === 'campaign' && !this.level && !this.config.carryOver && this.config.campaignProgression
        ? this.config.campaignProgression
        : null;
    this.campaignOverclockTier = 0;
    this.scrollDistance = 0;
    this.playerX = -1.5;
    this.targetX = -1.5;
    this.playerTilt = 0;
    this.lastCommittedLane = 0;

    this.troopCount = 8;
    this.peakTroops = 8;
    this.mechCount = 0;
    this.weaponId = this.permanentWeapon = this.squad.weaponId;
    this.coreBuild = null;
    this.synergyBuild = null;
    this.duoSynergy = null;
    this.setOverclock(0);
    this.overcontrolCharge = 0;
    this.overcontrolBurstTimer = 0;
    this.overcontrolBurstDuration = OVERCONTROL_BURST_DURATION;
    this.overcontrolBurstsUsed = 0;
    this.overcontrolReadyHintShown = false;

    this.dashCooldown = 0;
    this.dashFlash = 0;
    this.dashShieldTimer = 0;
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    this.damageFlash = 0;
    this.invulnTimer = 0;
    this.introRouteVoiceTimer = 3.2;
    this.introRouteVoiceSent = false;

    this.eventBanner = { text: `${this.mutator.code} ${this.mutator.title} · ${this.mutator.desc}`, tone: 'gold' };
    this.eventBannerTimer = 4.2;
    this.shieldHintCooldown = 0;
    this.friendlyFireVoiceCooldown = 0;
    this.liberateBurstStage = 0;

    this.fireCooldown = 0.08;
    this.dualPulseVolleySeq = 0;
    this.mechFireCooldown = 0.22;
    this.combo = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.kills = 0;
    this.gatesFlipped = 0;
    this.turretsDeployed = 0;
    this.barrelsExploded = 0;
    this.dashesUsed = 0;
    this.purposefulDashes = 0;
    this.emptyDashes = 0;
    this.camerasBroken = 0;
    this.friendlyFireKills = 0;
    this.bribeAccepted = false;
    this.bribeRejected = false;
    this.aegisCharges = 0;
    this.damageTakenCount = 0;
    this.bossHitsTaken = 0;
    this.gatesSpawnedPairs = 0;
    this.bossRailFires = 0;
    this.bossRailInterrupts = 0;
    this.bossRailTurretInterrupts = 0;
    this.bossRailDodges = 0;
    this.parryCount = 0;
    this.defeatCause = null;
    this.relicsCollected = [];
    this.relicLevels = Object.create(null);
    this.relicTriggers = Object.create(null);
    this.relicMaxConversions = 0;
    this.truckRelicDropped = false;
    this.resolvedMutexGroups.clear();
    this.estopCharges = 0;
    this.rockBoostTimer = 0;
    this.moduleBoostTimer = 0;
    this.mugKillProgress = 0;
    this.mugRecallsCount = 0;

    this.nextId = 1;
    this.nextBlockFeedbackId = -1;
    this.gates = [];
    this.enemies = [];
    this.props = [];
    this.projectiles = [];
    this.turrets = [];
    this.afterimages = [];
    this.boss = null;
    this.callouts = [];
    this.pendingEvents = [];
    this.trainingEventCursor = 0;

    const carry = this.config.carryOver;
    this.pendingCrateChoice = null;
    this.weaponModules = Object.freeze([...(this.campaignProgression?.weaponModules ?? carry?.weaponModules ?? [])]);
    if (this.campaignProgression) {
      this.restoreCarriedProtocol(this.campaignProgression);
    } else if (carry) {
      this.troopCount = this.peakTroops = carry.troops ?? 8;
      this.aegisCharges = carry.aegisCharges ?? 0;
      this.weaponId = this.permanentWeapon = carry.weaponId ?? this.squad.weaponId;
      this.coreBuild = carry.coreBuild ?? null;
      this.synergyBuild = carry.synergyBuild ?? null;
      this.duoSynergy = resolveDuoSynergy(this.coreBuild, this.synergyBuild, this.stage.actId);
      this.relicLevels = Object.assign(Object.create(null), carry.relicLevels);
      this.estopCharges = this.config.remainingEstops ?? this.relicLevels.red_estop ?? 0;
      this.relicsCollected = RUN_RELIC_DEFS.filter((r) => this.relicLevels[r.id]).map((r) => r.name);
      this.syncMechPromotion();
      if (this.coreBuild === 'missile_turrets' || this.synergyBuild === 'twin_barrages') {
        this.deployTurret(-1, 36);
        this.deployTurret(1, 36);
      }
    }
    if (rawLevels || this.config.actCarryOver) this.applyStartingSupplies();
    // 保温箱的开局补员计入初始兵力，出发后再统计战损与增援。
    this.damage.reset();
    this.summary = this.damage.summarize(0);
    if (this.isRoute) this.director.spawnOpening(this.createDirectorApi());
    else this.spawnBeat(0);
  }

  /**
   * 协议拆分（1/3）：仅从九关战役继承进关快照恢复已有构筑与持续效果，
   * 绝不重发一次性增援/护盾，急停严格按 remainingEstops（含 0）恢复。
   */
  private restoreCarriedProtocol(cp: CampaignCarryOverConfig): void {
    this.troopCount = this.peakTroops = cp.troops;
    this.aegisCharges = Math.min(CAMPAIGN_MAX_ENTRY_AEGIS, Math.max(0, cp.aegisCharges));
    this.weaponId = this.permanentWeapon = cp.permanentWeaponId;
    this.coreBuild = cp.coreBuild;
    this.synergyBuild = cp.coreBuild ? cp.synergyBuild : null;
    this.duoSynergy = resolveDuoSynergy(this.coreBuild, this.synergyBuild, this.stage.actId);
    this.campaignOverclockTier = Math.min(cp.overclockMaxTier, cp.overclockTier) as 0 | 1 | 2 | 3;
    this.applyCampaignOverclockPassives();

    for (const id of cp.equippedRelics.slice(0, cp.relicSlotCap)) {
      const ownedLv = cp.ownedRelics[id] ?? 1;
      const effectiveLv = Math.min(cp.relicLevelCap, ownedLv);
      this.relicLevels[id] = effectiveLv;
      const def = M1_RELIC_BY_ID[id];
      if (def && !this.relicsCollected.includes(def.name)) {
        this.relicsCollected.push(def.name);
      }
    }
    // 严格遵守急停真实余量（0 即 0，绝不从遗物等级回填复活）
    this.estopCharges = Math.max(0, Math.min(2, cp.remainingEstops));
    this.carryOverBadge = `战役继承 · ${this.troopCount}兵${this.coreBuild ? ' · 已配构筑' : ''}`;
    this.syncMechPromotion(false, this.coreBuild === 'heavy_mech_flak');
    if (this.coreBuild === 'missile_turrets' || this.synergyBuild === 'twin_barrages') {
      this.ensureCoreTurretsOnline(38);
    }
  }

  /** 按 2 槽硬上限补齐/续期炮台（绝不叠加超过左右各 1 台，避免重选刷炮台也避免导弹流在 Boss 前断档） */
  private ensureCoreTurretsOnline(minLifeSec: number): void {
    let hasLeft = false;
    let hasRight = false;
    for (const t of this.turrets) {
      if (t.side < 0) hasLeft = true;
      else hasRight = true;
      this.renewTurret(t, minLifeSec + this.squad.turretBonusSec);
    }
    if (!hasLeft) this.deployTurret(-1, minLifeSec);
    if (!hasRight) this.deployTurret(1, minLifeSec);
  }

  private applyCampaignOverclockPassives(): void {
    if (this.campaignOverclockTier >= 1) {
      this.gateTorque = Math.max(this.gateTorque, 1 + 0.12 + (this.config.workshopLevels?.ws_gate_torque ?? 0) * 0.12);
    }
    if (this.campaignOverclockTier >= 2) {
      this.dashScale = Math.min(this.dashScale, (1 - (this.config.workshopLevels?.ws_arc_thruster ?? 0) * 0.08) * 0.9);
    }
    if (this.campaignOverclockTier >= 3) {
      this.weakpointBonus = Math.max(
        this.weakpointBonus,
        1 + 0.12 + (this.config.workshopLevels?.ws_sonic_tuner ?? 0) * 0.1,
      );
    }
  }

  private applyStartingSupplies() {
    const { workshopLevels: levels, actCarryOver: supply, mode } = this.config;
    if (this.campaignProgression) {
      if (levels?.ws_relic_pouch) {
        let granted = 0;
        if (this.relicsCollected.length < this.campaignProgression.relicSlotCap) {
          const pool = CAMPAIGN_RELIC_POOLS[this.stage.actId].filter((r) => !this.relicLevels[r.id]);
          if (pool.length > 0) {
            const relic = createSeededRng(this.runSeed ^ 0x404).pick(pool);
            if (this.grantSpecificRelic(relic.id, '工具箱')) granted += 1;
            if (levels.ws_relic_pouch === 2 && this.campaignProgression.relicLevelCap >= 2) {
              if (this.grantSpecificRelic(relic.id, '工具箱')) granted += 1;
            }
          }
        }
        this.pouchRelicGrants = granted;
      }
      this.peakTroops = Math.max(this.peakTroops, this.troopCount);
      this.syncMechPromotion(false, this.coreBuild === 'heavy_mech_flak');
      return;
    }
    this.troopCount += levels?.ws_squad_reserve ?? 0;
    this.aegisCharges += levels?.ws_aegis_plate ?? 0;
    if (
      mode === 'campaign' &&
      supply &&
      supply.actId === this.stage.actId &&
      STAGE_MAP[supply.fromStageId].nextStageId === this.stage.id &&
      this.stage.indexInAct > 1
    ) {
      this.carryOverBadge = supply.badgeText;
      if (supply.kind === 'veterans') {
        this.troopCount += supply.bonusTroops ?? 3;
        this.aegisCharges += supply.bonusAegis ?? 0;
      } else if (supply.kind === 'relic' && supply.relicId) {
        this.grantSpecificRelic(supply.relicId, '传承');
      } else if (supply.kind === 'weapon' && supply.weaponId) {
        this.weaponId = supply.weaponId;
        if (supply.weaponId === 'overload_gatling') this.setOverclock(20);
        else this.permanentWeapon = supply.weaponId;
      }
    }
    if (mode === 'campaign' && levels?.ws_relic_pouch) {
      let granted = 0;
      const pool = CAMPAIGN_RELIC_POOLS[this.stage.actId].filter((r) => !this.relicLevels[r.id]);
      if (pool.length > 0) {
        const relic = createSeededRng(this.runSeed ^ 0x404).pick(pool);
        if (this.grantSpecificRelic(relic.id, '工具箱')) granted += 1;
        if (levels.ws_relic_pouch === 2 && this.grantSpecificRelic(relic.id, '工具箱')) granted += 1;
      }
      this.pouchRelicGrants = granted;
    }
    this.peakTroops = this.troopCount;
    this.syncMechPromotion();
  }

  private createDirectorApi() {
    return {
      conduit: (lane: Lane, z: number) => this.arena.conduit(lane, z, this.boss ? SCROLL_SPEED : this.roadSpeed),
      spawnStrikerWave: (z: number, count: number, hp: number) =>
        this.spawnStrikerWave(laneOf(this.playerX), z, count, hp),
      pylon: (lane: Lane, z: number) => this.arena.pylon(lane, z),
      relay: (hero: RelayHero) => this.relay(hero),
      patch: (id: OmniTargetedPatchId) => this.pushPatch(id),
      patchStrength: (id: OmniTargetedPatchId) => this.patch(id),
      spawnGatePair: (z: number, left: DirectorGateConfig, right: DirectorGateConfig) =>
        this.spawnGatePair(z, left, right),
      spawnSpiderCluster: (lane: 0 | 1 | 'wide', zCenter: number, count: number, hp: number) =>
        this.spawnSpiderCluster(lane, zCenter, count, hp),
      spawnSpecialEnemy: (role: M1SpecialEnemyRole, lane: 0 | 1, z: number, hp?: number) =>
        this.spawnSpecialEnemy(role, lane, z, hp),
      spawnProp: (
        kind: M1PropKind,
        lane: 0 | 1,
        z: number,
        hp: number,
        rewardWeaponId?: WeaponId,
        mutexGroupId?: number,
      ) => this.spawnProp(kind, lane, z, hp, rewardWeaponId, mutexGroupId),
      spawnOmegaAnchor: (lane: 0 | 1, z: number, hp: number, cycle: number) => {
        const anchor = this.spawnProp('fuel_barrel', lane, z, hp);
        anchor.omegaAnchorCycle = cycle;
        anchor.omegaAnchorSafeLane = lane;
      },
      clearExpiredOmegaAnchors: (activeCycle: number) => {
        for (const p of this.props) {
          if (p.omegaAnchorCycle !== undefined && p.omegaAnchorCycle < activeCycle) {
            p.destroyed = true;
          }
        }
      },
      announceEvent: (title: string, tone: 'cyan' | 'gold' | 'red', kind?: 'tutorial') => {
        this.eventBanner = { text: title, tone, tutorial: kind === 'tutorial' };
        this.eventBannerTimer = 3.6;
      },
      emitVoice: (lineId: string) => {
        this.pendingEvents.push({ type: 'voice', lineId });
      },
    };
  }

  getDamageRecords(): readonly DamageRecord[] {
    return this.damage.getRecords();
  }

  getBehaviorProfile(): OmniBehaviorProfile {
    return {
      leftLaneRatio: this.laneTicks ? this.leftTicks / this.laneTicks : 0.5,
      turretKillsRatio: this.turretKills / Math.max(1, this.kills),
      dashCount: this.dashesUsed,
      gatesFlipped: this.gatesFlipped,
      friendlyFireKills: this.friendlyFireKills,
      damageTaken: this.summary.totalActualLoss,
    };
  }

  acceptFakePlaqueOffer(): string {
    const p = this.boss?.metaPlaque;
    if (!p?.active || this.status !== 'playing') return '当前没有待签署的托管协议。';
    p.fakeAcceptClicks++;
    return '感谢您的选择。请保留签字封印，享受系统为您安排的完美休假。';
  }

  private combatVoice(cue: CombatVoiceCue) {
    this.pendingEvents.push({ type: 'voice', lineId: ACT_COMBAT_VOICES[this.stage.actId][cue] });
  }

  private pushPatch(id: OmniTargetedPatchId) {
    if (!this.patches.includes(id)) this.patches = [...this.patches, id];
    const { code, title, effectDesc: desc } = OMNI_TARGETED_PATCH_MAP[id];
    this.hotfix = { code, title, desc };
    this.hotfixTimer = 5;
    this.pendingEvents.push(
      { type: 'patch_pushed', code, title },
      { type: 'voice', lineId: this.stage.actId === 'act2' ? 'volt02_patch_push' : 'omni99_behavior_patch' },
    );
  }

  private spawnBeat(i: number) {
    this.beatsFired[i] = true;
    if (this.stage.gameplayFormatId === 'gate_blitz' && i === 5) this.syncMechPromotion();
    const api = this.createDirectorApi();
    if (this.stage.gameplayFormatId === 'adaptive_scan' && isScanBeat(i)) {
      const { leftLaneRatio, gatesFlipped, dashCount } = this.getBehaviorProfile();
      // 以已完成波数归一化次数，比较偏道、翻门和高频滑步。第二轮优先反制尚未覆盖的习惯。
      const signals: [OmniTargetedPatchId, number][] = [
        ['patch_gate_armor_lock', gatesFlipped / i],
        ['patch_lane_dampener', Math.abs(leftLaneRatio - 0.5) * 2],
        ['patch_shield_fast_track', dashCount / (i * 2)],
      ];
      const ordered = signals.sort((a, b) => b[1] - a[1]);
      const [patch] = ordered.find(([id]) => !this.patches.includes(id)) ?? ordered[0]!;
      if (patch === 'patch_lane_dampener') this.patchLane = leftLaneRatio >= 0.5 ? 0 : 1;
      this.pushPatch(patch);
    }
    if (this.stage.mechanics.includes('mirror_exam') && (i === 3 || i === 7)) {
      const profile = this.halfProfile ?? this.getBehaviorProfile();
      const report = analyzeOmniBehavior(profile, false, {
        core: this.coreBuild,
        beats: i === 3 ? 3 : 6,
        exclude: this.patches,
      });
      if (report.deployedPatchId === 'patch_lane_dampener') this.patchLane = profile.leftLaneRatio >= 0.5 ? 0 : 1;
      this.pushPatch(report.deployedPatchId);
    }
    if (!this.isRoute) {
      this.director.spawnCampaignBeat(this.stage, i, this.level, api);
      return;
    }
    const before = this.gates.length;
    this.director.spawnDynamicBeat((i + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10, this.getDirectorState(), api);
    if (this.level >= 5 && i === 1) this.pushPatch('patch_shield_fast_track');
    if (i % 3 === 1) {
      if (this.level >= 1 || this.patch('patch_lane_dampener') || this.patch('patch_turret_inspector'))
        api.spawnSpecialEnemy('patch_drone', 0, -44);
      if (this.level >= 3) api.spawnSpecialEnemy('healer_bot', 1, -48);
      if (this.director.injectMirage(i, this.level, this.patch('patch_mirage_injection'))) {
        const gate = this.gates.slice(before).find((g) => g.kind === 'add' && g.value > 0);
        if (gate) {
          gate.revealState = 'disguised';
          gate.actualValue = -6;
          gate.value = gate.initialValue = gate.displayedValue = 15;
          gate.label = '+15';
          gate.subLabel = '完美通道 · 信号闪烁';
        }
      }
    }
  }

  private clearArena() {
    this.gates = [];
    this.props = [];
    this.enemies = [];
    this.projectiles = [];
    this.arena.clear();
    this.volley = null;
  }

  private reveal(
    g: M1Gate,
    prismAssisted = false,
    byPlayer = true,
    shotOriginX?: number,
    revealedBy?: 'player' | 'turret' | 'auto' | 'relay',
  ) {
    if (g.revealState !== 'disguised') return;
    g.revealState = 'revealed';
    g.value = g.initialValue = g.displayedValue = g.actualValue!;
    this.miragesRevealed++;
    if (byPlayer) this.playerMiragesRevealed++;
    const guard = this.duoSynergy?.mirageGuard;
    if (this.isRun && guard && this.miragesRevealed % guard.interval === 0 && this.aegisCharges < guard.limit) {
      this.aegisCharges++;
      this.addCallout(this.playerX, 2.15, PLAYER_Z - 0.6, '破幻回盾 +1', 'cyan');
    }
    if (this.stage.actId === 'act3' && this.coreBuild === 'courier_afterimage')
      this.dashCooldown = Math.max(0, this.dashCooldown - TEMPLE_PROTOCOL.dashRefundSec);
    if (this.stage.actId === 'act3' && this.synergyBuild === 'twin_barrages') this.barrageWave(g.x, g.z);
    if (this.stage.gameplayFormatId === 'mirage_audit' && g.revealHits) {
      this.auditStreak++;
      this.formatScore += 40 * Math.min(this.auditStreak, 5);
      g.chargeAccum += g.chargeStepHp * 1.5;
    }
    if (prismAssisted || this.relicLevels.mirror_prism === 2) this.countRelic('mirror_prism');
    if (this.relicLevels.mirror_prism === 2) {
      g.value = g.actualValue = g.displayedValue = Math.floor(g.value / 2);
    }
    Object.assign(g, this.formatGateLabels(g));
    this.pendingEvents.push(
      {
        type: 'mirage_revealed',
        x: g.x,
        z: g.z,
        playerX: this.playerX,
        ...(shotOriginX !== undefined ? { shotOriginX } : {}),
        revealedBy: revealedBy ?? (byPlayer ? 'player' : 'relay'),
      },
      { type: 'voice', lineId: 'act3_mirage_broken' },
    );
  }

  private relay(hero: RelayHero) {
    if (this.boss?.bossKind === 'omni99' && this.boss.phase !== 1) return;
    const ally = hero === 'achi' ? 'couriers' : hero === 'linggong' ? 'electricians' : hero;
    const effect = { achi: '加速带', linggong: '过载雷网', tieshu: '重炮齐射', sunian: '破幻声波' };
    const label = RELAY_NAMES[hero] + ' · ' + effect[hero];
    this.arena.relays = [{ id: this.nextId++, hero, label, progress: 0, x: this.playerX, z: PLAYER_Z - 8 }];
    this.pendingEvents.push({ type: 'ally_relay', ally, label }, { type: 'voice', lineId: 'relay_' + hero });
    if (hero === 'achi') {
      this.setOverclock(3, true);
      this.dashCooldown = 0;
      this.spawnCrescentWave(this.playerX, 1.5);
    }
    if (hero === 'linggong')
      for (const e of this.enemies) {
        e.stunTimer = 1.8;
        this.damageEnemy(e, 170, true, false, undefined, undefined, undefined, 'relay');
      }
    if (hero === 'tieshu') this.launchMissileSalvo(12, 'auto');
    if (hero === 'sunian') {
      for (const g of this.gates) this.reveal(g, false, false, undefined, 'relay');
      if (this.boss) dispelDecoy(this.boss, this.props);
    }
  }

  private countRelic(id: M1RelicId) {
    if (this.relicLevels[id]) this.relicTriggers[id] = (this.relicTriggers[id] ?? 0) + 1;
  }

  private triggerBreakerKey(p: M1Prop) {
    const overloaded = overloadNearbyCoilSentinels(this.enemies, p.z, 24);
    if (overloaded > 0) {
      this.addCallout(p.x, 2.35, p.z, `断电过载 · ${overloaded} 台重盾卫破防!`, 'cyan');
    }
    const lv = this.relicLevels.breaker_key;
    if (!lv) return;
    this.countRelic('breaker_key');
    this.reinforce(1, 'breaker_key');
    this.syncMechPromotion();
    this.dashCooldown = Math.max(0, this.dashCooldown - 0.6);
    if (lv === 2) this.shock(p.x, p.z, 6, 250);
  }

  /** 用事件标明技能来源，避免把同色的敌方警告、掉落特效一起换色。 */
  private protocolWave(x: number, z: number, color: string, radius: number) {
    const wave: SimEvent = { type: 'shockwave', x, z, color, radius };
    if (this.stage.actId !== 'act1') wave.protocol = true;
    this.pendingEvents.push(wave);
  }

  private barrageWave(x: number, z: number) {
    const dam = this.stage.actId === 'act2';
    const radius = dam ? DAM_PROTOCOL.barrageRadius : 9;
    this.shock(x, z, radius, 140, dam ? '#38eeff' : '#ffcf51');
    if (!dam) {
      for (const e of this.enemies) {
        if (!e.dead && e.isHoloDecoy && Math.hypot(e.x - x, e.z - z) <= radius) {
          this.damageEnemy(e, e.hp, true, false, undefined, undefined, undefined, 'support_aoe');
        }
      }
    }
  }

  private shock(x: number, z: number, radius: number, amount: number, protocolColor?: string) {
    if (protocolColor) this.protocolWave(x, z, protocolColor, radius);
    else this.pendingEvents.push({ type: 'shockwave', x, z, radius, color: '#77deff' });
    for (const e of this.enemies)
      if (!e.dead && Math.hypot(e.x - x, e.z - z) <= radius)
        this.damageEnemy(e, amount, true, false, undefined, undefined, undefined, 'support_aoe');
  }

  private recordDodge() {
    if (this.boss?.metaPlaque?.active || this.boss?.masterSwitch?.active) return;
    this.arena.recordChoice(this.playerX);
    this.dodges++;
    this.addOvercontrolCharge(7);
    this.countRelic('analog_watch');
    this.bankCrescent();
    if (this.relicLevels.analog_watch) this.criticalTimer = this.relicLevels.analog_watch === 2 ? 1.1 : 0.6;
  }

  private bankCrescent() {
    if (this.mods.includes('mod_crescent_charge_bank')) this.crescentCharges = Math.min(3, this.crescentCharges + 1);
  }

  /** 每种补盾效果各有上限，拆解军火箱获得的额外层数独立保留。 */
  private rechargeAegis(limit: number) {
    if (this.aegisCharges < limit) this.aegisCharges++;
  }

  private recycleArmor() {
    if (this.mods.includes('mod_break_aegis_recycle') && this.recycleTimer <= 0) {
      this.recycleTimer = 8;
      this.rechargeAegis(3);
    }
  }

  private get armorBonus() {
    return this.relicLevels.welder_gloves === 2 ? 1.42 : this.relicLevels.welder_gloves ? 1.24 : 1;
  }

  private partMultiplier(x: number) {
    return this.armorBonus * (this.focusTime >= 1.2 && laneOf(x) === this.lastCommittedLane ? 1.55 : 1);
  }

  private stepSupport(dt: number) {
    const a = this.arena;
    if (this.mods.includes('mod_armor_shred_stack')) this.focusTime += dt;
    this.recycleTimer = Math.max(0, this.recycleTimer - dt);
    this.criticalTimer = Math.max(0, this.criticalTimer - dt);
    if (this.mods.includes('mod_turret_tesla_grid') && this.turrets.length >= 2) {
      const [l, r] = this.turrets;
      if (this.tick % 6 === 0) {
        this.pendingEvents.push({
          type: 'chain_arc',
          x1: l!.x,
          z1: l!.z,
          x2: r!.x,
          z2: r!.z,
          source: 'turret_grid',
        });
      }
      for (const e of this.enemies)
        if (!e.dead && Math.abs(e.z - TURRET_FLANK_Z) < 1.5 && Math.abs(e.x) <= TURRET_FLANK_X)
          this.damageEnemy(e, 1300 * dt, false, false, undefined, undefined, undefined, 'support_aoe');
    }
    const v = this.volley;
    if (v && (v.timer -= dt) <= 0) {
      this.projectiles.push({
        id: this.nextId++,
        x: v.x,
        y: 1,
        z: PLAYER_Z - 1,
        vx: 0,
        vz: -48,
        damage: 80 * this.getDebugDamageMultiplier(),
        kind: 'cyan',
        visualKind: 'dash_bolt',
        source: 'auto',
        pierceLeft: 2,
        life: 0.75,
      });
      v.timer += 0.11;
      if (--v.left === 0) this.volley = null;
    }
    if (!this.squad.hasArcDrone) return;
    this.droneCooldown -= dt;
    if (this.droneCooldown <= 0) this.droneCooldown = 6;
    if (this.droneCooldown < 3.5) {
      a.drone = null;
      return;
    }
    const target = this.enemies.filter((e) => !e.dead && e.z < 0 && e.z > -32).sort((a, b) => a.z - b.z)[0];
    const x = this.playerX + 0.6 * Math.cos(this.elapsed * 3),
      z = PLAYER_Z - 2;
    a.drone = { active: true, x, z, aimX: target?.x ?? x, aimZ: target?.z ?? -12 };
    if (target && this.tick % 20 === 0) {
      this.pendingEvents.push({
        type: 'chain_arc',
        x1: x,
        z1: z,
        x2: target.x,
        z2: target.z,
        source: 'arc_drone',
      });
      this.damageEnemy(target, 100, true, false, undefined, undefined, undefined, 'support_aoe');
    }
  }

  /** 仅将影响指令的离散状态计入版本，连续坐标、转角和预警进度不参与。 */
  private syncTactic() {
    const b = this.boss;
    if (!b) return;
    const e = b.eliteState;
    const key = [
      b.phase,
      b.capLeftBroken,
      b.capRightBroken,
      b.stunTimer > 0,
      b.ringAttack?.phase === 'charging' ? b.ringAttack.lane : b.railTelegraphLane,
      getBossShieldProtectionSide(b),
      e?.phaseTag,
      e?.lockedLane,
      e?.guardedLane,
      e?.weakpointExposed,
      e?.decoySide,
      b.bossPhaseLocked,
      b.replayLaserLane,
      b.voltWindow,
      b.energizedLane,
      b.exposedLane,
      b.metaPlaque?.swipeUnlocked,
      b.metaPlaque?.shattered,
      Boolean(b.metaPlaque?.active && (b.metaPlaque.fakeAcceptClicks >= 2 || (b.metaPlaque.elapsedSec ?? 0) >= 4.2)),
      b.dataRings?.filter((r) => r.broken).length,
      b.masterSwitch?.active,
      b.masterSwitch?.phase,
      b.omniOmega?.enraged,
      b.omniOmega?.judgment?.phase === 'charging' ? `${b.omniOmega.judgment.beat}:${b.omniOmega.judgment.lane}` : null,
      (b.omniOmega?.exposedTimer ?? 0) > 0,
      b.masterSwitch?.promptLevel,
      this.arena.storms.find((z) => !z.struck)?.id,
      this.arena.balls.some((ball) => ball.locked),
    ].join('/');
    if (key === this.tacticState) return;
    this.tacticState = key;
    b.tacticRevision++;
    if (!this.isRoute && b.active && typeof b.phase === 'number') {
      this.addCallout(0, 2.4, b.z, getBossHudDirective(b), 'gold', 'boss_tactic', getBossTacticStateKey(b));
    }
  }

  /** 装甲蜘蛛分批沿一侧逼近，锁道预警期与精英同侧，给另一道留下撤离通路。 */
  private deployEscorts(b: M1BossState) {
    const escort = ESCORTS[b.encounterId];
    if (
      !escort ||
      b.elapsedInBoss < this.nextEscort ||
      (b.bossKind === 'omni99' && (b.phase !== 1 || b.elapsedInBoss > 16))
    )
      return;
    const lane = b.eliteState?.lockedLane ?? this.escortRng.pick([0, 1] as const);
    const flank = this.escortRng.bool(this.isRun && this.stage.actId === 'act3' ? 0.26 : 0.5) ? 1.65 : 1.25;
    const drone = this.makeBaseEnemy('drone', 'drone', lane === 0 ? -flank : flank, -12, escort.hp, false, true);
    drone.scale = 1.45;
    drone.radius = 0.85;
    drone.speed = 1;
    drone.troopDamage = this.isRun ? escort.runDamage : escort.damage;
    this.enemies.push(drone);
    const interval = b.encounterId === 'elite_1_2_crusher_rig' ? 2.35 : 1.48;
    this.nextEscort = b.elapsedInBoss + interval + this.escortRng.next() * 0.65;
  }

  private stepEncounter(b: M1BossState, dt: number) {
    const a = this.arena;
    this.deployEscorts(b);
    if (b.bossKind === 'elite') {
      prepareCrusher(b, a, SCROLL_SPEED, this.warningScale);
      stepElite(
        b,
        a,
        dt,
        this.playerX,
        this.props,
        (lane, staggered) => {
          if (staggered) {
            this.spawnStrikerWave(lane, -14.2, 2, 210);
            this.spawnStrikerWave(lane, -20.6, 4, 210);
          } else {
            this.spawnStrikerWave(lane, -16, 6, 210);
          }
        },
        this.warningScale,
        SCROLL_SPEED,
        this.clockRate,
      );
      if (
        !this.trainingDrill &&
        b.encounterId === 'elite_3_1_holo_sentinel' &&
        b.p2Attacks === 1 &&
        b.eliteState?.decoySide != null &&
        !b.eliteState.sunianRelayed
      ) {
        b.eliteState.sunianRelayed = true;
        this.relay('sunian');
      }
    } else if (b.bossKind === 'volt02') {
      const prevPhase = b.phase;
      if (!b.stunTimer) b.attackTimer -= dt * (this.clockRate - 1);
      stepVolt(b, a, dt, this.playerX, SCROLL_SPEED, this.warningScale, this.isRun);
      if (b.phase !== prevPhase) {
        this.hitstopTimer = Math.max(this.hitstopTimer, b.phase === 3 ? 0.095 : 0.075);
        this.shakeTrauma = 1.0;
        this.eventBanner = {
          text:
            b.phase === 3
              ? 'PHASE III // 外甲崩裂 · VOLT-02 过载风暴核全开!'
              : 'PHASE II // 双磁电涡轮升空 · 稳站诱雷破双轴!',
          tone: 'red',
        };
        this.eventBannerTimer = 4.2;
      }
    } else if (b.bossKind === 'omni99') {
      if (b.phase === 1) {
        b.attackTimer -= dt * (this.clockRate - 1);
        stepReplay(b, dt, a, this.createDirectorApi(), this.playerX);
        if (b.hp <= b.maxHp * 0.66 && b.p1Attacks >= 4 && !a.relays.length) {
          this.clearArena();
          this.setTargetX(this.playerX);
          b.bossPhaseLocked = false;
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.08);
          this.shakeTrauma = 0.92;
          offerPlaque(b, this.playerX, a, this.intensityDef.bossHpMult);
        }
      } else if (b.phase === 2) {
        if (b.metaPlaque?.active) aimSeal(b.metaPlaque, this.playerX, this.tick, dt);
        stepRings(b, this.playerX, dt, a, this.warningScale, this.clockRate);
      } else if (b.phase === 4 && b.omniOmega) {
        const activeAnchor = this.props.find(
          (p) => !p.destroyed && p.kind === 'fuel_barrel' && p.omegaAnchorCycle === b.omniOmega!.cycle,
        );
        stepOmniOmega(
          b,
          dt,
          a,
          this.createDirectorApi(),
          this.playerX,
          this.warningScale,
          this.clockRate,
          activeAnchor?.omegaAnchorSafeLane ?? null,
          () => {
            this.hitstopTimer = Math.max(this.hitstopTimer, 0.07);
            this.shakeTrauma = 0.95;
            this.eventBanner = { text: 'OMNI Ω 算力过载 200% · 终极狂暴二档启动!', tone: 'red' };
            this.eventBannerTimer = 4.0;
            this.addCallout(0, 2.75, b.z, '奇点暴走二档 · 双拍提速!', 'red', 'boss_major');
          },
          () => {
            this.addCallout(this.playerX, 2.1, PLAYER_Z - 0.6, '双拍完美闪避 · 核心暴露 1.55x!', 'cyan');
          },
        );
      }
    }
  }

  private hitEncounter(b: M1BossState, p: M1Projectile, x0: number, z0: number) {
    const a = this.arena;
    const afterimage = this.coreBuild === 'courier_afterimage';
    const runTurrets = this.isRun && this.duoSynergy?.id !== 'bastion_lock';
    let damage =
      p.damage *
      this.partMultiplier(p.x) *
      (this.isRun && afterimage && this.synergyBuild !== 'twin_barrages' ? 1.12 : 1) *
      (this.squad.hasMiniCrescent ? COURIER_ENCOUNTER_DAMAGE[b.encounterId] ?? 1 : 1) *
      (afterimage && p.source === 'player' ? (b.encounterId === 'elite_3_2_mirror_engineers' ? 1.29 : 1.18) : 1) *
      (this.coreBuild === 'missile_turrets' && (b.encounterId === 'elite_1_2_crusher_rig' || runTurrets) ? 1.12 : 1);
    if (b.bossKind === 'volt02' && this.synergyBuild === 'aegis_overdrive')
      damage *= 1 + DAM_PROTOCOL.aegisVoltPct / 100;
    if (b.bossKind === 'volt02' && b.phase === 2 && !(b.capLeftBroken && b.capRightBroken)) {
      if (this.coreBuild === 'heavy_mech_flak') damage *= 1 + DAM_PROTOCOL.flakTurbinePct / 100;
      if (this.synergyBuild === 'chain_overload') damage *= 1 + DAM_PROTOCOL.chainTurbinePct / 100;
      if (afterimage && p.isCrescent) damage *= 1 + DAM_PROTOCOL.crescentTurbinePct / 100;
      const hit = hitTurbine(b, p, x0, z0, damage * this.weakpointBonus *
        (p.modules?.includes('sonic_reveal_mod') ? 1.15 : 1), a);
      if (hit) {
        this.countRelic('welder_gloves');
        this.addOvercontrolCharge(0.45);
      }
      return hit;
    }
    if (Math.min(z0, p.z) > b.z + 0.85 || Math.max(z0, p.z) < b.z - 0.85 || Math.abs(p.x) > 3.6) return false;
    if (b.bossKind === 'volt02' && b.stunTimer <= 0) {
      if (b.voltWindow !== 'exposed' || b.exposedLane !== laneOf(p.originX ?? p.x) ||
          b.exposedLane !== laneOf(this.playerX)) return true;
      if (b.phase === 1) damage *= 1.24;
    }
    if (b.bossKind === 'omni99' && !b.metaPlaque?.active && this.synergyBuild === 'aegis_overdrive')
      damage *= 1 + TEMPLE_PROTOCOL.aegisOmniPct / 100;
    if (b.encounterId === 'elite_3_2_mirror_engineers' && this.coreBuild === 'heavy_mech_flak')
      damage *= 1 + TEMPLE_PROTOCOL.flakBonusPct / 100;
    if (b.bossKind === 'omni99' && b.phase === 4 && b.omniOmega) {
      if (this.coreBuild === 'heavy_mech_flak') damage *= 1 + TEMPLE_PROTOCOL.flakBonusPct / 100;
      if (afterimage && p.isCrescent) damage *= 1 + TEMPLE_PROTOCOL.crescentBonusPct / 100;
      if (this.synergyBuild === 'chain_overload') damage *= 1 + TEMPLE_PROTOCOL.chainBonusPct / 100;
      const prevOmegaHp = b.omniOmega.hp;
      const defeated = hitOmniOmega(
        b,
        p,
        damage * this.weakpointBonus * (p.modules?.includes('sonic_reveal_mod') ? 1.15 : 1),
        a,
      );
      if (b.omniOmega.hp < prevOmegaHp) {
        this.addOvercontrolCharge(b.omniOmega.exposedTimer > 0 ? 0.45 : 0.24);
      }
      if (defeated) {
        this.clearArena();
        this.triggerBossLiberation();
      }
      return true;
    }
    if (b.bossKind === 'omni99' && b.phase === 2) {
      if (this.coreBuild === 'heavy_mech_flak') damage *= 1 + TEMPLE_PROTOCOL.flakBonusPct / 100;
      if (!b.metaPlaque?.active && afterimage && p.isCrescent)
        damage *= 1 + TEMPLE_PROTOCOL.crescentBonusPct / 100;
      if (!b.metaPlaque?.active && this.synergyBuild === 'chain_overload')
        damage *= 1 + TEMPLE_PROTOCOL.chainBonusPct / 100;
      const part = b.metaPlaque?.active ? b.metaPlaque : b.dataRings?.find((r) => !r.broken);
      const before = part?.hp;
      hitOmni(
        b,
        p,
        damage * this.weakpointBonus * (p.modules?.includes('sonic_reveal_mod') ? 1.15 : 1),
        a,
        this.intensityDef.bossHpMult,
      );
      if (part?.hp !== before) {
        this.countRelic('welder_gloves');
        if (!b.metaPlaque?.active) this.addOvercontrolCharge(0.3);
      }
      if (b.dataRings?.every((r) => r.broken)) {
        this.clearArena();
        this.setTargetX(this.playerX);
        openSwitch(b, this.playerX, a);
      }
      return true;
    }
    if (b.masterSwitch?.active || b.phase === 'liberating') return true;
    const prevDecoySide = b.eliteState?.decoySide;
    let mult = b.eliteState ? eliteHitMultiplier(b, p, this.props) : b.stunTimer > 0 ? 1.5 : 1;
    if (prevDecoySide !== undefined && b.eliteState && b.eliteState.decoySide === undefined) {
      this.pendingEvents.push({
        type: 'elite_shield_broken',
        bossInstanceId: b.bossInstanceId,
        variant: b.eliteState.variant,
        reason: 'decoy_dispel',
        playerX: this.playerX,
        shotOriginX: p.originX ?? p.x,
        attackSource: p.source,
        decoySide: prevDecoySide,
      });
    }
    if (!mult) return true;
    // 全息卫士真身的常规命中也有 1.15 倍伤害，只有破幻后暴露的核心才吃调谐器加成。
    const weakpoint =
      b.eliteState?.variant === 'elite_3_1_holo_sentinel'
        ? b.eliteState.weakpointExposed && mult > 1
        : mult > 1 || (b.eliteState?.variant === 'elite_1_2_crusher_rig' && mult === 1);
    let eliteWindowOpen: boolean | undefined;
    const shotOriginX = p.originX ?? p.x;
    if (b.eliteState) {
      const es = b.eliteState;
      const side = laneOf(p.x);
      const originSide = laneOf(shotOriginX);
      const inExplicitLane = Math.abs(shotOriginX) >= 0.55;
      switch (es.variant) {
        case 'elite_1_1_twin_shield':
          eliteWindowOpen =
            es.weakpointExposed ||
            (inExplicitLane && side !== laneOf(b.shieldVisualX) && originSide !== laneOf(b.shieldVisualX));
          break;
        case 'elite_1_2_crusher_rig':
          eliteWindowOpen =
            es.guardedLane == null &&
            (b.stunTimer > 0 ||
              (inExplicitLane && side === laneOf(es.weakpointX) && originSide === laneOf(es.weakpointX)));
          break;
        case 'elite_2_1_arc_sweeper':
          eliteWindowOpen = es.weakpointExposed;
          break;
        case 'elite_2_2_spider_broodmother':
          eliteWindowOpen = es.guardedLane == null;
          break;
        case 'elite_3_1_holo_sentinel':
          eliteWindowOpen =
            es.weakpointExposed ||
            (inExplicitLane && es.decoySide !== undefined && side !== es.decoySide && originSide !== es.decoySide);
          break;
        case 'elite_3_2_mirror_engineers':
          eliteWindowOpen =
            b.stunTimer > 0 ||
            (inExplicitLane && side !== laneOf(b.shieldVisualX) && originSide !== laneOf(b.shieldVisualX));
          break;
      }
    }
    if (weakpoint) mult *= this.weakpointBonus * (p.modules?.includes('sonic_reveal_mod') ? 1.15 : 1);
    const floor =
      b.isActBoss && b.phase === 1 ? b.maxHp * 0.66 : b.phase === 2 && b.bossKind === 'volt02' ? b.maxHp * 0.25 : 0;
    const actualDamage = Math.min(Math.max(0, b.hp - floor), damage * mult);
    if (actualDamage > 0) {
      this.countRelic('welder_gloves');
      this.addOvercontrolCharge(weakpoint || mult > 1 ? 0.42 : 0.2);
    }
    b.hp = Math.max(floor, b.hp - damage * mult);
    if (b.bossKind === 'omni99' && b.phase === 1) b.bossPhaseLocked = b.hp === floor;
    if (actualDamage > 0) b.hitFlash = mult > 1 ? 1 : 0.55;
    this.pendingEvents.push({
      type: 'hit_enemy',
      x: p.x,
      z: b.z,
      damage: actualDamage,
      crit: mult > 1 && actualDamage > 0,
      shielded: !actualDamage || mult < 0.5,
      visualKind: p.visualKind,
      bossInstanceId: b.bossInstanceId,
      eliteVariant: b.eliteState?.variant,
      eliteWindowOpen,
      eliteHitMult: mult,
      shotOriginX,
      attackSource: p.source,
      decoySide: b.eliteState?.decoySide,
      weakpointExposed: b.eliteState?.weakpointExposed,
    });
    if (b.hp <= 0) this.triggerBossLiberation();
    return true;
  }

  private getDirectorState() {
    return {
      troopCount: this.troopCount,
      turretCount: this.turrets.length,
      mechCount: this.mechCount,
      dashesUsed: this.dashesUsed,
      barrelsExploded: this.barrelsExploded,
      gatesFlipped: this.gatesFlipped,
      coreBuild: this.coreBuild,
      scrollDistance: this.scrollDistance,
      startingSquadId: this.startingSquadId,
    };
  }

  private freezeSteeringState(): void {
    this.targetX = this.playerX;
    this.playerTilt = 0;
    // 主动暂停结束当前手势。自动检查站会截断低帧率的一帧，恢复后仍须消费后续逻辑步的输入。
    if (this.status === 'paused') {
      this.inputQueue = [];
      this.overcontrolBurstQueue = [];
      this.switchPullQueue = [];
      if (this.boss?.masterSwitch?.active) releaseSwitch(this.boss.masterSwitch);
    }
    this.stepAccumulator = 0;
  }

  /** 对齐页面真实开局 / 恢复时刻，清零非战斗阶段残余步长累加器（P1-07） */
  resetStepAccumulator(): void {
    this.stepAccumulator = 0;
  }

  startRun(): void {
    const startVoiceId = resolveStageStartVoice(this.stage.id, this.startingSquadId);
    if (this.status === 'ready') {
      this.status = 'playing';
      this.stepAccumulator = 0;
      this.pendingEvents.push({ type: 'voice', lineId: startVoiceId });
    } else if (this.status === 'paused') {
      this.status = 'playing';
      this.stepAccumulator = 0;
    } else if (this.status === 'victory' || this.status === 'defeat') {
      this.reset('playing', { ...this.config, debugTainted: this.debugTainted });
      this.pendingEvents.push({ type: 'voice', lineId: startVoiceId });
    }
  }

  togglePause(): void {
    if (this.status === 'playing') {
      this.status = 'paused';
      this.freezeSteeringState();
    } else if (this.status === 'paused') {
      this.status = 'playing';
      this.freezeSteeringState();
    }
  }

  selectWeaponCrateOption(choice: WeaponCrateChoice): void {
    const offer = this.pendingCrateChoice;
    if (this.status !== 'choosing' || !offer || this.troopCount <= 0) return;
    const prevTroops = this.troopCount;
    const prevOverclock = this.overclockTimer;
    let weaponChanged = false;
    let moduleOverclocked = false;
    if (choice === 'equip') {
      weaponChanged = this.weaponId !== offer.weaponId;
      this.weaponId = offer.weaponId;
      if (offer.weaponId === 'overload_gatling' || !weaponChanged) {
        this.setOverclock(20, true);
      } else {
        this.permanentWeapon = offer.weaponId;
      }
    } else if (choice === 'extract_module') {
      if (!this.weaponModules.includes(offer.moduleId)) {
        this.weaponModules = Object.freeze([...this.weaponModules, offer.moduleId]);
      } else {
        // 已有同款模块时改为“模块过载整备”：独立 +18% 增伤 12s（不依赖摇滚卡带）+ 超频 12s + 护盾 +1（M-04 / P1-08）
        moduleOverclocked = true;
        this.setOverclock(12, true);
        this.moduleBoostTimer = Math.max(this.moduleBoostTimer, 12);
        this.aegisCharges++;
      }
    } else if (choice === 'salvage') {
      this.reinforce(2, 'crate_salvage');
      this.aegisCharges++;
      this.setOverclock(10, true);
      this.syncMechPromotion();
    } else return;
    const troopsAdded = Math.max(0, this.troopCount - prevTroops);
    const overclockExtended = this.overclockTimer > prevOverclock + 1e-6;
    this.pendingCrateChoice = null;
    this.status = 'playing';
    this.freezeSteeringState();
    this.pendingEvents.push({
      type: 'crate_resolved',
      x: this.playerX,
      z: PLAYER_Z,
      choice,
      weaponId: offer.weaponId,
      moduleId: offer.moduleId,
      weaponChanged,
      moduleOverclocked,
      troopsAdded,
      overclockExtended,
    });
    this.pendingEvents.push({ type: 'shockwave', x: this.playerX, z: PLAYER_Z, color: '#ffbe38', radius: 4.0 });
    this.advanceTrainingDrill(0);
  }

  /**
   * 3-3 实体总电闸显式主动拉闸接口（H-01）：
   * - 仅在玩家已主动移回正中（alignedAtCenter）时驱动拉杆下压，纯横向滑动绝不会代玩家完成拉闸；
   * - commit=true 且 progress>=1 时正式断电并进入晨曦解放。
   */
  setMasterSwitchPull(progress: number, commit = false): boolean {
    if (this.status !== 'playing' || !this.boss?.masterSwitch?.active) return false;
    const pulled = pullSwitch(this.boss.masterSwitch, progress, commit);
    if (pulled) {
      this.switchPullQueue = [];
      this.pendingEvents.push({ type: 'master_switch_pulled' });
      // 演练课 DRILL-16 专注练习牌匾/数据环/拉闸，拉闸直接解放；正式 3-3 拉闸触发「假断电反转 -> OMNI Ω 第四阶段奇点暴走」！
      if (this.trainingDrill?.drillId === 'boss_act3_omni99') {
        this.triggerBossLiberation();
      } else {
        this.triggerOmniOmegaPhase4();
      }
    }
    return pulled;
  }

  /** 3-3 假断电反转：拉下物理总闸瞬间触发备用奇点协议，进化至第四阶段 OMNI Ω 终极狂暴态 */
  private triggerOmniOmegaPhase4(): void {
    const b = this.boss;
    if (!b || b.bossKind !== 'omni99') {
      this.triggerBossLiberation();
      return;
    }
    this.clearArena();
    const omegaMaxHp = Math.round(b.maxHp * 0.4);
    b.code = 'OMNI Ω';
    b.name = 'OMNI Ω · 奇点暴走体';
    b.phase = 'to_phase4';
    b.phaseTimer = BOSS_TO_P4_DURATION;
    b.phaseProgress = 0;
    b.phaseTransitionFlash = 1.0;
    b.phaseTransitionPhase = 4;
    b.armorDetached = true;
    b.ringAttack = undefined;
    b.railTelegraphLane = null;
    b.railTelegraphProgress = 0;
    b.railBeamLane = null;
    b.railBeamFlash = 0;
    b.stunTimer = 0;
    b.omniOmega = createOmniOmegaState(omegaMaxHp);
    b.maxHp = omegaMaxHp;
    b.hp = Math.round(omegaMaxHp * 0.05);
    this.hitstopTimer = 0.095;
    this.shakeTrauma = 1.0;
    this.eventBanner = {
      text: 'WARNING // 检测到未授权断电 — 备用奇点协议「OMNI Ω」强制接管!',
      tone: 'red',
    };
    this.eventBannerTimer = 4.6;
    this.pendingEvents.push({ type: 'boss_phase', phase: 4 });
    this.pendingEvents.push({ type: 'shockwave', x: 0, z: b.z, color: '#ff2b4a', radius: 11.5 });
    this.pendingEvents.push({ type: 'shockwave', x: 0, z: b.z, color: '#ffd15c', radius: 7.5 });
    this.clearPendingBossTacticCallouts();
    this.addCallout(0, 2.85, b.z, '假断电反转 · OMNI Ω 觉醒!', 'red', 'boss_major');
  }

  /** Debug 快捷入口：直达 3-3 第四阶段 OMNI Ω 奇点暴走终局战（隔离旧连闯构筑/炮台/遗物/模块） */
  jumpToBossPhase4(seed?: number): void {
    const cleanCfg: CampaignRunConfig = {
      ...createDefaultRunConfig('3-3', this.config.squadId, seed ?? this.runSeed),
      combatIntensity: this.config.combatIntensity,
      debugTainted: true,
    };
    this.reset('playing', cleanCfg);
    this.beatsFired = this.beatsFired.map(() => true);
    this.introRouteVoiceSent = true;
    this.clearArena();
    this.turrets = [];
    this.weaponModules = [];
    this.relicLevels = Object.create(null);
    this.relicTriggers = Object.create(null);
    this.relicsCollected = [];
    this.estopCharges = 0;
    this.scrollDistance = this.stage.runDistance;
    this.elapsed = 88;
    this.checkpoint1Done = true;
    this.checkpoint2Done = true;
    this.troopCount = 24;
    this.peakTroops = 24;
    this.aegisCharges = 2;
    this.coreBuild = 'courier_afterimage';
    this.synergyBuild = 'chain_overload';
    this.duoSynergy = resolveDuoSynergy(this.coreBuild, this.synergyBuild, this.stage.actId);
    this.weaponId = this.permanentWeapon = 'sonic_cannon';
    this.syncMechPromotion();
    this.pendingEvents = [];
    this.spawnRoute01Boss(0.1);
    // 直达四阶段时不触发 P1 开场对白，仅保留四阶段觉醒事件与语音
    this.pendingEvents = [];
    if (this.boss) {
      this.boss.entryProgress = 1;
      this.boss.masterSwitch = null;
      this.triggerOmniOmegaPhase4();
      this.boss.phase = 4;
      this.boss.phaseTimer = 0;
      this.boss.phaseProgress = 1;
      this.boss.hp = this.boss.maxHp;
      this.boss.attackTimer = 0.65;
    }
  }

  /** 松开未拉满的实体总电闸时，机械弹簧将其复位回直立状态并撤销未执行的后续拉闸队列（P1-02）。 */
  releaseMasterSwitchPull(): void {
    this.switchPullQueue = [];
    if (!this.boss?.masterSwitch?.active) return;
    releaseSwitch(this.boss.masterSwitch);
  }

  /** 按逻辑时钟排入确定性拉闸输入，保证触控、键盘与 6/20/30/60/90/120 Hz 回放严格同序（P1-01）。 */
  scheduleMasterSwitchPull(progress: number, commit: boolean, atTimeSec: number): void {
    if (this.status !== 'playing') return;
    const t = Math.max(this.simClockSec, atTimeSec);
    const seq = ++this.inputSeq;
    let idx = this.switchPullQueue.length;
    while (idx > 0 && this.switchPullQueue[idx - 1]!.atSec > t) idx -= 1;
    this.switchPullQueue.splice(idx, 0, { atSec: t, seq, progress, commit });
  }

  /** 按逻辑时钟排入键盘步进拉闸，在实际逻辑步重新校验归中状态后再叠加进度（P1-01）。 */
  scheduleMasterSwitchStep(stepDelta: number, atTimeSec: number): void {
    if (this.status !== 'playing') return;
    const t = Math.max(this.simClockSec, atTimeSec);
    const seq = ++this.inputSeq;
    let idx = this.switchPullQueue.length;
    while (idx > 0 && this.switchPullQueue[idx - 1]!.atSec > t) idx -= 1;
    this.switchPullQueue.splice(idx, 0, { atSec: t, seq, stepDelta });
  }

  /** 按逻辑时钟排入松手复位，确保松手后不会继续执行早先排队的提交（P1-02）。 */
  scheduleMasterSwitchRelease(atTimeSec: number): void {
    if (this.status !== 'playing') return;
    const t = Math.max(this.simClockSec, atTimeSec);
    const seq = ++this.inputSeq;
    // 撤销同一时刻及之后的未提交拉闸，仅保留更早的输入再按序复位
    this.switchPullQueue = this.switchPullQueue.filter((entry) => entry.atSec < t - 1e-9);
    this.switchPullQueue.push({ atSec: t, seq, release: true });
  }

  selectProtocol(protocolId: M1ProtocolId): void {
    // 旧版回放仅保存检查站选择，遇到武器箱时沿用原换装规则。
    if (this.pendingCrateChoice) return this.selectWeaponCrateOption('equip');
    const choice = getProtocolChoicesForAct(this.stage.actId, this.checkpointTier).find((p) => p.id === protocolId);
    if (this.status !== 'choosing' || !choice) return;
    const title = this.stage.actId === 'act1' ? undefined : choice.title;
    this.status = 'playing';
    this.freezeSteeringState();
    this.hitstopTimer = 0.04;
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.58);

    const isCoreChoice =
      protocolId === 'missile_turrets' || protocolId === 'courier_afterimage' || protocolId === 'heavy_mech_flak';
    if (
      this.campaignProgression &&
      ((isCoreChoice && this.coreBuild !== null) || (!isCoreChoice && this.synergyBuild !== null))
    ) {
      this.swapOrOverclockProtocol(protocolId, title);
      return;
    }
    this.grantFirstProtocol(protocolId, title);
  }

  /** 协议拆分（2/3）：首次获得核心或二阶协同协议 */
  private grantFirstProtocol(protocolId: M1ProtocolId, title: string | undefined): void {
    if (protocolId === 'missile_turrets' || protocolId === 'courier_afterimage' || protocolId === 'heavy_mech_flak') {
      this.coreBuild = protocolId;
      if (protocolId === 'missile_turrets') {
        this.weaponId = 'micro_missiles';
        this.deployTurret(-1, 36);
        this.deployTurret(1, 36);
        this.launchMissileSalvo(6);
        this.protocolWave(this.playerX, PLAYER_Z - 1, '#ffbe38', 7.2);
        this.addCallout(this.playerX, 2.2, PLAYER_Z - 1.2, title ?? '追踪导弹双炮台上线!', 'gold');
      } else if (protocolId === 'courier_afterimage') {
        this.weaponId = 'dual_pulse';
        this.dashCooldown = 0;
        this.spawnCrescentWave(this.playerX);
        this.protocolWave(this.playerX, PLAYER_Z - 1, '#38e8ff', 7.5);
        this.pendingEvents.push({ type: 'voice', lineId: 'courier_build_online' });
        this.addCallout(this.playerX, 2.2, PLAYER_Z - 1.2, title ?? '快运残影新月刃启动!', 'cyan');
      } else {
        this.weaponId = 'breach_shotgun';
        this.reinforce(M1_BUILD_STATS.heavy_mech_flak.bonusTroops, 'heavy_mech_flak');
        this.syncMechPromotion(true, true);
        this.addCallout(
          this.playerX,
          2.3,
          PLAYER_Z - 1.2,
          `${title ?? '蓝金重机甲空降'} (+${M1_BUILD_STATS.heavy_mech_flak.bonusTroops} 兵)!`,
          'mech',
        );
      }
      this.permanentWeapon = this.weaponId;
      return;
    }

    // 检查站 2：二阶协同超频 + 3×3 独立双重化学融合（Duo Synergy）！
    this.synergyBuild = protocolId;
    this.duoSynergy = resolveDuoSynergy(this.coreBuild, this.synergyBuild, this.stage.actId);

    if (protocolId === 'chain_overload') {
      this.protocolWave(this.playerX, PLAYER_Z - 1, '#a87bff', 7.5);
      this.addCallout(this.playerX, 2.2, PLAYER_Z - 1.2, title ?? '高压跳闪过载激活!', 'cyan');
    } else if (protocolId === 'twin_barrages') {
      const turretDur = this.duoSynergy?.id === 'salvo_overclock' ? 70 : 45;
      this.deployTurret(-1, turretDur);
      this.deployTurret(1, turretDur);
      this.protocolWave(this.playerX, PLAYER_Z - 1, '#ffbe38', 7.5);
      this.addCallout(this.playerX, 2.2, PLAYER_Z - 1.2, title ?? '双倍齐射扩张阀上线!', 'gold');
    } else {
      const aegisBonus = M1_BUILD_STATS.aegis_overdrive.bonusTroops;
      this.reinforce(aegisBonus, 'aegis_overdrive');
      this.syncMechPromotion(true);

      if (this.duoSynergy?.id === 'bastion_lock') {
        this.deployTurret(-1, 68);
        this.deployTurret(1, 68);
        this.rechargeAegis(2);
      }
      this.protocolWave(this.playerX, PLAYER_Z - 1, '#38e8ff', 7.5);
      this.addCallout(this.playerX, 2.2, PLAYER_Z - 1.2, `${title ?? '破核护盾'} +${aegisBonus} 增援!`, 'cyan');
    }

    if (this.duoSynergy) {
      this.eventBanner = {
        text: `${this.duoSynergy.tag} · 【${this.duoSynergy.title}】已激活！${this.duoSynergy.desc}`,
        tone: 'gold',
      };
      this.eventBannerTimer = 4.6;
      this.protocolWave(this.playerX, PLAYER_Z - 1.4, '#ffd65c', 9.2);
      this.addCallout(this.playerX, 2.75, PLAYER_Z - 1.5, `融合技 · ${this.duoSynergy.title}!`, 'gold');
    }
  }

  /**
   * 协议拆分（3/3）：九关战役继承局检查站——更换协议（不重复发一次性奖）或按幕受控超频
   */
  private swapOrOverclockProtocol(protocolId: M1ProtocolId, title: string | undefined): void {
    const cp = this.campaignProgression!;
    const isCoreChoice =
      protocolId === 'missile_turrets' || protocolId === 'courier_afterimage' || protocolId === 'heavy_mech_flak';
    const isSame = isCoreChoice ? this.coreBuild === protocolId : this.synergyBuild === protocolId;

    if (isSame) {
      if (
        (isCoreChoice && this.coreBuild === 'missile_turrets') ||
        (!isCoreChoice && this.synergyBuild === 'twin_barrages')
      ) {
        this.ensureCoreTurretsOnline(42);
      }
      if (this.campaignOverclockTier < cp.overclockMaxTier) {
        this.campaignOverclockTier = (this.campaignOverclockTier + 1) as 1 | 2 | 3;
        this.applyCampaignOverclockPassives();
        if (this.campaignOverclockTier === 2) {
          this.rechargeAegis(CAMPAIGN_MAX_ENTRY_AEGIS);
        } else if (this.campaignOverclockTier === 3) {
          this.reinforce(2, 'overclock_resupply');
          this.syncMechPromotion();
        }
        this.protocolWave(this.playerX, PLAYER_Z - 1, '#ffca2c', 7.0);
        this.addCallout(
          this.playerX,
          2.2,
          PLAYER_Z - 1.2,
          `协议超频 Lv.${this.campaignOverclockTier}/${cp.overclockMaxTier} · 机制强化!`,
          'gold',
        );
      } else {
        this.reinforce(2, 'field_resupply');
        this.syncMechPromotion();
        this.protocolWave(this.playerX, PLAYER_Z - 1, '#38e8ff', 6.4);
        this.addCallout(this.playerX, 2.2, PLAYER_Z - 1.2, '战地整编补给 +2 兵!', 'cyan');
      }
      return;
    }

    if (isCoreChoice) {
      this.coreBuild = protocolId;
      this.duoSynergy = resolveDuoSynergy(this.coreBuild, this.synergyBuild, this.stage.actId);
      if (protocolId === 'missile_turrets') {
        this.weaponId = this.permanentWeapon = 'micro_missiles';
        this.ensureCoreTurretsOnline(38);
        this.syncMechPromotion();
      } else if (protocolId === 'courier_afterimage') {
        this.weaponId = this.permanentWeapon = 'dual_pulse';
        this.dashCooldown = 0;
        this.syncMechPromotion();
      } else {
        this.weaponId = this.permanentWeapon = 'breach_shotgun';
        this.syncMechPromotion(false, true);
      }
      this.protocolWave(this.playerX, PLAYER_Z - 1, '#38e8ff', 6.5);
      this.addCallout(this.playerX, 2.2, PLAYER_Z - 1.2, `战术改配 · ${title ?? protocolId}`, 'cyan');
      return;
    }

    this.synergyBuild = protocolId;
    this.duoSynergy = resolveDuoSynergy(this.coreBuild, this.synergyBuild, this.stage.actId);
    if (protocolId === 'twin_barrages') {
      this.ensureCoreTurretsOnline(42);
    }
    this.syncMechPromotion();
    this.protocolWave(this.playerX, PLAYER_Z - 1, '#a87bff', 6.5);
    this.addCallout(this.playerX, 2.2, PLAYER_Z - 1.2, `协同改配 · ${title ?? protocolId}`, 'cyan');
  }

  /** Debug 快捷入口 1：直达当前关卡 Boss / 精英入场与高潮战（保留当前关卡与小队配置，严禁污染正式解锁） */
  jumpToMechClimax(seed?: number, build: M1CoreBuildId = 'heavy_mech_flak'): void {
    const nextCfg: CampaignRunConfig = seed !== undefined ? { ...this.config, seed } : { ...this.config };
    this.reset('playing', { ...nextCfg, debugTainted: true });
    this.scrollDistance = this.stage.runDistance;
    this.elapsed = 56;
    this.troopCount = 22;
    this.peakTroops = 22;
    this.coreBuild = build;
    this.synergyBuild = build === 'courier_afterimage' ? 'twin_barrages' : 'chain_overload';
    this.duoSynergy = resolveDuoSynergy(this.coreBuild, this.synergyBuild, this.stage.actId);
    this.checkpoint1Done = true;
    this.checkpoint2Done = true;
    this.beatsFired = Array(this.stage.beatDistances.length).fill(true);
    this.weaponId =
      this.startingSquadId === 'electricians'
        ? 'arc_coil'
        : build === 'missile_turrets'
          ? 'micro_missiles'
          : build === 'courier_afterimage'
            ? 'dual_pulse'
            : 'breach_shotgun';
    this.permanentWeapon = this.weaponId;
    this.gates = [];
    this.enemies = [];
    this.props = [];
    if (build === 'heavy_mech_flak') this.syncMechPromotion(false, true);
    this.deployTurret(-1, 60);
    this.deployTurret(1, 60);
    this.spawnRoute01Boss(1.0);
  }

  /** Debug 快捷入口 2：直达当前关卡 Boss 二阶段（ROUTE-01 双散热电容 / VOLT-02 双磁电涡轮 / OMNI v9.9 假 S 级牌匾） */
  jumpToBossPhase2(seed?: number): void {
    this.jumpToMechClimax(seed, 'courier_afterimage');
    if (!this.boss) return;
    this.boss.entryProgress = 1;
    this.boss.z = -12.6;
    this.boss.hp = Math.round(this.boss.maxHp * 0.65);
    this.boss.phase = 2;
    this.boss.phaseTimer = 0;
    this.boss.phaseProgress = 1;
    if (this.boss.bossKind === 'volt02') {
      rotateTurbines(this.boss, 0.35);
      this.pendingEvents.push({ type: 'boss_phase', phase: 2 });
      this.pendingEvents.push({ type: 'voice', lineId: 'volt02_boss_phase2' });
      this.eventBanner = { text: 'PHASE II · 击毁双联旋转磁电涡轮触发 3 秒高压麻痹!', tone: 'red' };
      this.eventBannerTimer = 4.2;
    } else if (this.boss.bossKind === 'omni99') {
      offerPlaque(this.boss, this.playerX, this.arena, this.intensityDef.bossHpMult);
      this.eventBanner = { text: 'PHASE II · 拒绝自动保送！单指瞄准红色签字封印轰碎假牌匾!', tone: 'red' };
      this.eventBannerTimer = 4.2;
    } else {
      this.pendingEvents.push({ type: 'boss_phase', phase: 2 });
      if (this.isRoute) this.pendingEvents.push({ type: 'voice', lineId: 'route01_boss_phase2' });
      this.eventBanner = { text: 'PHASE II · 绕开六边形偏转盾，逐个轰爆左右散热电容!', tone: 'red' };
      this.eventBannerTimer = 4.2;
    }
  }

  /** Debug 快捷入口 3：直达当前关卡 Boss 三阶段（ROUTE-01 双联轨道炮 / VOLT-02 超频雷暴 / OMNI v9.9 物理红总闸） */
  jumpToBossPhase3(seed?: number): void {
    this.jumpToMechClimax(seed, 'missile_turrets');
    if (!this.boss) return;
    this.boss.entryProgress = 1;
    this.boss.z = -12.6;
    if (this.boss.bossKind === 'volt02') {
      this.boss.capLeftHp = 0;
      this.boss.capLeftBroken = true;
      this.boss.capRightHp = 0;
      this.boss.capRightBroken = true;
      this.boss.phase = 3;
      this.boss.phaseTimer = 0;
      this.boss.phaseProgress = 1;
      this.boss.armorDetached = true;
      this.boss.hp = Math.round(this.boss.maxHp * 0.3);
      this.boss.attackTimer = 0.25;
      this.pendingEvents.push({ type: 'boss_phase', phase: 3 });
      this.pendingEvents.push({ type: 'voice', lineId: 'volt02_boss_phase3' });
      this.eventBanner = { text: 'PHASE III · 全桥面超频雷暴上线，游走轰穿裸露核心!', tone: 'red' };
      this.eventBannerTimer = 4.2;
    } else if (this.boss.bossKind === 'omni99') {
      this.boss.hp = Math.round(this.boss.maxHp * 0.14);
      this.boss.metaPlaque = undefined;
      this.boss.dataRings = [];
      openSwitch(this.boss, this.playerX, this.arena);
      this.eventBanner = { text: 'PHASE III · 外壳碎裂！滑回正中对准实体红色总电闸，亲手拉到底!', tone: 'gold' };
      this.eventBannerTimer = 4.5;
    } else {
      this.boss.capLeftHp = 0;
      this.boss.capLeftBroken = true;
      this.boss.capRightHp = 0;
      this.boss.capRightBroken = true;
      this.triggerBossToPhase3();
      // 直接进入实战三阶段并点亮右道红轨主炮蓄能预警 + 立刻打出一波导弹与爆破火花，第一秒就火花四溅！
      this.boss.phase = 3;
      this.boss.phaseTimer = 0;
      this.boss.phaseProgress = 1;
      this.boss.hp = Math.round(this.boss.maxHp * 0.28);
      this.boss.railTelegraphLane = 1;
      this.boss.railTelegraphProgress = 0.56;
      this.boss.railCharges = 1;
      this.boss.attackTimer = 0.72;
      this.launchMissileSalvo(4);
    }
  }

  /** Debug 快捷入口 4：一键弹出检查站流派三选一漫改界面 */
  openCheckpointPreview(seed?: number, tier: 1 | 2 = 1): void {
    const resolvedTier: 1 | 2 = tier === 2 && this.stage.checkpointDistances.length >= 2 ? 2 : 1;
    this.reset('playing', { ...this.config, seed: seed ?? this.runSeed, debugTainted: true });
    this.clearArena();
    this.afterimages = [];
    this.turrets = [];
    this.pendingEvents = [];
    this.trainingEventCursor = 0;
    this.callouts = [];
    this.scrollDistance = this.stage.checkpointDistances[resolvedTier - 1] ?? this.stage.checkpointDistances[0]!;
    // 跳过检查站之前所有历史波次，避免退出检查站后一次倾泻整段前期波次
    for (let i = 0; i < this.beatsFired.length; i++) {
      const at = this.stage.beatDistances[i]!;
      if (at <= this.scrollDistance + 1e-6) this.beatsFired[i] = true;
    }
    this.checkpoint1Done = true;
    this.checkpoint2Done = resolvedTier === 2;
    this.checkpointTier = resolvedTier;
    this.troopCount = resolvedTier === 2 ? 18 : 14;
    this.peakTroops = Math.max(this.peakTroops, this.troopCount);
    if (resolvedTier === 2 && !this.coreBuild) {
      this.coreBuild = 'heavy_mech_flak';
      this.weaponId = this.permanentWeapon = 'breach_shotgun';
      this.syncMechPromotion(false, true);
    } else {
      this.syncMechPromotion();
    }
    this.protocolChoices = getProtocolChoicesForAct(this.stage.actId, resolvedTier);
    this.status = 'choosing';
    this.freezeSteeringState();
  }

  /** 显式将当前会话标记为调试隔离态，替代外部类型强转 */
  markDebugTainted(): void {
    this.debugTainted = true;
  }

  /** Debug 安全时间缩放：仅修改逻辑步累进倍率，不影响真实后台恢复阈值判断 */
  setDebugTimeScale(scale: DebugTimeScale): void {
    this.debugTainted = true;
    this.debugTimeScale = scale;
  }

  /** 无敌开关：拦截实战伤害且保持可正常写档推进（仍允许手动模拟受击 Case 穿透验证） */
  setDebugGodMode(enabled: boolean): void {
    this.debugGodMode = enabled;
  }

  /** 1.5 倍伤害开关：独立于无敌模式，跨关保留且允许正常结算写档 */
  setDebugDamageBoost(enabled: boolean): void {
    this.debugDamageBoost = enabled;
  }

  private getDebugDamageMultiplier(): number {
    return this.debugDamageBoost ? 1.5 : 1;
  }

  /** Debug 严格单步推进 1 个 1/60s 逻辑 tick，推进后停在 paused 方便逐帧验屏 */
  stepSingleDebugTick(): { snapshot: M1Snapshot; events: SimEvent[] } {
    this.debugTainted = true;
    if (this.status === 'ready') {
      this.startRun();
    }
    const canStep = this.status === 'playing' || this.status === 'paused';
    if (!canStep) {
      const events = this.pendingEvents;
      const callouts = this.callouts;
      this.pendingEvents = [];
      this.trainingEventCursor = 0;
      this.callouts = [];
      return { snapshot: this.getSnapshot(callouts), events };
    }
    this.status = 'playing';
    this.stepAccumulator = 0;
    const hitstopActive = this.hitstopTimer > 0;
    this.stepFixed(FIXED_DT);
    this.recordTelemetryStep(FIXED_DT, hitstopActive);
    this.syncTactic();
    if ((this.status as M1RunStatus) === 'playing') {
      this.status = 'paused';
    }
    this.stepAccumulator = 0;
    const events = this.pendingEvents;
    const finalBossTacticKey = getBossTacticStateKey(this.boss);
    const callouts = this.callouts.filter((c) => c.category !== 'boss_tactic' || c.tacticKey === finalBossTacticKey);
    this.pendingEvents = [];
    this.trainingEventCursor = 0;
    this.callouts = [];
    return { snapshot: this.getSnapshot(callouts), events };
  }

  /**
   * 启动独立全机制实战演练课程：
   * - 复用真实战斗引擎、物理与三幕场景，屏蔽随机剧情波次并按课程投放定向靶标；
   * - 开启自动补员保护（永不战败）且标记 debugTainted 防止写入正式战绩与存档。
   */
  startTrainingDrill(drillId: TrainingDrillId, focusEntryId?: string): void {
    const def = TRAINING_DRILL_MAP[drillId];
    const cfg = createDefaultRunConfig(def.stageId, def.squadId, 404000 + def.order);
    this.reset('playing', { ...cfg, debugTainted: true });
    // 全部演练课统一从赛道中线 x=0 起步，避免 1-1 主线教学起始偏置导致 DRILL-01 完全无输入自动完课（P1-R2-03）
    this.playerX = 0;
    this.targetX = 0;
    this.troopCount = 18;
    this.peakTroops = 18;
    this.aegisCharges = Math.max(this.aegisCharges, 2);
    // 预留首拍站位缓冲，避免开课第 1 帧在道路正中 x=0 盲射宽幅声波误扫双侧靶标
    this.fireCooldown = 0.2;
    this.introRouteVoiceSent = true;
    this.syncMechPromotion();
    this.pendingEvents = [];
    this.trainingEventCursor = 0;
    this.callouts = [];
    this.trainingDrill = createTrainingDrillRuntime(drillId, this.createTrainingDrillHost(), focusEntryId);
    // 清除演练开课初始化时由普通关卡 spawn 附带的主线进场对白，避免演练 HUD 下弹出无关 P1 剧情气泡
    this.pendingEvents = this.pendingEvents.filter((ev) => ev.type !== 'voice');
    // 跳过开课初始化产生的 boss_entry 等事件，让首批演练判定仅消费开课后产生的真实事件
    this.trainingEventCursor = this.pendingEvents.length;
  }

  /** 单逻辑步增量消费演练事件：保留整帧 pendingEvents 供渲染与音频使用，杜绝多逻辑步重复累计伤害或重判过门（P1-R3-01） */
  private advanceTrainingDrill(dt: number, forceBossRespawn = false): void {
    if (!this.trainingDrill) return;
    const start = Math.min(this.trainingEventCursor, this.pendingEvents.length);
    const stepEvents = this.pendingEvents.slice(start);
    this.trainingEventCursor = this.pendingEvents.length;
    stepTrainingDrill(this.trainingDrill, this.createTrainingDrillHost(), stepEvents, dt, forceBossRespawn);
    this.trainingEventCursor = this.pendingEvents.length;
  }

  private createTrainingDrillHost(): TrainingDrillSimHost {
    const simRef = this;
    return {
      get elapsed() {
        return simRef.elapsed;
      },
      get playerX() {
        return simRef.playerX;
      },
      get enemies() {
        return simRef.enemies;
      },
      get props() {
        return simRef.props;
      },
      get gates() {
        return simRef.gates;
      },
      get boss() {
        return simRef.boss;
      },
      get ballLightnings() {
        return simRef.arena.balls;
      },
      get friendlyFireKills() {
        return simRef.friendlyFireKills;
      },
      get weaponId() {
        return simRef.weaponId;
      },
      get overcontrolBurstTimer() {
        return simRef.overcontrolBurstTimer;
      },
      clearArena: () => this.clearArena(),
      clearTurrets: () => {
        this.turrets = [];
      },
      setOvercontrolCharge: (value: number) => {
        this.overcontrolCharge = Math.max(0, Math.min(OVERCONTROL_BURST_CHARGE_MAX, value));
      },
      spawnGatePair: (z, left, right) => {
        this.spawnGatePair(z, left, right);
      },
      spawnProp: (kind, lane, z, hp, rewardWeaponId, mutexGroupId) =>
        this.spawnProp(kind, lane, z, hp, rewardWeaponId, mutexGroupId),
      spawnSpecialEnemy: (role, lane, z, hpOverride) => {
        this.spawnSpecialEnemy(role, lane, z, hpOverride);
      },
      spawnSpiderCluster: (lane, z, count, hp) => {
        this.spawnSpiderCluster(lane, z, count, hp ?? 95);
      },
      spawnDamConduit: (lane, z) => {
        this.arena.conduit(lane, z, SCROLL_SPEED);
      },
      spawnDamPylon: (lane, z) => {
        this.arena.pylon(lane, z);
      },
      seedLaneChoices: (lane, count) => {
        for (let i = 0; i < count; i += 1) {
          this.arena.recordChoice(LANE_X[lane]);
        }
      },
      triggerTrainingRelay: (hero) => {
        this.relay(hero);
      },
      spawnTrainingBoss: (kind) => {
        // 显式清空旧首领、炮台、解放进度与场景机关，确保演练场每次补发都生成全新 bossInstanceId 实例（P1-R2-01）
        this.boss = null;
        this.turrets = [];
        this.liberateBurstStage = 0;
        this.clearArena();
        this.status = 'playing';
        this.spawnRoute01Boss(1.0);
        const b = this.boss as M1BossState | null;
        if (!b) return;
        b.entryProgress = 1;
        b.z = -12.6;
        if (kind === 'elite') {
          b.phase = 1;
          b.phaseTimer = 0;
          b.phaseProgress = 1;
          const drillMaxHp = Math.min(b.maxHp, 7600);
          b.maxHp = drillMaxHp;
          b.hp = Math.round(drillMaxHp * 0.56);
          b.attackTimer = 0.55;
        } else if (kind === 'route01') {
          b.phase = 2;
          b.phaseTimer = 0;
          b.phaseProgress = 1;
          b.hp = Math.round(b.maxHp * 0.6);
          b.capLeftHp = 480;
          b.capLeftMaxHp = 480;
          b.capRightHp = 480;
          b.capRightMaxHp = 480;
          b.attackTimer = 0.7;
          this.pendingEvents.push({ type: 'boss_phase', phase: 2 });
        } else if (kind === 'volt02') {
          b.phase = 2;
          b.phaseTimer = 0;
          b.phaseProgress = 1;
          b.hp = Math.round(b.maxHp * 0.6);
          b.capLeftHp = 560;
          b.capLeftMaxHp = 560;
          b.capRightHp = 560;
          b.capRightMaxHp = 560;
          rotateTurbines(b, 0.35);
          b.attackTimer = 0.6;
          this.pendingEvents.push({ type: 'boss_phase', phase: 2 });
        } else if (kind === 'omni_omega') {
          this.triggerOmniOmegaPhase4();
          b.phase = 4;
          b.phaseTimer = 0;
          b.phaseProgress = 1;
          b.maxHp = 8800;
          b.hp = 8800;
          if (b.omniOmega) {
            b.omniOmega.maxHp = 8800;
            b.omniOmega.hp = 8800;
          }
          // 不再硬编码预置右侧锚；0.2s 后由真实双拍裁决锁定玩家当前道并在对侧安全道投放带轮次身份的过载锚
          b.attackTimer = 0.2;
        } else {
          b.phase = 2;
          b.phaseTimer = 0;
          b.phaseProgress = 1;
          b.hp = Math.round(b.maxHp * 0.52);
          offerPlaque(b, this.playerX, this.arena);
          if (b.metaPlaque) {
            b.metaPlaque.hp = 420;
            b.metaPlaque.maxHp = 420;
          }
          this.pendingEvents.push({ type: 'boss_phase', phase: 2 });
        }
      },
      announce: (text, tone) => {
        this.eventBanner = { text, tone };
        this.eventBannerTimer = 3.4;
      },
      setWeapon: (weaponId) => {
        this.weaponId = this.permanentWeapon = weaponId;
      },
    };
  }

  /** Debug 统一合法阶段直达入口（覆盖全部三幕九关的检查站、精英与三阶段 Boss） */
  jumpToDebugPhase(presetId: DebugPhasePresetId, seed?: number): void {
    if (presetId === 'checkpoint_1') {
      this.openCheckpointPreview(seed, 1);
      return;
    }
    if (presetId === 'checkpoint_2') {
      this.openCheckpointPreview(seed, 2);
      return;
    }
    if (presetId === 'encounter_p1') {
      this.jumpToMechClimax(seed);
      return;
    }
    if (presetId === 'encounter_p2') {
      if (!this.stage.isActBoss) {
        this.jumpToMechClimax(seed, 'courier_afterimage');
        if (this.boss && this.boss.eliteState) {
          this.boss.entryProgress = 1;
          this.boss.z = -12.6;
          this.boss.hp = Math.round(this.boss.maxHp * 0.48);
          this.boss.phase = 2;
          this.boss.phaseTimer = 0;
          this.boss.phaseProgress = 1;
          this.boss.attackTimer = 0.25;
          this.pendingEvents.push({ type: 'boss_phase', phase: 2 });
          this.eventBanner = { text: `${this.stage.encounterName} · P2 半血高压攻势!`, tone: 'red' };
          this.eventBannerTimer = 3.8;
        }
        return;
      }
      this.jumpToBossPhase2(seed);
      return;
    }
    if (presetId === 'omni_rings') {
      this.jumpToBossPhase2(seed);
      if (this.boss?.bossKind === 'omni99') {
        if (this.boss.metaPlaque) {
          this.boss.metaPlaque.active = false;
          this.boss.metaPlaque.shattered = true;
          this.boss.metaPlaque.sealActive = false;
          this.boss.metaPlaque.hp = 0;
        }
        this.boss.dataRings = createOmniDataRings(this.intensityDef.bossHpMult);
        this.boss.attackTimer = 0.8;
        this.pendingEvents.push({ type: 'meta_plaque_shattered', x: 0, z: this.boss.z });
        this.eventBanner = { text: 'PHASE II · 假牌匾已碎，集火摧毁四重数据环!', tone: 'gold' };
        this.eventBannerTimer = 4.2;
      }
      return;
    }
    if (presetId === 'encounter_p4') {
      this.jumpToBossPhase4(seed);
      return;
    }
    this.jumpToBossPhase3(seed);
  }

  /** Debug 波次跳转：跳到当前关卡第 beatIndex（0-based）波，清除开局实体避免重复叠加 */
  jumpToDebugBeat(beatIndex: number): void {
    const total = this.stage.beatDistances.length;
    const clamped = Math.max(0, Math.min(total - 1, Math.floor(beatIndex)));
    this.reset('playing', { ...this.config, debugTainted: true });
    this.clearArena();
    this.afterimages = [];
    this.turrets = [];
    this.pendingEvents = [];
    this.trainingEventCursor = 0;
    this.callouts = [];
    this.beatsFired = Array(total).fill(false);
    for (let i = 0; i < clamped; i++) this.beatsFired[i] = true;
    const atDist = this.stage.beatDistances[clamped]!;
    this.scrollDistance = Math.max(0, atDist);
    if (this.stage.checkpointDistances[0] !== undefined && this.scrollDistance >= this.stage.checkpointDistances[0]!) {
      this.checkpoint1Done = true;
    }
    if (this.stage.checkpointDistances[1] !== undefined && this.scrollDistance >= this.stage.checkpointDistances[1]!) {
      this.checkpoint2Done = true;
    }
    this.troopCount = Math.max(this.troopCount, 12 + clamped);
    this.peakTroops = Math.max(this.peakTroops, this.troopCount);
    this.syncMechPromotion();
    this.spawnBeat(clamped);
    this.eventBanner = { text: `[DEBUG] 跳转至 ${this.stage.code} 第 ${clamped + 1}/${total} 波`, tone: 'cyan' };
    this.eventBannerTimer = 2.6;
  }

  /** Debug 实时切换武器（即时生效，覆盖全部 7 种武器弹道验证） */
  debugSetWeapon(weaponId: WeaponId): void {
    this.debugTainted = true;
    this.weaponId = weaponId;
    if (weaponId === 'overload_gatling') {
      this.setOverclock(30);
    } else {
      this.permanentWeapon = weaponId;
      this.setOverclock(0);
    }
    const label = getWeaponDisplayName(weaponId);
    this.addCallout(this.playerX, 2.05, PLAYER_Z - 0.6, `切换武器 · ${label}`, 'cyan');
  }

  /** Debug 实时配置核心流派与二阶协同 */
  debugSetBuild(core: M1CoreBuildId | null, synergy: M1SynergyId | null): void {
    this.debugTainted = true;
    this.coreBuild = core;
    this.synergyBuild = core ? synergy : null;
    this.duoSynergy =
      this.coreBuild && this.synergyBuild
        ? resolveDuoSynergy(this.coreBuild, this.synergyBuild, this.stage.actId)
        : null;
    // 沙盒中流派只改变能力，换枪由独立按钮控制。正式检查站仍按原规则配发武器。
    if (core === 'missile_turrets' && this.turrets.length < 2) {
      this.deployTurret(-1, 45);
      this.deployTurret(1, 45);
    }
    this.syncMechPromotion(false, core === 'heavy_mech_flak');
  }

  /** Debug 直接设定兵力值（1..99），自动同步机甲晋升/降级态 */
  debugSetTroops(targetTroops: number): void {
    this.debugTainted = true;
    const clamped = Math.max(1, Math.min(99, Math.round(targetTroops)));
    this.troopCount = clamped;
    this.peakTroops = Math.max(this.peakTroops, clamped);
    this.syncMechPromotion();
  }

  /** Debug 直接设定离网护盾层数（0..5） */
  debugSetAegis(charges: number): void {
    this.debugTainted = true;
    this.aegisCharges = Math.max(0, Math.min(5, Math.round(charges)));
  }

  /** Debug 直接设定越权能量（0..100），满格时同步派发就绪事件便于直接验收上滑与音效 */
  debugSetOvercontrolCharge(value: number): void {
    this.debugTainted = true;
    if (this.status === 'ready') this.startRun();
    const clamped = Math.max(0, Math.min(OVERCONTROL_BURST_CHARGE_MAX, Math.round(value)));
    if (clamped < OVERCONTROL_BURST_CHARGE_MAX) {
      this.overcontrolBurstTimer = 0;
      this.overcontrolCharge = clamped;
      return;
    }
    this.overcontrolBurstTimer = 0;
    this.overcontrolCharge = 0;
    this.addOvercontrolCharge(OVERCONTROL_BURST_CHARGE_MAX);
  }

  /** Debug 一键蓄满并立即触发主动越权爆发 */
  debugTriggerOvercontrolBurst(): boolean {
    this.debugTainted = true;
    if (this.status === 'ready') this.startRun();
    this.overcontrolBurstTimer = 0;
    this.overcontrolCharge = OVERCONTROL_BURST_CHARGE_MAX;
    return this.triggerOvercontrolBurst();
  }

  /** Debug 授予或升级一件指定遗物 */
  debugGrantRelic(relicId: ExtendedRelicId): void {
    this.debugTainted = true;
    this.grantSpecificRelic(relicId, '调试');
  }

  /** Debug 实时开关一条 OMNI 针对性反制补丁 */
  debugToggleTargetedPatch(patchId: OmniTargetedPatchId): void {
    this.debugTainted = true;
    if (this.patches.includes(patchId)) {
      this.patches = this.patches.filter((p) => p !== patchId);
    } else {
      this.pushPatch(patchId);
    }
  }

  /** Debug 模拟受击 / 破盾 / 急停保命 Case，便于直接验收战损反馈 */
  debugTriggerDamageCase(caseId: DebugDamageCaseId): void {
    this.debugTainted = true;
    if (this.status === 'ready') this.startRun();
    if (this.status !== 'playing') return;
    if (this.boss?.masterSwitch?.active || this.boss?.metaPlaque?.active) {
      this.addCallout(this.playerX, 2.0, PLAYER_Z - 0.5, '当前阶段免伤（假牌匾/总闸），请切回跑图或数据环测试', 'cyan');
      return;
    }
    const prevInvuln = this.invulnTimer;
    this.invulnTimer = 0;
    this.dashShieldTimer = 0;
    this.debugBypassGodMode = true;
    try {
      if (caseId === 'light_hit') {
        this.aegisCharges = 0;
        if (this.troopCount <= 3) this.troopCount = 10;
        this.damageSquad(2, this.playerX, PLAYER_Z, 'enemy_swarm', undefined, 'drone');
      } else if (caseId === 'heavy_hit') {
        this.aegisCharges = 0;
        if (this.troopCount <= 7) this.troopCount = 16;
        this.damageSquad(6, this.playerX, PLAYER_Z, 'cargo_truck', undefined, 'cargo_truck');
      } else if (caseId === 'shield_block') {
        this.aegisCharges = Math.max(1, this.aegisCharges);
        this.damageSquad(5, this.playerX, PLAYER_Z, 'laser_wall', undefined, 'laser_wall');
      } else if (caseId === 'estop_trigger') {
        this.aegisCharges = 0;
        this.estopCharges = Math.max(1, this.estopCharges);
        this.troopCount = Math.min(this.troopCount, 4);
        this.damageSquad(8, this.playerX, PLAYER_Z, 'cargo_truck', undefined, 'cargo_truck');
      }
    } finally {
      this.debugBypassGodMode = false;
      if (this.invulnTimer <= 0) this.invulnTimer = prevInvuln;
    }
  }

  /** Debug 定点在前方刷出单个敌种或核心机关，便于单独验收造型、弹道与机制 */
  debugSpawnEntity(spawnId: DebugSpawnId): void {
    this.debugTainted = true;
    if (this.status === 'ready') this.startRun();
    const lane: Lane = laneOf(this.playerX);
    const other: Lane = lane === 0 ? 1 : 0;
    switch (spawnId) {
      case 'spider_pack':
        this.spawnSpiderCluster(lane, -26, 7, 85);
        break;
      case 'boss_strikers':
        this.spawnStrikerWave('wide', -22, 5, 340, 8.4);
        break;
      case 'shieldbot':
        this.spawnSpecialEnemy('shieldbot', lane, -28, 360);
        break;
      case 'sniper_drone':
        this.spawnSpecialEnemy('sniper_drone', lane, -30, 260);
        break;
      case 'cargo_truck':
        this.spawnSpecialEnemy('cargo_truck', lane, -34);
        break;
      case 'healer_bot':
        this.spawnSpecialEnemy('healer_bot', lane, -28);
        break;
      case 'crane_builder':
        this.spawnSpecialEnemy('crane_builder', lane, -30);
        break;
      case 'patch_drone':
        this.spawnSpecialEnemy('patch_drone', other, -30);
        break;
      case 'volt_leech':
        this.spawnSpecialEnemy('volt_leech', lane, -28, 120);
        break;
      case 'capacitor_warden':
        this.spawnSpecialEnemy('capacitor_warden', lane, -30, 380);
        break;
      case 'prism_weaver':
        this.spawnSpecialEnemy('prism_weaver', lane, -30, 380);
        break;
      case 'audit_turret_drone':
        this.spawnSpecialEnemy('audit_turret_drone', lane, -30, 240);
        break;
      case 'red_blue_gate':
        this.spawnGatePair(-28, { kind: 'add', value: -5, stepHp: 72 }, { kind: 'add', value: 2, stepHp: 60 });
        break;
      case 'mirage_gate':
        this.spawnGatePair(
          -28,
          { kind: 'add', value: -7, stepHp: 80, mirage: true },
          { kind: 'add', value: 2, stepHp: 60 },
        );
        break;
      case 'bribe_gate':
        this.spawnGatePair(
          -28,
          { kind: 'bribe', value: 8, stepHp: 999 },
          { kind: 'bribe', value: -1, stepHp: 999 },
        );
        break;
      case 'fuel_barrel':
        this.spawnProp('fuel_barrel', lane, -25, 70);
        break;
      case 'chained_barrels':
        this.spawnProp('fuel_barrel', lane, -24, 68);
        this.spawnProp('fuel_barrel', lane, -27.2, 68);
        break;
      case 'patrol_convoy':
        this.spawnProp('gold_convoy', other, -26, 260);
        break;
      case 'weapon_crate':
        this.spawnProp('weapon_crate', lane, -26, 120, this.stage.recommendedWeaponCrate ?? 'overload_gatling');
        break;
      case 'arc_conduit':
        this.arena.conduit(lane, -28, this.boss ? SCROLL_SPEED : this.roadSpeed);
        break;
      case 'surge_pylon':
        this.arena.pylon(lane, -24);
        break;
    }
  }

  getLogicalClockSec(): number {
    return this.simClockSec;
  }

  /**
   * 精确输入映射时钟（P1-07）：包含当前步长累加器尚未消费的残余时间，
   * 消除 90Hz 等非整除帧率下页面实时指针输入与引擎逻辑时钟的相位偏差。
   */
  getExactInputClockSec(): number {
    return this.simClockSec + this.stepAccumulator;
  }

  /** 将真实帧内时间偏移按当前 debugTimeScale 折算到逻辑模拟时钟（保留基于真实时间的后台恢复上限） */
  getScaledIntraFrameSec(rawIntraFrameSec: number): number {
    return Math.max(0, Math.min(BACKGROUND_RESUME_DT, rawIntraFrameSec)) * this.debugTimeScale;
  }

  /** 页面指针/触控增量统一入口：与固定步长连续补步阈值（BACKGROUND_RESUME_DT=0.35s）保持一致，防止 250ms 短卡顿压缩真实输入时序（P1-07） */
  applyViewportSwipeDelta(dxPx: number, viewportWidth: number, sensitivity: '48' | '62', intraFrameSec: number): void {
    if (this.status !== 'playing') return;
    const scaledIntra = this.getScaledIntraFrameSec(intraFrameSec);
    const deltaX = computeSwipeDeltaX(dxPx, viewportWidth, sensitivity);
    this.nudgeTargetX(deltaX, this.getExactInputClockSec() + scaledIntra);
  }

  /**
   * 写入带精确时间戳的转向输入：在多步低帧率帧内按 FIXED_DT 逐逻辑步消费，
   * 确保非整秒输入在 6/20/30/60/90/120Hz 下得到逐帧一致的兵力、门值与战局结果。
   */
  scheduleTargetX(x: number, atTimeSec: number): void {
    if (this.status !== 'playing') return;
    const clamped = Math.max(-ROAD_CLAMP_X, Math.min(ROAD_CLAMP_X, x));
    const t = Math.max(this.simClockSec, atTimeSec);
    const seq = ++this.inputSeq;
    // 插入并保持时间有序（同一时间戳按到达顺序保留最新值）
    let idx = this.inputQueue.length;
    while (idx > 0 && this.inputQueue[idx - 1]!.atSec > t) idx -= 1;
    this.inputQueue.splice(idx, 0, { atSec: t, seq, targetX: clamped });
  }

  setTargetX(x: number, atTimeSec?: number): void {
    if (this.status !== 'playing') return;
    if (atTimeSec !== undefined) {
      this.scheduleTargetX(x, atTimeSec);
      return;
    }
    this.targetX = Math.max(-ROAD_CLAMP_X, Math.min(ROAD_CLAMP_X, x));
    // 牌匾和总闸切换时重置旧目标，保留本帧后续逻辑步的手势（顿帧期间输入时钟仍推进）。
    this.inputQueue = this.inputQueue.filter((entry) => entry.atSec > this.simClockSec + 1e-9);
  }

  nudgeTargetX(deltaX: number, atTimeSec?: number): void {
    if (this.status !== 'playing') return;
    const base = this.inputQueue.length > 0 ? this.inputQueue[this.inputQueue.length - 1]!.targetX : this.targetX;
    this.setTargetX(base + deltaX, atTimeSec);
  }

  /** 按逻辑时间戳排入上滑/快捷键主动越权爆发，确保不同刷新率下与横移输入严格同步结算。 */
  scheduleOvercontrolBurst(atTimeSec?: number): void {
    if (this.status !== 'playing') return;
    if (atTimeSec === undefined) {
      this.triggerOvercontrolBurst();
      return;
    }
    const t = Math.max(this.simClockSec, atTimeSec);
    const seq = ++this.inputSeq;
    let idx = this.overcontrolBurstQueue.length;
    while (idx > 0 && this.overcontrolBurstQueue[idx - 1]!.atSec > t) idx -= 1;
    this.overcontrolBurstQueue.splice(idx, 0, { atSec: t, seq });
  }

  /** 主动越权爆发（上滑触发）：释放前方穿甲冲击波并进入 4.2s 全弹穿甲 + 翻门加速窗口。 */
  triggerOvercontrolBurst(): boolean {
    if (this.status !== 'playing') return false;
    if (this.overcontrolBurstTimer > 0) return false;
    if (this.overcontrolCharge < OVERCONTROL_BURST_CHARGE_MAX - 1e-6) return false;
    if (this.boss?.masterSwitch?.active || this.boss?.metaPlaque?.active) return false;
    if (this.boss?.active && typeof this.boss.phase !== 'number') return false;

    this.overcontrolCharge = 0;
    this.overcontrolBurstDuration = OVERCONTROL_BURST_DURATION;
    this.overcontrolBurstTimer = OVERCONTROL_BURST_DURATION;
    this.overcontrolBurstsUsed += 1;
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.085);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.72);

    const shockOriginZ = PLAYER_Z - 2.6;
    const shockRadius = 5.8;
    const shockDmg = 80 * this.getTroopDpsScale() * this.getRockDamageMultiplier();
    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      if (enemy.z > -12 && Math.hypot(enemy.x - this.playerX, enemy.z - shockOriginZ) <= shockRadius) {
        enemy.z = Math.max(-34, enemy.z - 1.4);
        if (enemy.role === 'shieldbot' && enemy.shieldActive) {
          enemy.shieldHp = Math.max(0, enemy.shieldHp - 140);
          if (enemy.shieldHp <= 0) {
            enemy.shieldActive = false;
            this.pendingEvents.push({
              type: 'obstacle_broken',
              x: enemy.x,
              z: enemy.z,
              kind: 'shield_plate',
            });
          }
        }
        this.damageEnemy(enemy, shockDmg, true, false, 'wave', undefined, 'crescent_blade', 'support_aoe');
      }
    }

    this.pendingEvents.push({
      type: 'overcontrol_burst',
      x: this.playerX,
      z: PLAYER_Z - 0.8,
      duration: OVERCONTROL_BURST_DURATION,
    });
    this.pendingEvents.push({
      type: 'shockwave',
      x: this.playerX,
      z: PLAYER_Z - 1.2,
      color: '#ffd84d',
      radius: shockRadius,
    });
    this.addCallout(this.playerX, 2.35, PLAYER_Z - 0.8, '越权超载 · 全弹穿甲!', 'gold', 'squad');
    return true;
  }

  /** 确定性累计越权能量（爆发期间不充能，不消费 RNG）。 */
  private addOvercontrolCharge(amount: number): void {
    if (amount <= 0 || this.status !== 'playing' || this.overcontrolBurstTimer > 0) return;
    const prev = this.overcontrolCharge;
    const next = Math.min(OVERCONTROL_BURST_CHARGE_MAX, prev + amount);
    this.overcontrolCharge = next;
    if (prev < OVERCONTROL_BURST_CHARGE_MAX - 1e-6 && next >= OVERCONTROL_BURST_CHARGE_MAX - 1e-6) {
      this.pendingEvents.push({ type: 'overcontrol_ready', x: this.playerX, z: PLAYER_Z - 0.6 });
      this.addCallout(this.playerX, 2.2, PLAYER_Z - 0.6, '越权就绪 · 上滑爆发!', 'gold', 'squad');
      if (!this.overcontrolReadyHintShown && !this.trainingDrill) {
        this.overcontrolReadyHintShown = true;
        if (!this.boss?.active && this.eventBannerTimer <= 0.6) {
          this.eventBanner = { text: '越权能量已满 · 手指上滑（或 W/↑/空格）释放穿甲爆发！', tone: 'gold' };
          this.eventBannerTimer = 3.2;
        }
      }
    }
  }

  private getDashCooldownDuration(): number {
    let base =
      this.duoSynergy?.id === 'arc_blink'
        ? M1_BUILD_STATS.arc_blink.dashCooldownSec
        : this.coreBuild === 'courier_afterimage'
          ? M1_BUILD_STATS.courier_afterimage.dashCooldownSec
          : this.startingSquadId === 'couriers'
            ? 1.38
            : BASE_DASH_COOLDOWN * this.squad.dashCooldownScale;
    const rockLv = this.relicLevels.rock_tape ?? 0;
    if (rockLv >= 2) base *= 0.66;
    else if (rockLv === 1) base *= 0.78;
    if (this.mutator.id === 'overclock_grid') base *= 0.75;
    return base * this.dashScale;
  }

  private getRockDamageMultiplier(): number {
    const debugMult = this.getDebugDamageMultiplier();
    const moduleMult = this.moduleBoostTimer > 0 ? 1.18 : 1.0;
    if (this.criticalTimer > 0) return 2 * moduleMult * debugMult;
    if (this.rockBoostTimer <= 0) return moduleMult * debugMult;
    const rockLv = this.relicLevels.rock_tape ?? 0;
    const rockMult = rockLv >= 2 ? 1.45 : rockLv === 1 ? 1.28 : 1.0;
    return rockMult * moduleMult * debugMult;
  }

  private getTroopDpsScale(): number {
    // v2.8.0 中后期滚雪球收敛：保留 6–8 兵开局脆爽手感，斜率 0.48 -> 0.40，高兵力额外火力增幅上限收紧至 +128%（总倍率上限 2.28x）
    return 1 + Math.min(1.28, Math.log2(1 + Math.max(0, this.troopCount - 6) / 5) * 0.4);
  }

  /** 开局第 0 波（<20m，前 ~1.6 秒）保持原基线护住开场对白与反应窗；自第 1 波（20m）起以 0.72 切入并在 160m 拉满至 1.00（1-1 教学段、演练课与已自带 Patch 强度的连闯节点除外）。 */
  private getBalanceRampFactor(): number {
    if (this.trainingDrill || this.isRun) return 0;
    if (this.stage.gameplayFormatId === 'gate_blitz') {
      if (this.scrollDistance <= 280) return 0.15;
      return Math.min(1, 0.15 + ((this.scrollDistance - 280) / 160) * 0.85);
    }
    if (this.scrollDistance < OVERCONTROL_BALANCE_RAMP_START_DIST) return 0;
    const progress = Math.min(
      1,
      Math.max(0, (this.scrollDistance - OVERCONTROL_BALANCE_RAMP_START_DIST) / OVERCONTROL_BALANCE_RAMP_SPAN_DIST),
    );
    return OVERCONTROL_BALANCE_RAMP_START_FACTOR + (1 - OVERCONTROL_BALANCE_RAMP_START_FACTOR) * progress;
  }

  /** 直接转化时没有抽取结果，不额外抽取遗物来生成表现事件。 */
  private emitRelicReward(x: number, z: number, relicId?: M1RelicId, conversion?: string): void {
    const def = relicId && M1_RELIC_BY_ID[relicId];
    const level = relicId ? this.relicLevels[relicId]! : 0;
    this.pendingEvents.push({
      type: 'relic_granted', x, z,
      relicId: relicId ?? '',
      name: def?.name ?? '满槽转化',
      level,
      shortEffect: conversion ?? (level >= 2 ? def!.lv2Desc : def!.shortEffect),
      converted: conversion !== undefined,
    });
  }

  /** 战役局每关限转化一次。进关护盾上限只决定奖励种类，保留局内额外护盾。 */
  private convertCampaignRelic(label: string, x: number, z: number, relicId?: M1RelicId): void {
    if (this.relicMaxConversions >= 1) return;
    this.relicMaxConversions++;
    if (this.aegisCharges < CAMPAIGN_MAX_ENTRY_AEGIS) {
      this.aegisCharges++;
      this.addCallout(x, 2.25, z, `${label} · 充能护盾 +1`, 'cyan', 'squad');
      this.emitRelicReward(x, z, relicId, '充能护盾 +1');
    } else {
      this.reinforce(2, 'relic_conversion');
      this.syncMechPromotion();
      this.addCallout(x, 2.25, z, `${label} · 补员 +2`, 'gold', 'squad');
      this.emitRelicReward(x, z, relicId, '补员 +2');
    }
  }

  /** 实装 5 件遗物获取与明确 Lv.1 -> Lv.2 重复强化规则（全满级则明确折现补员，绝不播放空奖反馈！） */
  grantSpecificRelic(relicId: M1RelicId, prefix = '获得', x = this.playerX, z = PLAYER_Z - 1): boolean {
    const def = M1_RELIC_BY_ID[relicId];
    const slotLimit = this.campaignProgression
      ? this.campaignProgression.relicSlotCap
      : this.isRun
        ? RUN_RELIC_SLOTS
        : MAX_RUN_RELIC_SLOTS;
    const levelLimit = this.campaignProgression ? this.campaignProgression.relicLevelCap : 2;
    if (!this.relicLevels[relicId] && this.relicsCollected.length >= slotLimit) return false;
    const prevLv = this.relicLevels[relicId] ?? 0;
    if (prevLv >= levelLimit) {
      if (this.campaignProgression) {
        this.convertCampaignRelic(`「${def.name}」达到本幕上限`, x, z, relicId);
        return false;
      }
      this.relicMaxConversions += 1;
      this.reinforce(3, 'relic_conversion');
      this.syncMechPromotion();
      this.addCallout(x, 2.25, z, `「${def.name}」已满级 · 拆件折现 +3 兵`, 'gold', 'squad');
      this.emitRelicReward(x, z, relicId, '补员 +3');
      return false;
    }
    const nextLv = prevLv + 1;
    this.relicLevels[relicId] = nextLv;
    if (!this.relicsCollected.includes(def.name)) {
      this.relicsCollected.push(def.name);
    }

    if (relicId === 'thermal_box') {
      this.rechargeAegis(3);
      const bonusTroops = nextLv === 1 ? 2 : 3;
      this.reinforce(bonusTroops, 'thermal_box');
      this.relicTriggers.thermal_box = (this.relicTriggers.thermal_box ?? 0) + 1;
      this.syncMechPromotion();
    } else if (relicId === 'red_estop') {
      this.estopCharges += 1;
    }

    const lvTag = nextLv > 1 ? `Lv.${nextLv} 强化` : def.shortEffect;
    this.addCallout(x, 2.25, z, `${prefix}「${def.name}」${lvTag}`, 'gold', 'squad');
    this.emitRelicReward(x, z, relicId);
    return true;
  }

  private grantRelic(prefix: string, x: number, z: number): void {
    if (this.isRun) {
      const budget = this.stage.isActBoss && this.stage.actId !== 'act3' ? 2 : 1;
      if (this.relicGrowth >= budget) return;
      this.relicGrowth++;
    } else if (this.campaignProgression) {
      if (this.relicGrowth >= 1) return;
      this.relicGrowth++;
      const cp = this.campaignProgression;
      const canAddNew = this.relicsCollected.length < cp.relicSlotCap;
      const unowned = canAddNew ? CAMPAIGN_RELIC_POOLS[this.stage.actId].filter((r) => !this.relicLevels[r.id]) : [];
      const upgradable = CAMPAIGN_RELIC_POOLS[this.stage.actId].filter(
        (r) => (this.relicLevels[r.id] ?? 0) > 0 && (this.relicLevels[r.id] ?? 0) < cp.relicLevelCap,
      );
      const pool = unowned.length > 0 ? unowned : upgradable;
      if (pool.length === 0) {
        this.convertCampaignRelic('本幕遗物槽已满', x, z);
        return;
      }
      const chosen = pool[Math.abs(this.runSeed + this.tick + this.relicGrowth * 17) % pool.length]!;
      this.grantSpecificRelic(chosen.id, prefix, x, z);
      return;
    }
    const picked = this.director.nextRelicDef(this.relicLevels, this.isRun, this.stage.actId);
    if (!picked) {
      this.relicMaxConversions += 1;
      this.reinforce(3, 'relic_conversion');
      this.syncMechPromotion();
      this.addCallout(
        x,
        2.25,
        z,
        `本局 ${this.isRun ? RUN_RELIC_SLOTS : MAX_RUN_RELIC_SLOTS} 遗物槽全满级 · 拆件折现 +3 兵!`,
        'gold',
        'squad',
      );
      this.emitRelicReward(x, z, undefined, '补员 +3');
      return;
    }
    this.grantSpecificRelic(picked.id, prefix, x, z);
  }

  /**
   * 原子互斥组结算（P0-01 根因修复）：
   * 同一 mutexGroupId 内的补给道具（军火箱/金色押运车）与对侧高额红门，仅首个兑现方有效；
   * 兑现瞬间立刻关闭/撤离另一侧并明确提示放弃内容，杜绝任何高火力/炮台/溅射下的双拿。
   */
  private tryClaimMutexGroup(groupId: number | undefined, winner: 'prop' | 'gate'): boolean {
    if (groupId === undefined) return true;
    if (this.resolvedMutexGroups.has(groupId)) return false;
    this.resolvedMutexGroups.add(groupId);
    this.pendingEvents.push({ type: 'mutex_claimed', mutexGroupId: groupId, winner, playerX: this.playerX });
    if (winner === 'prop') {
      for (const g of this.gates) {
        if (g.mutexGroupId === groupId && !g.consumed) {
          g.consumed = true;
          g.mutexLocked = true;
          this.pendingEvents.push({ type: 'shockwave', x: g.x, z: g.z, color: '#ff4858', radius: 4.2 });
          this.addCallout(g.x, 2.15, g.z, '互斥锁定 · 放弃对侧红门!', 'red');
        }
      }
    } else {
      for (const p of this.props) {
        if (p.mutexGroupId === groupId && !p.destroyed) {
          p.destroyed = true;
          p.mutexLocked = true;
          this.pendingEvents.push({ type: 'shockwave', x: p.x, z: p.z, color: '#ff4858', radius: 4.5 });
          this.addCallout(
            p.x,
            2.15,
            p.z,
            p.kind === 'gold_convoy' ? '互斥脱逃 · 押运车已放弃!' : '互斥回收 · 军火箱已放弃!',
            'red',
          );
        }
      }
    }
    return true;
  }

  private addCallout(
    x: number,
    y: number,
    z: number,
    text: string,
    tone: M1Callout['tone'],
    category: M1Callout['category'] = 'combat',
    tacticKey?: string,
  ): void {
    this.callouts.push({ id: this.nextId++, x, y, z, text, tone, category, tacticKey });
    if (this.callouts.length > 10) this.callouts.shift();
  }

  private clearPendingBossTacticCallouts(): void {
    this.callouts = this.callouts.filter((c) => c.category !== 'boss_tactic');
  }

  private formatGateLabels(gate: Pick<M1Gate, 'kind' | 'value' | 'flippedFromRed' | 'overclocked' | 'mutexGroupId'>): {
    label: string;
    subLabel: string;
  } {
    if (gate.kind === 'bribe') {
      return gate.value > 0
        ? { label: `+${gate.value} 贿赂`, subLabel: '收兵·Boss 血盾+25%' }
        : { label: '拒绝契约', subLabel: '护盾×1·破甲+25%' };
    }
    if (gate.kind === 'mul') return { label: `×${gate.value}`, subLabel: '倍增覆写' };
    if (gate.overclocked) {
      return { label: `+${gate.value} ★`, subLabel: '非法超载金门!' };
    }
    if (gate.value >= 0) {
      return {
        label: `+${gate.value}`,
        subLabel: gate.flippedFromRed ? '已截胡·可续射超载!' : '人工复工通道',
      };
    }
    return { label: `${gate.value}`, subLabel: gate.mutexGroupId ? '互斥红门·射翻弃补给' : '休假闸·射翻!' };
  }

  private canChargeGold(gate: M1Gate) {
    return gate.flippedFromRed && !gate.overclocked && gate.tutorial !== 'blue';
  }

  /** 炮台击杀和弹丸命中都要立即结算充能、互斥奖励和翻门协同。 */
  private resolveGateCharge(gate: M1Gate, hitX: number, turretKill = false) {
    const canFlipRed = gate.value < 0;
    this.pendingEvents.push({
      type: 'gate_hit',
      x: hitX,
      z: gate.z,
      value: gate.value,
      isRed: canFlipRed,
    });

    if (canFlipRed) {
      while (gate.chargeAccum >= gate.chargeStepHp && gate.value < 0) {
        gate.chargeAccum -= gate.chargeStepHp;
        gate.value += 1;
        if (gate.value >= 0) {
          // 真实互斥组检查：一旦红门翻蓝成功，原子撤离对侧军火箱/金色押运车；若对侧已抢先拿走则本门立即关闭！
          if (!this.tryClaimMutexGroup(gate.mutexGroupId, 'gate')) {
            gate.consumed = true;
            gate.mutexLocked = true;
            break;
          }
          gate.value = Math.min(4, Math.max(2, Math.ceil(Math.abs(gate.initialValue) * 0.45)));
          gate.flippedFromRed = true;
          if (gate.revealState === 'revealed') {
            if (this.relicLevels.mirror_prism) {
              gate.value += 2;
              this.countRelic('mirror_prism');
            }
            if (this.patch('patch_mirage_injection')) this.grantRelic('验真奖励', gate.x, gate.z);
          }
          this.bankCrescent();
          if (this.mods.includes('mod_gate_detonate_overdrive')) {
            const turret = this.turrets.shift();
            if (turret) this.shock(turret.x, turret.z, 9, 350);
          }
          gate.chargeAccum = 0;
          this.gatesFlipped += 1;
          this.addOvercontrolCharge(8);
          if (this.stage.gameplayFormatId === 'gate_blitz') this.raiseGateHeat(0.48);
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.035);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.42);
          this.pendingEvents.push({
            type: 'gate_flipped',
            gateId: gate.id,
            x: gate.x,
            z: gate.z,
            newValue: gate.value,
            overclocked: false,
          });
          this.pendingEvents.push({
            type: 'shockwave',
            x: gate.x,
            z: gate.z,
            color: '#38e8ff',
            radius: 4.8,
          });
          this.combatVoice('gate_flipped');
          this.addCallout(gate.x, 2.2, gate.z, `闸机覆写 +${gate.value}!`, 'cyan');
          const wrenchLv = this.relicLevels.wrench_14 ?? 0;
          const wrenchBonusDur = wrenchLv >= 2 ? 10 : wrenchLv === 1 ? 5 : 0;
          if (wrenchLv > 0) this.relicTriggers.wrench_14 = (this.relicTriggers.wrench_14 ?? 0) + 1;
          this.deployTurret(gate.lane === 0 ? -1 : 1, 14.0 + wrenchBonusDur);

          if (this.mutator.id === 'nap_promo') {
            this.launchMissileSalvo(3);
          }
          if (this.coreBuild === 'missile_turrets') {
            this.launchMissileSalvo(this.duoSynergy?.id === 'salvo_overclock' ? 8 : 6);
          }
          if (this.stage.actId !== 'act1' && this.synergyBuild === 'twin_barrages') {
            this.barrageWave(gate.x, gate.z);
          } else if (this.synergyBuild === 'twin_barrages' || this.duoSynergy?.id === 'salvo_overclock') {
            this.pendingEvents.push({
              type: 'shockwave',
              x: gate.x,
              z: gate.z,
              color: '#58f0ff',
              radius: 9.0,
            });
            for (const e of this.enemies) {
              if (!e.dead && Math.hypot(e.x - gate.x, e.z - gate.z) < 9.0) {
                this.damageEnemy(e, 140, true, false, undefined, undefined, undefined, 'support_aoe');
              }
            }
          }
        }
        const nextLabels = this.formatGateLabels(gate);
        gate.label = nextLabels.label;
        gate.subLabel = nextLabels.subLabel;
      }
    } else if ((turretKill || this.canChargeGold(gate)) && gate.chargeAccum >= gate.chargeStepHp * 3.05) {
      // 趣味机制：高火力继续射爆已翻蓝的门 -> 化作「非法超载金门」+3 兵力 + 专属语音！
      gate.overclocked = true;
      gate.value += 1 + (this.patch('patch_gate_armor_lock') ? 2 : 0);
      gate.chargeAccum = 0;
      this.addOvercontrolCharge(12);
      const nextLabels = this.formatGateLabels(gate);
      gate.label = nextLabels.label;
      gate.subLabel = nextLabels.subLabel;
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.042);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.45);
      this.pendingEvents.push({
        type: 'gate_flipped',
        x: gate.x,
        z: gate.z,
        newValue: gate.value,
        overclocked: true,
      });
      this.pendingEvents.push({
        type: 'shockwave',
        x: gate.x,
        z: gate.z,
        color: '#ffcb48',
        radius: 6.2,
      });
      this.combatVoice('golden_gate');
      this.addCallout(gate.x, 2.35, gate.z, '非法超载金门！+1', 'gold');
    }

    gate.actualValue = gate.displayedValue = gate.value;
  }

  private spawnGatePair(z: number, left: DirectorGateConfig, right: DirectorGateConfig): void {
    const pairId = this.nextId++;
    this.gatesSpawnedPairs += 1;
    for (const [lane, cfg] of [
      [0 as const, left],
      [1 as const, right],
    ] as const) {
      const labels = this.formatGateLabels({
        kind: cfg.kind,
        value: cfg.value,
        flippedFromRed: false,
        overclocked: false,
        mutexGroupId: cfg.mutexGroupId,
      });
      this.gates.push({
        id: this.nextId++,
        pairId,
        lane,
        x: LANE_X[lane],
        z,
        width: 3.52,
        value: cfg.mirage ? 15 : cfg.value,
        actualValue: cfg.value,
        displayedValue: cfg.mirage ? 15 : cfg.value,
        revealState: cfg.mirage ? 'disguised' : 'normal',
        revealHits: 0,
        moving: cfg.moving
          ? {
              speed: 1.32,
              minX: LANE_X[lane] - 0.65,
              maxX: LANE_X[lane] + 0.65,
              dir: 1,
              locked: false,
              prevX: LANE_X[lane],
            }
          : undefined,
        initialValue: cfg.mirage ? 15 : cfg.value,
        kind: cfg.kind,
        chargeAccum: 0,
        chargeStepHp:
          (cfg.stepHp ?? 48) *
          (cfg.value < 0 &&
          !this.trainingDrill &&
          !this.isRun &&
          !cfg.tutorial &&
          this.scrollDistance >= OVERCONTROL_RED_GATE_MIN_DIST
            ? OVERCONTROL_RED_GATE_BALANCE_SCALE
            : 1) *
          (cfg.value < 0 ? 1 + (this.level >= 2 ? 0.12 : 0) + this.patch('patch_gate_armor_lock') * 0.18 : 1),
        flippedFromRed: cfg.tutorial === 'gold',
        tutorial: cfg.tutorial,
        overclocked: false,
        label: cfg.mirage ? '+15' : labels.label,
        subLabel: cfg.mirage ? '完美通道 · 信号闪烁' : labels.subLabel,
        consumed: false,
        hitFlash: 0,
        mutexGroupId: cfg.mutexGroupId,
      });
    }
  }

  private makeBaseEnemy(
    role: M1SpecialEnemyRole,
    kind: EnemyKind,
    x: number,
    z: number,
    hp: number,
    exactHp = false,
    skipBalanceScale = false,
  ): M1Enemy {
    const species = resolveActBaseSpecies(this.stage.actId, role, this.stage.id);
    const actHpScale = exactHp || this.trainingDrill ? 1 : this.stage.actId === 'act3' ? 1.1 : this.stage.actId === 'act2' ? 1.03 : 1;
    // 2-2 双旋翼散热涡轮机属高机动减伤骨架：在 0.85x 未反制抗性与 1.62x 克制反差下保持标准起手武器前 3 波可清率
    const speciesHpScale = exactHp || this.trainingDrill ? 1 : species === 'turbine_drone' ? 0.86 : 1;
    // 走廊常规怪平滑应用平衡张力倍率；精英护卫与 Boss 召唤突击波通过 skipBalanceScale 避免二次加血断层
    const balanceRamp = exactHp || skipBalanceScale || this.trainingDrill ? 0 : this.getBalanceRampFactor();
    const targetBalanceScale =
      role === 'drone' ? OVERCONTROL_SWARM_HP_BALANCE_SCALE : OVERCONTROL_MECHANIC_HP_BALANCE_SCALE;
    const balanceHpScale = 1 + (targetBalanceScale - 1) * balanceRamp;
    const inheritedScale = this.campaignProgression ? CAMPAIGN_INHERITED_ENEMY_HP_SCALE[this.stage.actId] : 1;
    const scaledHp = Math.round(hp * actHpScale * speciesHpScale * balanceHpScale * inheritedScale * this.intensityDef.enemyHpMult);
    return {
      id: this.nextId++,
      kind,
      role,
      species,
      x,
      z,
      radius: 0.68,
      hp: scaledHp,
      maxHp: scaledHp,
      speed: 3.4,
      troopDamage: 2,
      scale: 1.0,
      shieldActive: false,
      shieldHp: 0,
      shieldMaxHp: 0,
      shieldLane: 1,
      shieldVisualYaw: 0.34,
      shieldTrackTimer: 0,
      sniperLockProgress: 0,
      sniperTargetLane: null,
      craneDropTimer: 0,
      craneDropped: false,
      healTargetId: null,
      healTargetX: x,
      healTargetZ: z,
      chargeTimer: 0,
      charging: false,
      truckState: 'approach',
      truckTargetLane: x < 0 ? 0 : 1,
      truckLockProgress: 0,
      hitFlash: 0,
      dead: false,
    };
  }

  private spawnSpiderCluster(lane: 0 | 1 | 'wide', zCenter: number, count: number, hp: number): void {
    const skipBossAddBalance = Boolean(this.boss?.active);
    // 重型立绘宽于普通蜂群。全道交错双列，镜像小队在各自车道内交替靠边。
    if (!this.isRoute && (this.stage.id === '1-2' || this.stage.id === '3-2' || this.stage.id === '3-3')) {
      for (let i = 0; i < count; i++) {
        const side = lane === 'wide' ? i % 2 : lane;
        const row = lane === 'wide' ? Math.floor(i / 2) : i;
        const x = (side ? 1 : -1) * (row % 2 ? 1.19 : 2.24);
        const z = zCenter - row * 3.85 - (lane === 'wide' ? side * 1.4 : 0);
        const e = this.makeBaseEnemy('drone', 'drone', x, z, hp, false, skipBossAddBalance);
        e.scale = 0.96 + (i % 3) * 0.05;
        this.enemies.push(e);
      }
      return;
    }
    for (let i = 0; i < count; i += 1) {
      const row = Math.floor(i / 3);
      const col = i % 3;
      const baseX = lane === 'wide' ? (col - 1) * 1.68 : LANE_X[lane] + (col - 1) * 0.72;
      const jitterX = (((i * 37) % 10) - 5) * 0.04;
      const e = this.makeBaseEnemy(
        'drone',
        'drone',
        Math.max(-2.75, Math.min(2.75, baseX + jitterX)),
        zCenter - row * 1.85 - (col % 2) * 0.55,
        hp,
        false,
        skipBossAddBalance,
      );
      e.scale = 0.96 + (i % 3) * 0.05;
      this.enemies.push(e);
    }
  }

  /** 按导演指定的角色生成战术小怪，棱镜机的真身与分身共用出场位置的纵坐标。 */
  private spawnSpecialEnemy(role: M1SpecialEnemyRole, lane: 0 | 1, z: number, hpOverride?: number): void {
    const x = LANE_X[lane];
    if (role === 'volt_leech' || role === 'capacitor_warden') {
      const armored = role === 'capacitor_warden';
      const e = this.makeBaseEnemy(
        role,
        armored ? 'shieldbot' : 'drone',
        x,
        z,
        hpOverride ?? (armored ? 720 : 390),
        hpOverride !== undefined,
      );
      if (armored) {
        e.wardenPulseProgress = 0;
        e.radius = 1.1;
        e.speed = 0.6;
        e.troopDamage = 7;
      } else {
        e.leapProgress = 0;
        e.leapTargetLane = null;
        e.troopDamage = 5;
      }
      this.enemies.push(e);
      return;
    }
    if (role === 'prism_weaver') {
      const real = this.makeBaseEnemy(role, 'drone', x, z, hpOverride ?? 540, hpOverride !== undefined);
      const echo = this.makeBaseEnemy(role, 'drone', -x, z, 195);
      real.isHoloDecoy = false;
      real.pairedWeaverId = echo.id;
      real.troopDamage = 6;
      echo.isHoloDecoy = true;
      echo.pairedWeaverId = real.id;
      this.enemies.push(real, echo);
      return;
    }
    if (role === 'audit_turret_drone') {
      const e = this.makeBaseEnemy(role, 'drone', x, z, hpOverride ?? 520, hpOverride !== undefined);
      e.auditTargetLane = null;
      e.auditLockProgress = 0;
      e.troopDamage = 8;
      this.enemies.push(e);
      return;
    }
    if (role === 'patch_drone') {
      const e = this.makeBaseEnemy(role, 'drone', x, z, hpOverride ?? 360, hpOverride !== undefined);
      e.predictedLane = this.arena.predict();
      e.troopDamage = 3;
      this.enemies.push(e);
      return;
    }
    if (role === 'shieldbot') {
      const hp = hpOverride ?? 510;
      const e = this.makeBaseEnemy('shieldbot', 'shieldbot', x, z, hp, hpOverride !== undefined);
      // 二、三幕的实体盾占据外翼，与同侧前排保持纵距。碰撞、瞄准和渲染共用坐标。
      if (e.species === 'coil_sentinel' || e.species === 'order_aegis') {
        // 单独部署的盾卫沿用指定坐标，只有与同侧主力合编时才让位。
        for (const front of this.enemies) {
          if (front.role !== 'drone' || front.dead || Math.abs(front.x - x) >= 1.85) continue;
          if (Math.abs(front.z - e.z) < 3.1) {
            e.x = lane === 0 ? -2.47 : 2.47;
            e.z = front.z - 3.1;
          }
        }
      }
      e.radius = 1.08;
      e.speed = 2.1;
      e.troopDamage = 5;
      e.scale = 1.48;
      e.shieldActive = true;
      e.shieldHp = Math.round(e.maxHp * 0.62);
      e.shieldMaxHp = e.shieldHp;
      e.shieldLane = lane === 0 ? -1 : 1;
      e.shieldVisualYaw = lane === 0 ? -0.34 : 0.34;
      this.enemies.push(e);
      return;
    }
    if (role === 'sniper_drone') {
      const e = this.makeBaseEnemy('sniper_drone', 'drone', x, z, hpOverride ?? 480, hpOverride !== undefined);
      e.radius = 0.85;
      e.speed = -2.2; // 悬停高空保持视野压迫
      e.troopDamage = 7;
      e.scale = 1.15;
      // 进入瞄准悬停区后再动态锁定玩家真实所在车道，杜绝预设死车道！
      e.sniperTargetLane = null;
      this.enemies.push(e);
      return;
    }
    if (role === 'crane_builder') {
      const e = this.makeBaseEnemy('crane_builder', 'shieldbot', x, z, hpOverride ?? 580, hpOverride !== undefined);
      e.radius = 1.15;
      e.speed = -1.6;
      e.troopDamage = 6;
      e.scale = 1.35;
      e.craneDropTimer = 0.95;
      this.enemies.push(e);
      return;
    }
    if (role === 'healer_bot') {
      const e = this.makeBaseEnemy('healer_bot', 'drone', x, z, hpOverride ?? 420, hpOverride !== undefined);
      e.radius = 0.82;
      e.speed = 1.6;
      e.troopDamage = 3;
      e.scale = 1.1;
      this.enemies.push(e);
      return;
    }
    if (role === 'cargo_truck') {
      const e = this.makeBaseEnemy('cargo_truck', 'shieldbot', x, z, hpOverride ?? 1580, hpOverride !== undefined);
      e.radius = 1.28;
      e.speed = 1.6;
      e.troopDamage = 9;
      e.scale = 1.6;
      e.truckState = 'approach';
      e.truckTargetLane = lane;
      e.truckLockProgress = 0;
      e.chargeTimer = 0.48;
      this.enemies.push(e);
      return;
    }
    this.spawnSpiderCluster(lane, z, 3, hpOverride ?? 64);
  }

  private spawnProp(
    kind: M1PropKind,
    lane: 0 | 1,
    z: number,
    hp: number,
    rewardWeaponId?: WeaponId,
    mutexGroupId?: number,
  ): M1Prop {
    const hazardBounds = kind === 'laser_wall' ? getLaneHazardBounds(lane) : null;
    const x =
      kind === 'cctv_camera'
        ? lane === 0
          ? -CCTV_MOUNT_X
          : CCTV_MOUNT_X
        : hazardBounds
          ? hazardBounds.centerX
          : LANE_X[lane];
    this.props.push({
      id: this.nextId++,
      kind,
      lane,
      x,
      z,
      width: hazardBounds
        ? hazardBounds.width
        : kind === 'container_block'
          ? 2.45
          : kind === 'gold_convoy'
            ? 2.1
            : kind === 'cctv_camera'
              ? 1.05
              : 1.18,
      hp,
      maxHp: hp,
      rewardWeaponId,
      hitFlash: 0,
      destroyed: false,
      triggered: false,
      mutexGroupId,
    });
    return this.props.at(-1)!;
  }

  private launchMissileSalvo(count: number, source: M1ProjectileSource = 'player'): void {
    const dmg = 31 * this.getTroopDpsScale() * this.getRockDamageMultiplier();
    for (let i = 0; i < count; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const spread = (Math.floor(i / 2) + 1) * 1.42 * side;
      this.projectiles.push({
        id: this.nextId++,
        x: this.playerX + side * 0.55,
        y: 1.55 + (i % 3) * 0.14,
        z: PLAYER_Z - 0.8,
        originX: this.playerX,
        vx: spread,
        vz: -38 - (i % 2) * 4,
        damage: dmg,
        kind: 'missile',
        visualKind: 'micro_missile',
        source,
        pierceLeft: 0,
        life: 0.92,
        maxLife: 0.92,
        hitIds: [],
      });
    }
    this.pendingEvents.push({
      type: 'fire',
      x: this.playerX,
      weaponId: 'micro_missiles',
      isBurst: true,
      visualKind: 'micro_missile',
    });
  }

  private spawnCrescentWave(x: number, dmgMult = 1.0, pierceOverride?: number): void {
    const base =
      this.synergyBuild === 'twin_barrages' ? 108 : this.isRun && this.duoSynergy?.id === 'mirror_parry' ? 95 : 66;
    const dmg = base * this.getTroopDpsScale() * this.getRockDamageMultiplier() * dmgMult;
    this.projectiles.push({
      id: this.nextId++,
      x,
      y: 1.05,
      z: PLAYER_Z - 1.1,
      originX: x,
      vx: 0,
      vz: -46,
      damage: dmg,
      kind: 'wave',
      visualKind: 'crescent_blade',
      isCrescent: true,
      source: 'player',
      pierceLeft: pierceOverride ?? 8,
      life: 0.78,
      hitIds: [],
    });
  }

  private fireMechSalvo(): void {
    const isFlak = this.coreBuild === 'heavy_mech_flak';
    const isTitan = this.duoSynergy?.id === 'titan_breaker';
    const mechUnits = Math.max(1, this.mechCount);
    // 连闯双机甲连续射击时分摊过载供能，保留单机及破核重炮的伤害。
    const rockMult = this.getRockDamageMultiplier() * (this.isRun && mechUnits === 2 && isFlak && !isTitan ? 0.84 : 1);
    for (let m = 0; m < mechUnits; m += 1) {
      const mx = getMechUnitCenterX(this.playerX, m, mechUnits);
      for (const barrelX of [-0.5, 0.5]) {
        this.projectiles.push({
          id: this.nextId++,
          x: mx + barrelX,
          y: 1.85,
          z: PLAYER_Z - 1.3,
          originX: mx,
          vx: 0,
          vz: -54,
          damage: (isFlak ? 23.2 : 21.0) * rockMult,
          kind: isFlak ? 'flak' : 'mech',
          visualKind: isFlak ? 'mech_flak' : 'mech_shell',
          source: 'player',
          pierceLeft: isTitan ? 2 + M1_BUILD_STATS.titan_breaker.pierceBonus : 2,
          life: 0.62,
          hitIds: [],
        });
      }
    }
    this.pendingEvents.push({
      type: 'fire',
      x: this.playerX,
      weaponId: 'breach_shotgun',
      isBurst: true,
      visualKind: isFlak ? 'mech_flak' : 'mech_shell',
    });
  }

  private spawnStrikerWave(lane: 0 | 1 | 'wide', zCenter: number, count: number, hp: number, speed = 8.4): void {
    const isBossAssault = Boolean(this.boss?.active);
    for (let i = 0; i < count; i += 1) {
      const row = Math.floor(i / 2);
      const col = i % 2;
      const baseX = lane === 'wide' ? (col === 0 ? LANE_X[0] : LANE_X[1]) : LANE_X[lane] + (col - 0.5) * 0.72;
      const e = this.makeBaseEnemy(
        'drone',
        'drone',
        Math.max(-2.65, Math.min(2.65, baseX)),
        zCenter - row * 1.9,
        this.isRun && this.isRoute ? hp * 0.67 : hp,
        false,
        true,
      );
      e.speed = speed;
      e.troopDamage = this.isRun && this.isRoute ? 3 : 5;
      // Boss 突击蜘蛛放大体型以在视觉上明显区别于普通走廊蜘蛛
      e.scale = isBossAssault ? 1.24 : 1.09;
      this.enemies.push(e);
    }
  }

  private spawnRoute01Boss(initialHpRatio = 1.0): void {
    if (this.boss) return;
    // 固定标尺血量（仅由玩家自主选择的 OMNI 贿赂门 +25% 调整），彻底取消橡胶筋抵消玩家构筑成长！
    const bribeMult = this.bribeAccepted ? 1.25 : 1.0;
    const encounterId = this.stage.encounterId;
    const bossKind = this.isRoute
      ? 'route01'
      : encounterId === 'boss_volt02'
        ? 'volt02'
        : encounterId === 'boss_omni99'
          ? 'omni99'
          : 'elite';
    const campaignBossMult = this.campaignProgression
      ? CAMPAIGN_INHERITED_BOSS_HP_SCALE[this.stage.actId]
      : 1.0;
    const balanceBossMult =
      this.trainingDrill || this.isRun
        ? 1.0
        : bossKind === 'elite'
          ? OVERCONTROL_ELITE_HP_BALANCE_SCALE
          : bossKind === 'volt02'
            ? 1.0
            : OVERCONTROL_BOSS_HP_BALANCE_SCALE;
    const calibratedMaxHp = Math.round(
      (eliteProfile(encounterId)?.hp ??
        (this.isRoute
          ? BASE_BOSS_HP * (this.isRun ? 0.66 : 1)
          : bossKind === 'volt02'
            ? 47500 * (this.isRun ? 0.8 : 1)
            : 72000 * (this.isRun ? 0.8 : 1))) *
        bribeMult *
        campaignBossMult *
        balanceBossMult *
        this.intensityDef.bossHpMult,
    );
    if (!this.isRoute) this.clearArena();
    const capHp = Math.round(calibratedMaxHp * (bossKind === 'volt02' ? 0.046 : 0.145));
    this.boss = {
      active: true,
      code: this.stage.encounterCode,
      name: this.stage.encounterName,
      encounterId,
      isActBoss: this.stage.isActBoss,
      bossKind,
      bossInstanceId: ++this.instance,
      tacticRevision: 0,
      eliteState: initElite(encounterId, this.halfLane),
      phase: 'entering',
      phaseTimer: BOSS_ENTRY_DURATION,
      phaseProgress: 0,
      entryProgress: 0,
      liberationBlend: 0,
      x: 0,
      z: -12.6,
      hp: Math.round(calibratedMaxHp * initialHpRatio),
      maxHp: calibratedMaxHp,
      shieldLane: 1,
      shieldVisualX: BOSS_SHIELD_MAX_X,
      shieldTrackTimer: 0,
      capLeftHp: capHp,
      capLeftMaxHp: capHp,
      capLeftBroken: false,
      capLeftHitFlash: 0,
      capRightHp: capHp,
      capRightMaxHp: capHp,
      capRightBroken: false,
      capRightHitFlash: 0,
      stunTimer: 0,
      hitFlash: 0,
      attackTimer: 0.75,
      railTelegraphLane: null,
      railTelegraphProgress: 0,
      railBeamFlash: 0,
      railBeamLane: null,
      armorDetached: false,
      elapsedInBoss: 0,
      p1Attacks: 0,
      p1GatesSpawned: 0,
      p2Attacks: 0,
      p3Attacks: 0,
      railCharges: 0,
      railFires: 0,
      railInterrupts: 0,
      railDodges: 0,
      phase1Time: 0,
      phase2Time: 0,
      phase3Time: 0,
      p3FollowupTimer: 0,
      p3FollowupLane: null,
    };
    if (this.isRun && this.isRoute && this.coreBuild === 'missile_turrets') {
      this.deployTurret(-1, 30);
      this.deployTurret(1, 30);
    }
    this.shakeTrauma = 0.85;
    if (!this.isRoute) {
      this.eventBanner = { text: this.stage.encounterName + ' · ' + this.stage.encounterTip, tone: 'red' };
      this.eventBannerTimer = 4;
      this.pendingEvents.push({ type: 'boss_entry' });
      if (!this.trainingDrill) this.pendingEvents.push({ type: 'voice', lineId: STAGE_VOICES[this.stage.id].entry });
      this.addCallout(0, 2.8, -11, this.stage.encounterName, 'red', 'boss_major');
      return;
    }
    this.eventBanner = {
      text: this.bribeAccepted
        ? 'ROUTE-01 降轨（受贿赂加固血盾 +25%）· 全面封锁 404 通道!'
        : this.bribeRejected
          ? 'ROUTE-01 降轨（拒绝契约生效 · 破甲 +25%）· 突破封锁!'
          : 'ROUTE-01 调度龙门主机降轨 · 全面封锁 404 通道!',
      tone: 'red',
    };
    this.eventBannerTimer = 4.2;
    this.pendingEvents.push({ type: 'boss_entry' });
    if (!this.trainingDrill) this.pendingEvents.push({ type: 'voice', lineId: STAGE_VOICES[this.stage.id].entry });
    this.addCallout(0, 2.8, -11, 'ROUTE-01 龙门主机降临!', 'red', 'boss_major');
  }

  private triggerBossToPhase2(): void {
    const b = this.boss;
    if (!b || b.phase !== 1) return;
    b.hp = Math.round(b.maxHp * 0.66);
    b.phase = 'to_phase2';
    b.phaseTimer = BOSS_TO_P2_DURATION;
    b.phaseProgress = 0;
    b.phaseTransitionFlash = 1.0;
    b.phaseTransitionPhase = 2;
    b.stunTimer = 0;
    b.attackTimer = 0.85;
    for (const p of this.props) {
      if (p.kind === 'laser_wall') p.destroyed = true;
    }
    this.shakeTrauma = 0.9;
    this.eventBanner = { text: 'PHASE II // 偏转盾展开 · 绕侧逐个轰爆左右散热电容!', tone: 'red' };
    this.eventBannerTimer = 4.5;
    this.pendingEvents.push({ type: 'boss_phase', phase: 2 });
    this.pendingEvents.push({ type: 'shockwave', x: 0, z: b.z + 1, color: '#ff2846', radius: 9.0 });
    if (this.isRoute) this.pendingEvents.push({ type: 'voice', lineId: 'route01_boss_phase2' });
    this.clearPendingBossTacticCallouts();
    this.addCallout(0, 2.7, b.z, '二阶段 · 轰爆左右散热电容!', 'gold', 'boss_major');
    this.grantRelic('破开一阶段装甲 · 缴获', 0, b.z + 2.5);
  }

  private triggerBossToPhase3(): void {
    const b = this.boss;
    if (!b) return;
    b.hp = Math.min(b.hp, Math.round(b.maxHp * 0.34));
    b.phase = 'to_phase3';
    b.phaseTimer = BOSS_TO_P3_DURATION;
    b.phaseProgress = 0;
    b.phaseTransitionFlash = 1.0;
    b.phaseTransitionPhase = 3;
    b.stunTimer = 0;
    b.armorDetached = true;
    b.railTelegraphLane = null;
    b.railTelegraphProgress = 0;
    b.ringAttack = undefined;
    if (b.omniOmega) b.omniOmega.judgment = null;
    if (b.eliteState) {
      b.eliteState.lockedLane = null;
      b.eliteState.telegraphProgress = undefined;
      b.eliteState.weakpointExposed = false;
      b.eliteState.decoySide = undefined;
      b.eliteState.pendingDecoySide = undefined;
      b.eliteState.guardedLane = undefined;
    }
    b.p3FollowupTimer = 0;
    b.p3FollowupLane = null;
    b.attackTimer = 0.65;
    for (const p of this.props) {
      if (p.kind === 'laser_wall') p.destroyed = true;
    }
    this.shakeTrauma = 1.0;
    this.eventBanner = { text: 'PHASE III // 散热电容离线 · 外甲炸飞过热狂暴!', tone: 'red' };
    this.eventBannerTimer = 4.5;
    this.pendingEvents.push({ type: 'boss_phase', phase: 3 });
    this.pendingEvents.push({ type: 'boss_shield_broken', x: 0, z: b.z });
    this.pendingEvents.push({ type: 'barrel_exploded', x: 0, z: b.z, radius: 10.0 });
    this.pendingEvents.push({ type: 'shockwave', x: 0, z: b.z, color: '#ff5228', radius: 11.0 });
    if (this.isRoute) this.pendingEvents.push({ type: 'voice', lineId: 'route01_boss_phase3' });
    this.clearPendingBossTacticCallouts();
    this.addCallout(0, 2.8, b.z, '三阶段过热狂暴 · 总攻核心!', 'red', 'boss_major');
    this.grantRelic('轰毁双散热电容 · 缴获', 0, b.z + 2.5);
  }

  private triggerBossLiberation(): void {
    const b = this.boss;
    if (this.status !== 'playing' || !b || b.phase === 'liberating') return;
    b.hp = 0;
    b.phase = 'liberating';
    b.phaseTimer = this.activeLiberationDuration;
    b.phaseProgress = 0;
    b.liberationBlend = 0;
    b.railTelegraphLane = null;
    b.railTelegraphProgress = 0;
    b.ringAttack = undefined;
    if (b.omniOmega) b.omniOmega.judgment = null;
    if (b.eliteState) {
      b.eliteState.lockedLane = null;
      b.eliteState.telegraphProgress = undefined;
      b.eliteState.weakpointExposed = false;
      b.eliteState.decoySide = undefined;
      b.eliteState.pendingDecoySide = undefined;
      b.eliteState.guardedLane = undefined;
    }
    this.liberateBurstStage = 0;
    this.kills += 1;
    this.shakeTrauma = 1.0;
    this.eventBanner = {
      text: this.isRoute ? '404 物流枢纽天窗开启 · 暖阳回归人类掌控!' : this.stage.liberationSubline,
      tone: 'gold',
    };
    if (!this.isRoute) this.clearArena();
    this.eventBannerTimer = 4.0;
    this.pendingEvents.push({ type: 'liberation' });
    this.pendingEvents.push({ type: 'barrel_exploded', x: -2.1, z: b.z, radius: 9 });
    this.pendingEvents.push({ type: 'shockwave', x: 0, z: b.z, color: '#ffcf64', radius: 12 });
    if (!this.trainingDrill) {
      const lineId = resolveStageClearVoice(this.stage.id, this.startingSquadId);
      this.pendingEvents.push({ type: 'voice', lineId });
    }
    this.clearPendingBossTacticCallouts();
    this.addCallout(
      0,
      2.8,
      b.z,
      this.isRoute ? 'ROUTE-01 离线 · 暖阳解放!' : this.stage.liberationSubline,
      'gold',
      'boss_major',
    );
  }

  private triggerArcDash(fromLane: 0 | 1, toLane: 0 | 1): void {
    const isCourierBuild = this.coreBuild === 'courier_afterimage';
    const isAchiStart = this.squad.hasMiniCrescent;
    if (this.mods.includes('mod_dash_echo_volley')) this.volley = { x: LANE_X[fromLane], left: 4, timer: 0 };
    if (this.crescentCharges > 0) {
      for (let i = 0; i < this.crescentCharges; i++) this.spawnCrescentWave(LANE_X[i % 2 ? fromLane : toLane], 2.1);
      this.crescentCharges = 0;
    }
    const isTwinBlades = this.duoSynergy?.id === 'phantom_twin_blades';
    const isArcBlink = this.duoSynergy?.id === 'arc_blink';
    const isMirrorParry = this.duoSynergy?.id === 'mirror_parry';
    this.dashCooldown = this.getDashCooldownDuration();
    this.dashFlash = 1.0;

    // 遗物「未降噪走音摇滚老卡带」：跨道激活摇滚过载增伤！
    const rockLv = this.relicLevels.rock_tape ?? 0;
    if (rockLv > 0) {
      this.rockBoostTimer = rockLv >= 2 ? 1.8 : 1.4;
      this.relicTriggers.rock_tape = (this.relicTriggers.rock_tape ?? 0) + 1;
    }

    this.dashShieldTimer = isMirrorParry ? M1_BUILD_STATS.mirror_parry.parryShieldSec
      : this.synergyBuild === 'aegis_overdrive' ? M1_BUILD_STATS.aegis_overdrive.parryShieldSec
      : isCourierBuild || isAchiStart ? 0.35 : 0.16;
    this.dashesUsed += 1;
    if (!this.boss?.metaPlaque?.active && !this.boss?.masterSwitch?.active) {
      if (this.isPurposefulLaneSwitch(fromLane, toLane)) this.purposefulDashes += 1;
      else this.emptyDashes += 1;
    }
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.26);
    this.pendingEvents.push({ type: 'lane_switched', x: this.playerX, fromLane, toLane, burst: true });
    this.pendingEvents.push({ type: 'fire', x: this.playerX, weaponId: 'dual_pulse', visualKind: 'dash_bolt', isBurst: true });

    // 快运残影流：跨道留下 3 道电青全息残影 + 劈出宽幅新月冲击刃！
    if (isCourierBuild) {
      if (this.stage.actId === 'act2') this.rechargePylons(DAM_PROTOCOL.pylonChargePct / 100);
      if (this.stage.actId === 'act3' && !isMirrorParry) this.dashShieldTimer += TEMPLE_PROTOCOL.dashShieldBonusSec;
      const startX = LANE_X[fromLane];
      const endX = this.playerX;
      const baseLife = isArcBlink ? 0.72 : 0.45;
      for (let k = 0; k < 3; k += 1) {
        const u = k / 3;
        this.afterimages.push({
          id: this.nextId++,
          x: startX + (endX - startX) * u,
          z: PLAYER_Z + 0.15,
          tilt: (toLane > fromLane ? -1 : 1) * 0.28,
          life: baseLife - k * 0.06,
          maxLife: baseLife,
        });
      }
      if (this.afterimages.length > 9) this.afterimages.splice(0, this.afterimages.length - 9);
      this.spawnCrescentWave(this.playerX);
      if (isTwinBlades) {
        this.spawnCrescentWave(startX);
        this.addCallout(this.playerX, 2.0, PLAYER_Z - 0.6, '双月残影齐劈!', 'cyan');
      } else {
        this.addCallout(this.playerX, 1.95, PLAYER_Z - 0.6, isArcBlink ? '弧光闪切!' : '残影新月冲击刃!', 'cyan');
      }
      return;
    }

    // 阿驰开局小队专属被动：未进检查站前跨道即可留下 2 道快运虚影并劈出微型穿透月刃！
    if (isAchiStart) {
      const startX = LANE_X[fromLane];
      for (let k = 0; k < 2; k += 1) {
        this.afterimages.push({
          id: this.nextId++,
          x: startX + (this.playerX - startX) * (k * 0.5),
          z: PLAYER_Z + 0.15,
          tilt: (toLane > fromLane ? -1 : 1) * 0.28,
          life: 0.36 - k * 0.05,
          maxLife: 0.36,
        });
      }
      this.spawnCrescentWave(this.playerX, 0.72, 4);
      this.addCallout(this.playerX, 1.9, PLAYER_Z - 0.6, '阿驰切道微月刃!', 'cyan');
      return;
    }

    this.addCallout(this.playerX, 1.85, PLAYER_Z - 0.6, '电弧滑步齐射!', 'cyan');
    const fanDmg = 26 * this.getTroopDpsScale() * this.getRockDamageMultiplier();
    for (let i = -2; i <= 2; i += 1) {
      this.projectiles.push({
        id: this.nextId++,
        x: this.playerX + i * 0.22,
        y: 1.32,
        z: PLAYER_Z - 1.0,
        originX: this.playerX,
        vx: i * 2.2,
        vz: -55,
        damage: fanDmg,
        kind: 'dash',
        visualKind: 'dash_bolt',
        source: 'player',
        pierceLeft: 1,
        life: 0.58,
        hitIds: [],
      });
    }
  }

  private renewTurret(turret: M1Turret, duration: number): void {
    turret.life = Math.max(turret.life, duration);
    turret.maxLife = Math.max(turret.maxLife, turret.life);
    this.chargeTurretShield();
  }

  private chargeTurretShield(): void {
    // 圣殿限制炮台自动补盾层数，保留检查站和破幻奖励带来的额外护盾。
    if (
      this.duoSynergy?.id === 'bastion_lock' &&
      this.aegisCharges < (this.stage.actId === 'act3' ? TEMPLE_PROTOCOL.turretShieldLimit : 2)
    ) {
      this.aegisCharges += 1;
      this.addCallout(this.playerX, 2.15, PLAYER_Z - 0.6, '护盾矩阵充能 +1!', 'cyan');
    }
  }

  private deployTurret(preferredSide?: -1 | 1, duration = 14.0): void {
    const squadBonus = this.squad.turretBonusSec;
    const finalDuration = duration + squadBonus;
    const existingSides = new Set(this.turrets.map((t) => t.side));
    let side: -1 | 1 = preferredSide ?? (existingSides.has(-1) ? 1 : -1);
    if (existingSides.has(side) && !existingSides.has(side === -1 ? 1 : -1)) {
      side = side === -1 ? 1 : -1;
    }
    const existing = this.turrets.find((t) => t.side === side);
    if (existing) {
      this.renewTurret(existing, finalDuration);
    } else {
      const tx = side * TURRET_FLANK_X;
      this.turrets.push({
        id: this.nextId++,
        side,
        x: tx,
        z: TURRET_FLANK_Z,
        aimX: tx,
        aimZ: TURRET_FLANK_Z - 20,
        life: finalDuration,
        maxLife: finalDuration,
        fireCooldown: 0.08,
        nextBarrel: 0,
        recoil: [0, 0],
      });
      this.turretsDeployed += 1;
      this.chargeTurretShield();
    }
    this.pendingEvents.push({ type: 'turret_deployed', x: side * TURRET_FLANK_X, z: TURRET_FLANK_Z });
    this.addCallout(side * TURRET_FLANK_X, 1.35, TURRET_FLANK_Z, '炮台焊装!', 'gold');
  }

  private syncMechPromotion(forceAnnounce = false, guaranteeOne = false): void {
    if (this.stage.gameplayFormatId === 'gate_blitz' && this.scrollDistance < 300 && !this.coreBuild) return;
    let targetMechs = this.troopCount >= 38 ? 2 : this.troopCount >= MECH_THRESHOLD ? 1 : 0;
    if (guaranteeOne || this.coreBuild === 'heavy_mech_flak') {
      targetMechs = Math.max(1, targetMechs);
    }
    if (targetMechs > this.mechCount) {
      this.mechCount = targetMechs;
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.055);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.72);
      this.pendingEvents.push({ type: 'squad_promoted', x: this.playerX, z: PLAYER_Z, mechs: this.mechCount });
      this.protocolWave(this.playerX, PLAYER_Z - 1.2, '#38e8ff', 6.2);
      if (forceAnnounce || this.mechCount === 1) {
        this.pendingEvents.push({ type: 'voice', lineId: 'squad_mech_online' });
      }
      for (const e of this.enemies) {
        if (!e.dead && Math.hypot(e.x - this.playerX, e.z - PLAYER_Z) < 12) {
          this.damageEnemy(e, 140, true, false, undefined, undefined, undefined, 'support_aoe');
        }
      }
    } else if (targetMechs < this.mechCount) {
      this.mechCount = targetMechs;
    }
  }

  /** 延长型奖励只在超过剩余时间时重置进度条。 */
  private setOverclock(seconds: number, extendOnly = false): void {
    if (extendOnly && seconds <= this.overclockTimer) return;
    this.overclockDuration = seconds;
    this.overclockTimer = seconds;
  }

  private openWeaponCrate(prop: M1Prop, deferChoosing = false): void {
    if (prop.destroyed) return;
    // 场景碰撞先于弹道结算，战败/胜利终态后仅标记销毁，严禁消耗互斥组或发奖（R4-P2-01）
    if (this.status !== 'playing' || this.troopCount <= 0) {
      prop.destroyed = true;
      return;
    }
    // 同一步已打开军火箱待三选一时，保留后续箱体至恢复战斗后再开启，避免静默覆盖
    if (this.pendingCrateChoice) {
      prop.hp = Math.max(1, prop.hp);
      return;
    }
    if (!this.tryClaimMutexGroup(prop.mutexGroupId, 'prop')) {
      prop.destroyed = true;
      return;
    }
    prop.destroyed = true;
    const prevWeapon = this.weaponId;
    const weaponId = prop.rewardWeaponId ?? 'overload_gatling';
    if (weaponId === 'overload_gatling' && !this.coreBuild && !this.trainingDrill) {
      this.weaponId = weaponId;
      this.setOverclock(20, true);
    } else {
      const moduleId = weaponId === 'arc_coil' ? 'arc_chain_mod'
        : weaponId === 'sonic_cannon' ? 'sonic_reveal_mod' : 'heavy_breach_mod';
      this.pendingCrateChoice = { weaponId, moduleId };
      // 固定模拟步内延迟至本步全部弹丸结算完成后再切入 choosing，消除弹丸数组顺序差异（R3-P1-01）
      if (!deferChoosing) {
        this.status = 'choosing';
        this.freezeSteeringState();
      }
    }
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.038);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.45);
    this.pendingEvents.push({
      type: 'crate_broken',
      x: prop.x,
      z: prop.z,
      weaponId: this.pendingCrateChoice ? undefined : this.weaponId,
      weaponChanged: this.weaponId !== prevWeapon,
    });
    this.pendingEvents.push({ type: 'shockwave', x: prop.x, z: prop.z, color: '#ffbe38', radius: 4.5 });
    this.pendingEvents.push({ type: 'voice', lineId: 'squad_crate_weapon' });
    this.addOvercontrolCharge(12);
    this.addCallout(prop.x, 2.0, prop.z, '撬开离线军火箱!', 'gold', 'squad');
  }

  private raiseGateHeat(gain: number) {
    this.gateHeat = Math.min(1, this.gateHeat + gain);
    this.formatScore += Math.round(35 * this.gateHeat);
  }

  private triggerBarrelExplosion(
    prop: M1Prop,
    byFriendlyFire = false,
    triggerSource: M1ProjectileSource | 'collision' = 'player',
    suppressGenericCallout = false,
    shotOriginX?: number,
    attackerEnemyId?: number,
    isChained = false,
  ): void {
    if (prop.destroyed) return;
    prop.destroyed = true;
    this.barrelsExploded += 1;
    this.addOvercontrolCharge(isChained ? 13 : 7);
    if (this.stage.gameplayFormatId === 'gate_blitz') this.raiseGateHeat(0.32);
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.048);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.75);
    const blastRadius =
      (this.mutator.id === 'peak_shopping' ? 10.2 : 8.6) *
      (byFriendlyFire ? 1 + 0.2 * this.patch('patch_truck_early_shift') : 1) +
      (isChained ? 1.4 : 0);
    this.triggerBreakerKey(prop);
    const omegaAnchorValid = Boolean(
      prop.omegaAnchorCycle !== undefined &&
        prop.omegaAnchorSafeLane !== undefined &&
        prop.hp <= 0 &&
        this.boss &&
        this.boss.active &&
        this.boss.bossKind === 'omni99' &&
        this.boss.phase === 4 &&
        this.boss.omniOmega &&
        this.boss.omniOmega.judgment?.phase === 'charging' &&
        this.boss.omniOmega.judgment.lane !== prop.omegaAnchorSafeLane &&
        prop.omegaAnchorCycle === this.boss.omniOmega.cycle &&
        (triggerSource === 'player' || triggerSource === 'auto') &&
        Math.abs(this.playerX) >= 0.55 &&
        laneOf(this.playerX) === prop.omegaAnchorSafeLane &&
        shotOriginX !== undefined &&
        Math.abs(shotOriginX) >= 0.55 &&
        laneOf(shotOriginX) === prop.omegaAnchorSafeLane,
    );
    this.pendingEvents.push({
      type: 'barrel_exploded',
      x: prop.x,
      z: prop.z,
      radius: blastRadius,
      playerX: this.playerX,
      ...(shotOriginX !== undefined ? { shotOriginX } : {}),
      ...(attackerEnemyId !== undefined ? { attackerEnemyId } : {}),
      ...(prop.omegaAnchorCycle !== undefined ? { omegaAnchorCycle: prop.omegaAnchorCycle } : {}),
      ...(prop.omegaAnchorSafeLane !== undefined ? { omegaAnchorSafeLane: prop.omegaAnchorSafeLane } : {}),
      ...(omegaAnchorValid ? { omegaAnchorStunned: true } : {}),
      source: 'fuel_barrel',
      triggerSource,
    });
    this.pendingEvents.push({ type: 'shockwave', x: prop.x, z: prop.z, color: '#ff8e24', radius: blastRadius });

    let chainKills = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - prop.x, e.z - prop.z) <= blastRadius) {
        this.damageEnemy(e, 290, true, false, undefined, undefined, undefined, 'barrel');
        if (e.dead) {
          chainKills += 1;
          if (byFriendlyFire) {
            this.friendlyFireKills += 1;
            if (attackerEnemyId !== undefined && e.id !== attackerEnemyId) {
              this.pendingEvents.push({
                type: 'truck_friendly_fire',
                enemyId: attackerEnemyId,
                victimRole: e.role,
                playerX: this.playerX,
              });
            }
          }
        }
      }
    }

    // 橙核在 Boss 附近引爆：重创 Boss 并在轨道炮蓄力窗口主动打断蓄力！
    let hitBoss = false;
    if (
      this.boss?.encounterId === 'elite_1_1_twin_shield' &&
      Math.hypot(this.boss.x - prop.x, this.boss.z - prop.z) <= blastRadius
    ) {
      hitBoss = true;
      this.boss.stunTimer = 1.25;
      this.boss.hp = Math.max(1, this.boss.hp - this.boss.maxHp * 0.07);
      this.pendingEvents.push({ type: 'boss_stunned', x: this.boss.x, z: this.boss.z });
    }
    // OMNI Ω 第四阶段奇点过载锚引爆：仅当本轮安全侧锚点被主动在安全侧击爆时触发瘫痪、8% 直伤（永不回血）与 1.85x 核心破防！
    if (omegaAnchorValid && this.boss?.omniOmega) {
      hitBoss = true;
      const b = this.boss;
      const om = b.omniOmega!;
      const prevHp = om.hp;
      const floor = Math.min(prevHp, 1);
      const blastDmg = Math.round(om.maxHp * 0.08);
      om.hp = Math.max(floor, prevHp - blastDmg);
      const actualBlastDmg = Math.max(0, prevHp - om.hp);
      b.hp = om.hp;
      b.stunTimer = 2.4;
      b.attackTimer = 1.65;
      om.judgment = null;
      om.anchorLane = null;
      om.exposedTimer = Math.max(om.exposedTimer, 2.6);
      om.exposedMult = Math.max(om.exposedMult, 1.85);
      om.exposedReason = 'anchor_stun';
      om.breakWindowId += 1;
      om.anchorsBroken += 1;
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.07);
      this.shakeTrauma = 1.0;
      this.clearPendingBossTacticCallouts();
      this.pendingEvents.push({ type: 'boss_stunned', x: b.x, z: b.z });
      this.pendingEvents.push({ type: 'shockwave', x: b.x, z: b.z, color: '#ffca2c', radius: 9.5 });
      this.addCallout(
        b.x,
        2.6,
        b.z,
        actualBlastDmg > 0 ? `奇点锚爆破 · 瘫痪破防 -${Math.round(actualBlastDmg)}!` : '奇点锚爆破 · 瘫痪破防!',
        'gold',
        'boss_major',
      );
    }
    if (
      this.isRoute &&
      this.boss &&
      this.boss.active &&
      (this.boss.phase === 1 || this.boss.phase === 2 || this.boss.phase === 3) &&
      Math.hypot(this.boss.x - prop.x, this.boss.z - prop.z) <= blastRadius + 4.5
    ) {
      hitBoss = true;
      const b = this.boss;
      const dmg = Math.round(b.maxHp * 0.055);
      if (b.phase === 2) {
        if (prop.x < 0 && !b.capLeftBroken) this.damageBossCapacitor('left', b.capLeftMaxHp * 0.35);
        else if (prop.x >= 0 && !b.capRightBroken) this.damageBossCapacitor('right', b.capRightMaxHp * 0.35);
      }
      const interruptedRail = b.phase === 3 && b.railTelegraphLane !== null;
      this.applyBossDamage(dmg, true);
      if (b.phase === 1 || b.phase === 2 || b.phase === 3) {
        b.stunTimer = interruptedRail ? 1.5 : 1.25;
        if (interruptedRail) {
          b.railInterrupts += 1;
          this.bossRailInterrupts += 1;
          if (triggerSource === 'turret') this.bossRailTurretInterrupts += 1;
          b.railTelegraphLane = null;
          b.railTelegraphProgress = 0;
        }
      }
      this.clearPendingBossTacticCallouts();
      this.pendingEvents.push({ type: 'boss_stunned', x: b.x, z: b.z });
      this.addCallout(
        b.x,
        2.5,
        b.z,
        interruptedRail ? `主动打断轨道炮! -${dmg}` : `橙核过载重创 -${dmg}!`,
        'gold',
        'boss_major',
      );
    }

    let chainedBarrels = 0;
    for (const other of this.props) {
      if (!other.destroyed && other.id !== prop.id && other.kind === 'fuel_barrel' && other.omegaAnchorCycle === undefined) {
        if (Math.hypot(other.x - prop.x, other.z - prop.z) <= blastRadius) {
          chainedBarrels += 1;
          this.triggerBarrelExplosion(other, byFriendlyFire, triggerSource, true, shotOriginX, attackerEnemyId, true);
        }
      }
    }
    // 命中 Boss 或链式殉爆时合并同一爆炸事件反馈，避免两条黄色核爆浮字叠压（P1-19）
    if (!hitBoss && !suppressGenericCallout) {
      this.addCallout(
        prop.x,
        1.8,
        prop.z,
        byFriendlyFire
          ? 'AI 内讧！货车撞爆橙核!'
          : chainedBarrels > 0
            ? '链式殉爆 · 越权充能!'
            : chainKills >= 2
              ? `核爆清屏 ×${chainKills}!`
              : '高能核爆!',
        'gold',
      );
    }
  }

  private damageBossCapacitor(
    side: 'left' | 'right',
    dmg: number,
    projKind?: M1Projectile['kind'],
    projSource?: M1ProjectileSource,
  ): void {
    const b = this.boss;
    if (!b || !b.active || b.phase !== 2) return;
    const bastionTurretBonus =
      this.duoSynergy?.id === 'bastion_lock' && projSource === 'turret'
        ? 1 + M1_BUILD_STATS.bastion_lock.turretCapDamageBonusPct / 100
        : 1.0;
    const isTitanHeavy = this.duoSynergy?.id === 'titan_breaker' && (projKind === 'flak' || projKind === 'mech');
    // 泰坦碎核对重炮/霰弹提供独立 +40%（替代基础破核护盾 +25%，与文案严格一致，无隐性二次叠乘）
    const buildCapBonus = isTitanHeavy
      ? 1 + M1_BUILD_STATS.titan_breaker.bossCapDamageBonusPct / 100
      : this.synergyBuild === 'aegis_overdrive'
        ? 1 + M1_BUILD_STATS.aegis_overdrive.bossCapDamageBonusPct / 100
        : this.synergyBuild === 'chain_overload'
          ? 1 + M1_BUILD_STATS.chain_overload.bossCapDamageBonusPct / 100
          : 1.0;
    const rejectBonus = this.bribeRejected ? 1.25 : 1.0;
    if (!(side === 'left' ? b.capLeftBroken : b.capRightBroken)) this.countRelic('welder_gloves');
    const finalDmg =
      dmg *
      buildCapBonus *
      bastionTurretBonus *
      rejectBonus *
      this.partMultiplier(side === 'left' ? -2.2 : 2.2) *
      this.weakpointBonus;
    const capX = side === 'left' ? -2.2 : 2.2;

    if (side === 'left' && !b.capLeftBroken) {
      b.capLeftHp = Math.max(0, b.capLeftHp - finalDmg);
      b.capLeftHitFlash = 1.0;
      if (b.capLeftHp <= 0) {
        b.capLeftBroken = true;
        this.recycleArmor();
        this.hitstopTimer = 0.095;
        this.shakeTrauma = 1.0;
        this.pendingEvents.push({ type: 'barrel_exploded', x: capX, z: b.z + 0.6, radius: 7.5 });
        this.pendingEvents.push({ type: 'boss_part_broken', x: capX, z: b.z + 0.6, part: 'left_cap' });
        this.addOvercontrolCharge(22);
        this.clearPendingBossTacticCallouts();
        this.addCallout(capX, 2.6, b.z + 1.0, '左散热电容轰毁!', 'gold', 'boss_major');
        b.hp = Math.max(Math.round(b.maxHp * 0.35), b.hp - Math.round(b.maxHp * 0.14));
        if (b.capRightBroken) {
          this.triggerBossToPhase3();
        } else {
          this.pendingEvents.push({ type: 'voice', lineId: 'eng_cap_broken' });
        }
      }
    } else if (side === 'right' && !b.capRightBroken) {
      b.capRightHp = Math.max(0, b.capRightHp - finalDmg);
      b.capRightHitFlash = 1.0;
      if (b.capRightHp <= 0) {
        b.capRightBroken = true;
        this.recycleArmor();
        this.hitstopTimer = 0.095;
        this.shakeTrauma = 1.0;
        this.pendingEvents.push({ type: 'barrel_exploded', x: capX, z: b.z + 0.6, radius: 7.5 });
        this.pendingEvents.push({ type: 'boss_part_broken', x: capX, z: b.z + 0.6, part: 'right_cap' });
        this.addOvercontrolCharge(22);
        this.clearPendingBossTacticCallouts();
        this.addCallout(capX, 2.6, b.z + 1.0, '右散热电容轰毁!', 'gold', 'boss_major');
        b.hp = Math.max(Math.round(b.maxHp * 0.35), b.hp - Math.round(b.maxHp * 0.14));
        if (b.capLeftBroken) {
          this.triggerBossToPhase3();
        } else {
          this.pendingEvents.push({ type: 'voice', lineId: 'eng_cap_broken' });
        }
      }
    }
  }

  private applyBossDamage(dmg: number, isBreakCrit: boolean, projKind?: M1Projectile['kind']): void {
    const b = this.boss;
    if (
      !b ||
      !b.active ||
      b.phase === 'entering' ||
      b.phase === 'to_phase2' ||
      b.phase === 'to_phase3' ||
      b.phase === 'liberating'
    ) {
      return;
    }

    const rejectBonus = this.bribeRejected ? 1.25 : 1.0;
    const isTitanHeavy = this.duoSynergy?.id === 'titan_breaker' && (projKind === 'flak' || projKind === 'mech');
    const buildCoreBonus = isTitanHeavy
      ? 1 + M1_BUILD_STATS.titan_breaker.bossCoreDamageBonusPct / 100
      : this.synergyBuild === 'aegis_overdrive'
        ? 1 + M1_BUILD_STATS.aegis_overdrive.bossCoreDamageBonusPct / 100
        : 1.0;
    b.hp -= dmg * buildCoreBonus * rejectBonus * (isBreakCrit ? this.weakpointBonus : 1);
    b.hitFlash = isBreakCrit ? 1.0 : 0.65;
    if (dmg > 0) this.addOvercontrolCharge(isBreakCrit ? 0.18 : 0.08);

    if (b.phase === 1 && b.hp <= b.maxHp * 0.66) {
      this.triggerBossToPhase2();
      return;
    }

    if (b.phase === 2) {
      if (b.capLeftBroken && b.capRightBroken) {
        if (b.hp <= b.maxHp * 0.34) this.triggerBossToPhase3();
      } else {
        b.hp = Math.max(Math.round(b.maxHp * 0.35), b.hp);
      }
      return;
    }

    if (b.phase === 3 && b.hp <= 0) {
      this.triggerBossLiberation();
    }
  }

  /**
   * 全 9 类特殊机制怪防提前蒸发锁血与破招易伤判定：
   * - 显式区分伤害来源：仅高爆橙核（barrel）、货车撞击（truck_ram）、急停清场（estop）、战友接力（relay）与大坝电容柱 EMP（pylon_emp）可穿透机制锁血；
   * - 普通弹道、导弹溅射、链闪弹射、击杀爆裂与炮台/无人机范围伤害统一遵守阶段锁血保底（且仅约束向下扣血，绝不反向回血）；
   * - 锁血范围按实际出生点、移速与蓄力耗时校准，确保机制 100% 触发并在触发后开放 1.8s–2.8s 的 1.55x 易伤反打窗口。
   */
  private evaluateMechanicArmor(
    enemy: M1Enemy,
    projKind?: M1Projectile['kind'],
    damageSource: EnemyDamageSource = 'projectile',
  ): { mult: number; hpFloor?: number } {
    const bypassesMechanicArmor =
      damageSource === 'barrel' ||
      damageSource === 'truck_ram' ||
      damageSource === 'estop' ||
      damageSource === 'relay' ||
      damageSource === 'pylon_emp';
    if (bypassesMechanicArmor) return { mult: 1 };
    const isHeavy = projKind === 'flak' || projKind === 'mech' || projKind === 'missile' || projKind === 'wave';
    switch (enemy.role) {
      case 'cargo_truck':
        if (enemy.truckState !== 'charging') {
          const r = MECHANIC_COUNTER_RULES.cargo_truck;
          return { mult: isHeavy ? r.preHeavyMult : r.preLightMult, hpFloor: Math.ceil(enemy.maxHp * r.hpFloorRatio) };
        }
        return { mult: 1 };
      case 'healer_bot':
        if (!enemy.mechanicTriggered && enemy.z <= -10) {
          const hasNearbyAlly = this.enemies.some(
            (a) => !a.dead && a.id !== enemy.id && Math.hypot(a.x - enemy.x, a.z - enemy.z) <= 16,
          );
          if (hasNearbyAlly) {
            const r = MECHANIC_COUNTER_RULES.healer_bot;
            return {
              mult: isHeavy || damageSource === 'chain' ? r.preHeavyMult : r.preLightMult,
              hpFloor: Math.max(1, Math.ceil(enemy.maxHp * r.hpFloorRatio)),
            };
          }
        }
        return { mult: 1 };
      case 'volt_leech':
        if (!enemy.mechanicTriggered && enemy.z <= -6) {
          const r = MECHANIC_COUNTER_RULES.volt_leech;
          return {
            mult: isHeavy || damageSource === 'chain' ? r.preHeavyMult : r.preLightMult,
            hpFloor: Math.max(1, Math.ceil(enemy.maxHp * r.hpFloorRatio)),
          };
        }
        return { mult: 1 };
      case 'sniper_drone':
        if (!enemy.mechanicTriggered && enemy.z <= -6) {
          const r = MECHANIC_COUNTER_RULES.sniper_drone;
          return { mult: isHeavy ? r.preHeavyMult : r.preLightMult, hpFloor: Math.max(1, Math.ceil(enemy.maxHp * r.hpFloorRatio)) };
        }
        return { mult: 1 };
      case 'crane_builder':
        if (!enemy.craneDropped && enemy.z <= -6) {
          const r = MECHANIC_COUNTER_RULES.crane_builder;
          return { mult: isHeavy ? r.preHeavyMult : r.preLightMult, hpFloor: Math.max(1, Math.ceil(enemy.maxHp * r.hpFloorRatio)) };
        }
        return { mult: 1 };
      case 'capacitor_warden':
        // 大坝 2-3 存在 z=-23 出生点，1.45s 脉冲蓄能需推进约 18m，保护至 z<=-3.5 可覆盖完整首轮放电
        if (!enemy.mechanicTriggered && enemy.z <= -3.5) {
          const r = MECHANIC_COUNTER_RULES.capacitor_warden;
          return { mult: isHeavy ? r.preHeavyMult : r.preLightMult, hpFloor: Math.max(1, Math.ceil(enemy.maxHp * r.hpFloorRatio)) };
        }
        return { mult: 1 };
      case 'audit_turret_drone':
        if (!enemy.mechanicTriggered && enemy.z <= -6) {
          const r = MECHANIC_COUNTER_RULES.audit_turret_drone;
          return { mult: isHeavy ? r.preHeavyMult : r.preLightMult, hpFloor: Math.max(1, Math.ceil(enemy.maxHp * r.hpFloorRatio)) };
        }
        return { mult: 1 };
      case 'patch_drone':
        if (!enemy.scanned && enemy.z <= -6) {
          const r = MECHANIC_COUNTER_RULES.patch_drone;
          return { mult: isHeavy ? r.preHeavyMult : r.preLightMult, hpFloor: Math.max(1, Math.ceil(enemy.maxHp * r.hpFloorRatio)) };
        }
        return { mult: 1 };
      case 'prism_weaver':
        if (!enemy.isHoloDecoy && enemy.pairedWeaverId != null && enemy.z <= -6) {
          const echoAlive = this.enemies.some((e) => !e.dead && e.id === enemy.pairedWeaverId);
          if (echoAlive) {
            const r = MECHANIC_COUNTER_RULES.prism_weaver;
            return { mult: r.preLightMult, hpFloor: Math.max(1, Math.ceil(enemy.maxHp * r.hpFloorRatio)) };
          }
        }
        return { mult: 1 };
      default:
        return { mult: 1 };
    }
  }

  private isPinnedAtMechanicFloor(enemy: M1Enemy): boolean {
    const { hpFloor } = this.evaluateMechanicArmor(enemy, 'missile', 'projectile');
    return hpFloor !== undefined && enemy.hp <= hpFloor + 0.5;
  }

  /** 每个目标独立计算装甲、幕别协议和易伤。弹射只传递基础伤害，不复制首击的弹道效果或直击必杀。 */
  private damageAgainstEnemy(
    enemy: M1Enemy,
    amount: number,
    projKind?: M1Projectile['kind'],
    projectile?: M1Projectile,
    damageSource: EnemyDamageSource = 'projectile',
  ): { amount: number; exposed: boolean; hpFloor?: number } {
    const mechArmor = this.evaluateMechanicArmor(enemy, projKind, damageSource);
    // 主动越权爆发期（上滑开启 4.2s）：玩家主武与爆发冲击波直接穿透常规机制怪前置减伤与锁血，让爆发收割有明确破甲价值
    const burstShredsMechanic =
      this.overcontrolBurstTimer > 0 && (projectile?.source === 'player' || damageSource === 'support_aoe');
    const effectiveArmorMult = burstShredsMechanic ? Math.max(1.15, mechArmor.mult) : mechArmor.mult;
    amount *= effectiveArmorMult;
    if (this.stage.actId === 'act2') {
      if (enemy.role === 'capacitor_warden') {
        // 迎面装甲挡住同侧普通射击，绕侧、穿甲弹和范围放电可避开装甲。
        if (
          projectile &&
          (projKind === 'cyan' || projKind === 'gold') &&
          laneOf(projectile.originX ?? projectile.x) === laneOf(enemy.x)
        )
          amount *= 0.28;
        if (this.coreBuild === 'heavy_mech_flak') amount *= 1 + DAM_PROTOCOL.flakWardenPct / 100;
      }
      if (this.coreBuild === 'missile_turrets' && (enemy.role === 'volt_leech' || enemy.role === 'capacitor_warden'))
        amount *= 1 + DAM_PROTOCOL.missileBonusPct / 100;
    } else if (this.stage.actId === 'act3') {
      if (
        this.coreBuild === 'courier_afterimage' &&
        projectile?.isCrescent &&
        (enemy.role === 'audit_turret_drone' || (enemy.role === 'prism_weaver' && !enemy.isHoloDecoy))
      )
        amount *= 1 + TEMPLE_PROTOCOL.crescentBonusPct / 100;
      // 全息分身非破幻普通火力减伤至 0.55x，声波/破幻模组/新月刃/滑步盾期打出 2.2x 破幻暴击（v2.7.0 方案 B）
      if (enemy.isHoloDecoy && damageSource === 'projectile') {
        const isPhaseBreaker =
          projectile?.weaponId === 'sonic_cannon' ||
          Boolean(projectile?.modules?.includes('sonic_reveal_mod')) ||
          Boolean(projectile?.isCrescent) ||
          this.dashShieldTimer > 0;
        amount *= isPhaseBreaker ? 2.2 : 0.55;
      }
      // 仅追踪导弹直击享受秒破幻影（严禁链闪弹射继承直击必杀，P1-05）
      if (
        this.coreBuild === 'missile_turrets' &&
        damageSource === 'projectile' &&
        projKind === 'missile' &&
        enemy.isHoloDecoy
      )
        amount = Math.max(amount, enemy.hp);
      if (this.synergyBuild === 'chain_overload' && (enemy.role === 'prism_weaver' || enemy.isDecoy))
        amount *= 1 + TEMPLE_PROTOCOL.chainBonusPct / 100;
    }
    const exposed = (enemy.mechanicExposedTimer ?? 0) > 0;
    if (exposed) amount *= getMechanicExposedMultiplier(enemy.role);
    if (enemy.vulnerability) amount *= this.relicLevels.vinyl_pick === 2 ? 1.35 : 1.22;
    return { amount, exposed, hpFloor: burstShredsMechanic ? undefined : mechArmor.hpFloor };
  }

  /** 链闪等二次弹射目标的分幕物种护甲评估（严格只读，不触发破盾/破幻状态变更或直击必杀，R2-P1-04） */
  private evaluateSecondarySpeciesMult(
    target: M1Enemy,
    fromEnemy: M1Enemy,
    sourceProj?: M1Projectile,
  ): number {
    const probe: M1Projectile = {
      id: -1,
      x: target.x,
      y: 1.0,
      z: target.z,
      vx: 0,
      vz: 0,
      damage: 0,
      life: 0,
      kind: 'cyan',
      source: sourceProj?.source ?? 'player',
      originX: fromEnemy.x,
      weaponId: sourceProj?.weaponId,
      modules: sourceProj?.modules,
      pierceLeft: 0,
    };
    return evaluateActSpeciesHit(target, probe, this.playerX, this.dashShieldTimer > 0, true).multiplier;
  }

  private damageEnemy(
    enemy: M1Enemy,
    baseDamage: number,
    isCrit: boolean,
    allowChain: boolean,
    projKind?: M1Projectile['kind'],
    projectile?: M1Projectile,
    visualKindOverride?: ProjectileVisualKind,
    damageSource: EnemyDamageSource = 'projectile',
  ): void {
    if (enemy.dead) return;
    const hit = this.damageAgainstEnemy(enemy, baseDamage, projKind, projectile, damageSource);
    const amount = hit.amount;
    if (
      this.stage.actId === 'act3' &&
      this.coreBuild === 'courier_afterimage' &&
      projectile?.isCrescent &&
      enemy.role === 'audit_turret_drone'
    )
      this.dashCooldown = Math.max(0, this.dashCooldown - TEMPLE_PROTOCOL.dashRefundSec);
    if (projKind === 'wave' && this.relicLevels.vinyl_pick) {
      enemy.vulnerability = 1.8;
      this.countRelic('vinyl_pick');
    }
    if (projectile?.weaponId === 'sonic_cannon' && (enemy.charging || enemy.isDecoy)) {
      enemy.z -= 3;
      enemy.stunTimer = 0.55;
    }
    const prevHp = enemy.hp;
    const effectiveFloor = hit.hpFloor !== undefined ? Math.min(prevHp, hit.hpFloor) : undefined;
    const nextHp = prevHp - amount;
    const clampedByMechanic = effectiveFloor !== undefined && nextHp < effectiveFloor;
    enemy.hp = clampedByMechanic ? effectiveFloor : Math.max(0, nextHp);
    const actualDamage = Math.max(0, prevHp - enemy.hp);
    if (actualDamage > 0) {
      this.addOvercontrolCharge(isCrit || hit.exposed ? 0.16 : 0.07);
    }
    enemy.hitFlash = clampedByMechanic ? 0.5 : 1.0;
    this.pendingEvents.push({
      type: 'hit_enemy',
      enemyId: enemy.id,
      x: enemy.x,
      z: enemy.z,
      damage: actualDamage,
      crit: isCrit || hit.exposed,
      shielded: clampedByMechanic || (enemy.role === 'cargo_truck' && enemy.truckState !== 'charging'),
      visualKind: projectile?.visualKind ?? visualKindOverride,
    });

    // 线圈的固有链闪跟随发射时的武器。换装后的主武器、滑步和残影只继承已选择的协同。
    const nativeHops = projectile?.weaponId === 'arc_coil' || projectile?.modules?.includes('arc_chain_mod') ? PLAYABLE_SQUAD_MAP.electricians.chainLightningHops : 0;
    const chainTargets =
      this.stage.actId === 'act2' && this.synergyBuild === 'chain_overload'
        ? DAM_PROTOCOL.chainHops
        : this.duoSynergy?.id === 'thunder_swarm' && projKind === 'missile'
        ? 3
        : this.duoSynergy?.id === 'arc_blink' && projKind === 'wave'
        ? 2
        : this.duoSynergy?.id === 'slag_arc' && (projKind === 'flak' || projKind === 'mech')
        ? 2
        : this.synergyBuild === 'chain_overload'
        ? 2
        : projectile?.weaponId === 'overload_gatling'
        ? 1
        : 0;
    // 每跳链闪统一从原始弹道基础伤害的 68% 起算，按各次目标独立结算装甲、协议与易伤（P1-05）
    const jumpDamage = (projectile?.damage ?? baseDamage) * 0.68;
    if (allowChain && nativeHops) {
      // 从上一跳出发找最近的未命中目标，等距离时沿用出生顺序。
      const seen = new Set([enemy.id]);
      let source = enemy;
      const hops = Math.max(nativeHops, chainTargets) + (this.relicLevels.copper_fuse ?? 0);
      for (let i = 0; i < hops; i++) {
        let next: M1Enemy | undefined;
        let distance = 6.4;
        for (const target of this.enemies) {
          if (target.dead || seen.has(target.id)) continue;
          const d = Math.hypot(source.x - target.x, source.z - target.z);
          if (d < distance) {
            next = target;
            distance = d;
          }
        }
        if (!next) break;
        if (i >= Math.max(nativeHops, chainTargets)) this.countRelic('copper_fuse');
        this.pendingEvents.push({
          type: 'chain_arc',
          x1: source.x,
          z1: source.z,
          x2: next.x,
          z2: next.z,
          source: 'weapon_chain',
        });
        const chainSpeciesMult = this.evaluateSecondarySpeciesMult(next, source, projectile);
        this.damageEnemy(next, jumpDamage * chainSpeciesMult, true, false, undefined, undefined, undefined, 'chain');
        seen.add(next.id);
        source = next;
      }
    } else if (allowChain && chainTargets > 0) {
      let jumped = 0;
      for (const other of this.enemies) {
        if (jumped >= chainTargets + (this.relicLevels.copper_fuse ?? 0)) break;
        if (other.dead || other.id === enemy.id) continue;
        if (Math.hypot(other.x - enemy.x, other.z - enemy.z) < 6.4) {
          if (jumped >= chainTargets) this.countRelic('copper_fuse');
          const chainSpeciesMult = this.evaluateSecondarySpeciesMult(other, enemy, projectile);
          const chainHit = this.damageAgainstEnemy(other, jumpDamage * chainSpeciesMult, undefined, undefined, 'chain');
          const prevOtherHp = other.hp;
          const effectiveChainFloor =
            chainHit.hpFloor !== undefined ? Math.min(prevOtherHp, chainHit.hpFloor) : undefined;
          const nextOtherHp = prevOtherHp - chainHit.amount;
          const clampedChain = effectiveChainFloor !== undefined && nextOtherHp < effectiveChainFloor;
          other.hp = clampedChain ? effectiveChainFloor : Math.max(0, nextOtherHp);
          other.hitFlash = clampedChain ? 0.5 : 1.0;
          this.pendingEvents.push({
            type: 'chain_arc',
            x1: enemy.x,
            z1: enemy.z,
            x2: other.x,
            z2: other.z,
            source: 'weapon_chain',
          });
          if (other.hp <= 0) this.killEnemy(other, projectile?.source, projectile ? (projectile.originX ?? projectile.x) : undefined);
          jumped += 1;
        }
      }
    }

    if (enemy.hp <= 0) this.killEnemy(enemy, projectile?.source, projectile ? (projectile.originX ?? projectile.x) : undefined);
  }

  /** 固定比例回充复用电容柱的满电放电逻辑，保险丝的射击增幅只作用于弹道。 */
  private rechargePylons(fraction: number): boolean {
    let charged = false;
    for (const p of this.props) {
      if (p.kind !== 'surge_pylon' || p.destroyed || p.hp <= 0) continue;
      this.arena.charge(p, fraction * p.maxHp, this.enemies, this.boss, this.relicLevels.copper_fuse ?? 0, true);
      charged = true;
    }
    return charged;
  }

  private fireCounterMissile(damage: number) {
    this.projectiles.push({
      id: this.nextId++,
      x: this.playerX,
      originX: this.playerX,
      y: 1.25,
      z: PLAYER_Z - 0.8,
      vx: 0,
      vz: -42,
      damage: damage * this.getDebugDamageMultiplier(),
      kind: 'missile',
      visualKind: 'micro_missile',
      source: 'auto',
      pierceLeft: 8,
      life: 1.3,
      maxLife: 1.3,
    });
    this.pendingEvents.push({
      type: 'fire',
      x: this.playerX,
      weaponId: 'micro_missiles',
      isBurst: true,
      visualKind: 'micro_missile',
    });
  }

  private killEnemy(enemy: M1Enemy, source?: M1ProjectileSource, shotOriginX?: number): void {
    if (enemy.dead) return;
    enemy.dead = true;
    // 棱镜织网者全息幻影被击碎时，解除真身折射护盾并打开 2.8s 易伤窗口
    if (enemy.role === 'prism_weaver' && enemy.isHoloDecoy && enemy.pairedWeaverId != null) {
      const real = this.enemies.find((e) => !e.dead && e.id === enemy.pairedWeaverId);
      if (real) {
        real.mechanicTriggered = true;
        real.mechanicExposedTimer = MECHANIC_COUNTER_RULES.prism_weaver.exposedSec;
        this.pendingEvents.push({ type: 'shockwave', x: real.x, z: real.z, color: '#ff52b8', radius: 2.8 });
        this.addCallout(real.x, 2.0, real.z, '幻影破除·真身易伤!', 'cyan');
      }
    }
    if (source === 'turret') {
      this.turretKills++;
      if (this.coreBuild === 'missile_turrets') {
        const nearest = this.gates.filter((g) => !g.consumed && g.kind === 'add' && g.z < PLAYER_Z &&
          g.revealState !== 'disguised' && laneOf(g.x) === laneOf(enemy.x) && !g.overclocked && g.tutorial !== 'blue')
          .sort((a, b) => Math.abs(a.z - enemy.z) - Math.abs(b.z - enemy.z))[0];
        if (nearest) {
          nearest.chargeAccum += nearest.chargeStepHp * 0.5;
          this.resolveGateCharge(nearest, nearest.x, true);
        }
      }
    }
    if (enemy.role === 'shieldbot') this.recycleArmor();
    // 先标记死亡，防止电容柱放电和盾机链爆再次击破同一目标。
    if (enemy.role === 'volt_leech' && this.rechargePylons(0.25)) {
      this.addCallout(enemy.x, 2, enemy.z, '跳蛛回充电容柱！', 'cyan');
    } else if (enemy.species === 'hydro_skimmer' && source !== undefined && this.rechargePylons(0.12)) {
      // 仅在玩家/炮台主动击破水电巡游艇时回充电容柱，避免 EMP 范围放电触发二次连锁爆柱
      this.pendingEvents.push({
        type: 'chain_arc',
        x1: enemy.x,
        z1: enemy.z,
        x2: enemy.x,
        z2: enemy.z - 2.5,
        source: 'enemy_effect',
      });
    } else if (enemy.role === 'capacitor_warden') {
      this.shock(enemy.x, enemy.z, 4.8, 180);
      this.addCallout(enemy.x, 2, enemy.z, '蓄能过载链爆！', 'gold');
    } else if (enemy.role === 'prism_weaver' && !enemy.isHoloDecoy) {
      const echo = this.enemies.find((e) => e.id === enemy.pairedWeaverId && !e.dead);
      if (echo) {
        echo.dead = true;
        this.pendingEvents.push({ type: 'shockwave', x: echo.x, z: echo.z, radius: 2.5, color: '#ffcf55' });
      }
      this.dashCooldown = Math.max(0, this.dashCooldown - 0.35);
      this.addCallout(enemy.x, 2, enemy.z, '棱镜击破·残影消散！', 'gold');
    } else if (enemy.role === 'audit_turret_drone' && enemy.auditTargetLane != null) {
      this.fireCounterMissile(260);
      this.addCallout(enemy.x, 2, enemy.z, '审计过载·反击弹！', 'gold');
    }
    this.kills += 1;
    this.addOvercontrolCharge(enemy.role === 'drone' ? 1.2 : 3.5);
    this.combo += 1;
    this.comboTimer = 2.6;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    this.pendingEvents.push({
      type: 'kill_enemy',
      x: enemy.x,
      z: enemy.z,
      kind: enemy.kind,
      enemyId: enemy.id,
      role: enemy.role,
      isHoloDecoy: enemy.isHoloDecoy,
      pairedWeaverId: enemy.pairedWeaverId,
      killSource: source,
      playerX: this.playerX,
      ...(shotOriginX !== undefined ? { shotOriginX } : {}),
    });

    // 遗物「拒绝 100% 优雅搪瓷缸」：击杀累积自动召回离线复工队员！
    const mugLv = this.relicLevels.anti100_mug ?? 0;
    if (mugLv > 0) {
      const threshold = mugLv >= 2 ? 11 : 16;
      const cap = mugLv >= 2 ? 6 : 4;
      if (this.mugRecallsCount < cap) {
        this.mugKillProgress += 1;
        if (this.mugKillProgress >= threshold) {
          this.mugKillProgress -= threshold;
          this.mugRecallsCount += 1;
          this.relicTriggers.anti100_mug = (this.relicTriggers.anti100_mug ?? 0) + 1;
          this.reinforce(1, 'anti100_mug');
          this.syncMechPromotion();
          this.addCallout(this.playerX, 2.05, PLAYER_Z - 0.5, '搪瓷缸召回 +1 兵!', 'gold');
        }
      }
    }

    // 重工炽橙霰弹流：击杀爆裂熔岩火球溅射近邻（统一经 damageEnemy 遵守机制锁血，P1-03）
    if (this.coreBuild === 'heavy_mech_flak') {
      this.pendingEvents.push({ type: 'shockwave', x: enemy.x, z: enemy.z, color: '#ff8a24', radius: 2.5 });
      for (const other of this.enemies) {
        if (!other.dead && Math.hypot(other.x - enemy.x, other.z - enemy.z) < 2.5) {
          this.damageEnemy(other, 14, false, false, undefined, undefined, undefined, 'kill_burst');
        }
      }
    }

    if (enemy.role === 'shieldbot') {
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.48);
      this.pendingEvents.push({ type: 'shockwave', x: enemy.x, z: enemy.z, color: '#ff344c', radius: 3.8 });
      this.addCallout(enemy.x, 1.9, enemy.z, `${getActSpeciesDisplayName(enemy.species, enemy.role)}击破!`, 'cyan');
    } else if (enemy.role === 'sniper_drone') {
      this.addCallout(enemy.x, 2.2, enemy.z, '401 高空狙击坠毁!', 'cyan');
    } else if (enemy.role === 'crane_builder') {
      this.addCallout(enemy.x, 2.3, enemy.z, '408 吊机失控停机!', 'gold');
    } else if (enemy.role === 'healer_bot') {
      this.addCallout(enemy.x, 1.9, enemy.z, '200 维修机断联!', 'cyan');
    } else if (enemy.role === 'cargo_truck') {
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.045);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.55);
      this.pendingEvents.push({ type: 'barrel_exploded', x: enemy.x, z: enemy.z, radius: 5.5 });
      this.addCallout(enemy.x, 2.0, enemy.z, '503 无人货车拦截!', 'gold');
      if (!this.truckRelicDropped) {
        this.truckRelicDropped = true;
        this.grantRelic('截停 503 无人货车 · 缴获', enemy.x, enemy.z);
      }
    }
  }

  private reinforce(amount: number, source: string) {
    if (this.status === 'defeat' || this.status === 'victory') return;
    const troopsGained = Math.min(99 - this.troopCount, amount);
    if (troopsGained <= 0) return;
    this.troopCount += troopsGained;
    this.peakTroops = Math.max(this.peakTroops, this.troopCount);
    this.damage.recordReinforcement({ tick: this.tick, elapsedSec: this.elapsed, source, troopsGained });
    this.summary = this.damage.summarize(this.elapsed);
  }

  private defeatFromRole(role: DamageSourceRole, fallback: M1DefeatCause): M1DefeatCause {
    if (role.startsWith('elite_')) return 'elite_attack';
    switch (role) {
      case 'arc_conduit':
      case 'boss_ball_lightning':
      case 'boss_storm_strike':
      case 'mirage_gate':
      case 'boss_omni_ring':
      case 'laser_wall':
      case 'red_gate':
      case 'container_block':
      case 'boss_railgun':
      case 'sniper_drone':
      case 'cargo_truck':
        return role;
      default:
        return fallback;
    }
  }

  private grantProtection(kind: ProtectionKind, duration: number): void {
    this.protectionKind = kind;
    this.protectionDuration = this.invulnTimer = duration;
  }

  private damageSquad(
    lost: number,
    x: number,
    z: number,
    cause: Exclude<M1DefeatCause, 'elite_attack'>,
    sourceEntityId?: number,
    role?: DamageSourceRole,
  ): void {
    if (this.boss?.masterSwitch?.active || this.boss?.metaPlaque?.active) return;
    if (this.debugGodMode && !this.debugBypassGodMode) return;
    // 在入口第一时间统一结算高压协议伤害倍率，确保致死保护（急停）、战损记录、实际扣兵与重伤反馈完全一致
    const effectiveLost =
      this.combatIntensity === 'overclock' && lost > 0
        ? Math.max(lost + 1, Math.round(lost * this.intensityDef.damageMult))
        : lost;
    const before = this.troopCount;
    const mechsBefore = this.mechCount;
    const aegisBefore = this.aegisCharges;
    const resolvedRole: DamageSourceRole = role ?? (cause === 'enemy_swarm' ? 'drone' : cause);
    const emitFeedback = (preventedBy?: DefenseType, fxX = x, fxZ = z) => {
      const enemy = sourceEntityId === undefined ? undefined : this.enemies.find((e) => e.id === sourceEntityId);
      const speciesLabel = resolvedRole === 'drone' || resolvedRole === 'shieldbot'
        ? getActSpeciesDisplayName(enemy?.species ?? resolveActBaseSpecies(this.stage.actId, resolvedRole, this.stage.id), resolvedRole)
        : undefined;
      const omniBurstLane = this.boss?.omniOmega?.judgment?.lane ?? this.boss?.ringAttack?.lane ?? this.boss?.railBeamLane;
      const sourceX = resolvedRole === 'boss_omni_ring' && omniBurstLane != null
        ? getLaneHazardBounds(omniBurstLane).centerX
        : x;
      const feedback = buildCombatDamageFeedback({
        id: preventedBy ? this.nextBlockFeedbackId-- : this.nextId++,
        speciesLabel,
        direction: Math.sign(sourceX - this.playerX),
        tick: this.tick,
        sourceRole: resolvedRole,
        x: fxX,
        z: fxZ,
        troopsBefore: before,
        troopsAfter: this.troopCount,
        mechsBefore,
        mechsAfter: this.mechCount,
        ...(preventedBy === 'aegis' ? { aegisBefore, aegisAfter: this.aegisCharges } : {}),
        preventedBy,
      });
      this.latestDamageFeedback = feedback;
      this.pendingEvents.push({
        type: 'squad_damaged',
        x: fxX,
        z: fxZ,
        lost: feedback.actualLoss,
        shielded: preventedBy === 'aegis' || preventedBy === 'dash_shield' || preventedBy === 'parry',
        ...(sourceEntityId !== undefined ? { sourceEntityId } : {}),
        feedback,
      });
    };
    const record = (preventedBy?: DefenseType) => {
      this.damage.record({
        tick: this.tick,
        elapsedSec: this.elapsed,
        stageId: this.stage.id,
        encounterId: this.boss?.encounterId,
        inEncounter: !!this.boss?.active,
        sourceEntityId,
        sourceRole: resolvedRole,
        attackId: role ?? cause,
        requestedLoss: effectiveLost,
        actualLoss: Math.max(0, before - this.troopCount),
        troopsBefore: before,
        troopsAfter: this.troopCount,
        preventedBy,
      });
      this.summary = this.damage.summarize(this.elapsed);
    };
    if (this.invulnTimer > 0) {
      record('invuln');
      return;
    }
    if (this.dashShieldTimer > 0) {
      this.dashShieldTimer = 0;
      this.addOvercontrolCharge(7);
      if (!this.squad.hasMiniCrescent && this.coreBuild !== 'courier_afterimage' && this.synergyBuild !== 'aegis_overdrive') {
        record('dash_shield');
        emitFeedback('dash_shield', this.playerX, PLAYER_Z);
        this.addCallout(this.playerX, 1.9, PLAYER_Z - 0.3, '精密闪避！', 'cyan');
        return;
      }
      this.grantProtection('parry', 0.28);
      this.parryCount += 1;
      record('parry');
      emitFeedback('parry', this.playerX, PLAYER_Z);
      this.protocolWave(this.playerX, PLAYER_Z, '#42f0ff', 4.5);
      let counterFired = false;
      if (this.synergyBuild === 'aegis_overdrive') {
        const threat = role ?? cause;
        if (
          this.stage.actId === 'act2' &&
          (threat === 'boss_ball_lightning' ||
            threat === 'boss_storm_strike' ||
            threat === 'arc_conduit' ||
            threat === 'capacitor_warden')
        ) {
          this.fireCounterMissile(220);
          counterFired = true;
        }
        if (
          this.stage.actId === 'act3' &&
          (threat === 'audit_turret_drone' ||
            threat === 'boss_omni_ring' ||
            threat === 'laser_wall' ||
            threat === 'boss_beam')
        ) {
          this.fireCounterMissile(300);
          counterFired = true;
        }
      }
      if (this.duoSynergy?.id === 'mirror_parry') {
        this.dashCooldown = 0;
        this.spawnCrescentWave(this.playerX, 2.2, 10);
        this.addCallout(this.playerX, 2.0, PLAYER_Z - 0.3, '镜面弹反 · 暴击反劈!', 'cyan');
      } else if (this.duoSynergy?.id === 'titan_breaker') {
        this.fireMechSalvo();
        this.addCallout(this.playerX, 2.0, PLAYER_Z - 0.3, '泰坦弹反 · 免费重炮齐射!', 'mech');
      } else {
        if (this.coreBuild === 'courier_afterimage' || this.squad.hasMiniCrescent) {
          if (this.coreBuild === 'courier_afterimage') this.dashCooldown = 0;
          this.spawnCrescentWave(this.playerX, 1.6);
        } else if (!counterFired) this.fireCounterMissile(180);
        this.addCallout(this.playerX, 1.9, PLAYER_Z - 0.3, '精准弹反！', 'cyan');
      }
      return;
    }
    if (this.aegisCharges > 0) {
      this.aegisCharges -= 1;
      record('aegis');
      this.grantProtection('aegis', 0.44);
      emitFeedback('aegis', this.playerX, PLAYER_Z);
      if (this.coreBuild === 'heavy_mech_flak') {
        this.mechFireCooldown = 0;
        this.shock(this.playerX, PLAYER_Z, 5.2, 180, '#50e8ff');
      } else this.pendingEvents.push({ type: 'shockwave', x: this.playerX, z: PLAYER_Z, color: '#50e8ff', radius: 5.2 });
      if (this.duoSynergy?.id === 'bastion_lock') {
        this.launchMissileSalvo(4);
        this.addCallout(this.playerX, 1.95, PLAYER_Z - 0.3, '护盾矩阵反击 · 4 枚导弹齐射!', 'gold');
      } else {
        this.addCallout(this.playerX, 1.95, PLAYER_Z - 0.3, '离网护盾抵挡伤害!', 'cyan', 'squad');
      }
      return;
    }
    // 遗物「大红实体蘑菇急停按钮」：致命伤归零前自动拍下急停，保底 3 人 + 12m 清屏 + 1.2s 无敌！
    if (this.troopCount - effectiveLost <= 0 && this.estopCharges > 0) {
      this.estopCharges -= 1;
      this.relicTriggers.red_estop = (this.relicTriggers.red_estop ?? 0) + 1;
      if (before < 3) this.reinforce(3 - before, 'red_estop');
      else this.troopCount = 3;
      record('estop');
      this.grantProtection('estop', 1.2);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.065);
      this.shakeTrauma = 1.0;
      this.pendingEvents.push({ type: 'barrel_exploded', x: this.playerX, z: PLAYER_Z - 1.5, radius: 12.0 });
      this.pendingEvents.push({
        type: 'shockwave',
        x: this.playerX,
        z: PLAYER_Z - 1.5,
        color: '#ff344c',
        radius: 12.0,
      });
      for (const e of this.enemies) {
        if (!e.dead && Math.hypot(e.x - this.playerX, e.z - PLAYER_Z) <= 12.6) {
          // 实体急停 12 米震波真正破盾清屏全部非 Boss 敌群（含 0.6m 同帧推进余量确保帧末 12m 内 0 存活，P1-05）
          e.shieldActive = false;
          e.shieldHp = 0;
          this.damageEnemy(e, Math.max(280, e.hp + 9999), true, false, undefined, undefined, undefined, 'estop');
        }
      }
      this.syncMechPromotion();
      emitFeedback('estop', this.playerX, PLAYER_Z);
      this.addCallout(this.playerX, 2.2, PLAYER_Z - 0.5, '拍下实体急停按钮！保留 3 员清屏!', 'gold');
      return;
    }
    this.damageTakenCount += 1;
    if (this.boss?.active) this.bossHitsTaken += 1;
    this.troopCount = Math.max(0, this.troopCount - effectiveLost);
    record();
    this.grantProtection('hurt', 0.44);
    this.damageFlash = 1.0;
    this.hitstopTimer = Math.max(this.hitstopTimer, 0.032);
    this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.6);
    this.syncMechPromotion();
    emitFeedback(undefined, this.playerX, PLAYER_Z);
    if (effectiveLost >= 4 && this.troopCount > 0) {
      this.combatVoice('heavy_loss');
    }

    if (this.trainingDrill && this.troopCount <= 5) {
      this.troopCount = 12;
      this.syncMechPromotion();
      this.addCallout(this.playerX, 2.2, PLAYER_Z - 0.5, '演练保护 · 自动补员至 12 兵', 'gold');
    }

    if (this.troopCount <= 0) {
      this.defeatCause = this.defeatFromRole(this.summary.finalBlow!.sourceRole, cause);
      this.status = 'defeat';
      this.pendingCrateChoice = null;
      this.pendingEvents.push({ type: 'defeat' });
      this.combatVoice('player_defeat');
    }
  }

  /**
   * 固定 60Hz 逻辑步长驱动入口：
   * 1. 彻底解耦渲染刷新率与战斗规则，6/20/30/60/90/120Hz 下同时间戳输入、同种子得到一致的射速、门值与胜负结果；
   * 2. 区分普通低帧率卡顿（<= 0.35s 完整补步、零时间丢失）与后台恢复长停顿（> 0.35s 限幅单步、避免穿墙暴毙）；
   * 3. 完整保留动作方法（startRun / selectProtocol / jumpTo*）提前压入的待播事件，统一在本次 step 结束时交付并清空！
   */
  step(rawDt: number): { snapshot: M1Snapshot; events: SimEvent[] } {
    // 封面、暂停、检查站期间严禁累积 stepAccumulator，防止两帧间开局/恢复带入非战斗残余时间（P1-07）
    if (this.status === 'ready' || this.status === 'paused' || this.status === 'choosing') {
      this.stepAccumulator = 0;
      this.playerTilt = 0;
      const events = this.pendingEvents;
      const callouts = this.callouts;
      this.pendingEvents = [];
      this.trainingEventCursor = 0;
      this.callouts = [];
      return { snapshot: this.getSnapshot(callouts), events };
    }

    const safeRaw = Math.max(0, rawDt);
    const isBackgroundResume = safeRaw > BACKGROUND_RESUME_DT;
    // 严格先按真实墙钟 rawDt 判断后台长停顿，再按 debugTimeScale 累进固定步长，避免 2x 倍速把 200ms 短卡顿误判为切后台
    const effectiveDt = isBackgroundResume ? FIXED_DT : safeRaw * this.debugTimeScale;
    const maxSubsteps =
      this.debugTimeScale > 1
        ? Math.ceil(MAX_SUBSTEPS_PER_FRAME * this.debugTimeScale)
        : MAX_SUBSTEPS_PER_FRAME;
    if (isBackgroundResume) {
      this.stepAccumulator = 0;
      // 发生长卡顿或切后台恢复限幅时，将本帧已录入的实时输入重锚到当前恢复步，防止手指划动滞留在未来时钟
      for (const entry of this.inputQueue) {
        if (entry.atSec <= this.simClockSec + BACKGROUND_RESUME_DT * this.debugTimeScale + FIXED_DT * 2) {
          entry.atSec = this.simClockSec + FIXED_DT;
        }
      }
      for (const entry of this.overcontrolBurstQueue) {
        if (entry.atSec <= this.simClockSec + BACKGROUND_RESUME_DT * this.debugTimeScale + FIXED_DT * 2) {
          entry.atSec = this.simClockSec + FIXED_DT;
        }
      }
      for (const entry of this.switchPullQueue) {
        if (entry.atSec <= this.simClockSec + BACKGROUND_RESUME_DT * this.debugTimeScale + FIXED_DT * 2) {
          entry.atSec = this.simClockSec + FIXED_DT;
        }
      }
    }
    this.stepAccumulator += effectiveDt;
    let steps = 0;
    while (this.stepAccumulator >= FIXED_DT - 1e-9 && steps < maxSubsteps) {
      this.stepAccumulator = Math.max(0, this.stepAccumulator - FIXED_DT);
      const hitstopActive = this.hitstopTimer > 0;
      this.stepFixed(FIXED_DT);
      this.recordTelemetryStep(FIXED_DT, hitstopActive);
      this.syncTactic();
      steps += 1;
      // 一旦本步切入检查站/暂停/胜负态，立即清空本帧剩余累加时间，杜绝恢复后相位漂移
      const postStatus = this.status as M1RunStatus;
      if (postStatus === 'choosing' || postStatus === 'paused' || postStatus === 'ready') {
        this.stepAccumulator = 0;
        break;
      }
    }
    if (steps === maxSubsteps && this.stepAccumulator > FIXED_DT) {
      this.stepAccumulator = 0;
    }
    const events = this.pendingEvents;
    const finalBossTacticKey = getBossTacticStateKey(this.boss);
    // 多逻辑步推进结束后，丢弃在早期子步生成但此时因护盾换边/电容击毁已过期的 boss_tactic 浮字（P1-16）
    const callouts = this.callouts.filter((c) => c.category !== 'boss_tactic' || c.tacticKey === finalBossTacticKey);
    this.pendingEvents = [];
    this.trainingEventCursor = 0;
    this.callouts = [];
    return { snapshot: this.getSnapshot(callouts), events };
  }

  private clearImminentHazardsForResume(): void {
    for (const prop of this.props) {
      if ((prop.kind === 'laser_wall' || prop.kind === 'container_block') && prop.z > -14 && prop.z < PLAYER_Z + 1.5) {
        prop.destroyed = true;
      }
    }
    if (this.invulnTimer < 0.85) this.grantProtection('hurt', 0.85);
  }

  private drainScheduledInputs(): void {
    while (this.inputQueue.length > 0 && this.inputQueue[0]!.atSec <= this.simClockSec + 1e-9) {
      this.targetX = this.inputQueue.shift()!.targetX;
    }
    while (this.overcontrolBurstQueue.length > 0 && this.overcontrolBurstQueue[0]!.atSec <= this.simClockSec + 1e-9) {
      this.overcontrolBurstQueue.shift();
      this.triggerOvercontrolBurst();
    }
  }

  private stepFixed(dt: number): void {
    // 暂停、检查站与封面态完全冻结角色位置与战斗计时，严禁任何位置漂移（P1-08）
    if (this.status === 'paused' || this.status === 'choosing' || this.status === 'ready') {
      this.playerTilt = 0;
      return;
    }
    if (this.status !== 'playing') {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.8);
      this.dashFlash = Math.max(0, this.dashFlash - dt * 4.2);
      this.playerTilt = 0;
      return;
    }

    // 推进精确逻辑时钟并在当前逻辑步消费所有已到期的时间戳输入（P1-07）
    this.tick++;
    const stepStartSec = this.simClockSec;
    const stepEndSec = stepStartSec + dt;

    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.2);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.8);
    this.dashFlash = Math.max(0, this.dashFlash - dt * 4.2);
    if (this.eventBannerTimer > 0) {
      this.eventBannerTimer = Math.max(0, this.eventBannerTimer - dt);
      if (this.eventBannerTimer <= 0) this.eventBanner = null;
    }
    if (this.shieldHintCooldown > 0) this.shieldHintCooldown = Math.max(0, this.shieldHintCooldown - dt);
    if (this.friendlyFireVoiceCooldown > 0) {
      this.friendlyFireVoiceCooldown = Math.max(0, this.friendlyFireVoiceCooldown - dt);
    }

    for (const af of this.afterimages) {
      af.life -= dt;
    }
    this.afterimages = this.afterimages.filter((af) => af.life > 0);

    if (this.hotfix && (this.hotfixTimer -= dt) <= 0) this.hotfix = null;
    if (this.boss?.masterSwitch?.active) {
      const b = this.boss;
      const sw = b.masterSwitch!;
      this.playerTilt = 0;
      // 在总闸阶段将横移输入与拉闸输入严格按逻辑时间戳（同刻按到达序号）子步交错消费（P1-R2-01）
      type TimedSwitchStepEvent =
        | { kind: 'move'; atSec: number; seq: number; targetX: number }
        | {
            kind: 'switch';
            atSec: number;
            seq: number;
            progress?: number;
            stepDelta?: number;
            commit?: boolean;
            release?: boolean;
          };
      const dueEvents: TimedSwitchStepEvent[] = [];
      while (this.inputQueue.length > 0 && this.inputQueue[0]!.atSec <= stepEndSec + 1e-9) {
        const move = this.inputQueue.shift()!;
        dueEvents.push({ kind: 'move', atSec: move.atSec, seq: move.seq, targetX: move.targetX });
      }
      while (this.switchPullQueue.length > 0 && this.switchPullQueue[0]!.atSec <= stepEndSec + 1e-9) {
        const pull = this.switchPullQueue.shift()!;
        dueEvents.push({ kind: 'switch', ...pull });
      }
      dueEvents.sort((a, c) => (Math.abs(a.atSec - c.atSec) > 1e-9 ? a.atSec - c.atSec : a.seq - c.seq));

      let cursor = stepStartSec;
      let pulled = false;
      for (const ev of dueEvents) {
        const evTime = Math.max(cursor, Math.min(stepEndSec, ev.atSec));
        const subDt = evTime - cursor;
        if (subDt > 1e-9) {
          this.playerX += (this.targetX - this.playerX) * (1 - Math.exp(-28 * subDt));
          trySwitch(sw, this.playerX, subDt);
          cursor = evTime;
        }
        if (ev.kind === 'move') {
          this.targetX = ev.targetX;
        } else if (ev.release) {
          releaseSwitch(sw);
        } else if (ev.stepDelta !== undefined) {
          if (sw.alignedAtCenter) {
            const next = Math.min(1, sw.pullProgress + ev.stepDelta);
            if (this.setMasterSwitchPull(next, next >= 1)) {
              pulled = true;
              break;
            }
          }
        } else if (ev.progress !== undefined) {
          if (this.setMasterSwitchPull(ev.progress, Boolean(ev.commit))) {
            pulled = true;
            break;
          }
        }
      }
      if (!pulled) {
        const remDt = stepEndSec - cursor;
        if (remDt > 1e-9) {
          this.playerX += (this.targetX - this.playerX) * (1 - Math.exp(-28 * remDt));
          trySwitch(sw, this.playerX, remDt);
        }
      }
      this.simClockSec = stepEndSec;
      this.advanceTrainingDrill(dt);
      return;
    }
    this.simClockSec = stepEndSec;
    this.drainScheduledInputs();
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      // 顿帧期间仍同步消费当步输入派发的事件（如 overcontrol_burst），防止演练目标丢事件
      this.advanceTrainingDrill(0);
      return;
    }

    // 电影演出阶段：Boss 降轨入场 / 转二阶段 / 转三阶段炸甲升炮 / 3.0s 暖阳解放终结！
    if (
      this.boss &&
      this.boss.active &&
      (this.boss.phase === 'entering' ||
        this.boss.phase === 'to_phase2' ||
        this.boss.phase === 'to_phase3' ||
        this.boss.phase === 'to_phase4' ||
        this.boss.phase === 'liberating')
    ) {
      const b = this.boss;
      b.phaseTimer = Math.max(0, b.phaseTimer - dt);
      if (b.phaseTransitionFlash) b.phaseTransitionFlash = Math.max(0, b.phaseTransitionFlash - dt * 0.9);
      const total =
        b.phase === 'entering'
          ? BOSS_ENTRY_DURATION
          : b.phase === 'to_phase2'
            ? BOSS_TO_P2_DURATION
            : b.phase === 'to_phase3'
              ? BOSS_TO_P3_DURATION
              : b.phase === 'to_phase4'
                ? BOSS_TO_P4_DURATION
                : this.activeLiberationDuration;
      b.phaseProgress = Math.max(0, Math.min(1, 1 - b.phaseTimer / total));
      this.elapsed += dt;

      const slowScale = b.phase === 'liberating' ? 0.2 : 0.28;
      this.scrollDistance += SCROLL_SPEED * dt * slowScale;
      const prevX = this.playerX;
      this.playerX += (this.targetX - this.playerX) * Math.min(1, dt * 10);
      this.playerTilt = Math.max(-0.35, Math.min(0.35, (this.playerX - prevX) * 5));

      if (b.phase === 'entering') {
        b.entryProgress = b.phaseProgress;
        if (b.phaseProgress >= 0.72 && this.shakeTrauma < 0.4) {
          this.shakeTrauma = 0.85;
          this.pendingEvents.push({ type: 'shockwave', x: 0, z: b.z + 1.2, color: '#ff2846', radius: 9.5 });
        }
      } else if (b.phase === 'to_phase4') {
        // 假断电反转觉醒：Boss 猩红奇点血槽随进化进度拉满至 100%，伴随震屏冲击！
        b.hp = Math.round(b.maxHp * Math.max(0.05, b.phaseProgress));
        if (b.phaseProgress >= 0.55 && this.shakeTrauma < 0.5) {
          this.shakeTrauma = 0.95;
          this.pendingEvents.push({ type: 'shockwave', x: 0, z: b.z, color: '#ff2b4a', radius: 10.5 });
        }
      } else if (b.phase === 'liberating') {
        b.liberationBlend = Math.min(1, Math.max(0, (b.phaseProgress - 0.22) / 0.72));
        if (b.phaseProgress >= 0.18 && this.liberateBurstStage < 1) {
          this.liberateBurstStage = 1;
          this.shakeTrauma = 0.92;
          this.pendingEvents.push({ type: 'barrel_exploded', x: 2.2, z: b.z + 0.5, radius: 9 });
        } else if (b.phaseProgress >= 0.36 && this.liberateBurstStage < 2) {
          this.liberateBurstStage = 2;
          this.shakeTrauma = 0.96;
          this.pendingEvents.push({ type: 'barrel_exploded', x: -1.6, z: b.z - 0.4, radius: 10 });
        } else if (b.phaseProgress >= 0.55 && this.liberateBurstStage < 3) {
          this.liberateBurstStage = 3;
          this.shakeTrauma = 1.0;
          this.pendingEvents.push({ type: 'barrel_exploded', x: 0, z: b.z, radius: 12 });
          this.pendingEvents.push({ type: 'shockwave', x: 0, z: b.z, color: '#ffd978', radius: 16 });
        } else if (b.phaseProgress >= 0.74 && this.liberateBurstStage < 4) {
          this.liberateBurstStage = 4;
          if (!this.trainingDrill) {
            const lineId = STAGE_VOICES[this.stage.id].followUp;
            if (lineId) this.pendingEvents.push({ type: 'voice', lineId });
          }
        }
      }

      if (b.phaseTimer <= 0) {
        if (b.phase === 'entering') {
          b.entryProgress = 1;
          b.phase = 1;
          if (this.level >= 3) this.spawnSpecialEnemy('healer_bot', 0, -10, 300);
          b.attackTimer = 0.75;
        } else if (b.phase === 'to_phase2') {
          b.phase = 2;
          b.attackTimer = 0.85;
        } else if (b.phase === 'to_phase3') {
          b.phase = 3;
          b.attackTimer = 0.65;
          b.p3FollowupTimer = 0;
          b.p3FollowupLane = null;
          this.shakeTrauma = 0.8;
        } else if (b.phase === 'to_phase4') {
          b.phase = 4;
          b.hp = b.maxHp;
          b.attackTimer = 0.6;
          this.shakeTrauma = 0.85;
        } else if (this.trainingDrill) {
          // 演练模式在首领解放结束后绝不切入正式 victory 死锁：释放旧首领并立即补发全新首领实例继续试招（P1-R2-01）
          b.active = false;
          this.boss = null;
          this.liberateBurstStage = 0;
          this.clearArena();
          this.status = 'playing';
          this.advanceTrainingDrill(dt, true);
          return;
        } else {
          b.active = false;
          b.liberationBlend = 1;
          this.status = 'victory';
          this.pendingEvents.push({ type: 'victory' });
        }
      }
      this.advanceTrainingDrill(dt);
      return;
    }

    this.elapsed += dt;
    if (this.gateHeat > 0) this.gateHeat = Math.max(0, this.gateHeat - dt * 0.095);
    const speed = this.boss ? SCROLL_SPEED : this.roadSpeed;
    this.scrollDistance += speed * dt;
    if (
      this.scrollDistance >= this.stage.runDistance * 0.5 &&
      this.scrollDistance - speed * dt < this.stage.runDistance * 0.5
    ) {
      this.halfProfile = this.getBehaviorProfile();
      this.halfLane = this.halfProfile.leftLaneRatio >= 0.5 ? 0 : 1;
    }

    if (!this.introRouteVoiceSent) {
      this.introRouteVoiceTimer -= dt;
      if (this.introRouteVoiceTimer <= 0) {
        this.introRouteVoiceSent = true;
        this.pendingEvents.push({ type: 'voice', lineId: resolveStageIntroVoice(this.stage.id) });
        if (this.level) {
          const patch = ASCENSION_PATCH_CONFIGS[this.level - 1]!;
          this.hotfix = { code: patch.code, title: patch.title, desc: patch.ruleDesc };
          this.hotfixTimer = 4;
          this.pendingEvents.push({ type: 'patch_pushed', code: patch.code, title: patch.title });
        }
      }
    }

    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.dashCooldown > 0) this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (this.dashShieldTimer > 0) this.dashShieldTimer = Math.max(0, this.dashShieldTimer - dt);
    if (this.rockBoostTimer > 0) this.rockBoostTimer = Math.max(0, this.rockBoostTimer - dt);
    if (this.moduleBoostTimer > 0) this.moduleBoostTimer = Math.max(0, this.moduleBoostTimer - dt);
    if (this.overclockTimer > 0) {
      this.overclockTimer = Math.max(0, this.overclockTimer - dt);
      if (this.overclockTimer <= 1e-9) {
        this.overclockTimer = 0;
        this.weaponId = this.permanentWeapon;
      }
    }
    if (this.overcontrolBurstTimer > 0) {
      this.overcontrolBurstTimer = Math.max(0, this.overcontrolBurstTimer - dt);
      if (this.overcontrolBurstTimer <= 1e-9) {
        this.overcontrolBurstTimer = 0;
      }
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // 1) 帧率无关的 1:1 紧跟单指横移 + 「急切变道 · 电弧滑步 / 快运残影新月刃」
    const prevX = this.playerX;
    const followAlpha = 1 - Math.exp((this.arena.slowTimer > 0 ? -10 : -28) * dt);
    this.playerX += (this.targetX - this.playerX) * followAlpha;
    const vx = dt > 0 ? (this.playerX - prevX) / dt : 0;
    const tiltAlpha = 1 - Math.exp(-16 * dt);
    this.playerTilt += (Math.max(-0.36, Math.min(0.36, -vx * 0.026)) - this.playerTilt) * tiltAlpha;

    const committedLane: 0 | 1 | null = this.playerX < -0.45 ? 0 : this.playerX > 0.45 ? 1 : null;
    // 首关热身的起始车道由关卡指定，从第一次自主选门起统计走位偏好。
    const warmingUp = this.stage.id === '1-1' && !this.beatsFired[1];
    if (committedLane !== null && !warmingUp) {
      this.laneTicks++;
      if (committedLane === 0) this.leftTicks++;
    }
    if (committedLane !== null && committedLane !== this.lastCommittedLane) {
      this.focusTime = 0;
      const fromLane = this.lastCommittedLane;
      this.lastCommittedLane = committedLane;
      if (this.dashCooldown <= 0 && Math.abs(vx) > 2.2) {
        this.triggerArcDash(fromLane, committedLane);
      }
    }

    // 连闯每幕只开放对应层级，后续节点沿用已经选择的核心与协同；演练模式下屏蔽主线自动波次，由演练导演定向供靶。
    if (!this.trainingDrill) {
      const tier = !this.checkpoint1Done ? 1 : !this.checkpoint2Done ? 2 : null;
      if (tier && this.scrollDistance >= (this.stage.checkpointDistances[tier - 1] ?? Infinity)) {
        if (tier === 1) this.checkpoint1Done = true;
        else this.checkpoint2Done = true;
        const allowChoice =
          !this.isRun ||
          (tier === 1
            ? this.stage.actId === 'act1' && !this.coreBuild
            : this.stage.actId === 'act2' && !this.synergyBuild);
        if (allowChoice) {
          this.checkpointTier = tier;
          this.protocolChoices = getProtocolChoicesForAct(this.stage.actId, tier);
          this.clearImminentHazardsForResume();
          this.status = 'choosing';
          this.freezeSteeringState();
          this.pendingEvents.push({ type: 'segment_clear', segment: tier });
          return;
        }
      }

      for (let i = 0; i < this.beatsFired.length; i++) {
        if (this.beatsFired[i]) continue;
        const at = this.stage.beatDistances[i]!;
        if (this.scrollDistance >= at) {
          this.spawnBeat(i);
          this.pacingDirector.noteBeatFired(this.elapsed);
        }
      }
      if (!this.isRoute && !this.config.compactRunNode && !this.boss) {
        const live = this.collectLiveTelemetryCounts();
        const hasTarget =
          live.aliveEnemies > 0 || live.activeGates > 0 || live.activeProps > 0 || live.activeArenaHazards > 0;
        const pacing = this.pacingDirector.evaluate({
          enabled: this.stage.gameplayFormatId !== 'gate_blitz' || this.scrollDistance >= 300,
          beatDistances: this.stage.beatDistances,
          elapsedSec: this.elapsed,
          dt,
          inRunPhase: this.status === 'playing' && !this.boss,
          hasActiveTarget: hasTarget,
          scrollDistance: this.scrollDistance,
          runDistance: this.stage.runDistance,
          checkpointDistances: this.stage.checkpointDistances,
          beatsFired: this.beatsFired,
        });
        if (pacing.spawnPatrolVanguard) {
          // 巡逻队按出现次数交替选道，保留正式波次的随机序列。
          const laneSide: 0 | 1 = pacing.vanguardIndex % 2 === 0 ? 0 : 1;
          const vanguardHp = this.stage.actId === 'act3' ? 128 : this.stage.actId === 'act2' ? 115 : 95;
          if (this.stage.id === '3-1' || this.stage.id === '3-2') {
            // 浮游刃与镜像执行体会横移合流。三台从外侧依次扫过中线，约隔一秒进入追位区。
            for (let i = 0; i < 3; i++) {
              const x = (laneSide ? 1 : -1) * (1 - i) * 2.65;
              const e = this.makeBaseEnemy('drone', 'drone', x, -26 - i * 14, vanguardHp);
              e.scale = 0.96 + i * 0.05;
              this.enemies.push(e);
            }
          } else {
            this.spawnSpiderCluster(laneSide, -26, 3, vanguardHp);
          }
        }
      }
      if (!this.boss && this.scrollDistance >= this.stage.runDistance) {
        this.spawnRoute01Boss(1.0);
        return;
      }
    }

    // 4) 主战小队按开局小队、核心流派与 3×3 协同开火！
    if (this.squad.hasArcDrone || this.mods.length || this.relicLevels.analog_watch) this.stepSupport(dt);
    // 战斗弹丸数与视觉编队完全解耦，确保队形与离队演出演进不改变任何 DPS / 1-3 黄金基线
    const primaryShots = computeCombatPrimarySalvoCount(this.troopCount, this.mechCount);
    const isOverload = this.weaponId === 'overload_gatling' || this.synergyBuild === 'chain_overload';
    const dpsScale = this.getTroopDpsScale() * this.getRockDamageMultiplier();
    const rateBoost =
      ((this.synergyBuild === 'chain_overload' ? 0.85 : 1.0) * (this.arena.relays[0]?.hero === 'achi' ? 0.65 : 1)) /
      (1 + 0.24 * this.gateHeat);

    this.fireCooldown -= dt;
    if (this.fireCooldown <= 0) {
      const firstShot = this.projectiles.length;
      const overclocked = this.overclockTimer > 0;
      const burstActive = this.overcontrolBurstTimer > 0;
      const primaryInterval = rateBoost * (overclocked ? 0.83 : 1) * (burstActive ? 0.66 : 1);
      const plaque = this.boss?.metaPlaque?.active;
      // 牌匾需要直接瞄准。导弹构筑在此处切换到手动直射，保留原装备。
      const weapon = plaque && this.weaponId === 'micro_missiles' ? 'rivet_rifle' : this.weaponId;
      const visualKind = resolvePlayerWeaponVisualKind(weapon);
      if (weapon === 'sonic_cannon' || weapon === 'arc_coil') {
        const sonic = weapon === 'sonic_cannon';
        this.fireCooldown += (sonic ? 0.38 : 0.15) * primaryInterval;
        this.projectiles.push({
          id: this.nextId++,
          x: this.playerX,
          originX: this.playerX,
          y: 1.3,
          z: PLAYER_Z - 0.9,
          vx: 0,
          vz: sonic ? -40 : -52,
          damage: (sonic ? 94 : 33) * dpsScale,
          kind: sonic ? 'wave' : 'cyan',
          visualKind,
          source: 'player',
          weaponId: weapon,
          firedTick: this.tick,
          pierceLeft: sonic ? 9 : 0,
          life: 0.8,
          hitIds: [],
        });
        this.pendingEvents.push({ type: 'fire', x: this.playerX, weaponId: weapon, visualKind });
      } else if (weapon === 'micro_missiles') {
        this.fireCooldown += 0.24 * primaryInterval;
        const count = this.synergyBuild === 'twin_barrages' ? 4 : this.duoSynergy?.id === 'bastion_lock' ? 3 : 2;
        this.launchMissileSalvo(count);
      } else if (weapon === 'breach_shotgun') {
        this.fireCooldown += 0.2 * primaryInterval;
        const shots = this.duoSynergy?.id === 'molten_fortress' ? 5 : this.synergyBuild === 'twin_barrages' ? 4 : 3;
        for (let i = 0; i < shots; i += 1) {
          const spreadIdx = i - (shots - 1) * 0.5;
          this.projectiles.push({
            id: this.nextId++,
            x: this.playerX + spreadIdx * 0.32,
            y: 1.38,
            z: PLAYER_Z - 0.9,
            originX: this.playerX,
            vx: spreadIdx * 2.1,
            vz: -48,
            damage: 10.6 * dpsScale,
            weaponId: weapon,
            firedTick: this.tick,
            kind: 'flak',
            visualKind,
            source: 'player',
            pierceLeft: 1,
            life: 0.64,
            hitIds: [],
          });
        }
        this.pendingEvents.push({ type: 'fire', x: this.playerX, weaponId: 'breach_shotgun', visualKind });
      } else {
        const isCourier = this.coreBuild === 'courier_afterimage';
        const isAchiDualPulse = weapon === 'dual_pulse' && (!this.isRoute || this.startingSquadId === 'couriers');
        const dualPulseParity: 0 | 1 | undefined =
          visualKind === 'dual_pulse' ? ((this.dualPulseVolleySeq++ & 1) as 0 | 1) : undefined;
        this.fireCooldown += (isOverload ? 0.13 : isCourier ? 0.146 : isAchiDualPulse ? 0.145 : 0.165) * primaryInterval;
        const shots = primaryShots;
        const perBulletDmg = (isOverload ? 13.4 : isCourier ? 9.2 : isAchiDualPulse ? 10.4 : 11) * dpsScale;
        for (let i = 0; i < shots; i += 1) {
          const spreadIdx = i - (shots - 1) * 0.5;
          this.projectiles.push({
            id: this.nextId++,
            x: this.playerX + spreadIdx * 0.28,
            y: 1.32,
            z: PLAYER_Z - 0.9,
            originX: this.playerX,
            vx: spreadIdx * 0.22,
            vz: -46,
            damage: perBulletDmg,
            weaponId: weapon,
            firedTick: this.tick,
            kind: 'cyan',
            visualKind,
            ...(dualPulseParity !== undefined ? { volleyParity: dualPulseParity } : {}),
            source: 'player',
            pierceLeft: isOverload || isCourier ? 1 : 0,
            life: 0.62,
            hitIds: [],
          });
        }
        this.pendingEvents.push({
          type: 'fire',
          x: this.playerX,
          weaponId: weapon,
          visualKind,
          ...(dualPulseParity !== undefined ? { volleyParity: dualPulseParity } : {}),
        });
      }
      for (let i = firstShot; i < this.projectiles.length; i++) {
        const shot = this.projectiles[i]!;
        shot.weaponId = weapon;
        shot.modules = this.weaponModules;
        shot.overclocked = overclocked || burstActive;
        if (overclocked) shot.damage *= 1.12;
        if (burstActive) {
          shot.damage *= 1.45;
          shot.pierceLeft += 1;
        }
      }
    }

    // 蓝金重装机甲双联穿甲炽橙霰弹重炮
    if (this.mechCount > 0) {
      this.mechFireCooldown -= dt;
      if (this.mechFireCooldown <= 0) {
        const isFlak = this.coreBuild === 'heavy_mech_flak';
        this.mechFireCooldown += (isFlak ? 0.28 : 0.32) * rateBoost;
        this.fireMechSalvo();
      }
    }

    // 5) 伴随滑行焊装炮台更新与智能集火（位置与渲染 1:1 统一在 ±2.48, z=-2.4，炮口实射一致！）
    const isMoltenFortress = this.duoSynergy?.id === 'molten_fortress';
    const isSalvoOverclock = this.duoSynergy?.id === 'salvo_overclock';
    for (const turret of this.turrets) {
      turret.life -= dt;
      turret.x = turret.side * TURRET_FLANK_X;
      turret.z = TURRET_FLANK_Z;
      turret.recoil[0] = Math.max(0, turret.recoil[0] - dt * 9);
      turret.recoil[1] = Math.max(0, turret.recoil[1] - dt * 9);

      turret.fireCooldown -= dt;
      if (turret.fireCooldown <= 0) {
        const turretBaseCd = isSalvoOverclock
          ? this.isRun
            ? 0.082
            : 0.125
          : this.duoSynergy?.id === 'bastion_lock'
            ? 0.138
            : this.coreBuild === 'missile_turrets'
              ? 0.16
              : 0.175;
        turret.fireCooldown += turretBaseCd * rateBoost;
        const b = turret.nextBarrel;
        turret.nextBarrel = b === 0 ? 1 : 0;
        turret.recoil[b] = 1.0;

        let aimX = turret.x;
        let aimZ = turret.z - 22;
        let bestScore = Infinity;

        if (this.boss && this.boss.active) {
          if (this.boss.phase === 2) {
            // 炮台优先集火同侧未破电容，避免无脑绕过偏转盾自动拆双电容
            const sameSideLeft = turret.side < 0;
            aimX =
              sameSideLeft && !this.boss.capLeftBroken
                ? -2.2
                : !sameSideLeft && !this.boss.capRightBroken
                  ? 2.2
                  : this.boss.x;
          } else {
            aimX = this.boss.x;
          }
          aimZ = this.boss.z;
          bestScore = 18;
        }
        for (const g of this.gates) {
          if (!g.consumed && g.kind !== 'bribe' && g.value < 0 && g.z < turret.z - 1 && g.z > -38) {
            const sc = Math.abs(g.z - turret.z) + Math.abs(g.x - turret.x) * 0.6;
            if (sc < bestScore) {
              bestScore = sc;
              aimX = g.x;
              aimZ = g.z;
            }
          }
        }
        for (const e of this.enemies) {
          if (!e.dead && e.z < turret.z - 0.8 && e.z > -36 && !this.isPinnedAtMechanicFloor(e)) {
            const rolePriority =
              (e.mechanicExposedTimer ?? 0) > 0
                ? -8
                : e.role === 'healer_bot' || e.role === 'sniper_drone' || e.role === 'crane_builder'
                  ? -5
                  : 0;
            const sc = Math.abs(e.z - turret.z) + Math.abs(e.x - turret.x) * 0.75 + rolePriority;
            if (sc < bestScore) {
              bestScore = sc;
              aimX = e.x;
              aimZ = e.z;
            }
          }
        }
        turret.aimX = aimX;
        turret.aimZ = aimZ;
        const muzzle = computeTurretMuzzleWorld(turret, b);
        // 炮弹发射速度向量直接取炮管旋转朝向 (-sin(yaw), -cos(yaw))，与渲染炮管方向 0.000° 偏差（P1-10）
        const vx = -Math.sin(muzzle.yaw) * 50;
        const vz = -Math.cos(muzzle.yaw) * 50;
        this.projectiles.push({
          id: this.nextId++,
          x: muzzle.x,
          y: muzzle.y,
          z: muzzle.z,
          originX: muzzle.x,
          vx,
          vz,
          damage:
            (isMoltenFortress
              ? this.isRun
                ? 16.2
                : 21.5
              : this.duoSynergy?.id === 'bastion_lock'
                ? this.isRun
                  ? 10.8
                  : 15.6
                : this.coreBuild === 'missile_turrets'
                  ? 12
                  : 10.8) * this.getDebugDamageMultiplier(),
          kind: isMoltenFortress ? 'flak' : 'gold',
          visualKind: isMoltenFortress ? 'mech_flak' : 'turret_gold',
          source: 'turret',
          pierceLeft: isMoltenFortress ? 2 : 0,
          life: 0.64,
          hitIds: [],
        });
      }
    }
    this.turrets = this.turrets.filter((t) => t.life > 0);

    // 6) ROUTE-01 调度龙门主机三阶段 Boss AI 行为（G3 硬核重构：P1 必刷门与封道 / P2 独立双电容+偏转盾 / P3 实发轨道炮+追扫激光）
    if (this.boss && this.boss.active) {
      const b = this.boss;
      b.elapsedInBoss += dt;
      if (b.phase === 1) b.phase1Time += dt;
      else if (b.phase === 2) b.phase2Time += dt;
      else if (b.phase === 3) b.phase3Time += dt;
      b.hitFlash = Math.max(0, b.hitFlash - dt * 6);
      if (b.phaseTransitionFlash) b.phaseTransitionFlash = Math.max(0, b.phaseTransitionFlash - dt * 1.1);
      b.capLeftHitFlash = Math.max(0, b.capLeftHitFlash - dt * 6);
      b.capRightHitFlash = Math.max(0, b.capRightHitFlash - dt * 6);
      b.railBeamFlash = Math.max(0, b.railBeamFlash - dt * 3.5);

      if (!this.isRoute) {
        if (b.stunTimer > 0) b.stunTimer = b.stunTimer <= dt + 1e-9 ? 0 : b.stunTimer - dt;
        this.stepEncounter(b, dt);
      } else if (b.stunTimer > 0) {
        b.stunTimer = Math.max(0, b.stunTimer - dt);
      } else if (b.phase === 1) {
        b.attackTimer -= dt * this.clockRate;
        if (b.attackTimer <= 0) {
          const cycle = b.p1Attacks;
          b.p1Attacks += 1;
          b.attackTimer = 1.78;
          const playerLane: 0 | 1 = this.playerX < 0 ? 0 : 1;
          const otherLane: 0 | 1 = playerLane === 0 ? 1 : 0;
          if (cycle % 2 === 0) {
            b.p1GatesSpawned += 1;
            const leftG =
              playerLane === 0
                ? { kind: 'add' as const, value: -5, stepHp: 145 }
                : { kind: 'add' as const, value: 1, stepHp: 94 };
            const rightG =
              playerLane === 0
                ? { kind: 'add' as const, value: 1, stepHp: 94 }
                : { kind: 'add' as const, value: -5, stepHp: 145 };
            this.spawnGatePair(-30, leftG, rightG);
            this.spawnProp('laser_wall', playerLane, -22, 9999);
            this.spawnStrikerWave('wide', -21.5, 5, 385, 8.2);
          } else {
            this.spawnProp('container_block', playerLane, -23, 440);
            this.spawnStrikerWave('wide', -21.0, 5, 385, 8.4);
            if (cycle % 4 === 1) {
              this.spawnSpecialEnemy('sniper_drone', otherLane, -21, 300);
            } else {
              this.spawnProp('fuel_barrel', otherLane, -19, 220);
            }
          }
        }
      } else if (b.phase === 2) {
        const pSign: -1 | 1 = this.playerX < 0 ? -1 : 1;
        if (b.shieldLane !== pSign) {
          b.shieldTrackTimer += dt * this.clockRate;
          if (b.shieldTrackTimer >= 1.05) {
            b.shieldLane = pSign;
            b.shieldTrackTimer = 0;
          }
        } else {
          b.shieldTrackTimer = 0;
        }
        // 确定性 60Hz 驱动偏转盾实体位移，渲染与受击严格共享同一 shieldVisualX（彻底消除低帧率视觉滞后）
        const targetShieldX = b.shieldLane * BOSS_SHIELD_MAX_X;
        const maxStep = 14.0 * dt;
        const diff = targetShieldX - b.shieldVisualX;
        if (Math.abs(diff) <= maxStep) b.shieldVisualX = targetShieldX;
        else b.shieldVisualX += Math.sign(diff) * maxStep;

        b.attackTimer -= dt * this.clockRate;
        if (b.attackTimer <= 0) {
          const cycle = b.p2Attacks;
          b.p2Attacks += 1;
          b.attackTimer = 1.56;
          const playerLane: 0 | 1 = this.playerX < 0 ? 0 : 1;
          const otherLane: 0 | 1 = playerLane === 0 ? 1 : 0;
          this.spawnProp('laser_wall', playerLane, -24, 9999);
          this.spawnStrikerWave('wide', -21.5, 6, 425, 8.6);
          if (cycle % 2 === 1) {
            this.spawnSpecialEnemy('sniper_drone', otherLane, -20, 325);
          }
          if (cycle % 3 === 2) {
            this.spawnProp('fuel_barrel', otherLane, -18.5, 235);
          }
        }
      } else if (b.phase === 3) {
        if (b.p3FollowupTimer > 0) {
          b.p3FollowupTimer -= dt;
          if (b.p3FollowupTimer <= 0 && b.p3FollowupLane !== null) {
            const followLane = b.p3FollowupLane;
            b.p3FollowupLane = null;
            this.spawnProp('laser_wall', followLane, -23, 9999);
            this.spawnStrikerWave('wide', -21.0, 6, 455, 8.9);
          }
        }

        if (b.railTelegraphLane !== null) {
          b.railTelegraphProgress += dt / (RAIL_TELEGRAPH_DURATION * this.warningScale);
          if (b.railTelegraphProgress >= 1.0) {
            const fireLane = b.railTelegraphLane;
            const safeLane: 0 | 1 = fireLane === 0 ? 1 : 0;
            b.railTelegraphLane = null;
            b.railTelegraphProgress = 0;
            b.railBeamFlash = 1.0;
            b.railBeamLane = fireLane;
            b.railFires += 1;
            this.bossRailFires += 1;
            b.p3FollowupTimer = 0.78;
            b.p3FollowupLane = safeLane;
            this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.72);
            const fireBounds = getLaneHazardBounds(fireLane);
            this.pendingEvents.push({ type: 'rail_fire', lane: fireLane });
            this.pendingEvents.push({
              type: 'shockwave',
              x: fireBounds.centerX,
              z: b.z + 2,
              color: '#ff2846',
              radius: 6.0,
            });
            if (isPlayerInLaneHazard(this.playerX, fireLane)) {
              this.damageSquad(12, fireBounds.centerX, PLAYER_Z, 'boss_railgun', b.bossInstanceId);
            } else {
              b.railDodges += 1;
              this.bossRailDodges += 1;
              this.recordDodge();
              this.addCallout(this.playerX, 2.0, PLAYER_Z - 0.5, '轨道激光极限闪避!', 'cyan');
            }
          }
        } else {
          b.attackTimer -= dt * this.clockRate;
          if (b.attackTimer <= 0) {
            const cycle = b.p3Attacks;
            b.p3Attacks += 1;
            b.railCharges += 1;
            b.attackTimer = 1.4;
            const playerLane: 0 | 1 = this.playerX < 0 ? 0 : 1;
            const otherLane: 0 | 1 = playerLane === 0 ? 1 : 0;
            b.railTelegraphLane = playerLane;
            b.railTelegraphProgress = 0;
            this.pendingEvents.push({ type: 'rail_charge', lane: playerLane });
            if (cycle % 3 === 1) {
              this.spawnProp('fuel_barrel', otherLane, -18.5, 240);
            }
            this.spawnStrikerWave('wide', -21.0, 6, 455, 8.9);
          }
        }
      }
    }

    // 7) 推进大门（严格 pairId 互斥杜绝双吃 + 对齐实体门柱的精准判定）、机关道具与 6 角色战术敌军
    const advance = speed * dt;
    const winners = new Map<number, { id: number; time: number }>();
    for (const gate of this.gates) {
      gate.z += advance;
      if (!gate.moving || gate.consumed) continue;
      moveGate(gate, dt);
      const time = sweptGateTime(gate, advance, prevX, PLAYER_Z, this.playerX, PLAYER_Z, gate.width / 2, 0.5);
      const previous = winners.get(gate.pairId);
      if (time < (previous?.time ?? Infinity)) winners.set(gate.pairId, { id: gate.id, time });
    }
    for (const gate of this.gates) {
      gate.hitFlash = Math.max(0, gate.hitFlash - dt * 6);
      if (
        !gate.consumed &&
        (gate.moving ? winners.get(gate.pairId)?.id === gate.id : gate.z >= PLAYER_Z - 0.5 && gate.z <= PLAYER_Z + 0.65)
      ) {
        const onCenterSeam = Math.abs(this.playerX - (gate.x - LANE_X[gate.lane])) < 0.22;
        const playerLane: 0 | 1 = this.playerX < 0 ? 0 : 1;
        if (gate.moving || playerLane === gate.lane) {
          this.arena.recordChoice(this.playerX);
          const siblingRed = this.gates.find(
            (s) => s.pairId === gate.pairId && s.id !== gate.id && s.kind !== 'bribe' && s.value < 0,
          );
          gate.consumed = true;
          for (const sibling of this.gates) {
            if (sibling.pairId !== gate.pairId) continue;
            if (sibling.revealState === 'disguised') this.auditStreak = 0;
            sibling.consumed = true;
          }

          if (gate.revealState === 'disguised') {
            this.pendingEvents.push({
              type: 'gate_entered',
              gateId: gate.id,
              x: gate.x,
              z: gate.z,
              playerX: this.playerX,
              positive: false,
              label: String(gate.actualValue),
              overclocked: false, gateKind: 'mirage', delta: gate.actualValue,
            });
            this.damageSquad(Math.abs(gate.actualValue!), gate.x, gate.z, 'red_gate', gate.id, 'mirage_gate');
          } else if (gate.kind === 'bribe') {
            if (gate.value > 0) {
              this.bribeAccepted = true;
              this.reinforce(gate.value, 'bribe');
              this.pendingEvents.push({
                type: 'gate_entered',
                gateId: gate.id,
                x: gate.x,
                z: gate.z,
                playerX: this.playerX,
                positive: true,
                label: gate.label,
                overclocked: false, gateKind: 'bribe', delta: gate.value,
              });
              this.addCallout(gate.x, 2.0, gate.z, `收下贿赂 +${gate.value} 兵 (Boss血盾+25%)`, 'gold');
            } else {
              this.bribeRejected = true;
              this.aegisCharges += 1;
              this.pendingEvents.push({
                type: 'gate_entered',
                gateId: gate.id,
                x: gate.x,
                z: gate.z,
                playerX: this.playerX,
                positive: true,
                label: gate.label,
                overclocked: false, gateKind: 'bribe', delta: 0,
              });
              this.pendingEvents.push({
                type: 'shockwave',
                x: gate.x,
                z: gate.z,
                color: '#38e8ff',
                radius: 6.0,
              });
              this.addCallout(gate.x, 2.0, gate.z, '拒绝 OMNI 契约 · 护盾×1 & 破甲+25%!', 'cyan');
            }
          } else if (onCenterSeam && siblingRed) {
            this.pendingEvents.push({
              type: 'gate_entered',
              gateId: gate.id,
              x: 0,
              z: gate.z,
              playerX: this.playerX,
              positive: false,
              label: '擦碰中柱',
              overclocked: false, gateKind: 'red', delta: -3,
            });
            this.damageSquad(3, 0, gate.z, 'red_gate', gate.id);
          } else if (gate.kind === 'mul') {
            const added = Math.max(4, Math.round(this.troopCount * gate.value) - this.troopCount);
            const before = this.troopCount;
            this.reinforce(added, 'multiplier');
            const actualDelta = this.troopCount - before;
            this.pendingEvents.push({
              type: 'gate_entered',
              gateId: gate.id,
              x: gate.x,
              z: gate.z,
              playerX: this.playerX,
              positive: true,
              label: gate.label,
              overclocked: false, gateKind: 'mul', delta: actualDelta,
            });
            this.addCallout(gate.x, 1.9, gate.z, `兵力 ×${gate.value}!`, 'cyan', 'squad');
          } else if (gate.overclocked) {
            // 若该互斥门此前未翻红锁定则补锁定；若已被对侧道具抢先锁死则不再发放奖励
            if (
              gate.mutexGroupId !== undefined &&
              !gate.flippedFromRed &&
              !this.tryClaimMutexGroup(gate.mutexGroupId, 'gate')
            ) {
              continue;
            }
            const before = this.troopCount;
            this.reinforce(gate.value, 'gold_gate');
            const actualDelta = this.troopCount - before;
            const overclockExtended = this.overclockTimer < 12;
            this.setOverclock(12, true);
            this.deployTurret(gate.lane === 0 ? -1 : 1, 18);
            this.launchMissileSalvo(4);
            this.pendingEvents.push({
              type: 'gate_entered',
              gateId: gate.id,
              x: gate.x,
              z: gate.z,
              playerX: this.playerX,
              positive: true,
              label: gate.label,
              overclocked: true, overclockExtended, gateKind: 'gold', delta: actualDelta,
            });
            this.addCallout(gate.x, 2.1, gate.z, `超载金门 +${gate.value} 齐射!`, 'gold', 'squad');
          } else if (gate.value >= 0) {
            if (
              gate.mutexGroupId !== undefined &&
              !gate.flippedFromRed &&
              !this.tryClaimMutexGroup(gate.mutexGroupId, 'gate')
            ) {
              continue;
            }
            const before = this.troopCount;
            this.reinforce(gate.value, 'blue_gate');
            const actualDelta = this.troopCount - before;
            this.pendingEvents.push({
              type: 'gate_entered',
              gateId: gate.id,
              x: gate.x,
              z: gate.z,
              playerX: this.playerX,
              positive: true,
              label: gate.label,
              overclocked: false, gateKind: 'add', delta: actualDelta,
            });
            this.addCallout(gate.x, 1.9, gate.z, `+${gate.value} 归队!`, 'cyan', 'squad');
          } else {
            this.pendingEvents.push({
              type: 'gate_entered',
              gateId: gate.id,
              x: gate.x,
              z: gate.z,
              playerX: this.playerX,
              positive: false,
              label: gate.label,
              overclocked: false, gateKind: 'red', delta: gate.value,
            });
            this.damageSquad(Math.abs(gate.value), gate.x, gate.z, 'red_gate', gate.id);
          }

          const metro = this.relicLevels.metro_token;
          if (
            metro &&
            this.metroUses < (metro === 2 ? 5 : 3) &&
            gate.kind !== 'bribe' &&
            gate.value > 0 &&
            gate.revealState !== 'disguised' &&
            !(onCenterSeam && siblingRed)
          ) {
            this.metroUses++;
            this.countRelic('metro_token');
            this.reinforce(1, 'metro_token');
            this.metroScore += gate.value * 5 * 0.25;
          }
          this.syncMechPromotion();
        }
      }
    }

    for (const prop of this.props) {
      if (prop.destroyed) continue;
      // 金色失控押运车减速逃逸（留在场内约 7.5 秒供玩家火力截杀）
      const propSpeed = prop.kind === 'gold_convoy' ? speed * CONVOY_SPEED_RATIO : speed;
      if (prop.kind !== 'mirror_decoy') prop.z += propSpeed * dt;
      if (
        prop.kind === 'laser_wall' &&
        !prop.triggered &&
        prop.z > PLAYER_Z + 0.25 &&
        prop.z - advance <= PLAYER_Z + 0.25
      )
        this.recordDodge();
      if (prop.kind === 'gold_convoy') {
        // 非互斥押运车按平滑角速度跨道巡航（零瞬移），驱动玩家连续跟枪追击并剥甲；互斥押运车保持在本道小幅摇摆以免混淆二选一归属
        if (prop.mutexGroupId === undefined && !this.trainingDrill) {
          prop.x = Math.max(
            -2.15,
            Math.min(2.15, prop.x + (Math.cos(this.elapsed * 2.1 + prop.id) * 3.2 - prop.x * 0.55) * dt),
          );
        } else {
          prop.x = LANE_X[prop.lane] + Math.sin(this.elapsed * 3.2 + prop.id) * 0.35;
        }
        if (this.stage.gameplayFormatId === 'convoy_heist' && prop.z >= PLAYER_Z) {
          prop.destroyed = true;
          this.addCallout(prop.x, 2, prop.z, '押运车已逃离', 'red');
        }
      }
      prop.hitFlash = Math.max(0, prop.hitFlash - dt * 6);

      const propMinZ = prop.kind === 'laser_wall' ? PLAYER_Z - 0.3 : PLAYER_Z - 0.48;
      const propMaxZ = prop.kind === 'laser_wall' ? PLAYER_Z + 0.25 : PLAYER_Z + 0.58;
      if (!prop.triggered && prop.z >= propMinZ && prop.z <= propMaxZ) {
        if (prop.kind === 'laser_wall') {
          if (isPlayerInLaneHazard(this.playerX, prop.lane)) {
            prop.triggered = true;
            this.damageSquad(this.boss?.active ? 8 : 6, prop.x, prop.z, 'laser_wall', prop.id);
          }
        } else if (prop.kind === 'container_block') {
          if (Math.abs(this.playerX - prop.x) < 1.18) {
            prop.destroyed = true;
            this.damageSquad(5, prop.x, prop.z, 'container_block', prop.id);
          }
        } else if (
          prop.kind === 'fuel_barrel' &&
          prop.omegaAnchorCycle === undefined &&
          Math.abs(this.playerX - prop.x) < 1.05
        ) {
          this.triggerBarrelExplosion(prop, false, 'player', false, this.playerX);
        } else if (prop.kind === 'weapon_crate' && Math.abs(this.playerX - prop.x) < 1.12) {
          this.openWeaponCrate(prop, true);
        }
      }
    }

    const playerLaneSign: -1 | 1 = this.playerX < 0 ? -1 : 1;
    const playerLaneIdx: 0 | 1 = this.playerX < 0 ? 0 : 1;
    for (const enemy of this.enemies) {
      if (enemy.dead) continue;
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt * 7);

      if (enemy.vulnerability) enemy.vulnerability = Math.max(0, enemy.vulnerability - dt);
      if (enemy.mechanicExposedTimer) enemy.mechanicExposedTimer = Math.max(0, enemy.mechanicExposedTimer - dt);
      if (enemy.stunTimer) {
        enemy.stunTimer = Math.max(0, enemy.stunTimer - dt);
        continue;
      }
      if (enemy.role === 'audit_turret_drone') {
        if (enemy.z < -28) enemy.z += speed * 0.78 * dt;
        else {
          enemy.z += 1.35 * dt;
          enemy.auditTargetLane ??= playerLaneIdx;
          enemy.auditLockProgress = (enemy.auditLockProgress ?? 0) + dt / 1.35;
          // 审计红线蓄能至 45% 时完成起手亮相并展开聚焦透镜，解除锁血进入 2.4s 易伤：
          // 玩家既可在读条后半段集火打断触发「审计过载·反击弹」，也可躲开激光后继续收割。
          if (!enemy.mechanicTriggered && enemy.auditLockProgress >= 0.45) {
            enemy.mechanicTriggered = true;
            enemy.mechanicExposedTimer = MECHANIC_COUNTER_RULES.audit_turret_drone.exposedSec;
            this.pendingEvents.push({ type: 'shockwave', x: enemy.x, z: enemy.z, color: '#42eaff', radius: 2.2 });
          }
          if (enemy.auditLockProgress >= 1 - 1e-9) {
            const locked = enemy.auditTargetLane;
            enemy.auditTargetLane = null;
            enemy.auditLockProgress = 0;
            const { centerX } = getLaneHazardBounds(locked);
            this.pendingEvents.push({ type: 'shockwave', x: centerX, z: PLAYER_Z, color: '#ff264e', radius: 2 });
            if (isPlayerInLaneHazard(this.playerX, locked))
              this.damageSquad(enemy.troopDamage, centerX, PLAYER_Z, 'enemy_swarm', enemy.id, enemy.role);
            else this.recordDodge();
            if (!this.trainingDrill && enemy.z > -10) enemy.dead = true;
          }
        }
      } else if (enemy.role === 'patch_drone') {
        enemy.z += speed * 0.76 * dt;
        if (enemy.predictedLane == null) enemy.predictedLane = this.arena.predict();
        if (enemy.z >= -20 && !enemy.scanned) {
          enemy.scanned = true;
          enemy.mechanicTriggered = true;
          enemy.mechanicExposedTimer = MECHANIC_COUNTER_RULES.patch_drone.exposedSec;
          const inspect = this.patch('patch_turret_inspector');
          if (inspect) for (const turret of this.turrets) turret.life *= 1 - 0.3 * inspect;
          const bias = this.patch('patch_lane_dampener');
          const lane = bias ? (this.patchLane ?? enemy.predictedLane) : enemy.predictedLane;
          if (lane != null) {
            this.pendingEvents.push({
              type: 'shockwave',
              x: LANE_X[lane],
              z: PLAYER_Z,
              color: '#a05eff',
              radius: 1.65,
            });
            if (playerLaneIdx === lane) this.arena.slowTimer = 1.5 + 1.2 * bias;
          }
        }
      } else if (enemy.role === 'sniper_drone') {
        // 401 高空狙击引导机：提前在 -28m 进入高空锁定区，红线充能完成首次狙击后解除锁血进入易伤反杀窗！
        if (enemy.z < -28) {
          enemy.z += speed * 0.78 * dt;
        } else {
          enemy.z += 1.35 * dt;
          if (enemy.sniperTargetLane === null) enemy.sniperTargetLane = playerLaneIdx;
          enemy.sniperLockProgress += dt / 1.32;
          if (enemy.sniperLockProgress >= 1.0) {
            const fireLane = enemy.sniperTargetLane;
            enemy.sniperLockProgress = 0;
            if (!enemy.mechanicTriggered) {
              enemy.mechanicTriggered = true;
              enemy.mechanicExposedTimer = MECHANIC_COUNTER_RULES.sniper_drone.exposedSec;
              this.pendingEvents.push({ type: 'shockwave', x: enemy.x, z: enemy.z, color: '#42eaff', radius: 2.3 });
            }
            if (!this.trainingDrill && !this.isRoute && !this.boss && enemy.z > -18) enemy.dead = true;
            enemy.sniperTargetLane = playerLaneIdx;
            const sniperBounds = getLaneHazardBounds(fireLane);
            this.pendingEvents.push({
              type: 'shockwave',
              x: sniperBounds.centerX,
              z: PLAYER_Z - 1.5,
              color: '#ff2846',
              radius: 3.4,
            });
            const hitPlayer = isPlayerInLaneHazard(this.playerX, fireLane);
            enemy.sniperShotCount = (enemy.sniperShotCount ?? 0) + 1;
            if (hitPlayer) {
              this.damageSquad(enemy.troopDamage, sniperBounds.centerX, PLAYER_Z, 'sniper_drone', enemy.id);
            } else {
              this.recordDodge();
              this.addCallout(this.playerX, 1.9, PLAYER_Z - 0.5, '切道闪过 401 狙击!', 'cyan');
            }
            this.pendingEvents.push({
              type: 'sniper_fired',
              enemyId: enemy.id,
              shotIndex: enemy.sniperShotCount,
              hitPlayer,
            });
          }
        }
      } else if (enemy.role === 'crane_builder') {
        // 408 路障投放吊机：提前在 -36m 开始倒计时，空投后解除装甲易伤！
        enemy.z += speed * 0.68 * dt;
        if (!enemy.craneDropped && enemy.z > -36) {
          enemy.craneDropTimer -= dt;
          if (enemy.craneDropTimer <= 0 || enemy.z >= -8) {
            enemy.craneDropped = true;
            enemy.mechanicTriggered = true;
            enemy.mechanicExposedTimer = MECHANIC_COUNTER_RULES.crane_builder.exposedSec;
            const dropLane: 0 | 1 = enemy.x < 0 ? 0 : 1;
            this.spawnProp('container_block', dropLane, enemy.z + 1.5, 320);
            this.addCallout(enemy.x, 2.3, enemy.z, '408 吊机空投路障!', 'red');
          }
        }
      } else if (enemy.role === 'healer_bot') {
        // 200 保洁维修机：寻找 12.5m 内最近受伤友军，发射翠绿维修光束持续回血；累计有效治疗 0.45s 解除稳定护膜并进入 2.0s 易伤！
        enemy.z += (speed + enemy.speed) * dt;
        let healTarget: M1Enemy | null = null;
        let bestDist = 12.5;
        for (const ally of this.enemies) {
          if (ally.dead || ally.id === enemy.id || ally.hp >= ally.maxHp) continue;
          const d = Math.hypot(ally.x - enemy.x, ally.z - enemy.z);
          if (d < bestDist) {
            bestDist = d;
            healTarget = ally;
          }
        }
        if (healTarget) {
          enemy.healTargetId = healTarget.id;
          enemy.healTargetX = healTarget.x;
          enemy.healTargetZ = healTarget.z;
          const healPerSec = this.combatIntensity === 'overclock' ? 175 : 130;
          healTarget.hp = Math.min(healTarget.maxHp, healTarget.hp + healPerSec * dt);
          if (!enemy.mechanicTriggered) {
            enemy.healActiveSec = (enemy.healActiveSec ?? 0) + dt;
            if (enemy.healActiveSec >= 0.45) {
              enemy.mechanicTriggered = true;
              enemy.mechanicExposedTimer = MECHANIC_COUNTER_RULES.healer_bot.exposedSec;
              this.pendingEvents.push({ type: 'shockwave', x: enemy.x, z: enemy.z, color: '#36f59e', radius: 2.0 });
            }
          }
        } else {
          enemy.healTargetId = null;
        }
      } else if (enemy.role === 'cargo_truck') {
        // 503 满载无人货车（G2 完整锁道诱导四段状态机）：approach -> tracking(追踪玩家车道) -> locked(琥珀锁道预警) -> charging(沿锁道高速冲撞并引发AI内讧)
        if (enemy.truckState === 'approach') {
          enemy.z += (speed + 1.0) * dt;
          const early = this.level >= 2 ? 1 : this.patch('patch_truck_early_shift');
          if (early && !enemy.earlyShift && enemy.z > -54) {
            enemy.earlyShift = true;
            enemy.truckTargetLane = playerLaneIdx;
          }
          if (enemy.earlyShift) enemy.x += (LANE_X[enemy.truckTargetLane] - enemy.x) * Math.min(1, dt * 7 * early);
          if (enemy.z > -45) {
            enemy.truckState = 'tracking';
            enemy.chargeTimer = 0.48;
            enemy.truckTargetLane = playerLaneIdx;
          }
        } else if (enemy.truckState === 'tracking') {
          enemy.z += (speed + 0.9) * dt;
          enemy.truckTargetLane = playerLaneIdx;
          const trackX = LANE_X[playerLaneIdx];
          enemy.x += (trackX - enemy.x) * Math.min(1, dt * 10.5);
          enemy.chargeTimer -= dt;
          if (enemy.chargeTimer <= 0) {
            enemy.truckState = 'locked';
            enemy.truckTargetLane = playerLaneIdx;
            enemy.x = LANE_X[playerLaneIdx];
            enemy.truckLockProgress = 0;
            enemy.chargeTimer = 0.62;
            this.pendingEvents.push({
              type: 'truck_locked',
              enemyId: enemy.id,
              targetLane: enemy.truckTargetLane,
              playerX: this.playerX,
            });
            this.addCallout(enemy.x, 2.25, enemy.z, `503 锁死${playerLaneIdx === 0 ? '左' : '右'}道·切道借刀!`, 'gold');
          }
        } else if (enemy.truckState === 'locked') {
          enemy.z += (speed + 0.4) * dt;
          enemy.x = LANE_X[enemy.truckTargetLane];
          enemy.chargeTimer -= dt;
          enemy.truckLockProgress = Math.max(0, Math.min(1, 1 - enemy.chargeTimer / 0.62));
          if (enemy.chargeTimer <= 0) {
            enemy.truckState = 'charging';
            enemy.charging = true;
            enemy.mechanicTriggered = true;
            enemy.mechanicExposedTimer = MECHANIC_COUNTER_RULES.cargo_truck.exposedSec;
            enemy.truckLockProgress = 1;
            this.addCallout(enemy.x, 2.25, enemy.z, '503 无人货车全速冲锋!', 'red');
          }
        } else {
          const past = enemy.z;
          enemy.z += (speed + 22.5) * dt;
          if (
            past <= PLAYER_Z + 0.55 &&
            enemy.z > PLAYER_Z + 0.55 &&
            !isPlayerInLaneHazard(this.playerX, enemy.truckTargetLane)
          )
            this.recordDodge();
          // 撞爆同车道高爆橙核！（无视货车重甲，诱撞爆桶可高效反杀）
          for (const prop of this.props) {
            if (prop.destroyed) continue;
            if (prop.kind === 'fuel_barrel' && Math.abs(prop.x - enemy.x) < 1.6 && Math.abs(prop.z - enemy.z) < 2.2) {
              this.triggerBarrelExplosion(prop, true, 'collision', false, undefined, enemy.id);
              this.damageEnemy(enemy, 420, true, false, undefined, undefined, undefined, 'barrel');
              if (this.friendlyFireVoiceCooldown <= 0) {
                this.friendlyFireVoiceCooldown = 5.5;
                this.combatVoice('friendly_fire');
              }
            } else if (
              prop.kind === 'container_block' &&
              Math.abs(prop.x - enemy.x) < 1.65 &&
              Math.abs(prop.z - enemy.z) < 2.3
            ) {
              prop.destroyed = true;
              this.pendingEvents.push({
                type: 'obstacle_broken',
                x: prop.x,
                z: prop.z,
                kind: 'container_block',
              });
              this.addCallout(prop.x, 2.0, prop.z, '503 撞碎挡道集装箱!', 'gold');
            }
          }
          // 碾碎同车道其他 AI 蜘蛛、200 维修机与 403 盾卫！
          for (const victim of this.enemies) {
            if (victim.dead || victim.id === enemy.id || victim.role === 'cargo_truck') continue;
            if (Math.abs(victim.x - enemy.x) < 1.6 && Math.abs(victim.z - enemy.z) < 2.2) {
              victim.shieldActive = false;
              this.damageEnemy(victim, 360, true, false, undefined, undefined, undefined, 'truck_ram');
              if (victim.dead) {
                this.friendlyFireKills += 1;
                this.pendingEvents.push({
                  type: 'truck_friendly_fire',
                  enemyId: enemy.id,
                  victimRole: victim.role,
                  playerX: this.playerX,
                });
                this.combo += 2;
                this.comboTimer = 3.0;
                if (this.combo > this.maxCombo) this.maxCombo = this.combo;
                this.addCallout(victim.x, 2.1, victim.z, 'AI 内讧！借刀撞碎敌军!', 'gold');
                if (this.friendlyFireVoiceCooldown <= 0) {
                  this.friendlyFireVoiceCooldown = 5.5;
                  this.combatVoice('friendly_fire');
                }
              }
            }
          }
        }
      } else {
        enemy.z += (speed + enemy.speed) * dt;
        stepActSpeciesBehavior(
          enemy,
          dt,
          this.elapsed,
          this.playerX,
          this.arena.conduits.some((c) => c.state === 'active'),
        );
        if (enemy.role === 'volt_leech' && enemy.z >= -30 && enemy.leapProgress !== 1) {
          enemy.leapTargetLane ??= enemy.x < 0 ? 1 : 0;
          const before = enemy.leapProgress ?? 0;
          enemy.leapProgress = Math.min(1, before + dt / 0.96);
          if (before < 0.5 && enemy.leapProgress >= 0.5) {
            enemy.x = LANE_X[enemy.leapTargetLane];
            if (!enemy.mechanicTriggered) {
              enemy.mechanicTriggered = true;
              enemy.mechanicExposedTimer = MECHANIC_COUNTER_RULES.volt_leech.exposedSec;
              this.pendingEvents.push({ type: 'shockwave', x: enemy.x, z: enemy.z, color: '#42eaff', radius: 2.0 });
            }
          }
        } else if (enemy.role === 'capacitor_warden' && enemy.z >= -36 && enemy.z < PLAYER_Z) {
          enemy.wardenPulseProgress = (enemy.wardenPulseProgress ?? 0) + dt / 1.45;
          if (enemy.wardenPulseProgress >= 1) {
            enemy.wardenPulseProgress = 0;
            if (!enemy.mechanicTriggered) {
              enemy.mechanicTriggered = true;
              enemy.mechanicExposedTimer = MECHANIC_COUNTER_RULES.capacitor_warden.exposedSec;
            }
            const lane = laneOf(enemy.x);
            const { centerX, width } = getLaneHazardBounds(lane);
            this.pendingEvents.push({
              type: 'chain_arc',
              x1: enemy.x,
              z1: enemy.z,
              x2: centerX,
              z2: PLAYER_Z,
              source: 'enemy_effect',
            });
            this.pendingEvents.push({ type: 'shockwave', x: centerX, z: PLAYER_Z, color: '#44eeff', radius: width / 2 });
            if (isPlayerInLaneHazard(this.playerX, lane))
              this.damageSquad(4, centerX, PLAYER_Z, 'enemy_swarm', enemy.id, enemy.role);
          }
        }
        if (enemy.role === 'shieldbot' && enemy.shieldActive && enemy.z > -38) {
          if (enemy.shieldLane !== playerLaneSign) {
            enemy.shieldTrackTimer += dt;
            if (enemy.shieldTrackTimer >= 0.85 * (1 - 0.22 * this.patch('patch_shield_fast_track'))) {
              enemy.shieldLane = playerLaneSign;
              enemy.shieldTrackTimer = 0;
            }
          } else {
            enemy.shieldTrackTimer = 0;
          }
          const targetShieldYaw = enemy.shieldLane < 0 ? -0.34 : 0.34;
          enemy.shieldVisualYaw += (targetShieldYaw - enemy.shieldVisualYaw) * Math.min(1, dt * 11);
        }
      }

      const truckHazardHit =
        enemy.role === 'cargo_truck' && (enemy.truckState === 'locked' || enemy.truckState === 'charging')
          ? isPlayerInLaneHazard(this.playerX, enemy.truckTargetLane)
          : Math.abs(enemy.x - this.playerX) < enemy.radius + 0.68;

      if (
        !enemy.dead &&
        enemy.role !== 'sniper_drone' &&
        enemy.z >= PLAYER_Z - 0.55 &&
        enemy.z <= PLAYER_Z + 0.55 &&
        truckHazardHit
      ) {
        enemy.dead = true;
        this.damageSquad(
          enemy.troopDamage,
          enemy.x,
          enemy.z,
          enemy.role === 'cargo_truck' ? 'cargo_truck' : 'enemy_swarm',
          enemy.id,
          enemy.role,
        );
      }
    }

    // 8) 弹道结算（含导弹绕盾优先索敌后排维修/狙击机 + 非法超载金门 + 金色押运车 + 公物监控彩蛋 + Boss 双电容！）
    // 共享无副作用导弹索敌预测，确保竞争道具排序与实际移动轨迹逐比特一致（R5-P1-02）。
    const predictProjectileVx = (p: M1Projectile): number => {
      if (p.kind !== 'missile') return p.vx;
      let tx: number | null = null;
      let bestScore = Infinity;
      for (const e of this.enemies) {
        if (!e.dead && e.z < p.z && e.z > -36 && !this.isPinnedAtMechanicFloor(e)) {
          const priority =
            (e.mechanicExposedTimer ?? 0) > 0
              ? -16
              : e.role === 'healer_bot' || e.role === 'sniper_drone' || e.role === 'crane_builder'
                ? -12
                : 0;
          const sc = p.z - e.z + priority;
          if (sc < bestScore) {
            bestScore = sc;
            tx = e.x;
          }
        }
      }
      if (tx === null && this.boss?.active) {
        if (this.boss.bossKind === 'volt02' && this.boss.phase !== 3) {
          const left = (p.originX ?? p.x) < 0;
          tx = this.boss.phase === 1 ? LANE_X[left ? 0 : 1] : left ? this.boss.podLeftX! : this.boss.podRightX!;
        } else if (this.boss.phase === 2) {
          // 导弹仅锁向与自身发射侧对应的未破电容，保留走位绕盾的必要操作
          const launchLeft = (p.originX ?? p.x) < 0;
          tx =
            launchLeft && !this.boss.capLeftBroken
              ? -2.2
              : !launchLeft && !this.boss.capRightBroken
                ? 2.2
                : this.boss.x;
        } else {
          tx = this.boss.x;
        }
      }
      if (tx === null) return p.vx;
      const desiredVx = Math.max(-14, Math.min(14, (tx - p.x) * 8.5));
      return p.vx + (desiredVx - p.vx) * Math.min(1, dt * 11);
    };

    // 规范化单批弹丸遍历顺序：先按稳定弹丸 ID 排序，仅当 2 枚及以上弹丸竞争同一道具时在竞争槽位内按 (接触时间 t, proj.id) 决定先后（R4-P1-01 / R5-P1-02）。
    const orderProjectileBatch = (batch: M1Projectile[]): M1Projectile[] => {
      const ordered = batch.slice().sort((a, b) => a.id - b.id);
      if (ordered.length > 1 && this.props.length > 0) {
        const propHitList = new Map<number, Array<{ idx: number; t: number; id: number }>>();
        for (let idx = 0; idx < ordered.length; idx += 1) {
          const p = ordered[idx]!;
          if (p.life - dt <= 0) continue;
          const predictedVx = predictProjectileVx(p);
          const nextX = p.x + predictedVx * dt;
          const nextZ = p.z + p.vz * dt;
          const minZ = Math.min(p.z, nextZ);
          const maxZ = Math.max(p.z, nextZ);
          const dz = nextZ - p.z;
          const widthBoost =
            p.kind === 'wave' ? (this.relicLevels.vinyl_pick === 2 ? 1.55 : 1.15) : p.kind === 'flak' ? 0.34 : 0;
          for (const prop of this.props) {
            if (prop.destroyed || prop.kind === 'laser_wall') continue;
            if (
              this.boss?.active &&
              this.boss.phase === 3 &&
              prop.kind === 'fuel_barrel' &&
              (p.source !== 'player' || p.kind === 'missile')
            ) {
              continue;
            }
            if (prop.omegaAnchorCycle !== undefined && prop.omegaAnchorSafeLane !== undefined) {
              const safeLane = prop.omegaAnchorSafeLane;
              const om = this.boss?.bossKind === 'omni99' && this.boss.phase === 4 ? this.boss.omniOmega : null;
              const anchorActiveNow = Boolean(
                om &&
                  om.cycle === prop.omegaAnchorCycle &&
                  om.judgment?.phase === 'charging' &&
                  om.judgment.lane !== safeLane,
              );
              const playerInSafeLane = Math.abs(this.playerX) >= 0.55 && laneOf(this.playerX) === safeLane;
              const shotOrigin = p.originX ?? p.x;
              const shotFromSafeLane = Math.abs(shotOrigin) >= 0.55 && laneOf(shotOrigin) === safeLane;
              const allowedSource = p.source === 'player' || (p.source === 'auto' && p.kind === 'missile');
              if (!anchorActiveNow || !playerInSafeLane || !shotFromSafeLane || !allowedSource) {
                continue;
              }
            }
            if (p.hitIds?.includes(prop.id)) continue;
            const propHitW =
              prop.kind === 'cctv_camera' ? prop.width * 0.95 + widthBoost : prop.width * 0.62 + widthBoost;
            if (maxZ >= prop.z - 0.85 && minZ <= prop.z + 0.85 && Math.abs(nextX - prop.x) < propHitW) {
              let t = 0;
              if (!(p.z >= prop.z - 0.85 && p.z <= prop.z + 0.85) && Math.abs(dz) > 1e-9) {
                const entryZ = dz < 0 ? prop.z + 0.85 : prop.z - 0.85;
                t = Math.max(0, Math.min(1, (entryZ - p.z) / dz));
              }
              let bucket = propHitList.get(prop.id);
              if (!bucket) {
                bucket = [];
                propHitList.set(prop.id, bucket);
              }
              bucket.push({ idx, t, id: p.id });
              break;
            }
          }
        }
        for (const bucket of propHitList.values()) {
          if (bucket.length < 2) continue;
          const slots = bucket.map((item) => item.idx).sort((a, b) => a - b);
          const sorted = bucket
            .slice()
            .sort((a, b) => (a.t !== b.t ? a.t - b.t : a.id - b.id))
            .map((item) => ordered[item.idx]!);
          for (let i = 0; i < slots.length; i += 1) {
            ordered[slots[i]!] = sorted[i]!;
          }
        }
      }
      return ordered;
    };

    // 可追加的确定性弹丸队列：翻门/反击等在同一步新生成的导弹按稳定 ID 立即纳入本步后续结算，每枚仅推进一次（R5-P1-01）；
    // 单弹丸统一经 settleProj 单出口结算，仅在实际发生命中交互且剩余未结算弹丸存在潜在重排（新增道具，或场上存在活跃道具且剩余导弹 >= 1）时
    // 重算剩余批的索敌轨迹与竞争顺序，既覆盖翻门震波/炮台/链闪等全部状态变动（R7-P1-01），又对未命中弹丸保持零额外扫描开销（R7-P2-01）。
    const processedProjectileIds = new Set<number>();
    let pendingProjectileBatch = this.projectiles.slice();
    while (pendingProjectileBatch.length > 0) {
      let remainingInBatch = pendingProjectileBatch.filter((p) => !processedProjectileIds.has(p.id));
      while (remainingInBatch.length > 0) {
        const orderedProjectiles = orderProjectileBatch(remainingInBatch);
        let remainingCount = orderedProjectiles.length;
        let remainingMissiles = 0;
        for (const p of orderedProjectiles) {
          if (p.kind === 'missile') remainingMissiles += 1;
        }
        const hasActiveProp = this.props.some((p) => !p.destroyed && p.kind !== 'laser_wall');
        for (const proj of orderedProjectiles) {
          if (processedProjectileIds.has(proj.id)) continue;
          processedProjectileIds.add(proj.id);
          remainingCount -= 1;
          if (proj.kind === 'missile') remainingMissiles -= 1;
          const prevPropsLen = this.props.length;
          proj.life -= dt;
          if (proj.life <= 0) continue;

          if (proj.kind === 'missile') {
            proj.vx = predictProjectileVx(proj);
          }

          const piercesScenery =
            proj.kind === 'wave' || (proj.kind === 'missile' && proj.source === 'auto' && proj.pierceLeft > 0);
          const prevProjX = proj.x;
          const prevProjZ = proj.z;
          proj.x += proj.vx * dt;
          proj.z += proj.vz * dt;
          // 连续 Z 轴扫掠碰撞区间（CCD），彻底杜绝低帧率下高速子弹穿门或穿怪
          const segMinZ = Math.min(prevProjZ, proj.z);
          const segMaxZ = Math.max(prevProjZ, proj.z);
          const hitsSweptZ = (targetZ: number, halfZ: number) => segMaxZ >= targetZ - halfZ && segMinZ <= targetZ + halfZ;

          const hitWidthBoost =
            proj.kind === 'wave' ? (this.relicLevels.vinyl_pick === 2 ? 1.55 : 1.15) : proj.kind === 'flak' ? 0.34 : 0;
          let consumed = false;
          let interacted = false;

          settleProj: {
      for (const gate of this.gates) {
        if (gate.consumed || gate.kind === 'bribe') continue;
        // 仅红门（<0）或刚翻蓝但尚未超载金化的闸门吃子弹！
        const disguised = gate.revealState === 'disguised';
        const canFlipRed = gate.value < 0;
        const canOverclock = this.canChargeGold(gate);
        if (!canFlipRed && !canOverclock && !disguised) continue;
        // 穿透弹（如新月刃）对同一扇门严格只结算一次命中，杜绝跨帧 3× 重复充门（P1-09）
        if (proj.hitIds?.includes(gate.id)) continue;

        const gateWidth = gate.width * 0.48 + hitWidthBoost * 0.5;
        if (gate.moving && proj.hitIds?.includes(gate.pairId)) continue;
        if (
          gate.moving
            ? Number.isFinite(sweptGateTime(gate, advance, prevProjX, prevProjZ, proj.x, proj.z, gateWidth, 0.72))
            : hitsSweptZ(gate.z, 0.72) && Math.abs(proj.x - gate.x) < gateWidth
        ) {
          interacted = true;
          if (!proj.hitIds) proj.hitIds = [];
          proj.hitIds.push(gate.id);
          gate.hitFlash = 1.0;
          if (gate.moving) proj.hitIds.push(gate.pairId);
          if (disguised) {
            gate.revealHits = (gate.revealHits ?? 0) + 1;
            if (
              (this.stage.actId === 'act3' &&
                ((this.coreBuild === 'missile_turrets' && proj.kind === 'missile') ||
                  (this.coreBuild === 'courier_afterimage' && proj.isCrescent))) ||
              gate.revealHits >= 3 ||
              proj.weaponId === 'sonic_cannon' || proj.modules?.includes('sonic_reveal_mod') ||
              this.relicLevels.mirror_prism ||
              this.weakpointBonus > 1
            )
              this.reveal(
                gate,
                !!this.relicLevels.mirror_prism && gate.revealHits < 3 && proj.weaponId !== 'sonic_cannon',
                true,
                proj.originX ?? proj.x,
                proj.source,
              );
            consumed = !piercesScenery;
            break;
          }
          const gateMult =
            proj.kind === 'dash' || proj.kind === 'wave' || proj.kind === 'missile' || proj.kind === 'flak'
              ? 1.25
              : 0.62;
          const engGateBonus = 1 + this.squad.gateChargeBonus;
          const wrenchLv = this.relicLevels.wrench_14 ?? 0;
          const wrenchMult = wrenchLv >= 2 ? 1.6 : wrenchLv === 1 ? 1.35 : 1.0;
          gate.chargeAccum +=
            proj.damage *
            gateMult *
            engGateBonus *
            wrenchMult *
            (this.overcontrolBurstTimer > 0 ? 1.7 : 1) *
            (canFlipRed ? this.gateTorque : 1) *
            (this.stage.actId === 'act3' && gate.revealState === 'revealed' && this.synergyBuild === 'chain_overload'
              ? 1 + TEMPLE_PROTOCOL.chainBonusPct / 100
              : 1);
          this.resolveGateCharge(gate, proj.x);
          if (!piercesScenery) consumed = true;
          break;
        }
      }
      if (consumed) {
        proj.life = 0;
        break settleProj;
      }

      for (const prop of this.props) {
        if (prop.destroyed || prop.kind === 'laser_wall') continue;
        // G3（P1-02）：Boss P3 反制油桶仅响应玩家主动直射主武器（source === 'player' 且非自动追踪导弹），
        // 彻底拦截所有路侧自动炮台（含熔核重炮堡垒 flak 炮台）自动误爆打断轨道炮！
        if (
          this.boss?.active &&
          this.boss.phase === 3 &&
          prop.kind === 'fuel_barrel' &&
          (proj.source !== 'player' || proj.kind === 'missile')
        ) {
          continue;
        }
        // OMNI Ω 第四阶段奇点过载锚：仅响应已主动切入本轮安全侧（|x|>=0.55 且处于安全道）的有效攻击，
        // 彻底杜绝拉闸后停在中线 x=0 靠霰弹扩散/宽幅弹道/自动炮台无伤自动破锚通关！
        if (prop.omegaAnchorCycle !== undefined && prop.omegaAnchorSafeLane !== undefined) {
          const safeLane = prop.omegaAnchorSafeLane;
          const om = this.boss?.bossKind === 'omni99' && this.boss.phase === 4 ? this.boss.omniOmega : null;
          const anchorActiveNow = Boolean(
            om &&
              om.cycle === prop.omegaAnchorCycle &&
              om.judgment?.phase === 'charging' &&
              om.judgment.lane !== safeLane,
          );
          const playerInSafeLane = Math.abs(this.playerX) >= 0.55 && laneOf(this.playerX) === safeLane;
          const shotOrigin = proj.originX ?? proj.x;
          const shotFromSafeLane = Math.abs(shotOrigin) >= 0.55 && laneOf(shotOrigin) === safeLane;
          const allowedSource = proj.source === 'player' || (proj.source === 'auto' && proj.kind === 'missile');
          if (!anchorActiveNow || !playerInSafeLane || !shotFromSafeLane || !allowedSource) {
            continue;
          }
        }
        if (proj.hitIds?.includes(prop.id)) continue;
        const propHitW =
          prop.kind === 'cctv_camera' ? prop.width * 0.95 + hitWidthBoost : prop.width * 0.62 + hitWidthBoost;
        if (hitsSweptZ(prop.z, 0.85) && Math.abs(proj.x - prop.x) < propHitW) {
          interacted = true;
          if (!proj.hitIds) proj.hitIds = [];
          proj.hitIds.push(prop.id);
          prop.hitFlash = 1.0;
          if (prop.kind === 'surge_pylon') {
            this.countRelic('copper_fuse');
            const hpBefore = prop.hp;
            this.arena.charge(
              prop,
              proj.damage *
                (proj.weaponId === 'arc_coil' || proj.modules?.includes('arc_chain_mod') ? 2 : 1) *
                (this.stage.actId === 'act2' && this.coreBuild === 'missile_turrets'
                  ? 1 + DAM_PROTOCOL.missileBonusPct / 100
                  : 1),
              this.enemies,
              this.boss,
              this.relicLevels.copper_fuse ?? 0,
            );
            if (prop.hp < hpBefore) {
              this.pendingEvents.push({
                type: 'hit_enemy',
                x: prop.x,
                z: prop.z,
                damage: hpBefore - prop.hp,
                crit: prop.hp === 0,
                visualKind: proj.visualKind,
              });
            }
            consumed = !piercesScenery;
            break;
          }
          if (prop.kind === 'mirror_decoy') {
            if ((proj.weaponId === 'sonic_cannon' || proj.modules?.includes('sonic_reveal_mod')) && this.boss) {
              const prevDecoySide = this.boss.eliteState?.decoySide;
              dispelDecoy(this.boss, this.props);
              if (prevDecoySide !== undefined && this.boss.eliteState && this.boss.eliteState.decoySide === undefined) {
                this.pendingEvents.push({
                  type: 'elite_shield_broken',
                  bossInstanceId: this.boss.bossInstanceId,
                  variant: this.boss.eliteState.variant,
                  reason: 'decoy_dispel',
                  playerX: this.playerX,
                  shotOriginX: proj.originX ?? proj.x,
                  attackSource: proj.source,
                  decoySide: prevDecoySide,
                });
              }
            }
            consumed = true;
            break;
          }
          if (prop.kind === 'container_block') this.countRelic('welder_gloves');
          const slagContainerBonus =
            prop.kind === 'container_block' &&
            this.duoSynergy?.id === 'slag_arc' &&
            (proj.kind === 'flak' || proj.kind === 'mech')
              ? 2.0
              : 1.0;
          const mult = (prop.kind === 'weapon_crate' || prop.kind === 'gold_convoy' ? 1.3 : 1.15) * slagContainerBonus;
          prop.hp -=
            proj.damage *
            mult *
            (proj.modules?.includes('heavy_breach_mod') && (prop.kind === 'container_block' || prop.kind === 'weapon_crate') ? 1.35 : 1) *
            (prop.kind === 'breaker_switch' && this.stage.actId === 'act2' && this.coreBuild === 'missile_turrets'
              ? 1 + DAM_PROTOCOL.missileBonusPct / 100
              : 1) *
            (prop.kind === 'container_block'
              ? this.armorBonus * (proj.kind === 'flak' && !this.isRoute ? 1.75 : 1)
              : 1);
          this.pendingEvents.push({
            type: 'hit_enemy',
            x: prop.x,
            z: prop.z,
            damage: proj.damage,
            crit: prop.kind === 'gold_convoy',
            visualKind: proj.visualKind,
          });

          if (prop.hp <= 0) {
            if (prop.kind === 'breaker_switch') {
              this.arena.cut(prop, this.boss, this.stage.actId);
              this.triggerBreakerKey(prop);
              if (this.stage.actId === 'act2' && this.synergyBuild === 'twin_barrages')
                this.barrageWave(prop.x, prop.z);
            } else if (prop.kind === 'fuel_barrel') {
              this.triggerBarrelExplosion(prop, false, proj.source, false, proj.originX ?? proj.x);
            } else if (prop.kind === 'container_block') {
              prop.destroyed = true;
              if ((this.status as string) === 'playing' && this.troopCount > 0) {
                this.recycleArmor();
              }
              this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.35);
              this.pendingEvents.push({
                type: 'obstacle_broken',
                x: prop.x,
                z: prop.z,
                kind: 'container_block',
              });
              this.addCallout(prop.x, 1.9, prop.z, '集装箱爆破!', 'gold');
            } else if (prop.kind === 'gold_convoy') {
              const canRewardConvoy = (this.status as string) === 'playing' && this.troopCount > 0;
              if (!canRewardConvoy) {
                // 场景碰撞先于弹道结算，战败/胜利终态后同帧击破押运车仅保留爆破表现，严禁领取互斥组关闭对侧红门或发放奖励（R3-P2-01 / R4-P2-01）
                prop.destroyed = true;
                this.hitstopTimer = Math.max(this.hitstopTimer, 0.055);
                this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.65);
                this.pendingEvents.push({
                  type: 'obstacle_broken',
                  x: prop.x,
                  z: prop.z,
                  kind: 'gold_convoy',
                });
                this.pendingEvents.push({ type: 'barrel_exploded', x: prop.x, z: prop.z, radius: 6.5 });
                this.pendingEvents.push({
                  type: 'shockwave',
                  x: prop.x,
                  z: prop.z,
                  color: '#ffcf48',
                  radius: 7.5,
                });
              } else if (!this.tryClaimMutexGroup(prop.mutexGroupId, 'prop')) {
                prop.destroyed = true;
              } else {
                prop.destroyed = true;
                this.hitstopTimer = Math.max(this.hitstopTimer, 0.055);
                this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.65);
                this.pendingEvents.push({
                  type: 'obstacle_broken',
                  x: prop.x,
                  z: prop.z,
                  kind: 'gold_convoy',
                });
                this.pendingEvents.push({ type: 'barrel_exploded', x: prop.x, z: prop.z, radius: 6.5 });
                this.pendingEvents.push({
                  type: 'shockwave',
                  x: prop.x,
                  z: prop.z,
                  color: '#ffcf48',
                  radius: 7.5,
                });
                this.reinforce(3, 'gold_convoy');
                this.addOvercontrolCharge(12);
                if (this.stage.gameplayFormatId === 'convoy_heist') {
                  this.intercepted++;
                  this.combo += 5;
                  this.comboTimer = 3;
                  this.maxCombo = Math.max(this.maxCombo, this.combo);
                  this.formatScore += 250;
                  this.spawnProp('weapon_crate', prop.lane, Math.min(prop.z, -6), 65, prop.rewardWeaponId);
                  this.addCallout(prop.x, 2, prop.z, '截获军火箱 · 老兵 +3 · 连击 +5', 'gold');
                } else {
                  this.deployTurret(prop.lane === 0 ? -1 : 1, 24);
                  this.grantRelic('击破金色押运车 · 夺得', prop.x, prop.z);
                  this.grantRelic('押运车暗舱 · 追加', prop.x, prop.z - 0.8);
                }
                this.syncMechPromotion();
              }
            } else if (prop.kind === 'cctv_camera') {
              prop.destroyed = true;
              this.pendingEvents.push({
                type: 'obstacle_broken',
                x: prop.x,
                z: prop.z,
                kind: 'cctv_camera',
              });
              if ((this.status as string) === 'playing' && this.troopCount > 0) {
                this.camerasBroken += 1;
                this.addOvercontrolCharge(12);
                this.setOverclock(5, true);
                this.combatVoice('camera_broken');
                this.grantRelic('拆掉监控探头 · 捡到', prop.x, prop.z);
              }
            } else if (prop.kind === 'weapon_crate') {
              this.openWeaponCrate(prop, true);
            }
          }
          if (!piercesScenery) consumed = true;
          break;
        }
      }
      if (consumed) {
        proj.life = 0;
        break settleProj;
      }

      // 致死/通关终态阻断后续弹丸对首领与敌兵的命中及解放结算；开箱 choosing 延迟至本步全部弹丸结算后统一生效（R3-P1-01）
      const curStatus = this.status as string;
      if (curStatus === 'defeat' || curStatus === 'victory') {
        proj.life = 0;
        break settleProj;
      }

      if (
        !this.isRoute &&
        this.boss?.active &&
        typeof this.boss.phase === 'number' &&
        this.hitEncounter(this.boss, proj, prevProjX, prevProjZ)
      ) {
        interacted = true;
        proj.life = 0;
        break settleProj;
      }
      // 命中横跨整条走廊的 ROUTE-01 巨型龙门主机（二阶段支持精准打爆左/右散热电容舱！）
      if (
        this.boss &&
        this.boss.active &&
        (this.boss.phase === 1 || this.boss.phase === 2 || this.boss.phase === 3) &&
        this.isRoute &&
        hitsSweptZ(this.boss.z, 1.9)
      ) {
        const b = this.boss;
        const hitSide: 'left' | 'right' = proj.x < 0 ? 'left' : 'right';
        const hitSign: -1 | 1 = proj.x < 0 ? -1 : 1;

        if (b.phase === 2) {
          // G3 严格独立双电容与物理位置一致的偏转盾阻挡（直接消费确定性 shieldVisualX，杜绝低帧率视听脱节）：
          const shieldCoversSide =
            hitSign < 0
              ? b.shieldVisualX <= -BOSS_SHIELD_ACTIVE_THRESHOLD
              : b.shieldVisualX >= BOSS_SHIELD_ACTIVE_THRESHOLD;
          const shielded = b.stunTimer <= 0 && shieldCoversSide;
          const sideIntact = hitSide === 'left' ? !b.capLeftBroken : !b.capRightBroken;
          if (shielded) {
            if (proj.kind === 'missile' && sideIntact) {
              this.damageBossCapacitor(hitSide, proj.damage * 0.2, proj.kind, proj.source);
              this.applyBossDamage(proj.damage * 0.12, false, proj.kind);
              this.pendingEvents.push({
                type: 'hit_enemy',
                x: hitSide === 'left' ? -2.2 : 2.2,
                z: b.z + 1.2,
                damage: proj.damage * 0.2,
                crit: false,
                shielded: true,
                visualKind: proj.visualKind,
              });
            } else {
              this.applyBossDamage(proj.damage * 0.1, false, proj.kind);
              this.pendingEvents.push({
                type: 'hit_enemy',
                x: proj.x,
                z: b.z + 1.4,
                damage: proj.damage * 0.1,
                crit: false,
                shielded: true,
                visualKind: proj.visualKind,
              });
            }
            if (this.shieldHintCooldown <= 0) {
              this.syncTactic();
              const hint = getBossShieldBlockCallout(b, hitSide);
              if (hint) {
                this.shieldHintCooldown = 1.6;
                this.addCallout(proj.x, 2.2, b.z + 1.5, hint.text, hint.tone, 'boss_tactic', getBossTacticStateKey(b));
              }
            }
          } else if (sideIntact) {
            this.damageBossCapacitor(hitSide, proj.damage * 1.15, proj.kind, proj.source);
            this.applyBossDamage(proj.damage * (b.stunTimer > 0 ? 1.35 : 0.72), true, proj.kind);
            this.pendingEvents.push({
              type: 'hit_enemy',
              x: hitSide === 'left' ? -2.2 : 2.2,
              z: b.z + 1.0,
              damage: proj.damage,
              crit: true,
              visualKind: proj.visualKind,
            });
          } else {
            // 该侧电容已毁：不再跨侧自动转伤，仅造成少量外壳擦伤并复用统一战术提示！
            this.applyBossDamage(proj.damage * 0.18, false, proj.kind);
            this.pendingEvents.push({
              type: 'hit_enemy',
              x: proj.x,
              z: b.z + 1.2,
              damage: proj.damage * 0.18,
              crit: false,
              shielded: true,
              visualKind: proj.visualKind,
            });
            if (this.shieldHintCooldown <= 0) {
              this.syncTactic();
              const hint = getBossShieldBlockCallout(b, hitSide);
              if (hint) {
                this.shieldHintCooldown = 1.4;
                this.addCallout(proj.x, 2.2, b.z + 1.3, hint.text, hint.tone, 'boss_tactic', getBossTacticStateKey(b));
              }
            }
          }
        } else {
          const mult = b.stunTimer > 0 ? 1.45 : b.phase === 3 ? 1.18 : 1.0;
          this.applyBossDamage(proj.damage * mult, b.phase === 3 || b.stunTimer > 0, proj.kind);
          this.pendingEvents.push({
            type: 'hit_enemy',
            x: proj.x * 0.5,
            z: b.z + 1.2,
            damage: proj.damage * mult,
            crit: b.phase === 3,
            visualKind: proj.visualKind,
          });
        }

        interacted = true;
        proj.life = 0;
        break settleProj;
      }

      for (const enemy of this.enemies) {
        if (enemy.dead) continue;
        if (proj.hitIds?.includes(enemy.id)) continue;
        if (
          hitsSweptZ(enemy.z, enemy.radius + 0.42) &&
          Math.abs(proj.x - enemy.x) < enemy.radius + 0.35 + hitWidthBoost
        ) {
          interacted = true;
          if (!proj.hitIds) proj.hitIds = [];
          proj.hitIds.push(enemy.id);
          const shieldDamage = proj.damage * (proj.modules?.includes('heavy_breach_mod') ? 1.35 : 1);
          const arcBreaksCoilShield =
            enemy.species === 'coil_sentinel' &&
            (proj.weaponId === 'arc_coil' || Boolean(proj.modules?.includes('arc_chain_mod')));
          if (
            enemy.role === 'shieldbot' &&
            enemy.shieldActive &&
            !arcBreaksCoilShield &&
            isShieldFacingProjectile(enemy, proj) &&
            proj.kind !== 'wave' &&
            proj.kind !== 'missile'
          ) {
            const isHeavyPierce = proj.kind === 'flak' || proj.kind === 'mech';
            const slagShred = (isHeavyPierce && this.duoSynergy?.id === 'slag_arc' ? 2.0 : 1.0) * (this.overcontrolBurstTimer > 0 ? 2.0 : 1.0);
            this.countRelic('welder_gloves');
            const chipDmg = shieldDamage * this.armorBonus * (isHeavyPierce ? 0.3 : 0.1);
            const prevHp = enemy.hp;
            enemy.hp = Math.max(0, prevHp - chipDmg);
            const actualChipDmg = Math.max(0, prevHp - enemy.hp);
            enemy.shieldHp = Math.max(0, enemy.shieldHp - shieldDamage * (isHeavyPierce ? 0.65 : 0.2) * slagShred);
            enemy.hitFlash = 0.45;
            this.pendingEvents.push({
              type: 'hit_enemy',
              enemyId: enemy.id,
              visualKind: proj.visualKind,
              x: enemy.x,
              z: enemy.z + 0.65,
              damage: actualChipDmg,
              crit: false,
              shielded: true,
            });
            if (enemy.shieldHp <= 0) {
              enemy.shieldActive = false;
              this.pendingEvents.push({
                type: 'shockwave',
                x: enemy.x,
                z: enemy.z,
                color: '#ff8a24',
                radius: 3.4,
              });
              this.pendingEvents.push({
                type: 'obstacle_broken',
                x: enemy.x,
                z: enemy.z,
                kind: 'shield_plate',
              });
              this.addCallout(enemy.x, 2.0, enemy.z, `${getActSpeciesDisplayName(enemy.species, enemy.role)}破盾!`, 'gold');
            }
            if (enemy.hp <= 0) this.killEnemy(enemy, proj.source, proj.originX ?? proj.x);
          } else {
            if (enemy.role === 'shieldbot') this.countRelic('welder_gloves');
            const isFrontShieldHit =
              enemy.role === 'shieldbot' && enemy.shieldActive && isShieldFacingProjectile(enemy, proj);
            const isArcFrontBreak = arcBreaksCoilShield && isFrontShieldHit;
            const isFlankCrit = enemy.role === 'shieldbot' && enemy.shieldActive && !isArcFrontBreak;
            const flankMult = this.mutator.id === 'shield_lockdown' ? 2.6 : 2.25;
            const speciesHit = evaluateActSpeciesHit(enemy, proj, this.playerX, this.dashShieldTimer > 0);
            const effectiveBaseMult = isFlankCrit
              ? (speciesHit.replacesFlankMult
                  ? speciesHit.multiplier
                  : speciesHit.noFlankStack
                    ? Math.max(flankMult, speciesHit.multiplier)
                    : flankMult * speciesHit.multiplier) *
                (1 + 0.45 * this.patch('patch_shield_fast_track'))
              : speciesHit.multiplier;
            const dmg =
              proj.damage *
              effectiveBaseMult *
              (enemy.role === 'shieldbot' ? this.armorBonus : 1) *
              (proj.modules?.includes('sonic_reveal_mod') && (enemy.isDecoy || enemy.role === 'prism_weaver' || isFlankCrit) ? 1.15 : 1);
            if (speciesHit.shatteredEffect === 'coil_overload') {
              this.pendingEvents.push({ type: 'shockwave', x: enemy.x, z: enemy.z, color: '#3ae8ff', radius: 3.1 });
              this.addCallout(enemy.x, 2.0, enemy.z, '电弧击穿绝缘盾!', 'cyan');
            } else if (speciesHit.shatteredEffect === 'mirage_shatter') {
              this.pendingEvents.push({ type: 'shockwave', x: enemy.x, z: enemy.z, color: '#ff52b8', radius: 2.6 });
            }
            if (isFlankCrit && speciesHit.shatteredEffect !== 'coil_overload') {
              enemy.shieldHp = Math.max(0, enemy.shieldHp - shieldDamage * 0.9);
              if (enemy.shieldHp <= 0) {
                enemy.shieldActive = false;
                this.pendingEvents.push({
                  type: 'obstacle_broken',
                  x: enemy.x,
                  z: enemy.z,
                  kind: 'shield_plate',
                });
                this.addCallout(enemy.x, 2.0, enemy.z, '绕侧破盾!', 'cyan');
              }
            }
            this.damageEnemy(
              enemy,
              dmg,
              isFlankCrit ||
                isArcFrontBreak ||
                proj.kind === 'mech' ||
                proj.kind === 'flak' ||
                proj.kind === 'wave' ||
                proj.kind === 'missile',
              true,
              proj.kind,
              proj,
            );
            // 追踪微导弹命中附带 2.6m 爆破溅射：与链闪保持一致，从弹丸原始基础伤害起算并独立按各溅射目标自身物种/护甲结算，严禁继承主目标侧击/物种倍率
            if (proj.kind === 'missile') {
              const splashRawBase = proj.damage * 0.58;
              for (const splashTarget of this.enemies) {
                if (splashTarget.dead || splashTarget.id === enemy.id) continue;
                if (Math.hypot(splashTarget.x - enemy.x, splashTarget.z - enemy.z) <= 2.6) {
                  const splashSpecies = evaluateActSpeciesHit(
                    splashTarget,
                    proj,
                    this.playerX,
                    this.dashShieldTimer > 0,
                    true,
                  );
                  this.damageEnemy(
                    splashTarget,
                    splashRawBase * splashSpecies.multiplier,
                    false,
                    false,
                    undefined,
                    undefined,
                    proj.visualKind,
                    'missile_splash',
                  );
                }
              }
            }
          }
          if (proj.pierceLeft > 0) proj.pierceLeft -= 1;
          else {
            proj.life = 0;
            break;
          }
        }
      }
          } // end settleProj
          if (
            interacted &&
            remainingCount >= 2 &&
            (this.props.length !== prevPropsLen || (hasActiveProp && remainingMissiles > 0))
          ) {
            break;
          }
        }
        remainingInBatch = pendingProjectileBatch.filter((p) => !processedProjectileIds.has(p.id));
      }
      pendingProjectileBatch = this.projectiles.filter((p) => !processedProjectileIds.has(p.id));
    }

    // 统一在当前固定模拟步全部弹丸结算完毕后切入军火箱 choosing 态，确保同帧弹丸命中与数组遍历顺序彻底无关（R3-P1-01）
    if (this.pendingCrateChoice) {
      if ((this.status as string) === 'playing' && this.troopCount > 0) {
        this.status = 'choosing';
        this.freezeSteeringState();
      } else if ((this.status as string) !== 'choosing') {
        this.pendingCrateChoice = null;
      }
    }

    if (
      (this.status as string) === 'playing' &&
      (this.arena.conduits.length || this.arena.pylons.length || this.arena.relays.length || this.arena.slowTimer)
    )
      this.arena.advance(dt, advance, this.playerX, this.props, prevX);
    this.advanceTrainingDrill(dt);
    this.projectiles = this.projectiles.filter((p) => p.life > 0 && p.z > -54 && p.z < 10);
    this.gates = this.gates.filter((g) => !g.consumed && g.z < 6.5);
    this.props = this.props.filter((p) => !p.destroyed && p.z < 6.5);
    this.enemies = this.enemies.filter((e) => !e.dead && e.z < 6.5);
  }

  private getFormation(): M1Formation {
    const mechs = this.mechCount;
    const remaining = Math.max(0, this.troopCount - mechs * 12);
    const maxVis = mechs > 0 ? 4 : 7;
    const soldiers =
      this.troopCount <= 0 ? 0 : Math.min(maxVis, Math.max(mechs > 0 ? 2 : 1, Math.ceil(remaining * 0.65)));
    return { totalTroops: this.troopCount, mechs, soldiers };
  }

  /** 只读战场状态，HUD 的采样频率不影响固定步长仿真。 */
  private getStageFormat(progress: number): M1Snapshot['stageFormat'] {
    const { gameplayFormatId: id, gameplayFormatTag: tag } = this.stage;
    const distances = this.stage.beatDistances;
    const index = Math.max(0, this.beatsFired.lastIndexOf(true));
    const start = distances[index]!;
    const beat = index + (this.scrollDistance - start) / ((distances[index + 1] ?? this.stage.runDistance) - start);
    let meterLabel: string | undefined;
    let meterRatio = progress;
    let value: string | undefined;
    let activeAlert: string | null = null;
    switch (id) {
      case 'gate_blitz':
        meterLabel = '破闸连击热度';
        meterRatio = this.gateHeat;
        value = '射速 +' + Math.round(24 * meterRatio) + '%';
        if (!this.boss && beat >= 11) activeAlert = '三道激光哨 · 交替切道';
        break;
      case 'convoy_heist': {
        const truck = this.props.find((p) => p.kind === 'gold_convoy' && !p.destroyed);
        meterLabel = '军火押运车';
        meterRatio = truck ? 1 - truck.hp / truck.maxHp : this.intercepted / 2;
        value = '截获 ' + this.intercepted + '/2';
        if (truck) {
          const seconds = (PLAYER_Z - truck.z) / (this.roadSpeed * CONVOY_SPEED_RATIO);
          activeAlert =
            (truck.lane ? '右' : '左') +
            '道拦截 ' +
            Math.round(meterRatio * 100) +
            '% · 剩余 ' +
            seconds.toFixed(1) +
            ' 秒';
        }
        break;
      }
      case 'grid_breaker': {
        meterLabel = '雷网充能';
        const pillar = this.arena.pylons[0];
        meterRatio = pillar?.charge ?? 0;
        value = '断电 ' + this.breakersCut + ' · 雷网 ' + this.discharges;
        const danger = this.arena.conduits.find((c) => c.state === 'warning' || c.state === 'active');
        if (danger) activeAlert = (danger.lane ? '右' : '左') + '道通电 · 击破断路器';
        break;
      }
      case 'adaptive_scan':
        meterLabel = 'VOLT-02 行为扫描';
        // 首轮推送时短暂保留满格，随后显示第 3 到第 7 波之间的第二轮扫描。
        if (!this.beatsFired[3]) meterRatio = beat / 3;
        else if (this.beatsFired[7] || beat < 3.15) meterRatio = 1;
        else meterRatio = (beat - 3) / 4;
        if (this.hotfix) activeAlert = this.hotfix.title;
        else if (!this.beatsFired[7] && meterRatio >= 0.85) activeAlert = '即将下发反制补丁';
        break;
      case 'mirage_audit':
        meterLabel = '验真连破';
        meterRatio = Math.min(1, this.auditStreak / 5);
        value = this.auditStreak + ' 连破 · 累计 ' + this.miragesRevealed;
        if (this.gates.some((g) => g.revealState === 'disguised')) activeAlert = '点射验真 · 识破后加速翻门';
        break;
      case 'mirror_relay': {
        const next = RELAY_BEATS.findIndex((i) => !this.beatsFired[i]);
        const last = RELAY_BEATS[next - 1] ?? 0;
        meterLabel = '伙伴接力';
        meterRatio = next < 0 ? 1 : (beat - last) / (RELAY_BEATS[next]! - last);
        value = next < 0 ? '全员已接力' : RELAY_NAMES[RELAY_ORDER[next]!] + ' ' + Math.round(100 * meterRatio) + '%';
        activeAlert = this.arena.relays[0]?.label ?? this.hotfix?.title ?? null;
        break;
      }
    }
    meterRatio = Math.min(1, Math.max(0, meterRatio));
    return {
      id,
      tag,
      hasMechanicMeter: meterLabel !== undefined,
      meterLabel: meterLabel ?? '关卡进度',
      meterRatio,
      meterValueText: value ?? Math.round(100 * meterRatio) + '%',
      activeAlert,
    };
  }

  /** 评估跨道滑步是否响应真实威胁或主动切向战术目标（纯只读评分观测，零副作用） */
  private isPurposefulLaneSwitch(fromLane: 0 | 1, toLane: 0 | 1): boolean {
    if (this.boss?.active) {
      if (this.boss.railTelegraphLane === fromLane) return true;
      if (this.boss.ringAttack?.phase === 'charging' && this.boss.ringAttack.lane === fromLane) return true;
      if (this.boss.omniOmega?.judgment?.phase === 'charging' && this.boss.omniOmega.judgment.lane === fromLane)
        return true;
      if (
        this.boss.omniOmega?.anchorLane === toLane &&
        this.boss.omniOmega.judgment?.phase === 'charging' &&
        this.boss.omniOmega.judgment.lane !== toLane
      )
        return true;
      if (this.boss.eliteState?.lockedLane === fromLane) return true;
      if ((this.boss.bossKind === 'route01' || this.boss.bossKind === 'volt02') && this.boss.phase === 2) {
        if ((toLane === 0 && !this.boss.capLeftBroken) || (toLane === 1 && !this.boss.capRightBroken)) return true;
      }
      if (this.boss.bossKind === 'volt02') {
        for (const b of this.arena.balls) if (b.z > -12 && b.z < 2.2 && laneOf(b.x) === fromLane) return true;
        for (const z of this.arena.storms) if (!z.struck && z.progress > 0.2 && laneOf(z.x) === fromLane) return true;
      }
      if (this.boss.bossKind === 'omni99' && this.boss.metaPlaque?.active) {
        if (laneOf(this.boss.metaPlaque.sealX) === toLane) return true;
      }
    }
    for (const c of this.arena.conduits) {
      if ((c.state === 'warning' || c.state === 'active') && c.lane === fromLane) return true;
    }
    for (const p of this.props) {
      if (p.destroyed || p.z < -28 || p.z > PLAYER_Z + 1.2) continue;
      if (p.lane === fromLane && (p.kind === 'laser_wall' || p.kind === 'container_block') && p.z > -16) return true;
      if (
        p.lane === toLane &&
        (p.kind === 'breaker_switch' ||
          p.kind === 'weapon_crate' ||
          p.kind === 'gold_convoy' ||
          p.kind === 'fuel_barrel')
      ) {
        return true;
      }
    }
    for (const py of this.arena.pylons) {
      if (!py.discharged && py.z > -28 && py.z < PLAYER_Z + 0.8 && laneOf(py.x) === toLane) return true;
    }
    for (const g of this.gates) {
      if (!g.consumed && g.z > -32 && g.z < PLAYER_Z + 0.6 && g.lane === toLane) return true;
    }
    for (const e of this.enemies) {
      if (e.dead || e.z < -28 || e.z > PLAYER_Z + 1.2) continue;
      if (
        (e.role === 'cargo_truck' && (e.truckState === 'locked' || e.truckState === 'charging') && e.truckTargetLane === fromLane) ||
        (e.role === 'sniper_drone' && e.sniperTargetLane === fromLane && e.sniperLockProgress > 0.1) ||
        (e.role === 'audit_turret_drone' && e.auditTargetLane === fromLane)
      ) {
        return true;
      }
    }
    return false;
  }

  private collectLiveTelemetryCounts(): TelemetryLiveCounts {
    let aliveEnemies = 0;
    let actExclusiveEnemies = 0;
    for (const e of this.enemies) {
      if (e.dead) continue;
      aliveEnemies += 1;
      if (
        e.role === 'volt_leech' ||
        e.role === 'capacitor_warden' ||
        e.role === 'prism_weaver' ||
        e.role === 'audit_turret_drone'
      ) {
        actExclusiveEnemies += 1;
      }
    }
    let activeGates = 0;
    for (const g of this.gates) {
      if (!g.consumed) activeGates += 1;
    }
    let activeProps = 0;
    for (const p of this.props) {
      if (!p.destroyed) activeProps += 1;
    }
    const activeArenaHazards =
      this.arena.conduits.length +
      this.arena.pylons.length +
      this.arena.balls.length +
      this.arena.storms.length +
      this.arena.relays.length;

    return {
      tick: this.tick,
      aliveEnemies,
      actExclusiveEnemies,
      activeGates,
      activeProps,
      activeArenaHazards,
      projectiles: this.projectiles.length,
      turrets: this.turrets.length,
    };
  }

  private recordTelemetryStep(dt: number, hitstopActive: boolean): void {
    this.telemetry.recordFixedStep({
      ...this.collectLiveTelemetryCounts(),
      dt,
      inRunPhase: this.status === 'playing' && !this.boss?.active,
      hitstopActive,
    });
  }

  getSnapshot(calloutsOverride?: readonly M1Callout[]): M1Snapshot {
    const capBreaks = (this.boss?.capLeftBroken ? 1 : 0) + (this.boss?.capRightBroken ? 1 : 0);
    // 3-3 继承战役快速拆环会自然减少额外蜘蛛/激光得分，将门槛系数校准至 1.015（同时保持独立局 3-3 23–35% S 率，M-01 / P1-06）
    const inheritedScoreScale = this.campaignProgression
      ? this.stage.id === '3-3'
        ? 1.015
        : this.stage.actId === 'act3'
          ? 1.03
          : this.stage.actId === 'act2'
            ? 1.04
            : this.stage.id === '1-2'
              ? 1.04
              : 1.0
      : 1.0;
    const scoreBreakdown = evaluateBattleScore({
      isRoute: this.isRoute,
      status: this.status,
      kills: this.kills,
      gatesFlipped: this.gatesFlipped,
      barrelsExploded: this.barrelsExploded,
      friendlyFireKills: this.friendlyFireKills,
      bossRailDodges: this.bossRailDodges,
      bossRailInterrupts: this.bossRailInterrupts,
      capBreaks,
      relicsCount: this.relicsCollected.length,
      troopCount: this.troopCount,
      damageTakenCount: this.damageTakenCount,
      bossHitsTaken: this.bossHitsTaken,
      formatScore: this.formatScore,
      metroScore: this.metroScore,
      dodges: this.dodges,
      parryCount: this.parryCount,
      breakersCut: this.breakersCut,
      miragesRevealed: this.playerMiragesRevealed,
      purposefulDashes: this.purposefulDashes,
      emptyDashes: this.emptyDashes,
      overcontrolBurstsUsed: this.overcontrolBurstsUsed,
      sRankScoreThreshold: Math.round(this.stage.sRankScoreThreshold * inheritedScoreScale),
      aRankScoreThreshold: Math.round(this.stage.aRankScoreThreshold * inheritedScoreScale),
    });
    const score = scoreBreakdown.totalScore;
    const rank = scoreBreakdown.rank;
    const segment: 1 | 2 | 3 =
      this.scrollDistance >= this.stage.checkpointDistances[1]!
        ? 3
        : this.scrollDistance >= this.stage.checkpointDistances[0]!
          ? 2
          : 1;

    let rawProgress: number;
    if (this.boss) {
      if (!this.boss.active || this.boss.phase === 'liberating') {
        rawProgress = 1.0;
      } else if (this.boss.bossKind === 'omni99') {
        if (this.boss.phase === 'to_phase4') {
          rawProgress = 0.92 + this.boss.phaseProgress * 0.01;
        } else if (this.boss.phase === 4 && this.boss.omniOmega) {
          const omRatio = 1 - this.boss.omniOmega.hp / Math.max(1, this.boss.omniOmega.maxHp);
          rawProgress = 0.93 + omRatio * 0.065;
        } else {
          const preOmegaRatio = 1 - this.boss.hp / Math.max(1, this.boss.maxHp);
          rawProgress = 0.78 + preOmegaRatio * 0.14;
        }
      } else {
        rawProgress = 0.78 + (1 - this.boss.hp / Math.max(1, this.boss.maxHp)) * 0.22;
      }
    } else {
      rawProgress = Math.min(0.78, (this.scrollDistance / this.stage.runDistance) * 0.78);
    }
    let progress: number;
    if (this.trainingDrill) {
      progress = rawProgress;
    } else {
      this.maxStageProgress = Math.max(this.maxStageProgress, rawProgress);
      progress = this.maxStageProgress;
    }

    const weaponLabel = getWeaponDisplayName(this.weaponId);
    const buildLabel = this.duoSynergy?.title ??
      (this.coreBuild ? getProtocolOptionById(this.coreBuild, this.stage.actId).title : null);

    const timeScale =
      this.boss &&
      this.boss.active &&
      (this.boss.phase === 'entering' ||
        this.boss.phase === 'to_phase2' ||
        this.boss.phase === 'to_phase3' ||
        this.boss.phase === 'to_phase4' ||
        this.boss.phase === 'liberating')
        ? this.boss.phase === 'liberating'
          ? 0.2
          : 0.28
        : 1.0;

    const liberationBlend = this.boss ? this.boss.liberationBlend : this.status === 'victory' ? 1 : 0;
    const bossAlarm = this.boss && this.boss.active && this.boss.phase !== 'liberating' ? 1 : 0;

    const relicSummaries: M1RelicSummary[] = RUN_RELIC_DEFS.filter((r) => (this.relicLevels[r.id] ?? 0) > 0).map(
      (r) => ({
        id: r.id,
        name: r.name,
        level: this.relicLevels[r.id] ?? 1,
        triggers: this.relicTriggers[r.id] ?? 0,
        shortEffect: (this.relicLevels[r.id] ?? 1) >= 2 ? r.lv2Desc : r.shortEffect,
      }),
    );

    const a = this.arena;
    if (this.summary.recentKeyEvents.length && this.elapsed - this.summary.recentKeyEvents[0]!.elapsedSec > 6)
      this.summary = this.damage.summarize(this.elapsed);
    let bossSnapshot: M1BossState | null = null;
    if (this.boss) {
      bossSnapshot = { ...this.boss };
      // 公开快照单向兼容层：OMNI 引擎内由独立 ringAttack 驱动，快照仍派生旧轨道炮只读字段供既有战术模拟观察封道方向
      if (this.boss.bossKind === 'omni99') {
        bossSnapshot.railTelegraphLane =
          this.boss.omniOmega?.judgment?.phase === 'charging'
            ? this.boss.omniOmega.judgment.lane
            : this.boss.ringAttack?.phase === 'charging'
              ? this.boss.ringAttack.lane
              : null;
        bossSnapshot.railTelegraphProgress =
          this.boss.omniOmega?.judgment?.phase === 'charging'
            ? this.boss.omniOmega.judgment.progress
            : this.boss.ringAttack?.phase === 'charging'
              ? this.boss.ringAttack.progress
              : 0;
        if (this.boss.ringAttack) bossSnapshot.ringAttack = { ...this.boss.ringAttack };
        if (this.boss.omniOmega) {
          bossSnapshot.omniOmega = {
            ...this.boss.omniOmega,
            judgment: this.boss.omniOmega.judgment ? { ...this.boss.omniOmega.judgment } : null,
          };
        }
      }
    }
    const snapshot: M1Snapshot = {
      stageFormat: this.getStageFormat(progress),
      carryOverBadge: this.carryOverBadge,
      workshopLevels: this.activeWorkshopLevels,
      earnedAchievements: [],
      stageId: this.stage.id,
      actId: this.stage.actId,
      runMode: this.config.mode,
      runId: this.runId,
      breakersCut: this.breakersCut,
      miragesRevealed: this.miragesRevealed,
      ascensionLevel: this.level,
      combatIntensity: this.combatIntensity,
      warningScale: this.warningScale,
      initialTargetedPatches: [...this.initialTargetedPatches],
      challengeId: this.challengeId,
      rulesetVersion: this.configRulesetVersion,
      contentVersion: this.configContentVersion,
      activeTargetedPatches: this.patches,
      mitigatedPatch: this.config.mitigatedPatch,
      activeUltimateMods: this.mods,
      hotfixBanner: this.hotfix,
      damageSummary: this.summary,
      arcDrone: a.drone,
      activeRelays: a.relays,
      arcConduits: a.conduits,
      surgePylons: a.pylons,
      ballLightnings: a.balls,
      stormZones: a.storms,
      permanentWeaponId: this.permanentWeapon,
      pendingCrateChoice: this.pendingCrateChoice && { ...this.pendingCrateChoice },
      weaponModules: this.weaponModules,
      dashShieldTimer: this.dashShieldTimer,
      overclocked: this.overclockTimer > 0,
      metroUses: this.metroUses,
      status: this.status,
      runSeed: this.runSeed,
      startingSquadId: this.startingSquadId,
      debugTainted: this.debugTainted,
      mutator: this.mutator,
      segment,
      checkpointTier: this.checkpointTier,
      elapsed: this.elapsed,
      progress,
      scrollDistance: this.scrollDistance,
      timeScale,
      bossAlarm,
      liberationBlend,
      playerX: this.playerX,
      targetX: this.targetX,
      playerTilt: this.playerTilt,
      currentLane: this.playerX < 0 ? 0 : 1,
      troopCount: this.troopCount,
      peakTroops: this.peakTroops,
      formation: this.getFormation(),
      weaponId: this.weaponId,
      weaponLabel,
      buildLabel,
      coreBuild: this.coreBuild,
      synergyBuild: this.synergyBuild,
      duoSynergy: this.duoSynergy,
      chosenProtocol: this.synergyBuild ?? this.coreBuild,
      protocolChoices: this.protocolChoices,
      eventBanner: this.eventBanner ? { ...this.eventBanner } : null,
      encounterHistory: this.director.getHistory(),
      relicsCollected: this.relicsCollected,
      relicSummaries,
      relicMaxConversions: this.relicMaxConversions,
      mutexResolvedGroups: Array.from(this.resolvedMutexGroups),
      estopCharges: this.estopCharges,
      rockBoostTimer: this.rockBoostTimer,
      moduleBoostTimer: this.moduleBoostTimer,
      parryCount: this.parryCount,
      camerasBroken: this.camerasBroken,
      friendlyFireKills: this.friendlyFireKills,
      bribeAccepted: this.bribeAccepted,
      bribeRejected: this.bribeRejected,
      aegisCharges: this.aegisCharges,
      damageTakenCount: this.damageTakenCount,
      bossHitsTaken: this.bossHitsTaken,
      gatesSpawnedPairs: this.gatesSpawnedPairs,
      bossRailFires: this.bossRailFires,
      bossRailInterrupts: this.bossRailInterrupts,
      bossRailTurretInterrupts: this.bossRailTurretInterrupts,
      bossRailDodges: this.bossRailDodges,
      score,
      defeatCause: this.defeatCause,
      dashReadyRatio: 1 - Math.min(1, this.dashCooldown / this.getDashCooldownDuration()),
      dashFlash: this.dashFlash,
      overclockTimer: this.overclockTimer,
      overclockDuration: this.overclockDuration,
      overcontrolCharge: Math.round(this.overcontrolCharge * 10) / 10,
      overcontrolReady: this.overcontrolCharge >= OVERCONTROL_BURST_CHARGE_MAX - 1e-6 && this.overcontrolBurstTimer <= 0,
      overcontrolBurstTimer: this.overcontrolBurstTimer,
      overcontrolBurstDuration: this.overcontrolBurstDuration,
      overcontrolBurstsUsed: this.overcontrolBurstsUsed,
      balanceRampFactor: Math.round(this.getBalanceRampFactor() * 1000) / 1000,
      troopDpsScale: Math.round(this.getTroopDpsScale() * 1000) / 1000,
      hitstopTimer: this.hitstopTimer,
      shakeTrauma: this.shakeTrauma,
      damageFlash: this.damageFlash,
      invulnTimer: this.invulnTimer,
      protectionKind: this.protectionKind,
      protectionRatio: this.invulnTimer > 0 ? this.invulnTimer / this.protectionDuration : 0,
      kills: this.kills,
      gatesFlipped: this.gatesFlipped,
      turretsDeployed: this.turretsDeployed,
      barrelsExploded: this.barrelsExploded,
      dashesUsed: this.dashesUsed,
      combo: this.combo,
      maxCombo: this.maxCombo,
      boss: bossSnapshot,
      gates: this.gates,
      enemies: this.enemies,
      props: this.props,
      projectiles: this.projectiles,
      turrets: this.turrets,
      afterimages: this.afterimages,
      callouts: calloutsOverride ?? this.callouts,
      rank,
      telemetry: this.telemetry.getSnapshot(scoreBreakdown, this.collectLiveTelemetryCounts()),
      latestDamageFeedback: this.latestDamageFeedback,
      campaignInherited: Boolean(this.campaignProgression),
      campaignId: this.campaignProgression?.campaignId ?? null,
      campaignRevision: this.campaignProgression?.revision ?? null,
      campaignOverclockTier: this.campaignOverclockTier,
      debugTimeScale: this.debugTimeScale,
      debugGodMode: this.debugGodMode,
      debugDamageBoost: this.debugDamageBoost,
      trainingDrill: getTrainingDrillSnapshot(this.trainingDrill, this.elapsed),
    };
    if (this.pouchRelicGrants !== undefined) snapshot.pouchRelicGrants = this.pouchRelicGrants;
    if (snapshot.status === 'victory')
      snapshot.earnedAchievements = evaluateRunAchievements(snapshot, this.getBehaviorProfile());
    return snapshot;
  }
}
