import * as THREE from 'three';
import { ACT_MAP, STAGE_MAP, type ActId, type StageId, type StageLightingPreset } from '../content/campaign';
import { CORRIDOR_TILE_LENGTH } from './v2PlayableAssets';

import { GeometryBatcher } from './v2Models';
import { addFreightContainer, createEnvironmentKit, IndustrialBatch, type EnvironmentKit } from './v2EnvironmentKit';

export interface ActBiomeCorridorRig {
  actId: ActId;
  stageId?: StageId;
  /** 降雨在全屏描边后单独绘制，避免短雨线被加粗。 */
  rain?: THREE.InstancedMesh;
  group: THREE.Group;
  update: (scrollDistance: number, time: number, liberationBlend: number, progress?: number) => void;
  dispose: () => void;
}

export interface StageFloorPalette {
  shadowTint: string;
  sunlitTint: string;
  centerLineCol: string;
  sideRailCol: string;
}

const STAGE_FLOOR_PALETTES: Record<StageId, StageFloorPalette> = {
  '1-1': { shadowTint: '#687e93', sunlitTint: '#a7b5bf', centerLineCol: '#f2b830', sideRailCol: '#334860' },
  '1-2': { shadowTint: '#354353', sunlitTint: '#736c61', centerLineCol: '#ff9d2e', sideRailCol: '#ffbf47' },
  '1-3': { shadowTint: '#27344b', sunlitTint: '#5b5855', centerLineCol: '#ffc733', sideRailCol: '#2eccff' },
  '2-1': { shadowTint: '#1b2f40', sunlitTint: '#3e596e', centerLineCol: '#69f0df', sideRailCol: '#38c8ff' },
  '2-2': { shadowTint: '#30475d', sunlitTint: '#526f83', centerLineCol: '#48e1ff', sideRailCol: '#f2a649' },
  '2-3': { shadowTint: '#293544', sunlitTint: '#506274', centerLineCol: '#f4b452', sideRailCol: '#48dfff' },
  '3-1': { shadowTint: '#32445f', sunlitTint: '#526a83', centerLineCol: '#9fd0e1', sideRailCol: '#8997a5' },
  '3-2': { shadowTint: '#2c3c53', sunlitTint: '#485e77', centerLineCol: '#ced8df', sideRailCol: '#8997a5' },
  '3-3': { shadowTint: '#25344b', sunlitTint: '#4e6278', centerLineCol: '#bda273', sideRailCol: '#8997a5' },
};

export function getStageFloorPalette(stageId: StageId): StageFloorPalette {
  return STAGE_FLOOR_PALETTES[stageId] ?? STAGE_FLOOR_PALETTES['1-3'];
}

/** 生成全 9 关截然不同的天空穹顶渐层与远景符号贴图 */
export function createActSkyTexture(
  actId: ActId,
  preset?: StageLightingPreset,
  stageId?: StageId,
): THREE.CanvasTexture {
  const palette = preset ?? ACT_MAP[actId].biome;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;

  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, palette.skyTop);
  grad.addColorStop(0.48, palette.skyMid);
  grad.addColorStop(1, palette.skyBot);
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);

  const effectiveStage = stageId ?? (actId === 'act1' ? '1-3' : actId === 'act2' ? '2-2' : '3-3');

  if (effectiveStage === '1-1') {
    // 1-1 清晨外环薄雾与远方审查灯塔冷光
    const mist = g.createRadialGradient(256, 225, 18, 256, 225, 250);
    mist.addColorStop(0, 'rgba(182, 232, 255, 0.45)');
    mist.addColorStop(0.55, 'rgba(116, 168, 210, 0.16)');
    mist.addColorStop(1, 'rgba(54, 83, 120, 0)');
    g.fillStyle = mist;
    g.fillRect(0, 0, 512, 512);
  } else if (effectiveStage === '1-2') {
    // 1-2 琥珀仓储黄昏与工业龙门吊远影
    const glow = g.createRadialGradient(256, 210, 14, 256, 210, 240);
    glow.addColorStop(0, 'rgba(255, 190, 92, 0.48)');
    glow.addColorStop(0.55, 'rgba(204, 114, 52, 0.22)');
    glow.addColorStop(1, 'rgba(73, 56, 74, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255, 214, 138, 0.16)';
    g.lineWidth = 2;
    for (let y = 130; y <= 240; y += 28) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(512, y);
      g.stroke();
    }
  } else if (actId === 'act1') {
    // 1-3 经典冷银钢蓝工业天窗柔光
    const sun = g.createRadialGradient(256, 200, 14, 256, 200, 220);
    sun.addColorStop(0, 'rgba(255, 236, 198, 0.42)');
    sun.addColorStop(0.6, 'rgba(195, 205, 215, 0.16)');
    sun.addColorStop(1, 'rgba(36, 52, 71, 0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, 512, 512);
  } else if (effectiveStage === '2-1') {
    // 2-1 阴云泄洪雾气与细密斜雨线
    const fogGlow = g.createRadialGradient(256, 230, 18, 256, 230, 250);
    fogGlow.addColorStop(0, 'rgba(126, 232, 216, 0.26)');
    fogGlow.addColorStop(0.6, 'rgba(68, 95, 120, 0.15)');
    fogGlow.addColorStop(1, 'rgba(24, 40, 57, 0)');
    g.fillStyle = fogGlow;
    g.fillRect(0, 0, 512, 512);
  } else if (effectiveStage === '2-2') {
    // 2-2 电青雷闪积雨云与锯齿闪电剪影
    const stormGlow = g.createRadialGradient(256, 195, 10, 256, 195, 235);
    stormGlow.addColorStop(0, 'rgba(92, 226, 255, 0.36)');
    stormGlow.addColorStop(0.55, 'rgba(23, 90, 163, 0.2)');
    stormGlow.addColorStop(1, 'rgba(8, 24, 51, 0)');
    g.fillStyle = stormGlow;
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(145, 240, 255, 0.32)';
    g.lineWidth = 2;
    for (const bx of [128, 372]) {
      g.beginPath();
      g.moveTo(bx, 34);
      g.lineTo(bx - 18, 96);
      g.lineTo(bx + 10, 134);
      g.lineTo(bx - 12, 205);
      g.stroke();
    }
  } else if (actId === 'act2') {
    // 2-3 紫红超频雷暴风暴眼与高压放电弧
    const stormEye = g.createRadialGradient(256, 185, 16, 256, 185, 245);
    stormEye.addColorStop(0, 'rgba(255, 108, 208, 0.38)');
    stormEye.addColorStop(0.45, 'rgba(116, 62, 168, 0.24)');
    stormEye.addColorStop(1, 'rgba(27, 17, 47, 0)');
    g.fillStyle = stormEye;
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255, 165, 232, 0.28)';
    g.lineWidth = 2;
    for (const r of [72, 134]) {
      g.beginPath();
      g.arc(256, 185, r, 0, Math.PI * 2);
      g.stroke();
    }
  } else {
    // 圣殿的日冕仪只在远景中出现一次，天空保留冷色散射光。
    const mist = g.createRadialGradient(256, 183, 8, 256, 183, 230);
    mist.addColorStop(0, 'rgba(236,245,255,0.38)');
    mist.addColorStop(1, 'rgba(172,198,220,0)');
    g.fillStyle = mist;
    g.fillRect(0, 0, 512, 512);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const length = CORRIDOR_TILE_LENGTH;
const sides = [-1, 1] as const;
const tau = 2 * Math.PI;
const cyan = new THREE.Color(0.17, 1.28, 1.55);

function checkpoint(b: IndustrialBatch, s: number) {
  // 窗面斜向来车方向，门牌与承重底座错开，岗亭之间可直接看见分拣线。
  const x = s * 5.97;
  const z = -7.4;
  b.box('concrete', [x, 0.85, z], [3, 2.7, 4.7]);
  b.box('frame', [x, 2.18, z], [3.18, 0.32, 4.84]);
  b.box('#dce4ec', [x, 3.52, z], [2.9, 2.46, 4.34]);
  b.box('frame', [x, 4.82, z], [3.24, 0.2, 4.86]);
  b.box('#dce4ec', [x, 5.03, z], [3.08, 0.25, 4.62]);
  b.box('frame', [x, 3.4, z + 2.19], [2.84, 1.56, 0.32], [-0.14, 0, 0]);
  for (const k of sides) {
    b.box('#4182a6', [x + k * 0.65, 3.4, z + 2.37], [1.19, 1.22, 0.09], [-0.14, 0, 0]);
    b.box('#a8dcf2', [x + k * 0.65, 3.89, z + 2.36], [1.15, 0.09, 0.06]);
  }
  b.box('gate', [x, 4.5, z + 2.31], [2.72, 0.6, 0.16]);
  b.box('frame', [s * 4.48, 3.43, z], [0.25, 1.62, 4.26]);
  b.box('#427697', [s * 4.32, 3.43, z + 0.8], [0.12, 1.31, 2.22], [0, 0, -s * 0.12]);
  for (let i = 0; i < 5; i++) b.box('#8997a5', [s * 4.3, 2.88 + i * 0.26, z - 1.2], [0.24, 0.13, 1.3], [0, 0, s * 0.32]);
  b.box('frame', [s * 4.3, 2.3, z + 2.34], [0.63, 0.48, 0.72], [0.18, -s * 0.32, 0]);
  b.box(cyan, [s * 4.15, 2.24, z + 2.72], [0.33, 0.11, 0.08], [0.18, -s * 0.32, 0]);

  const pivot = -17;
  b.box('concrete', [s * 4.99, 0.54, pivot], [1.67, 1.62, 2.6]);
  b.box('#f2b830', [s * 4.97, 1.72, pivot], [1.08, 1.13, 1.4]);
  b.cylinder('frame', [s * 4.46, 1.86, pivot], [0.9, 0.68, 0.9], [0, 0, Math.PI / 2]);
  const a = 0.52;
  for (const d of [2.02, -0.59]) {
    b.box(d > 0 ? 'safety' : 'frame', [s * 4.25, 1.86 + d * Math.sin(a), pivot + d * Math.cos(a)],
      d > 0 ? [0.36, 0.45, 4.2] : [0.58, 0.75, 1.06], [-a, 0, 0]);
  }
  b.cylinder('#f2b830', [s * 4.04, 1.86, pivot], [0.46, 0.16, 0.46], [0, 0, Math.PI / 2]);
  for (const y of [1.35, 5.95]) {
    b.box('frame', [s * 9, y, -length / 2], [2.6, 0.44, length]);
    for (let i = 0; i < 3; ++i) {
      const railZ = -4.4 - 8.8 * i;
      b.box('#788ba1', [s * 9.8, y + 2.3, railZ], [0.58, 4.6, 0.6]);
      b.box('#627f9c', [s * 9.8, y + 2.3, railZ - 2], [0.33, 6.1, 0.35], [-0.72, 0, 0]);
      b.box(i === 1 ? '#f2b830' : '#788ba1', [s * 9, y + 1.1, railZ + 1.3], [2, 1.8, 3.6]);
    }
  }
}

function freight(b: IndustrialBatch, s: number) {
  const paints = ['#387fbb', '#f1e8cc', '#efa92b'] as const;
  for (let i = 0; i < 3; i++) {
    const z = -4.4 - i * 8.8;
    const x = s * 6.68;
    for (let deck = 0; deck < 2; deck++) {
      const y = 3.45 * deck;
      b.box('#34465d', [x, y, z], [4.45, 0.34, 8.8]);
      b.box('#afc2ce', [s * 4.43, y, z], [0.13, 0.21, 8.8]);
      b.box('#f2b830', [s * 4.34, y, z + 3.5], [0.08, 0.24, 1.54]);
      b.box('#516d88', [s * 8.53, y + 1.7, z], [0.32, 6.55, 0.32], [0.99, 0, 0]);
      if (i === 1 && deck === 1) continue;
      addFreightContainer(b, [x, y + 1.54, z], [3.42, 2.74, 6.5], paints[(i + deck + (s > 0 ? 1 : 0)) % 3]);
    }
    b.box('#445e76', [s * 5.45, 3.76, z + 4.38], [0.42, 7.9, 0.4]);
  }
  b.box('#f2b830', [s * 4.68, 4.72, -13.2], [0.56, 9.45, 0.82]);
  b.box('#f2b830', [s * 2.5, 9.55, -13.2], [5, 0.72, 1.18]);
  b.box('#34465d', [s * 2.5, 9.12, -13.2], [5, 0.16, 1.21]);
  b.box('#788ba1', [s * 3.68, 8.22, -13.2], [0.34, 2.55, 0.44], [0, 0, -s * 0.8]);
}

function hoist(kit: EnvironmentKit) {
  const b = new IndustrialBatch(kit);
  b.box('#34465d', [0, 0, 0], [1.9, 0.64, 1.44]);
  for (const s of sides) {
    b.cylinder('#e7b037', [s * 0.56, 0.1, 0.76], [0.48, 0.14, 0.48], [Math.PI / 2, 0, 0]);
    b.box('#324055', [s * 0.56, -0.68, 0], [0.09, 0.96, 0.09]);
    b.box('#f4b131', [s * 0.68, -1.28, 0], [0.2, 0.52, 0.28], [0, 0, -s * 0.32]);
  }
  b.box('#f4b131', [0, -1.08, 0], [1.82, 0.36, 0.62]);
  for (let i = -2; i <= 2; i++) b.box('#263946', [i * 0.38, -1.08, 0.33], [0.16, 0.4, 0.04], [0, 0, -0.45]);
  const trolley = b.finish(0.036);
  trolley.name = 'Hoist';
  trolley.position.set(0, 9.36, -13.2);
  return trolley;
}

// 两岸相差半块瓦片，手机中景持续保留一座完整轮缘。
function turbineZ(side: number) {
  return -6.39 - (side === 1 ? 0 : length / 2);
}

function dam(b: IndustrialBatch, s: number, stage: StageId) {
  // 2-2 已挂 6 座旋转散热涡轮，静态钢梁并入顶点色 paint 合批，为旋转轮组留出绘制预算。
  const steelPaint = stage === '2-2' ? '#788ba1' : 'steel';
  // 连续检修道低于轮缘，桁架在轮后。每个扇轮的内缘都在跑道外。
  b.box(steelPaint, [s * 5.46, -0.15, -length / 2], [2.2, 0.42, length]);
  b.box('frame', [s * 6.4, 0.89, -length / 2], [0.14, 0.14, length]);
  for (let i = 0; i < 6; ++i) {
    const z = -2.2 - 4.4 * i;
    b.box('frame', [s * 6.4, 0.42, z], [0.14, 0.94, 0.14]);
    b.box(steelPaint, [s * 9.48, 2.92, z], [0.56, 8.4, 0.48], [i % 2 ? 0.56 : -0.56, 0, 0]);
    b.box('#8997a5', [s * 9.48, 6.42, z], [0.62, 0.42, 4.4]);
  }
  if (stage === '2-1') {
    // 闸臂和支座退到水幕后，检修栏杆的最高点低于第一级水雾。
    for (const z of [-0.55, -13.75]) {
      b.box('#9fb3c6', [s * 7.9, 3.65, z], [1.8, 8.3, 1.1]);
      b.box('steel', [s * 7.32, 7.57, z - 6.6], [2.12, 0.93, 13.2]);
      b.cylinder('#a0beca', [s * 6.82, 4.1, z], [0.34, 6.32, 0.34]);
      b.cylinder('#b47744', [s * 6.82, 5.63, z], [0.64, 3.44, 0.64]);
      b.cylinder('#ebb64e', [s * 6.81, 2.21, z], [0.95, 0.54, 0.95], [0, 0, Math.PI / 2]);
      b.box('#34465d', [s * 6.32, 1.02, z - 6.6], [0.48, 0.28, 12.2]);
      for (let i = 0; i < 18; i++)
        b.box('#8398a7', [s * 5.39, 0.09, z - i * 0.73], [1.74, 0.08, 0.19]);
    }
  } else if (stage === '2-2') {
    const station = turbineZ(s);
    for (const z of (s === 1 ? [-12, -15.5, -19] : [-5, -8.5, -12])) {
      b.box('frame', [s * 9.02, 2.95, z], [1.32, 5.7, 3.12]);
      b.box('#d58a56', [s * 8.29, 3.29, z], [0.32, 4.32, 2.85]);
      for (let i = 0; i < 5; ++i)
        b.box(cyan, [s * 8.08, 1.83 + i * 0.73, z], [0.11, 0.09, 2.41]);
    }
    b.box(steelPaint, [s * 8.52, 2.24, station - 2.48], [1.18, 5.75, 1.18]);
    b.cylinder('frame', [s * 7.71, 4.9, station - 1.31], [2.1, 2.74, 2.1], [Math.PI / 2, 0, s * 0.611]);
  } else {
    for (const z of [-6.5, -19.7]) {
      b.box('#475e70', [s * 7.1, 4.95, z - 3.63], [0.72, 10.1, 0.81]);
      b.box('#889eac', [s * 3.65, 9.84, z - 3.63], [7.3, 0.63, 1.06]);
      b.box('#a3b1ba', [s * 5.87, 8.48, z - 3.63], [0.34, 3.65, 0.35], [0, 0, s * 0.78]);
      b.box('#394858', [s * 6.92, 1.7, z], [3.02, 3.54, 5.7]);
      for (let j = -5; j <= 5; j++)
        b.box('#78939d', [s * 5.27, 1.84, z + j * 0.47], [0.72, 2.95, 0.21]);
      for (const k of sides) {
        const pz = z + k * 1.42;
        b.cylinder('#34465d', [s * 6.05, 5.39, pz], [0.63, 4.11, 0.63]);
        for (let i = 0; i < 8; i++)
          b.cylinder('#e4eee8', [s * 6.05, 3.87 + i * 0.44, pz], [1.42, 0.22, 1.42]);
        b.cylinder('#d48550', [s * 6.05, 7.39, pz], [1.11, 0.57, 1.11]);
      }
      b.box(cyan, [s * 5.23, 3.21, z], [0.12, 0.17, 5.67]);
    }
    for (const y of [7.41, 8.18]) {
      b.box('#c97a49', [s * 6.05, y, -length / 2], [0.72, 0.53, length]);
      b.box('#52958b', [s * 5.66, y + 0.15, -length / 2], [0.1, 0.13, length]);
    }
  }
}

function turbine(kit: EnvironmentKit) {
  const rotor = new IndustrialBatch(kit);
  rotor.part('#b7663d', new THREE.TorusGeometry(2.54, 0.23, 8, 40), [0, 0, 0]);
  rotor.part('#ffb270', new THREE.TorusGeometry(2.49, 0.055, 5, 40), [0, 0, 0.22]);
  for (let i = 0; i < 8; i++) {
    const a = tau * i / 8;
    const blade = new THREE.Shape();
    blade.moveTo(0.39, -0.18);
    blade.lineTo(1.8, -0.52);
    blade.lineTo(2.39, -0.38);
    blade.lineTo(2.34, 0.57);
    blade.lineTo(1.24, 0.17);
    blade.lineTo(0.44, 0.16);
    blade.closePath();
    const vane = new THREE.ExtrudeGeometry(blade, { depth: 0.13, bevelEnabled: false });
    vane.rotateX(0.48);
    rotor.part(i % 2 ? '#d68a53' : '#bd7047', vane, [0, 0, -0.09], [0, 0, a]);
    rotor.cylinder('#425665', [2.52 * Math.cos(a), 2.52 * Math.sin(a), 0.23], [0.17, 0.09, 0.17], [Math.PI / 2, 0, 0]);
  }
  rotor.cylinder('#365267', [0, 0, 0.16], [1.59, 0.78, 1.59], [Math.PI / 2, 0, 0]);
  rotor.cylinder(cyan, [0, 0, 0.57], [1.11, 0.2, 1.11], [Math.PI / 2, 0, 0]);
  rotor.cylinder('#b9eff8', [0, 0, 0.69], [0.59, 0.1, 0.59], [Math.PI / 2, 0, 0]);
  const group = rotor.finish(0.055);
  group.name = 'Turbine';
  return group;
}

function sanctuary(b: IndustrialBatch, s: number, stage: StageId) {
  b.box('frame', [s * 5.28, -0.22, -length / 2], [1.85, 0.74, length]);
  b.box('#8997a5', [s * 4.53, 0.22, -length / 2], [0.33, 0.29, length]);
  if (stage === '3-1') {
    const wedge = new THREE.Shape();
    wedge.moveTo(0, 0);
    wedge.lineTo(2.2, 0);
    wedge.lineTo(2.2, 9.6);
    wedge.lineTo(-0.31, 9.6);
    wedge.lineTo(-0.31, 7.3);
    wedge.lineTo(0.36, 6.1);
    wedge.lineTo(0.36, 1.2);
    wedge.closePath();
    for (let i = 0; i < 3; i++) {
      const z = -4.4 - i * 8.8;
      b.part('ceramic', new THREE.ExtrudeGeometry(wedge, { depth: 1.62, bevelEnabled: false }),
        [s * 4.47, 0, z + 3.58 - (s < 0 ? -1.62 : 0)], [0, s < 0 ? Math.PI : 0, 0]);
      b.box('#34465d', [s * 4.82, 3.72, z + 4.39], [0.09, 3.92, 0.31]);
      b.box('#e4e8e7', [s * 3.42, 9.52, z], [3.5, 0.42, 8.8]);
      b.box(new THREE.Color(1.45, 1.62, 1.84), [s * 0.86, 9.64, z], [1.61, 0.2, 8.76]);
      for (const k of [-1, 0, 1]) {
        const pz = z + k * 2.28;
        for (const facet of sides) {
          b.box(facet === s ? '#e4e8e7' : '#97b5cd', [s * 5.97, 3.98, pz + facet * 0.56],
            [0.26, 5.92, 1.25], [0, -s * facet * 0.46, 0]);
        }
        for (const y of [1.2, 6.68]) {
          b.box('#34465d', [s * 5.79, y, pz], [0.98, 0.41, 2.19]);
          b.box('#788ba1', [s * 5.31, y, pz], [0.24, 0.68, 0.59]);
        }
      }
    }
    return;
  }
  if (stage === '3-2') {
    // 外墙冷钛板向内微倾，镜面高光与黑色装配缝分隔阶梯席位。
    for (let i = 0; i < 6; i++) {
      const z = -2.2 - i * 4.4;
      b.box('#182437', [s * 9.04, 6.6, z], [0.58, 10.8, 4.4]);
      b.box(i % 2 ? '#ccd5dd' : '#9eb5ca', [s * 8.59, 6.6, z], [0.32, 10.5, 4.19], [0, s * 0.07, 0]);
      b.box('#e4e8e7', [s * 8.23, 7.05, z], [0.09, 8.61, 0.44], [0.27, 0, 0]);
    }
    for (let tier = 0; tier < 3; ++tier) {
      const x = s * (5.19 + tier * 1.27);
      const y = 0.84 + tier * 1.62;
      b.box('#788ba1', [x, y - 0.84, -length / 2], [2, 1.94, length]);
      for (let i = 0; i < 4; i++) {
        const z = -3.3 - 6.6 * i;
        b.box('ceramic', [x, y, z], [1.44, 1.32, 6.42]);
        b.box('#e4e8e7', [x, y + 0.77, z], [1.53, 0.2, 6.55]);
        b.box('frame', [x - s * 0.75, y + 0.1, z], [0.12, 0.48, 2.95]);
        b.box('#d83e50', [x - s * 0.84, y + 0.1, z], [0.08, 0.24, 0.51]);
        b.box('#8997a5', [x, y + 1.43, z], [0.86, 1.25, 1.7]);
      }
    }
    return;
  }

  // 显露支座、传动锁和分段外甲，拱肩以上保留中轴视线。
  for (const z of [-5.4, -18.6]) {
    b.box('frame', [s * 6.29, 1.79, z], [3.18, 3.7, 3.6]);
    b.box('#788ba1', [s * 6.3, 2.48, z], [3.44, 0.65, 3.91]);
    b.box('ceramic', [s * 6.5, 1.18, z + 1.8], [2.81, 1.92, 0.61]);
    b.cylinder('#8997a5', [s * 4.64, 1.58, z], [2.17, 0.47, 2.17], [0, 0, Math.PI / 2]);
    b.cylinder('frame', [s * 4.38, 1.58, z], [1.54, 0.13, 1.54], [0, 0, Math.PI / 2]);
    b.box('#bda273', [s * 4.24, 1.58, z], [0.22, 0.41, 1.31]);
    b.box('#d83e50', [s * 4.09, 1.58, z], [0.1, 0.28, 0.28]);
    b.box('frame', [s * 7.12, 6.17, z], [2.46, 7.42, 2.9], [0, 0, -s * 0.3]);
    for (let k = 0; k < 3; ++k) {
      const x = s * (5.82 + k * 0.73);
      const y = 4.04 + k * 2.34;
      b.box('ceramic', [x, y, z], [2.32, 2.31, 3.54], [0, 0, -s * 0.3]);
      b.box('#e4e8e7', [x, y, z + 1.88], [1.91, 2.25, 0.28], [0, 0, -s * 0.3]);
      b.box('#8997a5', [x, y + 1.12, z], [2.38, 0.13, 3.68], [0, 0, -s * 0.3]);
    }
    b.box('ceramic', [s * 10.8, 5.6, z], [2.56, 14.8, 4.78]);
    b.box('#bda273', [s * 6.22, 3.01, z], [3.29, 0.18, 3.78]);
  }
  b.box('frame', [s * 5.72, 10.99, -5.4], [6.26, 1.84, 2.17], [0, 0, -s * 0.65]);
  b.box('ceramic', [s * 5.72, 11.2, -5.4], [6.17, 1.5, 2.45], [0, 0, -s * 0.65]);
  b.box('ceramic', [s * 1.78, 12.93, -5.4], [3.56, 1.44, 2.45]);
}

/** 两半日冕共用几何，随推进露出中轴，解放时完全分开。 */
function coronagraph(kit: EnvironmentKit) {
  const half = new IndustrialBatch(kit);
  for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) * Math.PI / 12 - Math.PI / 2;
    const x = Math.cos(a), y = Math.sin(a);
    half.box('#34465d', [x * 5.8, y * 5.8, 0], [2.8, 1.56, 0.88], [0, 0, a]);
    half.box('#ccd5dd', [x * 6.25, y * 6.25, 0.58], [2.29, 1.43, 0.81], [0, 0, a]);
    half.box('#bda273', [x * 5, y * 5, 0.71], [1.42, 0.35, 0.43], [0, 0, a]);
    half.box('#8997a5', [x * 3.19, y * 3.19, -0.09], [3.21, 0.74, 0.57], [0, 0, a + 0.28]);
  }
  for (const r of [2.08, 4.77, 7.56])
    half.part('#bda273', new THREE.TorusGeometry(r, 0.16, 6, 32, Math.PI), [0, 0, 0.93], [0, 0, -Math.PI / 2]);
  const right = half.finish(0.08);
  const left = right.clone();
  left.rotation.z = Math.PI;
  const group = new THREE.Group();
  group.name = 'Coronagraph';
  group.scale.setScalar(0.55);
  group.add(right, left);
  return { group, left, right };
}

function distantMachine(kit: EnvironmentKit, stage: StageId) {
  const frame = new IndustrialBatch(kit);
  const group = new THREE.Group();
  // 远景机构只构造一次。支架与亮色零件以顶点色合批，保留瓦片的绘制预算。
  if (stage === '1-1' || stage === '1-2') {
    const freight = stage === '1-2';
    group.name = freight ? 'FreightLift' : 'CheckpointScanner';
    for (const s of sides) {
      frame.box('#263d55', [s * 4.8, 0, 0], [1.28, 14, 1.6]);
      for (let j = -3; j <= 3; j++)
        frame.box('#ffcc41', [s * 4.8, j * 1.52, 0.86], [1.15, 0.48, 0.16], [0, 0, s * 0.42]);
      if (freight) addFreightContainer(frame, [s * 2.14, 0.5, 0], [3.8, 3.1, 2.1], '#ee9623');
    }
    frame.box('#738799', [0, 3.9, 0], [10, 1.1, 1.4]);
    if (!freight) {
      frame.part('#34465d', new THREE.TorusGeometry(2.32, .62, 8, 32), [0, 0, 0]);
      frame.box(cyan, [0, 0, .74], [7.9, .29, .36]);
    }
  } else if (stage === '2-1' || stage === '2-2') {
    group.name = stage === '2-1' ? 'SpillwayValve' : 'Generator';
    frame.part('#496275', new THREE.TorusGeometry(4.3, .62, 8, 36), [0,0,0]);
    for (let j = 0; j < 10; j++) {
      const a = j * tau / 10;
      frame.box(j % 2 ? '#d18249' : '#efbd68', [Math.cos(a) * 2.4, Math.sin(a) * 2.4, 0],
        [3.65, stage === '2-1' ? .32 : 1.04, .63], [.44, 0, a + .18]);
    }
    frame.cylinder(cyan, [0,0,0], [2.3, 1.4, 2.3], [Math.PI / 2, 0, 0]);
  } else if (stage === '2-3') {
    group.name = 'AccumulatorTowers';
    for (const s of sides) {
      frame.cylinder('#34465d', [s * 4, 0, 0], [3.2, 15, 3.2]);
      for (let j = 0; j < 7; j++) {
        frame.cylinder('#d78954', [s * 4, j * 1.42 - 3, 0], [4.2, 0.63, 4.2]);
        frame.cylinder(cyan, [s * 4, j * 1.42 - 2.6, 0], [3.8, 0.15, 3.8]);
      }
    }
  } else if (stage === '3-2') {
    group.name = 'SplitMonument';
    for (const s of sides) {
      frame.box('#25394d', [s * 2.01, 0, 0], [3.87, 15, 1.8]);
      frame.box('#dce6ed', [s * 2.03, 0, 1], [3.61, 14.83, 0.28], [0, s * 0.06, 0]);
      frame.box('#8ca2b9', [s * 3.38, 0, 1.14], [0.52, 14.6, 0.2]);
      frame.box('#ffffff', [s * 1.88, 1.33, 1.21], [0.16, 8.9, 0.09], [0, 0, s * 0.28]);
    }
    frame.box(new THREE.Color(2, 0.02, 0.05), [0, 0, 1.35], [0.17, 14.72, 0.17]);
  } else {
    group.name = 'Iris';
    for (const r of [3.6, 4.44]) frame.part('#34465d', new THREE.TorusGeometry(r, 0.19, 6, 48), [0, 0, 0]);
    for (let i = 0; i < 12; i++) {
      const a = tau * i / 12;
      frame.box('#e4e8e7', [4.07 * Math.cos(a), 4.07 * Math.sin(a), 0], [0.78, 1.92, 0.7], [0, 0, a]);
    }
    // 叶片绕各自的铰点转动，共用一个实例网格。
    const blades = new THREE.InstancedMesh(new THREE.BoxGeometry(3.55, 1.49, 0.18), kit.materials.steel, 12);
    blades.name = 'IrisBlades';
    blades.frustumCulled = false;
    group.add(blades);
  }
  group.add(frame.finish(0.06));
  const rotor = new THREE.Object3D();
  const blades = group.getObjectByName('IrisBlades');
  return {
    group,
    update(time: number) {
      if (!(blades instanceof THREE.InstancedMesh)) return;
      for (let i = 0; i < blades.count; i++) {
        const a = tau * i / blades.count;
        rotor.position.set(3.49 * Math.cos(a), 3.49 * Math.sin(a), -0.7);
        rotor.rotation.set(0.16, 0, a + 0.78 + 0.39 * Math.sin(time * 0.79));
        rotor.translateX(-1.64);
        rotor.updateMatrix();
        blades.setMatrixAt(i, rotor.matrix);
      }
      blades.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      if (blades instanceof THREE.InstancedMesh) {
        blades.geometry.dispose();
        blades.dispose();
      }
    },
  };
}

function weather(stage: StageId, root: THREE.Group, tile: THREE.Group) {
  const rainMat = new THREE.MeshBasicMaterial({
    color: '#c1e0f1', transparent: true, depthWrite: false, depthTest: false, toneMapped: false,
  });
  const rain = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.022, 0.44), rainMat, 144);
  rain.frustumCulled = false;
  rain.layers.set(2);
  root.add(rain);
  const dummy = new THREE.Object3D();
  dummy.rotation.z = -0.14;
  const falls = stage === '2-1' ? new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float lane = floor(vUv.x * 79.);
        float speed = .46 + .22 * fract(lane * .618);
        float spray = fract(vUv.y + uTime * speed + sin(lane * 41.));
        float mist = 1. - smoothstep(.04,.35, vUv.y + .056*sin(47.*vUv.x+uTime*3.));
        float foam = smoothstep(.79, .95, spray) + mist + .23*sin(spray*10. + lane);
        gl_FragColor = vec4(mix(vec3(.07,.29,.4),vec3(.55,.84,.91),min(foam,.96)),1.);
      }`,
  }) : null;
  let water: THREE.BufferGeometry | null = null;
  if (falls) {
    const batch = new GeometryBatcher<'water'>();
    const sheet = new THREE.PlaneGeometry(12.1, 3.19);
    for (const s of sides) for (const z of [-7.15, -20.35]) {
      for (let k = 0; k < 2; ++k) {
        batch.add(sheet, 'water', [s * (5.74 + k * 0.46), 2.52 + k * 3.04, z],
          [0, -s * Math.PI / 2, 0]);
      }
    }
    sheet.dispose();
    water = batch.buildMergedGeometry('water')!;
    const cascade = new THREE.Mesh(water, falls);
    cascade.name = 'Spillway';
    tile.add(cascade);
  }
  return {
    mesh: rain,
    update(t: number, lib: number) {
      if (falls) falls.uniforms.uTime.value = t;
      rainMat.opacity = 0.105 * (1 - lib);
      rain.visible = rainMat.opacity > 0.01;
      for (let i = 0; i < rain.count; i++) {
        const y = 12 - ((i * 17.3 + t * (10 + i % 6)) % 12);
        dummy.position.set((i * 23.179) % 15 - 7.5 + y * 0.14, y, 4 - (i * 7.93) % 39);
        dummy.updateMatrix();
        rain.setMatrixAt(i, dummy.matrix);
      }
      rain.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      rain.dispose();
      rain.geometry.dispose();
      rainMat.dispose();
      water?.dispose();
      falls?.dispose();
    },
  };
}

// 三段各占相近的视觉变化量，分界两侧速度平滑，避免跨过检查站时远景跳变。
export function corridorPressure(progress: number) {
  return .28 * THREE.MathUtils.smoothstep(progress, 0, .35) +
    .34 * THREE.MathUtils.smoothstep(progress, .35, .72) +
    .38 * THREE.MathUtils.smoothstep(progress, .72, 1);
}

export function createStageCorridorRig(stageId: StageId): ActBiomeCorridorRig {
  const actId = STAGE_MAP[stageId].actId;
  const group = new THREE.Group();
  const kit = createEnvironmentKit();
  const b = new IndustrialBatch(kit);
  for (const s of sides) {
    b.box('frame', [s * 4.32, 0.07, -length / 2], [0.29, 0.34, length]);
    if (stageId === '1-1') checkpoint(b, s);
    else if (actId === 'act1') freight(b, s);
    else if (actId === 'act2') dam(b, s, stageId);
    else sanctuary(b, s, stageId);
  }
  const prototype = b.finish(0.047);
  prototype.name = 'CorridorTile';
  if (stageId === '1-2') prototype.add(hoist(kit));
  if (stageId === '2-2') {
    const wheel = turbine(kit);
    for (const s of sides) {
      const rotor = s === 1 ? wheel : wheel.clone();
      rotor.position.set(s * 6.79, 4.9, turbineZ(s));
      rotor.scale.setScalar(0.88);
      rotor.rotation.order = 'YXZ';
      rotor.rotation.y = -s * THREE.MathUtils.degToRad(35);
      prototype.add(rotor);
    }
  }
  const rain = actId === 'act2' ? weather(stageId, group, prototype) : null;
  const tiles = [prototype, prototype.clone(), prototype.clone()];
  group.add(...tiles);
  const wheels = tiles.flatMap(tile => tile.children.filter(child => child.name === 'Turbine'));
  const cranes = group.getObjectsByProperty('name', 'Hoist');
  const machine = stageId === '3-3' ? null : distantMachine(kit, stageId);
  const cold = kit.materials.paint.emissive.clone();
  const warm = new THREE.Color('#54321b');
  const hot = new THREE.Color(actId === 'act3' ? '#753810' : '#681c17');
  let previousTime = 0;
  let rotation = 0;
  if (machine) prototype.add(machine.group);
  const landmark = stageId === '3-3' ? coronagraph(kit) : null;
  if (landmark) prototype.add(landmark.group);
  return {
    stageId, actId, group, rain: rain?.mesh,
    update(scroll, time, liberation, progress = 0) {
      const pressure = corridorPressure(progress);
      const heat = pressure * (1 - liberation);
      kit.materials.paint.emissive.copy(cold).lerp(warm, Math.min(1, heat * 1.6))
        .lerp(hot, THREE.MathUtils.smoothstep(heat, .62, 1));
      rotation += (time - previousTime) * (1 + heat * 1.75);
      previousTime = time;
      const offset = THREE.MathUtils.euclideanModulo(scroll, length);
      tiles.forEach((tile, i) => { tile.position.z = 5.6 + offset - i * length; });
      wheels.forEach(wheel => { wheel.rotation.z = Math.sign(wheel.position.x) * rotation * 1.35; });
      cranes.forEach(crane => {
        const worldZ = (crane.parent?.position.z ?? 0) + crane.position.z;
        crane.visible = worldZ <= 5.5;
        crane.position.x = 2.58 * Math.sin(rotation * 0.92);
        crane.scale.y = 1 + pressure * 0.62;
      });
      if (machine) {
        const target = machine.group;
        target.position.set(0, 5.25, -49 + pressure * 17 - prototype.position.z);
        target.scale.setScalar(.88 + pressure * .32);
        if (stageId === '1-1') target.rotation.z = .21 * Math.sin(rotation * 1.12);
        if (stageId === '1-2') target.position.y += pressure * 2.4 + .44 * Math.sin(rotation);
        if (stageId === '2-1' || stageId === '2-2') target.rotation.z = rotation * (stageId === '2-1' ? .26 : -.55);
        if (stageId === '2-3') target.scale.y += pressure * .32;
        if (stageId === '3-2') target.rotation.y = .38 * Math.sin(rotation * .34);
        machine.update(rotation);
      }
      if (landmark) {
        // 抵消父瓦片的循环位移，地标只随关卡进度靠近。
        landmark.group.position.set(0, 6.18, -41 + 10 * pressure - prototype.position.z);
        landmark.right.position.x = 1.35 * pressure + 5.2 * liberation;
        landmark.left.position.x = -landmark.right.position.x;
        landmark.group.scale.setScalar(.55 + .12 * pressure);
        landmark.group.rotation.z = pressure * 0.32 + liberation * 0.45;
      }
      rain?.update(time, liberation);
    },
    dispose() {
      machine?.dispose();
      rain?.dispose();
      kit.dispose();
      group.clear();
    },
  };
}

export function createDamCorridorRig(stageId: StageId = '2-2') {
  return createStageCorridorRig(stageId === '2-1' || stageId === '2-3' ? stageId : '2-2');
}

export function createSanctuaryCorridorRig(stageId: StageId = '3-3') {
  return createStageCorridorRig(stageId === '3-1' || stageId === '3-2' ? stageId : '3-3');
}
