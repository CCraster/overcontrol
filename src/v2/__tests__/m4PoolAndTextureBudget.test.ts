import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StageId } from '../../content/campaign';
import type { M1Enemy, M1Gate } from '../../engine/m1Prototype';
import { createStageCorridorRig, getStageFloorPalette } from '../v2BiomeCorridors';
import { loadHd2dSpritePack } from '../v2Hd2d';
import type { V2Materials } from '../v2Models';
import { createDynamicEngineerSquadRig, createDynamicGatePool, createDynamicSpiderPool, createSpecialEnemyPool } from '../v2PlayableAssets';
import { createAdaptiveShieldMaterial } from '../v2Shaders';

function makeEnemy(id: number, overrides: Partial<M1Enemy>): M1Enemy {
  return {
    id,
    role: 'drone',
    lane: id % 2 === 0 ? 0 : 1,
    x: id % 2 === 0 ? -1.4 : 1.4,
    z: -8 - (id % 12) * 1.8,
    hp: 120,
    maxHp: 120,
    speed: 6,
    radius: 0.72,
    scale: 1,
    damageToPlayer: 1,
    hitFlash: 0,
    dead: false,
    animPhase: id * 0.3,
    shieldActive: false,
    shieldVisualYaw: 0,
    ...overrides,
  } as M1Enemy;
}

describe('M4 全 9 关建筑走廊、满编实例化敌池零丢弃、切幕零泄漏与资产落位', () => {
  const createdActTextures: THREE.Texture[] = [];

  beforeEach(() => {
    createdActTextures.length = 0;
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((url: string) => {
      const tex = new THREE.Texture();
      tex.name = url;
      if (url.includes('enemy_act') || url.includes('enemy_stage') || url.includes('boss_') || url.includes('elite_')) {
        createdActTextures.push(tex);
      }
      return tex;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('阿驰仅在首次切换小队时加载专属立绘，领队复用该贴图并由资产包统一释放', () => {
    const hd = loadHd2dSpritePack(4, 'act1');
    const contactShadow = new THREE.MeshBasicMaterial();
    const rig = createDynamicEngineerSquadRig({ contactShadow } as unknown as V2Materials, hd);
    expect(hd.getLoadedTextureCount()).toBe(2);
    expect(hd.courierHover).toBeNull();
    rig.sync(0, 0, 0, 5, false, 0, true, 0, 'couriers');
    const texture = hd.ensureSquadTexture('couriers');
    expect(texture.name).toMatch(/courier_hover_hero\.webp$/);
    expect(hd.courierHover).toBe(texture);
    expect(hd.getLoadedTextureCount()).toBe(3);
    const lead = rig.group.getObjectByName('CourierLead') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    expect(lead.visible).toBe(true);
    expect(lead.material.uniforms.uMap.value).toBe(texture);
    const release = vi.spyOn(texture, 'dispose');
    rig.dispose();
    expect(release).not.toHaveBeenCalled();
    hd.dispose();
    expect(release).toHaveBeenCalledTimes(1);
    expect(hd.courierHover).toBeNull();
    contactShadow.dispose();
  });

  it('门牌跨槽复用，48 组满载后只淘汰最久未使用的一组，全部贴图各释放一次', () => {
    const ctx = new Proxy({}, { get: () => () => {} });
    const createElement = vi.fn(() => ({ getContext: () => ctx }));
    vi.stubGlobal('document', { createElement });
    const glowCyan = new THREE.MeshBasicMaterial();
    const pool = createDynamicGatePool({ glowCyan } as unknown as V2Materials, null, 2);
    const slots = pool.group.children.filter(o => o instanceof THREE.Group);
    const pair = (index: number): THREE.CanvasTexture[] => {
      const [pane, badge] = slots[index].children as [THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>,
        THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>];
      return [pane.material.uniforms.uTextTex.value, badge.material.map as THREE.CanvasTexture];
    };
    const gate = (value: number): M1Gate => ({
      id: value, pairId: 1, lane: 0, x: -1.4, z: -8, width: 3.16, value, initialValue: value,
      kind: 'add', chargeAccum: 0, chargeStepHp: 1, flippedFromRed: false, overclocked: false,
      label: '+' + value, subLabel: '增援', consumed: false, hitFlash: 0,
    });
    const releases = [];
    pool.sync([gate(1), gate(1)], 0);
    const first = pair(0);
    first.forEach((texture, i) => expect(pair(1)[i]).toBe(texture));
    for (let i = 1; i <= 48; i++) {
      pool.sync([gate(i)], i);
      releases.push(...pair(0).map(texture => vi.spyOn(texture, 'dispose')));
    }
    pool.sync([gate(1)], 49);
    first.forEach((texture, i) => expect(pair(0)[i]).toBe(texture));
    expect(createElement).toHaveBeenCalledTimes(96);
    pool.sync([gate(49)], 50);
    releases.push(...pair(0).map(texture => vi.spyOn(texture, 'dispose')));
    releases.forEach((spy, i) => expect(spy).toHaveBeenCalledTimes(i === 2 || i === 3 ? 1 : 0));
    pool.dispose();
    releases.forEach(spy => expect(spy).toHaveBeenCalledTimes(1));
    glowCyan.dispose();
  });

  it('第二幕与第三幕满编大怪群（含全 9 关专属物种）均实现 0 丢弃（dropped === 0 && droppedAct === 0）', () => {
    const mockMats = Array.from({ length: 8 }, () => new THREE.MeshBasicMaterial());
    const mats = {
      contactShadow: mockMats[0]!,
      glowCyan: mockMats[1]!,
      glowRed: mockMats[2]!,
      glowOrange: mockMats[3]!,
      obsidian: mockMats[4]!,
      gunmetal: mockMats[5]!,
      ceramic: mockMats[6]!,
      aiHazard: mockMats[7]!,
      dispose: () => mockMats.forEach((m) => m.dispose()),
    } as unknown as V2Materials;
    const shieldMat = createAdaptiveShieldMaterial();
    const hd = loadHd2dSpritePack(4, 'act2');
    hd.ensureCombatBaseLoaded();
    hd.ensureEncounterLoaded('elite_2_2_spider_broodmother');
    hd.ensureEncounterLoaded('boss_volt02');

    const dynamicPool = createDynamicSpiderPool(mats, shieldMat, hd);
    const specialPool = createSpecialEnemyPool(mats, hd);

    const act2Swarm: M1Enemy[] = [
      ...Array.from({ length: 10 }, (_, i) => makeEnemy(100 + i, { role: 'drone', species: 'hydro_skimmer' })),
      ...Array.from({ length: 10 }, (_, i) => makeEnemy(120 + i, { role: 'drone', species: 'turbine_drone' })),
      ...Array.from({ length: 10 }, (_, i) => makeEnemy(140 + i, { role: 'drone', species: 'arc_striker' })),
      ...Array.from({ length: 8 }, (_, i) => makeEnemy(200 + i, { role: 'shieldbot', species: 'coil_sentinel' })),
      ...Array.from({ length: 20 }, (_, i) =>
        makeEnemy(300 + i, { role: 'volt_leech', leapTargetLane: 1, leapProgress: 0.4 }),
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        makeEnemy(400 + i, { role: 'capacitor_warden', wardenPulseProgress: 0.65 }),
      ),
    ];

    dynamicPool.sync(act2Swarm, 1.5);
    specialPool.sync(act2Swarm, 1.5);
    expect(dynamicPool.getPoolStats()).toEqual({ logical: 38, rendered: 38, dropped: 0 });
    expect(specialPool.getPoolStats()).toEqual({
      logical: 32,
      rendered: 32,
      dropped: 0,
      logicalAct: 32,
      renderedAct: 32,
      droppedAct: 0,
    });

    // 切到第三幕满编怪群同样 0 丢弃
    hd.setActiveAct('act3');
    hd.ensureEncounterLoaded('elite_3_2_mirror_engineers');
    hd.ensureEncounterLoaded('boss_omni99');
    const act3Swarm: M1Enemy[] = [
      ...Array.from({ length: 10 }, (_, i) =>
        makeEnemy(500 + i, { role: 'drone', species: 'mirage_wisp', phaseCloakActive: true }),
      ),
      ...Array.from({ length: 10 }, (_, i) => makeEnemy(520 + i, { role: 'drone', species: 'mirror_striker' })),
      ...Array.from({ length: 10 }, (_, i) =>
        makeEnemy(540 + i, { role: 'drone', species: 'sanctuary_seraph', phaseCloakActive: true }),
      ),
      ...Array.from({ length: 8 }, (_, i) => makeEnemy(600 + i, { role: 'shieldbot', species: 'order_aegis' })),
      ...Array.from({ length: 14 }, (_, i) => makeEnemy(700 + i, { role: 'prism_weaver', isHoloDecoy: false })),
      ...Array.from({ length: 10 }, (_, i) => makeEnemy(800 + i, { role: 'prism_weaver', isHoloDecoy: true })),
      ...Array.from({ length: 12 }, (_, i) =>
        makeEnemy(900 + i, { role: 'audit_turret_drone', auditTargetLane: 1, auditLockProgress: 0.5 }),
      ),
    ];

    dynamicPool.sync(act3Swarm, 3.2);
    specialPool.sync(act3Swarm, 3.2);
    expect(dynamicPool.getPoolStats()).toEqual({ logical: 38, rendered: 38, dropped: 0 });
    expect(specialPool.getPoolStats()).toEqual({
      logical: 36,
      rendered: 36,
      dropped: 0,
      logicalAct: 36,
      renderedAct: 36,
      droppedAct: 0,
    });

    dynamicPool.dispose();
    specialPool.dispose();
    shieldMat.dispose();
    mats.dispose();
    hd.dispose();
  });

  it('连续切幕 20 次并加载遭遇战贴图后，所有已释放分幕与分关纹理无泄漏且销毁时全部归零', () => {
    const hd = loadHd2dSpritePack(4, 'act1');
    hd.ensureCombatBaseLoaded();
    const disposedSet = new Set<THREE.Texture>();
    const origDispose = THREE.Texture.prototype.dispose;
    vi.spyOn(THREE.Texture.prototype, 'dispose').mockImplementation(function (this: THREE.Texture) {
      disposedSet.add(this);
      origDispose.call(this);
    });

    const cycle: Array<{ act: 'act1' | 'act2' | 'act3'; enc: 'elite_1_2_crusher_rig' | 'boss_volt02' | 'boss_omni99' }> = [
      { act: 'act1', enc: 'elite_1_2_crusher_rig' },
      { act: 'act2', enc: 'boss_volt02' },
      { act: 'act3', enc: 'boss_omni99' },
    ];
    for (let step = 0; step < 20; step += 1) {
      const item = cycle[step % cycle.length]!;
      hd.setActiveAct(item.act);
      hd.ensureEncounterLoaded(item.enc);
    }

    hd.dispose();
    expect(createdActTextures.length).toBeGreaterThanOrEqual(40);
    for (const tex of createdActTextures) {
      expect(disposedSet.has(tex), `纹理未释放: ${tex.name}`).toBe(true);
    }
    expect(hd.enemyFreightLoader).toBeNull();
    expect(hd.enemyHydroSkimmer).toBeNull();
    expect(hd.enemyTurbineDrone).toBeNull();
    expect(hd.enemyArcStriker).toBeNull();
    expect(hd.enemyCoilSentinel).toBeNull();
    expect(hd.enemyMirageWisp).toBeNull();
    expect(hd.enemyMirrorStriker).toBeNull();
    expect(hd.enemySanctuarySeraph).toBeNull();
    expect(hd.enemyOrderAegis).toBeNull();
  });

  it('除 1-3 外全部 8 座关卡专属 3D 走廊均可独立构建、滚动更新与安全释放，且 9 关地面配色互不相同', () => {
    const customStages: StageId[] = ['1-1', '1-2', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'];
    for (const stageId of customStages) {
      const rig = createStageCorridorRig(stageId);
      expect(rig.stageId).toBe(stageId);
      expect(rig.group.children.length).toBeGreaterThanOrEqual(3);
      rig.update(48.5, 4.2, 0.25);
      rig.update(188.0, 11.4, 1.0);
      rig.dispose();
    }
    const allStages: StageId[] = ['1-1', '1-2', '1-3', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'];
    expect(new Set(allStages.map((s) => getStageFloorPalette(s).shadowTint)).size).toBe(9);
  });

  it('M4 新增 9 类分幕/分关敌兵与女声角色重绘立绘资产全部落位', () => {
    const hd2dDir = join(process.cwd(), 'public', 'assets', 'hd2d');
    const required = [
      'enemy_stage1_2_freight_loader.webp',
      'enemy_act2_hydro_skimmer.webp',
      'enemy_act2_coil_sentinel.webp',
      'enemy_stage2_2_turbine_drone.webp',
      'enemy_stage2_3_arc_striker.webp',
      'enemy_act3_mirage_wisp.webp',
      'enemy_act3_order_aegis.webp',
      'enemy_stage3_2_mirror_striker.webp',
      'enemy_stage3_3_sanctuary_seraph.webp',
      'portrait_linggong.webp',
      'portrait_sunian.webp',
      'linggong_hover_hero.webp',
      'courier_hover_hero.webp',
    ];
    for (const file of required) {
      expect(existsSync(join(hd2dDir, file)), `缺少资产文件 ${file}`).toBe(true);
    }
  });
});

it('各幕走廊克隆瓦片共享的几何、贴图、材质与雨丝实例均只释放一次', () => {
  for (const stage of ['1-1', '1-2', '2-1', '2-2', '2-3', '3-1', '3-2', '3-3'] as const) {
    const rig = createStageCorridorRig(stage);
    const resources = new Set<{ dispose(): void }>();
    rig.group.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      resources.add(o.geometry);
      resources.add(o.material);
      if (o instanceof THREE.InstancedMesh) resources.add(o);
      if (o.material instanceof THREE.MeshToonMaterial) {
        if (o.material.map) resources.add(o.material.map);
        if (o.material.gradientMap) resources.add(o.material.gradientMap);
      }
    });
    const tracked = [...resources].map(resource => vi.spyOn(resource, 'dispose'));
    rig.update(42.3, 0.47, 0);
    rig.dispose();
    for (const spy of tracked) {
      expect(spy, stage).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    }
  }
});
