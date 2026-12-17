import type { WeaponId } from '../content/types';
import { DAMAGE_SOURCE_LABELS, type DamageSourceRole, type DefenseType } from './damageHistory';

/**
 * 独立弹道表现类型（严禁为了视觉区分篡改战斗判定用 weaponId 或 source）：
 * - 生成弹丸瞬间定格，飞行途中即使切换武器也保持原有外观与命中语言；
 * - 7 种主武器各自拥有独立几何轮廓、色彩/拖尾与命中反馈，与滑步月刃、炮台、机甲弹道彻底分离。
 */
export type ProjectileVisualKind =
  | 'rivet'
  | 'dual_pulse'
  | 'arc_coil'
  | 'overload_gatling'
  | 'micro_missile'
  | 'breach_shotgun'
  | 'sonic_cannon'
  | 'crescent_blade'
  | 'dash_bolt'
  | 'turret_gold'
  | 'mech_shell'
  | 'mech_flak';

export function resolvePlayerWeaponVisualKind(weaponId: WeaponId): ProjectileVisualKind {
  switch (weaponId) {
    case 'rivet_rifle':
      return 'rivet';
    case 'dual_pulse':
      return 'dual_pulse';
    case 'arc_coil':
      return 'arc_coil';
    case 'overload_gatling':
      return 'overload_gatling';
    case 'micro_missiles':
      return 'micro_missile';
    case 'breach_shotgun':
      return 'breach_shotgun';
    case 'sonic_cannon':
      return 'sonic_cannon';
  }
}

export type ProtectionKind = 'hurt' | 'parry' | 'aegis' | 'estop';

export function criticalLevel(troops: number): 0 | 1 | 2 | 3 {
  return troops === 1 ? 3 : troops === 2 ? 2 : troops === 3 ? 1 : 0;
}

export type DamageFeedbackKind =
  | 'light_loss'
  | 'heavy_loss'
  | 'mech_downgrade'
  | 'shield_block'
  | 'precision_dodge'
  | 'parry_block'
  | 'estop_rescue';

/**
 * 统一战损表现结果（引擎一次性构造，3D 场景、HUD、音频共同消费，禁止跨帧差分反推伤害）。
 */
export interface CombatDamageFeedback {
  id: number;
  tick: number;
  kind: DamageFeedbackKind;
  sourceRole: DamageSourceRole;
  /** 从玩家位置指向伤害来源，0 表示正面。 */
  direction: number;
  sourceLabel: string;
  shortSourceLabel: string;
  x: number;
  z: number;
  troopsBefore: number;
  troopsAfter: number;
  mechsBefore: number;
  mechsAfter: number;
  actualLoss: number;
  netDelta: number;
  ejectedVisualCount: number;
  aegisBefore?: number;
  aegisAfter?: number;
  preventedBy?: DefenseType;
}

const SHORT_DAMAGE_LABELS: Partial<Record<DamageSourceRole, string>> = {
  drone: '404 蜘蛛群',
  shieldbot: '403 盾卫',
  sniper_drone: '401 狙击机',
  crane_builder: '408 吊机',
  healer_bot: '200 维修机',
  cargo_truck: '503 货车',
  patch_drone: '扫描无人机',
  volt_leech: '水电跳蛛',
  capacitor_warden: '蓄能盾机',
  prism_weaver: '折射棱镜机',
  audit_turret_drone: '秩序审计机',
  red_gate: '未翻红门',
  mirage_gate: '幻觉陷阱门',
  laser_wall: '高压激光墙',
  container_block: '集装箱路障',
  arc_conduit: '高压电弧带',
  boss_railgun: '轨道主炮',
  boss_beam: '追扫激光',
  boss_ball_lightning: '球形闪电',
  boss_storm_strike: '超频落雷',
  elite_twin_shield: '双盾队长',
  elite_crusher: '分拣冲压车',
  elite_arc_sweeper: '电弧清道夫',
  elite_broodmother: '磁轨母巢',
  elite_holo_sentinel: '全息双子',
  elite_mirror_engineers: '镜像工程班',
  boss_omni_ring: '数据环射线',
};

export function getShortDamageSourceLabel(role: DamageSourceRole): string {
  return SHORT_DAMAGE_LABELS[role] ?? DAMAGE_SOURCE_LABELS[role] ?? '敌方火力';
}

export function buildCombatDamageFeedback(params: {
  id: number;
  tick: number;
  sourceRole: DamageSourceRole;
  speciesLabel?: string;
  direction?: number;
  x: number;
  z: number;
  troopsBefore: number;
  troopsAfter: number;
  mechsBefore: number;
  mechsAfter: number;
  aegisBefore?: number;
  aegisAfter?: number;
  preventedBy?: DefenseType;
}): CombatDamageFeedback {
  const actualLoss = Math.max(0, params.troopsBefore - params.troopsAfter);
  const netDelta = params.troopsAfter - params.troopsBefore;
  const mechsLost = Math.max(0, params.mechsBefore - params.mechsAfter);

  let kind: DamageFeedbackKind;
  let ejectedVisualCount = 0;

  if (params.preventedBy === 'estop') {
    kind = 'estop_rescue';
  } else if (params.preventedBy === 'aegis') {
    kind = 'shield_block';
  } else if (params.preventedBy === 'dash_shield') {
    kind = 'precision_dodge';
  } else if (params.preventedBy === 'parry') {
    kind = 'parry_block';
  } else if (mechsLost > 0) {
    kind = 'mech_downgrade';
    ejectedVisualCount = Math.min(actualLoss, 2);
  } else if (actualLoss >= 3 || (params.troopsBefore > 0 && actualLoss / params.troopsBefore >= 0.25)) {
    kind = 'heavy_loss';
    ejectedVisualCount = Math.min(actualLoss, 3);
  } else {
    kind = 'light_loss';
    ejectedVisualCount = Math.min(actualLoss, 1);
  }

  return {
    id: params.id,
    tick: params.tick,
    kind,
    sourceRole: params.sourceRole,
    direction: params.direction ?? 0,
    sourceLabel: params.speciesLabel ?? DAMAGE_SOURCE_LABELS[params.sourceRole] ?? '敌方火力',
    shortSourceLabel: params.speciesLabel ?? getShortDamageSourceLabel(params.sourceRole),
    x: params.x,
    z: params.z,
    troopsBefore: params.troopsBefore,
    troopsAfter: params.troopsAfter,
    mechsBefore: params.mechsBefore,
    mechsAfter: params.mechsAfter,
    actualLoss,
    netDelta,
    ejectedVisualCount,
    aegisBefore: params.aegisBefore,
    aegisAfter: params.aegisAfter,
    preventedBy: params.preventedBy,
  };
}

/**
 * 战斗火力弹丸数计算（严格与视觉编队人数上限解耦）：
 * 保持既有 1-3 黄金基线与全九关 DPS 曲线完全一致，允许渲染层独立表达队形缩编与离队剪影。
 */
export function computeCombatPrimarySalvoCount(troopCount: number, mechCount: number): number {
  const remaining = Math.max(0, troopCount - mechCount * 12);
  const maxLegacyVisible = mechCount > 0 ? 4 : 7;
  const legacySoldiers =
    troopCount <= 0
      ? 0
      : Math.min(maxLegacyVisible, Math.max(mechCount > 0 ? 2 : 1, Math.ceil(remaining * 0.65)));
  return Math.min(4, Math.max(2, Math.ceil(legacySoldiers * 0.6)));
}
