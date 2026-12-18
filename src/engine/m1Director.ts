import {
  ALL_RELIC_CONFIGS,
  type ActId,
  type ExtendedRelicId,
  type PlayableSquadId,
  type StageDefinition,
  type OmniTargetedPatchId,
} from '../content/campaign';
import type { WeaponId } from '../content/types';

export type M1CoreBuildId = 'missile_turrets' | 'courier_afterimage' | 'heavy_mech_flak';
export type M1SynergyId = 'chain_overload' | 'twin_barrages' | 'aegis_overdrive';
export type M1ProtocolId = M1CoreBuildId | M1SynergyId;
export type M1StartingSquadId = PlayableSquadId;
export type M1DuoSynergyId =
  | 'thunder_swarm'
  | 'salvo_overclock'
  | 'bastion_lock'
  | 'arc_blink'
  | 'phantom_twin_blades'
  | 'mirror_parry'
  | 'slag_arc'
  | 'molten_fortress'
  | 'titan_breaker';
export type M1RelicId = ExtendedRelicId;

export type M1MutatorId = 'peak_shopping' | 'nap_promo' | 'shield_lockdown' | 'overclock_grid';

export interface M1RunMutator {
  id: M1MutatorId;
  code: string;
  title: string;
  desc: string;
}

export const M1_RUN_MUTATORS: readonly M1RunMutator[] = [
  {
    id: 'peak_shopping',
    code: 'MUT-11',
    title: '双十一峰值',
    desc: '跑图阶段分拣蜘蛛更密集，高爆橙核双倍刷新！',
  },
  {
    id: 'nap_promo',
    code: 'MUT-02',
    title: '午休大促销',
    desc: '跑图阶段高危休假红门增多，每次翻门额外齐射 3 枚追踪微导弹！',
  },
  {
    id: 'shield_lockdown',
    code: 'MUT-03',
    title: '403 盾墙封控',
    desc: '跑图阶段红激光墙减半，但 403 盾卫与 200 保洁维修机成对联动！',
  },
  {
    id: 'overclock_grid',
    code: 'MUT-04',
    title: '断电超频日',
    desc: '全队滑步冷却 -25%，跑图阶段 503 满载无人货车高频锁道冲锋！',
  },
];

export interface M1DuoSynergyDef {
  id: M1DuoSynergyId;
  /** 圣殿连闯按本节点累计破幻次数充能。 */
  mirageGuard?: { interval: number; limit: number };
  title: string;
  tag: string;
  desc: string;
}

/** 单局遗物槽位上限（5 选 3 构筑槽，确保正常流程有机到达 Lv.2 与满级拆件折现） */
export const MAX_RUN_RELIC_SLOTS = 3;

/** 构筑与协同单一事实源：同时驱动核心引擎数值结算与 UI 卡片展示文案，彻底杜绝虚标 */
export const M1_BUILD_STATS = {
  heavy_mech_flak: {
    bonusTroops: 4,
  },
  aegis_overdrive: {
    bonusTroops: 4,
    parryShieldSec: 0.4,
    bossCapDamageBonusPct: 25,
    bossCoreDamageBonusPct: 25,
  },
  titan_breaker: {
    // 重机甲穿甲重炮对 Boss 电容与核心的独立暴击乘区（替代基础 +25%，不二次叠乘）
    bossCapDamageBonusPct: 40,
    bossCoreDamageBonusPct: 40,
    pierceBonus: 1,
  },
  bastion_lock: {
    turretCapDamageBonusPct: 45,
  },
  chain_overload: {
    bossCapDamageBonusPct: 15,
  },
  courier_afterimage: {
    dashCooldownSec: 0.88,
  },
  arc_blink: {
    dashCooldownSec: 0.62,
  },
  mirror_parry: {
    parryShieldSec: 0.45,
    counterWaveMult: 2.2,
  },
} as const;

// 分幕协议的展示与结算共用参数，百分比按卡片上的整数记录。
export const DAM_PROTOCOL = {
  missileBonusPct: 22,
  pylonChargePct: 35,
  crescentTurbinePct: 18,
  flakWardenPct: 18,
  flakTurbinePct: 5,
  chainHops: 3,
  chainTurbinePct: 6,
  barrageRadius: 10,
  aegisVoltPct: 8,
} as const;

export const TEMPLE_PROTOCOL = {
  crescentBonusPct: 18,
  dashShieldBonusSec: 0.1,
  dashRefundSec: 0.2,
  flakBonusPct: 16,
  chainBonusPct: 20,
  aegisOmniPct: 25,
  turretShieldLimit: 1,
  mirageGuard: { interval: 4, limit: 1 },
  bastionGuard: { interval: 8, limit: 2 },
} as const;

/** 3×3 九种完全独立机制的双重协同融合（G4：杜绝通用增伤凑数，每组合拥有专属战斗规则） */
export function resolveDuoSynergy(
  core: M1CoreBuildId | null,
  syn: M1SynergyId | null,
  act: ActId = 'act1',
): M1DuoSynergyDef | null {
  if (!core || !syn) return null;
  const duo = describeDuo(core, syn, act);
  if (act !== 'act3') return duo;

  // 炮台能自行补一层盾，须积累更多破幻次数才能补第二层。
  const guard =
    duo.id === 'bastion_lock'
      ? TEMPLE_PROTOCOL.bastionGuard
      : syn === 'aegis_overdrive' || duo.id === 'salvo_overclock' || duo.id === 'phantom_twin_blades'
      ? TEMPLE_PROTOCOL.mirageGuard
      : null;
  if (guard) {
    duo.mirageGuard = guard;
    duo.desc += `连闯每破幻 ${guard.interval} 次补盾 1 层，最多补至 ${guard.limit} 层。`;
  }
  return duo;
}

function describeDuo(core: M1CoreBuildId, syn: M1SynergyId, act: ActId): M1DuoSynergyDef {
  const jumps = act === 'act2' ? DAM_PROTOCOL.chainHops : 2;
  const color = act === 'act2' ? '青白' : act === 'act3' ? '鎏金' : '紫青';
  if (core === 'missile_turrets') {
    if (syn === 'chain_overload') {
      return {
        id: 'thunder_swarm',
        title: '雷暴蜂群',
        tag: '工程 × 电弧',
        desc: `每枚追踪微导弹落地炸出 3 条${color}链式闪电穿刺后排敌群，快速清空维修机与狙击机。`,
      };
    }
    if (syn === 'twin_barrages') {
      return {
        id: 'salvo_overclock',
        title: '翻门饱和齐射',
        tag: '工程 × 扩流',
        desc: `双侧炮台射速提升且翻红门立刻齐射 8 枚导弹并释放 ${
          act === 'act2' ? DAM_PROTOCOL.barrageRadius : 9
        } 米震波，翻门即爆发清场。`,
      };
    }
    return {
      id: 'bastion_lock',
      title: '炮台护盾矩阵',
      tag: '工程 × 破核',
      desc:
        act !== 'act1'
          ? `焊装或翻门延长炮台寿命时补充 1 层离网护盾，最多补至 ${
              act === 'act3' ? TEMPLE_PROTOCOL.turretShieldLimit : 2
            } 层。`
          : `每次焊装或翻门续命炮台时补充 1 层离网护盾（上限 2 层），路侧炮台锁定 Boss 散热电容伤害 +${M1_BUILD_STATS.bastion_lock.turretCapDamageBonusPct}%。`,
    };
  }

  if (core === 'courier_afterimage') {
    if (syn === 'chain_overload') {
      return {
        id: 'arc_blink',
        title: '弧光闪切',
        tag: '残影 × 电弧',
        desc: `跨道滑步冷却降至 ${M1_BUILD_STATS.arc_blink.dashCooldownSec} 秒，每道新月冲击刃命中引爆 ${jumps} 跳${color}链闪并延长全息残影滞留。`,
      };
    }
    if (syn === 'twin_barrages') {
      return {
        id: 'phantom_twin_blades',
        title: '瞬移双月残影阵',
        tag: '残影 × 扩流',
        desc: '跨道起点与终点同步劈出双重新月冲击刃，双刃覆盖整条走廊高效清穿蜂群。',
      };
    }
    return {
      id: 'mirror_parry',
      title: '镜面弹反反击',
      tag: '残影 × 破核',
      desc: `跨道护盾弹反窗口延至 ${
        M1_BUILD_STATS.mirror_parry.parryShieldSec
      } 秒，成功弹反攻击瞬间立刻反劈 1 道 ${M1_BUILD_STATS.mirror_parry.counterWaveMult}× 暴击新月刃并重置滑步冷却。`,
    };
  }

  // heavy_mech_flak
  if (syn === 'chain_overload') {
    return {
      id: 'slag_arc',
      title: '熔渣电弧炮',
      tag: '机甲 × 电弧',
      desc: `蓝金机甲重炮与${
        act === 'act1' ? '炽橙' : color
      }霰弹命中触发 ${jumps} 跳高压电弧，对 403 偏转盾与集装箱造成双倍碎甲伤害。`,
    };
  }
  if (syn === 'twin_barrages') {
    return {
      id: 'molten_fortress',
      title: '熔核重炮堡垒',
      tag: '机甲 × 扩流',
      desc: `${act === 'act1' ? '炽橙' : color}霰弹扇面扩至 5 发，路侧伴随炮台同步发射穿透熔核重弹压制整排敌阵。`,
    };
  }
  return {
    id: 'titan_breaker',
    title: '泰坦碎核重装',
    tag: '机甲 × 破核',
    desc:
      act !== 'act1'
        ? '重机甲双管穿甲穿透 +1，弹反时触发免费重炮齐射。'
        : `重机甲双管穿甲穿透 +${M1_BUILD_STATS.titan_breaker.pierceBonus}，重炮与霰弹对 Boss 电容/核心增伤提升至 +${M1_BUILD_STATS.titan_breaker.bossCapDamageBonusPct}%（覆盖基础 +${M1_BUILD_STATS.aegis_overdrive.bossCapDamageBonusPct}%），跨道弹反触发免费重炮齐射。`,
  };
}

export interface M1ProtocolOption {
  id: M1ProtocolId;
  tier: 1 | 2;
  code: string;
  title: string;
  tag: string;
  accent: 'cyan' | 'gold' | 'violet' | 'orange';
  bonusText?: string;
  desc: string;
}

/** 第 1 检查站：3 大离线武装核心改装（严格承接 DESIGN_SPEC 与 G4 分层，数值源自 M1_BUILD_STATS） */
export const M1_CORE_BUILDS: readonly M1ProtocolOption[] = [
  {
    id: 'missile_turrets',
    tier: 1,
    code: 'SQ-00 // 老周改装',
    title: '翻门追踪导弹炮台',
    tag: '控场与翻门爆发',
    accent: 'gold',
    desc: '焊装双侧自动炮台，主武器切为弧线追踪微导弹（优先打击后排维修机与狙击机），炮台击杀为同道最近的门充能，翻红门追加齐射。',
  },
  {
    id: 'courier_afterimage',
    tier: 1,
    code: 'SQ-01 // 阿驰芯片',
    title: '快运残影新月刃',
    tag: '跨道闪避与斩切',
    accent: 'cyan',
    desc: `滑步冷却减半（${M1_BUILD_STATS.courier_afterimage.dashCooldownSec}s）；每次果断跨道留下电青全息残影并劈出宽幅穿透新月刃，0.35 秒内弹反可反劈并重置滑步。`,
  },
  {
    id: 'heavy_mech_flak',
    tier: 1,
    code: 'SQ-00 // 铁叔旧图纸',
    title: '蓝金机甲炽橙霰弹',
    tag: '穿甲拆箱与重炮',
    accent: 'orange',
    desc: `现场焊装蓝金重机甲（+${M1_BUILD_STATS.heavy_mech_flak.bonusTroops} 兵力），换装穿透炽橙高爆霰弹，强拆集装箱与 403 盾牌。离网护盾挡伤后震开近敌，重炮立即就绪。`,
  },
];

/** 第 2 检查站：3 大二阶协同超频模块（基础属性源自 M1_BUILD_STATS） */
export const M1_SYNERGY_CARDS: readonly M1ProtocolOption[] = [
  {
    id: 'chain_overload',
    tier: 2,
    code: 'SYNC-01 // 电弧增幅',
    title: '高压跳闪过载模块',
    tag: '链闪控场',
    accent: 'violet',
    desc: `火力命中触发双目标紫青链式闪电并提升射速，对 ROUTE-01 散热电容增伤 +${M1_BUILD_STATS.chain_overload.bossCapDamageBonusPct}%。`,
  },
  {
    id: 'twin_barrages',
    tier: 2,
    code: 'SYNC-02 // 齐射扩流',
    title: '双倍齐射扩张阀',
    tag: '爆发翻倍',
    accent: 'gold',
    desc: '追加伴随自动炮台，导弹 / 新月刃 / 炽橙霰弹齐射量提升，翻红门触发 9 米冲击震波。',
  },
  {
    id: 'aegis_overdrive',
    tier: 2,
    code: 'SYNC-03 // 破核校准',
    title: '手操抗冲破核协议',
    tag: '弹反破核',
    accent: 'cyan',
    desc: `增援 +${M1_BUILD_STATS.aegis_overdrive.bonusTroops} 兵力，跨道获得 ${M1_BUILD_STATS.aegis_overdrive.parryShieldSec} 秒偏转护盾弹反伤害，对 ROUTE-01 散热电容与核心伤害 +${M1_BUILD_STATS.aegis_overdrive.bossCapDamageBonusPct}%。`,
  },
];

export const M1_ALL_PROTOCOLS: readonly M1ProtocolOption[] = [...M1_CORE_BUILDS, ...M1_SYNERGY_CARDS];

// 卡片沿用协议身份和协同关系。按幕预先生成只读选项，快照可直接共享。
const actCards: Record<Exclude<ActId, 'act1'>, Record<M1ProtocolId, [title: string, desc: string]>> = {
  act2: {
    missile_turrets: [
      '高压导雷浮游炮',
      `双炮台配追踪导弹，对断路器、电容柱、水电跳蛛和蓄能盾机增伤 ${DAM_PROTOCOL.missileBonusPct}%。`,
    ],
    courier_afterimage: [
      '超频引雷残影斩',
      `跨道为电容柱充能 ${DAM_PROTOCOL.pylonChargePct}%，弹反返还滑步并反劈。新月刃对 VOLT-02 涡轮增伤 ${DAM_PROTOCOL.crescentTurbinePct}%。`,
    ],
    heavy_mech_flak: [
      '涡轮破甲电磁重炮',
      `穿甲重炮对蓄能盾机增伤 ${DAM_PROTOCOL.flakWardenPct}%，对 VOLT-02 涡轮增伤 ${DAM_PROTOCOL.flakTurbinePct}%。`,
    ],
    chain_overload: [
      '大坝过载跳闪网',
      `链闪可连续跳跃 ${DAM_PROTOCOL.chainHops} 次，对 VOLT-02 涡轮增伤 ${DAM_PROTOCOL.chainTurbinePct}%。`,
    ],
    twin_barrages: [
      '泄洪饱和雷暴齐射',
      `提升齐射量，切断断路器或翻门时释放 ${DAM_PROTOCOL.barrageRadius} 米雷暴震波。`,
    ],
    aegis_overdrive: [
      '法拉第偏转护盾',
      `跨道弹反球形闪电、雷暴或电弧时发射高压电弹，对 VOLT-02 增伤 ${DAM_PROTOCOL.aegisVoltPct}%。`,
    ],
  },
  act3: {
    missile_turrets: ['破幻声波导引炮', '双炮台配声波导弹，单发揭露幻觉门，命中即击碎棱镜机分身。'],
    courier_afterimage: [
      '失真残影双频刃',
      `新月刃对数据环、棱镜真身和审计机增伤 ${TEMPLE_PROTOCOL.crescentBonusPct}%。跨道弹反窗口延至 0.45 秒，弹反返还滑步并反劈，揭露幻觉门或刃击审计机返还 ${TEMPLE_PROTOCOL.dashRefundSec} 秒滑步冷却。`,
    ],
    heavy_mech_flak: [
      '总闸重锤碎环机甲',
      `对 OMNI v9.9 数据环、假 S 牌匾印章与镜像工程班增伤 ${TEMPLE_PROTOCOL.flakBonusPct}%。`,
    ],
    chain_overload: [
      '全频段失真共鸣链',
      `链闪共鸣，对 OMNI v9.9 数据环、棱镜机和幻觉门增伤 ${TEMPLE_PROTOCOL.chainBonusPct}%。`,
    ],
    twin_barrages: ['摇滚齐射破界波', '提升齐射量，翻门或揭露幻觉门时释放宽幅鎏金声波，清扫附近分身。'],
    aegis_overdrive: [
      '手操抗审计反击盾',
      `弹反审计红框或激光时发射穿透重击，对 OMNI v9.9 数据环和核心增伤 ${TEMPLE_PROTOCOL.aegisOmniPct}%。`,
    ],
  },
};

function specialize(act: keyof typeof actCards, options: readonly M1ProtocolOption[]) {
  return options.map((opt) => {
    const [title, desc] = actCards[act][opt.id];
    return { ...opt, title, desc };
  });
}
const protocolChoices = {
  act1: { 1: M1_CORE_BUILDS, 2: M1_SYNERGY_CARDS },
  act2: { 1: specialize('act2', M1_CORE_BUILDS), 2: specialize('act2', M1_SYNERGY_CARDS) },
  act3: { 1: specialize('act3', M1_CORE_BUILDS), 2: specialize('act3', M1_SYNERGY_CARDS) },
};

export function getProtocolChoicesForAct(actId: ActId, tier: 1 | 2): readonly M1ProtocolOption[] {
  return protocolChoices[actId][tier];
}

export function getProtocolOptionById(id: M1ProtocolId, actId: ActId = 'act1'): M1ProtocolOption {
  const cards = protocolChoices[actId];
  return cards[1].find((card) => card.id === id) ?? cards[2].find((card) => card.id === id)!;
}

export interface M1RelicDef {
  id: M1RelicId;
  name: string;
  category: 'resource' | 'defense' | 'survival' | 'mobility' | 'conversion';
  shortEffect: string;
  lv1Desc: string;
  lv2Desc: string;
}

/** 5 件全实装独立战斗机制的离线遗物（覆盖翻门转化 / 护盾防御 / 濒死急停 / 机动爆发 / 击杀续航五类） */
export const M1_RELIC_DEFS: readonly M1RelicDef[] = [
  {
    id: 'wrench_14',
    name: '沾油 14 号开口扳手',
    category: 'resource',
    shortEffect: '翻门充能加速',
    lv1Desc: '红门覆写充能效率 +35%，翻红门延长炮台 5 秒。',
    lv2Desc: '红门覆写充能效率 +60%，翻红门延长炮台 10 秒。',
  },
  {
    id: 'thermal_box',
    name: '贴着「别信导航」的保温箱',
    category: 'defense',
    shortEffect: '离网护盾+补员',
    lv1Desc: '获得 1 层离网护盾（完整抵挡下一次受伤）并补员 +2。',
    lv2Desc: '再追加 1 层离网护盾并补员 +3。',
  },
  {
    id: 'red_estop',
    name: '大红实体蘑菇急停按钮',
    category: 'survival',
    shortEffect: '濒死急停清屏',
    lv1Desc: '每局 1 次致命伤归零前自动拍下急停：保留 3 名队员、12 米震波清屏并无敌 1.2 秒。',
    lv2Desc: '濒死急停次数 +1（追加 1 次清屏保命）。',
  },
  {
    id: 'rock_tape',
    name: '未降噪走音摇滚老卡带',
    category: 'mobility',
    shortEffect: '滑步减CD+爆发',
    lv1Desc: '滑步冷却 -22%，跨道后 1.4 秒内主武器伤害 +28%。',
    lv2Desc: '滑步冷却 -34%，跨道后 1.8 秒内主武器伤害 +45%。',
  },
  {
    id: 'anti100_mug',
    name: '印着「拒绝 100% 优雅」搪瓷缸',
    category: 'conversion',
    shortEffect: '击杀转化召回',
    lv1Desc: '每累计击毁 16 名敌军自动召回 +1 名复工队员（上限 4 次）。',
    lv2Desc: '每累计击毁 11 名敌军自动召回 +1 名复工队员（上限 6 次）。',
  },
];

export const M1_RELIC_CATALOG: readonly string[] = M1_RELIC_DEFS.map((r) => r.name);

export const RUN_RELIC_SLOTS = 4;
export const RUN_RELIC_DEFS: readonly M1RelicDef[] = [
  ...M1_RELIC_DEFS,
  ...ALL_RELIC_CONFIGS.filter((r) => !r.standardPool).map((r) => ({
    id: r.id,
    name: r.name,
    category: 'conversion' as const,
    shortEffect: r.shortEffect,
    lv1Desc: r.shortEffect,
    lv2Desc: r.lv2Effect,
  })),
];

const damRelics = RUN_RELIC_DEFS.filter((r) => r.id === 'copper_fuse' || r.id === 'breaker_key');
const templeRelics = RUN_RELIC_DEFS.filter((r) => r.id === 'mirror_prism' || r.id === 'vinyl_pick');

export const CAMPAIGN_RELIC_POOLS: Record<ActId, readonly M1RelicDef[]> = {
  act1: M1_RELIC_DEFS,
  act2: [...M1_RELIC_DEFS, ...damRelics],
  act3: [...M1_RELIC_DEFS, ...damRelics, ...templeRelics],
};

export const M1_RELIC_BY_ID: Record<M1RelicId, M1RelicDef> = Object.fromEntries(
  RUN_RELIC_DEFS.map((r) => [r.id, r]),
) as Record<M1RelicId, M1RelicDef>;

export interface SeededRng {
  next: () => number;
  int: (min: number, maxInclusive: number) => number;
  bool: (prob?: number) => boolean;
  pick: <T>(items: readonly T[]) => T;
}

export function createSeededRng(seed: number): SeededRng {
  let state = (seed | 0) ^ 0x9e3779b9;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, maxInclusive: number) => min + Math.floor(next() * (maxInclusive - min + 1));
  const bool = (prob = 0.5) => next() < prob;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]!;
  return { next, int, bool, pick };
}

export type M1SpecialEnemyRole =
  | 'drone'
  | 'shieldbot'
  | 'sniper_drone'
  | 'crane_builder'
  | 'healer_bot'
  | 'cargo_truck'
  | 'patch_drone'
  | 'volt_leech'
  | 'capacitor_warden'
  | 'prism_weaver'
  | 'audit_turret_drone';

export interface DirectorGameState {
  troopCount: number;
  turretCount: number;
  mechCount: number;
  dashesUsed: number;
  barrelsExploded: number;
  gatesFlipped: number;
  coreBuild: M1CoreBuildId | null;
  scrollDistance: number;
  startingSquadId?: M1StartingSquadId;
}

export interface DirectorGateConfig {
  kind: 'add' | 'mul' | 'bribe';
  value: number;
  stepHp?: number;
  /** 先教翻蓝和增援，下一排蓝门再练习续射。 */
  tutorial?: 'blue' | 'gold';
  mirage?: boolean;
  moving?: boolean;
  /** 绑定真实互斥组的编号：同组道具与对侧高额红门中仅首个兑现方有效，另一侧原子撤离/关闭 */
  mutexGroupId?: number;
}

export interface DirectorSpawnApi {
  spawnGatePair: (z: number, left: DirectorGateConfig, right: DirectorGateConfig) => void;
  spawnSpiderCluster: (lane: 0 | 1 | 'wide', zCenter: number, count: number, hp: number) => void;
  spawnSpecialEnemy: (role: M1SpecialEnemyRole, lane: 0 | 1, z: number, hp?: number) => void;
  spawnProp: (
    kind: 'fuel_barrel' | 'weapon_crate' | 'laser_wall' | 'container_block' | 'gold_convoy' | 'cctv_camera',
    lane: 0 | 1,
    z: number,
    hp: number,
    rewardWeaponId?: WeaponId,
    mutexGroupId?: number,
  ) => void;
  announceEvent: (title: string, tone: 'cyan' | 'gold' | 'red', kind?: 'tutorial') => void;
  emitVoice: (lineId: string) => void;
}

export type RelayHero = 'achi' | 'linggong' | 'tieshu' | 'sunian';
export function isScanBeat(beat: number): boolean {
  return beat === 3 || beat === 7;
}

export const RELAY_ORDER = ['achi', 'linggong', 'tieshu', 'sunian'] as const;
export const RELAY_BEATS = [1, 4, 7, 10] as const;

export interface CampaignSpawnApi extends DirectorSpawnApi {
  conduit(lane: 0 | 1, z: number): void;
  spawnStrikerWave(z: number, count: number, hp: number): void;
  pylon(lane: 0 | 1, z: number): void;
  relay(hero: RelayHero): void;
  patch(id: OmniTargetedPatchId): void;
  patchStrength(id: OmniTargetedPatchId): number;
  spawnOmegaAnchor?(lane: 0 | 1, z: number, hp: number, cycle: number): void;
  clearExpiredOmegaAnchors?(activeCycle: number): void;
}

export interface DirectorEncounter {
  id: string;
  label: string;
}

/**
 * CH.01 高方差状态感知动态关卡导演 3.0（Phase 2 / G1+G2 重构）：
 * 1. 10 组紧凑节拍覆盖 980m 三段式跑图（约 78s 廊道 + 35–45s Boss 战，目标单局 100–150s，连续空跑 ≤3s）；
 * 2. 全程分布 11 组有效选门（3 段全覆盖，含 ≥6 次翻门机会、×2 险道门、双红危机门、OMNI 贿赂门与 3 处同 Z 真实互斥取舍）；
 * 3. 4 项开局词条 100% 兑现文案承诺（双倍橙核 / 额外红门 / 激光墙减半+盾卫维修联动 / 额外 503 货车）；
 * 4. 3 个状态感知节点按玩家当前兵力真实产生差异波次（低兵力提供爆桶/翻门止血窗口，高兵力追加精英压迫与高额回报）。
 */
export class M1RunDirector {
  private rng: SeededRng;
  private mutator: M1RunMutator;
  private lastLaserWorldDist = -999;
  private laserSlotCounter = 0;
  private encounterHistory: string[] = [];

  constructor(seed: number, mutatorOverride?: M1MutatorId, stage?: StageDefinition) {
    this.rng = createSeededRng(seed);
    const pool =
      stage && !stage.mechanics.includes('cargo_trucks')
        ? M1_RUN_MUTATORS.filter((m) => m.id !== 'overclock_grid')
        : M1_RUN_MUTATORS;
    const rolled = this.rng.pick(pool);
    this.mutator = mutatorOverride ? (pool.find((m) => m.id === mutatorOverride) ?? rolled) : rolled;
  }

  getMutator(): M1RunMutator {
    return this.mutator;
  }

  getHistory(): readonly string[] {
    return this.encounterHistory;
  }

  /** 单局选 3 件，跨幕连闯选 4 件。优先填满槽位再升到二级，满级后交给调用方折现。 */
  nextRelicDef(currentLevels: Partial<Record<M1RelicId, number>>, run = false, act: ActId = 'act1'): M1RelicDef | null {
    const pool = run ? RUN_RELIC_DEFS : CAMPAIGN_RELIC_POOLS[act];
    const owned = pool.filter((r) => (currentLevels[r.id] ?? 0) > 0);
    if (owned.length < (run ? RUN_RELIC_SLOTS : MAX_RUN_RELIC_SLOTS)) {
      const unowned = pool.filter((r) => (currentLevels[r.id] ?? 0) === 0);
      if (unowned.length > 0) return this.rng.pick(unowned);
    }
    const upgradable = owned.filter((r) => (currentLevels[r.id] ?? 0) === 1);
    if (upgradable.length > 0) return this.rng.pick(upgradable);
    return null;
  }

  /** 反制只保留前半程的两次混入。关卡原生幻觉和四级进阶独立生效。 */
  injectMirage(beat: number, level: number, strength: number): boolean {
    return beat % 3 === 1 && (level >= 4 || strength === 1 || (strength > 0 && beat < 6));
  }

  /** 新关卡的每波分为选门、敌群、机关三段。互斥补给与红门共用同一个世界纵坐标。 */
  spawnCampaignBeat(stage: StageDefinition, beat: number, level: number, api: CampaignSpawnApi): void {
    const has = (id: StageDefinition['mechanics'][number]) => stage.mechanics.includes(id);
    const lane = this.rng.pick([0, 1] as const);
    const other = lane === 0 ? 1 : 0;
    const format = stage.gameplayFormatId;
    const blitz = format === 'gate_blitz';
    const heist = format === 'convoy_heist';
    const scan = format === 'adaptive_scan';
    const audit = format === 'mirage_audit';
    const mirror = format === 'mirror_relay';
    const opening = beat === 0;
    const late = beat >= 6;
    const mut = this.mutator.id;
    this.encounterHistory.push(`${stage.id}/${beat}/${lane}`);
    if (level >= 5 && beat === 1) api.patch('patch_shield_fast_track');
    if (blitz && beat < 5) {
      if (beat === 0) {
        api.announceEvent('左右滑动 · 对准目标自动射击', 'cyan', 'tutorial');
        api.spawnSpiderCluster(0, -24, 2, 38);
        api.spawnSpiderCluster(1, -58, 2, 56);
      } else if (beat === 1) {
        api.announceEvent('对准红门 · 射到数字变蓝', 'red', 'tutorial');
        const red = { kind: 'add', value: -2, stepHp: 75, tutorial: 'blue' } as const;
        api.spawnGatePair(-55, { ...red, value: -3 }, red);
      } else if (beat === 2) {
        api.announceEvent('继续射击蓝门 · 穿过金门超频 12 秒', 'gold', 'tutorial');
        const blue = { kind: 'add', value: 2, stepHp: 92, tutorial: 'gold' } as const;
        api.spawnGatePair(-52, blue, { ...blue, value: 3 });
      } else if (beat === 3) {
        api.announceEvent('激光预警 · 快速滑到另一侧', 'red', 'tutorial');
        this.safeLaser(api, lane, -38, stage.beatDistances[beat]!);
      } else {
        api.announceEvent('避开激光 · 射击对侧红门', 'cyan', 'tutorial');
        this.safeLaser(api, lane, -31, stage.beatDistances[beat]!);
        this.spawnGateByLanes(api, -46, other, { kind: 'add', value: -2, stepHp: 50 }, { kind: 'add', value: 1 });
      }
      return;
    }
    if (format === 'volt02_storm' && beat === 3) api.patch('patch_gate_armor_lock');
    const pursuit = heist && (beat === 2 || beat === 6);
    const mutex = beat === (blitz ? 5 : heist ? 4 : 2) || beat === 8;
    const moving = scan ? beat % 2 === 1 || beat === 4 || beat === 8 : has('moving_gate') && beat % 3 === 1;
    const mirage =
      (audit && beat % 3 !== 1) ||
      (has('mirage_gate') && beat % 2 === 0) ||
      this.injectMirage(beat, level, api.patchStrength('patch_mirage_injection'));
    const red: DirectorGateConfig = {
      kind: 'add',
      value: mirage ? (late ? -8 : -6) : late ? -6 : -4,
      stepHp: late ? 92 : 60,
      moving,
      mirage,
      mutexGroupId: mutex ? beat : undefined,
    };
    const blue: DirectorGateConfig = {
      kind: 'add',
      value: mut === 'nap_promo' && beat % 4 === 3 ? -3 : blitz ? 1 : 2,
      stepHp: 55,
      moving,
    };
    // 前两波先通过闸门再让 503 锁道，避免高速连闯时选门与避撞重叠。
    // 追击时把门排在押运车后方，留出直接瞄准车身的窗口。
    // 幻觉门提前入场，让玩家有时间识破伪装后再选道。
    let gateZ = opening ? -34 : -29;
    if (heist) gateZ = pursuit ? -55 : beat < 2 ? -21 : -38;
    // 双盾后方留出识破幻觉门的射程，避免盾卫碰撞与过门同帧。
    else if (opening && format === 'omni99_finale') gateZ = -46;
    else if (scan && beat === 2) gateZ = -34;
    else if (!opening && audit) gateZ = -42;
    else if (!opening && mirror) gateZ = -44;
    else if (!opening && format === 'volt02_storm') gateZ = -37;
    this.spawnGateByLanes(api, gateZ, lane, red, blue);
    if (mutex)
      api.spawnProp(
        'weapon_crate',
        other,
        gateZ,
        100,
        beat !== 8 ? stage.recommendedWeaponCrate : 'breach_shotgun',
        beat,
      );
    // 首波留给本关主力与机关，前三波后再交替加入后排狙击。
    if (!opening && beat % 3 === 0) api.spawnSpecialEnemy('sniper_drone', beat % 2 ? 0 : 1, -36, late ? 820 : 535);
    if (beat === 7) api.spawnProp('cctv_camera', other, -16, 42);
    if (pursuit) api.spawnProp('gold_convoy', other, -23, late ? 880 : 630, late ? 'breach_shotgun' : 'micro_missiles');
    else if (!heist && !blitz && beat === 5) api.spawnProp('gold_convoy', other, -26, 410);
    if (beat === 9 && stage.recommendedWeaponCrate)
      api.spawnProp('weapon_crate', other, -48, 130, stage.recommendedWeaponCrate);

    const swarm = (late ? 10 : 7) + (blitz ? 4 : 0) + (mut === 'peak_shopping' ? 3 : 0);
    if (opening) {
      // 把第一排放进手机中景。镜像部队成对追位，圣卫从两翼重盾之间入场。
      if (mirror) {
        for (const side of [lane, other] as const) api.spawnSpiderCluster(side, -26, Math.floor(swarm / 2), 64);
      } else if (format === 'omni99_finale') {
        api.spawnSpiderCluster('wide', -26, 2, 62);
        api.spawnSpecialEnemy('shieldbot', lane, -31, 225);
        api.spawnSpecialEnemy('shieldbot', other, -31, 225);
        api.spawnSpiderCluster('wide', -37, swarm - 2, 62);
      } else {
        api.spawnSpiderCluster('wide', blitz ? -24 : heist ? -28 : -26, swarm, 62);
      }
      if (scan) api.spawnSpecialEnemy('patch_drone', other, -33);
      if (format === 'volt02_storm') api.pylon(other, -32);
    } else if (mirror) {
      // 镜像编队从两侧先后逼近，支援波追加对称盾卫，苏念接力时必有幻觉门。
      api.spawnSpiderCluster(lane, -39, Math.ceil(swarm / 2), late ? 110 : 64);
      api.spawnSpiderCluster(other, -54, Math.floor(swarm / 2), late ? 110 : 64);
      api.spawnSpecialEnemy('audit_turret_drone', other, -63, 165);
      if (beat % 3 === 1) {
        api.spawnSpecialEnemy('shieldbot', lane, -48, 215);
        api.spawnSpecialEnemy('shieldbot', other, -48, 215);
      }
    } else {
      // 跳蛛与电容柱同波，留出跨道预警和击破回充的窗口。
      const leech = stage.actId === 'act2' && (scan ? beat % 3 === 2 : beat % 2 === 1);
      api.spawnSpiderCluster('wide', -47, swarm - Number(leech), late ? 112 : 62);
      if (leech) api.spawnSpecialEnemy('volt_leech', lane, -39, late ? 145 : format === 'volt02_storm' ? 80 : 95);
    }
    if (!opening && (beat % 3 === 0 || mut === 'shield_lockdown')) {
      // 每六波以专属单位替代一台盾卫，保留其余波次的绕盾战术。
      if (stage.actId === 'act2' && beat % 6 === 0) {
        // 雷暴关的盾机挡在蓝门前，先释放电浪，再让玩家选门。
        const storm = format === 'volt02_storm';
        api.spawnSpecialEnemy('capacitor_warden', other, storm ? -23 : -53, storm ? 340 : late ? 490 : 320);
      } else if (stage.actId === 'act3' && beat % 6 === 3) {
        // 首次出现时错开狙击锁定和双侧幻象抵达的时刻。
        api.spawnSpecialEnemy('prism_weaver', other, late ? -53 : -64, late ? 490 : 230);
      } else {
        api.spawnSpecialEnemy('shieldbot', other, -53, late ? 370 : 225);
      }
      if (mut === 'shield_lockdown') api.spawnSpecialEnemy('healer_bot', other, -60);
    }
    if (!opening && level >= 3 && beat % 2 === 0) api.spawnSpecialEnemy('healer_bot', lane, -56);
    switch (format) {
      case 'gate_blitz': {
        // 两个橙核相隔不到一次爆破半径。第二排红门换边，最后一波腾出三次交替变道的距离。
        const firstBarrelZ = opening ? -32 : -37;
        this.spawnBaseBarrel(api, lane, firstBarrelZ, 68, other, firstBarrelZ - 3);
        this.spawnBaseBarrel(api, other, firstBarrelZ - 6, 62, lane, firstBarrelZ - 9);
        if (beat < 11) {
          const distance = stage.beatDistances[beat]!;
          if (beat % 2 === 0) {
            this.spawnGateByLanes(api, -61, other, { kind: 'add', value: -4, stepHp: 80 }, { kind: 'add', value: 1 });
          } else {
            api.spawnSpecialEnemy('shieldbot', lane, -61, 305);
          }
          this.spawnLaserOrLockdown(api, lane, -49, distance, 300);
        } else {
          api.announceEvent('最后三道激光哨 · 连续切道！', 'red');
          for (const [index, side] of ([lane, other, lane] as const).entries())
            this.safeLaser(api, side, -32 - index * 15, stage.beatDistances[beat]!);
        }
        break;
      }
      case 'convoy_heist':
        if (!pursuit) {
          // 503 锁道时，前排盾卫和橙核仍在冲锋路径上。两翼错峰入场，留出换道空隙。
          this.spawnBaseBarrel(api, lane, -58, 90, other, -62);
          api.spawnSpecialEnemy('shieldbot', lane, -54, 265);
          api.spawnSpecialEnemy('cargo_truck', other, opening ? -56 : -63);
          // 押运车追击与路障投放错波，保留两次抢军火的射击窗口。
          if (beat === 5 || beat === 9) api.spawnSpecialEnemy('crane_builder', lane, -45);
          if (beat % 3 === 1 || mut === 'overclock_grid') api.spawnSpecialEnemy('cargo_truck', lane, -84);
          if (beat % 3 === 0) api.spawnProp('container_block', other, -39, 240);
          if (beat % 3 === 2) this.spawnLaserOrLockdown(api, other, -28, stage.beatDistances[beat]!, 330);
        }
        break;
      case 'grid_breaker': {
        // 单双波互换先后手，每次断路器和雷网分居两侧。
        const lead = beat % 2 === 0;
        const side = lead ? 0 : 1;
        api.conduit(side, opening ? -32 : lead ? -35 : -61);
        api.pylon(lead ? 1 : 0, lead ? -53 : -34);
        if (late && lead) api.conduit(1, -59);
        // 先封放电侧，再由远处电网接替。留在断路器侧可以连续射击。
        if (!lead && beat >= 3) this.safeLaser(api, side, -31, stage.beatDistances[beat]!);
        break;
      }
      case 'adaptive_scan':
        if (beat % 3 === 0 || isScanBeat(beat)) api.conduit(lane, -49);
        else if (beat > 3) this.safeLaser(api, other, -44, stage.beatDistances[beat]!);
        if (beat % 3 === 2) api.pylon(other, -42);
        if (isScanBeat(beat)) api.spawnSpecialEnemy('shieldbot', lane, -59, 300);
        break;
      case 'mirage_audit':
        // 后排幻象在首排之后进入射程，留出识别和转火的间隔。
        if (!opening) api.spawnSpecialEnemy('prism_weaver', lane, -66, 190);
        if (beat % 3 === 2) api.spawnSpecialEnemy('healer_bot', other, -57);
        break;
      default:
        if (has('arc_conduit') && beat % 2 === 0) api.conduit(lane, -57);
        if (has('surge_pylon') && beat % 2 === 1) api.pylon(other, -42);
    }

    if (!heist && (level >= 2 || api.patchStrength('patch_truck_early_shift')) && beat % 3 === 1) {
      api.spawnSpecialEnemy('cargo_truck', other, -73);
      if (has('fuel_barrels')) this.spawnBaseBarrel(api, other, -61, 90, lane, -65);
    } else if (beat >= 2 && !pursuit && (beat % 2 === 1 || stage.actId === 'act3')) {
      const scout = stage.actId === 'act3' && beat % 3 === 2 ? 'audit_turret_drone' : 'sniper_drone';
      api.spawnSpecialEnemy(scout, lane, -56, late ? 265 : 160);
    }
    if (
      (level >= 1 ||
        has('patch_drone') ||
        api.patchStrength('patch_lane_dampener') ||
        api.patchStrength('patch_turret_inspector')) &&
      beat % 2 === 1
    )
      api.spawnSpecialEnemy('patch_drone', other, -48);
    const relayIndex = RELAY_BEATS.findIndex((at) => at === beat);
    if (has('ally_relay') && !audit && relayIndex >= 0) api.relay(RELAY_ORDER[relayIndex]!);
    // 突击群只在入场时锁定当前车道，留出侧移空间。第二次追车时保留抢军火的窗口。
    if (beat >= 2 && beat <= 10) {
      if (heist && beat !== 6) api.spawnStrikerWave(-44, 6, 590);
      if (scan) api.spawnStrikerWave(-37, 8, 490);
    }
  }

  private laneOf(base: 0 | 1, mirror: boolean): 0 | 1 {
    return mirror ? (base === 0 ? 1 : 0) : base;
  }

  private safeLaser(api: DirectorSpawnApi, lane: 0 | 1, z: number, scrollDistance: number): void {
    const worldDist = scrollDistance - z;
    const minWorld = this.lastLaserWorldDist + 14.0;
    const adjustedZ = worldDist < minWorld ? scrollDistance - minWorld : z;
    this.lastLaserWorldDist = scrollDistance - adjustedZ;
    api.spawnProp('laser_wall', lane, adjustedZ, 9999);
  }

  /**
   * 精确兑现 shield_lockdown 词条承诺（「跑图阶段红激光墙减半，但 403 盾卫与 200 保洁维修机成对联动」）：
   * 同种子同状态下，偶数槽位保留激光墙，奇数槽位替换为盾卫 + 维修机联动，严格 1:1 减半（50%）。
   */
  private spawnLaserOrLockdown(
    api: DirectorSpawnApi,
    lane: 0 | 1,
    z: number,
    scrollDistance: number,
    shieldHp: number,
  ): void {
    const slot = this.laserSlotCounter++;
    if (this.mutator.id === 'shield_lockdown' && slot % 2 === 1) {
      api.spawnSpecialEnemy('shieldbot', lane, z, shieldHp);
      api.spawnSpecialEnemy('healer_bot', lane, z - 4.0);
      return;
    }
    this.safeLaser(api, lane, z, scrollDistance);
  }

  private spawnGateByLanes(
    api: DirectorSpawnApi,
    z: number,
    laneA: 0 | 1,
    cfgA: DirectorGateConfig,
    cfgB: DirectorGateConfig,
  ): void {
    const left = laneA === 0 ? cfgA : cfgB;
    const right = laneA === 0 ? cfgB : cfgA;
    api.spawnGatePair(z, left, right);
  }

  /**
   * 精确兑现 peak_shopping 词条承诺（「跑图阶段高爆橙核双倍刷新」）：
   * 每次基础高爆橙核生成均与 1 枚词条附加橙核严格 1:1 配对，同种子同状态严格 2.00×。
   */
  private spawnBaseBarrel(
    api: DirectorSpawnApi,
    lane: 0 | 1,
    z: number,
    hp: number,
    extraLane: 0 | 1,
    extraZ: number,
  ): void {
    api.spawnProp('fuel_barrel', lane, z, hp);
    if (this.mutator.id === 'peak_shopping') {
      api.spawnProp('fuel_barrel', extraLane, extraZ, Math.max(44, hp - 6));
    }
  }

  spawnOpening(api: DirectorSpawnApi): DirectorEncounter {
    const mirror = this.rng.bool();
    const variant = this.rng.pick(['open_greed_flip', 'open_truck_trap', 'open_sniper_ambush'] as const);
    this.encounterHistory.push(`${this.mutator.id}|${variant}:${mirror ? 'R' : 'L'}`);

    const a = this.laneOf(0, mirror);
    const b = this.laneOf(1, mirror);
    const extraSpiders = this.mutator.id === 'peak_shopping' ? 3 : 0;

    api.spawnProp('cctv_camera', b, -22.5, 42);

    // 选门 #1：开局 2 秒内教学红蓝门（翻红门收益高于保守蓝门，但需专注集火）
    const safeOpen =
      this.mutator.id === 'nap_promo'
        ? { kind: 'add' as const, value: -2, stepHp: 52 }
        : { kind: 'add' as const, value: 2, stepHp: 88 };
    const flipOpen = { kind: 'add' as const, value: -4, stepHp: this.mutator.id === 'nap_promo' ? 74 : 88 };

    if (variant === 'open_truck_trap') {
      this.spawnGateByLanes(api, -18.0, a, safeOpen, flipOpen);
      api.spawnSpiderCluster(b, -28.0, 6 + extraSpiders, 62);
      this.spawnBaseBarrel(api, b, -29.0, 52, a, -34.0);
      this.spawnLaserOrLockdown(api, a, -30.0, 0, 240);
      api.spawnSpecialEnemy('cargo_truck', b, -36.5);
      this.spawnLaserOrLockdown(api, b, -45.0, 0, 240);
      return { id: variant, label: '503货车诱导开局' };
    }

    if (variant === 'open_sniper_ambush') {
      api.spawnSpiderCluster(b, -18.5, 5 + extraSpiders, 58);
      this.spawnBaseBarrel(api, b, -18.0, 48, a, -24.0);
      this.spawnLaserOrLockdown(api, a, -20.5, 0, 240);
      // 狙击机后置至 z=-39，与 z=-20.5 激光墙错峰，彻底杜绝开局双道同时封死！
      // 让伏击狙击机承受金门开启后的首轮齐射，给预警留出切道窗口。
      api.spawnSpecialEnemy('sniper_drone', b, -39.0, 260);
      this.spawnGateByLanes(api, -31.5, a, safeOpen, flipOpen);
      this.spawnLaserOrLockdown(api, b, -45.5, 0, 240);
      return { id: variant, label: '401狙击引导开局' };
    }

    this.spawnGateByLanes(api, -18.0, a, safeOpen, flipOpen);
    api.spawnSpiderCluster(b, -29.0, 6 + extraSpiders, 62);
    this.spawnBaseBarrel(api, b, -28.0, 52, a, -35.0);
    this.spawnLaserOrLockdown(api, a, -29.5, 0, 240);
    this.spawnLaserOrLockdown(api, b, -44.5, 0, 240);
    return { id: variant, label: '红门贪刀开局' };
  }

  spawnDynamicBeat(
    beatIndex: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10,
    state: DirectorGameState,
    api: DirectorSpawnApi,
  ): DirectorEncounter {
    const mirror = this.rng.bool();
    const a = this.laneOf(0, mirror);
    const b = this.laneOf(1, mirror);
    const sd = state.scrollDistance;
    const extraSpiders = this.mutator.id === 'peak_shopping' ? 3 : 0;

    // ========== 段 1（0–296m，检查站 1 之前） ==========

    // Beat 1 (38m)：阿驰求援（老周出击时；阿驰自带队时不向自己求救）+ 408 吊机 + 真实互斥选择 #1（mutexGroupId = 1）
    if (beatIndex === 1) {
      this.encounterHistory.push(`b1_mutex_crate_gate:${mirror ? 'R' : 'L'}`);
      if (state.startingSquadId !== 'couriers') {
        api.emitVoice('courier_sos');
      }
      api.announceEvent('408 吊机封路 · 互斥抉择：撬军火箱或抢翻对侧红门！', 'gold');

      api.spawnSpiderCluster(b, -24, 5 + extraSpiders, 72);
      api.spawnSpecialEnemy('crane_builder', a, -34);
      api.spawnSpiderCluster(a, -39, 6 + extraSpiders, 76);
      this.spawnBaseBarrel(api, a, -41, 52, b, -46);
      this.spawnLaserOrLockdown(api, b, -42, sd, 380);
      // 真实互斥 #1（mutexGroupId=1）：B道重型军火箱 vs A道 -5 高额红门，任一侧兑现立即原子关闭另一侧！
      api.spawnProp('weapon_crate', b, -60, 240, 'overload_gatling', 1);
      this.spawnGateByLanes(
        api,
        -62,
        a,
        { kind: 'add', value: -5, stepHp: 112, mutexGroupId: 1 },
        { kind: 'add', value: this.mutator.id === 'nap_promo' ? -3 : 1, stepHp: 102 },
      );
      this.spawnLaserOrLockdown(api, a, -76, sd, 380);
      api.spawnSpiderCluster(b, -82, 5 + extraSpiders, 78);
      return { id: 'b1_mutex_crate_gate', label: '吊机与军火箱/翻门互斥' };
    }

    // Beat 2 (120m)：403 盾卫 + 200 维修机联动 + 选门 #3（重集装箱护卫的 ×2 险道门 vs +2 稳健门）
    if (beatIndex === 2) {
      this.encounterHistory.push(`b2_shield_mul_gate:${mirror ? 'R' : 'L'}`);
      api.emitVoice('route01_shield_hint');
      api.announceEvent('403 盾卫 + 200 维修机联动 · 拆箱冲 ×2 还是走稳线？', 'red');

      api.spawnSpiderCluster(b, -22, 5 + extraSpiders, 76);
      api.spawnSpecialEnemy('shieldbot', a, -32, 420);
      api.spawnSpecialEnemy('healer_bot', a, -36.5);
      api.spawnSpiderCluster(b, -38, 6 + extraSpiders, 78);
      this.spawnBaseBarrel(api, b, -39, 52, a, -45);
      this.spawnLaserOrLockdown(api, b, -48, sd, 400);
      // 选门 #3：A 道有重集装箱挡路的 ×2 倍增门（间隔 10m 保证门数字无遮挡）；B 道安全 +2
      api.spawnProp('container_block', a, -58, 360);
      this.spawnGateByLanes(api, -68, a, { kind: 'mul', value: 2, stepHp: 999 }, { kind: 'add', value: 2, stepHp: 96 });
      if (this.mutator.id === 'overclock_grid') {
        api.spawnSpecialEnemy('cargo_truck', b, -76);
      } else {
        api.spawnSpecialEnemy('sniper_drone', b, -76);
      }
      api.spawnSpiderCluster(a, -84, 5 + extraSpiders, 80);
      return { id: 'b2_shield_mul_gate', label: '盾卫维修与险道倍增门' };
    }

    // Beat 3 (204m)：段 1 收官 + 状态感知分支 #1（低兵力援护 vs 高兵力精英压迫）+ 选门 #4
    if (beatIndex === 3) {
      const lowTroops = state.troopCount <= 9;
      const highTroops = state.troopCount >= 14;
      const adaptTag = lowTroops ? 'rescue' : highTroops ? 'escalate' : 'std';
      this.encounterHistory.push(`b3_seg1_adapt_${adaptTag}:${mirror ? 'R' : 'L'}`);
      api.announceEvent(
        lowTroops
          ? '绝地援护 · 爆桶反杀并抢过补给门！'
          : highTroops
            ? '高威胁警报 · 503 货车与狙击协同封锁！'
            : '检查站 1 前最后封锁线 · 突破红门！',
        lowTroops ? 'cyan' : 'red',
      );

      api.spawnSpiderCluster('wide', -22, 8 + extraSpiders, 80);
      this.spawnBaseBarrel(api, a, -26, 52, b, -34);

      if (lowTroops) {
        this.spawnBaseBarrel(api, b, -40, 44, a, -48);
        api.spawnSpecialEnemy('shieldbot', a, -42, 340);
        this.spawnGateByLanes(
          api,
          -62,
          a,
          { kind: 'add', value: -4, stepHp: 64 },
          { kind: 'add', value: 4, stepHp: 82 },
        );
      } else if (highTroops) {
        api.spawnSpecialEnemy('shieldbot', a, -36, 420);
        api.spawnSpecialEnemy('cargo_truck', a, -42);
        api.spawnSpecialEnemy('sniper_drone', b, -40);
        this.spawnLaserOrLockdown(api, b, -52, sd, 410);
        this.spawnGateByLanes(
          api,
          -66,
          a,
          { kind: 'add', value: -7, stepHp: 112 },
          { kind: 'add', value: 2, stepHp: 96 },
        );
      } else {
        api.spawnSpecialEnemy('shieldbot', a, -36, 390);
        api.spawnSpecialEnemy('cargo_truck', a, -42);
        this.spawnLaserOrLockdown(api, b, -50, sd, 390);
        this.spawnGateByLanes(
          api,
          -64,
          a,
          { kind: 'add', value: -6, stepHp: 102 },
          { kind: 'add', value: this.mutator.id === 'nap_promo' ? -3 : 2, stepHp: 94 },
        );
      }
      api.spawnSpiderCluster(b, -78, 6 + extraSpiders, 82);
      api.spawnSpiderCluster(a, -86, 5 + extraSpiders, 84);
      return { id: `b3_seg1_adapt_${adaptTag}`, label: '段1状态感知收官' };
    }

    // ========== 段 2（296–642m，检查站 1 后至检查站 2） ==========

    // Beat 4 (297m，紧贴检查站 1 零空跑！)：新核心流派演武 + 真实互斥选择 #2（mutexGroupId = 2）
    if (beatIndex === 4) {
      this.encounterHistory.push(`b4_mutex_convoy_gate_${state.coreBuild ?? 'base'}:${mirror ? 'R' : 'L'}`);
      api.announceEvent('金色押运车逃逸中 · 互斥抉择：追车夺双遗物，或抢翻对侧红门！', 'gold');

      api.spawnSpiderCluster('wide', -18, 9 + extraSpiders, 86);
      this.spawnBaseBarrel(api, a, -22, 54, b, -29);
      api.spawnProp('cctv_camera', a, -34, 48);

      // 真实互斥 #2（mutexGroupId=2）：B道金色押运车（击毁给双遗物）vs A道 -6 翻门，任一侧兑现立即原子关闭另一侧！
      api.spawnProp('gold_convoy', b, -48, 420, undefined, 2);
      this.spawnGateByLanes(
        api,
        -58,
        a,
        { kind: 'add', value: -6, stepHp: 158, mutexGroupId: 2 },
        { kind: 'add', value: 2, stepHp: 112 },
      );
      this.spawnLaserOrLockdown(api, a, -72, sd, 430);
      api.spawnSpiderCluster(b, -82, 6 + extraSpiders, 88);
      return { id: 'b4_mutex_convoy_gate', label: '流派演武与押运车/翻门互斥' };
    }

    // Beat 5 (382m)：503 无人货车锁道诱导名场面 + 401 狙击 + 选门 #6
    if (beatIndex === 5) {
      this.encounterHistory.push(`b5_truck_bait_arena:${mirror ? 'R' : 'L'}`);
      api.announceEvent('503 货车锁道追踪 · 勾引它撞碎 403 盾卫与高爆橙核！', 'red');

      api.spawnSpiderCluster(b, -20, 6 + extraSpiders, 88);
      api.spawnSpecialEnemy('shieldbot', a, -32, 450);
      this.spawnBaseBarrel(api, a, -34, 56, b, -38);
      // 紧随盾卫与油桶刷新 503 货车，确保追踪锁道后能真实撞碎同道盾卫与油桶触发 AI 内讧！
      api.spawnSpecialEnemy('cargo_truck', b, -39);
      api.spawnSpecialEnemy('sniper_drone', b, -36);
      this.spawnLaserOrLockdown(api, b, -52, sd, 440);

      api.spawnSpiderCluster('wide', -58, 9 + extraSpiders, 92);
      if (this.mutator.id === 'overclock_grid') {
        api.spawnSpecialEnemy('cargo_truck', a, -64);
      }
      this.spawnGateByLanes(
        api,
        -74,
        a,
        { kind: 'add', value: -6, stepHp: 162 },
        { kind: 'add', value: this.mutator.id === 'nap_promo' ? -4 : 2, stepHp: 120 },
      );
      api.spawnSpiderCluster(a, -84, 6 + extraSpiders, 92);
      return { id: 'b5_truck_bait_arena', label: '503锁道诱导试炼' };
    }

    // Beat 6 (466m)：双红危机门 + 状态感知分支 #2 + 408 吊机
    if (beatIndex === 6) {
      const lowTroops = state.troopCount <= 11;
      const highTroops = state.troopCount >= 22;
      const adaptTag = lowTroops ? 'rescue' : highTroops ? 'escalate' : 'std';
      this.encounterHistory.push(`b6_double_red_${adaptTag}:${mirror ? 'R' : 'L'}`);
      api.announceEvent(
        lowTroops ? '紧急补给通道开启 · 稳住阵线回复兵力！' : '双红休假闸封锁 · 必须集火翻开至少一侧通道！',
        lowTroops ? 'cyan' : 'red',
      );

      api.spawnSpiderCluster(b, -20, 6 + extraSpiders, 90);
      api.spawnSpecialEnemy('crane_builder', b, -30);
      api.spawnSpiderCluster(a, -36, 8 + extraSpiders, 94);
      this.spawnBaseBarrel(api, a, -37, 56, b, -44);

      if (highTroops) {
        api.spawnSpecialEnemy('shieldbot', b, -46, 460);
        api.spawnSpecialEnemy('healer_bot', b, -50);
      } else {
        this.spawnLaserOrLockdown(api, b, -48, sd, 460);
      }

      if (lowTroops) {
        this.spawnGateByLanes(
          api,
          -64,
          a,
          { kind: 'add', value: -4, stepHp: 82 },
          { kind: 'add', value: 3, stepHp: 96 },
        );
      } else {
        this.spawnGateByLanes(
          api,
          -64,
          a,
          { kind: 'add', value: -5, stepHp: 138 },
          { kind: 'add', value: highTroops ? -7 : -6, stepHp: 156 },
        );
      }
      this.spawnLaserOrLockdown(api, a, -76, sd, 450);
      api.spawnSpiderCluster(b, -82, 6 + extraSpiders, 94);
      return { id: `b6_double_red_${adaptTag}`, label: '双红危机门与状态感知' };
    }

    // Beat 7 (552m)：OMNI 礼貌贿赂契约门（真实战略取舍：+8 兵但 Boss 血盾 +25% vs 拒绝换护盾×1+破甲+25%）
    if (beatIndex === 7) {
      this.encounterHistory.push(`b7_bribe_contract:${mirror ? 'R' : 'L'}`);
      api.announceEvent('OMNI 礼貌契约门 · 拿 +8 兵扛压，或拒绝换 Boss 破甲 +25%！', 'gold');

      api.spawnSpiderCluster('wide', -22, 9 + extraSpiders, 96);
      this.spawnBaseBarrel(api, b, -26, 56, a, -34);
      api.spawnSpecialEnemy('sniper_drone', a, -35);
      this.spawnLaserOrLockdown(api, a, -44, sd, 450);

      // 选门 #8：OMNI 贿赂门，后接密集群确保到 CP2 零空跑
      this.spawnGateByLanes(
        api,
        -58,
        a,
        { kind: 'bribe', value: 8, stepHp: 999 },
        { kind: 'bribe', value: -1, stepHp: 999 },
      );
      api.spawnSpiderCluster(a, -72, 7 + extraSpiders, 98);
      api.spawnSpiderCluster(b, -86, 6 + extraSpiders, 96);
      return { id: 'b7_bribe_contract', label: 'OMNI礼貌贿赂门' };
    }

    // ========== 段 3（642–918m，检查站 2 二阶融合兑现期 -> 直面 ROUTE-01） ==========

    // Beat 8 (643m，紧贴检查站 2 零空跑！)：二阶融合演武 #1 + 真实互斥选择 #3（mutexGroupId = 3）
    if (beatIndex === 8) {
      this.encounterHistory.push(`b8_seg3_synergy_mutex:${mirror ? 'R' : 'L'}`);
      api.announceEvent('段 3 · 二阶协同全开！互斥抉择：击毁押运车夺遗物或爆翻 -7 红门！', 'gold');

      api.spawnSpiderCluster('wide', -18, 10 + extraSpiders, 102);
      this.spawnBaseBarrel(api, a, -22, 58, b, -28);
      api.spawnProp('cctv_camera', b, -34, 52);

      // 真实互斥 #3（mutexGroupId=3）：B道重装甲金色押运车 vs A道 -7 高额翻门
      api.spawnProp('gold_convoy', b, -48, 480, undefined, 3);
      this.spawnGateByLanes(
        api,
        -58,
        a,
        { kind: 'add', value: -7, stepHp: 178, mutexGroupId: 3 },
        { kind: 'add', value: 2, stepHp: 118 },
      );
      if (this.mutator.id === 'overclock_grid') {
        api.spawnSpecialEnemy('cargo_truck', a, -72);
      } else {
        this.spawnLaserOrLockdown(api, b, -74, sd, 470);
      }
      api.spawnSpiderCluster(a, -84, 7 + extraSpiders, 106);
      return { id: 'b8_seg3_synergy_mutex', label: '段3二阶演武与互斥' };
    }

    // Beat 9 (728m)：二阶融合演武 #2 + 状态感知分支 #3 + 选门 #10（高危翻门/补给门）
    if (beatIndex === 9) {
      const lowTroops = state.troopCount <= 12;
      const highTroops = state.troopCount >= 26;
      const adaptTag = lowTroops ? 'rescue' : highTroops ? 'escalate' : 'std';
      this.encounterHistory.push(`b9_seg3_combined_${adaptTag}:${mirror ? 'R' : 'L'}`);
      api.announceEvent(
        lowTroops ? '决战前援护空投 · 爆桶清盾拿补给！' : '全兵种协同拦截 · 借 503 货车撞穿盾阵！',
        lowTroops ? 'cyan' : 'red',
      );

      api.spawnSpiderCluster(b, -20, 7 + extraSpiders, 106);
      api.spawnSpecialEnemy('shieldbot', a, -30, lowTroops ? 380 : 490);
      api.spawnSpecialEnemy('healer_bot', a, -34.5);
      this.spawnBaseBarrel(api, a, -34, 56, b, -40);
      api.spawnSpecialEnemy('cargo_truck', b, -38.5);
      api.spawnSpecialEnemy('sniper_drone', b, -38);
      if (highTroops) {
        api.spawnSpecialEnemy('sniper_drone', a, -52);
      }

      this.spawnLaserOrLockdown(api, a, -56, sd, 470);

      if (lowTroops) {
        this.spawnGateByLanes(
          api,
          -72,
          a,
          { kind: 'add', value: 4, stepHp: 96 },
          { kind: 'add', value: -4, stepHp: 82 },
        );
      } else {
        api.spawnProp('container_block', a, -64, 380);
        this.spawnGateByLanes(
          api,
          -74,
          a,
          { kind: 'add', value: -7, stepHp: 182 },
          { kind: 'add', value: 3, stepHp: 112 },
        );
      }
      api.spawnSpiderCluster('wide', -86, 9 + extraSpiders, 110);
      return { id: `b9_seg3_combined_${adaptTag}`, label: '段3全兵种合围' };
    }

    // Beat 10 (816m)：战前冲刺与选门 #11（紧贴 918m Boss 入场，零长空跑！）
    this.encounterHistory.push(`b10_pre_boss_sprint:${mirror ? 'R' : 'L'}`);
    api.announceEvent('前方 100 米 · ROUTE-01 主跨封锁区！全速整备！', 'gold');

    api.spawnSpiderCluster('wide', -22, 10 + extraSpiders, 108);
    api.spawnSpecialEnemy('crane_builder', a, -28);
    this.spawnBaseBarrel(api, b, -32, 58, a, -40);
    this.spawnLaserOrLockdown(api, b, -44, sd, 470);

    // 选门 #11：战前最后抉择（-8 高抗红门翻蓝成 +4+炮台 vs 保守 +2）
    this.spawnGateByLanes(
      api,
      -58,
      a,
      { kind: 'add', value: -8, stepHp: 188 },
      { kind: 'add', value: this.mutator.id === 'nap_promo' ? -4 : 2, stepHp: 118 },
    );

    // 紧贴 Boss 触发前保持连续接敌，彻底消除空跑！
    api.spawnSpecialEnemy('shieldbot', b, -74, 490);
    api.spawnSpecialEnemy('healer_bot', b, -78);
    this.spawnBaseBarrel(api, b, -76, 58, a, -82);
    api.spawnSpiderCluster(a, -86, 8 + extraSpiders, 112);
    this.spawnLaserOrLockdown(api, a, -92, sd, 490);
    api.spawnSpecialEnemy('cargo_truck', a, -102);
    api.spawnSpiderCluster(b, -112, 8 + extraSpiders, 112);
    api.spawnSpiderCluster('wide', -126, 8 + extraSpiders, 110);
    api.spawnSpiderCluster(a, -140, 6 + extraSpiders, 108);
    return { id: 'b10_pre_boss_sprint', label: '战前冲刺整备' };
  }
}
