import * as THREE from 'three';
import type { SimEvent } from '../engine/types';
import type { EncounterId } from '../content/campaign';
import { getArcConduitBounds } from '../engine/encounters/arena';
import { getEliteAttackBounds, type EliteAttackKind } from '../engine/encounters/elites';
import { getLaneHazardBounds, type M1BossState, type M1Snapshot } from '../engine/m1Prototype';
import { createHd2dSpriteMaterial, type Hd2dSpritePack } from './v2Hd2d';
import { createEnvironmentKit, IndustrialBatch, MovingParts } from './v2EnvironmentKit';
import {
  createArcConduitMaterial,
  createTacticalWarningMaterial,
  updateTacticalWarning,
  type WarningPattern,
} from './v2Shaders';
import type { V2Materials } from './v2Models';

export type V2BossExtView = M1BossState;
export type V2MechanicsView = Pick<
  M1Snapshot,
  'arcDrone' | 'activeRelays' | 'arcConduits' | 'surgePylons' | 'ballLightnings' | 'stormZones'
> & Partial<Pick<M1Snapshot, 'enemies'>>;

export interface V2ActEncountersRig {
  group: THREE.Group;
  syncEncounter: (boss: V2BossExtView | null, time: number, warningScale?: number) => void;
  triggerEmp: (event: Extract<SimEvent, { type: 'pylon_emp' }>, time: number) => void;
  syncMechanics: (mech: V2MechanicsView, time: number) => void;
  setEnvironment: (liberationWarmth: number, fogColor: THREE.Color, time: number) => void;
  dispose: () => void;
}

function resolveEncounterTexture(hd2d: Hd2dSpritePack, encounterId: EncounterId, boss?: V2BossExtView): THREE.Texture {
  switch (encounterId) {
    case 'elite_1_1_twin_shield':
      return hd2d.eliteTwinShield ?? hd2d.shieldbotWalk;
    case 'elite_1_2_crusher_rig':
      return hd2d.eliteCrusher ?? hd2d.truck503;
    case 'elite_2_1_arc_sweeper':
      return hd2d.eliteArcSweeper ?? hd2d.shieldbotWalk;
    case 'elite_2_2_spider_broodmother':
      return hd2d.eliteBroodmother ?? hd2d.spiderWalk;
    case 'boss_volt02':
      if (boss && (boss.phase === 3 || boss.armorDetached || boss.phase === 'liberating')) {
        return hd2d.bossVolt02P3 ?? hd2d.bossVolt02 ?? hd2d.bossGantry;
      }
      return hd2d.bossVolt02 ?? hd2d.bossGantry;
    case 'elite_3_1_holo_sentinel':
      return hd2d.eliteHoloSentinel ?? hd2d.shieldbotWalk;
    case 'elite_3_2_mirror_engineers':
      return hd2d.eliteMirrorEngineers ?? hd2d.mechHero;
    case 'boss_omni99':
      if (boss && (boss.phase === 'to_phase4' || boss.phase === 4 || Boolean(boss.omniOmega))) {
        return hd2d.bossOmni99P4 ?? hd2d.bossOmni99 ?? hd2d.bossGantry;
      }
      return hd2d.bossOmni99 ?? hd2d.bossGantry;
    default:
      return hd2d.bossGantry;
  }
}

function createMetaPlaqueTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 320);
  grad.addColorStop(0, '#fff9e6');
  grad.addColorStop(1, '#f2d99b');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 320);

  g.strokeStyle = '#141d2e';
  g.lineWidth = 14;
  g.strokeRect(10, 10, 492, 300);

  g.strokeStyle = '#d49a1a';
  g.lineWidth = 5;
  g.strokeRect(24, 24, 464, 272);

  g.fillStyle = '#141d2e';
  g.font = '900 28px sans-serif';
  g.textAlign = 'center';
  g.fillText('OMNI AUTO-CLEAR CERTIFICATE', 256, 76);

  g.fillStyle = '#d98a00';
  g.font = '900 84px sans-serif';
  g.fillText('RANK S', 256, 174);

  g.fillStyle = '#c81e32';
  g.font = '900 30px sans-serif';
  g.fillText('系统已代您自动通关 · 永久休假', 256, 232);

  g.fillStyle = '#2d3b52';
  g.font = '700 20px sans-serif';
  g.fillText('OMNI 市政授勋处 · 永久休假许可已签发', 256, 274);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createV2ActEncountersRig(
  mats: V2Materials,
  shieldMat: THREE.ShaderMaterial,
  hd2d: Hd2dSpritePack,
): V2ActEncountersRig {
  const group = new THREE.Group();
  const kit = createEnvironmentKit();
  const disposables: Array<{ dispose: () => void }> = [kit];

  // ==================== 1. 非 ROUTE-01 通用精英 & Act 2/3 Boss 核心立绘 ====================
  const encRoot = new THREE.Group();
  encRoot.visible = false;
  group.add(encRoot);

  const mainGeo = new THREE.PlaneGeometry(1, 1);
  mainGeo.translate(0, 0.48, 0);
  const mainMat = createHd2dSpriteMaterial({
    map: hd2d.bossGantry,
    emissiveMode: 'auto',
    emissiveBoost: 1.05,
  });
  const mainMesh = new THREE.Mesh(mainGeo, mainMat);
  encRoot.add(mainMesh);
  disposables.push(mainGeo, mainMat);

  // 精英弱点信标 & 全息假分身（3-1）
  const decoyMat = createHd2dSpriteMaterial({
    map: hd2d.bossGantry,
    emissiveMode: 'afterimage',
    transparent: true,
    additive: true,
  });
  const decoyMesh = new THREE.Mesh(mainGeo, decoyMat);
  decoyMesh.visible = false;
  group.add(decoyMesh);
  disposables.push(decoyMat);

  const weakBeaconGeo = new THREE.OctahedronGeometry(0.42, 1);
  const weakBeaconMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.2, 1.35, 0.2),
    toneMapped: false,
  });
  const weakBeacon = new THREE.Mesh(weakBeaconGeo, weakBeaconMat);
  weakBeacon.visible = false;
  group.add(weakBeacon);
  disposables.push(weakBeaconGeo, weakBeaconMat);

  // 精英与 OMNI 互斥，复用一张按真实判定边界缩放的预警平面（OMNI 实发也由程序化数据环脉冲图案呈现，彻底移除旧红轨长柱）。
  const laneWarnGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const laneWarnMat = createTacticalWarningMaterial('elite');
  const laneWarnMesh = new THREE.Mesh(laneWarnGeo, laneWarnMat);
  laneWarnMesh.visible = false;
  group.add(laneWarnMesh);
  disposables.push(laneWarnGeo, laneWarnMat);

  // 精英动态护盾片（1-1 双盾 / 2-1 电弧清道夫）
  const eliteShieldGeo = new THREE.CylinderGeometry(1.75, 1.75, 2.8, 12, 1, true, -Math.PI * 0.3, Math.PI * 0.6);
  const eliteShieldMesh = new THREE.Mesh(eliteShieldGeo, shieldMat);
  eliteShieldMesh.visible = false;
  group.add(eliteShieldMesh);
  disposables.push(eliteShieldGeo);

  // ==================== 2. VOLT-02 P2 双联旋转磁电涡轮柱（紧凑铜青等离子定子，绝不遮挡 Boss 精绘立绘） ====================
  const podCylGeo = new THREE.CylinderGeometry(0.28, 0.34, 1.08, 12);
  const podRingGeo = new THREE.TorusGeometry(0.54, 0.075, 8, 20);
  podRingGeo.rotateX(Math.PI / 2);
  const podCopperMat = new THREE.MeshToonMaterial({
    color: '#d99044', emissive: '#412818', gradientMap: kit.materials.copper.gradientMap,
  });
  const podCharredMat = mats.gunmetal;
  const podGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 1.95, 2.65), toneMapped: false });
  const tetherMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(0.35, 1.8, 2.6),
    transparent: true,
    opacity: 0.85,
  });
  disposables.push(podCylGeo, podRingGeo, podCopperMat, podGlowMat, tetherMat);

  const stator = new IndustrialBatch(kit);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    const x = Math.sin(a), z = Math.cos(a);
    stator.box('#c87741', [x * 0.41, 0, z * 0.41], [0.22, 1.21, 0.17], [0, a, 0]);
    for (const y of [-0.57, 0.57])
      stator.box('#e4e8e7', [x * 0.49, y, z * 0.49], [0.32, 0.34, 0.26], [0, a, 0]);
  }
  const rotor = stator.finish(0.026);
  const voltPods: Array<{
    stator: THREE.Group;
    root: THREE.Group;
    body: THREE.Mesh;
    ring: THREE.Mesh;
    tether: THREE.Line;
    tetherPos: Float32Array;
  }> = [];
  for (let i = 0; i < 2; i += 1) {
    const root = new THREE.Group();
    root.visible = false;
    const body = new THREE.Mesh(podCylGeo, podCopperMat);
    const ring = new THREE.Mesh(podRingGeo, podGlowMat);
    const winding = rotor.clone();
    root.add(body, ring, winding);
    const tetherPos = new Float32Array(6);
    const tGeo = new THREE.BufferGeometry();
    tGeo.setAttribute('position', new THREE.BufferAttribute(tetherPos, 3));
    const tether = new THREE.Line(tGeo, tetherMat);
    tether.visible = false;
    tether.frustumCulled = false;
    group.add(root, tether);
    disposables.push(tGeo);
    voltPods.push({ root, body, ring, stator: winding, tether, tetherPos });
  }

  // ==================== 3. OMNI v9.9 四重同心数据环 + Meta 假 S 牌匾 + 实体红总电闸 ====================
  // 局部 +X 留出锁扣缺口。破环后下一层使用半径 1.45m 的真实弱点轨道。
  const dataRingMeshes = Array.from({ length: 4 }, (_, i) => {
    const r = 1.45 + i * 0.57;
    const ring = new IndustrialBatch(kit);
    const gap = 0.88 / r;
    const pitch = (Math.PI * 2 - gap) / 12;
    ring.part('#bda273', new THREE.TorusGeometry(r - 0.14, 0.079, 6, 64, Math.PI * 2 - gap),
      [0, 0, 0], [0, 0, gap / 2]);
    for (let k = 0; k < 12; ++k) {
      const a = gap / 2 + k * pitch;
      ring.part(k % 3 === 0 ? '#a3b6cb' : '#e4e8e7',
        new THREE.TorusGeometry(r, 0.148, 6, 7, pitch * 0.91), [0, 0, 0], [0, 0, a]);
      ring.box('#34465d', [r * Math.cos(a), r * Math.sin(a), 0], [0.39, 0.069, 0.28], [0, 0, a]);
    }
    const mesh = ring.finish(0.039);
    mesh.visible = false;
    mesh.name = 'OmniRing' + i;
    group.add(mesh);
    return { mesh, r };
  });
  const latch = new IndustrialBatch(kit);
  latch.box('#5d3e29', [0, 0, 0], [0.65, 0.89, 0.32]);
  for (const s of [-1, 1]) latch.box('#ffb326', [0, s * 0.33, 0.22], [0.79, 0.2, 0.21]);
  latch.cylinder(new THREE.Color(2.5, 1.11, 0.06), [0, 0, 0.29], [0.6, 0.25, 0.6], [Math.PI / 2, 0, 0]);
  latch.box('#ffedac', [0, 0, 0.44], [0.36, 0.13, 0.05]);
  const ringWeakGroup = latch.finish(0.048);
  ringWeakGroup.name = 'OmniWeakLatch';
  ringWeakGroup.visible = false;
  group.add(ringWeakGroup);

  const plaqueTex = createMetaPlaqueTexture();
  const plaqueGeo = new THREE.BoxGeometry(5.2, 3.25, 0.24);
  const plaqueMat = new THREE.MeshBasicMaterial({ map: plaqueTex });
  const plaqueSealGeo = new THREE.OctahedronGeometry(0.62, 0);
  const plaqueSealMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.1, 0.2, 0.32),
    toneMapped: false,
  });
  const plaqueFrame = new IndustrialBatch(kit);
  plaqueFrame.box('#34465d', [0, 0, -0.21], [5.76, 3.79, 0.33]);
  for (const s of [-1, 1]) {
    plaqueFrame.box('#d2ae6b', [s * 2.69, 0, 0], [0.22, 3.64, 0.32]);
    plaqueFrame.box('#d2ae6b', [0, s * 1.72, 0], [5.55, 0.22, 0.32]);
    for (const y of [-1.67, 1.67])
      plaqueFrame.cylinder('#fbe19e', [s * 2.65, y, 0.22], [0.36, 0.19, 0.36], [Math.PI / 2, 0, 0]);
  }
  const plaqueGroup = plaqueFrame.finish(0.052);
  plaqueGroup.visible = false;
  const plaqueSlab = new THREE.Mesh(plaqueGeo, plaqueMat);
  const plaqueSeal = new THREE.Mesh(plaqueSealGeo, plaqueSealMat);
  plaqueSeal.position.set(0, -0.35, 0.26);
  plaqueGroup.add(plaqueSlab, plaqueSeal);
  group.add(plaqueGroup);
  disposables.push(plaqueTex, plaqueGeo, plaqueMat, plaqueSealGeo, plaqueSealMat);

  const cabinet = new IndustrialBatch(kit);
  cabinet.box('safety', [0, 0.14, 0], [2.41, 0.28, 1.66]);
  cabinet.box('steel', [0, 1.27, -0.21], [2, 2.18, 0.91]);
  cabinet.box('#354555', [0, 1.12, 0.25], [1.65, 1.67, 0.31]);
  cabinet.box('manual', [0, 2.08, 0.36], [1.41, 0.42, 0.17]);
  cabinet.box('ceramic', [0, 2.44, -0.22], [2.46, 0.29, 1.19]);
  const handle = new IndustrialBatch(kit);
  for (const s of [-1, 1]) {
    cabinet.box('ceramic', [s * 1.04, 1.24, -0.11], [0.41, 2.12, 1.14], [0, 0, s * 0.07]);
    cabinet.box('#c07a45', [s * 0.73, 1.09, 0.47], [0.18, 1.57, 0.21]);
    for (const y of [0.43, 1.23, 1.75])
      cabinet.cylinder('#c9cfcb', [s * 0.73, y, 0.6], [0.13, 0.1, 0.13], [Math.PI / 2, 0, 0]);
    handle.box('#a86136', [s * 0.47, 0.73, 0], [0.17, 1.53, 0.2]);
    handle.cylinder('#243344', [s * 0.47, 0, 0], [0.39, 0.38, 0.39], [0, 0, Math.PI / 2]);
  }
  handle.cylinder('#e12629', [0, 1.43, 0], [0.43, 1.81, 0.43], [0, 0, Math.PI / 2]);
  for (const x of [-0.77, -0.55, 0.39, 0.68])
    handle.box('#b7875f', [x, 1.49, 0.199], [0.115, 0.071, 0.035], [0, 0, 0.34]);
  const switchGroup = cabinet.finish(0.056);
  switchGroup.name = 'MasterSwitch';
  switchGroup.visible = false;
  const swLeverPivot = handle.finish(0.053);
  swLeverPivot.name = 'ManualLever';
  swLeverPivot.position.set(0, 1.28, 0.66);
  const swBeaconGeo = new THREE.RingGeometry(1.34, 1.42, 40).rotateX(-Math.PI / 2);
  const swBeaconMat = new THREE.MeshBasicMaterial({ color: '#ffbf4a' });
  const swBeacon = new THREE.Mesh(swBeaconGeo, swBeaconMat);
  swBeacon.position.y = 0.04;
  switchGroup.add(swLeverPivot, swBeacon);
  group.add(switchGroup);
  disposables.push(swBeaconGeo, swBeaconMat);

  // 轨道和放电图案均使用 [−0.5, 0.5] 局部坐标，由判定范围统一缩放。
  const railBatch = new IndustrialBatch(kit);
  for (const s of [-1, 1]) {
    railBatch.box('#15202b', [s * 0.464, -0.029, 0], [0.072, 0.028, 1]);
    for (let i = 0; i < 8; ++i) {
      const z = (i + 0.5) / 8 - 0.5;
      railBatch.box('#cf8044', [s * 0.469, -0.017, z], [0.043, 0.022, 0.119]);
      railBatch.box('#e4e8e7', [s * 0.434, -0.013, z], [0.059, 0.024, 0.041]);
      railBatch.box('#f2b067', [s * 0.461, -0.005, z], [0.009, 0.008, 0.106]);
    }
  }
  const rails = railBatch.finish();
  const conduitGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const conduits = Array.from({ length: 6 }, () => {
    const mat = createArcConduitMaterial();
    const mesh = new THREE.Mesh(conduitGeo, mat);
    mesh.name = 'ArcConduit';
    mesh.visible = false;
    mesh.add(rails.clone());
    group.add(mesh);
    disposables.push(mat);
    return { mesh, mat };
  });
  disposables.push(conduitGeo);

  // 保留放电瞬间的圆心和半径，与已经销毁的电容柱脱离。
  const empRingGeo = new THREE.RingGeometry(0.952, 1.0, 48);
  empRingGeo.rotateX(-Math.PI / 2);
  const empRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; start: number; radius: number }> = [];
  for (let i = 0; i < 4; i += 1) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.38, 1.95, 2.55),
      transparent: true,
      opacity: 0,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(empRingGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    disposables.push(mat);
    mesh.name = 'PylonEMP';
    empRings.push({ mesh, mat, start: -Infinity, radius: 0 });
  }
  disposables.push(empRingGeo);
  const triggerEmp: V2ActEncountersRig['triggerEmp'] = (event, time) => {
    const slot = empRings.reduce((a, b) => a.start <= b.start ? a : b);
    slot.start = time;
    slot.radius = event.radius;
    slot.mesh.position.set(event.x, 0.08, event.z);
  };

  // 球形闪电池
  const ballGeo = new THREE.SphereGeometry(0.55, 14, 12);
  const balls: Array<{ group: THREE.Group; coreMat: THREE.MeshBasicMaterial }> = [];
  for (let i = 0; i < 6; i += 1) {
    const bg = new THREE.Group();
    bg.visible = false;
    const coreMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.55, 2.1, 2.65),
      toneMapped: false,
    });
    const core = new THREE.Mesh(ballGeo, coreMat);
    bg.add(core);
    group.add(bg);
    disposables.push(coreMat);
    balls.push({ group: bg, coreMat });
  }
  disposables.push(ballGeo);

  // 雷暴落雷预警圈 + 垂直闪电柱
  const stormOuterGeo = new THREE.RingGeometry(0.86, 1.0, 24);
  stormOuterGeo.rotateX(-Math.PI / 2);
  const stormInnerGeo = new THREE.CircleGeometry(1.0, 24);
  stormInnerGeo.rotateX(-Math.PI / 2);
  const stormSlots: Array<{
    group: THREE.Group;
    outerMat: THREE.MeshBasicMaterial;
    inner: THREE.Mesh;
    innerMat: THREE.MeshBasicMaterial;
  }> = [];
  for (let i = 0; i < 6; i += 1) {
    const sg = new THREE.Group();
    sg.visible = false;
    const outerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.0, 0.32, 0.45),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
      toneMapped: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.4, 1.8, 2.4),
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      toneMapped: false,
    });
    const outer = new THREE.Mesh(stormOuterGeo, outerMat);
    outer.position.y = 0.05;
    const inner = new THREE.Mesh(stormInnerGeo, innerMat);
    inner.position.y = 0.04;
    sg.add(outer, inner);
    group.add(sg);
    disposables.push(outerMat, innerMat);
    stormSlots.push({ group: sg, outerMat, inner, innerMat });
  }
  disposables.push(stormOuterGeo, stormInnerGeo);

  // 落雷、球形闪电和接力共用折线段。端点严格落在目标位置，只有中间节点抖动。
  const strokes = new MovingParts(group, 'ArcSegments', 512, new THREE.BoxGeometry(), true);
  const rings = new MovingParts(group, 'RelayRings', 12, new THREE.TorusGeometry(1, 0.038, 6, 36), true);
  const arms = new MovingParts(group, 'RelayArms', 32, new THREE.BoxGeometry());
  disposables.push(strokes, rings, arms);
  const plasma = new THREE.Color(0.42, 1.7, 2.4);
  const gold = new THREE.Color(2.28, 1.17, 0.25);
  function arc(color: THREE.Color, x: number, y: number, z: number, tx: number, ty: number, tz: number,
      time: number, amplitude: number, steps: number) {
    let px = x, py = y, pz = z;
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const phase = i * 9.17 + Math.floor(time * 19) * 1.73 + z;
      const jitter = i === steps ? 0 : amplitude;
      const nx = x + (tx - x) * u + jitter * Math.sin(phase);
      const ny = y + (ty - y) * u + jitter * Math.cos(phase * 2.13) * 0.58;
      const nz = z + (tz - z) * u;
      const dx = nx - px, dy = ny - py, dz = nz - pz;
      const width = 0.041 + amplitude * 0.12;
      strokes.add(color, (px + nx) / 2, (py + ny) / 2, (pz + nz) / 2, width, width,
        Math.hypot(dx, dy, dz) + width * 0.6, -Math.atan2(dy, dz), Math.atan2(dx, Math.hypot(dy, dz)));
      px = nx;
      py = ny;
      pz = nz;
    }
  }
  const ghosts = [0.54, 0.25].map(alpha => {
    const mat = createHd2dSpriteMaterial({ map: hd2d.engineerHover, transparent: true, emissiveMode: 'afterimage' });
    mat.forceSinglePass = true;
    mat.uniforms.uAlpha.value = alpha;
    const sprite = new THREE.Mesh(mainGeo, mat);
    sprite.rotation.set(-0.42, 0, -0.39);
    sprite.scale.setScalar(1.93);
    sprite.visible = false;
    group.add(sprite);
    disposables.push(mat);
    return sprite;
  });

  // SQ-02 凌工浮游电弧无人机 + 瞬时高压链闪连线
  const arcDroneGroup = new THREE.Group();
  arcDroneGroup.visible = false;
  const droneBodyGeo = new THREE.OctahedronGeometry(0.32, 0);
  const droneRingGeo = new THREE.TorusGeometry(0.46, 0.045, 6, 16);
  droneRingGeo.rotateX(Math.PI / 2);
  const droneBodyMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.76, 0.52, 2.35),
    toneMapped: false,
  });
  const droneBody = new THREE.Mesh(droneBodyGeo, droneBodyMat);
  const droneRing = new THREE.Mesh(droneRingGeo, podGlowMat);
  arcDroneGroup.add(droneBody, droneRing);
  const droneArcPos = new Float32Array(6);
  const droneArcGeo = new THREE.BufferGeometry();
  droneArcGeo.setAttribute('position', new THREE.BufferAttribute(droneArcPos, 3));
  const droneArcLine = new THREE.Line(droneArcGeo, tetherMat);
  droneArcLine.visible = false;
  droneArcLine.frustumCulled = false;
  group.add(arcDroneGroup, droneArcLine);
  disposables.push(droneBodyGeo, droneRingGeo, droneBodyMat, droneArcGeo);

  const copper = new THREE.Color(2.15, 1.05, 0.34);
  const splitCrimson = new THREE.Color(2.35, 0.34, 0.42);
  const omegaCrimson = new THREE.Color(2.65, 0.24, 0.46);
  const resolveEliteWarningPattern = (kind: EliteAttackKind | undefined): WarningPattern => kind ?? 'elite';
  let latestActiveBoss: V2BossExtView | null = null;
  let voltVisualState: {
    x: number;
    z: number;
    phase: number;
    voltWindow?: string;
    energizedLane?: 0 | 1;
    exposedLane?: 0 | 1;
    podLeftX?: number;
    podLeftZ?: number;
    podRightX?: number;
    podRightZ?: number;
    capLeftBroken: boolean;
    capRightBroken: boolean;
    phaseFlash: number;
  } | null = null;
  let omniVisualState: {
    x: number;
    z: number;
    isOmega: boolean;
    isToP4: boolean;
    enraged: boolean;
    exposed: boolean;
    phaseFlash: number;
    phaseProgress: number;
    judgmentLane: 0 | 1 | null;
    judgmentCharging: boolean;
  } | null = null;

  const syncEncounter = (boss: V2BossExtView | null, time: number, warningScale = 1) => {
    const encId = boss?.encounterId ?? 'boss_route01';
    laneWarnMesh.visible = false;
    voltVisualState = null;
    omniVisualState = null;
    latestActiveBoss = null;
    const isNonRoute01 = boss && (boss.active || boss.liberationBlend > 0) && encId !== 'boss_route01';
    if (!isNonRoute01 || !boss) {
      mainMat.uniforms.uMap.value = decoyMat.uniforms.uMap.value = null;
      encRoot.visible = false;
      decoyMesh.visible = false;
      weakBeacon.visible = false;
      eliteShieldMesh.visible = false;
      voltPods.forEach((p) => {
        p.root.visible = false;
        p.tether.visible = false;
      });
      dataRingMeshes.forEach((r) => {
        r.mesh.visible = false;
      });
      ringWeakGroup.visible = false;
      plaqueGroup.visible = false;
      switchGroup.visible = false;
      return;
    }

    encRoot.visible = boss.active;
    latestActiveBoss = boss.active ? boss : null;
    const isVolt = encId === 'boss_volt02';
    const isOmni = encId === 'boss_omni99';
    const isOmega = isOmni && (boss.phase === 'to_phase4' || boss.phase === 4 || Boolean(boss.omniOmega));
    const isActBoss = isVolt || isOmni;

    const tex = resolveEncounterTexture(hd2d, encId, boss);
    if (mainMat.uniforms.uMap!.value !== tex) {
      mainMat.uniforms.uMap!.value = tex;
    }
    const baseW = isOmega ? 7.45 : isOmni ? 6.8 : isVolt ? (boss.phase === 3 ? 7.35 : 7.0) : 4.55;
    const baseH = isOmega ? 6.95 : isOmni ? 6.4 : isVolt ? (boss.phase === 3 ? 6.2 : 5.9) : 4.35;
    const easeDrop = 1 - Math.pow(1 - Math.min(1, boss.entryProgress), 3);
    const dropY = (1 - easeDrop) * 7.5;
    const phaseFlash = boss.phaseTransitionFlash ?? 0;
    const stunShake = boss.stunTimer > 0 ? Math.sin(time * 46) * 0.16 : 0;
    const hoverY = isOmega
      ? 0.72 + Math.sin(time * (boss.omniOmega?.enraged ? 4.8 : 3.2)) * 0.24
      : isOmni
        ? 0.55 + Math.sin(time * 2.4) * 0.2
        : isVolt && boss.phase === 3
          ? 0.34 + Math.sin(time * 5.2) * 0.12
          : 0.12 + Math.sin(time * 3.2) * 0.08;

    // 按各精英与 Act 2/3 Boss 战斗阶段叠加专属机械/生物体态与转阶段临场演出
    const es = boss.eliteState;
    const eliteCombatActive = Boolean(es && !isActBoss && boss.active && typeof boss.phase === 'number');
    const teleP = eliteCombatActive ? (es?.telegraphProgress ?? 0) : 0;
    let bodyOffsetX = 0;
    let bodyOffsetY = 0;
    let bodyOffsetZ = 0;
    let scaleXMult = 1;
    let scaleYMult = 1;
    let bodyRoll = 0;
    let tintR = 1.0;
    let tintG = 1.0;
    let tintB = 1.0;
    if (phaseFlash > 0.02) {
      const surge = Math.sin(phaseFlash * Math.PI);
      scaleXMult += surge * 0.12;
      scaleYMult += surge * 0.12;
      bodyOffsetX += Math.sin(time * 64) * 0.22 * phaseFlash;
    }
    if (isVolt && boss.active) {
      if (boss.stunTimer > 0) {
        bodyOffsetY -= 0.3;
        bodyRoll = Math.sin(time * 20) * 0.085;
      } else if (boss.phase === 1) {
        if (boss.energizedLane != null) {
          bodyRoll = boss.energizedLane === 0 ? 0.05 : -0.05;
        }
        if (boss.voltWindow === 'tracking' || boss.voltWindow === 'split') {
          const swell = 0.055 * (0.5 + 0.5 * Math.sin(time * 16));
          scaleXMult += swell;
          scaleYMult -= swell * 0.4;
        }
      } else if (boss.phase === 2) {
        bodyOffsetX += (boss.capRightHitFlash - boss.capLeftHitFlash) * 0.16;
        if (boss.voltWindow === 'exposed') {
          scaleXMult += 0.04;
          bodyRoll = boss.exposedLane === 0 ? 0.04 : -0.04;
        }
      } else if (boss.phase === 3) {
        // P3 超频雷暴形态：高频高压电震颤 + 暴走充能前倾
        bodyOffsetX += Math.sin(time * 52) * 0.075;
        if (boss.voltWindow === 'storm') {
          const stormPulse = 0.5 + 0.5 * Math.sin(time * 22);
          scaleXMult += 0.05 + stormPulse * 0.045;
          scaleYMult += 0.03 + stormPulse * 0.03;
          bodyOffsetZ += 0.34;
        }
        tintR = 1.08;
        tintG = 1.02;
        tintB = 1.14;
      }
    } else if (isOmni && boss.active) {
      const om = boss.omniOmega;
      if (boss.phase === 'to_phase4') {
        const awaken = boss.phaseProgress;
        bodyOffsetY += awaken * 0.52;
        bodyOffsetX += Math.sin(time * 70) * 0.26 * (1 - awaken * 0.25);
        scaleXMult += awaken * 0.11;
        scaleYMult += awaken * 0.11;
        tintR = 1.24;
        tintG = 0.86;
        tintB = 0.84;
      } else if (boss.phase === 4 && om) {
        if (boss.stunTimer > 0) {
          bodyOffsetY -= 0.32;
          bodyRoll = Math.sin(time * 22) * 0.1;
          tintR = 1.25;
          tintG = 1.12;
          tintB = 0.92;
        } else {
          if (om.enraged) {
            bodyOffsetX += Math.sin(time * 58) * 0.11;
            const ragePulse = 0.5 + 0.5 * Math.sin(time * 24);
            scaleXMult += 0.045 + ragePulse * 0.04;
            scaleYMult += 0.045 + ragePulse * 0.04;
            tintR = 1.24 + ragePulse * 0.1;
            tintG = 0.82;
            tintB = 0.84;
          } else {
            tintR = 1.14;
            tintG = 0.9;
            tintB = 0.9;
          }
          if (om.judgment?.phase === 'charging') {
            bodyOffsetZ += om.judgment.progress * 0.52;
            bodyRoll = om.judgment.lane === 0 ? 0.075 * om.judgment.progress : -0.075 * om.judgment.progress;
          } else if (om.judgment?.phase === 'burst') {
            bodyOffsetZ -= (om.judgment.burstFlash ?? 0) * 0.42;
          }
        }
      } else if (boss.phase === 1 && boss.replayLaserLane != null) {
        bodyRoll = boss.replayLaserLane === 0 ? 0.04 : -0.04;
      } else if (boss.phase === 2 && boss.ringAttack?.phase === 'charging') {
        bodyOffsetZ += boss.ringAttack.progress * 0.36;
      }
    } else if (eliteCombatActive && es) {
      if (encId === 'elite_1_1_twin_shield') {
        if (es.attackKind === 'converged_slam' && es.lockedLane != null) {
          // 合盾冲击：前倾压低重心，积蓄冲撞势能
          bodyOffsetZ = teleP * 0.65;
          scaleXMult = 1 - teleP * 0.08;
          scaleYMult = 1 + teleP * 0.06;
        } else if (es.weakpointExposed) {
          // 换盾暴露胸口连接器：双肩微张
          scaleXMult = 1.07 + Math.sin(time * 16) * 0.03;
        }
      } else if (encId === 'elite_1_2_crusher_rig') {
        if (boss.stunTimer > 0) {
          // 撞箱/撞桶过载瘫痪：车头下沉偏斜
          bodyOffsetY = -0.26;
          bodyRoll = 0.085 * Math.sin(time * 18);
        } else if (es.lockedLane != null) {
          // 液压冲压蓄力：撞头前伸并伴随引擎震动
          bodyOffsetZ = teleP * 0.85;
          bodyOffsetY = Math.sin(time * 38) * 0.045 * teleP;
          scaleXMult = 1 + teleP * 0.05;
        }
      } else if (encId === 'elite_2_2_spider_broodmother' && es.lockedLane != null) {
        // 磁轨母体产卵脉动：齐突单波深鼓胀，错位蜂群双拍起伏
        const pulse = es.attackKind === 'brood_stagger'
          ? Math.abs(Math.sin(teleP * Math.PI * 2))
          : Math.sin(teleP * Math.PI);
        scaleXMult = 1 + pulse * 0.1;
        scaleYMult = 1 - pulse * 0.06;
      } else if (encId === 'elite_3_1_holo_sentinel') {
        if (es.attackKind === 'refract_ambush' && es.lockedLane != null && teleP < 0.45) {
          // 折射伏击前段：本体水平相位闪烁，预告即将折射出假身
          bodyOffsetX = Math.sin(time * 54) * 0.24 * (1 - teleP);
        }
      }
    }

    encRoot.position.set(
      boss.x + stunShake + bodyOffsetX,
      dropY + hoverY + bodyOffsetY,
      boss.z - boss.hitFlash * 0.18 + bodyOffsetZ,
    );
    mainMesh.scale.set(baseW * scaleXMult, baseH * scaleYMult, 1);
    mainMesh.rotation.z = bodyRoll;
    mainMat.uniforms.uTint!.value.setRGB(tintR, tintG, tintB);
    mainMat.uniforms.uHitFlash!.value = Math.max(boss.hitFlash * 0.65, phaseFlash * 0.78);
    mainMat.uniforms.uCharred!.value = boss.phase === 'liberating' ? boss.phaseProgress * 0.6 : 0;
    const arcDepowered = encId === 'elite_2_1_arc_sweeper' && Boolean(es?.weakpointExposed);
    const omegaExposed = Boolean(isOmega && (boss.stunTimer > 0 || (boss.omniOmega?.exposedTimer ?? 0) > 0));
    mainMat.uniforms.uEmissiveBoost!.value = omegaExposed
      ? 2.15 + Math.sin(time * 26) * 0.28
      : boss.stunTimer > 0
        ? 1.85
        : isOmega
          ? (boss.omniOmega?.enraged ? 1.88 : 1.56) + Math.sin(time * 20) * 0.34 + phaseFlash * 0.85
          : isVolt && boss.phase === 3
            ? 1.66 + Math.sin(time * 22) * 0.3 + phaseFlash * 0.75
            : arcDepowered
              ? 0.48
              : isActBoss
                ? 1.15 + phaseFlash * 0.75
                : 0.95;

    // 精英机制可视化（弱点信标 / 12 种专属锁道预警 / 全息分身 / 能量盾；仅有效数字战斗阶段显示，解放与胜利立即隐藏）
    if (eliteCombatActive && es) {
      if (es.weakpointExposed) {
        weakBeacon.visible = true;
        weakBeacon.position.set(es.weakpointX, 2.25 + Math.sin(time * 12) * 0.14, boss.z + 0.9);
        weakBeacon.rotation.y = time * 4.5;
        weakBeacon.scale.setScalar(0.9 + Math.sin(time * 18) * 0.16);
      } else {
        weakBeacon.visible = false;
      }

      const eliteAttackBounds = getEliteAttackBounds(es);
      if (Number.isFinite(eliteAttackBounds.minX) && Number.isFinite(eliteAttackBounds.maxX) && eliteAttackBounds.maxX > eliteAttackBounds.minX) {
        const centerX = (eliteAttackBounds.minX + eliteAttackBounds.maxX) * 0.5;
        const width = eliteAttackBounds.maxX - eliteAttackBounds.minX;
        laneWarnMesh.visible = true;
        const length = 5 - boss.z;
        laneWarnMesh.position.set(centerX, 0.045, boss.z + length / 2);
        laneWarnMesh.scale.set(width, 1, length);
        const progress = es.telegraphProgress ?? 0;
        const remaining = (1 - progress) * (boss.phase === 1 ? 1.15 : 0.92) * warningScale;
        updateTacticalWarning(laneWarnMat, resolveEliteWarningPattern(es.attackKind), time, progress, remaining, length);
      } else {
        laneWarnMesh.visible = false;
      }

      if (encId === 'elite_3_1_holo_sentinel' && es.decoySide !== undefined) {
        decoyMesh.visible = true;
        if (decoyMat.uniforms.uMap!.value !== tex) decoyMat.uniforms.uMap!.value = tex;
        const decoyX = es.decoySide === 0 ? -1.78 : 1.78;
        const phaseJitter = es.attackKind === 'refract_ambush' ? Math.sin(time * 36) * 0.09 : 0;
        decoyMesh.position.set(decoyX + phaseJitter, hoverY, boss.z + 0.4);
        decoyMesh.scale.set(baseW * 0.92, baseH * 0.92, 1);
        decoyMat.uniforms.uAlpha!.value = 0.55 + Math.sin(time * 14) * 0.12;
        decoyMat.uniforms.uTime!.value = time;
      } else {
        decoyMesh.visible = false;
      }

      const showEliteShield =
        ((encId === 'elite_1_1_twin_shield' && !es.weakpointExposed) ||
          (encId === 'elite_2_1_arc_sweeper' && !es.weakpointExposed) ||
          encId === 'elite_3_2_mirror_engineers') &&
        boss.stunTimer <= 0;
      eliteShieldMesh.visible = showEliteShield;
      if (showEliteShield) {
        const convergeTighten = encId === 'elite_1_1_twin_shield' && es.attackKind === 'converged_slam' && es.lockedLane != null
          ? 1 - teleP * 0.22
          : 1;
        eliteShieldMesh.position.set(boss.shieldVisualX * convergeTighten, 1.85, boss.z + 1.5 + (1 - convergeTighten) * 0.9);
        eliteShieldMesh.scale.set(convergeTighten, 1, 1);
      }
    } else {
      weakBeacon.visible = false;
      laneWarnMesh.visible = false;
      decoyMesh.visible = false;
      eliteShieldMesh.visible = false;
    }

    // VOLT-02 P1/P2/P3 战斗状态缓存供 syncMechanics 绘出供电线、涡轮漏电与 P3 暴走电弧（复用既有实例池，不新增常驻 Mesh）
    if (isVolt && boss.active && typeof boss.phase === 'number') {
      voltVisualState = {
        x: boss.x,
        z: boss.z,
        phase: boss.phase,
        voltWindow: boss.voltWindow,
        energizedLane: boss.energizedLane,
        exposedLane: boss.exposedLane,
        podLeftX: boss.podLeftX,
        podLeftZ: boss.podLeftZ,
        podRightX: boss.podRightX,
        podRightZ: boss.podRightZ,
        capLeftBroken: boss.capLeftBroken,
        capRightBroken: boss.capRightBroken,
        phaseFlash,
      };
    }
    if (isOmni && boss.active) {
      const om = boss.omniOmega;
      omniVisualState = {
        x: boss.x,
        z: boss.z,
        isOmega,
        isToP4: boss.phase === 'to_phase4',
        enraged: Boolean(om?.enraged),
        exposed: Boolean(boss.stunTimer > 0 || (om?.exposedTimer ?? 0) > 0),
        phaseFlash,
        phaseProgress: boss.phaseProgress,
        judgmentLane: om?.judgment?.lane ?? null,
        judgmentCharging: om?.judgment?.phase === 'charging',
      };
    }

    // VOLT-02 P2 双旋转磁电涡轮柱（严格读取引擎 podLeftX/Z & podRightX/Z！暴露态开壳/加速泄电）
    if (isVolt && (boss.phase === 2 || boss.phase === 'to_phase2')) {
      const podsData = [
        { x: boss.podLeftX ?? -2.4, z: boss.podLeftZ ?? boss.z + 1.2, broken: boss.capLeftBroken, flash: boss.capLeftHitFlash },
        { x: boss.podRightX ?? 2.4, z: boss.podRightZ ?? boss.z + 1.2, broken: boss.capRightBroken, flash: boss.capRightHitFlash },
      ];
      podsData.forEach((pd, i) => {
        const slot = voltPods[i]!;
        const isExposedPod = !pd.broken && boss.voltWindow === 'exposed' && boss.exposedLane === i;
        slot.root.visible = true;
        slot.root.position.set(pd.x, 1.85 + Math.sin(time * (isExposedPod ? 11 : 6) + i * 2) * (isExposedPod ? 0.18 : 0.12), pd.z);
        slot.body.material = pd.broken ? podCharredMat : podCopperMat;
        slot.stator.visible = slot.ring.visible = !pd.broken;
        slot.stator.rotation.y = time * (i ? -1 : 1) * (isExposedPod ? 8.5 : 4);
        slot.stator.scale.set(isExposedPod ? 1.22 : 1, isExposedPod ? 1.08 : 1, isExposedPod ? 1.22 : 1);

        slot.ring.rotation.z = time * (isExposedPod ? 10 : 5.5) * (i === 0 ? 1 : -1);
        const pulseScale = isExposedPod ? 1.12 + Math.sin(time * 22) * 0.08 : 1.0;
        slot.root.scale.setScalar(pd.broken ? 0.82 : pulseScale + pd.flash * 0.16);
        slot.tether.visible = !pd.broken;
        if (!pd.broken) {
          slot.tetherPos[0] = pd.x;
          slot.tetherPos[1] = 2.0;
          slot.tetherPos[2] = pd.z;
          slot.tetherPos[3] = boss.x;
          slot.tetherPos[4] = 3.2;
          slot.tetherPos[5] = boss.z;
          (slot.tether.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        }
      });
    } else {
      voltPods.forEach((p) => {
        p.root.visible = false;
        p.tether.visible = false;
      });
    }

    // OMNI v9.9 四重同心数据环 + 数据环独立封道收束脉冲 + Meta 假 S 级牌匾 + 实体红总电闸 + P4 OMNI Ω 奇点暴走
    if (isOmni) {
      const om = boss.omniOmega;
      const oj = om?.judgment;
      const ra = boss.ringAttack;
      const isOmegaPhase = boss.phase === 'to_phase4' || boss.phase === 4;
      const isBursting =
        (isOmegaPhase && oj?.phase === 'burst' && (oj.burstFlash ?? 0) > 0) ||
        (!isOmegaPhase && ra?.phase === 'burst' && (ra.burstFlash ?? 0) > 0);
      const isCharging =
        (isOmegaPhase && oj?.phase === 'charging') ||
        (!isOmegaPhase && ra?.phase === 'charging');
      const legacyCharging = !isOmegaPhase && !ra && boss.railTelegraphLane != null;
      const lane = isOmegaPhase
        ? isBursting || isCharging
          ? oj!.lane
          : null
        : isBursting
          ? ra!.lane
          : isCharging
            ? ra!.lane
            : legacyCharging
              ? boss.railTelegraphLane
              : null;
      const charge = isOmegaPhase
        ? isBursting
          ? 1 - (oj?.burstFlash ?? 0)
          : isCharging
            ? oj?.progress ?? 0
            : 0
        : isBursting
          ? 1 - (ra?.burstFlash ?? 0)
          : isCharging
            ? ra?.progress ?? 0
            : legacyCharging
              ? boss.railTelegraphProgress
              : 0;
      if (lane != null && ((boss.phase === 2 && !boss.masterSwitch) || boss.phase === 4)) {
        const { centerX, width } = getLaneHazardBounds(lane);
        const length = 5 - boss.z;
        const midZ = boss.z + length / 2;
        laneWarnMesh.visible = true;
        laneWarnMesh.position.set(centerX, 0.06, midZ);
        laneWarnMesh.scale.set(width, 1, length);
        updateTacticalWarning(
          laneWarnMat,
          isBursting ? 'omni_burst' : 'omni_ring',
          time,
          charge,
          isBursting ? 0 : isOmegaPhase ? (oj?.remainingSec ?? 0) : (1 - charge) * 1.2 * warningScale,
          length,
        );
      }
      const rings = boss.dataRings ?? [];
      const activeRing = boss.phase !== 'liberating' ? rings.find((r) => !r.broken) : undefined;
      const ringContract = isBursting
        ? 1 + ((isOmegaPhase ? oj?.burstFlash : ra?.burstFlash) ?? 0) * 0.16
        : isCharging || legacyCharging
          ? 1 - charge * 0.1
          : 1;
      for (let i = 0; i < dataRingMeshes.length; i += 1) {
        const rm = dataRingMeshes[i]!;
        if (isOmegaPhase && boss.phase !== 'liberating') {
          // OMNI Ω 第四阶段复用前 3 道同心环为高速逆旋奇点暴走光环（0 新增常驻 DrawCall！）
          if (i >= 3) {
            rm.mesh.visible = false;
            continue;
          }
          rm.mesh.visible = true;
          const speed = (i % 2 === 0 ? 1 : -1) * (2.6 + i * 1.15) * (om?.enraged ? 1.48 : 1.0);
          rm.mesh.position.set(boss.x, 3.65 + (boss.phase === 'to_phase4' ? boss.phaseProgress * 0.35 : 0), boss.z + 0.55 - i * 0.14);
          rm.mesh.rotation.z = time * speed + i * 1.1;
          const rageExpand = om?.enraged ? 1.09 + Math.sin(time * 18 + i) * 0.045 : 1.0;
          rm.mesh.scale.setScalar((1.05 + i * 0.06) * rageExpand * ringContract);
          continue;
        }
        const data = rings[i];
        if (!data || data.broken || boss.phase === 'liberating') {
          rm.mesh.visible = false;
          continue;
        }
        rm.mesh.visible = true;
        rm.mesh.position.set(0, 3.4, boss.z + 0.65);
        rm.mesh.rotation.z = data.angle;
        const baseScale = (1.45 + (i - (activeRing?.index ?? 0)) * 0.57) / rm.r;
        rm.mesh.scale.setScalar(baseScale * (activeRing?.index === i ? ringContract : 1));
      }

      if (activeRing && !isOmegaPhase) {
        const weakX = activeRing.weakNodeX;
        const weakY = 3.4 + Math.sin(activeRing.angle) * 1.45;
        ringWeakGroup.visible = true;
        ringWeakGroup.position.set(weakX, weakY, boss.z + 0.75);
        ringWeakGroup.rotation.z = activeRing.angle;
        ringWeakGroup.scale.setScalar(1 + Math.sin(time * 16) * 0.055 + activeRing.hitFlash * 0.22);
      } else {
        ringWeakGroup.visible = false;
      }

      const mp = boss.metaPlaque;
      if (mp && mp.active && !mp.shattered) {
        plaqueGroup.visible = true;
        plaqueGroup.position.set(0, 2.75 + Math.sin(time * 3.5) * 0.08, boss.z + 3.4);
        plaqueSeal.position.set(mp.sealX, -0.35, 0.26);
        plaqueSeal.rotation.y = time * 3.2;
        plaqueSeal.scale.setScalar(mp.swipeUnlocked ? 1.25 + Math.sin(time * 16) * 0.15 : 0.95);
        plaqueSealMat.color.setRGB(
          mp.swipeUnlocked ? 0.25 : 2.1,
          mp.swipeUnlocked ? 2.1 : 0.22,
          mp.swipeUnlocked ? 0.72 : 0.32,
        );
      } else {
        plaqueGroup.visible = false;
      }

      const sw = boss.masterSwitch;
      const pulled = sw?.pulled || sw?.phase === 'pulled' || boss.liberationBlend > 0;
      if (sw && boss.phase !== 'to_phase4' && boss.phase !== 4 && (sw.active || pulled)) {
        switchGroup.visible = true;
        switchGroup.position.set(sw.x, 0, sw.z);
        // P1-05：严格按引擎 MasterSwitch.phase 仅在 pulling/pulled 阶段压下拉杆，await_exit/await_displacement 保持直立！
        const effectivePull =
          pulled
            ? 1
            : sw.phase === 'pulling'
              ? Math.max(0, Math.min(1, sw.pullProgress))
              : 0;
        swLeverPivot.rotation.x = THREE.MathUtils.lerp(0.32, 2.14, effectivePull);
        swBeacon.scale.setScalar(1.0 + Math.sin(time * 10) * 0.16);
        swBeaconMat.color.setRGB(
          pulled ? 0.3 : 2.2,
          pulled ? 2.2 : 1.35,
          pulled ? 0.65 : 0.18,
        );
      } else {
        switchGroup.visible = false;
      }
    } else {
      dataRingMeshes.forEach((r) => {
        r.mesh.visible = false;
      });
      ringWeakGroup.visible = false;
      plaqueGroup.visible = false;
      switchGroup.visible = false;
    }
  };

  const syncMechanics = (mech: V2MechanicsView, time: number) => {
    // 1) Act 2 高压电弧带
    const acList = mech.arcConduits ?? [];
    for (let i = 0; i < conduits.length; i += 1) {
      const slot = conduits[i]!;
      const c = acList[i];
      if (!c || c.z < -54 || c.z > 8) {
        slot.mesh.visible = false;
        continue;
      }
      slot.mesh.visible = true;
      const bounds = getArcConduitBounds(c);
      slot.mesh.position.set((bounds.minX + bounds.maxX) * 0.5, 0.045, (bounds.minZ + bounds.maxZ) * 0.5);
      slot.mesh.scale.set(bounds.width, 1, bounds.length);
      const u = slot.mat.uniforms;
      u.uTime.value = time;
      u.uCut.value = c.state === 'cut';
      u.uActive.value = c.state === 'active';
      u.uCharge.value = c.state === 'warning' ? 1 - c.timer / 0.86 : 0;
    }

    for (const slot of empRings) {
      const age = (time - slot.start) / 0.5;
      slot.mesh.visible = age >= 0 && age < 1;
      if (!slot.mesh.visible) continue;
      slot.mesh.scale.setScalar(slot.radius * Math.min(1, age / 0.72));
      slot.mat.opacity = Math.min(0.85, (1 - age) * 2);
    }

    strokes.begin();
    rings.begin();
    arms.begin();
    for (const ghost of ghosts) ghost.visible = false;
    // 2.4) 精英与 Act 2/3 Boss 4 块实体可拆外挂重甲（80%/60%/40%/20% 逐块真消失，与 FX 飞甲 1:1 严格对齐，零新增 DrawCall）
    const activeBoss = latestActiveBoss;
    if (
      activeBoss &&
      activeBoss.active &&
      activeBoss.bossKind !== 'route01' &&
      typeof activeBoss.phase === 'number' &&
      activeBoss.maxHp > 0 &&
      !activeBoss.metaPlaque?.active &&
      !activeBoss.masterSwitch?.active
    ) {
      const hpRatio = activeBoss.hp / activeBoss.maxHp;
      const isOmega = activeBoss.bossKind === 'omni99' && activeBoss.phase === 4;
      const primaryPlate =
        activeBoss.bossKind === 'volt02'
          ? '#c87741'
          : activeBoss.bossKind === 'omni99'
            ? isOmega
              ? '#f5c65c'
              : '#eef3fa'
            : '#d4dfe8';
      const secondaryPlate =
        activeBoss.bossKind === 'volt02'
          ? '#478d89'
          : activeBoss.bossKind === 'omni99'
            ? isOmega
              ? '#ff335a'
              : '#d2ae6b'
            : '#465b70';
      const spanX = activeBoss.isActBoss ? 1.92 : 1.18;
      const baseY = activeBoss.isActBoss ? 2.2 : 1.62;
      const pw = activeBoss.isActBoss ? 0.82 : 0.56;
      const ph = activeBoss.isActBoss ? 0.62 : 0.46;
      const pd = 0.24;
      const bz = activeBoss.z - activeBoss.hitFlash * 0.18 + 0.44;
      const plates: ReadonlyArray<{ threshold: number; side: -1 | 1; dy: number; color: string }> = [
        { threshold: 0.8, side: -1, dy: -0.14, color: primaryPlate },
        { threshold: 0.6, side: 1, dy: -0.14, color: primaryPlate },
        { threshold: 0.4, side: -1, dy: 0.68, color: secondaryPlate },
        { threshold: 0.2, side: 1, dy: 0.68, color: secondaryPlate },
      ];
      for (const pl of plates) {
        if (hpRatio > pl.threshold) {
          arms.add(pl.color, activeBoss.x + pl.side * spanX, baseY + pl.dy, bz, pw, ph, pd, 0.08, -pl.side * 0.2, pl.side * 0.14);
        }
      }
    }
    // 2.5) VOLT-02 P1 铜质供电链路 & P2 暴露涡轮泄电弧（复用固定容量实例池，端点严格绑定真实活跃电网边界）
    if (voltVisualState) {
      const vs = voltVisualState;
      if (vs.phase === 1 && vs.voltWindow === 'powered' && vs.energizedLane != null) {
        const liveConduit = acList.find(
          (c) => c.lane === vs.energizedLane && c.state !== 'cut' && c.z > -50 && c.z < 6,
        );
        if (liveConduit) {
          const bounds = getArcConduitBounds(liveConduit);
          const cx = (bounds.minX + bounds.maxX) * 0.5;
          const leadZ = Math.max(vs.z + 1.2, Math.min(bounds.maxZ, bounds.minZ));
          const midZ = (bounds.minZ + bounds.maxZ) * 0.5;
          arc(copper, vs.x, 3.1, vs.z + 0.4, cx, 0.16, leadZ, time, 0.22, 6);
          arc(plasma, cx, 0.16, leadZ, cx, 0.12, midZ, time, 0.16, 6);
        }
      } else if (vs.phase === 2 && vs.voltWindow === 'exposed' && vs.exposedLane != null) {
        const left = vs.exposedLane === 0;
        const broken = left ? vs.capLeftBroken : vs.capRightBroken;
        if (!broken) {
          const px = left ? (vs.podLeftX ?? -2.4) : (vs.podRightX ?? 2.4);
          const pz = left ? (vs.podLeftZ ?? vs.z + 1.2) : (vs.podRightZ ?? vs.z + 1.2);
          arc(gold, px, 2.05, pz, vs.x, 3.15, vs.z + 0.3, time, 0.28, 6);
          rings.add(gold, px, 1.9, pz, 0.88 + Math.sin(time * 20) * 0.12, 0.88 + Math.sin(time * 20) * 0.12, 1, Math.PI / 2, 0, 0);
        }
      } else if (vs.phase === 3) {
        // VOLT-02 P3 暴走态：双翼过载放电弧 + 地面超频能量环，强化阶段视觉压迫
        for (const side of [-1, 1]) {
          arc(plasma, vs.x + side * 2.1, 3.6, vs.z + 0.2, vs.x + side * 3.45, 1.3 + Math.sin(time * 14 + side) * 0.45, vs.z + 1.3, time, 0.32, 5);
          arc(gold, vs.x + side * 1.4, 2.3, vs.z + 0.3, vs.x + side * 2.8, 0.2, vs.z + 1.9, time, 0.22, 4);
        }
        rings.add(plasma, vs.x, 0.14, vs.z + 0.4, 3.2 + Math.sin(time * 16) * 0.22, 3.2 + Math.sin(time * 16) * 0.22, 1, Math.PI / 2, 0, 0);
      }
      if (vs.phaseFlash > 0.06) {
        // VOLT-02 转阶段炸甲碎片飞散（复用 arms 实例化池，零额外 DrawCall）
        const tBurst = 1 - vs.phaseFlash;
        for (let k = 0; k < 6; k += 1) {
          const a = k * (Math.PI / 3) + 0.35;
          const dist = 1.2 + tBurst * 4.8;
          const y = Math.max(0.18, 2.8 + tBurst * 2.2 - tBurst * tBurst * 4.5);
          arms.add(k % 2 ? '#c87741' : '#354555', vs.x + Math.cos(a) * dist, y, vs.z + 0.6 + tBurst * 2.6, 0.72, 0.18, 0.56, tBurst * 7 + k, tBurst * 5, a);
        }
      }
    }

    // 2.6) OMNI Ω Phase 4 奇点暴走光弧、觉醒冲击与破甲飞散（复用既有 strokes/rings/arms 池）
    if (omniVisualState) {
      const ov = omniVisualState;
      if (ov.isOmega) {
        const ringCol = ov.exposed ? gold : omegaCrimson;
        rings.add(ringCol, ov.x, 0.16, ov.z + 0.4, 3.6 + Math.sin(time * 18) * 0.25, 3.6 + Math.sin(time * 18) * 0.25, 1, Math.PI / 2, 0, 0);
        if (ov.enraged || ov.isToP4) {
          rings.add(gold, ov.x, 0.22, ov.z + 0.4, 2.55 + Math.cos(time * 22) * 0.2, 2.55 + Math.cos(time * 22) * 0.2, 1, Math.PI / 2, 0, 0);
        }
        const arcCount = ov.enraged ? 4 : 2;
        for (let k = 0; k < arcCount; k += 1) {
          const side = k % 2 === 0 ? -1 : 1;
          const lift = k >= 2 ? 4.8 : 2.9;
          arc(
            ov.exposed ? gold : omegaCrimson,
            ov.x + side * 1.85,
            lift,
            ov.z + 0.4,
            ov.x + side * (3.15 + Math.sin(time * 12 + k) * 0.45),
            0.25 + (k % 2) * 0.6,
            ov.z + 1.8,
            time,
            ov.enraged ? 0.36 : 0.26,
            5,
          );
        }
        if (ov.judgmentCharging && ov.judgmentLane != null) {
          const targetX = ov.judgmentLane === 0 ? -1.76 : 1.76;
          arc(gold, ov.x, 3.4, ov.z + 0.5, targetX, 0.15, ov.z + 5.2, time, 0.28, 6);
        }
      }
      if (ov.phaseFlash > 0.06) {
        const tBurst = 1 - ov.phaseFlash;
        for (let k = 0; k < 6; k += 1) {
          const a = k * (Math.PI / 3) + 0.5;
          const dist = 1.4 + tBurst * 5.2;
          const y = Math.max(0.2, 3.1 + tBurst * 2.5 - tBurst * tBurst * 4.8);
          arms.add(k % 2 ? '#e4e8e7' : '#d2ae6b', ov.x + Math.cos(a) * dist, y, ov.z + 0.7 + tBurst * 2.8, 0.78, 0.2, 0.62, tBurst * 8 + k, tBurst * 6, a);
        }
      }
    }

    // 3) VOLT-02 球形闪电（消费 groundTime / locked / radius 表达接地进度、稳定锁定环与裂变双球警示）
    const blList = mech.ballLightnings ?? [];
    for (let i = 0; i < balls.length; i += 1) {
      const slot = balls[i]!;
      const b = blList[i];
      if (!b) {
        slot.group.visible = false;
        continue;
      }
      slot.group.visible = true;
      slot.group.position.set(b.x, 1.35 + Math.sin(time * 16 + b.id) * 0.14, b.z);
      slot.group.scale.setScalar(Math.max(0.75, b.radius * 1.15));
      const rad = slot.group.scale.x * 0.75;
      const groundRatio = Math.min(1, Math.max(0, (b.groundTime ?? 0) / 0.8));
      const isSplitBall = b.locked && b.radius >= 1.65;
      const arcTint = isSplitBall ? splitCrimson : b.locked ? gold : plasma;
      for (let j = 0; j < 6; j++) {
        const a = time * 5 + j * Math.PI / 3;
        const next = a + Math.PI / 3;
        const y = slot.group.position.y;
        arc(arcTint, b.x + rad * Math.cos(a), y + rad * Math.sin(a), b.z,
          b.x + rad * Math.cos(next), y + rad * Math.sin(next), b.z, time, 0.19, 3);
      }
      // 地面接地进度环 / 锁定环：未锁定时由青渐变炽金收束，锁稳后定型金环，未稳裂变双球显示双层红金警示环
      if (b.locked) {
        const ringCol = isSplitBall ? splitCrimson : gold;
        rings.add(ringCol, b.x, 0.09, b.z, b.radius, b.radius, 1, Math.PI / 2, 0, 0);
        if (isSplitBall) {
          rings.add(gold, b.x, 0.12, b.z, b.radius * 0.68, b.radius * 0.68, 1, Math.PI / 2, 0, 0);
        }
      } else {
        const progressRadius = b.radius * (1.35 - groundRatio * 0.45);
        rings.add(groundRatio >= 0.7 ? gold : plasma, b.x, 0.08, b.z, progressRadius, progressRadius, 1, Math.PI / 2, 0, 0);
        if (groundRatio > 0.08) {
          arc(groundRatio >= 0.7 ? gold : plasma, b.x, slot.group.position.y - 0.35, b.z, b.x, 0.08, b.z, time, 0.12 * (1 - groundRatio * 0.5), 4);
        }
      }
      slot.coreMat.color.setRGB(
        isSplitBall ? 2.45 : b.locked ? 2.1 : 0.45 + groundRatio * 1.1,
        isSplitBall ? 0.52 : b.locked ? 1.55 : 2.05 - groundRatio * 0.25,
        isSplitBall ? 0.48 : b.locked ? 0.35 : 2.65 - groundRatio * 1.6,
      );
    }

    // 4) VOLT-02 P3 雷暴落雷预警圈、地面分叉电纹、垂直贯穿雷柱与余波电灼痕迹
    const stList = mech.stormZones ?? [];
    for (let i = 0; i < stormSlots.length; i += 1) {
      const slot = stormSlots[i]!;
      const sz = stList[i];
      if (!sz) {
        slot.group.visible = false;
        continue;
      }
      slot.group.visible = true;
      slot.group.position.set(sz.x, 0, sz.z);
      const rad = Math.max(1.0, sz.radius);
      slot.group.scale.set(rad, 1, rad);
      slot.inner.scale.setScalar(sz.struck ? 1 : Math.max(0.12, Math.min(1, sz.progress)));
      slot.outerMat.opacity = sz.struck
        ? Math.max(0.18, (2.35 - sz.progress) / 1.35 * 0.75)
        : 0.55 + 0.35 * Math.sin(time * 28 + sz.id);
      slot.innerMat.opacity = sz.struck
        ? Math.max(0.08, (2.35 - sz.progress) / 1.35 * 0.34)
        : 0.22 + sz.progress * 0.2;
      if (!sz.struck) {
        // 外圈保留真实半径，双层断角向落点收拢，并沿地面铺开 4 道分叉电纹
        for (const s of [-1, 1]) for (const d of [-1, 1]) for (const layer of [0, 1]) {
          const r = rad * (.88 - .64 * sz.progress - layer * .1);
          const tint = layer ? '#fff' : '#ffb430';
          strokes.add(tint, sz.x + s * r, .12, sz.z + d * r * .72, .065, .065, r * .56);
          strokes.add(tint, sz.x + s * r * .72, .12, sz.z + d * r, r * .56, .065, .065);
        }
        const veinLen = rad * (0.28 + 0.64 * sz.progress);
        for (let k = 0; k < 4; k++) {
          const a = k * (Math.PI / 2) + 0.42 + sz.id * 0.7;
          arc(plasma, sz.x, 0.08, sz.z, sz.x + Math.cos(a) * veinLen, 0.08, sz.z + Math.sin(a) * veinLen, time, 0.14, 3);
        }
      }
      if (sz.struck) {
        if (sz.progress < 1.48) {
          arc(plasma, sz.x, 15, sz.z, sz.x, 0.05, sz.z, time, 0.62, 14);
          arc(plasma, sz.x, 8, sz.z, sz.x + rad * 0.71, 2, sz.z, time, 0.38, 8);
        }
        // 余波持续期间在地面保留电灼跳闪弧与外沿电圈，提醒玩家勿提前踩回
        for (let k = 0; k < 3; k++) {
          const a = time * 4 + k * ((Math.PI * 2) / 3) + sz.id;
          arc(gold, sz.x + Math.cos(a) * rad * 0.25, 0.09, sz.z + Math.sin(a) * rad * 0.25,
            sz.x + Math.cos(a + 0.9) * rad * 0.85, 0.14, sz.z + Math.sin(a + 0.9) * rad * 0.85, time, 0.16, 3);
        }
      }
    }

    for (const r of mech.activeRelays) {
      const p = r.progress;
      const sweep = 1 - 46 * p;
      if (r.hero === 'achi') {
        ghosts.forEach((ghost, i) => {
          ghost.visible = true;
          ghost.position.set(r.x - 0.74 + p * 2.2 - i * 0.21, 0.19, sweep + i * 1.54);
        });
        for (const s of [-1, 1]) {
          strokes.add(plasma, r.x + s * 0.61, 0.07, sweep + 4.2, 0.13, 0.05, 9.7, 0, -0.05);
          strokes.add('#ffffff', r.x + s * 0.82, 0.14, sweep + 2.7, 0.052, 0.07, 6.4, 0, -0.05);
        }
      } else if (r.hero === 'linggong') {
        const span = 2.73 * THREE.MathUtils.smoothstep(p, 0, 0.17);
        for (const s of [-1, 1]) for (let k = 0; k < 4; k++)
          rings.add(k % 2 ? '#e3914a' : plasma, s * span, 0.69 + k * 0.36, r.z,
            0.71, 0.71, 0.84, Math.PI / 2, 0, 0);
        // 跟随受接力麻痹的存活单位，敌兵死亡后移出链路。
        let x = span, z = r.z;
        if (p < 1.8 / 2.2) for (const enemy of mech.enemies ?? []) {
          if (enemy.dead || !enemy.stunTimer || enemy.z < -56) continue;
          arc(plasma, x, 1.17, z, enemy.x, 1.17, enemy.z, time, 0.42, 7);
          x = enemy.x;
          z = enemy.z;
        }
      } else if (r.hero === 'tieshu') {
        const close = THREE.MathUtils.smoothstep(p, 0, 0.16) - THREE.MathUtils.smoothstep(p, 0.7, 1);
        for (const s of [-1, 1]) {
          const x = s * (4.65 - 2.09 * close);
          arms.add('#38485d', s * 4.21, 2.12, r.z, 0.78, 4.25, 1.1);
          arms.add('#f3b42a', (x + s * 4.2) / 2, 2.65, r.z, 2.94, 0.55, 0.84, 0, 0, s * (1.17 - 0.65 * close));
          arms.add('#273747', x, 1.56, r.z, 1.12, 1.47, 1.33);
          arms.add('#ffbc23', x, 1.82, r.z, 1.23, 0.48, 1.42);
          if (p > 0.16) for (let k = 0; k < 3; k++)
            strokes.add(gold, x + s * (k - 1) * 0.28, 1.34, r.z - ((p - 0.16) * 102 + k * 9) % 27,
              0.13, 0.12, 3.2);
        }
      } else {
        for (let k = 0; k < 3; k++) {
          const z = sweep + k * 2.93;
          const radius = 2.42 + p * 2;
          rings.add(k === 1 ? gold : '#ff7723', 0, 0.58, z, radius, radius * 0.6, 1, -0.42, 0, 0);
          for (const s of [-1, 1])
            strokes.add(gold, s * (2.4 + Math.sin(time * 14 + k)), 1.4 + Math.sin(k + time * 17), z,
              0.46, 0.09, 0.12, 0, 0, s * time * 6);
        }
      }
    }
    strokes.end();
    rings.end();
    arms.end();

    // 6) SQ-02 凌工浮游电弧无人机
    const drone = mech.arcDrone;
    if (drone && drone.active) {
      arcDroneGroup.visible = true;
      const dy = 2.05 + Math.sin(time * 7.5) * 0.16;
      arcDroneGroup.position.set(drone.x, dy, drone.z);
      droneRing.rotation.z = time * 6.2;
      droneBody.rotation.y = -time * 3.4;
      droneArcLine.visible = true;
      droneArcPos[0] = drone.x;
      droneArcPos[1] = dy;
      droneArcPos[2] = drone.z;
      droneArcPos[3] = drone.aimX;
      droneArcPos[4] = 1.1;
      droneArcPos[5] = drone.aimZ;
      (droneArcLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else {
      arcDroneGroup.visible = false;
      droneArcLine.visible = false;
    }
  };

  const setEnvironment = (liberationWarmth: number, fogColor: THREE.Color, time: number) => {
    mainMat.uniforms.uLiberationWarmth!.value = liberationWarmth;
    mainMat.uniforms.uFogColor!.value.copy(fogColor);
    mainMat.uniforms.uTime!.value = time;
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { group, syncEncounter, syncMechanics, triggerEmp, setEnvironment, dispose };
}
