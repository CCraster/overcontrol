import {
  STAGE_MAP,
  type ExtendedRelicId,
  type OmniTargetedPatchId,
  type PlayableSquadId,
  type RunMode,
  type StageId,
} from '../content/campaign';
import type { WeaponId } from '../content/types';
import type { M1CoreBuildId, M1SynergyId } from '../engine/m1Director';
import type { M1Snapshot } from '../engine/m1Prototype';
import type { RenderPoolStats } from '../engine/battleTelemetry';

export type DebugTimeScale = 0.25 | 0.5 | 1 | 2;
export const DEBUG_TIME_SCALES: readonly DebugTimeScale[] = [0.25, 0.5, 1, 2];

export type DebugPhasePresetId =
  | 'checkpoint_1'
  | 'checkpoint_2'
  | 'encounter_p1'
  | 'encounter_p2'
  | 'omni_rings'
  | 'encounter_p3'
  | 'encounter_p4';

export interface DebugPhasePreset {
  id: DebugPhasePresetId;
  label: string;
  desc: string;
  tone: 'cyan' | 'accent' | 'phase2' | 'gold';
}

export type DebugDamageCaseId = 'light_hit' | 'heavy_hit' | 'shield_block' | 'estop_trigger';

export interface DebugDamageCaseOption {
  id: DebugDamageCaseId;
  label: string;
  desc: string;
  tone: 'warn' | 'bad' | 'cyan' | 'gold';
}

export const DEBUG_DAMAGE_CASES: readonly DebugDamageCaseOption[] = [
  { id: 'light_hit', label: '轻伤 -2', desc: '触发普通掉兵与受击反馈', tone: 'warn' },
  { id: 'heavy_hit', label: '重伤 -6', desc: '触发大额损兵与高危反馈', tone: 'bad' },
  { id: 'shield_block', label: '破盾抵挡', desc: '补 1 层离网护盾并吃一击', tone: 'cyan' },
  { id: 'estop_trigger', label: '急停保命', desc: '配急停+3兵并吃致命伤清屏', tone: 'gold' },
];

export type DebugSpawnId =
  | 'spider_pack'
  | 'boss_strikers'
  | 'shieldbot'
  | 'sniper_drone'
  | 'cargo_truck'
  | 'healer_bot'
  | 'crane_builder'
  | 'patch_drone'
  | 'volt_leech'
  | 'capacitor_warden'
  | 'prism_weaver'
  | 'audit_turret_drone'
  | 'red_blue_gate'
  | 'mirage_gate'
  | 'bribe_gate'
  | 'fuel_barrel'
  | 'chained_barrels'
  | 'patrol_convoy'
  | 'weapon_crate'
  | 'arc_conduit'
  | 'surge_pylon';

export interface DebugSpawnOption {
  id: DebugSpawnId;
  label: string;
  group: 'enemy_common' | 'enemy_act' | 'mechanic';
}

export const DEBUG_SPAWN_OPTIONS: readonly DebugSpawnOption[] = [
  { id: 'spider_pack', label: '404 蜘蛛群', group: 'enemy_common' },
  { id: 'boss_strikers', label: 'Boss 突击波', group: 'enemy_common' },
  { id: 'shieldbot', label: '403 防暴盾卫', group: 'enemy_common' },
  { id: 'sniper_drone', label: '401 狙击机', group: 'enemy_common' },
  { id: 'cargo_truck', label: '503 无人货车', group: 'enemy_common' },
  { id: 'healer_bot', label: '200 维修机', group: 'enemy_common' },
  { id: 'crane_builder', label: '408 吊机', group: 'enemy_common' },
  { id: 'patch_drone', label: '扫描无人机', group: 'enemy_act' },
  { id: 'volt_leech', label: '水电跳蛛', group: 'enemy_act' },
  { id: 'capacitor_warden', label: '蓄能盾机', group: 'enemy_act' },
  { id: 'prism_weaver', label: '折射棱镜机', group: 'enemy_act' },
  { id: 'audit_turret_drone', label: '秩序审计机', group: 'enemy_act' },
  { id: 'red_blue_gate', label: '红蓝闸门', group: 'mechanic' },
  { id: 'mirage_gate', label: '幻觉假门', group: 'mechanic' },
  { id: 'bribe_gate', label: 'OMNI 贿赂门', group: 'mechanic' },
  { id: 'fuel_barrel', label: '高爆橙核', group: 'mechanic' },
  { id: 'chained_barrels', label: '双联链式油桶', group: 'mechanic' },
  { id: 'patrol_convoy', label: '巡航押运车', group: 'mechanic' },
  { id: 'weapon_crate', label: '军火补给箱', group: 'mechanic' },
  { id: 'arc_conduit', label: '高压电弧带', group: 'mechanic' },
  { id: 'surge_pylon', label: '充能电容柱', group: 'mechanic' },
];

export interface DebugBossShortcut {
  id: string;
  stageId: StageId;
  presetId: DebugPhasePresetId;
  label: string;
  act: 1 | 2 | 3;
  tone: DebugPhasePreset['tone'];
}

/** 全三幕九关精英与三大 Boss 一键跨关直达表（支持从首页/中枢/任意关卡一步切关并进入目标阶段）。 */
export const DEBUG_BOSS_SHORTCUTS: readonly DebugBossShortcut[] = [
  { id: '1-1-p1', stageId: '1-1', presetId: 'encounter_p1', label: '1-1 双盾精英', act: 1, tone: 'cyan' },
  { id: '1-2-p1', stageId: '1-2', presetId: 'encounter_p1', label: '1-2 冲压车', act: 1, tone: 'cyan' },
  { id: '1-3-p1', stageId: '1-3', presetId: 'encounter_p1', label: '1-3 ROUTE P1', act: 1, tone: 'accent' },
  { id: '1-3-p2', stageId: '1-3', presetId: 'encounter_p2', label: '1-3 双电容 P2', act: 1, tone: 'phase2' },
  { id: '1-3-p3', stageId: '1-3', presetId: 'encounter_p3', label: '1-3 轨道炮 P3', act: 1, tone: 'gold' },
  { id: '2-1-p1', stageId: '2-1', presetId: 'encounter_p1', label: '2-1 清道夫', act: 2, tone: 'cyan' },
  { id: '2-2-p1', stageId: '2-2', presetId: 'encounter_p1', label: '2-2 蜘蛛母体', act: 2, tone: 'cyan' },
  { id: '2-3-p1', stageId: '2-3', presetId: 'encounter_p1', label: '2-3 VOLT P1', act: 2, tone: 'accent' },
  { id: '2-3-p2', stageId: '2-3', presetId: 'encounter_p2', label: '2-3 双涡轮 P2', act: 2, tone: 'phase2' },
  { id: '2-3-p3', stageId: '2-3', presetId: 'encounter_p3', label: '2-3 雷暴 P3', act: 2, tone: 'gold' },
  { id: '3-1-p1', stageId: '3-1', presetId: 'encounter_p1', label: '3-1 双子卫士', act: 3, tone: 'cyan' },
  { id: '3-2-p1', stageId: '3-2', presetId: 'encounter_p1', label: '3-2 镜像班', act: 3, tone: 'cyan' },
  { id: '3-3-p1', stageId: '3-3', presetId: 'encounter_p1', label: '3-3 OMNI P1', act: 3, tone: 'accent' },
  { id: '3-3-p2', stageId: '3-3', presetId: 'encounter_p2', label: '3-3 假牌匾', act: 3, tone: 'phase2' },
  { id: '3-3-rings', stageId: '3-3', presetId: 'omni_rings', label: '3-3 四数据环', act: 3, tone: 'phase2' },
  { id: '3-3-p3', stageId: '3-3', presetId: 'encounter_p3', label: '3-3 红总闸', act: 3, tone: 'gold' },
  { id: '3-3-p4', stageId: '3-3', presetId: 'encounter_p4', label: '3-3 OMNI Ω', act: 3, tone: 'accent' },
];

export interface DebugWeaponOption {
  id: WeaponId;
  label: string;
  shortLabel: string;
}

export const DEBUG_WEAPON_OPTIONS: readonly DebugWeaponOption[] = [
  { id: 'rivet_rifle', label: '工业高压铆钉枪', shortLabel: '铆钉枪' },
  { id: 'dual_pulse', label: '双持手台脉冲微冲', shortLabel: '双脉冲' },
  { id: 'breach_shotgun', label: '破门炽橙重霰弹', shortLabel: '重霰弹' },
  { id: 'micro_missiles', label: '追踪微导弹群', shortLabel: '微导弹' },
  { id: 'arc_coil', label: '高压电弧线圈', shortLabel: '电弧线圈' },
  { id: 'sonic_cannon', label: '失真声波震荡炮', shortLabel: '声波炮' },
  { id: 'overload_gatling', label: '过载电弧加特林', shortLabel: '过载炮' },
];

/**
 * 按当前关卡动态返回全部合法阶段直达预设，彻底消除 2/3 幕仍显示 ROUTE-01 文案的历史问题。
 */
export function getStageDebugPhases(stageId: StageId): readonly DebugPhasePreset[] {
  const stage = STAGE_MAP[stageId];
  const list: DebugPhasePreset[] = [
    {
      id: 'checkpoint_1',
      label: '检查站 1（核心）',
      desc: '弹出核心流派 3 选 1',
      tone: 'cyan',
    },
  ];
  if (stage.checkpointDistances.length >= 2) {
    list.push({
      id: 'checkpoint_2',
      label: '检查站 2（协同）',
      desc: '弹出二阶协同 3 选 1',
      tone: 'cyan',
    });
  }

  if (stage.encounterId === 'boss_route01') {
    list.push(
      { id: 'encounter_p1', label: 'ROUTE-01 · P1/机甲', desc: '合体机甲入场迎战龙门主机', tone: 'accent' },
      { id: 'encounter_p2', label: 'ROUTE-01 · P2 双电容', desc: '偏转盾 + 左右散热电容', tone: 'phase2' },
      { id: 'encounter_p3', label: 'ROUTE-01 · P3 轨道炮', desc: '双联轨道炮蓄能与暖阳解放', tone: 'gold' },
    );
  } else if (stage.encounterId === 'boss_volt02') {
    list.push(
      { id: 'encounter_p1', label: 'VOLT-02 · P1 供电阵', desc: '直达供能主脑一阶段电弧带', tone: 'accent' },
      { id: 'encounter_p2', label: 'VOLT-02 · P2 双涡轮', desc: '双联旋转磁电涡轮柱', tone: 'phase2' },
      { id: 'encounter_p3', label: 'VOLT-02 · P3 雷暴', desc: '全桥面高频超频雷暴', tone: 'gold' },
    );
  } else if (stage.encounterId === 'boss_omni99') {
    list.push(
      { id: 'encounter_p1', label: 'OMNI · P1 秩序重演', desc: '直达总控核心与伙伴接力', tone: 'accent' },
      { id: 'encounter_p2', label: 'OMNI · P2 假 S 牌匾', desc: '自动保送诱导牌匾与签字封印', tone: 'phase2' },
      { id: 'omni_rings', label: 'OMNI · P2 四重数据环', desc: '碎匾后四重旋转数据环射击', tone: 'phase2' },
      { id: 'encounter_p3', label: 'OMNI · P3 实体总闸', desc: '归中对准并下拉人类文明实体红总闸（触发假断电反转）', tone: 'gold' },
      { id: 'encounter_p4', label: 'OMNI Ω · P4 奇点暴走', desc: '假断电进化终局战：双拍裁决 + 安全侧锚点反制', tone: 'accent' },
    );
  } else {
    list.push(
      { id: 'encounter_p1', label: `${stage.encounterName} · P1`, desc: `直达 ${stage.code} 关底精英开场`, tone: 'accent' },
      { id: 'encounter_p2', label: `${stage.encounterName} · P2`, desc: '精英半血二阶段高频攻势', tone: 'phase2' },
    );
  }
  return list;
}

export function getStageBeatCount(stageId: StageId): number {
  return STAGE_MAP[stageId].encounterId === 'boss_route01' ? 10 : 12;
}

export interface DebugReproPayload {
  schema: 'overcontrol-debug-repro-v1';
  capturedAtIso: string;
  stageId: StageId;
  runMode: RunMode;
  seed: number;
  squadId: PlayableSquadId;
  weaponId: WeaponId;
  permanentWeaponId: WeaponId;
  coreBuild: M1CoreBuildId | null;
  synergyBuild: M1SynergyId | null;
  ascensionLevel: number;
  activeTargetedPatches: readonly OmniTargetedPatchId[];
  troopCount: number;
  aegisCharges: number;
  estopCharges: number;
  relics: readonly { id: ExtendedRelicId; level: number }[];
  tick: number;
  elapsedSec: number;
  scrollDistance: number;
  boss: {
    encounterId: string;
    phase: string | number;
    hp: number;
    maxHp: number;
  } | null;
  timeScale: DebugTimeScale;
  godMode: boolean;
  damageBoost: boolean;
  score: number;
  rank: 'S' | 'A' | 'B';
  downtimeRatio: number;
  overcontrolCharge: number;
  overcontrolBurstsUsed: number;
  renderPools?: RenderPoolStats;
}

export function buildDebugReproPayload(
  snap: M1Snapshot,
  opts: {
    timeScale: DebugTimeScale;
    godMode: boolean;
    damageBoost?: boolean;
    renderPools?: RenderPoolStats;
  },
): DebugReproPayload {
  return {
    schema: 'overcontrol-debug-repro-v1',
    capturedAtIso: new Date().toISOString(),
    stageId: snap.stageId,
    runMode: snap.runMode,
    seed: snap.runSeed,
    squadId: snap.startingSquadId,
    weaponId: snap.weaponId,
    permanentWeaponId: snap.permanentWeaponId,
    coreBuild: snap.coreBuild,
    synergyBuild: snap.synergyBuild,
    ascensionLevel: snap.ascensionLevel,
    activeTargetedPatches: [...snap.activeTargetedPatches],
    troopCount: snap.troopCount,
    aegisCharges: snap.aegisCharges,
    estopCharges: snap.estopCharges,
    relics: snap.relicSummaries.map((r) => ({ id: r.id, level: r.level })),
    tick: snap.telemetry.tick,
    elapsedSec: Number(snap.elapsed.toFixed(3)),
    scrollDistance: Number(snap.scrollDistance.toFixed(2)),
    boss: snap.boss
      ? {
          encounterId: snap.boss.encounterId,
          phase: snap.boss.phase,
          hp: Math.round(snap.boss.hp),
          maxHp: Math.round(snap.boss.maxHp),
        }
      : null,
    timeScale: opts.timeScale,
    godMode: opts.godMode,
    damageBoost: opts.damageBoost ?? snap.debugDamageBoost,
    score: snap.score,
    rank: snap.rank,
    downtimeRatio: Number(snap.telemetry.downtimeRatio.toFixed(4)),
    overcontrolCharge: Math.round(snap.overcontrolCharge),
    overcontrolBurstsUsed: snap.overcontrolBurstsUsed,
    ...(opts.renderPools ? { renderPools: { ...opts.renderPools } } : {}),
  };
}
