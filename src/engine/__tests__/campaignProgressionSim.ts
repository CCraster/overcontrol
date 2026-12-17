/**
 * M3 方案 B 九关战役继承数值压力模拟（2700 路：3 小队 × 3 核心 × 3 协同 × 100 种子）。
 * 运行：npx vite-node src/engine/__tests__/campaignProgressionSim.ts
 * 可选：N=100 WORKSHOP=0|1|both THREADS=16
 */
import { decideBlindV2Target as decideTarget } from './battleTactics';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { buildSync } from 'esbuild';
import {
  M1CoreSimulation,
  type M1CoreBuildId,
  type M1SynergyId,
} from '../m1Prototype';
import {
  STAGES,
  WORKSHOP_UPGRADE_CONFIGS,
  createDefaultRunConfig,
  type PlayableSquadId,
  type StageId,
  type WorkshopUpgradeId,
} from '../../content/campaign';
import {
  advanceCampaignProgressionAfterVictory,
  createFreshCampaignProgression,
  type CampaignProgressionSaveV1,
} from '../../campaign/progression';
import { toCampaignCarryOverConfig } from '../../campaign/checkpoint';

const DT = 1 / 60;
const CORES: readonly M1CoreBuildId[] = ['missile_turrets', 'courier_afterimage', 'heavy_mech_flak'];
const SYNERGIES: readonly M1SynergyId[] = ['chain_overload', 'twin_barrages', 'aegis_overdrive'];
const SQUADS: readonly PlayableSquadId[] = ['engineers', 'couriers', 'electricians'];
const STAGE_IDS: readonly StageId[] = STAGES.map((s) => s.id);
const MAX_WORKSHOP = Object.fromEntries(
  WORKSHOP_UPGRADE_CONFIGS.map((u) => [u.id, u.maxLevel]),
) as Partial<Record<WorkshopUpgradeId, number>>;

function median(vals: number[]): number {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1]! + s[m]!) / 2 : s[m]!;
}

interface StageTrace {
  stageId: StageId;
  win: boolean;
  entryTroops: number;
  exitTroops: number;
  elapsed: number;
  bossActive: number;
  downtimeRatio: number;
  relicCount: number;
  maxed3Relics: boolean;
  overclockTier: number;
  rank: string;
}

interface RouteJob {
  seed: number;
  squadIdx: number;
  coreIdx: number;
  synergyIdx: number;
  withWorkshop: boolean;
}

interface RouteOutcome {
  squadIdx: number;
  coreIdx: number;
  synergyIdx: number;
  withWorkshop: boolean;
  fullClear: boolean;
  stages: StageTrace[];
}

function runRoute(job: RouteJob): RouteOutcome {
  const squad = SQUADS[job.squadIdx]!;
  const core = CORES[job.coreIdx]!;
  const synergy = SYNERGIES[job.synergyIdx]!;
  const ws = job.withWorkshop ? MAX_WORKSHOP : {};

  let progress: CampaignProgressionSaveV1 | null = createFreshCampaignProgression({
    campaignId: `sim-${job.seed}-${job.squadIdx}-${job.coreIdx}-${job.synergyIdx}`,
    squadId: squad,
    stageId: '1-1',
    stageSeed: job.seed,
    workshopLevels: ws,
  });

  const traces: StageTrace[] = [];
  let fullClear = false;

  for (let idx = 0; idx < STAGE_IDS.length; idx++) {
    if (!progress) break;
    const stageId = STAGE_IDS[idx]!;
    const carry = toCampaignCarryOverConfig(progress, stageId);
    const cfg = {
      ...createDefaultRunConfig(stageId, squad, progress.stageSeed),
      mode: 'campaign' as const,
      workshopLevels: ws,
      campaignProgression: carry,
    };
    const sim = new M1CoreSimulation(cfg);
    sim.startRun();
    let s = sim.getSnapshot();
    const entryTroops = s.troopCount;
    const mem = { switchExited: false };
    let bossTicks = 0;

    for (let tick = 0; tick < 60 * 240; tick++) {
      if (s.status === 'victory' || s.status === 'defeat') break;
      if (s.status === 'choosing') {
        if (s.pendingCrateChoice) sim.selectWeaponCrateOption('extract_module');
        else sim.selectProtocol(s.checkpointTier === 1 ? core : synergy);
        s = sim.getSnapshot();
      }
      if (s.boss?.phase === 1 || s.boss?.phase === 2 || s.boss?.phase === 3) bossTicks++;
      if (s.boss?.masterSwitch?.active && s.boss.masterSwitch.alignedAtCenter) {
        sim.setMasterSwitchPull(1, true);
      } else {
        const d = decideTarget(s, core, mem);
        if (d.dash) sim.nudgeTargetX(d.x >= s.playerX ? 1.8 : -1.8, sim.getExactInputClockSec());
        sim.setTargetX(d.x);
      }
      s = sim.step(DT).snapshot;
    }

    const win = s.status === 'victory';
    const maxedRelics = s.relicSummaries.filter((r) => r.level >= 2).length;
    traces.push({
      stageId,
      win,
      entryTroops,
      exitTroops: s.troopCount,
      elapsed: s.elapsed,
      bossActive: bossTicks * DT,
      downtimeRatio: s.telemetry.downtimeRatio,
      relicCount: s.relicSummaries.length,
      maxed3Relics: maxedRelics >= 3,
      overclockTier: s.campaignOverclockTier,
      rank: s.rank,
    });

    if (!win) break;
    if (stageId === '3-3') {
      fullClear = true;
      break;
    }
    progress = advanceCampaignProgressionAfterVictory({
      prev: progress,
      victorySnap: s,
      workshopLevels: ws,
      settlementId: `settle-${idx}`,
      nextSeed: job.seed + (idx + 1) * 7919,
    });
  }

  return {
    squadIdx: job.squadIdx,
    coreIdx: job.coreIdx,
    synergyIdx: job.synergyIdx,
    withWorkshop: job.withWorkshop,
    fullClear,
    stages: traces,
  };
}

function buildJobs(): RouteJob[] {
  const n = Number(process.env.N ?? 100);
  const wsMode = process.env.WORKSHOP ?? 'both';
  const flags = wsMode === '0' ? [false] : wsMode === '1' ? [true] : [false, true];
  const jobs: RouteJob[] = [];
  for (const withWorkshop of flags) {
    for (let i = 0; i < n; i++) {
      for (let squadIdx = 0; squadIdx < 3; squadIdx++) {
        for (let coreIdx = 0; coreIdx < 3; coreIdx++) {
          for (let synergyIdx = 0; synergyIdx < 3; synergyIdx++) {
            jobs.push({
              seed: 200000 + i * 131 + squadIdx * 17 + coreIdx * 5 + synergyIdx,
              squadIdx,
              coreIdx,
              synergyIdx,
              withWorkshop,
            });
          }
        }
      }
    }
  }
  return jobs;
}

function summarize(outcomes: RouteOutcome[], withWorkshop: boolean) {
  const group = outcomes.filter((o) => o.withWorkshop === withWorkshop);
  if (!group.length) return;
  const pct = (a: number, b: number) => (b ? Number(((100 * a) / b).toFixed(2)) : 0);
  const fullRate = pct(group.filter((o) => o.fullClear).length, group.length);
  const squadRates = [0, 1, 2].map((sq) => {
    const g = group.filter((o) => o.squadIdx === sq);
    return pct(g.filter((o) => o.fullClear).length, g.length);
  });
  const coreRates = [0, 1, 2].map((c) => {
    const g = group.filter((o) => o.coreIdx === c);
    return pct(g.filter((o) => o.fullClear).length, g.length);
  });

  console.log(
    JSON.stringify({
      label: withWorkshop ? 'MAX_WORKSHOP_9STAGE_CAMPAIGN' : 'NO_WORKSHOP_9STAGE_CAMPAIGN',
      routes: group.length,
      fullClearPct: fullRate,
      squadRates,
      squadSpread: Number((Math.max(...squadRates) - Math.min(...squadRates)).toFixed(2)),
      coreRates,
      coreSpread: Number((Math.max(...coreRates) - Math.min(...coreRates)).toFixed(2)),
    }),
  );

  for (const stId of STAGE_IDS) {
    const rows = group.flatMap((o) => o.stages.filter((t) => t.stageId === stId));
    const wins = rows.filter((r) => r.win);
    console.log(
      JSON.stringify({
        ws: withWorkshop ? 1 : 0,
        stage: stId,
        reached: rows.length,
        clearPct: pct(wins.length, rows.length),
        sRatePct: pct(wins.filter((w) => w.rank === 'S').length, wins.length),
        entryTroopsMed: median(rows.map((r) => r.entryTroops)),
        exitTroopsMed: median(wins.map((r) => r.exitTroops)),
        elapsedMed: Number(median(wins.map((r) => r.elapsed)).toFixed(1)),
        bossActiveMed: Number(median(wins.map((r) => r.bossActive)).toFixed(1)),
        downtimePctMed: Number((median(wins.map((r) => r.downtimeRatio)) * 100).toFixed(1)),
        relicMed: median(wins.map((r) => r.relicCount)),
        ocMed: median(wins.map((r) => r.overclockTier)),
        maxed3GradPct: pct(wins.filter((w) => w.maxed3Relics).length, wins.length),
      }),
    );
  }
}

if (isMainThread) {
  const start = Date.now();
  const jobs = buildJobs();
  const shared = new SharedArrayBuffer(4);
  const outcomes: RouteOutcome[] = [];
  const threads = Number(process.env.THREADS ?? Math.min(availableParallelism(), 32));
  console.log('campaignProgressionSim jobs:', jobs.length, 'threads:', threads);
  const code = buildSync({
    entryPoints: ['src/engine/__tests__/campaignProgressionSim.ts'],
    platform: 'node',
    bundle: true,
    write: false,
    external: ['esbuild'],
  }).outputFiles[0].text;
  Promise.all(
    Array.from({ length: threads }, () =>
      new Promise<void>((resolve, reject) => {
        const w = new Worker(code, { eval: true, workerData: shared });
        w.on('message', (batch: RouteOutcome[]) => outcomes.push(...batch));
        w.on('error', reject);
        w.on('exit', (status) => (status === 0 ? resolve() : reject(new Error(String(status)))));
      }),
    ),
  ).then(() => {
    summarize(outcomes, false);
    summarize(outcomes, true);
    console.log('seconds:', ((Date.now() - start) / 1000).toFixed(2));
  });
} else {
  const shared = new Int32Array(workerData);
  const jobs = buildJobs();
  const batch: RouteOutcome[] = [];
  for (;;) {
    const i = Atomics.add(shared, 0, 1);
    if (i >= jobs.length) break;
    batch.push(runRoute(jobs[i]!));
  }
  parentPort!.postMessage(batch);
}
