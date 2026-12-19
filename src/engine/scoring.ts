import type { M1RunStatus } from './m1Prototype';

/**
 * 战斗实时评分拆解：
 * - 供引擎结算与 Debug 遥测面板共用，确保每项得分来源公开可审计；
 * - 1-3（ROUTE-01 裸装基线）完整保留 Round 6 的 900 局确定性公式与 S 判定；
 * - 非 1-3 关卡彻底移除无条件滑步加分（dashScore 恒为 0），改以真实战术操作
 *   （翻门、有效闪避、弹反、断路器、破幻、拆部件、低伤通关）决定评级。
 */
export interface ScoreBreakdown {
  combatScore: number;
  gateScore: number;
  tacticalScore: number;
  economyScore: number;
  victoryBonus: number;
  cleanBonus: number;
  damagePenalty: number;
  emptyDashPenalty: number;
  purposefulDashes: number;
  emptyDashes: number;
  dashScore: number;
  totalScore: number;
  sThreshold: number;
  aThreshold: number;
  rank: 'S' | 'A' | 'B';
  rankBlockReason: string | null;
}

export interface ScoringInput {
  isRoute: boolean;
  status: M1RunStatus;
  kills: number;
  gatesFlipped: number;
  barrelsExploded: number;
  friendlyFireKills: number;
  bossRailDodges: number;
  bossRailInterrupts: number;
  capBreaks: number;
  relicsCount: number;
  troopCount: number;
  damageTakenCount: number;
  bossHitsTaken: number;
  formatScore: number;
  metroScore: number;
  dodges: number;
  parryCount: number;
  breakersCut: number;
  miragesRevealed: number;
  purposefulDashes: number;
  emptyDashes: number;
  overcontrolBurstsUsed?: number;
  sRankScoreThreshold: number;
  aRankScoreThreshold: number;
}

export function evaluateBattleScore(input: ScoringInput): ScoreBreakdown {
  const combatScore =
    input.kills * 7 +
    input.barrelsExploded * 35 +
    input.friendlyFireKills * 85 +
    input.capBreaks * 100;
  const gateScore = input.gatesFlipped * 110;
  const economyScore =
    input.relicsCount * 75 +
    input.troopCount * 5 +
    input.formatScore +
    input.metroScore;
  const damagePenalty = input.damageTakenCount > 0 ? -input.damageTakenCount * 140 : 0;

  if (input.isRoute) {
    const burstScore = Math.min(5, input.overcontrolBurstsUsed ?? 0) * 65;
    const tacticalScore = input.bossRailDodges * 120 + input.bossRailInterrupts * 170 + burstScore;
    const totalScore = Math.max(
      0,
      Math.round(combatScore + gateScore + tacticalScore + economyScore + damagePenalty),
    );
    const sThreshold = input.sRankScoreThreshold;
    const aThreshold = 3600;
    let rankBlockReason: string | null = null;
    if (input.status !== 'victory') rankBlockReason = '尚未通关';
    else if (input.bossHitsTaken > 0) rankBlockReason = 'Boss 战受击';
    else if (input.damageTakenCount > 1) rankBlockReason = '全局战损 > 1';
    else if (totalScore < sThreshold) rankBlockReason = `分数差 ${sThreshold - totalScore}`;

    const rank: 'S' | 'A' | 'B' =
      rankBlockReason === null ? 'S' : totalScore >= aThreshold ? 'A' : 'B';

    return {
      combatScore,
      gateScore,
      tacticalScore,
      economyScore: Math.round(economyScore),
      victoryBonus: 0,
      cleanBonus: 0,
      damagePenalty,
      emptyDashPenalty: 0,
      purposefulDashes: input.purposefulDashes,
      emptyDashes: input.emptyDashes,
      dashScore: 0,
      totalScore,
      sThreshold,
      aThreshold,
      rank,
      rankBlockReason,
    };
  }

  // 非 ROUTE-01 关卡：
  // 1. 严禁无条件滑步刷分（dashScore 恒为 0）；
  // 2. 严格封顶被动闪避/弹反分，避免“不打断路器/拖延 Boss 战靠反复闪避刷高分”反向惩罚主动打法；
  // 3. 高权重奖励主动战术操作（主动翻红门、切碎断路器、识破幻觉门、引爆橙核、借刀内讧、拆 Boss 部件与低伤通关）。
  const nonRouteCombat =
    input.kills * 7 +
    input.barrelsExploded * 45 +
    input.friendlyFireKills * 100 +
    input.capBreaks * 150;
  const nonRouteGate = input.gatesFlipped * 165;
  const cappedDodges = Math.min(10, input.dodges);
  const cappedParries = Math.min(6, input.parryCount);
  const burstScore = Math.min(5, input.overcontrolBurstsUsed ?? 0) * 65;
  const tacticalScore =
    input.bossRailDodges * 120 +
    input.bossRailInterrupts * 170 +
    cappedDodges * 15 +
    cappedParries * 60 +
    input.breakersCut * 180 +
    input.miragesRevealed * 170 +
    burstScore;
  // 无威胁、无目标空滑过多时扣减精准分（安全期不计入 emptyDashes，不额外扣分也不加分）
  const excessEmptyDashes = Math.max(0, input.emptyDashes - 12);
  const emptyDashPenalty = excessEmptyDashes > 0 ? -Math.min(1200, excessEmptyDashes * 40) : 0;
  const victoryBonus = input.status === 'victory' ? 1800 : 0;
  const cleanBonus =
    input.status === 'victory'
      ? input.damageTakenCount === 0
        ? 550
        : input.damageTakenCount === 1
          ? 300
          : input.damageTakenCount === 2
            ? 100
            : 0
      : 0;
  const totalScore = Math.max(
    0,
    Math.round(
      nonRouteCombat +
        nonRouteGate +
        tacticalScore +
        economyScore +
        victoryBonus +
        cleanBonus +
        damagePenalty +
        emptyDashPenalty,
    ),
  );
  const sThreshold = input.sRankScoreThreshold;
  const aThreshold = input.aRankScoreThreshold;
  const activeTacticalCount = input.gatesFlipped + input.breakersCut + input.miragesRevealed + input.capBreaks;
  const countedDashes = input.purposefulDashes + input.emptyDashes;
  const purposefulRatio = countedDashes > 0 ? input.purposefulDashes / countedDashes : 1;

  let rankBlockReason: string | null = null;
  if (input.status !== 'victory') rankBlockReason = '尚未通关';
  else if (input.damageTakenCount > 3) rankBlockReason = '全局战损 > 3';
  else if (activeTacticalCount < 4) rankBlockReason = '主动战术操作 < 4';
  else if (countedDashes >= 16 && purposefulRatio < 0.55) rankBlockReason = '无效空滑占比过高';
  else if (totalScore < sThreshold) rankBlockReason = `分数差 ${sThreshold - totalScore}`;

  const rank: 'S' | 'A' | 'B' =
    rankBlockReason === null ? 'S' : totalScore >= aThreshold ? 'A' : 'B';

  return {
    combatScore: nonRouteCombat,
    gateScore: nonRouteGate,
    tacticalScore,
    economyScore: Math.round(economyScore),
    victoryBonus,
    cleanBonus,
    damagePenalty,
    emptyDashPenalty,
    purposefulDashes: input.purposefulDashes,
    emptyDashes: input.emptyDashes,
    dashScore: 0,
    totalScore,
    sThreshold,
    aThreshold,
    rank,
    rankBlockReason,
  };
}
