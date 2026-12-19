import { setImmediate } from 'node:timers/promises';
import { expect, it } from 'vitest';
import { STAGES, WORKSHOP_UPGRADE_CONFIGS, createDefaultRunConfig, type StageId } from '../../content/campaign';
import { M1CoreSimulation } from '../m1Prototype';
import { decideBlindV2Target, shouldTriggerOvercontrolBurst } from './battleTactics';

const cores = ['missile_turrets', 'courier_afterimage', 'heavy_mech_flak'] as const;
const weapons = ['micro_missiles', 'dual_pulse', 'breach_shotgun'] as const;
const synergies = ['chain_overload', 'twin_barrages', 'aegis_overdrive'] as const;
const dt = 1 / 60;

const workshopLevels = Object.fromEntries(WORKSHOP_UPGRADE_CONFIGS.map(u => [u.id, u.maxLevel]));

it.each(STAGES)('$id 满级车间阿驰保留导弹、提取模块，固定左中右三路均战败', ({ id }) => {
  for (const x of [-1.62, 0, 1.62]) {
    const sim = new M1CoreSimulation({ ...createDefaultRunConfig(id, 'couriers', 100001), workshopLevels });
    sim.startRun();
    let s = sim.getSnapshot();
    for (let i = 0; i < 240 * 60 && s.status !== 'victory' && s.status !== 'defeat'; i++) {
      if (s.pendingCrateChoice) sim.selectWeaponCrateOption('extract_module');
      else if (s.status === 'choosing')
        sim.selectProtocol(s.checkpointTier === 1 ? 'missile_turrets' : 'twin_barrages');
      sim.setTargetX(x);
      s = sim.step(dt).snapshot;
    }
    if (x === -1.62 && (id === '1-2' || id === '2-2')) {
      expect(s.dashesUsed).toBe(0);
      // 走廊前段提压后，1-2 固定左道挂机可能在前段即战败；若活过检查站 1 仍须保留导弹且无法靠挂机过关
      if (s.coreBuild === 'missile_turrets') expect(s.permanentWeaponId).toBe('micro_missiles');
    }
    expect(s.status, `x=${x}`).toBe('defeat');
  }
});

// 盲滑只读选择状态，沿用原来的自动换装、工程炮台和链闪。随机间隔使用独立的整数序列。
function blind(stage: StageId, seed: number, interval: number | 'random') {
  const sim = new M1CoreSimulation(createDefaultRunConfig(stage, 'engineers', seed));
  sim.startRun();
  let s = sim.getSnapshot();
  let next = 0, x = 1.62, random = seed;
  for (let t = 0; t < 240 * 60; t++) {
    if (s.status === 'defeat' || s.status === 'victory') return s.status;
    if (s.pendingCrateChoice) sim.selectWeaponCrateOption('equip');
    else if (s.status === 'choosing') sim.selectProtocol(s.checkpointTier === 1 ? cores[0] : synergies[0]);
    if (t === next) {
      x = -x;
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      next += interval === 'random' ? 45 + Math.floor(random / 4294967296 * 31) : Math.round(60 * interval);
    }
    sim.setTargetX(x);
    s = sim.step(dt).snapshot;
  }
  throw new Error([stage, seed, interval, s.status, s.boss?.phase].join('/'));
}

it.each([
  ...([0.75, 0.90, 1.00, 1.10, 1.25, 'random'] as const).map((interval) => ({ stage: '2-3' as const, interval })),
  { stage: '1-3' as const, interval: 'random' as const },
])('$stage 盲滑 $interval 秒，100 个种子', async ({ stage, interval }) => {
  let wins = 0;
  for (let i = 0; i < 100; i++) {
    const seed = (interval === 'random' ? 420000 : 100000) + i;
    if (blind(stage, seed, interval) === 'victory') wins++;
    if (i % 10 === 9) await setImmediate();
  }
  console.info('盲滑', stage, interval, wins, '/100');
  expect(wins).toBeLessThanOrEqual(stage === '2-3' ? 10 : 0);
}, 120000);

// 每关 3 个核心 × 3 个协同 × 3 轮，使用同一组种子。计入战败局，避免仅统计幸存者。
function play(stage: StageId, index: number) {
  const core = cores[index % 3]!;
  const synergy = synergies[Math.floor(index / 3) % 3]!;
  const sim = new M1CoreSimulation(createDefaultRunConfig(stage, 'engineers', 100000 + index));
  sim.startRun();
  const memory = { switchExited: false };
  let s = sim.getSnapshot();
  for (let t = 0; t < 240 * 60 && s.status !== 'victory' && s.status !== 'defeat'; t++) {
    if (s.status === 'choosing') {
      if (s.pendingCrateChoice) {
        const previous = s.permanentWeaponId;
        sim.selectWeaponCrateOption('extract_module');
        expect(sim.getSnapshot().permanentWeaponId).toBe(previous);
      } else sim.selectProtocol(s.checkpointTier === 1 ? core : synergy);
      s = sim.getSnapshot();
    }
    if (s.boss?.masterSwitch?.active && s.boss.masterSwitch.alignedAtCenter) {
      sim.setMasterSwitchPull(1, true);
    } else {
      if (shouldTriggerOvercontrolBurst(s)) sim.triggerOvercontrolBurst();
      sim.setTargetX(decideBlindV2Target(s, core, memory).x);
    }
    s = sim.step(dt).snapshot;
  }
  expect(s.status).toMatch(/^(victory|defeat)$/);
  return s;
}

it.each(STAGES)('$id 跑图空档、战术通关和提取模块后的主武器分布', async ({ id, actId }) => {
  const runs = [];
  for (let i = 0; i < 27; i++) {
    runs.push(play(id, i));
    if (i % 9 === 8) await setImmediate();
  }
  const wins = runs.filter((s) => s.status === 'victory');
  const times = wins.map((s) => s.elapsed).sort((a, b) => a - b);
  const ratios = runs.map((s) => s.telemetry.downtimeRatio).sort((a, b) => a - b);
  const longest = Math.max(...runs.map((s) => s.telemetry.longestStreakSec));
  const routes = weapons.map((weapon) => wins.filter((s) => s.permanentWeaponId === weapon).length);
  console.info('战术', id, {
    wins: wins.length, routes, median: ratios[13], max: ratios.at(-1), longest,
    duration: [times[0], times[Math.floor(times.length / 2)], times.at(-1)],
  });
  expect(ratios.at(-1)).toBeLessThanOrEqual(0.22);
  expect(longest).toBeLessThanOrEqual(2.6);
  if (actId !== 'act1') {
    for (const count of routes) expect(count).toBeGreaterThanOrEqual(8);
    for (const s of wins) expect(s.weaponModules).toContain(actId === 'act2' ? 'arc_chain_mod' : 'sonic_reveal_mod');
  }
  if (id === '2-3') {
    expect(wins.length / runs.length).toBeGreaterThanOrEqual(0.9);
    // 接入主动上滑越权爆发后，最强构筑极限通关下限略微提速至 ~99s，仍严格保持在 [98, 145] 节奏窗内
    expect(times[0]).toBeGreaterThanOrEqual(98);
    expect(times.at(-1)).toBeLessThanOrEqual(145);
  }
}, 60000);
