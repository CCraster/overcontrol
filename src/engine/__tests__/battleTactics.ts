import type { M1CoreBuildId, M1Snapshot } from '../m1Prototype';

/** 按公开预警引球，锁定后跟随对侧弱点。剩单个涡轮时从已击破的一侧引球。 */
export function voltTarget(s: M1Snapshot): number {
  const b = s.boss!;
  if (b.phase === 1) return b.energizedLane === 1 ? -1.62 : 1.62;
  if (b.phase === 2) {
    if (b.stunTimer > 0) return 1.62;
    if (b.exposedLane != null) return b.exposedLane === 0 ? b.podLeftX! : b.podRightX!;
    if (b.capLeftBroken) return -1.62;
    if (b.capRightBroken) return 1.62;
    return s.playerX < 0 ? -1.62 : 1.62;
  }
  const storm = s.stormZones.find((z) => !z.struck);
  if (storm) return storm.x < 0 ? 1.62 : -1.62;
  return b.exposedLane === 0 ? -1.62 : 1.62;
}

/** 只读当前可见的威胁、门牌和弱点，保持与门禁战术脚本一致。 */
export function decideBlindV2Target(
  snap: M1Snapshot,
  core: M1CoreBuildId,
  tacticState: { switchExited: boolean },
  evadeOnly = false,
): { x: number; dash: boolean } {
  // 0) OMNI v9.9 P3 物理红色总闸（严格反挂机：若需先离开中线则主动撤至侧道再折返重锤）
  if (snap.boss?.active && snap.boss.masterSwitch?.active && !snap.boss.masterSwitch.pulled) {
    const sw = snap.boss.masterSwitch;
    if (sw.needsExit && Math.abs(sw.startPlayerX) <= 0.55 && !tacticState.switchExited) {
      if (Math.abs(snap.playerX) > 1.25) {
        tacticState.switchExited = true;
        return { x: 0, dash: true };
      }
      return { x: 1.85, dash: false };
    }
    return { x: 0, dash: Math.abs(snap.playerX) > 0.45 };
  }

  // 1) OMNI v9.9 P2 Meta 假结算牌匾：优先瞄准实体印章点将其轰碎（绝不点击“接受 S 级”）
  if (snap.boss?.active && snap.boss.metaPlaque?.active && !snap.boss.metaPlaque.shattered) {
    return { x: snap.boss.metaPlaque.sealX, dash: false };
  }

  // 2) 致命危机规避：Boss 轨道炮 / 激光墙 / 货柜 / 冲锋货车 / 狙击锁定 / 球形闪电 / 电弧导管 / 雷暴区
  if (snap.boss?.active && snap.boss.railTelegraphLane !== null) {
    const safeX = snap.boss.railTelegraphLane === 0 ? 1.62 : -1.62;
    return { x: safeX, dash: Math.abs(snap.playerX - safeX) > 1.8 };
  }

  const escort = snap.enemies.find((e) => e.role === 'drone' && e.scale > 1.3 && e.z > -8 && e.z < 1.8);
  if (escort && snap.boss) return { x: escort.x > 0 ? -1.62 : 1.62, dash: true };
  if (snap.boss?.bossKind === 'volt02' && !evadeOnly) {
    const x = voltTarget(snap);
    return { x, dash: Math.abs(x - snap.playerX) > 1.8 };
  }
  const hazards: Array<{ lane: 0 | 1; urgency: number }> = [];
  for (const b of snap.ballLightnings) {
    if (b.z > -10 && b.z < 1.8) hazards.push({ lane: b.x < 0 ? 0 : 1, urgency: b.z + 3.2 });
  }
  for (const s of snap.stormZones) {
    if (!s.struck && s.progress > 0.28) hazards.push({ lane: s.x < 0 ? 0 : 1, urgency: 2.0 + s.progress * 3.5 });
  }
  for (const c of snap.arcConduits) {
    if (c.state === 'warning' || c.state === 'active') {
      hazards.push({ lane: c.lane, urgency: c.state === 'active' ? 4.2 : 2.6 });
    }
  }
  for (const p of snap.props) {
    if (p.destroyed) continue;
    if (p.kind === 'laser_wall' && p.z > -11.5 && p.z < 1.65) {
      hazards.push({ lane: p.lane, urgency: p.z });
    } else if (p.kind === 'container_block' && p.z > -10.5 && p.z < 1.65 && p.hp > 90) {
      hazards.push({ lane: p.lane, urgency: p.z - 0.8 });
    }
  }
  for (const e of snap.enemies) {
    if (e.dead) continue;
    if (
      e.role === 'cargo_truck' &&
      (e.truckState === 'locked' || e.truckState === 'charging') &&
      e.z > -28 &&
      e.z < 1.7
    ) {
      hazards.push({ lane: e.truckTargetLane, urgency: e.charging ? e.z + 5.0 : e.z + 1.0 });
    } else if (e.role === 'sniper_drone' && e.sniperTargetLane !== null && e.sniperLockProgress > 0.62) {
      hazards.push({ lane: e.sniperTargetLane, urgency: 0.6 });
    } else if (e.auditTargetLane != null && (e.auditLockProgress ?? 0) > 0.55) {
      hazards.push({ lane: e.auditTargetLane, urgency: 1 + e.auditLockProgress! });
    } else if (e.leapTargetLane != null && e.z > -7 && e.z < 1.6) {
      hazards.push({ lane: e.leapTargetLane, urgency: e.z });
    } else if (e.role === 'capacitor_warden' && ((e.wardenPulseProgress ?? 0) > 0.76 || e.z > -5) && e.z < 1.6) {
      hazards.push({ lane: e.x < 0 ? 0 : 1, urgency: 0.8 });
    } else if (e.role === 'shieldbot' && e.z > -4.8 && e.z < 1.6) {
      hazards.push({ lane: e.x < 0 ? 0 : 1, urgency: e.z });
    }
  }
  if (hazards.length > 0) {
    hazards.sort((a, b) => b.urgency - a.urgency);
    const top = hazards[0]!;
    const safeX = top.lane === 0 ? 1.62 : -1.62;
    return { x: safeX, dash: top.urgency > 0.8 && Math.abs(snap.playerX - safeX) > 1.7 };
  }

  if (evadeOnly) return { x: snap.playerX, dash: false };

  // 3) 优先射击 Act 2 断路器开关 / 过载电容柱 / 军火箱 / 油桶
  const highPriProp = snap.props.find(
    (p) =>
      !p.destroyed &&
      p.z > -26 &&
      p.z < -2.2 &&
      (p.kind === 'breaker_switch' ||
        p.kind === 'surge_pylon' ||
        p.kind === 'weapon_crate' ||
        (snap.stageId === '1-3' && p.kind === 'gold_convoy') ||
        p.kind === 'fuel_barrel'),
  );
  if (highPriProp) {
    return { x: highPriProp.x, dash: false };
  }

  // 4) Boss / 精英战针对性走位
  if (snap.boss?.active) {
    const b = snap.boss;
    // 先吃 Boss 应急增益门
    const bossGate = snap.gates.filter((g) => !g.consumed && g.z > -26 && g.z < 1.55).sort((a, b2) => b2.z - a.z);
    if (bossGate.length > 0) {
      const pair = bossGate.filter((g) => g.pairId === bossGate[0]!.pairId);
      const safe = pair.find((g) => (g.displayedValue ?? g.value) > 0 && g.revealState !== 'disguised');
      if (safe) return { x: safe.x, dash: false };
    }

    // ROUTE-01 P2：绕开六边形偏转盾打未破的散热电容舱
    if (b.bossKind === 'route01') {
      if (b.phase === 2) {
        // 单侧电容被挡时，先去另一侧诱盾，跟踪将结束时切回。
        const exposed = b.shieldLane > 0 ? -1.62 : 1.62;
        if (!b.capLeftBroken && !b.capRightBroken) return { x: exposed, dash: false };
        const cap = b.capLeftBroken ? 1.62 : -1.62;
        return { x: cap === exposed || b.shieldTrackTimer > 0.92 ? cap : -cap, dash: false };
      }
      const sniper = snap.enemies.find((e) => !e.dead && e.role === 'sniper_drone' && e.z > -26);
      if (sniper) return { x: sniper.x < 0 ? -1.55 : 1.55, dash: false };
      if (core === 'courier_afterimage' && snap.dashReadyRatio >= 0.99)
        return { x: snap.playerX < 0 ? 1.58 : -1.58, dash: true };
      return { x: 0, dash: false };
    }

    // OMNI v9.9 P1/P2/P4：瞄准数据环、OMNI Ω 安全侧奇点锚或中轴本体
    if (b.bossKind === 'omni99') {
      if (b.phase === 4 && b.omniOmega) {
        const anchor = snap.props.find((p) => !p.destroyed && p.kind === 'fuel_barrel' && p.z > -26 && p.z < 1.2);
        if (anchor && b.stunTimer <= 0 && b.omniOmega.exposedTimer <= 0) {
          return { x: anchor.x, dash: Math.abs(snap.playerX - anchor.x) > 1.8 };
        }
        return { x: 0, dash: false };
      }
      const ring = b.dataRings?.find((r) => !r.broken);
      if (ring) return { x: Math.max(-1.8, Math.min(1.8, Math.cos(ring.angle) * 1.45)), dash: false };
      return { x: 0, dash: false };
    }

    // 精英：读取公开可见的精英预警与弱点机制（全 6 精英精准反制）
    if (b.bossKind === 'elite' && b.eliteState) {
      const es = b.eliteState;
      if (es.telegraphProgress !== undefined && es.lockedLane !== null && es.lockedLane !== undefined) {
        return { x: es.lockedLane === 0 ? 1.68 : -1.68, dash: es.telegraphProgress > 0.45 };
      }
      if (es.variant === 'elite_3_1_holo_sentinel' && es.decoySide !== undefined) {
        return { x: es.decoySide === 0 ? 1.62 : -1.62, dash: false };
      }
      if (es.variant === 'elite_3_2_mirror_engineers') {
        return { x: b.shieldVisualX < 0 ? 1.62 : -1.62, dash: false };
      }
      if (es.variant === 'elite_1_1_twin_shield') {
        if (es.weakpointExposed) return { x: 0, dash: false };
        return { x: b.shieldVisualX < 0 ? 1.62 : -1.62, dash: false };
      }
      if (es.variant === 'elite_1_2_crusher_rig') {
        return { x: es.weakpointX, dash: false };
      }
      return { x: Math.max(-1.65, Math.min(1.65, b.x)), dash: false };
    }
    return { x: 0, dash: false };
  }

  // 5) 跑图门牌决策（严格盲态：绝不读取 disguised 幻觉门的 actualValue，仅看到微闪提示 shimmer 就先开火试探/或避开未验真且高风险的门）
  const activeGates = snap.gates.filter((g) => !g.consumed && g.z > -32 && g.z < 1.5).sort((a, b) => b.z - a.z);
  if (activeGates.length > 0) {
    const pair = activeGates.filter((g) => g.pairId === activeGates[0]!.pairId);
    // 盲态处理：如果门带有 mirage 标记且仍是 disguised，远距离先对着它开火试探揭穿！
    const disguisedFar = pair.find((g) => g.revealState === 'disguised' && g.z < -7.5);
    if (disguisedFar) {
      return { x: disguisedFar.x, dash: false };
    }
    const visibleSafe = pair.filter((g) => g.revealState !== 'disguised');
    // 贿赂门会强化龙门主机，兵力充足时选拒绝侧换取公开的反制加成。
    const bribe = visibleSafe.find((g) => g.kind === 'bribe' && g.value > 0 === snap.troopCount < 16);
    if (bribe) return { x: bribe.x, dash: false };
    if (snap.stageId === '1-3' && (snap.coreBuild === 'missile_turrets' || snap.troopCount >= 14)) {
      const red = visibleSafe.find((g) => g.kind === 'add' && g.value < 0 && g.z < -13);
      if (red && visibleSafe.some((g) => g.kind === 'add' && g.value >= 0)) return { x: red.x, dash: false };
    }
    const pool = visibleSafe.length > 0 ? visibleSafe : pair;
    const best = [...pool].sort((a, b) => {
      const va = a.kind === 'mul' ? 50 + a.value * 10 : a.value;
      const vb = b.kind === 'mul' ? 50 + b.value * 10 : b.value;
      return vb - va;
    })[0]!;
    if (best.value > 0 || best.kind === 'mul' || best.z > -7) {
      return { x: best.x, dash: false };
    }
    if (core === 'missile_turrets' && best.value >= -4) {
      return { x: best.x, dash: false };
    }
  }

  // 6) 清怪（优先破棱镜幻影以解除真身折射护盾，其次治疗无人机、补丁无人机、狙击无人机）
  const activeDecoy = snap.enemies.find((e) => !e.dead && e.isHoloDecoy && e.z > -28 && e.z < 1.5);
  if (activeDecoy) {
    return { x: Math.max(-1.85, Math.min(1.85, activeDecoy.x)), dash: false };
  }
  const targetEnemy = snap.enemies
    .filter((e) => !e.dead && !e.isHoloDecoy && e.z > -28 && e.z < 1.5)
    .sort((a, b) => {
      const special = (e: typeof a) => (e.auditTargetLane != null ? 2 : e.role === 'prism_weaver' ? 1 : 0);
      if (special(a) !== special(b)) return special(b) - special(a);
      const pa = a.role === 'patch_drone' || a.role === 'healer_bot' ? 100 : a.role === 'sniper_drone' ? 60 : 0;
      const pb = b.role === 'patch_drone' || b.role === 'healer_bot' ? 100 : b.role === 'sniper_drone' ? 60 : 0;
      return pb - pa || b.z - a.z;
    })[0];
  if (targetEnemy) {
    return { x: Math.max(-1.85, Math.min(1.85, targetEnemy.x)), dash: false };
  }

  return { x: 0, dash: false };
}

/** 仅读取公开快照判定高价值上滑越权爆发时机（密集敌群 / 机制怪 / 高额红门 / 首领暴露窗口）。 */
export function shouldTriggerOvercontrolBurst(snap: M1Snapshot): boolean {
  if (!snap.overcontrolReady || snap.status !== 'playing') return false;
  if (snap.boss?.masterSwitch?.active || snap.boss?.metaPlaque?.active) return false;
  if (snap.boss?.active) {
    const b = snap.boss;
    if (typeof b.phase !== 'number') return false;
    if (b.bossKind === 'volt02') {
      return b.voltWindow === 'exposed' || b.stunTimer > 0;
    }
    if (b.bossKind === 'omni99' && b.phase === 4) {
      return (b.omniOmega?.exposedTimer ?? 0) > 0 || b.stunTimer > 0;
    }
    return true;
  }
  let liveVisible = 0;
  for (const e of snap.enemies) {
    if (e.dead || e.z <= -26 || e.z >= 1.2) continue;
    if (e.role !== 'drone') return true;
    liveVisible += 1;
    if (liveVisible >= 4) return true;
  }
  return snap.gates.some((g) => !g.consumed && g.kind === 'add' && g.value <= -3 && g.z > -24 && g.z < -4);
}
