import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  createBaySignTexture,
  createBossArmorMaps,
  createBrutalistConcreteMaps,
  createEngineerFabricMaps,
  createEngineerHazardTexture,
  createHazardChevronTexture,
  createObsidianMetalMaps,
  createPorcelainArmorMaps,
} from './v2Textures';

export type V2MaterialKey =
  | 'concrete'
  | 'concreteDark'
  | 'obsidian'
  | 'undersuit'
  | 'engineerJacket'
  | 'engineerSafety'
  | 'engineerHazard'
  | 'copper'
  | 'porcelain'
  | 'bossArmor'
  | 'gunmetal'
  | 'chrome'
  | 'aiHazard'
  | 'baySign'
  | 'glowCyan'
  | 'glowOrange'
  | 'glowRed'
  | 'glowGold'
  | 'glowWhite'
  | 'glowWeld'
  | 'shardRed'
  | 'shardWhite';

export interface V2Materials {
  concrete: THREE.Material;
  concreteDark: THREE.Material;
  obsidian: THREE.Material;
  undersuit: THREE.Material;
  engineerJacket: THREE.Material;
  engineerSafety: THREE.Material;
  engineerHazard: THREE.Material;
  copper: THREE.Material;
  porcelain: THREE.Material;
  bossArmor: THREE.Material;
  gunmetal: THREE.Material;
  chrome: THREE.Material;
  aiHazard: THREE.Material;
  baySign: THREE.Material;
  glowCyan: THREE.MeshBasicMaterial;
  glowOrange: THREE.MeshBasicMaterial;
  glowRed: THREE.MeshBasicMaterial;
  glowGold: THREE.MeshBasicMaterial;
  glowWhite: THREE.MeshBasicMaterial;
  glowWeld: THREE.MeshBasicMaterial;
  shardRed: THREE.Material;
  shardWhite: THREE.Material;
  contactShadow: THREE.MeshBasicMaterial;
  comicInk: THREE.MeshBasicMaterial;
  dispose: () => void;
}

/** Three Toon 只读取红通道。暗面的色相由底色、环境光和自发光共同决定。 */
export function createToonGradientMap(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([82, 218, 255]), 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createV2Materials(): V2Materials {
  const concMaps = createBrutalistConcreteMaps(0.15, 0.15);
  const obsMaps = createObsidianMetalMaps(0.55, 0.55);
  const fabMaps = createEngineerFabricMaps();
  const porcMaps = createPorcelainArmorMaps();
  const bossArmorMaps = createBossArmorMaps();
  const engHazTex = createEngineerHazardTexture();
  const aiHazTex = createHazardChevronTexture();
  const baySignTex = createBaySignTexture();
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d');
  if (sCtx) {
    // 《打啪叽》干脆深墨蓝赛璐璐投影椭圆（硬朗轮廓收边，稳稳将磁浮滑板/敌军/炮台压实到哑光街面上！）
    const sg = sCtx.createRadialGradient(64, 64, 16, 64, 64, 56);
    sg.addColorStop(0.0, 'rgba(7, 11, 20, 0.88)');
    sg.addColorStop(0.68, 'rgba(9, 14, 26, 0.78)');
    sg.addColorStop(0.84, 'rgba(9, 14, 26, 0.25)');
    sg.addColorStop(1.0, 'rgba(9, 14, 26, 0)');
    sCtx.fillStyle = sg;
    sCtx.beginPath();
    sCtx.ellipse(64, 64, 54, 42, 0, 0, Math.PI * 2);
    sCtx.fill();
  }
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  shadowTex.colorSpace = THREE.SRGBColorSpace;
  const toonRamp = createToonGradientMap();

  // 全场景统一赛璐璐漫画着色材质：高对比明暗色块 + 粗黑建筑墨线（免昂贵法线卷积烘焙，大幅提升首屏速度）
  const concrete = new THREE.MeshToonMaterial({
    color: '#aebcc9',
    map: concMaps.map,
    gradientMap: toonRamp,
  });

  const concreteDark = new THREE.MeshToonMaterial({
    color: '#2b384d',
    map: concMaps.map,
    gradientMap: toonRamp,
  });

  const obsidian = new THREE.MeshToonMaterial({
    color: '#1e2a3b',
    map: obsMaps.map,
    gradientMap: toonRamp,
  });

  const undersuit = new THREE.MeshToonMaterial({
    color: '#182130',
    gradientMap: toonRamp,
  });

  const engineerJacket = new THREE.MeshToonMaterial({
    color: '#224870',
    map: fabMaps.map,
    gradientMap: toonRamp,
  });

  // 高对比工业漫改安全琥珀黄
  const engineerSafety = new THREE.MeshToonMaterial({
    color: '#eca228',
    gradientMap: toonRamp,
  });

  const engineerHazard = new THREE.MeshToonMaterial({
    map: engHazTex,
    gradientMap: toonRamp,
  });

  const copper = new THREE.MeshToonMaterial({
    color: '#e68438',
    gradientMap: toonRamp,
  });

  const porcelain = new THREE.MeshToonMaterial({
    color: '#e4ecf5',
    map: porcMaps.map,
    gradientMap: toonRamp,
  });

  const bossArmor = new THREE.MeshToonMaterial({
    color: '#edf3fa',
    map: bossArmorMaps.map,
    emissive: new THREE.Color('#ff223c'),
    emissiveMap: bossArmorMaps.emissiveMap,
    emissiveIntensity: 1.4,
    gradientMap: toonRamp,
  });

  const gunmetal = new THREE.MeshToonMaterial({
    color: '#3a495e',
    gradientMap: toonRamp,
  });

  const chrome = new THREE.MeshToonMaterial({
    color: '#cad9e8',
    gradientMap: toonRamp,
  });

  const aiHazard = new THREE.MeshToonMaterial({
    map: aiHazTex,
    gradientMap: toonRamp,
  });

  const baySign = new THREE.MeshToonMaterial({
    map: baySignTex,
    emissive: '#453118',
    emissiveMap: baySignTex,
    emissiveIntensity: 0.6,
    gradientMap: toonRamp,
  });

  const glowCyan = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.24, 1.48, 2.05), toneMapped: false });
  const glowOrange = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.05, 0.9, 0.16), toneMapped: false });
  const glowRed = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.95, 0.14, 0.22), toneMapped: false });
  const glowGold = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.05, 1.4, 0.34), toneMapped: false });
  const glowWhite = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 2.05, 2.18), toneMapped: false });
  const glowWeld = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.35, 1.48, 0.56), toneMapped: false });

  const shardRed = new THREE.MeshBasicMaterial({
    color: '#ff344c',
    side: THREE.DoubleSide,
  });

  const shardWhite = new THREE.MeshToonMaterial({
    color: '#edf4fc',
    gradientMap: toonRamp,
    side: THREE.DoubleSide,
  });

  const contactShadow = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
  });

  // 反向壳粗黑漫画描边材质（统一挂接到所有 3D 道具、浮游炮台与特种小怪，仅 +1 DrawCall 即可获得手绘粗墨线轮廓！）
  const comicInk = new THREE.MeshBasicMaterial({
    color: '#080b12',
    side: THREE.BackSide,
  });

  const allMats: THREE.Material[] = [
    concrete,
    concreteDark,
    obsidian,
    undersuit,
    engineerJacket,
    engineerSafety,
    engineerHazard,
    copper,
    porcelain,
    bossArmor,
    gunmetal,
    chrome,
    aiHazard,
    baySign,
    glowCyan,
    glowOrange,
    glowRed,
    glowGold,
    glowWhite,
    glowWeld,
    shardRed,
    shardWhite,
    contactShadow,
    comicInk,
  ];
  const rawTex: Array<THREE.Texture | undefined> = [
    concMaps.map,
    concMaps.roughnessMap,
    concMaps.normalMap,
    obsMaps.map,
    obsMaps.roughnessMap,
    obsMaps.normalMap,
    fabMaps.map,
    fabMaps.roughnessMap,
    fabMaps.normalMap,
    porcMaps.map,
    porcMaps.roughnessMap,
    porcMaps.normalMap,
    bossArmorMaps.map,
    bossArmorMaps.roughnessMap,
    bossArmorMaps.normalMap,
    bossArmorMaps.emissiveMap,
    engHazTex,
    aiHazTex,
    baySignTex,
    shadowTex,
    toonRamp,
  ];
  const allTex: THREE.Texture[] = rawTex.filter((t): t is THREE.Texture => Boolean(t));

  return {
    concrete,
    concreteDark,
    obsidian,
    undersuit,
    engineerJacket,
    engineerSafety,
    engineerHazard,
    copper,
    porcelain,
    bossArmor,
    gunmetal,
    chrome,
    aiHazard,
    baySign,
    glowCyan,
    glowOrange,
    glowRed,
    glowGold,
    glowWhite,
    glowWeld,
    shardRed,
    shardWhite,
    contactShadow,
    comicInk,
    dispose: () => {
      allMats.forEach((m) => m.dispose());
      allTex.forEach((t) => t.dispose());
    },
  };
}

/**
 * 几何合批构建器：按材质分桶规范化并合并所有静态子几何，大幅削减 DrawCalls。
 */
export class GeometryBatcher<K extends string = V2MaterialKey> {
  private buckets = new Map<K, THREE.BufferGeometry[]>();
  private tmpMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler();
  private tmpScale = new THREE.Vector3();

  add(
    source: THREE.BufferGeometry,
    matKey: K,
    pos: [number, number, number] = [0, 0, 0],
    rot: [number, number, number] = [0, 0, 0],
    scale: [number, number, number] = [1, 1, 1],
    tint?: THREE.ColorRepresentation,
  ): void {
    const g = source.index ? source.toNonIndexed() : source.clone();
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }
    if (!g.attributes.normal) {
      g.computeVertexNormals();
    }
    if (!g.attributes.uv) {
      const count = g.attributes.position!.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    // 同一平涂材质的不同漆色写入顶点，机械细节无需逐色提交。
    if (tint !== undefined) {
      const c = new THREE.Color(tint);
      const colors = new Float32Array(g.attributes.position!.count * 3);
      for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }

    this.tmpPos.set(pos[0], pos[1], pos[2]);
    this.tmpEuler.set(rot[0], rot[1], rot[2]);
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpScale.set(scale[0], scale[1], scale[2]);
    this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    g.applyMatrix4(this.tmpMat);

    const list = this.buckets.get(matKey);
    if (list) list.push(g);
    else this.buckets.set(matKey, [g]);
  }

  buildGroup(
    mats: Record<K, THREE.Material> & { comicInk: THREE.Material },
    castShadowKeys: Set<K> = new Set(),
    comicOutlineThickness = 0,
  ): { group: THREE.Group; geometries: THREE.BufferGeometry[] } {
    const group = new THREE.Group();
    const geometries: THREE.BufferGeometry[] = [];
    const outlineSources: THREE.BufferGeometry[] = [];
    for (const [key, list] of this.buckets.entries()) {
      if (list.length === 0) continue;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      if (!merged) throw new Error('无法合并材质组 ' + key);
      const mesh = new THREE.Mesh(merged, mats[key]);
      mesh.castShadow = castShadowKeys.has(key);
      mesh.receiveShadow = !key.startsWith('glow');
      group.add(mesh);
      geometries.push(merged);
      if (comicOutlineThickness > 0 && !key.startsWith('glow')) {
        outlineSources.push(merged.clone().deleteAttribute('color'));
      }
    }
    // 合并所有实体网格生成单个无缝平滑法线反向壳粗黑漫画轮廓（水密无裂口，仅占 +1 DrawCall！）
    if (comicOutlineThickness > 0 && outlineSources.length > 0) {
      const outlineGeo = mergeGeometries(outlineSources, false);
      outlineSources.forEach((g) => g.dispose());
      if (outlineGeo) {
        const pos = outlineGeo.attributes.position as THREE.BufferAttribute;
        const norm = outlineGeo.attributes.normal as THREE.BufferAttribute;
        const smooth = new Map<string, [number, number, number]>();
        for (let i = 0; i < pos.count; i += 1) {
          const k = `${Math.round(pos.getX(i) * 180)},${Math.round(pos.getY(i) * 180)},${Math.round(pos.getZ(i) * 180)}`;
          const acc = smooth.get(k);
          if (acc) {
            acc[0] += norm.getX(i);
            acc[1] += norm.getY(i);
            acc[2] += norm.getZ(i);
          } else {
            smooth.set(k, [norm.getX(i), norm.getY(i), norm.getZ(i)]);
          }
        }
        for (let i = 0; i < pos.count; i += 1) {
          const k = `${Math.round(pos.getX(i) * 180)},${Math.round(pos.getY(i) * 180)},${Math.round(pos.getZ(i) * 180)}`;
          const acc = smooth.get(k)!;
          const len = Math.hypot(acc[0], acc[1], acc[2]) || 1;
          pos.setXYZ(
            i,
            pos.getX(i) + (acc[0] / len) * comicOutlineThickness,
            pos.getY(i) + (acc[1] / len) * comicOutlineThickness,
            pos.getZ(i) + (acc[2] / len) * comicOutlineThickness,
          );
        }
        pos.needsUpdate = true;
        const inkMesh = new THREE.Mesh(outlineGeo, mats.comicInk);
        inkMesh.layers.set(1);
        group.add(inkMesh);
        geometries.push(outlineGeo);
      }
    }
    this.buckets.clear();
    return { group, geometries };
  }

  buildMergedGeometry(matKey: K): THREE.BufferGeometry | null {
    const list = this.buckets.get(matKey);
    if (!list || list.length === 0) return null;
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    this.buckets.delete(matKey);
    return merged;
  }

  disposeRemaining(): void {
    for (const list of this.buckets.values()) {
      list.forEach((g) => g.dispose());
    }
    this.buckets.clear();
  }
}

function makePierGeo(side: -1 | 1): THREE.BufferGeometry {
  const s = new THREE.Shape();
  if (side === 1) {
    s.moveTo(0, 0);
    s.lineTo(2.4, 0);
    s.lineTo(2.4, 24.5);
    s.lineTo(0.35, 24.5);
    s.lineTo(0.35, 13.8);
    s.lineTo(-0.55, 11.4);
    s.lineTo(-0.55, 6.2);
    s.lineTo(0.05, 4.4);
    s.closePath();
  } else {
    s.moveTo(0, 0);
    s.lineTo(-0.05, 4.4);
    s.lineTo(0.55, 6.2);
    s.lineTo(0.55, 11.4);
    s.lineTo(-0.35, 13.8);
    s.lineTo(-0.35, 24.5);
    s.lineTo(-2.4, 24.5);
    s.lineTo(-2.4, 0);
    s.closePath();
  }
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 2.8,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -1.4);
  return geo;
}

/**
 * 1. 全场景静态建筑与静态机关大合批（走廊 9 节 + 高空镂空物流龙门吊 + 双闸门框 + 橙核外笼 + 激光柱 + 炮台焊装底座）：
 * 把原本分散的 40+ 个静态物体一次性按材质合批为仅 ~11 个静态 Mesh，大幅削减主/反射/阴影三通道 DrawCalls！
 */
export interface BatchedWorldResult {
  group: THREE.Group;
  redGateChargeBar: THREE.Mesh;
  amberCoreCrystal: THREE.Mesh;
  turretBasePositions: THREE.Vector3[];
  geometries: THREE.BufferGeometry[];
}

export function buildBatchedWorldAndProps(
  mats: V2Materials,
  shaders: {
    serverLedMat: THREE.Material;
    scanGridMat: THREE.Material;
    shaftMat: THREE.Material;
    blueGateMat: THREE.ShaderMaterial;
    redGateMat: THREE.ShaderMaterial;
    blastRingMat: THREE.ShaderMaterial;
    laserWallMat: THREE.ShaderMaterial;
  },
): BatchedWorldResult {
  const batch = new GeometryBatcher();
  const tmpGeos: THREE.BufferGeometry[] = [];

  const pierL = makePierGeo(-1);
  const pierR = makePierGeo(1);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  const unitSph = new THREE.SphereGeometry(0.5, 8, 8);
  tmpGeos.push(pierL, pierR, unitBox, unitCyl, unitSph);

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
    const p = new THREE.PlaneGeometry(w, h).toNonIndexed();
    tmpE.set(rot[0], rot[1], rot[2]);
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), tmpQ, new THREE.Vector3(1, 1, 1));
    p.applyMatrix4(tmpM);
    target.push(p);
  };

  // === A. 9 节粗野主义工业物流枢纽走廊 ===
  for (let i = 0; i < 9; i += 1) {
    const zBase = 6.2 - i * 8.8;
    for (const side of [-1, 1] as const) {
      batch.add(side === -1 ? pierL : pierR, 'concrete', [side * 4.68, -0.35, zBase]);
      batch.add(unitBox, 'concreteDark', [side * 11.4, 12.2, zBase - 2.2], [0, 0, 0], [9.4, 26, 9.0]);

      // 巨柱内侧垂直暗钢立筋 + 底部警戒斜纹块
      batch.add(unitBox, 'obsidian', [side * 4.18, 8.8, zBase + 1.46], [0, 0, 0], [0.2, 5.2, 0.14]);
      batch.add(unitBox, 'obsidian', [side * 4.18, 8.8, zBase - 1.46], [0, 0, 0], [0.2, 5.2, 0.14]);
      batch.add(unitBox, 'aiHazard', [side * 4.5, 1.25, zBase + 1.44], [0, 0, 0], [0.12, 1.05, 0.38]);

      // 深凹机房墙 + 交叉暗钢 X 桁架 + 紧贴后墙的工业竖向母线管（不悬空突兀！）
      batch.add(unitBox, 'obsidian', [side * 6.55, 10.8, zBase - 4.4], [0, 0, 0], [1.4, 23.0, 5.8]);
      batch.add(unitBox, 'gunmetal', [side * 5.25, 11.0, zBase - 2.3], [0, 0, 0], [0.26, 22.0, 0.3]);
      batch.add(unitBox, 'gunmetal', [side * 5.25, 11.0, zBase - 6.5], [0, 0, 0], [0.26, 22.0, 0.3]);
      for (const ty of [3.2, 7.6, 12.2]) {
        batch.add(unitBox, 'gunmetal', [side * 5.28, ty, zBase - 4.4], [0, 0, 0], [0.22, 0.2, 4.4]);
        batch.add(unitBox, 'gunmetal', [side * 5.32, ty + 2.2, zBase - 4.4], [0.74, 0, 0], [0.13, 0.13, 5.6]);
        batch.add(unitBox, 'gunmetal', [side * 5.32, ty + 2.2, zBase - 4.4], [-0.74, 0, 0], [0.13, 0.13, 5.6]);
      }
      for (const pz of [-2.85, -3.22, -3.58]) {
        batch.add(unitCyl, 'gunmetal', [side * 5.15, 9.5, zBase + pz], [0, 0, 0], [0.14, 19.0, 0.14]);
      }

      pushPlane(serverLedGeos, 4.4, 17.5, [side * 5.76, 9.4, zBase - 4.4], [0, side === 1 ? -Math.PI / 2 : Math.PI / 2, 0]);

      // 跑道低矮混凝土防撞护栏 + 克制嵌入式微光导引条
      batch.add(unitBox, 'concrete', [side * 3.92, 0.28, zBase - 2.2], [0, 0, 0], [0.56, 0.56, 8.8]);
      batch.add(unitBox, 'obsidian', [side * 3.74, 0.59, zBase - 2.2], [0, 0, 0], [0.24, 0.08, 8.8]);
      batch.add(
        unitBox,
        i % 2 === 0 ? 'glowCyan' : 'glowOrange',
        [side * 3.63, 0.34, zBase - 0.6],
        [0, 0, 0],
        [0.035, 0.045, 1.4],
      );
      batch.add(unitBox, 'glowRed', [side * 3.63, 0.34, zBase - 4.6], [0, 0, 0], [0.035, 0.04, 2.0]);

      // 侧面工业检修天桥（配深色斜撑托架与细栏杆，消除红塑料托板观感）
      if (i === 2 || i === 4) {
        batch.add(unitBox, 'obsidian', [side * 5.85, 4.15, zBase - 4.2], [0, 0, 0], [3.2, 0.26, 2.8]);
        batch.add(unitBox, 'gunmetal', [side * 4.35, 4.82, zBase - 4.2], [0, 0, 0], [0.08, 0.08, 2.8]);
        batch.add(unitBox, 'gunmetal', [side * 4.35, 4.5, zBase - 4.2], [0, 0, 0], [0.06, 0.06, 2.8]);
        for (const rz of [-5.5, -4.2, -2.9]) {
          batch.add(unitBox, 'gunmetal', [side * 4.35, 4.54, zBase + rz], [0, 0, 0], [0.07, 0.72, 0.07]);
        }
      }

      if (i === 1 || i === 2 || i === 4) {
        pushPlane(scanGridGeos, 3.6, 3.3, [side * 4.18, 3.05, zBase - 4.2], [0, side === 1 ? -Math.PI / 2 : Math.PI / 2, 0]);
      }
    }
  }

  // === B. 高空镂空工业物流龙门桁架（精准抬高到监视巨球之上，手机竖屏绝不拦腰截断猩红巨球！） ===
  const gantries: Array<{ z: number; y: number; hasSign?: boolean }> = [
    { z: 4.8, y: 9.05 }, // 紧贴手机顶部 HUD 后方的精致暗钢桁架顶框（托住 iOS 顶栏暗色又不遮挡视野！）
    { z: -6.2, y: 12.65, hasSign: true },
    { z: -17.5, y: 15.6 },
    { z: -29.5, y: 18.6 },
  ];
  for (const g of gantries) {
    // 镂空双弦杆钢桁架（上下两条纤细箱梁 + 腹杆斜撑，透出背后冷银天光雾气，告别厚重实心大墙块！）
    batch.add(unitBox, 'obsidian', [0, g.y, g.z], [0, 0, 0], [10.4, 0.28, 0.62]);
    batch.add(unitBox, 'obsidian', [0, g.y + 0.72, g.z], [0, 0, 0], [10.4, 0.34, 0.68]);
    for (let sx = -4.0; sx <= 4.0; sx += 1.6) {
      batch.add(unitBox, 'gunmetal', [sx, g.y + 0.36, g.z], [0, 0, 0.62], [0.1, 0.9, 0.2]);
      batch.add(unitBox, 'gunmetal', [sx, g.y + 0.36, g.z], [0, 0, -0.62], [0.1, 0.9, 0.2]);
    }
    for (const cx of [-2.35, 2.35]) {
      batch.add(unitBox, 'obsidian', [cx, g.y - 0.3, g.z], [0, 0, 0], [0.68, 0.34, 0.56]);
      batch.add(unitBox, 'glowOrange', [cx, g.y - 0.48, g.z + 0.24], [0, 0, 0], [0.18, 0.05, 0.05]);
    }
    for (const side of [-1, 1] as const) {
      batch.add(unitBox, 'obsidian', [side * 3.85, g.y - 0.52, g.z], [0, 0, side * 0.65], [1.75, 0.24, 0.42]);
    }
    if (g.hasSign) {
      batch.add(unitBox, 'obsidian', [-2.15, g.y - 0.62, g.z + 0.36], [0, 0, 0], [2.42, 0.66, 0.1]);
      batch.add(unitBox, 'baySign', [-2.15, g.y - 0.62, g.z + 0.43], [0, 0, 0], [2.32, 0.56, 0.02]);
    }
  }

  // 柔和斜射天窗体积光束
  pushPlane(shaftGeos, 4.4, 15.5, [-0.8, 6.2, -10.5], [0, 0.16, -0.24]);
  pushPlane(shaftGeos, 5.2, 17.5, [0.9, 7.2, -23.0], [0, -0.14, -0.22]);

  // === C. 左右两座英雄全息闸门钛钢框架（直接合批进大世界静态桶！） ===
  const gateW = 3.24;
  const gateH = 2.38;
  const postShape = new THREE.Shape();
  postShape.moveTo(-0.12, 0);
  postShape.lineTo(0.14, 0);
  postShape.lineTo(0.11, gateH + 0.22);
  postShape.lineTo(-0.08, gateH + 0.28);
  postShape.lineTo(-0.14, gateH + 0.1);
  postShape.closePath();
  const postGeo = new THREE.ExtrudeGeometry(postShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.035,
    bevelSegments: 2,
  });
  postGeo.translate(0, 0, -0.17);
  tmpGeos.push(postGeo);

  for (const [gx, isRed] of [
    [-1.9, false],
    [1.9, true],
  ] as const) {
    const gz = -5.6;
    const edgeKey: V2MaterialKey = isRed ? 'glowRed' : 'glowCyan';
    for (const side of [-1, 1] as const) {
      const px = gx + side * (gateW * 0.5 + 0.12);
      batch.add(postGeo, 'obsidian', [px, 0, gz], [0, side === -1 ? Math.PI : 0, 0]);
      batch.add(unitBox, 'gunmetal', [px, 0.12, gz], [0, 0, 0], [0.54, 0.24, 0.7]);
      batch.add(unitBox, edgeKey, [gx + side * (gateW * 0.5 - 0.02), gateH * 0.5 + 0.1, gz + 0.15], [0, 0, 0], [0.055, gateH - 0.18, 0.065]);
    }
    batch.add(unitBox, 'obsidian', [gx, gateH + 0.22, gz], [0, 0, 0], [gateW + 0.44, 0.18, 0.32]);
    batch.add(unitBox, 'gunmetal', [gx, 0.08, gz], [0, 0, 0], [gateW + 0.2, 0.16, 0.34]);
    batch.add(unitBox, edgeKey, [gx, gateH + 0.13, gz + 0.16], [0, 0, 0], [gateW - 0.14, 0.045, 0.05]);
    if (isRed) {
      batch.add(unitBox, 'obsidian', [gx, 0.11, gz + 0.18], [0, 0, 0], [gateW - 0.24, 0.075, 0.08]);
    }
  }

  // === D. 右车道挥发橙色电容桶静态保护笼（干净落在 x=+1.35, z=-2.35，与右侧焊装炮台零重叠！） ===
  const rx = 1.35;
  const rz = -2.35;
  const capPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.42, 0.0),
    new THREE.Vector2(0.46, 0.08),
    new THREE.Vector2(0.44, 0.2),
    new THREE.Vector2(0.34, 0.24),
    new THREE.Vector2(0.0, 0.24),
  ];
  const capGeo = new THREE.LatheGeometry(capPts, 18);
  const ventRing = new THREE.TorusGeometry(0.2, 0.024, 8, 18);
  ventRing.rotateX(Math.PI / 2);
  tmpGeos.push(capGeo, ventRing);

  batch.add(capGeo, 'obsidian', [rx, 0.02, rz]);
  batch.add(capGeo, 'obsidian', [rx, 1.24, rz], [Math.PI, 0, 0]);
  batch.add(ventRing, 'glowOrange', [rx, 1.25, rz]);
  batch.add(unitBox, 'engineerHazard', [rx, 0.14, rz + 0.42], [0, 0, 0], [0.3, 0.11, 0.05]);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    batch.add(unitBox, 'gunmetal', [rx + Math.cos(a) * 0.4, 0.64, rz + Math.sin(a) * 0.4], [0, -a, 0], [0.075, 0.88, 0.095]);
  }

  // === E. 中后段右侧不可摧毁横向猩红激光防线双支柱 ===
  const lxCenter = 1.92;
  const lz = -20.8;
  const laserW = 3.25;
  for (const side of [-1, 1] as const) {
    const x = lxCenter + side * (laserW * 0.5);
    batch.add(unitBox, 'obsidian', [x, 0.94, lz], [0, 0, 0], [0.34, 1.88, 0.42]);
    batch.add(unitBox, 'gunmetal', [x, 0.1, lz], [0, 0, 0], [0.48, 0.2, 0.64]);
    batch.add(unitBox, 'aiHazard', [x + side * 0.14, 0.94, lz], [0, 0, 0], [0.12, 1.52, 0.18]);
    for (const y of [0.38, 0.78, 1.18, 1.58]) {
      batch.add(unitSph, 'glowRed', [x - side * 0.16, y, lz], [0, 0, 0], [0.14, 0.14, 0.14]);
    }
  }

  // === F. 2 座工程班现场焊装微型炮台三爪焊装底座（左右对称 x=±2.14, z=-0.38，与前景 5 名工程师零重叠！） ===
  const turretBasePositions = [new THREE.Vector3(-2.14, 0, -0.38), new THREE.Vector3(2.14, 0, -0.38)];
  const weldRing = new THREE.TorusGeometry(0.44, 0.028, 8, 20);
  weldRing.rotateX(Math.PI / 2);
  tmpGeos.push(weldRing);

  for (const tp of turretBasePositions) {
    batch.add(weldRing, 'glowWeld', [tp.x, 0.028, tp.z]);
    batch.add(unitCyl, 'obsidian', [tp.x, 0.16, tp.z], [0, 0, 0], [0.5, 0.28, 0.5]);
    batch.add(unitCyl, 'gunmetal', [tp.x, 0.36, tp.z], [0, 0, 0], [0.26, 0.22, 0.26]);
    batch.add(unitCyl, 'copper', [tp.x, 0.32, tp.z], [0, 0, 0], [0.32, 0.055, 0.32]);
    for (let k = 0; k < 3; k += 1) {
      const a = (k / 3) * Math.PI * 2 + 0.52;
      batch.add(unitBox, 'gunmetal', [tp.x + Math.cos(a) * 0.3, 0.15, tp.z + Math.sin(a) * 0.3], [0, -a, -0.42], [0.4, 0.09, 0.11]);
      batch.add(unitBox, 'engineerSafety', [tp.x + Math.cos(a) * 0.46, 0.04, tp.z + Math.sin(a) * 0.46], [0, -a, 0], [0.15, 0.065, 0.17]);
    }
  }

  tmpGeos.forEach((g) => g.dispose());

  // 合并静态大世界（仅 obsidian 投射轻量阴影，守住 ShadowPass 极低 DrawCalls！）
  const { group, geometries } = batch.buildGroup(mats, new Set<V2MaterialKey>(['obsidian']));

  const attachMerged = (list: THREE.BufferGeometry[], mat: THREE.Material) => {
    if (list.length === 0) return;
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!merged) return;
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = false;
    group.add(m);
    geometries.push(merged);
  };
  attachMerged(serverLedGeos, shaders.serverLedMat);
  const scanMesh = (() => {
    if (scanGridGeos.length === 0) return null;
    const merged = mergeGeometries(scanGridGeos, false);
    scanGridGeos.forEach((g) => g.dispose());
    if (!merged) return null;
    const m = new THREE.Mesh(merged, shaders.scanGridMat);
    m.layers.set(1);
    group.add(m);
    geometries.push(merged);
    return m;
  })();
  void scanMesh;
  if (shaftGeos.length > 0) {
    const merged = mergeGeometries(shaftGeos, false);
    shaftGeos.forEach((g) => g.dispose());
    if (merged) {
      const m = new THREE.Mesh(merged, shaders.shaftMat);
      m.layers.set(1);
      group.add(m);
      geometries.push(merged);
    }
  }

  // 左右全息门屏 + 红门动态充能进度条
  const bluePaneGeo = new THREE.PlaneGeometry(gateW, gateH);
  const bluePane = new THREE.Mesh(bluePaneGeo, shaders.blueGateMat);
  bluePane.position.set(-1.9, gateH * 0.5 + 0.12, -5.6);
  const redPaneGeo = new THREE.PlaneGeometry(gateW, gateH);
  const redPane = new THREE.Mesh(redPaneGeo, shaders.redGateMat);
  redPane.position.set(1.9, gateH * 0.5 + 0.12, -5.6);
  group.add(bluePane, redPane);
  geometries.push(bluePaneGeo, redPaneGeo);

  const fillGeo = new THREE.BoxGeometry(1, 0.055, 0.06);
  fillGeo.translate(0.5, 0, 0);
  const redGateChargeBar = new THREE.Mesh(fillGeo, mats.glowCyan);
  redGateChargeBar.position.set(1.9 - (gateW - 0.32) * 0.5, 0.11, -5.6 + 0.205);
  redGateChargeBar.scale.x = (gateW - 0.32) * 0.68;
  redGateChargeBar.layers.set(1);
  group.add(redGateChargeBar);
  geometries.push(fillGeo);

  // 橙核旋转地面爆破圈 + 内部旋转晶核 + 半透明玻璃罩
  const blastRingGeo = new THREE.PlaneGeometry(2.85, 2.85);
  const blastRing = new THREE.Mesh(blastRingGeo, shaders.blastRingMat);
  blastRing.rotation.x = -Math.PI / 2;
  blastRing.position.set(rx, 0.022, rz);
  blastRing.layers.set(1);
  const coreGeo = new THREE.OctahedronGeometry(0.32, 1);
  const amberCoreCrystal = new THREE.Mesh(coreGeo, mats.glowOrange);
  amberCoreCrystal.position.set(rx, 0.64, rz);
  amberCoreCrystal.scale.set(1.0, 1.32, 1.0);
  const glassGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.78, 16);
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#ff9624',
    emissive: '#ff6600',
    emissiveIntensity: 0.7,
    roughness: 0.14,
    transparent: true,
    opacity: 0.48,
  });
  const glass = new THREE.Mesh(glassGeo, glassMat);
  glass.position.set(rx, 0.64, rz);
  group.add(blastRing, amberCoreCrystal, glass);
  geometries.push(blastRingGeo, coreGeo, glassGeo);

  // 激光防线 4 道光束合批为 1 个 Mesh
  const beamGeos: THREE.BufferGeometry[] = [];
  for (const y of [0.38, 0.78, 1.18, 1.58]) {
    const bg = new THREE.PlaneGeometry(laserW - 0.15, 0.22).toNonIndexed();
    bg.translate(lxCenter, y, lz);
    beamGeos.push(bg);
  }
  const mergedBeams = mergeGeometries(beamGeos, false);
  beamGeos.forEach((b) => b.dispose());
  if (mergedBeams) {
    group.add(new THREE.Mesh(mergedBeams, shaders.laserWallMat));
    geometries.push(mergedBeams);
  }

  return { group, redGateChargeBar, amberCoreCrystal, turretBasePositions, geometries };
}

/**
 * 2. SQ-00 离线工程班英雄小队（5 名精细雕塑离线重工工程师 · 极致合批 InstancedMesh）：
 * - 左右腿合并进同一 10 实例双材质池（大砍 6 个 DrawCalls！）；
 * - 背面一眼读懂离线工程班：沉稳安全琥珀黄工程头盔、深海蓝防电弧工装、黄黑高压电池包、镀铬防滚提手、双根弯曲铜电缆与工业铆钉步枪！
 */
export interface EngineerSquadRig {
  group: THREE.Group;
  unitBases: THREE.Vector3[];
  muzzleOffsets: THREE.Vector3[];
  update: (time: number, squadOffsetX: number, recoils: number[]) => void;
  geometries: THREE.BufferGeometry[];
}

export function createEngineerSquadRig(mats: V2Materials): EngineerSquadRig {
  const group = new THREE.Group();
  const unitSpecs = [
    { x: -1.52, z: 2.15, scale: 0.94, phase: 0.0, yaw: -0.2 },
    { x: -0.76, z: 3.12, scale: 0.93, phase: 1.7, yaw: -0.14 },
    { x: 0.0, z: 1.65, scale: 1.03, phase: 0.85, yaw: -0.06 }, // 中路班长
    { x: 0.78, z: 2.95, scale: 0.93, phase: 2.6, yaw: 0.1 },
    { x: 1.54, z: 2.18, scale: 0.94, phase: 3.9, yaw: 0.18 },
  ];
  const count = unitSpecs.length;

  const upperBatch = new GeometryBatcher();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  const torsoCyl = new THREE.CylinderGeometry(0.24, 0.175, 0.58, 12);
  const unitSph = new THREE.SphereGeometry(0.5, 14, 10);

  // V 型修长工装躯干 + 护颈 + 腰带工具袋
  upperBatch.add(torsoCyl, 'engineerJacket', [0, 0.29, 0]);
  upperBatch.add(unitCyl, 'undersuit', [0, 0.58, -0.01], [0, 0, 0], [0.21, 0.09, 0.21]);
  upperBatch.add(unitCyl, 'undersuit', [0, 0.01, 0], [0, 0, 0], [0.38, 0.11, 0.28]);
  upperBatch.add(unitBox, 'obsidian', [-0.21, 0.02, 0.06], [0, 0.25, 0], [0.1, 0.14, 0.12]);
  upperBatch.add(unitBox, 'chrome', [0.2, -0.02, 0.08], [0, 0, 0.28], [0.032, 0.19, 0.024]);

  // 反光工装肩带与暗黑防电弧护肩
  for (const s of [-1, 1] as const) {
    upperBatch.add(unitBox, 'engineerSafety', [s * 0.145, 0.34, 0.14], [0.08, 0, -s * 0.08], [0.052, 0.48, 0.028]);
    upperBatch.add(unitBox, 'engineerSafety', [s * 0.145, 0.56, 0.01], [0, 0, 0], [0.056, 0.028, 0.26]);
    upperBatch.add(unitSph, 'obsidian', [s * 0.255, 0.47, 0], [0, 0, -s * 0.26], [0.2, 0.17, 0.23]);
    upperBatch.add(unitBox, 'engineerSafety', [s * 0.265, 0.48, 0.08], [0, 0, -s * 0.26], [0.1, 0.032, 0.08]);
  }
  upperBatch.add(unitCyl, 'engineerJacket', [-0.24, 0.34, -0.12], [0.95, 0.42, -0.22], [0.115, 0.31, 0.115]);
  upperBatch.add(unitCyl, 'undersuit', [-0.14, 0.26, -0.34], [1.22, 0.58, -0.15], [0.095, 0.28, 0.095]);
  upperBatch.add(unitCyl, 'engineerJacket', [0.25, 0.36, -0.06], [0.85, -0.15, 0.14], [0.115, 0.29, 0.115]);
  upperBatch.add(unitCyl, 'undersuit', [0.24, 0.28, -0.26], [1.32, -0.12, 0.08], [0.095, 0.26, 0.095]);

  // 离线高压电池背包 + 警示斜纹装甲板 + 镀铬防滚提手 + 4 格青蓝电量灯 + 双弯曲粗铜缆
  const packShape = new THREE.Shape();
  packShape.moveTo(-0.165, -0.21);
  packShape.lineTo(0.165, -0.21);
  packShape.lineTo(0.195, -0.13);
  packShape.lineTo(0.195, 0.17);
  packShape.lineTo(0.135, 0.23);
  packShape.lineTo(-0.135, 0.23);
  packShape.lineTo(-0.195, 0.17);
  packShape.lineTo(-0.195, -0.13);
  packShape.closePath();
  const packGeo = new THREE.ExtrudeGeometry(packShape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.022,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  upperBatch.add(packGeo, 'gunmetal', [0, 0.3, 0.145]);
  upperBatch.add(unitBox, 'engineerHazard', [0, 0.33, 0.335], [0, 0, 0], [0.27, 0.25, 0.032]);
  upperBatch.add(unitCyl, 'chrome', [0, 0.555, 0.24], [0, 0, Math.PI / 2], [0.026, 0.26, 0.026]);
  upperBatch.add(unitCyl, 'chrome', [-0.13, 0.525, 0.24], [0, 0, 0], [0.026, 0.085, 0.026]);
  upperBatch.add(unitCyl, 'chrome', [0.13, 0.525, 0.24], [0, 0, 0], [0.026, 0.085, 0.026]);
  for (let b = 0; b < 4; b += 1) {
    upperBatch.add(unitBox, b === 3 ? 'glowOrange' : 'glowCyan', [-0.16, 0.2 + b * 0.065, 0.34], [0, 0, 0], [0.03, 0.04, 0.018]);
  }
  upperBatch.add(unitBox, 'obsidian', [0, 0.13, 0.33], [0, 0, 0], [0.23, 0.075, 0.038]);
  upperBatch.add(unitBox, 'glowOrange', [0, 0.13, 0.35], [0, 0, 0], [0.17, 0.032, 0.015]);

  const cable1 = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.135, 0.43, 0.305),
      new THREE.Vector3(0.27, 0.53, 0.22),
      new THREE.Vector3(0.305, 0.47, 0.01),
      new THREE.Vector3(0.245, 0.35, -0.22),
    ]),
    12,
    0.021,
    7,
    false,
  );
  const cable2 = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.145, 0.22, 0.305),
      new THREE.Vector3(0.28, 0.24, 0.15),
      new THREE.Vector3(0.27, 0.26, -0.06),
      new THREE.Vector3(0.235, 0.3, -0.23),
    ]),
    10,
    0.015,
    6,
    false,
  );
  upperBatch.add(cable1, 'copper');
  upperBatch.add(cable2, 'copper');

  // 雕塑工业安全头盔（琥珀黄外壳 + 中央加强脊 + 碳黑后护颈 + 降噪耳罩 + 后脑同步青蓝灯条）
  const helmDome = new THREE.SphereGeometry(0.16, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  upperBatch.add(helmDome, 'engineerSafety', [0, 0.72, -0.01], [0, 0, 0], [1.02, 0.98, 1.12]);
  upperBatch.add(unitBox, 'engineerSafety', [0, 0.87, -0.01], [0, 0, 0], [0.06, 0.048, 0.25]);
  upperBatch.add(unitCyl, 'obsidian', [0, 0.675, -0.01], [0, 0, 0], [0.29, 0.135, 0.31]);
  upperBatch.add(unitBox, 'obsidian', [0, 0.725, 0.15], [0.24, 0, 0], [0.2, 0.085, 0.05]);
  upperBatch.add(unitBox, 'glowCyan', [0, 0.745, 0.17], [0, 0, 0], [0.125, 0.024, 0.018]);
  for (const s of [-1, 1] as const) {
    upperBatch.add(unitCyl, 'gunmetal', [s * 0.16, 0.7, 0.0], [0, 0, Math.PI / 2], [0.095, 0.05, 0.095]);
  }
  packGeo.dispose();
  cable1.dispose();
  cable2.dispose();
  helmDome.dispose();

  // 统一腿部骨骼（左右共 10 实例共享 2 个 InstancedMesh，省下 6 个 DrawCalls！）
  const legBatch = new GeometryBatcher();
  const thighPts = [
    new THREE.Vector2(0.06, 0.0),
    new THREE.Vector2(0.09, 0.2),
    new THREE.Vector2(0.106, 0.43),
    new THREE.Vector2(0.082, 0.47),
  ];
  const calfPts = [
    new THREE.Vector2(0.052, 0.0),
    new THREE.Vector2(0.078, 0.22),
    new THREE.Vector2(0.074, 0.44),
  ];
  const thighG = new THREE.LatheGeometry(thighPts, 10);
  const calfG = new THREE.LatheGeometry(calfPts, 10);
  legBatch.add(thighG, 'undersuit', [0, -0.45, 0]);
  legBatch.add(calfG, 'undersuit', [0, -0.88, 0.03], [0.12, 0, 0]);
  legBatch.add(unitBox, 'undersuit', [0, -0.92, -0.02], [0, 0, 0], [0.145, 0.12, 0.27]);
  legBatch.add(unitBox, 'engineerSafety', [0, -0.44, -0.062], [0, 0, 0], [0.105, 0.095, 0.065]);
  legBatch.add(unitBox, 'engineerSafety', [0, -0.952, 0.105], [0, 0, 0], [0.115, 0.032, 0.028]);
  thighG.dispose();
  calfG.dispose();

  // 工业铆钉电弧步枪（3 个核心材质：gunmetal / engineerSafety / copper+glowCyan）
  const rifleBatch = new GeometryBatcher();
  rifleBatch.add(unitBox, 'gunmetal', [0, 0, -0.26], [0, 0, 0], [0.11, 0.165, 0.68]);
  rifleBatch.add(unitCyl, 'gunmetal', [0, 0.025, -0.76], [Math.PI / 2, 0, 0], [0.052, 0.42, 0.052]);
  rifleBatch.add(unitCyl, 'engineerSafety', [0.072, -0.03, -0.24], [Math.PI / 2, 0, 0], [0.09, 0.34, 0.09]);
  const coilGeo = new THREE.TorusGeometry(0.05, 0.014, 7, 12);
  for (const cz of [-0.58, -0.68, -0.78]) {
    rifleBatch.add(coilGeo, 'copper', [0, 0.025, cz]);
  }
  rifleBatch.add(unitBox, 'glowCyan', [0, 0.058, -0.54], [0, 0, 0], [0.035, 0.025, 0.58]);
  coilGeo.dispose();

  unitBox.dispose();
  unitCyl.dispose();
  torsoCyl.dispose();
  unitSph.dispose();

  const geometries: THREE.BufferGeometry[] = [];
  const makeInst = (batch: GeometryBatcher, instCount: number, castShadowKeys: Set<V2MaterialKey>) => {
    const meshes: THREE.InstancedMesh[] = [];
    const keys: V2MaterialKey[] = [
      'engineerJacket',
      'engineerSafety',
      'engineerHazard',
      'obsidian',
      'gunmetal',
      'undersuit',
      'copper',
      'chrome',
      'glowCyan',
      'glowOrange',
    ];
    for (const k of keys) {
      const geo = batch.buildMergedGeometry(k);
      if (!geo) continue;
      const im = new THREE.InstancedMesh(geo, mats[k], instCount);
      im.castShadow = castShadowKeys.has(k);
      im.receiveShadow = !k.startsWith('glow');
      im.frustumCulled = false;
      group.add(im);
      meshes.push(im);
      geometries.push(geo);
    }
    batch.disposeRemaining();
    return meshes;
  };

  const upperMeshes = makeInst(upperBatch, count, new Set<V2MaterialKey>(['engineerJacket', 'gunmetal']));
  const legMeshes = makeInst(legBatch, count * 2, new Set<V2MaterialKey>(['undersuit']));
  const rifleMeshes = makeInst(rifleBatch, count, new Set<V2MaterialKey>());
  // 细小副配件放 Layer 1（主相机完整渲染、跳过 Reflector 镜像重复绘制，零画质损失省下 20+ DrawCalls！）
  rifleMeshes.forEach((m) => m.layers.set(1));
  upperMeshes.forEach((m) => {
    if (m.material === mats.chrome || m.material === mats.copper || m.material === mats.glowCyan || m.material === mats.glowOrange || m.material === mats.undersuit) {
      m.layers.set(1);
    }
  });
  legMeshes.forEach((m) => {
    if (m.material === mats.engineerSafety) m.layers.set(1);
  });

  // 班长鞭状通讯天线（仅主相机渲染）
  const foremanExtras = new THREE.Group();
  const antGeo = new THREE.CylinderGeometry(0.008, 0.014, 0.68, 6);
  const antMesh = new THREE.Mesh(antGeo, mats.chrome);
  antMesh.position.set(-0.14, 1.86, 0.24);
  antMesh.rotation.z = 0.08;
  antMesh.layers.set(1);
  const beaconGeo = new THREE.SphereGeometry(0.03, 8, 8);
  const beaconMesh = new THREE.Mesh(beaconGeo, mats.glowOrange);
  beaconMesh.position.set(-0.17, 2.2, 0.24);
  beaconMesh.layers.set(1);
  foremanExtras.add(antMesh, beaconMesh);
  group.add(foremanExtras);
  geometries.push(antGeo, beaconGeo);

  const shadowPlaneGeo = new THREE.PlaneGeometry(0.92, 0.92);
  shadowPlaneGeo.rotateX(-Math.PI / 2);
  const shadowInst = new THREE.InstancedMesh(shadowPlaneGeo, mats.contactShadow, count);
  shadowInst.frustumCulled = false;
  shadowInst.layers.set(1);
  group.add(shadowInst);
  geometries.push(shadowPlaneGeo);

  const unitBases = unitSpecs.map((u) => new THREE.Vector3(u.x, 0, u.z));
  const muzzleOffsets = unitSpecs.map((u) => new THREE.Vector3(0.24 * u.scale, 1.38 * u.scale, -1.0 * u.scale));

  const mBase = new THREE.Matrix4();
  const mLocal = new THREE.Matrix4();
  const mFinal = new THREE.Matrix4();
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const pTmp = new THREE.Vector3();
  const sTmp = new THREE.Vector3();

  const update = (time: number, squadOffsetX: number, recoils: number[]) => {
    for (let i = 0; i < count; i += 1) {
      const sp = unitSpecs[i]!;
      const rec = recoils[i] ?? 0;
      const runCycle = time * 8.4 + sp.phase;
      const stride = Math.sin(runCycle) * 0.25;
      const bob = Math.abs(Math.cos(runCycle)) * 0.04;
      const wx = sp.x + squadOffsetX;
      const wz = sp.z;

      pTmp.set(wx, 0.012, wz);
      qTmp.identity();
      sTmp.setScalar(sp.scale);
      mBase.compose(pTmp, qTmp, sTmp);
      shadowInst.setMatrixAt(i, mBase);

      pTmp.set(wx, 0.96 * sp.scale + bob, wz + rec * 0.035);
      eTmp.set(-0.14 + rec * 0.08, sp.yaw, Math.sin(runCycle) * 0.03);
      qTmp.setFromEuler(eTmp);
      mBase.compose(pTmp, qTmp, sTmp);
      for (const m of upperMeshes) m.setMatrixAt(i, mBase);

      // 左腿（2*i）与右腿（2*i+1）共用统一腿部实例化池
      pTmp.set(wx - 0.14 * sp.scale, 0.94 * sp.scale + bob * 0.4, wz);
      eTmp.set(stride, sp.yaw * 0.4, 0);
      qTmp.setFromEuler(eTmp);
      mBase.compose(pTmp, qTmp, sTmp);
      for (const m of legMeshes) m.setMatrixAt(i * 2, mBase);

      pTmp.set(wx + 0.14 * sp.scale, 0.94 * sp.scale + bob * 0.4, wz);
      eTmp.set(-stride, sp.yaw * 0.4, 0);
      qTmp.setFromEuler(eTmp);
      mBase.compose(pTmp, qTmp, sTmp);
      for (const m of legMeshes) m.setMatrixAt(i * 2 + 1, mBase);

      // 重型铆钉电弧步枪
      pTmp.set(wx, 0.96 * sp.scale + bob, wz);
      eTmp.set(-0.12 + rec * 0.08, sp.yaw, 0);
      qTmp.setFromEuler(eTmp);
      mBase.compose(pTmp, qTmp, sTmp);

      pTmp.set(0.24, 0.34, -0.14 + rec * 0.12);
      eTmp.set(0.05 + rec * 0.13, 0, 0);
      qTmp.setFromEuler(eTmp);
      mLocal.compose(pTmp, qTmp, new THREE.Vector3(1, 1, 1));
      mFinal.multiplyMatrices(mBase, mLocal);
      for (const m of rifleMeshes) m.setMatrixAt(i, mFinal);

      if (i === 2) {
        foremanExtras.position.set(wx, bob, wz + rec * 0.035);
        foremanExtras.scale.setScalar(sp.scale);
        beaconMesh.visible = Math.sin(time * 7.0) > -0.3;
      }
    }

    shadowInst.instanceMatrix.needsUpdate = true;
    upperMeshes.forEach((m) => (m.instanceMatrix.needsUpdate = true));
    legMeshes.forEach((m) => (m.instanceMatrix.needsUpdate = true));
    rifleMeshes.forEach((m) => (m.instanceMatrix.needsUpdate = true));
  };

  update(0, 0, [0, 0, 0, 0, 0]);
  return { group, unitBases, muzzleOffsets, update, geometries };
}

/**
 * 3. 2 座现场焊装微型双管支援炮台旋转炮塔头与双枪管（底座已合批进大世界，此处仅占 5 个 InstancedMesh！）
 */
export interface WeldedTurretPairRig {
  group: THREE.Group;
  positions: THREE.Vector3[];
  getMuzzleWorld: (turretIndex: number, barrelIndex: 0 | 1) => THREE.Vector3;
  update: (time: number, barrelRecoils: [number, number][]) => void;
  geometries: THREE.BufferGeometry[];
}

export function createWeldedTurretHeads(
  mats: V2Materials,
  basePositions: THREE.Vector3[],
): WeldedTurretPairRig {
  const group = new THREE.Group();
  const turretSpecs = [
    { pos: basePositions[0]!.clone(), aimYaw: -0.24 },
    { pos: basePositions[1]!.clone(), aimYaw: 0.14 },
  ];

  const headBatch = new GeometryBatcher();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  const turretShape = new THREE.Shape();
  turretShape.moveTo(-0.23, -0.14);
  turretShape.lineTo(0.23, -0.14);
  turretShape.lineTo(0.27, 0.04);
  turretShape.lineTo(0.17, 0.21);
  turretShape.lineTo(-0.17, 0.21);
  turretShape.lineTo(-0.27, 0.04);
  turretShape.closePath();
  const housingGeo = new THREE.ExtrudeGeometry(turretShape, {
    depth: 0.58,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.024,
    bevelSegments: 2,
  });
  housingGeo.translate(0, 0, -0.29);

  headBatch.add(housingGeo, 'engineerSafety', [0, 0.04, 0]);
  headBatch.add(unitBox, 'obsidian', [0, 0.02, 0.12], [0, 0, 0], [0.36, 0.26, 0.4]);
  headBatch.add(unitBox, 'obsidian', [0.33, 0.01, -0.04], [0, 0, 0], [0.13, 0.2, 0.26]); // 侧弹箱
  for (const fx of [-0.1, 0, 0.1]) {
    headBatch.add(unitBox, 'obsidian', [fx, 0.26, 0.08], [0, 0, 0], [0.038, 0.055, 0.34]); // 散热鳍片
  }
  headBatch.add(unitBox, 'obsidian', [-0.11, 0.29, -0.13], [0, 0, 0], [0.13, 0.09, 0.16]);
  headBatch.add(unitBox, 'engineerHazard', [-0.27, 0.05, 0.02], [0, 0, 0], [0.045, 0.19, 0.42]);
  headBatch.add(unitBox, 'engineerHazard', [0.27, 0.05, 0.02], [0, 0, 0], [0.045, 0.19, 0.42]);
  headBatch.add(unitBox, 'glowCyan', [-0.11, 0.29, -0.22], [0, 0, 0], [0.085, 0.045, 0.02]);
  headBatch.add(unitBox, 'glowCyan', [0, 0.13, 0.34], [0, 0, 0], [0.2, 0.036, 0.02]);

  housingGeo.dispose();
  unitBox.dispose();

  const geometries: THREE.BufferGeometry[] = [];
  const headMeshes: THREE.InstancedMesh[] = [];
  for (const k of ['engineerSafety', 'engineerHazard', 'obsidian', 'glowCyan'] as V2MaterialKey[]) {
    const geo = headBatch.buildMergedGeometry(k);
    if (!geo) continue;
    const im = new THREE.InstancedMesh(geo, mats[k], 2);
    im.castShadow = k === 'engineerSafety';
    im.receiveShadow = k !== 'glowCyan';
    im.frustumCulled = false;
    group.add(im);
    headMeshes.push(im);
    geometries.push(geo);
  }
  headBatch.disposeRemaining();

  // 双联机炮管（镀铬主炮管 + 铜散热箍合并成 1 个 InstancedMesh）
  const barrelBatch = new GeometryBatcher();
  const bCyl = new THREE.CylinderGeometry(0.034, 0.04, 0.66, 10);
  bCyl.rotateX(Math.PI / 2);
  const bRing = new THREE.CylinderGeometry(0.05, 0.05, 0.2, 10);
  bRing.rotateX(Math.PI / 2);
  barrelBatch.add(bCyl, 'chrome', [0, 0, 0]);
  barrelBatch.add(bRing, 'chrome', [0, 0, 0.14]);
  bCyl.dispose();
  bRing.dispose();
  const barrelGeo = barrelBatch.buildMergedGeometry('chrome')!;
  const barrelInst = new THREE.InstancedMesh(barrelGeo, mats.chrome, 4);
  barrelInst.frustumCulled = false;
  barrelInst.layers.set(1);
  headMeshes.forEach((m) => {
    if (m.material === mats.glowCyan || m.material === mats.obsidian) m.layers.set(1);
  });
  group.add(barrelInst);
  geometries.push(barrelGeo);

  const mHead = new THREE.Matrix4();
  const mLocal = new THREE.Matrix4();
  const mFinal = new THREE.Matrix4();
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const pTmp = new THREE.Vector3();
  const oneScale = new THREE.Vector3(1, 1, 1);
  const currentYaws = turretSpecs.map((t) => t.aimYaw);

  const update = (time: number, barrelRecoils: [number, number][]) => {
    for (let i = 0; i < 2; i += 1) {
      const spec = turretSpecs[i]!;
      const yaw = spec.aimYaw + Math.sin(time * 1.8 + i * 2.1) * 0.06;
      currentYaws[i] = yaw;

      pTmp.set(spec.pos.x, 0.62, spec.pos.z);
      eTmp.set(0.04, yaw, 0);
      qTmp.setFromEuler(eTmp);
      mHead.compose(pTmp, qTmp, oneScale);
      headMeshes.forEach((m) => m.setMatrixAt(i, mHead));

      for (let b = 0; b < 2; b += 1) {
        const idx = i * 2 + b;
        const rec = barrelRecoils[i]?.[b] ?? 0;
        pTmp.set(b === 0 ? -0.105 : 0.105, 0.02, -0.56 + rec * 0.14);
        qTmp.identity();
        mLocal.compose(pTmp, qTmp, oneScale);
        mFinal.multiplyMatrices(mHead, mLocal);
        barrelInst.setMatrixAt(idx, mFinal);
      }
    }
    headMeshes.forEach((m) => (m.instanceMatrix.needsUpdate = true));
    barrelInst.instanceMatrix.needsUpdate = true;
  };

  const getMuzzleWorld = (turretIndex: number, barrelIndex: 0 | 1): THREE.Vector3 => {
    const spec = turretSpecs[turretIndex]!;
    const yaw = currentYaws[turretIndex] ?? spec.aimYaw;
    const local = new THREE.Vector3(barrelIndex === 0 ? -0.105 : 0.105, 0.02, -0.92);
    local.applyEuler(new THREE.Euler(0.04, yaw, 0));
    return local.add(new THREE.Vector3(spec.pos.x, 0.62, spec.pos.z));
  };

  update(0, [
    [0, 0],
    [0, 0],
  ]);

  return {
    group,
    positions: turretSpecs.map((t) => t.pos.clone()),
    getMuzzleWorld,
    update,
    geometries,
  };
}

/**
 * 4. 凶猛猎食者姿态多片瓷白 AI 机械蜘蛛机群（14 台普通蜘蛛 + 第 15 号 1.48× 重型 403 自适应盾卫，全实例化仅占 6 DrawCalls！）：
 * - 修复此前欧拉角翻腿与背甲平白过曝缺陷：采用精准 3D 向量四元数对齐（髋→高拱膝→宽展刀锋足尖），
 *   每条机械足呈标准外张高拱捕食者折角，前额上倾猩红三联复眼直视玩家，压迫感飙升！
 */
export interface SpiderSwarmRig {
  group: THREE.Group;
  spiderPositions: THREE.Vector3[];
  triggerHit: (spiderIndex: number) => void;
  update: (time: number, dt: number) => void;
  geometries: THREE.BufferGeometry[];
}

export function createSpiderSwarmRig(
  mats: V2Materials,
  shieldMat: THREE.ShaderMaterial,
): SpiderSwarmRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];

  const coords: Array<[number, number, number, number]> = [
    [-2.25, -10.4, 0.16, 1.06],
    [-0.74, -10.8, -0.06, 1.08],
    [0.98, -10.3, -0.18, 1.06],
    [2.38, -11.5, -0.15, 1.02],
    [-2.48, -13.3, 0.18, 1.02],
    [-0.22, -13.1, 0.04, 1.04],
    [-1.85, -16.0, 0.12, 0.98],
    [0.24, -16.4, -0.06, 0.96],
    [2.3, -17.0, -0.14, 0.94],
    [-2.35, -19.0, 0.1, 0.92],
    [-0.5, -18.8, 0.0, 0.94],
    [-1.65, -22.4, 0.08, 0.9],
    [0.22, -23.3, -0.04, 0.88],
    [-1.25, -26.0, 0.05, 0.85],
    [1.38, -14.5, -0.14, 1.46], // index 14: 403 自适应盾卫重型蜘蛛精英！
  ];
  const count = coords.length;

  // --- A. 立体分段折面瓷白甲壳（双侧拱翼 + 尾甲 + 前护眉，中央刻意留出深黑脊梁槽！） ---
  const carapaceBatch = new GeometryBatcher();
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  for (const s of [-1, 1] as const) {
    // 左右倾斜流线弧面背甲（留出中央 0.16m 深邃黑缝，俯拍质感极锐利！）
    carapaceBatch.add(unitBox, 'porcelain', [s * 0.21, 0.21, -0.04], [0.14, s * 0.14, -s * 0.34], [0.24, 0.13, 0.72]);
    // 侧翼折角护肩板
    carapaceBatch.add(unitBox, 'porcelain', [s * 0.35, 0.07, 0.04], [0.06, s * 0.22, -s * 0.58], [0.14, 0.1, 0.54]);
    // 后仰高耸尾甲翼片
    carapaceBatch.add(unitBox, 'porcelain', [s * 0.16, 0.29, -0.36], [-0.36, s * 0.16, -s * 0.18], [0.16, 0.09, 0.3]);
  }
  // 前额眉弓护板（后缩不遮挡猩红复眼！）
  carapaceBatch.add(unitBox, 'porcelain', [0, 0.25, 0.24], [0.35, 0, 0], [0.36, 0.09, 0.26]);

  // --- B. 深黑曜石液压骨架 + 显眼中央黑脊梁 + 光学面罩仓 + 前伸机械獠牙 ---
  const chassisBatch = new GeometryBatcher();
  const bellyGeo = new THREE.CylinderGeometry(0.32, 0.2, 0.26, 10);
  chassisBatch.add(bellyGeo, 'obsidian', [0, -0.02, 0.0], [0, 0, 0], [1.02, 1.0, 1.36]);
  chassisBatch.add(unitBox, 'obsidian', [0, 0.25, -0.04], [0.1, 0, 0], [0.15, 0.14, 0.86]); // 高反差黑曜石脊梁！
  chassisBatch.add(unitBox, 'obsidian', [0, 0.09, 0.44], [-0.25, 0, 0], [0.34, 0.22, 0.24]); // 前倾光学面罩仓
  for (const s of [-1, 1] as const) {
    chassisBatch.add(unitBox, 'obsidian', [s * 0.15, -0.07, 0.56], [0.24, -s * 0.3, 0], [0.055, 0.06, 0.26]);
  }
  bellyGeo.dispose();

  // --- C. 醒目猩红三联光学核心眼（略微上扬朝向相机，每只蜘蛛都直勾勾盯住玩家！） ---
  const eyeBatch = new GeometryBatcher();
  const mainEyeGeo = new THREE.SphereGeometry(0.098, 10, 8);
  const subEyeGeo = new THREE.SphereGeometry(0.042, 8, 6);
  eyeBatch.add(mainEyeGeo, 'glowRed', [0, 0.13, 0.54]);
  eyeBatch.add(subEyeGeo, 'glowRed', [-0.125, 0.15, 0.51]);
  eyeBatch.add(subEyeGeo, 'glowRed', [0.125, 0.15, 0.51]);
  mainEyeGeo.dispose();
  subEyeGeo.dispose();

  // --- D. 沿 +Y 轴标准化的上股节与下刀刃胫节（配合 Quaternion.setFromUnitVectors 精准连接 髋→高膝→宽足！） ---
  const femurBatch = new GeometryBatcher();
  // 单位长度 1.0（y 从 0 到 1），含白色膝盖小护片与暗钢主杆
  femurBatch.add(unitBox, 'gunmetal', [0, 0.5, 0], [0, 0, 0], [0.088, 1.0, 0.1]);
  femurBatch.add(unitBox, 'gunmetal', [0, 0.96, 0], [0, 0, 0], [0.125, 0.14, 0.13]);
  const femurGeo = femurBatch.buildMergedGeometry('gunmetal')!;

  // 锐利锥形黑钛刀刃下肢（y 从 0 到 1：0 为粗膝盖端，1 为锐利触地刀尖！）
  const tibiaGeo = new THREE.ConeGeometry(0.055, 1.0, 4);
  tibiaGeo.translate(0, 0.5, 0);

  unitBox.dispose();

  const carapaceGeo = carapaceBatch.buildMergedGeometry('porcelain')!;
  const chassisGeo = chassisBatch.buildMergedGeometry('obsidian')!;
  const eyeGeo = eyeBatch.buildMergedGeometry('glowRed')!;

  const carapaceInst = new THREE.InstancedMesh(carapaceGeo, mats.porcelain, count);
  const chassisInst = new THREE.InstancedMesh(chassisGeo, mats.obsidian, count);
  const eyeInst = new THREE.InstancedMesh(eyeGeo, mats.glowRed, count);
  const femurInst = new THREE.InstancedMesh(femurGeo, mats.gunmetal, count * 6);
  const tibiaInst = new THREE.InstancedMesh(tibiaGeo, mats.obsidian, count * 6);

  carapaceInst.castShadow = true;
  carapaceInst.receiveShadow = true;
  chassisInst.layers.set(1);
  femurInst.layers.set(1);
  tibiaInst.layers.set(1);
  for (const im of [carapaceInst, chassisInst, eyeInst, femurInst, tibiaInst]) {
    im.frustumCulled = false;
    group.add(im);
  }
  geometries.push(carapaceGeo, chassisGeo, eyeGeo, femurGeo, tibiaGeo);

  // 403 自适应盾卫（index 14）专属弧面六边形猩红偏转能量盾
  const shieldGeo = new THREE.CylinderGeometry(1.58, 1.58, 1.75, 22, 1, true, -0.82, 1.64);
  const shieldMesh = new THREE.Mesh(shieldGeo, shieldMat);
  shieldMesh.position.set(1.38, 0.96, -14.1);
  shieldMesh.rotation.y = -0.14;
  group.add(shieldMesh);
  geometries.push(shieldGeo);

  // 6 条外张捕食者方位角（左前/左中/左后 + 右前/右中/右后）
  const legAngles = [-2.28, -1.57, -0.86, 0.86, 1.57, 2.28];
  const hitRecoils = new Float32Array(count);
  const spiderPositions = coords.map(([x, z]) => new THREE.Vector3(x, 0.58, z));

  const mBody = new THREE.Matrix4();
  const mLeg = new THREE.Matrix4();
  const mFinal = new THREE.Matrix4();
  const pTmp = new THREE.Vector3();
  const qTmp = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const sTmp = new THREE.Vector3();
  const yUp = new THREE.Vector3(0, 1, 0);
  const vHip = new THREE.Vector3();
  const vKnee = new THREE.Vector3();
  const vFoot = new THREE.Vector3();
  const vSeg = new THREE.Vector3();
  const vDir = new THREE.Vector3();

  const triggerHit = (idx: number) => {
    if (idx >= 0 && idx < count) {
      hitRecoils[idx] = 1.0;
    }
  };

  const update = (time: number, dt: number) => {
    for (let i = 0; i < count; i += 1) {
      hitRecoils[i] = Math.max(0, hitRecoils[i]! - dt * 5.8);
      const [bx, bz, rotY, sc] = coords[i]!;
      const rec = hitRecoils[i]!;
      const skitter = Math.sin(time * 9.5 + i * 1.37);
      const y = (0.58 + skitter * 0.03) * sc;
      const z = bz - rec * 0.22;
      spiderPositions[i]!.set(bx, y, z);

      pTmp.set(bx, y, z);
      eTmp.set(0.06 - rec * 0.2, rotY + skitter * 0.035, Math.cos(time * 9.5 + i * 1.37) * 0.04);
      qTmp.setFromEuler(eTmp);
      sTmp.setScalar(sc);
      mBody.compose(pTmp, qTmp, sTmp);

      carapaceInst.setMatrixAt(i, mBody);
      chassisInst.setMatrixAt(i, mBody);
      eyeInst.setMatrixAt(i, mBody);

      for (let l = 0; l < 6; l += 1) {
        const ang = legAngles[l]!;
        const tripod = (l % 2 === 0 ? 1 : -1) * Math.sin(time * 10.2 + i * 1.25);
        const dirX = Math.sin(ang);
        const dirZ = Math.cos(ang);

        // 精准三点坐标：髋关节 -> 外张高拱膝盖 -> 宽跨着地刀尖（零翻转 bug！）
        vHip.set(dirX * 0.28, 0.0, dirZ * 0.3);
        vKnee.set(dirX * 0.64, 0.34 + tripod * 0.06, dirZ * 0.62 + tripod * 0.06);
        vFoot.set(dirX * 1.04, -0.57 + Math.max(0, tripod) * 0.08, dirZ * 0.94 + tripod * 0.12);

        // 上股节（Hip -> Knee）
        vSeg.subVectors(vKnee, vHip);
        const fLen = Math.max(0.01, vSeg.length());
        vDir.copy(vSeg).divideScalar(fLen);
        qTmp.setFromUnitVectors(yUp, vDir);
        mLeg.compose(vHip, qTmp, new THREE.Vector3(1, fLen, 1));
        mFinal.multiplyMatrices(mBody, mLeg);
        femurInst.setMatrixAt(i * 6 + l, mFinal);

        // 下刀刃胫节（Knee -> Foot）
        vSeg.subVectors(vFoot, vKnee);
        const tLen = Math.max(0.01, vSeg.length());
        vDir.copy(vSeg).divideScalar(tLen);
        qTmp.setFromUnitVectors(yUp, vDir);
        mLeg.compose(vKnee, qTmp, new THREE.Vector3(1, tLen, 1));
        mFinal.multiplyMatrices(mBody, mLeg);
        tibiaInst.setMatrixAt(i * 6 + l, mFinal);
      }
    }

    shieldMesh.position.y = 0.94 + Math.sin(time * 2.8) * 0.05;
    shieldMesh.rotation.y = -0.14 + Math.sin(time * 1.6) * 0.1;

    carapaceInst.instanceMatrix.needsUpdate = true;
    chassisInst.instanceMatrix.needsUpdate = true;
    eyeInst.instanceMatrix.needsUpdate = true;
    femurInst.instanceMatrix.needsUpdate = true;
    tibiaInst.instanceMatrix.needsUpdate = true;
  };

  update(0, 0);
  return { group, spiderPositions, triggerHit, update, geometries };
}
