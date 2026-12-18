import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STAGES, WORKSHOP_UPGRADE_CONFIGS, createDefaultRunConfig, type ActCarryOverSupply } from '../../content/campaign';
import { createFreshCampaignProgression } from '../../campaign/progression';
import { toCampaignCarryOverConfig } from '../../campaign/checkpoint';
import { M1CoreSimulation } from '../../engine/m1Prototype';
import { createOvercontrolRun } from '../../engine/run/overcontrolRun';
import { restoreAuthorizedOvercontrolRun } from '../../v2/runSessionController';
import { createDailyBreachDefinition } from '../../campaign/dailyChallenge';
import {
  applyStageClearPersistence,
  applyCampaignAction,
  createMemoryStorageLockProvider, setStorageLockProvider,
  readCampaignSaveV2Status,
  readActiveOvercontrolRunStatus,
  persistCampaignSaveV2,
  RUN_STORAGE_KEY_V2,
  STORAGE_KEY_V2,
  STORAGE_KEY,
  readAuthoritativeCampaignBase,
  loadCampaignSaveV2,
  applyOvercontrolRunVictoryPersistence,
  applyOvercontrolRunTerminalPersistence,
  isMatchingOvercontrolRunRevision,
  mergeCampaignSaveMonotonic,
  saveActiveOvercontrolRunCas,
  clearActiveOvercontrolRunCas,
  clearAllSaveData,
  DEBUG_RUN_STORAGE_KEY,
  canStartOvercontrolRun,
  canRestoreOvercontrolRun,
  getOvercontrolRunSettlementId,
  readCampaignSaveV2Raw,
  loadActiveOvercontrolRun,
  recordOvercontrolRunBestNodes,
  type OvercontrolRunSave,
  type StageClearPayload,
  type SettlementReceipts,
  withStorageTransaction,
  applyDefeatScrapPersistence,
  computeRunScrapReward,
  getActiveWorkshopLevels,
  isWorkshopUpgradeUnlocked,
  purchaseWorkshopUpgrade,
  setActCarryOver,
  toggleWorkshopUpgrade,
  createDefaultCampaignSaveV2,
  createDefaultSave,
  migrateV1ToV2,
  parseCampaignSaveV2,
  type CampaignSaveV2,
} from '../saveStore';

beforeEach(() => setStorageLockProvider(createMemoryStorageLockProvider()));
afterEach(() => setStorageLockProvider(null));

describe('G4 / G10 正式 v2.0 存档迁移、合法解锁链、幂等与 Debug 隔离', () => {
  it('V1 -> V2 无损幂等迁移：老玩家通关 1-3 开放 2-1 与阿驰，但不伪造历史评级或赠送凌工', () => {
    const v1 = {
      ...createDefaultSave(),
      liberatedDomains: ['domain-01-logistics' as const],
      unlockedSquads: ['engineers' as const, 'couriers' as const],
      selectedSquadId: 'couriers' as const,
      totalRuns: 7,
      bestKills: 142,
    };
    const v2a = migrateV1ToV2(v1);
    const v2b = parseCampaignSaveV2(v2a);

    expect(v2a.version).toBe(2);
    expect(v2a.completedStages).toEqual(['1-1', '1-2', '1-3']);
    expect(v2a.unlockedStages).toEqual(['1-1', '1-2', '1-3', '2-1']);
    expect(v2a.unlockedSquads).toEqual(['engineers', 'couriers']);
    expect(v2a.unlockedSquads).not.toContain('electricians');
    expect(v2a.selectedSquadId).toBe('couriers');
    expect(v2a.selectedStageId).toBe('2-1');
    expect(v2a.stageRecords['1-3']?.cleared).toBe(true);
    expect(v2a.stageRecords['1-3']?.bestRank).toBeNull();
    expect(v2a.stageRecords['1-3']?.legacyMigrated).toBe(true);
    expect(v2a.campaignFlags.endgameModesUnlocked).toBe(false);
    expect(v2a.campaignFlags).toMatchObject({ workshopUnlocked: true, act1TrialUnlocked: true });
    expect(v2a.offlineScrap).toBe(0);
    expect(v2a.campaignFlags.storyIntroSeen).toBe(false);
    expect(v2a.totalRuns).toBe(7);
    expect(v2a.bestKills).toBe(142);
    // 幂等二次解析完全一致
    expect(v2b).toEqual(v2a);
    // storyIntroSeen 置为 true 后可稳定持久化解析
    const seen = parseCampaignSaveV2({
      ...v2a,
      campaignFlags: { ...v2a.campaignFlags, storyIntroSeen: true },
    });
    expect(seen.campaignFlags.storyIntroSeen).toBe(true);
  });

  it('严格合法推进链：1-1 -> 3-3 逐关解锁小队、补丁系统与终局模式，runId 幂等、评级单调不降级', () => {
    let save: CampaignSaveV2 = createDefaultCampaignSaveV2();
    const noopWriter = () => true;

    const stages = ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'] as const;
    for (const id of stages) {
      const out = applyStageClearPersistence(
        save,
        {
          runId: `run-${id}-first`,
          stageId: id,
          rank: id === '1-3' ? 'S' : 'A',
          score: 5000,
          elapsedSec: 118.4,
          kills: 80,
          ascensionLevel: 0,
          debugTainted: false,
        },
        noopWriter,
      );
      expect(out.persisted).toBe(true);
      expect(out.newlyUnlockedWorkshop).toBe(id === '1-1');
      expect(out.newlyUnlockedAct1Trial).toBe(id === '1-3');
      expect(out.earnedScrap).toBeGreaterThanOrEqual(45);
      expect(out.next.offlineScrap).toBe(save.offlineScrap + out.earnedScrap);
      expect(out.skippedDebug).toBe(false);
      save = out.next;
    }

    expect(save.completedStages).toHaveLength(9);
    expect(save.unlockedSquads).toEqual(['engineers', 'couriers', 'electricians']);
    expect(save.campaignFlags.patchSystemUnlocked).toBe(true);
    expect(save.campaignFlags.endgameModesUnlocked).toBe(true);
    expect(save.campaignFlags.highestAscensionUnlocked).toBeGreaterThanOrEqual(1);
    expect(save.totalRuns).toBe(9);

    // 同一 runId 重复结算必须幂等忽略，不重复累加 totalRuns
    const dup = applyStageClearPersistence(
      save,
      {
        runId: 'run-1-3-first',
        stageId: '1-3',
        rank: 'B',
        score: 2000,
        elapsedSec: 150,
        kills: 20,
        ascensionLevel: 0,
        debugTainted: false,
      },
      noopWriter,
    );
    expect(dup.duplicateRunIgnored).toBe(true);
    expect(dup.earnedScrap).toBe(0);
    expect(dup.next).toBe(save);
    expect(dup.next.totalRuns).toBe(9);

    // 新 runId 低评级 B 不得覆盖历史 S 评级，更高分数和更短用时则更新
    const lowerRank = applyStageClearPersistence(
      save,
      {
        runId: 'run-1-3-second',
        stageId: '1-3',
        rank: 'B',
        score: 6400,
        elapsedSec: 102.5,
        kills: 95,
        ascensionLevel: 0,
        debugTainted: false,
      },
      noopWriter,
    );
    expect(lowerRank.next.stageRecords['1-3']?.bestRank).toBe('S');
    expect(lowerRank.next.stageRecords['1-3']?.bestScore).toBe(6400);
    expect(lowerRank.next.stageRecords['1-3']?.bestTimeSec).toBe(102.5);
  });

  it('Debug 污染局绝不污染正式解锁、统计或每日异常成绩', () => {
    const initial = createDefaultCampaignSaveV2();
    const daily = createDailyBreachDefinition('2026-12-16');
    const out = applyStageClearPersistence(
      initial,
      {
        runId: 'debug-run-3-3',
        stageId: '3-3',
        rank: 'S',
        score: 99999,
        elapsedSec: 50,
        kills: 500,
        ascensionLevel: daily.ascensionLevel,
        squadId: daily.squadId,
        debugTainted: true,
        dailyChallenge: {
          challengeId: daily.challengeId,
          dateUtc: daily.dateUtc,
          seed: daily.seed,
          initialTargetedPatches: [daily.targetedPatchId],
          rulesetVersion: daily.runConfig.rulesetVersion,
          contentVersion: daily.runConfig.contentVersion,
        },
      },
      () => true,
    );
    expect(out.skippedDebug).toBe(true);
    expect(out.next).toEqual(initial);
    expect(out.next.completedStages).toHaveLength(0);
    expect(out.next.campaignFlags.endgameModesUnlocked).toBe(false);
    expect(out.next.dailyRecords).toHaveLength(0);
  });

  it('每日异常（Daily Breach）按 UTC 日期 + 规则版本严格确定性生成', () => {
    const a1 = createDailyBreachDefinition('2026-12-15');
    const a2 = createDailyBreachDefinition('2026-12-15');
    const b = createDailyBreachDefinition('2026-12-16');
    expect(a1).toEqual(a2);
    expect(a1.challengeId).toContain('2.0.0');
    expect(a1.challengeId).not.toBe(b.challengeId);
    expect(a1.seed).not.toBe(b.seed);
  });

  it('P0-01/P0-02/P0-03/P1-07 跨模式隔离、禁止跳关污染与存储失败显式降级', () => {
    // 1) 跳关写入 ['3-3'] 被严格拦截（parseCampaignSaveV2 + applyStageClearPersistence 双保险）
    const tampered = parseCampaignSaveV2({
      version: 2,
      completedStages: ['3-3'],
      campaignFlags: { endgameModesUnlocked: true, patchSystemUnlocked: true, highestAscensionUnlocked: 5 },
    });
    expect(tampered.completedStages).toEqual([]);
    expect(tampered.unlockedStages).toEqual(['1-1']);
    expect(tampered.campaignFlags.endgameModesUnlocked).toBe(false);

    const fresh = createDefaultCampaignSaveV2();
    const skipAttempt = applyStageClearPersistence(
      fresh,
      {
        runId: 'jump-3-3',
        stageId: '3-3',
        mode: 'campaign',
        rank: 'S',
        score: 9999,
        elapsedSec: 120,
        kills: 80,
        ascensionLevel: 0,
        debugTainted: false,
      },
      () => true,
    );
    expect(skipAttempt.rejectedInvalid).toBe(true);
    expect(skipAttempt.next.completedStages).toEqual([]);

    // 2) 合法全通关后：每日异常 & 进阶模式严格隔离，绝不污染标准战役 bestScore 或误抬进阶等级
    let full = createDefaultCampaignSaveV2();
    for (const id of ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'] as const) {
      full = applyStageClearPersistence(
        full,
        {
          runId: `clear-${id}`,
          stageId: id,
          mode: 'campaign',
          rank: 'A',
          score: 8000,
          elapsedSec: 120,
          kills: 60,
          ascensionLevel: 0,
          debugTainted: false,
        },
        () => true,
      ).next;
    }

    const dailyDef = createDailyBreachDefinition('2026-12-16');
    const dailyOut = applyStageClearPersistence(
      full,
      {
        runId: 'daily-run-1',
        stageId: dailyDef.stageId,
        squadId: dailyDef.squadId,
        mode: 'daily_breach',
        rank: 'S',
        score: 99999,
        elapsedSec: 95,
        kills: 150,
        ascensionLevel: dailyDef.ascensionLevel,
        debugTainted: false,
        dailyChallenge: {
          challengeId: dailyDef.challengeId,
          dateUtc: dailyDef.dateUtc,
          seed: dailyDef.seed,
          initialTargetedPatches: [dailyDef.targetedPatchId],
          rulesetVersion: dailyDef.runConfig.rulesetVersion,
          contentVersion: dailyDef.runConfig.contentVersion,
        },
      },
      () => true,
    );
    expect(dailyOut.next.stageRecords[dailyDef.stageId]?.bestScore).toBe(8000);
    expect(dailyOut.next.campaignFlags.highestAscensionUnlocked).toBe(1);
    expect(dailyOut.next.dailyRecords).toHaveLength(1);
    expect(dailyOut.next.offlineScrap).toBe(full.offlineScrap + dailyOut.earnedScrap);
    expect(dailyOut.next.dailyRecords[0]?.bestScore).toBe(99999);

    // 3) 进阶模式只写 ascensionRecords，绝不覆盖标准战役 bestScore
    const ascOut = applyStageClearPersistence(
      dailyOut.next,
      {
        runId: 'asc-run-1',
        stageId: '3-3',
        mode: 'advanced_patch',
        rank: 'S',
        score: 88888,
        elapsedSec: 110,
        kills: 120,
        ascensionLevel: 1,
        debugTainted: false,
      },
      () => true,
    );
    expect(ascOut.next.stageRecords['3-3']?.bestScore).toBe(8000);
    expect(ascOut.next.ascensionRecords?.['3-3']?.bestScore).toBe(88888);
    expect(ascOut.next.offlineScrap).toBe(dailyOut.next.offlineScrap + ascOut.earnedScrap);
    expect(ascOut.next.campaignFlags.highestAscensionUnlocked).toBe(2);

    // 4) 连闯快照绝不允许跌落到标准战役结算
    const runFallback = applyStageClearPersistence(
      ascOut.next,
      {
        runId: 'run-leak',
        stageId: '1-1',
        mode: 'overcontrol_run',
        rank: 'S',
        score: 50000,
        elapsedSec: 90,
        kills: 90,
        ascensionLevel: 0,
        debugTainted: false,
      },
      () => true,
    );
    expect(runFallback.rejectedInvalid).toBe(true);

    // 5) 存储写入失败显式回报 session_only
    const failedWrite = applyStageClearPersistence(
      fresh,
      {
        runId: 'storage-fail-1-1',
        stageId: '1-1',
        mode: 'campaign',
        rank: 'A',
        score: 5000,
        elapsedSec: 100,
        kills: 50,
        ascensionLevel: 0,
        debugTainted: false,
      },
      () => false,
    );
    expect(failedWrite.persisted).toBe(false);
    expect(failedWrite.persistenceState).toBe('session_only');
    expect(failedWrite.warning).toBeTruthy();
  });
});

describe('404 离线车间与突击补给', () => {
  const defeat = { runId: 'loss', mode: 'campaign', progress: 0.5, kills: 50 } as const;

  it('老 V2 从通关顺序恢复权限，忽略伪造的解锁、改装与负余额', () => {
    const legacy = parseCampaignSaveV2({ version: 2, completedStages: ['1-1', '1-2', '1-3'] });
    expect(legacy).toMatchObject({
      offlineScrap: 0,
      workshopLevels: {},
      workshopDisabledIds: [],
      actCarryOver: {},
      campaignFlags: { workshopUnlocked: true, act1TrialUnlocked: true, endgameModesUnlocked: false },
    });
    const sanitized = parseCampaignSaveV2({
      version: 2,
      completedStages: ['1-1', '1-3'],
      offlineScrap: -42,
      campaignFlags: { act1TrialUnlocked: true },
      workshopLevels: { ws_squad_reserve: 8, ws_gate_torque: 1.5, ws_sonic_tuner: 2, fake: 4 },
      workshopDisabledIds: ['fake', 'ws_squad_reserve', 'ws_squad_reserve'],
    });
    expect(sanitized.campaignFlags.act1TrialUnlocked).toBe(false);
    expect(sanitized.offlineScrap).toBe(0);
    expect(sanitized.workshopLevels).toEqual({ ws_squad_reserve: 3 });
    expect(sanitized.workshopDisabledIds).toEqual(['ws_squad_reserve']);
  });

  it.each(WORKSHOP_UPGRADE_CONFIGS)('$name 按里程碑解锁、逐级扣费，停用保留等级', (def) => {
    const index = STAGES.findIndex((s) => s.id === def.unlockedAfterStage);
    const prior = parseCampaignSaveV2({
      version: 2,
      completedStages: STAGES.slice(0, index).map((s) => s.id),
      offlineScrap: 1000,
    });
    expect(isWorkshopUpgradeUnlocked(prior, def.id)).toBe(false);
    expect(purchaseWorkshopUpgrade(prior, def.id)).toMatchObject({ ok: false, next: prior });
    expect(getActiveWorkshopLevels({ ...prior, workshopLevels: { [def.id]: 1 } })).toEqual({});
    let save = parseCampaignSaveV2({ ...prior, completedStages: [...prior.completedStages, def.unlockedAfterStage] });
    expect(isWorkshopUpgradeUnlocked(save, def.id)).toBe(true);
    expect(def.levelDescs).toHaveLength(def.maxLevel);
    expect(def.costs).toHaveLength(def.maxLevel);
    for (const [i, cost] of def.costs.entries()) {
      const short = { ...save, offlineScrap: cost - 1 };
      expect(purchaseWorkshopUpgrade(short, def.id)).toMatchObject({ ok: false, next: short });
      const balance = save.offlineScrap;
      const bought = purchaseWorkshopUpgrade(save, def.id);
      expect(bought.ok).toBe(true);
      expect(bought.next.offlineScrap).toBe(balance - cost);
      expect(getActiveWorkshopLevels(bought.next)).toEqual({ [def.id]: i + 1 });
      save = bought.next;
    }
    expect(purchaseWorkshopUpgrade(save, def.id)).toMatchObject({ ok: false, next: save });
    const disabled = parseCampaignSaveV2(toggleWorkshopUpgrade(save, def.id));
    expect(getActiveWorkshopLevels(disabled)).toEqual({});
    expect(toggleWorkshopUpgrade(disabled, def.id)).toEqual(save);
  });

  it('评级、进度与击杀分别影响零件，胜败有保底和上限', () => {
    const reward = (victory: boolean, progress: number, kills: number, rank?: 'S' | 'A' | 'B') =>
      computeRunScrapReward({ mode: 'campaign', victory, rank, progress, kills });
    expect(reward(false, 0, 0)).toBe(12);
    expect(reward(false, 1, 0)).toBeGreaterThan(reward(false, 0.5, 0));
    expect(reward(false, 1, 999)).toBe(32);
    expect(reward(true, 1, 0, 'B')).toBe(45);
    expect(reward(true, 1, 50, 'A')).toBeGreaterThan(reward(true, 1, 50, 'B'));
    expect(reward(true, 1, 50, 'S')).toBeGreaterThan(reward(true, 1, 50, 'A'));
    expect(reward(true, 1, 999, 'S')).toBe(95);
    for (const victory of [true, false])
      expect(computeRunScrapReward({ ...defeat, victory, debugTainted: true })).toBe(0);
  });

  it('战败写入一次，Debug 跳过，胜败共用对局标识，存储失败保留会话余额', () => {
    const initial = createDefaultCampaignSaveV2();
    const writer = vi.fn(() => true);
    expect(applyDefeatScrapPersistence(initial, { ...defeat, debugTainted: true }, writer)).toMatchObject({
      next: initial,
      persistenceState: 'skipped',
      earnedScrap: 0,
    });
    const out = applyDefeatScrapPersistence(initial, defeat, writer);
    expect(out.persisted).toBe(true);
    expect(out.earnedScrap).toBeGreaterThan(12);
    expect(out.next.offlineScrap).toBe(out.earnedScrap);
    expect(out.next.completedStages).toEqual([]);
    const restored = parseCampaignSaveV2(out.next);
    expect(applyDefeatScrapPersistence(restored, defeat, writer).earnedScrap).toBe(0);
    expect(
      applyStageClearPersistence(
        restored,
        {
          ...defeat,
          stageId: '1-1',
          rank: 'S',
          elapsedSec: 110,
          score: 10000,
          ascensionLevel: 0,
          debugTainted: false,
        },
        writer,
      ),
    ).toMatchObject({ duplicateRunIgnored: true, earnedScrap: 0, newlyUnlockedWorkshop: false });
    expect(writer).toHaveBeenCalledTimes(1);
    const failed = applyDefeatScrapPersistence(restored, { ...defeat, runId: 'next' }, () => false);
    expect(failed.persistenceState).toBe('session_only');
    expect(failed.warning).toBeTruthy();
    expect(failed.next.offlineScrap).toBe(2 * out.earnedScrap);
  });

  it('按幕保存、替换、清除补给，读取时排除越级、错幕、非法遗物与过量增援', () => {
    const save = parseCampaignSaveV2({ version: 2, completedStages: ['1-1', '1-2'] });
    const supply: ActCarryOverSupply = {
      kind: 'relic',
      actId: 'act1',
      fromStageId: '1-1',
      relicId: 'wrench_14',
      title: '扳手',
      desc: '翻门加速',
      badgeText: '扳手',
    };
    expect(setActCarryOver(save, 'act2', supply)).toBe(save);
    const next = setActCarryOver(save, 'act1', supply);
    expect(parseCampaignSaveV2(next).actCarryOver).toEqual({ act1: supply });
    const weapon = setActCarryOver(next, 'act1', {
      ...supply,
      fromStageId: '1-2',
      kind: 'weapon',
      weaponId: 'breach_shotgun',
    });
    expect(weapon.actCarryOver.act1?.weaponId).toBe('breach_shotgun');
    expect(weapon.actCarryOver.act1?.relicId).toBeUndefined();
    expect(setActCarryOver(weapon, 'act1', null).actCarryOver).toEqual({});
    for (const invalid of [
      { fromStageId: '1-3' },
      { actId: 'act2' },
      { relicId: 'fake' },
      { kind: 'veterans', bonusTroops: 99 },
    ])
      expect(parseCampaignSaveV2({ ...save, actCarryOver: { act1: { ...supply, ...invalid } } }).actCarryOver).toEqual(
        {},
      );
  });
});

describe('每日题目与连闯结算', () => {
  const unlocked = (count: number) => parseCampaignSaveV2({ completedStages: STAGES.slice(0, count).map((s) => s.id) });
  const firstAct = unlocked(3);
  const full = unlocked(9);
  const victory = (trial?: 'act1'): OvercontrolRunSave => ({
    ...createOvercontrolRun(700000, 'engineers', 0, undefined, trial),
    phase: 'victory',
    currentNodeIndex: trial ? 1 : 5,
    selectedRouteStageId: trial ? '1-3' : '3-3',
    routeChoices: [],
    completedNodes: trial ? ['1-1', '1-3'] : ['1-1', '1-3', '2-1', '2-3', '3-1', '3-3'],
  });
  const trial = victory('act1');
  const params = { rank: 'A', kills: 150, earnedAchievements: ['relay', 'relay'] } as const;

  it('拒绝每日异常替换小队、缺省小队或篡改任意身份字段，且拒绝未解锁档案', () => {
    const d = createDailyBreachDefinition('2026-12-16');
    expect(d).toMatchObject({ seed: 963115, squadId: 'engineers', stageId: '3-3' });
    const dc: NonNullable<StageClearPayload['dailyChallenge']> = {
      dateUtc: d.dateUtc,
      challengeId: d.challengeId,
      seed: d.seed,
      initialTargetedPatches: [d.targetedPatchId],
      rulesetVersion: d.runConfig.rulesetVersion,
      contentVersion: d.runConfig.contentVersion,
    };
    const payload: StageClearPayload = {
      ...params,
      runId: 'daily-16',
      mode: 'daily_breach',
      stageId: d.stageId,
      squadId: d.squadId,
      ascensionLevel: d.ascensionLevel,
      score: 7747,
      elapsedSec: 116,
      debugTainted: false,
      dailyChallenge: dc,
    };
    const writer = vi.fn(() => true);
    const invalid: Partial<StageClearPayload>[] = [
      { squadId: 'couriers' },
      { squadId: undefined },
      { stageId: '3-1' },
      { ascensionLevel: 0 },
      { dailyChallenge: null },
      { dailyChallenge: { ...dc, initialTargetedPatches: [] } },
      { dailyChallenge: { ...dc, initialTargetedPatches: [d.targetedPatchId, d.targetedPatchId] } },
      { dailyChallenge: { ...dc, initialTargetedPatches: [d.targetedPatchId, 'patch_gate_armor_lock'] } },
      { dailyChallenge: { ...dc, dateUtc: '2026-02-30' } },
      { dailyChallenge: { ...dc, challengeId: 'unrelated' } },
      { dailyChallenge: { ...dc, seed: 999999 } },
      {
        dailyChallenge: {
          ...dc,
          initialTargetedPatches: ['patch_gate_armor_lock'],
        },
      },
      { dailyChallenge: { ...dc, rulesetVersion: 'old' } },
      { dailyChallenge: { ...dc, contentVersion: 'old' } },
    ];
    // 模拟跨版本调用方传入缺字段的对象，覆盖静态类型无法保证的运行时边界。
    for (const key of Object.keys(dc)) {
      const incomplete = { ...dc };
      Reflect.deleteProperty(incomplete, key);
      invalid.push({ dailyChallenge: incomplete });
    }
    for (const key of ['stageId', 'ascensionLevel']) {
      const incomplete = { ...payload };
      Reflect.deleteProperty(incomplete, key);
      expect(applyStageClearPersistence(full, incomplete, writer).rejectedInvalid).toBe(true);
    }
    for (const diff of invalid) {
      const result = applyStageClearPersistence(full, { ...payload, ...diff }, writer);
      expect(result).toMatchObject({ rejectedInvalid: true, earnedScrap: 0, persisted: false });
      expect(result.next).toBe(full);
      expect(result.next.dailyRecords).toHaveLength(0);
    }
    expect(applyStageClearPersistence(firstAct, payload, writer).rejectedInvalid).toBe(true);
    expect(writer).not.toHaveBeenCalled();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-17T00:00:05Z'));
      expect(createDailyBreachDefinition().challengeId).not.toBe(d.challengeId);
      const saved = applyStageClearPersistence(full, payload, writer);
      expect(saved.persisted).toBe(true);
      expect(saved.next.dailyRecords[0]).toMatchObject({ challengeId: d.challengeId, dateUtc: d.dateUtc });
    } finally {
      vi.useRealTimers();
    }
  });

  it('试炼权限与完整连闯分离，旧档补齐计数，非法计数归一化', () => {
    expect(firstAct.campaignFlags).toMatchObject({ act1TrialBestNodes: 0, act1TrialClears: 0 });
    expect(
      parseCampaignSaveV2({ campaignFlags: { act1TrialBestNodes: 1.8, act1TrialClears: -2 } }).campaignFlags,
    ).toMatchObject({ act1TrialBestNodes: 1, act1TrialClears: 0 });
    expect(canStartOvercontrolRun(unlocked(0), trial).allowed).toBe(false);
    expect(canStartOvercontrolRun(firstAct, trial).allowed).toBe(true);
    expect(canStartOvercontrolRun(firstAct).allowed).toBe(false);
    expect(canStartOvercontrolRun(full).allowed).toBe(true);
    expect(canRestoreOvercontrolRun(firstAct, createOvercontrolRun(700000))).toMatchObject({
      allowed: false,
      alreadySettled: false,
    });
    expect(canRestoreOvercontrolRun(firstAct, { ...trial, totalNodes: 6 }).allowed).toBe(false);
    const progress = recordOvercontrolRunBestNodes(firstAct, {
      ...trial,
      phase: 'intermission',
      completedNodes: ['1-2'],
    });
    expect(progress.campaignFlags).toMatchObject({ act1TrialBestNodes: 1, overcontrolRunBestNodes: 0 });
    expect(recordOvercontrolRunBestNodes(progress, { ...trial, phase: 'defeat', completedNodes: [] })).toBe(progress);
  });

  it('未解锁、非胜利、空标识与调试战斗不写主档且不清断点', async () => {
    const io = { writer: vi.fn(() => true), clearRun: vi.fn(() => true) };
    for (const run of [victory(), { ...trial, phase: 'defeat' as const }, { ...trial, runId: '  ' }]) {
      expect((await applyOvercontrolRunVictoryPersistence(firstAct, run, params, io)).rejectedInvalid).toBe(true);
    }
    expect(
      (await applyOvercontrolRunVictoryPersistence(firstAct, trial, { ...params, debugTainted: true }, io)).rejectedInvalid,
    ).toBe(true);
    expect(io.writer).not.toHaveBeenCalled();
    expect(io.clearRun).not.toHaveBeenCalled();
  });

  it('写入失败、回读失败或读回旧档均保留可重试断点', async () => {
    const clearRun = vi.fn(() => true);
    for (const [written, read] of [
      [false, null],
      [true, null],
      [true, firstAct],
    ] as const) {
      const readBack = vi.fn(() => read).mockReturnValueOnce(firstAct).mockReturnValueOnce(firstAct);
      const result = await applyOvercontrolRunVictoryPersistence(firstAct, trial, params, {
        writer: () => written,
        loadRun: () => trial,
        readBack,
        clearRun,
      });
      expect(result).toMatchObject({
        rewardPersisted: false,
        persisted: false,
        clearedCheckpoint: false,
        persistenceState: 'session_only',
        checkpointCleanupState: 'retained_on_failure',
      });
      expect(result.next).toBe(firstAct);
      expect(result.warning).toBeTruthy();
      expect(readBack).toHaveBeenCalledTimes(written ? 3 : 2);
    }
    expect(clearRun).not.toHaveBeenCalled();
  });

  it.each([trial, victory()])('主档确认后才清理 $totalNodes 节点断点，刷新并重复结算 100 次只发奖一次', async (run) => {
    const trialMode = run.trialActOnly === 'act1';
    const id = getOvercontrolRunSettlementId(run.runId);
    expect(id).toBe('overcontrol-final:' + run.runId);
    let disk = trialMode ? firstAct : full;
    let checkpoint: OvercontrolRunSave | null = { ...run, phase: 'in_battle' };
    const steps: string[] = [];
    const io = {
      writer: (data: CampaignSaveV2) => {
        steps.push('write');
        disk = parseCampaignSaveV2(JSON.parse(JSON.stringify(data)));
        return true;
      },
      readBack: () => {
        steps.push('read');
        return disk;
      },
      loadRun: () => checkpoint,
      clearRun: () => {
        steps.push('clear');
        if (!trialMode) checkpoint = null;
        return !trialMode;
      },
    };
    const saved = await applyOvercontrolRunVictoryPersistence(disk, run, { ...params, expectedCheckpoint: checkpoint }, io);
    expect(steps).toEqual(['read', 'read', 'write', 'read', 'clear']);
    expect(saved).toMatchObject({
      persisted: true,
      clearedCheckpoint: !trialMode,
      rewardPersisted: true,
      persistenceState: 'persisted',
      checkpointCleanupState: trialMode ? 'pending_cleanup' : 'cleaned',
      earnedScrap: 80,
      newlyUnlockedAchievements: ['relay'],
      isTrial: trialMode,
      totalNodes: run.totalNodes,
    });
    expect(saved.warning).toBeNull();
    expect(saved.cleanupWarning).toBe(
      trialMode ? '奖励与记录已确认写入主档；旧断点清理受限，下次启动将自动安全清理且不会重复发奖。' : null,
    );
    expect(canRestoreOvercontrolRun(disk, run)).toMatchObject({ allowed: false, alreadySettled: true });
    for (let i = 0; i < 100; i++) {
      const duplicate = await applyOvercontrolRunVictoryPersistence(disk, run, { ...params, expectedCheckpoint: checkpoint }, io);
      expect(duplicate).toMatchObject({ duplicateRunIgnored: true, earnedScrap: 0, persistenceState: 'skipped' });
      expect(duplicate.next).toBe(disk);
    }
    expect(steps.slice(5)).toEqual(
      Array(100)
        .fill(trialMode ? ['read', 'clear'] : ['read'])
        .flat(),
    );
    expect(disk).toMatchObject({ settledRunIds: [id], offlineScrap: 80, totalRuns: 1, achievements: ['relay'] });
    expect(disk.campaignFlags).toMatchObject({
      act1TrialBestNodes: trialMode ? 2 : 0,
      act1TrialClears: trialMode ? 1 : 0,
      overcontrolRunBestNodes: trialMode ? 0 : 6,
      overcontrolRunClears: trialMode ? 0 : 1,
    });
  });

  it('跨页合并保留两边的解锁、最佳战绩和整轮结算记录，同一挑战逐项比较', () => {
    const left = {
      cleared: true,
      bestScore: 9000,
      bestRank: 'B',
      bestTimeSec: 92,
      highestAscensionCleared: 1,
    } as const;
    const right = { ...left, bestScore: 8000, bestRank: 'S', bestTimeSec: 90, highestAscensionCleared: 4 } as const;
    const d = { challengeId: 'd-16', dateUtc: '2026-12-16', stageId: '3-3' as const };
    const daily = ({ bestRank, bestScore, bestTimeSec }: typeof left | typeof right) => ({
      ...d,
      bestRank,
      bestScore,
      bestTimeSec,
    });
    const base: CampaignSaveV2 = {
      ...firstAct,
      achievements: ['a'],
      settledRunIds: ['a'],
      stageRecords: { '1-1': left },
      ascensionRecords: { '1-1': right },
      dailyRecords: [daily(left)],
      campaignFlags: { ...firstAct.campaignFlags, act1TrialClears: 3, act1TrialBestNodes: 2 },
      bestKills: 500,
      offlineScrap: 90,
      workshopLevels: { ws_gate_torque: 3 },
    };
    const disk: CampaignSaveV2 = {
      ...full,
      achievements: ['b'],
      settledRunIds: ['b'],
      stageRecords: { '1-1': right, '3-3': right },
      ascensionRecords: { '1-1': left },
      dailyRecords: [daily(right), { ...daily(right), challengeId: 'd-17', dateUtc: '2026-12-17' }],
      campaignFlags: {
        ...full.campaignFlags,
        overcontrolRunClears: 2,
        overcontrolRunBestNodes: 6,
        highestAscensionUnlocked: 5,
      },
      totalRuns: 15,
      offlineScrap: 95,
      workshopLevels: { ws_gate_torque: 1, ws_sonic_tuner: 2 },
    };
    const merged = mergeCampaignSaveMonotonic(base, disk);
    expect(merged).toMatchObject({
      completedStages: full.completedStages,
      unlockedStages: full.unlockedStages,
      unlockedSquads: full.unlockedSquads,
      achievements: ['a', 'b'],
      settledRunIds: ['a', 'b'],
      bestKills: 500,
      totalRuns: 15,
      offlineScrap: 95,
      workshopLevels: { ws_gate_torque: 1, ws_sonic_tuner: 2 },
      campaignFlags: {
        act1TrialClears: 3,
        act1TrialBestNodes: 2,
        overcontrolRunClears: 2,
        overcontrolRunBestNodes: 6,
        highestAscensionUnlocked: 5,
        endgameModesUnlocked: true,
      },
      stageRecords: { '1-1': { ...right, bestScore: 9000 }, '3-3': right },
      ascensionRecords: { '1-1': { ...right, bestScore: 9000 } },
      dailyRecords: [{ ...d, bestScore: 9000, bestRank: 'S', bestTimeSec: 90 }, { challengeId: 'd-17' }],
    });
    expect(mergeCampaignSaveMonotonic(merged, base)).toMatchObject({
      offlineScrap: base.offlineScrap, workshopLevels: base.workshopLevels,
      stageRecords: merged.stageRecords, dailyRecords: merged.dailyRecords,
    });
    expect(mergeCampaignSaveMonotonic(base, null)).toBe(base);
    expect(base.achievements).toEqual(['a']);
  });

  const battle: OvercontrolRunSave = { ...trial, phase: 'in_battle', revision: 3, completedNodes: ['1-1'] };
  const terminal = { ...trial, revision: 4 };
  const win = { ...params, outcome: 'victory', progress: 1, expectedCheckpoint: battle } as const;
  const loss = { ...params, outcome: 'defeat', progress: 0.5, expectedCheckpoint: battle } as const;

  it('断点按整轮、节点、阶段和修订号比较，仅允许显式替换未结算的活动断点', async () => {
    const battle = {
      ...trial,
      phase: 'in_battle' as const,
      revision: 3,
      completedNodes: ['1-1' as const],
      runGeneration: 1,
    };
    const legacy = { ...battle, revision: undefined };
    let main = firstAct;
    expect(isMatchingOvercontrolRunRevision(legacy, { ...battle, revision: 0 })).toBe(true);
    expect(isMatchingOvercontrolRunRevision(null, battle)).toBe(false);
    let stored: OvercontrolRunSave | null = null;
    const io = {
      loadRun: () => stored,
      readBackSave: () => main,
      persistSave: (next: CampaignSaveV2) => {
        main = next;
        return true;
      },
      saveRun: vi.fn((run: OvercontrolRunSave) => {
        stored = run;
        return true;
      }),
      clearRun: vi.fn(() => {
        stored = null;
        return true;
      }),
    };
    expect(await clearActiveOvercontrolRunCas(battle, io)).toEqual({ cleared: true, conflict: false, latestRun: null });
    expect(await saveActiveOvercontrolRunCas({ ...legacy, runGeneration: undefined }, null, io)).toMatchObject({
      ok: true,
      persisted: true,
      latestRun: legacy,
    });
    expect(main.runGeneration).toBe(1);
    expect((await saveActiveOvercontrolRunCas(battle, legacy, io)).ok).toBe(true);
    const other = { ...battle, runId: 'other', runGeneration: undefined };
    for (const stale of [
      legacy,
      other,
      { ...battle, currentNodeIndex: 0 },
      { ...battle, phase: 'intermission' as const },
    ]) {
      expect(isMatchingOvercontrolRunRevision(battle, stale)).toBe(false);
      expect(await saveActiveOvercontrolRunCas(terminal, stale, io)).toMatchObject({
        ok: false,
        conflict: true,
        latestRun: battle,
      });
    }
    for (const stale of [legacy, other, { ...battle, currentNodeIndex: 0 }]) {
      expect(await clearActiveOvercontrolRunCas(stale, io)).toEqual({
        cleared: false,
        conflict: true,
        latestRun: battle,
      });
    }
    expect(io.clearRun).not.toHaveBeenCalled();
    expect((await saveActiveOvercontrolRunCas(legacy, null, io)).conflict).toBe(true);
    expect((await saveActiveOvercontrolRunCas(other, null, io)).conflict).toBe(true);
    expect((await saveActiveOvercontrolRunCas(other, battle, io)).ok).toBe(true);
    expect(main.runGeneration).toBe(2);
    expect((await clearActiveOvercontrolRunCas({ ...other, runGeneration: 2 }, io)).cleared).toBe(true);
    expect((await saveActiveOvercontrolRunCas(battle, null, io)).conflict).toBe(true);
    const settled = { ...firstAct, settledRunIds: [getOvercontrolRunSettlementId(battle.runId)] };
    expect((await saveActiveOvercontrolRunCas(battle, null, { ...io, readBackSave: () => settled })).conflict).toBe(
      true,
    );
    expect(io.saveRun).toHaveBeenCalledTimes(3);
    // 第 2 世代已授权给 other。旧局仅替换世代号依然过期，真正的写入故障用合法实例验证。
    expect((await saveActiveOvercontrolRunCas({ ...battle, runGeneration: 2 }, null, io)).conflict).toBe(true);
    expect(io.saveRun).toHaveBeenCalledTimes(3);
    expect(
      await saveActiveOvercontrolRunCas({ ...other, runGeneration: 2 }, null, { ...io, saveRun: () => false }),
    ).toMatchObject({
      conflict: false,
      persisted: false,
      ok: false,
    });
  });

  it.each([
    { first: win, retry: win },
    { first: win, retry: loss },
    { first: loss, retry: loss },
    { first: loss, retry: win },
  ])('整轮只采纳第一个终局 $first.outcome，旧页重试 $retry.outcome', async ({ first, retry }) => {
    let disk = { ...firstAct, offlineScrap: 120, totalRuns: 4, settledRunIds: ['previous'] };
    let checkpoint: OvercontrolRunSave | null = battle;
    const io = {
      writer: vi.fn((data: CampaignSaveV2) => {
        disk = data;
        return true;
      }),
      readBack: () => disk,
      loadRun: () => checkpoint,
      clearRun: vi.fn(() => {
        checkpoint = null;
        return true;
      }),
    };
    const submit = async (decision: typeof win | typeof loss) =>
      await applyOvercontrolRunTerminalPersistence(
        firstAct,
        decision.outcome === 'victory' ? terminal : battle,
        decision,
        io,
      );
    const result = await submit(first);
    const won = first.outcome === 'victory';
    expect(result).toMatchObject({
      rewardPersisted: true,
      persisted: true,
      persistenceState: 'persisted',
      checkpointCleanupState: 'cleaned',
      earnedScrap: won ? 80 : 25,
      warning: null,
      cleanupWarning: null,
    });
    checkpoint = { ...battle, runId: 'other' };
    const duplicate = await submit(retry);
    expect(duplicate).toMatchObject({
      duplicateRunIgnored: true,
      earnedScrap: 0,
      checkpointCleanupState: 'not_applicable',
    });
    expect(duplicate.next).toEqual(disk);
    expect(disk).toMatchObject({
      settledRunIds: ['previous', getOvercontrolRunSettlementId(trial.runId)],
      totalRuns: 5,
      offlineScrap: won ? 200 : 145,
      achievements: won ? ['relay'] : [],
      campaignFlags: { act1TrialBestNodes: won ? 2 : 1, act1TrialClears: won ? 1 : 0, overcontrolRunClears: 0 },
    });
    expect(io.writer).toHaveBeenCalledTimes(1);
    expect(io.clearRun).toHaveBeenCalledTimes(1);
  });

  it('主档写入成功但回读失败，旧页提交战败前先查盘，保留胜利奖励并清理同轮残留断点', async () => {
    let disk = firstAct;
    let reads = 0;
    let stored: OvercontrolRunSave | null = battle;
    const io = {
      readBack: () => (++reads === 3 ? null : disk),
      writer: vi.fn((data: CampaignSaveV2) => {
        disk = data;
        return true;
      }),
      loadRun: () => stored,
      clearRun: vi.fn(() => { stored = null; return true; }),
    };
    const first = await applyOvercontrolRunTerminalPersistence(firstAct, terminal, win, io);
    expect(first).toMatchObject({
      next: firstAct,
      persisted: false,
      earnedScrap: 0,
      checkpointCleanupState: 'retained_on_failure',
    });
    expect(io.clearRun).not.toHaveBeenCalled();
    const retry = await applyOvercontrolRunTerminalPersistence(first.next, battle, loss, io);
    expect(retry).toMatchObject({
      duplicateRunIgnored: true,
      earnedScrap: 0,
      clearedCheckpoint: true,
      rewardPersisted: true,
    });
    expect(retry.next).toMatchObject({ offlineScrap: 80, totalRuns: 1, campaignFlags: { act1TrialClears: 1 } });
    expect(io.writer).toHaveBeenCalledTimes(1);
    expect(io.clearRun).toHaveBeenCalledTimes(1);
  });

  it('旧页胜败均不可写入已推进的连闯，战败写入失败保留断点，确认后也不得清理其他页的新断点', async () => {
    const newer = { ...battle, revision: 4 };
    let stored: OvercontrolRunSave = newer;
    let disk = { ...firstAct, bestKills: 300 };
    const writer = vi.fn((data: CampaignSaveV2) => {
      disk = data;
      stored = newer;
      return true;
    });
    const io = { writer, readBack: () => disk, loadRun: () => stored, clearRun: vi.fn(() => true) };
    for (const update of [newer, { ...battle, currentNodeIndex: 2 }, { ...battle, runId: 'other' }]) {
      stored = update;
      for (const [run, decision] of [
        [terminal, win],
        [battle, loss],
      ] as const) {
        const out = await applyOvercontrolRunTerminalPersistence(firstAct, run, decision, io);
        expect(out).toMatchObject({ staleConflict: true, earnedScrap: 0, next: disk, persistenceState: 'skipped' });
      }
    }
    expect(writer).not.toHaveBeenCalled();
    stored = battle;
    const failed = await applyOvercontrolRunTerminalPersistence(firstAct, battle, loss, { ...io, writer: () => false });
    expect(failed).toMatchObject({
      next: disk,
      rewardPersisted: false,
      clearedCheckpoint: false,
      persistenceState: 'session_only',
      checkpointCleanupState: 'retained_on_failure',
      earnedScrap: 0,
    });
    const saved = await applyOvercontrolRunTerminalPersistence(firstAct, battle, loss, io);
    expect(saved).toMatchObject({
      rewardPersisted: true,
      persistenceState: 'persisted',
      clearedCheckpoint: false,
      checkpointCleanupState: 'pending_cleanup',
      warning: null,
    });
    expect(saved.cleanupWarning).toBeTruthy();
    expect(io.clearRun).not.toHaveBeenCalled();
    expect(
      applyDefeatScrapPersistence(firstAct, { ...loss, runId: 'node', mode: 'overcontrol_run' }, writer).earnedScrap,
    ).toBe(0);
    expect(writer).toHaveBeenCalledTimes(1);
  });

  it('真实主档回读不创建默认档、不迁移旧档，损坏时返回空', () => {
    const getItem = vi.fn<() => string | null>(() => null);
    vi.stubGlobal('window', { localStorage: { getItem } });
    try {
      expect(readCampaignSaveV2Raw()).toBeNull();
      getItem
        .mockReturnValueOnce('{')
        .mockReturnValueOnce(JSON.stringify(createDefaultSave()))
        .mockReturnValueOnce(JSON.stringify(full));
      expect(readCampaignSaveV2Raw()).toBeNull();
      expect(readCampaignSaveV2Raw()).toBeNull();
      expect(readCampaignSaveV2Raw('custom')).toEqual(full);
      expect(getItem).toHaveBeenLastCalledWith('custom');
      getItem.mockReturnValueOnce(JSON.stringify({ ...battle, revision: undefined }));
      expect(loadActiveOvercontrolRun()?.revision).toBe(0);
      getItem.mockReturnValueOnce(JSON.stringify({ ...battle, revision: -1 }));
      expect(loadActiveOvercontrolRun()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('R5 主档事务与存储故障', () => {
  const base = parseCampaignSaveV2({ completedStages: ['1-1', '1-2', '1-3'] });
  const active: OvercontrolRunSave = {
    ...createOvercontrolRun(700000, 'engineers', 0, 'r5-io', 'act1'),
    revision: 3, phase: 'in_battle', currentNodeIndex: 1, completedNodes: ['1-1'], selectedRouteStageId: '1-3',
  };
  const won: OvercontrolRunSave = { ...active, phase: 'victory', completedNodes: ['1-1', '1-3'], revision: 4 };
  const win = { outcome: 'victory', progress: 1, rank: 'A', kills: 412, expectedCheckpoint: active } as const;
  const loss = { outcome: 'defeat', progress: 0.5, kills: 0, expectedCheckpoint: active } as const;

  it.each(['victory', 'defeat'] as const)(
    'R8 连闯 %s 主档写入后失去回读，独立摘要只交付给原会话一次',
    async (status) => {
      const receipts: SettlementReceipts = new Map();
      let disk = structuredClone(base);
      let checkpoint: OvercontrolRunSave | null = active;
      let unreadable = false;
      const io = {
        receipts,
        readBackSave: () => {
          if (unreadable) throw new Error('主档暂时无法读取');
          return structuredClone(disk);
        },
        persistSave: vi.fn((value: CampaignSaveV2) => {
          disk = structuredClone(value);
          unreadable = true;
          return true;
        }),
        loadRun: () => structuredClone(checkpoint),
        clearRun: vi.fn(() => {
          checkpoint = null;
          return true;
        }),
      };
      const victory = status === 'victory';
      const submit = (cache: SettlementReceipts) =>
        applyOvercontrolRunTerminalPersistence(
          base,
          victory ? won : active,
          victory ? { ...win, earnedAchievements: ['trial-clear'] } : loss,
          { ...io, receipts: cache },
        );
      expect(await submit(receipts)).toMatchObject({
        persisted: false,
        persistenceState: 'session_only',
        earnedScrap: 0,
      });
      expect(receipts.has(getOvercontrolRunSettlementId(active.runId))).toBe(true);
      expect(await submit(receipts)).toMatchObject({ pendingConfirmation: true, earnedScrap: 0 });
      expect(io.clearRun).not.toHaveBeenCalled();
      unreadable = false;
      const confirmed = structuredClone(disk);
      expect(await submit(new Map())).toMatchObject({ persistenceState: 'skipped', earnedScrap: 0 });
      expect(await submit(receipts)).toMatchObject({
        persisted: true,
        persistenceState: 'persisted',
        warning: null,
        totalNodes: 2,
        earnedScrap: victory ? 80 : 19,
        newlyUnlockedAchievements: victory ? ['trial-clear'] : [],
      });
      expect(receipts.size).toBe(0);
      expect(await submit(receipts)).toMatchObject({ persistenceState: 'skipped', earnedScrap: 0 });
      expect(io.persistSave).toHaveBeenCalledTimes(1);
      expect(io.clearRun).toHaveBeenCalledTimes(1);
      expect(disk).toEqual(confirmed);
      expect(disk).toMatchObject({
        offlineScrap: victory ? 80 : 19,
        totalRuns: 1,
        campaignFlags: { act1TrialClears: victory ? 1 : 0 },
      });
    },
  );

  it('R8 战败保底经设置写入确认后仍展示原局摘要，离开结算页释放未消费摘要', async () => {
    let disk = structuredClone(base);
    const receipts: SettlementReceipts = new Map();
    const io = {
      receipts,
      readBackSave: () => structuredClone(disk),
      persistSave: vi.fn((value: CampaignSaveV2) => {
        disk = structuredClone(value);
        return true;
      }),
    };
    const submit = (save: CampaignSaveV2, runId: string) =>
      withStorageTransaction(save, io, (tx) => tx.settleCampaign({ runId, progress: 0.5, kills: 0, mode: 'campaign' }));
    for (const runId of ['retry', 'leave']) {
      io.persistSave.mockReturnValueOnce(false);
      const first = await submit(disk, runId);
      expect(first.persistenceState).toBe('session_only');
      const preferences = await applyCampaignAction(
        first.next,
        { kind: 'preferences', patch: { settings: { bgmVolume: 0.4 } } },
        io,
      );
      expect(preferences.persisted).toBe(true);
      expect(receipts.has(runId)).toBe(true);
      if (runId === 'leave') receipts.clear();
      const retry = await submit(structuredClone(preferences.next), runId);
      expect(retry).toMatchObject(
        runId === 'retry'
          ? { persisted: true, persistenceState: 'persisted', earnedScrap: 19 }
          : { persisted: false, persistenceState: 'skipped', earnedScrap: 0 },
      );
    }
    expect(disk).toMatchObject({ totalRuns: 2, offlineScrap: 38, saveRevision: 2, settledRunIds: ['retry', 'leave'] });
  });

  it('主档和断点区分空键、不可读、无效 JSON、错误结构、旧版本及有效数据，异常期间拒绝写入', async () => {
    const getItem = vi.fn<() => string | null>(() => null);
    const setItem = vi.fn();
    vi.stubGlobal('window', { localStorage: { getItem, setItem } });
    try {
      for (const read of [readCampaignSaveV2Status, readActiveOvercontrolRunStatus]) {
        getItem.mockReturnValue(null);
        expect(read().status).toBe('missing');
        getItem.mockImplementation(() => { throw new Error('denied'); });
        expect(read().status).toBe('unavailable');
        expect(await persistCampaignSaveV2(base)).toBe(false);
        for (const invalid of ['', '{', 'null', '[]', '{"version":1}', '{"version":2}', '{"version":17}', JSON.stringify({...base, settledRunIds: {}})]) {
          getItem.mockReturnValue(invalid);
          expect(read().status).toBe('invalid');
          expect(await persistCampaignSaveV2(base)).toBe(false);
          expect((await applyCampaignAction(base, {kind:'purchase', upgradeId:'ws_squad_reserve'})).persisted).toBe(false);
        }
      }
      expect(setItem).not.toHaveBeenCalled();
      getItem.mockReturnValue(JSON.stringify({ ...base, saveRevision: undefined, abandonedRunIds: undefined }));
      expect(readCampaignSaveV2Status()).toMatchObject({ status:'ok', value: {saveRevision:0, abandonedRunIds:[]} });
      getItem.mockReturnValue(JSON.stringify(active));
      expect(readActiveOvercontrolRunStatus()).toMatchObject({ status:'ok', value: {revision:3, runId:active.runId} });
    } finally { vi.unstubAllGlobals(); }
  });

  it.each(['victory', 'defeat'] as const)('首次 %s 写入后持续读错，反向重试和偏好操作都不能覆盖原始结果', async (first) => {
    const disk = new Map([[STORAGE_KEY_V2, JSON.stringify(base)], [RUN_STORAGE_KEY_V2, JSON.stringify(active)]]);
    let fault: 'none' | 'throw' | 'invalid' | 'missing' = 'none';
    const setItem = vi.fn((key: string, value: string) => { disk.set(key,value); fault = 'throw'; });
    const removeItem = vi.fn((key: string) => disk.delete(key));
    const getItem = (key: string) => {
      if (key === STORAGE_KEY_V2) {
        if (fault === 'throw') throw new Error('读取受限');
        if (fault === 'invalid') return '{';
        if (fault === 'missing') return null;
      }
      return disk.get(key) ?? null;
    };
    vi.stubGlobal('window',{localStorage:{getItem,setItem,removeItem}});
    try {
      const victory = first === 'victory';
      const submit = (v: boolean) => applyOvercontrolRunTerminalPersistence(base, v ? won : active, v ? win : loss);
      const pending = await submit(victory);
      expect(pending).toMatchObject({
        pendingConfirmation:true, rewardPersisted:false, checkpointCleanupState:'retained_on_failure',
        checkpointPersistenceState:'persisted', persistenceState:'session_only', earnedScrap:0, next:base,
      });
      const original = disk.get(STORAGE_KEY_V2)!;
      expect(JSON.parse(original)).toMatchObject({
        totalRuns:1, saveRevision:1, offlineScrap:victory?80:19,
        campaignFlags:{act1TrialClears:victory?1:0, act1TrialBestNodes:victory?2:1},
      });
      for (const status of ['throw','throw','invalid','missing'] as const) {
        fault = status;
        expect((await submit(!victory)).pendingConfirmation).toBe(true);
        for (const patch of [{selectedSquadId:'couriers' as const}, {settings:{bgmVolume:0}}, {selectedStageId:'1-2' as const}]) {
          const change = await applyCampaignAction(base,{kind:'preferences',patch});
          expect(change.persisted).toBe(false);
        }
        expect((await saveActiveOvercontrolRunCas({...active,runId:'restart'},active)).persisted).toBe(false);
        expect(disk.get(STORAGE_KEY_V2)).toBe(original);
      }
      expect(removeItem).not.toHaveBeenCalled();
      fault = 'none';
      const restored = await submit(!victory);
      expect(restored).toMatchObject({ duplicateRunIgnored:true, rewardPersisted:true, clearedCheckpoint:true, earnedScrap:0 });
      expect(restored.next.offlineScrap).toBe(victory?80:19);
      expect(restored.next.campaignFlags.act1TrialClears).toBe(victory?1:0);
      expect(disk.get(STORAGE_KEY_V2)).toBe(original);
      expect(disk.has(RUN_STORAGE_KEY_V2)).toBe(false);
      expect(setItem).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('消费和传承以盘上最新值为准，另一页选关、音量和偏好仅更新指定字段', async () => {
    const stale = { ...base, offlineScrap:76 };
    let disk: CampaignSaveV2 = structuredClone(stale);
    const io = {
      readBackSave: () => structuredClone(disk),
      persistSave: (next:CampaignSaveV2) => {disk = structuredClone(next);return true;},
    };
    const a = await applyCampaignAction(stale,{kind:'purchase',upgradeId:'ws_squad_reserve'},io);
    expect(a.next).toMatchObject({saveRevision:1,offlineScrap:36,workshopLevels:{ws_squad_reserve:1}});
    const supply: ActCarryOverSupply = {actId:'act1',fromStageId:'1-1',kind:'veterans',bonusTroops:3,title:'老兵',badgeText:'+3',desc:'带入 3 名老兵'};
    await applyCampaignAction(a.next,{kind:'carry',actId:'act1',supply},io);
    await applyCampaignAction(a.next,{kind:'preferences',patch:{settings:{voiceVolume:0.42}}},io);
    const synced = mergeCampaignSaveMonotonic(stale,disk);
    expect(synced.offlineScrap).toBe(36);
    await applyCampaignAction(stale,{kind:'preferences',patch:{selectedStageId:'1-2',settings:{bgmVolume:0.5}}},io);
    expect(disk).toMatchObject({saveRevision:4,offlineScrap:36,selectedStageId:'1-2',settings:{bgmVolume:0.5,voiceVolume:0.42},actCarryOver:{act1:{bonusTroops:3}}});
    const b = await applyCampaignAction(stale,{kind:'purchase',upgradeId:'ws_aegis_plate'},io);
    expect(b).toMatchObject({persisted:false,warning:'离线零件不足'});
    expect(disk.workshopLevels).toEqual({ws_squad_reserve:1});
    await applyCampaignAction(stale,{kind:'carry',actId:'act1',supply:null},io);
    await applyCampaignAction(synced,{kind:'preferences',patch:{storyIntroSeen:true}},io);
    expect(disk.actCarryOver).toEqual({});
    expect(disk.offlineScrap).toBe(36);
    expect(disk.saveRevision).toBe(6);
  });

  it.each([true,false])('两页并发消费 40 与 55 零件，先买编制 %s，余额只允许一笔',async reserveFirst => {
    const lockProvider = createMemoryStorageLockProvider();
    const stale = { ...base,offlineScrap:76 };
    let disk:CampaignSaveV2 = stale;
    const io = { lockProvider, readBackSave:()=>structuredClone(disk), persistSave:vi.fn((v:CampaignSaveV2)=>{disk=v;return true;}) };
    const buy = (reserve:boolean) => applyCampaignAction(stale,{kind:'purchase',upgradeId:reserve?'ws_squad_reserve':'ws_aegis_plate'}, {...io});
    let release!:()=>void;
    const barrier = lockProvider.request(()=>new Promise<void>(resolve=>{release=resolve;}));
    const results = Promise.all([buy(reserveFirst),buy(!reserveFirst)]);
    await Promise.resolve();
    expect(io.persistSave).not.toHaveBeenCalled();
    release();
    await barrier;
    expect((await results).map(r=>r.persisted)).toEqual([true,false]);
    expect(io.persistSave).toHaveBeenCalledTimes(1);
    expect(disk.offlineScrap).toBe(reserveFirst?36:21);
    expect(disk.saveRevision).toBe(1);
  });
});

// 每个页面独立打开数据库，readwrite 的 get 请求按同一个对象仓队列交付。
function indexedLockModel(queue = createMemoryStorageLockProvider()) {
  const put = vi.fn();
  const close = vi.fn();
  const events: string[] = [];
  function factory(mode: 'ok' | 'abort' | 'open-error' | 'after-abort' | 'after-error' = 'ok') {
    return {
      open: vi.fn(() => {
        const open = {} as IDBOpenDBRequest;
        const db = {
          close,
          transaction: () => {
            const read = {} as IDBRequest;
            const tx = { objectStore: () => ({ get: () => read, put }) } as unknown as IDBTransaction;
            void queue.request(async () => {
              if (mode === 'abort') return tx.onabort!(new Event('abort'));
              events.push('enter');
              read.onsuccess!(new Event('success'));
              await Promise.resolve();
              events.push('exit');
              if (mode === 'after-abort') tx.onabort!(new Event('abort'));
              else if (mode === 'after-error') tx.onerror!(new Event('error'));
              else tx.oncomplete!(new Event('complete'));
            });
            return tx;
          },
        };
        Object.assign(open, { result: db });
        queueMicrotask(() =>
          mode === 'open-error' ? open.onerror!(new Event('error')) : open.onsuccess!(new Event('success')),
        );
        return open;
      }),
    };
  }
  return { factory, events, put, close };
}

it('默认存储入口请求统一 Web Locks 独占锁，持锁期间才可读写主档与断点', async () => {
  setStorageLockProvider(null);
  const save = parseCampaignSaveV2({completedStages:['1-1','1-2','1-3']});
  const values = new Map([[STORAGE_KEY_V2, JSON.stringify(save)]]);
  let inside = false;
  const operations: boolean[] = [];
  const request = vi.fn(async (_name:string, _options:{mode:string}, job:()=>Promise<unknown>)=>{
    inside = true;
    try { return await job(); } finally { inside=false; }
  });
  vi.stubGlobal('navigator',{locks:{request}});
  const idb = indexedLockModel();
  vi.stubGlobal('indexedDB', idb.factory());
  vi.stubGlobal('window',{localStorage:{
    getItem(key:string){ operations.push(inside); return values.get(key)??null; },
    setItem(key:string, value:string){ operations.push(inside); values.set(key,value); },
    removeItem(key:string){ operations.push(inside); values.delete(key); },
  }});
  try {
    const run=createOvercontrolRun(700000,'engineers',0,'web-locks','act1');
    const created = await saveActiveOvercontrolRunCas(run,null);
    expect(created.persisted).toBe(true);
    expect(created.latestRun?.runGeneration).toBe(1);
    expect((await applyCampaignAction(save,{kind:'preferences',patch:{selectedSquadId:'couriers'}})).persisted).toBe(true);
    expect((await clearActiveOvercontrolRunCas(created.latestRun!)).cleared).toBe(true);
    expect(operations.length).toBeGreaterThan(6);
    expect(operations.every(Boolean)).toBe(true);
    expect(request).toHaveBeenCalledTimes(3);
    expect(idb.put).toHaveBeenCalledTimes(3);
    expect(idb.put).toHaveBeenCalledWith(expect.any(Number), 'overcontrol.storage.tx.v2');
    for (const [name,options] of request.mock.calls) {
      expect(name).toBe('overcontrol.storage.tx.v2');
      expect(options).toEqual({mode:'exclusive'});
    }
  } finally {vi.unstubAllGlobals();}
});

describe('R6 主档基线、排他锁与跨模块竞争', () => {
  const authorized = parseCampaignSaveV2({ completedStages: ['1-1', '1-2', '1-3'], offlineScrap: 76 });
  const legacy = {
    ...createDefaultSave(),
    liberatedDomains: ['domain-01-logistics'],
    unlockedSquads: ['engineers', 'couriers'],
    bestKills: 456,
    totalRuns: 35,
  };
  const migrated = {
    completedStages: ['1-1', '1-2', '1-3'],
    unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
    unlockedSquads: ['engineers', 'couriers'],
    bestKills: 456,
    totalRuns: 35,
    campaignFlags: { migratedFromV1: true },
  };
  const select = { kind: 'preferences', patch: { selectedStageId: '1-2' } } as const;

  function local() {
    const disk = new Map<string, string>();
    const storage = {
      getItem: vi.fn((key: string) => disk.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => disk.set(key, value)),
      removeItem: vi.fn((key: string) => disk.delete(key)),
    };
    vi.stubGlobal('window', { localStorage: storage });
    return { disk, storage };
  }
  afterEach(() => vi.unstubAllGlobals());

  it.each(['拒锁', '主档不可读', '断点不可读'] as const)('%s 时清档保留全部存储键和当前会话', async (reason) => {
    const { disk, storage } = local();
    const save = { ...createDefaultCampaignSaveV2(), offlineScrap: 320 };
    disk.set(STORAGE_KEY_V2, JSON.stringify(save));
    disk.set(STORAGE_KEY, JSON.stringify(legacy));
    disk.set(DEBUG_RUN_STORAGE_KEY, 'debug');
    const before = new Map(disk);
    const unavailable = (): never => { throw new Error(reason); };
    const result = await clearAllSaveData(save, {
      lockProvider: reason === '拒锁' ? { request: unavailable } : createMemoryStorageLockProvider(),
      readBackSave: reason === '主档不可读' ? unavailable : undefined,
      loadRun: reason === '断点不可读' ? unavailable : undefined,
    });
    expect(result).toMatchObject({ cleared: false, persisted: false });
    if (reason === '拒锁') expect(result.lockStatus).toBe('rejected');
    expect(result.next).toBe(save);
    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(disk).toEqual(before);
  });

  it('持锁清档后保留最新音量，保存序章偏好和刷新均读到新主档', async () => {
    const { disk } = local();
    const save = createDefaultCampaignSaveV2();
    const settings = { ...save.settings, bgmVolume: 0.23, sfxVolume: 0, voiceVolume: 0.64, ecoMode: true };
    disk.set(STORAGE_KEY_V2, JSON.stringify({ ...save, settings, offlineScrap: 120, totalRuns: 6, runGeneration: 3 }));
    disk.set(STORAGE_KEY, JSON.stringify(legacy));
    disk.set(DEBUG_RUN_STORAGE_KEY, 'debug');
    const result = await clearAllSaveData(save, { preserveSettings: true });
    expect(result).toMatchObject({ cleared: true, persisted: true, next: { settings, offlineScrap: 0, totalRuns: 0 } });
    expect([...disk.keys()]).toEqual([STORAGE_KEY_V2]);
    expect(loadCampaignSaveV2().save).toEqual(result.next);
    const intro = await applyCampaignAction(result.next, { kind: 'preferences', patch: { storyIntroSeen: true } });
    expect(intro.persisted).toBe(true);
    expect(loadCampaignSaveV2().save).toMatchObject({ settings, campaignFlags: { storyIntroSeen: true } });
  });

  it.each(['写入失败', '设置回读不符'] as const)('清档时新主档%s，保留重试入口', async (failure) => {
    const { disk, storage } = local();
    const save = createDefaultCampaignSaveV2();
    save.settings.bgmVolume = 0.15;
    disk.set(STORAGE_KEY_V2, JSON.stringify(save));
    storage.setItem.mockImplementation((key, data) => {
      if (failure === '写入失败') throw new Error('quota');
      return disk.set(key, JSON.stringify({ ...JSON.parse(data), settings: createDefaultCampaignSaveV2().settings }));
    });
    const result = await clearAllSaveData(save, { preserveSettings: true });
    expect(result).toMatchObject({ cleared: false, persisted: false, next: save });
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it('尚未创建磁盘主档时，清档沿用本页的音量设置', async () => {
    local();
    const save = createDefaultCampaignSaveV2();
    save.settings.voiceVolume = 0.22;
    const result = await clearAllSaveData(save);
    expect(result.persisted).toBe(true);
    expect(loadCampaignSaveV2().save.settings.voiceVolume).toBe(0.22);
  });

  it('明确清除设置时移除主档、旧档和断点，并使用默认音量', async () => {
    const { disk, storage } = local();
    const save = createDefaultCampaignSaveV2();
    save.settings.bgmVolume = 0.31;
    disk.set(STORAGE_KEY_V2, JSON.stringify(save));
    disk.set(STORAGE_KEY, JSON.stringify(legacy));
    disk.set(DEBUG_RUN_STORAGE_KEY, 'debug');
    const result = await clearAllSaveData(save, { preserveSettings: false });
    expect(result).toMatchObject({ cleared: true, persisted: true });
    expect(storage.removeItem).toHaveBeenCalledWith(RUN_STORAGE_KEY_V2);
    expect(disk.size).toBe(0);
    expect(loadCampaignSaveV2().save).toEqual(createDefaultCampaignSaveV2());
  });

  it('另一页重置后主档仍为空，旧页未保存的首关建档也不能恢复', async () => {
    const { disk } = local();
    const save = createDefaultCampaignSaveV2();
    disk.set(STORAGE_KEY_V2, JSON.stringify(save));
    const localOnly = await applyCampaignAction(save, {
      kind: 'init_campaign_progression', squadId: 'engineers', stageSeed: 100000, campaignId: 'pending',
    }, { persistSave: () => false });
    expect(localOnly.next.campaignProgress?.campaignId).toBe('pending');
    const reset = await applyCampaignAction(save, { kind: 'reset_campaign_progression' });
    expect(reset.persisted).toBe(true);
    const retried = await applyCampaignAction(localOnly.next, { kind: 'preferences', patch: { storyIntroSeen: true } });
    expect(retried.persisted).toBe(true);
    expect(loadCampaignSaveV2().save.campaignProgress).toBeNull();
  });

  it.each(['新战役', '同战役已整编', '已重置'] as const)('另一页%s，同关旧战果不得改写最新主档', async (change) => {
    const { disk, storage } = local();
    const progress = createFreshCampaignProgression({ campaignId: 'old', squadId: 'engineers', stageSeed: 100000 });
    const oldSave = { ...createDefaultCampaignSaveV2(), campaignProgress: progress };
    const snap = new M1CoreSimulation({
      ...createDefaultRunConfig('1-1', 'engineers', progress.stageSeed),
      campaignProgression: toCampaignCarryOverConfig(progress),
    }).getSnapshot();
    const latest = change === '已重置' ? null : change === '新战役'
      ? { ...progress, campaignId: 'new' }
      : { ...progress, revision: progress.revision + 1 };
    const data = JSON.stringify({ ...oldSave, campaignProgress: latest, saveRevision: 2 });
    disk.set(STORAGE_KEY_V2, data);
    const result = await withStorageTransaction(oldSave, {}, tx => tx.settleCampaign({
      runId: 'old-victory', stageId: snap.stageId, squadId: snap.startingSquadId, mode: 'campaign',
      score: 4000, rank: 'A', kills: 60, elapsedSec: 90, ascensionLevel: 0, debugTainted: false,
      campaignProgressionRun: true, victorySnapshot: { ...snap, status: 'victory' },
    }));
    expect(result).toMatchObject({ staleCampaign: true, campaignProgressAdvanced: false, earnedScrap: 0 });
    expect(result.next.campaignProgress).toEqual(latest);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(disk.get(STORAGE_KEY_V2)).toBe(data);
  });

  it.each([STORAGE_KEY_V2, STORAGE_KEY])('首读 %s 失败，挂载、序章、设置、选队出战和刷新均保全旧档', async (key) => {
    const { disk, storage } = local();
    disk.set(STORAGE_KEY, JSON.stringify(legacy));
    let once = true;
    storage.getItem.mockImplementation((k) => {
      if (once && k === key) {
        once = false;
        throw new Error('首次读取异常');
      }
      return disk.get(k) ?? null;
    });
    const boot = loadCampaignSaveV2();
    expect(boot.warning).toBeTruthy();
    expect(storage.setItem).not.toHaveBeenCalled();
    const sync = await restoreAuthorizedOvercontrolRun(boot.save);
    expect(sync.latestSave).toMatchObject(migrated);
    expect(readCampaignSaveV2Raw()).toMatchObject(migrated);
    const intro = await applyCampaignAction(sync.latestSave, { kind: 'preferences', patch: { storyIntroSeen: true } });
    const settings = await applyCampaignAction(intro.next, {
      kind: 'preferences',
      patch: { settings: { bgmVolume: 0.3 } },
    });
    const ready = await applyCampaignAction(settings.next, {
      kind: 'preferences',
      patch: { selectedSquadId: 'couriers', selectedStageId: '2-1' },
    });
    expect(ready.persisted).toBe(true);
    expect(loadCampaignSaveV2().save).toMatchObject({
      ...migrated,
      selectedSquadId: 'couriers',
      selectedStageId: '2-1',
      settings: { bgmVolume: 0.3 },
      campaignFlags: { migratedFromV1: true, storyIntroSeen: true },
    });
    expect(disk.get(STORAGE_KEY)).toBe(JSON.stringify(legacy));
  });

  it('旧档损坏或不可读时拒绝创建 V2，恢复后首次偏好提交直接使用迁移基线', async () => {
    const { disk, storage } = local();
    const blank = createDefaultCampaignSaveV2();
    for (const raw of ['{', 'null', '{}', '{"version":1}', '{"version":3}']) {
      disk.set(STORAGE_KEY, raw);
      expect(readAuthoritativeCampaignBase(storage)).toEqual({ status: 'blocked', reason: 'v1_read_error' });
      expect(
        (await applyCampaignAction(blank, { kind: 'preferences', patch: { storyIntroSeen: true } })).persisted,
      ).toBe(false);
    }
    disk.set(STORAGE_KEY, JSON.stringify(legacy));
    storage.getItem
      .mockImplementationOnce(() => null)
      .mockImplementationOnce(() => {
        throw new Error('读取异常');
      });
    expect(await persistCampaignSaveV2(blank)).toBe(false);
    expect(storage.setItem).not.toHaveBeenCalled();
    const result = await applyCampaignAction(blank, select);
    expect(result.persisted).toBe(true);
    expect(result.next).toMatchObject({ ...migrated, selectedStageId: '1-2', saveRevision: 1, runGeneration: 0 });
    disk.set(STORAGE_KEY_V2, '{');
    expect(readAuthoritativeCampaignBase()).toEqual({ status: 'blocked', reason: 'v2_read_error' });
  });

  it('传承写后回读失败，恢复时尊重其他页面已经确认的后续清除', async () => {
    let disk = structuredClone(authorized);
    let unavailable = false;
    const io = {
      readBackSave: () => {
        if (unavailable) throw new Error('读回受限');
        return structuredClone(disk);
      },
      persistSave: (save: CampaignSaveV2) => {
        disk = structuredClone(save);
        unavailable = true;
        return true;
      },
    };
    const pending = await applyCampaignAction(
      authorized,
      {
        kind: 'carry',
        actId: 'act1',
        supply: {
          fromStageId: '1-1',
          actId: 'act1',
          kind: 'veterans',
          bonusTroops: 3,
          title: '老兵',
          badgeText: '+3',
          desc: '老兵增援',
        },
      },
      io,
    );
    expect(pending.persisted).toBe(false);
    expect(disk.actCarryOver.act1?.bonusTroops).toBe(3);
    const persistSave = (next: CampaignSaveV2) => {
      disk = structuredClone(next);
      return true;
    };
    await applyCampaignAction(
      authorized,
      { kind: 'carry', actId: 'act1', supply: null },
      { readBackSave: () => disk, persistSave },
    );
    unavailable = false;
    const synced = await applyCampaignAction(pending.next, select, { ...io, persistSave });
    expect(synced.persisted).toBe(true);
    expect(disk.actCarryOver).toEqual({});
    expect(disk.saveRevision).toBe(3);
  });

  it.each(['throw', 'reject'])('显式锁 %s 后禁止尝试其他锁或写入', async (mode) => {
    const { storage } = local();
    const request = vi.fn();
    vi.stubGlobal('navigator', { locks: { request } });
    setStorageLockProvider(() => {
      const error = new DOMException('denied', 'SecurityError');
      if (mode === 'throw') throw error;
      return Promise.reject(error);
    });
    expect(await applyCampaignAction(authorized, select)).toMatchObject({
      lockStatus: 'rejected',
      persisted: false,
      persistenceState: 'session_only',
    });
    expect(request).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it.each(['complete', 'open-error', 'abort'] as const)(
    '无 Web Locks 时在 IndexedDB 活跃事务同步读写并等待提交 %s',
    async (mode) => {
      setStorageLockProvider(null);
      vi.stubGlobal('navigator', {});
      const { disk, storage } = local();
      disk.set(STORAGE_KEY_V2, JSON.stringify(authorized));
      const get = {} as IDBRequest;
      const tx = { objectStore: vi.fn(() => ({ get: () => get })) } as unknown as IDBTransaction;
      const db = {
        objectStoreNames: { contains: () => false },
        createObjectStore: vi.fn(),
        transaction: vi.fn(() => tx),
        close: vi.fn(),
      };
      const open = { result: db } as unknown as IDBOpenDBRequest;
      const factory = { open: vi.fn(() => open) };
      vi.stubGlobal('indexedDB', factory);
      let finished = false;
      const promise = applyCampaignAction(authorized, select).then((result) => {
        finished = true;
        return result;
      });
      expect(factory.open).toHaveBeenCalledWith('overcontrol.tx.lock.v1', 1);
      const event = new Event('success');
      if (mode === 'open-error') open.onerror!(event);
      else {
        open.onupgradeneeded!(event as IDBVersionChangeEvent);
        open.onsuccess!(event);
        expect(open.result.onversionchange).toBeTypeOf('function');
        open.result.onversionchange!(event as IDBVersionChangeEvent);
        expect(db.close).toHaveBeenCalled();
        expect(db.createObjectStore).toHaveBeenCalledWith('locks');
        expect(db.transaction).toHaveBeenCalledWith('locks', 'readwrite');
        expect(tx.objectStore).toHaveBeenCalledWith('locks');
        expect(storage.getItem).not.toHaveBeenCalled();
        if (mode === 'abort') tx.onabort!(event);
        else {
          get.onsuccess!(event);
          expect(storage.setItem).toHaveBeenCalledTimes(1);
          expect(storage.getItem.mock.calls.at(-1)).toEqual([STORAGE_KEY_V2]);
          await Promise.resolve();
          expect(finished).toBe(false);
          tx.oncomplete!(event);
        }
      }
      const result = await promise;
      if (mode === 'complete') expect(result.persisted).toBe(true);
      else {
        expect(result).toMatchObject({ lockStatus: 'rejected', persisted: false });
        expect(storage.setItem).not.toHaveBeenCalled();
      }
    },
  );

  it.each(['after-abort', 'after-error'] as const)(
    'R7 临界区完成后 %s，核实 80 零件与断点清理，不重复写入',
    async (mode) => {
      setStorageLockProvider(null);
      const { disk, storage } = local();
      const save = { ...authorized, offlineScrap: 0 };
      const active: OvercontrolRunSave = {
        ...createOvercontrolRun(700000, 'engineers', 0, 'post-abort', 'act1'),
        phase: 'in_battle',
        currentNodeIndex: 1,
        selectedRouteStageId: '1-3',
        completedNodes: ['1-1'],
        revision: 3,
      };
      disk.set(STORAGE_KEY_V2, JSON.stringify(save));
      disk.set(RUN_STORAGE_KEY_V2, JSON.stringify(active));
      const idb = indexedLockModel();
      vi.stubGlobal('navigator', {});
      vi.stubGlobal('indexedDB', idb.factory(mode));
      const submit = () =>
        applyOvercontrolRunTerminalPersistence(
          save,
          { ...active, phase: 'victory', completedNodes: ['1-1', '1-3'], revision: 4 },
          { outcome: 'victory', rank: 'A', kills: 412, progress: 1, expectedCheckpoint: active },
        );
      const result = await submit();
      expect(result).toMatchObject({
        persisted: true,
        rewardPersisted: true,
        persistenceState: 'persisted',
        earnedScrap: 80,
        checkpointCleanupState: 'cleaned',
        clearedCheckpoint: true,
        checkpointPersistenceState: 'none',
        warning: null,
      });
      expect(result.next).toEqual(readCampaignSaveV2Raw());
      expect(result.next).toMatchObject({
        offlineScrap: 80,
        campaignFlags: { act1TrialClears: 1 },
        settledRunIds: ['overcontrol-final:post-abort'],
      });
      expect(disk.has(RUN_STORAGE_KEY_V2)).toBe(false);
      expect((await submit()).duplicateRunIgnored).toBe(true);
      expect(storage.setItem).toHaveBeenCalledTimes(1);
      expect(storage.removeItem).toHaveBeenCalledTimes(1);
    },
  );

  it('R7 后置中止且主档读取受限，保留待确认提示，恢复后可核实', async () => {
    setStorageLockProvider(null);
    const { disk, storage } = local();
    disk.set(STORAGE_KEY_V2, JSON.stringify(authorized));
    const idb = indexedLockModel();
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('indexedDB', idb.factory('after-abort'));
    idb.put.mockImplementationOnce(() =>
      storage.getItem.mockImplementation(() => {
        throw new Error('暂时无法核实');
      }),
    );
    expect(await applyCampaignAction(authorized, select)).toMatchObject({
      persisted: false,
      lockStatus: 'rejected',
      persistenceState: 'session_only',
      warning: expect.stringContaining('暂时无法核实本次写入'),
    });
    storage.getItem.mockImplementation((key) => disk.get(key) ?? null);
    expect(readCampaignSaveV2Raw()?.selectedStageId).toBe('1-2');
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it.each(['主档修订号', '断点内容'] as const)(
    'R7 后置中止时重新比对%s，发现本次写入已被替换就提示待核实',
    async (field) => {
      setStorageLockProvider(null);
      const { disk, storage } = local();
      disk.set(STORAGE_KEY_V2, JSON.stringify(authorized));
      const idb = indexedLockModel();
      vi.stubGlobal('navigator', {});
      vi.stubGlobal('indexedDB', idb.factory('after-abort'));
      idb.put.mockImplementationOnce(() => {
        if (field === '主档修订号') {
          disk.set(STORAGE_KEY_V2, JSON.stringify(authorized));
        } else {
          const checkpoint = JSON.parse(disk.get(RUN_STORAGE_KEY_V2)!);
          disk.set(RUN_STORAGE_KEY_V2, JSON.stringify({ ...checkpoint, troops: checkpoint.troops + 1 }));
        }
      });
      const run = createOvercontrolRun(700000, 'engineers', 0, 'verify-after-abort', 'act1');
      const result = await saveActiveOvercontrolRunCas(run, null);
      expect(result).toMatchObject({
        persisted: false,
        lockStatus: 'rejected',
        warning: expect.stringContaining('暂时无法核实'),
      });
      expect(storage.setItem).toHaveBeenCalledTimes(2);
      expect(storage.removeItem).not.toHaveBeenCalled();
    },
  );

  it('R7 老档授权缺省为空，损坏授权拒绝解析且无法覆盖', async () => {
    const { disk, storage } = local();
    expect(parseCampaignSaveV2({ ...authorized, activeRunAuth: undefined }).activeRunAuth).toBeNull();
    const auth = { runId: 'test', generation: 1, authToken: 'only-me' };
    expect(parseCampaignSaveV2({ ...authorized, runGeneration: 1, activeRunAuth: auth }).activeRunAuth).toEqual(auth);
    for (const invalid of [
      false,
      {},
      { ...auth, runId: ' ' },
      { ...auth, generation: -1 },
      { ...auth, generation: 1.5 },
      { ...auth, generation: Number.MAX_SAFE_INTEGER + 1 },
      { ...auth, authToken: ' ' },
      { ...auth, authToken: 42 },
    ]) {
      const raw = { ...authorized, activeRunAuth: invalid };
      expect(() => parseCampaignSaveV2(raw)).toThrow();
      disk.set(STORAGE_KEY_V2, JSON.stringify(raw));
      expect(readCampaignSaveV2Status().status).toBe('invalid');
      expect((await applyCampaignAction(authorized, select)).persisted).toBe(false);
    }
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  // 两个模块上下文分别拥有锁选择、确认记录和会话队列，只共享存储和宿主锁管理器。
  it.each([
    ['none', 'none'],
    ['denied', 'denied'],
    ['injected', 'injected'],
    ['both', 'both'],
    ['idb', 'idb'],
    ['both', 'idb'],
    ['idb', 'both'],
    ['idb', 'web-only'],
    ['both', 'denied'],
    ['idb', 'open-error'],
    ['idb', 'abort'],
  ] as const)('独立模块同时提交胜败、推进与放弃、消费，锁状态 %s × %s', async (firstMode, secondMode) => {
    async function page() {
      vi.resetModules();
      const store = await import('../saveStore');
      const controller = await import('../../v2/runSessionController');
      return { ...store, ...controller };
    }
    const a = await page(),
      b = await page();
    expect(a.withStorageTransaction).not.toBe(b.withStorageTransaction);
    const { storage, disk } = local();
    const save = { ...authorized, offlineScrap: 0 };
    disk.set(STORAGE_KEY_V2, JSON.stringify(save));
    const active: OvercontrolRunSave = {
      ...createOvercontrolRun(700000, 'engineers', 0, 'cross-page', 'act1'),
      revision: 4,
      phase: 'in_battle',
      completedNodes: ['1-1'],
      currentNodeIndex: 1,
      selectedRouteStageId: '1-3',
    };
    disk.set(RUN_STORAGE_KEY_V2, JSON.stringify(active));
    const exclusive = ['both', 'idb', 'injected'].includes(firstMode);
    const locks = createMemoryStorageLockProvider();
    const web = createMemoryStorageLockProvider();
    const idb = indexedLockModel(locks);
    if (firstMode === 'injected') {
      a.setStorageLockProvider(locks);
      b.setStorageLockProvider(locks);
    }
    function enter<T>(mode: typeof firstMode | typeof secondMode, action: () => Promise<T>) {
      const request =
        mode === 'denied'
          ? () => Promise.reject(new DOMException('blocked', 'SecurityError'))
          : (_name: string, _options: unknown, run: () => Promise<T>) => web.request(run);
      vi.stubGlobal('navigator', ['both', 'web-only', 'denied'].includes(mode) ? { locks: { request } } : {});
      vi.stubGlobal(
        'indexedDB',
        ['none', 'web-only', 'injected'].includes(mode)
          ? undefined
          : idb.factory(mode === 'abort' || mode === 'open-error' ? mode : 'ok'),
      );
      return action();
    }
    async function overlap<A, B>(first: () => Promise<A>, second: () => Promise<B>) {
      let release!: () => void;
      const hold = locks.request(
        () =>
          new Promise<void>((done) => {
            release = done;
          }),
      );
      await Promise.resolve();
      const head = enter(firstMode, first);
      // 首笔已申请对象仓排他事务，排队期间让另一模块发起冲突提交。
      await Promise.resolve();
      await Promise.resolve();
      const pending = Promise.all([head, enter(secondMode, second)] as const);
      await Promise.resolve();
      if (exclusive && firstMode !== 'injected') expect(idb.events.at(-1)).not.toBe('enter');
      release();
      await hold;
      return pending;
    }
    const [win, loss] = await overlap(
      () =>
        a.applyOvercontrolRunTerminalPersistence(
          save,
          { ...active, phase: 'victory', revision: 5, completedNodes: ['1-1', '1-3'] },
          { outcome: 'victory', rank: 'A', kills: 412, progress: 1, expectedCheckpoint: active },
        ),
      () => b.applyOvercontrolRunTerminalPersistence(save, active, { outcome: 'defeat', progress: 0.5, kills: 0 }),
    );
    if (exclusive) {
      expect(win.earnedScrap).toBe(80);
      expect(loss.duplicateRunIgnored).toBe(['injected', 'idb', 'both'].includes(secondMode));
      expect(readCampaignSaveV2Raw()).toMatchObject({
        offlineScrap: 80,
        campaignFlags: { act1TrialClears: 1, act1TrialBestNodes: 2 },
      });
    } else expect(readCampaignSaveV2Raw()).toMatchObject({ offlineScrap: 0, saveRevision: 0 });
    disk.set(STORAGE_KEY_V2, JSON.stringify(authorized));
    const start = createOvercontrolRun(700001, 'engineers', 0, 'progress', 'act1');
    disk.set(RUN_STORAGE_KEY_V2, JSON.stringify(start));
    const [advance, abandon] = await overlap(
      () => a.saveActiveOvercontrolRunCas({ ...active, runId: start.runId, revision: 2 }, start),
      () => b.abandonAuthorizedOvercontrolRun(authorized, start),
    );
    expect(advance.persisted).toBe(exclusive);
    expect(abandon.abandoned).toBe(false);
    expect(loadActiveOvercontrolRun()).toMatchObject({
      currentNodeIndex: exclusive ? 1 : 0,
      revision: exclusive ? 2 : 0,
    });
    expect(readCampaignSaveV2Raw()?.abandonedRunIds).toEqual([]);
    const [plate, reserve] = await overlap(
      () => a.applyCampaignAction(authorized, { kind: 'purchase', upgradeId: 'ws_aegis_plate' }),
      () => b.applyCampaignAction(authorized, { kind: 'purchase', upgradeId: 'ws_squad_reserve' }),
    );
    expect(plate.persisted).toBe(exclusive);
    expect(reserve.persisted).toBe(false);
    expect(readCampaignSaveV2Raw()?.offlineScrap).toBe(exclusive ? 21 : 76);
    expect(readCampaignSaveV2Raw()?.workshopLevels).toEqual(exclusive ? { ws_aegis_plate: 1 } : {});
    if (exclusive && firstMode !== 'injected') {
      const bothWritable = secondMode === 'both' || secondMode === 'idb';
      const count = bothWritable ? 6 : 3;
      expect(idb.events).toEqual(Array.from({ length: count }, () => ['enter', 'exit']).flat());
      expect(idb.put).toHaveBeenCalledTimes(count);
      expect(storage.setItem).toHaveBeenCalledTimes(3);
      expect(storage.removeItem).toHaveBeenCalledTimes(1);
      if (!bothWritable)
        for (const result of [loss, abandon, reserve])
          expect(result).toMatchObject({
            lockStatus: secondMode === 'web-only' ? 'unavailable' : 'rejected',
            persisted: false,
          });
    }
    if (!exclusive) {
      for (const result of [win, loss, advance, abandon, plate, reserve])
        expect(result).toMatchObject({
          lockStatus: firstMode === 'none' ? 'unavailable' : 'rejected',
          persistenceState: 'session_only',
          persisted: false,
        });
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(storage.removeItem).not.toHaveBeenCalled();
    }
  });
});
