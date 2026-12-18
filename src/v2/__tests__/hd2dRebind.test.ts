import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultRunConfig, STAGES } from '../../content/campaign';
import type { SimEvent } from '../../engine/types';
import { M1CoreSimulation, LANE_X, PLAYER_Z, getLaneHazardBounds } from '../../engine/m1Prototype';
import { PlayableFirstScene } from '../PlayableFirstScene';
import { createV2ActEncountersRig, type V2MechanicsView } from '../v2ActEncountersRig';
import { loadHd2dSpritePack } from '../v2Hd2d';
import { V2PlayableFxSystem } from '../v2PlayableFx';
import { createStageCorridorRig } from '../v2BiomeCorridors';
import { createV2Materials } from '../v2Models';
import {
  createRoute01GantryBossRig, createHomeDioramaRig, createSpecialEnemyPool, createDynamicPropPools,
  createDynamicTurretPool, createDynamicEngineerSquadRig, createEngineerMechRig, createDynamicSpiderPool,
} from '../v2PlayableAssets';
import { createAdaptiveShieldMaterial, createBossRailTelegraphMaterial, createHazardBlastRingMaterial, createLaserWallMaterial } from '../v2Shaders';

function makeStubCanvas() {
  const ctx = {
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    strokeRect() {},
    fillText() {},
    strokeText() {},
    roundRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    closePath() {},
    fill() {},
    stroke() {},
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    quadraticCurveTo() {},
    clearRect() {},
    setLineDash() {},
    measureText: () => ({ width: 20 }),
    getImageData: () => ({ data: new Uint8ClampedArray(16) }),
    putImageData() {},
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    shadowColor: '',
    shadowBlur: 0,
  };
  return {
    width: 256,
    height: 256,
    getContext: () => ctx,
  };
}

describe('P1-11 & P1-04 HD-2D 跨幕冷启动重绑与电弧带几何尺标校验', () => {
  const loadedUrls: string[] = [];

  beforeEach(() => {
    loadedUrls.length = 0;
    vi.stubGlobal('document', {
      createElement: () => makeStubCanvas(),
    });
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((url: string) => {
      loadedUrls.push(url);
      const tex = new THREE.Texture();
      tex.name = url;
      return tex;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('左右盾机同时蓄力时，预警带和移动电环全程覆盖各自车道边界', () => {
    const hd = loadHd2dSpritePack(4, 'act2');
    hd.ensurePatrolLoaded();
    const mats = createV2Materials();
    const pool = createSpecialEnemyPool(mats, hd);
    const sim = new M1CoreSimulation(createDefaultRunConfig('2-2', 'engineers', 100001));
    const enemy = sim.getSnapshot().enemies[0]!;
    for (const progress of [0.02, 0.5, 0.999]) {
      pool.sync(
        ([0, 1] as const).map((lane) => ({
          ...enemy,
          id: lane + 1,
          role: 'capacitor_warden',
          x: LANE_X[lane],
          z: -12,
          wardenPulseProgress: progress,
        })),
        1,
      );
      const waves = pool.group.children.filter((o) => o.name === 'WardenTelegraph' && o.visible);
      expect(waves).toHaveLength(2);
      for (const lane of [0, 1] as const) {
        const { minX, maxX } = getLaneHazardBounds(lane);
        const wave = waves[lane]!;
        wave.updateWorldMatrix(true, true);
        for (const mesh of wave.children) {
          const box = new THREE.Box3().setFromObject(mesh);
          expect(box.min.x).toBeCloseTo(minX, 5);
          expect(box.max.x).toBeCloseTo(maxX, 5);
        }
        expect(new THREE.Box3().setFromObject(wave).max.z).toBeGreaterThanOrEqual(PLAYER_Z);
      }
    }
    pool.sync([], 2);
    expect(pool.group.children.some((o) => o.name === 'WardenTelegraph' && o.visible)).toBe(false);
    pool.dispose();
    mats.dispose();
    hd.dispose();
  });

  function visibleWarnings(group: THREE.Group) {
    const warnings: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
    group.traverseVisible(o => {
      if (o instanceof THREE.Mesh && o.material.name === 'TacticalWarning') warnings.push(o);
    });
    return warnings;
  }

  function expectLane(mesh: THREE.Mesh, lane: 0 | 1) {
    mesh.updateWorldMatrix(true, true);
    const bounds = getLaneHazardBounds(lane);
    const box = new THREE.Box3().setFromObject(mesh);
    expect(box.min.x).toBeCloseTo(bounds.minX, 5);
    expect(box.max.x).toBeCloseTo(bounds.maxX, 5);
  }

  it('狙击、审计与货车同时锁道时，各自按命中时间收紧，互不覆盖着色器参数', () => {
    const hd = loadHd2dSpritePack(4, 'act3');
    hd.ensureCombatBaseLoaded();
    hd.ensurePatrolLoaded();
    const mats = createV2Materials();
    const pool = createSpecialEnemyPool(mats, hd);
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-2', 'engineers', 100001));
    const enemy = sim.getSnapshot().enemies[0]!;
    pool.sync([
      { ...enemy, id: 1, role: 'sniper_drone', z: -10, sniperTargetLane: 0, sniperLockProgress: 0.95 },
      { ...enemy, id: 2, role: 'audit_turret_drone', z: -14, auditTargetLane: 1, auditLockProgress: 0.5 },
      { ...enemy, id: 3, role: 'cargo_truck', z: -2, truckTargetLane: 0, truckLockProgress: 1, charging: true },
    ], 1);
    const warnings = visibleWarnings(pool.group).sort((a, b) =>
      a.material.uniforms.uPattern.value - b.material.uniforms.uPattern.value);
    expect(warnings).toHaveLength(3);
    const times = [0.05 * 1.32, 0.5 * 1.35, (PLAYER_Z - 0.55 + 2) / (12.6 + 22.5)];
    warnings.forEach((warning, i) => {
      expectLane(warning, i === 1 ? 1 : 0);
      expect(warning.material.uniforms.uRemaining.value).toBeCloseTo(times[i], 5);
    });
    pool.sync([], 2);
    expect(visibleWarnings(pool.group)).toHaveLength(0);
    pool.dispose();
    mats.dispose();
    hd.dispose();
  });

  it('精英与 OMNI 锁道共用真实边界，破环后弱点换轨，总闸在解放时保持下压', () => {
    const hd = loadHd2dSpritePack(4, 'act3');
    hd.ensureEncounterLoaded('elite_3_2_mirror_engineers');
    const mats = createV2Materials();
    const shield = createAdaptiveShieldMaterial();
    const rig = createV2ActEncountersRig(mats, shield, hd);
    const eliteSim = new M1CoreSimulation(createDefaultRunConfig('3-2', 'engineers', 100001));
    eliteSim.jumpToDebugPhase('encounter_p2');
    const elite = eliteSim.getSnapshot().boss!;
    rig.syncEncounter({ ...elite, eliteState: { ...elite.eliteState!, lockedLane: 0, telegraphProgress: 0.9 } }, 0, 1.14);
    const band = visibleWarnings(rig.group)[0]!;
    expectLane(band, 0);
    expect(band.material.uniforms.uRemaining.value).toBeCloseTo(0.092 * 1.14);

    hd.ensureEncounterLoaded('boss_omni99');
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 100001));
    sim.jumpToDebugPhase('omni_rings');
    const boss = sim.getSnapshot().boss!;
    const latch = rig.group.getObjectByName('OmniWeakLatch')!;
    for (let active = 0; active < 4; ++active) {
      const dataRings = boss.dataRings!.map((r, i) => ({ ...r, broken: i < active }));
      rig.syncEncounter({ ...boss, dataRings, railTelegraphLane: 1, railTelegraphProgress: 0.92 }, active + 1);
      const ring = rig.group.getObjectByName('OmniRing' + active)!;
      expect(ring.visible).toBe(true);
      expect(ring.rotation.z).toBeCloseTo(dataRings[active].angle);
      expect(latch.position.x).toBeCloseTo(dataRings[active].weakNodeX);
      expect(latch.rotation.z).toBeCloseTo(dataRings[active].angle);
      expectLane(band, 1);
      expect(band.material.uniforms.uRemaining.value).toBeCloseTo(0.096, 5);
    }
    sim.jumpToBossPhase3();
    const finale = sim.getSnapshot().boss!;
    const sw = finale.masterSwitch!;
    const lever = rig.group.getObjectByName('ManualLever')!;
    rig.syncEncounter(finale, 5);
    expect(latch.visible).toBe(false);
    expect(band.visible).toBe(false);
    expect(lever.rotation.x).toBeCloseTo(0.32);
    rig.syncEncounter({ ...finale, masterSwitch: { ...sw, phase: 'pulling', pullProgress: 0.5 } }, 5.2);
    expect(lever.rotation.x).toBeCloseTo(1.23);
    rig.syncEncounter({
      ...finale, active: false, phase: 'liberating', liberationBlend: 0.2,
      masterSwitch: { ...sw, active: false, phase: 'pulled', pulled: true },
    }, 5.9);
    expect(lever.parent!.visible).toBe(true);
    expect(lever.rotation.x).toBeCloseTo(2.14);
    rig.syncEncounter(null, 6);
    expect(lever.parent!.visible).toBe(false);
    rig.dispose();
    shield.dispose();
    mats.dispose();
    hd.dispose();
  });

  it.each(['engineers', 'couriers', 'electricians'] as const)('%s 首页与实战共用漂移尘烟，静止后清空并单次释放', squad => {
    const hd = loadHd2dSpritePack(4, 'act1');
    const mats = createV2Materials();
    const rig = createDynamicEngineerSquadRig(mats, hd);
    const trail = rig.group.getObjectByName('SquadTrail') as THREE.InstancedMesh;
    const dust = rig.group.getObjectByName('SquadHoverDust') as THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    const sync = (x: number, tilt = 0, boost = 0, playing = false, mech = false) =>
      rig.sync(0, x, tilt, 5, mech, 0, playing, 0, squad, boost);
    sync(0);
    expect([dust.visible, dust.count, trail.visible]).toEqual([false, 0, false]);
    const textures = loadedUrls.length;
    sync(0.4, -0.32, 1);
    expect(dust.visible).toBe(true);
    expect(dust.count).toBe(3);
    expect(loadedUrls).toHaveLength(textures);
    const color = new THREE.Color();
    trail.getColorAt(0, color);
    expect(color.getHexString()).toBe({ engineers: 'ffdd76', couriers: 'ceffff', electricians: '9563ff' }[squad]);
    expect(trail.count).toBe((squad === 'couriers' ? 6 : 10) + 6);
    const matrix = new THREE.Matrix4();
    dust.getMatrixAt(0, matrix);
    const start = new THREE.Vector3().setFromMatrixPosition(matrix);
    const scale = new THREE.Vector3().setFromMatrixScale(matrix);
    const alpha = dust.geometry.getAttribute('aOpacity');
    const initialOpacity = alpha.getX(0);
    expect(start.x).toBeLessThan(0.4);
    expect(start.y).toBeGreaterThanOrEqual(0.16);
    expect(start.y).toBeLessThanOrEqual(0.38);
    expect(start.z).toBeGreaterThan(PLAYER_Z);
    for (let i = 0; i < 8; i++) sync(0.4);
    dust.getMatrixAt(0, matrix);
    expect(matrix.elements[13]).toBeGreaterThan(start.y);
    expect(matrix.elements[14]).toBeGreaterThan(start.z);
    expect(new THREE.Vector3().setFromMatrixScale(matrix).x).toBeGreaterThan(scale.x);
    expect(alpha.getX(0)).toBeLessThan(initialOpacity);
    for (let i = 0; i < 90; i++) sync(0.4);
    expect([dust.visible, dust.count, trail.visible]).toEqual([false, 0, false]);
    sync(0.6);
    expect(dust.visible).toBe(true);
    sync(0, 0, 0, true);
    expect(dust.count).toBe(0);
    for (let i = 0; i < 120; i++) {
      sync(i % 2 ? 1 : -1, 0.3, 1, true);
      expect(dust.count).toBeGreaterThan(0);
      expect(dust.count).toBeLessThanOrEqual(dust.instanceMatrix.count);
      expect(trail.count).toBeLessThanOrEqual(trail.instanceMatrix.count);
    }
    sync(0, 0.35, 1, true, true);
    expect([dust.visible, dust.count, trail.visible]).toEqual([false, 0, false]);
    expect(dust.material.uniforms.uPuff.value).toBe(rig.comicPuffTexture);
    const releases = [dust, dust.geometry, dust.material, rig.comicPuffTexture].map(item => vi.spyOn(item, 'dispose'));
    rig.dispose();
    hd.dispose();
    mats.dispose();
    for (const release of releases) expect(release).toHaveBeenCalledOnce();
  });

  it('常驻护盾弧最多三段，一次绘制，暂停、空盾和临时保护时隐藏，并完整释放', () => {
    const hd = loadHd2dSpritePack(4, 'act1');
    const mats = createV2Materials();
    const rig = createDynamicEngineerSquadRig(mats, hd);
    const aura = rig.group.getObjectByName('AegisAura') as THREE.InstancedMesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
    const releases = [aura, aura.geometry, aura.material].map(resource => vi.spyOn(resource, 'dispose'));
    const sync = (charges: number, playing = true, protection = 0) =>
      rig.sync(0, -1.5, 0, 5, false, 0, playing, protection, 'engineers', 0, 0, 1 / 60, 'parry', 0, 0, charges);
    for (const charges of [1, 2, 3, 5]) {
      sync(charges);
      expect(aura.visible).toBe(true);
      expect(aura.position.x).toBe(-1.5);
      expect(aura.count).toBe(Math.min(3, charges));
    }
    sync(2, true, 0.7);
    expect(aura.visible).toBe(false);
    expect(rig.group.getObjectByName('SquadProtection')?.visible).toBe(true);
    sync(2, false);
    expect(aura.visible).toBe(false);
    sync(0);
    expect(aura.visible).toBe(false);
    rig.dispose();
    for (const release of releases) expect(release).toHaveBeenCalledOnce();
    mats.dispose();
    hd.dispose();
  });

  it('金门、倍增、蓝门、遗物和挡伤使用主角坐标与原有粒子池，拟声字按优先级显示和释放', () => {
    const mats = createV2Materials();
    const texture = new THREE.Texture();
    const fx = new V2PlayableFxSystem(mats, texture, texture, texture);
    const x = -1.55;
    const gate = { type: 'gate_entered', x: 1.68, z: -2, positive: true, label: '+3' } as const;
    const burst = (event: SimEvent, sparks: number, colors: string[]) => {
      fx.reset();
      fx.consumeEvents([event], undefined, false, x);
      const particles = fx['sparks'].filter(s => s.active);
      expect(particles).toHaveLength(sparks);
      expect(particles.every(s => s.vel.y > 0)).toBe(true);
      const waves = fx['shockwaves'].filter(wave => wave.active);
      expect(waves.map(w => (w.mesh.material as THREE.MeshBasicMaterial).color.getHexString())).toEqual(colors);
      for (const wave of waves) expect(wave.mesh.position.toArray()).toEqual([x, 0.055, PLAYER_Z]);
      fx.update(1 / 60, [], new THREE.Vector3(0, 6.55, 15.2));
      expect(fx['sparksMesh'].count).toBe(sparks);
    };
    burst({ ...gate, gateKind: 'add' }, 8, ['42eaff']);
    expect(fx['word']).toBeNull();
    burst({ ...gate, positive: false, gateKind: 'red' }, 0, []);
    burst({ ...gate, gateKind: 'mul' }, 14, ['42eaff', 'ffd84d']);
    expect(fx['word']).toBe(fx['words'].get('BOOST!'));
    burst({ type: 'relic_granted', x: 1, z: -30, relicId: 'red_estop', name: '急停', shortEffect: '保命', level: 1 },
      12, ['ffd84d']);
    burst({ ...gate, gateKind: 'gold', overclocked: true }, 18, ['ffd84d', 'fff1ad']);
    expect(fx['flashesMesh'].count).toBe(19);
    expect(fx['word']).toBe(fx['words'].get('STAR!'));
    fx.consumeEvents([{ type: 'squad_damaged', shielded: true, lost: 0, x, z: PLAYER_Z },
      { type: 'hit_enemy', x: 0, z: -10, damage: 80, crit: true }]);
    expect(fx['word']).toBe(fx['words'].get('BLOCK!'));
    expect(fx.group.children.filter(o => o instanceof THREE.Sprite && o.visible)).toHaveLength(1);
    const releases = [...fx['words'].values()].flatMap(word =>
      [vi.spyOn(word.material, 'dispose'), vi.spyOn(word.material.map!, 'dispose')]);
    fx.afterRender(0.5);
    fx.update(0.5, [], new THREE.Vector3(0, 6.55, 15.2));
    expect(fx['word']).toBeNull();
    expect(fx['sparksMesh'].count).toBe(0);
    expect(fx['flashesMesh'].count).toBe(0);
    fx.dispose();
    releases.forEach(release => expect(release).toHaveBeenCalledOnce());
    mats.dispose();
    texture.dispose();
  });

  it('高危预警中切幕和预警结束后，导弹都沿用当前幕配色', () => {
    const mats = createV2Materials();
    const texture = new THREE.Texture();
    const fx = new V2PlayableFxSystem(mats, texture, texture, texture);
    const camera = new THREE.Vector3(0, 6.55, 15.2);
    const material = fx['missileBolts'].material as THREE.MeshBasicMaterial;
    const initial = material.color.clone();
    for (const [act, base] of [
      ['act2', new THREE.Color(1.12, 2.4, 2.85)],
      ['act3', new THREE.Color(2.85, 1.48, 0.27)],
      ['act1', initial],
    ] as const) {
      fx.update(0.5, [], camera, true);
      fx.setProtocolAct(act);
      expect(material.color.r / base.r).toBeCloseTo(0.44);
      fx.update(1 / 60, [], camera);
      expect(material.color.toArray()).toEqual(base.toArray());
    }
    fx.dispose();
    mats.dispose();
    texture.dispose();
  });

  it('特效系统先释放 11 个原有和 2 个分幕实例网格，重复销毁不重复释放共享材质', () => {
    const mats = createV2Materials();
    const texture = new THREE.Texture();
    const fx = new V2PlayableFxSystem(mats, texture, texture, texture);
    const shared = vi.spyOn(mats.shardRed, 'dispose');
    const batches = fx.group.children.filter((mesh) => mesh instanceof THREE.InstancedMesh);
    expect(batches).toHaveLength(18);
    const calls = batches.map((mesh) => ({
      mesh: vi.spyOn(mesh, 'dispose'),
      geometry: vi.spyOn(mesh.geometry, 'dispose'),
    }));
    fx.dispose();
    fx.dispose();
    for (const { mesh, geometry } of calls) {
      expect(mesh).toHaveBeenCalledTimes(1);
      expect(geometry).toHaveBeenCalledTimes(1);
      expect(mesh.mock.invocationCallOrder[0]).toBeLessThan(geometry.mock.invocationCallOrder[0]!);
    }
    expect(shared).not.toHaveBeenCalled();
    mats.dispose();
    expect(shared).toHaveBeenCalledTimes(1);
    texture.dispose();
  });

  it('巡检光锥、蜘蛛光扇和地面光斑同步瞄准并随警戒加速，独立发光资源只释放一次', () => {
    const hd = loadHd2dSpritePack(4, 'act1');
    const mats = createV2Materials();
    const rig = createHomeDioramaRig(mats, hd);
    const light = (name: string) => rig.group.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const cone = light('ScanCone'), fan = light('ScanFan'), halo = light('ScanHalo');
    rig.update(1, 'act1', 0);
    expect(cone.geometry).toBeInstanceOf(THREE.ConeGeometry);
    expect(fan.geometry.getAttribute('position').count).toBe(3);
    expect(halo.geometry).toBeInstanceOf(THREE.CircleGeometry);
    expect(halo.parent!.name).toBe('ScanTarget');
    const origin = (mesh: THREE.Object3D) => mesh.getWorldPosition(new THREE.Vector3());
    expect(origin(cone)).toEqual(origin(light('PatrolDrone')));
    expect(origin(fan)).toEqual(origin(light('PatrolRight')));
    expect(cone.localToWorld(new THREE.Vector3(0, -1, 0)).distanceTo(origin(halo))).toBeLessThan(1e-6);
    const releases = [cone, fan, halo].flatMap(mesh => {
      expect(mesh.layers.mask).toBe(1 << 1);
      expect(mesh.material).toMatchObject({ transparent: true, depthWrite: false, toneMapped: false,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, forceSinglePass: true });
      return [vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh.material, 'dispose')];
    });
    const { uPhase, uPower } = fan.material.uniforms;
    const start = uPhase.value;
    rig.update(1.05, 'act1', 0);
    const idle = uPhase.value - start;
    const normal = uPower.value;
    rig.reactToRadio(1.05, 'engineers');
    rig.update(1.1, 'act1', 0);
    expect(uPhase.value - start - idle).toBeGreaterThan(idle);
    expect(uPower.value).toBeGreaterThan(normal);
    rig.update(3, 'act3', 0);
    expect(fan.parent!.visible).toBe(false);
    expect(halo.material.uniforms.uColor.value).toEqual(mats.glowGold.color);
    rig.fire(3, 'engineers', 0);
    rig.update(3.24, 'act3', 0);
    expect(cone.parent!.visible).toBe(false);
    expect(halo.parent!.visible).toBe(false);
    rig.dispose();
    hd.dispose();
    mats.dispose();
    for (const release of releases) expect(release).toHaveBeenCalledOnce();
  });

  it.each([
    ['engineers', 'PracticeRivet', 0.165, 0.22],
    ['couriers', 'PracticePulse', 0.145, 0.18],
    ['electricians', 'PracticeChain', 0.15, 0.13],
  ] as const)('%s 连射锁定发射时的左右目标，双侧受击独立恢复，长期试驾复用实例', (squad, name, interval, travel) => {
    const hd = loadHd2dSpritePack(4, 'act3');
    hd.ensurePatrolLoaded();
    const mats = createV2Materials();
    const team = createDynamicEngineerSquadRig(mats, hd);
    team.group.position.z = -0.7;
    team.sync(0, 1, 0, 5, false, 0, false, 0, squad);
    const rig = createHomeDioramaRig(mats, hd, team.getMuzzlePosition);
    const mesh = (name: string) => rig.group.getObjectByName(name) as THREE.InstancedMesh;
    const card = (side: string) => rig.group.getObjectByName('Patrol' + side) as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    const right = card('Right');
    const left = card('Left');
    const flash = (body: typeof right) => body.material.uniforms.uHitFlash.value;
    const update = (time: number) => rig.update(time, 'act3', -1);
    const initial = rig.group.children.length;
    update(0);
    rig.fire(0, squad, 1);
    update(0.02);
    expect(mesh('PracticeSparks').count).toBe(3);
    const muzzle = new THREE.Matrix4();
    const checkMuzzle = (side: number) => {
      mesh('PracticeSparks').getMatrixAt(0, muzzle);
      const pose = new THREE.Matrix4();
      if (squad === 'engineers') {
        (team.group.getObjectByName('SquadMembers') as THREE.InstancedMesh).getMatrixAt(0, pose);
      } else {
        pose.copy(team.group.getObjectByName(squad === 'couriers' ? 'CourierLead' : 'ElectricianLead')!.matrix);
      }
      const local = new THREE.Vector3().setFromMatrixPosition(muzzle).sub(team.group.position).applyMatrix4(pose.invert());
      expect(local.x * side).toBeCloseTo(0.29, 1);
      expect(local.y).toBeGreaterThan(1.59);
      expect(local.y).toBeLessThan(1.68);
      expect(local.z).toBeGreaterThan(0);
    };
    checkMuzzle(1);
    team.sync(0.08, 0.6, -0.34, 5, false, 0.4, false, 0, squad, 1);
    update(0.08);
    checkMuzzle(1);
    expect(mesh(name).visible).toBe(true);
    const position = new THREE.Matrix4();
    mesh(name).getMatrixAt(0, position);
    expect(position.elements[12]).toBeGreaterThan(0);
    update(0.1);
    expect(mesh('PracticeSparks').visible).toBe(false);
    rig.fire(interval, squad, -1);
    update(interval + 0.005);
    checkMuzzle(squad === 'couriers' ? -1 : 1);
    if (travel > interval) expect(mesh(name).count).toBe(2);
    expect(mesh('PracticeCrescent').visible).toBe(squad === 'couriers');
    update(Math.max(interval + 0.01, travel + 0.01));
    expect(flash(right)).toBeGreaterThan(0);
    expect(flash(left)).toBe(0);
    expect(card('Mirror').material.uniforms.uAlpha.value).toBeLessThan(0.24);
    update(interval + travel + 0.02);
    expect(flash(left)).toBeGreaterThan(0);
    expect(mesh('PracticeSparks').count).toBe(28);
    expect(right.position.z).toBeLessThan(-11);
    update(interval + travel + 0.15);
    expect(left.position.z).toBeLessThan(-17.8);
    update(2);
    expect(left.position.z).toBe(-16.8);
    expect(right.position.z).toBe(-10.5);
    expect(mesh('PracticeSparks').visible).toBe(false);
    // 在中线缓冲区内仍瞄准左侧。凌工第三发命中后再向右侧链闪。
    rig.fire(2, squad, 0.18);
    update(2 + travel + 0.02);
    expect(flash(left)).toBeGreaterThan(0);
    expect(flash(right)).toBe(0);
    update(2 + travel + 0.14);
    expect(flash(right) > 0).toBe(squad === 'electricians');
    for (let i = 0; i < 100; i++) {
      const t = 3 + i * interval;
      rig.fire(t, squad, i % 2 ? 1 : -1);
      update(t + 0.05);
      expect(mesh(name).visible).toBe(true);
      expect(mesh(name).count).toBeLessThanOrEqual(mesh(name).instanceMatrix.count);
    }
    expect(rig.group.children).toHaveLength(initial);
    const release = vi.spyOn(mesh(name), 'dispose');
    rig.dispose();
    team.dispose();
    expect(release).toHaveBeenCalledTimes(1);
    mats.dispose();
    hd.dispose();
  });

  it('轻点只接通手台，巡逻怪短暂转向后恢复，三队均无弹道、火花和受击', () => {
    const hd = loadHd2dSpritePack(4, 'act1');
    const mats = createV2Materials();
    const rig = createHomeDioramaRig(mats, hd);
    const patrol = rig.group.getObjectByName('PatrolRight') as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    for (const [index, squad] of (['engineers', 'couriers', 'electricians'] as const).entries()) {
      const t = index * 2;
      rig.reactToRadio(t, squad);
      for (const age of [0.08, 0.25, 0.45, 1.41]) {
        rig.update(t + age, 'act1', -1);
        expect(rig.group.children.filter(child => child.name.startsWith('Practice') && child.visible)).toHaveLength(0);
        expect(patrol.material.uniforms.uHitFlash.value).toBe(0);
        expect(Math.abs(patrol.rotation.y) > 0).toBe(age < 1.4);
      }
    }
    rig.dispose();
    mats.dispose();
    hd.dispose();
  });

  it('两列巡逻合图常驻，分幕巡逻和实战共用贴图，切幕清除旧引用并释放', () => {
    const hd = loadHd2dSpritePack(4, 'act1');
    const mats = createV2Materials();
    const pool = createSpecialEnemyPool(mats, hd);
    const lobby = createHomeDioramaRig(mats, hd);
    const getCard = (name: string) =>
      lobby.group.getObjectByName(name) as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    const right = getCard('PatrolRight');
    const left = getCard('PatrolLeft');
    const mirror = getCard('PatrolMirror');
    const target = lobby.group.getObjectByName('ScanTarget')!;
    const fov = PlayableFirstScene.prototype['computeResponsiveFov'];
    const atlas = vi.spyOn(hd.homeAct1Patrol, 'dispose');
    expect(loadedUrls).toEqual([
      expect.stringContaining('engineer_hover_hero.webp'),
      expect.stringContaining('home_act1_patrol_hd2d.webp'),
    ]);
    const clearPatrol = () => {
      lobby.clearActMaps();
      for (const mesh of [right, left, mirror]) expect(mesh.material.uniforms.uMap.value).toBeNull();
    };
    for (const [index, act] of (['act1', 'act2', 'act3'] as const).entries()) {
      clearPatrol();
      hd.setActiveAct(act);
      hd.ensurePatrolLoaded();
      const start = index * 20;
      lobby.update(start, act, -1.5);
      expect(hd.getLoadedTextureCount()).toBe(index === 0 ? 2 : 4);
      const maps = [right, left].map((m) => m.material.uniforms.uMap.value);
      expect(maps).toEqual(
        index === 0
          ? [hd.homeAct1Patrol, hd.homeAct1Patrol]
          : index === 1
          ? [hd.enemyVoltLeech, hd.enemyCapacitorWarden]
          : [hd.enemyPrismWeaver, hd.enemyAuditDrone],
      );
      expect(right.material.uniforms.uFrame.value).toBe(0);
      expect(left.material.uniforms.uFrame.value).toBe(index === 0 ? 1 : 0);
      expect(left.material.uniforms.uCols.value).toBe(index === 0 ? 2 : 1);
      expect(mirror.visible).toBe(act === 'act3');
      if (mirror.visible) {
        expect(mirror.position.x).toBe(-1.15);
        expect(mirror.material.uniforms.uAlpha.value).toBeLessThan(0.5);
      }
      const squad = (['engineers', 'couriers', 'electricians'] as const)[index];
      const shot = lobby.group.getObjectByName(['PracticeRivet', 'PracticePulse', 'PracticeChain'][index])!;
      lobby.update(start + 0.37, act, -1.5);
      const patrol = right.position.clone();
      lobby.fire(start, squad, 1);
      lobby.update(start + 0.08, act, -1.5);
      expect(shot.visible).toBe(true);
      lobby.update(start + 0.37, act, -1.5);
      expect(shot.visible).toBe(false);
      expect(target.visible).toBe(false);
      expect(lobby.group.getObjectByName('PracticeSparks')!.visible).toBe(true);
      expect(right.position.z).toBeLessThan(patrol.z - 1);
      expect(right.position.y).toBeCloseTo(patrol.y);
      lobby.update(start + 1.6, act, -1.5);
      expect(target.position.z).toBeLessThan(-7);
      expect(right.material.uniforms.uTint.value.r).toBe(1);
      for (const [w, h] of [
        [390, 844],
        [393, 852],
        [1280, 800],
      ] as const) {
        const portrait = w < h;
        const cam = new THREE.PerspectiveCamera(fov(w / h), w / h, 0.2, 160);
        cam.position.set(0, portrait ? 6.55 : 6.15, portrait ? 15.2 : 13.1);
        cam.lookAt(0, portrait ? 1.42 : 1.75, portrait ? -10.5 : -15.5);
        cam.updateMatrixWorld();
        for (const unit of lobby.group.children.filter((u) => u.name.startsWith('Patrol') && u.visible)) {
          const ndc = new THREE.Box3().setFromObject(unit).getCenter(new THREE.Vector3()).project(cam);
          expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z))).toBeLessThan(1);
        }
      }
      const bounds = new THREE.Box3();
      let edge = 0;
      for (let frame = 0; frame < 900; frame++) {
        const now = start + 2 + frame / 60;
        if (frame % 120 === 0) lobby.fire(now, 'engineers', 1);
        lobby.update(now, act, -1.5);
        edge = Math.min(edge, bounds.setFromObject(left).min.x);
        if (
          left.position.x < (index === 2 ? -1.35 : -1.5) ||
          left.position.x > (index === 2 ? -0.45 : -0.55) ||
          right.position.x < (index === 0 ? 0.65 : 0.55) ||
          right.position.x > [1.75, 1.65, 1.6][index]! ||
          Math.abs(left.position.z + [16.5, 16.2, 16.8][index]!) > (index === 0 ? 1 : 0) ||
          right.position.z < -[13.16, 11.66, 12.16][index]! ||
          right.position.z > -[9.5, 10, 10.5][index]!
        )
          throw new Error(act + ' 巡逻超出内侧车道');
      }
      expect(edge).toBeGreaterThan(-3.1);
    }
    expect(loadedUrls).toHaveLength(6);
    clearPatrol();
    hd.setActiveAct('act2');
    hd.ensurePatrolLoaded();
    const patrolMap = hd.enemyVoltLeech;
    const requests = loadedUrls.length;
    hd.ensureCombatBaseLoaded();
    hd.ensureEncounterLoaded('boss_volt02');
    hd.ensureEncounterLoaded('boss_volt02');
    expect(hd.enemyVoltLeech).toBe(patrolMap);
    expect(loadedUrls).toHaveLength(requests + 9);
    expect(hd.bossVolt02P3?.name).toContain('boss_volt02_dynamo_p3.webp');
    expect(loadedUrls.filter((u) => u.includes('enemy_act')).slice(-4)).toEqual([
      expect.stringContaining('enemy_act2_volt_leech.webp'),
      expect.stringContaining('enemy_act2_capacitor_warden.webp'),
      expect.stringContaining('enemy_act2_hydro_skimmer.webp'),
      expect.stringContaining('enemy_act2_coil_sentinel.webp'),
    ]);
    expect(hd.enemyArcStriker?.name).toContain('enemy_stage2_3_arc_striker.webp');
    const previous = [
      hd.enemyVoltLeech!,
      hd.enemyCapacitorWarden!,
      hd.enemyHydroSkimmer!,
      hd.enemyCoilSentinel!,
      hd.enemyArcStriker!,
      hd.bossVolt02P3!,
    ].map((t) => vi.spyOn(t, 'dispose'));
    hd.setActiveAct('act3');
    previous.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
    expect(hd.enemyVoltLeech).toBeNull();
    expect(hd.enemyCapacitorWarden).toBeNull();
    expect(hd.enemyHydroSkimmer).toBeNull();
    expect(hd.enemyCoilSentinel).toBeNull();
    expect(hd.enemyArcStriker).toBeNull();
    expect(hd.bossVolt02P3).toBeNull();
    hd.ensureEncounterLoaded('boss_omni99');
    expect(hd.bossOmni99P4?.name).toContain('boss_omni99_omega_p4.webp');
    expect(hd.enemyPrismWeaver?.name).toContain('enemy_act3_prism_weaver.webp');
    expect(hd.enemyAuditDrone?.name).toContain('enemy_act3_audit_drone.webp');
    expect(hd.enemyMirageWisp?.name).toContain('enemy_act3_mirage_wisp.webp');
    expect(hd.enemyOrderAegis?.name).toContain('enemy_act3_order_aegis.webp');
    expect(hd.enemySanctuarySeraph?.name).toContain('enemy_stage3_3_sanctuary_seraph.webp');
    const last = [
      hd.enemyPrismWeaver!,
      hd.enemyAuditDrone!,
      hd.enemyMirageWisp!,
      hd.enemyOrderAegis!,
      hd.enemySanctuarySeraph!,
    ].map((t) => vi.spyOn(t, 'dispose'));
    const sim = new M1CoreSimulation(createDefaultRunConfig('3-3', 'engineers', 100001));
    const enemy = sim.getSnapshot().enemies[0]!;
    pool.sync(
      [
        { ...enemy, role: 'prism_weaver', z: -10 },
        { ...enemy, role: 'prism_weaver', isHoloDecoy: true, z: -10 },
        { ...enemy, role: 'audit_turret_drone', z: -15, auditTargetLane: 1, auditLockProgress: 0.45 },
      ],
      1,
    );
    const bound: THREE.ShaderMaterial[] = [];
    pool.group.traverseVisible((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial && obj.material.uniforms.uMap) bound.push(obj.material);
    });
    expect(bound.map((m) => m.uniforms.uMap.value)).toEqual([
      hd.enemyPrismWeaver,
      hd.enemyPrismWeaver,
      hd.enemyAuditDrone,
    ]);
    expect(bound[1]!.uniforms.uAlpha.value).toBeLessThan(0.55);
    hd.setActiveAct('act1');
    pool.sync([], 2);
    expect(bound.every((m) => !m.uniforms.uMap.value)).toBe(true);
    expect(hd.enemyPrismWeaver).toBeNull();
    expect(hd.enemyAuditDrone).toBeNull();
    expect(hd.enemyMirageWisp).toBeNull();
    expect(hd.enemyOrderAegis).toBeNull();
    expect(hd.enemySanctuarySeraph).toBeNull();
    last.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
    const releaseCard = vi.spyOn(right.geometry, 'dispose');
    const scanner = getCard('PatrolDrone').material.uniforms.uMap.value as THREE.CanvasTexture;
    const releaseScanner = vi.spyOn(scanner, 'dispose');
    const releaseShader = vi.spyOn(left.material, 'dispose');
    lobby.dispose();
    expect(releaseScanner).toHaveBeenCalledTimes(1);
    expect(releaseShader).toHaveBeenCalledTimes(1);
    expect(releaseCard).toHaveBeenCalledTimes(1);
    expect(atlas).not.toHaveBeenCalled();
    pool.dispose();
    mats.dispose();
    hd.dispose();
    expect(atlas).toHaveBeenCalledTimes(1);
  });

  it('2-1 手机视野内两侧上下层水幕均可见，闸墩没有遮住窗口', () => {
    const aspect = 390 / 844;
    const camera = new THREE.PerspectiveCamera(PlayableFirstScene.prototype['computeResponsiveFov'](aspect), aspect, 0.2, 160);
    camera.position.set(0, 6.55, 15.2);
    camera.lookAt(0, 1.42, -10.5);
    camera.updateMatrixWorld();
    const rig = createStageCorridorRig('2-1');
    const ray = new THREE.Raycaster();
    ray.layers.enableAll();
    const surfaces = rig.group.children.filter(o => o !== rig.rain);
    for (let scroll = 0; scroll < 26.4; scroll += 4) {
      rig.update(scroll, 1, 0);
      rig.group.updateMatrixWorld();
      for (const side of [-1, 1]) for (const height of [2, 3.7, 4.8, 6]) {
        const x = side * (height < 4 ? 5.74 : 6.2);
        let visible = 0;
        for (let z = -16; z >= -36; z -= 2) {
          const ndc = new THREE.Vector3(x, height, z).project(camera);
          if (Math.abs(ndc.x) >= 1 || Math.abs(ndc.y) >= 1) continue;
          ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
          if (ray.intersectObjects(surfaces, true)[0]?.object.name === 'Spillway') visible++;
        }
        expect(visible).toBeGreaterThanOrEqual(8);
      }
    }
    rig.dispose();
  });

  it('凌工独占双线圈，队员分角色穿戴单线圈或工具包，切回其他小队时卸下', () => {
    const mats = createV2Materials();
    const hd = loadHd2dSpritePack(4, 'act3');
    const rig = createDynamicEngineerSquadRig(mats, hd);
    const lead = rig.group.getObjectByName('ElectricianLead')!;
    const body = rig.group.getObjectByName('SquadMembers') as THREE.InstancedMesh;
    const coils = rig.group.getObjectByName('SquadCoils') as THREE.InstancedMesh;
    const bag = rig.group.getObjectByName('SquadGear')!;
    for (const squad of ['electricians', 'engineers', 'couriers'] as const) {
      rig.sync(0, 0, 0.3, 5, false, 0, true, 0, squad, 0);
      const roles = body.geometry.getAttribute('aRole');
      expect(roles.getX(0)).toBe({ electricians: 0, engineers: 1, couriers: 2 }[squad]);
      expect(lead.visible).toBe(squad === 'electricians');
      expect(bag.visible).toBe(squad === 'electricians');
      expect(coils.count).toBe(squad === 'electricians' ? 4 : 0);
      if (lead.visible) expect(new Set(Array.from(roles.array).slice(1)).size).toBe(3);
    }
    rig.dispose();
    hd.dispose();
    mats.dispose();
  });

  it('机甲 420ms 定位、合拢、通电，开火交替后坐，解体时双肩分离并断电', () => {
    const mats = createV2Materials();
    const hd = loadHd2dSpritePack(4, 'act1');
    hd.ensureCombatBaseLoaded();
    const rig = createEngineerMechRig(mats, hd);
    const get = (name: string) => rig.group.getObjectByName(name) as THREE.InstancedMesh;
    const armor = get('MechArmor');
    const position = (i: number) => {
      const m = new THREE.Matrix4();
      armor.getMatrixAt(i, m);
      return new THREE.Vector3().setFromMatrixPosition(m);
    };
    expect(rig.group.children.filter(o => o instanceof THREE.InstancedMesh)).toHaveLength(3);
    rig.triggerDrop(1);
    rig.update(0, 0, 0, 0, 1);
    expect(get('MechPower').count).toBe(4);
    expect(get('MechBody').visible).toBe(false);
    rig.update(0.1, 0.1, 0, 0, 1);
    const open = position(0).x;
    expect(get('MechExhaust').visible).toBe(false);
    rig.update(0.42, 0.32, 0, 0, 1);
    expect(position(0).x).toBeGreaterThan(open);
    expect(get('MechPower').count).toBe(2);
    expect(get('MechExhaust').count).toBe(2);
    rig.update(0.43, 0.01, 0, 0, 1, 1);
    expect(position(0).z).toBeGreaterThan(position(5).z);
    rig.update(0.49, 0.06, 0, 0, 1);
    rig.update(0.51, 0.02, 0, 0, 1, 1);
    expect(position(5).z).toBeGreaterThan(position(0).z);
    rig.triggerDowngrade(0);
    rig.update(0.8, 0.29, 0, 0, 0);
    expect(get('MechWreck').visible).toBe(true);
    expect(position(0).x).toBeLessThan(-1.5);
    rig.update(1, 0.2, 0, 0, 0);
    expect(rig.group.children.every(o => !o.visible)).toBe(true);
    rig.dispose();
    hd.dispose();
    mats.dispose();
  });

  it('二、三幕实体盾只沿边缘提示，护盾失效时收起', () => {
    const mats = createV2Materials();
    const hd = loadHd2dSpritePack(4, 'act2');
    const shield = createAdaptiveShieldMaterial();
    const pool = createDynamicSpiderPool(mats, shield, hd, 24);
    const edges = pool.group.getObjectByName('ShieldEdges') as THREE.InstancedMesh;
    for (const stage of ['2-2', '3-3'] as const) {
      hd.setActiveAct(stage === '2-2' ? 'act2' : 'act3');
      hd.ensureCombatBaseLoaded();
      hd.ensureEncounterLoaded(stage === '2-2' ? 'elite_2_2_spider_broodmother' : 'boss_omni99');
      const sim = new M1CoreSimulation(createDefaultRunConfig(stage, 'engineers', 204001));
      sim['spawnSpecialEnemy']('shieldbot', 0, -15);
      const target = sim['enemies'].at(-1)!;
      pool.sync([target], 0);
      expect(edges.count).toBe(2);
      pool.group.traverseVisible(o => {
        if (o instanceof THREE.Mesh) expect(o.material).not.toBe(shield);
      });
      pool.sync([{ ...target, shieldActive: false, speciesOverloadTimer: 1 }], 0);
      expect(edges.visible).toBe(false);
    }
    pool.dispose();
    shield.dispose();
    hd.dispose();
    mats.dispose();
  });

  it('四种接力复用对象池，凌工电弧终点跟随实际麻痹目标', () => {
    const mats = createV2Materials();
    const hd = loadHd2dSpritePack(4, 'act3');
    const shield = createAdaptiveShieldMaterial();
    const rig = createV2ActEncountersRig(mats, shield, hd);
    const snap = new M1CoreSimulation(createDefaultRunConfig('3-2', 'engineers', 204001)).getSnapshot();
    const get = (name: string) => rig.group.getObjectByName(name) as THREE.InstancedMesh;
    const arc = get('ArcSegments');
    const rings = get('RelayRings');
    const arms = get('RelayArms');
    const targets = [{ ...snap.enemies[0], x: -1, z: -13, stunTimer: 1 }, snap.enemies[1]];
    for (const hero of ['achi', 'linggong', 'tieshu', 'sunian'] as const) {
      rig.syncMechanics({ ...snap, enemies: targets,
        activeRelays: [{ hero, id: 42, label: hero, x: 0, z: -6, progress: 0.3 }] }, 1);
      expect([arc.count, rings.count, arms.count]).toEqual({
        achi: [4, 0, 0], linggong: [7, 8, 0], tieshu: [6, 0, 8], sunian: [6, 3, 0],
      }[hero]);
      if (hero === 'linggong') {
        const m = new THREE.Matrix4();
        arc.getMatrixAt(arc.count - 1, m);
        const end = new THREE.Vector3(0, 0, 0.5).applyMatrix4(m);
        expect(end.distanceTo(new THREE.Vector3(-1, 1.17, -13))).toBeLessThan(0.04);
      }
    }
    rig.syncMechanics(snap, 2);
    expect([arc.count, rings.count, arms.count]).toEqual([0, 0, 0]);
    rig.dispose();
    shield.dispose();
    hd.dispose();
    mats.dispose();
  });

  it.each(STAGES)('$id 战斗场景的走廊合批与整帧绘制预算', (stage) => {
    // 不依赖 WebGL。保留视锥外物体，计算透明双面、投影和后处理的绘制上限。
    const world = new THREE.Scene();
    const scene = Object.assign(Object.create(PlayableFirstScene.prototype), {
      scene: world, mats: createV2Materials(), skyTex: new THREE.Texture(),
      camera: new THREE.PerspectiveCamera(), motion: { mech: 1 },
      renderer: { capabilities: { getMaxAnisotropy: () => 4 } },
      activeActId: stage.actId, activeLightingStageId: stage.id, actBiomeRig: null,
      watcherGroup: new THREE.Group(), watcherRings: [], combatGroup: new THREE.Group(),
      animatedUniforms: [], extraDisposables: [],
    }) as PlayableFirstScene;
    scene['buildLobbyWorld']();
    scene['ensureCombatPoolsReady']();
    scene['homeDiorama'].group.visible = false;
    scene['combatGroup'].visible = true;
    scene['hd2d'].ensureCombatBaseLoaded();
    scene['hd2d'].ensureEncounterLoaded(stage.encounterId);
    scene['camera'].position.set(0, 6.55, 15.2);
    let meshes = 0;
    (scene['actBiomeRig'] ?? scene['corridorRig']).group.traverse(o => {
      if (o instanceof THREE.Mesh) meshes++;
    });
    const draws = (group: THREE.Object3D) => {
      let n = 0;
      group.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points || o instanceof THREE.Sprite)) return;
        if (o instanceof THREE.InstancedMesh && !o.count) return;
        for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!mat.visible) continue;
          n += 1 + Number(o.castShadow) + Number(mat.transparent && mat.side === THREE.DoubleSide && !mat.forceSinglePass);
        }
      });
      return n;
    };
    const sim = new M1CoreSimulation(createDefaultRunConfig(stage.id, 'electricians', 204001));
    let peak = 0;

    try {
      const beats = stage.id === '1-3' ? 10 : 12;
      for (let i = 0; i < beats + (stage.isActBoss ? 3 : 2); i++) {
        if (i < beats) sim.jumpToDebugBeat(i);
        else sim.jumpToDebugPhase((['encounter_p1', 'encounter_p2', 'encounter_p3'] as const)[i - beats]);
        scene['fx']!.reset();
        for (let frame = 0; frame < 35; frame++) {
          const dt = 0.1;
          const { snapshot: snap, events } = sim.step(dt);
          scene['fx']!.consumeEvents(events, (x, z, scale) => scene['scorchPool']!.stamp(x, z, scale), false, snap.playerX);
          scene['squadRig'].sync(snap.elapsed, snap.playerX, snap.playerTilt, snap.formation.soldiers,
            snap.formation.mechs > 0, 1, true, snap.protectionRatio, snap.startingSquadId, 1, 0, dt, snap.protectionKind, 0, 0, snap.aegisCharges);
          scene['syncCombatWorld'](snap, snap.elapsed, dt, 1);
          // 天空、地面、Bloom 的 13 次绘制、输出与调色。
          const count = 17 + draws(world);
          peak = Math.max(peak, count);
          scene['fx']!.afterRender(dt);
        }
      }
      console.info(stage.id, '走廊 Mesh', meshes, '整帧估算峰值', peak);
      expect(peak).toBeLessThanOrEqual(108);
    } finally {
      // 共享几何和材质按对象去重，Sprite 的几何由 Three.js 内部持有。
      const resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.InstancedMesh | THREE.Texture>();
      world.traverse(o => {
        if (!(o instanceof THREE.Mesh || o instanceof THREE.Line || o instanceof THREE.Points || o instanceof THREE.Sprite)) return;
        if (o instanceof THREE.InstancedMesh) resources.add(o);
        if (!(o instanceof THREE.Sprite)) resources.add(o.geometry);
        for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
          resources.add(mat);
          for (const value of Object.values(mat)) if (value instanceof THREE.Texture) resources.add(value);
          if (mat instanceof THREE.ShaderMaterial) for (const uniform of Object.values(mat.uniforms)) {
            if (uniform.value instanceof THREE.Texture) resources.add(uniform.value);
          }
        }
      });
      for (const resource of resources) {
        const emitter: THREE.EventDispatcher<{ dispose: {} }> = resource;
        emitter.addEventListener('dispose', () => resources.delete(resource));
      }
      scene['disposeWorld']();
      expect([...resources].map(r => r.name || r.type)).toEqual([]);
    }
  });

  it.each(['act2', 'act3'] as const)('旧存档从 %s 冷启动，在首次交互前绑定本幕立绘并在切幕时释放', (act) => {
    // 执行真实的待命场景初始化，仅替代 WebGLRenderer 的设备能力查询。
    const scene = Object.assign(Object.create(PlayableFirstScene.prototype), {
      scene: new THREE.Scene(), mats: createV2Materials(),
      renderer: { capabilities: { getMaxAnisotropy: () => 4 } },
      activeActId: act, activeLightingStageId: act === 'act2' ? '2-2' : '3-3',
      watcherGroup: new THREE.Group(), watcherRings: [], combatGroup: new THREE.Group(),
      animatedUniforms: [], extraDisposables: [],
    }) as PlayableFirstScene;
    scene['buildLobbyWorld']();
    const lobby = scene['homeDiorama'];
    const hd = scene['hd2d'];
    expect(loadedUrls).toHaveLength(4);
    lobby.update(0, act, 0);
    const expected = act === 'act2' ? [hd.enemyVoltLeech, hd.enemyCapacitorWarden] : [hd.enemyPrismWeaver, hd.enemyAuditDrone];
    const uniforms = ['PatrolRight', 'PatrolLeft'].map(name =>
      (lobby.group.getObjectByName(name) as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>).material.uniforms);
    const released = expected.map((tex, i) => {
      expect(tex!.name).toContain('enemy_' + act);
      expect(uniforms[i].uMap.value).toBe(tex);
      expect(uniforms[i].uCols.value).toBe(1);
      return vi.spyOn(tex!, 'dispose');
    });
    lobby.reactToRadio(0.1, 'engineers');
    lobby.update(0.2, act, 0);
    expect(loadedUrls).toHaveLength(4);
    lobby.clearActMaps();
    hd.setActiveAct('act1');
    expect(uniforms.every(u => u.uMap.value === null)).toBe(true);
    scene['actBiomeRig']!.dispose();
    scene['squadRig'].dispose();
    scene['mistRig'].dispose();
    scene['extraDisposables'].forEach(resource => resource.dispose());
    lobby.dispose();
    scene['mats'].dispose();
    hd.dispose();
    for (const spy of released) expect(spy).toHaveBeenCalledTimes(1);
  });

  it('P1-11：从 Act 2 冷启动再切回 Act 1 1-3 时，Route01GantryBossRig 四个材质全部自动重绑至真实 Act 1 贴图', () => {
    // 先独立初始化贴图包，此时尚未构建待命场景。
    const hd2d = loadHd2dSpritePack(4, 'act2');
    expect(hd2d.getLoadedTextureCount()).toBe(2);
    expect(loadedUrls.some((u) => u.includes('enemy_act'))).toBe(false);
    expect(loadedUrls.some((u) => u.includes('boss_route01_'))).toBe(false);

    const mats = createV2Materials();
    const shieldMat = createAdaptiveShieldMaterial();
    const railMat = createBossRailTelegraphMaterial();
    const rig = createRoute01GantryBossRig(mats, shieldMat, railMat, hd2d);

    // 2) 切换到 Act 1 并进入 1-3 ROUTE-01 遭遇战
    hd2d.setActiveAct('act1');
    hd2d.ensureCombatBaseLoaded();
    hd2d.ensureEncounterLoaded('boss_route01');
    expect(hd2d.bossGantry).not.toBe(hd2d.engineerHover);
    expect(hd2d.bossEye).not.toBe(hd2d.engineerHover);
    expect(hd2d.bossCapacitor).not.toBe(hd2d.engineerHover);

    const sim = new M1CoreSimulation(createDefaultRunConfig('1-3', 'engineers', 404101));
    sim.jumpToBossPhase2();
    const bossP2 = sim.getSnapshot().boss!;
    expect(bossP2).not.toBeNull();

    rig.sync(bossP2, 1.0, 0.016);

    const boundMaps: string[] = [];
    rig.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mat = (obj as THREE.Mesh).material;
        if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uMap?.value instanceof THREE.Texture) {
          boundMaps.push(mat.uniforms.uMap.value.name);
        }
      }
    });

    expect(boundMaps).toContain(hd2d.bossGantry.name);
    expect(boundMaps).toContain(hd2d.bossEye.name);
    expect(boundMaps.filter((n) => n === hd2d.bossCapacitor.name).length).toBe(2);
    expect(boundMaps.some((n) => n === hd2d.engineerHover.name)).toBe(false);

    // 3) 切换三阶段爆甲：主体立即切换为 bossGantryP3
    rig.sync({ ...bossP2, phase: 3, armorDetached: true }, 2.0, 0.016);
    const p3Maps: string[] = [];
    rig.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mat = (obj as THREE.Mesh).material;
        if (mat instanceof THREE.ShaderMaterial && mat.uniforms.uMap?.value instanceof THREE.Texture) {
          p3Maps.push(mat.uniforms.uMap.value.name);
        }
      }
    });
    expect(p3Maps).toContain(hd2d.bossGantryP3.name);
    rig.sync(null, 2.1, 0);
    rig.group.traverse(obj => {
      if (obj instanceof THREE.Mesh && obj.material.uniforms?.uMap) expect(obj.material.uniforms.uMap.value).toBeNull();
    });

    rig.dispose();
    shieldMat.dispose();
    railMat.dispose();
    mats.dispose();
    hd2d.dispose();
  });

  it('P1-04：Act 2 高压电弧带渲染世界包围盒宽 3.52m、沿 Z 轴长 9.0m，与引擎判定完全 1:1', () => {
    const hd2d = loadHd2dSpritePack(4, 'act2');
    const mats = createV2Materials();
    const shieldMat = createAdaptiveShieldMaterial();
    const encRig = createV2ActEncountersRig(mats, shieldMat, hd2d);

    encRig.syncMechanics(
      {
        arcDrone: null,
        activeRelays: [],
        arcConduits: [
          { id: 1, lane: 0, x: -1.66, z: -12, length: 9.0, state: 'active', timer: 1.5, breakerId: 10 },
        ],
        surgePylons: [],
        ballLightnings: [],
        stormZones: [],
      },
      1.0,
    );

    encRig.group.updateMatrixWorld(true);
    let conduitMesh: THREE.Mesh | null = null;
    encRig.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.visible && Math.abs(obj.position.z + 12) < 0.01) {
        conduitMesh = obj as THREE.Mesh;
      }
    });

    expect(conduitMesh).not.toBeNull();
    const box = new THREE.Box3().setFromObject(conduitMesh!);
    const size = new THREE.Vector3();
    box.getSize(size);
    expect(size.x).toBeCloseTo(3.52, 2);
    expect(size.z).toBeCloseTo(9.0, 2);
    expect(size.y).toBeLessThan(0.05);
    const arc = encRig.group.getObjectByName('ArcConduit') as THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    expect(arc.material.uniforms.uActive.value).toBe(true);
    const empty: V2MechanicsView = {
      arcDrone: null, activeRelays: [], arcConduits: [], surgePylons: [], ballLightnings: [], stormZones: [],
    };
    const base = { id: 1, lane: 1 as const, x: 1.66, z: -9, length: 7, breakerId: 10 };
    encRig.syncMechanics({ ...empty, arcConduits: [{ ...base, state: 'warning', timer: 0.43 }] }, 1.25);
    expect(arc.material.uniforms.uCharge.value).toBeCloseTo(0.5);
    encRig.syncMechanics({ ...empty, arcConduits: [{ ...base, state: 'cut', timer: 0 }] }, 1.5);
    expect(arc.material.uniforms.uActive.value).toBe(false);
    expect(arc.material.uniforms.uCut.value).toBe(true);
    expect(new THREE.Box3().setFromObject(arc).getSize(size).z).toBeCloseTo(7);
    for (const radius of [10, 12]) {
      encRig.triggerEmp({ type: 'pylon_emp', x: 1, z: -12, radius }, radius);
      encRig.syncMechanics(empty, radius + 0.4);
      const emp = encRig.group.children.find(c => c.visible && c.name === 'PylonEMP')!;
      expect(new THREE.Box3().setFromObject(emp).getSize(size).x).toBeCloseTo(radius * 2);
    }

    encRig.dispose();
    shieldMat.dispose();
    mats.dispose();
    hd2d.dispose();
  });

  it('激光柱、断路器、电容模块和炮台分别消费判定范围、断电事件、充能和双头后坐', () => {
    const mats = createV2Materials();
    const laser = createLaserWallMaterial();
    const ring = createHazardBlastRingMaterial();
    const props = createDynamicPropPools(mats, ring, laser);
    const base = { lane: 1 as const, x: 1.66, z: -8, width: 1, hp: 65, maxHp: 100, hitFlash: 0, destroyed: false, triggered: false };
    for (const [charge, count] of [[0, 0], [0.2, 1], [0.52, 2], [0.9, 3]]) {
      props.sync([
        { ...base, id: 1, kind: 'laser_wall' },
        { ...base, id: 2, kind: 'breaker_switch' },
        { ...base, id: 3, kind: 'surge_pylon', charge },
      ], 1);
      expect((props.group.getObjectByName('ChargeCells') as THREE.InstancedMesh).count).toBe(count);
    }
    const wall = props.group.getObjectByName('LaserWall')!;
    const box = new THREE.Box3().setFromObject(wall);
    const bounds = getLaneHazardBounds(1);
    expect(box.min.x).toBeCloseTo(bounds.minX, 5);
    expect(box.max.x).toBeCloseTo(bounds.maxX, 5);
    const handle = props.group.getObjectByName('BreakerHandle')!;
    const up = handle.rotation.x;
    props.onDischarge({ type: 'breaker_cut', lane: 1, x: 1.66, z: -8 }, 1, 100);
    props.sync([], 1.17, 102);
    expect(handle.parent!.visible).toBe(true);
    expect(handle.parent!.position.z).toBe(-6);
    expect(handle.rotation.x).toBeGreaterThan(up + 1.5);
    props.sync([], 2, 112);
    expect(handle.parent!.visible).toBe(false);
    const turrets = createDynamicTurretPool(mats);
    turrets.sync([{
      id: 1, side: 1, x: 2, z: 0, aimX: 2, aimZ: -10, life: 4, maxLife: 4, fireCooldown: 0, nextBarrel: 1, recoil: [1, 0],
    }], 0.3);
    const tips: number[] = [];
    turrets.group.traverseVisible(o => {
      if (o instanceof THREE.Mesh && (o.material === mats.glowCyan || o.material === mats.glowWhite)) tips.push(o.position.z);
    });
    expect(tips).toHaveLength(2);
    expect(tips[0] - tips[1]).toBeCloseTo(0.21);
    turrets.dispose();
    props.dispose();
    ring.dispose();
    laser.dispose();
    mats.dispose();
  });

  it('跨幕调试刷怪仅追加临时敌人纹理，不切换 activeActId 也不释放当前幕战斗贴图', () => {
    const hd2d = loadHd2dSpritePack(4, 'act2');
    hd2d.ensureCombatBaseLoaded();
    hd2d.ensureEncounterLoaded('boss_volt02');
    const prevLeech = hd2d.enemyVoltLeech;
    const prevWarden = hd2d.enemyCapacitorWarden;
    const prevBoss = hd2d.bossVolt02;
    expect(prevLeech).not.toBeNull();
    expect(prevWarden).not.toBeNull();
    expect(prevBoss).not.toBeNull();

    const disposeSpy = vi.spyOn(prevLeech!, 'dispose');
    hd2d.ensureDebugActEnemiesLoaded('act3');

    expect(hd2d.activeActId).toBe('act2');
    expect(hd2d.enemyVoltLeech).toBe(prevLeech);
    expect(hd2d.enemyCapacitorWarden).toBe(prevWarden);
    expect(hd2d.bossVolt02).toBe(prevBoss);
    expect(hd2d.enemyPrismWeaver).not.toBeNull();
    expect(hd2d.enemyAuditDrone).not.toBeNull();
    expect(disposeSpy).not.toHaveBeenCalled();

    // 正常切幕时应统一释放当前幕与临时调试纹理
    const prismDisposeSpy = vi.spyOn(hd2d.enemyPrismWeaver!, 'dispose');
    hd2d.setActiveAct('act1');
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(prismDisposeSpy).toHaveBeenCalledTimes(1);

    hd2d.dispose();
  });
});
