import { describe, expect, it } from 'vitest';
import { toCampaignCarryOverConfig } from '../../campaign/checkpoint';
import { createFreshCampaignProgression } from '../../campaign/progression';
import { createDefaultRunConfig, type StageId } from '../../content/campaign';
import {
  M1CoreSimulation,
  getBossHudDirective,
  type M1Enemy,
  type M1Projectile,
  type M1Prop,
} from '../m1Prototype';
import { offerPlaque, stepRings } from '../encounters/omni99';
import { evaluateActSpeciesHit, overloadNearbyCoilSentinels } from '../enemies/actEnemies';

interface SimInternal {
  enemies: M1Enemy[];
  props: M1Prop[];
  aegisCharges: number;
  grantRelic(prefix: string, x: number, z: number): void;
  ensureCoreTurretsOnline(minLifeSec: number): void;
  boss: ReturnType<M1CoreSimulation['getSnapshot']>['boss'];
  arena: Parameters<typeof offerPlaque>[2];
  spawnBeat(index: number): void;
  startEncounter(): void;
  playerX: number;
  targetX: number;
  fireCooldown: number;
  projectiles: M1Projectile[];
}

function asInternal(sim: M1CoreSimulation): SimInternal {
  return sim as unknown as SimInternal;
}

function makeProj(overrides: Partial<M1Projectile>): M1Projectile {
  return {
    id: 1,
    x: 0,
    y: 1.1,
    z: -12,
    vx: 0,
    vz: -38,
    damage: 100,
    kind: 'cyan',
    pierceLeft: 1,
    life: 1.5,
    weaponId: 'rivet_rifle',
    source: 'player',
    ...overrides,
  };
}

function makeEnemy(id: number, overrides: Partial<M1Enemy>): M1Enemy {
  return {
    id,
    kind: 'drone',
    role: 'drone',
    x: -1.5,
    z: -12,
    radius: 0.9,
    hp: 400,
    maxHp: 400,
    speed: 5,
    troopDamage: 1,
    scale: 1,
    shieldActive: false,
    shieldHp: 0,
    shieldMaxHp: 0,
    shieldLane: -1,
    shieldVisualYaw: 0,
    hitFlash: 0,
    dead: false,
    ...overrides,
  } as M1Enemy;
}

describe('M4 分幕敌人生态、专属机制与 OMNI 终局深化', () => {
  it.each<[StageId, string]>([
    ['1-1', 'spider_404'],
    ['1-2', 'freight_loader'],
    ['1-3', 'spider_404'],
    ['2-1', 'hydro_skimmer'],
    ['2-2', 'turbine_drone'],
    ['2-3', 'arc_striker'],
    ['3-1', 'mirage_wisp'],
    ['3-2', 'mirror_striker'],
    ['3-3', 'sanctuary_seraph'],
  ])('全 9 关逐关专属主战小怪验证：%s 刷出 %s，且二/三幕零第一幕遗留怪', (stageId, expectedSpecies) => {
    const sim = new M1CoreSimulation(createDefaultRunConfig(stageId, 'electricians', 202604));
    const f = asInternal(sim);
    const seenSpecies = new Set<string>();
    for (let i = 0; i < 6; i += 1) {
      f.spawnBeat(i);
      for (const e of f.enemies) {
        if (e.role === 'drone' || e.role === 'shieldbot') {
          seenSpecies.add(e.species ?? 'missing');
        }
      }
      f.enemies = [];
    }
    if (stageId === '3-3') {
      sim.jumpToDebugPhase('encounter_p1');
      for (let t = 0; t < 240; t += 1) {
        sim.step(1 / 60);
        for (const e of f.enemies) {
          if (e.role === 'drone' || e.role === 'shieldbot') {
            seenSpecies.add(e.species ?? 'missing');
          }
        }
      }
    }
    expect(seenSpecies.has(expectedSpecies)).toBe(true);
    if (!stageId.startsWith('1-')) {
      expect(seenSpecies.has('spider_404')).toBe(false);
      expect(seenSpecies.has('shieldbot_403')).toBe(false);
    }
  });

  it('保温箱升到三层护盾后，满槽遗物仅转化一次补员并保留额外护盾', () => {
    const progress = createFreshCampaignProgression({
      campaignId: 'thermal', squadId: 'engineers', stageSeed: 101101, workshopLevels: { ws_aegis_plate: 2 },
    });
    const sim = new M1CoreSimulation({
      ...createDefaultRunConfig('1-1'), campaignProgression: toCampaignCarryOverConfig(progress),
    });
    sim.grantSpecificRelic('thermal_box');
    const before = sim.getSnapshot();
    expect(before.aegisCharges).toBe(3);
    asInternal(sim).grantRelic('缴获', 0, -2);
    sim.grantSpecificRelic('thermal_box');
    expect(sim.getSnapshot()).toMatchObject({ aegisCharges: 3, troopCount: before.troopCount + 2, relicMaxConversions: 1 });
  });

  it.each([[0, 10], [2, 12]])('电容柱保险丝等级 %i 的 EMP 仅过载圆形半径 %i 米以内的重盾卫', (fuse, radius) => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('2-1'));
    const { arena, enemies, props } = asInternal(sim);
    arena.pylon(0, -15);
    const pylon = props.find(p => p.kind === 'surge_pylon')!;
    const edge = makeEnemy(201, {
      role: 'shieldbot', species: 'coil_sentinel', x: pylon.x, z: pylon.z + radius, shieldActive: true,
    });
    const outside = { ...edge, id: 202, x: pylon.x + 1 };
    enemies.push(edge, outside);
    arena.charge(pylon, 1, enemies, null, fuse);
    expect(edge.shieldActive).toBe(true);
    arena.charge(pylon, pylon.maxHp, enemies, null, fuse);
    expect(edge).toMatchObject({ shieldActive: false, speciesOverloadTimer: 2.8, stunTimer: 2 });
    expect(outside.shieldActive).toBe(true);
    expect(outside.speciesOverloadTimer ?? 0).toBe(0);
  });

  it('圣殿续期两座已有炮台同步更新最大寿命，护盾矩阵仅补至一层', () => {
    const progress = createFreshCampaignProgression({
      campaignId: 'bastion', squadId: 'engineers', stageId: '3-3', stageSeed: 303001,
    });
    progress.coreBuild = 'missile_turrets';
    progress.synergyBuild = 'aegis_overdrive';
    const sim = new M1CoreSimulation({
      ...createDefaultRunConfig('3-3'), campaignProgression: toCampaignCarryOverConfig(progress),
    });
    const before = sim.getSnapshot().turrets.map(t => t.id);
    expect(before).toHaveLength(2);
    const state = asInternal(sim);
    state.aegisCharges = 0;
    state.ensureCoreTurretsOnline(42);
    const after = sim.getSnapshot();
    expect(after.turrets.map(t => t.id)).toEqual(before);
    for (const turret of after.turrets) {
      expect(turret.life).toBe(44);
      expect(turret.maxLife).toBe(turret.life);
    }
    expect(after.aegisCharges).toBe(1);
    state.aegisCharges = 2;
    state.ensureCoreTurretsOnline(48);
    expect(sim.getSnapshot().aegisCharges).toBe(2);
  });

  it('第二幕涡轮绝缘重盾卫受电弧武器或断路器过载破盾并触发导电增伤', () => {
    const sentinel = makeEnemy(101, {
      role: 'shieldbot',
      species: 'coil_sentinel',
      shieldActive: true,
    });

    const normalHit = evaluateActSpeciesHit(sentinel, makeProj({ weaponId: 'rivet_rifle' }), -1.5, false);
    expect(normalHit.multiplier).toBe(1);
    expect(sentinel.shieldActive).toBe(true);

    const arcHit = evaluateActSpeciesHit(sentinel, makeProj({ weaponId: 'arc_coil' }), -1.5, false);
    expect(sentinel.shieldActive).toBe(false);
    expect(arcHit.shatteredEffect).toBe('coil_overload');
    expect(arcHit.multiplier).toBeGreaterThan(1.3);

    // 断路器引爆附近涡轮绝缘重盾卫同步过载破盾
    const sentinel2: M1Enemy = { ...sentinel, id: 102, shieldActive: true, speciesOverloadTimer: 0, z: -15 };
    const overloaded = overloadNearbyCoilSentinels([sentinel2], -14, 14);
    expect(overloaded).toBe(1);
    expect(sentinel2.shieldActive).toBe(false);
    expect(sentinel2.speciesOverloadTimer).toBeGreaterThan(0);
  });

  it('第三幕纯白秩序浮游刃进入相移隐态时减伤，声波炮/新月刃可一击破相并暴击硬直', () => {
    const wisp = makeEnemy(201, {
      role: 'drone',
      species: 'mirage_wisp',
      x: 1.5,
      z: -14,
      hp: 200,
      maxHp: 200,
      phaseCloakActive: true,
    });

    const normalHit = evaluateActSpeciesHit(wisp, makeProj({ weaponId: 'rivet_rifle' }), 1.5, false);
    expect(normalHit.multiplier).toBeLessThan(0.8);
    expect(wisp.phaseCloakActive).toBe(true);

    const sonicHit = evaluateActSpeciesHit(wisp, makeProj({ weaponId: 'sonic_cannon' }), 1.5, false);
    expect(wisp.phaseCloakActive).toBe(false);
    expect(sonicHit.shatteredEffect).toBe('mirage_shatter');
    expect(sonicHit.multiplier).toBeGreaterThan(1.3);
    expect(wisp.stunTimer).toBeGreaterThan(0);
  });

  it.each(['player', 'turret'] as const)('秩序盾卫对 %s 按弹道来源与实时盾面判定 2.25 倍单源侧击（不叠乘）', (source) => {
    const aegis = makeEnemy(301, {
      role: 'shieldbot', species: 'order_aegis', hp: 500, maxHp: 500, shieldActive: true,
      shieldLane: 1, shieldVisualYaw: -0.34,
    });
    const front = makeProj({ source, originX: -1.5, x: 1.6 });
    const flank = makeProj({ source, originX: 1.6, x: -1.5 });
    expect(evaluateActSpeciesHit(aegis, front, 1.6, false).multiplier).toBe(1);
    expect(evaluateActSpeciesHit(aegis, flank, -1.5, false)).toEqual({
      multiplier: 2.25,
      shatteredEffect: 'order_flank',
      replacesFlankMult: true,
    });
    aegis.shieldVisualYaw = 0.34;
    expect(evaluateActSpeciesHit(aegis, flank, -1.5, false).multiplier).toBe(1);
  });

  it('3-3 OMNI 四重数据环旋转暴露脆弱节点，追踪 weakNodeX 伤害显著高于盲射护甲侧', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 303001));
    const f = asInternal(sim);
    sim.jumpToDebugPhase('omni_rings');
    const b = f.boss!;
    f.fireCooldown = 999;
    expect(b.dataRings).toHaveLength(4);

    // 推进 0.85s 让 0 号环旋转到明显偏离中心的角度
    stepRings(b, 0, 0.85, f.arena, 1);
    const ring0 = b.dataRings![0]!;
    const weakX = ring0.weakNodeX!;
    expect(Math.abs(weakX)).toBeGreaterThan(0.45);

    const hpBeforeAligned = ring0.hp;
    f.projectiles.push(makeProj({ id: 9002, x: weakX, z: b.z + 0.2, damage: 1000, firedTick: 2 }));
    sim.step(1 / 60);
    const alignedLoss = hpBeforeAligned - ring0.hp;

    const hpBeforeOff = ring0.hp;
    const offX = weakX > 0 ? -1.85 : 1.85;
    f.projectiles.push(makeProj({ id: 9003, x: offX, z: b.z + 0.2, damage: 1000, firedTick: 3 }));
    sim.step(1 / 60);
    const offAngleLoss = hpBeforeOff - ring0.hp;

    expect(alignedLoss).toBeGreaterThan(offAngleLoss * 1.35);
  });

  it('3-3 OMNI 假保送牌匾保留前 4.2 秒自主识别窗口，超时或点击 2 次假保送才明示封印方向', () => {
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 303002));
    const f = asInternal(sim);
    sim.jumpToDebugPhase('encounter_p2');
    const b = f.boss!;
    f.playerX = f.targetX = 0;

    // 初始 2 秒内：不剧透左右封印方向
    for (let i = 0; i < 120; i += 1) sim.step(1 / 60);
    expect(b.metaPlaque!.elapsedSec).toBeGreaterThan(1.5);
    expect(b.metaPlaque!.elapsedSec).toBeLessThan(3.5);
    expect(getBossHudDirective(b)).toBe('审视 OMNI 自动保送通告！');

    // 满 4.2 秒后自动展开明确引导
    for (let i = 0; i < 160; i += 1) sim.step(1 / 60);
    expect(b.metaPlaque!.elapsedSec).toBeGreaterThanOrEqual(4.2);
    expect(getBossHudDirective(b)).toContain('侧签字封印');

    // 若玩家前 1 秒连点两次假保送按钮，立刻提前展开引导
    offerPlaque(b, 0, f.arena);
    expect(getBossHudDirective(b)).toBe('审视 OMNI 自动保送通告！');
    sim.acceptFakePlaqueOffer();
    expect(getBossHudDirective(b)).toBe('审视 OMNI 自动保送通告！');
    sim.acceptFakePlaqueOffer();
    expect(getBossHudDirective(b)).toContain('侧签字封印');
  });
});


describe('战役首波与分幕盾卫', () => {
  it.each([
    ['1-1', 'spider_404'], ['1-2', 'freight_loader'],
    ['2-1', 'hydro_skimmer'], ['2-2', 'turbine_drone'], ['2-3', 'arc_striker'],
    ['3-1', 'mirage_wisp'], ['3-2', 'mirror_striker'], ['3-3', 'sanctuary_seraph'],
  ] as const)('%s 首排为 %s，狙击和维修留到后续波次', (id, species) => {
    const sim = new M1CoreSimulation(createDefaultRunConfig(id, 'engineers', 204001));
    sim.startRun();
    const { enemies, props, gates } = sim.getSnapshot();
    const front = enemies.filter(e => e.z >= -34 && e.z <= -24);
    expect(front.some(e => e.species === species)).toBe(true);
    expect(enemies.some(e => e.role === 'sniper_drone' || e.role === 'healer_bot')).toBe(false);
    if (id === '1-1') {
      expect(props).toHaveLength(0);
      expect(gates).toHaveLength(0);
    }
    if (id === '1-2') {
      expect(enemies.some(e => e.role === 'cargo_truck')).toBe(true);
      for (const beat of [5, 9]) {
        sim.jumpToDebugBeat(beat);
        expect(sim.getSnapshot().enemies.some(e => e.role === 'crane_builder')).toBe(true);
      }
    }
    if (id === '2-1') expect(props.some(p => p.kind === 'breaker_switch' && p.z >= -34)).toBe(true);
    if (id === '2-2') expect(front.some(e => e.role === 'patch_drone')).toBe(true);
    if (id === '2-3') expect(props.some(p => p.kind === 'surge_pylon' && p.z >= -34)).toBe(true);
    if (id === '3-1') expect(gates.some(g => g.revealState === 'disguised')).toBe(true);
    if (id === '3-2') expect(front.every(e => front.some(f => f.x === -e.x && f.z === e.z))).toBe(true);
    if (id === '3-3') expect(front.filter(e => e.species === 'order_aegis')).toHaveLength(2);
    if (id === '1-2' || id === '3-2' || id === '3-3') {
      for (const e of front) for (const f of front) {
        if (e !== f && Math.abs(e.x - f.x) < 1.9) expect(Math.abs(e.z - f.z)).toBeGreaterThanOrEqual(3);
      }
    }
    sim.jumpToDebugBeat(id === '1-1' ? 6 : 3);
    expect(sim.getSnapshot().enemies.some(e => e.role === 'sniper_drone')).toBe(true);
  });

  it.each([['2-2', '涡轮绝缘重盾卫'], ['3-3', '圣殿律法重盾卫']] as const)(
    '%s 盾卫击破提示使用本幕名称', (stage, name) => {
      const sim = new M1CoreSimulation(createDefaultRunConfig(stage, 'engineers', 204001));
      sim['spawnSpecialEnemy']('shieldbot', 0, -12);
      sim['killEnemy'](sim['enemies'].at(-1)!);
      expect(sim.getSnapshot().callouts.map(c => c.text)).toContain(name + '击破!');
    },
  );
});
