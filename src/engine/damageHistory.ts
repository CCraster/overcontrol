import type { EncounterId, StageId } from '../content/campaign';

/**
 * P2-02 真实战损归因系统（独立遥测，零规则副作用）：
 * - 逐笔记录 requestedLoss（理论伤害）与 actualLoss（实际兵力损失），分开记录护盾/弹反/无敌/急停拦阻；
 * - 精准识别终击敌军真实角色，绝不将维修机、盾卫、狙击机笼统合并为 enemy_swarm；
 * - 仅基于真实已观测事件生成 1 条可执行的战术改进建议。
 */
export type DamageSourceRole =
  | 'drone'
  | 'shieldbot'
  | 'sniper_drone'
  | 'crane_builder'
  | 'healer_bot'
  | 'cargo_truck'
  | 'volt_leech'
  | 'capacitor_warden'
  | 'prism_weaver'
  | 'audit_turret_drone'
  | 'patch_drone'
  | 'red_gate'
  | 'mirage_gate'
  | 'laser_wall'
  | 'container_block'
  | 'arc_conduit'
  | 'boss_railgun'
  | 'boss_beam'
  | 'boss_ball_lightning'
  | 'boss_storm_strike'
  | 'elite_twin_shield'
  | 'elite_crusher'
  | 'elite_arc_sweeper'
  | 'elite_broodmother'
  | 'elite_holo_sentinel'
  | 'elite_mirror_engineers'
  | 'boss_omni_ring';

export type DefenseType = 'aegis' | 'dash_shield' | 'parry' | 'invuln' | 'estop';

export interface DamageRecord {
  tick: number;
  elapsedSec: number;
  stageId: StageId;
  encounterId?: EncounterId;
  inEncounter: boolean;
  sourceEntityId?: number;
  sourceRole: DamageSourceRole;
  attackId: string;
  requestedLoss: number;
  actualLoss: number;
  troopsBefore: number;
  troopsAfter: number;
  preventedBy?: DefenseType;
}

export interface DamageSourceBucket {
  role: DamageSourceRole;
  label: string;
  actualLoss: number;
  requestedLoss: number;
  hits: number;
}

export interface ReinforcementRecord {
  tick: number;
  elapsedSec: number;
  source: string;
  troopsGained: number;
}
export type DamageTimelineEvent = (DamageRecord | ReinforcementRecord) & {
  t: number;
  label: string;
  delta: number;
};

export const defenseLabels: Record<DefenseType, string> = {
  aegis: '离网护盾',
  dash_shield: '精密闪避 · 零减员',
  parry: '弹反挡伤',
  invuln: '无敌',
  estop: '实体急停',
};
const reinforcementLabels: Record<string, string> = {
  crate_salvage: '拆解军火箱',
  breaker_key: '机械闸刀钥',
  heavy_mech_flak: '重装机甲',
  aegis_overdrive: '破核护盾',
  relic_conversion: '满级遗物拆件',
  thermal_box: '保温箱',
  anti100_mug: '搪瓷缸',
  red_estop: '实体急停',
  bribe: '贿赂门',
  multiplier: '倍增门',
  gold_gate: '超载金门',
  blue_gate: '蓝门',
  metro_token: '通勤票',
  gold_convoy: '金色押运车',
};

export interface DamageTelemetrySummary {
  totalReinforced: number;
  reinforcements: readonly ReinforcementRecord[];
  totalActualLoss: number;
  totalRequestedLoss: number;
  preventedHits: Record<DefenseType, number>;
  finalBlow: DamageRecord | null;
  finalBlowLabel: string | null;
  primaryLossSource: DamageSourceBucket | null;
  encounterLossSource: DamageSourceBucket | null;
  recentKeyEvents: readonly DamageTimelineEvent[];
  actionableTip: string | null;
  recordsCount: number;
}

export const DAMAGE_SOURCE_LABELS: Record<DamageSourceRole, string> = {
  drone: '404 分拣蜘蛛群',
  shieldbot: '403 防暴盾卫',
  sniper_drone: '401 高空狙击机',
  crane_builder: '408 路障投放吊机',
  healer_bot: '200 保洁维修机',
  cargo_truck: '503 失控无人货车',
  patch_drone: '学习型扫描无人机',
  volt_leech: '高压水电跳蛛',
  capacitor_warden: '涡轮蓄能盾机',
  prism_weaver: '全息折射棱镜机',
  audit_turret_drone: '洁白秩序审计机',
  red_gate: '未翻转红门（休假分流闸）',
  mirage_gate: '未验真 AI 幻觉陷阱门',
  laser_wall: '高压红色安眠激光墙',
  container_block: '404 货运集装箱路障',
  arc_conduit: '大坝高压电弧带',
  boss_railgun: 'ROUTE-01 高压轨道炮',
  boss_beam: 'Boss 追扫激光束',
  boss_ball_lightning: 'VOLT-02 追踪球形闪电',
  boss_storm_strike: 'VOLT-02 超频雷暴落雷',
  elite_twin_shield: '403 重型双盾小队长',
  elite_crusher: '全自动分拣冲压车',
  elite_arc_sweeper: '双涡轮电弧清道夫',
  elite_broodmother: '高压磁轨蜘蛛母体',
  elite_holo_sentinel: '全息镜像双子卫士',
  elite_mirror_engineers: '全息镜像工程班',
  boss_omni_ring: 'OMNI v9.9 数据环射线',
};

function deriveActionableTip(
  finalBlow: DamageRecord | null,
  primary: DamageSourceBucket | null,
  encounterPrimary: DamageSourceBucket | null,
): string | null {
  const focus = primary?.role ?? encounterPrimary?.role ?? finalBlow?.sourceRole;
  if (!focus) return null;
  switch (focus) {
    case 'volt_leech':
      return '沿青白电弧预判跳蛛落点，提前集火可为电容柱充能。';
    case 'capacitor_warden':
      return '青金电环充满前切出盾机车道，用穿甲重炮击破盾机引爆周围敌群。';
    case 'prism_weaver':
      return '瞄准实心墨线的棱镜机，击破真身可同时震碎对侧残影并加快滑步恢复。';
    case 'audit_turret_drone':
      return '审计红框锁道后立即切道，读条结束前击破审计机可夺取反击弹。';
    case 'red_gate':
      return '本局主要减员来自未翻转红门：提前集中射击较易翻转的一侧红门，或在近身前切向正值蓝门止损。';
    case 'mirage_gate':
      return '本局主要减员来自未验真的 AI 幻觉门：遇到像素闪烁的高额蓝门先点射 3 发验真，再决定翻蓝或避让。';
    case 'laser_wall':
      return '本局主要减员来自红色激光墙：提前切到安全侧。滑步就绪时快速跨道，可在 0.16 秒内闪避一次伤害。';
    case 'container_block':
      return '本局主要减员来自集装箱路障：火力不足时切侧绕行，或选用穿甲重霰弹/蓝金机甲正面轰穿。';
    case 'cargo_truck':
      return '本局主要减员来自 503 无人货车：待货车锁道闪红灯瞬间切去邻道，还可顺势借刀撞爆敌阵与橙核。';
    case 'arc_conduit':
      return '高压电弧带亮起预警时先射击相连的路侧断路器，来不及断电就滑向另一条车道。';
    case 'sniper_drone':
      return '本局主要减员来自 401 高空狙击红线：被点名锁道时在读条满前果断跨道，或用追踪导弹先清后排。';
    case 'drone':
      return '本局主要减员来自突击蜘蛛群：跑图期多翻蓝门积累兵力，并善用高爆橙核桶或电弧链闪瞬间清群。';
    case 'healer_bot':
      return '本局关键减员涉及后排 200 维修机：优先切侧点杀维修机或用追踪导弹绕过前排，避免敌人被持续奶满。';
    case 'shieldbot':
    case 'elite_twin_shield':
      return '本局主要减员来自重型偏转盾单位：先在一侧诱盾转向，再瞬间切侧击打暴露核心，或使用追踪导弹绕盾。';
    case 'boss_railgun':
    case 'boss_beam':
      return '本局主要减员来自 Boss 主炮：红轨预警亮起立刻滑向安全车道，或瞄准安全道的反制橙核主动打断。';
    case 'boss_ball_lightning':
      return '球形闪电锁定后再横向换道，避开雷球沿锁定方向的飞行轨迹。';
    case 'boss_storm_strike':
      return '落雷圈出现后立即滑出圈外，充满电容柱可释放雷网打断雷暴。';
    case 'elite_crusher':
      return '面对全自动分拣冲压车，可诱其锁道冲撞高爆橙核或集装箱触发 2.6 秒过载瘫痪，再集火核心！';
    case 'elite_arc_sweeper':
      return '清道夫锁道后换到另一侧，击碎断路器或充满电容柱破盾，再集火暴露的弱点。';
    case 'elite_broodmother':
      return '避开母巢的磁轨减速，向对侧电容柱充能，用 10 米雷网清除蜘蛛群。';
    case 'elite_holo_sentinel':
      return '试射辨认全息哨兵的投影，换侧集火真身，或用声波炮直接驱散投影。';
    case 'elite_mirror_engineers':
      return '镜像工程班交替预判常走车道和锁定当前车道。锁定后换侧，趁对手眩晕反击。';
    case 'boss_omni_ring':
      return '数据环封道时滑向预警的另一侧，避开扫射后瞄准仍在旋转的数据环。';
    default:
      return '提前观察车道预警并优先翻蓝扩编，保持健康兵力进入关底遭遇战。';
  }
}

export class DamageTelemetryTracker {
  private records: DamageRecord[] = [];
  private reinforcements: ReinforcementRecord[] = [];
  private timeline: DamageTimelineEvent[] = [];
  recordReinforcement(entry: ReinforcementRecord) {
    if (entry.troopsGained <= 0) return;
    this.reinforcements.push(entry);
    this.timeline.push({
      ...entry,
      t: entry.elapsedSec,
      label: reinforcementLabels[entry.source] ?? entry.source,
      delta: entry.troopsGained,
    });
  }
  private prevented: Record<DefenseType, number> = {
    aegis: 0,
    dash_shield: 0,
    parry: 0,
    invuln: 0,
    estop: 0,
  };

  reset(): void {
    this.records = [];
    this.reinforcements = [];
    this.timeline = [];
    this.prevented = {
      aegis: 0,
      dash_shield: 0,
      parry: 0,
      invuln: 0,
      estop: 0,
    };
  }

  record(entry: DamageRecord): void {
    this.records.push(entry);
    const source = DAMAGE_SOURCE_LABELS[entry.sourceRole];
    this.timeline.push({
      ...entry,
      t: entry.elapsedSec,
      label: entry.preventedBy ? defenseLabels[entry.preventedBy] + ' · ' + source : source,
      delta: entry.actualLoss ? -entry.actualLoss : 0,
    });
    if (entry.preventedBy) {
      this.prevented[entry.preventedBy] += 1;
    }
  }

  getRecords(): readonly DamageRecord[] {
    return this.records;
  }

  summarize(currentElapsedSec: number): DamageTelemetrySummary {
    let totalActualLoss = 0;
    let totalRequestedLoss = 0;
    const allBuckets = new Map<DamageSourceRole, DamageSourceBucket>();
    const encounterBuckets = new Map<DamageSourceRole, DamageSourceBucket>();
    let finalBlow: DamageRecord | null = null;

    for (const r of this.records) {
      totalActualLoss += r.actualLoss;
      totalRequestedLoss += r.requestedLoss;
      if (r.actualLoss > 0) {
        finalBlow = r;
        const b = allBuckets.get(r.sourceRole) ?? {
          role: r.sourceRole,
          label: DAMAGE_SOURCE_LABELS[r.sourceRole],
          actualLoss: 0,
          requestedLoss: 0,
          hits: 0,
        };
        b.actualLoss += r.actualLoss;
        b.requestedLoss += r.requestedLoss;
        b.hits += 1;
        allBuckets.set(r.sourceRole, b);

        if (r.inEncounter) {
          const eb = encounterBuckets.get(r.sourceRole) ?? {
            role: r.sourceRole,
            label: DAMAGE_SOURCE_LABELS[r.sourceRole],
            actualLoss: 0,
            requestedLoss: 0,
            hits: 0,
          };
          eb.actualLoss += r.actualLoss;
          eb.requestedLoss += r.requestedLoss;
          eb.hits += 1;
          encounterBuckets.set(r.sourceRole, eb);
        }
      }
    }

    const pickTop = (m: Map<DamageSourceRole, DamageSourceBucket>): DamageSourceBucket | null => {
      let best: DamageSourceBucket | null = null;
      for (const item of m.values()) {
        if (
          !best ||
          item.actualLoss > best.actualLoss ||
          (item.actualLoss === best.actualLoss && item.hits > best.hits)
        ) {
          best = item;
        }
      }
      return best;
    };

    const primaryLossSource = pickTop(allBuckets);
    const encounterLossSource = pickTop(encounterBuckets);
    const recentKeyEvents = this.timeline.filter((r) => currentElapsedSec - r.elapsedSec <= 6);

    return {
      reinforcements: [...this.reinforcements],
      totalReinforced: this.reinforcements.reduce((sum, r) => sum + r.troopsGained, 0),
      totalActualLoss,
      totalRequestedLoss,
      preventedHits: { ...this.prevented },
      finalBlow,
      finalBlowLabel: finalBlow ? DAMAGE_SOURCE_LABELS[finalBlow.sourceRole] : null,
      primaryLossSource,
      encounterLossSource,
      recentKeyEvents,
      actionableTip: deriveActionableTip(finalBlow, primaryLossSource, encounterLossSource),
      recordsCount: this.records.length,
    };
  }
}
