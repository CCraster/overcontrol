import { decideBlindV2Target, shouldTriggerOvercontrolBurst, voltTarget } from './battleTactics';
import { setImmediate } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { createDailyBreachDefinition } from '../../campaign/dailyChallenge';
import {
  ACT_MAP,
  ALL_RELIC_CONFIGS,
  FORMAL_WEAPON_CONFIGS,
  OMNI_TARGETED_PATCH_CONFIGS,
  PLAYABLE_SQUAD_CONFIGS,
  STAGES,
  ULTIMATE_MOD_CONFIGS,
  WORKSHOP_UPGRADE_CONFIGS,
  createDefaultRunConfig,
  type StageId,
  type OmniTargetedPatchId,
  type RunConfig,
} from '../../content/campaign';
import { VOICE_MAP } from '../../content/voices';
import type { SimEvent } from '../types';
import {
  buildIntraActCarryOverOptions,
  M1CoreSimulation,
  getLaneHazardBounds,
  evaluateRunAchievements,
  getBossHudDirective,
  getMasterSwitchDirective,
  getBossTacticStateKey,
  LANE_X,
  PLAYER_Z,
  type CampaignRunConfig,
  type M1Snapshot,
  type M1Gate,
  type M1Enemy,
  type DamageRecord,
  type M1BossState,
  type M1Projectile,
  type M1Prop,
  type OmniBehaviorProfile,
} from '../m1Prototype';
import {
  getProtocolChoicesForAct,
  getProtocolOptionById,
  M1_CORE_BUILDS,
  M1_SYNERGY_CARDS,
  type DirectorGateConfig,
  type RelayHero,
} from '../m1Director';
import { getArcConduitBounds, Arena, type Lane, sweptGateTime } from '../encounters/arena';
import { getEliteAttackBounds, eliteHitMultiplier } from '../encounters/elites';
import { rotateTurbines } from '../encounters/volt02';
import { offerPlaque, openSwitch, pullSwitch, releaseSwitch, trySwitch } from '../encounters/omni99';
import {
  analyzeOmniBehavior,
  buildRunConfig,
  completeRunNode,
  matchesActiveRunNode,
  createOvercontrolRun,
  getUltimateModChoices,
  mitigatePatch,
  pickUltimateMod,
  restoreOvercontrolRun,
  runConfigDigest,
  selectRunRoute,
  serializeOvercontrolRun,
} from '../run/overcontrolRun';

const dt = 1 / 60;
const seed = 100001;
const laneX = (lane: Lane) => (lane === 0 ? -1.6 : 1.6);

function avoidRoadHazards(s: M1Snapshot): number | undefined {
  const hazards: { x: number; priority: number }[] = [];
  for (const p of s.props) {
    if (p.z > -11.5 && p.z < 1.65 && (p.kind === 'laser_wall' || (p.kind === 'container_block' && p.hp > 90)))
      hazards.push({ x: -laneX(p.lane), priority: p.z });
  }
  for (const enemy of s.enemies) {
    if (enemy.sniperTargetLane !== null && enemy.sniperLockProgress > 0.68)
      hazards.push({ x: -laneX(enemy.sniperTargetLane), priority: 0.6 });
    if (enemy.auditTargetLane != null && (enemy.auditLockProgress ?? 0) > 0.55)
      hazards.push({ x: -laneX(enemy.auditTargetLane), priority: 1 + enemy.auditLockProgress! });
    if (
      enemy.role === 'cargo_truck' &&
      (enemy.charging || enemy.truckState === 'locked') &&
      enemy.z > -28 &&
      enemy.z < 1.7
    )
      hazards.push({ x: -laneX(enemy.truckTargetLane), priority: enemy.z + 1 });
    if (enemy.role === 'shieldbot' && enemy.z > -4.5 && enemy.z < 1.6) hazards.push({ x: -enemy.x, priority: enemy.z });
  }
  if (hazards.length) return hazards.sort((a, b) => b.priority - a.priority)[0]!.x;
}

// 战术决策只消费当前可见信息。幻觉门只按屏幕数字、闪烁状态与当前位置处理。
function steer(s: M1Snapshot): number {
  const b = s.boss;
  if (b?.masterSwitch?.active)
    return b.masterSwitch.needsExit && Math.abs(b.masterSwitch.startPlayerX) <= 0.55 ? 1.6 : 0;
  if (b?.metaPlaque?.active) return b.metaPlaque.sealX;
  if (b?.bossKind === 'omni99' && b.phase === 4 && b.omniOmega) {
    const om = b.omniOmega;
    const barrel = s.props.find((p) => p.kind === 'fuel_barrel' && !p.destroyed && p.z > -26 && p.z < 1.2);
    if (om.judgment?.phase === 'charging') {
      const safeX = -laneX(om.judgment.lane);
      if (barrel && Math.sign(barrel.x) === Math.sign(safeX)) return barrel.x;
      return safeX;
    }
    if (b.stunTimer > 0 || om.exposedTimer > 0) return 0;
    if (barrel) return barrel.x;
    return s.elapsed % 2.4 < 1.2 ? -0.9 : 0.9;
  }
  const e = b?.eliteState;
  if (e?.lockedLane != null) return -laneX(e.lockedLane);
  const charge = s.enemies.find((v) => v.role === 'drone' && v.scale > 1.3 && v.z > -9 && v.z < 2);
  if (charge) return charge.x > 0 ? -1.6 : 1.6;
  if (b?.bossKind === 'volt02') return voltTarget(s);
  const storm = s.stormZones.find((v) => !v.struck);
  if (storm) return storm.x > 0 ? -1.6 : 1.6;
  const conduit = s.arcConduits.find((v) => v.state !== 'cut' && v.z > -13);
  if (conduit) return -laneX(conduit.lane);
  const power = s.props.find((p) => ['breaker_switch', 'surge_pylon'].includes(p.kind) && p.z > -26 && p.z < -8);
  if (power) return power.x;
  if (e) {
    if (e.variant === 'elite_3_1_holo_sentinel')
      return b!.hitFlash > 0.01 ? s.targetX : Math.floor(s.elapsed * 1.5) % 2 === 0 ? 1.6 : -1.6;
    if (e.variant === 'elite_1_2_crusher_rig' && e.phaseTag === '布设障碍')
      return s.props.find((p) => !p.destroyed)?.x ?? s.targetX;
    return e.weakpointX || s.targetX;
  }
  if (b?.railTelegraphLane != null) return -laneX(b.railTelegraphLane);
  const safeX = avoidRoadHazards(s);
  if (safeX !== undefined) return safeX;
  const gates = s.gates.filter((g) => g.z > -28 && g.z < 1.55);
  const value = (g: M1Gate) => g.displayedValue ?? g.value;
  const pos = gates.find((g) => value(g) > 0),
    red = gates.find((g) => value(g) < 0);
  const barrel = s.props.find((p) => p.kind === 'fuel_barrel' && p.z > -22 && p.z < -2);
  if (b) {
    if (pos) return pos.x;
    if (barrel && b.phase !== 3) return barrel.x;
    if (b.phase === 2 && b.bossKind === 'route01') {
      if (b.capRightBroken) return b.shieldLane < 0 && b.shieldTrackTimer <= 0.2 ? 1.62 : -1.62;
      if (b.capLeftBroken) return b.shieldLane > 0 && b.shieldTrackTimer <= 0.2 ? -1.62 : 1.62;
      return b.shieldLane > 0 ? -1.62 : 1.62;
    }
    const sniper = s.enemies.find((e) => e.role === 'sniper_drone' && e.z > -26);
    if (sniper) return sniper.x;
    return s.elapsed % 3.2 < 1.6 ? -1.4 : 1.4;
  }
  const bait = s.enemies.find((e) => e.role === 'cargo_truck' && e.truckState === 'tracking');
  if (bait) {
    const obstacle =
      s.enemies.find((e) => e.role === 'shieldbot' && e.z > bait.z && e.z < -4) ??
      s.props.find((p) => p.kind === 'fuel_barrel' && p.z > bait.z && p.z < -4);
    if (obstacle) return obstacle.x;
  }
  const crate = s.props.find((p) => (p.kind === 'weapon_crate' || p.kind === 'gold_convoy') && p.z > -32 && p.z < 0);
  if (gates.length) {
    if (gates[0]!.kind === 'bribe') return (s.troopCount < 16 ? pos : red)!.x;
    const mul = gates.find((g) => g.kind === 'mul');
    if (mul) return mul.x;
    if (crate && pos?.lane === crate.lane) return crate.x;
    if (red && pos) return red.z < -7.5 && s.troopCount >= 10 ? red.x : pos.x;
    return gates.sort((a, b) => value(b) - value(a))[0]!.x;
  }
  if (crate || barrel) return (crate ?? barrel)!.x;
  const shield = s.enemies.find((e) => e.role === 'shieldbot' && e.shieldActive && e.z > -32);
  if (shield) return shield.shieldLane > 0 ? -1.58 : 1.58;
  const priority = s.enemies.find((e) => ['crane_builder', 'sniper_drone', 'healer_bot'].includes(e.role) && e.z > -34);
  return priority?.x ?? (s.playerX < 0 ? -1.4 : 1.4);
}

function play(config: RunConfig, afk?: number) {
  const sim = new M1CoreSimulation(config);
  sim.startRun();
  let s = sim.getSnapshot();
  const phases = new Set<number>(),
    voices = new Set<string>(),
    allies = new Set<string>();
  const checkpoints: number[] = [];
  let tactics = 0,
    victories = 0,
    revision = 0,
    lost = 0;
  let stricken = false,
    seenConduit = false,
    seenMirage = false,
    seenContainer = false;
  for (let i = 0; i < 1900; i++) {
    if (s.status === 'defeat' || s.status === 'victory') break;
    if (s.pendingCrateChoice) sim.selectWeaponCrateOption('extract_module');
    else if (s.status === 'choosing') {
      checkpoints.push(s.scrollDistance);
      sim.selectProtocol(s.checkpointTier === 1 ? 'heavy_mech_flak' : 'chain_overload');
    }
    if (afk === undefined && s.boss?.masterSwitch?.active && s.boss.masterSwitch.alignedAtCenter) {
      sim.setMasterSwitchPull(1, true);
    } else {
      if (afk === undefined && shouldTriggerOvercontrolBurst(s)) sim.triggerOvercontrolBurst();
      sim.setTargetX(afk ?? steer(s));
    }
    const { snapshot, events } = sim.step(0.1);
    const recordedLoss = snapshot.damageSummary.totalActualLoss - s.damageSummary.totalActualLoss;
    // 同一帧可同时增兵和减员。任何观察到的净减员都必须有战损记录覆盖。
    if (s.troopCount - snapshot.troopCount > recordedLoss)
      throw new Error(`${s.stageId} 在 ${snapshot.elapsed} 秒出现未归因减员`);
    s = snapshot;
    for (const ev of events) {
      if (ev.type === 'voice') voices.add(ev.lineId);
      if (ev.type === 'victory') victories++;
      if (ev.type === 'ally_relay' && s.boss) allies.add(ev.ally);
    }
    if (s.boss) {
      seenMirage ||= s.gates.some((g) => g.revealState === 'disguised');
      seenConduit ||= !!s.arcConduits.length;
      seenContainer ||= s.props.some((p) => p.kind === 'container_block');
      stricken ||= s.stormZones.some((z) => z.struck);
      if (typeof s.boss.phase === 'number') phases.add(s.boss.phase);
      if (s.boss.tacticRevision < revision) throw new Error('战术版本倒退');
      revision = s.boss.tacticRevision;
      for (const c of s.callouts)
        if (c.category === 'boss_tactic') {
          tactics++;
          expect(c.tacticKey).toBe(getBossTacticStateKey(s.boss));
          expect(c.tacticKey).toBe([s.boss.encounterId, s.boss.bossInstanceId, revision].join(':'));
          expect(getBossHudDirective(s.boss)).toBeTruthy();
        }
    }
  }
  for (const r of sim.getDamageRecords()) {
    expect(r.actualLoss).toBe(Math.max(0, r.troopsBefore - r.troopsAfter));
    expect(r.stageId).toBe(config.stageId);
    expect(r.sourceEntityId).toBeDefined();
    lost += r.actualLoss;
  }
  expect(s.damageSummary.totalActualLoss).toBe(lost);
  expect([...voices].filter((id) => !VOICE_MAP[id])).toEqual([]);
  if (s.actId !== 'act1') expect([...voices].filter((id) => id.startsWith('route01_'))).toEqual([]);
  expect((config.carryOver?.troops ?? 8) + s.damageSummary.totalReinforced - lost).toBe(s.troopCount);
  return {
    s,
    profile: sim.getBehaviorProfile(),
    phases: [...phases],
    checkpoints,
    voices,
    allies,
    tactics,
    victories,
    stricken,
    seenConduit,
    seenMirage,
    seenContainer,
  };
}

describe('三幕九关完整流程', () => {
  it.each(STAGES)(
    '$id 战术通关、关卡节奏和三路挂机',
    (stage) => {
      const config = createDefaultRunConfig(stage.id, 'engineers', seed);
      const r = play(config);
      const s = r.s;
      console.info(stage.id, s.status, s.elapsed.toFixed(2), s.boss?.elapsedInBoss.toFixed(2), r.tactics);
      expect(s.status).toBe('victory');
      expect(s.earnedAchievements).toEqual(evaluateRunAchievements(s, r.profile));
      if (stage.id === '3-3') expect(s.earnedAchievements).toContain('总闸终结者');
      expect(s.boss).toMatchObject({ encounterId: stage.encounterId, isActBoss: stage.isActBoss, active: false });
      expect(r.phases).toEqual(stage.id === '3-3' ? [1, 2, 3, 4] : stage.isActBoss ? [1, 2, 3] : [1, 2]);
      expect(s.actId).toBe(stage.actId);
      expect(r.tactics).toBeGreaterThan(0);
      expect(r.victories).toBe(1);
      expect(r.checkpoints).toHaveLength(stage.checkpointDistances.length);
      r.checkpoints.forEach((d, i) => expect(Math.abs(d - stage.checkpointDistances[i]!)).toBeLessThan(0.22));
      expect(s.elapsed).toBeGreaterThanOrEqual(stage.durationTargetSec[0]);
      expect(s.elapsed).toBeLessThanOrEqual(stage.durationTargetSec[1]);
      expect(s.boss!.elapsedInBoss).toBeGreaterThanOrEqual(stage.encounterDurationTargetSec[0]);
      expect(s.boss!.elapsedInBoss).toBeLessThanOrEqual(stage.encounterDurationTargetSec[1]);
      expect(s.gatesSpawnedPairs).toBeGreaterThanOrEqual(8);
      if (stage.id === '2-3') {
        expect(r.voices).toContain('act2_manifesto_victory');
        expect(r.stricken).toBe(true);
      }
      if (stage.id === '3-3') {
        expect(r.allies).toEqual(new Set(['couriers', 'electricians', 'tieshu', 'sunian']));
        expect([r.seenContainer, r.seenConduit, r.seenMirage]).toEqual([true, true, true]);
        expect(r.voices).toContain('omni99_epilogue');
        expect(s.boss!.masterSwitch?.pulled).toBe(true);
      }
      for (const x of [-1.6, 0, 1.6]) expect(play(config, x).s.status, '挂机 x=' + x).toBe('defeat');
    },
    30000,
  );
});

function campaignRun(resume: boolean) {
  let run = createOvercontrolRun(seed, 'engineers');
  const states = [],
    configs = [],
    seconds = [];
  for (let i = 0; i < 6; i++) {
    if (resume) run = restoreOvercontrolRun(serializeOvercontrolRun(run));
    expect(run.currentNodeIndex).toBe(i);
    expect(run.routeChoices).toHaveLength(i % 2 ? 1 : 2);
    if (i === 2) {
      expect(run.latestAnalysisReport?.counterplayHint).toBeTruthy();
      run = mitigatePatch(run);
      expect(() => mitigatePatch(run)).toThrow();
    }
    if (i === 4) {
      expect(run.latestAnalysisReport?.canMitigate).toBe(false);
      const choices = getUltimateModChoices(run);
      expect(new Set(choices).size).toBe(3);
      expect(() => selectRunRoute(run, run.routeChoices[0]!.stageId)).toThrow();
      const beforeMod = run.revision!;
      run = pickUltimateMod(run, choices[0]!);
      expect(run.revision).toBe(beforeMod + 1);
    }
    run = selectRunRoute(run, run.routeChoices[0]!.stageId);
    if (resume) run = restoreOvercontrolRun(serializeOvercontrolRun(run));
    const config = buildRunConfig(run);
    expect(config.compactRunNode).toBe(true);
    configs.push(config);
    const { s, profile } = play(config);
    console.info('节点', i, s.stageId, s.status, s.elapsed.toFixed(2), s.troopCount);
    expect(s.status).toBe('victory');
    expect(s.elapsed).toBeGreaterThanOrEqual(75);
    expect(s.elapsed).toBeLessThanOrEqual(135);
    seconds.push(s.elapsed);
    expect(() => completeRunNode(run, { ...s, runId: 'unrelated' }, profile)).toThrow();
    expect(() => completeRunNode(run, { ...s, debugTainted: true }, profile)).toThrow();
    if (i === 5) expect(s.earnedAchievements).toContain('全城越权通关');
    run = completeRunNode(run, s, profile);
    states.push(run);
    expect(() => completeRunNode(run, s, profile)).toThrow();
    expect(run.coreBuild).toBe('heavy_mech_flak');
    expect(run.synergyBuild).toBe(i < 2 ? null : 'chain_overload');
    expect(run.ultimateMods).toHaveLength(i < 4 ? 0 : 1);
    expect(Object.keys(run.relicLevels).length).toBeLessThanOrEqual(4);
  }
  expect(run.phase).toBe('victory');
  expect(run.completedNodes).toEqual(['1-1', '1-3', '2-1', '2-3', '3-1', '3-3']);
  expect(run.totalElapsedSec).toBeGreaterThanOrEqual(600);
  expect(run.totalElapsedSec).toBeLessThanOrEqual(840);
  expect(restoreOvercontrolRun(serializeOvercontrolRun(run))).toEqual(run);
  return { configs, states, seconds };
}
it('六节点连续战斗与每节点选路前后中断恢复逐字段一致', () => {
  const uninterrupted = campaignRun(false);
  expect(campaignRun(true)).toStrictEqual(uninterrupted);
  console.info('全城越权总时长', uninterrupted.states.at(-1)!.totalElapsedSec.toFixed(2));
}, 60000);

// 定点场景只控制出生位置、计时与初始状态，后续统一由真实 60 Hz 仿真结算。
interface Scene {
  arena: Arena;
  gates: M1Gate[];
  props: M1Prop[];
  enemies: M1Enemy[];
  projectiles: M1Projectile[];
  boss: M1BossState;
  playerX: number;
  targetX: number;
  troopCount: number;
  fireCooldown: number;
  mechFireCooldown: number;
  tick: number;
  hitstopTimer: number;
  invulnTimer: number;
  dashShieldTimer: number;
  dashCooldown: number;
  triggerArcDash(fromLane: Lane, toLane: Lane): void;
  aegisCharges: number;
  status: M1Snapshot['status'];
  halfLane: Lane;
  spawnGatePair(z: number, left: DirectorGateConfig, right: DirectorGateConfig): void;
  spawnSpecialEnemy(role: M1Enemy['role'], lane: Lane, z: number, hp?: number): void;
  spawnProp(
    kind: M1Prop['kind'],
    lane: Lane,
    z: number,
    hp: number,
    weapon?: M1Snapshot['weaponId'],
    mutex?: number,
  ): M1Prop;
  spawnRoute01Boss(): void;
  spawnBeat(i: number): void;
  openWeaponCrate(p: M1Prop): void;
  deployTurret(side: -1 | 1): void;
  damageSquad(loss: number, x: number, z: number, cause: string, id: number, role?: DamageRecord['sourceRole']): void;
  reinforce(amount: number, source: string): void;
  damageEnemy(
    enemy: M1Enemy,
    damage: number,
    crit: boolean,
    chain: boolean,
    kind?: M1Projectile['kind'],
    shot?: M1Projectile,
    visualKindOverride?: M1Projectile['visualKind'],
    damageSource?: string,
  ): void;
  grantRelic(label: string, x: number, z: number): void;
  relay(hero: RelayHero): void;
  getDashCooldownDuration(): number;
  reveal(gate: M1Gate): void;
  beatsFired: boolean[];
}
function setup(id: StageId = '2-1', options: Partial<CampaignRunConfig> = {}) {
  const config: CampaignRunConfig = { ...createDefaultRunConfig(id, 'engineers', seed), ...options };
  const sim = new M1CoreSimulation(config);
  sim.startRun();
  const f = sim as unknown as Scene;
  f.arena.clear();
  f.beatsFired.fill(true);
  f.gates = [];
  f.props = [];
  f.enemies = [];
  f.projectiles = [];
  f.fireCooldown = f.mechFireCooldown = 100;
  f.hitstopTimer = 0;
  const step = (ticks = 1) => {
    const events: SimEvent[] = [];
    for (let i = 0; i < ticks; i++) events.push(...sim.step(dt).events);
    return events;
  };
  let shotId = -1;
  function shoot(x: number, z: number, extra: Partial<M1Projectile> = {}) {
    const p: M1Projectile = {
      id: shotId--,
      x,
      y: 1,
      z,
      originX: x,
      vx: 0,
      vz: -20,
      damage: 100,
      kind: 'cyan',
      source: 'player',
      pierceLeft: 0,
      life: 0.5,
      weaponId: 'rivet_rifle',
      firedTick: f.tick,
      ...extra,
    };
    f.projectiles.push(p);
    return p;
  }
  function encounter() {
    f.spawnRoute01Boss();
    const b = f.boss;
    b.phase = 1;
    b.entryProgress = 1;
    b.phaseTimer = 0;
    return b;
  }
  return { sim, f, step, shoot, encounter };
}

describe('出击队、正式主武器与补给', () => {
  it.each(PLAYABLE_SQUAD_CONFIGS)('$leaderName 的开局、翻门倍率、炮台与滑步', (squad) => {
    const { sim, f, step, shoot } = setup('1-1', { squadId: squad.id });
    expect(sim.getSnapshot().weaponId).toBe(squad.weaponId);
    expect(f.getDashCooldownDuration()).toBeCloseTo(1.85 * squad.dashCooldownScale, 1);
    f.deployTurret(1);
    expect(sim.getSnapshot().turrets[0]!.maxLife).toBe(14 + squad.turretBonusSec);
    f.spawnGatePair(-8, { kind: 'add', value: -5, stepHp: 1000 }, { kind: 'add', value: 1 });
    shoot(-1.6, -8);
    step();
    expect(f.gates[0]!.chargeAccum).toBeCloseTo(62 * (1 + squad.gateChargeBonus));
    sim.setTargetX(1.6);
    step(6);
    expect(sim.getSnapshot().projectiles.some((p) => p.kind === 'wave')).toBe(squad.hasMiniCrescent);
    sim.reset(createDefaultRunConfig('2-1', squad.id, seed));
    expect(sim.getSnapshot().startingSquadId).toBe(squad.id);
    sim.reset(seed, squad.id);
    expect(sim.getSnapshot().stageId).toBe('1-3');
  });
  it.each(FORMAL_WEAPON_CONFIGS)('$id 实际开火与命中', (weapon) => {
    const { sim, f, step } = setup('3-1', { carryOver: { weaponId: weapon.id } });
    f.spawnSpecialEnemy('healer_bot', 0, -8, 1000);
    f.fireCooldown = 0;
    const events = step();
    const shots = sim.getSnapshot().projectiles;
    expect(events).toContainEqual(expect.objectContaining({ type: 'fire', weaponId: weapon.id }));
    switch (weapon.id) {
      case 'arc_coil':
        expect(shots[0]!.weaponId).toBe('arc_coil');
        break;
      case 'sonic_cannon':
        expect(shots[0]).toMatchObject({ kind: 'wave', pierceLeft: 9 });
        break;
      case 'dual_pulse':
        expect(f.fireCooldown).toBeCloseTo(0.145 - dt);
        break;
      case 'rivet_rifle':
        expect(f.fireCooldown).toBeCloseTo(0.165 - dt);
        break;
      case 'micro_missiles':
        expect(shots.map((p) => p.kind)).toEqual(['missile', 'missile']);
        break;
      case 'breach_shotgun':
        expect(shots.map((p) => p.vx)).toEqual([-2.1, 0, 2.1]);
        break;
    }
    const enemy = f.enemies[0]!;
    step(14);
    expect(enemy.hp).toBeLessThan(enemy.maxHp);
  });
  it('凌工链闪不重击目标、超距停止，浮游机锁定后排并退出', () => {
    const { sim, f, step, shoot } = setup('2-1', { squadId: 'electricians' });
    for (const z of [-5, -8, -11, -14, -26]) f.spawnSpecialEnemy('healer_bot', 0, z, 900);
    shoot(-1.6, -5, { weaponId: 'arc_coil' });
    const arcs = step().filter((e) => e.type === 'chain_arc');
    expect(arcs).toHaveLength(2);
    expect(new Set(arcs.map((a) => a.z2)).size).toBe(2);
    expect(f.enemies[3]!.hp).toBe(900);
    f.enemies = f.enemies.filter((_, i) => i === 0 || i === 4);
    shoot(-1.6, f.enemies[0]!.z, { weaponId: 'arc_coil' });
    expect(step().some((e) => e.type === 'chain_arc')).toBe(false);
    f.enemies = [];
    step(93);
    f.spawnSpecialEnemy('healer_bot', 1, -20, 900);
    expect(step(6).some((ev) => ev.type === 'chain_arc')).toBe(true);
    expect(sim.getSnapshot().arcDrone).toMatchObject({ active: true, aimX: LANE_X[1] });
    expect(f.enemies[0]!.hp).toBeLessThan(900);
    step(155);
    expect(sim.getSnapshot().arcDrone).toBeNull();
  });
  it('凌工换装后保留浮游机，其他武器与残影不会重复继承电弧枪的两跳链闪', () => {
    const { sim, f, step, shoot } = setup('2-1', {
      squadId: 'electricians',
      carryOver: { weaponId: 'dual_pulse', coreBuild: 'courier_afterimage' },
    });
    for (const z of [-5, -8, -11]) f.spawnSpecialEnemy('healer_bot', 0, z, 900);
    shoot(-1.6, -5, { weaponId: 'dual_pulse' });
    expect(step().some((e) => e.type === 'chain_arc')).toBe(false);
    shoot(-1.6, f.enemies[0]!.z, { kind: 'wave', weaponId: undefined });
    expect(step().some((e) => e.type === 'chain_arc')).toBe(false);
    shoot(-1.6, f.enemies[0]!.z, { weaponId: 'arc_coil' });
    expect(step().filter((e) => e.type === 'chain_arc')).toHaveLength(2);
    f.enemies = [];
    step(93);
    expect(sim.getSnapshot().arcDrone?.active).toBe(true);
  });
  it('声波震退冲锋货车，临时军火箱到期恢复原装备', () => {
    const { sim, f, shoot, step } = setup('3-1', { carryOver: { weaponId: 'sonic_cannon' } });
    f.spawnSpecialEnemy('cargo_truck', 0, -8);
    const truck = f.enemies[0]!;
    truck.charging = true;
    truck.truckState = 'charging';
    shoot(-1.6, -8, { kind: 'wave', weaponId: 'sonic_cannon' });
    step();
    expect(truck.z).toBeLessThan(-8);
    expect(truck.stunTimer).toBeGreaterThan(0);
    f.enemies = [];
    f.openWeaponCrate(f.spawnProp('weapon_crate', 0, -8, 1, 'overload_gatling'));
    expect(sim.getSnapshot()).toMatchObject({ overclockTimer: 20, weaponId: 'overload_gatling' });
    f.hitstopTimer = 0;
    step(1199);
    expect(sim.getSnapshot().weaponId).toBe('overload_gatling');
    step();
    expect(sim.getSnapshot().weaponId).toBe('sonic_cannon');
  });
});

describe('大坝机关', () => {
  it('断路器按关联编号切断对应电弧，本步即安全，另一路继续放电', () => {
    const { sim, f, shoot, step } = setup();
    f.arena.conduit(0, -6, 10);
    f.arena.conduit(1, -6, 10);
    for (const c of f.arena.conduits) {
      c.state = 'active';
      c.z = 0;
      c.timer = 1;
    }
    const [l, r] = f.arena.conduits;
    expect(f.props[0]).toMatchObject({ id: l!.breakerId, linkedConduitId: l!.id });
    shoot(-1.6, -1);
    const events = step();
    expect(events.filter((ev) => ev.type === 'breaker_cut')).toHaveLength(1);
    expect(l!.state).toBe('cut');
    expect(r!.state).toBe('active');
    expect(sim.getDamageRecords()).toHaveLength(0);
    f.playerX = f.targetX = 1.6;
    expect(step()).toContainEqual(expect.objectContaining({ type: 'arc_conduit_zap', lane: 1 }));
    expect(sim.getDamageRecords()[0]).toMatchObject({
      sourceRole: 'arc_conduit',
      sourceEntityId: r!.id,
      actualLoss: 7,
    });
  });
  it('未断电时按节拍从 idle 经 warning 到 active', () => {
    const { f, step } = setup();
    f.arena.conduit(0, -18, 10);
    const c = f.arena.conduits[0]!;
    expect(c.state).toBe('idle');
    step(32);
    expect(c.state).toBe('warning');
    step(52);
    expect(c.state).toBe('active');
  });
  it('电容柱逐发充能，只释放一次，精确包含 10.0 米且排除 10.0001 米', () => {
    const { f, shoot, step } = setup();
    f.arena.pylon(0, -12);
    const pillar = f.arena.pylons[0]!;
    expect(pillar.charge).toBe(0);
    shoot(pillar.x, pillar.z, { damage: 115 });
    step();
    expect(pillar.charge).toBe(0.5);
    for (const d of [9.9999, 10, 10.0001]) {
      f.spawnSpecialEnemy('shieldbot', 0, pillar.z - d, 800);
      f.enemies.at(-1)!.speed = 0;
    }
    shoot(pillar.x, pillar.z, { damage: 115 });
    shoot(pillar.x, pillar.z);
    const emp = step().filter((e) => e.type === 'pylon_emp');
    expect(emp).toHaveLength(1);
    expect(emp[0]!.radius).toBe(10);
    expect(pillar).toMatchObject({ charge: 1, discharged: true });
    expect(f.enemies.map((e) => e.hp)).toEqual([615, 615, 800]);
    expect(f.enemies.map((e) => e.stunTimer ?? 0)).toEqual([2, 2, 0]);
  });
  it('扫描机只取三次最终选道，可用左左右诱导后反向切道', () => {
    const { sim, f, step } = setup('2-2');
    for (let i = 0; i < 70; i++) {
      sim.setTargetX(-1.4 + Math.sin(i) * 0.1);
      step();
    }
    sim.togglePause();
    step(90);
    sim.togglePause();
    f.status = 'choosing';
    step(60);
    f.status = 'playing';
    expect(f.arena.decisions).toEqual([]);
    const pass = (x: number) => {
      f.playerX = f.targetX = x;
      f.spawnGatePair(1, { kind: 'add', value: 1 }, { kind: 'add', value: 1 });
      step();
    };
    pass(1.5);
    pass(-1.5);
    expect(f.arena.predict()).toBeNull();
    pass(-1.5);
    pass(1.5);
    expect(f.arena.decisions).toEqual([0, 0, 1]);
    f.spawnSpecialEnemy('patch_drone', 0, -11);
    expect(f.enemies[0]!.predictedLane).toBe(0);
    step();
    expect(f.arena.slowTimer).toBe(0);
    f.playerX = f.targetX = -1.6;
    f.spawnSpecialEnemy('patch_drone', 1, -11);
    step();
    expect(f.arena.slowTimer).toBeGreaterThan(0);
    f.spawnProp('laser_wall', 1, 1.64, 9999);
    step();
    expect(f.arena.decisions).toEqual([0, 1, 0]);
  });
  it('横移闸门相对轨迹扫掠、临近锁定和单排互斥', () => {
    const { f, step, shoot } = setup('2-2');
    const cfg: DirectorGateConfig = { kind: 'add', value: -4, stepHp: 1000, moving: true };
    f.spawnGatePair(-16, cfg, cfg);
    const g = f.gates[0]!;
    step();
    expect(g.x).not.toBe(g.moving!.prevX);
    expect(Number.isFinite(sweptGateTime(g, 0, -6, g.z, 4, g.z, 0.3, 0.5))).toBe(true);
    expect(sweptGateTime(g, 0, -6, g.z, 4, g.z - 10, 0.3, 0.5)).toBe(Infinity);
    shoot(-6, g.z, { kind: 'wave', vx: 600, damage: 20 });
    step();
    expect(f.gates.filter((g) => g.chargeAccum > 0)).toHaveLength(1);
    step(28);
    expect(g.moving?.locked).toBe(true);
    const x = g.x;
    step(15);
    expect(g.x).toBe(x);
    f.gates.forEach((v) => {
      v.z = 0.88;
    });
    f.targetX = 1.6;
    expect(step(6).filter((ev) => ev.type === 'gate_entered')).toHaveLength(1);
    expect(f.gates).toHaveLength(0);
  });
});

describe('圣殿幻觉门与四位伙伴接力', () => {
  function mirage() {
    const scene = setup('3-1');
    scene.f.spawnGatePair(
      -15,
      { kind: 'add', mirage: true, value: -6, mutexGroupId: 73, stepHp: 50 },
      { kind: 'add', value: 2 },
    );
    const gate = scene.f.gates[0]!;
    const crate = scene.f.spawnProp('weapon_crate', 1, -15, 300, 'sonic_cannon', 73);
    return { ...scene, gate, crate };
  }
  it('三发验真，继续翻蓝并超频，互斥锁定发生在翻蓝时', () => {
    const { gate, crate, shoot, step, sim } = mirage();
    const ids = { id: gate.id, pairId: gate.pairId, mutexGroupId: 73 };
    expect(gate).toMatchObject({ displayedValue: 15, value: 15, revealState: 'disguised', revealHits: 0 });
    shoot(gate.x, gate.z, { kind: 'wave' });
    step(3);
    expect(gate.revealHits).toBe(1);
    shoot(gate.x, gate.z);
    step();
    expect(gate.revealState).toBe('disguised');
    shoot(gate.x, gate.z);
    expect(step().filter((e) => e.type === 'mirage_revealed')).toHaveLength(1);
    expect(gate).toMatchObject({
      ...ids,
      actualValue: -6,
      displayedValue: -6,
      revealState: 'revealed',
      revealHits: 3,
    });
    expect(crate.destroyed).toBe(false);
    shoot(gate.x, gate.z, { damage: 500 });
    step();
    expect(gate).toMatchObject({ ...ids, flippedFromRed: true, overclocked: false });
    expect(gate.displayedValue).toBeGreaterThan(0);
    expect(crate.mutexLocked).toBe(true);
    expect(sim.getSnapshot().mutexResolvedGroups).toEqual([73]);
    step(4);
    shoot(gate.x, gate.z, { damage: 400 });
    step();
    expect(gate).toMatchObject({ ...ids, overclocked: true, actualValue: gate.value, displayedValue: gate.value });
  });
  it.each(['sonic_cannon', 'mirror_prism', 'sunian'])('%s 可以瞬间识破幻觉且保留另一侧选择权', (method) => {
    const { gate, crate, shoot, step, sim, f } = mirage();
    if (method === 'sunian') f.relay('sunian');
    else {
      if (method === 'mirror_prism') sim.grantSpecificRelic('mirror_prism');
      shoot(gate.x, gate.z, { weaponId: method === 'sonic_cannon' ? 'sonic_cannon' : 'rivet_rifle' });
    }
    expect(step().filter((e) => e.type === 'mirage_revealed')).toHaveLength(1);
    expect(gate.revealState).toBe('revealed');
    f.openWeaponCrate(crate);
    expect(gate.mutexLocked).toBe(true);
  });
  it('直接驶入按配置的负值扣兵并记录真实战损', () => {
    const { gate, step, sim } = mirage();
    gate.z = 1;
    step();
    expect(sim.getSnapshot().troopCount).toBe(2);
    expect(sim.getDamageRecords()[0]).toMatchObject({
      sourceRole: 'mirage_gate',
      sourceEntityId: gate.id,
      actualLoss: 6,
    });
  });
  it('接力展示进度、独立语音与攻击，退场后清空', () => {
    const { f, sim, step } = mirage();
    for (const hero of ['achi', 'linggong', 'tieshu', 'sunian'] as const) {
      f.spawnSpecialEnemy('healer_bot', 1, -22, 800);
      f.relay(hero);
      const events = step();
      expect(events).toContainEqual({ type: 'voice', lineId: 'relay_' + hero });
      expect(events.filter((e) => e.type === 'ally_relay')).toHaveLength(1);
      expect(sim.getSnapshot().activeRelays).toHaveLength(1);
      expect(sim.getSnapshot().activeRelays[0]!.progress).toBeGreaterThan(0);
      if (hero === 'achi') expect(sim.getSnapshot().overclockTimer).toBeGreaterThan(0);
      if (hero === 'linggong') expect(f.enemies.at(-1)!.stunTimer).toBeGreaterThan(0);
      if (hero === 'tieshu') expect(f.projectiles.filter((p) => p.kind === 'missile')).toHaveLength(12);
      f.enemies = [];
      f.projectiles = [];
      step(135);
      expect(sim.getSnapshot().activeRelays).toHaveLength(0);
    }
  });
});

describe('精英反制', () => {
  it('双盾交替换边，绕侧、导弹与换盾窗口均可破防', () => {
    const { encounter, f, shoot, step } = setup('1-1', { carryOver: { troops: 32 } });
    const b = encounter();
    const shot = shoot(1.5, -2);
    f.projectiles = [];
    const mult = () => eliteHitMultiplier(b, shot, f.props);
    const frontal = mult();
    shot.kind = 'missile';
    expect(mult()).toBeGreaterThan(frontal);
    shot.kind = 'cyan';
    shot.x = -1.5;
    expect(mult()).toBeGreaterThan(frontal);
    step(55);
    f.targetX = 1.6;
    step(63);
    expect(b.eliteState?.weakpointExposed).toBe(true);
    shot.x = 0;
    expect(mult()).toBe(2);
    step(98);
    expect(b.shieldLane).toBe(-1);
    b.hp = b.maxHp * 0.49;
    expect(step()).toContainEqual({ type: 'boss_phase', phase: 2 });
  });
  it.each(['fuel_barrel', 'container_block'] as const)('冲压车诱撞 %s 精确瘫痪 2.6 秒，可侧切破核', (kind) => {
    const { encounter, f, step, shoot } = setup('1-2');
    const b = encounter();
    step(46);
    expect(b.eliteState?.lockedLane).toBe(0);
    const obstacle = f.props[0]!;
    obstacle.kind = kind;
    const shot = shoot(-1.6, -1);
    f.projectiles = [];
    const front = eliteHitMultiplier(b, shot, f.props);
    shot.x = 1.6;
    expect(eliteHitMultiplier(b, shot, f.props)).toBeGreaterThan(front);
    for (let i = 0; i < 80 && b.stunTimer === 0; i++) step();
    expect(b.stunTimer).toBe(2.6);
    expect(obstacle.destroyed).toBe(true);
    step(155);
    expect(b.stunTimer).toBeGreaterThan(0);
    step();
    expect(b.stunTimer).toBe(0);
  });
  it.each(['breaker_switch', 'surge_pylon'])('清道夫受到 %s 反制即剥甲', (kind) => {
    const { encounter, f, shoot, step } = setup('2-1');
    const b = encounter();
    step(46);
    expect(b.eliteState?.weakpointExposed).toBe(false);
    const prop = f.props.find((p) => p.kind === kind)!;
    expect(prop.lane).not.toBe(b.eliteState!.lockedLane);
    shoot(prop.x, prop.z, { damage: 1000 });
    expect(step().some((e) => e.type === 'boss_shield_broken')).toBe(true);
    expect(b.eliteState?.weakpointExposed).toBe(true);
    expect(b.stunTimer).toBeGreaterThan(0);
  });
  it('蜘蛛母体和子群同时受 EMP，链闪武器克制母体，未躲避则减速', () => {
    const { encounter, f, step, shoot } = setup('2-2');
    const b = encounter();
    step(46);
    expect(f.enemies).toHaveLength(6);
    const pillar = f.props.find((p) => p.kind === 'surge_pylon')!;
    const p = shoot(pillar.x, pillar.z, { damage: 500 });
    const normal = eliteHitMultiplier(b, p, f.props);
    p.weaponId = 'arc_coil';
    expect(eliteHitMultiplier(b, p, f.props)).toBeGreaterThan(normal);
    step();
    expect(b.stunTimer).toBe(2);
    expect(f.enemies.every((e) => e.stunTimer === 2)).toBe(true);
    const unsafe = setup('2-2', { carryOver: { troops: 35 } });
    unsafe.encounter();
    unsafe.step(120);
    expect(unsafe.f.arena.slowTimer).toBeGreaterThan(0);
  });
  it('镜像卫士试射真假反馈不同，苏念破除假身', () => {
    const { f, encounter, shoot, step } = setup('3-1');
    const b = encounter();
    step(46);
    const decoy = f.props.find((p) => p.kind === 'mirror_decoy')!;
    shoot(decoy.x, b.z);
    step();
    expect(b.hp).toBe(b.maxHp);
    expect(b.hitFlash).toBe(0);
    shoot(-decoy.x, b.z);
    step();
    expect(b.hp).toBeLessThan(b.maxHp);
    expect(b.hitFlash).toBeGreaterThan(0);
    f.relay('sunian');
    step();
    expect(b.eliteState!.decoySide).toBeUndefined();
    expect(decoy.destroyed).toBe(true);
  });
  it.each([0, 1] as const)('3-1 投影锁定当前车道 %i，跨道散弹衰减，真身侧切道与破幻生效', (lane) => {
    const { f, encounter, shoot, step } = setup('3-1');
    f.playerX = f.targetX = laneX(lane);
    const boss = encounter();
    step(46);
    expect(boss.eliteState?.decoySide).toBe(lane);
    const coreX = boss.eliteState!.weakpointX;
    const shot = shoot(coreX, boss.z, { kind: 'flak', originX: laneX(lane) });
    expect(eliteHitMultiplier(boss, shot, f.props)).toBeCloseTo(0.15);
    shot.originX = coreX;
    expect(eliteHitMultiplier(boss, shot, f.props)).toBeCloseTo(1.45);
    const sonic = shoot(laneX(lane), boss.z, { weaponId: 'sonic_cannon' });
    expect(eliteHitMultiplier(boss, sonic, f.props)).toBe(0);
    expect(boss.eliteState?.decoySide).toBeUndefined();
    expect(eliteHitMultiplier(boss, shot, f.props)).toBeCloseTo(1.65);
    expect(eliteHitMultiplier(boss, sonic, f.props)).toBeLessThan(1);
  });
  it.each([0, 1] as const)('镜像工程班封锁前半局偏好道 %i，反向诱骗使其暴露弱点', (lane) => {
    const { f, encounter, shoot, step } = setup('3-2');
    f.halfLane = lane;
    f.playerX = f.targetX = -laneX(lane);
    const b = encounter();
    step(46);
    expect(b.eliteState?.lockedLane).toBe(lane);
    const p = shoot(laneX(lane), -2);
    f.projectiles = [];
    const blocked = eliteHitMultiplier(b, p, f.props);
    p.x = -p.x;
    expect(eliteHitMultiplier(b, p, f.props)).toBeGreaterThan(blocked);
    step(70);
    // 首拍在安全侧静止不会让精英眩晕。次拍改锁当前车道，此时主动切回才暴露弱点。
    expect(b.stunTimer).toBe(0);
    expect(b.eliteState!.weakpointExposed).toBe(false);
    b.attackTimer = 0;
    step();
    expect(b.eliteState).toMatchObject({ lockedLane: 1 - lane, preferredLane: 1 - lane });
    f.targetX = laneX(lane);
    step(70);
    expect(b.stunTimer).toBeGreaterThan(0);
    expect(b.eliteState!.weakpointExposed).toBe(true);
  });
});

describe('VOLT-02', () => {
  it('旋转涡轮实体坐标命中、独立损伤、双破后麻痹 180 步', () => {
    const { f, step, encounter, shoot } = setup('2-3');
    const b = encounter();
    b.phase = 2;
    rotateTurbines(b, 0);
    const x = b.podLeftX!;
    step(10);
    const rev = b.tacticRevision;
    step(10);
    expect(b.tacticRevision).toBe(rev);
    expect(b.podLeftX).not.toBe(x);
    shoot(0, b.podLeftZ!, { damage: 99999 });
    step();
    expect(b.capLeftHp).toBe(b.capLeftMaxHp);
    shoot(b.podLeftX!, b.podLeftZ!, { damage: 99999 });
    step();
    expect(b.capLeftBroken).toBe(false);
    b.voltWindow = 'exposed';
    b.exposedLane = 0;
    shoot(b.podLeftX!, b.podLeftZ!, { damage: 99999 });
    step();
    expect(b.capLeftBroken).toBe(true);
    expect(b.capRightHp).toBe(b.capRightMaxHp);
    expect(b.tacticRevision).toBeGreaterThan(rev);
    b.exposedLane = 1;
    shoot(b.podRightX!, b.podRightZ!, { damage: 99999 });
    expect(step()).toContainEqual({ type: 'voice', lineId: 'linggong_turbine_down' });
    expect(b.stunTimer).toBe(3);
    step(179);
    expect(b.stunTimer).toBeCloseTo(dt, 8);
    expect(b.phase).toBe(2);
    expect(f.arena.balls).toHaveLength(0);
    step();
    expect(b.stunTimer).toBe(0);
    expect(b.phase).toBe(3);
  });
  it('球形闪电末段锁定后直线飞行，可跨道躲避', () => {
    const { f, sim, step, encounter } = setup('2-3');
    const b = encounter();
    b.phase = 2;
    b.attackTimer = 0;
    step();
    const ball = f.arena.balls[0]!;
    const vx = ball.vx;
    sim.setTargetX(1.6);
    step(18);
    expect(ball.vx).not.toBe(vx);
    step(60);
    expect(ball.locked).toBe(true);
    const lockedVx = ball.vx;
    sim.setTargetX(-1.6);
    step(29);
    expect(ball.vx).toBe(lockedVx);
    step(22);
    expect(sim.getDamageRecords()).toHaveLength(0);
  });
  it.each(['hit', 'dodge', 'emp'])('落雷预警与安全区 %s', (action) => {
    const { sim, step, encounter, f, shoot } = setup('2-3', { carryOver: { troops: 20 } });
    const b = encounter();
    b.phase = 3;
    b.attackTimer = 0;
    step();
    const zone = f.arena.storms[0]!;
    expect(zone.struck).toBe(false);
    expect(zone.progress).toBeLessThan(0.1);
    if (action === 'dodge') sim.setTargetX(1.6);
    if (action === 'emp') {
      f.arena.pylon(1, -13);
      shoot(1.76, -13, { damage: 300 });
    }
    step(60);
    expect(zone.struck).toBe(action !== 'emp');
    expect(sim.getDamageRecords()).toHaveLength(action === 'hit' ? 1 : 0);
    if (action === 'hit') expect(sim.getDamageRecords()[0]?.sourceRole).toBe('boss_storm_strike');
  });
});

describe('OMNI v9.9 主动操作与终局', () => {
  it('点两次保送仍可反悔，旧弹、自动火力和接力无法替代主动瞄准，四环全部击破才进入总闸', () => {
    const { sim, f, encounter, shoot, step } = setup('3-3', { squadId: 'electricians' });
    const b = encounter();
    f.deployTurret(-1);
    f.deployTurret(1);
    f.fireCooldown = 0;
    f.playerX = f.targetX = 0;
    offerPlaque(b, 0, f.arena);
    const p = b.metaPlaque!;
    expect(sim.acceptFakePlaqueOffer()).toContain('休假');
    expect(sim.acceptFakePlaqueOffer()).toContain('签字');
    expect(p.fakeAcceptClicks).toBe(2);
    const passive = step(220);
    expect(
      passive.some((ev) => ev.type === 'victory' || ev.type === 'defeat' || ev.type === 'meta_plaque_shattered'),
    ).toBe(false);
    expect(sim.getSnapshot().status).toBe('playing');
    expect(p.hp).toBe(p.maxHp);
    expect(p.swipeUnlocked).toBe(false);
    const before = b.tacticRevision;
    sim.setTargetX(p.sealX);
    step(6);
    expect(p.swipeUnlocked).toBe(true);
    expect(b.tacticRevision).toBeGreaterThan(before);
    for (const hero of ['achi', 'sunian', 'tieshu', 'linggong'] as const) f.relay(hero);
    expect(f.arena.relays).toHaveLength(0);
    for (const attack of [
      { source: 'auto' },
      { source: 'turret' },
      { firedTick: p.unlockTick - 1 },
      { kind: 'missile' },
      { weaponId: undefined },
    ] as Partial<M1Projectile>[]) {
      shoot(p.sealX, b.z, { damage: 90000, ...attack });
    }
    step();
    expect(p.hp).toBe(p.maxHp);
    const shattered: SimEvent[] = [];
    for (let i = 0; i < 1200 && p.active; i++)
      shattered.push(...step().filter((ev) => ev.type === 'meta_plaque_shattered'));
    expect(shattered).toHaveLength(1);
    expect(p.shattered).toBe(true);
    expect(b.dataRings).toHaveLength(4);
    expect(b.phase).toBe(2);
    f.fireCooldown = 100;
    for (let i = 0; i < 4; i++) {
      expect(b.masterSwitch).toBeFalsy();
      shoot(1.5, b.z, { damage: 90000 });
      step();
      expect(b.dataRings!.filter((r) => r.broken)).toHaveLength(i + 1);
    }
    expect(b.phase).toBe(3);
    expect(b.masterSwitch?.active).toBe(true);
  });
  it('居中挂机冻结推进与伤害，2.5 / 5 秒提示升级，滑出再归中仅结算一次', () => {
    const { sim, f, encounter, step } = setup('3-3');
    const b = encounter();
    f.playerX = f.targetX = 0;
    openSwitch(b, 0, f.arena);
    const sw = b.masterSwitch!;
    const start = sim.getSnapshot();
    expect(sw.needsExit).toBe(true);
    expect(getBossHudDirective(b)).toContain('滑出');
    step(149);
    expect(sw.promptLevel).toBe(0);
    step();
    expect(sw.promptLevel).toBe(1);
    sim.togglePause();
    sim.step(5);
    sim.setTargetX(1.6);
    sim.togglePause();
    step(149);
    expect(sw.promptLevel).toBe(1);
    step();
    expect(sw.promptLevel).toBe(2);
    f.damageSquad(99, 0, PLAYER_Z, 'laser_wall', 77);
    sim.setTargetX(0.44);
    step(60);
    sim.setTargetX(0);
    step(60);
    expect(sw.displacementAccum).toBeLessThan(0.45);
    expect(sw.pulled).toBe(false);
    expect(sim.getSnapshot()).toMatchObject({
      scrollDistance: start.scrollDistance,
      troopCount: start.troopCount,
      status: 'playing',
    });
    sim.setTargetX(-1.6);
    step(16);
    expect(sw.pulled).toBe(false);
    expect(sw.displacementAccum).toBeGreaterThanOrEqual(0.45);
    sim.setTargetX(0);
    // 纯归中停靠绝不代玩家拉下总闸（H-01）
    step(60);
    expect(sw.alignedAtCenter).toBe(true);
    expect(sw.pulled).toBe(false);
    expect(sw.pullProgress).toBe(0);
    // 半途松手弹簧复位
    expect(sim.setMasterSwitchPull(0.55, false)).toBe(false);
    expect(sw.phase).toBe('pulling');
    sim.releaseMasterSwitchPull();
    expect(sw.pullProgress).toBe(0);
    expect(sw.phase).toBe('ready_center');
    // 亲手拉满并提交后先触发 v2.7.0 方案 A 假断电反转 -> OMNI Ω 第四阶段觉醒，击杀 OMNI Ω 后正式解放胜利
    expect(sim.setMasterSwitchPull(1, true)).toBe(true);
    const awakenEvents = step(120);
    expect(sw.pulled).toBe(true);
    expect(awakenEvents.filter((e) => e.type === 'master_switch_pulled')).toHaveLength(1);
    expect(awakenEvents).toContainEqual({ type: 'boss_phase', phase: 4 });
    const omegaSnap = sim.getSnapshot();
    expect(omegaSnap.status).toBe('playing');
    expect(omegaSnap.boss?.phase).toBe(4);
    expect(omegaSnap.boss?.omniOmega?.maxHp).toBeGreaterThan(0);

    // 击溃 OMNI Ω 第四阶段奇点核心后正式进入解放并播报 omni99_epilogue 与 victory
    f.boss!.omniOmega!.hp = 1;
    f.boss!.hp = 1;
    f.boss!.omniOmega!.exposedTimer = 2;
    f.fireCooldown = 0;
    sim.setTargetX(0);
    const victoryEvents = step(260);
    expect(victoryEvents.filter((e) => e.type === 'victory')).toHaveLength(1);
    expect(victoryEvents).toContainEqual({ type: 'voice', lineId: 'omni99_epilogue' });
    expect(sim.getSnapshot().status).toBe('victory');
  });
  it('120 种初始位置与帧间隔下挂机与纯归中不触发，主动归中后显式拉闸均可完成', () => {
    const rates = [1 / 6, 1 / 20, 1 / 30, 1 / 60, 1 / 90, 1 / 120, 0.25, 0.35, 5];
    for (let i = 0; i < 120; i++) {
      const { sim, f, encounter } = setup('3-3', { seed: 990000 + i * 17 });
      const x = [-0.55, 0.55, -0.48, 0.48, 0, 0.1911809425, -0.550001, 0.550001][i] ?? -1.68 + (3.36 * i) / 119;
      const b = encounter();
      f.playerX = f.targetX = x;
      openSwitch(b, x, f.arena);
      const sw = b.masterSwitch!;
      const frame = rates[i % rates.length]!;
      for (let j = 0; j < 90; j++) sim.step(dt);
      sim.step(frame);
      expect(sw.pullProgress).toBe(0);
      expect(sw.pulled).toBe(false);
      if (sw.phase === 'await_exit') {
        sim.setTargetX(1.65);
        for (let n = 0; n < 22 && sw.needsExit; n++) sim.step(frame);
      }
      sim.setTargetX(0);
      for (let n = 0; n < 40 && !sw.alignedAtCenter; n++) sim.step(frame);
      expect(sw.alignedAtCenter, 'x=' + x).toBe(true);
      expect(sw.pulled, '纯归中不自动拉闸 x=' + x).toBe(false);
      expect(sim.setMasterSwitchPull(1, true), '显式拉闸 x=' + x).toBe(true);
      expect(sw.pulled, 'x=' + x).toBe(true);
      expect(sw.displacementAccum).toBeGreaterThanOrEqual(0.45);
      expect(Math.abs(sim.getSnapshot().playerX)).toBeLessThanOrEqual(0.55);
    }
  });
});

describe('战损归因', () => {
  it('终击只统计实际剩余兵力，主损失、遭遇战损失及护盾各自独立', () => {
    const { f, sim, step, encounter } = setup('1-1');
    f.aegisCharges = 1;
    f.damageSquad(6, 0, 1, 'laser_wall', 11);
    f.damageSquad(9, 0, 1, 'container_block', 13);
    f.invulnTimer = 0;
    f.dashShieldTimer = 0.5;
    f.damageSquad(3, 0, 1, 'sniper_drone', 12);
    f.invulnTimer = 0;
    f.spawnGatePair(1, { kind: 'add', value: -7 }, { kind: 'add', value: 2 });
    step();
    expect(f.troopCount).toBe(1);
    f.invulnTimer = 0;
    f.hitstopTimer = 0;
    encounter();
    f.spawnSpecialEnemy('healer_bot', 0, 1);
    const id = f.enemies[0]!.id;
    step();
    const summary = sim.getSnapshot().damageSummary;
    expect(summary).toMatchObject({
      totalActualLoss: 8,
      totalRequestedLoss: 28,
      recordsCount: 5,
      preventedHits: { aegis: 1, invuln: 1, dash_shield: 1 },
      primaryLossSource: { role: 'red_gate', actualLoss: 7 },
      encounterLossSource: { role: 'healer_bot', actualLoss: 1 },
      finalBlow: {
        sourceEntityId: id,
        sourceRole: 'healer_bot',
        requestedLoss: 3,
        actualLoss: 1,
        troopsBefore: 1,
        troopsAfter: 0,
      },
    });
    expect(summary.actionableTip).toContain('红门');
    expect(sim.getDamageRecords().reduce((sum, r) => sum + r.actualLoss, 0)).toBe(8 - f.troopCount);
    sim.reset(seed);
    expect(sim.getDamageRecords()).toHaveLength(0);
  });
  it('急停按保底后兵力计算实际减员，镜面弹反单独计数', () => {
    const { sim, f } = setup('2-3', {
      carryOver: { coreBuild: 'courier_afterimage', synergyBuild: 'aegis_overdrive' },
    });
    sim.grantSpecificRelic('red_estop');
    f.dashShieldTimer = 0.5;
    f.damageSquad(30, 0, PLAYER_Z, 'boss_railgun', 10);
    f.invulnTimer = 0;
    f.damageSquad(30, 0, PLAYER_Z, 'boss_railgun', 10);
    expect(sim.getSnapshot().damageSummary).toMatchObject({
      totalActualLoss: 5,
      preventedHits: { parry: 1, estop: 1 },
    });
    expect(f.troopCount).toBe(3);
  });
});

describe('连闯成长、针对补丁和挑战模式', () => {
  it('12 件遗物均可抽取，每局四槽、升级、满级转换，普通关保留三槽', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 48; i++) {
      let relicLevels: NonNullable<RunConfig['carryOver']>['relicLevels'] = {};
      let s!: M1Snapshot;
      const nodes = ['1-1', '1-3', '2-1', '2-3', '3-1', '3-3'] as const;
      for (const [index, id] of nodes.entries()) {
        const { sim, f } = setup(id, { mode: 'overcontrol_run', seed: seed + i + index, carryOver: { relicLevels } });
        for (let j = 0; j < 9; j++) f.grantRelic('测试', 0, -1);
        s = sim.getSnapshot();
        relicLevels = Object.fromEntries(s.relicSummaries.map((r) => [r.id, r.level]));
        expect(s.relicSummaries.reduce((n, r) => n + r.level, 0)).toBe([1, 3, 4, 6, 7, 8][index]);
        expect(s.relicSummaries.length).toBeLessThanOrEqual(4);
      }
      expect(s.relicSummaries).toHaveLength(4);
      expect(s.relicMaxConversions).toBe(0);
      for (const item of s.relicSummaries) {
        seen.add(item.id);
        expect(item.level).toBe(2);
      }
    }
    expect(seen).toEqual(new Set(ALL_RELIC_CONFIGS.map((r) => r.id)));
    const { sim, f } = setup();
    for (let i = 0; i < 9; i++) f.grantRelic('测试', 0, -1);
    expect(sim.getSnapshot().relicSummaries).toHaveLength(3);
  });
  it('六种终极改装均可进入三选一，1000 次存档往返不改变下一节点', () => {
    const choices = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const run = createOvercontrolRun(seed + i, PLAYABLE_SQUAD_CONFIGS[i % 3]!.id);
      const chosen = selectRunRoute(run, run.routeChoices[i % 2]!.stageId);
      const copy = restoreOvercontrolRun(serializeOvercontrolRun(chosen));
      expect(copy).toStrictEqual(chosen);
      expect(buildRunConfig(copy)).toStrictEqual(buildRunConfig(chosen));
      getUltimateModChoices({
        ...run,
        currentNodeIndex: 4,
        phase: 'intermission',
        coreBuild: 'heavy_mech_flak',
      }).forEach((m) => choices.add(m));
    }
    expect(choices).toEqual(new Set(ULTIMATE_MOD_CONFIGS.map((m) => m.id)));
    const invalid = createOvercontrolRun(seed);
    expect(() => selectRunRoute(invalid, '3-3')).toThrow();
    expect(() => restoreOvercontrolRun({ ...invalid, completedNodes: ['2-3'] })).toThrow();
  });
  it.each(ULTIMATE_MOD_CONFIGS)('$title 实际改变战斗', ({ id }) => {
    const { sim, f, step, shoot, encounter } = setup('2-1', { mode: 'overcontrol_run', activeUltimateMods: [id] });
    switch (id) {
      case 'mod_turret_tesla_grid':
        f.deployTurret(-1);
        f.deployTurret(1);
        f.spawnSpecialEnemy('healer_bot', 0, -3, 500);
        step(3);
        expect(f.enemies[0]!.hp).toBeLessThan(500);
        break;
      case 'mod_gate_detonate_overdrive':
      case 'mod_crescent_charge_bank': {
        f.deployTurret(-1);
        f.spawnGatePair(-6, { kind: 'add', value: -1 }, { kind: 'add', value: 1 });
        shoot(-1.6, -6);
        const events = step();
        if (id === 'mod_gate_detonate_overdrive') {
          expect(events.some((e) => e.type === 'shockwave' && e.radius === 9)).toBe(true);
          expect(sim.getSnapshot().turrets).toHaveLength(1);
        } else {
          sim.setTargetX(1.6);
          step(8);
          expect(f.projectiles.some((p) => p.kind === 'wave')).toBe(true);
        }
        break;
      }
      case 'mod_dash_echo_volley':
        sim.setTargetX(1.6);
        step(25);
        expect(f.projectiles.filter((p) => p.source === 'auto' && p.kind === 'cyan')).toHaveLength(4);
        break;
      case 'mod_armor_shred_stack': {
        const b = encounter();
        b.attackTimer = 100;
        shoot(-1.6, b.z);
        step();
        const first = b.maxHp - b.hp;
        step(74);
        const before = b.hp;
        shoot(-1.6, b.z);
        step();
        expect(before - b.hp).toBeCloseTo(first * 1.55);
        break;
      }
      case 'mod_break_aegis_recycle':
        for (let i = 0; i < 2; i++) {
          f.spawnProp('container_block', 0, -8, 10);
          shoot(-1.6, -8);
          step();
        }
        expect(f.aegisCharges).toBe(1);
        break;
    }
  });
  const normal: OmniBehaviorProfile = {
    leftLaneRatio: 0.5,
    turretKillsRatio: 0.08,
    dashCount: 8,
    gatesFlipped: 3,
    friendlyFireKills: 0,
    damageTaken: 4,
  };
  const inputs: Record<OmniTargetedPatchId, Partial<OmniBehaviorProfile>> = {
    patch_lane_dampener: { leftLaneRatio: 0.9 },
    patch_turret_inspector: { turretKillsRatio: 0.75 },
    patch_gate_armor_lock: { gatesFlipped: 25 },
    patch_shield_fast_track: { dashCount: 75 },
    patch_mirage_injection: {},
    patch_truck_early_shift: { friendlyFireKills: 8 },
  };
  it.each(OMNI_TARGETED_PATCH_CONFIGS)('$title 由真实统计字段决定，并影响对应机制', (def) => {
    const profile = { ...normal, ...inputs[def.id] };
    const report = analyzeOmniBehavior(profile);
    expect(report).toEqual(analyzeOmniBehavior(profile));
    expect(report).toMatchObject({
      deployedPatchId: def.id,
      counterplayHint: def.counterplayHint,
      canMitigate: true,
    });
    expect(report.summaryLines.join('')).toContain(def.title);
    const { f, step } = setup('1-1', { activeTargetedPatches: [def.id], patchLane: 0 });
    switch (def.id) {
      case 'patch_lane_dampener':
        f.spawnSpecialEnemy('patch_drone', 1, -11);
        step();
        expect(f.arena.slowTimer).toBeGreaterThan(2);
        break;
      case 'patch_turret_inspector':
        f.deployTurret(1);
        f.spawnSpecialEnemy('patch_drone', 0, -11);
        step();
        expect(f.arena.slowTimer).toBe(0);
        break;
      case 'patch_gate_armor_lock':
        f.spawnBeat(5);
        expect(f.gates.find((g) => g.value < 0)!.chargeStepHp).toBeCloseTo(60 * 1.18);
        break;
      case 'patch_shield_fast_track':
        f.spawnSpecialEnemy('shieldbot', 1, -30);
        step(41);
        expect(f.enemies[0]!.shieldLane).toBe(-1);
        break;
      case 'patch_mirage_injection':
        f.spawnBeat(7);
        expect(f.gates.some((v) => v.revealState === 'disguised')).toBe(true);
        break;
      case 'patch_truck_early_shift':
        f.spawnSpecialEnemy('cargo_truck', 1, -50);
        step(6);
        expect(f.enemies[0]!.earlyShift).toBe(true);
        break;
    }
  });
  it('反制后幻觉注入减半，保留圣殿原生幻觉与四级进阶', () => {
    const patch = 'patch_mirage_injection';
    function count(id: StageId, mitigated: boolean, ascensionLevel: 0 | 4 = 0, injected = true) {
      const { f } = setup(id, {
        activeTargetedPatches: injected ? [patch] : [],
        mitigatedPatch: mitigated ? patch : undefined,
        ascensionLevel,
      });
      for (let i = 0; i < 12; i++) f.spawnBeat(i);
      // 统计生成总量，同时计入已经验真的门。
      return f.gates.filter((g) => g.revealState === 'disguised' || g.revealState === 'revealed').length;
    }
    expect(count('2-1', false)).toBe(4);
    expect(count('2-1', true)).toBe(2);
    expect(count('2-1', true, 4)).toBe(4);
    const native = count('3-1', false, 0, false);
    expect(native).toBe(10);
    expect(count('3-1', false) - native).toBe(2);
    expect(count('3-1', true) - native).toBe(1);
  });

  it('无效的存档结构在恢复时返回明确错误', () => {
    for (const data of ['null', '{}', '[]', 'false'])
      expect(() => restoreOvercontrolRun(data)).toThrow('连闯存档版本或节点数据无效');
  });

  it('巡检削减 30% 炮台寿命，消耗反制后仅削减 15%', () => {
    for (const mitigated of [true, false]) {
      const patch = 'patch_turret_inspector';
      const { sim, f, step } = setup('2-2', {
        activeTargetedPatches: [patch],
        mitigatedPatch: mitigated ? patch : undefined,
      });
      f.deployTurret(1);
      f.spawnSpecialEnemy('patch_drone', 0, -11);
      step();
      expect(sim.getSnapshot().turrets[0]!.life).toBeCloseTo((16 - dt) * (mitigated ? 0.85 : 0.7));
    }
  });
  it('五级进阶逐级追加扫描、变轨与护甲、后排维修、幻觉和主脑提速', () => {
    for (const level of [0, 1, 2, 3, 4, 5] as const) {
      const { f, step, sim } = setup('1-1', { mode: 'advanced_patch', ascensionLevel: level });
      f.spawnBeat(1);
      f.gates = [];
      f.spawnBeat(7);
      expect(f.enemies.some((e) => e.role === 'patch_drone')).toBe(level >= 1);
      expect(f.enemies.some((e) => e.role === 'cargo_truck')).toBe(level >= 2);
      expect(f.gates[0]!.chargeStepHp).toBeCloseTo(92 * (level >= 2 ? 1.12 : 1));
      const count = f.enemies.filter((e) => e.role === 'healer_bot').length;
      f.spawnBeat(8);
      expect(f.enemies.filter((e) => e.role === 'healer_bot').length - count).toBe(level >= 3 ? 1 : 0);
      expect(f.gates.some((g) => g.revealState === 'disguised')).toBe(level >= 4);
      expect(step().some((e) => e.type === 'patch_pushed')).toBe(level === 5);
      expect(!!sim.getSnapshot().hotfixBanner).toBe(level === 5);
      const boss = setup('2-3', { ascensionLevel: level });
      const b = boss.encounter();
      boss.step(20);
      expect(b.attackTimer).toBeCloseTo(0.75 - 20 * dt * 1.06 * (level === 5 ? 1.14 : 1));
    }
  });
  it('普通热更新即时推送并实际改变下一道红门的充能阈值', () => {
    const { sim, f, step } = setup('2-2');
    f.spawnBeat(3);
    const events = step();
    const patch = sim.getSnapshot().hotfixBanner!;
    expect(events).toContainEqual({ type: 'patch_pushed', code: patch.code, title: patch.title });
    expect(f.gates.find((g) => g.value < 0)!.chargeStepHp).toBeCloseTo(60 * 1.18);
    expect(sim.getSnapshot().activeTargetedPatches).toContain('patch_gate_armor_lock');
  });
  it('Daily Breach 日期与版本生成固定配置，完整重放一致', () => {
    const daily = createDailyBreachDefinition('2026-12-15');
    expect(daily).toEqual(createDailyBreachDefinition('2026-12-15'));
    expect(daily.challengeId).not.toBe(createDailyBreachDefinition('2026-12-16').challengeId);
    const a = play(daily.runConfig),
      b = play(daily.runConfig);
    expect(a).toStrictEqual(b);
    expect(a.s.runMode).toBe('daily_breach');
  });
});

describe('R2 出击身份、世界坐标与主动交互', () => {
  it('调试来源跨同种子、新种子及战败重开保留，正式配置可另开一局', () => {
    const cfg = { ...createDefaultRunConfig('3-3', 'couriers', seed), debugTainted: true, runId: 'preview' };
    const sim = new M1CoreSimulation(cfg);
    expect(sim.getSnapshot()).toMatchObject({ debugTainted: true, runId: 'preview' });
    sim.reset('playing', { ...cfg, seed: seed + 1 });
    const state = sim as unknown as Scene;
    state.status = 'defeat';
    sim.startRun();
    expect(sim.getSnapshot()).toMatchObject({ debugTainted: true, runId: 'preview', runSeed: seed + 1 });
    sim.reset({ ...cfg, debugTainted: false, runId: 'official' });
    expect(sim.getSnapshot()).toMatchObject({ debugTainted: false, runId: 'official' });
    sim.jumpToBossPhase3();
    state.status = 'victory';
    sim.startRun();
    expect(sim.getSnapshot().debugTainted).toBe(true);
    sim.reset(876543);
    expect(sim.getSnapshot()).toMatchObject({ debugTainted: true, runSeed: 876543 });
    sim.openCheckpointPreview();
    expect(sim.getSnapshot()).toMatchObject({ stageId: '3-3', debugTainted: true });
    expect(new M1CoreSimulation(9).getSnapshot().runId).toBeTruthy();
  });

  it.each(STAGES.filter((s) => !s.isActBoss))('$id 两侧锁道命中区与预警重合，对侧可安全撤离', (stage) => {
    for (const lane of [0, 1] as const) {
      const bounds = getLaneHazardBounds(lane);
      for (const x of [-Math.sign(laneX(lane)) * 1.68, bounds.minX, bounds.maxX]) {
        const { sim, f, step, encounter } = setup(stage.id);
        const b = encounter();
        const e = b.eliteState!;
        e.lockedLane = lane;
        e.targetX = 0;
        e.telegraphProgress = 0.9999;
        expect(getEliteAttackBounds(e)).toEqual({ minX: bounds.minX, maxX: bounds.maxX });
        b.attackTimer = 2;
        f.playerX = f.targetX = x;
        step();
        const hit = x === bounds.minX || x === bounds.maxX;
        expect(sim.getDamageRecords()).toHaveLength(hit ? 1 : 0);
        if (hit) expect(sim.getSnapshot().defeatCause).toBe('elite_attack');
      }
    }
  });

  it('电弧两轴端点、相对运动扫掠、激活瞬间与断电同帧均遵循公开区域', () => {
    for (const lane of [0, 1] as const) {
      for (const [dx, dz, hit] of [
        [1.76, 4.5, true],
        [-1.76, -4.5, true],
        [1.7601, 0, false],
        [0, -4.5001, false],
      ] as const) {
        const { sim, f } = setup();
        const arena = f.arena;
        arena.conduit(lane, PLAYER_Z + dz, 10);
        const c = arena.conduits[0]!;
        c.state = 'active';
        c.timer = 1;
        expect(getArcConduitBounds(c)).toEqual({
          minX: c.x - 1.76,
          maxX: c.x + 1.76,
          minZ: c.z - 4.5,
          maxZ: c.z + 4.5,
          width: 3.52,
          length: 9,
        });
        arena.advance(dt, 0, c.x + dx, f.props);
        expect(sim.getDamageRecords()).toHaveLength(hit ? 1 : 0);
      }
      for (const state of ['active', 'warning', 'cut'] as const) {
        const { sim, f } = setup();
        const arena = f.arena;
        arena.conduit(lane, PLAYER_Z - 10, 10);
        const c = arena.conduits[0]!;
        c.state = state;
        c.timer = state === 'warning' ? dt : 1;
        arena.advance(dt, 20, c.x, f.props, c.x);
        expect(sim.getDamageRecords()).toHaveLength(state === 'active' ? 1 : 0);
      }
    }
  });

  it('120 次实战从假牌匾到总闸，停手 90 步再输入，含 990357', () => {
    for (let i = 0; i < 120; i++) {
      const key = 990000 + 17 * i;
      const config = createDefaultRunConfig('3-3', PLAYABLE_SQUAD_CONFIGS[i % 3]!.id, key);
      const sim = new M1CoreSimulation(config);
      sim.jumpToBossPhase2(key);
      expect(sim.acceptFakePlaqueOffer()).toBeTruthy();
      let snap = sim.getSnapshot();
      expect(snap.boss?.metaPlaque?.fakeAcceptClicks).toBe(1);
      let shattered = 0;
      for (let n = 0; n < 3600 && !snap.boss?.masterSwitch?.active; n++) {
        const b = snap.boss!;
        sim.setTargetX(
          b.metaPlaque?.active
            ? b.metaPlaque.sealX
            : b.railTelegraphLane != null
              ? -laneX(b.railTelegraphLane)
              : Math.sin(n * dt) * 1.5,
        );
        const result = sim.step(dt);
        shattered += result.events.filter((e) => e.type === 'meta_plaque_shattered').length;
        snap = result.snapshot;
      }
      expect(shattered, String(key)).toBe(1);
      expect(snap.boss?.masterSwitch?.active, String(key)).toBe(true);
      const start = snap.playerX;
      for (let n = 0; n < 90; n++) {
        const result = sim.step(dt);
        if (result.events.some((e) => e.type === 'victory' || e.type === 'master_switch_pulled'))
          throw Error('挂机触发 ' + key);
        snap = result.snapshot;
      }
      expect(snap.playerX).toBe(start);
      expect(snap.boss?.masterSwitch).toMatchObject({ pulled: false, displacementAccum: 0, pullProgress: 0 });
      if (Math.abs(start) <= 0.55) {
        sim.setTargetX(start >= 0 ? -1.65 : 1.65);
        snap = sim.step(0.2).snapshot;
        expect(snap.boss?.masterSwitch?.phase).toBe('ready_center');
      }
      sim.setTargetX(0);
      for (let n = 0; n < 15 && !snap.boss?.masterSwitch?.alignedAtCenter; n++) {
        snap = sim.step(0.1).snapshot;
      }
      expect(snap.boss?.masterSwitch?.alignedAtCenter, String(key)).toBe(true);
      expect(snap.boss?.masterSwitch?.pulled, String(key)).toBe(false);
      expect(sim.setMasterSwitchPull(1, true), String(key)).toBe(true);
      let pulls = 0,
        omegaAwakens = 0;
      for (let n = 0; n < 24 && snap.boss?.phase !== 4; n++) {
        const result = sim.step(0.1);
        pulls += result.events.filter((e) => e.type === 'master_switch_pulled').length;
        omegaAwakens += result.events.filter((e) => e.type === 'boss_phase' && e.phase === 4).length;
        snap = result.snapshot;
      }
      expect([snap.status, snap.boss?.phase, pulls, omegaAwakens], String(key)).toEqual(['playing', 4, 1, 1]);
      expect(snap.boss?.omniOmega?.maxHp, String(key)).toBeGreaterThan(0);
    }
  }, 60000);

  it('990357 同侧短滑后归中对准才可显式拉闸，滑离正中立即复位', () => {
    const { encounter, f } = setup('3-3', { seed: 990357 });
    const x = 0.1911809425,
      b = encounter();
    openSwitch(b, x, f.arena);
    const sw = b.masterSwitch!;
    expect(sw.phase).toBe('await_exit');
    trySwitch(sw, x + 0.4353093942, dt);
    expect(sw).toMatchObject({ phase: 'await_displacement', needsExit: true, pullProgress: 0, alignedAtCenter: false });
    expect(getBossHudDirective(b)).toContain('继续');
    expect(pullSwitch(sw, 1, true)).toBe(false);
    trySwitch(sw, 0.68, dt);
    expect(sw).toMatchObject({ phase: 'ready_center', needsExit: false, pullProgress: 0, alignedAtCenter: false });
    trySwitch(sw, 1.5, dt);
    trySwitch(sw, 0.481, dt);
    expect(sw.alignedAtCenter).toBe(false);
    expect(pullSwitch(sw, 1, true)).toBe(false);
    trySwitch(sw, 0.48, dt);
    expect(sw).toMatchObject({ phase: 'ready_center', alignedAtCenter: true, pullProgress: 0 });
    expect(pullSwitch(sw, 0.5, false)).toBe(false);
    expect(sw).toMatchObject({ phase: 'pulling', pullProgress: 0.5 });
    releaseSwitch(sw);
    expect(sw).toMatchObject({ phase: 'ready_center', pullProgress: 0 });
    expect(pullSwitch(sw, 1, true)).toBe(true);
    expect(sw).toMatchObject({ phase: 'pulled', pullProgress: 1, pulled: true });
    openSwitch(b, x, f.arena);
    const retry = b.masterSwitch!;
    trySwitch(retry, x + 0.4353093942, dt);
    for (let i = 0; i < 12; i++) trySwitch(retry, 0, dt);
    expect(retry.alignedAtCenter).toBe(true);
    expect(retry.pulled).toBe(false);
    expect(pullSwitch(retry, 1, true)).toBe(true);
    expect(retry.pulled).toBe(true);
  });
  it('无货车关不会抽到高频冲锋，原 1-3 保留四种词条', () => {
    for (const stage of STAGES) {
      const set = new Set(
        Array.from(
          { length: 100 },
          (_, i) =>
            new M1CoreSimulation(createDefaultRunConfig(stage.id, 'engineers', 100000 + i)).getSnapshot().mutator.id,
        ),
      );
      expect(set.has('overclock_grid')).toBe(stage.mechanics.includes('cargo_trucks'));
      if (stage.id === '1-3') expect(set.size).toBe(4);
    }
  });
  it('3-2 同种子下偏道与频繁切道生成不同考题，重放不改变补丁顺序', () => {
    const exam = (alternate: boolean) => {
      const { f, sim, step } = setup('3-2', {
        carryOver: { coreBuild: alternate ? 'courier_afterimage' : 'missile_turrets' },
      });
      for (let i = 0; i < 12; i++) {
        sim.setTargetX(alternate && i % 2 ? 1.6 : -1.6);
        step(85);
        if (i === 5) f.spawnBeat(3);
        f.enemies = [];
        f.props = [];
        f.gates = [];
      }
      f.spawnBeat(7);
      return sim.getSnapshot().activeTargetedPatches;
    };
    const bias = exam(false),
      dash = exam(true);
    expect(bias[0]).toBe('patch_lane_dampener');
    expect(dash).toContain('patch_shield_fast_track');
    expect(new Set(bias).size).toBe(2);
    expect(bias).not.toEqual(dash);
    expect(exam(true)).toEqual(dash);
  });
});

describe('R2 战报、成就和遗物触发', () => {
  it.each(['arc_conduit', 'boss_ball_lightning', 'boss_storm_strike', 'mirage_gate', 'boss_omni_ring'] as const)(
    '%s 终击回执与实际伤害一致',
    (role) => {
      const { f, sim } = setup('2-3');
      f.damageSquad(17, 0, 1, 'enemy_swarm', 99, role);
      const { snapshot: s, events } = sim.step(dt);
      expect(s.defeatCause).toBe(role);
      expect(s.damageSummary.finalBlow).toMatchObject({ sourceRole: role, actualLoss: 8, requestedLoss: 17 });
      expect(s.latestDamageFeedback).toMatchObject({ sourceRole: role, actualLoss: 8, troopsAfter: 0 });
      expect(s.callouts.map((c) => c.text)).not.toContain('-8 被送休假');
      expect(events).toContainEqual(expect.objectContaining({ type: 'squad_damaged', lost: 8 }));
      expect(events).not.toContainEqual(
        expect.objectContaining({ type: 'voice', lineId: expect.stringMatching(/^route01_/) }),
      );
    },
  );
  it('最后六秒保留连续伤害、防御与补员，补员量按兵力上限结算', () => {
    const { f, sim, step } = setup('2-1');
    f.aegisCharges = 1;
    f.damageSquad(8, 0, 1, 'laser_wall', 9);
    const blocked = sim.step(dt).snapshot;
    expect(blocked.callouts.some((c) => c.text.includes('抵挡'))).toBe(true);
    expect(blocked.callouts.some((c) => c.text.startsWith('-'))).toBe(false);
    f.invulnTimer = 0;
    f.damageSquad(3, 0, 1, 'laser_wall', 10);
    f.hitstopTimer = 0;
    for (let i = 0; i < 12; i++) f.reinforce(10, 'blue_gate');
    const summary = sim.getSnapshot().damageSummary;
    expect(summary.reinforcements).toHaveLength(10);
    expect(summary.totalReinforced).toBe(94);
    expect(summary.reinforcements.at(-1)?.troopsGained).toBe(4);
    expect(summary.recentKeyEvents).toHaveLength(12);
    expect(summary.recentKeyEvents[0]).toMatchObject({ preventedBy: 'aegis' });
    expect(summary.recentKeyEvents[1]).toMatchObject({ actualLoss: 3, delta: -3, t: dt });
    expect(summary.recentKeyEvents.at(-1)).toMatchObject({ label: '蓝门', delta: 4 });
    step(361);
    expect(sim.getSnapshot().damageSummary.recentKeyEvents).toEqual([]);
    expect(sim.getSnapshot().damageSummary.totalReinforced).toBe(94);
    sim.reset(seed);
    expect(sim.getSnapshot().damageSummary.reinforcements).toEqual([]);
  });
  it.each(ALL_RELIC_CONFIGS)('$id 在真实增益发生时计数', ({ id }) => {
    const { f, sim, shoot, step } = setup('2-2', { mode: 'overcontrol_run' });
    sim.grantSpecificRelic(id);
    const triggers = () => sim.getSnapshot().relicSummaries.find((r) => r.id === id)!.triggers;
    if (id !== 'thermal_box') expect(triggers()).toBe(0);
    switch (id) {
      case 'thermal_box':
        expect(f.aegisCharges).toBe(1);
        break;
      case 'wrench_14':
        f.spawnGatePair(-8, { kind: 'add', value: -1 }, { kind: 'add', value: 2 });
        shoot(-1.76, -8, { damage: 300 });
        step();
        break;
      case 'rock_tape':
        sim.setTargetX(1.62);
        step(4);
        break;
      case 'red_estop':
        f.damageSquad(15, 0, 1, 'laser_wall', 12);
        break;
      case 'anti100_mug':
        for (let i = 0; i < 16; i++) {
          f.spawnSpecialEnemy('healer_bot', 0, -21, 10);
          f.damageEnemy(f.enemies.at(-1)!, 25, false, false);
        }
        break;
      case 'copper_fuse':
        f.arena.pylon(0, -10);
        shoot(-1.76, -10, { damage: 100 });
        step();
        expect(f.arena.pylons[0]!.charge).toBeCloseTo(140 / 230);
        break;
      case 'breaker_key':
        f.arena.conduit(0, -10, 10);
        shoot(-1.76, -5, { damage: 200 });
        step();
        expect(sim.getSnapshot().breakersCut).toBe(1);
        break;
      case 'mirror_prism':
        f.spawnGatePair(-10, { kind: 'add', value: -8, mirage: true }, { kind: 'add', value: 1 });
        shoot(-1.76, -10);
        step();
        expect(sim.getSnapshot().miragesRevealed).toBe(1);
        break;
      case 'welder_gloves':
        f.spawnProp('container_block', 0, -9, 400);
        shoot(-1.76, -9);
        step();
        break;
      case 'metro_token':
        f.spawnGatePair(1, { kind: 'add', value: 2 }, { kind: 'add', value: 1 });
        step();
        break;
      case 'vinyl_pick':
        f.spawnSpecialEnemy('healer_bot', 0, -11, 500);
        shoot(-1.76, -11, { kind: 'wave', weaponId: 'sonic_cannon' });
        step();
        expect(f.enemies[0]!.vulnerability).toBeGreaterThan(1);
        break;
      case 'analog_watch':
        f.spawnProp('laser_wall', 1, 1.64, 9999);
        step();
        break;
    }
    expect(triggers()).toBe(1);
  });
  it('战术成就只按胜利终态、真实行为指标和关底结果授予，调试与失败无奖励', () => {
    const result = play(createDefaultRunConfig('1-1', 'engineers', seed));
    const profile = { ...result.profile, gatesFlipped: 6, friendlyFireKills: 5 };
    const snap = { ...result.s, bossHitsTaken: 0, miragesRevealed: 3, breakersCut: 3, bossRailInterrupts: 2 };
    expect(evaluateRunAchievements(snap, profile)).toEqual([
      '初破封锁',
      '无伤精英',
      '借刀大师',
      '红门改写王',
      '雷暴断路手',
      '破幻之眼',
      '连续断轨',
    ]);
    expect(evaluateRunAchievements({ ...snap, debugTainted: true }, profile)).toEqual([]);
    expect(evaluateRunAchievements({ ...snap, status: 'defeat' }, profile)).toEqual([]);
    expect(
      evaluateRunAchievements({ ...snap, bossHitsTaken: 1 }, { ...profile, gatesFlipped: 5, friendlyFireKills: 4 }),
    ).toEqual(['初破封锁', '雷暴断路手', '破幻之眼', '连续断轨']);
  });
});

describe('第 1 幕越权试炼', () => {
  it('精英战后分析和反制，恢复后击破 ROUTE-01 即结束', () => {
    let run = createOvercontrolRun(seed, 'engineers', 0, 'trial-01', 'act1');
    expect(run).toMatchObject({ totalNodes: 2, revision: 0 });
    expect(run.routeChoices.map((r) => r.stageId)).toEqual(['1-1', '1-2']);
    run = selectRunRoute(run, '1-1');
    expect(run.revision).toBe(1);
    const first = play(buildRunConfig(run));
    expect(first.s.status).toBe('victory');
    run = completeRunNode(run, first.s, first.profile);
    expect(run).toMatchObject({ phase: 'intermission', revision: 2 });
    expect(run.routeChoices.map((r) => r.stageId)).toEqual(['1-3']);
    expect(run.latestAnalysisReport).toEqual(analyzeOmniBehavior(first.profile));
    expect(run.latestAnalysisReport?.canMitigate).toBe(true);
    const counter = mitigatePatch(restoreOvercontrolRun(serializeOvercontrolRun(run)));
    expect(counter.revision).toBe(3);
    expect(() => mitigatePatch(counter)).toThrow();
    expect(() => selectRunRoute(counter, '2-1')).toThrow();
    run = selectRunRoute(counter, '1-3');
    expect(run.revision).toBe(4);
    const config = buildRunConfig(restoreOvercontrolRun(run));
    expect(config.mitigatedPatch).toBe(counter.latestAnalysisReport?.deployedPatchId);
    expect(config.carryOver?.relicLevels).toEqual(run.relicLevels);
    const last = play(config);
    run = completeRunNode(run, last.s, last.profile);
    expect(run.revision).toBe(5);
    expect(run).toMatchObject({ phase: 'victory', totalNodes: 2, completedNodes: ['1-1', '1-3'], routeChoices: [] });
    expect(restoreOvercontrolRun(serializeOvercontrolRun(run))).toEqual(run);
    expect(last.s.earnedAchievements).not.toContain('全城越权通关');
  }, 30000);

  it('老断点默认六节点，拒绝节点数量冲突和试炼跨幕', () => {
    const full = createOvercontrolRun(seed);
    delete full.totalNodes;
    delete full.revision;
    expect(restoreOvercontrolRun(full)).toMatchObject({ totalNodes: 6, revision: 0 });
    for (const revision of [-1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1])
      expect(() => restoreOvercontrolRun({ ...full, revision })).toThrow();
    expect(() => restoreOvercontrolRun({ ...full, totalNodes: 2 })).toThrow();
    const trial = createOvercontrolRun(seed, 'engineers', 0, undefined, 'act1');
    expect(() => restoreOvercontrolRun({ ...trial, totalNodes: 6 })).toThrow();
    expect(() =>
      restoreOvercontrolRun({
        ...trial,
        currentNodeIndex: 2,
        completedNodes: ['1-2', '1-3'],
        selectedRouteStageId: '2-1',
      }),
    ).toThrow();
  });
});

describe('车间改装与幕内战果传承', () => {
  it('开局老兵、护盾与 S 级增援叠加，空车间与关闭传承保持原始快照', () => {
    const cfg = createDefaultRunConfig('1-3', 'engineers', seed);
    const basic = new M1CoreSimulation(cfg).getSnapshot();
    const sim = new M1CoreSimulation({
      ...cfg,
      workshopLevels: { ws_squad_reserve: 3, ws_aegis_plate: 2 },
      actCarryOver: {
        actId: 'act1',
        fromStageId: '1-2',
        kind: 'veterans',
        title: '老兵',
        badgeText: '老兵 +3',
        desc: '精锐老兵',
        bonusTroops: 3,
        bonusAegis: 1,
      },
    });
    expect(sim.getSnapshot()).toMatchObject({
      troopCount: 14,
      peakTroops: 14,
      aegisCharges: 3,
      carryOverBadge: '老兵 +3',
      damageSummary: { totalReinforced: 0 },
    });
    sim.reset({ ...cfg, workshopLevels: {}, actCarryOver: null });
    expect(sim.getSnapshot()).toEqual(basic);
  });

  it('工具箱按独立种子抽标准遗物，避开传承同名项并保留开局效果', () => {
    const cfg = createDefaultRunConfig('1-2', 'engineers', seed);
    const sim = new M1CoreSimulation({ ...cfg, workshopLevels: { ws_relic_pouch: 2 } });
    const snapshot = sim.getSnapshot();
    expect(snapshot.relicSummaries).toHaveLength(1);
    const item = snapshot.relicSummaries[0]!;
    expect(item.level).toBe(2);
    expect(ALL_RELIC_CONFIGS.slice(0, 5).map((r) => r.id)).toContain(item.id);
    sim.reset({ ...cfg, workshopLevels: { ws_relic_pouch: 1 } });
    expect(sim.getSnapshot().relicSummaries[0]).toMatchObject({ id: item.id, level: 1 });
    sim.reset({
      ...cfg,
      workshopLevels: { ws_relic_pouch: 2 },
      actCarryOver: {
        actId: 'act1',
        fromStageId: '1-1',
        kind: 'relic',
        title: item.name,
        badgeText: item.name,
        desc: item.shortEffect,
        relicId: item.id,
      },
    });
    const loaded = sim.getSnapshot();
    expect(loaded.relicSummaries).toHaveLength(2);
    expect(loaded.relicSummaries.find((r) => r.id === item.id)?.level).toBe(1);
    expect(loaded.relicSummaries.some((r) => r.level === 2)).toBe(true);
    expect(loaded.encounterHistory).toEqual(snapshot.encounterHistory);
    expect(loaded.damageSummary.totalReinforced).toBe(0);
  });

  it.each([1, 2, 3])('第 %i 级翻门与滑步倍率作用于实际充能和冷却', (level) => {
    const { f, step, shoot } = setup('1-3', { workshopLevels: { ws_gate_torque: level, ws_arc_thruster: level } });
    const base = setup('1-3').f.getDashCooldownDuration();
    expect(f.getDashCooldownDuration()).toBeCloseTo(base * (1 - 0.08 * level));
    f.spawnGatePair(-10, { kind: 'add', value: -4, stepHp: 1000 }, { kind: 'add', value: 1 });
    shoot(-1.6, -10);
    step();
    expect(f.gates[0]!.chargeAccum).toBeCloseTo(62 * 1.25 * (1 + 0.12 * level));
  });

  it.each([1, 2])('第 %i 级调谐器一发验真，精英弱点与主脑电容按比例增伤', (level) => {
    const workshopLevels = { ws_sonic_tuner: level };
    const { f, shoot, step, encounter } = setup('3-1', { workshopLevels });
    f.spawnGatePair(-10, { kind: 'add', value: -8, mirage: true }, { kind: 'add', value: 2 });
    shoot(-1.6, -10);
    step();
    expect(f.gates[0]!.revealState).toBe('revealed');
    const elite = encounter();
    shoot(-1.6, elite.z);
    step();
    expect(elite.maxHp - elite.hp).toBeCloseTo(115);
    const before = elite.hp;
    elite.eliteState!.weakpointExposed = true;
    shoot(-1.6, elite.z);
    step();
    expect(before - elite.hp).toBeCloseTo(165 * (1 + 0.1 * level));
    const route = setup('1-3', { workshopLevels });
    const boss = route.encounter();
    boss.phase = 2;
    boss.shieldVisualX = 2.32;
    route.shoot(-2.2, boss.z);
    route.step();
    // 未被偏转盾覆盖的电容原有 1.15 倍易伤。
    expect(boss.capLeftMaxHp - boss.capLeftHp).toBeCloseTo(100 * 1.15 * (1 + 0.1 * level));
    expect(boss.capRightHp).toBe(boss.capRightMaxHp);
  });

  it('真实战役胜利后可传承最高级遗物和手持武器，跨幕、跳关与其他模式均隔离', () => {
    const { s } = play(createDefaultRunConfig('1-1', 'engineers', seed));
    const options = buildIntraActCarryOverOptions(s);
    expect(options.map((o) => o.kind)).toEqual(['veterans', 'relic', 'weapon']);
    const [troops, relic, weapon] = options;
    expect(troops).toMatchObject({ bonusTroops: 3, bonusAegis: s.rank === 'S' ? 1 : 0 });
    expect(weapon!.weaponId).toBe(s.weaponId);
    const best = [...s.relicSummaries].sort((a, b) => b.level - a.level)[0];
    expect(relic!.relicId).toBe(best?.id ?? 'wrench_14');
    for (const supply of options) {
      const destination = (id: StageId) =>
        new M1CoreSimulation({
          ...createDefaultRunConfig(id, 'engineers', seed),
          actCarryOver: supply,
        }).getSnapshot();
      expect(destination('1-2').carryOverBadge).toBe(supply.badgeText);
      expect(destination('1-3').carryOverBadge).toBeNull();
      expect(destination('2-2').carryOverBadge).toBeNull();
    }
    const next = new M1CoreSimulation({
      ...createDefaultRunConfig('1-2', 'engineers', seed),
      actCarryOver: weapon,
    });
    expect(next.getSnapshot().weaponId).toBe(s.weaponId);
    expect(buildIntraActCarryOverOptions({ ...s, debugTainted: true })).toEqual([]);
    expect(buildIntraActCarryOverOptions({ ...s, status: 'defeat' })).toEqual([]);
    expect(buildIntraActCarryOverOptions({ ...s, runMode: 'overcontrol_run' })).toEqual([]);
    expect(buildIntraActCarryOverOptions({ ...s, stageId: '1-3' })).toEqual([]);
  });

  it.each(STAGES.filter((s) => !s.isActBoss))('$id 空遗物和标配武器使用本关补给', (stage) => {
    const initial = new M1CoreSimulation(createDefaultRunConfig(stage.id, 'engineers', seed)).getSnapshot();
    const [troops, relic, weapon] = buildIntraActCarryOverOptions({ ...initial, status: 'victory', rank: 'S' });
    expect(troops?.bonusAegis).toBe(1);
    expect(relic?.relicId).toBe('wrench_14');
    expect(weapon?.weaponId).toBe(
      stage.recommendedWeaponCrate ?? (stage.id === '1-1' ? 'micro_missiles' : 'breach_shotgun'),
    );
  });
});

describe('九关氛围与六关专属规则', () => {
  it('关卡、快照和光照一一对应，1-3 沿用第一幕基准色', () => {
    expect(new Set(STAGES.map((s) => s.gameplayFormatId)).size).toBe(9);
    expect(new Set(STAGES.map((s) => s.lightingPreset.fogCool)).size).toBe(9);
    for (const stage of STAGES) {
      const snap = new M1CoreSimulation(createDefaultRunConfig(stage.id, 'engineers', seed)).getSnapshot();
      expect(snap.stageFormat).toMatchObject({ id: stage.gameplayFormatId, tag: stage.gameplayFormatTag });
      expect(snap.carryOverBadge).toBeNull();
      expect(stage.milestoneRewardText).toBeTruthy();
      const { label, ...colors } = stage.lightingPreset;
      expect(label).toBeTruthy();
      for (const color of Object.values(colors)) expect(color).toMatch(/^#[0-9a-f]{6}$/i);
      if (stage.id === '1-3') expect(ACT_MAP.act1.biome).toMatchObject(colors);
    }
  });

  it('1-1 连锁爆破和翻门提升热度、射速与得分，末段三哨交替锁道', () => {
    const { sim, f, step, shoot } = setup('1-1');
    f.spawnBeat(6);
    expect(f.gates).toHaveLength(4);
    expect(f.props.some((p) => p.kind === 'container_block')).toBe(false);
    f.gates = [];
    f.props = [];
    f.enemies = [];
    f.spawnProp('fuel_barrel', 0, -8, 40);
    f.spawnProp('fuel_barrel', 1, -12, 40);
    shoot(-1.6, -8);
    step();
    expect(sim.getSnapshot().barrelsExploded).toBe(2);
    expect(sim.getSnapshot().stageFormat.meterRatio).toBeGreaterThan(0.5);
    f.spawnGatePair(-8, { kind: 'add', value: -2, stepHp: 30 }, { kind: 'add', value: 1 });
    shoot(-1.6, -8, { damage: 200 });
    f.hitstopTimer = 0;
    step();
    const hot = sim.getSnapshot();
    expect(hot.gatesFlipped).toBe(1);
    expect(hot.stageFormat).toMatchObject({ meterRatio: 1, meterValueText: '射速 +24%' });
    expect(hot.score).toBeGreaterThan(2 * 35 + 110 + hot.troopCount * 5);
    f.hitstopTimer = f.fireCooldown = 0;
    step();
    expect(f.fireCooldown).toBeGreaterThan(0);
    expect(f.fireCooldown).toBeLessThan(0.165 - dt);
    expect(sim.getSnapshot().stageFormat.meterRatio).toBeLessThan(1);
    f.spawnBeat(11);
    const walls = f.props.filter((p) => p.kind === 'laser_wall');
    expect(walls).toHaveLength(3);
    expect(walls[0]!.lane).toBe(walls[2]!.lane);
    expect(walls[0]!.lane).not.toBe(walls[1]!.lane);
  });

  it('1-2 只在第 2、6 波出现押运车，命中更新拦截进度，击破掉落军火箱并增援', () => {
    const { sim, f, step, shoot } = setup('1-2');
    let trucks = 0;
    for (let i = 0; i < 12; i++) {
      f.spawnBeat(i);
      trucks += f.enemies.filter((e) => e.role === 'cargo_truck').length;
      const targets = f.props.filter((p) => p.kind === 'gold_convoy');
      expect(targets).toHaveLength(i === 2 || i === 6 ? 1 : 0);
      if (targets.length) {
        const target = targets[0]!;
        const troops = f.troopCount;
        expect(sim.getSnapshot().stageFormat.activeAlert).toContain('剩余');
        shoot(target.x, target.z, { damage: target.hp / 2.6 });
        step();
        expect(sim.getSnapshot().stageFormat.meterRatio).toBeCloseTo(0.5);
        shoot(target.x, target.z, { damage: 1000 });
        step();
        expect(sim.getSnapshot().stageFormat.activeAlert).toBeNull();
        expect(f.props.some((p) => p.kind === 'weapon_crate' && p.rewardWeaponId === target.rewardWeaponId)).toBe(true);
        expect(f.troopCount).toBe(troops + 3);
        expect(sim.getSnapshot().combo).toBeGreaterThanOrEqual(5);
        f.hitstopTimer = 0;
      }
      f.props = [];
      f.enemies = [];
      f.gates = [];
    }
    expect(trucks).toBeGreaterThanOrEqual(10);
    expect(sim.getSnapshot().stageFormat.meterValueText).toContain('2/2');
  });

  it('1-2 押运车越过小队就逃走，失去奖励', () => {
    const { sim, f, step } = setup('1-2');
    f.spawnProp('gold_convoy', 0, PLAYER_Z - 0.01, 200);
    step();
    expect(f.props).toHaveLength(0);
    expect(sim.getSnapshot().stageFormat).toMatchObject({ meterValueText: '截获 0/2', activeAlert: null });
    expect(f.troopCount).toBe(8);
  });

  it('2-1 每波交替断电与雷网，计量来自实际充能、断路和放电', () => {
    const { sim, f, step, shoot } = setup('2-1');
    f.spawnBeat(0);
    f.spawnBeat(1);
    expect(f.arena.conduits.map((c) => c.lane)).toEqual([0, 1]);
    expect(f.arena.pylons.map((p) => p.side)).toEqual([1, -1]);
    const breaker = f.props.find((p) => p.kind === 'breaker_switch')!;
    const pillar = f.props.find((p) => p.kind === 'surge_pylon')!;
    shoot(breaker.x, breaker.z, { damage: 200 });
    shoot(pillar.x, pillar.z, { damage: pillar.hp / 2 });
    step();
    expect(sim.getSnapshot().stageFormat.meterRatio).toBeCloseTo(0.5);
    shoot(pillar.x, pillar.z, { damage: 200 });
    expect(step()).toContainEqual(expect.objectContaining({ type: 'pylon_emp', radius: 10 }));
    expect(sim.getSnapshot().stageFormat.meterValueText).toBe('断电 1 · 雷网 1');
  });

  it('每日异常保留开局身份，外部数组、快照与局中热更新相互独立', () => {
    const patches: OmniTargetedPatchId[] = ['patch_turret_inspector'];
    const identity = { challengeId: 'daily-2-2', rulesetVersion: 'test-rules', contentVersion: 'test-content' };
    const { sim, f, step } = setup('2-2', { ...identity, mode: 'daily_breach', activeTargetedPatches: patches });
    patches.length = 0;
    sim.getSnapshot().initialTargetedPatches.length = 0;
    f.beatsFired[3] = false;
    step(180);
    f.spawnBeat(3);
    expect(sim.getSnapshot()).toMatchObject({
      ...identity,
      initialTargetedPatches: ['patch_turret_inspector'],
      activeTargetedPatches: ['patch_turret_inspector', 'patch_lane_dampener'],
    });
  });

  it('2-2 两次扫描按实时偏道与滑步反制，推送当波出现横移门和扫描机', () => {
    const { sim, f, step } = setup('2-2');
    f.beatsFired[3] = f.beatsFired[7] = false;
    step(180);
    expect(sim.getSnapshot().stageFormat.meterRatio).toBeGreaterThan(0);
    expect(sim.getBehaviorProfile().leftLaneRatio).toBe(1);
    f.spawnBeat(3);
    expect(sim.getSnapshot().stageFormat.meterRatio).toBe(1);
    expect(sim.getSnapshot().activeTargetedPatches).toEqual(['patch_lane_dampener']);
    expect(f.gates.some((g) => g.moving)).toBe(true);
    expect(f.enemies.some((e) => e.role === 'patch_drone')).toBe(true);
    f.gates = [];
    f.enemies = [];
    f.props = [];
    f.arena.clear();
    for (let i = 0; i < 6; i++) {
      sim.setTargetX(i % 2 ? -1.6 : 1.6);
      step(125);
    }
    expect(sim.getBehaviorProfile().dashCount).toBeGreaterThan(0);
    f.spawnBeat(7);
    expect(sim.getSnapshot().activeTargetedPatches).toEqual(['patch_lane_dampener', 'patch_shield_fast_track']);
    expect(sim.getSnapshot().stageFormat.meterRatio).toBe(1);
    expect(f.gates.some((g) => g.moving)).toBe(true);
    expect(f.enemies.some((e) => e.role === 'patch_drone')).toBe(true);
  });

  it('3-1 连续验真获得额外充能与加分，漏验后重计', () => {
    const { sim, f, step, shoot } = setup('3-1');
    const initial = sim.getSnapshot().score;
    function pair(z: number) {
      f.spawnGatePair(z, { kind: 'add', value: -8, mirage: true, stepHp: 80 }, { kind: 'add', value: 2 });
    }
    for (let i = 0; i < 2; i++) {
      pair(-8);
      for (let j = 0; j < 3; j++) shoot(-1.6, -8);
      step();
      expect(f.gates[0]!.chargeAccum).toBeGreaterThan(0);
      f.gates = [];
    }
    expect(sim.getSnapshot().stageFormat.meterValueText).toContain('2 连破');
    expect(sim.getSnapshot().score).toBeGreaterThan(initial);
    pair(PLAYER_Z - 0.5);
    f.playerX = f.targetX = 1.6;
    step();
    expect(sim.getSnapshot().stageFormat.meterValueText).toContain('0 连破');
  });

  it('3-2 双侧编队与四次接力按次序交替，计量指向下一位伙伴', () => {
    const { sim, f, step } = setup('3-2');
    const beats = [1, 4, 7, 10];
    f.beatsFired.fill(false);
    f.beatsFired[0] = true;
    const relays: string[] = [];
    for (const [index, name] of ['阿驰', '凌工', '铁叔', '苏念'].entries()) {
      expect(sim.getSnapshot().stageFormat.meterValueText).toContain(name);
      f.spawnBeat(beats[index]!);
      const guards = f.enemies.filter((e) => e.role === 'shieldbot');
      expect(guards.some((e) => e.x < 0) && guards.some((e) => e.x > 0)).toBe(true);
      for (const event of step()) if (event.type === 'ally_relay') relays.push(event.ally);
      f.enemies = [];
      f.gates = [];
    }
    expect(relays).toEqual(['couriers', 'electricians', 'tieshu', 'sunian']);
    expect(sim.getSnapshot().stageFormat.meterRatio).toBe(1);
  });
});

describe('R3 连闯身份、总闸指令与损失建议', () => {
  it('胜败共用活动节点身份，历史节点、调试局与任一字段不符均不可结算', () => {
    const run = selectRunRoute(createOvercontrolRun(700000, 'engineers', 0, undefined, 'act1'), '1-1');
    const { s, profile } = play(buildRunConfig(run));
    expect(s.status).toBe('victory');
    const defeat = { ...s, status: 'defeat' as const };
    expect(matchesActiveRunNode(run, s)).toBe(true);
    expect(matchesActiveRunNode(run, defeat)).toBe(true);
    expect(completeRunNode(run, defeat, profile).phase).toBe('defeat');
    const intermission = completeRunNode(run, s, profile);
    const next = selectRunRoute(intermission, '1-3');
    for (const stale of [null, undefined, intermission, next]) expect(matchesActiveRunNode(stale, defeat)).toBe(false);
    const mismatches: Partial<M1Snapshot>[] = [
      { debugTainted: true },
      { status: 'playing' },
      { runMode: 'campaign' },
      { stageId: '1-2' },
      { runSeed: s.runSeed + 1 },
      { runId: 'other' },
      { startingSquadId: 'couriers' },
      { ascensionLevel: 1 },
    ];
    for (const diff of mismatches) {
      const invalid = { ...defeat, ...diff };
      expect(matchesActiveRunNode(run, invalid)).toBe(false);
      expect(() => completeRunNode(run, invalid, profile)).toThrow('无法结算');
    }
  });

  it.each([-1.62, -0.551, -0.55, 0, 0.55, 0.551, 1.62])('总闸起手位置 %f 的场景引导与 HUD 同步', (x) => {
    const { f, encounter } = setup('3-3');
    const b = encounter();
    openSwitch(b, x, f.arena);
    const sw = b.masterSwitch!;
    const check = (phase: typeof sw.phase, hudText: string, cueText: string) => {
      sw.phase = phase;
      expect(getMasterSwitchDirective(sw)).toEqual({ hudText, cueText });
      expect(getBossHudDirective(b)).toBe(hudText);
    };
    if (Math.abs(x) <= 0.55) {
      expect(sw.phase).toBe('await_exit');
      check('await_exit', '先滑出中线，再归中拉闸！', '请先左右滑出中线，再滑回正中对准红总闸并下拉！');
      check(
        'await_displacement',
        '继续向侧道滑动，再归中拉闸！',
        '继续向侧道滑出一步确认手动操作，再滑回正中拉下红总闸！',
      );
    } else {
      expect(sw.phase).toBe('await_displacement');
      check('await_displacement', '主动滑向中线拉闸！', '主动滑向赛道正中，对准生锈红色总电闸并下拉！');
    }
    for (const level of [0, 1, 2] as const) {
      sw.promptLevel = level;
      sw.alignedAtCenter = false;
      check(
        'ready_center',
        ['滑向中线，对准红色总电闸！', '对准中线实体闸，再亲手下拉！', '移回正中红闸，准备拉闸断电！'][level]!,
        '单指滑到赛道正中对准红闸，再亲手把闸柄拉到底！',
      );
    }
    sw.alignedAtCenter = true;
    check(
      'ready_center',
      '已对准总闸 · 下拉红闸断电！',
      '已扣紧实体红闸！按住下方拉杆向下拉到底（桌面端可按 ↓ 或空格）',
    );
    check('pulling', '总电闸下压中 · 拉到底断电！', '继续向下拉到底！松手会回弹，亲手切断托管！');
    check('pulled', '实体总电闸已拉下！', '实体总电闸已拉下！');
  });

  it('八类伤害分别给出对应反制建议', () => {
    const tips = new Set<string>();
    for (const [role, hint] of [
      ['boss_ball_lightning', '球形闪电锁定'],
      ['boss_storm_strike', '滑出圈外'],
      ['arc_conduit', '路侧断路器'],
      ['elite_arc_sweeper', '电容柱破盾'],
      ['elite_broodmother', '蜘蛛群'],
      ['elite_holo_sentinel', '声波炮'],
      ['elite_mirror_engineers', '交替预判'],
      ['boss_omni_ring', '数据环封道'],
    ] as const) {
      const { f, sim } = setup();
      f.damageSquad(8, 0, 0, 'elite_attack', 11, role);
      const tip = sim.getSnapshot().damageSummary.actionableTip;
      expect(tip).toContain(hint);
      tips.add(tip!);
    }
    expect(tips.size).toBe(8);
  });
});

it.each(STAGES.slice(1))('$id 整关实测至少两组红门和对侧补给互斥，无双拿', ({ id }) => {
  const sim = new M1CoreSimulation(createDefaultRunConfig(id, 'engineers', seed));
  sim.startRun();
  let s = sim.getSnapshot();
  const groups = new Map<number, { gate: M1Gate; prop: M1Prop }>();
  const tacticState = { switchExited: false };
  const gateClaims = new Set<number>();
  const propClaims = new Set<number>();
  for (let i = 0; i < 60 * 200 && s.status !== 'defeat' && s.status !== 'victory'; i++) {
    if (s.pendingCrateChoice) sim.selectWeaponCrateOption('extract_module');
    else if (s.status === 'choosing') sim.selectProtocol(s.checkpointTier === 1 ? 'heavy_mech_flak' : 'chain_overload');
    for (const gate of s.gates) {
      const key = gate.mutexGroupId;
      if (key === undefined || groups.has(key)) continue;
      const prop = s.props.find((p) => p.mutexGroupId === key);
      if (!prop) continue;
      expect(prop.kind).toMatch(/weapon_crate|gold_convoy/);
      expect(prop.lane).not.toBe(gate.lane);
      expect(gate.actualValue ?? gate.initialValue).toBeLessThan(0);
      groups.set(key, { gate, prop });
    }
    const reward = s.props.find((p) => !p.destroyed && p.mutexGroupId !== undefined && p.z > -30);
    // 对侧补给出现前按普通战术识破幻觉门，补给进入射程后优先抢箱。
    if (s.boss?.masterSwitch?.active && s.boss.masterSwitch.alignedAtCenter) {
      sim.setMasterSwitchPull(1, true);
    } else {
      const target = decideBlindV2Target(s, 'heavy_mech_flak', tacticState).x;
      sim.setTargetX(id === '1-3' ? target : (reward?.x ?? target));
    }
    const { snapshot, events } = sim.step(dt);
    for (const event of events) {
      if (
        event.type !== 'gate_flipped' &&
        event.type !== 'crate_broken' &&
        !(event.type === 'obstacle_broken' && event.kind === 'gold_convoy')
      )
        continue;
      for (const [key, { gate, prop }] of groups) {
        const isGate = event.type === 'gate_flipped';
        // 只匹配本步仍在场的实体，后续波次会复用相同的车道与出生坐标。
        if (isGate ? !s.gates.includes(gate) : !s.props.includes(prop)) continue;
        const target = isGate ? gate : prop;
        if (Math.abs(target.x - event.x) < 0.2 && Math.abs(target.z - event.z) < 0.5)
          (isGate ? gateClaims : propClaims).add(key);
      }
    }
    s = snapshot;
  }
  expect(s.status).toMatch(/victory|defeat/);
  expect(groups.size).toBeGreaterThanOrEqual(2);
  expect(new Set([...propClaims, ...gateClaims]).size).toBeGreaterThanOrEqual(2);
  for (const key of gateClaims) expect(propClaims.has(key)).toBe(false);
  if (id === '1-2') expect([...groups.keys()]).toEqual([4, 8]);
});

it.each([
  ['2-1', 100047, 'engineers', 'heavy_mech_flak', 'chain_overload'],
  ['2-1', 100056, 'engineers', 'heavy_mech_flak', 'twin_barrages'],
  ['2-1', 100096, 'couriers', 'missile_turrets', 'chain_overload'],
  ['3-1', 100087, 'electricians', 'courier_afterimage', 'chain_overload'],
  ['3-1', 212415, 'electricians', 'heavy_mech_flak', 'twin_barrages'],
] as const)('%s 满级车间固定右道反例 %i', (id, key, squad, core, synergy) => {
  const sim = new M1CoreSimulation({
    ...createDefaultRunConfig(id, squad, key),
    workshopLevels: Object.fromEntries(WORKSHOP_UPGRADE_CONFIGS.map((u) => [u.id, u.maxLevel])),
  });
  sim.startRun();
  let s = sim.getSnapshot();
  for (let tick = 0; tick < 60 * 240 && s.status !== 'victory' && s.status !== 'defeat'; tick++) {
    if (s.status === 'choosing') sim.selectProtocol(s.checkpointTier === 1 ? core : synergy);
    sim.setTargetX(1.62);
    s = sim.step(dt).snapshot;
  }
  expect(s.status).toBe('defeat');
});

it('3-1 满级车间反例 100017，起手滑动 8px 后仅选检查站，固定偏左车道战败', () => {
  const sim = new M1CoreSimulation({
    ...createDefaultRunConfig('3-1', 'electricians', 100017),
    workshopLevels: Object.fromEntries(WORKSHOP_UPGRADE_CONFIGS.map((u) => [u.id, u.maxLevel])),
  });
  sim.startRun();
  let s = sim.getSnapshot();
  for (let tick = 0; tick < 60 * 240 && s.status !== 'victory' && s.status !== 'defeat'; tick++) {
    if (s.status === 'choosing') sim.selectProtocol(s.checkpointTier === 1 ? 'heavy_mech_flak' : 'chain_overload');
    if (tick >= 10 && tick < 16) sim.applyViewportSwipeDelta(8 / 6, 390, '48', 0);
    s = sim.step(dt).snapshot;
  }
  expect(s.playerX).toBeCloseTo(-1.3564, 4);
  expect(s.boss?.encounterId).toBe('elite_3_1_holo_sentinel');
  expect(s.status).toBe('defeat');
});

it('3-2 种子 100014 老周机甲与双重弹幕仅避险，关底停手后战败', () => {
  const sim = new M1CoreSimulation(createDefaultRunConfig('3-2', 'engineers', 100014));
  sim.startRun();
  let s = sim.getSnapshot();
  for (let tick = 0; tick < 60 * 150 && !s.boss && s.status !== 'defeat'; tick++) {
    if (s.status === 'choosing') sim.selectProtocol(s.checkpointTier === 1 ? 'heavy_mech_flak' : 'twin_barrages');
    sim.setTargetX(avoidRoadHazards(s) ?? s.playerX);
    s = sim.step(dt).snapshot;
  }
  expect(s.boss?.encounterId).toBe('elite_3_2_mirror_engineers');
  expect(s).toMatchObject({ coreBuild: 'heavy_mech_flak', synergyBuild: 'twin_barrages' });
  for (let tick = 0; tick < 60 * 90 && s.status === 'playing'; tick++) s = sim.step(dt).snapshot;
  expect(s.status).toBe('defeat');
  expect(s.rank).not.toBe('S');
});

type SteeringSample = { at: number; x: number; pull?: boolean };

/** 60 Hz 录制时才做决策。回放按渲染帧分批提交绝对时间戳，不能在不同帧率下重新计算目标。 */
function replayBattle(config: RunConfig, hz: number, trace: SteeringSample[], record = false, hitch = 0) {
  const sim = new M1CoreSimulation(config);
  sim.startRun();
  const phases: number[] = [];
  let s = sim.getSnapshot();
  let cursor = 0;
  for (let frame = 0; frame < hz * 240 && s.status !== 'victory' && s.status !== 'defeat'; frame++) {
    if (s.status === 'choosing') {
      if (s.pendingCrateChoice) sim.selectWeaponCrateOption('extract_module');
      else sim.selectProtocol(s.checkpointTier === 1 ? 'heavy_mech_flak' : 'chain_overload');
      s = sim.getSnapshot();
    }
    const now = sim.getExactInputClockSec();
    const duration = hitch && frame % 31 === 13 ? hitch : 1 / hz;
    if (record) {
      const shouldPull = Boolean(s.boss?.masterSwitch?.active && s.boss.masterSwitch.alignedAtCenter);
      trace.push(shouldPull ? { at: now + dt * 0.6, x: 0, pull: true } : { at: now + dt * 0.6, x: steer(s) });
    }
    while (cursor < trace.length && trace[cursor]!.at <= now + duration + 1e-9) {
      const sample = trace[cursor++]!;
      sim.scheduleTargetX(sample.x, sample.at);
      if (sample.pull) sim.scheduleMasterSwitchPull(1, true, sample.at);
    }
    const result = sim.step(duration);
    for (const event of result.events) if (event.type === 'boss_phase') phases.push(event.phase);
    s = result.snapshot;
  }
  return {
    status: s.status,
    score: s.score,
    rank: s.rank,
    phases,
    phase: s.boss?.phase,
    weapon: s.permanentWeaponId,
    modules: s.weaponModules,
    kills: s.kills,
    troops: s.troopCount,
    elapsed: s.elapsed,
    pulled: s.boss?.masterSwitch?.pulled,
  };
}

it.each(STAGES)(
  '$id 30 条实战输入轨迹跨 6/20/30/60/90/120 Hz 逐局一致',
  async ({ id }) => {
    for (let i = 0; i < 30; i++) {
      const key = i === 29 ? 990357 : 100000 + i;
      const cfg = createDefaultRunConfig(id, PLAYABLE_SQUAD_CONFIGS[i % 3]!.id, key);
      const trace: SteeringSample[] = [];
      const expected = replayBattle(cfg, 60, trace, true);
      expect(expected.status, String(key)).toMatch(/victory|defeat/);
      for (const hz of [6, 20, 30, 60, 90, 120])
        expect(replayBattle(cfg, hz, trace), [id, key, hz].join('/')).toStrictEqual(expected);
      if (id === '3-3' && (key === 100000 || key === 990357)) {
        for (const hitch of [0.25, 0.35])
          expect(replayBattle(cfg, 20, trace, false, hitch), [key, hitch].join('/')).toStrictEqual(expected);
      }
      await setImmediate();
    }
  },
  120000,
);

it.each([100000, 990357])('OMNI %i 切换前的旧目标失效，切换后同帧的新输入保留', (key) => {
  const run = (future: boolean, batch: boolean) => {
    const { sim, f, encounter } = setup('3-3', { seed: key });
    const b = encounter();
    b.hp = b.maxHp * 0.6;
    b.p1Attacks = 4;
    f.playerX = 1.3;
    sim.setTargetX(-1.3);
    if (future) sim.scheduleTargetX(-1.3, dt * 2.5);
    for (let frame = 0; frame < (batch ? 1 : 21); frame++) sim.step(batch ? 0.35 : dt);
    expect(b.metaPlaque?.active).toBe(true);
    return { x: f.playerX, target: f.targetX, unlocked: b.metaPlaque?.swipeUnlocked };
  };
  const held = run(false, true);
  expect(held.target).toBe(held.x);
  expect(held.unlocked).toBe(false);
  expect(run(true, true)).toStrictEqual(run(true, false));
  expect(run(true, true).unlocked).toBe(true);
});

it('最后一个数据环破碎时禁止提前归中，同一帧稍后发出的手势仍可归中对准并拉闸', () => {
  const finish = (swipe: boolean, batch: boolean) => {
    const { sim, f, encounter, shoot } = setup('3-3', { seed: 990357 });
    const b = encounter();
    f.playerX = 1.65;
    offerPlaque(b, f.playerX, f.arena);
    b.metaPlaque!.active = false;
    b.metaPlaque!.shattered = true;
    b.dataRings = [{ index: 3, hp: 1, maxHp: 5000, broken: false, angle: 0, weakNodeX: 1.45, hitFlash: 0 }];
    shoot(1.5, b.z);
    sim.setTargetX(0);
    if (swipe) sim.scheduleTargetX(0, dt * 2.5);
    for (let frame = 0; frame < (batch ? 1 : 21); frame++) sim.step(batch ? 0.35 : dt);
    return { phase: b.masterSwitch!.phase, aligned: b.masterSwitch!.alignedAtCenter, pulled: b.masterSwitch!.pulled };
  };
  expect(finish(false, true)).toEqual({ phase: 'await_displacement', aligned: false, pulled: false });
  expect(finish(true, false)).toEqual({ phase: 'ready_center', aligned: true, pulled: false });
  expect(finish(true, true)).toEqual({ phase: 'ready_center', aligned: true, pulled: false });
});

it('pointercancel 终止滑动采样，暂停恢复与新手势跨 250/350ms 卡顿保持一致', () => {
  // 在引擎输入边界重放页面的手势序列。取消后保留已提交的位移，新按下的位置只作为下一段的起点。
  const replay = (frame: number) => {
    const sim = new M1CoreSimulation(100000);
    sim.startRun();
    const startX = sim.getSnapshot().playerX;
    const samples = [
      { at: 0.015, type: 'down', x: 100 },
      { at: 0.052, type: 'move', x: 168 },
      { at: 0.078, type: 'pointercancel', x: 168 },
      { at: 0.13, type: 'move', x: 10 },
      { at: 0.18, type: 'down', x: 315 },
      { at: 0.215, type: 'move', x: 290 },
    ];
    let last: number | null = null;
    let cursor = 0;
    while (sim.getExactInputClockSec() < 0.7 - 1e-9) {
      const now = sim.getExactInputClockSec();
      const duration = Math.min(frame, 0.7 - now);
      while (cursor < samples.length && samples[cursor]!.at <= now + duration) {
        const e = samples[cursor++]!;
        if (e.type === 'pointercancel') last = null;
        else if (e.type === 'down') last = e.x;
        else if (last !== null) {
          sim.applyViewportSwipeDelta(e.x - last, 390, '48', e.at - now);
          last = e.x;
        }
      }
      sim.step(duration);
    }
    const x = sim.getSnapshot().playerX;
    expect(x).toBeGreaterThan(startX);
    sim.togglePause();
    sim.applyViewportSwipeDelta(-180, 390, '48', 0.01);
    expect(sim.step(0.35).snapshot.playerX).toBe(x);
    sim.togglePause();
    sim.applyViewportSwipeDelta(-75, 390, '48', 0.012);
    return [x, sim.step(0.25).snapshot.playerX];
  };
  const reference = replay(dt);
  for (const frame of [1 / 6, 1 / 20, 1 / 30, 1 / 90, 1 / 120, 0.25, 0.35]) expect(replay(frame)).toEqual(reference);
});

describe('v2.1 分幕普通敌人与检查站协议', () => {
  it.each(STAGES)('$id 只编排本幕专属单位，检查站复用六个协议 ID', (stage) => {
    const { sim, f } = setup(stage.id);
    for (let beat = 0; beat < f.beatsFired.length; beat++) f.spawnBeat(beat);
    const roles = new Set(sim.getSnapshot().enemies.map((e) => e.role));
    for (const key of ['volt_leech', 'capacitor_warden'] as const) expect(roles.has(key)).toBe(stage.actId === 'act2');
    for (const key of ['audit_turret_drone', 'prism_weaver'] as const)
      expect(roles.has(key)).toBe(stage.actId === 'act3');
    const cards = [1, 2].flatMap((tier) => getProtocolChoicesForAct(stage.actId, tier as 1 | 2));
    expect(sim.getSnapshot().protocolChoices).toBe(getProtocolChoicesForAct(stage.actId, 1));
    for (const card of cards) expect(getProtocolOptionById(card.id, stage.actId)).toBe(card);
    expect(cards.map((c) => c.id)).toEqual([...M1_CORE_BUILDS, ...M1_SYNERGY_CARDS].map((c) => c.id));
    const copy = cards.map((c) => c.title + c.desc).join('');
    if (stage.actId !== 'act1') expect(copy).not.toContain('ROUTE-01');
    if (stage.actId === 'act2') expect(copy).toMatch(/断路器.*电容柱.*VOLT-02/);
    if (stage.actId === 'act3') expect(copy).toMatch(/幻觉门.*OMNI v9.9.*数据环/);
  });

  it('跳蛛在预告中段只换一次道，击破回充 25%，残影跨道再充 35%，满电只放电一次', () => {
    const { f, sim, step } = setup('2-1', { carryOver: { coreBuild: 'courier_afterimage' } });
    f.arena.pylon(0, -26);
    const pillar = f.arena.pylons[0]!;
    f.spawnSpecialEnemy('volt_leech', 0, -21);
    const leech = f.enemies[0]!;
    step(25);
    expect(sim.getSnapshot().enemies[0]).toMatchObject({ leapTargetLane: 1 });
    expect(leech.x).toBeLessThan(0);
    step(8);
    expect(leech.leapProgress).toBeGreaterThan(0.5);
    expect(leech.x).toBeGreaterThan(0);
    step(30);
    expect(leech.leapProgress).toBe(1);
    expect(leech.x).toBeGreaterThan(0);
    f.damageEnemy(leech, 999, false, false);
    expect(pillar.charge).toBeCloseTo(0.25);
    expect(sim.getSnapshot().callouts.map((c) => c.text)).toContain('跳蛛回充电容柱！');
    f.triggerArcDash(0, 1);
    expect(pillar.charge).toBeCloseTo(0.6);
    f.triggerArcDash(1, 0);
    f.triggerArcDash(0, 1);
    f.triggerArcDash(1, 0);
    expect(pillar.discharged).toBe(true);
    expect(step().filter((e) => e.type === 'pylon_emp')).toHaveLength(1);
  });

  it.each([0, 1] as const)('盾机车道 %i 电浪覆盖中缝及两端，越界后安全', (lane) => {
    const { minX, maxX, centerX, width } = getLaneHazardBounds(lane);
    for (const x of [minX - 0.01, minX, centerX, -0.15, 0, 0.15, maxX, maxX + 0.01]) {
      const { sim, f, step } = setup('2-2');
      f.spawnSpecialEnemy('capacitor_warden', lane, -20);
      f.enemies[0]!.wardenPulseProgress = 0.999;
      f.playerX = f.targetX = x;
      const before = f.troopCount;
      const events = step();
      expect(events.find((e) => e.type === 'shockwave')).toMatchObject({ x: centerX, radius: width / 2 });
      const inside = minX <= x && x <= maxX;
      expect(before - f.troopCount).toBe(inside ? 4 : 0);
      expect(sim.getDamageRecords()).toHaveLength(inside ? 1 : 0);
    }
  });

  it('蓄能盾机周期充能，正面装甲减伤，4.8 米链爆含边界', () => {
    const { f, sim, step, shoot } = setup();
    f.spawnSpecialEnemy('capacitor_warden', 0, -28, 500);
    const w = f.enemies[0]!;
    shoot(w.x, w.z);
    step();
    // v2.7.0 方案 B：盾机未充能脉冲前享 0.45x 机制防蒸发护甲 + 正面迎面 0.28x 装甲减伤（100 * 0.45 * 0.28 = 12.6）
    expect(w.hp).toBeCloseTo(487.4);
    expect(w.wardenPulseProgress).toBeGreaterThan(0);
    step(87);
    expect(sim.getDamageRecords().at(-1)?.sourceRole).toBe('capacitor_warden');
    for (const dz of [4.8, 4.801]) f.spawnSpecialEnemy('healer_bot', 0, w.z + dz, 150);
    f.damageEnemy(w, 500, false, false);
    expect(f.enemies.slice(1).map((e) => e.dead)).toEqual([true, false]);
    expect(sim.getSnapshot().callouts.map((c) => c.text)).toContain('蓄能过载链爆！');
  });

  it('棱镜真身和对侧分身一一配对，幻影存活时普通弹受折射锁血，破甲穿透击破真身只清除自己的分身并返还滑步冷却', () => {
    const { f } = setup('3-1');
    f.spawnSpecialEnemy('prism_weaver', 0, -20);
    f.spawnSpecialEnemy('prism_weaver', 1, -12);
    const [real, copy] = f.enemies;
    expect(copy).toMatchObject({ isHoloDecoy: true, pairedWeaverId: real!.id, x: -real!.x });
    expect(real!.pairedWeaverId).toBe(copy!.id);
    f.dashCooldown = 1;
    // v2.6.0：幻影存活期间，普通直射被折射锁血防提前蒸发
    f.damageEnemy(real!, 500, false, false);
    expect(real!.dead).toBe(false);
    expect(copy!.dead).toBe(false);
    // 破甲穿透源（如急停/油桶/接力）击破真身时，仍精确清除配对分身并返还 0.35s 滑步冷却
    f.damageEnemy(real!, 500, false, false, undefined, undefined, undefined, 'estop');
    expect(copy!.dead).toBe(true);
    expect(f.enemies[3]!.dead).toBe(false);
    expect(f.dashCooldown).toBeCloseTo(0.65);
  });

  it('审计机锁定 81 帧，离开红框无伤，读条中击破只产生一枚穿透追踪弹', () => {
    for (const dodge of [false, true]) {
      const { f, step, sim } = setup('3-2');
      f.spawnSpecialEnemy('audit_turret_drone', 1, -18);
      step(1);
      expect(sim.getSnapshot().enemies[0]?.auditTargetLane).toBe(0);
      if (dodge) f.playerX = f.targetX = 1.6;
      step(79);
      expect(sim.getDamageRecords()).toHaveLength(0);
      expect(f.enemies[0]!.auditLockProgress).toBeCloseTo(80 / 81);
      step();
      expect(sim.getDamageRecords().length).toBe(dodge ? 0 : 1);
    }
    const { f, step } = setup('3-3');
    f.spawnSpecialEnemy('audit_turret_drone', 1, -18);
    step(40);
    f.damageEnemy(f.enemies[0]!, 999, false, false);
    expect(f.projectiles).toHaveLength(1);
    expect(f.projectiles[0]).toMatchObject({ source: 'auto', kind: 'missile', pierceLeft: 8 });
  });

  it('大坝与圣殿的卡片准确区分涡轮、护甲和数据环增益', () => {
    expect(getProtocolOptionById('heavy_mech_flak', 'act2')?.desc).toMatch(/盾机增伤 18%.*涡轮增伤 5%/);
    expect(getProtocolOptionById('chain_overload', 'act2')?.desc).toContain('涡轮增伤 6%');
    expect(getProtocolOptionById('aegis_overdrive', 'act2')?.desc).toContain('VOLT-02 增伤 8%');
    expect(getProtocolOptionById('courier_afterimage', 'act2')?.desc).toContain('涡轮增伤 18%');
    expect(getProtocolOptionById('courier_afterimage', 'act3')?.desc).toMatch(/数据环.*18%.*0.45 秒.*0.2 秒/);
    expect(getProtocolOptionById('heavy_mech_flak', 'act3')?.desc).toMatch(/数据环.*16%/);
  });

  it('VOLT-02 涡轮按机甲、过载、弹反和新月刃分别计算增伤', () => {
    for (const [carryOver, damage] of [
      [{ coreBuild: 'heavy_mech_flak' }, 105],
      [{ synergyBuild: 'chain_overload' }, 106],
      [{ synergyBuild: 'aegis_overdrive' }, 108],
      [{ coreBuild: 'courier_afterimage' }, 118 * 1.18],
    ] as const) {
      const { encounter, step, shoot } = setup('2-3', { carryOver });
      const b = encounter();
      b.phase = 2;
      rotateTurbines(b, 0);
      b.voltWindow = 'exposed';
      b.exposedLane = 0;
      shoot(b.podLeftX!, b.podLeftZ!, { kind: 'wave', isCrescent: true, weaponId: undefined });
      step();
      expect(b.capLeftMaxHp - b.capLeftHp).toBeCloseTo(damage);
    }
  });

  it('假牌匾印章只受重机甲特化，四环分别受四种协议增伤', () => {
    for (const [carryOver, damage] of [
      [{ coreBuild: 'heavy_mech_flak' }, 116],
      [{ synergyBuild: 'chain_overload' }, 120],
      [{ synergyBuild: 'aegis_overdrive' }, 125],
      [{ coreBuild: 'courier_afterimage' }, 118 * 1.18],
    ] as const) {
      const { sim, f, encounter, step, shoot } = setup('3-3', { carryOver });
      const b = encounter();
      offerPlaque(b, 0, f.arena);
      const p = b.metaPlaque!;
      sim.setTargetX(p.sealX);
      step(10);
      shoot(p.sealX, b.z);
      step();
      const plaqueDamage = 'coreBuild' in carryOver ? (carryOver.coreBuild === 'heavy_mech_flak' ? 116 : 118) : 100;
      expect(p.maxHp - p.hp).toBeCloseTo(plaqueDamage);
      shoot(p.sealX, b.z, { damage: 99999 });
      step();
      shoot(0, b.z, { kind: 'wave', isCrescent: true, weaponId: undefined });
      step();
      const ring = b.dataRings![0]!;
      expect(ring.maxHp - ring.hp).toBeCloseTo(damage);
    }
  });

  it('导雷浮游炮增加 22% 充能，过载链闪命中三个附加目标，机甲对盾机增伤 18%', () => {
    const { f, step, shoot } = setup('2-2', {
      carryOver: { coreBuild: 'missile_turrets', synergyBuild: 'chain_overload' },
    });
    f.arena.pylon(0, -15);
    shoot(f.props[0]!.x, -15);
    step();
    expect(f.arena.pylons[0]!.charge).toBeCloseTo(122 / 230);
    for (let i = 0; i < 5; i++) f.spawnSpecialEnemy('healer_bot', 1, -6 - i, 250);
    f.damageEnemy(f.enemies[0]!, 100, false, true, 'missile');
    expect(f.enemies.map((e) => e.hp)).toEqual([150, 182, 182, 182, 250]);
    const heavy = setup('2-1', { carryOver: { coreBuild: 'heavy_mech_flak' } }).f;
    heavy.spawnSpecialEnemy('capacitor_warden', 0, -8, 200);
    heavy.damageEnemy(heavy.enemies[0]!, 100, false, false, 'flak');
    // v2.7.0 方案 B：重武器对未触发脉冲的蓄能盾机为 0.75x 预备减伤 × 机甲 +18% = 88.5
    expect(heavy.enemies[0]!.hp).toBeCloseTo(111.5);
  });

  it.each(['missile_turrets', 'courier_afterimage'] as const)('%s 单发破幻与齐射声波，分身消散', (coreBuild) => {
    const { f, step, shoot } = setup('3-1', { carryOver: { coreBuild, synergyBuild: 'twin_barrages' } });
    f.spawnGatePair(-9, { kind: 'add', value: -8, mirage: true }, { kind: 'add', value: 2 });
    f.spawnSpecialEnemy('prism_weaver', 1, -14);
    const echo = f.enemies[1]!;
    shoot(
      -1.76,
      -9,
      coreBuild === 'missile_turrets' ? { kind: 'missile' } : { kind: 'wave', isCrescent: true, weaponId: undefined },
    );
    const events = step();
    expect(f.gates[0]!.revealState).toBe('revealed');
    expect(echo.dead).toBe(true);
    expect(events.some((e) => e.type === 'shockwave' && e.color === '#ffcf51')).toBe(true);
  });

  it('第三幕声波炮与新月刃使用同种外形，只有新月刃增伤并返还滑步冷却', () => {
    const { f, step } = setup('3-2', {
      carryOver: { coreBuild: 'courier_afterimage', weaponId: 'sonic_cannon' },
    });
    f.fireCooldown = 0;
    step();
    const sonic = f.projectiles.find((p) => p.weaponId === 'sonic_cannon')!;
    f.triggerArcDash(0, 1);
    const blade = f.projectiles.find((p) => p.isCrescent)!;
    expect(sonic.kind).toBe('wave');
    expect(blade.kind).toBe('wave');
    f.spawnSpecialEnemy('audit_turret_drone', 0, -12, 500);
    const target = f.enemies[0]!;
    f.dashCooldown = 0.8;
    f.damageEnemy(target, 100, false, false, sonic.kind, sonic);
    // v2.7.0 方案 B：未完成锁道的审计机对重型/声波具 0.72x 机制减伤（100 * 0.72 = 72）
    expect(target.hp).toBeCloseTo(428);
    expect(f.dashCooldown).toBeCloseTo(0.8);
    f.damageEnemy(target, 100, false, false, blade.kind, blade);
    expect(target.hp).toBeCloseTo(428 - 100 * 0.72 * 1.18);
    expect(f.dashCooldown).toBeCloseTo(0.6);
  });

  it.each(['arc_coil', 'rivet_rifle'] as const)('%s 链闪按每个目标的协议与易伤单独结算', (weaponId) => {
    const { f, step, shoot } = setup('3-1', { carryOver: { synergyBuild: 'chain_overload' } });
    f.spawnSpecialEnemy('prism_weaver', 0, -10, 500);
    f.spawnSpecialEnemy('sniper_drone', 1, -14, 500);
    const [real, echo, other] = f.enemies;
    const hit = () => {
      const before = f.enemies.map((e) => e.hp);
      shoot(real!.x, real!.z, { weaponId, damage: 10 });
      expect(step().filter((e) => e.type === 'chain_arc')).toHaveLength(2);
      return f.enemies.map((e, i) => before[i]! - e.hp);
    };
    const first = hit();
    // v2.7.0 方案 B：分身存活时棱镜真身受 0.22x 折射护甲，未锁道狙击机受 0.42x 预备减伤
    expect(first[0]).toBeCloseTo(12 * 0.22);
    expect(first[1]).toBeCloseTo(8.16);
    expect(first[2]).toBeCloseTo(6.8 * 0.42);
    real!.vulnerability = other!.vulnerability = 1;
    expect(echo!.vulnerability).toBeFalsy();
    const second = hit();
    expect(second[0]).toBeCloseTo(12 * 0.22 * 1.22);
    expect(second[1]).toBeCloseTo(8.16);
    expect(second[2]).toBeCloseTo(6.8 * 0.42 * 1.22);
  });

  it('圣殿新月刃强化真身和审计伤害，滑步延长护盾，破幻只返还一次冷却', () => {
    const { f } = setup('3-1', { carryOver: { coreBuild: 'courier_afterimage', synergyBuild: 'aegis_overdrive' } });
    f.triggerArcDash(0, 1);
    expect(f.dashShieldTimer).toBeCloseTo(0.45);
    f.spawnGatePair(-10, { kind: 'add', value: -8, mirage: true }, { kind: 'add', value: 2 });
    const cooldown = f.dashCooldown;
    f.reveal(f.gates[0]!);
    f.reveal(f.gates[0]!);
    expect(f.dashCooldown).toBeCloseTo(cooldown - 0.2);
    f.spawnSpecialEnemy('prism_weaver', 0, -14, 500);
    f.spawnSpecialEnemy('audit_turret_drone', 1, -16, 500);
    const hits = f.enemies.map((enemy) => {
      const hp = enemy.hp;
      f.damageEnemy(
        enemy,
        10,
        false,
        false,
        'wave',
        f.projectiles.find((p) => p.isCrescent),
      );
      return hp - enemy.hp;
    });
    // v2.7.0 方案 B：分身存活时真身 0.22x × 新月刃 1.18x；分身吃新月刃 2.2x 破幻暴击；未锁道审计机 0.72x × 1.18x
    expect(hits[0]).toBeCloseTo(11.8 * 0.22);
    expect(hits[1]).toBeCloseTo(22);
    expect(hits[2]).toBeCloseTo(11.8 * 0.72);
    expect(f.dashCooldown).toBeCloseTo(cooldown - 0.4);
  });

  it('圣殿连闯融合按累计破幻次数回盾，炮台仅能自行补第一层', () => {
    for (const coreBuild of ['courier_afterimage', 'missile_turrets'] as const) {
      const carryOver = { coreBuild, synergyBuild: 'aegis_overdrive' as const };
      const { f, sim } = setup('3-1', { mode: 'overcontrol_run', carryOver });
      const standard = setup('3-1', { carryOver }).f;
      const bastion = coreBuild === 'missile_turrets';
      const interval = bastion ? 8 : 4;
      expect(sim.getSnapshot().duoSynergy?.desc).toContain(`每破幻 ${interval} 次`);
      for (const scene of [f, standard]) {
        if (bastion) {
          scene.deployTurret(1);
          scene.deployTurret(-1);
        }
        const initial = bastion ? 1 : 0;
        expect(scene.aegisCharges).toBe(initial);
        for (let i = 1; i <= interval * 2; i++) {
          scene.spawnGatePair(-10 - i, { kind: 'add', value: -8, mirage: true }, { kind: 'add', value: 2 });
          scene.reveal(scene.gates.at(-2)!);
          expect(scene.aegisCharges).toBe(initial + Number(scene === f && i >= interval));
        }
      }
    }
  });

  it('破幻导弹秒碎分身，残影刃命中审计机退还 0.2 秒，弹反按幕反击', () => {
    const { f } = setup('3-1', { carryOver: { coreBuild: 'missile_turrets' } });
    f.spawnSpecialEnemy('prism_weaver', 1, -15);
    f.damageEnemy(f.enemies[1]!, 1, false, false, 'missile');
    expect(f.enemies[1]!.dead).toBe(true);
    const runner = setup('3-2', { carryOver: { coreBuild: 'courier_afterimage' } }).f;
    runner.spawnSpecialEnemy('audit_turret_drone', 1, -15);
    runner.triggerArcDash(0, 1);
    runner.dashCooldown = 0.8;
    runner.damageEnemy(runner.enemies[0]!, 1, false, false, 'wave', runner.projectiles[0]);
    expect(runner.dashCooldown).toBeCloseTo(0.6);
    for (const stage of ['2-3', '3-3'] as const) {
      const scene = setup(stage, { carryOver: { synergyBuild: 'aegis_overdrive' } }).f;
      scene.dashShieldTimer = 0.5;
      scene.damageSquad(5, 0, 0, 'enemy_swarm', 42, stage === '2-3' ? 'boss_ball_lightning' : 'boss_omni_ring');
      expect(scene.projectiles[0]).toMatchObject({ kind: 'missile', source: 'auto', pierceLeft: 8 });
    }
  });
});

it('R8-P2-01 由实战初始配置重算节点身份，保留旧 challengeId 篡改兵力或反制均拒收', () => {
  const run = selectRunRoute(createOvercontrolRun(700000), '1-1');
  run.activeTargetedPatches = ['patch_gate_armor_lock'];
  const config = buildRunConfig(run);
  const noId = new M1CoreSimulation({ ...config, challengeId: undefined, debugTainted: false });
  expect(noId.getSnapshot().challengeId).toBe(config.challengeId);
  for (const altered of [
    { ...config, mitigatedPatch: 'patch_gate_armor_lock' as const },
    { ...config, carryOver: { ...config.carryOver, troops: run.troops + 9 } },
  ]) {
    const sim = new M1CoreSimulation(altered);
    sim.startRun();
    (sim as unknown as Scene).damageSquad(1000, 0, 0, 'laser_wall', 1);
    const s = sim.getSnapshot();
    expect(s.status).toBe('defeat');
    expect(s.challengeId).not.toBe(config.challengeId);
    expect(matchesActiveRunNode(run, s)).toBe(false);
    expect(() => completeRunNode(run, s, sim.getBehaviorProfile())).toThrow('无法结算');
  }
});

it('连闯初始化只读取一次自有配置，忽略序列化钩子和继承字段，隔离后续外部修改', () => {
  const run = selectRunRoute(createOvercontrolRun(700000), '1-1');
  const config = buildRunConfig(run);
  let troopReads = 0,
    jsonCalls = 0;
  const levels = Object.create({ red_estop: 2 }) as NonNullable<typeof config.carryOver>['relicLevels'];
  const carryOver = {
    ...config.carryOver,
    relicLevels: levels,
    get troops() {
      return ++troopReads === 1 ? 8 : 17;
    },
    toJSON() {
      jsonCalls++;
      return config.carryOver;
    },
  };
  const patches = Object.assign([...config.activeTargetedPatches!], {
    toJSON: () => {
      jsonCalls++;
      return [];
    },
  });
  const source = {
    ...config,
    activeTargetedPatches: patches,
    carryOver,
    toJSON: () => {
      jsonCalls++;
      return config;
    },
  };
  const sim = new M1CoreSimulation(source);
  sim.startRun();
  expect(troopReads).toBe(1);
  expect(sim.getSnapshot()).toMatchObject({ troopCount: 8, challengeId: config.challengeId, estopCharges: 0 });
  levels!.red_estop = 2;
  patches.push('patch_lane_dampener');
  const f = sim as unknown as Scene;
  f.damageSquad(1000, 0, 0, 'laser_wall', 1);
  expect(matchesActiveRunNode(run, sim.getSnapshot())).toBe(true);
  sim.startRun();
  expect(sim.getSnapshot()).toMatchObject({
    troopCount: 8,
    challengeId: config.challengeId,
    initialTargetedPatches: [],
    estopCharges: 0,
  });
  expect(troopReads).toBe(1);
  sim.reset('playing', source);
  expect(troopReads).toBe(2);
  const altered = sim.getSnapshot();
  expect(altered.troopCount).toBe(17);
  expect(altered.challengeId).toBe(
    runConfigDigest({
      ...config,
      activeTargetedPatches: ['patch_lane_dampener'],
      carryOver: { ...config.carryOver, troops: 17, relicLevels: { red_estop: 2 } },
    }),
  );
  expect(altered.challengeId).not.toBe(config.challengeId);
  expect(jsonCalls).toBe(0);
  for (const troops of [NaN, Infinity, { toJSON: () => 8 }]) {
    expect(() => sim.reset({ ...config, carryOver: { troops: troops as number } })).toThrow(TypeError);
  }
});

it('全局 Object.prototype 污染或动态 getter 注入原型字段均无法影响连闯初始兵力与摘要一致性', () => {
  const run = selectRunRoute(createOvercontrolRun(700000), '1-1');
  const config = buildRunConfig(run);
  const proto = Object.prototype as Record<string, unknown>;
  try {
    // 1) 预先存在的全局原型污染（覆盖缺省 workshopLevels、嵌套字段和遗物字典）
    proto.workshopLevels = { ws_squad_reserve: 9, ws_aegis_plate: 4 };
    proto.ws_squad_reserve = 9;
    proto.analog_watch = 2;
    proto.red_estop = 3;
    const sim1 = new M1CoreSimulation(config);
    sim1.startRun();
    expect(sim1.getSnapshot()).toMatchObject({
      troopCount: 8,
      aegisCharges: 0,
      estopCharges: 0,
      challengeId: config.challengeId,
    });
    expect(Object.getPrototypeOf((sim1 as unknown as { config: object }).config)).toBeNull();
    expect(Object.getPrototypeOf((sim1 as unknown as { relicLevels: object }).relicLevels)).toBeNull();

    // 2) 动态 getter 在读取配置期间注入全局原型字段
    delete proto.workshopLevels;
    delete proto.ws_squad_reserve;
    const dynamicConfig = {
      ...config,
      get seed() {
        proto.workshopLevels = { ws_squad_reserve: 9 };
        return config.seed;
      },
    };
    const sim2 = new M1CoreSimulation(dynamicConfig);
    sim2.startRun();
    expect(sim2.getSnapshot()).toMatchObject({
      troopCount: 8,
      aegisCharges: 0,
      estopCharges: 0,
      challengeId: config.challengeId,
    });

    // 3) Array.prototype.toJSON 不能影响摘要序列化，不同补丁配置始终产出不同摘要
    const arrProto = Array.prototype as unknown as Record<string, unknown>;
    const prevArrayToJson = arrProto.toJSON;
    try {
      arrProto.toJSON = () => [];
      const digestA = runConfigDigest({ ...config, activeTargetedPatches: ['patch_gate_armor_lock'] });
      const digestB = runConfigDigest({ ...config, activeTargetedPatches: ['patch_lane_dampener'] });
      expect(digestA).not.toBe(digestB);
    } finally {
      if (prevArrayToJson === undefined) delete arrProto.toJSON;
      else arrProto.toJSON = prevArrayToJson;
    }
  } finally {
    delete proto.workshopLevels;
    delete proto.ws_squad_reserve;
    delete proto.analog_watch;
    delete proto.red_estop;
  }
});
