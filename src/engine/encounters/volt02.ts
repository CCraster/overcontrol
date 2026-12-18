import { Arena, laneOf, opposite, type Lane } from './arena';
import type { M1BossState, M1Projectile } from '../m1Prototype';

export function rotateTurbines(b: M1BossState, dt: number) {
  const angle = (b.turbineAngle = ((b.turbineAngle ?? 0) + dt * 1.85) % (Math.PI * 2));
  const dx = 1.64 + 0.58 * Math.cos(angle);
  const dz = 1.2 * Math.sin(angle);
  b.podLeftX = -dx;
  b.podRightX = dx;
  b.podLeftZ = b.z + dz;
  b.podRightZ = b.z - dz;
}

/** 在子弹轨迹上求到涡轮轴的最近点。未命中的穿过柱子之后正常离场。 */
export function hitTurbine(b: M1BossState, p: M1Projectile, x0: number, z0: number, damage: number, arena: Arena) {
  const left = p.x < 0;
  if (b.voltWindow !== 'exposed' || b.exposedLane !== laneOf(p.x)) return false;
  if (left ? b.capLeftBroken : b.capRightBroken) return false;
  const x = left ? b.podLeftX! : b.podRightX!,
    z = left ? b.podLeftZ! : b.podRightZ!;
  const dx = p.x - x0,
    dz = p.z - z0;
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz || 1)));
  if (Math.hypot(x0 + dx * t - x, z0 + dz * t - z) > (p.kind === 'wave' ? 0.69 : 0.46)) return false;
  const hp = left ? b.capLeftHp : b.capRightHp;
  const remaining = Math.max(0, hp - damage);
  if (left) {
    b.capLeftHp = remaining;
    b.capLeftHitFlash = 1;
    b.capLeftBroken = remaining === 0;
  } else {
    b.capRightHp = remaining;
    b.capRightHitFlash = 1;
    b.capRightBroken = remaining === 0;
  }
  arena.api.emit({ type: 'hit_enemy', x, z, damage: hp - remaining, crit: true, visualKind: p.visualKind });
  if (remaining === 0) {
    arena.api.breakPart();
    arena.api.emit({ type: 'boss_part_broken', part: left ? 'left_cap' : 'right_cap', x, z });
    b.hp -= b.maxHp * 0.12;
    if (b.capLeftBroken && b.capRightBroken) {
      b.stunTimer = 3;
      b.voltWindow = 'grounded';
      b.exposedLane = undefined;
      arena.balls = [];
      arena.api.emit({ type: 'voice', lineId: 'linggong_turbine_down' });
      arena.api.emit({ type: 'boss_stunned', x: b.x, z: b.z });
    }
  }
  return true;
}

// 雷球跟随玩家蓄电，锁定前须在同侧停稳。横跨中线会重置接地进度。
function trackLightning(b: M1BossState, arena: Arena, dt: number, x: number, warningScale: number, run: boolean) {
  for (const ball of arena.balls) {
    if (!ball.locked) {
      const time = (arena.playerZ - ball.z) / ball.vz;
      const lane = laneOf(x);
      ball.groundTime = Math.abs(x) > 0.65 && ball.trackingLane === lane ? (ball.groundTime ?? 0) + dt : 0;
      ball.trackingLane = lane;
      ball.vx = Math.max(-6, Math.min(6, (x - ball.x) / time));
      if (time <= 0.7 * warningScale) {
        ball.locked = true;
        if (ball.groundTime >= 0.8) {
          b.exposedLane = opposite(lane);
          b.voltWindow = 'exposed';
        } else {
          // 雷球拖过两道时，在另一侧同时放电。两个落点均以实体预警。
          b.voltWindow = 'split';
          arena.balls.push({ ...ball, id: arena.api.id(), x: arena.laneX[opposite(lane)], vx: 0, radius: 1.85 });
          ball.x = arena.laneX[lane];
          ball.vx = 0;
          ball.radius = 1.85;
        }
      }
    }
    ball.x += ball.vx * dt;
    ball.z += ball.vz * dt;
    if (Math.hypot(x - ball.x, arena.playerZ - ball.z) <= ball.radius) {
      arena.api.hurt(run ? 10 : 8, 'boss_ball_lightning', ball.id);
      ball.z = arena.playerZ + 2;
    }
  }
  arena.balls = arena.balls.filter((ball) => ball.z <= arena.playerZ + ball.radius);
}

function stepStorm(b: M1BossState, arena: Arena, dt: number, x: number, warningScale: number, run: boolean) {
  for (const zone of arena.storms) {
    zone.progress += dt / (0.9 * warningScale);
    if (zone.progress < 1) continue;
    const inStorm = Math.abs(x - zone.x) <= zone.radius;
    if (!zone.struck) {
      zone.struck = true;
      arena.api.emit({ type: 'shockwave', x: zone.x, z: zone.z, color: '#cc64ff', radius: zone.radius });
      if (!inStorm) arena.api.dodge();
      b.voltWindow = 'exposed';
      b.exposedLane = opposite(laneOf(zone.x));
    }
    // 余波持续至下轮预警前，单个落点只结算一次伤害。
    if (inStorm && !zone.hit) {
      zone.hit = true;
      arena.api.hurt(run ? 14 : 13, 'boss_storm_strike', zone.id);
    }
  }
  arena.storms = arena.storms.filter((zone) => zone.progress < 2.35);
}

export function stepVolt(
  b: M1BossState,
  arena: Arena,
  dt: number,
  x: number,
  speed: number,
  warningScale: number,
  run = false,
) {
  if (b.stunTimer > 0) return;
  if (b.phase === 1 && b.hp <= b.maxHp * 0.66 && b.p1Attacks >= 2) {
    b.phase = 2;
    b.phaseTransitionFlash = 1.0;
    b.phaseTransitionPhase = 2;
    b.attackTimer = 0;
    arena.conduits = [];
    arena.api.emit({ type: 'shockwave', x: b.x, z: b.z, color: '#3be8ff', radius: 9.5 });
    arena.api.emit({ type: 'boss_phase', phase: 2 });
    arena.api.emit({ type: 'voice', lineId: 'volt02_boss_phase2' });
  }
  if (b.phase === 2) {
    if (b.capLeftBroken && b.capRightBroken) {
      b.phase = 3;
      b.phaseTransitionFlash = 1.0;
      b.phaseTransitionPhase = 3;
      b.attackTimer = 0;
      b.armorDetached = true;
      b.hp = Math.min(b.hp, b.maxHp * 0.34);
      arena.api.emit({ type: 'shockwave', x: b.x, z: b.z, color: '#cc64ff', radius: 11.0 });
      arena.api.emit({ type: 'shockwave', x: b.x, z: b.z, color: '#3be8ff', radius: 7.5 });
      arena.api.emit({ type: 'boss_phase', phase: 3 });
      arena.api.emit({ type: 'voice', lineId: 'volt02_boss_phase3' });
    } else rotateTurbines(b, dt);
  }
  b.attackTimer -= dt;
  if (b.attackTimer <= 0) {
    b.exposedLane = undefined;
    if (b.phase === 1) {
      const pattern: readonly Lane[] = [0, 1, 1, 0, 1];
      const lane = pattern[b.p1Attacks++ % pattern.length]!;
      b.voltWindow = 'powered';
      b.energizedLane = lane;
      arena.conduit(lane, -22, speed, true);
      b.attackTimer = lane === 0 ? 2.55 : 2.85;
    } else if (b.phase === 2) {
      b.voltWindow = 'tracking';
      b.energizedLane = undefined;
      arena.balls.push({
        id: arena.api.id(), x: b.p2Attacks++ % 2 ? 1.65 : -1.65, z: b.z,
        vx: 0, vz: 7.3, locked: false, radius: 1.1,
      });
      b.attackTimer = 3.25;
    } else {
      b.voltWindow = 'storm';
      arena.storms.push({ id: arena.api.id(), x, z: arena.playerZ, radius: 1.8, progress: 0, struck: false });
      if (b.p3Attacks++ % 3 === 1) arena.pylon(opposite(laneOf(x)), -20);
      b.attackTimer = 2.45;
    }
  }
  if (b.phase === 2) trackLightning(b, arena, dt, x, warningScale, run);
  if (b.phase === 3) stepStorm(b, arena, dt, x, warningScale, run);
}
