import { describe, expect, it } from 'vitest';
import { createDailyBreachDefinition } from '../../campaign/dailyChallenge';
import {
  SCORING_RULESET_VERSION,
  STAGES,
  createDefaultRunConfig,
  type StageId,
} from '../../content/campaign';
import {
  DEBUG_RUN_STORAGE_KEY,
  RUN_STORAGE_KEY_V2,
  STORAGE_KEY,
  type CampaignSaveV2,
  clearAllSaveData,
  createDefaultCampaignSaveV2,
  createMemoryStorageLockProvider,
} from '../../storage/saveStore';
import {
  DEBUG_DAMAGE_CASES,
  DEBUG_SPAWN_OPTIONS,
  DEBUG_WEAPON_OPTIONS,
  buildDebugReproPayload,
  getStageBeatCount,
  getStageDebugPhases,
} from '../../debug/scenarios';
import { M1CoreSimulation } from '../m1Prototype';

const DT = 1 / 60;

describe('M1 评分漏洞止血、安全时间缩放、空档遥测与全 9 关 Debug 能力', () => {
  it('3-3 假 S 牌匾安全期额外左右滑动 20 秒不产生任何操作得分（dashScore === 0）', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 738343));
    sim.jumpToDebugPhase('encounter_p2', 738343);
    let snap = sim.getSnapshot();
    expect(snap.boss?.metaPlaque?.active).toBe(true);

    const scoreBefore = snap.score;
    const dashesBefore = snap.dashesUsed;
    const sealX = snap.boss!.metaPlaque!.sealX;
    let dir = 1;
    for (let t = 0; t < 60 * 20; t++) {
      // 在远离签字封印（sealX=±1.3，解锁需进入 |x - sealX| <= 0.65）的中线附近反复左右跨道触发滑步
      if (t % 40 === 0) dir = -dir;
      const safeX = dir > 0 ? (sealX > 0 ? 0.55 : -0.55) : (sealX > 0 ? -1.4 : 1.4);
      sim.setTargetX(safeX);
      snap = sim.step(DT).snapshot;
    }

    expect(snap.boss?.metaPlaque?.active).toBe(true);
    expect(snap.dashesUsed).toBeGreaterThan(dashesBefore + 5);
    expect(snap.telemetry.scoreBreakdown.dashScore).toBe(0);
    expect(snap.telemetry.scoreBreakdown.emptyDashPenalty).toBe(0);
    expect(snap.score).toBe(scoreBefore);
  });

  it('2-3 多相位与多间隔机械盲滑的 S 率严格低于 5%', () => {
    const configs = [
      { periodTicks: 60, phaseOffset: 0 },
      { periodTicks: 52, phaseOffset: 15 },
      { periodTicks: 68, phaseOffset: 30 },
    ] as const;
    const cores = ['missile_turrets', 'courier_afterimage', 'heavy_mech_flak'] as const;
    const syns = ['chain_overload', 'twin_barrages', 'aegis_overdrive'] as const;

    let totalRuns = 0;
    let sRankCount = 0;
    for (const cfg of configs) {
      for (let i = 0; i < 18; i++) {
        totalRuns += 1;
        const sim = new M1CoreSimulation(createDefaultRunConfig('2-3', 'engineers', 320000 + i * 29 + cfg.phaseOffset));
        sim.startRun();
        let snap = sim.getSnapshot();
        let dir = 1;
        for (let t = 0; t < 60 * 220 && snap.status !== 'victory' && snap.status !== 'defeat'; t++) {
          if (snap.status === 'choosing') {
            sim.selectProtocol(snap.checkpointTier === 1 ? cores[i % 3]! : syns[Math.floor(i / 3) % 3]!);
          }
          const phase = (t + cfg.phaseOffset) % cfg.periodTicks;
          if (phase < 10) sim.applyViewportSwipeDelta(dir * 19, 390, '48', 0);
          if (phase === 10) dir = -dir;
          snap = sim.step(DT).snapshot;
        }
        expect(snap.telemetry.scoreBreakdown.dashScore).toBe(0);
        if (snap.status === 'victory' && snap.rank === 'S') {
          sRankCount += 1;
        }
      }
    }
    expect(sRankCount / totalRuns).toBeLessThan(0.05);
  }, 20_000);

  it('安全时间缩放：200ms 短卡顿在 2x 下不误触发 0.35s 后台保护，真实 400ms 后台恢复仍限幅单步', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 404101));
    sim.startRun();
    sim.setDebugTimeScale(2);

    // 真实墙钟 0.2s（<= 0.35s），2x 倍速等效 0.4s -> 严格推进 24 个固定逻辑步
    const afterHitch = sim.step(0.2).snapshot;
    expect(afterHitch.debugTainted).toBe(true);
    expect(afterHitch.telemetry.tick).toBe(24);

    // 真实墙钟 0.4s（> 0.35s 后台切回），即使处于 2x 倍速也必须严格限幅为单步 +1 tick
    const afterResume = sim.step(0.4).snapshot;
    expect(afterResume.telemetry.tick).toBe(25);
  });

  it('安全时间缩放：0.5x / 1x / 2x 在相同逻辑 tick 数下结果逐字段一致', () => {
    const runAtScale = (scale: 0.5 | 1 | 2) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('2-1', 'electricians', 404101));
      sim.startRun();
      sim.setDebugTimeScale(scale);
      // 总计推进 120 个固定 tick（2.0s 逻辑时长）
      const frameDt = DT;
      const frames = Math.round(120 / scale);
      let snap = sim.getSnapshot();
      for (let f = 0; f < frames; f++) {
        snap = sim.step(frameDt).snapshot;
      }
      return {
        tick: snap.telemetry.tick,
        scrollDistance: Number(snap.scrollDistance.toFixed(4)),
        kills: snap.kills,
        troopCount: snap.troopCount,
        score: snap.score,
        playerX: Number(snap.playerX.toFixed(4)),
      };
    };

    const base = runAtScale(1);
    expect(base.tick).toBe(120);
    expect(runAtScale(0.5)).toEqual(base);
    expect(runAtScale(2)).toEqual(base);
  });

  it('stepSingleDebugTick 严格推进 1 个逻辑 tick 并保持 paused 状态', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'couriers', 404101));
    sim.startRun();
    sim.step(DT * 10);
    const before = sim.getSnapshot();
    sim.togglePause();

    const stepped = sim.stepSingleDebugTick().snapshot;
    expect(stepped.debugTainted).toBe(true);
    expect(stepped.status).toBe('paused');
    expect(stepped.telemetry.tick).toBe(before.telemetry.tick + 1);
    expect(sim.getLogicalClockSec()).toBeCloseTo(11 * DT, 6);
  });

  it('全部 9 个关卡的动态阶段直达与波次直达均可合法进入且锁定 debugTainted', () => {
    for (const stage of STAGES) {
      const phases = getStageDebugPhases(stage.id);
      expect(phases.length).toBeGreaterThanOrEqual(3);
      for (const preset of phases) {
        const sim = new M1CoreSimulation(createDefaultRunConfig(stage.id, 'engineers', 404101));
        sim.jumpToDebugPhase(preset.id, 404101);
        const snap = sim.getSnapshot();
        expect(snap.debugTainted, `${stage.id} ${preset.id}`).toBe(true);
        if (preset.id === 'checkpoint_1' || preset.id === 'checkpoint_2') {
          expect(snap.status).toBe('choosing');
        } else {
          expect(snap.status).toBe('playing');
          expect(snap.boss?.active, `${stage.id} ${preset.id} 应激活关底遭遇`).toBe(true);
          if (preset.id === 'omni_rings') {
            expect(snap.boss?.dataRings?.length).toBe(4);
            expect(snap.boss?.metaPlaque?.active).toBe(false);
          }
          if (preset.id === 'encounter_p3' && stage.id === '3-3') {
            expect(snap.boss?.masterSwitch?.active).toBe(true);
          }
        }
      }

      const beatCount = getStageBeatCount(stage.id);
      const beatSim = new M1CoreSimulation(createDefaultRunConfig(stage.id, 'engineers', 404101));
      beatSim.jumpToDebugBeat(beatCount - 1);
      const beatSnap = beatSim.getSnapshot();
      expect(beatSnap.debugTainted).toBe(true);
      expect(beatSnap.status).toBe('playing');
      expect(beatSnap.scrollDistance).toBeGreaterThan(0);
    }
  });

  it('沙盒能力覆盖 7 武器切换、兵力机甲阈值、4 联模拟受击、全 17 种刷怪/机关与复现 JSON', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('2-2', 'electricians', 404901));
    sim.startRun();

    // 7 武器全切换
    for (const w of DEBUG_WEAPON_OPTIONS) {
      sim.debugSetWeapon(w.id);
      expect(sim.getSnapshot().weaponId).toBe(w.id);
    }

    // 兵力与机甲阈值（17 步兵 / 18 单机甲 / 38 双机甲）
    sim.debugSetBuild(null, null);
    sim.debugSetTroops(17);
    expect(sim.getSnapshot().formation.mechs).toBe(0);
    sim.debugSetTroops(18);
    expect(sim.getSnapshot().formation.mechs).toBe(1);
    sim.debugSetTroops(38);
    expect(sim.getSnapshot().formation.mechs).toBe(2);

    // 无敌模式下常规伤害被拦，但手动模拟受击 Case 可穿透验收
    sim.setDebugGodMode(true);
    for (const dc of DEBUG_DAMAGE_CASES) {
      const before = sim.getSnapshot();
      sim.debugTriggerDamageCase(dc.id);
      const after = sim.getSnapshot();
      if (dc.id === 'light_hit') {
        expect(after.damageTakenCount).toBe(before.damageTakenCount + 1);
      } else if (dc.id === 'heavy_hit') {
        expect(after.damageTakenCount).toBe(before.damageTakenCount + 1);
      } else if (dc.id === 'shield_block') {
        expect(after.aegisCharges).toBeLessThan(Math.max(1, before.aegisCharges));
      } else if (dc.id === 'estop_trigger') {
        expect(after.troopCount).toBe(3);
      }
    }

    // 17 种定点刷怪/机关均可正常生成并推进 1 步无异常
    for (const sp of DEBUG_SPAWN_OPTIONS) {
      sim.debugSpawnEntity(sp.id);
    }
    const stepped = sim.step(DT).snapshot;
    expect(stepped.debugTainted).toBe(true);
    expect(stepped.telemetry.logicalCounts.enemies).toBeGreaterThan(0);

    // 复现参数 JSON schema 完整
    const repro = buildDebugReproPayload(stepped, {
      timeScale: stepped.debugTimeScale,
      godMode: stepped.debugGodMode,
    });
    expect(repro.schema).toBe('overcontrol-debug-repro-v1');
    expect(repro.stageId).toBe('2-2');
    expect(repro.seed).toBe(404901);
    expect(repro.tick).toBe(stepped.telemetry.tick);
  });

  it('空档遥测准确统计跑图空档并在进入 Boss 后停止累加', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-1' as StageId, 'engineers', 404101));
    sim.startRun();
    sim.setDebugGodMode(true);
    for (let t = 0; t < 60 * 12; t++) {
      sim.step(DT);
    }
    const mid = sim.getSnapshot();
    expect(mid.telemetry.runElapsedSec).toBeGreaterThan(10);
    expect(mid.telemetry.downtimeRatio).toBeGreaterThanOrEqual(0);
    expect(mid.telemetry.downtimeRatio).toBeLessThanOrEqual(1);

    // 跳转 Boss 战后跑 2 秒，runElapsedSec 与 downtimeSec 均不增长
    sim.jumpToDebugPhase('encounter_p1', 404101);
    const bossStart = sim.getSnapshot().telemetry;
    for (let t = 0; t < 60 * 2; t++) {
      sim.step(DT);
    }
    const bossLater = sim.getSnapshot().telemetry;
    expect(bossLater.runElapsedSec).toBe(bossStart.runElapsedSec);
    expect(bossLater.downtimeSec).toBe(bossStart.downtimeSec);
  });

  it('0.5x 倍速下跨 20Hz / 60Hz 输入时间戳与模拟时钟对齐，同时间滑动得到一致站位', () => {
    const runAtFps = (fps: 20 | 60) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 404101));
      sim.startRun();
      sim.setDebugTimeScale(0.5);
      const frameDt = 1 / fps;
      let t = 0;
      let injected = false;
      while (t < 0.1 - 1e-9) {
        const nextT = Math.min(0.1, t + frameDt);
        if (!injected && nextT >= 0.085 - 1e-9) {
          injected = true;
          sim.applyViewportSwipeDelta(-160, 390, '48', 0.085 - t);
        }
        sim.step(nextT - t);
        t = nextT;
      }
      const snap = sim.getSnapshot();
      return { tick: snap.telemetry.tick, playerX: Number(snap.playerX.toFixed(5)) };
    };

    const at20 = runAtFps(20);
    const at60 = runAtFps(60);
    expect(at20.tick).toBe(3);
    expect(at60.tick).toBe(3);
    expect(at20.playerX).toBe(at60.playerX);
  });

  it('VOLT-02 二阶段切向未破涡轮判定为有效滑步，不计入 emptyDashes', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('2-3', 'engineers', 404101));
    sim.jumpToDebugPhase('encounter_p2', 404101);
    sim.setTargetX(-1.6);
    for (let i = 0; i < 30; i++) sim.step(DT);
    const before = sim.getSnapshot();
    expect(before.boss?.bossKind).toBe('volt02');
    expect(before.boss?.phase).toBe(2);
    expect(before.boss?.capRightBroken).toBe(false);
    const emptyBefore = before.telemetry.scoreBreakdown.emptyDashes;

    // 从左侧切向右涡轮
    sim.setTargetX(1.65);
    for (let i = 0; i < 30; i++) sim.step(DT);
    const after = sim.getSnapshot();
    expect(after.currentLane).toBe(1);
    expect(after.telemetry.scoreBreakdown.emptyDashes).toBe(emptyBefore);
  });

  it('苏念自动接力破幻不白送玩家战术分，玩家主动破幻正常计入战术分', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-2', 'engineers', 404101));
    sim.startRun();
    sim.setDebugGodMode(true);
    sim.debugSpawnEntity('mirage_gate');
    const before = sim.getSnapshot();
    const tacBefore = before.telemetry.scoreBreakdown.tacticalScore;

    // 触发苏念接力自动显形（不射击直接破幻）
    const disguisedCount = before.gates.filter((g) => !g.consumed && g.revealState === 'disguised').length;
    expect(disguisedCount).toBeGreaterThanOrEqual(1);
    const internal = sim as unknown as { relay: (hero: 'sunian') => void };
    internal.relay('sunian');
    const afterSunian = sim.getSnapshot();
    expect(afterSunian.miragesRevealed).toBe(before.miragesRevealed + disguisedCount);
    expect(afterSunian.telemetry.scoreBreakdown.tacticalScore).toBe(tacBefore);
  });

  it('每日异常 challengeId 携带独立评分规则版本以隔离新旧评分成绩且保留当日确定性题目', () => {
    const daily = createDailyBreachDefinition('2026-12-16');
    expect(SCORING_RULESET_VERSION).toBe('s2');
    expect(daily.challengeId).toContain(`-${SCORING_RULESET_VERSION}`);
    expect(daily.seed).toBe(963115);
    expect(daily.stageId).toBe('3-3');
  });

  it('检查站 2 直达跳清历史波次，波次直达不重复叠加开局实体，切核心同步机甲状态，免伤阶段不误改血量', () => {
    // 1) 检查站 2 选完协同后不一次倾泻历史波次
    const cpSim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 404101));
    cpSim.openCheckpointPreview(404101, 2);
    expect(cpSim.getSnapshot().status).toBe('choosing');
    cpSim.selectProtocol('chain_overload');
    for (let i = 0; i < 6; i++) cpSim.step(DT);
    const cpSnap = cpSim.getSnapshot();
    expect(cpSnap.enemies.length).toBeLessThan(35);
    expect(cpSnap.gates.length).toBeLessThan(8);
    expect(cpSnap.props.length).toBeLessThan(10);

    // 2) 波次直达 W1 不重复叠加开局实体
    const normal = new M1CoreSimulation(createDefaultRunConfig('2-3', 'engineers', 404101));
    normal.startRun();
    const normalSnap = normal.getSnapshot();
    const beat1 = new M1CoreSimulation(createDefaultRunConfig('2-3', 'engineers', 404101));
    beat1.jumpToDebugBeat(0);
    const beat1Snap = beat1.getSnapshot();
    expect(beat1Snap.enemies.length).toBe(normalSnap.enemies.length);
    expect(beat1Snap.gates.length).toBe(normalSnap.gates.length);

    // 3) 重装机甲切到残影流派在 8 兵下立即撤回保底机甲
    const buildSim = new M1CoreSimulation(createDefaultRunConfig('1-2', 'engineers', 404101));
    buildSim.startRun();
    buildSim.debugSetTroops(8);
    buildSim.debugSetBuild('heavy_mech_flak', null);
    expect(buildSim.getSnapshot().formation.mechs).toBe(1);
    buildSim.debugSetBuild('courier_afterimage', null);
    expect(buildSim.getSnapshot().formation.mechs).toBe(0);
    for (let i = 0; i < 32; i++) buildSim.step(DT);
    expect(buildSim.getSnapshot().projectiles.some((p) => p.kind === 'mech')).toBe(false);

    // 4) 3-3 假牌匾免伤阶段点击急停模拟不提前篡改兵力与急停次数
    const plaqueSim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 404101));
    plaqueSim.jumpToDebugPhase('encounter_p2', 404101);
    plaqueSim.debugSetTroops(22);
    const beforePlaque = plaqueSim.getSnapshot();
    plaqueSim.debugTriggerDamageCase('estop_trigger');
    const afterPlaque = plaqueSim.getSnapshot();
    expect(afterPlaque.troopCount).toBe(beforePlaque.troopCount);
    expect(afterPlaque.estopCharges).toBe(beforePlaque.estopCharges);
    expect(afterPlaque.aegisCharges).toBe(beforePlaque.aegisCharges);
  });

  it('暂停状态刷怪与重置后即时遥测计数立即与逻辑实体对齐', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('2-1', 'electricians', 404101));
    // 重置后未 step 前即反映开局实体计数
    const initial = sim.getSnapshot();
    const initialAlive = initial.enemies.filter((e) => !e.dead).length;
    expect(initial.telemetry.logicalCounts.enemies).toBe(initialAlive);
    expect(initial.telemetry.activeTargetBreakdown.enemies).toBe(initialAlive);

    sim.startRun();
    sim.togglePause();
    const pausedBefore = sim.getSnapshot();
    sim.debugSpawnEntity('volt_leech');
    const pausedAfter = sim.getSnapshot();
    expect(pausedAfter.telemetry.logicalCounts.enemies).toBe(pausedBefore.telemetry.logicalCounts.enemies + 1);
    expect(pausedAfter.telemetry.activeTargetBreakdown.enemies).toBe(pausedBefore.telemetry.activeTargetBreakdown.enemies + 1);
  });

  it('无敌开关与 1.5x 伤害开关完全独立生效、不触发 debugTainted 且跨关保留，支持设置页一键清除档案', async () => {
    const baseSim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 404101));
    baseSim.startRun();
    for (let i = 0; i < 12; i++) baseSim.step(DT);
    const baseDmg = baseSim.getSnapshot().projectiles.find((p) => p.source === 'player')?.damage ?? 0;
    expect(baseDmg).toBeGreaterThan(0);

    // 仅开启 1.5x 伤害：不污染正式写档，不开启无敌
    const boostSim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 404101));
    boostSim.startRun();
    boostSim.setDebugDamageBoost(true);
    for (let i = 0; i < 12; i++) boostSim.step(DT);
    const boostSnap = boostSim.getSnapshot();
    expect(boostSnap.debugDamageBoost).toBe(true);
    expect(boostSnap.debugGodMode).toBe(false);
    expect(boostSnap.debugTainted).toBe(false);
    const boostedDmg = boostSnap.projectiles.find((p) => p.source === 'player')?.damage ?? 0;
    expect(boostedDmg).toBeCloseTo(baseDmg * 1.5, 5);

    // 仅开启无敌：不污染正式写档，不开启 1.5x 伤害
    const godSim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 404101));
    godSim.startRun();
    godSim.setDebugGodMode(true);
    for (let i = 0; i < 12; i++) godSim.step(DT);
    const godSnap = godSim.getSnapshot();
    expect(godSnap.debugGodMode).toBe(true);
    expect(godSnap.debugDamageBoost).toBe(false);
    expect(godSnap.debugTainted).toBe(false);
    const godDmg = godSnap.projectiles.find((p) => p.source === 'player')?.damage ?? 0;
    expect(godDmg).toBeCloseTo(baseDmg, 5);

    // 切下一关或重开时保持用户手动打开的状态，直到显式关闭
    boostSim.reset('playing', createDefaultRunConfig('1-2', 'engineers', 404102));
    expect(boostSim.getSnapshot().debugDamageBoost).toBe(true);
    expect(boostSim.getSnapshot().debugTainted).toBe(false);
    boostSim.setDebugDamageBoost(false);
    expect(boostSim.getSnapshot().debugDamageBoost).toBe(false);

    // 清除全部本地档案：清空主档、旧档和断点键并恢复全新初始进度（保留音量设置）
    const removedKeys: string[] = [];
    const dirtySave = {
      ...createDefaultCampaignSaveV2(),
      completedStages: ['1-1', '1-2'] as StageId[],
      unlockedStages: ['1-1', '1-2', '1-3'] as StageId[],
      offlineScrap: 320,
      settings: { bgmVolume: 0.25, sfxVolume: 0.5, voiceVolume: 0.75, hapticsEnabled: true, ecoMode: true },
    };
    let disk: CampaignSaveV2 = dirtySave;
    const clearedRes = await clearAllSaveData(dirtySave, {
      lockProvider: createMemoryStorageLockProvider(),
      readBackSave: () => disk,
      persistSave: (next) => {
        disk = next;
        return true;
      },
      loadRun: () => null,
      removeKey: (k) => removedKeys.push(k),
    });
    expect(clearedRes.cleared).toBe(true);
    expect(removedKeys).toEqual([STORAGE_KEY, RUN_STORAGE_KEY_V2, DEBUG_RUN_STORAGE_KEY]);
    expect(disk).toEqual(clearedRes.next);
    expect(clearedRes.next.completedStages).toEqual([]);
    expect(clearedRes.next.unlockedStages).toEqual(['1-1']);
    expect(clearedRes.next.offlineScrap).toBe(0);
    expect(clearedRes.next.campaignProgress).toBeNull();
    expect(clearedRes.next.settings.bgmVolume).toBe(0.25);
  });
});
