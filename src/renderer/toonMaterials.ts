import * as THREE from 'three';

let sharedInkMat: THREE.MeshBasicMaterial | null = null;

export function getInkOutlineMaterial(): THREE.MeshBasicMaterial {
  if (sharedInkMat) return sharedInkMat;
  sharedInkMat = new THREE.MeshBasicMaterial({
    color: '#1e2533',
    side: THREE.BackSide,
  });
  return sharedInkMat;
}

export interface StylizedMatOptions {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  normalScale?: number;
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  vertexColors?: boolean;
  flatShading?: boolean;
  envMapIntensity?: number;
}

/**
 * 顶级潮玩手办 / 烤漆瓷白 / 工业拉丝金属 PBR 材质工厂（配合 PMREM RoomEnvironment + AgX + Sobel 屏幕描边）：
 * 彻底告别廉价纯色塑料，每块装甲与场景部件都能自然承接天光反射、倒角清漆高光与法线凹凸质感。
 */
export function createToonMaterial(hex: string, opts: StylizedMatOptions = {}): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: hex,
    map: opts.map ?? null,
    normalMap: opts.normalMap ?? null,
    normalScale: new THREE.Vector2(opts.normalScale ?? 0.55, opts.normalScale ?? 0.55),
    roughness: opts.roughness ?? 0.42,
    metalness: opts.metalness ?? 0.12,
    clearcoat: opts.clearcoat ?? 0.25,
    clearcoatRoughness: opts.clearcoatRoughness ?? 0.28,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : new THREE.Color('#000000'),
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    vertexColors: opts.vertexColors ?? false,
    flatShading: opts.flatShading ?? false,
    envMapIntensity: opts.envMapIntensity ?? 1.0,
  });
  return mat;
}

/**
 * 创建高能自发光材质（HDR 强度 > 1.0，自动触发 UnrealBloomPass 选择性电影级辉光！）。
 */
export function createBloomEmissiveMaterial(hex: string, intensity = 2.1): THREE.MeshStandardMaterial {
  const col = new THREE.Color(hex);
  return new THREE.MeshStandardMaterial({
    color: col,
    emissive: col,
    emissiveIntensity: intensity,
    roughness: 0.2,
    metalness: 0.0,
    toneMapped: false,
  });
}

/**
 * 创建带真实阴影投射与接收的精致网格（全场景由屏幕空间 Depth+Normal Sobel 描边统一勾线，绝不再套脏胖黑壳或线框！）。
 */
export function createOutlinedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  _outlineScale = 1.0,
  _hardEdges = false,
): THREE.Mesh {
  const main = new THREE.Mesh(geometry, material);
  main.castShadow = true;
  main.receiveShadow = true;
  return main;
}
