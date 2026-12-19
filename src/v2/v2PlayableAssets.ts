import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ActId, PlayableSquadId } from '../content/campaign';
import type { EnemyHitMotion } from './v2PlayableFx';
import type { CombatDamageFeedback, DamageFeedbackKind, ProtectionKind } from '../engine/combatFeedback';
import {
  LANE_X,
  PLAYER_Z,
  TURRET_BASE_SCALE,
  TURRET_BARREL_X,
  TURRET_HEAD_Y,
  TURRET_BARREL_TIP_Z,
  computeTurretAimYaw,
  getLaneHazardBounds,
  getMechUnitCenterX,
  getBossShieldProtectionSide,
  type M1Snapshot,
  type M1Afterimage,
  type M1BossState,
  type M1Enemy,
  type M1Gate,
  type M1Prop,
  type M1Turret,
} from '../engine/m1Prototype';
import { laneOf } from '../engine/encounters/arena';
import { IndustrialBatch, createEnvironmentKit, addFreightContainer, MovingParts } from './v2EnvironmentKit';
import type { SimEvent } from '../engine/types';
import { GeometryBatcher, type V2MaterialKey, type V2Materials } from './v2Models';
import { createHologramGateMaterial, createTacticalWarningMaterial, updateTacticalWarning } from './v2Shaders';
import { createHd2dSpriteMaterial, createInstancedHd2dSpriteMaterial, type Hd2dSpritePack } from './v2Hd2d';
import { createComicPuffTexture, createGateDigitBadgeTexture, createGateTypographyTexture } from './v2Textures';

const TILE_BAYS = 3;
const BAY_LEN = 8.8;
export const CORRIDOR_TILE_LENGTH = TILE_BAYS * BAY_LEN; // 26.4m

/**
 * 1. 无缝循环滚动的第 1 章「404 物流枢纽审查廊」大合批瓦片组（3 块 26.4m 巨构瓦片蛙跳前滚，总长 79.2m）：
 * - 每块瓦片所有建筑按材质合并，3 块共享同一套 GPU 几何体缓冲，极致省显存与 DrawCalls！
 */
export interface ScrollingCorridorRig {
  group: THREE.Group;
  update: (scrollDistance: number, progress?: number) => void;
  dispose: () => void;
}

export function createScrollingCorridorRig(
  mats: V2Materials,
  serverLedMat: THREE.Material,
  scanGridMat: THREE.Material,
  shaftMat: THREE.Material,
): ScrollingCorridorRig {
  const batch = new GeometryBatcher();
  const tmpGeos: THREE.BufferGeometry[] = [];
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  tmpGeos.push(unitBox, unitCyl);

  const serverLedGeos: THREE.BufferGeometry[] = [];
  const scanGridGeos: THREE.BufferGeometry[] = [];
  const shaftGeos: THREE.BufferGeometry[] = [];
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();

  const pushPlane = (
    target: THREE.BufferGeometry[],
    w: number,
    h: number,
    pos: [number, number, number],
    rot: [number, number, number],
  ) => {
    const p = new THREE.PlaneGeometry(w, h);
    tmpE.set(rot[0], rot[1], rot[2]);
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), tmpQ, new THREE.Vector3(1, 1, 1));
    p.applyMatrix4(tmpM);
    target.push(p);
  };

  for (let i = 0; i < TILE_BAYS; i += 1) {
    const zBase = -i * BAY_LEN;
    for (const side of [-1, 1] as const) {
      // 机柜面板朝内突出，冷却管只走两侧装配槽。中景横梁让出服务器灯阵。
      const z = zBase - 4.4;
      batch.add(unitBox, 'concreteDark', [side * 7.2, 7.1, z], undefined, [2.1, 15.2, 8.8]);
      batch.add(unitBox, 'concrete', [side * 5.87, 6.92, zBase], undefined, [1.77, 14.76, 1.42]);
      batch.add(unitBox, 'aiHazard', [side * 4.95, 1.9, zBase], undefined, [0.13, 1.18, 1.37]);
      batch.add(unitBox, 'gunmetal', [side * 5.7, 5.64, z], undefined, [1.45, 11.3, 6.8]);
      for (const k of [-1, 1]) {
        const pz = z + k * 3.56;
        batch.add(unitCyl, 'concrete', [side * 4.81, 6.1, pz], undefined, [0.45, 12.3, 0.45]);
        for (const y of [1.4, 4.5, 7.6, 10.7])
          batch.add(unitCyl, 'glowCyan', [side * 4.81, y, pz], undefined, [0.54, 0.16, 0.54]);
      }
      for (const y of [3.42, 7.91]) {
        batch.add(unitBox, 'concrete', [side * 4.91, y, z], undefined, [0.45, 4.24, 6.09]);
        batch.add(unitBox, 'obsidian', [side * 4.65, y, z], undefined, [0.18, 3.58, 5.55]);
        pushPlane(serverLedGeos, 5.32, 3.23, [side * 4.54, y, z], [0, -side * Math.PI / 2, 0]);
        for (const row of [-1, 0, 1]) {
          batch.add(unitBox, 'gunmetal', [side * 4.51, y + row * 1.06, z], undefined, [0.12, 0.17, 5.52]);
          batch.add(unitBox, 'glowRed', [side * 4.42, y + row * 1.06, z + 1.12], undefined, [0.06, 0.09, 2.54]);
        }
      }
      // 低矮混凝土跑道防撞护栏 + 嵌入式安全光条
      batch.add(unitBox, 'concrete', [side * 3.92, 0.28, zBase - 2.2], [0, 0, 0], [0.56, 0.56, 8.85]);
      batch.add(unitBox, 'obsidian', [side * 3.74, 0.59, zBase - 2.2], [0, 0, 0], [0.24, 0.08, 8.85]);
      batch.add(unitBox, i % 2 === 0 ? 'glowCyan' : 'glowOrange', [side * 3.63, 0.34, zBase - 0.6], [0, 0, 0], [0.035, 0.045, 1.4]);
      batch.add(unitBox, 'glowRed', [side * 3.63, 0.34, zBase - 4.6], [0, 0, 0], [0.035, 0.04, 2.0]);

      if (i === 1) {
        pushPlane(scanGridGeos, 5.35, 3.51, [side * 4.38, 3.42, z], [0, -side * Math.PI / 2, 0]);
      }
    }
  }

  // 每块瓦片顶置 1 座高空镂空工业龙门吊拱梁（y = 14.2，在监视巨球之上，滚动时掠过视野上方极富速度感！）
  const gy = 14.4;
  const gz = -13.2;
  batch.add(unitBox, 'obsidian', [0, gy, gz], [0, 0, 0], [10.4, 0.28, 0.62]);
  batch.add(unitBox, 'obsidian', [0, gy + 0.72, gz], [0, 0, 0], [10.4, 0.34, 0.68]);
  for (let sx = -4.0; sx <= 4.0; sx += 1.6) {
    batch.add(unitBox, 'gunmetal', [sx, gy + 0.36, gz], [0, 0, 0.62], [0.1, 0.9, 0.2]);
    batch.add(unitBox, 'gunmetal', [sx, gy + 0.36, gz], [0, 0, -0.62], [0.1, 0.9, 0.2]);
  }
  pushPlane(shaftGeos, 4.8, 16.5, [-0.5, 6.8, -11.0], [0, 0.14, -0.22]);

  tmpGeos.forEach((g) => g.dispose());

  // 三块瓦片只相差固定的 Z 偏移。实例矩阵只写一次，滚动时只平移父节点。
  const group = new THREE.Group();
  const base = batch.buildGroup(mats, new Set<V2MaterialKey>(), mats.comicInk ? 0.036 : 0);
  const attachPlane = (list: THREE.BufferGeometry[], mat: THREE.Material) => {
    const merged = mergeGeometries(list, false);
    list.forEach(g => g.dispose());
    if (!merged) return;
    base.group.add(new THREE.Mesh(merged, mat));
    base.geometries.push(merged);
  };
  attachPlane(serverLedGeos, serverLedMat);
  attachPlane(scanGridGeos, scanGridMat);
  attachPlane(shaftGeos, shaftMat);

  const batches: THREE.InstancedMesh[] = [];
  for (const mesh of base.group.children) {
    if (!(mesh instanceof THREE.Mesh)) continue;
    const strip = new THREE.InstancedMesh(mesh.geometry, mesh.material, 3);
    strip.receiveShadow = mesh.receiveShadow;
    for (let i = 0; i < 3; i++) strip.setMatrixAt(i, tmpM.makeTranslation(0, 0, -i * CORRIDOR_TILE_LENGTH));
    batches.push(strip);
    group.add(strip);
  }
  const update = (scrollDistance: number, progress = 0) => {
    const mod = ((scrollDistance % CORRIDOR_TILE_LENGTH) + CORRIDOR_TILE_LENGTH) % CORRIDOR_TILE_LENGTH;
    group.position.z = 12 + mod;
    group.scale.y = 1 - progress * .12;
  };
  update(0);
  const dispose = () => {
    batches.forEach(mesh => mesh.dispose());
    base.geometries.forEach(geo => geo.dispose());
  };
  return { group, update, dispose };
}

/**
 * 2. SQ-00 离线工程班合体大杀器：蓝金重装手操工业机甲（最多同屏 2 台，含背部大红实体总闸开关 + 双联穿甲重炮 + 空降着地演出！）
 */
export interface EngineerMechRig {
  group: THREE.Group;
  triggerDrop: (mechCount: number) => void;
  triggerDowngrade: (playerX: number) => void;
  update: (time: number, dt: number, playerX: number, playerTilt: number, mechCount: number, recoilPulse?: number) => void;
  setEnvironment: (liberationWarmth: number, fogColor: THREE.Color, time: number) => void;
  dispose: () => void;
}

export function createEngineerMechRig(mats: V2Materials, hd2d: Hd2dSpritePack): EngineerMechRig {
  const group = new THREE.Group();
  // 机甲立绘以脚底为原点，肩甲和底盘共用同一组装高度。
  const mechGeo = new THREE.PlaneGeometry(2.78, 2.78);
  mechGeo.translate(0, 2.78 * 0.45, 0);
  const shadowGeo = new THREE.PlaneGeometry(2.35, 1.75);
  shadowGeo.rotateX(-Math.PI / 2);
  const armor = new MovingParts(group, 'MechArmor', 36, new THREE.BoxGeometry());
  const glow = new MovingParts(group, 'MechPower', 36, new THREE.BoxGeometry(), true);
  const jets = new MovingParts(group, 'MechExhaust', 8, new THREE.ConeGeometry(0.13, 1, 6), true);
  const slots = Array.from({ length: 2 }, () => {
    const mat = createHd2dSpriteMaterial({ map: hd2d.mechHero, emissiveMode: 'auto', emissiveBoost: 0.92 });
    const sprite = new THREE.Mesh(mechGeo, mat);
    sprite.name = 'MechBody';
    const shadow = new THREE.Mesh(shadowGeo, mats.contactShadow);
    shadow.layers.set(1);
    group.add(sprite, shadow);
    return { sprite, shadow, mat, assembly: 1 };
  });
  const breakdownMat = createHd2dSpriteMaterial({ map: hd2d.mechHero, transparent: true });
  breakdownMat.forceSinglePass = true;
  const wreck = new THREE.Mesh(mechGeo, breakdownMat);
  wreck.visible = false;
  group.add(wreck);
  wreck.name = 'MechWreck';
  let breakdownX = 0;
  let breakdown = 1;
  let lastRecoil = 0;
  let firedSide = 1;
  const hot = new THREE.Color(2.8, 1.7, 0.54);
  const blue = new THREE.Color(0.36, 1.88, 2.65);
  const ramp = THREE.MathUtils.smoothstep;
  const triggerDrop = (count: number) => {
    if (count) slots[count - 1].assembly = 0;
    breakdown = 1;
  };
  const triggerDowngrade = (x: number) => {
    breakdownX = x;
    breakdown = 0;
  };

  // 两台机甲和解体零件共用三批实例。合体顺序为定位、合拢、压缩、通电、排气。
  function components(x: number, y: number, p: number, recoil: number, release = 0) {
    const detached = ramp(release, 0.15, 0.95);
    const open = 1 - ramp(p, 0.12, 0.54);
    // 常规态贴齐机甲立绘外肩与背部轮廓（避免粗大几何体遮挡 HD-2D 机身主体），解体时再向外抛飞。
    const z = PLAYER_Z - 0.14 + detached * 0.42;
    const powered = p > 0.74 && release < 0.32;
    for (const s of [-1, 1]) {
      if (p < 0.52) {
        glow.add(blue, x + s * 1.28, 0.06, PLAYER_Z + 0.15, 0.07, 0.06, 1.65);
        glow.add(blue, x + s * 1.04, 0.06, PLAYER_Z - 0.65, 0.51, 0.06, 0.09);
      }
      if (p < 0.12) continue;
      const kick = s === firedSide ? recoil : 0;
      const ax = x + s * (1.16 + open * 1.15 + detached * 1.56);
      const ay = y + 1.98 + open * 0.32 - detached ** 2 * 2.25 - kick * 0.12;
      const az = z + kick * 0.44;
      const twist = -s * (0.14 + detached * 1.94);
      armor.add('#162d49', ax, ay, az, 0.44, 0.36, 0.56, kick * 0.35, 0, twist);
      armor.add('#efaa36', ax, ay + 0.08, az + 0.18, 0.38, 0.22, 0.32, 0, 0, twist);
      armor.add('#6487a3', ax, ay + 0.18, az - 0.34, 0.18, 0.22, 0.94, -0.18 + kick * 0.38, 0, twist);
      if (release > 0.62) continue;
      const base = x + s * (0.64 + open * 0.72);
      armor.add('#294a65', base, 0.32, z - 0.04 + open * 0.85, 0.44, 0.3, 0.54, 0, 0, -s * 0.08);
      armor.add('#99adba', x + s * 0.34, y + 1.12, z - 0.08, 0.14, 0.42, 0.22);
      if (powered) {
        jets.add(blue, base, 0.28, PLAYER_Z + 0.48, 0.86, 0.66 + recoil * 0.62, 0.86, Math.PI / 2);
        if (recoil > 0) jets.add(hot, x + s * 0.42, y + 0.95, PLAYER_Z + 0.28, 0.86, recoil * 1.15, 0.86, 1.94);
        if (p < 1) glow.add(blue, x + s * (1.1 + 6 * (p - 0.74)), 0.15, PLAYER_Z + 0.15, 0.86, 0.1, 0.25);
      }
    }
    if (p < 0.12 || release > 0.72) return;
    armor.add('#152437', x, y + 1.32, z - 0.12, 0.44, 0.56, 0.22);
    glow.add(release > 0 && powered ? hot : powered ? blue : '#32405a', x, y + 1.32, z + 0.02, 0.36, 0.44, 0.07);
    const eject = ramp(release, 0.1, 0.56);
    glow.add(powered || eject ? '#ff2b24' : '#792327', x, y + 1.42 + eject * 1.26, PLAYER_Z + 0.14 + eject,
      0.24, 0.38, 0.12, (1 - p) - eject * 3.2);
  }

  const update: EngineerMechRig['update'] = (time, dt, playerX, tilt, count, recoil = 0) => {
    armor.begin();
    glow.begin();
    jets.begin();
    if (recoil > lastRecoil) firedSide *= -1;
    lastRecoil = recoil;
    breakdown = Math.min(1, breakdown + dt / 0.48);
    wreck.visible = breakdown < 1;
    if (wreck.visible) {
      const off = ramp(breakdown, 0.34, 0.86);
      breakdownMat.uniforms.uMap.value = hd2d.mechHero;
      breakdownMat.uniforms.uCharred.value = off;
      breakdownMat.uniforms.uAlpha.value = 1 - off;
      wreck.position.set(breakdownX, -off * 0.45, PLAYER_Z - off * 0.6);
      components(breakdownX, 0, 1, 0, breakdown);
    }
    slots.forEach((slot, i) => {
      const { mat, sprite, shadow } = slot;
      mat.uniforms.uMap.value = hd2d.mechHero;
      shadow.visible = i < count;
      if (i >= count) {
        sprite.visible = false;
        return;
      }
      const p = slot.assembly = Math.min(1, slot.assembly + dt / 0.42);
      sprite.visible = p >= 0.12;
      const wx = getMechUnitCenterX(playerX, i, count);
      const compression = ramp(p, 0.43, 0.59) - ramp(p, 0.59, 0.78);
      const y = (1 - ramp(p, 0.22, 0.56)) * 1.48 + Math.abs(Math.sin(time * 6.4 + i)) * 0.072;
      sprite.position.set(wx, y, PLAYER_Z + recoil * 0.09);
      sprite.scale.set(1 + compression * 0.12, 1 - compression * 0.24 - recoil * 0.04, 1);
      sprite.rotation.set(-0.18 + recoil * 0.08, 0, tilt * 0.52);
      shadow.position.set(wx + 0.18, 0.02, PLAYER_Z + 0.14);
      components(wx, y - compression * 0.37, p, recoil);
    });
    armor.end();
    glow.end();
    jets.end();
  };

  const materials = [...slots.map(s => s.mat), breakdownMat];
  const setEnvironment: EngineerMechRig['setEnvironment'] = (warmth, fog, time) => {
    for (const m of materials) {
      m.uniforms.uLiberationWarmth.value = warmth;
      m.uniforms.uFogColor.value.copy(fog);
      m.uniforms.uTime.value = time;
    }
  };
  const dispose = () => {
    for (const resource of [armor, glow, jets, mechGeo, shadowGeo, ...materials]) resource.dispose();
  };
  return { group, triggerDrop, triggerDowngrade, update, setEnvironment, dispose };
}

/**
 * 3. 可复用动态全息闸门池（最多 6 扇，含实时 3D 覆写充能条、受击抖动、红→蓝翻门贴图热切换）
 */
// 角标共用一组实例，只有当前引擎允许命中的部件才绘制。深色外沿保证白色场景中的对比度。
export function createTargetBrackets(parent: THREE.Group) {
  const parts = new MovingParts(parent, 'TargetBrackets', 16 * 16, new THREE.BoxGeometry(), true);
  const mat = parts.mesh.material as THREE.MeshBasicMaterial;
  mat.fog = false;
  function mark(x: number, y: number, z: number, r: number) {
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      for (const outline of [true, false]) {
        const width = outline ? .136 : .079;
        const depth = z + (outline ? 0 : .06);
        const color = outline ? '#0b172b' : '#ffffff';
        parts.add(color, x + sx * r, y + sy * r * .78, depth, width, .44 * r + width, .05);
        parts.add(color, x + sx * r * .78, y + sy * r, depth, .44 * r + width, width, .05);
      }
    }
  }
  function sync(s: M1Snapshot) {
    parts.begin();
    for (const p of s.props) {
      if (p.kind === 'breaker_switch' && !p.destroyed && p.z > -38 && p.z < 4 &&
          s.arcConduits.some(c => c.breakerId === p.id && c.state !== 'cut')) mark(p.x, 1.02, p.z + .78, .86);
    }
    const b = s.boss;
    if (b?.active && typeof b.phase === 'number') {
      if (b.bossKind === 'route01' && b.phase === 2) {
        const shield = getBossShieldProtectionSide(b);
        if (!b.capLeftBroken && shield !== 'left') mark(b.x - 2.34, 1.96, b.z + .83, .65);
        if (!b.capRightBroken && shield !== 'right') mark(b.x + 2.34, 1.96, b.z + .83, .65);
      }
      if (b.voltWindow === 'exposed' && b.exposedLane != null) {
        const left = b.exposedLane === 0;
        if (b.phase !== 2) mark(LANE_X[b.exposedLane], 2.6, b.z + 1.1, .89);
        else if (!(left ? b.capLeftBroken : b.capRightBroken)) {
          mark(left ? b.podLeftX! : b.podRightX!, 1.85, (left ? b.podLeftZ! : b.podRightZ!) + 1.23, .93);
        }
      }
      const e = b.eliteState;
      if (e?.weakpointExposed || (e?.variant === 'elite_1_2_crusher_rig' && e.telegraphProgress != null))
        mark(e.weakpointX, 2.25, b.z + 1.46, .63);
      const ring = b.dataRings?.find(r => !r.broken);
      if (ring) mark(ring.weakNodeX, 3.4 + Math.sin(ring.angle) * 1.45, b.z + 1.3, .54);
      if (b.bossKind === 'omni99' && b.phase === 4 && b.omniOmega && (b.stunTimer > 0 || b.omniOmega.exposedTimer > 0)) {
        mark(b.x, 3.55, b.z + 1.35, 1.08);
      }
    }
    parts.end();
  }
  return { sync, dispose: () => parts.dispose() };
}

interface GateSlot {
  group: THREE.Group;
  mat: THREE.ShaderMaterial;
  badgeMesh: THREE.Mesh;
  badgeMat: THREE.MeshBasicMaterial;
  chargeBar: THREE.Mesh;
  lastKey: string;
}

export interface DynamicGatePool {
  group: THREE.Group;
  sync: (gates: readonly M1Gate[], time: number) => void;
  dispose: () => void;
}

export function createDynamicGatePool(
  mats: V2Materials,
  crackTex: THREE.Texture | null = null,
  maxSlots = 6,
): DynamicGatePool {
  const group = new THREE.Group();
  const gateW = 3.16;
  const gateH = 2.66;
  const slots: GateSlot[] = [];
  // 一组由文字和数值两张贴图组成。每帧按可见顺序刷新 LRU，避免淘汰仍在绘制的门。
  const cache = new Map<string, { tex: THREE.CanvasTexture; badgeTex: THREE.CanvasTexture }>();
  const capacity = Math.max(48, maxSlots);
  function release(key: string) {
    const pair = cache.get(key)!;
    pair.tex.dispose();
    pair.badgeTex.dispose();
    cache.delete(key);
    for (const slot of slots) {
      if (slot.lastKey !== key) continue;
      slot.lastKey = '';
      slot.mat.uniforms.uTextTex.value = null;
      slot.badgeMat.map = null;
    }
  }
  const sharedGeos: THREE.BufferGeometry[] = [];

  const frames = new MovingParts(group, 'DiverterFrames', maxSlots * 20, new THREE.BoxGeometry());
  const paneGeo = new THREE.PlaneGeometry(gateW, gateH);
  const badgeGeo = new THREE.PlaneGeometry(gateW * 0.84, gateH * 0.44);
  const fillGeo = new THREE.BoxGeometry(1, 0.06, 0.07);
  fillGeo.translate(0.5, 0, 0);
  sharedGeos.push(paneGeo, badgeGeo, fillGeo);

  for (let i = 0; i < maxSlots; i += 1) {
    const sg = new THREE.Group();
    sg.visible = false;

    const mat = createHologramGateMaterial(false, null, crackTex);
    mat.forceSinglePass = true;
    const pane = new THREE.Mesh(paneGeo, mat);
    pane.position.set(0, gateH * 0.5 + 0.28, 0);
    sg.add(pane);

    // 独立防遮挡数字标牌层（P1-13）：决策窗内 renderOrder=80+、depthTest=false，爆烟/敌尸/闪光绝不遮挡门值！
    const badgeMat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    const badgeMesh = new THREE.Mesh(badgeGeo, badgeMat);
    badgeMesh.position.set(0, gateH * 0.5 + 0.58, 0.08);
    badgeMesh.renderOrder = 85;
    sg.add(badgeMesh);

    const chargeBar = new THREE.Mesh(fillGeo, mats.glowCyan);
    chargeBar.position.set(-(gateW - 0.34) * 0.5, 0.11, 0.19);
    chargeBar.layers.set(1);
    sg.add(chargeBar);

    group.add(sg);
    slots.push({ group: sg, mat, badgeMesh, badgeMat, chargeBar, lastKey: '' });
  }

  // 每个门独立的机械靶牌后仰弹簧与跳字弹跳状态（纯表现，不污染门槽复用）
  const gateSprings = new Map<
    number,
    { angle: number; vel: number; prevHitFlash: number; prevValue: number; stepPop: number }
  >();
  let lastGateSyncTime = -1;

  const sync = (gates: readonly M1Gate[], time: number) => {
    const dt = lastGateSyncTime >= 0 && time >= lastGateSyncTime ? Math.min(0.05, time - lastGateSyncTime) : 1 / 60;
    if (time < lastGateSyncTime) gateSprings.clear();
    lastGateSyncTime = time;
    frames.begin();
    let idx = 0;
    const seenGateIds = new Set<number>();
    for (const g of gates) {
      if (g.consumed || g.z < -56 || g.z > 5.5) continue;
      if (idx >= slots.length) break;
      const slot = slots[idx]!;
      idx += 1;
      slot.group.visible = true;
      seenGateIds.add(g.id);

      let spr = gateSprings.get(g.id);
      if (!spr) {
        spr = { angle: 0, vel: 0, prevHitFlash: g.hitFlash, prevValue: g.value, stepPop: 0 };
        gateSprings.set(g.id, spr);
      }
      // 每次受击脉冲沿底轴向后猛踢门板，弹簧回弹还原实体翻牌铁靶质感
      if (g.hitFlash > spr.prevHitFlash + 0.04) {
        spr.vel = Math.max(-4.6, spr.vel - 2.35);
      }
      if (g.value !== spr.prevValue) {
        spr.stepPop = 1.0;
        spr.vel = Math.max(-5.2, spr.vel - 1.5);
        spr.prevValue = g.value;
      }
      spr.prevHitFlash = g.hitFlash;
      // 二阶阻尼弹簧更新（k=180, c=17）
      const accel = -180 * spr.angle - 17 * spr.vel;
      spr.vel += accel * dt;
      spr.angle = THREE.MathUtils.clamp(spr.angle + spr.vel * dt, -0.22, 0.06);
      spr.stepPop = Math.max(0, spr.stepPop - dt * 6.5);

      // 幻觉门（mirage_gate）伪装态带有微妙像素抖动提示；正常或揭露态则清晰显示真实值
      const isMirageDisguised = g.revealState === 'disguised';
      const shimmerX = isMirageDisguised ? Math.sin(time * 38 + g.id * 3) * 0.048 : 0;
      const shudderX = g.hitFlash > 0.02 ? Math.sin(time * 95 + g.id) * 0.042 * g.hitFlash : 0;
      const shudderZ = g.hitFlash > 0.02 ? -0.11 * g.hitFlash : 0;
      slot.group.position.set(g.x + shudderX + shimmerX, 0, g.z + shudderZ);
      slot.group.rotation.x = spr.angle;

      const shownVal = isMirageDisguised ? g.displayedValue ?? g.value : g.value;
      const isRed = !isMirageDisguised && g.kind === 'add' && shownVal < 0;
      const isGold = !isMirageDisguised && (g.overclocked || (g.kind === 'bribe' && shownVal > 0));
      const shownLabel = isMirageDisguised ? `+${Math.abs(shownVal)}` : g.label;
      const shownSub = isMirageDisguised ? '完美通道?' : g.subLabel;
      const key = `${shownLabel}|${shownSub}|${isRed ? 1 : 0}|${isGold ? 1 : 0}|${isMirageDisguised ? 1 : 0}`;
      let pair = cache.get(key);
      if (pair) {
        cache.delete(key);
      } else {
        if (cache.size >= capacity) release(cache.keys().next().value!);
        pair = {
          tex: createGateTypographyTexture(shownLabel, shownSub, isRed, isGold),
          badgeTex: createGateDigitBadgeTexture(shownLabel, isRed, isGold, isMirageDisguised),
        };
      }
      cache.set(key, pair);
      if (slot.lastKey !== key) {
        slot.lastKey = key;
        slot.mat.uniforms.uTextTex.value = pair.tex;
        if (!slot.badgeMat.map) slot.badgeMat.needsUpdate = true;
        slot.badgeMat.map = pair.badgeTex;
      }

      // 有效决策窗口（z ∈ [-34, -1.35]）强制关闭 depthTest 并按前后 Z 排序，保证爆烟/闪光/弹道绝不遮挡核心门值；
      // 紧贴或越过玩家后恢复 depthTest 避免压住玩家小队本体（P1-13）
      const inDecisionWindow = g.z >= -34 && g.z <= -1.35;
      slot.badgeMat.depthTest = !inDecisionWindow;
      slot.badgeMesh.renderOrder = 80 + Math.round(Math.max(0, Math.min(35, g.z + 35)));
      const badgePop = 1 + g.hitFlash * 0.1 + spr.stepPop * 0.24;
      slot.badgeMesh.scale.set(badgePop, badgePop, 1);

      slot.mat.uniforms.uTime!.value = time;
      slot.mat.uniforms.uIsRed!.value = isRed ? 1.0 : 0.0;
      slot.mat.uniforms.uIsGold!.value = isGold ? 1.0 : 0.0;
      const totalSteps = Math.max(1, Math.abs(g.initialValue));
      const doneSteps = isRed
        ? Math.max(0, totalSteps - Math.abs(g.value)) + g.chargeAccum / Math.max(1, g.chargeStepHp)
        : g.flippedFromRed && !g.overclocked
          ? Math.min(1, g.chargeAccum / Math.max(1, g.chargeStepHp * 2.8))
          : totalSteps;
      const chargeRatio = isRed
        ? Math.max(0.05, Math.min(1, doneSteps / totalSteps))
        : g.flippedFromRed && !g.overclocked
          ? Math.max(0.04, Math.min(1, doneSteps))
          : 1.0;
      slot.mat.uniforms.uPhase.value = isMirageDisguised ? 1 : 0;
      const lamp = isRed ? '#ff3041' : isGold ? '#ffbe38' : '#39ddff';
      const { x, z } = slot.group.position;
      frames.add('#14243a', x, gateH + 0.2, z, gateW + 0.52, 0.36, 0.51);
      frames.add('#b7c7ce', x, gateH + 0.31, z + 0.24, gateW * 0.79, 0.12, 0.09);
      frames.add(lamp, x, gateH + 0.15, z + 0.27, gateW * 0.72, 0.09, 0.05);
      frames.add('#34465d', x, 0.065, z, gateW + 0.28, 0.13, 0.24);
      for (const side of [-1, 1]) {
        const post = x + side * 1.6;
        frames.add('#192539', post, 1.43, z, 0.28, 2.91, 0.41);
        frames.add('#8ca2b8', post, 1.52, z + 0.18, 0.21, 2.55, 0.16);
        frames.add('#405771', post, 0.33, z, 0.43, 0.66, 0.68);
        frames.add(lamp, post, 2.35, z + 0.27, 0.13, 0.61, 0.08);
        // 挡杆随覆写进度绕铰链抬起，避开门值区。
        const a = (isRed ? chargeRatio : 1) * 1.42;
        frames.add(lamp, post - side * 0.46 * Math.cos(a), 0.57 + 0.46 * Math.sin(a), z + 0.22,
          0.97, 0.16, 0.16, 0, 0, -side * a);
        frames.add('#243449', post, 0.57, z + 0.34, 0.37, 0.37, 0.16);
      }
      slot.mat.uniforms.uCrack!.value = isRed ? Math.min(1, 0.32 + chargeRatio * 0.9) : 0.0;
      slot.mat.uniforms.uCharge!.value = chargeRatio;
      slot.mat.uniforms.uHitPulse!.value = g.hitFlash;

      slot.chargeBar.visible = isRed || (g.flippedFromRed && !g.overclocked);
      slot.chargeBar.material = g.flippedFromRed && !g.overclocked ? mats.glowGold : mats.glowCyan;
      slot.chargeBar.scale.x = Math.max(0.06, (gateW - 0.34) * chargeRatio);
    }
    frames.end();
    for (let i = idx; i < slots.length; i += 1) {
      slots[i]!.group.visible = false;
      slots[i]!.group.rotation.x = 0;
    }
    if (gateSprings.size > seenGateIds.size + 12) {
      for (const id of gateSprings.keys()) {
        if (!seenGateIds.has(id)) gateSprings.delete(id);
      }
    }
  };

  const dispose = () => {
    frames.dispose();
    sharedGeos.forEach((g) => g.dispose());
    slots.forEach((s) => {
      s.mat.dispose();
      s.badgeMat.dispose();
    });
    for (const key of cache.keys()) release(key);
  };

  return { group, sync, dispose };
}

/**
 * 4. 可复用战场机关物件池（挥发橙核电容桶 ×6 + 重武军火箱 ×3 + 横向猩红激光防线 ×4）
 */
export interface DynamicPropPools {
  group: THREE.Group;
  sync: (props: readonly M1Prop[], time: number, scroll?: number) => void;
  onDischarge: (event: Extract<SimEvent, { type: 'breaker_cut' | 'pylon_emp' }>, time: number, scroll: number) => void;
  dispose: () => void;
}

export function createDynamicPropPools(
  mats: V2Materials,
  blastRingMat: THREE.ShaderMaterial,
  laserWallMat: THREE.ShaderMaterial,
): DynamicPropPools {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // A. 挥发橙色电容桶原型（含旋转爆破圈与受击膨胀晃动）
  const kit = createEnvironmentKit();
  disposables.push(kit);
  const unitBox = new THREE.BoxGeometry();
  const barrelBatch = new IndustrialBatch(kit);
  for (const y of [0.18, 1.11]) {
    barrelBatch.cylinder('#243547', [0, y, 0], [1.06, 0.31, 1.06]);
    barrelBatch.cylinder('safety', [0, y, 0], [1.08, 0.17, 1.08]);
    barrelBatch.cylinder('#b4bfcb', [0, y + 0.13, 0], [1.09, 0.05, 1.09]);
  }
  barrelBatch.cylinder('#ff8421', [0, 1.28, 0], [0.52, 0.06, 0.52]);
  for (const side of [-1, 1]) {
    barrelBatch.box('#384960', [side * 0.41, 0.65, 0], [0.11, 0.78, 0.21]);
  }
  barrelBatch.box('#182538', [0, 0.65, 0.43], [0.46, 0.46, 0.04], [0, 0, Math.PI / 4]);
  for (let k = 0; k < 4; k++)
    barrelBatch.box('#ffb02e', [0, 0.65, 0.46], [0.065, k % 2 ? 0.29 : 0.4, 0.03], [0, 0, k * Math.PI / 4]);
  const barrelFrameProto = barrelBatch.finish(0.032);

  const blastRingGeo = new THREE.PlaneGeometry(3.0, 3.0);
  const coreGeo = new THREE.OctahedronGeometry(0.34, 1);
  const glassGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.8, 14);
  const glassMat = new THREE.MeshToonMaterial({
    color: '#ff9624',
    emissive: '#ff6600',
    emissiveIntensity: 0.72,
    transparent: true,
    opacity: 0.5,
  });
  disposables.push(blastRingGeo, coreGeo, glassGeo, glassMat);

  const barrels: Array<{ group: THREE.Group; core: THREE.Mesh }> = [];
  for (let i = 0; i < 6; i += 1) {
    const bg = new THREE.Group();
    bg.visible = false;
    bg.add(barrelFrameProto.clone(true));
    const ring = new THREE.Mesh(blastRingGeo, blastRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    ring.layers.set(1);
    const core = new THREE.Mesh(coreGeo, mats.glowOrange);
    core.position.y = 0.64;
    const glass = new THREE.Mesh(glassGeo, glassMat);
    glass.position.y = 0.64;
    bg.add(ring, core, glass);
    group.add(bg);
    barrels.push({ group: bg, core });
  }

  // B. 重型空投军火箱（安全黄黑斜纹 + 青蓝高能锁芯 + 顶部动态血条，一眼识别“打爆换重武器！”）
  const crateBatch = new GeometryBatcher();
  crateBatch.add(unitBox, 'obsidian', [0, 0.66, 0], [0, 0, 0], [1.34, 1.24, 1.22]);
  crateBatch.add(unitBox, 'engineerSafety', [0, 1.26, 0], [0, 0, 0], [1.4, 0.12, 1.28]);
  crateBatch.add(unitBox, 'engineerSafety', [0, 0.08, 0], [0, 0, 0], [1.4, 0.12, 1.28]);
  crateBatch.add(unitBox, 'engineerHazard', [0, 0.66, 0.62], [0, 0, 0], [1.08, 0.36, 0.05]);
  crateBatch.add(unitBox, 'glowCyan', [0, 0.94, 0.63], [0, 0, 0], [0.76, 0.14, 0.04]);
  crateBatch.add(unitBox, 'glowGold', [0, 0.38, 0.63], [0, 0, 0], [0.76, 0.1, 0.04]);
  const crateProto = crateBatch.buildGroup(mats, new Set<V2MaterialKey>(['obsidian']), 0.05);
  disposables.push(...crateProto.geometries);

  const hpBgGeo = new THREE.BoxGeometry(1.26, 0.12, 0.06);
  const hpFillGeo = new THREE.BoxGeometry(1, 0.09, 0.08);
  hpFillGeo.translate(0.5, 0, 0);
  disposables.push(hpBgGeo, hpFillGeo);

  const crates: Array<{ group: THREE.Group; hpFill: THREE.Mesh }> = [];
  for (let i = 0; i < 3; i += 1) {
    const cg = new THREE.Group();
    cg.visible = false;
    cg.add(crateProto.group.clone(true));
    const hpBg = new THREE.Mesh(hpBgGeo, mats.obsidian);
    hpBg.position.set(0, 1.56, 0.4);
    hpBg.layers.set(1);
    const hpFill = new THREE.Mesh(hpFillGeo, mats.glowGold);
    hpFill.position.set(-0.6, 1.56, 0.42);
    hpFill.layers.set(1);
    cg.add(hpBg, hpFill);
    group.add(cg);
    crates.push({ group: cg, hpFill });
  }

  // 底座最外侧与判定线齐平。切角立柱和三对发射头共用一层墨线。
  unitBox.dispose();
  const laserW = getLaneHazardBounds(0).width;
  const laserBatch = new IndustrialBatch(kit);
  const levels = [0.49, 1.08, 1.67];
  for (const side of [-1, 1]) {
    const x = side * (laserW / 2 - 0.32);
    laserBatch.box('#34465d', [x, 0.12, 0], [0.56, 0.24, 0.89]);
    const profile = new THREE.Shape();
    profile.moveTo(-0.24, 0.18);
    profile.lineTo(0.24, 0.18);
    profile.lineTo(0.24, 2.08);
    profile.lineTo(0.09, 2.28);
    profile.lineTo(-0.09, 2.28);
    profile.lineTo(-0.24, 2.08);
    profile.closePath();
    laserBatch.part('#e4e8e7', new THREE.ExtrudeGeometry(profile, { depth: 0.64, bevelEnabled: false }), [x, 0, -0.32]);
    laserBatch.box('#788ba1', [x, 1.09, 0.33], [0.14, 1.47, 0.04]);
    laserBatch.cylinder('#d83140', [x, 2.02, 0.35], [0.39, 0.08, 0.39], [Math.PI / 2, 0, 0]);
    laserBatch.box('#ffffff', [x, 2.02, 0.4], [0.28, 0.08, 0.03]);
    for (const y of levels) {
      laserBatch.cylinder('#842736', [x - side * 0.29, y, 0], [0.44, 0.33, 0.44], [0, 0, Math.PI / 2]);
      laserBatch.cylinder('#f84247', [x - side * 0.48, y, 0], [0.29, 0.08, 0.29], [0, 0, Math.PI / 2]);
      laserBatch.box('#ba3141', [x, y, 0.36], [0.29, 0.1, 0.05]);
    }
  }
  const laserProto = laserBatch.finish(0.047);
  // 墨线外沿就是车道判定边界。
  const laserBox = new THREE.Box3().setFromObject(laserProto);
  laserProto.scale.x = laserW / (laserBox.max.x - laserBox.min.x);
  const beamGeos = levels.map(y => new THREE.PlaneGeometry(laserW - 1.64, 0.28).translate(0, y, 0));
  const mergedBeams = mergeGeometries(beamGeos, false)!;
  beamGeos.forEach(geo => geo.dispose());
  disposables.push(mergedBeams);
  const lasers = Array.from({ length: 4 }, () => {
    const laser = laserProto.clone();
    laser.name = 'LaserWall';
    laser.visible = false;
    laser.add(new THREE.Mesh(mergedBeams, laserWallMat));
    group.add(laser);
    return laser;
  });

  // 路障沿用货运平台箱体，红色灯条专用于标识可破坏目标。
  const contBox = new THREE.BoxGeometry();
  const contBatch = new IndustrialBatch(kit);
  addFreightContainer(contBatch, [0, 0.81, 0], [2.2, 1.54, 2.3], '#4686b6');
  contBatch.box('safety', [0, 0.27, 1.25], [2.04, 0.24, 0.07]);
  contBatch.box(new THREE.Color(2.2, 0.08, 0.12), [0, 1.32, 1.25], [1.45, 0.09, 0.07]);
  const contProto = contBatch.finish(0.047);

  const containers: Array<{ group: THREE.Group; hpFill: THREE.Mesh }> = [];
  for (let i = 0; i < 4; i += 1) {
    const cg = new THREE.Group();
    cg.visible = false;
    cg.add(contProto.clone(true));
    const hpBg = new THREE.Mesh(hpBgGeo, mats.obsidian);
    hpBg.position.set(0, 1.84, 0.85);
    hpBg.layers.set(1);
    const hpFill = new THREE.Mesh(hpFillGeo, mats.glowRed);
    hpFill.position.set(-0.6, 1.84, 0.87);
    hpFill.layers.set(1);
    cg.add(hpBg, hpFill);
    group.add(cg);
    containers.push({ group: cg, hpFill });
  }

  // E. 突发奇遇「金色失控军火押运车」（耀眼工业琥珀金装甲厢车 + 车顶警灯 + 宽幅血条！）
  const convoyBatch = new GeometryBatcher();
  convoyBatch.add(contBox, 'engineerSafety', [0, 1.05, -0.15], [0, 0, 0], [1.86, 1.38, 2.7]);
  convoyBatch.add(contBox, 'obsidian', [0, 0.36, 0], [0, 0, 0], [1.98, 0.32, 3.15]);
  convoyBatch.add(contBox, 'obsidian', [0, 1.12, 1.28], [0.22, 0, 0], [1.62, 0.54, 0.45]);
  convoyBatch.add(contBox, 'glowGold', [0, 1.78, 0.25], [0, 0, 0], [0.92, 0.2, 0.36]);
  convoyBatch.add(contBox, 'glowGold', [-0.66, 0.56, 1.58], [0, 0, 0], [0.34, 0.16, 0.08]);
  convoyBatch.add(contBox, 'glowGold', [0.66, 0.56, 1.58], [0, 0, 0], [0.34, 0.16, 0.08]);
  convoyBatch.add(contBox, 'glowCyan', [0, 1.12, 1.52], [0, 0, 0], [1.18, 0.12, 0.05]);
  const convoyProto = convoyBatch.buildGroup(mats, new Set<V2MaterialKey>(['engineerSafety', 'obsidian']), 0.055);
  disposables.push(...convoyProto.geometries);

  const convoys: Array<{ group: THREE.Group; hpFill: THREE.Mesh }> = [];
  for (let i = 0; i < 2; i += 1) {
    const vg = new THREE.Group();
    vg.visible = false;
    vg.add(convoyProto.group.clone(true));
    const hpBg = new THREE.Mesh(hpBgGeo, mats.obsidian);
    hpBg.scale.x = 1.4;
    hpBg.position.set(0, 2.25, 0.8);
    hpBg.layers.set(1);
    const hpFill = new THREE.Mesh(hpFillGeo, mats.glowGold);
    hpFill.position.set(-0.84, 2.25, 0.82);
    hpFill.layers.set(1);
    vg.add(hpBg, hpFill);
    group.add(vg);
    convoys.push({ group: vg, hpFill });
  }

  // F. 走廊可打爆彩蛋「OMNI 公物监控探头」（紧贴侧墙深枪灰壁挂支架 + 暗钛机身 + 闪烁猩红镜头，绝不漂浮半截白盒出屏！）
  const camBatch = new GeometryBatcher();
  camBatch.add(contBox, 'gunmetal', [0, 0.14, -0.18], [0, 0, 0], [0.58, 0.14, 0.16]);
  camBatch.add(contBox, 'obsidian', [0, 0, 0.04], [0.22, 0, 0], [0.34, 0.26, 0.54]);
  camBatch.add(contBox, 'gunmetal', [0, -0.02, 0.32], [0.22, 0, 0], [0.24, 0.2, 0.08]);
  camBatch.add(contBox, 'glowRed', [0.09, 0.05, 0.36], [0, 0, 0], [0.1, 0.1, 0.08]);
  const camProto = camBatch.buildGroup(mats, new Set<V2MaterialKey>(), 0.035);
  camProto.group.children.forEach((c) => c.layers.set(1));
  disposables.push(...camProto.geometries);
  contBox.dispose();

  const cameras: THREE.Group[] = [];
  for (let i = 0; i < 3; i += 1) {
    const cm = new THREE.Group();
    cm.visible = false;
    cm.add(camProto.group.clone(true));
    group.add(cm);
    cameras.push(cm);
  }

  const cabinet = new IndustrialBatch(kit);
  cabinet.box('#45596f', [0, 0.14, 0], [1.59, 0.28, 1.21]);
  cabinet.box('#ccd5dd', [0, 1.04, 0], [1.06, 1.56, 0.81]);
  cabinet.box('#35475c', [0, 1.09, 0.42], [0.69, 0.86, 0.08]);
  cabinet.box('#f2b830', [0, 0.47, 0.42], [1.04, 0.24, 0.06]);
  cabinet.box('#25344b', [0, 1.79, 0], [1.29, 0.14, 1.04]);
  cabinet.box('#182536', [0, 2.02, 0.21], [1.28, 0.14, 0.08]);
  const lever = new IndustrialBatch(kit);
  for (const side of [-1, 1]) {
    for (const z of [-0.46, 0.46])
      cabinet.cylinder('#a9baca', [side * 0.68, 0.31, z], [0.15, 0.11, 0.15]);
    cabinet.box('#34465d', [side * 0.56, 1, 0.44], [0.13, 1.56, 0.16]);
    const cable = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.42, 1.47, 0), new THREE.Vector3(side * 0.78, 1.38, 0),
      new THREE.Vector3(side * 0.81, 0.61, 0.16), new THREE.Vector3(side * 0.48, 0.31, 0.16),
    ]);
    cabinet.part('#cb7840', new THREE.TubeGeometry(cable, 10, 0.088, 7), [0, 0, 0]);
    lever.box('#d35334', [side * 0.23, 0.26, 0], [0.094, 0.61, 0.13]);
  }
  lever.cylinder('#f12232', [0, 0.53, 0], [0.24, 0.92, 0.24], [0, 0, Math.PI / 2]);
  const cracks = new IndustrialBatch(kit);
  cracks.box('#142035', [0.36, 1.51, 0.48], [0.044, 0.36, 0.044], [0, 0, -0.53]);
  cracks.box('#142035', [0.12, 1.31, 0.48], [0.36, 0.048, 0.044], [0, 0, 0.29]);
  cracks.box('#142035', [-0.18, 1.06, 0.48], [0.045, 0.47, 0.045], [0, 0, -0.63]);
  const breakerProto = cabinet.finish(0.048);
  const leverProto = lever.finish(0.039);
  const crackProto = cracks.finish();
  const breakers = Array.from({ length: 5 }, () => {
    const body = breakerProto.clone();
    body.name = 'Breaker';
    body.visible = false;
    const handle = leverProto.clone();
    handle.name = 'BreakerHandle';
    handle.position.set(0, 1.03, 0.62);
    const damage = crackProto.clone();
    const hpFill = new THREE.Mesh(hpFillGeo, mats.glowCyan);
    hpFill.position.set(-0.6, 2.02, 0.26);
    body.add(handle, damage, hpFill);
    group.add(body);
    return { body, handle, damage, hpFill };
  });

  const tower = new IndustrialBatch(kit);
  tower.cylinder('#526679', [0, 0.19, 0], [1.7, 0.38, 1.7]);
  tower.cylinder('#34465d', [0, 1.29, 0], [0.89, 2, 0.89]);
  tower.box('#21344c', [0, 1.28, 0.66], [0.59, 1.78, 0.23]);
  for (let i = 0; i < 3; ++i) {
    const y = 0.7 + 0.57 * i;
    tower.cylinder('#d58549', [0, y, 0], [1.42, 0.37, 1.42]);
    tower.cylinder('#ffb166', [0, y + 0.08, 0], [1.45, 0.068, 1.45]);
    tower.box('#3d6170', [0, y, 0.788], [0.43, 0.39, 0.044]);
  }
  for (const s of [-1, 1]) {
    tower.box('#dbe4ed', [s * 0.52, 1.29, 0.46], [0.18, 1.93, 0.23]);
    tower.cylinder('#dce4ec', [s * 0.36, 2.24, 0], [0.49, 0.39, 0.49]);
    tower.cylinder('#b86b35', [s * 0.36, 2.55, 0], [0.29, 0.38, 0.29]);
    tower.cylinder('#ffcc80', [s * 0.36, 2.77, 0], [0.44, 0.16, 0.44]);
  }
  const pylonProto = tower.finish(0.045);
  const cell = new THREE.BoxGeometry(0.42, 0.36, 0.069);
  disposables.push(cell);
  const pylons = Array.from({ length: 5 }, () => {
    const body = pylonProto.clone();
    body.name = 'SurgePylon';
    body.visible = false;
    const modules = new THREE.InstancedMesh(cell, mats.glowCyan, 3);
    modules.name = 'ChargeCells';
    modules.frustumCulled = false;
    for (let i = 0; i < 3; ++i) modules.setMatrixAt(i, new THREE.Matrix4().makeTranslation(0, 0.7 + i * 0.57, 0.84));
    body.add(modules);
    group.add(body);
    disposables.push(modules);
    return { body, modules };
  });

  // 引擎在击破当步移除道具。仅保存短暂的表现位置，跟随道面滚动，不参与碰撞。
  const discharge = Array.from({ length: 4 }, () => ({ x: 0, z: 0, at: -Infinity, breaker: false }));
  const onDischarge: DynamicPropPools['onDischarge'] = (event, time, scroll) => {
    const slot = discharge.reduce((a, b) => a.at <= b.at ? a : b);
    slot.x = event.x;
    slot.z = event.z - scroll;
    slot.at = time;
    slot.breaker = event.type === 'breaker_cut';
  };

  const sync = (props: readonly M1Prop[], time: number, scroll = 0) => {
    let bi = 0;
    let ci = 0;
    let li = 0;
    let kti = 0;
    let cvi = 0;
    let cmi = 0;
    let bri = 0;
    let pyi = 0;

    for (const p of props) {
      if (p.destroyed || p.z < -56 || p.z > 5.5) continue;
      const pKind = p.kind;
      if (pKind === 'fuel_barrel' && bi < barrels.length) {
        const slot = barrels[bi++]!;
        slot.group.visible = true;
        const wob = p.hitFlash > 0.02 ? Math.sin(time * 90) * 0.08 * p.hitFlash : 0;
        const swell = 1 + p.hitFlash * 0.16;
        slot.group.position.set(p.x + wob, 0, p.z);
        slot.group.scale.set(swell, swell, swell);
        slot.core.rotation.y = time * 1.8 + p.id;
        const cp = 0.96 + Math.sin(time * 6 + p.id) * 0.08;
        slot.core.scale.set(cp, 1.32 * cp, cp);
      } else if (pKind === 'weapon_crate' && ci < crates.length) {
        const slot = crates[ci++]!;
        slot.group.visible = true;
        const wob = p.hitFlash > 0.02 ? Math.sin(time * 85) * 0.07 * p.hitFlash : 0;
        slot.group.position.set(p.x + wob, 0, p.z);
        slot.group.scale.setScalar(1 + p.hitFlash * 0.09);
        const ratio = Math.max(0.04, p.hp / Math.max(1, p.maxHp));
        slot.hpFill.scale.x = 1.2 * ratio;
      } else if (pKind === 'laser_wall' && li < lasers.length) {
        const slot = lasers[li++]!;
        slot.visible = true;
        slot.position.set(getLaneHazardBounds(p.lane).centerX, 0, p.z);
      } else if (pKind === 'container_block' && kti < containers.length) {
        const slot = containers[kti++]!;
        slot.group.visible = true;
        const wob = p.hitFlash > 0.02 ? Math.sin(time * 80) * 0.06 * p.hitFlash : 0;
        slot.group.position.set(p.x + wob, 0, p.z);
        slot.group.scale.setScalar(1 + p.hitFlash * 0.05);
        slot.hpFill.scale.x = 1.2 * Math.max(0.04, p.hp / Math.max(1, p.maxHp));
      } else if (pKind === 'gold_convoy' && cvi < convoys.length) {
        const slot = convoys[cvi++]!;
        slot.group.visible = true;
        const wob = p.hitFlash > 0.02 ? Math.sin(time * 95) * 0.09 * p.hitFlash : 0;
        slot.group.position.set(p.x + wob, Math.abs(Math.sin(time * 14)) * 0.05, p.z);
        slot.group.rotation.z = Math.sin(time * 4 + p.id) * 0.05;
        slot.hpFill.scale.x = 1.68 * Math.max(0.04, p.hp / Math.max(1, p.maxHp));
      } else if (pKind === 'cctv_camera' && cmi < cameras.length) {
        const slot = cameras[cmi++]!;
        slot.visible = true;
        // 严格对齐引擎逻辑坐标 p.x（±2.35 悬臂支架位），玩家可直观瞄准并 1:1 命中！
        slot.position.set(p.x, 2.35, p.z);
        slot.rotation.y = (p.lane === 0 ? 0.45 : -0.45) + Math.sin(time * 2.2 + p.id) * 0.16;
        slot.scale.setScalar(1.08 + p.hitFlash * 0.26);
      } else if (pKind === 'breaker_switch' && bri < breakers.length) {
        const slot = breakers[bri++]!;
        slot.body.visible = true;
        slot.body.position.set(p.x, 0, p.z);
        slot.handle.rotation.x = 0.53 + p.hitFlash * 0.23;
        slot.damage.visible = p.hp < p.maxHp;
        slot.hpFill.visible = true;
        slot.hpFill.scale.x = 1.2 * p.hp / p.maxHp;
      } else if (pKind === 'surge_pylon' && pyi < pylons.length) {
        const slot = pylons[pyi++]!;
        slot.body.visible = true;
        slot.body.position.set(p.x, 0, p.z);
        slot.body.scale.setScalar(1 + p.hitFlash * 0.048);
        slot.modules.count = Math.ceil(3 * (p.charge ?? 0));
        slot.modules.visible = slot.modules.count > 0;
      }
    }
    for (const fx of discharge) {
      const age = time - fx.at;
      if (age < 0 || age > (fx.breaker ? 0.52 : 0.17)) continue;
      if (fx.breaker && bri < breakers.length) {
        const slot = breakers[bri++]!;
        slot.body.visible = slot.damage.visible = true;
        slot.hpFill.visible = false;
        slot.body.position.set(fx.x, 0, fx.z + scroll);
        slot.handle.rotation.x = 0.53 + 2.02 * THREE.MathUtils.smoothstep(age, 0, 0.13);
      } else if (!fx.breaker && pyi < pylons.length) {
        const slot = pylons[pyi++]!;
        slot.body.visible = slot.modules.visible = true;
        slot.modules.count = 3;
        slot.body.position.set(fx.x, 0, fx.z + scroll);
        slot.body.scale.setScalar(1 + age * 1.16);
      }
    }

    for (let i = bi; i < barrels.length; i += 1) barrels[i]!.group.visible = false;
    for (let i = ci; i < crates.length; i += 1) crates[i]!.group.visible = false;
    for (let i = li; i < lasers.length; i += 1) lasers[i]!.visible = false;
    for (let i = kti; i < containers.length; i += 1) containers[i]!.group.visible = false;
    for (let i = cvi; i < convoys.length; i += 1) convoys[i]!.group.visible = false;
    for (let i = cmi; i < cameras.length; i += 1) cameras[i]!.visible = false;
    for (let i = bri; i < breakers.length; i += 1) breakers[i]!.body.visible = false;
    for (let i = pyi; i < pylons.length; i += 1) pylons[i]!.body.visible = false;
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { group, sync, onDischarge, dispose };
}

/**
 * 5. HD-2D 高精原画 404 机械蜘蛛（24 台 2 帧正面爬行）+ 403 礼宾盾卫（6 台 2 帧重步 + 3D 弧面六边形猩红偏转盾）：
 * - 双实例化 HD-2D 精灵池合计仅占 2 个主 DrawCalls，完美保留湿黑曜石实时镜面倒影、独立受击闪白压扁弹跳与猩红电子眼 HDR Bloom！
 */
export interface DynamicSpiderPoolStats {
  logical: number;
  rendered: number;
  dropped: number;
}

export interface DynamicSpiderPool {
  group: THREE.Group;
  sync: (enemies: readonly M1Enemy[], time: number, hits?: EnemyHitMotion, playerX?: number, conducting?: boolean) => void;
  setEnvironment: (liberationWarmth: number, fogColor: THREE.Color, time: number) => void;
  getPoolStats: () => DynamicSpiderPoolStats;
  dispose: () => void;
}

export function createDynamicSpiderPool(
  mats: V2Materials,
  shieldMat: THREE.ShaderMaterial,
  hd2d: Hd2dSpritePack,
  maxSpiders = 24,
): DynamicSpiderPool {
  const group = new THREE.Group();
  const maxShieldbots = 12;

  const makeActSwarmBatch = (size: number, cap: number, emissiveMode: 'cyan' | 'red', boost: number) => {
    const geo = new THREE.PlaneGeometry(size, size);
    geo.translate(0, size * 0.46, 0);
    const frames = new Float32Array(cap);
    const flashes = new Float32Array(cap);
    const tints = new Float32Array(cap * 3);
    for (let i = 0; i < cap; i += 1) {
      tints[i * 3] = 1.1;
      tints[i * 3 + 1] = 1.1;
      tints[i * 3 + 2] = 1.12;
    }
    const frameAttr = new THREE.InstancedBufferAttribute(frames, 1);
    const flashAttr = new THREE.InstancedBufferAttribute(flashes, 1);
    const tintAttr = new THREE.InstancedBufferAttribute(tints, 3);
    const roleAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
    geo.setAttribute('aFrame', frameAttr);
    geo.setAttribute('aHitFlash', flashAttr);
    geo.setAttribute('aTint', tintAttr);
    geo.setAttribute('aRole', roleAttr);
    const mat = createInstancedHd2dSpriteMaterial({
      map: hd2d.engineerHover,
      cols: 1,
      emissiveMode,
      emissiveBoost: boost,
    });
    mat.uniforms.uMap!.value = null;
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return { geo, mat, mesh, flashes, flashAttr, tints, tintAttr, cap };
  };

  const freightBatch = makeActSwarmBatch(2.26, maxSpiders, 'red', 1.12);
  const hydroBatch = makeActSwarmBatch(2.08, maxSpiders, 'cyan', 1.14);
  const turbineBatch = makeActSwarmBatch(2.18, maxSpiders, 'cyan', 1.18);
  const arcStrikerBatch = makeActSwarmBatch(2.3, maxSpiders, 'cyan', 1.2);
  const coilBatch = makeActSwarmBatch(2.62, maxShieldbots, 'cyan', 1.1);
  const wispBatch = makeActSwarmBatch(2.05, maxSpiders, 'red', 1.16);
  const mirrorStrikerBatch = makeActSwarmBatch(2.24, maxSpiders, 'red', 1.16);
  const seraphBatch = makeActSwarmBatch(2.42, maxSpiders, 'red', 1.22);
  const aegisBatch = makeActSwarmBatch(2.64, maxShieldbots, 'red', 1.1);
  const actBatches = [
    freightBatch,
    hydroBatch,
    turbineBatch,
    arcStrikerBatch,
    coilBatch,
    wispBatch,
    mirrorStrikerBatch,
    seraphBatch,
    aegisBatch,
  ] as const;

  // A. 404 捕食者机械蜘蛛（2 帧高精正面爬行图集 + 独立帧相位 / 受击白闪 / 高反差漫画提亮！）
  const spiderGeo = new THREE.PlaneGeometry(1.94, 1.94);
  spiderGeo.translate(0, 1.94 * 0.455, 0);
  const spiderFrames = new Float32Array(maxSpiders);
  const spiderFlashes = new Float32Array(maxSpiders);
  const spiderTints = new Float32Array(maxSpiders * 3);
  for (let i = 0; i < maxSpiders; i += 1) {
    spiderTints[i * 3] = 1.14;
    spiderTints[i * 3 + 1] = 1.12;
    spiderTints[i * 3 + 2] = 1.16;
  }
  const spiderFrameAttr = new THREE.InstancedBufferAttribute(spiderFrames, 1);
  const spiderFlashAttr = new THREE.InstancedBufferAttribute(spiderFlashes, 1);
  const spiderTintAttr = new THREE.InstancedBufferAttribute(spiderTints, 3);
  const spiderRoleAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxSpiders), 1);
  spiderGeo.setAttribute('aFrame', spiderFrameAttr);
  spiderGeo.setAttribute('aHitFlash', spiderFlashAttr);
  spiderGeo.setAttribute('aTint', spiderTintAttr);
  spiderGeo.setAttribute('aRole', spiderRoleAttr);

  const spiderMat = createInstancedHd2dSpriteMaterial({
    map: hd2d.spiderWalk,
    cols: 2,
    emissiveMode: 'red',
    emissiveBoost: 1.18,
  });
  const spiderInst = new THREE.InstancedMesh(spiderGeo, spiderMat, maxSpiders);
  spiderInst.frustumCulled = false;
  group.add(spiderInst);

  // B. 403 礼宾防暴盾卫（2 帧正面重步原画图集 + 3D 弧面六边形猩红偏转盾叠加！）
  const shieldbotGeo = new THREE.PlaneGeometry(2.48, 2.48);
  shieldbotGeo.translate(0, 2.48 * 0.46, 0);
  const sbFrames = new Float32Array(maxShieldbots);
  const sbFlashes = new Float32Array(maxShieldbots);
  const sbTints = new Float32Array(maxShieldbots * 3);
  for (let i = 0; i < maxShieldbots; i += 1) {
    sbTints[i * 3] = 1.12;
    sbTints[i * 3 + 1] = 1.12;
    sbTints[i * 3 + 2] = 1.15;
  }
  const sbFrameAttr = new THREE.InstancedBufferAttribute(sbFrames, 1);
  const sbFlashAttr = new THREE.InstancedBufferAttribute(sbFlashes, 1);
  const sbTintAttr = new THREE.InstancedBufferAttribute(sbTints, 3);
  const sbRoleAttr = new THREE.InstancedBufferAttribute(new Float32Array(maxShieldbots), 1);
  shieldbotGeo.setAttribute('aFrame', sbFrameAttr);
  shieldbotGeo.setAttribute('aHitFlash', sbFlashAttr);
  shieldbotGeo.setAttribute('aTint', sbTintAttr);
  shieldbotGeo.setAttribute('aRole', sbRoleAttr);

  const shieldbotMat = createInstancedHd2dSpriteMaterial({
    map: hd2d.shieldbotWalk,
    cols: 2,
    emissiveMode: 'red',
    emissiveBoost: 1.08,
  });
  const shieldbotInst = new THREE.InstancedMesh(shieldbotGeo, shieldbotMat, maxShieldbots);
  shieldbotInst.frustumCulled = false;
  group.add(shieldbotInst);

  // C. 贴地接触软阴影（让每台蜘蛛与盾卫稳稳咬合在湿黑曜石镜面上，零飘浮纸片感！）
  const shadowGeo = new THREE.PlaneGeometry(1.45, 1.05);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowInst = new THREE.InstancedMesh(shadowGeo, mats.contactShadow, maxSpiders + maxShieldbots);
  shadowInst.frustumCulled = false;
  shadowInst.layers.set(1);
  group.add(shadowInst);

  // D. 6 面可动态转向的 3D 弧面偏转盾（与 HD-2D 重盾卫立体叠加，覆盖多盾卫并发）
  const shieldGeo = new THREE.CylinderGeometry(1.52, 1.52, 1.84, 20, 1, true, -0.82, 1.64);
  const shields: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i += 1) {
    const sm = new THREE.Mesh(shieldGeo, shieldMat);
    sm.visible = false;
    group.add(sm);
    shields.push(sm);
  }

  const hiddenM = new THREE.Matrix4().makeScale(0, 0, 0);
  const mBody = new THREE.Matrix4();
  const mShadow = new THREE.Matrix4();
  const pTmp = new THREE.Vector3();
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const sTmp = new THREE.Vector3();

  const lastStats: DynamicSpiderPoolStats = { logical: 0, rendered: 0, dropped: 0 };

  const rims = new MovingParts(group, 'ShieldEdges', 4 * (maxShieldbots + maxSpiders),
    new THREE.TorusGeometry(1, 0.035, 5, 16, 2.38), true);
  const rotors = new MovingParts(group, 'RotorBlades', 4 * maxSpiders, new THREE.BoxGeometry(), true);
  const echoes = [wispBatch, mirrorStrikerBatch].map((batch, i) => {
    const material = new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false, opacity: i ? 0.24 : 0.43, color: i ? '#e1bdff' : '#96eeff',
    });
    const echo = new THREE.InstancedMesh(batch.geo, material, maxSpiders);
    echo.frustumCulled = echo.visible = false;
    group.add(echo);
    return echo;
  });
  interface DyingSpider {
    role: 'drone' | 'shieldbot';
    species?: M1Enemy['species'];
    x: number;
    y: number;
    z: number;
    scale: number;
    vx: number;
    vy: number;
    vz: number;
    spinZ: number;
    age: number;
    maxAge: number;
  }
  const prevLiveSpiders = new Map<
    number,
    { role: 'drone' | 'shieldbot'; species?: M1Enemy['species']; x: number; y: number; z: number; scale: number }
  >();
  const dyingSpiders = new Map<number, DyingSpider>();
  let lastSpiderSyncTime = -1;

  const sync: DynamicSpiderPool['sync'] = (enemies, time, hits, playerX = 0, conducting = false) => {
    const dt =
      lastSpiderSyncTime >= 0 && time >= lastSpiderSyncTime ? Math.min(0.05, time - lastSpiderSyncTime) : 1 / 60;
    if (time < lastSpiderSyncTime || enemies.length === 0) {
      prevLiveSpiders.clear();
      dyingSpiders.clear();
    }
    lastSpiderSyncTime = time;
    rims.begin();
    rotors.begin();
    for (const echo of echoes) echo.count = 0;

    if (spiderMat.uniforms.uMap!.value !== hd2d.spiderWalk) {
      spiderMat.uniforms.uMap!.value = hd2d.spiderWalk;
    }
    if (shieldbotMat.uniforms.uMap!.value !== hd2d.shieldbotWalk) {
      shieldbotMat.uniforms.uMap!.value = hd2d.shieldbotWalk;
    }
    let spIdx = 0;
    let sbIdx = 0;
    let freightIdx = 0;
    let hydroIdx = 0;
    let turbineIdx = 0;
    let arcStrikerIdx = 0;
    let coilIdx = 0;
    let wispIdx = 0;
    let mirrorStrikerIdx = 0;
    let seraphIdx = 0;
    let aegisIdx = 0;
    let shIdx = 0;
    let shieldIdx = 0;
    let logical = 0;
    let dropped = 0;
    const maxShadows = maxSpiders + maxShieldbots;
    const currentLiveIds = new Set<number>();

    // 动作与引擎使用同一个 elapsed 和物种周期，受击压缩最后叠加。
    for (const e of enemies) {
      if (e.dead || e.z < -56 || e.z > 5.5) continue;
      if (e.role !== 'drone' && e.role !== 'shieldbot') continue;
      logical++;
      currentLiveIds.add(e.id);
      const sp = e.species;
      let batch: (typeof actBatches)[number] | undefined;
      let idx = 0;
      let y = 0, roll = 0, pitch = -0.15, yaw = 0, spread = 0, squash = 0;
      let red = 1.1, green = 1.1, blue = 1.12;
      const active = !e.stunTimer;
      const overload = (e.speciesOverloadTimer ?? 0) > 0;
      const phase = e.phaseCloakActive;
      const chase = THREE.MathUtils.clamp(playerX - e.x, -1, 1);

      if (sp === 'freight_loader' && hd2d.enemyFreightLoader) {
        batch = freightBatch;
        idx = freightIdx++;
        const charging = active && e.z > -16 && e.z < -2.6;
        y = 0.018 + 0.016 * Math.sin(time * 18 + e.id);
        pitch = charging ? 0.38 : -0.08;
        squash = charging ? 0.14 : 0;
      } else if (sp === 'hydro_skimmer' && hd2d.enemyHydroSkimmer) {
        batch = hydroBatch;
        idx = hydroIdx++;
        const wave = time * 3.4 + e.id * 1.17;
        y = 0.17 + 0.066 * Math.sin(wave);
        roll = active ? -0.39 * Math.cos(wave) : 0;
        green = conducting ? 1.43 : 1.08;
        blue = conducting ? 1.68 : 1.12;
      } else if (sp === 'turbine_drone' && hd2d.enemyTurbineDrone) {
        batch = turbineBatch;
        idx = turbineIdx++;
        const turn = Math.cos(time * 3.9 + e.id * 1.53);
        y = 0.47 + Math.sin(time * 31 + e.id) * 0.04;
        roll = active ? -0.5 * Math.tanh(turn * 2.2) : 0;
        yaw = turn * 0.22;
      } else if (sp === 'arc_striker' && hd2d.enemyArcStriker) {
        batch = arcStrikerBatch;
        idx = arcStrikerIdx++;
        const cycle = time * 4.4 + e.id * 0.91;
        const surge = active && !overload && e.z > -28 && e.z < -2 && Math.sin(cycle) > 0.62;
        const windup = !surge && !overload && active && Math.cos(cycle) > 0;
        pitch = surge ? 0.49 : -0.23;
        y = surge ? 0.07 : 0.29;
        roll = windup ? Math.sin(time * 73 + e.id) * 0.064 : 0;
        green = windup ? 1.52 : 1.04;
        blue = surge ? 1.8 : 1.24;
      } else if (sp === 'mirage_wisp' && hd2d.enemyMirageWisp) {
        batch = wispBatch;
        idx = wispIdx++;
        roll = 0.37 * Math.tanh(Math.sin(time * 4.1 + e.id) * 4);
        y = 0.49 + 0.16 * Math.cos(time * 4.1 + e.id);
        green = phase ? 0.62 + 0.25 * Math.sin(time * 32) : 1.08;
        blue = phase ? 1.53 : 1.12;
      } else if (sp === 'mirror_striker' && hd2d.enemyMirrorStriker) {
        batch = mirrorStrikerBatch;
        idx = mirrorStrikerIdx++;
        const tracking = active && e.z > -30 && e.z < -2.2;
        pitch = tracking ? 0.29 : -0.13;
        y = tracking ? 0.035 : 0.21;
        roll = tracking ? -chase * 0.23 : 0;
        yaw = tracking ? chase * 0.21 : 0;
      } else if (sp === 'sanctuary_seraph' && hd2d.enemySanctuarySeraph) {
        batch = seraphBatch;
        idx = seraphIdx++;
        y = 0.82 + Math.sin(time * 2.6 + e.id * 1.13) * 0.16;
        spread = phase ? 0.15 : 0;
        red = phase ? 1.55 : 1.08;
        green = phase ? 1.34 : 1.08;
      } else if ((sp === 'coil_sentinel' && hd2d.enemyCoilSentinel) || (sp === 'order_aegis' && hd2d.enemyOrderAegis)) {
        const coil = sp === 'coil_sentinel';
        batch = coil ? coilBatch : aegisBatch;
        idx = coil ? coilIdx++ : aegisIdx++;
        y = coil ? 0.04 + Math.abs(Math.sin(time * 4.2 + e.id)) * 0.05 : 0.11;
        yaw = e.shieldVisualYaw * (coil ? 0.35 : 0.66);
        pitch = overload ? 0.19 : -0.12;
        if (overload) red = green = blue = 0.6 + Math.sin(time * 37) * 0.25;
      }
      if (batch) {
        if (idx >= batch.cap) {
          dropped++;
          continue;
        }
        const hit = hits?.get(e.id);
        const compression = hit?.compression ?? 0;
        pTmp.set(e.x, y, e.z - (hit?.lean ?? 0) * 0.38);
        qTmp.setFromEuler(eTmp.set(pitch - (hit?.lean ?? 0) * 0.28, yaw, roll));
        // 两幕实体盾原画已含大盾，避免重复乘上第一幕盾卫的放大系数。
        const scale = e.role === 'shieldbot' ? 1.12 : e.scale;
        sTmp.set(scale * (1 + spread + compression), scale * (1 - squash - compression), scale);
        mBody.compose(pTmp, qTmp, sTmp);
        batch.mesh.setMatrixAt(idx, mBody);
        batch.flashes[idx] = e.hitFlash;
        batch.tintAttr.setXYZ(idx, red, green, blue);

        if (sp === 'turbine_drone') {
          for (const side of [-1, 1]) for (const blade of [0, Math.PI / 2])
            rotors.add('#a6f5ff', side * 0.67, 1.36, 0.13, 0.86, 0.055, 0.08,
              0, side * time * 29 + blade, 0, mBody);
        } else if (sp === 'sanctuary_seraph') {
          for (const side of [-1, 1]) {
            const radius = phase ? 1.24 : 0.64;
            rims.add('#ffcc53', 0, 1.78, 0.1, radius, 0.48, radius, 0, 0, side * Math.PI / 2 - 1.19, mBody);
          }
        } else if (e.role === 'shieldbot' || (sp === 'hydro_skimmer' && conducting)) {
          if (e.shieldActive || sp === 'hydro_skimmer' || (overload && Math.sin(time * 37) > 0.76)) {
            const r = e.role === 'shieldbot' ? 1.13 : 0.89;
            for (const side of [-1, 1])
              rims.add(sp === 'order_aegis' ? '#ffc44d' : '#51edff', 0, r, 0.38, r, r * 0.84, r,
                0, e.shieldVisualYaw, (side < 0 ? Math.PI : 0) - 1.19, mBody);
          }
        } else if ((sp === 'mirage_wisp' && phase) || (sp === 'mirror_striker' && pitch > 0)) {
          const echo = echoes[sp === 'mirage_wisp' ? 0 : 1];
          pTmp.x += sp === 'mirage_wisp' ? 0.46 * Math.sin(time * 17 + e.id) : -0.26 * chase;
          pTmp.z -= sp === 'mirage_wisp' ? 0.41 : 0.96;
          echo.setMatrixAt(echo.count++, mBody.compose(pTmp, qTmp, sTmp));
        }
        if (shIdx < maxShadows) {
          pTmp.set(e.x + 0.12, 0.018, e.z + 0.08);
          sTmp.set(scale * 1.24, 1, scale * 1.12);
          shadowInst.setMatrixAt(shIdx++, mShadow.compose(pTmp, qTmp.identity(), sTmp));
        }
        prevLiveSpiders.set(e.id, { role: e.role, species: sp, x: e.x, y, z: e.z, scale });
        continue;
      }

      if (e.role === 'drone') {
        if (spIdx >= maxSpiders) {
          dropped += 1;
          continue;
        }
        const i = spIdx++;
        const cycle = time * 8.4 + e.id * 1.37;
        const skitter = Math.sin(cycle);
        const hop = Math.abs(Math.cos(cycle * 0.5)) * 0.075;
        const hit = hits?.get(e.id);
        const knockZ = -(hit?.lean ?? 0) * 0.38;
        const squashY = 1 - (hit?.compression ?? 0) + Math.sin(cycle) * 0.03;
        const squashX = 1 + (hit?.compression ?? 0) - Math.sin(cycle) * 0.025;

        pTmp.set(e.x, hop * e.scale, e.z + knockZ);
        // 轻度后仰 -0.16 rad 迎合俯拍视角，保留正面高精立绘比例且地面倒影完整连脚！
        eTmp.set(-0.16 - (hit?.lean ?? 0) * 0.28, 0, skitter * 0.055);
        qTmp.setFromEuler(eTmp);
        sTmp.set(e.scale * squashX, e.scale * squashY, e.scale);
        mBody.compose(pTmp, qTmp, sTmp);
        spiderInst.setMatrixAt(i, mBody);
        spiderFrames[i] = Math.floor(cycle * 0.85) % 2;
        spiderFlashes[i] = e.hitFlash;
        prevLiveSpiders.set(e.id, { role: 'drone', species: sp, x: e.x, y: hop * e.scale, z: e.z, scale: e.scale });

        if (shIdx < maxShadows) {
          pTmp.set(e.x + 0.14, 0.018, e.z + knockZ * 0.4 + 0.09);
          qTmp.identity();
          sTmp.set(e.scale * 1.18, 1, e.scale * 1.05);
          mShadow.compose(pTmp, qTmp, sTmp);
          shadowInst.setMatrixAt(shIdx++, mShadow);
        }
      } else if (e.role === 'shieldbot') {
        if (sbIdx >= maxShieldbots) {
          dropped += 1;
          continue;
        }
        const i = sbIdx++;
        // 403 防暴盾卫锁定稳重霸气的持盾推进姿态，通过 60 FPS 连续悬浮压迫律动与受击弹跳彻底杜绝两帧切脚机械感！
        const march = time * 4.4 + e.id * 1.1;
        const hoverBob = 0.04 + Math.abs(Math.sin(march)) * 0.065;
        const hit = hits?.get(e.id);
        const knockZ = -(hit?.lean ?? 0) * 0.34;
        const squashY = 1 - (hit?.compression ?? 0) + Math.sin(march * 2) * 0.02;
        const squashX = 1 + (hit?.compression ?? 0);

        pTmp.set(e.x, hoverBob, e.z + knockZ);
        eTmp.set(-0.16 - (hit?.lean ?? 0) * 0.26, 0, Math.sin(march) * 0.055);
        qTmp.setFromEuler(eTmp);
        sTmp.set(e.scale * squashX, e.scale * squashY, e.scale);
        mBody.compose(pTmp, qTmp, sTmp);
        shieldbotInst.setMatrixAt(i, mBody);
        sbFrames[i] = 0;
        sbFlashes[i] = e.hitFlash;
        prevLiveSpiders.set(e.id, { role: 'shieldbot', species: sp, x: e.x, y: hoverBob, z: e.z, scale: e.scale });

        if (shIdx < maxShadows) {
          pTmp.set(e.x + 0.16, 0.018, e.z + 0.1);
          qTmp.identity();
          sTmp.set(e.scale * 1.42, 1, e.scale * 1.24);
          mShadow.compose(pTmp, qTmp, sTmp);
          shadowInst.setMatrixAt(shIdx++, mShadow);
        }

        if (sp !== 'coil_sentinel' && sp !== 'order_aegis' && e.shieldActive && shieldIdx < shields.length) {
          const sm = shields[shieldIdx++]!;
          sm.visible = true;
          sm.position.set(e.x, 1.02 + Math.sin(time * 3 + e.id) * 0.04, e.z + 0.56);
          // 直接消费 60Hz 确定性 shieldVisualYaw，彻底消除与引擎受击侧错位（P1-10）
          sm.rotation.y = e.shieldVisualYaw;
        }
      }
    }

    // 击杀物理击飞解体动画（纯表现复用现有实例空槽，零新增 DrawCall 且绝不抢占活体上限）
    for (const [id, prev] of prevLiveSpiders) {
      if (currentLiveIds.has(id)) continue;
      prevLiveSpiders.delete(id);
      if (prev.z > -38 && prev.z < PLAYER_Z - 0.65 && dyingSpiders.size < 18) {
        const side = Math.sign(prev.x - playerX) || (id % 2 === 0 ? 1 : -1);
        const isHeavy = prev.role === 'shieldbot';
        dyingSpiders.set(id, {
          role: prev.role,
          species: prev.species,
          x: prev.x,
          y: prev.y,
          z: prev.z,
          scale: prev.scale,
          vx: side * (2.6 + (id % 5) * 0.55),
          vy: isHeavy ? 4.4 : 5.4,
          vz: isHeavy ? -10.5 : -13.8,
          spinZ: side * (isHeavy ? 6.5 : 10.5),
          age: 0,
          maxAge: isHeavy ? 0.3 : 0.25,
        });
      }
    }
    for (const [id, d] of dyingSpiders) {
      d.age += dt;
      if (d.age >= d.maxAge) {
        dyingSpiders.delete(id);
        continue;
      }
      const frozen = d.age < 0.042;
      if (!frozen) {
        d.vy -= 26.0 * dt;
        d.x += d.vx * dt;
        d.y = Math.max(0.02, d.y + d.vy * dt);
        d.z += d.vz * dt;
      }
      const u = d.age / d.maxAge;
      const shrink = u > 0.66 ? Math.max(0.08, 1 - (u - 0.66) / 0.34) : 1;
      const sx = d.scale * (frozen ? 1.16 : shrink);
      const sy = d.scale * (frozen ? 0.82 : shrink);
      const flash = frozen ? 1.0 : Math.max(0, 1 - (d.age - 0.042) * 9);
      const charTint = frozen ? 1.25 : Math.max(0.32, 1 - u * 0.72);
      pTmp.set(d.x, d.y, d.z);
      eTmp.set(-0.22 - (frozen ? 0 : u * 1.15), 0, frozen ? 0 : d.spinZ * (d.age - 0.042));
      qTmp.setFromEuler(eTmp);
      sTmp.set(sx, sy, d.scale * shrink);
      mBody.compose(pTmp, qTmp, sTmp);

      const sp = d.species;
      let targetBatch: (typeof actBatches)[number] | undefined;
      let targetIdx = -1;
      if (sp === 'freight_loader' && hd2d.enemyFreightLoader && freightIdx < freightBatch.cap) {
        targetBatch = freightBatch; targetIdx = freightIdx++;
      } else if (sp === 'hydro_skimmer' && hd2d.enemyHydroSkimmer && hydroIdx < hydroBatch.cap) {
        targetBatch = hydroBatch; targetIdx = hydroIdx++;
      } else if (sp === 'turbine_drone' && hd2d.enemyTurbineDrone && turbineIdx < turbineBatch.cap) {
        targetBatch = turbineBatch; targetIdx = turbineIdx++;
      } else if (sp === 'arc_striker' && hd2d.enemyArcStriker && arcStrikerIdx < arcStrikerBatch.cap) {
        targetBatch = arcStrikerBatch; targetIdx = arcStrikerIdx++;
      } else if (sp === 'coil_sentinel' && hd2d.enemyCoilSentinel && coilIdx < coilBatch.cap) {
        targetBatch = coilBatch; targetIdx = coilIdx++;
      } else if (sp === 'mirage_wisp' && hd2d.enemyMirageWisp && wispIdx < wispBatch.cap) {
        targetBatch = wispBatch; targetIdx = wispIdx++;
      } else if (sp === 'mirror_striker' && hd2d.enemyMirrorStriker && mirrorStrikerIdx < mirrorStrikerBatch.cap) {
        targetBatch = mirrorStrikerBatch; targetIdx = mirrorStrikerIdx++;
      } else if (sp === 'sanctuary_seraph' && hd2d.enemySanctuarySeraph && seraphIdx < seraphBatch.cap) {
        targetBatch = seraphBatch; targetIdx = seraphIdx++;
      } else if (sp === 'order_aegis' && hd2d.enemyOrderAegis && aegisIdx < aegisBatch.cap) {
        targetBatch = aegisBatch; targetIdx = aegisIdx++;
      }
      if (targetBatch && targetIdx >= 0) {
        targetBatch.mesh.setMatrixAt(targetIdx, mBody);
        targetBatch.flashes[targetIdx] = flash;
        targetBatch.tintAttr.setXYZ(targetIdx, charTint, charTint, charTint * 1.04);
      } else if (d.role === 'drone' && spIdx < maxSpiders) {
        spiderInst.setMatrixAt(spIdx, mBody);
        spiderFrames[spIdx] = 0;
        spiderFlashes[spIdx] = flash;
        spIdx += 1;
      } else if (d.role === 'shieldbot' && sbIdx < maxShieldbots) {
        shieldbotInst.setMatrixAt(sbIdx, mBody);
        sbFrames[sbIdx] = 0;
        sbFlashes[sbIdx] = flash;
        sbIdx += 1;
      }
    }

    for (let i = spIdx; i < maxSpiders; i += 1) {
      spiderInst.setMatrixAt(i, hiddenM);
      spiderFlashes[i] = 0;
    }
    for (let i = sbIdx; i < maxShieldbots; i += 1) {
      shieldbotInst.setMatrixAt(i, hiddenM);
      sbFlashes[i] = 0;
    }
    for (let i = shIdx; i < maxSpiders + maxShieldbots; i += 1) {
      shadowInst.setMatrixAt(i, hiddenM);
    }
    for (let s = shieldIdx; s < shields.length; s += 1) {
      shields[s]!.visible = false;
    }

    rotors.end();
    rims.end();
    echoes.forEach((echo, i) => {
      echo.visible = echo.count > 0;
      echo.material.map = echo.visible ? (i ? hd2d.enemyMirrorStriker : hd2d.enemyMirageWisp) : null;
      if (echo.visible) echo.instanceMatrix.needsUpdate = true;
    });
    const finalizeBatch = (
      batch: (typeof actBatches)[number],
      count: number,
      tex: THREE.Texture | null,
    ) => {
      batch.mesh.count = Math.min(count, batch.cap);
      batch.mesh.visible = count > 0 && Boolean(tex);
      batch.mat.uniforms.uMap!.value = batch.mesh.visible ? tex : null;
      if (count > 0) {
        batch.mesh.instanceMatrix.needsUpdate = true;
        batch.flashAttr.needsUpdate = true;
        batch.tintAttr.needsUpdate = true;
      }
    };
    finalizeBatch(freightBatch, freightIdx, hd2d.enemyFreightLoader);
    finalizeBatch(hydroBatch, hydroIdx, hd2d.enemyHydroSkimmer);
    finalizeBatch(turbineBatch, turbineIdx, hd2d.enemyTurbineDrone);
    finalizeBatch(arcStrikerBatch, arcStrikerIdx, hd2d.enemyArcStriker);
    finalizeBatch(coilBatch, coilIdx, hd2d.enemyCoilSentinel);
    finalizeBatch(wispBatch, wispIdx, hd2d.enemyMirageWisp);
    finalizeBatch(mirrorStrikerBatch, mirrorStrikerIdx, hd2d.enemyMirrorStriker);
    finalizeBatch(seraphBatch, seraphIdx, hd2d.enemySanctuarySeraph);
    finalizeBatch(aegisBatch, aegisIdx, hd2d.enemyOrderAegis);

    spiderInst.visible = spIdx > 0;
    shieldbotInst.visible = sbIdx > 0;
    shadowInst.visible = shIdx > 0;
    lastStats.logical = logical;
    lastStats.rendered = logical - dropped;
    lastStats.dropped = dropped;
    spiderInst.instanceMatrix.needsUpdate = true;
    spiderFrameAttr.needsUpdate = true;
    spiderFlashAttr.needsUpdate = true;
    shieldbotInst.instanceMatrix.needsUpdate = true;
    sbFrameAttr.needsUpdate = true;
    sbFlashAttr.needsUpdate = true;
    shadowInst.instanceMatrix.needsUpdate = true;
  };

  const setEnvironment = (liberationWarmth: number, fogColor: THREE.Color, time: number) => {
    spiderMat.uniforms.uLiberationWarmth!.value = liberationWarmth;
    spiderMat.uniforms.uFogColor!.value.copy(fogColor);
    spiderMat.uniforms.uTime!.value = time;
    shieldbotMat.uniforms.uLiberationWarmth!.value = liberationWarmth;
    shieldbotMat.uniforms.uFogColor!.value.copy(fogColor);
    shieldbotMat.uniforms.uTime!.value = time;
    for (const batch of actBatches) {
      batch.mat.uniforms.uLiberationWarmth!.value = liberationWarmth;
      batch.mat.uniforms.uFogColor!.value.copy(fogColor);
      batch.mat.uniforms.uTime!.value = time;
    }
  };

  const dispose = () => {
    rims.dispose();
    rotors.dispose();
    for (const echo of echoes) {
      echo.material.map = null;
      echo.material.dispose();
      echo.dispose();
    }
    spiderInst.dispose();
    shieldbotInst.dispose();
    shadowInst.dispose();
    spiderGeo.dispose();
    spiderMat.dispose();
    shieldbotGeo.dispose();
    shieldbotMat.dispose();
    shadowGeo.dispose();
    shieldGeo.dispose();
    for (const batch of actBatches) {
      batch.mat.uniforms.uMap!.value = null;
      batch.mesh.dispose();
      batch.geo.dispose();
      batch.mat.dispose();
    }
  };

  const getPoolStats = (): DynamicSpiderPoolStats => ({ ...lastStats });

  return { group, sync, setEnvironment, getPoolStats, dispose };
}

/**
 * 6. 动态伴随滑行「焊装微型双管支援炮台」池（最多 2 座，底座+炮塔头均随翻门动态显隐与伴随滑行！）
 */
export interface DynamicTurretPool {
  group: THREE.Group;
  sync: (turrets: readonly M1Turret[], time: number, act?: ActId) => void;
  dispose: () => void;
}

export function createDynamicTurretPool(mats: V2Materials): DynamicTurretPool {
  const group = new THREE.Group();
  const kit = createEnvironmentKit();
  const base = new IndustrialBatch(kit);
  base.cylinder('#f2b830', [0, 0.12, 0], [1.31, 0.43, 1.31]);
  base.cylinder('#31465e', [0, 0.33, 0], [0.82, 0.22, 0.82]);
  for (let k = 0; k < 3; ++k) {
    const a = k * Math.PI * 2 / 3 + 0.52;
    const dx = Math.cos(a), dz = Math.sin(a);
    base.box('#54697e', [dx * 0.68, -0.04, dz * 0.68], [0.65, 0.21, 0.29], [0, -a, -0.38]);
    base.box('#f2b830', [dx * 0.91, -0.2, dz * 0.91], [0.38, 0.19, 0.38], [0, -a, 0]);
    base.cylinder('#334860', [dx * 0.91, -0.09, dz * 0.91], [0.14, 0.09, 0.14]);
  }
  const headBatch = new IndustrialBatch(kit);
  headBatch.box('#34465d', [0, 0.06, 0], [0.63, 0.43, 0.66]);
  headBatch.box('#f2b830', [0, 0.33, 0.08], [1.02, 0.18, 0.79]);
  for (const side of [-1, 1]) {
    headBatch.box('#ffd04a', [side * 0.44, 0.11, 0], [0.28, 0.48, 0.79], [0, 0, -side * 0.14]);
    headBatch.part('#cf7641', new THREE.TorusGeometry(0.26, 0.064, 6, 12, Math.PI),
      [side * 0.36, -0.09, 0.31], [0, 0, -Math.PI / 2]);
  }
  headBatch.box(new THREE.Color(0.22, 1.56, 2.39), [0, 0.11, 0.36], [0.45, 0.14, 0.09]);
  const baseBuilt = base.finish(0.058);
  const headBuilt = headBatch.finish(0.051);
  const barrelGeo = new THREE.CylinderGeometry(0.085, 0.099, 0.64, 8).rotateX(Math.PI / 2);
  const turretShadowGeo = new THREE.PlaneGeometry(2, 1.62).rotateX(-Math.PI / 2);
  const slots = Array.from({ length: 2 }, () => {
    const root = baseBuilt.clone();
    root.name = 'WeldTurret';
    root.visible = false;
    const shadow = new THREE.Mesh(turretShadowGeo, mats.contactShadow);
    shadow.position.y = (0.018 - 0.2) / TURRET_BASE_SCALE;
    const head = headBuilt.clone();
    head.position.y = TURRET_HEAD_Y;
    const tips = TURRET_BARREL_X.map((x, i) => {
      const tip = new THREE.Mesh(barrelGeo, i === 0 ? mats.glowWhite : mats.glowCyan);
      tip.position.set(x, 0.02, TURRET_BARREL_TIP_Z + 0.32);
      head.add(tip);
      return tip;
    });
    root.add(shadow, head);
    group.add(root);
    return { root, head, tips };
  });

  const sync = (turrets: readonly M1Turret[]) => {
    for (let i = 0; i < 2; i += 1) {
      const t = turrets[i];
      const slot = slots[i]!;
      if (!t) {
        slot.root.visible = false;
        continue;
      }
      slot.root.visible = true;
      // 渲染坐标、旋转角与引擎 computeTurretMuzzleWorld / 弹道速度向量严格 1:1 统一（P1-10）
      slot.root.position.set(t.x, 0.2, t.z);
      slot.head.rotation.y = computeTurretAimYaw(t.x, t.z, t.aimX, t.aimZ);
      slot.tips.forEach((tip, index) => {
        tip.position.z = TURRET_BARREL_TIP_Z + 0.32 + t.recoil[index] * 0.21;
      });
      slot.root.scale.setScalar(TURRET_BASE_SCALE);
    }
  };

  const dispose = () => {
    kit.dispose();
    barrelGeo.dispose();
    turretShadowGeo.dispose();
  };

  return { group, sync, dispose };
}

/** 尘团记录喷出时的位置，转向后留在原车道。短火花复用小队拖尾的剩余实例。 */
function createSquadHoverDust(group: THREE.Group, trail: MovingParts) {
  const capacity = 16;
  const geometry = new THREE.PlaneGeometry();
  const opacity = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
  geometry.setAttribute('aOpacity', opacity.setUsage(THREE.DynamicDrawUsage));
  const puff = { value: null as THREE.CanvasTexture | null };
  const tint = new THREE.Color();
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { uPuff: puff, uTint: { value: tint } },
    vertexShader: `
      attribute float aOpacity;
      varying vec2 vUv;
      varying float vOpacity;
      void main() {
        vUv = uv;
        vOpacity = aOpacity;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D uPuff;
      uniform vec3 uTint;
      varying vec2 vUv;
      varying float vOpacity;
      void main() {
        vec4 cloud = texture2D(uPuff, vUv);
        gl_FragColor = vec4(cloud.rgb * uTint, cloud.a * vOpacity);
      }`,
  });
  const dust = new THREE.InstancedMesh(geometry, material, capacity);
  dust.name = 'SquadHoverDust';
  dust.count = 0;
  dust.visible = dust.frustumCulled = false;
  dust.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(dust);
  const slots = Array.from({ length: capacity }, () => ({ x: 0, z: 0, side: 0, age: 1 }));
  const transform = new THREE.Object3D();
  let cursor = 0;
  let cooldown = 0;
  let prevX = 0;
  let prevVelocity = 0;
  let prevFlash = 0;
  let wasPlaying = false;

  function texture() {
    return puff.value ??= createComicPuffTexture();
  }

  function sync(dt: number, x: number, lean: number, flash: number, playing: boolean,
    enabled: boolean, squad: PlayableSquadId, switched: boolean) {
    if (switched || playing !== wasPlaying || !enabled) {
      // 切队、出击和机甲转换直接重定位，前后坐标差不能当作一次滑步。
      if (dust.visible) for (const slot of slots) slot.age = 1;
      dust.visible = false;
      dust.count = 0;
      cooldown = prevVelocity = prevFlash = 0;
      prevX = x;
      wasPlaying = playing;
      if (switched) tint.set(squad === 'engineers' ? '#ffe4c5' : squad === 'couriers' ? '#baf7ff' : '#e5e2ff');
      if (!enabled) return;
    }
    const velocity = dt > 0 ? (x - prevX) / dt : 0;
    const sliding = Math.abs(velocity) > 0.8 || Math.abs(lean) > 0.08 || flash > 0.2;
    const burst = (flash > 0.65 && prevFlash <= 0.65) || velocity * prevVelocity < -1;
    prevX = x;
    prevVelocity = velocity;
    prevFlash = flash;
    cooldown = Math.max(0, cooldown - dt);
    if (sliding && (burst || !cooldown)) {
      const side = Math.abs(velocity) > 0.8 ? -Math.sign(velocity) : Math.sign(playing ? -lean : lean) || 1;
      for (let i = 0; i < (burst ? 3 : 1); i++) {
        const slot = slots[cursor++ % capacity];
        slot.side = i === 2 ? -side : side;
        slot.x = x + slot.side * (i === 1 ? 0.92 : 0.39);
        slot.z = PLAYER_Z + (i === 1 ? 1.04 : 0.48);
        slot.age = 0;
      }
      cooldown = 0.075;
    } else if (!dust.visible) return;

    dust.count = 0;
    let sparks = 0;
    for (const slot of slots) {
      if (slot.age >= 1) continue;
      const { age, side } = slot;
      const size = 0.38 + age * 0.82;
      transform.position.set(slot.x + side * age * 0.57, 0.21 + age * 0.42, slot.z + age * 1.16);
      transform.rotation.set(-0.28, 0, side * (age - 0.35));
      transform.scale.set(size * 1.16, size, 1);
      transform.updateMatrix();
      opacity.setX(dust.count, 0.89 * (1 - age * age));
      dust.setMatrixAt(dust.count++, transform.matrix);
      if (age < 0.32 && sparks < 6) {
        const color = squad === 'engineers' ? '#ffb234' : squad === 'couriers' ? '#72faff' : '#cfadff';
        for (const sign of [-1, 1]) {
          trail.add(color, slot.x + side * (0.12 + age * 1.65), 0.15 + age * (0.75 + sign * 0.42),
            slot.z + age * 1.8, 0.32 - age, 0.035, 0.04, 0, -side * 0.52, side * sign * 0.44);
          sparks++;
        }
      }
      slot.age += dt / 0.46;
    }
    dust.visible = dust.count > 0;
    if (dust.visible) {
      texture();
      dust.instanceMatrix.needsUpdate = opacity.needsUpdate = true;
    }
  }

  return {
    sync, texture,
    dispose() {
      dust.dispose();
      geometry.dispose();
      material.dispose();
      puff.value?.dispose();
    },
  };
}

/**
 * 7. A1 离线工业磁浮滑板突击队（SQ-00 离线工程班 1~7 人编队）：
 * - 彻底摒弃抽帧僵硬走路腿，改用 100% 60 FPS 连续磁浮压弯物理 + 底部电青磁浮推进光环 + 弹性避震压扁拉伸 + 湿地面实时倒影！
 */
export interface DynamicEngineerSquadRig {
  group: THREE.Group;
  /** 战斗爆烟借用同一张漫画贴图，生命周期由小队管理。 */
  readonly comicPuffTexture: THREE.Texture;
  /** 按领队当前姿态计算首页试射枪口，阿驰的双枪按发射侧取点。 */
  getMuzzlePosition: (side: number, out: THREE.Vector3) => void;
  triggerHurt: (ejectedCount: number, playerX: number, kind: DamageFeedbackKind, feedback?: CombatDamageFeedback) => void;
  sync: (
    time: number,
    playerX: number,
    playerTilt: number,
    soldierCount: number,
    hasMech: boolean,
    recoilPulse: number,
    isPlaying: boolean,
    protectionRatio: number,
    startingSquadId?: PlayableSquadId,
    dashFlash?: number,
    damageFlash?: number,
    dt?: number,
    protectionKind?: ProtectionKind,
    critical?: number,
    pulse?: number,
    aegisCharges?: number,
    reduced?: boolean,
  ) => void;
  setEnvironment: (liberationWarmth: number, fogColor: THREE.Color, time: number) => void;
  dispose: () => void;
}

export function createDynamicEngineerSquadRig(mats: V2Materials, hd2d: Hd2dSpritePack): DynamicEngineerSquadRig {
  const group = new THREE.Group();
  // 舒朗 5 人 V 型尖刀磁浮编队：领队老周最前最大居中 + 4 名侧翼错落护航，全员清晰不重叠、永不贴出屏边！
  const maxUnits = 5;

  const soloOffsets: Array<[number, number, number]> = [
    [0.0, PLAYER_Z, 1.12], // 0: 领队班长老周（严格 1:1 对齐逻辑 playerX 与 PLAYER_Z = 1.45，避免头部压住正前方门数字）
    [-0.82, 2.16, 0.94], // 1: 左翼侧卫
    [0.82, 2.16, 0.94], // 2: 右翼侧卫
    [-0.5, 2.86, 0.84], // 3: 后左错位护航
    [0.5, 2.86, 0.84], // 4: 后右错位护航
  ];
  // 合体机甲出阵时仅保留左右 2 名宽幅护航，避免精灵重叠成黑块并突出机甲主体剪影
  const mechEscortOffsets: Array<[number, number, number]> = [
    [-1.24, 2.28, 0.86],
    [1.24, 2.28, 0.86],
  ];

  // 高精漫改磁浮滑板工程兵立绘（1 DrawCall 驱动 5 人差异化涂装编队：老周橙背心 / 阿驰青风衣 / 铁叔暗红盔 / 钴蓝队员！）
  const spriteGeo = new THREE.PlaneGeometry(1.94, 1.94);
  spriteGeo.translate(0, 1.94 * 0.455, 0);
  const frameArray = new Float32Array(maxUnits);
  const flashArray = new Float32Array(maxUnits);
  const tintArray = new Float32Array(maxUnits * 3);
  const roleArray = new Float32Array([1.0, 2.0, 3.0, 0.0, 0.0]);
  const unitTints: Array<[number, number, number]> = [
    [1.08, 1.04, 0.98], // 老周：暖阳高光
    [1.02, 1.06, 1.08], // 阿驰：清爽电青
    [1.04, 1.0, 0.98], // 铁叔：沉稳重工
    [0.92, 0.96, 1.04], // 后左钴蓝队员
    [0.92, 0.96, 1.04], // 后右钴蓝队员
  ];
  for (let i = 0; i < maxUnits; i += 1) {
    const [r, g, b] = unitTints[i]!;
    tintArray[i * 3] = r;
    tintArray[i * 3 + 1] = g;
    tintArray[i * 3 + 2] = b;
  }
  const frameAttr = new THREE.InstancedBufferAttribute(frameArray, 1);
  const flashAttr = new THREE.InstancedBufferAttribute(flashArray, 1);
  const tintAttr = new THREE.InstancedBufferAttribute(tintArray, 3);
  const roleAttr = new THREE.InstancedBufferAttribute(roleArray, 1);
  spriteGeo.setAttribute('aFrame', frameAttr);
  spriteGeo.setAttribute('aHitFlash', flashAttr);
  spriteGeo.setAttribute('aTint', tintAttr);
  spriteGeo.setAttribute('aRole', roleAttr);

  const spriteMat = createInstancedHd2dSpriteMaterial({
    map: hd2d.engineerHover,
    cols: 1,
    emissiveMode: 'cyan',
    emissiveBoost: 1.08,
  });
  const squadInst = new THREE.InstancedMesh(spriteGeo, spriteMat, maxUnits);
  squadInst.name = 'SquadMembers';
  squadInst.frustumCulled = false;
  group.add(squadInst);
  // 两名解锁领队共用材质，每次只显示当前领队。队员继续复用工装图。
  const leadMat = createHd2dSpriteMaterial({ map: hd2d.engineerHover, emissiveMode: 'cyan' });
  const electrician = new THREE.Mesh(spriteGeo, leadMat);
  electrician.name = 'ElectricianLead';
  electrician.matrixAutoUpdate = false;
  const courier = electrician.clone();
  courier.name = 'CourierLead';
  group.add(electrician, courier);
  const trail = new MovingParts(group, 'SquadTrail', 16, new THREE.BoxGeometry(), true);
  const hoverDust = createSquadHoverDust(group, trail);
  const gear = new MovingParts(group, 'SquadGear', 42, new THREE.BoxGeometry());
  const coils = new MovingParts(group, 'SquadCoils', 8, new THREE.TorusGeometry(1, 0.22, 5, 14), true);
  let lean = 0;
  let previousSquad: PlayableSquadId | undefined;


  // 滑板尾部高燃电青双喷射尾焰锥（取代廉价空心青圆环，方向感与速度感直追《打啪叽》！）
  const thrusterGeo = new THREE.ConeGeometry(0.11, 0.68, 6);
  thrusterGeo.rotateX(Math.PI / 2);
  thrusterGeo.translate(0, 0, 0.34);
  const thrusterMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.32, 1.75, 2.45),
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const jetColor = new THREE.Color();
  const thrusterInst = new THREE.InstancedMesh(thrusterGeo, thrusterMat, maxUnits * 2);
  thrusterInst.frustumCulled = false;
  thrusterInst.layers.set(1);
  group.add(thrusterInst);

  // 领队老周头顶粗黑墨线金黄漫画菱形标（0.1 秒识别队长身份！）
  const badgeShape = new THREE.Shape();
  badgeShape.moveTo(0, -0.14);
  badgeShape.lineTo(0.15, 0.08);
  badgeShape.lineTo(0, 0.02);
  badgeShape.lineTo(-0.15, 0.08);
  badgeShape.closePath();
  const badgeGeo = new THREE.ShapeGeometry(badgeShape);
  const badgeOutlineGeo = badgeGeo.clone();
  badgeOutlineGeo.scale(1.34, 1.38, 1);
  const badgeOutlineMat = new THREE.MeshBasicMaterial({ color: '#090c12', side: THREE.DoubleSide });
  const badgeFillMat = new THREE.MeshBasicMaterial({ color: '#ffcb38', side: THREE.DoubleSide });
  const leaderBadge = new THREE.Group();
  const badgeOutline = new THREE.Mesh(badgeOutlineGeo, badgeOutlineMat);
  badgeOutline.position.z = -0.01;
  const badgeFill = new THREE.Mesh(badgeGeo, badgeFillMat);
  leaderBadge.add(badgeOutline, badgeFill);
  leaderBadge.layers.set(1);
  group.add(leaderBadge);

  // 哑光街面斜向深墨赛璐璐投影椭圆（紧跟天窗光向偏移，压实磁浮悬浮高度！）
  const shadowGeo = new THREE.PlaneGeometry(1.32, 1.08);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowInst = new THREE.InstancedMesh(shadowGeo, mats.contactShadow, maxUnits);
  shadowInst.frustumCulled = false;
  shadowInst.layers.set(1);
  group.add(shadowInst);

  // 每段各有两个三角形，按本次保护的真实剩余比例裁掉尾段。
  const guardMat = new THREE.MeshBasicMaterial({
    depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
  });
  const createGuard = (sides: number, segments: number, sweep = Math.PI * 2) => {
    const points: number[] = [];
    const point = (i: number, radius: number) => {
      const a = (i / segments - 0.5) * sweep;
      const r = sides ? radius / Math.cos((a + Math.PI * 2) % (Math.PI * 2 / sides) - Math.PI / sides) : radius;
      points.push(r * Math.sin(a), 0, r * Math.cos(a));
    };
    for (let i = 0; i < segments; i++) {
      point(i, 0.89); point(i, 1); point(i + 0.84, 1);
      point(i, 0.89); point(i + 0.84, 1); point(i + 0.84, 0.89);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return geometry;
  };
  const guards = {
    hurt: createGuard(0, 12), parry: createGuard(0, 9, Math.PI * 1.45),
    aegis: createGuard(6, 12), estop: createGuard(4, 12),
  };
  const guard = new THREE.Mesh(guards.hurt, guardMat);
  guard.name = 'SquadProtection';
  guard.renderOrder = 8;
  group.add(guard);

  // 最靠近队员脚下的一段先亮，三段共用一次绘制。短时保护期间让位给保护圈。
  const auraGeo = new THREE.RingGeometry(0.938, 1, 16, 1, -Math.PI * 0.8, Math.PI * 0.6);
  auraGeo.rotateX(-Math.PI / 2);
  const auraMat = new THREE.MeshBasicMaterial({
    color: '#51edff', transparent: true, opacity: 0.65, depthWrite: false, toneMapped: false,
  });
  const aura = new THREE.InstancedMesh(auraGeo, auraMat, 3);
  aura.name = 'AegisAura';
  aura.visible = false;
  for (let i = 0; i < 3; i++) aura.setMatrixAt(i, new THREE.Matrix4().makeRotationY(i * Math.PI * 2 / 3));
  group.add(aura);

  // 离队甩飞剪影池（最多 6 名受击被击飞的工程兵，空闲时 visible=false 零 DrawCall，解决 25->19 兵满编掉人无视觉感知！）
  const maxEjected = 6;
  const ejectedGeo = spriteGeo.clone();
  const ejectedFrames = new Float32Array(maxEjected);
  const ejectedFlashes = new Float32Array(maxEjected);
  const ejectedTints = new Float32Array(maxEjected * 3);
  const ejectedRoles = new Float32Array(maxEjected);
  ejectedTints.fill(1);
  const ejectedRoleAttr = new THREE.InstancedBufferAttribute(ejectedRoles, 1);
  const ejectedFlashAttr = new THREE.InstancedBufferAttribute(ejectedFlashes, 1);
  const ejectedTintAttr = new THREE.InstancedBufferAttribute(ejectedTints, 3);
  ejectedGeo.setAttribute('aFrame', new THREE.InstancedBufferAttribute(ejectedFrames, 1));
  ejectedGeo.setAttribute('aHitFlash', ejectedFlashAttr);
  ejectedGeo.setAttribute('aTint', ejectedTintAttr);
  ejectedGeo.setAttribute('aRole', ejectedRoleAttr);
  const ejectedMat = createInstancedHd2dSpriteMaterial({
    map: hd2d.engineerHover,
    cols: 1,
    emissiveMode: 'auto',
    emissiveBoost: 1.1,
  });
  const ejectedInst = new THREE.InstancedMesh(ejectedGeo, ejectedMat, maxEjected);
  ejectedInst.frustumCulled = false;
  ejectedInst.visible = false;
  ejectedInst.name = 'EjectedSquad';
  group.add(ejectedInst);
  // 单独描出受击侧的外轮廓，人物内部仍使用原来的职业配色。
  const rimMat = new THREE.ShaderMaterial({
    uniforms: { map: ejectedMat.uniforms.uMap },
    transparent: true, depthWrite: false,
    vertexShader: `
      attribute float aHitFlash;
      attribute float aSide;
      varying vec2 vUv;
      varying float flash;
      varying float side;
      void main() {
        vUv = uv; flash = aHitFlash; side = aSide;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D map;
      varying vec2 vUv;
      varying float flash;
      varying float side;
      void main() {
        if (texture2D(map, vUv).a > .4) discard;
        vec2 d = vec2(.016 * side, .006);
        if (texture2D(map, vUv - d * 1.9).a < .4) discard;
        float inner = step(.4, texture2D(map, vUv - d).a);
        gl_FragColor = vec4(1., .07 + inner * .93, .12 + inner * .88, min(1., flash * 5.));
      }`,
  });
  const sides = new THREE.InstancedBufferAttribute(new Float32Array(maxEjected), 1);
  ejectedGeo.setAttribute('aSide', sides);
  const hurtRim = new THREE.InstancedMesh(ejectedGeo, rimMat, maxEjected);
  hurtRim.instanceMatrix = ejectedInst.instanceMatrix;
  hurtRim.visible = hurtRim.frustumCulled = false;
  group.add(hurtRim);

  interface EjectedComrade {
    side: number;
    role: number;
    active: boolean;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    spin: number;
    life: number;
    maxLife: number;
  }
  const ejectedPool: EjectedComrade[] = Array.from({ length: maxEjected }, () => ({
    side: 0, role: 0,
    active: false,
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    spin: 0,
    life: 0,
    maxLife: 0.56,
  }));
  let ejectedSeq = 0;

  const triggerHurt: DynamicEngineerSquadRig['triggerHurt'] = (ejectedCount, playerX, kind, feedback) => {
    const count = Math.max(0, Math.min(maxEjected, ejectedCount));
    const heavy = kind === 'heavy_loss' || kind === 'mech_downgrade';
    for (let i = 0; i < count; i += 1) {
      const slot = ejectedPool.find((p) => !p.active) ?? ejectedPool[ejectedSeq % maxEjected]!;
      ejectedSeq += 1;
      const side = (i % 2 ? -1 : 1) * (playerX > 0 ? -1 : 1);
      slot.active = true;
      slot.side = feedback?.direction || -side;
      slot.role = roleArray[1 + i % (maxUnits - 1)];
      slot.x = playerX + side * (0.72 + i * 0.16);
      slot.y = 0.5 + i * 0.17;
      slot.z = PLAYER_Z + 0.18;
      slot.vx = side * ((heavy ? 5.1 : 4.5) + i * 0.48);
      slot.vy = (heavy ? 4.5 : 3.8) + i * 0.83;
      slot.vz = 1.1 + i * 0.35;
      slot.spin = side * (heavy ? 7.5 : 5.2);
      slot.life = 0;
      slot.maxLife = heavy ? 0.62 : 0.48;
    }
  };

  const hiddenM = new THREE.Matrix4().makeScale(0, 0, 0);
  const mBase = new THREE.Matrix4();
  const pTmp = new THREE.Vector3();
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const sTmp = new THREE.Vector3();

  const sync = (
    time: number,
    playerX: number,
    playerTilt: number,
    soldierCount: number,
    hasMech: boolean,
    recoilPulse: number,
    isPlaying: boolean,
    protectionRatio: number,
    startingSquadId: PlayableSquadId = 'engineers',
    dashFlash = 0,
    damageFlash = 0,
    dt = 1 / 60,
    protectionKind: ProtectionKind = 'hurt',
    critical = 0,
    pulse = 0,
    aegisCharges = 0,
    reduced = false,
  ) => {
    const offsets = hasMech ? mechEscortOffsets : soloOffsets;
    const isLingGong = startingSquadId === 'electricians';
    const isAchiStart = startingSquadId === 'couriers';
    gear.begin();
    coils.begin();
    const switched = previousSquad !== startingSquadId;
    if (switched) {
      previousSquad = startingSquadId;
      lean = 0;
      roleArray.set(isLingGong ? [0, 3, 2, 1, 3] : isAchiStart ? [2, 0, 3, 2, 0] : [1, 2, 3, 0, 0]);
      roleAttr.needsUpdate = true;
      leadMat.uniforms.uMap.value = hd2d.ensureSquadTexture(startingSquadId);
      thrusterMat.color.setRGB(1, 1, 1);
    }
    lean = THREE.MathUtils.damp(lean, playerTilt, isLingGong ? 38 : isAchiStart ? 21 : 7.5, dt);
    const charge = Math.max(0, Math.sin(time * 24)) ** 4;
    const bank = isAchiStart ? 2.08 * lean : isLingGong ? lean * (0.62 + charge * 0.56) : lean * 0.74;
    const hurtGlow = Math.max(0, damageFlash);
    const hitFlash = Math.max(0, hurtGlow - 0.64);
    const hitStagger = -hitFlash * 0.32;
    guard.visible = protectionRatio > 0 && soldierCount > 0;
    aura.visible = isPlaying && aegisCharges > 0 && soldierCount > 0 && !guard.visible;
    if (aura.visible) {
      aura.count = Math.min(3, aegisCharges);
      aura.position.set(playerX, 0.105, PLAYER_Z + (hasMech ? 0.35 : 0.58));
      aura.scale.set(hasMech ? 1.76 : 1.38, 1, 1.28);
    }
    if (guard.visible) {
      guard.position.set(playerX, 0.25, PLAYER_Z);
      guard.scale.setScalar(hasMech ? 1.35 : 1.06);
      guard.rotation.y = protectionKind === 'estop' ? Math.PI / 4 : 0;
      guard.geometry = guards[protectionKind];
      const segments = guard.geometry.attributes.position.count / 6;
      guard.geometry.setDrawRange(0, Math.ceil(protectionRatio * segments) * 6);
      guardMat.color.set(protectionKind === 'estop' ? '#ffc627' : protectionKind === 'parry' ? '#00ecff'
        : protectionKind === 'aegis' ? '#aaffff' : '#ffffff');
    }
    badgeOutlineMat.color.set(critical ? '#ffffff' : '#090c12');
    badgeFillMat.color.set(critical ? '#ed002d' : isLingGong ? '#b282ff' : isAchiStart ? '#3be8ff' : '#ffcb38');
    leaderBadge.scale.setScalar(critical ? 1.35 + critical * (0.12 + pulse * 0.16) : 1);
    const active = Math.min(offsets.length, Math.max(0, soldierCount));
    // 领队与编队中心严格 1:1 跟随逻辑 playerX（[-1.68, +1.68] 零折损、零死区）；侧翼收边杜绝竖屏裁切
    const formationCenterX = Math.max(-1.68, Math.min(1.68, playerX));
    const spreadScale = 1.0 - (Math.abs(formationCenterX) / 1.68) * 0.24;

    electrician.visible = active > 0 && isLingGong && !hasMech;
    courier.visible = active > 0 && isAchiStart && !hasMech;
    const leader = isAchiStart ? courier : electrician;
    trail.begin();
    if (!reduced && active && !hasMech && (isPlaying || Math.abs(lean) > 0.035 || dashFlash > 0.06)) {
      const slide = Math.min(1, Math.abs(lean) * 3 + dashFlash);
      for (const side of [-1, 1]) {
        if (isAchiStart && slide > 0.1) {
          // 贴地的双道残影沿转弯外侧拉长。
          for (let j = 0; j < 3; j++) {
            trail.add(j ? '#00c6f2' : '#ceffff', playerX + side * 0.28 + lean * (j + 1) * 0.44,
              0.22 + j * 0.05, PLAYER_Z + 0.47 + j * 0.33, 0.042, 0.044, slide * (1.3 - j * 0.28), 0, lean);
          }
        } else if (isLingGong && slide > 0.1) {
          for (let j = 0; j < 5; j++) {
            const bend = (j % 2 ? -1 : 1) * Math.sin(time * 41) * 0.85;
            trail.add(j % 2 ? '#f4edff' : '#9563ff', playerX + side * (0.32 + j * 0.14),
              0.36, PLAYER_Z + j * 0.12, 0.26, 0.036, 0.046, 0, -side * 0.7, bend);
          }
        } else if (!isLingGong && !isAchiStart) {
          for (let j = 0; j < 5; j++) {
            const age = (time * 3.3 + j * 0.21 + side * 0.08 + 1) % 1;
            trail.add(j % 2 ? '#ff9c24' : '#ffdd76', playerX + side * (0.23 + age * (0.25 + j * 0.09)),
              0.09 + Math.sin(age * Math.PI) * 0.19, PLAYER_Z + 0.44 + age * 1.17,
              0.048, 0.045, (1 - age) * 0.29, age - 0.5, side * 0.34);
          }
        }
      }
    }
    hoverDust.sync(dt, playerX, lean, dashFlash, isPlaying, active > 0 && !hasMech && !reduced, startingSquadId, switched);
    trail.end();
    leadMat.uniforms.uHitFlash.value = hitFlash;
    leadMat.uniforms.uTint.value.set(1 + hurtGlow, 1 - hurtGlow * 0.66, 1.14 - hurtGlow * 0.72);
    leaderBadge.visible = active > 0 && (!hasMech || critical > 0);
    if (hasMech && critical) leaderBadge.position.set(playerX, 3.1, PLAYER_Z);

    for (let i = 0; i < maxUnits; i += 1) {
      const [br, bg, bb] = unitTints[i]!;
      tintArray[i * 3] = br + hurtGlow * 1.18;
      tintArray[i * 3 + 1] = bg * (1 - hurtGlow * 0.66);
      tintArray[i * 3 + 2] = bb * (1 - hurtGlow * 0.72);
      if (i >= active) {
        shadowInst.setMatrixAt(i, hiddenM);
        thrusterInst.setMatrixAt(i * 2, hiddenM);
        thrusterInst.setMatrixAt(i * 2 + 1, hiddenM);
        squadInst.setMatrixAt(i, hiddenM);
        continue;
      }

      const [ox, baseZ, sc] = offsets[i]!;
      const oz = baseZ + (i && isLingGong ? (i % 2 ? -0.13 : 0.09) : 0);
      const wx = i === 0 && !hasMech ? formationCenterX : Math.max(-2.02, Math.min(2.02, formationCenterX + ox * spreadScale + (isLingGong ? lean * charge * 0.32 : 0)));
      const hoverWave = Math.sin(time * (isPlaying ? 6.8 : 3.2) + i * 1.55);
      const carveMag = Math.min(1.35, Math.abs(playerTilt) * 2.5 + dashFlash * 0.85);
      const hoverY = 0.14 + hoverWave * (isPlaying ? 0.062 : 0.032) + carveMag * 0.065 + dashFlash * 0.08;
      const rec = recoilPulse * (0.72 + (i % 2) * 0.28);

      const stretchY = 1.0 + hoverWave * 0.032 - rec * 0.062 - carveMag * 0.042 + dashFlash * 0.07 - hurtGlow * 0.14;
      const stretchX = 1.0 / Math.sqrt(Math.max(0.8, stretchY)) + rec * 0.046 + carveMag * 0.055 + hurtGlow * 0.1;
      const wingYawBias = i === 0 ? 0 : ox < 0 ? 0.055 : -0.055;

      // 1) 斜向赛璐璐深墨地影（向右下方轻微偏移，立刻拉出清晰悬浮高度与漫画体积感！）
      pTmp.set(wx + 0.16, 0.018, oz + 0.12);
      qTmp.identity();
      sTmp.setScalar(sc * (0.98 - hoverY * 0.36));
      mBase.compose(pTmp, qTmp, sTmp);
      shadowInst.setMatrixAt(i, mBase);

      // 2) 磁浮板尾双管电青喷射尾焰锥（切道加速时明显拉伸爆燃）
      const jetLen = (0.82 + Math.sin(time * 36 + i * 2.3) * 0.24 + carveMag * 0.62 + dashFlash * 0.72) * sc
        * (isAchiStart ? 1.69 : isLingGong ? 0.58 + charge * 0.66 : 1);
      const width = sc * (isAchiStart ? 0.52 : 0.94 + dashFlash * 0.22);
      for (const side of [-1, 1] as const) {
        const jIdx = i * 2 + (side === -1 ? 0 : 1);
        pTmp.set(wx + side * 0.19 * sc, hoverY + 0.14 * sc, oz + 0.12);
        eTmp.set(-0.08, bank * 0.42, 0);
        qTmp.setFromEuler(eTmp);
        sTmp.set(width, width, jetLen);
        const warm = !isLingGong && !isAchiStart;
        jetColor.setRGB(warm ? 2.62 : isLingGong && side < 0 ? 1.29 : 0.43,
          warm ? 0.67 : isLingGong && side < 0 ? 0.32 : 1.91, warm ? 0.12 : 2.62);
        thrusterInst.setColorAt(jIdx, jetColor);
        mBase.compose(pTmp, qTmp, sTmp);
        thrusterInst.setMatrixAt(jIdx, mBase);
      }

      // 三支小队共用落脚点，压弯幅度和回正速度随小队变化。
      pTmp.set(wx + hitStagger * 0.55, hoverY, oz + rec * 0.095 - dashFlash * 0.12 + hurtGlow * 0.26);
      eTmp.set(
        (isAchiStart ? -0.38 : -0.18) + rec * 0.115 - dashFlash * 0.12 + hurtGlow * 0.22,
        Math.sin(time * 22 + i) * rec * 0.06,
        bank + hoverWave * 0.032 + wingYawBias + hitStagger,
      );
      qTmp.setFromEuler(eTmp);
      sTmp.set(sc * stretchX * (!isAchiStart && !isLingGong ? 1.09 : 1), sc * stretchY, sc);
      mBase.compose(pTmp, qTmp, sTmp);
      const lead = i === 0 && leader.visible;
      squadInst.setMatrixAt(i, lead ? hiddenM : mBase);
      if (lead) {
        leader.matrix.copy(mBase);
        leader.matrixWorldNeedsUpdate = true;
      }
      if (isLingGong) {
        const side = i % 2 ? -1 : 1;
        if (lead || i < 3) {
          // 紧贴背包线圈顶端的小尺寸高能电弧环，避免巨大霓虹圈漂浮遮挡人物背影。
          coils.add('#75fbff', lead ? -0.21 : side * 0.19, lead ? 1.3 : 1.16, 0.06, 0.072, 0.088, 0.072, 0, 0, 0, mBase);
          if (lead) coils.add('#bc82ff', 0.21, 1.3, 0.06, 0.072, 0.088, 0.072, 0, 0, 0, mBase);
        } else {
          gear.add('#283b53', side * 0.12, 1.04, 0.07, 0.26, 0.2, 0.09, 0, 0, side * 0.12, mBase);
          gear.add('#ebb355', side * 0.12, 1.04, 0.12, 0.2, 0.055, 0.04, 0, 0, side * 0.12, mBase);
        }
        if (charge > 0.32 || dashFlash > 0) {
          for (let j = 0; j < 3; j++)
            gear.add(j === 1 ? '#b276ff' : '#5afdff', side * (0.21 + 0.09 * j), 0.22, 0.57 + j * 0.15,
              0.035, 0.044, 0.23, 0, side * (j === 1 ? -0.54 : 0.84), 0, mBase);
        }
      }

      if (i === 0 && !hasMech) {
        leaderBadge.position.set(wx, hoverY + 2.26 + Math.sin(time * 7.2) * 0.07, oz - 0.04);
      }

      frameArray[i] = 0;
      flashArray[i] = hitFlash;
    }

    gear.end();
    coils.end();
    if (thrusterInst.instanceColor) thrusterInst.instanceColor.needsUpdate = true;

    // 4) 更新离队甩飞剪影（仅在有活跃离队剪影时开启渲染，空闲 0 DrawCall）
    let activeEjected = 0;
    for (let i = 0; i < maxEjected; i += 1) {
      const ej = ejectedPool[i]!;
      if (!ej.active) continue;
      ej.life += dt;
      if (ej.life >= ej.maxLife) {
        ej.active = false;
        continue;
      }
      ej.vy -= 14.5 * dt;
      ej.x += ej.vx * dt;
      ej.y = Math.max(0.05, ej.y + ej.vy * dt);
      ej.z += ej.vz * dt;
      const p = ej.life / ej.maxLife;
      const sc = Math.max(0.16, (1 - p * 0.68) * 0.96);
      pTmp.set(ej.x, ej.y, ej.z);
      eTmp.set(-0.2 + p * 0.85, 0, ej.spin * ej.life);
      qTmp.setFromEuler(eTmp);
      sTmp.set(sc, sc, sc);
      mBase.compose(pTmp, qTmp, sTmp);
      ejectedInst.setMatrixAt(activeEjected, mBase);
      ejectedFlashes[activeEjected] = 0.34 * (1 - p);
      ejectedRoles[activeEjected] = ej.role;
      sides.setX(activeEjected, ej.side);
      activeEjected += 1;
    }
    hurtRim.visible = ejectedInst.visible = activeEjected > 0;
    hurtRim.count = ejectedInst.count = activeEjected;
    if (activeEjected > 0) {
      ejectedInst.instanceMatrix.needsUpdate = true;
      ejectedFlashAttr.needsUpdate = true;
      ejectedRoleAttr.needsUpdate = sides.needsUpdate = true;
    }

    shadowInst.instanceMatrix.needsUpdate = true;
    thrusterInst.instanceMatrix.needsUpdate = true;
    squadInst.instanceMatrix.needsUpdate = true;
    frameAttr.needsUpdate = true;
    flashAttr.needsUpdate = true;
    tintAttr.needsUpdate = true;
  };

  const setEnvironment = (liberationWarmth: number, fogColor: THREE.Color, time: number) => {
    leadMat.uniforms.uLiberationWarmth.value = liberationWarmth;
    leadMat.uniforms.uFogColor.value.copy(fogColor);
    leadMat.uniforms.uTime.value = time;
    spriteMat.uniforms.uLiberationWarmth!.value = liberationWarmth;
    spriteMat.uniforms.uFogColor!.value.copy(fogColor);
    spriteMat.uniforms.uTime!.value = time;
    ejectedMat.uniforms.uLiberationWarmth!.value = liberationWarmth;
    ejectedMat.uniforms.uFogColor!.value.copy(fogColor);
    ejectedMat.uniforms.uTime!.value = time;
  };

  const dispose = () => {
    leadMat.dispose();
    hoverDust.dispose();
    trail.dispose();
    gear.dispose();
    coils.dispose();
    squadInst.dispose();
    thrusterInst.dispose();
    shadowInst.dispose();
    spriteGeo.dispose();
    spriteMat.dispose();
    guardMat.dispose();
    aura.dispose();
    auraGeo.dispose();
    auraMat.dispose();
    Object.values(guards).forEach((g) => g.dispose());
    rimMat.dispose();
    hurtRim.dispose();
    ejectedInst.dispose();
    ejectedGeo.dispose();
    ejectedMat.dispose();
    thrusterGeo.dispose();
    thrusterMat.dispose();
    badgeGeo.dispose();
    badgeOutlineGeo.dispose();
    badgeOutlineMat.dispose();
    badgeFillMat.dispose();
    shadowGeo.dispose();
  };

  function getMuzzlePosition(side: number, out: THREE.Vector3) {
    // 立绘枪管顶端相对左上角的位置。沿精灵法线稍向外移，避免闪光被枪身遮挡。
    const dual = courier.visible;
    const u = dual ? (side < 0 ? 0.36 : 0.66) : 0.65;
    const v = dual ? (side < 0 ? 0.10 : 0.12) : electrician.visible ? 0.11 : 0.125;
    out.set((u - 0.5) * spriteGeo.parameters.width, (0.955 - v) * spriteGeo.parameters.height, 0.045);
    if (dual || electrician.visible) out.applyMatrix4(dual ? courier.matrix : electrician.matrix);
    else {
      squadInst.getMatrixAt(0, mBase);
      out.applyMatrix4(mBase);
    }
    out.add(group.position);
  }

  return { group, get comicPuffTexture() { return hoverDust.texture(); }, getMuzzlePosition, triggerHurt, sync, setEnvironment, dispose };
}

/**
 * 8. 终极标杆 Boss「ROUTE-01 调度龙门主机」7.6 米横跨走廊巨构三阶段 3D 实体（100% 紧贴 DESIGN_SPEC.md）：
 * - 降轨入场：从走廊顶轨（y=+8.5）隆隆压降至战位，双侧液压夹轨紧扣混凝土巨柱；
 * - 一阶段（封道调度）：中央对接血曜石监视主脑核心 + 4 块可炸飞 OMNI-404 刻线重甲；
 * - 二阶段（双散热电容拆解）：展开 90% 弧面六边形猩红偏转盾左右滑动，左右龙门翼下悬吊可独立瞄准打爆的炽亮铜芯散热电容舱（附 3D 独立血条，打爆即焦黑歪斜断电！）；
 * - 三阶段（炸甲升双轨激光狂暴）：双电容离线，4 块外甲物理炸飞翻滚坠地，左右双联高压电磁轨道炮下探点火 + 地面红轨预警走廊 + 巨型猩红激光柱；
 * - 解放终结：3.0 秒 5 段连环爆破 + 天窗撕开倾泻金色斜射暖阳光柱（liberationBlend 0->1）！
 */
interface DetachedPlate {
  mesh: THREE.Mesh;
  homePos: THREE.Vector3;
  homeRot: THREE.Euler;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  launched: boolean;
  life: number;
}

export interface Route01GantryBossRig {
  group: THREE.Group;
  sync: (boss: M1BossState | null, time: number, dt: number, warningScale?: number) => void;
  setEnvironment: (liberationWarmth: number, fogColor: THREE.Color, time: number) => void;
  dispose: () => void;
}

export function createRoute01GantryBossRig(
  mats: V2Materials,
  shieldMat: THREE.ShaderMaterial,
  railTelegraphMat: THREE.ShaderMaterial,
  hd2d: Hd2dSpritePack,
): Route01GantryBossRig {
  const group = new THREE.Group();
  const bossRoot = new THREE.Group();
  bossRoot.visible = false;
  group.add(bossRoot);

  const disposables: Array<{ dispose: () => void }> = [];
  const bodyGroup = new THREE.Group();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 14);

  // 1) 天顶悬吊升降导轨（3D 真实钢梁向上直连走廊顶棚，让 Boss 降轨入场结构可信！）
  const railBatch = new GeometryBatcher();
  for (const s of [-1, 1] as const) {
    railBatch.add(unitCyl, 'gunmetal', [s * 3.62, 7.6, -0.25], [0, 0, 0], [0.28, 6.2, 0.28]);
    railBatch.add(unitCyl, 'chrome', [s * 2.95, 7.4, -0.25], [0, 0, 0], [0.11, 5.8, 0.11]);
  }
  const railBuilt = railBatch.buildGroup(mats, new Set<V2MaterialKey>());
  railBuilt.group.children.forEach((c) => c.layers.set(1));
  bodyGroup.add(railBuilt.group);
  disposables.push(...railBuilt.geometries);

  // 2) 第 1 视觉层：7.6m 横跨全走廊高精手绘工业龙门巨构主体（boss_route01_gantry.webp，镂空桁架真实透光！）
  const gantryW = 8.45;
  const gantryH = gantryW / 2.3624; // 精准锁定 1408×596 比例 = 3.577m
  const gantryCenterY = 3.12;
  const gantryGeo = new THREE.PlaneGeometry(gantryW, gantryH);
  const gantryMat = createHd2dSpriteMaterial({
    map: hd2d.bossGantry,
    emissiveMode: 'red',
    emissiveBoost: 0.92,
  });
  const gantryMesh = new THREE.Mesh(gantryGeo, gantryMat);
  gantryMesh.position.set(0, gantryCenterY, 0);
  bodyGroup.add(gantryMesh);
  disposables.push(gantryGeo, gantryMat);

  // 3) 第 2 视觉层：中央独立旋转监视主眼核心（boss_route01_eye.webp，精准嵌入龙门空心眼槽 +0.26m 立体前突视差！）
  const eyeGeo = new THREE.PlaneGeometry(1.56, 1.56);
  const eyeMat = createHd2dSpriteMaterial({
    map: hd2d.bossEye,
    emissiveMode: 'red',
    emissiveBoost: 1.45,
  });
  const eyeMesh = new THREE.Mesh(eyeGeo, eyeMat);
  eyeMesh.position.set(0, gantryCenterY - 0.01, 0.26);
  bodyGroup.add(eyeMesh);
  disposables.push(eyeGeo, eyeMat);

  // 4) 第 3 视觉层：左右翼下独立可破坏「炽亮高温散热电容舱」（boss_route01_capacitor.webp + 独立 3D 血条 + 击毁焦黑断电态！）
  const capGeo = new THREE.PlaneGeometry(1.18, 1.18);
  const capBarBgGeo = new THREE.BoxGeometry(1.36, 0.12, 0.08);
  const capBarFillGeo = new THREE.BoxGeometry(1, 0.095, 0.1);
  capBarFillGeo.translate(0.5, 0, 0);
  disposables.push(capGeo, capBarBgGeo, capBarFillGeo);

  const makeCapacitorPod = (side: -1 | 1) => {
    const pod = new THREE.Group();
    // 严丝合缝挂在龙门两侧翼下电缆挂架正下方（x = ±2.34, y = 1.96，顶环紧扣龙门吊架零悬空！）
    pod.position.set(side * 2.34, 1.96, 0.36);
    const capMat = createHd2dSpriteMaterial({
      map: hd2d.bossCapacitor,
      emissiveMode: 'amber',
      emissiveBoost: 1.38,
    });
    const sprite = new THREE.Mesh(capGeo, capMat);
    const barBg = new THREE.Mesh(capBarBgGeo, mats.obsidian);
    barBg.position.set(0, -0.76, 0.22);
    barBg.layers.set(1);
    const barFill = new THREE.Mesh(capBarFillGeo, mats.glowGold);
    barFill.position.set(-0.65, -0.76, 0.24);
    barFill.layers.set(1);
    pod.add(sprite, barBg, barFill);
    bodyGroup.add(pod);
    disposables.push(capMat);
    return { pod, sprite, capMat, barBg, barFill, side };
  };
  const capLeft = makeCapacitorPod(-1);
  const capRight = makeCapacitorPod(1);

  // 5) 4 块粗黑漫画描边物理爆裂飞甲（三阶段沿跑道向前抛物翻滚飞溅，绝不横穿切在屏幕左右边缘！）
  const plateGeo = new THREE.BoxGeometry(0.92, 0.64, 0.18);
  const plateOutlineGeo = new THREE.BoxGeometry(1.02, 0.74, 0.24);
  const plateInkMat = new THREE.MeshBasicMaterial({ color: '#090c12', side: THREE.BackSide });
  disposables.push(plateGeo, plateOutlineGeo, plateInkMat);
  const plateConfigs: Array<{ pos: [number, number, number]; rot: [number, number, number]; vel: [number, number, number] }> = [
    { pos: [-1.05, 3.25, 0.48], rot: [0.12, -0.22, 0.18], vel: [-1.45, 5.2, 7.6] },
    { pos: [1.05, 3.25, 0.48], rot: [0.12, 0.22, -0.18], vel: [1.45, 5.2, 7.6] },
    { pos: [-2.05, 3.95, 0.44], rot: [-0.08, -0.14, 0.14], vel: [-0.95, 6.2, 5.8] },
    { pos: [2.05, 3.95, 0.44], rot: [-0.08, 0.14, -0.14], vel: [0.95, 6.2, 5.8] },
  ];
  const armorPlates: DetachedPlate[] = plateConfigs.map((cfg, idx) => {
    const mesh = new THREE.Mesh(plateGeo, mats.bossArmor);
    const inkShell = new THREE.Mesh(plateOutlineGeo, plateInkMat);
    mesh.add(inkShell);
    const homePos = new THREE.Vector3(...cfg.pos);
    const homeRot = new THREE.Euler(...cfg.rot);
    mesh.position.copy(homePos);
    mesh.rotation.copy(homeRot);
    mesh.visible = true;
    mesh.layers.set(1);
    bodyGroup.add(mesh);
    return {
      mesh,
      homePos,
      homeRot,
      vel: new THREE.Vector3(...cfg.vel),
      angVel: new THREE.Vector3((idx % 2 === 0 ? 1 : -1) * 7.5, 5.4, (idx < 2 ? 1 : -1) * 8.2),
      launched: false,
      life: 0,
    };
  });

  // 6) 三阶段双联高压电磁轨道炮炽红充能光球（精准贴合 boss_route01_gantry_p3 手绘双联重炮炮口 x = ±2.44, y = 1.72！）
  const muzzleGeo = new THREE.SphereGeometry(0.32, 14, 12);
  const muzzleMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.9, 0.42, 0.16),
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  disposables.push(muzzleGeo, muzzleMat);
  const railMuzzles: THREE.Mesh[] = [];
  for (const s of [-1, 1] as const) {
    const mz = new THREE.Mesh(muzzleGeo, muzzleMat);
    mz.position.set(s * 2.44, 1.72, 0.34);
    mz.visible = false;
    bodyGroup.add(mz);
    railMuzzles.push(mz);
  }

  unitBox.dispose();
  unitCyl.dispose();

  bossRoot.add(bodyGroup);

  // 7) 真实 3D 宽幅弧面六边形猩红玻璃偏转盾（二阶段激活，沿龙门横向左右滑动遮护其中一座散热电容！）
  const bossShieldGeo = new THREE.CylinderGeometry(2.15, 2.15, 2.75, 22, 1, true, -0.78, 1.56);
  const shieldMesh = new THREE.Mesh(bossShieldGeo, shieldMat);
  shieldMesh.position.set(2.32, 1.98, 0.88);
  bossRoot.add(shieldMesh);
  disposables.push(bossShieldGeo);

  // 8) 世界空间三阶段「猩红轨道预警地面走廊」+「发射瞬间巨型红激光柱」（严格消费 getLaneHazardBounds().width = 3.72！）
  const railHazardW = getLaneHazardBounds(0).width;
  const telegraphGeo = new THREE.PlaneGeometry(railHazardW, 22.0);
  telegraphGeo.rotateX(-Math.PI / 2);
  const telegraphMesh = new THREE.Mesh(telegraphGeo, railTelegraphMat);
  telegraphMesh.visible = false;
  telegraphMesh.layers.set(1);
  group.add(telegraphMesh);

  const beamGeo = new THREE.CylinderGeometry(0.36, 0.56, 24.0, 12, 1, true);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.8, 0.25, 0.34),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.visible = false;
  group.add(beamMesh);

  // 9) 解放终结专属：天窗撕开金色体积暖阳光柱（柔和羽化渐变贴图，零矩形硬边，随 liberationBlend 0->1 从天空斜射洒满湿地走廊！）
  const sunCanvas = document.createElement('canvas');
  sunCanvas.width = 128;
  sunCanvas.height = 256;
  const sctx = sunCanvas.getContext('2d');
  if (sctx) {
    const gx = sctx.createLinearGradient(0, 0, 128, 0);
    gx.addColorStop(0.0, 'rgba(255, 224, 138, 0)');
    gx.addColorStop(0.28, 'rgba(255, 224, 138, 0.78)');
    gx.addColorStop(0.5, 'rgba(255, 244, 198, 1.0)');
    gx.addColorStop(0.72, 'rgba(255, 224, 138, 0.78)');
    gx.addColorStop(1.0, 'rgba(255, 224, 138, 0)');
    sctx.fillStyle = gx;
    sctx.fillRect(0, 0, 128, 256);
    sctx.globalCompositeOperation = 'destination-in';
    const gy = sctx.createLinearGradient(0, 0, 0, 256);
    gy.addColorStop(0.0, 'rgba(255,255,255,0.95)');
    gy.addColorStop(0.58, 'rgba(255,255,255,0.55)');
    gy.addColorStop(1.0, 'rgba(255,255,255,0)');
    sctx.fillStyle = gy;
    sctx.fillRect(0, 0, 128, 256);
  }
  const sunShaftTex = new THREE.CanvasTexture(sunCanvas);
  const sunShaftGeo = new THREE.PlaneGeometry(8.2, 22.0);
  const sunShaftMat = new THREE.MeshBasicMaterial({
    map: sunShaftTex,
    color: new THREE.Color(1.45, 1.08, 0.48),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const sunShaftGroup = new THREE.Group();
  sunShaftGroup.visible = false;
  for (const [sx, sz, ry] of [
    [-1.4, -10.0, 0.16],
    [0.4, -13.0, -0.1],
    [1.6, -8.5, -0.22],
  ] as const) {
    const sm = new THREE.Mesh(sunShaftGeo, sunShaftMat);
    sm.position.set(sx, 7.2, sz);
    sm.rotation.set(0, ry, -0.18);
    sm.layers.set(1);
    sunShaftGroup.add(sm);
  }
  group.add(sunShaftGroup);
  disposables.push(telegraphGeo, beamGeo, beamMat, sunShaftTex, sunShaftGeo, sunShaftMat);

  let lastBossInstanceId = -1;
  let lastShieldVisualX = 2.32;
  const plateDetachThresholds = [0.8, 0.62, 0.44, 0.34] as const;

  const sync = (boss: M1BossState | null, time: number, dt: number, warningScale = 1) => {
    if (!boss || (!boss.active && boss.liberationBlend <= 0.01)) {
      bossRoot.visible = false;
      telegraphMesh.visible = false;
      beamMesh.visible = false;
      sunShaftGroup.visible = false;
      gantryMat.uniforms.uMap.value = eyeMat.uniforms.uMap.value = null;
      capLeft.capMat.uniforms.uMap.value = capRight.capMat.uniforms.uMap.value = null;
      lastShieldVisualX = 2.32;
      if (lastBossInstanceId !== -1) {
        lastBossInstanceId = -1;
        gantryMesh.position.y = gantryCenterY;
        eyeMesh.position.y = gantryCenterY - 0.01;
        capLeft.pod.visible = true;
        capRight.pod.visible = true;
        railMuzzles.forEach((mz) => {
          mz.visible = false;
        });
        armorPlates.forEach((p) => {
          p.launched = false;
          p.life = 0;
          p.mesh.visible = true;
          p.mesh.scale.setScalar(1);
          p.mesh.position.copy(p.homePos);
          p.mesh.rotation.copy(p.homeRot);
        });
      }
      return;
    }

    // 新 Boss 实例登场时复位 4 块真实外挂重甲板为附着可见态
    if (boss.bossInstanceId !== lastBossInstanceId) {
      lastBossInstanceId = boss.bossInstanceId;
      armorPlates.forEach((p) => {
        p.launched = false;
        p.life = 0;
        p.mesh.visible = true;
        p.mesh.scale.setScalar(1);
        p.mesh.position.copy(p.homePos);
        p.mesh.rotation.copy(p.homeRot);
      });
    }

    // 胜利后保持温暖阳光柱继续照耀解放的 404 走廊
    if (!boss.active && boss.liberationBlend > 0.01) {
      bossRoot.visible = false;
      telegraphMesh.visible = false;
      beamMesh.visible = false;
      sunShaftGroup.visible = true;
      sunShaftMat.opacity = 0.24 * boss.liberationBlend;
      return;
    }

    bossRoot.visible = true;
    const isEntering = boss.phase === 'entering';
    const isP1 = boss.phase === 1;
    const isToP2 = boss.phase === 'to_phase2';
    const isP2 = boss.phase === 2;
    const isToP3 = boss.phase === 'to_phase3';
    const isP3 = boss.phase === 3;
    const isLiberating = boss.phase === 'liberating';

    // 4 块重甲板按血量阈值（80%/62%/44%/34% 或 P3 强制脱甲）从龙门身上逐块真实脱离并砸地弹跳
    const bossHpRatio = boss.maxHp > 0 ? boss.hp / boss.maxHp : 1;
    armorPlates.forEach((p, idx) => {
      if (!p.launched && (boss.armorDetached || bossHpRatio <= plateDetachThresholds[idx]!)) {
        p.launched = true;
        p.life = 0;
        p.mesh.visible = true;
        p.vel.set(...plateConfigs[idx]!.vel);
      }
    });
    for (const p of armorPlates) {
      if (!p.launched) continue;
      p.life += dt;
      if (p.life > 2.0) {
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 17.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.angVel.x * dt;
      p.mesh.rotation.y += p.angVel.y * dt;
      p.mesh.rotation.z += p.angVel.z * dt;
      if (p.mesh.position.y < 0.14) {
        p.mesh.position.y = 0.14;
        p.vel.y = Math.abs(p.vel.y) * 0.38;
        p.vel.x *= 0.65;
        p.vel.z *= 0.65;
        if (Math.abs(p.vel.y) < 0.7) {
          p.vel.set(0, 0, 0);
          p.angVel.set(0, 0, 0);
        }
      }
      const fade = p.life > 1.55 ? Math.max(0.05, 1 - (p.life - 1.55) / 0.45) : 1;
      p.mesh.scale.setScalar(fade);
    }

    // 从走廊天花板顶轨隆隆降落（entryProgress 0->1 -> y: 8.5 -> 0）
    const easeDrop = 1 - Math.pow(1 - Math.min(1, boss.entryProgress), 3);
    const dropY = (1 - easeDrop) * 8.5;
    // P1 吊爪降落投放节奏 & P3 双轨主炮实发后坐力与追扫转向（纯视觉，0 逻辑耦合）
    const p1CraneDip = isP1 && boss.attackTimer < 0.65 ? Math.sin((1 - Math.max(0, boss.attackTimer) / 0.65) * Math.PI) * -0.26 : 0;
    const p3RecoilZ = isP3 && boss.railBeamFlash > 0.02 ? -boss.railBeamFlash * 0.44 : 0;
    const p3AimLane = boss.railTelegraphLane ?? boss.p3FollowupLane;
    const p3Yaw = isP3 && p3AimLane != null ? (p3AimLane === 0 ? 0.065 : -0.065) : 0;
    const phaseFlash = boss.phaseTransitionFlash ?? 0;
    const phaseSurge = phaseFlash > 0.02 ? Math.sin(phaseFlash * Math.PI) * 0.09 : 0;
    const capRecoilX = isP2 ? (boss.capRightHitFlash - boss.capLeftHitFlash) * 0.14 : 0;
    const shakeAmp = isLiberating
      ? 0.26
      : isToP3 || isToP2 || phaseFlash > 0.1
        ? Math.max(0.16, phaseFlash * 0.22)
        : boss.stunTimer > 0
          ? 0.14
          : 0;
    const shakeX = shakeAmp > 0 ? Math.sin(time * 52) * shakeAmp : 0;
    const hitBack = -boss.hitFlash * 0.18;
    const sinkY = isLiberating ? -boss.phaseProgress * 0.9 : boss.stunTimer > 0 ? -0.18 : 0;
    bossRoot.position.set(shakeX + capRecoilX, dropY + sinkY + p1CraneDip, boss.z + hitBack + p3RecoilZ);
    bossRoot.scale.setScalar(1.0 + phaseSurge);

    bodyGroup.rotation.set(
      isEntering
        ? 0.05
        : isToP3
          ? -0.075 * Math.sin(boss.phaseProgress * Math.PI)
          : isP3 && boss.railBeamFlash > 0.02
            ? -boss.railBeamFlash * 0.085
            : -boss.hitFlash * 0.035,
      p3Yaw,
      isLiberating
        ? Math.sin(time * 28) * 0.08 + boss.phaseProgress * 0.09
        : boss.stunTimer > 0
          ? Math.sin(time * 16) * 0.045
          : 0,
    );

    // 龙门主体、监视主眼与双翼散热电容舱 HD-2D 材质动态绑定（P1-11：兼容 Act 2/3 冷启动切回 Act 1 与首屏懒加载！）
    const useShatteredArt = Boolean(boss.armorDetached || isP3 || isToP3 || isLiberating);
    const desiredMap = useShatteredArt ? hd2d.bossGantryP3 : hd2d.bossGantry;
    if (gantryMat.uniforms.uMap!.value !== desiredMap) {
      gantryMat.uniforms.uMap!.value = desiredMap;
    }
    if (eyeMat.uniforms.uMap!.value !== hd2d.bossEye) {
      eyeMat.uniforms.uMap!.value = hd2d.bossEye;
    }
    if (capLeft.capMat.uniforms.uMap!.value !== hd2d.bossCapacitor) {
      capLeft.capMat.uniforms.uMap!.value = hd2d.bossCapacitor;
    }
    if (capRight.capMat.uniforms.uMap!.value !== hd2d.bossCapacitor) {
      capRight.capMat.uniforms.uMap!.value = hd2d.bossCapacitor;
    }
    gantryMesh.position.y = useShatteredArt ? 2.92 : gantryCenterY;

    const capHitActive = isP2 && (boss.capLeftHitFlash > 0.05 || boss.capRightHitFlash > 0.05);
    gantryMat.uniforms.uHitFlash!.value = Math.max(phaseFlash * 0.55, capHitActive ? 0.0 : boss.hitFlash * 0.38);
    gantryMat.uniforms.uCharred!.value = isLiberating ? boss.phaseProgress * 0.65 : 0;
    if (useShatteredArt) {
      const overdrivePulse = 0.5 + 0.5 * Math.sin(time * 20);
      gantryMat.uniforms.uTint!.value.setRGB(1.16 + overdrivePulse * 0.08, 0.94 - overdrivePulse * 0.04, 0.88);
      gantryMat.uniforms.uEmissiveBoost!.value = 1.65 + overdrivePulse * 0.45 + phaseFlash * 0.8;
    } else if (isP1 && boss.attackTimer < 0.7) {
      // P1 封道投放前警示灯高亮脉动
      gantryMat.uniforms.uTint!.value.setRGB(1.08, 0.95, 0.92);
      gantryMat.uniforms.uEmissiveBoost!.value = 1.15 + Math.sin(time * 22) * 0.25;
    } else {
      gantryMat.uniforms.uTint!.value.setRGB(1.0, 1.0, 1.0);
      gantryMat.uniforms.uEmissiveBoost!.value = 0.92 + phaseFlash * 0.75;
    }

    // 更新左右翼下独立 HD-2D 散热电容舱（明确表达充能 / 暴露 / 受损过热 / 短路熄灭四态）
    const syncCap = (
      podObj: typeof capLeft,
      hp: number,
      maxHp: number,
      broken: boolean,
      hitFlash: number,
    ) => {
      podObj.pod.visible = !useShatteredArt;
      if (useShatteredArt) return;
      const showBar = (isP2 || isToP2) && !broken;
      podObj.barBg.visible = showBar;
      podObj.barFill.visible = showBar;
      const hpRatio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
      if (showBar) {
        podObj.barFill.scale.x = 1.3 * Math.max(0.04, hpRatio);
      }
      if (broken) {
        // 击毁熄灭：垂坠焦黑 + 偶发残余短路微闪
        const shortCircuit = Math.sin(time * 31 + podObj.side * 5) > 0.94 ? 0.42 : 0;
        podObj.pod.rotation.z = podObj.side * 0.36;
        podObj.pod.position.y = 1.72;
        podObj.capMat.uniforms.uCharred!.value = 1.0;
        podObj.capMat.uniforms.uHitFlash!.value = shortCircuit * 0.4;
        podObj.capMat.uniforms.uEmissiveBoost!.value = shortCircuit;
        podObj.capMat.uniforms.uTint!.value.setRGB(0.85, 0.85, 0.9);
        podObj.sprite.scale.setScalar(0.95);
      } else {
        const damaged = isP2 && hpRatio < 0.55;
        const coveredByShield = isP2 && boss.stunTimer <= 0 && (podObj.side < 0 ? boss.shieldVisualX <= -0.95 : boss.shieldVisualX >= 0.95);
        const shudder = damaged ? Math.sin(time * 42 + podObj.side) * 0.055 : 0;
        podObj.pod.rotation.z = hitFlash * podObj.side * 0.16 + shudder;
        podObj.pod.position.y = 1.96 + Math.sin(time * (damaged ? 11 : 4.5) + podObj.side) * (damaged ? 0.07 : 0.045);
        const hot = isP2 ? (coveredByShield ? 0.92 : damaged ? 1.82 : 1.56) : 0.72;
        const pulse = 0.86 + 0.14 * Math.sin(time * (damaged ? 24 : 11) + podObj.side);
        podObj.capMat.uniforms.uCharred!.value = damaged ? (1 - hpRatio) * 0.25 : 0.0;
        podObj.capMat.uniforms.uHitFlash!.value = hitFlash * 0.52;
        podObj.capMat.uniforms.uEmissiveBoost!.value = hot * pulse;
        podObj.capMat.uniforms.uTint!.value.setRGB(damaged ? 1.24 : 1.0, damaged ? 0.88 : 1.0, damaged ? 0.78 : 1.0);
        const sw = 1.0 + hitFlash * 0.12 + (damaged ? 0.04 * Math.sin(time * 28) : 0);
        podObj.sprite.scale.set(sw, 1.0 / Math.sqrt(sw), 1);
      }
    };
    syncCap(capLeft, boss.capLeftHp, boss.capLeftMaxHp, boss.capLeftBroken, boss.capLeftHitFlash);
    syncCap(capRight, boss.capRightHp, boss.capRightMaxHp, boss.capRightBroken, boss.capRightHitFlash);

    // 三阶段双联高压电磁轨道炮炽红蓄能/开火炮口闪焰 + 后坐回弹！
    const railDeploy = useShatteredArt ? 1.0 : 0.0;
    railMuzzles.forEach((mz, i) => {
      const charging = boss.railTelegraphLane === i;
      const firing = boss.railBeamLane === i && boss.railBeamFlash > 0.02;
      const queuedFollowup = !charging && !firing && boss.p3FollowupLane === i && boss.p3FollowupTimer > 0;
      mz.visible = useShatteredArt && !isLiberating;
      const pulse = firing
        ? 1.65 + boss.railBeamFlash * 1.55
        : charging
          ? 0.98 + boss.railTelegraphProgress * 1.15 + Math.sin(time * 34) * 0.18
          : queuedFollowup
            ? 0.68 + Math.sin(time * 20) * 0.14
            : 0.42 + Math.sin(time * 10 + i) * 0.08;
      mz.position.z = 0.34 - (firing ? boss.railBeamFlash * 0.26 : 0);
      mz.scale.setScalar(pulse);
    });

    // 中央独立旋转 HD-2D 监视主眼（解放期失焦漂移 + 暗红熄火）
    eyeMesh.position.y = useShatteredArt ? 3.435 : gantryCenterY - 0.01;
    const eyeBaseScale = useShatteredArt ? 0.68 : 1.0;
    const eyeSpin = isLiberating ? 0.2 : isP3 || isToP3 ? 2.4 : isP2 ? 1.15 : 0.55;
    eyeMesh.rotation.z = isLiberating
      ? Math.sin(time * 4) * 0.14 * (1 - boss.phaseProgress) + boss.phaseProgress * 0.45
      : Math.sin(time * eyeSpin) * 0.42 + (isP3 ? time * 1.4 : 0);
    const eyePulse = eyeBaseScale * (1.0 + railDeploy * 0.08) * (1.0 + Math.sin(time * (isP3 ? 18 : 5.5)) * 0.055);
    eyeMesh.scale.setScalar(isLiberating ? Math.max(0.36, eyeBaseScale * (1.0 - boss.phaseProgress * 0.48)) : eyePulse);
    eyeMat.uniforms.uHitFlash!.value = boss.hitFlash * 0.32;
    eyeMat.uniforms.uCharred!.value = isLiberating ? Math.min(1, boss.phaseProgress * 0.95) : 0;
    if (isLiberating) {
      const fade = Math.max(0.12, 1 - boss.phaseProgress);
      eyeMat.uniforms.uTint!.value.setRGB(0.9 + fade * 0.3, 0.72 * fade + 0.2, 0.65 * fade + 0.18);
      eyeMat.uniforms.uEmissiveBoost!.value = Math.max(0.12, 1.4 * fade + (Math.sin(time * 37) > 0.75 ? 0.45 * fade : 0));
    } else if (isP3 || isToP3 || boss.stunTimer > 0) {
      eyeMat.uniforms.uTint!.value.setRGB(1.25, 0.95, 0.72);
      eyeMat.uniforms.uEmissiveBoost!.value = 2.1 + Math.sin(time * 20) * 0.45;
    } else {
      eyeMat.uniforms.uTint!.value.setRGB(1.0, 1.0, 1.0);
      eyeMat.uniforms.uEmissiveBoost!.value = 1.45;
    }

    // 二阶段 90% 弧面六边形偏转盾直接消费引擎确定性 shieldVisualX，横移期间叠加机械导轨侧倾
    const shieldVel = dt > 1e-4 ? (boss.shieldVisualX - lastShieldVisualX) / dt : 0;
    lastShieldVisualX = boss.shieldVisualX;
    shieldMesh.visible = isP2 && boss.stunTimer <= 0;
    shieldMesh.position.x = boss.shieldVisualX;
    shieldMesh.rotation.y = (boss.shieldVisualX / 2.32) * 0.18;
    shieldMesh.rotation.z = THREE.MathUtils.clamp(-shieldVel * 0.018, -0.11, 0.11);

    // 地面猩红轨道预警走廊（严格消费 getLaneHazardBounds，内侧红边精确对应 ±0.20 判定线！）
    if (boss.railTelegraphLane !== null) {
      const bounds = getLaneHazardBounds(boss.railTelegraphLane);
      telegraphMesh.visible = true;
      telegraphMesh.position.set(bounds.centerX, 0.045, boss.z + 11.4);
      const progress = boss.railTelegraphProgress;
      updateTacticalWarning(railTelegraphMat, 'boss', time, progress, (1 - progress) * 1.15 * warningScale, 22);
    } else {
      telegraphMesh.visible = false;
    }

    // 轨道激光发射瞬间巨型红柱（与预警走廊完全居中对齐）
    if (boss.railBeamFlash > 0.02 && boss.railBeamLane !== null) {
      const bounds = getLaneHazardBounds(boss.railBeamLane);
      beamMesh.visible = true;
      beamMesh.position.set(bounds.centerX, 1.38, boss.z + 12.2);
      const wScale = 0.85 + boss.railBeamFlash * 1.45;
      beamMesh.scale.set(wScale, wScale, 1);
      beamMat.opacity = boss.railBeamFlash * 0.96;
    } else {
      beamMesh.visible = false;
    }

    // 解放终结：金色斜射暖阳光柱破顶而下！
    if (boss.liberationBlend > 0.01) {
      sunShaftGroup.visible = true;
      sunShaftMat.opacity = 0.28 * boss.liberationBlend;
    } else {
      sunShaftGroup.visible = false;
    }
  };

  const setEnvironment = (liberationWarmth: number, fogColor: THREE.Color, time: number) => {
    for (const m of [gantryMat, eyeMat, capLeft.capMat, capRight.capMat]) {
      m.uniforms.uLiberationWarmth!.value = liberationWarmth;
      m.uniforms.uFogColor!.value.copy(fogColor);
      m.uniforms.uTime!.value = time;
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return { group, sync, setEnvironment, dispose };
}

/**
 * 8.5. CH.01 新增 4 类特种战术机械小怪池（与蜘蛛/盾卫彻底区分轮廓，一眼认出机制与克制关系！）：
 * - 401 高空狙击引导机（双翼悬停高空 + 红色激光瞄准线直指目标车道）；
 * - 408 路障投放吊机（黄黑机械抓手吊运集装箱，打爆即阻止封路）；
 * - 200 保洁维修机（瓷白翠绿浮球 + 实时翠绿维修光束连向受伤 AI 队友）；
 * - 503 满载无人货车（宽体白红重型箱式货车 + 双炽橙爆闪车灯，狂奔冲锋可勾引撞爆橙核/AI 内讧！）。
 */
export interface SpecialEnemyPoolStats {
  logical: number;
  rendered: number;
  dropped: number;
  logicalAct: number;
  renderedAct: number;
  droppedAct: number;
}

export interface SpecialEnemyPool {
  group: THREE.Group;
  sync: (enemies: readonly M1Enemy[], time: number, hits?: EnemyHitMotion, roadSpeed?: number) => void;
  setEnvironment: (liberationWarmth: number, fogColor: THREE.Color, time: number) => void;
  getPoolStats: () => SpecialEnemyPoolStats;
  dispose: () => void;
}

export function createSpecialEnemyPool(mats: V2Materials, hd2d: Hd2dSpritePack): SpecialEnemyPool {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  // 401、200、408、扫描机及分幕机制怪可拆 3D 护甲共用同一实体批次（0 新增 DrawCall）
  const shell = new MovingParts(group, 'ServiceArmor', 260, new THREE.BoxGeometry());
  const windings = new MovingParts(group, 'ServiceCoils', 48, new THREE.TorusGeometry(1, 0.14, 5, 16), true);
  // 受伤才浮现的机制怪/盾卫迷你血条与白色延迟扣血残影（全屏合批仅占 1 DrawCall）
  const hpBars = new MovingParts(group, 'EnemyHpBars', 108, new THREE.BoxGeometry(), true);
  disposables.push(shell, windings, hpBars);
  const unitSph = new THREE.SphereGeometry(0.5, 14, 10);

  const emeraldMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.28, 2.35, 1.05),
    toneMapped: false,
  });
  const sniperLaserMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(2.6, 0.16, 0.24),
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const healBeamMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(0.25, 2.5, 1.15),
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  disposables.push(emeraldMat, sniperLaserMat, healBeamMat);

  // A. 401 高空狙击引导机原型（附带与 getLaneHazardBounds 100% 一致的地面危险边界带，P0-02）
  const warningPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  disposables.push(warningPlane);
  function warningBand(pattern: 'sniper' | 'truck' | 'wave' | 'audit') {
    const material = createTacticalWarningMaterial(pattern);
    const plane = new THREE.Mesh(warningPlane, material);
    plane.visible = false;
    disposables.push(material);
    group.add(plane);
    return plane;
  }

  const snipers: Array<{
    root: THREE.Group;
    laser: THREE.Line;
    positions: Float32Array;
    dangerBand: ReturnType<typeof warningBand>;
  }> = [];
  for (let i = 0; i < 3; i += 1) {
    const root = new THREE.Group();
    root.visible = false;
    const positions = new Float32Array(6);
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const laser = new THREE.Line(lGeo, sniperLaserMat);
    laser.visible = false;
    laser.frustumCulled = false;

    const dangerBand = warningBand('sniper');
    group.add(root, laser);
    disposables.push(lGeo);
    snipers.push({ root, laser, positions, dangerBand });
  }

  const cargoGeo = new THREE.BoxGeometry(1.18, 0.72, 1.22);
  const cargoInkGeo = new THREE.BoxGeometry(1.26, 0.8, 1.3);
  disposables.push(cargoGeo, cargoInkGeo);

  const cranes: Array<{ root: THREE.Group; cargo: THREE.Mesh }> = [];
  for (let i = 0; i < 2; i += 1) {
    const root = new THREE.Group();
    root.visible = false;
    const cargo = new THREE.Mesh(cargoGeo, mats.bossArmor);
    cargo.add(new THREE.Mesh(cargoInkGeo, mats.comicInk));
    cargo.position.set(0, -0.95, 0);
    root.add(cargo);
    group.add(root);
    cranes.push({ root, cargo });
  }

  // C. 200 保洁维修机原型（瓷白浮球 + 粗黑漫画描边 + 旋转翡翠环 + 实时绿色维修光束）
  const healRingGeo = new THREE.TorusGeometry(0.64, 0.055, 8, 20);
  healRingGeo.rotateX(Math.PI / 2);
  const healOrbGeo = new THREE.SphereGeometry(0.22, 10, 8);
  disposables.push(healRingGeo, healOrbGeo);

  const healers: Array<{ root: THREE.Group; ring: THREE.Mesh; beam: THREE.Line; positions: Float32Array }> = [];
  for (let i = 0; i < 3; i += 1) {
    const root = new THREE.Group();
    root.visible = false;
    const ring = new THREE.Mesh(healRingGeo, emeraldMat);
    const orb = new THREE.Mesh(healOrbGeo, emeraldMat);
    orb.position.set(0, 0.02, 0.44);
    root.add(ring, orb);
    const positions = new Float32Array(6);
    const bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const beam = new THREE.Line(bGeo, healBeamMat);
    beam.visible = false;
    beam.frustumCulled = false;
    group.add(root, beam);
    disposables.push(bGeo);
    healers.push({ root, ring, beam, positions });
  }

  // D. 503 满载无人货车（预警带消费 getLaneHazardBounds 宽 3.72 / 中心 ±1.66 并置于世界空间零抖动，P0-02）
  const truckGeo = new THREE.PlaneGeometry(2.92, 2.92);
  truckGeo.translate(0, 2.92 * 0.46, 0);
  const truckShadowGeo = new THREE.PlaneGeometry(2.4, 1.9);
  truckShadowGeo.rotateX(-Math.PI / 2);
  disposables.push(truckGeo, truckShadowGeo);
  const truckMats: THREE.ShaderMaterial[] = [];
  const trucks: Array<{
    root: THREE.Group;
    sprite: THREE.Mesh;
    mat: THREE.ShaderMaterial;
    warnStrip: ReturnType<typeof warningBand>;
  }> = [];
  for (let i = 0; i < 3; i += 1) {
    const root = new THREE.Group();
    root.visible = false;
    const mat = createHd2dSpriteMaterial({
      map: hd2d.truck503,
      emissiveMode: 'auto',
      emissiveBoost: 1.05,
    });
    truckMats.push(mat);
    const sprite = new THREE.Mesh(truckGeo, mat);
    sprite.rotation.x = -0.15;
    const sh = new THREE.Mesh(truckShadowGeo, mats.contactShadow);
    sh.position.set(0.18, 0.02, 0.14);
    sh.layers.set(1);
    const warnStrip = warningBand('truck');
    root.add(sh, sprite);
    group.add(root);
    trucks.push({ root, sprite, mat, warnStrip });
    disposables.push(mat);
  }

  // E. Act 2/3 学习型扫描无人机（patch_drone：紫青环翼无人机 + 向下扫描锥束指示预测车道）
  const patchRingGeo = new THREE.TorusGeometry(0.68, 0.075, 8, 18);
  patchRingGeo.rotateX(Math.PI / 2);
  const patchConeGeo = new THREE.ConeGeometry(1.15, 2.8, 12, 1, true);
  patchConeGeo.translate(0, -1.4, 0);
  const patchConeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.65, 0.35, 2.2),
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const patchCoreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.5, 1.8, 2.4),
    toneMapped: false,
  });
  disposables.push(patchRingGeo, patchConeGeo, patchConeMat, patchCoreMat);
  const patchDrones: Array<{ root: THREE.Group; ring: THREE.Mesh; cone: THREE.Mesh }> = [];
  for (let i = 0; i < 3; i += 1) {
    const root = new THREE.Group();
    root.visible = false;
    const core = new THREE.Mesh(unitSph, patchCoreMat);
    core.scale.setScalar(0.75);
    const ring = new THREE.Mesh(patchRingGeo, mats.obsidian);
    const cone = new THREE.Mesh(patchConeGeo, patchConeMat);
    root.add(core, ring, cone);
    group.add(root);
    patchDrones.push({ root, ring, cone });
  }

  // M4a：彻底替换旧 4 槽 actSlots，改为 5 组按需显隐 InstancedMesh 批处理（每类上限 24，满屏并发零空气怪）
  const ring = new THREE.RingGeometry(0.91, 1, 32).rotateX(-Math.PI / 2);
  const arcMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.65, 2.6, 3), toneMapped: false });
  disposables.push(ring, arcMat, unitSph);

  const ACT_BATCH_CAP = 24;
  const makeActSpecBatch = (
    emissiveMode: 'auto' | 'cyan' | 'red' | 'amber' | 'afterimage',
    transparent = false,
  ) => {
    const geo = new THREE.PlaneGeometry(1, 1);
    const frames = new Float32Array(ACT_BATCH_CAP);
    const flashes = new Float32Array(ACT_BATCH_CAP);
    const tints = new Float32Array(ACT_BATCH_CAP * 3);
    for (let i = 0; i < ACT_BATCH_CAP; i += 1) {
      tints[i * 3] = 1;
      tints[i * 3 + 1] = 1;
      tints[i * 3 + 2] = 1;
    }
    const frameAttr = new THREE.InstancedBufferAttribute(frames, 1);
    const flashAttr = new THREE.InstancedBufferAttribute(flashes, 1);
    const tintAttr = new THREE.InstancedBufferAttribute(tints, 3);
    const roleAttr = new THREE.InstancedBufferAttribute(new Float32Array(ACT_BATCH_CAP), 1);
    geo.setAttribute('aFrame', frameAttr);
    geo.setAttribute('aHitFlash', flashAttr);
    geo.setAttribute('aTint', tintAttr);
    geo.setAttribute('aRole', roleAttr);
    const mat = createInstancedHd2dSpriteMaterial({
      map: hd2d.engineerHover,
      cols: 1,
      transparent,
      emissiveMode,
      emissiveBoost: 1.1,
    });
    mat.uniforms.uMap!.value = null;
    const mesh = new THREE.InstancedMesh(geo, mat, ACT_BATCH_CAP);
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    disposables.push(mesh, geo, mat);
    return { mesh, mat, flashes, flashAttr, count: 0 };
  };

  // 注意顺序：prismBatch -> prismEchoBatch -> auditBatch 与 hd2dRebind 既有断言严格对齐
  const voltLeechBatch = makeActSpecBatch('cyan');
  const wardenBatch = makeActSpecBatch('cyan');
  const prismBatch = makeActSpecBatch('auto');
  const prismEchoBatch = makeActSpecBatch('afterimage', true);
  const auditBatch = makeActSpecBatch('red');
  const actSpecBatches = [voltLeechBatch, wardenBatch, prismBatch, prismEchoBatch, auditBatch] as const;

  const jumpSlots = Array.from({ length: 6 }, () => {
    const arcPoints = new THREE.BufferAttribute(new Float32Array(17 * 3), 3);
    const arcGeo = new THREE.BufferGeometry().setAttribute('position', arcPoints);
    const jumpArc = new THREE.Line(arcGeo, arcMat);
    jumpArc.frustumCulled = false;
    jumpArc.visible = false;
    const landing = new THREE.Mesh(ring, mats.glowCyan);
    landing.visible = false;
    group.add(jumpArc, landing);
    disposables.push(arcGeo);
    return { arcPoints, jumpArc, landing };
  });

  const wardenWaves = Array.from({ length: ACT_BATCH_CAP }, () => {
    const wave = new THREE.Group();
    wave.name = 'WardenTelegraph';
    wave.visible = false;
    const band = warningBand('wave');
    band.visible = true;
    wave.add(band);
    group.add(wave);
    return { wave, band };
  });
  const auditLanes = Array.from({ length: ACT_BATCH_CAP }, () => warningBand('audit'));

  const prismHalos = Array.from({ length: 12 }, () => {
    const halo = new THREE.Mesh(ring, mats.glowGold);
    halo.visible = false;
    group.add(halo);
    return halo;
  });

  const hiddenActM = new THREE.Matrix4().makeScale(0, 0, 0);
  const actM = new THREE.Matrix4();
  const actPos = new THREE.Vector3();
  const actQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0, 0));
  const actScale = new THREE.Vector3();

  const spriteMats = [...truckMats, ...actSpecBatches.map((b) => b.mat)];
  const lastStats: SpecialEnemyPoolStats = {
    logical: 0,
    rendered: 0,
    dropped: 0,
    logicalAct: 0,
    renderedAct: 0,
    droppedAct: 0,
  };

  let jumpIdx = 0;
  let waveIdx = 0;
  let auditIdx = 0;
  let haloIdx = 0;
  const hpTrails = new Map<number, { trail: number; hold: number }>();
  interface DyingSpecial {
    role: M1Enemy['role'];
    isHoloDecoy?: boolean;
    x: number;
    y: number;
    z: number;
    size: number;
    vx: number;
    vy: number;
    vz: number;
    spinZ: number;
    age: number;
    maxAge: number;
  }
  const prevLiveSpecials = new Map<
    number,
    { role: M1Enemy['role']; isHoloDecoy?: boolean; x: number; y: number; z: number; size: number }
  >();
  const dyingSpecials = new Map<number, DyingSpecial>();
  let lastSpecialSyncTime = -1;

  const syncActEnemy = (
    e: M1Enemy,
    time: number,
    hits: EnemyHitMotion | undefined,
    armorColor: string,
    trimColor: string,
  ): boolean => {
    const tex =
      e.role === 'volt_leech'
        ? hd2d.enemyVoltLeech
        : e.role === 'capacitor_warden'
        ? hd2d.enemyCapacitorWarden
        : e.role === 'prism_weaver'
        ? hd2d.enemyPrismWeaver
        : hd2d.enemyAuditDrone;
    if (!tex) return false;
    const batch =
      e.role === 'volt_leech'
        ? voltLeechBatch
        : e.role === 'capacitor_warden'
        ? wardenBatch
        : e.role === 'prism_weaver'
        ? e.isHoloDecoy
          ? prismEchoBatch
          : prismBatch
        : auditBatch;
    if (batch.count >= ACT_BATCH_CAP) return false;

    const size = e.role === 'capacitor_warden' ? 3 : e.role === 'volt_leech' ? 2.05 : 2.55;
    let y = size * 0.45 + Math.sin(time * 5 + e.id) * 0.09;
    if (e.role === 'volt_leech' && e.leapTargetLane != null && e.leapProgress! < 1) {
      const target = LANE_X[e.leapTargetLane];
      const progress = e.leapProgress!;
      y += Math.sin(progress * Math.PI) * 0.92;
      if (jumpIdx < jumpSlots.length) {
        const js = jumpSlots[jumpIdx++]!;
        js.jumpArc.visible = js.landing.visible = true;
        js.landing.position.set(target, 0.06, e.z);
        js.landing.scale.setScalar(0.55 + progress * 0.42);
        for (let j = 0; j < js.arcPoints.count; j++) {
          const u = j / (js.arcPoints.count - 1);
          const height = Math.sin(u * Math.PI) * (1.55 + 0.18 * Math.sin(j * 4 + time * 42));
          js.arcPoints.setXYZ(j, target * (2 * u - 1), 0.2 + height, e.z);
        }
        js.arcPoints.needsUpdate = true;
      }
    } else if (e.role === 'capacitor_warden' && e.wardenPulseProgress) {
      const progress = e.wardenPulseProgress;
      if (waveIdx < wardenWaves.length) {
        const { wave, band } = wardenWaves[waveIdx++]!;
        const { centerX, width } = getLaneHazardBounds(laneOf(e.x));
        const length = PLAYER_Z + 1 - e.z;
        wave.visible = true;
        wave.position.set(centerX, 0.06, e.z + length / 2);
        band.scale.set(width, 1, length);
        updateTacticalWarning(band.material, 'wave', time, progress, (1 - progress) * 1.45, length);
      }
    } else if (e.role === 'audit_turret_drone') {
      y += 1.85;
      if (e.auditTargetLane != null && auditIdx < auditLanes.length) {
        const progress = e.auditLockProgress ?? 0;
        const audit = auditLanes[auditIdx++]!;
        const { centerX, width } = getLaneHazardBounds(e.auditTargetLane);
        const length = PLAYER_Z + 1 - e.z;
        audit.visible = true;
        audit.position.set(centerX, 0.07, e.z + length / 2);
        audit.scale.set(width, 1, length);
        updateTacticalWarning(audit.material, 'audit', time, progress, (1 - progress) * 1.35, length);
      }
    } else if (e.role === 'prism_weaver') {
      y += 0.45;
      if (haloIdx < prismHalos.length) {
        const halo = prismHalos[haloIdx++]!;
        halo.visible = true;
        halo.position.set(e.x, 0.12, e.z);
        halo.scale.setScalar(0.9 + Math.sin(time * 5) * 0.14);
        halo.material = e.isHoloDecoy ? mats.glowCyan : mats.glowGold;
      }
    }

    const idx = batch.count++;
    const pose = hits?.get(e.id);
    const compression = pose?.compression ?? 0;
    const knockZ = -(pose?.lean ?? 0) * 0.36;
    actPos.set(e.x, y, e.z + knockZ);
    actScale.set(size * (1 + compression), size * (1 - compression), size);
    actM.compose(actPos, actQuat, actScale);
    batch.mesh.setMatrixAt(idx, actM);
    batch.flashes[idx] = e.hitFlash;

    // 分幕实体机制怪双侧挂载真实可拆 3D 护甲板：66% 掉左甲，33% 掉右甲（与 FX 飞甲 1:1 严格同步）
    if (!e.isHoloDecoy && e.maxHp > 0) {
      const hpRatio = e.hp / e.maxHp;
      const sideOffset = e.role === 'capacitor_warden' ? 0.96 : 0.72;
      const plateH = e.role === 'capacitor_warden' ? 0.74 : 0.56;
      if (hpRatio > 0.66) {
        shell.add(armorColor, e.x - sideOffset, y + 0.06, e.z + knockZ + 0.16, 0.24, plateH, 0.36, 0, 0, 0.22);
      }
      if (hpRatio > 0.33) {
        shell.add(trimColor, e.x + sideOffset, y + 0.06, e.z + knockZ + 0.16, 0.24, plateH, 0.36, 0, 0, -0.22);
      }
    }
    prevLiveSpecials.set(e.id, {
      role: e.role,
      isHoloDecoy: e.isHoloDecoy,
      x: e.x,
      y,
      z: e.z,
      size,
    });
    return true;
  };

  const sync = (enemies: readonly M1Enemy[], time: number, hits?: EnemyHitMotion, roadSpeed = 12.6) => {
    const dt =
      lastSpecialSyncTime >= 0 && time >= lastSpecialSyncTime ? Math.min(0.05, time - lastSpecialSyncTime) : 1 / 60;
    if (time < lastSpecialSyncTime || enemies.length === 0) {
      prevLiveSpecials.clear();
      dyingSpecials.clear();
      hpTrails.clear();
    }
    lastSpecialSyncTime = time;
    const dam = hd2d.activeActId === 'act2';
    const temple = hd2d.activeActId === 'act3';
    const casing = dam ? '#c57844' : temple ? '#e4e8e7' : '#ecad2e';
    const trim = dam ? '#478d89' : temple ? '#cfa656' : '#4e6983';
    const optic = dam ? '#55f7ff' : temple ? '#ff566c' : '#ffb331';
    patchConeMat.color.set(optic);
    patchCoreMat.color.set(optic);
    shell.begin();
    windings.begin();
    hpBars.begin();
    for (const tm of truckMats) {
      if (tm.uniforms.uMap!.value !== hd2d.truck503) {
        tm.uniforms.uMap!.value = hd2d.truck503;
      }
    }
    let si = 0;
    let ci = 0;
    let hi = 0;
    let ti = 0;
    let pi = 0;
    let logical = 0;
    let rendered = 0;
    let dropped = 0;
    let logicalAct = 0;
    let renderedAct = 0;
    let droppedAct = 0;
    jumpIdx = 0;
    waveIdx = 0;
    auditIdx = 0;
    haloIdx = 0;
    for (const js of jumpSlots) js.jumpArc.visible = js.landing.visible = false;
    for (const ww of wardenWaves) ww.wave.visible = false;
    for (const al of auditLanes) al.visible = false;
    for (const h of prismHalos) h.visible = false;
    for (const b of actSpecBatches) b.count = 0;
    const currentLiveSpecialIds = new Set<number>();
    const currentHpIds = new Set<number>();

    const drawEnemyHpBar = (e: M1Enemy, barY: number, width = 1.24) => {
      if (e.maxHp <= 0 || e.hp >= e.maxHp * 0.995 || e.z < -32 || e.z > 2.6) return;
      currentHpIds.add(e.id);
      const ratio = Math.max(0.02, Math.min(1, e.hp / e.maxHp));
      let st = hpTrails.get(e.id);
      if (!st) {
        st = { trail: 1, hold: 0.1 };
        hpTrails.set(e.id, st);
      }
      if (ratio < st.trail) {
        if (st.hold > 0) {
          st.hold = Math.max(0, st.hold - dt);
        } else {
          st.trail = Math.max(ratio, st.trail - dt * 1.55);
        }
      } else {
        st.trail = ratio;
        st.hold = 0.09;
      }
      // 1) 粗黑背板；2) 格斗/动作级白色延迟扣血残影；3) 状态分色当前血条
      hpBars.add('#0c131d', e.x, barY, e.z + 0.18, width + 0.1, 0.16, 0.06);
      if (st.trail > ratio + 0.01) {
        const tw = width * st.trail;
        hpBars.add('#fff6e5', e.x - (width - tw) * 0.5, barY, e.z + 0.215, tw, 0.1, 0.05);
      }
      const exposed = (e.mechanicExposedTimer ?? 0) > 0;
      const fillHex = exposed ? '#ffe052' : ratio <= 0.34 ? '#ff3a54' : '#ff982b';
      const fw = width * ratio;
      hpBars.add(fillHex, e.x - (width - fw) * 0.5, barY, e.z + 0.245, fw, 0.1, 0.05);
    };

    for (const e of enemies) {
      if (e.dead || e.z < -56 || e.z > 6.0) continue;
      if (e.role === 'shieldbot') {
        drawEnemyHpBar(e, 2.28 * e.scale, 1.18);
        continue;
      }
      if (e.role === 'drone') continue;
      logical += 1;
      currentLiveSpecialIds.add(e.id);
      const hpRatio = e.maxHp > 0 ? e.hp / e.maxHp : 1;
      const hasLeftArmor = hpRatio > 0.66;
      const hasRightArmor = hpRatio > 0.33;
      if (
        e.role === 'volt_leech' ||
        e.role === 'capacitor_warden' ||
        e.role === 'prism_weaver' ||
        e.role === 'audit_turret_drone'
      ) {
        logicalAct += 1;
        if (syncActEnemy(e, time, hits, casing, trim)) {
          rendered += 1;
          renderedAct += 1;
          if (!e.isHoloDecoy) {
            const barY = e.role === 'audit_turret_drone' ? 4.05 : e.role === 'capacitor_warden' ? 3.15 : 2.55;
            drawEnemyHpBar(e, barY, 1.32);
          }
        } else {
          dropped += 1;
          droppedAct += 1;
        }
        continue;
      }
      const pose = hits?.get(e.id);
      const lean = pose?.lean ?? 0;
      const compression = pose?.compression ?? 0;
      if (e.role === 'patch_drone') {
        if (pi < patchDrones.length) {
          const slot = patchDrones[pi++]!;
          slot.root.visible = true;
          const py = 2.85 + Math.sin(time * 5.2 + e.id) * 0.16;
          slot.root.position.set(e.x, py, e.z - lean * 0.36);
          slot.root.scale.set(1 + compression, 1 - compression, 1);
          slot.ring.rotation.z = time * 4.5;
          slot.root.updateMatrix();
          const base = slot.root.matrix;
          for (const s of [-1, 1]) {
            if ((s < 0 && !hasLeftArmor) || (s > 0 && !hasRightArmor)) continue;
            shell.add(casing, s * 0.46, 0.06, 0, 0.42, 0.31, 0.62, 0, 0, temple ? s * 0.78 : 0, base);
            if (dam) windings.add(trim, s * 0.58, 0, 0, 0.46, 0.46, 0.46, 0, 0.35, 0, base);
            else shell.add(trim, s * 0.49, 0.27, 0, 0.14, temple ? 0.67 : 0.33, 0.23, 0, 0, -s * 0.46, base);
          }
          slot.cone.scale.setScalar(0.92 + Math.sin(time * 12 + e.id) * 0.12);
          drawEnemyHpBar(e, py + 0.85, 1.18);
          prevLiveSpecials.set(e.id, { role: e.role, x: e.x, y: py, z: e.z, size: 1 });
          rendered += 1;
        } else {
          dropped += 1;
        }
        continue;
      }
      if (e.role === 'sniper_drone') {
        if (si >= snipers.length) {
          dropped += 1;
          continue;
        }
        rendered += 1;
        const slot = snipers[si++]!;
        slot.root.visible = true;
        const hoverY = 3.15 + Math.sin(time * 4.2 + e.id) * 0.14;
        slot.root.position.set(e.x, hoverY, e.z - lean * 0.36);
        slot.root.scale.set(1 + compression, 1 - compression, 1);
        slot.root.rotation.set(0.14 - lean * 0.26, 0, Math.sin(time * 3 + e.id) * 0.08);
        slot.root.updateMatrix();
        const base = slot.root.matrix;
        shell.add(hasRightArmor ? '#243549' : '#161e29', 0, 0, 0, 0.77, 0.51, 0.88, 0, 0, temple ? 0.79 : 0, base);
        shell.add('#ff3352', 0, -0.06, 0.49, 0.29, 0.23, 0.12, 0, 0, 0, base);
        windings.add(optic, 0, -0.06, 0.54, 0.23, 0.23, 0.23, 0, 0, 0, base);
        // 左右机翼装甲按 66%/33% 血量真实脱落消失，露出裸机中枢
        for (const s of [-1, 1]) {
          if ((s < 0 && !hasLeftArmor) || (s > 0 && !hasRightArmor)) continue;
          shell.add(casing, s * 0.69, 0.12, 0, 0.84, 0.21, 0.51, 0, 0, s * (temple ? 0.84 : 0.23), base);
          if (dam) {
            windings.add('#54feff', s * 0.71, 0.16, 0.31, 0.38, 0.38, 0.38, 0, 0, 0, base);
            windings.add(casing, s * 0.71, 0.16, 0.25, 0.48, 0.48, 0.48, 0, 0, 0, base);
          } else shell.add(trim, s * 0.91, 0, 0.09, 0.31, 0.49, 0.52, 0, 0, temple ? -s * 0.78 : 0, base);
        }
        drawEnemyHpBar(e, hoverY + 0.88, 1.24);
        prevLiveSpecials.set(e.id, { role: e.role, x: e.x, y: hoverY, z: e.z, size: 1 });
        if (e.sniperTargetLane != null) {
          const bounds = getLaneHazardBounds(e.sniperTargetLane);
          slot.laser.visible = e.sniperLockProgress < 0.78 || Math.floor(time * 28) % 2 === 0;
          slot.positions[0] = e.x;
          slot.positions[1] = hoverY - 0.1;
          slot.positions[2] = e.z + 0.45;
          slot.positions[3] = bounds.centerX;
          slot.positions[4] = 0.22;
          slot.positions[5] = PLAYER_Z;
          (slot.laser.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

          slot.dangerBand.visible = true;
          slot.dangerBand.position.set(bounds.centerX, 0.052, PLAYER_Z - 1.2);
          slot.dangerBand.scale.set(bounds.width, 1, 10.4);
          const progress = e.sniperLockProgress;
          updateTacticalWarning(slot.dangerBand.material, 'sniper', time, progress, (1 - progress) * 1.32, 10.4);
        } else {
          slot.laser.visible = false;
          slot.dangerBand.visible = false;
        }
      } else if (e.role === 'crane_builder') {
        if (ci >= cranes.length) {
          dropped += 1;
          continue;
        }
        rendered += 1;
        const slot = cranes[ci++]!;
        slot.root.visible = true;
        const cy = 3.55 + Math.sin(time * 3.1 + e.id) * 0.1;
        slot.root.position.set(e.x, cy, e.z - lean * 0.36);
        slot.root.scale.set(1 + compression, 1 - compression, 1);
        slot.root.rotation.z = Math.sin(time * 5 + e.id) * 0.06;
        slot.cargo.visible = !e.craneDropped;
        slot.root.updateMatrix();
        const base = slot.root.matrix;
        shell.add('#1b2d40', 0, 0.08, 0, 1.86, 0.29, 1.19, 0, 0, 0, base);
        if (hasRightArmor) shell.add(casing, 0, 0.38, 0, 1.69, 0.46, 1.14, 0, 0, 0, base);
        for (const s of [-1, 1]) {
          if ((s < 0 && !hasLeftArmor) || (s > 0 && !hasRightArmor)) continue;
          const spread = e.craneDropped ? 0.49 : 0;
          shell.add(trim, s * (0.75 + spread * 0.4), -0.39, 0, 0.19, 0.96, 0.31, 0, 0, s * spread, base);
          if (temple) {
            shell.add(casing, s * 1.14, 0.4, 0, 0.27, 0.97, 0.34, 0, 0, s * 0.52, base);
            windings.add(trim, 0, -0.3 + s * 0.17, 0, 0.98, 0.98, 0.5, Math.PI / 2, 0, 0, base);
          } else if (dam) {
            shell.add('#bed6de', s * 0.88, -0.16, 0.38, 0.18, 1.47, 0.22, 0, 0, -s * 0.28, base);
            shell.add(casing, s * 0.94, 0.21, 0.39, 0.38, 0.86, 0.4, 0, 0, -s * 0.28, base);
          } else for (const k of [0.22, 0.61])
            shell.add('#162436', s * k, 0.39, 0.58, 0.21, 0.47, 0.06, 0, 0, -0.44, base);
        }
        drawEnemyHpBar(e, cy + 1.05, 1.48);
        prevLiveSpecials.set(e.id, { role: e.role, x: e.x, y: cy, z: e.z, size: 1.2 });
      } else if (e.role === 'healer_bot') {
        if (hi >= healers.length) {
          dropped += 1;
          continue;
        }
        rendered += 1;
        const slot = healers[hi++]!;
        slot.root.visible = true;
        const hy = 1.48 + Math.sin(time * 5.2 + e.id) * 0.14;
        slot.root.position.set(e.x, hy, e.z - lean * 0.36);
        slot.root.scale.set(1 + compression, 1 - compression, 1);
        slot.ring.rotation.z = time * 3.8;
        slot.root.updateMatrix();
        const base = slot.root.matrix;
        shell.add(hasRightArmor ? casing : '#3a495a', 0, 0, 0, 1.03, 0.69, 0.79, 0, 0, temple ? 0.79 : 0, base);
        if (!dam && !temple && hasRightArmor) shell.add(trim, 0, 0.48, 0, 0.54, 0.19, 0.23, 0, 0, 0, base);
        for (const s of [-1, 1]) {
          if ((s < 0 && !hasLeftArmor) || (s > 0 && !hasRightArmor)) continue;
          shell.add(trim, s * 0.47, 0, 0, 0.21, 0.85, 0.86, 0, 0, temple ? -s * 0.71 : 0, base);
          if (dam) windings.add('#df9659', s * 0.45, 0.06, 0.39, 0.32, 0.48, 0.41, 0, 0, 0, base);
          if (temple) shell.add(casing, s * 0.8, 0.36, 0, 0.17, 0.78, 0.24, 0, 0, -s * 0.48, base);
        }
        drawEnemyHpBar(e, hy + 0.96, 1.2);
        prevLiveSpecials.set(e.id, { role: e.role, x: e.x, y: hy, z: e.z, size: 1 });
        if (e.healTargetId !== null) {
          slot.beam.visible = true;
          slot.positions[0] = e.x;
          slot.positions[1] = hy;
          slot.positions[2] = e.z;
          slot.positions[3] = e.healTargetX;
          slot.positions[4] = 0.85;
          slot.positions[5] = e.healTargetZ;
          (slot.beam.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
        } else {
          slot.beam.visible = false;
        }
      } else if (e.role === 'cargo_truck') {
        if (ti >= trucks.length) {
          dropped += 1;
          continue;
        }
        rendered += 1;
        const slot = trucks[ti++]!;
        slot.root.visible = true;
        const isLocked = e.truckState === 'locked';
        const isTracking = e.truckState === 'tracking';
        const vib = e.charging
          ? Math.sin(time * 52) * 0.07
          : isLocked
          ? Math.sin(time * 36) * 0.045
          : Math.sin(time * 18) * 0.02;
        const bounceY =
          Math.abs(Math.sin(time * (e.charging ? 26 : isLocked ? 18 : 10) + e.id)) * (e.charging ? 0.08 : 0.03);
        slot.root.position.set(e.x + vib, 0, e.z - lean * 0.32);
        slot.root.scale.set(1 + compression, 1 - compression, 1);
        slot.sprite.position.y = bounceY;
        slot.sprite.rotation.set(
          -0.15 - lean * 0.22,
          0,
          vib * 0.55 + (isTracking ? 0.06 * Math.sin(time * 12) : 0),
        );
        const sx = 1.0 + (isLocked ? 0.04 * Math.sin(time * 24) : 0);
        slot.sprite.scale.set(sx, 1.0 / Math.sqrt(sx), 1);
        slot.mat.uniforms.uHitFlash!.value = Math.max(
          e.hitFlash * 0.65,
          isLocked ? 0.16 + 0.12 * Math.sin(time * 28) : 0,
        );
        // 503 无人货车双侧挂装重型钢制保险杠护甲板，66% 掉左板、33% 掉右板并叠加车体焦痕
        slot.mat.uniforms.uCharred!.value = !hasRightArmor ? 0.52 : !hasLeftArmor ? 0.24 : 0;
        const tz = e.z - lean * 0.32 + 0.32;
        if (hasLeftArmor) {
          shell.add('#d8962e', e.x + vib - 0.86, 0.88 + bounceY, tz, 0.32, 0.84, 0.44, 0, 0.18, 0.1);
        }
        if (hasRightArmor) {
          shell.add('#d8962e', e.x + vib + 0.86, 0.88 + bounceY, tz, 0.32, 0.84, 0.44, 0, -0.18, -0.1);
        }
        drawEnemyHpBar(e, 2.75, 1.62);
        prevLiveSpecials.set(e.id, { role: e.role, x: e.x, y: 0.9, z: e.z, size: 1.4 });
        if (isLocked || e.charging) {
          const bounds = getLaneHazardBounds(e.truckTargetLane);
          slot.warnStrip.visible = true;
          const length = Math.max(1, PLAYER_Z + 1 - e.z);
          slot.warnStrip.position.set(bounds.centerX, 0.05, e.z + length / 2);
          slot.warnStrip.scale.set(bounds.width, 1, length);
          // 锁定后先读蓄力计时，再按冲锋相对速度预估接触时刻。
          const lock = isLocked ? e.chargeTimer : 0;
          const distance = PLAYER_Z - 0.55 - e.z - lock * (roadSpeed + 0.4);
          const remaining = lock + Math.max(0, distance / (roadSpeed + 22.5));
          updateTacticalWarning(slot.warnStrip.material, 'truck', time, e.truckLockProgress, remaining, length);
        } else {
          slot.warnStrip.visible = false;
        }
      }
    }

    // 机制怪击杀后 260ms 物理击飞翻滚解体（复用已有批次与 shell 空槽，零新增 DrawCall）
    for (const [id, prev] of prevLiveSpecials) {
      if (currentLiveSpecialIds.has(id)) continue;
      prevLiveSpecials.delete(id);
      if (prev.z > -38 && prev.z < PLAYER_Z - 0.6 && dyingSpecials.size < 10) {
        const side = id % 2 === 0 ? 1 : -1;
        dyingSpecials.set(id, {
          role: prev.role,
          isHoloDecoy: prev.isHoloDecoy,
          x: prev.x,
          y: prev.y,
          z: prev.z,
          size: prev.size,
          vx: side * (2.8 + (id % 4) * 0.5),
          vy: 4.5,
          vz: -11.5,
          spinZ: side * 7.8,
          age: 0,
          maxAge: 0.28,
        });
      }
    }
    for (const [id, d] of dyingSpecials) {
      d.age += dt;
      if (d.age >= d.maxAge) {
        dyingSpecials.delete(id);
        continue;
      }
      const frozen = d.age < 0.045;
      if (!frozen) {
        d.vy -= 24.0 * dt;
        d.x += d.vx * dt;
        d.y = Math.max(0.18, d.y + d.vy * dt);
        d.z += d.vz * dt;
      }
      const u = d.age / d.maxAge;
      const shrink = u > 0.65 ? Math.max(0.08, 1 - (u - 0.65) / 0.35) : 1;
      const flash = frozen ? 1.0 : Math.max(0, 1 - (d.age - 0.045) * 8);
      if (
        d.role === 'volt_leech' ||
        d.role === 'capacitor_warden' ||
        d.role === 'prism_weaver' ||
        d.role === 'audit_turret_drone'
      ) {
        const batch =
          d.role === 'volt_leech'
            ? voltLeechBatch
            : d.role === 'capacitor_warden'
            ? wardenBatch
            : d.role === 'prism_weaver'
            ? d.isHoloDecoy
              ? prismEchoBatch
              : prismBatch
            : auditBatch;
        if (batch.count < ACT_BATCH_CAP) {
          const di = batch.count++;
          actPos.set(d.x, d.y, d.z);
          const dq = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(-0.2 - (frozen ? 0 : u * 1.1), 0, frozen ? 0 : d.spinZ * (d.age - 0.045)),
          );
          actScale.set(d.size * (frozen ? 1.15 : shrink), d.size * (frozen ? 0.85 : shrink), d.size * shrink);
          actM.compose(actPos, dq, actScale);
          batch.mesh.setMatrixAt(di, actM);
          batch.flashes[di] = flash;
        }
      } else {
        // 3D 程序化机制怪与货车死亡残核翻滚倒飞
        const sc = d.size * shrink;
        shell.add(
          frozen ? '#ffffff' : '#263240',
          d.x,
          d.y,
          d.z,
          0.95 * sc,
          0.62 * sc,
          0.95 * sc,
          frozen ? 0 : u * 4.5,
          frozen ? 0 : u * 3.2,
          frozen ? 0 : d.spinZ * (d.age - 0.045),
        );
      }
    }
    if (hpTrails.size > currentHpIds.size + 16) {
      for (const id of hpTrails.keys()) {
        if (!currentHpIds.has(id)) hpTrails.delete(id);
      }
    }

    shell.end();
    windings.end();
    hpBars.end();
    for (let i = si; i < snipers.length; i += 1) {
      snipers[i]!.root.visible = false;
      snipers[i]!.laser.visible = false;
      snipers[i]!.dangerBand.visible = false;
    }
    for (let i = ci; i < cranes.length; i += 1) cranes[i]!.root.visible = false;
    for (let i = hi; i < healers.length; i += 1) {
      healers[i]!.root.visible = false;
      healers[i]!.beam.visible = false;
    }
    for (let i = ti; i < trucks.length; i += 1) {
      trucks[i]!.root.visible = false;
      trucks[i]!.warnStrip.visible = false;
    }
    for (let i = pi; i < patchDrones.length; i += 1) {
      patchDrones[i]!.root.visible = false;
    }

    const finalizeActBatch = (
      batch: (typeof actSpecBatches)[number],
      tex: THREE.Texture | null,
      alphaOverride?: number,
    ) => {
      for (let i = batch.count; i < ACT_BATCH_CAP; i += 1) {
        batch.mesh.setMatrixAt(i, hiddenActM);
        batch.flashes[i] = 0;
      }
      batch.mesh.visible = batch.count > 0 && Boolean(tex);
      batch.mat.uniforms.uMap!.value = batch.mesh.visible ? tex : null;
      if (alphaOverride !== undefined && batch.mat.uniforms.uAlpha) {
        batch.mat.uniforms.uAlpha.value = alphaOverride;
      }
      if (batch.count > 0) {
        batch.mesh.instanceMatrix.needsUpdate = true;
        batch.flashAttr.needsUpdate = true;
      }
    };
    finalizeActBatch(voltLeechBatch, hd2d.enemyVoltLeech);
    finalizeActBatch(wardenBatch, hd2d.enemyCapacitorWarden);
    finalizeActBatch(prismBatch, hd2d.enemyPrismWeaver, 1);
    finalizeActBatch(prismEchoBatch, hd2d.enemyPrismWeaver, 0.39 + 0.09 * Math.sin(time * 15));
    finalizeActBatch(auditBatch, hd2d.enemyAuditDrone);

    lastStats.logical = logical;
    lastStats.rendered = rendered;
    lastStats.dropped = dropped;
    lastStats.logicalAct = logicalAct;
    lastStats.renderedAct = renderedAct;
    lastStats.droppedAct = droppedAct;
  };

  const setEnvironment = (liberationWarmth: number, fogColor: THREE.Color, time: number) => {
    for (const m of spriteMats) {
      m.uniforms.uLiberationWarmth!.value = liberationWarmth;
      m.uniforms.uFogColor!.value.copy(fogColor);
      m.uniforms.uTime!.value = time;
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  const getPoolStats = (): SpecialEnemyPoolStats => ({ ...lastStats });

  return { group, sync, setEnvironment, getPoolStats, dispose };
}

/**
 * 8.6. 快运残影流专属「HD-2D 电青全息残影池」（跨道瞬间在湿黑曜石跑道留下高精工程兵电青全息奔跑虚影！）
 */
export interface AfterimagePool {
  group: THREE.Group;
  sync: (afterimages: readonly M1Afterimage[], time: number, squad?: PlayableSquadId) => void;
  dispose: () => void;
}

export function createAfterimagePool(hd2d: Hd2dSpritePack, maxSlots = 3): AfterimagePool {
  maxSlots = Math.min(maxSlots, 3);
  const group = new THREE.Group();
  const spriteGeo = new THREE.PlaneGeometry(1.94, 1.94);
  spriteGeo.translate(0, 1.94 * 0.455, 0);
  const slots: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];

  for (let i = 0; i < maxSlots; i += 1) {
    const mat = createHd2dSpriteMaterial({
      map: hd2d.engineerHover,
      cols: 1,
      emissiveMode: 'afterimage',
      transparent: true,
      additive: true,
    });
    const mesh = new THREE.Mesh(spriteGeo, mat);
    mesh.visible = false;
    group.add(mesh);
    slots.push({ mesh, mat });
  }

  const sync = (afterimages: readonly M1Afterimage[], time: number, squad: PlayableSquadId = 'engineers') => {
    const texture = hd2d.ensureSquadTexture(squad);
    for (let i = 0; i < maxSlots; i += 1) {
      const af = afterimages[afterimages.length - 1 - i];
      const slot = slots[i]!;
      if (!af || af.life <= 0) {
        slot.mesh.visible = false;
        continue;
      }
      slot.mesh.visible = true;
      const ratio = Math.max(0, Math.min(1, af.life / Math.max(0.01, af.maxLife)));
      slot.mesh.position.set(af.x, 0.14, af.z);
      const express = squad === 'couriers';
      slot.mesh.rotation.set(express ? -0.38 : -0.18, 0, af.tilt * (express ? 1.62 : 0.85));
      slot.mat.uniforms.uTint.value.set(express ? '#46eeff' : '#ffffff');
      slot.mesh.scale.set(1.0 + (1 - ratio) * 0.16, 1.0, 1.0);
      slot.mat.uniforms.uFrame!.value = 0;
      slot.mat.uniforms.uMap!.value = texture;
      slot.mat.uniforms.uAlpha!.value = ratio * (0.48 - i * 0.08);
      slot.mat.uniforms.uTime!.value = time;
    }
  };

  const dispose = () => {
    spriteGeo.dispose();
    slots.forEach((s) => s.mat.dispose());
  };

  return { group, sync, dispose };
}

/**
 * 9. 战场湿地面灼烧弹坑贴花池（橙核爆破 / 机甲空降后实时在黑曜石路面留下余烬焦痕并随滚屏向后退逝！）
 */
interface ScorchSlot {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  life: number;
  maxLife: number;
  scale: number;
}

export interface ScorchDecalPool {
  group: THREE.Group;
  stamp: (x: number, z: number, scale?: number) => void;
  update: (dt: number, scrollDelta: number) => void;
  dispose: () => void;
}

export function createScorchDecalPool(scorchTex: THREE.Texture, maxDecals = 6): ScorchDecalPool {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const slots: ScorchSlot[] = [];

  for (let i = 0; i < maxDecals; i += 1) {
    const mat = new THREE.MeshBasicMaterial({
      map: scorchTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.layers.set(1);
    group.add(mesh);
    slots.push({ active: false, mesh, mat, x: 0, z: 0, life: 0, maxLife: 4.8, scale: 3.4 });
  }

  let cursor = 0;
  const stamp = (x: number, z: number, scale = 3.6) => {
    const slot = slots[cursor % slots.length]!;
    cursor += 1;
    slot.active = true;
    slot.x = x;
    slot.z = z;
    slot.life = 0;
    slot.maxLife = 4.8;
    slot.scale = scale;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, 0.022, z);
    slot.mesh.rotation.y = (cursor * 2.13) % (Math.PI * 2);
    slot.mesh.scale.setScalar(scale);
    slot.mat.opacity = 0.88;
  };

  const update = (dt: number, scrollDelta: number) => {
    for (const s of slots) {
      if (!s.active) continue;
      s.life += dt;
      s.z += scrollDelta;
      if (s.life >= s.maxLife || s.z > 8.5) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.mesh.position.set(s.x, 0.022, s.z);
      const t = s.life / s.maxLife;
      s.mat.opacity = (1 - t * t) * 0.86;
    }
  };

  const dispose = () => {
    geo.dispose();
    slots.forEach((s) => s.mat.dispose());
  };

  return { group, stamp, update, dispose };
}

/**
 * 10. 走廊低空冷色流动工业雾帘（仅占 2 DrawCalls，破除湿地板单一平面感、拉出 80-15-5 高奢电影纵深！）
 */
export interface GroundMistRig {
  group: THREE.Group;
  dispose: () => void;
}

export function createGroundMistRig(mistMat: THREE.ShaderMaterial): GroundMistRig {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(9.6, 56);
  geo.rotateX(-Math.PI / 2);

  const lower = new THREE.Mesh(geo, mistMat);
  lower.position.set(0, 0.09, -20);
  lower.layers.set(1);

  group.add(lower);
  return {
    group,
    dispose: () => {
      geo.dispose();
    },
  };
}

/** 大厅精灵借用贴图包。切幕先解除旧贴图绑定，销毁时只回收本组创建的资源。 */
export interface HomeDioramaRig {
  group: THREE.Group;
  /** 发射时固定起点和巡逻目标，后续走位只影响下一轮。 */
  fire(time: number, squad: PlayableSquadId, playerX: number, playerZ?: number): void;
  reactToRadio(time: number, squad: PlayableSquadId): void;
  update(time: number, act: ActId, playerX: number, playerZ?: number, boost?: number): void;
  clearActMaps(): void;
  dispose(): void;
}

/** 远景 401 的墨线翼板、镜头与警示灯共用一张小画布，首屏无需额外请求。 */
function drawPatrolScanner() {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#090c14';
  ctx.lineWidth = 5;
  function plate(color: string, points: [number, number][]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  for (const side of [-1, 1]) {
    const x = (u: number) => 96 + side * u;
    plate('#566275', [
      [x(12), 36],
      [x(75), 11],
      [x(88), 15],
      [x(84), 44],
      [x(15), 62],
    ]);
    plate('#f5f2e6', [
      [x(21), 32],
      [x(85), 14],
      [x(91), 24],
      [x(71), 37],
      [x(21), 45],
    ]);
    ctx.fillStyle = '#ff2043';
    ctx.fillRect(x(57) - 12, 39, 24, 5);
  }
  plate('#dce5f0', [
    [64, 24],
    [96, 15],
    [128, 24],
    [120, 66],
    [96, 84],
    [72, 66],
  ]);
  for (const [radius, color] of [
    [24, '#121e2e'],
    [16, '#ff2a37'],
    [8, '#fff3c6'],
  ] as const) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(96, 49, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

export function createHomeDioramaRig(
  mats: V2Materials, hd: Hd2dSpritePack, getMuzzlePosition?: DynamicEngineerSquadRig['getMuzzlePosition'],
): HomeDioramaRig {
  const group = new THREE.Group();
  group.name = 'HomeDiorama';
  const card = new THREE.PlaneGeometry(1, 1);
  const ground = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const ring = new THREE.RingGeometry(0.94, 1, 48).rotateX(-Math.PI / 2);
  const scanLines = new THREE.BufferGeometry();
  const scanPoints = new THREE.BufferAttribute(new Float32Array([
    0, 0, 0, -1, -1, 0,  0, 0, 0, 1, -1, 0,  0, 0, 0, 0, -1, 0,
  ]), 3);
  scanLines.setAttribute('position', scanPoints);
  const scanner = drawPatrolScanner();
  const owned: Array<{ dispose(): void }> = [card, ground, ring, scanLines, scanner];

  const sprite = (name: string, ghost = false) => {
    const mat = createHd2dSpriteMaterial({
      map: hd.homeAct1Patrol,
      emissiveBoost: 1.1,
      emissiveMode: ghost ? 'afterimage' : 'auto',
      transparent: ghost,
    });
    owned.push(mat);
    const body = new THREE.Mesh(card, mat);
    body.name = name;
    body.rotation.x = -0.19;
    const shadow = new THREE.Mesh(ground, mats.contactShadow);
    shadow.layers.set(1);
    group.add(body, shadow);
    return { body, shadow, u: mat.uniforms };
  };
  const right = sprite('PatrolRight');
  const left = sprite('PatrolLeft');
  const mirror = sprite('PatrolMirror', true);
  const scout = sprite('PatrolDrone');
  scout.u.uMap!.value = scanner;

  const target = new THREE.Mesh(ring, mats.glowRed);
  target.name = 'ScanTarget';
  const inner = new THREE.Mesh(ring, mats.glowGold);
  const light = (color: THREE.Color, opacity: number) => {
    const m = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    owned.push(m);
    return m;
  };
  const beamMat = new THREE.LineBasicMaterial({ transparent: true, depthWrite: false });
  const fanMat = new THREE.LineBasicMaterial({ color: '#ff5063', transparent: true, opacity: 0.29, depthWrite: false });
  const beam = new THREE.LineSegments(scanLines, beamMat);
  const fan = new THREE.LineSegments(scanLines, fanMat);
  owned.push(beamMat, fanMat);

  // 光幕挂在原有轮廓下，共用瞄准变换、遮蔽状态和扫描相位。警戒时加速而不跳相位。
  const scanPhase = { value: 0 };
  const scanPower = { value: 1 };
  function scanLight(parent: THREE.Object3D, name: string, geometry: THREE.BufferGeometry,
    color: THREE.Color, intensity: string) {
    const material = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color }, uPhase: scanPhase, uPower: scanPower },
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false,
      vertexShader: `
        varying vec3 vLocal, vNormal, vView;
        void main() {
          vLocal = position;
          vNormal = normalMatrix * normal;
          vec4 view = modelViewMatrix * vec4(position, 1.);
          vView = -view.xyz;
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uPhase, uPower;
        varying vec3 vLocal, vNormal, vView;
        void main() {
          float depth = clamp(-vLocal.y, 0., 1.);
          float band = smoothstep(.72, 1., cos(32. * depth - uPhase * 8.));
          ${intensity}
          gl_FragColor = vec4(uColor * uPower, alpha);
        }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.layers.set(1);
    parent.layers.set(1);
    parent.add(mesh);
    owned.push(geometry, material);
  }
  scanLight(beam, 'ScanCone', new THREE.ConeGeometry(1, 1, 20, 1, true).translate(0, -0.5, 0), beamMat.color, `
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float core = pow(1. - depth, 3.);
    float alpha = (.095 + .48 * core + .095 * band) * (1. - .65 * depth)
      * smoothstep(.0, .52, facing);
  `);
  const curtain = new THREE.BufferGeometry();
  curtain.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -1, -1, 0, 1, -1, 0], 3));
  scanLight(fan, 'ScanFan', curtain, new THREE.Color(2.45, 0.32, 0.09), `
    float lateral = vLocal.x / max(.001, depth);
    float sweep = 1. - smoothstep(.0, .28, abs(lateral - .85 * sin(3. * uPhase)));
    float alpha = (.50 - .37 * depth + .11 * band + .32 * sweep)
      * (1. - smoothstep(.68, 1., abs(lateral)));
  `);
  scanLight(target, 'ScanHalo', new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), beamMat.color, `
    float r = length(vLocal.xz);
    vec2 axis = vec2(cos(2.8 * uPhase), sin(2.8 * uPhase));
    float sweep = smoothstep(.84, 1., dot(vLocal.xz, axis) / max(.001, r));
    float alpha = .46 * (1. - smoothstep(.0, 1., r)) + .27 * sweep
      + .34 * (1. - smoothstep(.0, .09, abs(r - .89)));
  `);
  const shield = new THREE.Mesh(ring, light(mats.glowCyan.color, 0.46));
  const pulse = new THREE.Mesh(ring, light(mats.glowGold.color, 0.68));
  const rim = light(mats.glowRed.color, 0.46);
  const edge = new THREE.Mesh(ring, rim);
  group.add(beam, fan, target, inner, shield, pulse, edge);
  const down = new THREE.Vector3(0, -1, 0);
  const direction = new THREE.Vector3();
  const aim = new THREE.Vector3();

  // 双线圈与足底的三段电弧合并提交。电弧顶点跟随跳跃高度。
  const arcs = new THREE.BufferGeometry();
  const arcPos = new THREE.BufferAttribute(new Float32Array(3 * 8 * 2 * 3), 3);
  arcs.setAttribute('position', arcPos);
  const electric = new THREE.LineBasicMaterial({ color: new THREE.Color(1.25, 2.1, 2.8), toneMapped: false });
  const bolts = new THREE.LineSegments(arcs, electric);
  bolts.frustumCulled = false;
  group.add(bolts);
  owned.push(arcs, electric);
  const capacity = 8;
  const practiceMesh = (name: string, geometry: THREE.BufferGeometry, material: THREE.MeshBasicMaterial, count: number) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.name = name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    owned.push(mesh, geometry);
    return mesh;
  };
  const rivet = practiceMesh('PracticeRivet',
    new THREE.CylinderGeometry(0.075, 0.115, 1.38, 6).rotateX(Math.PI / 2), mats.glowWeld, capacity);
  const tracer = practiceMesh('PracticePulse', new THREE.BoxGeometry(0.08, 0.08, 1.12), mats.glowCyan, capacity);
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-1.27, -0.42);
  bladeShape.quadraticCurveTo(0, 1.51, 1.27, -0.42);
  bladeShape.quadraticCurveTo(0, 0.87, -1.27, -0.42);
  const blade = practiceMesh('PracticeCrescent', new THREE.ShapeGeometry(bladeShape).rotateX(-1.08), mats.glowCyan, capacity);
  const violet = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.82, 0.62, 2.8), toneMapped: false });
  const segments = 18;
  const lightning = practiceMesh('PracticeChain', new THREE.BoxGeometry(0.077, 0.077, 1), violet, capacity * segments);
  // 两处命中各 14 枚火花，另留三条交叉亮线给最近一次枪口闪光。
  const sparks = practiceMesh('PracticeSparks', new THREE.BoxGeometry(0.055, 0.3, 0.06), mats.glowWhite, 28 + 3);
  sparks.layers.set(1);
  const muzzle = new THREE.Vector3();
  let muzzleSide = 1;
  let muzzleAt = -Infinity;
  let muzzleColor = mats.glowWeld.color;
  const effects = [rivet, tracer, blade, lightning, sparks];
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.59, 8), mats.glowRed);
  reticle.name = 'PatrolAlarm';
  const radio = new THREE.Mesh(ring, light(mats.glowCyan.color, 0.5));
  radio.name = 'HomeRadio';
  radio.visible = false;
  group.add(reticle, radio);
  owned.push(violet, reticle.geometry);
  const hit = new THREE.Vector3();
  const prev = new THREE.Vector3();
  const next = new THREE.Vector3();
  const segment = new THREE.Object3D();
  const spark = new THREE.Object3D();
  const patrol = (unit: typeof right) => ({
    unit, firstHit: -Infinity, lastHit: -Infinity, burstAt: -Infinity, color: mats.glowWeld.color, recoil: 0, flash: 0,
  });
  const targets = [patrol(left), patrol(right)] as const;
  let aimed = targets[1];
  let previousCourierTarget: typeof aimed | undefined;
  let lastBlade = -Infinity;
  let pulseSide = 1;
  let arcCount = 0;
  let radioAt = -Infinity;
  let radioSquad: PlayableSquadId = 'engineers';
  let scanX = 0;
  let chase = 0;
  let lastTime = 0;

  const shots = Array.from({ length: capacity }, () => ({
    active: false, start: 0, travel: 0, origin: new THREE.Vector3(), target: aimed, mesh: rivet, chain: false,
  }));

  function fire(t: number, squad: PlayableSquadId, x: number, z = PLAYER_Z) {
    if (x <= -0.25) aimed = targets[0];
    else if (x >= 0.25) aimed = targets[1];
    const launch = (mesh: typeof rivet, travel: number, offset: number, chain = false) => {
      const shot = shots.find(slot => !slot.active);
      if (!shot) return;
      shot.active = true;
      shot.start = t;
      shot.travel = travel;
      shot.origin.set(x + offset, 1.24, z - 0.46);
      if (mesh !== blade) {
        muzzleSide = Math.sign(offset);
        getMuzzlePosition?.(muzzleSide, shot.origin);
        muzzle.copy(shot.origin);
        muzzleAt = t;
        muzzleColor = mesh.material.color;
      }
      shot.target = aimed;
      shot.mesh = mesh;
      shot.chain = chain;
    };
    if (squad === 'couriers') {
      launch(tracer, 0.18, pulseSide * 0.32);
      pulseSide *= -1;
      if (previousCourierTarget && previousCourierTarget !== aimed && t - lastBlade >= 0.6) {
        launch(blade, 0.25, 0);
        lastBlade = t;
      }
      previousCourierTarget = aimed;
    } else {
      previousCourierTarget = undefined;
      if (squad === 'electricians') launch(lightning, 0.13, 0.2, ++arcCount % 3 === 0);
      else launch(rivet, 0.22, 0.24);
    }
  }

  // 每只怪单独合并密集命中。连射维持后仰，闪白和火花按较低频率重新触发。
  function resolveHits(t: number) {
    for (const shot of shots) {
      const arrival = shot.start + shot.travel;
      if (!shot.active || t < arrival) continue;
      const target = shot.target;
      if (arrival - target.lastHit > 0.9) target.firstHit = arrival;
      target.lastHit = Math.max(target.lastHit, arrival);
      if (arrival - target.burstAt >= 0.38) {
        target.burstAt = arrival;
        target.color = shot.mesh.material.color;
      }
      if (shot.chain && t < arrival + 0.12) {
        shot.chain = false;
        shot.start = arrival;
        shot.travel = 0.12;
        shot.origin.copy(target.unit.body.position);
        shot.target = target === targets[0] ? targets[1] : targets[0];
      } else shot.active = false;
    }
    for (const target of targets) {
      const age = t - target.burstAt;
      target.recoil = THREE.MathUtils.smoothstep(t - target.firstHit, 0, 0.12) * (1 - THREE.MathUtils.smoothstep(t - target.lastHit, 0.18, 0.93));
      target.flash = 0.64 * (1 - THREE.MathUtils.smoothstep(age, 0, 0.2));
    }
  }

  function drawShots(t: number) {
    for (const mesh of effects) mesh.count = 0;
    const flash = 1 - (t - muzzleAt) / 0.09;
    if (flash > 0) {
      // 弹道起点在开火时固定，闪光在持续期间跟随滑行和后坐。
      getMuzzlePosition?.(muzzleSide, muzzle);
      spark.position.copy(muzzle);
      for (let i = 0; i < 3; i++) {
        spark.rotation.set(0, 0, i * Math.PI / 3);
        spark.scale.set(1.6 * flash, (i ? 2 : 2.9) * flash, flash);
        spark.updateMatrix();
        sparks.setColorAt(sparks.count, muzzleColor);
        sparks.setMatrixAt(sparks.count++, spark.matrix);
      }
    }
    for (const shot of shots) {
      if (!shot.active) continue;
      const progress = (t - shot.start) / shot.travel;
      const { origin, mesh } = shot;
      hit.copy(shot.target.unit.body.position);
      hit.z += 0.26;
      segment.scale.setScalar(1);
      if (mesh === lightning) {
        prev.copy(origin);
        for (let i = 0; i < segments; ++i) {
          const f = (i + 1) / segments;
          next.lerpVectors(origin, hit, f * Math.min(1, progress * 3.5));
          const wave = (i % 2 === 0 ? 1 : -1) * Math.sin(f * Math.PI);
          next.x += wave * (0.26 + 0.18 * Math.sin(t * 77 + i));
          next.y += wave * (0.12 + 0.22 * Math.sin(t * 59 + i));
          segment.position.lerpVectors(prev, next, 0.5);
          segment.lookAt(next);
          segment.scale.z = prev.distanceTo(next) + 0.033;
          segment.updateMatrix();
          mesh.setMatrixAt(mesh.count++, segment.matrix);
          prev.copy(next);
        }
      } else {
        segment.position.lerpVectors(origin, hit, progress);
        segment.rotation.set(0, Math.atan2(origin.x - hit.x, origin.z - hit.z), mesh === blade ? -0.41 + 0.83 * progress : 0);
        segment.updateMatrix();
        mesh.setMatrixAt(mesh.count++, segment.matrix);
      }
    }
    for (const target of targets) {
      const impact = t - target.burstAt;
      if (impact >= 0.46) continue;
      const { x, y, z } = target.unit.body.position;
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4;
        spark.position.set(
          x + Math.cos(a) * (0.22 + impact * 3.8),
          y + impact * (3 + (i % 5) - 11 * impact),
          z + 0.44 + Math.sin(a) * (0.22 + impact * 2),
        );
        spark.rotation.set(a, a + impact * 6, impact * 9);
        spark.scale.setScalar(1 - impact / 0.46);
        spark.updateMatrix();
        sparks.setColorAt(sparks.count, target.color);
        sparks.setMatrixAt(sparks.count++, spark.matrix);
      }
    }
    for (const mesh of effects) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
    if (sparks.visible) sparks.instanceColor!.needsUpdate = true;
  }

  function clearActMaps() {
    for (const shot of shots) shot.active = false;
    muzzleAt = -Infinity;
    for (const target of targets) target.burstAt = target.lastHit = -Infinity;
    previousCourierTarget = undefined;
    radioAt = -Infinity;
    for (const slot of [right, left, mirror]) slot.u.uMap!.value = null;
  }

  function update(t: number, act: ActId, playerX: number, playerZ = PLAYER_Z, boost = 0) {
    const dt = THREE.MathUtils.clamp(t - lastTime, 0, 0.08);
    lastTime = t;
    resolveHits(t);
    const [leftHit, rightHit] = targets;
    const suppressed = 1 - THREE.MathUtils.smoothstep(t - Math.max(leftHit.lastHit, rightHit.lastHit), 0.5, 1.22);
    chase = Math.max(boost, chase * Math.exp(-dt * 2.6));
    scanX = THREE.MathUtils.damp(scanX, playerX, 3.8, dt);
    const radioAge = t - radioAt;
    const listening = 1 - THREE.MathUtils.smoothstep(radioAge, 0.85, 1.4);
    const alert = Math.max(listening, chase) * (1 - suppressed);
    scanPhase.value += dt * (1 + alert * 1.4);
    scanPower.value = (1 + alert * 0.75) * (1 - suppressed);
    radio.visible = radioAge < 0.65 && radioSquad !== 'engineers';
    if (radio.visible) {
      const coil = radioSquad === 'electricians';
      radio.position.set(playerX + (coil ? 0.3 : 0), coil ? 1.55 : 0.12, playerZ);
      radio.rotation.x = coil ? 1.38 : 0;
      radio.scale.set(0.22 + radioAge * 0.92, 1, coil ? 0.22 + radioAge * 0.92 : 0.63);
      radio.material.opacity = 0.65 * (1 - radioAge / 0.65);
    }
    const dam = act === 'act2';
    const temple = act === 'act3';
    const hub = act === 'act1';
    const zigzag = (Math.asin(Math.sin(t * 1.65)) * 2) / Math.PI;
    const gait = Math.sin(t * 8);
    const jump = dam ? Math.max(0, Math.sin(t * 3.3)) ** 4 : 0;
    // 巡逻的自然起伏独立于试射。受击只改变纵深和倾角。
    function place(unit: typeof right, x: number, z: number, height: number, size: number, stretch: number) {
      const { body, u, shadow } = unit;
      const sy = size * (1 + stretch);
      body.position.set(x, height + sy * 0.46, z);
      body.scale.set(size / (1 + stretch), sy, 1);
      shadow.position.set(x, 0.045, z);
      shadow.scale.setScalar((size * 1.12) / (1 + height * 0.23));
      u.uTime!.value = t;
      const flash = unit === right ? rightHit.flash : unit === left ? leftHit.flash : 0;
      u.uHitFlash!.value = flash;
      u.uTint!.value.setRGB(1 + flash * 0.6, 1, 1);
      body.rotation.y = listening * Math.atan2(playerX - x, playerZ - z);
    }
    // 分幕立绘在场景初始化时加载，只有第一幕使用两列合图。
    right.u.uMap!.value = dam ? hd.enemyVoltLeech : temple ? hd.enemyPrismWeaver : hd.homeAct1Patrol;
    left.u.uMap!.value = dam ? hd.enemyCapacitorWarden : temple ? hd.enemyAuditDrone : hd.homeAct1Patrol;
    right.u.uCols!.value = left.u.uCols!.value = hub ? 2 : 1;
    left.u.uFrame!.value = hub ? 1 : 0;
    const rightX = hub ? 1.2 + 0.55 * zigzag : dam ? 1.1 + 0.55 * zigzag : 1.075 + 0.525 * Math.sin(t * 1.12);
    const rightZ = (hub ? -10.5 + Math.sin(t * 0.96) : dam ? -10 : -10.5) - rightHit.recoil * 1.65;
    const bob = temple ? 0.93 + 0.23 * Math.sin(t * 2.5) : 0.052 * Math.abs(gait) + jump * 0.91;
    place(right, rightX, rightZ, bob, temple ? 2.35 : 2.05, 0.026 * gait);
    right.body.rotation.z = 0.05 * Math.cos(t * 3.3) - rightHit.recoil * 0.19;
    reticle.position.copy(right.body.position);
    reticle.position.z += 0.29;
    reticle.rotation.z = t * 0.76;
    reticle.scale.setScalar(1 + 0.11 * Math.sin(t * 6));
    reticle.visible = suppressed < 0.25;
    const leftX = (temple ? -0.9 : -1.025) + (temple ? 0.45 : 0.475) * Math.sin(t * 0.83);
    const leftZ = (temple ? -16.8 : dam ? -16.2 : -16.5 + Math.cos(t * 0.77)) - leftHit.recoil * 1.3;
    const hover = temple ? 2.05 + 0.32 * Math.cos(t * 2) : 0.055 * Math.abs(Math.sin(t * 4));
    place(left, leftX, leftZ, hover, dam ? 2.68 : 2.35, 0.013 * Math.cos(t * 8));
    left.body.rotation.z = 0.03 * Math.sin(t * 4) * (1 - alert) + leftHit.recoil * 0.2;
    mirror.body.visible = mirror.shadow.visible = temple;
    if (temple) {
      mirror.u.uMap!.value = hd.enemyPrismWeaver;
      mirror.u.uAlpha!.value = (0.29 + 0.09 * Math.sin(t * 19)) * (1 - rightHit.flash);
      place(mirror, -1.15, -10.9, bob, 2.12, 0);
      mirror.body.scale.x *= -1;
    }

    scout.body.visible = hub;
    scout.shadow.visible = false;
    if (hub) {
      place(
        scout,
        2.15 * Math.sin(t * 0.67),
        -21 + 3.4 * Math.sin(t * 1.34),
        3.62 + 0.35 * Math.cos(t * 1.34),
        1.94,
        0,
      );
      scout.body.scale.y = 0.97;
      scout.body.rotation.z = 0.12 * Math.cos(t * 0.67) * (1 - alert);
    }
    // 探头锁定小队。三幕光束分别从巡检机、盾机及审计机发出。
    const source = hub ? scout.body.position : left.body.position;
    const glow = alert > 0.1 ? mats.glowRed : temple ? mats.glowGold : dam ? mats.glowCyan : mats.glowRed;
    target.material = glow;
    target.position.set(
      THREE.MathUtils.lerp(source.x + 0.93 * Math.sin(t * 2), scanX, alert),
      0.075,
      THREE.MathUtils.lerp(source.z + 3 + Math.sin(t * 2.7), playerZ, alert),
    );
    const radius = 1.02 + 0.12 * Math.sin(t * 6);
    target.scale.setScalar(radius);
    inner.position.copy(target.position);
    inner.scale.setScalar(radius * (0.55 + 0.1 * Math.sin(t * 9)));
    direction.subVectors(target.position, source);
    scanPoints.setX(5, Math.sin(t * 2.3) * 0.96);
    scanPoints.needsUpdate = true;
    beam.position.copy(source);
    beam.scale.set(radius, direction.length(), radius);
    beam.quaternion.setFromUnitVectors(down, direction.normalize());
    beam.material.color.copy(glow.color);
    beam.material.opacity = ((dam ? 0.24 : 0.32) + 0.16 * alert) * (1 - suppressed);
    beam.visible = target.visible = suppressed < 0.75;
    inner.visible = temple && target.visible;
    fan.visible = hub && suppressed < 0.75;
    if (hub) {
      fanMat.opacity = (0.29 + 0.16 * alert) * (1 - suppressed);
      aim.set(
        THREE.MathUtils.lerp(rightX + Math.sin(t * 2.2) * 1.35, scanX, alert),
        0.08,
        THREE.MathUtils.lerp(rightZ + 4.2, playerZ, alert),
      );
      fan.position.copy(right.body.position);
      direction.subVectors(aim, fan.position);
      fan.scale.set(1.05, direction.length(), 0.08);
      fan.quaternion.setFromUnitVectors(down, direction.normalize());
    }

    shield.visible = edge.visible = hub;
    if (hub) {
      shield.material.opacity = 0.38 + 0.1 * Math.cos(t * 6);
      shield.position.set(leftX, left.body.position.y, leftZ + 0.34);
      shield.rotation.set(Math.PI / 2 - 0.18, leftHit.recoil * 0.55, 0);
      shield.scale.setScalar(1.07 + 0.05 * Math.sin(t * 4) + 0.15 * alert);
      edge.position.copy(shield.position);
      edge.rotation.copy(shield.rotation);
      edge.scale.setScalar(1.18 + 0.09 * alert);
      rim.opacity = 0.42 + 0.21 * Math.sin(t * 6) + 0.25 * alert;
    }
    pulse.visible = dam || temple;
    if (dam) {
      shield.visible = true;
      shield.rotation.set(0, 0, leftHit.flash * 0.58);
      shield.position.set(leftX, 0.075, leftZ);
      pulse.position.set(leftX, 0.09, leftZ);
      const cyanPhase = (t * 1.25) % 1;
      const goldPhase = (cyanPhase + 0.5) % 1;
      shield.scale.setScalar(0.64 + 1.02 * cyanPhase);
      shield.material.opacity = 0.84 * (1 - cyanPhase);
      pulse.scale.setScalar(0.62 + 1.03 * goldPhase);
      pulse.material.opacity = 0.98 * (1 - goldPhase);
      pulse.rotation.x = leftHit.flash * 0.75;
    } else if (temple) {
      pulse.material.opacity = 0.68 + 0.28 * alert;
      pulse.position.copy(right.body.position);
      pulse.position.x += rightHit.flash * 0.58;
      pulse.rotation.x = 0.34 + 0.22 * Math.sin(t * 3);
      pulse.scale.setScalar(1.1 + 0.09 * Math.sin(t * 3) + alert * 0.94);
    }
    bolts.visible = dam;
    if (dam) {
      let k = 0;
      for (const side of [-1, 0, 1]) {
        for (let i = 0; i <= 8; i++) {
          const u = i / 8;
          const ripple = Math.sin(i * 27 + t * 67 + side) * Math.sin(u * Math.PI) * (1 + rightHit.flash * 2);
          const x = rightX + (side ? side * (0.45 + 0.6 * u) + 0.12 * ripple : 1.67 * (u - 0.5));
          const y = side ? (bob + 1.32) * (1 - u) + 0.15 * ripple + 0.11 : 0.11 + Math.abs(ripple) * 0.23;
          arcPos.setXYZ(k++, x, y, rightZ + 0.23);
          if (i > 0 && i < 8) arcPos.setXYZ(k++, x, y, rightZ + 0.23);
        }
      }
      arcPos.needsUpdate = true;
    }
    drawShots(t);
  }
  return {
    group,
    update,
    clearActMaps,
    fire,
    reactToRadio(time, squad) {
      radioAt = time;
      radioSquad = squad;
    },
    dispose() {
      group.removeFromParent();
      clearActMaps();
      for (const resource of owned) resource.dispose();
    },
  };
}
