import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { THEME_TOKENS } from '../content/themeTokens';
import {
  createArmorPanelTexture,
  createCanyonRockTexture,
  createContactShadowTexture,
  createContainerTexture,
  createGrassTurfTexture,
  normalMapFromTexture,
} from './textures';
import { createBloomEmissiveMaterial, createOutlinedMesh, createToonMaterial } from './toonMaterials';

// 共享高级 PBR 材质缓存（利用 RoomEnvironment IBL + Clearcoat + NormalMap，打造顶级潮玩手办 & 烤漆瓷白质感！）
interface SharedPaletteMats {
  cobaltArmor: THREE.MeshPhysicalMaterial;
  tealArmor: THREE.MeshPhysicalMaterial;
  yellowArmor: THREE.MeshPhysicalMaterial;
  amberArmor: THREE.MeshPhysicalMaterial;
  porcelainWhite: THREE.MeshPhysicalMaterial;
  porcelainSoft: THREE.MeshPhysicalMaterial;
  gunmetal: THREE.MeshPhysicalMaterial;
  chrome: THREE.MeshPhysicalMaterial;
  bootsDark: THREE.MeshPhysicalMaterial;
  skinWarm: THREE.MeshPhysicalMaterial;
  oliveCrate: THREE.MeshPhysicalMaterial;
  oliveDark: THREE.MeshPhysicalMaterial;
  concretePier: THREE.MeshPhysicalMaterial;
  rockCanyon: THREE.MeshPhysicalMaterial;
  grassTurf: THREE.MeshPhysicalMaterial;
  containerWall: THREE.MeshPhysicalMaterial;
  pineLight: THREE.MeshPhysicalMaterial;
  pineMid: THREE.MeshPhysicalMaterial;
  pineDark: THREE.MeshPhysicalMaterial;
  bark: THREE.MeshPhysicalMaterial;
  glowCyan: THREE.MeshStandardMaterial;
  glowRed: THREE.MeshStandardMaterial;
  glowAmber: THREE.MeshStandardMaterial;
  shadowMat: THREE.MeshBasicMaterial;
}

let cachedMats: SharedPaletteMats | null = null;
function getMats(): SharedPaletteMats {
  if (cachedMats) return cachedMats;
  const cobaltTex = createArmorPanelTexture(THEME_TOKENS.cobaltBlue);
  const tealTex = createArmorPanelTexture(THEME_TOKENS.courierTeal);
  const yellowTex = createArmorPanelTexture(THEME_TOKENS.safetyYellow);
  const porcelainTex = createArmorPanelTexture('#f5f8fc');
  const rockTex = createCanyonRockTexture();
  const grassTex = createGrassTurfTexture();
  const containerTex = createContainerTexture();
  const oliveTex = createArmorPanelTexture('#516b3f', '#f7bf32');

  cachedMats = {
    cobaltArmor: createToonMaterial('#ffffff', {
      map: cobaltTex,
      normalMap: normalMapFromTexture(cobaltTex, 1.3),
      normalScale: 0.45,
      roughness: 0.34,
      metalness: 0.16,
      clearcoat: 0.52,
      clearcoatRoughness: 0.2,
    }),
    tealArmor: createToonMaterial('#ffffff', {
      map: tealTex,
      normalMap: normalMapFromTexture(tealTex, 1.3),
      normalScale: 0.45,
      roughness: 0.34,
      metalness: 0.16,
      clearcoat: 0.52,
      clearcoatRoughness: 0.2,
    }),
    yellowArmor: createToonMaterial('#ffffff', {
      map: yellowTex,
      normalMap: normalMapFromTexture(yellowTex, 1.1),
      normalScale: 0.38,
      roughness: 0.32,
      metalness: 0.14,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
    }),
    amberArmor: createToonMaterial('#ff9f38', {
      roughness: 0.32,
      metalness: 0.14,
      clearcoat: 0.55,
      clearcoatRoughness: 0.2,
    }),
    porcelainWhite: createToonMaterial('#ffffff', {
      map: porcelainTex,
      normalMap: normalMapFromTexture(porcelainTex, 0.9),
      normalScale: 0.32,
      roughness: 0.18,
      metalness: 0.06,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
    }),
    porcelainSoft: createToonMaterial('#dde5ef', {
      roughness: 0.24,
      metalness: 0.08,
      clearcoat: 0.72,
      clearcoatRoughness: 0.15,
    }),
    gunmetal: createToonMaterial('#2b3340', {
      roughness: 0.3,
      metalness: 0.76,
      clearcoat: 0.2,
    }),
    chrome: createToonMaterial('#ced7e2', {
      roughness: 0.22,
      metalness: 0.86,
      clearcoat: 0.3,
    }),
    bootsDark: createToonMaterial('#212731', {
      roughness: 0.58,
      metalness: 0.22,
      clearcoat: 0.1,
    }),
    skinWarm: createToonMaterial('#ecc5a2', {
      roughness: 0.62,
      metalness: 0.0,
      clearcoat: 0.06,
    }),
    oliveCrate: createToonMaterial('#ffffff', {
      map: oliveTex,
      normalMap: normalMapFromTexture(oliveTex, 1.4),
      normalScale: 0.55,
      roughness: 0.54,
      metalness: 0.16,
      clearcoat: 0.18,
    }),
    oliveDark: createToonMaterial('#384d2c', {
      roughness: 0.58,
      metalness: 0.18,
      clearcoat: 0.15,
    }),
    concretePier: createToonMaterial('#c4c9cf', {
      roughness: 0.82,
      metalness: 0.04,
      clearcoat: 0.04,
    }),
    rockCanyon: createToonMaterial('#ffffff', {
      map: rockTex,
      normalMap: normalMapFromTexture(rockTex, 1.8),
      normalScale: 0.72,
      roughness: 0.88,
      metalness: 0.02,
      clearcoat: 0.0,
    }),
    grassTurf: createToonMaterial('#ffffff', {
      map: grassTex,
      normalMap: normalMapFromTexture(grassTex, 1.2),
      normalScale: 0.45,
      roughness: 0.84,
      metalness: 0.0,
      clearcoat: 0.0,
    }),
    containerWall: createToonMaterial('#ffffff', {
      map: containerTex,
      normalMap: normalMapFromTexture(containerTex, 1.9),
      normalScale: 0.7,
      roughness: 0.32,
      metalness: 0.26,
      clearcoat: 0.45,
    }),
    pineLight: createToonMaterial('#6ec052', { roughness: 0.78, metalness: 0.0, clearcoat: 0.04 }),
    pineMid: createToonMaterial('#41934c', { roughness: 0.8, metalness: 0.0, clearcoat: 0.04 }),
    pineDark: createToonMaterial('#296d3f', { roughness: 0.84, metalness: 0.0, clearcoat: 0.02 }),
    bark: createToonMaterial('#63412b', { roughness: 0.9, metalness: 0.0, clearcoat: 0.0 }),
    glowCyan: createBloomEmissiveMaterial('#3be2ff', 2.0),
    glowRed: createBloomEmissiveMaterial('#ff3248', 2.4),
    glowAmber: createBloomEmissiveMaterial('#ffae34', 2.1),
    shadowMat: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    }),
  };
  return cachedMats;
}

function makeContactShadow(radius: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), getMats().shadowMat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.025;
  m.userData.noOutline = true;
  return m;
}

function makeMesh(geo: THREE.BufferGeometry, mat: THREE.Material, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0]): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// =========================================================================
// 1. 活体骨骼潮玩手办级「离线工程兵 / 快运突击队员」（全圆润倒角 + 真实双腿迈步动画 + 接地软阴影）
// =========================================================================
export interface ArticulatedTrooperRig {
  group: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  upperBody: THREE.Group;
  gunGroup: THREE.Group;
}

export function createArticulatedTrooper(isCourier: boolean): ArticulatedTrooperRig {
  const M = getMats();
  const suitMat = isCourier ? M.tealArmor : M.cobaltArmor;
  const accentMat = isCourier ? M.amberArmor : M.yellowArmor;
  const group = new THREE.Group();

  group.add(makeContactShadow(0.56));

  // 左右独立关节双腿（真实交替迈步！）
  const buildLeg = (side: -1 | 1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.14, 0.36, 0);
    pivot.add(makeMesh(new THREE.CapsuleGeometry(0.085, 0.16, 4, 8), suitMat, [0, -0.14, 0]));
    pivot.add(makeMesh(new RoundedBoxGeometry(0.18, 0.13, 0.28, 3, 0.045), M.bootsDark, [0, -0.29, -0.04]));
    return pivot;
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);
  group.add(leftLeg, rightLeg);

  const upperBody = new THREE.Group();
  upperBody.position.y = 0.38;
  group.add(upperBody);

  // 圆润腰带 + 扣具 + 倒角工装护胸甲
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.46, 0.11, 0.32, 3, 0.04), M.bootsDark, [0, 0.04, 0]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.14, 0.1, 0.35, 2, 0.03), accentMat, [0, 0.04, 0]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.48, 0.38, 0.34, 4, 0.08), suitMat, [0, 0.26, 0]));

  // 圆润流线肩甲（带轻微弧度外倾）
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.2, 0.2, 0.28, 3, 0.07), accentMat, [-0.31, 0.35, 0], [0, 0, 0.22]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.2, 0.2, 0.28, 3, 0.07), accentMat, [0.31, 0.35, 0], [0, 0, -0.22]));

  // 背部高辨识度「双罐工业动力背包 + 仪表灯 + 细长通信天线」（玩家 100% 盯着看的主视觉！）
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.38, 0.36, 0.22, 3, 0.06), M.gunmetal, [0, 0.26, 0.22]));
  upperBody.add(makeMesh(new THREE.CapsuleGeometry(0.075, 0.18, 5, 10), accentMat, [-0.1, 0.27, 0.33]));
  upperBody.add(makeMesh(new THREE.CapsuleGeometry(0.075, 0.18, 5, 10), M.chrome, [0.1, 0.27, 0.33]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.16, 0.06, 0.04, 2, 0.015), M.glowCyan, [0, 0.41, 0.33]));
  upperBody.add(makeMesh(new THREE.CylinderGeometry(0.012, 0.018, 0.42, 6), M.gunmetal, [0.16, 0.62, 0.24]));
  upperBody.add(makeMesh(new THREE.SphereGeometry(0.032, 8, 8), M.glowCyan, [0.16, 0.84, 0.24]));

  // 雕塑级 Q 版圆润头盔（流畅半圆顶 + 白色中央赛车条纹 + 绕脑后黑钢护目带 + 弯弧帽檐 + 发光青蓝护目镜）
  upperBody.add(makeMesh(new THREE.SphereGeometry(0.23, 14, 12), M.skinWarm, [0, 0.62, 0]));
  upperBody.add(makeMesh(new THREE.SphereGeometry(0.27, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.64), accentMat, [0, 0.64, 0]));
  upperBody.add(makeMesh(new THREE.TorusGeometry(0.255, 0.032, 8, 20), M.gunmetal, [0, 0.62, 0], [Math.PI / 2, 0, 0]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.1, 0.16, 0.5, 3, 0.04), M.porcelainWhite, [0, 0.8, 0]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.36, 0.06, 0.18, 3, 0.025), accentMat, [0, 0.66, -0.24], [0.18, 0, 0]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.34, 0.11, 0.12, 3, 0.04), M.glowCyan, [0, 0.6, -0.21]));

  // 持枪双臂 + 外展可见的重型工业铆钉步枪（从背面也能一眼读出武器轮廓与发光枪管！）
  const gunGroup = new THREE.Group();
  gunGroup.position.set(0.33, 0.25, -0.2);
  upperBody.add(gunGroup);
  upperBody.add(makeMesh(new THREE.CapsuleGeometry(0.068, 0.18, 4, 8), suitMat, [-0.28, 0.22, -0.14], [0.65, -0.35, 0]));
  gunGroup.add(makeMesh(new THREE.CapsuleGeometry(0.068, 0.18, 4, 8), suitMat, [-0.02, -0.02, 0.08], [0.65, 0, 0]));
  gunGroup.add(makeMesh(new RoundedBoxGeometry(0.18, 0.2, 0.62, 3, 0.045), M.gunmetal, [0.02, 0.02, -0.22]));
  gunGroup.add(makeMesh(new RoundedBoxGeometry(0.12, 0.14, 0.24, 2, 0.03), accentMat, [0.02, 0.12, -0.18]));
  gunGroup.add(
    makeMesh(
      new THREE.CylinderGeometry(0.058, 0.064, 0.42, 10),
      isCourier ? M.glowCyan : M.glowAmber,
      [0.02, 0.05, -0.56],
      [Math.PI / 2, 0, 0],
    ),
  );
  gunGroup.add(makeMesh(new THREE.CylinderGeometry(0.085, 0.072, 0.13, 10), M.chrome, [0.02, 0.05, -0.78], [Math.PI / 2, 0, 0]));

  return { group, leftLeg, rightLeg, upperBody, gunGroup };
}

// =========================================================================
// 2. 顶级潮玩手办级「蓝金重装手操机甲」（全 RoundedBox 倒角装甲 + Lathe 喷口 + 实转六管加特林 + 迈步双足！）
// =========================================================================
export interface ArticulatedMechRig {
  group: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  upperBody: THREE.Group;
  gatlingCluster: THREE.Group;
}

export function createArticulatedMech(): ArticulatedMechRig {
  const M = getMats();
  const group = new THREE.Group();
  group.add(makeContactShadow(1.18));

  // 反关节液压机械腿（左右独立关节摆动！）
  const buildMechLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.38, 0.86, 0);
    // 股骨关节球 + 大腿 + 黄色护膝 + 倒角小腿 + 重型双趾防滑铁脚
    leg.add(makeMesh(new THREE.SphereGeometry(0.16, 12, 10), M.gunmetal, [0, -0.02, 0]));
    leg.add(makeMesh(new RoundedBoxGeometry(0.3, 0.38, 0.32, 3, 0.06), M.gunmetal, [0, -0.2, 0.02]));
    leg.add(makeMesh(new RoundedBoxGeometry(0.34, 0.22, 0.3, 3, 0.06), M.yellowArmor, [0, -0.36, -0.08]));
    leg.add(makeMesh(new RoundedBoxGeometry(0.28, 0.44, 0.3, 3, 0.06), M.cobaltArmor, [0, -0.56, 0.04], [-0.14, 0, 0]));
    leg.add(makeMesh(new RoundedBoxGeometry(0.42, 0.18, 0.56, 4, 0.05), M.bootsDark, [0, -0.77, -0.02]));
    leg.add(makeMesh(new RoundedBoxGeometry(0.36, 0.12, 0.22, 3, 0.04), M.yellowArmor, [0, -0.74, -0.24]));
    return leg;
  };
  const leftLeg = buildMechLeg(-1);
  const rightLeg = buildMechLeg(1);
  group.add(leftLeg, rightLeg);

  // 盆骨连接座
  group.add(makeMesh(new RoundedBoxGeometry(0.92, 0.26, 0.58, 4, 0.07), M.gunmetal, [0, 0.9, 0]));

  const upperBody = new THREE.Group();
  upperBody.position.set(0, 1.04, 0);
  group.add(upperBody);

  // 核心雕塑：大倒角圆润钴蓝烤漆主驾驶舱躯干（IBL 高光边缘一眼惊艳！）
  upperBody.add(makeMesh(new RoundedBoxGeometry(1.12, 0.88, 0.88, 5, 0.14), M.cobaltArmor, [0, 0.44, 0]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.88, 0.68, 0.96, 4, 0.1), M.cobaltArmor, [0, 0.44, 0]));

  // 顶部光滑烤漆瓷白防滚球形驾驶舱 + 发光青蓝弧面主视窗 + 金属防滚支架 + 细长高天线
  upperBody.add(makeMesh(new THREE.SphereGeometry(0.37, 18, 14), M.porcelainWhite, [0, 0.96, -0.05]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.48, 0.15, 0.26, 3, 0.06), M.glowCyan, [0, 0.95, -0.29]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.16, 0.22, 0.56, 3, 0.05), M.yellowArmor, [0, 1.16, -0.04]));
  upperBody.add(makeMesh(new THREE.CylinderGeometry(0.02, 0.028, 0.72, 8), M.gunmetal, [-0.42, 1.24, 0.24]));
  upperBody.add(makeMesh(new THREE.SphereGeometry(0.048, 8, 8), M.glowAmber, [-0.42, 1.62, 0.24]));

  // 左右雕塑感斜倾大倒角安全黄重装肩甲（彻底告别乐高黄砖！）
  for (const s of [-1, 1] as const) {
    const pauldron = new THREE.Group();
    pauldron.position.set(s * 0.74, 0.62, 0);
    pauldron.rotation.z = -s * 0.18;
    pauldron.add(makeMesh(new RoundedBoxGeometry(0.44, 0.56, 0.74, 5, 0.11), M.yellowArmor));
    pauldron.add(makeMesh(new RoundedBoxGeometry(0.34, 0.16, 0.78, 3, 0.04), M.gunmetal, [0, -0.14, 0]));
    upperBody.add(pauldron);
  }

  // 背部核心焦点：拉丝钢总控背板 + 两侧青蓝发光动力电池棒 + 标志性立体大红发光物理总闸开关 + LatheGeometry 双喷气尾喷口
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.84, 0.72, 0.26, 4, 0.06), M.gunmetal, [0, 0.44, 0.44]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.4, 0.46, 0.14, 3, 0.04), M.yellowArmor, [0, 0.5, 0.56]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.24, 0.3, 0.16, 3, 0.04), M.glowRed, [0, 0.52, 0.63], [0.22, 0, 0]));
  for (const cx of [-0.3, 0.3]) {
    upperBody.add(makeMesh(new THREE.CapsuleGeometry(0.06, 0.34, 5, 10), M.glowCyan, [cx, 0.5, 0.58]));
    upperBody.add(makeMesh(new RoundedBoxGeometry(0.14, 0.07, 0.12, 2, 0.02), M.chrome, [cx, 0.7, 0.56]));
    upperBody.add(makeMesh(new RoundedBoxGeometry(0.14, 0.07, 0.12, 2, 0.02), M.chrome, [cx, 0.3, 0.56]));
  }

  const nozzlePts = [
    new THREE.Vector2(0.09, 0.0),
    new THREE.Vector2(0.11, 0.14),
    new THREE.Vector2(0.15, 0.26),
    new THREE.Vector2(0.12, 0.28),
  ];
  const nozzleGeo = new THREE.LatheGeometry(nozzlePts, 14);
  for (const nx of [-0.23, 0.23]) {
    upperBody.add(makeMesh(nozzleGeo, M.chrome, [nx, 0.05, 0.52], [Math.PI + 0.35, 0, 0]));
    upperBody.add(makeMesh(new THREE.SphereGeometry(0.085, 10, 8), M.glowAmber, [nx, 0.03, 0.61]));
  }

  // 左臂重型焊装护臂 + 安全黄钳盾
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.3, 0.56, 0.34, 3, 0.06), M.gunmetal, [-0.78, 0.22, -0.12], [0.34, 0, 0]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.38, 0.28, 0.54, 4, 0.07), M.yellowArmor, [-0.78, 0.06, -0.36]));
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.28, 0.08, 0.44, 2, 0.02), M.glowCyan, [-0.78, 0.06, -0.6]));

  // 右臂巨型六管旋转加特林机炮（开火实时旋转！）
  upperBody.add(makeMesh(new RoundedBoxGeometry(0.34, 0.44, 0.48, 4, 0.07), M.gunmetal, [0.8, 0.22, -0.18]));
  upperBody.add(makeMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.36, 14), M.chrome, [0.8, 0.0, -0.26], [0, 0, Math.PI / 2]));

  const gatlingCluster = new THREE.Group();
  gatlingCluster.position.set(0.8, 0.18, -0.66);
  gatlingCluster.add(makeMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 14), M.yellowArmor, [0, 0, 0.1], [Math.PI / 2, 0, 0]));
  gatlingCluster.add(makeMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 14), M.gunmetal, [0, 0, -0.36], [Math.PI / 2, 0, 0]));
  for (let b = 0; b < 6; b += 1) {
    const a = (b / 6) * Math.PI * 2;
    const bx = Math.cos(a) * 0.13;
    const by = Math.sin(a) * 0.13;
    gatlingCluster.add(makeMesh(new THREE.CylinderGeometry(0.042, 0.042, 0.9, 8), M.chrome, [bx, by, -0.16], [Math.PI / 2, 0, 0]));
    gatlingCluster.add(makeMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 8), M.glowAmber, [bx, by, -0.62], [Math.PI / 2, 0, 0]));
  }
  upperBody.add(gatlingCluster);

  return { group, leftLeg, rightLeg, upperBody, gatlingCluster };
}

// =========================================================================
// 3. 光泽瓷白 OMNI 敌军手办模型（Portal/Apple 洁癖流线美学 + 实时旋翼 + 辉光红眼）
// =========================================================================
export interface EnemyVisualRig {
  group: THREE.Group;
  body: THREE.Group;
  rotors?: THREE.Object3D[];
  shieldPlane?: THREE.Mesh;
  hpBar?: THREE.Mesh;
}

export function createAiDroneRig(): EnemyVisualRig {
  const M = getMats();
  const group = new THREE.Group();
  group.add(makeContactShadow(0.62));

  const body = new THREE.Group();
  body.position.y = 0.72;
  group.add(body);

  // 流线 Lathe 瓷白飞碟球壳（清漆镜面反光！）
  const shellPts = [
    new THREE.Vector2(0.02, -0.22),
    new THREE.Vector2(0.26, -0.14),
    new THREE.Vector2(0.38, 0.0),
    new THREE.Vector2(0.34, 0.16),
    new THREE.Vector2(0.18, 0.26),
    new THREE.Vector2(0.0, 0.28),
  ];
  body.add(makeMesh(new THREE.LatheGeometry(shellPts, 16), M.porcelainWhite));
  // 黑钛赤道光学带 + 发光激光红扫描独眼
  body.add(makeMesh(new THREE.CylinderGeometry(0.39, 0.37, 0.13, 16), M.gunmetal, [0, 0.01, 0]));
  body.add(makeMesh(new RoundedBoxGeometry(0.28, 0.1, 0.12, 3, 0.03), M.glowRed, [0, 0.02, 0.35]));

  // 四向碳纤维悬臂 + 导流环 + 半透明旋转桨影盘
  body.add(makeMesh(new RoundedBoxGeometry(1.02, 0.06, 0.09, 2, 0.02), M.gunmetal, [0, 0.16, 0], [0, Math.PI / 4, 0]));
  body.add(makeMesh(new RoundedBoxGeometry(1.02, 0.06, 0.09, 2, 0.02), M.gunmetal, [0, 0.16, 0], [0, -Math.PI / 4, 0]));

  const rotors: THREE.Object3D[] = [];
  const blurMat = new THREE.MeshBasicMaterial({
    color: '#ff6e7e',
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const [rx, rz] of [
    [-0.38, -0.38],
    [0.38, -0.38],
    [-0.38, 0.38],
    [0.38, 0.38],
  ] as const) {
    body.add(makeMesh(new THREE.TorusGeometry(0.18, 0.032, 8, 18), M.porcelainWhite, [rx, 0.2, rz], [Math.PI / 2, 0, 0]));
    const blade = new THREE.Group();
    blade.position.set(rx, 0.2, rz);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.015, 0.04), M.gunmetal);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.15, 12), blurMat);
    disc.rotation.x = -Math.PI / 2;
    disc.userData.noOutline = true;
    blade.add(bar, disc);
    body.add(blade);
    rotors.push(blade);
  }

  return { group, body, rotors };
}

export function createAiHeavyMechRig(): EnemyVisualRig {
  const M = getMats();
  const group = new THREE.Group();
  group.add(makeContactShadow(1.18));

  const body = new THREE.Group();
  group.add(body);

  // 黑钛双足液压腿 + 光泽瓷白弧面装甲
  for (const sx of [-0.38, 0.38]) {
    body.add(makeMesh(new RoundedBoxGeometry(0.36, 0.18, 0.52, 3, 0.05), M.gunmetal, [sx, 0.09, 0]));
    body.add(makeMesh(new RoundedBoxGeometry(0.28, 0.54, 0.3, 4, 0.07), M.porcelainWhite, [sx, 0.44, 0]));
    body.add(makeMesh(new THREE.SphereGeometry(0.16, 12, 10), M.gunmetal, [sx, 0.62, 0.05]));
  }
  body.add(makeMesh(new RoundedBoxGeometry(0.8, 0.28, 0.56, 4, 0.07), M.gunmetal, [0, 0.84, 0]));
  body.add(makeMesh(new RoundedBoxGeometry(1.18, 0.88, 0.9, 5, 0.16), M.porcelainWhite, [0, 1.38, 0]));
  body.add(makeMesh(new RoundedBoxGeometry(0.72, 0.46, 0.94, 4, 0.08), M.gunmetal, [0, 1.42, 0.04]));
  body.add(makeMesh(new RoundedBoxGeometry(0.58, 0.13, 0.12, 3, 0.04), M.glowRed, [0, 1.62, 0.49]));
  body.add(makeMesh(new THREE.OctahedronGeometry(0.17, 0), M.glowRed, [0, 1.3, 0.52]));

  // 圆润瓷白大球肩甲 + 双联瓷白电磁重炮
  for (const sx of [-0.78, 0.78]) {
    body.add(makeMesh(new THREE.SphereGeometry(0.38, 16, 12), M.porcelainWhite, [sx, 1.58, 0]));
    body.add(makeMesh(new RoundedBoxGeometry(0.26, 0.5, 0.3, 3, 0.06), M.gunmetal, [sx, 1.18, 0.1]));
    body.add(makeMesh(new THREE.CylinderGeometry(0.11, 0.13, 0.82, 12), M.porcelainWhite, [sx, 1.02, 0.48], [Math.PI / 2, 0, 0]));
    body.add(makeMesh(new THREE.CylinderGeometry(0.065, 0.065, 0.16, 10), M.glowRed, [sx, 1.02, 0.9], [Math.PI / 2, 0, 0]));
  }
  return { group, body };
}

export function createAiShieldbotRig(shieldTex: THREE.CanvasTexture): EnemyVisualRig {
  const M = getMats();
  const group = new THREE.Group();
  group.add(makeContactShadow(0.95));

  const body = new THREE.Group();
  group.add(body);

  for (const sx of [-0.26, 0.26]) {
    body.add(makeMesh(new RoundedBoxGeometry(0.3, 0.15, 0.38, 3, 0.04), M.gunmetal, [sx, 0.08, 0]));
    body.add(makeMesh(new RoundedBoxGeometry(0.22, 0.46, 0.24, 3, 0.06), M.porcelainWhite, [sx, 0.38, 0]));
  }
  body.add(makeMesh(new RoundedBoxGeometry(0.92, 0.78, 0.68, 5, 0.13), M.porcelainWhite, [0, 1.02, 0]));
  body.add(makeMesh(new RoundedBoxGeometry(0.5, 0.22, 0.72, 3, 0.05), M.gunmetal, [0, 1.22, 0.04]));
  body.add(makeMesh(new RoundedBoxGeometry(0.36, 0.09, 0.1, 2, 0.03), M.glowRed, [0, 1.22, 0.4]));
  body.add(makeMesh(new THREE.SphereGeometry(0.24, 12, 10), M.porcelainSoft, [-0.56, 1.1, 0]));
  body.add(makeMesh(new THREE.SphereGeometry(0.24, 12, 10), M.porcelainSoft, [0.56, 1.1, 0]));

  const shieldPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.78),
    new THREE.MeshBasicMaterial({ map: shieldTex, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
  );
  shieldPlane.position.set(0, 1.02, 0.85);
  shieldPlane.userData.noOutline = true;
  body.add(shieldPlane);

  return { group, body, shieldPlane };
}

export function createCapacitorRig(): EnemyVisualRig {
  const M = getMats();
  const group = new THREE.Group();
  group.add(makeContactShadow(0.95));

  const body = new THREE.Group();
  group.add(body);

  body.add(makeMesh(new THREE.CylinderGeometry(0.68, 0.8, 0.34, 14), M.gunmetal, [0, 0.17, 0]));
  body.add(makeMesh(new RoundedBoxGeometry(1.22, 0.22, 0.28, 3, 0.05), M.yellowArmor, [0, 0.12, 0]));
  body.add(makeMesh(new RoundedBoxGeometry(0.28, 0.22, 1.22, 3, 0.05), M.yellowArmor, [0, 0.12, 0]));
  body.add(makeMesh(new THREE.CylinderGeometry(0.42, 0.44, 1.46, 16), M.glowCyan, [0, 1.02, 0]));
  for (const y of [0.62, 1.02, 1.42]) {
    body.add(makeMesh(new THREE.TorusGeometry(0.51, 0.068, 10, 20), M.chrome, [0, y, 0], [Math.PI / 2, 0, 0]));
  }
  body.add(makeMesh(new THREE.CylinderGeometry(0.56, 0.5, 0.24, 14), M.yellowArmor, [0, 1.8, 0]));
  body.add(makeMesh(new THREE.CylinderGeometry(0.1, 0.16, 0.38, 10), M.porcelainWhite, [0, 2.08, 0]));
  body.add(makeMesh(new THREE.OctahedronGeometry(0.18, 0), M.glowCyan, [0, 2.34, 0]));

  // 头顶左对齐电容血条，让玩家在 Boss P2 清晰读取两侧电容破坏进度
  const hpBg = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.18, 0.12), new THREE.MeshBasicMaterial({ color: '#161b22' }));
  hpBg.position.set(0, 2.74, 0);
  hpBg.userData.noOutline = true;
  const hpBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 0.11, 0.15),
    new THREE.MeshBasicMaterial({ color: THEME_TOKENS.overrideCyan, toneMapped: false }),
  );
  hpBar.position.set(0, 2.74, 0);
  hpBar.userData.noOutline = true;
  group.add(hpBg, hpBar);

  return { group, body, hpBar };
}

// =========================================================================
// 4. 有机雕塑峡谷岩崖 + 团簇绒球风吹松树（彻底告别 7 边形光圆锥与圆锥交通桶树！）
// =========================================================================
function createSculptedRockMesh(
  rTop: number,
  rBot: number,
  height: number,
  seed: number,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rTop, rBot, height, 18, 8);
  const pos = geo.attributes.position!;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.01) continue;
    const ang = Math.atan2(z, x);
    // 叠加岩壁折面棱线 + 水平阶梯沉积岩带，雕塑出 Firewatch / Lonely Mountains 级自然红岩悬崖
    const ridge =
      Math.sin(ang * 3 + seed * 1.7) * 0.16 +
      Math.cos(ang * 5 - seed * 2.3) * 0.1 +
      Math.sin(ang * 7 + y * 0.45 + seed) * 0.06;
    const strataStep = Math.sin((y / Math.max(1, height)) * Math.PI * 5 + seed) * 0.07;
    const scale = 1 + ridge + strataStep;
    pos.setX(i, x * scale);
    pos.setZ(i, z * scale);
  }
  geo.computeVertexNormals();
  return createOutlinedMesh(geo, getMats().rockCanyon);
}

function createSculptedTurfCap(radius: number, height: number, seed: number): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radius * 1.03, radius * 0.96, height, 18, 2);
  const pos = geo.attributes.position!;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.01) continue;
    const ang = Math.atan2(z, x);
    const scale = 1 + Math.sin(ang * 3 + seed * 1.7) * 0.16 + Math.cos(ang * 5 - seed * 2.3) * 0.1;
    pos.setX(i, x * scale);
    pos.setZ(i, z * scale);
  }
  geo.computeVertexNormals();
  return createOutlinedMesh(geo, getMats().grassTurf);
}

/**
 * 团簇柔和风格化松树（多球簇有机错落树冠 + 顶光嫩绿到阴影深翠的色彩过渡，拒绝千篇一律尖圆锥！）。
 */
export function createClusteredPineTree(seed: number, scale = 1): THREE.Group {
  const M = getMats();
  const tree = new THREE.Group();
  const trunk = makeMesh(new THREE.CylinderGeometry(0.11, 0.18, 0.95, 8), M.bark, [0, 0.45, 0]);
  tree.add(trunk);

  const puffGeo = new THREE.IcosahedronGeometry(1, 1);
  const clusters: Array<[number, number, number, number, number, THREE.Material]> = [
    [0, 1.15, 0, 0.95, 0.65, M.pineDark],
    [-0.45, 1.08, 0.35, 0.66, 0.52, M.pineDark],
    [0.48, 1.1, -0.28, 0.68, 0.52, M.pineDark],
    [0.12, 1.58, 0.18, 0.76, 0.58, M.pineMid],
    [-0.28, 1.66, -0.22, 0.64, 0.52, M.pineMid],
    [0.24, 1.98, -0.08, 0.54, 0.48, M.pineLight],
    [-0.08, 2.28, 0.06, 0.42, 0.42, M.pineLight],
  ];
  clusters.forEach(([x, y, z, rx, ry, mat], idx) => {
    const m = makeMesh(puffGeo, mat, [x, y, z], [seed + idx, idx * 0.9, 0]);
    m.scale.set(rx, ry, rx * 0.94);
    tree.add(m);
  });

  tree.rotation.y = seed * 1.1;
  tree.scale.setScalar(scale);
  return tree;
}

export function createDetailedCliffCluster(seed: number, side: -1 | 1): THREE.Group {
  const g = new THREE.Group();
  const M = getMats();

  const mainRock = createSculptedRockMesh(3.4, 4.9, 14.5, seed);
  mainRock.position.set(0, -6.9, 0);
  const mainTurf = createSculptedTurfCap(3.45, 0.52, seed);
  mainTurf.position.set(0, 0.52, 0);
  g.add(mainRock, mainTurf);

  const wingRock = createSculptedRockMesh(2.2, 3.2, 11.5, seed + 2.1);
  wingRock.position.set(-side * 1.9, -6.2, 2.6);
  const wingTurf = createSculptedTurfCap(2.25, 0.42, seed + 2.1);
  wingTurf.position.set(-side * 1.9, -0.35, 2.6);
  g.add(wingRock, wingTurf);

  const spurRock = createSculptedRockMesh(1.9, 2.9, 10.5, seed + 4.3);
  spurRock.position.set(side * 2.0, -5.8, -2.5);
  g.add(spurRock);

  const boulder = makeMesh(new THREE.DodecahedronGeometry(0.62, 1), M.concretePier, [-side * 1.1, 0.92, -1.2]);
  boulder.scale.set(1.2, 0.72, 1.0);
  g.add(boulder);

  const treeSpots: Array<[number, number, number, number]> = [
    [-1.15, 0.72, 1.15, 1.05],
    [1.05, 0.72, -0.85, 0.92],
    [0.15, 0.72, 1.65, 0.85],
    [-side * 1.9, -0.18, 2.6, 0.9],
  ];
  treeSpots.forEach(([tx, ty, tz, ts], idx) => {
    const t = createClusteredPineTree(seed * 5 + idx, ts);
    t.position.set(tx, ty, tz);
    g.add(t);
  });

  return g;
}

// =========================================================================
// 5. 高耸斜拉桥塔 + 瓦楞光泽瓷白悬挂集装箱单轨（左右分离，3 车道无缝外移）
// =========================================================================
export interface GantryBundle {
  group: THREE.Group;
  leftSide: THREE.Group;
  rightSide: THREE.Group;
  underBeam: THREE.Object3D;
}

export function createLogisticsGantry(): GantryBundle {
  const M = getMats();
  const g = new THREE.Group();
  const underBeam = makeMesh(new RoundedBoxGeometry(10.8, 0.95, 1.15, 3, 0.1), M.concretePier, [0, -1.1, 0]);
  g.add(underBeam);

  const leftSide = new THREE.Group();
  const rightSide = new THREE.Group();

  for (const side of [-1, 1] as const) {
    const sg = side < 0 ? leftSide : rightSide;
    sg.add(makeMesh(new RoundedBoxGeometry(1.12, 12.6, 1.12, 3, 0.1), M.concretePier, [side * 4.85, -7.2, 0]));
    sg.add(makeMesh(new RoundedBoxGeometry(0.68, 12.2, 0.68, 4, 0.08), M.porcelainWhite, [side * 4.85, 4.9, 0]));
    sg.add(makeMesh(new RoundedBoxGeometry(0.96, 1.28, 0.96, 4, 0.1), M.yellowArmor, [side * 4.85, 0.5, 0]));
    sg.add(makeMesh(new RoundedBoxGeometry(0.88, 0.56, 0.88, 3, 0.06), M.gunmetal, [side * 4.85, 9.2, 0]));

    sg.add(makeMesh(new RoundedBoxGeometry(3.25, 0.54, 0.58, 4, 0.07), M.porcelainWhite, [side * 6.2, 9.2, 0]));
    sg.add(makeMesh(new RoundedBoxGeometry(2.1, 0.24, 0.34, 3, 0.04), M.gunmetal, [side * 5.65, 8.32, 0], [0, 0, side * 0.58]));
    sg.add(makeMesh(new RoundedBoxGeometry(0.32, 0.26, 0.32, 3, 0.05), M.glowRed, [side * 4.85, 11.15, 0]));

    sg.add(makeMesh(new RoundedBoxGeometry(1.18, 0.48, 1.7, 3, 0.06), M.gunmetal, [side * 6.7, 8.65, 0]));
    sg.add(makeMesh(new THREE.CylinderGeometry(0.055, 0.055, 1.1, 8), M.chrome, [side * 6.7, 7.95, -0.78]));
    sg.add(makeMesh(new THREE.CylinderGeometry(0.055, 0.055, 1.1, 8), M.chrome, [side * 6.7, 7.95, 0.78]));

    // 真实瓦楞凹凸法线贴图的瓷白 OMNI 404 悬挂集装箱！
    const box = makeMesh(new RoundedBoxGeometry(2.12, 1.84, 3.38, 4, 0.08), M.containerWall, [side * 6.7, 6.55, 0]);
    sg.add(box);

    // 修正斜拉钢索旋转符号：从塔顶 (side*4.68, 9.2, 0) 精准斜拉锚固至桥面护栏 (side*4.55, 0.7, cz)，形成真实斜拉桥扇面！
    for (const cz of [-6.5, -11.5, 6.5, 11.5]) {
      const dy = 8.5;
      const len = Math.hypot(dy, cz);
      sg.add(
        makeMesh(
          new THREE.CylinderGeometry(0.032, 0.032, len, 6),
          M.chrome,
          [side * 4.6, 4.95, cz * 0.5],
          [-Math.atan2(cz, dy), 0, 0],
        ),
      );
    }
  }

  g.add(leftSide, rightSide);
  return { group: g, leftSide, rightSide, underBeam };
}

// =========================================================================
// 6. 精细圆角倒角战场交互物件（军火箱 / 爆裂油桶 / 403 路障 / 离线机炮塔）
// =========================================================================
export function createWeaponCrateMesh(badgeTex?: THREE.CanvasTexture): {
  group: THREE.Group;
  hpBar: THREE.Mesh;
  topGun: THREE.Group;
} {
  const M = getMats();
  const group = new THREE.Group();
  group.add(makeContactShadow(1.12));

  group.add(makeMesh(new RoundedBoxGeometry(1.56, 1.0, 1.56, 4, 0.08), M.oliveCrate, [0, 0.56, 0]));
  group.add(makeMesh(new RoundedBoxGeometry(1.66, 0.16, 1.66, 3, 0.04), M.gunmetal, [0, 0.08, 0]));
  group.add(makeMesh(new RoundedBoxGeometry(1.64, 0.22, 1.64, 4, 0.06), M.oliveDark, [0, 1.14, 0]));
  for (const lx of [-0.36, 0.36]) {
    group.add(makeMesh(new RoundedBoxGeometry(0.22, 0.34, 0.16, 3, 0.04), M.yellowArmor, [lx, 0.96, 0.78]));
  }

  const topGun = new THREE.Group();
  topGun.add(makeMesh(new THREE.CylinderGeometry(0.32, 0.42, 0.22, 12), M.gunmetal, [0, -0.22, 0]));
  topGun.add(makeMesh(new RoundedBoxGeometry(0.64, 0.42, 0.88, 4, 0.08), M.yellowArmor));
  topGun.add(makeMesh(new RoundedBoxGeometry(0.28, 0.18, 0.48, 3, 0.04), M.gunmetal, [0, 0.28, -0.04]));
  topGun.add(makeMesh(new THREE.CylinderGeometry(0.22, 0.22, 0.34, 12), M.gunmetal, [0.38, -0.04, 0.05], [0, 0, Math.PI / 2]));
  for (const bx of [-0.15, 0.15]) {
    topGun.add(makeMesh(new THREE.CylinderGeometry(0.072, 0.08, 0.98, 10), M.chrome, [bx, 0.02, -0.58], [Math.PI / 2, 0, 0]));
    topGun.add(makeMesh(new THREE.CylinderGeometry(0.105, 0.095, 0.16, 10), M.gunmetal, [bx, 0.02, -1.06], [Math.PI / 2, 0, 0]));
  }
  topGun.position.y = 1.66;
  group.add(topGun);

  const hpBg = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.2, 0.12), new THREE.MeshBasicMaterial({ color: '#161b22' }));
  hpBg.position.set(0, 2.34, 0);
  hpBg.userData.noOutline = true;
  const hpBar = new THREE.Mesh(
    new THREE.BoxGeometry(1.38, 0.12, 0.15),
    new THREE.MeshBasicMaterial({ color: THEME_TOKENS.safetyYellow }),
  );
  hpBar.position.set(0, 2.34, 0);
  hpBar.userData.noOutline = true;
  group.add(hpBg, hpBar);

  if (badgeTex) {
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(1.85, 0.56),
      new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, side: THREE.DoubleSide }),
    );
    badge.position.set(0, 2.86, 0.08);
    badge.userData.noOutline = true;
    group.add(badge);
  }
  return { group, hpBar, topGun };
}

export function createFuelBarrelMesh(): THREE.Group {
  const M = getMats();
  const group = new THREE.Group();
  group.add(makeContactShadow(0.75));
  const redBarrelMat = createToonMaterial('#eb3f36', { roughness: 0.32, metalness: 0.25, clearcoat: 0.55 });
  group.add(makeMesh(new THREE.CylinderGeometry(0.52, 0.52, 1.38, 18), redBarrelMat, [0, 0.69, 0]));
  for (const y of [0.06, 0.42, 0.98, 1.34]) {
    group.add(makeMesh(new THREE.TorusGeometry(0.52, 0.052, 8, 20), M.gunmetal, [0, y, 0], [Math.PI / 2, 0, 0]));
  }
  group.add(makeMesh(new THREE.CylinderGeometry(0.54, 0.54, 0.32, 18), M.yellowArmor, [0, 0.69, 0]));
  group.add(makeMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 10), M.yellowArmor, [0.2, 1.44, 0.12]));
  group.add(makeMesh(new THREE.CylinderGeometry(0.06, 0.06, 0.14, 8), M.chrome, [-0.2, 1.43, -0.14]));
  return group;
}

export function createBarricadeMesh(width: number, depth: number): THREE.Group {
  const M = getMats();
  const group = new THREE.Group();
  group.add(makeContactShadow(Math.max(width, depth) * 0.68));
  group.add(makeMesh(new RoundedBoxGeometry(width, 0.62, depth * 1.14, 4, 0.08), M.gunmetal, [0, 0.31, 0]));
  group.add(makeMesh(new RoundedBoxGeometry(width * 0.94, 1.12, depth * 0.86, 4, 0.1), M.porcelainWhite, [0, 1.14, 0]));
  group.add(makeMesh(new RoundedBoxGeometry(width * 0.98, 0.24, depth * 0.92, 3, 0.06), M.gunmetal, [0, 1.8, 0]));
  group.add(makeMesh(new RoundedBoxGeometry(width * 0.84, 0.16, depth * 0.92, 2, 0.04), M.glowRed, [0, 1.38, 0]));
  group.add(makeMesh(new RoundedBoxGeometry(width * 0.96, 0.24, depth * 0.92, 3, 0.04), M.yellowArmor, [0, 0.72, 0]));
  return group;
}

export function createAutoTurretMesh(): THREE.Group {
  const M = getMats();
  const g = new THREE.Group();
  g.add(makeContactShadow(0.68));
  g.add(makeMesh(new THREE.CylinderGeometry(0.36, 0.48, 0.32, 12), M.gunmetal, [0, 0.16, 0]));
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    g.add(makeMesh(new RoundedBoxGeometry(0.16, 0.2, 0.62, 3, 0.04), M.yellowArmor, [Math.sin(a) * 0.36, 0.1, Math.cos(a) * 0.36], [0, a, 0]));
  }
  g.add(makeMesh(new THREE.CylinderGeometry(0.18, 0.24, 0.36, 10), M.chrome, [0, 0.46, 0]));
  g.add(makeMesh(new RoundedBoxGeometry(0.62, 0.44, 0.74, 4, 0.08), M.cobaltArmor, [0, 0.78, 0]));
  g.add(makeMesh(new RoundedBoxGeometry(0.76, 0.34, 0.14, 3, 0.04), M.yellowArmor, [0, 0.84, -0.36]));
  for (const bx of [-0.14, 0.14]) {
    g.add(makeMesh(new THREE.CylinderGeometry(0.06, 0.068, 0.8, 10), M.chrome, [bx, 0.8, -0.68], [Math.PI / 2, 0, 0]));
  }
  return g;
}

// =========================================================================
// 7. 雕塑级重装战争龙门 Boss「ROUTE-01」（全圆角瓷白装甲翼 + 辉光炮口 + 可滑开核心舱！）
// =========================================================================
export function createDetailedRoute01Boss(shieldTex: THREE.CanvasTexture): {
  group: THREE.Group;
  shieldMesh: THREE.Mesh;
  coreMesh: THREE.Mesh;
  scannerCone: THREE.Mesh;
  radarGroup: THREE.Group;
  doorLeft: THREE.Object3D;
  doorRight: THREE.Object3D;
} {
  const M = getMats();
  const group = new THREE.Group();

  // 主龙门流线圆角白钢大梁 + 斜面顶装甲 + 警示前护檐 + 左右倾角装甲肩翼
  group.add(makeMesh(new RoundedBoxGeometry(9.3, 1.62, 2.78, 5, 0.18), M.porcelainWhite, [0, 3.88, 0]));
  group.add(makeMesh(new RoundedBoxGeometry(8.4, 0.56, 2.26, 4, 0.1), M.gunmetal, [0, 4.82, 0]));
  group.add(makeMesh(new RoundedBoxGeometry(7.4, 0.34, 0.5, 3, 0.06), M.yellowArmor, [0, 4.38, 1.5]));

  for (const sx of [-5.0, 5.0]) {
    const tilt = sx < 0 ? 0.32 : -0.32;
    group.add(makeMesh(new RoundedBoxGeometry(1.5, 1.32, 2.45, 4, 0.14), M.porcelainWhite, [sx, 4.18, 0.12], [0, 0, tilt]));
    group.add(makeMesh(new RoundedBoxGeometry(1.54, 0.22, 2.48, 2, 0.04), M.glowRed, [sx, 3.9, 0.12], [0, 0, tilt]));
  }

  for (const sx of [-3.88, 3.88]) {
    const footShadow = makeContactShadow(1.6);
    footShadow.position.set(sx, 0.025, 0);
    group.add(footShadow);
    const tread = makeMesh(new RoundedBoxGeometry(1.74, 0.96, 3.25, 4, 0.14), M.gunmetal, [sx, 0.48, 0]);
    const legUpper = makeMesh(new RoundedBoxGeometry(1.48, 2.65, 2.25, 4, 0.14), M.porcelainWhite, [sx, 2.18, 0]);
    const stripe = makeMesh(new RoundedBoxGeometry(1.56, 0.42, 2.34, 3, 0.06), M.yellowArmor, [sx, 1.36, 0]);
    const piston = makeMesh(new THREE.CylinderGeometry(0.18, 0.18, 2.45, 12), M.chrome, [sx - Math.sign(sx) * 0.92, 2.3, 0.6], [0, 0, Math.sign(sx) * 0.28]);
    const pod = makeMesh(new RoundedBoxGeometry(1.06, 1.15, 1.76, 4, 0.14), M.porcelainWhite, [sx - Math.sign(sx) * 1.1, 2.22, 1.12]);
    const muzzle = makeMesh(new THREE.CylinderGeometry(0.24, 0.24, 0.48, 14), M.glowRed, [sx - Math.sign(sx) * 1.1, 2.22, 2.04], [Math.PI / 2, 0, 0]);
    const ring = makeMesh(new THREE.TorusGeometry(0.38, 0.06, 10, 20), M.yellowArmor, [sx - Math.sign(sx) * 1.1, 2.22, 2.18]);
    group.add(tread, legUpper, stripe, piston, pod, muzzle, ring);
  }

  const radarGroup = new THREE.Group();
  radarGroup.position.set(0, 5.45, 0);
  radarGroup.add(makeMesh(new RoundedBoxGeometry(2.35, 0.58, 0.26, 4, 0.08), M.porcelainWhite));
  radarGroup.add(makeMesh(new THREE.CylinderGeometry(0.16, 0.24, 0.72, 12), M.gunmetal, [0, -0.32, 0]));
  group.add(radarGroup);

  for (const bx of [-3.2, 3.2]) {
    group.add(makeMesh(new THREE.CylinderGeometry(0.28, 0.34, 0.56, 12), M.glowRed, [bx, 5.26, 0]));
  }

  // 真实镂空核心舱（背板止于 z=0.85，门板位于 z=1.64..1.92）：闭合时核心零穿模，P3 开门后完整裸露旋转发热金核！
  group.add(makeMesh(new RoundedBoxGeometry(3.48, 2.3, 1.5, 4, 0.12), M.gunmetal, [0, 2.36, 0.1]));
  const doorLeft = makeMesh(new RoundedBoxGeometry(1.48, 1.92, 0.28, 4, 0.07), M.porcelainWhite, [-0.74, 2.36, 1.78]);
  const doorRight = makeMesh(new RoundedBoxGeometry(1.48, 1.92, 0.28, 4, 0.07), M.porcelainWhite, [0.74, 2.36, 1.78]);
  group.add(doorLeft, doorRight);

  // 独立 Boss 核心发光材质，绝不篡改全局单例 M.glowRed
  const bossCoreMat = createBloomEmissiveMaterial('#ff3248', 2.4);
  const coreMesh = makeMesh(new THREE.OctahedronGeometry(0.58, 0), bossCoreMat, [0, 2.36, 1.04]);
  group.add(coreMesh);

  const scannerCone = new THREE.Mesh(
    new THREE.ConeGeometry(1.45, 10.5, 18, 1, true),
    new THREE.MeshBasicMaterial({
      color: THEME_TOKENS.omniLaserRed,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  scannerCone.rotation.x = Math.PI / 2;
  scannerCone.position.set(0, 1.55, 6.8);
  scannerCone.userData.noOutline = true;
  group.add(scannerCone);

  const shieldMesh = new THREE.Mesh(
    new THREE.BoxGeometry(3.3, 3.0, 0.24),
    new THREE.MeshBasicMaterial({ map: shieldTex, transparent: true, opacity: 0.9 }),
  );
  shieldMesh.position.set(0, 1.68, 2.55);
  shieldMesh.visible = false;
  shieldMesh.userData.noOutline = true;
  group.add(shieldMesh);

  return { group, shieldMesh, coreMesh, scannerCone, radarGroup, doorLeft, doorRight };
}
