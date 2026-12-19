import * as THREE from 'three';
import type { ActId } from '../content/campaign';
import type { ProjectileVisualKind } from '../engine/combatFeedback';
import { getLaneHazardBounds, PLAYER_Z, type M1BossState, type M1Enemy, type M1Projectile } from '../engine/m1Prototype';
import type { SimEvent } from '../engine/types';
import type { V2Materials } from './v2Models';
import {
  computeMissileTailWorldPos,
  computeProjectileVisualPose,
  createWeaponProjectileGeometries,
  getWeaponHitThrottleMs,
  getWeaponMuzzleSpec,
} from './weaponVisuals';

interface Spark {
  active: boolean;
  star?: boolean;
  sourceTag?: 'omni_ring';
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

type ShardDustStyle = 'none' | 'dust' | 'splash' | 'spark_dust';

interface Shard {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  aspectX: number;
  aspectY: number;
  aspectZ: number;
  bounces: number;
  settled: boolean;
  dustStyle: ShardDustStyle;
  heavy: boolean;
  color: THREE.Color;
}

interface Flash {
  presented: boolean;
  active: boolean;
  sourceTag?: 'omni_ring';
  pos: THREE.Vector3;
  life: number;
  maxLife: number;
  maxScale: number;
  rotZ: number;
  color: THREE.Color;
}

interface ComicPuff {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  maxScale: number;
  rotZ: number;
  color: THREE.Color;
  /** 落地扬尘随赛道滚动并横向铺开，普通爆炸烟雾保留原有上升膨胀曲线。 */
  groundDust?: boolean;
}

interface Shockwave {
  active: boolean;
  priority?: boolean;
  sourceTag?: 'omni_ring';
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxRadius: number;
}

interface ChainArc {
  active: boolean;
  line: THREE.Line;
  positions: Float32Array;
  life: number;
  maxLife: number;
}

const WORD_PRIORITY = {
  'KLANG!': 0, 'ZAP!': 0, 'BOOM!': 1, 'CRACK!': 1, 'BOOST!': 2, 'STAR!': 3, 'BLOCK!': 4,
};
type ImpactWord = keyof typeof WORD_PRIORITY;
const GOLD_STARS = 18;

interface HitPose {
  age: number;
  strength: number;
  compression: number;
  lean: number;
}

/** 按实体编号保留短时姿态。只改变渲染矩阵，槽位复用时不继承上一个敌人的后仰。 */
export class EnemyHitMotion {
  private readonly poses = new Map<number, HitPose>();

  hit(id: number, heavy: boolean) {
    const current = this.poses.get(id);
    const strength = heavy ? 1.18 : 0.74;
    if (current && current.age < 0.08 && current.strength >= strength) return;
    this.poses.set(id, { age: 0, strength, compression: 0.16 * strength, lean: 0 });
  }

  get(id: number) {
    return this.poses.get(id);
  }

  clear() {
    this.poses.clear();
  }

  advance(dt: number) {
    for (const [id, pose] of this.poses) {
      const age = pose.age += dt;
      const k = pose.strength;
      if (age >= 0.2) {
        this.poses.delete(id);
      } else if (age < 0.05) {
        // 前 18ms 迅速受击压缩，随后微顿定格至 50ms，强化“吃进子弹”的实体阻尼感。
        pose.compression = (0.16 + Math.min(1, age / 0.018) * 0.1) * k;
        pose.lean = Math.min(0.28, (age / 0.05) * 0.28) * k;
      } else if (age < 0.105) {
        const t = (age - 0.05) / 0.055;
        pose.compression = (0.26 - 0.34 * t) * k;
        pose.lean = (0.28 + 0.84 * t) * k;
      } else {
        const t = (age - 0.105) / 0.095;
        pose.lean = Math.cos(t * Math.PI * 1.5) * (1 - t) ** 2 * 1.12 * k;
        pose.compression = -0.07 * pose.lean;
      }
    }
  }
}

/**
 * M1 真实玩法驱动的全实例化物理特效与视觉触感粒子引擎（仅占 ~10 DrawCalls）：
 * - 直接同步 M1CoreSimulation 的实时弹道（工程班青蓝铆钉弹 / 炮台熔金弹 / 重装机甲穿甲巨弹）；
 * - 响应全部 SimEvent（核爆清屏、翻红门崩碎、盾卫弹飞火星、炮台焊装火花、链式电弧、地面冲击波环），
 *   配合落地弹跳物理与强高光闪焰，在无手机震动的 iOS 浏览器里照样拉满拳拳到肉的爽感！
 */
export class V2PlayableFxSystem {
  /** 只在渲染完成后推进，暂停前补步和 Debug 单步也能显示完整的第一帧。 */
  readonly enemyHits = new EnemyHitMotion();
  private muted = false;
  private readonly words = new Map<ImpactWord, THREE.Sprite>();
  private word: THREE.Sprite | null = null;
  private wordLife = 0;
  private killWindow = 0;
  private killCount = 0;
  readonly group = new THREE.Group();

  private cyanBolts: THREE.InstancedMesh;
  private pulseBolts: THREE.InstancedMesh;
  private arcOrbs: THREE.InstancedMesh;
  private gatlingTracers: THREE.InstancedMesh;
  private goldBolts: THREE.InstancedMesh;
  private mechBolts: THREE.InstancedMesh;
  private missileBolts: THREE.InstancedMesh;
  private waveBlades: THREE.InstancedMesh;
  private sonicWaves: THREE.InstancedMesh;
  private shotgunPellets: THREE.InstancedMesh;
  private flakBlasts: THREE.InstancedMesh;
  private sparksMesh: THREE.InstancedMesh;
  private redShardsMesh: THREE.InstancedMesh;
  private whiteShardsMesh: THREE.InstancedMesh;
  private flashesMesh: THREE.InstancedMesh;
  private puffsMesh: THREE.InstancedMesh;

  private sparks: Spark[] = [];
  private redShards: Shard[] = [];
  private whiteShards: Shard[] = [];
  private flashes: Flash[] = [];
  private puffs: ComicPuff[] = [];
  private shockwaves: Shockwave[] = [];
  private chainArcs: ChainArc[] = [];
  private protocolAct: ActId = 'act1';
  private sceneAct: ActId = 'act1';
  private arcTrails: THREE.InstancedMesh;
  private sonicRings: THREE.InstancedMesh;
  private readonly protocolColors: { color: THREE.Color; original: THREE.Color }[] = [];
  private lastPoolStats = {
    logicalProjectiles: 0,
    renderedProjectiles: 0,
    droppedProjectiles: 0,
    activeDrawPools: 0,
    totalDrawPools: 11,
  };

  private disposables: Array<{ dispose: () => void }> = [];
  private seed = 77404;
  private elapsedTime = 0;
  /** 按武器视觉身份独立计数的齐射序号，防止机甲/滑步开火事件干扰枪口节拍。 */
  private readonly weaponVolleySeq = new Map<ProjectileVisualKind, number>();
  private dualPulseHitSeq = 0;
  private readonly lastWeaponHitTime = new Map<string, number>();
  /** 过程掉甲限频与血量分段跟踪（纯表现状态，不触碰战斗仿真与 RNG）。 */
  private readonly lastEnemyChipTime = new Map<number, number>();
  private readonly lastGateHitValue = new Map<string, number>();
  private readonly enemyArmorStage = new Map<number, number>();
  private trackedBossId = -1;
  private trackedBossStage = 4;
  private lastDebrisClinkTime = -Infinity;
  private lastScrollDelta = 0;
  private pendingDebrisLanded: Array<{ x: number; heavy: boolean }> = [];

  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpTail = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpE = new THREE.Euler();
  private readonly tmpS = new THREE.Vector3();
  private shotVisibility = 1;
  private readonly shotMaterials: { mat: THREE.MeshBasicMaterial; color: THREE.Color; opacity: number }[];
  private readonly trailScale = new THREE.Vector3();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(
    mats: V2Materials,
    comicStarTex: THREE.Texture,
    comicPuffTex: THREE.Texture,
    comicShockwaveTex: THREE.Texture,
  ) {
    const weaponGeos = createWeaponProjectileGeometries();

    // 1) 工业铆钉枪（rivet）：复合六棱钢钉 + 宽钉帽，适度收敛普通弹道过曝，把高光焦点留给命中点与碎甲
    const cyanGeo = weaponGeos.rivet;
    const cyanMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.36, 1.56, 2.02),
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.cyanBolts = new THREE.InstancedMesh(cyanGeo, cyanMat, 72);
    this.cyanBolts.frustumCulled = false;

    // 2) 双持手台微冲（dual_pulse）：双束纤利电青脉冲针，左右交替节奏鲜明
    const pulseGeo = weaponGeos.dualPulse;
    const pulseMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.21, 2.15, 2.34),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.pulseBolts = new THREE.InstancedMesh(pulseGeo, pulseMat, 72);
    this.pulseBolts.frustumCulled = false;

    // 3) 高压电弧线圈（arc_coil）：八面体电核 + 缠绕等离子环 + 折线闪电尾迹
    const arcOrbGeo = weaponGeos.arcCoil;
    const arcOrbMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.74, 1.5, 2.55),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.arcOrbs = new THREE.InstancedMesh(arcOrbGeo, arcOrbMat, 40);
    this.arcOrbs.frustumCulled = false;

    // 4) 过载加特林（overload_gatling）：分段炽金长曳光弹 + 尾焰锥，连成连续弹流
    const gatlingGeo = weaponGeos.overloadGatling;
    const gatlingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.42, 1.66, 0.32),
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.gatlingTracers = new THREE.InstancedMesh(gatlingGeo, gatlingMat, 80);
    this.gatlingTracers.frustumCulled = false;

    const goldGeo = new THREE.ConeGeometry(0.078, 1.12, 6);
    goldGeo.rotateX(Math.PI / 2);
    const goldMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.45, 1.45, 0.28),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.goldBolts = new THREE.InstancedMesh(goldGeo, goldMat, 40);
    this.goldBolts.frustumCulled = false;

    // 蓝金合体机甲专属巨型穿甲电浆巨弹（一眼看出火力跨级质变！）
    const mechGeo = new THREE.BoxGeometry(0.15, 0.15, 1.82);
    const mechMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.4, 2.25, 2.65),
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.mechBolts = new THREE.InstancedMesh(mechGeo, mechMat, 24);
    this.mechBolts.frustumCulled = false;

    // 5) 老周「追踪微导弹」：尖头火箭弹体 + 十字尾翼 + 炽橙尾焰
    const missileGeo = weaponGeos.microMissile;
    const missileMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.75, 1.92, 0.55),
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.missileBolts = new THREE.InstancedMesh(missileGeo, missileMat, 36);
    this.missileBolts.frustumCulled = false;

    // 阿驰滑步专属「电青新月冲击刃」：与声波炮彻底解耦，保持锐利电青半月刃！
    const waveGeo = new THREE.TorusGeometry(1.36, 0.135, 6, 18, Math.PI * 0.78);
    waveGeo.rotateX(Math.PI / 2);
    waveGeo.rotateY(-Math.PI * 0.89);
    const waveMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.28, 2.42, 3.0),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    this.waveBlades = new THREE.InstancedMesh(waveGeo, waveMat, 12);
    this.waveBlades.frustumCulled = false;

    // 6) 声波主炮（sonic_cannon）：双层宽幅品红共振波前 + 共振涟漪环，一眼区别于阿驰电青月刃！
    const sonicGeo = weaponGeos.sonicCannon;
    const sonicMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.72, 0.34, 2.55),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      toneMapped: false,
    });
    this.sonicWaves = new THREE.InstancedMesh(sonicGeo, sonicMat, 16);
    this.sonicWaves.frustumCulled = false;

    // 7) 破门霰弹（breach_shotgun）：宽厚楔形猩红橙穿甲独头弹头
    const shotgunGeo = weaponGeos.breachShotgun;
    const shotgunMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.95, 0.76, 0.22),
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.shotgunPellets = new THREE.InstancedMesh(shotgunGeo, shotgunMat, 48);
    this.shotgunPellets.frustumCulled = false;

    // 铁叔「蓝金机甲炽橙穿甲重炮」：巨型熔岩橙金穿甲烈焰弹！
    const flakGeo = new THREE.BoxGeometry(0.24, 0.2, 1.88);
    const flakMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.85, 1.05, 0.2),
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.flakBlasts = new THREE.InstancedMesh(flakGeo, flakMat, 32);
    this.flakBlasts.frustumCulled = false;

    const sparkGeo = new THREE.BoxGeometry(0.036, 0.036, 0.3);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparksMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, 180);
    this.sparksMesh.frustumCulled = false;

    // 能量/玻璃碎片池（按实例着色支持红门/蓝门/金门碎晶与护盾碎块，不新增 DrawCall）
    const redShardGeo = new THREE.ConeGeometry(0.13, 0.32, 3);
    redShardGeo.scale(1, 1, 0.18);
    const redShardMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      side: THREE.DoubleSide,
    });
    this.redShardsMesh = new THREE.InstancedMesh(redShardGeo, redShardMat, 96);
    this.redShardsMesh.frustumCulled = false;

    // 实体护甲/机械残骸/退壳弹壳池（基于 shardWhite 克隆白底赛璐璐材质，按实例着色承接瓷白、钢灰、焦铜、鎏金与黄铜弹壳）
    const whiteShardGeo = new THREE.BoxGeometry(0.22, 0.055, 0.28);
    const whiteShardMat = mats.shardWhite.clone();
    if ('color' in whiteShardMat && whiteShardMat.color instanceof THREE.Color) {
      whiteShardMat.color.set('#ffffff');
    }
    this.whiteShardsMesh = new THREE.InstancedMesh(whiteShardGeo, whiteShardMat, 128);
    this.whiteShardsMesh.frustumCulled = false;
    this.whiteShardsMesh.layers.set(1);

    // 《打啪叽》手绘粗黑墨线 8 角漫画冲击星爆（NormalBlending 完整保留粗黑漫画轮廓！）
    const flashGeo = new THREE.PlaneGeometry(1, 1);
    const flashMat = new THREE.MeshBasicMaterial({
      map: comicStarTex,
      color: '#ffffff',
      transparent: true,
      alphaTest: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    // 金星和命中星爆共用一张贴图和一次绘制，平面贴图无需正反面分两次提交。
    flashMat.forceSinglePass = true;
    this.flashesMesh = new THREE.InstancedMesh(flashGeo, flashMat, 32 + GOLD_STARS);
    this.flashesMesh.frustumCulled = false;

    // 战斗爆烟与重甲砸地细尘共用单一 InstancedMesh（克制容量 24，落地尘严格限并发 ≤6，杜绝白气泡铺屏）
    const puffGeo = new THREE.PlaneGeometry(1, 1);
    const puffMat = new THREE.MeshBasicMaterial({
      map: comicPuffTex,
      color: '#ffffff',
      transparent: true,
      alphaTest: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    puffMat.forceSinglePass = true;
    this.puffsMesh = new THREE.InstancedMesh(puffGeo, puffMat, 24);
    this.puffsMesh.frustumCulled = false;

    const instances = [
      this.cyanBolts,
      this.pulseBolts,
      this.arcOrbs,
      this.gatlingTracers,
      this.goldBolts,
      this.mechBolts,
      this.missileBolts,
      this.waveBlades,
      this.sonicWaves,
      this.shotgunPellets,
      this.flakBlasts,
      this.sparksMesh,
      this.redShardsMesh,
      this.whiteShardsMesh,
      this.puffsMesh,
      this.flashesMesh,
    ];
    this.group.add(...instances);
    this.disposables.push(...instances);

    // 4 道《打啪叽》手绘粗黑墨线尖刺冲击波环（NormalBlending 完整保留粗黑漫画轮廓，彻底告别半透明发光青圈！）
    const ringGeo = new THREE.PlaneGeometry(2.0, 2.0);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i += 1) {
      const rMat = new THREE.MeshBasicMaterial({
        map: comicShockwaveTex,
        color: new THREE.Color('#5ef4ff'),
        side: THREE.DoubleSide,
        transparent: true,
        alphaTest: 0.14,
        opacity: 0,
        depthWrite: false,
      });
      rMat.forceSinglePass = true;
      const mesh = new THREE.Mesh(ringGeo, rMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.shockwaves.push({ active: false, mesh, life: 0, maxLife: 0.38, maxRadius: 4.5 });
      this.disposables.push(rMat);
    }

    // 6 条紫青高亮过载电弧链动态折线（支撑「雷暴蜂群」3 跳链闪！）
    const arcMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(0.72, 1.95, 2.85),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    for (let i = 0; i < 6; i += 1) {
      const positions = new Float32Array(12 * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const line = new THREE.Line(geo, arcMat);
      line.visible = false;
      line.frustumCulled = false;
      this.group.add(line);
      this.chainArcs.push({ active: false, line, positions, life: 0, maxLife: 0.19 });
      this.disposables.push(geo);
    }

    // 每幕只提交一个拖尾批次。雷弧沿弹道折返，声波环垂直于飞行方向。
    const arcPath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(),
      new THREE.Vector3(0.12, 0.11, -0.58),
      new THREE.Vector3(-0.21, 0.04, -1.15),
      new THREE.Vector3(0.17, -0.13, -1.3),
      new THREE.Vector3(-0.09, 0.12, -1.83),
      new THREE.Vector3(0, 0, -2.4),
    ]);
    const trail = new THREE.TubeGeometry(arcPath, 15, 0.036, 4, false);
    const ring = new THREE.TorusGeometry(0.29, 0.036, 5, 18);
    const bolt = waveMat.clone();
    bolt.color.setRGB(0.52, 2.15, 3.1);
    const resonance = waveMat.clone();
    resonance.color.setRGB(2.8, 0.14, 1.05);
    this.arcTrails = new THREE.InstancedMesh(trail, bolt, 96);
    this.sonicRings = new THREE.InstancedMesh(ring, resonance, 96);
    this.arcTrails.frustumCulled = this.sonicRings.frustumCulled = false;
    this.arcTrails.visible = this.sonicRings.visible = false;
    this.group.add(this.arcTrails, this.sonicRings);
    this.shotMaterials = [cyanMat, pulseMat, arcOrbMat, gatlingMat, missileMat, sonicMat, shotgunMat, bolt, resonance]
      .map(mat => ({ mat, color: mat.color.clone(), opacity: mat.opacity }));
    this.disposables.push(this.arcTrails, this.sonicRings, trail, ring, bolt, resonance);
    for (const { color } of [goldMat, missileMat, waveMat, flakMat, mechMat, arcMat]) {
      this.protocolColors.push({ color, original: color.clone() });
    }

    this.disposables.push(
      cyanGeo,
      cyanMat,
      pulseGeo,
      pulseMat,
      arcOrbGeo,
      arcOrbMat,
      gatlingGeo,
      gatlingMat,
      goldGeo,
      goldMat,
      mechGeo,
      mechMat,
      missileGeo,
      missileMat,
      waveGeo,
      waveMat,
      sonicGeo,
      sonicMat,
      shotgunGeo,
      shotgunMat,
      flakGeo,
      flakMat,
      sparkGeo,
      sparkMat,
      redShardGeo,
      redShardMat,
      whiteShardGeo,
      whiteShardMat,
      flashGeo,
      flashMat,
      puffGeo,
      puffMat,
      ringGeo,
      arcMat,
    );

    for (let i = 0; i < 180; i += 1) {
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.4,
        scale: 1,
        color: new THREE.Color(2.4, 1.4, 0.3),
      });
    }
    for (let i = 0; i < 96; i += 1) {
      this.redShards.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.15,
        scale: 1,
        aspectX: 1,
        aspectY: 1,
        aspectZ: 1,
        bounces: 0,
        settled: false,
        dustStyle: 'dust',
        heavy: false,
        color: new THREE.Color('#ff344c'),
      });
    }
    for (let i = 0; i < 128; i += 1) {
      this.whiteShards.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.35,
        scale: 1,
        aspectX: 1,
        aspectY: 1,
        aspectZ: 1,
        bounces: 0,
        settled: false,
        dustStyle: 'dust',
        heavy: false,
        color: new THREE.Color('#edf4fc'),
      });
    }
    for (let i = 0; i < 32; i += 1) {
      this.flashes.push({
        presented: false,
        active: false,
        pos: new THREE.Vector3(),
        life: 0,
        maxLife: 0.08,
        maxScale: 0.8,
        rotZ: 0,
        color: new THREE.Color('#80f0ff'),
      });
    }
    for (let i = 0; i < 24; i += 1) {
      this.puffs.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.45,
        maxScale: 0.9,
        rotZ: 0,
        color: new THREE.Color('#ffffff'),
        groundDust: false,
      });
    }
  }

  private rand(): number {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** 定向火花喷射：用于铆钉反弹碎屑、双持微冲斜切光痕、加特林沿射向灼焰与霰弹横向碎甲扇面。 */
  private spawnDirectionalSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    r: number,
    g: number,
    b: number,
    baseVx: number,
    baseVy: number,
    baseVz: number,
    spreadX: number,
    spreadY: number,
    spreadZ: number,
    scaleMult = 1.0,
    lifeMult = 1.0,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const s = this.sparks.find((p) => !p.active);
      if (!s) break;
      s.active = true;
      s.star = false;
      s.sourceTag = undefined;
      s.pos.set(x, y, z);
      s.vel.set(
        baseVx + (this.rand() - 0.5) * 2 * spreadX,
        baseVy + (this.rand() - 0.5) * 2 * spreadY,
        baseVz + (this.rand() - 0.5) * 2 * spreadZ,
      );
      s.life = 0;
      s.maxLife = (0.075 + this.rand() * 0.085) * lifeMult;
      s.scale = (0.68 + this.rand() * 0.58) * scaleMult;
      const jitter = 0.88 + this.rand() * 0.24;
      s.color.setRGB(r * jitter, g * jitter, b * jitter);
    }
  }

  private spawnColoredSparks(
    x: number,
    y: number,
    z: number,
    count: number,
    r: number,
    g: number,
    b: number,
    speedMult = 1.0,
    scaleMult = 1.0,
    sourceTag?: 'omni_ring',
  ): void {
    for (let i = 0; i < count; i += 1) {
      const s = this.sparks.find((p) => !p.active);
      if (!s) break;
      const a = this.rand() * Math.PI * 2;
      const spd = (2.6 + this.rand() * 6.8) * speedMult;
      s.active = true;
      s.star = false;
      s.sourceTag = sourceTag;
      s.pos.set(x, y, z);
      s.vel.set(Math.cos(a) * spd, (2.0 + this.rand() * 5.2) * speedMult, Math.sin(a) * spd + 1.8);
      s.life = 0;
      s.maxLife = 0.08 + this.rand() * 0.1;
      s.scale = (0.66 + this.rand() * 0.68) * scaleMult;
      const jitter = 0.88 + this.rand() * 0.24;
      s.color.setRGB(r * jitter, g * jitter, b * jitter);
    }
  }

  /** 收获火花向上展开，金门的火花头部再绘制一颗漫画星。 */
  private spawnRewardSparks(x: number, count: number, gold: boolean, star = false) {
    for (let i = 0; i < count; i++) {
      const s = this.sparks.find(p => !p.active) ?? this.sparks[i]!;
      const a = i * Math.PI * 2 / count;
      const speed = 2.6 + this.rand() * 2.4;
      s.active = true;
      s.star = star;
      s.sourceTag = undefined;
      s.pos.set(x + Math.cos(a) * 0.45, 0.74, PLAYER_Z + Math.sin(a) * 0.38);
      s.vel.set(Math.cos(a) * speed, 5.4 + this.rand() * 3.6, Math.sin(a) * speed * 0.65);
      s.life = 0;
      s.maxLife = star ? 0.46 : 0.32;
      s.scale = star ? 1.2 : 0.85;
      if (gold) s.color.setRGB(2.45, 1.48, 0.16);
      else s.color.setRGB(0.14, 1.95, 2.55);
    }
  }

  private spawnSparks(x: number, y: number, z: number, count: number, cyanRatio: number, speedMult = 1.0): void {
    for (let i = 0; i < count; i += 1) {
      const s = this.sparks.find((p) => !p.active);
      if (!s) break;
      const a = this.rand() * Math.PI * 2;
      const spd = (2.8 + this.rand() * 7.2) * speedMult;
      s.active = true;
      s.star = false;
      s.sourceTag = undefined;
      s.pos.set(x, y, z);
      s.vel.set(Math.cos(a) * spd, (2.2 + this.rand() * 5.6) * speedMult, Math.sin(a) * spd + 2.0);
      s.life = 0;
      s.maxLife = 0.08 + this.rand() * 0.1;
      s.scale = 0.78 + this.rand() * 0.9;
      if (this.rand() < cyanRatio) {
        s.color.setRGB(0.42, 1.95, 2.55);
      } else {
        s.color.setRGB(2.45, 1.18 + this.rand() * 0.65, 0.24);
      }
    }
  }

  private resolveDefaultDustStyle(): ShardDustStyle {
    return this.sceneAct === 'act2' ? 'splash' : 'dust';
  }

  private resolveActArmorColors(bossKind?: M1BossState['bossKind'], isOmega = false): [string, string] {
    if (bossKind === 'volt02' || this.sceneAct === 'act2') {
      return ['#d98642', '#52687e'];
    }
    if (bossKind === 'omni99' || this.sceneAct === 'act3') {
      return isOmega ? ['#f5c65c', '#ff335a'] : ['#f3f7ff', '#e8b954'];
    }
    return ['#edf4fc', '#4e6074'];
  }

  private spawnShards(
    pool: Shard[],
    x: number,
    y: number,
    z: number,
    count: number,
    speedMult = 1.0,
    opts?: {
      colorHex?: string;
      altColorHex?: string;
      scaleMin?: number;
      scaleRange?: number;
      aspect?: readonly [number, number, number];
      dustStyle?: ShardDustStyle;
      heavy?: boolean;
      lifeMin?: number;
      lifeRange?: number;
      baseVz?: number;
      vyMin?: number;
      vyRange?: number;
    },
  ): void {
    const defaultColor = pool === this.redShards ? '#ff344c' : '#edf4fc';
    const primaryHex = opts?.colorHex ?? defaultColor;
    const altHex = opts?.altColorHex;
    const scaleMin = opts?.scaleMin ?? 0.72;
    const scaleRange = opts?.scaleRange ?? 0.85;
    const [ax, ay, az] = opts?.aspect ?? [1, 1, 1];
    const dustStyle = opts?.dustStyle ?? this.resolveDefaultDustStyle();
    const heavy = Boolean(opts?.heavy);
    const lifeMin = opts?.lifeMin ?? 1.05;
    const lifeRange = opts?.lifeRange ?? 0.45;
    const baseVz = opts?.baseVz ?? 1.6;
    const vyMin = opts?.vyMin ?? 2.3;
    const vyRange = opts?.vyRange ?? 4.6;

    for (let i = 0; i < count; i += 1) {
      let sh = pool.find((p) => !p.active);
      // 碎片池满时优先回收地面已停留最久的碎片，保障新受击瞬间的剥落永不丢帧
      if (!sh) {
        let oldest: Shard | undefined;
        for (const cand of pool) {
          if (cand.settled && (!oldest || cand.life > oldest.life)) oldest = cand;
        }
        sh = oldest;
      }
      if (!sh) break;
      const a = this.rand() * Math.PI * 2;
      sh.active = true;
      sh.pos.set(x + (this.rand() - 0.5) * 0.42, Math.max(0.24, y + (this.rand() - 0.5) * 0.35), z + (this.rand() - 0.5) * 0.25);
      sh.vel.set(
        Math.cos(a) * (2.2 + this.rand() * 4.4) * speedMult,
        (vyMin + this.rand() * vyRange) * speedMult,
        (baseVz + Math.sin(a) * 2.2 + this.rand() * 2.4) * speedMult,
      );
      sh.rot.set(this.rand() * 6, this.rand() * 6, this.rand() * 6);
      sh.angVel.set((this.rand() - 0.5) * 16, (this.rand() - 0.5) * 16, (this.rand() - 0.5) * 16);
      sh.life = 0;
      sh.maxLife = lifeMin + this.rand() * lifeRange;
      sh.scale = scaleMin + this.rand() * scaleRange;
      sh.aspectX = ax;
      sh.aspectY = ay;
      sh.aspectZ = az;
      sh.bounces = 0;
      sh.settled = false;
      sh.dustStyle = dustStyle;
      sh.heavy = heavy;
      sh.color.set(altHex && this.rand() < 0.38 ? altHex : primaryHex);
    }
  }

  /** 开火抛壳：复用 whiteShards 实例化池（零新增 DrawCall），从枪口右侧抛出黄铜/钢壳并随地面滚退。 */
  private spawnCasing(x: number, y: number, z: number, side = 1): void {
    const sh = this.whiteShards.find((p) => !p.active);
    if (!sh) return;
    sh.active = true;
    sh.pos.set(x + side * 0.16, y - 0.08, z + 0.12);
    sh.vel.set(side * (1.8 + this.rand() * 1.9), 2.1 + this.rand() * 1.6, 1.2 + this.rand() * 1.5);
    sh.rot.set(this.rand() * 6, this.rand() * 6, this.rand() * 6);
    sh.angVel.set((this.rand() - 0.5) * 22, (this.rand() - 0.5) * 22, (this.rand() - 0.5) * 22);
    sh.life = 0;
    sh.maxLife = 0.68 + this.rand() * 0.28;
    sh.scale = 0.72 + this.rand() * 0.25;
    sh.aspectX = 0.22;
    sh.aspectY = 0.42;
    sh.aspectZ = 0.48;
    sh.bounces = 0;
    sh.settled = false;
    sh.dustStyle = 'none';
    sh.heavy = false;
    sh.color.set('#e8b84b');
  }

  /** 从机制怪/Boss 的真实护甲挂点精准剥离一块对应尺寸与配色的 3D 护甲板，带重量感抛飞落地。 */
  private spawnDetachedArmorPlate(
    x: number,
    y: number,
    z: number,
    side: -1 | 1,
    colorHex: string,
    aspect: readonly [number, number, number],
    heavy = true,
  ): void {
    let sh = this.whiteShards.find((p) => !p.active);
    if (!sh) {
      let oldest: Shard | undefined;
      for (const cand of this.whiteShards) {
        if (cand.settled && (!oldest || cand.life > oldest.life)) oldest = cand;
      }
      sh = oldest;
    }
    if (!sh) return;
    sh.active = true;
    sh.pos.set(x, Math.max(0.45, y), z + 0.12);
    sh.vel.set(
      side * (2.6 + this.rand() * 1.9),
      (heavy ? 3.2 : 2.4) + this.rand() * 1.8,
      2.2 + this.rand() * 2.1,
    );
    sh.rot.set(this.rand() * 1.2, side * 0.4, side * 0.35);
    sh.angVel.set((this.rand() - 0.5) * 11, side * (6 + this.rand() * 5), -side * (8 + this.rand() * 6));
    sh.life = 0;
    sh.maxLife = heavy ? 1.45 : 1.15;
    sh.scale = 1.0;
    sh.aspectX = aspect[0];
    sh.aspectY = aspect[1];
    sh.aspectZ = aspect[2];
    sh.bounces = 0;
    sh.settled = false;
    sh.dustStyle = heavy ? this.resolveDefaultDustStyle() : 'none';
    sh.heavy = heavy;
    sh.color.set(colorHex);
  }

  /**
   * 仅重型护甲板首次砸地时激起 1 团低矮克制的暗灰地面扬尘（严格限制全局并发 ≤6，彻底杜绝白气泡铺屏）。
   */
  private spawnGroundDust(x: number, z: number, shardScale: number, style: ShardDustStyle, heavy: boolean): void {
    if (!heavy) return;
    let activeGroundDust = 0;
    for (const p of this.puffs) {
      if (p.active && p.groundDust) activeGroundDust += 1;
    }
    if (activeGroundDust >= 6) return;

    const dustColor =
      style === 'splash'
        ? '#7ca8c4'
        : this.sceneAct === 'act3'
          ? '#9aa6b6'
          : '#6f7c8c';
    const baseScale = THREE.MathUtils.clamp(0.42 * Math.max(0.85, Math.min(1.25, shardScale)), 0.34, 0.54);
    const pf = this.puffs.find((p) => !p.active);
    if (pf) {
      const a = this.rand() * Math.PI * 2;
      pf.active = true;
      pf.groundDust = true;
      pf.pos.set(x + Math.cos(a) * 0.08, 0.1, z + Math.sin(a) * 0.08);
      pf.vel.set(Math.cos(a) * 0.85, 0.32 + this.rand() * 0.25, Math.sin(a) * 0.55);
      pf.life = 0;
      pf.maxLife = 0.24 + this.rand() * 0.06;
      pf.maxScale = baseScale;
      pf.rotZ = (this.rand() - 0.5) * 1.4;
      pf.color.set(dustColor);
    }
    this.spawnDirectionalSparks(
      x,
      0.08,
      z,
      2,
      style === 'splash' ? 0.58 : 1.95,
      style === 'splash' ? 1.78 : 1.32,
      style === 'splash' ? 2.4 : 0.42,
      0,
      1.6,
      0.4,
      1.8,
      0.8,
      1.2,
      0.56,
      0.7,
    );
  }

  private spawnFlash(
    x: number,
    y: number,
    z: number,
    maxScale: number,
    maxLife: number,
    r: number,
    g: number,
    b: number,
    sourceTag?: 'omni_ring',
  ): void {
    const f = this.flashes.find((p) => !p.active);
    if (!f) return;
    f.active = true;
    f.sourceTag = sourceTag;
    f.pos.set(x, y, z);
    f.life = 0;
    f.presented = false;
    f.maxLife = maxLife + (this.muted ? 0.025 : 0);
    f.maxScale = maxScale;
    f.rotZ = this.rand() * Math.PI * 2;
    // 归一化到鲜明赛璐璐漫画高饱和色，保证粗黑墨线边缘锐利不洗白！
    const maxCh = Math.max(1.0, r, g, b);
    f.color.setRGB(Math.min(1.15, (r / maxCh) * 1.08), Math.min(1.15, (g / maxCh) * 1.08), Math.min(1.15, (b / maxCh) * 1.08));
  }

  private spawnComicPuffs(
    x: number,
    y: number,
    z: number,
    count: number,
    maxScale: number,
    tintHex = '#eef5ff',
    spread = 1.6,
  ): void {
    for (let i = 0; i < count; i += 1) {
      const pf = this.puffs.find((p) => !p.active);
      if (!pf) break;
      const a = this.rand() * Math.PI * 2;
      pf.active = true;
      pf.groundDust = false;
      pf.pos.set(x + (this.rand() - 0.5) * 0.45, y + this.rand() * 0.25, z + (this.rand() - 0.5) * 0.3);
      pf.vel.set(Math.cos(a) * spread * (0.45 + this.rand() * 0.8), 1.4 + this.rand() * 2.2, 1.5 + this.rand() * 2.8);
      pf.life = 0;
      pf.maxLife = 0.34 + this.rand() * 0.24;
      pf.maxScale = maxScale * (0.72 + this.rand() * 0.52);
      pf.rotZ = (this.rand() - 0.5) * 1.4;
      pf.color.set(tintHex);
    }
  }

  private spawnShockwave(
    x: number,
    z: number,
    colorHex: string,
    maxRadius: number,
    priority = false,
    sourceTag?: 'omni_ring',
  ): void {
    // 同帧炮台、机甲晋升也会发波纹。优先替换普通波纹，再替换最早出现的收获波纹。
    const sw = this.shockwaves.find(s => !s.active) ?? this.shockwaves.reduce((a, b) =>
      a.priority !== b.priority ? (a.priority ? b : a) : (a.life >= b.life ? a : b));
    if (sw.active && sw.priority && !priority) return;
    sw.priority = priority;
    sw.sourceTag = sourceTag;
    sw.active = true;
    sw.life = 0;
    sw.maxLife = 0.38;
    sw.maxRadius = maxRadius;
    sw.mesh.visible = true;
    sw.mesh.position.set(x, 0.055, z);
    sw.mesh.rotation.y = this.rand() * Math.PI * 2;
    sw.mesh.scale.setScalar(0.32);
    const mat = sw.mesh.material as THREE.MeshBasicMaterial;
    mat.color.set(colorHex);
    mat.opacity = 0.96;
  }

  private spawnChainArc(x1: number, z1: number, x2: number, z2: number): void {
    const arc = this.chainArcs.find((a) => !a.active) ?? this.chainArcs[0]!;
    arc.active = true;
    arc.life = 0;
    arc.maxLife = 0.16;
    arc.line.visible = true;
    const segs = 12;
    for (let i = 0; i < segs; i += 1) {
      const u = i / (segs - 1);
      const env = Math.sin(u * Math.PI);
      const px = x1 + (x2 - x1) * u + (i > 0 && i < segs - 1 ? (this.rand() - 0.5) * 0.65 * env : 0);
      const py = 0.85 + Math.sin(u * Math.PI) * 0.35 + (i > 0 && i < segs - 1 ? (this.rand() - 0.5) * 0.45 * env : 0);
      const pz = z1 + (z2 - z1) * u;
      arc.positions[i * 3] = px;
      arc.positions[i * 3 + 1] = py;
      arc.positions[i * 3 + 2] = pz;
    }
    (arc.line.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  /** 同屏只保留一个拟声词，优先显示挡伤和收获。贴图按需生成并随特效池释放。 */
  private showWord(text: ImpactWord, x: number, z: number) {
    const priority = WORD_PRIORITY[text];
    if (this.word && this.wordLife > 0 && priority <= this.word.renderOrder) return;
    if (this.word) this.word.visible = false;
    let sprite = this.words.get(text);
    if (!sprite) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 112;
      const g = canvas.getContext('2d')!;
      g.translate(128, 56);
      g.beginPath();
      for (let i = 0; i < 28; i++) {
        const a = i * Math.PI / 14;
        const r = i % 2 ? 0.68 : 1;
        g.lineTo(Math.cos(a) * 122 * r, Math.sin(a) * 52 * r);
      }
      g.closePath();
      g.lineWidth = 6;
      g.fillStyle = text === 'ZAP!' || text === 'BLOCK!' || text === 'BOOST!' ? '#5df5ff' : '#ffcf47';
      g.strokeStyle = '#131421';
      g.fill();
      g.stroke();
      g.font = 'italic 1000 44px sans-serif';
      g.textAlign = 'center';
      g.lineWidth = 9;
      g.strokeText(text, 0, 16, 202);
      g.fillStyle = '#fffaf2';
      g.fillText(text, 0, 16, 202);
      const map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map, depthWrite: false, toneMapped: false, rotation: 0.15 });
      sprite = new THREE.Sprite(mat);
      sprite.renderOrder = priority;
      this.disposables.push(map, mat);
      this.words.set(text, sprite);
      this.group.add(sprite);
    }
    this.word = sprite;
    this.wordLife = this.muted ? 0.205 : 0.18;
    sprite.visible = true;
    sprite.position.set(x, 1.48, z + 0.32);
    const size = Math.min(3.4, 1.42 - z * 0.09);
    sprite.scale.set(size, size * 0.4375, 1);
  }

  afterRender(dt: number) {
    for (const f of this.flashes) if (f.active) f.presented = true;
    this.enemyHits.advance(dt);
    this.killWindow -= dt;
    if (this.word && (this.wordLife -= dt) <= 0) {
      this.word.visible = false;
      this.word = null;
    }
  }

  consumeEvents(
    events: readonly SimEvent[],
    onScorch?: (x: number, z: number, scale: number) => void,
    muted = false,
    playerX?: number,
  ): { impactPunch: number } {
    this.muted = muted;
    let impactPunch = 0;
    // 接力伤害和击破可能在同一模拟步完成。先画出命中位置，存活目标的电弧由场景持续跟随。
    let relaySource: { x: number; z: number } | undefined;
    for (const ev of events) {
      if (relaySource && ev.type === 'hit_enemy' && ev.enemyId !== undefined && ev.crit && !ev.visualKind) {
        this.spawnChainArc(relaySource.x, relaySource.z, ev.x, ev.z);
        relaySource = ev;
      }
      if (ev.type === 'fire') {
        const vk: ProjectileVisualKind = ev.visualKind ?? 'rivet';
        const seq = this.weaponVolleySeq.get(vk) ?? 0;
        this.weaponVolleySeq.set(vk, seq + 1);
        const muzzleSeq = vk === 'dual_pulse' && ev.volleyParity !== undefined ? ev.volleyParity : seq;
        const muzzle = getWeaponMuzzleSpec(vk, muzzleSeq, Boolean(ev.isBurst));
        const mx = ev.x + muzzle.offsetX;
        const [mr, mg, mb] = muzzle.color;
        this.spawnFlash(mx, muzzle.offsetY, muzzle.offsetZ, muzzle.flashScale, muzzle.flashLife, mr, mg, mb);
        if (muzzle.sparkCount > 0) {
          this.spawnDirectionalSparks(
            mx,
            muzzle.offsetY,
            muzzle.offsetZ - 0.12,
            muzzle.sparkCount,
            mr,
            mg,
            mb,
            0,
            0.8,
            -3.8,
            muzzle.sparkSpread * 2.2,
            0.9,
            1.6,
            0.72,
            0.72,
          );
        }
        if (muzzle.puffCount > 0) {
          this.spawnComicPuffs(mx, muzzle.offsetY - 0.04, muzzle.offsetZ + 0.06, muzzle.puffCount, 0.44, muzzle.puffColor, 1.1);
        }
        // 实弹类武器开火同步退壳（零新增 DrawCall，强化发射端机械节奏）
        if (
          vk === 'rivet' ||
          vk === 'dual_pulse' ||
          vk === 'overload_gatling' ||
          vk === 'breach_shotgun' ||
          vk === 'mech_flak'
        ) {
          const shellSide = vk === 'dual_pulse' ? (muzzleSeq % 2 === 0 ? -1 : 1) : 1;
          this.spawnCasing(mx, muzzle.offsetY, muzzle.offsetZ, shellSide);
          if (vk === 'breach_shotgun' || vk === 'mech_flak') {
            this.spawnCasing(mx + 0.08, muzzle.offsetY + 0.05, muzzle.offsetZ, 1);
          }
        }
      } else if (ev.type === 'gate_entered' && ev.positive) {
        const x = playerX ?? ev.x;
        if (ev.overclocked) {
          this.spawnFlash(x, 1.22, PLAYER_Z, 3.25, 0.19, 1, 0.78, 0.22);
          this.spawnRewardSparks(x, GOLD_STARS, true, true);
          this.spawnShockwave(x, PLAYER_Z, '#ffd84d', 4.4, true);
          this.spawnShockwave(x, PLAYER_Z, '#fff1ad', 2.65, true);
          this.showWord('STAR!', x, PLAYER_Z);
        } else if (ev.gateKind === 'mul') {
          this.spawnRewardSparks(x, 14, true);
          this.spawnShockwave(x, PLAYER_Z, '#42eaff', 3.9, true);
          this.spawnShockwave(x, PLAYER_Z, '#ffd84d', 2.25, true);
          this.showWord('BOOST!', x, PLAYER_Z);
        } else {
          this.spawnRewardSparks(x, 8, false);
          this.spawnShockwave(x, PLAYER_Z, '#42eaff', 2.7);
          this.spawnFlash(x, 1.1, PLAYER_Z, 1.18, 0.085, 0.25, 0.92, 1);
        }
      } else if (ev.type === 'relic_granted') {
        const x = playerX ?? ev.x;
        this.spawnRewardSparks(x, 12, true);
        this.spawnShockwave(x, PLAYER_Z, '#ffd84d', 3.3, true);
        this.spawnFlash(x, 1.4, PLAYER_Z, 2.15, 0.16, 1, 0.86, 0.36);
      } else if (ev.type === 'overcontrol_ready') {
        const x = playerX ?? ev.x;
        this.spawnRewardSparks(x, 12, true);
        this.spawnShockwave(x, PLAYER_Z - 0.3, '#ffd84d', 3.4, true);
        this.spawnFlash(x, 1.25, PLAYER_Z - 0.2, 1.9, 0.14, 1.0, 0.84, 0.25);
      } else if (ev.type === 'overcontrol_burst') {
        const x = playerX ?? ev.x;
        impactPunch = Math.max(impactPunch, 0.95);
        this.spawnShockwave(x, ev.z, '#ffd84d', 8.8, true);
        this.spawnShockwave(x, ev.z - 0.5, '#42f0ff', 5.4, true);
        this.spawnRewardSparks(x, 22, true, true);
        this.spawnColoredSparks(x, 1.15, ev.z - 0.4, 24, 2.8, 2.1, 0.45, 1.55, 1.35);
        this.spawnFlash(x, 1.35, ev.z - 0.2, 3.6, 0.24, 2.9, 2.2, 0.55);
        this.showWord('BOOST!', x, ev.z - 0.4);
      } else if (ev.type === 'squad_damaged') {
        const fb = ev.feedback;
        const kind = fb?.kind ?? (ev.shielded ? 'shield_block' : ev.lost >= 3 ? 'heavy_loss' : 'light_loss');
        if (kind === 'precision_dodge') continue;
        if (kind === 'shield_block' || kind === 'parry_block') {
          impactPunch = Math.max(impactPunch, 0.38);
          this.spawnColoredSparks(ev.x, 1.05, ev.z - 0.1, 14, 0.45, 2.25, 2.8, 1.15, 0.95);
          this.spawnFlash(ev.x, 1.15, ev.z - 0.2, 1.4, 0.11, 0.45, 2.25, 2.7);
          this.spawnShockwave(ev.x, ev.z, '#baffff', 3.4, true);
          this.showWord('BLOCK!', ev.x, ev.z);
        } else if (kind === 'mech_downgrade') {
          impactPunch = Math.max(impactPunch, 0.96);
          this.spawnColoredSparks(ev.x, 1.25, ev.z, 32, 2.85, 0.72, 0.22, 1.5, 1.25);
          this.spawnShards(this.whiteShards, ev.x, 1.2, ev.z, 14, 1.35);
          this.spawnShards(this.redShards, ev.x, 1.05, ev.z, 10, 1.25);
          this.spawnComicPuffs(ev.x, 1.0, ev.z, 6, 1.45, '#ffccb8', 2.8);
          this.spawnFlash(ev.x, 1.35, ev.z - 0.1, 2.85, 0.2, 2.75, 0.58, 0.26);
          this.spawnShockwave(ev.x, ev.z, '#ff3c28', 6.0);
        } else if (kind === 'heavy_loss') {
          impactPunch = Math.max(impactPunch, 0.85);
          this.spawnColoredSparks(ev.x, 0.95, ev.z, 26, 2.85, 0.32, 0.38, 1.35, 1.15);
          this.spawnShards(this.redShards, ev.x, 0.9, ev.z, 10, 1.15);
          this.spawnComicPuffs(ev.x, 0.78, ev.z, 4, 1.15, '#ffd0d4', 2.2);
          this.spawnFlash(ev.x, 1.1, ev.z - 0.15, 2.15, 0.16, 2.85, 0.26, 0.36);
          this.spawnShockwave(ev.x, ev.z, '#ff2640', 4.4);
        } else if (kind === 'estop_rescue') {
          impactPunch = Math.max(impactPunch, 1.0);
          this.spawnFlash(ev.x, 1.4, ev.z - 0.2, 3.2, 0.22, 2.9, 1.9, 0.45);
        } else {
          impactPunch = Math.max(impactPunch, 0.48);
          this.spawnColoredSparks(ev.x, 0.9, ev.z, 12, 2.75, 0.38, 0.36, 1.05, 0.92);
          this.spawnShards(this.redShards, ev.x, 0.85, ev.z, 4, 0.9);
          this.spawnFlash(ev.x, 1.0, ev.z - 0.15, 1.35, 0.11, 2.7, 0.35, 0.38);
        }
      } else if (ev.type === 'lane_switched' && ev.burst) {
        impactPunch = Math.max(impactPunch, 0.45);
        this.spawnSparks(ev.x, 0.42, 1.95, 16, 0.92, 1.25);
        this.spawnComicPuffs(ev.x, 0.32, 2.05, 5, 1.05, '#c8f4ff', 2.4);
        this.spawnShockwave(ev.x, 1.95, '#42f0ff', 2.8);
        this.spawnFlash(ev.x, 0.95, 1.55, 1.75, 0.12, 0.42, 2.1, 2.65);
      } else if (ev.type === 'gate_hit') {
        // 门受击火花与闪光严格锚定在底部框轨（y=0.72），绝不遮挡门面上半区的大号数字（P1-13）
        this.spawnSparks(ev.x, 0.72, ev.z + 0.18, 2, ev.isRed ? 0.25 : 0.75, 0.74);
        this.spawnFlash(ev.x, 0.72, ev.z + 0.24, 0.44, 0.048, ev.isRed ? 2.1 : 0.55, ev.isRed ? 0.52 : 1.75, ev.isRed ? 0.62 : 2.25);
        // 仅在门数值真正跳变 1 格时，从玻璃面板下缘崩落 1～2 片锋利薄玻璃裂片（零地面气泡，保持画面干净利落）
        const gateKey = `${Math.round(ev.x * 2)}:${Math.round(ev.z * 0.35)}`;
        const prevVal = this.lastGateHitValue.get(gateKey);
        const valueStepped = prevVal !== undefined && prevVal !== ev.value;
        this.lastGateHitValue.set(gateKey, ev.value);
        if (valueStepped) {
          const gateHex = ev.isRed ? '#ff3852' : ev.value >= 12 ? '#ffd24a' : '#3eeaff';
          const altHex = ev.isRed ? '#ff96a6' : '#b8f6ff';
          this.spawnShards(
            this.redShards,
            ev.x + (this.rand() - 0.5) * 0.9,
            0.74 + this.rand() * 0.32,
            ev.z + 0.2,
            2,
            0.78,
            {
              colorHex: gateHex,
              altColorHex: altHex,
              scaleMin: 0.48,
              scaleRange: 0.34,
              aspect: [0.58, 0.92, 0.42],
              dustStyle: 'none',
              heavy: false,
              vyMin: 1.2,
              vyRange: 2.0,
              baseVz: 1.8,
              lifeMin: 0.62,
              lifeRange: 0.24,
            },
          );
          if (this.lastGateHitValue.size > 24) {
            this.lastGateHitValue.clear();
          }
        }
      } else if (ev.type === 'gate_flipped') {
        impactPunch = Math.max(impactPunch, 0.78);
        this.spawnSparks(ev.x, 0.68, ev.z, 20, 0.75, 1.25);
        this.spawnShards(this.redShards, ev.x, 0.85, ev.z + 0.15, 10, 1.15, {
          colorHex: ev.overclocked ? '#42eeff' : '#ff344c',
          altColorHex: ev.overclocked ? '#ffd44d' : '#ff9aa8',
          scaleMin: 0.72,
          scaleRange: 0.65,
          dustStyle: 'none',
          heavy: false,
        });
        this.spawnComicPuffs(ev.x, 0.36, ev.z, 2, 0.58, ev.overclocked ? '#ffe9a8' : '#b8e8ff', 1.5);
        this.spawnFlash(ev.x, 0.72, ev.z + 0.2, 1.7, 0.14, 0.45, 2.1, 2.6);
      } else if (ev.type === 'barrel_exploded') {
        impactPunch = Math.max(impactPunch, 1.0);
        this.spawnSparks(ev.x, 0.82, ev.z, 36, 0.15, 1.55);
        this.spawnShards(this.whiteShards, ev.x, 0.78, ev.z, 12, 1.35);
        this.spawnComicPuffs(ev.x, 0.62, ev.z, 7, 1.38, '#ffe2a6', 3.4);
        this.spawnFlash(ev.x, 0.95, ev.z, 3.1, 0.2, 2.5, 1.55, 0.45);
        onScorch?.(ev.x, ev.z, 4.2);
      } else if (ev.type === 'boss_part_broken') {
        impactPunch = Math.max(impactPunch, 0.88);
        this.spawnSparks(ev.x, 1.3, ev.z + 0.5, 26, 0.35, 1.45);
        this.spawnShards(this.redShards, ev.x, 1.35, ev.z + 0.6, 12, 1.35);
        this.spawnComicPuffs(ev.x, 1.4, ev.z + 0.5, 6, 1.55, '#ffd8b0', 3.2);
        this.spawnFlash(ev.x, 1.5, ev.z + 0.8, 3.1, 0.18, 2.4, 1.65, 0.4);
        this.spawnShockwave(ev.x, ev.z, '#ffaa28', 5.4);
      } else if (ev.type === 'boss_stunned') {
        impactPunch = Math.max(impactPunch, 0.78);
        this.spawnSparks(ev.x, 1.3, ev.z + 0.5, 18, 0.3, 1.25);
        this.spawnFlash(ev.x, 1.5, ev.z + 0.8, 2.4, 0.15, 2.3, 1.75, 0.5);
        this.spawnShockwave(ev.x, ev.z, '#ffd15c', 4.6);
      } else if (ev.type === 'boss_shield_broken') {
        this.showWord('CRACK!', ev.x, ev.z);
        impactPunch = Math.max(impactPunch, 0.95);
        this.spawnSparks(ev.x, 1.3, ev.z + 0.5, 34, 0.35, 1.55);
        this.spawnShards(this.redShards, ev.x, 1.35, ev.z + 0.6, 18, 1.45);
        this.spawnComicPuffs(ev.x, 1.4, ev.z + 0.5, 8, 1.75, '#ffd8b0', 3.6);
        this.spawnFlash(ev.x, 1.5, ev.z + 0.8, 3.6, 0.2, 2.5, 1.75, 0.4);
        this.spawnShockwave(ev.x, ev.z, '#ffaa28', 6.4);
      } else if (ev.type === 'crate_broken' || ev.type === 'obstacle_broken') {
        if (ev.type === 'obstacle_broken' && ev.kind === 'shield_plate') this.showWord('CRACK!', ev.x, ev.z);
        impactPunch = Math.max(impactPunch, ev.type === 'crate_broken' ? 0.72 : 0.45);
        this.spawnSparks(ev.x, 0.9, ev.z, ev.type === 'crate_broken' ? 24 : 14, 0.4, 1.25);
        this.spawnShards(
          ev.type === 'obstacle_broken' && ev.kind === 'shield_plate' ? this.redShards : this.whiteShards,
          ev.x,
          0.92,
          ev.z,
          ev.type === 'crate_broken' ? 9 : 6,
          1.18,
          {
            colorHex: ev.type === 'crate_broken' ? '#f0b844' : ev.kind === 'shield_plate' ? '#ff3e5a' : '#6b7e92',
            altColorHex: '#3a4654',
            scaleMin: 0.85,
            scaleRange: 0.75,
            heavy: ev.type === 'crate_broken',
          },
        );
        this.spawnComicPuffs(ev.x, 0.95, ev.z, ev.type === 'crate_broken' ? 5 : 3, 1.2, '#fff0c2', 2.4);
        this.spawnFlash(ev.x, 1.15, ev.z, ev.type === 'crate_broken' ? 2.35 : 1.55, 0.15, 2.4, 1.75, 0.45);
      } else if (ev.type === 'hit_enemy') {
        const heavy = ev.crit || ev.visualKind === 'mech_shell' || ev.visualKind === 'mech_flak' ||
          ev.visualKind === 'breach_shotgun' || ev.visualKind === 'sonic_cannon' || ev.visualKind === 'micro_missile';
        if (ev.enemyId != null) this.enemyHits.hit(ev.enemyId, heavy);
        if (ev.visualKind === 'overload_gatling') this.showWord('ZAP!', ev.x, ev.z);
        else if (heavy) this.showWord('KLANG!', ev.x, ev.z);
        if (ev.shielded) {
          this.spawnSparks(ev.x, 0.95, ev.z, 6, 0.0, 1.12);
          this.spawnFlash(ev.x, 0.95, ev.z + 0.2, 0.78, 0.07, 2.4, 0.35, 0.45);
          // 命中能量盾/偏转盾时弹落极少猩红能量碎晶（零气泡）
          const shieldKey = ev.enemyId ?? -1;
          const lastShieldChip = this.lastEnemyChipTime.get(shieldKey) ?? -Infinity;
          if (this.elapsedTime - lastShieldChip >= 0.16) {
            this.lastEnemyChipTime.set(shieldKey, this.elapsedTime);
            this.spawnShards(this.redShards, ev.x, 1.02, ev.z + 0.22, 1, 0.88, {
              colorHex: '#ff3454',
              scaleMin: 0.46,
              scaleRange: 0.28,
              dustStyle: 'none',
              heavy: false,
              baseVz: 2.4,
              lifeMin: 0.58,
              lifeRange: 0.22,
            });
          }
        } else {
          // 普攻克制不刷碎渣：完整护甲剥落由 syncDamageSnapshots 与敌体 3D 护甲板一一对应触发；此处仅暴击/弱点破招补 1 枚金属碎屑（零气泡）
          if (ev.crit || ev.weakpointExposed || ev.eliteWindowOpen) {
            const chipKey = ev.bossInstanceId !== undefined ? -1000 : (ev.enemyId ?? -2);
            const lastChip = this.lastEnemyChipTime.get(chipKey) ?? -Infinity;
            if (this.elapsedTime - lastChip >= 0.14) {
              this.lastEnemyChipTime.set(chipKey, this.elapsedTime);
              const [armorPrimary, armorAlt] = this.resolveActArmorColors(undefined, Boolean(ev.omegaExposeReason));
              this.spawnShards(
                this.whiteShards,
                ev.x,
                ev.bossInstanceId !== undefined ? 1.55 : 0.95,
                ev.z + 0.18,
                1,
                0.95,
                {
                  colorHex: armorPrimary,
                  altColorHex: armorAlt,
                  scaleMin: 0.58,
                  scaleRange: 0.34,
                  dustStyle: 'none',
                  heavy: false,
                  lifeMin: 0.65,
                  lifeRange: 0.24,
                },
              );
            }
          }
          if (this.lastEnemyChipTime.size > 64) {
            this.lastEnemyChipTime.clear();
          }
          // 七武器专属命中演出：仅对高频非暴击普攻记录限频，暴击/低频武器零写入且按敌人 ID 与 (x,z) 位置严格隔离键空间
          const vk = ev.visualKind;
          const throttleMs = ev.crit ? 0 : getWeaponHitThrottleMs(vk);
          if (throttleMs > 0) {
            const throttleKey =
              ev.enemyId !== undefined
                ? `${vk ?? 'rivet'}:e:${ev.enemyId}`
                : `${vk ?? 'rivet'}:p:${Math.round(ev.x * 2)}:${Math.round(ev.z)}`;
            const lastHitSec = this.lastWeaponHitTime.get(throttleKey) ?? -Infinity;
            if ((this.elapsedTime - lastHitSec) * 1000 < throttleMs) {
              continue;
            }
            this.lastWeaponHitTime.delete(throttleKey);
            this.lastWeaponHitTime.set(throttleKey, this.elapsedTime);
            if (this.lastWeaponHitTime.size > 48) {
              for (const [k, t] of this.lastWeaponHitTime) {
                if ((this.elapsedTime - t) * 1000 >= 50) this.lastWeaponHitTime.delete(k);
              }
              while (this.lastWeaponHitTime.size > 48) {
                const oldestKey = this.lastWeaponHitTime.keys().next().value;
                if (oldestKey === undefined) break;
                this.lastWeaponHitTime.delete(oldestKey);
              }
            }
          }
          const cnt = ev.crit ? 6 : 2;
          const spd = ev.crit ? 1.12 : 0.78;
          const sc = ev.crit ? 0.98 : 0.72;
          if (vk === 'arc_coil') {
            // 高压电弧：蓝紫电击分叉跳闪火花
            this.spawnColoredSparks(ev.x, 0.8, ev.z, cnt + 1, 0.82, 1.78, 3.0, spd * 1.18, sc * 1.06);
            this.spawnFlash(ev.x, 0.88, ev.z + 0.16, ev.crit ? 0.96 : 0.52, 0.06, 0.85, 1.8, 2.95);
          } else if (vk === 'sonic_cannon') {
            // 失真声波炮：品红局部波纹 + 命中共振冲击环
            this.spawnDirectionalSparks(ev.x, 0.84, ev.z, cnt + 1, 2.68, 0.36, 2.5, 0, 1.4, 0.4, 5.2, 1.8, 1.6, sc * 1.05, 1.1);
            this.spawnShockwave(ev.x, ev.z, '#e84aff', ev.crit ? 2.6 : 1.75);
            this.spawnFlash(ev.x, 0.88, ev.z + 0.18, ev.crit ? 1.02 : 0.62, 0.072, 2.65, 0.42, 2.5);
          } else if (vk === 'breach_shotgun' || vk === 'mech_flak') {
            // 穿甲重霰弹：宽幅横向碎甲扇面 + 暴击时碎甲片爆裂
            this.spawnDirectionalSparks(ev.x, 0.78, ev.z, cnt + 2, 2.9, 0.86, 0.24, 0, 2.2, 2.6, 7.6, 2.0, 2.2, sc * 1.1, 1.05);
            if (ev.crit) this.spawnShards(this.whiteShards, ev.x, 0.84, ev.z, 3, 1.05);
            this.spawnFlash(ev.x, 0.88, ev.z + 0.18, ev.crit ? 1.04 : 0.66, 0.068, 2.85, 1.02, 0.28);
          } else if (vk === 'micro_missile') {
            // 追踪微导弹：集中橙金爆心 + 外扩火花 + 小型爆烟团
            this.spawnColoredSparks(ev.x, 0.82, ev.z, cnt + 3, 2.85, 1.32, 0.32, spd * 1.24, sc * 1.12);
            this.spawnComicPuffs(ev.x, 0.72, ev.z + 0.1, 1, ev.crit ? 0.78 : 0.54, '#ffe4be', 1.6);
            this.spawnFlash(ev.x, 0.92, ev.z + 0.2, ev.crit ? 1.18 : 0.78, 0.082, 2.8, 1.62, 0.38);
          } else if (vk === 'overload_gatling') {
            // 过载加特林：沿射击方向喷出橙金灼热火星 + 紧致灼热点
            this.spawnDirectionalSparks(ev.x, 0.76, ev.z, cnt, 2.82, 1.98, 0.36, 0, 1.6, -4.4, 2.4, 1.8, 2.6, sc * 0.92, 0.85);
            this.spawnFlash(ev.x, 0.82, ev.z + 0.14, ev.crit ? 0.78 : 0.42, 0.045, 2.85, 2.05, 0.42);
          } else if (vk === 'dual_pulse') {
            // 双持微冲：独立命中斜切计数器，方向相反的两片电青斜切光痕不受其他武器开火干扰
            const slashDir = (this.dualPulseHitSeq++) % 2 === 0 ? 1 : -1;
            this.spawnDirectionalSparks(ev.x, 0.78, ev.z, cnt, 0.24, 2.52, 2.8, slashDir * 4.8, 2.8, 1.2, 1.4, 1.2, 1.0, sc * 0.96, 0.72);
            this.spawnFlash(ev.x, 0.84, ev.z + 0.14, ev.crit ? 0.82 : 0.44, 0.048, 0.32, 2.5, 2.8);
          } else {
            // 工业铆钉枪：十字铆接钢火花 + 沿反方向弹出的金属碎屑
            this.spawnDirectionalSparks(ev.x, 0.76, ev.z, cnt + 1, 0.72, 1.92, 2.38, 0, 3.2, 4.2, 3.6, 2.0, 1.8, sc, 0.95);
            this.spawnFlash(ev.x, 0.84, ev.z + 0.16, ev.crit ? 0.86 : heavy ? 0.72 : 0.42, ev.crit ? 0.065 : 0.052, 0.88, 2.08, 2.55);
          }
        }
      } else if (ev.type === 'kill_enemy') {
        if (this.killWindow <= 0) this.killCount = 0;
        this.killWindow = 0.16;
        if (++this.killCount === 2) this.showWord('BOOM!', ev.x, ev.z);
        const heavy = ev.kind === 'shieldbot' || ev.kind === 'heavy_mech';
        const [armorPrimary, armorAlt] = this.resolveActArmorColors();
        if (heavy) impactPunch = Math.max(impactPunch, 0.82);
        this.spawnSparks(ev.x, 0.68, ev.z, heavy ? 22 : 10, 0.25, heavy ? 1.35 : 1.0);
        // 普通杂兵击杀掉 3 片干净零件（不刷白气泡），重甲/盾卫击杀才带 1 块重型残骸触发克制落灰
        this.spawnShards(this.whiteShards, ev.x, 0.72, ev.z, heavy ? 4 : 3, heavy ? 1.25 : 0.94, {
          colorHex: armorPrimary,
          altColorHex: '#3c4958',
          scaleMin: heavy ? 0.86 : 0.6,
          scaleRange: heavy ? 0.68 : 0.42,
          heavy: false,
          dustStyle: 'none',
          lifeMin: 0.85,
          lifeRange: 0.3,
        });
        if (heavy) {
          this.spawnDetachedArmorPlate(ev.x, 0.95, ev.z, this.rand() < 0.5 ? -1 : 1, armorAlt, [1.9, 1.3, 1.8], true);
          this.spawnComicPuffs(ev.x, 0.58, ev.z, 2, 0.88, '#ffd2b8', 2.0);
        }
        this.spawnFlash(ev.x, 0.78, ev.z + 0.25, heavy ? 2.1 : 1.18, heavy ? 0.15 : 0.1, 2.4, 1.65, 0.48);
      } else if (ev.type === 'turret_deployed') {
        this.spawnSparks(ev.x, 0.22, ev.z, 18, 0.1, 1.15);
        this.spawnShockwave(ev.x, ev.z, '#ffaa28', 2.4);
      } else if (ev.type === 'squad_promoted') {
        impactPunch = Math.max(impactPunch, 0.95);
        this.spawnSparks(ev.x, 0.6, ev.z - 0.5, 34, 0.65, 1.55);
        this.spawnFlash(ev.x, 1.4, ev.z - 0.5, 3.2, 0.2, 0.55, 2.0, 2.6);
        onScorch?.(ev.x, ev.z - 0.8, 3.2);
      } else if (ev.type === 'shockwave') {
        const tint =
          ev.protocol && this.protocolAct !== 'act1' ? (this.protocolAct === 'act2' ? '#6cfaff' : '#ffce48') : ev.color;
        this.spawnShockwave(ev.x, ev.z, tint, ev.radius);
        if (this.protocolAct === 'act3' && ev.protocol) this.spawnShockwave(ev.x, ev.z, '#ff479e', ev.radius * 0.67);
      } else if (ev.type === 'chain_arc') {
        this.spawnChainArc(ev.x1, ev.z1, ev.x2, ev.z2);
        if (this.protocolAct !== 'act1')
          this.spawnShockwave(ev.x2, ev.z2, this.protocolAct === 'act2' ? '#6cfaff' : '#ff479e', 1.8);
      } else if (ev.type === 'boss_entry') {
        impactPunch = Math.max(impactPunch, 0.92);
        this.spawnShockwave(0, -12, '#ff2846', 10.5);
      } else if (ev.type === 'rail_fire') {
        impactPunch = Math.max(impactPunch, 0.95);
        const rx = getLaneHazardBounds(ev.lane).centerX;
        this.spawnSparks(rx, 0.65, -4, 24, 0.05, 1.5);
        this.spawnFlash(rx, 1.35, -10.5, 3.2, 0.18, 2.8, 0.35, 0.42);
      } else if (ev.type === 'omni_ring_burst') {
        const isOmega = Boolean(ev.omega);
        impactPunch = Math.max(impactPunch, isOmega ? 1.0 : 0.88);
        const rx = getLaneHazardBounds(ev.lane).centerX;
        this.spawnShockwave(rx, -4.5, isOmega ? '#ff1f4a' : '#ff4878', isOmega ? 6.6 : 5.2, isOmega, 'omni_ring');
        this.spawnShockwave(rx, -9.2, '#ffd25a', isOmega ? 5.6 : 4.4, false, 'omni_ring');
        this.spawnColoredSparks(rx, 0.85, -5.5, isOmega ? 34 : 22, 2.85, isOmega ? 0.28 : 0.45, isOmega ? 0.46 : 0.72, isOmega ? 1.55 : 1.35, isOmega ? 1.4 : 1.25, 'omni_ring');
        this.spawnFlash(rx, 1.25, -9.5, isOmega ? 3.8 : 3.0, isOmega ? 0.22 : 0.16, 2.9, isOmega ? 1.25 : 1.85, 0.55, 'omni_ring');
      } else if (ev.type === 'boss_phase') {
        if (ev.phase === 3) {
          // OMNI 四环全破进入总闸（phase 3）时定向回收残余数据环脉冲特效，完整保留末环破碎的金色冲击波与碎屑
          this.clearOmniRingBurstFx();
        }
        if (ev.phase === 4) {
          this.clearOmniRingBurstFx();
          impactPunch = Math.max(impactPunch, 1.0);
          this.spawnSparks(0, 2.6, -12, 52, 0.12, 1.9);
          this.spawnShards(this.redShards, 0, 2.6, -12, 20, 1.65);
          this.spawnShards(this.whiteShards, 0, 2.6, -12, 18, 1.55);
          this.spawnFlash(0, 2.8, -11.4, 4.8, 0.28, 2.95, 0.35, 0.52);
          this.spawnShockwave(0, -12, '#ff1f4a', 11.5, true);
          this.spawnShockwave(0, -12, '#ffd15c', 7.5, true);
        } else if (ev.phase === 2 || ev.phase === 3) {
          impactPunch = Math.max(impactPunch, ev.phase === 3 ? 0.94 : 0.78);
          this.spawnSparks(0, 2.2, -12, ev.phase === 3 ? 34 : 22, 0.3, ev.phase === 3 ? 1.55 : 1.25);
          if (ev.phase === 3) this.spawnShards(this.whiteShards, 0, 2.2, -12, 12, 1.3);
          this.spawnFlash(0, 2.4, -11.5, ev.phase === 3 ? 3.6 : 2.5, 0.2, 2.8, 1.15, 0.38);
        }
      } else if (ev.type === 'liberation') {
        impactPunch = Math.max(impactPunch, 1.0);
        this.spawnSparks(0, 2.4, -12, 46, 0.25, 1.85);
        this.spawnShards(this.whiteShards, 0, 2.2, -12, 22, 1.6);
        this.spawnFlash(0, 2.6, -12, 4.8, 0.32, 2.9, 2.25, 1.1);
      } else if (ev.type === 'breaker_cut') {
        impactPunch = Math.max(impactPunch, 0.72);
        this.spawnSparks(ev.x, 0.9, ev.z, 26, 0.85, 1.35);
        this.spawnFlash(ev.x, 1.0, ev.z, 2.2, 0.16, 0.45, 2.1, 2.75);
        this.spawnShockwave(ev.x, ev.z, '#4ae8ff', 4.5);
      } else if (ev.type === 'pylon_emp') {
        impactPunch = Math.max(impactPunch, 0.95);
        this.spawnSparks(ev.x, 1.4, ev.z, 36, 0.92, 1.65);
        this.spawnFlash(ev.x, 1.5, ev.z, 3.8, 0.22, 0.42, 2.2, 2.9);
        this.spawnShockwave(ev.x, ev.z, '#3be8ff', ev.radius);
      } else if (ev.type === 'mirage_revealed') {
        impactPunch = Math.max(impactPunch, 0.62);
        for (const side of [-1, 1]) {
          this.spawnShards(this.whiteShards, ev.x + side * 1.15, 1.62, ev.z, 6, 1.22);
          this.spawnColoredSparks(ev.x + side * 1.15, 1.42, ev.z, 7, 0.38, 1.67, 2.65, 1.25, 1);
        }
        this.spawnSparks(ev.x, 1.1, ev.z, 18, 0.6, 1.15);
        this.spawnFlash(ev.x, 1.2, ev.z, 2.4, 0.15, 2.4, 0.4, 1.6);
      } else if (ev.type === 'ally_relay') {
        impactPunch = Math.max(impactPunch, 0.75);
        switch (ev.ally) {
          case 'couriers':
            for (const x of [-0.88, 0.88]) this.spawnColoredSparks(x, 0.14, 0, 9, 0.48, 2, 2.65, 2.2, 0.8);
            break;
          case 'electricians':
            relaySource = { x: 0, z: PLAYER_Z - 8 };
            this.spawnFlash(0, 1.3, relaySource.z, 1.74, 0.13, 0.72, 1.8, 2.7);
            break;
          case 'tieshu':
            for (const x of [-2.56, 2.56]) {
              this.spawnColoredSparks(x, 1.1, PLAYER_Z - 8, 14, 2.76, 1.42, 0.24, 1.8, 1.27);
              this.spawnShockwave(x, PLAYER_Z - 8, '#ffb221', 2.65);
            }
            break;
          case 'sunian':
            this.spawnShockwave(0, -3, '#ff882b', 5.2);
            this.spawnShards(this.whiteShards, 0, 1.2, -7, 12, 1.4);
            break;
        }
      } else if (ev.type === 'meta_plaque_shattered') {
        impactPunch = Math.max(impactPunch, 1.0);
        this.spawnShards(this.whiteShards, 0, 2.6, -9, 28, 1.7);
        this.spawnShards(this.redShards, 0, 2.6, -9, 18, 1.5);
        this.spawnSparks(0, 2.6, -9, 44, 0.3, 1.75);
        this.spawnFlash(0, 2.6, -9, 4.5, 0.26, 2.8, 2.0, 0.55);
        this.spawnShockwave(0, -9, '#ffca2c', 9.0);
      } else if (ev.type === 'master_switch_pulled') {
        impactPunch = Math.max(impactPunch, 1.0);
        this.spawnSparks(0, 1.4, -2.5, 48, 0.35, 1.8);
        this.spawnFlash(0, 1.6, -2.5, 4.6, 0.3, 2.8, 2.15, 0.85);
        this.spawnShockwave(0, -2.5, '#ffca2c', 12.0);
      } else if (ev.type === 'arc_conduit_zap') {
        const ax = ev.lane === 0 ? -1.76 : 1.76;
        this.spawnSparks(ax, 0.25, -4, 12, 0.95, 1.1);
      }
    }
    return { impactPunch };
  }

  setProtocolAct(act: ActId) {
    if (this.protocolAct === act) return;
    this.protocolAct = act;
    for (const { color, original } of this.protocolColors) {
      if (act === 'act1') color.copy(original);
      else if (act === 'act2') color.setRGB(1.12, 2.4, 2.85);
      else color.setRGB(2.85, 1.48, 0.27);
      // 导弹同时参与分幕换色与预警淡化，先保存新幕原色，再应用当前亮度。
      const shot = this.shotMaterials.find(({ mat }) => mat.color === color);
      if (shot) {
        shot.color.copy(color);
        color.multiplyScalar(this.shotVisibility);
      }
    }
  }

  /** 同步当前视觉幕别，驱动碎甲材质配色与大坝湿滑水花扬尘样式。 */
  setSceneAct(act: ActId): void {
    this.sceneAct = act;
  }

  /**
   * 消费每帧只读敌兵/Boss 血量快照，与模型身上的真实 3D 护甲板严格 1:1 对应剥离（纯表现观察，零逻辑耦合）：
   * - 机制怪在 66%（左甲）与 33%（右甲）精确从对应挂载侧飞出同尺寸同色装甲板，不再无端刷小碎屑和气泡；
   * - 精英与 Act 2/3 Boss 在 80%/60%/40%/20% 精确剥离 4 块实体外挂重甲（ROUTE-01 由自身 3D 重甲板直驱）。
   */
  syncDamageSnapshots(enemies: readonly M1Enemy[], boss: M1BossState | null): number {
    let detachedCount = 0;
    const aliveIds = new Set<number>();
    const actCasing = this.sceneAct === 'act2' ? '#c57844' : this.sceneAct === 'act3' ? '#e4e8e7' : '#ecad2e';
    const actTrim = this.sceneAct === 'act2' ? '#478d89' : this.sceneAct === 'act3' ? '#cfa656' : '#4e6983';
    for (const e of enemies) {
      if (e.dead || e.maxHp <= 0 || e.isHoloDecoy) continue;
      // 仅对带实体可拆护甲的机制怪和盾卫触发对应装甲剥落；普通小蜂群由击杀爆裂表现
      if (e.role === 'drone') continue;
      aliveIds.add(e.id);
      const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
      const stage = ratio > 0.66 ? 2 : ratio > 0.33 ? 1 : 0;
      const prevStage = this.enemyArmorStage.get(e.id);
      if (prevStage !== undefined && stage < prevStage && e.z > -34 && e.z < 3.5) {
        // 阶段 2->1 掉左侧实体护甲板，阶段 1->0 掉右侧实体护甲板（若一次跳过两档则双侧齐飞）
        for (let s = prevStage; s > stage; s -= 1) {
          const side: -1 | 1 = s === 2 ? -1 : 1;
          let mountY = 1.25;
          let mountOffsetX = 0.72;
          let plateColor = actCasing;
          let plateAspect: readonly [number, number, number] = [2.4, 1.8, 2.0];
          if (e.role === 'sniper_drone') {
            mountY = 3.1;
            mountOffsetX = 0.82;
            plateColor = actCasing;
            plateAspect = [3.6, 2.4, 1.9];
          } else if (e.role === 'crane_builder') {
            mountY = 3.3;
            mountOffsetX = 0.92;
            plateColor = actTrim;
            plateAspect = [2.6, 4.2, 1.8];
          } else if (e.role === 'healer_bot') {
            mountY = 1.5;
            mountOffsetX = 0.54;
            plateColor = actTrim;
            plateAspect = [1.6, 4.0, 2.8];
          } else if (e.role === 'patch_drone') {
            mountY = 2.85;
            mountOffsetX = 0.56;
            plateColor = actCasing;
            plateAspect = [2.1, 2.4, 2.2];
          } else if (e.role === 'cargo_truck') {
            mountY = 1.05;
            mountOffsetX = 0.95;
            plateColor = '#d8962e';
            plateAspect = [2.6, 3.6, 2.4];
          } else if (e.role === 'shieldbot') {
            mountY = 1.18;
            mountOffsetX = 0.74;
            plateColor = this.sceneAct === 'act2' ? '#4d9290' : this.sceneAct === 'act3' ? '#e6ecf4' : '#dce6f0';
            plateAspect = [2.2, 3.0, 1.8];
          } else {
            mountY = e.role === 'audit_turret_drone' ? 2.1 : 1.15;
            mountOffsetX = 0.78;
            plateColor = this.sceneAct === 'act2' ? '#c87c45' : '#e6ecf4';
            plateAspect = [2.3, 2.8, 1.8];
          }
          this.spawnDetachedArmorPlate(e.x + side * mountOffsetX, mountY, e.z, side, plateColor, plateAspect, true);
          this.spawnSparks(e.x + side * mountOffsetX, mountY, e.z + 0.15, 6, 0.25, 1.05);
          detachedCount += 1;
        }
      }
      this.enemyArmorStage.set(e.id, stage);
    }
    if (this.enemyArmorStage.size > aliveIds.size + 16) {
      for (const id of this.enemyArmorStage.keys()) {
        if (!aliveIds.has(id)) {
          this.enemyArmorStage.delete(id);
        }
      }
    }

    if (boss && boss.active && boss.maxHp > 0 && typeof boss.phase === 'number') {
      const ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
      const stage = ratio > 0.8 ? 4 : ratio > 0.6 ? 3 : ratio > 0.4 ? 2 : ratio > 0.2 ? 1 : 0;
      if (this.trackedBossId !== boss.bossInstanceId) {
        this.trackedBossId = boss.bossInstanceId;
        this.trackedBossStage = stage;
      } else if (stage < this.trackedBossStage) {
        // ROUTE-01 自带 4 块真实粗黑描边 3D 重甲板在 Route01GantryBossRig 中直飞；此处为精英、VOLT-02 和 OMNI 发射匹配的 3D 护甲板
        if (boss.bossKind !== 'route01') {
          const isOmega = boss.bossKind === 'omni99' && boss.phase === 4;
          const [bossPrimary, bossAlt] = this.resolveActArmorColors(boss.bossKind, isOmega);
          for (let s = this.trackedBossStage; s > stage; s -= 1) {
            const side: -1 | 1 = s % 2 === 0 ? -1 : 1;
            const upper = s <= 2;
            const mountX = boss.x + side * (boss.isActBoss ? 1.85 : 1.15);
            const mountY = (boss.isActBoss ? 2.25 : 1.65) + (upper ? 0.68 : -0.15);
            this.spawnDetachedArmorPlate(
              mountX,
              mountY,
              boss.z + 0.55,
              side,
              upper ? bossAlt : bossPrimary,
              boss.isActBoss ? [3.8, 3.6, 2.2] : [2.8, 2.8, 1.9],
              true,
            );
            this.spawnSparks(mountX, mountY, boss.z + 0.65, 10, boss.bossKind === 'volt02' ? 0.72 : 0.25, 1.2);
          }
        } else {
          // ROUTE-01 每次重甲板脱离时补一簇焊点火花与受击星爆
          this.spawnSparks(boss.x, 2.6, boss.z + 0.6, 10, 0.25, 1.2);
        }
        detachedCount += 1;
        this.trackedBossStage = stage;
      }
    } else if (!boss || !boss.active) {
      this.trackedBossId = -1;
      this.trackedBossStage = 4;
    }
    return detachedCount;
  }

  /** 拉取本帧首次砸地的重型碎甲位置，供音频引擎叠加轻脆的碎片落地声。 */
  drainDebrisLandings(): Array<{ x: number; heavy: boolean }> {
    if (this.pendingDebrisLanded.length === 0) return [];
    const out = this.pendingDebrisLanded;
    this.pendingDebrisLanded = [];
    return out;
  }

  /** 定向回收 OMNI 数据环实发脉冲残留特效（不影响末环破碎、解放暖阳等其他特效）。 */
  clearOmniRingBurstFx(): void {
    for (const s of this.sparks) {
      if (s.active && s.sourceTag === 'omni_ring') {
        s.active = false;
        s.sourceTag = undefined;
      }
    }
    for (const f of this.flashes) {
      if (f.active && f.sourceTag === 'omni_ring') {
        f.active = false;
        f.sourceTag = undefined;
      }
    }
    for (const sw of this.shockwaves) {
      if (sw.active && sw.sourceTag === 'omni_ring') {
        sw.active = false;
        sw.sourceTag = undefined;
        sw.mesh.visible = false;
      }
    }
  }

  reset(): void {
    this.enemyHits.clear();
    this.killWindow = this.wordLife = 0;
    this.elapsedTime = 0;
    this.weaponVolleySeq.clear();
    this.dualPulseHitSeq = 0;
    this.lastWeaponHitTime.clear();
    this.lastEnemyChipTime.clear();
    this.lastGateHitValue.clear();
    this.enemyArmorStage.clear();
    this.trackedBossId = -1;
    this.trackedBossStage = 4;
    this.lastDebrisClinkTime = -Infinity;
    this.lastScrollDelta = 0;
    this.pendingDebrisLanded.length = 0;
    if (this.word) this.word.visible = false;
    this.word = null;
    for (const s of this.sparks) s.active = false;
    for (const sh of this.redShards) sh.active = false;
    for (const sh of this.whiteShards) sh.active = false;
    for (const f of this.flashes) f.active = false;
    for (const pf of this.puffs) pf.active = false;
    for (const sw of this.shockwaves) {
      sw.active = false;
      sw.mesh.visible = false;
    }
    for (const arc of this.chainArcs) {
      arc.active = false;
      arc.line.visible = false;
    }
  }

  getPoolStats() {
    return { ...this.lastPoolStats };
  }

  private resolveVisualKind(p: M1Projectile): ProjectileVisualKind {
    if (p.visualKind) return p.visualKind;
    if (p.isCrescent) return 'crescent_blade';
    if (p.kind === 'wave') return p.weaponId === 'sonic_cannon' ? 'sonic_cannon' : 'crescent_blade';
    if (p.kind === 'missile') return 'micro_missile';
    if (p.kind === 'mech') return 'mech_shell';
    if (p.kind === 'flak') return p.weaponId === 'breach_shotgun' ? 'breach_shotgun' : 'mech_flak';
    if (p.kind === 'gold') return 'turret_gold';
    if (p.kind === 'dash') return 'dash_bolt';
    if (p.weaponId === 'dual_pulse') return 'dual_pulse';
    if (p.weaponId === 'arc_coil') return 'arc_coil';
    if (p.weaponId === 'overload_gatling') return 'overload_gatling';
    return 'rivet';
  }

  update(
    dt: number,
    projectiles: readonly M1Projectile[],
    cameraPos: THREE.Vector3,
    bossWarning = false,
    scrollDelta = 0,
  ): void {
    this.elapsedTime += dt;
    this.lastScrollDelta = scrollDelta;
    // 普通弹道用加色材质模拟自发光。保留敌方预警、机甲重击与反制弹的原始亮度。
    const visibility = bossWarning ? THREE.MathUtils.damp(this.shotVisibility, .44, 24, dt) : 1;
    if (visibility !== this.shotVisibility) {
      for (const { mat, color, opacity } of this.shotMaterials) {
        mat.opacity = opacity * visibility;
        mat.color.copy(color).multiplyScalar(visibility);
      }
      this.shotVisibility = visibility;
    }
    // 1) 按独立 visualKind 分池渲染 7 种主武器 + 滑步月刃 + 炮台 + 机甲（空闲池 visible=false 零 DrawCall！）
    let ci = 0;
    let pi = 0;
    let ai = 0;
    let gti = 0;
    let gi = 0;
    let mi = 0;
    let msi = 0;
    let wi = 0;
    let si = 0;
    let sgi = 0;
    let fi = 0;
    let droppedProjectiles = 0;
    let arcTrailCount = 0;
    let sonicRingCount = 0;
    this.arcTrails.visible = false;
    this.sonicRings.visible = false;

    for (const p of projectiles) {
      const vk = this.resolveVisualKind(p);
      // 双持微冲优先读取发射时写入弹丸的只读 volleyParity（跨帧率与整轮提前消亡零错配），无此字段时回退 firedTick 奇偶
      const dualParity: 0 | 1 =
        vk === 'dual_pulse'
          ? (p.volleyParity ?? (p.firedTick !== undefined ? ((p.firedTick & 1) as 0 | 1) : 0))
          : 0;
      computeProjectileVisualPose(p, vk, dualParity, this.tmpP, this.tmpQ, this.tmpS);
      this.tmpV.set(p.vx, 0, p.vz);
      if (this.tmpV.lengthSq() < 1e-6) this.tmpV.set(0, 0, -1);
      else this.tmpV.normalize();

      // 独立武器拖尾：电弧线圈在任意幕均带折线闪电尾迹，声波炮在任意幕均带紫红共振环；协同协议继续叠加分幕拖尾
      const wantArcTrail =
        vk === 'arc_coil' || (this.protocolAct === 'act2' && p.kind !== 'cyan');
      const wantSonicRing =
        vk === 'sonic_cannon' || (this.protocolAct === 'act3' && p.kind !== 'cyan');
      if (wantArcTrail && arcTrailCount < 96) {
        const size = vk === 'arc_coil' ? 0.94 + Math.sin(p.life * 38 + p.id) * 0.24 : 0.92 + Math.sin(p.life * 30) * 0.24;
        const ox = this.tmpP.x;
        const oy = this.tmpP.y;
        const oz = this.tmpP.z;
        this.tmpP.addScaledVector(this.tmpV, -0.44);
        this.arcTrails.setMatrixAt(
          arcTrailCount++,
          this.tmpM.compose(this.tmpP, this.tmpQ, this.trailScale.set(size, size, 1)),
        );
        this.tmpP.set(ox, oy, oz);
      }
      if (wantSonicRing && sonicRingCount < 96) {
        const size = vk === 'sonic_cannon' ? 2.75 + (1 - Math.min(1, p.life / 0.82)) * 1.55 : p.kind === 'wave' ? 3.2 : 0.95;
        const ox = this.tmpP.x;
        const oy = this.tmpP.y;
        const oz = this.tmpP.z;
        this.tmpP.addScaledVector(this.tmpV, -0.5);
        this.sonicRings.setMatrixAt(
          sonicRingCount++,
          this.tmpM.compose(this.tmpP, this.tmpQ, this.trailScale.set(size, size, 1)),
        );
        this.tmpP.set(ox, oy, oz);
      }

      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
      if (vk === 'rivet' || vk === 'dash_bolt') {
        if (ci < 72) this.cyanBolts.setMatrixAt(ci++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'dual_pulse') {
        if (pi < 72) this.pulseBolts.setMatrixAt(pi++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'arc_coil') {
        if (ai < 40) this.arcOrbs.setMatrixAt(ai++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'overload_gatling') {
        if (gti < 80) this.gatlingTracers.setMatrixAt(gti++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'turret_gold') {
        if (gi < 40) this.goldBolts.setMatrixAt(gi++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'mech_shell') {
        if (mi < 24) this.mechBolts.setMatrixAt(mi++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'micro_missile') {
        if (msi < 36) {
          this.missileBolts.setMatrixAt(msi++, this.tmpM);
          if (this.rand() < 0.35) {
            // 尾焰将局部尾部喷口坐标经弹体完整缩放与 3D 俯仰/滚转变换到世界坐标，与抬升/俯冲喷口严格贴合
            computeMissileTailWorldPos(this.tmpP, this.tmpQ, this.tmpS, this.tmpTail);
            this.spawnSparks(
              this.tmpTail.x,
              Math.max(0.12, this.tmpTail.y),
              this.tmpTail.z,
              1,
              0.08,
              0.45,
            );
          }
        } else {
          droppedProjectiles += 1;
        }
      } else if (vk === 'crescent_blade') {
        if (wi < 12) this.waveBlades.setMatrixAt(wi++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'sonic_cannon') {
        if (si < 16) this.sonicWaves.setMatrixAt(si++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'breach_shotgun') {
        if (sgi < 48) this.shotgunPellets.setMatrixAt(sgi++, this.tmpM);
        else droppedProjectiles += 1;
      } else if (vk === 'mech_flak') {
        if (fi < 32) this.flakBlasts.setMatrixAt(fi++, this.tmpM);
        else droppedProjectiles += 1;
      }
    }
    if (arcTrailCount > 0) {
      this.arcTrails.count = arcTrailCount;
      this.arcTrails.visible = true;
      this.arcTrails.instanceMatrix.needsUpdate = true;
    }
    if (sonicRingCount > 0) {
      this.sonicRings.count = sonicRingCount;
      this.sonicRings.visible = true;
      this.sonicRings.instanceMatrix.needsUpdate = true;
    }
    // 无活动实例的弹道池直接关闭绘制，避免空提交 DrawCall
    this.cyanBolts.visible = ci > 0;
    this.pulseBolts.visible = pi > 0;
    this.arcOrbs.visible = ai > 0;
    this.gatlingTracers.visible = gti > 0;
    this.goldBolts.visible = gi > 0;
    this.mechBolts.visible = mi > 0;
    this.missileBolts.visible = msi > 0;
    this.waveBlades.visible = wi > 0;
    this.sonicWaves.visible = si > 0;
    this.shotgunPellets.visible = sgi > 0;
    this.flakBlasts.visible = fi > 0;
    this.cyanBolts.count = ci;
    this.pulseBolts.count = pi;
    this.arcOrbs.count = ai;
    this.gatlingTracers.count = gti;
    this.goldBolts.count = gi;
    this.mechBolts.count = mi;
    this.missileBolts.count = msi;
    this.waveBlades.count = wi;
    this.sonicWaves.count = si;
    this.shotgunPellets.count = sgi;
    this.flakBlasts.count = fi;
    if (ci > 0) this.cyanBolts.instanceMatrix.needsUpdate = true;
    if (pi > 0) this.pulseBolts.instanceMatrix.needsUpdate = true;
    if (ai > 0) this.arcOrbs.instanceMatrix.needsUpdate = true;
    if (gti > 0) this.gatlingTracers.instanceMatrix.needsUpdate = true;
    if (gi > 0) this.goldBolts.instanceMatrix.needsUpdate = true;
    if (mi > 0) this.mechBolts.instanceMatrix.needsUpdate = true;
    if (msi > 0) this.missileBolts.instanceMatrix.needsUpdate = true;
    if (wi > 0) this.waveBlades.instanceMatrix.needsUpdate = true;
    if (si > 0) this.sonicWaves.instanceMatrix.needsUpdate = true;
    if (sgi > 0) this.shotgunPellets.instanceMatrix.needsUpdate = true;
    if (fi > 0) this.flakBlasts.instanceMatrix.needsUpdate = true;
    this.lastPoolStats = {
      logicalProjectiles: projectiles.length,
      renderedProjectiles: ci + pi + ai + gti + gi + mi + msi + wi + si + sgi + fi,
      droppedProjectiles,
      activeDrawPools:
        (ci > 0 ? 1 : 0) +
        (pi > 0 ? 1 : 0) +
        (ai > 0 ? 1 : 0) +
        (gti > 0 ? 1 : 0) +
        (gi > 0 ? 1 : 0) +
        (mi > 0 ? 1 : 0) +
        (msi > 0 ? 1 : 0) +
        (wi > 0 ? 1 : 0) +
        (si > 0 ? 1 : 0) +
        (sgi > 0 ? 1 : 0) +
        (fi > 0 ? 1 : 0),
      totalDrawPools: 11,
    };

    // 2) 物理落地弹跳火星
    let sparkCount = 0;
    let flashCount = 0;
    for (let i = 0; i < this.sparks.length; i += 1) {
      const s = this.sparks[i]!;
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        continue;
      }
      s.vel.y -= 20.0 * dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.03) {
        s.pos.y = 0.03;
        s.vel.y = Math.abs(s.vel.y) * 0.48;
        s.vel.x *= 0.76;
        s.vel.z *= 0.76;
      }
      const fade = 1 - s.life / s.maxLife;
      const spd = s.vel.length();
      this.tmpV.copy(s.vel).normalize();
      this.tmpQ.setFromUnitVectors(this.zAxis, spd > 0.01 ? this.tmpV : this.yAxis);
      this.tmpS.set(s.scale * fade, s.scale * fade, s.scale * Math.min(2.6, 0.5 + spd * 0.24));
      this.tmpM.compose(s.pos, this.tmpQ, this.tmpS);
      this.sparksMesh.setMatrixAt(sparkCount, this.tmpM);
      this.sparksMesh.setColorAt(sparkCount++, s.color);
      if (s.star && flashCount < GOLD_STARS) {
        const size = 0.3 * Math.sqrt(fade);
        this.tmpQ.setFromUnitVectors(this.zAxis, this.tmpV.copy(cameraPos).sub(s.pos).normalize());
        this.tmpM.compose(s.pos, this.tmpQ, this.tmpS.set(size, size, 1));
        this.flashesMesh.setMatrixAt(flashCount, this.tmpM);
        this.flashesMesh.setColorAt(flashCount++, s.color);
      }
    }
    this.sparksMesh.count = sparkCount;
    if (sparkCount) this.sparksMesh.instanceMatrix.needsUpdate = true;
    if (sparkCount && this.sparksMesh.instanceColor) this.sparksMesh.instanceColor.needsUpdate = true;

    // 3) 翻滚能量玻璃与瓷白/金属护甲碎片（首触地激起落灰/水花，落地后随跑道滚退再淡出）
    const stepShards = (pool: Shard[], mesh: THREE.InstancedMesh) => {
      let shardCount = 0;
      for (let i = 0; i < pool.length; i += 1) {
        const sh = pool[i]!;
        if (!sh.active) continue;
        sh.life += dt;
        if (sh.life >= sh.maxLife) {
          sh.active = false;
          continue;
        }
        if (sh.settled) {
          // 落地滞留碎片严丝合缝贴合跑道向镜头后方滚走，彻底消除“地面滑冰”漂浮感
          sh.pos.z += this.lastScrollDelta;
          sh.pos.y = 0.042;
        } else {
          sh.vel.y -= 18.5 * dt;
          sh.pos.addScaledVector(sh.vel, dt);
          sh.pos.z += this.lastScrollDelta * 0.22;
          sh.rot.x += sh.angVel.x * dt;
          sh.rot.y += sh.angVel.y * dt;
          sh.rot.z += sh.angVel.z * dt;
          if (sh.pos.y <= 0.045) {
            sh.pos.y = 0.045;
            if (sh.bounces === 0) {
              if (sh.heavy && sh.dustStyle !== 'none') {
                this.spawnGroundDust(sh.pos.x, sh.pos.z, sh.scale, sh.dustStyle, sh.heavy);
              }
              if (sh.dustStyle !== 'none' && this.elapsedTime - this.lastDebrisClinkTime >= 0.085) {
                this.lastDebrisClinkTime = this.elapsedTime;
                this.pendingDebrisLanded.push({ x: sh.pos.x, heavy: sh.heavy });
              }
            }
            sh.bounces += 1;
            const bounceVy = Math.abs(sh.vel.y) * 0.36;
            if (sh.bounces >= 2 || bounceVy < 0.85) {
              sh.settled = true;
              sh.vel.set(0, 0, 0);
              sh.angVel.set(0, 0, 0);
              // 躺平贴地姿态，并保证落地后至少在跑道上随地面滞留可见 0.75~1.05s 再缩小消失
              sh.rot.x = 0;
              sh.rot.z *= 0.2;
              if (sh.dustStyle !== 'none') {
                sh.maxLife = Math.max(sh.maxLife, sh.life + (sh.heavy ? 1.05 : 0.78));
              }
            } else {
              sh.vel.y = bounceVy;
              sh.vel.x *= 0.56;
              sh.vel.z *= 0.45;
              sh.angVel.multiplyScalar(0.55);
            }
          }
        }
        const fade = sh.life > sh.maxLife * 0.74 ? 1 - (sh.life - sh.maxLife * 0.74) / (sh.maxLife * 0.26) : 1;
        const fScale = sh.scale * Math.max(0.04, fade);
        this.tmpE.copy(sh.rot);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpS.set(fScale * sh.aspectX, fScale * sh.aspectY, fScale * sh.aspectZ);
        this.tmpM.compose(sh.pos, this.tmpQ, this.tmpS);
        mesh.setMatrixAt(shardCount, this.tmpM);
        mesh.setColorAt(shardCount++, sh.color);
      }
      mesh.count = shardCount;
      mesh.visible = shardCount > 0;
      if (shardCount) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    };
    stepShards(this.redShards, this.redShardsMesh);
    stepShards(this.whiteShards, this.whiteShardsMesh);

    // 4) 朝向相机的《打啪叽》粗黑墨线漫画冲击星爆
    for (let i = 0; i < this.flashes.length; i += 1) {
      const f = this.flashes[i]!;
      if (!f.active) continue;
      if (f.presented) f.life += dt;
      if (f.life >= f.maxLife) {
        f.active = false;
        continue;
      }
      const p = 1 - f.life / f.maxLife;
      const sc = f.maxScale * (0.18 + 0.82 * p);
      this.tmpP.copy(cameraPos).sub(f.pos).normalize();
      this.tmpQ.setFromUnitVectors(this.zAxis, this.tmpP);
      this.tmpE.set(0, 0, f.rotZ);
      this.tmpQ.multiply(new THREE.Quaternion().setFromEuler(this.tmpE));
      this.tmpS.set(sc, sc, 1);
      this.tmpM.compose(f.pos, this.tmpQ, this.tmpS);
      this.flashesMesh.setMatrixAt(flashCount, this.tmpM);
      this.flashesMesh.setColorAt(flashCount++, f.color);
    }
    this.flashesMesh.count = flashCount;
    if (flashCount) this.flashesMesh.instanceMatrix.needsUpdate = true;
    if (flashCount && this.flashesMesh.instanceColor) this.flashesMesh.instanceColor.needsUpdate = true;

    // 4.5) 朝向相机的《打啪叽》手绘黑墨线漫画烟雾/漂移尘团
    let puffCount = 0;
    for (let i = 0; i < this.puffs.length; i += 1) {
      const pf = this.puffs[i]!;
      if (!pf.active) continue;
      pf.life += dt;
      if (pf.life >= pf.maxLife) {
        pf.active = false;
        continue;
      }
      pf.pos.addScaledVector(pf.vel, dt);
      if (pf.groundDust) {
        pf.pos.z += this.lastScrollDelta * 0.78;
        pf.vel.multiplyScalar(0.86);
      } else {
        pf.vel.multiplyScalar(0.92);
      }
      const t = pf.life / pf.maxLife;
      const pop = pf.groundDust
        ? (t < 0.22 ? t / 0.22 : 1 - (t - 0.22) / 0.78)
        : (t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75);
      const sc = Math.max(0.06, pf.maxScale * (pf.groundDust ? 0.42 + 0.88 * pop : 0.35 + 0.75 * pop));
      this.tmpP.copy(cameraPos).sub(pf.pos).normalize();
      this.tmpQ.setFromUnitVectors(this.zAxis, this.tmpP);
      this.tmpE.set(0, 0, pf.rotZ + t * 0.6);
      this.tmpQ.multiply(new THREE.Quaternion().setFromEuler(this.tmpE));
      this.tmpS.set(pf.groundDust ? sc * 1.18 : sc, pf.groundDust ? sc * 0.48 : sc, 1);
      this.tmpM.compose(pf.pos, this.tmpQ, this.tmpS);
      this.puffsMesh.setMatrixAt(puffCount, this.tmpM);
      this.puffsMesh.setColorAt(puffCount++, pf.color);
    }
    this.puffsMesh.count = puffCount;
    if (puffCount) this.puffsMesh.instanceMatrix.needsUpdate = true;
    if (puffCount && this.puffsMesh.instanceColor) this.puffsMesh.instanceColor.needsUpdate = true;

    // 5) 地面扩散冲击波环
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.life += dt;
      if (sw.life >= sw.maxLife) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const t = sw.life / sw.maxLife;
      const easeOut = 1 - (1 - t) * (1 - t);
      sw.mesh.scale.setScalar(THREE.MathUtils.lerp(0.35, sw.maxRadius, Math.min(1, easeOut / 0.92)));
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.92;
    }

    // 6) 链式过载电弧衰减
    for (const arc of this.chainArcs) {
      if (!arc.active) continue;
      arc.life += dt;
      if (arc.life >= arc.maxLife) {
        arc.active = false;
        arc.line.visible = false;
      }
    }
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
    this.disposables.length = 0;
  }
}
