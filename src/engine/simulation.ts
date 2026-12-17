import { BLUEPRINTS, WEAPONS } from '../content/blueprints';
import { SQUAD_MAP } from '../content/squads';
import type { DomainId, SquadId, WeaponId } from '../content/types';
import {
  PLAYER_Z,
  RUN_SPEED_BASE,
  generateLogisticsSegment,
  getCheckpointRoutes,
  getLaneCenterX,
  getLaneIndex,
} from './levelGen';
import { SeededRng } from './rng';
import type {
  BossState,
  EnemyEntity,
  GamePhase,
  GateEntity,
  HazardWarning,
  ProjectileEntity,
  PropEntity,
  RouteBranchId,
  RouteChoice,
  SimEvent,
  SimSnapshot,
  SquadFormationBreakdown,
  TurretEntity,
} from './types';

export interface SimInitOptions {
  domainId: DomainId;
  squadId: SquadId;
  seed?: number;
}

/**
 * OVERCONTROL 核心固定步长规则模拟器（纯 TypeScript，零 Three.js / DOM / WebAudio 依赖）。
 * 负责单手滑道、红门充能反转、6 大事件总线构筑协同、403 自适应盾卫、ROUTE-01 三阶段 Boss 与检查站流程。
 */
export class OvercontrolSim {
  readonly domainId: DomainId;
  readonly squadId: SquadId;

  private rng: SeededRng;
  private entitySeq = 1;

  private phase: GamePhase = 'playing';
  private segment: 1 | 2 | 3 = 1;
  private laneCount: 2 | 3 = 2;
  private roadHalfWidth = 3.6;
  private segmentLength = 680;
  private segmentProgressDist = 0;
  private scrollDistance = 0;
  private elapsed = 0;

  private playerX = 0;
  private targetX = 0;
  private playerTilt = 0;
  private currentLane = 0;
  private laneStayTimer = 0;

  private troopCount = 8;
  private prevMechs = 0;
  private frontShields = 0;
  private weaponId: WeaponId = 'rivet_rifle';
  private activeBlueprints: Record<string, number> = {};

  private tempSplitBonus = 0;
  private tempRpmBonus = 0;
  private crateCritDmgBonus = 0;

  private fireCooldown = 0;
  private laneBurstCooldown = 0;
  private laneEmpCooldown = 0;
  private dashBoostTimer = 0;
  private frenzyTimer = 0;
  private critBoostTimer = 0;
  private bossIntroTimer = 0;
  private shieldHintSent = false;
  private introReplySent = false;

  private comboCount = 0;
  private comboResetTimer = 0;
  private gatesFlipped = 0;
  private kills = 0;

  private gates: GateEntity[] = [];
  private enemies: EnemyEntity[] = [];
  private props: PropEntity[] = [];
  private projectiles: ProjectileEntity[] = [];
  private turrets: TurretEntity[] = [];
  private warnings: HazardWarning[] = [];
  private boss: BossState | null = null;

  private checkpointBlueprints: string[] = [];
  private checkpointRoutes: RouteChoice[] = [];
  private pendingEvents: SimEvent[] = [];

  constructor(options: SimInitOptions) {
    this.domainId = options.domainId;
    this.squadId = options.squadId;
    this.rng = new SeededRng(options.seed ?? Date.now());

    const squad = SQUAD_MAP[this.squadId];
    this.troopCount = squad.baseTroops;
    this.weaponId = squad.weaponId;

    this.loadSegment(1, null);
    this.pendingEvents.push({ type: 'voice', lineId: 'route01_intro' });
  }

  private nextId = (): number => this.entitySeq++;

  private stacks(bpId: string): number {
    return this.activeBlueprints[bpId] ?? 0;
  }

  private getSquad() {
    return SQUAD_MAP[this.squadId];
  }

  private loadSegment(segment: 1 | 2 | 3, branch: RouteBranchId | null): void {
    const data = generateLogisticsSegment(segment, branch, this.rng, this.nextId);
    this.segment = data.segment;
    this.laneCount = data.laneCount;
    this.roadHalfWidth = data.roadHalfWidth;
    this.segmentLength = data.length;
    this.segmentProgressDist = 0;
    this.gates = data.gates;
    this.enemies = data.enemies;
    this.props = data.props;
    this.projectiles = [];
    this.turrets = [];
    this.warnings = [];
    this.boss = null;
    this.phase = 'playing';
    this.frontShields = this.stacks('bp_front_shield');
    this.playerX = Math.max(-this.roadHalfWidth + 0.6, Math.min(this.roadHalfWidth - 0.6, this.playerX));
    this.targetX = this.playerX;
    this.currentLane = getLaneIndex(this.playerX, this.laneCount, this.roadHalfWidth);
    this.laneStayTimer = 0;
    this.prevMechs = this.computeFormation().mechs;
  }

  /**
   * 计算当前小队完整外观半宽（保证无论小兵或 1–3 台品字形机甲处于最左/最右，绝对不超出桥面护栏半毫米）。
   */
  getFormationHalfWidth(): number {
    const f = this.computeFormation();
    // 严格匹配 BattleScene 视觉外接半宽（含 0.74 比例机甲左右肩甲/六管加特林与 1px 描边），确保贴边留出清晰可见白护栏与路面空气缝隙
    const mechHalfW = f.mechs >= 2 ? 1.98 : f.mechs === 1 ? 1.08 : 0;
    const footCols = Math.min(4, Math.max(1, f.elites + f.soldiers));
    const footHalfW = ((footCols - 1) * 0.66) / 2 + 0.46;
    return Math.min(this.roadHalfWidth - 0.55, Math.max(0.9, mechHalfW, footHalfW));
  }

  private clampPlayerX(x: number): number {
    const limit = Math.max(0.4, this.roadHalfWidth - this.getFormationHalfWidth() - 0.28);
    return Math.max(-limit, Math.min(limit, x));
  }

  setTargetNormalizedX(norm: number): void {
    const clamped = Math.max(-1, Math.min(1, norm));
    const limit = Math.max(0.4, this.roadHalfWidth - this.getFormationHalfWidth() - 0.28);
    this.targetX = clamped * limit;
  }

  nudgeTargetX(deltaWorldX: number): void {
    this.targetX = this.clampPlayerX(this.targetX + deltaWorldX);
  }

  /**
   * 暴露给检查站 UI：同时确认所选蓝图与下一段路线。
   */
  resolveCheckpoint(blueprintId: string, routeId: RouteBranchId): void {
    if (this.phase !== 'checkpoint') return;
    if (blueprintId) {
      this.activeBlueprints[blueprintId] = (this.activeBlueprints[blueprintId] ?? 0) + 1;
      if (blueprintId === 'bp_mech_threshold') {
        this.checkSquadPromotion();
      }
    }
    const nextSeg: 2 | 3 = this.segment === 1 ? 2 : 3;
    this.loadSegment(nextSeg, routeId);
  }

  /**
   * 仅供 DebugLab 调试：直达 Boss 三阶段、切换路段、立即增兵或触发翻门演出。
   */
  debugJumpToBoss(phase: 1 | 2 | 3 = 1): void {
    this.loadSegment(3, 'armory_prep');
    this.troopCount = Math.max(this.troopCount, 24);
    this.weaponId = 'overload_gatling';
    this.startBossFight();
    if (this.boss) {
      if (phase === 2) {
        this.boss.hp = this.boss.maxHp * 0.58;
        this.enterBossPhase2();
      } else if (phase === 3) {
        this.boss.hp = this.boss.maxHp * 0.25;
        this.enterBossPhase3();
      }
    }
  }

  debugJumpToCheckpoint(): void {
    this.loadSegment(1, null);
    this.troopCount = Math.max(this.troopCount, 14);
    this.gates = [];
    this.enemies = [];
    this.props = [];
    this.enterCheckpoint(this.pendingEvents);
  }

  debugAddTroops(delta: number): void {
    this.troopCount = Math.max(1, Math.min(95, this.troopCount + delta));
    this.checkSquadPromotion();
  }

  debugGrantBlueprint(bpId: string): void {
    this.activeBlueprints[bpId] = (this.activeBlueprints[bpId] ?? 0) + 1;
    this.checkSquadPromotion();
  }

  debugSetWeapon(weaponId: WeaponId): void {
    this.weaponId = weaponId;
    this.pendingEvents.push({ type: 'crate_broken', x: this.playerX, z: PLAYER_Z - 2, weaponId });
  }

  computeFormation(): SquadFormationBreakdown {
    const squad = this.getSquad();
    // 下限放宽至 6 人，确保工程班（10→8→6）与快运队（11→9→7）两层「快速现场焊装」均有实质收益
    const mechUnit = Math.max(6, squad.mechThreshold - this.stacks('bp_mech_threshold') * 2);
    const total = Math.max(0, Math.floor(this.troopCount));
    // 未达晋升阈值（1–12 人）直接 1:1 真实增加地上步兵数，让每次过蓝门都有立竿见影的人数膨胀爽感
    if (total < mechUnit + 4) {
      const visibleFoot = Math.min(12, total);
      const elites = visibleFoot >= 10 ? 2 : visibleFoot >= 6 ? 1 : 0;
      const soldiers = Math.max(0, visibleFoot - elites);
      return {
        totalTroops: total,
        mechs: 0,
        elites,
        soldiers,
      };
    }

    // 达标后合体晋升最多 3 台蓝金手操重甲，后排步兵收敛为最多 8 名紧凑阵型（2 排×4 列），绝不挤出屏幕底边
    const mechs = Math.min(3, Math.floor((total - 4) / mechUnit));
    const remaining = Math.max(3, total - mechs * mechUnit);
    const visibleFoot = Math.min(8, remaining);
    const elites = Math.min(3, Math.floor(visibleFoot / 3));
    const soldiers = Math.max(0, visibleFoot - elites);
    return {
      totalTroops: total,
      mechs,
      elites,
      soldiers,
    };
  }

  step(rawDt: number): SimEvent[] {
    const dt = Math.min(0.05, Math.max(0, rawDt));
    const events: SimEvent[] = [];
    if (this.pendingEvents.length > 0) {
      events.push(...this.pendingEvents);
      this.pendingEvents = [];
    }

    if (this.phase === 'checkpoint' || this.phase === 'victory' || this.phase === 'defeat') {
      return events;
    }

    this.elapsed += dt;
    this.dashBoostTimer = Math.max(0, this.dashBoostTimer - dt);
    this.frenzyTimer = Math.max(0, this.frenzyTimer - dt);
    this.critBoostTimer = Math.max(0, this.critBoostTimer - dt);
    this.laneBurstCooldown = Math.max(0, this.laneBurstCooldown - dt);
    this.laneEmpCooldown = Math.max(0, this.laneEmpCooldown - dt);
    this.comboResetTimer = Math.max(0, this.comboResetTimer - dt);
    if (!this.introReplySent && this.elapsed >= 2.6 && this.phase === 'playing') {
      this.introReplySent = true;
      events.push({
        type: 'voice',
        lineId: this.squadId === 'couriers' ? 'courier_start' : 'eng_start',
      });
    }
    if (this.comboResetTimer <= 0) {
      this.comboCount = 0;
    }

    // 1. 玩家单手弹性滑道与跨道检测
    this.updatePlayerMovement(dt, events);

    // 2. Boss 登场短过场
    if (this.phase === 'boss_intro') {
      this.bossIntroTimer -= dt;
      if (this.bossIntroTimer <= 0) {
        this.phase = 'boss_fight';
      }
      return events;
    }

    // 3. 推进通道或 Boss 战逻辑
    const runSpeed =
      this.phase === 'boss_fight'
        ? 4.6
        : RUN_SPEED_BASE * (1 + (this.segment - 1) * 0.08 + (this.dashBoostTimer > 0 ? 0.14 : 0));

    this.scrollDistance += runSpeed * dt;
    if (this.phase === 'playing') {
      this.segmentProgressDist += runSpeed * dt;
    }

    // 4. 自动开火 + 迷你炮台协同
    this.updateFiring(dt, events);
    this.updateTurrets(dt, events);

    // 5. 更新子弹与碰撞
    this.updateProjectiles(dt, events);

    // 6. 更新门、物件、敌人、预警与 Boss
    this.updateGates(dt, runSpeed, events);
    this.updateProps(dt, runSpeed, events);
    this.updateEnemies(dt, runSpeed, events);
    this.updateWarnings(dt, events);

    if (this.phase === 'boss_fight') {
      this.updateBoss(dt, events);
    } else if (this.phase === 'playing' && this.segmentProgressDist >= this.segmentLength) {
      if (this.segment < 3) {
        this.enterCheckpoint(events);
      } else {
        this.startBossFight(events);
      }
    }

    // 7. 清理死亡与越界实体
    this.gates = this.gates.filter((g) => !g.consumed && g.z < 10);
    this.enemies = this.enemies.filter((e) => !e.dead && e.z < 10);
    this.props = this.props.filter((p) => !p.destroyed && p.z < 10);
    this.projectiles = this.projectiles.filter((p) => p.life > 0 && p.z > -115 && p.z < 14);
    this.turrets = this.turrets.filter((t) => t.life > 0);
    this.warnings = this.warnings.filter((w) => !w.resolved);

    // 8. 战败检测
    if (this.troopCount <= 0 && (this.phase === 'playing' || this.phase === 'boss_fight')) {
      this.troopCount = 0;
      this.phase = 'defeat';
      events.push({ type: 'voice', lineId: 'route01_player_defeat' });
      events.push({ type: 'defeat' });
    }

    return events;
  }

  private updatePlayerMovement(dt: number, events: SimEvent[]): void {
    const squad = this.getSquad();
    const speedFactor = squad.baseMoveSpeed * (this.dashBoostTimer > 0 ? 1.28 : 1.0);
    const diff = this.clampPlayerX(this.targetX) - this.playerX;
    const stepMove = diff * Math.min(1, dt * speedFactor);
    this.playerX = this.clampPlayerX(this.playerX + stepMove);

    const targetTilt = Math.max(-0.34, Math.min(0.34, -diff * 0.22));
    this.playerTilt += (targetTilt - this.playerTilt) * Math.min(1, dt * 14);

    const newLane = getLaneIndex(this.playerX, this.laneCount, this.roadHalfWidth);
    if (newLane !== this.currentLane) {
      const fromLane = this.currentLane;
      this.currentLane = newLane;
      this.laneStayTimer = 0;
      this.triggerOnLaneSwitch(fromLane, newLane, events);
    } else {
      this.laneStayTimer += dt;
    }
  }

  private triggerOnLaneSwitch(fromLane: number, toLane: number, events: SimEvent[]): void {
    const isCourier = this.squadId === 'couriers';
    const hasLaneBurst = this.stacks('bp_lane_burst') > 0;
    const hasLaneEmp = this.stacks('bp_lane_emp') > 0;
    const hasLaneCrit = this.stacks('bp_lane_crit') > 0;

    if (hasLaneCrit) {
      this.critBoostTimer = 2.5;
    }

    let firedBurst = false;
    if ((isCourier || hasLaneBurst) && this.laneBurstCooldown <= 0) {
      this.laneBurstCooldown = isCourier ? 0.48 : 0.68;
      if (isCourier) {
        this.dashBoostTimer = 1.2;
      }
      firedBurst = true;
      const count = 5 + this.stacks('bp_lane_burst') * 2;
      const dmg = this.getEffectiveUnitDamage() * 1.45;
      for (let i = 0; i < count; i += 1) {
        const angle = ((i / Math.max(1, count - 1)) - 0.5) * 0.44;
        this.projectiles.push({
          id: this.nextId(),
          x: this.playerX,
          y: 0.9,
          z: PLAYER_Z - 0.8,
          vx: Math.sin(angle) * 28,
          vz: -Math.cos(angle) * 48,
          damage: dmg,
          pierceLeft: 2 + this.stacks('bp_pierce_rounds'),
          color: '#6be3ff',
          isCrit: true,
          isTurret: false,
          isMissile: false,
          isWave: false,
          radius: 0.24,
          life: 1.5,
        });
      }
      events.push({ type: 'fire', x: this.playerX, weaponId: this.weaponId, isBurst: true });
    }

    if (hasLaneEmp && this.laneEmpCooldown <= 0) {
      this.laneEmpCooldown = 0.95;
      const empDmg = this.getEffectiveUnitDamage() * (1.8 + this.stacks('bp_lane_emp') * 0.9);
      this.projectiles.push({
        id: this.nextId(),
        x: this.playerX,
        y: 0.45,
        z: PLAYER_Z - 1.1,
        vx: 0,
        vz: -32,
        damage: empDmg,
        pierceLeft: 99,
        color: '#3cc9e8',
        isCrit: false,
        isTurret: false,
        isMissile: false,
        isWave: true,
        radius: this.roadHalfWidth * 0.72,
        life: 1.2,
      });
      events.push({ type: 'shockwave', x: this.playerX, z: PLAYER_Z - 1.2, color: '#3cc9e8', radius: 2.6 });
    }

    events.push({ type: 'lane_switched', x: this.playerX, fromLane, toLane, burst: firedBurst });
  }

  private getEffectiveUnitDamage(): number {
    const weapon = WEAPONS[this.weaponId];
    const formation = this.computeFormation();
    // 随兵力平滑放大单发弹幕输出，同时防止后期无限爆炸破坏 Boss 节奏
    const scale = 1 + Math.min(35, formation.totalTroops) * 0.095 + formation.mechs * 0.48;
    return weapon.damage * scale;
  }

  private getEffectiveFireInterval(): number {
    const weapon = WEAPONS[this.weaponId];
    const frenzyStacks = Math.max(1, this.stacks('bp_loss_frenzy'));
    const rpmMult =
      1 +
      this.stacks('bp_overclock_rpm') * 0.25 +
      this.tempRpmBonus +
      (this.frenzyTimer > 0 ? 0.35 + frenzyStacks * 0.25 : 0) +
      (this.dashBoostTimer > 0 ? 0.25 : 0);
    return Math.max(0.065, weapon.fireInterval / rpmMult);
  }

  private getCritChance(): number {
    return Math.min(0.85, 0.08 + (this.critBoostTimer > 0 ? 0.35 * Math.max(1, this.stacks('bp_lane_crit')) : 0));
  }

  private updateFiring(dt: number, events: SimEvent[]): void {
    this.fireCooldown -= dt;
    if (this.fireCooldown > 0) return;

    this.fireCooldown = this.getEffectiveFireInterval();
    const weapon = WEAPONS[this.weaponId];
    const formation = this.computeFormation();
    const pellets = weapon.pellets + this.stacks('bp_split_shot') + this.tempSplitBonus + (formation.mechs > 0 ? 1 : 0);
    const dmgPerPellet = (this.getEffectiveUnitDamage() / Math.max(1, weapon.pellets)) * (pellets > weapon.pellets ? 0.88 : 1);
    const pierce = weapon.pierce + this.stacks('bp_pierce_rounds') + (formation.mechs > 0 ? 1 : 0);

    // 处于双道中缝时自动略微铺宽火力，单道内自动聚束集火
    const laneCenter = getLaneCenterX(this.currentLane, this.laneCount, this.roadHalfWidth);
    const edgeOffset = Math.abs(this.playerX - laneCenter);
    const spreadMult = edgeOffset > 0.7 ? 1.35 : 0.72;

    for (let i = 0; i < pellets; i += 1) {
      const ratio = pellets === 1 ? 0 : i / (pellets - 1) - 0.5;
      const lateralOffset = ratio * Math.min(1.5, 0.55 + formation.totalTroops * 0.025) * spreadMult;
      const angle = ratio * weapon.spread * spreadMult;
      const isCrit = this.rng.next() < this.getCritChance();
      const critMult = isCrit ? 1.65 + this.crateCritDmgBonus : 1;

      this.projectiles.push({
        id: this.nextId(),
        x: this.playerX + lateralOffset,
        y: 0.9,
        z: PLAYER_Z - 0.9,
        vx: Math.sin(angle) * weapon.projectileSpeed * 0.55,
        vz: -Math.cos(angle) * weapon.projectileSpeed,
        damage: dmgPerPellet * critMult,
        pierceLeft: pierce,
        color: isCrit ? '#fff099' : weapon.color,
        isCrit,
        isTurret: false,
        isMissile: Boolean(weapon.homing),
        isWave: false,
        radius: weapon.homing ? 0.28 : 0.2,
        life: 1.9,
      });
    }

    events.push({ type: 'fire', x: this.playerX, weaponId: this.weaponId });
  }

  private deployTurret(x: number, events: SimEvent[]): void {
    // 将支援炮台焊接到翻门同侧的桥栏边轨前段（错开小队本体，杜绝与前排角色叠穿！）
    const side = x >= 0 ? 1 : -1;
    const railX = side * (this.roadHalfWidth - 0.56);
    const sameSideCount = this.turrets.filter((t) => Math.sign(t.x) === side).length;
    const zPos = PLAYER_Z - 3.6 - (sameSideCount % 3) * 1.9;
    this.turrets.push({
      id: this.nextId(),
      x: railX,
      z: zPos,
      life: 8.5,
      maxLife: 8.5,
      fireCooldown: 0.15,
    });
    if (this.turrets.length > 5) {
      this.turrets.shift();
    }
    events.push({ type: 'turret_deployed', x: railX, z: zPos });
  }

  private updateTurrets(dt: number, events: SimEvent[]): void {
    const pierceBonus = this.stacks('bp_turret_pierce');
    const dmgMult = 1 + pierceBonus * 0.4;
    for (const turret of this.turrets) {
      turret.life -= dt;
      turret.fireCooldown -= dt;
      if (turret.fireCooldown > 0) continue;
      turret.fireCooldown = 0.26;
      this.projectiles.push({
        id: this.nextId(),
        x: turret.x,
        y: 0.85,
        z: turret.z - 0.5,
        vx: 0,
        vz: -46,
        damage: 14 * dmgMult,
        pierceLeft: 1 + pierceBonus,
        color: '#f2b94b',
        isCrit: false,
        isTurret: true,
        isMissile: false,
        isWave: false,
        radius: 0.18,
        life: 1.8,
      });
      events.push({ type: 'fire', x: turret.x, weaponId: 'rivet_rifle' });
    }
  }

  private fireHomingVolley(count: number, events: SimEvent[]): void {
    const dmg = this.getEffectiveUnitDamage() * 1.35;
    for (let i = 0; i < count; i += 1) {
      const spreadX = ((i / Math.max(1, count - 1)) - 0.5) * 2.2;
      this.projectiles.push({
        id: this.nextId(),
        x: this.playerX + spreadX * 0.45,
        y: 1.15,
        z: PLAYER_Z - 0.6,
        vx: spreadX * 4.5,
        vz: -32,
        damage: dmg,
        pierceLeft: 1,
        color: '#6fffe9',
        isCrit: true,
        isTurret: false,
        isMissile: true,
        isWave: false,
        radius: 0.3,
        life: 2.4,
      });
    }
    events.push({ type: 'fire', x: this.playerX, weaponId: 'micro_missiles', isBurst: true });
  }

  private updateProjectiles(dt: number, events: SimEvent[]): void {
    const squad = this.getSquad();
    const gateChargeMult = 1 + squad.gateChargeBonus + this.stacks('bp_fast_override') * 0.65;
    const crateMult = 1 + squad.crateDamageBonus;

    for (const p of this.projectiles) {
      if (p.life <= 0) continue;
      p.life -= dt;

      // 追踪导弹自动朝最近敌军或 Boss 修正横向速度
      if (p.isMissile) {
        let targetX: number | null = null;
        let bestDist = 999;
        for (const e of this.enemies) {
          if (e.dead || e.z > p.z) continue;
          const d = Math.hypot(e.x - p.x, e.z - p.z);
          if (d < bestDist) {
            bestDist = d;
            targetX = e.x;
          }
        }
        if (targetX === null && this.boss && this.boss.active) {
          targetX = this.boss.x;
        }
        if (targetX !== null) {
          const desiredVx = Math.max(-16, Math.min(16, (targetX - p.x) * 6.5));
          p.vx += (desiredVx - p.vx) * Math.min(1, dt * 10);
        }
      }

      p.x += p.vx * dt;
      p.z += p.vz * dt;

      // A. 检测射击门板充能反转
      if (!p.isWave) {
        for (const g of this.gates) {
          if (g.consumed || g.kind !== 'troop_add') continue;
          if (Math.abs(p.z - g.z) < 1.1 && Math.abs(p.x - g.x) <= g.width * 0.5) {
            g.hitFlash = 0.12;
            const prevVal = g.value;
            g.chargeAccum += p.damage * gateChargeMult;
            const maxGateVal = this.segment === 1 ? 8 : this.segment === 2 ? 10 : 12;
            while (g.chargeAccum >= g.chargeStepHp) {
              g.chargeAccum -= g.chargeStepHp;
              if (g.value < maxGateVal) {
                g.value += 1;
                if (g.value === 0) g.value = 1;
              }
            }
            const riskStacks = this.stacks('bp_double_risk');
            const effectiveDisplay =
              g.value > 0 && (g.flippedFromRed || prevVal < 0) && riskStacks > 0
                ? Math.ceil(g.value * (1 + 0.5 * riskStacks))
                : g.value;
            g.label = effectiveDisplay >= 0 ? `+${effectiveDisplay}` : `${effectiveDisplay}`;

            if (prevVal < 0 && g.value > 0) {
              g.flippedFromRed = true;
              g.subLabel = riskStacks > 0 ? '高危翻倍' : '已覆写';
              this.onGateFlipped(g, events);
            } else if (g.flippedFromRed && !g.isOverclocked && g.value >= maxGateVal) {
              g.isOverclocked = true;
              g.subLabel = '超频金门';
              events.push({ type: 'gate_flipped', x: g.x, z: g.z, newValue: effectiveDisplay, overclocked: true });
            } else {
              events.push({ type: 'gate_hit', x: g.x, z: g.z, value: effectiveDisplay, isRed: g.value < 0 });
            }

            p.life = 0;
            break;
          }
        }
        if (p.life <= 0) continue;
      }

      // B. 检测击中军火箱、燃料桶以及不可破坏防暴路障（实弹遇路障真实拦截弹反，杜绝子弹穿墙！）
      for (const prop of this.props) {
        if (prop.destroyed) continue;
        if (
          Math.abs(p.z - prop.z) <= prop.depth * 0.5 + p.radius &&
          Math.abs(p.x - prop.x) <= prop.width * 0.5 + p.radius
        ) {
          if (prop.kind === 'container') {
            if (!p.isWave) {
              prop.hitFlash = 0.08;
              events.push({ type: 'prop_blocked', x: p.x, z: prop.z + prop.depth * 0.5 });
              p.life = 0;
              break;
            }
            continue;
          }
          prop.hp -= p.damage * crateMult;
          prop.hitFlash = 0.12;
          if (prop.hp <= 0) {
            this.destroyProp(prop, events);
          }
          if (!p.isWave) {
            p.pierceLeft -= 1;
            if (p.pierceLeft <= 0) {
              p.life = 0;
              break;
            }
          }
        }
      }
      if (p.life <= 0) continue;

      // C. 检测击中敌军与 Boss 散热节点
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dx = p.x - e.x;
        const dz = p.z - e.z;
        const hitDist = e.radius + p.radius;
        if (dx * dx + dz * dz <= hitDist * hitDist) {
          let dmg = p.damage;
          let shielded = false;
          // 403 盾卫如果锁盾且与子弹来自同一车道，大幅减伤，逼迫玩家骗盾切道
          if (e.kind === 'shieldbot' && e.shieldLocked && !p.isWave) {
            const projLane = getLaneIndex(p.x, this.laneCount, this.roadHalfWidth);
            if (projLane === e.shieldLane) {
              dmg *= 0.25;
              shielded = true;
            }
          }
          this.damageEnemy(e, dmg, p.isCrit, shielded, p.isWave, events);
          if (!p.isWave) {
            p.pierceLeft -= 1;
            if (p.pierceLeft <= 0) {
              p.life = 0;
              break;
            }
          }
        }
      }
      if (p.life <= 0) continue;

      // D. 检测击中 Boss 本体（阶段切换保护 + P2 双电容未破前主壳 82% 减伤）
      if (this.boss && this.boss.active && this.phase === 'boss_fight') {
        const b = this.boss;
        if (Math.abs(p.z - b.z) < 2.2 && Math.abs(p.x - b.x) < this.roadHalfWidth * 0.92) {
          let dmg = p.damage;
          let shielded = false;
          if (b.phaseInvulnTimer > 0) {
            dmg *= 0.08;
            shielded = true;
          } else if (b.shieldActive) {
            const projLane = getLaneIndex(p.x, this.laneCount, this.roadHalfWidth);
            if (projLane === b.shieldLane) {
              dmg *= 0.12;
              shielded = true;
            } else {
              dmg *= 0.24;
              shielded = true;
            }
          } else if (b.phase === 3 || b.stunTimer > 0) {
            dmg *= 1.25;
          }
          b.hp = Math.max(0, b.hp - dmg);
          b.hitFlash = 0.08;
          events.push({ type: 'hit_enemy', x: p.x, z: b.z + 1.4, damage: dmg, crit: p.isCrit, shielded });
          if (!p.isWave) {
            p.life = 0;
          }
        }
      }
    }
  }

  private damageEnemy(
    e: EnemyEntity,
    damage: number,
    isCrit: boolean,
    shielded: boolean,
    applyStun: boolean,
    events: SimEvent[],
  ): void {
    e.hp -= damage;
    e.hitFlash = 0.1;
    if (applyStun) {
      e.stunTimer = Math.max(e.stunTimer, 0.75);
    }
    events.push({ type: 'hit_enemy', x: e.x, z: e.z, damage, crit: isCrit, shielded });

    const killedNow = e.hp <= 0 && !e.dead;
    // 电弧跳跃线圈：暴击命中（即使未击杀）或击杀精英/盾卫均触发真实链式电弧并广播渲染事件！
    const arcStacks = this.stacks('bp_chain_arc');
    if (arcStacks > 0 && (isCrit || (killedNow && (e.kind === 'heavy_mech' || e.kind === 'shieldbot')))) {
      let jumped = 0;
      for (const other of this.enemies) {
        if (other.dead || other.id === e.id) continue;
        if (Math.hypot(other.x - e.x, other.z - e.z) < 4.6) {
          other.hp -= damage * (0.65 + arcStacks * 0.3);
          other.hitFlash = 0.12;
          other.stunTimer = Math.max(other.stunTimer, 0.35);
          events.push({ type: 'chain_arc', x1: e.x, z1: e.z, x2: other.x, z2: other.z, source: 'weapon_chain' });
          if (other.hp <= 0) {
            other.dead = true;
            this.kills += 1;
            events.push({ type: 'kill_enemy', x: other.x, z: other.z, kind: other.kind });
          }
          jumped += 1;
          if (jumped >= 2) break;
        }
      }
    }

    if (killedNow) {
      e.dead = true;
      this.kills += 1;
      this.comboCount += 1;
      this.comboResetTimer = 2.6;
      events.push({ type: 'kill_enemy', x: e.x, z: e.z, kind: e.kind });

      // Boss 二阶段散热电容被击毁检测
      if (e.kind === 'capacitor' && this.boss && this.boss.active) {
        const aliveCaps = this.enemies.filter((c) => !c.dead && c.kind === 'capacitor');
        if (aliveCaps.length === 0 && this.boss.shieldActive) {
          this.boss.shieldActive = false;
          this.boss.stunTimer = 3.2;
          this.boss.hp = Math.max(0, this.boss.hp - this.boss.maxHp * 0.1);
          events.push({ type: 'boss_shield_broken', x: this.boss.x, z: this.boss.z });
          events.push({ type: 'shockwave', x: this.boss.x, z: this.boss.z, color: '#f2b94b', radius: 5.5 });
        }
      }
    }
  }

  private onGateFlipped(g: GateEntity, events: SimEvent[]): void {
    this.gatesFlipped += 1;
    events.push({ type: 'gate_flipped', x: g.x, z: g.z, newValue: g.value, overclocked: false });

    if (this.gatesFlipped === 1) {
      events.push({ type: 'voice', lineId: 'route01_gate_flipped' });
    }

    // 离线工程班被动 + 蓝图：翻红门焊出支援炮台
    const turretCount = (this.squadId === 'engineers' ? 1 : 0) + this.stacks('bp_flip_turret');
    for (let i = 0; i < turretCount; i += 1) {
      this.deployTurret(g.x + (i === 0 ? 0 : (i % 2 === 0 ? 1 : -1) * 0.9), events);
    }

    // 过载反制弹仓：翻红门齐射追踪导弹
    const missileStacks = this.stacks('bp_flip_missiles');
    if (missileStacks > 0) {
      this.fireHomingVolley(4 * missileStacks, events);
    }
  }

  private destroyProp(prop: PropEntity, events: SimEvent[]): void {
    prop.destroyed = true;
    const novaStacks = this.stacks('bp_crate_nova');
    if (novaStacks > 0) {
      this.crateCritDmgBonus += 0.15 * novaStacks;
    }

    if (prop.kind === 'weapon_crate') {
      if (prop.rewardWeaponId) {
        this.weaponId = prop.rewardWeaponId;
      }
      events.push({ type: 'crate_broken', x: prop.x, z: prop.z, weaponId: prop.rewardWeaponId });
      events.push({ type: 'voice', lineId: 'squad_crate_weapon' });
      if (novaStacks > 0) {
        this.explodeAt(prop.x, prop.z, 3.8 * (1 + novaStacks * 0.45), 95 * novaStacks, events);
      }
    } else if (prop.kind === 'fuel_barrel') {
      const radius = 4.2 * (1 + novaStacks * 0.45);
      this.explodeAt(prop.x, prop.z, radius, 130 + this.segment * 50, events);
    }
  }

  private explodeAt(x: number, z: number, radius: number, damage: number, events: SimEvent[]): void {
    events.push({ type: 'barrel_exploded', x, z, radius });
    events.push({ type: 'shockwave', x, z, color: '#ff8a47', radius });
    for (const e of this.enemies) {
      if (e.dead) continue;
      if (Math.hypot(e.x - x, e.z - z) <= radius) {
        this.damageEnemy(e, damage, true, false, true, events);
      }
    }
  }

  private updateGates(dt: number, runSpeed: number, events: SimEvent[]): void {
    for (const g of this.gates) {
      if (g.consumed) continue;
      g.z += runSpeed * dt;
      g.hitFlash = Math.max(0, g.hitFlash - dt);

      if (g.z >= PLAYER_Z - 0.5 && g.z <= PLAYER_Z + 1.2) {
        if (Math.abs(this.playerX - g.x) <= g.width * 0.54) {
          // 同一对门只能触发一个，防止骑线白嫖两个门
          for (const sibling of this.gates) {
            if (sibling.pairId === g.pairId) {
              sibling.consumed = true;
            }
          }
          this.applyGateEffect(g, events);
        }
      }
    }
  }

  private applyGateEffect(g: GateEntity, events: SimEvent[]): void {
    let positive = true;
    if (g.kind === 'troop_add') {
      if (g.value >= 0) {
        const riskStacks = this.stacks('bp_double_risk');
        const bonusVal =
          g.flippedFromRed && riskStacks > 0 ? Math.ceil(g.value * (1 + 0.5 * riskStacks)) : g.value;
        this.troopCount = Math.min(95, this.troopCount + bonusVal);
      } else {
        positive = false;
        this.applySquadDamage(Math.abs(g.value), events);
      }
    } else if (g.kind === 'troop_mul') {
      this.troopCount = Math.min(95, Math.max(1, Math.round(this.troopCount * g.value)));
    } else if (g.kind === 'protocol_buff') {
      if (g.protocolId === 'split_temp') {
        this.tempSplitBonus = Math.min(2, this.tempSplitBonus + 1);
      } else {
        this.tempRpmBonus = Math.min(0.6, this.tempRpmBonus + 0.2);
      }
    } else if (g.kind === 'overclock_contract') {
      this.troopCount = Math.min(95, this.troopCount + 6);
      this.tempRpmBonus = Math.min(0.6, this.tempRpmBonus + 0.15);
    }

    events.push({ type: 'gate_entered', x: g.x, z: g.z, positive, label: g.label });

    if (positive) {
      this.checkSquadPromotion(events);
      // 蓝门触发：电容续航模块
      const extendStacks = this.stacks('bp_blue_extend');
      if (extendStacks > 0) {
        for (const turret of this.turrets) {
          turret.life = Math.min(turret.maxLife + 4, turret.life + 4 * extendStacks);
          turret.fireCooldown = 0;
        }
      }
    }
  }

  private checkSquadPromotion(events?: SimEvent[]): void {
    const formation = this.computeFormation();
    if (formation.mechs > this.prevMechs) {
      const targetEvents = events ?? this.pendingEvents;
      targetEvents.push({ type: 'squad_promoted', x: this.playerX, z: PLAYER_Z, mechs: formation.mechs });
      if (this.prevMechs === 0) {
        targetEvents.push({ type: 'voice', lineId: 'squad_mech_online' });
      }
      const shockStacks = this.stacks('bp_mech_shockwave');
      if (shockStacks > 0) {
        this.explodeAt(this.playerX, PLAYER_Z - 6, 8.5, 160 * shockStacks, targetEvents);
      }
    }
    this.prevMechs = formation.mechs;
  }

  private applySquadDamage(amount: number, events: SimEvent[]): void {
    if (this.frontShields > 0) {
      this.frontShields -= 1;
      // 兑现「手焊复合防撞杠」：护盾破碎时真实震退并眩晕前方近距敌兵
      for (const e of this.enemies) {
        if (e.dead || e.kind === 'capacitor') continue;
        if (e.z >= PLAYER_Z - 9.5 && e.z <= PLAYER_Z + 2.5) {
          e.z -= 5.2;
          e.stunTimer = Math.max(e.stunTimer, 0.85);
          e.hitFlash = 0.14;
        }
      }
      events.push({ type: 'squad_damaged', x: this.playerX, z: PLAYER_Z, lost: 0, shielded: true });
      events.push({ type: 'shockwave', x: this.playerX, z: PLAYER_Z, color: '#3cc9e8', radius: 5.2 });
      return;
    }

    const formation = this.computeFormation();
    // 蓝金重装机甲提供一定减损保护
    const actualLoss = Math.max(1, formation.mechs > 0 ? Math.ceil(amount * 0.7) : amount);
    this.troopCount = Math.max(0, this.troopCount - actualLoss);
    this.prevMechs = this.computeFormation().mechs;

    const frenzyStacks = this.stacks('bp_loss_frenzy');
    if (frenzyStacks > 0) {
      this.frenzyTimer = Math.max(this.frenzyTimer, 2.4 + frenzyStacks * 1.2);
    }

    events.push({ type: 'squad_damaged', x: this.playerX, z: PLAYER_Z, lost: actualLoss, shielded: false });
  }

  private updateProps(dt: number, runSpeed: number, events: SimEvent[]): void {
    for (const prop of this.props) {
      if (prop.destroyed) continue;
      prop.z += runSpeed * dt;
      prop.hitFlash = Math.max(0, prop.hitFlash - dt);

      if (Math.abs(prop.z - PLAYER_Z) <= prop.depth * 0.5 + 0.55 && Math.abs(prop.x - this.playerX) <= prop.width * 0.5 + 0.55) {
        if (prop.kind === 'container') {
          prop.destroyed = true;
          this.applySquadDamage(4, events);
        } else {
          this.destroyProp(prop, events);
        }
      }
    }
  }

  private updateEnemies(dt: number, runSpeed: number, events: SimEvent[]): void {
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.stunTimer = Math.max(0, e.stunTimer - dt);

      if (e.kind === 'capacitor') {
        // Boss 散热电容跟随 Boss 定位，不向前冲锋
        continue;
      }

      const moveSpeed = e.stunTimer > 0 ? runSpeed * 0.35 : runSpeed + e.speed;
      e.z += moveSpeed * dt;

      // 403 自适应盾卫：当玩家在同一车道停留超过 0.75s，自动把盾锁定到该车道逼迫骗盾切道
      if (e.kind === 'shieldbot' && e.z > -48 && e.z < -5) {
        e.shieldTrackTimer += dt;
        if (!e.shieldLocked && this.laneStayTimer >= 0.75) {
          e.shieldLocked = true;
          e.shieldLane = this.currentLane;
          if (!this.shieldHintSent) {
            this.shieldHintSent = true;
            events.push({ type: 'voice', lineId: 'route01_shield_hint' });
          }
        }
      }

      if (Math.abs(e.z - PLAYER_Z) <= e.radius + 0.65 && Math.abs(e.x - this.playerX) <= e.radius + 0.9) {
        e.dead = true;
        this.applySquadDamage(e.troopDamage, events);
      }
    }
  }

  private enterCheckpoint(events: SimEvent[]): void {
    this.phase = 'checkpoint';
    this.projectiles = [];
    this.warnings = [];

    const available = BLUEPRINTS.filter((bp) => this.stacks(bp.id) < bp.maxStacks);
    const shuffled = this.rng.shuffle(available);
    this.checkpointBlueprints = shuffled.slice(0, 3).map((b) => b.id);
    this.checkpointRoutes = getCheckpointRoutes(this.segment === 1 ? 2 : 3);
    events.push({ type: 'segment_clear', segment: this.segment });
  }

  private startBossFight(events?: SimEvent[]): void {
    const targetEvents = events ?? this.pendingEvents;
    this.phase = 'boss_intro';
    this.bossIntroTimer = 1.4;
    this.gates = [];
    this.enemies = [];
    this.props = [];
    this.warnings = [];

    const maxHp = 15500;
    this.boss = {
      active: true,
      code: 'ROUTE-01',
      name: '调度主脑 · 龙门重甲',
      x: 0,
      z: -24,
      hp: maxHp,
      maxHp,
      phase: 1,
      shieldActive: false,
      shieldLane: 1,
      shieldTrackTimer: 0,
      capacitorIds: [],
      attackTimer: 1.8,
      gateSpawnTimer: 4.5,
      stunTimer: 0,
      phaseInvulnTimer: 0,
      hitFlash: 0,
      overheatRatio: 0,
    };

    targetEvents.push({ type: 'boss_phase', phase: 1 });
    targetEvents.push({ type: 'voice', lineId: 'route01_boss_entry' });
  }

  private enterBossPhase2(events?: SimEvent[]): void {
    if (!this.boss) return;
    const targetEvents = events ?? this.pendingEvents;
    this.boss.phase = 2;
    this.boss.shieldActive = true;
    this.boss.shieldLane = this.currentLane;
    this.boss.shieldTrackTimer = 0;
    this.boss.phaseInvulnTimer = 1.1;

    // 在 Boss 左右翼部署 2 座可破坏散热电容节点（逻辑坐标与渲染坐标严格 1:1 零偏移！）
    const leftId = this.nextId();
    const rightId = this.nextId();
    this.boss.capacitorIds = [leftId, rightId];
    const capHp = 950;
    this.enemies.push(
      {
        id: leftId,
        kind: 'capacitor',
        x: getLaneCenterX(0, this.laneCount, this.roadHalfWidth),
        z: this.boss.z + 4.2,
        radius: 1.0,
        hp: capHp,
        maxHp: capHp,
        speed: 0,
        troopDamage: 0,
        shieldLane: -1,
        shieldTrackTimer: 0,
        shieldLocked: false,
        hitFlash: 0,
        stunTimer: 0,
        dead: false,
      },
      {
        id: rightId,
        kind: 'capacitor',
        x: getLaneCenterX(2, this.laneCount, this.roadHalfWidth),
        z: this.boss.z + 4.2,
        radius: 1.0,
        hp: capHp,
        maxHp: capHp,
        speed: 0,
        troopDamage: 0,
        shieldLane: -1,
        shieldTrackTimer: 0,
        shieldLocked: false,
        hitFlash: 0,
        stunTimer: 0,
        dead: false,
      },
    );

    targetEvents.push({ type: 'boss_phase', phase: 2 });
    targetEvents.push({ type: 'voice', lineId: 'route01_boss_phase2' });
  }

  private enterBossPhase3(events?: SimEvent[]): void {
    if (!this.boss) return;
    const targetEvents = events ?? this.pendingEvents;
    this.boss.phase = 3;
    this.boss.shieldActive = false;
    this.boss.overheatRatio = 1;
    this.boss.phaseInvulnTimer = 1.2;
    // 进入三阶段后 0.8s 立刻拉响首次双道红激光预警，确保三阶段机制完整呈现！
    this.boss.attackTimer = 0.8;
    // 清理残余电容
    for (const e of this.enemies) {
      if (e.kind === 'capacitor') e.dead = true;
    }
    targetEvents.push({ type: 'boss_phase', phase: 3 });
    targetEvents.push({ type: 'voice', lineId: 'route01_boss_phase3' });
  }

  private updateBoss(dt: number, events: SimEvent[]): void {
    const b = this.boss;
    if (!b || !b.active) return;

    b.hitFlash = Math.max(0, b.hitFlash - dt);
    b.stunTimer = Math.max(0, b.stunTimer - dt);
    b.phaseInvulnTimer = Math.max(0, b.phaseInvulnTimer - dt);

    const hpRatio = b.hp / b.maxHp;
    if (b.phase === 1 && hpRatio <= 0.65) {
      this.enterBossPhase2(events);
    } else if (b.phase === 2 && hpRatio <= 0.3) {
      this.enterBossPhase3(events);
    }

    if (b.hp <= 0) {
      b.active = false;
      this.phase = 'victory';
      events.push({ type: 'shockwave', x: b.x, z: b.z, color: '#f2b94b', radius: 9 });
      events.push({ type: 'voice', lineId: 'route01_boss_defeat' });
      events.push({ type: 'voice', lineId: 'squad_victory' });
      events.push({ type: 'victory' });
      return;
    }

    if (b.stunTimer > 0) return;

    // 二阶段动态偏转盾缓慢追踪玩家所在车道（保留骗盾切道窗口）
    if (b.shieldActive) {
      b.shieldTrackTimer += dt;
      if (b.shieldTrackTimer >= 1.5) {
        b.shieldTrackTimer = 0;
        b.shieldLane = this.currentLane;
      }
    }

    // 周期投射预警线：一阶段降落集装箱 + 放无人机；三阶段交替双道激光扫射
    b.attackTimer -= dt;
    if (b.attackTimer <= 0) {
      const laneW = (this.roadHalfWidth * 2) / this.laneCount;
      if (b.phase === 3) {
        b.attackTimer = 2.6;
        const safeLane = this.rng.int(0, this.laneCount - 1);
        for (let l = 0; l < this.laneCount; l += 1) {
          if (l === safeLane) continue;
          this.warnings.push({
            id: this.nextId(),
            lane: l,
            x: getLaneCenterX(l, this.laneCount, this.roadHalfWidth),
            width: laneW * 0.85,
            zStart: b.z + 2,
            zEnd: PLAYER_Z + 1.5,
            timer: 1.25,
            duration: 1.25,
            kind: 'laser_sweep',
            resolved: false,
          });
        }
      } else {
        b.attackTimer = b.phase === 1 ? 3.2 : 3.6;
        const targetLane = this.currentLane;
        this.warnings.push({
          id: this.nextId(),
          lane: targetLane,
          x: getLaneCenterX(targetLane, this.laneCount, this.roadHalfWidth),
          width: laneW * 0.8,
          zStart: b.z + 3,
          zEnd: PLAYER_Z + 1,
          timer: 1.2,
          duration: 1.2,
          kind: 'container_drop',
          resolved: false,
        });
      }
    }

    // Boss 战周期投放可翻蓝应急门，延续选门核心乐趣
    b.gateSpawnTimer -= dt;
    if (b.gateSpawnTimer <= 0) {
      b.gateSpawnTimer = 6.2;
      const redLane = this.rng.int(0, this.laneCount - 1);
      const laneW = (this.roadHalfWidth * 2) / this.laneCount;
      this.gates.push({
        id: this.nextId(),
        pairId: this.nextId(),
        lane: redLane,
        laneCount: this.laneCount,
        x: getLaneCenterX(redLane, this.laneCount, this.roadHalfWidth),
        width: laneW * 0.88,
        z: b.z + 4,
        kind: 'troop_add',
        value: -4,
        initialValue: -4,
        chargeAccum: 0,
        chargeStepHp: 24,
        isOverclocked: false,
        flippedFromRed: false,
        label: '-4',
        subLabel: '应急覆写',
        consumed: false,
        hitFlash: 0,
      });
    }
  }

  private updateWarnings(dt: number, events: SimEvent[]): void {
    for (const w of this.warnings) {
      if (w.resolved) continue;
      w.timer -= dt;
      if (w.timer > 0) continue;

      w.resolved = true;
      if (w.kind === 'container_drop') {
        const laneW = (this.roadHalfWidth * 2) / this.laneCount;
        this.props.push({
          id: this.nextId(),
          kind: 'container',
          lane: w.lane,
          x: w.x,
          z: -19,
          width: laneW * 0.72,
          depth: 2.3,
          hp: 99999,
          maxHp: 99999,
          hitFlash: 0,
          destroyed: false,
        });
        // 同时放出 2 台巡检无人机
        for (let i = 0; i < 2; i += 1) {
          this.enemies.push({
            id: this.nextId(),
            kind: 'drone',
            x: w.x + (i === 0 ? -0.45 : 0.45),
            z: -16 - i * 1.1,
            radius: 0.42,
            hp: 46,
            maxHp: 46,
            speed: 3.0,
            troopDamage: 1,
            shieldLane: -1,
            shieldTrackTimer: 0,
            shieldLocked: false,
            hitFlash: 0,
            stunTimer: 0,
            dead: false,
          });
        }
      } else if (w.kind === 'laser_sweep') {
        events.push({ type: 'shockwave', x: w.x, z: PLAYER_Z, color: '#ef4747', radius: 2.0 });
        if (this.currentLane === w.lane) {
          this.applySquadDamage(3, events);
        }
      }
    }
  }

  getSnapshot(): SimSnapshot {
    const formation = this.computeFormation();
    const intensity =
      this.phase === 'boss_fight'
        ? this.boss && this.boss.phase >= 2
          ? 1.0
          : 0.85
        : Math.min(0.8, 0.25 + this.comboCount * 0.04 + (this.frenzyTimer > 0 ? 0.3 : 0));

    return {
      domainId: this.domainId,
      squadId: this.squadId,
      phase: this.phase,
      segment: this.segment,
      segmentProgress: Math.min(1, this.segmentProgressDist / Math.max(1, this.segmentLength)),
      laneCount: this.laneCount,
      roadHalfWidth: this.roadHalfWidth,
      scrollDistance: this.scrollDistance,
      elapsed: this.elapsed,
      playerX: this.playerX,
      targetX: this.targetX,
      playerTilt: this.playerTilt,
      currentLane: this.currentLane,
      troopCount: this.troopCount,
      formation,
      frontShields: this.frontShields,
      weaponId: this.weaponId,
      activeBlueprints: { ...this.activeBlueprints },
      dashBoostTimer: this.dashBoostTimer,
      frenzyTimer: this.frenzyTimer,
      critBoostTimer: this.critBoostTimer,
      comboCount: this.comboCount,
      gatesFlipped: this.gatesFlipped,
      kills: this.kills,
      boss: this.boss ? { ...this.boss } : null,
      checkpointBlueprints: [...this.checkpointBlueprints],
      checkpointRoutes: [...this.checkpointRoutes],
      gates: this.gates,
      enemies: this.enemies,
      props: this.props,
      projectiles: this.projectiles,
      turrets: this.turrets,
      warnings: this.warnings,
      intensity,
    };
  }
}
