import {
  ACTS,
  ALL_RELIC_MAP,
  CONTENT_VERSION,
  FORMAL_WEAPON_MAP,
  isWeaponModuleId,
  OMNI_TARGETED_PATCH_CONFIGS,
  OMNI_TARGETED_PATCH_MAP,
  PLAYABLE_SQUAD_MAP,
  RULESET_VERSION,
  STAGE_MAP,
  ULTIMATE_MOD_CONFIGS,
  ULTIMATE_MOD_MAP,
  type OmniTargetedPatchDef,
  type OmniTargetedPatchId,
  type PlayableSquadId,
  type StageId,
  type UltimateModId,
} from '../../content/campaign';
import type { OmniBehaviorProfile, OvercontrolRunNodeChoice, OvercontrolRunSave } from '../../storage/saveStore';
import type { CampaignRunConfig, M1Snapshot } from '../m1Prototype';
import { M1_CORE_BUILDS, M1_SYNERGY_CARDS, RUN_RELIC_SLOTS } from '../m1Director';
import { SeededRng } from '../rng';
import { snapshotRunConfig } from './runConfig';

export type { OmniBehaviorProfile, OvercontrolRunSave, OvercontrolRunNodeChoice };
export interface OmniAnalysisReport {
  deployedPatchId: OmniTargetedPatchId;
  summaryLines: string[];
  counterplayHint: string;
  canMitigate: boolean;
}

/** 附加字段与存档一起 JSON 持久化。行为统计只保留本幕，反制机会整轮共享。 */
export interface OvercontrolRunState extends OvercontrolRunSave {
  latestAnalysisReport: OmniAnalysisReport | null;
  mitigationUsed: boolean;
  mitigatedPatch: OmniTargetedPatchId | null;
  patchLane: 0 | 1;
  actKills: number;
  actSeconds: number;
  metroUses: number;
  remainingEstops: number;
}

function emptyProfile(): OmniBehaviorProfile {
  return {
    leftLaneRatio: 0.5,
    turretKillsRatio: 0,
    dashCount: 0,
    gatesFlipped: 0,
    friendlyFireKills: 0,
    damageTaken: 0,
  };
}

/** 以两场战斗为一幕，比较各指标相对触发阈值的强度。平局按内容表顺序选取。 */
export function analyzeOmniBehavior(
  profile: OmniBehaviorProfile,
  canMitigate = true,
  exam?: { core: M1Snapshot['coreBuild']; beats: 3 | 6; exclude: readonly OmniTargetedPatchId[] },
): OmniAnalysisReport {
  const p = profile;
  const strength: Record<OmniTargetedPatchDef['triggerMetric'], number> = {
    lane_bias: Math.abs(p.leftLaneRatio - 0.5) / (exam ? 0.2 : 0.1),
    turret_heavy: p.turretKillsRatio / (exam ? 0.32 : 0.085),
    dash_heavy: p.dashCount / 55,
    gate_flip_heavy: p.gatesFlipped / 18,
    shield_rush: p.friendlyFireKills / 5,
    balanced: 1,
  };
  // 镜像考题只观察前三波或前半程，次数型指标按已观察的波次折算。
  if (exam) {
    const scale = 24 / exam.beats;
    strength.dash_heavy *= scale;
    strength.gate_flip_heavy *= scale;
    strength.shield_rush *= scale;
    if (exam.core === 'missile_turrets') strength.turret_heavy += 0.6;
    if (exam.core === 'courier_afterimage') strength.dash_heavy += 0.6;
    if (exam.core === 'heavy_mech_flak') strength.gate_flip_heavy += 0.6;
  }
  const pool = exam
    ? OMNI_TARGETED_PATCH_CONFIGS.filter((p) => !exam.exclude.includes(p.id))
    : OMNI_TARGETED_PATCH_CONFIGS;
  const patch = (pool.length ? pool : OMNI_TARGETED_PATCH_CONFIGS).reduce((best, v) =>
    strength[v.triggerMetric] > strength[best.triggerMetric] ? v : best,
  );
  return {
    deployedPatchId: patch.id,
    canMitigate,
    counterplayHint: patch.counterplayHint,
    summaryLines: [
      '上一幕左道占比 ' +
        Math.round(p.leftLaneRatio * 100) +
        '%，炮台击杀占比 ' +
        Math.round(p.turretKillsRatio * 100) +
        '%。',
      '滑步 ' +
        p.dashCount +
        ' 次，翻门 ' +
        p.gatesFlipped +
        ' 次，诱导内讧击杀 ' +
        p.friendlyFireKills +
        ' 台，损失 ' +
        p.damageTaken +
        ' 名队员。',
      patch.title + ' · ' + patch.effectDesc,
    ],
  };
}

export function getRouteChoices(nodeIndex: number): OvercontrolRunNodeChoice[] {
  if (!Number.isInteger(nodeIndex) || nodeIndex < 0 || nodeIndex > 5) throw new RangeError('连闯节点越界');
  const act = ACTS[Math.floor(nodeIndex / 2)]!;
  return act.stages
    .filter((id) => STAGE_MAP[id].isActBoss === Boolean(nodeIndex % 2))
    .map((stageId) => {
      const stage = STAGE_MAP[stageId];
      return {
        nodeIndex,
        actId: act.id,
        stageId,
        label: stage.title,
        isBossNode: stage.isActBoss,
        riskTag: stage.isActBoss ? '幕底主脑' : stage.indexInAct === 1 ? '稳健路线' : '高压路线',
        rewardTag: stage.isActBoss
          ? '通关推进战役'
          : stage.indexInAct === 1
            ? '保留 1 层额外护盾'
            : '额外补充 3 名队员',
      };
    });
}

export function createOvercontrolRun(
  seed: number,
  squadId: PlayableSquadId = 'engineers',
  ascensionLevel: OvercontrolRunSave['ascensionLevel'] = 0,
  runId?: string,
  trialActOnly?: 'act1',
): OvercontrolRunState {
  const routeChoices = getRouteChoices(0);
  return {
    version: 1,
    revision: 0,
    runId: runId ?? [trialActOnly ? 'trial-act1' : 'run', seed, squadId, ascensionLevel].join('-'),
    ...(trialActOnly ? { trialActOnly } : {}),
    totalNodes: trialActOnly ? 2 : 6,
    seed,
    squadId,
    ascensionLevel,
    contentVersion: CONTENT_VERSION,
    rulesetVersion: RULESET_VERSION,
    phase: 'route_select',
    currentNodeIndex: 0,
    selectedRouteStageId: routeChoices[0]!.stageId,
    routeChoices,
    troops: 8,
    weaponId: PLAYABLE_SQUAD_MAP[squadId].weaponId,
    aegisCharges: 0,
    coreBuild: null,
    synergyBuild: null,
    relicLevels: {},
    ultimateMods: [],
    activeTargetedPatches: [],
    latestAnalysisReport: null,
    behaviorAccum: emptyProfile(),
    totalScore: 0,
    totalKills: 0,
    totalElapsedSec: 0,
    completedNodes: [],
    updatedAtIso: new Date(0).toISOString(),
    mitigationUsed: false,
    mitigatedPatch: null,
    patchLane: 0,
    actKills: 0,
    actSeconds: 0,
    metroUses: 0,
    remainingEstops: 0,
  };
}

export function getUltimateModChoices(run: OvercontrolRunSave): UltimateModId[] {
  if (run.currentNodeIndex !== 4 || run.ultimateMods.length || run.phase !== 'intermission') return [];
  const rng = new SeededRng(run.seed ^ 0x25240);
  const options = rng.shuffle(ULTIMATE_MOD_CONFIGS);
  // 至少一项契合当前核心，其余两项可跨核心选择。
  const first = options.find((m) => m.recommendedCore === run.coreBuild) ?? options[0]!;
  return [first, ...options.filter((m) => m !== first).slice(0, 2)].map((m) => m.id);
}

export function pickUltimateMod(run: OvercontrolRunState, id: UltimateModId): OvercontrolRunState {
  if (!getUltimateModChoices(run).includes(id)) throw new Error('当前节点无法选择该改装');
  return { ...run, revision: (run.revision ?? 0) + 1, ultimateMods: [id] };
}

export function mitigatePatch(run: OvercontrolRunState): OvercontrolRunState {
  const report = run.latestAnalysisReport;
  if (run.phase !== 'intermission' || run.mitigationUsed || !report?.canMitigate)
    throw new Error('当前没有可用的反制机会');
  return {
    ...run,
    revision: (run.revision ?? 0) + 1,
    mitigationUsed: true,
    mitigatedPatch: report.deployedPatchId,
    latestAnalysisReport: { ...report, canMitigate: false },
  };
}

export function selectRunRoute(run: OvercontrolRunState, stageId: StageId): OvercontrolRunState {
  if (
    (run.phase !== 'intermission' && run.phase !== 'route_select') ||
    !run.routeChoices.some((v) => v.stageId === stageId) ||
    getUltimateModChoices(run).length
  )
    throw new Error('请先完成当前节点的构筑与路线选择');
  return { ...run, revision: (run.revision ?? 0) + 1, phase: 'in_battle', selectedRouteStageId: stageId };
}

/** 节点种子只由整轮种子、节点与所选路线决定。恢复和预览不会推进 RNG。 */
export function buildRunConfig(run: OvercontrolRunState): CampaignRunConfig {
  if (run.phase !== 'in_battle') throw new Error('请先选择连闯路线');
  const stageId = run.selectedRouteStageId;
  const seed = new SeededRng(
    run.seed ^ Math.imul(run.currentNodeIndex + 1, 0x9e3779b1) ^ STAGE_MAP[stageId].indexInAct,
  ).int(100000, 999999);
  const config: CampaignRunConfig = {
    stageId,
    seed,
    mode: 'overcontrol_run',
    runId: run.runId + '-node-' + run.currentNodeIndex,
    squadId: run.squadId,
    compactRunNode: true,
    ascensionLevel: run.ascensionLevel,
    rulesetVersion: run.rulesetVersion,
    contentVersion: run.contentVersion,
    activeTargetedPatches: [...run.activeTargetedPatches],
    activeUltimateMods: [...run.ultimateMods],
    patchLane: run.patchLane,
    mitigatedPatch: run.mitigatedPatch ?? undefined,
    metroUses: run.metroUses,
    remainingEstops: run.remainingEstops,
    carryOver: {
      troops: run.troops,
      aegisCharges: run.aegisCharges,
      coreBuild: run.coreBuild,
      synergyBuild: run.synergyBuild,
      weaponId: run.weaponId,
      weaponModules: run.weaponModules?.slice(),
      relicLevels: { ...run.relicLevels },
    },
  };
  // 快照的 challengeId 在开局锁定。连闯用它携带节点配置身份，保留原节点 runId 和结算命名空间。
  return prepareBattleConfig(config);
}

/** 只比较开局配置，局中消耗的兵力、护盾和获得的遗物不能用于反推开局资源。 */
export function runConfigDigest(config: CampaignRunConfig): string {
  return snapshotChallengeId(snapshotRunConfig(config));
}

/** 只序列化初始配置，递归稳定对象键顺序，保留补丁和改装顺序。重试时显式的 false 等同于默认值。 */
export function computeOvercontrolNodeConfigDigestFromRunConfig(config: CampaignRunConfig): string {
  return digestSnapshot(snapshotRunConfig(config));
}

/** 模拟器在读取任何开局参数前锁定配置，身份和后续战斗共享同一份数据。 */
export function prepareBattleConfig(source: CampaignRunConfig): CampaignRunConfig {
  const config = snapshotRunConfig(source);
  if (config.mode === 'overcontrol_run') config.challengeId = snapshotChallengeId(config);
  return config;
}

function snapshotChallengeId(config: CampaignRunConfig): string {
  return 'overcontrol-node:' + digestSnapshot(config);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (let i = 0; i < value.length; i++) {
      const el = value[i];
      items.push(el === undefined ? 'null' : canonicalJson(el));
    }
    return '[' + items.join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of Object.keys(obj).sort()) {
    const entry = obj[key];
    if (entry !== undefined) parts.push(JSON.stringify(key) + ':' + canonicalJson(entry));
  }
  return '{' + parts.join(',') + '}';
}

function digestSnapshot(config: CampaignRunConfig): string {
  const initial = Object.assign(Object.create(null), config) as Record<string, unknown>;
  delete initial.challengeId;
  if (!initial.debugTainted) delete initial.debugTainted;
  return canonicalJson(initial);
}

/** 胜败回调共用节点身份校验，旧节点的终态不能推进或销毁当前断点。 */
export function matchesActiveRunNode(run: OvercontrolRunState | null | undefined, snap: M1Snapshot): boolean {
  return matchesNodeIdentity(run, snap, false);
}

/** 预览与正式战斗的标记、摘要必须同时匹配，不能只修改快照标记。 */
function matchesNodeIdentity(run: OvercontrolRunState | null | undefined, snap: M1Snapshot, debug: boolean): boolean {
  if (
    run?.phase !== 'in_battle' ||
    snap.debugTainted !== debug ||
    snap.runMode !== 'overcontrol_run' ||
    (snap.status !== 'victory' && snap.status !== 'defeat')
  )
    return false;
  const config = buildRunConfig(run);
  return (
    snap.stageId === config.stageId &&
    snap.runSeed === config.seed &&
    snap.runId === config.runId &&
    snap.startingSquadId === config.squadId &&
    snap.ascensionLevel === config.ascensionLevel &&
    snap.rulesetVersion === config.rulesetVersion &&
    snap.contentVersion === config.contentVersion &&
    snap.challengeId === (debug ? runConfigDigest(Object.assign(Object.create(null), config, { debugTainted: true })) : config.challengeId) &&
    sameIds(snap.initialTargetedPatches, config.activeTargetedPatches ?? []) &&
    sameIds(snap.activeUltimateMods, config.activeUltimateMods ?? [])
  );
}

function sameIds(actual: readonly string[], expected: readonly string[]): boolean {
  return Array.isArray(actual) && actual.length === expected.length && expected.every((id, i) => actual[i] === id);
}

/** 仅结算已选节点的一次正式终态，附加时间戳由存储层按需提供。 */
export function completeRunNode(
  run: OvercontrolRunState,
  s: M1Snapshot,
  profile: OmniBehaviorProfile,
  updatedAtIso = run.updatedAtIso,
): OvercontrolRunState {
  if (!matchesActiveRunNode(run, s)) throw new Error('当前战斗无法结算此节点');
  return advanceNode(run, s, profile, updatedAtIso);
}

export function matchesDebugPreviewNode(run: OvercontrolRunState, snap: M1Snapshot): boolean {
  return matchesNodeIdentity(run, snap, true);
}

/** 仅供内存预览使用，要求真实调试开局的胜利快照。 */
export function completeDebugPreviewNode(
  run: OvercontrolRunState,
  s: M1Snapshot,
  profile: OmniBehaviorProfile,
  updatedAtIso: string,
): OvercontrolRunState {
  if (s.status !== 'victory' || !matchesDebugPreviewNode(run, s)) throw new Error('当前战斗无法结算此预览节点');
  return advanceNode(run, s, profile, updatedAtIso);
}

function advanceNode(
  run: OvercontrolRunState,
  s: M1Snapshot,
  profile: OmniBehaviorProfile,
  updatedAtIso: string,
): OvercontrolRunState {
  const stage = STAGE_MAP[s.stageId];
  const actSeconds = run.actSeconds + s.elapsed,
    actKills = run.actKills + s.kills;
  const prev = run.behaviorAccum;
  const behaviorAccum: OmniBehaviorProfile = {
    leftLaneRatio:
      (prev.leftLaneRatio * run.actSeconds + profile.leftLaneRatio * s.elapsed) / Math.max(0.001, actSeconds),
    turretKillsRatio:
      (prev.turretKillsRatio * run.actKills + profile.turretKillsRatio * s.kills) / Math.max(1, actKills),
    gatesFlipped: prev.gatesFlipped + profile.gatesFlipped,
    dashCount: prev.dashCount + profile.dashCount,
    friendlyFireKills: prev.friendlyFireKills + profile.friendlyFireKills,
    damageTaken: prev.damageTaken + profile.damageTaken,
  };
  const next: OvercontrolRunState = {
    ...run,
    revision: (run.revision ?? 0) + 1,
    updatedAtIso,
    actKills,
    actSeconds,
    behaviorAccum,
    metroUses: s.metroUses,
    remainingEstops: s.estopCharges,
    totalScore: run.totalScore + s.score,
    totalKills: run.totalKills + s.kills,
    totalElapsedSec: run.totalElapsedSec + s.elapsed,
    phase: 'intermission',
    routeChoices: [],
    coreBuild: s.coreBuild,
    synergyBuild: s.synergyBuild,
    weaponId: s.permanentWeaponId,
    weaponModules: [...s.weaponModules],
    troops: s.troopCount,
    aegisCharges: s.aegisCharges,
    relicLevels: Object.fromEntries(s.relicSummaries.map((r) => [r.id, r.level])),
    latestAnalysisReport: null,
  };
  if (s.status === 'defeat') return { ...next, phase: 'defeat' };
  next.completedNodes = [...run.completedNodes, s.stageId];
  if (next.completedNodes.length === (run.totalNodes ?? 6)) return { ...next, phase: 'victory' };
  next.currentNodeIndex++;
  next.routeChoices = getRouteChoices(next.currentNodeIndex);
  next.selectedRouteStageId = next.routeChoices[0]!.stageId;
  next.troops = Math.max(8, Math.min(16, Math.ceil(s.troopCount * 0.4))) + (stage.indexInAct === 2 ? 3 : 0);
  next.aegisCharges = Math.min(3, s.aegisCharges + (stage.indexInAct === 1 ? 1 : 0));
  // 两节点试炼在精英战后提前生成本幕报告，沿用整轮一次的主动反制。
  if (stage.isActBoss || run.trialActOnly === 'act1') {
    const report = analyzeOmniBehavior(behaviorAccum, !run.mitigationUsed);
    next.latestAnalysisReport = report;
    next.activeTargetedPatches = [report.deployedPatchId];
    next.mitigatedPatch = null;
    next.patchLane = behaviorAccum.leftLaneRatio >= 0.5 ? 0 : 1;
    next.actSeconds = next.actKills = next.metroUses = 0;
    next.behaviorAccum = emptyProfile();
  }
  return next;
}

export function serializeOvercontrolRun(run: OvercontrolRunState): string {
  return JSON.stringify(run);
}

export function restoreOvercontrolRun(input: OvercontrolRunSave | string): OvercontrolRunState {
  const r: Partial<OvercontrolRunState> = typeof input === 'string' ? JSON.parse(input) : structuredClone(input);
  if (!r || typeof r !== 'object') throw new Error('连闯存档版本或节点数据无效');
  const count = r.currentNodeIndex;
  const totalNodes = r.trialActOnly === 'act1' ? 2 : 6;
  const validNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const a = r.behaviorAccum;
  if (
    r.version !== 1 ||
    (r.revision !== undefined && (!Number.isSafeInteger(r.revision) || r.revision < 0)) ||
    typeof r.runId !== 'string' ||
    !Number.isSafeInteger(r.seed) ||
    r.rulesetVersion !== RULESET_VERSION ||
    r.contentVersion !== CONTENT_VERSION ||
    !r.squadId ||
    !Object.hasOwn(PLAYABLE_SQUAD_MAP, r.squadId) ||
    (r.weaponModules !== undefined && (!Array.isArray(r.weaponModules) ||
      !r.weaponModules.every(isWeaponModuleId) || new Set(r.weaponModules).size !== r.weaponModules.length)) ||
    !r.weaponId ||
    !Object.hasOwn(FORMAL_WEAPON_MAP, r.weaponId) ||
    !r.phase ||
    !['route_select', 'intermission', 'in_battle', 'victory', 'defeat'].includes(r.phase) ||
    !validNumber(count) ||
    !Number.isInteger(count) ||
    (r.trialActOnly !== undefined && r.trialActOnly !== 'act1') ||
    (r.totalNodes !== undefined && r.totalNodes !== totalNodes) ||
    count >= totalNodes ||
    (r.phase === 'victory' && count !== totalNodes - 1) ||
    !validNumber(r.ascensionLevel) ||
    !Number.isInteger(r.ascensionLevel) ||
    r.ascensionLevel > 5 ||
    !Array.isArray(r.completedNodes) ||
    r.completedNodes.length !== (r.phase === 'victory' ? totalNodes : count) ||
    r.completedNodes.some((id, i) => !getRouteChoices(i).some((v) => v.stageId === id)) ||
    !getRouteChoices(count).some((v) => v.stageId === r.selectedRouteStageId) ||
    !r.relicLevels ||
    Object.keys(r.relicLevels).length > RUN_RELIC_SLOTS ||
    Object.entries(r.relicLevels).some(([id, v]) => !Object.hasOwn(ALL_RELIC_MAP, id) || (v !== 1 && v !== 2)) ||
    !Array.isArray(r.ultimateMods) ||
    r.ultimateMods.length > 1 ||
    r.ultimateMods.some((id) => !Object.hasOwn(ULTIMATE_MOD_MAP, id)) ||
    !Array.isArray(r.activeTargetedPatches) ||
    r.activeTargetedPatches.some((id) => !Object.hasOwn(OMNI_TARGETED_PATCH_MAP, id)) ||
    (r.coreBuild !== null && !M1_CORE_BUILDS.some((v) => v.id === r.coreBuild)) ||
    (r.synergyBuild !== null && !M1_SYNERGY_CARDS.some((v) => v.id === r.synergyBuild)) ||
    !a ||
    !Object.keys(emptyProfile()).every((key) => validNumber(a[key as keyof OmniBehaviorProfile])) ||
    ![
      r.totalScore,
      r.totalKills,
      r.totalElapsedSec,
      r.troops,
      r.aegisCharges,
      r.actSeconds,
      r.actKills,
      r.metroUses,
      r.remainingEstops,
    ].every(validNumber) ||
    typeof r.mitigationUsed !== 'boolean' ||
    (r.patchLane !== 0 && r.patchLane !== 1) ||
    (r.mitigatedPatch !== null && (!r.mitigationUsed || r.mitigatedPatch !== r.activeTargetedPatches[0])) ||
    (r.latestAnalysisReport !== null &&
      (!r.latestAnalysisReport ||
        r.latestAnalysisReport.deployedPatchId !== r.activeTargetedPatches[0] ||
        !Array.isArray(r.latestAnalysisReport.summaryLines)))
  )
    throw new Error('连闯存档版本或节点数据无效');
  r.revision ??= 0;
  r.totalNodes = totalNodes;
  r.routeChoices = r.phase === 'victory' || r.phase === 'defeat' ? [] : getRouteChoices(count);
  return r as OvercontrolRunState;
}
