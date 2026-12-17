import * as THREE from 'three';
import type { V2Materials } from './v2Models';

interface Projectile {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  target: THREE.Vector3;
  remainingDist: number;
  kind: 'cyan' | 'gold';
  hitType: 'redGate' | 'spider';
  spiderIdx: number;
}

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

interface ShardParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angVel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  bounces: number;
}

interface FlashEvent {
  active: boolean;
  pos: THREE.Vector3;
  life: number;
  maxLife: number;
  maxScale: number;
  color: THREE.Color;
}

export interface CombatFxCallbacks {
  onRedGateHit: () => void;
  onSpiderHit: (spiderIndex: number) => void;
}

/**
 * 100% 纯代码高爽感实时战斗特效与物理粒子引擎（全 InstancedMesh 对象池）：
 * - 仅占 ~9 个 DrawCalls，同时驱动 360+ 活体弹道、枪口爆焰、落地弹跳火星、飞溅红门玻璃渣、瓷白碎甲、退壳弹壳与动态分叉电弧！
 * - 支持初始化预热（warmup），确保进场第一帧就是高速倾泻火力与火星飞溅的震撼战斗画面！
 */
export class V2CombatFxSystem {
  readonly group = new THREE.Group();

  private cyanBoltsMesh: THREE.InstancedMesh;
  private goldBoltsMesh: THREE.InstancedMesh;
  private sparksMesh: THREE.InstancedMesh;
  private redShardsMesh: THREE.InstancedMesh;
  private whiteShardsMesh: THREE.InstancedMesh;
  private casingsMesh: THREE.InstancedMesh;
  private flashesMesh: THREE.InstancedMesh;

  // 实时高频刷新的锯齿分叉电蓝过载电弧（非静态冻结管！）
  private arcMainLine: THREE.Line;
  private arcBranchLine: THREE.Line;
  private arcMainPositions: Float32Array;
  private arcBranchPositions: Float32Array;
  private arcJitterAccum = 0;

  // 周期性中景敌潮碎甲爆破冲击波环 + 核心爆闪
  private shockRing: THREE.Mesh;
  private blastFlash: THREE.Sprite;
  private blastGlow: THREE.Sprite;
  private blastTimer = 0.65;
  private blastOrigin = new THREE.Vector3(-0.55, 1.15, -13.1);
  private blastPhase = 0; // 0..1 爆破展开进度

  private cyanPool: Projectile[] = [];
  private goldPool: Projectile[] = [];
  private sparkPool: SparkParticle[] = [];
  private redShardPool: ShardParticle[] = [];
  private whiteShardPool: ShardParticle[] = [];
  private casingPool: ShardParticle[] = [];
  private flashPool: FlashEvent[] = [];

  private disposables: Array<{ dispose: () => void }> = [];
  private randSeed = 90404;

  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpE = new THREE.Euler();
  private readonly tmpS = new THREE.Vector3();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly yAxis = new THREE.Vector3(0, 1, 0);
  private readonly hiddenM = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(mats: V2Materials, starTex: THREE.Texture, glowTex: THREE.Texture) {
    // 1) 工程师青蓝铆钉电弧弹（64 发池）
    const cyanGeo = new THREE.BoxGeometry(0.052, 0.052, 1.18);
    const cyanMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.32, 1.8, 2.5),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.cyanBoltsMesh = new THREE.InstancedMesh(cyanGeo, cyanMat, 64);
    this.cyanBoltsMesh.frustumCulled = false;

    // 2) 路旁焊装炮台熔金重型铆钉曳光弹（40 发池）
    const goldGeo = new THREE.BoxGeometry(0.062, 0.062, 1.08);
    const goldMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.45, 1.48, 0.32),
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.goldBoltsMesh = new THREE.InstancedMesh(goldGeo, goldMat, 40);
    this.goldBoltsMesh.frustumCulled = false;

    // 3) 落地弹跳物理火星（160 颗池，按实例着色支持白热/金橙/电青火星）
    const sparkGeo = new THREE.BoxGeometry(0.032, 0.032, 0.28);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.sparksMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, 160);
    this.sparksMesh.frustumCulled = false;

    // 4) 红门崩裂飞溅 3D 晶体碎片（56 片池）
    const redShardGeo = new THREE.ConeGeometry(0.11, 0.28, 3);
    redShardGeo.scale(1, 1, 0.16);
    this.redShardsMesh = new THREE.InstancedMesh(redShardGeo, mats.shardRed, 56);
    this.redShardsMesh.frustumCulled = false;

    // 5) 机械蜘蛛爆裂瓷白装甲碎片（40 片池）
    const whiteShardGeo = new THREE.BoxGeometry(0.18, 0.04, 0.24);
    this.whiteShardsMesh = new THREE.InstancedMesh(whiteShardGeo, mats.shardWhite, 40);
    this.whiteShardsMesh.frustumCulled = false;
    this.whiteShardsMesh.layers.set(1);

    // 6) 抛壳黄铜/钢铆钉弹壳（36 枚池，仅主相机渲染）
    const casingGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.075, 6);
    this.casingsMesh = new THREE.InstancedMesh(casingGeo, mats.copper, 36);
    this.casingsMesh.frustumCulled = false;
    this.casingsMesh.layers.set(1);

    // 7) 枪口与弹着点星芒爆闪（20 枚交叉面片池，仅 1 DrawCall！）
    const f1 = new THREE.PlaneGeometry(1, 1);
    const f2 = new THREE.PlaneGeometry(1, 1);
    f2.rotateY(Math.PI / 2);
    const flashGeo = new THREE.PlaneGeometry(1, 1);
    f1.dispose();
    f2.dispose();
    const flashMat = new THREE.MeshBasicMaterial({
      map: starTex,
      color: '#ffffff',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.flashesMesh = new THREE.InstancedMesh(flashGeo, flashMat, 20);
    this.flashesMesh.frustumCulled = false;

    // 8) 实时动态跳动锯齿电蓝过载电弧（主电弧 + 分叉电弧，每 45ms 重算顶点）
    this.arcMainPositions = new Float32Array(18 * 3);
    this.arcBranchPositions = new Float32Array(10 * 3);
    const arcMainGeo = new THREE.BufferGeometry();
    arcMainGeo.setAttribute('position', new THREE.BufferAttribute(this.arcMainPositions, 3));
    const arcBranchGeo = new THREE.BufferGeometry();
    arcBranchGeo.setAttribute('position', new THREE.BufferAttribute(this.arcBranchPositions, 3));
    const arcMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(0.42, 1.95, 2.55),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.arcMainLine = new THREE.Line(arcMainGeo, arcMat);
    this.arcBranchLine = new THREE.Line(arcBranchGeo, arcMat);
    this.arcMainLine.frustumCulled = false;
    this.arcBranchLine.frustumCulled = false;

    // 9) 中景敌潮碎甲冲击波与瞬间光学爆闪
    const shockGeo = new THREE.RingGeometry(0.75, 0.96, 36);
    const shockMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.58, 1.85, 2.35),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.shockRing = new THREE.Mesh(shockGeo, shockMat);
    this.shockRing.rotation.set(-0.95, 0.25, 0);

    const flashSpMat = new THREE.SpriteMaterial({
      map: starTex,
      color: '#ffdfba',
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.blastFlash = new THREE.Sprite(flashSpMat);

    const glowSpMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: '#ff7426',
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.blastGlow = new THREE.Sprite(glowSpMat);

    this.group.add(
      this.cyanBoltsMesh,
      this.goldBoltsMesh,
      this.sparksMesh,
      this.redShardsMesh,
      this.whiteShardsMesh,
      this.casingsMesh,
      this.flashesMesh,
      this.arcMainLine,
      this.arcBranchLine,
      this.shockRing,
      this.blastFlash,
      this.blastGlow,
    );

    this.disposables.push(
      cyanGeo,
      cyanMat,
      goldGeo,
      goldMat,
      sparkGeo,
      sparkMat,
      redShardGeo,
      whiteShardGeo,
      casingGeo,
      flashGeo,
      flashMat,
      arcMainGeo,
      arcBranchGeo,
      arcMat,
      shockGeo,
      shockMat,
      flashSpMat,
      glowSpMat,
    );

    // 初始化所有对象池
    for (let i = 0; i < 64; i += 1) {
      this.cyanPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        target: new THREE.Vector3(),
        remainingDist: 0,
        kind: 'cyan',
        hitType: 'redGate',
        spiderIdx: -1,
      });
    }
    for (let i = 0; i < 40; i += 1) {
      this.goldPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        target: new THREE.Vector3(),
        remainingDist: 0,
        kind: 'gold',
        hitType: 'redGate',
        spiderIdx: -1,
      });
    }
    for (let i = 0; i < 160; i += 1) {
      this.sparkPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.4,
        scale: 1,
        color: new THREE.Color(2.2, 1.35, 0.35),
      });
    }
    for (let i = 0; i < 56; i += 1) {
      this.redShardPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.9,
        scale: 1,
        bounces: 0,
      });
    }
    for (let i = 0; i < 40; i += 1) {
      this.whiteShardPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        life: 0,
        maxLife: 1.0,
        scale: 1,
        bounces: 0,
      });
    }
    for (let i = 0; i < 36; i += 1) {
      this.casingPool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angVel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.75,
        scale: 1,
        bounces: 0,
      });
    }
    for (let i = 0; i < 20; i += 1) {
      this.flashPool.push({
        active: false,
        pos: new THREE.Vector3(),
        life: 0,
        maxLife: 0.06,
        maxScale: 0.6,
        color: new THREE.Color('#82f0ff'),
      });
    }
  }

  private rand(): number {
    this.randSeed = (this.randSeed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.randSeed ^ (this.randSeed >>> 15), 1 | this.randSeed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  fireBolt(
    origin: THREE.Vector3,
    target: THREE.Vector3,
    kind: 'cyan' | 'gold',
    hitType: 'redGate' | 'spider',
    spiderIdx = -1,
  ): void {
    const pool = kind === 'cyan' ? this.cyanPool : this.goldPool;
    const slot = pool.find((p) => !p.active);
    if (!slot) return;

    const dir = target.clone().sub(origin);
    const dist = Math.max(0.1, dir.length());
    dir.divideScalar(dist);
    const speed = kind === 'cyan' ? 42 : 48;

    slot.active = true;
    slot.pos.copy(origin);
    slot.vel.copy(dir).multiplyScalar(speed);
    slot.target.copy(target);
    slot.remainingDist = dist;
    slot.kind = kind;
    slot.hitType = hitType;
    slot.spiderIdx = spiderIdx;

    // 枪口瞬时闪焰 + 抛壳
    this.spawnFlash(
      origin,
      kind === 'cyan' ? 0.56 : 0.64,
      0.065,
      kind === 'cyan' ? new THREE.Color(0.55, 1.85, 2.3) : new THREE.Color(2.3, 1.55, 0.45),
    );
    this.spawnCasing(origin);
  }

  spawnWeldSparks(basePos: THREE.Vector3): void {
    for (let i = 0; i < 2; i += 1) {
      const s = this.sparkPool.find((p) => !p.active);
      if (!s) break;
      const a = this.rand() * Math.PI * 2;
      s.active = true;
      s.pos.set(basePos.x + Math.cos(a) * 0.42, 0.08, basePos.z + Math.sin(a) * 0.42);
      s.vel.set(Math.cos(a) * (1.2 + this.rand() * 2.2), 2.4 + this.rand() * 3.0, Math.sin(a) * (1.2 + this.rand() * 2.2));
      s.life = 0;
      s.maxLife = 0.28 + this.rand() * 0.22;
      s.scale = 0.65 + this.rand() * 0.5;
      s.color.setRGB(2.4, 1.4 + this.rand() * 0.5, 0.32);
    }
  }

  private spawnFlash(pos: THREE.Vector3, maxScale: number, maxLife: number, color: THREE.Color): void {
    const f = this.flashPool.find((x) => !x.active);
    if (!f) return;
    f.active = true;
    f.pos.copy(pos);
    f.life = 0;
    f.maxLife = maxLife;
    f.maxScale = maxScale;
    f.color.copy(color);
  }

  private spawnCasing(origin: THREE.Vector3): void {
    const c = this.casingPool.find((x) => !x.active);
    if (!c) return;
    c.active = true;
    c.pos.set(origin.x + 0.08, origin.y + 0.04, origin.z + 0.35);
    c.vel.set(1.6 + this.rand() * 1.4, 2.4 + this.rand() * 1.3, 0.4 + this.rand() * 0.8);
    c.rot.set(this.rand() * 6, this.rand() * 6, this.rand() * 6);
    c.angVel.set(10 + this.rand() * 8, 8 + this.rand() * 8, 12 + this.rand() * 8);
    c.life = 0;
    c.maxLife = 0.65 + this.rand() * 0.25;
    c.scale = 1.0;
    c.bounces = 0;
  }

  private spawnSparks(pos: THREE.Vector3, count: number, cyanRatio: number, speedMult = 1.0): void {
    for (let i = 0; i < count; i += 1) {
      const s = this.sparkPool.find((p) => !p.active);
      if (!s) break;
      const a = this.rand() * Math.PI * 2;
      const spd = (2.6 + this.rand() * 6.8) * speedMult;
      s.active = true;
      s.pos.copy(pos);
      s.vel.set(Math.cos(a) * spd, (1.8 + this.rand() * 5.2) * speedMult, 1.4 + this.rand() * 4.5);
      s.life = 0;
      s.maxLife = 0.3 + this.rand() * 0.36;
      s.scale = 0.75 + this.rand() * 0.85;
      if (this.rand() < cyanRatio) {
        s.color.setRGB(0.45, 1.9, 2.5);
      } else {
        s.color.setRGB(2.4, 1.15 + this.rand() * 0.65, 0.22);
      }
    }
  }

  private spawnRedGateShards(pos: THREE.Vector3, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const sh = this.redShardPool.find((p) => !p.active);
      if (!sh) break;
      sh.active = true;
      sh.pos.set(pos.x + (this.rand() - 0.5) * 0.35, pos.y + (this.rand() - 0.5) * 0.35, pos.z + 0.12);
      sh.vel.set((this.rand() - 0.5) * 5.2, 1.8 + this.rand() * 3.8, 2.2 + this.rand() * 4.2);
      sh.rot.set(this.rand() * 6, this.rand() * 6, this.rand() * 6);
      sh.angVel.set((this.rand() - 0.5) * 14, (this.rand() - 0.5) * 14, (this.rand() - 0.5) * 14);
      sh.life = 0;
      sh.maxLife = 0.78 + this.rand() * 0.45;
      sh.scale = 0.65 + this.rand() * 0.9;
      sh.bounces = 0;
    }
  }

  triggerSpiderShatterBurst(origin: THREE.Vector3): void {
    this.blastOrigin.copy(origin);
    this.blastPhase = 0.001;
    this.spawnSparks(origin, 22, 0.25, 1.45);
    this.spawnFlash(origin, 2.2, 0.16, new THREE.Color(2.3, 1.45, 0.6));

    for (let i = 0; i < 14; i += 1) {
      const sh = this.whiteShardPool.find((p) => !p.active);
      if (!sh) break;
      const a = (i / 14) * Math.PI * 2 + this.rand() * 0.4;
      sh.active = true;
      sh.pos.copy(origin);
      sh.vel.set(Math.cos(a) * (3.2 + this.rand() * 4.5), 3.4 + this.rand() * 4.8, Math.sin(a) * (2.6 + this.rand() * 4.0));
      sh.rot.set(this.rand() * 6, this.rand() * 6, this.rand() * 6);
      sh.angVel.set((this.rand() - 0.5) * 16, (this.rand() - 0.5) * 16, (this.rand() - 0.5) * 16);
      sh.life = 0;
      sh.maxLife = 0.95 + this.rand() * 0.45;
      sh.scale = 0.7 + this.rand() * 0.95;
      sh.bounces = 0;
    }
  }

  private updateDynamicArc(dt: number, time: number, start: THREE.Vector3, end: THREE.Vector3): void {
    // 周期性过载电弧连发（约 65% 占空比闪烁脉冲，每 45ms 重塑锯齿折点，彻底告别死板冻结粗管！）
    const cycle = time % 1.05;
    const visible = cycle < 0.68;
    this.arcMainLine.visible = visible;
    this.arcBranchLine.visible = visible && cycle < 0.52;
    if (!visible) return;

    this.arcJitterAccum += dt;
    if (this.arcJitterAccum < 0.045) return;
    this.arcJitterAccum = 0;

    const segs = 18;
    const branchStart = new THREE.Vector3();
    for (let i = 0; i < segs; i += 1) {
      const u = i / (segs - 1);
      const p = new THREE.Vector3().lerpVectors(start, end, u);
      const env = Math.sin(u * Math.PI);
      if (i > 0 && i < segs - 1) {
        p.x += (this.rand() - 0.5) * 0.56 * env;
        p.y += (this.rand() - 0.5) * 0.44 * env;
      }
      this.arcMainPositions[i * 3] = p.x;
      this.arcMainPositions[i * 3 + 1] = p.y;
      this.arcMainPositions[i * 3 + 2] = p.z;
      if (i === 9) branchStart.copy(p);
    }
    (this.arcMainLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    const branchEnd = end.clone().add(new THREE.Vector3(0.62, -0.58, 0.05));
    const bSegs = 10;
    for (let i = 0; i < bSegs; i += 1) {
      const u = i / (bSegs - 1);
      const p = new THREE.Vector3().lerpVectors(branchStart, branchEnd, u);
      const env = Math.sin(u * Math.PI);
      if (i > 0 && i < bSegs - 1) {
        p.x += (this.rand() - 0.5) * 0.42 * env;
        p.y += (this.rand() - 0.5) * 0.36 * env;
      }
      this.arcBranchPositions[i * 3] = p.x;
      this.arcBranchPositions[i * 3 + 1] = p.y;
      this.arcBranchPositions[i * 3 + 2] = p.z;
    }
    (this.arcBranchLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  update(
    dt: number,
    time: number,
    cameraPos: THREE.Vector3,
    foremanMuzzle: THREE.Vector3,
    arcTarget: THREE.Vector3,
    spiderPositions: THREE.Vector3[],
    callbacks: CombatFxCallbacks,
  ): void {
    // 1) 更新实飞弹道池（青蓝铆钉电弧弹 & 熔金重炮弹）
    const stepProjectiles = (pool: Projectile[], mesh: THREE.InstancedMesh) => {
      for (let i = 0; i < pool.length; i += 1) {
        const p = pool[i]!;
        if (!p.active) {
          mesh.setMatrixAt(i, this.hiddenM);
          continue;
        }
        const stepDist = p.vel.length() * dt;
        p.pos.addScaledVector(p.vel, dt);
        p.remainingDist -= stepDist;

        if (p.remainingDist <= 0) {
          p.active = false;
          mesh.setMatrixAt(i, this.hiddenM);
          if (p.hitType === 'redGate') {
            callbacks.onRedGateHit();
            this.spawnSparks(p.target, 6, 0.55, 1.0);
            this.spawnRedGateShards(p.target, 2);
            this.spawnFlash(
              p.target,
              0.56,
              0.075,
              p.kind === 'cyan' ? new THREE.Color(0.55, 1.75, 2.25) : new THREE.Color(2.2, 1.38, 0.35),
            );
          } else {
            callbacks.onSpiderHit(p.spiderIdx);
            this.spawnSparks(p.target, 5, 0.25, 0.95);
            this.spawnFlash(p.target, 0.62, 0.075, new THREE.Color(2.2, 1.32, 0.42));
          }
          continue;
        }

        this.tmpV.copy(p.vel).normalize();
        this.tmpQ.setFromUnitVectors(this.zAxis, this.tmpV);
        this.tmpS.set(1, 1, 1);
        this.tmpM.compose(p.pos, this.tmpQ, this.tmpS);
        mesh.setMatrixAt(i, this.tmpM);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    stepProjectiles(this.cyanPool, this.cyanBoltsMesh);
    stepProjectiles(this.goldPool, this.goldBoltsMesh);

    // 2) 更新落地弹跳物理火星（真实重力 + 速度拉伸 + 黑曜石地面反弹！）
    for (let i = 0; i < this.sparkPool.length; i += 1) {
      const s = this.sparkPool[i]!;
      if (!s.active) {
        this.sparksMesh.setMatrixAt(i, this.hiddenM);
        continue;
      }
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        this.sparksMesh.setMatrixAt(i, this.hiddenM);
        continue;
      }
      s.vel.y -= 19.5 * dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.03) {
        s.pos.y = 0.03;
        s.vel.y = Math.abs(s.vel.y) * 0.48;
        s.vel.x *= 0.78;
        s.vel.z *= 0.78;
      }

      const fade = 1 - s.life / s.maxLife;
      const spd = s.vel.length();
      this.tmpV.copy(s.vel).normalize();
      this.tmpQ.setFromUnitVectors(this.zAxis, spd > 0.01 ? this.tmpV : this.yAxis);
      this.tmpS.set(s.scale * fade, s.scale * fade, s.scale * Math.min(2.6, 0.5 + spd * 0.24));
      this.tmpM.compose(s.pos, this.tmpQ, this.tmpS);
      this.sparksMesh.setMatrixAt(i, this.tmpM);
      this.sparksMesh.setColorAt(i, s.color);
    }
    this.sparksMesh.instanceMatrix.needsUpdate = true;
    if (this.sparksMesh.instanceColor) this.sparksMesh.instanceColor.needsUpdate = true;

    // 3) 更新翻滚碎片与抛壳物理（红门晶体渣、瓷白碎甲、铆钉弹壳）
    const stepShards = (pool: ShardParticle[], mesh: THREE.InstancedMesh, gravity: number) => {
      for (let i = 0; i < pool.length; i += 1) {
        const sh = pool[i]!;
        if (!sh.active) {
          mesh.setMatrixAt(i, this.hiddenM);
          continue;
        }
        sh.life += dt;
        if (sh.life >= sh.maxLife) {
          sh.active = false;
          mesh.setMatrixAt(i, this.hiddenM);
          continue;
        }
        sh.vel.y -= gravity * dt;
        sh.pos.addScaledVector(sh.vel, dt);
        sh.rot.x += sh.angVel.x * dt;
        sh.rot.y += sh.angVel.y * dt;
        sh.rot.z += sh.angVel.z * dt;

        if (sh.pos.y < 0.04) {
          sh.pos.y = 0.04;
          sh.vel.y = Math.abs(sh.vel.y) * 0.42;
          sh.vel.x *= 0.72;
          sh.vel.z *= 0.72;
          sh.angVel.multiplyScalar(0.68);
          sh.bounces += 1;
        }

        const fade = sh.life > sh.maxLife * 0.7 ? 1 - (sh.life - sh.maxLife * 0.7) / (sh.maxLife * 0.3) : 1;
        this.tmpE.copy(sh.rot);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpS.setScalar(sh.scale * Math.max(0.05, fade));
        this.tmpM.compose(sh.pos, this.tmpQ, this.tmpS);
        mesh.setMatrixAt(i, this.tmpM);
      }
      mesh.instanceMatrix.needsUpdate = true;
    };

    stepShards(this.redShardPool, this.redShardsMesh, 14.5);
    stepShards(this.whiteShardPool, this.whiteShardsMesh, 15.5);
    stepShards(this.casingPool, this.casingsMesh, 18.0);

    // 4) 更新朝向相机的瞬时星芒爆闪
    for (let i = 0; i < this.flashPool.length; i += 1) {
      const f = this.flashPool[i]!;
      if (!f.active) {
        this.flashesMesh.setMatrixAt(i, this.hiddenM);
        continue;
      }
      f.life += dt;
      if (f.life >= f.maxLife) {
        f.active = false;
        this.flashesMesh.setMatrixAt(i, this.hiddenM);
        continue;
      }
      const p = 1 - f.life / f.maxLife;
      const sc = f.maxScale * (0.45 + 0.55 * Math.sin(p * Math.PI));
      this.tmpP.copy(cameraPos).sub(f.pos).normalize();
      this.tmpQ.setFromUnitVectors(this.zAxis, this.tmpP);
      this.tmpS.set(sc, sc, 1);
      this.tmpM.compose(f.pos, this.tmpQ, this.tmpS);
      this.flashesMesh.setMatrixAt(i, this.tmpM);
      this.flashesMesh.setColorAt(i, f.color);
    }
    this.flashesMesh.instanceMatrix.needsUpdate = true;
    if (this.flashesMesh.instanceColor) this.flashesMesh.instanceColor.needsUpdate = true;

    // 5) 实时动态跳动过载电弧
    this.updateDynamicArc(dt, time, foremanMuzzle, arcTarget);

    // 6) 周期性中景蜘蛛爆裂碎甲高光演出（每 1.35 秒触发一次真实爆破扩散）
    this.blastTimer -= dt;
    if (this.blastTimer <= 0 && spiderPositions.length > 5) {
      this.blastTimer = 1.35;
      const targetIdx = Math.floor(time * 2.3) % 2 === 0 ? 5 : 1;
      const spPos = spiderPositions[targetIdx]!;
      this.triggerSpiderShatterBurst(new THREE.Vector3(spPos.x, spPos.y + 0.52, spPos.z));
    }

    if (this.blastPhase > 0 && this.blastPhase < 1) {
      this.blastPhase = Math.min(1, this.blastPhase + dt * 1.65);
      const t = this.blastPhase;
      const easeOut = 1 - (1 - t) * (1 - t);
      this.shockRing.visible = true;
      this.blastFlash.visible = t < 0.45;
      this.blastGlow.visible = t < 0.85;

      this.shockRing.position.copy(this.blastOrigin);
      this.shockRing.scale.setScalar(0.35 + easeOut * 2.2);
      (this.shockRing.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.78;

      this.blastFlash.position.copy(this.blastOrigin);
      const fs = (1 - t / 0.45) * 3.4;
      this.blastFlash.scale.set(Math.max(0.01, fs), Math.max(0.01, fs), 1);

      this.blastGlow.position.copy(this.blastOrigin);
      const gs = 1.8 + easeOut * 3.2;
      this.blastGlow.scale.set(gs, gs, 1);
      (this.blastGlow.material as THREE.SpriteMaterial).opacity = Math.max(0, (1 - t / 0.85) * 0.75);
    } else {
      this.shockRing.visible = false;
      this.blastFlash.visible = false;
      this.blastGlow.visible = false;
    }
  }

  dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
