import {
  type OmniTargetedPatchId,
  type PlayableSquadId,
  type StageId,
  type UltimateModId,
} from '../content/campaign';
import { evaluateRunAchievements } from '../engine/achievements';
import type { CampaignRunConfig, M1Snapshot } from '../engine/m1Prototype';
import { snapshotRunConfig } from '../engine/run/runConfig';
import {
  buildRunConfig,
  runConfigDigest,
  completeDebugPreviewNode,
  completeRunNode,
  createOvercontrolRun,
  matchesActiveRunNode,
  matchesDebugPreviewNode,
  mitigatePatch,
  pickUltimateMod,
  restoreOvercontrolRun,
  selectRunRoute,
  type OvercontrolRunState,
} from '../engine/run/overcontrolRun';
import {
  canRestoreOvercontrolRun,
  canStartOvercontrolRun,
  createUniqueRunId,
  fingerprint,
  inheritRunConfirmation,
  isMatchingOvercontrolRunRevision,
  isRunClosed,
  recordOvercontrolRunBestNodes,
  settleOvercontrolTerminal,
  withStorageTransaction,
  type StorageIO,
  type StorageTransactionContext,
  type CheckpointPersistenceState,
  type CampaignSaveV2,
  type CheckpointCleanupState,
  type OmniBehaviorProfile,
  type OvercontrolRunSave,
  type PersistenceState,
} from '../storage/saveStore';

export interface DeployedRunContext {
  /** 本场战斗实际部署的状态与当时已确认的断点，不随大厅同步变化。 */
  readonly deployedRun: OvercontrolRunState;
  readonly expectedCheckpoint: OvercontrolRunState | null;
  readonly deployedStateDigest: string;
  readonly deployedConfigDigest: string;
  readonly deployedMode: 'overcontrol_run';
  readonly deployedConfig: CampaignRunConfig;
}

function freezeSnapshot<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeSnapshot(child);
    Object.freeze(value);
  }
  return value;
}

export function createDeployedRunContext(
  run: OvercontrolRunState,
  expectedCheckpoint: OvercontrolRunState | null,
  config = buildRunConfig(run),
): DeployedRunContext {
  const deployedRun = inheritRunConfirmation(run, structuredClone(run));
  const initial = snapshotRunConfig(config);
  const deployedConfigDigest = runConfigDigest(initial);
  if (
    initial.mode !== 'overcontrol_run' ||
    initial.challengeId !== deployedConfigDigest ||
    buildRunConfig(deployedRun).challengeId !== deployedConfigDigest
  )
    throw new Error('战斗配置与连闯部署状态不匹配');
  return freezeSnapshot({
    deployedRun,
    expectedCheckpoint: structuredClone(expectedCheckpoint),
    deployedStateDigest: fingerprint(deployedRun).stateDigest,
    deployedConfigDigest,
    deployedMode: 'overcontrol_run',
    deployedConfig: initial,
  });
}

function expectedDeployedMode(params: VictoryParams | DefeatParams): CampaignRunConfig['mode'] | null {
  return params.deployedContext?.deployedMode ?? params.deployedMode ?? null;
}

function hasModeMismatch(params: VictoryParams | DefeatParams): boolean {
  const expectedMode = expectedDeployedMode(params);
  if (expectedMode && params.snap.runMode !== expectedMode) return true;
  if (params.snap.runMode !== 'overcontrol_run' && params.snap.challengeId?.startsWith('overcontrol-node:'))
    return true;
  return false;
}

/** 存储层确认临时授权时会更新世代。每次提交使用独立副本，重试仍从原部署出发。 */
function bindDeployment<T extends VictoryParams | DefeatParams>(params: T): T {
  const context = params.deployedContext;
  if (!context || params.isTainted) return params;
  const run = context.deployedRun;
  return {
    ...params,
    activeRun: inheritRunConfirmation(run, structuredClone(run)),
    expectedStoredRun: context.expectedCheckpoint,
  };
}

function matchesDeployment(
  { activeRun, snap, deployedContext, expectedStoredRun }: VictoryParams | DefeatParams,
  outcome: 'victory' | 'defeat',
): boolean {
  if (!activeRun || snap.status !== outcome || !matchesActiveRunNode(activeRun, snap)) return false;
  const stateDigest = fingerprint(activeRun).stateDigest;
  if (
    deployedContext &&
    (stateDigest !== deployedContext.deployedStateDigest || snap.challengeId !== deployedContext.deployedConfigDigest)
  )
    return false;
  // 本页写失败时，允许使用之前的节点或本节点的战前断点。已部署的同一节点必须完整匹配。
  if (!expectedStoredRun) return true;
  if (expectedStoredRun.runId !== activeRun.runId) return false;
  if ((expectedStoredRun.revision ?? 0) < (activeRun.revision ?? 0)) {
    return (
      expectedStoredRun.currentNodeIndex < activeRun.currentNodeIndex ||
      (expectedStoredRun.currentNodeIndex === activeRun.currentNodeIndex &&
        (expectedStoredRun.phase === 'route_select' || expectedStoredRun.phase === 'intermission'))
    );
  }
  return fingerprint(expectedStoredRun).stateDigest === stateDigest;
}

export interface ActiveDailyContext {
  challengeId: string;
  dateUtc: string;
  seed?: number;
  targetedPatchId?: OmniTargetedPatchId;
  rulesetVersion?: string;
  contentVersion?: string;
}

export interface RunSessionIo extends StorageIO {
  nowIso?: () => string;
}

export type FinishedRunKind = 'trial_act1' | 'full_6' | null;

export interface SessionVictoryBanner {
  skippedDebug: boolean;
  persistenceState: PersistenceState;
  checkpointCleanupState?: CheckpointCleanupState;
  pendingConfirmation?: boolean;
  cleanupWarning?: string | null;
  earnedScrap: number;
  overcontrolRunTotalNodes?: 2 | 6;
  newlyUnlockedWorkshop: boolean;
  newlyUnlockedAct1Trial: boolean;
  newlyUnlockedStage: CampaignSaveV2['selectedStageId'] | null;
  newlyUnlockedSquad: PlayableSquadId | null;
  newlyUnlockedEndgame: boolean;
  newlyUnlockedAchievements: string[];
  campaignProgressAdvanced?: boolean;
  warning: string | null;
}

function safeRestoreRun(raw: OvercontrolRunSave | null): OvercontrolRunState | null {
  if (!raw) return null;
  try {
    return restoreOvercontrolRun(raw);
  } catch {
    return null;
  }
}

const storageWarning = '暂时无法核实存档，已暂停写入。请留在本页，稍后重试。';
const conflictWarning = '另一页面已推进或结束连闯，已同步最新进度。';

function availableRun(tx: StorageTransactionContext) {
  if (!tx.stored || tx.expired(tx.stored) || !canRestoreOvercontrolRun(tx.save, tx.stored).allowed) return null;
  return safeRestoreRun(tx.stored);
}

function resolved(
  run: OvercontrolRunState | null,
  persistedRun: OvercontrolRunState | null,
  latestSave: CampaignSaveV2,
  warning: string | null,
  {
    cleanedSettled = false,
    unverified = false,
    staleConflict = false,
  }: {
    cleanedSettled?: boolean;
    unverified?: boolean;
    staleConflict?: boolean;
  } = {},
) {
  const checkpointPersistenceState: CheckpointPersistenceState = unverified
    ? 'unverified'
    : !run
      ? 'none'
      : isMatchingOvercontrolRunRevision(persistedRun, run)
        ? 'persisted'
        : 'session_only';
  return {
    run,
    nextRun: run,
    persistedRun,
    confirmedRun: persistedRun,
    latestSave,
    warning,
    cleanedSettled,
    checkpointPersistenceState,
    persistenceState: checkpointPersistenceState,
    staleConflict,
  };
}

/** 只有其他页面推进了最后一次已确认的断点，才替换本页尚未落盘的操作。 */
export function resolveResumeOvercontrolRun(
  save: CampaignSaveV2,
  activeRun: OvercontrolRunState | null,
  persistedRun: OvercontrolRunState | null,
  io?: RunSessionIo,
  retry = true,
) {
  return withStorageTransaction(save, io, (tx) => {
    let latest = tx.save;
    if (tx.blocked || tx.runError)
      return {
        ...resolved(activeRun, persistedRun, latest, storageWarning),
        checkpointPersistenceState: tx.checkpointState(activeRun),
        persistenceState: tx.checkpointState(activeRun),
      };
    if (tx.missing && latest.campaignFlags.migratedFromV1) {
      const migrated = tx.commit(latest);
      if (!migrated) return resolved(activeRun, persistedRun, latest, '旧档已读入本页，迁移写入未确认，请稍后重试。');
      latest = migrated;
    }
    if (tx.stored && isRunClosed(latest, tx.stored.runId)) {
      const cleaned = tx.clearRun(tx.stored).cleared;
      const keep =
        activeRun && !persistedRun && !tx.expired(activeRun) && !isRunClosed(latest, activeRun.runId)
          ? activeRun
          : null;
      return resolved(keep, null, latest, cleaned ? null : '上一轮已结束，旧断点待清理。', { cleanedSettled: cleaned });
    }
    const disk = availableRun(tx);
    if (tx.stored && !disk) return resolved(null, null, latest, '当前断点未解锁或格式无效。');
    if (!activeRun) return resolved(disk, disk, latest, null);
    if (tx.expired(activeRun) || !canRestoreOvercontrolRun(latest, activeRun).allowed)
      return resolved(disk, disk, latest, conflictWarning, { staleConflict: true });
    if (disk && tx.matches(activeRun)) return resolved(disk, disk, latest, null);
    const confirmedRun = tx.expectedAfterRead(activeRun, persistedRun);
    if (!tx.matches(confirmedRun) || (disk && disk.runId !== activeRun.runId))
      return resolved(disk, disk, latest, conflictWarning, { staleConflict: true });
    if (retry) {
      const cas = tx.saveRun(activeRun, confirmedRun);
      latest = tx.confirmedSave ?? latest;
      if (cas.persisted) return resolved(cas.activeRun, cas.activeRun, latest, null);
      if (!cas.conflict)
        return resolved(cas.activeRun, confirmedRun, latest, cas.warning, { unverified: cas.unverified });
      return resolved(disk, disk, latest, cas.warning, { staleConflict: true });
    }
    return resolved(activeRun, confirmedRun, latest, '最新连闯进度仅保存在当前会话内存，刷新或关闭页面会丢失。');
  });
}

export function restoreAuthorizedOvercontrolRun(save: CampaignSaveV2, io?: RunSessionIo) {
  return resolveResumeOvercontrolRun(save, null, null, io);
}

export function startAuthorizedOvercontrolRun(
  save: CampaignSaveV2,
  params: {
    seed: number;
    squadId: PlayableSquadId;
    ascension: 0 | 1 | 2 | 3 | 4 | 5;
    trialActOnly?: 'act1';
    runId?: string;
    expectedPrevRun?: OvercontrolRunSave | null;
  },
  io?: RunSessionIo,
) {
  return withStorageTransaction(save, io, (tx) => {
    const latest = tx.save;
    const disk = availableRun(tx);
    const reject = (warning: string, conflict = false) => ({
      ...resolved(disk, disk, tx.confirmedSave ?? latest, warning, {
        unverified: tx.runError,
        staleConflict: conflict,
      }),
      ok: false,
      conflict,
    });
    if (tx.blocked || tx.runError) return reject(storageWarning);
    const auth = canStartOvercontrolRun(latest, params);
    if (!auth.allowed) return reject(auth.reason!);
    if (!latest.unlockedSquads.includes(params.squadId)) return reject('所选小队尚未解锁，无法开启连闯。');
    const level = params.trialActOnly
      ? 0
      : (Math.min(
          params.ascension,
          latest.campaignFlags.highestAscensionUnlocked,
        ) as OvercontrolRunSave['ascensionLevel']);
    const runId = params.runId ?? createUniqueRunId(params.trialActOnly ? 'trial-act1' : 'overcontrol-run');
    const fresh = createOvercontrolRun(params.seed, params.squadId, level, runId, params.trialActOnly);
    fresh.baseRunGeneration = latest.runGeneration;
    const cas = tx.saveRun(fresh, params.expectedPrevRun ?? null, true);
    if (cas.conflict) return reject(conflictWarning, true);
    if (!cas.persisted && !cas.unverified && disk) return reject('新断点写入失败，已保留原连闯。');
    return {
      ...resolved(cas.activeRun, cas.persisted ? cas.activeRun : null, tx.confirmedSave ?? latest, cas.warning, {
        unverified: cas.unverified,
      }),
      ok: true,
      conflict: false,
    };
  });
}

export function abandonAuthorizedOvercontrolRun(
  save: CampaignSaveV2,
  activeRun: OvercontrolRunState | null,
  io?: RunSessionIo,
  persistedRun: OvercontrolRunState | null = activeRun,
) {
  return withStorageTransaction(save, io, (tx) => {
    const finish = (
      run: OvercontrolRunState | null,
      latestSave: CampaignSaveV2,
      warning: string | null,
      abandoned: boolean,
      conflict = false,
    ) => ({
      nextActiveRun: run,
      nextRun: run,
      confirmedRun: !run || conflict ? run : tx.expectedAfterRead(run, persistedRun),
      latestSave,
      warning,
      abandoned,
      conflict,
      staleConflict: conflict,
      persistenceState: tx.checkpointState(run),
      checkpointPersistenceState: tx.checkpointState(run),
    });
    if (tx.blocked || tx.runError) return finish(activeRun, tx.save, storageWarning, false);
    const expected = activeRun && tx.expectedAfterRead(activeRun, persistedRun);
    if (
      !activeRun ||
      tx.expired(activeRun) ||
      !tx.matches(expected) ||
      (persistedRun && activeRun.runId !== persistedRun.runId) ||
      isRunClosed(tx.save, activeRun.runId)
    )
      return finish(availableRun(tx), tx.save, conflictWarning, false, true);
    const abandonedRunIds = [...new Set([...(tx.save.abandonedRunIds ?? []), activeRun.runId])].slice(-64);
    const confirmed = tx.commit({
      ...tx.save,
      abandonedRunIds,
      runGeneration: tx.save.runGeneration + 1,
      activeRunAuth: null,
    });
    if (!confirmed) return finish(activeRun, tx.save, '放弃记录写入未确认，已保留原进度。', false);
    const cleaned = !expected || tx.clearRun(expected).cleared;
    return finish(null, confirmed, cleaned ? null : '放弃已生效，旧断点待清理。', true);
  });
}

export function advanceOvercontrolIntermissionStep(
  save: CampaignSaveV2,
  expectedRun: OvercontrolRunState,
  action:
    { kind: 'mitigate' } | { kind: 'pick_mod'; modId: UltimateModId } | { kind: 'select_route'; stageId: StageId },
  io?: RunSessionIo,
  expectedStoredRun: OvercontrolRunState | null = expectedRun,
) {
  return withStorageTransaction(save, io, (tx) => {
    const finish = (
      run: OvercontrolRunState | null,
      checkpoint: OvercontrolRunState | null,
      warning: string | null,
      ok: boolean,
      conflict = false,
      unverified = tx.runError,
    ) => ({
      ...resolved(run, checkpoint, tx.confirmedSave ?? tx.save, warning, { unverified }),
      ok,
      conflict,
      staleConflict: conflict,
    });
    if (tx.blocked || tx.runError)
      return finish(
        expectedRun,
        expectedStoredRun,
        storageWarning,
        false,
        false,
        tx.checkpointState(expectedRun) === 'unverified',
      );
    const expected = tx.expectedAfterRead(expectedRun, expectedStoredRun);
    if (tx.expired(expectedRun) || !tx.matches(expected) || !canRestoreOvercontrolRun(tx.save, expectedRun).allowed) {
      const disk = availableRun(tx);
      return finish(disk, disk, conflictWarning, false, true);
    }
    let next: OvercontrolRunState;
    try {
      if (action.kind === 'mitigate') next = mitigatePatch(expectedRun);
      else if (action.kind === 'pick_mod') next = pickUltimateMod(expectedRun, action.modId);
      else next = selectRunRoute(expectedRun, action.stageId);
    } catch (err) {
      return finish(expectedRun, expected, err instanceof Error ? err.message : '当前节点操作无效。', false);
    }
    const cas = tx.saveRun(inheritRunConfirmation(expectedRun, next), expected);
    if (cas.conflict) {
      const disk = availableRun(tx);
      return finish(disk, disk, cas.warning, false, true);
    }
    return finish(cas.activeRun, cas.persisted ? cas.activeRun : expected, cas.warning, true, false, cas.unverified);
  });
}

/** 解析连闯终局结算页点击“再战/重开”时的目标模式，确保试炼再战绝不越权升级为 6 节点（R2-P0-01） */
export function resolveOvercontrolRestartTrialMode(
  save: CampaignSaveV2,
  lastFinishedKind: FinishedRunKind,
): 'act1' | undefined {
  if (lastFinishedKind === 'trial_act1') return 'act1';
  if (!save.campaignFlags.endgameModesUnlocked && !save.completedStages.includes('3-3')) {
    return 'act1';
  }
  return undefined;
}

// 本轮推进即使写入失败，也要把刚确认的上一个断点传回页面，供下次 CAS 使用。
function settlementProgress<
  T extends {
    nextActiveRun: OvercontrolRunState | null;
    checkpointPersistenceState?: CheckpointPersistenceState;
  },
>(tx: StorageTransactionContext, params: VictoryParams | DefeatParams, outcome: T) {
  const nextRun = outcome.nextActiveRun;
  const checkpointPersistenceState = outcome.checkpointPersistenceState ?? tx.checkpointState(nextRun);
  const previous = params.expectedStoredRun === undefined ? params.activeRun : params.expectedStoredRun;
  const confirmedRun =
    !nextRun || checkpointPersistenceState === 'persisted'
      ? nextRun
      : params.activeRun
        ? tx.expectedAfterRead(params.activeRun, previous)
        : previous;
  return { ...outcome, nextRun, confirmedRun, checkpointPersistenceState };
}

// 调试预览不申请存储锁，保留页面已确认的正式断点。
function previewProgress(params: VictoryParams | DefeatParams) {
  const confirmedRun = params.expectedStoredRun === undefined ? params.activeRun : params.expectedStoredRun;
  const checkpointPersistenceState: CheckpointPersistenceState = !params.activeRun
    ? 'none'
    : isMatchingOvercontrolRunRevision(confirmedRun, params.activeRun) ? 'persisted' : 'session_only';
  return {
    nextRun: params.activeRun,
    confirmedRun,
    checkpointPersistenceState,
    persisted: false,
    persistenceState: 'skipped' as const,
    lockStatus: undefined,
  };
}

/** 结算入口单次拷贝快照自有字段到无原型对象，避免 getter 在模式校验、分流与写入间返回不同值。 */
export function lockSettlementSnapshot(snap: M1Snapshot): M1Snapshot {
  const locked = Object.assign(Object.create(null), snap) as Record<string, unknown>;
  for (const key of ['runMode', 'challengeId', 'status', 'debugTainted'] as const) {
    if (!Object.hasOwn(locked, key) && Object.hasOwn(snap, key)) locked[key] = snap[key];
  }
  return locked as unknown as M1Snapshot;
}

/** 正式页面 onRunVictory 统一结算核心（覆盖 R3-P0-01 / R3-P0-02 / R3-P1-02 / R3-P1-03） */
export function settleRunVictorySession(params: VictoryParams) {
  const lockedParams: VictoryParams = { ...params, snap: lockSettlementSnapshot(params.snap) };
  if (lockedParams.snap.runMode === 'overcontrol_run' && lockedParams.debugRunPreview && lockedParams.isTainted) {
    const outcome = settlePreviewVictory(lockedParams, lockedParams.debugRunPreview);
    return Promise.resolve({ ...outcome, ...previewProgress(lockedParams) });
  }
  return withStorageTransaction(lockedParams.save, lockedParams.io, (tx) => {
    const request = bindDeployment(lockedParams);
    const outcome = settlementProgress(tx, request, settleVictory(tx, request));
    const persistenceState = outcome.victoryInfo?.persistenceState ?? outcome.checkpointPersistenceState;
    return { ...outcome, persisted: persistenceState === 'persisted', persistenceState };
  });
}

type VictoryParams = {
  save: CampaignSaveV2;
  activeRun: OvercontrolRunState | null;
  expectedStoredRun?: OvercontrolRunState | null;
  deployedContext?: DeployedRunContext | null;
  deployedMode?: CampaignRunConfig['mode'] | null;
  debugRunPreview: OvercontrolRunState | null;
  activeDaily: ActiveDailyContext | null;
  snap: M1Snapshot;
  isTainted: boolean;
  profile: OmniBehaviorProfile;
  fallbackRunId: string;
  io?: RunSessionIo;
};

type VictoryOutcome = {
  nextSave: CampaignSaveV2;
  nextActiveRun: OvercontrolRunState | null;
  nextDebugRunPreview: OvercontrolRunState | null;
  openIntermission: boolean;
  finishedRunKind: FinishedRunKind;
  runPersistenceState?: CheckpointPersistenceState;
  checkpointPersistenceState?: CheckpointPersistenceState;
  pendingConfirmation?: boolean;
  staleConflict?: boolean;
  victoryInfo: SessionVictoryBanner | null;
  warning: string | null;
};

function settlePreviewVictory(params: VictoryParams, debugRunPreview: OvercontrolRunState): VictoryOutcome {
  const { save, activeRun, snap, profile, io } = params;
  const nowIso = io?.nowIso ?? (() => new Date().toISOString());
  try {
    const nextPreview = completeDebugPreviewNode(debugRunPreview, snap, profile, nowIso());
    if (nextPreview.phase === 'victory') {
      return {
        nextSave: save,
        nextActiveRun: activeRun,
        nextDebugRunPreview: null,
        openIntermission: false,
        finishedRunKind: nextPreview.trialActOnly === 'act1' ? 'trial_act1' : 'full_6',
        victoryInfo: {
          skippedDebug: true,
          persistenceState: 'skipped',
          checkpointCleanupState: 'not_applicable',
          earnedScrap: 0,
          overcontrolRunTotalNodes: nextPreview.trialActOnly === 'act1' ? 2 : 6,
          newlyUnlockedWorkshop: false,
          newlyUnlockedAct1Trial: false,
          newlyUnlockedStage: null,
          newlyUnlockedSquad: null,
          newlyUnlockedEndgame: false,
          newlyUnlockedAchievements: [],
          warning: null,
        },
        warning: null,
      };
    }
    return {
      nextSave: save,
      nextActiveRun: activeRun,
      nextDebugRunPreview: nextPreview,
      openIntermission: true,
      finishedRunKind: null,
      victoryInfo: null,
      warning: null,
    };
  } catch (err) {
    return {
      nextSave: save,
      nextActiveRun: activeRun,
      nextDebugRunPreview: debugRunPreview,
      openIntermission: false,
      finishedRunKind: null,
      victoryInfo: null,
      warning: `调试连闯节点校验未匹配：${err instanceof Error ? err.message : '状态已重置'}`,
    };
  }
}

function settleVictory(tx: StorageTransactionContext, params: VictoryParams): VictoryOutcome {
  const { save, activeRun, debugRunPreview, activeDaily, snap, isTainted, profile, fallbackRunId, io } = params;
  const nowIso = io?.nowIso ?? (() => new Date().toISOString());

  const earnedAch = isTainted
    ? []
    : snap.earnedAchievements.length > 0
      ? [...snap.earnedAchievements]
      : evaluateRunAchievements(snap, profile);

  // 结算分流前先校验部署模式与快照模式一致，防止篡改 mode 绕过连闯校验领取战役奖励。
  if (!isTainted && hasModeMismatch(params)) {
    const msg = '检测到与出击模式不匹配的战斗胜利快照，已拒绝结算并保护当前进度。';
    const isRunDeploy = expectedDeployedMode(params) === 'overcontrol_run';
    return {
      nextSave: tx.save,
      nextActiveRun: isRunDeploy ? availableRun(tx) : activeRun,
      nextDebugRunPreview: debugRunPreview,
      openIntermission: false,
      finishedRunKind: null,
      staleConflict: true,
      victoryInfo: {
        skippedDebug: false,
        persistenceState: 'skipped',
        checkpointCleanupState: 'not_applicable',
        earnedScrap: 0,
        newlyUnlockedWorkshop: false,
        newlyUnlockedAct1Trial: false,
        newlyUnlockedStage: null,
        newlyUnlockedSquad: null,
        newlyUnlockedEndgame: false,
        newlyUnlockedAchievements: [],
        warning: msg,
      },
      warning: msg,
    };
  }

  // 正式「全城越权 / 第 1 幕越权试炼」节点结算
  if (snap.runMode === 'overcontrol_run') {
    if (isTainted || !activeRun) {
      return {
        nextSave: isTainted ? save : tx.save,
        nextActiveRun: isTainted ? activeRun : availableRun(tx),
        staleConflict: !isTainted,
        nextDebugRunPreview: debugRunPreview,
        openIntermission: false,
        finishedRunKind: null,
        victoryInfo: {
          skippedDebug: isTainted,
          persistenceState: 'skipped',
          checkpointCleanupState: 'not_applicable',
          earnedScrap: 0,
          newlyUnlockedWorkshop: false,
          newlyUnlockedAct1Trial: false,
          newlyUnlockedStage: null,
          newlyUnlockedSquad: null,
          newlyUnlockedEndgame: false,
          newlyUnlockedAchievements: [],
          warning: !activeRun ? '当前连闯存档已失效，本局不写入标准战役成绩。' : null,
        },
        warning: !activeRun ? '当前连闯存档已失效，本局不写入标准战役成绩。' : null,
      };
    }

    if (!matchesDeployment(params, 'victory')) {
      const msg = '检测到过期或身份不匹配的连闯胜利快照，已忽略并保留当前断点。';
      return {
        nextSave: tx.save,
        nextActiveRun: availableRun(tx),
        nextDebugRunPreview: debugRunPreview,
        openIntermission: false,
        finishedRunKind: null,
        staleConflict: true,
        victoryInfo: null,
        warning: msg,
      };
    }

    const latestDiskSave = tx.save;
    const auth = canStartOvercontrolRun(latestDiskSave, { trialActOnly: activeRun.trialActOnly });
    if (!auth.allowed) {
      const msg = auth.reason ?? '当前存档尚未解锁该连闯模式，已拒绝结算。';
      return {
        nextSave: latestDiskSave,
        nextActiveRun: activeRun,
        nextDebugRunPreview: debugRunPreview,
        openIntermission: false,
        finishedRunKind: null,
        victoryInfo: null,
        warning: msg,
      };
    }

    const nextRun = inheritRunConfirmation(activeRun, completeRunNode(activeRun, snap, profile, nowIso()));
    const isTrial = nextRun.trialActOnly === 'act1';
    if (nextRun.phase === 'victory') {
      const outcome = settleOvercontrolTerminal(
        tx,
        nextRun,
        {
          outcome: 'victory',
          rank: snap.rank,
          progress: 1,
          kills: nextRun.totalKills,
          debugTainted: isTainted,
          earnedAchievements: earnedAch,
          expectedCheckpoint: params.expectedStoredRun === undefined ? activeRun : params.expectedStoredRun,
          activeCheckpoint: activeRun,
        },
      );
      if (outcome.staleConflict) {
        return {
          nextSave: outcome.next,
          nextActiveRun: availableRun(tx),
          nextDebugRunPreview: debugRunPreview,
          openIntermission: false,
          finishedRunKind: null,
          staleConflict: true,
          runPersistenceState: tx.checkpointState(availableRun(tx)), checkpointPersistenceState: tx.checkpointState(availableRun(tx)),
          victoryInfo: {
            skippedDebug: false,
            persistenceState: 'skipped',
            checkpointCleanupState: 'not_applicable',
            earnedScrap: 0,
            overcontrolRunTotalNodes: outcome.totalNodes,
            newlyUnlockedWorkshop: false,
            newlyUnlockedAct1Trial: false,
            newlyUnlockedStage: null,
            newlyUnlockedSquad: null,
            newlyUnlockedEndgame: false,
            newlyUnlockedAchievements: [],
            warning: outcome.warning,
          },
          warning: outcome.warning,
        };
      }
      // 主档确认落盘（或已属幂等重复结算）时释放活动断点引用；主档写入/回读未确认时保留断点供重试（R3-P0-01）
      const shouldDropActive = outcome.rewardPersisted || outcome.duplicateRunIgnored;
      return {
        nextSave: outcome.next,
        nextActiveRun: shouldDropActive ? null : activeRun,
        nextDebugRunPreview: debugRunPreview,
        openIntermission: false,
        finishedRunKind: isTrial ? 'trial_act1' : 'full_6',
        runPersistenceState: outcome.checkpointPersistenceState,
        checkpointPersistenceState: outcome.checkpointPersistenceState,
        pendingConfirmation: outcome.pendingConfirmation,
        victoryInfo: {
          skippedDebug: false,
          persistenceState: outcome.persistenceState,
          checkpointCleanupState: outcome.checkpointCleanupState,
          pendingConfirmation: outcome.pendingConfirmation,
          cleanupWarning: outcome.cleanupWarning,
          earnedScrap: outcome.earnedScrap,
          overcontrolRunTotalNodes: outcome.totalNodes,
          newlyUnlockedWorkshop: false,
          newlyUnlockedAct1Trial: false,
          newlyUnlockedStage: null,
          newlyUnlockedSquad: null,
          newlyUnlockedEndgame: false,
          newlyUnlockedAchievements: outcome.newlyUnlockedAchievements,
          warning: outcome.warning,
        },
        warning: outcome.warning ?? outcome.cleanupWarning,
      };
    }

    // 幕间推进使用 CAS 写入断点，防止旧标签页覆盖新标签页已推进的节点（R3-P0-02）
    const cas = tx.saveRun(
      nextRun,
      tx.expectedAfterRead(activeRun, params.expectedStoredRun === undefined ? activeRun : params.expectedStoredRun),
    );
    if (cas.conflict) {
      return {
        nextSave: latestDiskSave,
        nextActiveRun: availableRun(tx),
        nextDebugRunPreview: debugRunPreview,
        openIntermission: false,
        finishedRunKind: null,
        staleConflict: true,
        runPersistenceState: tx.checkpointState(availableRun(tx)), checkpointPersistenceState: tx.checkpointState(availableRun(tx)),
        victoryInfo: null,
        warning: cas.warning ?? '另一页面已推进此连闯断点，已拦截旧节点覆盖并同步最新进度。',
      };
    }
    const updatedSave = recordOvercontrolRunBestNodes(tx.confirmedSave ?? latestDiskSave, nextRun);
    const saveMetaOk = tx.runError ? null : tx.commit(updatedSave);
    return {
      nextSave: saveMetaOk ?? tx.retain(updatedSave),
      nextActiveRun: cas.activeRun,
      nextDebugRunPreview: debugRunPreview,
      openIntermission: true,
      finishedRunKind: null,
      runPersistenceState: cas.persisted ? 'persisted' : cas.unverified ? 'unverified' : 'session_only',
      checkpointPersistenceState: cas.persisted ? 'persisted' : cas.unverified ? 'unverified' : 'session_only',
      victoryInfo: null,
      warning: !cas.persisted
        ? cas.warning
        : !saveMetaOk
          ? '断点已保存，但主档历史最远节点更新受限。'
          : null,
    };
  }

  // 2) 正式三幕九关战役 / Patch 进阶 / 每日异常按模式严格分流结算（R3-P1-02：严禁回填缺省指定补丁！）
  const runId = snap.runId || fallbackRunId;
  const dailyChallenge =
    snap.runMode === 'daily_breach' && activeDaily
      ? {
          challengeId: snap.challengeId ?? '',
          dateUtc: activeDaily.dateUtc,
          seed: snap.runSeed,
          initialTargetedPatches: [...(snap.initialTargetedPatches ?? [])],
          rulesetVersion: snap.rulesetVersion,
          contentVersion: snap.contentVersion,
        }
      : null;

  const isInheritedCampaign = Boolean(snap.campaignInherited && snap.runMode === 'campaign' && !isTainted);
  const outcome = tx.settleCampaign({
    runId,
    mode: snap.runMode,
    stageId: snap.stageId,
    squadId: snap.startingSquadId,
    rank: snap.rank,
    score: snap.score,
    elapsedSec: snap.elapsed,
    kills: snap.kills,
    ascensionLevel: snap.ascensionLevel,
    combatIntensity: snap.combatIntensity,
    debugTainted: isTainted,
    dailyChallenge,
    earnedAchievements: earnedAch,
    campaignProgressionRun: isInheritedCampaign,
    victorySnapshot: isInheritedCampaign ? snap : null,
  });
  return {
    nextSave: tx.confirmedSave ?? outcome.next,
    nextActiveRun: activeRun,
    nextDebugRunPreview: debugRunPreview,
    openIntermission: false,
    finishedRunKind: null,
    staleConflict: outcome.staleCampaign,
    victoryInfo: {
      skippedDebug: outcome.skippedDebug,
      persistenceState: outcome.persistenceState,
      checkpointCleanupState: 'not_applicable',
      earnedScrap: outcome.earnedScrap,
      newlyUnlockedWorkshop: outcome.newlyUnlockedWorkshop,
      newlyUnlockedAct1Trial: outcome.newlyUnlockedAct1Trial,
      newlyUnlockedStage: outcome.newlyUnlockedStage,
      newlyUnlockedSquad: outcome.newlyUnlockedSquad,
      newlyUnlockedEndgame: outcome.newlyUnlockedEndgame,
      newlyUnlockedAchievements: outcome.newlyUnlockedAchievements,
      campaignProgressAdvanced: outcome.campaignProgressAdvanced,
      warning: outcome.warning,
    },
    warning: outcome.warning,
  };
}

/** 正式页面 onRunDefeat 统一结算核心：使用与胜利互斥的整轮终局事务 + 跨页 CAS 保护 + 主档失败不删断点（R3-P0-01 / R3-P0-02 / R3-P1-03） */
export function settleRunDefeatSession(params: DefeatParams) {
  const lockedParams: DefeatParams = { ...params, snap: lockSettlementSnapshot(params.snap) };
  const { snap, debugRunPreview } = lockedParams;
  if (snap.runMode === 'overcontrol_run' && debugRunPreview && lockedParams.isTainted) {
    const matched = snap.status === 'defeat' && matchesDebugPreviewNode(debugRunPreview, snap);
    const outcome: DefeatOutcome = {
      nextSave: lockedParams.save,
      nextActiveRun: lockedParams.activeRun,
      nextDebugRunPreview: matched ? null : debugRunPreview,
      closeIntermission: matched,
      finishedRunKind: !matched ? null : debugRunPreview.trialActOnly === 'act1' ? 'trial_act1' : 'full_6',
      earnedScrap: 0,
      ignoredStaleRun: !matched,
      rewardPersistenceState: 'skipped',
      checkpointCleanupState: 'not_applicable',
      warning: matched ? null : '已忽略与当前预览节点不匹配的战败快照。',
      cleanupWarning: null,
    };
    return Promise.resolve({ ...outcome, ...previewProgress(lockedParams) });
  }
  return withStorageTransaction(lockedParams.save, lockedParams.io, (tx) => {
    const request = bindDeployment(lockedParams);
    const outcome = settlementProgress(tx, request, settleDefeat(tx, request));
    const persistenceState = outcome.rewardPersistenceState;
    return { ...outcome, persisted: persistenceState === 'persisted', persistenceState };
  });
}

type DefeatParams = {
  save: CampaignSaveV2;
  activeRun: OvercontrolRunState | null;
  expectedStoredRun?: OvercontrolRunState | null;
  deployedContext?: DeployedRunContext | null;
  deployedMode?: CampaignRunConfig['mode'] | null;
  debugRunPreview: OvercontrolRunState | null;
  snap: M1Snapshot;
  isTainted: boolean;
  fallbackRunId: string;
  io?: RunSessionIo;
};

type DefeatOutcome = {
  nextSave: CampaignSaveV2;
  nextActiveRun: OvercontrolRunState | null;
  nextDebugRunPreview: OvercontrolRunState | null;
  closeIntermission: boolean;
  finishedRunKind: FinishedRunKind;
  earnedScrap: number;
  ignoredStaleRun: boolean;
  staleConflict?: boolean;
  rewardPersistenceState: PersistenceState;
  checkpointCleanupState: CheckpointCleanupState;
  runPersistenceState?: CheckpointPersistenceState;
  checkpointPersistenceState?: CheckpointPersistenceState;
  pendingConfirmation?: boolean;
  warning: string | null;
  cleanupWarning: string | null;
};

function settleDefeat(tx: StorageTransactionContext, params: DefeatParams): DefeatOutcome {
  const { activeRun, debugRunPreview, snap, isTainted, fallbackRunId } = params;
  const latestDiskSave = tx.save;

  if (!isTainted && hasModeMismatch(params)) {
    const isRunDeploy = expectedDeployedMode(params) === 'overcontrol_run';
    return {
      nextSave: latestDiskSave,
      nextActiveRun: isRunDeploy ? availableRun(tx) : activeRun,
      nextDebugRunPreview: debugRunPreview,
      closeIntermission: false,
      finishedRunKind: null,
      earnedScrap: 0,
      ignoredStaleRun: true,
      staleConflict: true,
      rewardPersistenceState: 'skipped',
      checkpointCleanupState: 'not_applicable',
      warning: '检测到与出击模式不匹配的战败快照，已拒绝结算并保护当前进度。',
      cleanupWarning: null,
    };
  }

  if (snap.runMode === 'overcontrol_run' && !isTainted) {
    if (!matchesDeployment(params, 'defeat')) {
      return {
        nextSave: latestDiskSave,
        nextActiveRun: availableRun(tx),
        nextDebugRunPreview: debugRunPreview,
        closeIntermission: false,
        finishedRunKind: null,
        earnedScrap: 0,
        ignoredStaleRun: true, staleConflict: true,
        rewardPersistenceState: 'skipped',
        checkpointCleanupState: 'not_applicable',
        warning: '检测到过期或非当前节点的连闯战败快照，已忽略并保护现有断点。',
        cleanupWarning: null,
      };
    }

    const terminal = settleOvercontrolTerminal(
      tx,
      activeRun!,
      {
        outcome: 'defeat',
        progress: snap.progress,
        kills: snap.kills,
        debugTainted: isTainted,
        expectedCheckpoint: params.expectedStoredRun === undefined ? activeRun! : params.expectedStoredRun,
        activeCheckpoint: activeRun!,
      },
    );

    if (terminal.staleConflict) {
      return {
        nextSave: terminal.next,
        nextActiveRun: availableRun(tx),
        nextDebugRunPreview: debugRunPreview,
        closeIntermission: false,
        finishedRunKind: null,
        earnedScrap: 0,
        ignoredStaleRun: true, staleConflict: true,
        rewardPersistenceState: 'skipped',
        checkpointCleanupState: 'not_applicable',
        runPersistenceState: tx.checkpointState(availableRun(tx)), checkpointPersistenceState: tx.checkpointState(availableRun(tx)),
        warning: terminal.warning,
        cleanupWarning: null,
      };
    }

    const shouldDropActive = terminal.rewardPersisted || terminal.duplicateRunIgnored;
    return {
      nextSave: terminal.next,
      nextActiveRun: shouldDropActive ? null : activeRun,
      nextDebugRunPreview: debugRunPreview,
      closeIntermission: shouldDropActive,
      finishedRunKind: activeRun!.trialActOnly === 'act1' ? 'trial_act1' : 'full_6',
      earnedScrap: terminal.earnedScrap,
      ignoredStaleRun: false,
      rewardPersistenceState: terminal.persistenceState,
      checkpointCleanupState: terminal.checkpointCleanupState,
      runPersistenceState: terminal.checkpointPersistenceState,
        checkpointPersistenceState: terminal.checkpointPersistenceState,
        pendingConfirmation: terminal.pendingConfirmation,
      warning: terminal.warning,
      cleanupWarning: terminal.cleanupWarning,
    };
  }

  const defeatOut = tx.settleCampaign({
    runId: snap.runId || fallbackRunId,
    progress: snap.progress,
    kills: snap.kills,
    mode: snap.runMode,
    combatIntensity: snap.combatIntensity,
    debugTainted: isTainted,
  });
  return {
    nextSave: tx.confirmedSave ?? defeatOut.next,
    nextActiveRun: activeRun,
    nextDebugRunPreview: debugRunPreview,
    closeIntermission: false,
    finishedRunKind: null,
    earnedScrap: defeatOut.earnedScrap,
    ignoredStaleRun: false,
    rewardPersistenceState: defeatOut.persistenceState,
    checkpointCleanupState: 'not_applicable',
    warning: defeatOut.warning,
    cleanupWarning: null,
  };
}
