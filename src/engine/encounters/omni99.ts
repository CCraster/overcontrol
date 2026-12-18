import type { M1BossState, M1Projectile } from '../m1Prototype';
import type { CampaignSpawnApi } from '../m1Director';
import { OMNI_RING_ANGLE_MULT } from '../../content/campaign';
import { Arena, laneOf, opposite, isPlayerInLaneHazard } from './arena';

export interface MetaPlaque {
  active: boolean;
  hp: number;
  maxHp: number;
  sealActive: boolean;
  requiresActiveSwipe: boolean;
  swipeUnlocked: boolean;
  fakeAcceptClicks: number;
  shattered: boolean;
  sealX: number;
  startPlayerX: number;
  unlockTick: number;
  /** M4 自主识别观察计时（前 4.2s 仅呈现礼貌诱骗与微妙裂隙，之后或点击 2 次假保送才展开完整破局指引） */
  elapsedSec: number;
}
export interface DataRing {
  index: number;
  hp: number;
  maxHp: number;
  broken: boolean;
  angle: number;
  /** M4 旋转脆弱节点当前横坐标（追踪该角度缺口可打全额伤害，盲射护甲侧衰减） */
  weakNodeX: number;
  hitFlash: number;
}
/** OMNI v9.9 二阶段数据环独立封道攻击状态：生命周期独立于单枚数据环破碎，与 ROUTE-01 轨道炮彻底解耦。 */
export interface OmniRingAttack {
  lane: 0 | 1;
  progress: number;
  phase: 'charging' | 'burst';
  /** burst 阶段收束脉冲余辉（1 -> 0），供地面收束演出与 HUD 静音状态消费。 */
  burstFlash?: number;
}
/** OMNI Ω 第四阶段「奇点暴走」独立战斗状态（假断电反转进化终局战） */
export interface OmniOmegaJudgment {
  lane: 0 | 1;
  beat: 0 | 1;
  progress: number;
  phase: 'charging' | 'burst';
  burstFlash: number;
  followupDelay: number;
  hitAnyBeat: boolean;
  /** 引擎真实蓄力总耗时与当前剩余预警秒数（渲染地面收缩带直接消费，消除与引擎计时脱节） */
  chargeDuration: number;
  remainingSec: number;
}

export interface OmniOmegaState {
  hp: number;
  maxHp: number;
  /** 半血以下进入「真·狂暴二档」：攻速提速、双拍压迫收紧、伴随护卫增援 */
  enraged: boolean;
  judgment: OmniOmegaJudgment | null;
  exposedTimer: number;
  exposedMult: number;
  /** 当前核心易伤来源与递增窗口 ID（演练场精确绑定破锚 1.85x 窗口） */
  exposedReason: 'anchor_stun' | 'perfect_dodge' | null;
  breakWindowId: number;
  /** 当前在场未爆破过载锚所在安全车道（无活跃锚时为 null，HUD 与评分直接消费） */
  anchorLane: 0 | 1 | null;
  cycle: number;
  anchorsBroken: number;
  perfectDodges: number;
}

export interface MasterSwitch {
  phase: 'await_exit' | 'await_displacement' | 'ready_center' | 'pulling' | 'pulled';
  lastExtremeX: number;
  active: boolean;
  x: number;
  z: number;
  pulled: boolean;
  pullProgress: number;
  waitSec: number;
  startPlayerX: number;
  displacementAccum: number;
  promptLevel: 0 | 1 | 2;
  needsExit: boolean;
  /** 玩家已主动移回总闸正中（|x| <= 0.48）且已完成前期位移，可开始下拉实体红闸。 */
  alignedAtCenter: boolean;
}

export function stepReplay(b: M1BossState, dt: number, arena: Arena, api: CampaignSpawnApi, x: number) {
  if (b.replayLaserLane != null && !isPlayerInLaneHazard(x, b.replayLaserLane)) b.replayLaserLane = undefined;
  b.attackTimer -= dt;
  if (b.attackTimer > 0) return;
  // 第一轮重演需要避开物流枢纽的激光封锁，离开后继续四人接力。
  if (b.replayLaserLane != null) {
    api.spawnProp('laser_wall', b.replayLaserLane, -19, 9999);
    b.attackTimer = 1.4;
    return;
  }
  const cycle = b.p1Attacks++;
  const lane = laneOf(x);
  switch (cycle % 3) {
    case 0:
      if (cycle === 0) b.replayLaserLane = lane;
      api.spawnProp('container_block', lane, -25, 550);
      api.spawnProp('laser_wall', lane, -19, 9999);
      break;
    case 1:
      api.conduit(lane, -27);
      break;
    case 2:
      api.spawnGatePair(-29, { kind: 'add', value: -8, mirage: true }, { kind: 'add', value: 1 });
      break;
  }
  if (cycle < 4) api.relay((['achi', 'linggong', 'tieshu', 'sunian'] as const)[cycle]);
  api.spawnSpiderCluster('wide', -15, 6, 220);
  // 破幻构筑能快速拆环。首轮四位队友依次完成支援和播报，再恢复常规轮换节奏。
  b.attackTimer = cycle < 3 ? 6.2 : 3.4;
  if (cycle === 3) arena.api.emit({ type: 'shockwave', x: 0, z: b.z, color: '#ffbf48', radius: 6 });
}

export function offerPlaque(b: M1BossState, x: number, arena: Arena, hpMult = 1) {
  b.phase = 2;
  b.phaseTransitionFlash = 1.0;
  b.phaseTransitionPhase = 2;
  const plaqueHp = Math.round(3500 * hpMult);
  b.metaPlaque = {
    active: true,
    hp: plaqueHp,
    maxHp: plaqueHp,
    sealActive: true,
    requiresActiveSwipe: true,
    swipeUnlocked: false,
    fakeAcceptClicks: 0,
    shattered: false,
    sealX: x < 0 ? 1.3 : -1.3,
    startPlayerX: x,
    unlockTick: -1,
    elapsedSec: 0,
  };
  arena.api.emit({ type: 'shockwave', x: 0, z: b.z, color: '#ffd15c', radius: 9.0 });
  arena.api.emit({ type: 'boss_phase', phase: 2 });
  arena.api.emit({ type: 'voice', lineId: 'omni99_plaque_offer' });
}

export function aimSeal(p: MetaPlaque, x: number, tick: number, dt = 1 / 60) {
  p.elapsedSec += dt;
  if (!p.swipeUnlocked && Math.abs(x - p.startPlayerX) >= 0.45 && Math.abs(x - p.sealX) <= 0.65) {
    p.swipeUnlocked = true;
    p.requiresActiveSwipe = false;
    p.unlockTick = tick;
  }
}

/** OMNI v9.9 二阶段四重数据环统一构造器（正式破匾与 Debug 跳转共用，自动应用高压血量倍率） */
export function createOmniDataRings(hpMult = 1): DataRing[] {
  const ringHp = Math.round(5000 * hpMult);
  const initAngles = [Math.PI * 0.5, 0.35, Math.PI - 0.35, Math.PI * 1.5];
  return Array.from({ length: 4 }, (_, index) => {
    const angle = initAngles[index] ?? 0;
    return {
      index,
      hp: ringHp,
      maxHp: ringHp,
      broken: false,
      angle,
      weakNodeX: Math.cos(angle) * 1.45,
      hitFlash: 0,
    };
  });
}

export function hitOmni(b: M1BossState, p: M1Projectile, damage: number, arena: Arena, hpMult = 1) {
  const plaque = b.metaPlaque!;
  if (plaque.active) {
    // 仅接受解锁后产生、对准封印的主武器直射。追踪、自动火力、旧弹及滑步被动均无效。
    if (
      !plaque.swipeUnlocked ||
      p.source !== 'player' ||
      !p.weaponId ||
      p.kind === 'missile' ||
      p.firedTick === undefined ||
      p.firedTick < plaque.unlockTick ||
      Math.abs(p.x - plaque.sealX) > 0.92
    )
      return;
    const beforePlaqueHp = plaque.hp;
    plaque.hp = Math.max(0, plaque.hp - damage);
    const appliedPlaque = beforePlaqueHp - plaque.hp;
    if (appliedPlaque > 0) {
      b.hitFlash = 1;
      arena.api.emit({
        type: 'hit_enemy',
        x: plaque.sealX,
        z: b.z + 1.8,
        damage: appliedPlaque,
        crit: true,
        visualKind: p.visualKind,
      });
    }
    if (plaque.hp > 0) return;
    plaque.active = false;
    b.attackTimer = 1.5;
    plaque.shattered = true;
    plaque.sealActive = false;
    b.dataRings = createOmniDataRings(hpMult);
    arena.api.emit({ type: 'meta_plaque_shattered', x: 0, z: b.z });
    arena.api.emit({ type: 'voice', lineId: 'omni99_plaque_broken' });
    return;
  }
  const ring = b.dataRings?.find((r) => !r.broken);
  if (!ring) return;
  const nodeX = ring.weakNodeX;
  const delta = Math.abs(p.x - nodeX);
  // v2.7.0 强化四环角度缺口反差（与 OMNI_RING_ANGLE_MULT 单一事实源一致）
  const angleMult =
    delta <= 0.98
      ? OMNI_RING_ANGLE_MULT.onNode
      : delta <= 1.32
        ? OMNI_RING_ANGLE_MULT.edge
        : OMNI_RING_ANGLE_MULT.armor;
  const beforeRingHp = ring.hp;
  ring.hp = Math.max(0, ring.hp - damage * angleMult);
  const appliedRing = beforeRingHp - ring.hp;
  ring.hitFlash = angleMult >= 0.99 ? 1 : 0.45;
  b.hitFlash = angleMult >= 0.99 ? 1 : 0.45;
  if (appliedRing > 0) {
    arena.api.emit({
      type: 'hit_enemy',
      x: p.x,
      z: b.z + 0.65,
      damage: appliedRing,
      crit: angleMult >= 0.99,
      shielded: angleMult < 0.8,
      visualKind: p.visualKind,
    });
  }
  if (ring.hp === 0) {
    ring.broken = true;
    b.hp = Math.max(1, b.hp - b.maxHp * 0.16);
    arena.api.breakPart();
    arena.api.emit({ type: 'shockwave', x: nodeX, z: b.z, color: '#ffcd52', radius: 4 + ring.index });
  }
}

// 牌匾破碎后，数据环旋转暴露脆弱角度缺口并由独立 ringAttack 驱动封道收束；总闸打开即撤销攻击和余辉。
export function stepRings(
  b: M1BossState,
  x: number,
  dt: number,
  arena: Arena,
  warningScale: number,
  clockRate = 1,
) {
  if (!b.dataRings?.length || b.masterSwitch) return;
  for (const r of b.dataRings) {
    r.hitFlash = Math.max(0, r.hitFlash - dt * 5);
    if (r.broken) continue;
    const dir = r.index % 2 === 0 ? 1 : -1;
    r.angle = (r.angle + dt * (0.9 + r.index * 0.18) * dir) % (Math.PI * 2);
    r.weakNodeX = Math.cos(r.angle) * 1.45;
  }
  if (b.ringAttack?.phase === 'burst') {
    const nextFlash = Math.max(0, (b.ringAttack.burstFlash ?? 0) - dt * 3.5);
    if (nextFlash <= 0) {
      b.ringAttack = undefined;
    } else {
      b.ringAttack.burstFlash = nextFlash;
    }
  }
  if (!b.ringAttack || b.ringAttack.phase !== 'charging') {
    b.attackTimer -= dt * clockRate;
    if (b.attackTimer <= 0) {
      b.ringAttack = { lane: laneOf(x), progress: 0, phase: 'charging', burstFlash: 0 };
    }
    return;
  }
  b.ringAttack.progress += dt / (1.2 * warningScale);
  if (b.ringAttack.progress < 1) return;
  const lane = b.ringAttack.lane;
  b.ringAttack = { lane, progress: 1, phase: 'burst', burstFlash: 1 };
  arena.api.emit({ type: 'omni_ring_burst', lane });
  if (isPlayerInLaneHazard(x, lane)) arena.api.hurt(8, 'boss_omni_ring', b.bossInstanceId);
  else arena.api.dodge();
  b.attackTimer = 2.2;
}

export function openSwitch(b: M1BossState, x: number, arena: Arena) {
  b.phase = 3;
  b.phaseTransitionFlash = 1.0;
  b.phaseTransitionPhase = 3;
  b.ringAttack = undefined;
  b.railTelegraphLane = null;
  b.railTelegraphProgress = 0;
  b.railBeamLane = null;
  b.railBeamFlash = 0;
  b.armorDetached = true;
  b.masterSwitch = {
    active: true,
    x: 0,
    z: arena.playerZ,
    pulled: false,
    pullProgress: 0,
    waitSec: 0,
    startPlayerX: x,
    displacementAccum: 0,
    promptLevel: 0,
    phase: Math.abs(x) <= 0.55 ? 'await_exit' : 'await_displacement',
    lastExtremeX: x,
    needsExit: true,
    alignedAtCenter: false,
  };
  arena.api.emit({ type: 'boss_phase', phase: 3 });
  arena.api.emit({ type: 'voice', lineId: 'omni99_switch_open' });
}

// 沿单次外滑及归中路径对准总闸。纯横向移动只会扣紧拉杆，绝不代玩家拉下断电，必须由显式下拉提交。
export function trySwitch(s: MasterSwitch, x: number, dt: number) {
  if (!s.active) return false;
  s.waitSec += dt;
  s.promptLevel = s.waitSec + 1e-8 >= 5 ? 2 : s.waitSec + 1e-8 >= 2.5 ? 1 : 0;
  const distance = Math.abs(x);
  if (s.needsExit) {
    if (s.phase === 'await_exit' && distance > 0.55) s.phase = 'await_displacement';
    if (distance > Math.abs(s.lastExtremeX)) s.lastExtremeX = x;
    const outward = Math.abs(s.lastExtremeX - s.startPlayerX);
    const travel = s.phase === 'await_exit' ? Math.abs(x - s.startPlayerX) : outward + Math.abs(x - s.lastExtremeX);
    s.displacementAccum = Math.max(s.displacementAccum, travel);
    if (s.phase === 'await_exit' || s.displacementAccum + 1e-9 < 0.45) {
      s.alignedAtCenter = false;
      return false;
    }
    s.needsExit = false;
    s.phase = 'ready_center';
  }
  if (distance > 0.48) {
    s.alignedAtCenter = false;
    s.phase = 'ready_center';
    s.pullProgress = 0;
    return false;
  }
  s.alignedAtCenter = true;
  s.phase = s.pullProgress > 0 ? 'pulling' : 'ready_center';
  return false;
}

/** 显式驱动实体总电闸下拉进度；仅在已完成归中对准时生效，拉满并确认提交后完成断电。 */
export function pullSwitch(s: MasterSwitch, progress: number, commit = false): boolean {
  if (!s.active || s.needsExit || !s.alignedAtCenter) return false;
  const clamped = Math.max(0, Math.min(1, progress));
  s.pullProgress = clamped;
  if (commit && clamped >= 0.999) {
    s.pullProgress = 1;
    s.phase = 'pulled';
    s.pulled = true;
    s.active = false;
    return true;
  }
  s.phase = clamped > 0 ? 'pulling' : 'ready_center';
  return false;
}

/** 初始化 OMNI Ω 第四阶段「奇点暴走」独立核心状态 */
export function createOmniOmegaState(maxHp: number): OmniOmegaState {
  const safeMax = Math.max(1000, Math.round(maxHp));
  return {
    hp: safeMax,
    maxHp: safeMax,
    enraged: false,
    judgment: null,
    exposedTimer: 0,
    exposedMult: 1,
    exposedReason: null,
    breakWindowId: 0,
    anchorLane: null,
    cycle: 0,
    anchorsBroken: 0,
    perfectDodges: 0,
  };
}

function omegaEffectiveChargeSec(beat: 0 | 1, enraged: boolean, warningScale: number, clockRate: number): number {
  const baseDur = Math.max(0.25, (beat === 0 ? (enraged ? 0.78 : 0.96) : enraged ? 0.68 : 0.84) * warningScale);
  return baseDur / Math.max(0.1, clockRate);
}

/** 驱动 OMNI Ω 第四阶段双拍交错奇点裁决、超频过载锚投放与半血狂暴二档 */
export function stepOmniOmega(
  b: M1BossState,
  dt: number,
  arena: Arena,
  api: CampaignSpawnApi,
  x: number,
  warningScale: number,
  clockRate: number,
  activeAnchorLane: 0 | 1 | null,
  onEnrage?: () => void,
  onPerfectDodge?: () => void,
) {
  const om = b.omniOmega;
  if (!om) return;
  om.anchorLane = activeAnchorLane;
  if (om.exposedTimer > 0) {
    om.exposedTimer = Math.max(0, om.exposedTimer - dt);
    if (om.exposedTimer <= 0) {
      om.exposedMult = 1;
      if (b.stunTimer <= 0) om.exposedReason = null;
    }
  } else if (b.stunTimer <= 0) {
    om.exposedReason = null;
  }
  if (!om.enraged && om.hp <= om.maxHp * 0.5) {
    om.enraged = true;
    b.phaseTransitionFlash = 1.0;
    b.phaseTransitionPhase = 4;
    arena.api.emit({ type: 'shockwave', x: 0, z: b.z, color: '#ff2b4a', radius: 10.5 });
    arena.api.emit({ type: 'shockwave', x: 0, z: b.z, color: '#ffd15c', radius: 6.5 });
    onEnrage?.();
  }
  if (b.stunTimer > 0) {
    if (om.judgment?.phase === 'burst') {
      om.judgment.burstFlash = Math.max(0, om.judgment.burstFlash - dt * 3.8);
      if (om.judgment.burstFlash <= 0) om.judgment = null;
    }
    return;
  }

  const j = om.judgment;
  if (j) {
    if (j.phase === 'burst') {
      j.burstFlash = Math.max(0, j.burstFlash - dt * 3.8);
      j.remainingSec = 0;
      if (j.beat === 0) {
        j.followupDelay = Math.max(0, j.followupDelay - dt * clockRate);
        if (j.followupDelay <= 0) {
          // 第一拍余波刚过，立即清除首拍失效过载锚并反手追锁对侧车道开启第二拍交错裁决（R2-P1-01）！
          api.clearExpiredOmegaAnchors?.(om.cycle + 1);
          om.anchorLane = null;
          const beat1Dur = omegaEffectiveChargeSec(1, om.enraged, warningScale, clockRate);
          om.judgment = {
            lane: opposite(j.lane),
            beat: 1,
            progress: 0,
            phase: 'charging',
            burstFlash: 0,
            followupDelay: 0,
            hitAnyBeat: j.hitAnyBeat,
            chargeDuration: beat1Dur,
            remainingSec: beat1Dur,
          };
        }
      } else if (j.burstFlash <= 0) {
        const cleanDodge = !j.hitAnyBeat;
        om.judgment = null;
        b.attackTimer = om.enraged ? 1.25 : 1.65;
        api.clearExpiredOmegaAnchors?.(om.cycle + 1);
        om.anchorLane = null;
        if (cleanDodge) {
          om.perfectDodges += 1;
          om.exposedTimer = Math.max(om.exposedTimer, 1.85);
          om.exposedMult = Math.max(om.exposedMult, 1.55);
          if (om.exposedReason !== 'anchor_stun') {
            om.exposedReason = 'perfect_dodge';
            om.breakWindowId += 1;
          }
          arena.api.emit({ type: 'shockwave', x: 0, z: b.z, color: '#3be8ff', radius: 6.2 });
          onPerfectDodge?.();
        }
      }
      return;
    }

    const effectiveDur = omegaEffectiveChargeSec(j.beat, om.enraged, warningScale, clockRate);
    j.chargeDuration = effectiveDur;
    j.progress += dt / effectiveDur;
    if (j.progress < 1) {
      j.remainingSec = Math.max(0, (1 - j.progress) * effectiveDur);
      return;
    }
    j.progress = 1;
    j.remainingSec = 0;
    j.phase = 'burst';
    j.burstFlash = 1.0;
    j.followupDelay = j.beat === 0 ? (om.enraged ? 0.34 : 0.46) : 0;
    // 首拍裁决落地瞬间即失效首拍过载锚，防止旧锚残存至反手二拍期间被反向冲撞或误判（R2-P1-01）
    if (j.beat === 0) {
      api.clearExpiredOmegaAnchors?.(om.cycle + 1);
      om.anchorLane = null;
    }
    arena.api.emit({ type: 'omni_ring_burst', lane: j.lane, omega: true });
    if (isPlayerInLaneHazard(x, j.lane)) {
      j.hitAnyBeat = true;
      arena.api.hurt(om.enraged ? 12 : 10, 'boss_omni_ring', b.bossInstanceId);
    } else {
      arena.api.dodge();
    }
    return;
  }

  b.attackTimer -= dt * clockRate;
  if (b.attackTimer > 0) return;

  const laneA = laneOf(x);
  const laneB = opposite(laneA);
  om.cycle += 1;
  api.clearExpiredOmegaAnchors?.(om.cycle);
  // 每轮裁决在对侧安全道降下带本轮轮次与安全道身份的「奇点过载锚」，须主动切入安全道击破才可瘫痪破防！
  if (api.spawnOmegaAnchor) {
    api.spawnOmegaAnchor(laneB, -17.5, 220, om.cycle);
  } else {
    api.spawnProp('fuel_barrel', laneB, -17.5, 220);
  }
  om.anchorLane = laneB;
  if (om.enraged && om.cycle % 2 === 1) {
    api.spawnSpiderCluster(laneA, -18, 3, 210);
  }
  const beat0Dur = omegaEffectiveChargeSec(0, om.enraged, warningScale, clockRate);
  om.judgment = {
    lane: laneA,
    beat: 0,
    progress: 0,
    phase: 'charging',
    burstFlash: 0,
    followupDelay: 0,
    hitAnyBeat: false,
    chargeDuration: beat0Dur,
    remainingSec: beat0Dur,
  };
}

/** 结算对 OMNI Ω 第四阶段奇点核心的命中伤害：未破防期护幕 0.42x，破防/瘫痪期最高 1.85x！ */
export function hitOmniOmega(b: M1BossState, p: M1Projectile, damage: number, arena: Arena): boolean {
  const om = b.omniOmega;
  if (!om || om.hp <= 0) return false;
  const exposed = om.exposedTimer > 0 || b.stunTimer > 0;
  const mult = exposed ? Math.max(1.55, om.exposedMult) : 0.42;
  const before = om.hp;
  om.hp = Math.max(0, om.hp - damage * mult);
  b.hp = om.hp;
  const applied = before - om.hp;
  b.hitFlash = exposed ? 1.0 : 0.42;
  if (applied > 0) {
    const exposeReason = exposed ? (om.exposedReason ?? (b.stunTimer > 0 ? 'anchor_stun' : 'perfect_dodge')) : undefined;
    arena.api.emit({
      type: 'hit_enemy',
      x: p.x,
      z: b.z + 0.65,
      damage: applied,
      crit: exposed,
      shielded: !exposed,
      visualKind: p.visualKind,
      bossInstanceId: b.bossInstanceId,
      ...(exposeReason ? { omegaExposeReason: exposeReason, omegaBreakWindowId: om.breakWindowId } : {}),
    });
  }
  return om.hp <= 0;
}


/** 中途松手未拉满时，总闸在机械弹簧作用下复位回直立状态。 */
export function releaseSwitch(s: MasterSwitch): void {
  if (!s.active || s.pulled) return;
  s.pullProgress = 0;
  if (!s.needsExit) s.phase = 'ready_center';
}
