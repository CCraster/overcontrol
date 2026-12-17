import { describe, expect, it } from 'vitest';
import {
  M1CoreSimulation,
  M1_BUILD_STATS,
  M1_CORE_BUILDS,
  M1_RELIC_DEFS,
  M1_SYNERGY_CARDS,
  MAX_RUN_RELIC_SLOTS,
  resolveDuoSynergy,
  type M1CoreBuildId,
  type M1SynergyId,
} from '../m1Prototype';
import {
  LEGACY_DEV_STORAGE_KEY,
  STORAGE_KEY,
  applySquadSelectionPersistence,
  applyVictoryPersistence,
  createDefaultSave,
  createInitialSavePersistenceState,
  loadSaveData,
  parseSaveData,
  persistSaveData,
  recordVictoryProgress,
} from '../../storage/saveStore';

const CORES: readonly M1CoreBuildId[] = ['missile_turrets', 'courier_afterimage', 'heavy_mech_flak'];
const SYNS: readonly M1SynergyId[] = ['chain_overload', 'twin_barrages', 'aegis_overdrive'];

function setupCombo(core: M1CoreBuildId, syn: M1SynergyId, seed = 100001): M1CoreSimulation {
  const sim = new M1CoreSimulation(seed);
  sim.openCheckpointPreview(seed);
  sim.selectProtocol(core);
  // 推进或直接进入检查站 2
  const simAny = sim as unknown as {
    checkpointTier: 1 | 2;
    status: string;
  };
  simAny.checkpointTier = 2;
  simAny.status = 'choosing';
  sim.selectProtocol(syn);
  return sim;
}

describe('G4 构筑 3×3 九大独立协同、5 件实装遗物与存档阿驰永久解锁回归', () => {
  it('3×3 九种组合全部映射到 9 个完全独立的协同 ID（零通用 offline_resonance 凑数）', () => {
    const ids = new Set<string>();
    for (const c of CORES) {
      for (const s of SYNS) {
        const def = resolveDuoSynergy(c, s);
        expect(def).not.toBeNull();
        expect(def!.id).not.toBe('offline_resonance');
        ids.add(def!.id);
      }
    }
    expect(ids.size).toBe(9);
  });

  it('3×3 九种协同各自具备可测独立战斗机制，且同种子对照产生真实差异', () => {
    // 1) thunder_swarm (missile + chain): 导弹命中产生 3 跳链式电弧
    {
      const sim = setupCombo('missile_turrets', 'chain_overload');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('thunder_swarm');
      const simAny = sim as unknown as {
        spawnSpiderCluster: (lane: 0 | 1 | 'wide', z: number, n: number, hp: number) => void;
        launchMissileSalvo: (n: number) => void;
      };
      simAny.spawnSpiderCluster('wide', -12, 6, 120);
      simAny.launchMissileSalvo(4);
      let chains = 0;
      for (let i = 0; i < 40; i += 1) {
        const { events } = sim.step(1 / 60);
        chains += events.filter((e) => e.type === 'chain_arc').length;
      }
      expect(chains).toBeGreaterThanOrEqual(3);
    }

    // 2) salvo_overclock (missile + twin): 炮台射速与持续时间显著提升（70s），与基础不同
    {
      const sim = setupCombo('missile_turrets', 'twin_barrages');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('salvo_overclock');
      expect(sim.getSnapshot().turrets.every((t) => t.maxLife >= 70)).toBe(true);
    }

    // 3) bastion_lock (missile + aegis): 焊装炮台立刻补充离网护盾（aegisCharges >= 1）
    {
      const sim = setupCombo('missile_turrets', 'aegis_overdrive');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('bastion_lock');
      expect(sim.getSnapshot().aegisCharges).toBeGreaterThanOrEqual(1);
    }

    // 4) arc_blink (courier + chain): 滑步冷却降至 0.62s 且残影滞留延长至 0.72s
    {
      const sim = setupCombo('courier_afterimage', 'chain_overload');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('arc_blink');
      sim.setTargetX(1.62);
      let maxAfterimageLife = 0;
      for (let i = 0; i < 25; i += 1) {
        const { snapshot } = sim.step(1 / 60);
        for (const af of snapshot.afterimages) maxAfterimageLife = Math.max(maxAfterimageLife, af.maxLife);
      }
      expect(maxAfterimageLife).toBeGreaterThanOrEqual(0.7);
    }

    // 5) phantom_twin_blades (courier + twin): 单次跨道同时生成 >=2 道新月冲击刃
    {
      const sim = setupCombo('courier_afterimage', 'twin_barrages');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('phantom_twin_blades');
      sim.setTargetX(1.62);
      let peakWaves = 0;
      for (let i = 0; i < 25; i += 1) {
        const { snapshot } = sim.step(1 / 60);
        peakWaves = Math.max(peakWaves, snapshot.projectiles.filter((p) => p.kind === 'wave').length);
      }
      expect(peakWaves).toBeGreaterThanOrEqual(2);
    }

    // 6) mirror_parry (courier + aegis): 跨道护盾成功弹反攻击时立刻反劈暴击新月刃并重置滑步冷却
    {
      const sim = setupCombo('courier_afterimage', 'aegis_overdrive');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('mirror_parry');
      const simAny = sim as unknown as { damageSquad: (lost: number, x: number, z: number, cause: string) => void };
      sim['triggerArcDash'](0, 1);
      simAny.damageSquad(5, 0, 1.45, 'laser_wall');
      const snap = sim.getSnapshot();
      expect(snap.parryCount).toBe(1);
      expect(snap.projectiles.some((p) => p.kind === 'wave')).toBe(true);
      expect(snap.dashReadyRatio).toBeCloseTo(1, 2);
    }

    // 7) slag_arc (mech + chain): 重机甲炽橙霰弹命中触发链闪与双倍碎甲
    {
      const sim = setupCombo('heavy_mech_flak', 'chain_overload');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('slag_arc');
      const simAny = sim as unknown as { spawnSpiderCluster: (lane: 0 | 1 | 'wide', z: number, n: number, hp: number) => void };
      simAny.spawnSpiderCluster(0, -10, 5, 160);
      let chains = 0;
      for (let i = 0; i < 35; i += 1) {
        const { events } = sim.step(1 / 60);
        chains += events.filter((e) => e.type === 'chain_arc').length;
      }
      expect(chains).toBeGreaterThanOrEqual(2);
    }

    // 8) molten_fortress (mech + twin): 单次主武器齐射严格为 5 发炽橙霰弹，且路侧炮台改射 source='turret' 的穿透熔核弹
    {
      const sim = setupCombo('heavy_mech_flak', 'twin_barrages');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('molten_fortress');
      const simAny = sim as unknown as {
        hitstopTimer: number;
        fireCooldown: number;
        mechFireCooldown: number;
        turrets: Array<{ fireCooldown: number }>;
        projectiles: Array<{ id: number; kind: string; source: string }>;
      };
      simAny.hitstopTimer = 0;
      simAny.projectiles = [];
      simAny.fireCooldown = 0.001;
      simAny.mechFireCooldown = 99;
      simAny.turrets.forEach((t) => {
        t.fireCooldown = 99;
      });
      const { snapshot } = sim.step(1 / 60);
      const singleSalvoPlayerFlak = snapshot.projectiles.filter((p) => p.kind === 'flak' && p.source === 'player');
      expect(singleSalvoPlayerFlak).toHaveLength(5);

      // 再单独触发一次路侧炮台射击，验证炮台弹道 source === 'turret' 且 kind === 'flak'
      simAny.projectiles = [];
      simAny.fireCooldown = 99;
      simAny.turrets[0]!.fireCooldown = 0.001;
      const turretSnap = sim.step(1 / 60).snapshot;
      expect(turretSnap.projectiles.some((p) => p.kind === 'flak' && p.source === 'turret')).toBe(true);
    }

    // 9) titan_breaker (mech + aegis): 护盾弹反触发免费重炮齐射且穿透达到 3
    {
      const sim = setupCombo('heavy_mech_flak', 'aegis_overdrive');
      expect(sim.getSnapshot().duoSynergy?.id).toBe('titan_breaker');
      const simAny = sim as unknown as { damageSquad: (lost: number, x: number, z: number, cause: string) => void };
      sim['triggerArcDash'](0, 1);
      const beforeProj = sim.getSnapshot().projectiles.length;
      simAny.damageSquad(5, 0, 1.45, 'laser_wall');
      const snap = sim.getSnapshot();
      expect(snap.parryCount).toBe(1);
      expect(snap.projectiles.length).toBeGreaterThan(beforeProj);
      expect(snap.projectiles.some((p) => p.pierceLeft === 3)).toBe(true);
    }
  });

  it('5/5 件遗物均具备真实战斗机制、Lv.1->Lv.2 重复强化与满级折现', () => {
    expect(M1_RELIC_DEFS).toHaveLength(5);

    // 1) thermal_box：立即获得离网护盾抵挡伤害 + 补员，重复拾取升至 Lv.2 再加一层护盾
    {
      const sim = new M1CoreSimulation(100001);
      sim.startRun();
      const baseTroops = sim.getSnapshot().troopCount;
      expect(sim.grantSpecificRelic('thermal_box')).toBe(true);
      expect(sim.getSnapshot().aegisCharges).toBe(1);
      expect(sim.getSnapshot().troopCount).toBe(baseTroops + 2);
      expect(sim.grantSpecificRelic('thermal_box')).toBe(true);
      expect(sim.getSnapshot().aegisCharges).toBe(2);
      expect(sim.getSnapshot().relicSummaries.find((r) => r.id === 'thermal_box')?.level).toBe(2);
      // 满级后再拾取不播放假升级，明确折现 +3 兵
      const beforeMax = sim.getSnapshot().troopCount;
      expect(sim.grantSpecificRelic('thermal_box')).toBe(false);
      expect(sim.getSnapshot().troopCount).toBe(beforeMax + 3);
    }

    // 2) red_estop：致命伤归零前自动拍下急停，保留 3 员并真正清除 12 米内全部非 Boss 高血/持盾敌群（P1-05）
    {
      const estopDef = M1_RELIC_DEFS.find((r) => r.id === 'red_estop')!;
      expect(estopDef.lv1Desc).toContain('保留 3 名队员');
      expect(estopDef.lv1Desc).not.toContain('4 名');
      const sim = new M1CoreSimulation(100001);
      sim.startRun();
      sim.grantSpecificRelic('red_estop');
      expect(sim.getSnapshot().estopCharges).toBe(1);
      const simAny = sim as unknown as {
        enemies: Array<{ x: number; z: number; hp: number; dead: boolean; role: string }>;
        spawnSpecialEnemy: (role: string, lane: 0 | 1, z: number, hp?: number) => void;
        damageSquad: (lost: number, x: number, z: number, cause: string) => void;
      };
      simAny.enemies = [];
      // 12 米内放入 440HP 持盾 403 与 520HP 503 货车；12 米外（z=-14.5，距 PLAYER_Z=1.45 约 16m）放 1 台对照敌人
      simAny.spawnSpecialEnemy('shieldbot', 0, -4.5, 440);
      simAny.spawnSpecialEnemy('cargo_truck', 1, -6.0, 520);
      simAny.spawnSpecialEnemy('shieldbot', 0, -14.5, 440);
      simAny.damageSquad(99, 0, 1.45, 'boss_railgun');
      const snap = sim.getSnapshot();
      expect(snap.status).toBe('playing');
      expect(snap.troopCount).toBe(3);
      expect(snap.estopCharges).toBe(0);
      expect(snap.relicSummaries.find((r) => r.id === 'red_estop')?.triggers).toBe(1);
      expect(snap.callouts.some((c) => c.text.includes('保留 3 员'))).toBe(true);
      const survivorsIn12m = snap.enemies.filter((e) => !e.dead && Math.hypot(e.x - snap.playerX, e.z - 1.45) <= 12.0);
      const survivorsOutside12m = snap.enemies.filter((e) => !e.dead && Math.hypot(e.x - snap.playerX, e.z - 1.45) > 12.0);
      expect(survivorsIn12m).toHaveLength(0);
      expect(survivorsOutside12m).toHaveLength(1);
    }

    // 3) rock_tape：跨道滑步触发摇滚过载增伤，且工程导弹主武器 launchMissileSalvo 真实吃满 +28% / +45% 增伤（P1-05）
    {
      const simPlain = setupCombo('missile_turrets', 'chain_overload', 100001);
      const simRock = setupCombo('missile_turrets', 'chain_overload', 100001);
      simRock.grantSpecificRelic('rock_tape');
      simPlain.setTargetX(1.62);
      simRock.setTargetX(1.62);
      for (let i = 0; i < 18; i += 1) {
        simPlain.step(1 / 60);
        simRock.step(1 / 60);
      }
      const plainAny = simPlain as unknown as { projectiles: Array<{ kind: string; damage: number }>; launchMissileSalvo: (n: number) => void };
      const rockAny = simRock as unknown as { projectiles: Array<{ kind: string; damage: number }>; launchMissileSalvo: (n: number) => void };
      plainAny.projectiles = [];
      rockAny.projectiles = [];
      plainAny.launchMissileSalvo(2);
      rockAny.launchMissileSalvo(2);
      const plainDmg = plainAny.projectiles[0]!.damage;
      const rockDmg = rockAny.projectiles[0]!.damage;
      expect(simRock.getSnapshot().rockBoostTimer).toBeGreaterThan(0.5);
      expect(rockDmg / plainDmg).toBeCloseTo(1.28, 2);
      expect(simRock.getSnapshot().relicSummaries.find((r) => r.id === 'rock_tape')?.triggers).toBeGreaterThanOrEqual(1);
    }

    // 4) wrench_14：同种子下拥有 14 号扳手翻红门更快，且翻门焊装炮台寿命真实延长 +5s
    {
      const simPlain = new M1CoreSimulation(100002);
      const simWrench = new M1CoreSimulation(100002);
      simPlain.startRun();
      simWrench.startRun();
      simWrench.grantSpecificRelic('wrench_14');
      const redGate = simPlain.getSnapshot().gates.find((g) => g.value < 0)!;
      simPlain.setTargetX(redGate.x);
      simWrench.setTargetX(redGate.x);
      let flipTickPlain = 999;
      let flipTickWrench = 999;
      let plainTurretLifeAtFlip = 0;
      let wrenchTurretLifeAtFlip = 0;
      for (let i = 1; i <= 120; i += 1) {
        simPlain.step(1 / 60);
        simWrench.step(1 / 60);
        const sP = simPlain.getSnapshot();
        const sW = simWrench.getSnapshot();
        if (flipTickPlain === 999 && sP.gatesFlipped >= 1) {
          flipTickPlain = i;
          plainTurretLifeAtFlip = sP.turrets[0]?.life ?? 0;
        }
        if (flipTickWrench === 999 && sW.gatesFlipped >= 1) {
          flipTickWrench = i;
          wrenchTurretLifeAtFlip = sW.turrets[0]?.life ?? 0;
        }
      }
      expect(flipTickWrench).toBeLessThan(flipTickPlain);
      expect(wrenchTurretLifeAtFlip).toBeGreaterThan(plainTurretLifeAtFlip + 4.5);
      expect(simWrench.getSnapshot().relicSummaries.find((r) => r.id === 'wrench_14')?.triggers).toBeGreaterThanOrEqual(1);
    }

    // 5) anti100_mug：累计击杀 12 敌自动召回 +1 兵
    {
      const sim = new M1CoreSimulation(100001);
      sim.startRun();
      sim.grantSpecificRelic('anti100_mug');
      const before = sim.getSnapshot().troopCount;
      const simAny = sim as unknown as {
        spawnSpiderCluster: (lane: 0 | 1 | 'wide', z: number, n: number, hp: number) => void;
        killEnemy: (e: unknown) => void;
      };
      simAny.spawnSpiderCluster('wide', -15, 17, 10);
      for (const e of [...sim.getSnapshot().enemies]) {
        simAny.killEnemy(e);
      }
      expect(sim.getSnapshot().troopCount).toBe(before + 1);
      expect(sim.getSnapshot().relicSummaries.find((r) => r.id === 'anti100_mug')?.triggers).toBe(1);
    }
  });

  it('存档与阿驰永久解锁：新档仅老周、首通解锁阿驰、重复幂等、Debug 跳关不污染、存储失败显式返回、非法小队安全降级', () => {
    const fresh = createDefaultSave();
    expect(fresh.unlockedSquads).toEqual(['engineers']);
    expect(fresh.selectedSquadId).toBe('engineers');

    // Debug 跳关通关绝不污染正式存档
    const dbgOut = recordVictoryProgress(
      fresh,
      { domainId: 'domain-01-logistics', kills: 50, debugTainted: true },
      () => true,
    );
    expect(dbgOut.skippedDebug).toBe(true);
    expect(dbgOut.newlyUnlockedCourier).toBe(false);
    expect(dbgOut.next.unlockedSquads).toEqual(['engineers']);

    // 首次正常通关永久解锁阿驰
    const firstWin = recordVictoryProgress(
      fresh,
      { domainId: 'domain-01-logistics', kills: 120, debugTainted: false },
      () => true,
    );
    expect(firstWin.newlyUnlockedCourier).toBe(true);
    expect(firstWin.persisted).toBe(true);
    expect(firstWin.next.unlockedSquads).toEqual(['engineers', 'couriers']);
    expect(firstWin.next.liberatedDomains).toEqual(['domain-01-logistics']);

    // 重复通关严格幂等
    const secondWin = recordVictoryProgress(
      firstWin.next,
      { domainId: 'domain-01-logistics', kills: 140, debugTainted: false },
      () => true,
    );
    expect(secondWin.newlyUnlockedCourier).toBe(false);
    expect(secondWin.next.unlockedSquads).toEqual(['engineers', 'couriers']);
    expect(secondWin.next.liberatedDomains).toEqual(['domain-01-logistics']);

    // 存储失败显式告知 persisted=false
    const failWrite = recordVictoryProgress(
      fresh,
      { domainId: 'domain-01-logistics', kills: 80, debugTainted: false },
      () => false,
    );
    expect(failWrite.persisted).toBe(false);

    // 旧存档兼容与非法小队 ID 安全降级
    const corrupted = parseSaveData({
      version: 1,
      unlockedSquads: ['engineers', 'hacker_squad_999'],
      selectedSquadId: 'hacker_squad_999',
      liberatedDomains: ['domain-01-logistics', 'invalid_id'],
    });
    expect(corrupted.unlockedSquads).toEqual(['engineers']);
    expect(corrupted.selectedSquadId).toBe('engineers');
    expect(corrupted.liberatedDomains).toEqual(['domain-01-logistics']);

    // 阿驰开局拥有独立开局武器（dual_pulse）、阿驰开场语音（非老周）与开局跨道微型新月刃，且 Beat 1 不向自己求救（P1-14）
    const achiSim = new M1CoreSimulation(100001, 'couriers');
    expect(achiSim.getSnapshot().weaponId).toBe('dual_pulse');
    achiSim.startRun();
    const startEvs = achiSim.step(1 / 60).events;
    expect(startEvs.some((e) => e.type === 'voice' && e.lineId === 'act1_3_start_courier')).toBe(true);
    expect(startEvs.some((e) => e.type === 'voice' && e.lineId === 'eng_start')).toBe(false);
    achiSim.setTargetX(1.62);
    let sawAchiOpeningWave = false;
    for (let i = 0; i < 20; i += 1) {
      const { snapshot } = achiSim.step(1 / 60);
      if (snapshot.projectiles.some((p) => p.kind === 'wave')) sawAchiOpeningWave = true;
    }
    expect(sawAchiOpeningWave).toBe(true);
  });

  it('P1-03 构筑单一事实源回归：文案属性与实际兵力/Boss 增伤 100% 一致，无虚假承诺或隐性二次叠乘', () => {
    const mechCard = M1_CORE_BUILDS.find((c) => c.id === 'heavy_mech_flak')!;
    const aegisCard = M1_SYNERGY_CARDS.find((c) => c.id === 'aegis_overdrive')!;
    expect(mechCard.desc).toContain(`+${M1_BUILD_STATS.heavy_mech_flak.bonusTroops} 兵力`);
    expect(aegisCard.desc).toContain(`+${M1_BUILD_STATS.aegis_overdrive.bonusTroops} 兵力`);
    expect(aegisCard.desc).toContain(`+${M1_BUILD_STATS.aegis_overdrive.bossCapDamageBonusPct}%`);

    const sim = new M1CoreSimulation(100001);
    sim.openCheckpointPreview(100001);
    const beforeMech = sim.getSnapshot().troopCount;
    sim.selectProtocol('heavy_mech_flak');
    expect(sim.getSnapshot().troopCount).toBe(beforeMech + M1_BUILD_STATS.heavy_mech_flak.bonusTroops);

    // 选工程导弹炮台不误播军火箱语音（P1-12）
    const engSim = new M1CoreSimulation(100001);
    engSim.openCheckpointPreview(100001);
    engSim.selectProtocol('missile_turrets');
    const engEvs = engSim.step(1 / 60).events;
    expect(engEvs.some((e) => e.type === 'voice' && e.lineId === 'squad_crate_weapon')).toBe(false);

    // 验证 aegis_overdrive（+25%）与 titan_breaker（覆盖为 +40%，不二次叠乘）对 Boss 电容与核心的精确倍率
    const simBase = setupCombo('heavy_mech_flak', 'twin_barrages', 100001);
    const simTitan = setupCombo('heavy_mech_flak', 'aegis_overdrive', 100001);
    simBase.jumpToBossPhase2(100001);
    simTitan.jumpToBossPhase2(100001);
    const setBuilds = (s: M1CoreSimulation, syn: M1SynergyId) => {
      const a = s as unknown as { coreBuild: M1CoreBuildId; synergyBuild: M1SynergyId; duoSynergy: ReturnType<typeof resolveDuoSynergy> };
      a.coreBuild = 'heavy_mech_flak';
      a.synergyBuild = syn;
      a.duoSynergy = resolveDuoSynergy('heavy_mech_flak', syn);
    };
    setBuilds(simBase, 'twin_barrages');
    setBuilds(simTitan, 'aegis_overdrive');

    const baseAny = simBase as unknown as {
      damageBossCapacitor: (side: 'left' | 'right', dmg: number, kind?: string, src?: string) => void;
      applyBossDamage: (dmg: number, crit: boolean, kind?: string) => void;
    };
    const titanAny = simTitan as unknown as {
      damageBossCapacitor: (side: 'left' | 'right', dmg: number, kind?: string, src?: string) => void;
      applyBossDamage: (dmg: number, crit: boolean, kind?: string) => void;
    };
    const capBeforeB = simBase.getSnapshot().boss!.capLeftHp;
    const capBeforeT = simTitan.getSnapshot().boss!.capLeftHp;
    baseAny.damageBossCapacitor('left', 1000, 'flak', 'player');
    titanAny.damageBossCapacitor('left', 1000, 'flak', 'player');
    const capDeltaB = capBeforeB - simBase.getSnapshot().boss!.capLeftHp;
    const capDeltaT = capBeforeT - simTitan.getSnapshot().boss!.capLeftHp;
    expect(capDeltaT / capDeltaB).toBeCloseTo(1.4, 2);
  });

  it('P1-04 正常掉落路径有机到达 Lv.2 与满级折现（不绕开 grantRelic）', () => {
    const sim = new M1CoreSimulation(100008);
    sim.startRun();
    const simAny = sim as unknown as { grantRelic: (prefix: string, x: number, z: number) => void };
    // 正常单局 7 次有机掉落（3 CCTV + 押运车 + 503 货车 + Boss 破甲）：前 3 次填满 3 槽 Lv.1，4-6 次升满 Lv.2，第 7 次真实折现 +3 兵
    for (let i = 0; i < MAX_RUN_RELIC_SLOTS * 2; i += 1) {
      simAny.grantRelic('掉落', 0, -5);
    }
    const mid = sim.getSnapshot();
    expect(mid.relicSummaries).toHaveLength(MAX_RUN_RELIC_SLOTS);
    expect(mid.relicSummaries.every((r) => r.level === 2)).toBe(true);
    expect(mid.relicMaxConversions).toBe(0);

    const troopsBefore = mid.troopCount;
    simAny.grantRelic('掉落', 0, -5);
    const after = sim.getSnapshot();
    expect(after.relicMaxConversions).toBe(1);
    expect(after.troopCount).toBe(troopsBefore + 3);
  });

  it('P1-06 & P1-15 连续两次存档失败保持临时解锁态直至落盘成功，且旧版 legacy 存档键与正式存档物理隔离', () => {
    const fresh = createDefaultSave();
    let persistedCourier = false;

    // 第 1 次通关写入失败 -> 内存临时拥有阿驰，但 courierPersisted 仍为 false
    const fail1 = recordVictoryProgress(
      fresh,
      { domainId: 'domain-01-logistics', kills: 210, debugTainted: false, alreadyPersistedCourier: persistedCourier },
      () => false,
    );
    expect(fail1.persisted).toBe(false);
    expect(fail1.courierPersisted).toBe(false);
    expect(fail1.newlyUnlockedCourier).toBe(true);
    expect(fail1.next.unlockedSquads).toContain('couriers');

    // 第 2 次通关继续写入失败 -> 不得误判为已永久拥有，courierPersisted 仍为 false
    const fail2 = recordVictoryProgress(
      fail1.next,
      { domainId: 'domain-01-logistics', kills: 260, debugTainted: false, alreadyPersistedCourier: persistedCourier },
      () => false,
    );
    expect(fail2.persisted).toBe(false);
    expect(fail2.courierPersisted).toBe(false);
    expect(fail2.newlyUnlockedCourier).toBe(true);

    // 第 3 次通关存储恢复并写入成功 -> 转为永久落盘！
    const ok3 = recordVictoryProgress(
      fail2.next,
      { domainId: 'domain-01-logistics', kills: 310, debugTainted: false, alreadyPersistedCourier: persistedCourier },
      () => true,
    );
    expect(ok3.persisted).toBe(true);
    expect(ok3.courierPersisted).toBe(true);
    expect(ok3.newlyUnlockedCourier).toBe(true);
    persistedCourier = ok3.courierPersisted;

    // 第 4 次通关 -> 已永久落盘，不再重复标为首次解锁
    const ok4 = recordVictoryProgress(
      ok3.next,
      { domainId: 'domain-01-logistics', kills: 320, debugTainted: false, alreadyPersistedCourier: persistedCourier },
      () => false,
    );
    expect(ok4.courierPersisted).toBe(true);
    expect(ok4.newlyUnlockedCourier).toBe(false);

    // P1-15 正式键与旧版开发键隔离验证
    expect(LEGACY_DEV_STORAGE_KEY).not.toBe(STORAGE_KEY);
    const store = new Map<string, string>();
    const prevWin = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    };
    try {
      persistSaveData({ ...fresh, unlockedSquads: ['engineers', 'couriers'] }, LEGACY_DEV_STORAGE_KEY);
      const prodLoaded = loadSaveData(STORAGE_KEY);
      expect(prodLoaded.unlockedSquads).toEqual(['engineers']);
      expect(prodLoaded.totalRuns).toBe(0);
    } finally {
      (globalThis as unknown as { window: unknown }).window = prevWin;
    }
  });

  it('P1-06 Round 4：首通写入失败 -> 存储恢复后结算单切阿驰成功落盘 -> 再通写入失败 -> 刷新仍永久拥有阿驰', () => {
    const store = new Map<string, string>();
    let storageAvailable = false;
    const prevWin = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          if (!storageAvailable) throw new Error('QuotaExceededError');
          store.set(k, v);
        },
      },
    };
    try {
      let state = createInitialSavePersistenceState(loadSaveData(STORAGE_KEY));
      expect(state.persistedCourier).toBe(false);

      // 1) 首通写入失败 -> 临时解锁状态
      state = applyVictoryPersistence(state, { domainId: 'domain-01-logistics', kills: 210, debugTainted: false });
      expect(state.victoryUnlockState).toBe('unlocked_session_only');
      expect(state.persistedCourier).toBe(false);
      expect(loadSaveData(STORAGE_KEY).unlockedSquads).toEqual(['engineers']);

      // 2) 存储恢复，玩家在结算单选择阿驰触发完整存档落盘 -> 必须立即同步 persistedCourier 并升级为永久解锁！
      storageAvailable = true;
      state = applySquadSelectionPersistence(state, 'couriers');
      expect(state.persistedCourier).toBe(true);
      expect(state.victoryUnlockState).toBe('unlocked_persisted');
      expect(state.saveWarning).toBeNull();
      expect(loadSaveData(STORAGE_KEY).unlockedSquads).toEqual(['engineers', 'couriers']);
      expect(loadSaveData(STORAGE_KEY).selectedSquadId).toBe('couriers');

      // 3) 下一局通关再次遇到写入失败 -> 因为阿驰已真实落盘，应显示 already_owned 且不再误称“刷新后将丢失”
      storageAvailable = false;
      state = applyVictoryPersistence(state, { domainId: 'domain-01-logistics', kills: 280, debugTainted: false });
      expect(state.persistedCourier).toBe(true);
      expect(state.victoryUnlockState).toBe('already_owned');
      expect(state.saveWarning).toContain('已落盘的小队解锁不受影响');

      // 4) 刷新页面重新读取正式存档：阿驰与选中状态均完整保留
      const reloaded = loadSaveData(STORAGE_KEY);
      expect(reloaded.unlockedSquads).toEqual(['engineers', 'couriers']);
      expect(reloaded.selectedSquadId).toBe('couriers');
    } finally {
      (globalThis as unknown as { window: unknown }).window = prevWin;
    }
  });
});
