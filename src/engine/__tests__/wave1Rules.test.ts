import { describe, expect, it } from 'vitest';
import { createDailyBreachDefinition } from '../../campaign/dailyChallenge';
import { sanitizeCampaignProgressionSave, toCampaignCarryOverConfig } from '../../campaign/checkpoint';
import { createFreshCampaignProgression } from '../../campaign/progression';
import { createDefaultRunConfig, DAILY_CHALLENGE_VERSION, type PlayableSquadId, type StageId } from '../../content/campaign';
import { VOICE_MAP } from '../../content/voices';
import { CAMPAIGN_RELIC_POOLS } from '../m1Director';
import { M1CoreSimulation, PLAYER_Z, getBossHudDirective, type M1Projectile } from '../m1Prototype';
import { eliteHitMultiplier } from '../encounters/elites';
import { stepVolt, hitTurbine } from '../encounters/volt02';
import { decideBlindV2Target } from './battleTactics';

const dt = 1 / 60;

function isolated(stage: StageId = '2-1', squad: PlayableSquadId = 'engineers') {
  const sim = new M1CoreSimulation(createDefaultRunConfig(stage, squad, 100000));
  sim.startRun();
  sim['beatsFired'].fill(true);
  sim['clearArena']();
  sim['fireCooldown'] = 100;
  return sim;
}

function hit(sim: M1CoreSimulation, x: number, z: number, damage = 50): M1Projectile {
  const p: M1Projectile = {
    id: -1, x, z, y: 1, vx: 0, vz: -20, originX: x, damage, source: 'player', kind: 'cyan',
    pierceLeft: 0, life: 0.5, weaponId: 'rivet_rifle', modules: sim.getSnapshot().weaponModules,
  };
  sim['projectiles'].push(p);
  return p;
}

function open(sim: M1CoreSimulation, weapon: 'arc_coil' | 'sonic_cannon' | 'breach_shotgun') {
  const prop = sim['spawnProp']('weapon_crate', 0, -8, 1, weapon);
  hit(sim, prop.x, prop.z);
  for (let i = 0; i < 10 && !sim.getSnapshot().pendingCrateChoice; i++) sim.step(dt);
  expect(sim.getSnapshot()).toMatchObject({ status: 'choosing', pendingCrateChoice: { weaponId: weapon } });
}

it('2026 全年逐日复现，8 关 × 6 项针对性补丁全部出现', () => {
  expect(DAILY_CHALLENGE_VERSION).toBe('v2-daily-2');
  const pairs = new Set<string>();
  for (let day = 1; day <= 365; day++) {
    const date = new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
    const def = createDailyBreachDefinition(date);
    expect(createDailyBreachDefinition(date)).toStrictEqual(def);
    pairs.add([def.stageId, def.targetedPatchId].join('/'));
  }
  expect(pairs.size).toBe(48);
  expect(Object.keys(VOICE_MAP)).toHaveLength(135);
});

describe('滑步和流派联动', () => {
  it.each(['engineers', 'electricians', 'couriers'] as const)('%s 跨道后只消耗一次防御窗口', (id) => {
    const sim = isolated('2-1', id);
    sim.setTargetX(1.65);
    for (let i = 0; i < 6 && !sim.getSnapshot().dashShieldTimer; i++) sim.step(dt);
    const courier = id === 'couriers';
    expect(sim.getSnapshot().dashShieldTimer).toBeCloseTo(courier ? 0.35 : 0.16);
    const before = sim.getSnapshot().troopCount;
    sim['damageSquad'](3, 1, PLAYER_Z, 'laser_wall');
    expect(sim.getDamageRecords().at(-1)?.preventedBy).toBe(courier ? 'parry' : 'dash_shield');
    const after = sim.getSnapshot();
    expect(after).toMatchObject({ troopCount: before, dashShieldTimer: 0, parryCount: courier ? 1 : 0 });
    expect(after.latestDamageFeedback?.kind).toBe(courier ? 'parry_block' : 'precision_dodge');
    expect(after.damageSummary.recentKeyEvents.at(-1)?.label).toContain(courier ? '弹反挡伤' : '精密闪避 · 零减员');
    if (!courier) {
      sim['damageSquad'](3, 1, PLAYER_Z, 'laser_wall');
      expect(sim.getSnapshot().troopCount).toBe(before - 3);
    }
  });

  it('老周窗口到期后受伤，残影弹反立即返还冷却并反劈', () => {
    const sim = isolated();
    sim['triggerArcDash'](0, 1);
    for (let i = 0; i < 11; i++) sim.step(dt);
    sim['damageSquad'](2, 0, PLAYER_Z, 'laser_wall');
    expect(sim.getDamageRecords().at(-1)?.actualLoss).toBe(2);
    const courier = isolated();
    courier['coreBuild'] = 'courier_afterimage';
    courier['triggerArcDash'](0, 1);
    expect(courier.getSnapshot().dashShieldTimer).toBeCloseTo(0.35);
    const waves = () => courier.getSnapshot().projectiles.filter((p) => p.kind === 'wave').length;
    const before = waves();
    courier['damageSquad'](2, 0, PLAYER_Z, 'laser_wall');
    expect(courier.getDamageRecords().at(-1)?.preventedBy).toBe('parry');
    expect(courier['dashCooldown']).toBe(0);
    expect(waves()).toBe(before + 1);
  });

  it('机甲消耗离网护盾，近距反冲并重置重炮充能', () => {
    const sim = isolated();
    sim['coreBuild'] = 'heavy_mech_flak';
    sim['aegisCharges'] = 1;
    sim['mechFireCooldown'] = 1;
    sim['spawnSpecialEnemy']('sniper_drone', 0, -1, 500);
    const enemy = sim['enemies'][0]!;
    const hp = enemy.hp;
    sim['damageSquad'](2, 0, PLAYER_Z, 'laser_wall');
    expect(sim.getDamageRecords().at(-1)?.preventedBy).toBe('aegis');
    expect(enemy.hp).toBeLessThan(hp);
    expect(sim['mechFireCooldown']).toBe(0);
  });

  it.each([-1, 2])('炮台击杀只为同道最近的门充能，初始值 %i', (value) => {
    const sim = isolated();
    sim['coreBuild'] = 'missile_turrets';
    const gate = { kind: 'add', value, stepHp: 80 } as const;
    sim['spawnGatePair'](-22, gate, gate);
    sim['spawnGatePair'](-10, gate, gate);
    sim['spawnSpecialEnemy']('sniper_drone', 0, -12);
    sim['killEnemy'](sim['enemies'][0]!, 'turret');
    expect(sim.getSnapshot().gates.map((g) => g.chargeAccum)).toEqual([0, 0, 40, 0]);
  });
});

it('1-1 分步引导翻蓝、增援、金门和预警，前 30 秒无武器箱或机甲', () => {
  const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 100000));
  sim.startRun();
  let s = sim.getSnapshot();
  const milestones = new Map<string, number>();
  const remember = (event: string) => { if (!milestones.has(event)) milestones.set(event, s.elapsed); };
  const memory = { switchExited: false };
  for (let tick = 0; tick < 2000 && s.elapsed < 30; tick++) {
    sim.setTargetX(decideBlindV2Target(s, 'missile_turrets', memory).x);
    const result = sim.step(dt);
    s = result.snapshot;
    if (s.gates.some((g) => g.value < 0)) remember('red');
    if (s.gates.some((g) => g.flippedFromRed)) remember('blue');
    if (s.props.some((p) => p.kind === 'weapon_crate') || s.formation.mechs || s.status === 'choosing') remember('early');
    if (s.props.some((p) => p.kind === 'laser_wall')) remember(s.gates.length ? 'combo' : 'laser');
    for (const e of result.events) {
      if (e.type === 'gate_entered' && e.positive) {
        remember(e.overclocked ? 'gold' : 'reinforce');
        if (e.overclocked && s.elapsed < 20) expect(s.overclockTimer).toBe(12);
      }
    }
  }
  expect(milestones.has('early')).toBe(false);
  for (const [key, start] of [['red', 5], ['blue', 5], ['reinforce', 10], ['gold', 15], ['laser', 20], ['combo', 25]] as const) {
    expect(milestones.get(key), key).toBeGreaterThanOrEqual(start - dt);
    expect(milestones.get(key), key).toBeLessThan(start + 5);
  }
});

it('同兵力、同铆钉枪、无额外炮台，超频前三秒增加射击次数与总弹道伤害', () => {
  function measure(boost: boolean) {
    const sim = isolated();
    sim['fireCooldown'] = 0;
    if (boost) sim['setOverclock'](12);
    let shots = 0, damage = 0;
    for (let i = 0; i < 180; i++) {
      const { snapshot, events } = sim.step(dt);
      shots += events.filter((e) => e.type === 'fire' && e.weaponId === 'rivet_rifle').length;
      for (const p of snapshot.projectiles.filter((p) => p.firedTick === sim['tick'])) {
        expect(p.overclocked).toBe(boost);
        damage += p.damage;
      }
    }
    expect(sim.getSnapshot().overclocked).toBe(boost);
    for (let i = 180; i < 720; i++) sim.step(dt);
    expect(sim.getSnapshot().overclocked).toBe(false);
    return { shots, damage };
  }
  const plain = measure(false), boosted = measure(true);
  console.info('铆钉枪 3 秒', { plain, boosted });
  expect(boosted.shots).toBeGreaterThan(plain.shots * 1.1);
  expect(boosted.damage / boosted.shots).toBeCloseTo(plain.damage / plain.shots * 1.12);
  expect(boosted.damage).toBeGreaterThan(plain.damage * 1.25);
});

describe('武器箱与战役继承', () => {
  it('四人撞墙致死和在途子弹击破武器箱同一步结算，拆解无法复活', () => {
    const sim = isolated();
    sim['troopCount'] = 4;
    sim['spawnProp']('laser_wall', 0, PLAYER_Z - 0.2, 9999);
    const crate = sim['spawnProp']('weapon_crate', 0, -8, 1, 'arc_coil');
    hit(sim, crate.x, crate.z);
    const { snapshot, events } = sim.step(dt);
    expect(crate.hp).toBeLessThanOrEqual(0);
    expect(events.filter(e => e.type === 'defeat')).toHaveLength(1);
    expect(snapshot).toMatchObject({ status: 'defeat', troopCount: 0, pendingCrateChoice: null, defeatCause: 'laser_wall' });
    sim.selectWeaponCrateOption('salvage');
    expect(sim.getSnapshot()).toMatchObject({ status: 'defeat', troopCount: 0, aegisCharges: 0 });
  });

  it('拆解增援同步刷新峰值，导弹炮台与破核护盾保留第三层盾', () => {
    const sim = isolated();
    sim['aegisCharges'] = 2;
    const initial = sim.getSnapshot().troopCount;
    open(sim, 'arc_coil');
    sim.selectWeaponCrateOption('salvage');
    expect(sim.getSnapshot()).toMatchObject({ troopCount: initial + 2, peakTroops: initial + 2, aegisCharges: 3 });
    for (const [tier, choice] of [[1, 'missile_turrets'], [2, 'aegis_overdrive']] as const) {
      sim['status'] = 'choosing';
      sim['checkpointTier'] = tier;
      sim.selectProtocol(choice);
      expect(sim.getSnapshot().aegisCharges).toBe(3);
    }
    expect(sim.getSnapshot().duoSynergy?.id).toBe('bastion_lock');
  });

  it.each(['equip', 'extract_module', 'salvage'] as const)('击破后冻结战斗，%s 只结算一次', (choice) => {
    const sim = isolated();
    const before = sim.getSnapshot();
    open(sim, 'arc_coil');
    const frozen = sim.getSnapshot();
    expect(frozen.permanentWeaponId).toBe(before.permanentWeaponId);
    expect(sim.step(0.25).snapshot.elapsed).toBe(frozen.elapsed);
    sim.selectWeaponCrateOption(choice);
    sim.selectWeaponCrateOption('salvage');
    const next = sim.getSnapshot();
    expect(next).toMatchObject({
      status: 'playing', pendingCrateChoice: null,
      weaponId: choice === 'equip' ? 'arc_coil' : 'rivet_rifle',
      permanentWeaponId: choice === 'equip' ? 'arc_coil' : 'rivet_rifle',
      weaponModules: choice === 'extract_module' ? ['arc_chain_mod'] : [],
      troopCount: before.troopCount + (choice === 'salvage' ? 2 : 0),
      aegisCharges: choice === 'salvage' ? 1 : 0,
      overclockTimer: choice === 'salvage' ? 10 : 0,
    });
    expect(sim.step(0.1).snapshot.elapsed).toBeGreaterThan(frozen.elapsed);
  });

  it('电弧模块触发链闪，电容柱充能翻倍', () => {
    const sim = isolated();
    open(sim, 'arc_coil');
    sim.selectWeaponCrateOption('extract_module');
    sim.step(0.1);
    sim['arena'].pylon(0, -9);
    const pillar = sim['props'].find((p) => p.kind === 'surge_pylon')!;
    hit(sim, pillar.x, pillar.z);
    sim.step(dt);
    expect(pillar.maxHp - pillar.hp).toBeCloseTo(100);
    sim['clearArena']();
    sim['spawnSpecialEnemy']('sniper_drone', 0, -9, 400);
    sim['spawnSpecialEnemy']('sniper_drone', 1, -9, 400);
    const [first, second] = sim['enemies'];
    hit(sim, first!.x, first!.z);
    expect(sim.step(dt).events.some((e) => e.type === 'chain_arc')).toBe(true);
    expect(second!.hp).toBeLessThan(400);
  });

  it('声波模块让铆钉枪一发破幻，重装模块提高破箱伤害 35%', () => {
    const sim = isolated('3-2');
    open(sim, 'sonic_cannon');
    sim.selectWeaponCrateOption('extract_module');
    sim.step(0.1);
    sim['spawnGatePair'](-8, { kind: 'add', value: -4, mirage: true }, { kind: 'add', value: 2 });
    hit(sim, -1.76, -8);
    sim.step(dt);
    expect(sim['gates'][0]).toMatchObject({ revealState: 'revealed', revealHits: 1 });
    sim['clearArena']();
    open(sim, 'breach_shotgun');
    sim.selectWeaponCrateOption('extract_module');
    sim.step(0.1);
    const crate = sim['spawnProp']('weapon_crate', 0, -10, 300, 'arc_coil');
    hit(sim, crate.x, crate.z);
    sim.step(dt);
    expect(300 - crate.hp).toBeCloseTo(50 * 1.3 * 1.35);
    expect(sim.getSnapshot().weaponModules).toEqual(['sonic_reveal_mod', 'heavy_breach_mod']);
  });

  it('战役存档兼容旧数据，净化模块，按幕开放遗物', () => {
    const save = createFreshCampaignProgression({
      stageId: '3-1', squadId: 'engineers', campaignId: 'wave1', stageSeed: 100000,
    });
    const read = (weaponModules: unknown) =>
      sanitizeCampaignProgressionSave({ ...save, weaponModules }, ['3-1'], ['engineers'])!;
    expect(read(undefined).weaponModules).toEqual([]);
    const progress = read(['arc_chain_mod', null, 'arc_chain_mod', 'toString', 'sonic_reveal_mod']);
    const sim = new M1CoreSimulation({
      ...createDefaultRunConfig('3-1', 'engineers', 100000),
      campaignProgression: toCampaignCarryOverConfig(progress),
    });
    expect(sim.getSnapshot().weaponModules).toEqual(['arc_chain_mod', 'sonic_reveal_mod']);
    for (const [act, pool] of Object.entries(CAMPAIGN_RELIC_POOLS)) {
      const ids = pool.map((r) => r.id);
      for (const key of ['copper_fuse', 'breaker_key'] as const) expect(ids.includes(key)).toBe(act !== 'act1');
      for (const key of ['mirror_prism', 'vinyl_pick'] as const) expect(ids.includes(key)).toBe(act === 'act3');
    }
  });
});

function encounter(stage: StageId) {
  const sim = isolated(stage);
  sim['spawnRoute01Boss']();
  const b = sim['boss']!;
  b.phase = 1;
  b.entryProgress = 1;
  b.attackTimer = 0;
  return { sim, b, arena: sim['arena'] };
}

it.each(['1-2', '2-2'] as const)('%s 锁道后追踪火力无法绕过防御，切出预警区后才能集火', stage => {
  const { sim, b } = encounter(stage);
  sim.step(dt);
  expect(b.eliteState).toMatchObject({ lockedLane: 0, guardedLane: 0 });
  const missile: M1Projectile = { ...hit(sim, 1.62, b.z), kind: 'missile', source: 'turret' };
  sim['projectiles'] = [];
  b.stunTimer = 1;
  expect(getBossHudDirective(b)).toContain('切到右道');
  expect(eliteHitMultiplier(b, missile, [])).toBeLessThan(0.3);
  sim.setTargetX(1.62);
  sim.step(0.2);
  expect(b.eliteState?.guardedLane).toBeUndefined();
  expect(eliteHitMultiplier(b, missile, [])).toBeGreaterThan(1);
});

it('冲压车护卫碰撞伤害为 3，下一波至少间隔 2.35 秒', () => {
  const { sim, b } = encounter('1-2');
  b.elapsedInBoss = 3;
  sim['deployEscorts'](b);
  expect(sim['enemies'].at(-1)).toMatchObject({ role: 'drone', hp: 1120, troopDamage: 3 });
  expect(sim['nextEscort'] - b.elapsedInBoss).toBeGreaterThanOrEqual(2.35);
});

it('OMNI 只显示到达 66% 前的真实伤害，锁血后提示伙伴接力', () => {
  const { sim, b } = encounter('3-3');
  b.hp = b.maxHp * 0.66 + 5;
  const shot = hit(sim, 1, b.z);
  sim['hitEncounter'](b, shot, 1, b.z + 1);
  sim['hitEncounter'](b, shot, 1, b.z + 1);
  const { snapshot, events } = sim.step(0);
  expect(snapshot.boss?.bossPhaseLocked).toBe(true);
  expect(getBossHudDirective(snapshot.boss!)).toBe('秩序护盾锁定 · 等待伙伴接力破环');
  expect(events.filter((e) => e.type === 'hit_enemy')).toMatchObject([
    { damage: 5 }, { damage: 0, shielded: true },
  ]);
  b.p1Attacks = 4;
  b.attackTimer = 1;
  sim.step(dt);
  expect(sim.getSnapshot().boss).toMatchObject({ phase: 2, bossPhaseLocked: false });
});

describe('VOLT 的破路、引球和落雷窗口', () => {
  it.each([0, 1] as const)('二阶段暴露车道 %i 对应的涡轮已毁时，引导攻击存活一侧', lane => {
    const { b } = encounter('2-3');
    b.phase = 2;
    b.voltWindow = 'exposed';
    b.exposedLane = lane;
    const side = lane === 0 ? '左' : '右';
    expect(getBossHudDirective(b)).toContain(`切${side}道反击`);
    b.capLeftBroken = lane === 0;
    b.capRightBroken = lane === 1;
    expect(getBossHudDirective(b)).not.toContain(`切${side}道`);
    expect(getBossHudDirective(b)).toContain(lane === 0 ? '诱破右涡轮' : '诱破左涡轮');
    b.capLeftBroken = b.capRightBroken = true;
    b.stunTimer = 3;
    expect(getBossHudDirective(b)).toContain('集火核心');
  });

  it('安全侧断路后允许同侧命中，涡轮拒绝边缘和未暴露侧的射击', () => {
    const { sim, b, arena } = encounter('2-3');
    stepVolt(b, arena, dt, -1.6, 10, 1);
    const breaker = sim['props'].find((p) => p.kind === 'breaker_switch')!;
    expect(b.energizedLane).not.toBe(breaker.lane);
    const p = hit(sim, breaker.x, b.z);
    sim['playerX'] = breaker.x;
    sim['hitEncounter'](b, p, p.x, b.z + 1);
    expect(b.hp).toBe(b.maxHp);
    arena.cut(breaker, b, 'act2');
    sim['hitEncounter'](b, p, p.x, b.z + 1);
    expect(b.hp).toBeLessThan(b.maxHp);
    b.phase = 2;
    b.exposedLane = 0;
    b.podLeftX = -1.4;
    b.podLeftZ = b.z;
    for (const x of [-2, 1.4, -1.4]) {
      const shot = hit(sim, x, b.z);
      expect(hitTurbine(b, shot, x, b.z + 1, 10, arena)).toBe(x === -1.4);
    }
  });

  it.each([false, true])('锁定前反复跨道 %s，区分稳位接地和双道封锁', (sliding) => {
    const { b, arena } = encounter('2-3');
    b.phase = 2;
    for (let i = 0; i < 200 && !arena.balls[0]?.locked; i++)
      stepVolt(b, arena, dt, sliding && i % 30 < 15 ? 1.6 : -1.6, 10, 1);
    expect(b.voltWindow).toBe(sliding ? 'split' : 'exposed');
    expect(arena.balls).toHaveLength(sliding ? 2 : 1);
    expect(b.exposedLane).toBe(sliding ? undefined : 1);
  });

  it('落雷后跨回原车道仍受余波伤害，同一雷区只结算一次', () => {
    const { sim, arena, b } = encounter('2-3');
    b.phase = 3;
    stepVolt(b, arena, dt, -1.6, 10, 1);
    for (let i = 0; i < 60; i++) stepVolt(b, arena, dt, 1.6, 10, 1);
    expect(b).toMatchObject({ voltWindow: 'exposed', exposedLane: 1 });
    expect(sim.getDamageRecords()).toHaveLength(0);
    for (let i = 0; i < 2; i++) stepVolt(b, arena, dt, -1.6, 10, 1);
    expect(sim.getDamageRecords()).toHaveLength(1);
    expect(sim.getDamageRecords()[0]!.sourceRole).toBe('boss_storm_strike');
  });

  it('H-01：固定节拍、满幅往返与中线晃动等盲滑永不自动拉下 3-3 实体总闸', () => {
    const patterns = [
      (t: number) => [1.4, 0, -1.4, 0][Math.floor(t / 90) % 4]!,
      (t: number) => (Math.floor(t / 45) % 2 === 0 ? 1.6 : -1.6),
      (t: number) => Math.sin(t * 0.12) * 0.4,
      (t: number) => (t % 120 < 60 ? 1.5 : 0),
    ];
    for (const pattern of patterns) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 20260701));
      sim.jumpToBossPhase3(20260701);
      for (let t = 0; t < 60 * 15; t++) {
        sim.setTargetX(pattern(t));
        const res = sim.step(dt);
        expect(res.snapshot.status).toBe('playing');
        expect(res.snapshot.boss?.masterSwitch?.pulled).toBe(false);
      }
    }
  });

  it('M-04 & M-05 & P1-08 & P2-01：重复提取模块提供独立 12s +18% 增伤且不受滑步覆写，99 兵拆解如实报告增量', () => {
    const sim = isolated('2-2');
    open(sim, 'arc_coil');
    sim.selectWeaponCrateOption('extract_module');
    const firstEvents = sim.step(0).events;
    expect(firstEvents).toContainEqual(
      expect.objectContaining({
        type: 'crate_resolved',
        choice: 'extract_module',
        weaponId: 'arc_coil',
        moduleId: 'arc_chain_mod',
        moduleOverclocked: false,
      }),
    );

    // 无摇滚卡带遗物时重复提取模块，应实际提高基础倍率 1.18x 且不依赖 rockBoostTimer
    const beforeDup = sim.getSnapshot();
    const multBefore = (sim as unknown as { getRockDamageMultiplier: () => number }).getRockDamageMultiplier();
    open(sim, 'arc_coil');
    sim.selectWeaponCrateOption('extract_module');
    const dupRes = sim.step(0);
    expect(dupRes.events).toContainEqual(
      expect.objectContaining({
        type: 'crate_resolved',
        choice: 'extract_module',
        moduleId: 'arc_chain_mod',
        moduleOverclocked: true,
        overclockExtended: true,
      }),
    );
    expect(dupRes.snapshot.overclockTimer).toBeGreaterThanOrEqual(12);
    expect(dupRes.snapshot.moduleBoostTimer).toBeGreaterThanOrEqual(12);
    expect(dupRes.snapshot.rockBoostTimer).toBe(0);
    expect(dupRes.snapshot.aegisCharges).toBe(beforeDup.aegisCharges + 1);
    const multAfter = (sim as unknown as { getRockDamageMultiplier: () => number }).getRockDamageMultiplier();
    expect(multAfter / multBefore).toBeCloseTo(1.18, 2);

    // 即使携带摇滚卡带 Lv.1 并跨道滑步，也不会缩短独立 12s 的 moduleBoostTimer
    sim.debugGrantRelic('rock_tape');
    (sim as unknown as { triggerArcDash: (from: number, to: number) => void }).triggerArcDash(0, 1);
    expect(sim.getSnapshot().rockBoostTimer).toBeCloseTo(1.4, 2);
    expect(sim.getSnapshot().moduleBoostTimer).toBeGreaterThanOrEqual(11.9);
    const multStacked = (sim as unknown as { getRockDamageMultiplier: () => number }).getRockDamageMultiplier();
    expect(multStacked / multBefore).toBeCloseTo(1.28 * 1.18, 2);

    // 99 兵且已有 12s 超频时拆解，事件如实报告 troopsAdded=0、overclockExtended=false（P2-01）
    sim.debugSetTroops(99);
    open(sim, 'arc_coil');
    sim.selectWeaponCrateOption('salvage');
    expect(sim.step(0).events).toContainEqual(
      expect.objectContaining({
        type: 'crate_resolved',
        choice: 'salvage',
        troopsAdded: 0,
        overclockExtended: false,
      }),
    );

    open(sim, 'arc_coil');
    sim.selectWeaponCrateOption('equip');
    expect(sim.step(0).events).toContainEqual(
      expect.objectContaining({ type: 'crate_resolved', choice: 'equip', weaponId: 'arc_coil', weaponChanged: true }),
    );
    open(sim, 'arc_coil');
    sim.selectWeaponCrateOption('equip');
    const sameRes = sim.step(0);
    expect(sameRes.events).toContainEqual(
      expect.objectContaining({ type: 'crate_resolved', choice: 'equip', weaponId: 'arc_coil', weaponChanged: false }),
    );
    expect(sameRes.snapshot.overclockTimer).toBeGreaterThanOrEqual(20);
  });

  it('P1-01 & P1-02：归中拉至 72% 后先右移再按拉闸在 6~120Hz 全部拒绝，暂停与松手清空未执行进度', () => {
    for (const hz of [6, 20, 30, 60, 90, 120]) {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 20260711));
      sim.jumpToBossPhase3(20260711);
      sim.setTargetX(1.65);
      for (let i = 0; i < 30; i++) sim.step(dt);
      sim.setTargetX(0);
      for (let i = 0; i < 30; i++) sim.step(dt);
      expect(sim.getSnapshot().boss?.masterSwitch?.alignedAtCenter).toBe(true);
      const base = sim.getExactInputClockSec();
      sim.scheduleMasterSwitchStep(0.36, base + 0.01);
      sim.scheduleMasterSwitchStep(0.36, base + 0.03);
      sim.scheduleTargetX(1.65, base + 0.05);
      sim.scheduleMasterSwitchStep(0.36, base + 0.159);
      const frameDt = 1 / hz;
      for (let t = 0; t < 0.4; t += frameDt) sim.step(frameDt);
      expect(sim.getSnapshot().boss?.masterSwitch?.pulled, `hz=${hz}`).toBe(false);
    }

    // 暂停必须重置未完成拉闸进度；松手必须撤销未执行的未来提交
    const pauseSim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 20260712));
    pauseSim.jumpToBossPhase3(20260712);
    pauseSim.setTargetX(1.65);
    for (let i = 0; i < 30; i++) pauseSim.step(dt);
    pauseSim.setTargetX(0);
    for (let i = 0; i < 30; i++) pauseSim.step(dt);
    const t0 = pauseSim.getExactInputClockSec();
    pauseSim.scheduleMasterSwitchStep(0.36, t0 + 0.01);
    pauseSim.step(0.05);
    expect(pauseSim.getSnapshot().boss?.masterSwitch?.pullProgress).toBeCloseTo(0.36, 2);
    pauseSim.togglePause();
    pauseSim.togglePause();
    expect(pauseSim.getSnapshot().boss?.masterSwitch?.pullProgress).toBe(0);

    const t1 = pauseSim.getExactInputClockSec();
    pauseSim.scheduleMasterSwitchPull(1, true, t1 + 0.05);
    pauseSim.releaseMasterSwitchPull();
    pauseSim.step(0.1);
    expect(pauseSim.getSnapshot().boss?.masterSwitch?.pulled).toBe(false);
  });

  it('L-01：OMNI 阶段锁 0 伤害命中不触发受击红闪', () => {
    const { sim, b } = encounter('3-3');
    b.hp = b.maxHp * 0.66;
    b.hitFlash = 0;
    const shot = hit(sim, 1, b.z, 120);
    sim['hitEncounter'](b, shot, 1, b.z + 1);
    expect(b.hitFlash).toBe(0);
    const evs = sim.step(0).events;
    expect(evs).toContainEqual(expect.objectContaining({ type: 'hit_enemy', damage: 0, shielded: true }));
  });

  it('P1-R2-01：同一逻辑步内拉闸与横移严格按时间戳子步交错，先后顺序产生确定性差异', () => {
    const setupAligned72 = (seed: number) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', seed));
      sim.jumpToBossPhase3(seed);
      sim.setTargetX(1.65);
      for (let i = 0; i < 30; i++) sim.step(dt);
      sim.setTargetX(0.3);
      for (let i = 0; i < 30; i++) sim.step(dt);
      const t0 = sim.getExactInputClockSec();
      sim.scheduleMasterSwitchStep(0.36, t0 + 0.005);
      sim.scheduleMasterSwitchStep(0.36, t0 + 0.025);
      sim.step(0.05);
      expect(sim.getSnapshot().boss?.masterSwitch?.alignedAtCenter).toBe(true);
      expect(sim.getSnapshot().boss?.masterSwitch?.pullProgress).toBeCloseTo(0.72, 2);
      return sim;
    };

    // 顺序 A：+1ms 拉闸提交，+14ms 右移 -> +1ms 尚未移出中线，提交成功
    const simA = setupAligned72(20260721);
    const tA = simA.getExactInputClockSec();
    simA.scheduleMasterSwitchStep(0.36, tA + 0.001);
    simA.scheduleTargetX(2.0, tA + 0.014);
    simA.step(dt);
    expect(simA.getSnapshot().boss?.masterSwitch?.pulled).toBe(true);

    // 顺序 B：+1ms 右移，+14ms 拉闸 -> 13ms 内已移出中线（>0.72m），提交被拒绝
    const simB = setupAligned72(20260721);
    const tB = simB.getExactInputClockSec();
    simB.scheduleTargetX(2.0, tB + 0.001);
    simB.scheduleMasterSwitchStep(0.36, tB + 0.014);
    simB.step(dt);
    expect(simB.getSnapshot().boss?.masterSwitch?.pulled).toBe(false);
  });

  it('P2-R2-01：机械怀表暴击期间与重复组件独立增伤（+18%）正常乘算叠加（2.36x）', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('1-1', 'engineers', 20260722));
    (sim as unknown as { relicLevels: Record<string, number>; criticalTimer: number; moduleBoostTimer: number }).relicLevels.analog_watch = 1;
    (sim as unknown as { criticalTimer: number; moduleBoostTimer: number }).criticalTimer = 0.6;
    (sim as unknown as { moduleBoostTimer: number }).moduleBoostTimer = 0;
    const critOnly = (sim as unknown as { getRockDamageMultiplier: () => number }).getRockDamageMultiplier();
    expect(critOnly).toBeCloseTo(2.0, 4);

    (sim as unknown as { moduleBoostTimer: number }).moduleBoostTimer = 12;
    const critWithModule = (sim as unknown as { getRockDamageMultiplier: () => number }).getRockDamageMultiplier();
    expect(critWithModule).toBeCloseTo(2.36, 4);
  });
});
