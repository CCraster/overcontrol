import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { M1BossState, M1Enemy, M1Gate } from '../../engine/m1Prototype';
import { AudioEngine } from '../../audio/AudioEngine';
import { loadHd2dSpritePack } from '../v2Hd2d';
import { createV2Materials } from '../v2Models';
import {
  createDynamicGatePool,
  createDynamicSpiderPool,
  createSpecialEnemyPool,
} from '../v2PlayableAssets';
import { EnemyHitMotion, V2PlayableFxSystem } from '../v2PlayableFx';
import { createAdaptiveShieldMaterial } from '../v2Shaders';

function stubCanvasForMaterials(): void {
  const ctx = new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
          return () => ({ addColorStop: () => {} });
        }
        return () => {};
      },
    },
  );
  vi.stubGlobal('document', {
    createElement: () => ({ width: 64, height: 64, getContext: () => ctx }),
  });
}

function makeEnemy(id: number, overrides: Partial<M1Enemy> = {}): M1Enemy {
  return {
    id,
    kind: 'drone',
    role: 'drone',
    x: -1.4,
    z: -10,
    radius: 0.72,
    hp: 100,
    maxHp: 100,
    speed: 6,
    troopDamage: 1,
    scale: 1,
    shieldActive: false,
    shieldHp: 0,
    shieldMaxHp: 0,
    shieldLane: 1,
    shieldVisualYaw: 0,
    shieldTrackTimer: 0,
    sniperLockProgress: 0,
    sniperTargetLane: null,
    craneDropTimer: 0,
    craneDropped: false,
    healTargetId: null,
    healTargetX: 0,
    healTargetZ: 0,
    chargeTimer: 0,
    charging: false,
    truckState: 'approach',
    truckTargetLane: 0,
    truckLockProgress: 0,
    hitFlash: 0,
    dead: false,
    ...overrides,
  };
}

function makeBoss(hp: number, maxHp: number, bossKind: M1BossState['bossKind'] = 'volt02'): M1BossState {
  return {
    encounterId: bossKind === 'volt02' ? 'boss_volt02' : 'boss_route01',
    bossInstanceId: 7001,
    isActBoss: true,
    bossKind,
    tacticRevision: 1,
    active: true,
    x: 0,
    z: -12,
    hp,
    maxHp,
    phase: 1,
    entryProgress: 1,
    phaseTimer: 0,
    phaseProgress: 0,
    shieldActive: false,
    shieldLane: 0,
    shieldX: 0,
    shieldTargetX: 0,
    capLeftHp: 100,
    capLeftMaxHp: 100,
    capRightHp: 100,
    capRightMaxHp: 100,
    capLeftHitFlash: 0,
    capRightHitFlash: 0,
    attackTimer: 1,
    stunTimer: 0,
    hitFlash: 0,
    armorDetached: false,
    railTelegraphLane: null,
    railTelegraphProgress: 0,
    railBeamFlash: 0,
    liberationBlend: 0,
    phaseTransitionFlash: 0,
  } as unknown as M1BossState;
}

describe('Phase 1 精修：真实 3D 护甲脱落、无气泡门反冲、击杀击飞解体与音频 Hitmarker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('打门仅在数值跳格时掉薄玻璃片且零地面气泡，机制怪/Boss 真拆甲才触发克制落地暗灰并随跑道滚退', () => {
    stubCanvasForMaterials();
    const mats = createV2Materials();
    const tex = new THREE.Texture();
    const fx = new V2PlayableFxSystem(mats, tex, tex, tex);
    const cam = new THREE.Vector3(0, 6.5, 15.2);

    const directInstanced = fx.group.children.filter((c) => c instanceof THREE.InstancedMesh);
    expect(directInstanced).toHaveLength(18);

    // 1) 打门：同数值重复受击不刷碎片，跳格才掉 2 片玻璃且落地零气泡
    const redShardsMesh = (fx as unknown as { redShardsMesh: THREE.InstancedMesh }).redShardsMesh;
    const puffsMesh = (fx as unknown as { puffsMesh: THREE.InstancedMesh }).puffsMesh;
    fx.consumeEvents([{ type: 'gate_hit', x: -1.76, z: -12, value: -5, isRed: true }]);
    fx.update(1 / 60, [], cam, false, 0.2);
    expect(redShardsMesh.count).toBe(0);

    fx.consumeEvents([{ type: 'gate_hit', x: -1.76, z: -12, value: -4, isRed: true }]);
    fx.update(1 / 60, [], cam, false, 0.2);
    expect(redShardsMesh.count).toBe(2);
    for (let step = 0; step < 30; step += 1) {
      fx.update(1 / 30, [], cam, false, 0.2);
    }
    expect(puffsMesh.count).toBe(0);

    // 2) 机制怪 66%/33% 血量真拆甲 + Boss 80% 掉大重甲，落地激起克制暗灰（全局 <=6）且落地后随 scrollDelta 滚退
    const sniper = makeEnemy(11, { role: 'sniper_drone', hp: 200, maxHp: 200 });
    const boss = makeBoss(1000, 1000, 'volt02');
    fx.setSceneAct('act2');
    expect(fx.syncDamageSnapshots([sniper], boss)).toBe(0);

    sniper.hp = 120; // < 66% 掉左翼护甲
    boss.hp = 780; // < 80% 掉第一块重甲
    expect(fx.syncDamageSnapshots([sniper], boss)).toBe(2);

    let totalLandings = 0;
    let peakPuffs = 0;
    const whiteShards = (fx as unknown as { whiteShards: Array<{ active: boolean; settled: boolean; pos: THREE.Vector3 }> })
      .whiteShards;
    let settled: { active: boolean; settled: boolean; pos: THREE.Vector3 } | undefined;
    for (let step = 0; step < 60; step += 1) {
      fx.update(1 / 30, [], cam, false, 0.4);
      totalLandings += fx.drainDebrisLandings().length;
      peakPuffs = Math.max(peakPuffs, puffsMesh.count);
      settled = whiteShards.find((s) => s.active && s.settled);
      if (settled && totalLandings > 0 && peakPuffs > 0) break;
    }
    expect(totalLandings).toBeGreaterThan(0);
    expect(peakPuffs).toBeGreaterThan(0);
    expect(peakPuffs).toBeLessThanOrEqual(6);
    expect(settled).toBeDefined();
    const zBefore = settled!.pos.z;
    fx.update(1 / 60, [], cam, false, 0.5);
    expect(settled!.pos.z).toBeCloseTo(zBefore + 0.5, 4);

    fx.dispose();
    tex.dispose();
    mats.dispose();
  });

  it('机制怪血量跌破 66%/33% 时身上的 3D ServiceArmor 部件真实减少，且受伤后浮现延迟白血条', () => {
    stubCanvasForMaterials();
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture());
    const mats = createV2Materials();
    const hd = loadHd2dSpritePack(4, 'act1');
    const pool = createSpecialEnemyPool(mats, hd);
    const armorMesh = pool.group.getObjectByName('ServiceArmor') as THREE.InstancedMesh;
    const hpBarMesh = pool.group.getObjectByName('EnemyHpBars') as THREE.InstancedMesh;

    const sniper = makeEnemy(31, { role: 'sniper_drone', hp: 300, maxHp: 300, z: -12 });
    pool.sync([sniper], 1.0);
    const fullArmorParts = armorMesh.count;
    expect(fullArmorParts).toBeGreaterThanOrEqual(6);
    expect(hpBarMesh.count).toBe(0); // 满血不显示血条

    // 血量降至 55%：左翼护甲真实从机身上消失，且头顶浮现血条 + 白色延迟残影
    sniper.hp = 165;
    pool.sync([sniper], 1.05);
    const oneArmorLostParts = armorMesh.count;
    expect(oneArmorLostParts).toBeLessThan(fullArmorParts);
    expect(hpBarMesh.count).toBeGreaterThanOrEqual(3);

    // 血量降至 25%：右翼护甲也真实从机身上消失
    sniper.hp = 75;
    pool.sync([sniper], 1.1);
    expect(armorMesh.count).toBeLessThan(oneArmorLostParts);

    pool.dispose();
    hd.dispose();
    mats.dispose();
  });

  it('普通小怪击杀后保持约 0.25s 击飞翻滚解体姿态，门受击触发底轴后仰弹簧与跳字放大', () => {
    stubCanvasForMaterials();
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture());
    const mats = createV2Materials();
    const hd = loadHd2dSpritePack(4, 'act1');
    const shieldMat = createAdaptiveShieldMaterial();

    // 1) 小怪死亡击飞：被击杀后下一帧仍可见且不计入活体统计，0.35s 后自然收口
    const spiderPool = createDynamicSpiderPool(mats, shieldMat, hd, 12);
    const liveDrone = makeEnemy(90, { role: 'drone', hp: 50, maxHp: 50, z: -12 });
    const anchorDrone = makeEnemy(91, { role: 'drone', hp: 50, maxHp: 50, z: -14 });
    spiderPool.sync([liveDrone, anchorDrone], 1.0);
    expect(spiderPool.getPoolStats().logical).toBe(2);

    liveDrone.dead = true;
    spiderPool.sync([liveDrone, anchorDrone], 1.04);
    expect(spiderPool.getPoolStats().logical).toBe(1);
    // 活体 1 + 死亡击飞残影 1 => 两个实例仍处于可见渲染态
    const spiderInst = spiderPool.group.children.find(
      (o) => o instanceof THREE.InstancedMesh && (o as THREE.InstancedMesh).count >= 2,
    );
    expect(spiderInst).toBeDefined();

    // 2) 门受击后仰弹簧 + 跳字弹性放大
    const gatePool = createDynamicGatePool(mats, null, 2);
    const gate: M1Gate = {
      id: 7,
      pairId: 1,
      lane: 0,
      x: -1.76,
      z: -14,
      width: 3.16,
      value: -5,
      initialValue: -5,
      kind: 'add',
      chargeAccum: 0,
      chargeStepHp: 30,
      flippedFromRed: false,
      overclocked: false,
      label: '-5',
      subLabel: '分流',
      consumed: false,
      hitFlash: 0,
    };
    gatePool.sync([gate], 1.0);
    gate.hitFlash = 0.9;
    gate.value = -4;
    gatePool.sync([gate], 1.02);
    const slotGroup = gatePool.group.children.find((c) => c instanceof THREE.Group && c.visible) as THREE.Group;
    expect(slotGroup.rotation.x).toBeLessThan(-0.02);
    const badgeMesh = slotGroup.children[1] as THREE.Mesh;
    expect(badgeMesh.scale.x).toBeGreaterThan(1.2);

    gatePool.dispose();
    spiderPool.dispose();
    shieldMat.dispose();
    hd.dispose();
    mats.dispose();
  });

  it('EnemyHitMotion 与 AudioEngine.playHitmarker/playDebrisClink 均满足预期与静音守卫', () => {
    const motion = new EnemyHitMotion();
    motion.hit(42, true);
    motion.advance(0.02);
    expect(motion.get(42)!.compression).toBeGreaterThan(0.2);
    motion.advance(0.06);
    expect(motion.get(42)!.lean).toBeGreaterThan(0.6);

    const audio = new AudioEngine({
      bgmVolume: 0,
      sfxVolume: 0,
      voiceVolume: 0,
      hapticsEnabled: false,
      ecoMode: false,
    });
    expect(() => audio.playHitmarker('armor_break')).not.toThrow();
    expect(() => audio.playDebrisClink(0, true)).not.toThrow();
    expect(audio.getDebugState().activeOscillatorCount).toBe(0);
    audio.dispose();
  });
});
