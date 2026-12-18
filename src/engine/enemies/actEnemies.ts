import type { ActId, StageId } from '../../content/campaign';
import type { M1Enemy, M1Projectile } from '../m1Prototype';

/**
 * M4 全 9 关逐关差异化敌群物种标识：
 * - 第一幕（404 物流枢纽）：
 *   1-1 外环审查闸：spider_404（404 分拣蜘蛛） / shieldbot_403（403 防暴盾卫） + 401 狙击引导机
 *   1-2 双层货运分流廊：freight_loader（503 重装搬运机） / shieldbot_403 + 503 冲锋货车 / 408 吊装机
 *   1-3 主脑核心枢纽：spider_404 / shieldbot_403 + 完整 404 核心编队（保持 1-3 黄金基线完全兼容）
 * - 第二幕（巨涡能源大坝）：
 *   2-1 泄洪引水廊：hydro_skimmer（高压水电浮艇兵） / coil_sentinel（涡轮绝缘重盾卫） + 跳蛛
 *   2-2 散热涡轮桥：turbine_drone（双旋翼散热涡轮机） / coil_sentinel + 补丁机 / 蓄能盾机
 *   2-3 VOLT-02 蓄能主闸：arc_striker（超频特斯拉突击机） / coil_sentinel + 跳蛛 / 蓄能盾机
 * - 第三幕（OMNI 奇点圣殿）：
 *   3-1 幻觉聚光长廊：mirage_wisp（纯白秩序浮游刃） / order_aegis（圣殿律法重盾卫） + 棱镜编织者
 *   3-2 纯白镜像试炼：mirror_striker（暗铂镜像执行体） / order_aegis + 审计狙击机
 *   3-3 OMNI 奇点圣殿：sanctuary_seraph（鎏金奇点圣卫） / order_aegis + 棱镜编织者 / 审计狙击机
 */
export type M1EnemySpecies =
  | 'spider_404'
  | 'shieldbot_403'
  | 'freight_loader'
  | 'hydro_skimmer'
  | 'coil_sentinel'
  | 'turbine_drone'
  | 'arc_striker'
  | 'mirage_wisp'
  | 'order_aegis'
  | 'mirror_striker'
  | 'sanctuary_seraph'
  | 'volt_leech'
  | 'capacitor_warden'
  | 'prism_weaver'
  | 'audit_turret_drone'
  | 'sniper_drone'
  | 'crane_builder'
  | 'healer_bot'
  | 'cargo_truck'
  | 'patch_drone';

/** 供调度中枢展示的 9 关专属敌兵阵容速览 */
export const STAGE_ENEMY_ROSTER_TAGS: Record<StageId, readonly string[]> = {
  '1-1': ['404 分拣蜘蛛', '403 防暴盾卫', '401 狙击引导机'],
  '1-2': ['503 重装搬运机', '503 冲锋货车', '408 路障吊装机'],
  '1-3': ['404 核心编队', '200 维修保洁机', 'ROUTE-01 龙门主机'],
  '2-1': ['高压水电浮艇兵', '涡轮绝缘重盾卫', '高压跳蛛'],
  '2-2': ['双旋翼散热涡轮机', 'AI 补丁无人机', '蓄能雷网盾机'],
  '2-3': ['超频特斯拉突击机', '涡轮绝缘重盾卫', 'VOLT-02 供能主脑'],
  '3-1': ['纯白秩序浮游刃', '棱镜双生编织者', '全息双子卫士'],
  '3-2': ['暗铂镜像执行体', '审计激光狙击机', '圣殿律法重盾卫'],
  '3-3': ['鎏金奇点圣卫', '圣殿律法重盾卫', 'OMNI v9.9 总控核心'],
};

export function resolveActBaseSpecies(actId: ActId, role: M1Enemy['role'], stageId?: StageId): M1EnemySpecies {
  if (role === 'drone') {
    if (stageId === '1-2') return 'freight_loader';
    if (stageId === '2-2') return 'turbine_drone';
    if (stageId === '2-3') return 'arc_striker';
    if (stageId === '3-2') return 'mirror_striker';
    if (stageId === '3-3') return 'sanctuary_seraph';
    if (actId === 'act2') return 'hydro_skimmer';
    if (actId === 'act3') return 'mirage_wisp';
    return 'spider_404';
  }
  if (role === 'shieldbot') {
    if (actId === 'act2') return 'coil_sentinel';
    if (actId === 'act3') return 'order_aegis';
    return 'shieldbot_403';
  }
  return role;
}

export function isAct1LegacySpecies(species: M1EnemySpecies | undefined): boolean {
  return species === 'spider_404' || species === 'shieldbot_403';
}

export function getActSpeciesDisplayName(species: M1EnemySpecies | undefined, fallbackRole: M1Enemy['role']): string {
  switch (species) {
    case 'freight_loader':
      return '503 重装搬运机';
    case 'hydro_skimmer':
      return '高压水电浮艇兵';
    case 'coil_sentinel':
      return '涡轮绝缘重盾卫';
    case 'turbine_drone':
      return '双旋翼散热涡轮机';
    case 'arc_striker':
      return '超频特斯拉突击机';
    case 'mirage_wisp':
      return '纯白秩序浮游刃';
    case 'mirror_striker':
      return '暗铂镜像执行体';
    case 'sanctuary_seraph':
      return '鎏金奇点圣卫';
    case 'order_aegis':
      return '圣殿律法重盾卫';
    default:
      return fallbackRole === 'drone' ? '404 分拣蜘蛛群' : '403 防暴盾卫';
  }
}

/**
 * 推进全 9 关专属小怪行为（纯确定性 60Hz，零 RNG 消耗，绝不触碰第一幕 1-3 黄金基线）：
 * - freight_loader (1-2)：中近距气动前冲加速，考验集火或霰弹破甲；
 * - hydro_skimmer (2-1)：顺水汽蛇形巡航，电弧带激活时提速；
 * - coil_sentinel (2 幕)：绝缘重盾被电弧或断路器过载破防后冷却恢复；
 * - turbine_drone (2-2)：双旋翼大振幅横向气流滑掠，拉扯走位；
 * - arc_striker (2-3)：周期性电弧突进脉冲，压迫切道节奏；
 * - mirage_wisp (3-1)：周期性全息相移滑步，可被声波/新月刃击碎；
 * - mirror_striker (3-2)：追踪并镜像逼近玩家当前车道，急切跨道可甩开其锁定；
 * - sanctuary_seraph (3-3)：优雅谐波双弧巡航并间歇展开奇点护膜，声波/新月刃可一击破膜；
 * - order_aegis (3 幕)：按节拍锁定玩家侧向，换道侧击打出弱点暴击。
 */
export function stepActSpeciesBehavior(
  enemy: M1Enemy,
  dt: number,
  elapsed: number,
  playerX: number,
  hasActiveConduit: boolean,
): void {
  const sp = enemy.species;
  if (!sp || sp === 'spider_404' || sp === 'shieldbot_403') return;

  if (sp === 'freight_loader') {
    if ((enemy.stunTimer ?? 0) <= 0 && enemy.z > -16 && enemy.z < -2.6) {
      enemy.z += 1.45 * dt;
    }
    return;
  }

  if (sp === 'hydro_skimmer') {
    if ((enemy.stunTimer ?? 0) <= 0 && enemy.z > -32 && enemy.z < -1.5) {
      const phase = elapsed * 3.4 + enemy.id * 1.17;
      const lateralSpeed = Math.cos(phase) * (hasActiveConduit ? 1.05 : 0.72);
      enemy.x = Math.max(-2.75, Math.min(2.75, enemy.x + lateralSpeed * dt));
    }
    return;
  }

  if (sp === 'turbine_drone') {
    if ((enemy.stunTimer ?? 0) <= 0 && enemy.z > -34 && enemy.z < -1.8) {
      const phase = elapsed * 3.9 + enemy.id * 1.53;
      const lateralSpeed = Math.cos(phase) * 1.25;
      enemy.x = Math.max(-2.78, Math.min(2.78, enemy.x + lateralSpeed * dt));
    }
    return;
  }

  if (sp === 'arc_striker') {
    if ((enemy.speciesOverloadTimer ?? 0) > 0) {
      const nextOverload = Math.max(0, (enemy.speciesOverloadTimer ?? 0) - dt);
      enemy.speciesOverloadTimer = nextOverload <= 1e-9 ? 0 : nextOverload;
      return;
    }
    if ((enemy.stunTimer ?? 0) <= 0 && enemy.z > -28 && enemy.z < -2.0) {
      const surge = Math.sin(elapsed * 4.4 + enemy.id * 0.91);
      if (surge > 0.62) {
        enemy.z += (hasActiveConduit ? 2.1 : 1.55) * dt;
      }
      enemy.x = Math.max(-2.72, Math.min(2.72, enemy.x + Math.cos(elapsed * 2.8 + enemy.id) * 0.55 * dt));
    }
    return;
  }

  if (sp === 'coil_sentinel') {
    if ((enemy.speciesOverloadTimer ?? 0) > 0) {
      // 消除 60Hz 浮点累加残差（例如 2.8 - 168/60 ≈ 4.77e-15），确保过载计时精确满 168 步即恢复护盾（R4-P2-02）
      const nextOverload = Math.max(0, (enemy.speciesOverloadTimer ?? 0) - dt);
      enemy.speciesOverloadTimer = nextOverload <= 1e-9 ? 0 : nextOverload;
      enemy.shieldActive = enemy.speciesOverloadTimer === 0;
    }
    return;
  }

  if (sp === 'mirage_wisp') {
    const cycle = (elapsed + enemy.id * 0.43) % 3.6;
    const isPhasing = (enemy.stunTimer ?? 0) <= 0 && cycle >= 2.55 && enemy.z > -30 && enemy.z < -2.4;
    enemy.phaseCloakActive = isPhasing;
    if (isPhasing) {
      const driftDir = enemy.x < playerX ? -1 : 1;
      enemy.x = Math.max(-2.7, Math.min(2.7, enemy.x + driftDir * 0.65 * dt));
    }
    return;
  }

  if (sp === 'mirror_striker') {
    if ((enemy.stunTimer ?? 0) <= 0 && enemy.z > -30 && enemy.z < -2.2) {
      // 镜像追踪玩家位置，但转向速率受限，急切跨道即可反制甩开
      const diff = playerX - enemy.x;
      const step = Math.max(-1.05, Math.min(1.05, diff * 1.15));
      enemy.x = Math.max(-2.72, Math.min(2.72, enemy.x + step * dt));
    }
    return;
  }

  if (sp === 'sanctuary_seraph') {
    const cycle = (elapsed + enemy.id * 0.51) % 4.0;
    const isBarrier = (enemy.stunTimer ?? 0) <= 0 && cycle >= 2.9 && enemy.z > -32 && enemy.z < -2.4;
    enemy.phaseCloakActive = isBarrier;
    if ((enemy.stunTimer ?? 0) <= 0 && enemy.z > -32 && enemy.z < -2.0) {
      const sway = Math.cos(elapsed * 2.6 + enemy.id * 1.13) * 0.88;
      enemy.x = Math.max(-2.7, Math.min(2.7, enemy.x + sway * dt));
    }
    return;
  }

  if (sp === 'order_aegis') {
    const desiredLane = playerX < 0 ? -1 : 1;
    enemy.speciesShieldTimer = (enemy.speciesShieldTimer ?? 0) + dt;
    if (enemy.speciesShieldTimer >= 0.92) {
      enemy.speciesShieldTimer = 0;
      enemy.shieldLane = desiredLane;
    }
  }
}

/** 按发射位置和命中时的盾面判断挡盾，转向经过正中时两侧均可穿过。 */
export function isShieldFacingProjectile(enemy: M1Enemy, proj: M1Projectile): boolean {
  const originSide = (proj.originX ?? proj.x) < 0 ? -1 : 1;
  return originSide * enemy.shieldVisualYaw >= 0.18;
}

/**
 * 结算各关专属小怪硬核克制与非克制抗性（v2.7.0 方案 B）：
 * - freight_loader (1-2)：非重甲武器 0.82x；破门霰弹 / 微导弹 / 机甲重炮 / 重穿甲模组打出 1.62x；
 * - hydro_skimmer (2-1)：常规清杂 0.78x；电弧 / 链闪模组 / 滑步盾期 / 导弹 / 重装打出 1.62x；
 * - coil_sentinel (2 幕)：电弧枪 / 链闪模组正面破盾独立打出 2.15x（不叠乘侧击倍率）+ 2.8s 过载 1.75x（过载期间连击统一 1.75x 且不续杯时长；正面普弹仅 0.10x）；
 * - turbine_drone (2-2)：高空双旋翼编队未反制 0.85x；双联脉冲 / 电弧 / 导弹 / 重装 / 滑步盾期 / 链闪模组打出 1.62x；
 * - arc_striker (2-3)：电容外壳非克制 0.82x；电弧枪 / 链闪模组触发 2.0s 过载（1.38x）+ 0.55s 硬直与 1.65x 增伤；
 * - mirage_wisp (3-1) & sanctuary_seraph (3-3)：相移/圣盾期非破幻武器仅 0.42x / 0.46x；声波 / 破幻模组 / 新月刃 / 滑步盾期直接击碎并打出 1.72x / 1.68x + 0.65s 硬直；
 * - mirror_striker (3-2)：同道正面折射仅 0.46x；跨道侧击（|playerX - enemy.x| >= 1.35）或声波 / 破幻模组 / 新月刃 / 滑步盾期打出 1.65x；
 * - order_aegis (3 幕)：从锁盾反侧绕道射击单源打出 2.25x 侧翼破防暴击（不与通用侧击叠乘，正面普弹仅 0.10x）。
 */
export function evaluateActSpeciesHit(
  enemy: M1Enemy,
  proj: M1Projectile,
  playerX: number,
  dashShieldActive: boolean,
  readOnly = false,
): {
  multiplier: number;
  shatteredEffect: 'coil_overload' | 'mirage_shatter' | 'order_flank' | null;
  replacesFlankMult?: boolean;
  /** 不与通用侧击倍率叠乘，取两者较高值（保留 order_aegis 的 replacesFlankMult 固定 2.25x 语义） */
  noFlankStack?: boolean;
} {
  const sp = enemy.species;
  if (!sp || sp === 'spider_404' || sp === 'shieldbot_403') {
    return { multiplier: 1, shatteredEffect: null };
  }
  const hasArcMod = Boolean(proj.modules?.includes('arc_chain_mod'));
  const hasSonicMod = Boolean(proj.modules?.includes('sonic_reveal_mod'));
  const hasBreachMod = Boolean(proj.modules?.includes('heavy_breach_mod'));

  if (sp === 'freight_loader') {
    if (
      proj.weaponId === 'breach_shotgun' ||
      proj.weaponId === 'micro_missiles' ||
      proj.kind === 'missile' ||
      proj.kind === 'flak' ||
      proj.kind === 'mech' ||
      hasBreachMod
    ) {
      return { multiplier: 1.62, shatteredEffect: null };
    }
    return { multiplier: 0.82, shatteredEffect: null };
  }

  if (sp === 'hydro_skimmer') {
    if (
      proj.weaponId === 'arc_coil' ||
      hasArcMod ||
      dashShieldActive ||
      proj.kind === 'missile' ||
      proj.kind === 'flak' ||
      proj.kind === 'mech'
    ) {
      return { multiplier: 1.62, shatteredEffect: null };
    }
    return { multiplier: 0.78, shatteredEffect: null };
  }

  if (sp === 'turbine_drone') {
    if (
      proj.weaponId === 'dual_pulse' ||
      proj.weaponId === 'arc_coil' ||
      proj.kind === 'missile' ||
      proj.kind === 'flak' ||
      proj.kind === 'mech' ||
      dashShieldActive ||
      hasArcMod
    ) {
      return { multiplier: 1.62, shatteredEffect: null };
    }
    return { multiplier: 0.85, shatteredEffect: null };
  }

  if (sp === 'arc_striker') {
    if (proj.weaponId === 'arc_coil' || hasArcMod) {
      const fresh = (enemy.speciesOverloadTimer ?? 0) <= 0;
      if (!readOnly) {
        enemy.speciesOverloadTimer = 2.0;
        enemy.stunTimer = Math.max(enemy.stunTimer ?? 0, 0.55);
      }
      return { multiplier: 1.65, shatteredEffect: !readOnly && fresh ? 'coil_overload' : null };
    }
    if ((enemy.speciesOverloadTimer ?? 0) > 0) {
      return { multiplier: 1.38, shatteredEffect: null };
    }
    return { multiplier: 0.82, shatteredEffect: null };
  }

  if (sp === 'coil_sentinel') {
    // 已处于过载窗口时，所有武器（含持续电弧命中）统一按 1.75x 结算且不重复刷新过载时长（R3-P1-02）
    if ((enemy.speciesOverloadTimer ?? 0) > 0) {
      return { multiplier: 1.75, shatteredEffect: null };
    }
    if (enemy.shieldActive && (proj.weaponId === 'arc_coil' || hasArcMod)) {
      if (!readOnly) {
        enemy.shieldActive = false;
        enemy.speciesOverloadTimer = 2.8;
      }
      return {
        multiplier: 2.15,
        shatteredEffect: !readOnly ? 'coil_overload' : null,
        noFlankStack: true,
      };
    }
    return { multiplier: 1, shatteredEffect: null };
  }

  if (sp === 'mirage_wisp' || sp === 'sanctuary_seraph') {
    const isPhaseBreaker = proj.weaponId === 'sonic_cannon' || hasSonicMod || Boolean(proj.isCrescent) || dashShieldActive;
    if (enemy.phaseCloakActive && isPhaseBreaker) {
      if (!readOnly) {
        enemy.phaseCloakActive = false;
        enemy.stunTimer = Math.max(enemy.stunTimer ?? 0, 0.65);
      }
      return {
        multiplier: sp === 'sanctuary_seraph' ? 1.68 : 1.72,
        shatteredEffect: !readOnly ? 'mirage_shatter' : null,
      };
    }
    if (enemy.phaseCloakActive) {
      return { multiplier: sp === 'sanctuary_seraph' ? 0.46 : 0.42, shatteredEffect: null };
    }
    return { multiplier: 1, shatteredEffect: null };
  }

  if (sp === 'mirror_striker') {
    const isMirrorBreak =
      proj.weaponId === 'sonic_cannon' ||
      hasSonicMod ||
      Boolean(proj.isCrescent) ||
      dashShieldActive ||
      Math.abs(playerX - enemy.x) >= 1.35;
    if (isMirrorBreak) {
      return { multiplier: 1.65, shatteredEffect: !readOnly ? 'order_flank' : null };
    }
    return { multiplier: 0.46, shatteredEffect: null };
  }

  if (sp === 'order_aegis') {
    if (enemy.shieldActive && !isShieldFacingProjectile(enemy, proj)) {
      return { multiplier: 2.25, shatteredEffect: !readOnly ? 'order_flank' : null, replacesFlankMult: true };
    }
    return { multiplier: 1, shatteredEffect: null };
  }

  return { multiplier: 1, shatteredEffect: null };
}

/**
 * 断路器切断或电容柱放电时同步击穿场上涡轮绝缘重盾卫与超频特斯拉突击机的导电外甲。
 */
export function overloadNearbyCoilSentinels(
  enemies: readonly M1Enemy[],
  originZ: number,
  range = 22,
  originX?: number,
): number {
  let count = 0;
  for (const e of enemies) {
    // 断路器覆盖整段车道，电容柱按放电中心的圆形范围生效。
    if (e.dead || Math.hypot(originX === undefined ? 0 : e.x - originX, e.z - originZ) > range) continue;
    if (e.species === 'coil_sentinel') {
      e.shieldActive = false;
      e.speciesOverloadTimer = Math.max(e.speciesOverloadTimer ?? 0, 2.8);
      e.hitFlash = 1;
      count += 1;
    } else if (e.species === 'arc_striker') {
      e.speciesOverloadTimer = Math.max(e.speciesOverloadTimer ?? 0, 2.2);
      e.stunTimer = Math.max(e.stunTimer ?? 0, 0.55);
      e.hitFlash = 1;
      count += 1;
    }
  }
  return count;
}
