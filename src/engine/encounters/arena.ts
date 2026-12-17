import type { ActId } from '../../content/campaign';
import { overloadNearbyCoilSentinels } from '../enemies/actEnemies';
import type { M1BossState, M1Enemy, M1Gate, M1Prop } from '../m1Prototype';
import type { RelayHero } from '../m1Director';
import type { DamageSourceRole } from '../damageHistory';
import type { SimEvent } from '../types';

export type Lane = 0 | 1;
export const LANE_HAZARD_INNER_EDGE = 0.2;
export const LANE_HAZARD_OUTER_EDGE = 3.52;
/**
 * 统一单道危险区几何边界（轨道炮预警带 / 猩红激光墙 / 401 高空狙击锁定区）：
 * - 左道 [-3.52, +0.20]（中心 -1.66，宽 3.72），右道 [-0.20, +3.52]（中心 +1.66，宽 3.72）；
 * - 渲染网格与引擎伤害判定 100% 消费同一函数，视觉边缘与受击判定零偏差，同时彻底封锁 x=0 中缝挂机。
 */
export function getLaneHazardBounds(lane: 0 | 1): { centerX: number; width: number; minX: number; maxX: number } {
  const minX = lane === 0 ? -LANE_HAZARD_OUTER_EDGE : -LANE_HAZARD_INNER_EDGE;
  const maxX = lane === 0 ? LANE_HAZARD_INNER_EDGE : LANE_HAZARD_OUTER_EDGE;
  return {
    centerX: (minX + maxX) * 0.5,
    width: maxX - minX,
    minX,
    maxX,
  };
}

export function isPlayerInLaneHazard(playerX: number, lane: 0 | 1): boolean {
  const { minX, maxX } = getLaneHazardBounds(lane);
  return playerX >= minX && playerX <= maxX;
}

export function getArcConduitBounds(c: ArcConduit) {
  const width = 3.52;
  return {
    minX: c.x - width / 2,
    maxX: c.x + width / 2,
    minZ: c.z - c.length / 2,
    maxZ: c.z + c.length / 2,
    width,
    length: c.length,
  };
}

export interface ArcConduit {
  id: number;
  lane: Lane;
  x: number;
  z: number;
  length: number;
  state: 'idle' | 'warning' | 'active' | 'cut';
  timer: number;
  breakerId: number;
  hit?: boolean;
}
export interface SurgePylon {
  id: number;
  side: -1 | 1;
  x: number;
  z: number;
  charge: number;
  discharged: boolean;
  empFlash: number;
}
export interface BallLightning {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  locked: boolean;
  groundTime?: number;
  trackingLane?: Lane;
  radius: number;
}
export interface StormZone {
  id: number;
  x: number;
  z: number;
  radius: number;
  progress: number;
  struck: boolean;
  hit?: boolean;
}
export interface ActiveRelay {
  id: number;
  hero: RelayHero;
  label: string;
  progress: number;
  x: number;
  z: number;
}
export interface ArcDrone {
  active: boolean;
  x: number;
  z: number;
  aimX: number;
  aimZ: number;
}
export interface ArenaApi {
  id(): number;
  emit(event: SimEvent): void;
  prop(kind: M1Prop['kind'], lane: Lane, z: number, hp: number): M1Prop;
  hurt(loss: number, role: DamageSourceRole, id: number): void;
  strike(enemy: M1Enemy, damage: number): void;
  dodge(): void;
  breakPart(): void;
}

export const laneOf = (x: number): Lane => (x < 0 ? 0 : 1);
export const opposite = (lane: Lane): Lane => (lane === 0 ? 1 : 0);

/** 求相对运动线段进入门矩形的时刻，两个轴必须在同一时刻相交。 */
export function sweptGateTime(
  g: Pick<M1Gate, 'x' | 'z' | 'moving'>,
  advance: number,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  halfWidth: number,
  halfDepth: number,
): number {
  let begin = 0,
    end = 1;
  const axis = (a: number, b: number, r: number) => {
    if (a === b) {
      if (Math.abs(a) > r) end = -1;
      return;
    }
    const l = (-r - a) / (b - a),
      h = (r - a) / (b - a);
    begin = Math.max(begin, Math.min(l, h));
    end = Math.min(end, Math.max(l, h));
  };
  axis(x0 - (g.moving?.prevX ?? g.x), x1 - g.x, halfWidth);
  axis(z0 - g.z + advance, z1 - g.z, halfDepth);
  return begin <= end ? begin : Infinity;
}

export function moveGate(g: M1Gate, dt: number): void {
  const m = g.moving;
  if (!m) return;
  m.prevX = g.x;
  if (m.locked) return;
  // 最后 12 米保持原位。左右门同向移动，门缝连续，车道选择全程唯一。
  g.x += m.dir * m.speed * dt;
  if (g.x >= m.maxX || g.x <= m.minX) {
    g.x = Math.min(m.maxX, Math.max(m.minX, g.x));
    m.dir = m.dir === 1 ? -1 : 1;
  }
  if (g.z >= -12) m.locked = true;
}

export class Arena {
  conduits: ArcConduit[] = [];
  pylons: SurgePylon[] = [];
  balls: BallLightning[] = [];
  storms: StormZone[] = [];
  relays: ActiveRelay[] = [];
  drone: ArcDrone | null = null;
  slowTimer = 0;
  decisions: Lane[] = [];
  constructor(
    readonly api: ArenaApi,
    readonly laneX: readonly [number, number],
    readonly playerZ: number,
  ) {}
  recordChoice(x: number) {
    if (Math.abs(x) < 0.2) return;
    this.decisions.push(laneOf(x));
    if (this.decisions.length > 3) this.decisions.shift();
  }
  predict(): Lane | null {
    return this.decisions.length < 3 ? null : this.decisions.filter((v) => v === 0).length >= 2 ? 0 : 1;
  }
  conduit(lane: Lane, z: number, speed: number, remoteBreaker = false) {
    // 大坝主闸的断路器在安全侧，击破只卸除涡轮护甲，已经放出的电网继续推进。
    const p = remoteBreaker ? this.api.prop('breaker_switch', opposite(lane), -10, 250)
      : this.api.prop('breaker_switch', lane, z + 5, 100);
    const id = this.api.id();
    p.linkedConduitId = id;
    this.conduits.push({
      id,
      lane,
      x: this.laneX[lane],
      z,
      length: 9,
      state: 'idle',
      timer: Math.max(0.05, -z / speed - 1.3),
      breakerId: p.id,
    });
  }
  pylon(lane: Lane, z: number) {
    const p = this.api.prop('surge_pylon', lane, z, 230);
    p.charge = 0;
    this.pylons.push({ id: p.id, side: lane === 0 ? -1 : 1, x: p.x, z, charge: 0, discharged: false, empFlash: 0 });
  }
  cut(p: M1Prop, b: M1BossState | null, actId: ActId) {
    const c = this.conduits.find((c) => c.id === p.linkedConduitId && c.breakerId === p.id);
    if (!c || c.state === 'cut') return;
    if (b?.bossKind === 'volt02' && b.phase === 1) {
      b.voltWindow = 'exposed';
      b.exposedLane = p.lane;
    } else {
      c.state = 'cut';
      c.timer = 0;
    }
    p.destroyed = true;
    this.api.emit({ type: 'breaker_cut', x: p.x, z: p.z, lane: c.lane });
    this.api.emit({ type: 'voice', lineId: actId === 'act3' ? 'act3_breaker_cut' : 'act2_breaker_cut' });
    if (b?.encounterId === 'elite_2_1_arc_sweeper' && b.eliteState?.powerId === c.id) this.stripShield(b);
  }
  stripShield(b: M1BossState) {
    if (!b.eliteState) return;
    b.eliteState.weakpointExposed = true;
    b.eliteState.phaseTag = '断电破甲';
    b.shieldVisualX = 0;
    b.stunTimer = 2.1;
    this.api.emit({ type: 'boss_shield_broken', x: b.x, z: b.z });
  }
  charge(p: M1Prop, damage: number, enemies: M1Enemy[], boss: M1BossState | null, fuse: number, fixedCharge = false) {
    const pillar = this.pylons.find((v) => v.id === p.id);
    if (!pillar || pillar.discharged) return;
    p.hp = Math.max(0, p.hp - damage * (fuse && !fixedCharge ? 1.4 : 1));
    p.charge = pillar.charge = 1 - p.hp / p.maxHp;
    if (p.hp > 0) return;
    p.destroyed = true;
    pillar.discharged = true;
    pillar.empFlash = 1;
    // 标准电容柱的边界包含 10.0m，仅连闯二级铜保险丝扩大半径。
    const radius = fuse >= 2 ? 12 : 10;
    this.api.emit({ type: 'pylon_emp', x: p.x, z: p.z, radius });
    overloadNearbyCoilSentinels(enemies, p.z, radius, p.x);
    this.api.emit({ type: 'voice', lineId: 'act2_pylon_emp' });
    for (const e of enemies) {
      if (e.dead || Math.hypot(e.x - p.x, e.z - p.z) > radius) continue;
      e.stunTimer = 2;
      this.api.strike(e, 185);
    }
    if (!boss || Math.hypot(boss.x - p.x, boss.z - p.z) > radius) return;
    if (boss.encounterId === 'elite_2_1_arc_sweeper') this.stripShield(boss);
    if (boss.bossKind === 'elite' || (boss.bossKind === 'volt02' && boss.phase === 3)) {
      boss.hp = Math.max(1, boss.hp - boss.maxHp * 0.06);
      boss.stunTimer = Math.max(2, boss.stunTimer);
      this.storms = [];
      this.api.emit({ type: 'boss_stunned', x: boss.x, z: boss.z });
    }
  }
  /** 先结算本步射击，再检查通电区域，以便同一逻辑步断电即安全。 */
  advance(dt: number, advance: number, playerX: number, props: readonly M1Prop[], previousX = playerX) {
    for (const c of this.conduits) {
      c.z += advance;
      if (c.state === 'cut') continue;
      const powered = c.state === 'active';
      c.timer -= dt;
      if (c.timer <= 0) {
        c.state = c.state === 'idle' ? 'warning' : c.state === 'warning' ? 'active' : 'idle';
        c.timer = c.state === 'warning' ? 0.86 : c.state === 'active' ? 1.05 : 0.45;
      }
      if (c.hit || c.state !== 'active') continue;
      const bounds = getArcConduitBounds(c);
      // 本步刚开启时只检查当前位置，避免回溯伤及已离开预警区的队员。
      if (
        Number.isFinite(
          sweptGateTime(
            c,
            powered ? advance : 0,
            powered ? previousX : playerX,
            this.playerZ,
            playerX,
            this.playerZ,
            bounds.width / 2,
            bounds.length / 2,
          ),
        )
      ) {
        c.hit = true;
        this.api.emit({ type: 'arc_conduit_zap', lane: c.lane });
        this.api.hurt(7, 'arc_conduit', c.id);
      }
    }
    this.conduits = this.conduits.filter((c) => getArcConduitBounds(c).minZ <= this.playerZ);
    for (const p of this.pylons) {
      const prop = props.find((v) => v.id === p.id);
      if (prop) p.z = prop.z;
      p.empFlash = Math.max(0, p.empFlash - dt * 2);
    }
    this.pylons = this.pylons.filter((p) => (p.discharged ? p.empFlash > 0 : p.z < 6.5));
    for (const r of this.relays) r.progress += dt / 2.2;
    this.relays = this.relays.filter((r) => r.progress < 1);
    this.slowTimer = Math.max(0, this.slowTimer - dt);
  }
  clear() {
    this.conduits = [];
    this.pylons = [];
    this.balls = [];
    this.storms = [];
    this.relays = [];
    this.slowTimer = 0;
    this.drone = null;
  }
}
