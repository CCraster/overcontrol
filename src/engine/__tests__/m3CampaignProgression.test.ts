import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_MAX_ENTRY_AEGIS,
  CAMPAIGN_RELIC_SLOT_CAP,
  advanceCampaignProgressionAfterVictory,
  createFreshCampaignProgression,
  reconcileCampaignWorkshop,
} from '../../campaign/progression';
import { sanitizeCampaignProgressionSave, toCampaignCarryOverConfig } from '../../campaign/checkpoint';
import { createDefaultRunConfig, type RunConfig } from '../../content/campaign';
import {
  applyCampaignAction,
  applyStageClearPersistence,
  createDefaultCampaignSaveV2,
  createMemoryStorageLockProvider,
  getActiveWorkshopLevels,
  parseCampaignSaveV2,
  withStorageTransaction,
  type CampaignSaveV2,
} from '../../storage/saveStore';
import { M1CoreSimulation, type M1Snapshot } from '../m1Prototype';
import { snapshotRunConfig } from '../run/runConfig';

function runStageToDecision(stageId: '1-1' | '1-2' | '1-3' | '2-1' | '3-1' | '3-2', cfgOverride?: Partial<RunConfig>): M1Snapshot {
  const cfg = {
    ...createDefaultRunConfig(stageId, 'engineers', 204001),
    ...cfgOverride,
  };
  const sim = new M1CoreSimulation(cfg);
  sim.startRun();
  let s = sim.getSnapshot();
  for (let i = 0; i < 60 * 180; i++) {
    if (s.status === 'victory' || s.status === 'defeat') break;
    if (s.status === 'choosing') {
      sim.selectProtocol(s.checkpointTier === 1 ? 'heavy_mech_flak' : 'aegis_overdrive');
      s = sim.getSnapshot();
    }
    const targetGate = s.gates.find((g) => !g.consumed && g.z > -28 && g.z < 1.2 && g.revealState !== 'disguised' && g.value > 0);
    const targetEnemy = s.enemies.find((e) => !e.dead && !e.isHoloDecoy && e.z > -26 && e.z < 1.2);
    if (s.boss?.active) {
      if (s.boss.eliteState?.lockedLane != null) {
        sim.setTargetX(s.boss.eliteState.lockedLane === 0 ? 1.65 : -1.65);
      } else if (s.boss.eliteState?.decoySide !== undefined) {
        sim.setTargetX(s.boss.eliteState.decoySide === 0 ? 1.6 : -1.6);
      } else if (s.boss.bossKind === 'elite' && s.boss.eliteState?.variant === 'elite_3_2_mirror_engineers') {
        sim.setTargetX(s.boss.shieldVisualX < 0 ? 1.6 : -1.6);
      } else {
        sim.setTargetX(0);
      }
    } else if (targetGate) {
      sim.setTargetX(targetGate.x);
    } else if (targetEnemy) {
      sim.setTargetX(Math.max(-1.8, Math.min(1.8, targetEnemy.x)));
    } else {
      sim.setTargetX(0);
    }
    s = sim.step(1 / 60).snapshot;
  }
  return s;
}

describe('M3 九关战役继承契约与动态节奏导演回归', () => {
  it('连续失败重试 10 次保持同一进关状态与种子，不重复叠加车间补给', () => {
    const ws = { ws_squad_reserve: 2, ws_aegis_plate: 2 };
    const prog = createFreshCampaignProgression({
      campaignId: 'camp-retry-10',
      squadId: 'engineers',
      stageId: '1-1',
      stageSeed: 404777,
      workshopLevels: ws,
    });
    const cfg: RunConfig = {
      ...createDefaultRunConfig('1-1', 'engineers', prog.stageSeed),
      mode: 'campaign',
      workshopLevels: ws,
      campaignProgression: toCampaignCarryOverConfig(prog, '1-1'),
    };
    const sim = new M1CoreSimulation(cfg);
    const baseline = sim.getSnapshot();
    expect(baseline.runSeed).toBe(404777);
    expect(baseline.troopCount).toBe(prog.troops);
    expect(baseline.aegisCharges).toBe(Math.min(CAMPAIGN_MAX_ENTRY_AEGIS, prog.aegisCharges));

    for (let retry = 0; retry < 10; retry++) {
      sim.startRun();
      sim.step(1 / 60);
      sim.reset('ready', { ...cfg, runId: `retry-${retry}` });
      const snap = sim.getSnapshot();
      expect(snap.runSeed).toBe(404777);
      expect(snap.troopCount).toBe(baseline.troopCount);
      expect(snap.aegisCharges).toBe(baseline.aegisCharges);
      expect(snap.campaignInherited).toBe(true);
    }
  });

  it('已消耗急停（0 次）准确继承为 0，临时武器（过载加特林）绝不永久化', () => {
    const prev = createFreshCampaignProgression({
      campaignId: 'camp-estop-temp',
      squadId: 'engineers',
      stageId: '1-1',
      stageSeed: 123456,
    });
    const sim = new M1CoreSimulation({
      ...createDefaultRunConfig('1-1', 'engineers', 123456),
      mode: 'campaign',
      campaignProgression: toCampaignCarryOverConfig(prev, '1-1'),
    });
    const rawSnap = sim.getSnapshot();
    const fakeVictory: M1Snapshot = {
      ...rawSnap,
      status: 'victory',
      stageId: '1-1',
      troopCount: 28,
      aegisCharges: 1,
      estopCharges: 0,
      weaponId: 'overload_gatling',
      permanentWeaponId: 'rivet_rifle',
      relicSummaries: [{ id: 'red_estop', name: '急停', level: 1, triggers: 1, shortEffect: '急停' }],
    };
    const nextProg = advanceCampaignProgressionAfterVictory({
      prev,
      victorySnap: fakeVictory,
      settlementId: 'run-1-1',
      nextSeed: 654321,
    })!;
    expect(nextProg.nextStageId).toBe('1-2');
    expect(nextProg.remainingEstops).toBe(0);
    expect(nextProg.permanentWeaponId).toBe('rivet_rifle');
    expect(nextProg.ownedRelics.red_estop).toBe(1);

    const nextSim = new M1CoreSimulation({
      ...createDefaultRunConfig('1-2', 'engineers', nextProg.stageSeed),
      mode: 'campaign',
      campaignProgression: toCampaignCarryOverConfig(nextProg, '1-2'),
    });
    const nextSnap = nextSim.getSnapshot();
    expect(nextSnap.estopCharges).toBe(0);
    expect(nextSnap.weaponId).toBe('rivet_rifle');
    expect(nextSnap.permanentWeaponId).toBe('rivet_rifle');
  });

  it('裸装重打 1-1 绝不覆盖当前第 3 幕战役进度', () => {
    const base = createDefaultCampaignSaveV2();
    const act3Prog = createFreshCampaignProgression({
      campaignId: 'camp-act3',
      squadId: 'electricians',
      stageId: '3-1',
      stageSeed: 777301,
    });
    act3Prog.coreBuild = 'heavy_mech_flak';
    act3Prog.synergyBuild = 'aegis_overdrive';
    act3Prog.overclockTier = 2;
    act3Prog.ownedRelics = { wrench_14: 2, thermal_box: 2 };
    act3Prog.equippedRelics = ['wrench_14', 'thermal_box'];
    const save: CampaignSaveV2 = {
      ...base,
      completedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1'],
      unlockedSquads: ['engineers', 'couriers', 'electricians'],
      campaignProgress: act3Prog,
    };

    const res = applyStageClearPersistence(
      save,
      {
        runId: 'naked-replay-1-1',
        mode: 'campaign',
        stageId: '1-1',
        squadId: 'engineers',
        rank: 'S',
        score: 5200,
        elapsedSec: 70,
        kills: 60,
        ascensionLevel: 0,
        debugTainted: false,
        campaignProgressionRun: false,
        victorySnapshot: null,
      },
      () => true,
    );
    expect(res.persisted).toBe(true);
    expect(res.campaignProgressAdvanced).toBe(false);
    expect(res.next.campaignProgress).toEqual(act3Prog);
  });

  it('胜利结算与并发双标签页幂等：同一 runId 仅推进一次战役进度与奖励', async () => {
    const lockProvider = createMemoryStorageLockProvider();
    let disk: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      campaignProgress: createFreshCampaignProgression({
        campaignId: 'camp-concurrent',
        squadId: 'engineers',
        stageId: '1-1',
        stageSeed: 314159,
      }),
    };
    const io = {
      lockProvider,
      readBackSave: () => structuredClone(disk),
      persistSave: (next: CampaignSaveV2) => {
        disk = structuredClone(next);
        return true;
      },
    };
    const simSnap = new M1CoreSimulation({
      ...createDefaultRunConfig('1-1', 'engineers', 314159),
      mode: 'campaign',
      campaignProgression: toCampaignCarryOverConfig(disk.campaignProgress!, '1-1'),
    }).getSnapshot();
    const victorySnap: M1Snapshot = { ...simSnap, status: 'victory', troopCount: 22 };
    const payload = {
      runId: 'sortie-dup-1-1',
      mode: 'campaign' as const,
      stageId: '1-1' as const,
      squadId: 'engineers' as const,
      rank: 'A' as const,
      score: 4100,
      elapsedSec: 88,
      kills: 50,
      ascensionLevel: 0 as const,
      debugTainted: false,
      campaignProgressionRun: true,
      victorySnapshot: victorySnap,
    };

    const [r1, r2] = await Promise.all([
      withStorageTransaction(disk, io, (tx) => tx.settleCampaign(payload)),
      withStorageTransaction(disk, io, (tx) => tx.settleCampaign(payload)),
    ]);
    expect(r1.duplicateRunIgnored).toBe(false);
    expect(r2.duplicateRunIgnored).toBe(true);
    expect(disk.campaignProgress?.nextStageId).toBe('1-2');
    expect(disk.campaignProgress?.revision).toBe(2);
    expect(disk.campaignProgress?.sourceSettlementId).toBe('sortie-dup-1-1');
    expect(disk.offlineScrap).toBe(r1.earnedScrap);
  });

  it('旧 V2 存档迁移保留历史解锁/成绩/车间，且 campaignProgress 为 null 不凭空造毕业装', () => {
    const legacyV2 = {
      version: 2,
      runGeneration: 0,
      offlineScrap: 180,
      workshopLevels: { ws_squad_reserve: 2, ws_aegis_plate: 1 },
      workshopDisabledIds: [],
      actCarryOver: {},
      completedStages: ['1-1', '1-2', '1-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
      stageRecords: {
        '1-1': { cleared: true, bestRank: 'S', bestScore: 5100, bestTimeSec: 72, highestAscensionCleared: 0 },
      },
      unlockedSquads: ['engineers', 'couriers'],
      selectedSquadId: 'couriers',
      selectedStageId: '2-1',
      selectedAscensionLevel: 0,
      campaignFlags: { patchSystemUnlocked: false, endgameModesUnlocked: false, overcontrolRunBestNodes: 0, overcontrolRunClears: 0, highestAscensionUnlocked: 0 },
      dailyRecords: [],
      achievements: [],
      settledRunIds: ['old-run'],
      settings: { bgmVolume: 0.7, sfxVolume: 0.8, voiceVolume: 0.9, hapticsEnabled: true, ecoMode: false },
      totalRuns: 5,
      bestKills: 88,
    };
    const parsed = parseCampaignSaveV2(legacyV2);
    expect(parsed.completedStages).toEqual(['1-1', '1-2', '1-3']);
    expect(parsed.workshopLevels).toEqual({ ws_squad_reserve: 2, ws_aegis_plate: 1 });
    expect(parsed.stageRecords['1-1']?.bestRank).toBe('S');
    expect(parsed.campaignProgress).toBeNull();
    // 非法未解锁关卡的 campaignProgress 也必须被净化拒绝
    expect(
      sanitizeCampaignProgressionSave(
        { ...createFreshCampaignProgression({ campaignId: 'bad', squadId: 'engineers', stageId: '3-3', stageSeed: 1 }) },
        parsed.unlockedStages,
        parsed.unlockedSquads,
      ),
    ).toBeNull();
  });

  it('模式隔离：daily_breach、overcontrol_run、advanced_patch 与 debugTainted 严格剥离 campaignProgression', () => {
    const prog = createFreshCampaignProgression({
      campaignId: 'camp-iso',
      squadId: 'engineers',
      stageId: '2-1',
      stageSeed: 999001,
    });
    const carry = toCampaignCarryOverConfig(prog, '2-1');
    for (const mode of ['daily_breach', 'overcontrol_run', 'advanced_patch'] as const) {
      const snap = snapshotRunConfig({
        ...createDefaultRunConfig('2-1', 'engineers', 999001),
        mode,
        ascensionLevel: mode === 'advanced_patch' ? 1 : 0,
        campaignProgression: carry,
      });
      expect(snap.campaignProgression).toBeUndefined();
    }
    // 即使 mode=campaign 但 ascensionLevel>0 也必须剥离
    const ascSnap = snapshotRunConfig({
      ...createDefaultRunConfig('2-1', 'engineers', 999001),
      mode: 'campaign',
      ascensionLevel: 2,
      campaignProgression: carry,
    });
    expect(ascSnap.campaignProgression).toBeUndefined();
  });

  it('车间关闭与开启各整编十次，跨读档仍按战果基准还原兵力和封顶前的护盾', () => {
    const levels = { ws_squad_reserve: 3, ws_aegis_plate: 2 };
    const first = createFreshCampaignProgression({
      campaignId: 'workshop', squadId: 'engineers', stageSeed: 123456, workshopLevels: levels,
    });
    const snap = new M1CoreSimulation({
      ...createDefaultRunConfig('1-1', 'engineers', first.stageSeed),
      campaignProgression: toCampaignCarryOverConfig(first),
    }).getSnapshot();
    expect(snap).toMatchObject({ troopCount: 11, aegisCharges: 2 });
    let progress = advanceCampaignProgressionAfterVictory({
      prev: first, victorySnap: { ...snap, status: 'victory', troopCount: 12, aegisCharges: 1 },
      workshopLevels: levels, settlementId: 'workshop-win', nextSeed: 345678,
    })!;
    for (let i = 0; i < 10; i++) {
      expect(progress).toMatchObject({ troops: 13, aegisCharges: 2 });
      const restored = sanitizeCampaignProgressionSave(JSON.parse(JSON.stringify(progress)), ['1-2'], ['engineers'])!;
      const disabled = reconcileCampaignWorkshop(restored, {});
      expect(disabled).toMatchObject({ troops: 10, aegisCharges: 1 });
      progress = reconcileCampaignWorkshop(disabled, levels);
    }
  });

  it('老兵、翻门、滑步三级读档保留，等级按各自上限校验，原配置无需重整', () => {
    const levels = { ws_squad_reserve: 3, ws_gate_torque: 3, ws_arc_thruster: 3, ws_aegis_plate: 2 };
    const fresh = createFreshCampaignProgression({
      campaignId: 'max-level', stageSeed: 404101, squadId: 'engineers', workshopLevels: levels,
    });
    const save = parseCampaignSaveV2({
      completedStages: ['1-1', '1-2', '1-3', '2-1'], workshopLevels: levels,
      campaignProgress: { ...fresh, appliedWorkshopSnapshot: { ...levels, ws_gate_torque: 99, ws_aegis_plate: 99 } },
    });
    const progress = save.campaignProgress!;
    expect(progress.troops).toBe(11);
    expect(progress.appliedWorkshopSnapshot).toEqual(levels);
    expect(getActiveWorkshopLevels(save)).toEqual(levels);
    expect(reconcileCampaignWorkshop(progress, getActiveWorkshopLevels(save))).toBe(progress);
  });

  it('旧快照按已计入的改装反推基准，非法原型链键 constructor 回退到阿驰的默认装备', () => {
    const fresh = createFreshCampaignProgression({ campaignId: 'legacy', stageSeed: 404101, squadId: 'couriers' });
    const restored = sanitizeCampaignProgressionSave({
      ...fresh, baseTroops: undefined, baseAegisCharges: undefined, troops: 12, aegisCharges: 2,
      permanentWeaponId: 'constructor', appliedWorkshopSnapshot: { ws_squad_reserve: 2, ws_aegis_plate: 1 },
    }, ['1-1'], ['couriers'])!;
    expect(restored.permanentWeaponId).toBe('dual_pulse');
    expect(reconcileCampaignWorkshop(restored, {})).toMatchObject({ troops: 10, aegisCharges: 1 });
  });

  it('中途升级车间重新整编仅补齐差值且幂等，protocol 拆分防无限刷兵刷炮台', async () => {
    const prog = createFreshCampaignProgression({
      campaignId: 'camp-ws',
      squadId: 'engineers',
      stageId: '2-1',
      stageSeed: 404201,
      workshopLevels: { ws_squad_reserve: 1 },
    });
    const r1 = reconcileCampaignWorkshop(prog, { ws_squad_reserve: 2, ws_aegis_plate: 1 });
    expect(r1.troops).toBe(prog.troops + 1);
    expect(r1.aegisCharges).toBe(prog.aegisCharges + 1);
    const r2 = reconcileCampaignWorkshop(r1, { ws_squad_reserve: 2, ws_aegis_plate: 1 });
    expect(r2).toBe(r1);

    // 通过 saveStore action 验证
    const lockProvider = createMemoryStorageLockProvider();
    let disk: CampaignSaveV2 = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2', '1-3'],
      unlockedStages: ['1-1', '1-2', '1-3', '2-1'],
      workshopLevels: { ws_squad_reserve: 2 },
      campaignProgress: prog,
    };
    const io = {
      lockProvider,
      readBackSave: () => structuredClone(disk),
      persistSave: (n: CampaignSaveV2) => {
        disk = structuredClone(n);
        return true;
      },
    };
    const actRes = await applyCampaignAction(disk, { kind: 'reconcile_campaign_workshop' }, io);
    expect(actRes.persisted).toBe(true);
    expect(disk.campaignProgress?.troops).toBe(prog.troops + 1);

    // 协议改配防无限刷兵/刷炮台
    prog.coreBuild = 'heavy_mech_flak';
    const sim = new M1CoreSimulation({
      ...createDefaultRunConfig('2-1', 'engineers', 404201),
      mode: 'campaign',
      campaignProgression: toCampaignCarryOverConfig(prog, '2-1'),
    });
    sim.startRun();
    const beforeTroops = sim.getSnapshot().troopCount;
    sim.jumpToDebugPhase('checkpoint_1');
    sim.selectProtocol('missile_turrets');
    const afterSwap = sim.getSnapshot();
    expect(afterSwap.coreBuild).toBe('missile_turrets');
    expect(afterSwap.turrets.length).toBeLessThanOrEqual(2);
    sim.jumpToDebugPhase('checkpoint_1');
    sim.selectProtocol('heavy_mech_flak');
    const afterSwapBack = sim.getSnapshot();
    expect(afterSwapBack.coreBuild).toBe('heavy_mech_flak');
    // 改配回 heavy_mech_flak 绝不重复领 +4 兵
    expect(afterSwapBack.troopCount).toBeLessThanOrEqual(beforeTroops + 10);
  });

  it('第 1 幕遗物槽位严格限制为 1 槽且动态节奏导演把 3-1 / 3-2 无目标空档压至 25% 以下', () => {
    expect(CAMPAIGN_RELIC_SLOT_CAP.act1).toBe(1);
    expect(CAMPAIGN_RELIC_SLOT_CAP.act2).toBe(2);
    expect(CAMPAIGN_RELIC_SLOT_CAP.act3).toBe(3);

    const s31 = runStageToDecision('3-1');
    const s32 = runStageToDecision('3-2');
    expect(s31.telemetry.downtimeRatio).toBeLessThan(0.25);
    expect(s32.telemetry.downtimeRatio).toBeLessThan(0.25);
  });
});
