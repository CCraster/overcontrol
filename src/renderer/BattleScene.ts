import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { WEAPONS } from '../content/blueprints';
import { LOGISTICS_PALETTE, THEME_TOKENS } from '../content/themeTokens';
import type { EnemyEntity, GateEntity, PropEntity, SimEvent, SimSnapshot } from '../engine/types';
import {
  createAiDroneRig,
  createAiHeavyMechRig,
  createAiShieldbotRig,
  createArticulatedMech,
  createArticulatedTrooper,
  createAutoTurretMesh,
  createBarricadeMesh,
  createCapacitorRig,
  createDetailedCliffCluster,
  createDetailedRoute01Boss,
  createFuelBarrelMesh,
  createLogisticsGantry,
  createWeaponCrateMesh,
  type ArticulatedMechRig,
  type ArticulatedTrooperRig,
  type EnemyVisualRig,
  type GantryBundle,
} from './meshes';
import { setupStudioIBL, StylizedPostPipeline } from './postProcess';
import {
  createCanyonRockTexture,
  createCrateBadgeTexture,
  createCraterTexture,
  createGateFaceTexture,
  createHitStarTexture,
  createMuzzleFlashTexture,
  createRoadSignTexture,
  createRoadTexture,
  createShield403Texture,
  createSkyGradientTexture,
  normalMapFromTexture,
} from './textures';
import { createBloomEmissiveMaterial, createToonMaterial } from './toonMaterials';

export interface FloatingDamagePop {
  id: number;
  xPct: number;
  yPct: number;
  text: string;
  crit: boolean;
  shielded: boolean;
}

export interface ActionBannerEvent {
  id: number;
  title: string;
  subtitle: string;
  tone: 'override' | 'mech' | 'drift' | 'crush';
}

export interface BattleVisualCallbacks {
  onCallout?: (banner: ActionBannerEvent) => void;
  onDamagePop?: (pop: FloatingDamagePop) => void;
}

interface GateMeshBundle {
  group: THREE.Group;
  pane: THREE.Mesh;
  topLed: THREE.Mesh;
  lastKey: string;
}

interface PropMeshBundle {
  group: THREE.Group;
  hpBar?: THREE.Mesh;
  topGun?: THREE.Object3D;
}

interface SceneryChunkBundle {
  group: THREE.Group;
  leftCliff: THREE.Group;
  rightCliff: THREE.Group;
  signGroup?: THREE.Group;
  signSide?: -1 | 1;
}

interface DebrisParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  maxLife: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  bounces: boolean;
  color: THREE.Color;
}

interface CraterDecal {
  mesh: THREE.Mesh;
  z: number;
}

interface VolumetricBolt {
  group: THREE.Group;
  life: number;
  maxLife: number;
}

interface SpriteFlash {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  grow: boolean;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxRadius: number;
}

interface TrafficCone {
  group: THREE.Group;
  baseX: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotSpeed: number;
  launched: boolean;
}

const MAX_BULLETS = 260;
const MAX_PARTICLES = 260;

/**
 * OVERCONTROL v0.4.0 顶级纯代码风格化 3D 战场渲染器：
 * - RoomEnvironment 演播室 IBL + AgX 电影级色调映射 + EffectComposer（屏幕空间 Depth+Normal Sobel 1px 温润描边 + UnrealBloom 选择性辉光）；
 * - 英雄低仰角透视构图：顶部稳定露出 25% 晴朗积云蓝天与暖金地平线 + 桥塔悬挂瓦楞集装箱剪影，桌面宽屏彻底消除地板裁切穿帮；
 * - 真实骨骼动画小队：1–12 人 1:1 真实双腿迈步 + 最多 3 台圆角烤漆蓝金机甲（六管加特林实转、严格护栏内缩留空绝不穿模）；
 * - 动态 3 车道桥塔/路牌/悬崖联动外移 + 立体体积电弧 + 节流散落伤害浮字 + 左对齐军火箱血条武器奖牌 + 3D 前置青蓝防撞盾杠！
 */
export class BattleScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pipeline: StylizedPostPipeline;
  private envTex: THREE.Texture;
  private container: HTMLElement;
  private ecoMode: boolean;
  private callbacks: BattleVisualCallbacks;

  private roadMesh!: THREE.Mesh;
  private roadTex2!: THREE.CanvasTexture;
  private roadTex3!: THREE.CanvasTexture;
  private roadNorm2!: THREE.CanvasTexture;
  private roadNorm3!: THREE.CanvasTexture;
  private currentRoadLaneCount: 2 | 3 = 2;
  private leftRail!: THREE.Group;
  private rightRail!: THREE.Group;
  private leftMonorail!: THREE.Mesh;
  private rightMonorail!: THREE.Mesh;
  private sceneryChunks: SceneryChunkBundle[] = [];
  private gantryChunks: GantryBundle[] = [];
  private cones: TrafficCone[] = [];
  private currentRoadHalfW = 3.6;

  // 真实分层骨骼手办池（彻底告别僵硬合并积木！）
  private engineerRigs: ArticulatedTrooperRig[] = [];
  private courierRigs: ArticulatedTrooperRig[] = [];
  private mechRigs: ArticulatedMechRig[] = [];
  private frontShieldBumper!: THREE.Group;

  // 活跃敌军手办映射（含旋翼实转、挤压击退与受击闪白）
  private enemyRigs = new Map<number, EnemyVisualRig>();
  private enemyKnockback = new Map<number, number>();
  private enemySquash = new Map<number, number>();

  private bulletInst!: THREE.InstancedMesh;
  private bulletHaloInst!: THREE.InstancedMesh;
  private particleInst!: THREE.InstancedMesh;

  private gateBundles = new Map<number, GateMeshBundle>();
  private propBundles = new Map<number, PropMeshBundle>();
  private turretMeshes = new Map<number, THREE.Group>();
  private warningMeshes = new Map<number, THREE.Mesh>();

  private bossGroup!: THREE.Group;
  private bossShieldMesh!: THREE.Mesh;
  private bossCoreMesh!: THREE.Mesh;
  private bossScannerCone!: THREE.Mesh;
  private bossRadarGroup!: THREE.Group;
  private bossDoorLeft!: THREE.Object3D;
  private bossDoorRight!: THREE.Object3D;

  private particles: DebrisParticle[] = [];
  private craters: CraterDecal[] = [];
  private bolts: VolumetricBolt[] = [];
  private spriteFlashes: SpriteFlash[] = [];
  private shockwaves: ShockwaveRing[] = [];

  private craterTex: THREE.CanvasTexture;
  private muzzleTex: THREE.CanvasTexture;
  private hitStarTex: THREE.CanvasTexture;
  private shieldTex: THREE.CanvasTexture;
  private crateBadgeCache = new Map<string, THREE.CanvasTexture>();

  private shakeStrength = 0;
  private camZoomBoost = 0;
  private hitstopTimer = 0;
  private recoilKick = 0;
  private gatlingSpinVel = 4;
  private animTime = 0;
  private prevScrollDist = 0;
  private popSeq = 1;
  private lastNormalPopMs = 0;
  private lastShieldPopMs = 0;

  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private tmpVec = new THREE.Vector3();
  private disposed = false;

  constructor(container: HTMLElement, ecoMode = false, callbacks: BattleVisualCallbacks = {}) {
    this.container = container;
    this.ecoMode = ecoMode;
    this.callbacks = callbacks;

    this.craterTex = createCraterTexture();
    this.muzzleTex = createMuzzleFlashTexture();
    this.hitStarTex = createHitStarTexture();
    this.shieldTex = createShield403Texture();

    this.renderer = new THREE.WebGLRenderer({
      antialias: ecoMode,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ecoMode ? 1.25 : 2));
    this.renderer.setSize(container.clientWidth || 390, container.clientHeight || 844);
    this.renderer.shadowMap.enabled = !ecoMode;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = createSkyGradientTexture(LOGISTICS_PALETTE.skyTop, LOGISTICS_PALETTE.skyBottom, true);
    // 线性远景晴空暖雾：近中景 100% 通透高对比，仅最远端地平线自然融入晴空
    this.scene.fog = new THREE.Fog('#cde2ef', 74, 198);
    this.envTex = setupStudioIBL(this.renderer, this.scene, 0.44);

    this.camera = new THREE.PerspectiveCamera(
      48,
      (container.clientWidth || 390) / Math.max(1, container.clientHeight || 844),
      0.2,
      240,
    );
    this.camera.position.set(0, 8.8, 15.6);
    this.camera.lookAt(0, 2.55, -21.0);

    this.setupLights();
    this.buildBridgeAndLogisticsScenery();
    this.buildSquadRigs();
    this.buildBulletAndParticlePools();
    this.buildBossModel();
    this.buildTrafficCones();

    this.pipeline = new StylizedPostPipeline(this.renderer, this.scene, this.camera, {
      ecoMode,
      bloomStrength: 0.24,
      bloomThreshold: 0.96,
      inkOpacity: 0.64,
      fadeStart: 48,
      fadeEnd: 145,
    });

    window.addEventListener('resize', this.onResize);
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight('#c8ebff', '#5d4354', 0.54);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#ffefcc', 2.55);
    sun.position.set(16, 26, 12);
    sun.castShadow = !this.ecoMode;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 96;
    sun.shadow.camera.left = -16;
    sun.shadow.camera.right = 16;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -48;
    sun.shadow.bias = -0.0004;
    this.scene.add(sun);

    const skyRim = new THREE.DirectionalLight('#62bdf5', 0.72);
    skyRim.position.set(-18, 12, -26);
    this.scene.add(skyRim);
  }

  private buildBridgeAndLogisticsScenery(): void {
    this.roadTex2 = createRoadTexture(2);
    this.roadTex2.repeat.set(1, 14);
    this.roadNorm2 = normalMapFromTexture(this.roadTex2, 1.5);
    this.roadTex3 = createRoadTexture(3);
    this.roadTex3.repeat.set(1, 14);
    this.roadNorm3 = normalMapFromTexture(this.roadTex3, 1.5);

    const roadMat = new THREE.MeshStandardMaterial({
      map: this.roadTex2,
      normalMap: this.roadNorm2,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 0.7,
    });
    this.roadMesh = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.76, 185), roadMat);
    this.roadMesh.position.set(0, -0.38, -68);
    this.roadMesh.receiveShadow = true;
    this.scene.add(this.roadMesh);

    this.leftRail = this.createConcreteGuardRail(-1);
    this.rightRail = this.createConcreteGuardRail(1);
    this.leftRail.position.x = -3.82;
    this.rightRail.position.x = 3.82;
    this.scene.add(this.leftRail, this.rightRail);

    // 1) 有机雕塑红土峡谷悬崖集群 + 团簇风吹松树 + 绿色高速路牌（左右分组便于 3 车道联动外移）
    const sign404Tex = createRoadSignTexture('EXIT', '404');
    const signManualTex = createRoadSignTexture('MANUAL', 'ONLY');

    for (let i = 0; i < 6; i += 1) {
      const group = new THREE.Group();
      const leftCliff = createDetailedCliffCluster(i * 3, -1);
      const rightCliff = createDetailedCliffCluster(i * 3 + 1, 1);
      const leftDist = 8.4 + (i % 2) * 0.95;
      const rightDist = 8.4 + ((i + 1) % 2) * 0.95;
      leftCliff.position.set(-leftDist, -1.6 + (i % 2) * 0.45, 3.5);
      rightCliff.position.set(rightDist, -1.4 + ((i + 1) % 2) * 0.45, -4.5);
      leftCliff.userData.baseX = -leftDist;
      rightCliff.userData.baseX = rightDist;
      group.add(leftCliff, rightCliff);

      let signGroup: THREE.Group | undefined;
      let signSide: -1 | 1 | undefined;
      if (i % 2 === 1) {
        signSide = i === 1 ? 1 : -1;
        signGroup = new THREE.Group();
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.06, 0.075, 2.6, 8),
          createToonMaterial('#44505e', { metalness: 0.65, roughness: 0.35 }),
        );
        pole.position.y = 1.3;
        pole.castShadow = true;
        const board = new THREE.Mesh(
          new RoundedBoxGeometry(1.62, 1.0, 0.14, 3, 0.03),
          new THREE.MeshStandardMaterial({ map: i === 1 ? sign404Tex : signManualTex, roughness: 0.45 }),
        );
        board.position.y = 2.52;
        board.castShadow = true;
        signGroup.add(pole, board);
        signGroup.position.set(signSide * 4.65, 0, 7.5);
        group.add(signGroup);
      }

      this.scene.add(group);
      this.sceneryChunks.push({ group, leftCliff, rightCliff, signGroup, signSide });
    }

    // 2) 高耸斜拉钢索桥塔 + 贯通全桥的左右连续高架单轨纵梁（告别桌面半空黑梁截断穿帮！）
    const monorailMat = createToonMaterial('#2b3340', { roughness: 0.34, metalness: 0.72, clearcoat: 0.18 });
    this.leftMonorail = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 210), monorailMat);
    this.rightMonorail = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.44, 210), monorailMat);
    this.leftMonorail.position.set(-6.7, 9.12, -75);
    this.rightMonorail.position.set(6.7, 9.12, -75);
    this.scene.add(this.leftMonorail, this.rightMonorail);

    for (let i = 0; i < 4; i += 1) {
      const bundle = createLogisticsGantry();
      this.scene.add(bundle.group);
      this.gantryChunks.push(bundle);
    }

    // 3) 宏大雾融峡谷河谷地貌 + 贯通宽屏双侧可见的碧蓝峡谷大河 + 沉积岩纹理雕塑群山
    const valleyFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(900, 900),
      createToonMaterial('#c88a5e', { roughness: 0.94, metalness: 0.0, clearcoat: 0 }),
    );
    valleyFloor.rotation.x = -Math.PI / 2;
    valleyFloor.position.set(0, -14.2, -120);
    valleyFloor.userData.noOutline = true;
    this.scene.add(valleyFloor);

    // 宽阔翡翠峡谷大河（宽 96m，桌面 1280×800 左右两侧清晰闪耀碧蓝水面，适度漫反射避免左下白光斑！）
    const canyonRiver = new THREE.Mesh(
      new THREE.PlaneGeometry(96, 900),
      createToonMaterial('#3aa6c9', { roughness: 0.42, metalness: 0.06, clearcoat: 0.24 }),
    );
    canyonRiver.rotation.x = -Math.PI / 2;
    canyonRiver.position.set(0, -13.65, -120);
    canyonRiver.userData.noOutline = true;
    this.scene.add(canyonRiver);

    // 浅滩青绿渐变带 + 白色急流岸浪
    for (const [rx, w, col, op] of [
      [-45, 7, '#64cad4', 0.65],
      [45, 7, '#64cad4', 0.65],
      [-48.5, 2.2, '#e2f7fa', 0.68],
      [48.5, 2.2, '#e2f7fa', 0.68],
      [-21, 1.4, '#dcf6fa', 0.34],
      [21, 1.4, '#dcf6fa', 0.34],
    ] as const) {
      const band = new THREE.Mesh(
        new THREE.PlaneGeometry(w, 650),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op }),
      );
      band.rotation.x = -Math.PI / 2;
      band.position.set(rx, -13.55, -110);
      band.userData.noOutline = true;
      this.scene.add(band);
    }

    // 贴上沉积岩层理法线贴图的雕塑感不规则红岩山脊群（彻底告别橡皮泥光滑纯色柱！）
    const mesaRockTex = createCanyonRockTexture();
    mesaRockTex.repeat.set(3, 2);
    const mesaRockNorm = normalMapFromTexture(mesaRockTex, 1.6);
    const ridgeFar = createToonMaterial('#e5b492', {
      map: mesaRockTex,
      normalMap: mesaRockNorm,
      normalScale: 0.42,
      roughness: 0.92,
      clearcoat: 0,
    });
    const ridgeMid = createToonMaterial('#d9956b', {
      map: mesaRockTex,
      normalMap: mesaRockNorm,
      normalScale: 0.65,
      roughness: 0.9,
      clearcoat: 0,
    });
    const mesaSpecs: Array<[number, number, number, number, number, boolean, number]> = [
      [-58, -1.6, -138, 52, 30, true, 1.1],
      [58, -1.6, -138, 54, 32, true, 2.3],
      [-44, -4.5, -92, 32, 23, false, 3.7],
      [44, -4.5, -94, 32, 24, false, 4.9],
      [-64, -5.2, -46, 38, 22, false, 6.2],
      [64, -5.2, -46, 38, 22, false, 7.5],
      [0, -7.8, -170, 82, 21, true, 8.8],
    ];
    for (const [rx, ry, rz, rw, rh, far, seed] of mesaSpecs) {
      const geo = new THREE.CylinderGeometry(rw * 0.34, rw * 0.68, rh, 18, 7);
      const pos = geo.attributes.position!;
      for (let k = 0; k < pos.count; k += 1) {
        const px = pos.getX(k);
        const py = pos.getY(k);
        const pz = pos.getZ(k);
        const r = Math.hypot(px, pz);
        if (r < 0.01) continue;
        const ang = Math.atan2(pz, px);
        const disp = 1 + Math.sin(ang * 3 + seed) * 0.22 + Math.cos(ang * 5 - seed * 1.4) * 0.14 + Math.sin(py * 0.35 + seed) * 0.08;
        pos.setX(k, px * disp);
        pos.setZ(k, pz * disp);
      }
      geo.computeVertexNormals();
      const mesa = new THREE.Mesh(geo, far ? ridgeFar : ridgeMid);
      mesa.position.set(rx, ry, rz);
      mesa.userData.noOutline = true;
      this.scene.add(mesa);
    }
  }

  private createConcreteGuardRail(side: -1 | 1): THREE.Group {
    const group = new THREE.Group();
    const concreteMat = createToonMaterial('#dedad0', { roughness: 0.78, metalness: 0.04, clearcoat: 0.06 });
    const steelMat = createToonMaterial('#4c5866', { roughness: 0.34, metalness: 0.68, clearcoat: 0.18 });
    const lampGlow = createBloomEmissiveMaterial('#ffe9a6', 1.5);

    const curb = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.74, 185, 3, 0.06), concreteMat);
    curb.position.set(0, 0.14, -68);
    curb.receiveShadow = true;
    curb.castShadow = true;
    const bar = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.16, 185, 2, 0.03), steelMat);
    bar.position.set(0, 0.88, -68);
    bar.castShadow = true;
    group.add(curb, bar);

    for (let z = 14; z >= -130; z -= 11) {
      const post = new THREE.Mesh(new RoundedBoxGeometry(0.56, 1.1, 0.56, 3, 0.06), concreteMat);
      post.position.set(0, 0.52, z);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);

      if (Math.abs(z) % 22 === 0) {
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 3.25, 8), steelMat);
        lamp.position.set(side * 0.15, 2.1, z);
        lamp.castShadow = true;
        const head = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.22, 0.32, 3, 0.05), lampGlow);
        head.position.set(-side * 0.22, 3.74, z);
        group.add(lamp, head);
      }
    }
    return group;
  }

  private buildSquadRigs(): void {
    for (let i = 0; i < 12; i += 1) {
      const eng = createArticulatedTrooper(false);
      eng.group.visible = false;
      this.scene.add(eng.group);
      this.engineerRigs.push(eng);

      const cou = createArticulatedTrooper(true);
      cou.group.visible = false;
      this.scene.add(cou.group);
      this.courierRigs.push(cou);
    }

    for (let i = 0; i < 3; i += 1) {
      const mech = createArticulatedMech();
      mech.group.visible = false;
      this.scene.add(mech.group);
      this.mechRigs.push(mech);
    }

    // 空间化 3D 前置青蓝防撞护盾能源杠（拥有 bp_front_shield 时在队首高亮显示！）
    this.frontShieldBumper = new THREE.Group();
    const arcGeo = new THREE.TorusGeometry(1.7, 0.09, 8, 24, Math.PI * 0.72);
    const arcMesh = new THREE.Mesh(arcGeo, createBloomEmissiveMaterial('#3de5ff', 1.8));
    arcMesh.rotation.x = Math.PI / 2;
    arcMesh.rotation.z = Math.PI * 1.14;
    arcMesh.position.set(0, 0.65, -0.9);
    arcMesh.userData.noOutline = true;
    this.frontShieldBumper.add(arcMesh);
    this.frontShieldBumper.visible = false;
    this.scene.add(this.frontShieldBumper);
  }

  private buildTrafficCones(): void {
    const coneMat = createToonMaterial(THEME_TOKENS.coneOrange, { roughness: 0.38, clearcoat: 0.4 });
    const stripeMat = createToonMaterial('#ffffff', { roughness: 0.32, clearcoat: 0.5 });
    for (let i = 0; i < 6; i += 1) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.1, 0.46, 2, 0.03), coneMat);
      base.position.y = 0.05;
      base.castShadow = true;
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.58, 12), coneMat);
      body.position.y = 0.34;
      body.castShadow = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.14, 0.14, 12), stripeMat);
      band.position.y = 0.36;
      g.add(base, body, band);

      const side = i % 2 === 0 ? -1 : 1;
      const bx = side * (2.6 + (i % 3) * 0.22);
      const bz = -14 - i * 18;
      g.position.set(bx, 0, bz);
      this.scene.add(g);
      this.cones.push({ group: g, baseX: bx, z: bz, vx: 0, vy: 0, vz: 0, rotSpeed: 0, launched: false });
    }
  }

  private buildBulletAndParticlePools(): void {
    // 极速高能曳光弹：白热芯（高 HDR 触发轻微选择性 Bloom）+ 纯白基底 Additive 光晕套（彻底修复青电弹变绿！）
    const bulletGeo = new THREE.CapsuleGeometry(0.068, 1.48, 4, 8);
    const coreMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.bulletInst = new THREE.InstancedMesh(bulletGeo, coreMat, MAX_BULLETS);
    this.bulletHaloInst = new THREE.InstancedMesh(bulletGeo, haloMat, MAX_BULLETS);
    this.bulletInst.count = 0;
    this.bulletHaloInst.count = 0;
    this.bulletInst.userData.noOutline = true;
    this.bulletHaloInst.userData.noOutline = true;
    this.scene.add(this.bulletInst, this.bulletHaloInst);

    this.particleInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.22, 0.22, 0.22),
      new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
      MAX_PARTICLES,
    );
    this.particleInst.count = 0;
    this.particleInst.userData.noOutline = true;
    this.scene.add(this.particleInst);
  }

  private buildBossModel(): void {
    const boss = createDetailedRoute01Boss(this.shieldTex);
    this.bossGroup = boss.group;
    this.bossGroup.visible = false;
    this.bossShieldMesh = boss.shieldMesh;
    this.bossCoreMesh = boss.coreMesh;
    this.bossScannerCone = boss.scannerCone;
    this.bossRadarGroup = boss.radarGroup;
    this.bossDoorLeft = boss.doorLeft;
    this.bossDoorRight = boss.doorRight;
    this.scene.add(this.bossGroup);
  }

  private projectToScreen(x: number, y: number, z: number): { xPct: number; yPct: number } | null {
    this.tmpVec.set(x, y, z).project(this.camera);
    if (this.tmpVec.z > 1) return null;
    return {
      xPct: (this.tmpVec.x * 0.5 + 0.5) * 100,
      yPct: (-this.tmpVec.y * 0.5 + 0.5) * 100,
    };
  }

  private emitCallout(title: string, subtitle: string, tone: ActionBannerEvent['tone']): void {
    this.callbacks.onCallout?.({ id: this.popSeq++, title, subtitle, tone });
  }

  private spawnCrater(x: number, z: number, size = 2.6): void {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({
        map: this.craterTex,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(x, 0.04, z);
    mesh.userData.noOutline = true;
    this.scene.add(mesh);
    this.craters.push({ mesh, z });
    if (this.craters.length > 14) {
      const old = this.craters.shift()!;
      this.scene.remove(old.mesh);
    }
    this.blastNearbyCones(x, z, size * 1.8);
  }

  private blastNearbyCones(x: number, z: number, radius: number): void {
    for (const c of this.cones) {
      const d = Math.hypot(c.group.position.x - x, c.z - z);
      if (d < radius && !c.launched) {
        c.launched = true;
        c.vx = (c.group.position.x - x) * 2.8 + (Math.random() - 0.5) * 4;
        c.vy = 6.8 + Math.random() * 4.5;
        c.vz = (Math.random() - 0.5) * 5;
        c.rotSpeed = (Math.random() > 0.5 ? 1 : -1) * 12;
      }
    }
  }

  /**
   * 立体高能电弧光带（使用实心发光圆柱节段替代 1px WebGL 细线，支持翻门覆写与 bp_chain_arc 跳弧！）。
   */
  private spawnVolumetricLightning(
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    colorHex: string,
  ): void {
    if (this.bolts.length >= 16) return;
    const group = new THREE.Group();
    const coreMat = createBloomEmissiveMaterial('#ffffff', 2.4);
    const auraMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const segs = 5;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i += 1) {
      const t = i / segs;
      const jitter = i === 0 || i === segs ? 0 : 0.45;
      pts.push(
        new THREE.Vector3(
          x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
          y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter * 0.7,
          z1 + (z2 - z1) * t + (Math.random() - 0.5) * jitter * 0.5,
        ),
      );
    }
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < segs; i += 1) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const dir = b.clone().sub(a);
      const len = Math.max(0.05, dir.length());
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());

      const segCore = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 5), coreMat);
      segCore.position.copy(mid);
      segCore.quaternion.copy(quat);
      segCore.userData.noOutline = true;

      const segAura = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 5), auraMat);
      segAura.position.copy(mid);
      segAura.quaternion.copy(quat);
      segAura.userData.noOutline = true;
      group.add(segCore, segAura);
    }
    group.userData.noOutline = true;
    this.scene.add(group);
    this.bolts.push({ group, life: 0.24, maxLife: 0.24 });
  }

  private spawnSpriteFlash(tex: THREE.CanvasTexture, x: number, y: number, z: number, size: number, life: number, grow = false): void {
    if (this.spriteFlashes.length >= 24) return;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    mesh.position.set(x, y, z);
    mesh.rotation.z = Math.random() * Math.PI;
    mesh.userData.noOutline = true;
    this.scene.add(mesh);
    this.spriteFlashes.push({ mesh, life, maxLife: life, grow });
  }

  consumeEvents(events: SimEvent[]): void {
    const nowMs = performance.now();
    for (const ev of events) {
      if (ev.type === 'fire') {
        this.recoilKick = Math.min(0.32, this.recoilKick + (ev.isBurst ? 0.2 : 0.1));
        this.gatlingSpinVel = Math.min(34, this.gatlingSpinVel + (ev.weaponId === 'overload_gatling' ? 14 : 7));
        // 多枪口错落星芒爆焰 + 右侧弹跳黄铜弹壳
        const flashCount = ev.isBurst ? 2 : 1;
        for (let k = 0; k < flashCount; k += 1) {
          this.spawnSpriteFlash(
            this.muzzleTex,
            ev.x + (Math.random() - 0.5) * 0.9,
            0.96,
            -0.95 - k * 0.25,
            ev.isBurst ? 1.6 : 1.15,
            0.075,
            false,
          );
        }
        this.spawnDebris(ev.x + 0.55, 0.88, -0.1, '#ffd75e', ev.isBurst ? 5 : 2, 4.6, true, [0.14, 0.08, 0.24]);
      } else if (ev.type === 'prop_blocked') {
        // 实弹撞击防暴路障：清脆金属跳弹火花 + 白色十字星芒
        this.spawnSpriteFlash(this.hitStarTex, ev.x, 1.0, ev.z + 0.15, 0.9, 0.07, true);
        this.spawnDebris(ev.x, 1.0, ev.z + 0.15, '#ffe082', 4, 8.2, false, [0.14, 0.14, 0.14]);
      } else if (ev.type === 'chain_arc') {
        this.spawnVolumetricLightning(ev.x1, 1.15, ev.z1, ev.x2, 1.15, ev.z2, THEME_TOKENS.overrideCyan);
        this.spawnSpriteFlash(this.hitStarTex, ev.x2, 1.15, ev.z2, 1.3, 0.1, true);
      } else if (ev.type === 'hit_enemy') {
        this.spawnSpriteFlash(
          this.hitStarTex,
          ev.x + (Math.random() - 0.5) * 0.35,
          1.05,
          ev.z + 0.35,
          ev.crit ? 1.65 : 1.05,
          ev.crit ? 0.11 : 0.075,
          true,
        );
        this.spawnDebris(
          ev.x,
          1.0,
          ev.z,
          ev.shielded ? '#ff4d5c' : ev.crit ? '#ffd75e' : '#ffffff',
          ev.crit ? 7 : 4,
          ev.crit ? 9.5 : 6.2,
          false,
        );
        if (ev.crit) {
          this.shakeStrength = Math.max(this.shakeStrength, 0.13);
        }

        // 严格分桶节流（shielded >= 220ms，普通/暴击 >= 115ms）+ 随机散落坐标，彻底杜绝 403 浮字糊成一团！
        const canPop = ev.shielded
          ? nowMs - this.lastShieldPopMs >= 220
          : ev.crit
            ? nowMs - this.lastNormalPopMs >= 95
            : nowMs - this.lastNormalPopMs >= 135;

        if (canPop) {
          if (ev.shielded) this.lastShieldPopMs = nowMs;
          else this.lastNormalPopMs = nowMs;
          const screenPt = this.projectToScreen(ev.x, 1.65, ev.z);
          if (screenPt) {
            this.callbacks.onDamagePop?.({
              id: this.popSeq++,
              xPct: Math.max(12, Math.min(88, screenPt.xPct + (Math.random() - 0.5) * 9.5)),
              yPct: Math.max(16, Math.min(78, screenPt.yPct + (Math.random() - 0.5) * 5.2)),
              text: ev.shielded ? '403 弹反' : ev.crit ? `${Math.round(ev.damage)}!` : `${Math.round(ev.damage)}`,
              crit: ev.crit,
              shielded: Boolean(ev.shielded),
            });
          }
        }
      } else if (ev.type === 'kill_enemy') {
        const heavy = ev.kind === 'heavy_mech' || ev.kind === 'shieldbot' || ev.kind === 'capacitor';
        this.spawnSpriteFlash(this.hitStarTex, ev.x, 1.2, ev.z, heavy ? 2.4 : 1.45, 0.13, true);
        this.spawnDebris(ev.x, 1.0, ev.z, THEME_TOKENS.omniWhite, heavy ? 16 : 8, heavy ? 11 : 8, true, [0.32, 0.18, 0.32]);
        this.spawnDebris(ev.x, 1.05, ev.z, THEME_TOKENS.omniLaserRed, heavy ? 8 : 4, 9.5, false);
        if (heavy) {
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.04);
          this.shakeStrength = Math.max(this.shakeStrength, 0.36);
          this.spawnCrater(ev.x, ev.z, 2.4);
          this.spawnShockwave(ev.x, ev.z, THEME_TOKENS.safetyYellow, 3.0);
        }
      } else if (ev.type === 'gate_hit') {
        this.spawnSpriteFlash(this.hitStarTex, ev.x + (Math.random() - 0.5) * 0.9, 1.35, ev.z + 0.2, 0.95, 0.07, true);
        this.spawnDebris(ev.x, 1.3, ev.z + 0.2, ev.isRed ? '#ff5566' : THEME_TOKENS.overrideCyan, 3, 6.5, false);
      } else if (ev.type === 'gate_flipped') {
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.048);
        this.shakeStrength = Math.max(this.shakeStrength, 0.42);
        this.camZoomBoost = Math.max(this.camZoomBoost, 0.85);
        this.spawnSpriteFlash(this.hitStarTex, ev.x, 1.5, ev.z + 0.2, 2.6, 0.16, true);
        this.spawnDebris(ev.x, 1.5, ev.z, '#ff4757', 12, 11, true, [0.45, 0.35, 0.1]);
        this.spawnDebris(ev.x, 1.5, ev.z, THEME_TOKENS.overrideCyan, 14, 12, true, [0.42, 0.32, 0.1]);
        for (let i = 0; i < 3; i += 1) {
          this.spawnVolumetricLightning(ev.x - 1.5, 1.2 + i * 0.45, ev.z, ev.x + 1.5, 1.4, ev.z, THEME_TOKENS.overrideCyan);
        }
        this.spawnShockwave(ev.x, ev.z, ev.overclocked ? THEME_TOKENS.safetyYellow : THEME_TOKENS.overrideCyan, 4.4);
        this.emitCallout(ev.overclocked ? 'OVERCLOCK' : 'OVERRIDE', ev.overclocked ? '超频金门解锁' : '物理覆写突破', 'override');
      } else if (ev.type === 'gate_entered') {
        this.camZoomBoost = Math.max(this.camZoomBoost, ev.positive ? 0.38 : 0);
        this.spawnDebris(ev.x, 1.1, ev.z, ev.positive ? THEME_TOKENS.overrideCyan : THEME_TOKENS.omniLaserRed, 10, 7.5, false);
      } else if (ev.type === 'crate_broken' || ev.type === 'barrel_exploded') {
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.048);
        this.shakeStrength = Math.max(this.shakeStrength, 0.5);
        this.spawnSpriteFlash(this.hitStarTex, ev.x, 1.2, ev.z, 2.8, 0.16, true);
        this.spawnCrater(ev.x, ev.z, ev.type === 'barrel_exploded' ? 3.4 : 2.5);
        this.spawnDebris(ev.x, 1.0, ev.z, ev.type === 'crate_broken' ? THEME_TOKENS.safetyYellow : '#ff6b35', 20, 12.5, true, [0.3, 0.25, 0.3]);
        this.spawnShockwave(ev.x, ev.z, THEME_TOKENS.safetyYellow, 4.6);
      } else if (ev.type === 'squad_promoted') {
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.052);
        this.shakeStrength = Math.max(this.shakeStrength, 0.52);
        this.camZoomBoost = Math.max(this.camZoomBoost, 1.0);
        this.spawnCrater(ev.x, -0.5, 3.1);
        this.spawnSpriteFlash(this.hitStarTex, ev.x, 1.4, -0.4, 2.8, 0.16, true);
        this.spawnDebris(ev.x, 1.2, -0.4, THEME_TOKENS.safetyYellow, 20, 11.5, true);
        this.spawnShockwave(ev.x, -0.4, THEME_TOKENS.safetyYellow, 5.2);
        this.emitCallout('MANUAL MECH', '手操重甲空降', 'mech');
      } else if (ev.type === 'lane_switched' && ev.burst) {
        this.spawnShockwave(ev.x, 0, THEME_TOKENS.overrideCyan, 2.8);
        this.spawnVolumetricLightning(ev.x - 1.2, 0.55, 0, ev.x + 1.2, 0.55, -2.5, THEME_TOKENS.safetyYellow);
        this.emitCallout('LANE DRIFT', '越线急送爆发', 'drift');
      } else if (ev.type === 'squad_damaged') {
        this.shakeStrength = Math.max(this.shakeStrength, ev.shielded ? 0.24 : 0.48);
        this.spawnDebris(ev.x, 0.9, 0, ev.shielded ? THEME_TOKENS.overrideCyan : THEME_TOKENS.omniLaserRed, 14, 8.5, true);
      } else if (ev.type === 'shockwave') {
        this.spawnShockwave(ev.x, ev.z, ev.color, ev.radius);
      } else if (ev.type === 'boss_shield_broken') {
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.07);
        this.shakeStrength = Math.max(this.shakeStrength, 0.65);
        this.spawnCrater(ev.x, ev.z + 2, 4.0);
        this.spawnDebris(ev.x, 2.2, ev.z, THEME_TOKENS.overrideCyan, 26, 13.5, true);
        this.emitCallout('SHIELD CRUSH', '偏转护盾瓦解', 'crush');
      } else if (ev.type === 'victory') {
        this.shakeStrength = 0.72;
        this.spawnCrater(0, -22, 4.8);
        this.spawnDebris(0, 2.4, -22, THEME_TOKENS.omniWhite, 36, 15, true, [0.45, 0.35, 0.45]);
        this.emitCallout('LIBERATED', '404 物流桥夺回', 'override');
      }
    }
  }

  private spawnDebris(
    x: number,
    y: number,
    z: number,
    hex: string,
    count: number,
    speed: number,
    bounces: boolean,
    dims: [number, number, number] = [0.22, 0.22, 0.22],
  ): void {
    const budget = this.ecoMode ? Math.ceil(count * 0.5) : count;
    for (let i = 0; i < budget; i += 1) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.4 + Math.random() * 0.75) * speed;
      this.particles.push({
        x,
        y,
        z,
        vx: Math.cos(ang) * spd,
        vy: 3.6 + Math.random() * speed * 0.78,
        vz: Math.sin(ang) * spd,
        rx: Math.random() * 6,
        ry: Math.random() * 6,
        life: 0.52 + Math.random() * 0.38,
        maxLife: 0.9,
        scaleX: dims[0] * (0.7 + Math.random() * 0.65) * 4,
        scaleY: dims[1] * (0.7 + Math.random() * 0.65) * 4,
        scaleZ: dims[2] * (0.7 + Math.random() * 0.65) * 4,
        bounces,
        color: new THREE.Color(hex),
      });
    }
  }

  private spawnShockwave(x: number, z: number, hex: string, maxRadius: number): void {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.84, 28),
      new THREE.MeshBasicMaterial({
        color: hex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        toneMapped: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.14, z);
    mesh.userData.noOutline = true;
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, life: 0.34, maxLife: 0.34, maxRadius });
  }

  render(snapshot: SimSnapshot, rawDt: number): boolean {
    if (this.disposed) return false;
    const dt = Math.min(0.05, rawDt);
    // 局内直接重开（未卸载场景）时自动清场残留弹坑、粒子、电弧与冲击波
    if (snapshot.scrollDistance + 5 < this.prevScrollDist) {
      for (const c of this.craters) this.scene.remove(c.mesh);
      this.craters.length = 0;
      for (const b of this.bolts) this.scene.remove(b.group);
      this.bolts.length = 0;
      for (const sf of this.spriteFlashes) this.scene.remove(sf.mesh);
      this.spriteFlashes.length = 0;
      for (const sw of this.shockwaves) this.scene.remove(sw.mesh);
      this.shockwaves.length = 0;
      this.particles.length = 0;
      this.enemyKnockback.clear();
      this.enemySquash.clear();
    }
    const deltaScroll = Math.max(0, snapshot.scrollDistance - this.prevScrollDist);
    this.prevScrollDist = snapshot.scrollDistance;

    let inHitstop = false;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      inHitstop = true;
    } else {
      this.animTime += dt;
    }
    this.recoilKick = Math.max(0, this.recoilKick - dt * 2.8);
    this.gatlingSpinVel = Math.max(2.5, this.gatlingSpinVel - dt * 16);

    // 1) 桥面、护栏、斜拉桥塔、路牌与峡谷悬崖随车道宽度联动扩展
    this.syncBridgeWidth(snapshot, dt);
    const activeRoadTex = snapshot.laneCount === 3 ? this.roadTex3 : this.roadTex2;
    const activeRoadNorm = snapshot.laneCount === 3 ? this.roadNorm3 : this.roadNorm2;
    activeRoadTex.offset.y = -(snapshot.scrollDistance * 0.088) % 1;
    activeRoadNorm.offset.y = activeRoadTex.offset.y;

    const chunkStep = 24;
    const loopLen = this.sceneryChunks.length * chunkStep;
    for (let i = 0; i < this.sceneryChunks.length; i += 1) {
      const wrapped = ((i * chunkStep + snapshot.scrollDistance) % loopLen + loopLen) % loopLen;
      this.sceneryChunks[i]!.group.position.z = wrapped - 122;
    }

    // 桥塔自然驶过镜头左右边缘后于视野外回卷（搭配全桥贯通连续单轨，彻底零半空截断！）
    const gantryStep = 34;
    const gantryLoop = this.gantryChunks.length * gantryStep;
    for (let i = 0; i < this.gantryChunks.length; i += 1) {
      const wrapped = ((i * gantryStep + snapshot.scrollDistance) % gantryLoop + gantryLoop) % gantryLoop;
      const gz = wrapped - 120;
      const g = this.gantryChunks[i]!.group;
      g.position.z = gz;
      g.visible = gz < 11.5;
    }

    for (let i = this.craters.length - 1; i >= 0; i -= 1) {
      const c = this.craters[i]!;
      c.z += deltaScroll;
      c.mesh.position.z = c.z;
      if (c.z > 14) {
        this.scene.remove(c.mesh);
        this.craters.splice(i, 1);
      }
    }

    this.updateTrafficCones(dt, deltaScroll);

    // 2) 同步活体骨骼小队与全部场景实体
    this.syncSquad(snapshot, dt);
    this.syncGates(snapshot.gates);
    this.syncProps(snapshot.props);
    this.syncEnemies(snapshot.enemies, dt);
    this.syncTurrets(snapshot.turrets);
    this.syncWarnings(snapshot.warnings);
    this.syncProjectiles(snapshot.projectiles);
    this.syncBoss(snapshot);

    // 3) 物理碎片、爆闪、立体电弧、冲击波
    this.updateParticles(dt, deltaScroll);
    this.updateEffects(dt);

    // 4) 英雄低仰角高架桥冲锋镜头（顶部稳露 25% 晴朗积云蓝天与暖金地平线 + 主角机甲飒爽背影！）
    this.shakeStrength = Math.max(0, this.shakeStrength - dt * 2.4);
    this.camZoomBoost = Math.max(0, this.camZoomBoost - dt * 2.6);

    const shakeX = (Math.random() - 0.5) * this.shakeStrength;
    const shakeY = (Math.random() - 0.5) * this.shakeStrength * 0.72;
    const isPortrait = this.camera.aspect < 0.75;
    const bossLift = snapshot.phase === 'boss_fight' || snapshot.phase === 'boss_intro' ? 1.15 : 0;
    const targetCamX = snapshot.playerX * 0.22;

    const baseY = isPortrait ? 8.8 : 7.8;
    const baseZ = isPortrait ? 15.6 : 13.8;
    this.camera.position.x += (targetCamX - this.camera.position.x) * Math.min(1, dt * 6.5);
    this.camera.position.y = baseY + bossLift * 0.75 - this.camZoomBoost * 0.35 + shakeY;
    this.camera.position.z = baseZ + bossLift * 1.15 - this.camZoomBoost * 0.62;
    this.camera.position.x += shakeX;
    this.camera.lookAt(snapshot.playerX * 0.14, 2.55 + bossLift * 0.18, -21.0 - bossLift * 1.8);

    this.pipeline.render();
    return inHitstop;
  }

  private updateTrafficCones(dt: number, deltaScroll: number): void {
    for (const c of this.cones) {
      if (c.launched) {
        c.vy -= 22 * dt;
        c.group.position.x += c.vx * dt;
        c.group.position.y = Math.max(0.05, c.group.position.y + c.vy * dt);
        c.z += c.vz * dt + deltaScroll;
        c.group.rotation.x += c.rotSpeed * dt;
        c.group.rotation.z += c.rotSpeed * 0.7 * dt;
        if (c.group.position.y <= 0.06 && c.vy < 0) {
          c.vy = -c.vy * 0.42;
          c.vx *= 0.75;
          c.rotSpeed *= 0.65;
        }
      } else {
        c.z += deltaScroll;
      }
      c.group.position.z = c.z;
      if (c.z > 12) {
        c.z -= 108;
        c.launched = false;
        c.group.position.set(c.baseX, 0, c.z);
        c.group.rotation.set(0, 0, 0);
      }
    }
  }

  private syncBridgeWidth(snapshot: SimSnapshot, dt: number): void {
    this.currentRoadHalfW += (snapshot.roadHalfWidth - this.currentRoadHalfW) * Math.min(1, dt * 6);
    const deltaW = this.currentRoadHalfW - 3.6;

    this.roadMesh.scale.x = (this.currentRoadHalfW * 2) / 7.2;
    this.leftRail.position.x = -(this.currentRoadHalfW + 0.24);
    this.rightRail.position.x = this.currentRoadHalfW + 0.24;
    this.leftMonorail.position.x = -(6.7 + deltaW);
    this.rightMonorail.position.x = 6.7 + deltaW;

    // 3 车道拓宽时，斜拉桥塔、悬挂单轨、路牌与峡谷悬崖同步丝滑外移，绝不插进护栏内侧！
    for (const g of this.gantryChunks) {
      g.leftSide.position.x = -deltaW;
      g.rightSide.position.x = deltaW;
      g.underBeam.scale.x = (10.8 + deltaW * 2) / 10.8;
    }
    for (const sc of this.sceneryChunks) {
      sc.leftCliff.position.x = (sc.leftCliff.userData.baseX as number) - deltaW;
      sc.rightCliff.position.x = (sc.rightCliff.userData.baseX as number) + deltaW;
      if (sc.signGroup && sc.signSide) {
        sc.signGroup.position.x = sc.signSide * (this.currentRoadHalfW + 0.95);
      }
    }

    if (this.currentRoadLaneCount !== snapshot.laneCount) {
      this.currentRoadLaneCount = snapshot.laneCount;
      const mat = this.roadMesh.material as THREE.MeshStandardMaterial;
      mat.map = snapshot.laneCount === 3 ? this.roadTex3 : this.roadTex2;
      mat.normalMap = snapshot.laneCount === 3 ? this.roadNorm3 : this.roadNorm2;
      mat.needsUpdate = true;
    }
  }

  private syncSquad(snapshot: SimSnapshot, dt: number): void {
    const { mechs, elites, soldiers } = snapshot.formation;
    const isCourier = snapshot.squadId === 'couriers';
    const activeRigs = isCourier ? this.courierRigs : this.engineerRigs;
    const idleRigs = isCourier ? this.engineerRigs : this.courierRigs;
    for (const r of idleRigs) r.group.visible = false;

    // 严格护栏内缩边界（留出清晰可见白护栏缝隙与灰路面留白，极限贴边 0 穿模！）
    const footSafeX = snapshot.roadHalfWidth - 0.72;
    const mechSafeX = snapshot.roadHalfWidth - 1.22;

    // 1) 活体双腿迈步步兵阵型（最多 4 列，无机甲时 1–12 人 1:1 真实膨胀；有机甲后最多 2 排 8 人绝不挤出底边）
    const totalFoot = Math.min(activeRigs.length, elites + soldiers);
    const cols = totalFoot >= 4 ? 4 : Math.max(1, totalFoot);
    const startZ = mechs >= 2 ? 0.56 : mechs === 1 ? 0.25 : -0.45;

    for (let i = 0; i < activeRigs.length; i += 1) {
      const rig = activeRigs[i]!;
      if (i >= totalFoot) {
        rig.group.visible = false;
        continue;
      }
      rig.group.visible = true;
      const isElite = i < elites;
      const row = Math.floor(i / cols);
      const col = i % cols;
      const rowCount = Math.min(cols, totalFoot - row * cols);
      const localX = (col - (rowCount - 1) / 2) * 0.66;
      const localZ = startZ + row * 0.72;
      const phase = this.animTime * 15 + i * 1.15;
      const stride = Math.sin(phase);
      const x = Math.max(-footSafeX, Math.min(footSafeX, snapshot.playerX + localX));
      const z = localZ + this.recoilKick * 0.38;
      const s = isElite ? 1.1 : 0.96;

      rig.group.position.set(x, Math.abs(stride) * 0.09, z);
      rig.group.rotation.set(0, 0, snapshot.playerTilt * 0.75);
      rig.group.scale.setScalar(s);
      rig.leftLeg.rotation.x = stride * 0.72;
      rig.rightLeg.rotation.x = -stride * 0.72;
      rig.upperBody.rotation.set(-this.recoilKick * 0.42, stride * 0.08, 0);
      rig.gunGroup.position.z = -0.22 + this.recoilKick * 0.22;
    }

    // 2) 最多 3 台圆角烤漆蓝金手操重甲（真实迈步 + 六管加特林高速实转 + 互不碰撞护栏留缝！）
    const mechCount = Math.min(3, mechs);
    const mechOffsets: [number, number][] =
      mechCount === 1
        ? [[0, -0.85]]
        : mechCount === 2
          ? [
              [-0.92, -0.75],
              [0.92, -0.75],
            ]
          : [
              [0, -1.56],
              [-0.96, -0.35],
              [0.96, -0.35],
            ];
    const mechScale = 0.74 + Math.min(0.07, Math.max(0, snapshot.troopCount - 35) * 0.0018);

    for (let i = 0; i < this.mechRigs.length; i += 1) {
      const rig = this.mechRigs[i]!;
      if (i >= mechCount) {
        rig.group.visible = false;
        continue;
      }
      rig.group.visible = true;
      const [ox, oz] = mechOffsets[i]!;
      const phase = this.animTime * 9.2 + i * 1.4;
      const stride = Math.sin(phase);
      const x = Math.max(-mechSafeX, Math.min(mechSafeX, snapshot.playerX + ox));
      const z = oz + this.recoilKick * 0.3;

      rig.group.position.set(x, Math.abs(stride) * 0.08, z);
      rig.group.rotation.set(0, 0, snapshot.playerTilt * 0.55);
      rig.group.scale.setScalar(mechScale);
      rig.leftLeg.rotation.x = stride * 0.45;
      rig.rightLeg.rotation.x = -stride * 0.45;
      rig.upperBody.rotation.set(-this.recoilKick * 0.25, stride * 0.04, 0);
      rig.gatlingCluster.rotation.z += this.gatlingSpinVel * dt;
    }

    // 3) 3D 空间化前置青蓝防撞能量杠
    this.frontShieldBumper.visible = snapshot.frontShields > 0;
    if (snapshot.frontShields > 0) {
      this.frontShieldBumper.position.set(snapshot.playerX, Math.sin(this.animTime * 6) * 0.05, mechs > 0 ? -1.4 : -0.4);
    }
  }

  private syncGates(gates: readonly GateEntity[]): void {
    const aliveIds = new Set<number>();
    const pillarMat = createToonMaterial('#3f4a58', { roughness: 0.36, metalness: 0.55, clearcoat: 0.2 });
    const warnBaseMat = createToonMaterial(THEME_TOKENS.safetyYellow, { roughness: 0.35, clearcoat: 0.48 });

    for (const g of gates) {
      if (g.consumed) continue;
      aliveIds.add(g.id);

      let bundle = this.gateBundles.get(g.id);
      const mode: 'blue' | 'red' | 'gold' | 'protocol' = g.isOverclocked
        ? 'gold'
        : g.kind === 'protocol_buff'
          ? 'protocol'
          : g.value < 0
            ? 'red'
            : 'blue';
      const chargeStep = Math.min(1, g.chargeAccum / Math.max(1, g.chargeStepHp));
      const key = `${g.label}|${g.subLabel ?? ''}|${mode}|${Math.round(chargeStep * 10)}`;

      if (!bundle) {
        const group = new THREE.Group();
        const w = g.width;
        const h = 2.75;

        const leftPost = new THREE.Mesh(new RoundedBoxGeometry(0.28, h, 0.38, 3, 0.05), pillarMat);
        leftPost.position.set(-w / 2, h / 2, 0);
        leftPost.castShadow = true;
        const rightPost = new THREE.Mesh(new RoundedBoxGeometry(0.28, h, 0.38, 3, 0.05), pillarMat);
        rightPost.position.set(w / 2, h / 2, 0);
        rightPost.castShadow = true;

        const baseL = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.5, 0.48, 3, 0.06), warnBaseMat);
        baseL.position.set(-w / 2, 0.25, 0);
        const baseR = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.5, 0.48, 3, 0.06), warnBaseMat);
        baseR.position.set(w / 2, 0.25, 0);

        const topBar = new THREE.Mesh(new RoundedBoxGeometry(w + 0.34, 0.34, 0.42, 3, 0.06), pillarMat);
        topBar.position.set(0, h + 0.1, 0);
        topBar.castShadow = true;

        const topLed = new THREE.Mesh(
          new RoundedBoxGeometry(w * 0.64, 0.16, 0.46, 2, 0.04),
          createBloomEmissiveMaterial(THEME_TOKENS.overrideCyan, 1.8),
        );
        topLed.position.set(0, h + 0.1, 0);

        const tex = createGateFaceTexture(g.label, g.subLabel, mode, chargeStep);
        const pane = new THREE.Mesh(
          new THREE.PlaneGeometry(w - 0.2, h - 0.2),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92, side: THREE.DoubleSide }),
        );
        pane.position.set(0, h / 2, 0);
        pane.userData.noOutline = true;

        group.add(leftPost, rightPost, baseL, baseR, topBar, topLed, pane);
        this.scene.add(group);
        bundle = { group, pane, topLed, lastKey: key };
        this.gateBundles.set(g.id, bundle);
      } else if (bundle.lastKey !== key) {
        bundle.lastKey = key;
        const mat = bundle.pane.material as THREE.MeshBasicMaterial;
        mat.map?.dispose();
        mat.map = createGateFaceTexture(g.label, g.subLabel, mode, chargeStep);
        mat.needsUpdate = true;
      }

      const ledMat = bundle.topLed.material as THREE.MeshStandardMaterial;
      const ledHex =
        mode === 'gold'
          ? THEME_TOKENS.safetyYellow
          : mode === 'protocol'
            ? THEME_TOKENS.protocolGreen
            : mode === 'red'
              ? THEME_TOKENS.omniLaserRed
              : THEME_TOKENS.overrideCyan;
      ledMat.color.set(ledHex);
      ledMat.emissive.set(ledHex);

      const jitterX = g.hitFlash > 0 ? (Math.random() - 0.5) * 0.18 : 0;
      const hitScale = g.hitFlash > 0 ? 1.06 : 1.0;
      bundle.group.position.set(g.x + jitterX, 0, g.z);
      bundle.group.scale.set(hitScale, hitScale, 1);
    }

    for (const [id, bundle] of this.gateBundles) {
      if (!aliveIds.has(id)) {
        const mat = bundle.pane.material as THREE.MeshBasicMaterial;
        mat.map?.dispose();
        this.scene.remove(bundle.group);
        this.gateBundles.delete(id);
      }
    }
  }

  private getCrateBadge(weaponId?: string): THREE.CanvasTexture | undefined {
    if (!weaponId) return undefined;
    const hit = this.crateBadgeCache.get(weaponId);
    if (hit) return hit;
    const def = WEAPONS[weaponId as keyof typeof WEAPONS];
    if (!def) return undefined;
    const tex = createCrateBadgeTexture(def.name);
    this.crateBadgeCache.set(weaponId, tex);
    return tex;
  }

  private syncProps(props: readonly PropEntity[]): void {
    const aliveIds = new Set<number>();
    for (const p of props) {
      if (p.destroyed) continue;
      aliveIds.add(p.id);

      let bundle = this.propBundles.get(p.id);
      if (!bundle) {
        let group: THREE.Group;
        let hpBar: THREE.Mesh | undefined;
        let topGun: THREE.Object3D | undefined;

        if (p.kind === 'weapon_crate') {
          const built = createWeaponCrateMesh(this.getCrateBadge(p.rewardWeaponId));
          group = built.group;
          hpBar = built.hpBar;
          topGun = built.topGun;
        } else if (p.kind === 'fuel_barrel') {
          group = createFuelBarrelMesh();
        } else {
          group = createBarricadeMesh(p.width, p.depth);
        }

        this.scene.add(group);
        bundle = { group, hpBar, topGun };
        this.propBundles.set(p.id, bundle);
      }

      const jx = p.hitFlash > 0 ? (Math.random() - 0.5) * 0.14 : 0;
      bundle.group.position.set(p.x + jx, 0, p.z);
      bundle.group.scale.setScalar(p.hitFlash > 0 ? 1.08 : 1.0);
      if (bundle.topGun) bundle.topGun.rotation.y = this.animTime * 2.8;
      if (bundle.hpBar) {
        // 左对齐锚点扣减血条，彻底告别居中缩成一小点！
        const ratio = Math.max(0.05, p.hp / Math.max(1, p.maxHp));
        bundle.hpBar.scale.x = ratio;
        bundle.hpBar.position.x = -(1 - ratio) * (1.38 * 0.5);
      }
    }

    for (const [id, bundle] of this.propBundles) {
      if (!aliveIds.has(id)) {
        this.scene.remove(bundle.group);
        this.propBundles.delete(id);
      }
    }
  }

  private syncEnemies(enemies: readonly EnemyEntity[], dt: number): void {
    const aliveIds = new Set<number>();
    for (const e of enemies) {
      if (e.dead) continue;
      aliveIds.add(e.id);

      let rig = this.enemyRigs.get(e.id);
      if (!rig) {
        if (e.kind === 'drone') rig = createAiDroneRig();
        else if (e.kind === 'heavy_mech') rig = createAiHeavyMechRig();
        else if (e.kind === 'shieldbot') rig = createAiShieldbotRig(this.shieldTex);
        else rig = createCapacitorRig();
        this.scene.add(rig.group);
        this.enemyRigs.set(e.id, rig);
      }

      let kb = this.enemyKnockback.get(e.id) ?? 0;
      let sq = this.enemySquash.get(e.id) ?? 0;
      if (e.hitFlash > 0.055) {
        kb = Math.min(0.82, kb + 0.34);
        sq = 1.0;
      }
      kb = Math.max(0, kb - dt * 4.2);
      sq = Math.max(0, sq - dt * 8.5);
      this.enemyKnockback.set(e.id, kb);
      this.enemySquash.set(e.id, sq);

      const sx = 1 + sq * 0.22;
      const sy = 1 - sq * 0.2;
      const drawZ = e.kind === 'capacitor' ? e.z : e.z - kb;

      if (e.kind === 'heavy_mech' && e.hp < e.maxHp * 0.5 && Math.random() < 0.14) {
        this.spawnDebris(e.x, 1.5, drawZ, '#4a525e', 1, 2.4, false, [0.28, 0.28, 0.28]);
      }

      if (e.kind === 'drone') {
        const hover = Math.sin(this.animTime * 9 + e.id) * 0.12;
        rig.group.position.set(e.x, 0, drawZ);
        rig.body.position.y = 0.76 + hover;
        rig.body.rotation.set(0.14 - kb * 0.65, Math.sin(this.animTime * 3 + e.id) * 0.14, 0);
        rig.body.scale.set(sx, sy, sx);
        if (rig.rotors) {
          for (const rotor of rig.rotors) {
            rotor.rotation.y += dt * 28;
          }
        }
      } else if (e.kind === 'heavy_mech') {
        const stomp = Math.abs(Math.sin(this.animTime * 6 + e.id)) * 0.12;
        rig.group.position.set(e.x, 0, drawZ);
        rig.body.position.y = stomp;
        rig.body.rotation.set(-kb * 0.42, 0, Math.sin(this.animTime * 6 + e.id) * 0.05);
        rig.body.scale.set(sx, sy, sx);
      } else if (e.kind === 'shieldbot') {
        rig.group.position.set(e.x, 0, drawZ);
        rig.body.rotation.set(-kb * 0.35, 0, 0);
        rig.body.scale.set(sx, sy, sx);
        if (rig.shieldPlane) {
          rig.shieldPlane.scale.setScalar(e.shieldLocked ? 1.18 : 0.72);
        }
      } else {
        // Boss 二阶段散热电容：逻辑坐标与渲染坐标严格 1:1 零偏移 + 头顶左对齐破盾血条！
        const pulse = 1 + Math.sin(this.animTime * 9 + e.id) * 0.05;
        rig.group.position.set(e.x, 0, drawZ);
        rig.body.rotation.y = this.animTime * 1.4;
        rig.body.scale.set(pulse * sx, sy, pulse * sx);
        if (rig.hpBar) {
          const ratio = Math.max(0.05, e.hp / Math.max(1, e.maxHp));
          rig.hpBar.scale.x = ratio;
          rig.hpBar.position.x = -(1 - ratio) * (1.24 * 0.5);
        }
      }
    }

    for (const [id, rig] of this.enemyRigs) {
      if (!aliveIds.has(id)) {
        this.scene.remove(rig.group);
        this.enemyRigs.delete(id);
        this.enemyKnockback.delete(id);
        this.enemySquash.delete(id);
      }
    }
  }

  private syncTurrets(turrets: SimSnapshot['turrets']): void {
    const aliveIds = new Set<number>();
    for (const t of turrets) {
      aliveIds.add(t.id);
      let g = this.turretMeshes.get(t.id);
      if (!g) {
        g = createAutoTurretMesh();
        this.scene.add(g);
        this.turretMeshes.set(t.id, g);
      }
      g.position.set(t.x, 0, t.z);
    }

    for (const [id, g] of this.turretMeshes) {
      if (!aliveIds.has(id)) {
        this.scene.remove(g);
        this.turretMeshes.delete(id);
      }
    }
  }

  private syncWarnings(warnings: SimSnapshot['warnings']): void {
    const aliveIds = new Set<number>();
    for (const w of warnings) {
      if (w.resolved) continue;
      aliveIds.add(w.id);
      let mesh = this.warningMeshes.get(w.id);
      const len = Math.max(4, Math.abs(w.zEnd - w.zStart));
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(w.width, len),
          new THREE.MeshBasicMaterial({
            color: THEME_TOKENS.omniLaserRed,
            transparent: true,
            opacity: 0.42,
            side: THREE.DoubleSide,
            toneMapped: false,
          }),
        );
        mesh.rotation.x = -Math.PI / 2;
        mesh.userData.noOutline = true;
        this.scene.add(mesh);
        this.warningMeshes.set(w.id, mesh);
      }
      const blink = 0.24 + Math.abs(Math.sin(this.animTime * 18)) * 0.42;
      (mesh.material as THREE.MeshBasicMaterial).opacity = blink;
      mesh.position.set(w.x, 0.06, (w.zStart + w.zEnd) * 0.5);
    }
    for (const [id, mesh] of this.warningMeshes) {
      if (!aliveIds.has(id)) {
        this.scene.remove(mesh);
        this.warningMeshes.delete(id);
      }
    }
  }

  private syncProjectiles(projectiles: SimSnapshot['projectiles']): void {
    let idx = 0;
    for (const p of projectiles) {
      if (p.life <= 0 || idx >= MAX_BULLETS) continue;
      this.dummy.position.set(p.x, p.y, p.z);
      if (p.isWave) {
        this.dummy.rotation.set(0, 0, Math.PI / 2);
        this.dummy.scale.set(1.4, p.radius * 1.4, 1.4);
      } else {
        this.dummy.rotation.set(Math.PI / 2, 0, 0);
        const w = p.isMissile ? 1.55 : p.isCrit ? 1.28 : 0.92;
        const l = p.isMissile ? 1.4 : p.isCrit ? 1.9 : 1.55;
        this.dummy.scale.set(w, l, w);
      }
      this.dummy.updateMatrix();
      this.bulletInst.setMatrixAt(idx, this.dummy.matrix);
      this.tmpColor.set(p.color).multiplyScalar(1.35);
      this.bulletInst.setColorAt(idx, this.tmpColor);

      this.dummy.scale.set(this.dummy.scale.x * 2.1, this.dummy.scale.y * 1.18, this.dummy.scale.z * 2.1);
      this.dummy.updateMatrix();
      this.bulletHaloInst.setMatrixAt(idx, this.dummy.matrix);
      this.tmpColor.set(p.color);
      this.bulletHaloInst.setColorAt(idx, this.tmpColor);
      idx += 1;
    }
    this.bulletInst.count = idx;
    this.bulletHaloInst.count = idx;
    this.bulletInst.instanceMatrix.needsUpdate = true;
    this.bulletHaloInst.instanceMatrix.needsUpdate = true;
    if (this.bulletInst.instanceColor) this.bulletInst.instanceColor.needsUpdate = true;
    if (this.bulletHaloInst.instanceColor) this.bulletHaloInst.instanceColor.needsUpdate = true;
  }

  private syncBoss(snapshot: SimSnapshot): void {
    const b = snapshot.boss;
    if (!b || !b.active) {
      this.bossGroup.visible = false;
      return;
    }
    this.bossGroup.visible = true;
    this.bossGroup.position.set(b.x, Math.sin(this.animTime * 3.8) * 0.08, b.z);
    this.bossGroup.scale.setScalar(b.hitFlash > 0 ? 1.032 : 1.0);

    this.bossRadarGroup.rotation.y = this.animTime * 2.2;
    const doorOpen = b.phase === 3 ? 1.58 : b.stunTimer > 0 ? 1.2 : 0.74;
    this.bossDoorLeft.position.x += (-doorOpen - this.bossDoorLeft.position.x) * 0.14;
    this.bossDoorRight.position.x += (doorOpen - this.bossDoorRight.position.x) * 0.14;

    this.bossCoreMesh.rotation.y = this.animTime * (b.phase === 3 ? 6.5 : 2.2);
    const coreMat = this.bossCoreMesh.material as THREE.MeshStandardMaterial;
    const coreHex =
      b.phase === 3 ? THEME_TOKENS.safetyYellow : b.stunTimer > 0 ? THEME_TOKENS.overrideCyan : THEME_TOKENS.omniLaserRed;
    coreMat.color.set(coreHex);
    coreMat.emissive.set(coreHex);

    this.bossScannerCone.position.x = Math.sin(this.animTime * 1.7) * 3.4;

    this.bossShieldMesh.visible = b.shieldActive;
    if (b.shieldActive) {
      const laneW = (snapshot.roadHalfWidth * 2) / snapshot.laneCount;
      const targetShieldX = -snapshot.roadHalfWidth + laneW * (b.shieldLane + 0.5);
      this.bossShieldMesh.position.x += (targetShieldX - this.bossShieldMesh.position.x) * 0.18;
    }

    if (b.phase === 3 && Math.random() < 0.45) {
      this.spawnDebris(b.x + (Math.random() - 0.5) * 4.5, 3.8, b.z, '#ffffff', 1, 3.8, false, [0.42, 0.42, 0.42]);
    }
  }

  private updateParticles(dt: number, deltaScroll: number): void {
    let idx = 0;
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 22 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt + (p.bounces ? deltaScroll * 0.65 : 0);

      if (p.bounces && p.y <= 0.08 && p.vy < 0) {
        p.y = 0.08;
        p.vy = -p.vy * 0.5;
        p.vx *= 0.72;
        p.vz *= 0.72;
      } else if (p.y < 0.06) {
        p.y = 0.06;
      }

      if (idx < MAX_PARTICLES) {
        const fade = Math.max(0.14, p.life / p.maxLife);
        this.dummy.position.set(p.x, p.y, p.z);
        this.dummy.rotation.set(p.rx + p.life * 9, p.ry + p.life * 7, 0);
        this.dummy.scale.set(p.scaleX * fade, p.scaleY * fade, p.scaleZ * fade);
        this.dummy.updateMatrix();
        this.particleInst.setMatrixAt(idx, this.dummy.matrix);
        this.particleInst.setColorAt(idx, p.color);
        idx += 1;
      }
    }
    this.particleInst.count = idx;
    this.particleInst.instanceMatrix.needsUpdate = true;
    if (this.particleInst.instanceColor) this.particleInst.instanceColor.needsUpdate = true;
  }

  private updateEffects(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const sw = this.shockwaves[i]!;
      sw.life -= dt;
      if (sw.life <= 0) {
        this.scene.remove(sw.mesh);
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - sw.life / sw.maxLife;
      sw.mesh.scale.set(0.5 + prog * sw.maxRadius, 0.5 + prog * sw.maxRadius, 1);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.92;
    }

    for (let i = this.bolts.length - 1; i >= 0; i -= 1) {
      const b = this.bolts[i]!;
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.group);
        this.bolts.splice(i, 1);
      } else {
        b.group.scale.setScalar(0.75 + (b.life / b.maxLife) * 0.35);
      }
    }

    for (let i = this.spriteFlashes.length - 1; i >= 0; i -= 1) {
      const sf = this.spriteFlashes[i]!;
      sf.life -= dt;
      if (sf.life <= 0) {
        this.scene.remove(sf.mesh);
        this.spriteFlashes.splice(i, 1);
        continue;
      }
      const prog = 1 - sf.life / sf.maxLife;
      if (sf.grow) {
        const s = 0.75 + prog * 0.75;
        sf.mesh.scale.setScalar(s);
        (sf.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - prog * 0.85;
      }
    }
  }

  private onResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || 390;
    const h = Math.max(1, this.container.clientHeight || 844);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.pipeline.resize(w, h);
  };

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.pipeline.dispose();
    this.envTex.dispose();
    this.roadTex2.dispose();
    this.roadTex3.dispose();
    this.roadNorm2.dispose();
    this.roadNorm3.dispose();
    this.craterTex.dispose();
    this.muzzleTex.dispose();
    this.hitStarTex.dispose();
    this.shieldTex.dispose();
    if (this.bossCoreMesh?.material && !Array.isArray(this.bossCoreMesh.material)) {
      this.bossCoreMesh.material.dispose();
    }
    for (const t of this.crateBadgeCache.values()) t.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
