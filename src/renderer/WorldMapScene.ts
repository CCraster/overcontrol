import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DOMAINS } from '../content/domains';
import { THEME_TOKENS } from '../content/themeTokens';
import type { DomainId } from '../content/types';
import { createClusteredPineTree } from './meshes';
import { setupStudioIBL, StylizedPostPipeline } from './postProcess';
import {
  createCanyonRockTexture,
  createGrassTurfTexture,
  createSkyGradientTexture,
  normalMapFromTexture,
} from './textures';
import { createBloomEmissiveMaterial, createToonMaterial } from './toonMaterials';

export interface WorldMapCallbacks {
  onSelectDomain: (id: DomainId) => void;
}

/**
 * 构建有机自然海岸线雕塑海岛基座（彻底告别生硬 6 边形棱柱！）。
 */
function createOrganicIslandGeo(radiusTop: number, radiusBot: number, height: number, seed: number): THREE.CylinderGeometry {
  const geo = new THREE.CylinderGeometry(radiusTop, radiusBot, height, 24, 5);
  const pos = geo.attributes.position!;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.01) continue;
    const ang = Math.atan2(z, x);
    const lobe =
      Math.sin(ang * 3 + seed * 1.9) * 0.12 +
      Math.cos(ang * 5 - seed * 2.4) * 0.07 +
      Math.sin(ang * 2 + seed) * 0.06;
    const terrace = Math.sin((y / Math.max(0.2, height)) * Math.PI * 3 + seed) * 0.03;
    const s = 1 + lobe + terrace;
    pos.setX(i, x * s);
    pos.setZ(i, z * s);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeSolidMesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos: [number, number, number] = [0, 0, 0],
  rot: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.rotation.set(rot[0], rot[1], rot[2]);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * OVERCONTROL v0.4.0 顶级纯代码 3D 微缩世界沙盘主界面：
 * - RoomEnvironment 演播室 IBL + 屏幕空间 Depth+Normal Sobel 细腻 1px 描边 + UnrealBloom 选择性辉光 + AgX 色调映射；
 * - GLSL 实时动画波光海面 Shader（岛周浅水碧绿渐变 + 动态呼吸白浪泡沫 + 阳光波纹闪烁）；
 * - 放缓地平线俯角：顶部稳定呈现清透晴空与飘动柔和积云，10 座浮岛完整落框（含 10 号演进沙盒）；
 * - 有机自然雕塑海岸线岛屿 + 精致圆角烤漆微缩城邦 + 01 号岛解放后实时升起人类蓝黄接管旗标与通航蓝金光带！
 */
export class WorldMapScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pipeline: StylizedPostPipeline;
  private envTex: THREE.Texture;
  private container: HTMLElement;
  private rafId = 0;
  private disposed = false;

  private orbitYaw = 0.14;
  private targetYaw = 0.14;
  private diveProgress = 0;
  private diving = false;
  private diveTarget = new THREE.Vector3(0, 0, 2.3);

  private nodeMeshes = new Map<DomainId, THREE.Group>();
  private liberatedFlags = new Map<DomainId, THREE.Group>();
  private bridgeEnergyLines: Array<{ from: DomainId; mesh: THREE.Mesh }> = [];
  private pickables: THREE.Object3D[] = [];
  private beaconOuter: THREE.Mesh;
  private beaconInner: THREE.Mesh;
  private selectionPin: THREE.Group;
  private singularityHalo: THREE.Mesh | null = null;
  private clouds: THREE.Group[] = [];
  private seaUniforms: { uTime: { value: number }; uIslands: { value: THREE.Vector3[] } };
  private liberatedSet = new Set<DomainId>();
  private selectedId: DomainId = 'domain-01-logistics';

  private pointerDown = false;
  private lastPointerX = 0;
  private downPointerX = 0;
  private downPointerY = 0;
  private raycaster = new THREE.Raycaster();
  private callbacks: WorldMapCallbacks;
  private clock = new THREE.Clock();

  constructor(container: HTMLElement, callbacks: WorldMapCallbacks, ecoMode = false) {
    this.container = container;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({ antialias: ecoMode, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ecoMode ? 1.25 : 2));
    this.renderer.setSize(container.clientWidth || 390, container.clientHeight || 844);
    this.renderer.shadowMap.enabled = !ecoMode;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = createSkyGradientTexture('#529dc0', '#dff0f6', true);
    // 将远景雾推至 34–86，保证全部 10 座浮岛与碧蓝海面 100% 澄澈鲜活无灰白雾感！
    this.scene.fog = new THREE.Fog('#8ccae2', 34, 86);
    this.envTex = setupStudioIBL(this.renderer, this.scene, 0.46);

    // 精准自适应构图：放缓下俯角至 ~14.5°，竖屏与桌面宽屏顶部均稳露清透晴空与飘动积云，10 座浮岛（含左右翼 04/06）完整落框不裁切！
    const initAspect = (container.clientWidth || 390) / Math.max(1, container.clientHeight || 844);
    const isInitPortrait = initAspect < 0.8;
    this.camera = new THREE.PerspectiveCamera(44, initAspect, 0.1, 140);
    this.camera.position.set(0.8, isInitPortrait ? 4.95 : 4.35, isInitPortrait ? 17.6 : 14.8);
    this.camera.lookAt(0, isInitPortrait ? 0.25 : -0.1, -0.35);

    const hemi = new THREE.HemisphereLight('#d6f4ff', '#3a6882', 0.56);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#ffefcc', 2.6);
    sun.position.set(10, 18, 9);
    sun.castShadow = !ecoMode;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -8;
    sun.shadow.camera.right = 8;
    sun.shadow.camera.top = 8;
    sun.shadow.camera.bottom = -8;
    sun.shadow.bias = -0.0004;
    this.scene.add(sun);

    // GLSL 风格化波光海面 Shader（浅水翡翠青渐变 + 环岛动态呼吸白浪泡沫 + 柔和太阳波纹！）
    const islandVecs = DOMAINS.map((d) => new THREE.Vector3(d.mapPos[0], d.mapPos[1], d.order === 1 ? 1.2 : d.order === 9 ? 1.05 : 0.78));
    this.seaUniforms = {
      uTime: { value: 0 },
      uIslands: { value: islandVecs },
    };
    const seaMat = new THREE.ShaderMaterial({
      uniforms: this.seaUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uIslands[10];
        varying vec3 vWorldPos;

        void main() {
          vec2 p = vWorldPos.xz;
          // 查找距离最近岛屿海岸线的距离，驱动浅水青绿渐变与呼吸白浪泡沫
          float minShore = 99.0;
          for (int i = 0; i < 10; i++) {
            float d = length(p - uIslands[i].xy) - uIslands[i].z;
            minShore = min(minShore, d);
          }

          vec3 deepSea = vec3(0.11, 0.42, 0.65);
          vec3 midSea = vec3(0.17, 0.56, 0.76);
          vec3 shallowSea = vec3(0.28, 0.84, 0.86);
          float shallowMask = 1.0 - smoothstep(0.0, 1.5, minShore);
          vec3 col = mix(deepSea, midSea, 0.5 + 0.5 * sin(p.y * 0.25 + p.x * 0.15));
          col = mix(col, shallowSea, shallowMask * 0.9);

          // 风格化自然长波纹与阳光碎鳞（多频旋转错落细波，彻底告别规则正交波点浴帘感！）
          vec2 q1 = vec2(p.x * 0.42 + p.y * 0.12, p.y * 1.95 - p.x * 0.18);
          vec2 q2 = vec2(p.x * 0.68 - p.y * 0.22, p.y * 2.85 + p.x * 0.34);
          float swell = sin(q1.y + sin(q1.x * 2.1 + uTime * 0.75) * 1.6 + uTime * 1.15);
          float ridge = sin(q2.y * 1.3 - cos(q2.x * 1.8 - uTime * 0.9) * 1.3 - uTime * 1.45);
          float crest = smoothstep(0.72, 0.98, swell * 0.58 + ridge * 0.42);
          float ribbon = smoothstep(0.76, 0.96, sin(p.y * 3.6 + sin(p.x * 0.9 + uTime * 0.6) * 2.2 - uTime * 1.1));
          float distFade = 1.0 - smoothstep(10.0, 42.0, length(p));
          col += vec3(0.14, 0.24, 0.28) * crest * distFade * 0.75;
          col += vec3(0.22, 0.28, 0.30) * ribbon * smoothstep(0.25, 0.9, swell) * distFade * 0.42;

          // 海岸线呼吸白浪环
          float waveShift = sin(uTime * 2.2 + p.x * 2.5 + p.y * 2.5) * 0.045;
          float foam1 = smoothstep(0.16, 0.02, abs(minShore - 0.08 + waveShift));
          float foam2 = smoothstep(0.11, 0.02, abs(minShore - 0.28 - waveShift)) * 0.52;
          float foam = clamp(foam1 + foam2, 0.0, 1.0);
          col = mix(col, vec3(0.96, 0.99, 1.0), foam * 0.9);

          // 远方海平线自然柔融进晴空天际雾带，消除硬切线
          float horizonFade = smoothstep(22.0, 74.0, length(p - vec2(0.0, 0.0)));
          col = mix(col, vec3(0.68, 0.85, 0.93), horizonFade * 0.92);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -0.68;
    sea.userData.noOutline = true;
    this.scene.add(sea);

    // 发光安全黄 + 青蓝双层战术脉冲信标环（触发微妙 Bloom！）
    this.beaconOuter = new THREE.Mesh(
      new THREE.RingGeometry(1.18, 1.3, 64),
      new THREE.MeshBasicMaterial({
        color: THEME_TOKENS.overrideCyan,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        toneMapped: false,
      }),
    );
    this.beaconOuter.rotation.x = -Math.PI / 2;
    this.beaconOuter.userData.noOutline = true;

    this.beaconInner = new THREE.Mesh(
      new THREE.RingGeometry(1.0, 1.12, 64),
      new THREE.MeshBasicMaterial({
        color: THEME_TOKENS.safetyYellow,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96,
        toneMapped: false,
      }),
    );
    this.beaconInner.rotation.x = -Math.PI / 2;
    this.beaconInner.userData.noOutline = true;
    this.scene.add(this.beaconOuter, this.beaconInner);

    // 高位垂直战术全息光柱 + 悬空浮动金钻指针（光柱高度贴合各岛实际高度，精准指向目标岛屿绝不串行！）
    this.selectionPin = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: THEME_TOKENS.overrideCyan,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.28, 1.5, 14, 1, true), beamMat);
    beam.position.y = 0.75;
    beam.userData.noOutline = true;
    const pointerMat = createBloomEmissiveMaterial(THEME_TOKENS.safetyYellow, 1.55);
    const pointer = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.4, 4), pointerMat);
    pointer.rotation.x = Math.PI;
    pointer.position.y = 1.62;
    pointer.name = 'pinDiamond';
    const pointerRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.032, 8, 22),
      createBloomEmissiveMaterial(THEME_TOKENS.overrideCyan, 1.65),
    );
    pointerRing.rotation.x = Math.PI / 2;
    pointerRing.position.y = 1.62;
    pointerRing.userData.noOutline = true;
    this.selectionPin.add(beam, pointer, pointerRing);
    this.scene.add(this.selectionPin);

    this.buildDomainNodes();
    this.buildClouds();

    this.pipeline = new StylizedPostPipeline(this.renderer, this.scene, this.camera, {
      ecoMode,
      bloomStrength: 0.24,
      bloomThreshold: 0.96,
      inkOpacity: 0.6,
      fadeStart: 20,
      fadeEnd: 46,
    });

    this.bindEvents();
    this.animate();
  }

  private getBeaconRadiusScale(order: number): number {
    if (order === 1) return 1.24;
    if (order === 9) return 1.14;
    return 0.86;
  }

  private buildDomainNodes(): void {
    const rockTex = createCanyonRockTexture();
    const grassTex = createGrassTurfTexture();
    const rockMat = createToonMaterial('#ffffff', {
      map: rockTex,
      normalMap: normalMapFromTexture(rockTex, 1.5),
      normalScale: 0.65,
      roughness: 0.86,
      clearcoat: 0,
    });
    const grassMat = createToonMaterial('#ffffff', {
      map: grassTex,
      normalMap: normalMapFromTexture(grassTex, 1.1),
      normalScale: 0.4,
      roughness: 0.82,
      clearcoat: 0,
    });
    const whiteMat = createToonMaterial('#f5f8fc', { roughness: 0.18, metalness: 0.06, clearcoat: 0.86, clearcoatRoughness: 0.12 });
    const coolGrayMat = createToonMaterial('#dce4ee', { roughness: 0.28, metalness: 0.12, clearcoat: 0.55 });
    const darkGlassMat = createToonMaterial('#25303f', { roughness: 0.16, metalness: 0.72, clearcoat: 0.9 });
    const steelMat = createToonMaterial('#5c6776', { roughness: 0.34, metalness: 0.7 });
    const yellowMat = createToonMaterial(THEME_TOKENS.safetyYellow, { roughness: 0.32, metalness: 0.14, clearcoat: 0.55 });
    const cobaltMat = createToonMaterial(THEME_TOKENS.cobaltBlue, { roughness: 0.32, metalness: 0.15, clearcoat: 0.52 });
    const redGlowMat = createBloomEmissiveMaterial(THEME_TOKENS.omniLaserRed, 2.2);
    const goldGlowMat = createBloomEmissiveMaterial('#ffd452', 1.6);
    const bridgeDeckMat = createToonMaterial('#dfe5ec', { roughness: 0.55, clearcoat: 0.2 });
    const bridgePierMat = createToonMaterial('#9ca7b4', { roughness: 0.72, clearcoat: 0.08 });

    const domainLookup = new Map(DOMAINS.map((d) => [d.id, d]));

    // 跨海高架桥 + 桥墩 + 动态能量光束（01 解放后转为人类青蓝通航光带！）
    for (const d of DOMAINS) {
      for (const preId of d.prerequisites) {
        const pre = domainLookup.get(preId);
        if (!pre) continue;
        const p1 = new THREE.Vector3(pre.mapPos[0], -0.06, pre.mapPos[1]);
        const p2 = new THREE.Vector3(d.mapPos[0], -0.06, d.mapPos[1]);
        const len = p1.distanceTo(p2);
        const mid = p1.clone().add(p2).multiplyScalar(0.5);

        const bridgeGroup = new THREE.Group();
        bridgeGroup.add(makeSolidMesh(new RoundedBoxGeometry(0.28, 0.09, len, 2, 0.02), bridgeDeckMat));
        for (const t of [-0.24, 0.24]) {
          bridgeGroup.add(makeSolidMesh(new RoundedBoxGeometry(0.14, 0.7, 0.14, 2, 0.02), bridgePierMat, [0, -0.37, len * t]));
        }
        bridgeGroup.position.copy(mid);
        bridgeGroup.lookAt(p2);
        this.scene.add(bridgeGroup);

        const energyLine = new THREE.Mesh(
          new THREE.BoxGeometry(0.055, 0.05, len * 0.94),
          createBloomEmissiveMaterial(THEME_TOKENS.omniLaserRed, 1.9),
        );
        energyLine.position.set(mid.x, mid.y + 0.08, mid.z);
        energyLine.lookAt(p2.x, p2.y + 0.08, p2.z);
        energyLine.userData.noOutline = true;
        this.scene.add(energyLine);
        this.bridgeEnergyLines.push({ from: preId, mesh: energyLine });
      }
    }

    for (const d of DOMAINS) {
      const group = new THREE.Group();
      group.position.set(d.mapPos[0], 0, d.mapPos[1]);
      group.userData = { domainId: d.id };

      if (d.order === 1) {
        // 01 号红土峡谷物流浮岛：雕塑多层赤岩台地 + 衔接外海桥的高架动脉 + 橙色龙门架 + 黄色塔吊 + 仓库集装箱 + 绒球松树林
        group.add(makeSolidMesh(createOrganicIslandGeo(1.16, 0.98, 0.72, 1.2), rockMat, [0, -0.34, 0]));
        group.add(makeSolidMesh(createOrganicIslandGeo(1.18, 1.14, 0.16, 1.2), createToonMaterial('#dda071', { roughness: 0.85, clearcoat: 0 }), [0, 0.05, 0]));
        group.add(makeSolidMesh(createOrganicIslandGeo(0.56, 0.66, 0.36, 2.5), rockMat, [-0.46, 0.26, -0.32]));
        group.add(makeSolidMesh(createOrganicIslandGeo(0.32, 0.44, 0.46, 3.8), rockMat, [-0.52, 0.56, -0.36]));
        group.add(makeSolidMesh(createOrganicIslandGeo(0.26, 0.36, 0.34, 4.9), rockMat, [0.68, 0.25, -0.36]));

        // 跨岛高架公路（精准朝向东北接上通往 03 号岛的跨海桥！）
        const viaduct = new THREE.Group();
        viaduct.add(makeSolidMesh(new RoundedBoxGeometry(2.15, 0.09, 0.36, 2, 0.02), createToonMaterial('#6c7582', { roughness: 0.75, clearcoat: 0.08 })));
        viaduct.add(makeSolidMesh(new THREE.BoxGeometry(2.12, 0.06, 0.04), bridgeDeckMat, [0, 0.06, 0.16]));
        viaduct.add(makeSolidMesh(new THREE.BoxGeometry(2.12, 0.06, 0.04), bridgeDeckMat, [0, 0.06, -0.16]));
        for (const px of [-0.62, 0, 0.62]) {
          viaduct.add(makeSolidMesh(new RoundedBoxGeometry(0.1, 0.26, 0.2, 2, 0.02), bridgePierMat, [px, -0.14, 0]));
        }
        const gantryMat = createToonMaterial('#e07b28', { roughness: 0.38, clearcoat: 0.4 });
        viaduct.add(makeSolidMesh(new RoundedBoxGeometry(0.06, 0.34, 0.06, 2, 0.015), gantryMat, [0.16, 0.2, 0.18]));
        viaduct.add(makeSolidMesh(new RoundedBoxGeometry(0.06, 0.34, 0.06, 2, 0.015), gantryMat, [0.16, 0.2, -0.18]));
        viaduct.add(makeSolidMesh(new RoundedBoxGeometry(0.08, 0.06, 0.46, 2, 0.015), gantryMat, [0.16, 0.36, 0]));
        viaduct.position.set(0.08, 0.25, -0.05);
        viaduct.rotation.y = 0.56;
        group.add(viaduct);

        // 安全黄工地塔吊
        const crane = new THREE.Group();
        crane.add(makeSolidMesh(new RoundedBoxGeometry(0.085, 0.6, 0.085, 2, 0.02), yellowMat, [0, 0.3, 0]));
        crane.add(makeSolidMesh(new RoundedBoxGeometry(0.14, 0.12, 0.14, 2, 0.025), darkGlassMat, [0, 0.56, 0]));
        crane.add(makeSolidMesh(new RoundedBoxGeometry(0.64, 0.06, 0.075, 2, 0.015), yellowMat, [-0.14, 0.63, 0]));
        crane.add(makeSolidMesh(new RoundedBoxGeometry(0.14, 0.1, 0.12, 2, 0.02), steelMat, [0.16, 0.61, 0]));
        crane.position.set(0.38, 0.12, 0.44);
        crane.rotation.y = -0.35;
        group.add(crane);

        // 仓库与双色微收集装箱
        group.add(makeSolidMesh(new RoundedBoxGeometry(0.34, 0.18, 0.24, 3, 0.03), coolGrayMat, [0.62, 0.21, 0.32]));
        group.add(makeSolidMesh(new RoundedBoxGeometry(0.19, 0.11, 0.11, 2, 0.02), cobaltMat, [0.14, 0.17, 0.58]));
        group.add(makeSolidMesh(new RoundedBoxGeometry(0.19, 0.11, 0.11, 2, 0.02), createToonMaterial(THEME_TOKENS.coneOrange), [0.54, 0.17, 0.54]));

        // 7 棵柔和团簇松树
        for (const [tx, ty, tz, ts] of [
          [-0.78, 0.12, 0.26, 0.19],
          [-0.52, 0.12, 0.52, 0.17],
          [-0.18, 0.12, 0.68, 0.16],
          [-0.22, 0.42, -0.46, 0.17],
          [-0.76, 0.42, -0.18, 0.16],
          [0.72, 0.12, -0.05, 0.18],
          [0.42, 0.12, -0.62, 0.16],
        ] as const) {
          const p = createClusteredPineTree(tx * 13 + tz * 7, ts);
          p.position.set(tx, ty, tz);
          group.add(p);
        }

        // 解放后的「人类夺回蓝黄信号塔与飘扬旗标」（初始隐藏，通关 01 区后实时亮起！）
        const flagGroup = new THREE.Group();
        flagGroup.add(makeSolidMesh(new THREE.CylinderGeometry(0.025, 0.03, 0.85, 8), steelMat, [-0.52, 1.18, -0.36]));
        flagGroup.add(makeSolidMesh(new RoundedBoxGeometry(0.36, 0.22, 0.04, 2, 0.01), cobaltMat, [-0.34, 1.48, -0.36]));
        flagGroup.add(makeSolidMesh(new RoundedBoxGeometry(0.24, 0.07, 0.05, 2, 0.01), yellowMat, [-0.34, 1.48, -0.36]));
        flagGroup.add(makeSolidMesh(new THREE.SphereGeometry(0.06, 10, 8), createBloomEmissiveMaterial('#3be2ff', 2.2), [-0.52, 1.64, -0.36]));
        flagGroup.visible = false;
        group.add(flagGroup);
        this.liberatedFlags.set(d.id, flagGroup);

        const pickMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.0, 1.1, 12), new THREE.MeshBasicMaterial({ visible: false }));
        pickMesh.userData = { domainId: d.id, noOutline: true };
        group.add(pickMesh);
        this.pickables.push(pickMesh);
      } else if (d.order === 9) {
        // 09 号 OMNI 奇点圣殿：雕塑岩基 + 绿坡 + 双层白金台阶 + 圆角双翼尖塔 + 辉光赤红奇点环
        group.add(makeSolidMesh(createOrganicIslandGeo(1.0, 0.84, 0.68, 9.1), rockMat, [0, -0.34, 0]));
        group.add(makeSolidMesh(createOrganicIslandGeo(1.02, 0.98, 0.12, 9.1), grassMat, [0, 0.04, 0]));
        group.add(makeSolidMesh(new THREE.CylinderGeometry(0.78, 0.88, 0.18, 16), whiteMat, [0, 0.16, 0]));
        group.add(makeSolidMesh(new THREE.CylinderGeometry(0.6, 0.7, 0.18, 16), yellowMat, [0, 0.33, 0]));

        group.add(makeSolidMesh(new RoundedBoxGeometry(0.26, 1.78, 0.3, 4, 0.06), whiteMat, [-0.21, 1.26, 0], [0, 0, -0.06]));
        group.add(makeSolidMesh(new RoundedBoxGeometry(0.26, 1.78, 0.3, 4, 0.06), whiteMat, [0.21, 1.26, 0], [0, 0, 0.06]));
        group.add(makeSolidMesh(new RoundedBoxGeometry(0.14, 1.4, 0.18, 3, 0.04), goldGlowMat, [0, 1.1, 0]));

        for (const [bx, bz] of [
          [-0.56, 0.28],
          [0.56, 0.28],
          [-0.56, -0.28],
          [0.56, -0.28],
        ] as const) {
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.16, 0.62, 0.16, 3, 0.03), whiteMat, [bx, 0.54, bz]));
        }

        const redHalo = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.052, 12, 42), redGlowMat);
        redHalo.rotation.x = Math.PI / 2;
        redHalo.position.y = 1.52;
        redHalo.userData.noOutline = true;
        this.singularityHalo = redHalo;
        group.add(redHalo);

        const pickMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 0.9, 2.0, 12), new THREE.MeshBasicMaterial({ visible: false }));
        pickMesh.userData = { domainId: d.id, noOutline: true };
        group.add(pickMesh);
        this.pickables.push(pickMesh);
      } else {
        // 02–08 & 10 号严格 1:1 匹配 domains.ts 档案设定的专属微缩地标！
        const cyanGlowMat = createBloomEmissiveMaterial('#3be2ff', 1.9);
        const amberGlowMat = createBloomEmissiveMaterial('#ff9c38', 1.9);
        const furnaceMat = createToonMaterial('#47403e', { roughness: 0.78, metalness: 0.25, clearcoat: 0.12 });
        const rustMat = createToonMaterial('#c45b3b', { roughness: 0.46, metalness: 0.28, clearcoat: 0.24 });
        const burgundyMat = createToonMaterial('#7c2c3c', { roughness: 0.42, metalness: 0.12, clearcoat: 0.45 });
        const champagneMat = createToonMaterial('#e4c686', { roughness: 0.26, metalness: 0.48, clearcoat: 0.65 });

        if (d.order === 2) {
          // 02 巨涡能源大坝（VOLT-02）：蓝灰弧形水电大坝 + 双冷却塔 + 青蓝/金高压特斯拉线圈
          group.add(makeSolidMesh(createOrganicIslandGeo(0.76, 0.64, 0.62, 2.7), createToonMaterial('#6b7e8c', { roughness: 0.7 }), [0, -0.31, 0]));
          group.add(makeSolidMesh(createOrganicIslandGeo(0.74, 0.76, 0.09, 2.7), coolGrayMat, [0, 0.03, 0]));
          for (const tx of [-0.24, 0.22]) {
            group.add(makeSolidMesh(new THREE.CylinderGeometry(0.14, 0.21, 0.66, 14), whiteMat, [tx, 0.4, -0.08]));
            group.add(makeSolidMesh(new THREE.TorusGeometry(0.15, 0.025, 8, 16), cyanGlowMat, [tx, 0.74, -0.08], [Math.PI / 2, 0, 0]));
          }
          group.add(makeSolidMesh(new THREE.CylinderGeometry(0.045, 0.065, 0.56, 8), steelMat, [0, 0.36, 0.28]));
          group.add(makeSolidMesh(new THREE.SphereGeometry(0.12, 12, 10), amberGlowMat, [0, 0.68, 0.28]));
        } else if (d.order === 3) {
          // 03 精密装配高架（FORGE-03）：铁锈红与钛灰高架厂区 + 安全黄龙门重工吊架 + 装配母舱
          group.add(makeSolidMesh(createOrganicIslandGeo(0.76, 0.64, 0.62, 3.7), rustMat, [0, -0.31, 0]));
          group.add(makeSolidMesh(createOrganicIslandGeo(0.74, 0.76, 0.09, 3.7), coolGrayMat, [0, 0.03, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.12, 0.78, 0.14, 2, 0.025), yellowMat, [-0.29, 0.46, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.12, 0.78, 0.14, 2, 0.025), yellowMat, [0.29, 0.46, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.8, 0.13, 0.2, 2, 0.03), darkGlassMat, [0, 0.86, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.36, 0.34, 0.38, 3, 0.05), steelMat, [0, 0.25, -0.06]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.24, 0.14, 0.4, 2, 0.02), amberGlowMat, [0, 0.27, -0.06]));
        } else if (d.order === 4) {
          // 04 梯田生态穹顶（FLORA-04）：翠绿阶梯梯田 + 瓷白玻璃生态温室穹顶 + 青绿水培光环
          group.add(makeSolidMesh(createOrganicIslandGeo(0.76, 0.64, 0.62, 4.7), createToonMaterial('#6b9b64', { roughness: 0.8 }), [0, -0.31, 0]));
          group.add(makeSolidMesh(createOrganicIslandGeo(0.74, 0.76, 0.1, 4.7), grassMat, [0, 0.04, 0]));
          group.add(makeSolidMesh(new THREE.CylinderGeometry(0.48, 0.56, 0.16, 16), grassMat, [0, 0.16, 0]));
          group.add(makeSolidMesh(new THREE.SphereGeometry(0.38, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), whiteMat, [0, 0.24, 0]));
          group.add(makeSolidMesh(new THREE.TorusGeometry(0.38, 0.036, 8, 22), cyanGlowMat, [0, 0.25, 0], [Math.PI / 2, 0, 0]));
          const miniTree = createClusteredPineTree(4.4, 0.16);
          miniTree.position.set(-0.36, 0.14, 0.28);
          group.add(miniTree);
        } else if (d.order === 5) {
          // 05 熔炉消防栈桥（SAFE-05）：深炭石高桥基座 + 双熔炉烟囱 + 炽橙隔离炉心
          group.add(makeSolidMesh(createOrganicIslandGeo(0.76, 0.64, 0.62, 5.7), furnaceMat, [0, -0.31, 0]));
          group.add(makeSolidMesh(createOrganicIslandGeo(0.74, 0.76, 0.09, 5.7), steelMat, [0, 0.03, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.56, 0.34, 0.44, 3, 0.06), furnaceMat, [0, 0.25, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.42, 0.16, 0.48, 2, 0.03), amberGlowMat, [0, 0.26, 0]));
          group.add(makeSolidMesh(new THREE.CylinderGeometry(0.11, 0.14, 0.58, 12), darkGlassMat, [-0.18, 0.64, -0.06]));
          group.add(makeSolidMesh(new THREE.CylinderGeometry(0.09, 0.12, 0.46, 12), darkGlassMat, [0.18, 0.58, -0.06]));
          group.add(makeSolidMesh(new THREE.TorusGeometry(0.12, 0.025, 8, 16), redGlowMat, [-0.18, 0.92, -0.06], [Math.PI / 2, 0, 0]));
        } else if (d.order === 6) {
          // 06 无菌医疗连廊（VITAL-06）：洁白无菌十字诊疗馆 + 悬浮青翠生命脉冲环
          group.add(makeSolidMesh(createOrganicIslandGeo(0.76, 0.64, 0.62, 6.7), coolGrayMat, [0, -0.31, 0]));
          group.add(makeSolidMesh(createOrganicIslandGeo(0.74, 0.76, 0.09, 6.7), whiteMat, [0, 0.03, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.7, 0.28, 0.24, 4, 0.05), whiteMat, [0, 0.22, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.24, 0.28, 0.7, 4, 0.05), whiteMat, [0, 0.22, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.34, 0.46, 0.34, 4, 0.06), coolGrayMat, [0, 0.54, 0]));
          group.add(makeSolidMesh(new THREE.TorusGeometry(0.35, 0.034, 8, 22), cyanGlowMat, [0, 0.74, 0], [Math.PI / 2, 0, 0]));
        } else if (d.order === 7) {
          // 07 标准审美剧场（MUSE-07）：酒红金边古典阶梯剧场 + 聚光拱门 + 浮空舞台星芒
          group.add(makeSolidMesh(createOrganicIslandGeo(0.76, 0.64, 0.62, 7.7), burgundyMat, [0, -0.31, 0]));
          group.add(makeSolidMesh(createOrganicIslandGeo(0.74, 0.76, 0.09, 7.7), champagneMat, [0, 0.03, 0]));
          group.add(makeSolidMesh(new THREE.CylinderGeometry(0.5, 0.56, 0.22, 12), burgundyMat, [0, 0.18, 0]));
          group.add(makeSolidMesh(new THREE.CylinderGeometry(0.34, 0.4, 0.2, 12), whiteMat, [0, 0.36, 0]));
          group.add(makeSolidMesh(new THREE.TorusGeometry(0.36, 0.048, 10, 22, Math.PI), champagneMat, [0, 0.44, -0.08]));
          group.add(makeSolidMesh(new THREE.OctahedronGeometry(0.18, 0), goldGlowMat, [0, 0.74, 0]));
        } else if (d.order === 8) {
          // 08 云端金融天桥（QUANT-08）：香槟金与黑钛玻璃阶梯预测塔群 + 悬空金色赔率环
          group.add(makeSolidMesh(createOrganicIslandGeo(0.76, 0.64, 0.62, 8.7), coolGrayMat, [0, -0.31, 0]));
          group.add(makeSolidMesh(createOrganicIslandGeo(0.74, 0.76, 0.09, 8.7), champagneMat, [0, 0.03, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.6, 0.18, 0.6, 3, 0.04), darkGlassMat, [0, 0.16, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.4, 0.24, 0.4, 3, 0.04), whiteMat, [0, 0.36, 0]));
          group.add(makeSolidMesh(new RoundedBoxGeometry(0.24, 0.74, 0.24, 3, 0.04), champagneMat, [0, 0.82, 0]));
          group.add(makeSolidMesh(new THREE.TorusGeometry(0.3, 0.034, 8, 20), goldGlowMat, [0, 0.96, 0], [Math.PI / 2.6, 0.3, 0]));
        } else {
          // 10 无限演进沙盒（PATCH v10.x）：阶梯黑钛核心 + 双交错黄铜/青蓝星盘陀螺环
          group.add(makeSolidMesh(createOrganicIslandGeo(0.74, 0.62, 0.62, 10.7), coolGrayMat, [0, -0.31, 0]));
          group.add(makeSolidMesh(createOrganicIslandGeo(0.72, 0.74, 0.09, 10.7), whiteMat, [0, 0.03, 0]));
          group.add(makeSolidMesh(new THREE.CylinderGeometry(0.36, 0.48, 0.26, 12), darkGlassMat, [0, 0.2, 0]));
          group.add(makeSolidMesh(new THREE.OctahedronGeometry(0.22, 0), cyanGlowMat, [0, 0.68, 0]));
          group.add(makeSolidMesh(new THREE.TorusGeometry(0.42, 0.034, 8, 24), goldGlowMat, [0, 0.68, 0], [Math.PI / 3, 0.5, 0]));
          group.add(makeSolidMesh(new THREE.TorusGeometry(0.32, 0.028, 8, 22), cyanGlowMat, [0, 0.68, 0], [-Math.PI / 4, -0.4, 0]));
        }

        const redGrid = new THREE.Mesh(
          new THREE.RingGeometry(0.52, 0.58, 24),
          new THREE.MeshBasicMaterial({ color: THEME_TOKENS.omniLaserRed, side: THREE.DoubleSide, toneMapped: false }),
        );
        redGrid.rotation.x = -Math.PI / 2;
        redGrid.position.y = 0.09;
        redGrid.name = 'aiGrid';
        redGrid.userData.noOutline = true;
        group.add(redGrid);

        const pickMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.7, 1.25, 10), new THREE.MeshBasicMaterial({ visible: false }));
        pickMesh.userData = { domainId: d.id, noOutline: true };
        group.add(pickMesh);
        this.pickables.push(pickMesh);
      }

      this.scene.add(group);
      this.nodeMeshes.set(d.id, group);
    }
  }

  private buildClouds(): void {
    // 飘浮在远方高空地平线的轻盈暖白积云（绝不贴在海面像大石头！）
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: 0.92,
    });
    const specs: Array<[number, number, number, number]> = [
      [-6.8, 4.4, -14.5, 0.78],
      [6.4, 4.9, -15.5, 0.85],
      [-2.0, 5.4, -17.0, 0.68],
      [2.8, 4.1, -13.0, 0.58],
    ];
    for (const [cx, cy, cz, s] of specs) {
      const g = new THREE.Group();
      const m1 = new THREE.Mesh(new THREE.SphereGeometry(s, 12, 10), cloudMat);
      const m2 = new THREE.Mesh(new THREE.SphereGeometry(s * 0.74, 12, 10), cloudMat);
      m2.position.set(s * 0.78, -0.06, 0.08);
      const m3 = new THREE.Mesh(new THREE.SphereGeometry(s * 0.66, 12, 10), cloudMat);
      m3.position.set(-s * 0.72, -0.08, -0.06);
      m1.userData.noOutline = true;
      m2.userData.noOutline = true;
      m3.userData.noOutline = true;
      g.add(m1, m2, m3);
      g.scale.set(1.45, 0.56, 0.85);
      g.position.set(cx, cy, cz);
      g.userData.noOutline = true;
      this.scene.add(g);
      this.clouds.push(g);
    }
  }

  updateState(liberated: DomainId[], selectedId: DomainId): void {
    this.liberatedSet = new Set(liberated);
    this.selectedId = selectedId;

    for (const d of DOMAINS) {
      const g = this.nodeMeshes.get(d.id);
      if (!g) continue;
      const isLib = this.liberatedSet.has(d.id);
      const aiGrid = g.getObjectByName('aiGrid') as THREE.Mesh | undefined;
      if (aiGrid) {
        (aiGrid.material as THREE.MeshBasicMaterial).color.set(
          isLib ? THEME_TOKENS.protocolGreen : THEME_TOKENS.omniLaserRed,
        );
      }
      const flag = this.liberatedFlags.get(d.id);
      if (flag) {
        flag.visible = isLib;
      }

      if (d.id === selectedId) {
        const s = this.getBeaconRadiusScale(d.order);
        this.beaconOuter.position.set(d.mapPos[0], -0.44, d.mapPos[1]);
        this.beaconInner.position.set(d.mapPos[0], -0.41, d.mapPos[1]);
        this.beaconOuter.scale.setScalar(s);
        this.beaconInner.scale.setScalar(s);
        const pinBaseY = d.order === 9 ? 1.55 : d.order === 1 ? 0.15 : 0.32;
        this.selectionPin.position.set(d.mapPos[0], pinBaseY, d.mapPos[1]);
        this.targetYaw = Math.max(-0.34, Math.min(0.34, -d.mapPos[0] * 0.08 + 0.08));
        this.diveTarget.set(d.mapPos[0], 0.2, d.mapPos[1]);
      }
    }

    // 解放某座浮岛后，其通往相邻浮岛的红色 AI 封锁线转为清澈人类通航蓝光带！
    for (const line of this.bridgeEnergyLines) {
      const unlocked = this.liberatedSet.has(line.from);
      const mat = line.mesh.material as THREE.MeshStandardMaterial;
      const hex = unlocked ? THEME_TOKENS.overrideCyan : THEME_TOKENS.omniLaserRed;
      mat.color.set(hex);
      mat.emissive.set(hex);
    }
  }

  triggerDive(onDone: () => void): void {
    if (this.diving) return;
    this.diving = true;
    this.diveProgress = 0;
    window.setTimeout(onDone, 390);
  }

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDown = true;
    this.lastPointerX = e.clientX;
    this.downPointerX = e.clientX;
    this.downPointerY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.pointerDown) return;
    const dx = e.clientX - this.lastPointerX;
    this.lastPointerX = e.clientX;
    this.targetYaw = Math.max(-0.52, Math.min(0.52, this.targetYaw - dx * 0.0045));
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    if (Math.hypot(e.clientX - this.downPointerX, e.clientY - this.downPointerY) < 10) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(ndc, this.camera);
      const hits = this.raycaster.intersectObjects(this.pickables, false);
      const hitDomain = hits[0]?.object.userData?.domainId as DomainId | undefined;
      if (hitDomain) {
        this.callbacks.onSelectDomain(hitDomain);
      }
    }
  };

  private onResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || 390;
    const h = Math.max(1, this.container.clientHeight || 844);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.pipeline.resize(w, h);
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('resize', this.onResize);
  }

  private animate = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    this.seaUniforms.uTime.value = t;

    this.orbitYaw += (this.targetYaw - this.orbitYaw) * Math.min(1, dt * 6);
    if (this.diving) {
      this.diveProgress = Math.min(1, this.diveProgress + dt * 2.7);
    }

    const ease = this.diveProgress * this.diveProgress * (3 - 2 * this.diveProgress);
    const isPortrait = this.camera.aspect < 0.8;
    const baseRadius = (isPortrait ? 17.6 : 14.8) * (1 - ease * 0.68);
    const camX = Math.sin(this.orbitYaw) * baseRadius + this.diveTarget.x * ease;
    const camZ = Math.cos(this.orbitYaw) * baseRadius + this.diveTarget.z * ease;
    const baseCamY = isPortrait ? 4.95 : 4.35;
    const camY = baseCamY * (1 - ease * 0.68) + 0.45 * ease;
    const baseLookY = isPortrait ? 0.25 : -0.1;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(
      this.diveTarget.x * ease,
      baseLookY * (1 - ease) + ease * 0.2,
      -0.35 * (1 - ease) + this.diveTarget.z * ease,
    );

    const pulse = 1 + Math.sin(t * 4.0) * 0.05;
    const selectedOrder = DOMAINS.find((d) => d.id === this.selectedId)?.order ?? 1;
    const baseScale = this.getBeaconRadiusScale(selectedOrder);
    this.beaconOuter.scale.setScalar(baseScale * pulse);
    this.beaconInner.scale.setScalar(baseScale * (1 + Math.cos(t * 4.0) * 0.035));

    const pinDiamond = this.selectionPin.getObjectByName('pinDiamond');
    if (pinDiamond) {
      pinDiamond.position.y = 1.62 + Math.sin(t * 3.8) * 0.12;
      pinDiamond.rotation.y = t * 1.9;
    }

    if (this.singularityHalo) {
      this.singularityHalo.rotation.z = t * 1.1;
      this.singularityHalo.position.y = 1.52 + Math.sin(t * 2.2) * 0.07;
    }

    for (const d of DOMAINS) {
      const g = this.nodeMeshes.get(d.id);
      if (!g) continue;
      g.position.y = Math.sin(t * 1.3 + d.order * 0.7) * 0.03 + (d.id === this.selectedId ? 0.08 : 0);
    }
    for (let i = 0; i < this.clouds.length; i += 1) {
      const c = this.clouds[i]!;
      c.position.x += Math.sin(t * 0.25 + i) * 0.002;
    }

    this.pipeline.render();
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);
    this.pipeline.dispose();
    this.envTex.dispose();
    this.renderer.dispose();
    if (dom.parentNode) {
      dom.parentNode.removeChild(dom);
    }
  }
}
