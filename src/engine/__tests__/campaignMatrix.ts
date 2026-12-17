/**
 * 在 apps/overcontrol 运行 npx vite-node src/engine/__tests__/campaignMatrix.ts。
 * 默认执行完整验收。可用 THREADS 限制并发，STAGES / N / SCATTER / AFK / STOP / MAX_AFK / MAX_SCATTER / EVADE / DELAY / R 只用于局部复测。
 * 所有节点均由 60 Hz 公开快照驱动，首次失败结束该轮，不重抽种子、不补造下一关状态。
 */
import { decideBlindV2Target } from './battleTactics';
import assert from 'node:assert/strict';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { buildSync } from 'esbuild';
import { M1CoreSimulation, type M1CoreBuildId, type M1SynergyId } from '../m1Prototype';
import {
  type RunConfig,
  STAGES,
  WORKSHOP_UPGRADE_CONFIGS,
  createDefaultRunConfig,
  type PlayableSquadId,
  type StageId,
} from '../../content/campaign';
import {
  buildRunConfig,
  completeRunNode,
  createOvercontrolRun,
  getUltimateModChoices,
  mitigatePatch,
  pickUltimateMod,
  restoreOvercontrolRun,
  selectRunRoute,
  serializeOvercontrolRun,
} from '../run/overcontrolRun';
const DT = 1 / 60;
const CORES: readonly M1CoreBuildId[] = ['missile_turrets', 'courier_afterimage', 'heavy_mech_flak'];
const SYNERGIES: readonly M1SynergyId[] = ['chain_overload', 'twin_barrages', 'aegis_overdrive'];
const SQUADS: readonly PlayableSquadId[] = ['engineers', 'couriers', 'electricians'];

function median(vals: number[]): number {
  if (!vals.length) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1]! + s[m]!) / 2 : s[m]!;
}

type Mode =
  'strategy' | 'scatter' | 'idle' | 'stop' | 'run' | 'maxIdle' | 'scatterIdle' | 'swipeStop' | 'evadeStop' | 'delay';
interface Trial {
  mode: Mode;
  stage: StageId;
  seed: number;
  squad: number;
  core: number;
  synergy: number;
  x?: number;
  index?: number;
}
const maxWorkshop = Object.fromEntries(WORKSHOP_UPGRADE_CONFIGS.map((u) => [u.id, u.maxLevel]));
function fight(cfg: RunConfig, trial: Trial) {
  const maxed = trial.mode === 'maxIdle' || trial.mode === 'scatterIdle' || trial.mode === 'swipeStop';
  const sim = new M1CoreSimulation(maxed ? { ...cfg, workshopLevels: maxWorkshop } : cfg);
  sim.startRun();
  const core = CORES[trial.core]!,
    synergy = SYNERGIES[trial.synergy]!;
  const memory = { switchExited: false };
  let s = sim.getSnapshot(),
    entered = false;
  const begin = s.troopCount;
  const delayQueue: Array<{ x: number; pull: boolean }> = [];
  let bossActiveTicks = 0;
  // 满级护甲和遗物会延长单侧涡轮消耗战，继续推进至真实终局。
  const maxTicks = 60 * (maxed ? 600 : 240);
  for (let i = 0; i < maxTicks; i++) {
    if (s.status === 'victory' || s.status === 'defeat') break;
    if (s.status === 'choosing') {
      if (s.pendingCrateChoice) sim.selectWeaponCrateOption('extract_module');
      else sim.selectProtocol(s.checkpointTier === 1 ? core : synergy);
      s = sim.getSnapshot();
    }
    if (s.boss) entered = true;
    if (s.boss?.phase === 1 || s.boss?.phase === 2 || s.boss?.phase === 3) bossActiveTicks++;
    if (trial.mode === 'swipeStop') {
      // 在实际视口上划动 8px 后松手，检查站之后也不再调整目标。
      if (i >= 10 && i < 16) sim.applyViewportSwipeDelta(8 / 6, 390, '48', 0);
    } else if (trial.mode === 'idle' || maxed) sim.setTargetX(trial.x!);
    else if (trial.mode === 'delay') {
      // 只排队当时看见的目标与拉闸决策，决策延迟固定为 15 个逻辑步，移动速度由引擎限制（P1-12）。
      const wantPull = Boolean(s.boss?.masterSwitch?.active && s.boss.masterSwitch.alignedAtCenter);
      delayQueue.push({ x: wantPull ? 0 : decideBlindV2Target(s, core, memory).x, pull: wantPull });
      if (delayQueue.length > 15) {
        const cmd = delayQueue.shift()!;
        sim.setTargetX(cmd.x);
        if (cmd.pull) sim.setMasterSwitchPull(1, true);
      }
    } else if (!entered || (trial.mode !== 'stop' && trial.mode !== 'evadeStop')) {
      if (s.boss?.masterSwitch?.active && s.boss.masterSwitch.alignedAtCenter) {
        sim.setMasterSwitchPull(1, true);
      } else {
        const d = decideBlindV2Target(s, core, memory, trial.mode === 'evadeStop');
        if (d.dash) sim.nudgeTargetX(d.x >= s.playerX ? 1.8 : -1.8, sim.getExactInputClockSec());
        sim.setTargetX(d.x);
      }
    }
    s = sim.step(DT).snapshot;
  }
  assert.equal(
    begin + s.damageSummary.totalReinforced - s.damageSummary.totalActualLoss,
    s.troopCount,
    JSON.stringify(cfg),
  );
  if (s.status === 'defeat') assert.ok(s.damageSummary.finalBlow);
  if (s.status !== 'defeat' && s.status !== 'victory') {
    // 无输入的牌匾、总闸可以无限等待。战术局及其他场景超时直接判错。
    assert.ok(
      (trial.mode === 'idle' || maxed || trial.mode === 'stop') &&
        (s.boss?.masterSwitch?.active || s.boss?.metaPlaque?.active),
      JSON.stringify(cfg),
    );
  }
  return { s, profile: sim.getBehaviorProfile(), entered, bossActive: bossActiveTicks * DT };
}

function trialResult(t: Trial) {
  const i = t.index ?? 0,
    squad = SQUADS[t.squad]!,
    runMode = t.mode === 'run';
  let run = createOvercontrolRun(t.seed, squad);
  const patches: string[] = [],
    mods: string[] = [],
    levels: number[] = [],
    triggered: string[] = [];
  const checkpoints: Array<{ raw: string; result: ReturnType<typeof fight> }> = [];
  for (let node = 0; node < 6; node++) {
    let cfg: RunConfig;
    if (runMode) {
      if (run.latestAnalysisReport) {
        patches.push(run.latestAnalysisReport.deployedPatchId);
        // 每 27 局完整覆盖一次小队、核心和协同，再轮换反制和改装，避免与小队绑定。
        if (run.latestAnalysisReport.canMitigate && Math.floor(i / 27) % 3 === 0) run = mitigatePatch(run);
      }
      const choices = getUltimateModChoices(run);
      if (choices.length) {
        const selected = choices[Math.floor(i / 81) % choices.length]!;
        mods.push(selected);
        run = pickUltimateMod(run, selected);
      }
      run = selectRunRoute(run, run.routeChoices[(i >> Math.floor(node / 2)) % run.routeChoices.length]!.stageId);
      cfg = buildRunConfig(run);
    } else cfg = createDefaultRunConfig(t.stage, squad, t.seed);
    const result = fight(cfg, t);
    const { s, profile, entered } = result;
    const win = s.status === 'victory';
    if (runMode) {
      if (i < 1000) checkpoints.push({ raw: serializeOvercontrolRun(run), result });
      triggered.push(...s.relicSummaries.filter((r) => r.triggers > 0).map((r) => r.id));
      run = completeRunNode(run, s, profile);
      levels.push(Object.values(run.relicLevels).reduce((a, b) => a + b, 0));
      if (win && node < 5) continue;
      assert.equal(run.phase, win ? 'victory' : 'defeat');
      // 从实际抵达的节点中抽取一个，重建仿真并逐字段比较完整终态和行为画像。
      if (checkpoints.length) {
        const selected = checkpoints[i % checkpoints.length]!;
        const restored = restoreOvercontrolRun(selected.raw);
        assert.equal(serializeOvercontrolRun(restored), selected.raw);
        assert.deepStrictEqual(fight(buildRunConfig(restored), t), selected.result);
      }
    }
    return {
      ...t,
      win,
      node,
      patches,
      mods,
      levels,
      triggered,
      replayed: !!checkpoints.length,
      relics: s.relicSummaries.map((r) => r.id),
      rank: s.rank,
      entered,
      waiting: s.status === 'playing',
      elapsed: runMode ? run.totalElapsedSec : s.elapsed,
      hits: s.bossHitsTaken,
      bossActive: result.bossActive,
    };
  }
  throw new Error('缺少节点结算');
}

const n = Number(process.env.N ?? 100),
  scatter = Number(process.env.SCATTER ?? 300),
  stop = Number(process.env.STOP ?? 100),
  idle = Number(process.env.AFK ?? 100),
  maxIdle = Number(process.env.MAX_AFK ?? 100),
  maxScatter = Number(process.env.MAX_SCATTER ?? 300),
  evade = Number(process.env.EVADE ?? 100),
  delay = Number(process.env.DELAY ?? 300),
  runs = Number(process.env.R ?? 3000);
function trials() {
  const list: Trial[] = [];
  for (const { id: stage, checkpointDistances } of STAGES) {
    if (process.env.STAGES && !process.env.STAGES.includes(stage)) continue;
    const synergyCount = checkpointDistances.length === 1 ? 1 : 3;
    for (let i = 0; i < Math.max(n, maxIdle, stage === '3-2' ? evade : 0); i++)
      for (let squad = 0; squad < 3; squad++)
        for (let core = 0; core < 3; core++)
          for (let synergy = 0; synergy < synergyCount; synergy++) {
            const trial = { stage, seed: 100000 + i, squad, core, synergy };
            if (i < n) list.push({ ...trial, mode: 'strategy' });
            if (i < maxIdle) for (const x of [-1.62, 0, 1.62]) list.push({ ...trial, mode: 'maxIdle', x });
            if (stage === '3-2' && i < evade) list.push({ ...trial, mode: 'evadeStop' });
          }
    // 3-1 对每个种子穷举五个固定坐标与六步微滑，其他关按种子轮换小队、构筑和车道。
    const positions = [-1.62, -1.3564, 0, 1.3564, 1.62];
    for (let i = 0; i < maxScatter; i++) {
      const seed = 120011 + 1777 * i;
      const builds = 9 * synergyCount;
      const full = stage === '3-1';
      for (let j = 0; j < (full ? builds : 1); j++) {
        const k = full ? j : i % builds;
        const trial = { stage, seed, squad: k % 3, core: Math.floor(k / 3) % 3, synergy: Math.floor(k / 9) };
        for (const x of full ? positions : [positions[i % positions.length]!])
          list.push({ ...trial, mode: 'scatterIdle', x });
        list.push({ ...trial, mode: 'swipeStop' });
      }
    }
    for (let i = 0; i < delay; i++)
      list.push({
        mode: 'delay',
        stage,
        seed: 100000 + i,
        squad: i % 3,
        core: Math.floor(i / 3) % 3,
        synergy: Math.floor(i / 9) % synergyCount,
      });
    for (let i = 0; i < scatter; i++)
      list.push({
        mode: 'scatter',
        stage,
        seed: 400013 + 6047 * i,
        squad: i % 3,
        core: Math.floor(i / 3) % 3,
        synergy: Math.floor(i / 9) % synergyCount,
      });
    for (let i = 0; i < stop; i++) list.push({ mode: 'stop', stage, seed: 100000 + i, squad: 0, core: 0, synergy: 0 });
    for (let i = 0; i < idle; i++)
      for (let squad = 0; squad < 3; squad++)
        for (const x of [-1.62, 0, 1.62])
          list.push({ mode: 'idle', stage, seed: 100000 + i, squad, core: 0, synergy: 0, x });
  }
  for (let i = 0; i < runs; i++)
    list.push({
      mode: 'run',
      stage: '1-1',
      index: i,
      seed: 700000 + 37 * i,
      squad: i % 3,
      core: Math.floor(i / 3) % 3,
      synergy: Math.floor(i / 9) % 3,
    });
  return list;
}

type Result = ReturnType<typeof trialResult>;
const pct = (a: number, b: number) => (100 * a) / b;
const rate = (rs: Result[]) => pct(rs.filter((r) => r.win).length, rs.length);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
const counts = (values: string[]) => {
  const a: Record<string, number> = {};
  for (const v of values.sort()) a[v] = (a[v] ?? 0) + 1;
  return a;
};
const print = (data: object) =>
  console.log(JSON.stringify(data, (_key, v) => (typeof v === 'number' ? Number(v.toFixed(3)) : v)));

function report(rows: Result[]) {
  const failures: string[] = [];
  const check = (ok: boolean, info: string) => {
    if (!ok) failures.push(info);
  };
  const delayMin: Record<StageId, number> = {
    '1-1': 65,
    '1-2': 50,
    '1-3': 40,
    '2-1': 45,
    '2-2': 40,
    '2-3': 35,
    '3-1': 40,
    '3-2': 30,
    '3-3': 30,
  };
  const targets: Record<StageId, [number, number]> = {
    '1-1': [85, 98],
    '1-2': [75, 95],
    '1-3': [65, 95],
    '2-1': [75, 95],
    '2-2': [68, 92],
    '2-3': [60, 90],
    '3-1': [68, 92],
    '3-2': [60, 88],
    '3-3': [55, 85],
  };
  for (const { id, checkpointDistances } of STAGES) {
    const sample = (mode: Mode) => rows.filter((r) => r.stage === id && r.mode === mode);
    const all = sample('strategy'),
      w = all.filter((r) => r.win),
      dispersed = sample('scatter');
    const afk = sample('idle'),
      bossStop = sample('stop');
    const maxAfk = sample('maxIdle'),
      scatteredAfk = sample('scatterIdle'),
      microSwipe = sample('swipeStop'),
      evasion = sample('evadeStop'),
      delayed = sample('delay');
    if (![all, dispersed, afk, bossStop, maxAfk, scatteredAfk, microSwipe, evasion, delayed].some((v) => v.length))
      continue;
    const bossActiveMed = median(w.map((r) => r.bossActive));
    const evasionS = evasion.filter((r) => r.win && r.rank === 'S').length;
    const group = (key: 'squad' | 'core') => range(3).map((i) => rate(all.filter((r) => r[key] === i)));
    const squad = group('squad'),
      core = group('core');
    const rank = pct(w.filter((r) => r.rank === 'S').length, w.length);
    const stationary = (group: Result[]) => ({
      wins: group.filter((r) => r.win).length,
      n: group.length,
      waiting: group.filter((r) => r.waiting).length,
      entered: group.filter((r) => r.entered).length,
    });
    const synergyCount = checkpointDistances.length === 1 ? 1 : 3;
    const byBuild = range(9 * synergyCount).map((i) =>
      rate(all.filter((r) => (r.squad * 3 + r.core) * synergyCount + r.synergy === i)),
    );
    print({
      id,
      n: all.length,
      w: w.length,
      rate: rate(all),
      squad,
      squadGap: spread(squad),
      core,
      coreGap: spread(core),
      minBuild: Math.min(...byBuild),
      med: median(w.map((r) => r.elapsed)),
      s: rank,
      clean: pct(w.filter((r) => !r.hits).length, w.length),
      scatter: rate(dispersed),
      scatterN: dispersed.length,
      idle: stationary(afk),
      stop: stationary(bossStop),
      bossActiveMed,
      bossActiveBySquad: range(3).map((i) => median(w.filter((r) => r.squad === i).map((r) => r.bossActive))),
      maxAfk: stationary(maxAfk),
      scatteredAfk: stationary(scatteredAfk),
      microSwipe: stationary(microSwipe),
      evadeStop: { ...stationary(evasion), s: evasionS },
      delay: { n: delayed.length, rate: rate(delayed) },
    });
    const afkWin = [...maxAfk, ...scatteredAfk, ...microSwipe].find((r) => r.win);
    if (afkWin) print({ unexpectedWorkshopVictory: afkWin });
    check(!afkWin, id + ' 满级车间定道挂机');
    if (evasion.length) check(rate(evasion) <= 5 && !evasionS, id + ' 仅避险后停手');
    if (delay >= 300) check(rate(delayed) >= delayMin[id], id + ' 250ms 延迟');
    check(!afk.some((r) => r.win), id + ' 定道挂机');
    if (stop >= 100) check(rate(bossStop) <= 5 && bossStop.every((r) => r.entered), id + ' 关底停手');
    if (n >= 30) check(rank >= 10 && rank <= 40, id + ' S 率');
    if (n >= 100) {
      if (id === '3-1') check(bossActiveMed <= 30, id + ' 精英有效交战时长');
      if (id === '1-3') check(bossActiveMed <= 50, id + ' Boss 有效交战时长');
      const [low, high] = targets[id];
      check(rate(all) >= low && rate(all) <= high, id + ' 标准胜率');
      check(spread(squad) <= 15 && spread(core) <= 15, id + ' 小队或核心极差');
      check(Math.min(...byBuild) > 0, id + ' 存在零通关构筑');
      if (scatter >= 300) check(Math.abs(rate(dispersed) - rate(all)) <= 10, id + ' 分散样本');
    }
  }
  const all = rows.filter((r) => r.mode === 'run');
  if (all.length) {
    const w = all.filter((r) => r.win);
    const squad = range(3).map((i) => rate(all.filter((r) => r.squad === i)));
    const combos = range(9).map((i) => rate(all.filter((r) => r.core * 3 + r.synergy === i)));
    const deaths = range(6).map((n) => all.filter((r) => !r.win && r.node === n).length);
    const maxed = all.filter((r) => r.levels[1] === 8).length;
    const med = median(w.map((r) => r.elapsed));
    const replayed = all.filter((r) => r.replayed).length;
    const patches = counts(all.flatMap((r) => r.patches)),
      mods = counts(all.flatMap((r) => r.mods));
    const relics = counts(all.flatMap((r) => r.relics)),
      triggered = counts(all.flatMap((r) => r.triggered));
    print({
      runs: all.length,
      won: w.length,
      rate: rate(all),
      med,
      squad,
      squadGap: spread(squad),
      combos,
      comboGap: spread(combos),
      deaths,
      maxed,
      passedAct1: all.filter((r) => r.node >= 2).length,
      patches,
      mods,
      relics,
      triggered,
      replayed,
      growth: range(6).map((n) => median(w.map((r) => r.levels[n]!))),
    });
    if (runs >= 3000) {
      check(rate(all) >= 25 && rate(all) <= 60 && med >= 540 && med <= 720, '整轮胜率或时长');
      check(spread(squad) <= 15 && spread(combos) <= 18, '连闯小队或融合极差');
      check(!maxed && deaths.every((d) => d > 0), '跨幕成长和失败分布');
      check(
        [patches, mods, relics, triggered].every((v, i) => Object.keys(v).length === (i < 2 ? 6 : 12)),
        '补丁、改装、遗物覆盖',
      );
      check(replayed === 1000, '存档重放');
    }
  }
  assert.deepEqual(failures, []);
}

if (isMainThread) {
  const start = Date.now(),
    total = trials().length;
  const shared = new SharedArrayBuffer(4);
  const rows: Result[] = [];
  const threads = Number(process.env.THREADS ?? Math.min(availableParallelism(), 32));
  console.log('matrix', total, 'threads', threads);
  const code = buildSync({
    entryPoints: ['src/engine/__tests__/campaignMatrix.ts'],
    platform: 'node',
    bundle: true,
    write: false,
    external: ['esbuild'],
  }).outputFiles[0].text;
  Promise.all(
    range(threads).map(
      () =>
        new Promise<void>((resolve, reject) => {
          const w = new Worker(code, { eval: true, workerData: shared });
          w.on('message', (batch: Result[]) => rows.push(...batch));
          w.on('error', reject);
          w.on('exit', (status) => (status === 0 ? resolve() : reject(new Error(String(status)))));
        }),
    ),
  ).then(() => {
    assert.equal(rows.length, total);
    report(rows);
    console.log('seconds', (Date.now() - start) / 1000);
  });
} else {
  const shared = new Int32Array(workerData),
    list = trials(),
    results: Result[] = [];
  for (;;) {
    const i = Atomics.add(shared, 0, 1);
    if (i >= list.length) break;
    results.push(trialResult(list[i]!));
  }
  parentPort!.postMessage(results);
}
