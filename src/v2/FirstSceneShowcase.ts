import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { RenderPoolStats } from '../engine/battleTelemetry';
import { V2CombatFxSystem } from './v2CombatFx';
import {
  buildBatchedWorldAndProps,
  createEngineerSquadRig,
  createSpiderSwarmRig,
  createV2Materials,
  createWeldedTurretHeads,
  type EngineerSquadRig,
  type SpiderSwarmRig,
  type V2Materials,
  type WeldedTurretPairRig,
} from './v2Models';
import {
  CinematicGradeShader,
  createAdaptiveShieldMaterial,
  createHazardBlastRingMaterial,
  createHologramGateMaterial,
  createHologramScanGridMaterial,
  createLaserWallMaterial,
  createServerRackLedMaterial,
  createVolumetricShaftMaterial,
  createWatcherCoreMaterial,
  createWetObsidianReflectorShader,
} from './v2Shaders';
import {
  createCorridorSkyTexture,
  createGateTypographyTexture,
  createSciFiStudioEnv,
  createSoftGlowTexture,
  createStarFlareTexture,
} from './v2Textures';

/**
 * OVERCONTROL v2 纯代码第 1 章「进游戏第一幕」（404 物流枢纽审查廊 × SQ-00 离线工程班）：
 * - 100% 纯代码（Three.js + 自定义 GLSL Shader + 实时 Reflector 潮湿黑曜石平面倒影 + 多通道程序化 PBR + 全合批与 InstancedMesh）；
 * - 主角为 SQ-00 离线工程班（安全琥珀黄头盔/深海蓝防电弧工装/黄黑高压电池包与弯曲铜缆/工业铆钉步枪）+ 路旁焊装双管微型支援炮台；
 * - 敌阵为多片分段瓷白机械蜘蛛潮（精准三点向量捕食者机械足 + 上倾猩红复眼）+ 403 自适应盾卫重型精英；
 * - 全部静态建筑与机关大合批 + 动态角色/蜘蛛/弹幕全实例化，严格将整帧 DrawCalls 压至 ~120 以内保障手机满帧！
 */
export interface V2RenderMetrics {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  width: number;
  height: number;
  dpr: number;
  renderPools?: RenderPoolStats;
}

export interface V2DebugOptions {
  reflectorEnabled: boolean;
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  animPlaying: boolean;
  swipeSensitivity?: '48' | '62';
}

export class FirstSceneShowcase {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private envTex: THREE.Texture;
  private skyTex: THREE.Texture;
  private mats: V2Materials;

  private floorReflector: Reflector;
  private fallbackFloor: THREE.Mesh;
  private animatedUniforms: Array<{ value: number }> = [];
  private watcherGroup = new THREE.Group();
  private watcherRings: THREE.Mesh[] = [];

  private squadRig!: EngineerSquadRig;
  private turretRig!: WeldedTurretPairRig;
  private spiderRig!: SpiderSwarmRig;
  private combatFx!: V2CombatFxSystem;
  private redGateMat!: THREE.ShaderMaterial;
  private redGateChargeBar: THREE.Mesh | null = null;
  private amberCoreCrystal: THREE.Mesh | null = null;
  private muzzleBounceLight!: THREE.PointLight;

  private engineerCooldowns = [0.02, 0.09, 0.0, 0.14, 0.06];
  private engineerRecoils = [0, 0, 0, 0, 0];
  private turretCooldowns = [0.04, 0.11];
  private turretNextBarrel: [0 | 1, 0 | 1] = [0, 1];
  private turretRecoils: [number, number][] = [
    [0, 0],
    [0, 0],
  ];
  private weldSparkTimer = 0;
  private redGateHitPulse = 0;
  private redGateCharge = 0.66;

  private extraDisposables: Array<{ dispose: () => void }> = [];

  private targetSquadX = 0;
  private currentSquadX = 0;
  private pointerDown = false;
  private lastClientX = 0;
  private rafId = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private lastViewportW = 0;
  private lastViewportH = 0;
  private lastViewportDpr = 0;

  private debugOpts: V2DebugOptions = {
    reflectorEnabled: true,
    bloomEnabled: true,
    shadowsEnabled: true,
    animPlaying: true,
  };
  private simTime = 0;
  private lastRafMs = 0;
  private fpsFrames = 0;
  private fpsAccumMs = 0;
  private frameMsSmooth = 16.6;
  private onMetrics?: (m: V2RenderMetrics) => void;

  constructor(container: HTMLElement, onMetrics?: (m: V2RenderMetrics) => void) {
    this.container = container;
    this.onMetrics = onMetrics;
    const width = Math.max(1, Math.round(container.clientWidth || window.innerWidth || 390));
    const height = Math.max(1, Math.round(container.clientHeight || window.innerHeight || 844));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.skyTex = createCorridorSkyTexture();
    this.scene.background = this.skyTex;
    this.scene.fog = new THREE.Fog('#aebcc7', 26, 78);

    this.envTex = createSciFiStudioEnv(this.renderer);
    this.scene.environment = this.envTex;

    const aspect = width / height;
    const isPortrait = aspect < 0.78;
    this.camera = new THREE.PerspectiveCamera(this.computeResponsiveFov(aspect), aspect, 0.2, 160);
    // 主相机渲染 Layer 0（含倒影主体）+ Layer 1（细微配件/地面贴花），Reflector 自动仅反射 Layer 0 省下大量 DrawCalls！
    this.camera.layers.enable(1);
    this.camera.position.set(0, isPortrait ? 6.4 : 6.15, isPortrait ? 12.4 : 13.1);
    this.camera.lookAt(0, isPortrait ? 1.9 : 1.75, -15.5);
    this.lastViewportW = width;
    this.lastViewportH = height;
    this.lastViewportDpr = dpr;

    this.mats = createV2Materials();
    this.setupLights();

    // 1) 无限延展潮湿黑曜石实时倒影跑道（长度拉长至 140m，在浓雾中自然消融零截断硬边！）
    const floorShader = createWetObsidianReflectorShader();
    this.animatedUniforms.push(floorShader.uniforms.uTime);
    const reflGeo = new THREE.PlaneGeometry(8.6, 140);
    this.floorReflector = new Reflector(reflGeo, {
      shader: floorShader,
      textureWidth: Math.min(512, Math.floor(width * 0.9)),
      textureHeight: Math.min(512, Math.floor(height * 0.9)),
      clipBias: 0.004,
      multisample: 0,
    });
    this.floorReflector.rotation.x = -Math.PI / 2;
    this.floorReflector.position.set(0, 0, -54);
    this.scene.add(this.floorReflector);

    this.fallbackFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(8.6, 140),
      new THREE.MeshStandardMaterial({ color: '#0d131c', roughness: 0.28, metalness: 0.65 }),
    );
    this.fallbackFloor.rotation.x = -Math.PI / 2;
    this.fallbackFloor.position.set(0, -0.01, -54);
    this.fallbackFloor.receiveShadow = true;
    this.fallbackFloor.visible = false;
    this.scene.add(this.fallbackFloor);
    this.extraDisposables.push(this.fallbackFloor.geometry, this.fallbackFloor.material as THREE.Material);

    this.buildWorldAndCombat();

    // 预热 1.15 秒实时战斗，进场首帧即为高速倾泻火力与火星四溅的高燃瞬间
    for (let i = 0; i < 46; i += 1) {
      this.stepSimulation(0.025);
    }

    // 2) 电影级 HDR 后处理
    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.composer.setSize(width, height);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.24, 0.34, 1.04);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.composer.addPass(new ShaderPass(CinematicGradeShader));

    this.bindEvents();
    this.animate();
  }

  private setupLights(): void {
    const hemi = new THREE.HemisphereLight('#bfd4e6', '#0a0f17', 0.54);
    this.scene.add(hemi);

    // 顶部略偏左建筑天光（拉出立体建筑投影与装甲折面明暗，不泛平白）
    const keyLight = new THREE.DirectionalLight('#e4f0fc', 2.25);
    keyLight.position.set(-9, 25, 13);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 52;
    keyLight.shadow.camera.left = -8.5;
    keyLight.shadow.camera.right = 8.5;
    keyLight.shadow.camera.top = 15;
    keyLight.shadow.camera.bottom = -22;
    keyLight.shadow.bias = -0.0006;
    this.scene.add(keyLight);

    // 远端猩红主脑局部点光（只染红远端巨球周边，绝不把前景混凝土侧墙染成玩具红！）
    const watcherPointLight = new THREE.PointLight('#ff1832', 22, 34, 1.5);
    watcherPointLight.position.set(0, 9.2, -38);

    // 克制前景暖白轮廓补光（精准雕刻工程班头盔、防电弧蓝衣与铜缆质感，绝不过曝发黄！）
    const squadRimLight = new THREE.PointLight('#ffe0b8', 2.6, 11, 1.7);
    squadRimLight.position.set(-2.5, 3.8, 5.4);

    const cyanGateLight = new THREE.PointLight('#14d8ff', 7.2, 11.5, 1.6);
    cyanGateLight.position.set(-1.9, 1.5, -5.6);
    const redGateLight = new THREE.PointLight('#ff1834', 8.2, 11.5, 1.6);
    redGateLight.position.set(1.9, 1.5, -5.6);
    const amberCoreLight = new THREE.PointLight('#ff8616', 8.5, 8.5, 1.7);
    amberCoreLight.position.set(1.35, 1.1, -2.35);

    this.muzzleBounceLight = new THREE.PointLight('#38e2ff', 4.2, 8.5, 1.8);
    this.muzzleBounceLight.position.set(0.0, 1.65, 2.3);

    this.scene.add(watcherPointLight, squadRimLight, cyanGateLight, redGateLight, amberCoreLight, this.muzzleBounceLight);
  }

  private buildWorldAndCombat(): void {
    const serverLedMat = createServerRackLedMaterial();
    const scanGridMat = createHologramScanGridMaterial();
    const shaftMat = createVolumetricShaftMaterial();
    const blastRingMat = createHazardBlastRingMaterial();
    const laserWallMat = createLaserWallMaterial();
    const shieldMat = createAdaptiveShieldMaterial();
    const watcherMat = createWatcherCoreMaterial();

    const blueTxt = createGateTypographyTexture('+12', '覆写增员', false);
    const redTxt = createGateTypographyTexture('-6', '射击反转', true);
    const blueGateMat = createHologramGateMaterial(false, blueTxt);
    this.redGateMat = createHologramGateMaterial(true, redTxt);

    const starTex = createStarFlareTexture('rgba(255,255,255,1)', 'rgba(72,226,255,0.65)');
    const warmGlowTex = createSoftGlowTexture('rgba(255,180,90,0.9)', 'rgba(255,72,28,0.34)');

    this.animatedUniforms.push(
      serverLedMat.uniforms.uTime,
      scanGridMat.uniforms.uTime,
      shaftMat.uniforms.uTime,
      blastRingMat.uniforms.uTime,
      laserWallMat.uniforms.uTime,
      shieldMat.uniforms.uTime,
      watcherMat.uniforms.uTime,
      blueGateMat.uniforms.uTime,
      this.redGateMat.uniforms.uTime,
    );
    this.extraDisposables.push(
      serverLedMat,
      scanGridMat,
      shaftMat,
      blastRingMat,
      laserWallMat,
      shieldMat,
      watcherMat,
      blueTxt,
      redTxt,
      blueGateMat,
      this.redGateMat,
      starTex,
      warmGlowTex,
    );

    // 1) 大合批静态建筑 + 双门框 + 橙核笼 + 激光柱 + 炮台焊装底座
    const world = buildBatchedWorldAndProps(this.mats, {
      serverLedMat,
      scanGridMat,
      shaftMat,
      blueGateMat,
      redGateMat: this.redGateMat,
      blastRingMat,
      laserWallMat,
    });
    this.scene.add(world.group);
    this.redGateChargeBar = world.redGateChargeBar;
    this.amberCoreCrystal = world.amberCoreCrystal;
    this.extraDisposables.push(...world.geometries);

    // 2) 远端血曜石 AI 监视巨球（ROUTE-01，精准落在高空镂空桁架下方留出完整球冠与光环呼吸空间！）
    this.watcherGroup.position.set(0, 8.75, -46);
    const sphereGeo = new THREE.SphereGeometry(3.45, 44, 32);
    this.watcherGroup.add(new THREE.Mesh(sphereGeo, watcherMat));
    this.extraDisposables.push(sphereGeo);

    const gimbalGeo = new THREE.TorusGeometry(4.25, 0.08, 10, 56);
    const gimbal = new THREE.Mesh(gimbalGeo, this.mats.obsidian);
    gimbal.rotation.set(1.08, 0.26, 0);
    gimbal.layers.set(1);
    this.watcherGroup.add(gimbal);
    this.watcherRings.push(gimbal);
    this.extraDisposables.push(gimbalGeo);

    const ringGeo = new THREE.TorusGeometry(4.85, 0.025, 8, 56);
    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.45, 0.14, 0.2),
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.set(-0.82, 0.58, 0);
    ring.layers.set(1);
    this.watcherGroup.add(ring);
    this.watcherRings.push(ring);
    this.extraDisposables.push(ringGeo, ringMat);

    const redGlowTex = createSoftGlowTexture('rgba(220, 24, 42, 0.5)', 'rgba(150, 10, 22, 0.14)');
    const haloMat = new THREE.SpriteMaterial({
      map: redGlowTex,
      transparent: true,
      opacity: 0.46,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.scale.set(13.0, 13.0, 1);
    haloSprite.position.z = -0.8;
    haloSprite.layers.set(1);
    this.watcherGroup.add(haloSprite);
    this.extraDisposables.push(redGlowTex, haloMat);
    this.scene.add(this.watcherGroup);

    // 3) 15 台高精捕食者机械蜘蛛（含 403 自适应盾卫重型精英）
    this.spiderRig = createSpiderSwarmRig(this.mats, shieldMat);
    this.scene.add(this.spiderRig.group);
    this.extraDisposables.push(...this.spiderRig.geometries);

    // 4) 主角：SQ-00 离线工程班（5 名精细工程师）+ 2 座焊装双管支援炮台
    this.squadRig = createEngineerSquadRig(this.mats);
    this.scene.add(this.squadRig.group);
    this.extraDisposables.push(...this.squadRig.geometries);

    this.turretRig = createWeldedTurretHeads(this.mats, world.turretBasePositions);
    this.scene.add(this.turretRig.group);
    this.extraDisposables.push(...this.turretRig.geometries);

    // 5) 实时物理弹道、火星与碎裂粒子系统
    this.combatFx = new V2CombatFxSystem(this.mats, starTex, warmGlowTex);
    this.scene.add(this.combatFx.group);
  }

  private stepSimulation(dt: number): void {
    this.simTime += dt;
    const t = this.simTime;

    for (const u of this.animatedUniforms) {
      u.value = t;
    }

    this.currentSquadX += (this.targetSquadX - this.currentSquadX) * Math.min(1, dt * 8);
    const squadShiftX = this.currentSquadX * 0.55;

    for (let i = 0; i < this.engineerRecoils.length; i += 1) {
      this.engineerRecoils[i] = Math.max(0, this.engineerRecoils[i]! - dt * 7.5);
    }
    for (let i = 0; i < 2; i += 1) {
      this.turretRecoils[i]![0] = Math.max(0, this.turretRecoils[i]![0] - dt * 9.0);
      this.turretRecoils[i]![1] = Math.max(0, this.turretRecoils[i]![1] - dt * 9.0);
    }
    this.redGateHitPulse = Math.max(0, this.redGateHitPulse - dt * 6.5);
    this.redGateMat.uniforms.uHitPulse!.value = this.redGateHitPulse;

    this.redGateCharge = 0.68 + Math.sin(t * 2.1) * 0.04 + this.redGateHitPulse * 0.03;
    this.redGateMat.uniforms.uCharge!.value = this.redGateCharge;
    if (this.redGateChargeBar) {
      this.redGateChargeBar.scale.x = 2.92 * Math.min(0.95, this.redGateCharge);
    }

    // 两个略偏外缘的红门弹着点，让火光和碎玻璃环绕 -6 爆发，绝不遮挡 -6 数字本身！
    const gateHit1 = new THREE.Vector3(0.96, 1.92, -5.48);
    const gateHit2 = new THREE.Vector3(2.84, 0.78, -5.48);

    for (let i = 0; i < 5; i += 1) {
      this.engineerCooldowns[i]! -= dt;
      if (this.engineerCooldowns[i]! <= 0) {
        this.engineerCooldowns[i] = 0.145 + (i % 3) * 0.022;
        this.engineerRecoils[i] = 1.0;

        const base = this.squadRig.unitBases[i]!;
        const muzzleOff = this.squadRig.muzzleOffsets[i]!;
        const muzzleWorld = new THREE.Vector3(base.x + squadShiftX + muzzleOff.x, muzzleOff.y, base.z + muzzleOff.z);

        if (i < 3) {
          const aim = i === 2 ? gateHit2 : gateHit1;
          const jittered = aim.clone().add(new THREE.Vector3(Math.sin(t * 17 + i) * 0.14, Math.cos(t * 13 + i) * 0.1, 0));
          this.combatFx.fireBolt(muzzleWorld, jittered, 'cyan', 'redGate');
        } else {
          const spIdx = i === 3 ? 1 : 2;
          const spPos = this.spiderRig.spiderPositions[spIdx] ?? new THREE.Vector3(0, 0.7, -11);
          this.combatFx.fireBolt(muzzleWorld, new THREE.Vector3(spPos.x, spPos.y + 0.15, spPos.z + 0.25), 'cyan', 'spider', spIdx);
        }
      }
    }

    for (let ti = 0; ti < 2; ti += 1) {
      this.turretCooldowns[ti]! -= dt;
      if (this.turretCooldowns[ti]! <= 0) {
        this.turretCooldowns[ti] = 0.135;
        const b = this.turretNextBarrel[ti]!;
        this.turretNextBarrel[ti] = b === 0 ? 1 : 0;
        this.turretRecoils[ti]![b] = 1.0;

        const muzzle = this.turretRig.getMuzzleWorld(ti, b);
        if (ti === 0) {
          const spIdx = b === 0 ? 0 : 1;
          const spPos = this.spiderRig.spiderPositions[spIdx]!;
          this.combatFx.fireBolt(muzzle, new THREE.Vector3(spPos.x, spPos.y + 0.18, spPos.z + 0.2), 'gold', 'spider', spIdx);
        } else {
          const aim = b === 0 ? gateHit2 : gateHit1;
          this.combatFx.fireBolt(muzzle, aim.clone(), 'gold', 'redGate');
        }
      }
    }

    this.weldSparkTimer -= dt;
    if (this.weldSparkTimer <= 0) {
      this.weldSparkTimer = 0.18;
      this.combatFx.spawnWeldSparks(this.turretRig.positions[Math.floor(t * 5) % 2]!);
    }

    const avgRecoil = (this.engineerRecoils[0]! + this.engineerRecoils[2]! + this.engineerRecoils[4]!) / 3;
    this.muzzleBounceLight.intensity = 2.8 + avgRecoil * 3.8;
    this.muzzleBounceLight.position.x = squadShiftX;

    this.squadRig.update(t, squadShiftX, this.engineerRecoils);
    this.turretRig.update(t, this.turretRecoils);
    this.spiderRig.update(t, dt);

    this.watcherGroup.position.y = 8.75 + Math.sin(t * 1.05) * 0.2;
    this.watcherRings.forEach((ring, idx) => {
      ring.rotation.z += dt * (idx % 2 === 0 ? 0.34 : -0.26);
      ring.rotation.x += dt * (idx === 1 ? 0.16 : -0.1);
    });

    if (this.amberCoreCrystal) {
      this.amberCoreCrystal.rotation.y += dt * 1.4;
      const p = 0.96 + Math.sin(t * 5.2) * 0.06;
      this.amberCoreCrystal.scale.set(p, 1.32 * p, p);
    }

    const leaderBase = this.squadRig.unitBases[2]!;
    const leaderMuzzle = new THREE.Vector3(
      leaderBase.x + squadShiftX + this.squadRig.muzzleOffsets[2]!.x,
      this.squadRig.muzzleOffsets[2]!.y,
      leaderBase.z + this.squadRig.muzzleOffsets[2]!.z,
    );
    this.combatFx.update(dt, t, this.camera.position, leaderMuzzle, gateHit1, this.spiderRig.spiderPositions, {
      onRedGateHit: () => {
        this.redGateHitPulse = 1.0;
      },
      onSpiderHit: (idx) => {
        this.spiderRig.triggerHit(idx);
      },
    });
  }

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDown = true;
    this.lastClientX = e.clientX;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.pointerDown) return;
    const dx = e.clientX - this.lastClientX;
    this.lastClientX = e.clientX;
    this.targetSquadX = Math.max(-1.0, Math.min(1.0, this.targetSquadX + dx * 0.0055));
  };

  private onPointerUp = () => {
    this.pointerDown = false;
  };

  /**
   * 响应式水平保真 FOV 计算：
   * - 竖屏（Safari 浏览器短视口 390×664 vs iOS 主屏幕满屏 393×852）：锁定水平可视走廊宽度（HFOV ≈ 25°），
   *   保证角色、焊装炮台与双闸门在浏览器和主屏幕桌面端均保持一致比例且绝不拉伸形变；
   * - 桌面宽屏（aspect >= 0.78）：收紧垂直 FOV（44° → 38°），避免超宽屏边缘广角拉伸。
   */
  private computeResponsiveFov(aspect: number): number {
    if (aspect < 0.78) {
      const tanHalfH = Math.tan(THREE.MathUtils.degToRad(12.5));
      const vFov = THREE.MathUtils.radToDeg(2 * Math.atan(tanHalfH / Math.max(0.35, aspect)));
      return THREE.MathUtils.clamp(vFov, 44, 54);
    }
    const wideT = THREE.MathUtils.clamp((aspect - 0.78) / 1.0, 0, 1);
    return THREE.MathUtils.lerp(44, 38, wideT);
  }

  private syncViewportSize(force = false): void {
    if (this.disposed) return;
    const width = Math.max(1, Math.round(this.container.clientWidth || window.innerWidth || 390));
    const height = Math.max(1, Math.round(this.container.clientHeight || window.innerHeight || 844));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!force && width === this.lastViewportW && height === this.lastViewportH && dpr === this.lastViewportDpr) {
      return;
    }
    this.lastViewportW = width;
    this.lastViewportH = height;
    this.lastViewportDpr = dpr;

    const aspect = width / height;
    this.camera.fov = this.computeResponsiveFov(aspect);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);

    // 同步 Reflector 反射缓冲比例，杜绝窗口/地址栏/PWA 模式尺寸变动后倒影拉伸
    const reflW = Math.max(64, Math.min(512, Math.round(width * 0.9)));
    const reflH = Math.max(64, Math.min(512, Math.round(height * 0.9)));
    this.floorReflector.getRenderTarget().setSize(reflW, reflH);
  }

  private onResize = () => {
    this.syncViewportSize();
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    window.visualViewport?.addEventListener('resize', this.onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.syncViewportSize());
      this.resizeObserver.observe(this.container);
    }
  }

  setDebugOptions(next: Partial<V2DebugOptions>): void {
    this.debugOpts = { ...this.debugOpts, ...next };
    this.floorReflector.visible = this.debugOpts.reflectorEnabled;
    this.fallbackFloor.visible = !this.debugOpts.reflectorEnabled;
    this.bloomPass.enabled = this.debugOpts.bloomEnabled;
    this.renderer.shadowMap.enabled = this.debugOpts.shadowsEnabled;
  }

  private animate = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    // 每帧零开销核对容器实际像素尺寸，确保 Safari 地址栏伸缩或 PWA 模式切换瞬间零拉伸零错位
    this.syncViewportSize();
    const frameStart = performance.now();
    const rawMs = this.lastRafMs > 0 ? Math.max(1, frameStart - this.lastRafMs) : 16.67;
    this.lastRafMs = frameStart;
    const dt = Math.min(0.05, rawMs / 1000);

    if (this.debugOpts.animPlaying) {
      this.stepSimulation(dt);
    }

    const isPortrait = this.camera.aspect < 0.78;
    const baseY = isPortrait ? 6.4 : 6.15;
    const baseZ = isPortrait ? 12.4 : 13.1;
    this.camera.position.x = this.currentSquadX * 0.35 + Math.sin(this.simTime * 0.55) * 0.06;
    this.camera.position.y = baseY + Math.cos(this.simTime * 0.7) * 0.04;
    this.camera.position.z = baseZ;
    this.camera.lookAt(this.currentSquadX * 0.16, isPortrait ? 1.9 : 1.75, -15.5);

    this.renderer.info.reset();
    this.composer.render();

    this.frameMsSmooth += (rawMs - this.frameMsSmooth) * 0.2;
    this.fpsFrames += 1;
    this.fpsAccumMs += rawMs;
    if (this.fpsAccumMs >= 400) {
      const fps = (this.fpsFrames * 1000) / Math.max(1, this.fpsAccumMs);
      this.fpsFrames = 0;
      this.fpsAccumMs = 0;
      this.onMetrics?.({
        fps,
        frameMs: this.frameMsSmooth,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        width: this.container.clientWidth || 390,
        height: this.container.clientHeight || 844,
        dpr: this.renderer.getPixelRatio(),
      });
    }
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    window.visualViewport?.removeEventListener('resize', this.onResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.floorReflector.dispose();
    this.combatFx.dispose();
    this.mats.dispose();
    this.envTex.dispose();
    this.skyTex.dispose();
    this.extraDisposables.forEach((d) => d.dispose());
    this.composer.dispose();
    this.renderer.dispose();
    if (dom.parentNode) {
      dom.parentNode.removeChild(dom);
    }
  }
}
