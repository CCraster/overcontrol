import * as THREE from 'three';
import type { ProjectileVisualKind } from '../engine/combatFeedback';
import type { M1Projectile } from '../engine/m1Prototype';

/**
 * 纯表现层七武器差异化模块：
 * - 只维护静态合并弹体几何轮廓、弹道姿态动画、枪口闪焰参数与命中火花策略；
 * - 严禁回写 M1Projectile 物理状态，严禁消费战斗 RNG，确保 7 把武器战斗数值与 1-3 黄金基线 100% 冻结。
 */

interface GeometryPart {
  geometry: THREE.BufferGeometry;
  position?: readonly [number, number, number];
  rotation?: readonly [number, number, number];
  scale?: readonly [number, number, number];
}

/** 初始化阶段把同一弹头的多个子轮廓合并为单一 BufferGeometry，保证 11 个主弹道池与 18 个直接实例网格契约不变。 */
export function mergeProjectileParts(parts: readonly GeometryPart[]): THREE.BufferGeometry {
  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scl = new THREE.Vector3();
  const expanded: THREE.BufferGeometry[] = [];
  let totalVerts = 0;

  for (const part of parts) {
    const raw = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    pos.set(part.position?.[0] ?? 0, part.position?.[1] ?? 0, part.position?.[2] ?? 0);
    euler.set(part.rotation?.[0] ?? 0, part.rotation?.[1] ?? 0, part.rotation?.[2] ?? 0);
    quat.setFromEuler(euler);
    scl.set(part.scale?.[0] ?? 1, part.scale?.[1] ?? 1, part.scale?.[2] ?? 1);
    mat.compose(pos, quat, scl);
    raw.applyMatrix4(mat);
    const pAttr = raw.getAttribute('position');
    if (pAttr) {
      totalVerts += pAttr.count;
      expanded.push(raw);
    } else {
      raw.dispose();
    }
    part.geometry.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  let cursor = 0;
  for (const geo of expanded) {
    const pAttr = geo.getAttribute('position') as THREE.BufferAttribute;
    positions.set(pAttr.array as Float32Array, cursor);
    cursor += pAttr.count * 3;
    geo.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.computeVertexNormals();
  return merged;
}

/** 生成 7 把主武器各自独立的复合弹体轮廓（全部指向局部 +Z 飞行正方向，供 setFromUnitVectors 对齐速度向量）。 */
export function createWeaponProjectileGeometries(): {
  rivet: THREE.BufferGeometry;
  dualPulse: THREE.BufferGeometry;
  arcCoil: THREE.BufferGeometry;
  overloadGatling: THREE.BufferGeometry;
  microMissile: THREE.BufferGeometry;
  sonicCannon: THREE.BufferGeometry;
  breachShotgun: THREE.BufferGeometry;
} {
  // 1) 工业铆钉枪：短粗六棱钢钉杆 + 宽扁铆钉帽 + 锥形钻尖
  const rivet = mergeProjectileParts([
    { geometry: new THREE.CylinderGeometry(0.056, 0.068, 0.72, 6), rotation: [Math.PI / 2, 0, 0] },
    { geometry: new THREE.CylinderGeometry(0.118, 0.118, 0.13, 6), position: [0, 0, -0.34], rotation: [Math.PI / 2, 0, 0] },
    { geometry: new THREE.ConeGeometry(0.062, 0.24, 6), position: [0, 0, 0.44], rotation: [Math.PI / 2, 0, 0] },
  ]);

  // 2) 双持微冲：双束超细电青脉冲针 + 微错尾流，轮廓纤利迅捷
  const dualPulse = mergeProjectileParts([
    { geometry: new THREE.BoxGeometry(0.054, 0.054, 1.48), position: [-0.065, 0, 0.06] },
    { geometry: new THREE.BoxGeometry(0.048, 0.048, 1.32), position: [0.065, 0, -0.1] },
  ]);

  // 3) 高压电弧枪：八面体电核 + 交叉等离子环，飞行中翻滚跳动
  const arcCoil = mergeProjectileParts([
    { geometry: new THREE.OctahedronGeometry(0.155, 0) },
    { geometry: new THREE.TorusGeometry(0.22, 0.026, 5, 12), rotation: [Math.PI / 3, 0, 0] },
  ]);

  // 4) 过载加特林：分段炽金长曳光弹体 + 尾端高亮灼焰锥，形成连贯弹流
  const overloadGatling = mergeProjectileParts([
    { geometry: new THREE.BoxGeometry(0.088, 0.088, 1.45), position: [0, 0, 0.34] },
    { geometry: new THREE.BoxGeometry(0.052, 0.052, 0.88), position: [0, 0, -0.82] },
    { geometry: new THREE.ConeGeometry(0.075, 0.36, 5), position: [0, 0, 1.18], rotation: [Math.PI / 2, 0, 0] },
  ]);

  // 5) 追踪微导弹：尖头弹体 + 十字尾翼 + 尾喷环
  const microMissile = mergeProjectileParts([
    { geometry: new THREE.CylinderGeometry(0.068, 0.088, 1.02, 8), rotation: [Math.PI / 2, 0, 0] },
    { geometry: new THREE.ConeGeometry(0.072, 0.36, 8), position: [0, 0, 0.68], rotation: [Math.PI / 2, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.36, 0.032, 0.24), position: [0, 0, -0.38] },
    { geometry: new THREE.BoxGeometry(0.032, 0.36, 0.24), position: [0, 0, -0.38] },
  ]);

  // 6) 失真声波炮：双层宽幅品红共振波前（外主波弧 + 内次波峰），与阿驰单层电青新月刃彻底区分
  const sonicOuter = new THREE.TorusGeometry(1.56, 0.11, 6, 20, Math.PI * 0.9);
  sonicOuter.rotateX(Math.PI / 2);
  sonicOuter.rotateY(-Math.PI * 0.95);
  const sonicInner = new THREE.TorusGeometry(1.06, 0.072, 5, 16, Math.PI * 0.78);
  sonicInner.rotateX(Math.PI / 2);
  sonicInner.rotateY(-Math.PI * 0.89);
  const sonicCannon = mergeProjectileParts([
    { geometry: sonicOuter },
    { geometry: sonicInner, position: [0, 0.03, -0.26] },
  ]);

  // 7) 穿甲重霰弹：宽厚楔形穿甲独头弹头 + 侧翼钢片，极具冲击重量感
  const breachShotgun = mergeProjectileParts([
    { geometry: new THREE.ConeGeometry(0.132, 0.68, 5), position: [0, 0, 0.16], rotation: [Math.PI / 2, 0, 0] },
    { geometry: new THREE.BoxGeometry(0.24, 0.072, 0.38), position: [0, 0, -0.14] },
  ]);

  return {
    rivet,
    dualPulse,
    arcCoil,
    overloadGatling,
    microMissile,
    sonicCannon,
    breachShotgun,
  };
}

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const ROLL_Q = new THREE.Quaternion();
const PITCH_Q = new THREE.Quaternion();
const TMP_DIR = new THREE.Vector3();

/**
 * 纯表现弹道姿态计算：
 * - 弹头横纵坐标严格锚定物理 (p.x, p.y, p.z)，仅在尾部伸展、高度微弧与轴向旋转上做差异化；
 * - dual_pulse 的左右交替节奏由齐射事件计数 parity（0/1）驱动，避免 4 发齐射时被 p.id 奇偶抵消。
 */
export function computeProjectileVisualPose(
  p: M1Projectile,
  vk: ProjectileVisualKind,
  dualPulseParity: number,
  outPos: THREE.Vector3,
  outQuat: THREE.Quaternion,
  outScale: THREE.Vector3,
): void {
  outPos.set(p.x, p.y, p.z);
  TMP_DIR.set(p.vx, 0, p.vz);
  if (TMP_DIR.lengthSq() < 1e-6) TMP_DIR.set(0, 0, -1);
  else TMP_DIR.normalize();
  outQuat.setFromUnitVectors(Z_AXIS, TMP_DIR);

  switch (vk) {
    case 'rivet': {
      // 工业铆钉：硬直飞行 + 轻微轴向旋拧，实心短粗比例
      ROLL_Q.setFromAxisAngle(Z_AXIS, p.life * 9.5 + p.id * 1.13);
      outQuat.multiply(ROLL_Q);
      outScale.set(1.06, 1.06, 0.94);
      break;
    }
    case 'dual_pulse': {
      // 双持微冲：按齐射事件 parity 左右交替伸缩与微错尾流
      const shotSlot = (p.id + dualPulseParity) & 1;
      const sideSign = shotSlot === 0 ? -1 : 1;
      outPos.x += sideSign * 0.075;
      outPos.z += sideSign * 0.14;
      const stretch = shotSlot === 0 ? 1.18 : 0.92;
      outScale.set(0.96, 0.96, stretch);
      break;
    }
    case 'overload_gatling': {
      // 过载加特林：高频分段明暗闪烁 + 旋转尾焰拉长，连成炽金弹雨
      const wave = 0.5 + 0.5 * Math.sin(p.life * 54 + p.id * 2.1);
      ROLL_Q.setFromAxisAngle(Z_AXIS, p.life * 28 + p.id * 0.9);
      outQuat.multiply(ROLL_Q);
      outScale.set(0.95 + wave * 0.22, 0.95 + wave * 0.22, 0.96 + wave * 0.34);
      break;
    }
    case 'breach_shotgun': {
      // 穿甲重霰弹：按真实散射速度飞行，弹头高速翻滚并略微张开
      const spinDir = p.id % 2 === 0 ? 1 : -1;
      ROLL_Q.setFromAxisAngle(Z_AXIS, p.life * 19 * spinDir + p.id);
      outQuat.multiply(ROLL_Q);
      const flight = Math.min(1, Math.max(0, 1 - p.life / 0.55));
      outScale.set(1.05 + flight * 0.18, 1.0 + flight * 0.12, 1.04);
      break;
    }
    case 'micro_missile': {
      // 追踪微导弹：优先读取发射时写入的真实初始寿命（主武器/铁叔接力 0.92s、反制弹 1.30s），
      // 局部 +Z 朝前，绕 +X 负角抬头、正角俯冲，与抛物线导数方向严格一致。
      const maxLife =
        p.maxLife !== undefined && p.maxLife > 0 ? p.maxLife : p.source === 'auto' ? 1.3 : 0.92;
      const norm = Math.max(0, Math.min(1, 1 - p.life / maxLife));
      const arcLift = Math.sin(norm * Math.PI) * 0.44;
      const pitchSlope = Math.cos(norm * Math.PI) * 0.28;
      outPos.y += arcLift;
      PITCH_Q.setFromAxisAngle(X_AXIS, -pitchSlope);
      ROLL_Q.setFromAxisAngle(Z_AXIS, p.life * 11 + p.id * 0.7);
      outQuat.multiply(PITCH_Q).multiply(ROLL_Q);
      outScale.set(1.06, 1.06, 1.08);
      break;
    }
    case 'arc_coil': {
      // 高压电弧枪：高速翻滚电核 + 脉冲呼吸膨胀
      const pulse = 0.9 + Math.sin(p.life * 48 + p.id * 1.7) * 0.24;
      ROLL_Q.setFromAxisAngle(Z_AXIS, p.life * 24 + p.id);
      outQuat.multiply(ROLL_Q);
      outScale.set(pulse, pulse, pulse * 1.12);
      break;
    }
    case 'sonic_cannon': {
      // 失真声波炮：宽幅品红波前随飞行距离持续扩张，配合共振环形成强声压感
      const expand = 0.88 + (1 - Math.min(1, p.life / 0.82)) * 0.54;
      const ripple = 1 + Math.sin(p.life * 32) * 0.06;
      outScale.set(expand * ripple, 1.0, expand * 0.94);
      break;
    }
    case 'dash_bolt': {
      outScale.set(1.32, 1.22, 1.42);
      break;
    }
    case 'crescent_blade': {
      outScale.set(1.05, 1.0, 1.05);
      break;
    }
    default: {
      outScale.set(1, 1, 1);
      break;
    }
  }
}

/** 微导弹局部尾部喷口坐标（弹体长 1.02 沿 ±Z，尾翼在 -0.38，喷口末端位于 -0.52）。 */
export const MISSILE_LOCAL_TAIL_Z = -0.52;

/** 将微导弹局部尾部坐标经完整缩放与 3D 姿态旋转（含俯仰/滚转）变换为世界坐标，供尾焰严格贴合喷口。 */
export function computeMissileTailWorldPos(
  pos: THREE.Vector3,
  quat: THREE.Quaternion,
  scale: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  return out.set(0, 0, MISSILE_LOCAL_TAIL_Z).multiply(scale).applyQuaternion(quat).add(pos);
}

export interface WeaponMuzzleSpec {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  flashScale: number;
  flashLife: number;
  color: readonly [number, number, number];
  sparkCount: number;
  sparkSpread: number;
  puffCount: number;
  puffColor: string;
}

/** 计算七把主武器的专属枪口闪焰、火花喷射与烟团反馈（按齐射序号驱动左右枪口与加特林枪管旋转）。 */
export function getWeaponMuzzleSpec(
  vk: ProjectileVisualKind | undefined,
  volleySeq: number,
  isBurst = false,
): WeaponMuzzleSpec {
  switch (vk) {
    case 'dual_pulse': {
      const side = volleySeq % 2 === 0 ? -1 : 1;
      return {
        offsetX: side * 0.28,
        offsetY: 1.36,
        offsetZ: 0.94,
        flashScale: 0.56,
        flashLife: 0.048,
        color: [0.22, 2.52, 2.8],
        sparkCount: 2,
        sparkSpread: 0.72,
        puffCount: 0,
        puffColor: '#c8f8ff',
      };
    }
    case 'overload_gatling': {
      const angle = volleySeq * 1.15;
      return {
        offsetX: 0.16 + Math.cos(angle) * 0.11,
        offsetY: 1.34 + Math.sin(angle) * 0.08,
        offsetZ: 0.9,
        flashScale: 0.66 + (volleySeq % 2) * 0.14,
        flashLife: 0.046,
        color: [2.85, 1.92, 0.36],
        sparkCount: 2,
        sparkSpread: 0.85,
        puffCount: 0,
        puffColor: '#ffe0a8',
      };
    }
    case 'breach_shotgun':
    case 'mech_flak': {
      return {
        offsetX: 0.18,
        offsetY: 1.38,
        offsetZ: 0.88,
        flashScale: isBurst ? 1.24 : 0.98,
        flashLife: 0.078,
        color: [2.9, 0.88, 0.24],
        sparkCount: 4,
        sparkSpread: 1.25,
        puffCount: 1,
        puffColor: '#ffdcb8',
      };
    }
    case 'micro_missile': {
      const podSide = volleySeq % 2 === 0 ? -0.34 : 0.34;
      return {
        offsetX: podSide,
        offsetY: 1.54,
        offsetZ: 0.94,
        flashScale: 0.96,
        flashLife: 0.082,
        color: [2.75, 1.68, 0.42],
        sparkCount: 3,
        sparkSpread: 0.95,
        puffCount: 1,
        puffColor: '#f5ead6',
      };
    }
    case 'arc_coil': {
      return {
        offsetX: 0.14,
        offsetY: 1.36,
        offsetZ: 0.88,
        flashScale: 0.76,
        flashLife: 0.062,
        color: [0.78, 1.78, 2.95],
        sparkCount: 3,
        sparkSpread: 1.05,
        puffCount: 0,
        puffColor: '#d0e8ff',
      };
    }
    case 'sonic_cannon': {
      return {
        offsetX: 0,
        offsetY: 1.32,
        offsetZ: 0.82,
        flashScale: 1.18,
        flashLife: 0.085,
        color: [2.65, 0.36, 2.5],
        sparkCount: 3,
        sparkSpread: 1.18,
        puffCount: 0,
        puffColor: '#f8ccff',
      };
    }
    default: {
      // 工业铆钉枪（rivet）
      return {
        offsetX: 0.2,
        offsetY: 1.36,
        offsetZ: 0.94,
        flashScale: isBurst ? 1.05 : 0.54,
        flashLife: 0.052,
        color: [0.68, 2.02, 2.48],
        sparkCount: 2,
        sparkSpread: 0.65,
        puffCount: 0,
        puffColor: '#e4f4ff',
      };
    }
  }
}

/** 高频命中视觉限频间隔（毫秒）：仅抑制高频普攻过载噪声，绝不抑制暴击、破甲与反制命中。 */
export function getWeaponHitThrottleMs(vk: ProjectileVisualKind | undefined): number {
  switch (vk) {
    case 'overload_gatling':
      return 34;
    case 'dual_pulse':
      return 28;
    case 'rivet':
      return 22;
    default:
      return 0;
  }
}
