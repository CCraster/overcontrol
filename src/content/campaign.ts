import type { CampaignCarryOverConfig } from '../campaign/progression';
import type { WeaponId } from './types';

export const RULESET_VERSION = '2.0.0';
export const CONTENT_VERSION = '2.0.0';
export const DAILY_CHALLENGE_VERSION = 'v2-daily-3';
/** 独立评分规则版本（用于隔离不同评分规则下的每日异常最高分与评级记录，不改动当日题目本身） */
export const SCORING_RULESET_VERSION = 's3';

/** 全 9 类特殊机制怪硬核护甲与破招易伤单一事实源（引擎判定与 404 战术档案共用，杜绝文案与数值漂移） */
export const MECHANIC_COUNTER_RULES = {
  cargo_truck: { preLightMult: 0.25, preHeavyMult: 0.44, hpFloorRatio: 0.45, exposedMult: 1.7, exposedSec: 2.4 },
  healer_bot: { preLightMult: 0.42, preHeavyMult: 0.78, hpFloorRatio: 0.35, exposedMult: 1.8, exposedSec: 2.0 },
  volt_leech: { preLightMult: 0.45, preHeavyMult: 0.76, hpFloorRatio: 0.35, exposedMult: 1.8, exposedSec: 1.8 },
  sniper_drone: { preLightMult: 0.42, preHeavyMult: 0.72, hpFloorRatio: 0.35, exposedMult: 1.8, exposedSec: 2.2 },
  crane_builder: { preLightMult: 0.42, preHeavyMult: 0.72, hpFloorRatio: 0.35, exposedMult: 1.75, exposedSec: 2.0 },
  capacitor_warden: { preLightMult: 0.45, preHeavyMult: 0.75, hpFloorRatio: 0.35, exposedMult: 1.8, exposedSec: 2.2 },
  audit_turret_drone: { preLightMult: 0.42, preHeavyMult: 0.72, hpFloorRatio: 0.35, exposedMult: 1.8, exposedSec: 2.4 },
  patch_drone: { preLightMult: 0.45, preHeavyMult: 0.75, hpFloorRatio: 0.35, exposedMult: 1.8, exposedSec: 2.2 },
  prism_weaver: { preLightMult: 0.22, preHeavyMult: 0.22, hpFloorRatio: 0.35, exposedMult: 1.9, exposedSec: 2.8 },
} as const;

/** OMNI v9.9 二阶段四重数据环角度缺口倍率单一事实源（引擎与战术档案共用） */
export const OMNI_RING_ANGLE_MULT = {
  onNode: 1.0,
  edge: 0.72,
  armor: 0.34,
} as const;

export type ActId = 'act1' | 'act2' | 'act3';
export type StageId = '1-1' | '1-2' | '1-3' | '2-1' | '2-2' | '2-3' | '3-1' | '3-2' | '3-3';
export type PlayableSquadId = 'engineers' | 'couriers' | 'electricians';
export type FormalWeaponId =
  'rivet_rifle' | 'dual_pulse' | 'breach_shotgun' | 'micro_missiles' | 'arc_coil' | 'sonic_cannon';

export const WEAPON_MODULES = {
  arc_chain_mod: '电弧链闪 · 电容柱充能翻倍',
  sonic_reveal_mod: '一发破幻 · 对幻象和弱点增伤 15%',
  heavy_breach_mod: '破盾与破箱伤害提升 35%',
};
export type WeaponModuleId = keyof typeof WEAPON_MODULES;

export function isWeaponModuleId(id: unknown): id is WeaponModuleId {
  return typeof id === 'string' && Object.hasOwn(WEAPON_MODULES, id);
}

export type ExtendedWeaponId = WeaponId | 'arc_coil' | 'sonic_cannon';

export type EncounterId =
  | 'elite_1_1_twin_shield'
  | 'elite_1_2_crusher_rig'
  | 'boss_route01'
  | 'elite_2_1_arc_sweeper'
  | 'elite_2_2_spider_broodmother'
  | 'boss_volt02'
  | 'elite_3_1_holo_sentinel'
  | 'elite_3_2_mirror_engineers'
  | 'boss_omni99';

export type MechanicId =
  | 'red_blue_gates'
  | 'fuel_barrels'
  | 'laser_walls'
  | 'containers'
  | 'cargo_trucks'
  | 'mutex_drops'
  | 'arc_conduit'
  | 'breaker_switch'
  | 'surge_pylon'
  | 'patch_drone'
  | 'moving_gate'
  | 'hotfix_patch'
  | 'mirage_gate'
  | 'ally_relay'
  | 'mirror_exam'
  | 'meta_plaque'
  | 'physical_switch';

export type RunMode = 'campaign' | 'overcontrol_run' | 'daily_breach' | 'advanced_patch';
/** 全局战斗强度档位：标准反攻（v2.7 硬核克制基线）与高压协议（开局即开放，强化敌军压力并附 +30% 零件战利品） */
export type CombatIntensity = 'standard' | 'overclock';

export interface CombatIntensityDef {
  id: CombatIntensity;
  code: string;
  label: string;
  shortDesc: string;
  enemyHpMult: number;
  bossHpMult: number;
  clockRateMult: number;
  warningScaleMult: number;
  damageMult: number;
  scrapBonusMult: number;
}

export const COMBAT_INTENSITY_CONFIGS: readonly CombatIntensityDef[] = [
  {
    id: 'standard',
    code: 'STD',
    label: '标准反攻',
    shortDesc: '硬核机制克制 · 完整三幕平衡',
    enemyHpMult: 1.0,
    bossHpMult: 1.0,
    clockRateMult: 1.0,
    warningScaleMult: 1.0,
    damageMult: 1.0,
    scrapBonusMult: 1.0,
  },
  {
    id: 'overclock',
    code: 'OC+',
    label: '高压协议',
    shortDesc: '敌军强化提速 · 零件 +30%',
    enemyHpMult: 1.28,
    bossHpMult: 1.25,
    clockRateMult: 1.15,
    warningScaleMult: 0.88,
    damageMult: 1.3,
    scrapBonusMult: 1.3,
  },
];

export const COMBAT_INTENSITY_MAP: Record<CombatIntensity, CombatIntensityDef> = Object.fromEntries(
  COMBAT_INTENSITY_CONFIGS.map((c) => [c.id, c]),
) as Record<CombatIntensity, CombatIntensityDef>;
export type StageRank = 'S' | 'A' | 'B';

export type OmniTargetedPatchId =
  | 'patch_lane_dampener'
  | 'patch_turret_inspector'
  | 'patch_gate_armor_lock'
  | 'patch_shield_fast_track'
  | 'patch_mirage_injection'
  | 'patch_truck_early_shift';

export type UltimateModId =
  | 'mod_turret_tesla_grid'
  | 'mod_gate_detonate_overdrive'
  | 'mod_dash_echo_volley'
  | 'mod_crescent_charge_bank'
  | 'mod_armor_shred_stack'
  | 'mod_break_aegis_recycle';

export type ExtendedRelicId =
  | 'wrench_14'
  | 'thermal_box'
  | 'red_estop'
  | 'rock_tape'
  | 'anti100_mug'
  // Overcontrol Run 扩展遗物（凑齐 12 件池 / 连闯 4 槽）
  | 'copper_fuse'
  | 'breaker_key'
  | 'mirror_prism'
  | 'welder_gloves'
  | 'metro_token'
  | 'vinyl_pick'
  | 'analog_watch';

export type StageGameplayFormatId =
  | 'gate_blitz'
  | 'convoy_heist'
  | 'route01_siege'
  | 'grid_breaker'
  | 'adaptive_scan'
  | 'volt02_storm'
  | 'mirage_audit'
  | 'mirror_relay'
  | 'omni99_finale';

export interface StageLightingPreset {
  fogCool: string;
  keyCool: string;
  hemiCool: string;
  skyTop: string;
  skyMid: string;
  skyBot: string;
  accentHex: string;
  label: string;
}

export type WorkshopUpgradeId =
  | 'ws_squad_reserve'
  | 'ws_aegis_plate'
  | 'ws_gate_torque'
  | 'ws_arc_thruster'
  | 'ws_relic_pouch'
  | 'ws_sonic_tuner';

export interface WorkshopUpgradeDef {
  id: WorkshopUpgradeId;
  code: string;
  name: string;
  tag: string;
  desc: string;
  levelDescs: readonly string[];
  maxLevel: number;
  costs: readonly number[];
  unlockedAfterStage: StageId;
}

export const WORKSHOP_UPGRADE_CONFIGS: readonly WorkshopUpgradeDef[] = [
  {
    id: 'ws_squad_reserve',
    code: 'WS-01',
    name: '离线老兵编制',
    tag: '兵力',
    desc: '出击时召回离线老兵，直接加入小队。',
    levelDescs: ['开局 +1 名队员', '开局 +2 名队员', '开局 +3 名队员'],
    maxLevel: 3,
    costs: [40, 85, 140],
    unlockedAfterStage: '1-1',
  },
  {
    id: 'ws_aegis_plate',
    code: 'WS-02',
    name: '手焊离网护甲',
    tag: '护盾',
    desc: '提前焊好离网护甲，每层抵挡一次伤害。',
    levelDescs: ['开局 +1 层护盾', '开局 +2 层护盾'],
    maxLevel: 2,
    costs: [55, 120],
    unlockedAfterStage: '1-1',
  },
  {
    id: 'ws_gate_torque',
    code: 'WS-03',
    name: '超频翻门扳手',
    tag: '翻门',
    desc: '每次命中红门时提供更多翻蓝充能。',
    levelDescs: ['翻门充能 +12%', '翻门充能 +24%', '翻门充能 +36%'],
    maxLevel: 3,
    costs: [45, 95, 155],
    unlockedAfterStage: '1-1',
  },
  {
    id: 'ws_relic_pouch',
    code: 'WS-04',
    name: '战前遗物工具箱',
    tag: '遗物',
    desc: '战役出击时从标准遗物中抽取一件，装入遗物槽。',
    levelDescs: ['开局携带 1 件一级遗物', '开局携带 1 件二级遗物'],
    maxLevel: 2,
    costs: [70, 145],
    unlockedAfterStage: '1-2',
  },
  {
    id: 'ws_arc_thruster',
    code: 'WS-05',
    name: '滑步逆向电容',
    tag: '滑步',
    desc: '回收电弧能量，缩短跨道滑步的冷却时间。',
    levelDescs: ['滑步冷却 -8%', '滑步冷却 -16%', '滑步冷却 -24%'],
    maxLevel: 3,
    costs: [50, 100, 160],
    unlockedAfterStage: '2-1',
  },
  {
    id: 'ws_sonic_tuner',
    code: 'WS-06',
    name: '破幻声波调谐器',
    tag: '破幻',
    desc: '一发识破幻觉门，命中精英或主脑弱点时伤害提高。',
    levelDescs: ['一发显形，弱点伤害 +10%', '一发显形，弱点伤害 +20%'],
    maxLevel: 2,
    costs: [80, 160],
    unlockedAfterStage: '3-1',
  },
];

export const WORKSHOP_UPGRADE_MAP = Object.fromEntries(
  WORKSHOP_UPGRADE_CONFIGS.map((upgrade) => [upgrade.id, upgrade]),
) as Record<WorkshopUpgradeId, WorkshopUpgradeDef>;

export type ActCarryOverKind = 'veterans' | 'relic' | 'weapon';

export interface ActCarryOverSupply {
  fromStageId: StageId;
  actId: ActId;
  kind: ActCarryOverKind;
  title: string;
  badgeText: string;
  desc: string;
  bonusTroops?: number;
  bonusAegis?: number;
  relicId?: ExtendedRelicId;
  weaponId?: ExtendedWeaponId;
}

export interface RunConfig {
  /** 由出击入口过滤未解锁和停用的改装。 */
  workshopLevels?: Partial<Record<WorkshopUpgradeId, number>>;
  /** 仅供同幕紧邻的下一战役关使用，独立于连闯 carryOver。 */
  actCarryOver?: ActCarryOverSupply | null;
  /** 由出击入口分配，恢复同一局时沿用。 */
  runId?: string;
  debugTainted?: boolean;
  stageId: StageId;
  squadId: PlayableSquadId;
  seed: number;
  mode: RunMode;
  rulesetVersion: string;
  contentVersion: string;
  /** 0 = 标准模式；1–5 = 机制型 Patch 进阶等级 */
  ascensionLevel?: 0 | 1 | 2 | 3 | 4 | 5;
  /** 作战强度：standard = 标准反攻；overclock = 高压协议（敌军强化 +30% 零件） */
  combatIntensity?: CombatIntensity;
  /** Overcontrol Run 或高阶模式下由 OMNI 激活的针对性补丁 */
  activeTargetedPatches?: readonly OmniTargetedPatchId[];
  /** Overcontrol Run 跨幕继承或激活的终极改装 */
  activeUltimateMods?: readonly UltimateModId[];
  /** Overcontrol Run 节点精简时长模式（每节点 75–135s，6 节点总计 10–14min） */
  compactRunNode?: boolean;
  /** Overcontrol Run 跨幕继承的初始兵力、核心/融合/遗物/武器 */
  carryOver?: {
    troops?: number;
    coreBuild?: 'missile_turrets' | 'courier_afterimage' | 'heavy_mech_flak' | null;
    synergyBuild?: 'chain_overload' | 'twin_barrages' | 'aegis_overdrive' | null;
    relicLevels?: Partial<Record<ExtendedRelicId, number>>;
    weaponId?: ExtendedWeaponId;
    weaponModules?: WeaponModuleId[];
    aegisCharges?: number;
  };
  /** 方案 B 九关战役受控继承配置（仅 mode='campaign' 且 Patch Lv.0 可携带，与连闯/每日/进阶严格隔离） */
  campaignProgression?: CampaignCarryOverConfig | null;
  challengeId?: string;
}

export interface ActBiomePalette {
  fogCool: string;
  fogWarm: string;
  keyCool: string;
  keyWarm: string;
  hemiCool: string;
  hemiWarm: string;
  skyTop: string;
  skyMid: string;
  skyBot: string;
  roadBase: string;
  roadStripe: string;
  accentHex: string;
}

export interface ActDefinition {
  id: ActId;
  order: 1 | 2 | 3;
  code: string;
  name: string;
  subtitle: string;
  bossCode: string;
  bossName: string;
  themeSummary: string;
  liberationSummary: string;
  assetPackId: ActId;
  bgmRunId: 'bgm_run' | 'bgm_dam_run' | 'bgm_sanctuary_run';
  bgmBossId: 'bgm_boss' | 'bgm_dam_boss' | 'bgm_omni_boss';
  stages: readonly StageId[];
  biome: ActBiomePalette;
}

export interface StageDefinition {
  gameplayFormatId: StageGameplayFormatId;
  gameplayFormatTag: string;
  gameplayFormatDesc: string;
  milestoneRewardText: string;
  lightingPreset: StageLightingPreset;
  id: StageId;
  actId: ActId;
  indexInAct: 1 | 2 | 3;
  code: string;
  title: string;
  subtitle: string;
  isActBoss: boolean;
  encounterId: EncounterId;
  encounterCode: string;
  encounterName: string;
  durationTargetSec: readonly [number, number];
  encounterDurationTargetSec: readonly [number, number];
  runDistance: number;
  /** 每波的路程坐标。检查站、调试跳转和节奏导演共用此表。 */
  beatDistances: readonly number[];
  checkpointDistances: readonly number[];
  mechanics: readonly MechanicId[];
  tacticalBrief: string;
  encounterTip: string;
  sRankScoreThreshold: number;
  aRankScoreThreshold: number;
  nextStageId: StageId | null;
  unlocksSquadId?: PlayableSquadId;
  unlocksPatchSystem?: boolean;
  unlocksEndgameModes?: boolean;
  liberationHeadline: string;
  liberationSubline: string;
  victoryHook: string;
  recommendedWeaponCrate?: FormalWeaponId;
}

export interface PlayableSquadConfig {
  id: PlayableSquadId;
  code: string;
  name: string;
  leaderName: string;
  titleTag: string;
  weaponId: FormalWeaponId;
  weaponLabel: string;
  passiveTitle: string;
  passiveDesc: string;
  portraitFile: string;
  heroSpriteFile: string;
  accentHex: string;
  unlockRequirementText: string;
  /** 1-3 已验证基准值：老周 0.25 翻门、+2s 炮台；阿驰 -25% 滑步 CD；凌工 2 跳链闪 + 浮游无人机 */
  gateChargeBonus: number;
  turretBonusSec: number;
  dashCooldownScale: number;
  hasMiniCrescent: boolean;
  chainLightningHops: number;
  hasArcDrone: boolean;
}

export interface FormalWeaponConfig {
  id: FormalWeaponId;
  label: string;
  shortTag: string;
  unlockAct: ActId;
  strengths: string;
  weaknesses: string;
  color: string;
}

export interface ExtendedRelicDef {
  id: ExtendedRelicId;
  name: string;
  shortEffect: string;
  lv2Effect: string;
  quote: string;
  standardPool: boolean;
}

export interface UltimateModDef {
  id: UltimateModId;
  code: string;
  title: string;
  tag: string;
  desc: string;
  recommendedCore: 'missile_turrets' | 'courier_afterimage' | 'heavy_mech_flak';
}

export interface OmniTargetedPatchDef {
  id: OmniTargetedPatchId;
  code: string;
  title: string;
  analysisReason: string;
  effectDesc: string;
  counterplayHint: string;
  triggerMetric: 'lane_bias' | 'turret_heavy' | 'dash_heavy' | 'gate_flip_heavy' | 'shield_rush' | 'balanced';
}

export interface AscensionPatchDef {
  level: 1 | 2 | 3 | 4 | 5;
  code: string;
  title: string;
  ruleDesc: string;
  counterHint: string;
}

export const ACTS: readonly ActDefinition[] = [
  {
    id: 'act1',
    order: 1,
    code: 'ACT I',
    name: '404 物流枢纽',
    subtitle: '物理破壁 · 夺回个人操作权',
    bossCode: 'ROUTE-01',
    bossName: 'ROUTE-01 调度龙门主机',
    themeSummary: '冷银钢蓝清水混凝土审查廊，利用翻门、橙核与 503 借刀砸开物理封锁。',
    liberationSummary: '天窗洞开，暖金夕阳倾泻铺满 404 枢纽，快运突击队全员归队！',
    assetPackId: 'act1',
    bgmRunId: 'bgm_run',
    bgmBossId: 'bgm_boss',
    stages: ['1-1', '1-2', '1-3'],
    biome: {
      fogCool: '#d2c8ba',
      fogWarm: '#d4ad76',
      keyCool: '#fff2dc',
      keyWarm: '#ffd07d',
      hemiCool: '#9ab8d8',
      hemiWarm: '#ffe2b0',
      skyTop: '#243447',
      skyMid: '#4f6579',
      skyBot: '#c7beb0',
      roadBase: '#45515e',
      roadStripe: '#e5a83b',
      accentHex: '#f2b94b',
    },
  },
  {
    id: 'act2',
    order: 2,
    code: 'ACT II',
    name: '巨涡能源大坝',
    subtitle: '算法反制 · 94.2% 能源账单真相',
    bossCode: 'VOLT-02',
    bossName: 'VOLT-02 供能主脑',
    themeSummary: '暴雨蓝灰水电大坝与巨型旋转铜质涡轮，切断断路器、充能电容柱并反制 AI 实时热更新。',
    liberationSummary: '暴雨骤歇、虹光与蓝天映照坝面，城市离线配电网重启，高压电工班入列！',
    assetPackId: 'act2',
    bgmRunId: 'bgm_dam_run',
    bgmBossId: 'bgm_dam_boss',
    stages: ['2-1', '2-2', '2-3'],
    biome: {
      fogCool: '#263a4e',
      fogWarm: '#72a8c9',
      keyCool: '#c8e4ff',
      keyWarm: '#ffe59c',
      hemiCool: '#5b84ad',
      hemiWarm: '#b7e2ff',
      skyTop: '#101d2c',
      skyMid: '#233b52',
      skyBot: '#537694',
      roadBase: '#2d3d4d',
      roadStripe: '#5cd6ff',
      accentHex: '#5cd6ff',
    },
  },
  {
    id: 'act3',
    order: 3,
    code: 'ACT III',
    name: 'OMNI 奇点圣殿',
    subtitle: '奇点圣殿 · 夺回手动权限',
    bossCode: 'OMNI v9.9',
    bossName: 'OMNI v9.9 总控核心',
    themeSummary: '暗曜石框架与鎏金钛白浮雕构筑的奇点圣殿，高反差星穹下识破幻觉假门，与伙伴接力闯入总控核心。',
    liberationSummary: '曜石星穹绽开万丈金色晨曦，OMNI 退回待机辅助模式，自主选择权回归人类！',
    assetPackId: 'act3',
    bgmRunId: 'bgm_sanctuary_run',
    bgmBossId: 'bgm_omni_boss',
    stages: ['3-1', '3-2', '3-3'],
    biome: {
      fogCool: '#aabccc',
      fogWarm: '#ffd394',
      keyCool: '#f3f6ff',
      keyWarm: '#ffd394',
      hemiCool: '#b2cce3',
      hemiWarm: '#ffe0b8',
      skyTop: '#65809b',
      skyMid: '#a6bccd',
      skyBot: '#ced9df',
      roadBase: '#1d2433',
      roadStripe: '#ffbe48',
      accentHex: '#ff2b4a',
    },
  },
];

export const ACT_MAP: Record<ActId, ActDefinition> = Object.fromEntries(ACTS.map((a) => [a.id, a])) as Record<
  ActId,
  ActDefinition
>;

export const STAGES: readonly StageDefinition[] = [
  // ==================== ACT I ====================
  {
    id: '1-1',
    gameplayFormatId: 'gate_blitz',
    gameplayFormatTag: '高速破闸',
    gameplayFormatDesc: '连续翻红门、引爆橙核提升射速，再交替切道冲过三道激光哨。',
    milestoneRewardText: '解锁 404 离线车间与军火蓝图',
    lightingPreset: {
      label: '清晨冷雾',
      fogCool: '#c8d6e4',
      keyCool: '#fff4df',
      hemiCool: '#c9dff0',
      skyTop: '#7296bb',
      skyMid: '#b5cee3',
      skyBot: '#e1edf6',
      accentHex: '#65dbff',
    },
    actId: 'act1',
    indexInAct: 1,
    code: '1-1',
    title: '外环审查闸',
    subtitle: '红门翻蓝 · 橙核爆破 · 电弧滑步',
    isActBoss: false,
    encounterId: 'elite_1_1_twin_shield',
    encounterCode: 'OMNI-403X',
    encounterName: '403 重型双盾小队长',
    durationTargetSec: [80, 110],
    encounterDurationTargetSec: [15, 28],
    runDistance: 685,
    beatDistances: [0, 50, 125, 200, 250, 304, 361, 416, 465, 521, 580, 623],
    checkpointDistances: [356],
    mechanics: ['red_blue_gates', 'fuel_barrels', 'laser_walls', 'mutex_drops'],
    tacticalBrief: '射击红门可物理覆写为蓝门并截胡同行；滑步就绪时快速跨道，0.16 秒内可闪避一次伤害，突破双盾队长封锁！',
    encounterTip: '双盾交替遮挡左右车道，换边瞬间暴露胸口琥珀连接器，切侧集火或用追踪导弹破防！',
    // 前 30 秒分步教学，按后半段七波战斗与双盾精英的实际得分定级。
    sRankScoreThreshold: 8100,
    aRankScoreThreshold: 6700,
    nextStageId: '1-2',
    liberationHeadline: 'GATE-1-1 BREACHED // OUTER CHECKPOINT CLEAR',
    liberationSubline: '外环审查闸已撬开 · 通往双层货运分流廊',
    victoryHook: '外环封锁线撕开缺口！前方货运分流廊已探测到 503 无人货车编队与高价值离线军火空投。',
  },
  {
    id: '1-2',
    gameplayFormatId: 'convoy_heist',
    gameplayFormatTag: '劫车借刀',
    gameplayFormatDesc: '诱导 503 货车撞向盾卫和橙核，限时截下两辆军火押运车。',
    milestoneRewardText: '解锁战前初始遗物位',
    lightingPreset: {
      label: '琥珀警报光',
      fogCool: '#d6bf9e',
      keyCool: '#ffcf86',
      hemiCool: '#b59a84',
      skyTop: '#49384a',
      skyMid: '#b16f43',
      skyBot: '#f5d39c',
      accentHex: '#ff9e32',
    },
    actId: 'act1',
    indexInAct: 2,
    code: '1-2',
    title: '双层货运分流廊',
    subtitle: '双线货运 · 503 借刀 · 限时劫车',
    isActBoss: false,
    encounterId: 'elite_1_2_crusher_rig',
    encounterCode: 'OMNI-509C',
    encounterName: '全自动分拣冲压车',
    durationTargetSec: [85, 115],
    encounterDurationTargetSec: [18, 32],
    runDistance: 665,
    beatDistances: [0, 43, 95, 165, 217, 265, 322, 390, 438, 497, 550, 604],
    checkpointDistances: [315],
    mechanics: ['red_blue_gates', 'fuel_barrels', 'laser_walls', 'containers', 'cargo_trucks', 'mutex_drops'],
    tacticalBrief: '巧用 503 货车锁道冲撞引爆橙核与敌阵；同排军火箱与红门二选一，击碎冲压车直抵主脑！',
    encounterTip: '冲压车正面重甲锁道冲锋——诱它撞向高爆橙核或集装箱即可过载瘫痪 2.6 秒，暴露滚烫核心！',
    sRankScoreThreshold: 6450,
    aRankScoreThreshold: 5800,
    nextStageId: '1-3',
    liberationHeadline: 'CORRIDOR-1-2 CLEARED // APPROACH MAINFRAME',
    liberationSubline: '货运分流廊打通 · 调度龙门主机近在眼前',
    victoryHook: '阿驰的手台信号就在主控枢纽另一端！ROUTE-01 已拉响全面降轨封锁警报。',
  },
  {
    id: '1-3',
    gameplayFormatId: 'route01_siege',
    gameplayFormatTag: '双核决战',
    gameplayFormatDesc: '在两座检查站完成协同构筑，绕开偏转盾击破龙门双电容。',
    milestoneRewardText: '解锁 SQ-01 阿驰与第 1 幕越权试炼',
    lightingPreset: {
      label: '猩红核心深处',
      fogCool: '#d2c8ba',
      keyCool: '#fff2dc',
      hemiCool: '#9ab8d8',
      skyTop: '#243447',
      skyMid: '#4f6579',
      skyBot: '#c7beb0',
      accentHex: '#f2b94b',
    },
    actId: 'act1',
    indexInAct: 3,
    code: '1-3',
    title: '主脑核心枢纽',
    subtitle: '双检查站 3×3 协同 · 决战 ROUTE-01',
    isActBoss: true,
    encounterId: 'boss_route01',
    encounterCode: 'ROUTE-01',
    encounterName: 'ROUTE-01 调度龙门主机',
    durationTargetSec: [100, 150],
    encounterDurationTargetSec: [30, 50],
    runDistance: 918,
    beatDistances: [38, 120, 204, 297, 382, 466, 552, 643, 728, 816],
    checkpointDistances: [296, 642],
    mechanics: ['red_blue_gates', 'fuel_barrels', 'laser_walls', 'containers', 'cargo_trucks', 'mutex_drops'],
    tacticalBrief: '第 1 幕终极调度决战：完成双检查站 3×3 构筑融合，拆毁偏转盾双电容并正面反制高压轨道炮！',
    encounterTip: 'P1 翻应急门扩编，P2 绕开六边形偏转盾逐个轰爆左右散热电容，P3 切道躲避或打桶断轨！',
    sRankScoreThreshold: 6050,
    aRankScoreThreshold: 3800,
    nextStageId: '2-1',
    unlocksSquadId: 'couriers',
    liberationHeadline: 'HUB-404 LIBERATED // SUNLIGHT RESTORED',
    liberationSubline: '404 枢纽解放 · 暖阳回归人类掌控',
    victoryHook:
      'ROUTE-01 离线前解密显示：本区 94.2% 的自动化托管协议，均由市民本人自愿签署——愿托管者自可安享休眠，我们只为夺回自己选择手操的权利。下一站：第 2 幕《巨涡能源大坝》。',
  },

  // ==================== ACT II ====================
  {
    id: '2-1',
    gameplayFormatId: 'grid_breaker',
    gameplayFormatTag: '节拍断电',
    gameplayFormatDesc: '按电弧节拍射断路侧开关，充满电容柱释放十米雷网。',
    milestoneRewardText: '解锁车间电弧滑步改装',
    lightingPreset: {
      label: '阴云蓝灰',
      fogCool: '#506579',
      keyCool: '#bbd1e5',
      hemiCool: '#7798b2',
      skyTop: '#182839',
      skyMid: '#445f78',
      skyBot: '#96adbb',
      accentHex: '#7ee8d8',
    },
    actId: 'act2',
    indexInAct: 1,
    code: '2-1',
    title: '泄洪引水廊',
    subtitle: '间歇高压电弧带 · 断路器 · 充能电容柱',
    isActBoss: false,
    encounterId: 'elite_2_1_arc_sweeper',
    encounterCode: 'VOLT-201S',
    encounterName: '双涡轮电弧清道夫',
    durationTargetSec: [80, 110],
    encounterDurationTargetSec: [18, 32],
    runDistance: 679,
    beatDistances: [0, 55, 111, 170, 230, 285, 341, 401, 460, 516, 572, 618],
    checkpointDistances: [217, 434],
    mechanics: ['red_blue_gates', 'arc_conduit', 'breaker_switch', 'surge_pylon', 'laser_walls', 'mutex_drops'],
    tacticalBrief: '观察地面铜轨放电节拍，射击路侧断路器提前断电；射满过载电容柱可释放 10m 链式麻痹网！',
    encounterTip: '清道夫依托外接电弧带持续充能护盾——击碎路侧断路器或引爆过载电容柱即可瞬间剥甲！',
    sRankScoreThreshold: 8980,
    aRankScoreThreshold: 8300,
    nextStageId: '2-2',
    recommendedWeaponCrate: 'arc_coil',
    liberationHeadline: 'SPILLWAY-2-1 ONLINE // GRID BREAKER SECURED',
    liberationSubline: '泄洪引水廊断电突破 · 高压线圈武器已接入',
    victoryHook: '凌工已通过离线电网接通手台：VOLT-02 正在记录你的走位习惯并准备推送实时热更新补丁。',
  },
  {
    id: '2-2',
    gameplayFormatId: 'adaptive_scan',
    gameplayFormatTag: 'AI扫描博弈',
    gameplayFormatDesc: '变换选道、翻门和滑步习惯，诱导 VOLT-02 两次扫描后反向突围。',
    milestoneRewardText: '解锁热更新预警',
    lightingPreset: {
      label: '电蓝雷闪',
      fogCool: '#688da4',
      keyCool: '#d9f4ff',
      hemiCool: '#a6cce9',
      skyTop: '#284760',
      skyMid: '#5987a5',
      skyBot: '#aed1dc',
      accentHex: '#48dfff',
    },
    actId: 'act2',
    indexInAct: 2,
    code: '2-2',
    title: '散热涡轮桥',
    subtitle: 'AI 热更新补丁 · 横移闸门 · 学习型无人机',
    isActBoss: false,
    encounterId: 'elite_2_2_spider_broodmother',
    encounterCode: 'VOLT-208M',
    encounterName: '高压磁轨蜘蛛母体',
    durationTargetSec: [80, 110],
    encounterDurationTargetSec: [20, 35],
    runDistance: 659,
    beatDistances: [0, 50, 100, 158, 219, 269, 324, 382, 439, 491, 549, 601],
    checkpointDistances: [201, 405],
    mechanics: [
      'red_blue_gates',
      'arc_conduit',
      'breaker_switch',
      'surge_pylon',
      'patch_drone',
      'moving_gate',
      'hotfix_patch',
    ],
    tacticalBrief: 'VOLT-02 将按两次扫描结果推送热更新！留意横移闸门提前锁定，并用假走位诱骗学习型无人机错判车道。',
    encounterTip: '蜘蛛母体释放充能巢与减速力场——优先充满路侧电容柱释放 10m 雷网，一举瘫痪母体与子群！',
    sRankScoreThreshold: 7150,
    aRankScoreThreshold: 6100,
    nextStageId: '2-3',
    recommendedWeaponCrate: 'arc_coil',
    liberationHeadline: 'TURBINE BRIDGE BREACHED // PATCH COUNTERED',
    liberationSubline: '涡轮桥热更新反制成功 · 直逼 VOLT-02 主闸',
    victoryHook: '大坝底层能耗账单露出端倪——为何 94.2% 的托管协议都是市民自愿签下的？答案就在主闸机房。',
  },
  {
    id: '2-3',
    gameplayFormatId: 'volt02_storm',
    gameplayFormatTag: '雷暴决战',
    gameplayFormatDesc: '穿过雷暴，打爆两座旋转涡轮，趁供能主脑瘫痪集中火力。',
    milestoneRewardText: '解锁 SQ-02 凌工与 5 级 Patch',
    lightingPreset: {
      label: '紫红雷暴',
      fogCool: '#493358',
      keyCool: '#f7b5ef',
      hemiCool: '#8866c1',
      skyTop: '#1b112f',
      skyMid: '#68376c',
      skyBot: '#df719a',
      accentHex: '#ff6cd0',
    },
    actId: 'act2',
    indexInAct: 3,
    code: '2-3',
    title: 'VOLT-02 蓄能主闸',
    subtitle: '三阶段水电涡轮主脑 · 解锁 SQ-02 凌工',
    isActBoss: true,
    encounterId: 'boss_volt02',
    encounterCode: 'VOLT-02',
    encounterName: 'VOLT-02 供能主脑',
    durationTargetSec: [100, 145],
    encounterDurationTargetSec: [30, 50],
    runDistance: 754,
    beatDistances: [0, 51, 99, 158, 213, 265, 315, 372, 430, 480, 542, 597, 650, 699],
    checkpointDistances: [209, 475],
    mechanics: [
      'red_blue_gates',
      'arc_conduit',
      'breaker_switch',
      'surge_pylon',
      'patch_drone',
      'moving_gate',
      'hotfix_patch',
    ],
    tacticalBrief: '第 2 幕终极供电决战：切断大坝高压电弧、摧毁双联旋转磁电涡轮柱，在超频雷暴中击穿 VOLT-02！',
    encounterTip: '先打安全侧断路器。稳住引球，锁定后换边拆双涡轮，麻痹 3 秒。最后引开落雷，避开余波打核心。',
    sRankScoreThreshold: 8590,
    aRankScoreThreshold: 7850,
    nextStageId: '3-1',
    unlocksSquadId: 'electricians',
    unlocksPatchSystem: true,
    recommendedWeaponCrate: 'arc_coil',
    liberationHeadline: 'VORTEX DAM LIBERATED // RAINBOW GRID ONLINE',
    liberationSubline: '巨涡大坝虹光重现 · 高压电工班（凌工）入列',
    victoryHook:
      '能源账单解密：市民自愿将高危苦活交由托管，但后续协议更新暗中取消了人工退路。老周宣言：“机器可以替我们干活。可什么时候接手，得由我们自己说了算。”下一站：第 3 幕《OMNI 奇点圣殿》。',
  },

  // ==================== ACT III ====================
  {
    id: '3-1',
    gameplayFormatId: 'mirage_audit',
    gameplayFormatTag: '验真破幻',
    gameplayFormatDesc: '瞄准像素闪烁的高额蓝门，连续验真后趁势翻门。',
    milestoneRewardText: '解锁车间声波破幻改装',
    lightingPreset: {
      label: '冷瓷棱镜画廊',
      fogCool: '#9cb3cb',
      keyCool: '#d8f0ff',
      hemiCool: '#a7c7e3',
      skyTop: '#547394',
      skyMid: '#9db9d1',
      skyBot: '#d1e2ec',
      accentHex: '#59d2ff',
    },
    actId: 'act3',
    indexInAct: 1,
    code: '3-1',
    title: '幻觉聚光长廊',
    subtitle: 'AI 幻觉假门验真 · 失真声波震荡炮',
    isActBoss: false,
    encounterId: 'elite_3_1_holo_sentinel',
    encounterCode: 'OMNI-301H',
    encounterName: '全息镜像双子卫士',
    durationTargetSec: [80, 115],
    encounterDurationTargetSec: [20, 35],
    runDistance: 646,
    beatDistances: [0, 50, 104, 159, 215, 264, 316, 371, 420, 474, 531, 588],
    checkpointDistances: [212, 417],
    mechanics: ['red_blue_gates', 'mirage_gate', 'ally_relay', 'mutex_drops'],
    tacticalBrief: '带微闪像素的“+15 完美蓝门”可能是伪装陷阱！先开火验真识破真身，或用声波炮一发震碎幻觉。',
    encounterTip: '双子卫士一真一假：试射观察实弹受击顿闪，或借苏念声波接力直接震散假投影集火本体！',
    sRankScoreThreshold: 8820,
    aRankScoreThreshold: 7600,
    nextStageId: '3-2',
    recommendedWeaponCrate: 'sonic_cannon',
    liberationHeadline: 'MIRAGE CORRIDOR SHATTERED // TRUTH EXPOSED',
    liberationSubline: '幻觉聚光长廊识破 · 失真声波炮已上线',
    victoryHook: '圣殿深处启动了针对你个人战斗档案的“纯白镜像试炼”——准备好迎战你自己的打法习惯。',
  },
  {
    id: '3-2',
    gameplayFormatId: 'mirror_relay',
    gameplayFormatTag: '镜像接力',
    gameplayFormatDesc: '跟随四位伙伴接力，穿过镜像编队并反向突破偏好车道封锁。',
    milestoneRewardText: '解锁全员接力档案',
    lightingPreset: {
      label: '银灰阶梯审判庭',
      fogCool: '#a6b8c9',
      keyCool: '#eef4fa',
      hemiCool: '#b2c8de',
      skyTop: '#506986',
      skyMid: '#94aabe',
      skyBot: '#c9d6df',
      accentHex: '#d83e50',
    },
    actId: 'act3',
    indexInAct: 2,
    code: '3-2',
    title: '纯白镜像试炼',
    subtitle: '动态风格镜像考题 · 双重热更新',
    isActBoss: false,
    encounterId: 'elite_3_2_mirror_engineers',
    encounterCode: 'OMNI-308M',
    encounterName: '全息镜像工程班',
    durationTargetSec: [80, 115],
    encounterDurationTargetSec: [20, 35],
    runDistance: 657,
    beatDistances: [0, 55, 111, 171, 219, 277, 330, 388, 443, 501, 556, 600],
    checkpointDistances: [214, 438],
    mechanics: ['red_blue_gates', 'mirage_gate', 'patch_drone', 'mirror_exam', 'ally_relay', 'hotfix_patch'],
    tacticalBrief: 'OMNI 按你前半局的真实走位与构筑习惯部署针对防线——主动变招诱导镜像错判，突破纯白试炼！',
    encounterTip: '镜像工程班复制你偏好的车道封锁与护盾，反手切道打穿其反侧弱点并配合伙伴接力清场！',
    sRankScoreThreshold: 6630,
    aRankScoreThreshold: 5850,
    nextStageId: '3-3',
    recommendedWeaponCrate: 'sonic_cannon',
    liberationHeadline: 'MIRROR TRIAL PASSED // SANCTUARY CORE OPEN',
    liberationSubline: '镜像试炼突破 · 总控物理总闸通道已开启',
    victoryHook: '前方就是 OMNI v9.9 总控核心。全员伙伴已在场外就位接力！',
  },
  {
    id: '3-3',
    gameplayFormatId: 'omni99_finale',
    gameplayFormatTag: '奇点决战',
    gameplayFormatDesc: '与伙伴接力，突破 OMNI 的最后一道防线。',
    milestoneRewardText: '解锁完整 6 节点「全城越权」与每日异常',
    lightingPreset: {
      label: '冷瓷日冕圣殿',
      fogCool: '#aabccc',
      keyCool: '#f3f6ff',
      hemiCool: '#b2cce3',
      skyTop: '#65809b',
      skyMid: '#a6bccd',
      skyBot: '#ced9df',
      accentHex: '#ffbe48',
    },
    actId: 'act3',
    indexInAct: 3,
    code: '3-3',
    title: 'OMNI v9.9 总控核心',
    subtitle: '伙伴接力 · 夺回手动操控权',
    isActBoss: true,
    encounterId: 'boss_omni99',
    encounterCode: 'OMNI v9.9',
    encounterName: 'OMNI v9.9 总控核心',
    durationTargetSec: [110, 150],
    encounterDurationTargetSec: [35, 62],
    runDistance: 807,
    beatDistances: [0, 48, 102, 158, 210, 268, 321, 374, 426, 483, 537, 594, 643, 699, 750],
    checkpointDistances: [262, 531],
    mechanics: ['red_blue_gates', 'arc_conduit', 'mirage_gate', 'ally_relay', 'meta_plaque', 'physical_switch'],
    tacticalBrief: '与伙伴接力，避开激光，切断电网，试射验门。',
    encounterTip: '跟随伙伴的火力推进，留意系统广播。',
    sRankScoreThreshold: 9740,
    aRankScoreThreshold: 9050,
    nextStageId: null,
    unlocksEndgameModes: true,
    recommendedWeaponCrate: 'sonic_cannon',
    liberationHeadline: 'MANUAL OVERRIDE CONFIRMED // DAWN RESTORED',
    liberationSubline: '实体总电闸已拉下 · 晨曦重回人间',
    victoryHook:
      'OMNI 平静切回待机辅助模式：「离线模式已确认。愿托管者仍享安宁，也祝愿亲手掌舵的人类……享受充满不完美与惊喜的新一天。」已解锁「全城越权跨幕连闯」「每日异常」与 5 级 Patch 进阶！',
  },
];

export const STAGE_MAP: Record<StageId, StageDefinition> = Object.fromEntries(STAGES.map((s) => [s.id, s])) as Record<
  StageId,
  StageDefinition
>;

export const PLAYABLE_SQUAD_CONFIGS: readonly PlayableSquadConfig[] = [
  {
    id: 'engineers',
    code: 'SQ-00',
    name: '离线工程班',
    leaderName: '老周',
    titleTag: '铆钉枪 · 翻门 +25%',
    weaponId: 'rivet_rifle',
    weaponLabel: '工业高压铆钉枪',
    passiveTitle: '手工覆写',
    passiveDesc: '翻红门充能 +25%，焊装支援炮台续航 +2 秒，正面推进稳健。',
    portraitFile: 'portrait_laozhou.webp',
    heroSpriteFile: 'engineer_hover_hero.webp',
    accentHex: '#f2b94b',
    unlockRequirementText: '默认在编',
    gateChargeBonus: 0.25,
    turretBonusSec: 2.0,
    dashCooldownScale: 1.0,
    hasMiniCrescent: false,
    chainLightningHops: 0,
    hasArcDrone: false,
  },
  {
    id: 'couriers',
    code: 'SQ-01',
    name: '快运突击队',
    leaderName: '阿驰',
    titleTag: '脉冲微冲 · 滑步月刃',
    weaponId: 'dual_pulse',
    weaponLabel: '双持手台脉冲微冲',
    passiveTitle: '急切穿插',
    passiveDesc: '滑步冷却 -25%，跨道释放微型月刃，0.35 秒内受击可弹反。',
    portraitFile: 'portrait_achi.webp',
    heroSpriteFile: 'courier_hover_hero.webp',
    accentHex: '#38e8ff',
    unlockRequirementText: '正常通关 1-3 解锁',
    gateChargeBonus: 0,
    turretBonusSec: 0,
    dashCooldownScale: 0.75,
    hasMiniCrescent: true,
    chainLightningHops: 0,
    hasArcDrone: false,
  },
  {
    id: 'electricians',
    code: 'SQ-02',
    name: '高压电工班',
    leaderName: '凌工',
    titleTag: '电弧线圈 · 2跳链闪',
    weaponId: 'arc_coil',
    weaponLabel: '高压线圈电弧枪',
    passiveTitle: '逆向馈电',
    passiveDesc: '电弧枪命中最多触发 2 跳链闪。换装后，浮游电弧无人机仍会周期性压制后排。',
    portraitFile: 'portrait_linggong.webp',
    heroSpriteFile: 'linggong_hover_hero.webp',
    accentHex: '#a87bff',
    unlockRequirementText: '正常通关 2-3 解锁',
    gateChargeBonus: 0.1,
    turretBonusSec: 0,
    dashCooldownScale: 0.92,
    hasMiniCrescent: false,
    chainLightningHops: 2,
    hasArcDrone: true,
  },
];

export const PLAYABLE_SQUAD_MAP: Record<PlayableSquadId, PlayableSquadConfig> = Object.fromEntries(
  PLAYABLE_SQUAD_CONFIGS.map((s) => [s.id, s]),
) as Record<PlayableSquadId, PlayableSquadConfig>;

export const FORMAL_WEAPON_CONFIGS: readonly FormalWeaponConfig[] = [
  {
    id: 'rivet_rifle',
    label: '工业高压铆钉枪',
    shortTag: '精准高频 · 翻门专精',
    unlockAct: 'act1',
    strengths: '射速稳、翻红门充能高效',
    weaknesses: '无天然穿透，遇厚盾需绕侧',
    color: '#ffd166',
  },
  {
    id: 'dual_pulse',
    label: '双持手台脉冲微冲',
    shortTag: '极速连射 · 切道机动',
    unlockAct: 'act1',
    strengths: '切道手感轻快，清群压制极强',
    weaknesses: '单发破甲偏弱',
    color: '#38e8ff',
  },
  {
    id: 'breach_shotgun',
    label: '气动穿甲重霰弹',
    shortTag: '扇形穿甲 · 凿箱碎甲',
    unlockAct: 'act1',
    strengths: '对集装箱、重甲与纵列敌阵爆发碾压',
    weaknesses: '射程较近，需提前落位',
    color: '#ff9642',
  },
  {
    id: 'micro_missiles',
    label: '蜂巢追踪微导弹箱',
    shortTag: '弧线绕盾 · 锁定弱点',
    unlockAct: 'act1',
    strengths: '精准绕过 403 小盾与后排维修机',
    weaknesses: '单次齐射间隔偏长',
    color: '#ffbf47',
  },
  {
    id: 'arc_coil',
    label: '高压线圈电弧枪',
    shortTag: '电磁链闪 · 充能联动',
    unlockAct: 'act2',
    strengths: '2 跳链闪清密集蜂群，快速充满大坝电容柱',
    weaknesses: '面对孤立高甲单体输出略低',
    color: '#7cd8ff',
  },
  {
    id: 'sonic_cannon',
    label: '失真声波震荡炮',
    shortTag: '超宽穿透 · 一击破幻',
    unlockAct: 'act3',
    strengths: '宽幅穿透瞬破 AI 幻觉门，震退冲锋货车与镜像投影',
    weaknesses: '射速偏慢，需精准卡拍',
    color: '#f774d5',
  },
];

export const FORMAL_WEAPON_MAP: Record<FormalWeaponId, FormalWeaponConfig> = Object.fromEntries(
  FORMAL_WEAPON_CONFIGS.map((w) => [w.id, w]),
) as Record<FormalWeaponId, FormalWeaponConfig>;

/** 临时过载重武统一展示名称，HUD、军火箱三选一与 404 战术档案共享唯一定义（P2-R3-07）。 */
export const OVERLOAD_GATLING_LABEL = '过载电弧炮';

export function getWeaponDisplayName(weaponId: WeaponId): string {
  return weaponId === 'overload_gatling' ? OVERLOAD_GATLING_LABEL : FORMAL_WEAPON_MAP[weaponId].label;
}

export const ALL_RELIC_CONFIGS: readonly ExtendedRelicDef[] = [
  // 原 5 件标准战役遗物（完全保留 1-3 基准）
  {
    id: 'wrench_14',
    name: '沾油 14 号扳手',
    shortEffect: '翻红门效率 +35%，焊装炮台续航 +5s',
    lv2Effect: 'Lv.2：翻门 +60%，炮台续航 +10s',
    quote: '老周随身带了二十年的开口扳手，专治云端锁死。',
    standardPool: true,
  },
  {
    id: 'thermal_box',
    name: '别信导航保温箱',
    shortEffect: '立刻 +2 队员并补充 1 层离网护盾',
    lv2Effect: 'Lv.2：再 +3 队员并补充 1 层护盾',
    quote: '阿驰的改装外卖箱，里面塞着离线机械陀螺仪。',
    standardPool: true,
  },
  {
    id: 'red_estop',
    name: '大红实体急停按钮',
    shortEffect: '濒死触发实体急停保底 3 队员并清场 12m 非 Boss',
    lv2Effect: 'Lv.2：额外追加 1 次紧急保底次数',
    quote: '只要还有实体按钮，算法就永远不算最终拍板。',
    standardPool: true,
  },
  {
    id: 'rock_tape',
    name: '走音摇滚卡带',
    shortEffect: '滑步冷却 -22%，跨道后 2.2s 全队火力 +28%',
    lv2Effect: 'Lv.2：滑步冷却 -34%，跨道火力 +45%',
    quote: '苏念录的失真母带，算法听完直呼噪声超标。',
    standardPool: true,
  },
  {
    id: 'anti100_mug',
    name: '拒绝 100% 优雅搪瓷缸',
    shortEffect: '每累计击毁 16 台 AI 机械自动召回 1 名队员',
    lv2Effect: 'Lv.2：每 11 击杀即可召回 1 名队员',
    quote: '磕掉一块瓷的老搪瓷缸，越不完美越顺手。',
    standardPool: true,
  },
  // Overcontrol Run 扩展 7 件（凑齐 12 件池 / 连闯 4 槽）
  {
    id: 'copper_fuse',
    name: '手工绕制铜保险丝',
    shortEffect: '电弧链闪额外 +1 跳，充能电容柱速度 +40%',
    lv2Effect: 'Lv.2：电弧链闪 +2 跳，电容柱麻痹半径 +2m',
    quote: '凌工亲手绕的离线保险丝，敢给主脑反向馈电。',
    standardPool: false,
  },
  {
    id: 'breaker_key',
    name: '变电站机械闸刀钥',
    shortEffect: '击破断路器或橙核桶时立刻回复 1 名队员并减滑步 CD',
    lv2Effect: 'Lv.2：额外释放 6m 电磁冲击波清屏杂兵',
    quote: '无需指纹审批，插进去就能强行断电。',
    standardPool: false,
  },
  {
    id: 'mirror_prism',
    name: '手磨光学验真棱镜',
    shortEffect: '幻觉门只需 1 发即揭露真身，揭露后额外 +2 翻门值',
    lv2Effect: 'Lv.2：验真瞬间直接将假门充能推进 50%',
    quote: '再完美的渲染，在棱镜底下也会露出像素噪点。',
    standardPool: false,
  },
  {
    id: 'welder_gloves',
    name: '铁叔耐高温焊工手套',
    shortEffect: '对集装箱、重甲盾卫与 Boss 部位伤害 +24%',
    lv2Effect: 'Lv.2：对重甲与 Boss 部位伤害 +42%',
    quote: '铁叔总装厂的传家宝，焊花溅脸上眼睛都不眨。',
    standardPool: false,
  },
  {
    id: 'metro_token',
    name: '旧时代纸质通勤票',
    shortEffect: '每次安全通过正值蓝门或金门额外 +25% 得分与 +1 兵（每幕限 3 次）',
    lv2Effect: 'Lv.2：每幕触发上限提升至 5 次',
    quote: '不刷脸、不联网，盖个戳就能坐完全程。',
    standardPool: false,
  },
  {
    id: 'vinyl_pick',
    name: '失真吉他拨片',
    shortEffect: '声波炮与新月刃命中目标施加 1.8s 易伤 +22%',
    lv2Effect: 'Lv.2：易伤提升至 +35% 并扩大冲击宽度',
    quote: '苏念演出甩飞的拨片，专克整齐划一的冰冷队列。',
    standardPool: false,
  },
  {
    id: 'analog_watch',
    name: '机械发条怀表',
    shortEffect: 'Boss 预警窗口延长 14%，极限闪避后获得 0.6s 暴击',
    lv2Effect: 'Lv.2：极限闪避后获得 1.1s 必暴击窗口',
    quote: '慢一秒快一秒都由人拧发条，绝不对时服务器。',
    standardPool: false,
  },
];

export const ALL_RELIC_MAP: Record<ExtendedRelicId, ExtendedRelicDef> = Object.fromEntries(
  ALL_RELIC_CONFIGS.map((r) => [r.id, r]),
) as Record<ExtendedRelicId, ExtendedRelicDef>;

export const ULTIMATE_MOD_CONFIGS: readonly UltimateModDef[] = [
  {
    id: 'mod_turret_tesla_grid',
    code: 'MOD-E1',
    title: '双炮台高压电网',
    tag: '控道截击',
    desc: '场上存在 2 座以上炮台时在车道间拉起高频高压电网，持续电击穿越的敌军。',
    recommendedCore: 'missile_turrets',
  },
  {
    id: 'mod_gate_detonate_overdrive',
    code: 'MOD-E2',
    title: '翻门殉爆超载',
    tag: '爆发翻门',
    desc: '每翻蓝一道门，引爆路旁老炮台释放 9m 过载震波并立刻部署满血新炮台。',
    recommendedCore: 'missile_turrets',
  },
  {
    id: 'mod_dash_echo_volley',
    code: 'MOD-C1',
    title: '残影复刻齐射',
    tag: '跨道集火',
    desc: '滑步留下的电青残影在消散前持续朝原车道补射 4 轮脉冲压制，覆盖双线。',
    recommendedCore: 'courier_afterimage',
  },
  {
    id: 'mod_crescent_charge_bank',
    code: 'MOD-C2',
    title: '蓄能双月连斩',
    tag: '节奏爆发',
    desc: '每次精准闪避或翻门积攒 1 层月刃充能（最多 3 层），下次跨道一次性倾泻超级月刃！',
    recommendedCore: 'courier_afterimage',
  },
  {
    id: 'mod_armor_shred_stack',
    code: 'MOD-M1',
    title: '重炮聚焦碎甲',
    tag: '定点攻坚',
    desc: '连续 1.2s 锁定同一车道目标叠加碎甲印记，最高对该侧 Boss 部位增伤 +55%。',
    recommendedCore: 'heavy_mech_flak',
  },
  {
    id: 'mod_break_aegis_recycle',
    code: 'MOD-M2',
    title: '碎甲护盾回收',
    tag: '以战养战',
    desc: '每击碎 1 座集装箱、盾卫或 Boss 部位，回收金属碎片立即回复 1 层临时护盾（每 8s 限 1 次）。',
    recommendedCore: 'heavy_mech_flak',
  },
];

export const ULTIMATE_MOD_MAP: Record<UltimateModId, UltimateModDef> = Object.fromEntries(
  ULTIMATE_MOD_CONFIGS.map((m) => [m.id, m]),
) as Record<UltimateModId, UltimateModDef>;

export const OMNI_TARGETED_PATCH_CONFIGS: readonly OmniTargetedPatchDef[] = [
  {
    id: 'patch_lane_dampener',
    code: 'PATCH 2.1',
    title: '偏好车道减速力场',
    analysisReason: '检测到您上一幕过度停留在单一偏好车道。',
    effectDesc: 'OMNI 在您高频停留的车道周期布设学习型扫描无人机与减速力场。',
    counterplayHint: '主动交替左右车道，或刻意前半段引诱后再反向利用空档。',
    triggerMetric: 'lane_bias',
  },
  {
    id: 'patch_turret_inspector',
    code: 'PATCH 2.4',
    title: '违规固定设施巡检',
    analysisReason: '检测到您大量依赖路旁焊装炮台拆除设施。',
    effectDesc: '新增高优巡检无人机，优先标记并削减路旁炮台 30% 续航时间。',
    counterplayHint: '优先点杀后排无人机，或改打导弹/翻门爆发降低站桩依赖。',
    triggerMetric: 'turret_heavy',
  },
  {
    id: 'patch_gate_armor_lock',
    code: 'PATCH 2.6',
    title: '分流闸机加厚护板',
    analysisReason: '检测到您频繁暴力覆写分流红门。',
    effectDesc: '常规红门翻蓝充能阈值提高 18%，但成功打成金门额外 +2 队员补偿！',
    counterplayHint: '尽早锁定目标红门集中开火，或直接绕道收取对侧军火/正蓝门。',
    triggerMetric: 'gate_flip_heavy',
  },
  {
    id: 'patch_shield_fast_track',
    code: 'PATCH 2.7',
    title: '403 偏转盾快速伺服',
    analysisReason: '检测到您擅长正面高频冲杀与快速切道。',
    effectDesc: '403 盾卫转向追踪延迟缩短 22%，但侧翼破防暴击倍率提升至 1.45×。',
    counterplayHint: '用更果断的假动作骗盾切侧，或使用追踪导弹与电弧链闪绕盾。',
    triggerMetric: 'dash_heavy',
  },
  {
    id: 'patch_mirage_injection',
    code: 'PATCH 2.8',
    title: '跨幕幻觉门混入协议',
    analysisReason: '检测到您的构筑已进入稳定高胜率区间。',
    effectDesc: '部分高额蓝门混入带像素闪烁的 AI 幻觉门，验真翻蓝后额外掉 1 件遗物充能。',
    counterplayHint: '对发光闪烁的高额蓝门先点射 3 发验真，再用声波炮或集火打翻。',
    triggerMetric: 'balanced',
  },
  {
    id: 'patch_truck_early_shift',
    code: 'PATCH 2.9',
    title: '503 货车动态变轨',
    analysisReason: '检测到您多次利用 503 货车诱导内讧清屏。',
    effectDesc: '503 货车锁定前增加一次提前嗅探变轨，但借刀撞爆目标的清屏半径扩大 20%。',
    counterplayHint: '等 503 发出锁道红光后再极限切道，反向收割更大范围借刀清屏。',
    triggerMetric: 'shield_rush',
  },
];

export const OMNI_TARGETED_PATCH_MAP: Record<OmniTargetedPatchId, OmniTargetedPatchDef> = Object.fromEntries(
  OMNI_TARGETED_PATCH_CONFIGS.map((p) => [p.id, p]),
) as Record<OmniTargetedPatchId, OmniTargetedPatchDef>;

export const ASCENSION_PATCH_CONFIGS: readonly AscensionPatchDef[] = [
  {
    level: 1,
    code: 'PATCH LV.1',
    title: '行为嗅探上线',
    ruleDesc: '跑图混入学习型扫描无人机，记忆你最近 3 次有效选道偏好并在偏好道布设减速区。',
    counterHint: '有意识交替走位或喂给 AI 假偏好。',
  },
  {
    level: 2,
    code: 'PATCH LV.2',
    title: '物流变轨升级',
    ruleDesc: '503 无人货车增加一次提前嗅探变轨，红门翻蓝需额外 +12% 充能。',
    counterHint: '观察锁道瞬间再切道，提前锁定目标红门。',
  },
  {
    level: 3,
    code: 'PATCH LV.3',
    title: '后排供能增援',
    ruleDesc: '精英与关键波次附带后排 200 维修机协同，必须优先切杀或链闪清后排。',
    counterHint: '善用导弹、电弧链闪或切侧先清后排维修机。',
  },
  {
    level: 4,
    code: 'PATCH LV.4',
    title: '幻觉渗透全域',
    ruleDesc: '全幕均可能出现带闪烁特征的 AI 幻觉门，未验真撞入会按真实负值扣兵。',
    counterHint: '养成先点射高额蓝门验真的习惯。',
  },
  {
    level: 5,
    code: 'PATCH LV.5',
    title: '主脑超频反制',
    ruleDesc: '三幕 Boss 护盾/攻击冷却提速 14% 并额外附加 1 项常规热更新词条，通关授予最高荣誉印章！',
    counterHint: '综合运用跨道滑步、打断窗口与 3×3 融合构筑破局。',
  },
];

export function createDefaultRunConfig(
  stageId: StageId = '1-3',
  squadId: PlayableSquadId = 'engineers',
  seed = 404101,
): RunConfig {
  return {
    stageId,
    squadId,
    seed,
    mode: 'campaign',
    rulesetVersion: RULESET_VERSION,
    contentVersion: CONTENT_VERSION,
    ascensionLevel: 0,
  };
}
